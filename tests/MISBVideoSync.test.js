/** @jest-environment jsdom */
import {comparisonFrame, misbVideoPlan, tileMISBViews} from "../src/MISBVideoSync";
import {isPairedFrameHold, misbFrameClock, videoForMISB} from "../src/MISBVideoTiming";
import {restoreVideoSlot, restoringVideoAsset, savedVideoSlots, saveVideoSlots, videoSlotForFile} from "../src/VideoSlots";
import {clipFrame, videoGaps, videoTimelineLength, videoViews} from "../src/VideoTiming";
import {mediaRow} from "../src/timeline/MediaPlacement";

const start = Date.parse("2026-06-15T19:59:45Z");
const sit = {frames: 3750, fps: 30, videoFrames: 2700};
function batch() {
    const entries = [90, 60, 30, 30].map((seconds, i) => ({
        fileName: "camera" + (i + 1) + ".ts_h264_256.h264",
        videoData: {frames: seconds * 30, detectedFps: 30},
    }));
    const sources = [15, 0, 30, 95].map((seconds, i) => ({
        trackIndex: 0, anglesController: {id: "angles" + i}, trackDataNode: {
            misb: {sourceFile: "camera" + (i + 1) + ".ts_klv_257.klv", pesPTSus: [0]},
            getTrackStartTime: () => start + seconds * 1000 + 50,
            getRecordPTSms: () => 50,
        },
    }));
    const tracks = {iterate: cb => sources.forEach((source, i) => { cb(i, source); })};
    const primary = {videos: entries.slice().reverse()};
    return {entries, sources, tracks, primary};
}

function split() {
    const {primary, tracks, sources} = batch();
    const plan = misbVideoPlan([primary], tracks);
    const views = plan.clips.map(({entry, offset}, i) => ({
        id: i ? "video" + (i + 1) : "video", startOffsetSeconds: offset, ownsTimeline: !i,
        videos: [entry], currentVideoIndex: 0, videoData: entry.videoData, getCurrentVideoEntry: () => entry,
        updateCurrentVideoEntry() {},
    }));
    views[0].extraVideoViews = views.slice(2);
    const nodes = {get: id => views.find(view => view.id === id)};
    return {nodes, views, plan, sources, tracks};
}

test("four overlapping imports line up on UTC independently of drop order or repeated PIDs", () => {
    const {nodes, views, plan, sources, tracks} = split();
    expect(plan.start).toBe(start);
    expect(plan.clips.map(c => c.track)).toEqual(sources);
    expect(plan.clips.map(c => c.offset)).toEqual([15, 0, 30, 95]);
    expect(videoViews(nodes)).toEqual(views);
    expect(misbVideoPlan(views, tracks).clips.map(c => c.view)).toEqual(views);
    const rows = views.map(view => mediaRow(view, sit));
    expect(rows.map(r => [r.tag, r.start, r.end])).toEqual([
        ["V1", 450, 3150], ["V2", 0, 1800], ["V3", 900, 1800], ["V4", 2850, 3750],
    ]);
    expect(rows[3].name).toBe("camera4.ts");
    expect(new Set(rows.map(r => r.color)).size).toBe(4);
    expect(comparisonFrame(views, sit)).toBe(900);
    expect(videoTimelineLength(sit, ...views)).toBe(3750);
    expect(videoGaps(views, sit)).toEqual([]);
    sources.forEach(({trackDataNode}, i) => {
        const view = videoForMISB(nodes, trackDataNode.misb);
        expect(view).toBe(views[i]);
        const frame = i === 3 ? 3000 : 960;
        const local = [510, 960, 60, 150][i];
        expect(clipFrame(view, sit, frame)).toBe(local);
        expect(misbFrameClock(view, sit)(frame)).toBeCloseTo(local * 1000 / 30);
    });
    expect(videoForMISB(nodes, {sourceFile: "other.ts", pesPTSus: [0]})).toBeUndefined();
});

