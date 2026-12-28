// Elevation tiles for the skyline matcher, read through the app's own terrain.
//
// The matcher wants tiles the views may never have loaded: the views load what the cameras can
// see at the detail they need, and the matcher needs the ground that makes the skyline from
// places where no camera is. So tiles are fetched here on request. They go through QuadTreeTile,
// the class that loads elevation for the rendered terrain, so the source that is selected in the
// Terrain menu, its URL, its decoding and its vertical datum are all the ones the renderer uses.
// A tile the terrain already holds is used as it is and not fetched again.
//
// This is the same arrangement as src/water/InundationTerrain.js, which needs uniform detail
// over a flood region for the same reason.

import {elevationGridFraction} from "../ElevationSampling";
import {QuadTreeTile} from "../QuadTreeTile";
import {geoidCorrectionForTile, interpolateGeoidOffset} from "../EGM96Geoid";
import {SkylineTileStore} from "./SkylineTiles.js";

/** Tiles are kept between matches. Past this many the store is started again. */
const MAX_HELD_TILES = 400;

let held = null;    // {map, zScale, store}

/**
 * The tile store for the terrain as it is now set up, or null when there is no elevation
 * (the "Flat" source, or no terrain at all).
 */
export function appTileStore(terrainNode) {
    const map = terrainNode?.elevationMap;
    if (!map || map.options.elevationType === "Flat") return null;
    const zScale = map.options.zScale ?? 1;
    // A new elevation map (another source), or another vertical scale, makes the held heights wrong.
    if (held && held.map === map && held.zScale === zScale && held.store.size < MAX_HELD_TILES) {
        return held.store;
    }
    const projection = map.options.mapProjection;
    const store = new SkylineTileStore({
        projection,
        minZoom: map.minZoom ?? 0,
        maxZoom: map.maxZoom ?? 14,
        loadTile: async (z, x, y, signal) => {
            let tile = map.getTile(x, y, z);
            let owned = null;
            if (!tile?.elevation || tile.elevationLoadFailed || tile.usingParentData) {
                tile = owned = new QuadTreeTile(map, z, x, y);
                try {
                    await tile.fetchElevationTile(signal);
                } catch {
                    tile.elevation = null;
                }
            }
            try {
                if (!tile.elevation) return null;
                const side = Math.sqrt(tile.elevation.length);
                const [width, height] = tile.shape ?? [side, side];
                // A copy, with what the mesh does to a height before it draws it: the vertical
                // scale of the Terrain menu, and nothing below sea level (tiles carry the sea
                // floor; the renderer draws water at the geoid).
                const data = new Float32Array(width * height);
                const corners = geoidCorrectionForTile(projection, z, x, y);
                let registration = tile.elevationRegistration;
                if (!registration) {
                    const url = terrainNode.elevationURLDirect(z, x, y) ?? "";
                    registration = url.endsWith(".png") || url.includes(".pngraw") ? "area" : "posts";
                }
                for (let j = 0; j < height; j++) {
                    for (let i = 0; i < width; i++) {
                        const sea = interpolateGeoidOffset(corners,
                            elevationGridFraction(i, width, registration), elevationGridFraction(j, height, registration));
                        const value = tile.elevation[j * width + i] * zScale;
                        data[j * width + i] = value > sea ? value : sea;
                    }
                }
                return {width, height, data, posts: registration === "posts"};
            } finally {
                owned?.dispose();
            }
        },
    });
    held = {map, zScale, store};
    return store;
}
