// Match Skyline through the look view's lens: the fisheye and the panorama.
//
// The solver was built on a pinhole. Through a fisheye render it found a pose that explained the
// video through the WRONG lens: the cyan line fitted the video, and the look view, drawn through
// the real lens, did not. These tests hold the solver's projections to the render's own CPU twins
// (fisheyeProjectView, panoramaProject), and then solve for a KNOWN camera through each lens, as
// tests/SkylineSolve.test.js does for the pinhole.

import {Vector3} from "three";
import {fisheye, fisheyeProjectView} from "../src/FisheyeProjection";
import {panoramaProject} from "../src/rendering/PanoramaMath";
import {panoramic} from "../src/PanoramicCamera";
import {
    fisheyeFocalFromFov, fisheyeFovFromFocal, fromCameraPlane, halfSpanDeg, makeProjection, pictureBorder, planeToRay,
    rayToPlane, toCameraPlane,
} from "../src/skyline/SkylineProjection";
import {lensFovFromFocal, lensKey, lookViewLens} from "../src/skyline/SkylineLookLens";
import {cameraOnGround, computeHorizon, horizonAt} from "../src/skyline/SkylineTerrain";
import {pixelToAzEl, projectHorizon, scorePose, pickSamples, solveSkyline} from "../src/skyline/SkylineSolve";
import {createFixturePlan, createFixtureStore} from "./skylineFixtures";

const DEG = Math.PI / 180;
const W = 1280, H = 720;

const FISHEYE_DEFAULTS = {
    enabled: false, lensType: "equisolidFisheye", fov: 180, circlePct: 100, centerX: 0, centerY: 0, roll: 0,
    showCircle: true, curveK: 0.5,
};
afterEach(() => {
    Object.assign(fisheye, FISHEYE_DEFAULTS);
    panoramic.enabled = false;
    panoramic.hfov = 180;
});

/** The picture pixel of a camera-frame direction [right, down, fwd] through a projection. */
function throughProjection(p, f, d) {
    const plane = [0, 0], at = [0, 0];
    if (!rayToPlane(p, f, d[0], d[1], d[2], plane)) return null;
    fromCameraPlane(p, plane[0], plane[1], at);
    return [at[0] + W / 2, at[1] + H / 2];
}

/** A camera-frame direction at field angle theta from the view axis, turned psi round it. */
function direction(thetaDeg, psiDeg) {
    const t = thetaDeg * DEG, s = psiDeg * DEG;
    return [Math.sin(t) * Math.cos(s), Math.sin(t) * Math.sin(s), Math.cos(t)];
}

