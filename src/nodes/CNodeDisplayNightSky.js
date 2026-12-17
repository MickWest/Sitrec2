import {allowAnimationProperties} from "../timeline/AnimationControls";
import {satelliteAutoloadDefault} from "../SatelliteCatalogLoader";
import {satelliteTracksFolder} from "../SatelliteMenus";
import {SIMULATED_SATELLITE_COLOR, simulateUnavailableDefault} from "../SatelliteSimulation";
import {CNode3DGroup} from "./CNode3DGroup";
import {CNodeAtmosphericOptics} from "./CNodeAtmosphericOptics";
import {CNodeCityLights} from "./CNodeCityLights";
import {CNodeEclipse} from "./CNodeEclipse";
import {CNodeLunarEclipse} from "./CNodeLunarEclipse";
import {CNodeWaterReflection} from "./CNodeWaterReflection";
import {GlobalNightSkyScene, GlobalScene, GlobalSunSkyScene, setupNightSkyScene, setupSunSkyScene} from "../LocalFrame";
import {Color, Group, Matrix4, Ray, Scene, Sphere, Vector3} from "three";
import {degrees, radians} from "../utils";
import {envFlag, getEnv} from "../envUtils";
import {isSecureBuild, isServerless} from "../configUtils";
import {FileManager, GlobalDateTimeNode, Globals, guiMenus, guiShowHide, markSitchDirty, NodeMan, setRenderOne, Sit} from "../Globals";
import {ensureNightSkyFiles} from "../ExtraFiles";
import {
    DebugArrow,
    DebugArrowAB,
    DebugWireframeSphere,
    propagateLayerMaskObject,
    rayIntersectsEllipsoid,
    setLayerMaskRecursive
} from "../threeExt";
import {ECEFToLLAVD_radii, wgs84} from "../LLA-ECEF-ENU";
import {getAzElFromPositionAndForward} from "../SphericalMath";
import {disableFreeLook} from "../FreeLookGuard";
// npm install three-text2d --save-dev
// https://github.com/gamestdio/three-text2d
//import { MeshText2D, textAlign } from 'three-text2d'
import {observerExtinction} from "../ExposurePhotometry";
import {LongExposure} from "../LongExposure";
import {isNewCustomSitch, newSitchStarsMain} from "../StartupDefaults";
import * as LAYER from "../LayerMasks";
import {par} from "../par";


import {CNodeDisplayGlobeCircle} from "./CNodeDisplayGlobeCircle";
import {CNodeDisplayEarthShadow} from "./CNodeDisplayEarthShadow";
import {CNodeDisplayMoonShadow} from "./CNodeDisplayMoonShadow";
import {assert} from "../assert";
import {intersectSphere2, V3} from "../threeUtils";
// Legacy cone controls are shared with the standalone flare scanner. The
// photometric path uses continuous flux and sunlight models through CSatellite.
import {FLARE, flareRamp} from "../../tools/shf/flarePhysics.js";
import {STARLINK_PER_SATELLITE, STARLINK_PROFILES} from "../../tools/shf/satellitePhotometry.js";
import {
    getCelestialDirectionFromRaDec,
    getECEFToEQJMatrix,
    getEQJToECEFMatrix,
    getGeocentricBodyPositionECEF,
    updateAberrationUniforms
} from "../CelestialMath";
import {ViewMan} from "../CViewManager";
import {CNodeLabeledArrow} from "./CNodeLabels3D";
import {CNodeDisplaySkyOverlay} from "./CNodeDisplaySkyOverlay";
import {celestialLabelDensity} from "../CelestialLabelLayout";
import {CNodeVideoSkyLines} from "./CNodeVideoSkyLines";
import {CNodeViewUI} from "./CNodeViewUI";
import {CNodeViewEphemeris} from "./CNodeViewEphemeris";
import {CNodeSkyPlotView} from "./CNodeSkyPlotView";
import {CNodeStarChartView} from "./CNodeStarChartView";
import {sharedMenuKey, viewMenuKey} from "../ViewUIBarMenus";
import {SatelliteEditor} from "../SatelliteEditor";
//import { eci_to_geodetic } from '../../pkg/eci_convert';
// npm install satellite.js --save-dev
// installed with
// npm install astronomy-engine --save-dev
// in the project dir (using terminal in PHPStorm)
import * as Astronomy from "astronomy-engine";

// Star field rendering system
import {CStarField} from "./CStarField";
import {CCelestialElements} from "./CCelestialElements";
import {
    applyRefractionECI,
    REFRACTION_DEFAULTS,
    refractionOptsFromUniforms,
    refractionUniforms,
    zenithECEFFromLatLon,
    zenithEQJFromLatLon,
} from "../atmosphere/refraction";
import {setupRefractionGUI} from "../atmosphere/refractionSettings";
import {excludeFromTerrestrialRefraction} from "../atmosphere/terrestrialRefraction";
import {CPlanets} from "./CPlanets";
import {CSatellite} from "./CSatellite";
import {EventManager} from "../CEventManager";
import {showTLEFilterDialog} from "../TLEFilterDialog";
import {showError} from "../showError";
import {t} from "../i18n";
import {docUrl} from "../docsRegistry";


// A date of the loaded TLE range as "YYYY-MM-DD HH:MM:SS" (UTC), as shown at the top right of
// the main view and in the Satellites menu.
function formatTLEDate(date) {
    return date.toISOString().slice(0, 19).replace("T", " ");
}

// other source of stars, if we need more (for zoomed-in pics)
// https://www.astronexus.com/hyg

// TLE Data is in fixed positions in a 69 character string, which is how the satellite.js library expects it
// but sometimes we get it with spaces removed, as it's copied from a web page
// so we need to fix that
// 1 48274U 21035A 21295.90862762 .00005009 00000-0 62585-4 0 9999
// 2 48274 41.4697 224.1728 0006726 240.5427 202.4055 15.60684462 27671
// becomes
// 0000000001111111111222222222233333333334444444444555555555566666666667777777777
// 1234567890123456789012345678901234567890123456789012345678901234567890123456789
// 1 48274U 21035A   21295.90862762  .00005009  00000-0  62585-4 0  9999
// 2 48274  41.4697 224.1728 0006726 240.5427 202.4055 15.60684462 27671


// 0000000001111111111222222222233333333334444444444555555555566666666667777777777
// 1234567890123456789012345678901234567890123456789012345678901234567890123456789
// 1 48274U 21035A 21296.86547910 .00025288 00000-0 29815-3 0 9999
// 1 48274U 21035A   21296.86547910  .00025288  00000-0  29815-3 0  9999
// 2 48274 41.4699 218.3498 0006788 245.5794 180.5604 15.60749710 27823
// 2 48274  41.4699 218.3498 0006788 245.5794 180.5604 15.60749710 27823

// 0 STARLINK-1007
// 1 44713U 19074A   23216.03168702  .00031895  00000-0  21481-2 0  9995
// 2 44713  53.0546 125.3135 0001151  98.9698 261.1421 15.06441263205939


// NightSkyFiles - loaded when Sit.nightSky is true, defined in ExtraFiles.js
// export const NightSkyFiles = {
//     IAUCSN: "nightsky/IAU-CSN.txt",
//     BSC5: "nightsky/BSC5.bin",
// }


export class CNodeDisplayNightSky extends CNode3DGroup {

