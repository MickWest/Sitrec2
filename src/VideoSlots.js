import {videoViews} from "./VideoTiming";
import {toCanonicalSitrecRef} from "./SitrecObjectResolver";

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

// The image's file record is authoritative. Older saves can carry the
// previously selected photo's staticURL on a different slot.
export function savedImageSource(entry, sit) {
    return (entry.imageFileID && sit.loadedFiles?.[entry.imageFileID])
        || sit.loadedFiles?.[entry.fileName] || entry.staticURL || entry.fileName;
}

// A saved photo can appear twice in loadedFiles, under its original name
// and under its hosted URL. Both keys belong to the same restore slot.
function matchesVideoFile(entry, sit, filename) {
    if (entry.fileName === filename || entry.imageFileID === filename) return true;
    if (!entry.isImage) return false;
    const source = savedImageSource(entry, sit);
    return !!source && toCanonicalSitrecRef(source) === toCanonicalSitrecRef(sit.loadedFiles?.[filename] || filename);
}

// The indexed loader owns the completion and the pending action, even if
// the loose image is decoded before its slot has started loading.
export function ownsRestoredImage(view, sit, filename, deserializing) {
    return view.pendingVideoRestore?.videos.some(entry => matchesVideoFile(entry, sit, filename))
        || (deserializing && view.videos?.some(entry => entry.videoData && matchesVideoFile(entry, sit, filename)));
}

// Route loose images and demuxed streams to their saved video view.
export function videoSlotForFile(sit, filename) {
    const index = savedVideoSlots(sit).findIndex(slot => slot?.videos?.some(
        v => matchesVideoFile(v, sit, filename)));
    return index > 0 ? "video" + (index + 1) : "video";
}
