// The terrain model of the skyline matcher: height patches in one local ENU frame, and the
// horizon seen from any camera position among them.
//
// ENU is East-North-Up, a flat Cartesian frame that touches the Earth at the centre of the search
// area (see SkylineGeodesy.js). A PATCH is a rectangle of posts on a regular east/north lattice.
// Each post holds the UP coordinate of the ground there. Because "up" is measured in the same
// flat frame, the curve of the Earth is already in the numbers: ground 50 km away has an up of
// about -196 m before its own height is added. A sight line is then a straight line in plain
// Cartesian coordinates, and the elevation angle of a piece of ground is rise over run. Nothing
// in the inner loop needs trigonometry.
//
// There is one patch for each elevation tile that was fetched, at that tile's own resolution, so
// patches of different resolution overlap. A ray always reads the FINEST patch that covers the
// point it has reached. That is what lets the matcher ask for a fine tile only where it can
// change the skyline (see SkylineTerrainPlan.js) and leave everything else coarse.
//
// Pure module: typed arrays and plain objects, no imports from the app.

const DEG = Math.PI / 180;

/**
 * One patch: nx x ny posts, `cell` metres apart, with the first post at (e0, n0).
 * up[j * nx + i] is the ENU up coordinate of the ground at east = e0 + i * cell,
 * north = n0 + j * cell.
 *
 * @param {object}   spec
 * @param {object}   spec.frame    ENU frame from SkylineGeodesy.createFrame
 * @param {number}   spec.radius   local mean Earth radius, metres
 * @param {number}   spec.e0       west edge, metres
 * @param {number}   spec.n0       south edge
 * @param {number}   spec.e1       east edge
 * @param {number}   spec.n1       north edge
 * @param {number}   spec.cell     post spacing, metres
 * @param {function} spec.heightAt (latDeg, lonDeg) => height above the ellipsoid, metres
 * @param {*}        [spec.tag]    kept on the patch for the caller (the tile it came from)
 */
export function buildPatch({frame, radius, e0, n0, e1, n1, cell, heightAt, tag}) {
    const nx = Math.max(2, Math.ceil((e1 - e0) / cell) + 1);
    const ny = Math.max(2, Math.ceil((n1 - n0) / cell) + 1);
    const patch = {e0, n0, nx, ny, cell, up: new Float32Array(nx * ny), maxUp: -Infinity, tag};
    fillPatch(patch, frame, radius, heightAt);
    return patch;
}

/** (Re)read every post of a patch from the height source. */
export function fillPatch(patch, frame, radius, heightAt) {
    const {e0, n0, nx, ny, cell, up} = patch;
    const lla = [0, 0, 0];
    let maxUp = -Infinity;
    let guess = frame.h;        // the height above the ellipsoid of the post before this one
    for (let j = 0; j < ny; j++) {
        const north = n0 + j * cell;
        for (let i = 0; i < nx; i++) {
            const east = e0 + i * cell;
            const d2 = east * east + north * north;
            // Start on the surface at about the height of the previous post, so that the
            // latitude and longitude found are those of the ground and not of a point far
            // above or below it. The lean of the local vertical moves the answer sideways by
            // (height error) x (distance / radius), which is a few metres at most.
            const u0 = guess - frame.h - d2 / (2 * radius);
            frame.toLLA(east, north, u0, lla);
            const ground = heightAt(lla[0], lla[1]);
            // No tile covers this post. NaN makes every slope through it NaN, and a NaN slope
            // never beats the best one, so the post is simply not seen.
            if (ground !== ground) { up[j * nx + i] = NaN; continue; }
            // cos of the angle between the vertical here and the vertical at the centre.
            const cosTilt = 1 - d2 / (2 * radius * radius);
            const u = u0 + (ground - lla[2]) / cosTilt;
            up[j * nx + i] = u;
            if (u > maxUp) maxUp = u;
            guess = ground;
        }
    }
    patch.maxUp = maxUp;
    return patch;
}

/**
 * @param {object[]} patches  from buildPatch, in any order
 * @param {object}   frame    the ENU frame all of them were built in
 * @param {number}   radius   local mean Earth radius, metres
 */