describe("the solver's lens is the look view's lens", () => {
    test.each([
        ["equisolidFisheye", 0.5, 120, 100, 0, 0, 0],
        ["generalFisheye", 0.8895873561137241, 47.38, 100, 7.18, 2.29, 0],     // the allsky sitch's lens
        ["generalFisheye", -0.3, 90, 120, -4, 6, 17],
        ["orthographicFisheye", 1, 150, 90, 3, -5, -25],
        ["equidistantFisheye", 0, 200, 140, 0, 0, 40],
        ["stereographic", -0.5, 160, 100, -6, -3, 5],
        ["rectilinear", -1, 60, 100, 2, 1, 10],
    ])("a %s fisheye (k %s, FOV %s, circle %s%%, centre %s %s, roll %s) draws each direction where the render does",
        (lensType, curveK, fov, circlePct, centerX, centerY, roll) => {
            Object.assign(fisheye, {enabled: true, lensType, curveK, fov, circlePct, centerX, centerY, roll, showCircle: false});
            const look = lookViewLens(W, H);
            expect(look.kind).toBe("fisheye");
            const p = makeProjection(look.projection);
            let checked = 0;
            for (const theta of [0, 5, 20, 0.4 * fov]) {
                for (const psi of [0, 37, 90, 160, 250, 320]) {
                    const d = direction(theta, psi);
                    const mine = throughProjection(p, look.focalPx, d);
                    // The render's twin takes a view-space vector: +x right, +y UP, -z forward.
                    const ndc = fisheyeProjectView(new Vector3(d[0], -d[1], -d[2]).multiplyScalar(500), W / H);
                    const render = [(ndc.x + 1) * W / 2, (1 - ndc.y) * H / 2];
                    expect(mine[0]).toBeCloseTo(render[0], 6);
                    expect(mine[1]).toBeCloseTo(render[1], 6);
                    // And back: the picture point is the same direction.
                    const plane = toCameraPlane(p, mine[0] - W / 2, mine[1] - H / 2), ray = [0, 0, 0];
                    expect(planeToRay(p, look.focalPx, plane[0], plane[1], ray)).toBe(true);
                    for (let k = 0; k < 3; k++) expect(ray[k]).toBeCloseTo(d[k], 9);
                    checked++;
                }
            }
            expect(checked).toBe(24);
        });

    test.each([[200], [360], [90]])("a %s degree panorama draws each direction where the render does", (hfov) => {
        // A view the shape of the picture: equal pixels per degree, the full width for hfov.
        Object.assign(panoramic, {enabled: true, hfov});
        const look = lookViewLens(W, H);
        expect(look.kind).toBe("panorama");
        const p = makeProjection(look.projection);
        const vfov = Math.min(180, hfov * H / W);
        const fittedHeight = W * vfov / hfov;
        for (const lon of [-0.45 * hfov, -30, 0, 12, 0.45 * hfov]) {
            for (const lat of [-0.4 * vfov, -5, 0, 20, 0.4 * vfov]) {
                const d = [Math.cos(lat * DEG) * Math.sin(lon * DEG), -Math.sin(lat * DEG), Math.cos(lat * DEG) * Math.cos(lon * DEG)];
                const mine = throughProjection(p, look.focalPx, d);
                const ndc = panoramaProject(new Vector3(d[0], -d[1], -d[2]).multiplyScalar(500), hfov, vfov);
                const render = [(ndc.x + 1) * W / 2, H / 2 - ndc.y * fittedHeight / 2];
                expect(mine[0]).toBeCloseTo(render[0], 6);
                expect(mine[1]).toBeCloseTo(render[1], 6);
            }
        }
        expect(halfSpanDeg(p, look.focalPx, W, H)).toBeCloseTo(Math.min(180, hfov / 2), 6);
    });

    test("the field of view a match finds goes back to the setting it came from", () => {
        Object.assign(fisheye, {enabled: true, lensType: "generalFisheye", curveK: 0.7, fov: 140, circlePct: 120});
        const fish = lookViewLens(W, H);
        expect(lensFovFromFocal(fish, fish.focalPx, W, H)).toBeCloseTo(140, 9);
        // The conversion uses the lens as it was read at the start of the search, not as it is
        // now: a change of curve during a search does not change the answer's FOV.
        Object.assign(fisheye, {curveK: 0.3, circlePct: 60});
        expect(lensFovFromFocal(fish, fish.focalPx, W, H)).toBeCloseTo(140, 9);
        const lens = {type: "generalFisheye", curveK: 0.7};
        expect(fisheyeFovFromFocal(lens, fisheyeFocalFromFov(lens, 96, 80, H), 80, H)).toBeCloseTo(96, 9);
        fisheye.enabled = false;
        Object.assign(panoramic, {enabled: true, hfov: 250});
        const pano = lookViewLens(W, H);
        expect(lensFovFromFocal(pano, pano.focalPx, W, H)).toBeCloseTo(250, 9);
        panoramic.enabled = false;
        expect(lookViewLens(W, H)).toBeNull();
    });

    test("the focal limits are the ends of the lens's own FOV setting", () => {
        const fovAt = (look, f) => fisheyeFovFromFocal({type: look.projection.lensType, curveK: look.projection.curveK},
            f, look.circlePct, H);
        // Equisolid reaches 360; orthographic folds back past 180, so it stops there.
        Object.assign(fisheye, {enabled: true, lensType: "equisolidFisheye", fov: 180});
        let look = lookViewLens(W, H);
        expect(fovAt(look, look.focalLimits[0])).toBeCloseTo(360, 6);
        expect(fovAt(look, look.focalLimits[1])).toBeCloseTo(10, 6);
        Object.assign(fisheye, {lensType: "orthographicFisheye", fov: 150});
        look = lookViewLens(W, H);
        expect(fovAt(look, look.focalLimits[0])).toBeCloseTo(180, 6);
        fisheye.enabled = false;
        Object.assign(panoramic, {enabled: true, hfov: 120});
        look = lookViewLens(W, H);
        expect(W / look.focalLimits[0] / DEG).toBeCloseTo(360, 9);
        expect(W / look.focalLimits[1] / DEG).toBeCloseTo(1, 9);
    });

    test("a lens with another curve, circle size, center or roll has another key; Show Image Circle does not change it", () => {
        Object.assign(fisheye, {enabled: true, lensType: "generalFisheye", curveK: 0.8, fov: 120, centerX: 4});
        const key = lensKey(lookViewLens(W, H));
        fisheye.fov = 90;
        expect(lensKey(lookViewLens(W, H))).toBe(key);
        fisheye.showCircle = !fisheye.showCircle;
        expect(lensKey(lookViewLens(W, H))).toBe(key);
        for (const change of [{curveK: 0.7}, {centerX: 5}, {centerY: 1}, {roll: 2}, {circlePct: 90}, {lensType: "equidistantFisheye"}]) {
            const keep = {...fisheye};
            Object.assign(fisheye, change);
            expect(lensKey(lookViewLens(W, H))).not.toBe(key);
            Object.assign(fisheye, keep);
        }
        fisheye.enabled = false;
        expect(lensKey(lookViewLens(W, H))).toBe("pinhole");
        panoramic.enabled = true;
        expect(lensKey(lookViewLens(W, H))).not.toBe(key);
    });

    test("with Show Image Circle, the black outside the circle is not imaged", () => {
        // Equisolid, 180 degrees across a circle the height of the picture: radius 360 px.
        Object.assign(fisheye, {enabled: true, lensType: "equisolidFisheye", fov: 180, circlePct: 100, showCircle: true});
        const look = lookViewLens(W, H);
        const masked = makeProjection(look.projection);
        const open = makeProjection({...look.projection, maskRadius: 0});
        const f = look.focalPx, ray = [0, 0, 0], plane = [0, 0];
        expect(planeToRay(masked, f, 300, 0, ray)).toBe(true);
        expect(planeToRay(masked, f, 0, -359, ray)).toBe(true);
        // Inside the picture, outside the circle: the render is black there.
        expect(planeToRay(masked, f, 500, 0, ray)).toBe(false);
        expect(planeToRay(open, f, 500, 0, ray)).toBe(true);
        expect(rayToPlane(masked, f, ray[0], ray[1], ray[2], plane)).toBe(false);
        expect(rayToPlane(open, f, ray[0], ray[1], ray[2], plane)).toBe(true);
        // The edge of what is visible is the circle: the rim is 90 degrees off the axis.
        const {u, v} = pictureBorder(masked, W, H);
        for (let k = 0; k < u.length; k++) expect(Math.hypot(u[k], v[k])).toBeLessThanOrEqual(360 + 1e-9);
        expect(halfSpanDeg(masked, f, W, H)).toBeCloseTo(90, 6);
        expect(halfSpanDeg(open, f, W, H)).toBeGreaterThan(150);
    });
});

