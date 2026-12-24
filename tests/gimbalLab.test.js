import fs from "fs";
import path from "path";
import { gunzipSync } from "zlib";
import { createHash } from "crypto";
import { trajectoryModel, limits, targetSpeed } from "../src/gimbalLab/Flight";
import { updateObserverInstruments } from "../src/gimbalLab/ObserverInstruments";
import { KNOT_MPS } from "../src/AirData";
import { cloudTone } from "../src/gimbalLab/CloudTone";
import { flyCamera } from "../src/gimbalLab/Flyout";

const asset = (file) => fs.readFileSync(path.join(__dirname, "../src/gimbalLab/data", file));
const D = JSON.parse(gunzipSync(asset("Scene.bin")));
const M = trajectoryModel(D);

function instruments(params, frame) {
    const p = { ...M.defaults, ...params };
    const state = M.pose(frame, p, M.flight(p));
    const hud = { airData: {}, readouts: {}, setAltitude: jest.fn() };
    updateObserverInstruments(hud, state);
    return { hud, state };
}

test.each([20000, 24990, 25000, 25010, 30000])("HUD altitude matches the aircraft at %i ft", (alt) => {
    const { hud, state } = instruments({ alt, aim: "follow" }, 600);
    const [x, y, z] = state.pos;
    const height = Math.hypot(x, y, z + D.C) - D.R;
    expect(height).toBeCloseTo(alt * 0.3048, 6);
    expect(hud.readouts.altitudeMeters).toBeCloseTo(height, 6);
    expect(hud.setAltitude).toHaveBeenCalledWith(alt * 0.3048, 10);
    expect(hud.readouts.altitudeSource).toBe("modeled geometric altitude");
});

test("Observer adjustments propagate to the instruments independently of target speed and wind", () => {
    const ref = instruments({}, 600);
    const { hud, state } = instruments({ path: "Turn50", aim: "bumps", bank: 2, pitch: 1, speed: 30 }, 600);
    expect(hud.readouts).toMatchObject({ frame: 600, az: state.az, el: -state.down, time: state.g.t });
    expect(hud.readouts.az).not.toBeCloseTo(ref.hud.readouts.az, 3);
    expect(hud.readouts.el).not.toBeCloseTo(ref.hud.readouts.el, 4);
    expect(hud.bank).toBeCloseTo(ref.hud.bank + 2, 8);
    expect(state.pitch).toBeCloseTo(ref.state.pitch + 1, 8);
    expect(hud.airData.tasMPS / KNOT_MPS).toBeCloseTo(D.frame[600][1] + 30, 8);
    expect(hud.airData.mach).toBeGreaterThan(ref.hud.airData.mach);
    expect(hud.airData.casKnots).toBeGreaterThan(ref.hud.airData.casKnots);
    expect(instruments({ jet: 0, path: "Near8", speed: 30 }, 600).hud.airData).toEqual(hud.airData);
    const higher = instruments({ alt: 30000, speed: 30 }, 600).hud.airData;
    expect(higher.tasMPS).toBe(hud.airData.tasMPS);
    expect(higher.temperatureK).toBeLessThan(hud.airData.temperatureK);
    expect(higher.pressurePa).toBeLessThan(hud.airData.pressurePa);
    expect(higher.mach).toBeGreaterThan(hud.airData.mach);
    expect(higher.casKnots).toBeLessThan(hud.airData.casKnots);
});

test("The packaged tracks, cloud IDs and volume cover the same trial", () => {
    expect(D.frame).toHaveLength(1031);
    expect(Object.keys(D.paths)).toHaveLength(10);
    for (const track of Object.values(D.tracks)) {
        expect(track.match(/<when>/g)).toHaveLength(D.frame.length);
        expect(track.match(/<gx:coord>/g)).toHaveLength(D.frame.length);
    }
    const volume = asset("Clouds.bin");
    const codes = gunzipSync(asset("Regions.bin"));
    expect(codes.length).toBe(32 + 2 * 760 * 20 * 256);
    expect(codes.subarray(0, 32).equals(createHash("sha256").update(volume).digest())).toBe(true);
    const labels = new Uint16Array(codes.buffer, codes.byteOffset + 32, 760 * 20 * 256);
    const ids = new Set();
    for (const code of labels) if (code) ids.add(code >> 3);
    expect(ids.size).toBe(371);
    expect(Math.max(...ids)).toBeLessThan(512);
});

