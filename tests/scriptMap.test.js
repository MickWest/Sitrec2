/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {BufferGeometry, PerspectiveCamera, Texture, Vector3} from "three";
import {NodeMan} from "../src/Globals";
import {GlobalScene} from "../src/LocalFrame";
import {runScriptJS} from "../src/scriptedVideo/ScriptJSRunner";
import {mapVideoFrame, sampleCurve} from "../src/scriptedVideo/ScriptMapCommands";
import {ScriptMapLayers, pathPoints} from "../src/scriptedVideo/ScriptMapLayers";
import {computeCamera, prepareEvents} from "../src/scriptedVideo/ScriptCameraEngine";
import {drawMapPaths} from "../src/scriptedVideo/ScriptMapPaths";

jest.mock("../src/Globals", () => ({NodeMan:{get:jest.fn()}, Sit:{frames:31, fps:30}}));
jest.mock("../src/LocalFrame", () => ({GlobalScene:new (jest.requireActual("three").Scene)()}));
jest.mock("../src/threeExt", () => ({getPointBelow:p => p.clone().setZ(0)}));
jest.mock("../src/LLA-ECEF-ENU", () => ({
    LLAToECEF:(lat, lon, z) => new (jest.requireActual("three").Vector3)(lon, lat, z)
}));
jest.mock("../src/SphericalMath", () => ({
    getLocalUpVector:() => new (jest.requireActual("three").Vector3)(0, 0, 1),
    getLocalNorthVector:() => new (jest.requireActual("three").Vector3)(0, 1, 0),
    getLocalEastVector:() => new (jest.requireActual("three").Vector3)(1, 0, 0)
}));

let nodes;
const at = t => t * 30;
const chart = () => ({
    north:10, south:-10, east:15, west:-15, altitude:100,
    overlayMaterial:{visible:true}, createFlatGeometry:() => new BufferGeometry(), texture:new Texture(),
    getCornerLLAs:() => [{lat:10, lon:-15},{lat:10, lon:15},{lat:-10, lon:15},{lat:-10, lon:-15}]
});
beforeEach(() => {
    nodes = {chart:chart()};
    NodeMan.get.mockImplementation(id => nodes[id]);
});
afterEach(() => {
    jest.restoreAllMocks();
    GlobalScene.clear();
});

test("a reusable opening schedules concurrent layers and keeps camera and caption lanes stable", async () => {
    const script = [
        'view main',
        'const base = "chart";',
        'mapOverlay(base, 4, {opacity:[[2,1],[4,0]]});',
        'trackPath("raw", 6, {dots:true, raw:true, lift:[[2,0],[6,1]], curtain:[0,.2]});',
        'text("One", 3);',
        'await mapCamera(base, 3, {orthographic:true, fov:60});',
        'text("Two", 4);',
        'await mapCamera(base, 4, {orthographic:false, elevation:30, bearing:160});',
        'trackPath("fit", 2, {label:"Fit", reveal:[0,1]});',
        'text("Three", 2);',
        'await wait(2);',
    ].join("\n");
    const s = await runScriptJS(script);
    expect(s.errors).toEqual([]);
    expect(s.totalDuration).toBe(9);
    expect(s.numLanes).toBe(4);
    expect(s.cameraBeats.map(e => e._lane)).toEqual([0,0,0]);
    expect(s.events.filter(e => e.type === "text").map(e => e._lane)).toEqual([1,1,1]);
    expect(s.events.filter(e => e.type === "trackPath").map(e => e._lane)).toEqual([3,3]);
    prepareEvents(s.events, "main", at);
    const pose = t => computeCamera(s.cameraBeats, t, at).pose;
    const first = pose(0), second = pose(3);
    expect(first.mapView.orthographic).toBe(true);
    expect(second.mapView.orthographic).toBe(false);
    expect(second.position.distanceTo(first.position)).toBeCloseTo(0, 8);
    expect(first.lookTarget.z).toBeCloseTo(30.48);
    expect(first.position.z - first.lookTarget.z).toBeCloseTo(10 / Math.tan(Math.PI / 6));
    expect(first.up.distanceTo(new Vector3(0,1,0))).toBeLessThan(1e-10);
    expect(pose(5).mapView).toMatchObject({bearing:170,elevation:60});
    expect(pose(8).mapView.elevation).toBe(30);
    expect(pose(1).position).toEqual(first.position);
});

