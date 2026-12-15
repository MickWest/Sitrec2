/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {PerspectiveCamera, Quaternion, Vector3} from "three";
import {CNodeControllerHeadingEditor} from "../src/nodes/CNodeControllerHeadingEditor";
import {NodeMan, Sit, UndoManager} from "../src/Globals";
import {par} from "../src/par";
import {CNodeCurveEditor2, CNodeCurveEditorView2} from "../src/nodes/CNodeCurveEdit2";
import {KeyframeRegistry} from "../src/CKeyframeRegistry";
import {nextStop, prevStop} from "../src/TimelineMarkers";
import {acquireControlLease} from "../src/InteractionRouter";
import {cameraKeyAt, CameraTracks} from "../src/timeline/CameraTracks";
import {dragCurve, segmentAt} from "../src/timeline/GraphGestures";
import {sampleTrack} from "../src/timeline/Tracks";

jest.mock("../src/Globals", () => ({Globals: {}, Sit: {frames: 101}, NodeMan: {get: jest.fn()},
    markSitchDirty: jest.fn(), setRenderOne: jest.fn(), UndoManager: {add: jest.fn()}}));
jest.mock("../src/par", () => ({par: {frame: 50, paused: true}}));
jest.mock("../src/CViewManager", () => ({ViewMan: {iterate() {}}}));
jest.mock("../src/SurfaceInteraction", () => ({registerSurfaceInteraction: () => () => {}}));
jest.mock("../src/nodes/CNodeTrack", () => ({CNodeTrack: class {recalculate() {}}}));
jest.mock("../src/nodes/CNodeController", () => ({CNodeController: class {
    constructor(v) { this.id = v.id; this.simpleSerials = []; }
    recalculateCascade() {}
    show() {}
    modSerialize() { return Object.fromEntries(this.simpleSerials.map(key => [key, this[key]])); }
    modDeserialize(v) { for (const key of this.simpleSerials) if (v[key] !== undefined) this[key] = v[key]; }
}}));
jest.mock("../src/nodes/CNodeTabbedCanvasView", () => ({CNodeTabbedCanvasView: class {
    constructor(v) {
        this.id = v.id; this.menuName = v.menuName;
        this.visible = v.visible;
        this.div = globalThis.document.createElement("div"); this.canvas = globalThis.document.createElement("canvas");
        this.div.appendChild(this.canvas); this.widthPx = 600; this.heightPx = 400;
        this.canvas.getBoundingClientRect = () => ({left: 0, top: 0, width: 600, height: 400});
        const control = {name() { return this; }, onChange() { return this; }, tooltip() { return this; }};
        this.tabMenu = {add: () => control, tooltip() {}};
    }
    enableTheme() {}
    show() {}
    dispose() {}
}}));

let editor, view, base, camera, object, source;
beforeEach(() => {
    KeyframeRegistry.providers.clear();
    Sit.frames = 101; par.frame = 50; UndoManager.add.mockClear();
    editor = new CNodeControllerHeadingEditor({id: "headingEditor", useEditor: true});
    view = editor.editorView;
    camera = new PerspectiveCamera(30); object = {camera};
    base = {apply: (f, ob) => ob.camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), f / 100)};
    source = {choice: "Heading Editor", inputs: {"To Target": base, Manual: base, "Heading Editor": editor}};
    NodeMan.get.mockImplementation(id => id === "CameraLOSController" ? source : undefined);
});

function cameraTimeline(nodes) {
    const history = [];
    const timeline = new CameraTracks(id => nodes[id], {
        add: action => history.push(action),
        recordState: (description, before, after, restore) =>
            history.push({description, undo: () => restore(before), redo: () => restore(after)}),
    });
    timeline.sync(Sit.frames);
    return {timeline, history};
}

