import {Vector3} from "three";
import {isPointOccludedByGlobe} from "../src/GlobeOcclusion";
import {isMeasurementTextOccluded, occludedMeasurementHeads} from "../src/MeasurementGeometry";
import {Globals} from "../src/Globals";

const R = 6378137;
const point = (x, y = 0, z = 0) => new Vector3(x, y, z);

test("finite sight lines keep near ground visible and hide the opposite side", () => {
    const camera = point(R + 1000);
    expect(isPointOccludedByGlobe(camera, point(R), R, R)).toBe(false);
    expect(isPointOccludedByGlobe(camera, point(-R), R, R)).toBe(true);
    expect(isPointOccludedByGlobe(camera, camera, R, R)).toBe(false);
    expect(isPointOccludedByGlobe(point(-2 * R, R), point(2 * R, R), R, R)).toBe(false);
    expect(isPointOccludedByGlobe(point(-2 * R, R - 10), point(2 * R, R - 10), R, R)).toBe(true);
});

test("ground endpoints below the ellipsoid do not hide the local scene", () => {
    expect(isPointOccludedByGlobe(point(R - 50), point(R + 1000), R, R)).toBe(false);
    expect(isPointOccludedByGlobe(point(R + 1000), point(R - 100), R, R)).toBe(false);
    expect(isPointOccludedByGlobe(point(R - 50), point(-R - 1000), R, R)).toBe(true);
});

test("the active polar radius determines whether a line passes above the globe", () => {
    const camera = point(2 * R, 0, R - 10000), target = point(-2 * R, 0, R - 10000);
    expect(isPointOccludedByGlobe(camera, target, R, 6356752.314245)).toBe(false);
    expect(isPointOccludedByGlobe(camera, target, R, R)).toBe(true);
});

test("only the end marks and the text that are behind the globe hide, for V/B measurements too", () => {
    const radius = Globals.equatorRadius;
    const camera = point(radius + 2000), otherCamera = point(-radius - 2000);
    // A is in front of the first camera. B is a quarter of the way round: past its horizon.
    const A = point(radius + 500), B = point(0, radius + 500);
    const from = point(radius * 0.8, radius * 0.8);
    const arrowTo = end => ({position: from.clone(), direction: end.clone().sub(from).normalize(),
        length: from.distanceTo(end), cone: {end}});
    const toA = arrowTo(A), toB = arrowTo(B);
    for (const flags of [{isMeasurement: true}, {isVBMeasure: true}]) {
        const measurement = {...flags, group: {children: [toA, toB, {name: "not an arrow"}]}, textPosition: A};
        expect(occludedMeasurementHeads(measurement, camera)).toEqual([toB.cone]);
        expect(occludedMeasurementHeads(measurement, otherCamera)).toEqual([toA.cone, toB.cone]);
        expect(isMeasurementTextOccluded(measurement, camera)).toBe(false);
        expect(isMeasurementTextOccluded(measurement, otherCamera)).toBe(true);
    }
    // Labels that are not measurements are left alone.
    const label = {group: {children: [toB]}, textPosition: point(-radius)};
    expect(occludedMeasurementHeads(label, camera)).toEqual([]);
    expect(isMeasurementTextOccluded(label, camera)).toBe(false);
});