    constructor(v) {
        if (v.id === undefined) v.id = "NightSkyNode"
        super(v);
        allowAnimationProperties(Sit, "starScale", "starLimit", "planetScale", "satScale", "flareScale");
        for (const view of ["Main", "Look", "Video"]) {
            for (const layer of ["Stars", "EquatorialGrid", "AzimuthalGrid", "Ridgeline", "Constellations",
                "ConstellationNames", "HorizonCompassRibbon", "CelestialVectors", "SunArrow", "MoonArrow",
                "MercuryArrow", "VenusArrow", "MarsArrow", "JupiterArrow", "SaturnArrow", "UranusArrow",
                "NeptuneArrow", "PlutoArrow"]) {
                allowAnimationProperties(this, "show" + layer + view);
            }
        }
        allowAnimationProperties(this, "showHorizonCompassCardinals", "showHorizonCompassHeadings",
            "horizonCompassOpacity", "horizonCompassTextSize", "celestialGridSpacing", "celestialLineWidth",
            "celestialLabelDensity", "celestialLabelSize", "celestialLabelOpacity", "constellationStyle");
        //     this.checkInputs(["cloudData", "material"])
        this.addInput("startTime", GlobalDateTimeNode)


        if (GlobalNightSkyScene === undefined) {
            setupNightSkyScene(new Scene())
        }
        if (GlobalSunSkyScene === undefined) {
            setupSunSkyScene(new Scene())
        }

        const satGUI = guiMenus.satellites;
        const selectionGUI = satGUI.addFolder("Selection & Filters").close();
        const satelliteLabelsGUI = this.satelliteLabelsGUI = satGUI.addFolder("Labels").close();
        const tracksGUI = satelliteTracksFolder(satGUI);
        const orbitDataGUI = satGUI.addFolder("Orbit Data").close();
        const brightnessGUI = satGUI.addFolder("Brightness").close();
        const modelsGUI = brightnessGUI.addFolder("Lighting & Flare Models").close();
        const closeSatelliteMenu = () => satGUI.close();

        // globe used for collision
        // and specifying the center of the Earth
        // Use POLAR_RADIUS (slightly smaller than equatorial) so that cameras on
        // the surface at equatorial radius are outside the sphere, avoiding false
        // ray-sphere intersections for above-horizon satellites.
        this.globe = new Sphere(new Vector3(0, 0, 0), wgs84.POLAR_RADIUS)

        this.camera = NodeMan.get("lookCamera").camera;
        assert(this.camera, "CNodeDisplayNightSky needs a look camera")

        this.mainCamera = NodeMan.get("mainCamera").camera;
        assert(this.mainCamera, "CNodeDisplayNightSky needs a main camera")

        // Create star field instance for rendering stars
        this.starField = new CStarField({
            starLimit: Sit.starLimit ?? 6.5,
            starScale: Sit.starScale ?? 1.0,
            sphereRadius: 100
        });

        // Create celestial elements instance (grid, constellations)
        this.celestialElements = new CCelestialElements({
            sphereRadius: 100,
            lineWidth: v.celestialLineWidth ?? 0.25,
        });
        this.celestialLineWidth = this.celestialElements.lineWidth;
        this.addSimpleSerial("celestialLineWidth");
        this.celestialGridSpacing = v.celestialGridSpacing ?? 10;
        this.addSimpleSerial("celestialGridSpacing");

        // Create planets instance
        this.planets = new CPlanets({
            sphereRadius: 100
        });

        // Create satellites instance
        this.satellites = new CSatellite({
            simulateUnavailable: v.simulateUnavailable ?? simulateUnavailableDefault(Sit),
            showOtherSatellites: v.showOtherSatellites ?? false,
            showSatelliteTracks: Sit.showSatelliteTracks ?? false,
            showFlareTracks: Sit.showFlareTracks ?? false,
            showSatelliteGround: Sit.showSatelliteGround ?? false,
            flareAngle: 5,
            penumbraDepth: 5000
        });

        if (Sit.name === "custom" && !Sit.mods && !Sit.templateSource) this.satellites.showSatellites = false;
        this.firstRenderTLE = true;
        this.fullBrightnessUpdate = false;
        EventManager.addEventListener("tleLoaded", () => {
            this.firstRenderTLE = true;
        });
        // Sizes and Starlink designs arrive after the satellites (CSatellite.applySatelliteSizes).
        EventManager.addEventListener("satelliteSizesApplied", () => {
            this.fullBrightnessUpdate = true;
        });

        if (envFlag(Globals.env?.SITREC_USE_CUSTOM_TLE)) {

            const menuName = Globals.env.SITREC_CUSTOM_TLE_MENU_NAME || "Custom Satellites";
            const tooltipText = Globals.env.SITREC_CUSTOM_TLE_TOOLTIP || "Download satellite orbits (TLE data) for the playhead date from this deployment's own source.\nIf satellites are already loaded, Sitrec asks whether to merge or replace them.";


            satGUI.add(this.satellites,"updateCustomSats").name(menuName)
                .onChange(closeSatelliteMenu)
                .tooltip(tooltipText)

        }

        // The secure build ships no default TLE endpoints, so it never shows these entries.
        const defaultTLESources = !isSecureBuild && envFlag(Globals.env?.SITREC_ENABLE_DEFAULT_TLE_SOURCES);

        if (defaultTLESources) {

            satGUI.add(this.satellites, "updateLEOSats").name(t("nightSky.loadLEO.label"))
                .onChange(closeSatelliteMenu)
                .tooltip(t("nightSky.loadLEO.tooltip"))
        }

        if (getEnv("CURRENT_STARLINK", process.env.CURRENT_STARLINK)) {
            const currentFolder = getEnv("CURRENT_ACTIVE", process.env.CURRENT_ACTIVE) ? orbitDataGUI : satGUI;
            currentFolder.add(this.satellites, "updateStarlink").name(t("nightSky.loadStarlink.label"))
                .onChange(closeSatelliteMenu)
                .tooltip(t("nightSky.loadStarlink.tooltip"))
        }

        // The server serves these from CelesTrak by default, or from shared.env
        // (see proxy.php), so the item follows the same switches. A deployment
        // may set any one of the four; the loader reports the ones it lacks.
        const operatorSupGPConfigured = [
            getEnv("CURRENT_ONEWEB", process.env.CURRENT_ONEWEB),
            getEnv("CURRENT_KUIPER", process.env.CURRENT_KUIPER),
            getEnv("CURRENT_AST", process.env.CURRENT_AST),
            getEnv("CURRENT_IRIDIUM", process.env.CURRENT_IRIDIUM),
        ].some(Boolean);
        if (defaultTLESources || operatorSupGPConfigured) {
            orbitDataGUI.add(this.satellites, "updateOperatorSupGP").name(t("nightSky.loadOperatorSupGP.label"))
                .onChange(closeSatelliteMenu)
                .tooltip(t("nightSky.loadOperatorSupGP.tooltip"))
        }

        if (getEnv("CURRENT_ACTIVE", process.env.CURRENT_ACTIVE)) {
            satGUI.add(this.satellites, "updateActive").name(t("nightSky.loadActive.label"))
                .onChange(closeSatelliteMenu)
                .tooltip(t("nightSky.loadActive.tooltip"))
        }

        if (defaultTLESources) {

            orbitDataGUI.add(this.satellites, "updateSLOWSats").name(t("nightSky.loadSlow.label"))
                .onChange(closeSatelliteMenu)
                .tooltip(t("nightSky.loadSlow.tooltip"))

            orbitDataGUI.add(this.satellites, "updateALLSats").name(t("nightSky.loadAll.label"))
                .onChange(closeSatelliteMenu)
                .tooltip(t("nightSky.loadAll.tooltip"))
        }

        orbitDataGUI.add(this.satellites, "simulateUnavailable").name(t("nightSky.simulateUnavailable.label"))
            .listen().onChange(() => setRenderOne(true))
            .tooltip(t("nightSky.simulateUnavailable.tooltip"));
        this.addTLERangeMenu(orbitDataGUI);

        modelsGUI.add(this.satellites, 'flareAngle', 0, 20, 0.1).listen().name(t("nightSky.flareAngle.label")).tooltip(t("nightSky.flareAngle.tooltip"))
        this.addSimpleSerial("flareAngle")

        modelsGUI.add(this.satellites, 'flareModel', ["Geocentric Nadir", "Geodetic Nadir"]).listen()
            .name(t("nightSky.flareModel.label")).tooltip(t("nightSky.flareModel.tooltip"))
            .onChange(() => setRenderOne(true))
        this.addSimpleSerial("flareModel")

        satGUI.add(this.satellites, "nameFilter").name("Search Loaded Satellites").listen()
            .tooltip("Narrow the enabled categories by name or exact NORAD number. Separate searches with commas. Clear to show all matches in those categories.")
            .onChange(() => {
                this.satellites.filterSatellites();
                this.fullBrightnessUpdate = true;
                markSitchDirty();
                setRenderOne(true);
            });
        this.addSimpleSerial("nameFilter");

        const changedPhotometry = () => {
            this.fullBrightnessUpdate = true;
            this.updatePhotometryControls();
            markSitchDirty();
            setRenderOne(true);
        };
        this.realisticSatellites = isNewCustomSitch();
        this.addSimpleSerial("realisticSatellites");
        this.realisticController = brightnessGUI.add(this, "realisticSatellites").listen()
            .name(t("nightSky.realisticSatellites.label")).tooltip(t("nightSky.realisticSatellites.tooltip"))
            .asListCheckbox().onChange(changedPhotometry);
        this.satelliteMagnitudeLimitEnabled = false;
        this.satelliteMagnitudeLimit = 7.5;
        this.addSimpleSerial("satelliteMagnitudeLimitEnabled");
        this.addSimpleSerial("satelliteMagnitudeLimit");
        modelsGUI.add(this.satellites, "brightnessModel", ["Photometric estimate", "Legacy cone"]).listen()
            .name(t("nightSky.brightnessModel.label")).tooltip(t("nightSky.brightnessModel.tooltip"))
            .onChange(changedPhotometry);
        this.magnitudeLimitEnabledController = brightnessGUI.add(this, "satelliteMagnitudeLimitEnabled").listen()
            .name(t("nightSky.limitByMagnitude.label")).tooltip(t("nightSky.limitByMagnitude.tooltip"))
            .asListCheckbox().onChange(changedPhotometry);
        this.magnitudeLimitController = brightnessGUI.add(this, "satelliteMagnitudeLimit", -5, 20, 0.1).listen()
            .name(t("nightSky.satelliteMagnitudeLimit.label")).tooltip(t("nightSky.satelliteMagnitudeLimit.tooltip"))
            .onChange(changedPhotometry);
        const profiles = Object.fromEntries(Object.entries(STARLINK_PROFILES).map(([key, profile]) => [profile.label, key]));
        // Second in the list: each satellite's own design, from the GCAT catalog.
        const [unknownLabel] = Object.keys(profiles);
        const {[unknownLabel]: unknownKey, ...designs} = profiles;
        const profileChoices = {[unknownLabel]: unknownKey,
            [t("nightSky.starlinkProfile.perSatellite")]: STARLINK_PER_SATELLITE, ...designs};
        this.starlinkProfileController = modelsGUI.add(this.satellites, "starlinkProfile", profileChoices).listen()
            .name(t("nightSky.starlinkProfile.label")).tooltip(t("nightSky.starlinkProfile.tooltip"))
            .onChange(changedPhotometry);
        modelsGUI.add(this.satellites, "illuminationModel", ["Finite Sun + atmosphere", "Finite Sun", "Legacy fade"]).listen()
            .name(t("nightSky.illuminationModel.label")).tooltip(t("nightSky.illuminationModel.tooltip"))
            .onChange(changedPhotometry);
        this.penumbraController = modelsGUI.add(this.satellites, 'penumbraDepth', 0, 100000, 1).listen().name(t("nightSky.penumbraDepth.label"))
            .tooltip(t("nightSky.penumbraDepth.tooltip"))
            .onChange(changedPhotometry);
        this.addSimpleSerial("penumbraDepth")

        this.showSunArrows = Sit.showSunArrows;
        this.sunArrowGroup = new Group();
        this.sunArrowGroup.visible = this.showSunArrows;
        GlobalScene.add(this.sunArrowGroup)
        satGUI.add(this, "showSunArrows").asListCheckbox().listen().onChange(() => {
            setRenderOne(true);
            this.sunArrowGroup.visible = this.showSunArrows;
        }).name(t("nightSky.sunAngleArrows.label"))
            .tooltip(t("nightSky.sunAngleArrows.tooltip"))
        this.addSimpleSerial("showSunArrows")

        this.celestialGUI = guiShowHide.addFolder("Celestial").close().tooltip(t("nightSky.celestialFolder.tooltip"));
        this.starsAndPlanetsGUI = this.celestialGUI.addFolder("Stars and Planets").close();
        this.linesGUI = this.celestialGUI.addFolder("Lines").close();
        this.labelsGUI = this.celestialGUI.addFolder("Labels").close();
        this.horizonCompassGUI = this.celestialGUI.addFolder("Horizon Compass").close();
        this.vectorsGUI = this.celestialGUI.addFolder("Vectors").close();
        this.shadowsGUI = this.celestialGUI.addFolder("Shadows").close();
        this.eclipsesGUI = this.celestialGUI.addFolder("Eclipses").close();
        this.extraViewsGUI = this.celestialGUI.addFolder("Extra Celestial Views").close();

        this.restoreCelestialViewVisibility(v, true);
        for (const key of ["showConstellationNamesVideo", "showHorizonCompassRibbonVideo", "showRidgelineVideo", "showStarsVideo",
            "showDeepSkyObjectsMain", "showDeepSkyObjectsLook", "showDeepSkyObjectsVideo"]) {
            this[key] = v[key] ?? false;
            this.addSimpleSerial(key);
        }
        this.groupPleiades = v.groupPleiades ?? true;
        this.celestialLabelSize = v.celestialLabelSize ?? 12;
        this.celestialLabelDensity = celestialLabelDensity(v.celestialLabelDensity);
        this.deepSkyMagnitude = v.deepSkyMagnitude ?? 10.5;
        for (const category of ["Galaxies", "Clusters", "Nebulae"]) {
            this[`deepSky${category}`] = v[`deepSky${category}`] ?? true;
            this.addSimpleSerial(`deepSky${category}`);
        }
        this.addSimpleSerials(["groupPleiades", "celestialLabelSize", "celestialLabelDensity", "deepSkyMagnitude"]);
        const horizonVisibility = this.addCelestialViewPair(this.horizonCompassGUI,
            "showHorizonCompassRibbon", "Horizon Compass", "horizonCompass",
            "Show true compass bearings and degree ticks along the sea-level horizon. Distant terrain can rise above the ribbon.",
            () => setRenderOne(true), "showHorizonCompassRibbonVideo");
        horizonVisibility.main.asFolderToggle({paired: true});
        this.showHorizonCompassCardinals = v.showHorizonCompassCardinals ?? true;
        this.showHorizonCompassHeadings = v.showHorizonCompassHeadings ?? true;
        this.horizonCompassGUI.add(this, "showHorizonCompassCardinals").asListCheckbox().listen()
            .name("Cardinal Directions").tooltip("Show N, NE, E, SE, S, SW, W and NW labels on the compass ribbon.")
            .onChange(() => setRenderOne(true));
        this.horizonCompassGUI.add(this, "showHorizonCompassHeadings").asListCheckbox().listen()
            .name("Headings (Degrees)").tooltip("Show numeric degree labels on the compass ribbon. Tick marks remain visible.")
            .onChange(() => setRenderOne(true));
        this.horizonCompassOpacity = v.horizonCompassOpacity ?? 1;
        this.horizonCompassTextSize = v.horizonCompassTextSize ?? 14;
        this.horizonCompassGUI.add(this, "horizonCompassOpacity", 0, 1, 0.01).name("Opacity")
            .listen().onChange(() => setRenderOne(true))
            .tooltip("Opacity of the horizon line, ticks and compass labels.");
        this.horizonCompassGUI.add(this, "horizonCompassTextSize", 6, 40, 1).name("Text Size")
            .listen().onChange(() => setRenderOne(true))
            .tooltip("Size of compass direction labels in display pixels. Degree labels scale with them.");
        this.addSimpleSerials(["horizonCompassOpacity", "horizonCompassTextSize",
            "showHorizonCompassCardinals", "showHorizonCompassHeadings"]);

        const vectorVisibility = this.addCelestialViewPair(this.vectorsGUI,
            "showCelestialVectors", "Celestial Vectors", "celestialVectors",
            "Show the selected celestial vectors in this view. The individual vector choices are retained while the folder is off.",
            () => { this.updateCelestialVectorVisibility(); setRenderOne(true); });
        vectorVisibility.main.asFolderToggle({paired: true});
        for (const name of this.planets.planets) this.addCelestialArrow(name);

        this.celestialArrowsOnTraverse = false;
        this.vectorsGUI.add(this, "celestialArrowsOnTraverse").asListCheckbox()
            .listen()
            .onChange((x) => {
                if (x) {
                    this.updateCelestialArrowsTo("traverseObject")
                } else {
                    this.updateCelestialArrowsTo("lookCamera")
                }
            })
            .name(t("nightSky.vectorsOnTraverse.label"))
            .tooltip(t("nightSky.vectorsOnTraverse.tooltip"));
        this.addSimpleSerial("celestialArrowsOnTraverse");


        this.flareRegionGroup = new Group();
        // get a string of the current time in MS
        const timeStamp = new Date().getTime().toString();
        this.flareRegionGroup.debugTimeStamp = timeStamp;
        this.flareRegionGroup.visible = this.showFlareRegion;
        GlobalScene.add(this.flareRegionGroup)

        this.flareBandGroup = new Group();

        new CNodeDisplayGlobeCircle({
            id: "globeCircle1",
            normal: new Vector3(1, 0, 0),
            color: [1, 1, 0],
            width: 2,
            offset: 3000000,
            container: this.flareBandGroup,
        })

        new CNodeDisplayGlobeCircle({
            id: "globeCircle2",
            normal: new Vector3(1, 0, 0),
            color: [0, 1, 0],
            width: 2,
            offset: 5000000,
            container: this.flareBandGroup,
        })

        GlobalScene.add(this.flareBandGroup)


        setLayerMaskRecursive(this.flareBandGroup, LAYER.MASK_HELPERS);


        if (Sit.showEarthShadow === undefined)
            Sit.showEarthShadow = false;


        this.earthShadow = new CNodeDisplayEarthShadow({
            id: "earthShadow",
            altitude: this.earthShadowAltitude,
            fromSun: this.satellites.fromSun.clone(),
            gui: this.shadowsGUI,
            visible: Sit.showEarthShadow,
        });

        if (Sit.showMoonShadow === undefined)
            Sit.showMoonShadow = false;

        this.moonShadow = new CNodeDisplayMoonShadow({
            id: "moonShadow",
            gui: this.shadowsGUI,
            visible: Sit.showMoonShadow,
        });

        this.showFlareRegionMain = Sit.showFlareRegion ?? false;
        this.showFlareBand = Sit.showFlareBand;

        this.maxLabelsDisplayed = 1000;

        const satelliteOptions = [
            {
                key: "showSatellites", name: t("nightSky.showSatellitesGlobal.label"), tip: t("nightSky.showSatellitesGlobal.tooltip"), object: this.satellites, action: () => {
                    this.satelliteGroup.visible = this.satellites.showSatellites;
                    this.satellites.filterSatellites()
                }
            },
            {
                key: "showStarlink",
                name: t("nightSky.showStarlink.label"),
                tip: t("nightSky.showStarlink.tooltip"),
                object: this.satellites,
                action: () => this.satellites.filterSatellites()
            },
            {key: "showISS", name: t("nightSky.showISS.label"), tip: t("nightSky.showISS.tooltip"), object: this.satellites, action: () => this.satellites.filterSatellites()},
            {
                key: "showBrightest",
                name: t("nightSky.celestrackBrightest.label"),
                tip: t("nightSky.celestrackBrightest.tooltip"),
                object: this.satellites,
                action: () => this.satellites.filterSatellites()
            },
            {
                key: "showOtherSatellites",
                name: t("nightSky.otherSatellites.label"),
                tip: t("nightSky.otherSatellites.tooltip"),
                object: this.satellites,
                action: () => this.satellites.filterSatellites()
            },
            {
                key: "showSatelliteList",
                name: t("nightSky.list.label"),
                tip: t("nightSky.list.tooltip"),
                object: this.satellites,
                action: () => this.satellites.filterSatellites()
            },
            {
                key: "showSatelliteTracks",
                name: t("nightSky.satelliteArrows.label"),
                tip: t("nightSky.satelliteArrows.tooltip"),
                object: this.satellites,
                action: () => this.satelliteTrackGroup.visible = this.satellites.showSatelliteTracks
            },
            {
                key: "showFlareTracks",
                name: t("nightSky.flareLines.label"),
                tip: t("nightSky.flareLines.tooltip"),
                object: this.satellites,
                action: () => this.satelliteFlareTracksGroup.visible = this.satellites.showFlareTracks
            },
            {
                key: "showSatelliteGround",
                name: t("nightSky.satelliteGroundArrows.label"),
                tip: t("nightSky.satelliteGroundArrows.tooltip"),
                object: this.satellites,
                action: () => this.satelliteGroundGroup.visible = this.satellites.showSatelliteGround
            },
            {
                key: "showSatelliteNames",
                name: t("nightSky.satelliteLabelsLook.label"),
                tip: t("nightSky.satelliteLabelsLook.tooltip"),
                object: this.satellites,
                action: () => setRenderOne(true)
            },
            {
                key: "showSatelliteNamesMain",
                name: t("nightSky.satelliteLabelsMain.label"),
                tip: t("nightSky.satelliteLabelsMain.tooltip"),
                object: this.satellites,
                action: () => setRenderOne(true)
            },
            {
                key: "labelFlares",
                name: t("nightSky.labelFlaresOnly.label"),
                tip: t("nightSky.labelFlaresOnly.tooltip"),
                object: this.satellites,
                action: () => setRenderOne(true)
            },
            {
                key: "labelLit",
                name: t("nightSky.labelLitOnly.label"),
                tip: t("nightSky.labelLitOnly.tooltip"),
                object: this.satellites,
                action: () => setRenderOne(true)
            },
            {
                key: "labelLookVisible",
                name: t("nightSky.labelLookVisibleOnly.label"),
                tip: t("nightSky.labelLookVisibleOnly.tooltip"),
                object: this.satellites,
                action: () => setRenderOne(true)
            },
            {
                key: "showFlareRegionMain",
                name: t("nightSky.flareRegion.label"),
                tip: t("nightSky.flareRegion.tooltip"),
                object: this,
                action: () => { this.applyFlareRegionLookMask(); setRenderOne(true); }
            },
            {
                key: "showFlareBand",
                name: t("nightSky.flareBand.label"),
                tip: t("nightSky.flareBand.tooltip"),
                object: this,
                action: () => this.flareBandGroup.visible = this.showFlareBand
            },
        ];

        let showSatellitesController = null;
        let satelliteLabelsMainController = null;
        satelliteOptions.forEach(option => {
            const folder = ["showSatellites", "showFlareBand", "showFlareRegionMain"].includes(option.key) ? satGUI
                : ["showStarlink", "showISS", "showBrightest", "showOtherSatellites", "showSatelliteList"].includes(option.key) ? selectionGUI
                    : ["showSatelliteNames", "showSatelliteNamesMain", "labelFlares", "labelLit", "labelLookVisible"].includes(option.key) ? satelliteLabelsGUI
                        : tracksGUI;
            const ctrl = folder.add(option.object, option.key).listen().onChange(() => {
                setRenderOne(true);
                option.action();
            }).name(option.name);
            if (option.tip) ctrl.tooltip(option.tip);
            if (option.key === "showSatelliteNames" || option.key === "showSatelliteNamesMain") {
                ctrl.asViewCheckbox(option.key === "showSatelliteNamesMain" ? "mainView" : "lookView",
                    t("nightSky.satelliteLabels"));
                if (option.key === "showSatelliteNamesMain") satelliteLabelsMainController = ctrl;
            } else if (option.key === "showFlareRegionMain") {
                ctrl.name("Flare Region in Main View")
                    .asViewCheckbox("mainView", t("nightSky.flareRegion.label"));
            } else if (ctrl.$input?.type === "checkbox") {
                ctrl.asListCheckbox();
            }
            if (option.key === "showSatellites") showSatellitesController = ctrl;
            // All satellite properties now have getters/setters on NightSkyNode
            // so they should be serialized directly (not with satellites. prefix)
            this.addSimpleSerial(option.key);
        });
        // The restrictions also filter diagnostic arrows, so they stay usable
        // when labels are off. Only the label-count control depends on the pair.
        satelliteLabelsMainController.asFolderToggle({paired: true, fadeOnlyMarked: true});

        // The satellites are ONE group in the world scene, drawn in whichever views can see it,
        // so the master switch is a SHARED control rather than one per view: both 3D header
        // menus and both header bars surface the same switch. Published out here rather than
        // from the table above so it reads as an ordinary .shareAs() chain, which is also what
        // tests/ViewUIBarMenus.test.js scans for.
        showSatellitesController.shareAs(sharedMenuKey("showSatellites"));

        // ── TLE Filter buttons ──
        this._tleFilterDialog = null; // reference to open dialog element
        satGUI.add({filterTLEs: () => this.openTLEFilterDialog()}, 'filterTLEs')
            .name(t("nightSky.filterTLEs.label"))
            .tooltip(t("nightSky.filterTLEs.tooltip"));

        selectionGUI.add({clearTLEFilter: () => {
            this.satellites.tleFilterResults = null;
            this.satellites.tleFilterFrameData = null;
            this.satellites.filterSatellites();
            setRenderOne(2);
        }}, 'clearTLEFilter')
            .name(t("nightSky.clearTLEFilter.label"))
            .tooltip(t("nightSky.clearTLEFilter.tooltip"));

        satelliteLabelsGUI.add(this, "maxLabelsDisplayed", 100, 10000, 100).listen().name(t("nightSky.maxLabelsDisplayed.label"))
            .tooltip(t("nightSky.maxLabelsDisplayed.tooltip"))
            .fadeWhenFolderOff()
            .onChange(() => setRenderOne(true));
        this.addSimpleSerial("maxLabelsDisplayed");

        this.flareBandGroup.visible = this.showFlareBand;

        // NOTE: older vars set from Sit
        // they will get saves as all of Sit is saved
        // the addSimpleSerial calls were doing nothing

        // Physically-correct star rendering, for use with a camera diffraction PSF. Off by
        // default: with no PSF in the chain, a fixed-size point carrying its magnitude as
        // intensity looks WORSE than the disc approximation, because nothing is left to turn
        // that intensity into apparent size. See docs/DiffractionGlare.md.
        if (Sit.physicalPointSources === undefined) Sit.physicalPointSources = false;

        // Keep one saved pair of controls for Look, trail preview and stacking.
        const atmosphereChanged = () => { markSitchDirty(); setRenderOne(true); };
        this.starsAndPlanetsGUI.add(LongExposure.params, "extinctionK", 0, 0.5, 0.01).listen()
            .name(t("nightSky.extinction.label")).tooltip(t("nightSky.extinction.tooltip"))
            .onChange(atmosphereChanged);
        this.starsAndPlanetsGUI.add(LongExposure.params, "reddening").listen()
            .name(t("nightSky.reddening.label")).tooltip(t("nightSky.reddening.tooltip"))
            .asListCheckbox().onChange(atmosphereChanged);

        // Create star brightness slider and store reference
        this.guiStarScale = this.starsAndPlanetsGUI.add(Sit, "starScale", 0, 3, 0.01).name(t("nightSky.starBrightness.label")).listen()
            .tooltip(t("nightSky.starBrightness.tooltip"))
            .onChange(() => {
                setRenderOne(true);
                // Update star field scale
                this.starField.updateScale(Sit.starScale);
                if (Sit.lockStarPlanetBrightness) {
                    Sit.planetScale = Sit.starScale;
                    this.guiPlanetScale.updateDisplay();
                }
            })

        if (Sit.starLimit === undefined)
            Sit.starLimit = 15; // default to 15 if not set


        this.starsAndPlanetsGUI.add(Sit, "starLimit", -2, 15, 0.01).name(t("nightSky.starLimit.label")).listen()
            .tooltip(t("nightSky.starLimit.tooltip"))
            .onChange(() => {
                setRenderOne(true);
                this.starField.updateStarVisibility(Sit.starLimit);
            })


        if (Sit.planetScale === undefined)
            Sit.planetScale = 1; // default to 1 if not set

        if (Sit.lockStarPlanetBrightness === undefined)
            Sit.lockStarPlanetBrightness = true; // default to true (locked) if not set

        // Create planet brightness slider and store reference
        this.guiPlanetScale = this.starsAndPlanetsGUI.add(Sit, "planetScale", 0, 3, 0.01).name(t("nightSky.planetBrightness.label")).listen()
            .tooltip(t("nightSky.planetBrightness.tooltip"))
            .onChange(() => {
                if (Sit.lockStarPlanetBrightness) {
                    Sit.starScale = Sit.planetScale;
                    this.guiStarScale.updateDisplay();
                }
                setRenderOne(true);
            })

        // Add lock checkbox
        this.starsAndPlanetsGUI.add(Sit, "lockStarPlanetBrightness").asListCheckbox().name(t("nightSky.lockStarPlanetBrightness.label")).listen()
            .tooltip(t("nightSky.lockStarPlanetBrightness.tooltip"))

        this.starsAndPlanetsGUI.add(Sit, "physicalPointSources").asListCheckbox().name(t("nightSky.physicalPointSources.label"))
            .tooltip(t("nightSky.physicalPointSources.tooltip"))
            .listen().onChange(() => {
                // The mode is compiled into the shader, so the cloud has to be rebuilt.
                this.starField.createStarCloud(this.starField.scene);
                setRenderOne(true);
            });

        // Effects > Atmospheric Refraction — master switch and both models. Built
        // in one place because either owning node can be absent; see
        // atmosphere/refractionSettings.js.
        setupRefractionGUI();

        brightnessGUI.add(Sit, "satScale", 0, 50, 0.01).name(t("nightSky.satBrightness.label")).listen()
            .tooltip(t("nightSky.satBrightness.tooltip"))

        this.flareScaleController = modelsGUI.add(Sit, "flareScale", 0, 1, 0.001).name(t("nightSky.flareBrightness.label")).listen()
            .tooltip(t("nightSky.flareBrightness.tooltip"))


        modelsGUI.add(Sit, "satCutOff", 0, 0.5, 0.001).name(t("nightSky.satCutOff.label")).listen()
            .tooltip(t("nightSky.satCutOff.tooltip"))
            .onChange(changedPhotometry);


        tracksGUI.add(this.satellites, "arrowRange", 10, 100000, 1).name(t("nightSky.displayRange.label")).listen()
            .tooltip(t("nightSky.displayRange.tooltip"))
            .onChange(() => {
                this.satellites.filterSatellites();
                setRenderOne(true);
            })
        this.addSimpleSerial("arrowRange");
        this.updatePhotometryControls();


        // Sun Direction will get recalculated based on data (in satellites)


        this.celestialSphere = new Group();
        GlobalNightSkyScene.add(this.celestialSphere)
        // Keep stars and planet sprites together so the master switch survives
        // star-cloud rebuilds and never hides the independent constellation/grid lines.
        this.starsAndPlanetsGroup = new Group();
        this.celestialSphere.add(this.starsAndPlanetsGroup);

        // Create a separate celestial sphere for the day sky scene
        this.celestialDaySphere = new Group();
        if (GlobalSunSkyScene) {
            GlobalSunSkyScene.add(this.celestialDaySphere);
        }

        this.satelliteGroup = new Group();
        GlobalScene.add(this.satelliteGroup)
        // Satellites and their diagnostic geometry stay OUT of the terrestrial
        // warp. The dots are already refracted on the CPU into ecefApparent
        // (CSatellite.applyRefractionFromObserver) — warping them again would
        // add ~19' at 500 km on top of the ~30' already applied. Their tracks,
        // ground tracks and flare arrows are analytical constructions rather
        // than light arriving from a surface, and at these ranges the
        // terrestrial correction is well under an arcminute, so excluding the
        // whole subtree costs nothing real and needs no per-child policy.
        excludeFromTerrestrialRefraction(this.satelliteGroup);
        // Flare-analysis arrows and the globe flare bands are the same case.
        excludeFromTerrestrialRefraction(this.sunArrowGroup);
        excludeFromTerrestrialRefraction(this.flareRegionGroup);
        excludeFromTerrestrialRefraction(this.flareBandGroup);

        // a sub-group for the satellite tracks
        this.satelliteTrackGroup = new Group();
        this.satelliteGroup.add(this.satelliteTrackGroup)
        this.satelliteFlareTracksGroup = new Group();
        this.satelliteGroup.add(this.satelliteFlareTracksGroup)
        this.satelliteGroundGroup = new Group();
        this.satelliteGroup.add(this.satelliteGroundGroup)

//        console.log("Loading stars")
        this.starField.addToScene(this.starsAndPlanetsGroup)

//        console.log("Loading planets")
        this.planets.addPlanets(this.starsAndPlanetsGroup, this.celestialDaySphere, {
            date: this.in.startTime.dateNow,
            cameraPos: this.camera.position,
            ecefToLla: (pos) => {
                const ecef = pos;
                // Use ellipsoidal LLA here instead of the older spherical helper.
                // The Moon is close enough that small observer-position errors show
                // up as small but visible topocentric feature-placement errors.
                return ECEFToLLAVD_radii(ecef);
            }
        })


        // if (FileManager.exists("starLink")) {
        //     console.log("parsing starlink")
        //     this.replaceTLE(FileManager.get("starLink"))
        // }

        // the file used is now passed in as a parameter "starlink"
        // this is the id of the file in the FileManager
        // which might be the filename, or an ID.
        if (v.starLink !== undefined) {
            console.log("parsing starlink " + v.starLink)
            if (FileManager.exists(v.starLink)) {
                this.replaceTLE(FileManager.get(v.starLink))
            } else {
                if (v.starLink !== "starLink")
                    console.warn("Starlink file/ID " + v.starLink + " does not exist")
            }
        }

//        console.log("Adding celestial grid")
        this.equatorialSphereGroup = new Group();
        this.celestialSphere.add(this.equatorialSphereGroup);
        this.celestialElements.addCelestialSphereLines(this.equatorialSphereGroup, this.celestialGridSpacing);
        // Two INDEPENDENT per-view flags, matching showLabelsMain/showLabelsLook and the rest of
        // the "…in Main" / "…in Look" pairs. This used to be a master ("Equatorial Grid") plus a
        // look include ("Equatorial Grid in Look View"): the look row could be ticked and do
        // nothing because the master was off, which reads as a control that lies. Legacy saves
        // carrying the old master key are converted in modDeserialize.
        this.showEquatorialGridMain = v.showEquatorialGridMain ?? v.showEquatorialGrid ?? true;

        // OFF in the look view unless requested; keep the existing saved keys.
        this.showEquatorialGridLook = v.showEquatorialGridLook ?? false;

        // The V boxes: the same lines drawn over the video picture (CNodeVideoSkyLines).
        this.showEquatorialGridVideo = v.showEquatorialGridVideo ?? false;
        this.showAzimuthalGridVideo = v.showAzimuthalGridVideo ?? false;
        this.showConstellationsVideo = v.showConstellationsVideo ?? false;
        this.addSimpleSerials(["showEquatorialGridVideo", "showAzimuthalGridVideo", "showConstellationsVideo"]);

        const equatorialGrid = this.linesGUI.addCheckboxPair(this,
            "showEquatorialGridMain", "showEquatorialGridLook", t("viewMenus.equatorialGrid"),
            "showEquatorialGridVideo");
        this.setupVideoLinesCheckbox(equatorialGrid.video, t("nightSky.equatorialGridVideo.label"),
            t("nightSky.equatorialGridVideo.tooltip"));
        equatorialGrid.video.shareAs(viewMenuKey("video", "equatorialGrid"));
        equatorialGrid.main.onChange(() => {
            setRenderOne(true);
            this.updateVis()
        }).name(t("nightSky.equatorialGridMain.label")).tooltip(t("nightSky.equatorialGridMain.tooltip"))
            .shareAs(viewMenuKey("mainView", "equatorialGrid"))
        this.addSimpleSerial("showEquatorialGridMain")


        equatorialGrid.look.onChange(() => {
            setRenderOne(true);
            this.updateVis()

        }).name(t("nightSky.equatorialGridLook.label")).tooltip(t("nightSky.equatorialGridLook.tooltip"))
            .shareAs(viewMenuKey("lookView", "equatorialGrid"))
        this.addSimpleSerial("showEquatorialGridLook")

        // Horizontal coordinates belong to the observer, not to the rotating
        // equatorial sphere. Reorient this shared grid for each rendered view.
        this.azimuthalSphereGroup = new Group();
        GlobalNightSkyScene.add(this.azimuthalSphereGroup);
        this.celestialElements.addAzimuthalSphereLines(this.azimuthalSphereGroup, this.celestialGridSpacing);
        this.showAzimuthalGridMain = v.showAzimuthalGridMain ?? false;
        this.showAzimuthalGridLook = v.showAzimuthalGridLook ?? false;
        const azimuthalGrid = this.linesGUI.addCheckboxPair(this,
            "showAzimuthalGridMain", "showAzimuthalGridLook", t("viewMenus.azimuthalGrid"),
            "showAzimuthalGridVideo");
        this.setupVideoLinesCheckbox(azimuthalGrid.video, t("nightSky.azimuthalGridVideo.label"),
            t("nightSky.azimuthalGridVideo.tooltip"));
        azimuthalGrid.video.shareAs(viewMenuKey("video", "azimuthalGrid"));
        for (const [controller, view] of [[azimuthalGrid.main, "mainView"], [azimuthalGrid.look, "lookView"]]) {
            controller.onChange(() => {
                this.updateVis();
                setRenderOne(true);
            }).tooltip("Show azimuth and elevation lines aligned to this view's local north and level horizon. Grid Spacing controls the angle between lines.")
                .shareAs(viewMenuKey(view, "azimuthalGrid"));
        }
        this.addSimpleSerials(["showAzimuthalGridMain", "showAzimuthalGridLook"]);

        this.addCelestialViewPair(this.linesGUI, "showRidgeline", "Ridgeline", "ridgeline",
            "Trace the visible terrain skyline with a 0.5-pixel line. Keep Look visible to update the video ridgeline.",
            () => { this.updateVideoSkyLines(); setRenderOne(true); }, "showRidgelineVideo");

        this.linesGUI.add(this, "celestialGridSpacing", 5, 45, 5).name("Grid Spacing").listen()
            .tooltip("Angular spacing in degrees for both the equatorial and azimuthal grids.")
            .onChange(() => this.rebuildCelestialGrids());


        this.constellationsGroup = new Group();
        this.celestialSphere.add(this.constellationsGroup);
        const constellationLines = this.addCelestialViewPair(this.linesGUI, "showConstellations",
            t("nightSky.constellationLines.label"),
            "constellationLines", t("nightSky.constellationLines.tooltip"),
            () => { this.updateVis(); setRenderOne(true); }, "showConstellationsVideo");
        this.setupVideoLinesCheckbox(constellationLines.video, t("nightSky.constellationLinesVideo.label"),
            t("nightSky.constellationLinesVideo.tooltip"));
        this.addCelestialViewPair(this.labelsGUI, "showConstellationNames", "Constellation Names",
            "constellationNames", "Show constellation names in this view, independently of Constellation Lines.",
            () => setRenderOne(true), "showConstellationNamesVideo");

        // Asterism style: which dataset draws the constellation lines.
        // Values map to FileManager keys registered in ExtraFiles.js.
        this.constellationStyle = (v.constellationStyle !== undefined) ? v.constellationStyle : "d3celestial";
        const constellationStyleOptions = {};
        constellationStyleOptions[t("nightSky.constellationStyle.optionD3")] = "d3celestial";
        constellationStyleOptions[t("nightSky.constellationStyle.optionAstrometry")] = "astrometry";
        this.linesGUI.add(this, "constellationStyle", constellationStyleOptions).listen().onChange(() => {
            this.rebuildConstellationLines();
        }).name(t("nightSky.constellationStyle.label")).tooltip(t("nightSky.constellationStyle.tooltip"))
        this.addSimpleSerial("constellationStyle")

        this.linesGUI.add(this, "celestialLineWidth", 0.01, 3, 0.01).name("Line Width").listen()
            .tooltip("Width of constellation, equatorial grid and azimuthal grid lines in display pixels.")
            .onChange(() => {
                this.celestialElements.setLineWidth(this.celestialLineWidth);
                setRenderOne(true);
            });

        // Build the lines now, as the pre-deferral code did (even when hidden — the group's
        // visibility handles that). For the default d3celestial style the data is already
        // loaded with the sitch assets and the build lands within a microtask; only a sitch
        // SAVED in the astrometry style takes a real fetch first (that line set is the one
        // deferred file — see ExtraFiles.js).
        this.rebuildConstellationLines();

        // Stars and planets, with the Sun and Moon, per view: M and L on the folder title, and V
        // for the video overlay. showStarsMain/showStarsLook replace the old single showStars
        // (restoreCelestialViewVisibility).
        const starsVisibility = this.addCelestialViewPair(this.starsAndPlanetsGUI, "showStars",
            t("nightSky.renderStars.label"), "starsAndPlanets", t("nightSky.renderStars.tooltip"),
            () => { this.updateVis(); setRenderOne(true); }, "showStarsVideo");
        starsVisibility.video?.tooltip(t("nightSky.renderStarsVideo.tooltip"));
        starsVisibility.main.asFolderToggle({paired: true});

        const deepSkyGUI = this.celestialGUI.addFolder("Deep-Sky Objects").close();
        const deepSkyVisibility = this.addCelestialViewPair(deepSkyGUI, "showDeepSkyObjects", "Deep-Sky Objects",
            "deepSkyObjects", "Mark galaxies, star clusters and nebulae at their catalog positions, independently of star tracking.",
            () => setRenderOne(true), "showDeepSkyObjectsVideo");
        deepSkyVisibility.main.asFolderToggle({paired: true});
        for (const [category, label] of [["Galaxies", "Galaxies"], ["Clusters", "Star Clusters"], ["Nebulae", "Nebulae"]]) {
            deepSkyGUI.add(this, `deepSky${category}`).listen().name(label).onChange(() => setRenderOne(true));
        }
        deepSkyGUI.add(this, "deepSkyMagnitude", 0, 10.5, 0.1).listen().name("Magnitude Limit")
            .tooltip("Catalog magnitude limit for deep-sky markers. These mark positions, not a detection in the photograph.")
            .onChange(() => setRenderOne(true));
        this.labelsGUI.add(this, "groupPleiades").listen().name("Group Pleiades")
            .tooltip("Use one Pleiades label and circle when the cluster is smaller than 180 display pixels. Zoom in to see individual star names.")
            .onChange(() => setRenderOne(true));

        // Constellation names are drawn by CNodeDisplaySkyOverlay at a fixed pixel size.
        // Their data file is fetched with the line sets by rebuildConstellationLines.

        // For the stars to show up in the lookView
        // we need to enable the layer for everything in the celestial sphere.
        this.celestialSphere.layers.enable(LAYER.LOOK);  // probably not needed
        propagateLayerMaskObject(this.celestialSphere)


        // Not longer used?
        // this.useDayNight = (v.useDayNight !== undefined) ? v.useDayNight : true;
        // guiShowHide.add(this,"useDayNight" ).listen().onChange(()=>{
        //     setRenderOne(true);
        // }).name("Day/Night Sky")


        // same for the flare region
        this.showFlareRegionLook = false;
        satGUI.add(this, "showFlareRegionLook").listen().onChange(() => {
            this.applyFlareRegionLookMask();
            setRenderOne(true);
        }).name(t("nightSky.flareRegionLook.label")).tooltip(t("nightSky.flareRegionLook.tooltip"))
            .asViewCheckbox("lookView", t("nightSky.flareRegion.label"));
        this.addSimpleSerial("showFlareRegionLook");

        if (Sit.isCustom) {
            satGUI.add(this, "lookTowardsFlareRegion").name("Look towards flare region")
                .tooltip("Point the look camera at the calculated reflection region for a 550 km Earth-facing surface. This is a one-time aim, not a tracking mode. The region is valid only when the observer is inside the Flare Band.")
                .onChange(closeSatelliteMenu);
        }

        // Data and filtering first, then the two geographic/lighting guides and sky aim.
        const primaryControls = ["updateActive", "updateStarlink", "updateLEOSats", "updateCustomSats",
            "nameFilter", "filterTLEs", "showSunArrows", "showFlareBand",
            "lookTowardsFlareRegion", "showFlareRegionMain", "showSatellites"];
        for (const property of primaryControls.reverse()) {
            satGUI.controllers.find(controller => controller.property === property)?.moveToFirst();
        }
        // Keep the category switches beside the filter entry rather than below the guides.
        const filterRow = satGUI.controllers.find(controller => controller.property === "filterTLEs");
        filterRow.domElement.after(selectionGUI.domElement);
        for (const folder of [satelliteLabelsGUI, brightnessGUI, tracksGUI, orbitDataGUI]) folder.moveToEnd();
        for (const property of ["satScale", "realisticSatellites", "satelliteMagnitudeLimitEnabled", "satelliteMagnitudeLimit"].reverse()) {
            brightnessGUI.controllers.find(controller => controller.property === property)?.moveToFirst();
        }
        modelsGUI.controllers.find(controller => controller.property === "brightnessModel")?.moveToFirst();
        satGUI.getFolder("Help")?.moveToEnd();

        // Show > Celestial > Labels > Label List. Empty (the default) is a no-op and everything
        // is labelled as before. Otherwise ONLY labels whose name matches one of the
        // comma-separated entries are drawn - stars, planets, the Sun and Moon, and
        // satellites alike. The GUI row is added in addNightSky(), after the per-view
        // "Star Names" rows it filters, so it sits with them at the foot of the folder.
        this.labelList = "";
        this.addSimpleSerial("labelList")

        // Show > Celestial > Labels > Label Opacity. 1 (the default, and the value for a save
        // that has none) draws the constellation, star, planet and satellite names as before;
        // 0 hides them. CNodeDisplaySkyOverlay reads it on each draw, so one value serves
        // every view. The GUI rows are added in addNightSky(), below Name Filter.
        this.celestialLabelOpacity = 1;
        this.addSimpleSerial("celestialLabelOpacity")

        this.updateVis()


        this.recalculate()

        this.rot = 0


        const labelMainViewPVS = new CNodeViewUI({id: "labelMainViewPVS", overlayView: ViewMan.list.mainView.data});
        // labelMainViewPVS.addText("videoLabelp1", "L = Lat/Lon from cursor",    10, 2, 1.5, "#f0f00080")
        // labelMainViewPVS.addText("videoLabelp2", ";&' or [&] ' advance start time", 12, 4, 1.5, "#f0f00080")
        // labelMainViewPVS.addText("videoLabelp3", "Drag and drop .txt or .tle files", 12, 6, 1.5, "#f0f00080")
        // labelMainViewPVS.setVisible(true)

        //
        // labelMainViewPVS.addText("videoLabelp1", "",    10, 2, 1.5, "#f0f00080").update(function() {
        //     this.text = "sitchEstablished = "+Globals.sitchEstablished;
        // })


        par.validPct = null;
        const nightSky = this;
        labelMainViewPVS.addText("videoLabelInRange", "xx", 100, 2, -11, "#f0f00080", "right").update(function () {

            this.text = "";
            if (!nightSky.satellites.showSatellites) return;

            if (nightSky.satellites.usingSimulatedSatellites) {
                this.text = t("nightSky.simulatedCount", {count: nightSky.satellites.renderTLEData.satData.length.toLocaleString()});
                this.color = SIMULATED_SATELLITE_COLOR;
                return;
            }
            const TLEData = nightSky.satellites.TLEData;
            if (!TLEData?.satData?.length) return;
            if (TLEData !== undefined && TLEData.satData !== undefined && TLEData.satData.length > 0) {
                this.text = "TLEs: " + formatTLEDate(TLEData.startDate) + " - " + formatTLEDate(TLEData.endDate) + "   ";
            }

            if (nightSky.satellites.showSatellites && par.validPct !== null) {
                // Do not round a partially valid catalog up to 100%.
                const percent = par.validPct < 100 ? Math.min(par.validPct, 99.99) : par.validPct;
                this.text += "In Range:" + percent.toFixed(2) + "%";
            } else {
                this.color = "#f0f00080";
                return;
            }

            // if validPct < 95%, make text red, if 99-100 yellow, if 100% green
            if (par.validPct < 95) {
                this.color = "#ff8080";
            } else if (par.validPct < 100) {
                this.color = "#ffff00";
            } else {
                this.color = "#00ff00";
            }

        });

        EventManager.addEventListener("tleLoaded", () => {
            if (!this.ephemerisView) {
                this.ephemerisView = new CNodeViewEphemeris({
                    id: "ephemerisView",
                    nightSkyNode: this,
                    visible: false,
                    draggable: true, resizable: true, freeAspect: true,
                    left: 0.05, top: 0.10, width: 0.60, height: 0.80,
                });
                
                this.addExtraViewToggle(this.ephemerisView, t("nightSky.satelliteEphemeris.label"),
                    t("nightSky.satelliteEphemeris.tooltip"));
            }
            
            if (!this.skyPlotView) {
                this.skyPlotView = new CNodeSkyPlotView({
                    id: "skyPlotView",
                    nightSkyNode: this,
                    visible: false,
                    draggable: true, resizable: true, freeAspect: true,
                    left: 0.60, top: 0.10, width: 0.35, height: 0.35,
                });
                
                this.addExtraViewToggle(this.skyPlotView, t("nightSky.skyPlot.label"), t("nightSky.skyPlot.tooltip"));
            }
        });

        // Star Chart: printable whole-sky chart, with its own folder under
        // Extra Celestial Views. Created here (not on tleLoaded)
        // because stars and constellations don't need TLE data; the satellite
        // track option just draws nothing until a satellite is tracked.
        this.starChartView = new CNodeStarChartView({
            id: "starChartView",
            nightSkyNode: this,
            visible: false,
            // The chart is shown/hidden by its own Star Chart folder; a second
            // toggle in Show > Views would fight it.
            excludeFromViewsMenu: true,
            draggable: true, resizable: true, freeAspect: true,
            left: 0.53, top: 0.06, width: -1, height: 0.85,
        });

        if (defaultTLESources && !isServerless && !envFlag(Globals.env?.SITREC_USE_CUSTOM_TLE)) {
            this.defaultAutoloadSatellites = v.autoloadSatellites ?? satelliteAutoloadDefault(Sit);
            this.satellites.createCatalogLoader(this.defaultAutoloadSatellites);
            this.addSimpleSerial("autoloadSatellites");
            this.autoloadController = satGUI.add(this, "autoloadSatellites").name(t("satelliteEditor.autoload"))
                .tooltip(t("satelliteEditor.autoloadTip")).asListCheckbox().listen()
                .onChange(() => { markSitchDirty(); setRenderOne(true); });
            this.catalogTimer = setInterval(() => {
                const active = document.activeElement;
                const timeFocused = guiMenus.time.domElement.contains(active)
                    || !!active?.closest(".sitrec-time-editor")
                    || guiMenus.time.foldersRecursive().some(menu => menu.domElement.contains(active));
                this.satellites.catalogLoader.observe(GlobalDateTimeNode.dateNow, {
                    timeFocused, visible: this.satellites.showSatellites,
                    busy: Globals.parsing || Globals.deserializing || Globals.disposing,
                });
            }, 250);
        }
        this.buildSatelliteEditor(satGUI);

//        console.log("Done with CNodeDisplayNightSky constructor")
    }

