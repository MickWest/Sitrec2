/** @jest-environment jsdom */
jest.mock("../../src/CVideoMp4Data", () => ({CVideoMp4Data: jest.fn()}));
jest.mock("../../src/CVideoLoadingManager", () => ({VideoLoadingManager: {registerLoading: jest.fn()}}));

import {CVideoMp4Data} from "../../src/CVideoMp4Data";
import * as EXIF from "../../src/EXIFUtils";
import {FileManager, Globals, NodeMan, setFileManager, setNodeMan, setSit, Sit} from "../../src/Globals";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {CNodeVideoView} from "../../src/nodes/CNodeVideoView";
import {par} from "../../src/par";
import * as resolver from "../../src/SitrecObjectResolver";
import {ownsRestoredImage, restoreVideoSlot, saveVideoSlots} from "../../src/VideoSlots";

// Let the real CVideoImageData completion microtasks run up to the next I/O boundary.
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function emptyView() {
    const view = Object.assign(Object.create(CNodeVideoView.prototype), {
        id: "video", ownsTimeline: true, videos: [], currentVideoIndex: -1, inputs: {zoom: {}},
    });
    for (const name of ["invalidateELAResult", "removeText", "dispatchVideoAvailabilityChanged",
        "setupRotationDropdown", "setupClipTimingControls", "refreshEXIFUI", "updateVFRFixControl",
        "settleVFR", "setVisible", "defaultPosition", "updateVideoSelector", "ensureVideoSelectorUpdated",
        "updateRotationDropdown", "addLoadingMessage", "addDownloadButton", "disposeVideoData"]) view[name] = jest.fn();
    setNodeMan(new CNodeManager());
    NodeMan.add(view.id, view);
    Globals.deserializing = true;
    Globals.pendingActions = 0;
    return view;
}

function restore(target, cached, local = false) {
    const view = emptyView();
    const refs = ["sitrec://1234/full-1.jpg", local ? "local/media/crescent.jpg" : "sitrec://1234/crescent-2.jpg"];
    const videos = [
        {fileName: "full.jpg", imageFileID: "full.jpg", isImage: true},
        // The second photo has a stale URL from the first. Only its file ID maps to the right photo.
        {fileName: "crescent.jpg", imageFileID: "original.jpg", isImage: true, staticURL: refs[0]},
    ];
    const alias = "https://sitrec.s3.us-west-2.amazonaws.com/1234/crescent-2.jpg";
    setSit({videos, currentVideoIndex: target, frames: 900, fps: 30,
        loadedFiles: {"full.jpg": refs[0], "original.jpg": refs[1], [alias]: alias}});
    Object.assign(par, {frame: 10, paused: target === 1});

    const files = videos.map((_, i) => ({data: {width: 100 + i, height: 100}, original: new ArrayBuffer(8)}));
    const list = {[videos[cached].imageFileID]: files[cached]};
    // A cached image under a display name cannot override a distinct file ID.
    if (!local) list["crescent.jpg"] = files[0];
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    setFileManager({
        list, isLikelyImportedLocalAssetPath: path => path.startsWith("local/"),
        loadAsset: jest.fn(async (ref, id) => {
            if (!(await pending)) throw new Error("Photo unavailable");
            list[id] = files[refs.indexOf(ref)];
            return {parsed: list[id].data};
        }),
    });
    restoreVideoSlot(view, Sit);
    return {view, files, refs, alias, finish};
}

beforeEach(() => {
    CVideoMp4Data.mockClear();
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(resolver, "resolveURLForFetch").mockImplementation(async ref =>
        "https://example.test/sitrecServer/s3-proxy.php?key=" + encodeURIComponent(ref));
    jest.spyOn(EXIF, "extractJPEGImportMetadata").mockImplementation(async () => ({camera: {model: "Test"}}));
});

afterEach(() => {
    jest.restoreAllMocks();
});

