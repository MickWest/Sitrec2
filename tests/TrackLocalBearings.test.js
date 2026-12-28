import {Vector3} from "three";
import {CNodeCameraMotionTrack} from "../src/nodes/CNodeCameraMotionTrack";
import {CNodeTrackFromVelocity} from "../src/nodes/CNodeTrackFromVelocity";
import {CNodeJetTrack} from "../src/nodes/CNodeJetTrack";
import {getLocalEastVector, getLocalNorthVector, getLocalUpVector} from "../src/SphericalMath";

jest.mock("../src/nodes/CNodeTrack", () => ({CNodeTrack: class {}}));
jest.mock("../src/nodes/CNode", () => ({CNode: class {}}));
jest.mock("../src/Globals", () => ({
    Globals: {equatorRadius: 6378137, polarRadius: 6356752.314245},
    Sit: {frames: 5, fps: 1, lat: 0, lon: 0},
    NodeMan: {get: () => null},
}));
jest.mock("../src/showError", () => ({showError: jest.fn()}));

const origin = {p: () => new Vector3(6378137, 0, 0)};

test.each([[1, false, 20, 6], [-1, false, -20, 6], [1, true, 6, 20]])(
    "camera motion signE=%d, swapEN=%s, true east and north at the equator",
    (signE, swapEN, east, north) => {
        const track = Object.assign(Object.create(CNodeCameraMotionTrack.prototype), {
            frames: 2, in: {origin}, motion: [{}, {dx: 10, dy: 3}],
            metersPerPixel: 2, signE, signN: 1, swapEN, climbGain: 0,
        });
        track.recalculate();
        // At longitude and latitude zero, ECEF +Y is east and +Z is north.
        expect(track.array[1].position.y).toBeCloseTo(east, 7);
        expect(track.array[1].position.z).toBeCloseTo(north, 7);
    });

test("a positive dx agrees with due east from a compass velocity", () => {
    function destination(velocity) {
        const track = Object.assign(Object.create(CNodeTrackFromVelocity.prototype), {
            frames: 2, in: {origin, velocity: {v: () => velocity}}, agl: 0,
        });
        track.recalculate();
        return track.array[1].position;
    }
    const east = destination({dx: 20, dy: 0});
    expect(east.y).toBeCloseTo(20, 7);
    expect(east.distanceTo(destination({speed: 20, heading: 90}))).toBeLessThan(1e-7);
});

test("forced headings describe the current local pose and the outgoing interval", () => {
    const values = [0, 90, 180, 270, 0];
    const heading = {forceHeadingPerFrame: true, getValueFrame: f => values[f]};
    const track = Object.assign(Object.create(CNodeJetTrack.prototype), {
        frames: values.length,
        in: {
            // Moving across meridians makes a transported heading differ
            // from a fresh compass bearing at each position.
            origin: {p: () => new Vector3(4518000, 0, 4488000)},
            heading: {getRoot: () => heading}, speed: {getValueFrame: () => 200},
            turnRate: {getValueFrame: () => 15},
            wind: {setPosition: () => {}, v: () => new Vector3()},
        },
    });
    track.recalculate();
    expect(track.array.map(p => p.heading)).toEqual(values);
    track.array.forEach(({position, fwd}, f) => {
        const expected = [getLocalNorthVector, getLocalEastVector][f % 2](position);
        if (f === 2 || f === 3) expected.negate();
        expect(fwd.dot(getLocalUpVector(position))).toBeCloseTo(0, 11);
        expect(fwd.distanceTo(expected)).toBeLessThan(1e-11);
        if (f < values.length - 1) {
            const step = track.array[f + 1].position.clone().sub(position).normalize();
            expect(step.distanceTo(expected)).toBeLessThan(1e-10);
        }
    });
});
