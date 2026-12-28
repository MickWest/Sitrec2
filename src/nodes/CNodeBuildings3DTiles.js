// CNodeBuildings3DTiles.js
// Renders 3D building tiles using NASA's 3DTilesRendererJS library.
// Supports Cesium Ion OSM Buildings and Google Photorealistic 3D Tiles.
//
// Each visible 3D view gets its own TilesRenderer instance with independent
// LOD so that views with very different cameras (e.g. close-up mainView vs
// distant lookView) each load tiles at the appropriate resolution without
// competing for budget. Each also gets its own tile cache (tileCacheBudgetForView):
// the library hands every TilesRenderer one shared module-level cache by default,
// and a view that fills it starves the others.

import {CNode} from "./CNode";
import {TrackGroundCache} from "../TrackGroundCache";
import {buildAssetURL} from '../release/assetURL';
import {Globals, markShadowCastersDirty, NodeMan, setRenderOne, Sit} from "../Globals";
import {GlobalScene} from "../LocalFrame";
import {DoubleSide, Group, Matrix4, Raycaster, Sphere, Vector2, Vector3} from "three";
import * as LAYER from "../LayerMasks";
import {DEFAULT_LRU_CACHE, LOADING, LRUCache, TilesRenderer} from "3d-tiles-renderer";
import {GLTFExtensionsPlugin, LoadRegionPlugin, SphereRegion, TilesFadePlugin} from "3d-tiles-renderer/plugins";
import {DRACOLoader} from "three/addons/loaders/DRACOLoader.js";
import {TilesDayNightPlugin} from "../TilesDayNightPlugin";
import {TilesEdgesPlugin} from "../TilesEdgesPlugin";
import {TreeFlattener, makeDefaultTreeFlattenParams, GROUND_SEARCH_RADIUS} from "../TilesTreeFlatten";
import {TreeManualBrush} from "../TreeManualBrush";
import {ECEFToLLAVD_radii, RLLAToECEF_radii} from "../LLA-ECEF-ENU";
import {getLocalUpVector} from "../SphericalMath";
import {getPointBelow} from "../threeExt";
import {EventManager} from "../CEventManager";
import {intersectDisplayed} from "../raycastGround";
import {GroundAnchorRegion, ReflectionRegion, pickGroundHit, TILE_DETAIL_KEY, tileDetailOf} from "../TileGround";
import {undoManager as UndoManager} from "../UndoManager";
import {
    excludeFromTerrestrialRefraction,
    liftWorldPoint,
    resolveTerrestrialK,
} from "../atmosphere/terrestrialRefraction";
import {currentTerrestrialLiftContext} from "../atmosphere/refractionSettings";
import {TileViewErrorCache} from "../rendering/TileViewErrorCache";
import {getPanoramaFrame, isPanoramicCamera, panoramaFor} from "../PanoramicCamera";
import {panoramaFrusta, panoramaIntersectsSphere, panoramaPixelsPerRadian} from "../rendering/PanoramaMath";
import {inundationLoadMask, inundationMaskIntersects} from "../water/InundationLoadMask";
import {InundationLoadSchedule} from "../water/InundationLoadSchedule";
import {mercatorX, mercatorY} from "../WaterMaskGeo";

const DEG2RAD = Math.PI / 180;

class InundationLoadRegion extends SphereRegion {
    constructor(options, renderer) {
        super(options);
        this.renderer = renderer;
        this.bounds = new Sphere();
    }

    setGrid(grid) {
        const level = grid.level;
        const barriers = grid.buildings?.barriers;
        const coverage = barriers?.level === grid.level ? barriers.coverage : null;
        const changed = this.heights !== grid.heights || this.waterLevel !== grid.level
            || this.rect !== grid.geometry.maskRect || this.radius !== this.sphere.radius || this.target !== this.errorTarget;
        if (!changed && this.coverage === coverage) return false;
        this.heights = grid.heights;
        this.level = level;
        this.waterLevel = grid.level;
        this.radius = this.sphere.radius;
        this.target = this.errorTarget;
        this.rect = grid.geometry.maskRect;
        this.size = grid.size;
        this.coverage = coverage;
        const radiusCells = this.radius / grid.cellMeters;
        this.loadMask = inundationLoadMask(grid.heights, grid.ocean, grid.size, level, coverage, null, grid.oceanSeeds, radiusCells);
        this.fineMask = coverage ? inundationLoadMask(grid.heights, grid.ocean, grid.size, level, coverage, barriers.rawCoverage, grid.oceanSeeds, radiusCells) : null;
        this.fineError = grid.buildings?.fineError ?? this.errorTarget;
        this.fineVolumes = new WeakMap();
        if (changed) this.schedule = new InundationLoadSchedule(this.loadMask, this.size,
            this.radius / grid.cellMeters, Math.max(1, Math.ceil(1000 / grid.cellMeters)),
            Math.max(1, Math.ceil(250 / grid.cellMeters)), this.renderer.frameCount);
        return true;
    }

    advance(grid, pv) {
        const settled = grid.buildings?.ready && !pv._needsLibUpdate && !pv._isUpdatePending();
        return this.schedule.advance(this.loadMask, settled, this.renderer.frameCount,
            this.renderer.lruCache.isFull() && this.renderer.stats.refused > 0);
    }

    intersectsTile(volume) {
        const block = this.schedule?.current;
        if (!block || !super.intersectsTile(volume)) return false;
        volume.getSphere(this.bounds);
        this.bounds.applyMatrix4(this.renderer.group.matrixWorld);
        if (this.bounds.radius > 50000) { this.fineVolumes.set(volume, false); return true; }
        const lla = ECEFToLLAVD_radii(this.bounds.center);
        const scale = this.size / this.rect.du;
        let u = mercatorX(lla.y) - this.rect.u0;
        u -= Math.round(u - this.rect.du / 2);
        const x = u * scale, y = (mercatorY(lla.x) - this.rect.v0) * scale;
        const radius = this.bounds.radius * scale / (40075016.686 * Math.max(0.001, Math.cos(lla.x * DEG2RAD)));
        const x0 = Math.max(x - radius, block.x0), y0 = Math.max(y - radius, block.y0);
        const x1 = Math.min(x + radius, block.x1), y1 = Math.min(y + radius, block.y1);
        if (x0 > x1 || y0 > y1) return false;
        this.fineVolumes.set(volume, !!this.fineMask && inundationMaskIntersects(this.fineMask, this.size, x0, y0, x1, y1));
        return inundationMaskIntersects(this.loadMask, this.size, x0, y0, x1, y1);
    }

    calculateDistance(volume) { return volume.distanceToPoint(this.sphere.center); }

    calculateError(tile, renderer) {
        const target = this.fineVolumes.get(tile.engineData.boundingVolume) ? this.fineError : this.errorTarget;
        return tile.geometricError - target + renderer.errorTarget;
    }
}

// Reused scratch raycaster for groundBelow() so WASD walking doesn't allocate one per frame.
const _groundRaycaster = new Raycaster();
// Max metres a tile ground hit may deviate from the elevation-map ground before
// groundBelow() rejects it as not-a-real-ground-tile (coarse streaming tiles can sit
// tens of km off; building roofs sit high). Generous enough to keep a real ground
// tile (within ~1-2 m) and absorb elevation-map error / any residual geoid offset,
// tight enough to reject roofs and coarse-LOD garbage.
const GROUND_TOLERANCE = 40;
import {
    getSharedGooglePhotorealisticState,
    SharedGoogleCloudAuthPlugin,
    TrackedCesiumIonAuthPlugin,
} from "../GooglePhotorealisticTilesAuth";

function createDracoLoader() {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(buildAssetURL("./libs/draco/"));
    return dracoLoader;
}

// Tile cache byte budget per view. The library default (maxBytesSize 0.4 GB) is sized
// for aerial/oblique views; a ground-level Google Photorealistic camera in a dense city
// legitimately needs a far larger working set (~0.8 GB / ~1500 tiles observed). Once a
// cache is byte-full, TilesRendererBase.update() stops requesting ANY new tiles for the
// renderers that use it (the request loop is gated on `!lruCache.isFull()`), so the
// near-field tiles never download and the terrain "drops out" / stays low-LOD. A higher
// ceiling is cheap — it is a cap, not an allocation: a cache only ever holds what its
// view's working set demands.
//
// The budgets are PER VIEW because each PerViewTiles owns its LRUCache. With the
// library's shared DEFAULT_LRU_CACHE, a look view at 0.64° FOV over 443 km of dense
// photorealistic ground held 1.61 GB on its own, the one cache reported full, and the
// main view's 31 coarse globe tiles were refused (21 refused, 0 visible): the main view
// showed stars and no Earth, since photorealistic mode hides the basemap terrain. The
// look view keeps the larger budget, as the view routinely put at ground level; the main
// view's covers a close-up city orbit while bounding the total.
const GIGABYTE = 1024 * 1024 * 1024;
const TILE_CACHE_BUDGETS = {
    lookView: {minBytes: 1.0 * GIGABYTE, maxBytes: 1.5 * GIGABYTE},
    default: {minBytes: 0.6 * GIGABYTE, maxBytes: 1.0 * GIGABYTE},
};

export function tileCacheBudgetForView(viewId) {
    return TILE_CACHE_BUDGETS[viewId] ?? TILE_CACHE_BUDGETS.default;
}

// Apply a global opacity to a tile mesh's material(s). depthWrite is deliberately LEFT ON
// (the default): the photogrammetric tileset keeps parent/coarser-LOD tiles rendered behind
// the finer children and relies on depth occlusion to hide them. With depthWrite off, those
// hidden LOD tiles blend in the moment opacity drops below 1 — a sudden "extra geometry" pop
// (blobby green trees, doubled walls). Keeping depthWrite on makes a faded tile read as
// tinted glass: it still occludes its own hidden geometry while letting the background through.
// needsUpdate is only flipped when the transparent flag actually changes, so dragging the
// slider doesn't recompile the shader on every step.
function applyMeshOpacity(mesh, opacity) {
    const transparent = opacity < 1;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
        if (!m) continue;
        if (m.transparent !== transparent) {
            m.transparent = transparent;
            m.needsUpdate = true;
        }
        m.opacity = opacity;
    }
}



/** Scratch for renderer.getSize() in the per-frame settle check — avoids a per-frame alloc. */
const _tilesSizeTmp = new Vector2();
/** Scratch for the camera world position handed to the refraction lift context. */
const _tilesCamWorldPos = new Vector3();

