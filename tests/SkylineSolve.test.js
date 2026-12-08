// The picture side of the skyline matcher and the search itself: finding the skyline in an
// image, the Nelder-Mead minimiser, the camera model, the score, and the whole solve.
//
// Every solve test builds a KNOWN camera on made-up terrain (tests/skylineFixtures.js), works out
// the skyline that camera would see, and asks the solver to find the camera again from somewhere
// else. A low score alone would prove only that a minimum was found, not that it is the truth.

import {extractSkyline} from "../src/skyline/SkylineExtract";
import {nelderMead} from "../src/skyline/NelderMead";
import {cameraOnGround, computeHorizon, horizonAt} from "../src/skyline/SkylineTerrain";
import {
    cameraBasis, createPlaceEvaluator, focalCandidates, focalFromVFOV, interiorSupport, obscuredShare, pickSamples, pixelToAzEl,
    projectHorizon, scorePose, SOLVE_DEFAULTS, solveSkyline, vfovFromFocal,
} from "../src/skyline/SkylineSolve";
import {basisFromAzElRoll} from "../src/CameraPointFit";
import {createFixturePlan, createFixtureStore} from "./skylineFixtures";

const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------
// A picture to find a skyline in.
// ---------------------------------------------------------------------------------------

/** The skyline row of the test picture at column x: two hills on a slope. */
const ridge = (x, W, H) => H * (0.55 - 0.12 * Math.exp(-(((x - 0.3 * W) / (0.12 * W)) ** 2))
    - 0.07 * Math.exp(-(((x - 0.72 * W) / (0.08 * W)) ** 2)) + 0.03 * (x / W));

/**
 * An RGBA picture: a sky that pales toward the horizon over textured ground, with the things
 * that spoil a naive skyline. `sky` and `ground` give the base colors, so the same scene can
 * be drawn as day or as a dark sky over lit ground.
 */
function drawScene(W, H, {sky = [70, 130, 215], ground = [95, 80, 60], wires = true, building = true, pole = true} = {}) {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const k = (y * W + x) * 4;
            const horizon = ridge(x, W, H);
            let c;
            if (y < horizon) {
                const pale = 60 * (y / H);                              // paler toward the horizon
                c = [sky[0] + pale, sky[1] + pale * 0.8, sky[2] + pale * 0.3];
            } else {
                const noise = 22 * Math.sin(x * 0.9 + y * 1.3) * Math.cos(x * 0.31 - y * 0.57);
                c = [ground[0] + noise, ground[1] + noise * 0.8, ground[2] + noise * 0.6];
            }
            // A block of flats on the right, from above the ridge down.
            if (building && x > 0.86 * W && y > 0.2 * H) c = [150 + 20 * Math.sin(y * 0.8), 120, 90];
            // A thin pole on the left, from the top of the picture to the ground.
            if (pole && Math.abs(x - 0.1 * W) < 1.5 && y > 0.1 * H) c = [30, 30, 30];
            // Three dark wires across the sky, one of them close above the ridge.
            if (wires) {
                for (const [y0, slope] of [[0.12, 0.05], [0.3, -0.04], [0.37, 0.02]]) {
                    if (Math.abs(y - (y0 * H + slope * x)) < 1.2 && y < horizon - 2) c = [25, 25, 30];
                }
            }
            data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 255;
        }
    }
    return data;
}

describe("extractSkyline", () => {
    const W = 800, H = 500;

    test("follows the ridge through wires, drops a pole, and follows a roof where one hides the ridge", () => {
        const sky = extractSkyline(drawScene(W, H), W, H);
        expect(sky.width).toBe(W);
        expect(sky.precision).toBe(1);
        let worst = 0, checked = 0;
        for (let i = 0; i < sky.x.length; i++) {
            const x = sky.x[i];
            if (x < 0.13 * W || x > 0.84 * W) continue;      // clear of the pole and the block
            expect(sky.y[i]).not.toBeNaN();
            worst = Math.max(worst, Math.abs(sky.y[i] - ridge(x, W, H)));
            checked++;
        }
        expect(checked).toBeGreaterThan(300);
        expect(worst).toBeLessThan(2.5);
        // At the pole the line does not climb the pole: a spike that narrow is not terrain.
        // The column is either left on the ridge or left out as not to be trusted.
        const atPole = sky.y[Math.round(0.1 * W / (W / sky.x.length))];
        if (atPole === atPole) expect(Math.abs(atPole - ridge(0.1 * W, W, H))).toBeLessThan(4);
        // Over the block the line is the roof, well above the ridge.
        const atBlock = sky.y[Math.round(0.93 * sky.x.length)];
        expect(atBlock).toBeLessThan(0.2 * H + 4);
        expect(atBlock).toBeGreaterThan(0.2 * H - 4);
        expect(sky.coverage).toBeGreaterThan(0.95);
    });

    test("assumes nothing about color: a dark sky over bright ground works the same", () => {
        const sky = extractSkyline(drawScene(W, H, {sky: [8, 8, 20], ground: [190, 170, 120], wires: false, building: false, pole: false}), W, H);
        let worst = 0;
        for (let i = 0; i < sky.x.length; i++) worst = Math.max(worst, Math.abs(sky.y[i] - ridge(sky.x[i], W, H)));
        expect(worst).toBeLessThan(2.5);
    });

    test("finds no skyline in a picture that is all one thing", () => {
        const flat = new Uint8ClampedArray(W * H * 4);
        for (let i = 0; i < W * H; i++) { flat[i * 4] = 80; flat[i * 4 + 1] = 120; flat[i * 4 + 2] = 200; flat[i * 4 + 3] = 255; }
        expect(extractSkyline(flat, W, H).validColumns).toBeLessThan(12);
    });

    test("leaves out the columns where the boundary is under the mask", () => {
        const exclude = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 300; x < 400; x++) exclude[y * W + x] = 1;
        const sky = extractSkyline(drawScene(W, H), W, H, {exclude});
        for (let i = 0; i < sky.x.length; i++) {
            if (sky.x[i] > 305 && sky.x[i] < 395) expect(sky.y[i]).toBeNaN();
        }
        expect(sky.validColumns).toBeGreaterThan(350);
    });
});

