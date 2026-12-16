/** @jest-environment jsdom */
// The Sitrec look-view host, including transitions between preview and physical rendering.
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3} from "three";
import {createThermalViewAdapter, thermalGeometry, thermalMachWarning} from "../src/rendering/ThermalViewAdapter";
import {ThermalScrubRenderer} from "../src/rendering/ThermalScrubRenderer";
import {Globals, NodeMan, Sit} from "../src/Globals";
import {par} from "../src/par";
import {psfSpectrum} from "../tools/thermal/sensorMath.js";
import {thermalSeaDistance} from "../tools/thermal/atmosphere.js";
import {integrateTurbulence} from "../tools/thermal/turbulence.js";

jest.mock("../src/Globals", () => ({Globals: {equatorRadius: 6371000, polarRadius: 6371000},
    GlobalDateTimeNode: {dateNow: new Date("2014-11-11T16:55:00Z")}, guiMenus: {},
    NodeMan: {get: jest.fn(), iterate: jest.fn()}, Sit: {fps: 30, lat: 0, lon: 0}, markSitchDirty: jest.fn(), setRenderOne: jest.fn()}));
jest.mock("../src/EGM96Geoid", () => ({meanSeaLevelOffset: () => 0}));
jest.mock("../src/par", () => ({par: {frame: 0, trackToTrackStopAt: 0}}));
jest.mock("../src/i18n", () => ({t: (key, values = {}) => {
    const en = jest.requireActual("../src/i18n/en.js").default;
    return key.split(".").reduce((value, part) => value?.[part], en)?.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key]) ?? key;
}}));

test("implausible scene-derived airliner Mach warns and suggests an override without changing values", () => {
    const recipe = {parameters: {vehicleType: "aircraft", bodyStyle: "transport", engineType: "jet"}};
    const state = {mach: 2.5, sources: {mach: "groundSpeed"}};
    expect(thermalMachWarning(state, recipe)).toMatch(/2.500.*airliner.*Override/);
    expect(state.mach).toBe(2.5);
    expect(thermalMachWarning({...state, mach: .95}, recipe)).toBe("");
    expect(thermalMachWarning({...state, sources: {mach: "override"}}, recipe)).toBe("");
    expect(thermalMachWarning(state, {parameters: {...recipe.parameters, bodyStyle: "jet"}})).toBe("");
});

test("look host passes physical target range each frame without saving it into sensor settings", () => {
    const camera = new PerspectiveCamera(1, 1, 1, 500000);
    camera.position.set(Globals.equatorRadius + 1382, 0, 0);
    const target = new Vector3(Globals.equatorRadius + 1382, 125000, 0);
    camera.lookAt(target); camera.updateMatrixWorld(true);
    NodeMan.get.mockImplementation(id => id === "targetTrackSwitchSmooth" ? {p: () => target} : null);
    NodeMan.iterate.mockImplementation(() => {}); Sit.thermalEnvironment = undefined;
    const view = {camera, cameraNode: {thermalSensor: {turbulenceMode: "manual"}}, renderer: {}, renderMode: "physicalThermal"};
    const adapter = createThermalViewAdapter(view);
    const render = jest.spyOn(adapter.pipeline, "render").mockImplementation(() => {});
    try {
        adapter.render(new Scene(), 1);
        expect(render.mock.calls[0][0].psfRangeM).toBe(125000);
        target.y = 130000; adapter.render(new Scene(), 2);
        expect(render.mock.calls[1][0].psfRangeM).toBe(130000);
        expect(view.cameraNode.thermalSensor.psfRangeM).toBeUndefined();
    } finally {adapter.dispose();}
});

