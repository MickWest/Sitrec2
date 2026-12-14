import {clipDuration, clipRange, MAX_CLIP_FRAMES, sourceStartFrame, videoColor, videoNumber} from "../VideoTiming";

export function mediaRow(view, sit) {
    const range = clipRange(view, sit);
    if (!range) return;
    const index = videoNumber(view.id);
    const image = !!view.videoData.isStill;
    const name = view.getCurrentVideoEntry?.()?.fileName || view.fileName || view.videoData.filename || view.id;
    return {
        view, image, ...range, locked: !!view.timelineClip?.locked,
        name: name.split(/[\\/]/).pop().replace(/(\.(?:ts|mts|m2ts))_h264_\d+\.h264$/i, "$1"),
        tag: (image ? "I" : "V") + index,
        color: image ? "#89dfad" : videoColor(index),
    };
}

// Produce a proposed placement without applying it. During a drag only the
// ghost moves. The decoder, project length and undo stack change on release.
export function placeMedia(view, sit, action, at) {
    const row = mediaRow(view, sit);
    if (!row || (row.locked && action !== "lock")) return;
    let offset = view.startOffsetSeconds || 0;
    const clip = {...view.timelineClip};
    if (action === "lock") {
        if (clip.locked) delete clip.locked;
        else clip.locked = true;
    } else {
        const origin = sourceStartFrame(view, sit);
        const duration = clipDuration(view, sit);
        const offsetAt = frame => (frame - (row.start - origin) - (view.lockToInFrame ? sit.aFrame ?? 0 : 0)) / sit.fps;
        if (!Number.isFinite(at)) return;
        at = Math.round(at);
        if (action === "move") {
            if (at === row.start) return;
            offset = offsetAt(at);
            if (row.image) clip.duration = duration;
        } else if (action === "left") {
            const left = Math.min(at, row.end - 1);
            if (row.image) {
                offset = offsetAt(left);
                clip.duration = row.end - left;
            } else clip.head = Math.max(0, left - origin);
        } else if (action === "right") {
            const right = Math.max(row.start + 1, at);
            if (row.image) clip.duration = right - row.start;
            else clip.tail = Math.max(0, origin + duration - right);
        } else if (action === "reset") {
            if (!clip.head && !clip.tail && !(row.image && (offset || clip.duration))) return;
            if (row.image) {
                offset = 0;
                delete clip.duration;
            }
            delete clip.head;
            delete clip.tail;
        } else return;
        // Keep keys beyond the new end reachable. Use the original floor on
        // subsequent moves so moving a clip back can undo an extension.
        clip.floor ??= sit.frames;
        if (!clip.head) delete clip.head;
        if (!clip.tail) delete clip.tail;
    }
    const patch = {startOffsetSeconds: offset, timelineClip: Object.keys(clip).length ? clip : undefined};
    const proposed = Object.assign(Object.create(view), patch);
    const range = clipRange(proposed, sit);
    if (!range || range.end <= 0 || range.end > MAX_CLIP_FRAMES || range.end - range.start > MAX_CLIP_FRAMES ||
        (!sit.framesFromVideo && range.start >= sit.frames)) return;
    if ((action === "left" || action === "right") && range.start === row.start && range.end === row.end) return;
    return {patch, ...range};
}

export function snapMedia(at, edges, destinations, x, tolerance = 7) {
    let distance = tolerance, result = at;
    for (const delta of edges) {
        for (const dest of destinations) {
            const d = Math.abs(x(at + delta) - x(dest));
            if (d < distance) {
                result = dest - delta;
                distance = d;
            }
        }
    }
    return result;
}
