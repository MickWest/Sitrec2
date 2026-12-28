/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {Vector3} from "three";
import {addScriptedVideoMenu, deserializeScriptedVideo, serializeScriptedVideo} from "../src/CScriptedVideo";
import {ViewMan} from "../src/CViewManager";
import {Globals, guiMenus, NodeMan} from "../src/Globals";
import {par} from "../src/par";
import {sitrecAPI} from "../src/CSitrecAPI";
import {mouseInView} from "../src/ViewUtils";
import {runScriptViaWorker} from "../src/scriptedVideo/ScriptRunnerClient";
import {prepareEvents} from "../src/scriptedVideo/ScriptCameraEngine";

jest.mock("../src/Globals", () => ({
    Globals:{}, guiMenus:{}, NodeMan:{get:jest.fn(), list:{}}, setRenderOne:jest.fn(),
}));
jest.mock("../src/par", () => ({par:{paused:true}}));
jest.mock("../src/CViewManager", () => ({ViewMan:{
    get:jest.fn(), iterate() {}, updateZOrder() {}, computeEffectiveVisibility() {}, updateDOMVisibility() {}
}}));
jest.mock("../src/CSitrecAPI", () => ({sitrecAPI:{
    _resolveAnimatedControl:jest.fn(() => ({success:true})),
    _getAnimatedMenuValue:jest.fn(() => ({success:true, value:true})),
    _setAnimatedMenuValue:jest.fn()
}}));
jest.mock("../src/threeExt", () => ({}));
jest.mock("../src/LLA-ECEF-ENU", () => ({}));
jest.mock("../src/SphericalMath", () => ({
    getLocalUpVector: () => new (jest.requireActual("three").Vector3)(0, 0, 1)
}));
jest.mock("../src/scriptedVideo/ScriptCameraEngine", () => ({
    ...jest.requireActual("../src/scriptedVideo/ScriptCameraEngine"), prepareEvents:jest.fn()
}));
jest.mock("../src/scriptedVideo/ScriptRenderer", () => ({}));
jest.mock("../src/scriptedVideo/ScriptRunnerClient", () => ({runScriptViaWorker:jest.fn()}));
jest.mock("../src/scriptedVideo/ScriptEditorWindow", () => ({
    TABS_KEY:"test-script-tabs", DEFAULT_SCRIPT:"wait 1"
}));
jest.mock("../src/SurfaceInteraction", () => ({registerSurfaceInteraction:()=>()=>{}}));
jest.mock("../src/PageStructure", () => ({getControlsContainer:()=>globalThis.document.getElementById("ControlsBottom")}));

const model = {events:[{type:"wait", line:1, dur:5, start:0}], cameraBeats:[], errors:[], totalDuration:5, numLanes:1};
const editor = () => ({
    _content:{}, textarea:{value:"wait 5"}, getText() { return this.textarea.value; },
    _refreshTabs() {}, _renderBackdrop() {}, updateSelectionDetails() {}, setStatus() {}, cursorLine1:()=>1
});
let sv;
beforeEach(() => {
    document.body.innerHTML = '<div id="Content"></div><div id="ControlsBottom"><div id="slider" style="display:flex"></div></div>';
    ViewMan.container = document.getElementById("Content");
    jest.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue({clearRect() {}});
    jest.spyOn(window,"requestAnimationFrame").mockReturnValue(17);
    jest.spyOn(window,"cancelAnimationFrame").mockImplementation(()=>{});
    ViewMan.get.mockReturnValue(editor());
    NodeMan.get.mockReset();
    Object.assign(ViewMan, {widthPx:1920, heightPx:532, topPx:26, screenOffsetX:0});
    runScriptViaWorker.mockResolvedValue(model);
    prepareEvents.mockClear();
    sv = addScriptedVideoMenu(()=>{});
});

afterEach(() => {
    sv.resetForSitch();
    jest.restoreAllMocks();
});

test("new script managers default to materials unless software rendering was detected", () => {
    expect(sv.photorealistic).toBe(true);
    Globals.softwareRendererDetected = true;
    try {
        expect(new sv.constructor().photorealistic).toBe(false);
    } finally {
        delete Globals.softwareRendererDetected;
    }
});

