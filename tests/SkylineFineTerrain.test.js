// The last check of a Skyline match on a finer survey of the ground (lidar): the tiles made
// from a survey grid, the store and plan methods the check uses, and stage 4 of solveSkyline
// with a stand-in survey.
import {rasterHeight, rasterTile, squaresOver, tileGridBox} from "../src/skyline/SkylineFineTerrain";
import {SkylineTileStore} from "../src/skyline/SkylineTiles";
import {cameraOnGround, computeHorizon, horizonAt} from "../src/skyline/SkylineTerrain";
import {focalFromVFOV, pixelToAzEl, placeInSlots, solveSkyline} from "../src/skyline/SkylineSolve";
import {createFixturePlan, createFixtureStore, groundHeight, mercator} from "./skylineFixtures";

const DEG = Math.PI / 180;

/** A raster over a plane, h = 100 + 0.5 e - 0.25 n, on a grid of `metres`. */
function planeRaster(ox, oy, w, h, metres = 1) {
    const data = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            const e = ox + (i + 0.5) * metres, n = oy - (j + 0.5) * metres;
            data[j * w + i] = 100 + 0.5 * e - 0.25 * n;
        }
    }
    return {ox, oy, metres, w, h, data};
}
const plane = (e, n) => 100 + 0.5 * e - 0.25 * n;

describe("survey grids", () => {
    test("the squares that a box touches", () => {
        const got = squaresOver({e0: 1500, e1: 2500, n0: -10, n1: 990}, 1000).map((s) => s.join(","));
        expect(got.sort()).toEqual(["1000,-1000", "1000,0", "2000,-1000", "2000,0"]);
        // A pad reaches the squares next to an edge.
        expect(squaresOver({e0: 1000, e1: 1999, n0: 0, n1: 999}, 1000, 2).length).toBe(9);
    });

    test("heights between the posts are bilinear, and two rasters side by side leave no gap", () => {
        const west = planeRaster(0, 100, 100, 100), east = planeRaster(100, 100, 100, 100);
        for (const [e, n] of [[10.3, 40.7], [150.25, 1.6]]) {
            expect(rasterHeight([west, east], e, n)).toBeCloseTo(plane(e, n), 3);
        }
        // Within half a post of the seam a raster reads its own edge post: no gap, and an
        // error of at most half a post of slope (0.25 m here).
        for (const [e, n] of [[99.8, 50], [100.1, 50]]) {
            expect(Math.abs(rasterHeight([west, east], e, n) - plane(e, n))).toBeLessThan(0.26);
        }
        expect(rasterHeight([west], 150, 50)).toBeNaN();
        // A void post (the service's marker is -3.4e38) gives no height near it.
        west.data[50 * 100 + 50] = -3.4e38;
        expect(rasterHeight([west], 50.5, 49.5)).toBeNaN();
        expect(rasterHeight([west], 20, 20)).toBeCloseTo(plane(20, 20), 3);
    });

    test("a tile is made from the grid places of its corners, with pixels as areas", () => {
        // A made-up map whose tile (0, 0, 0) is the grid box e 0..100, n -100..0.
        const projection = {tile2Lon: (x) => x * 100, tile2Lat: (y) => -y * 100};
        const toGrid = (lon, lat) => [lon, lat];
        const box = tileGridBox(projection, 0, 0, 0, toGrid);
        expect([box.e0, box.e1, box.n0, box.n1].map((v) => v + 0)).toEqual([0, 100, -100, 0]);
        const raster = planeRaster(0, 0, 100, 100);
        const data = rasterTile(box, [raster], 64);
        for (const [i, j] of [[0, 0], [63, 0], [31, 40], [63, 63]]) {
            const e = (i + 0.5) / 64 * 100, n = -(j + 0.5) / 64 * 100;
            expect(data[j * 64 + i]).toBeCloseTo(plane(e, n), 3);
        }
        // Not made where any pixel has no survey: the other tiles answer there.
        raster.data[10 * 100 + 70] = NaN;
        expect(rasterTile(box, [raster], 64)).toBeNull();
        expect(rasterTile(box, [planeRaster(500, 0, 100, 100)], 64)).toBeNull();
    });
});

