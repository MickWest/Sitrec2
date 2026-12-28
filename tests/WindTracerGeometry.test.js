import {
    defaultWindTracerParams, fitWindTracer, makeOperatorBasis, makeWindTracerContext, solveWindTracerAnchor,
    windTracerDisplacement, WIND_TRACER_PARAMS,
} from "../src/WindTracerFit";

function sightlines(n, bearing, step = 1) {
    const data = {count: n, vFOV: new Float64Array(n).fill(3),
        times: Float64Array.from({length: n}, (_, i) => i * step / 2)};
    for (const field of ["sensorPos", "losDir", "camRight", "camUp"]) data[field] = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
        const f = i * step, x = 50 * (f - 50);
        const [az, el = 0] = bearing(x, f);
        const a = Math.sin(az), b = Math.cos(az), c = Math.sin(el), d = Math.cos(el);
        data.sensorPos[3 * i] = x;
        data.losDir.set([a * d, b * d, c], 3 * i);
        data.camRight.set([b, -a, 0], 3 * i);
        data.camUp.set([-a * c, -b * c, d], 3 * i);
    }
    return data;
}

const locked = {paramLocks: Object.fromEntries(WIND_TRACER_PARAMS.map((p, i) =>
    [p.name, defaultWindTracerParams()[i]]))};

test("an exact intersection behind the camera is inadmissible even with zero transverse error", () => {
    const behind = sightlines(101, x => [Math.atan2(x, 5000)]);
    expect(fitWindTracer(behind)).toBeNull();
    expect(fitWindTracer(behind, locked)).toBeNull();
    const zeroRange = sightlines(101, x => [Math.sign(-x) * Math.PI / 2]);
    expect(fitWindTracer(zeroRange, locked)).toBeNull();
});

test("a reversed bearing skipped during search is rejected on full replay unless hidden", () => {
    const data = sightlines(101, (x, f) => [Math.atan2(-x, 5000) + (f === 21 ? Math.PI : 0)]);
    const opts = {...locked, searchSamples: 50};
    expect(fitWindTracer(data, opts)).toBeNull();
    const fit = fitWindTracer(data, opts, new Set([21]));
    expect(fit.activeCount).toBe(100);
    expect(fit.params.frameCheck.framesWithFOV).toBe(100);
    expect(fit.params.azimuthSweepCycles).toBeLessThan(0.2);
    expect(fit.params.errRawDeg).toBeLessThan(1e-8);
});

test("hidden samples change neither the pointing correction nor the visible samples' weight", () => {
    const solve = (step, useExclusions = false) => {
        const data = sightlines(100 / step + 1, (x, f) => [
            Math.atan2(-x, 5000) + 0.01 * Math.cos(2 * Math.PI * f * 5 / 100)
        ], step);
        if (useExclusions) data.excluded = new Set(Array.from({length: 50}, (_, i) => i * 2 + 1));
        else data.observed = Uint8Array.from(data.times, t => Number.isInteger(t));
        const ctx = makeWindTracerContext(data, {nMin: 5, nMax: 5});
        return solveWindTracerAnchor(data, new Float64Array(data.count * 3), ctx);
    };
    const a = solve(1), b = solve(2);
    expect(a.count).toBe(51);
    expect(a.rmsDeg).toBeCloseTo(b.rmsDeg, 12);
    expect(a.cA).toEqual(b.cA);
    expect(a.P0).toEqual(b.P0);
    expect(solve(1, true).cA).toEqual(b.cA);
});

test.each([[0, 5], [7, 0], [7, 5]])("hidden endpoints leave the pointing band unchanged (%i before, %i after)", (before, after) => {
    function scene(prefix, suffix) {
        const data = sightlines(101 + prefix + suffix, (x, f) => [
            Math.atan2(50 * prefix - x, 5000) + .01 * Math.cos(2 * Math.PI * (f - prefix) * 5 / 100),
        ]);
        data.excluded = new Set();
        for (let f = 0; f < data.count; f++) {
            data.sensorPos[3 * f] -= 50 * prefix;
            if (f < prefix || f > prefix + 100) data.excluded.add(f);
        }
        return data;
    }
    const original = scene(0, 0), padded = scene(before, after);
    const fixedBand = {nMin: 5, nMax: 5};
    const ref = makeWindTracerContext(original, fixedBand);
    const paddedCtx = makeWindTracerContext(padded, fixedBand);
    expect(paddedCtx.basis.T).toBe(50);
    expect(paddedCtx.PHI.slice(2 * before, 2 * (before + 101))).toEqual(ref.PHI);

    // Neutral locked physics isolates the pointing model. Exercise both the
    // strided search and full replay with the automatic frequency band.
    const options = {...locked, searchSamples: 33};
    const a = fitWindTracer(original, options), b = fitWindTracer(padded, options);
    expect(b.params.errDeg).toBeCloseTo(a.params.errDeg, 12);
    expect(b.params.maxPointingDeg).toBeCloseTo(a.params.maxPointingDeg, 12);
    expect(b.positions.slice(3 * before, 3 * (before + 101))).toEqual(a.positions);
});

