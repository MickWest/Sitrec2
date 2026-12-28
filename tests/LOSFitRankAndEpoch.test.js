import {assessLinearFitConditioning, fitConstantAcceleration, fitPhysicsModel} from "../src/LOSFitting";
import {physicsObservationWindow} from "../src/LOSFitSampling";
import {windTimeAtFraction} from "../src/TraverseWind";
import {BalloonDriftModel} from "../src/BalloonFit";
import {buildHypotheses, datasetForSolvedModelWind} from "../src/TraverseHypotheses";
import {FixedWingModel} from "../src/FixedWingModel";
import {SuppliedWindModel} from "../src/SuppliedWindModel";

function observationSet(count, fps, sample) {
    const times = new Float64Array(count);
    const sensorPos = new Float64Array(count * 3), losDir = new Float64Array(count * 3);
    for (let f = 0; f < count; f++) {
        const t = times[f] = f / fps;
        const {sensor, relative} = sample(t);
        sensorPos.set(sensor, f * 3);
        const range = Math.hypot(...relative);
        losDir.set(relative.map(x => x / range), f * 3);
    }
    return {count, times, sensorPos, losDir};
}

test.each([6, 8, 9, 10])("CA rejects a free scale at %i Hz even with good CV geometry", fps => {
    // S + c*R has constant acceleration and the same observed bearings for every c > 0.
    const ds = observationSet(100 * fps + 1, fps, t => ({
        sensor: [100 * t, 0, 0],
        relative: [-2000 + 20 * t + 0.5 * t * t, 5000, -1000 + 15 * t],
    }));
    expect(assessLinearFitConditioning(ds).conditioning).toBe("good");
    expect(assessLinearFitConditioning(ds, {model: "CA"})).toMatchObject({
        conditioning: "poor", effectiveRank: 8, rankDeficient: true,
    });
    expect(fitConstantAcceleration(ds, new Set())).toBeNull();
    // A clip's artificial range limit cannot make a bearing-only scale observable.
    expect(fitConstantAcceleration({...ds, minRange: 500}, new Set())).toBeNull();
});

test("CA recovers observable motion, honors exclusions and reports soft range limits separately", () => {
    const ds = observationSet(101, 1, t => {
        const sensor = [3000 * Math.cos(t / 10), 3000 * Math.sin(t / 10), 0];
        return {sensor, relative: [10 * t - sensor[0], 5000 - sensor[1], 1000 + 0.5 * t * t]};
    });
    const excluded = new Set([1, 3, 5]);
    for (const f of excluded) ds.losDir.fill(NaN, f * 3, f * 3 + 3);
    const fit = fitConstantAcceleration(ds, excluded);
    expect(fit.conditioning).toMatchObject({effectiveRank: 9, rankDeficient: false, rangeConstraintsApplied: 0});
    expect(fit.params.V[0]).toBeCloseTo(10, 8);
    expect(fit.params.A[2]).toBeCloseTo(1, 8);
    expect(fit.positions[302]).toBeCloseTo(6000, 7);
    expect(fit.residuals[3]).toBeNaN();
    const limited = fitConstantAcceleration({...ds, maxRange: new Float64Array(ds.count).fill(1500)}, excluded);
    expect(limited.conditioning.rangeConstraintsApplied).toBe(ds.count - excluded.size);
    const few = new Set(Array.from({length: 97}, (_, i) => i));
    expect(fitConstantAcceleration(ds, few)).toBeNull();
});

