import {allowAnimationProperties} from "../timeline/AnimationControls";
import {CNode} from "./CNode";
import {getCachedKey} from "../BYOKKeyStore";
import {Globals, guiMenus, NodeMan, setRenderOne, Sit, Units} from "../Globals";
import {sharedUniforms} from "../js/map33/material/SharedUniforms";
import {glintUniforms, setGlintFeatureEnabled} from "../js/map33/material/TerrainGlints";
import {assert} from "../assert";
import {configParams} from "../runtimeConfig";
import {isAdmin, isLocal, isServerless, SITREC_APP, SITREC_TERRAIN} from "../configUtils";
import {CNodeSwitch} from "./CNodeSwitch";
import {ECEFToLLAVD_radii, updateEarthRadii} from "../LLA-ECEF-ENU";
import {CNodeTerrain} from "./CNodeTerrain";
import {CNodeBuildings3DTiles} from "./CNodeBuildings3DTiles";
import {showViewMessage} from "../ViewMessage";
import {EventManager} from "../CEventManager";
import {TREE_FLATTEN_DEFS, makeDefaultTreeFlattenParams} from "../TilesTreeFlatten";
import {CGroundPainter, GROUND_PAINT_DEFS, makeDefaultGroundPaintParams} from "../GroundPaint";
import {GlobalScene} from "../LocalFrame";
import {par} from "../par";
import {addAlignedGlobe, updateAlignedGlobe} from "../Globe";
import {showHider} from "../KeyBoardHandler";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {SeaLevelSurface} from "../water/SeaLevelSurface";
import {SeaLevelInundation} from "../water/SeaLevelInundation";
import {InundationMeshCollector} from "../water/InundationBuildings";
import {InundationArrows} from "../water/InundationArrows";
import {roundIfClose, scaleF2M} from "../utils";
import {setupRefractionGUI} from "../atmosphere/refractionSettings";
import {
    defaultSourcesEnabled,
    filterSourcesForServerless,
    filterToCustomAndOfflineSources,
    findOSMWaterSource,
    namedTerrainSources,
    OSM_WATER_COLOR,
    pickAvailableSourceType,
    waterColorForCustomSource,
} from "../terrainSourceUtils";
import {getEnv} from "../envUtils";
import {ServiceAvailability} from "../ServiceAvailability";
import {isPaidTileSource, pickFreeSourceType} from "../paidTileProviders";
import {badTextureUrls} from "../QuadTreeTileCache";
import {identifyServiceFromUrl} from "../TileUsageTracker";
import {
    disposeAttributionOverlay,
    setElevationAttribution,
    setMapAttribution,
    setTilesAttribution
} from "../AttributionOverlay";
import {t} from "../i18n";
import {attachLatLonInputs} from "../CoordinateInput";

/**
 * Static map of token names to their build-time values.
 * Webpack's dotenv-webpack only replaces literal process.env.X references,
 * so dynamic access like process.env[variable] always yields undefined.
 * This object gives us a runtime-indexable lookup that webpack can still populate.
 */
// ONLY the tokens that a source actually declares via `requiredToken`, which today
// is Mapbox and MapTiler. Those two are unavoidably public: the browser fetches
// those tiles directly, so the credential has to be in the page.
//
// CESIUM_ION_TOKEN and GOOGLE_MAPS_API_KEY are deliberately NOT here. They are read
// from Globals.userData - the rehost.php?getuser response - which gates them on
// group membership and remaining daily quota (see providerCredential below). Naming
// them here would have no reader, but dotenv-webpack substitutes every literal
// process.env.X reference, so it baked both into the public bundle and silently
// defeated that gate: anyone could read them out of the JavaScript without an
// account. Do not add a token to this map unless a source's `requiredToken` needs it.
const BUILD_TIME_TOKENS = {
    MAPBOX_TOKEN: process.env.MAPBOX_TOKEN,
    MAPTILER_KEY: process.env.MAPTILER_KEY,
};

/**
 * Check if a source's required API token is available.
 * Returns true if no token is required, or if the token is set to a real value.
 * Tokens that are missing, empty, or set to "EXAMPLEKEY" are treated as absent.
 */
// Deep copy of a brush dab list ({lla:[..], r, ...} objects) for serialization in
// either direction. Both the "Remove Geometry" and "Paint On Ground" lists are
// mutated IN PLACE by their brushes (append) and by their reset (length = 0), so a
// shallow copy of the containing params object would leave the serialized blob
// sharing the live array.
function copyDabs(dabs) {
    return Array.isArray(dabs) ? dabs.map(d => ({...d, lla: [...d.lla]})) : [];
}

// A diagram can specify a contrasting ground without adding a second surface
// over the terrain. All flat tiles share the same texture and shadow material.
function flatMapTexture(color) {
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))
        return SITREC_APP + "data/images/grey-256x256.png?v=1";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 2, 2);
    return canvas.toDataURL();
}

function hasRequiredToken(sourceDef) {
    if (!sourceDef.requiredToken) return true;
    const token = getEnv(sourceDef.requiredToken, BUILD_TIME_TOKENS[sourceDef.requiredToken]);
    return token && token !== "EXAMPLEKEY";
}

// Resolve a tile-provider credential, preferring the user's own key over Sitrec's
// shared one. Returns {value, isOwn}.
//
// isOwn matters beyond bookkeeping: the canUse3DBuildings permission exists to protect
// Sitrec's SHARED key from being spent by everyone. A user who supplied their own key is
// spending their own money, so that gate does not apply to them.
function providerCredential(byokId, sharedValue) {
    const own = getCachedKey(byokId);
    return {value: own || sharedValue || null, isOwn: !!own};
}

