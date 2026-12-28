/** @jest-environment jsdom */
import {BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Texture, TextureLoader, Vector3} from "three";
import {GlobalDateTimeNode, Globals, guiMenus, NodeMan, setGlobalDateTimeNode, setNodeMan, setSit} from "../src/Globals";
import {par, resetPar} from "../src/par";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {VideoExportManager} from "../src/VideoExporter";
import {ViewMan} from "../src/CViewManager";
import {beginVideoCapture, drawCaptureView} from "../src/VideoCaptureFrame";
import {applyTimeline, disposeTimeline, loadTimeline} from "../src/timeline/MenuTimeline";
import {allowAnimation} from "../src/timeline/AnimationControls";
import {clipFrame, clipRange} from "../src/VideoTiming";
import {updateLockTrack} from "../src/updateLockTrack";
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";

// Exercise the real frame plan and both compositors without a GPU or codecs.
const mockViews = [];
const mockAddFrame = jest.fn();
const mockEncoderOptions = jest.fn();
const mockDispose = jest.fn();
jest.mock("../src/CViewManager", () => ({ViewMan: {
    widthPx: 640, heightPx: 360, topPx: 0,
    get: id => mockViews.find(v => v.id === id),
    iterate: fn => mockViews.forEach(v => fn(v.id, v)),
    updateZOrder() {}, computeEffectiveVisibility() {},
}}));
jest.mock("../src/LocalFrame", () => ({GlobalScene: {updateMatrixWorld() {}}, LocalFrame: null}));
jest.mock("../src/JetStuff", () => ({updateSize() {}}));
jest.mock("../src/PanoramaExporter", () => ({}));
jest.mock("../src/AttributionOverlay", () => ({drawAttributionOnCanvas() {}}));
jest.mock("../src/CMotionAnalysisUI", () => ({getMotionAnalysisOverlays: () => null}));
jest.mock("../src/CObjectTracking", () => ({getPointTrackOverlays: () => []}));
jest.mock("../src/videoFilters/VideoFormatLayer", () => ({
    createVideoFormatExportLayer: async () => null, getVideoFormatExportSettings: () => null,
}));
jest.mock("mediabunny", () => ({Mp4OutputFormat: class {}}));
jest.mock("../src/MediabunnyExporter", () => ({MediabunnyExporter: class {
    constructor(options) { mockEncoderOptions(options); }
    initialize() {}
    addFrame(...args) {return mockAddFrame(...args);}
    getFrameCount() {return mockAddFrame.mock.calls.length;}
    finalize() {return {size: 1024};}
    dispose() {mockDispose();}
}}));

let view, flight, manager;
const originalRAF = global.requestAnimationFrame;
beforeEach(() => {
    resetPar();
    par.frame = 2.5;
    par.time = 2.5 / 30;
    setSit({fps: 30, aFrame: 1, bFrame: 5, frames: 10, lat: 0, lon: 0});
    setGlobalDateTimeNode({frameToDate: () => new Date(0), update: jest.fn()});
    setNodeMan(new CNodeManager());
    Globals.lastNodeUpdateFrame = par.frame;
    global.VideoEncoder = {isConfigSupported: async () => ({supported: true})};
    global.requestAnimationFrame = fn => fn(performance.now());
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({fillRect() {}, drawImage() {}, clearRect() {}});
    const utils = require("../src/utils");
    jest.spyOn(utils, "drawVideoWatermark").mockImplementation(() => {});
    jest.spyOn(utils, "getExportPrefix").mockReturnValue("test");
    mockAddFrame.mockReset();
    mockDispose.mockClear();
    flight = {frames: 10, p: f => new Vector3(6378137, f * 5.3, .04 * f * f)};
    NodeMan.add("flight", flight);
    const camera = new PerspectiveCamera();
    // Use the actual view method. Nothing else needs a WebGL context.
    const {CNodeView3D} = require("../src/nodes/CNodeView3D");
    view = Object.assign(Object.create(CNodeView3D.prototype), {
        id: "mainView", _lockTrackName: "flight", cameraNode: {camera},
        _effectivelyVisible: true, canvas: document.createElement("canvas"),
        leftPx: 0, topPx: 0, widthPx: 640, heightPx: 360, renderCanvas: jest.fn(),
    });
    camera.position.copy(flight.p(par.frame)).add(new Vector3(30, 40, 0));
    updateLockTrack(view, par.frame);
    mockViews.splice(0, mockViews.length, view);
    manager = new VideoExportManager();
    manager.videoFormat = "mp4-h264";
});

afterEach(() => {
    jest.restoreAllMocks();
    global.requestAnimationFrame = originalRAF;
    delete global.VideoEncoder;
});

test.each([null, "mainView"])("No wait capture %s follows the aircraft on every draw without live animation ticks", async viewId => {
    manager.backgroundLoadingMode = "off";
    const rendered = [];
    NodeMan.add("observer", {preRender(v) {
        const position = new Vector3().setFromMatrixPosition(v.camera.matrixWorld);
        expect(position.distanceTo(flight.p(par.frame))).toBeCloseTo(50, 6);
        expect(par.time).toBeCloseTo(par.frame / 30, 9);
        rendered.push(par.frame);
    }});
    par.pingPong = true;
    manager.videoExportLoops = 2;
    view.renderCanvas.mockImplementation(() => {
        if (viewId === null) {
            expect(Globals.viewportVideoDraw?.view).toBe(view);
            // Three warm-up draws and the first encoded frame share the same pose.
            expect(Globals.viewportVideoDraw.mayRepeat).toBe(rendered.length <= 4);
        } else {
            expect(Globals.viewportVideoDraw).toBeNull();
        }
    });
    mockAddFrame.mockImplementation((canvas, frame) => {
        expect(Globals.capturingVideo).toBe(true);
        expect(Globals.viewportVideoDraw).toBeNull();
        expect(par.paused).toBe(true);
        expect(view.renderCanvas).toHaveBeenLastCalledWith(frame);
    });
    const output = await manager.exportViewportVideo({download: false, viewId});
    const cycle = [1,2,3,4,5,4,3,2];
    expect(output.totalFrames).toBe(16);
    expect(rendered).toEqual([1,1,1,...cycle,...cycle]);
    expect(GlobalDateTimeNode.update.mock.calls.flat()).toEqual(rendered);
    expect(mockAddFrame.mock.calls.map(([,frame]) => frame)).toEqual([...cycle,...cycle]);
    expect(par).toMatchObject({frame:2.5, time:2.5/30, paused:false});
    expect(Globals.capturingVideo).toBe(false);
    expect(Globals.lastNodeUpdateFrame).toBeUndefined();
    expect(mockDispose).toHaveBeenCalledTimes(1);
});

