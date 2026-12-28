/** @jest-environment jsdom */
jest.mock("three/addons/lines/LineMaterial.js", () => ({LineMaterial: class {}}), {virtual: true});
jest.mock("three/addons/lines/LineGeometry.js", () => ({LineGeometry: class {}}), {virtual: true});
jest.mock("three/addons/lines/Line2.js", () => ({Line2: class {}}), {virtual: true});
import {Vector3} from "three";
import {planetTimeHypothesis} from "../src/AnalyzeTraverse";
import {getGeocentricBodyDirectionECEF} from "../src/CelestialMath";
import {runTraverseBattery} from "../src/TraverseBattery";
import {setNodeMan} from "../src/Globals";
import {applyRefractionECI, refractionOptsFromUniforms, refractionUniforms} from "../src/atmosphere/refraction";

function scenario(base, target, refract = false) {
    const heading = getGeocentricBodyDirectionECEF("Venus", new Date(target));
    const position = new Vector3(6379137, 0, 0);
    refractionUniforms.uRefractionEnabled.value = refract ? 1 : 0;
    if (refract) {
        const original = heading.clone();
        applyRefractionECI(heading, position.clone().normalize(), refractionOptsFromUniforms());
        expect(heading.angleTo(original)).toBeGreaterThan(1e-5);
    }
    const n = 11, frame0 = 15, fps = 10;
    const enu = [heading.y, heading.z, heading.x];
    return {
        originLat: 0, originLon: 0,
        clipStartMs: Date.parse(base) - (frame0 + 5) * 1000 / fps,
        dataset: {n, frame0, fps, S: new Float64Array(n * 3), W: new Float64Array(n * 3),
            D: Float64Array.from({length: n * 3}, (_, i) => enu[i % 3])},
        losNode: {v: () => ({position, heading})},
    };
}

beforeAll(() => {
    setNodeMan({get: id => id === "lookCamera" ? {camera: {fov: 40}} : null});
});

function search(args, progress) {
    return runTraverseBattery({
        dataset: args.dataset, ranges: [1000, 4000], anchorDist: 2000, speedTarget: 25,
        units: {plan: []}, // Skip unrelated motion fits.
        buildHypotheses: async () => [await planetTimeHypothesis(args, progress)],
    });
}

test.each([
    ["2026-04-10T00:00:00Z", "2026-04-10T00:30:00.000Z", false],
    ["2026-07-10T00:00:00Z", "2026-07-10T00:30:00.000Z", false],
    ["2026-04-10T00:00:00Z", "2026-06-18T17:42:53.241Z", true],
])("recover the model's Venus direction from midpoint %s for %s", async (base, target, refract) => {
    const progress = jest.fn();
    const {hypotheses: [result]} = await search(scenario(base, target, refract), progress);
    expect(result.params).toMatchObject({object: "Venus", timeUTC: target, sampleHours: 6, refinementMs: 1});
    expect(result.errDeg).toBeLessThan(1e-7);
    expect(result.track).toHaveLength(33);
    expect(result.notes).toContain("1 ms grid");
    expect(progress).toHaveBeenLastCalledWith(1);
}, 30000);

test("the search yields to a cancellation request before the next planet", async () => {
    const args = scenario("2026-04-10T00:00:00Z", "2026-04-10T00:30:00.000Z");
    await expect(search(args, async fraction => {
        if (fraction > 0 && fraction < .2) throw new Error("cancelled");
    })).rejects.toThrow("cancelled");
});