test("timeline edits move paired pan and tilt keys together on the correct camera", () => {
    const camera2 = new CNodeControllerHeadingEditor({id:"headingEditor2", cameraIndex:2, useEditor:true});
    const graph = camera2.editorView;
    graph.channels.pan.points = [{x:0, y:0}, {x:30, y:2}, {x:75, y:4}];
    graph.channels.tilt.points = [{x:0, y:1}, {x:75, y:6}];
    graph.toggleSyncKeyframes();
    const original = graph.captureState();
    const {timeline, history} = cameraTimeline({
        lookView: {lookSystem:{cameras:[{cameraIndex:1},{cameraIndex:2,videoIndex:1}]}},
        headingEditor:editor, headingEditor2:camera2
    });
    const group = timeline.groups[1];
    expect(group.video).toBe(1);
    const [pan,tilt] = group.tracks;
    expect(timeline.sync(Sit.frames)).toBe(false);
    const before = timeline.capture(pan);
    expect(timeline.edit(pan,30,32,2.25,true)).toBe(true);
    expect(timeline.edit(pan,32,42,3.25,true)).toBe(true);
    expect(timeline.edit(pan,42,80,6,true)).toBe(false);
    expect(history).toHaveLength(0);
    timeline.finish(pan,before);
    expect(history).toHaveLength(1);
    expect(timeline.sync(Sit.frames)).toBe(true);
    expect(cameraKeyAt(tilt,42)).toEqual([42,3]);
    expect(graph.valueAt("pan",42)).toBe(3.25);
    expect(view.valueAt("pan",42)).toBe(0);
    history[0].undo();
    expect(graph.captureState()).toEqual(original);
    history[0].redo();
    expect(camera2.modSerialize().curves.channels.tilt.points[1]).toEqual({x:42,y:3});
    expect(timeline.edit(tilt,42,null)).toBe(true);
    expect(graph.channels.pan.points.map(p=>p.x)).toEqual([0,75]);
    timeline.edit(tilt,null,15,-2);
    expect(graph.channels.pan.points[1]).toEqual({x:15,y:.8});
    expect(graph.points).toBe(graph.channels[graph.activeChannel].points);
});

test("dragging a held segment leaves its neighbors flat and pairs the new points", () => {
    view.channels.pan.points = [0,20,50,100].map(x => ({x,y:2}));
    view.toggleSyncKeyframes();
    const {timeline,history} = cameraTimeline({headingEditor:editor});
    const [pan] = timeline.groups[0].tracks;
    const before = timeline.capture(pan);
    const move = timeline.segment(pan,20,100);
    expect(move(0,1)).toBe(0);
    move(0,2);
    timeline.finish(pan,before);
    expect(view.channels.pan.points.map(p=>p.x)).toEqual([0,20,21,49,50,100]);
    expect(view.channels.tilt.points.map(p=>p.x)).toEqual([0,20,21,49,50,100]);
    expect(view.channels.pan.points.map(p=>p.y)).toEqual([2,2,4,4,2,2]);
    expect(history).toHaveLength(1);
    history[0].undo();
    expect(view.captureState()).toEqual(before.state);
});

test("pointer gestures lock an axis, cancel cleanly and save a segment drag once", () => {
    view.channels.pan.points = [{x:0,y:0},{x:20,y:1},{x:50,y:4},{x:80,y:0}];
    const {timeline,history} = cameraTimeline({headingEditor:editor});
    const [pan] = timeline.groups[0].tracks;
    const m = {frame:()=>10, frames:()=>101, locked:()=>false};
    const control = {cameras:timeline, m, media:{snap:true}, seek:jest.fn(), refresh:()=>timeline.sync(101)};
    const pos = e => e.clientX, canvas = {setPointerCapture:jest.fn()};
    const line = {canvas,t:pan,pos,toValue:e=>e.offsetY/10,x:f=>f,y:v=>v*10,row:document.createElement("div")};
    line.row.className = "expanded";
    const at = (x,y) => ({pointerId:1,clientX:x,offsetX:x,clientY:y,offsetY:y,shiftKey:true});
    dragCurve(control,line,at(20,10),pos,pan.data.keys[1],false);
    canvas.onpointermove(at(32,13));
    expect(view.channels.pan.points[1]).toEqual({x:32,y:1});
    canvas.onpointercancel();
    canvas.onlostpointercapture();
    expect(view.channels.pan.points[1]).toEqual({x:20,y:1});
    expect(history).toHaveLength(0);
    const segment = segmentAt(line,at(30,20));
    expect(segment).toEqual([20,1]);
    dragCurve(control,line,at(30,20),pos,segment,true);
    canvas.onpointermove(at(31,25));
    canvas.onpointermove(at(32,30));
    canvas.onlostpointercapture();
    expect(view.channels.pan.points.slice(1,3)).toEqual([{x:20,y:2},{x:50,y:5}]);
    expect(history).toHaveLength(1);
});

function holdGesture(timeline, track) {
    const canvas = {setPointerCapture() {}};
    const pos = e => Math.round(e.offsetX);
    const line = {canvas, t:track, pos, x:f=>f, y:v=>v*10, toValue:e=>e.offsetY/10, row:document.createElement("div")};
    line.row.className = "expanded";
    let playhead = 50;
    const m = {frame:()=>playhead, frames:()=>101, locked:()=>false};
    const control = {cameras:timeline, m, media:{snap:true}, seek:f=>{playhead=f;}, refresh:()=>timeline.sync(101)};
    const at = (x,y) => ({pointerId:1, clientX:x, offsetX:x, clientY:y, offsetY:y, shiftKey:true});
    const grab = (x, y) => {
        const start = at(x,y);
        const key = segmentAt(line,start);
        expect(key).toBeDefined();
        dragCurve(control,line,start,pos,key,true);
    };
    return {line, at, grab, move:(x,y)=>canvas.onpointermove(at(x,y)), release:()=>canvas.onlostpointercapture(),
        cancel:()=>canvas.onpointercancel(), frame:m.frame};
}