export function createTerrain(patches, frame, radius) {
    // Finest first: the first patch in this order that covers a point is the one to read.
    const sorted = [...patches].sort((a, b) => a.cell - b.cell);
    let maxUp = -Infinity, reach = 0;
    for (const p of sorted) {
        // The part of the patch a bilinear read can use.
        p.eMax = p.e0 + (p.nx - 1) * p.cell;
        p.nMax = p.n0 + (p.ny - 1) * p.cell;
        if (p.maxUp > maxUp) maxUp = p.maxUp;
        reach = Math.max(reach, Math.hypot(Math.max(-p.e0, p.eMax), Math.max(-p.n0, p.nMax)));
    }
    return {patches: sorted, frame, radius, maxUp, reach};
}

/** Bilinear read of one patch. The point must be inside it. */
function readPatch(p, east, north) {
    const fx = (east - p.e0) / p.cell, fy = (north - p.n0) / p.cell;
    const ix = Math.min(p.nx - 2, Math.floor(fx)), iy = Math.min(p.ny - 2, Math.floor(fy));
    const ax = fx - ix, ay = fy - iy;
    const i0 = iy * p.nx + ix;
    const up = p.up;
    return (up[i0] + (up[i0 + 1] - up[i0]) * ax) * (1 - ay)
        + (up[i0 + p.nx] + (up[i0 + p.nx + 1] - up[i0 + p.nx]) * ax) * ay;
}

/** The finest patch that covers (east, north), or null. */
export function patchAt(terrain, east, north) {
    for (const p of terrain.patches) {
        if (east >= p.e0 && east <= p.eMax && north >= p.n0 && north <= p.nMax) return p;
    }
    return null;
}

/** Ground up-coordinate at (east, north) from the finest patch there; NaN outside them all. */
export function groundUp(terrain, east, north) {
    const p = patchAt(terrain, east, north);
    return p ? readPatch(p, east, north) : NaN;
}

/** The mean radius of the earth, metres: enough to take out the lean of the frame's up axis. */
const EARTH_RADIUS = 6371000;

/**
 * The height of the ground at (east, north) over the curve of the earth, as far as one patch
 * of terrain needs it: the frame's up axis is level only at its centre, and 96 km out it leans
 * by 15 metres a kilometre. NaN outside the terrain. Use it to compare points near each other.
 */
export function groundRise(terrain, east, north) {
    return groundUp(terrain, east, north) + (east * east + north * north) / (2 * EARTH_RADIUS);
}

/**
 * The highest ground in the square of side `size` round (east, north), from `steps` x `steps`
 * points spread evenly across it: [east, north, rise] (rise as groundRise), or null where there
 * is no terrain at any of them.
 */
export function highestPoint(terrain, east, north, size, steps, out = [0, 0, 0]) {
    let found = false;
    for (let j = 0; j < steps; j++) {
        for (let i = 0; i < steps; i++) {
            const e = east + ((i + 0.5) / steps - 0.5) * size, n = north + ((j + 0.5) / steps - 0.5) * size;
            const rise = groundRise(terrain, e, n);
            if (!(rise === rise)) continue;
            if (!found || rise > out[2]) { out[0] = e; out[1] = n; out[2] = rise; found = true; }
        }
    }
    return found ? out : null;
}

/**
 * A camera standing `heightAboveGround` metres over the terrain at (east, north).
 * Returns the camera object the other functions here take, or null outside the terrain.
 */
export function cameraOnGround(terrain, east, north, heightAboveGround) {
    const ground = groundUp(terrain, east, north);
    if (!Number.isFinite(ground)) return null;
    const cam = terrain.frame.cameraAt(east, north, ground + heightAboveGround);
    cam.groundUp = ground;
    return cam;
}


// Scratch for one ray: the stretch of the ray that lies inside each patch it crosses.
const MAX_SEGMENTS = 4096;
const segIn = new Float64Array(MAX_SEGMENTS);
const segOut = new Float64Array(MAX_SEGMENTS);
const segPatch = new Int32Array(MAX_SEGMENTS);

/**
 * Find where a ray from (pe, pn) along (he, hn) is inside each patch. Fills the scratch
 * arrays in patch order (finest first) and returns how many patches the ray crosses.
 */
