// Which elevation tiles the skyline matcher asks for.
//
// The aim is the resolution the picture can use, and no more. Three facts decide it.
//
// 1. USEFUL RESOLUTION FALLS WITH DISTANCE. One pixel of the picture covers an angle. At range d
//    that angle spans d x angle metres of ground, and an elevation pixel much smaller than that
//    adds nothing the picture can show. So each halving of resolution is good for twice the
//    range, and every zoom level needs only a ring a few tiles wide.
//
// 2. ONLY THE CREST MATTERS. A skyline is the upper edge of the terrain. Ground that lies well
//    below the horizon along its own sight line cannot change that edge at any resolution, so
//    it stays coarse. In a valley the near ridges hide almost everything beyond them, and this
//    is the larger saving of the two.
//
// 3. A FINER TILE IS ONLY USEFUL IF IT IS DIFFERENT. Elevation tiles are served at zoom levels
//    beyond the resolution of the survey behind them, and those levels are the coarser level
//    drawn larger. Smooth ground is the same at every level too. So the plan MEASURES what a
//    level adds: it shrinks a tile by two, enlarges it again, and takes the difference from the
//    original (tileDetail below). That difference in metres, seen from the range of the ground
//    in question, is a shift of the skyline in picture pixels, and where the shift is a small
//    part of a pixel that level is not asked for.
//
//    The measurement is used in two parts, because the two vary in different ways. HOW ROUGH
//    the ground is changes from place to place, so it is taken from the tile already held at
//    the place in question. WHAT PART of a level's detail the next finer level keeps is a
//    property of the source: about a half on rough ground, and a quarter or less past the
//    resolution of the survey. That ratio is learned from the tiles as they arrive, and one
//    tile of a level is enough, so the plan fetches one first and decides about the rest
//    when it has the number.
//
// 4. THE DATA HAS AN ACCURACY OF ITS OWN. A survey height is good to a few metres. A level that
//    changes the ground by less than that is not asked for, however sharp the picture: the
//    change is inside the error of the heights it would replace.
//
// The plan starts with a few coarse tiles over the whole range and then works in rounds. In each
// round it finds the horizon from the camera positions in question, marks the ground that makes
// it or comes close to making it, and asks for a finer tile there if rules 1 and 3 both allow.
// It stops when a round asks for nothing.
//
// Pure module: it talks to the tiles through SkylineTileStore and imports nothing from the app.

import {
    buildPatch, cameraOnGround, computeHorizon, createTerrain, fillPatch, visitSkylineSupport,
} from "./SkylineTerrain.js";

const DEG = Math.PI / 180;
const TILE_PIXELS = 256;
/** How much finer than the tile held a round may ask for. More rounds measure more; fewer are faster. */
const MAX_ZOOM_JUMP = 2;
/**
 * For a zoom level with no tile measured yet, it is taken to keep this part of the detail of
 * the level before it. On real terrain relief falls by about half for each halving of scale.
 * The guess only decides whether a level is worth a first tile; that tile is then measured.
 */
const DETAIL_FALLOFF = 0.5;
/** A tile whose coarser level has less detail than this is too smooth to learn a ratio from, metres. */
const RATIO_FLOOR = 1;
/**
 * A level is worth having where its detail, seen from the range, moves the skyline by at
 * least this part of a picture pixel.
 */
const USEFUL_SHIFT = 0.5;
/**
 * The detail of a tile is this percentile of the differences over the tile, not their
 * average. A skyline is made of crests, and a crest differs between two levels several times
 * more than average ground does: judged on the average, a level that moved the horizon by
 * half a pixel looked as if it moved it by a tenth.
 */
const DETAIL_PERCENTILE = 0.98;
/** How many levels of detail to measure from one tile: its own and the coarser ones inside it. */
const DETAIL_LEVELS = 3;

/** A tile's detail is also kept as a map of this many blocks each way, for the place in question. */
const DETAIL_BLOCKS = 16;

/**
 * The tile at half the resolution (each 2 x 2 block of pixels averaged), and how far each
 * pixel of the tile is from that half-resolution tile enlarged again with bilinear
 * interpolation: the height error the next coarser zoom level would make there.
 */