// ── Flat Earth aware tile selection ─────────────────────────────────
//
// Flat Earth rendering (Physics → Scenarios → Flat Earth) warps every tile
// MESH onto an azimuthal-equidistant disc in the vertex shader, but the
// library still selected and refined tiles against their unwarped
// globe-space bounding volumes: descendants whose disc image is on screen
// were rejected as out of frustum, or refinement stopped on an understated
// globe-space screen-space error, leaving a loaded coarse (often gray,
// untextured-glTF) parent as the legal fallback — worst near the disc rim,
// where the projection stretch is largest.
//
// The one seam that controls all of it in 3d-tiles-renderer 0.4.21 is
// TilesRenderer.calculateTileViewError(tile, target) — traversal culling,
// refinement, download priority, fade and LRU retention all consume its
// {inView, error, distanceFromCamera} outputs — so this subclass replaces
// exactly that method and nothing else. (A plugin cannot host this: the
// 0.4.x plugin hook of the same name is COMBINED with the base result via
// max-error/min-distance, it cannot replace it.)
//
// Behavior:
//  - Flat mode off (Globals.flatEarthWarpSphere null): the stock method,
//    plus the terrestrial-refraction visibility repair below
//    (_terrestrialRefractionRetest) — itself a no-op when refraction is
//    off, so refraction-off remains the stock method bit-for-bit.
//    Refraction stays active in flat mode too (the flat scene hook chains
//    it after the warp), so the flat path carries the lift as well, by
//    lifting the globe-space sphere before warping it.
//  - Flat mode on: ALWAYS the warped-sphere path. The tile's bounding
//    sphere (derived from whatever volume type the tileset supplied —
//    box/sphere/region — via getSphere) is taken to world space through
//    group.matrixWorld, warped through the same Globals.flatEarthWarpSphere
//    hook the terrain quadtree uses, and taken back into the tiles-group
//    frame the library's cached camera frustums and positions live in
//    (projection × matrixWorldInverse × group.matrixWorld — see
//    prepareForTraversal). The camera is in its WARPED render pose
//    throughout the traversal (PerViewTiles.update opens the same bracket
//    the terrain quadtree does), so the pair is consistent. Frustum test
//    and SSE then run against that warped sphere, with the tile's
//    geometricError magnified by the sphere's inflation ratio: the AEP
//    stretches east-west distances (σ = (π/2−lat)/cos lat), and a
//    stretched mesh's real on-screen error grows by the same factor.
//
// There is deliberately NO near-field exception that falls back to the
// stock globe-space OBB test. Against the warped camera that test is exact
// only if the tile's volume sits where its image is drawn; the old
// "locally rigid" criterion (centre moved by less than its radius) allowed
// a full radius of error, and declared the planet-scale root tiles rigid
// while their hemisphere boxes sat nowhere near their images — which
// culled the whole western-hemisphere branch (British Isles included)
// from a main camera over the Irish Sea. A fat warped sphere can admit
// extra tiles; it can never make a hole. See flatEarthWarpSphere. The
// globe-space OBB skip mirrors src/QuadTreeMap.js calculateTileVisibility.
const _feLocalSphere = new Sphere();
const _feWorldSphere = new Sphere();
const _feFlatSphere = new Sphere();
const _feGlobeCenter = new Vector3();
const _feCamWorld = new Vector3();
const _feUpGroup = new Vector3();
const _feDir = new Vector3();
const _feInvGroup = new Matrix4();

// Scratch for the terrestrial-refraction retest — module-level for the same
// zero-per-tile-allocation reason as the _fe* set above.
const _trWorldSphere = new Sphere();
const _trGroupSphere = new Sphere();
const _trLiftedCenter = new Vector3();
const _trHoriz = new Vector3();
const _trFarPoint = new Vector3();
const _trFarLifted = new Vector3();
const _trGroupLifted = new Vector3();
const _trGroupCenter = new Vector3();
const _trLiftVec = new Vector3();
const _trInvGroup = new Matrix4();
const _trLiftMatrix = new Matrix4();
// Allocated on first use from the tileset's own OBB class (not exported by
// the package), then reused for every retest.
let _trScratchOBB = null;

class FlatAwareTilesRenderer extends TilesRenderer {
    prepareForTraversal() {
        super.prepareForTraversal();
        if (this._panorama) {
            this._panorama.cameraInfo = this._panorama.frusta.map(frustum => ({...this.cameraInfo[0], frustum}));
        }
        this._viewErrorCache ??= new TileViewErrorCache();
        this._viewErrorCache.begin(this, this._terrLiftCtx, !!Globals.flatEarthWarpSphere);
    }

    calculateTileViewError(tile, target) {
        if (this._viewErrorCache?.read(tile, target)) return;
        this._calculateTileViewError(tile, target);
        this._viewErrorCache?.write(tile, target);
    }

    _calculateTileViewError(tile, target) {
        if (this._panorama) {
            const p = this._panorama;
            const volume = tile.engineData.boundingVolume;
            volume.getSphere(_feWorldSphere);
            _feWorldSphere.applyMatrix4(this.group.matrixWorld);
            const originalRadius = _feWorldSphere.radius;
            Globals.flatEarthWarpSphere?.(_feWorldSphere);
            if (Globals.flatEarthWarpSphere && this._terrLiftCtx) liftWorldPoint(this._terrLiftCtx, _feWorldSphere.center, _feWorldSphere.center);
            target.inView = panoramaIntersectsSphere(_feWorldSphere, p.camera, p.hfov, p.vfov);
            // A ground-level panorama intersects enormous coarse spheres
            // below the horizon. Keep the tight box test, then let the same
            // lifted-box retest used by perspective cameras rescue refraction.
            if (target.inView && !Globals.flatEarthWarpSphere) {
                target.inView = p.frusta.some(f => volume.intersectsFrustum(f));
            }
            const distance = !Globals.flatEarthWarpSphere
                ? volume.distanceToPoint(this.cameraInfo[0].position)
                : Math.max(0, p.camera.position.distanceTo(_feWorldSphere.center) - _feWorldSphere.radius);
            target.distanceFromCamera = distance;
            target.error = distance === 0 ? Infinity : tile.geometricError * (_feWorldSphere.radius / Math.max(originalRadius, 1e-9))
                * panoramaPixelsPerRadian(_feWorldSphere, p.camera, p.width, p.height, p.hfov, p.vfov) / distance;
            if (!Globals.flatEarthWarpSphere) this._terrestrialRefractionRetest(tile, target);
            return;
        }
        const warpSphere = Globals.flatEarthWarpSphere;
        if (!warpSphere) {
            super.calculateTileViewError(tile, target);
            this._terrestrialRefractionRetest(tile, target);
            return;
        }

        // Generic sphere for ANY bounding volume type (box → OBB, sphere,
        // region). tile.engineData is the 0.4.x name; tile.cached is a
        // deprecated warning-producing alias.
        const boundingVolume = tile.engineData.boundingVolume;
        boundingVolume.getSphere(_feLocalSphere);
        _feWorldSphere.copy(_feLocalSphere).applyMatrix4(this.group.matrixWorld);
        const originalRadius = _feWorldSphere.radius;
        _feGlobeCenter.copy(_feWorldSphere.center);

        // Mutates the sphere: centre onto the disc, radius inflated by the
        // projection stretch (see the header — no near-field exception).
        warpSphere(_feWorldSphere);

        // Terrestrial refraction stays active in flat mode, and the render
        // applies it AROUND THE WARPED OBSERVER: the flat scene hook warps
        // the camera pose first precisely so the chained refraction hook
        // derives its uniforms from that pose (installFlatEarthSceneHook).
        // Mirror that chain — warp above, then lift the warped sphere with
        // the warped-observer context. Metres of lift against the far
        // field's planetary-scale sphere slop; no radius pad needed.
        if (this._terrLiftCtxFlat) {
            liftWorldPoint(this._terrLiftCtxFlat, _feWorldSphere.center, _feWorldSphere.center);
        }

        // Back into the tiles-group frame the cached cameraInfo lives in.
        _feInvGroup.copy(this.group.matrixWorldInverse);
        _feFlatSphere.copy(_feWorldSphere).applyMatrix4(_feInvGroup);

        // The AEP magnifies the mesh along with its bound — scale the
        // geometric error by the same conservative factor. It also BENDS
        // the mesh: tile edges that should follow the projection's curved
        // parallels render as straight chords (linear interpolation across
        // the tile's triangles), so adjacent tiles at different LODs no
        // longer stitch and sliver gaps open along the old tile grid —
        // seen as straight gray bands across the disc. That miss is the
        // chord sagitta, ~r²/R across the tile at the warp's ~1/R
        // curvature scale (the /2 dropped as a safety factor since the
        // local curvature varies with latitude). Folding it into the error
        // makes continent-scale tiles refine until their chords are
        // sub-target while leaving city-scale tiles (sagitta ~metres)
        // untouched.
        const warpScale = Math.max(1, _feWorldSphere.radius / Math.max(originalRadius, 1e-9));
        // Two curvature bounds, take the worse:
        //  - globe-scale: the warp's overall ~1/R nonlinearity across the
        //    tile's globe-space extent;
        //  - rim-arc: near the south pole the tile's DISC-space width
        //    (the warped radius — the east-west stretch is exactly why it
        //    was inflated) subtends an arc of the rim (radius ≤ π·R0 ≈
        //    2e7 m), and a straight chord across that arc sags by w²/2ρ.
        //    This is what forces pole-adjacent, wide-longitude tiles to
        //    refine until their chords hug the rim instead of slashing
        //    across the disc — and drives the pole-containing tile down to
        //    max depth, where the shader's 0.5° singularity cap culls it.
        const chordSagitta = Math.max(
            (originalRadius * originalRadius) / 6.37e6,
            (_feWorldSphere.radius * _feWorldSphere.radius) / 4e7,
        );
        // The stretch magnification and the chord sagitta are displacements
        // IN the disc plane. On screen they are foreshortened by the sine of
        // the sightline's elevation above the plane: a camera over the disc
        // sees them in full (the "grey bands across the disc" they exist
        // for), while a ground-level camera sees the rim 20,000 km away
        // edge-on, where an in-plane sag has no visible height. Treating
        // them as isotropic refined the antipodal rim to depth 13+ —
        // thousands of tiles, the cache at its cap — for a horizontal look
        // view. The tile's own geometricError (a 3D mesh error) is not
        // foreshortened. Applied per camera below.
        const inPlaneError = tile.geometricError * (warpScale - 1) + chordSagitta;
        const upGroup = _feUpGroup.copy(Globals.flatEarthUp).transformDirection(_feInvGroup);

        // Stock aggregation semantics (max error / min distance over
        // in-view cameras; all-camera fallbacks for load priority), with
        // the warped sphere standing in for the bounding volume.
        const cameraInfo = this.cameraInfo;
        let inView = false;
        let inViewError = 0;
        let inViewDistance = Infinity;
        let maxCameraError = 0;
        let minCameraDistance = Infinity;

        for (let i = 0, l = cameraInfo.length; i < l; i++) {
            const info = cameraInfo[i];
            let error;
            let distance;
            if (info.isOrthographic) {
                error = (tile.geometricError + inPlaneError) / info.pixelSize;
                distance = Infinity;
            } else {
                distance = Math.max(_feFlatSphere.distanceToPoint(info.position), 0);
                // Near the projection's antipode the inflated sphere swallows
                // the whole disc, camera included, and this distance collapses
                // to 0 (error ∞ — the entire antipodal hemisphere refined from
                // a ground-level camera). The radial gap between the camera's
                // image and the tile's image band is an exact lower bound on
                // the true distance, independent of the inflation; take the
                // larger. See flatEarthRadialGap.
                _feCamWorld.copy(info.position).applyMatrix4(this.group.matrixWorld);
                distance = Math.max(distance,
                    Globals.flatEarthRadialGap(_feGlobeCenter, originalRadius, _feCamWorld));
                _feDir.subVectors(_feFlatSphere.center, info.position);
                const dirLen = _feDir.length();
                const sinElev = dirLen > 0 ? Math.abs(_feDir.dot(upGroup)) / dirLen : 1;
                const flatGeometricError = tile.geometricError + inPlaneError * sinElev;
                error = distance === 0
                    ? Infinity
                    : flatGeometricError / (distance * info.sseDenominator);
            }

            if (info.frustum.intersectsSphere(_feFlatSphere)) {
                inView = true;
                inViewError = Math.max(inViewError, error);
                inViewDistance = Math.min(inViewDistance, distance);
            }

            maxCameraError = Math.max(maxCameraError, error);
            minCameraDistance = Math.min(minCameraDistance, distance);
        }

        target.inView = inView;
        target.error = inView ? inViewError : maxCameraError;
        target.distanceFromCamera = inView ? inViewDistance : minCameraDistance;
    }