test.each([[4,0],[95,2]])("dragging the flat extension at %i edits only the end value, with one undo", (frame,index) => {
    view.channels.pan.points = [{x:20,y:1},{x:50,y:3},{x:80,y:1}];
    view.channels.tilt.points = [{x:20,y:7},{x:50,y:8},{x:80,y:9}];
    view.toggleSyncKeyframes();
    const before = view.captureState();
    const {timeline,history} = cameraTimeline({headingEditor:editor});
    const g = holdGesture(timeline,timeline.groups[0].tracks[0]);
    g.grab(frame,10);
    g.move(50,10);
    expect(view.captureState()).toEqual(before);
    g.move(50,14);
    g.move(51,20);
    g.release();
    const expected = before.channels.pan.points.map((p,i) => i === index ? {...p,y:2} : p);
    expect(view.channels.pan.points).toEqual(expected);
    expect(view.channels.tilt.points).toEqual(before.channels.tilt.points);
    expect(g.frame()).toBe(frame);
    expect(history).toHaveLength(1);
    history[0].undo();
    expect(view.captureState()).toEqual(before);
    history[0].redo();
    expect(view.channels.pan.points).toEqual(expected);
});

test("either extension of a single FOV key works, including cancel, fractional times and hidden future keys", () => {
    const fov = new CNodeCurveEditorView2({id:"fovEditorView",visible:false,
        editorConfig:{points:[40.25,2,130,6],minY:-5,maxY:5}});
    fov.onChange = () => {};
    const {timeline,history} = cameraTimeline({fovEditor:{useEditor:true,editorView:fov}});
    const track = timeline.groups[0].tracks[0];
    const g = holdGesture(timeline,track);
    expect(segmentAt(g.line,g.at(80,26))).toBeUndefined();
    g.grab(80,20);
    g.move(82,30);
    expect(fov.points.map(p=>[p.x,p.y])).toEqual([[40.25,3],[130,6]]);
    g.cancel();
    g.release();
    expect(history).toHaveLength(0);
    expect(track.data.keys).toEqual([[40.25,2]]);
    g.grab(10,20);
    g.move(8,15);
    g.release();
    expect(sampleTrack(track.data,0)).toBe(1.5);
    expect(sampleTrack(track.data,100)).toBe(1.5);
    expect(fov.points.map(p=>[p.x,p.y])).toEqual([[40.25,1.5],[130,6]]);
    g.line.row.className = "collapsed";
    expect(segmentAt(g.line,g.at(90,15))).toBeUndefined();
    g.line.row.className = "expanded";
    track.data.keys = [];
    expect(segmentAt(g.line,g.at(90,0))).toBeUndefined();
});

test("the timeline follows Look edits and handles optional roll, master enable and empty curves", () => {
    const {timeline,history} = cameraTimeline({headingEditor:editor});
    const [pan,,roll] = timeline.groups[0].tracks;
    expect(view.channels.roll).toBeUndefined();
    expect(sampleTrack(roll.data,15)).toBe(0);
    editor.beginViewDrag();
    editor.dragView(1,.2);
    editor.endViewDrag();
    expect(timeline.sync(Sit.frames)).toBe(true);
    expect(cameraKeyAt(pan,50)).toEqual([50,1]);
    timeline.setUse(editor,false);
    timeline.enable(roll,true);
    expect(editor.useEditor).toBe(true);
    expect(view.channelControls.roll.checkbox.checked).toBe(true);
    timeline.edit(roll,null,25,3.5);
    expect(view.valueAt("roll",50)).toBe(3.5);
    expect(timeline.edit(roll,25,null)).toBe(false);
    timeline.enable(roll,false);
    expect(view.valueAt("roll",50)).toBe(0);
    history.at(-1).undo();
    expect(view.valueAt("roll",50)).toBe(3.5);
    const copy = new CNodeControllerHeadingEditor({id:"copy"});
    copy.modDeserialize(editor.modSerialize());
    expect(copy.editorView.captureState()).toEqual(view.captureState());
    history[1].undo();
    expect(view.channels.roll).toBeUndefined();
    expect(editor.useEditor).toBe(false);
});

