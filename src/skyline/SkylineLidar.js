// England's 1 m lidar survey, for the last check of a Skyline match (stage 4 of solveSkyline).
//
// The Environment Agency's LIDAR Composite DTM 2022: a terrain model with a post every metre
// over almost all of England, heights good to about 15 cm, under the Open Government Licence.
// Its WCS 2.0 service sends pieces of the grid as GeoTIFF, and allows a page on any site to
// read them (access-control-allow-origin: *). The grid is the British National Grid, and the
// heights are metres above Ordnance Datum Newlyn, which is mean sea level to well under a
// metre.
//
// Elevation tiles are good to a few metres, and smooth away the small crags that a skyline
// a kilometre or two away shows clearly. Two valleys of the same shape can then score alike.
// On the survey, the right one fits and the wrong one does not.
//
// The page asks the server directly. Where the page's security policy does not allow that,
// or the network does not reach it, the check is skipped and the match keeps its answers.
// The server limits how fast it is asked (HTTP 429 after a few dozen quick requests): the
// requests are paced, a refusal is waited out twice, and then the check uses what it has.

import {loadGeoTIFF} from "../geotiffLoader";
import {loadProj4} from "../proj4Loader";
import {ensureGeoidLoaded, meanSeaLevelOffset} from "../EGM96Geoid";
import {rasterTile, squaresOver, tileGridBox} from "./SkylineFineTerrain.js";
import {pauseFor} from "../YieldToBrowser";

const WCS = "https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m-2022/wcs";
const COVERAGE = "13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m";
/** The British National Grid (OSGB36). The 7-parameter datum shift is good to a few metres,
 *  and the same for every place, so it moves the ground and not its shape. */
const BNG = "+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 "
    + "+ellps=airy +towgs84=446.448,-125.157,542.06,0.15,0.247,0.842,-20.489 +units=m +no_defs";

/** Posts across one request, at any spacing: 4 MB of float32. */
const POSTS = 1000;
const TILE = 256;
/** Pieces kept from one match to the next, so that a second match nearby asks for nothing. */
const MAX_HELD = 16;
/**
 * The least time from the end of one request to the start of the next, and the waits after a
 * refusal (HTTP 429). A piece takes longer than the pause to arrive, so the pause is seldom
 * needed. It is a pauseFor, which a hidden tab does not hold back; the long waits after a
 * refusal stay timers, as a hidden tab would otherwise keep busy for 20 or 40 s.
 */
const PAUSE_MS = 400;
const WAITS_S = [20, 40];

const NAME = "England lidar";

/** key -> raster, or null where the survey has nothing; most recently used last. */
const held = new Map();

function remember(key, value) {
    held.delete(key);
    held.set(key, value);
    while (held.size > MAX_HELD) held.delete(held.keys().next().value);
}

const sleep = (ms, signal) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, {once: true});
});

/**
 * The survey as solveSkyline's `fineTerrain`: tiles are made in `store`, as the app's terrain
 * makes its own (see SkylineAppTerrain): heights above the ellipsoid, at the Terrain menu's
 * vertical scale, never below sea level. `release` takes them out again, and puts back any
 * tile of the elevation source that one of them replaced.
 *
 * @param {object} args
 * @param {object} args.store   the SkylineTileStore of the match
 * @param {number} [args.zScale]
 */
