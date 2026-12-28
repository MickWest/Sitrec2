import {clipTiming, videoViews} from "./VideoTiming";

// Offsets are in seconds on the source clock. One scene frame spans
// simSpeed/fps seconds of UTC, but only 1/fps seconds of paired video.
export function misbTimeOffsetFrames(track, scene, pairedPTS = false) {
    const seconds = (track.timeOffset ?? 0) + (track.getTrackStartTimeOffsetSeconds?.() ?? 0);
    return seconds * scene.fps / (pairedPTS ? 1 : (scene.simSpeed ?? 1));
}

// Source identity survives saving the transport stream as separate assets.
// PIDs and the displayed "S1 LS13 Platform" names can repeat across files.
export function transportName(file) {
    return file?.split(/[\\/]/).pop().replace(/_(?:h264|klv)_\d+\.(?:h264|klv)$/i, "");
}

export function videoForMISB(nodes, rows) {
    const source = transportName(rows?.sourceFile);
    const first = nodes.get("video", false);
    if (!rows?.pesPTSus || !source) return first;
    const views = videoViews(nodes);
    const name = view => transportName(view?.getCurrentVideoEntry?.()?.fileName ?? view?.fileName);
    const match = views.find(view => name(view) === source);
    // A bare KLV sidecar may have been paired with a separately named clip.
    if (match || views.slice(1).some(view => view?.videoData)) return match;
    if (first?.videos?.length > 1 || /\.(ts|mts|m2ts)$/i.test(source) && name(first) && name(first) !== source) return;
    return first;
}

// MP4 timestamps can also trigger frame patching. Only warn when a separate
// metadata stream is actually advancing against this clip's presentation clock.
// Resolve at draw time because tracks can load after the video or be removed.
export function isPairedFrameHold(nodes, data, frame) {
    if (data.vfr || !data.isHeldFrame?.(frame)) return false;
    for (const {data: node} of Object.values(nodes.list)) {
        const info = node.pairingInfo;
        if (info?.mode === "pts" && info.misbNode?.misb?.pesPTSus &&
            videoForMISB(nodes, info.misbNode.misb)?.videoData === data) return true;
    }
    return false;
}

// Interpolate fractional offsets on the source clock, extrapolating only for
// measuring coverage. Never compare an epoch timestamp to stream-relative PTS.
export function misbFrameClock(view, sit) {
    const {start, rate, fps} = clipTiming(view, sit);
    const pts = view.videoData.framePTSus;
    return frame => {
        const local = (frame - start) * rate / fps;
        if (!pts?.length) return local * 1000 / rate;
        const i = Math.max(0, Math.min(pts.length - 1, Math.floor(local)));
        const interval = i + 1 < pts.length ? pts[i + 1] - pts[i] : 1e6 / rate;
        return (pts[i] - pts[0] + (local - i) * interval) / 1000;
    };
}