function halve(fine, w, h) {
    const cw = w >> 1, ch = h >> 1;
    const coarse = new Float32Array(cw * ch);
    for (let j = 0; j < ch; j++) {
        for (let i = 0; i < cw; i++) {
            const k = 2 * j * w + 2 * i;
            coarse[j * cw + i] = (fine[k] + fine[k + 1] + fine[k + w] + fine[k + w + 1]) / 4;
        }
    }
    const difference = new Float32Array(4 * cw * ch);
    for (let j = 0; j < 2 * ch; j++) {
        // The middle of fine pixel j, in coarse pixels from the middle of coarse pixel 0.
        let fy = j / 2 - 0.25;
        if (fy < 0) fy = 0; else if (fy > ch - 1) fy = ch - 1;
        const y0 = Math.floor(fy), y1 = y0 + 1 < ch ? y0 + 1 : y0, ay = fy - y0;
        for (let i = 0; i < 2 * cw; i++) {
            let fx = i / 2 - 0.25;
            if (fx < 0) fx = 0; else if (fx > cw - 1) fx = cw - 1;
            const x0 = Math.floor(fx), x1 = x0 + 1 < cw ? x0 + 1 : x0, ax = fx - x0;
            const top = coarse[y0 * cw + x0] + (coarse[y0 * cw + x1] - coarse[y0 * cw + x0]) * ax;
            const bottom = coarse[y1 * cw + x0] + (coarse[y1 * cw + x1] - coarse[y1 * cw + x0]) * ax;
            const d = Math.abs(fine[j * w + i] - (top + (bottom - top) * ay));
            difference[j * 2 * cw + i] = d === d ? d : 0;
        }
    }
    return {coarse, difference, width: cw, height: ch};
}

/**
 * What each zoom level adds to a tile, in metres.
 *
 * result[0] compares the tile with the tile at half the resolution: it is the height error
 * that the next coarser zoom level would make, at the DETAIL_PERCENTILE of the tile's pixels.
 * result[1] is the same for the half-resolution tile against the quarter-resolution one, and
 * so on.
 *
 * A tile that is only a coarser tile drawn larger gives a number near zero, whatever the
 * terrain. So does smooth ground.
 */
export function tileDetail(data, width, height, levels = DETAIL_LEVELS) {
    const out = [];
    let fine = data, w = width, h = height;
    for (let level = 0; level < levels && w >= 8 && h >= 8; level++) {
        const half = halve(fine, w, h);
        const sorted = half.difference.slice().sort();
        out.push(sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * DETAIL_PERCENTILE))] : 0);
        fine = half.coarse; w = half.width; h = half.height;
    }
    return out;
}

/**
 * The same measure as tileDetail's first number, but kept by PLACE: the tile is cut into
 * DETAIL_BLOCKS x DETAIL_BLOCKS blocks and each holds the largest difference inside it.
 *
 * One number for a whole tile is not enough. A coarse tile is tens of kilometres across, and
 * one sharp hill in it is a small part of a percent of its pixels: it does not show in any
 * statistic of the whole tile, and it is exactly the ground a skyline is made of.
 */
export function tileDetailMap(data, width, height) {
    const map = new Float32Array(DETAIL_BLOCKS * DETAIL_BLOCKS);
    if (width < 8 || height < 8) return map;
    const half = halve(data, width, height);
    const w = 2 * half.width, h = 2 * half.height;
    for (let j = 0; j < h; j++) {
        const bj = Math.min(DETAIL_BLOCKS - 1, Math.floor(j * DETAIL_BLOCKS / h));
        for (let i = 0; i < w; i++) {
            const bi = Math.min(DETAIL_BLOCKS - 1, Math.floor(i * DETAIL_BLOCKS / w));
            const d = half.difference[j * w + i];
            if (d > map[bj * DETAIL_BLOCKS + bi]) map[bj * DETAIL_BLOCKS + bi] = d;
        }
    }
    return map;
}

/**
 * @param {object} spec
 * @param {object} spec.store     SkylineTileStore
 * @param {object} spec.geodesy   from SkylineGeodesy.createGeodesy
 * @param {number} spec.lat       centre of the search area, degrees
 * @param {number} spec.lon
 * @param {number} spec.extent    how far from the centre terrain is modelled at all, metres
 */
