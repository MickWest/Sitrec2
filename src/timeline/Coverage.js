import {clipRange, clipTiming} from "../VideoTiming";

// Half-open runs in scene frames. Both the overview and the detail view
// project their endpoints through their own (possibly folded) time axes.
const colors = ["", "#00ff00", "#ff00ff", "#ffb347", "#ff4040", "#8f9bb8"];
const groupColors = {cached: "#0088ff", partial: "#ffcc00", requested: "#ff4040"};
export const pointStates = ["No point", "Measured", "Manual", "Estimated", "Interpolated", "Hidden"];

export function statusRuns(values) {
    const runs = [];
    for (let i = 0; i < values.length;) {
        const start = i, value = values[i++];
        while (i < values.length && values[i] === value) i++;
        if (colors[value]) runs.push({start, end: i, value});
    }
    return runs;
}

export function videoCoverage(view, sit) {
    const video = view.videoData;
    const range = clipRange(view, sit);
    if (!video?.imageCache || !range) return;
    const timing = clipTiming(view, sit);
    const scale = (video.videoSpeed || 1) * timing.fps / timing.rate;
    // Invert clipFrameAt's floor. A source frame may occupy several scene
    // frames or none at all. Trims clip the run without changing its origin.
    const at = i => Math.max(0, range.start, Math.min(sit.frames, range.end,
        timing.start + Math.ceil(i * scale - 1e-8)));
    const runs = [], groups = [];
    const cached = i => video.imageCache[i]?.width > 0;
    for (let i = 0; i < video.imageCache.length;) {
        if (!cached(i)) { i++; continue; }
        const start = at(i++);
        while (i < video.imageCache.length && cached(i)) i++;
        const end = at(i);
        if (end > start) runs.push({start, end, value: 1});
    }
    for (const group of video.groups ?? []) {
        const [first, limit] = video.getGroupDisplayRange?.(group) ?? [group.frame, group.frame + group.length];
        const start = at(first), end = at(limit);
        if (start >= end) continue;
        let status;
        if (group.pending > 0) status = "requested";
        else {
            let count = 0;
            for (let i = first; i < limit; i++) if (cached(i)) count++;
            if (count || group.loaded) status = count === limit - first ? "cached" : "partial";
        }
        if (status) groups.push({start, end, status});
    }
    return {runs, groups};
}

export function drawCoverage(ctx, x, {runs, groups}, y, thickness = 2) {
    function bar(start, end, color, center, size, min = 1) {
        const left = x(start);
        ctx.fillStyle = color;
        ctx.fillRect(left, center - size / 2, Math.max(min, x(end) - left), size);
    }
    // Preserve even one interpolated frame between two measurements.
    for (const {start, end, value} of runs) {
        if (value !== 4) bar(start, end, colors[value], y, thickness);
    }
    for (const {start, end, value} of runs) {
        if (value === 4) bar(start, end, colors[value], y, thickness + 2, 2);
    }
    for (const {start, end, status} of groups ?? []) {
        bar(start, end, groupColors[status], y + thickness + 2, 3);
    }
}