test("FOV offset edits keep fractional and out-of-range points and undo without changing the base", () => {
    const fov = new CNodeCurveEditorView2({id:"fovEditorView",visible:false,
        editorConfig:{points:[0,0,20.25,1,40,3,130,6],minY:-5,maxY:5}});
    fov.onChange = jest.fn();
    const {timeline,history} = cameraTimeline({fovEditor:{useEditor:true,editorView:fov}});
    const t = timeline.groups[0].tracks[0];
    expect(cameraKeyAt(t,20)).toEqual([20.25,1]);
    expect(sampleTrack(t.data,95)).toBe(3);
    expect(timeline.edit(t,null,20,9)).toBe(false);
    expect(timeline.edit(t,20.25,20.25,1.125)).toBe(true);
    expect(fov.points[1]).toEqual({x:20.25,y:1.125});
    expect(fov.onChange).toHaveBeenCalledTimes(1);
    history[0].undo();
    expect(fov.points.map(p=>p.y)).toEqual([0,1,3,6]);
    fov.points[1].y = 2;
    expect(timeline.sync(Sit.frames)).toBe(true);
    expect(cameraKeyAt(t,20)).toEqual([20.25,2]);
    timeline.sync(150);
    expect(cameraKeyAt(t,130)).toEqual([130,6]);
});

test("restoring a chapter's heading curves after a camera gesture keeps both axes editable", () => {
    view.selectChannel("tilt");
    const saved = editor.modSerialize();
    // A drag temporarily disables the navigation controls on every view that has them.
    const navigation = {enabled: true};
    const release = acquireControlLease([navigation, view.controls]);
    release();
    view.selectChannel("pan");
    editor.modDeserialize(saved);
    expect(view.activeChannel).toBe("tilt");
    expect(view.channelControls.tilt.select.getAttribute("aria-pressed")).toBe("true");
});

test("Clear removes both heading curves with one undo and preserves editor settings", () => {
    view.channels.pan.points = [{x: 10, y: 4}, {x: 75, y: -3}];
    view.channels.tilt.points = [{x: 20, y: 2}];
    view.channels.tilt.enabled = false;
    view.selectChannel("tilt");
    const before = view.captureState();
    view.clearKeyframes();
    expect(view.channels.pan.points).toEqual([]);
    expect(view.channels.tilt.points).toEqual([]);
    expect(view.valueAt("pan", 50)).toBe(0);
    expect(view.channels.tilt.enabled).toBe(false);
    expect(view.activeChannel).toBe("tilt");
    expect(editor.useEditor).toBe(true);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    const action = UndoManager.add.mock.calls[0][0];
    action.undo(); expect(view.captureState()).toEqual(before);
    action.redo(); expect(view.channels.pan.points).toEqual([]);
    view.clearKeyframes(); expect(UndoManager.add).toHaveBeenCalledTimes(1);
});

test("FOV Clear notifies its owner and undo restores every key", () => {
    const fov = new CNodeCurveEditorView2({id: "fovView", menuName: "FOV Editor", visible: true,
        editorConfig: {points: [0, 5, 50, -3], minY: -10, maxY: 10, symmetricY: true}});
    fov.onChange = jest.fn();
    fov.clearKeyframes();
    expect(fov.points).toEqual([]);
    expect(fov.onChange).toHaveBeenCalledTimes(1);
    UndoManager.add.mock.calls[0][0].undo();
    expect(fov.points).toEqual([{x: 0, y: 5}, {x: 50, y: -3}]);
    expect(fov.maxY).toBe(10);
    expect(fov.visible).toBe(true);
});

test("only visible editors publish live, rounded keys from both curves for timeline navigation", () => {
    const fov = new CNodeCurveEditorView2({id: "fovView", visible: true,
        editorConfig: {points: [5, 2, 70, -4]}});
    fov.enableCameraEditorTools("FOV"); view.enableCameraEditorTools("Heading");
    view.channels.pan.points = [{x: 10, y: 2}, {x: 50, y: 3}, {x: 120, y: 4}];
    view.channels.tilt.points = [{x: 10, y: 1}, {x: 35.8, y: 2}];
    expect(KeyframeRegistry.getAllFrames()).toEqual([5, 70]);
    view.visible = true;
    expect(KeyframeRegistry.getAllFrames()).toEqual([5, 10, 36, 50, 70]);
    const frames = KeyframeRegistry.getAllFrames();
    expect(prevStop(frames, 50)).toBe(36); expect(nextStop(frames, 50)).toBe(70);
    const signature = KeyframeRegistry.signature();
    view.channels.pan.points[0].x = 15;
    view.channels.tilt.points[0].x = 15;
    expect(KeyframeRegistry.signature()).not.toBe(signature);
    view.clearKeyframes(); expect(KeyframeRegistry.getAllFrames()).toEqual([5, 70]);
    UndoManager.add.mock.calls[0][0].undo();
    expect(KeyframeRegistry.getAllFrames()).toContain(15);
    fov.visible = false; view.visible = false;
    expect(KeyframeRegistry.getAllFrames()).toEqual([]);
    fov.dispose(); view.dispose();
    expect(KeyframeRegistry.providers.size).toBe(0);
});