// A low camera points at the beach. The center ray hits the sea at 137 m,
// but the top of the detector still sees an aircraft 240 m away. A separate
// track supplies the much longer nominal range for the point spread function.
function beachView(run) {
    const camera = new PerspectiveCamera(30, 1.1, .1, 500000);
    const h = 16.84, pitch = -7.07 * Math.PI / 180;
    camera.position.set(Globals.equatorRadius + h, 0, 0);
    camera.up.set(1, 0, 0);
    camera.lookAt(camera.position.clone().add(new Vector3(Math.sin(pitch), Math.cos(pitch), 0)));
    camera.updateMatrixWorld(true);
    const target = camera.position.clone().add(new Vector3(2900, -163000, 0));
    const aircraft = new Mesh(new BoxGeometry(6, 30, 28), new MeshBasicMaterial());
    aircraft.position.copy(camera.position).add(new Vector3(11, 240, 0));
    aircraft.updateMatrixWorld(true);
    NodeMan.get.mockImplementation(id => id === "targetTrackSwitchSmooth" ? {p: () => target} : null);
    NodeMan.iterate.mockImplementation(fn => fn("aircraft", {isThermalObject: true, object: aircraft}));
    const view = {camera, cameraNode: {}, renderer: {}, renderMode: "physicalThermal"};
    const adapter = createThermalViewAdapter(view);
    const render = jest.spyOn(adapter.pipeline, "render").mockImplementation(() => {});
    try {
        adapter.render(new Scene(), 0);
        run({...render.mock.calls[0][0], pipeline: adapter.pipeline, aircraft, surface: thermalSeaDistance(h, Math.sin(pitch))});
    } finally {
        aircraft.geometry.dispose(); aircraft.material.dispose(); adapter.dispose();
        NodeMan.iterate.mockImplementation(() => {});
    }
}

test("a distant track cannot push the optical path through the sea when looking down", () => {
    beachView(({settings, psfRangeM, surface}) => {
        expect(psfSpectrum(settings).rangeM).toBeCloseTo(surface, 5);
        expect(psfRangeM).toBe(settings.psfRangeM);
        expect(window.lookThermal.geometry.rangeM).toBeGreaterThan(163000);
    });
});

test("a track below the horizon limits turbulence along its own path, independently of the optical axis", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(Globals.equatorRadius + 17, 0, 0);
    camera.lookAt(camera.position.clone().add(new Vector3(1, 1, 0)));
    const target = camera.position.clone().add(new Vector3(-1000, 100000, 0));
    const {path, rangeM, psfRangeM} = thermalGeometry(camera, target);
    expect(psfRangeM).toBe(rangeM);
    expect(path.slantRangeM).toBeLessThan(rangeM);
    expect(integrateTurbulence(path).geometry.targetAltitudeM).toBeCloseTo(0, 5);
});

test("a nearer sea on the center ray does not exclude the aircraft above it", () => {
    beachView(({settings, camera, radianceAdapter, pipeline, aircraft, surface}) => {
        pipeline.analysis = true;
        pipeline.radianceAdapter = radianceAdapter;
        pipeline.resources = {surfaces: new Map(), textures: new Set(), targets: new Map(), materials: new Map()};
        pipeline._prepareAtmosphere({...settings, seaMode: "smooth"});
        expect(pipeline.background.surfaceDistanceM).toBeCloseTo(surface, 5);
        expect(() => pipeline._coverageTiles([aircraft], camera, settings)).not.toThrow();
        expect(pipeline.coverageBounds.get(aircraft)).toHaveLength(4);
        expect(pipeline.rangeLUT.maxRangeM).toBe(settings.atmosphereMaxRangeM);
        // The user's explicit atmosphere limit must still apply.
        pipeline._prepareAtmosphere({...settings, seaMode: "smooth", atmosphereMaxRangeM: 200});
        expect(() => pipeline._coverageTiles([aircraft], camera, settings)).toThrow(/range table/);
    });
});