describe("nelderMead", () => {
    test("finds the bottom of a curved valley", () => {
        const rosenbrock = (p) => (1 - p[0]) ** 2 + 100 * (p[1] - p[0] * p[0]) ** 2;
        const r = nelderMead(rosenbrock, [-1.2, 1], [0.5, 0.5], {maxEvaluations: 2000, tolerance: 1e-7});
        expect(r.x[0]).toBeCloseTo(1, 3);
        expect(r.x[1]).toBeCloseTo(1, 3);
        expect(r.value).toBeLessThan(1e-8);
    });

    test("leaves an unknown with no step alone, and treats NaN as the worst value", () => {
        const f = (p) => (p[0] < 0 ? NaN : (p[0] - 3) ** 2 + (p[1] - 5) ** 2 + (p[2] + 1) ** 2);
        const r = nelderMead(f, [1, 7, 4], [1, 0, 1], {maxEvaluations: 600, tolerance: 1e-6});
        expect(r.x[1]).toBe(7);
        expect(r.x[0]).toBeCloseTo(3, 3);
        expect(r.x[2]).toBeCloseTo(-1, 3);
        expect(nelderMead(() => 4, [1], [0]).value).toBe(4);
    });
});

describe("the camera model", () => {
    test("is the camera that CameraPointFit and the app's controller build", () => {
        const up = [0, 0, 1], north = [0, 1, 0];
        for (const [az, el, roll] of [[0, 0, 0], [40, 5, 0], [250, -12, 3], [-170, 30, -8], [91, 0.5, 20]]) {
            const mine = cameraBasis(az, el, roll), theirs = basisFromAzElRoll(up, north, az, el, roll);
            for (const axis of ["right", "down", "fwd"]) {
                for (let k = 0; k < 3; k++) expect(mine[axis][k]).toBeCloseTo(theirs[axis][k], 12);
            }
        }
    });

    test("the middle of the picture looks along the heading and tilt, and focal length inverts", () => {
        const pose = {azDeg: 123, elDeg: 7, rollDeg: 4, vfovDeg: 30};
        const centre = pixelToAzEl(pose, 1280, 720, 640, 360);
        expect(centre[0]).toBeCloseTo(123, 9);
        expect(centre[1] / DEG).toBeCloseTo(7, 9);
        expect(vfovFromFocal(focalFromVFOV(30, 720), 720)).toBeCloseTo(30, 10);
        // The top edge is half the field of view above the centre (no roll).
        const top = pixelToAzEl({...pose, rollDeg: 0}, 1280, 720, 640, 0);
        expect(top[1] / DEG).toBeCloseTo(22, 9);
    });

    test("focal candidates span the range in even ratios", () => {
        const one = focalCandidates(30, 30, 1280, 720, 20);
        expect(one.length).toBe(1);
        const many = focalCandidates(10, 90, 1280, 720, 20);
        expect(vfovFromFocal(many[0], 720)).toBeCloseTo(90, 6);
        expect(vfovFromFocal(many[many.length - 1], 720)).toBeCloseTo(10, 6);
        for (let k = 2; k < many.length; k++) expect(many[k] / many[k - 1]).toBeCloseTo(many[1] / many[0], 9);
        expect(many[1] / many[0]).toBeLessThan(1 + 20 / 640 + 1e-9);
    });
});

// ---------------------------------------------------------------------------------------
// Solving for a known camera.
// ---------------------------------------------------------------------------------------

const W = 1280, H = 720;

/** The skyline that a camera at a known pose sees on the plan's terrain, as extractSkyline gives one. */
async function skylineOf(plan, truth, {columns = 400} = {}) {
    const terrain = await plan.prepare({
        cameras: [{east: truth.east, north: truth.north}], heightAboveGround: truth.heightAboveGround,
        anglePerPixel: (truth.vfovDeg / H) * DEG, heightAccuracy: 1,
    });
    const cam = cameraOnGround(terrain, truth.east, truth.north, truth.heightAboveGround);
    // Only the bearings the camera can see, finely.
    const profile = computeHorizon(terrain, cam, {azStartDeg: truth.azDeg - 45, azStepDeg: 0.02, count: 4501, minDist: 100});
    const f = focalFromVFOV(truth.vfovDeg, H);
    const x = new Float32Array(columns), y = new Float32Array(columns), weight = new Float32Array(columns).fill(1);
    const azel = [0, 0];
    for (let i = 0; i < columns; i++) {
        x[i] = (i + 0.5) * W / columns;
        let row = H / 2;
        for (let pass = 0; pass < 12; pass++) {
            pixelToAzEl(truth, W, H, x[i], row, azel);
            row += (azel[1] - horizonAt(profile, azel[0])) * f;
        }
        y[i] = row;
    }
    return {
        skyline: {width: W, height: H, x, y, weight, validColumns: columns, coverage: 1, precision: 1, work: {scale: W / columns}},
        profile,
    };
}

