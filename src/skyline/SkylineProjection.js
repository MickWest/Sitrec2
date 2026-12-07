// How the picture maps directions, for Match Skyline.
//
// The solver was built for a pinhole, the projection of the look view's ordinary camera. The
// look view can also draw through a fisheye lens (Camera > FOV > Fisheye, FisheyeProjection.js)
// or as a panorama (Camera > FOV > Panoramic Camera, PanoramicCamera.js). A match that assumes a
// pinhole for such a view finds a pose that explains the picture through the WRONG lens: the
// line it draws over the video can fit, and the look view, which draws through the real lens,
// then does not. This module is the lens of the look view as the solver needs it.
//
//
// THE CAMERA FRAME is the solver's [right, down, fwd] (cameraBasis in SkylineSolve.js). A
// projection maps a direction in that frame to a point of the picture, and back.
//
// THE SCALE f, in picture pixels per radian at the optical axis, is the one number of the lens
// that the search changes. For a pinhole it is the focal length. For a radial lens it is the
// focal length of CameraLens.js (an image radius of f rho(theta)). For a panorama it is the
// pixels per radian along both axes. So the search over the field of view is a search over f
// for every projection, and only the conversion to the app's own FOV setting differs.
//
// A PROJECTION is plain data, so that it goes to the workers with the rest of the setup:
//
//   {kind: "radial", lens: {type, curveK, distortion}, cx, cy, roll, mask, maxRho, maxTheta}
//   {kind: "equirect", cx, cy, roll: 0}
//
// cx, cy: where the optical axis is, in picture pixels from the middle of the picture.
// roll: the image rotation of the fisheye render (fisheye.roll), in radians.
// mask: with Show Image Circle, the render is black further than this from the axis, in
// picture pixels; null when nothing is masked. The radius does not change with the focal length
// (it is circlePct of the half height), so a point outside it is not imaged at any FOV.
// null is the pinhole with its axis through the middle, and the solver keeps its own code for
// that, so a match through an ordinary camera is unchanged.
//
// THE CAMERA PLANE. Each skyline point is first moved to the camera plane: its offset from the
// optical axis, with the image rotation taken out. A turn of the image about the axis is the
// same as a roll of the camera for any of these lenses, so with the rotation taken out here the
// roll that the solver finds is the roll of the camera, as for a pinhole.
//
// Pure module: no imports from the app except CameraLens.js, which is pure too.

import {clampCurveK, lensMaxRho, lensMaxTheta, lensRho, lensTheta, LENS_PRESETS} from "../CameraLens.js";

/**
 * A projection for the solver, from a description of the look view's lens.
 *
 * @param {object|null} spec  {kind: "radial", lensType, curveK, distortion, cx, cy, roll, maskRadius}, or
 *                            {kind: "equirect", cx, cy}, or null / {kind: "pinhole"}
 * @returns {object|null}     null for the centred pinhole
 */
export function makeProjection(spec) {
    if (!spec || spec.kind === "pinhole") return null;
    const cx = spec.cx ?? 0, cy = spec.cy ?? 0;
    if (spec.kind === "equirect") return {kind: "equirect", cx, cy, roll: 0};
    if (spec.kind === "radial") {
        if (!LENS_PRESETS[spec.lensType]) throw new Error(`Unknown lens type "${spec.lensType}"`);
        const lens = {
            type: spec.lensType,
            curveK: clampCurveK(spec.curveK ?? 0.5),
            distortion: spec.distortion ? [...spec.distortion] : [0, 0, 0],
        };
        const mask = spec.maskRadius > 0 ? spec.maskRadius : null;
        return {kind: "radial", lens, cx, cy, roll: spec.roll ?? 0, mask, maxRho: lensMaxRho(lens), maxTheta: lensMaxTheta(lens)};
    }
    throw new Error(`Unknown projection "${spec.kind}"`);
}