export function createTerrainPlan({store, geodesy, lat, lon, extent}) {
    const frame = geodesy.createFrame(lat, lon, 0);
    const radius = geodesy.meanRadiusAt(lat);
    const e2 = 1 - (geodesy.b * geodesy.b) / (geodesy.a * geodesy.a);
    const sinLat = Math.sin(lat * DEG);
    // Metres of ground in one degree of longitude here.
    const metresPerDegLon = DEG * geodesy.a * Math.cos(lat * DEG) / Math.sqrt(1 - e2 * sinLat * sinLat);
    const patches = new Map();      // tile key -> patch
    // zoom -> {direct, list}: for each tile measured, the part of the coarser level's detail
    // that this level keeps. `direct` says the list comes from tiles of this level itself.
    const ratios = new Map();
    const details = new Map();      // zoom -> the detail of each tile measured, metres (for reports)
    const lla = [0, 0, 0];
    const enu = [0, 0, 0];
    let terrain = createTerrain([], frame, radius);
    let detailCover = null;         // what a stage's `detail` used: {zoom, metres, tiles, limited}

    /** Ground metres across one pixel of a tile at a zoom level, at this latitude. */
    const pixelSize = (z) => metresPerDegLon * 360 / (2 ** z * TILE_PIXELS);

    /**
     * Rule 1. The finest zoom level worth having at a range: the one whose pixel is between
     * one and two picture pixels wide there. `anglePerPixel` is in radians. The height between
     * two posts is interpolated, so a post spacing of a pixel or two loses little; `quality`
     * above 1 accepts a wider spacing still.
     */
    function zoomForRange(range, anglePerPixel, quality, maxZoom) {
        const want = Math.max(range, 1) * anglePerPixel * quality;
        const z = Math.floor(Math.log2(pixelSize(0) / want));
        return Math.max(store.minZoom, Math.min(maxZoom, store.maxZoom, z));
    }

    const middle = (list) => {
        const sorted = [...list].sort((a, b) => a - b);
        return sorted[sorted.length >> 1];
    };

    /**
     * True when a tile OF this level has been measured. (A finer tile also says something
     * about this level, from the half-resolution copy inside it; that is used until a tile
     * of the level itself arrives.)
     */
    const ratioMeasured = (z) => ratios.get(z)?.direct === true;

    /**
     * The part of the detail of level z - 1 that level z keeps, for this source: about a half
     * on rough ground, about a quarter on ground that is smooth at that scale, and less still
     * where the level is the coarser one drawn larger. Whatever it is, it is what the next
     * level can be expected to add, which is all rule 3 needs.
     */
    const ratioOf = (z) => {
        const entry = ratios.get(z);
        return entry && entry.list.length ? middle(entry.list) : DETAIL_FALLOFF;
    };

    /**
     * Rule 3. The detail to expect from level z at one place in a held tile, in metres: the
     * detail of the tile round that place, times the ratio of each finer level down to z.
     * (fx, fy) is the place as a fraction of the tile.
     */
    function expectedDetail(tile, z, fx, fy) {
        let d = Infinity;
        if (tile.detailMap) {
            // The block the place is in and the blocks next to it: a crest just across a
            // block edge still counts.
            const bi = Math.min(DETAIL_BLOCKS - 1, Math.floor(fx * DETAIL_BLOCKS));
            const bj = Math.min(DETAIL_BLOCKS - 1, Math.floor(fy * DETAIL_BLOCKS));
            d = 0;
            for (let j = Math.max(0, bj - 1); j <= Math.min(DETAIL_BLOCKS - 1, bj + 1); j++) {
                for (let i = Math.max(0, bi - 1); i <= Math.min(DETAIL_BLOCKS - 1, bi + 1); i++) {
                    const v = tile.detailMap[j * DETAIL_BLOCKS + i];
                    if (v > d) d = v;
                }
            }
        }
        for (let level = tile.z + 1; level <= z; level++) d *= ratioOf(level);
        return d;
    }

    /** East/north box of a tile in the frame. */
    function tileBox(tile) {
        const b = store.tileBounds(tile.z, tile.x, tile.y);
        let e0 = Infinity, n0 = Infinity, e1 = -Infinity, n1 = -Infinity;
        // The four corners and the middle of each edge. An edge of a tile is a line of
        // constant latitude or longitude, which bows a little in a flat frame.
        for (const la of [b.north, (b.north + b.south) / 2, b.south]) {
            for (const lo of [b.west, (b.west + b.east) / 2, b.east]) {
                frame.toENU(la, lo, 0, enu);
                if (enu[0] < e0) e0 = enu[0];
                if (enu[0] > e1) e1 = enu[0];
                if (enu[1] < n0) n0 = enu[1];
                if (enu[1] > n1) n1 = enu[1];
            }
        }
        return {e0, n0, e1, n1};
    }

    /**
     * Measure a tile once (the result stays on the tile, which outlives this plan in the
     * store), and learn from it what part of a level's detail the next level keeps.
     */
    function measureDetail(tile) {
        if (!tile.detail) {
            tile.detail = tileDetail(tile.data, tile.width, tile.height);
            tile.detailMap = tileDetailMap(tile.data, tile.width, tile.height);
        }
        const levels = tile.detail;
        if (!details.has(tile.z)) details.set(tile.z, []);
        details.get(tile.z).push(levels[0]);
        for (let k = 0; k + 1 < levels.length; k++) {
            const z = tile.z - k;
            if (levels[k + 1] < RATIO_FLOOR) continue;
            let entry = ratios.get(z);
            // A coarser level is better measured by its own tiles than from inside a finer
            // one: the first tile of the level itself replaces whatever was inferred before.
            if (k > 0 && entry?.direct) continue;
            if (!entry || (k === 0 && !entry.direct)) {
                entry = {direct: k === 0, list: []};
                ratios.set(z, entry);
            }
            entry.list.push(levels[k] / levels[k + 1]);
        }
    }

    /**
     * Make patches for new tiles, and bring the patches they touch up to date.
     *
     * `survey` true: the tiles are not the source's (a finer survey). They teach nothing about
     * the source, and a patch they make stale is read again into a NEW patch, so that a
     * terrain made before them (which shares the patch objects) is left as it was.
     */
    function addPatches(tiles, survey = false) {
        if (!tiles.length) return;
        const heightAt = (la, lo) => store.heightAt(la, lo);
        const boxes = tiles.map((tile) => ({tile, box: tileBox(tile)}));
        if (!survey) for (const tile of tiles) measureDetail(tile);
        // A patch is a rectangle a little larger than its tile, and the margin holds whatever
        // was the finest data there when it was filled. A new tile over that margin makes it
        // stale, so every patch of the same or a finer level that a new tile touches is read
        // again. (A coarser patch is never read where a finer one covers the ground.)
        for (const [key, patch] of patches) {
            const stale = boxes.some(({tile, box}) => tile.z <= patch.tag.z
                && box.e0 < patch.eMax && box.e1 > patch.e0 && box.n0 < patch.nMax && box.n1 > patch.n0);
            if (!stale) continue;
            if (survey) patches.set(key, fillPatch({...patch, up: new Float32Array(patch.up.length)}, frame, radius, heightAt));
            else fillPatch(patch, frame, radius, heightAt);
        }
        for (const {tile, box} of boxes) {
            const cell = pixelSize(tile.z);
            // Clip to the modelled region: a coarse tile can be much larger than it.
            const e0 = Math.max(box.e0 - cell, -extent), e1 = Math.min(box.e1 + cell, extent);
            const n0 = Math.max(box.n0 - cell, -extent), n1 = Math.min(box.n1 + cell, extent);
            if (e1 <= e0 || n1 <= n0) continue;
            patches.set(`${tile.z}/${tile.x}/${tile.y}`, buildPatch({
                frame, radius, e0, n0, e1, n1, cell, heightAt, tag: {z: tile.z, x: tile.x, y: tile.y},
            }));
        }
        terrain = createTerrain([...patches.values()], frame, radius);
    }

    /** Every tile of one zoom level that touches a box of east/north around a point. */
    function tilesOver(east, north, half, z, into) {
        const xs = [];
        let y0 = Infinity, y1 = -Infinity;
        for (const de of [-half, 0, half]) {
            for (const dn of [-half, 0, half]) {
                const d2 = (east + de) ** 2 + (north + dn) ** 2;
                frame.toLLA(east + de, north + dn, -d2 / (2 * radius), lla);
                const id = store.tileAt(lla[0], lla[1], z);
                xs.push(id.x);
                if (id.y < y0) y0 = id.y;
                if (id.y > y1) y1 = id.y;
            }
        }
        // The columns of tiles go once round the world and meet at the 180 degree meridian.
        // A box that lies across it has columns at both ends of the row and none between:
        // from its western edge up to the last column, then from column 0 to its eastern
        // edge. Taking the lowest to the highest there would be the whole way round the
        // world the other way: 512 tiles for a search in Fiji, where 4 are wanted.
        const across = Math.round(store.projection.lon2Tile(180, z) - store.projection.lon2Tile(-180, z));
        const lowest = Math.min(...xs), highest = Math.max(...xs);
        const columns = [];
        if (highest - lowest > across / 2) {
            const west = Math.min(...xs.filter((x) => x > across / 2));
            const eastEnd = Math.max(...xs.filter((x) => x <= across / 2));
            for (let x = west; x < across; x++) columns.push(x);
            for (let x = 0; x <= eastEnd; x++) columns.push(x);
        } else {
            for (let x = lowest; x <= highest; x++) columns.push(x);
        }
        for (let y = y0; y <= y1; y++) {
            for (const x of columns) into.set(`${z}/${x}/${y}`, {z, x, y});
        }
    }

    /**
     * Bring the terrain to the resolution one stage of the match needs.
     *
     * @param {object}   stage
     * @param {{east, north}[]} stage.cameras   camera positions to judge the skyline from
     * @param {number}   stage.heightAboveGround
     * @param {number}   stage.anglePerPixel    radians; the angle the match resolves
     * @param {number}   [stage.quality]        see zoomForRange
     * @param {number}   [stage.maxZoom]
     * @param {{azDeg, halfDeg}} [stage.sector] limit to a range of bearings; default all round
     * @param {number}   [stage.marginDeg]      how far below the horizon ground still counts
     * @param {number}   [stage.nearRadius]     the ground this close to a camera is always
     *                                          brought to the finest level of the stage
     * @param {number}   [stage.heightAccuracy] metres; a level that changes the ground by less
     *                                          than this is not asked for (rule 4)
     * @param {number}   [stage.refractionK]
     * @param {number}   [stage.maxRounds]
     * @param {number}   [stage.maxTiles]       stop asking past this many tiles in the stage
     * @param {{radius, pad, maxTiles}} [stage.cover]  also cover the whole circle of this
     *        radius, and `pad` metres beyond it, with ONE level of tiles: the finest (up to
     *        maxZoom) that takes no more than this many tiles. For a wide search, where the
     *        ground near every place matters and no few cameras can judge it.
     * @param {{radius, pad, metres, maxTiles}} [stage.detail]  also cover the circle of this
     *        radius, and `pad` metres beyond it, with the coarsest level whose posts are no
     *        more than `metres` apart (up to the finest level of the source, not limited by
     *        maxZoom: the user asked for it). If that takes more than maxTiles tiles, the
     *        finest level that does not. What was used is kept as `detailCover`.
     * @param {AbortSignal} [stage.signal]
     * @param {function} [stage.progress]       (text)
     * @returns {Promise<object>} the terrain, as createTerrain makes it
     */
    async function prepare(stage) {
        const {
            cameras, heightAboveGround, anglePerPixel,
            quality = 1, maxZoom = 14, sector = null, marginDeg = 1, nearRadius = 300,
            heightAccuracy = 5, refractionK = 0, maxRounds = 10, maxTiles = 120, cover = null, detail = null,
            signal, progress,
        } = stage;
        const marginTan = Math.tan(marginDeg * DEG);
        let asked = 0;

        // The store outlives a plan: it keeps its tiles from one match to the next, so that a
        // second match round the same place fetches nothing. A plan therefore makes a patch
        // for every tile it asks for that the store HOLDS, not only for the ones that had to
        // be fetched just now.
        const load = async (ids, what) => {
            const all = [...ids.values()];
            const missing = all.filter((id) => !store.has(id.z, id.x, id.y));
            if (missing.length) {
                asked += missing.length;
                await store.ensure(missing, {
                    signal,
                    progress: (done, total) => progress?.(`${what}: ${done}/${total} tiles`),
                });
                if (signal?.aborted) return 0;
            }
            const fresh = all.map((id) => store.get(id.z, id.x, id.y))
                .filter((tile) => tile && !patches.has(`${tile.z}/${tile.x}/${tile.y}`));
            addPatches(fresh);
            return fresh.length;
        };

        // The base: the coarsest tiles that cover the whole modelled region with a few tiles.
        const base = new Map();
        const baseZoom = Math.max(store.minZoom, Math.min(store.maxZoom,
            Math.floor(Math.log2(pixelSize(0) * TILE_PIXELS / extent))));
        tilesOver(0, 0, extent, baseZoom, base);
        await load(base, "Terrain");
        if (signal?.aborted) return terrain;

        if (cover) {
            const half = cover.radius + cover.pad;
            let z = Math.min(maxZoom, store.maxZoom);
            while (z > baseZoom && (2 * half / (pixelSize(z) * TILE_PIXELS) + 1) ** 2 > cover.maxTiles) z--;
            const all = new Map();
            tilesOver(0, 0, half, z, all);
            await load(all, "Terrain");
            if (signal?.aborted) return terrain;
        }

        if (detail) {
            const half = detail.radius + detail.pad;
            const tilesAt = (z) => (2 * half / (pixelSize(z) * TILE_PIXELS) + 1) ** 2;
            // The coarsest level that is fine enough...
            let z = baseZoom;
            while (z < store.maxZoom && pixelSize(z) > detail.metres) z++;
            // ...or the finest that the tile limit allows.
            const wanted = z;
            while (z > baseZoom && tilesAt(z) > detail.maxTiles) z--;
            const all = new Map();
            tilesOver(0, 0, half, z, all);
            detailCover = {zoom: z, metres: pixelSize(z), tiles: all.size, limited: z < wanted};
            await load(all, "Terrain detail");
            if (signal?.aborted) return terrain;
        }

        const azStepDeg = sector ? Math.max(0.1, Math.min(0.5, sector.halfDeg / 60)) : 0.5;
        const azStartDeg = sector ? sector.azDeg - sector.halfDeg : 0;
        const count = Math.round((sector ? 2 * sector.halfDeg : 360) / azStepDeg) + (sector ? 1 : 0);
        const nearZoom = zoomForRange(nearRadius, anglePerPixel, quality, maxZoom);

        // A round that only fetched probe tiles is done again with what they showed, so the
        // loop may turn a few more times than maxRounds real rounds. A level is probed once:
        // a probe on ground too smooth to learn from does not earn the level a second one.
        let probes = 0;
        const probed = new Set();
        for (let round = 0; round < maxRounds + probes && asked < maxTiles; round++) {
            const need = new Map();
            const seen = new Set();
            const nearest = new Map();      // zoom -> the wanted tile of that level at the least range
            const adopt = new Map();        // tiles held from an earlier match, with no patch here yet

            /** Ask for a finer tile at a place, if the rules allow one. */
            const consider = (east, north, range, zGeometry) => {
                frame.toLLA(east, north, -(east * east + north * north) / (2 * radius), lla);
                const tile = store.find(lla[0], lla[1]);
                if (!tile) return;
                // The finest tile here may be one an earlier match fetched. It costs nothing
                // to use, so it is used, whatever level this match would have asked for.
                if (!patches.has(`${tile.z}/${tile.x}/${tile.y}`)) adopt.set(`${tile.z}/${tile.x}/${tile.y}`, tile);
                const have = tile.z;
                if (have >= zGeometry) return;
                const fx = store.fx, fy = store.fy;     // where in the tile, left by find()
                // Rule 3: come down from the level rule 1 allows to the finest one that is
                // still expected to move the skyline here by a useful part of a pixel.
                // Rule 4: and by more than the heights themselves are good to.
                const matters = Math.max(range * anglePerPixel * USEFUL_SHIFT, heightAccuracy);
                let z = zGeometry;
                while (z > have && expectedDetail(tile, z, fx, fy) < matters) z--;
                if (z <= have) return;
                z = Math.min(z, have + MAX_ZOOM_JUMP);
                const id = store.tileAt(lla[0], lla[1], z);
                if (store.has(id.z, id.x, id.y)) return;
                need.set(`${id.z}/${id.x}/${id.y}`, id);
                const best = nearest.get(z);
                if (!best || range < best.range) nearest.set(z, {range, id});
            };

            // The ground the cameras stand on, and a little round it: the camera's own
            // height comes from here, and close ground hides the most.
            for (const c of cameras) {
                for (const de of [-nearRadius, 0, nearRadius]) {
                    for (const dn of [-nearRadius, 0, nearRadius]) {
                        consider(c.east + de, c.north + dn, nearRadius, nearZoom);
                    }
                }
            }

            let profile = null;
            for (const c of cameras) {
                const cam = cameraOnGround(terrain, c.east, c.north, heightAboveGround);
                if (!cam) continue;
                profile = computeHorizon(terrain, cam,
                    {azStartDeg, azStepDeg, count, rangeStep: 0.004, refractionK}, profile);
                visitSkylineSupport(terrain, cam, profile, {marginTan, stepFactor: 1.5, refractionK},
                    (east, north, range) => {
                        const z = zoomForRange(range, anglePerPixel, quality, maxZoom);
                        // Many samples fall in the same place. A quarter of a tile is fine
                        // enough to tell tiles apart, and saves most of the conversions.
                        const q = pixelSize(z) * TILE_PIXELS / 4;
                        const key = `${z}:${Math.round(east / q)}:${Math.round(north / q)}`;
                        if (seen.has(key)) return;
                        seen.add(key);
                        consider(east, north, range, z);
                    });
            }
            if (adopt.size) addPatches([...adopt.values()]);
            if (!need.size) {
                // Adopted tiles change the terrain, and so what the next round would mark.
                if (adopt.size) continue;
                break;
            }

            // A level that no tile has measured yet is asked for on a guess. Fetch ONE tile
            // of it first, the nearest, and do the round again knowing what the level adds.
            const probe = new Map();
            for (const [z, {id}] of nearest) {
                if (ratioMeasured(z) || probed.has(z)) continue;
                probed.add(z);
                probe.set(`${id.z}/${id.x}/${id.y}`, id);
            }
            if (probe.size && probe.size < need.size) {
                const got = await load(probe, "Terrain detail");
                if (signal?.aborted || !got) break;
                probes++;
                continue;
            }

            // Coarse tiles first, so that a limit on the count drops the finest ones.
            const ordered = new Map([...need.entries()].sort((a, b) => a[1].z - b[1].z)
                .slice(0, Math.max(0, maxTiles - asked)));
            const got = await load(ordered, "Terrain detail");
            if (signal?.aborted || !got) break;
        }
        return terrain;
    }

    return {
        frame, radius, geodesy, lat, lon, pixelSize, zoomForRange, prepare,
        get terrain() { return terrain; },
        /**
         * The tiles of one zoom level that touch a box of `half` metres each way round a
         * place of the frame, as [{z, x, y}]. Any level: not limited to the store's own.
         */
        tilesNear(east, north, half, z) {
            const into = new Map();
            tilesOver(east, north, half, z, into);
            return [...into.values()];
        },
        /**
         * Use tiles that were put in the store from somewhere else (a finer survey): a patch
         * for each one the store holds. A survey tile can replace a tile of the same level
         * that already has a patch, so that patch is made again from the new heights. The
         * terrain from before (`terrain` read before this) does not change: see addPatches.
         * @returns {number} how many were used
         */
        useTiles(ids) {
            const fresh = new Map();
            for (const id of ids) {
                const tile = store.get(id.z, id.x, id.y);
                if (tile) fresh.set(`${tile.z}/${tile.x}/${tile.y}`, tile);
            }
            for (const key of fresh.keys()) patches.delete(key);
            addPatches([...fresh.values()], true);
            return fresh.size;
        },
        /** The level that a stage's `detail` covered the search area with, or null. */
        get detailCover() { return detailCover; },
        /** Tiles held, counted by zoom level: {zoom: count}. */
        tileCounts() {
            const counts = {};
            for (const patch of patches.values()) counts[patch.tag.z] = (counts[patch.tag.z] ?? 0) + 1;
            return counts;
        },
        /**
         * What was learned about the source, by zoom level: `detail` is the typical height a
         * level adds over the one before it, in metres, and `keeps` is the part of the
         * coarser level's detail that it keeps (about 0.5 on real terrain, near 0 for a level
         * that is the coarser one drawn larger).
         */
        detailByZoom() {
            const out = {};
            for (const z of [...details.keys()].sort((a, b) => a - b)) {
                out[z] = {detail: +middle(details.get(z)).toFixed(2), keeps: +ratioOf(z).toFixed(2)};
            }
            return out;
        },
    };
}
