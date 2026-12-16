import {VideoScrubPreview} from "../src/VideoScrubPreview";
import {VideoDecodeWorkerManager} from "../src/CVideoDecodeWorker";
import {CVideoWebCodecBase} from "../src/CVideoWebCodecBase";
import {Globals} from "../src/Globals";

jest.mock("../src/Globals", () => ({Globals: {settings: {videoMaxSize: "720P"}}, setRenderOne: jest.fn()}));
jest.mock("../src/CVideoAndAudio", () => ({CVideoAndAudio: class {}}));
jest.mock("../src/utils", () => ({}));
jest.mock("../src/par", () => ({par: {frame: 0}}));
jest.mock("../src/configUtils", () => ({isAdmin: () => false}));
jest.mock("../src/showError", () => ({}));

const image = (width = 1280, height = 720) => ({width, height, close: jest.fn()});
let source, preview, ready, messages;

beforeEach(() => {
    jest.useFakeTimers();
    messages = [];
    jest.spyOn(VideoDecodeWorkerManager.prototype, "init").mockImplementation(function() {
        this.worker = {postMessage: msg => messages.push(msg)};
    });
    source = Object.assign(Object.create(CVideoWebCodecBase.prototype), {
        config: {codec: "avc1.test"}, effectiveRotation: 90, videoSpeed: 1, videoWidth: 1280, videoHeight: 720,
        getStabilizedImage: jest.fn((_, img) => img), createBlankFrame: () => null,
        requestGroup: jest.fn(), imageCache: [], chunks: [], groups: [],
    });
    for (let i = 0; i < 450; i++) {
        const key = i % 150 === 0;
        if (key) source.groups.push({frame: i, length: 150, timestamp: i});
        source.chunks.push({type: key ? "key" : "delta", timestamp: i, byteLength: 1, copyTo: buf => {new Uint8Array(buf)[0] = i;}});
    }
    source.buildTimestampMap();
    ready = jest.fn();
    source.scrubPreview = preview = new VideoScrubPreview(ready);
});

afterEach(() => {
    preview.dispose();
    jest.restoreAllMocks();
    jest.useRealTimers();
    delete Globals.inMainViewRender;
});

function configured() {
    preview.worker._handleMessage({type: "configured"});
}

function finish(groupId, bitmap) {
    if (bitmap) preview.worker._handleMessage({type: "frame", groupId, frameNumber: groupId, bitmap});
    preview.worker._handleMessage({type: "groupFlushed", groupId});
}

test("a busy playback worker dispatches only the latest group and never replays earlier seeks", () => {
    source.groupsPending = 1;
    for (const group of source.groups) source.handleBusyDecoder(group);
    source.handleGroupComplete();
    expect(source.requestGroup).not.toHaveBeenCalled();
    source.groupsPending = 0;
    source.handleGroupComplete();
    source.handleGroupComplete();
    expect(source.requestGroup.mock.calls).toEqual([[source.groups.at(-1)]]);
});

test("dragging back to a cached frame cancels deferred playback even without a new decode", () => {
    source.imageCache[15] = image();
    source.groupsPending = 0;
    for (const group of source.groups) source.handleBusyDecoder(group);
    expect(preview.get(source, 15)).toBe(source.imageCache[15]);
    source.handleGroupComplete();
    expect(source.requestGroup).not.toHaveBeenCalled();
    expect(messages).toHaveLength(0);
});