function clipRay(patches, pe, pn, he, hn, tMin, tMax) {
    let m = 0;
    for (let q = 0; q < patches.length && m < MAX_SEGMENTS; q++) {
        const p = patches[q];
        let t0 = tMin, t1 = tMax;
        if (he > 1e-12 || he < -1e-12) {
            const a = (p.e0 - pe) / he, b = (p.eMax - pe) / he;
            if (a < b) { if (a > t0) t0 = a; if (b < t1) t1 = b; }
            else { if (b > t0) t0 = b; if (a < t1) t1 = a; }
        } else if (pe < p.e0 || pe > p.eMax) continue;
        if (hn > 1e-12 || hn < -1e-12) {
            const a = (p.n0 - pn) / hn, b = (p.nMax - pn) / hn;
            if (a < b) { if (a > t0) t0 = a; if (b < t1) t1 = b; }
            else { if (b > t0) t0 = b; if (a < t1) t1 = a; }
        } else if (pn < p.n0 || pn > p.nMax) continue;
        if (t1 <= t0) continue;
        segIn[m] = t0; segOut[m] = t1; segPatch[m] = q; m++;
    }
    return m;
}

/**
 * The horizon profile from a camera: for each azimuth, the steepest upward slope to any
 * terrain along that bearing, and how far away that terrain is.
 *
 * "Slope" is the tangent of the elevation angle, measured in the camera's OWN level frame:
 * rise along the camera's vertical over run along its horizontal. That frame differs from
 * the frame of the patches by the lean of the vertical between the two places, and the
 * camera's axes carry that difference.
 *
 * Refraction: light bends down toward the denser air near the ground, so distant terrain
 * appears higher than the straight line to it. The usual model lifts a point at range d by
 * k * d^2 / (2 * radius), where k is the refraction coefficient (about 0.13 in average
 * air, 0 for none). In slope that is k * d / (2 * radius).
 *
 * The step along a ray is the post spacing of the patch it is in, or `rangeStep` times the
 * range when that is larger. A crest that falls between two steps is read a little low; with
 * a step of s at range t the loss in angle is at most about 0.3 * s / t on a 30-degree slope,
 * so a rangeStep of 0.002 costs at most 0.03 degrees and usually far less.
 *
 * @param {object} terrain
 * @param {object} cam       from cameraOnGround / frame.cameraAt
 * @param {object} [options]
 * @param {number} [options.azStartDeg]   first azimuth, degrees clockwise from north
 * @param {number} [options.azStepDeg]
 * @param {number} [options.count]        number of azimuths
 * @param {number} [options.minDist]      ignore ground nearer than this, metres
 * @param {number} [options.maxDist]
 * @param {number} [options.stepFactor]   smallest ray step, as a fraction of the post spacing
 * @param {number} [options.rangeStep]    smallest ray step, as a fraction of the range
 * @param {number} [options.refractionK]
 * @param {boolean} [options.crests]      also record the inner crests: ridges in front of
 *        farther ground, below the skyline. They come back as profile.crests =
 *        {n, ray, tan, dist}: for each, the index of its azimuth, its slope and its range.
 * @param {number} [options.crestGap]     a crest counts when the ground next in view is this
 *        part of its range further off (plus 100 m)
 * @param {object} [out]  a profile to fill again, to save the allocation
 * @returns {{azStartDeg, azStepDeg, count, tan: Float32Array, el: Float32Array, dist: Float32Array}}
 *          `el` is the elevation angle in RADIANS
 */