test("cross north on the short arc and keep a perpendicular camera up at the pole", async () => {
    const s = await runScriptJS('await mapCamera("1,2,3", 1, {bearing:350, distance:100});\n' +
        'await mapCamera("3,4,5", 2, {bearing:10, distance:400, elevation:20});');
    expect(s.errors).toEqual([]);
    prepareEvents(s.events, "main", at);
    const pose = computeCamera(s.cameraBeats, 2, at).pose;
    // One third of the eventual change in scale, hence a third of the pan.
    expect(pose.lookTarget).toEqual(new Vector3(2,1,3).lerp(new Vector3(4,3,5),1/3));
    expect(pose.mapView.distance).toBeCloseTo(200);
    expect(pose.mapView.bearing % 360).toBe(0);
    expect(pose.position.clone().sub(pose.lookTarget).dot(pose.up)).toBeCloseTo(0);
});

test.each([
    ['trackPath("A",2,{lift:1.5})', "lift"],
    ['trackPath("A",2,{reveal:[[2,0],[2,1]]})', "reveal"],
    ['trackPath("A",2,{color:"red"})', "color"],
    ['trackPath("A",2,{frames:[4,2]})', "frames"],
    ['mapCamera("chart",2,{height:10,distance:5})', "height or distance"],
    ['mapCamera("chart",2,{elevation:92})', "elevation"],
    ['mapOverlay("chart",3,{frames:[3,8]})', "require a video"],
    ['mapOverlay("chart",2,{misspelling:true})', "Unknown option"],
    ['mapOverlay("chart",0)', "duration"],
    ['mapCamera("",1)', "name"]
])("%s reports bad arguments on the script line", async (source, err) => {
    const s = await runScriptJS(source + ";");
    expect(s.errors.join(" ")).toContain(err);
    expect(s.errors.join(" ")).toMatch(/line 1/);
});

test("layer curves hold outside their keys and are independent of playback order", () => {
    const keys = [[1,0],[3,1],[5,1],[7,0]];
    expect([6,0,8,1.5,4,2].map(t => sampleCurve(keys,t,10))).toEqual([.5,0,0,.15625,1,.5]);
    expect(sampleCurve([1,0],2,4)).toBe(.5);
    expect(sampleCurve(.25,7,8)).toBe(.25);
});

test("movie time uses inclusive endpoints, source fps and holds in both directions", () => {
    const source = {fps:24, frames:48};
    const video = {start:9, options:{}};
    const sample = t => mapVideoFrame(video, t, source);
    expect([8,9,9+1/24,10,11,20,9].map(sample)).toEqual([0,0,1,24,47,47,0]);
    video.options = {frames:[32,21],fps:10};
    expect([9,9.1,10,11,9].map(sample)).toEqual([32,31,22,21,32]);
    video.options.frames = [12,12];
    expect(sample(100)).toBe(12);
});

test("raw fixes respect start overrides, manual offset, simulation speed and inclusive bounds", () => {
    const scene = {startTime:"2025-01-01T00:00:00Z",fps:10,simSpeed:2,frames:80};
    const track = {frames:5, timeOffset:1, getTrackStartTimeOffsetSeconds:()=>.5,
        getTime:i => Date.parse(scene.startTime) + 1000 * i,
        getPosition:i => new Vector3(i,0,400+i)};
    // 1.5 seconds of UTC correspond to 7.5 frames at 2x.
    const points = pathPoints(track, {raw:true,frames:[0,7.5]}, scene);
    expect(points.map(p => [p.frame,p.p.z,p.ground.z])).toEqual([[2.5,402,0],[7.5,403,0]]);
    const p = pathPoints({p:f=>new Vector3(0,f,10)}, {}, {frames:10000});
    expect(p).toHaveLength(513);
    expect(p.at(-1).p.y).toBe(9999);
});