test("only a held frame with its own synchronized timing stream gets an indicator", () => {
    const {nodes, views, sources} = split();
    const data = views[1].videoData;
    data.isHeldFrame = frame => frame === 2;
    data.framePTSFromPES = true; // Also true for streamed MP4.
    nodes.list = {};
    expect(isPairedFrameHold(nodes, data, 2)).toBe(false);
    const pairingInfo = {mode: "pts", misbNode: sources[0].trackDataNode};
    nodes.list.track = {data: {pairingInfo}};
    expect(isPairedFrameHold(nodes, data, 2)).toBe(false);
    pairingInfo.misbNode = sources[1].trackDataNode;
    expect(isPairedFrameHold(nodes, data, 2)).toBe(true);
    expect(isPairedFrameHold(nodes, data, 1)).toBe(false);
    data.vfr = true;
    expect(isPairedFrameHold(nodes, data, 2)).toBe(false);
    data.vfr = false;
    pairingInfo.mode = "uts";
    expect(isPairedFrameHold(nodes, data, 2)).toBe(false);
});

test("interpolates the owning clip's presentation clock at a different frame rate", () => {
    const {views} = split();
    const view = views[2];
    view.videoData.detectedFps = 15;
    view.videoData.framePTSus = [10000, 70000, 140000];
    const clock = misbFrameClock(view, sit);
    expect([clock(900), clock(901), clock(903), clock(904)]).toEqual([0, 30, 95, 130]);
});

test("no offer while a file is loading, missing or ambiguous", () => {
    const {tracks, primary, sources, entries} = batch();
    entries[0].videoData.loaded = false;
    expect(misbVideoPlan([primary], tracks)).toBeUndefined();
    entries[0].videoData.loaded = true;
    const last = sources.pop();
    expect(misbVideoPlan([primary], tracks)).toBeUndefined();
    sources.push(last, last);
    expect(misbVideoPlan([primary], tracks)).toBeUndefined();
});

test("the four video panes and four matching Look panes share adjacent equal rectangles", () => {
    const make = () => ({setVisible() {}, updateWH() {}, defaultPosition() {}});
    const main = {...make(), visible: true};
    const videos = Array.from({length: 4}, make);
    const looks = videos.map(make);
    tileMISBViews(main, videos, looks);
    expect(videos[0].left).toBe(main.width);
    videos.forEach(({top, left, width, height}, i) => {
        expect(looks[i]).toMatchObject({top, left: left + width, width, height});
        expect(looks[i].left + width).toBeLessThanOrEqual(1.000001);
    });
    expect(videos[2].top).toBe(videos[0].height);
    expect(videos[1].left).toBeCloseTo(looks[0].left + looks[0].width);
});

test("a pending decoder owns its loose asset but a failed legacy fetch can still fall back", () => {
    const {views} = split();
    const view = views[3];
    const entry = view.videos[0];
    view.pendingVideoRestore = {videos: [entry], loadingIndex: 0};
    view.videoData = {frames: 0};
    const scene = {loadedFiles: {[entry.fileName]: "assets/file.h264"}};
    expect(restoringVideoAsset(view, scene, entry.fileName)).toBe(true);
    view.videoData.error = true;
    expect(restoringVideoAsset(view, scene, entry.fileName)).toBe(false);
    view.videoData.error = false;
    entry.staticURL = "different.h264";
    expect(restoringVideoAsset(view, scene, entry.fileName)).toBe(false);
});

test("save and restore keep legacy keys and route each demuxed file to its own slot", () => {
    const {nodes, views} = split();
    const out = {};
    views[3].videos[0].staticURL = "https://example.test/camera4.h264";
    saveVideoSlots(out, nodes, false);
    expect(out.videos[0].fileName).toBe(views[0].videos[0].fileName);
    expect(out.videos2[0].fileName).toBe(views[1].videos[0].fileName);
    expect(out.extraVideos).toHaveLength(2);
    expect(out.extraVideos[1].videos[0].staticURL).toBe(views[3].videos[0].staticURL);
    savedVideoSlots(JSON.parse(JSON.stringify(out))).forEach((slot, i) => {
        const loaded = [];
        const view = {loadVideoFromEntry: entry => loaded.push(entry), setVisible() {}};
        restoreVideoSlot(view, slot);
        restoreVideoSlot(view, slot);
        expect(loaded).toEqual(slot.videos);
        expect(videoSlotForFile(out, loaded[0].fileName)).toBe(views[i].id);
    });
    saveVideoSlots(out, nodes, true);
    expect(out.extraVideos[0].videos[0].staticURL).toBe(views[2].videos[0].fileName);
});
