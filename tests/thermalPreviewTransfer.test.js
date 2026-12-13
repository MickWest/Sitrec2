import {cloudMinimumElevation, createAtmosphere, createRangeLUT, createThermalRayGeometry, foregroundPath,
    RANGE_PATH_TOLERANCE_K, RANGE_TRANSMISSION_TOLERANCE, solvePath} from "../tools/thermal/atmosphere";
import {interactiveRangeTable} from "../tools/thermal/interactiveRange";
import {interactiveSeaDepth, projectedSeaDepth} from "../tools/thermal/interactiveDepth";
import {workerRayGeometry} from "../tools/thermal/atmosphereWorker";
import {PHOTON_SCALE, radianceDerivative} from "../tools/thermal/radiometry";

const band = {minUm:3, maxUm:5};
const geometry = (h,r=6371000) => Object.assign(createThermalRayGeometry({
    sensorAltitudeM:h,earthRadiusM:r,lift:d=>.13*d*d/(2*r),key:[h,r].join(",")
}),{domainKey:"constant curvature"});

test.each([false, true])("foreground paths stay above sea level past a near sea hit with refraction %s", refracted => {
    const sensorAltitudeM = 17, elevationRad = -.12;
    const rayGeometry = refracted ? geometry(sensorAltitudeM) : null;
    const options = {sensorAltitudeM, elevationRad, rayGeometry, extendForegroundRange: true};
    const near = foregroundPath(options, 75);
    expect(near.elevationRad).toBe(rayGeometry?.rangePath(elevationRad, 75).elevationRad ?? elevationRad);
    expect(solvePath(near).targetAltitudeM).toBeGreaterThan(0);
    for (const distance of [240, 16000, 163000]) {
        const path = solvePath(foregroundPath(options, distance));
        expect(path.slantRangeM).toBe(distance);
        expect(path.minimumAltitudeM).toBeCloseTo(0, 5);
        expect(path.occluded).toBe(false);
    }
});

test("moving near-horizon rays preserve the range transfer at every native lookup knot", () => {
    const atmosphere=createAtmosphere();
    for (const [sensorAltitudeM,elevationRad,maxRangeM,extendForegroundRange] of [
        [21,-.0023,30000], [70,.001,50000], [1800,.02,90000], [17,-.015,200000,true],
    ]) {
        const options={sensorAltitudeM,elevationRad,maxRangeM,band,atmosphere,rayGeometry:geometry(sensorAltitudeM),extendForegroundRange};
        const original=createRangeLUT(options), preview=interactiveRangeTable(options);
        let transmission=0, path=0;
        for(let i=0;i<original.size;i++) {
            let sum=0;
            for(let b=0;b<12;b++) {
                const k=12*i+b;
                transmission=Math.max(transmission,Math.abs(original.transmission[k]-preview.transmission[k]));
                sum+=Math.abs(original.pathRadiance[k]-preview.pathRadiance[k]);
            }
            path=Math.max(path,sum*PHOTON_SCALE/radianceDerivative(300,band).photon);
        }
        expect(transmission).toBeLessThan(1e-4);
        expect(path).toBeLessThan(.001);
    }
});

test.each([band, {minUm: 8, maxUm: 12}])("playback rechecks the first sea hit as the view tilts in $minUm µm", band => {
    const history = {}, atmosphere = createAtmosphere(), maxRangeM = 200000;
    const options = (h, e) => ({atmosphere, maxRangeM, sensorAltitudeM: h, elevationRad: e, band,
        rayGeometry: geometry(h), extendForegroundRange: true});
    const start = options(216, -.11);
    for (let i = 0; i < 11; i++) interactiveRangeTable(start, history, true);
    const domain = history.surface;
    const moving = options(217.9, -.023);
    const exact = createRangeLUT(moving), preview = interactiveRangeTable(moving, history, true);
    expect(history.surface).toBe(domain);
    expect(preview.validation.surfaceSamples).toBeGreaterThan(80);
    let direct = 0, transmissionError = 0, pathError = 0;
    for (let i = 0; i < exact.size; i++) {
        const d = maxRangeM * (i / (exact.size - 1)) ** 2;
        const ray = foregroundPath(moving, d);
        const limited = ray.elevationRad === cloudMinimumElevation(217.9, d, ray.earthRadiusM);
        let error = 0;
        for (let j = 12 * i; j < 12 * (i + 1); j++) {
            if (!limited) {
                expect(preview.transmission[j]).toBe(exact.transmission[j]);
                expect(preview.pathRadiance[j]).toBe(exact.pathRadiance[j]);
            }
            transmissionError = Math.max(transmissionError, Math.abs(preview.transmission[j] - exact.transmission[j]));
            error += Math.abs(preview.pathRadiance[j] - exact.pathRadiance[j]);
        }
        if (!limited) direct++;
        pathError = Math.max(pathError, error);
    }
    expect(direct).toBeGreaterThan(20);
    expect(transmissionError).toBeLessThan(RANGE_TRANSMISSION_TOLERANCE);
    expect(pathError * PHOTON_SCALE / radianceDerivative(300, band).photon).toBeLessThan(RANGE_PATH_TOLERANCE_K);
    expect(interactiveRangeTable(moving, history).validation).toBeUndefined();
    expect(interactiveRangeTable(options(217.9, .01), history, true).validation).toBeUndefined();
    interactiveRangeTable(options(221, -.11), history, true);
    expect(history.surface).not.toBe(domain);
    const other = history.surface;
    interactiveRangeTable({...start, atmosphere: createAtmosphere({visibilityM: 5000})}, history, true);
    expect(history.surface).not.toBe(other);
});

