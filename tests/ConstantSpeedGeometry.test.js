import {Ray, Sphere, Vector3} from "three";
import {setSit} from "../src/Globals";
import {CNodeLOSTraverseConstantSpeed} from "../src/nodes/CNodeLOSTraverseConstantSpeed";
import {raySphereRoots} from "../src/RaySphere";
import {intersectSphere2} from "../src/threeUtils";
import {traverseConstSpeed} from "../src/TraverseAnalysis";

jest.mock("../src/nodes/CNodeTrack", () => ({CNodeTrack: class {}}));
jest.mock("../src/threeExt", () => ({DebugArrowAB: jest.fn()}));
jest.mock("../src/LocalFrame", () => ({}));

const v = (...args) => new Vector3(...args);

function traverse({speed, wind = v(), airSpeed = true, fps = 30, simSpeed = 1, frames = 2,
    origin = v(6378137, 0, 0), heading = v(0, 1, 0), range = 1000, preferred}) {
    setSit({fps, simSpeed, frames, lat: 0, lon: 0});
    const drift = wind.clone().multiplyScalar(simSpeed / fps);
    const node = {
        fps, airSpeed,
        in: {
            LOS: {frames, v: () => ({position: origin, heading})},
            startDist: {v: () => range},
            speed: {v: () => speed},
            wind: {windVectorAt: () => drift},
            preferredDirection: preferred == null ? undefined : {v: () => preferred},
        },
    };
    CNodeLOSTraverseConstantSpeed.prototype.recalculate.call(node);

    // Replay the same measurements through the analysis tool in physical seconds.
    const repeat = vector => Array(frames).fill(vector.toArray()).flat();
    const {track, badFrames} = traverseConstSpeed({
        fps: fps / simSpeed, n: frames, S: repeat(origin), D: repeat(heading), W: repeat(drift),
    }, range, speed, {airSpeed});
    const end = node.array[frames - 1].position;
    expect(node.array.filter(row => row.bad)).toHaveLength(badFrames);
    if (preferred == null) {
        expect(v().fromArray(track, 3 * (frames - 1)).distanceTo(end)).toBeLessThan(1e-6);
    }
    return {motion: end.clone().sub(node.array[0].position), badFrames};
}

test.each([
    [50, -47, 3],
    [0.5, 20, 20.5],
    [0, 20, 20],
    [-0.5, 20, 19.5],
    [-5, -12, -17],
])("airspeed %s with along-track wind %s gives ground speed %s", (speed, wind, ground) => {
    const {motion, badFrames} = traverse({speed, wind: v(0, wind, 0), simSpeed: 2});
    expect(badFrames).toBe(0);
    expect(motion.y * 15).toBeCloseTo(ground, 8);
    expect(Math.abs(motion.y * 15 - wind)).toBeCloseTo(Math.abs(speed), 8);
});

test("a crosswind at the airspeed limit gives one feasible hit, beyond it flags the closest approach", () => {
    const wind = v(0, 20, 15);
    expect(traverse({speed: 15, wind}).badFrames).toBe(0);
    const {motion, badFrames} = traverse({speed: 14, wind});
    expect(badFrames).toBe(1);
    expect(motion.y * 30).toBeCloseTo(20, 8);
});

test.each([0.5, 1])("small ground steps at %s m/s survive oblique ECEF coordinates", speed => {
    const {motion, badFrames} = traverse({speed, airSpeed: false, wind: v(0, 99, 0), frames: 301,
        origin: v(1, 1, 1).setLength(6379137), heading: v(-1, 1, 0).normalize()});
    expect(badFrames).toBe(0);
    expect(motion.length()).toBeCloseTo(10 * speed, 5);
});

test("an observer inside the step sphere has only a forward exit", () => {
    const {motion, badFrames} = traverse({speed: 100, range: 1, airSpeed: false});
    expect(badFrames).toBe(0);
    expect(motion.y).toBeCloseTo(100 / 30, 8);
});

test("the preferred compass heading can select the approaching root", () => {
    const {motion} = traverse({speed: 30, preferred: 270});
    expect(motion.y).toBeCloseTo(-1, 8);
});

test.each([
    {speed: 0, airSpeed: false, hidden: [0, 1, 0], ranges: [1000, 1000, 1000]},
    {speed: 10, airSpeed: false, hidden: [0, 1, 0, 0], ranges: [1000, 1010, 1020, 1030]},
    // Three seconds in the air at -10 m/s and wind drift of +2, +3 and +4 m.
    {speed: -10, airSpeed: true, hidden: [1, 0, 1, 1, 0, 0, 1],
        ranges: [1000, 1000, 993, 986, 979, 974, 974]},
    {speed: 10, airSpeed: true, hidden: [1, 1, 1], ranges: null},
])("measured anchors survive masked frames at $speed m/s, airspeed $airSpeed", ({speed, airSpeed, hidden, ranges}) => {
    const frames = hidden.length;
    setSit({fps: 2, simSpeed: 2, frames, lat: 0, lon: 0});
    const position = v(6378137, 0, 0);
    const bearing = v(0, 1, 1).normalize();
    const ray = f => ({position, heading: hidden[f] ? v(0, 0, 1) : bearing, unobserved: !!hidden[f]});
    const windVectorAt = f => bearing.clone().multiplyScalar(f);
    const node = {fps: 2, airSpeed, in: {LOS: {frames, v: ray}, startDist: {v: () => 1000},
        speed: {v: () => speed}, wind: {windVectorAt}}};
    CNodeLOSTraverseConstantSpeed.prototype.recalculate.call(node);
    const xyz = fn => hidden.flatMap((_, f) => fn(f).toArray());
    const {track, badFrames} = traverseConstSpeed({fps: 1, n: frames, unobserved: hidden,
        S: xyz(() => position), D: xyz(f => ray(f).heading), W: xyz(windVectorAt)}, 1000, speed, {airSpeed});
    expect(badFrames).toBe(ranges ? 0 : frames);
    for (const [f, result] of node.array.entries()) {
        expect(!!result.bad).toBe(!ranges);
        const expected = position.clone().addScaledVector(bearing, ranges?.[f] ?? 0);
        expect(result.position.distanceTo(expected)).toBeLessThan(1e-8);
        expect(v().fromArray(track, 3 * f).distanceTo(expected)).toBeLessThan(1e-8);
    }
});

test("a single forward hit updates both outputs, and a backward hit always misses", () => {
    const sphere = new Sphere(v(), 1);
    const ray = new Ray(v(), v(2, 0, 0));
    const a = v(), b = v();
    expect(intersectSphere2(ray, sphere, a, b)).toBe(true);
    expect(a).toEqual(v(1, 0, 0));
    expect(b).toEqual(a);
    ray.origin.set(-2, 1, 0);
    expect(intersectSphere2(ray, sphere, a, b)).toBe(true);
    expect(a).toEqual(v(0, 1, 0));
    expect(b).toEqual(a);
    ray.origin.set(2, 0, 0);
    expect(intersectSphere2(ray, sphere)).toBe(false);
    const roots = {};
    for (const [x, count] of [[2, 2], [0, 1], [-2, 0]]) {
        expect(raySphereRoots(x, 0, 0, 1, 0, 0, 1, roots)).toBe(count > 0);
        expect(roots.count).toBe(count);
    }
});
