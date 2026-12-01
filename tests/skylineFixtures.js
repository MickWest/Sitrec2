// A made-up world for the skyline tests: terrain from a formula, served as elevation tiles.
//
// The tests need a ground truth, and a real elevation source would give them a network
// dependency instead. So the terrain here is a sum of smooth hills at a fixed place, and the
// "tile server" samples that formula into 256-pixel Web Mercator tiles on request, the way a real
// source would. Everything downstream (the tile store, the plan, the horizon, the solver) is the
// real code.

import {SkylineTileStore} from "../src/skyline/SkylineTiles.js";
import {createGeodesy} from "../src/skyline/SkylineGeodesy.js";
import {createTerrainPlan} from "../src/skyline/SkylineTerrainPlan.js";

export const CENTRE = {lat: 37.2, lon: -118.4};
const DEG = Math.PI / 180;
const M_PER_DEG = 111320;

/** Web Mercator, with the same four methods as the app's CTileMappingGoogleMapsCompatible. */
export const mercator = {
    lon2Tile: (lon, z) => (lon + 180) / 360 * 2 ** z,
    lat2Tile: (lat, z) => (1 - Math.log(Math.tan(lat * DEG) + 1 / Math.cos(lat * DEG)) / Math.PI) / 2 * 2 ** z,
    tile2Lon: (x, z) => x / 2 ** z * 360 - 180,
    tile2Lat: (y, z) => {
        const n = Math.PI - 2 * Math.PI * y / 2 ** z;
        return Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))) / DEG;
    },
};

// Hills as [east km, north km, height m, width km] from CENTRE. A ring of unlike hills a few
// kilometres out, a far range, and low ground in the middle where the cameras stand.
const HILLS = [
    [6, 2, 900, 1.6], [4.5, 5, 1300, 1.2], [1, 7, 700, 2.2], [-3, 6.5, 1500, 1.0], [-6.5, 3, 1000, 1.8],
    [-7, -1.5, 1250, 1.3], [-4, -6, 800, 2.0], [0.5, -7.5, 1400, 1.1], [4, -5.5, 950, 1.5], [7.5, -2, 1150, 1.4],
    [9, 6, 600, 0.9], [-9, 8, 500, 1.1], [2.5, 3.6, 420, 0.7], [-2.2, -3.1, 380, 0.6],
    [30, 10, 2600, 6], [28, -14, 2200, 5], [-32, -6, 2400, 7],
];

// Real ground is rough at every scale, and the tile plan measures that roughness, so smooth
// hills alone would not exercise it. These ripples lose a little under half their height each
// time they halve in length, down to 15 m: [wavelength m, height m, phase east, phase north].
const RIPPLES = [[4000, 60, 0.3, 1.9], [2000, 34, 1.1, 0.4], [1000, 20, 2.0, 2.7], [500, 11.5, 0.7, 1.2],
    [250, 6.6, 2.6, 0.1], [120, 3.7, 1.6, 2.2], [60, 2.1, 0.2, 0.9], [30, 1.2, 1.3, 2.5], [15, 0.7, 2.9, 0.6]];

// Every term of the ground is (something of east) x (something of north). That is what lets a
// whole tile be made from one small table for its columns and one for its rows.
const eastMetres = (lon) => (lon - CENTRE.lon) * M_PER_DEG * Math.cos(CENTRE.lat * DEG);
const northMetres = (lat) => (lat - CENTRE.lat) * M_PER_DEG;
const TERMS = HILLS.length + RIPPLES.length;

/** The east part of every term at one longitude, with each term's height folded in. */
function eastParts(lon, out, at) {
    const e = eastMetres(lon);
    let k = at;
    for (const [he, , height, width] of HILLS) out[k++] = height * Math.exp(-(((e / 1000 - he) / width) ** 2));
    for (const [length, height, phase] of RIPPLES) out[k++] = height * Math.sin(2 * Math.PI * e / length + phase);
}