test("embedded images round trip without loading the editor and decode once before drawing", async () => {
    const decode = jest.fn().mockResolvedValue(undefined);
    const image = {decode, naturalWidth:800, naturalHeight:450};
    jest.spyOn(window,"Image").mockImplementation(() => image);
    const images = [{name:"A",dataURL:"data:image/webp;base64,YWJj"}];
    deserializeScriptedVideo({script:'image "A" 3', images});
    expect(serializeScriptedVideo().images).toEqual(images);
    expect(decode).not.toHaveBeenCalled();
    const slide = {type:"image",name:"A",line:2,start:0,dur:3,options:{}};
    const events = [{type:"world",start:0,from:"f42",to:"f42"}, slide, {...slide},
        {type:"text",text:"Caption",start:0,dur:3}];
    runScriptViaWorker.mockResolvedValue({...model, events, cameraBeats:[], errors:[]});
    expect(await sv.parse()).toEqual([]);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(sv._buildTimeMap(100,0,99).frameAt(2)).toBe(42);
    const order = [];
    const ctx = {save(){}, restore(){}, globalAlpha:1, measureText:()=>({width:40}),
        drawImage:()=>order.push("image"), strokeText(){}, fillText:()=>order.push("text")};
    sv._drawTexts(ctx,800,450,1);
    expect(order).toEqual(["image","image","text"]);
    sv.resetForSitch();
    expect(sv.images.serialize()).toEqual([]);
});

test("unused images survive a save but removing the last one cannot revive the loaded library", () => {
    const saved = {script:"wait 1", images:[{name:"Private slide", dataURL:"data:image/png;base64,YWJj"}]};
    deserializeScriptedVideo(saved);
    expect(serializeScriptedVideo(saved).images).toEqual(saved.images);
    sv.images.assets.delete("Private slide");
    expect(serializeScriptedVideo(saved)).toBeNull();
    expect(saved.images).toHaveLength(1);
});

test("missing images report the script line and do not trigger a network request", async () => {
    const create = jest.spyOn(window,"Image");
    const events = [{type:"image",name:"Unknown",line:6,start:0,dur:3,options:{}}];
    runScriptViaWorker.mockResolvedValue({...model, events, cameraBeats:[], errors:[]});
    expect(await sv.parse()).toEqual(['line 6: Missing image "Unknown"']);
    expect(create).not.toHaveBeenCalled();
    expect(events[0].invalid).toBe(true);
});

test("building the Scripting menu leaves the editor and script worker unloaded", () => {
    const previousDock = sv.dockController;
    const video = guiMenus.video = {};
    for (const name of ["addFolder", "close", "perm", "tooltip", "add", "name", "onChange", "asAction"]) {
        video[name] = jest.fn().mockReturnThis();
    }
    jest.spyOn(sv.timeline, "attachKeyZoom").mockImplementation(() => {});
    runScriptViaWorker.mockClear();
    try {
        sv.setupMenu();
        expect(video.addFolder).toHaveBeenCalledWith("Scripting");
        expect(sv.editor).toBeNull();
        expect(runScriptViaWorker).not.toHaveBeenCalled();
    } finally {
        sv.dockController = previousDock;
        delete guiMenus.video;
    }
});

test("a script restored into an existing editor refreshes its timeline", async () => {
    const ed = sv.ensureEditor();
    deserializeScriptedVideo({script:"wait 5\n# updated"});
    await Promise.resolve();
    expect(ed.textarea.value).toBe("wait 5\n# updated");
    expect(sv.totalDuration).toBe(5);
});

test("editor docking defaults on and persists independently of the sitch", () => {
    const key = "sitrec_script_editor_docked";
    expect(sv.dockScriptEditor).toBe(true);
    const syncDock = jest.fn();
    sv.editor = {syncDock};
    try {
        sv.setEditorDocked(false);
        expect(localStorage.getItem(key)).toBe("false");
        expect(syncDock).toHaveBeenCalledTimes(1);
        sv.resetForSitch();
        expect(sv.dockScriptEditor).toBe(false);
    } finally {
        sv.setEditorDocked(true);
        localStorage.removeItem(key);
    }
});

