import {allowAnimationProperties, allowOverlayImage} from "../timeline/AnimationControls";
import {registerEditorInteraction} from "../EditorInteraction";
import {addNameControl} from "../DisplayName";
import {getInteractionRouter} from "../InteractionRouter";
/**
 * Module: ground overlay node.
 *
 * Responsibilities:
 * - Render georeferenced image overlays on terrain/globe geometry.
 * - Support interactive corner/position editing and cloud extraction processing.
 * - Load overlay textures from local files, URLs, and Sitrec object references.
 */
import {CNode3DGroup} from "./CNode3DGroup";
import {imageRegion, surfaceShader, surfaceUniforms} from "../GroundSurface";
import {groundLightsGLSL, localPositionGLSL} from "../rendering/LocalLighting";
import {showConfirm} from "../showError";
import {
    BufferGeometry,
    CanvasTexture,
    DoubleSide,
    Float32BufferAttribute,
    Mesh,
    MeshBasicMaterial,
    MultiplyBlending,
    NormalBlending,
    Raycaster,
    ShaderMaterial,
    SphereGeometry,
    SRGBColorSpace,
    TextureLoader,
    UniformsLib,
    UniformsUtils,
    Vector3
} from "three";
import {Line2} from "three/addons/lines/Line2.js";
import {LineGeometry} from "../SceneLineGeometry";
import {disposeMatLine, makeMatLine} from "../MatLines";
import * as LAYER from "../LayerMasks";
import {getLocalDownVector, getLocalUpVector} from "../SphericalMath";
import {ECEFToLLAVD_radii, LLAToECEF} from "../LLA-ECEF-ENU";
import {screenToNDC} from "../mouseMoveView";
import {ViewMan} from "../CViewManager";
import {CustomManager, FileManager, Globals, guiMenus, NodeMan, setRenderOne, Synth3DManager} from "../Globals";
import {undoManager as UndoManager} from "../UndoManager";
import {mouseInViewOnly} from "../ViewUtils";
import {getPointBelow, pointAbove} from "../threeExt";
import {EventManager} from "../CEventManager";
import {degrees, radians, scaleF2M} from "../utils";
import {sharedUniforms} from "../js/map33/material/SharedUniforms";
import {assert} from "../assert";
import {LoadingManager} from "../CLoadingManager";
import {resolveURLForFetch} from "../SitrecObjectResolver";
import {t} from "../i18n";
import {boundsCorners, footprintLatLon} from "../GroundFootprint";
import {eventMethods} from "./CNodeGroundOverlayEvents";
import {installTerrestrialRefractionOnShaderMaterial} from "../atmosphere/terrestrialRefraction";

// Which views a draped overlay tile is drawn in. The same pair buildFlatMesh
// uses: the overlay is a user-placed annotation, so it belongs in both 3D views
// regardless of which view the terrain tile under it happens to be active for.
const OVERLAY_TILE_LAYERS = LAYER.MASK_MAIN | LAYER.MASK_LOOK;

export class CNodeGroundOverlay extends CNode3DGroup {
    constructor(v) {
        super(v);
        allowAnimationProperties(this, "visible", "mainOnly", "edgeFeather", "concrete", "slabSize", "north",
            "south", "east", "west", "rotation", "altitude", "wireframe", "opacity", "extractClouds",
            "cloudColor", "cloudFuzziness", "cloudFeather");
        
        this.overlayID = v.id;
        this.name = v.name || v.id;
        this.noGUI = v.noGUI || false;
        this.kindName = "overlay";   // used in user-facing strings; "grid" in CNodeGroundGrid
        
        this.north = v.north !== undefined ? v.north : 0;
        this.south = v.south !== undefined ? v.south : 0;
        this.east = v.east !== undefined ? v.east : 0;
        this.west = v.west !== undefined ? v.west : 0;
        this.rotation = v.rotation !== undefined ? v.rotation : 0;

        this.imageURL = v.imageURL || "";
        this.imageFileID = v.imageFileID || null;
        this.wireframe = v.wireframe !== undefined ? v.wireframe : false;
        this.opacity = v.opacity !== undefined ? v.opacity : 1.0;
        
        this.extractClouds = v.extractClouds !== undefined ? v.extractClouds : false;
        this.cloudColor = v.cloudColor !== undefined ? v.cloudColor : '#E0E0E0';
        this.cloudFuzziness = v.cloudFuzziness !== undefined ? v.cloudFuzziness : 40;
        this.cloudFeather = v.cloudFeather !== undefined ? v.cloudFeather : 40;
        this.altitude = v.altitude !== undefined ? v.altitude : 0;
        this.lockShape = v.lockShape !== undefined ? v.lockShape : false;
        this.showBorder = v.showBorder !== undefined ? v.showBorder : false;
        this.mainOnly = v.mainOnly === true;
        this.multiply = v.multiply === true;
        this.imageRegion = imageRegion(v.imageRegion);
        this.edgeFeather = Number.isFinite(v.edgeFeather) ? Math.min(.5, Math.max(0,v.edgeFeather)) : 0;
        this.concrete = v.concrete === true;
        this.slabSize = Number.isFinite(v.slabSize) ? Math.min(30, Math.max(.25,v.slabSize)) : 4.5;
        this.freeTransform = v.freeTransform !== undefined ? v.freeTransform : false;
        this.corners = v.corners || null;
        this.lockPoints = v.lockPoints || [];
        
        // dropPrunedTileMeshes has to run while paused: the GPU Memory Monitor's
        // circuit breaker is pressed precisely when nothing is moving, and until
        // it runs our copies keep the memory that button is trying to free.
        this.updateWhilePaused = true;

        this.originalTexture = null;
        this.flatMesh = null;
        this.overlayTileMeshes = new Map();
        // Per-view raster terrain: tile mesh -> {tiles, version, drape}. See syncRasterDrapes.
        this.rasterDrapes = new Map();
        this.rasterDrapeListeners = new WeakMap();
        this.drapeVersion = 0;
        this.overlayMaterial = null;
        this.texture = null;
        
        this.editMode = false;
        this.isDragging = false;
        this.draggingHandle = null;
        this.hoveredHandle = null;
        
        this.cornerHandles = [];
        this.rotationHandle = null;
        this.lockPointHandles = [];
        
        this.highlightBorder = null;
        this.highlightBorderMaterial = null;
        
        this.raycaster = new Raycaster();
        this.raycaster.layers.mask = LAYER.MASK_HELPERS | LAYER.MASK_LOOK;
        
        this.createMaterial();
        this.loadTexture();  // Creates default texture if no imageURL
        this.buildMesh();
        this.setupEventListeners();
        if (!this.noGUI) {
            this.createGUIFolder();
        }
        
        if (this.showBorder) {
            this.showHighlightBorder();
        }
    }
    
    createMaterial() {
        const depthBias = -0.00001;
        
        this.overlayMaterial = new ShaderMaterial({
            lights: true,
            uniforms: {
                ...UniformsUtils.clone(UniformsLib.lights),
                map: { value: this.texture },
                opacity: { value: this.opacity },
                depthBias: { value: depthBias },
                ...surfaceUniforms(this),
                ...sharedUniforms,
            },
            vertexShader: `
                ${localPositionGLSL}
                varying vec2 vUv;
                varying float vDepth;
                void main() {
                    vUv = uv;
                    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                    #ifdef SITREC_LOCAL_LIGHTS
                        vLocalLightPosition = mvPosition.xyz;
                    #endif
                    gl_Position = applyTerrestrialRefraction_clip(mvPosition);
                    vDepth = gl_Position.w;
                }
            `,
            fragmentShader: `
                #include <common>
                #include <lights_pars_begin>
                ${groundLightsGLSL}
                uniform sampler2D map;
                uniform float opacity;
                uniform float depthBias;
                uniform float nearPlane;
                uniform float farPlane;
                varying vec2 vUv;
                varying float vDepth;
                #ifdef SURFACE_DETAIL
                ${surfaceShader}
                #endif
                void main() {
                    if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) {
                        discard;
                    }
                    #ifdef SURFACE_DETAIL
                    vec4 texColor = surfaceColor(vUv);
                    #else
                    vec4 texColor = texture2D(map, vUv);
                    #endif
                    #ifdef SITREC_LOCAL_LIGHTS
                        // Drapes inherit the slope of each terrain triangle.
                        vec3 normalVS = normalize(cross(dFdx(vLocalLightPosition), dFdy(vLocalLightPosition)));
                        texColor.rgb *= 1.0 + groundDiffuse(vLocalLightPosition,normalVS);
                    #endif
                    gl_FragColor = vec4(texColor.rgb, texColor.a * opacity);
                    #include <premultiplied_alpha_fragment>
                    
                    // Orthographic projection makes vDepth a constant 1.0, collapsing
                    // the log formula to one value per fragment → z-fighting; use the
                    // linear rasteriser depth there (biased identically).
                    if (vDepth == 1.0) {
                        gl_FragDepthEXT = gl_FragCoord.z + depthBias;
                    } else {
                        float z = (log2(max(nearPlane, 1.0 + vDepth)) / log2(1.0 + farPlane)) * 2.0 - 1.0;
                        gl_FragDepthEXT = z * 0.5 + 0.5 + depthBias;
                    }
                }
            `,
            side: DoubleSide,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            wireframe: this.wireframe,
        });
        installTerrestrialRefractionOnShaderMaterial(this.overlayMaterial);
    }
    
