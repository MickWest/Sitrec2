import {
    compareGraySamplesForDuplicate,
    createFadeExportPlan,
    createVideoExportFramePlan,
    createWideningExportPlan,
    findFadeOverlayView,
    getCanvasDisplayRect,
    VideoExportManager,
} from "../src/VideoExporter";
import {ViewMan} from "../src/CViewManager";
import * as Utils from "../src/utils";

jest.mock('../src/CViewManager', () => ({ViewMan: {get: jest.fn()}}));
jest.mock('../src/ImageExporter', () => ({downloadRenderedImage: jest.fn(() => ({filename: 'frame.png'}))}));
import {downloadRenderedImage} from "../src/ImageExporter";

describe('per-view render dialog', () => {
    afterEach(() => jest.restoreAllMocks());

    test('background loading defaults to Balanced and the original switch still selects full or off', () => {
        const manager = new VideoExportManager();
        expect(manager.backgroundLoadingMode).toBe('balanced');
        expect(manager.waitForBackgroundLoading).toBe(true);
        manager.waitForBackgroundLoading = true;
        expect(manager.backgroundLoadingMode).toBe('full');
        manager.waitForBackgroundLoading = false;
        expect(manager.backgroundLoadingMode).toBe('off');
        expect(manager.waitForBackgroundLoading).toBe(false);
    });

    test('uses the clicked view and the shared export options without changing the selected view', async () => {
        const manager = new VideoExportManager();
        manager.videoExportView = 'lookView';
        manager.videoFormat = 'mp4-h264';
        manager.videoExportLoops = 3;
        manager.includeFrameSkipIndicator = true;
        manager.uniqueFramesOnly = true;
        manager.waitForBackgroundLoading = true;
        const view = {canvas: {}, exportVideo: jest.fn()};
        ViewMan.get.mockReturnValue(view);
        const videoFilter = {signal: {format: 'rs170'}};
        jest.spyOn(manager, 'promptExportSettings').mockResolvedValue(videoFilter);
        await manager.renderSingleViewVideo('mainView');
        expect(ViewMan.get).toHaveBeenCalledWith('mainView', false);
        expect(manager.promptExportSettings).toHaveBeenCalledWith('Render Preview', {viewId: 'mainView', target: 'single'});
        expect(view.exportVideo).toHaveBeenCalledWith('mp4-h264', true, true, {
            backgroundLoadingMode: 'full',
            includeFrameSkipIndicator: true,
            loops: 3, uniqueFramesOnly: true, uniqueFrameMeanAbsDiffThreshold: 1, videoFilter,
        });
        expect(manager.videoExportView).toBe('lookView');
    });

    test('cancelling the dialog does not start an export', async () => {
        const manager = new VideoExportManager();
        const view = {canvas: {}, exportVideo: jest.fn()};
        ViewMan.get.mockReturnValue(view);
        jest.spyOn(manager, 'promptExportSettings').mockResolvedValue(null);
        await manager.renderSingleViewVideo('lookView');
        expect(view.exportVideo).not.toHaveBeenCalled();
    });

    test('Render Single Image downloads the exact preview blob without starting video export', async () => {
        jest.spyOn(Utils, 'getExportPrefix').mockReturnValue('Sitrec');
        const manager = new VideoExportManager();
        const view = {canvas: {}, exportVideo: jest.fn()};
        ViewMan.get.mockReturnValue(view);
        const imageBlob = {type: 'image/png'};
        jest.spyOn(manager, 'promptExportSettings').mockResolvedValue({outputKind: 'image', imageBlob, frame: 42});
        await manager.renderSingleViewVideo('lookView');
        expect(downloadRenderedImage).toHaveBeenCalledWith(imageBlob, expect.objectContaining({viewId: 'lookView', frame: 42}));
        expect(view.exportVideo).not.toHaveBeenCalled();
    });

    test('the Video pane exports only its displayed viewport', async () => {
        const manager = new VideoExportManager();
        ViewMan.get.mockReturnValue({canvas: {}});
        const videoFilter = {signal: {format: 'digital'}};
        jest.spyOn(manager, 'promptExportSettings').mockResolvedValue(videoFilter);
        jest.spyOn(manager, 'exportViewportVideo').mockResolvedValue({});
        await manager.renderSingleViewVideo('video');
        expect(manager.exportViewportVideo).toHaveBeenCalledWith({viewId: 'video', videoFilter});
    });
});

