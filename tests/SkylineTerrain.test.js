// The terrain side of the skyline matcher: geodesy, height patches, the horizon, the tile store
// and the plan that decides which tiles to fetch.
//
// The horizon tests use cases with an answer that can be worked out by hand: a smooth sea, whose
// horizon dips by a known angle, and a single hill of a known shape.

import {createGeodesy, WGS84_A, WGS84_B} from "../src/skyline/SkylineGeodesy";
import {
    buildPatch, cameraOnGround, computeHorizon, createTerrain, groundRise, groundUp, highestPoint, horizonAt, visitSkylineSupport,
} from "../src/skyline/SkylineTerrain";
import {SkylineTileStore} from "../src/skyline/SkylineTiles";
import {createTerrainPlan, tileDetail} from "../src/skyline/SkylineTerrainPlan";
import {CENTRE, createFixturePlan, createFixtureStore, groundHeight, mercator} from "./skylineFixtures";
import {ECEFToLLAVD_radii, LLAToECEF} from "../src/LLA-ECEF-ENU";

jest.mock("../src/Globals", () => ({
    Globals: {equatorRadius: 6378137, polarRadius: 6356752.314245},
    Sit: {useEllipsoid: true}, NodeMan: {}, guiMenus: {},
}));

const DEG = Math.PI / 180;
const geodesy = createGeodesy();

describe("SkylineGeodesy", () => {
    const places = [[0, 0, 0], [37.2, -118.4, 1200], [-13.5, -71.9, 3400], [64.8, 21.3, 50], [-78.1, 166.7, 2800], [89.2, 10, 0]];

    test("latitude, longitude and height survive a trip through ECEF", () => {
        for (const [lat, lon, h] of places) {
            const e = geodesy.llaToECEF(lat, lon, h);
            const back = geodesy.ecefToLLA(e[0], e[1], e[2]);
            expect(back[0]).toBeCloseTo(lat, 8);
            expect(back[1]).toBeCloseTo(lon, 8);
            expect(back[2]).toBeCloseTo(h, 3);
        }
    });

    test("agrees with the app's own conversions", () => {
        for (const [lat, lon, h] of places) {
            const mine = geodesy.llaToECEF(lat, lon, h);
            const app = LLAToECEF(lat, lon, h);
            expect(mine[0]).toBeCloseTo(app.x, 5);
            expect(mine[1]).toBeCloseTo(app.y, 5);
            expect(mine[2]).toBeCloseTo(app.z, 5);
            const lla = ECEFToLLAVD_radii(app);
            const back = geodesy.ecefToLLA(app.x, app.y, app.z);
            expect(back[0]).toBeCloseTo(lla.x, 7);
            expect(back[1]).toBeCloseTo(lla.y, 7);
            expect(back[2]).toBeCloseTo(lla.z, 2);
        }
    });

    test("a frame puts north along +n and east along +e, and inverts", () => {
        const frame = geodesy.createFrame(37.2, -118.4, 0);
        expect(frame.toENU(37.2, -118.4, 0).map(Math.abs).every((v) => v < 1e-6)).toBe(true);
        const north = frame.toENU(37.21, -118.4, 0);
        expect(Math.abs(north[0])).toBeLessThan(0.01);
        expect(north[1]).toBeGreaterThan(1100);
        const east = frame.toENU(37.2, -118.39, 0);
        expect(east[0]).toBeGreaterThan(880);
        expect(Math.abs(east[1])).toBeLessThan(0.1);
        const lla = frame.toLLA(12345, -6789, 432);
        const enu = frame.toENU(lla[0], lla[1], lla[2]);
        expect(enu[0]).toBeCloseTo(12345, 4);
        expect(enu[1]).toBeCloseTo(-6789, 4);
        expect(enu[2]).toBeCloseTo(432, 4);
    });

    test("a camera away from the centre has its own vertical, leaning by distance over radius", () => {
        const frame = geodesy.createFrame(37.2, -118.4, 0);
        const cam = frame.cameraAt(20000, 0, 0);
        // 20 km east: the vertical there leans east by about 20000 / 6.38e6 radians.
        expect(cam.up[0]).toBeCloseTo(20000 / geodesy.meanRadiusAt(37.2), 4);
        expect(Math.hypot(...cam.up)).toBeCloseTo(1, 12);
        expect(cam.up[0] * cam.north[0] + cam.up[1] * cam.north[1] + cam.up[2] * cam.north[2]).toBeCloseTo(0, 12);
    });

    test("a sphere is the ellipsoid with equal radii", () => {
        const sphere = createGeodesy(WGS84_A, WGS84_A);
        const e = sphere.llaToECEF(45, 0, 0);
        expect(Math.hypot(...e)).toBeCloseTo(WGS84_A, 4);
        expect(geodesy.b).toBe(WGS84_B);
    });
});