    // Terrestrial refraction renders the solid scene LIFTED: the vertex shader
    // patched into every streamed tile (DayNightStandardMaterial) bends
    // gl_Position up by ~k·d²/2R, while the library culls and refines against
    // the UNBENT bounding volumes. At ordinary fields of view the few-metre
    // lift sits well inside bounding-volume slack; at the narrow end it does
    // not. Measured at fov 0.025° on a 36 km sightline (k 0.176, lift ~18 m,
    // frame height ~16 m): the lift exceeds the whole viewport, so every tile
    // the bent render needs on screen is — correctly, by unbent math — out of
    // frustum, never loads, and the look view shows a sky-colored band where
    // the ground should be, its edge the last covered tile's silhouette.
    //
    // Repair at the same seam the flat-Earth warp uses. When the stock test
    // says out-of-view, re-test the tile's OBB TRANSLATED to where its image
    // is actually DRAWN: the lift comes from liftWorldPoint — the CPU twin of
    // the shader chunk, so the two cannot drift — and the box is expanded to
    // bound the lift's variation across the tile's extent (evaluated at the
    // tile's far edge). It must be the exact OBB, not the bounding sphere: past the
    // ground intersection a steep narrow-FOV sightline runs UNDERGROUND, and
    // the fat spheres of every coarse tile along that buried chord contain it
    // — measured on the 0.025° view, a sphere-based retest admitted the chord
    // through the planet and queued 10k+ downloads against a full cache. The
    // OBB hugs the terrain slab, so a buried ray stays outside it and only
    // the genuine few-km band of lifted-into-view ground is rescued. Tiles
    // the stock test already accepts keep its exact answer and exact SSE, and
    // with refraction off _terrLiftCtx is null, so this is a strict no-op.
    _terrestrialRefractionRetest(tile, target) {
        const ctx = this._terrLiftCtx;
        if (!ctx || target.inView) return;

        const boundingVolume = tile.engineData.boundingVolume;
        boundingVolume.getSphere(_trWorldSphere);
        _trWorldSphere.applyMatrix4(this.group.matrixWorld);

        liftWorldPoint(ctx, _trWorldSphere.center, _trLiftedCenter);
        const liftCenter = _trLiftedCenter.distanceTo(_trWorldSphere.center);

        // The lift varies across the tile — quadratic in HORIZONTAL range and
        // altitude-attenuated — so evaluate it directly at the point of the
        // tile horizontally farthest from the observer, rather than modeling
        // the growth. Horizontal, not slant: an elevated camera's slant range
        // exceeds the horizontal range the law actually uses, and a ratio
        // model built on it under-padded. The far-edge evaluation also covers
        // the near-nadir case a ratio model cannot: the center lift is ~0
        // there while a large tile's rim still lifts.
        _trHoriz.subVectors(_trWorldSphere.center, ctx.observer);
        _trHoriz.addScaledVector(ctx.zenith, -_trHoriz.dot(ctx.zenith));
        const hLen = _trHoriz.length();
        if (hLen > 1e-6) {
            _trHoriz.multiplyScalar(1 / hLen);
        } else {
            // Directly above the tile center: any horizontal direction bounds
            // the rim, since the lift law is rotationally symmetric about the
            // observer's zenith.
            _trHoriz.set(1, 0, 0).cross(ctx.zenith);
            if (_trHoriz.lengthSq() < 1e-12) _trHoriz.set(0, 1, 0).cross(ctx.zenith);
            _trHoriz.normalize();
        }
        _trFarPoint.copy(_trWorldSphere.center).addScaledVector(_trHoriz, _trWorldSphere.radius);
        liftWorldPoint(ctx, _trFarPoint, _trFarLifted);
        const liftFar = _trFarLifted.distanceTo(_trFarPoint);
        // Nearest horizontal point of the tile, clamped at the observer's
        // nadir (the law is symmetric about it).
        _trFarPoint.copy(_trWorldSphere.center)
            .addScaledVector(_trHoriz, -Math.min(_trWorldSphere.radius, hLen));
        liftWorldPoint(ctx, _trFarPoint, _trFarLifted);
        const liftNear = _trFarLifted.distanceTo(_trFarPoint);

        // The box is translated by the CENTER lift below, so the expansion
        // only needs the worst DEVIATION from that translation across the
        // tile — far side in the quadratic regime, near side once saturation
        // flattens the far growth. The deviation, not the absolute lift: an
        // absolute-lift pad measured hundreds of metres on far coarse tiles
        // and re-admitted the buried-chord set the OBB exists to exclude
        // (8.8k downloads queued), while deviations stay metres-scale for
        // the band tiles and tens of metres for coarse ones.
        const pad = Math.min(ctx.maxLiftM,
            Math.max(liftFar - liftCenter, liftCenter - liftNear, 0));
        if (!(liftCenter > 0 || pad > 0)) return;

        // Lift vector in the tiles-group frame the cached cameraInfo lives in.
        _trInvGroup.copy(this.group.matrixWorldInverse);
        _trGroupLifted.copy(_trLiftedCenter).applyMatrix4(_trInvGroup);
        _trGroupCenter.copy(_trWorldSphere.center).applyMatrix4(_trInvGroup);
        _trLiftVec.subVectors(_trGroupLifted, _trGroupCenter);

        // Same member preference the library's own intersectsFrustum uses.
        const obb = boundingVolume.obb || boundingVolume.regionObb;
        let testVolume = null;
        if (obb) {
            // Scratch OBB via the tileset's own class (module has no export
            // path for it); reused across tiles, allocated once.
            if (!_trScratchOBB) _trScratchOBB = new obb.constructor();
            _trScratchOBB.box.copy(obb.box).expandByScalar(pad);
            _trScratchOBB.transform.copy(obb.transform).premultiply(
                _trLiftMatrix.makeTranslation(_trLiftVec.x, _trLiftVec.y, _trLiftVec.z));
            _trScratchOBB.update();
            testVolume = _trScratchOBB;
        }
        // Lifted sphere: the distance stand-in for SSE, and the frustum test
        // fallback for the rare sphere-only bounding volume.
        _trGroupSphere.center.copy(_trGroupLifted);
        _trGroupSphere.radius = _trWorldSphere.radius + pad;

        let panoramaDensity = null;
        if (this._panorama) {
            const p = this._panorama;
            _trWorldSphere.center.copy(_trLiftedCenter);
            _trWorldSphere.radius += pad;
            if (!panoramaIntersectsSphere(_trWorldSphere, p.camera, p.hfov, p.vfov)) return;
            panoramaDensity = panoramaPixelsPerRadian(_trWorldSphere, p.camera, p.width, p.height, p.hfov, p.vfov);
        }

        // Stock aggregation semantics (max error / min distance over in-view
        // cameras), with the lifted volume standing in for the stock one.
        const cameraInfo = this._panorama?.cameraInfo ?? this.cameraInfo;
        let inView = false;
        let inViewError = 0;
        let inViewDistance = Infinity;
        for (let i = 0, l = cameraInfo.length; i < l; i++) {
            const info = cameraInfo[i];
            const hit = testVolume
                ? testVolume.intersectsFrustum(info.frustum)
                : info.frustum.intersectsSphere(_trGroupSphere);
            if (!hit) continue;
            let error;
            let distance;
            if (info.isOrthographic) {
                error = tile.geometricError / info.pixelSize;
                distance = Infinity;
            } else {
                distance = Math.max(this._panorama && testVolume
                    ? testVolume.distanceToPoint(info.position) : _trGroupSphere.distanceToPoint(info.position), 0);
                error = distance === 0
                    ? Infinity
                    : tile.geometricError / (distance * (panoramaDensity ? 1 / panoramaDensity : info.sseDenominator));
            }
            inView = true;
            inViewError = Math.max(inViewError, error);
            inViewDistance = Math.min(inViewDistance, distance);
        }
        if (!inView) return;

        // Keep the stock all-camera fallbacks when the lifted volume misses
        // too; override only on a positive answer.
        target.inView = true;
        target.error = inViewError;
        target.distanceFromCamera = inViewDistance;
    }
}