test.each(["finish","abort","held"])("Gimbal Lab keeps the export pose until capture ends (%s)", async mode => {
    const {exportLabVideo} = require("../src/gimbalLab/Movie");
    const original = VideoExportManager.prototype.exportViewportVideo;
    jest.spyOn(VideoExportManager.prototype, "exportViewportVideo").mockImplementation(function (options) {
        return original.call(this, {...options, download: false});
    });
    let count = 0;
    const held = mode === "held";
    const canvas = document.createElement("canvas");
    const output = exportLabVideo({
        canvas, frames: 5, fps: 30, name: "test",
        views: held ? [] : [view],
        draw: i => {
            expect(Globals.capturingVideo).toBe(true);
            expect(par.frame).toBe(held ? 2.5 : i);
        },
        progress: i => {
            count = i;
            expect(par.frame).toBe(held ? 2.5 : i - 1);
        },
        cancelled: () => mode === "abort" && count === 2,
    });
    if (mode === "abort") await expect(output).rejects.toMatchObject({name:"AbortError"});
    else await expect(output).resolves.toMatchObject({totalFrames:5});
    expect(mockAddFrame.mock.calls.map(([,i]) => i)).toEqual(mode === "abort" ? [0,1] : [0,1,2,3,4]);
    expect(par).toMatchObject({frame:2.5, time:2.5/30, paused:false});
    expect(Globals.capturingVideo).toBe(false);
    expect(mockDispose).toHaveBeenCalledTimes(1);
});

test.each([false, true])("viewport render includes frame skip indicators only on request (%s)", async include => {
    if (include) manager.includeFrameSkipIndicator = true;
    manager.backgroundLoadingMode = "off";
    const draws = [];
    view.renderCanvas.mockImplementation(() => draws.push(Globals.showFrameSkipIndicator));
    await manager.exportViewportVideo({download: false});
    expect(new Set(draws)).toEqual(new Set([include]));
    expect(Globals.showFrameSkipIndicator).toBe(true);
});

test.each([null, "mainView"])("capture %s applies animated controls before node updates and restores the playhead", async viewId => {
    window.matchMedia ??= () => ({matches: false});
    const state = {fov: 60, pan: 0, focus: 0};
    const camera = guiMenus.camera = new GUI({autoPlace: false});
    const effects = guiMenus.effects = new GUI({autoPlace: false});
    camera._menuId = "camera";
    effects._menuId = "effects";
    try {
        allowAnimation(camera.add(state, "fov", 1, 90, 1));
        allowAnimation(camera.add(state, "pan", 0, 180, 1));
        allowAnimation(effects.add(state, "focus", 0, 10, 0.1));
        loadTimeline([
            {menu: "camera", path: "fov", keys: [[1, 50], [5, 10]]},
            {menu: "camera", path: "pan", keys: [[1, 60], [5, 80]]},
            {menu: "effects", path: "focus", keys: [[1, 0], [5, 4]]},
        ]);
        applyTimeline();
        const initial = {...state};
        const draws = [];
        let pose;
        NodeMan.add("observer", {update() { pose = [state.fov, state.pan, state.focus]; }});
        view.renderCanvas.mockImplementation(() => draws.push(pose));
        manager.backgroundLoadingMode = "off";
        const frames = [1, 5, 3, 3, 1];
        const plan = {totalFrames: frames.length, totalSourceFrames: 5, frameAt: i => frames[i], fps: 30};
        await manager.exportViewportVideo({download: false, viewId, plan});
        expect(draws.slice(-frames.length)).toEqual([
            [50, 60, 0], [10, 80, 4], [30, 70, 2], [30, 70, 2], [50, 60, 0],
        ]);
        expect(state).toEqual(initial);
    } finally {
        disposeTimeline();
        camera.destroy();
        effects.destroy();
        delete guiMenus.camera;
        delete guiMenus.effects;
    }
});

test("a nested capture or a failed pane cannot leak viewport movie settings to another draw", () => {
    const nested = {renderCanvas: () => expect(Globals.viewportVideoDraw).toBeNull()};
    const outer = {renderCanvas() {
        expect(Globals.viewportVideoDraw.view).toBe(outer);
        drawCaptureView(nested, 1);
        expect(Globals.viewportVideoDraw.view).toBe(outer);
        throw new Error("render stopped");
    }};
    expect(() => drawCaptureView(outer, 1, {viewportVideo: true})).toThrow("render stopped");
    expect(Globals.viewportVideoDraw).toBeNull();
});

test.each(["abort", "error"])("%s restores playback and releases the encoder", async reason => {
    mockAddFrame.mockImplementationOnce(() => {
        if (reason === "error") throw new Error("encoder stopped");
        document.getElementById("exportAbort").click();
    });
    const task = manager.exportViewportVideo({download: false});
    if (reason === "error") await expect(task).rejects.toThrow("encoder stopped");
    else await expect(task).resolves.toBeNull();
    expect(mockAddFrame).toHaveBeenCalledTimes(1);
    expect(mockDispose).toHaveBeenCalledTimes(1);
    expect(Globals.capturingVideo).toBe(false);
    expect(Globals.viewportVideoDraw).toBeNull();
    expect(par).toMatchObject({frame:2.5, time:2.5/30, paused:false});
    expect(document.getElementById("exportProgress")).toBeNull();
});

test("a competing capture cannot take the playhead from the first", () => {
    const end = beginVideoCapture();
    try {
        expect(() => beginVideoCapture()).toThrow(/controlling playback/);
        expect(Globals.capturingVideo).toBe(true);
    } finally { end(); }
    expect(par.paused).toBe(false);
});