    get autoloadSatellites() { return this.satellites.catalogLoader?.automatic ?? false; }
    set autoloadSatellites(value) { this.satellites.catalogLoader?.setAutomatic(value); }

    buildSatelliteEditor(menu) {
        menu.domElement.classList.add("sitrec-modern");
        // Keep controller ownership and paths intact for saved scenes and AI tools.
        // Only their DOM presentation moves into the advanced section.
        const details = this.satelliteAdvanced = document.createElement("details");
        details.className = "satellite-advanced";
        const summary = document.createElement("summary");
        summary.textContent = t("satelliteEditor.advanced");
        details.append(summary, ...Array.from(menu.$children.children));
        menu.$children.append(details);
        const host = this.satelliteEditorHost = document.createElement("div");
        menu.$children.prepend(host);
        this.satelliteEditor = this.createSatelliteEditor(host, true);
        const source = property => menu.controllersRecursive().find(controller => controller.property === property);
        // Keep the original controllers and their paths; move only their presentation.
        const globalToggle = source("showSatellites");
        if (globalToggle) menu.$children.prepend(globalToggle.domElement);
        if (this.autoloadController) host.before(this.autoloadController.domElement);
        const primary = document.createElement("div");
        host.append(primary);
        for (const property of ["showSunArrows", "showFlareBand", "showFlareRegionMain", "showFlareRegionLook", "lookTowardsFlareRegion"]) {
            const controller = source(property);
            const element = controller?._checkboxPair?.domElement ?? controller?.domElement;
            if (element && !primary.contains(element)) primary.append(element);
        }
        const search = document.createElement("div");
        search.className = "satellite-editor sitrec-modern";
        search.dataset.widgetPath = t("satelliteEditor.title") + "/" + t("satelliteEditor.advanced");
        summary.after(search);
        this.satelliteEditor.moveSearchTo(search);
        source("nameFilter")?.hide();
    }