export function createEnglandLidar({store, zScale = 1}) {
    let placed = [];        // [{id, before}]: the survey tiles in the store, and what each replaced
    const placedKeys = new Set();

    async function load({groups, signal, progress}) {
        const started = performance.now();
        const stats = {requests: 0, pieces: 0, megabytes: 0, waitedSeconds: 0, seconds: 0};
        const out = {tiles: [], groups: [], stats, reason: null};
        let stop = false;
        let proj4, fromArrayBuffer;
        try {
            proj4 = await loadProj4();
            ({fromArrayBuffer} = await loadGeoTIFF());
            await ensureGeoidLoaded();
        } catch {
            out.reason = "the code to read the survey could not be loaded";
            return out;
        }
        const toBNG = proj4("WGS84", BNG);
        const toGrid = (lon, lat) => toBNG.forward([lon, lat]);

        // Each tile, where it lies on the grid, and the pieces it needs. A piece is POSTS
        // posts across at the widest spacing (a power of two metres, 1 m at least) that is
        // no wider than a pixel of the tile.
        const work = groups.map((group) => group.tiles.map((id) => {
            const box = tileGridBox(store.projection, id.z, id.x, id.y, toGrid);
            const pixel = (box.e1 - box.e0) / TILE;
            let metres = 1;
            while (metres * 2 <= pixel) metres *= 2;
            const side = metres * POSTS;
            const pieces = squaresOver(box, side, metres).map(([e, n]) => ({key: `${metres}/${e}/${n}`, e, n, metres, side}));
            return {id, box, pieces};
        }));
        const total = new Set(work.flat().flatMap((t) => t.pieces.map((p) => p.key))).size || 1;
        let done = 0;
        let lastEnd = -Infinity;        // when the last answer arrived

        /** One piece: a raster, null where the survey has nothing, undefined when not got. */
        async function fetchPiece(piece) {
            const url = `${WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${COVERAGE}`
                + `&subset=E(${piece.e},${piece.e + piece.side})&subset=N(${piece.n},${piece.n + piece.side})`
                + `&format=image/tiff${piece.metres > 1 ? `&SCALEFACTOR=${1 / piece.metres}` : ""}`;
            for (let attempt = 0; ; attempt++) {
                // A short wait, so not a timer: a hidden tab would hold a timer back.
                const rest = lastEnd + PAUSE_MS - performance.now();
                if (rest > 0) await pauseFor(rest);
                if (signal?.aborted) return undefined;
                let response;
                try {
                    response = await fetch(url, {signal});
                    lastEnd = performance.now();
                } catch {
                    if (!signal?.aborted) {
                        stop = true;
                        out.reason = "the survey's server could not be reached (offline, or not allowed by this page's security policy)";
                    }
                    return undefined;
                }
                stats.requests++;
                if (response.status === 429 || response.status === 503) {
                    if (attempt >= WAITS_S.length) {
                        stop = true;
                        out.reason = "the survey's server asked for fewer requests; only part of the survey was loaded";
                        return undefined;
                    }
                    stats.waitedSeconds += WAITS_S[attempt];
                    await progress?.(`${NAME}: the server asks to wait ${WAITS_S[attempt]} s`, done / total);
                    await sleep(WAITS_S[attempt] * 1000, signal);
                    continue;
                }
                // Outside the survey the server answers 404 with an exception report.
                const type = response.headers.get("content-type") ?? "";
                if (response.status === 404 || (response.ok && !type.includes("tiff"))) {
                    remember(piece.key, null);
                    return null;
                }
                if (!response.ok) return undefined;
                try {
                    const buffer = await response.arrayBuffer();
                    lastEnd = performance.now();
                    stats.megabytes += buffer.byteLength / 1e6;
                    const image = await (await fromArrayBuffer(buffer)).getImage();
                    const w = image.getWidth(), h = image.getHeight();
                    const [data] = await image.readRasters();
                    // The place of the piece is the one asked for. (The file's own north
                    // resolution has the wrong sign for a raster whose origin is its north edge.)
                    const raster = {ox: piece.e, oy: piece.n + piece.side, metres: piece.side / w, w, h, data};
                    let any = false;
                    for (let i = 0; i < data.length && !any; i += 97) any = data[i] > -500 && data[i] < 9000;
                    remember(piece.key, any ? raster : null);
                    if (any) stats.pieces++;
                    return any ? raster : null;
                } catch {
                    return undefined;
                }
            }
        }

        for (const tiles of work) {
            const pieces = new Map();
            let empty = 0, found = 0;
            for (const tile of tiles) {
                for (const piece of tile.pieces) {
                    if (pieces.has(piece.key)) continue;
                    if (held.has(piece.key)) {
                        const raster = held.get(piece.key);
                        remember(piece.key, raster);
                        pieces.set(piece.key, raster);
                        continue;
                    }
                    // An answer whose first pieces have no survey under them is outside it.
                    if (stop || signal?.aborted || (empty >= 2 && !found)) continue;
                    const raster = await fetchPiece(piece);
                    pieces.set(piece.key, raster);
                    if (raster) found++;
                    else if (raster === null) empty++;
                    done++;
                    await progress?.(`${NAME}: ${done}/${total} pieces`, done / total);
                }
            }
            if (signal?.aborted) return out;
            let count = 0;
            for (const {id, box, pieces: need} of tiles) {
                // Two answers near each other share tiles: each is made once.
                const key = `${id.z}/${id.x}/${id.y}`;
                if (placedKeys.has(key)) { count++; continue; }
                const rasters = need.map((piece) => pieces.get(piece.key)).filter(Boolean);
                const heights = rasters.length ? rasterTile(box, rasters, TILE) : null;
                if (!heights) continue;
                // To the store's heights, as SkylineAppTerrain makes them.
                const p = store.projection;
                const latN = p.tile2Lat(id.y, id.z), latS = p.tile2Lat(id.y + 1, id.z);
                const lonW = p.tile2Lon(id.x, id.z), lonE = p.tile2Lon(id.x + 1, id.z);
                const nw = meanSeaLevelOffset(latN, lonW), ne = meanSeaLevelOffset(latN, lonE);
                const sw = meanSeaLevelOffset(latS, lonW), se = meanSeaLevelOffset(latS, lonE);
                for (let j = 0; j < TILE; j++) {
                    const v = (j + 0.5) / TILE;
                    for (let i = 0; i < TILE; i++) {
                        const u = (i + 0.5) / TILE;
                        const sea = (nw * (1 - u) + ne * u) * (1 - v) + (sw * (1 - u) + se * u) * v;
                        const value = (heights[j * TILE + i] + sea) * zScale;
                        heights[j * TILE + i] = value > sea ? value : sea;
                    }
                }
                const before = store.get(id.z, id.x, id.y);
                store.add(id.z, id.x, id.y, {width: TILE, height: TILE, data: heights, posts: false});
                placed.push({id, before});
                placedKeys.add(key);
                out.tiles.push(id);
                count++;
            }
            out.groups.push({tiles: count});
        }
        stats.megabytes = +stats.megabytes.toFixed(1);
        stats.seconds = +((performance.now() - started) / 1000).toFixed(1);
        return out;
    }

    return {
        name: NAME,
        /** A first test only: the survey is England's, and the server says where it has none. */
        covers: (lat, lon) => lat > 49.85 && lat < 55.85 && lon > -6.5 && lon < 1.8,
        load,
        release() {
            for (const {id, before} of placed.reverse()) {
                store.remove(id.z, id.x, id.y);
                if (before) store.add(id.z, id.x, id.y, before);
            }
            placed = [];
            placedKeys.clear();
        },
    };
}