test("one pending seek skips intermediate positions and converts only the requested neighborhood", () => {
    expect(preview.get(source, 10)).toBeNull();
    preview.get(source, 60);
    expect(messages).toEqual([expect.objectContaining({type: "configure", effectiveRotation: 90, videoMaxSize: "720P"})]);
    configured();
    const job = messages[1];
    expect(job.groupId).toBe(60);
    expect(job.chunks).toHaveLength(63);
    expect(new Uint8Array(job.chunks[60].data)[0]).toBe(60);
    expect(job.timestampMap.map(t => t.frameNumber)).toEqual([58, 59, 60, 61, 62]);
    preview.get(source, 180);
    preview.get(source, 320);
    expect(messages).toHaveLength(2);
    const bitmap = image();
    finish(60, bitmap);
    expect(messages[2].groupId).toBe(320);
    expect(messages[2].chunks[0].timestamp).toBe(300);
    expect(preview.get(source, 320)).toBe(bitmap);
    expect(source.getStabilizedImage).toHaveBeenLastCalledWith(320, bitmap, 60);
    expect(ready).toHaveBeenCalledTimes(1);
    const exact = image();
    finish(320, exact);
    expect(preview.get(source, 320)).toBe(exact);
    expect(preview.lastShownFrame).toBe(320);
    expect(source.requestGroup).not.toHaveBeenCalled();
    source.flushEntireCache();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(exact.close).toHaveBeenCalledTimes(1);
    expect(messages.at(-1).type).toBe("dispose");
});

test("a cache hit cancels the queued seek and keeps the actual frame for the next gap", () => {
    source.videoSpeed = 2;
    const exact = source.imageCache[12] = image();
    expect(preview.get(source, 25)).toBe(exact);
    expect(messages).toHaveLength(0);
    preview.get(source, 400);
    configured();
    preview.get(source, 600);
    expect(preview.get(source, 24)).toBe(exact);
    expect(preview.lastShownFrame).toBe(12);
    finish(200, image());
    expect(messages).toHaveLength(2);
    expect(preview.get(source, 26)).toBe(exact);
    expect(source.getStabilizedImage).toHaveBeenLastCalledWith(13, exact, 12);
});

test("an open GOP includes the next keyframe as a reference for earlier display times", () => {
    source.chunks[150].timestamp = source.groups[1].timestamp = 152;
    source.chunks[151].timestamp = 150;
    source.chunks[152].timestamp = 151;
    source.buildTimestampMap();
    preview.get(source, 150);
    configured();
    expect(messages[1].chunks.at(0).timestamp).toBe(0);
    expect(messages[1].chunks.at(-1).timestamp).toBe(151);
    expect(messages[1].timestampMap.map(t => t.frameNumber)).toEqual([148, 149, 150, 151]);
});

test("a missing output falls back to normal decode without retrying the same preview", () => {
    preview.get(source, 50);
    configured();
    finish(50);
    expect(preview.failed).toBe(true);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(messages.at(-1).type).toBe("dispose");
});

test("large frames stay within the bitmap budget and an idle preview releases its decoder", () => {
    source.videoWidth = 3840;
    source.videoHeight = 2160;
    const a = image(3840, 2160), b = image(3840, 2160);
    preview.get(source, 20);
    configured();
    expect(messages[1].timestampMap).toHaveLength(1);
    finish(20, a);
    preview.get(source, 55);
    finish(55, b);
    expect(preview.images.size).toBe(2);
    jest.advanceTimersByTime(5100);
    expect(preview.images.size).toBe(0);
    expect(a.close).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
    expect(messages.at(-1).type).toBe("dispose");
    expect(preview.failed).toBeFalsy();
});

test("release shows the exact decoded preview until the playback cache is ready", () => {
    const exact = image();
    preview.images.set(140, exact);
    source._workerManager = {configured: true, busy: false};
    Globals.inMainViewRender = true;
    expect(source.getImage(140)).toBe(exact);
    expect(source.requestGroup.mock.calls.map(([g]) => g.frame)).toEqual([0, 150]);
    source._workerManager.busy = true;
    source.requestGroup.mockClear();
    Globals.inMainViewRender = false;
    expect(source.getImage(140)).toBeNull();
    expect(source.requestGroup.mock.calls.map(([g]) => g.frame)).toEqual([150, 0]);
    Globals.inMainViewRender = true;
    const playback = source.imageCache[140] = image();
    expect(source.getImage(140)).toBe(playback);
});