export function computeHorizon(terrain, cam, options = {}, out = null) {
    const azStartDeg = options.azStartDeg ?? 0;
    const azStepDeg = options.azStepDeg ?? 0.25;
    const count = options.count ?? Math.round(360 / azStepDeg);
    const minDist = options.minDist ?? 20;
    const stepFactor = options.stepFactor ?? 1;
    const rangeStep = options.rangeStep ?? 0.002;
    const k2R = (options.refractionK ?? 0) / (2 * terrain.radius);
    const reach = Math.min(options.maxDist ?? Infinity, terrain.reach * 2);

    const profile = (out && out.tan.length === count) ? out : {
        tan: new Float32Array(count), el: new Float32Array(count), dist: new Float32Array(count),
    };
    profile.azStartDeg = azStartDeg;
    profile.azStepDeg = azStepDeg;
    profile.count = count;
    const tan = profile.tan, el = profile.el, dist = profile.dist;

    // Inner crests, when asked for: see the note at the end of the ray loop.
    const wantCrests = !!options.crests;
    const crestGap = options.crestGap ?? 0.12;
    let crests = null;
    if (wantCrests) {
        crests = profile.crests ?? {n: 0, ray: new Int32Array(1024), tan: new Float32Array(1024), dist: new Float32Array(1024)};
        crests.n = 0;
        profile.crests = crests;
    }

    const pe = cam.e, pn = cam.n, pu = cam.u;
    // Only the patches within reach of the camera. A wide search holds hundreds of patches,
    // and every ray would otherwise be tested against every one of them.
    let patches = terrain.patches;
    if (patches.length > 16 && reach < Infinity) {
        patches = patches.filter((p) => p.e0 <= pe + reach && p.eMax >= pe - reach && p.n0 <= pn + reach && p.nMax >= pn - reach);
    }
    const ee = cam.east[0], en = cam.east[1], eu = cam.east[2];
    const ne = cam.north[0], nn = cam.north[1], nu = cam.north[2];
    const ue = cam.up[0], un = cam.up[1], uu = cam.up[2];
    // The most that refraction can add to the slope of anything still ahead.
    const refractionSlack = k2R * reach;

    for (let k = 0; k < count; k++) {
        const az = (azStartDeg + k * azStepDeg) * DEG;
        const sa = Math.sin(az), ca = Math.cos(az);
        // The level direction of this bearing, as a vector in the patches' frame.
        const he = sa * ee + ca * ne, hn = sa * en + ca * nn, hu = sa * eu + ca * nu;
        const hh = he * he + hn * hn;
        const hDotUp = he * ue + hn * un;
        // The skip test below ignores the lean of the camera's vertical; this covers it.
        const slack = 2 * Math.abs(hu) + 1e-5 + refractionSlack;

        const m = clipRay(patches, pe, pn, he, hn, minDist, reach);
        let best = -Infinity, bestRun = 0;
        let t = minDist;
        while (t < reach) {
            // The finest patch that contains the ray at t.
            let cur = -1;
            for (let q = 0; q < m; q++) {
                if (segIn[q] <= t && t < segOut[q]) { cur = q; break; }
            }
            if (cur < 0) {
                // A gap. Jump to where the next patch begins, if any does.
                let next = Infinity;
                for (let q = 0; q < m; q++) if (segIn[q] > t && segIn[q] < next) next = segIn[q];
                if (next === Infinity) break;
                t = next;
                continue;
            }
            // Stay in it until it ends or a finer patch begins.
            let tEnd = segOut[cur];
            for (let q = 0; q < cur; q++) if (segIn[q] > t && segIn[q] < tEnd) tEnd = segIn[q];

            const p = patches[segPatch[cur]];
            // Skip the whole stretch when no ground in this patch can beat what is already
            // found: at range t or more, ground no higher than maxRise above the camera has
            // a slope of at most maxRise / t.
            const maxRise = p.maxUp - pu;
            if (maxRise > 0 ? (best - slack) * t > maxRise : best > slack) { t = tEnd; continue; }

            const cellStep = p.cell * stepFactor;
            const inv = 1 / p.cell, nx = p.nx, up = p.up, e0 = p.e0, n0 = p.n0;
            const ixMax = nx - 2, iyMax = p.ny - 2;
            while (t < tEnd) {
                const fx = (pe + t * he - e0) * inv, fy = (pn + t * hn - n0) * inv;
                let ix = fx | 0, iy = fy | 0;
                if (ix > ixMax) ix = ixMax;
                if (iy > iyMax) iy = iyMax;
                const ax = fx - ix, ay = fy - iy;
                const i0 = iy * nx + ix;
                const a0 = up[i0], b0 = up[i0 + nx];
                const ground = (a0 + (up[i0 + 1] - a0) * ax) * (1 - ay)
                    + (b0 + (up[i0 + nx + 1] - b0) * ax) * ay;
                const dU = ground - pu;
                const run = t * hh + dU * hu;
                const slope = (t * hDotUp + dU * uu) / run + k2R * run;
                if (slope > best) {
                    // AN INNER CREST. Ground is in view exactly where the slope sets a new
                    // record. When this record is much further off than the last one, all the
                    // ground between was hidden: the last record was a crest that stands in
                    // front of this farther ground. It is a ridge line BELOW the skyline.
                    if (wantCrests && bestRun > 0 && run - bestRun > crestGap * bestRun + 100) {
                        if (crests.n === crests.ray.length) {
                            const grow = (a) => { const b = new a.constructor(a.length * 2); b.set(a); return b; };
                            crests.ray = grow(crests.ray); crests.tan = grow(crests.tan); crests.dist = grow(crests.dist);
                        }
                        crests.ray[crests.n] = k; crests.tan[crests.n] = best; crests.dist[crests.n] = bestRun;
                        crests.n++;
                    }
                    best = slope; bestRun = run;
                }
                const far = t * rangeStep;
                t += far > cellStep ? far : cellStep;
            }
        }
        tan[k] = best;
        dist[k] = bestRun;
        el[k] = Math.atan(best);
    }
    return profile;
}