test("the viewport preview composites the same panes, letterboxing and overlays as the encoder", async () => {
    window.matchMedia ??= () => ({matches: false});
    jest.replaceProperty(ViewMan, "topPx", 26);
    jest.replaceProperty(window, "devicePixelRatio", 2);
    manager.retinaExport = true;
    manager.backgroundLoadingMode = "off";
    Object.assign(view, {topPx: 26, widthPx: 320, zIndex: 1});
    const look = Object.assign(Object.create(Object.getPrototypeOf(view)), {
        id: "lookView2", cameraNode: {camera: new PerspectiveCamera()}, _effectivelyVisible: true,
        leftPx: 320, topPx: 26, widthPx: 320, heightPx: 360, zIndex: 2,
        canvas: document.createElement("canvas"), renderCanvas: jest.fn(),
    });
    Object.assign(look.canvas.style, {width: "320px", height: "180px", top: "90px"});
    const overlay = {
        id: "labels", overlayView: view, _effectivelyVisible: true, transparency: 0.5,
        canvas: document.createElement("canvas"), renderCanvas: jest.fn(),
    };
    const hidden = {id: "hidden", _effectivelyVisible: false, renderCanvas: jest.fn()};
    const orphan = {...overlay, id: "hiddenLabels", overlayView: hidden, renderCanvas: jest.fn()};
    // Deliberately register out of draw order.
    mockViews.unshift(look, overlay, hidden, orphan);
    const draws = [];
    const sources = new Map([view, look, overlay].map(v => [v.canvas, v.id]));
    HTMLCanvasElement.prototype.getContext.mockReturnValue({
        globalAlpha: 1, fillRect() {}, clearRect() {},
        drawImage(source, ...rect) {
            if (sources.has(source)) draws.push([sources.get(source), this.globalAlpha, ...rect]);
        },
    });
    const pending = jest.fn(() => ({hasPending: false}));
    NodeMan.add("buildings3DTiles", {getPendingLoadState: pending});
    const menu = new GUI({autoPlace: false});
    const entry = await manager.setupMenu(menu);
    expect(menu.folders).toHaveLength(0);
    expect(menu.controllers).toHaveLength(1);
    expect(entry._name).toBe("Render Video");
    manager.videoExportView = "missing";
    const request = entry.object.renderVideo();
    await new Promise(resolve => setTimeout(resolve, 0));
    const preview = document.querySelector("canvas[data-render-preview]");
    const sample = draws.splice(0);
    window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
    await request;
    menu.destroy();
    expect(preview).toMatchObject({width: 1280, height: 720});
    expect(sample).toEqual([
        ["mainView", 1, 0, 0, 640, 720],
        ["labels", 0.5, 0, 0, 640, 720],
        ["lookView2", 1, 640, 180, 640, 360],
    ]);
    expect(pending).toHaveBeenCalledWith(["lookView2", "mainView"]);
    expect(mockAddFrame).not.toHaveBeenCalled();
    mockAddFrame.mockImplementation(canvas => {
        expect(canvas).toMatchObject({width: preview.width, height: preview.height});
        expect(draws.splice(0).slice(-sample.length)).toEqual(sample);
    });
    await manager.exportViewportVideo({download: false});
    expect(mockAddFrame).toHaveBeenCalledTimes(5);
    expect(hidden.renderCanvas).not.toHaveBeenCalled();
    expect(orphan.renderCanvas).not.toHaveBeenCalled();
});

test.each(["Cancel", "Escape"])("%s closes a repeated viewport request without waiting for tiles", async action => {
    manager.videoExportView = view.id;
    manager.waitForBackgroundLoading = true;
    const pending = jest.fn(() => ({hasPending: false}));
    NodeMan.add("tiles", {getPendingLoadState: pending});
    const request = manager.promptExportSettings("Render Preview", {target: "viewport"});
    await expect(manager.promptExportSettings("Render Preview", {target: "viewport"})).resolves.toBeNull();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.querySelectorAll("[data-render-dialog]")).toHaveLength(1);
    expect(pending).not.toHaveBeenCalled();
    expect(view.renderCanvas).toHaveBeenCalledTimes(1);
    const cancel = [...document.querySelectorAll("[data-render-dialog] button")]
        .find(button => button.textContent === "Cancel");
    if (action === "Escape") window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
    else cancel.click();
    await expect(request).resolves.toBeNull();
    expect(document.querySelector("[data-render-dialog]")).toBeNull();
    expect(mockAddFrame).not.toHaveBeenCalled();
    expect(par).toMatchObject({frame: 2.5, time: 2.5 / 30, paused: false});
});

test("the preview refreshes through the last tile and preserves a newly restored playhead", async () => {
    jest.useFakeTimers();
    try {
        manager.videoExportView = view.id;
        manager.backgroundLoadingMode = "full";
        let loading = true;
        NodeMan.add("buildings3DTiles", {getPendingLoadState: () => ({hasPending: loading})});
        const request = manager.promptExportSettings("Render Preview", {target: "viewport"});
        await jest.advanceTimersByTimeAsync(0);
        expect(view.renderCanvas).toHaveBeenCalledTimes(1);
        par.frame = 4;
        par.time = 4 / 30;
        await jest.advanceTimersByTimeAsync(750);
        expect(view.renderCanvas).toHaveBeenLastCalledWith(4);
        loading = false;
        await jest.advanceTimersByTimeAsync(2000);
        expect(view.renderCanvas).toHaveBeenCalledTimes(3);
        expect(document.querySelector("[data-render-dialog]").textContent).toContain("Frame 4");
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
        await expect(request).resolves.toBeNull();
        expect(par).toMatchObject({frame: 4, time: 4 / 30, paused: false});
    } finally {
        jest.useRealTimers();
    }
});

