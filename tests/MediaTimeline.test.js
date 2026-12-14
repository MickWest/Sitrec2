/** @jest-environment jsdom */

import {clipFrame, clipRange, readTimelineClip, timedAudio, videoGaps, videoTimelineLength} from "../src/VideoTiming";
import {mediaRow, placeMedia, snapMedia} from "../src/timeline/MediaPlacement";
import {MediaRows} from "../src/timeline/MediaRows";
import {elapsedTime, timeAxis} from "../src/timeline/TimeAxis";

const sit = {frames:22888, videoFrames:2155, framesFromVideo:true, fps:30, aFrame:0, bFrame:22887};
const first = {id:"video", videoData:{frames:2155}};
const second = {id:"video2", startOffsetSeconds:608, ownsTimeline:false, videoData:{frames:4648, originalFps:30}};
const placed = (view, action, frame) => ({...view, ...placeMedia(view, sit, action, frame).patch});

test("the compressed ruler and its inverse preserve every frame across both recordings and the gap", () => {
    const gaps = videoGaps([first, second], sit);
    const axis = timeAxis(22887, gaps, 1200);
    expect(axis.folds).toHaveLength(1);
    expect((axis.display(18240)-axis.display(2155))*1200/axis.length).toBeCloseTo(76);
    expect(axis.display(1)-axis.display(0)).toBeCloseTo(axis.display(18241)-axis.display(18240));
    expect(elapsedTime((18240-2155)/30)).toBe("8:56.167");
    expect(elapsedTime(59.9999,2)).toBe("1:00.00");
    let errors = 0;
    for (let i=0;i<sit.frames;i++) if (Math.round(axis.frame(axis.display(i))) !== i) errors++;
    expect(errors).toBe(0);
    expect(timeAxis(22887,[]).display(18240)).toBe(18240);
});

test("multiple gaps, clips overlapping In and Out, and an all-gap selection remain invertible", () => {
    const axis = timeAxis(900, [{start:0,end:300},{start:400,end:700},{start:800,end:901}], 800);
    expect(axis.folds).toHaveLength(3);
    for (const i of [0,1,299,300,395,400,600,702,898,900]) expect(axis.frame(axis.display(i))).toBeCloseTo(i);
    expect(timeAxis(90,[{start:0,end:91}]).length).toBe(90);
    expect(timeAxis(0).length).toBe(1);
});

test("moving the second clip never truncates project keys or moves the source in point", () => {
    const moved = placed(second, "move", 1500);
    expect(clipRange(moved,sit)).toEqual({start:1500,end:6148});
    expect(clipFrame(moved,sit,1500)).toBe(0);
    expect(videoTimelineLength(sit, first, moved)).toBe(sit.frames);
    expect(videoTimelineLength(sit, first, placed(second,"move",18241))).toBe(22889);
    expect(clipRange(second,sit).start).toBe(18240);
    const locked = placed(second,"lock");
    expect(placeMedia(locked,sit,"move",42)).toBeUndefined();
    expect(placeMedia(locked,sit,"left",18400)).toBeUndefined();
    expect(mediaRow(placed(locked,"lock"),sit).locked).toBe(false);
});

test("trim hides source pictures, moving preserves trims, and resetting reveals those pictures", () => {
    const head = placed(second,"left",18300);
    const trim = placed(head,"right",18400);
    expect(clipRange(trim,sit)).toEqual({start:18300,end:18400});
    expect(clipFrame(trim,sit,18300)).toBe(60);
    const moved = placed(trim,"move",400);
    expect(clipFrame(moved,sit,400)).toBe(60);
    expect(clipRange(moved,sit)).toEqual({start:400,end:500});
    expect(clipRange(placed(moved,"reset",0),sit)).toEqual({start:340,end:4988});
    expect(clipRange(placed(head,"right",18250),sit)).toEqual({start:18300,end:18301});
});

test("saved placements retain trims, length and lock and ignore unknown or invalid values", () => {
    const clip = placed(placed(placed(second, "left", 18250), "right", 20000), "lock").timelineClip;
    expect(readTimelineClip(JSON.parse(JSON.stringify(clip)))).toEqual({head:10,tail:2888,floor:22888,locked:true});
    expect(readTimelineClip({head:-1,tail:1.5,floor:1e14,locked:"true",name:"test"})).toBeUndefined();
    expect(readTimelineClip(undefined)).toBeUndefined();
});

