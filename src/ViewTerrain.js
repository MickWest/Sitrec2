import {DEFAULT_LRU_CACHE, LRUCache, TilesRenderer} from "3d-tiles-renderer";
import {TerrariumMeshPlugin, XYZTilesOverlay} from "3d-tiles-renderer/plugins";
import {NoColorSpace} from "three";
import {Globals, NodeMan, setRenderOne} from "./Globals";
import {geoidCorrectionForTile, interpolateGeoidOffset} from "./EGM96Geoid";
import {CTileMappingGoogleMapsCompatible} from "./WMSUtils";
import {createTerrainDayNightMaterial} from "./js/map33/material/TerrainDayNightMaterial";
import {RasterTileCache} from "./RasterTileCache";
import {TERRESTRIAL_REFRACTION_DEFAULTS} from "./atmosphere/terrestrialRefraction";
import {rasterErrorScale, rasterHorizon, sampleHeight} from "./RasterTerrainPolicy";

// The plugin's grid is south-first with a duplicated one-pixel border. Convert
// before neighbor stitching so both sides of a seam get the same heights.
function correctGrid(plugin, scale) {
    const projection = new CTileMappingGoogleMapsCompatible();
    const cache = plugin._gridCache; // 3d-tiles-renderer 0.5.4 has no public grid transform hook
    const stitch = cache.stitchNeighbors.bind(cache);
    cache.stitchNeighbors = (grid, x, y, z) => {
        const corners = geoidCorrectionForTile(projection, z, x, y);
        const {data, width, height} = grid.image;
        for (let row = 0; row < height; row++) {
            const v = 1 - Math.max(0, Math.min(1, (row - 1) / (height - 3)));
            for (let col = 0; col < width; col++) {
                const u = Math.max(0, Math.min(1, (col - 1) / (width - 3)));
                const i = row * width + col;
                // Sea-level fallback for empty Terrarium pixels and bathymetry.
                data[i] = Math.max(0, data[i]) * scale + interpolateGeoidOffset(corners, u, v);
            }
        }
        stitch(grid, x, y, z);
    };
}


// Bake the plugin's elevation subview once. Picking, shadow passes and the
// day/night material then see exactly the same vertices as the color pass.
function prepareMesh(mesh, ui, anisotropy) {
    const original = mesh.material;
    const map = original.map;
    if (!map) return;
    const grid = original.displacementMap.image;
    const geometry = mesh.geometry;
    const {position, normal, uv} = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        const h = sampleHeight(grid, u, v);
        position.setXYZ(i, position.getX(i) + h * normal.getX(i),
            position.getY(i) + h * normal.getY(i), position.getZ(i) + h * normal.getZ(i));
        uv.setXY(i, u * map.repeat.x + map.offset.x, v * map.repeat.y + map.offset.y);
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    map.repeat.set(1, 1);
    map.offset.set(0, 0);
    map.colorSpace = NoColorSpace;
    map.generateMipmaps = true;
    map.anisotropy = anisotropy;
    map.needsUpdate = true;
    mesh.material = createTerrainDayNightMaterial(map, 0.3, false, ui.transparency);
    // Keep the texture in the shader uniform only. TilesRenderer closes
    // ImageBitmaps found on direct material properties on eviction. Here the
    // overlay owns the bitmap until the last view releases its reference.
    mesh.material.addEventListener("dispose", () => map.dispose());
    mesh.receiveShadow = mesh.castShadow = !!(Globals.shadowsEnabled && Globals.terrainReceivesShadow);
    original.displacementMap.dispose();
    original.dispose();
}

class RasterTiles extends TilesRenderer {
    requestTileContents(tile) {
        // A near tile with unmeasured bounds can score infinite error.
        // Fetch whole coarse sibling sets first, across all cameras, so a
        // single missing child cannot leave a pane on its globe-sized root.
        // PriorityQueue pops from the end of its sorted array.
        tile.priority = Math.max(1, 10 - tile.internal.depth);
        return super.requestTileContents(tile);
    }