describe("interactive render preview", () => {
    const field = label => document.querySelector(`[data-render-dialog] [aria-label="${label}"]`);
    const click = name => [...document.querySelectorAll("[data-render-dialog] button")]
        .find(el => el.textContent === name && !el.closest("[hidden]")).click();
    const key = (key, shiftKey = false) => window.dispatchEvent(new KeyboardEvent("keydown", {key, shiftKey}));
    const scrub = value => {
        const range = field("Preview timeline");
        range.value = value;
        range.dispatchEvent(new Event("input"));
    };
    const advance = (ms = 1) => jest.advanceTimersByTimeAsync(ms);
    function addVideo() {
        const video = {
            id: "video", canvas: document.createElement("canvas"),
            widthPx: 320, heightPx: 180, renderCanvas: jest.fn(),
            startOffsetSeconds: 2 / 30,
            videoData: {frames: 3, originalFps: 30},
            streamFrame: frame => Math.max(0, frame - 2),
            drawAdjustedSourceFrame: jest.fn((frame, canvas) => {
                canvas.width = 960;
                canvas.height = 492;
                return true;
            }),
        };
        NodeMan.add(video.id, video);
        mockViews.push(video);
        return video;
    }

    beforeEach(() => {
        jest.useFakeTimers();
        window.localStorage.clear();
    });

    afterEach(async () => {
        if (document.querySelector("[data-render-dialog]")) key("Escape");
        await advance();
        jest.useRealTimers();
    });

    describe("script target", () => {
        let sv, tiles, video;
        beforeEach(() => {
            video = addVideo();
            video.videoData.waitForFrame = jest.fn();
            video.setVisibleRaw = visible => { video.visible = visible; };
            view.setVisibleRaw = visible => { view.visible = visible; };
            view.visible = true;
            NodeMan.add("mainView", view);
            NodeMan.add("mainCamera", view.cameraNode);
            tiles = {
                advanceExportTiles: jest.fn(() => ({pending: false, changed: false, backlog: 0})),
                getPendingLoadState: jest.fn(() => ({hasPending: false})),
            };
            NodeMan.add("buildings3DTiles", tiles);
            sv = Globals.scriptedVideo = {
                outW: 1920, outH: 1080, outFps: 60, motionBlurSamples: 1, superSample: 1, terrainDetail: 1,
                tabs: [{name: "Held frame"}], activeTab: 0, totalDuration: 0.05, _currentT: 0,
                parse: async () => [], prepare() {}, _exitAllModes() {}, _enterScriptedMode: () => jest.fn(),
                sitFrameAt: () => 4, applySettingsForTime() {}, _drawTexts: jest.fn(),
                applyCameraForTime(t) { view.camera.position.x = 100 + t; },
                viewOpacityAt: () => 1,
                activeLayoutAt: t => ({
                    mainView: {left: t === 0 ? -1 : 0, top: 0, width: 1, height: 1},
                    video: {left: 0.5, top: 0.5, width: 0.5, height: 0.5},
                }),
            };
        });
        afterEach(() => { delete Globals.scriptedVideo; });

        // Use the real frame plan, compositor and material selector with one
        // submitted mesh. Main is offscreen on the first of three frames.
        function photoScene() {
            const load = jest.spyOn(TextureLoader.prototype, "loadAsync").mockImplementation(async () => new Texture());
            const getImageData = jest.fn();
            HTMLCanvasElement.prototype.getContext.mockImplementation(function () {
                return {canvas: this, fillRect() {}, drawImage() {}, clearRect() {}, getImageData};
            });
            const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
            const scene = {};
            const submit = jest.fn();
            view.renderer = {renderBufferDirect: submit, debug: {checkShaderErrors: false},
                getPixelRatio: () => 1, setPixelRatio() {}, getCurrentViewport: v => v.set(0, 0, 1920, 1080)};
            view.renderCanvas.mockImplementation(() => {
                const draw = () => view.renderer.renderBufferDirect(view.camera, scene, mesh.geometry, mesh.material, mesh);
                if (view.scriptPhotoPass) view.scriptPhotoPass.world(view, scene, draw);
                else draw();
            });
            const plans = jest.spyOn(require("../src/scriptedVideo/ScriptRenderer"), "scriptRenderPlan");
            return {submit, mesh, load, getImageData, plans};
        }

        test("each visible Main sample draws once without reading back canvas pixels", async () => {
            jest.useRealTimers();
            const {submit, mesh, getImageData} = photoScene();
            sv.photorealistic = true;
            sv.motionBlurSamples = 2;
            const result = await manager.exportScriptVideo(sv, {download: false});
            expect(result.totalFrames).toBe(3);
            expect(submit).toHaveBeenCalledTimes(4);
            for (const [, , geometry, material, object] of submit.mock.calls) {
                expect(object).toBe(mesh);
                expect(geometry).toBe(mesh.geometry);
                expect(material).not.toBe(mesh.material);
            }
            expect(getImageData).not.toHaveBeenCalled();
            expect(view.scriptPhotoPass).toBeUndefined();
            expect(view.renderer.renderBufferDirect).toBe(submit);
            expect(mockAddFrame).toHaveBeenCalledTimes(3);
            jest.useFakeTimers();
        });

        test("a texture first needed mid-frame restarts all motion samples before encoding", async () => {
            jest.useRealTimers();
            sv.photorealistic = true;
            sv.motionBlurSamples = 2;
            const {mesh, load, submit} = photoScene();
            mesh.userData.parameters = {vehicleType: "car"};
            mesh.material.name = "Body paint";
            const camera = sv.applyCameraForTime;
            sv.applyCameraForTime = t => {
                camera(t);
                mesh.modelViewMatrix.makeTranslation(0, 0, t < 1.5 / 60 ? -10000 : -4);
            };
            const samples = [];
            submit.mockImplementation(() => samples.push(Math.round(sv._currentT * 120)));
            load.mockImplementation(async () => {
                expect(view.scriptPhotoPass).toBeUndefined();
                expect(mockAddFrame).toHaveBeenCalledTimes(1);
                expect(samples).toEqual([2, 3]);
                return new Texture();
            });
            await manager.exportScriptVideo(sv, {download: false});
            expect(load).toHaveBeenCalledTimes(1);
            expect(load).toHaveBeenCalledWith(expect.stringContaining("/ScriptMaterials/clearcoat-v1.webp"));
            expect(samples).toEqual([2, 3, 2, 3, 4, 5]);
            expect(submit.mock.calls[1][3]).toBe(mesh.material);
            expect(submit.mock.calls[3][3]).not.toBe(mesh.material);
            expect(mockAddFrame.mock.calls.map(([, index]) => index)).toEqual([0, 1, 2]);
            jest.useFakeTimers();
        });

        test.each([
            ["texture", /Script frame 1.*helicopter/],
            ["shader", /shader failed/],
        ])("a %s error stops capture before encoding the affected frame and releases hooks", async (failure, error) => {
            jest.useRealTimers();
            const {mesh, submit, load} = photoScene();
            if (failure === "texture") {
                mesh.userData.md900Preset = true;
                mesh.material.name = "Midnight navy";
                load.mockRejectedValueOnce(new Error("missing"));
            } else {
                submit.mockImplementationOnce(() => view.renderer.debug.onShaderError());
            }
            await expect(manager.exportScriptVideo(sv, {download: false, photorealistic: true})).rejects.toThrow(error);
            expect(mockAddFrame).toHaveBeenCalledTimes(1);
            expect(view.scriptPhotoPass).toBeUndefined();
            expect(view.renderer.renderBufferDirect).toBe(submit);
            expect(view.renderer.debug.checkShaderErrors).toBe(false);
            expect(view.renderer.debug.onShaderError).toBeUndefined();
            expect(Globals.capturingVideo).toBe(false);
            expect(Globals.scriptedVideoRendering).toBe(false);
            jest.useFakeTimers();
        });

        test("a video-only layout preserves reverse playback and skips all material requests", async () => {
            jest.useRealTimers();
            const {load, getImageData} = photoScene();
            sv.activeLayoutAt = () => ({video: {left: 0, top: 0, width: 1, height: 1}});
            sv.sitFrameAt = t => 4 - Math.round(t * 60);
            await manager.exportScriptVideo(sv, {download: false, photorealistic: true});
            expect(video.renderCanvas.mock.calls.slice(-3).map(([frame]) => frame)).toEqual([4, 3, 2]);
            expect(view.renderCanvas).not.toHaveBeenCalled();
            expect(load).not.toHaveBeenCalled();
            expect(getImageData).not.toHaveBeenCalled();
            jest.useFakeTimers();
        });

        test("photorealistic preview is script only, follows scrubbing and cancels cleanly", async () => {
            const {plans} = photoScene();
            sv.photorealistic = true;
            const request = manager.openRenderPreview();
            await advance();
            const toggle = field("Photorealistic");
            expect(toggle.closest("[hidden]")).toBeTruthy();
            click("Script");
            await advance();
            expect(toggle.checked).toBe(true);
            expect(toggle.closest("[hidden]")).toBeNull();
            toggle.click();
            await advance();
            expect(plans.mock.calls.at(-1)[1].photorealistic).toBe(false);
            scrub(2);
            await advance();
            toggle.click();
            await advance();
            const options = plans.mock.calls.at(-1)[1];
            expect(options.photorealistic).toBe(true);
            expect(Object.isFrozen(options)).toBe(true);
            expect(field("Preview timeline").value).toBe("2");
            const note = document.querySelector("[data-render-dialog] .rp-note");
            expect(note.textContent).not.toContain("No eligible Main or Look surfaces");
            scrub(0);
            await advance();
            expect(note.textContent).toContain("No eligible Main or Look surfaces in this frame");
            toggle.click();
            await advance();
            click("Viewport");
            await advance();
            expect(field("Recorded off a screen").closest("[hidden]")).toBeNull();
            click("Cancel");
            await request;
            expect(sv.photorealistic).toBe(true);
            expect(Globals.scriptedVideoRendering).toBe(false);
        });

        test("accept freezes the script choice and bypasses post-composite filters", async () => {
            photoScene();
            const render = jest.spyOn(manager, "exportScriptVideo").mockResolvedValue({});
            const request = manager.openRenderPreview("script");
            await advance();
            // An existing choice must not be applied behind the hidden controls.
            field("Recorded off a screen").click();
            field("Photorealistic").click();
            await advance();
            expect(field("Recorded off a screen").closest("[hidden]")).toBeTruthy();
            expect(field("Output resolution").closest("details").hidden).toBe(true);
            click("Render Video");
            await request;
            const {scriptOptions, videoFilter} = render.mock.calls[0][1];
            expect(scriptOptions.photorealistic).toBe(true);
            expect(Object.isFrozen(scriptOptions)).toBe(true);
            expect(sv.photorealistic).toBe(true);
            expect(videoFilter.screen).toBeUndefined();
            expect(videoFilter.signal).toBeUndefined();
            expect(videoFilter.encoding).toBeDefined();
        });

        test("opting out for one render keeps the script setting and skips material loads", async () => {
            jest.useRealTimers();
            const {submit, mesh, load} = photoScene();
            mesh.userData.parameters = {vehicleType: "car"};
            mesh.material.name = "Body paint";
            mesh.modelViewMatrix.makeTranslation(0, 0, -4);
            sv.photorealistic = true;
            await manager.exportScriptVideo(sv, {download: false, photorealistic: false});
            expect(sv.photorealistic).toBe(true);
            expect(sv._renderProgress).toMatchObject({done: true, i: 3, error: null});
            expect(load).not.toHaveBeenCalled();
            expect(submit).toHaveBeenCalledTimes(2);
            for (const call of submit.mock.calls) expect(call[3]).toBe(mesh.material);
            jest.useFakeTimers();
        });

        test.each([{signal: {format: "vhs"}}, {screen: {enabled: true}}])(
            "photorealistic script export rejects an active filter %j before encoding", async videoFilter => {
                const request = manager.exportScriptVideo(sv, {download: false, photorealistic: true, videoFilter});
                await expect(request).rejects.toThrow("Turn off signal and screen effects");
                expect(sv._renderProgress).toMatchObject({done: true, error: expect.stringContaining("effects")});
                expect(mockAddFrame).not.toHaveBeenCalled();
            });

        test.each(["preview", "parse", "encode"])("script %s errors keep details out of the debug log", async phase => {
            const detail = 'include: no script tab named "PrivateTab-8371"';
            const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
            const error = jest.spyOn(console, "error").mockImplementation(() => {});
            if (phase === "encode") mockAddFrame.mockRejectedValueOnce(new Error(detail));
            else sv.parse = async () => [detail];
            if (phase === "preview") {
                const request = manager.openRenderPreview("script");
                await advance();
                expect(document.querySelector("[data-render-dialog]").textContent).toContain(detail);
                expect(document.querySelector(".rp-render").disabled).toBe(true);
                click("Cancel");
                await request;
                expect(warn.mock.calls).toEqual([["Render preview failed"]]);
                expect(error).not.toHaveBeenCalled();
            } else {
                jest.useRealTimers();
                try {
                    await manager.exportScriptVideo(sv);
                    expect(sv._renderProgress).toMatchObject({done: true, error: detail});
                    expect(document.querySelector('[aria-label="Error"] textarea').value).toContain(detail);
                    expect(error.mock.calls).toEqual([["Script render failed."]]);
                    expect(warn).not.toHaveBeenCalled();
                } finally {
                    key("Escape");
                    jest.useFakeTimers();
                }
            }
        });

        test("the script clock, captions and draft quality follow the shared preview and restore on Cancel", async () => {
            const request = manager.openRenderPreview();
            await advance();
            const x = view.camera.position.x;
            click("Script");
            await advance();
            expect(field("Preview timeline").max).toBe("2");
            expect(field("Background loading").value).toBe("balanced");
            expect(field("Bitrate (Mbit/s)").value).toBe("16");
            expect(field("Loops").closest("[hidden]")).toBeTruthy();
            expect(field("Resolution").value).toBe("1080");
            expect(par.frame).toBe(4);
            expect(video.videoData.waitForFrame).toHaveBeenLastCalledWith(2);
            scrub(2);
            await advance();
            expect(sv._drawTexts).toHaveBeenLastCalledWith(expect.anything(), 1920, 1080, 2 / 60);
            field("Resolution").value = "2160";
            field("Resolution").dispatchEvent(new Event("change"));
            await advance();
            expect(field("Bitrate (Mbit/s)").value).toBe("64");
            expect(sv._drawTexts).toHaveBeenLastCalledWith(expect.anything(), 3840, 2160, 2 / 60);
            click("Viewport");
            await advance();
            expect(Globals.scriptedVideoRendering).toBe(false);
            expect(view.camera.position.x).toBe(x);
            expect(field("Preview timeline").max).toBe("4");
            click("Cancel");
            await request;
            expect(sv.outH).toBe(1080);
            expect(view.scriptPixelRatio).toBeUndefined();
            expect(par).toMatchObject({frame: 2.5, time: 2.5 / 30, paused: false});
        });

        test("accept uses the selected script, common codec options and loading policy", async () => {
            const render = jest.spyOn(manager, "exportScriptVideo").mockResolvedValue({});
            const request = manager.openRenderPreview("script");
            await advance();
            field("Background loading").value = "full";
            field("Background loading").dispatchEvent(new Event("change"));
            field("Bitrate (Mbit/s)").value = "24";
            field("Bitrate (Mbit/s)").dispatchEvent(new Event("input"));
            field("Resolution").value = "2160";
            field("Resolution").dispatchEvent(new Event("change"));
            await advance();
            expect(field("Automatic bitrate").checked).toBe(false);
            click("Render Video");
            await request;
            expect(manager.backgroundLoadingMode).toBe("full");
            expect(sv.outW).toBe(3840);
            expect(render).toHaveBeenCalledWith(sv, {
                scriptOptions: expect.objectContaining({photorealistic: false, outW: 3840}),
                videoFilter: expect.objectContaining({
                    target: "script", encoding: expect.objectContaining({autoBitrate: false, bitrateMbps: 24}),
                }),
            });
        });

        test.each(["balanced", "off", "full"])("%s exports the actual scripted frames and waits only on visible cameras", async mode => {
            jest.useRealTimers();
            manager.backgroundLoadingMode = mode;
            const scriptTimes = [];
            mockAddFrame.mockImplementation(canvas => {
                expect(canvas).toMatchObject({width: 1920, height: 1080});
                scriptTimes.push(sv._currentT);
            });
            const result = await manager.exportScriptVideo(sv, {download: false});
            expect(result).toMatchObject({totalFrames: 3, filename: expect.stringContaining("_scripted_")});
            expect(scriptTimes).toEqual([0, 1 / 60, 2 / 60]);
            expect(mockAddFrame.mock.calls.map(([, index]) => index)).toEqual([0, 1, 2]);
            expect(mockEncoderOptions).toHaveBeenLastCalledWith(expect.objectContaining({bitrate: 16e6, fps: 60}));
            expect(tiles.advanceExportTiles).toHaveBeenCalledTimes(mode === "off" ? 0 : 2);
            if (mode !== "off") {
                expect(tiles.advanceExportTiles).toHaveBeenCalledWith(["mainView"], mode === "full", undefined);
                expect(tiles.getPendingLoadState).toHaveBeenCalledWith(["mainView"], {allowTileStreaming: mode === "balanced"});
            }
            expect(Globals.capturingVideo).toBe(false);
            expect(Globals.scriptedVideoRendering).toBe(false);
            expect(view.widthPx).toBe(640);
            expect(par).toMatchObject({frame: 2.5, time: 2.5 / 30, paused: false});
            jest.useFakeTimers();
        });
    });

    test("seeking and playback stay in the dialog and Cancel restores the project and settings", async () => {
        const request = manager.openRenderPreview();
        await advance();
        expect(field("Preview timeline").max).toBe("4");
        expect(field("Background loading").value).toBe("balanced");
        expect(field("Include Frame Skip Indicator").checked).toBe(false);
        expect(Globals.showFrameSkipIndicator).toBe(false);
        field("Include Frame Skip Indicator").click();
        await advance();
        expect(Globals.showFrameSkipIndicator).toBe(true);
        scrub(3);
        await advance();
        expect(par.frame).toBe(4);
        key("Home");
        await advance();
        expect(par.frame).toBe(1);
        key("ArrowRight");
        await advance();
        expect(par.frame).toBe(2);
        key(" ");
        await advance(80);
        key(" ");
        expect(par.frame).toBeGreaterThan(2);
        key("End");
        await advance(17);
        expect(par.frame).toBe(5);
        field("Loops").focus();
        key("ArrowLeft");
        await advance();
        expect(par.frame).toBe(5);
        field("Use HD/Retina Export").click();
        click("Cancel");
        await request;
        expect(par).toMatchObject({frame: 2.5, time: 2.5 / 30, paused: false});
        expect(manager.retinaExport).toBe(false);
        expect(manager.includeFrameSkipIndicator).toBe(false);
        expect(Globals.showFrameSkipIndicator).toBe(true);
        expect(mockAddFrame).not.toHaveBeenCalled();
    });

    test("new tiles redraw a paused handheld shot without moving the camera", async () => {
        // Exercise the real filter and inspect the uniforms sent to the GPU.
        const shots = [];
        jest.spyOn(require("../src/videoFilters/GLFilterContext"), "GLFilterContext")
            .mockImplementation((width, height) => ({
                canvas: {width, height}, gl: {flush() {}}, uploadSource() {}, dispose() {},
                program: name => name, createTarget: (width, height) => ({width, height}),
                run(program, uniforms) {
                    if (program !== "screen") return;
                    const {uFrame, uHandheld, uBeatPos, uExposure} = uniforms;
                    shots.push({uFrame, uHandheld, uBeatPos, uExposure});
                },
            }));
        NodeMan.add("buildings3DTiles", {getPendingLoadState: () => ({hasPending: true})});
        localStorage.setItem("sitrec-video-filter-settings", JSON.stringify({
            screen: {preset: "handheldRough", barrel: 0.09},
        }));
        const request = manager.openRenderPreview();
        await advance();
        field("Recorded off a screen").click();
        const barrel = field("Barrel distortion");
        expect(barrel).toMatchObject({min: "-0.3", max: "0.3", step: "0.005", value: "0.015"});
        barrel.value = "-0.05";
        barrel.dispatchEvent(new Event("input"));
        expect(barrel.parentElement.querySelector("input[type=number]").valueAsNumber).toBe(-0.05);
        field("Camera").value = "handheldRough";
        field("Camera").dispatchEvent(new Event("change"));
        expect(barrel.valueAsNumber).toBe(0.015);
        scrub(0);
        await advance();
        key(" ");
        await advance(80);
        key(" ");
        const playing = shots.at(-1);
        expect(playing.uFrame).toBeGreaterThan(0);
        expect(playing.uHandheld).not.toEqual(shots[0].uHandheld);
        const count = shots.length;
        await advance(2300);
        expect(shots.length).toBeGreaterThanOrEqual(count + 3);
        for (const repaint of shots.slice(count)) expect(repaint).toEqual(playing);
        key("ArrowRight");
        await advance();
        expect(shots.at(-1).uHandheld).not.toEqual(playing.uHandheld);
        key("ArrowLeft");
        await advance();
        expect(shots.at(-1).uHandheld).toEqual(playing.uHandheld);
        click("Cancel");
        await request;
    });

    test("an icon selects its own view and switching back to viewport exports the final choice", async () => {
        const other = Object.assign(Object.create(Object.getPrototypeOf(view)), {
            ...view, id: "lookView3", canvas: document.createElement("canvas"), exportVideo: jest.fn(),
        });
        mockViews.push(other);
        const exportViewport = jest.spyOn(manager, "exportViewportVideo").mockResolvedValue({});
        const request = manager.renderSingleViewVideo(other.id);
        await advance();
        expect(field("View to Render").value).toBe(other.id);
        expect(document.querySelector('[data-render-target="single"]').getAttribute("aria-pressed")).toBe("true");
        click("Viewport");
        field("Use HD/Retina Export").click();
        field("Background loading").value = "off";
        field("Background loading").dispatchEvent(new Event("change"));
        await advance();
        click("Render Video");
        await request;
        expect(exportViewport).toHaveBeenCalledTimes(1);
        expect(other.exportVideo).not.toHaveBeenCalled();
        expect(manager.retinaExport).toBe(true);
        expect(manager.backgroundLoadingMode).toBe("off");
        expect(manager.videoExportView).toBe("lookView");
    });

    test("a still uses the scrubbed frame without requiring a video encoder", async () => {
        delete global.VideoEncoder;
        const blob = new Blob(["image"], {type: "image/png"});
        const encode = jest.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (cb) {
            expect(par.frame).toBe(7);
            cb(blob);
        });
        manager.backgroundLoadingMode = "off";
        const request = manager.promptExportSettings("Render Preview", {target: "viewport"});
        await advance();
        expect(document.querySelector(".rp-render").textContent).toBe("Render Single Image");
        scrub(7);
        await advance();
        click("Render Single Image");
        await expect(request).resolves.toMatchObject({target: "viewport", imageBlob: blob, frame: 7, outputKind: "image"});
        expect(encode).toHaveBeenCalledTimes(1);
        expect(par.frame).toBe(2.5);
    });

    test("the source preview uses clip frames and draws annotations in project time", async () => {
        const video = addVideo();
        const annotation = {
            show: true, strokes: [{}], canvas: document.createElement("canvas"),
            renderToVideoCanvas: jest.fn(), renderCanvas: jest.fn(),
        };
        NodeMan.add("annotateOverlay", annotation);
        const exportSource = jest.spyOn(manager, "exportSourceVideo").mockResolvedValue();
        const request = manager.openRenderPreview("source");
        await advance();
        expect(field("Preview timeline").max).toBe("2");
        expect(document.querySelector("[data-render-preview]").width).toBe(960);
        key("End");
        await advance();
        expect(video.drawAdjustedSourceFrame).toHaveBeenLastCalledWith(2, expect.any(HTMLCanvasElement), false);
        field("Include Frame Skip Indicator").click();
        await advance();
        expect(video.drawAdjustedSourceFrame).toHaveBeenLastCalledWith(2, expect.any(HTMLCanvasElement), true);
        expect(annotation.renderToVideoCanvas).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), 4);
        click("Single Image");
        await advance();
        expect(document.querySelector('[data-render-target="frame"]').getAttribute("aria-pressed")).toBe("true");
        expect(video.renderCanvas).toHaveBeenLastCalledWith(4);
        scrub(3);
        await advance();
        expect(annotation.renderCanvas).toHaveBeenLastCalledWith(3);
        click("Video");
        await advance();
        click("Render Video");
        await request;
        expect(exportSource).toHaveBeenCalledWith(expect.objectContaining({target: "source"}));
        expect(manager.includeFrameSkipIndicator).toBe(true);
        expect(par.frame).toBe(2.5);
    });

    test("scrubbing a fade holds the chosen frame and restores the hidden overlay", async () => {
        addVideo();
        const opacity = [];
        const overlay = {
            id: "mirrorVideo", overlayView: view, visible: false, transparency: 0.25,
            canvas: document.createElement("canvas"), leftPx: 0, topPx: 0, widthPx: 640, heightPx: 360,
            setVisibleRaw(value) { this._effectivelyVisible = this.visible = value; },
            renderCanvas() { opacity.push(this.transparency); },
        };
        overlay.canvas.style.opacity = "0.25";
        mockViews.push(overlay);
        const exportFade = jest.spyOn(manager, "exportFadeVideo").mockResolvedValue();
        const request = manager.openRenderPreview();
        await advance();
        scrub(3);
        await advance();
        click("Render Fade");
        await advance();
        expect(field("Preview timeline").max).toBe("209");
        scrub(45);
        await advance();
        expect(par.frame).toBe(4);
        expect(opacity.at(-1)).toBeCloseTo(0.5);
        expect(overlay.visible).toBe(false);
        expect(overlay.canvas.style.opacity).toBe("0.25");
        expect(overlay.transparency).toBe(0.25);
        field("Render Whole Viewport").click();
        await advance();
        expect(document.querySelector(".rp-render").disabled).toBe(false);
        expect(opacity.at(-1)).toBeCloseTo(0.5);
        click("Render Video");
        await request;
        expect(exportFade).toHaveBeenCalledWith(expect.objectContaining({target: "fade"}), view.id, 4);
        expect(manager.fadeViewport).toBe(true);
        expect(par.frame).toBe(2.5);
    });

    test("Cancel interrupts the wait for a still and allows the next preview to open", async () => {
        NodeMan.add("buildings3DTiles", {getPendingLoadState: () => ({hasPending: true})});
        const encode = jest.spyOn(HTMLCanvasElement.prototype, "toBlob");
        const request = manager.promptExportSettings("Render Preview");
        await advance();
        click("Single Image");
        await advance();
        scrub(7);
        await advance();
        click("Render Single Image");
        await advance();
        expect(document.querySelector(".rp-render").disabled).toBe(true);
        click("Cancel");
        await advance(60);
        await expect(request).resolves.toBeNull();
        expect(encode).not.toHaveBeenCalled();
        expect(par.frame).toBe(2.5);
        const again = manager.openRenderPreview();
        await advance();
        expect(field("Preview timeline")).toBeTruthy();
        key("Escape");
        await again;
    });
});

