import {
    aircraftCostErrDeg, cumulativeWind, EARTH_RADIUS_M, excludedFrames, fitAircraft, fitFixedDirection,
    fitFixedPoint, isRangeUnobservable, meanAngularError, sensorMotionStats, simulateAircraft, trackMetrics, trackMetricsForValidRun,
} from "../src/TraverseAnalysis";
import {aircraftIntegrationFrames, losFitCostFrames} from "../src/LOSFitSampling";
import {aircraftKernelCostF64, buildAircraftKernel} from "../src/gpu/AircraftCostKernel";
import {buildHypotheses, flatTerrainProbes, trackGroundFrames, trackGroundStats} from "../src/TraverseHypotheses";

function scene(n) {
    return {n, fps: 1, S: new Float64Array(3 * n), D: new Float64Array(3 * n),
        W: new Float64Array(3 * n), unobserved: new Uint8Array(n)};
}

test("parallax and path length use only observed sensor origins", () => {
    const ds = scene(51);
    for (let f = 31; f < ds.n; f++) {
        ds.S[3 * f] = 10 * (f - 30);
        ds.unobserved[f] = 1;
    }
    expect(sensorMotionStats(ds)).toEqual({n: 31, pathLen: 0, span: 0});
    expect(isRangeUnobservable(sensorMotionStats(ds), 37040)).toBe(true);
    ds.unobserved.fill(1);
    expect(isRangeUnobservable(sensorMotionStats(ds), 200)).toBe(true);
    expect(fitFixedPoint(ds).track).toHaveLength(3 * ds.n);
    expect(fitFixedPoint(ds).errDeg).toBe(Infinity);
    expect(fitFixedDirection(ds).errDeg).toBe(Infinity);
    ds.unobserved[40] = 0;
    expect(sensorMotionStats(ds)).toEqual({n: 1, pathLen: 0, span: 0});
    ds.unobserved[10] = 0;
    ds.S[60] = 1e6;
    expect(sensorMotionStats(ds)).toEqual({n: 2, pathLen: 100, span: 100});
    expect(isRangeUnobservable(sensorMotionStats(ds), 37040)).toBe(false);
});

test("held bearings cannot reverse the finite versus distant stationary comparison", () => {
    const ds = scene(40);
    for (let f = 0; f < ds.n; f++) {
        const a = (f <= 20 ? 0.4 : 0) * Math.PI / 180;
        ds.S[3 * f] = 10 * f;
        ds.D.set([Math.sin(a), Math.cos(a), 0], f * 3);
        ds.unobserved[f] = f < 20;
    }
    expect(fitFixedDirection(ds)).toEqual(fitFixedDirection({n: 20, D: ds.D.slice(60)}));
    expect(fitFixedDirection(ds).errDeg).toBeCloseTo(.038, 5);
    expect(fitFixedPoint(ds).errDeg).toBeCloseTo(.18, 4);
    // In the parallel-ray fallback an arbitrary hidden heading must not anchor a point.
    ds.D.set([0, 1, 0], 60);
    ds.D.set([0, 0, -1], 0);
    expect(fitFixedPoint(ds).point).toEqual([200, 20000, 0]);
});

function aircraftScene() {
    const ds = scene(24);
    for (let f = 0; f < ds.n; f++) {
        ds.unobserved[f] = f < 5 || f > 16;
        ds.S[3 * f] = 10 * f;
        ds.D.set([0, 1, 0], f * 3);
        ds.W[3 * f + 1] = 3;
    }
    ds.D.set([1, 0, 0], 0);
    return ds;
}

test.each([
    [30, 120, 4, "Starts on ground"],
    [0, 90, -4, "Ends on ground"],
])("terrain checks for %s..%s ignore extrapolation at climb %s m/s", (first, last, climb, groundMode) => {
    const dataset = scene(121);
    dataset.unobserved.fill(1, 0, first);
    dataset.unobserved.fill(1, last + 1);
    dataset.D[3 * first + 1] = 1;
    const params = [2000, 90, 80, 0, 0, climb];
    // Move the observer vertically so the landing is exactly on the plane.
    if (climb < 0) dataset.S[2] = -simulateAircraft(dataset, params)[3 * last + 2];
    const track = simulateAircraft(dataset, params);
    const terrain = flatTerrainProbes(0);
    const whole = trackGroundStats(track, dataset.n, 0, 0, terrain.signedAGL);
    expect(whole.minAGL).toBeLessThan(-100);
    expect(whole.fracBelow).toBeGreaterThan(.05);

    const [candidate] = buildHypotheses({dataset, groundMode, ...terrain, originLat: 0, originLon: 0,
        include: new Set(["aircraft"]), aircraft: {track, params: {startDist: 2000, tas: 80, climb}}});
    expect(candidate.groundStats.minAGL).toBeCloseTo(0, 8);
    expect(candidate.groundStats.startAGL).toBeCloseTo(track[3 * first + 2], 8);
    expect(candidate.groundStats.endAGL).toBeCloseTo(track[3 * last + 2], 8);
    expect(candidate.underground).toBeUndefined();
    expect(candidate.groundMismatch).toBeUndefined();
});