// Per-view state: a TilesRenderer instance, its parent group, and the view it tracks.
class PerViewTiles {
    /**
     * @param {Group} parentGroup
     * @param {number} layerMask
     * @param {string} source
     * @param {string|null} cesiumIonToken
     * @param {string|null} googleApiKey
     * @param {Object|null} googleSharedState
     * @param {string} materialMode
     * @param {number|null} flatColor
     * @param {number} errorTarget  screen-space-error target (px) for tile LOD; lower = sharper
     * @param {{minBytes: number, maxBytes: number}} cacheBudget  byte budget of this view's own
     *        tile cache (tileCacheBudgetForView)
     */
    constructor(parentGroup, layerMask, source, cesiumIonToken, googleApiKey, googleSharedState,
                materialMode = "photo", flatColor = null, treeFlattenParams = null, opacity = 1,
                errorTarget = 20, cacheBudget = tileCacheBudgetForView()) {
        // Global building transparency (shared "Terrain Opacity" control). Applied to each tile
        // mesh as it streams in (see the load-model handler) so newly-loaded tiles match the
        // already-loaded ones. The fade plugin fades via shader dither, not material.opacity, so
        // these don't fight.
        this.opacity = opacity;
        this.renderer = new FlatAwareTilesRenderer();

        // This view's OWN tile cache. The library gives every TilesRenderer the same
        // module-level DEFAULT_LRU_CACHE, so the per-renderer budgets set below used to
        // land on one shared cache: once any view filled it, isFull() refused the other
        // views' requests too (see TILE_CACHE_BUDGETS). The library allows the swap only
        // before the first update(), which is why it happens here. The download and
        // parse queues stay shared; they bound concurrency, not memory. The default
        // cache's unload-priority callback is copied because the library also uses it
        // to ORDER the request queue (queuedTiles.sort), and a cache without one would
        // make that sort throw.
        this.renderer.lruCache = new LRUCache();
        this.renderer.lruCache.unloadPriorityCallback = DEFAULT_LRU_CACHE.unloadPriorityCallback;
        // Byte budget: TILE_CACHE_BUDGETS has the sizing and the history. Scrubbing the
        // timeline is still order-dependent within ONE view: tiles from the camera's other
        // positions can fill its cache and lock out the tiles the current frame needs,
        // which the ceiling is sized to absorb.
        this.renderer.lruCache.minBytesSize = cacheBudget.minBytes;
        this.renderer.lruCache.maxBytesSize = cacheBudget.maxBytes;
        // Also raise the ITEM-count cap. isFull() trips on EITHER cachedBytes>=maxBytesSize OR
        // itemSet.size>=maxSize; at a low errorTarget the near field is many small tiles, so the
        // default maxSize (8000) can hit the item cap (and re-jam the admission gate) while bytes
        // are still low. Raise it so the BYTE cap — the real memory bound — is what binds.
        this.renderer.lruCache.minSize = 12000;
        this.renderer.lruCache.maxSize = 16000;

        // Monotonic counter used by export settling to detect LOD visibility churn.
        this.visibilityVersion = 0;
        // Timestamp retained for debugging/diagnostics when tracking transitions.
        this.lastVisibilityChangeAt = 0;

        this.dracoLoader = createDracoLoader();
        this.renderer.registerPlugin(new GLTFExtensionsPlugin({
            dracoLoader: this.dracoLoader,
        }));

        if (source === "cesium-osm") {
            this.renderer.registerPlugin(new TrackedCesiumIonAuthPlugin({
                apiToken: cesiumIonToken,
                assetId: 96188, // Cesium OSM Buildings
            }));
        } else if (source === "google-photorealistic") {
            this.renderer.registerPlugin(new SharedGoogleCloudAuthPlugin({
                apiToken: googleApiKey,
                sharedState: googleSharedState,
            }));
        }

        this.dayNightPlugin = new TilesDayNightPlugin({source, materialMode, flatColor});
        this.renderer.registerPlugin(this.dayNightPlugin);
        this.edgesPlugin = new TilesEdgesPlugin();
        this.renderer.registerPlugin(this.edgesPlugin);
        // Fade plugin smooths LOD transitions so parent/child tile swaps are less abrupt in exports.
        this.fadePlugin = new TilesFadePlugin({
            fadeDuration: 250,
            fadeRootTiles: true,
            // Keep high enough to avoid forced "pop" fallback when many tiles transition together.
            maximumFadeOutTiles: 400,
        });
        this.renderer.registerPlugin(this.fadePlugin);

        // Tile LOD: the renderer's global screen-space-error target. Lower = sharper but more
        // (billed) tile fetches. Overrides the Google plugin's recommended 20.
        // Ordinary views load by camera frustum. Inundation can additionally
        // request a fixed region of low coastal land via setInundationRegion.
        this.renderer.errorTarget = errorTarget;
        // Keep the default traversal strategy. It loads renderable parent tiles first, then
        // progressively swaps in children as they arrive; the experimental optimized strategy
        // skips much of that parent-placeholder path, leaving temporary holes while leaves stream in.

        // Track every tile visibility state change so export settle logic can wait for transition quiescence.
        this._onTileVisibilityChange = () => {
            this.visibilityVersion++;
            this.lastVisibilityChangeAt = performance.now();
            markShadowCastersDirty(`3dTiles:${source}:visibility`);
            // A tile became visible/invisible (loaded, LOD swapped, fade step). Under
            // render-on-demand the loop may have slept after the camera settled, so
            // request a render — otherwise a late-arriving tile is in the scene graph
            // but never drawn. Cheap: during active streaming the loop is already kept
            // awake by _isUpdatePending(); once streaming stops these events stop too.
            setRenderOne(true);
        };
        this.renderer.addEventListener("tile-visibility-change", this._onTileVisibilityChange);

        // The library fires "needs-update" from its async completion callbacks —
        // a tile finished downloading+parsing, the root tileset loaded, or child
        // nodes finished processing — i.e. OUTSIDE of update(). It means "new data
        // arrived; a fresh update() traversal is required to place it in the scene".
        // This is the critical signal our settle optimization (below) must honour:
        // once the camera is static and the tileset looks settled, update() skips
        // renderer.update(). A tile that finishes loading inside that window would
        // otherwise be stuck loaded-but-invisible forever — tile-visibility-change
        // can't rescue it because that event only fires DURING update() (the very
        // call being skipped). Latch the signal so the next update() runs, and wake
        // the render loop under render-on-demand. These events stop once streaming
        // stops, so this never defeats the idle optimization.
        this._needsLibUpdate = false;
        this._onNeedsUpdate = () => {
            this._needsLibUpdate = true;
            setRenderOne(true);
        };
        this.renderer.addEventListener("needs-update", this._onNeedsUpdate);
        this.renderer.addEventListener("dispose-model", this._onNeedsUpdate);

        this.renderer.group.layers.mask = layerMask;

        // Set layer mask on all tile meshes as they load
        const useDoubleSideShadow = (source === "cesium-osm");
        this.renderer.addEventListener('load-model', ({scene, tile}) => {
            // groundBelow() takes the hit on the most detailed tile (TileGround.js).
            if (tile) scene.userData[TILE_DETAIL_KEY] = tile.geometricError;
            scene.traverse(child => {
                if (child.isMesh || child.isLine || child.isPoints) {
                    child.layers.mask = layerMask;
                    // Skip model finishes for every provider, even when tile
                    // fading or a material mode swaps the underlying material.
                    child.isSitrecTile = true;
                }
                // Match the global building opacity on freshly-streamed tiles.
                if (child.isMesh && this.opacity < 1) applyMeshOpacity(child, this.opacity);
                // V5 shadows: opt tile meshes in to cast/receive ONLY when
                // shadows are currently active. Defaults-off invariant: when
                // off this branch is a single boolean check + no writes.
                if (Globals.shadowsEnabled) {
                    if (child.isMesh) {
                        child.castShadow = true;
                        child.receiveShadow = true;
                        // OSM building tiles have inconsistent face winding —
                        // some roofs face inward, walls outward. Three.js's
                        // default shadow pass uses shadowSide=BackSide which
                        // skips outward-facing roof triangles, creating a gap
                        // between the building base and the cast shadow.
                        // DoubleSide makes both sides cast.
                        //
                        // Google Photorealistic tiles are photogrammetric
                        // meshes with consistent winding — they DON'T need
                        // DoubleSide, and applying it actually breaks self-
                        // shadow reception (the back-face depths corrupt the
                        // depth map for ground triangles in a building's
                        // shadow). Use shadowSide=DoubleSide ONLY for OSM.
                        if (useDoubleSideShadow && child.material) {
                            if (Array.isArray(child.material)) {
                                for (const m of child.material) m.shadowSide = DoubleSide;
                            } else {
                                child.material.shadowSide = DoubleSide;
                            }
                        }
                    } else if (child.isLine || child.isPoints) {
                        child.castShadow = false;
                    }
                }
            });
            // Also notify the throttle that the caster set changed.
            markShadowCastersDirty(`3dTiles:${source}:load-model`);
        });

        parentGroup.add(this.renderer.group);

        // "Flatten Trees" post-processor. Only meaningful for the photogrammetric
        // Google tiles (OSM buildings have no tree geometry), so gate by source
        // to avoid ever touching building meshes.
        this.treeFlattener = (source === "google-photorealistic" && treeFlattenParams)
            ? new TreeFlattener(treeFlattenParams, this.renderer)
            : null;
    }

    // Analyse loaded tiles within cull distance of the view camera and
    // flatten/remove trees. Cheap when nothing new is in range (per-mesh hash
    // skip). Returns the number of meshes modified this call.
    processTreeFlatten(view) {
        if (!this.treeFlattener || !view || !view.camera) return 0;
        return this.treeFlattener.processVisible(view.camera);
    }

    update(view) {
        if (!view || !view.visible || !view.camera || !view.renderer) return;
        // Ensure the camera's world matrix is current — controllers may not
        // have run yet this frame depending on node update order.
        view.camera.updateMatrixWorld();

        // Tile LOD and frustum culling have to evaluate the projection that is actually
        // DISPLAYED, not the live camera. This started as a narrow fix for the Camera Tweaks
        // xOffset/yOffset ROTATION alone (applyCameraOffset, applied at render time only), on the
        // reasoning that culling against the un-offset frustum means "the tiles actually on
        // screen never load (gaps)". That reasoning was right and the fix was too small: the
        // rendered projection also carries video zoom, matchVideoAspect letterboxing, y-compress,
        // the display-only lookAt, and — the one that bit — the video PAN, which is an asymmetric
        // frustum shift written into projectionMatrix elements[8]/[9].
        //
        // Measured on a Google-photorealistic look view at 232% video zoom with panOffsetY 0.26:
        // the camera handed to setCamera() had elements[8]/[9] = 0/0 while the displayed frustum
        // had -0.425/-1.209 — a vertical displacement of 1.21 half-heights, about 263 px on a
        // 435 px view. Tiles were loaded and healthy (1889 loaded, 0 failed) but culled against a
        // frustum that had slid off the rendered one, so the view showed correct imagery in a
        // band at the top and nothing below a straight horizontal line.
        //
        // prepareCameraForLOD() is the function that applies all of that, and is what the terrain
        // subdivision already uses ("Prepare each view's camera with effective zoom + pan for
        // accurate LOD", CNodeTerrainUI). It applies the tweak rotation ITSELF, so it REPLACES the
        // applyCameraOffset call rather than wrapping it — doing both would rotate twice.
        //
        // Scoped to views whose displayed projection actually differs from their live camera.
        // prepareCameraForLOD applies video fovCoverage and matchVideoAspect unconditionally,
        // while the render path computes fovCoverage for the look view only, so routing a plain
        // main view through it would hand its LOD a frustum its render never uses. Views with no
        // video sync and no y-compress therefore keep exactly the previous behaviour.
        const canPrepare = typeof view.prepareCameraForLOD === "function"
            && typeof view.restoreCameraAfterLOD === "function";
        const displayedDiffers = canPrepare
            && (isPanoramicCamera(view.camera) || view.syncVideoZoom || view.syncPixelZoomWithVideo || (view.yCompress ?? 1) > 1.0001);
        // prepareCameraForLOD is NOT re-entrant and does not guard itself — _lodSavedZoom is only
        // its restore marker. Callers guard externally, so only prepare (and only restore) a
        // bracket we actually opened; if the terrain pass already has one open, reuse it.
        const ownsBracket = displayedDiffers && view._lodSavedZoom === undefined;

        let savedOffsetQuat = null;
        let flatWarped = false;
        try {
            if (ownsBracket) {
                view.prepareCameraForLOD();
            } else if (!displayedDiffers && typeof view.applyCameraOffset === "function") {
                savedOffsetQuat = view.applyCameraOffset();
            }
            view.camera.updateMatrixWorld();
            // Flat Earth rendering: tile selection tests WARPED bounding
            // spheres (FlatAwareTilesRenderer's far field), so the camera
            // the library caches its frustums and positions from must be
            // the warped RENDER pose — the same bracket the terrain
            // quadtree opens (CNodeTerrainUI). Without it the far field
            // measured disc-space volumes against the globe-space camera:
            // with the disc's tangent point far from the scene, the ground
            // under the camera sat ~10,000 km from it, never refined, and
            // the look view showed sky. The warp also lands in the camera
            // fingerprint below, so toggling the mode re-traverses a
            // settled tileset. True only when warped HERE (an enclosing
            // bracket may already hold the pose), and restored in the
            // finally on the same condition.
            flatWarped = Globals.flatEarthWarpCamera?.(view.camera) === true;
            this._updateWithCurrentCamera(view);
        } finally {
            if (flatWarped) Globals.flatEarthRestoreCamera(view.camera);
            if (ownsBracket) {
                view.restoreCameraAfterLOD();
            } else if (savedOffsetQuat) {
                view.removeCameraOffset(savedOffsetQuat);
            }
            view.camera.updateMatrixWorld();
        }
    }

    _updateWithCurrentCamera(view) {

        const cam = view.camera;
        const group = this.renderer.group;
        group.updateWorldMatrix(true, false);
        const size = view.renderer.getSize(_tilesSizeTmp);
        const panoramic = isPanoramicCamera(cam) ? panoramaFor(cam) : null;
        const panoKey = panoramic ? `${panoramic.hfov}/${panoramic.vfov}` : "";
        if (panoKey) {
            const frame = getPanoramaFrame(view);
            size.y = size.x * frame.height / frame.width;
        }
        const refractionK = Sit.terrestrialRefraction ? resolveTerrestrialK(Sit) : 0;
        // Compare complete matrices: sums can cancel during a diagonal move or
        // rotation. The projection includes video pan, compression and ortho mode.
        const moved = this.renderer.cameras?.[0] !== cam || !this._lastCamMatrix
            || panoKey !== this._lastPanoramaKey
            || !this._lastCamMatrix.equals(cam.matrixWorld)
            || !this._lastProjectionMatrix.equals(cam.projectionMatrix)
            || !this._lastGroupMatrix.equals(group.matrixWorld)
            || refractionK !== this._lastRefractionK
            || size.x !== this._lastResW || size.y !== this._lastResH
            || !!Globals.flatEarthWarpSphere !== this._lastFlatMode;
        if (moved) {
            this._lastPanoramaKey = panoKey;
            (this._lastCamMatrix ??= new Matrix4()).copy(cam.matrixWorld);
            (this._lastProjectionMatrix ??= new Matrix4()).copy(cam.projectionMatrix);
            (this._lastGroupMatrix ??= new Matrix4()).copy(group.matrixWorld);
            this._lastRefractionK = refractionK;
            this._lastFlatMode = !!Globals.flatEarthWarpSphere;
            this._lastResW = size.x;
            this._lastResH = size.y;
            this._updateGraceFrames = 2;
        } else if (this._updateGraceFrames > 0) {
            this._updateGraceFrames--;
        }
        const now = performance.now();
        const fading = (this.fadePlugin?.fadingTiles || 0) > 0;
        // The library queues run independently. Waiting on network/Draco work
        // doesn't require re-selecting tens of thousands of unchanged tiles at
        // display rate. Arrivals wake immediately through needs-update. A slow
        // fallback pass also handles load failures, shared-cache eviction and
        // final queue bookkeeping that don't always emit that event.
        const pollPending = this._isUpdatePending() && now - (this._lastTraversalAt ?? -Infinity) >= 500;
        if (!moved && !this._needsLibUpdate && !fading
            && (this._updateGraceFrames ?? 0) <= 0 && !pollPending) return;
        this._needsLibUpdate = false;
        this._lastTraversalAt = now;

        // Observer-relative lift context for _terrestrialRefractionRetest,
        // resolved once per traversal from this view's camera. Null when
        // refraction is off, which keeps the retest a strict no-op.
        //
        // In flat mode the camera is already in its WARPED render pose here
        // (update() opens the bracket), which is the observer the render's
        // refraction is relative to — the flat scene hook warps the pose
        // first, then the chained refraction hook derives its uniforms from
        // it. So the one context serves both flat branches of
        // calculateTileViewError; warping the position again here would
        // double-warp it.
        _tilesCamWorldPos.setFromMatrixPosition(cam.matrixWorld);
        this.renderer._terrLiftCtx = currentTerrestrialLiftContext(_tilesCamWorldPos, cam);
        this.renderer._terrLiftCtxFlat = Globals.flatEarthWarpSphere ? this.renderer._terrLiftCtx : null;

        if (this.renderer.cameras?.length && this.renderer.cameras[0] !== cam) {
            this.renderer.deleteCamera(this.renderer.cameras[0]);
        }
        this.renderer.setCamera(cam);
        this.renderer.setResolutionFromRenderer(cam, view.renderer);
        this.renderer._panorama = panoKey ? {
            camera: cam, hfov: panoramic.hfov, vfov: panoramic.vfov,
            width: size.x, height: size.y,
            frusta: panoramaFrusta(cam, panoramic.hfov, panoramic.vfov, group.matrixWorld),
        } : null;
        // A scripted output frame may traverse many times while waiting for
        // coverage. Only the first tick advances its video-time cross-fade.
        if (this.scriptFadeStep !== undefined && this.fadePlugin?._fadeManager) {
            this.fadePlugin._fadeManager._lastTick = performance.now() - this.scriptFadeStep;
            this.scriptFadeStep = 0;
        }
        this.renderer.update();
    }