test("duration reflow leaves playback and the editor alone and ignores a late result after cancellation", async () => {
    const seg = {...model.events[0], spans:{dur:{start:5, end:6}}};
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[seg]});
    await sv.parse();
    const map = sv.timeMap();
    const save = jest.spyOn(sv, "_saveScript");
    const widget = sv.timeline;
    const canvas = {clientWidth:500, clientHeight:120, style:{}};
    widget._beginDurationDrag(canvas, {clientX:500, preventDefault() {}}, seg);
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[{...seg, dur:4}], totalDuration:4});
    widget._gestureMove({clientX:400});
    const drag = widget._durationDrag;
    await drag.pending;
    expect(runScriptViaWorker).toHaveBeenLastCalledWith("wait 4", expect.anything());
    expect(drag.preview.totalDuration).toBe(4);
    expect(drag.preview.timeMap()).not.toBe(map);
    expect(sv.timeMap()).toBe(map);
    expect(sv.totalDuration).toBe(5);
    widget._gestureMove({clientX:300});
    widget._gestureEnd(null, "rollback");
    await drag.pending;
    expect(widget._durationDrag).toBeNull();
    expect(drag.previewDur).toBe(4);
    expect(widget._timelineGeom(canvas).total).toBe(5);
    expect(sv.getScriptText()).toBe("wait 5");
    expect(save).not.toHaveBeenCalled();
});

test("a cut and caption accumulated just past a frame start on that frame", async () => {
    const start = 141.66666666666669, edge = 8500 / 60;
    const beat = {type:"wait", start, dur:8, line:3};
    const caption = {type:"text", start, dur:4, line:4};
    const offGrid = {type:"text", start:start + .001, dur:2, line:5};
    const events = [{type:"cut", start, dur:0, line:2}, beat, caption, offGrid];
    runScriptViaWorker.mockResolvedValueOnce({...model, events, cameraBeats:[events[0], beat], totalDuration:start + 8});
    await sv.parse();
    expect(sv.totalDuration).toBe(8980 / 60);
    expect(sv.cameraBeats[1].start).toBe(edge);
    expect(sv._continuousRunAt(edge)[0]).toBe(edge);
    expect(sv._continuousRunAt(edge - 1e-7)[0]).toBe(0);
    expect(caption.start).toBe(edge);
    expect(offGrid.start).toBe(start + .001);
});

test.each([
    ["orbit", {degrees:45}], ["zoom", {endDist:12}], ["ride", {lookAt:"car", height:6, back:18}]
])("a smoothed %s holds the moving subject at the current fractional time, even next to a cut", async (type, args) => {
    const pos = f => new Vector3(f * 4, .02 * f * f, 0);
    NodeMan.get.mockImplementation(id => id === "Track_car" ? {p:pos} : null);
    jest.spyOn(sv, "sitFrameAt").mockImplementation(t => 30 * t);
    jest.spyOn(sv, "_clampAboveGround").mockImplementation(p => p);
    const beat = {type, target:"car", start:0, dur:2, ...args};
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[beat], cameraBeats:[beat], totalDuration:2});
    await sv.parse();
    prepareEvents.mockImplementationOnce(jest.requireActual("../src/scriptedVideo/ScriptCameraEngine").prepareEvents);
    sv.prepare();
    for (const t of [0, 1/60, .75, 2 - 1/60]) {
        const {pose} = sv._smoothedCamera(t);
        expect(pose.lookTarget.distanceTo(pos(t * 30))).toBeLessThan(1e-9);
        expect(pose.position.distanceTo(pose.lookTarget)).toBeGreaterThan(0);
    }
});

test("a change of subject keeps the blended camera path", async () => {
    await sv.parse();
    jest.spyOn(sv, "_clampAboveGround").mockImplementation(p => p);
    jest.spyOn(sv, "computeCamera").mockImplementation(t => {
        const x = t < 2 ? 0 : 100;
        return {camId:"mainCamera", centeredTarget:t < 2 ? "one" : "two",
            pose:{position:new Vector3(x, 0, 20), lookTarget:new Vector3(x, 0, 0), fov:45}};
    });
    const {pose} = sv._smoothedCamera(2);
    expect(pose.position.x).toBeGreaterThan(0);
    expect(pose.position.x).toBeLessThan(100);
    expect(pose.lookTarget.x).toBeCloseTo(pose.position.x);
});