    /**
     * Loads/reloads the overlay texture.
     *
     * If the source URL is a Sitrec object reference (or legacy resolvable form), it is resolved to
     * a temporary fetch URL before passing it to Three.js `TextureLoader`.
     *
     * @returns {Promise<void>}
     */
    async loadTexture() {
        let textureURL = this.imageURL;
        if (this.imageFileID && FileManager.exists(this.imageFileID)) {
            const fileEntry = FileManager.list[this.imageFileID];
            if (fileEntry.blobURL) {
                textureURL = fileEntry.blobURL;
            }
        }

        if (!textureURL) {
            this.texture = this.createDefaultTexture();
            if (this.overlayMaterial) {
                this.overlayMaterial.uniforms.map.value = this.texture;
                this.overlayMaterial.needsUpdate = true;
            }
            setRenderOne(true);
            return;
        }

        const loadingId = `overlay-${this.overlayID}-${Date.now()}`;
        LoadingManager.registerLoading(loadingId, textureURL, "Image");

        textureURL = await resolveURLForFetch(textureURL).catch(() => {
            console.warn("Ground overlay: could not resolve the image URL.");
            return textureURL;
        });

        const loader = new TextureLoader();
        loader.load(textureURL, (texture) => {
            LoadingManager.completeLoading(loadingId);
            texture.flipY = false;
            texture.colorSpace = SRGBColorSpace;
            this.originalTexture = texture;
            this.applyCloudExtraction();
        }, (progress) => {
            if (progress.lengthComputable) {
                const percent = (progress.loaded / progress.total) * 100;
                LoadingManager.updateProgress(loadingId, percent);
            }
        }, () => {
            LoadingManager.completeLoading(loadingId);
            console.error("Ground overlay: could not load the image.");
        });
    }
    
    applyCloudExtraction() {
        if (!this.originalTexture) return;
        
        if (!this.extractClouds) {
            this.texture = this.originalTexture;
            if (this.overlayMaterial) {
                this.overlayMaterial.uniforms.map.value = this.texture;
                this.overlayMaterial.needsUpdate = true;
            }
            setRenderOne(true);
            return;
        }
        
        const image = this.originalTexture.image;
        if (!image || !image.width || !image.height) {
            this.texture = this.originalTexture;
            return;
        }
        
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imageData.data;
        
        const targetR = parseInt(this.cloudColor.slice(1, 3), 16);
        const targetG = parseInt(this.cloudColor.slice(3, 5), 16);
        const targetB = parseInt(this.cloudColor.slice(5, 7), 16);
        
        const threshold = (this.cloudFuzziness) * 2.55 * Math.sqrt(3);
        const feather = this.cloudFeather * 2.55 * Math.sqrt(3);
        
        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            
            const distance = Math.sqrt(
                Math.pow(r - targetR, 2) +
                Math.pow(g - targetG, 2) +
                Math.pow(b - targetB, 2)
            );
            
            if (distance <= threshold) {
                data[i + 3] = 255;
            } else if (distance > threshold+feather) {
                data[i + 3] = 0;
            } else {
                const f  = Math.round(255 * (threshold+feather - distance) / feather)
                data[i + 3] = f;
            }
        }
        
        ctx.putImageData(imageData, 0, 0);
        
        const processedTexture = new CanvasTexture(canvas);
        processedTexture.flipY = false;
        processedTexture.colorSpace = SRGBColorSpace;
        
        if (this.texture && this.texture !== this.originalTexture) {
            this.texture.dispose();
        }
        