/** The picture offset (from the middle of the picture) of a point, on the camera plane. */
export function toCameraPlane(p, x, y, out = [0, 0]) {
    const dx = x - p.cx, dy = y - p.cy;
    if (!p.roll) { out[0] = dx; out[1] = dy; return out; }
    // The fisheye render turns a camera-plane direction (a, b), y down, to (c a + s b, -s a + c b)
    // in the picture (see fisheyeClip in FisheyeProjection.js). This is the inverse turn.
    const c = Math.cos(p.roll), s = Math.sin(p.roll);
    out[0] = c * dx - s * dy;
    out[1] = s * dx + c * dy;
    return out;
}

/** A camera-plane offset as an offset from the middle of the picture: toCameraPlane reversed. */
export function fromCameraPlane(p, a, b, out = [0, 0]) {
    if (!p.roll) { out[0] = a + p.cx; out[1] = b + p.cy; return out; }
    const c = Math.cos(p.roll), s = Math.sin(p.roll);
    out[0] = c * a + s * b + p.cx;
    out[1] = -s * a + c * b + p.cy;
    return out;
}

/**
 * The unit direction, in the camera frame, of the ray through a camera-plane offset.
 *
 * A point that the lens cannot image (past the edge of a fisheye's curve, or beyond the poles
 * of a panorama) gets the ray at the limit, so that `out` is always a direction, and the
 * answer is false. A point under the mask of the image circle gets its own ray, and false.
 *
 * @returns {boolean} true when the lens images that point
 */
export function planeToRay(p, f, a, b, out) {
    if (p.kind === "equirect") {
        let lon = a / f, lat = b / f;
        const ok = Math.abs(lon) <= Math.PI && Math.abs(lat) <= Math.PI / 2;
        if (lat > Math.PI / 2) lat = Math.PI / 2; else if (lat < -Math.PI / 2) lat = -Math.PI / 2;
        const cl = Math.cos(lat);
        out[0] = cl * Math.sin(lon); out[1] = Math.sin(lat); out[2] = cl * Math.cos(lon);
        return ok;
    }
    const r = Math.hypot(a, b);
    if (r < 1e-12) { out[0] = 0; out[1] = 0; out[2] = 1; return true; }
    let rho = r / f;
    const inCurve = rho <= p.maxRho + 1e-12;
    if (!inCurve) rho = p.maxRho;
    const ok = inCurve && !(p.mask && r > p.mask * (1 + 1e-9));
    let theta = lensTheta(p.lens, rho);
    if (!(theta === theta)) return (out[0] = 0, out[1] = 0, out[2] = 1, false);
    if (theta > p.maxTheta) theta = p.maxTheta;
    const s = Math.sin(theta) / r;
    out[0] = a * s; out[1] = b * s; out[2] = Math.cos(theta);
    return ok;
}

/**
 * The camera-plane offset where a direction in the camera frame is imaged.
 * @returns {boolean} false when the lens does not image that direction (`out` is then unchanged)
 */
export function rayToPlane(p, f, x, y, z, out) {
    if (p.kind === "equirect") {
        out[0] = f * Math.atan2(x, z);
        out[1] = f * Math.atan2(y, Math.hypot(x, z));
        return true;
    }
    const length = Math.hypot(x, y, z);
    if (!(length > 0)) return false;
    const c = z / length;
    const theta = Math.acos(c > 1 ? 1 : c < -1 ? -1 : c);
    if (theta > p.maxTheta + 1e-9) return false;
    const rho = lensRho(p.lens, theta);
    if (!Number.isFinite(rho)) return false;
    if (p.mask && f * rho > p.mask * (1 + 1e-9)) return false;
    const side = Math.hypot(x, y);
    if (side < 1e-12 * length) { out[0] = 0; out[1] = 0; return true; }
    const m = f * rho / side;
    out[0] = x * m; out[1] = y * m;
    return true;
}

const LATITUDE_STEP = 1e-4;
const _lo = [0, 0], _hi = [0, 0];