const errors = (result, truth) => ({
    position: Math.hypot(result.east - truth.east, result.north - truth.north),
    az: Math.abs(((result.azDeg - truth.azDeg + 540) % 360) - 180),
    vfov: Math.abs(result.vfovDeg - truth.vfovDeg),
});

describe("the score", () => {
    let plan, truth, skyline, profile, samples;
    beforeAll(async () => {
        plan = createFixturePlan(createFixtureStore());
        truth = {east: 200, north: -150, heightAboveGround: 30, azDeg: 300, elDeg: 3, rollDeg: 0, vfovDeg: 40};
        ({skyline, profile} = await skylineOf(plan, truth));
        samples = pickSamples(skyline, 120);
    });

    test("is nothing at the true pose and grows away from it", () => {
        const f = focalFromVFOV(truth.vfovDeg, H);
        const stats = {};
        const at = scorePose(samples, profile, truth.azDeg, truth.elDeg, 0, f, 2, 2, stats);
        expect(at).toBeLessThan(0.01);
        expect(stats.inliers).toBeGreaterThan(0.99);
        expect(stats.rms).toBeLessThan(0.3);
        expect(scorePose(samples, profile, truth.azDeg + 2, truth.elDeg, 0, f, 2, 2)).toBeGreaterThan(0.3);
        expect(scorePose(samples, profile, truth.azDeg, truth.elDeg, 0, f * 1.1, 2, 2)).toBeGreaterThan(0.2);
        expect(scorePose(samples, profile, truth.azDeg, truth.elDeg, 3, f, 2, 2)).toBeGreaterThan(0.2);
    });

    test("a tolerance from the range forgives a near miss, within its limits", () => {
        const f = focalFromVFOV(truth.vfovDeg, H);
        // Tilt up by 4 pixels: every point of the terrain horizon misses by about 4 px, more
        // than twice the plain tolerance of 1.5 px.
        const el = truth.elDeg + Math.atan(4 / f) / DEG;
        const plain = {}, wide = {}, capped = {}, small = {};
        const without = scorePose(samples, profile, truth.azDeg, el, 0, f, 1.5, 2, plain);
        // 1,000 m of height error makes the tolerance of every point 6 px, the cap.
        const loose = scorePose(samples, profile, truth.azDeg, el, 0, f, 1.5, 2, wide, {metres: 1000, maxPx: 6});
        expect(loose).toBeLessThan(0.3 * without);
        expect(wide.inliers).toBeGreaterThan(0.99);
        expect(plain.inliers).toBeLessThan(0.5);
        // The cap holds: a cap of the plain tolerance gives the plain score.
        expect(scorePose(samples, profile, truth.azDeg, el, 0, f, 1.5, 2, capped, {metres: 1000, maxPx: 1.5})).toBeCloseTo(without, 10);
        // And so does the floor: a millimetre of height error makes no point stricter.
        expect(scorePose(samples, profile, truth.azDeg, el, 0, f, 1.5, 2, small, {metres: 0.001, maxPx: 6})).toBeCloseTo(without, 10);
        // A profile without ranges is scored as before.
        expect(scorePose(samples, {...profile, dist: undefined}, truth.azDeg, el, 0, f, 1.5, 2, null, {metres: 1000, maxPx: 6})).toBeCloseTo(without, 10);
    });

    test("the cost that ranks answers gives a looser tolerance no credit of its own", () => {
        const f = focalFromVFOV(truth.vfovDeg, H);
        // A pose 4 px off, judged with the 6 px tolerance of a near ridge, against the true pose
        // judged with the plain 1.5 px. The plain cost lets the loose answer win easily.
        const el = truth.elDeg + Math.atan(4 / f) / DEG;
        const near = {metres: 1000, maxPx: 6}, plain = {metres: 0.001, maxPx: 6};
        const looseFit = scorePose(samples, profile, truth.azDeg, el, 0, f, 1.5, 2, null, near);
        const trueFit = scorePose(samples, profile, truth.azDeg, truth.elDeg, 0, f, 1.5, 2, null, plain);
        expect(looseFit).toBeLessThan(0.3);
        // With credit, a hit at a 6 px tolerance counts for 1.5 / 6 of a hit: the loose answer
        // can never cost less than 0.75, and the true pose wins.
        const looseRank = scorePose(samples, profile, truth.azDeg, el, 0, f, 1.5, 2, null, {...near, credit: true});
        const trueRank = scorePose(samples, profile, truth.azDeg, truth.elDeg, 0, f, 1.5, 2, null, {...plain, credit: true});
        expect(looseRank).toBeGreaterThan(0.75);
        expect(trueRank).toBeLessThan(0.2);
        // Where every point has the plain tolerance, credit changes nothing.
        expect(trueRank).toBeCloseTo(trueFit, 10);
    });

    test("charges terrain above the picture's sky more than terrain below it", () => {
        const f = focalFromVFOV(truth.vfovDeg, H);
        // Tilt the camera DOWN: every picture point then looks lower than it did, so the terrain
        // stands above the picture's skyline, which no object in front could explain.
        const terrainAbove = scorePose(samples, profile, truth.azDeg, truth.elDeg - 1, 0, f, 2, 2);
        const terrainBelow = scorePose(samples, profile, truth.azDeg, truth.elDeg + 1, 0, f, 2, 2);
        expect(terrainBelow).toBeCloseTo(1, 2);
        expect(terrainAbove).toBeCloseTo(2, 2);
    });

    test("the horizon projected through the true pose lies on the skyline", () => {
        const curve = projectHorizon(profile, truth, W, H);
        let checked = 0;
        for (let k = 0; k < curve.x.length; k += 7) {
            const x = curve.x[k];
            if (!(x > 5 && x < W - 5)) continue;
            const i = Math.min(skyline.x.length - 2, Math.floor(x / (W / skyline.x.length) - 0.5));
            if (i < 0) continue;
            const t = (x - skyline.x[i]) / (skyline.x[i + 1] - skyline.x[i]);
            expect(Math.abs(curve.y[k] - (skyline.y[i] + (skyline.y[i + 1] - skyline.y[i]) * t))).toBeLessThan(0.6);
            checked++;
        }
        expect(checked).toBeGreaterThan(40);
    });

    test("ridges in front of the horizon support the pose that puts them on the picture's edges", () => {
        // Twelve crests two degrees under the horizon, straight ahead of a level camera.
        const crests = {n: 12, ray: Int32Array.from({length: 12}, (_, k) => k), tan: new Float32Array(12).fill(Math.tan(-2 * DEG)), dist: new Float32Array(12).fill(2000)};
        const P = {azStartDeg: -5.5, azStepDeg: 1, count: 12, crests};
        const f = focalFromVFOV(30, 400);
        // A working picture of 200 x 100 for a 800 x 400 one, with its skyline at row 40 and
        // one edge where those crests fall: 2 degrees below the middle.
        const w = 200, h = 100, edge = new Float32Array(w * (h + 1));
        const row = Math.round((200 + Math.tan(2 * DEG) * f) / 4);
        for (let i = 0; i < w; i++) edge[row * w + i] = 1;
        const picture = {width: 800, height: 400, work: {width: w, height: h, edge, boundary: new Float32Array(w).fill(40)}};
        const on = interiorSupport(picture, P, 0, 0, 0, f, 0.05, 2);
        expect(on).toBeGreaterThan(0.9);
        // Tilt the camera by a degree and the crests miss the edge.
        expect(interiorSupport(picture, P, 0, 1, 0, f, 0.05, 2)).toBeLessThan(0);
        // No edge map, or too few crests in view: nothing to judge by.
        expect(interiorSupport({...picture, work: {...picture.work, edge: null}}, P, 0, 0, 0, f, 0.05, 2)).toBe(0);
        expect(interiorSupport(picture, P, 180, 0, 0, f, 0.05, 2)).toBe(0);
    });

    test("the ground near the camera hides the view just below the skyline where it rises into it", () => {
        // A level camera, and a skyline at row 100 of a 800 x 400 picture. The band below it is
        // 0.15 of the height: rows 100 to 160.
        const width = 800, height = 400, f = focalFromVFOV(30, height), columns = 200;
        const x = Float32Array.from({length: columns}, (_, i) => (i + 0.5) * width / columns);
        const S = pickSamples({width, height, x, y: new Float32Array(columns).fill(100), weight: new Float32Array(columns).fill(1)}, 100);
        // Near ground at one elevation on every bearing in view.
        const ground = (elDeg) => ({azStartDeg: -60, azStepDeg: 0.1, count: 1201, el: new Float32Array(1201).fill(elDeg * DEG)});
        const share = (elDeg, tiltDeg = 0) => obscuredShare(S, ground(elDeg), 0, tiltDeg, 0, f, height, 0.15);
        // None near the camera (a ray that finds none is -90 degrees), or none that reaches the band:
        // level ground ends on the middle row, 40 rows under the band. It is in the picture, and
        // costs nothing: a picture may show the ground in front of the camera.
        expect(share(-90)).toBe(0);
        expect(share(0)).toBe(0);
        // Ground whose top is at row 130 in the middle of the picture: half of the band there,
        // and more to the sides, where the same elevation falls higher in a flat picture.
        const half = Math.atan(70 / f) / DEG;
        expect(share(half)).toBeGreaterThan(0.5);
        expect(share(half)).toBeLessThan(0.7);
        // Above the skyline, it hides all of it.
        expect(share(15)).toBe(1);
        // The same ground through a camera tilted up falls lower in the picture, and through one
        // tilted down higher. (The skyline samples are the picture's own: they stay where they are.)
        expect(share(half, 5)).toBe(0);
        expect(share(half, -5)).toBe(1);
        // The band ends at the bottom of the picture: a skyline at row 390 has a band of 10 rows,
        // and ground to row 395 hides half of it (in the middle columns, which alone count here).
        const middle = Float32Array.from({length: columns}, (_, i) => (i >= 95 && i < 105 ? 1 : 0));
        const low = pickSamples({width, height, x, y: new Float32Array(columns).fill(390), weight: middle}, 100);
        const lowShare = obscuredShare(low, ground(Math.atan(-195 / f) / DEG), 0, 0, 0, f, height, 0.15);
        expect(lowShare).toBeGreaterThan(0.45);
        expect(lowShare).toBeLessThan(0.55);
        // `out.above`: the share of the skyline that the near ground rises above, by more than
        // abovePx. A near ridge that IS the skyline is at it, not above it. (Middle columns only:
        // to the sides of a flat picture the same elevation falls higher.)
        const mid = pickSamples({width, height, x, y: new Float32Array(columns).fill(100), weight: middle}, 100);
        const aboveBy = (rows) => {
            const out = {abovePx: 1.5};
            obscuredShare(mid, ground(Math.atan((100 + rows) / f) / DEG), 0, 0, 0, f, height, 0.15, null, out);
            return out.above;
        };
        expect(aboveBy(0)).toBe(0);
        expect(aboveBy(1)).toBe(0);
        expect(aboveBy(3)).toBe(1);
        expect(aboveBy(-20)).toBe(0);
    });

    test("a camera behind the top of a hill sees the top hide most of the view that one on the top has", async () => {
        // The top of a small hill, looking at a far hill 5 km off across lower ground.
        const top = {east: -2090, north: -3040, heightAboveGround: 3, azDeg: 150, elDeg: 5, rollDeg: 0, vfovDeg: 30};
        const local = createFixturePlan(createFixtureStore());
        const {skyline} = await skylineOf(local, top);
        const S = pickSamples(skyline, 120), f = focalFromVFOV(top.vfovDeg, H);
        const share = (east, north) => {
            const cam = cameraOnGround(local.terrain, east, north, top.heightAboveGround);
            const near = computeHorizon(local.terrain, cam, {azStartDeg: 100, azStepDeg: 0.05, count: 2001, minDist: 10, maxDist: 300});
            const out = {abovePx: 1.5};
            const hidden = obscuredShare(S, near, top.azDeg, top.elDeg, top.rollDeg, f, H, 0.15, null, out);
            return {hidden, above: out.above};
        };
        const onTop = share(top.east, top.north);
        // 150 m back along the line of sight the ground is 16 m lower: the top stands in front,
        // and over much of the skyline it rises above it.
        const back = share(top.east - 150 * Math.sin(top.azDeg * DEG), top.north - 150 * Math.cos(top.azDeg * DEG));
        expect(onTop.hidden).toBeLessThan(0.05);
        expect(onTop.above).toBe(0);
        expect(back.hidden).toBeGreaterThan(0.5);
        expect(back.above).toBeGreaterThan(0.4);
    }, 60000);

    test("samples know which of them are neighbours on one unbroken stretch", () => {
        const broken = {...skyline, y: Float32Array.from(skyline.y), weight: Float32Array.from(skyline.weight)};
        for (let i = 150; i < 170; i++) { broken.y[i] = NaN; broken.weight[i] = 0; }     // a gap
        for (let i = 300; i < 400; i++) broken.y[i] -= 90;                               // a roof, 90 px up
        const s = pickSamples(broken, 80);
        expect(s.runs.length).toBe(3);
        expect(s.relief).toBeGreaterThan(2);
        const flat = {...skyline, y: new Float32Array(skyline.y.length).fill(300)};
        expect(pickSamples(flat, 80).relief).toBe(0);
    });
});

