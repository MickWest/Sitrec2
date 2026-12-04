// Elevation tiles made from a survey on a projected grid (lidar), for the last check of a
// Skyline match.
//
// A lidar survey is not sent as map tiles: it is a grid of posts on a national grid, one metre
// apart. These functions make the tiles that the matcher's store holds from pieces of such a
// grid. They know nothing of where the pieces come from (see SkylineLidar.js for England), and
// import nothing from the app, so the bench and the tests run them in plain Node.

/** True for a height that is a real survey value (not a void marker such as -3.4e38). */
const isHeight = (v) => v > -500 && v < 9000;

/**
 * Where a tile lies on the grid: the box of grid metres that holds it.
 *
 * @param {object}   projection  {tile2Lon(x, z), tile2Lat(y, z)}: the store's
 * @param {function} toGrid      (lon, lat) => [east, north] in metres on the grid
 * @returns {{e0, e1, n0, n1, corners}}  `corners` are the grid places of the north-west,
 *          north-east, south-west and south-east corners
 */
export function tileGridBox(projection, z, x, y, toGrid) {
    const at = (fx, fy) => toGrid(projection.tile2Lon(x + fx, z), projection.tile2Lat(y + fy, z));
    const nw = at(0, 0), ne = at(1, 0), sw = at(0, 1), se = at(1, 1);
    return {
        e0: Math.min(nw[0], sw[0]), e1: Math.max(ne[0], se[0]),
        n0: Math.min(sw[1], se[1]), n1: Math.max(nw[1], ne[1]),
        corners: {nw, ne, sw, se},
    };
}

/**
 * The squares of a fixed grid that a box touches, as their south-west corners.
 *
 * @param {{e0, e1, n0, n1}} box
 * @param {number} side     metres
 * @param {number} [pad]    metres added round the box
 * @returns {number[][]}    [[east, north], ...]
 */
export function squaresOver(box, side, pad = 0) {
    const out = [];
    for (let e = Math.floor((box.e0 - pad) / side) * side; e < box.e1 + pad; e += side) {
        for (let n = Math.floor((box.n0 - pad) / side) * side; n < box.n1 + pad; n += side) out.push([e, n]);
    }
    return out;
}

/**
 * The height at a grid place, bilinear between the posts of the rasters; NaN where no raster
 * has the place or a post next to it is a void.
 *
 * A raster is {ox, oy, metres, w, h, data}: north-up, (ox, oy) the grid place of its
 * NORTH-WEST corner, `metres` the post spacing, `data` row-major with the north row first.
 * Post (i, j) is the middle of pixel (i, j). Up to half a pixel past the edge is read from
 * the edge, so that two rasters side by side leave no gap.
 */
export function rasterHeight(rasters, e, n) {
    for (const r of rasters) {
        let c = (e - r.ox) / r.metres - 0.5, q = (r.oy - n) / r.metres - 0.5;
        if (c < -0.5 || q < -0.5 || c > r.w - 0.5 || q > r.h - 0.5) continue;
        c = Math.min(r.w - 1.000001, Math.max(0, c));
        q = Math.min(r.h - 1.000001, Math.max(0, q));
        const i = c | 0, j = q | 0, a = c - i, b = q - j, k = j * r.w + i;
        const v00 = r.data[k], v10 = r.data[k + 1], v01 = r.data[k + r.w], v11 = r.data[k + r.w + 1];
        if (!isHeight(v00) || !isHeight(v10) || !isHeight(v01) || !isHeight(v11)) return NaN;
        return (v00 * (1 - a) + v10 * a) * (1 - b) + (v01 * (1 - a) + v11 * a) * b;
    }
    return NaN;
}

/**
 * One tile of survey heights. Pixels are areas: pixel i of N is at the fraction (i + 0.5) / N
 * of the tile (the store's `posts: false`).
 *
 * Inside one tile (a few hundred metres at most) the change from latitude and longitude to the
 * grid is linear to far under a millimetre, so only the corners are converted and the pixels
 * are placed between them.
 *
 * @param {object}   box      from tileGridBox
 * @param {object[]} rasters  see rasterHeight
 * @param {number}   [size]   pixels across
 * @returns {Float32Array|null}  the survey's own heights, north row first; null when any pixel
 *          has no survey under it (the store's other tiles answer there instead)
 */
export function rasterTile(box, rasters, size = 256) {
    const {nw, ne, sw, se} = box.corners;
    const list = rasters.filter((r) => r.ox < box.e1 + r.metres && r.ox + r.w * r.metres > box.e0 - r.metres
        && r.oy - r.h * r.metres < box.n1 + r.metres && r.oy > box.n0 - r.metres);
    if (!list.length) return null;
    const data = new Float32Array(size * size);
    for (let j = 0; j < size; j++) {
        const v = (j + 0.5) / size;
        for (let i = 0; i < size; i++) {
            const u = (i + 0.5) / size;
            const e = (nw[0] * (1 - u) + ne[0] * u) * (1 - v) + (sw[0] * (1 - u) + se[0] * u) * v;
            const n = (nw[1] * (1 - u) + ne[1] * u) * (1 - v) + (sw[1] * (1 - u) + se[1] * u) * v;
            const height = rasterHeight(list, e, n);
            if (!(height === height)) return null;
            data[j * size + i] = height;
        }
    }
    return data;
}