    // True while the tileset still has network/parse work or fade transitions
    // in flight — i.e. update() must keep running even with a static camera.
    // Mirrors the pending check used by getPendingLoadState().
    _isUpdatePending() {
        const r = this.renderer;
        if (!r) return false;
        const s = r.stats || {};
        const fading = this.fadePlugin?.fadingTiles || 0;
        return !!r.isLoading
            || (s.queued || 0) > 0
            || (s.downloading || 0) > 0
            || (s.parsing || 0) > 0
            || fading > 0;
    }

    /**
     * Dispose renderer resources and unregister listeners.
     * @param {Group} parentGroup
     */
    dispose(parentGroup) {
        parentGroup.remove(this.renderer.group);
        this.renderer.removeEventListener("tile-visibility-change", this._onTileVisibilityChange);
        this.renderer.removeEventListener("needs-update", this._onNeedsUpdate);
        this.renderer.removeEventListener("dispose-model", this._onNeedsUpdate);
        if (this.treeFlattener) {
            this.treeFlattener.dispose();
            this.treeFlattener = null;
        }
        this.renderer.dispose();
        if (this.dracoLoader && typeof this.dracoLoader.dispose === "function") {
            this.dracoLoader.dispose();
            this.dracoLoader = null;
        }
        this.fadePlugin = null;
        this._onTileVisibilityChange = null;
        this._onNeedsUpdate = null;
    }
}


export class CNodeBuildings3DTiles extends CNode {
    constructor(v) {
        super(v);

        this.source = v.source ?? "cesium-osm"; // "cesium-osm" or "google-photorealistic"
        this.onGroundLoadError = v.onGroundLoadError;
        this.cesiumIonToken = v.cesiumIonToken ?? null;
        this.googleApiKey = v.googleApiKey ?? null;
        // V5 material modes: "photo" (default), "flat", "halfPhoto".
        this.materialMode = v.materialMode ?? "photo";
        this.flatColor = v.flatColor ?? null;
        // Lower error increases child tile traffic. The shared Google root
        // request opens the billed session. Keep detail local to this device.
        this.errorTarget = v.errorTarget ?? 20;
        // Global building transparency, driven by the shared "Terrain Opacity" control
        // (CNodeTerrainUI). 1 = fully opaque.
        this.opacity = v.opacity ?? 1;
        // EXTRA look-view-only transparency ("Sim Opacity" under Street View Pano). The look
        // view has its own TilesRenderer (separate meshes from the main view), so multiplying
        // this in for that renderer only fades the buildings in the look view while the main
        // view stays at the global opacity. 1 = no extra fade.
        this.lookSimOpacity = v.lookSimOpacity ?? 1;

        // Shared "Edit Geometry" params. Owned by CNodeTerrainUI (which serializes
        // them) and passed in by reference so GUI edits are picked up live by
        // every per-view TreeFlattener. Includes the persistent `dabs` edit list.
        this.treeFlattenParams = v.treeFlattenParams ?? makeDefaultTreeFlattenParams();
        if (!Array.isArray(this.treeFlattenParams.dabs)) this.treeFlattenParams.dabs = [];
        // World-space form of the dab list (LLA → ECEF), rebuilt when it changes.
        this._dabsWorld = [];
        this._lastDab = null;
        this.rebuildDabsWorld();

        this.group = new Group();
        this.group.layers.mask = LAYER.MASK_MAIN | LAYER.MASK_LOOK;
        GlobalScene.add(this.group);
        // Tile materials are swapped to DayNightStandardMaterial (already patched)
        // by TilesDayNightPlugin as they stream in; thousands of meshes, so prune.
        excludeFromTerrestrialRefraction(this.group);

        this._perView = {}; // keyed by view id
        this._initialized = false;
        // Ground points that must have full tile detail (setGroundAnchor): id -> world point.
        this._groundAnchors = new Map();

        this.updateWhilePaused = true;

        this.initTilesRenderers();

        // Manual-edit brush. Installs document-level pointer listeners that only
        // act while the Tree Removal "Manual Edit" checkbox is on.
        this.manualBrush = new TreeManualBrush(this);
    }

    // Resolve which source to actually use: prefer the requested source,
    // but fall back to whatever has a valid API key configured.
    resolveSource() {
        if (this.source === "cesium-osm" && this.cesiumIonToken) return "cesium-osm";
        if (this.source === "google-photorealistic" && this.googleApiKey) return "google-photorealistic";
        // Requested source not available, try the other one
        if (this.googleApiKey) return "google-photorealistic";
        if (this.cesiumIonToken) return "cesium-osm";
        return null;
    }

    addViewRenderer(id, source = this._activeSource) {
        if (!source || this._perView[id]) return;
        const shared = source === "google-photorealistic"
            ? getSharedGooglePhotorealisticState(this.googleApiKey) : null;
        const mask = id === "mainView" ? LAYER.MASK_MAIN : LAYER.MASK_LOOK;
        const pv = this._perView[id] = new PerViewTiles(
            this.group, mask, source, this.cesiumIonToken, this.googleApiKey, shared,
            this.materialMode, this.flatColor, this.treeFlattenParams, this._effectiveOpacity(id),
            this.errorTarget, tileCacheBudgetForView(id)
        );
        if (source === "google-photorealistic" && this.onGroundLoadError) {
            // The initial tileset has no parent to fall back to. A failed child
            // tile has a non-null tile and must not disable the whole layer.
            pv.onLoadError = ({tile}) => {
                if (tile === null && this._perView[id] === pv) this.onGroundLoadError(this, id);
            };
            pv.renderer.addEventListener("load-error", pv.onLoadError);
        }
        this.trackGround?.attach(pv);
        this.updateWhilePaused = true;
    }

    syncLookRenderers(views) {
        const owners = this.viewOwners ??= new Map();
        owners.clear();
        const unique = [];
        const video = NodeMan.get("mirrorVideo", false) ?? NodeMan.get("video", false);
        const linked = v => (v.syncVideoZoom || v.syncPixelZoomWithVideo)
            && (video?.panOffsetX || video?.panOffsetY || (NodeMan.get("videoZoom", false)?.v0 ?? 100) !== 100)
            || v.id === "lookView" && (video?.fovCoverage ?? 1) !== 1;
        for (const view of views) {
            if (!view.visible) continue;
            const same = unique.find(other => other.cameraNode === view.cameraNode
                && other.widthPx === view.widthPx && other.heightPx === view.heightPx
                && (other.yCompress ?? 1) === (view.yCompress ?? 1)
                && !other.fovOverride && !view.fovOverride
                && !other.displayLookAt && !view.displayLookAt
                && !other.camera.view?.enabled && !view.camera.view?.enabled
                && !linked(other) && !linked(view));
            if (same) {
                owners.set(view.id, same.id);
            } else {
                unique.push(view);
                this.addViewRenderer(view.id);
            }
        }
    }

    // Look panes share a layer bit. Scope their independently refined meshes
    // to this draw so coarse geometry cannot obscure a sibling's fine tiles.
    scopeView(id) {
        id = this.viewOwners?.get(id) ?? id;
        if (!this._perView[id] || Object.keys(this._perView).length <= 2) return;
        const hidden = [];
        for (const [key, pv] of Object.entries(this._perView)) {
            if (key !== id && pv.renderer.group.visible) {
                hidden.push(pv.renderer.group);
                pv.renderer.group.visible = false;
            }
        }
        return () => { for (const group of hidden) group.visible = true; };
    }

    initTilesRenderers() {
        this.disposeTilesRenderers();

        const activeSource = this.resolveSource();
        if (!activeSource) {
            console.warn("CNodeBuildings3DTiles: No API keys configured. Buildings will not load.");
            return;
        }

        this.trackGround = activeSource === "google-photorealistic" ? new TrackGroundCache(this) : null;
        this.addViewRenderer("mainView", activeSource);
        this.addViewRenderer("lookView", activeSource);
        this._initialized = true;
        this._activeSource = activeSource;

        console.log("CNodeBuildings3DTiles: Initialized with source=" + activeSource
            + (activeSource !== this.source ? " (requested " + this.source + ")" : ""));
    }

    disposeTilesRenderers() {
        this.trackGround?.dispose();
        this.trackGround = null;
        if (Object.keys(this._perView).length > 0) {
            markShadowCastersDirty(`${this.id}:disposeTilesRenderers`);
        }
        for (const pv of Object.values(this._perView)) {
            if (pv.onLoadError) pv.renderer.removeEventListener("load-error", pv.onLoadError);
            pv.dispose(this.group);
        }
        this._perView = {};
        this._initialized = false;
    }

    // V5 shadows: walk already-loaded tile meshes and flip cast/receiveShadow.
    // §0 invariant: if shadows have never been on AND aren't on now, no traversal.
    refreshShadowFlags() {
        if (!Globals.shadowsEnabled && !this._didEverEnableShadows) return;
        if (Globals.shadowsEnabled) this._didEverEnableShadows = true;
        const want = Globals.shadowsEnabled;
        const useDoubleSideShadow = (this._activeSource === "cesium-osm");
        for (const pv of Object.values(this._perView)) {
            if (!pv.renderer || typeof pv.renderer.forEachLoadedModel !== "function") continue;
            pv.renderer.forEachLoadedModel(scene => {
                scene.traverse(child => {
                    if (child.isMesh) {
                        child.castShadow = want;
                        child.receiveShadow = want;
                        if (want && useDoubleSideShadow && child.material) {
                            if (Array.isArray(child.material)) {
                                for (const m of child.material) m.shadowSide = DoubleSide;
                            } else {
                                child.material.shadowSide = DoubleSide;
                            }
                        } else if (want && !useDoubleSideShadow && child.material) {
                            // Clear DoubleSide if we previously had it (e.g.
                            // after source switch from OSM to Google).
                            if (Array.isArray(child.material)) {
                                for (const m of child.material) m.shadowSide = null;
                            } else {
                                child.material.shadowSide = null;
                            }
                        }
                    } else if (child.isLine || child.isPoints) {
                        child.castShadow = false;
                    }
                });
            });
        }
        markShadowCastersDirty(`${this.id}:refreshShadowFlags`);
    }