test("terrain still constrains a hidden crossing between observations, including the last endpoint", () => {
    const dataset = scene(121);
    dataset.unobserved.fill(1);
    dataset.unobserved[4] = dataset.unobserved[119] = 0;
    const track = new Float64Array(dataset.n * 3);
    for (let f = 40; f <= 60; f++) track[3 * f + 2] = -90;
    const frames = trackGroundFrames(dataset);
    expect(frames[0]).toBe(4);
    expect(frames.at(-1)).toBe(119);
    const stats = trackGroundStats(track, frames, 0, 0, flatTerrainProbes().signedAGL);
    expect(stats.minAGL).toBe(-90);
    expect(stats.fracBelow).toBeGreaterThan(.05);
    expect(stats.startAGL).toBe(0);
    expect(stats.endAGL).toBe(0);
});

test.each([false, true])("aircraft uses the same observed anchor for cost, GPU and replay, fitWind=%s", fitWind => {
    const ds = aircraftScene();
    const p = [10000, 90, 190, .5, .05, 0, ...(fitWind ? [0, 0] : [])];
    const track = simulateAircraft(ds, p);
    expect(Array.from(track.slice(15, 18))).toEqual([50, 10000, 0]);
    const radians = Math.PI / 180;
    expect(track[18]).toBeCloseTo(50 + 190 * Math.sin((90 + .525 / 2) * radians), 9);
    for (let f = 5; f <= 16; f++) {
        const r = track.slice(3 * f, 3 * f + 3).map((x, d) => x - ds.S[3 * f + d]);
        const len = Math.hypot(...r);
        ds.D.set(r.map(x => x / len), 3 * f);
    }
    const {frames} = losFitCostFrames({count: ds.n, fps: ds.fps}, excludedFrames(ds));
    const cumW = cumulativeWind(ds);
    const cpu = aircraftCostErrDeg(ds, p, frames, cumW);
    expect(cpu).toBeLessThan(2e-6);
    const kernel = buildAircraftKernel({dataset: ds, costFrames: frames, cumW, T: 11, earthRadius: EARTH_RADIUS_M,
        errSigma: 1, turnSigma: .5, climbSigma: 8, tasTarget: 190, tasSigma: 100, freeWind: fitWind});
    const prior = 1 + ((.5 + .05 * 11) / .5) ** 2;
    expect(aircraftKernelCostF64(kernel, p) - prior).toBeCloseTo(cpu, 5);
});

test("fixed-wind report scores the actual published path on measured frames", async () => {
    const ds = aircraftScene();
    const fit = await fitAircraft(ds, {runs: 1, pop: 12, gens: 10, escalate: false});
    expect(fit.errDeg).toBeCloseTo(meanAngularError(ds, fit.track) * 180 / Math.PI, 10);
    expect(fit.track[15]).toBeCloseTo(50, 9);
    expect(fit.track[16]).toBeCloseTo(fit.params.startDist, 9);
    expect(fit.track.every(Number.isFinite)).toBe(true);
});

test("aircraft keeps the ordinary search cadence except for hidden integration steps", () => {
    const ds = scene(201);
    ds.fps = 10;
    ds.unobserved.fill(1, 0, 3);
    ds.unobserved.fill(1, 48, 71);
    ds.unobserved.fill(1, 180);
    const {frames} = losFitCostFrames({count: ds.n, fps: ds.fps}, excludedFrames(ds), {sampleIntervalSec: .5});
    const integration = aircraftIntegrationFrames(ds, frames);
    expect(integration.slice(0, 3)).toEqual([3, 8, 13]);
    expect(integration.at(-1)).toBe(179);
    expect(integration.length).toBe(frames.length + 23);
    expect(integration.filter(f => !ds.unobserved[f])).toEqual(frames);
});

function gappedTurn(fitWind) {
    const ds = scene(121);
    ds.D[1] = 1;
    for (let f = 0; f < ds.n; f++) {
        ds.W[3 * f] = 2 * Math.sin(f / 10);
        ds.W[3 * f + 1] = -4;
    }
    const p = [10000, 90, 190, 2, 0, 0, ...(fitWind ? [0, 0] : [])];
    const track = simulateAircraft(ds, p);
    for (let f = 0; f < ds.n; f++) {
        const r = track.slice(3 * f, 3 * f + 3);
        const len = Math.hypot(...r);
        ds.D.set(r.map(x => x / len), 3 * f);
        if (f >= 11 && f <= 40) ds.unobserved[f] = 1;
    }
    return {ds, p, track};
}