test("missing layers warn with their source lines", () => {
    const layers = new ScriptMapLayers([
        {type:"mapOverlay",name:"missing",options:{},line:2},
        {type:"mapOverlay",name:"chart",options:{video:"missing.mp4"},line:3},
        {type:"trackPath",name:"absent",options:{},line:6}
    ]);
    expect(layers.warnings).toEqual(["line 2: Ground overlay not found: missing",
        "line 3: Video not found: missing.mp4","line 6: Track not found: absent"]);
});

test("overlapping still cues borrow a texture, suppress the original while playing and restore it", () => {
    const src = nodes.chart, dispose = jest.spyOn(src.texture,"dispose");
    const event = {type:"mapOverlay",name:"chart",start:2,dur:2,options:{opacity:[1,0]}};
    const layers = new ScriptMapLayers([event,{...event,start:3}]);
    expect(src.overlayMaterial.visible).toBe(true);
    layers.update(3);
    expect(GlobalScene.children).toHaveLength(2);
    expect(src.overlayMaterial.visible).toBe(false);
    expect(layers.maps[0].mesh.material.map).toBe(src.texture);
    expect(layers.maps[0].mesh.material.opacity).toBe(.5);
    layers.update(5);
    expect(GlobalScene.children.every(m => !m.visible)).toBe(true);
    layers.dispose();
    expect(src.overlayMaterial.visible).toBe(true);
    expect(GlobalScene.children).toHaveLength(0);
    expect(dispose).not.toHaveBeenCalled();
});

test("decode the inactive recording by name, hold its exact last image, and seek back without switching videos", async () => {
    const drawImage = jest.fn();
    jest.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue({drawImage});
    let loaded = -1;
    const data = {fps:10, frames:100, waitForFrame:jest.fn(async f => { loaded=f; return true; }),
        getImage:f => ({width:640,height:360,frame:f}), isFrameLoaded:f=>f===loaded};
    const original = {};
    nodes.video = {videoData:original, videos:[{fileName:"screen.mp4", videoData:data}]};
    const layers = new ScriptMapLayers([{type:"mapOverlay",name:"chart",start:1,dur:12,
        options:{video:"screen.mp4",frames:[2,12]}}]);
    const layer = layers.maps[0];
    layers.update(1);
    expect(drawImage).not.toHaveBeenCalled();
    for (const t of [1,2,10,1.3]) {
        await layers.prepareFrame(t);
        layers.update(t);
    }
    expect(drawImage.mock.calls.map(([arg])=>arg.frame)).toEqual([2,12,5]);
    expect(data.waitForFrame).toHaveBeenCalledTimes(3);
    expect(nodes.video.videoData).toBe(original);
    expect(layer.mesh.material.map.image.width).toBe(640);
    data.waitForFrame.mockResolvedValueOnce(false);
    await expect(layers.prepareFrame(1.8)).rejects.toThrow("screen.mp4 frame 10");
    const dispose = jest.spyOn(layer.texture,"dispose");
    layers.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
});

test("the visible line rises above the fixed footprint and stays clipped to the main pane", () => {
    const cam = new PerspectiveCamera(90,1,.1,1000);
    cam.position.set(0,-10,5);
    cam.lookAt(0,0,0);
    cam.updateMatrixWorld();
    const points = [-1,1].map(x => ({p:new Vector3(x,0,5), ground:new Vector3(x,0,0)}));
    const event = {start:0,dur:2,options:{lift:[0,1]}};
    const ctx = Object.fromEntries("save restore translate rect clip beginPath moveTo lineTo stroke".split(" ").map(k=>[k,jest.fn()]));
    const draw = t => {
        ctx.moveTo.mockClear();
        drawMapPaths(ctx,800,400,t,{left:.5,top:0,width:.5,height:1},cam,[{points,event}]);
        return ctx.moveTo.mock.calls[0][1];
    };
    expect(draw(0)).toBeCloseTo(200);
    expect(draw(1)).toBeLessThan(200);
    expect(draw(0)).toBeCloseTo(200);
    expect(ctx.translate).toHaveBeenCalledWith(400,0);
    expect(ctx.rect).toHaveBeenCalledWith(0,0,400,400);
    expect(ctx.clip).toHaveBeenCalledTimes(3);
    expect(points[0].p.z).toBe(5);
});
