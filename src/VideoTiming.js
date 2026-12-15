// The first two slots exist even before the user loads media. Additional
// slots belong to the primary view and share its scene lifetime.
export function videoViews(nodeMan) {
    const first = nodeMan?.get?.("video", false);
    return [first, nodeMan?.get?.("video2", false), ...first?.extraVideoViews ?? []];
}

export function videoNumber(id) {
    return Number(/^video(\d+)$/.exec(id)?.[1] ?? 1);
}

export function videoColor(index) {
    return ["#59d6f7", "#ffbe63", "#94df98", "#c6a4ff", "#ff929c"][(index - 1) % 5];
}

// The primary clip follows the project rate, including an explicit fps override.
// A second camera may record at a different rate.
export function clipRate(view, sit) {
    const data = view.videoData;
    const rate = data?.vfr ? data.fps : data?.originalFps ?? data?.fps ?? data?.detectedFps;
    return view.ownsTimeline === false && Number.isFinite(rate) && rate > 0 ? rate : sit.fps;
}

export const MAX_CLIP_FRAMES = 100000000;

// An older save (or another chapter) can omit placement entirely.
export function readTimelineClip(data) {
    if (!data) return;
    const clip = {};
    for (const key of ["head", "tail", "duration", "floor"]) {
        const n = data[key];
        if (Number.isSafeInteger(n) && n > 0 && n <= MAX_CLIP_FRAMES) clip[key] = n;
    }
    if (data.locked === true) clip.locked = true;
    if (Object.keys(clip).length) return clip;
}

export function sourceStartFrame(view, sit) {
    return (view.lockToInFrame ? sit.aFrame ?? 0 : 0) + Math.round((view.startOffsetSeconds || 0) * sit.fps);
}

// Edges are measured in project frames. Trimming the head hides pictures
// without changing which picture belongs to a particular scene frame.
export function clipDuration(view, sit) {
    const data = view?.videoData;
    if (data?.isStill) return view.timelineClip?.duration ?? sit.frames;
    if (!data?.frames || !sit.fps) return 0;
    const count = data.frames * (data.videoSpeed ?? 1);
    return Math.ceil(count * sit.fps / clipRate(view, sit) - 1e-8);
}

export function clipStart(view, sit) {
    return sourceStartFrame(view, sit) + Math.min(view.timelineClip?.head ?? 0, Math.max(0, clipDuration(view, sit) - 1));
}

export function clipRange(view, sit) {
    const duration = clipDuration(view, sit);
    if (!duration) return;
    const start = clipStart(view, sit);
    return {start, end: Math.max(start + 1, sourceStartFrame(view, sit) + duration - (view.timelineClip?.tail ?? 0))};
}

// The mapping from project frames to clip frames, fixed at one moment. A long
// analysis run keeps it, so that moving the In point during the run does not
// change the mapping part-way through.
export function clipTiming(view, sit) {
    return {start: sourceStartFrame(view, sit), rate: clipRate(view, sit), fps: sit.fps};
}

export function clipFrameAt(timing, frame) {
    const local = Math.max(0, frame - timing.start);
    return timing.rate === timing.fps ? local : Math.floor(local * timing.rate / timing.fps + 1e-8);
}

export function clipFrame(view, sit, frame) {
    return clipFrameAt(clipTiming(view, sit), frame);
}

export function videoTimelineLength(sit, primary, secondary, ...extras) {
    // Never discard the old end (including camera keys) when sliding media
    // earlier. An unbounded still follows the scene, it cannot extend itself.
    const views = [primary, secondary, ...extras];
    const floor = Math.max(...views.map(v => v?.timelineClip?.floor ?? 0));
    const end = view => view?.videoData?.isStill && !view.timelineClip?.duration ? 0 : clipRange(view, sit)?.end ?? 0;
    if (floor) return Math.max(floor, ...views.map(end));
    // Keep the original primary-only length for older projects.
    if (!views.some(v => v?.startOffsetSeconds || (v?.videoData && v.lockToInFrame && sit.aFrame)) &&
        !extras.some(v => v?.videoData)) return sit.videoFrames;
    return Math.max(1, sit.videoFrames + (primary ? clipStart(primary, sit) : 0), ...views.slice(1).map(end));
}

export const GAP_REPLAY_SECONDS = 2;

// Keep all ranges in original project frames, with an exclusive end. Taking
// the union first prevents skipping footage from a camera that started earlier
// or continued recording after the other camera stopped.
export function videoGaps(views, sit, speed = 1) {
    if (views.some(view => view?.videoLoadPending || view?.pendingVideoRestore)) return [];
    const ranges = views.map(view => clipRange(view, sit)).filter(Boolean)
        .sort((a, b) => a.start - b.start);
    if (!ranges.length) return [];

    const gaps = [];
    let cursor = sit.aFrame ?? 0;
    const limit = (sit.bFrame ?? sit.frames - 1) + 1;
    const minFrames = GAP_REPLAY_SECONDS * sit.fps * Math.max(1, speed);
    function addGap(end) {
        // Leave a short gap alone, including one already quick at the chosen speed.
        if (end - cursor > minFrames) gaps.push({start: cursor, end});
    }
    for (const range of ranges) {
        if (range.start >= limit) break;
        addGap(range.start);
        cursor = Math.max(cursor, range.end);
    }
    addGap(limit);
    return gaps;
}

