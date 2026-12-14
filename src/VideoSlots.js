import {videoViews} from "./VideoTiming";

// Retain the original file keys for V1 and V2. Later slots are a list so
// removed videos can leave an empty slot without renumbering saved cameras.
export function savedVideoSlots(sit) {
    return [
        {videos: sit.videos, currentVideoIndex: sit.currentVideoIndex, videoFile: sit.videoFile},
        {videos: sit.videos2, currentVideoIndex: sit.currentVideoIndex2, videoFile: sit.videoFile2},
        ...Array.isArray(sit.extraVideos) ? sit.extraVideos : [],
    ];
}

export function saveVideoSlots(out, nodes, local) {
    delete out.extraVideos;
    videoViews(nodes).forEach((view, i) => {
        if (!view) return;
        const suffix = i ? String(i + 1) : "";
        const data = i < 2 ? out : {};
        const key = field => field + (i < 2 ? suffix : "");
        if (i >= 2) (out.extraVideos ??= []).push(data);
        if (view.videos?.length) {
            view.updateCurrentVideoEntry();
            data[key("videos")] = view.videos.map(entry => {
                const exported = {fileName: entry.fileName, isImage: !!entry.isImage};
                const url = (local && entry.localStaticURL) || entry.staticURL || (local && entry.fileName);
                if (url) exported.staticURL = url;
                if (entry.imageFileID) exported.imageFileID = entry.imageFileID;
                return exported;
            });
            data[key("currentVideoIndex")] = view.currentVideoIndex;
        } else {
            const url = (local && view.localStaticURL) || view.staticURL || (local && view.fileName);
            if (url) data[key("videoFile")] = url;
        }
    });
}

export function restoreVideoSlot(view, slot) {
    if (!view || view.videoData || view.pendingVideoRestore) return;
    if (slot?.videos?.length) {
        view.pendingVideoRestore = {videos: slot.videos, targetIndex: slot.currentVideoIndex ?? 0};
        view.loadVideoFromEntry(slot.videos[0]);
    } else if (slot?.videoFile) {
        view.newVideo(slot.videoFile, false);
    } else return;
    view.setVisible(true);
}

export function restoreAdditionalVideos(primary, sit) {
    if (!primary?.ensureVideoView) return;
    const slots = savedVideoSlots(sit);
    for (let i = 1; i < slots.length; i++) {
        restoreVideoSlot(primary.ensureVideoView(i + 1), slots[i]);
    }
}

// The loose-file loader can finish before the selector's own decoder has
// counted its first frame. They share a source only when the saved URL
// matches. Legacy archives with a missing substream still need the fallback.
export function restoringVideoAsset(view, sit, filename) {
    const source = sit.loadedFiles?.[filename];
    const pending = view.pendingVideoRestore;
    if (!source || !pending) return false;
    const slot = pending.videos.findIndex(entry => entry.fileName === filename &&
        (!entry.staticURL || entry.staticURL === source));
    return slot >= 0 && !(slot === pending.loadingIndex && view.videoData?.error);
}

// A saved .ts also lists the demuxed streams as loose files. Route a
// fallback upload to its owner rather than adding a duplicate in V1.
export function videoSlotForFile(sit, filename) {
    const index = savedVideoSlots(sit).findIndex(slot => slot?.videos?.some(
        v => v.fileName === filename || v.imageFileID === filename));
    return index > 0 ? "video" + (index + 1) : "video";
}