test("zero offsets preserve the base and edited curves interpolate with flat endpoints", () => {
    base.apply(50, object); editor.apply(50, object);
    expect(camera.quaternion.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), .5))).toBeLessThan(1e-7);
    view.channels.pan.points = [{x: 10, y: -6}, {x: 90, y: 10}];
    expect(view.valueAt("pan", 0)).toBe(-6);
    expect(view.valueAt("pan", 50)).toBe(2);
    expect(view.valueAt("pan", 100)).toBe(10);
    Sit.frames = 50;
    expect(view.valueAt("pan", 40)).toBe(-6);
});

test("positive pan turns right, positive tilt turns up, and sampling never accumulates", () => {
    view.channels.pan.points = [{x: 0, y: 5}]; view.channels.tilt.points = [{x: 0, y: 3}];
    editor.apply(0, object);
    const direction = camera.getWorldDirection(new Vector3());
    expect(direction.x).toBeGreaterThan(0); expect(direction.y).toBeGreaterThan(0);
    base.apply(50, object); editor.apply(50, object); const pose = camera.quaternion.clone();
    const basePose = editor.getBaseQuaternion(camera).clone();
    for (let i = 0; i < 20; i++) editor.apply(50, object);
    expect(camera.quaternion.angleTo(pose)).toBeLessThan(1e-7);
    const sample = {camera: camera.clone(), isCameraSample: true};
    editor.apply(90, sample); editor.apply(10, sample);
    expect(editor.getBaseQuaternion(camera).equals(basePose)).toBe(true);
    base.apply(20, object); editor.apply(20, object); base.apply(50, object); editor.apply(50, object);
    expect(camera.quaternion.angleTo(pose)).toBeLessThan(1e-7);
});

test("look-view drag inserts both keys once, updates them and has one undo", () => {
    editor.beginViewDrag(); editor.dragView(2, -3); editor.dragView(1, 1); editor.endViewDrag();
    expect(view.channels.pan.points).toEqual([{x: 0, y: 0}, {x: 50, y: 3}]);
    expect(view.channels.tilt.points).toEqual([{x: 0, y: 0}, {x: 50, y: -2}]);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    const undo = UndoManager.add.mock.calls[0][0];
    undo.undo(); expect(view.valueAt("pan", 50)).toBe(0);
    undo.redo(); expect(view.valueAt("pan", 50)).toBe(3);
    editor.beginViewDrag(); editor.dragView(2, 0); editor.endViewDrag();
    expect(view.channels.pan.points).toHaveLength(2);
    expect(view.valueAt("pan", 50)).toBe(5);
});

test("disabled channels and zero-motion axes are untouched; cancelled drags restore keys", () => {
    view.channels.tilt.enabled = false;
    editor.beginViewDrag(); editor.dragView(2, -3); editor.endViewDrag();
    expect(view.channels.tilt.points).toEqual([{x: 0, y: 0}]);
    expect(view.valueAt("tilt", 50)).toBe(0);
    editor.beginViewDrag(); editor.dragView(8, 0); editor.endViewDrag(true);
    expect(view.valueAt("pan", 50)).toBe(2);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
});

test("both curves, axis ranges, enable flags and use setting survive serialization", () => {
    view.channels.pan.range = 25; view.channels.tilt.range = 2;
    view.channels.tilt.enabled = false;
    view.channels.pan.points = [{x: 0, y: -4}, {x: 60, y: 7}];
    view.selectChannel("tilt");
    const state = editor.modSerialize();
    const restored = new CNodeControllerHeadingEditor({id: "restored"});
    restored.modDeserialize(state);
    expect(restored.modSerialize()).toEqual(state);
    expect(restored.editorView.minY).toBe(-2);
    expect(restored.editorView.maxY).toBe(2);
});