describe("fullscreen render", () => {
    const savedMenu = Globals.menuBar;
    let exportViewport;
    beforeEach(() => {
        Globals.menuBar = {_hidden: false, toggleVisiblity() { this._hidden = !this._hidden; }};
        exportViewport = jest.spyOn(manager, "exportViewportVideo").mockImplementation(async () => {
            expect(Globals.menuBar._hidden).toBe(true);
        });
        document.exitFullscreen = jest.fn();
        document.documentElement.requestFullscreen = jest.fn(async () => {
            document.fullscreenElement = document.documentElement;
            document.dispatchEvent(new Event("fullscreenchange"));
        });
    });

    afterEach(() => {
        Globals.menuBar = savedMenu;
        delete document.fullscreenElement;
        delete document.exitFullscreen;
        delete document.documentElement.requestFullscreen;
    });

    test.each([false, true])("restores the original fullscreen state (already fullscreen %s)", async already => {
        if (already) document.fullscreenElement = document.documentElement;
        await manager.exportFullscreenViewportVideo();
        expect(exportViewport).toHaveBeenCalledTimes(1);
        expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(already ? 0 : 1);
        expect(document.exitFullscreen).toHaveBeenCalledTimes(already ? 0 : 1);
        expect(Globals.menuBar._hidden).toBe(false);
    });

    test("a rejected request leaves the menus usable without waiting for a change event", async () => {
        const error = jest.spyOn(require("../src/showError"), "showError").mockImplementation(() => {});
        document.documentElement.requestFullscreen.mockRejectedValue(new Error("denied"));
        await manager.exportFullscreenViewportVideo();
        expect(error).toHaveBeenCalledWith(expect.stringContaining("fullscreen"));
        expect(exportViewport).not.toHaveBeenCalled();
        expect(document.exitFullscreen).not.toHaveBeenCalled();
        expect(Globals.menuBar._hidden).toBe(false);
    });
});