export function playbackVideoGaps(nodeMan, sit, par) {
    if (!par.skipVideoGaps) return [];
    return videoGaps(videoViews(nodeMan), sit, par.playbackSpeed);
}

// Consume the tick on both sides of each boundary at the appropriate rate.
// The playhead is the only state, so seeking, reversing, or pausing mid-gap
// never leaves a pending jump or a timer to cancel.
export function advanceVideoPlayback(frame, seconds, rate, gaps) {
    const direction = seconds < 0 ? -1 : 1;
    let remaining = Math.abs(seconds);
    for (let i = 0; i < gaps.length; i++) {
        const {start, end} = gaps[direction > 0 ? i : gaps.length - 1 - i];
        const entry = direction > 0 ? start : end;
        const exit = direction > 0 ? end : start;
        if ((exit - frame) * direction <= 0) continue;
        const before = (entry - frame) * direction / rate;
        if (before > remaining + 1e-9) break;
        if (before > 0) {
            frame = entry;
            remaining = Math.max(0, remaining - before);
        }
        const gapRate = (end - start) / GAP_REPLAY_SECONDS;
        const through = (exit - frame) * direction / gapRate;
        if (through > remaining + 1e-9) return frame + remaining * direction * gapRate;
        frame = exit;
        remaining = Math.max(0, remaining - through);
    }
    return frame + remaining * direction * rate;
}

export function videoGapLabel(gaps, frame, fps) {
    const gap = gaps?.find(({start, end}) => frame >= start && frame < end);
    return gap ? `Skipping ${Math.round((gap.end - gap.start) / fps)} Seconds` : "";
}

// Both the decode request and the subsequent cache check use the stream
// frame drawn by this clip. A gap has no video frame to decode.
function streamFrameForCapture(view, frame) {
    if (frame == null || view.outsideClip?.(frame)) return;
    return view.streamFrame?.(frame) ?? frame;
}

export function waitForClipFrame(view, frame) {
    if (!view.videoData?.waitForFrame) return;
    const stream = streamFrameForCapture(view, frame);
    if (stream !== undefined) return view.videoData.waitForFrame(stream);
}

// Video nodes include the secondary clip in a shared pane and mirrors.
// Their own streamFrame and outsideClip methods account for placement,
// trims, Lock to In and the recording's frame rate.
export function pendingVideoFrame(nodeMan, frame) {
    if (frame == null) return;
    for (const {data: view} of Object.values(nodeMan.list)) {
        if (!view.videoData?.isFrameCached) continue;
        if (view.visible === false && !view.clipVisible?.()) continue;
        const stream = streamFrameForCapture(view, frame);
        if (stream !== undefined && !view.videoData.isFrameCached(stream)) {
            return {id: view.id, frame: stream};
        }
    }
}

// A viewport with timed clips needs silence between recordings and the
// correct source offset when exporting only part of a recording.
export function timedAudio(views, sit, firstFrame, duration, gaps = []) {
    if (views.length < 2 && !gaps.length && !views.some(v => v?.lockToInFrame || v?.startOffsetSeconds || v?.timelineClip?.head || v?.timelineClip?.tail)) return null;
    const clips = [];
    for (const view of views) {
        const handler = view?.videoData?.audioHandler;
        if (!handler?.decodingComplete) continue;
        const range = clipRange(view, sit);
        if (range && range.end <= firstFrame) continue;
        const sourceStart = range?.start ?? clipStart(view, sit);
        let outputStart = sourceStart - firstFrame;
        for (const {start, end} of gaps) {
            if (end <= sourceStart) outputStart -= end - start - Math.round(GAP_REPLAY_SECONDS * sit.fps);
        }
        const start = outputStart / sit.fps;
        if (start >= duration) continue;
        const buffer = handler.getAudioBufferForExport?.();
        if (!buffer) continue;
        // Encoded audio can include padding beyond the last picture. End it
        // at the clip boundary so the gap itself stays silent.
        const sourceOffset = (sourceStart - sourceStartFrame(view, sit)) / sit.fps;
        const length = range ? Math.min(buffer.duration - sourceOffset, (range.end - range.start) / sit.fps) : buffer.duration;
        if (length > 0 && start + length > 0) clips.push({start, buffer, length, sourceOffset});
    }
    return {chunks: clips.length ? mixAudio(clips, duration) : null};
}

// Bound memory even when the two recordings are many minutes apart.
async function* mixAudio(clips, duration) {
    const rate = 48000;
    const samples = Math.round(duration * rate);
    for (let i = 0; i < samples; i += 4 * rate) {
        const length = Math.min(4 * rate, samples - i);
        const ctx = new OfflineAudioContext(2, length, rate);
        for (const {start, buffer, length: clipLength, sourceOffset} of clips) {
            const offset = start - i / rate;
            if (offset >= length / rate || offset + clipLength <= 0) continue;
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(ctx.destination);
            const trim = Math.max(0, -offset);
            source.start(Math.max(0, offset), sourceOffset + trim, clipLength - trim);
        }
        yield await ctx.startRendering();
    }
}