    // Toggle shader-based wireframe edge rendering on all tile meshes.
    // Edges only apply to OSM buildings — Google Photorealistic tiles are
    // terrain imagery where wireframe edges are not meaningful.
    setShowEdges(show) {
        this._showEdges = show;
        const effective = show && this._activeSource === "cesium-osm";
        const firstPv = Object.values(this._perView)[0];
        if (firstPv?.edgesPlugin) {
            firstPv.edgesPlugin.setVisible(effective);
        }
    }

    // V5 material modes. Updates plugin state for FUTURE tile loads only.
    // To re-style already-loaded tiles the user must toggle buildings off/on
    // (re-walking loaded tiles would orphan TilesFadePlugin entries).
    setMaterialMode(mode, flatColor) {
        this.materialMode = mode ?? "photo";
        if (flatColor !== undefined) this.flatColor = flatColor;
        for (const pv of Object.values(this._perView)) {
            if (pv.dayNightPlugin?.setMaterialMode) {
                pv.dayNightPlugin.setMaterialMode(this.materialMode, this.flatColor);
            }
        }
    }

    // Shade water on the tiles themselves (CNodeWaterReflection).
    //
    // Google Photorealistic tiles REPLACE the terrain — CNodeTerrainUI hides the
    // whole quadtree while they are active — so the water shader, which lives in
    // the terrain tile material, has nothing left to draw on and the sea reverts
    // to Google's baked photograph of it. This puts the same shading on the
    // tiles' own material instead, gated on a geographic water mask.
    //
    // A compiled-in branch, so it is set once when the effect is switched on
    // rather than tested every frame; the plugin re-walks loaded tiles because
    // over a settled view none of them would otherwise be re-created.
    setTileWater(on) {
        this._tileWater = !!on;
        for (const pv of Object.values(this._perView)) {
            pv.dayNightPlugin?.setTileWater?.(this._tileWater);
        }
    }

    setCityLights(on) {
        for (const pv of Object.values(this._perView)) pv.dayNightPlugin?.setCityLights?.(on);
    }

    // Effective opacity for one view's tiles: the global opacity, times the look-view-only
    // sim fade for the look view's renderer.
    _effectiveOpacity(viewId) {
        return viewId === "lookView" ? this.opacity * this.lookSimOpacity : this.opacity;
    }

    // Re-apply the effective opacity to one per-view renderer's currently-loaded tiles, and
    // store it on the per-view so tiles that stream in later match (load-model handler).
    _applyOpacityToPerView(viewId) {
        const pv = this._perView[viewId];
        if (!pv) return;
        const eff = this._effectiveOpacity(viewId);
        pv.opacity = eff;
        if (pv.renderer && pv.renderer.group) {
            pv.renderer.group.traverse(child => {
                if (child.isMesh && child.material) applyMeshOpacity(child, eff);
            });
        }
    }

    // Global building transparency (shared "Terrain Opacity" control) — both views.
    setOpacity(opacity) {
        this.opacity = opacity;
        for (const id in this._perView) this._applyOpacityToPerView(id);
        setRenderOne(true);
    }

    // Look-view-only building transparency ("Sim Opacity" under Street View Pano) — fades the
    // look view's tiles (so the Street View panorama shows through) without touching mainView.
    setLookSimOpacity(opacity) {
        this.lookSimOpacity = opacity;
        this._applyOpacityToPerView("lookView");
        setRenderOne(true);
    }

    // Tile LOD detail = the renderer's global screen-space-error target (px). Lower = sharper but
    // more billed Google tile fetches. Ordinary frustum-based loading. Forces a fresh LOD pass.
    setErrorTarget(errorTarget) {
        this.errorTarget = errorTarget;
        for (const pv of Object.values(this._perView)) {
            pv.renderer.errorTarget = errorTarget;
            pv._needsLibUpdate = true;   // wake the settle optimization so update() re-evaluates LOD
        }
        setRenderOne(true);
    }

    // --- Flatten Trees control surface (called from CNodeTerrainUI) ---

    // Toggle the feature. Turning it OFF restores all modified tiles; turning
    // it ON wakes the loop so update() starts processing in-range tiles.
    setTreeFlattenEnabled(on) {
        this.treeFlattenParams.flattenTrees = on;
        if (!on) {
            this.restoreTreeFlatten();
        } else {
            setRenderOne(true);
        }
    }

    // A heuristic parameter changed: restore originals so stale edits revert,
    // then wake the loop to re-process with the new param hash.
    applyTreeFlattenParams() {
        if (this.treeFlattenParams.flattenTrees) {
            this.restoreTreeFlatten();
            setRenderOne(true);
        }
    }

    // Manual Edit toggled. The brush reads treeFlattenParams.manualEdit live, so
    // we just keep the flag in sync and wake the loop (so the suspended/resumed
    // auto pass re-evaluates on the next frame).
    setManualEditEnabled(on) {
        this.treeFlattenParams.manualEdit = on;
        if (!on && this.manualBrush) this.manualBrush.hidePreview();
        setRenderOne(true);
    }

    // Renderer group for a view, only when that view carries a Google
    // TreeFlattener (manual editing is meaningless for OSM buildings). Used by
    // the manual brush to raycast tile geometry.
    getViewRendererGroup(viewId) {
        const pv = this._perView[viewId];
        return (pv && pv.treeFlattener) ? pv.renderer.group : null;
    }

    // Walk every currently-loaded tile mesh across ALL per-view renderers. Each
    // view holds the tiles at its OWN LOD, so the same ground can be loaded twice
    // with separate geometry AND separate textures — anything that edits loaded
    // tiles has to visit both or the two views disagree. Used by "Paint On Ground"
    // (CGroundPainter) to replay its dabs into the tile textures; unlike the tree
    // flattener this is not gated on the source, since painting imagery is just as
    // meaningful for Cesium OSM buildings as for Google photogrammetry.
    forEachLoadedTileMesh(callback) {
        for (const pv of Object.values(this._perView)) {
            if (!pv.renderer) continue;
            pv.renderer.forEachLoadedModel((scene) => {
                scene.traverse((o) => {
                    if (o.isMesh && o.geometry) callback(o);
                });
            });
        }
    }

    // Record a manual brush stroke as a persistent dab (world-space sphere). The
    // actual geometry edit is done by the per-frame reapply pass (update()), which
    // also re-applies to tiles as they stream in. Deduped against the previous dab
    // so a drag doesn't store hundreds of overlapping spheres. Stored as lat/lon/alt
    // (frame-independent) for serialization.
    applyManualBrush(worldCenter, radius, actionOverride) {
        const action = actionOverride || this.treeFlattenParams.action;
        const last = this._lastDab;
        if (last && last.a === action && last.r === radius
            && last.center.distanceTo(worldCenter) < radius * 0.3) {
            return 0; // too close to the previous dab — skip
        }
        const lla = ECEFToLLAVD_radii(worldCenter);
        const dab = {
            lla: [+lla.x.toFixed(7), +lla.y.toFixed(7), +lla.z.toFixed(2)],
            r: radius,
            a: action,
        };
        const entry = {center: worldCenter.clone(), r: radius, a: action};
        // For snap, find the true ground NOW (cross-mesh, since canopy and street
        // are separate tile meshes) and persist it as the ground altitude `g`, so it
        // stays stable as tiles stream / on reload. entry.floorH is the world height.
        if (action === "snap") {
            const gr = this._groundFloorH(worldCenter);
            if (gr) {
                dab.g = +ECEFToLLAVD_radii(gr.point).z.toFixed(2);
                entry.floorH = gr.floorH;
            }
        }
        this.treeFlattenParams.dabs.push(dab);
        this._dabsWorld.push(entry);
        this._lastDab = entry;
        // Apply to currently-loaded tiles right now for immediate feedback. This
        // is idempotent via the DAB_COUNT stamps, so the per-frame reapply pass
        // (which catches tiles that stream in later) won't double-apply.
        let edited = 0;
        for (const pv of Object.values(this._perView)) {
            if (pv.treeFlattener) edited += pv.treeFlattener.reapplyDabs(this._dabsWorld, Infinity);
        }
        setRenderOne(true);
        return edited;
    }

    // Rebuild the world-space dab cache from the serialized lat/lon/alt list.
    // Called on construction, after deserialize, and on ellipsoid/radii change.
    rebuildDabsWorld() {
        const dabs = this.treeFlattenParams.dabs || [];
        this._dabsWorld = dabs.map(d => {
            const center = RLLAToECEF_radii(d.lla[0] * DEG2RAD, d.lla[1] * DEG2RAD, d.lla[2]);
            const entry = {center, r: d.r, a: d.a};
            // Persisted snap ground altitude → world floor height (along up at center).
            if (d.g !== undefined) {
                const groundWorld = RLLAToECEF_radii(d.lla[0] * DEG2RAD, d.lla[1] * DEG2RAD, d.g);
                entry.floorH = groundWorld.dot(getLocalUpVector(center));
            }
            return entry;
        });
        this._lastDab = this._dabsWorld.length ? this._dabsWorld[this._dabsWorld.length - 1] : null;
    }

    // Cross-mesh ground for a snap dab at worldCenter: the lowest ORIGINAL vertex
    // world-height (along the geodetic up) within GROUND_SEARCH_RADIUS, across the
    // per-view renderers. Returns {floorH, point} or null.
    _groundFloorH(worldCenter) {
        const up = getLocalUpVector(worldCenter);
        let best = null, bestH = Infinity;
        for (const pv of Object.values(this._perView)) {
            if (!pv.treeFlattener) continue;
            const p = pv.treeFlattener.lowestGroundPoint(worldCenter, up, GROUND_SEARCH_RADIUS);
            if (p) { const h = p.dot(up); if (h < bestH) { bestH = h; best = p.clone(); } }
        }
        return best ? {floorH: bestH, point: best} : null;
    }

    // Ground directly below an ECEF world point, taken from the actual loaded 3D
    // tile geometry (the rendered buildings/photogrammetry surface) — but only when
    // the tile is a believable refinement of the elevation-map ground. Casts a ray
    // straight down along the geodetic -up and returns the polygon intersection whose
    // height is CLOSEST to the elevation-map ground (the street/tarmac level), or
    // null if there is no tile loaded below yet OR the best hit is wildly off (see
    // GROUND_TOLERANCE below) — in which case the caller falls back to the elevation
    // map. Returns a fresh ECEF Vector3.
    //
    // Why anchor to the elevation map and not just take the highest or lowest hit:
    //   - LOWEST dips through a building's watertight shell to a sub-surface skirt
    //     polygon BELOW the surrounding tarmac → an AGL witness / WASD walker ends up
    //     inside or under the building.
    //   - HIGHEST grabs a building ROOF — though see the caveat below: over a
    //     building footprint the roof is the ONLY hit, so nothing can avoid it.
    //   - Worst of all, 3D tiles stream coarse→fine: a coarse ancestor tile covering a
    //     continent-scale region is ~planar and, sampled away from its centre, sits
    //     TENS OF KILOMETRES below the true surface (measured: −50 km at Copenhagen).
    //     Min/max/closest over those garbage hits is meaningless, and the one-shot AGL
    //     refine would latch onto it ("458 ft agl", or worse, underground).
    // The elevation map is buildings-free, complete, and always ~ground level, so it
    // is the reliable anchor: pick the tile hit nearest it, and REJECT entirely if even
    // the nearest is implausibly far (coarse-tile garbage / a tall roof). When a real
    // fine tile is loaded the tarmac is within a metre or two and still wins on detail.
    //
    // BUT BE PRECISE ABOUT WHAT THIS RETURNS. Google photogrammetry is a SINGLE DRAPED
    // mesh: a building is a bump in the surface, with no street underneath. Measured
    // over Torrance, a straight-down ray returned exactly ONE hit at all 144 points
    // sampled. So over a building footprint there is no street hit to prefer, the
    // arbitration above degenerates to "return the only hit", and GROUND_TOLERANCE
    // then accepts any structure shorter than 40 m. This is really
    // "visible surface below", not "ground below", and the tolerance rejects gross
    // coarse-LOD error, NOT buildings.
    //
    // That is the RIGHT answer for the callers here — the draped surface is the only
    // OCCUPIABLE surface, so a WASD walker crossing a footprint should rise onto the
    // roof, and "true ground" would put them inside the watertight shell (the LOWEST
    // failure above). AGL then reads as radar-altimeter clearance above the first
    // visible surface. Just never wire this into something promising bare terrain.
    //
    // this.group recursively holds every loaded tile mesh for all per-view
    // TilesRenderers, so intersectObject(group, true) covers them all.
    // How far a tile ground hit may deviate from the elevation map and still be
    // accepted by groundBelow(). Exposed so callers can bound the search: a point
    // more than this above the elevation ground cannot be below any tile ground we
    // would accept, so they can skip the raycast. Read through the node rather than
    // imported — this module already imports threeExt, so the reverse import would
    // be a cycle.
    get groundTolerance() {
        return GROUND_TOLERANCE;
    }