describe("createVideoExportFramePlan", () => {
    test("renders a moving two-second replay, then starts the next clip on its first frame", () => {
        const plan = createVideoExportFramePlan({
            startFrame: 2152, endFrame: 18242, sourceFps: 30, gaps: [{start: 2155, end: 18240}],
        });
        expect(plan.totalFrames).toBe(66);
        expect(plan.frameAt(2)).toBe(2154);
        expect(plan.frameAt(3)).toBe(2155);
        expect(plan.frameAt(33)).toBe(10197);
        expect(plan.frameAt(63)).toBe(18240);
        expect(plan.frameAt(65)).toBe(18242);
        expect(plan.skippedDuplicateFrames).toBe(0);
    });

    test.each([0.5, 1, 3])("replays gaps on each pass at %sx including an output fps cap", playbackSpeed => {
        const plan = createVideoExportFramePlan({
            startFrame: 0, endFrame: 899, sourceFps: 30, playbackSpeed, pingPong: true, loops: 2,
            gaps: [{start: 150, end: 750}],
        });
        const output = Array.from({length: plan.totalFrames}, (_, i) => plan.frameAt(i));
        const gapFrames = output.filter(f => 150 <= f && f < 750);
        expect(gapFrames.length).toBe(4 * 2 * plan.fps);
    });

    test("builds a repeated A-B pingpong sequence", () => {
        const plan = createVideoExportFramePlan({
            startFrame: 10,
            endFrame: 13,
            sourceFps: 30,
            pingPong: true,
            loops: 2,
        });

        expect(plan.sourceFrames).toEqual([10, 11, 12, 13, 12, 11, 10, 11, 12, 13, 12, 11]);
        expect(plan.totalFrames).toBe(12);
        expect(plan.frameAt(0)).toBe(10);
        expect(plan.frameAt(5)).toBe(11);
    });

    test("applies playback speed and output fps cap", () => {
        const plan = createVideoExportFramePlan({
            startFrame: 0,
            endFrame: 9,
            sourceFps: 30,
            playbackSpeed: 3,
        });

        expect(plan.fps).toBe(60);
        expect(plan.frameStep).toBe(1.5);
        expect(plan.totalFrames).toBe(7);
        expect(plan.frameAt(1)).toBe(2);
    });

    test("filters duplicate source frames without changing fps", () => {
        const plan = createVideoExportFramePlan({
            startFrame: 0,
            endFrame: 5,
            sourceFps: 30,
            duplicateFrameSet: new Set([2, 4]),
        });

        expect(plan.sourceFrames).toEqual([0, 1, 3, 5]);
        expect(plan.fps).toBe(30);
        expect(plan.totalFrames).toBe(4);
        expect(plan.skippedDuplicateFrames).toBe(2);
    });
});

describe("createFadeExportPlan", () => {
    const twoFades = () => createFadeExportPlan({
        fps: 10,
        startWithVideo: false,
        initialDelay: 1,
        fadeTime: 2,
        holdTime: 1,
        fades: 2,
        holdFrame: true,
        startFrame: 100,
        endFrame: 103,
        frame: 42,
    });

    test("length is delay + fades x (fade + hold)", () => {
        const plan = twoFades();

        expect(plan.totalSeconds).toBe(7);
        expect(plan.totalFrames).toBe(70);
        expect(plan.fps).toBe(10);
    });

    test("holds the start view, fades out and back for two fades", () => {
        const plan = twoFades();

        expect(plan.alphaAt(0)).toBe(0);            // t=0s, initial delay
        expect(plan.alphaAt(9)).toBe(0);            // t=0.9s, still in the delay
        expect(plan.alphaAt(20)).toBeCloseTo(0.5);  // t=2.0s, halfway through fade 1
        expect(plan.alphaAt(30)).toBe(1);           // t=3.0s, fade 1 done, holding on video
        expect(plan.alphaAt(50)).toBeCloseTo(0.5);  // t=5.0s, halfway back
        expect(plan.alphaAt(60)).toBe(0);           // t=6.0s, back on look, final hold
        expect(plan.alphaAt(69)).toBe(0);
    });

    test("starting on video runs the same schedule inverted", () => {
        const plan = createFadeExportPlan({
            fps: 10, startWithVideo: true, initialDelay: 1, fadeTime: 2, holdTime: 1, fades: 2,
        });

        expect(plan.alphaAt(0)).toBe(1);
        expect(plan.alphaAt(20)).toBeCloseTo(0.5);
        expect(plan.alphaAt(30)).toBe(0);
        expect(plan.alphaAt(69)).toBe(1);
    });

    test("an odd fade count ends on the other view", () => {
        const plan = createFadeExportPlan({
            fps: 10, startWithVideo: false, initialDelay: 0, fadeTime: 1, holdTime: 1, fades: 1,
        });

        expect(plan.totalFrames).toBe(20);
        expect(plan.alphaAt(0)).toBe(0);
        expect(plan.alphaAt(19)).toBe(1);
        expect(plan.alphaEnd).toBe(1);
    });

    test("holdFrame freezes on the current frame, otherwise A-B wraps", () => {
        const held = twoFades();
        expect(held.frameAt(0)).toBe(42);
        expect(held.frameAt(69)).toBe(42);

        const playing = createFadeExportPlan({
            fps: 10, initialDelay: 0, fadeTime: 1, holdTime: 0, fades: 1,
            holdFrame: false, startFrame: 100, endFrame: 103,
        });
        expect(playing.frameAt(0)).toBe(100);
        expect(playing.frameAt(3)).toBe(103);
        expect(playing.frameAt(4)).toBe(100);
    });

    test("carries the plan fields the single-view export loop reads", () => {
        const plan = twoFades();

        expect(plan.playbackSpeed).toBe(1);
        expect(plan.pingPong).toBe(false);
        expect(plan.loops).toBe(1);
        expect(plan.skippedDuplicateFrames).toBe(0);
        expect(plan.totalSourceFrames).toBe(plan.totalFrames);
        expect(plan.nameSuffix).toBe("fade");
    });
});