test("a legacy single photo keeps its filename when the download URL ends in .php", async () => {
    const view = emptyView();
    const ref = "sitrec://1234/single.jpg";
    setSit({videoFile: ref, frames: 300, fps: 30});
    const img = {width: 80, height: 60};
    setFileManager({list: {}, loadAsset: jest.fn(async () => ({parsed: img}))});
    restoreVideoSlot(view, Sit);
    await flush();
    expect(resolver.resolveURLForFetch).toHaveBeenCalledWith(ref);
    expect(CVideoMp4Data).not.toHaveBeenCalled();
    expect(view.videoData.img).toBe(img);
    expect(view.videos).toHaveLength(1);
    expect(view.videos[0].fileName).toBe(ref);
    expect(view.staticURL).toBe(ref);
    expect(Globals.pendingActions).toBe(0);
});

test.each([[1, 0], [0, 1], [1, 1], [0, 0]])("saved photo %i stays selected when photo %i is cached", async (target, cached) => {
    const {view, refs, files, alias, finish} = restore(target, cached);
    await flush();
    expect(CVideoMp4Data).not.toHaveBeenCalled();
    const delayed = 1 - cached;
    expect(FileManager.loadAsset).toHaveBeenCalledWith(refs[delayed], Sit.videos[delayed].imageFileID);
    expect(Globals.pendingActions).toBe(1);
    expect(ownsRestoredImage(view, Sit, alias, true)).toBe(true);

    // Exercise completion on either side of the end of deserialization.
    Globals.deserializing = target !== cached;
    finish(true);
    await flush();
    expect(view.pendingVideoRestore).toBeUndefined();
    expect(view.videoLoadPending).toBe(false);
    expect(view.videos).toHaveLength(2);
    view.videos.forEach((slot, index) => {
        const {fileName, imageFileID} = Sit.videos[index];
        expect(slot).toMatchObject({fileName, imageFileID});
        expect(slot.videoData).toMatchObject({_restoreIndex: index, filename: slot.fileName,
            importMetadata: {camera: {model: "Test"}}});
        expect(slot.videoData.img).toBe(files[index].data);
    });
    expect(view.currentVideoIndex).toBe(target);
    expect(view.fileName).toBe(Sit.videos[target].fileName);
    expect(view.videoData).toBe(view.videos[target].videoData);
    expect(view.imageFileID).toBe(Sit.videos[target].imageFileID);
    if (Globals.deserializing) expect(ownsRestoredImage(view, Sit, alias, true)).toBe(true);
    expect(FileManager.loadAsset).toHaveBeenCalledTimes(1);
    expect(par).toMatchObject({frame: 10, paused: target === 1});
    expect(Sit).toMatchObject({frames: 900, fps: 30});
    expect(Globals.pendingActions).toBe(0);

    const saved = {};
    saveVideoSlots(saved, NodeMan, false);
    expect(saved.videos[1].staticURL).toBe(refs[1]);
});

test("the saved slot waits for local photo access when no folder is connected yet", async () => {
    const {view, files, finish} = restore(1, 0, true);
    await flush();
    expect(FileManager.loadAsset).toHaveBeenCalledWith("local/media/crescent.jpg", "original.jpg");
    expect(Globals.pendingActions).toBe(1);
    finish(true);
    await flush();
    expect(view.videoData.img).toBe(files[1].data);
    expect(view.staticURL).toBeUndefined();
    expect(Globals.pendingActions).toBe(0);
});

test.each([0, 1])("a missing photo in slot %i leaves the remaining photo selected", async missing => {
    jest.spyOn(console, "error").mockImplementationOnce(() => {});
    jest.spyOn(console, "warn").mockImplementationOnce(() => {});
    const remaining = 1 - missing;
    const {view, files, finish} = restore(1, remaining);
    finish(false);
    await flush();
    expect(view.pendingVideoRestore).toBeUndefined();
    expect(view.videoLoadPending).toBe(false);
    expect(view.videos).toHaveLength(1);
    expect(view.currentVideoIndex).toBe(0);
    expect(view.videoData.img).toBe(files[remaining].data);
    expect(view.videoData._restoreIndex).toBe(remaining);
    expect(Globals.pendingActions).toBe(0);
});
