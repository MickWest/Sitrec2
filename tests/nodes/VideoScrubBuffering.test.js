/** @jest-environment jsdom */
import {CNodeVideoView} from "../../src/nodes/CNodeVideoView";
import {par} from "../../src/par";
import {Globals, NodeMan, setNodeMan, setSit, Sit} from "../../src/Globals";

const old = {manager: NodeMan, sit: Sit, frame: par.frame, shareVideoView: par.shareVideoView};

afterEach(() => {
    setNodeMan(old.manager);
    setSit(old.sit);
    par.frame = old.frame;
    par.shareVideoView = old.shareVideoView;
});

function setup(mode1, mode2) {
    const make = (number, renderMode) => ({
        id: number === 1 ? "lookView" : "lookView2", renderMode, visible: true, isLookView: true,
        cameraNode: {cameraIndex: number, videoIndex: number}, _thermalAdapter: {wantsScrub: () => true},
    });
    const views = [make(1, mode1), make(2, mode2)];
    views[0].lookSystem = {views};
    const nodes = {lookView: views[0], lookView2: views[1], FrameSlider: {scrubbing: true}};
    setNodeMan({get: id => nodes[id]});
    setSit({fps: 30});
    const view = Object.create(CNodeVideoView.prototype);
    Object.assign(view, {
        id: "video2", visible: true, ownsTimeline: false, startOffsetSeconds: 1,
        videoData: {videoSpeed: 1, getScrubImage: jest.fn(), frames: 100, originalFps: 15,
            bufferedFrames: 10, isStreamFrameReady: jest.fn(() => false)},
    });
    return {view, nodes};
}

test("regular video previews only during interactive drags, without starting full group decoding", () => {
    const {view, nodes} = setup("visible", "visible");
    const {inMainViewRender, viewportVideoDraw} = Globals;
    const locked = par.playbackLocked;
    try {
        par.frame = 48;
        Globals.inMainViewRender = true;
        expect(view.usesTimelineVideoPreview()).toBe(true);
        expect(view.getStreamBufferingTarget()).toBeNull();
        expect(view.videoData.isStreamFrameReady).not.toHaveBeenCalled();
        Globals.viewportVideoDraw = {view};
        expect(view.usesTimelineVideoPreview()).toBe(false);
        Globals.viewportVideoDraw = null;
        par.playbackLocked = true;
        expect(view.usesTimelineVideoPreview()).toBe(false);
        par.playbackLocked = false;
        nodes.FrameSlider.scrubbing = false;
        expect(view.getStreamBufferingTarget()).toBe(9);
        expect(view.videoData.isStreamFrameReady).toHaveBeenCalledWith(9);
    } finally {
        Object.assign(Globals, {inMainViewRender, viewportVideoDraw});
        par.playbackLocked = locked;
    }
});

test("the first IR drag uses video preview even while the thermal module is loading", () => {
    const {view, nodes} = setup("visible", "physicalThermal");
    const {inMainViewRender, viewportVideoDraw} = Globals;
    try {
        delete nodes.lookView2._thermalAdapter;
        Globals.inMainViewRender = true;
        Globals.viewportVideoDraw = null;
        expect(view.usesTimelineVideoPreview()).toBe(true);
        Globals.viewportVideoDraw = {view};
        expect(view.usesTimelineVideoPreview()).toBe(false);
        Globals.inMainViewRender = false;
        Globals.viewportVideoDraw = null;
        expect(view.usesTimelineVideoPreview()).toBe(false);
    } finally {
        Object.assign(Globals, {inMainViewRender, viewportVideoDraw});
    }
});

test("Video 2 uses the preview of the Look pane that references its clip", () => {
    const {view, nodes} = setup("physicalThermal", "visible");
    expect(view.usesTimelineVideoPreview()).toBe(false);
    nodes.lookView2.cameraNode.videoIndex = 1;
    nodes.lookView.cameraNode.videoIndex = 2;
    expect(view.usesTimelineVideoPreview()).toBe(true);
    nodes.FrameSlider.scrubbing = false;
    expect(view.usesTimelineVideoPreview()).toBe(false);
});

test("a delayed second video at a different frame rate waits only within its clip", () => {
    const {view} = setup("visible", "physicalThermal");
    expect(view.usesTimelineVideoPreview()).toBe(true);
    for (const [frame, expected] of [[0, null], [30, null], [48, null], [50, 10], [60, 15], [229, 99], [230, null], [280, null]]) {
        par.frame = frame;
        expect(view.getStreamBufferingTarget()).toBe(expected);
    }
    expect(view.videoData.isStreamFrameReady).not.toHaveBeenCalled();
});

test("hidden panes and synchronous draws retain exact buffering for their video", () => {
    const {view, nodes} = setup("visible", "physicalThermal");
    par.frame = 40;
    nodes.lookView2._effectivelyVisible = false;
    expect(view.getStreamBufferingTarget()).toBe(5);
    nodes.lookView2._effectivelyVisible = true;
    nodes.lookView2._thermalAdapter.wantsScrub = () => false;
    expect(view.getStreamBufferingTarget()).toBe(5);
    expect(view.videoData.isStreamFrameReady).toHaveBeenCalledTimes(2);
});

test("checking a downloaded or partially buffered scrub preview does not enqueue a full GOP", () => {
    const view=Object.create(CNodeVideoView.prototype);
    const exact=jest.fn(()=>false);
    view.visible=true;
    view.usesTimelineVideoPreview=()=>true;
    view.videoData={isStreamFrameReady:exact,videoSpeed:1,bufferedFrames:60,downloadFinished:false};
    setSit({fps: 30});
    par.frame = 40;
    expect(view.getStreamBufferingTarget()).toBeNull();
    par.frame = 80;
    expect(view.getStreamBufferingTarget()).toBe(80);
    view.videoData.downloadFinished = true;
    expect(view.getStreamBufferingTarget()).toBeNull();
    expect(exact).not.toHaveBeenCalled();
    view.usesTimelineVideoPreview = () => false;
    expect(view.getStreamBufferingTarget()).toBe(80);
    expect(exact).toHaveBeenCalledWith(80);
});

test("a single pane switches clips on the project clock and uses the second decoder for seeks", () => {
    const {view: second, nodes} = setup("visible", "visible");
    nodes.video2 = second;
    const first = nodes.video = Object.assign(Object.create(CNodeVideoView.prototype), {
        id: "video", visible: true, ownsTimeline: true, startOffsetSeconds: 0,
        videoData: {frames: 20, originalFps: 30},
    });
    second.visible = false;
    par.shareVideoView = true;
    expect(first.displayClip(19)).toBe(first);
    expect(first.displayClip(20).outsideClip(20)).toBe(true);
    expect(first.displayClip(29).outsideClip(29)).toBe(true);
    expect(first.displayClip(30)).toBe(second);
    expect(first.displayClip(32).streamFrame(32)).toBe(1);
    expect(first.displayClip(229).streamFrame(229)).toBe(99);
    expect(first.displayClip(230).outsideClip(230)).toBe(true);
    expect(second.blockForStream(29, 32)).toBe(true);
    expect(second.videoData.isStreamFrameReady).toHaveBeenCalledWith(1);
    expect(first.displayClip(0)).toBe(first);
    first.videoData.frames = 40;
    expect(first.displayClip(35)).toBe(first);
    second.visible = true;
    expect(first.displayClip(41)).toBe(first);
    second.visible = false;
    par.shareVideoView = false;
    expect(first.displayClip(41)).toBe(first);
    expect(second.blockForStream(41, 42)).toBe(false);
});