describe("getCanvasDisplayRect", () => {
    test("a canvas at 100% covers the whole view", () => {
        const view = {widthPx: 493, heightPx: 871, canvas: {style: {width: "100%", height: "100%"}}};

        expect(getCanvasDisplayRect(view)).toEqual({x: 0, y: 0, width: 493, height: 871});
    });

    test("a letterboxed canvas reports its inset rect", () => {
        // matchVideoAspect centring a 0.5625 canvas in a 566x871 div
        const view = {
            widthPx: 566, heightPx: 871,
            canvas: {style: {width: "489px", height: "871px", left: "38.5px", top: "0px"}},
        };

        expect(getCanvasDisplayRect(view)).toEqual({x: 38.5, y: 0, width: 489, height: 871});
    });

    test("falls back to the full view when there is no usable canvas style", () => {
        const full = {x: 0, y: 0, width: 100, height: 200};

        expect(getCanvasDisplayRect({widthPx: 100, heightPx: 200})).toEqual(full);
        expect(getCanvasDisplayRect({widthPx: 100, heightPx: 200, canvas: {style: {width: "0px", height: "0px"}}})).toEqual(full);
    });
});

describe("findFadeOverlayView", () => {
    const makeViewMan = (views) => ({
        iterate(callback) {
            for (const [id, view] of Object.entries(views)) callback(id, view);
        },
    });

    test("finds the overlay child carrying a transparency", () => {
        const lookView = {};
        const mirrorVideo = {overlayView: lookView, transparency: 0.15};
        const label = {overlayView: lookView};
        const ViewMan = makeViewMan({lookView, label, mirrorVideo});

        expect(findFadeOverlayView(ViewMan, lookView)).toBe(mirrorVideo);
    });

    test("returns null when the view has no video overlay", () => {
        const lookView = {};
        const otherView = {};
        const ViewMan = makeViewMan({
            lookView,
            otherView,
            elsewhere: {overlayView: otherView, transparency: 0.15},
        });

        expect(findFadeOverlayView(ViewMan, lookView)).toBe(null);
    });
});

describe("compareGraySamplesForDuplicate", () => {
    test("detects identical grayscale samples", () => {
        const a = new Uint8Array([10, 20, 30, 40]);
        const b = new Uint8Array([10, 20, 30, 40]);

        expect(compareGraySamplesForDuplicate(a, b).isDuplicate).toBe(true);
    });

    test("rejects visibly different grayscale samples", () => {
        const a = new Uint8Array([10, 20, 30, 40]);
        const b = new Uint8Array([80, 90, 100, 110]);

        expect(compareGraySamplesForDuplicate(a, b).isDuplicate).toBe(false);
    });
});

describe("createWideningExportPlan", () => {
    const frames = {fps: 29.97, frame: 740, in1: 618, in2: 522, out1: 685, out2: 928};
    const plan = createWideningExportPlan(frames);
    const pingPong = createWideningExportPlan({...frames, pingPong: true});

    test("the end that moves more goes one frame for each output frame", () => {
        expect(plan.steps).toBe(243);
        expect(plan.totalFrames).toBe(244);
        expect(plan.pingPong).toBe(false);
        expect(plan.fps).toBe(29.97);
        expect(plan.rangeAt(0)).toEqual({a: 618, b: 685});
        expect(plan.rangeAt(1)).toEqual({a: 618, b: 686});
        expect(plan.rangeAt(243)).toEqual({a: 522, b: 928});
    });

    test("with ping-pong the region goes back to the start", () => {
        expect(pingPong.totalFrames).toBe(487);
        expect(pingPong.pingPong).toBe(true);
        for (let index = 0; index <= 243; index++) expect(pingPong.rangeAt(index)).toEqual(plan.rangeAt(index));
        expect(pingPong.rangeAt(244)).toEqual(plan.rangeAt(242));
        expect(pingPong.rangeAt(486)).toEqual({a: 618, b: 685});
    });

    test("In and Out move in a straight line, so In stays before Out", () => {
        for (let index = 0; index < pingPong.totalFrames; index++) {
            const {a, b} = pingPong.rangeAt(index);
            expect(a).toBeLessThan(b);
            expect(a).toBeGreaterThanOrEqual(522);
            expect(b).toBeLessThanOrEqual(928);
        }
        // Half way, each end has gone half of its distance.
        expect(plan.rangeAt(122)).toEqual({a: 570, b: 807});
    });

    test("every output frame shows the held frame", () => {
        expect(plan.frameAt(0)).toBe(740);
        expect(plan.frameAt(200)).toBe(740);
        expect(plan.nameSuffix).toBe("widening");
    });

    test("the same region at both ends gives one frame", () => {
        const still = createWideningExportPlan({frame: 3, in1: 10, in2: 10, out1: 50, out2: 50, pingPong: true});
        expect(still.totalFrames).toBe(1);
        expect(still.rangeAt(0)).toEqual({a: 10, b: 50});
    });
});