test("a timeline drag follows the bound camera and cannot replace a captured frame", () => {
    const camera = new PerspectiveCamera(1, 1, 1, 500000);
    camera.position.set(Globals.equatorRadius + 1000, 0, 0);
    camera.lookAt(Globals.equatorRadius + 1000, 125000, 0);
    camera.updateMatrixWorld(true);
    const nodes = {
        FrameSlider: {scrubbing: false},
        cameraState: {stateAt: () => ({band: "IR", polarity: "blackHot"})},
        cameraState2: {stateAt: frame => frame === 1 ? {band: "IR", polarity: "whiteHot"} : null},
    };
    NodeMan.get.mockImplementation(id => nodes[id]);
    const sensor = digitalZoom => ({turbulenceMode: "manual", polarity: "blackHot", digitalZoom});
    const view = {camera, cameraNode: {cameraIndex: 1, thermalSensor: sensor(1)}, renderer: {},
        fastPhysicalPreview: true, renderMode: "physicalThermal"};
    const adapter = createThermalViewAdapter(view);
    const physical = jest.spyOn(adapter.pipeline, "render").mockImplementation(() => {});
    const context = jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({});
    const draw = jest.spyOn(ThermalScrubRenderer.prototype, "render").mockImplementation(() => {});
    const scene = new Scene(), previous = Globals.inMainViewRender;
    const paused = par.paused;
    try {
        par.paused = true;
        Globals.inMainViewRender = true;
        adapter.render(scene, 0);
        expect(adapter.pipeline.fastPhysicalPreview).toBe(true);
        nodes.FrameSlider.scrubbing = true;
        view.cameraNode = {cameraIndex: 2, thermalSensor: sensor(3)};
        // The video pane can ask first, even before the Look pane prepares.
        expect(adapter.wantsScrub()).toBe(true);
        expect(adapter.prepareCameraPreview()).toBe(true);
        expect(adapter.wantsScrub()).toBe(true);
        adapter.render(scene, 1);
        expect(draw.mock.calls[0][3]).toMatchObject({polarity: "whiteHot", digitalZoom: 3});
        adapter.render(scene, 2, 30);
        expect(draw.mock.calls[1][3].polarity).toBe("blackHot");
        expect(physical).toHaveBeenCalledTimes(1);

        // A capture renders outside the main loop even if a pointer is still down.
        Globals.inMainViewRender = false;
        expect(adapter.prepareCameraPreview()).toBe(false);
        expect(adapter.wantsScrub()).toBe(false);
        adapter.render(scene, 2, 30);
        expect(adapter.scrubFrame).toBeNull();
        expect(adapter.scrubCanvas.hidden).toBe(true);
        expect(adapter.pipeline.fastPhysicalPreview).toBe(false);
        expect(physical).toHaveBeenCalledTimes(2);
        expect(draw.mock.calls[1][3].focalLengthM).toBe(physical.mock.calls.at(-1)[0].settings.focalLengthM);

        Globals.inMainViewRender = true;
        adapter.render(scene, 2, 30);
        expect(adapter.scrubFrame).toBe(2);
        nodes.FrameSlider.scrubbing = false;
        nodes.FrameSlider.scrubReleaseFrame = 2;
        expect(adapter.wantsScrub()).toBe(false);
        // Render the same pose again as the physical sensor settles.
        for (let i = 0; i < 2; i++) {
            expect(adapter.prepareCameraPreview()).toBe(false);
            adapter.render(scene, 2, 30);
            expect(adapter.scrubFrame).toBeNull();
            expect(adapter.scrubCanvas.hidden).toBe(true);
            expect(adapter.pipeline.fastPhysicalPreview).toBe(false);
            expect(physical.mock.calls.at(-1)[0]).toMatchObject({frame: 2, holdFrame: false});
        }
        expect(physical).toHaveBeenCalledTimes(4);
        par.paused = false;
        adapter.render(scene, 3);
        expect(adapter.pipeline.fastPhysicalPreview).toBe(true);
    } finally {
        par.paused = paused;
        Globals.inMainViewRender = previous;
        draw.mockRestore();
        context.mockRestore();
        adapter.dispose();
    }
});