describe("the store and the plan take survey tiles", () => {
    test("a tile taken out of the store is as if it had never been loaded", () => {
        const store = new SkylineTileStore({projection: mercator, minZoom: 0, maxZoom: 14, loadTile: async () => null});
        const flat = (h) => ({width: 2, height: 2, data: new Float32Array(4).fill(h)});
        const coarse = store.tileAt(37.2, -118.4, 10), fine = store.tileAt(37.2, -118.4, 16);
        store.add(10, coarse.x, coarse.y, flat(100));
        store.add(16, fine.x, fine.y, flat(200));
        expect(store.heightAt(37.2, -118.4)).toBe(200);
        expect(store.remove(16, fine.x, fine.y)).toBe(true);
        expect(store.remove(16, fine.x, fine.y)).toBe(false);
        expect(store.has(16, fine.x, fine.y)).toBe(false);
        expect(store.zooms).toEqual([10]);
        expect(store.heightAt(37.2, -118.4)).toBe(100);
    });

    test("a survey tile in place of a tile the terrain already has is used", async () => {
        const store = createFixtureStore();
        const plan = createFixturePlan(store);
        const ids = plan.tilesNear(0, 0, 50, 14);
        await store.ensure(ids);
        expect(plan.useTiles(ids)).toBe(ids.length);
        const before = cameraOnGround(plan.terrain, 0, 0, 0).groundUp;
        for (const id of ids) {
            store.add(id.z, id.x, id.y, {width: 256, height: 256, data: new Float32Array(256 * 256).fill(store.heightAt(37.2, -118.4) + 300)});
        }
        expect(plan.useTiles(ids)).toBe(ids.length);
        expect(cameraOnGround(plan.terrain, 0, 0, 0).groundUp - before).toBeGreaterThan(250);
    });

    test("survey tiles do not change a terrain made before them", async () => {
        // Answers that were not fitted on the survey are described on the terrain from
        // before it, so not one number of that terrain may change: not even the margin of a
        // patch next to a survey tile, which is read again with the survey under it.
        const store = createFixtureStore();
        const plan = createFixturePlan(store);
        const ids = plan.tilesNear(0, 0, 1500, 14);
        await store.ensure(ids);
        plan.useTiles(ids);
        const old = plan.terrain;
        const copies = old.patches.map((p) => Float32Array.from(p.up));
        const groundBefore = cameraOnGround(old, 0, 0, 0).groundUp;
        const centre = plan.tilesNear(0, 0, 1, 14);
        expect(centre.length).toBe(1);
        const [id] = centre;
        store.add(id.z, id.x, id.y, {width: 256, height: 256, data: new Float32Array(256 * 256).fill(store.heightAt(37.2, -118.4) + 300)});
        expect(plan.useTiles(centre)).toBe(1);
        // The old one is as it was.
        let changed = 0;
        old.patches.forEach((p, k) => {
            for (let i = 0; i < p.up.length; i++) {
                const a = p.up[i], b = copies[k][i];
                if (a !== b && (a === a || b === b)) changed++;
            }
        });
        expect(changed).toBe(0);
        expect(cameraOnGround(old, 0, 0, 0).groundUp).toBe(groundBefore);
        // The new terrain has the survey, and the patches next to it were read again into
        // new ones.
        expect(cameraOnGround(plan.terrain, 0, 0, 0).groundUp - groundBefore).toBeGreaterThan(250);
        expect(plan.terrain.patches.filter((p) => !old.patches.includes(p)).length).toBeGreaterThan(1);
    });
});