test("dragging either graph curve uses its own scale and undo remains valid after switching", () => {
    view.channels.pan.range = 20; view.channels.tilt.range = 2;
    view.channels.pan.points = [{x: 50, y: 10}]; view.channels.tilt.points = [{x: 50, y: -1}];
    view.selectChannel("pan");
    const event = (x, y) => ({clientX: x, clientY: y, button: 0, shiftKey: false,
        preventDefault() {}, stopPropagation() {}});
    // Tilt = -1 on its ±2 axis is y=270, even while Pan is selected.
    view.onMouseDown(event(300, 270)); view.onMouseMove(event(300, 235)); view.onMouseUp(event(300, 235));
    expect(view.activeChannel).toBe("tilt");
    expect(view.channels.tilt.points[0].y).toBeCloseTo(-.5);
    expect(view.channels.pan.points[0].y).toBe(10);
    view.selectChannel("pan"); UndoManager.add.mock.calls[0][0].undo();
    expect(view.channels.tilt.points[0].y).toBe(-1);
    expect(view.channels.pan.points[0].y).toBe(10);
});

function graphEvent(x, y, extra = {}) {
    const screen = view.graphToScreen(x, y);
    return {clientX: screen.x, clientY: screen.y, button: 0, shiftKey: false,
        preventDefault() {}, stopPropagation() {}, ...extra};
}

function dragGraph(from, to) {
    view.onMouseDown(graphEvent(...from));
    view.onMouseMove(graphEvent(...to));
    view.onMouseUp(graphEvent(...to));
}

test("Sync Keyframes replaces the dropdown and pairs mismatched frames without changing either curve", () => {
    view.channels.pan.points = [{x: 10, y: 2}, {x: 90, y: 10}];
    view.channels.tilt.points = [{x: 20, y: -3}, {x: 60, y: 5}];
    const before = view.captureState();
    const values = Array.from({length: 101}, (_, f) => [view.valueAt("pan", f), view.valueAt("tilt", f)]);
    expect(view.channelRow.querySelector("select")).toBeNull();
    expect(view.syncButton.textContent).toBe("Sync Keyframes");
    view.syncButton.click();
    expect(view.syncButton.getAttribute("aria-pressed")).toBe("true");
    for (const channel of Object.values(view.channels)) expect(channel.points.map(p => p.x)).toEqual([10, 20, 60, 90]);
    values.forEach(([pan, tilt], f) => {
        expect(view.valueAt("pan", f)).toBeCloseTo(pan);
        expect(view.valueAt("tilt", f)).toBeCloseTo(tilt);
    });
    const after = view.captureState();
    const action = UndoManager.add.mock.calls[0][0];
    action.undo(); expect(view.captureState()).toEqual(before);
    action.redo(); expect(view.captureState()).toEqual(after);
    view.channelControls.tilt.select.click();
    expect(view.activeChannel).toBe("tilt");
    expect(view.channels.tilt.enabled).toBe(true);
});

test.each(["pan", "tilt"])("dragging a synced %s point moves only its partner's frame, with live updates and undo", key => {
    view.channels.pan.points = [{x: 20, y: 2}, {x: 50, y: 4}, {x: 80, y: 6}];
    view.channels.tilt.points = [{x: 20, y: -1}, {x: 50, y: -2}, {x: 80, y: -3}];
    view.toggleSyncKeyframes();
    view.selectChannel(key);
    UndoManager.add.mockClear();
    const other = key === "pan" ? "tilt" : "pan";
    const otherValues = view.channels[other].points.map(p => p.y);
    const before = view.captureState();
    const y = view.channels[key].points[1].y;
    view.onChange = jest.fn(() => {
        expect(view.channels[other].points.map(p => p.x)).toEqual(view.channels[key].points.map(p => p.x));
    });
    dragGraph([50, y], [60, y + 1]);
    expect(view.channels[key].points[1].x).toBeCloseTo(60);
    expect(view.channels[key].points[1].y).toBeCloseTo(y + 1);
    expect(view.channels[other].points.map(p => p.y)).toEqual(otherValues);
    expect(view.onChange).toHaveBeenCalled();
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    const after = view.captureState(), action = UndoManager.add.mock.calls[0][0];
    action.undo(); expect(view.captureState()).toEqual(before);
    action.redo(); expect(view.captureState()).toEqual(after);
    // Restoring state must rebuild the pairs for the next drag.
    dragGraph([60, y + 1], [65, y + 2]);
    expect(view.channels[other].points[1].x).toBeCloseTo(65);
    view.toggleSyncKeyframes();
    view.onChange = jest.fn();
    dragGraph([65, y + 2], [70, y + 2]);
    expect(view.channels[other].points[1].x).toBeCloseTo(65);
});

