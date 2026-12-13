/** @jest-environment jsdom */
// The Sitrec look-view host, including transitions between preview and physical rendering.
import {PerspectiveCamera, Scene, Vector3} from "three";
import {createThermalViewAdapter, thermalMachWarning} from "../src/rendering/ThermalViewAdapter";
import {ThermalScrubRenderer} from "../src/rendering/ThermalScrubRenderer";
import {Globals, NodeMan, Sit} from "../src/Globals";

jest.mock("../src/Globals", () => ({Globals: {equatorRadius: 6371000, polarRadius: 6371000},
    GlobalDateTimeNode: {dateNow: new Date("2014-11-11T16:55:00Z")},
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
    try {
        Globals.inMainViewRender = true;
        adapter.render(scene, 0);
        expect(adapter.pipeline.fastPhysicalPreview).toBe(true);
        nodes.FrameSlider.scrubbing = true;
        view.cameraNode = {cameraIndex: 2, thermalSensor: sensor(3)};
        expect(adapter.prepareCameraPreview()).toBe(true);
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
        expect(draw.mock.calls[1][3].focalLengthM).toBe(physical.mock.calls[1][0].settings.focalLengthM);
    } finally {
        Globals.inMainViewRender = previous;
        draw.mockRestore();
        context.mockRestore();
        adapter.dispose();
    }
});