        this.texture = processedTexture;
        if (this.overlayMaterial) {
            this.overlayMaterial.uniforms.map.value = this.texture;
            this.overlayMaterial.needsUpdate = true;
        }
        setRenderOne(true);
    }

    createDefaultTexture() {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        // Grey background
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, size, size);

        // Red circle outline
        ctx.strokeStyle = '#ff0000';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size * 0.4, 0, Math.PI * 2);
        ctx.stroke();

        const texture = new CanvasTexture(canvas);
        texture.flipY = false;
        // Canvas fill/stroke colors are authored in sRGB; tag so sampling is
        // linearized like normal overlay textures before the final screen encode.
        texture.colorSpace = SRGBColorSpace;
        return texture;
    }

    setTexture(texture) {
        this.texture = texture;
        if (this.overlayMaterial) {
            this.overlayMaterial.uniforms.map.value = this.texture;
            this.overlayMaterial.needsUpdate = true;
        }
        setRenderOne(true);
    }

    setFreeTransformCorners(corners) {
        this.freeTransform = true;
        this.corners = corners;
        this._cachedHomography = null;
        this.updateBoundsFromCorners();
        this.updateMesh();
    }
    
    getCornerPositions() {
        if (this.freeTransform && this.corners) {
            return this.corners.map(corner => LLAToECEF(corner.lat, corner.lon, 0));
        }
        
        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;
        const centerECEF = LLAToECEF(centerLat, centerLon, 0);

        const corners = boundsCorners(this);

        return corners.map(corner => {
            let pos = LLAToECEF(corner.lat, corner.lon, 0);

            if (this.rotation !== 0) {
                const offset = pos.clone().sub(centerECEF);
                const up = getLocalUpVector(centerECEF);
                const rotationRad = radians(this.rotation);
                const rotatedOffset = offset.clone().applyAxisAngle(up, rotationRad);
                pos = centerECEF.clone().add(rotatedOffset);
            }

            return pos;
        });
    }
    
    getCornerLLAs() {
        if (this.freeTransform && this.corners) {
            return this.corners.map(c => ({lat: c.lat, lon: c.lon}));
        }
        
        return this.rotation === 0 ? boundsCorners(this) : footprintLatLon(this.getCornerPositions());
    }
    
    disposeTileMeshes() {
        this.overlayTileMeshes.forEach(entry => {
            if (entry.mesh) {
                this.group.remove(entry.mesh);
                if (entry.mesh.geometry) entry.mesh.geometry.dispose();
            }
            if (entry.skirtMesh) {
                this.group.remove(entry.skirtMesh);
                if (entry.skirtMesh.geometry) entry.skirtMesh.geometry.dispose();
            }
        });
        this.overlayTileMeshes.clear();
    }
    
    disposeTileMesh(tileKey) {
        const entry = this.overlayTileMeshes.get(tileKey);
        if (entry) {

            if (entry.mesh) {
                this.group.remove(entry.mesh);
                if (entry.mesh.geometry) entry.mesh.geometry.dispose();
            }
            if (entry.skirtMesh) {
                this.group.remove(entry.skirtMesh);
                if (entry.skirtMesh.geometry) entry.skirtMesh.geometry.dispose();
            }
            this.overlayTileMeshes.delete(tileKey);
        }
    }
    
    tilesOverlap(tileNorth, tileSouth, tileEast, tileWest) {
        return !(tileEast < this.west || tileWest > this.east ||
                 tileSouth > this.north || tileNorth < this.south);
    }

    // ---- Picking the LOD cut to drape onto --------------------------------
    //
    // The active set the terrain quad-tree exposes is NOT a clean leaf cut. A
    // parent stays active while its children load, and while Google
    // Photorealistic 3D tiles are the visible ground the basemap is hidden AND
    // its imagery fetch is suppressed (CNodeTerrainUI.suppressMapImagery), so
    // every tile keeps the wireframe placeholder material. Both parent-retirement
    // passes (deactivateParentsWithLoadedChildren, reconcileRenderedTileCut)
    // require a loaded, non-placeholder material, so neither ever fires and the
    // whole ancestor chain from z=0 down stays active. Nothing looks wrong on the
    // terrain, whose group is hidden — but the overlay copies that geometry into
    // its own VISIBLE group, and one draped copy per zoom level is what you see.
    //
    // So the overlay picks its own cut rather than trusting that set: drape onto
    // a tile only where no finer tile already covers the same ground inside the
    // overlay rectangle.

    // True if this tile carries geometry the overlay can drape onto.
    //
    // The layer mask is deliberately NOT consulted. The terrain keeps a separate
    // active set per view for streaming reasons, and honouring that put the look
    // view's grid on a z=2 tile (a 10,000 km span tessellated 33x33, so
    // kilometres of vertical error across a 1 km rectangle) while the main view
    // got z=18. It also makes a deactivated-but-loaded tile look like a hole,
    // which would keep its parent draped on top of its own siblings. Geometry is
    // geometry: if the tile has it, the overlay can sit on it, in both 3D views.
    tileIsDrapable(tile) {
        return !!(tile && tile.mesh && tile.mesh.geometry && tile.loaded);
    }

    // Footprint of a tile SLOT, from coordinates alone — the tile object need
    // not exist. That is what lets the coverage scan below reason about a child
    // that was pruned away, or one the tiling scheme never had.
    boundsForTileCoords(x, y, z, mapProjection) {
        return {
            north: mapProjection.getNorthLatitude(y, z),
            south: mapProjection.getNorthLatitude(y + 1, z),
            west: mapProjection.getLeftLongitude(x, z),
            east: mapProjection.getLeftLongitude(x + 1, z),
        };
    }

    tileBounds(tile, mapProjection) {
        return this.boundsForTileCoords(tile.x, tile.y, tile.z, mapProjection);
    }

    /**
     * How much of this tile's share of the overlay rectangle its descendants
     * already carry.
     *
     * Returns {full, covered}: `full` means every part of the rectangle under
     * this tile is drawn by finer tiles, so the tile itself is dropped;
     * otherwise `covered` lists the child footprints to CLIP OUT of the tile's
     * draped mesh. Clipping is the point — refinement is routinely uneven (one
     * quadrant loaded, three not; one beyond the source's maxZoom), and keeping
     * a partly-refined parent whole would lay a second grid surface under its
     * own children, which is the stacking this whole section exists to stop.
     *
     * The scan walks the four child SLOTS by coordinate rather than the entries
     * of tile.children, because a null entry is ambiguous and the two readings
     * fail in opposite directions. deleteTile() nulls one slot of an ORDINARY
     * quadtree whenever a tile is pruned, and that is a real hole — call it
     * covered and the rectangle loses a patch. But subdivideTile() also nulls
     * slots 2 and 3 of a GoogleCRS84Quad (mapping: 4326) root, which are not
     * missing tiles at all — call those holes and the world-scale root stays
     * draped under every descendant. The slot's own footprint settles it
     * without either special case: a slot the tiling scheme does not have lies
     * outside the rectangle (the 4326 phantoms span [-90, -270]), so it is
     * skipped like any non-overlapping child, while a pruned slot overlaps and
     * is correctly counted as uncovered.
     *
     * Memoized per pass; without that the recursion is exponential in depth.
     */
    overlayCoverage(tile, mapProjection, memo) {
        const cached = memo.coverage.get(tile);
        if (cached !== undefined) return cached;

        const result = {full: false, covered: []};
        memo.coverage.set(tile, result);
        if (!tile.children) return result;

        let anyOverlapping = false;
        let anyUncovered = false;
        for (let i = 0; i < 4; i++) {
            // subdivideTile's order: [(x,y), (x+1,y), (x,y+1), (x+1,y+1)] doubled.
            const bounds = this.boundsForTileCoords(
                tile.x * 2 + (i & 1), tile.y * 2 + (i >> 1), tile.z + 1, mapProjection);
            if (!this.tilesOverlap(bounds.north, bounds.south, bounds.east, bounds.west)) continue;
            anyOverlapping = true;
            const child = tile.children[i];
            if (child && this.subtreeCoversOverlay(child, mapProjection, memo)) {
                result.covered.push({key: child.key(), ...bounds});
            } else {
                anyUncovered = true;
            }
        }
        result.full = anyOverlapping && !anyUncovered;
        if (result.full) result.covered.length = 0;   // nothing to clip; the tile is dropped
        return result;
    }

    // True if this tile, or anything below it, covers its share of the rectangle.
    subtreeCoversOverlay(tile, mapProjection, memo) {
        const cached = memo.covers.get(tile);
        if (cached !== undefined) return cached;
        memo.covers.set(tile, false);                 // cycle guard; trees are acyclic, but cheap
        const covers = this.tileIsDrapable(tile)
            || this.overlayCoverage(tile, mapProjection, memo).full;
        memo.covers.set(tile, covers);
        return covers;
    }

    // Scratch for one pass of the recursion above.
    newCoverageMemo() {
        return {coverage: new Map(), covers: new Map()};
    }

    // The cut itself: which tiles the overlay draws, and which part of each.
    // Returns null when the tile contributes nothing.
    overlayCutFor(tile, mapProjection, memo) {
        if (!this.tileIsDrapable(tile)) return null;
        const coverage = this.overlayCoverage(tile, mapProjection, memo);
        if (coverage.full) return null;
        return coverage.covered;
    }

    // Bring one tile's overlay mesh in line with the cut. Returns true when
    // something actually changed.
    //
    // A tile that drops out of the cut keeps its mesh with a zero mask instead
    // of being disposed: visibility flips are frequent while the tile set
    // churns and rebuilding the draped mesh dominates profiles. The clipped-out
    // quadrants are baked into the geometry, though, so a change THERE has to
    // rebuild — clipSignature is what detects it.
    applyOverlayTileCut(tile, mapProjection, memo) {
        if (!this.tileOverlapsOverlay(tile, mapProjection)) return false;
        const covered = this.overlayCutFor(tile, mapProjection, memo);
        const wanted = covered ? this.overlayLayers() : 0;
        const signature = covered ? covered.map(c => c.key).sort().join(",") : null;
        const entry = this.overlayTileMeshes.get(tile.key());

        if (!entry) {
            if (!covered) return false;
            this.createOverlayTileFromTerrainTile(tile, mapProjection, wanted, covered);
            return true;
        }

        if (covered && entry.clipSignature !== signature) {
            this.createOverlayTileFromTerrainTile(tile, mapProjection, wanted, covered);
            return true;
        }

        let changed = false;
        if (entry.mesh && entry.mesh.layers.mask !== wanted) {
            entry.mesh.layers.mask = wanted;
            changed = true;
        }
        if (entry.skirtMesh && entry.skirtMesh.layers.mask !== wanted) {
            entry.skirtMesh.layers.mask = wanted;
            changed = true;
        }
        return changed;
    }

    // One tile changed, so the coarser tiles above it may now have more (or
    // less) of the rectangle left to cover. Walk the whole ancestor chain.
    refreshOverlayTileAndAncestors(tile, mapProjection) {
        const memo = this.newCoverageMemo();
        let changed = this.applyOverlayTileCut(tile, mapProjection, memo);
        for (let p = tile.parent; p; p = p.parent) {
            if (this.applyOverlayTileCut(p, mapProjection, memo)) changed = true;
        }
        return changed;
    }
    
    latLonToUV(lat, lon) {
        if (this.freeTransform && this.corners) {
            return this.inverseHomography(lat, lon, this.corners);
        }
        
        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;

        let relLat = lat - centerLat;
        let relLon = lon - centerLon;

        if (this.rotation !== 0) {
            const centerECEF = LLAToECEF(centerLat, centerLon, 0);
            const pos = LLAToECEF(lat, lon, 0);
            const offset = pos.clone().sub(centerECEF);

            const up = getLocalUpVector(centerECEF);
            const rotationRad = radians(-this.rotation);
            const rotatedOffset = offset.clone().applyAxisAngle(up, rotationRad);
            const rotatedPos = centerECEF.clone().add(rotatedOffset);

            const rotatedLLA = ECEFToLLAVD_radii(rotatedPos);
            relLat = rotatedLLA.x - centerLat;
            relLon = rotatedLLA.y - centerLon;
        }

        const latRange = this.north - this.south;
        const lonRange = this.east - this.west;

        const u = (relLon / lonRange) + 0.5;
        const v = 1.0 - ((relLat / latRange) + 0.5);

        return {u, v};
    }
    
    /**
     * Computes the inverse homography matrix for perspective-correct texture mapping.
     *
     * A homography (projective transformation) is a 3x3 matrix that maps points between
     * two planes. Unlike bilinear interpolation, homography preserves straight lines and
     * produces perspective-correct results - this is what users expect from "Free Transform"
     * tools like in Photoshop.
     *
     * The forward homography H maps UV coordinates (unit square) to lat/lon coordinates:
     *   [x']   [a b c]   [u]
     *   [y'] = [d e f] * [v]
     *   [w']   [g h 1]   [1]
     *
     *   lon = x'/w',  lat = y'/w'
     *
     * This function computes H from the 4-point correspondence, then inverts it to get H^-1
     * which maps lat/lon back to UV coordinates.
     *
     * Corner correspondence (UV -> lat/lon):
     *   (0,0) -> corners[0] (NW)
     *   (1,0) -> corners[1] (NE)
     *   (1,1) -> corners[2] (SE)
     *   (0,1) -> corners[3] (SW)
     *
     * @param {Array} corners - Array of 4 corner objects with {lat, lon} properties
     * @returns {Object|null} Inverse homography matrix elements, or null if degenerate
     */
    computeInverseHomography(corners) {
        // Source points (UV space): unit square
        // (0,0), (1,0), (1,1), (0,1)

        // Destination points (lat/lon space): corners
        // corners[0]=NW, corners[1]=NE, corners[2]=SE, corners[3]=SW
        const x0 = corners[0].lon, y0 = corners[0].lat;
        const x1 = corners[1].lon, y1 = corners[1].lat;
        const x2 = corners[2].lon, y2 = corners[2].lat;
        const x3 = corners[3].lon, y3 = corners[3].lat;

        // Compute the forward homography H that maps UV to lat/lon
        // Using the standard 4-point homography computation
        const dx1 = x1 - x2, dy1 = y1 - y2;
        const dx2 = x3 - x2, dy2 = y3 - y2;
        const sx = x0 - x1 + x2 - x3;
        const sy = y0 - y1 + y2 - y3;

        const denom = dx1 * dy2 - dx2 * dy1;
        if (Math.abs(denom) < 1e-10) {
            // Degenerate case - fall back to affine
            return null;
        }

        const g = (sx * dy2 - sy * dx2) / denom;
        const h = (dx1 * sy - dy1 * sx) / denom;

        const a = x1 - x0 + g * x1;
        const b = x3 - x0 + h * x3;
        const c = x0;
        const d = y1 - y0 + g * y1;
        const e = y3 - y0 + h * y3;
        const f = y0;
        // g and h already computed, i = 1

        // Forward homography H maps (u,v) to (x,y):
        // x = (a*u + b*v + c) / (g*u + h*v + 1)
        // y = (d*u + e*v + f) / (g*u + h*v + 1)

        // Compute inverse homography H^-1
        // H = [a b c; d e f; g h 1]
        // H^-1 = adjugate(H) / det(H)

        const det = a * (e - f * h) - b * (d - f * g) + c * (d * h - e * g);
        if (Math.abs(det) < 1e-15) {
            return null;
        }

        // Adjugate matrix elements (for inverse)
        const ai = (e - f * h) / det;
        const bi = (c * h - b) / det;
        const ci = (b * f - c * e) / det;
        const di = (f * g - d) / det;
        const ei = (a - c * g) / det;
        const fi = (c * d - a * f) / det;
        const gi = (d * h - e * g) / det;
        const hi = (b * g - a * h) / det;
        const ii = (a * e - b * d) / det;

        return {ai, bi, ci, di, ei, fi, gi, hi, ii};
    }

    /**
     * Maps a lat/lon coordinate to UV texture coordinates using inverse homography.
     *
     * This provides perspective-correct texture mapping for arbitrary quadrilaterals,
     * producing results similar to Photoshop's "Free Transform" tool. The homography
     * matrix is cached for performance and automatically invalidated when corners change.
     *
     * The transformation uses homogeneous coordinates:
     *   u' = ai*lon + bi*lat + ci
     *   v' = di*lon + ei*lat + fi
     *   w' = gi*lon + hi*lat + ii
     *
     *   u = u'/w',  v = v'/w'
     *
     * Key differences from bilinear interpolation:
     * - Bilinear: Texture stretches/compresses based on edge lengths (trapezoid effect)
     * - Homography: Texture appears as if viewing a flat plane in perspective
     *
     * @param {number} lat - Latitude of the point to map
     * @param {number} lon - Longitude of the point to map
     * @param {Array} corners - Array of 4 corner objects with {lat, lon} properties
     * @returns {Object} UV coordinates {u, v} where 0-1 is inside the quad
     */
    inverseHomography(lat, lon, corners) {
        // Use cached homography if available, otherwise compute it
        if (!this._cachedHomography || this._cachedHomographyCorners !== corners) {
            this._cachedHomography = this.computeInverseHomography(corners);
            this._cachedHomographyCorners = corners;
        }

        const H = this._cachedHomography;
        if (!H) {
            // Fallback to simple linear interpolation for degenerate cases
            return {u: 0.5, v: 0.5};
        }

        // Apply inverse homography: (x,y) -> (u,v)
        // u' = ai*x + bi*y + ci
        // v' = di*x + ei*y + fi
        // w' = gi*x + hi*y + ii
        // u = u'/w', v = v'/w'

        const x = lon, y = lat;
        const up = H.ai * x + H.bi * y + H.ci;
        const vp = H.di * x + H.ei * y + H.fi;
        const wp = H.gi * x + H.hi * y + H.ii;

        if (Math.abs(wp) < 1e-10) {
            return {u: -999, v: -999};
        }

        return {u: up / wp, v: vp / wp};
    }
    
    updateGroupPosition() {
        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;
        const centerECEF = LLAToECEF(centerLat, centerLon, 0);
        const groundCenter = getPointBelow(centerECEF);
        this.group.position.copy(groundCenter);
    }
    
    overlayLayers() {
        return this.mainOnly ? LAYER.MASK_HELPERS : OVERLAY_TILE_LAYERS;
    }

    // The elevation event can precede the imagery. Static tiles may never
    // change visibility again, so include them once tile.loaded is true.
    terrainLoadedCallback() {
        if (this.altitude > 0) return;
        if (!this.visible) { this._overlayDirty = true; return; }
        this.syncOverlayTiles();
    }

    updateSurface() {
        const mat = this.overlayMaterial;
        const u = mat?.uniforms;
        if (!u?.surfaceSize) return; // grid and region have their own materials
        // Multiply the illuminated ground by the map, preserving cast shadows.
        // Three's multiply blend needs premultiplied RGB for partial opacity
        // and feathered edges. Elevated imagery still uses ordinary alpha.
        const multiply = this.multiply && this.altitude <= 0;
        if (mat.premultipliedAlpha !== multiply) {
            mat.blending = multiply ? MultiplyBlending : NormalBlending;
            mat.premultipliedAlpha = multiply;
            mat.needsUpdate = true;
        }
        const enable = !!(this.imageRegion || this.concrete || this.edgeFeather);
        if (enable !== !!mat.defines.SURFACE_DETAIL) {
            if (enable) mat.defines.SURFACE_DETAIL = 1;
            else delete mat.defines.SURFACE_DETAIL;
            mat.needsUpdate = true;
        }
        if (!enable) return;
        const [tl,tr,,bl] = this.getCornerLLAs().map(p=>LLAToECEF(p.lat,p.lon,0));
        u.surfaceSize.value.set(tl.distanceTo(tr),tl.distanceTo(bl));
        u.edgeFeather.value = this.edgeFeather;
        u.slabSize.value = this.concrete ? this.slabSize : 0;
        setRenderOne(true);
    }

    buildMesh() {
        this.updateSurface();
        this.disposeTileMeshes();
        this.disposeFlatMesh();

        if (this.altitude > 0) {
            this.buildFlatMesh();
            setRenderOne(true);
            return;
        }

        this.updateGroupPosition();
        this.drapeVersion++;
        this.syncOverlayTiles();
        setRenderOne(true);
    }

    getDesiredOverlayTiles() {
        const terrainMap = this.getTerrainMap();
        if (!terrainMap || terrainMap.raster) return new Map();

        const mapProjection = terrainMap.options?.mapProjection;
        if (!mapProjection) return new Map();

        const desired = new Map();
        const memo = this.newCoverageMemo();
        terrainMap.forEachTile((tile) => {
            if (!this.tileOverlapsOverlay(tile, mapProjection)) return;
            const covered = this.overlayCutFor(tile, mapProjection, memo);
            if (!covered) return;
            desired.set(tile.key(), { tile, layerMask: this.overlayLayers(), covered });
        });

        return desired;
    }

    syncOverlayTiles() {
        if (this.altitude > 0) return;

        const terrainMap = this.getTerrainMap();
        if (!terrainMap) return;
        if (terrainMap.raster) {
            this.syncRasterDrapes();
            return;
        }

        const mapProjection = terrainMap.options?.mapProjection;
        if (!mapProjection) return;

        const desired = this.getDesiredOverlayTiles();

        for (const key of [...this.overlayTileMeshes.keys()]) {
            if (!desired.has(key)) {
                this.disposeTileMesh(key);
            }
        }

        for (const [key, { tile, layerMask, covered }] of desired) {
            const existing = this.overlayTileMeshes.get(key);
            const signature = covered.map(c => c.key).sort().join(",");
            // The clipped-out quadrants are baked into the geometry, so a tile
            // whose covered set moved has to be rebuilt, not just re-masked.
            if (existing && existing.clipSignature === signature) {
                if (existing.mesh) existing.mesh.layers.mask = layerMask;
                if (existing.skirtMesh) existing.skirtMesh.layers.mask = layerMask;
            } else {
                this.createOverlayTileFromTerrainTile(tile, mapProjection, layerMask, covered);
            }
        }

        setRenderOne(true);
    }

    // Per-view raster terrain (ViewRasterMap) gives each view its own tile meshes, and
    // shows them only while that view draws. Each tile mesh under the overlay gets a
    // draped copy as its child, so the overlay is drawn in the same views and at the
    // same detail as the ground. Runs every frame from update(); a tile is draped once
    // per drapeVersion, which buildMesh() increments.
    syncRasterDrapes() {
        const raster = this.getTerrainMap()?.raster;
        if (!raster && !this.rasterDrapes.size) return;
        const current = new Set(raster?.views.values());
        for (const [mesh, entry] of this.rasterDrapes) {
            if (!current.has(entry.tiles)) this.disposeRasterDrape(mesh);
        }
        const show = this.showRasterDrapes();
        let changed = false;
        for (const tiles of current) {
            if (!this.rasterDrapeListeners.has(tiles)) {
                // A tile can become visible during a view's draw, after this update.
                // Drape it then, so a refined tile is never drawn for a frame without it.
                const listeners = {
                    "dispose-model": ({scene}) => this.disposeRasterDrape(scene),
                    "tile-visibility-change": ({tile, visible}) => {
                        if (visible && this.showRasterDrapes()) this.drapeRasterTile(tiles, tile);
                    },
                };
                for (const [type, listener] of Object.entries(listeners)) tiles.addEventListener(type, listener);
                this.rasterDrapeListeners.set(tiles, listeners);
            }
            if (!show) continue;
            for (const tile of tiles.visibleTiles) changed = this.drapeRasterTile(tiles, tile) || changed;
        }
        for (const [mesh, {drape}] of this.rasterDrapes) {
            if (!drape) continue;
            if (drape.visible !== show) {
                drape.visible = show;
                changed = true;
            }
            drape.material = this.overlayMaterial;
            // The scene does not update world matrices by itself; the tile set
            // keeps its meshes' matrices current, so follow the tile mesh.
            drape.matrixWorld.copy(mesh.matrixWorld);
        }
        if (changed) setRenderOne(true);
    }

    showRasterDrapes() {
        return this.altitude <= 0 && this.visible && !!this.overlayMaterial;
    }

    // Drape one raster tile, unless it already has the current drape. True when a drape was made.
    drapeRasterTile(tiles, tile) {
        const mesh = tile.engineData.scene;
        const region = tile.boundingVolume.region;
        if (!mesh?.geometry || !region || this.rasterDrapes.get(mesh)?.version === this.drapeVersion) return false;
        this.disposeRasterDrape(mesh);
        const overlaps = this.tilesOverlap(degrees(region[3]), degrees(region[1]), degrees(region[2]), degrees(region[0]));
        this.rasterDrapes.set(mesh, {tiles, version: this.drapeVersion, drape: overlaps ? this.createRasterDrape(mesh) : null});
        return overlaps;
    }

    createRasterDrape(mesh) {
        const source = mesh.geometry;
        const position = source.attributes.position;
        const uvs = new Float32Array(position.count * 2);
        mesh.updateWorldMatrix(true, false);
        const world = new Vector3();
        for (let i = 0; i < position.count; i++) {
            world.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
            const lla = ECEFToLLAVD_radii(world);
            const {u, v} = this.latLonToUV(lla.x, lla.y);
            uvs[i * 2] = u;
            uvs[i * 2 + 1] = v;
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', position.clone());
        if (source.attributes.normal) geometry.setAttribute('normal', source.attributes.normal.clone());
        geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
        if (source.index) geometry.setIndex(source.index.clone());
        if (source.boundingSphere) geometry.boundingSphere = source.boundingSphere.clone();
        const drape = new Mesh(geometry, this.overlayMaterial);
        drape.matrixAutoUpdate = false;
        drape.matrixWorld.copy(mesh.matrixWorld);
        drape.layers.mask = this.mainOnly ? (mesh.layers.mask & LAYER.MASK_MAINRENDER ? LAYER.MASK_HELPERS : 0) : mesh.layers.mask;
        drape.userData.ignoreContextMenu = true;  // Allow right-clicks to pass through to ground
        drape.userData.thermal = false;
        mesh.add(drape);
        return drape;
    }

    disposeRasterDrape(mesh) {
        const entry = this.rasterDrapes.get(mesh);
        if (!entry) return;
        if (entry.drape) {
            mesh.remove(entry.drape);
            entry.drape.geometry.dispose();
        }
        this.rasterDrapes.delete(mesh);
    }

    disposeRasterDrapes() {
        for (const mesh of [...this.rasterDrapes.keys()]) this.disposeRasterDrape(mesh);
        for (const tiles of this.getTerrainMap()?.raster?.views.values() ?? []) {
            const listeners = this.rasterDrapeListeners.get(tiles) ?? {};
            for (const [type, listener] of Object.entries(listeners)) tiles.removeEventListener(type, listener);
        }
        this.rasterDrapeListeners = new WeakMap();
    }

    disposeFlatMesh() {
        if (this.flatMesh) {
            this.group.remove(this.flatMesh);
            if (this.flatMesh.geometry) this.flatMesh.geometry.dispose();
            this.flatMesh = null;
        }
    }
    
    buildFlatMesh() {
        const altitudeMeters = this.altitude * scaleF2M;
        
        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;
        const centerECEF = LLAToECEF(centerLat, centerLon, altitudeMeters);
        this.group.position.copy(centerECEF);
        const geometry = this.createFlatGeometry(centerECEF, altitudeMeters);
        this.flatMesh = new Mesh(geometry, this.overlayMaterial);
        this.flatMesh.layers.mask = this.overlayLayers();
        this.flatMesh.frustumCulled = false;
        this.flatMesh.userData.ignoreContextMenu = true;
        this.group.add(this.flatMesh);
    }

    // Script overlays use the same geographic footprint even when the
    // ordinary drape is hidden or terrain tiles are still streaming.
    createFlatGeometry(centerECEF, altitudeMeters) {
        const segments = 100;
        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;
        const positions = [];
        const uvs = [];
        const indices = [];
        
        const cornerLLAs = this.getCornerLLAs();
        
        for (let j = 0; j <= segments; j++) {
            for (let i = 0; i <= segments; i++) {
                const u = i / segments;
                const v = j / segments;
                
                let lat, lon;
                if (this.freeTransform && this.corners) {
                    const lat0 = cornerLLAs[0].lat * (1 - u) + cornerLLAs[1].lat * u;
                    const lat1 = cornerLLAs[3].lat * (1 - u) + cornerLLAs[2].lat * u;
                    lat = lat0 * (1 - v) + lat1 * v;
                    
                    const lon0 = cornerLLAs[0].lon * (1 - u) + cornerLLAs[1].lon * u;
                    const lon1 = cornerLLAs[3].lon * (1 - u) + cornerLLAs[2].lon * u;
                    lon = lon0 * (1 - v) + lon1 * v;
                } else {
                    lat = this.south + (this.north - this.south) * (1 - v);
                    lon = this.west + (this.east - this.west) * u;
                    
                    if (this.rotation !== 0) {
                        const relLat = lat - centerLat;
                        const relLon = lon - centerLon;
                        const cos = Math.cos(radians(this.rotation));
                        const sin = Math.sin(radians(this.rotation));
                        lat = centerLat + relLat * cos - relLon * sin;
                        lon = centerLon + relLat * sin + relLon * cos;
                    }
                }
                
                const pos = LLAToECEF(lat, lon, altitudeMeters);
                positions.push(pos.x - centerECEF.x, pos.y - centerECEF.y, pos.z - centerECEF.z);
                uvs.push(u, v);
            }
        }
        
        for (let j = 0; j < segments; j++) {
            for (let i = 0; i < segments; i++) {
                const a = j * (segments + 1) + i;
                const b = a + 1;
                const c = a + (segments + 1);
                const d = c + 1;
                indices.push(a, c, b);
                indices.push(b, c, d);
            }
        }
        
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        return geometry;
    }
    
    /**
     * `covered` is the list of child footprints that finer tiles already draw
     * (see overlayCoverage). Triangles falling inside them are dropped, so a
     * partly-refined parent fills only the gaps its children left instead of
     * laying a second grid surface under them.
     */
    createOverlayTileFromTerrainTile(tile, mapProjection, layerMask, covered = []) {
        const tileKey = tile.key();
        
        this.disposeTileMesh(tileKey);
        
        const sourceGeometry = tile.mesh.geometry;
        const sourcePositions = sourceGeometry.attributes.position.array;
        const sourceIndex = sourceGeometry.index ? sourceGeometry.index.array : null;
        const tilePosition = tile.mesh.position;
        const groupPosition = this.group.position;
        
        const segments = Globals.settings.tileSegments ?? 64;
        const vertexCount = sourcePositions.length / 3;
        const newPositions = new Float32Array(sourcePositions.length);
        const newUVs = new Float32Array(vertexCount * 2);
        // Kept only when there is clipping to do: the test is per triangle, on
        // the centroid, so it needs each vertex's lat/lon back.
        const vertexLat = covered.length > 0 ? new Float64Array(vertexCount) : null;
        const vertexLon = covered.length > 0 ? new Float64Array(vertexCount) : null;
        
        for (let i = 0; i < vertexCount; i++) {
            const x = sourcePositions[i * 3];
            const y = sourcePositions[i * 3 + 1];
            const z = sourcePositions[i * 3 + 2];
            
            const worldX = x + tilePosition.x;
            const worldY = y + tilePosition.y;
            const worldZ = z + tilePosition.z;
            
            newPositions[i * 3] = worldX - groupPosition.x;
            newPositions[i * 3 + 1] = worldY - groupPosition.y;
            newPositions[i * 3 + 2] = worldZ - groupPosition.z;
            
            const worldPos = new Vector3(worldX, worldY, worldZ);
            
            const lla = ECEFToLLAVD_radii(worldPos);
            const {u, v} = this.latLonToUV(lla.x, lla.y);
            
            newUVs[i * 2] = u;
            newUVs[i * 2 + 1] = v;

            if (vertexLat) {
                vertexLat[i] = lla.x;
                vertexLon[i] = lla.y;
            }
        }
        
        const overlayGeometry = new BufferGeometry();
        overlayGeometry.setAttribute('position', new Float32BufferAttribute(newPositions, 3));
        overlayGeometry.setAttribute('uv', new Float32BufferAttribute(newUVs, 2));
        
        if (sourceIndex) {
            overlayGeometry.setIndex(vertexLat
                ? this.clipIndicesToUncovered(sourceIndex, vertexLat, vertexLon, covered)
                : Array.from(sourceIndex));
        }
        
        overlayGeometry.computeVertexNormals();
        
        const overlayMesh = new Mesh(overlayGeometry, this.overlayMaterial);
        overlayMesh.layers.mask = layerMask;
        overlayMesh.frustumCulled = false;
        overlayMesh.userData.ignoreContextMenu = true;  // Allow right-clicks to pass through to ground

        this.group.add(overlayMesh);
        
        // A clipped tile is by definition butted against finer tiles that cover
        // the rest of it, so there is no LOD crack for a skirt to hide — and its
        // perimeter no longer matches the geometry that is left.
        // Adjacent skirts share the perimeter. Multiplying both copies over
        // an already textured surface creates dark seams along tile edges.
        const skirtMesh = covered.length > 0 || this.multiply
            ? null
            : this.createSkirtMesh(newPositions, newUVs, segments, tile, layerMask);
        if (skirtMesh) {
            this.group.add(skirtMesh);
        }
        
        this.overlayTileMeshes.set(tileKey, {
            tile,
            mesh: overlayMesh,
            skirtMesh,
            clipSignature: covered.map(c => c.key).sort().join(","),
        });
    }

    // Drop every triangle whose centroid falls inside an already-covered child.
    // Centroid rather than any-vertex: quadrant edges land exactly on the tile's
    // vertex lattice, so a triangle is wholly inside one quadrant and the test
    // never splits one.
    clipIndicesToUncovered(sourceIndex, vertexLat, vertexLon, covered) {
        const kept = [];
        for (let t = 0; t + 2 < sourceIndex.length; t += 3) {
            const a = sourceIndex[t], b = sourceIndex[t + 1], c = sourceIndex[t + 2];
            const lat = (vertexLat[a] + vertexLat[b] + vertexLat[c]) / 3;
            const lon = (vertexLon[a] + vertexLon[b] + vertexLon[c]) / 3;
            let inside = false;
            for (const q of covered) {
                if (lat <= q.north && lat >= q.south && lon >= q.west && lon <= q.east) {
                    inside = true;
                    break;
                }
            }
            if (!inside) kept.push(a, b, c);
        }
        return kept;
    }
    
    createSkirtMesh(positions, uvs, segments, tile, layerMask) {
        const tileNorth = tile.map.options.mapProjection.getNorthLatitude(tile.y, tile.z);
        const tileSouth = tile.map.options.mapProjection.getNorthLatitude(tile.y + 1, tile.z);
        const tileWest = tile.map.options.mapProjection.getLeftLongitude(tile.x, tile.z);
        const tileEast = tile.map.options.mapProjection.getLeftLongitude(tile.x + 1, tile.z);
        const centerLat = (tileNorth + tileSouth) / 2;
        const centerLon = (tileWest + tileEast) / 2;
        const centerPosition = LLAToECEF(centerLat, centerLon, 0);
        const downVector = getLocalDownVector(centerPosition);

        // The skirt exists only to hide the crack against a neighbouring tile
        // at a coarser LOD, so it should be a fraction of the tile. tile.size is
        // the map's base tile size and is never halved on subdivision, so using
        // it dropped every skirt 28 km whatever the zoom — a wall of grid lines
        // hanging under a 30 m tile. Measure the tile's real span instead.
        const tileSpan = LLAToECEF(tileNorth, centerLon, 0)
            .distanceTo(LLAToECEF(tileSouth, centerLon, 0));
        const skirtDepth = tileSpan * 0.1;
        
        const skirtVertices = [];
        const skirtUvs = [];
        const skirtIndices = [];
        
        const getVertexIndex = (x, y) => (y * (segments + 1) + x);
        
        const edges = [
            {start: [0, 0], end: [segments, 0], direction: [1, 0]},
            {start: [segments, 0], end: [segments, segments], direction: [0, 1]},
            {start: [segments, segments], end: [0, segments], direction: [-1, 0]},
            {start: [0, segments], end: [0, 0], direction: [0, -1]}
        ];
        
        let vertexIndex = 0;
        
        for (const edge of edges) {
            const [startX, startY] = edge.start;
            const [endX, endY] = edge.end;
            const [dirX, dirY] = edge.direction;
            const edgeLength = Math.abs(endX - startX) + Math.abs(endY - startY);
            
            for (let i = 0; i <= edgeLength; i++) {
                const x = startX + dirX * i;
                const y = startY + dirY * i;
                const mainIdx = getVertexIndex(x, y);
                
                const mainX = positions[mainIdx * 3];
                const mainY = positions[mainIdx * 3 + 1];
                const mainZ = positions[mainIdx * 3 + 2];
                const mainU = uvs[mainIdx * 2];
                const mainV = uvs[mainIdx * 2 + 1];
                
                skirtVertices.push(mainX, mainY, mainZ);
                skirtUvs.push(mainU, mainV);
                
                skirtVertices.push(
                    mainX + downVector.x * skirtDepth,
                    mainY + downVector.y * skirtDepth,
                    mainZ + downVector.z * skirtDepth
                );
                skirtUvs.push(mainU, mainV);
            }
            
            const edgeStartIdx = vertexIndex;
            for (let i = 0; i < edgeLength; i++) {
                const curr = edgeStartIdx + i * 2;
                const next = curr + 2;
                skirtIndices.push(curr, curr + 1, next);
                skirtIndices.push(curr + 1, next + 1, next);
            }
            
            vertexIndex += (edgeLength + 1) * 2;
        }
        
        if (skirtVertices.length === 0) {
            return null;
        }
        
        const skirtGeometry = new BufferGeometry();
        skirtGeometry.setAttribute('position', new Float32BufferAttribute(skirtVertices, 3));
        skirtGeometry.setAttribute('uv', new Float32BufferAttribute(skirtUvs, 2));
        skirtGeometry.setIndex(skirtIndices);
        skirtGeometry.computeVertexNormals();
        
        const skirtMesh = new Mesh(skirtGeometry, this.overlayMaterial);
        skirtMesh.layers.mask = layerMask;
        skirtMesh.frustumCulled = false;
        skirtMesh.userData.ignoreContextMenu = true;  // Allow right-clicks to pass through to ground

        return skirtMesh;
    }
    
    updateMesh() {
        this._cachedHomography = null; // Invalidate homography cache
        this.buildMesh();
        if (this.editMode) {
            if (!this.lockShape) {
                this.createControlPoints();
            }
            this.updateLockPointHandles();
        }
    }
    
    createHandleMaterial(color) {
        return new MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.8,
            depthTest: true,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1
        });
    }

    createControlPoints() {
        assert(!this.lockShape, "Cannot create control points when shape is locked");
        this.removeControlPoints();

        const corners = this.getCornerPositions();
        const handleGeometry = new SphereGeometry(3, 16, 16);
        const groupPos = this.group.position;

        corners.forEach((pos, index) => {
            const groundPos = getPointBelow(pos);
            const adjustedPos = pointAbove(groundPos, 5);

            const handle = new Mesh(handleGeometry.clone(), this.createHandleMaterial(0xffff00));
            handle.position.copy(adjustedPos).sub(groupPos);
            handle.layers.mask = LAYER.MASK_HELPERS | LAYER.MASK_LOOK;
            handle.userData.cornerIndex = index;
            handle.userData.handleType = 'corner';
            handle.userData.handleRole = 'resize';
            this.group.add(handle);
            this.cornerHandles.push(handle);
        });

        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;
        const centerECEF = LLAToECEF(centerLat, centerLon, 0);

        const northMidECEF = this.freeTransform && this.corners
            ? LLAToECEF((this.corners[0].lat + this.corners[1].lat) / 2, (this.corners[0].lon + this.corners[1].lon) / 2, 0)
            : LLAToECEF(this.north, centerLon, 0);
        let rotHandleECEF = northMidECEF.clone();
        if (!this.freeTransform && this.rotation !== 0) {
            const offset = northMidECEF.clone().sub(centerECEF);
            const up = getLocalUpVector(centerECEF);
            const rotatedOffset = offset.clone().applyAxisAngle(up, radians(this.rotation));
            rotHandleECEF = centerECEF.clone().add(rotatedOffset);
        }

        const toNorthMid = rotHandleECEF.clone().sub(centerECEF);
        const rotHandlePos = centerECEF.clone().add(toNorthMid.multiplyScalar(0.9));
        const adjustedRotHandle = pointAbove(getPointBelow(rotHandlePos), 5);

        this.rotationHandle = new Mesh(handleGeometry.clone(), this.createHandleMaterial(0x00ffff));
        this.rotationHandle.position.copy(adjustedRotHandle).sub(groupPos);
        this.rotationHandle.layers.mask = LAYER.MASK_HELPERS | LAYER.MASK_LOOK;
        this.rotationHandle.userData.handleType = 'rotation';
        this.rotationHandle.userData.handleRole = 'rotate';
        this.group.add(this.rotationHandle);

        handleGeometry.dispose();
    }
    
    removeControlPoints() {
        this.cornerHandles.forEach(handle => {
            this.group.remove(handle);
            handle.geometry.dispose();
            handle.material.dispose();
        });
        this.cornerHandles = [];

        if (this.rotationHandle) {
            this.group.remove(this.rotationHandle);
            this.rotationHandle.geometry.dispose();
            this.rotationHandle.material.dispose();
            this.rotationHandle = null;
        }
        
        this.removeLockPointHandles();
    }
    
    removeLockPointHandles() {
        this.lockPointHandles.forEach(handle => {
            this.group.remove(handle);
            if (handle.geometry) handle.geometry.dispose();
            if (handle.material) handle.material.dispose();
        });
        this.lockPointHandles = [];
    }
    
    updateLockPointHandles() {
        this.removeLockPointHandles();
        if (!this.editMode) return;
        
        const handleGeometry = new SphereGeometry(3, 16, 16);
        const groupPos = this.group.position;
        
        this.lockPoints.forEach((lockPoint, index) => {
            const worldPos = LLAToECEF(lockPoint.worldLLA.lat, lockPoint.worldLLA.lon, 0);
            const groundPos = getPointBelow(worldPos);
            const adjustedPos = pointAbove(groundPos, 5);
            
            const handle = new Mesh(handleGeometry.clone(), this.createHandleMaterial(0xff00ff));
            handle.position.copy(adjustedPos).sub(groupPos);
            handle.layers.mask = LAYER.MASK_HELPERS | LAYER.MASK_LOOK;
            handle.userData.handleType = 'lockPoint';
            handle.userData.lockPointIndex = index;
            this.group.add(handle);
            this.lockPointHandles.push(handle);
        });
        
        handleGeometry.dispose();
    }
    
    setEditMode(enable) {
        if (!enable) getInteractionRouter()?.cancelOwner(this);
        if (this.editMode === enable) return;
        
        this.editMode = enable;
        
        if (enable) {
            Globals.editingOverlay = this;
            this.updateGroupPosition();
            if (!this.lockShape) {
                this.createControlPoints();
            }
            this.updateLockPointHandles();
            CustomManager.showOverlayEditingMenu(this, 100, 100);
        } else {
            if (Globals.editingOverlay === this) {
                Globals.editingOverlay = null;
            }
            this.removeControlPoints();
            
            if (!window._menuBeingDestroyed && CustomManager.overlayEditMenu) {
                CustomManager.overlayEditMenu.destroy();
                CustomManager.overlayEditMenu = null;
            }
        }
        
        if (this.editModeController) {
            this.editModeController.setValue(enable);
        }
        
        setRenderOne(true);
    }
    
    setupEventListeners() {
        this.unregisterInteraction = registerEditorInteraction(this, {
            pick: e => {
                const handle = this.getHandleAtMouse(e.clientX, e.clientY);
                if (handle) return {handle: handle.mesh};
                const body = this.getOverlayAtMouse(e.clientX, e.clientY);
                return body ? {priority: 40, distance: body.distance} : null;
            },
            contextMenu: e => this.onContextMenu(e),
        });

        // While the overlay is hidden we skip every per-tile event response
        // and just mark _overlayDirty. show(true) does a full buildMesh().
        // Without this, dragging a target with X held thrashes through
        // tileVisibilityChanged / tileChanged events as the terrain quad-tree
        // re-subdivides, and each one calls createOverlayTileFromTerrainTile
        // (very expensive) even though nothing is on screen to render.
        this.onOverlayTerrainLoaded = () => {
            if (!this.visible) { this._overlayDirty = true; return; }
            this.updateMesh();
        };
        EventManager.addEventListener("terrainLoaded",this.onOverlayTerrainLoaded);

        this.onTileVisibilityChangedBound = this.onTileVisibilityChanged.bind(this);
        this.onTileChangedBound = this.onTileChanged.bind(this);

        EventManager.addEventListener("tileVisibilityChanged", this.onTileVisibilityChangedBound);
        EventManager.addEventListener("tileChanged", this.onTileChangedBound);
    }

    show(visible = true) {
        const wasVisible = this.visible;
        super.show(visible);
        if (visible && !wasVisible && this._overlayDirty) {
            this._overlayDirty = false;
            // Drops any stale tile meshes built before we went hidden and
            // rebuilds against the current terrain quad-tree state.
            this.buildMesh();
        }
    }
    
    getTerrainMap() {
        if (!NodeMan.exists("TerrainModel")) return null;
        const terrainNode = NodeMan.get("TerrainModel");
        if (!terrainNode.maps || !terrainNode.UI) return null;
        return terrainNode.maps[terrainNode.UI.mapType]?.map || null;
    }
    
    getMapProjection() {
        const terrainMap = this.getTerrainMap();
        if (!terrainMap) return null;
        return terrainMap.options?.mapProjection;
    }
    
    tileOverlapsOverlay(tile, mapProjection) {
        const b = this.tileBounds(tile, mapProjection);
        return this.tilesOverlap(b.north, b.south, b.east, b.west);
    }

    update(f) {
        super.update(f);
        this.dropPrunedTileMeshes();
        this.syncRasterDrapes();
    }

    /**
     * Drop copies of tiles the terrain has pruned away.
     *
     * deleteTile() removes a tile and bumps the map's _tileEpoch, but it emits
     * no event — so nothing above would tell us. Left alone, a prune (ordinary
     * inactive-tile pruning, or the GPU Memory Monitor's circuit breaker) would
     * leave our copied meshes drawn from geometry that no longer exists, still
     * holding the very GPU memory the prune set out to reclaim.
     *
     * The epoch is the signal ExportFrameSettler already watches for this. Cost
     * is one integer compare per frame; the membership scan runs only when the
     * epoch moves, and the re-sync only when a tile we actually drew has gone.
     */
    dropPrunedTileMeshes() {
        if (this.altitude > 0) return;
        const terrainMap = this.getTerrainMap();
        if (!terrainMap) return;
        // Raster terrain has no shared tile tree; syncRasterDrapes handles it.
        if (terrainMap.raster) {
            if (this.overlayTileMeshes.size) this.disposeTileMeshes();
            return;
        }

        const epoch = terrainMap._tileEpoch || 0;
        if (terrainMap === this._prunedWatchMap && epoch === this._prunedWatchEpoch) return;
        this._prunedWatchMap = terrainMap;
        this._prunedWatchEpoch = epoch;

        let pruned = false;
        for (const [key, entry] of this.overlayTileMeshes) {
            if (!entry.tile || terrainMap.allTiles.has(entry.tile)) continue;
            this.disposeTileMesh(key);
            pruned = true;
        }
        if (!pruned) return;

        if (!this.visible) { this._overlayDirty = true; return; }
        // The tile that went may have been the only cover for part of the
        // rectangle, and its parent may now owe that patch, so re-derive the
        // whole cut rather than just deleting a mesh and leaving a hole.
        this.syncOverlayTiles();
    }

    onTileVisibilityChanged({tile, oldMask, newMask}) {
        if (this.altitude > 0) return;
        if (!this.visible) { this._overlayDirty = true; return; }
        const terrainMap = this.getTerrainMap();
        if (!terrainMap || tile.map !== terrainMap) return;

        const mapProjection = terrainMap.options?.mapProjection;
        if (!mapProjection) return;
        if (!this.tileOverlapsOverlay(tile, mapProjection)) return;

        // newMask is deliberately not used directly: what this tile owes the
        // overlay is its mask minus whatever finer tiles already cover, and the
        // flip changes that answer for its ancestors too. Only re-arm the render
        // loop when something actually changed.
        if (this.refreshOverlayTileAndAncestors(tile, mapProjection)) setRenderOne(true);
    }
    
    onTileChanged(tile) {
        if (this.altitude > 0) return;
        if (!this.visible) { this._overlayDirty = true; return; }
        const terrainMap = this.getTerrainMap();
        if (!terrainMap || tile.map !== terrainMap) return;
        const mapProjection = terrainMap.options?.mapProjection;
        if (!mapProjection) return;
        if (!this.tileOverlapsOverlay(tile, mapProjection)) return;

        // The source geometry really changed, so this one is rebuilt rather
        // than re-masked; the ancestors above it only need re-masking.
        this.disposeTileMesh(tile.key());
        this.refreshOverlayTileAndAncestors(tile, mapProjection);

        setRenderOne(true);
    }
    
    
    createGUIFolder() {
        this.guiFolder = guiMenus.objects.addFolder(`Overlay: ${this.name}`)
            .tooltip(t("groundOverlay.folder.tooltip"));
        
        addNameControl(this.guiFolder, this, {prefix: "Overlay"}).keepLiveWhenFolderOff();

        this.guiFolder.add(this, 'visible').name(t("groundOverlay.visible.label")).tooltip(t("groundOverlay.visible.tooltip")).onChange((value) => {
            this.show(value);
            setRenderOne(true);
        }).onFinishChange(() => { CustomManager.saveGlobalSettings(true); }).asFolderToggle();

        const editModeData = {editMode: this.editMode};
        this.editModeController = this.guiFolder.add(editModeData, 'editMode').name(t("groundOverlay.editMode.label")).tooltip(t("groundOverlay.editMode.tooltip")).onChange((value) => {
            this.setEditMode(value);
        });

        this.guiFolder.add(this, 'lockShape').name(t("groundOverlay.lockShape.label")).tooltip(t("groundOverlay.lockShape.tooltip")).onChange(() => {
            if (this.editMode) {
                if (this.lockShape) {
                    this.removeControlPoints();
                } else {
                    this.createControlPoints();
                }
                setRenderOne(true);
            }
        });

        this.guiFolder.add(this, 'freeTransform').name(t("groundOverlay.freeTransform.label")).tooltip(t("groundOverlay.freeTransform.tooltip")).onChange(() => {
            if (this.freeTransform) {
                this.corners = this.getCornerLLAs();
                this.rotation = 0;
            } else {
                this.corners = null;
            }
            this.updateMesh();
        });

        this.guiFolder.add(this, 'showBorder').name(t("groundOverlay.showBorder.label")).tooltip(t("groundOverlay.showBorder.tooltip")).onChange(() => {
            if (this.showBorder) {
                this.showHighlightBorder();
            } else {
                this.hideHighlightBorder();
            }
        });

        const propsFolder = this.guiFolder.addFolder(t("groundOverlay.properties.label")).close()
            .tooltip(t("groundOverlay.properties.tooltip"));
        propsFolder.add(this,"mainOnly").name(t("groundOverlay.mainOnly.label")).onChange(()=>this.buildMesh());
        propsFolder.add(this,"multiply").name(t("groundOverlay.multiply.label")).onChange(()=>{
            this.buildMesh();
            setRenderOne(true);
        });
        propsFolder.add(this,"edgeFeather",0,.5,.01).name(t("groundOverlay.edgeFeather.label")).onChange(()=>{
            this.updateSurface();
            setRenderOne(true);
        });
        propsFolder.add(this,"concrete").name(t("groundOverlay.concrete.label")).onChange(value=>{
            sizeControl.show(value);
            this.updateSurface();
            setRenderOne(true);
        });
        const sizeControl = propsFolder.add(this,"slabSize",.25,30,.05).name(t("groundOverlay.slabSize.label"))
            .onChange(()=>this.updateSurface());
        sizeControl.show(this.concrete);

        allowOverlayImage(propsFolder.add(this, 'imageURL')).name(t("groundOverlay.imageURL.label")).tooltip(t("groundOverlay.imageURL.tooltip")).onChange(() => {
            this.loadTexture();
        });

        propsFolder.add({rehost: () => this.showRehostDialog()}, 'rehost').name(t("groundOverlay.rehostLocalImage.label")).tooltip(t("groundOverlay.rehostLocalImage.tooltip"));

        propsFolder.add(this, 'north', -90, 90, 0.0001).name(t("groundOverlay.north.label")).tooltip(t("groundOverlay.north.tooltip")).onChange(() => {
            this.updateMesh();
        });

        propsFolder.add(this, 'south', -90, 90, 0.0001).name(t("groundOverlay.south.label")).tooltip(t("groundOverlay.south.tooltip")).onChange(() => {
            this.updateMesh();
        });

        propsFolder.add(this, 'east', -180, 180, 0.0001).name(t("groundOverlay.east.label")).tooltip(t("groundOverlay.east.tooltip")).onChange(() => {
            this.updateMesh();
        });

        propsFolder.add(this, 'west', -180, 180, 0.0001).name(t("groundOverlay.west.label")).tooltip(t("groundOverlay.west.tooltip")).onChange(() => {
            this.updateMesh();
        });

        propsFolder.add(this, 'rotation', -180, 180, 0.1).name(t("groundOverlay.rotation.label")).tooltip(t("groundOverlay.rotation.tooltip")).onChange(() => {
            this.updateMesh();
        });

        propsFolder.add(this, 'altitude', 0, 50000, 100).name(t("groundOverlay.altitude.label")).tooltip(t("groundOverlay.altitude.tooltip")).onChange(() => {
            this.updateMesh();
        });

        propsFolder.add(this, 'wireframe').name(t("groundOverlay.wireframe.label")).tooltip(t("groundOverlay.wireframe.tooltip")).onChange(() => {
            if (this.overlayMaterial) {
                this.overlayMaterial.wireframe = this.wireframe;
                this.overlayMaterial.needsUpdate = true;
            }
            setRenderOne(true);
        });

        propsFolder.add(this, 'opacity', 0, 1, 0.01).name(t("groundOverlay.opacity.label")).tooltip(t("groundOverlay.opacity.tooltip")).onChange(() => {
            if (this.overlayMaterial) {
                this.overlayMaterial.uniforms.opacity.value = this.opacity;
            }
            setRenderOne(true);
        });

        const cloudFolder = this.guiFolder.addFolder(t("groundOverlay.cloudExtraction.label")).close()
            .tooltip(t("groundOverlay.cloudExtraction.tooltip"));

        cloudFolder.add(this, 'extractClouds').name(t("groundOverlay.extractClouds.label")).tooltip(t("groundOverlay.extractClouds.tooltip")).onChange(() => {
            this.applyCloudExtraction();
        });

        cloudFolder.addColor(this, 'cloudColor').name(t("groundOverlay.cloudColor.label")).tooltip(t("groundOverlay.cloudColor.tooltip")).onChange(() => {
            if (this.extractClouds) this.applyCloudExtraction();
        });

        cloudFolder.add(this, 'cloudFuzziness', 0, 100, 1).name(t("groundOverlay.fuzziness.label")).tooltip(t("groundOverlay.fuzziness.tooltip")).onChange(() => {
            if (this.extractClouds) this.applyCloudExtraction();
        });

        cloudFolder.add(this, 'cloudFeather', 0, 100, 1).name(t("groundOverlay.feather.label")).tooltip(t("groundOverlay.feather.tooltip")).onChange(() => {
            if (this.extractClouds) this.applyCloudExtraction();
        });

        // Going to or deleting a hidden overlay still works, so these stay usable.
        this.guiFolder.add({goto: () => this.gotoOverlay()}, 'goto').name(t("groundOverlay.gotoOverlay.label")).tooltip(t("groundOverlay.gotoOverlay.tooltip")).keepLiveWhenFolderOff();

        this.guiFolder.add({remove: () => this.deleteOverlay()}, 'remove').name(t("groundOverlay.deleteOverlay.label")).tooltip(t("groundOverlay.deleteOverlay.tooltip")).keepLiveWhenFolderOff();
        
        this.guiFolder.domElement.addEventListener('mouseenter', () => {
            this.showHighlightBorder();
        });
        this.guiFolder.domElement.addEventListener('mouseleave', () => {
            this.hideHighlightBorder();
        });
        
        this.guiFolder.close();
    }
    
    showRehostDialog() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            
            try {
                const arrayBuffer = await file.arrayBuffer();
                const url = await FileManager.rehoster.rehostFilePromise(file.name, arrayBuffer);
                this.imageURL = url;
                this.loadTexture();
                this.updateGUIControllers();
                CustomManager.saveGlobalSettings();
                console.log(`Rehosted image: ${url}`);
            } catch (error) {
                console.error('Failed to rehost image:', error);
                alert('Failed to upload image. Are you logged in?');
            }
        };
        input.click();
    }
    
    updateGUIControllers() {
        if (this.guiFolder) {
            this.guiFolder.controllers.forEach(controller => {
                controller.updateDisplay();
            });
        }
    }
    
    gotoOverlay() {
        const centerLat = (this.north + this.south) / 2;
        const centerLon = (this.east + this.west) / 2;
        const centerECEF = LLAToECEF(centerLat, centerLon, 0);
        const groundPos = getPointBelow(centerECEF);
        
        const northECEF = LLAToECEF(this.north, centerLon, 0);
        const southECEF = LLAToECEF(this.south, centerLon, 0);
        const eastECEF = LLAToECEF(centerLat, this.east, 0);
        const westECEF = LLAToECEF(centerLat, this.west, 0);
        
        const nsDistance = northECEF.distanceTo(southECEF);
        const ewDistance = eastECEF.distanceTo(westECEF);
        const longestEdge = Math.max(nsDistance, ewDistance);
        
        const above = longestEdge * 5;
        const back = longestEdge * 0.1;
        
        NodeMan.get("mainCamera").goToPoint(groundPos, above, back);
    }
    
    captureState() {
        return {
            north: this.north,
            south: this.south,
            east: this.east,
            west: this.west,
            rotation: this.rotation,
            freeTransform: this.freeTransform,
            corners: this.corners ? this.corners.map(c => ({lat: c.lat, lon: c.lon})) : null,
            lockPoints: this.lockPoints.map(lp => ({
                uv: {u: lp.uv.u, v: lp.uv.v},
                worldLLA: {lat: lp.worldLLA.lat, lon: lp.worldLLA.lon}
            })),
        };
    }
    
    restoreState(state) {
        this.north = state.north;
        this.south = state.south;
        this.east = state.east;
        this.west = state.west;
        this.rotation = state.rotation;
        this.freeTransform = state.freeTransform || false;
        this.corners = state.corners ? state.corners.map(c => ({lat: c.lat, lon: c.lon})) : null;
        this.lockPoints = state.lockPoints ? state.lockPoints.map(lp => ({
            uv: {u: lp.uv.u, v: lp.uv.v},
            worldLLA: {lat: lp.worldLLA.lat, lon: lp.worldLLA.lon}
        })) : [];
        this.updateMesh();
        this.updateGUIControllers();
        this.updateLockPointHandles();
        setRenderOne(true);
    }

    /**
     * Delete this overlay with confirmation and undo support
     */
    async deleteOverlay() {
        const kind = this.kindName;
        const kindTitle = kind.charAt(0).toUpperCase() + kind.slice(1);
        if (await showConfirm(`Delete ${kind} "${this.name}"?`, {title: `Delete ${kindTitle}`})) {
            if (NodeMan.get(this.id, false) !== this) return;
            Synth3DManager.recordPresence(this, false);

            Synth3DManager.removeOverlay(this.overlayID);
        }
    }

    serialize() {
        let imageURL = this.imageURL;
        if (this.imageFileID && FileManager.exists(this.imageFileID)) {
            const fileEntry = FileManager.list[this.imageFileID];
            if (fileEntry.staticURL) {
                imageURL = fileEntry.staticURL;
            }
        }
        return {
            id: this.overlayID,
            name: this.name,
            visible: this.visible,
            ...(this.mainOnly && {mainOnly:true}),
            ...(this.multiply && {multiply:true}),
            ...(this.imageRegion && {imageRegion:imageRegion(this.imageRegion)}),
            ...(this.edgeFeather && {edgeFeather:this.edgeFeather}),
            ...(this.concrete || this.slabSize !== 4.5 ? {concrete:this.concrete,slabSize:this.slabSize} : {}),
            north: this.north,
            south: this.south,
            east: this.east,
            west: this.west,
            rotation: this.rotation,
            imageURL: imageURL,
            imageFileID: this.imageFileID,
            wireframe: this.wireframe,
            opacity: this.opacity,
            extractClouds: this.extractClouds,
            cloudColor: this.cloudColor,
            cloudFuzziness: this.cloudFuzziness,
            cloudFeather: this.cloudFeather,
            altitude: this.altitude,
            lockShape: this.lockShape,
            showBorder: this.showBorder,
            freeTransform: this.freeTransform,
            corners: this.corners,
            lockPoints: this.lockPoints.map(lp => ({
                uv: {u: lp.uv.u, v: lp.uv.v},
                worldLLA: {lat: lp.worldLLA.lat, lon: lp.worldLLA.lon}
            })),
        };
    }

    static deserialize(data) {
        return new CNodeGroundOverlay({
            id: data.id,
            name: data.name,
            visible: data.visible,
            mainOnly: data.mainOnly,
            multiply: data.multiply,
            imageRegion: data.imageRegion,
            edgeFeather: data.edgeFeather,
            concrete: data.concrete,
            slabSize: data.slabSize,
            north: data.north,
            south: data.south,
            east: data.east,
            west: data.west,
            rotation: data.rotation,
            altitude: data.altitude,
            imageURL: data.imageURL,
            imageFileID: data.imageFileID,
            wireframe: data.wireframe,
            opacity: data.opacity,
            extractClouds: data.extractClouds,
            cloudColor: data.cloudColor,
            cloudFuzziness: data.cloudFuzziness,
            cloudFeather: data.cloudFeather,
            lockShape: data.lockShape,
            freeTransform: data.freeTransform,
            corners: data.corners,
            lockPoints: data.lockPoints || [],
        });
    }
    
    dumpState() {
        console.log(`[Overlay] ===== ${this.overlayID} state =====`);
        
        const terrainMap = this.getTerrainMap();
        const mapProjection = terrainMap?.options?.mapProjection;
        const terrainTileKeys = new Set();
        const overlayTileKeys = new Set(this.overlayTileMeshes.keys());
        const zoomCounts = {};
        
        if (terrainMap && mapProjection) {
            const desired = this.getDesiredOverlayTiles();
            for (const [key, { tile }] of desired) {
                terrainTileKeys.add(key);
                zoomCounts[tile.z] = (zoomCounts[tile.z] || 0) + 1;
            }
        }
        
        const missingOverlays = [...terrainTileKeys].filter(k => !overlayTileKeys.has(k));
        const extraOverlays = [...overlayTileKeys].filter(k => !terrainTileKeys.has(k));
        
        console.log(`[Overlay] Terrain tiles: ${terrainTileKeys.size}, Overlay tiles: ${overlayTileKeys.size}`);
        console.log(`[Overlay] Zoom distribution:`, zoomCounts);
        
        if (missingOverlays.length > 0) {
            console.warn(`[Overlay] MISSING overlays for terrain tiles:`, missingOverlays);
        }
        if (extraOverlays.length > 0) {
            console.warn(`[Overlay] EXTRA overlay tiles (no terrain):`, extraOverlays);
        }
        if (missingOverlays.length === 0 && extraOverlays.length === 0) {
            console.log(`[Overlay] ✓ In sync`);
        }
        
        console.log(`[Overlay] ===========================`);
    }
    
    showHighlightBorder() {
        const corners = this.getCornerPositions();
        const groupPos = this.group.position;
        const points = corners.map(c => {
            const groundPos = getPointBelow(c);
            const adjustedPos = pointAbove(groundPos, 5);
            return adjustedPos.clone().sub(groupPos);
        });
        points.push(points[0].clone());
        
        const positions = [];
        for (const p of points) {
            positions.push(p.x, p.y, p.z);
        }
        
        if (!this.highlightBorder) {
            this.highlightBorderMaterial = makeMatLine(0xff0000, 3);
            const geometry = new LineGeometry();
            geometry.setPositions(positions);
            this.highlightBorder = new Line2(geometry, this.highlightBorderMaterial);
            this.highlightBorder.computeLineDistances();
            this.highlightBorder.renderOrder = 999999;
            this.highlightBorder.material.depthTest = false;
            this.group.add(this.highlightBorder);
        } else {
            this.highlightBorder.geometry.dispose();
            const geometry = new LineGeometry();
            geometry.setPositions(positions);
            this.highlightBorder.geometry = geometry;
            this.highlightBorder.computeLineDistances();
        }
        
        this.highlightBorder.visible = true;
        setRenderOne(true);
    }
    
    hideHighlightBorder() {
        if (this.highlightBorder && !this.showBorder) {
            this.highlightBorder.visible = false;
            setRenderOne(true);
        }
    }
    
    disposeHighlightBorder() {
        if (this.highlightBorder) {
            this.group.remove(this.highlightBorder);
            this.highlightBorder.geometry.dispose();
            this.highlightBorder = null;
        }
        if (this.highlightBorderMaterial) {
            disposeMatLine(this.highlightBorderMaterial);
            this.highlightBorderMaterial = null;
        }
    }
    
    dispose() {
        this.unregisterInteraction?.();
        EventManager.removeEventListener("terrainLoaded",this.onOverlayTerrainLoaded);

        EventManager.removeEventListener("tileVisibilityChanged", this.onTileVisibilityChangedBound);
        EventManager.removeEventListener("tileChanged", this.onTileChangedBound);
        
        this.removeControlPoints();
        this.disposeTileMeshes();
        this.disposeRasterDrapes();
        this.disposeFlatMesh();
        this.disposeHighlightBorder();
        
        if (this.overlayMaterial) this.overlayMaterial.dispose();
        if (this.texture) this.texture.dispose();
        
        if (this.guiFolder) {
            this.guiFolder.destroy();
        }
        
        const ignoreID = `overlay_${this.north}_${this.south}_${this.east}_${this.west}_${this.rotation}`;
        CustomManager.unignore(ignoreID);

        super.dispose();
    }
}

// Install pointer / corner-solver prototype methods.
Object.assign(CNodeGroundOverlay.prototype, eventMethods);