    groundBelow(worldPos) {
        if (!this.group || this.group.children.length === 0) return null;
        const up = getLocalUpVector(worldPos);
        // Start well above the query point so we still catch the ground if the
        // camera has dipped slightly below the surface; the ray is unbounded below.
        const origin = worldPos.clone().addScaledVector(up, 1000);
        _groundRaycaster.set(origin, up.clone().negate());
        _groundRaycaster.layers.mask = LAYER.MASK_MAIN | LAYER.MASK_LOOK;
        _groundRaycaster.firstHitOnly = false; // we need every hit to pick the best
        // intersectDisplayed, NOT intersectObject(group, true): the group also holds
        // the LOD levels the renderer has stopped drawing (measured: 107 of 618 tiles
        // hidden in the main view, 99 of 407 in the look view), and Three.js raycasting
        // ignores .visible. The elevation-map arbitration below rejects the gross cases
        // — a hidden hit 4,920 m underground was correctly thrown out — but it only
        // establishes PLAUSIBLE ground, not DISPLAYED ground: a hidden coarse ancestor
        // that happens to sit nearer the elevation map than the displayed fine tile
        // would win, and within GROUND_TOLERANCE nothing would catch it. Since what
        // this function actually returns is the visible surface below (see the header),
        // geometry that is not being drawn has no business in the hit list.
        const hits = intersectDisplayed(this.group, _groundRaycaster);
        if (hits.length === 0) return null;

        // Reference: the smooth elevation-map ground at this column (buildings-free).
        // It is a sanity gate only: a hit farther than GROUND_TOLERANCE from it is
        // coarse-streaming-tile garbage or a tall roof, and with no hit inside the
        // band the caller uses the elevation map.
        //
        // Inside the band the hit on the MOST DETAILED tile wins. Each view has its own
        // renderer and its own level of detail, so this column holds one surface for
        // each view. "Nearest to the elevation map" chose between them by accident
        // (measured: a fine tile 0.430 m above the map lost to a coarse tile 0.419 m
        // below it), and the zoom of one view then moved an above-ground camera that
        // another view showed.
        const refH = getPointBelow(worldPos).dot(up);
        const best = pickGroundHit(hits.length,
            hitIndex => hits[hitIndex].point.dot(up),
            hitIndex => tileDetailOf(hits[hitIndex].object),
            refH, GROUND_TOLERANCE);
        if (best < 0) return null;
        return hits[best].point.clone();
    }

    // Ask for full tile detail in the column of ground under one point, in every
    // view's renderer, whatever the views show. Each anchor costs a column of about
    // 20 tiles in each renderer, so the caller decides who needs one: today only a
    // Camera or Target position that is in use (CNodePositionLLA._syncGroundAnchor).
    // It calls this with its own id on each frame; the call costs nothing when the
    // point did not move. Without it the most detailed tile under a camera that
    // looks at the horizon loads only while some view looks down at that place, so
    // the height of the camera would depend on where the views looked before.
    //
    // `point` is a ground point in world coordinates (the elevation-map ground is
    // near enough: the column reaches GROUND_TOLERANCE above and below it).
    // Reflective objects use the same plugin, with a bounded region at
    // the object instead of a full-detail column under the observer.
    setGroundAnchor(id, point, reflectionSize = 0) {
        const anchor = this._groundAnchors.get(id);
        if (anchor) {
            if (anchor.reflectionSize === reflectionSize && anchor.point.distanceToSquared(point) < 0.01) return;
            anchor.reflectionSize = reflectionSize;
            anchor.point.copy(point);
            anchor.moved = true;
        } else {
            this._groundAnchors.set(id, {point: point.clone(), moved: true, reflectionSize});
        }
        this._groundAnchorsDirty = true;
    }

    clearGroundAnchor(id) {
        if (this._groundAnchors.delete(id)) this._groundAnchorsDirty = true;
    }

    // Bring each renderer's load regions in line with the anchors. A renderer made
    // after the anchors (a view that opens later) has no regions yet, so it is
    // brought in line on its first frame.
    _syncGroundAnchors() {
        for (const pv of Object.values(this._perView)) {
            if (!this._groundAnchorsDirty && pv.groundAnchorRegions) continue;
            if (!pv.groundAnchorRegions) {
                pv.groundAnchorRegions = new Map();
                pv.groundAnchorPlugin = new LoadRegionPlugin();
                pv.groundAnchorPlugin.name = "GROUND_ANCHOR_LOAD_REGION";
                pv.renderer.registerPlugin(pv.groundAnchorPlugin);
            }
            pv.renderer.group.updateWorldMatrix(true, false);
            const toLocal = pv.renderer.group.matrixWorld.clone().invert();
            for (const [id, region] of pv.groundAnchorRegions) {
                if (this._groundAnchors.has(id)) continue;
                pv.groundAnchorPlugin.removeRegion(region);
                pv.groundAnchorRegions.delete(id);
            }
            for (const [id, anchor] of this._groundAnchors) {
                const region = pv.groundAnchorRegions.get(id);
                if (region && !anchor.moved) continue;
                const point = anchor.point.clone().applyMatrix4(toLocal);
                if (anchor.reflectionSize && region instanceof ReflectionRegion) {
                    region.sphere.center.copy(point);
                    region.resolution = anchor.reflectionSize;
                } else if (!anchor.reflectionSize && region instanceof GroundAnchorRegion) {
                    region.setColumn(point, getLocalUpVector(anchor.point).transformDirection(toLocal));
                } else {
                    if (region) pv.groundAnchorPlugin.removeRegion(region);
                    const added = anchor.reflectionSize
                        ? new ReflectionRegion(point, anchor.reflectionSize)
                        : new GroundAnchorRegion(point, getLocalUpVector(anchor.point).transformDirection(toLocal), GROUND_TOLERANCE);
                    pv.groundAnchorRegions.set(id, added);
                    pv.groundAnchorPlugin.addRegion(added);
                }
            }
            pv._needsLibUpdate = true;
        }
        for (const anchor of this._groundAnchors.values()) anchor.moved = false;
        this._groundAnchorsDirty = false;
    }

    // The tile surface moved because it was EDITED, not because tiles streamed.
    // update()'s settle edge cannot see that: every path below mutates loaded
    // geometry synchronously and idempotently, so the per-frame reapply pass that
    // would raise `active` finds nothing left to do and the edge never fires.
    // Tree flattening and the Remove Geometry brush move the ground by metres, and
    // anything standing on it — a synthetic building — has to hear about it.
    announceSurfaceEdited() {
        this.trackGround?.invalidate();
        EventManager.dispatchEvent("visibleGroundChanged", this);
    }

    // "Apply Edits" toggle. Restore so the change shows immediately; the update
    // reapply pass re-applies when on, and leaves geometry original when off.
    setApplyEdits(on) {
        this.treeFlattenParams.applyEdits = on;
        for (const pv of Object.values(this._perView)) {
            if (pv.treeFlattener) pv.treeFlattener.restoreAll();
        }
        setRenderOne(true);
        this.announceSurfaceEdited();
    }

    // "Restore Geometry" — reset everything: drop the saved dab list and restore
    // all tiles to their original geometry (the auto pass re-runs if still on).
    clearAllEdits() {
        const before = this.snapshotDabs();
        this.restoreDabsState([]);
        if (before.length) UndoManager.add({
            description: "Restore terrain geometry",
            undo: () => this.restoreDabsState(before),
            redo: () => this.restoreDabsState([]),
        });
    }

    // --- Undo/redo for manual brush strokes ---------------------------------
    // The dab list is append-only and applied idempotently per tile mesh (each
    // mesh carries a DAB_COUNT stamp; reapplyDabs only adds the new tail). So
    // there is no "remove the last dab" operation — changing the list to any
    // earlier or later state means restoring all tiles to their original
    // geometry and replaying the chosen dab set from scratch. snapshotDabs() +
    // restoreDabsState() are the primitives; the brush snapshots before a stroke
    // and calls commitStrokeUndo() after, collapsing the whole gesture (which may
    // append many deduped dabs) into a single undo entry.

    // Deep copy of the serialized dab list (plain {lla:[..], r, a, g?} objects).
    snapshotDabs() {
        return this.treeFlattenParams.dabs.map(d => ({...d, lla: [...d.lla]}));
    }

    // Replace the dab list with a snapshot, rebuild the world-space cache, then
    // restore original geometry and replay the chosen dabs onto all loaded tiles
    // so the result is visible immediately. Used by both undo and redo.
    restoreDabsState(snapshot) {
        if (this.manualBrush) this.manualBrush.hidePreview();
        this.treeFlattenParams.dabs = snapshot.map(d => ({...d, lla: [...d.lla]}));
        this.rebuildDabsWorld();
        for (const pv of Object.values(this._perView)) {
            if (pv.treeFlattener) pv.treeFlattener.restoreAll();
        }
        // Replay the reduced/expanded set now (the per-frame reapply pass in
        // update() would otherwise catch it, but immediate feedback is nicer).
        // Gated by "Apply Edits" so an undo while edits are hidden stays hidden.
        if (this.treeFlattenParams.applyEdits !== false && this._dabsWorld.length > 0) {
            for (const pv of Object.values(this._perView)) {
                if (pv.treeFlattener) pv.treeFlattener.reapplyDabs(this._dabsWorld, Infinity);
            }
        }
        setRenderOne(true);
        this.announceSurfaceEdited();
    }

    // Push an undo action for a completed brush stroke. `before` is the snapshot
    // taken at pointer-down; the current dab list is the "after" state. No-op if
    // the stroke appended nothing (e.g. a click that hit only sky, or every dab
    // was deduped away) so empty gestures don't clutter the undo stack.
    commitStrokeUndo(before) {
        const after = this.snapshotDabs();
        if (after.length === before.length) return;
        UndoManager.add({
            description: "Remove Geometry brush stroke",
            undo: () => this.restoreDabsState(before),
            redo: () => this.restoreDabsState(after),
        });
        // End of the stroke, not each dab: applyManualBrush() runs on every pointer
        // move, and re-snapping a building per dab would rebuild its mesh dozens of
        // times a second to no visible benefit. The early return above is the right
        // gate — a stroke that appended no dab edited no geometry.
        this.announceSurfaceEdited();
    }

    // Non-destructive hover preview: hide the triangles the brush covers in the
    // HOVERED view's renderer only (each view holds the tiles at its own LOD, so
    // previewing both overlays a different-LOD wireframe that doesn't match the
    // displayed solid) and collect their edges for the wireframe ghost. Returns a
    // flat [x,y,z,...] array of world-space line-segment positions.
    previewManualBrush(worldCenter, radius, viewId, action) {
        const positions = [];
        const pv = this._perView[viewId];
        if (pv && pv.treeFlattener) {
            pv.treeFlattener.previewBrush(worldCenter, radius, action || this.treeFlattenParams.action, positions);
        }
        return positions;
    }

