/** @jest-environment jsdom */
import {PerspectiveCamera, Vector3} from "three";
import {GlobalDateTimeNode, Globals, NodeMan, setGlobalDateTimeNode, setNodeMan, setSit} from "../src/Globals";
import {par, resetPar} from "../src/par";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {VideoExportManager} from "../src/VideoExporter";
import {ViewMan} from "../src/CViewManager";
import {beginVideoCapture, drawCaptureView} from "../src/VideoCaptureFrame";
import {updateLockTrack} from "../src/updateLockTrack";
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";

// Exercise the real frame plan and both compositors without a GPU or codecs.
const mockViews = [];
const mockAddFrame = jest.fn();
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
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({fillRect() {}, drawImage() {}});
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
    const folder = await manager.setupMenu(menu, {skipPanorama: true});
    manager.videoExportView = "missing";
    const request = folder.controllers.find(c => c.property === "exportViewport").object.exportViewport();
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
    const request = manager.promptExportSettings("Render Viewport Video", {viewport: true});
    await expect(manager.promptExportSettings("Render Viewport Video", {viewport: true})).resolves.toBeNull();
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
        const request = manager.promptExportSettings("Render Viewport Video", {viewport: true});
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
