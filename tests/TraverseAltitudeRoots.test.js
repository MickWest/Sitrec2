import {Raycaster, Vector3} from "three";
import {Globals} from "../src/Globals";
import {CNodeLOSTraverseConstantAltitude} from "../src/nodes/CNodeLOSTraverseConstantAltitude";
import {raycastLocalGround} from "../src/raycastGround";

jest.mock("../src/nodes/CNodeTrack", () => ({CNodeTrack: class {}}));
jest.mock("../src/showError", () => ({showError: jest.fn()}));
jest.mock("../src/Globals", () => ({
    Globals: {}, Sit: {simSpeed: 1}, NodeMan: {exists: () => false},
}));

const a = 6378137, b = 6356752.314245;
const depression = .2 * Math.PI / 180;

beforeEach(() => Object.assign(Globals, {equatorRadius: a, polarRadius: b}));

function constantAltitude(inputs) {
    const los = {
        position: new Vector3(a + 1000, 0, 0),
        heading: new Vector3(-Math.sin(depression), Math.cos(depression), 0),
    };
    const track = Object.assign(Object.create(CNodeLOSTraverseConstantAltitude.prototype), {
        fps: 30, in: {LOS: {frames: 3, v: () => los, v0: los}, ...inputs},
    });
    track.recalculate();
    return track.array.map(sample => sample.position.distanceTo(los.position));
}

test.each([a, b])("constant altitude retains either selected range branch (polar radius %f)", polar => {
    Globals.polarRadius = polar;
    const far = 35000;
    const near = 2 * (a + 1000) * Math.sin(depression) - far;
    for (const distance of [near, far]) {
        for (const r of constantAltitude({startDist: {v: () => distance}})) {
            expect(r).toBeCloseTo(distance, 4);
        }
    }
    // With no anchor, the nearest forward hit remains the default.
    const height = Math.hypot(a + 1000 - far * Math.sin(depression), far * Math.cos(depression)) - a;
    for (const r of constantAltitude({altitude: {v0: height}})) expect(r).toBeCloseTo(near, 4);
});

test.each([.005, .002, 0, -.002, -.005])("a grazing ray at %f degrees retains a midlatitude anchor", angle => {
    // At 45° N the geodetic 10 km surface differs slightly from the ellipsoid
    // with both axes increased by 10 km. Aim east across its near and far limbs.
    const n = a / Math.sqrt(1 - (1 - b * b / (a * a)) / 2);
    const target = new Vector3(n + 10000, 0, n * b * b / (a * a) + 10000).multiplyScalar(Math.SQRT1_2);
    const up = new Vector3(1, 0, 1).normalize();
    const heading = new Vector3(0, 1, 0).addScaledVector(up, Math.tan(angle * Math.PI / 180)).normalize();
    const los = {position: target.clone().addScaledVector(heading, -35000), heading};
    // Also move both ends east at the same latitude. This checks the shell
    // independently of the repeated-ray case.
    const east = p => p.clone().applyAxisAngle(new Vector3(0, 0, 1), angle === 0 ? 0 : 1e-6);
    const moved = {position: east(los.position), heading: east(heading)};
    const track = Object.assign(Object.create(CNodeLOSTraverseConstantAltitude.prototype), {
        fps: 30, in: {LOS: {frames: 3, v: f => f === 2 ? moved : los, v0: los}, startDist: {v: () => 35000}},
    });
    track.recalculate();
    for (const [f, sample] of track.array.entries()) {
        expect(sample.bad).toBeFalsy();
        expect(sample.position.distanceTo(f === 2 ? east(target) : target)).toBeLessThan(.0001);
    }
});

test("an impossible altitude marks the finite fallback as bad in the live traverse", () => {
    const position = new Vector3(a + 1000, 0, 0);
    const los = [{position, heading: new Vector3(-1, 0, 0)}, {position, heading: new Vector3(0, 1, 0)}];
    const track = Object.assign(Object.create(CNodeLOSTraverseConstantAltitude.prototype), {
        fps: 30, in: {LOS: {frames: 2, v: f => los[f], v0: los[0]}, altitude: {v0: 0}},
    });
    track.recalculate();
    expect(track.array[0].bad).toBeFalsy();
    expect(track.array[1].position.distanceTo(position)).toBeCloseTo(1000, 5);
    expect(track.array[1].bad).toBe(true);
});

test("terrain fallback uses the ellipsoid normal at 45 degrees north", () => {
    const n = a / Math.sqrt(1 - (1 - b * b / (a * a)) / 2);
    const origin = new Vector3(n + 10, 0, n * b * b / (a * a) + 10).multiplyScalar(Math.SQRT1_2);
    const north = new Vector3(-1, 0, 1).normalize(), up = new Vector3(1, 0, 1).normalize();
    expect(raycastLocalGround(new Raycaster(origin, north))).toBeNull();
    const down = north.clone().addScaledVector(up, -Math.tan(depression)).normalize();
    const hit = raycastLocalGround(new Raycaster(origin, down));
    expect(hit.isTerrain).toBe(false);
    expect(hit.point.distanceTo(origin)).toBeCloseTo(3077.906612, 4);
    expect((hit.point.x / a) ** 2 + (hit.point.z / b) ** 2).toBeCloseTo(1, 13);
});

test("terrain fallback uses active spherical radii and rejects a far exit from inside", () => {
    Globals.equatorRadius = Globals.polarRadius = 6371000;
    const down = new Vector3(0, 0, -1);
    const hit = raycastLocalGround(new Raycaster(new Vector3(0, 0, 6371010), down));
    expect(hit.point.z).toBeCloseTo(6371000, 6);
    expect(raycastLocalGround(new Raycaster(new Vector3(0, 0, 6370990), down))).toBeNull();
});