test("moving sea-depth lookup retains the current apparent horizon and centimetre-scale depths", () => {
    const first=geometry(21), initial=interactiveSeaDepth(first,first.horizonRad-.004);
    const moved=geometry(21.00013,6371000.25);
    const sample=interactiveSeaDepth(moved,moved.horizonRad-.0041,initial.domain);
    expect(sample.domain).toBe(initial.domain);
    expect(sample.table.horizonRad).toBe(moved.horizonRad);
    const data=sample.table.data;
    for(let i=4;i<data.length;i+=4) {
        const q=(data[i-4]+data[i])/2;
        const actual=moved.sea(moved.horizonRad-q*q).apparentDistanceM;
        expect(Math.abs(actual-(data[i-3]+data[i+1])/2)).toBeLessThan(.03+4e-6*actual);
    }
    const changed=geometry(23);
    expect(interactiveSeaDepth(changed,changed.horizonRad-.004,initial.domain).domain).not.toBe(initial.domain);
});

test.each([17, 171.2, 224, 1500])("playback depth follows the current refracted surface at %s m with one inverse solve", sensorAltitudeM => {
    const ray = workerRayGeometry({sensorAltitudeM, earthRadiusM: 6382892, k: .1755, scaleHeightM: 8500,
        maxBendRad: .00989, maxLiftM: 25500, domainKey: "moving"});
    const sea = jest.fn(ray.sea);
    const minimum = -.32;
    const table = projectedSeaDepth({...ray, sea}, minimum);
    expect(sea).toHaveBeenCalledTimes(1);
    expect(table.horizonRad).toBe(ray.horizonRad);
    expect(table.sampleCount).toBeLessThanOrEqual(4096);
    const data = table.data;
    expect(data[0]).toBe(0);
    expect(data[data.length - 4] ** 2).toBeCloseTo(ray.horizonRad - minimum, 6);
    let worst = 0;
    for (let i = 4; i < data.length; i += 4) {
        const q = (data[i-4] + data[i]) / 2;
        const actual = ray.sea(ray.horizonRad - q*q).apparentDistanceM;
        const error = Math.abs((data[i-3] + data[i+1]) / 2 - actual);
        worst = Math.max(worst, error / (.03 + 4e-6 * actual));
    }
    expect(worst).toBeLessThan(1);
});

test("the fallback resolves a discontinuous first hit at the refraction density switch", () => {
    const ray = workerRayGeometry({sensorAltitudeM: 139, earthRadiusM: 6382892, k: .1755, scaleHeightM: 8500,
        maxBendRad: .00989, maxLiftM: 25500, domainKey: "moving"});
    const paused = interactiveSeaDepth(ray, -.02);
    for (const table of [projectedSeaDepth(ray, -.02), paused.table]) {
        expect(table.depthSteps).toBe(1);
        expect(table.sampleCount).toBeLessThanOrEqual(4096);
        const data = table.data;
        let step = 4;
        for (let i = 8; i < data.length; i += 4) {
            if (data[i - 3] - data[i + 1] > data[step - 3] - data[step + 1]) step = i;
        }
        expect(data[step - 3] - data[step + 1]).toBeGreaterThan(500);
        const bits = new Uint32Array(data.buffer);
        expect(bits[step] - bits[step - 4]).toBe(1);
        for (const i of [step - 4, step]) {
            const actual = ray.sea(ray.horizonRad - data[i] ** 2).apparentDistanceM;
            expect(Math.abs(data[i + 1] - actual)).toBeLessThan(.01);
        }
    }
    const moved = interactiveSeaDepth(ray.atAltitude(139.001), -.02, paused.domain);
    expect(moved.domain).not.toBe(paused.domain);
});