    createSatelliteEditor(container, inMenu = false) {
        const editor = new SatelliteEditor(container, {
            satellites: this.satellites,
            dateTime: GlobalDateTimeNode,
            source: property => guiMenus.satellites.controllersRecursive().find(controller => controller.property === property),
            changed: () => { markSitchDirty(); setRenderOne(true); this.satellites._editorCount = null; },
            advanced: folderName => {
                guiMenus.satellites.open();
                this.satelliteAdvanced.open = true;
                if (folderName) guiMenus.satellites.getFolder(folderName)?.open();
                if (!inMenu) this.satelliteAdvanced.scrollIntoView({block: "nearest"});
                this.satelliteAdvanced.querySelector("summary").focus();
            },
        });
        editor.el("advanced").hidden = inMenu;
        return editor;
    }

    addExtraViewToggle(view, label, tooltip) {
        return this.extraViewsGUI.add(view, "visible").asListCheckbox().name(label).listen()
            .tooltip(tooltip).onChange(value => {
                view.visible = undefined; // the controller has already assigned the flag
                view.setVisible(value);
                if (value) view.recalculate();
                setRenderOne(true);
            });
    }

    // The Label List parsed into a set of uppercase prefixes, or null when the box is
    // empty (= label everything). Parsed lazily and cached against the source string:
    // deserializing a saved sitch assigns labelList directly, without going through the
    // GUI onChange, so there is no single place to invalidate from.
    //
    // The typed text is NOT rewritten on the way in. Turning "STARLINK-1" into a bare
    // "SL-1" to meet the abbreviated satellite labels would also match the unrelated
    // "SL-16 R/B" Zenit rocket bodies that appear in mixed catalogues (there is one in
    // data/ariel). The STARLINK/SL equivalence belongs on the satellite side instead -
    // see satelliteLabelNames() in CNodeDisplaySkyOverlay.
    get labelListPrefixes() {
        if (this._labelListSource !== this.labelList) {
            this._labelListSource = this.labelList;
            const prefixes = [];
            for (const entry of (this.labelList ?? "").split(",")) {
                const prefix = entry.trim().toUpperCase();
                if (prefix !== "") prefixes.push(prefix);
            }
            this._labelListPrefixes = prefixes.length > 0 ? prefixes : null;
        }
        return this._labelListPrefixes;
    }