/**
 * The terrain that makes the skyline, or nearly does.
 *
 * For each azimuth this marches the ray again and reports the ground whose slope comes within
 * `marginTan` of the horizon slope that computeHorizon found. That is the ground a finer
 * elevation tile could change the skyline with. Ground far below the horizon along its own
 * sight line cannot, at any resolution.
 *
 * @param {function} visit (east, north, range, azIndex) called for each such sample
 */
export function visitSkylineSupport(terrain, cam, profile, options, visit) {
    const minDist = options.minDist ?? 20;
    const stepFactor = options.stepFactor ?? 1;
    const rangeStep = options.rangeStep ?? 0.004;
    const marginTan = options.marginTan ?? 0.02;
    const k2R = (options.refractionK ?? 0) / (2 * terrain.radius);
    const reach = Math.min(options.maxDist ?? Infinity, terrain.reach * 2);
    const patches = terrain.patches;
    const pe = cam.e, pn = cam.n, pu = cam.u;

    for (let k = 0; k < profile.count; k++) {
        const az = (profile.azStartDeg + k * profile.azStepDeg) * DEG;
        const sa = Math.sin(az), ca = Math.cos(az);
        const he = sa * cam.east[0] + ca * cam.north[0];
        const hn = sa * cam.east[1] + ca * cam.north[1];
        const hu = sa * cam.east[2] + ca * cam.north[2];
        const hh = he * he + hn * hn;
        const hDotUp = he * cam.up[0] + hn * cam.up[1];
        const threshold = profile.tan[k] - marginTan;
        // Nothing past the horizon point is in view. A short way beyond it is kept, so that a
        // finer tile there can still raise the crest.
        const stopAt = Math.min(reach, profile.dist[k] * 1.25 + 500);

        const m = clipRay(patches, pe, pn, he, hn, minDist, stopAt);
        let t = minDist;
        while (t < stopAt) {
            let cur = -1;
            for (let q = 0; q < m; q++) {
                if (segIn[q] <= t && t < segOut[q]) { cur = q; break; }
            }
            if (cur < 0) {
                let next = Infinity;
                for (let q = 0; q < m; q++) if (segIn[q] > t && segIn[q] < next) next = segIn[q];
                if (next === Infinity) break;
                t = next;
                continue;
            }
            let tEnd = segOut[cur];
            for (let q = 0; q < cur; q++) if (segIn[q] > t && segIn[q] < tEnd) tEnd = segIn[q];
            const p = patches[segPatch[cur]];
            const cellStep = p.cell * stepFactor;
            while (t < tEnd) {
                const east = pe + t * he, north = pn + t * hn;
                const dU = readPatch(p, east, north) - pu;
                const run = t * hh + dU * hu;
                const slope = (t * hDotUp + dU * cam.up[2]) / run + k2R * run;
                if (slope >= threshold) visit(east, north, run, k);
                const far = t * rangeStep;
                t += far > cellStep ? far : cellStep;
            }
        }
    }
}

/** Linear interpolation of a profile's elevation (radians) at an azimuth in degrees. */
export function horizonAt(profile, azDeg) {
    let f = (azDeg - profile.azStartDeg) / profile.azStepDeg;
    const wraps = Math.abs(profile.count * profile.azStepDeg - 360) < 1e-6;
    if (wraps) {
        f %= profile.count;
        if (f < 0) f += profile.count;
        const i = Math.floor(f), a = f - i;
        const j = i + 1 === profile.count ? 0 : i + 1;
        return profile.el[i] + (profile.el[j] - profile.el[i]) * a;
    }
    // A profile of part of the circle starts at whatever bearing the caller chose, so the same
    // bearing may arrive a whole turn away from it.
    const turn = 360 / profile.azStepDeg;
    f -= Math.floor(f / turn) * turn;
    if (f > profile.count - 1) return NaN;
    const i = Math.min(profile.count - 2, Math.floor(f)), a = f - i;
    return profile.el[i] + (profile.el[i + 1] - profile.el[i]) * a;
}