    calculateBytesUsed(tile, scene) {
        const bytes = super.calculateBytesUsed(tile, scene);
        const image = scene?.material?.uniforms?.map?.value?.image;
        // Include mipmapped RGBA storage, which the library's material
        // walker does not see inside ShaderMaterial uniforms.
        return image ? bytes + Math.ceil(image.width * image.height * 4 * 4 / 3) : bytes;
    }

    removeUnusedPendingTiles() {
        super.removeUnusedPendingTiles();
        // A generated XYZ tile reaches the parse queue before it fetches
        // imagery. Drop stale waiting jobs, leaving running fetches alone.
        for (const tile of this.loadingTiles) {
            if (!this.lruCache.isUsed(tile) && this.parseQueue.has(tile)) this.lruCache.remove(tile);
        }
    }

    prepareForTraversal() {
        super.prepareForTraversal();
        const eye = this.cameraInfo[0];
        this.behindGlobe = eye && !eye.isOrthographic && this.horizonPadding
            ? rasterHorizon(eye.position, this.ellipsoid.radius, this.horizonPadding) : null;
    }

    calculateTileViewError(tile, target) {
        super.calculateTileViewError(tile, target);
        if (target.inView && this.behindGlobe?.(tile.engineData.boundingVolume.regionObb?.points)) {
            target.inView = false;
        }
        target.error *= rasterErrorScale(target.distanceFromCamera);
    }
}

function createTiles(view, terrain, raster) {
    const ui = terrain.UI;
    const requests = terrain.rasterRequests ??= new RasterTileCache();
    const fetchData = async (url, options) => new Response(await requests.read(url, options?.signal));
    // Both library caches reference-count pending and decoded tiles. Share
    // them per map, but keep camera selection, meshes and eviction per view.
    const overlay = raster.overlay ??= new XYZTilesOverlay({url: raster.imageURL, levels: raster.imagery.maxZoom + 1});
    overlay.fetch = fetchData;
    const plugin = new TerrariumMeshPlugin({
        url: raster.heightURL, maxZoom: raster.elevation.maxZoom,
        overlay, applyOverlayTexture: true, unlit: true, useRecommendedSettings: false,
    });
    if (!raster.grid) {
        correctGrid(plugin, ui.elevationScale);
        raster.grid = plugin._gridCache;
    } else {
        plugin._gridCache = raster.grid;
    }
    const loadRoot = plugin.loadRootTileset.bind(plugin);
    plugin.loadRootTileset = async () => {
        const root = await loadRoot();
        plugin._source.fetchData = fetchData;
        return root;
    };
    const anisotropy = Math.min(8, view.renderer.capabilities.getMaxAnisotropy());
    plugin.processTileModel = mesh => prepareMesh(mesh, ui, anisotropy);
    plugin.raycastTile = (tile, scene, caster, hits) => {
        scene.raycast(caster, hits);
        return true;
    };
    const tiles = new RasterTiles();
    tiles.lruCache = new LRUCache();
    tiles.lruCache.unloadPriorityCallback = DEFAULT_LRU_CACHE.unloadPriorityCallback;
    tiles.lruCache.minBytesSize = 128 * 1024 * 1024;
    tiles.lruCache.maxBytesSize = 512 * 1024 * 1024;
    tiles.registerPlugin(plugin);
    // Start with broad coverage. Unmeasured bounds initially intersect a
    // large number of deep tiles, especially near a moving observer.
    tiles.maxDepth = 6;
    const wake = () => {
        tiles.dirty = true;
        setRenderOne(true);
    };
    tiles.addEventListener("needs-update", wake);
    tiles.addEventListener("load-error", wake);
    tiles.visibilityVersion = 0;
    tiles.addEventListener("tile-visibility-change", () => tiles.visibilityVersion++);
    tiles.group.visible = false;
    terrain.group.add(tiles.group);
    raster.views.set(view.id, tiles);
    return tiles;
}