    // Case-insensitive prefix match, the same rule the satellite "List" filter uses, so
    // "sl-30" catches every SL-30xx and "polaris" catches Polaris. Callers that run this
    // in a hot loop should test labelListPrefixes first and skip the call when it is null.
    labelPasses(name) {
        const prefixes = this.labelListPrefixes;
        if (prefixes === null) return true;
        const upper = name.toUpperCase();
        return prefixes.some(prefix => upper.startsWith(prefix));
    }

    // Some things answer to more than one name - a satellite to its catalog name and to
    // the abbreviated form its label is drawn with. Any one of them matching is a match.
    labelPassesAny(names) {
        if (this.labelListPrefixes === null) return true;
        return names.some(name => this.labelPasses(name));
    }

    // Label Opacity: the slider in Show > Celestial > Labels, and the same slider in
    // Satellites > Labels, because it also sets the opacity of the satellite names. The second
    // row is a mirror (MenuMirror.js): it is bound to the same value and runs the onChange of
    // the first, so there is one piece of state. It is not marked fadeWhenFolderOff: it still
    // acts on the star names when the satellite labels are off.
    addLabelOpacityControls() {
        const opacity = this.labelsGUI.add(this, "celestialLabelOpacity", 0, 1, 0.01)
            .listen()
            .onChange(() => setRenderOne(true))
            .name(t("nightSky.celestialLabelOpacity.label"))
            .tooltip(t("nightSky.celestialLabelOpacity.tooltip"));
        opacity.mirrorTo(this.satelliteLabelsGUI);
        return opacity;
    }

    // videoProperty adds a V box to the row; setupVideoLinesCheckbox gives it its behavior.
    addCelestialViewPair(gui, key, label, slot, tooltip, onChange, videoProperty) {
        const pair = gui.addCheckboxPair(this, `${key}Main`, `${key}Look`, label, videoProperty);
        if (pair.video) {
            pair.video.tooltip(tooltip).onChange(onChange);
            if (slot) pair.video.shareAs(viewMenuKey("video", slot));
            if (!Sit.isCustom) pair.video.hide();
        }
        for (const [controller, view] of [[pair.main, "mainView"], [pair.look, "lookView"]]) {
            controller.tooltip(tooltip).onChange(onChange);
            if (slot) controller.shareAs(viewMenuKey(view, slot));
        }
        this.addSimpleSerials([`${key}Main`, `${key}Look`]);
        return pair;
    }

    // Old single switches showed lines, names and compass in both views. Old
    // vector switches showed in Main, with one additional flag enabling Look.
    // Explicit per-view values always win; partial restores retain other choices.
    restoreCelestialViewVisibility(v, initial = false) {
        const pair = (key, legacyMain, legacyLook, fallbackMain, fallbackLook = fallbackMain) => {
            this[`${key}Main`] = v[`${key}Main`] ?? legacyMain ?? this[`${key}Main`] ?? fallbackMain;
            this[`${key}Look`] = v[`${key}Look`] ?? legacyLook ?? this[`${key}Look`] ?? fallbackLook;
        };
        // Stars and Planets: old saves have one switch, showStars, for both views. A new
        // sitch takes the main view's value from Stars in New Sitch Main (StartupDefaults.js).
        pair("showStars", v.showStars, v.showStars, newSitchStarsMain(), true);
        pair("showConstellations", v.showConstellations, v.showConstellations, true);
        const legacyNames = v.showConstellationNames ?? v.showConstellations;
        pair("showConstellationNames", legacyNames, legacyNames, this.showConstellationsMain, this.showConstellationsLook);
        pair("showHorizonCompassRibbon", v.showHorizonCompassRibbon, v.showHorizonCompassRibbon, false);
        pair("showRidgeline", undefined, undefined, false);
        pair("showCelestialVectors", undefined, undefined, true);
        for (const name of this.planets?.planets ?? []) {
            const key = `show${name}Arrow`;
            const legacy = v[key] ?? (initial ? Sit[key] : undefined);
            const legacyLook = legacy === undefined ? undefined : legacy && (v.celestialArrowsInLookView ?? false);
            pair(key, legacy, legacyLook, false);
        }
    }

    // See updateArrow
    addCelestialArrow(name) {
        const flagName = "show" + name + "Arrow";
        const groupName = name + "ArrowGroup";
        const obName = name + "ArrowOb";

        const visible = this.celestialVectorMask(name) !== 0;
        this[groupName] = new CNode3DGroup({id: groupName});
        this[groupName].show(visible);
        // Celestial arrows point at directions that are ALREADY refracted by the
        // Saemundsson path (see the arrow-direction update below), so the
        // terrestrial warp must not touch them a second time.
        excludeFromTerrestrialRefraction(this[groupName].group ?? this[groupName]);

        this[obName] = new CNodeLabeledArrow({
            id: obName,
            visible,
            start: "lookCamera",
            // Placeholder only -- update() below points the arrow every frame via
            // updateDirection(). directionFromCode keeps it hidden until then, so
            // enabling the arrow can't briefly show it along ECEF +Z.
            direction: V3(0, 0, 1),
            directionFromCode: true,
            length: -200,
            color: this.planets.planetColors[this.planets.planets.indexOf(name)],
            groupNode: groupName,
            label: name,
            labelPosition: "1",
            offsetY: 20,
            // checkDisplayOutputs: true,
        })


        this.addCelestialViewPair(this.vectorsGUI, flagName, t("nightSky.celestialVector.label", {name}),
            null, t("nightSky.celestialVector.tooltip", {name}),
            () => { this.updateCelestialVectorVisibility(); setRenderOne(true); });
    }

    // Update all celestial arrows to use a new start object
    updateCelestialArrowsTo(startObject) {

        this.planets.planets.forEach(name => {
            const obName = name + "ArrowOb";
            if (this[obName]) {
                // Remove the old input connection and add the new one
                this[obName].removeInput("start");
                this[obName].addInput("start", startObject);
            }
        });

        // it takes two frames for this to have an effect
        setRenderOne(2);
    }

    /**
     * (Re)build the constellation lines for the current asterism style, and fetch the name
     * data the sky overlay labels them with. Called at setup and on every style switch. The default
     * d3celestial data is loaded with the sitch assets, so the ensure resolves in a
     * microtask and the build is effectively synchronous; the astrometry line set is the
     * one deferred night-sky file (see ExtraFiles.js) and takes a fetch on first use.
     */
    rebuildConstellationLines() {
        const dataKey = this.constellationStyle === "astrometry"
            ? "constellationsLinesAstrometry" : "constellationsLines";
        // The LAST selection owns the group, not the last promise to resolve: switching
        // to Astrometry (a real fetch — it is the one deferred file) and back to D3
        // before that fetch lands would otherwise let the slower resolve clear and
        // redraw Astrometry over the style the dropdown now shows.
        this._constellationRequest = dataKey;
        ensureNightSkyFiles(dataKey, "constellations").then(() => {
            if (this._constellationRequest !== dataKey) return;
            this.celestialElements.clearConstellationLines(this.constellationsGroup);
            this.celestialElements.addConstellationLines(this.constellationsGroup, dataKey);
            // Late adds start with default layer masks; re-propagate so the new lines
            // show in the look view exactly as setup-time adds did.
            propagateLayerMaskObject(this.celestialSphere);
            this.updateVis();
            setRenderOne(true);
        }).catch((e) => {
            console.warn("Constellation data failed to load: " + e);
        });
    }

    updateVis() {

        const constellationMask = LAYER.perViewLayerMask(this.showConstellationsMain, this.showConstellationsLook);
        this.constellationsGroup.visible = constellationMask !== 0;
        this.constellationsGroup.layers.mask = constellationMask;
        propagateLayerMaskObject(this.constellationsGroup);
        this.updateStarPlanetVisibility();

        // The grid's two view flags are independent, so the mask is built from both rather than
        // one gating the other. See perViewLayerMask for why this is not MASK_MAINRENDER.
        const equatorialMask = LAYER.perViewLayerMask(this.showEquatorialGridMain, this.showEquatorialGridLook);
        this.equatorialSphereGroup.visible = equatorialMask !== 0;
        this.equatorialSphereGroup.layers.mask = equatorialMask;
        const azimuthalMask = LAYER.perViewLayerMask(this.showAzimuthalGridMain, this.showAzimuthalGridLook);
        this.azimuthalSphereGroup.visible = azimuthalMask !== 0;
        this.azimuthalSphereGroup.layers.mask = azimuthalMask;

        this.sunArrowGroup.visible = this.showSunArrows;
        this.updateCelestialVectorVisibility();
        this.applyFlareRegionLookMask();
        this.flareBandGroup.visible = this.showFlareBand;
        this.satelliteGroup.visible = this.satellites.showSatellites;
        this.satelliteTrackGroup.visible = this.satellites.showSatelliteTracks;
        this.satelliteFlareTracksGroup.visible = this.satellites.showFlareTracks;
        this.satelliteGroundGroup.visible = this.satellites.showSatelliteGround;

        propagateLayerMaskObject(this.equatorialSphereGroup)
        propagateLayerMaskObject(this.azimuthalSphereGroup);

        this.updateVideoSkyLines();
    }

    setupVideoLinesCheckbox(controller, label, tooltip) {
        controller.name(label).tooltip(tooltip).onChange(() => {
            this.updateVideoSkyLines();
            setRenderOne(true);
        });
        // Only a custom sitch has the video view that these lines are drawn over. In another
        // sitch the box would do nothing, so the row keeps its M and L boxes only.
        if (!Sit.isCustom) controller.hide();
    }

    // The lines over the video are drawn by an overlay of the video view. It is made the
    // first time a V box is on and the video view is there, and hidden while all are off.
    updateVideoSkyLines() {
        const wanted = !!(this.showEquatorialGridVideo || this.showAzimuthalGridVideo || this.showConstellationsVideo || this.showRidgelineVideo);
        if (wanted && !this.videoSkyLines && NodeMan.exists("video")) {
            this.videoSkyLines = new CNodeVideoSkyLines({id: "videoSkyLines", overlayView: "video", nightSky: this});
        }
        if (this.videoSkyLines) this.videoSkyLines.visible = wanted;
    }

    rebuildCelestialGrids() {
        this.celestialElements.rebuildGridLines(this.equatorialSphereGroup, this.azimuthalSphereGroup,
            this.celestialGridSpacing);
        this.updateVis();
        setRenderOne(true);
    }

    syncAzimuthalGridToObserver(observer) {
        if (!this.azimuthalSphereGroup.visible) return;
        this.celestialElements.orientAzimuthalGrid(this.azimuthalSphereGroup, observer,
            Globals.equatorRadius, Globals.polarRadius);
    }

    updateStarPlanetVisibility() {
        const mask = LAYER.perViewLayerMask(this.showStarsMain, this.showStarsLook);
        // The Sun and Moon have a separate daytime render pass.
        for (const group of [this.starsAndPlanetsGroup, this.celestialDaySphere]) {
            group.visible = mask !== 0;
            group.layers.mask = mask;
            propagateLayerMaskObject(group);
        }
    }

