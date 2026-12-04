// The elevation tiles of the skyline matcher: which have been fetched, and the ground height
// from the finest one at any place.
//
// Tiles of several zoom levels are held at once, and they overlap: a coarse tile covers the
// whole region and finer tiles cover only the parts where finer data is useful. heightAt()
// answers from the finest tile that covers the point. SkylineTerrainPlan.js decides which tiles
// to ask for.
//
// The store knows nothing about where tiles come from. The caller gives it `loadTile`, which in
// the app reads through the terrain's own elevation pipeline (so the source, the cache and the
// vertical datum are the ones the renderer uses) and in a test reads files.
//
// Pure module: no imports from the app.

const REF_ZOOM = 20;

export class SkylineTileStore {
    /**
     * @param {object}   source
     * @param {object}   source.projection  {lon2Tile(lon, z), lat2Tile(lat, z), tile2Lon(x, z),
     *                                       tile2Lat(y, z)} - the app's CTileMapping classes
     * @param {number}   source.minZoom
     * @param {number}   source.maxZoom
     * @param {function} source.loadTile    async (z, x, y, signal) => {width, height, data,
     *        posts} or null. `data` is a Float32Array of heights above the ellipsoid in
     *        metres, row-major, north row first. `posts` says how to place them: see heightAt.
     * @param {number}   [source.concurrency] how many tiles to load at once
     */
    constructor({projection, minZoom = 0, maxZoom = 15, loadTile, concurrency = 6}) {
        this.projection = projection;
        this.minZoom = minZoom;
        this.maxZoom = maxZoom;
        this.loadTile = loadTile;
        this.concurrency = concurrency;
        this.byKey = new Map();     // "z/x/y" -> tile, or null for a tile that could not load
        this.byZoom = new Map();    // z -> Map(x + y * 2^z -> tile)
        this.zooms = [];            // zoom levels that hold a tile, finest first
        this.loads = 0;             // tiles loaded through loadTile since the store was made
        this.failures = 0;
        this.last = null;           // the tile that answered the previous heightAt
    }

    static key(z, x, y) { return `${z}/${x}/${y}`; }

    /** True when this tile was loaded, or was tried and could not be. */
    has(z, x, y) { return this.byKey.has(SkylineTileStore.key(z, x, y)); }

    /** A held tile, or undefined. */
    get(z, x, y) { return this.byKey.get(SkylineTileStore.key(z, x, y)) || undefined; }

    /** How many tiles are held. */
    get size() {
        let n = 0;
        for (const tile of this.byKey.values()) if (tile) n++;
        return n;
    }

    /** The tile that contains a place at a zoom level, as integer {z, x, y}. */
    tileAt(latDeg, lonDeg, z) {
        const scale = 2 ** (REF_ZOOM - z);
        return {
            z,
            x: Math.floor(this.projection.lon2Tile(lonDeg, REF_ZOOM) / scale),
            y: Math.floor(this.projection.lat2Tile(latDeg, REF_ZOOM) / scale),
        };
    }

    /** Edges of a tile in degrees. */
    tileBounds(z, x, y) {
        const p = this.projection;
        return {
            west: p.tile2Lon(x, z), east: p.tile2Lon(x + 1, z),
            north: p.tile2Lat(y, z), south: p.tile2Lat(y + 1, z),
        };
    }

    /**
     * Load the tiles that are not held yet.
     *
     * @param {{z, x, y}[]} ids
     * @param {object}   [options]
     * @param {AbortSignal} [options.signal]
     * @param {function} [options.progress] (done, total)
     * @returns {Promise<{loaded: object[], failed: number}>} the tiles that are new
     */
    async ensure(ids, {signal, progress} = {}) {
        const wanted = [];
        const seen = new Set();
        for (const id of ids) {
            const key = SkylineTileStore.key(id.z, id.x, id.y);
            if (this.byKey.has(key) || seen.has(key)) continue;
            seen.add(key);
            wanted.push(id);
        }
        const loaded = [];
        let failed = 0, next = 0, done = 0;
        const worker = async () => {
            while (next < wanted.length && !signal?.aborted) {
                const id = wanted[next++];
                let tile = null;
                try {
                    tile = await this.loadTile(id.z, id.x, id.y, signal);
                } catch {
                    tile = null;
                }
                if (signal?.aborted) return;
                if (tile && tile.data) {
                    this.add(id.z, id.x, id.y, tile);
                    loaded.push(this.byKey.get(SkylineTileStore.key(id.z, id.x, id.y)));
                } else {
                    // Remembered, so that the plan does not ask for it again in every round.
                    this.byKey.set(SkylineTileStore.key(id.z, id.x, id.y), null);
                    this.failures++;
                    failed++;
                }
                progress?.(++done, wanted.length);
            }
        };
        await Promise.all(Array.from({length: Math.min(this.concurrency, wanted.length)}, worker));
        return {loaded, failed};
    }