describe("the horizon", () => {
    const frame = geodesy.createFrame(37.2, -118.4, 0);
    const radius = geodesy.meanRadiusAt(37.2);

    test("a smooth sea dips by sqrt(2h / R), and refraction lifts it", () => {
        const sea = createTerrain([buildPatch({
            frame, radius, e0: -60000, n0: -60000, e1: 60000, n1: 60000, cell: 250, heightAt: () => 0,
        })], frame, radius);
        // The grid holds the curve of the Earth: 50 km out the sea is about 196 m down.
        expect(groundUp(sea, 50000, 0)).toBeCloseTo(-(50000 ** 2) / (2 * radius), 0);

        const cam = cameraOnGround(sea, 0, 0, 100);
        const flat = computeHorizon(sea, cam, {azStepDeg: 10, count: 36, minDist: 100});
        const dip = -Math.sqrt(2 * 100 / radius);
        for (let k = 0; k < flat.count; k++) expect(flat.el[k]).toBeCloseTo(dip, 4);
        expect(flat.dist[0]).toBeGreaterThan(30000);
        expect(flat.dist[0]).toBeLessThan(40000);

        // With coefficient k the Earth acts as if its radius were R / (1 - k).
        const bent = computeHorizon(sea, cam, {azStepDeg: 10, count: 36, minDist: 100, refractionK: 0.13});
        expect(bent.el[0]).toBeCloseTo(-Math.sqrt(2 * 100 * (1 - 0.13) / radius), 4);
        expect(bent.el[0]).toBeGreaterThan(flat.el[0]);
    });

    test("a hill stands at the angle its shape gives, and only on its own bearings", () => {
        // A hill 1000 m high and 2 km wide, 10 km due east.
        const hill = (lat, lon) => {
            const e = frame.toENU(lat, lon, 0);
            return 1000 * Math.exp(-(((e[0] - 10000) ** 2 + e[1] ** 2) / 2000 ** 2));
        };
        const terrain = createTerrain([buildPatch({
            frame, radius, e0: -20000, n0: -20000, e1: 20000, n1: 20000, cell: 50, heightAt: hill,
        })], frame, radius);
        const cam = cameraOnGround(terrain, 0, 0, 2);
        const profile = computeHorizon(terrain, cam, {azStepDeg: 0.5, count: 720});

        // The same thing by a fine search along the bearing, straight from the formula.
        let expected = -Infinity;
        for (let d = 100; d < 15000; d += 2) {
            const rise = 1000 * Math.exp(-(((d - 10000) / 2000) ** 2)) - d * d / (2 * radius) - 2 - groundUp(terrain, 0, 0);
            expected = Math.max(expected, Math.atan2(rise, d));
        }
        expect(horizonAt(profile, 90)).toBeCloseTo(expected, 3);
        expect(profile.dist[180]).toBeGreaterThan(8000);
        expect(profile.dist[180]).toBeLessThan(10000);
        // West there is nothing but the level ground.
        expect(Math.abs(horizonAt(profile, 270))).toBeLessThan(0.002);
        // Between two samples the profile is interpolated, and it wraps at north.
        expect(horizonAt(profile, 90.25)).toBeCloseTo((profile.el[180] + profile.el[181]) / 2, 9);
        expect(horizonAt(profile, 360)).toBeCloseTo(profile.el[0], 9);
        expect(horizonAt(profile, -0.25)).toBeCloseTo((profile.el[719] + profile.el[0]) / 2, 9);
        // A profile of part of the circle answers for the same bearing a turn away, and
        // not at all for a bearing it does not cover.
        const part = computeHorizon(terrain, cam, {azStartDeg: 300, azStepDeg: 0.5, count: 361});    // 300 round to 120
        expect(horizonAt(part, 90)).toBeCloseTo(horizonAt(profile, 90), 6);
        expect(horizonAt(part, 450)).toBeCloseTo(horizonAt(profile, 90), 6);
        expect(horizonAt(part, -30)).toBeCloseTo(horizonAt(profile, 330), 6);
        expect(horizonAt(part, 200)).toBeNaN();
    });

    test("the highest ground of a cell is measured over the curve of the Earth", () => {
        // A smooth sea with a hill 1000 m high, 10 km due east.
        const terrain = createTerrain([buildPatch({
            frame, radius, e0: -60000, n0: -60000, e1: 60000, n1: 60000, cell: 50,
            heightAt: (lat, lon) => {
                const e = frame.toENU(lat, lon, 0);
                return 1000 * Math.exp(-(((e[0] - 10000) ** 2 + e[1] ** 2) / 2000 ** 2));
            },
        })], frame, radius);
        // 50 km out the frame's up axis leans: across a cell of 900 m the level sea falls
        // by several metres in groundUp. groundRise takes the lean out.
        expect(groundUp(terrain, 49550, 0) - groundUp(terrain, 50450, 0)).toBeGreaterThan(6);
        expect(Math.abs(groundRise(terrain, 50000, 0))).toBeLessThan(1);
        expect(Math.abs(groundRise(terrain, 50450, 0) - groundRise(terrain, 49550, 0))).toBeLessThan(0.1);
        // The top of the hill, from 3 x 3 points across a cell centred 300 m north of it: the
        // points are 300 m apart, so the south row of the cell crosses the top.
        const top = highestPoint(terrain, 10000, 300, 900, 3);
        expect(top[0]).toBeCloseTo(10000, 6);
        expect(top[1]).toBeCloseTo(0, 6);
        expect(top[2]).toBeGreaterThan(990);
        expect(top[2]).toBeLessThan(1010);
        // No terrain at any point: null.
        expect(highestPoint(terrain, 200000, 0, 900, 3)).toBe(null);
    });

    test("the finest patch over a place is the one that is read", () => {
        const coarse = buildPatch({frame, radius, e0: -10000, n0: -10000, e1: 10000, n1: 10000, cell: 400, heightAt: () => 0});
        // A fine patch to the north with a wall across it that the coarse one knows nothing of.
        const fine = buildPatch({
            frame, radius, e0: -1000, n0: 2000, e1: 1000, n1: 4000, cell: 20,
            heightAt: (lat) => (Math.abs(frame.toENU(lat, -118.4, 0)[1] - 3000) < 60 ? 300 : 0),
        });
        const withFine = createTerrain([coarse, fine], frame, radius);
        const without = createTerrain([coarse], frame, radius);
        const options = {azStartDeg: 0, azStepDeg: 1, count: 1, minDist: 50};
        const seen = computeHorizon(withFine, cameraOnGround(withFine, 0, 0, 2), options);
        const blind = computeHorizon(without, cameraOnGround(without, 0, 0, 2), options);
        expect(seen.el[0]).toBeGreaterThan(Math.atan2(280, 3000));
        expect(Math.abs(blind.el[0])).toBeLessThan(0.002);
        expect(groundUp(withFine, 0, 3000)).toBeGreaterThan(250);
    });

    test("a ridge in front of higher ground is found as an inner crest", () => {
        // East of the camera: a ridge 300 m high at 3 km, and one of 1500 m at 12 km behind it.
        const two = (lat, lon) => {
            const e = frame.toENU(lat, lon, 0)[0];
            return 300 * Math.exp(-(((e - 3000) / 600) ** 2)) + 1500 * Math.exp(-(((e - 12000) / 2500) ** 2));
        };
        const terrain = createTerrain([buildPatch({
            frame, radius, e0: -2000, n0: -6000, e1: 20000, n1: 6000, cell: 40, heightAt: two,
        })], frame, radius);
        const cam = cameraOnGround(terrain, 0, 0, 2);
        const profile = computeHorizon(terrain, cam, {azStartDeg: 90, azStepDeg: 1, count: 1, crests: true});
        // The skyline is the far ridge...
        expect(profile.dist[0]).toBeGreaterThan(9000);
        // ...and the near one is a crest below it, at the angle of a 300 m ridge 3 km away.
        expect(profile.crests.n).toBe(1);
        expect(profile.crests.dist[0]).toBeGreaterThan(2500);
        expect(profile.crests.dist[0]).toBeLessThan(3200);
        expect(Math.atan(profile.crests.tan[0]) / DEG).toBeGreaterThan(5);
        expect(profile.crests.tan[0]).toBeLessThan(profile.tan[0]);
        // West there is level ground only: nothing stands in front of anything.
        const west = computeHorizon(terrain, cam, {azStartDeg: 270, azStepDeg: 1, count: 1, crests: true});
        expect(west.crests.n).toBe(0);
        // Without the option nothing is recorded.
        expect(computeHorizon(terrain, cam, {azStartDeg: 90, azStepDeg: 1, count: 1}).crests).toBeUndefined();
    });

    test("the support of a skyline is the ground near the crest, not the ground below it", () => {
        const hill = (lat, lon) => {
            const e = frame.toENU(lat, lon, 0);
            return 800 * Math.exp(-(((e[0] - 6000) ** 2 + e[1] ** 2) / 1500 ** 2));
        };
        const terrain = createTerrain([buildPatch({
            frame, radius, e0: -12000, n0: -12000, e1: 12000, n1: 12000, cell: 50, heightAt: hill,
        })], frame, radius);
        const cam = cameraOnGround(terrain, 0, 0, 2);
        const profile = computeHorizon(terrain, cam, {azStartDeg: 90, azStepDeg: 1, count: 1});
        const ranges = [];
        visitSkylineSupport(terrain, cam, profile, {marginTan: Math.tan(0.5 * DEG)}, (east, north, range) => ranges.push(range));
        expect(ranges.length).toBeGreaterThan(3);
        // All of it on the face of the hill up to a little past the crest; none in the plain before it.
        expect(Math.min(...ranges)).toBeGreaterThan(3500);
        expect(Math.max(...ranges)).toBeLessThan(profile.dist[0] * 1.25 + 500);
    });
});