    // Whether a camera sees the stars and planets: the view's checkbox, through the layer mask.
    starsVisibleTo(camera) {
        return this.starsAndPlanetsGroup.visible && camera.layers.test(this.starsAndPlanetsGroup.layers);
    }

    // Stars in New Sitch Main (Performance Tweaks) sets the main view's Stars and Planets.
    setStarsMain(show) {
        if (this.showStarsMain === show) return;
        this.showStarsMain = show;
        this.updateVis();
        setRenderOne(true);
    }

    celestialVectorMask(name) {
        return LAYER.perViewLayerMask(
            this.showCelestialVectorsMain && this[`show${name}ArrowMain`],
            this.showCelestialVectorsLook && this[`show${name}ArrowLook`]);
    }

    updateCelestialVectorVisibility() {
        for (const name of this.planets.planets) {
            const mask = this.celestialVectorMask(name);
            const group = this[`${name}ArrowGroup`], arrow = this[`${name}ArrowOb`];
            group?.show(mask !== 0);
            arrow?.show(mask !== 0);
            // The label and later arrow rebuilds use the node's layerMask as
            // well as the Three.js object's mask. Keep both in the same view.
            if (arrow) arrow.layerMask = mask;
            if (group) {
                group.group.layers.mask = mask;
                group.propagateLayerMask();
            }
        }
    }

    // Set the flare region's independent Main/Look mask and copy it to the children
    // (layer masks are not inherited). The menu, modDeserialize and updateFlareRegion all call
    // this, as a loaded flag never fires onChange, and updateFlareRegion creates its arrows and
    // sphere lazily with MASK_HELPERS.
    applyFlareRegionLookMask() {
        if (!this.flareRegionGroup) return;
        const mask = LAYER.perViewLayerMask(this.showFlareRegionMain, this.showFlareRegionLook);
        this.flareRegionGroup.visible = mask !== 0;
        this.flareRegionGroup.layers.mask = mask;
        propagateLayerMaskObject(this.flareRegionGroup);
    }

    // Keep the old scripting property as the Main-view alias.
    get showFlareRegion() { return this.showFlareRegionMain; }
    set showFlareRegion(value) { this.showFlareRegionMain = value; }

    // Properties that live on this.satellites but are serialized via addSimpleSerial on this node.
    // modSerialize/modDeserialize bridge the gap so values round-trip correctly.
    getSatelliteSerials() {
        return ["simulateUnavailable", "flareAngle", "flareModel", "penumbraDepth", "arrowRange", "brightnessModel", "illuminationModel", "starlinkProfile", "nameFilter"];
    }

    updatePhotometryControls() {
        const photometric = this.satellites.brightnessModel === "Photometric estimate";
        this.realisticController?.enable(photometric);
        this.starlinkProfileController?.[photometric ? "show" : "hide"]();
        this.magnitudeLimitEnabledController?.[photometric ? "show" : "hide"]();
        this.magnitudeLimitController?.[photometric ? "show" : "hide"]();
        this.magnitudeLimitController?.enable(this.satelliteMagnitudeLimitEnabled);
        this.flareScaleController?.[photometric ? "hide" : "show"]();
        this.penumbraController?.[this.satellites.illuminationModel === "Legacy fade" ? "show" : "hide"]();
    }

    modSerialize() {
        var result = super.modSerialize();
        if (this.satellites.TLEData && !this.satellites.TLEData.simulated) {
            result.satelliteCatalogRequest = this.satellites.catalogLoader?.loadedState?.request;
        }
        var satSerials = this.getSatelliteSerials();
        for (var i = 0; i < satSerials.length; i++) {
            result[satSerials[i]] = this.satellites[satSerials[i]];
        }
        return result;
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        // Keep the original marker appearance in scenes saved before this option.
        this.realisticSatellites = v.realisticSatellites ?? false;
        this.fullBrightnessUpdate = true;
        this.celestialLabelDensity = celestialLabelDensity(this.celestialLabelDensity);
        this.autoloadSatellites = v.autoloadSatellites ?? this.defaultAutoloadSatellites ?? false;
        if (this.satellites.TLEData && !this.satellites.TLEData.simulated) {
            this.satellites.catalogLoader?.restoreLoadedRequest(v.satelliteCatalogRequest);
        }
        // Older saves used a master switch plus an optional Look overlay.
        // A master-off save must stay hidden in both views.
        if (v.showFlareRegionMain === undefined && v.showFlareRegion !== undefined) {
            this.showFlareRegionMain = v.showFlareRegion;
            if (!v.showFlareRegion) this.showFlareRegionLook = false;
        }
        this.restoreCelestialViewVisibility(v);
        this.celestialElements.setLineWidth(this.celestialLineWidth);
        if (v.celestialGridSpacing !== undefined) this.rebuildCelestialGrids();

        // Legacy saves carry the old MASTER flag "showEquatorialGrid" (on = visible, with
        // showEquatorialGridLook deciding whether the look view got it too). The pair is two
        // independent per-view flags now, so a save with the master off meant "nowhere",
        // whatever the look flag said — reproduce that rather than switching the grid on.
        if (v.showEquatorialGridMain === undefined && v.showEquatorialGrid !== undefined) {
            this.showEquatorialGridMain = v.showEquatorialGrid;
            if (!v.showEquatorialGrid) this.showEquatorialGridLook = false;
            this.updateVis();
        }

        // Copy satellite properties from the deserialized values to the satellites object
        var satSerials = this.getSatelliteSerials();
        for (var i = 0; i < satSerials.length; i++) {
            if (v[satSerials[i]] !== undefined) {
                this.satellites[satSerials[i]] = v[satSerials[i]];
            }
        }
        this.updatePhotometryControls();
        if (v.celestialArrowsOnTraverse !== undefined) {
            const start = this.celestialArrowsOnTraverse && NodeMan.exists("traverseObject")
                ? "traverseObject" : "lookCamera";
            this.updateCelestialArrowsTo(start);
        }

        if (Globals.exportTagNumber <= 2025003) {
            console.log("Old save with Dispay Range, updating from " + this.arrowRange + " to 100000");
            this.arrowRange = 100000;
        }


        // a guid value's .listen() only updates the gui, so we need to do it manually
        // perhaps better to flag the gui system to update it?
        this.satellites.filterSatellites();
        this.updateVis();
        this.applyFlareRegionLookMask();


    }

    getObserverFromCameraPos(cameraPos) {
        // Build the astronomical observer from the actual render camera position.
        // The Sun and Moon are drawn on shared global sky scenes, so any view that
        // wants correct topocentric placement must derive its own observer before
        // rendering those shared meshes.
        const cameraLLA = ECEFToLLAVD_radii(cameraPos);
        return new Astronomy.Observer(cameraLLA.x, cameraLLA.y, cameraLLA.z);
    }

    _updateRefractionUniforms(observer, ecefToEQJ, cameraPos) {
        // Use geodetic zenith (perpendicular to the local WGS84 horizon),
        // not the geocentric direction from Earth centre — refraction is
        // symmetric about the local vertical, and the CPU bend in
        // CPlanets._refractionOpts also uses geodetic, so both must agree
        // or the rendered Sun/Moon disk drifts away from the cached
        // apparent center used by the picker (~11.5 arcmin at 45° lat).
        const latRad = radians(observer.latitude);
        const lonRad = radians(observer.longitude);
        zenithECEFFromLatLon(latRad, lonRad, refractionUniforms.uZenithECEF.value);
        zenithEQJFromLatLon(latRad, lonRad, ecefToEQJ, refractionUniforms.uZenithECI.value);
        const enabled = Sit.refractionEnabled !== undefined
            ? !!Sit.refractionEnabled
            : REFRACTION_DEFAULTS.enabled;
        refractionUniforms.uRefractionEnabled.value = enabled ? 1.0 : 0.0;
        refractionUniforms.uRefractionPress.value = Sit.refractionPressure ?? REFRACTION_DEFAULTS.pressureHPa;
        refractionUniforms.uRefractionTemp.value = Sit.refractionTemp ?? REFRACTION_DEFAULTS.tempC;

        // Saemundsson assumes the observer is at the bottom of the atmosphere.
        // Feed it the observer's height so it can scale down to the air the
        // sightline actually crosses — otherwise a camera in orbit gets full
        // sea-level bending, and the formula's −5° floor lands inside the field
        // of view (from 493 km the horizon is 21.8° down), tearing the sky into
        // a refracted band above an unrefracted one.
        //
        // The Earth radius is taken as |cameraPos| − height rather than an
        // equatorial constant: that is exactly the ellipsoid radius under this
        // observer, and it tracks Sit.useEllipsoid for free.
        const height = observer.height;
        refractionUniforms.uObserverHeight.value = height;
        if (cameraPos) {
            refractionUniforms.uEarthRadius.value = cameraPos.length() - height;
        }
    }

    syncPlanetSpritesToObserver(cameraPos, date = this.in.startTime.dateNow, options = {}) {
        const observer = this.getObserverFromCameraPos(cameraPos);
        const storeState = options.storeState ?? true;

        // Refraction uniforms (used by the star/line/Sun/Moon vertex shaders
        // shared across the celestial scene) must reflect the camera that
        // is about to render. renderSky() calls us per-view, so updating here
        // gives each view its own zenith uniform — without this the look
        // camera's zenith would leak into main/VR views and bend objects in
        // the wrong direction near the horizon.
        if (!this._ecefToEQJ) this._ecefToEQJ = new Matrix4();
        getECEFToEQJMatrix(date, this._ecefToEQJ);
        this._updateRefractionUniforms(observer, this._ecefToEQJ, cameraPos);

        // Annual aberration for the star-field shader. Observer-independent
        // (it's the Earth's orbital velocity), but it belongs here because
        // this runs once per view per frame with the date already in hand.
        updateAberrationUniforms(date);

        // Per-view re-syncs (storeState:false) only need to update Sun and Moon —
        // they are the only bodies where topocentric parallax is visually
        // significant. The other planets keep the canonical positions written by
        // the per-frame storeState:true pass, saving ~6 ephemeris evaluations
        // per view per frame.
        for (const [name, planet] of Object.entries(this.planets.planetSprites)) {
            if (!storeState && name !== "Sun" && name !== "Moon") continue;
            this.planets.updatePlanetSprite(
                name,
                planet.sprite,
                date,
                observer,
                planet.daySkySprite,
                {storeState}
            );
        }

        return observer;
    }

    update(frame) {
        const main = NodeMan.get("mainView", false), look = NodeMan.get("lookView", false);
        if (main && look) {
            // Keep orbit epochs readable when Main is the small overview inset.
            NodeMan.get("labelMainViewPVS", false)?.setOverlayView(look.width > 0.9 && main.height < 0.5 ? look : main);
        }

        if (this.useDayNight) {
            const sun = Globals.sunTotal / Math.PI;
            this.sunLevel = sun;
            if (!this._skyBlue) this._skyBlue = new Vector3();
            this._skyBlue.set(0.53, 0.81, 0.92).multiplyScalar(sun);
            this.skyColor = new Color(this._skyBlue.x, this._skyBlue.y, this._skyBlue.z)
        }


        // Reset both celestial spheres to identity
        this.celestialSphere.quaternion.identity()
        this.celestialSphere.updateMatrix()

        if (this.celestialDaySphere) {
            this.celestialDaySphere.quaternion.identity()
            this.celestialDaySphere.updateMatrix()
        }

        // The celestial sphere's contents are in EQJ (J2000/ICRS equatorial):
        //   X = J2000 vernal equinox, Y = RA=6h, Z = north celestial pole.
        // Landing that on the rotating Earth takes precession+nutation into the
        // equator of date and THEN the sidereal spin — not the spin alone. A
        // bare Rz(-GMST) leaves the whole sky rotated against the terrain by the
        // precession accumulated since J2000 (22 arcmin by 2026, ~50"/yr).
        // See CelestialMath.getEQJToECEFMatrix.

        const nowDate = this.in.startTime.dateNow;

        if (!this._eqjToECEF) this._eqjToECEF = new Matrix4();
        getEQJToECEFMatrix(nowDate, this._eqjToECEF);

        this.celestialSphere.applyMatrix4(this._eqjToECEF)

        if (this.celestialDaySphere) {
            this.celestialDaySphere.applyMatrix4(this._eqjToECEF)
        }

        // BEFORE the sprites: the Moon's shader reads the lunar-eclipse state
        // this publishes, and updateMoonMesh runs inside the call below. Each
        // view re-syncs both in renderSky() anyway, so this only matters for
        // paths that read the Moon's uniforms without rendering — but the two
        // must not be left able to disagree.
        NodeMan.get("theLunarEclipse", true)?.syncToObserver(this.camera.position, nowDate);

        // Keep the canonical ephemeris state tied to the look camera because the
        // celestial arrows/debug tools are anchored there. syncPlanetSpritesToObserver
        // refreshes the refraction uniforms internally, so we don't need to
        // bind them separately here. Individual views will resync the shared
        // Sun/Moon meshes — and the uniforms — to their own cameras during
        // renderSky().
        const observer = this.syncPlanetSpritesToObserver(this.camera.position, nowDate, {storeState: true});
        for (const [name] of Object.entries(this.planets.planetSprites)) {
            const planetData = this.planets.planetSprites[name];
            this.updateArrow(name, planetData.ra, planetData.dec, nowDate, observer, 100)
        }

        if (this.satellites.updateRenderCatalog(nowDate, this.satelliteGroup)) {
            par.validPct = null;
            this.firstRenderTLE = true;
            this.fullBrightnessUpdate = true;
        }

        if (this.satellites.showSatellites && this.satellites.renderTLEData) {
            // A user/API time set (dragging any Time-menu slider, the ; / ' time
            // nudge keys, a programmatic seek) bumps timeSetSerial on the dateTime
            // node. Latch a
            // full (non-staggered) brightness pass so no satellite keeps an
            // Earth-shadow state from before the jump — the staggered update looks
            // wrong while the terminator sweeps during a slider drag. Keyed off the
            // serial rather than the time delta so high-speed playback (which
            // legitimately advances many seconds per frame) keeps the cheap
            // staggered update. Cleared only when a full brightness pass completes.
            const timeSetSerial = this.in.startTime.timeSetSerial ?? 0;
            if (this._lastTimeSetSerial !== timeSetSerial) {
                if (this._lastTimeSetSerial !== undefined) {
                    this.fullBrightnessUpdate = true;
                }
                this._lastTimeSetSerial = timeSetSerial;
            }

            // Update satellites to correct position for nowDate
            const satResult = this.satellites.updateAllSatellites(nowDate, {
                lookCameraPos: this.camera.position,
                satelliteTrackGroup: this.satelliteTrackGroup,
                satelliteGroundGroup: this.satelliteGroundGroup
            });
            // Calculate percentage of valid satellites, only counting those not filtered out
            if (satResult && this.satellites.renderTLEData.satData.length > 0) {
                par.validPct = satResult.visibleCount ? (satResult.validCount / satResult.visibleCount) * 100 : null;
            }

            this.updateSatelliteBrightness();
        }

        //const fromSun = this.satellites.fromSun

        if (this.showFlareBand && NodeMan.exists("globeCircle1")) {
            const globeCircle1 = NodeMan.get("globeCircle1")
            globeCircle1.normal = this.satellites.fromSun.clone().normalize();
            globeCircle1.rebuild();
            const globeCircle2 = NodeMan.get("globeCircle2")
            globeCircle2.normal = this.satellites.fromSun.clone().normalize();
            globeCircle2.rebuild();
        }

    }

