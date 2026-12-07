// The first grid's horizons on the graphics card: what can be tested where there is no card.
// The card itself is compared with computeHorizon on a real case by the bench (benchGpu.mjs and
// benchGpuDeno.mjs in the private probes), and in the browser.

import {createGeodesy} from "../src/skyline/SkylineGeodesy";
import {buildPatch, cameraOnGround, computeHorizon, createTerrain} from "../src/skyline/SkylineTerrain";
import {CAMERA_FLOATS, HORIZON_WGSL, MAX_SEGMENTS, createRingSource, packTerrain, writeCamera} from "../src/skyline/SkylineGpuHorizon";

const geodesy = createGeodesy();
const frame = geodesy.createFrame(37.2, -118.4, 0);
const radius = geodesy.meanRadiusAt(37.2);
// Hills on a coarse patch, and a finer patch over part of it, with a hole (NaN) in the finer.
const hills = (lat, lon) => 1200 + 400 * Math.sin(lat * 900) * Math.cos(lon * 700);
const coarse = buildPatch({frame, radius, e0: -20000, n0: -20000, e1: 20000, n1: 20000, cell: 400, heightAt: hills});
const fine = buildPatch({frame, radius, e0: -3000, n0: -3000, e1: 3000, n1: 3000, cell: 50, heightAt: hills});
fine.up[5] = NaN;
const terrain = createTerrain([coarse, fine], frame, radius);
const options = {azStartDeg: 0, azStepDeg: 1, count: 360, minDist: 20, maxDist: 30000, stepFactor: 2, rangeStep: 0.012, refractionK: 0.13};

/** A stand-in for createGpuHorizon: computeHorizon for each camera, in calls whose sizes are recorded. */
function standIn({failAt = Infinity, overflowEvery = 0} = {}) {
    const calls = [];
    return {
        calls,
        async rings(_cams, n, o, cameras) {
            calls.push(n);
            if (calls.length >= failAt) throw new Error("device lost");
            const el = new Float32Array(n * o.count).fill(7);       // 7: not a horizon
            const overflow = new Uint32Array(n);
            for (let k = 0; k < n; k++) {
                if (overflowEvery && k % overflowEvery === 0) { overflow[k] = 1; continue; }
                if (cameras[k]) el.set(computeHorizon(terrain, cameras[k], o).el, k * o.count);
            }
            return {el, overflow, ms: 400};
        },
    };
}

/** Places on a line across both patches. */
function placesOn(count) {
    const coords = new Float64Array(2 * count);
    for (let k = 0; k < count; k++) { coords[2 * k] = -4000 + 23 * k; coords[2 * k + 1] = 700 - 11 * k; }
    return coords;
}

describe("the terrain as the card reads it", () => {
    test("one record for each patch, finest first, with its posts in one array", () => {
        const {table, posts, patchCount} = packTerrain(terrain);
        expect(patchCount).toBe(2);
        const f = new Float32Array(table), u = new Uint32Array(table);
        // The finer patch is first, as computeHorizon reads them.
        expect(f[4]).toBe(50);
        expect(f[12 + 4]).toBe(400);
        expect(f[0]).toBeCloseTo(fine.e0, 2);
        expect(f[2]).toBeCloseTo(fine.eMax, 2);
        expect(f[5]).toBeCloseTo(1 / 50, 8);
        expect(u[7]).toBe(fine.nx);
        expect(u[8]).toBe(fine.ny);
        expect(u[9]).toBe(0);
        expect(u[12 + 9]).toBe(fine.nx * fine.ny);
        expect(posts.length).toBe(fine.nx * fine.ny + coarse.nx * coarse.ny);
        expect(posts[fine.nx * fine.ny + 3]).toBe(coarse.up[3]);
        // A missing height is a number far below any ground: WGSL has no reliable NaN.
        expect(posts[5]).toBeLessThan(-1e6);
    });

    test("a camera record holds the position and the three axes; no terrain is a camera that nobody reads", () => {
        const cams = new Float32Array(2 * CAMERA_FLOATS);
        const cam = cameraOnGround(terrain, 1000, -500, 2);
        writeCamera(cams, 0, cam);
        writeCamera(cams, 1, null);
        expect(cams[0]).toBe(Math.fround(1000));
        expect(cams[2]).toBe(Math.fround(cam.u));
        expect(Array.from(cams.subarray(9, 12))).toEqual(cam.up.map(Math.fround));
        expect(Array.from(cams.subarray(12, 24))).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    });

    test("the shader is the ray march of computeHorizon, with the limits set here", () => {
        expect(HORIZON_WGSL).toContain(`const MAX_SEG: u32 = ${MAX_SEGMENTS}u;`);
        expect(HORIZON_WGSL).toContain("@compute @workgroup_size(64)");
        // The same step and the same skip as the processor's march.
        expect(HORIZON_WGSL).toContain("t = t + max(t * P.rangeStep, cellStep);");
        expect(HORIZON_WGSL).toContain("skip = (best - slack) * t > maxRise;");
    });
});

describe("the horizons of a grid, in large calls", () => {
    test("gives each place its own horizon, whatever the calls and the batches asked for", async () => {
        const coords = placesOn(700);
        const gpu = standIn();
        const source = createRingSource({gpu, terrain, coords, heightAboveGround: 2, options});
        // Batches of 48, as the pool asks for them, and one of an odd size that spans two calls.
        const got = [];
        for (let offset = 0; offset < 700; offset += 48) got.push([offset, await source.take(offset, Math.min(48, 700 - offset))]);
        for (const [offset, el] of got) {
            for (const k of [offset, offset + 17, Math.min(699, offset + 47)]) {
                const cam = cameraOnGround(terrain, coords[2 * k], coords[2 * k + 1], 2);
                const want = computeHorizon(terrain, cam, options).el;
                const i = k - offset;
                expect(Array.from(el.subarray(i * 360, (i + 1) * 360))).toEqual(Array.from(want));
            }
        }
        // The first call is small; the next are sized from how long it took (400 ms here, so
        // they shrink to the least size); every place was asked for once.
        expect(gpu.calls[0]).toBe(256);
        expect(gpu.calls[1]).toBe(64);
        expect(gpu.calls.reduce((a, b) => a + b, 0)).toBe(700);
        expect(source.stats).toMatchObject({places: 700, overflow: 0, failed: null});
    });

    test("makes on the processor the horizon of a place whose rays crossed too many patches", async () => {
        const coords = placesOn(100);
        const source = createRingSource({gpu: standIn({overflowEvery: 10}), terrain, coords, heightAboveGround: 2, options});
        const el = await source.take(0, 100);
        const cam = cameraOnGround(terrain, coords[20], coords[21], 2);
        expect(Array.from(el.subarray(10 * 360, 11 * 360))).toEqual(Array.from(computeHorizon(terrain, cam, options).el));
        expect(source.stats.overflow).toBe(10);
    });

    test("answers null once the card fails, and says why", async () => {
        const coords = placesOn(700);
        const source = createRingSource({gpu: standIn({failAt: 2}), terrain, coords, heightAboveGround: 2, options});
        const first = await source.take(0, 48);
        expect(first).not.toBeNull();
        let after = first;
        for (let offset = 48; offset < 700 && after; offset += 48) after = await source.take(offset, 48);
        expect(after).toBeNull();
        expect(source.stats.failed).toBe("device lost");
        expect(await source.take(650, 10)).toBeNull();
    });
});