test("ID view preserves the full cloud column and camera pointing", () => {
    const p = { ...M.defaults };
    const f = M.flight(p);
    const result = M.score(p, f);
    expect(result.target).toBeCloseTo(2.84652, 4);
    expect(result.counts).toEqual([159, 172]);
    const i = 600;
    const q = M.project(M.pose(i, p, f), p);
    const ids = { ...p, part: "ids" };
    expect(limits(ids)).toEqual(limits(p));
    expect(M.project(M.pose(i, ids, f), ids)).toEqual(q);
    const follow = { ...p, aim: "follow" };
    const tracked = M.project(M.pose(i, follow, f), follow);
    expect(Math.hypot(...tracked.xy)).toBeLessThan(1e-6);
    expect(tracked.cloudAxes).not.toEqual(q.cloudAxes);
});

test("The two plane modes leave both flights and the advected cloud origin fixed", () => {
    const follow = { ...M.defaults, aim: "follow" };
    const replay = { ...M.defaults, aim: "bumps" };
    const median = [8, 9].map((k) => D.frame.map((row) => row[k]).sort((a, b) => a - b)[515]);
    let peak = 0,
        error = 0,
        originDelta = 0;
    for (let i = 0; i < D.frame.length; i++) {
        const a = M.pose(i, follow, M.base),
            b = M.pose(i, replay, M.base);
        const q = M.project(a, follow),
            r = M.project(b, replay);
        peak = Math.max(peak, Math.hypot(...q.xy));
        error = Math.max(error, ...r.xy.map((v, j) => Math.abs(v + median[j] - D.frame[i][8 + j])));
        originDelta = Math.max(originDelta, Math.abs(a.range - b.range), ...r.cp.map((v, j) => Math.abs(v - q.cp[j])));
    }
    expect(peak).toBeLessThan(1e-6);
    expect(error).toBeLessThan(1e-6);
    expect(originDelta).toBe(0);
    const ray = (i, p) => M.project(M.pose(i, p, M.base), p);
    expect(ray(995, replay).cloudAxes[2]).not.toEqual(ray(995, follow).cloudAxes[2]);
    expect(ray(1005, replay).xy[0] - ray(995, replay).xy[0]).toBeCloseTo(-16.24242, 4);
});

test("The candidate speed readouts and thermal polarity follow the selected trial", () => {
    for (const key of Object.keys(D.paths)) expect(targetSpeed(D, key, 0).tas).toBeGreaterThan(0);
    expect(targetSpeed(D, "Level50", 0).gs).toBeCloseTo(426.28, 1);
    expect(targetSpeed(D, "Level50", 1030).gs).toBeCloseTo(383.88, 1);
    expect(targetSpeed(D, "Turn50", 600).tas).toBeCloseTo(364.45, 2);
    expect(cloudTone(D.frame[0], 1)[1]).toBeGreaterThan(0);
    expect(cloudTone(D.frame[600], 1.2)).toEqual([D.frame[600][10], D.frame[600][11] * 1.2]);
    expect(cloudTone(D.frame[600], 1)[1]).toBeLessThan(0);
});

test.each([0, 600, 710, 1030])("Flyout starts at the exact Look pose and leaves the frustum fixed at frame %i", (i) => {
    const p = M.defaults,
        q = M.project(M.pose(i, p, M.base), p);
    const b = (184.2 * Math.PI) / 180;
    const bank = ([x, y, z]) => [Math.cos(b) * x - Math.sin(b) * y, Math.sin(b) * x + Math.cos(b) * y, z];
    const origin = bank(q.cp).map((n) => n / 1000);
    origin[2] += 7.62;
    const params = { origin, axes: q.cloudAxes.map(bank), focal: q.focal };
    const look = flyCamera(params, 0),
        top = flyCamera(params, 18);
    for (let k = 0; k < 3; k++) {
        expect(look.eye[k]).toBeCloseTo(origin[k], 8);
        expect(look.right[k]).toBeCloseTo(params.axes[0][k], 8);
        expect(look.up[k]).toBeCloseTo(-params.axes[1][k], 8);
    }
    expect((2 * Math.atan(look.span / 2) * 180) / Math.PI).toBeCloseTo(0.35, 9);
    expect(top.forward[2]).toBeCloseTo(-1, 8);
    const corners = look.crossSection(235);
    expect(top.crossSection(235)).toEqual(corners);
    [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
    ].forEach(([x, y], j) => {
        const uv = look.project(corners[j]);
        expect(uv[0]).toBeCloseTo(x, 7);
        expect(uv[1]).toBeCloseTo(y, 7);
    });
    for (const v of [origin, ...top.crossSection(290.15)]) {
        expect(top.project(v).every((x) => x > 0 && x < 1)).toBe(true);
    }
});

