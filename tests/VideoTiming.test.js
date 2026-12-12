import {
    advanceVideoPlayback, clipFrame, clipFrameAt, clipRange, clipTiming, videoGaps, videoGapLabel, videoTimelineLength, timedAudio, waitForClipFrame
} from "../src/VideoTiming";

const sit = {fps: 30, aFrame: 120, videoFrames: 2155};
const primary = {ownsTimeline: true, videoData: {frames: 2155, originalFps: 29.97}};
const secondary = {ownsTimeline: false, startOffsetSeconds: 608, videoData: {frames: 4648, originalFps: 30}};

test("a delayed second recording extends playback without stretching the first", () => {
    expect(clipRange(primary, sit)).toEqual({start: 0, end: 2155});
    expect(clipRange(secondary, sit)).toEqual({start: 18240, end: 22888});
    expect(clipFrame(secondary, sit, 18240)).toBe(0);
    expect(clipFrame(secondary, sit, 22887)).toBe(4647);
    expect(videoTimelineLength(sit, primary, secondary)).toBe(22888);
});

test("zero offsets preserve the original duration even with a longer secondary", () => {
    expect(videoTimelineLength(sit, primary, {...secondary, startOffsetSeconds: 0})).toBe(2155);
});

test("lock to In adds the offset before converting to the second camera rate", () => {
    const view = {...secondary, startOffsetSeconds: 0.5, lockToInFrame: true,
        videoData: {originalFps: 24, frames: 48}};
    expect(clipRange(view, sit)).toEqual({start: 135, end: 195});
    expect(clipFrame(view, sit, 135)).toBe(0);
    expect(clipFrame(view, sit, 165)).toBe(24);
    expect(clipFrame(view, sit, 194)).toBe(47);
});

test("a negative primary start skips footage at time zero", () => {
    const view = {...primary, startOffsetSeconds: -1.5};
    expect(clipFrame(view, sit, 0)).toBe(45);
    expect(videoTimelineLength(sit, view)).toBe(2110);
});

test("a timing snapshot keeps its mapping when In moves during a long run", () => {
    const view = {...secondary, startOffsetSeconds: 0.5, lockToInFrame: true,
        videoData: {originalFps: 24, frames: 48}};
    const timing = clipTiming(view, sit);
    expect(timing).toEqual({start: 135, rate: 24, fps: 30});
    expect(clipFrameAt(timing, 165)).toBe(clipFrame(view, sit, 165));
    const moved = {...sit, aFrame: 300};
    expect(clipFrame(view, moved, 165)).toBe(0);
    expect(clipFrameAt(timing, 165)).toBe(24);
});

describe("video gap replay", () => {
    const scene = {...sit, aFrame: 0, bFrame: 22887};
    const gaps = videoGaps([primary, secondary], scene);

    test("uses the union of recording coverage, independent of camera order, visibility and rate", () => {
        expect(gaps).toEqual([{start: 2155, end: 18240}]);
        expect(videoGaps([secondary, {...primary, visible: false}], scene)).toEqual(gaps);
        expect(videoGapLabel(gaps, 2154, 30)).toBe("");
        expect(videoGapLabel(gaps, 2155, 30)).toBe("Skipping 536 Seconds");
        expect(videoGapLabel(gaps, 18240, 30)).toBe("");
        const short = {...secondary, startOffsetSeconds: 2, videoData: {frames: 48, originalFps: 24}};
        expect(videoGaps([short, primary], {...scene, bFrame: 2154})).toEqual([]);
        expect(videoGaps([short, {...primary, startOffsetSeconds: 9}], {...scene, bFrame: 500}))
            .toEqual([{start: 120, end: 270}]);
    });

    test("trims the replay to In/Out, including partial and multiple gaps", () => {
        expect(videoGaps([primary, secondary], {...scene, aFrame: 2400, bFrame: 2699}))
            .toEqual([{start: 2400, end: 2700}]);
        expect(videoGaps([{...primary, startOffsetSeconds: 4}, secondary], {...scene, bFrame: 23000}))
            .toEqual([{start: 0, end: 120}, {start: 2275, end: 18240}, {start: 22888, end: 23001}]);
        expect(videoGaps([primary, {...secondary, lockToInFrame: true, startOffsetSeconds: 3}],
            {...scene, aFrame: 2200, bFrame: 2400})).toEqual([{start: 2200, end: 2290}]);
    });

    test("leaves short intervals, loading clips and scenes without video alone", () => {
        expect(videoGaps([null, {}], scene)).toEqual([]);
        expect(videoGaps([primary, {...secondary, videoLoadPending: true}], scene)).toEqual([]);
        expect(videoGaps([primary], {...scene, bFrame: 2214})).toEqual([]);
        expect(videoGaps([primary], {...scene, bFrame: 2274}, 2)).toEqual([]);
    });

    test("crosses the whole gap in two seconds, preserving elapsed time on either side", () => {
        expect(advanceVideoPlayback(2155, 1, 30, gaps)).toBe(10197.5);
        expect(advanceVideoPlayback(2125, 4, 30, gaps)).toBe(18270);
        expect(advanceVideoPlayback(18270, -4, 30, gaps)).toBe(2125);
        expect(advanceVideoPlayback(2095, 3, 120, gaps)).toBe(18300);
        expect(advanceVideoPlayback(10197.5, -1, 15, gaps)).toBe(2155);
        let frame = 2155;
        for (let i = 0; i < 60; i++) frame = advanceVideoPlayback(frame, 1 / 30, 30, gaps);
        expect(frame).toBeCloseTo(18240, 8);
        expect(videoGapLabel(gaps, frame, 30)).toBe("");
    });
});

test("viewport exports wait for the displayed source frame and skip the gap", async () => {
    const waitForFrame = jest.fn();
    const view = {videoData: {waitForFrame}, outsideClip: f => f < 18240, streamFrame: f => f - 18240};
    await waitForClipFrame(view, 18239);
    expect(waitForFrame).not.toHaveBeenCalled();
    await waitForClipFrame(view, 18300);
    expect(waitForFrame).toHaveBeenCalledWith(60);
});

test("offset audio is silent in the gap and starts inside a clip on a partial export", async () => {
    const start = jest.fn();
    const old = global.OfflineAudioContext;
    global.OfflineAudioContext = class {
        createBufferSource() { return {connect() {}, start}; }
        startRendering() { return Promise.resolve("mix"); }
    };
    try {
        const view = {...secondary, videoData: {audioHandler: {
            decodingComplete: true, getAudioBufferForExport: () => ({duration: 150}),
        }}};
        expect(timedAudio([view], sit, 90, 1).chunks).toBeNull();
        await timedAudio([view], sit, 18210, 3).chunks.next();
        expect(start).toHaveBeenCalledWith(1, 0, 150);
        await timedAudio([view], sit, 18300, 3).chunks.next();
        expect(start).toHaveBeenCalledWith(0, 2, 148);
        await timedAudio([view], sit, 2125, 4, [{start: 2155, end: 18240}]).chunks.next();
        expect(start).toHaveBeenLastCalledWith(3, 0, 150);
        const padded = {videoData: {frames: 90, audioHandler: view.videoData.audioHandler}};
        await timedAudio([padded], sit, 60, 3, [{start: 90, end: 18240}]).chunks.next();
        expect(start).toHaveBeenLastCalledWith(0, 2, 1);
    } finally {
        global.OfflineAudioContext = old;
    }
});