test("selection distinguishes repeated blocks on one line and survives a reparse", () => {
    sv.events = [1, 2].map(start => ({line:10, type:"wait", start, dur:1}));
    sv.selectEvent(sv.events[1]);
    expect(sv.selectedEvent()).toBe(sv.events[1]);
    sv.events = sv.events.map(e => ({...e}));
    expect(sv.selectedEvent()).toBe(sv.events[1]);
    sv.selectEvent(null);
    expect(sv.selectedEvent()).toBeNull();
});

test("editor navigation seeks the visible block, keeps the caret and clears the outline on comments", async () => {
    const ed = sv.ensureEditor();
    ed.selectLine = jest.fn();
    const events = [
        {type:"view", line:1, start:0, dur:0, view:"main"},
        {type:"world", line:2, start:0, dur:0},
        {type:"ride", line:2, start:1, dur:1},
        {type:"ride", line:2, start:2, dur:1},
        {type:"text", line:3, start:3, dur:2, text:"A caption"}
    ];
    runScriptViaWorker.mockResolvedValue({...model, events, cameraBeats:events.slice(2, 4)});
    const click = async line => {
        ed.cursorLine1 = () => line;
        await sv._scrubToCursorLine();
        return [sv._currentT, sv.selectedEvent()];
    };
    expect(await click(2)).toEqual([1, events[2]]);
    expect(sv._previewPaused).toBe(true);
    expect(sv._selectedFromEditor).toBe(true);
    runScriptViaWorker.mockClear();
    prepareEvents.mockClear();
    sv.timeline.tlZoom = 2;
    sv.timeline.tlOffset = .5;
    expect(await click(3)).toEqual([3, events[4]]);
    expect(sv.timeline.tlOffset).toBeCloseTo(1.75);
    expect(await click(4)).toEqual([3, null]);
    expect(await click(1)).toEqual([0, events[0]]);
    expect(runScriptViaWorker).not.toHaveBeenCalled();
    expect(prepareEvents).not.toHaveBeenCalled();
    expect(ed.selectLine).not.toHaveBeenCalled();
    sv.selectEvent(events[3]);
    expect(sv._selectedFromEditor).toBe(false);
    expect(sv.selectedEvent()).toBe(events[3]);
});

test("a seek synchronizes the scene and scripted camera even before the preview tick", async () => {
    const view = {visible:true, updateWH() {}, setVisible(v) { this.visible = v; }};
    NodeMan.get.mockImplementation(id => id === "mainView" ? view : undefined);
    jest.spyOn(sv, "sitFrameAt").mockImplementation(t => 100 + 30 * t);
    const samples = [];
    jest.spyOn(sv, "applyCameraForTime").mockImplementation(t => samples.push([t, par.frame]));
    await sv.startPreview(1, true);
    view.preRenderFunction();
    // A pointer event can land between the script and scene animation callbacks.
    sv._scrubTo(2.04);
    view.preRenderFunction();
    sv._scrubTo(.25);
    view.preRenderFunction();
    expect(samples).toEqual([[1, 130], [2.04, 161.2], [.25, 107.5]]);
});

test("stepping pauses and moves by output frames through a hold and a reversed shot", async () => {
    sv.outFps = 24;
    jest.spyOn(sv, "sitFrameAt").mockImplementation(t => t < 1 ? 80 : 80 - (t - 1) * 12);
    await sv.startPreview(1);
    const step = key => sv.handleStepKey(new KeyboardEvent("keydown", {key, code:key}));
    step("ArrowLeft");
    expect(sv._previewPaused).toBe(true);
    expect(sv._currentT).toBeCloseTo(23 / 24);
    expect(par.frame).toBe(80);
    step("ArrowRight");
    step("ArrowRight");
    expect(sv._currentT).toBeCloseTo(25 / 24);
    expect(par.frame).toBeCloseTo(79.5);
});