test.each([false, true])("aircraft turns through a hidden interval without scoring it, fitWind=%s", fitWind => {
    const {ds, p, track} = gappedTurn(fitWind);
    const {frames} = losFitCostFrames({count: ds.n, fps: ds.fps}, excludedFrames(ds), {sampleIntervalSec: .5});
    const cumW = cumulativeWind(ds);
    expect(frames).toHaveLength(91);
    expect(aircraftCostErrDeg(ds, p, frames, cumW)).toBeLessThan(2e-6);

    // Introduce a real miss. Propagation-only steps must not dilute it,
    // and neither scorer may read the hidden positions or bearings.
    ds.D.set([0, 0, 1], 80 * 3);
    ds.D.fill(NaN, 11 * 3, 41 * 3);
    ds.S.fill(NaN, 11 * 3, 41 * 3);
    const replay = meanAngularError(ds, track) * 180 / Math.PI;
    expect(replay).toBeGreaterThan(.9);
    expect(aircraftCostErrDeg(ds, p, frames, cumW)).toBeCloseTo(replay, 5);
    const kernel = buildAircraftKernel({dataset: ds, costFrames: frames, cumW, T: 120, earthRadius: EARTH_RADIUS_M,
        errSigma: 1, turnSigma: 1, climbSigma: 8, tasTarget: 190, tasSigma: 100, freeWind: fitWind});
    const turnPrior = 2 * p[3] ** 2;
    expect(aircraftKernelCostF64(kernel, p) - turnPrior).toBeCloseTo(replay, 5);
});

test("aircraft optimizer and published residual agree across a long hidden turn", async () => {
    const {ds} = gappedTurn(false);
    const errSigma = .02;
    const fit = await fitAircraft(ds, {runs: 1, pop: 12, gens: 10, escalate: false, errSigma});
    expect(fit.sampling.objectiveCount).toBe(91);
    expect(fit.cost * errSigma).toBeCloseTo(fit.errDeg + (fit.params.priors?.total ?? 0), 5);
});

test("held ends cannot invent a maneuver in the fitted motion or the truth comparison", () => {
    const ds = scene(121);
    ds.fps = 30;
    const track = new Float64Array(3 * ds.n);
    for (let f = 0; f < ds.n; f++) {
        track[3*f] = Math.min(60, Math.max(0, f - 30)) * 20 / ds.fps;
        ds.unobserved[f] = f < 30 || f > 90 || (f > 50 && f < 65);
    }
    const metrics = trackMetrics(ds, track);
    expect(metrics.gLoad.max).toBeCloseTo(0, 9);
    expect(metrics.groundSpeed.mean).toBeCloseTo(20, 9);
    expect(metrics.sampleWindow).toEqual({lo: 39, hi: 82, frameOffset: 0});
    expect(metrics.series.gLoad[30]).toBeCloseTo(0, 9);
    expect(metrics.series.gLoad[90]).toBeCloseTo(0, 9);
    expect(metrics.series.gLoad[59]).toBeCloseTo(0, 9);
    expect(Number.isNaN(metrics.series.gLoad[29])).toBe(true);

    const overlap = new Uint8Array(ds.n).fill(1, 10, 99);
    const truth = trackMetricsForValidRun(ds, track, overlap);
    expect(truth.sampleWindow).toEqual({lo: 29, hi: 72, frameOffset: 10});
    expect(truth.gLoad.max).toBeCloseTo(0, 9);
    ds.unobserved.fill(1);
    expect(Number.isNaN(trackMetrics(ds, track).gLoad.max)).toBe(true);
});

test.each([[0.5, 0.000674], [2, 0.007553]])(
    "aircraft search and replay agree on an independent 120 s arc at %f deg/s", (rate, expectedDeg) => {
        const ds = scene(121);
        const w = rate * Math.PI / 180, radius = 190 / w;
        const p = [10000, 90, 190, rate, 0, 0];
        for (let f = 0; f < ds.n; f++) {
            const x = radius * Math.sin(w * f), y = 10000 + radius * (Math.cos(w * f) - 1);
            const z = (10000 ** 2 - x ** 2 - y ** 2) / (2 * EARTH_RADIUS_M);
            const length = Math.hypot(x, y, z);
            ds.D.set([x / length, y / length, z / length], 3 * f);
        }
        const frames = Array.from({length: ds.n}, (_, f) => f);
        const cumW = cumulativeWind(ds);
        const cpu = aircraftCostErrDeg(ds, p, frames, cumW);
        const replay = meanAngularError(ds, simulateAircraft(ds, p)) * 180 / Math.PI;
        const kernel = buildAircraftKernel({dataset: ds, costFrames: frames, cumW, T: 120, earthRadius: EARTH_RADIUS_M,
            errSigma: 1, turnSigma: 1, climbSigma: 8, tasTarget: 190, tasSigma: 100, freeWind: false});
        // The shared midpoint integrator approximates the arc at 1 Hz.
        expect(replay).toBeCloseTo(expectedDeg, 5);
        expect(cpu).toBeCloseTo(replay, 6);
        expect(aircraftKernelCostF64(kernel, p) - 2 * rate ** 2).toBeCloseTo(replay, 6);
    });