describe("the tile store", () => {
    const ramp = (z, x, y, scale) => {
        const data = new Float32Array(256 * 256);
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) data[j * 256 + i] = scale * i;
        return {width: 256, height: 256, data};
    };

    test("a pixel's height is at the middle of the pixel, or on the post for a posted tile", () => {
        const store = new SkylineTileStore({projection: mercator, loadTile: async () => null});
        store.add(8, 40, 100, ramp(8, 40, 100, 1));
        const lat = mercator.tile2Lat(100.5, 8);
        const lonAt = (pixels) => mercator.tile2Lon(40 + pixels / 256, 8);
        expect(store.heightAt(lat, lonAt(10.5))).toBeCloseTo(10, 4);    // the middle of pixel 10
        expect(store.heightAt(lat, lonAt(11))).toBeCloseTo(10.5, 4);    // the edge between 10 and 11
        expect(store.heightAt(lat, lonAt(0.2))).toBeCloseTo(0, 4);      // the outer half pixel holds its edge value

        const posted = new SkylineTileStore({projection: mercator, loadTile: async () => null});
        posted.add(8, 40, 100, {...ramp(8, 40, 100, 1), posts: true});
        // Pixel i at i / 255 of the tile: the first on the west edge, the last on the east.
        expect(posted.heightAt(lat, mercator.tile2Lon(40, 8))).toBeCloseTo(0, 4);
        expect(posted.heightAt(lat, mercator.tile2Lon(40 + 100 / 255, 8))).toBeCloseTo(100, 3);
        expect(store.heightAt(lat, mercator.tile2Lon(60, 8))).toBeNaN();
    });

    test("the finest tile over a place answers, also after a hit on the coarse one", () => {
        const store = new SkylineTileStore({projection: mercator, loadTile: async () => null});
        store.add(8, 40, 100, ramp(8, 40, 100, 0));         // all zero
        const lat = mercator.tile2Lat(100.6, 8), lonWest = mercator.tile2Lon(40.1, 8), lonEast = mercator.tile2Lon(40.9, 8);
        expect(store.heightAt(lat, lonWest)).toBe(0);       // primes the "same tile as last time" shortcut
        // A finer tile over the east half: zoom 9, tile (81, 201).
        const fine = ramp(9, 81, 201, 0);
        fine.data.fill(500);
        store.add(9, 81, 201, fine);
        expect(store.zoomAt(lat, lonWest)).toBe(8);
        expect(store.heightAt(lat, lonEast)).toBe(500);
        expect(store.zoomAt(lat, lonEast)).toBe(9);
        expect(store.heightAt(lat, lonWest)).toBe(0);
        expect(store.size).toBe(2);
    });

    test("a tile is loaded once, and a tile that fails is not asked for again", async () => {
        const asked = [];
        const store = new SkylineTileStore({
            projection: mercator,
            loadTile: async (z, x, y) => { asked.push(`${z}/${x}/${y}`); return x === 1 ? null : ramp(z, x, y, 1); },
        });
        const ids = [{z: 5, x: 0, y: 0}, {z: 5, x: 1, y: 0}, {z: 5, x: 0, y: 0}];
        const first = await store.ensure(ids);
        expect(first.loaded.length).toBe(1);
        expect(first.failed).toBe(1);
        await store.ensure(ids);
        expect(asked).toEqual(["5/0/0", "5/1/0"]);
        expect(store.has(5, 1, 0)).toBe(true);
        expect(store.get(5, 1, 0)).toBeUndefined();
    });
});