test("the wind model retains the physical clip clock with hidden endpoints", () => {
    const data = sightlines(101, x => [Math.atan2(-x, 5000)]);
    data.observed = Uint8Array.from(data.times, t => t >= 5 && t <= 45);
    const fit = fitWindTracer(data, {paramLocks: {...locked.paramLocks, windE: 5, windChangeE: .5}});
    // Velocity starts at 5 m/s and rises 50% over the full 50 s clip.
    // Its integral already includes 5 s of motion at the first measurement.
    expect(fit.positions[30] - fit.positions[0]).toBeCloseTo(5 * 5 + 2.5 * 5 ** 2 / (2 * 50), 8);
    expect(fit.positions[300] - fit.positions[0]).toBeCloseTo(6.25 * 50, 8);
});

test("a strided search integrates flame-out, cooling and shear through a two-minute gap", () => {
    const count = 240 * 30 + 1;
    const times = Float64Array.from({length: count}, (_, i) => i / 30);
    const theta = [5, 0, .0005, 1, 2.4, 95, 10, 0, 0];
    const truth = windTracerDisplacement(theta, times);
    const sparse = windTracerDisplacement(theta, [0, 60, 180, 240]);
    expect(sparse.at(-1)).toBeCloseTo(truth.at(-1), 1);
    expect(sparse.at(-3)).toBeCloseTo(truth.at(-3), 1);

    const observed = Uint8Array.from(times, t => t <= 60 || t >= 180);
    const data = {count, times, observed};
    for (const field of ["sensorPos", "losDir", "camRight", "camUp"]) data[field] = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
        if (!observed[i]) continue;
        const k = 3 * i, sx = 50 * (times[i] - 120);
        const x = truth[k] - sx, y = 5000, z = truth[k + 2] - 1000;
        const r = Math.hypot(x, y, z), h = Math.hypot(x, y);
        data.sensorPos[k] = sx;
        data.losDir.set([x / r, y / r, z / r], k);
        data.camRight.set([y / h, -x / h, 0], k);
        data.camUp.set([-x * z / (r * h), -y * z / (r * h), h / r], k);
    }
    const paramLocks = Object.fromEntries(WIND_TRACER_PARAMS.map((p, i) => [p.name, theta[i]]));
    delete paramLocks.tOut;
    const fit = fitWindTracer(data, {paramLocks, paramOverrides: {tOut: 95}});
    expect(fit.activeCount).toBe(3602);
    expect(fit.params.tOut).toBeCloseTo(95, 2);
    expect(fit.params.errDeg).toBeLessThan(1e-5);
});

test("very long sparse time spans reach equilibrium and retain the accumulated shear", () => {
    // A cold envelope with vTerm = 2 and shear = 1/H has a horizontal
    // multiplier (1 - t/H)^2 until the .25 clamp at t = H/2. Its integral
    // for T >= H/2 is .25*T + H/6, including the initial transient.
    const H = 10000, T = 1e9;
    const positions = windTracerDisplacement([5, 3, 1 / H, 0, 2, 600, 5, 0, 0], [0, T, 2 * T]);
    for (const i of [1, 2]) {
        const drift = .25 * i * T + H / 6;
        expect(positions[3 * i]).toBeCloseTo(5 * drift, 3);
        expect(positions[3 * i + 1]).toBeCloseTo(3 * drift, 3);
        expect(positions[3 * i + 2]).toBe(-H);
    }
    expect(() => windTracerDisplacement(defaultWindTracerParams(), [0, Infinity])).toThrow("time interval");
});

test("a single observation does not define a pointing period", () => {
    const data = sightlines(20, x => [Math.atan2(-x, 5000)]);
    data.observed = new Uint8Array(data.count);
    data.observed[8] = 1;
    expect(makeOperatorBasis(data)).toBeNull();
    expect(makeWindTracerContext(data)).toBeNull();
    expect(fitWindTracer(data, locked)).toBeNull();
});

test("raw and corrected RMS and vertical FOV use true angular separation for a wide miss", () => {
    const data = sightlines(101, (x, f) => [Math.atan2(-x, 5000) + (f === 50 ? 0.8 : 0), f === 50 ? 0.5 : 0]);
    data.vFOV.fill(52);
    const fit = fitWindTracer(data, {...locked, operatorModel: false});
    let sum = 0, worst = 0;
    for (let i = 0; i < data.count; i++) {
        const k = i * 3;
        const r = [0, 1, 2].map(j => fit.positions[k+j] - data.sensorPos[k+j]);
        const dot = arr => r.reduce((s, v, j) => s + v * arr[k+j], 0);
        const depth = dot(data.losDir);
        expect(depth).toBeGreaterThan(0);
        sum += Math.acos(Math.min(1, depth / Math.hypot(...r))) ** 2;
        worst = Math.max(worst, Math.atan2(Math.abs(dot(data.camUp)), depth));
    }
    const rms = Math.sqrt(sum / data.count) * 180 / Math.PI;
    expect(fit.params.errRawDeg).toBeCloseTo(rms, 10);
    expect(fit.params.errDeg).toBeCloseTo(rms, 10);
    expect(fit.params.frameCheck.worstVerticalMissInHalfHeights).toBeCloseTo(worst * 180 / Math.PI / 26, 10);
    expect(fit.params.frameCheck.fractionOutsideFrameVertically).toBe(1 / data.count);
});

test("shortest admissible neutral track has finite end descent", () => {
    const fit = fitWindTracer(sightlines(8, x => [Math.atan2(-x, 5000)]), locked);
    expect(fit.params.descentRateEnd).toBe(0);
});