test.each(["balanced", "full"])("%s viewport capture checks the frames it decoded across four overlapping clips", async mode => {
    manager.backgroundLoadingMode = mode;
    const frames = [0, 449, 450, 899, 900, 1799, 1800, 2849, 2850, 3149, 3150, 3749];
    const plan = {totalFrames: frames.length, totalSourceFrames: 3750, frameAt: i => frames[i], fps: 30};
    const sit = {fps: 30, frames: 3750, aFrame: 0, bFrame: 3749};
    setSit(sit);
    const clips = [[15, 2700], [0, 1800], [30, 900], [95, 900]].map(([startOffsetSeconds, count], i) => {
        let decoded;
        const id = i ? "video" + (i + 1) : "video";
        const clip = {id, startOffsetSeconds, videoData: {
            frames: count, originalFps: 30,
            waitForFrame: f => { decoded = f; },
            isFrameCached: jest.fn(f => {
                // Fail immediately if the settler asks for a frame the decoder
                // could never supply, instead of waiting for the real timeout.
                expect(clip.outsideClip(par.frame)).toBe(false);
                expect(f).toBe(decoded);
                return true;
            }),
        }};
        const {start, end} = clipRange(clip, sit);
        clip.outsideClip = f => f < start || f >= end;
        clip.streamFrame = f => clipFrame(clip, sit, f);
        NodeMan.add(id, clip);
        return clip;
    });
    clips[0].extraVideoViews = clips.slice(2);
    NodeMan.add("mirrorVideo", {...clips[0], id: "mirrorVideo"});
    const output = await manager.exportViewportVideo({download: false, plan, includeAudio: false});
    expect(output.totalFrames).toBe(frames.length);
    expect(mockAddFrame.mock.calls.map(([, f]) => f)).toEqual(frames);
    for (const clip of clips) {
        const checked = new Set(clip.videoData.isFrameCached.mock.calls.flat());
        expect(checked).toEqual(new Set(frames.filter(f => !clip.outsideClip(f)).map(clip.streamFrame)));
    }
});