describe("solveSkyline", () => {
    // One store for all of these: the tiles are the slow part.
    const store = createFixtureStore();
    const prior = {azDeg: 0, elDeg: 0, rollDeg: 0, vfovDeg: 45};
    // A coarser first grid than the tool uses: these check that the search finds the truth,
    // and the truth here is a clear one. The grids after it are as the tool has them.
    const options = {gridAcross: 9, finalists: 2};
    /**
     * A place of a gridRunner job judged as SkylineWorker.js judges it: a cell of a coarse grid
     * (`cells`), a place with its cell's open view (`cell`), or a plain place.
     */
    const workerPlace = (judge, {coords, tauPx, quick, cell = null, cells = null}, i, ring = null) => {
        const east = coords[2 * i], north = coords[2 * i + 1];
        const place = cells ? judge.scanCell(east, north, cells.size, tauPx, cells)
            : cell ? judge.scanBoth(east, north, tauPx, quick, ring, cell.high[2 * i], cell.high[2 * i + 1], cell.near)
                : judge.scan(east, north, tauPx, quick, ring);
        return place ? {east: place.east, north: place.north, cost: place.cost, poses: place.poses.slice(0, 3)} : null;
    };

    test("finds a camera 500 m away, with the heading unknown and the field of view known to a factor of two", async () => {
        const truth = {east: 330, north: -260, heightAboveGround: 30, azDeg: 300, elDeg: 3, rollDeg: 0, vfovDeg: 32};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 600, heightAboveGround: 30, prior, fovRange: 2, options,
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.15);
        expect(e.vfov).toBeLessThan(0.4);
        expect(e.position).toBeLessThan(60);
        expect(result.inliers).toBeGreaterThan(0.9);
        expect(result.rmsPx).toBeLessThan(1.5);
        expect(result.horizon.x.length).toBeGreaterThan(100);
        expect(result.grid.cost.length).toBeGreaterThan(40);
        expect(result.grid.east.length).toBe(result.grid.cost.length);
        // A small search is not "wide", and is judged here, one place at a time. Its grid
        // (150 m) is not coarse.
        expect(result.stats.wide).toBe(false);
        expect(result.stats.workers).toBe(0);
        expect(result.stats.recheck).toBe(null);
    }, 120000);

    test("finds a camera that was not level when the roll is free, and tells what it searched", async () => {
        const truth = {east: 330, north: -260, heightAboveGround: 30, azDeg: 300, elDeg: 3, rollDeg: 1.5, vfovDeg: 32};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        const told = [];
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 600, heightAboveGround: 30, prior, fovRange: 2, options,
            free: {roll: true},
            onGrid: (event) => told.push(event),
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.15);
        expect(e.vfov).toBeLessThan(0.4);
        expect(e.position).toBeLessThan(60);
        expect(Math.abs(result.rollDeg - truth.rollDeg)).toBeLessThan(0.15);
        expect(result.inliers).toBeGreaterThan(0.9);
        expect(result.rmsPx).toBeLessThan(1.5);

        // The picture of the search: the first grid, its costs as they come, each finer grid
        // at half the spacing of the one before, and the answer.
        const first = told[0];
        expect(first.stage).toBe("first");
        expect(first.radius).toBe(600);
        expect(first.coords.length).toBe(2 * first.cost.length);
        expect(first.cells.length).toBe(first.coords.length);
        expect(Array.from(first.cost).some((c) => c === c)).toBe(true);     // filled in by the end
        expect(told.some((t) => t.stage === "progress")).toBe(true);
        const levels = told.filter((t) => t.stage === "refine");
        expect(levels.length).toBeGreaterThan(1);
        expect(levels[0].spacing).toBeCloseTo(first.spacing / 2, 6);
        expect(levels[1].spacing).toBeCloseTo(first.spacing / 4, 6);
        expect(levels[0].parents.length).toBeGreaterThan(0);
        const done = told[told.length - 1];
        expect(done.stage).toBe("done");
        expect([done.east, done.north]).toEqual([result.east, result.north]);

        // With the roll held at zero, the same skyline is not explained as well: the lean of
        // the picture cannot be matched by any level camera.
        const level = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 600, heightAboveGround: 30, prior, fovRange: 2, options,
        });
        expect(!level.ok || level.cost > 2 * result.cost).toBe(true);
    }, 240000);

    test("still finds it with a third of the skyline hidden behind buildings", async () => {
        const truth = {east: -250, north: 180, heightAboveGround: 30, azDeg: 75, elDeg: 4, rollDeg: 0, vfovDeg: 38};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        // Flats on the left and a tower on the right: the skyline there is well above the hills.
        for (let i = 0; i < skyline.x.length; i++) {
            if (i < 80) skyline.y[i] -= 120 + 30 * Math.sin(i * 0.02);
            if (i > 340 && i < 395) skyline.y[i] = 80;
        }
        // The heading is known to within 60 degrees here, which is also a path worth a test.
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 450, heightAboveGround: 30,
            prior: {...prior, azDeg: 110}, headingHalfDeg: 60, fovRange: 2, options,
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.2);
        expect(e.vfov).toBeLessThan(0.6);
        expect(e.position).toBeLessThan(90);
        // Two thirds of the line is terrain, and that is what the answer explains.
        expect(result.inliers).toBeGreaterThan(0.55);
        expect(result.inliers).toBeLessThan(0.8);
    }, 120000);

    test("a wide search without the cell stages: two passes over the grid, a pool for the places, progress and the best so far", async () => {
        const truth = {east: 420, north: 310, heightAboveGround: 30, azDeg: 250, elDeg: 3, rollDeg: 0, vfovDeg: 34};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        // The settings of a wide search, at a size a test can afford: every path a 50 km
        // search with wideCells false takes, over 900 m.
        const wideOptions = {wideRadius: 300, widePad: 12000, maxGridSpacing: 110, poolThreshold: 40, finalists: 2, wideCells: false};
        const fractions = [], bests = [];
        let batches = 0, setupCopied = false, cellJobs = 0;
        // A stand-in for the pool of workers. It judges the places with a judge of its own,
        // built from a COPY of the setup, as a worker does: the setup must survive the copy.
        const gridRunner = async (job) => {
            const {coords, setup, terrain, onBatch} = job;
            const copy = structuredClone(setup);
            setupCopied = ArrayBuffer.isView(copy.samples.xc) && copy.samples.runs.length === setup.samples.runs.length
                && copy.focals.length === setup.focals.length;
            if (job.cells) cellJobs++;
            const judge = createPlaceEvaluator({...copy, terrain});
            for (let offset = 0; offset < coords.length / 2; offset += 16) {
                const results = [];
                for (let k = offset; k < Math.min(coords.length / 2, offset + 16); k++) results.push(workerPlace(judge, job, k));
                batches++;
                await onBatch(offset, results);
            }
            return {workers: 3};
        };
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 900, heightAboveGround: 30, prior, fovRange: 2,
            options: wideOptions, gridRunner,
            progress: async (text, fraction) => { fractions.push(fraction); },
            onBest: (best) => bests.push(best),
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.2);
        expect(e.vfov).toBeLessThan(0.5);
        expect(e.position).toBeLessThan(80);
        // It went the wide way, through the pool, and the second pass left most places out.
        expect(result.stats.wide).toBe(true);
        expect(result.stats.workers).toBe(3);
        expect(setupCopied).toBe(true);
        expect(batches).toBeGreaterThan(3);
        expect(result.stats.firstGrid).toBeGreaterThan(150);
        expect(result.stats.firstGridJudged).toBeLessThan(result.stats.firstGrid * 0.7);
        // No cell stages: the leaders were loaded finer instead.
        expect(cellJobs).toBe(0);
        expect(result.stats.recheck).toBe(null);
        // Progress only goes forward and ends at the end.
        for (let i = 1; i < fractions.length; i++) expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1] - 1e-9);
        expect(Math.max(...fractions)).toBeLessThanOrEqual(1);
        expect(Math.max(...fractions)).toBeGreaterThan(0.9);
        // The best so far was shown on the way, as a curve in picture pixels, and the last
        // one shown is the answer's heading.
        expect(bests.length).toBeGreaterThan(1);
        expect(bests[0].horizon.x.length).toBeGreaterThan(100);
        expect(Math.abs(((bests[bests.length - 1].azDeg - truth.azDeg + 540) % 360) - 180)).toBeLessThan(1);
    }, 180000);

    test("a wide search: each place also in its cell's open view, then the best cells again, then on finer ground", async () => {
        const truth = {east: 420, north: 310, heightAboveGround: 30, azDeg: 250, elDeg: 3, rollDeg: 0, vfovDeg: 34};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        // The wide settings above, with the cell stages (wideCells, the default), and few cells
        // in stages 1b and 1c, as a test can afford. A coarse grid (gridSpacing over
        // coarseSpacing) takes the same path: only stats.recheck.coarse differs.
        const coarseOptions = {
            wideRadius: 300, widePad: 12000, maxGridSpacing: 110, poolThreshold: 40, finalists: 2,
            recheckCells: 30, detailCells: 6,
        };
        const jobs = {scan: 0, withHigh: 0, cells: 0};
        let cellSize = 0;
        // A stand-in for the pool, judging as the worker does (SkylineWorker.js).
        const gridRunner = async (job) => {
            const {coords, setup, terrain, onBatch, cell = null, cells = null} = job;
            const judge = createPlaceEvaluator({...structuredClone(setup), terrain});
            const n = coords.length / 2;
            if (cells) { jobs.cells++; cellSize = cells.size; } else jobs.scan++;
            if (cell) for (let k = 0; k < n; k++) if (cell.high[2 * k] === cell.high[2 * k]) jobs.withHigh++;
            for (let offset = 0; offset < n; offset += 16) {
                const results = [];
                for (let k = offset; k < Math.min(n, offset + 16); k++) results.push(workerPlace(judge, job, k));
                await onBatch(offset, results);
            }
            return {workers: 3};
        };
        const fractions = [];
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 900, heightAboveGround: 30, prior, fovRange: 2,
            options: coarseOptions, gridRunner,
            progress: async (text, fraction) => { if (fraction !== undefined) fractions.push(fraction); },
        });
        expect(result.ok).toBe(true);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.2);
        expect(e.position).toBeLessThan(80);
        // No two passes: every place was judged, and the hilly cells also from their high ground.
        expect(result.stats.firstGridJudged).toBe(result.stats.firstGrid);
        expect(jobs.scan).toBe(1);
        expect(jobs.withHigh).toBeGreaterThan(0);
        // Stage 1b went to the pool, with the cells of the first grid; 1c took the best few.
        expect(jobs.cells).toBe(1);
        expect(cellSize).toBeCloseTo(result.stats.gridSpacing, 6);
        expect(result.stats.recheck.coarse).toBe(false);
        expect(result.stats.recheck.cellsChecked).toBe(30);
        expect(result.stats.recheck.cellsOnDetail).toBe(6);
        // The open view leaves out the cell's own ground, and never less than any view does.
        expect(result.stats.recheck.cellNear).toBeCloseTo(Math.max(SOLVE_DEFAULTS.minDist, result.stats.gridSpacing / 2), 6);
        for (let i = 1; i < fractions.length; i++) expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1] - 1e-9);
    }, 240000);

    test("a wide search with two passes and no strong lead judges every place", async () => {
        const truth = {east: 420, north: 310, heightAboveGround: 30, azDeg: 250, elDeg: 3, rollDeg: 0, vfovDeg: 34};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        // A lead limit that no place can meet stands in for a skyline with little relief:
        // the first pass (one place in four) finds nothing good, so none can be left out.
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 900, heightAboveGround: 30, prior, fovRange: 2,
            options: {wideRadius: 300, widePad: 12000, maxGridSpacing: 110, poolThreshold: 40, finalists: 1, secondPassLead: -1, wideCells: false},
        });
        expect(result.ok).toBe(true);
        expect(result.stats.wide).toBe(true);
        expect(result.stats.firstGridJudged).toBe(result.stats.firstGrid);
        expect(errors(result, truth).position).toBeLessThan(80);
    }, 180000);

    test("horizons from a card give the same search, also when it hands places back and when it fails", async () => {
        const truth = {east: 420, north: 310, heightAboveGround: 30, azDeg: 250, elDeg: 3, rollDeg: 0, vfovDeg: 34};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        // The two-pass path (wideCells false): the card's second call is the second pass.
        const wideOptions = {wideRadius: 300, widePad: 12000, maxGridSpacing: 110, poolThreshold: 40, finalists: 1, secondPassLead: -1, wideCells: false};
        const search = (extra) => solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 900, heightAboveGround: 30, prior, fovRange: 2, options: wideOptions, ...extra,
        });
        const plain = await search({});

        // A stand-in card: computeHorizon for each camera it is given. It hands back every
        // seventh place (as the card does a place whose rays cross too many patches), and it
        // fails on its second call (the second pass), after which the places are judged without it.
        let calls = 0, given = 0, without = 0;
        const card = async (terrain) => ({
            bytes: 0, destroy() {},
            async rings(cams, n, o, cameras) {
                if (++calls === 2) throw new Error("device lost");
                const el = new Float32Array(n * o.count), overflow = new Uint32Array(n);
                for (let k = 0; k < n; k++) {
                    if (k % 7 === 3) { overflow[k] = 1; continue; }
                    if (cameras[k]) el.set(computeHorizon(terrain, cameras[k], o).el, k * o.count);
                }
                return {el, overflow, ms: 2000};
            },
        });
        // The pool, as a worker judges: with the horizons of the batch when there are some.
        const gridRunner = async (job) => {
            const {coords, setup, terrain, onBatch, rings = null, ringCount = 0} = job;
            const judge = createPlaceEvaluator({...structuredClone(setup), terrain});
            for (let offset = 0; offset < coords.length / 2; offset += 16) {
                const size = Math.min(16, coords.length / 2 - offset);
                const horizons = rings ? await rings(offset, size) : null;
                // The cells judged again (job.cells) never have horizons from the card.
                if (!job.cells) { if (horizons) given += size; else without += size; }
                const results = [];
                for (let k = 0; k < size; k++) {
                    results.push(workerPlace(judge, job, offset + k, horizons ? horizons.subarray(k * ringCount, (k + 1) * ringCount) : null));
                }
                await onBatch(offset, results);
            }
            return {workers: 2};
        };
        const viaCard = await search({gpuHorizon: card, gridRunner});

        expect(viaCard.ok).toBe(true);
        expect(given).toBeGreaterThan(40);
        expect(without).toBeGreaterThan(0);
        expect(viaCard.stats.gpu).toMatchObject({used: true, failed: "device lost"});
        expect(viaCard.stats.gpu.overflow).toBeGreaterThan(3);
        // Every place of the first grid scored exactly as without the card, and so did the answer.
        expect(Array.from(viaCard.grid.cost)).toEqual(Array.from(plain.grid.cost));
        expect([viaCard.east, viaCard.north, viaCard.azDeg, viaCard.cost]).toEqual([plain.east, plain.north, plain.azDeg, plain.cost]);
        expect(plain.stats.gpu).toBeNull();
    }, 240000);

    test("a pool that cannot run leaves the search to judge the places itself", async () => {
        const truth = {east: -200, north: 250, heightAboveGround: 30, azDeg: 120, elDeg: 3, rollDeg: 0, vfovDeg: 36};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        let asked = 0;
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 500, heightAboveGround: 30,
            prior: {...prior, azDeg: 100}, headingHalfDeg: 60, fovRange: 2,
            options: {maxGridSpacing: 90, poolThreshold: 40, finalists: 1},
            gridRunner: async () => { asked++; if (asked === 1) return false; throw new Error("no workers"); },
        });
        expect(asked).toBeGreaterThan(0);
        expect(result.ok).toBe(true);
        expect(result.stats.workers).toBe(0);
        expect(errors(result, truth).position).toBeLessThan(80);
    }, 180000);

    test("with the position locked, finds the pose only, and does not move", async () => {
        const truth = {east: 0, north: 0, heightAboveGround: 30, azDeg: 200, elDeg: 2, rollDeg: 0, vfovDeg: 50};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        const result = await solveSkyline({
            skyline, plan: createFixturePlan(store), radius: 2000, heightAboveGround: 30, prior,
            free: {position: false, fov: true, roll: false}, fovRange: 2, options,
        });
        expect(result.ok).toBe(true);
        expect(result.moved).toBe(0);
        const e = errors(result, truth);
        expect(e.az).toBeLessThan(0.1);
        expect(e.vfov).toBeLessThan(0.3);
        expect(result.stats.places).toBeLessThan(12);
    }, 120000);

    test("says so when there is nothing to match, and stops when asked", async () => {
        const truth = {east: 0, north: 0, heightAboveGround: 30, azDeg: 200, elDeg: 2, rollDeg: 0, vfovDeg: 50};
        const {skyline} = await skylineOf(createFixturePlan(store), truth);
        const level = {...skyline, y: new Float32Array(skyline.y.length).fill(H / 2)};
        const flat = await solveSkyline({skyline: level, plan: createFixturePlan(store), radius: 300, heightAboveGround: 30, prior});
        expect(flat.ok).toBe(false);
        expect(flat.reason).toMatch(/too little shape/);

        const none = await solveSkyline({skyline: {...skyline, validColumns: 3}, plan: createFixturePlan(store), radius: 300, heightAboveGround: 30, prior});
        expect(none.reason).toMatch(/No skyline/);

        const abort = new AbortController();
        abort.abort();
        const stopped = await solveSkyline({skyline, plan: createFixturePlan(store), radius: 300, heightAboveGround: 30, prior, signal: abort.signal});
        expect(stopped).toEqual({ok: false, reason: "Stopped"});
    }, 120000);
});