test.each(["pan", "tilt"])("dragging a synced %s segment moves both partners and pushed neighbors", key => {
    view.channels.pan.points = [{x: 10, y: 1}, {x: 30, y: 3}, {x: 50, y: 5}, {x: 90, y: 8}];
    view.channels.tilt.points = [{x: 10, y: -1}, {x: 30, y: -3}, {x: 50, y: -5}, {x: 90, y: -8}];
    view.toggleSyncKeyframes(); view.selectChannel(key); UndoManager.add.mockClear();
    const other = key === "pan" ? "tilt" : "pan";
    const otherValues = view.channels[other].points.map(p => p.y);
    const before = view.captureState(), y = key === "pan" ? 4 : -4;
    dragGraph([40, y], [85, y + 1]);
    for (const channel of Object.values(view.channels)) {
        channel.points.forEach((p, i) => { expect(p.x).toBeCloseTo([10, 75, 95, 96][i]); });
    }
    expect(view.channels[other].points.map(p => p.y)).toEqual(otherValues);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    UndoManager.add.mock.calls[0][0].undo(); expect(view.captureState()).toEqual(before);
});

test("flat segment splitting creates partners before moving its two new endpoints", () => {
    view.channels.pan.points = [0, 20, 40, 80].map(x => ({x, y: 3}));
    view.channels.tilt.points = [{x: 0, y: -2}, {x: 20, y: -4}, {x: 40, y: -6}, {x: 80, y: -8}];
    view.toggleSyncKeyframes();
    dragGraph([30, 3], [40, 5]);
    for (const channel of Object.values(view.channels)) {
        channel.points.forEach((p, i) => { expect(p.x).toBeCloseTo([0, 20, 31, 49, 50, 80][i]); });
    }
    view.channels.tilt.points.forEach((p, i) => { expect(p.y).toBeCloseTo([-2, -4, -4.1, -5.9, -6, -8][i]); });
});

test("adding and deleting synced keys edits both curves in the same undo action", () => {
    view.canvas.width = 600; view.canvas.height = 400;
    view.channels.pan.points = [{x: 0, y: 2}, {x: 100, y: 4}];
    view.channels.tilt.points = [{x: 0, y: -2}, {x: 100, y: -6}];
    view.toggleSyncKeyframes(); UndoManager.add.mockClear();
    const before = view.captureState();
    view.onMouseDown(graphEvent(50, 6, {ctrlKey: true, metaKey: true}));
    view.onMouseUp(graphEvent(50, 6));
    expect(view.channels.pan.points[1].x).toBeCloseTo(50);
    expect(view.channels.pan.points[1].y).toBeCloseTo(6);
    expect(view.channels.tilt.points[1].x).toBe(view.channels.pan.points[1].x);
    expect(view.channels.tilt.points[1].y).toBeCloseTo(-4);
    expect(UndoManager.add).toHaveBeenCalledTimes(1);
    const added = view.captureState(), add = UndoManager.add.mock.calls[0][0];
    add.undo(); expect(view.captureState()).toEqual(before);
    add.redo(); expect(view.captureState()).toEqual(added);
    view.deletePointWithUndo(view.points[1]);
    expect(view.captureState()).toEqual(before);
    UndoManager.add.mock.calls[1][0].undo(); expect(view.captureState()).toEqual(added);
});

test("sync survives serialization and pairs one-axis look drags even when the other channel is disabled", () => {
    view.channels.pan.points = [{x: 0, y: 2}, {x: 49.8, y: 3}];
    view.channels.tilt.points = [{x: 0, y: -4}, {x: 49.8, y: -5}];
    view.channels.tilt.enabled = false;
    view.toggleSyncKeyframes();
    const state = editor.modSerialize();
    const restored = new CNodeControllerHeadingEditor({id: "restored"});
    restored.modDeserialize(state);
    expect(restored.modSerialize()).toEqual(state);
    restored.beginViewDrag(); restored.dragView(1, 0); restored.endViewDrag();
    expect(restored.editorView.channels.pan.points[1]).toEqual({x: 50, y: 4});
    expect(restored.editorView.channels.tilt.points[1]).toEqual({x: 50, y: -5});
    par.frame = 70;
    restored.beginViewDrag(); restored.dragView(1, 0); restored.endViewDrag();
    expect(restored.editorView.channels.tilt.points[2]).toEqual({x: 70, y: -5});
    const legacy = {...state.curves}; delete legacy.syncKeyframes;
    restored.editorView.restoreState(legacy);
    expect(restored.editorView.syncKeyframes).toBe(false);
});

test("a third camera can key roll independently and restore a cut one frame apart", () => {
    const third = new CNodeControllerHeadingEditor({id: "headingEditor3", cameraIndex: 3, useEditor: true});
    const graph = third.editorView;
    graph.channels.roll = {enabled: true, range: 45, points: [{x: 40, y: -10}, {x: 41, y: 30}]};
    graph.selectChannel("roll");
    const saved = third.modSerialize();
    graph.clearKeyframes();
    third.modDeserialize(saved);
    expect(graph.activeChannel).toBe("roll");
    expect(graph.valueAt("roll", 0)).toBe(-10);
    expect(graph.valueAt("roll", 40.5)).toBe(10);
    expect(graph.valueAt("roll", 100)).toBe(30);
    const other = {camera: new PerspectiveCamera(40)};
    third.apply(41, other);
    third.apply(41, other);
    expect(other.camera.rotation.z).toBeCloseTo(Math.PI / 6);
    expect(view.valueAt("roll", 41)).toBe(0);
    expect(graph.getKeyframeFrames()).toEqual(expect.arrayContaining([40, 41]));
});