    // Restore any geometry hidden by previewManualBrush across all views.
    clearManualBrushPreview() {
        let restored = false;
        for (const pv of Object.values(this._perView)) {
            if (pv.treeFlattener) restored = pv.treeFlattener._restorePreview() || restored;
        }
        return restored;
    }

    // Restore every modified tile in every view to its original geometry.
    restoreTreeFlatten() {
        if (this.manualBrush) this.manualBrush.hidePreview(); // drop any hover ghost first
        for (const pv of Object.values(this._perView)) {
            if (pv.treeFlattener) pv.treeFlattener.restoreAll();
        }
        setRenderOne(true);
    }

    // Switch between data sources at runtime
    setSource(source) {
        if (source === this.source) return;
        this.source = source;
        this.initTilesRenderers();
        // Re-apply edge setting — edges are only valid for OSM source
        if (this._showEdges !== undefined) {
            this.setShowEdges(this._showEdges);
        }
    }

    // A fixed, bounded detail region for inundation. It refines the coastline
    // independently of the current camera, using only one view's tile cache.
    // Unknown land outside loaded coverage remains closed in the flood solver.
    setInundationRegion(center = null, radius = 0, errorTarget = 5, grid = null) {
        const activeViews = Object.keys(this._perView).filter(id => NodeMan.get(id, false)?.visible);
        const viewId = activeViews.includes("lookView") ? "lookView" : activeViews[0];
        for (const [id, pv] of Object.entries(this._perView)) {
            if (!center || !grid?.heights || radius <= 0 || this.source !== "google-photorealistic" || id !== viewId) {
                if (pv.inundationLoadPlugin) {
                    pv.renderer.unregisterPlugin(pv.inundationLoadPlugin);
                    pv.inundationLoadPlugin = null;
                    pv.inundationRegion = null;
                    pv._needsLibUpdate = true;
                }
                continue;
            }
            pv.renderer.group.updateWorldMatrix(true, false);
            const localCenter = center.clone().applyMatrix4(pv.renderer.group.matrixWorld.clone().invert());
            if (!pv.inundationLoadPlugin) {
                pv.inundationRegion = new InundationLoadRegion({sphere: new Sphere(localCenter, radius), errorTarget}, pv.renderer);
                pv.inundationRegion.setGrid(grid);
                pv.inundationLoadPlugin = new LoadRegionPlugin({regions: [pv.inundationRegion]});
                pv.inundationLoadPlugin.name = "INUNDATION_LOAD_REGION";
                pv.renderer.registerPlugin(pv.inundationLoadPlugin);
                pv._needsLibUpdate = true;
            } else {
                const region = pv.inundationRegion;
                if (!region.sphere.center.equals(localCenter) || region.sphere.radius !== radius || region.errorTarget !== errorTarget) {
                    region.sphere.set(localCenter, radius);
                    region.errorTarget = errorTarget;
                    pv._needsLibUpdate = true;
                }
                if (region.setGrid(grid)) pv._needsLibUpdate = true;
                if (region.advance(grid, pv)) pv._needsLibUpdate = true;
            }
        }
    }

    inundationCacheFull() {
        return Object.values(this._perView).some(pv => pv.inundationRegion?.schedule.cacheLimited);
    }

    inundationLoading() {
        return Object.values(this._perView).some(pv => pv.inundationRegion?.schedule.current);
    }

    update(f) {
        super.update(f);

        if (!this._initialized) return;

        const views = NodeMan.get("lookView", false)?.lookSystem?.views;
        if (views) this.syncLookRenderers(views);
        this._syncGroundAnchors();

        let active = false;
        // Automatic analysis is suspended while Manual Edit is on — the brush is
        // the sole editor then, so the auto pass can't clobber painted edits.
        const flattenOn = this.treeFlattenParams
            && this.treeFlattenParams.flattenTrees
            && !this.treeFlattenParams.manualEdit;
        // Re-apply the persistent manual edits as tiles stream in. Runs whether or
        // not Manual Edit is on (the edits are committed state); gated by the
        // "Apply Edits" toggle.
        const applyDabs = this.treeFlattenParams.applyEdits !== false && this._dabsWorld.length > 0;
        let flattened = 0;
        for (const [viewId, pv] of Object.entries(this._perView)) {
            if (this.viewOwners?.has(viewId)) continue;
            const view = NodeMan.get(viewId, false);
            pv.update(view);
            if (view?.visible && ((pv._updateGraceFrames ?? 0) > 0 || pv._isUpdatePending())) active = true;
            // Tree flattening runs even when the camera is static + tileset
            // settled (pv.update may early-return), so tiles that finished
            // loading after the camera stopped still get processed.
            if (flattenOn) flattened += pv.processTreeFlatten(view);
            if (applyDabs && pv.treeFlattener) flattened += pv.treeFlattener.reapplyDabs(this._dabsWorld);
        }
        // If we modified geometry, draw it; and keep the loop awake one more pass
        // in case there are more in-range tiles past this call's per-pass budget.
        if (flattened > 0) {
            setRenderOne(true);
            active = true;
        }

        // Per-frame manual-brush preview refresh — tracks the cursor surface as
        // the camera moves with the mouse held still. Cheap no-op when off.
        if (this.manualBrush) this.manualBrush.refreshPreview();

        // Self-disable the paused keep-alive once the tileset is fully settled and
        // the camera is static, so the render loop can actually sleep
        // (shouldSleepAnimationLoop needs hasPausedBackgroundWork()===false). While
        // asleep, a camera move (controls -> setRenderOne) or a tile-visibility change
        // (load / LOD swap / fade -> setRenderOne in _onTileVisibilityChange) wakes the
        // loop, which re-runs this update, re-detects work via the per-view
        // grace/pending check above, and re-arms.
        if (this.trackGround?.update()) active = true;
        this.updateWhilePaused = active || this.inundationLoading();

        // Tile geometry stops moving the moment `active` falls away: nothing queued,
        // downloading, parsing or fading, and no LOD swap left in flight. Announce
        // that edge for anything anchored to the tile SURFACE rather than to the
        // elevation map. Synthetic buildings need it because a saved sitch
        // deserializes long before the first tile arrives, so their initial snap has
        // only the elevation map to reach — metres from what is on screen here.
        // CNodeTerrainUI raises the same event when the tiles/basemap swap changes
        // WHICH surface is the ground.
        const settled = this._wasStreaming === true && !active;
        this._wasStreaming = active;
        if (settled) EventManager.dispatchEvent("visibleGroundChanged", this);
    }

    // The tile node normally runs before the camera controllers. Traverse
    // again with the cameras that will draw this frame. While a movie
    // waits, this can install parsed tiles and request their children without
    // running the whole scene graph or drawing any of the views.
    advanceExportTiles(viewIds, finishFades, frame) {
        // Object controllers may have moved after the tiles node updated.
        if (this._groundAnchorsDirty) this._syncGroundAnchors();
        const filter = viewIds?.length ? new Set(viewIds.map(id => this.viewOwners?.get(id) ?? id)) : null;
        let changed = false, pending = false, backlog = 0;
        for (const [id, pv] of Object.entries(this._perView)) {
            if (this.viewOwners?.has(id) || (filter && !filter.has(id))) continue;
            const view = NodeMan.get(id, false);
            if (!view?.visible || !pv.renderer) continue;
            // A following camera moves just before drawing. Do that once
            // before selecting tiles so the frustum is for this frame.
            if (frame !== undefined) view.prepareCameraForFrame?.(frame);
            const version = pv.visibilityVersion;
            const fade = pv.fadePlugin;
            const duration = fade?.fadeDuration;
            // A fully settled frame never includes an intermediate fade.
            // Finish the transition on this tick, preserving live playback.
            try {
                if (finishFades && fade) fade.fadeDuration = 0;
                pv.update(view);
            } finally {
                if (finishFades && fade) fade.fadeDuration = duration;
            }
            changed ||= version !== pv.visibilityVersion;
            // The root request precedes the renderer's tile queues.
            if (pv.renderer.rootLoadingState === LOADING) {
                pending = true;
                backlog = Math.max(backlog, 1);
                continue;
            }
            if (!pv._isUpdatePending()) continue;
            pending = true;
            // Judge each view separately. A close-up with missing ground
            // must not be swamped by hundreds of tiles in a wide overview.
            let loading = 0;
            for (const tile of pv.renderer.loadingTiles) {
                if (tile.traversal?.inFrustum !== false) loading++;
            }
            // A view of empty sky may still have old offscreen requests.
            backlog = Math.max(backlog, loading / Math.max(1, pv.renderer.stats.visible));
        }
        return {changed, pending, backlog};
    }

    /**
     * Return per-view loading/transition state for export frame settling.
     *
     * "Pending" includes both network/parse queue activity and fade transitions.
     * Visibility version fields are provided so callers can detect LOD churn even
     * when queue counters are zero.
     *
     * @param {string[]|null} viewIds - Optional view filter.
     * @returns {{hasPending: boolean, perView: Object<string, Object>}}
     */
    getPendingLoadState(viewIds = null, {allowTileStreaming = false} = {}) {
        const trackGroundPending = this.trackGround?.hasPendingWork() ?? false;
        // Balanced video can keep refining the image while it advances.
        // A missing ground height still affects object placement.
        if (allowTileStreaming) return {hasPending: trackGroundPending, perView: {}, trackGroundPending};
        const filter = viewIds?.length ? new Set(viewIds.map(id => this.viewOwners?.get(id) ?? id)) : null;
        const perView = {};
        let hasPending = false;

        for (const [viewId, pv] of Object.entries(this._perView)) {
            if (this.viewOwners?.has(viewId)) continue;
            if (filter && !filter.has(viewId)) continue;

            const renderer = pv?.renderer;
            if (!renderer) continue;

            const stats = renderer.stats || {};
            const queued = stats.queued || 0;
            const downloading = stats.downloading || 0;
            const parsing = stats.parsing || 0;
            const isLoading = !!renderer.isLoading || renderer.rootLoadingState === LOADING;
            const fadingTiles = pv.fadePlugin?.fadingTiles || 0;
            const pending = isLoading || queued > 0 || downloading > 0 || parsing > 0 || fadingTiles > 0;

            if (pending) hasPending = true;
            perView[viewId] = {
                queued,
                downloading,
                parsing,
                isLoading,
                fadingTiles,
                visibilityVersion: pv.visibilityVersion || 0,
                lastVisibilityChangeAt: pv.lastVisibilityChangeAt || 0,
            };
        }

        return {hasPending: hasPending || trackGroundPending, perView, trackGroundPending};
    }

    /**
     * Convenience boolean wrapper over getPendingLoadState().
     * @param {string[]|null} viewIds
     * @returns {boolean}
     */
    hasPendingLoads(viewIds = null) {
        return this.getPendingLoadState(viewIds).hasPending;
    }

    /**
     * Return an HTML attribution string for the currently active 3D tile source.
     * Google requires "Google" visible; Cesium OSM requires OSM attribution.
     */
    getAttribution() {
        if (!this._activeSource) return "";
        if (this._activeSource === "google-photorealistic") {
            return '<a href="https://developers.google.com/maps/documentation/tile/policies" target="_blank" rel="noopener noreferrer">\u00a9 Google</a>';
        }
        if (this._activeSource === "cesium-osm") {
            return '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">\u00a9 OpenStreetMap contributors</a>';
        }
        return "";
    }

    dispose() {
        if (this.manualBrush) {
            this.manualBrush.dispose();
            this.manualBrush = null;
        }

        this.disposeTilesRenderers();

        if (this.group) {
            GlobalScene.remove(this.group);
            this.group = null;
        }

        super.dispose();
    }
}