// ---------------------------------------------------------------------------------------
// Solving for a known camera through a lens.
// ---------------------------------------------------------------------------------------

/**
 * The skyline a camera at a known pose sees through a projection, as extractSkyline gives one:
 * in each column, the row where the sky ends, found by halving.
 */
async function skylineThrough(plan, truth, projection, {columns = 400} = {}) {
    const terrain = await plan.prepare({
        cameras: [{east: truth.east, north: truth.north}], heightAboveGround: truth.heightAboveGround,
        anglePerPixel: 1 / truth.focalPx, heightAccuracy: 1,
    });
    const cam = cameraOnGround(terrain, truth.east, truth.north, truth.heightAboveGround);
    const profile = computeHorizon(terrain, cam, {azStartDeg: 0, azStepDeg: 0.05, count: 7200, minDist: 100});
    const x = new Float32Array(columns), y = new Float32Array(columns), weight = new Float32Array(columns);
    const azel = [0, 0];
    // Above the terrain's horizon (sky) is > 0.
    const sky = (column, row) => {
        pixelToAzEl(truth, W, H, column, row, azel, projection);
        return azel[1] - horizonAt(profile, azel[0]);
    };
    let valid = 0;
    for (let i = 0; i < columns; i++) {
        x[i] = (i + 0.5) * W / columns;
        let top = 0, bottom = H;
        if (!(sky(x[i], top) > 0 && sky(x[i], bottom) < 0)) { y[i] = NaN; continue; }
        for (let pass = 0; pass < 40; pass++) {
            const mid = (top + bottom) / 2;
            if (sky(x[i], mid) > 0) top = mid; else bottom = mid;
        }
        y[i] = (top + bottom) / 2;
        // Outside a fisheye's image circle the picture is black: no skyline there.
        const plane = toCameraPlane(projection, x[i] - W / 2, y[i] - H / 2);
        if (!planeToRay(projection, truth.focalPx, plane[0], plane[1], [0, 0, 0])) { y[i] = NaN; continue; }
        weight[i] = 1;
        valid++;
    }
    return {
        skyline: {width: W, height: H, x, y, weight, validColumns: valid, coverage: valid / columns, precision: 1, work: {scale: W / columns}},
        profile,
    };
}

