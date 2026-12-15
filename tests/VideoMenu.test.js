/** @jest-environment jsdom */
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import "../src/MenuMirror";
import {guiMenus, setGlobalDateTimeNode, setNodeMan, setSit, Sit} from "../src/Globals";
import {par} from "../src/par";
import {VideoExportManager} from "../src/VideoExporter";
import {CNodeVideoView} from "../src/nodes/CNodeVideoView";

let menu, views;
function pane(index) {
    const id = index === 1 ? "video" : "video" + index;
    const fileName = "clip" + index + ".ts_h264_256.h264";
    const view = Object.assign(Object.create(CNodeVideoView.prototype), {
        id, ownsTimeline: index === 1, currentVideoIndex: 0, videos: [{fileName}],
        videoData: {frames: 90, setUserRotation: jest.fn()}, lockToInFrame: false, startOffsetSeconds: 0,
        exifInfoPanel: {visible: false, setMetadata() {}}, invalidateELAResult() {},
    });
    views[id] = view;
    if (index === 1) view.dispatchVideoAvailabilityChanged();
    view.ensureVideoSelectorUpdated();
    view.dispatchVideoAvailabilityChanged();
    return view;
}

beforeEach(() => {
    window.matchMedia = () => ({matches: false});
    views = {};
    setNodeMan({get: id => views[id]});
    setSit({fps: 30, framesFromVideo: true, videoFrames: 90, frames: 90, aFrame: 10, bFrame: 89});
    setGlobalDateTimeNode({changedFrames: jest.fn()});
    guiMenus.video = menu = new GUI({autoPlace: false, title: "Video"});
});
afterEach(() => {
    menu.destroy();
    delete guiMenus.video;
});

function checkOrder(folder, expected) {
    expect(folder.children.map(c => c._name ?? c._title)).toEqual(expected);
    expect([...folder.$children.children]).toEqual(folder.children.map(c => c.domElement));
}

const common = ["Show EXIF/Metadata", "Video Rotation", "Start (s)", "Go to start", "Lock to In Frame", "Remove Video"];

test("render and numbered folders precede shared tools even when media and encoder finish out of order", async () => {
    menu.addFolder("Scripting");
    const third = pane(3), first = pane(1);
    const manager = new VideoExportManager();
    manager.encodingSupport = async () => ({});
    await manager.setupMenu(menu);
    const second = pane(2);
    checkOrder(menu, ["Render Video", "Video 1", "Video 2", "Video 3", "Scripting"]);
    for (const [i, view] of [first, second, third].entries()) {
        const folder = view.videoMenuFolder;
        expect(folder._closed).toBe(true);
        expect(folder.getTitleNote()).toBe("clip" + (i + 1) + ".ts");
        view.setupRotationDropdown();
        checkOrder(folder, common);
    }
    second.rotationController.setValue(90);
    expect(second.videoData.setUserRotation).toHaveBeenCalledWith(90);
    expect(first.videoData.setUserRotation).not.toHaveBeenCalled();
    third.startOffsetSeconds = 2;
    third.jumpController.$button.click();
    expect(par.frame).toBe(60);
});

test("optional controls stay with their pane and removing the last file removes only its folder", () => {
    const first = pane(1), second = pane(2);
    second.videos.push({fileName: "other.jpg"});
    second.currentVideoIndex = 1;
    second.videoData.importMetadata = {placement: {hasLocation: true}};
    second.ensureVideoSelectorUpdated();
    expect(second.videoMenuFolder.getTitleNote()).toBe("other.jpg");
    expect(second.videoSelectorController.parent).toBe(second.videoMenuFolder);
    expect(second.exifPositionController.parent).toBe(second.videoMenuFolder);
    checkOrder(first.videoMenuFolder, common);
    second.disposeAllVideos();
    checkOrder(menu, ["Video 1"]);
    expect(second.videoMenuFolder).toBeNull();
    second.videoData = {frames: 30};
    second.ensureVideoSelectorUpdated();
    second.dispatchVideoAvailabilityChanged();
    checkOrder(second.videoMenuFolder, common);
    checkOrder(menu, ["Video 1", "Video 2"]);
});

test("locking Video 1 to In extends its end even with a zero offset", () => {
    const first = pane(1);
    first.lockToInFrameController.setValue(true);
    expect(first.outsideClip(9)).toBe(true);
    expect(first.streamFrame(10)).toBe(0);
    expect(Sit.frames).toBe(100);
    expect(Sit.bFrame).toBe(99);
    first.lockToInFrameController.setValue(false);
    expect(Sit.frames).toBe(90);
    expect(Sit.bFrame).toBe(89);
});