test.each([4, 100])("the scrollbar keeps the grab point and pans past a paused playhead at %dx", async zoom => {
    await sv.startPreview(2.5, true);
    const w = sv.timeline;
    w.tlZoom = zoom;
    const max = sv.totalDuration - sv.totalDuration / zoom;
    w.tlOffset = max / 2;
    const canvas = {clientWidth:400, clientHeight:80, clientLeft:1, clientTop:1,
        getBoundingClientRect:() => ({left:20, top:5, width:402, height:82})};
    const pointer = x => ({clientX:21 + x, clientY:83, preventDefault() {}});
    const width = Math.max(10, 400 / zoom);
    const travel = 400 - width;
    const grab = travel / 2 + 2;
    w._onTimelineMouseDown(canvas, pointer(grab), null);
    expect(w.tlOffset).toBe(max / 2);
    w._gestureMove(pointer(grab + 1));
    expect(w.tlOffset).toBeCloseTo(max / 2 + max / travel, 8);
    w._gestureMove(pointer(2));
    expect(w.tlOffset).toBe(0);
    w._gestureMove(pointer(travel + 2));
    w._gestureEnd(pointer(travel + 2));
    w.draw();
    expect(w.tlOffset).toBeCloseTo(max, 8);
    expect(sv._currentT).toBe(2.5);
    expect(sv._previewPaused).toBe(true);
    sv.togglePreviewPause();
    expect(w.tlOffset).toBeCloseTo(max / 2);
});

test("playback follows a visible playhead across an edge and respects a manual pan away", async () => {
    const now = jest.spyOn(performance, "now").mockReturnValue(0);
    const w = sv.timeline;
    w.tlZoom = 5;
    await sv.startPreview(.9);
    jest.spyOn(sv, "sitFrameAt").mockReturnValue(0);
    jest.spyOn(sv, "applyCameraForTime").mockImplementation(() => {});
    jest.spyOn(sv, "_drawPreviewOverlay").mockImplementation(() => {});
    const tick = window.requestAnimationFrame.mock.calls.at(-1)[0];
    now.mockReturnValue(200);
    tick();
    expect(w.tlOffset).toBeCloseTo(.6);
    const canvas = {clientWidth:500, getBoundingClientRect:() => ({left:0})};
    const press = {clientX:400, preventDefault() {}};
    w._beginScrollDrag(canvas, press);
    w._gestureEnd(press);
    now.mockReturnValue(300);
    tick();
    expect(w.tlOffset).toBeCloseTo(3.5);
    await sv._scrubTo(1.2);
    expect(w.tlOffset).toBeCloseTo(.7);
});

test("scrubbing away from a selected caption clears it even if the editor caret stays put", async () => {
    const ed = sv.ensureEditor();
    ed.cursorLine1 = () => 6;
    const captions = [
        {type:"text", line:3, start:.25, dur:3, text:"Opening"},
        {type:"text", line:6, start:23, dur:4.5, text:"Selected"},
        {type:"text", line:6, start:28, dur:2, text:"Same line, later"}
    ];
    runScriptViaWorker.mockResolvedValue({...model, events:captions, totalDuration:31});
    await sv.startPreview(23, true);
    sv.selectEvent(captions[1]);
    sv.sitFrameAt = () => 0;
    sv.applyCameraForTime = jest.fn();
    const ctx = {
        clearRect() {}, save() {}, restore() {}, strokeText() {}, measureText:() => ({width:10}),
        fillText:jest.fn()
    };
    HTMLCanvasElement.prototype.getContext.mockReturnValue(ctx);
    const tick = window.requestAnimationFrame.mock.calls.at(-1)[0];
    const drawAt = async time => {
        await sv._scrubTo(time);
        ctx.fillText.mockClear();
        tick();
        return ctx.fillText.mock.calls.map(([text]) => text);
    };
    expect(await drawAt(0)).toEqual([]);
    expect(await drawAt(1)).toEqual(["Opening"]);
    expect(await drawAt(23)).toEqual(["Selected"]);
    expect(await drawAt(27.5)).toEqual([]);
    expect(await drawAt(28)).toEqual(["Same line, later"]);
    expect(sv.selectedEvent()).toBe(captions[1]);
    // An ordinary frame keeps its fade at the same time as a paused edit.
    ctx.fillText.mockClear();
    sv._drawTexts(ctx, 960, 540, 23);
    expect(ctx.fillText).not.toHaveBeenCalled();
    sv._drawTexts(ctx, 960, 540, 23.125);
    expect(ctx.globalAlpha).toBeCloseTo(.25);
});

