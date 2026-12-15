import {Vector3} from "three";
import {setSit} from "../../src/Globals";
import {LLAToECEF, updateEarthRadii} from "../../src/LLA-ECEF-ENU";
import {getLocalUpVector, getLocalEastVector, getLocalNorthVector} from "../../src/SphericalMath";
import {encodeMISBLocalSet} from "../../src/MISBEncoder";
import {parseKLVFile} from "../../src/MISBUtils";
import {misbSensorMatrix} from "../../src/MISBSightline";
import {syntheticCameraAngles, syntheticPlatformAngles} from "../../src/analysis/SyntheticCameraAttitude";
import {realisticVideoMetadata} from "../../benchmarks/botbench/lib/realisticVideoMetadata";

const fps = 30;
let origin, east, north, up;
beforeAll(() => {
    setSit({lat: 37, lon: -120, fps, frames: 61, simSpeed: 1});
    updateEarthRadii(true);
    origin = LLAToECEF(37, -120, 7000);
    east = getLocalEastVector(origin);
    north = getLocalNorthVector(origin);
    up = getLocalUpVector(origin);
});

function pathAt(fn) {
    return Array.from({length: 61}, (_, i) => {
        const [e, n, h = 0] = fn((i - 30) / fps);
        return origin.clone().addScaledVector(east, e).addScaledVector(north, n).addScaledVector(up, h);
    });
}

function turn(sign) {
    const radius = 6500;
    return pathAt(t => {
        const angle = 85 * t / radius;
        return [sign * radius * (1 - Math.cos(angle)), radius * Math.sin(angle)];
    });
}

test.each([1, -1])("heading crosses north and bank follows turn direction %i, including endpoints", sign => {
    const path = turn(sign);
    for (const f of [0, 15, 30, 45, 60]) {
        const angles = syntheticPlatformAngles(path, f, fps);
        const expected = sign * (f - 30) / fps * 85 / 6500 * 180 / Math.PI;
        expect((angles[5] - expected + 540) % 360 - 180).toBeCloseTo(0, 2);
        expect(angles[6]).toBeCloseTo(2, 2);
        expect(angles[7]).toBeCloseTo(sign * 6.488, 2);
    }
});

test.each([-8, 0, 8])("straight flight with climb rate %i uses flight path angle plus optional trim", rate => {
    const path = pathAt(t => [80 * t, 0, rate * t]);
    const angle = Math.atan2(rate, 80) * 180 / Math.PI;
    const values = syntheticPlatformAngles(path, 30, fps);
    expect(values[5]).toBeCloseTo(90, 2);
    expect(values[6]).toBeCloseTo(angle + 2, 3);
    expect(values[7]).toBeCloseTo(0, 3);
    expect(syntheticPlatformAngles(path, 30, fps, 0)[6]).toBeCloseTo(angle, 3);
});

test("short and stationary paths have finite attitudes", () => {
    expect(syntheticPlatformAngles([origin], 0, fps)).toEqual({5: 0, 6: 0, 7: 0});
    expect(syntheticPlatformAngles([origin, origin, origin], 1, fps)).toEqual({5: 0, 6: 0, 7: 0});
    const next = origin.clone().addScaledVector(east, -3);
    expect(syntheticPlatformAngles([origin, next], 1, fps)[5]).toBeCloseTo(270, 2);
});

test("sparse exports recover the original view at fractional times and zoom switches", () => {
    const path = turn(1);
    const plan = {fps, name: "turn", wobbleSeed: 123, zoomEvents: [{timeSeconds: 1, magnification: 2}]};
    // A fixed image orientation in world space makes any induced motion measurable.
    const records = path.map((pos, f) => ({
        sensorECEF: pos.toArray(), directionECEF: east.toArray(), upECEF: up.toArray(),
        values: {2: 1781553600000000 + Math.round(f * 1e6 / fps), 5: 0, 6: 0, 7: 0,
            16: f < fps ? 1 : 0.5, 17: f < fps ? 0.75 : 0.375, 18: 90, 19: 0, 20: 0},
    }));
    const samples = realisticVideoMetadata(plan, records);
    expect(samples.some(s => !Number.isInteger(s.sourceFrame))).toBe(true);
    expect(samples.some(s => s.event === "zoom")).toBe(true);
    for (const {sourceFrame: f, klv} of samples) {
        const lo = Math.floor(f);
        const pos = path[lo].clone().lerp(path[lo + 1], f - lo);
        const [row] = parseKLVFile(Uint8Array.from(klv));
        expect(row[7]).toBeCloseTo(6.488, 2);
        const m = misbSensorMatrix(pos, {
            platformHeading: row[5], platformPitch: row[6], platformRoll: row[7],
            sensorAz: row[18], sensorEl: row[19], sensorRoll: row[20],
        });
        expect(new Vector3().setFromMatrixColumn(m, 2).distanceTo(east)).toBeLessThan(3e-9);
        expect(new Vector3().setFromMatrixColumn(m, 1).distanceTo(up)).toBeLessThan(3e-9);
    }
});

test.each([false, true])("encoded angles recover both image axes on a banked turn (vertical %s)", vertical => {
    const path = turn(-1), f = 8, pos = path[f];
    const platform = syntheticPlatformAngles(path, f, fps);
    const camera = misbSensorMatrix(pos, {
        platformHeading: platform[5], platformPitch: platform[6], platformRoll: platform[7],
        sensorAz: 276.12345, sensorEl: vertical ? -90 : -31.23456, sensorRoll: 357.65432,
    });
    const forward = new Vector3().setFromMatrixColumn(camera, 2);
    const imageUp = new Vector3().setFromMatrixColumn(camera, 1);
    const values = syntheticCameraAngles(path, f, fps, forward, imageUp);
    const [row] = parseKLVFile(encodeMISBLocalSet({2: 1781553600000000, ...values}));
    const decoded = misbSensorMatrix(pos, {
        platformHeading: row[5], platformPitch: row[6], platformRoll: row[7],
        sensorAz: row[18], sensorEl: row[19], sensorRoll: row[20],
    });
    for (const axis of [1, 2]) {
        const expected = new Vector3().setFromMatrixColumn(camera, axis);
        expect(new Vector3().setFromMatrixColumn(decoded, axis).distanceTo(expected)).toBeLessThan(3e-9);
    }
});