/** The north part of every term at one latitude. */
function northParts(lat, out, at) {
    const n = northMetres(lat);
    let k = at;
    for (const [, hn, , width] of HILLS) out[k++] = Math.exp(-(((n / 1000 - hn) / width) ** 2));
    for (const [length, , , phase] of RIPPLES) out[k++] = Math.cos(2 * Math.PI * 0.83 * n / length + phase);
}

const pointEast = new Float64Array(TERMS), pointNorth = new Float64Array(TERMS);

/** Height above the ellipsoid of the made-up ground, metres. A formula, and never below 150 m. */
export function groundHeight(lat, lon) {
    eastParts(lon, pointEast, 0);
    northParts(lat, pointNorth, 0);
    let h = 300;
    for (let k = 0; k < TERMS; k++) h += pointEast[k] * pointNorth[k];
    return h;
}

/** A 256-pixel tile of the made-up ground, each pixel at the height of its own middle. */
function sampleTile(z, x, y) {
    const east = new Float64Array(256 * TERMS), north = new Float64Array(256 * TERMS);
    for (let i = 0; i < 256; i++) {
        eastParts(mercator.tile2Lon(x + (i + 0.5) / 256, z), east, i * TERMS);
        northParts(mercator.tile2Lat(y + (i + 0.5) / 256, z), north, i * TERMS);
    }
    const data = new Float32Array(256 * 256);
    for (let j = 0; j < 256; j++) {
        for (let i = 0; i < 256; i++) {
            let h = 300;
            for (let k = 0; k < TERMS; k++) h += east[i * TERMS + k] * north[j * TERMS + k];
            data[j * 256 + i] = h;
        }
    }
    return data;
}

/**
 * A tile store over the made-up ground. `log` collects the tiles asked for, as "z/x/y".
 * @param {object} [options]
 * @param {number} [options.nativeZoom] tiles finer than this are the tile of this level drawn
 *        larger, as a real source does past the resolution of its survey
 */
// A tile of the formula is the same every time, and making one is the slow part of these
// tests, so they are made once for the whole run.
const sampled = new Map();

export function createFixtureStore({maxZoom = 14, nativeZoom = Infinity, log = []} = {}) {
    const sample = (z, x, y) => {
        const key = `${z}/${x}/${y}`;
        if (!sampled.has(key)) sampled.set(key, sampleTile(z, x, y));
        return sampled.get(key);
    };
    /** A finer tile that holds no more than its parent: each pixel interpolated from the parent's. */
    const enlarge = (z, x, y) => {
        const parent = z - 1 > nativeZoom ? enlarge(z - 1, x >> 1, y >> 1) : sample(z - 1, x >> 1, y >> 1);
        const data = new Float32Array(256 * 256);
        const ox = (x & 1) * 128, oy = (y & 1) * 128;
        for (let j = 0; j < 256; j++) {
            const py = Math.min(255, Math.max(0, oy + j / 2 - 0.25));
            const y0 = Math.floor(py), y1 = Math.min(255, y0 + 1), ay = py - y0;
            for (let i = 0; i < 256; i++) {
                const px = Math.min(255, Math.max(0, ox + i / 2 - 0.25));
                const x0 = Math.floor(px), x1 = Math.min(255, x0 + 1), ax = px - x0;
                const top = parent[y0 * 256 + x0] + (parent[y0 * 256 + x1] - parent[y0 * 256 + x0]) * ax;
                const bottom = parent[y1 * 256 + x0] + (parent[y1 * 256 + x1] - parent[y1 * 256 + x0]) * ax;
                data[j * 256 + i] = top + (bottom - top) * ay;
            }
        }
        return data;
    };
    const store = new SkylineTileStore({
        projection: mercator, minZoom: 0, maxZoom,
        loadTile: async (z, x, y) => {
            log.push(`${z}/${x}/${y}`);
            return {width: 256, height: 256, data: z > nativeZoom ? enlarge(z, x, y) : sample(z, x, y)};
        },
    });
    store.log = log;
    return store;
}

/** A terrain plan on the made-up ground, centred on CENTRE. */
export function createFixturePlan(store = createFixtureStore(), extent = 36000) {
    return createTerrainPlan({store, geodesy: createGeodesy(), lat: CENTRE.lat, lon: CENTRE.lon, extent});
}
