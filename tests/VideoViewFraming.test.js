import fs from "node:fs";
import path from "node:path";
import {parse} from "@babel/parser";
import {clipStart, videoColor, videoNumber} from "../src/VideoTiming";
import {ScriptOutputSize} from "../src/scriptedVideo/ScriptOutputSize";

// Use the real drawing geometry without importing the browser decoder workers.
const source = fs.readFileSync(path.join(__dirname, "../src/nodes/CNodeVideoView.js"), "utf8");
const program = parse(source, {sourceType: "module"}).program.body;
const code = node => source.slice(node.start, node.end);
const helpers = program.filter(n => ["clamp01", "coveredEdge"].includes(n.declarations?.[0].id.name))
    .map(code).join("\n");
const video = program.find(n => n.declaration?.id?.name === "CNodeVideoView").declaration;
const methods = video.body.body.filter(n => ["renderCanvas", "displayClip", "sharedVideo", "videoSourceSize", "videoFitInPane",
    "getSourceAndDestCoords", "lockedToVideoAspect"].includes(n.key?.name)).map(code).join("\n");
const Video = new Function("Base", "clipStart", "videoColor", "videoNumber", "Sit", "NodeMan", "assert",
    `${helpers}\nreturn class extends Base {${methods}}`)(class { renderCanvas() {} }, clipStart, videoColor, videoNumber,
    {fps: 30}, {get: () => look}, value => expect(value).toBe(true));
let look;

function pane() {
    const ctx = {resetTransform() {}, save() {}, restore() {}, fillRect() {}, fillText() {}};
    return Object.assign(new Video(), {
        id: "video2", visible: true, videoData: {getImage: jest.fn()}, startOffsetSeconds: 608,
        videoWidth: 1280, videoHeight: 720, widthPx: 550, heightPx: 320,
        in: {zoom: {v0: 100}}, panOffsetX: 0, panOffsetY: 0,
        canvas: {getContext: () => ctx, width: 550, height: 320}, outsideClip: () => true,
    });
}

test("a delayed clip frames the ground consistently before playback and after a seek or resize", () => {
    const v = pane();
    v.renderCanvas(10);
    const initial = v.fovCoverage;
    expect(initial).toBeCloseTo(550 * 9 / 16 / 320);
    // Decoding at half resolution has no effect on the camera projection.
    v.videoWidth = 640;
    v.videoHeight = 360;
    v.getSourceAndDestCoords();
    expect(v.fovCoverage).toBe(initial);
    v.heightPx = 600;
    v.renderCanvas(10);
    expect(v.fovCoverage).toBeCloseTo(550 * 9 / 16 / 600);
    expect(v.videoData.getImage).not.toHaveBeenCalled();
});

test("a scripted portrait pane ignores the browser split and restores live geometry", () => {
    const v = pane();
    v.div = {clientWidth:480, clientHeight:532};
    v.setFromDiv = jest.fn();
    v.setVisibleRaw = b => { v.visible = b; };
    v.videoWidth = 480;
    v.videoHeight = 848;
    const output = new ScriptOutputSize(2160);
    output.set(v, 1223, 2160);
    v.getSourceAndDestCoords();
    expect(v.fovCoverage).toBeCloseTo(1);
    output.set(v, 904, 1596);
    v.getSourceAndDestCoords();
    expect([v.widthPx, v.heightPx, v.scriptPixelRatio]).toEqual([452, 798, 2]);
    expect(v.fovCoverage).toBeCloseTo(1);
    expect(v.setFromDiv).not.toHaveBeenCalled();
    output.restore();
    expect([v.widthPx, v.heightPx]).toEqual([550, 320]);
    v.getSourceAndDestCoords();
    expect(v.setFromDiv).toHaveBeenCalledWith(v.div);
});

test("script export supersamples 3D panes without changing halo widths or losing the preview hook", () => {
    const hook = jest.fn();
    let ratio = .85;
    const v = {renderer:{getPixelRatio:() => ratio, setPixelRatio:r => { ratio = r; }},
        camera:{}, visible:false, widthPx:480, heightPx:532, preRenderFunction:hook,
        setVisibleRaw(b) { this.visible = b; }};
    const output = new ScriptOutputSize(2160, 2);
    output.set(v, 904, 1596);
    expect([v.heightPx, ratio, v.visible]).toEqual([798, 4, true]);
    expect(v.preRenderFunction).not.toBe(hook);
    output.restore();
    expect([v.heightPx, ratio, v.visible, v.preRenderFunction]).toEqual([532, .85, false, hook]);
});

test("each video's crop follows the cameras using it, including mirrors and reassigned panes", () => {
    const a = pane(), b = pane(), mirror = pane();
    mirror.in.mirror = a;
    look = {cameraNode: {}, cameraVideo: mirror, aspectSource: {matchVideoAspect: true, videoAspect: 1}};
    const other = {cameraVideo: b, aspectSource: {matchVideoAspect: false, videoAspect: 1}};
    const third = {cameraVideo: b, aspectSource: {matchVideoAspect: true, videoAspect: 1}};
    look.lookSystem = {views: [look, other]};
    expect(a.lockedToVideoAspect()).toBe(true);
    expect(mirror.lockedToVideoAspect()).toBe(true);
    expect(b.lockedToVideoAspect()).toBe(false);
    look.lookSystem.views.push(third);
    expect(b.lockedToVideoAspect()).toBe(true);
    third.cameraVideo = a;
    expect(b.lockedToVideoAspect()).toBe(false);
});