    useRealisticSatellites() {
        return !!this.realisticSatellites && this.satellites.brightnessModel === "Photometric estimate"
            && !this.satellites.usingSimulatedSatellites;
    }

    updateSatelliteBrightness() {
        if (!this.satellites.showSatellites || !this.satellites.renderTLEData) {
            return;
        }

        if (!this.satellites.lightCloud || !this.satellites.lightCloud.material) {
            return;
        }

        const toSun = this.satellites.toSun;
        const magnitudes = this.satellites.lightCloud.brightnessArray;
        const mainMagnitudes = this.satellites.lightCloud.mainBrightnessArray;
        const cameraPos = this.camera.position;

        const realistic = this.useRealisticSatellites();
        this.satTimeStep = 10;
        if (this.satStartTime === undefined) {
            this.satStartTime = 0;
        } else {
            this.satStartTime = (this.satStartTime + 1) % this.satTimeStep;
        }

        for (let i = 0; i < this.satellites.renderTLEData.satData.length; i++) {
            const satData = this.satellites.renderTLEData.satData[i];

            if (!satData.visible || satData.tleFrameHidden) {
                magnitudes[i] = 0;
                mainMagnitudes[i] = 0;
                continue;
            }

            if (satData.invalidPosition) {
                magnitudes[i] = 0;
                mainMagnitudes[i] = 0;
                this.satellites.removeSatelliteArrows(satData);
                this.satellites.removeSatSunArrows(satData);
                continue;
            }

            assert(satData.ecef !== undefined, `satData.ecef is undefined, i= ${i}`);

            // stagger updates unless it has an arrow, this is the first render after
            // TLE load, or the time just jumped discontinuously (fullBrightnessUpdate)
            if (!this.firstRenderTLE && !this.fullBrightnessUpdate && (i - this.satStartTime) % this.satTimeStep !== 0 && !satData.hasSunArrow) {
                magnitudes[i] = satData.lastScale || 0;
                mainMagnitudes[i] = satData.lastMainScale || 0;
                continue;
            }

            const satPosition = satData.ecef;
            let brightness = FLARE.base;
            const darknessMultiplier = FLARE.darknessMult;
            const fade = this.satellites.getSatelliteIllumination(satPosition, toSun);
            satData.illumination = fade;
            if (fade < 1) {
                brightness *= fade > 0 ? darknessMultiplier + (1 - darknessMultiplier) * fade : darknessMultiplier;
                if (fade <= 0) this.satellites.removeSatSunArrows(satData);
            }
            satData.isLit = fade > 0;
            let appearance = null;

            if (fade > 0) {
                const camToSat = satPosition.clone().sub(cameraPos);
                const belowHorizon = rayIntersectsEllipsoid(cameraPos, camToSat);

                if (!belowHorizon) {
                    if (this.satellites.brightnessModel === "Photometric estimate") {
                        appearance = this.satellites.getSatelliteAppearance(satData, cameraPos, toSun, fade);
                    }
                    if (satData.number === 25544) {
                        brightness *= 3;
                    }

                    const satNormal = this.satellites.getSatelliteNormal(satPosition, this.globe.center);
                    const reflected = camToSat.clone().reflect(satNormal).normalize();
                    const dot = Math.max(-1, Math.min(1, reflected.dot(toSun)));
                    const glintAngle = Math.abs(degrees(Math.acos(dot)));

                    const spread = this.satellites.flareAngle;
                    const glintSize = Sit.flareScale;

                    if (glintAngle < spread) {
                        // Shared cone ramp: full inside the core, fading to 0 at the cone edge.
                        brightness += fade * glintSize * flareRamp(Math.abs(glintAngle), spread);

                        DebugArrowAB(satData.name, cameraPos, satPosition, "#FF0000", true, this.sunArrowGroup, 10, LAYER.MASK_HELPERS);
                        DebugArrowAB(satData.name + "sun", satPosition,
                            satPosition.clone().add(toSun.clone().multiplyScalar(10000000)), "#c08000", true, this.sunArrowGroup, 10, LAYER.MASK_HELPERS);

                        if (this.satellites.showFlareTracks) {
                            const dir = satData.ecefB.clone().sub(satData.ecefA).normalize();
                            DebugArrow(satData.name + "flare", dir, satData.ecef, 100000, "#FFFF00", true, this.satelliteFlareTracksGroup, 20, LAYER.MASK_LOOKRENDER);
                        }

                        satData.hasSunArrow = true;
                        satData.isFlaring = true;
                    } else {
                        this.satellites.removeSatSunArrows(satData);
                        satData.isFlaring = false;
                    }
                } else {
                    this.satellites.removeSatSunArrows(satData);
                    satData.isFlaring = false;
                }
            } else {
                satData.isFlaring = false;
            }

            // The main view is an overview of the whole constellation, so it keeps
            // the legacy brightness (lit or shadow-dimmed, wherever the satellite
            // is). The photometric value is what the look camera sees, and is zero
            // for every satellite below its horizon.
            let mainBrightness = brightness;
            if (this.satellites.brightnessModel === "Photometric estimate") {
                satData.apparentMagnitude = appearance?.magnitude ?? Infinity;
                // Markers compensate for the shader's distance scaling. Realistic
                // points only use this value as a visibility gate, with the same
                // cut-off as a marker at 1000 km. Their flux already includes range.
                const scale = appearance ? FLARE.base * Math.sqrt(appearance.flux / Math.pow(10, -2.4)) : 0;
                brightness = Math.min(1, scale) * (realistic ? 1 / 3 : (appearance?.rangeM ?? 0) / 3000000);
            }
            // need the /5 as brightness calculation has changed
            const cutOff = Sit.satCutOff / 5;
            const limitByMagnitude = this.satellites.brightnessModel === "Photometric estimate"
                && this.satelliteMagnitudeLimitEnabled;
            if (limitByMagnitude ? !(satData.apparentMagnitude <= this.satelliteMagnitudeLimit) : brightness < cutOff) {
                brightness = 0;
            }
            if (mainBrightness < cutOff) {
                mainBrightness = 0;
            }

            // In Realistic mode send linear flux to the shader after filtering.
            if (realistic && brightness > 0) brightness = appearance?.flux ?? 0;
            satData.lastScale = brightness;
            satData.lastMainScale = mainBrightness;
            magnitudes[i] = brightness;
            mainMagnitudes[i] = mainBrightness;
        }
        this.satellites.lightCloud.markBrightnessNeedUpdate();
        this.firstRenderTLE = false;
        this.fullBrightnessUpdate = false;
    }

    /**
     * Extra satellite brightness while the NVG pass is running on this view.
     * An image intensifier shows satellites the naked eye cannot, so the NVG
     * effect carries a "NVG Sat Boost" slider that multiplies the same point
     * scale the Sat Brightness slider drives. Gated on the view actually
     * rendering effects (CNodeView3D skips every pass when effectsEnabled is
     * off) and on the effect node's own enable flag.
     * @param {CNodeView3D} view - the view about to render
     * @returns {number} multiplier, 1 when NVG is not active
     */
    nvgSatBoost(view) {
        if (!view.effectsEnabled) return 1;
        const nvg = NodeMan.get("Custom_NightVision", false);
        if (!nvg || !nvg.enabled) return 1;
        // CCustomManager.setup() attaches this input to an older effect node
        // that predates the slider, so it should always be here; the fallback
        // just means no boost rather than a crash if it ever is not.
        return nvg.in.satBoost?.v(0) ?? 1;
    }

    updatePointAtmosphere(view) {
        // Called before either sky pass, even without a loaded satellite catalog.
        const look = view.isLookView || view.id === "lookView";
        const stars = this.starField?.lightCloud?.material?.uniforms;
        const satellites = this.satellites.lightCloud?.material?.uniforms;
        const realistic = !!(look && this.realisticSatellites);
        if (stars?.realistic) stars.realistic.value = realistic;
        if (satellites?.realistic) satellites.realistic.value = realistic && this.useRealisticSatellites();
        if (!realistic) return;
        const {extinctionK, reddening} = LongExposure.params;
        const height = ECEFToLLAVD_radii((view.camera ?? this.camera).position).z;
        const k = view.atmosphereEnabled === false ? 0 : extinctionK * observerExtinction(height).kAltScale;
        for (const uniforms of [stars, satellites]) {
            if (!uniforms?.extinctionK) continue;
            uniforms.extinctionK.value = k;
            uniforms.reddening.value = reddening;
        }
    }

    updateSatelliteScales(view) {
        this.updatePointAtmosphere(view);
        if (!this.satellites.showSatellites || !this.satellites.renderTLEData) {
            return;
        }

        if (!this.satellites.lightCloud || !this.satellites.lightCloud.material) {
            return;
        }

        const isLookView = view.isLookView || view.id === "lookView";

        if (isLookView) {
            const uniforms = this.satellites.lightCloud.material.uniforms;
            const gain = Sit.satScale * this.nvgSatBoost(view);
            let skyFactor = 1;

            if (this.satellites.lightCloud.useSkyAttenuation) {
                const sunNode = NodeMan.get("theSun", true);
                if (sunNode) {
                    const skyBrightness = sunNode.calculateSkyBrightness(view.camera.position);
                    skyFactor = Math.max(0, 1 - skyBrightness);
                }
            }

            if (uniforms.realistic?.value) {
                // Sat Brightness 2 is unity relative to the stars. Apply the
                // camera scale only to standard points, never to HDR energy.
                const scale = this.starField.displayScale(Sit.starScale) * skyFactor * gain / 2;
                uniforms.physical.value = !!Sit.physicalPointSources;
                uniforms.pointScale.value = Sit.physicalPointSources
                    ? scale * this.starField.magnitudeToHDRFlux(0)
                    : view.adjustPointScale(scale) * this.starField.magnitudeToFlux(0);
                return;
            }
            uniforms.baseScale.value = view.adjustPointScale(gain * 2) * skyFactor;
            uniforms.distanceReference.value = 3000000;
        }
    }

    /**
     * Zero brightness of satellites co-located with the camera satellite.
     * Called before the look view renders GlobalScene. Must be paired with
     * restoreSatelliteScales() after the render.
     */
    hideCameraColocatedSatellites() {
        if (!this.satellites.showSatellites || !this.satellites.renderTLEData || !this.satellites.lightCloud) return;
        this._hiddenLookViewIndices = [];
        const brightnessArray = this.satellites.lightCloud.brightnessArray;
        const satData = this.satellites.renderTLEData.satData;
        for (let i = 0; i < satData.length; i++) {
            if (satData[i].hiddenInLookView && brightnessArray[i] > 0) {
                this._hiddenLookViewIndices.push({index: i, brightness: brightnessArray[i]});
                brightnessArray[i] = 0;
            }
        }
        if (this._hiddenLookViewIndices.length > 0) {
            this.satellites.lightCloud.markBrightnessNeedUpdate();
        }
    }

    /**
     * Restore brightness of satellites hidden for the look view.
     * Called after the look view GlobalScene render.
     */
    restoreSatelliteScales() {
        if (this._hiddenLookViewIndices && this._hiddenLookViewIndices.length > 0) {
            const brightnessArray = this.satellites.lightCloud.brightnessArray;
            for (const {index, brightness} of this._hiddenLookViewIndices) {
                brightnessArray[index] = brightness;
            }
            this.satellites.lightCloud.markBrightnessNeedUpdate();
            this._hiddenLookViewIndices = null;
        }
    }

    /*
// Actual data used.
0 STARLINK-1007
1 44713U 19074A   23216.03168702  .00031895  00000-0  21481-2 0  9995
2 44713  53.0546 125.3135 0001151  98.9698 261.1421 15.06441263205939

// Sample given by ChatGPT
1 25544U 98067A   21274.58668981  .00001303  00000-0  29669-4 0  9991
2 25544  51.6441 179.2338 0008176  49.9505 310.1752 15.48903444320729
     */


    /**
     * Public wrapper for loading TLE data - called from DragDropHandler and other places
     * Delegates to this.satellites
     */
    replaceTLE(tle, {revealImported = false, automaticCatalog = false} = {}) {
        if (!automaticCatalog) this.satellites.catalogLoader?.protectCatalog();
        const imported = this.satellites.replaceTLE(tle);
        // Add satellites to the scene
        this.satellites.addSatellites(this.satelliteGroup, 1);
        this.satellites.filterSatellites();
        if (revealImported) this.satellites.revealImportedSatellites(imported);
    }

    mergeTLE(tle, {revealImported = false} = {}) {
        this.satellites.catalogLoader?.protectCatalog();
        const imported = this.satellites.mergeTLE(tle);
        // Rebuild the scene with merged satellite data
        this.satellites.addSatellites(this.satelliteGroup, 1);
        this.satellites.filterSatellites();
        if (revealImported) this.satellites.revealImportedSatellites(imported);
    }

    // Satellites menu rows with the date range of the loaded TLE data: the same dates as the top
    // right of the main view, for users who work in the look view only. Two rows, as the whole
    // range does not fit in one. Every load, merge or replacement of the data fires "tleLoaded".
    addTLERangeMenu(satGUI) {
        this.tleRange = {from: "", to: ""};
        satGUI.add(this.tleRange, "from").name(t("nightSky.tleRange.fromLabel"))
            .tooltip(t("nightSky.tleRange.fromTooltip")).listen().disable();
        satGUI.add(this.tleRange, "to").name(t("nightSky.tleRange.toLabel"))
            .tooltip(t("nightSky.tleRange.toTooltip")).listen().disable();
        this.updateTLERange();
        EventManager.addEventListener("tleLoaded", () => {
            this.updateTLERange();
        });
    }

    updateTLERange() {
        const TLEData = this.satellites.TLEData;
        const loaded = TLEData?.satData?.length > 0;
        const none = t("nightSky.tleRange.none");
        this.tleRange.from = loaded ? formatTLEDate(TLEData.startDate) : none;
        this.tleRange.to = loaded ? formatTLEDate(TLEData.endDate) : none;
    }

