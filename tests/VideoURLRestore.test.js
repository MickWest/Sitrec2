import fs from "fs";
import path from "path";
import {parse} from "@babel/parser";

// Exercise the real restore methods without loading the video decoder's
// import.meta worker graph into Jest's CommonJS runtime.
function viewMethods(name, keys) {
    const source = fs.readFileSync(path.join(__dirname, "../src/nodes/" + name + ".js"), "utf8");
    const declaration = parse(source, {sourceType: "module"}).program.body
        .map(node => node.declaration).find(node => node?.id?.name === name);
    return declaration.body.body.filter(node => keys.includes(node.key?.name))
        .map(node => source.slice(node.start, node.end)).join("\n");
}

const methods = viewMethods("CNodeVideoView", ["isValidVideoURL", "loadVideoFromEntry"]);

function fixture() {
    const FileManager = {list: {}, directoryHandle: null, isLikelyImportedLocalAssetPath: () => false};
    const resolveURLForFetch = jest.fn(async value => value);
    const View = new Function("resolveURLForFetch", "Sit", "Globals", "require", `return class {${methods}}`)
        (resolveURLForFetch, {}, {}, () => ({FileManager}));
    const view = Object.assign(new View(), {videos: [], newVideo: jest.fn(), skipCurrentVideoRestore: jest.fn()});
    return {view, FileManager, resolveURLForFetch};
}

test.each(["/sitrec-videos/public/clip.mp4", "https://www.metabunk.org/sitrec-videos/public/clip.mp4"])
    ("saved video restores from %s without a local folder", async url => {
        const {view} = fixture();
        await view.loadVideoFromEntry({fileName: url, staticURL: url}, 2);
        expect(view.newVideo).toHaveBeenCalledWith(url, false, url, 2);
        expect(view.skipCurrentVideoRestore).not.toHaveBeenCalled();
    });

test("resolved preview path preserves the saved canonical video reference", async () => {
    const {view, resolveURLForFetch} = fixture();
    const ref = "sitrec://1234/video.mp4";
    resolveURLForFetch.mockResolvedValue("/__preview-assets/1234/video.mp4?signature=test");
    await view.loadVideoFromEntry({fileName: "video.mp4", staticURL: ref}, 0);
    expect(view.newVideo).toHaveBeenCalledWith("/__preview-assets/1234/video.mp4?signature=test", false, ref, 0);
    expect(view.skipCurrentVideoRestore).not.toHaveBeenCalled();
});

test("relative imported file paths still require the local working folder", () => {
    const {view, FileManager} = fixture();
    expect(view.isValidVideoURL("local/media/clip.mp4")).toBe(false);
    expect(view.isValidVideoURL("//unselected.example/clip.mp4")).toBe(false);
    expect(view.isValidVideoURL("file:///tmp/clip.mp4")).toBe(false);
    FileManager.directoryHandle = {};
    expect(view.isValidVideoURL("local/media/clip.mp4")).toBe(true);
});

// Legacy transport streams can provide the video bytes later, after the
// direct URL failed. Exercise the actual upload and restore handoff.
function deferredClip(format = "Raw H.264 (Annex-B)") {
    const codec = viewMethods("CNodeVideoWebCodecView", ["uploadFile", "_doUploadFile", "_loadTsFileAsVideo", "_finishUploadSetup"]);
    const restore = viewMethods("CNodeVideoView", ["continueVideoRestore", "_finalizeVideoRestore"]);
    const context = {
        Globals: {deserializing:true, pendingActions:0}, Sit:{}, EventManager:{dispatchEvent:jest.fn()},
        NodeMan: {get: () => undefined},
        VideoLoadingManager:{registerLoading:jest.fn()}, shouldAnalyzeTemplateMedia:()=>false,
        isAudioOnlyFormat:()=>false, detectVideoContainer:()=>({format}),
        TSParser: {extractTSStreamsAsync: async buffer => [{codec_type:"video", type:"h264", data:buffer}]},
        CVideoAudioOnly:class {}, CVideoH264Data:class {constructor(options) {Object.assign(this, options);}},
    };
    const View = new Function(...Object.keys(context), `return class {${codec}\n${restore}}`)(...Object.values(context));
    const slot = {fileName:"clip.h264",videoData:null};
    const view = Object.assign(new View(), {
        id:"video", videoData:{error:true,_restoreIndex:0}, videos:[slot],
        pendingVideoRestore:{videos:[{fileName:slot.fileName}],loadingIndex:0,targetIndex:0},
        addLoadingMessage:jest.fn(), updateCurrentVideoEntry:jest.fn(), addVideoEntry:jest.fn(),
        loadedCallback:jest.fn(), errorCallback:jest.fn(), logVideoArrayState:jest.fn(),
        selectVideo:jest.fn(), ensureVideoSelectorUpdated:jest.fn(),
    });
    const file = {name:slot.fileName,slice:()=>({arrayBuffer:async()=>new ArrayBuffer(16)})};
    return {view,file,globals:context.Globals};
}

test("opening a transport stream directly in an empty video pane waits for extraction", async () => {
    const {view, file, globals} = deferredClip("MPEG-TS");
    globals.deserializing = false;
    delete view.pendingVideoRestore;
    view.id = "video3";
    view.videos = [];
    view.videoData = null;
    file.name = "recording.ts";
    const buffer = new ArrayBuffer(100);
    file.arrayBuffer = async () => buffer;
    await view.uploadFile(file);
    expect(view.videoData.buffer).toBe(buffer);
    expect(view.videoData._newTransport).toBe(true);
    expect(view.addVideoEntry).toHaveBeenCalledWith(file.name, undefined, false);
});

test.each([
    ["new transport stream", true, false, true],
    ["standalone H.264", false, false, false],
    ["saved transport stream", true, true, false],
])("%s applies the overlay default only on import", async (_, fromTransport, restoring, expected) => {
    const {view,file,globals} = deferredClip();
    globals.deserializing = restoring;
    delete view.pendingVideoRestore;
    view.videoData = null;
    await view.uploadFile(file, true, {fromTransport});
    expect(!!view.videoData._newTransport).toBe(expected);
});

test("the fallback clip completes the saved restore slot without adding the video twice", async () => {
    const {view,file} = deferredClip();
    await view.uploadFile(file, true);
    expect(view.videoData._restoreIndex).toBe(0);
    expect(view.addVideoEntry).not.toHaveBeenCalled();
    view.continueVideoRestore(view.videoData);
    expect(view.pendingVideoRestore).toBeUndefined();
    expect(view.videos).toHaveLength(1);
    expect(view.videos[0].videoData).toBe(view.videoData);
    expect(view.selectVideo).toHaveBeenCalledWith(0);
});

test.each(["different file", "completed restore", "different slot", "ordinary import"])(
    "%s does not reuse an old restore slot", async scenario => {
        const {view,file} = deferredClip();
        if (scenario === "different file") file.name = "another.h264";
        if (scenario === "completed restore") delete view.pendingVideoRestore;
        if (scenario === "different slot") view.pendingVideoRestore.loadingIndex = 1;
        if (scenario === "ordinary import") view.videoData = null;
        await view.uploadFile(file, scenario !== "ordinary import");
        expect(view.videoData._restoreIndex).toBeUndefined();
        expect(view.addVideoEntry).toHaveBeenCalledWith(file.name, undefined, false);
    });