test("closing an earlier script keeps the current script and its edits selected", async () => {
    const ed = sv.ensureEditor();
    sv.tabs = [{name:"Unused", text:"wait 1"}, {name:"Current", text:"wait 3"}, {name:"Other", text:"wait 4"}];
    sv.activeTab = 1;
    ed.textarea.value = "wait 5";
    const parsed = jest.spyOn(sv, "doParse");
    sv.removeTab(0);
    await parsed.mock.results[0].value;
    expect(sv.tabs[sv.activeTab]).toEqual({name:"Current", text:"wait 5"});
    expect(sv._parsedScript).toBe("wait 5");
});

test("switching scripts during preview releases the previous script's visibility settings", async () => {
    const ed = sv.ensureEditor();
    ed.textarea.value = 'hide "Labels"';
    const hide = path => ({type:"hide", menu:null, path, value:false, start:0, line:1, dur:0});
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[hide("Labels")]});
    await sv.startPreview(1, true);
    sv.applySettingsForTime(1);
    expect(sitrecAPI._setAnimatedMenuValue).toHaveBeenLastCalledWith(null, "Labels", false);
    sitrecAPI._setAnimatedMenuValue.mockClear();
    ed.textarea.value = 'hide "Compass"';
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[hide("Compass")]});
    await sv.doParse();
    sv.applySettingsForTime(1);
    expect(sitrecAPI._setAnimatedMenuValue.mock.calls).toEqual([[null, "Labels", true], [null, "Compass", false]]);
    // An edit that keeps a control must not capture its scripted value.
    sitrecAPI._getAnimatedMenuValue.mockClear();
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[hide("Compass")]});
    await sv.doParse();
    sv.applySettingsForTime(1);
    expect(sitrecAPI._getAnimatedMenuValue).not.toHaveBeenCalled();
    expect(sitrecAPI._setAnimatedMenuValue).toHaveBeenCalledTimes(2);
    ed.textarea.value = "wait 5";
    await sv.doParse();
    sv.applySettingsForTime(1);
    expect(sitrecAPI._setAnimatedMenuValue).toHaveBeenLastCalledWith(null, "Compass", true);
    sv.stopPreview();
    expect(sitrecAPI._setAnimatedMenuValue).toHaveBeenCalledTimes(3);
});

test.each(["trackPath", "person"])("switching to a script with %s draws its caption with the next main frame", async type => {
    const originalPost = jest.fn();
    const main = {
        visible:true, postRenderFunction:originalPost, updateWH() {},
        setVisible(v) { this.visible = v; }
    };
    const nodes = {mainView:main, Track_test:{p:jest.fn()}, lookCamera:{camera:{}}};
    NodeMan.get.mockImplementation(id => nodes[id]);
    const target = type === "person" ? "look" : "test";
    sv.tabs = [{name:"Plain", text:"wait 5"}, {name:"Opening", text:`${type}("${target}", 3)\ntext("Opening", 4)\nwait 5`}];
    sv.activeTab = 0;
    await sv.startPreview(1, true);
    jest.spyOn(sv, "sitFrameAt").mockReturnValue(0);
    jest.spyOn(sv, "applyCameraForTime").mockImplementation(() => {});
    jest.spyOn(sv, "activeLayoutAt").mockReturnValue({mainView:{left:0, top:0, width:1, height:1}});
    const tick = window.requestAnimationFrame.mock.calls.at(-1)[0];
    const ctx = {
        clearRect:jest.fn(), save() {}, restore() {}, strokeText() {}, measureText:() => ({width:10}),
        fillText:jest.fn()
    };
    HTMLCanvasElement.prototype.getContext.mockReturnValue(ctx);
    tick();
    main.postRenderFunction();
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);

    // Changing scripts reparses the model without restarting preview.
    const layer = {type, ...(type === "person" ? {target} : {name:target}), options:{}, start:0, dur:3, line:1};
    const caption = {type:"text", text:"Opening", start:.25, dur:4, line:2};
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[layer, caption]});
    const parsed = jest.spyOn(sv, "doParse");
    sv.selectTab(1);
    await parsed.mock.results[0].value;
    const drawLayer = jest.spyOn(sv._mapLayers ?? sv._people, "draw").mockImplementation(() => {});
    tick();
    expect(ctx.fillText).not.toHaveBeenCalled();
    main.postRenderFunction();
    expect(ctx.fillText.mock.calls.map(([text]) => text)).toEqual(["Opening"]);
    expect(drawLayer).toHaveBeenCalledTimes(1);
    expect(originalPost.mock.contexts).toEqual([main, main]);

    await sv._scrubTo(0);
    tick();
    main.postRenderFunction();
    expect(ctx.clearRect).toHaveBeenCalledTimes(3);
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    await sv._scrubTo(3.5);
    tick();
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    main.postRenderFunction();
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    sv.stopPreview();
    expect(main.postRenderFunction).toBe(originalPost);
});

