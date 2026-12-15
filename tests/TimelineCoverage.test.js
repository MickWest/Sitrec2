import {jest} from "@jest/globals";
import {drawCoverage, statusRuns, videoCoverage} from "../src/timeline/Coverage";
import {clipFrame, clipRange} from "../src/VideoTiming";
import {KeyframeRegistry} from "../src/CKeyframeRegistry";

test("keep the short interpolated gaps visible at overview scale", () => {
    const runs = statusRuns(new Uint8Array([0, 1, 1, 4, 1, 0, 5, 5]));
    expect(runs).toEqual([
        {start:1, end:3, value:1}, {start:3, end:4, value:4},
        {start:4, end:5, value:1}, {start:6, end:8, value:5}
    ]);
    const ctx = {fillRect:jest.fn()};
    drawCoverage(ctx, f => f / 10, {runs}, 2);
    expect(ctx.fillStyle).toBe("#ff4040");
    expect(ctx.fillRect).toHaveBeenLastCalledWith(.3, 0, 2, 4);
});

test.each([[15, 1], [30, 1], [60, 1], [25, 2], [29.97, 1]])(
    "cache coverage matches the displayed second clip at %s fps and stretch %s", (fps, videoSpeed) => {
        const sit = {fps:30, frames:200, aFrame:6};
        const imageCache = Array.from({length:36}, (_, i) => i % 4 ? {width:20} : null);
        const view = {startOffsetSeconds:1, ownsTimeline:false, lockToInFrame:true,
            timelineClip:{head:3, tail:4}, videoData:{frames:36, fps, videoSpeed, imageCache}};
        const {runs} = videoCoverage(view, sit);
        const {start, end} = clipRange(view, sit);
        const covered = runs.flatMap(r => Array.from({length:r.end - r.start}, (_, i) => r.start + i));
        const actual = [];
        for (let f = start; f < end; f++) if (imageCache[Math.floor(clipFrame(view, sit, f) / videoSpeed)]) actual.push(f);
        expect(covered).toEqual(actual);
    }
);

test("decode groups use their display range and are clipped at the scene edges", () => {
    const videoData = {
        frames:12, imageCache:[{}, {}, {width:1}, {width:1}, null, {width:1}],
        groups:[{i:2}, {i:4}, {i:6, pending:2}, {i:8, pending:1}],
        getGroupDisplayRange: g => [g.i, g.i + 2]
    };
    const result = videoCoverage({videoData, startOffsetSeconds:-.1}, {fps:30, frames:5});
    expect(result.groups).toEqual([
        {start:0, end:1, status:"cached"}, {start:1, end:3, status:"partial"}, {start:3, end:5, status:"requested"}
    ]);
});

test("a selected camera remains a compact navigation source without duplicating the camera row", () => {
    const registry = new KeyframeRegistry.constructor();
    registry.register("timeline:camera", {getFrames:() => [7, 9]});
    registry.register("broken", {getFrames:() => { throw Error("disposed"); }});
    registry.register("test", {name:"Tool", getFrames:() => new Set([3, NaN, 7.5])});
    expect([...registry.sources("timeline:camera")]).toEqual([{id:"test", name:"Tool", frames:[3, 7]}]);
    expect(registry.getAllFrames()).toEqual([3, 7, 9]);
});