    openTLEFilterDialog() {
        if (!this.satellites.TLEData || this.satellites.TLEData.satData.length === 0) {
            showError("No TLE data loaded. Load satellites first.");
            return;
        }
        // Close any existing filter dialog
        if (this._tleFilterDialog && this._tleFilterDialog.parentNode) {
            this._tleFilterDialog.parentNode.removeChild(this._tleFilterDialog);
        }

        const savedResults = this.satellites.tleFilterResults;
        const currentDate = GlobalDateTimeNode.dateNow;

        this._tleFilterDialog = showTLEFilterDialog(
            this.satellites,
            // onApply: set filter results and update visibility
            (filterResults) => {
                this.satellites.tleFilterResults = filterResults;
                this.satellites.filterSatellites();
                setRenderOne(2);
            },
            // onCancel: restore previous state
            () => {
                this.satellites.tleFilterResults = savedResults;
                this.satellites.filterSatellites();
                setRenderOne(2);
            },
            currentDate
        );
    }

    /**
     * Wrapper to get satellite ECEF position - delegates to this.satellites
     */
    calcSatECEF(sat, date) {
        return this.satellites.calcSatECEF(sat, date);
    }

    /**
     * Getter for TLE data - delegates to this.satellites
     * Maintains backward compatibility with code that accesses nightSky.TLEData
     */
    get TLEData() {
        return this.satellites.TLEData;
    }

    /**
     * Getters and setters for satellite properties
     * These were moved to CSatellite but need to be accessible from nightSky for proper serialization
     */
    get showSatellites() {
        return this.satellites.showSatellites;
    }

    set showSatellites(value) {
        this.satellites.showSatellites = value;
    }

    get showStarlink() {
        return this.satellites.showStarlink;
    }

    set showStarlink(value) {
        this.satellites.showStarlink = value;
    }

    get showISS() {
        return this.satellites.showISS;
    }

    set showISS(value) {
        this.satellites.showISS = value;
    }

    get showBrightest() {
        return this.satellites.showBrightest;
    }

    set showBrightest(value) {
        this.satellites.showBrightest = value;
    }

    get showOtherSatellites() {
        return this.satellites.showOtherSatellites;
    }

    set showOtherSatellites(value) {
        this.satellites.showOtherSatellites = value;
    }

    get showSatelliteList() {
        return this.satellites.showSatelliteList;
    }

    set showSatelliteList(value) {
        this.satellites.showSatelliteList = value;
    }

    get showSatelliteTracks() {
        return this.satellites.showSatelliteTracks;
    }

    set showSatelliteTracks(value) {
        this.satellites.showSatelliteTracks = value;
    }

    get showFlareTracks() {
        return this.satellites.showFlareTracks;
    }

    set showFlareTracks(value) {
        this.satellites.showFlareTracks = value;
    }

    get showSatelliteGround() {
        return this.satellites.showSatelliteGround;
    }

    set showSatelliteGround(value) {
        this.satellites.showSatelliteGround = value;
    }

    get showSatelliteNames() {
        return this.satellites.showSatelliteNames;
    }

    set showSatelliteNames(value) {
        this.satellites.showSatelliteNames = value;
    }

    get showSatelliteNamesMain() {
        return this.satellites.showSatelliteNamesMain;
    }

    set showSatelliteNamesMain(value) {
        this.satellites.showSatelliteNamesMain = value;
    }

    get arrowRange() {
        return this.satellites.arrowRange;
    }

    set arrowRange(value) {
        this.satellites.arrowRange = value;
    }

    get flareAngle() {
        return this.satellites.flareAngle;
    }

    set flareAngle(value) {
        this.satellites.flareAngle = value;
    }

    get penumbraDepth() {
        return this.satellites.penumbraDepth;
    }

    set penumbraDepth(value) {
        this.satellites.penumbraDepth = value;
    }

    get labelFlares() {
        return this.satellites.labelFlares;
    }

    set labelFlares(value) {
        this.satellites.labelFlares = value;
    }

    get labelLit() {
        return this.satellites.labelLit;
    }

    set labelLit(value) {
        this.satellites.labelLit = value;
    }

    get labelLookVisible() {
        return this.satellites.labelLookVisible;
    }

    set labelLookVisible(value) {
        this.satellites.labelLookVisible = value;
    }


    // Note, here we are claculating the ECEF position of planets on the celestial sphere
    // these are NOT the actual positions in space


    updateArrow(planet, ra, dec, date, observer, sphereRadius) {

        // problem with initialization order, so we need to check if the planet sprite is defined
        if (this.planets.planetSprites[planet] === undefined) {
            return;
        }

        const name = planet;
        const obName = name + "ArrowOb";
        if (this.celestialVectorMask(name) !== 0) {
            const ecefDir = getCelestialDirectionFromRaDec(ra, dec, date)
            // Arrows are visual pointers at the rendered disk, so refract the
            // direction to match where the user sees the body. The geometric
            // ecefDir is still used below for Sun/Moon physics (toSun, shadow
            // origin, flare region) — those must stay unrefracted.
            if (refractionUniforms.uRefractionEnabled.value > 0.5) {
                applyRefractionECI(ecefDir, refractionUniforms.uZenithECEF.value, refractionOptsFromUniforms());
            }
            this[obName].updateDirection(ecefDir)
        }

        // Handle Sun-specific calculations for flare region
        if (planet === "Sun") {
            const sunPos = getGeocentricBodyPositionECEF(Astronomy.Body.Sun, date, true);
            const sunDir = sunPos.clone().normalize();

            // Store sun direction vectors for flare calculations
            this.satellites.toSun.copy(sunDir)
            this.satellites.fromSun.copy(this.satellites.toSun.clone().negate())
            Globals.fromSun = this.satellites.fromSun.clone()
            Globals.toSun = this.satellites.toSun.clone()
            Globals.sunPos = sunPos.clone()

            this.updateFlareRegion();
        }

        // Handle Moon-specific calculations for shadow
        if (planet === "Moon") {
            const moonPos = getGeocentricBodyPositionECEF(Astronomy.Body.Moon, date, true);

            Globals.toMoon = moonPos.clone().normalize()
            Globals.fromMoon = Globals.toMoon.clone().negate()

            Globals.moonPos = moonPos
        }
    }


    // The same geometric target is used by the marker and the one-time camera aim.
    // It can be calculated while the marker is hidden; the Flare Band is a separate
    // guide on Earth and does not define a camera direction.
    getFlareRegionPosition(toSun = Globals.toSun) {
        // attempt to find the glint position for radius r
        // i.e. the position on the earth centered sphere, of radius r where
        // a line from the camera to that point will reflect in the direction of
        // the sun
        // This is a non-trivial problem, related to Alhazen's problem, and does not
        // easily submit to analytical approaches
        // So here I use an iterative geometric approach
        // first we simplify the search to two dimensions, as we know the point must lay in
        // the plane specified by the origin O, the camera position P, and the sun vector v
        // we could do it all in 2D, or just rotate about the axis perpendicular to this.
        // 2D seems like it would be fastest, but just rotating maybe simpler
        // So first calculate the axis perpendicular to OP and v
        const P = this.camera.position;
        const O = this.globe.center;
        const OP = P.clone().sub(O)             // from origin to camera
        const OPn = OP.clone().normalize();       // normalized for cross product
        const v = toSun                    // toSun is already normalized
        const axis = V3().crossVectors(v, OPn).normalize()   // axis to rotate the point on
        const r = wgs84.RADIUS + 550000         // 550 km is approximate starlink altitude

        // We are looking for a point X, at radisu R. Let's just start directly above P
        // as that's nice and simple
        const X0 = OPn.clone().multiplyScalar(r).add(O)

        var bestX = X0
        var bestGlintAngle = 100000; // large value so the first one primes it
        var bestAngle = 0;

        var start = 0
        var end = 360
        var step = 1
        var attempts = 0
        const maxAttempts = 6

        do {
            //  console.log(`Trying Start = ${start}, end=${end}, step=${step},  bestAngle=${bestAngle}, bestGlintAngle=${bestGlintAngle}`)
            // try a simple iteration for now
            for (var angle = start; angle <= end; angle += step) {
                // the point needs rotating about the globe origin
                // Earth center is at ECEF origin (0,0,0)
                // so sub O, rotate about the axis, then add O back
                const X = X0.clone().sub(O).applyAxisAngle(axis, radians(angle)).add(O)

                // we now have a potential new position, so calculate the glint angle

                // only want to do vectors that point tawards the sun
                const camToSat = X.clone().sub(P)

                if (camToSat.dot(v) > 0) {

                    const satNormal = this.satellites.getSatelliteNormal(X, O)
                    const reflected = camToSat.clone().reflect(satNormal).normalize()
                    const dot = reflected.dot(v)
                    const glintAngle = (degrees(Math.acos(Math.max(-1, Math.min(1, dot)))))
                    if ((glintAngle >= 0) && (glintAngle < bestGlintAngle)) {
                        // check if it's obscured by the globe
                        // this check is more expensive, so only do it
                        // for potential "best" angles.
                        const ray = new Ray(X, toSun)
                        if (!intersectSphere2(ray, this.globe)) {
                            bestAngle = angle;
                            bestGlintAngle = glintAngle;
                            bestX = X.clone();
                        }
                    }
                }
            }


            start = bestAngle - step;
            end = bestAngle + step;
            step /= 10
            attempts++;

        } while (bestGlintAngle > 0.0001 && attempts < maxAttempts)

        return bestX;
    }

    lookTowardsFlareRegion() {
        const heading = NodeMan.get("CameraLOSController", false);
        const ptz = NodeMan.get("ptzAngles", false);
        if (!heading || !ptz) return;
        disableFreeLook();
        const toSun = getGeocentricBodyPositionECEF(Astronomy.Body.Sun, GlobalDateTimeNode.dateNow, true).normalize();
        const target = this.getFlareRegionPosition(toSun);
        const [az, el] = getAzElFromPositionAndForward(this.camera.position, target.clone().sub(this.camera.position).normalize());
        heading.selectOption("Manual");
        // These angles are absolute, even if the observer previously followed a track.
        ptz.relativeController.setValue(false);
        ptz.satelliteController.setValue(false);
        ptz.az = az;
        ptz.el = el;
        ptz.refresh();
        markSitchDirty();
        setRenderOne(true);
    }

    updateFlareRegion() {
        if (!this.showFlareRegionMain && !this.showFlareRegionLook) return;
        const bestX = this.getFlareRegionPosition();
        // Use the region's mask on creation, avoiding mask changes and extra renders.
        const flareRegionMask = this.flareRegionGroup.layers.mask;
        DebugArrowAB("ToGlint", this.camera.position, bestX, "#FF0000", true, this.flareRegionGroup, 20, flareRegionMask);
        DebugArrow("ToSunFromGlint", Globals.toSun, bestX, 5000000, "#FF0000", true, this.flareRegionGroup, 20, flareRegionMask);
        DebugWireframeSphere("ToGlint", bestX, 500000, "#FF0000", 4, this.flareRegionGroup);
        this.applyFlareRegionLookMask();
    }

    //////////////////////////////////////////////////////////////////////////////////////////
    //////////////////////////////////////////////////

    dispose() {
        clearInterval(this.catalogTimer);
        this.satellites.catalogLoader?.dispose();
        this.satelliteEditor?.dispose();
        this.satelliteEditorHost?.remove();
        this.satelliteAdvanced?.remove();
        // Clean up star field resources
        if (this.starField) {
            this.starField.dispose();
        }
        
        // Clean up celestial elements
        if (this.celestialElements) {
            this.celestialElements.dispose(this.celestialSphere);
        }
        this.azimuthalSphereGroup?.removeFromParent();
        
        // Clean up planets resources
        if (this.planets) {
            this.planets.dispose();
        }
        
        // Clean up Earth's Shadow resources
        if (this.earthShadow) {
            this.earthShadow.dispose();
        }
        
        super.dispose();
    }


}





export function addNightSky(def) {
//    console.log("Adding CNodeDisplayNightSky")
    var nightSky = new CNodeDisplayNightSky({id: "NightSkyNode", ...def});

    // iterate over any 3D views
    // and add an overlay to each for the star names (and any other night sky UI)

//    console.log("Adding night Sky Overlays")
    ViewMan.iterate((key, view) => {
        if (view.canDisplayNightSky) {
            new CNodeDisplaySkyOverlay({
                id: view.id+"_NightSkyOverlay",
                overlayView: view,
                camera: view.camera,
                nightSky: nightSky,
                gui: nightSky.labelsGUI,
            });
        }
    })

    // Added here rather than in the constructor so it lands BELOW the per-view
    // "Star Names" / "Only Label Planets" rows the overlays just added, which are
    // the toggles it further filters.
    nightSky.labelsGUI.add(nightSky, "labelList")
        .listen()
        .onChange(() => setRenderOne(true))
        .name(t("nightSky.labelList.label"))
        .tooltip(t("nightSky.labelList.tooltip"));

    if (Sit.isCustom && NodeMan.exists("video")) {
        new CNodeDisplaySkyOverlay({id: "video_NightSkyOverlay", overlayView: "video", nightSky, gui: nightSky.labelsGUI});
    }
    nightSky.labelsGUI.add(nightSky, "celestialLabelDensity", 0, 1, 0.01).listen().name("Labels")
        .tooltip("Density of star, planet and deep-sky labels in Main, Look and Video. Fewer labels favors bright objects and removes faint deep-sky objects first. 0 hides celestial names; 1 shows as many as fit without crowding. Constellation names keep their own switch; satellite labels use their separate controls.")
        .onChange(() => setRenderOne(true));
    nightSky.labelsGUI.add(nightSky, "celestialLabelSize", 6, 32, 1).listen().name("Label Size")
        .tooltip("Celestial label size in display pixels, shared by Main, Look and Video.")
        .onChange(() => setRenderOne(true));
    nightSky.addLabelOpacityControls();

    // Atmospheric optics (halos, arcs, sun dogs) drawn on the daytime sky,
    // centered on the Sun. Created alongside the night sky so GlobalSunSkyScene
    // already exists. Master toggle defaults OFF.
    if (!NodeMan.exists("theHalos")) {
        new CNodeAtmosphericOptics({id: "theHalos"});
    }

    if (!NodeMan.exists("cityLights")) {
        new CNodeCityLights({id: "cityLights"});
    }

    // Solar-eclipse visuals (Moon silhouette, Baily's beads, diamond ring,
    // corona/prominences). A hard no-op unless the Moon overlaps the Sun.
    if (!NodeMan.exists("theEclipse")) {
        new CNodeEclipse({id: "theEclipse"});
    }

    // Lunar eclipses: the Earth's shadow on the Moon, and the optional shadow
    // disc at lunar distance. A hard no-op unless the Moon is in the penumbra.
    if (!NodeMan.exists("theLunarEclipse")) {
        new CNodeLunarEclipse({id: "theLunarEclipse"});
    }

    // Reflect this sky in water. Created here, alongside the sky it captures,
    // so every night-sky situation gets it and the node exists with a stable
    // id before saved mods are deserialized. Defaults to off.
    if (!NodeMan.exists("waterReflection")) {
        new CNodeWaterReflection({id: "waterReflection"});
    }

    nightSky.celestialGUI.add({help: () => window.open(docUrl("docs/Celestial"), "_blank")}, "help")
        .name("Celestial Help").tooltip("Guide to celestial display controls and the related menus.");

    return nightSky;
}