test.each([0, 2])("Enough during default loading keeps only the %i completed frames", async completed => {
    NodeMan.add("tiles", {advanceExportTiles() {
        const stop = mockAddFrame.mock.calls.length === completed;
        if (stop) document.getElementById("exportEnough").click();
        return {pending: stop, changed: false, backlog: 1};
    }});
    const result = await manager.exportViewportVideo({download: false});
    if (completed) expect(result.totalFrames).toBe(completed);
    else expect(result).toBeNull();
    expect(mockAddFrame).toHaveBeenCalledTimes(completed);
    expect(mockDispose).toHaveBeenCalledTimes(1);
    expect(Globals.capturingVideo).toBe(false);
});

test.each(["full", "balanced"])("Abort interrupts a %s tile wait before the first encode", async mode => {
    manager.backgroundLoadingMode = mode;
    const advanceExportTiles = jest.fn(() => {
        document.getElementById("exportAbort").click();
        return {pending: true, changed: false, backlog: 1};
    });
    NodeMan.add("tiles", {advanceExportTiles});
    await expect(manager.exportViewportVideo({download: false})).resolves.toBeNull();
    expect(advanceExportTiles).toHaveBeenCalledTimes(1);
    expect(mockAddFrame).not.toHaveBeenCalled();
    expect(mockDispose).toHaveBeenCalledTimes(1);
    expect(Globals.capturingVideo).toBe(false);
    expect(document.getElementById("exportProgress")).toBeNull();
    expect(par).toMatchObject({frame: 2.5, time: 2.5 / 30, paused: false});
});