test("a slower editor click cannot replace the latest line selection", async () => {
    const ed = sv.ensureEditor();
    await sv.startPreview(0, true);
    ed.textarea.value += '\n&3 text "Last click" 2';
    let finish;
    runScriptViaWorker.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const first = sv._scrubToCursorLine();
    ed.cursorLine1 = () => 2;
    const caption = {type:"text", line:2, start:3, dur:2, text:"Last click"};
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[...model.events, caption]});
    await sv._scrubToCursorLine();
    finish(model);
    await first;
    expect(sv.selectedEvent()).toBe(caption);
    expect(sv._currentT).toBe(3);
});

test("a syntax error keeps the preview without selecting an unrelated line from the previous parse", async () => {
    const ed = sv.ensureEditor();
    await sv.startPreview(2, true);
    sv.selectEvent(sv.events[0]);
    ed.textarea.value = "await wait(";
    runScriptViaWorker.mockResolvedValueOnce({...model, events:[], errors:["syntax error: incomplete call"]});
    await sv._scrubToCursorLine();
    expect(sv.selectedEvent()).toBeNull();
    expect(sv._currentT).toBe(2);
    expect(sv._parsedScript).toBe("wait 5");
});

test.each([true,false])("leaving a sitch releases a preview (paused %s) before the next frame slider mounts", async paused => {
    await sv.startPreview(2, paused);
    const old = document.getElementById("slider");
    const strip = sv.timeline.strip;
    const overlay = sv._overlayCanvas;
    expect(overlay.parentElement).toBe(ViewMan.container);
    expect(overlay.style.pointerEvents).toBe("none");
    expect(ViewMan.sceneOverlay).toBe(overlay);
    expect(old.style.display).toBe("none");
    expect(strip.isConnected).toBe(true);
    expect(strip.hasAttribute("data-interaction-native")).toBe(true);
    sv.timeline.tlOffset = 1;
    sv.timeline.tlZoom = 3;
    sv.resetForSitch();
    expect(window.cancelAnimationFrame).toHaveBeenCalledWith(17);
    expect(strip.isConnected).toBe(false);
    expect(overlay.isConnected).toBe(false);
    expect(ViewMan.sceneOverlay).toBeNull();
    expect(old.style.display).toBe("flex");
    const next = document.createElement("div");
    old.replaceWith(next);
    ViewMan.get.mockReturnValue({...editor(), _content:null, build() {
        this._content = {};
        this.textarea.value = this.sv.activeTabText();
    }});
    const text = "# Saved script\nwait 5";
    const tab = {name:"Saved", text};
    runScriptViaWorker.mockClear();
    deserializeScriptedVideo(paused ? {tabs:[tab], activeTab:0} : {script:text});
    expect(sv.activeTabText()).toBe(text);
    expect(serializeScriptedVideo().tabs[0].text).toBe(text);
    expect(sv.editor).toBeNull();
    expect(runScriptViaWorker).not.toHaveBeenCalled();
    await sv.doParse();
    expect(runScriptViaWorker).toHaveBeenCalledWith(text, expect.anything());
    expect(sv.editor.textarea.value).toBe(text);
    expect(sv.totalDuration).toBe(5);
    expect(sv._previewing).toBe(false);
    expect(sv._currentT).toBe(0);
    expect(sv.timeline).toMatchObject({tlZoom:1, tlOffset:0, bottomCanvas:null});
    expect([...next.parentNode.children]).toEqual([next]);
});