test("still images hold throughout an old scene, or between two chosen edges", () => {
    const image = {id:"video2", videoData:{isStill:true}};
    expect(clipRange(image,sit)).toEqual({start:0,end:22888});
    const timed = placed(placed(image,"left",300),"right",500);
    expect(clipRange(timed,sit)).toEqual({start:300,end:500});
    expect(clipRange(placed(timed,"move",600),sit)).toEqual({start:600,end:800});
    expect(clipRange(placed(timed,"reset",0),sit)).toEqual({start:0,end:22888});
});

test("snap compares both placement edges at the display scale", () => {
    expect(snapMedia(12,[0,80],[5,93],f=>2*f)).toBe(13);
    expect(snapMedia(12,[0],[5,93],f=>2*f)).toBe(12);
});

test("the start field is absolute even when the source is trimmed and referenced to In", () => {
    const scene = {...sit, aFrame: 120};
    const original = {...second, lockToInFrame:true, timelineClip:{head:15}};
    const proposed = placeMedia(original, scene, "move", 150);
    expect(proposed.start).toBe(150);
    expect(proposed.patch.startOffsetSeconds).toBe(.5);
    expect(clipFrame({...original,...proposed.patch}, scene, 150)).toBe(15);
    expect(placeMedia(second, sit, "move", 18240)).toBeUndefined();
    expect(placeMedia(second, sit, "right", 30000)).toBeUndefined();
    expect(placeMedia(first, sit, "reset", 0)).toBeUndefined();
});

test("clip pointer drags preview first, commit once, respect Shift and cancel without editing", () => {
    const row = mediaRow(first, sit);
    const changePlacement = jest.fn();
    const m = {
        scene: () => sit, frames: () => sit.frames, fps: () => sit.fps, frame: () => 100,
        markers: () => [2100], limits: () => [0,sit.bFrame], gaps: () => [], markerVersion: () => 0,
        skip: () => true, collapse: () => true, locked: () => false, media: () => [row], changePlacement
    };
    const editor = {m, draw: jest.fn(), fitRange: jest.fn()};
    const div = () => document.createElement("div");
    const rows = new MediaRows(editor, div());
    rows.panel = div();
    const canvas = document.createElement("canvas");
    canvas.setPointerCapture = jest.fn();
    const line = {label: div(), canvas, x: f => f, pos: e => e.offsetX};
    rows.build(() => line);
    const pointer = x => ({pointerId: 1, button: 0, clientX: x, offsetX: x});
    canvas.onpointerdown(pointer(400));
    canvas.onpointermove(pointer(501));
    expect(line.preview.start).toBe(100);
    expect(changePlacement).not.toHaveBeenCalled();
    canvas.onpointermove({...pointer(501),shiftKey:true});
    expect(line.preview.start).toBe(101);
    canvas.onlostpointercapture();
    expect(changePlacement).toHaveBeenCalledWith(row, expect.objectContaining({start:101}));
    canvas.onpointerdown(pointer(row.end));
    canvas.onpointermove(pointer(2099));
    expect(line.preview.end).toBe(2100);
    canvas.onpointercancel();
    canvas.onlostpointercapture();
    expect(line.preview).toBeNull();
    canvas.onpointerdown(pointer(400));
    canvas.onlostpointercapture();
    canvas.ondblclick();
    expect(editor.fitRange).toHaveBeenCalledWith(0,2155);
    expect(changePlacement).toHaveBeenCalledTimes(1);
});

test("a trim also clips exported audio at the same source offset", async () => {
    const start = jest.fn();
    const old = global.OfflineAudioContext;
    global.OfflineAudioContext = class {
        createBufferSource() { return {connect() {}, start}; }
        startRendering() { return Promise.resolve("mix"); }
    };
    try {
        const view = placed(placed(first,"left",90),"right",150);
        view.videoData = {...view.videoData,audioHandler:{decodingComplete:true,getAudioBufferForExport:()=>({duration:72})}};
        await timedAudio([view], sit, 60, 5).chunks.next();
        expect(start).toHaveBeenCalledWith(1,3,2);
        await timedAudio([view], sit, 120, 5).chunks.next();
        expect(start).toHaveBeenLastCalledWith(0,4,1);
    } finally {
        global.OfflineAudioContext = old;
    }
});