test("a camera's editor follows its reference clip in sitch frames and can show the whole timeline", () => {
    Sit.frames = 1000;
    Sit.fps = 30;
    const cam = {videoIndex: 2};
    const clips = {
        video: {videoData: {frames: 60}},
        video2: {ownsTimeline: false, startOffsetSeconds: 20, videoData: {frames: 48, fps: 24}},
    };
    NodeMan.get.mockImplementation(id => id === "lookCamera3" ? cam : clips[id]);
    const graph = new CNodeControllerHeadingEditor({id: "headingEditor3", cameraIndex: 3}).editorView;
    graph.enableCameraEditorTools("Heading");
    graph.updateCameraEditorRange();
    expect([graph.minX, graph.maxX]).toEqual([600, 660]);
    graph.zoomFrameRange({clientX: 180, deltaY: -100});
    const zoom = [graph.minX, graph.maxX];
    expect(graph.minX).toBeGreaterThan(600);
    expect(graph.maxX).toBeLessThan(660);
    expect(graph.screenToGraph(180, 150).x).toBeCloseTo(615);
    graph.updateCameraEditorRange();
    expect([graph.minX, graph.maxX]).toEqual(zoom);
    graph.resetFrameZoom();
    expect([graph.minX, graph.maxX]).toEqual([600, 660]);
    graph.zoomFrameRange({clientX: 220, deltaY: -3000});
    expect(graph.maxX - graph.minX).toBeCloseTo(8);
    clips.video2.startOffsetSeconds = 22;
    graph.updateCameraEditorRange();
    expect([graph.minX, graph.maxX]).toEqual([660, 720]);
    cam.videoIndex = 1;
    graph.updateCameraEditorRange();
    expect([graph.minX, graph.maxX]).toEqual([0, 60]);
    graph.fitVideo = false;
    graph.updateCameraEditorRange();
    expect([graph.minX, graph.maxX]).toEqual([0, 1000]);
});

test("zooming a dense FOV graph keeps the keys and selects the nearest visible point", () => {
    const graph = new CNodeCurveEditorView2({id: "fovEditor3View", cameraIndex: 3, visible: true,
        editorConfig: {minX: 0, maxX: 101, minY: -5, maxY: 5}});
    graph.enableCameraEditorTools("FOV");
    graph.points = Array.from({length: 101}, (_, x) => ({x, y: 1}));
    const before = graph.captureState();
    const point = graph.graphToScreen(40, 1);
    expect(graph.findPointAt(point.x, point.y)).toBe(40);
    expect(graph.pointRadius(graph.points)).toBeLessThan(4);
    graph.zoomFrameRange({clientX: Math.floor(point.x), clientY: Math.floor(point.y), deltaY: -1200});
    expect(graph.findPointAt(Math.floor(point.x), point.y)).toBe(40);
    expect(graph.screenToGraph(Math.floor(point.x), point.y).x).toBeCloseTo(40);
    expect(graph.pointRadius(graph.points)).toBe(5);
    expect(graph.getKeyframeFrames()).toHaveLength(101);
    graph.zoomFrameRange({clientX: point.x, deltaY: 2200});
    expect([graph.minX, graph.maxX]).toEqual([0, 101]);
    expect(graph.captureState()).toEqual(before);
});

test("FOV holds the end values across gaps and interpolates fractional keys and one-frame cuts", () => {
    const fov = new CNodeCurveEditor2({id: "fovEditor3", cameraIndex: 3,
        editorConfig: {maxX: "Sit.frames", points: [75, 6, 76, -4, 78.5, 1, 80, 4, 130, 100]}});
    expect(fov.array.slice(0, 76)).toEqual(Array(76).fill(6));
    expect(fov.array.slice(76, 81)).toEqual([-4, -2, 0, 2, 4]);
    expect(fov.array[100]).toBe(4);
    fov.editorView.points = [{x: 50, y: -2}];
    fov.recalculate();
    expect(fov.array).toEqual(Array(Sit.frames).fill(-2));
    fov.editorView.points = [];
    fov.recalculate();
    expect(fov.array).toEqual(Array(Sit.frames).fill(0));
});