// Which 3D-building sources this user can actually reach: the permission gate, plus
// whichever provider credential is available (Sitrec's shared one, or their own).
//
// Exported because the Settings menu offers a "3D Buildings" startup preference, and it
// must be hidden from exactly the users whose Terrain menu would not show the toggle
// either - otherwise the preference is a switch wired to nothing.
export function buildingSourceAvailability() {
    const allowed3DBuildingGroups = [3, 2, 9, 14, 19]; // Admin, Registered, Verified, Sitrec Members, Sitrec Plus
    const userGroups = Array.isArray(Globals.userData?.userGroups) ? Globals.userData.userGroups : [];
    const hasGroupPermission = userGroups.some(group => allowed3DBuildingGroups.includes(group));
    const canUse3DBuildings = Globals.userData?.canUse3DBuildings ?? hasGroupPermission;

    const cesium = providerCredential("cesium-ion", Globals.userData?.CESIUM_ION_TOKEN);
    const google = providerCredential("google-maps", Globals.userData?.GOOGLE_MAPS_API_KEY);

    return {
        canUse3DBuildings,
        hasCesium: (canUse3DBuildings || cesium.isOwn) && !!cesium.value,
        hasGoogle: (canUse3DBuildings || google.isOwn) && !!google.value,
    };
}
export class CNodeTerrainUI extends CNode {
    constructor(v) {

        // Hijack the ID as we want to use it for the terain node
        const initialID = v.id
        v.id = "terrainUI"
        super(v);
        allowAnimationProperties(this, "transparency", "highlightSunReflection", "glintTolerance", "glintColor",
            "glintTransparency", "glintBlink", "glintUseLookCamera", "showSunArrows",
            "oceanSurfaceTransparency");

//        console.log("CNodeTerrainUI: constructor with \n" + JSON.stringify(v));

        assert (v.terrain === undefined, "CNodeTerrainUI: terrain node already exists, please remove it from the sit file")

        //this.debugLog = true;

        this.lat = v.lat;
        this.lon = v.lon;
        this.nTiles = v.nTiles;
        this.zoom = v.zoom;
        this.elevationScale = v.elevationScale ?? 1;
        this.textureDetail = v.textureDetail ?? 1;
        this.elevationDetail = v.elevationDetail ?? 1;
        this.transparency = v.transparency ?? 1;
        this.highlightSunReflection = v.highlightSunReflection ?? false;
        this.glintTolerance = v.glintTolerance ?? 5;
        this.glintColor = v.glintColor ?? 0xff00ff;
        this.glintTransparency = v.glintTransparency ?? 0;
        this.glintBlink = v.glintBlink ?? false;
        this.glintUseLookCamera = v.glintUseLookCamera ?? false;
        this.showSunArrows = v.showSunArrows ?? false;
        this.addSimpleSerials(["highlightSunReflection", "glintTolerance", "glintColor", "glintTransparency", "glintBlink", "glintUseLookCamera", "showSunArrows"]);
        // Global tile-LOD detail for 3D buildings (screen-space-error target, px). Admin-only
        // control (cost: lower = more billed tile fetches). Not serialized.
        this.buildingErrorTarget = 20;

        this._layer = null;

        this.layer = v.layer ?? null;


        // Default screen-space-error targets in pixels. A texel covering more
        // than this many screen pixels triggers refinement. Lower → sharper +
        // more tiles; higher → coarser + faster. Texture is held tighter than
        // elevation since elevation errors mainly affect silhouettes.
        // (Old "subdivideSize" units were a fudged screenFraction*1024 metric;
        // these are real pixels.) Map sources can override via mapDef.errorTargetPixels.
        this.elevationErrorTarget = 4.0;
        this.textureErrorTarget = 1.5;

        this.adjustable = v.adjustable ?? true;

        this.updateWhilePaused = true;


        this.refresh = false;


        this.mapSources = configParams?.customMapSources ?? {};

        // Backfill the OSM water fill colour (#AAD3DF) that the Water
        // Reflection effect keys off. config/config.js is per-install and not
        // checked in, so existing installs would otherwise silently lack it.
        // A config that sets waterColor itself always wins. The equivalent
        // backfill for env-defined sources is in the SITREC_CUSTOM_MAP_* parser
        // below, which keys off the URL rather than the source name.
        for (const key of ["osm", "osmHighlight"]) {
            const source = this.mapSources[key];
            if (source && typeof source === "object" && source.waterColor === undefined) {
                source.waterColor = [...OSM_WATER_COLOR];
            }
        }

        // add the default map sources, wireframe and flat shading
        const flatTexture = flatMapTexture(v.flatMapColor);
        this.mapSources = {
            ...this.mapSources,
            NoClouds: {
                allowInServerless: true,
                name: "Blue Marble (No Clouds)",
                mapURL: (z, x, y) => {
                    return SITREC_APP + `data/maps/no_clouds_4k/${z}/${x}/${y}.jpg`;
                },
                maxZoom: 3,
                attribution: "Credit: NASA Earth Observatory",
                termsURL: "https://www.nasa.gov/nasa-brand-center/images-and-media/",
            },
            wireframe: {
                allowInServerless: true,
                name: "Wireframe",
                mapURL: (z, x, y) => {
                    return null;
                },
                maxZoom: 15,
            },
            FlatShading: {
                allowInServerless: true,
                offlineSafe: true,
                name: "Flat Shading",
                mapURL: () => flatTexture,
                maxZoom: 15,
            },
            OceanSurface: {
                allowInServerless: true,
                offlineSafe: true,
                name: "Ocean Surface",
                mapURL: (z, x, y) => {
                    return SITREC_APP + "data/images/28_sea water texture-seamless.jpg";
                },
                maxZoom: 18, // this is the level at which the ocean tile is ideally physically real sized
                generateMipmaps: true,
            },
            ElevationColor: {
                allowInServerless: true,
                name: "Elevation Pseudo-Color",
                isElevationColor: true,
                maxZoom: 18,   // for ocean tiles to work, this should be the same as for Ocean Surface
                colorBands: [
                    { altitude: 1,      color: { red: 0, green: 0, blue: 255 } }, // Blue for water/low elevation
                    { altitude: 1,      color: { red: 140, green: 176, blue: 130 } }, // Green start
                   // { altitude: 1206*3, color: { red: 140, green: 176, blue: 130 } },
                    { altitude: 1901*3, color: { red: 214, green: 231, blue: 212 } },
                    { altitude: 2182*3, color: { red: 240, green: 241, blue: 181 } },
                    { altitude: 2464*3, color: { red: 251, green: 222, blue: 154} },
                    { altitude: 2808*3, color: { red: 217, green: 181, blue: 105 } },
                    { altitude: 3053*3, color: { red: 209, green: 209, blue: 209 } },
                    { altitude: 3312*3, color: { red: 255, green: 255, blue: 2555 } },
                ]
            }
        }

        // local debugging, add a color test map
        //if (isLocal) {
            this.mapSources = {
                ...this.mapSources,
                RGBTest: {
                    allowInServerless: true,
                    name: "RGB Test",
                    mapURL: (z, x, y) => {
                        return SITREC_APP + "data/images/colour_bars_srgb-255-128-64.png?v=1";
                    },
                    maxZoom: 15,
                },
                // GridTest: {
                //     name: "Grid Test",
                //     mapURL: (z, x, y) => {
                //         return SITREC_APP + "data/images/grid.png?v=1";
                //     },
                //     maxZoom: 15,
                // },
                ElevationBitmap: {
                    name: "Elevation Bitmap",
                    mapURL: (z, x, y) => {
                        return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
                    },
                    attribution: "Terrain: USGS, NOAA & contributors",
                    termsURL: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
                },

                Debug: {
                    allowInServerless: true,
                    offlineSafe: true,
                    name: "Debug Info",
                    isDebug: true,
                    maxZoom: 20,
                },

                Local: {
                    allowInServerless: true,
                    offlineSafe: true,
                    name: "Local Tiles",
                    mapURL: (z,x,y) => {
                        return `${SITREC_TERRAIN}imagery/esri/${z}/${y}/${x}.jpg`
                    },

                    maxZoom: 8,
                    minZoom: 0,
                    tileSize: 256,
                    attribution: "Powered by Esri",
                    termsURL: "https://www.esri.com/en-us/legal/terms/data-attributions",
                    // Local Esri imagery: texels are pre-baked at modest zoom,
                    // so allow finer screen-space error before refining further.
                    errorTargetPixels: 0.5,
                },


                // osm_buggy: {
                //     name: "Open Streetmap BUGGY for testing",
                //     mapURL: (z,x,y) => {
                //
                //
                //         const url = `https://c.tile.openstreetmap.org/${z}/${x}/${y}.png`
                //
                //         // simulate a failed tile load 5% of the time at zoom 4 and above
                //         // use a hash of the url to get a consistent failure pattern
                //         // Equivalent to using Math.random, but consistent for each tile
                //         if (z >= 4 && md5AsFloat(url) < 0.25) {
                //             return "https://invalid.url/${z}/${x}/${y}.png";
                //         }
                //
                //         return url;
                //
                //     },
                //     maxZoom: 17,
                //     supportsOceanSurface: true, // OpenStreetMap can have ocean surface overlay
                //
                // },
                //
                // Debuggy: {
                //     name: "Debug Info with Failures",
                //     isDebug: true,
                //     maxZoom: 20,
                //     failurePct: 5,
                //     ignoreTileLoadingErrors: true,
                //     mapURL: (z,x,y) => {
                //         return "https://invalid.url/doesnotexist.png";
                //     },
                // }



            }
        //}

        // add any mapsources defined in the environment variable
        // this allows Docker builds, etc, to specify different map sources
        // a map source definition should be a JSON string
        // like:
        // env[SITREC_MAPTYPE_MAPBOX] = "{\"name\":\"MapBox\",\"urlTemplate\":\"https://api.mapbox.com/v4/mapbox.{layer}/{z}/{x}/{y}@2x.jpg80?access_token=YOUR_MAPBOX_TOKEN\",\"layers\":{\"satellite\":{\"type\":\"jpg\"}},\"layer\":\"satellite\",\"minZoom\":0,\"maxZoom\":18,\"supportsOceanSurface\":true}"

        // iterate over all Globals.env keys
        // if the key starts with SITREC_MAPTYPE_, then we parse the value as JSON
        // and add it to the mapSources
        if (Globals.env) {
            for (const envKey in Globals.env) {
                if (envKey.startsWith('SITREC_MAPTYPE_')) {
                    try {
                        const mapConfig = JSON.parse(Globals.env[envKey]);
                        // Extract the map type name from the env key (e.g., SITREC_MAPTYPE_MAPBOX -> MapBox)
                        const mapTypeName = envKey.replace('SITREC_MAPTYPE_', '');
                        
                        // If the config has a urlTemplate, convert it to a mapURL function
                        if (mapConfig.urlTemplate) {
                            const template = mapConfig.urlTemplate;
                            mapConfig.mapURL = (z, x, y) => {
                                let url = template
                                    .replace('{z}', z)
                                    .replace('{x}', x)
                                    .replace('{y}', y);
                                
                                // Replace layer placeholder if specified
                                if (mapConfig.layer) {
                                    url = url.replace('{layer}', mapConfig.layer);
                                }
                                
                                return url;
                            };
                            // Remove the template property as it's no longer needed
                            delete mapConfig.urlTemplate;
                        }
                        
                        // Add to mapSources using the extracted name
                        this.mapSources[mapTypeName] = mapConfig;
                        console.log(`Added map source from environment: ${mapTypeName}`, mapConfig.name);
                    } catch (e) {
                        console.error(`Failed to parse map source from ${envKey}:`, e);
                    }
                }
            }
        }

        // Add custom map sources from SITREC_CUSTOM_MAP_<NAME>_* env vars.
        // Scans Globals.env for keys matching SITREC_CUSTOM_MAP_<NAME>_URL,
        // groups related properties by <NAME>, and creates a source entry for each.
        // Exclude _TERMS_URL: it's a per-source property that also ends in _URL, so it
        // would otherwise be misread as a separate source named "<NAME>_TERMS".
        if (Globals.env) {
            for (const key in Globals.env) {
                const match = key.match(/^SITREC_CUSTOM_MAP_(.+)_URL$/);
                if (match && !key.endsWith('_TERMS_URL') && Globals.env[key]) {
                    const name = match[1];
                    const prefix = `SITREC_CUSTOM_MAP_${name}_`;
                    const template = Globals.env[key];
                    // SITREC_CUSTOM_MAP_<NAME>_ZOFFSET (integer, default 0) is ADDED to
                    // the tile z before it is substituted into the {z} placeholder; e.g.
                    // ZOFFSET=-1 requests one zoom level coarser. 0 is a no-op. Lets a
                    // source whose tiling is offset from Sitrec's standard slippy-map z
                    // be aligned without code changes.
                    const zOffset = parseInt(Globals.env[prefix + 'ZOFFSET']) || 0;
                    // MIN_ZOOM (default 0) is the lowest zoom this source serves; below it the
                    // terrain shows a placeholder tile rather than requesting one (QuadTreeMapTexture).
                    // A negative ZOFFSET also raises the effective minimum so the requested
                    // z + ZOFFSET can never go below 0 — no invalid negative-{z} requests, whatever
                    // MIN_ZOOM is (this generalizes the manual "set minZoom" workaround). The
                    // Math.max(0, …) in mapURL below is a final guard.
                    let minZoom = parseInt(Globals.env[prefix + 'MIN_ZOOM']) || 0;
                    if (zOffset < 0) minZoom = Math.max(minZoom, -zOffset);
                    const sourceKey = `CustomMap_${name}`;
                    this.mapSources[sourceKey] = {
                        name: Globals.env[prefix + 'NAME'] || `Custom Map (${name})`,
                        xyzTemplate: template, zOffset,
                        mapURL: (z, x, y) => template.replace('{z}', Math.max(0, z + zOffset)).replace('{x}', x).replace('{y}', y),
                        maxZoom: parseInt(Globals.env[prefix + 'MAX_ZOOM']) || 20,
                        minZoom: minZoom,
                        attribution: Globals.env[prefix + 'ATTRIBUTION'] || "",
                        termsURL: Globals.env[prefix + 'TERMS_URL'] || "",
                        allowInServerless: true,
                    };
                    // MAPPING (EPSG number, e.g. 4326) selects the tile projection, like a
                    // config.js source's `mapping`. Default is web-mercator (3857); set 4326 for
                    // equirectangular / CRS84 tile sources (e.g. a WMTS GoogleCRS84Quad layer).
                    if (Globals.env[prefix + 'MAPPING']) {
                        this.mapSources[sourceKey].mapping = parseInt(Globals.env[prefix + 'MAPPING']);
                    }
                    // WATER_COLOR ("170,211,223" or "#AAD3DF") is the flat colour this source
                    // paints water with. Water Reflection finds water by matching the map texture
                    // against it, so a source without one gets no reflection — which is why the
                    // standard OSM tile servers are recognised by URL and given OSM's fill
                    // automatically. An explicit value always wins, and is the way to support a
                    // self-hosted or restyled OSM whose water is some other colour.
                    const waterColor = waterColorForCustomSource(Globals.env[prefix + 'WATER_COLOR'], template);
                    if (waterColor !== undefined) {
                        this.mapSources[sourceKey].waterColor = waterColor;
                    }
                    console.log(`Added custom map source from env: ${sourceKey}`, this.mapSources[sourceKey].name);
                }
            }
        }

        this.mapSources = namedTerrainSources(this.mapSources);

        // SITREC_ENABLE_DEFAULT_MAP_SOURCES=false strips the built-in internet providers
        // (ESRI, MapBox, MapTiler, EOX, …), keeping only the env-defined CustomMap_* sources
        // and the offline-safe built-ins (Local, Debug, Flat Shading, Ocean Surface).
        if (!defaultSourcesEnabled(getEnv("SITREC_ENABLE_DEFAULT_MAP_SOURCES", process.env.SITREC_ENABLE_DEFAULT_MAP_SOURCES))) {
            this.mapSources = filterToCustomAndOfflineSources(this.mapSources, /^CustomMap_/);
        }

        if (isServerless) {
            this.mapSources = filterSourcesForServerless(this.mapSources);
        }

        // extract a K/V pair from the mapSources
        // for use in the GUI.
        // key is the name, value is the id
        this.mapTypesKV = {}
        for (const mapType in this.mapSources) {
            const mapDef = this.mapSources[mapType];
            if (!mapDef.excludeFromMenu && hasRequiredToken(mapDef)) {
                this.mapTypesKV[mapDef.name] = mapType
            }
        }


        // This is the default map type if none specificed in the Sit file
        // Use DOCKER_MAP_TYPE if building for Docker, otherwise use DEFAULT_MAP_TYPE
        // Map type precedence: runtime DOCKER_MAP_TYPE override -> runtime DEFAULT_MAP_TYPE
        // (the documented main knob, incl. CustomMap_<NAME>) -> build-time values -> "Debug".
        // getEnv("X") with no fallback is a RUNTIME-only read (window.__SITREC_ENV__ from the
        // Docker entrypoint). Runtime values must win over build-time baked ones, so a
        // DEFAULT_MAP_TYPE in a container .env is honoured even if the image happened to bake
        // a legacy DOCKER_MAP_TYPE. DOCKER_* is only an optional Docker-only override.
        // Serverless builds used to force "Local" here, which made a static deploy with no
        // tile mirror unusable: filterSourcesForServerless() has already dropped every
        // internet provider, so the app opened on a source whose tiles all 404. The env
        // value is now read in serverless too. It costs nothing when it names a stripped
        // source — pickAvailableSourceType() only accepts a defaultType that still exists
        // and otherwise falls back to "Local", exactly as before — and it is what lets a
        // static deploy make a CustomMap_<NAME> (which does survive the filter) its default.
        const defaultMapType = getEnv("DOCKER_MAP_TYPE")
            || getEnv("DEFAULT_MAP_TYPE")
            || (process.env.DOCKER_BUILD ? process.env.DOCKER_MAP_TYPE : "")
            || process.env.DEFAULT_MAP_TYPE
            || (isServerless ? "Local" : "Debug");

        // map type from the terrain object in a saved sitch, or default to configured default.
        // quickTerrain mode (testAll=2) always forces Debug terrain for speed.
        // Regression mode no longer forces Local globally; tests that need Local should pass
        // mapType=Local explicitly in the URL.
        const regressionForceLocalTerrain =
            Globals.regression
            && typeof window !== "undefined"
            && new URLSearchParams(window.location.search).get("regressionLocalTerrain") === "1";
        const requestedMapType = Globals.quickTerrain
            ? "Debug"
            : (regressionForceLocalTerrain ? "Local" : v.mapType);
        this.mapType = pickAvailableSourceType({
            sources: this.mapSources,
            requestedType: requestedMapType,
            defaultType: defaultMapType,
        });

        this.gui = guiMenus.terrain;
        this.mapTypeMenu = this.gui.add(this, "mapType", this.mapTypesKV).listen().name(t("terrainUI.mapType.label"))
            .tooltip(t("terrainUI.mapType.tooltip"))

        // The "Combine Terrain with OSM" control lives in the Water Reflection
        // folder (CNodeWaterReflection) — it exists to serve that effect. Only
        // the compatibility test lives here, since this owns mapSources.

//////////////////////////////////////////////////////////////////////////////////////////
        // same for elevation sources
        this.elevationSources = {
            ...namedTerrainSources(configParams?.customElevationSources),
            // and some defaults
            Flat: {
                allowInServerless: true,
                offlineSafe: true,
                name: "Flat",
                url: "",
                maxZoom: 20,
                minZoom: 0,
                tileSize: 256,
                attribution: "",
            },
            Local: {
                allowInServerless: true,
                offlineSafe: true,
                name: "Local Tiles",
                // Tiles stored in sitrec-terrain/elevation/z/x/y.png
                mapURL: (z,x,y) => {
                    return `${SITREC_TERRAIN}elevation/${z}/${x}/${y}.png`
                },

                maxZoom: 6,
                minZoom: 0,
                tileSize: 256,
                attribution: "Elevation: USGS, NOAA & contributors",
                termsURL: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
            }
        }
        // Add custom elevation sources from SITREC_CUSTOM_ELEVATION_<NAME>_* env vars.
        // Exclude _TERMS_URL (a per-source property that also ends in _URL), as for maps.
        if (Globals.env) {
            for (const key in Globals.env) {
                const match = key.match(/^SITREC_CUSTOM_ELEVATION_(.+)_URL$/);
                if (match && !key.endsWith('_TERMS_URL') && Globals.env[key]) {
                    const name = match[1];
                    const prefix = `SITREC_CUSTOM_ELEVATION_${name}_`;
                    const template = Globals.env[key];
                    // SITREC_CUSTOM_ELEVATION_<NAME>_ZOFFSET (integer, default 0) is ADDED
                    // to the tile z before it is substituted into {z}, exactly like the
                    // custom-map ZOFFSET above. 0 is a no-op.
                    const zOffset = parseInt(Globals.env[prefix + 'ZOFFSET']) || 0;
                    // MIN_ZOOM (default 0) gates the low end (below it the elevation system
                    // uses a zero-elevation placeholder, no request); a negative ZOFFSET also
                    // raises the effective minimum so z + ZOFFSET never goes below 0. Same as
                    // the custom-map handling above. Math.max(0, …) in mapURL is a final guard.
                    let minZoom = parseInt(Globals.env[prefix + 'MIN_ZOOM']) || 0;
                    if (zOffset < 0) minZoom = Math.max(minZoom, -zOffset);
                    const sourceKey = `CustomElevation_${name}`;
                    const source = {
                        name: Globals.env[prefix + 'NAME'] || `Custom Elevation (${name})`,
                        xyzTemplate: template, zOffset,
                        mapURL: (z, x, y) => template.replace('{z}', Math.max(0, z + zOffset)).replace('{x}', x).replace('{y}', y),
                        maxZoom: parseInt(Globals.env[prefix + 'MAX_ZOOM']) || 15,
                        minZoom: minZoom,
                        tileSize: 256,
                        attribution: Globals.env[prefix + 'ATTRIBUTION'] || "",
                        termsURL: Globals.env[prefix + 'TERMS_URL'] || "",
                        allowInServerless: true,
                    };
                    if (Globals.env[prefix + 'MAPPING']) {
                        source.mapping = parseInt(Globals.env[prefix + 'MAPPING']);
                    }
                    this.elevationSources[sourceKey] = source;
                    console.log(`Added custom elevation source from env: ${sourceKey}`, source.name);
                }
            }
        }

        // SITREC_ENABLE_DEFAULT_ELEVATION_SOURCES=false strips the built-in internet elevation
        // providers (AWS Terrarium, etc.), keeping only the env-defined CustomElevation_* sources
        // and the offline-safe built-ins (Flat, Local).
        if (!defaultSourcesEnabled(getEnv("SITREC_ENABLE_DEFAULT_ELEVATION_SOURCES", process.env.SITREC_ENABLE_DEFAULT_ELEVATION_SOURCES))) {
            this.elevationSources = filterToCustomAndOfflineSources(this.elevationSources, /^CustomElevation_/);
        }

        if (isServerless) {
            this.elevationSources = filterSourcesForServerless(this.elevationSources);
        }
        // and the KV pair for the GUI
        this.elevationTypesKV = {}
        for (const elevationType in this.elevationSources) {
            const elevationDef = this.elevationSources[elevationType]
            if (hasRequiredToken(elevationDef)) {
                this.elevationTypesKV[elevationDef.name] = elevationType
            }
        }

        // Same precedence as the map type: runtime DOCKER_ELEVATION_TYPE -> runtime
        // DEFAULT_ELEVATION_TYPE -> build-time values -> "Flat". Runtime wins over build-time.
        const defaultElevationType = getEnv("DOCKER_ELEVATION_TYPE")
            || getEnv("DEFAULT_ELEVATION_TYPE")
            || (process.env.DOCKER_BUILD ? process.env.DOCKER_ELEVATION_TYPE : "")
            || process.env.DEFAULT_ELEVATION_TYPE
            || (isServerless ? "Local" : "Flat");

        // quickTerrain mode (testAll=2) always forces Flat elevation for speed.
        // Regression mode no longer forces Local globally; tests that need Local should pass
        // elevationType=Local explicitly in the URL.
        const requestedElevationType = Globals.quickTerrain
            ? "Flat"
            : (regressionForceLocalTerrain ? "Local" : v.elevationType);
        this.elevationType = pickAvailableSourceType({
            sources: this.elevationSources,
            requestedType: requestedElevationType,
            defaultType: defaultElevationType,
        })
        // add the menu
        this.elevationTypeMenu = this.gui.add(this, "elevationType", this.elevationTypesKV).listen().name(t("terrainUI.elevationType.label"))
            .tooltip(t("terrainUI.elevationType.tooltip"))

        this.elevationTypeMenu.onChange(() => this.onElevationTypeChanged())


/////////////////////////////////////////////////////

        assert(this.lat !== undefined, "CNodeTerrainUI: lat must be defined")

        this.oldLat = this.lat;
        this.oldLon = this.lon;
        this.oldZoom = this.zoom;
        this.oldNTiles = this.nTiles;
        this.oldElevationScale = this.elevationScale;


        this.mapTypeMenu.onChange(v => this.onMapTypeMenuChanged(v));

        this.debugElevationGrid = false;

       // if (v.fullUI) {

            this.latController = this.gui.add(this, "lat", -85, 85, .001).name(t("terrainUI.lat.label")).onChange(v => {
                this.flagForRecalculation()
                this.startLoading = false;
            }).onFinishChange(v => {
                this.startLoading = true
            }).tooltip(t("terrainUI.lat.tooltip"))


            this.lonController = this.gui.add(this, "lon", -180, 180, .001).name(t("terrainUI.lon.label")).onChange(v => {
                this.flagForRecalculation()
                this.startLoading = false;
            }).onFinishChange(v => {
                this.startLoading = true
            }).tooltip(t("terrainUI.lon.tooltip"))

            // Same coordinate handling as the Camera/Target Lat/Lon boxes: any
            // format is accepted, and a full pair pasted into either box fills
            // in both.
            attachLatLonInputs(this.latController, this.lonController, () => {
                this.startLoading = true;
            })

            this.zoomController = this.gui.add(this, "zoom", 2, 15, 1).name(t("terrainUI.zoom.label")).onChange(v => {
                this.flagForRecalculation()
                this.startLoading = false;
            }).onFinishChange(v => {
                this.startLoading = true
            }).tooltip(t("terrainUI.zoom.tooltip"))

            this.nTilesController = this.gui.add(this, "nTiles", 1, 8, 1).name(t("terrainUI.nTiles.label")).onChange(v => {
                this.flagForRecalculation()
                this.startLoading = false;
            }).onFinishChange(v => {
                this.startLoading = true
            }).tooltip(t("terrainUI.nTiles.tooltip"))


            // adds a button to refresh the terrain
            this.gui.add(this, "doRefresh").name(t("terrainUI.refresh.label"))
                .tooltip(t("terrainUI.refresh.tooltip"))



            // Group the assorted tweak/debug controls into a "Terrain Tweaks" sub-folder to
            // keep the top-level Terrain menu uncluttered. Re-created each time the terrain UI
            // builds (per sitch), like the controllers it holds, so it self-heals on reload.
            this.terrainTweaks = this.gui.addFolder("Terrain Tweaks").close()
                .tooltip("Holds detail, display and debug settings for the terrain and the 3D buildings.");
            this.buildGlintsGUI();

            // a toggle to show or hide the debug elevation grid

            this.terrainTweaks.add(this, "debugElevationGrid").name(t("terrainUI.debugGrids.label")).onChange(v => {
                this.terrainNode.refreshDebugGrids();
            }).tooltip(t("terrainUI.debugGrids.tooltip"))


            this.zoomToTrackSwitchObject = new CNodeSwitch({
                id: "zoomToTrack", kind: "Switch",
                inputs: {"-": "null"}, desc: "Zoom to track",
                tooltip: "Pick a track to fit the terrain to it. This sets lat, lon and zoom to cover the track over the sitch frames, then loads the terrain again.",
            }, this.gui).onChange(track => {
                this.zoomToTrack(track)
            })
        // }

        this.elevationScaleController = this.terrainTweaks.add(this, "elevationScale", 0, 10, 0.1).name(t("terrainUI.elevationScale.label")).onFinishChange(v => {
            this.flagForRecalculation()
            this.startLoading = true
        }).elastic(10, 100)
            .tooltip(t("terrainUI.elevationScale.tooltip"))

        this.transparencyController = this.terrainTweaks.add(this, "transparency", 0, 1, 0.01).name(t("terrainUI.terrainOpacity.label"))
            .tooltip(t("terrainUI.terrainOpacity.tooltip"))
            .onChange(v => {
                if (this.terrainNode && this.terrainNode.maps) {
                    for (const mapID in this.terrainNode.maps) {
                        const map = this.terrainNode.maps[mapID].map;
                        if (map && map.tileCache) {
                            for (const z in map.tileCache) {
                                for (const x in map.tileCache[z]) {
                                    for (const y in map.tileCache[z][x]) {
                                        const tile = map.tileCache[z][x][y];
                                        if (tile && tile.mesh && tile.mesh.material) {
                                            if (tile.mesh.material.uniforms && tile.mesh.material.uniforms.transparency) {
                                                tile.mesh.material.uniforms.transparency.value = v;
                                                tile.mesh.material.transparent = v < 1;
                                                tile.mesh.material.needsUpdate = true;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                // The same control fades the 3D buildings (Google Photorealistic / OSM 3D Tiles).
                if (this.buildingsNode) this.buildingsNode.setOpacity(v);
            })

        // Note: Tile Segments is controlled via the global settings menu in CustomSupport.js
        // No local UI controller needed here

        this.disableDynamicSubdivision = false;
        if (isLocal) {

            this.textureDetailController = this.terrainTweaks.add(this, "textureDetail", 0.1, 3, 0.1)
                .name(t("terrainUI.textureDetail.label"))
                .tooltip(t("terrainUI.textureDetail.tooltip"))
                .onChange(() => this.requestSubdivisionPass())

            this.elevationDetailController = this.terrainTweaks.add(this, "elevationDetail", 0.1, 3, 0.1)
                .name(t("terrainUI.elevationDetail.label"))
                .tooltip(t("terrainUI.elevationDetail.tooltip"))
                .onChange(() => this.requestSubdivisionPass())

            this.disableDynamicSubdivisionController = this.terrainTweaks.add(this, "disableDynamicSubdivision").name(t("terrainUI.disableDynamicSubdivision.label"))
                .tooltip(t("terrainUI.disableDynamicSubdivision.tooltip"))
        }


        // terrain serializaton is handled by CustomSupport.js getCustomSitchString()
        // this.addSimpleSerial("debugElevationGrid")
        // this.addSimpleSerial("elevationScale")
        // this.addSimpleSerial("mapType")
        // this.addSimpleSerial("elevationType")

        this.dynamic = v.dynamic ?? false;
        
        // Mirror this.dynamic to Globals.dynamicSubdivision
        Globals.dynamicSubdivision = this.dynamic;
        
        this.dynamicController = this.terrainTweaks.add(this, "dynamic").name(t("terrainUI.dynamicSubdivision.label")).tooltip(t("terrainUI.dynamicSubdivision.tooltip")).onChange(v => {
            // 3D building tiles require dynamic subdivision.
            // Prevent disabling while buildings are active.
            if (!v && this.showBuildings) {
                this.dynamic = true;
                Globals.dynamicSubdivision = true;
                if (this.dynamicController) this.dynamicController.updateDisplay();
                return;
            }

            // Update the global mirror
            Globals.dynamicSubdivision = v;

            this.updateUIVisibility();
            this.terrainNode.reloadMap(this.mapType);
            // Toggling dynamic ON rebuilds the texture map down to its coarse
            // root; re-arm the subdivision grace so it refines on a static
            // camera (same fix as the Layer/Map Type handlers). Harmless when
            // toggling OFF — the subdivision driver ignores grace when !dynamic.
            this.requestSubdivisionPass();

            // Update globe visibility based on new state
            this.updateGlobeVisibility();

            // Update grey sphere visibility based on new state
            this.terrainNode.updateGreySphereVisibility();
        });

        // 3D Buildings support
        this.buildingsSource = v.buildingsSource ?? "google-photorealistic";
        this.buildingsNode = null;
        // Tracks whether basemap imagery fetching is currently suppressed, so
        // updateTerrainAndOceanVisibility() can spot the un-suppress transition.
        this.mapImagerySuppressed = false;
        // "Flatten Trees" heuristics — one stable object shared by reference
        // with the buildings node and all GUI controls. Serialized as a whole
        // via modSerialize/modDeserialize (merged, not replaced, on load).
        this.treeFlattenParams = makeDefaultTreeFlattenParams();
        // "Paint On Ground" — same deal: one stable object shared by reference with
        // the painter and all GUI controls, holding the params AND the ordered dab
        // list, serialized as a whole (merged, not replaced, on load).
        this.groundPaintParams = makeDefaultGroundPaintParams();
        // The painter reads terrainNode / buildingsNode lazily each pass, so it can
        // be built before either exists.
        this.groundPainter = new CGroundPainter(this);
        // V5 material modes for buildings: "photo" / "flat" / "halfPhoto".
        // Mode change applies to future tile loads only.
        this.buildingsMaterialMode = v.buildingsMaterialMode ?? "photo";
        // lil-gui addColor requires a defined hex; default keyed to source
        // family (warm concrete for photogrammetric, neutral for OSM). The
        // plugin still treats this as "unset" only if explicitly null at
        // construction; here we just give the picker a starting value.
        this.buildingsFlatColor = v.buildingsFlatColor
            ?? (this.buildingsSource === "google-photorealistic" ? 0xc0b8a8 : 0xb8b4ac);
        this.addSimpleSerial("buildingsMaterialMode");
        this.addSimpleSerial("buildingsFlatColor");
        this.showOceanSurface = v.showOceanSurface ?? false;
        this.oceanSurfaceLevelFeet = v.oceanSurfaceLevelFeet ?? 0;
        this.oceanSurfaceDatumOffset = v.oceanSurfaceDatumOffset ?? 0;
        this.oceanSurfaceWidthKm = v.oceanSurfaceWidthKm ?? 40;
        this.oceanSurfaceTransparent = v.oceanSurfaceTransparent ?? false;
        this.oceanSurfaceTransparency = v.oceanSurfaceTransparency ?? 50;
        this.oceanSurfaceInundation = v.oceanSurfaceInundation ?? false;
        this.oceanSurfaceUse3D = v.oceanSurfaceUse3D ?? false;
        this.oceanSurfaceFlowArrows = v.oceanSurfaceFlowArrows ?? false;
        this.oceanSurfaceDetailRadiusKm = v.oceanSurfaceDetailRadiusKm ?? 5;
        // The calculated grid is not serialized, so neither is its view lock.
        this.oceanSurfaceCalculationLocked = false;
        this.inundationStatus = "Off";
        this.addSimpleSerials(["showOceanSurface", "oceanSurfaceLevelFeet", "oceanSurfaceDatumOffset", "oceanSurfaceWidthKm",
            "oceanSurfaceTransparent", "oceanSurfaceTransparency", "oceanSurfaceInundation", "oceanSurfaceUse3D", "oceanSurfaceFlowArrows", "oceanSurfaceDetailRadiusKm"]);
        this.oceanSurfaceGroup = null;
        this.buildSeaLevelGUI();

        this.showBuildings = v.showBuildings ?? false;
        this.showBuildingEdges = v.showBuildingEdges ?? true;
        this.showTileEdges = v.showTileEdges ?? false;
        this.refreshBuildingControls();

        // "Paint On Ground" — the texture-space sibling of "Remove Geometry".
        // Deliberately OUTSIDE the 3D-buildings block: it paints the basemap tiles
        // too, so it needs no API key and no permission group.
        this.buildGroundPaintGUI();

        // Ellipsoid Earth Model toggle (moved here from global settings)
        this.ellipsoidController = this.terrainTweaks.add(Sit, "useEllipsoid")
            .name(t("terrainUI.useEllipsoid.label"))
            .tooltip(t("terrainUI.useEllipsoid.tooltip"))
            .listen()
            .onChange((v) => {
                // 3D building tiles are aligned to the WGS84 ellipsoid.
                // Keep this hard dependency enforced in UI.
                if (!v && this.showBuildings) {
                    Sit.useEllipsoid = true;
                    this.applyUseEllipsoid(true);
                    if (this.ellipsoidController) this.ellipsoidController.updateDisplay();
                    return;
                }

                this.applyUseEllipsoid(v);
            });

        // Effects > Atmospheric Refraction — master switch and both models. Built
        // in one place because either owning node can be absent; see
        // atmosphere/refractionSettings.js. Deliberately outside the
        // 3D-buildings block above: refraction lofts plain terrain and the sea
        // too, so it must not need a Google/Cesium key to reach.
        setupRefractionGUI();

        // Flat Earth rendering may already be on (a save carrying the mode
        // re-activates it before this node exists): apply the paid-provider
        // lock to the initial selection BEFORE anything is fetched.
        if (Globals.flatEarthRendering) this.setPaidProvidersLocked(true, {reload: false});

        console.log("CNodeTerrainUI: calling setMapType for initial map type " + this.mapType);
        // setMapType is async because it loads the capabilities
        this.setMapType(this.mapType).then(() => {
            // not async any more
        })

        this.terrainNode = new CNodeTerrain({
            id: initialID,
            UINode: this});

        // Create buildings node if enabled at startup
        if (this.showBuildings) {
            this.toggleBuildings(true);
        }

        // Set initial UI visibility
        this.updateUIVisibility();

        // Set initial attribution overlay
        this.updateAttribution();

        // Register fallback callbacks for when internet services become unavailable.
        // ServiceAvailability is a singleton, so dispose() removes them again
        // ([serviceName, callback] pairs).
        this._serviceCallbacks = [];
        // Elevation: switch to "Flat" if the elevation service goes down
        const elevationFallback = () => {
            if (this.elevationType !== "Flat" && this.elevationSources["Flat"]) {
                this.elevationType = "Flat";
                this.terrainNode.reloadMap(this.mapType);
                this.updateAttribution();
            }
        };
        ServiceAvailability.onUnavailable("aws", elevationFallback);
        this._serviceCallbacks.push(["aws", elevationFallback]);

        // Map textures: switch to an offline fallback if map services go down,
        // and back again when the service answers.
        const mapFallback = (serviceName, failedUrl) => {
            // Only switch if we're currently using a source that depends on this service
            const currentDef = this.mapSources[this.mapType];
            if (!currentDef) return;
            // Check if the current map source generates URLs matching the failed service
            // by testing a sample URL
            if (currentDef.mapURL) {
                const sampleUrl = currentDef.mapURL(0, 0, 0);
                if (sampleUrl && identifyServiceFromUrl(sampleUrl) === serviceName) {
                    const fallbackType = this.mapSources["NoClouds"] ? "NoClouds"
                        : this.mapSources["FlatShading"] ? "FlatShading" : "Debug";
                    // Probe the tile that failed, not the sample: a CDN can still
                    // serve a cached zoom-0 tile while its origin is down.
                    this.watchMapRecovery(this.mapType, fallbackType, failedUrl ?? sampleUrl);
                    this.mapType = fallbackType;
                    this.setMapType(fallbackType).then(() => {
                        this.terrainNode.loadMapTexture(fallbackType);
                    });
                    this.updateAttribution();
                }
            }
        };
        for (const svcName of ["mapbox", "maptiler", "osm", "eox", "esri"]) {
            ServiceAvailability.onUnavailable(svcName, mapFallback);
            this._serviceCallbacks.push([svcName, mapFallback]);
        }

    }

    // A popup login can finish long after this terrain was constructed. Repeated
    // focus checks for the same account must leave an active tile session alone.
    refreshBuildingControls({canUse3DBuildings, hasCesium, hasGoogle} = buildingSourceAvailability()) {
        const userID = Globals.userID;
        const admin = isAdmin();
        const previous = this._buildingAccess;
        this.canUse3DBuildings = canUse3DBuildings;
        if (previous && previous.userID === userID && previous.admin === admin &&
            previous.hasCesium === hasCesium && previous.hasGoogle === hasGoogle &&
            previous.canUse3DBuildings === canUse3DBuildings) return;

        // Renderers retain both credentials. Do not carry them across accounts,
        // or start a new billed session just because the user signed in.
        if (previous) {
            this.showBuildings = false;
            if (this.buildingsNode) this.toggleBuildings(false);
            if (this._paidLockRestore) delete this._paidLockRestore.buildings;
            for (const control of this._buildingControls) control.destroy();
            if (!admin || previous.userID !== userID) this.buildingErrorTarget = 20;
        }
        this._buildingAccess = {userID, admin, hasCesium, hasGoogle, canUse3DBuildings};
        const controls = this._buildingControls = [];
        sharedUniforms.showTileEdges.value = (hasGoogle || hasCesium) && this.showTileEdges;
        if (!hasGoogle && !hasCesium) {
            this.showBuildings = false;
            return;
        }
        if (!hasGoogle) this.buildingsSource = "cesium-osm";
        if (!hasCesium) this.buildingsSource = "google-photorealistic";

        const track = controller => {
            controls.push(controller);
            return controller;
        };
        const buildingsSourcesKV = {};
        if (hasCesium) buildingsSourcesKV["Cesium OSM Buildings"] = "cesium-osm";
        if (hasGoogle) buildingsSourcesKV["Google Photorealistic"] = "google-photorealistic";

        track(this.gui.add(this, "showBuildings")).name(t("terrainUI.showBuildings.label")).onChange(v => {
            this.toggleBuildings(v);
        }).tooltip(t("terrainUI.showBuildings.tooltip"));

        track(this.terrainTweaks.add(this, "showBuildingEdges")).name(t("terrainUI.buildingEdges.label")).onChange(v => {
            if (this.buildingsNode) {
                this.buildingsNode.setShowEdges(v);
            }
        }).tooltip(t("terrainUI.buildingEdges.tooltip"));

        // Magenta border around each terrain/imagery tile. Useful for
        // debugging tile boundaries / coverage / per-zoom subdivision.
        // Drawn by DayNightStandardMaterial via a UV-edge shader chunk
        // (mirrors the building-edges barycentric trick, but per-tile).
        track(this.terrainTweaks.add(this, "showTileEdges")).name("Tile Edges").onChange(v => {
            sharedUniforms.showTileEdges.value = v;
            setRenderOne(true);
        }).tooltip("Outline each terrain tile with a 1px magenta border");

        // ADMIN ONLY: 3D-building tile LOD detail = the renderer's global screen-space-error
        // target (px). LOWER = sharper. A low global target multiplies the number of BILLED
        // Google tile fetches across the whole frustum, so it's gated to admins, clamped
        // conservatively (min 8), and not saved with the sitch.
        if (admin) {
            track(this.terrainTweaks.add(this, "buildingErrorTarget", 8, 40, 1)).name("Building Detail (SSE)")
                .tooltip("Admin only. Screen-space error (SSE) target for the 3D building tiles, in pixels. A lower value is sharper, but loads more billed tiles. Default 20. Not saved with the sitch.")
                .onChange(v => { if (this.buildingsNode) this.buildingsNode.setErrorTarget(v); });
        }

        if (Object.keys(buildingsSourcesKV).length > 1) {
            track(this.gui.add(this, "buildingsSource", buildingsSourcesKV)).name(t("terrainUI.buildingsSource.label")).onChange(v => {
                if (this.buildingsNode) {
                    this.buildingsNode.setSource(v);
                    this.updateTerrainAndOceanVisibility();
                    this.updateAttribution();
                }
            }).tooltip(t("terrainUI.buildingsSource.tooltip"));
        }

        // V5 material modes dropdown. Photo is the default (no override).
        // Flat strips the texture; Half-photo dims it for cleaner shadows.
        const materialModesKV = {};
        materialModesKV[t("terrainUI.buildingMaterial.modes.photo")] = "photo";
        materialModesKV[t("terrainUI.buildingMaterial.modes.flat")] = "flat";
        materialModesKV[t("terrainUI.buildingMaterial.modes.halfPhoto")] = "halfPhoto";
        track(this.terrainTweaks.add(this, "buildingsMaterialMode", materialModesKV))
            .name(t("terrainUI.buildingMaterial.label"))
            .tooltip(t("terrainUI.buildingMaterial.tooltip"))
            .listen()
            .onChange(mode => {
                if (this.buildingsNode) {
                    this.buildingsNode.setMaterialMode(mode, this.buildingsFlatColor);
                }
            });
        track(this.terrainTweaks.addColor(this, "buildingsFlatColor"))
            .name(t("terrainUI.buildingFlatColor.label"))
            .tooltip(t("terrainUI.buildingFlatColor.tooltip"))
            .listen()
            .onChange(c => {
                if (this.buildingsNode) {
                    this.buildingsNode.setMaterialMode(this.buildingsMaterialMode, c);
                }
            });

        // "Tree Removal" — flatten/remove tree geometry from Google
        // Photorealistic tiles (meaningless for OSM, so Google-only).
        if (hasGoogle) {
            controls.push(this.buildTreeRemovalGUI());
        }
    }

    // After the map fell back from fromType to toType because its service went
    // down, ask the service for probeUrl once a minute. When it answers, go back
    // to fromType, unless the map is no longer the fallback. A map the user
    // picks stops the watch (see onMapTypeMenuChanged).
    watchMapRecovery(fromType, toType, probeUrl) {
        this.stopMapRecoveryWatch();
        this._stopMapRecovery = ServiceAvailability.watchRecovery(probeUrl, () => {
            this._stopMapRecovery = null;
            if (this.mapType !== toType || !this.mapSources[fromType]) return;
            // Flat Earth locks out per-tile-billed maps (setPaidProvidersLocked).
            // Leave the map to the lock, whose unlock brings it back.
            if (this._paidProvidersLocked && isPaidTileSource(this.mapSources[fromType])) {
                if (this._paidLockRestore && !this._paidLockRestore.mapType) {
                    this._paidLockRestore.mapType = fromType;
                }
                return;
            }
            console.log(`Map service answers again; switching the map back to ${fromType}`);
            // Tiles that failed during the outage are not bad tiles.
            badTextureUrls.clear();
            this.mapType = fromType;
            this.onMapTypeChanged(fromType);
        });
    }

    stopMapRecoveryWatch() {
        this._stopMapRecovery?.();
        this._stopMapRecovery = null;
    }

    // The map dropdown's onChange: the user chose a map, so an automatic
    // switch back from a fallback must not override it.
    onMapTypeMenuChanged(v) {
        this.stopMapRecoveryWatch();
        this.onMapTypeChanged(v);
    }

    // Shared handler for an elevation-source change (the dropdown's onChange and
    // the programmatic fallbacks both call this). Unloads the old elevation map
    // and forces a subdivision pass so the new tiles load even when paused — the
    // camera-fingerprint gate would otherwise block them until the view moves
    // (same reason doRefresh() does this for the Refresh button).
    onElevationTypeChanged() {
        this.log("Elevation type changed to " + this.elevationType + " so unloading the elevation map");
        this.terrainNode.reloadMap(this.mapType);
        this.updateAttribution();
        this.requestSubdivisionPass();
    }

    // Shared handler for a map-source change (the dropdown's onChange and the
    // programmatic switches both call this); this.mapType already holds v.
    onMapTypeChanged(v) {
        this.layer = null; // reset the layer so setMapType can set it to default for new map type
        // do this async, as we might need to wait for the capabilities to be loaded
        this.setMapType(v).then(() => {
            this.terrainNode.loadMapTexture(v)
            // Force a subdivision/render pass after the async texture
            // load resolves — same reason as the elevationType handler
            // above and doRefresh(): when paused, the camera-fingerprint
            // gate blocks any new tile work until the camera moves.
            this.requestSubdivisionPass();
        })
        this.updateAttribution();
        this.terrainNode.updateGreySphereVisibility();
    }

    // Rebuild the map dropdown from mapSources, honouring the paid-provider
    // lock. Same lil-gui .options() dance as rebuildElevationMenu below.
    rebuildMapTypeMenu() {
        this.mapTypesKV = {};
        for (const mapType in this.mapSources) {
            const mapDef = this.mapSources[mapType];
            if (mapDef.excludeFromMenu || !hasRequiredToken(mapDef)) continue;
            if (this._paidProvidersLocked && isPaidTileSource(mapDef)) continue;
            this.mapTypesKV[mapDef.name] = mapType;
        }
        if (this.mapTypeMenu && typeof this.mapTypeMenu.options === "function") {
            this.mapTypeMenu = this.mapTypeMenu
                .options(this.mapTypesKV)
                .listen()
                .name(t("terrainUI.mapType.label"))
                .tooltip(t("terrainUI.mapType.tooltip"));
            this.mapTypeMenu.onChange(v => this.onMapTypeMenuChanged(v));
        }
    }

    // Flat Earth rendering has no horizon: the quadtree subdivides out to the
    // disc rim, so a per-tile-billed provider (Mapbox, MapTiler — see
    // paidTileProviders.js) would be charged for the whole far band on every
    // camera stop. While locked, those sources leave the map and elevation
    // dropdowns, a selected one is swapped for a free source, and Cesium OSM
    // buildings (Cesium ion, metered) go off. Google 3D tiles stay: Google
    // bills per session, not per tile. Unlock restores the dropdowns and
    // whatever was swapped out. reload:false only adjusts the selection — for
    // the constructor, ahead of the initial loads.
    setPaidProvidersLocked(locked, {reload = true} = {}) {
        locked = !!locked;
        if (locked === !!this._paidProvidersLocked) return;
        this._paidProvidersLocked = locked;
        if (locked) {
            const restore = this._paidLockRestore = {};
            if (isPaidTileSource(this.mapSources[this.mapType])) {
                const free = pickFreeSourceType(this.mapSources,
                    ["ESRI", "osm", "eox", "NoClouds", "FlatShading", "Debug"]);
                if (free && free !== this.mapType) {
                    console.warn(`CNodeTerrainUI: Flat Earth rendering — map source "${this.mapType}" bills per tile; using "${free}" while the mode is on.`);
                    restore.mapType = this.mapType;
                    this.mapType = free;
                    if (reload) this.onMapTypeChanged(free);
                }
            }
            if (isPaidTileSource(this.elevationSources[this.elevationType])) {
                const free = pickFreeSourceType(this.elevationSources,
                    ["AWS_Terrarium", "NationalMap", "Local", "Flat"]);
                if (free && free !== this.elevationType) {
                    console.warn(`CNodeTerrainUI: Flat Earth rendering — elevation source "${this.elevationType}" bills per tile; using "${free}" while the mode is on.`);
                    restore.elevationType = this.elevationType;
                    this.elevationType = free;
                    if (reload) this.onElevationTypeChanged();
                }
            }
            if (this.showBuildings && this.buildingsSource === "cesium-osm") {
                restore.buildings = true;
                this.showBuildings = false;
                if (reload) this.toggleBuildings(false);
            }
        } else {
            const restore = this._paidLockRestore || {};
            this._paidLockRestore = null;
            if (restore.mapType && this.mapSources[restore.mapType]) {
                this.mapType = restore.mapType;
                if (reload) this.onMapTypeChanged(restore.mapType);
            }
            if (restore.elevationType && this.elevationSources[restore.elevationType]) {
                this.elevationType = restore.elevationType;
                if (reload) this.onElevationTypeChanged();
            }
            if (restore.buildings) {
                this.showBuildings = true;
                if (reload) this.toggleBuildings(true);
            }
        }
        this.rebuildMapTypeMenu();
        this.rebuildElevationMenu();
        this.gui?.controllers?.find(c => c.property === "showBuildings")?.updateDisplay?.();
    }

    // Rebuild the elevation dropdown from the current elevationSources (e.g. after
    // a source has been removed). lil-gui's .options() destroys and recreates the
    // controller, so we re-apply listen/name/tooltip/onChange.
    rebuildElevationMenu() {
        this.elevationTypesKV = {};
        for (const elevationType in this.elevationSources) {
            const def = this.elevationSources[elevationType];
            if (this._paidProvidersLocked && isPaidTileSource(def)) continue;
            if (hasRequiredToken(def)) {
                this.elevationTypesKV[def.name] = elevationType;
            }
        }
        if (this.elevationTypeMenu && typeof this.elevationTypeMenu.options === "function") {
            this.elevationTypeMenu = this.elevationTypeMenu
                .options(this.elevationTypesKV)
                .listen()
                .name(t("terrainUI.elevationType.label"))
                .tooltip(t("terrainUI.elevationType.tooltip"));
            this.elevationTypeMenu.onChange(() => this.onElevationTypeChanged());
        }
    }

    // Called when a "Local" elevation tile fails to load. Local tiles are served
    // from our own origin (SITREC_TERRAIN), so a failure means the data simply
    // isn't present (e.g. no sitrec-terrain volume mounted) rather than a transient
    // network outage. Quietly drop "Local" as an elevation source — a console
    // warning, NOT a user-facing error and NOT the cross-service "offline fallback"
    // modal — and fall back to "Flat" if Local was the selected source. The missing
    // source itself is the guard: once removed, repeat calls (from other in-flight
    // tiles) are no-ops, so this runs its work only once per terrain instance.
    handleLocalElevationMissing() {
        if (!this.elevationSources || !this.elevationSources["Local"]) return;
        delete this.elevationSources["Local"];
        console.warn('[Sitrec] "Local" elevation tiles not found (no local terrain data present) — ' +
            'removing "Local" as an elevation source. Mount a sitrec-terrain volume to enable it.');

        const wasSelected = (this.elevationType === "Local");
        if (wasSelected && this.elevationSources["Flat"]) {
            this.elevationType = "Flat";
        }
        this.rebuildElevationMenu();
        if (wasSelected) {
            this.onElevationTypeChanged();
        }
    }

    // gettor and settor for layer
    get layer() {
        return this._layer;
    }

    set layer(v) {
        console.log("CNodeTerrainUI: setting layer to " + v+" was "+this._layer);
        this._layer = v;
    }


    updateUIVisibility() {
        // When Dynamic Subdivision is true, hide lat, lon, zoom, nTiles and zoom to track
        // When Dynamic Subdivision is false, hide Disable Dynamic Subdivision
        if (this.dynamic) {
            // Hide lat, lon, zoom, nTiles and zoom to track controllers
            if (this.latController) {
                this.latController.domElement.style.display = 'none';
            }
            if (this.lonController) {
                this.lonController.domElement.style.display = 'none';
            }
            if (this.zoomController) {
                this.zoomController.domElement.style.display = 'none';
            }
            if (this.nTilesController) {
                this.nTilesController.domElement.style.display = 'none';
            }
            if (this.zoomToTrackSwitchObject && this.zoomToTrackSwitchObject.controller) {
                this.zoomToTrackSwitchObject.controller.domElement.style.display = 'none';
            }
            // Show Disable Dynamic Subdivision controller (if it exists)
            if (this.disableDynamicSubdivisionController) {
                this.disableDynamicSubdivisionController.domElement.style.display = '';
            }
        } else {
            // Show lat, lon, zoom, nTiles and zoom to track controllers
            if (this.latController) {
                this.latController.domElement.style.display = '';
            }
            if (this.lonController) {
                this.lonController.domElement.style.display = '';
            }
            if (this.zoomController) {
                this.zoomController.domElement.style.display = '';
            }
            if (this.nTilesController) {
                this.nTilesController.domElement.style.display = '';
            }
            if (this.zoomToTrackSwitchObject && this.zoomToTrackSwitchObject.controller) {
                this.zoomToTrackSwitchObject.controller.domElement.style.display = '';
            }
            // Hide Disable Dynamic Subdivision controller (if it exists)
            if (this.disableDynamicSubdivisionController) {
                this.disableDynamicSubdivisionController.domElement.style.display = 'none';
            }
        }
    }

    updateGlobeVisibility() {
        // Globe should only be loaded/displayed when:
        // 1. Sit.useGlobe is true
        // 2. Globals.dynamicSubdivision is false
        const shouldShowGlobe = Sit.useGlobe && !Globals.dynamicSubdivision;
        
        if (shouldShowGlobe && !par.globe) {
            // Need to load the globe
            console.log("Loading globe (useGlobe=true, dynamicSubdivision=false)");
            par.globe = addAlignedGlobe(Sit.globeScale ?? (Sit.terrain !== undefined ? 0.9999 : 1.0));
            showHider(par.globe, "[G]lobe", true, "g").name(t("showHiders.globe.label"))
                .tooltip(t("showHiders.globe.tooltip"));
        } else if (!shouldShowGlobe && par.globe) {
            // Need to hide/remove the globe
            console.log("Hiding globe (useGlobe=" + Sit.useGlobe + ", dynamicSubdivision=" + Globals.dynamicSubdivision + ")");
            par.globe.visible = false;
        } else if (shouldShowGlobe && par.globe) {
            // Globe exists and should be visible
            par.globe.visible = true;
        }
    }

    applyUseEllipsoid(v) {
        updateEarthRadii(v);

        if (par.globe) {
            const globeScale = Sit.globeScale ?? (Sit.terrain !== undefined ? 0.9999 : 1.0);
            updateAlignedGlobe(par.globe, globeScale);
        }

        if (this.terrainNode) {
            this.terrainNode.updateGreySphereVisibility();
        }

        this.markOceanSurfaceDirty();

        // World coords for a given lat/lon/alt change with the radii, so rebuild
        // the manual-edit dab cache and re-apply at the new positions.
        if (this.buildingsNode) {
            this.buildingsNode.rebuildDabsWorld();
            this.buildingsNode.restoreTreeFlatten();
        }

        setRenderOne(true);
    }

    forceEllipsoidForBuildings() {
        if (!Sit.useEllipsoid) {
            Sit.useEllipsoid = true;
            this.applyUseEllipsoid(true);
            if (this.ellipsoidController) this.ellipsoidController.updateDisplay();
        }
    }

    forceDynamicForBuildings() {
        if (!this.dynamic) {
            this.dynamic = true;
            Globals.dynamicSubdivision = true;
            this.updateUIVisibility();
            this.terrainNode.reloadMap(this.mapType);
            this.updateGlobeVisibility();
            this.terrainNode.updateGreySphereVisibility();
            if (this.dynamicController) this.dynamicController.updateDisplay();
        }
    }

    toggleBuildings(show) {
        if (show && !this.canUse3DBuildings) {
            console.warn("CNodeTerrainUI: 3D Buildings not enabled for this user.");
            this.showBuildings = false;
            return;
        }

        if (show) {
            this.forceEllipsoidForBuildings();
            this.forceDynamicForBuildings();
        }

        if (show && !this.buildingsNode) {
            const cesiumToken = providerCredential("cesium-ion", Globals.userData?.CESIUM_ION_TOKEN).value;
            const googleKey = providerCredential("google-maps", Globals.userData?.GOOGLE_MAPS_API_KEY).value;
            if (!cesiumToken && !googleKey) {
                this.showBuildings = false;
                return;
            }
            this.buildingsNode = new CNodeBuildings3DTiles({
                id: "buildings3DTiles",
                source: this.buildingsSource,
                onGroundLoadError: (node, viewId) => this.restoreMapAfterGroundError(node, viewId),
                cesiumIonToken: cesiumToken,
                googleApiKey: googleKey,
                materialMode: this.buildingsMaterialMode,
                flatColor: this.buildingsFlatColor,
                treeFlattenParams: this.treeFlattenParams,
                opacity: this.transparency,   // inherit the current "Terrain Opacity"
                errorTarget: this.buildingErrorTarget, // inherit the current detail (admin-tuned)
            });
            this.buildingsNode.setShowEdges(this.showBuildingEdges);
        } else if (!show && this.buildingsNode) {
            NodeMan.disposeRemove(this.buildingsNode);
            this.buildingsNode = null;
        }

        this.updateTerrainAndOceanVisibility();

        // Update grey sphere visibility — it checks buildingsNode directly now.
        if (this.terrainNode) {
            this.terrainNode.updateGreySphereVisibility();
        }

        this.updateAttribution();
    }

    restoreMapAfterGroundError(node, viewId) {
        // All panes share the same root request. Only the current layer can
        // release the basemap, and only the first failure should reload it.
        if (Globals.disposing || node !== this.buildingsNode || !this.isGooglePhotorealisticActive()) return;
        this.showBuildings = false;
        this.toggleBuildings(false);
        this.gui?.controllers?.find(c => c.property === "showBuildings")?.updateDisplay();
        showViewMessage(NodeMan.get(viewId, false), t("terrainUI.showBuildings.loadFailed"), {wrap: true, hold: 6000});
        setRenderOne(true);
    }

    isGooglePhotorealisticActive() {
        return !!this.buildingsNode && this.buildingsNode._activeSource === "google-photorealistic";
    }

    // Should the 2D basemap imagery (ESRI, MapBox, …) be fetched at all?
    //
    // Google Photorealistic 3D Tiles REPLACE the basemap — updateTerrainAndOceanVisibility()
    // hides the terrain group entirely — so downloading map imagery for it is pure waste.
    // Cesium OSM buildings are an ADDITIONAL layer drawn ON TOP of the basemap, so they
    // keep their imagery. Consumed by QuadTreeTile.applyMaterial().
    suppressMapImagery() {
        return this.isGooglePhotorealisticActive();
    }

    // Build the "Remove Geometry" GUI folder, data-driven from TREE_FLATTEN_DEFS
    // so the controls and the algorithm never drift. Manual-remove controls
    // (`top`) sit at the folder root, followed by the "Restore Geometry" reset;
    // the tree-specific automatic-removal heuristics live in an "Automatic Tree
    // Removal" sub-menu at the BOTTOM. Controls bind directly to the shared
    // this.treeFlattenParams object.
    buildTreeRemovalGUI() {
        const tf = this.treeFlattenParams;
        const root = this.gui.addFolder("Remove Geometry").close()
            .tooltip("Flatten or delete parts of the Google Photorealistic 3D tiles, such as trees, with a brush or with the automatic tree removal. Works only while 3D Buildings shows Google Photorealistic tiles.\nThe edits are saved with the sitch.");
        // An automatic-heuristic param changed — restore and re-run with new params.
        const onParamChange = () => {
            if (this.buildingsNode) this.buildingsNode.applyTreeFlattenParams();
        };

        // Create one lil-gui control for a def, in the given folder. Pulled out so
        // the manual (`top`) controls and the automatic ones can be built in
        // separate passes (and thus separate positions in the folder).
        const addControl = (f, def) => {
            let ctrl;
            if (def.key === "flattenTrees") {
                ctrl = f.add(tf, def.key).name(def.label).onChange(v => {
                    if (this.buildingsNode) this.buildingsNode.setTreeFlattenEnabled(v);
                });
            } else if (def.key === "manualEdit") {
                // Manual-remove mode toggle: enables the paint brush. Does NOT
                // restore/reprocess tiles.
                ctrl = f.add(tf, def.key).name(def.label).onChange(v => {
                    if (this.buildingsNode) this.buildingsNode.setManualEditEnabled(v);
                });
            } else if (def.key === "applyEdits") {
                // Master toggle for re-applying the persistent manual edits.
                ctrl = f.add(tf, def.key).name(def.label).onChange(v => {
                    if (this.buildingsNode) this.buildingsNode.setApplyEdits(v);
                });
            } else if (def.manual) {
                // Other manual-brush controls (e.g. Brush Radius): bind the value
                // only — read live by the brush, no restore/reprocess on change.
                ctrl = (def.type === "bool")
                    ? f.add(tf, def.key).name(def.label)
                    : f.add(tf, def.key, def.min, def.max, def.step).name(def.label);
            } else if (def.type === "bool") {
                ctrl = f.add(tf, def.key).name(def.label).onChange(onParamChange);
            } else if (def.type === "enum") {
                ctrl = f.add(tf, def.key, def.options).name(def.label).onChange(onParamChange);
            } else {
                // Numeric: re-run on release (onFinishChange) so dragging a
                // slider doesn't restore+reprocess every tile on every tick.
                ctrl = f.add(tf, def.key, def.min, def.max, def.step).name(def.label).onFinishChange(onParamChange);
            }
            if (def.tooltip && ctrl.tooltip) ctrl.tooltip(def.tooltip);
            if (ctrl.listen) ctrl.listen();
            return ctrl;
        };

        // Pass 1 — manual-remove controls (`top`) at the folder root.
        for (const def of TREE_FLATTEN_DEFS) {
            if (def.top) addControl(root, def);
        }

        // Root: reset everything (drop saved edits + restore original geometry).
        root.add({restore: () => { if (this.buildingsNode) this.buildingsNode.clearAllEdits(); }}, "restore")
            .name("Restore Geometry")
            .tooltip("Discard all saved brush strokes and restore all tiles to their original geometry. Undo restores the strokes.\nIf Flatten Trees is on, the automatic pass runs again.");

        // Pass 2 — automatic tree-removal heuristics in a sub-menu at the BOTTOM,
        // with their own sub-sub-folders grouped by def.folder.
        const autoRoot = root.addFolder("Automatic Tree Removal").close()
            .tooltip("Settings for the automatic pass that finds trees in the Google Photorealistic tiles near the camera and flattens them. Turn on Flatten Trees to use it.");
        const subFolderTooltips = {
            "Ground Plane": "Settings for fitting one ground plane to each tile. The height above this plane decides what is ground.",
            "Tree Detection": "Color tests that mark a vertex as green foliage.",
            "Building Detection": "Settings that find buildings, which the automatic pass keeps. Other geometry above the ground is flattened.",
            "Clustering": "Settings for the flatten grid, and for deleting small or floating pieces of geometry.",
        };
        const subFolders = {};
        for (const def of TREE_FLATTEN_DEFS) {
            if (def.top) continue;
            let f = autoRoot;
            if (def.folder) {
                if (!subFolders[def.folder]) subFolders[def.folder] = autoRoot.addFolder(def.folder).close()
                    .tooltip(subFolderTooltips[def.folder] ?? "");
                f = subFolders[def.folder];
            }
            addControl(f, def);
        }
        // Auto sub-menu: restore + re-run the automatic pass with current params.
        autoRoot.add({rerun: () => { if (this.buildingsNode) this.buildingsNode.applyTreeFlattenParams(); }}, "rerun")
            .name("Re-run")
            .tooltip("Restore the original geometry and run the automatic pass again with the current settings. Saved brush strokes are applied again.\nNo effect when Flatten Trees is off.");
        return root;
    }

    // Build the "Paint On Ground" GUI folder, data-driven from GROUND_PAINT_DEFS.
    // Same shape as "Remove Geometry" (brush toggle, radius, then the master
    // apply toggle and a reset), but there is no automatic pass to configure — the
    // strokes are the whole feature, so the folder is flat.
    buildGroundPaintGUI() {
        const gp = this.groundPaintParams;
        const painter = this.groundPainter;
        const root = this.gui.addFolder("Paint On Ground").close()
            .tooltip("Paint colors onto the ground images (the terrain map and the 3D tiles) with a brush. The strokes are saved with the sitch.");

        for (const def of GROUND_PAINT_DEFS) {
            let ctrl;
            if (def.key === "paintMode") {
                ctrl = root.add(gp, def.key).name(def.label).onChange(v => painter.setPaintMode(v));
            } else if (def.key === "applyPaint") {
                ctrl = root.add(gp, def.key).name(def.label).onChange(v => painter.setApplyPaint(v));
            } else if (def.type === "color") {
                // Colour is read live per dab at paint time, so changing it needs no
                // reapply — strokes already painted keep the colour they were made with.
                ctrl = root.addColor(gp, def.key).name(def.label);
            } else if (def.type === "bool") {
                ctrl = root.add(gp, def.key).name(def.label);
            } else {
                ctrl = root.add(gp, def.key, def.min, def.max, def.step).name(def.label);
            }
            if (def.tooltip && ctrl.tooltip) ctrl.tooltip(def.tooltip);
            if (ctrl.listen) ctrl.listen();
        }

        // Export / Import the strokes as a standalone JSON file. The strokes are
        // already saved with the sitch; this is for moving them between sitches of
        // the same place, or keeping them alongside one.
        root.add({exportPaint: () => painter.exportJSON()}, "exportPaint")
            .name("Export Paint (JSON)")
            .tooltip("Save the paint strokes to a JSON file. Stored as geographic positions, so the file survives any change of map source, zoom or tile scheme");
        root.add({importPaint: () => painter.importJSONPrompted()}, "importPaint")
            .name("Import Paint (JSON)")
            .tooltip("Load paint strokes from a JSON file, REPLACING the current ones (undoable with Ctrl/Cmd+Z)");

        root.add({clear: () => painter.clearAllPaint()}, "clear")
            .name("Clear Paint")
            .tooltip("Discard every stroke and restore all tiles to their original imagery. Undo restores the strokes.");
    }

    buildGlintsGUI() {
        const folder = this.terrainTweaks.addFolder("Glints").close();
        const changed = () => this.updateGlints();
        folder.add(this, "highlightSunReflection").name("Highlight sun reflection").listen()
            .tooltip("Highlight terrain and building faces when they reflect sunlight toward the camera within the glint tolerance.")
            .onChange(changed);
        folder.add(this, "glintTolerance", 0.1, 90, 0.1).name("Glint tolerance").listen()
            .tooltip("Maximum angle in degrees between the reflected sunlight and the direction to the camera. Default: 5°.")
            .onChange(changed);
        folder.addColor(this, "glintColor").name("Glint color").listen()
            .tooltip("Color of the sun reflection highlight. Default: magenta.")
            .onChange(changed);
        folder.add(this, "glintTransparency", 0, 100, 1).name("Glint transparency (%)").listen()
            .tooltip("Blend the highlight with the normal surface color. 0% is a solid highlight; 100% shows only the normal surface.")
            .onChange(changed);
        folder.add(this, "glintBlink").name("Blink").listen()
            .tooltip("Alternate the highlight and normal surface color once per second, including while paused.")
            .onChange(changed);
        folder.add(this, "glintUseLookCamera").name("Use Look Camera").listen()
            .tooltip("Test reflections toward the Look Camera in both views. When off, each view uses its own camera.")
            .onChange(changed);
        folder.add(this, "showSunArrows").name("Show Sun Arrows").listen()
            .tooltip("Show a yellow 3D arrow toward the Sun where each view camera's forward ray meets the ellipsoid. No arrow is shown when the ray misses the Earth.")
            .onChange(() => setRenderOne(true));
        this.updateGlints();
    }

    updateGlints() {
        clearInterval(this._glintBlinkTimer);
        this._glintBlinkTimer = undefined;
        glintUniforms.glintCosTolerance.value = Math.cos(this.glintTolerance * Math.PI / 180);
        glintUniforms.glintColor.value.set(this.glintColor);
        glintUniforms.glintOpacity.value = 1 - Math.max(0, Math.min(100, this.glintTransparency)) / 100;
        glintUniforms.glintEnabled.value = this.highlightSunReflection;
        setGlintFeatureEnabled(this.highlightSunReflection);
        if (this.highlightSunReflection && this.glintBlink) {
            // Wake only at a blink transition; the paused render loop can sleep
            // between transitions instead of continuously redrawing terrain.
            this._glintBlinkTimer = setInterval(() => {
                glintUniforms.glintEnabled.value = !glintUniforms.glintEnabled.value;
                setRenderOne(true);
            }, 500);
        }
        setRenderOne(true);
    }

    // treeFlattenParams and groundPaintParams are serialized as whole objects, but
    // MERGED into the existing instances on load so GUI controllers, the buildings
    // node and the painter keep their shared references (replacing them would
    // orphan all of those).
    // The dab lists are DEEP copied. A plain spread copies `dabs` by reference, so
    // the returned blob would alias live state: anything that holds it across a
    // later stroke, undo or Clear Paint (which truncates the array in place) would
    // silently see its "snapshot" change underneath it.
    modSerialize() {
        // "Manual Remove" (treeFlattenParams.manualEdit) is deliberately left out.
        // It is a transient editing mode, not a property of the situation: it arms
        // a brush that turns the next left-drag over the Google tiles into an edit,
        // so a sitch that reopened with it on would eat the first drag of whoever
        // loaded it. The edits themselves still persist — the dab list and "Apply
        // Edits" are both saved as before; only the brush being ARMED is dropped.
        const treeFlattenParams = {...this.treeFlattenParams, dabs: copyDabs(this.treeFlattenParams.dabs)};
        delete treeFlattenParams.manualEdit;

        return {
            ...super.modSerialize(),
            treeFlattenParams,
            groundPaintParams: {...this.groundPaintParams, dabs: copyDabs(this.groundPaintParams.dabs)},
        };
    }

    // Disarm the manual-remove brush, keeping the buildings node in step.
    disarmManualEdit() {
        this.treeFlattenParams.manualEdit = false;
        // The GUI checkbox is built with .listen(), so it follows on its own.
        this.buildingsNode?.setManualEditEnabled(false);
    }

    modDeserialize(v) {
        this.oceanSurfaceCalculationLocked = false;
        for (const controller of this.seaLevelCalculationControls) {
            for (const control of [controller, ...(controller._mirrorControllers ?? [])]) control.disable(false);
        }
        super.modDeserialize(v);
        for (const [key, fallback] of Object.entries({highlightSunReflection: false, glintTolerance: 5, glintColor: 0xff00ff,
            glintTransparency: 0, glintBlink: false, glintUseLookCamera: false, showSunArrows: false})) {
            this[key] = v[key] ?? this.props[key] ?? fallback;
        }
        this.updateGlints();
        this.showOceanSurface = v.showOceanSurface ?? this.props.showOceanSurface ?? false;
        this.oceanSurfaceLevelFeet = v.oceanSurfaceLevelFeet ?? this.props.oceanSurfaceLevelFeet ?? 0;
        this.oceanSurfaceDatumOffset = v.oceanSurfaceDatumOffset ?? this.props.oceanSurfaceDatumOffset ?? 0;
        this.oceanSurfaceWidthKm = v.oceanSurfaceWidthKm ?? this.props.oceanSurfaceWidthKm ?? 40;
        this.oceanSurfaceTransparent = v.oceanSurfaceTransparent ?? this.props.oceanSurfaceTransparent ?? false;
        this.oceanSurfaceTransparency = v.oceanSurfaceTransparency ?? this.props.oceanSurfaceTransparency ?? 50;
        this.oceanSurfaceInundation = v.oceanSurfaceInundation ?? this.props.oceanSurfaceInundation ?? false;
        this.oceanSurfaceUse3D = v.oceanSurfaceUse3D ?? this.props.oceanSurfaceUse3D ?? false;
        this.oceanSurfaceFlowArrows = v.oceanSurfaceFlowArrows ?? this.props.oceanSurfaceFlowArrows ?? false;
        this.oceanSurfaceDetailRadiusKm = v.oceanSurfaceDetailRadiusKm ?? this.props.oceanSurfaceDetailRadiusKm ?? 5;
        this.setOceanSurfaceVisible(this.showOceanSurface);
        if (v.treeFlattenParams) {
            Object.assign(this.treeFlattenParams, v.treeFlattenParams);
            // Deep copy for the same reason as modSerialize, in the other direction:
            // a later edit must not write through into the blob we were handed.
            this.treeFlattenParams.dabs = copyDabs(v.treeFlattenParams.dabs);
            if (this.buildingsNode) {
                // Rebuild the world-space dab cache from the loaded lat/lon/alt
                // list so the saved manual edits re-apply as tiles load.
                this.buildingsNode.rebuildDabsWorld();
                this.buildingsNode.applyTreeFlattenParams();
            }
        }
        // Every load starts with the brush off. Outside the branch above on
        // purpose: it must also reset when the blob carries no treeFlattenParams
        // at all (this node survives a sitch switch, so the previous sitch's mode
        // would otherwise carry over), and it must beat a sitch saved before
        // manualEdit stopped being serialized, which still has the flag set.
        this.disarmManualEdit();
        if (v.groundPaintParams) {
            Object.assign(this.groundPaintParams, v.groundPaintParams);
            this.groundPaintParams.dabs = copyDabs(v.groundPaintParams.dabs);
            // Rebuild the world-space dab cache, then invalidate so any texture
            // already painted by the outgoing sitch is reset and replayed with the
            // loaded strokes instead.
            this.groundPainter.rebuildDabsWorld();
            this.groundPainter._invalidate();
        }
    }

    buildSeaLevelGUI() {
        const folder = this.gui.addFolder("Sea Level").close()
            .tooltip("Sea surface heights are relative to EGM96 mean sea level. Inundation fills only low ground connected to mapped ocean within Coverage. Terrain data determines the connecting routes; this shows the final extent, not flow speed.");
        const changed = () => {
            this.setOceanSurfaceVisible(this.showOceanSurface);
            setRenderOne(true);
        };
        folder.add(this, "showOceanSurface").name("Sea Level").listen()
            .onChange(changed).asFolderToggle();
        // Display-unit proxies keep the existing saved feet/metres/km fields
        // independent of the current unit system, including during load.
        const display = {};
        this.seaLevelUnitControls = [];
        const addDistance = (property, label, unitType, storedToMeters, min, max, step) => {
            Object.defineProperty(display, property, {
                get: () => roundIfClose(this[property] * storedToMeters / Units[unitType].toM),
                set: value => { this[property] = value * Units[unitType].toM / storedToMeters; },
            });
            const scale = storedToMeters / Units[unitType].toM;
            const controller = folder.add(display, property, min * scale, max * scale, step * scale).listen();
            this.seaLevelUnitControls.push({controller, label, unitType, storedToMeters, min, max, step});
            return controller;
        };
        addDistance("oceanSurfaceLevelFeet", "Level above MSL", "small", scaleF2M, -100, 200, 0.1)
            .tooltip("Height above mean sea level. +40 ft = +12.192 m. The surface intersects the loaded geometry at this height.")
            .onChange(changed);
        addDistance("oceanSurfaceDatumOffset", "Datum correction", "small", 1, -100, 100, 0.01)
            .tooltip("Height correction for this area, added to EGM96 and the sea level. Use a surveyed waterline to align a dataset with a different vertical datum. Terrain and 3D tile accuracy still limit the result.")
            .onChange(changed);
        addDistance("oceanSurfaceWidthKm", "Coverage", "big", 1000, 1, 100, 1)
            .tooltip("Width of the sea surface, centered near the look camera. Follows large camera moves. Reflections use Effects > Water Reflection.")
            .onFinishChange(changed);
        folder.add(this, "oceanSurfaceInundation").name("Inundation").listen()
            .tooltip("Start at mapped ocean and fill adjacent ground below the chosen level. Isolated basins stay dry until a connecting barrier is overtopped. Turn off for an unrestricted sea-level surface.")
            .onChange(changed);
        folder.add(this, "oceanSurfaceUse3D").name("Use 3D geometry").listen()
            .tooltip("Use 3D tiles and synthetic buildings as barriers. Google Photorealistic detail loads within the detail radius, including off screen. Missing detailed coverage blocks flow. Terrain supplies base heights.")
            .onChange(changed);
        addDistance("oceanSurfaceDetailRadiusKm", "3D detail radius", "big", 1000, 0.5, 10, 0.5)
            .tooltip("With Use 3D geometry, load detailed Google tiles around the sea surface center even off screen. Larger radii need more downloads and memory. Beyond this radius, cached detail still counts and unknown land blocks flow.")
            .onFinishChange(changed);
        folder.add(this, "oceanSurfaceFlowArrows").name("Flow arrows").listen()
            .tooltip("Large red arrows mark ocean entry routes into flooded areas of at least one hectare, and significant downhill connections inland. Requires Inundation. These are potential routes at the chosen level, not simulated flow speed or timing.")
            .onChange(changed);
        folder.add(this, "oceanSurfaceCalculationLocked").name("Lock Calculation").listen()
            .tooltip("Freeze the current water surface, inundation and flow arrows while moving around. Unlock to resume calculation. Transparency and visibility remain adjustable. Resets when loading a sitch.")
            .onChange(locked => this.setOceanSurfaceCalculationLocked(locked));
        this.inundationStatusController = folder.add(this, "inundationStatus").name("Calculation").listen().disable();
        folder.add(this, "recalculateInundation").name("Recalculate inundation")
            .tooltip("Reload the ocean and elevation grid. Increase Coverage if the route from the ocean lies outside it. Unknown elevation blocks flow.");
        folder.add(this, "oceanSurfaceTransparent").name("Transparent water").listen()
            .tooltip("Show terrain and buildings beneath the water. Turn off to restore opaque water without losing the transparency setting.")
            .onChange(changed);
        folder.add(this, "oceanSurfaceTransparency", 0, 100, 1).name("Transparency (%)").listen()
            .tooltip("When Transparent water is on: 0% is opaque, 100% is invisible. The water level stays unchanged.")
            .onChange(changed);
        this.seaLevelCalculationControls = folder.controllers.filter(controller =>
            !["showOceanSurface", "oceanSurfaceCalculationLocked", "inundationStatus",
                "oceanSurfaceTransparent", "oceanSurfaceTransparency"].includes(controller.property));
        this.changeUnits();
    }

    setOceanSurfaceCalculationLocked(locked) {
        this.oceanSurfaceCalculationLocked = locked;
        for (const controller of this.seaLevelCalculationControls) {
            for (const control of [controller, ...(controller._mirrorControllers ?? [])]) control.disable(locked);
        }
        if (locked) {
            this.lockedInundationStatus = this.inundationStatus;
            this.inundation?.pauseCalculation();
            this.buildingsNode?.setInundationRegion?.();
            this.inundationMeshCollector?.dispose();
            this.inundationStatus = "Locked";
            this.inundationStatusController.tooltip(`Frozen at: ${this.lockedInundationStatus}. Unlock Calculation to refresh the result.`);
        }
        this.setOceanSurfaceVisible(this.showOceanSurface);
        setRenderOne(true);
    }

    changeUnits() {
        for (const {controller, label, unitType, storedToMeters, min, max, step} of this.seaLevelUnitControls ?? []) {
            const unit = Units[unitType];
            const scale = storedToMeters / unit.toM;
            for (const control of [controller, ...(controller._mirrorControllers ?? [])]) {
                control.name(`${label} (${unit.abbrev})`)
                    .min(roundIfClose(min * scale)).max(roundIfClose(max * scale)).step(roundIfClose(step * scale));
                control.updateDisplay();
            }
        }
    }

    // Loading the unit system uses updateDesc rather than changeUnits.
    updateDesc() { this.changeUnits(); }

    ensureOceanSurface() {
        if (this.oceanSurfaceGroup) return;
        this.oceanSurfaceGroup = new SeaLevelSurface();
        this.inundationArrows = new InundationArrows(this.oceanSurfaceGroup.layers.mask);
        this.oceanSurfaceGroup.add(this.inundationArrows);
        this.oceanSurfaceGroup.visible = false;
        GlobalScene.add(this.oceanSurfaceGroup);
    }

    markOceanSurfaceDirty() {
        // updateSurface detects earth-model, coverage and level changes itself.
        if (this.oceanSurfaceGroup?.visible) this.updateOceanSurface();
    }

    updateOceanSurface() {
        if (!this.oceanSurfaceGroup) return;
        this.oceanSurfaceGroup.setTransparency(this.oceanSurfaceTransparent, this.oceanSurfaceTransparency);
        // Freeze before recentering the surface or collecting camera-dependent
        // tiles. Keep exactly the displayed mask, including a pending/no-result
        // state, rather than showing an old mask at a new water level.
        if (this.oceanSurfaceCalculationLocked) return;
        const camera = NodeMan.get("lookCamera", false)?.camera;
        const center = camera ? ECEFToLLAVD_radii(camera.position) : {x: this.lat, y: this.lon};
        const level = Number.isFinite(this.oceanSurfaceLevelFeet) ? this.oceanSurfaceLevelFeet : 0;
        const datum = Number.isFinite(this.oceanSurfaceDatumOffset) ? this.oceanSurfaceDatumOffset : 0;
        const width = Number.isFinite(this.oceanSurfaceWidthKm) ? this.oceanSurfaceWidthKm : 40;
        this.oceanSurfaceGroup.updateSurface(center.x, center.y, Math.max(1, Math.min(100, width)) * 1000,
            level * scaleF2M + datum);
        if (this.oceanSurfaceInundation) {
            this.inundation ??= new SeaLevelInundation(() => {
                this.updateInundationStatus();
                setRenderOne(true);
            });
            const texture = this.inundation.update(this.oceanSurfaceGroup.mesh.geometry,
                NodeMan.get("TerrainModel", false)?.elevationMap, this.oceanSurfaceGroup.widthMeters,
                this.oceanSurfaceGroup.levelMeters, this.oceanSurfaceUse3D ? this.inundationMeshes() : null,
                this.oceanSurfaceFlowArrows);
            this.oceanSurfaceGroup.setInundation(true, texture);
            this.inundationArrows.update(texture && this.oceanSurfaceFlowArrows ? this.inundation.flowRoutes : null,
                this.inundation.geometry.maskRect, this.inundation.size, this.oceanSurfaceGroup.levelMeters);
        } else {
            this.inundation?.suspend();
            this.inundationMeshCollector?.dispose();
            this.inundationStatus = "Off";
            this.oceanSurfaceGroup.setInundation(false);
            this.inundationArrows.visible = false;
        }
        const detailRadius = Math.min(this.oceanSurfaceGroup.widthMeters / 2,
            Math.max(0.5, Math.min(10, this.oceanSurfaceDetailRadiusKm)) * 1000);
        this.buildingsNode?.setInundationRegion?.(
            this.oceanSurfaceInundation && this.oceanSurfaceUse3D && this.showBuildings ? this.oceanSurfaceGroup.mesh.geometry.origin : null,
            detailRadius, this.inundationLoadError(), this.inundation);
        this.updateInundationStatus();
    }

    updateInundationStatus() {
        if (this.oceanSurfaceCalculationLocked) return;
        const model = this.inundation;
        // Worker stages are brief. Show only the overall 3D loading progress,
        // without replacing it with per-stage counters between tile arrivals.
        let status = !this.oceanSurfaceInundation || !model ? "Off"
            : model.progress ? "Calculating inundation…" : model.status;
        let tooltip = status;
        if (this.oceanSurfaceInundation && this.oceanSurfaceUse3D && this.showBuildings
            && this.buildingsSource === "google-photorealistic" && model
            && !model.buildings?.error && !model.fillError) {
            const detailRadius = Math.min(this.oceanSurfaceGroup.widthMeters / 2,
                Math.max(0.5, Math.min(10, this.oceanSurfaceDetailRadiusKm)) * 1000);
            const summary = model.detailCoverage(detailRadius);
            const calculating = !!model.progress || !!model.buildings && !model.buildings.ready;
            const loading = calculating || this.buildingsNode?.hasPendingLoads() || this.buildingsNode?.inundationLoading();
            if (summary) {
                const full = !loading && summary.percent < 100 && this.buildingsNode?.inundationCacheFull();
                status = `${loading ? "Loading 3D detail" : full ? "3D cache full — coverage" : summary.percent < 100 ? "Incomplete — 3D coverage" : "Ready — 3D coverage"} ${summary.percent}%`;
                tooltip = `${summary.covered} of ${summary.total} low-land and shoreline cells within the 3D detail radius have usable geometry. Unknown land blocks flow. ${full ? "Reduce 3D detail radius to focus the available memory on a smaller area." : "The radius can be smaller than Coverage."}`;
            } else if (calculating) status = tooltip = "Loading 3D detail 0%";
        }
        this.inundationStatus = status;
        this.inundationStatusController.tooltip(tooltip);
    }

    recalculateInundation() {
        if (this.oceanSurfaceCalculationLocked) return;
        this.inundation?.dispose();
        if (this.showOceanSurface) this.updateOceanSurface();
        setRenderOne(true);
    }

    inundationMeshes() {
        const synthetic = [];
        NodeMan.iterate((id, node) => {
            if (node.buildingID && node.solidMesh) synthetic.push(node.solidMesh);
        });
        const requireCoverage = this.showBuildings && this.buildingsSource === "google-photorealistic";
        const renderers = this.showBuildings ? Object.values(this.buildingsNode?._perView ?? {}).map(pv => pv.renderer) : [];
        // Coarse tiles can omit a seawall even when their footprint covers it.
        // Require several geometry samples per grid cell, capped at 5 m error
        // so increasing Coverage never admits broad coastal placeholders.
        const maxError = requireCoverage ? this.inundationLoadError() : Infinity;
        this.inundationMeshCollector ??= new InundationMeshCollector();
        const meshes = this.inundationMeshCollector.collect(renderers, synthetic, maxError);
        meshes.requireCoverage = requireCoverage;
        meshes.fineError = this.inundationDetailError();
        meshes.sourceKey = renderers[0];
        return meshes;
    }

    inundationDetailError() {
        return Math.min(5, Math.max(10, this.oceanSurfaceGroup.widthMeters / 2048) / 4);
    }

    inundationLoadError() {
        return Math.min(16.1, Math.max(this.inundationDetailError(), this.oceanSurfaceGroup.levelMeters * 0.75));
    }

    setOceanSurfaceVisible(visible) {
        if (visible) {
            this.ensureOceanSurface();
            this.updateOceanSurface();
        } else {
            this.buildingsNode?.setInundationRegion?.();
            if (!this.oceanSurfaceCalculationLocked) {
                this.inundation?.suspend();
                this.inundationMeshCollector?.dispose();
                this.inundationStatus = "Off";
            }
        }
        if (this.oceanSurfaceGroup) this.oceanSurfaceGroup.visible = visible;
    }

    updateTerrainAndOceanVisibility() {
        const googleActive = this.isGooglePhotorealisticActive();
        const wasSuppressed = this.mapImagerySuppressed;
        this.mapImagerySuppressed = this.suppressMapImagery();
        const wasGoogleActive = this._googleWasActive;
        this._googleWasActive = googleActive;

        this.setTerrainVisible(!googleActive);
        this.setOceanSurfaceVisible(this.showOceanSurface);

        // Toggling the Google tiles swaps WHICH surface is the ground, and the two
        // disagree by metres (1.7-2.3 m in the Arizona synthetic-building sitch).
        // Anything snapped to the one that just went away is now floating above, or
        // buried under, the one that replaced it, so tell it to re-snap. Skipped on
        // the first call, where nothing has been placed against either surface yet.
        if (wasGoogleActive !== undefined && wasGoogleActive !== googleActive) {
            EventManager.dispatchEvent("visibleGroundChanged", this);
        }

        // Tiles built while imagery was suppressed kept the placeholder material and
        // never fetched a texture, so the basemap would come back untextured. Reload
        // it — the same path used when the user switches map source.
        if (wasSuppressed && !this.mapImagerySuppressed
            && this.terrainNode?.elevationMap
            && this.terrainNode.maps?.[this.mapType]?.map) {
            this.terrainNode.reloadMap(this.mapType);
            // Subdivision is gated on camera movement, so a reload with a stationary
            // camera would leave the basemap stuck at the single zoom-0 tile until the
            // user nudged the view. Same kick refresh() uses.
            this.requestSubdivisionPass();
        }
    }

    disposeOceanSurface() {
        this.buildingsNode?.setInundationRegion?.();
        this.inundationMeshCollector?.dispose();
        this.inundationMeshCollector = null;
        this.inundation?.dispose();
        this.inundation = null;
        this.inundationArrows?.dispose();
        this.inundationArrows = null;
        if (!this.oceanSurfaceGroup) return;
        GlobalScene.remove(this.oceanSurfaceGroup);
        this.oceanSurfaceGroup.dispose();
        this.oceanSurfaceGroup = null;
    }

    setTerrainVisible(visible) {
        if (this.terrainNode && this.terrainNode.group) {
            this.terrainNode.group.visible = visible;
        }
    }

    // Only offer the OSM combine where the tiles actually line up: a source
    // using `mapping: 4326` (GoogleCRS84Quad) has a different grid entirely, and
    // combining OSM with OSM is a no-op.
    //
    // The source to stamp from is not necessarily the config.js `osm` key — see
    // findOSMWaterSource. Must agree with osmWaterSourceForTile, or the checkbox
    // is offered and does nothing (or the reverse).
    canCombineWithOSM() {
        const osmDef = findOSMWaterSource(this.mapSources);
        if (!osmDef) return false;
        const sourceDef = this.mapSources?.[this.mapType];
        if (!sourceDef || sourceDef === osmDef) return false;
        return sourceDef.mapping !== 4326 && osmDef.mapping !== 4326;
    }

    getSourceDef() {
        // get the mapSource for the current mapType
        const sourceDef = this.mapSources[this.mapType];
        assert(sourceDef !== undefined, "CNodeTerrain: sourceDef for " + this.mapType + " not found in mapSources")
        return sourceDef;
    }


    setMapType(v) {
        const mapType = v;
        assert(this.mapSources, "CNodeTerrainUI: mapSources not defined");
        const mapDef = this.mapSources[mapType];

        assert(mapDef !== undefined, "CNodeTerrainUI: mapDef for " + mapType + " not found in mapSources");


        if (mapDef.capabilities !== undefined) {
            if (mapDef.layer === undefined) {
                alert("Map type " + mapType + " requires a default 'layer' property when using 'capabilities' to define layers.");
                return;
            }
            this.loadCapabilitiesInBackground(mapType, mapDef);
        }

        this.mapDef = mapDef;

        // only set the layer if it is not already set
        if (!this.layer) {
            this.layer = this.mapDef.layer;
        }

        if (mapDef.layers !== undefined) {
            // use the pre-defined layers. of the fake layer we generated last time
            this.updateLayersMenu(mapDef.layers);
        } else {
            // a temp layer menu with just a single layer of the mapType
            const fakeLayer = {};
            fakeLayer[mapDef.layer ?? "default"] = {
            }
            mapDef.layers = fakeLayer;
            this.updateLayersMenu(fakeLayer);
        }
        return Promise.resolve();
    }

    loadCapabilitiesInBackground(mapType, mapDef) {
        return fetch(mapDef.capabilities)
            .then(response => response.text())
            .then(data => {
                const parser = new DOMParser();
                const xmlDoc = parser.parseFromString(data, "text/xml");

                const contents = xmlDoc.getElementsByTagName("Contents");
                mapDef.layers = {}

                if (contents.length > 0) {
                    console.log("Capabilities for " + mapType)
                    const layers = xmlDoc.getElementsByTagName("Layer");
                    for (let layer of layers) {
                        const layerName = layer.getElementsByTagName("ows:Identifier")[0].textContent;
                        mapDef.layers[layerName] = {}
                    }
                } else {
                    const layers = xmlDoc.getElementsByTagName("Layer");
                    for (let layer of layers) {
                        const layerName = layer.getElementsByTagName("Name")[0].childNodes[0].nodeValue;
                        mapDef.layers[layerName] = {}
                    }
                }

                if (this.mapType === mapType) {
                    this.updateLayersMenu(mapDef.layers);
                }
            })
            .catch(error => {
                console.error("Error fetching capabilities for " + mapType + " from " + mapDef.capabilities + ": " + error.message);
                
                if (mapType !== "Debug") {
                    console.log("Falling back to Debug map type");
                    this.mapType = "Debug";
                    return this.setMapType("Debug");
                } else {
                    mapDef.layers = {};
                    this.updateLayersMenu({});
                }
            });
    }

    updateLayersMenu(layers) {

        this.layersMenu?.destroy()
        this.layersMenu = null;

        // layers is an array of layer names
        // we want a KV pair for the GUI
        // where both K and V are the layer name
        this.localLayers = {}

        // iterate over keys (layer names) to make the identicak KV pair for the GUI
        for (let layer in layers) {
            this.localLayers[layer] = layer
        }

        // set the layer to the specified default, or the first one in the capabilities
        if (this.mapDef.layer !== undefined) {
            if (!this.layer) {
                this.layer = this.mapDef.layer;
            }
        } else {
            this.layer = Object.keys(this.localLayers)[0]
        }
        this.layersMenu = this.gui.add(this, "layer", this.localLayers).listen().name(t("terrainUI.layer.label"))
            .tooltip(t("terrainUI.layer.tooltip"))
            .moveAfter("Map Type")

        // if the layer has changed, then unload the map and reload it
        // new layer will be handled by the mapDef.layer
        this.layersMenu.onChange(v => {

            this.terrainNode.unloadMap(this.mapType)
            this.terrainNode.loadMap(this.mapType)
            // Re-arm the subdivision grace so the new layer's tiles refine even
            // when the camera is static — mirrors the Map Type handler. Without
            // this, loadMap rebuilds the texture map down to its coarse root and
            // the static-camera grace gate (already decayed) blocks any further
            // subdivision until the camera moves or the user clicks Refresh.
            this.requestSubdivisionPass();
        })

        // Keep the advanced "Terrain Tweaks" sub-folder at the bottom of the Terrain menu,
        // below all the primary controls (it is created early so the controls can go in it).
        if (this.terrainTweaks) this.terrainTweaks.moveToEnd();

    }

    updateAttribution() {
        const googleActive = this.isGooglePhotorealisticActive();
        const mapSource = googleActive ? null : this.mapSources[this.mapType];
        if (!Globals.settings?.showAttribution) {
            // Providers can require a permanently visible map credit.
            setMapAttribution(mapSource?.requiredAttribution ? mapSource : null);
            setElevationAttribution(null);
            setTilesAttribution("");
            return;
        }
        // Google 3D tiles replace the basemap, so hide map attribution when active
        setMapAttribution(mapSource);
        setElevationAttribution(this.elevationSources[this.elevationType]);
        setTilesAttribution(this.buildingsNode ? this.buildingsNode.getAttribution() : "");
    }

    // note this is not the most elegant way to do this
    // but if the terrain is being removed, then we assume the GUI is too
    // this might not be the case, in the future
    dispose() {
        clearInterval(this._glintBlinkTimer);
        glintUniforms.glintEnabled.value = false;
        setGlintFeatureEnabled(false);
        this.stopMapRecoveryWatch();
        for (const [serviceName, callback] of this._serviceCallbacks ?? []) {
            ServiceAvailability.offUnavailable(serviceName, callback);
        }
        this._serviceCallbacks = [];
        if (this.buildingsNode) {
            NodeMan.disposeRemove(this.buildingsNode);
            this.buildingsNode = null;
        }
        if (this.groundPainter) {
            this.groundPainter.dispose();
            this.groundPainter = null;
        }
        this.disposeOceanSurface();
        disposeAttributionOverlay();
        super.dispose();
    }


    zoomToTrack(v) {
        if (Globals.dontAutoZoom || Globals.disposing) return;
        const trackNode = NodeMan.get(v);
        if (!trackNode || !trackNode.getLLAExtents) return;
        const {minLat, maxLat, minLon, maxLon, minAlt, maxAlt} = trackNode.getLLAExtents();

        this.zoomToLLABox(minLat, maxLat, minLon, maxLon)

    }

    // given two Vector3s, zoom to the box they define
    zoomToBox(min, max) {
        // min and max are in ECEF, so convert to LLA
        const minLLA = ECEFToLLAVD_radii(min);
        const maxLLA = ECEFToLLAVD_radii(max);
        this.zoomToLLABox(minLLA.x, maxLLA.x, minLLA.y, maxLLA.y)
    }

    zoomToLLABox(minLat, maxLat, minLon, maxLon) {
        this.lat = (minLat + maxLat) / 2;
        this.lon = (minLon + maxLon) / 2;

        const maxZoom = 15;
        const minZoom = 3;

        // find the zoom level that fits the track, ignore altitude
        // clamp to maxZoom
        // NOTE THIS IS NOT ACCOUNTING FOR WEB MERCATOR PROJECTION
        const latDiff = maxLat - minLat;
        const lonDiff = maxLon - minLon;
        if (latDiff < 0.0001 || lonDiff < 0.0001) {
            this.zoom = maxZoom;
        } else {
            const latZoom = Math.log2(360 / latDiff);
            const lonZoom = Math.log2(180 / lonDiff);
            this.zoom = Math.min(maxZoom, Math.floor(Math.min(latZoom, lonZoom) - 1));
            this.zoom = Math.max(minZoom, this.zoom);
        }
        this.latController.updateDisplay();
        this.lonController.updateDisplay();
        this.zoomController.updateDisplay();
        this.nTilesController.updateDisplay();

        // reset the switch
        this.zoomToTrackSwitchObject.selectFirstOptionQuietly();


        this.doRefresh();
    }


    doRefresh() {
        this.log("Refreshing terrain")
        assert(this.terrainNode.maps[this.mapType].map !== undefined, "Terrain map not defined when trying the set startLoading")

        // Refresh is the user's "try again". The dynamic branch clears these inside reloadMap(), but the
        // non-dynamic branch (startLoading → recalculate) bypasses reloadMap, so
        // clear here too: forget per-URL failures and re-close the service
        // circuit breaker (which can never self-heal — while tripped, its
        // pre-flight rejects every request, so no success can be recorded).
        badTextureUrls.clear();
        ServiceAvailability.reset();

        if (!this.dynamic) {
            // old way, defer loading
            this.startLoading = true;
            // recalculate() early-outs when lat/lon/zoom/nTiles are all
            // unchanged — which is exactly the state after clicking Refresh —
            // so failed tiles were never rebuilt or re-fetched. `refresh` is
            // recalculate()'s designed escape hatch (checked in its early-out,
            // cleared when consumed): it forces the full dispose-and-rebuild
            // path, whose fresh tiles re-fetch with the caches cleared above.
            this.refresh = true;
            this.flagForRecalculation();
        } else {
            // for dynamic maps, they are async anyway
            this.terrainNode.reloadMap(this.mapType)
        }

        // Subdivision is normally gated on camera movement (a fingerprint hash
        // of camera state). When the user clicks Refresh, changes Max Details,
        // or adjusts a detail slider while the camera is stationary, the gate
        // never opens and the new state never gets applied. Force a pass.
        this.requestSubdivisionPass();
    }

    /**
     * Force the next CNodeTerrainUI.update() to run a subdivision pass even if
     * the cameras haven't moved. Use after any UI/state change that should
     * cause tiles to re-evaluate (refresh, detail sliders, source change).
     */
    requestSubdivisionPass() {
        this._lastCameraFingerprint = null;        // guarantees mismatch next tick
        this._subdivGraceFrames = 120;             // ~4s of subdivision passes
        setRenderOne(true);                        // also kick a render so the result is visible
    }

    flagForRecalculation() {
        this.recalculateSoon = true;
    }

    update() {
        if (this.recalculateSoon) {
            console.log("Recalculating terrain as recalculatedSoon is true. startLoading=" + this.startLoading)

            // something of a patch with terrain, as it's often treated as a global
            // by other nodes (like the track node, when using accurate terrain for KML polygons)
            // so we recalculate it first, and then recalculate all the other nodes
            this.recalculate();

            this.recalculateSoon = false;
        }

        // we need to wait for this.terrainNode.maps[this.mapType].map to be defined
        // because it's set async in setMapType
        // setMapType can be waiting for the capabilities to be loaded
        // if (this.startLoading && this.terrainNode.maps[this.mapType].map !== undefined) {
        //     console.log("Starting to load terrain as startLoading is true, recalulateSoon=" + this.recalculateSoon)
        //     this.startLoading = false;
        //     assert(this.terrainNode.maps[this.mapType].map !== undefined, "Terrain map not defined")
        //     this.terrainNode.maps[this.mapType].map.startLoadingTiles();
        //     assert(this.terrainNode.elevationMap !== undefined, "Elevation map not defined")
        //     this.terrainNode.elevationMap.startLoadingTiles();
        // }


        if (this.dynamic & !this.disableDynamicSubdivision) {

            const views = [
                NodeMan.get("lookView"),
                NodeMan.get("mainView")
            ];

            assert(this.terrainNode, "CNodeTerrainUI: terrainNode not defined in update dynamic subdivision")

            // Call view-independent operations once per frame for elevation map
            if (this.terrainNode.elevationMap !== undefined) {
                this.terrainNode.elevationMap.subdivideTilesGeneral();
            }

            // Call view-independent operations once per frame for texture map
            if (this.terrainNode.maps[this.mapType].map && !this.terrainNode.maps[this.mapType].map.raster) {
                this.terrainNode.maps[this.mapType].map.subdivideTilesGeneral();
            }

            // Skip expensive view-specific subdivision if cameras haven't moved
            // AND tiles have had time to settle. We use a grace period so that
            // tiles still loading when the camera stops continue to get subdivided.
            //
            // The fingerprint is taken from the PREPARED camera — the projection actually
            // displayed — not from the live one. Subdivision itself already runs against the
            // prepared camera (that is what the prepare loop below was for), so anything that
            // changes the prepared camera without changing the live one changes the right answer
            // while leaving the old fingerprint identical. Video PAN is the clear case: it is an
            // asymmetric frustum shift written into projectionMatrix elements[8]/[9], touching
            // none of the terms below, so once the grace expired a pan could not wake subdivision
            // at all and the terrain stayed at the pre-pan LOD until something else moved. The
            // camera-tweak rotation and the display-only lookAt have the same property — both are
            // applied by prepareCameraForLOD, so neither reaches the live matrixWorld.
            //
            // Preparing every frame rather than only inside the grace window is what makes that
            // possible. It costs a handful of matrix operations per view; the expensive thing
            // this gate protects is the tile-tree traversal below, which is still skipped.
            const preparedViews = [];
            try {
                for (const view of views) {
                    if (!(view && view.visible && view.camera)) continue;
                    // prepareCameraForLOD is not re-entrant and does not guard itself, so only
                    // open (and only close) a bracket nobody else already owns.
                    if (view.prepareCameraForLOD && view._lodSavedZoom === undefined) {
                        view.prepareCameraForLOD();
                        preparedViews.push(view);
                    }
                    view.camera.updateMatrixWorld(true);
                    // Flat Earth rendering: tile selection tests WARPED tile
                    // spheres (Globals.flatEarthWarpSphere in
                    // calculateTileVisibility), so the frustums and camera
                    // distances built from this camera during subdivision
                    // must come from the warped RENDER pose — the selection
                    // camera has to live in the same space as the volumes it
                    // tests. This also folds the warp into the camera
                    // fingerprint below, so toggling the mode re-opens the
                    // subdivision grace window. Restored in the finally.
                    Globals.flatEarthWarpCamera?.(view.camera);
                }

                let cameraFingerprint = 0;
                this._lastLodShift ??= [];
                let shiftChanged = false;
                for (let i = 0; i < views.length; i++) {
                    const view = views[i];
                    if (!(view && view.visible && view.camera)) continue;
                    const e = view.camera.matrixWorld.elements;
                    // Hash a few matrix elements that change on any move/rotate/zoom
                    cameraFingerprint += e[0] + e[5] + e[10] + e[12] + e[13] + e[14];
                    cameraFingerprint += view.camera.fov + view.camera.zoom;
                    // ...AND the viewport pixel size. Screen-space LOD error is measured in
                    // real pixels (camera._viewportHeightPx = view.heightPx in
                    // subdivideTilesViewSpecific), so a resize WITHOUT a camera move —
                    // fullscreen toggle, window resize, tiling layout change — still needs
                    // finer/coarser tiles. Omitting this left the terrain coarse after
                    // fullscreen until the camera moved. Weighted so width/height changes
                    // can't cancel out in the sum.
                    cameraFingerprint += (view.widthPx ?? 0) + (view.heightPx ?? 0) * 1.31;

                    // The frustum shift (pan) and vertical scale (y-compress) are compared
                    // exactly and per view rather than summed in, because a sum can cancel:
                    // pan right and up by matching amounts, or pan one view and counter-pan the
                    // other, and the total is unchanged while both frusta have moved.
                    const p = view.camera.projectionMatrix.elements;
                    const pano = Globals.panoramic;
                    const panoKey = view.id === "lookView" && pano?.enabled ? `${pano.hfov}/${pano.vfov}` : "";
                    const prev = this._lastLodShift[i];
                    if (!prev || prev[0] !== p[8] || prev[1] !== p[9] || prev[2] !== p[5] || prev[3] !== panoKey) {
                        shiftChanged = true;
                        this._lastLodShift[i] = [p[8], p[9], p[5], panoKey];
                    }
                }
                if (cameraFingerprint !== this._lastCameraFingerprint || shiftChanged) {
                    this._lastCameraFingerprint = cameraFingerprint;
                    this._subdivGraceFrames = 120; // keep subdividing for ~4s after camera stops
                } else if (this._subdivGraceFrames > 0) {
                    this._subdivGraceFrames--;
                }

                // Keep a short grace alive ONLY while tiles are genuinely loading
                // (network/decode in flight), so textures that finish AFTER the
                // camera-driven grace expired still get one coverage pass (otherwise
                // a freshly-loaded child renders alongside its still-active parent —
                // z-fighting). pendingTileLoads is the authoritative in-flight set;
                // when the last load completes the grace decays over 5 frames, which
                // is the cleanup window.
                //
                // We must NOT gate this on _dirtyParents.size or a tile-count
                // signature. Both create a feedback loop: a coverage pass flips a
                // tile's active state (or re-marks a parent dirty) as a SIDE EFFECT,
                // which changes the signal, which refreshes grace, which runs another
                // pass that flips it back — churning forever with a static camera and
                // re-arming the render loop every frame (~600% CPU / continuous
                // render). During that churn pendingTileLoads is empty, so gating on
                // real loads lets grace decay and the scene finally settles; genuine
                // loading still extends it. A camera move resets grace to 120.
                const textureMap = this.terrainNode.maps[this.mapType]?.map;
                if (textureMap?.pendingTileLoads?.size > 0 && this._subdivGraceFrames < 5) {
                    this._subdivGraceFrames = 5;
                }

                if (this._subdivGraceFrames > 0) {
                    // Cameras are already in their displayed projection — the bracket opened above
                    // for the fingerprint covers this subdivision too, so tile selection uses the
                    // actual rendered FOV, direction and pan.

                    // subdivide the elevation first so elevation requests will come before textures
                    // this makes it more likely that the elevation will be ready when the texture is ready to make a tile.
                    if (this.terrainNode.elevationMap !== undefined) {
                        // Higher elevationDetail → smaller error target → more refinement.
                        const elevationTarget = this.elevationErrorTarget / this.elevationDetail;
                        for (const view of views) {
                            if (view && view.visible) {
                                this.terrainNode.elevationMap.subdivideTilesViewSpecific(view, elevationTarget);
                            }
                        }
                    }

                    // For texture maps, call subdivideTilesViewSpecific separately for each view
                    if (this.terrainNode.maps[this.mapType].map && !this.terrainNode.maps[this.mapType].map.raster) {
                        const mapDef = this.mapSources[this.mapType];
                        const baseTarget = mapDef?.errorTargetPixels ?? this.textureErrorTarget;
                        // Tile Detail (Performance Tweaks) scales it for every sitch: fewer,
                        // coarser map tiles. The elevation map above keeps its own target.
                        const textureTarget = baseTarget / (this.textureDetail * (Globals.settings?.tileDetail ?? 1));

                        for (const view of views) {
                            if (view && view.visible) {
                                this.terrainNode.maps[this.mapType].map.subdivideTilesViewSpecific(view, textureTarget);
                            }
                        }
                    }

                }
            } finally {
                // Restore in a finally: an exception anywhere in subdivision would otherwise
                // strand every view's camera in the prepared projection, quietly corrupting the
                // rendered view rather than just failing this pass.
                for (const view of views) {
                    if (view?.camera) Globals.flatEarthRestoreCamera?.(view.camera);
                }
                for (const view of preparedViews) view.restoreCameraAfterLOD();
            }

        }

        if (this.oceanSurfaceGroup?.visible) {
            this.updateOceanSurface();
        }

        // "Paint On Ground": replay the saved strokes onto tiles that have streamed
        // in or re-textured since the last pass, and refresh the brush cursor.
        // Returns immediately when the sitch has no paint.
        this.groundPainter?.update();

        // Self-disable the paused keep-alive once the terrain is fully settled, so
        // the render loop can sleep (shouldSleepAnimationLoop needs
        // hasPausedBackgroundWork()===false). Running this node's update() ~60x/sec
        // while paused-but-focused — even though each call is cheap — kept the loop
        // alive and pegged the GC threads (~600% CPU). "Settled" = no subdivision
        // grace left, nothing loading, no pending recalc/refresh. While asleep, a
        // camera move (controls -> setRenderOne) or an async tile-load completion
        // (-> setRenderOne) wakes the loop, which re-runs this update, re-detects
        // work (grace gets re-armed / pendingTileLoads grows) and re-enables itself.
        // pendingTileLoads is a Set that only QuadTreeMapTexture maintains; the
        // elevation map (QuadTreeMapElevation) has no such field, so it needs the
        // per-tile isLoadingElevation flag instead. Keep the loop awake while either
        // map still has work in flight so freshly-loaded tiles get drawn.
        const texMap = this.terrainNode?.maps?.[this.mapType]?.map;
        const elevMap = this.terrainNode?.elevationMap;
        const texMapPending = texMap?.pendingTileLoads?.size > 0;
        const elevMapPending = !!elevMap?.getAllTiles?.().some(t => t.isLoadingElevation);
        // NOTE: do NOT include this.startLoading here — its only reset site is
        // commented out, so it would latch updateWhilePaused true forever (loop never
        // sleeps) after a Refresh/detail change on a non-dynamic terrain sitch.
        this.updateWhilePaused = this._subdivGraceFrames > 0
            || texMapPending || elevMapPending
            || !!this.recalculateSoon || !!this.refresh
            // A cached/empty block may produce no loading event. Keep advancing
            // the bounded calculation pass while the timeline is paused.
            || !!(this.showOceanSurface && !this.oceanSurfaceCalculationLocked && this.buildingsNode?.inundationLoading())
            // Paint Mode needs update() to keep running so the brush cursor tracks
            // the surface while the camera moves with the pointer held still.
            || !!this.groundPaintParams.paintMode;
    }

    recalculate() {
        // if the values have changed, then we need to make a new terrain node
        if (this.lat === this.oldLat && this.lon === this.oldLon && this.zoom === this.oldZoom
            && this.nTiles === this.oldNTiles
            && !this.refresh) {

            if (this.elevationScale === this.oldElevationScale)
                return;

            // // so JUST the elevation scale has changed, so we can just update the elevation map
            // // and recalculate the curves for the tiles in the current map

            const map = this.terrainNode.maps[this.mapType].map;
            map.options.zScale = this.elevationScale;

            //also set the elevation scale on the elevation map
            // (probably only need to do this)
            if (this.terrainNode.elevationMap) {
                this.terrainNode.elevationMap.options.zScale = this.elevationScale;
            }

            map.recalculateCurveMap(this.terrainNode.radius, true)

            return;

        }
        this.oldLat = this.lat;
        this.oldLon = this.lon;
        this.oldZoom = this.zoom;
        this.oldNTiles = this.nTiles;
        this.oldElevationScale = this.elevationScale;
        this.refresh = false;


        let terrainID = "TerrainModel"
        // Remove the old terrain. It may still be WIRED — sitches with a
        // Flattening slider link a "flattening" GUI node into it
        // (SituationSetup) — and disposeRemove correctly refuses linked
        // nodes, so the old direct call asserted on every rebuild (map
        // change, 3D buildings toggle) in any sitch with flattening.
        // Unlink first, and remember the inputs so the rebuilt node keeps
        // them: without the re-wire the Flattening slider silently stopped
        // working after a rebuild.
        let oldInputs = null;
        if (this.terrainNode) {
            terrainID = this.terrainNode.id;
            oldInputs = {...this.terrainNode.inputs};
            NodeMan.unlinkDisposeRemove(terrainID);
            this.terrainNode = null;
        }
        // and make a new one
        this.terrainNode = new CNodeTerrain({
            id: terrainID,
            deferLoad: true,
            UINode: this,
            }
        )
        if (oldInputs) {
            for (const key of Object.keys(oldInputs)) {
                this.terrainNode.addInput(key, oldInputs[key]);
            }
        }

        this.updateTerrainAndOceanVisibility();
    }

    // one time button to add a terrain node
    addTerrain() {
        this.recalculate();
        this.gui.remove(this.addTerrain)
    }


}