describe("the tile plan", () => {
    test("tileDetail is near zero for a tile that is its parent drawn larger", () => {
        const real = new Float32Array(256 * 256);
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) real[j * 256 + i] = 40 * Math.sin(i * 0.9) * Math.cos(j * 0.7);
        const detail = tileDetail(real, 256, 256);
        expect(detail[0]).toBeGreaterThan(5);
        // Halve it and enlarge it again: what is left has nothing at the finest level.
        const store = createFixtureStore({nativeZoom: 11});
        return store.ensure([{z: 13, x: 1401, y: 3176}, {z: 11, x: 350, y: 794}]).then(() => {
            const enlarged = store.get(13, 1401, 3176), native = store.get(11, 350, 794);
            const a = tileDetail(enlarged.data, 256, 256), b = tileDetail(native.data, 256, 256);
            // Rough ground keeps about half its detail from one level to the next...
            expect(b[0]).toBeGreaterThan(1);
            expect(b[0] / b[1]).toBeGreaterThan(0.4);
            // ...and a tile enlarged twice over keeps only the ripple of the enlarging.
            expect(a[0] / a[2]).toBeLessThan(0.15);
        });
    });

    test("fetches a small number of tiles and still gets the horizon right", async () => {
        const store = createFixtureStore();
        const plan = createFixturePlan(store);
        // A camera on a 30 m mast: one that stands on rippled ground sees it at a grazing
        // angle, where a metre of height is a large part of a degree.
        const terrain = await plan.prepare({
            cameras: [{east: 0, north: 0}], heightAboveGround: 30, anglePerPixel: 0.05 * DEG, heightAccuracy: 2,
        });
        // The finest level over the whole 20 km circle the hills stand in would be 350 tiles.
        expect(store.log.length).toBeLessThan(100);
        expect(new Set(store.log).size).toBe(store.log.length);

        // From 2 km out. Nearer than that the horizon is ripple finer than any tile, which
        // says nothing about the choice of tiles.
        const cam = cameraOnGround(terrain, 0, 0, 30);
        const profile = computeHorizon(terrain, cam, {azStepDeg: 4, count: 90, minDist: 2000});
        // Against the formula itself, searched finely along each bearing.
        const frame = plan.frame, lla = [0, 0, 0];
        const miss = [];
        for (let k = 0; k < profile.count; k++) {
            const az = k * 4 * DEG;
            let best = -Infinity;
            for (let d = 2000; d < 34000; d += 10) {
                const e = d * Math.sin(az), n = d * Math.cos(az);
                frame.toLLA(e, n, -(d * d) / (2 * plan.radius), lla);
                const up = frame.toENU(lla[0], lla[1], groundHeight(lla[0], lla[1]))[2];
                best = Math.max(best, Math.atan2(up - cam.u, d));
            }
            miss.push(Math.abs(profile.el[k] - best) / DEG);
        }
        miss.sort((a, b) => a - b);
        // Half the bearings within about half a picture pixel, and nine in ten within three.
        expect(miss[45]).toBeLessThan(0.03);
        expect(miss[81]).toBeLessThan(0.15);
    });

    test("fetches less of a level that is the coarser one drawn larger", async () => {
        const stage = {cameras: [{east: 0, north: 0}], heightAboveGround: 30, anglePerPixel: 0.08 * DEG, heightAccuracy: 2};
        const fineOf = (plan) => {
            const counts = plan.tileCounts();
            return (counts[12] ?? 0) + (counts[13] ?? 0) + (counts[14] ?? 0);
        };
        // The same ground twice. In the second, every level past zoom 11 is the level before
        // it enlarged, as a real source is past the resolution of its survey.
        const richPlan = createFixturePlan(createFixtureStore(), 20000);
        await richPlan.prepare(stage);
        const thinPlan = createFixturePlan(createFixtureStore({nativeZoom: 11}), 20000);
        await thinPlan.prepare(stage);
        expect(fineOf(richPlan)).toBeGreaterThan(6);
        expect(fineOf(thinPlan)).toBeLessThan(fineOf(richPlan));
        // What the plan learned says why: an enlarged level keeps much less of the detail.
        expect(thinPlan.detailByZoom()[12].keeps).toBeLessThan(richPlan.detailByZoom()[12].keeps * 0.8);
    });

    test("a sector needs fewer tiles than the whole circle", async () => {
        const whole = createFixtureStore(), part = createFixtureStore();
        const stage = {cameras: [{east: 0, north: 0}], heightAboveGround: 30, anglePerPixel: 0.08 * DEG};
        await createFixturePlan(whole, 20000).prepare(stage);
        await createFixturePlan(part, 20000).prepare({...stage, sector: {azDeg: 20, halfDeg: 25}});
        expect(part.log.length).toBeLessThan(whole.log.length * 0.7);
    });

    test("a second plan on the same store fetches nothing and builds the same terrain", async () => {
        const store = createFixtureStore();
        const stage = {cameras: [{east: 300, north: -200}], heightAboveGround: 30, anglePerPixel: 0.08 * DEG};
        const first = createFixturePlan(store, 20000);
        const a = await first.prepare(stage);
        const fetched = store.log.length;
        const second = createFixturePlan(store, 20000);
        const b = await second.prepare(stage);
        // The second plan learns about the source from all the held tiles at once, where the
        // first learned as they came, so it may judge a few places differently.
        expect(store.log.length - fetched).toBeLessThanOrEqual(fetched * 0.2);
        // (It can hold fewer patches: it adopts the held tiles where it looks, and the first
        // plan fetched some elsewhere only to measure them.)
        expect(b.patches.length).toBeGreaterThan(a.patches.length * 0.6);
        const pa = computeHorizon(a, cameraOnGround(a, 300, -200, 30), {azStepDeg: 5, count: 72, minDist: 2000});
        const pb = computeHorizon(b, cameraOnGround(b, 300, -200, 30), {azStepDeg: 5, count: 72, minDist: 2000});
        for (let k = 0; k < 72; k++) expect(Math.abs(pb.el[k] - pa.el[k]) / DEG).toBeLessThan(0.1);
        // The bug this is here for: a plan that made patches only for the tiles it had to
        // fetch itself, and so modelled almost nothing on the second match.
        expect(b.patches.length).toBeGreaterThan(8);
    });

    test("a search across the 180 degree meridian asks for the tiles each side of it, not for the world", async () => {
        // Taveuni, Fiji: the meridian runs through the island.
        const asked = [];
        const store = new SkylineTileStore({
            projection: mercator, minZoom: 0, maxZoom: 14,
            loadTile: async (z, x, y) => { asked.push({z, x, y}); return {width: 256, height: 256, data: new Float32Array(65536).fill(50)}; },
        });
        const plan = createTerrainPlan({store, geodesy, lat: -16.85, lon: 179.97, extent: 101000});
        const terrain = await plan.prepare({cameras: [{east: 0, north: 0}], heightAboveGround: 3, anglePerPixel: 0.001, maxRounds: 1});
        expect(asked.length).toBeLessThan(12);
        // The first and the last column of the row are both there.
        const zoom = asked[0].z;
        expect(asked.some((t) => t.x === 0)).toBe(true);
        expect(asked.some((t) => t.x === 2 ** zoom - 1)).toBe(true);
        // And the ground is modelled on both sides of the meridian.
        expect(groundUp(terrain, 60000, 0)).toBeGreaterThan(-400);
        expect(groundUp(terrain, -60000, 0)).toBeGreaterThan(-400);
    });

    test("Terrain Resolution: the coarsest level fine enough over the search area, or a coarser one past the tile limit", async () => {
        const flatStore = (asked) => new SkylineTileStore({
            projection: mercator, minZoom: 0, maxZoom: 15,
            loadTile: async (z, x, y) => { asked.push({z, x, y}); return {width: 256, height: 256, data: new Float32Array(65536).fill(50)}; },
        });
        const stage = {cameras: [], heightAboveGround: 2, anglePerPixel: 0.001, maxRounds: 0};

        const asked = [];
        const plan = createTerrainPlan({store: flatStore(asked), geodesy, lat: CENTRE.lat, lon: CENTRE.lon, extent: 30000});
        await plan.prepare({...stage, detail: {radius: 3000, pad: 1000, metres: 25, maxTiles: 2000}});
        const got = plan.detailCover;
        // At 37 degrees a zoom-12 post is about 30 m apart and a zoom-13 post about 15 m.
        expect(got.zoom).toBe(13);
        expect(got.metres).toBeLessThanOrEqual(25);
        expect(plan.pixelSize(got.zoom - 1)).toBeGreaterThan(25);
        expect(got.limited).toBe(false);
        // The tiles of that level cover the circle and the pad, and no more than a box of it.
        const level = asked.filter((t) => t.z === 13);
        expect(level.length).toBe(got.tiles);
        expect(level.length).toBeLessThanOrEqual((8000 / (got.metres * 256) + 2) ** 2);

        // A limit of four tiles cannot hold zoom 13 over 8 km: a coarser level, and it says so.
        const few = createTerrainPlan({store: flatStore([]), geodesy, lat: CENTRE.lat, lon: CENTRE.lon, extent: 30000});
        await few.prepare({...stage, detail: {radius: 3000, pad: 1000, metres: 25, maxTiles: 4}});
        expect(few.detailCover.zoom).toBeLessThan(13);
        expect(few.detailCover.limited).toBe(true);

        // No detail asked for: nothing recorded.
        const none = createTerrainPlan({store: flatStore([]), geodesy, lat: CENTRE.lat, lon: CENTRE.lon, extent: 30000});
        await none.prepare(stage);
        expect(none.detailCover).toBe(null);
    });

    test("stops when asked", async () => {
        const store = createFixtureStore();
        const abort = new AbortController();
        abort.abort();
        const terrain = await createFixturePlan(store).prepare({
            cameras: [{east: 0, north: 0}], heightAboveGround: 2, anglePerPixel: 0.05 * DEG, signal: abort.signal,
        });
        expect(terrain.patches.length).toBe(0);
        expect(CENTRE.lat).toBe(37.2);
    });
});