    /** Put one decoded tile in the store. `posts` is explained at heightAt. */
    add(z, x, y, {width, height, data, posts = false}) {
        const tile = {z, x, y, width, height, data, posts, finerInside: false};
        this.byKey.set(SkylineTileStore.key(z, x, y), tile);
        if (!this.byZoom.has(z)) {
            this.byZoom.set(z, new Map());
            this.zooms = [...this.byZoom.keys()].sort((a, b) => b - a);
        }
        this.byZoom.get(z).set(x + y * 2 ** z, tile);
        this.loads++;
        // Every coarser tile over the same ground now has finer data inside it, so a hit on
        // one of them no longer proves it is the finest there.
        for (const cz of this.zooms) {
            if (cz >= z) continue;
            const s = 2 ** (z - cz);
            const coarse = this.byZoom.get(cz).get(Math.floor(x / s) + Math.floor(y / s) * 2 ** cz);
            if (coarse) coarse.finerInside = true;
        }
        // And this one may sit over finer tiles that were loaded before it.
        for (const fz of this.zooms) {
            if (fz <= z || tile.finerInside) continue;
            const s = 2 ** (fz - z);
            for (const fine of this.byZoom.get(fz).values()) {
                if (Math.floor(fine.x / s) === x && Math.floor(fine.y / s) === y) {
                    tile.finerInside = true;
                    break;
                }
            }
        }
        this.last = null;
        return tile;
    }

    /**
     * Take one tile out of the store, as if it had never been loaded. The coarser tiles over
     * it keep their `finerInside` mark: that only stops a shortcut in find, so a stale mark
     * costs a little time and never gives a wrong height.
     */
    remove(z, x, y) {
        const key = SkylineTileStore.key(z, x, y);
        if (!this.byKey.has(key)) return false;
        this.byKey.delete(key);
        const level = this.byZoom.get(z);
        if (level) {
            level.delete(x + y * 2 ** z);
            if (!level.size) {
                this.byZoom.delete(z);
                this.zooms = [...this.byZoom.keys()].sort((a, b) => b - a);
            }
        }
        this.last = null;
        return true;
    }

    /** The finest tile over a place, with the place as a fraction of it; null if none. */
    find(latDeg, lonDeg) {
        const X = this.projection.lon2Tile(lonDeg, REF_ZOOM);
        const Y = this.projection.lat2Tile(latDeg, REF_ZOOM);
        // Posts are read in rows, so the tile that answered last usually answers again. That
        // shortcut is only safe for a tile with no finer tile anywhere inside it.
        const last = this.last;
        if (last && !last.finerInside) {
            const s = 2 ** (REF_ZOOM - last.z);
            const fx = X / s - last.x, fy = Y / s - last.y;
            if (fx >= 0 && fx < 1 && fy >= 0 && fy < 1) {
                this.fx = fx; this.fy = fy;
                return last;
            }
        }
        for (const z of this.zooms) {
            const s = 2 ** (REF_ZOOM - z);
            const tx = X / s, ty = Y / s;
            const ix = Math.floor(tx), iy = Math.floor(ty);
            const tile = this.byZoom.get(z).get(ix + iy * 2 ** z);
            if (tile) {
                this.fx = tx - ix; this.fy = ty - iy;
                this.last = tile;
                return tile;
            }
        }
        return null;
    }

    /** Zoom level of the finest tile over a place, or -1. */
    zoomAt(latDeg, lonDeg) {
        const tile = this.find(latDeg, lonDeg);
        return tile ? tile.z : -1;
    }

    /**
     * Ground height above the ellipsoid at a place, from the finest tile there; NaN where no
     * tile covers it.
     *
     * Where a pixel's height belongs depends on how the tile was made, and the two kinds
     * differ by half a pixel:
     *
     *   area (the default): a pixel is a small square of ground and its height is that of
     *     the square's MIDDLE. Pixel i of N is at the fraction (i + 0.5) / N of the tile.
     *     Image tiles such as Terrarium PNG are made this way.
     *   posts: the first and last pixels sit ON the tile's edges, so pixel i is at
     *     i / (N - 1). The GeoTIFF source asks for a box half a pixel larger than the tile
     *     to get exactly this.
     *
     * Half a pixel of a coarse tile is tens of metres, which on a steep slope is metres of
     * height, so reading a tile the wrong way moves a far skyline by a visible amount.
     */
    heightAt(latDeg, lonDeg) {
        const tile = this.find(latDeg, lonDeg);
        if (!tile) return NaN;
        const w = tile.width, h = tile.height, data = tile.data;
        let px, py;
        if (tile.posts) {
            px = this.fx * (w - 1); py = this.fy * (h - 1);
        } else {
            // The outer half pixel has no neighbour in this tile; hold the edge value there.
            px = this.fx * w - 0.5; py = this.fy * h - 0.5;
            if (px < 0) px = 0; else if (px > w - 1) px = w - 1;
            if (py < 0) py = 0; else if (py > h - 1) py = h - 1;
        }
        const x0 = Math.floor(px), y0 = Math.floor(py);
        const x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
        const ax = px - x0, ay = py - y0;
        const top = data[y0 * w + x0] + (data[y0 * w + x1] - data[y0 * w + x0]) * ax;
        const bottom = data[y1 * w + x0] + (data[y1 * w + x1] - data[y1 * w + x0]) * ax;
        return top + (bottom - top) * ay;
    }
}