test.each(["timeline", "second camera"])("thermal panes switch together during a %s drag", gesture => {
    const slider = {scrubbing: false};
    NodeMan.get.mockImplementation(id => id === "FrameSlider" ? slider : null);
    const views = [1, 2].map(cameraIndex => {
        const div = document.createElement("div"), canvas = document.createElement("canvas");
        div.append(canvas);
        document.body.append(div);
        const camera = new PerspectiveCamera();
        camera.position.x = Globals.equatorRadius + 1000;
        return {div, canvas, camera, cameraNode: {cameraIndex, thermalSensor: {turbulenceMode: "manual"}},
            renderer: {}, renderMode: "physicalThermal"};
    });
    const panes = views.map(view => createThermalViewAdapter(view));
    const clock = jest.spyOn(performance, "now");
    const refresh = jest.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    const previous = Globals.inMainViewRender, start = Globals.viewRenderStart;
    const frame = par.frame, paused = par.paused;
    const prepare = () => panes.map(pane => pane.prepareCameraPreview());
    try {
        Globals.inMainViewRender = true;
        expect(prepare()).toEqual([false, false]);
        if (gesture === "timeline") {
            slider.scrubbing = true;
            expect(prepare()).toEqual([true, true]);
            expect(refresh).not.toHaveBeenCalled();
        } else {
            for (const type of ["pointerdown", "pointermove"])
                views[1].canvas.dispatchEvent(new MouseEvent(type, {bubbles: true, buttons: 1}));
            views[1].camera.rotation.y += .01;
            for (const time of [0, 300]) {
                Globals.viewRenderStart = time;
                clock.mockReturnValue(time + 180);
                expect(prepare()).toEqual([false, false]);
                expect(refresh).toHaveBeenCalledTimes(1);
                clock.mockReturnValue(time + 300);
                refresh.mock.calls[0][0]();
                refresh.mockClear();
            }
        }
        expect(prepare()).toEqual([true, true]);
        expect(panes.map(pane => pane.wantsScrub())).toEqual([gesture === "timeline", gesture === "timeline"]);
        panes[1].pipeline.synchronous = true;
        expect(prepare()).toEqual([true, false]);
        panes[1].pipeline.synchronous = false;
        slider.scrubbing = false;
        views[1].canvas.dispatchEvent(new MouseEvent("pointerup", {bubbles: true}));
        expect(prepare()).toEqual([false, false]);

        // A moving camera track during normal playback is not a camera gesture,
        // even when earlier panes alone take longer than 250 ms to draw.
        par.paused = false;
        for (let i = 1; i <= 4; i++) {
            par.frame = frame + i;
            for (const view of views) view.camera.rotation.y += .02;
            Globals.viewRenderStart = i * 1000;
            clock.mockReturnValue(Globals.viewRenderStart + 500);
            expect(prepare()).toEqual([false, false]);
            expect(refresh).not.toHaveBeenCalled();
        }
    } finally {
        par.frame = frame;
        par.paused = paused;
        Globals.inMainViewRender = previous;
        Globals.viewRenderStart = start;
        panes.forEach(pane => pane.dispose());
        views.forEach(view => view.div.remove());
        clock.mockRestore();
        refresh.mockRestore();
    }
});

test("viewport movies use each pane's playback setting without scrubbing, pacing or holding the image", () => {
    const camera = new PerspectiveCamera(2, 1, 1, 500000);
    camera.position.set(Globals.equatorRadius + 1000, 0, 0);
    camera.lookAt(Globals.equatorRadius + 1000, 125000, 0);
    camera.updateMatrixWorld(true);
    NodeMan.get.mockImplementation(id => id === "FrameSlider" ? {scrubbing: true} : null);
    NodeMan.iterate.mockImplementation(() => {});
    const view = {camera, cameraNode: {thermalSensor: {turbulenceMode: "manual"}}, renderer: {},
        fastPhysicalPreview: true, renderMode: "physicalThermal"};
    const adapter = createThermalViewAdapter(view, {reuseBudgetMs: Infinity});
    const physical = jest.spyOn(adapter.pipeline, "render").mockImplementation(() => {});
    const previous = Globals.viewportVideoDraw, paused = par.paused, live = Globals.inMainViewRender;
    const scene = new Scene();
    try {
        par.paused = true;
        Globals.viewportVideoDraw = {view, mayRepeat: false};
        Globals.inMainViewRender = true;
        expect(adapter.prepareCameraPreview()).toBe(false);
        adapter.render(scene, 7);
        expect(physical.mock.calls[0][0]).toMatchObject({frame: 7, viewportVideo: true, pace: false,
            holdFrame: false, reuseKey: null});
        expect(adapter.pipeline.fastPhysicalPreview).toBe(true);

        Globals.inMainViewRender = false;
        Globals.viewportVideoDraw.mayRepeat = true;
        adapter.render(scene, 8);
        expect(physical.mock.calls[1][0].reuseKey).toMatch(/\|preview$/);

        view.fastPhysicalPreview = false;
        adapter.render(scene, 9);
        expect(adapter.pipeline.fastPhysicalPreview).toBe(false);
        expect(physical.mock.calls[2][0].reuseKey).toMatch(/\|reference$/);

        view.fastPhysicalPreview = true;
        Globals.viewportVideoDraw = {view: {}};
        adapter.render(scene, 10);
        expect(physical.mock.calls[3][0].viewportVideo).toBe(false);
        expect(adapter.pipeline.fastPhysicalPreview).toBe(false);
    } finally {
        par.paused = paused;
        Globals.viewportVideoDraw = previous;
        Globals.inMainViewRender = live;
        adapter.dispose();
    }
});