test("World flight keeps the moving Look section in frame on the whole trip and restores the camera", () => {
    const { createWorld } = require("../src/gimbalLab/World");
    const { createTour } = require("../src/gimbalLab/WorldFlight");
    const { Group, PerspectiveCamera, Vector3 } = require("three");
    const vector = (a) => new Vector3(...a);
    const camera = new PerspectiveCamera(30, 1, 0.2, 1e9);
    const lookCamera = new PerspectiveCamera(0.35, 1, 0.2, 1e9);
    const scene = new Group();
    const angle = 184.2 * M.rad;
    const bankVector = ([x, y, z]) => [
        Math.cos(angle) * x - Math.sin(angle) * y,
        Math.sin(angle) * x + Math.cos(angle) * y,
        z,
    ];
    const origin = new Vector3();
    const p = { ...M.defaults, path: "Turn50", aim: "bumps" };
    const helper = {
        visible: true,
        show(on) {
            this.visible = on;
        },
    };
    camera.position.set(1000, 3200, 4000);
    const original = camera.position.clone();
    const target = new Vector3(1, 2, 3);
    const main = { camera, controls: { target }, div: { append() {} } };
    const old = global.document;
    const ctx = new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) });
    global.document = { createElement: () => ({ style: {}, remove() {}, getContext: () => ctx }) };
    try {
        const world = createWorld({
            scene,
            view: main,
            origin,
            vector,
            bankVector,
            D,
            M,
            p,
            Globals: { equatorRadius: 6378137, polarRadius: 6356752 },
            paletteGL: "",
            sampleTagGL: "",
        });
        world.show(true);
        const root = world.root;
        expect(root.userData.sitrecNoTerrestrialRefraction).toBe(true);
        const tour = createTour({ main, root, video: {}, vector, lookCamera, helpers: [helper] });
        world.startTour(tour);
        expect(helper.visible).toBe(false);
        const section = root.children.filter((o) => o.name === "Look section")[1];
        const point = (obj, k = 0) => new Vector3().fromBufferAttribute(obj.geometry.attributes.position, k);
        function seek(i) {
            const state = M.pose(i, p, M.base);
            lookCamera.position.copy(vector(state.pos));
            lookCamera.up.copy(vector(state.axes[1])).negate();
            lookCamera.lookAt(lookCamera.position.clone().add(vector(state.axes[2])));
            world.update({ i, q: M.project(state, p), flight: M.base });
            return world.route;
        }
        seek(0);
        expect(camera.position.distanceTo(lookCamera.position)).toBeLessThan(1e-6);
        expect(camera.quaternion.angleTo(lookCamera.quaternion)).toBeLessThan(1e-6);
        expect(camera.fov).toBeCloseTo(0.35, 9);
        const inside = (v) => {
            const pt = v.clone().project(camera);
            return Math.abs(pt.x) < 1 && Math.abs(pt.y) < 1 && Math.abs(pt.z) < 1;
        };
        // The export crops the center square of the Main View. Exercise
        // a narrow pane so an offscreen bank cannot pass this test.
        camera.aspect = 789 / 831;
        let missed = 0;
        for (let i = 0; i < D.frame.length; i++) {
            seek(i);
            const center = point(section, 0).lerp(point(section, 2), 0.5);
            const ndc = center.project(camera);
            if (!(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < camera.aspect && Math.abs(ndc.z) < 1)) missed++;
        }
        expect(missed).toBe(0);
        seek(60);
        for (let k = 0; k < 4; k++) expect(inside(point(section, k))).toBe(true);
        seek(190);
        expect(section.visible).toBe(true);
        expect(inside(point(section))).toBe(true);
        const wide = seek(514);
        expect(wide.range).toBeGreaterThan(500000);
        for (const obj of ["Platform", "Target", "Look section"])
            expect(inside(point(root.getObjectByName(obj)))).toBe(true);
        const earlier = camera.position.clone();
        expect(seek(806).close).toBeCloseTo(1);
        expect(inside(point(section))).toBe(true);
        seek(514);
        expect(camera.position.distanceTo(earlier)).toBeLessThan(1e-6);
        const jet = root.getObjectByName("Gimbal platform heading");
        expect(jet.position.distanceTo(point(root.getObjectByName("Platform")))).toBeLessThan(0.01);
        world.dispose();
        expect(helper.visible).toBe(true);
        expect(scene.children).toHaveLength(0);
        expect(camera.position.distanceTo(original)).toBe(0);
        expect(camera.fov).toBe(30);
        expect(target.toArray()).toEqual([1, 2, 3]);
    } finally {
        if (old === undefined) delete global.document;
        else global.document = old;
    }
});