export function beginViewTerrain(view) {
    const terrain = NodeMan.get("TerrainModel", false);
    const ui = terrain?.UI;
    const raster = terrain?.maps?.[ui?.mapType]?.map?.raster;
    if (!raster || ui.suppressMapImagery() || !terrain.group.visible) return;
    const camera = view.camera;
    const errorTarget = (view.tileError ?? 3) / (ui.textureDetail * (Globals.settings?.tileDetail ?? 1));
    camera.updateMatrixWorld();
    // Two panes drawing the same frustum can draw the very same meshes.
    // Compare actual matrices, including asymmetric pan and projection zoom.
    for (const [id, other] of raster.views) {
        if (id === view.id || other.cameras[0] !== camera || !NodeMan.get(id, false)?._effectivelyVisible) continue;
        if (other.lastWidth !== view.widthPx || other.lastHeight !== view.heightPx
            || other.lastError !== errorTarget || !other.lastWorld?.equals(camera.matrixWorld)
            || !other.lastProjection?.equals(camera.projectionMatrix)) continue;
        // Only borrow from an earlier pane, so exactly one owner keeps updating.
        const panes = view.lookSystem?.views;
        if (!panes || panes.findIndex(v => v.id === id) >= panes.indexOf(view)) continue;
        view.rasterOwner = id;
        camera.userData.terrainViewID = id;
        other.group.visible = true;
        return other;
    }
    const tiles = raster.views.get(view.id) ?? createTiles(view, terrain, raster);
    const cameraChanged = tiles.cameras[0] !== camera;
    if (cameraChanged) {
        if (tiles.cameras.length) tiles.deleteCamera(tiles.cameras[0]);
        tiles.setCamera(camera);
        tiles.dirty = true;
    }
    view.rasterOwner = view.id;
    camera.userData.terrainViewID = view.id;
    const resized = tiles.lastWidth !== view.widthPx || tiles.lastHeight !== view.heightPx || cameraChanged;
    if (resized) {
        tiles.setResolution(camera, view.widthPx, view.heightPx);
        tiles.lastWidth = view.widthPx;
        tiles.lastHeight = view.heightPx;
    }
    tiles.errorTarget = errorTarget;
    // Keep the full standard refraction allowance even if the current bend
    // is smaller. Ray-traced and flat projections have different horizons.
    const padding = Globals.flatEarthWarpSphere || view.raytracedRefraction || ui.transparency < 1
        ? 0 : TERRESTRIAL_REFRACTION_DEFAULTS.maxLiftM + 11000 * Math.max(1, ui.elevationScale);
    if (tiles.horizonPadding !== padding) {
        tiles.horizonPadding = padding;
        tiles.dirty = true;
    }
    if (tiles.opacity !== ui.transparency) {
        tiles.opacity = ui.transparency;
        tiles.forEachLoadedModel(mesh => {
            const material = mesh.material;
            if (!material.uniforms?.transparency) return;
            material.uniforms.transparency.value = ui.transparency;
            material.transparent = ui.transparency < 1;
        });
    }
    tiles.group.visible = true;
    try {
        // Playback changes world objects even when the camera stays still.
        // Avoid walking thousands of settled tiles again on every such frame.
        if (tiles.maxDepth !== Infinity && (tiles.stats.visible >= 4 || !tiles.loadingTiles.size && tiles.stats.loaded)) {
            tiles.maxDepth = tiles.maxDepth >= 12 ? Infinity : tiles.maxDepth + 3;
            tiles.dirty = true;
        }
        const moved = resized || tiles.lastError !== tiles.errorTarget ||
            !tiles.lastWorld?.equals(camera.matrixWorld) || !tiles.lastProjection?.equals(camera.projectionMatrix);
        // Pending downloads alone do not change the tree. Completion and error
        // events wake us. Give the library a final pass when all queues drain
        // so it clears isLoading and exports can settle.
        const drained = tiles.isLoading && !tiles.loadingTiles.size && !tiles.downloadQueue.running
            && !tiles.parseQueue.running && !tiles.processNodeQueue.running;
        if (moved || tiles.dirty || drained) {
            tiles.dirty = false;
            tiles.lastError = tiles.errorTarget;
            (tiles.lastWorld ??= camera.matrixWorld.clone()).copy(camera.matrixWorld);
            (tiles.lastProjection ??= camera.projectionMatrix.clone()).copy(camera.projectionMatrix);
            tiles.update();
        }
    } catch (error) {
        tiles.group.visible = false;
        throw error;
    }
    return tiles;
}