describe("stage 4: the answers fitted again on a survey", () => {
    const W = 1280, H = 720;
    const store = createFixtureStore();
    const truth = {east: 0, north: 0, heightAboveGround: 30, azDeg: 200, elDeg: 2, rollDeg: 0, vfovDeg: 50};

    /** The skyline that the true camera sees, as the solver tests make it. */
    async function skyline() {
        const plan = createFixturePlan(store);
        const terrain = await plan.prepare({
            cameras: [{east: 0, north: 0}], heightAboveGround: 30, anglePerPixel: (truth.vfovDeg / H) * DEG, heightAccuracy: 1,
        });
        const cam = cameraOnGround(terrain, 0, 0, 30);
        const profile = computeHorizon(terrain, cam, {azStartDeg: truth.azDeg - 45, azStepDeg: 0.02, count: 4501, minDist: 100});
        const f = focalFromVFOV(truth.vfovDeg, H);
        const n = 400, x = new Float32Array(n), y = new Float32Array(n), azel = [0, 0];
        for (let i = 0; i < n; i++) {
            x[i] = (i + 0.5) * W / n;
            let row = H / 2;
            for (let pass = 0; pass < 12; pass++) {
                pixelToAzEl(truth, W, H, x[i], row, azel);
                row += (azel[1] - horizonAt(profile, azel[0])) * f;
            }
            y[i] = row;
        }
        return {width: W, height: H, x, y, weight: new Float32Array(n).fill(1), validColumns: n, coverage: 1, precision: 1, work: {scale: W / n}};
    }

    /**
     * A stand-in survey: the made-up ground itself, sampled at the level asked for. `skipZoom`
     * leaves out every tile of one level, as a server that stopped answering would; `lift`
     * raises its ground, so that a height read from it is plain to see.
     */
    function survey({covers = true, skipZoom = -1, lift = 0} = {}) {
        const calls = {load: [], release: 0, ids: []};
        let placed = [];
        return {
            calls,
            name: "test survey",
            covers: () => covers,
            async load({groups}) {
                calls.load.push(groups.map((g) => g.tiles.length));
                const out = {tiles: [], groups: [], stats: {requests: 1}, reason: null};
                for (const group of groups) {
                    let count = 0;
                    for (const id of group.tiles) {
                        if (id.z === skipZoom) continue;
                        count++;
                        const data = new Float32Array(64 * 64);
                        const west = mercator.tile2Lon(id.x, id.z), east = mercator.tile2Lon(id.x + 1, id.z);
                        const north = mercator.tile2Lat(id.y, id.z), south = mercator.tile2Lat(id.y + 1, id.z);
                        for (let j = 0; j < 64; j++) {
                            for (let i = 0; i < 64; i++) {
                                data[j * 64 + i] = lift + groundHeight(north + (south - north) * (j + 0.5) / 64, west + (east - west) * (i + 0.5) / 64);
                            }
                        }
                        placed.push({id, before: store.get(id.z, id.x, id.y)});
                        calls.ids.push(id);
                        store.add(id.z, id.x, id.y, {width: 64, height: 64, data});
                        out.tiles.push(id);
                    }
                    out.groups.push({tiles: count});
                }
                return out;
            },
            release() {
                calls.release++;
                for (const {id, before} of placed.reverse()) {
                    store.remove(id.z, id.x, id.y);
                    if (before) store.add(id.z, id.x, id.y, before);
                }
                placed = [];
            },
        };
    }

    const run = async (fineTerrain, options = {}) => solveSkyline({
        skyline: await skyline(), plan: createFixturePlan(store), radius: 2000, heightAboveGround: 30,
        prior: {azDeg: 0, elDeg: 0, rollDeg: 0, vfovDeg: 45},
        free: {position: false, fov: true, roll: false}, fovRange: 2,
        options: {gridAcross: 9, finalists: 2, fineMaxZoom: 15, fineMinZoom: 15, ...options}, fineTerrain,
    });
    // The same match with no survey, made once. A match fills the store with the tiles that it
    // needs, and the first match in a store that is still empty differs from the later ones in
    // the last digits (the tiles come in another order); so the store is filled first.
    let onTiles = null;
    const withoutSurvey = async () => (onTiles ??= (await run(undefined), await run(undefined)));
    /** An answer that was not fitted on the survey is the answer on the tiles, in every part. */
    function expectTheTileAnswer(result, tiles) {
        expect(result.fineCheck).toBeNull();
        expect(result.cost).toBeCloseTo(tiles.cost, 6);
        expect(result.groundHeight).toBeCloseTo(tiles.groundHeight, 3);
        expect(result.height).toBeCloseTo(tiles.height, 3);
        expect(result.horizon.y.length).toBe(tiles.horizon.y.length);
        let worst = 0;
        for (let k = 0; k < tiles.horizon.y.length; k++) worst = Math.max(worst, Math.abs(result.horizon.y[k] - tiles.horizon.y[k]));
        expect(worst).toBeLessThan(1e-6);
    }

    test("fits the answer again on the survey, says so, and leaves the store as it was", async () => {
        const source = survey();
        const result = await run(source);
        expect(result.ok).toBe(true);
        expect(Math.abs(((result.azDeg - truth.azDeg + 540) % 360) - 180)).toBeLessThan(0.15);
        // The ground under the camera, then the crests of its skyline.
        expect(source.calls.load.length).toBe(1);
        expect(source.calls.load[0][0]).toBeGreaterThan(4);
        const fine = result.stats.fine;
        expect(fine).toMatchObject({source: "test survey", reason: null, requests: 1});
        expect(fine.checked).toBeGreaterThanOrEqual(1);
        expect(fine.refitted).toBe(fine.checked);
        expect(fine.tiles).toBeGreaterThan(4);
        expect(result.fineCheck.costBefore).toBeGreaterThan(0);
        expect(result.fineCheck.tiles).toBeGreaterThan(4);
        // The survey is the same ground, more finely: the fit is as good as before.
        expect(result.cost).toBeLessThan(result.fineCheck.costBefore + 0.05);
        expect(source.calls.release).toBe(1);
        // No survey tile is left in the store, and a tile of the store's own that one
        // replaced is back.
        expect(source.calls.ids.length).toBeGreaterThan(4);
        expect(source.calls.ids.every((id) => store.get(id.z, id.x, id.y)?.width !== 64)).toBe(true);
        expect(store.zooms[0]).toBeLessThanOrEqual(14);
    }, 120000);

    test("an answer whose crests the survey did not give is not fitted on part of it", async () => {
        // The camera's ground is one level below the finest (14 here); the crests are at 15.
        // The survey is 40 m higher than the tiles: any of its heights in the answer shows.
        const tiles = await withoutSurvey();
        const source = survey({skipZoom: 15, lift: 40});
        const result = await run(source);
        expect(result.ok).toBe(true);
        expect(source.calls.load.length).toBe(1);
        expect(source.calls.ids.length).toBeGreaterThan(0);
        expect(result.stats.fine).toMatchObject({checked: 1, refitted: 0, partial: 1, far: 0});
        expect(result.stats.fine.reason).toMatch(/less than 95%/);
        // Its ground, its height and the horizon drawn for it are those of the tiles.
        expectTheTileAnswer(result, tiles);
        expect(source.calls.release).toBe(1);
    }, 120000);

    test("an answer that got none of the survey (the limit on the tiles) is counted", async () => {
        const tiles = await withoutSurvey();
        const source = survey({lift: 40});
        const result = await run(source, {fineMaxTiles: 0});
        expect(result.ok).toBe(true);
        expect(source.calls.ids.length).toBe(0);
        expect(result.stats.fine).toMatchObject({checked: 1, refitted: 0, partial: 1, tiles: 0});
        expect(result.stats.fine.reason).toMatch(/less than 95%/);
        expectTheTileAnswer(result, tiles);
    }, 120000);

    test("only the answers fitted on the survey change places, and only among themselves", () => {
        const ranked = ["tiles A", "survey B", "tiles C", "survey D"];
        // On the survey D is better than B: they swap, and A and C stay where they were.
        expect(placeInSlots(ranked, [1, 3], ["survey D", "survey B"])).toEqual(["tiles A", "survey D", "tiles C", "survey B"]);
        // Two that became one answer leave one place.
        expect(placeInSlots(ranked, [3, 1], ["survey B"])).toEqual(["tiles A", "survey B", "tiles C"]);
        expect(placeInSlots(ranked, [], [])).toEqual(ranked);
    });

    test("an answer the survey does not cover keeps its score from the tiles", async () => {
        const source = survey({covers: false});
        const result = await run(source);
        expect(result.ok).toBe(true);
        expect(source.calls.load.length).toBe(0);
        expect(result.stats.fine).toMatchObject({checked: 0, refitted: 0, tiles: 0});
        expect(result.stats.fine.reason).toMatch(/survey/);
        expect(result.fineCheck).toBeNull();
        expect(source.calls.release).toBe(1);
        // Without a survey there is no stage 4.
        expect((await run(undefined)).stats.fine).toBeNull();
    }, 120000);
});