test("paused zoom shots, picking and captions fit the space above the dock and restore on stop", async () => {
    const look = {
        div:document.createElement("div"), visible:true, left:0, top:0, width:1, height:1,
        setVisible(value) { this.visible = value; },
        updateWH() {
            this.leftPx = Math.floor(this.left * ViewMan.widthPx);
            this.topPx = Math.floor(ViewMan.topPx + this.top * ViewMan.heightPx);
            this.widthPx = Math.floor(this.width * ViewMan.widthPx);
            this.heightPx = Math.floor(this.height * ViewMan.heightPx);
        }
    };
    look.div.style.clipPath = "inset(1px)";
    look.div.getBoundingClientRect = () => ({
        left:look.leftPx, top:look.topPx, width:look.widthPx, height:look.heightPx
    });
    NodeMan.get.mockImplementation(id => id === "lookView" ? look : undefined);
    ViewMan.container.getBoundingClientRect = () => ({left:140, top:50, width:1920, height:558});
    await sv.startPreview(2, true);
    sv.activeLayoutAt = () => ({lookView:{left:.5, top:-1.37, width:.79, height:2.481185}});
    sv.sitFrameAt = () => 802;
    sv.applyCameraForTime = jest.fn();
    sv._drawTexts = jest.fn();
    const tick = window.requestAnimationFrame.mock.calls.at(-1)[0];
    tick();
    expect(sv._previewBox).toMatchObject({bw:946, bh:532, left:487, top:0});
    expect(sv._overlayCanvas.style.position).toBe("absolute");
    expect(sv._overlayCanvas.style.left).toBe("487px");
    expect(sv._overlayCanvas.style.top).toBe("26px");
    expect(sv._overlayCanvas.style.height).toBe("532px");
    expect(look.div.style.clipPath).toBe("inset(729px 274px 58px 0px)");
    expect(mouseInView(look, 1416, 557)).toBe(true);
    expect(mouseInView(look, 1416, 558)).toBe(false);
    expect(mouseInView(look, 1416, 603)).toBe(false);
    expect(mouseInView(look, 1433, 310)).toBe(false);
    expect(mouseInView(look, 1010, 25)).toBe(false);
    expect(mouseInView({...look, scriptClip:undefined, overlayView:look}, 1416, 603)).toBe(false);
    ViewMan.heightPx = 400;
    tick();
    expect(sv._currentT).toBe(2);
    expect(sv._previewBox).toMatchObject({bw:711, bh:400});
    expect(sv._overlayCanvas.style.height).toBe("400px");
    expect(look.topPx + look.heightPx - look.scriptClip.bottom).toBe(426);
    expect(mouseInView(look, 1100, 426)).toBe(false);
    sv.stopPreview();
    expect(ViewMan.sceneOverlay).toBeNull();
    expect(ViewMan.container.querySelector("canvas")).toBeNull();
    expect(look.scriptClip).toBeUndefined();
    expect(look.div.style.clipPath).toBe("inset(1px)");
    expect(look).toMatchObject({left:0, top:0, width:1, height:1});
});

test.each(["startPreview","_scrubToCursorLine","doParse"])("a pending %s cannot act on the next sitch", async action => {
    sv.ensureEditor();
    let finish;
    runScriptViaWorker.mockReturnValueOnce(new Promise(resolve=>{ finish = resolve; }));
    const pending = sv[action]();
    sv.resetForSitch();
    finish(model);
    await pending;
    expect(sv._previewing).toBe(false);
    expect(sv.totalDuration).toBe(0);
    expect(prepareEvents).not.toHaveBeenCalled();
    expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    expect(document.getElementById("slider").style.display).toBe("flex");
});