test.each([false, true])("physics cost and replay use the first measured ray and clock (wind %s)", async wind => {
    const params = {initialRange: 10000, headingDeg: 90, tas: 195.5, turnRate: 0,
        turnAccel: 0, climb: 0, windE: 0, windN: 0};
    const first = 5, count = 21;
    const speed = params.tas;
    const ds = observationSet(count, 1, t => {
        const x = (t - first) * speed;
        return t < first ? {sensor: [100, 50, 0], relative: [-1, 0, 0]}
            : {sensor: [0, 0, 0], relative: [x, 10000, -x * x / (2 * 6371000)]};
    });
    const excluded = new Set([0, 1, 2, 3, 4, 9]);
    let model = new FixedWingModel();
    if (wind) {
        const W = new Float64Array(3 * count);
        // The supplied field is calm throughout the measured interval.
        // Earlier wind must not leak into the first five seconds of the fit.
        for (let f = 0; f < first; f++) W[3 * f] = -100;
        model = new SuppliedWindModel(model, {W, n: count, fps: 1});
        delete params.windE;
        delete params.windN;
    }
    const locks = {...params};
    delete locks.tas;
    const result = await fitPhysicsModel(ds, excluded, model,
        {paramLocks: locks, paramOverrides: params, optimizer: "nm", maxIter: 100});
    expect(result.params.solved.tas).toBeCloseTo(195.5, 3);
    expect(result.params.errDeg).toBeLessThan(0.0001);
    expect(result.params.sampling.frameIndices[0]).toBe(first);
    expect(result.positions[3 * first]).toBeCloseTo(0, 8);
    expect(result.positions[3 * first + 1]).toBeCloseTo(10000, 8);
    expect(result.positions[3 * (count - 1)]).toBeCloseTo((count - 1 - first) * speed, 2);
    expect(result.positions.slice(0, 3)).toEqual(result.positions.slice(3 * first, 3 * first + 3));
    for (const f of excluded) expect(result.residuals[f]).toBeNaN();
});

function driftScene(last = 20) {
    const data = observationSet(21, 1, t => ({
        sensor: t < 5 ? [1000, 0, 0] : [0, 0, 0],
        relative: [0, 10000, 0],
    }));
    const hidden = Uint8Array.from(data.times, t => t < 5 || t === 9 || t > last);
    const excluded = new Set([...data.times].filter(f => hidden[f]));
    const dataset = {n: data.count, fps: 1, S: data.sensorPos, D: data.losDir,
        W: new Float64Array(3 * data.count), unobserved: hidden};
    return {data, dataset, excluded};
}

test("balloon airspeed and wind samples use the integrated model clock after a hidden prefix", async () => {
    const {data, dataset, excluded} = driftScene();
    const model = new BalloonDriftModel("linear", 20);
    const paramLocks = {initialRange: 10000, verticalSpeed: 0, windE: 0, windN: 0, windDriftE: 12, windDriftN: 0};
    const lantern = await fitPhysicsModel(data, excluded, model, {paramLocks});
    // v(t) = 12 t / 20. The first observation is 5 seconds into a 20 second clip.
    expect(lantern.positions[3 * 20]).toBeCloseTo(0.5 * 12 * 15 ** 2 / 20, 8);
    const {W} = datasetForSolvedModelWind(dataset, lantern.positions, lantern.params.solved, "lantern");
    expect(W[3 * 5]).toBeCloseTo(0);
    expect(W[3 * 20]).toBeCloseTo(9);
    const [h] = buildHypotheses({dataset, lantern, include: new Set(["lantern"]), windModes: {lantern: "fitted"}});
    expect(h.params).toMatchObject({range: 10000, clipT: 15, windClipT: 20});
    for (const [i, sample] of h.windSamples.entries()) {
        expect(sample.u).toBeCloseTo(4.5 * i);
        expect(12 * windTimeAtFraction(h.params, i / 2)).toBeCloseTo(sample.u);
    }
    expect(windTimeAtFraction({}, 0.5)).toBe(0.5); // old records use full clip time
});

test("a hidden lead and tail do not change initial ranges or extend observed motion", () => {
    const {dataset} = driftScene(17);
    const positions = Float64Array.from(dataset.D, d => 10000 * d);
    const fits = buildHypotheses({dataset, include: new Set(["lantern", "quadcopter", "droneControl"]),
        lantern: {positions, params: {errDeg: 0, solved: {vRise: 1, vSink: 1, tBurn: 15, tauCool: 1}}},
        quad: {positions, params: {errDeg: 0, solved: {speed: 15, accel: 2, climb: 0}}},
        droneCtl: {positions, params: {errDeg: 0}},
    });
    expect(fits).toHaveLength(3);
    for (const h of fits) expect(h.params.range).toBe(10000);
    expect(fits.find(h => h.key === "lantern").name).toBe("Balloon");
    expect(fits.find(h => h.key === "quadcopter").params.peakSpeed).toBe(15 + 2 * (17 - 5));
});

test("live physics duration uses measured timestamps and includes interior gaps", () => {
    const times = [100, 102, 104, 113, 114.5, 119];
    const excluded = new Set([0, 2, 3, 5]);
    expect(physicsObservationWindow({count: times.length, times, excluded}))
        .toEqual({first: 1, last: 4, durationSec: 12.5});
});