const errors = (result, truth) => ({
    position: Math.hypot(result.east - truth.east, result.north - truth.north),
    az: Math.abs(((result.azDeg - truth.azDeg + 540) % 360) - 180),
    el: Math.abs(result.elDeg - truth.elDeg),
    focal: Math.abs(result.focalPx / truth.focalPx - 1),
});

describe("solveSkyline through a lens", () => {
    const store = createFixtureStore();
    const options = {gridAcross: 9, finalists: 2};

    // The allsky sitch's lens: a general fisheye, k 0.89, with its centre off the middle.
    const allsky = makeProjection({kind: "radial", lensType: "generalFisheye", curveK: 0.89, cx: 52, cy: -16, roll: 4 * DEG});

    test("the score knows the true pose through a fisheye, and a pinhole does not", async () => {
        const truth = {east: 200, north: -150, heightAboveGround: 30, azDeg: 300, elDeg: 18, rollDeg: -2, focalPx: 420};
        const {skyline, profile} = await skylineThrough(createFixturePlan(store), truth, allsky);
        // The image circle of this lens at 420 px is 472 px across each way: about 3/4 of the columns.
        expect(skyline.validColumns).toBeGreaterThan(250);
        expect(skyline.validColumns).toBeLessThan(330);
        const S = pickSamples(skyline, 120, allsky);
        const stats = {};
        expect(scorePose(S, profile, truth.azDeg, truth.elDeg, truth.rollDeg, truth.focalPx, 2, 2, stats)).toBeLessThan(0.01);
        expect(stats.rms).toBeLessThan(0.5);
        // The same skyline read as a pinhole at the same focal length is far off.
        const pinhole = pickSamples(skyline, 120);
        expect(scorePose(pinhole, profile, truth.azDeg, truth.elDeg, truth.rollDeg, truth.focalPx, 2, 2)).toBeGreaterThan(0.5);
        // And the horizon drawn through the pose lies on the skyline. Near the rim this lens
        // images directions up to 101 degrees off its axis, so the horizon BEHIND the side of the
        // camera folds back into the same columns at other rows; a skyline of one row per column
        // (as extractSkyline makes) holds only the first of them. So: within 70 degrees.
        const curve = projectHorizon(profile, truth, W, H, allsky);
        const offAxisDeg = (x, y) => {
            const plane = toCameraPlane(allsky, x - W / 2, y - H / 2), ray = [0, 0, 0];
            planeToRay(allsky, truth.focalPx, plane[0], plane[1], ray);
            return Math.acos(ray[2]) / DEG;
        };
        let checked = 0;
        for (let k = 0; k < curve.x.length; k += 11) {
            if (!(offAxisDeg(curve.x[k], curve.y[k]) < 70)) continue;
            // Between two columns that both have a skyline (none outside the image circle).
            const column = Math.floor(curve.x[k] / (W / skyline.x.length) - 0.5);
            if (!(column >= 0 && column + 1 < skyline.x.length)) continue;
            const a = skyline.y[column], b = skyline.y[column + 1];
            if (!(a === a && b === b)) continue;
            const t = (curve.x[k] - skyline.x[column]) / (skyline.x[column + 1] - skyline.x[column]);
            expect(Math.abs(curve.y[k] - (a + (b - a) * t))).toBeLessThan(1);
            checked++;
        }
        expect(checked).toBeGreaterThan(30);
    }, 60000);

    test("finds a camera 400 m away through a tilted fisheye, with its roll and focal length", async () => {
        const truth = {east: 330, north: -260, heightAboveGround: 30, azDeg: 300, elDeg: 18, rollDeg: -2, focalPx: 420};
        const {skyline} = await skylineThrough(createFixturePlan(store), truth, allsky);
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 600, heightAboveGround: 30,
            prior: {azDeg: 0, elDeg: 10, rollDeg: 0, vfovDeg: 45, focalPx: 360},
            projection: {kind: "radial", lensType: "generalFisheye", curveK: 0.89, cx: 52, cy: -16, roll: 4 * DEG},
            free: {roll: true}, fovRange: 1.5, options,
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.3);
        expect(e.el).toBeLessThan(0.3);
        expect(Math.abs(result.rollDeg - truth.rollDeg)).toBeLessThan(0.3);
        expect(e.focal).toBeLessThan(0.02);
        expect(e.position).toBeLessThan(60);
        expect(result.inliers).toBeGreaterThan(0.9);
        expect(result.rmsPx).toBeLessThan(1.5);
    }, 240000);

    test("finds the heading through a 200 degree panorama, with the lens known", async () => {
        const hfov = 200, focalPx = W / (hfov * DEG);
        const truth = {east: 0, north: 0, heightAboveGround: 30, azDeg: 140, elDeg: 0, rollDeg: 0, focalPx};
        const projection = {kind: "equirect", cx: 0, cy: 0};
        const {skyline} = await skylineThrough(createFixturePlan(store), truth, makeProjection(projection));
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 0, heightAboveGround: 30,
            prior: {azDeg: 0, elDeg: 0, rollDeg: 0, vfovDeg: 45, focalPx},
            projection, free: {position: false, fov: false, roll: false}, options,
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.2);
        expect(e.el).toBeLessThan(0.2);
        expect(result.focalPx).toBeCloseTo(focalPx, 6);
        expect(result.inliers).toBeGreaterThan(0.9);
        // The horizon is drawn across the whole picture.
        const xs = result.horizon.x.filter((v) => v === v);
        expect(Math.min(...xs)).toBeLessThan(0.05 * W);
        expect(Math.max(...xs)).toBeGreaterThan(0.95 * W);
    }, 240000);

    test("finds no field of view past the end of the lens's FOV setting", async () => {
        const hfov = 200, focalPx = W / (hfov * DEG);
        const truth = {east: 0, north: 0, heightAboveGround: 30, azDeg: 140, elDeg: 0, rollDeg: 0, focalPx};
        const projection = {kind: "equirect", cx: 0, cy: 0};
        const {skyline} = await skylineThrough(createFixturePlan(store), truth, makeProjection(projection));
        const solve = (focalLimits) => solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 0, heightAboveGround: 30,
            prior: {azDeg: 135, elDeg: 0, rollDeg: 0, vfovDeg: 45, focalPx: 1.2 * focalPx},
            projection, focalLimits, free: {position: false, fov: true, roll: false}, fovRange: 1.5, options,
        });
        const open = await solve(undefined);
        expect(open.ok).toBe(true);
        expect(Math.abs(open.focalPx / focalPx - 1)).toBeLessThan(0.02);
        // The truth is wider than the setting allows: the answer stops at the limit.
        const limited = await solve([1.1 * focalPx, Infinity]);
        expect(limited.ok).toBe(true);
        expect(limited.focalPx).toBeGreaterThanOrEqual(1.1 * focalPx * (1 - 1e-12));
        for (const other of limited.others) expect(other.focalPx).toBeGreaterThanOrEqual(1.1 * focalPx * (1 - 1e-12));
    }, 240000);
});