/**
 * Picture pixels per radian of camera latitude at a direction, with the camera longitude held:
 * how far the point moves in the picture as the direction rises. The solver turns an error of
 * elevation into pixels with this; for a pinhole it is the formula in scorePose.
 *
 * Camera longitude and latitude are angles in the camera's own frame: the longitude about its
 * down axis from the view axis, and the latitude from the plane of its right and view axes.
 */
export function latitudeScale(p, f, x, y, z) {
    if (p.kind === "equirect") return f;
    const lon = Math.atan2(x, z), lat = Math.atan2(y, Math.hypot(x, z));
    const at = (l, out) => {
        const cl = Math.cos(l);
        return rayToPlane(p, f, cl * Math.sin(lon), Math.sin(l), cl * Math.cos(lon), out);
    };
    const lo = at(lat - LATITUDE_STEP, _lo), hi = at(lat + LATITUDE_STEP, _hi);
    if (lo && hi) return Math.hypot(_hi[0] - _lo[0], _hi[1] - _lo[1]) / (2 * LATITUDE_STEP);
    // At the edge of what the lens images: one side.
    const mid = [0, 0];
    if (!at(lat, mid)) return 0;
    const side = lo ? _lo : hi ? _hi : null;
    return side ? Math.hypot(side[0] - mid[0], side[1] - mid[1]) / LATITUDE_STEP : 0;
}

/**
 * Points round the border of the picture, on the camera plane: what the edge of the picture
 * sees, for the width of horizon that a pose needs. With the mask of the image circle, a point
 * outside the circle moves in along its radius to the circle. The picture and the circle both
 * contain the axis, so the result is the border of the part that is not black.
 * @returns {{u: Float64Array, v: Float64Array}}
 */
export function pictureBorder(p, width, height, perSide = 24) {
    const n = 4 * perSide;
    const u = new Float64Array(n), v = new Float64Array(n);
    const plane = [0, 0];
    let k = 0;
    const put = (x, y) => {
        toCameraPlane(p, x - width / 2, y - height / 2, plane);
        const r = Math.hypot(plane[0], plane[1]);
        const scale = p.mask && r > p.mask ? p.mask / r : 1;
        u[k] = plane[0] * scale; v[k] = plane[1] * scale; k++;
    };
    for (let i = 0; i < perSide; i++) {
        const t = i / perSide;
        put(t * width, 0);
        put(width, t * height);
        put((1 - t) * width, height);
        put(0, (1 - t) * height);
    }
    return {u, v};
}

/**
 * How far the picture reaches each side of the view axis, as camera longitude, degrees: the
 * half field of view across for a pinhole, and the like for any lens. For the widths of the
 * terrain the solver fetches before it knows the tilt; a pose that is not level sees a little
 * further round, which the callers' margins allow for.
 */
export function halfSpanDeg(p, f, width, height) {
    const {u, v} = pictureBorder(p, width, height);
    const ray = [0, 0, 0];
    let max = 0;
    for (let k = 0; k < u.length; k++) {
        planeToRay(p, f, u[k], v[k], ray);
        const lon = Math.abs(Math.atan2(ray[0], ray[2])) * 180 / Math.PI;
        if (lon > max) max = lon;
    }
    return Math.min(180, max);
}

/**
 * The focal length (pixels) of a fisheye render, from its full field across the image circle,
 * for a picture `height` pixels high: the inverse of fisheyeStarLens in FisheyeProjection.js.
 */
export function fisheyeFocalFromFov(lens, fovDeg, circlePct, height) {
    return (circlePct / 100) * (height / 2) / lensRho(lens, fovDeg * Math.PI / 360);
}

/** The full field across the image circle (degrees) of a fisheye render with focal length f. */
export function fisheyeFovFromFocal(lens, f, circlePct, height) {
    return 2 * lensTheta(lens, (circlePct / 100) * (height / 2) / f) * 180 / Math.PI;
}
