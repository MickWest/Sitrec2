import {clipRange, GAP_REPLAY_SECONDS, playbackVideoGaps, timedAudio, videoGapLabel, waitForClipFrame} from "./VideoTiming";
import {MediabunnyExporter} from "./MediabunnyExporter";
import {createVideoFrameSettler, waitForExportFrameSettled} from "./ExportFrameSettler";
import {showError} from "./showError";
import {t} from "./i18n";
// Pure data and pure functions with no imports of their own, so this stays out of
// the way; the heavy filter chain and its dialog are loaded on demand below.
import {isVideoFilterActive, videoFilterFilenameSuffix} from "./videoFilters/VideoFilterSettings";
import {appendAll} from "./SafeArrays";
import {yieldToBrowser, pauseFor} from "./YieldToBrowser";

const isFirefox = typeof navigator !== 'undefined' && navigator.userAgent.includes('Firefox');
const defaultAccelerationOrder = isFirefox 
    ? ['prefer-software', 'no-preference'] 
    : ['prefer-hardware', 'prefer-software', 'no-preference'];

// When playback speed > 1 pushes desired fps above this, lock fps here and
// skip source frames at frameStep = desiredFps / MAX_OUTPUT_FPS. Cap is gated
// on speed > 1 so high-fps sources at 1x still encode at their native rate.
// Invariant: frameStep >= 1 always (cap can't shrink fps below desired).
const MAX_OUTPUT_FPS = 60;
const DUPLICATE_IDENTICAL_RATIO = 0.93;
const DUPLICATE_MEAN_ABS_DIFF = 0.15;
const DEFAULT_UNIQUE_FRAME_MEAN_ABS_DIFF_THRESHOLD = 1.0;
let exportPromptOpen = false;

export const VideoFormats = {
    'misb-ts-h264': {
        name: 'MISB TS (H.264)',
        extension: 'ts',
        format: 'mpegts',
        codec: 'avc',
    },
    'mp4-h264': {
        name: 'MP4 (H.264)',
        extension: 'mp4',
        format: 'mp4',
        codec: 'avc',
    },
    'webm-vp8': {
        name: 'WebM (VP8)',
        extension: 'webm',
        format: 'webm',
        codec: 'vp8',
    },
};

export const DefaultVideoFormat = 'mp4-h264';

export async function createVideoExporter(formatId, options) {
    const format = VideoFormats[formatId];
    if (!format) {
        throw new Error(`Unknown video format: ${formatId}`);
    }

    const exporterOptions = {
        ...options,
        format: format.format,
        codec: format.codec,
        hardwareAcceleration: options.hardwareAcceleration,
    };
    if (format.format === 'mpegts') {
        const {createMISBExportSampler} = await import("./MISBExportMetadata");
        exporterOptions.sampleMISB = options.sampleMISB ?? await createMISBExportSampler({
            view: options.misbView, sourceVideo: options.misbSourceVideo,
        });
    }

    // options.videoFilter holds the analog / recorded-off-a-screen settings, either
    // chosen in the render dialog or supplied as plain data by a caller such as the
    // benchmark recorder. Applying it HERE is what puts the filter in front of every
    // export in the app, because they all build their encoder through this function.
    if (options.videoFilter) {
        const encoding = options.videoFilter.encoding;
        if (encoding) {
            // An explicit choice in the dialog outranks the caller's default bitrate.
            if (encoding.bitrateMbps > 0) exporterOptions.bitrate = Math.round(encoding.bitrateMbps * 1e6);
            if (encoding.keyFrameInterval > 0) exporterOptions.keyFrameInterval = Math.round(encoding.keyFrameInterval);
        }
        if (isVideoFilterActive(options.videoFilter)) {
            const {createExporterWithFilter} = await import("./videoFilters/FilteredVideoExporter");
            return createExporterWithFilter(exporterOptions, options.videoFilter);
        }
    }

    return new MediabunnyExporter(exporterOptions);
}

export function getVideoExtension(formatId) {
    const format = VideoFormats[formatId];
    return format ? format.extension : 'mp4';
}

export function getVideoFormatOptions() {
    return Object.entries(VideoFormats).reduce((acc, [key, value]) => {
        acc[value.name] = key;
        return acc;
    }, {});
}

async function checkH264Support(width, height) {
    const config = {
        width,
        height,
        framerate: 30,
        bitrate: 1_000_000,
        codec: 'avc1.640029',
        avc: { format: 'avc' },
    };
    
    for (const accel of defaultAccelerationOrder) {
        config.hardwareAcceleration = accel;
        try {
            if ((await VideoEncoder.isConfigSupported(config)).supported) {
                return { supported: true, hardwareAcceleration: accel };
            }
        } catch (e) {}
    }
    return { supported: false };
}

export async function checkVideoEncodingSupport() {
    if (typeof VideoEncoder === 'undefined') {
        return { supported: false, h264: false, vp8: false, reason: 'VideoEncoder API not available' };
    }
    
    let mp4MuxerAvailable = false;
    let webmMuxerAvailable = false;
    try {
        const { Mp4OutputFormat, WebMOutputFormat } = await import('mediabunny');
        mp4MuxerAvailable = typeof Mp4OutputFormat === 'function';
        webmMuxerAvailable = typeof WebMOutputFormat === 'function';
    } catch (e) {
        return { supported: false, h264: false, vp8: false, reason: 'Media muxer library not available' };
    }
    
    const h264Result = mp4MuxerAvailable ? await checkH264Support(640, 480) : { supported: false };
    
    let vp8 = false;
    if (webmMuxerAvailable) {
        const vp8Config = { width: 640, height: 480, framerate: 30, bitrate: 1_000_000, codec: 'vp8' };
        try {
            vp8 = (await VideoEncoder.isConfigSupported(vp8Config)).supported;
        } catch (e) {}
    }
    
    if (h264Result.supported || vp8) {
        return { 
            supported: true, 
            h264: h264Result.supported, 
            h264Acceleration: h264Result.hardwareAcceleration,
            vp8 
        };
    }
    return { supported: false, h264: false, vp8: false, reason: 'No video codecs available' };
}

export function getFilteredVideoFormatOptions(encodingSupport) {
    const options = {};
    if (encodingSupport.h264) {
        options[VideoFormats['mp4-h264'].name] = 'mp4-h264';
        options[VideoFormats['misb-ts-h264'].name] = 'misb-ts-h264';
    }
    if (encodingSupport.vp8) {
        options[VideoFormats['webm-vp8'].name] = 'webm-vp8';
    }
    return options;
}

export function getDefaultVideoFormat(encodingSupport) {
    if (isFirefox && encodingSupport.vp8) return 'webm-vp8';
    if (encodingSupport.h264) return 'mp4-h264';
    if (encodingSupport.vp8) return 'webm-vp8';
    return null;
}

export async function checkCodecAtResolution(formatId, width, height) {
    if (typeof VideoEncoder === 'undefined') {
        return { supported: false, reason: 'VideoEncoder API not available' };
    }
    
    const encodedWidth = Math.ceil(width / 2) * 2;
    const encodedHeight = Math.ceil(height / 2) * 2;
    
    const format = VideoFormats[formatId];
    if (!format) {
        return { supported: false, reason: `Unknown format: ${formatId}` };
    }
    
    try {
        const { Mp4OutputFormat, WebMOutputFormat, MpegTsOutputFormat } = await import('mediabunny');
        if (format.format === 'mpegts' && typeof MpegTsOutputFormat !== 'function') {
            return { supported: false, reason: 'MPEG-TS muxer not available' };
        }
        if (format.format === 'mp4' && typeof Mp4OutputFormat !== 'function') {
            return { supported: false, reason: 'MP4 muxer not available' };
        }
        if (format.format === 'webm' && typeof WebMOutputFormat !== 'function') {
            return { supported: false, reason: 'WebM muxer not available' };
        }
    } catch (e) {
        return { supported: false, reason: 'Media muxer library not available' };
    }
    
    const config = {
        width: encodedWidth,
        height: encodedHeight,
        framerate: 30,
        bitrate: 5_000_000,
    };
    
    if (format.codec === 'avc') {
        config.avc = { format: 'avc' };
        const levels = ['avc1.640029', 'avc1.640032', 'avc1.640033', 'avc1.640034'];
        for (const accel of defaultAccelerationOrder) {
            config.hardwareAcceleration = accel;
            for (const level of levels) {
                config.codec = level;
                try {
                    if ((await VideoEncoder.isConfigSupported(config)).supported) {
                        return { supported: true, hardwareAcceleration: accel };
                    }
                } catch (e) {}
            }
        }
        return { supported: false, reason: `H.264 not supported at ${encodedWidth}x${encodedHeight}` };
    } else {
        config.codec = format.codec;
        try {
            if ((await VideoEncoder.isConfigSupported(config)).supported) {
                return { supported: true };
            }
        } catch (e) {}
        return { supported: false, reason: `${format.codec} not supported at ${encodedWidth}x${encodedHeight}` };
    }
}

export async function getBestFormatForResolution(preferredFormat, width, height) {
    const preferred = await checkCodecAtResolution(preferredFormat, width, height);
    if (preferred.supported) {
        return { 
            formatId: preferredFormat, 
            fallback: false,
            hardwareAcceleration: preferred.hardwareAcceleration,
        };
    }
    
    // A plain-video fallback would silently discard the requested metadata.
    if (preferredFormat === 'misb-ts-h264') return {formatId: null, fallback: false, reason: preferred.reason};
    const fallbackId = preferredFormat === 'mp4-h264' ? 'webm-vp8' : 'mp4-h264';
    const fallback = await checkCodecAtResolution(fallbackId, width, height);
    if (fallback.supported) {
        return { 
            formatId: fallbackId, 
            fallback: true, 
            reason: preferred.reason,
            hardwareAcceleration: fallback.hardwareAcceleration,
        };
    }
    
    return { formatId: null, fallback: false, reason: `No codec supports ${width}x${height}` };
}

function buildBaseFrameSequence(startFrame, endFrame, pingPong, loops, gaps, desiredFps) {
    const forward = [];
    let frame = startFrame;
    for (const {start, end} of gaps) {
        while (frame < start) forward.push(frame++);
        // Sample the moving simulation at the requested rate. The normal output
        // cap, reverse pass and loop count then apply to the entire sequence.
        const count = Math.max(1, Math.round(GAP_REPLAY_SECONDS * desiredFps));
        for (let i = 0; i < count; i++) {
            forward.push(start + Math.floor(i * (end - start) / count));
        }
        frame = end;
    }
    while (frame <= endFrame) forward.push(frame++);

    const oneLoop = [...forward];
    if (pingPong && forward.length > 1) {
        for (let i = forward.length - 2; i > 0; i--) {
            oneLoop.push(forward[i]);
        }
    }

    const sequence = [];
    for (let loop = 0; loop < loops; loop++) {
        appendAll(sequence, oneLoop);
    }
    return sequence;
}

function filterDuplicateFrames(sourceFrames, duplicateFrameSet) {
    if (!duplicateFrameSet || duplicateFrameSet.size === 0) return sourceFrames;
    return sourceFrames.filter(frame => !duplicateFrameSet.has(frame));
}

export function createVideoExportFramePlan({
    startFrame,
    endFrame,
    sourceFps,
    playbackSpeed = 1,
    pingPong = false,
    loops = 1,
    maxOutputFps = MAX_OUTPUT_FPS,
    duplicateFrameSet = null,
    gaps = [],
}) {
    const speed = Number.isFinite(playbackSpeed) && playbackSpeed > 0 ? playbackSpeed : 1;
    const loopCount = Math.max(1, Math.min(20, Math.round(loops || 1)));
    const baseFps = sourceFps || 30;
    const desiredFps = baseFps * speed;
    const unfilteredSourceFrames = buildBaseFrameSequence(startFrame, endFrame, pingPong, loopCount, gaps, desiredFps);
    const sourceFrames = filterDuplicateFrames(unfilteredSourceFrames, duplicateFrameSet);
    const fps = speed > 1 ? Math.min(desiredFps, maxOutputFps) : desiredFps;
    const frameStep = desiredFps / fps;
    const totalFrames = sourceFrames.length === 0 ? 0 : Math.ceil(sourceFrames.length / frameStep);

    return {
        startFrame,
        endFrame,
        gaps,
        sourceFrames,
        unfilteredSourceFrames,
        totalSourceFrames: sourceFrames.length,
        totalUnfilteredSourceFrames: unfilteredSourceFrames.length,
        skippedDuplicateFrames: unfilteredSourceFrames.length - sourceFrames.length,
        totalFrames,
        fps,
        frameStep,
        playbackSpeed: speed,
        pingPong,
        loops: loopCount,
        frameAt(index) {
            if (sourceFrames.length === 0) return startFrame;
            return sourceFrames[Math.min(Math.round(index * frameStep), sourceFrames.length - 1)];
        },
    };
}

// Rendered replays are captured with the interactive playhead paused. Draw the
// same notice after compositing, once per output frame, including single views.
export function drawVideoGapNotice(canvas, plan, frame, sourceFps) {
    const label = videoGapLabel(plan.gaps, frame, sourceFps);
    if (!label) return;
    const ctx = canvas.getContext("2d");
    const {width, height} = canvas;
    const size = Math.min(width / 16, Math.max(16, height * 0.025));
    ctx.save();
    ctx.resetTransform();
    ctx.font = `600 ${size}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const w = ctx.measureText(label).width + 1.6 * size;
    const y = height * 0.1 + size;
    ctx.fillStyle = "rgba(12, 20, 31, 0.9)";
    ctx.beginPath();
    ctx.roundRect((width - w) / 2, y - size, w, size * 2, size * 0.4);
    ctx.fill();
    ctx.fillStyle = "white";
    ctx.fillText(label, width / 2, y);
    ctx.restore();
}

// A "Render Fade" pass ignores the A-B frame range as a timeline and is driven purely by
// wall-clock seconds: hold on one view, crossfade to the other, hold, and so on. What it
// animates is the video overlay's opacity - the same 0-1 the "Vid Overlay Trans %" slider
// writes - so 0 is the look view alone and 1 is the video alone.
//
// The returned object is the same shape createVideoExportFramePlan returns, so the normal
// single-view encode loop in CNodeView3D.exportVideo can run it unchanged, plus alphaAt()
// for the per-output-frame overlay opacity.
//
// holdFrame true freezes on `frame` for the whole render (a still comparison); false plays
// the A-B range from the start, wrapping when the fade schedule outlasts the clip.
export function createFadeExportPlan({
    fps = 30,
    startWithVideo = false,
    initialDelay = 0,
    fadeTime = 1,
    holdTime = 2,
    fades = 2,
    holdFrame = true,
    startFrame = 0,
    endFrame = 0,
    frame = 0,
}) {
    const outFps = fps > 0 ? fps : 30;
    const fadeCount = Math.max(1, Math.round(fades || 1));
    const fadeSeconds = Math.max(0, fadeTime);
    const holdSeconds = Math.max(0, holdTime);
    const delaySeconds = Math.max(0, initialDelay);
    const totalSeconds = delaySeconds + fadeCount * (fadeSeconds + holdSeconds);
    const totalFrames = Math.max(1, Math.round(totalSeconds * outFps));

    const alphaStart = startWithVideo ? 1 : 0;
    // A-B is inclusive. One fade ends on the opposite view, so an even fade count returns to
    // the starting view - two fades is "there and back", which is the usual comparison loop.
    const alphaEnd = (fadeCount % 2 === 0) ? alphaStart : 1 - alphaStart;
    const rangeLength = Math.max(1, endFrame - startFrame + 1);

    const alphaAt = (index) => {
        let t = index / outFps - delaySeconds;
        if (t <= 0) return alphaStart;
        for (let i = 0; i < fadeCount; i++) {
            // Each fade starts where the previous one ended, so `from` alternates.
            const from = (i % 2 === 0) ? alphaStart : 1 - alphaStart;
            const to = 1 - from;
            if (t < fadeSeconds) return from + (to - from) * (t / fadeSeconds);
            t -= fadeSeconds;
            if (t < holdSeconds) return to;
            t -= holdSeconds;
        }
        return alphaEnd;
    };

    return {
        startFrame,
        endFrame,
        totalFrames,
        totalSourceFrames: totalFrames,
        skippedDuplicateFrames: 0,
        fps: outFps,
        frameStep: 1,
        playbackSpeed: 1,
        pingPong: false,
        loops: 1,
        nameSuffix: "fade",
        totalSeconds,
        alphaStart,
        alphaEnd,
        holdFrame,
        frameAt(index) {
            if (holdFrame) return frame;
            return startFrame + (index % rangeLength);
        },
        alphaAt,
    };
}

// A "Render Widening Video" pass holds one frame and animates the In/Out region instead: In
// goes in a straight line from in1 to in2 while Out goes from out1 to out2. The faster of the
// two moves one frame for each output frame. With pingPong, both then go back to the start.
//
// rangeAt() gives the In/Out region of an output frame. The caller applies it in a
// prepareFrame() that it adds to the plan; exportViewportVideo awaits that before it renders
// the output frame, so everything that depends on In/Out can be up to date first.
export function createWideningExportPlan({fps = 30, frame = 0, in1, in2, out1, out2, pingPong = false}) {
    const steps = Math.max(Math.abs(in2 - in1), Math.abs(out2 - out1));
    const totalFrames = (pingPong ? 2 * steps : steps) + 1;
    return {
        startFrame: frame,
        endFrame: frame,
        totalFrames,
        totalSourceFrames: totalFrames,
        skippedDuplicateFrames: 0,
        fps: fps > 0 ? fps : 30,
        frameStep: 1,
        playbackSpeed: 1,
        pingPong: !!pingPong,
        loops: 1,
        nameSuffix: "widening",
        steps,
        frameAt() {
            return frame;
        },
        rangeAt(index) {
            const step = index <= steps ? index : 2 * steps - index;
            const u = steps ? step / steps : 0;
            return {a: Math.round(in1 + (in2 - in1) * u), b: Math.round(out1 + (out2 - out1) * u)};
        },
    };
}

// The CSS rect, relative to the view's div, that the view's canvas actually occupies.
//
// Normally a canvas fills its div and this is just (0, 0, widthPx, heightPx). But a CNodeView3D
// with matchVideoAspect LETTERBOXES its canvas inside the div - the "Letterbox CSS" block in
// renderTargetAndEffects sets explicit px width/height/left/top so the 3D render is centred with
// black bars, exactly matching how the video overlay pillarboxes itself inside the same div.
//
// Export compositing has to honour that inset. Drawing the 3D canvas stretched across the full
// div (or mapping overlays to the full div when the composite IS the letterboxed canvas) puts
// the sim and the video in different rectangles, and they drift apart by precisely the
// window-aspect / video-aspect mismatch - invisible when the view happens to be near the video's
// aspect, glaring when it is not.
export function getCanvasDisplayRect(view) {
    const full = {x: 0, y: 0, width: view.widthPx, height: view.heightPx};
    const style = view.canvas?.style;
    // Only the letterbox path sets px sizes; everything else leaves the canvas at "100%".
    if (!style || !style.width.endsWith("px") || !style.height.endsWith("px")) return full;

    const width = parseFloat(style.width);
    const height = parseFloat(style.height);
    if (!(width > 0) || !(height > 0)) return full;

    return {x: parseFloat(style.left) || 0, y: parseFloat(style.top) || 0, width, height};
}

// The view whose opacity "Render Fade" animates: the video overlay attached to the view being
// exported (mirrorVideo over the look view). Identified exactly the way the export compositor
// identifies it - an overlay child carrying a `transparency`, which is what the Vid Overlay
// Trans slider writes to. ViewMan is passed in to keep this module free of that import.
export function findFadeOverlayView(ViewMan, parentView) {
    let found = null;
    ViewMan.iterate((id, view) => {
        if (found === null && view.overlayView === parentView && view.transparency !== undefined) {
            found = view;
        }
    });
    return found;
}

export function getVideoExportSpeedSuffix(plan) {
    const parts = [];
    if (plan.nameSuffix) parts.push(plan.nameSuffix);
    if (plan.playbackSpeed !== 1) parts.push(`${plan.playbackSpeed}x`);
    if (plan.pingPong) parts.push("pingpong");
    if (plan.loops > 1) parts.push(`${plan.loops}loops`);
    return parts.length ? `_${parts.join("_")}` : "";
}

export function getVideoExportSpeedInfo(plan) {
    const parts = [];
    if (plan.playbackSpeed !== 1) parts.push(`${plan.playbackSpeed}x playback speed`);
    if (plan.pingPong) parts.push("In-Out pingpong");
    if (plan.loops > 1) parts.push(`${plan.loops} loops`);
    if (plan.skippedDuplicateFrames > 0) parts.push(`${plan.skippedDuplicateFrames} duplicate frames skipped`);
    if (plan.frameStep > 1) parts.push(`capped at ${MAX_OUTPUT_FPS} fps, step ${plan.frameStep.toFixed(3)}`);
    return parts.length ? ` (${parts.join(", ")})` : "";
}

export function compareGraySamplesForDuplicate(grayA, grayB) {
    const n = Math.min(grayA?.length || 0, grayB?.length || 0);
    if (n === 0 || grayA.length !== grayB.length) {
        return {isDuplicate: false, identicalRatio: 0, meanAbsDiff: Infinity};
    }

    let identical = 0;
    let totalDiff = 0;
    for (let i = 0; i < n; i++) {
        const diff = Math.abs(grayA[i] - grayB[i]);
        if (diff === 0) identical++;
        totalDiff += diff;
    }

    const identicalRatio = identical / n;
    const meanAbsDiff = totalDiff / n;
    return {
        isDuplicate: identicalRatio >= DUPLICATE_IDENTICAL_RATIO && meanAbsDiff <= DUPLICATE_MEAN_ABS_DIFF,
        identicalRatio,
        meanAbsDiff,
    };
}

export function findFirstVideoData(NodeMan) {
    for (const entry of Object.values(NodeMan?.list || {})) {
        const node = entry.data;
        if (node?.videoData) return node.videoData;
    }
    return null;
}

export async function scanDuplicateVideoFrames(videoData, startFrame, endFrame, progress = null, options = {}) {
    if (!videoData || endFrame <= startFrame) return new Set();

    const meanAbsDiffThreshold = options.meanAbsDiffThreshold ?? DEFAULT_UNIQUE_FRAME_MEAN_ABS_DIFF_THRESHOLD;
    const {scanDuplicateFramesForVideoExport} = await import("./CMotionAnalysisUI");
    return scanDuplicateFramesForVideoExport(startFrame, endFrame, progress, videoData, {
        ...options,
        meanAbsDiffThreshold,
    });
}

async function requestSourceFrameForExport(videoData, frame, timeout = 1500) {
    if (videoData.isFrameCached?.(frame)) return true;

    if (videoData.requestFrame) {
        videoData.requestFrame(frame);
    } else {
        videoData.getImage?.(frame);
    }

    const start = performance.now();
    while (performance.now() - start < timeout) {
        if (videoData.isFrameCached?.(frame)) return true;
        await pauseFor(10);
    }
    return videoData.isFrameCached?.(frame) ?? true;
}

// Wait until the viewport layout holds still for `stableTicks` consecutive animation
// frames (or give up after `timeoutMs`). updateSize() is called each tick so any pending
// window/container resize is applied to the views before sampling. Needed because the
// viewport export can start while the layout is still changing — Render Fullscreen Video
// hides the menu bar and triggers the OS fullscreen transition, which animates the window
// size over several frames and fires resize events at unpredictable times. Sizing the
// encoder (or capturing the first frame) off a mid-transition layout produced a first
// frame at the old dimensions/FOV/aspect that visibly jumped on the next frame.
async function waitForStableViewportLayout(ViewMan, updateSize, {stableTicks = 5, timeoutMs = 2000} = {}) {
    const nextFrame = () => new Promise(r => requestAnimationFrame(r));
    const sample = () => [
        window.innerWidth, window.innerHeight,
        ViewMan.container ? ViewMan.container.offsetWidth : 0,
        ViewMan.container ? ViewMan.container.offsetHeight : 0,
        ViewMan.widthPx, ViewMan.heightPx, ViewMan.topPx,
    ].join('x');
    const start = performance.now();
    let last = null;
    let stable = 0;
    while (performance.now() - start < timeoutMs) {
        updateSize();   // apply any pending window/container resize to the views
        const cur = sample();
        stable = (cur === last) ? stable + 1 : 0;
        last = cur;
        if (stable >= stableTicks) return true;
        await nextFrame();
    }
    console.warn(`Viewport video export: layout did not stabilize within ${timeoutMs}ms; exporting anyway`);
    return false;
}

export class VideoExportManager {
    constructor() {
        this.videoExportView = "lookView";
        this.retinaExport = false;
        this.exportAudio = true;
        this.uniqueFramesOnly = false;
        this.uniqueFrameMeanAbsDiffThreshold = DEFAULT_UNIQUE_FRAME_MEAN_ABS_DIFF_THRESHOLD;
        this.videoExportLoops = 1;
        this.backgroundLoadingMode = "balanced";
        this.videoFormat = null;
        this.renderVideoFolder = null;

        // Render Fade: hold a second on the start view, one second per crossfade, two seconds
        // on each view after it arrives, two fades = out to the other view and back again.
        this.fadeStartView = "look";
        this.fadeInitialDelay = 1;
        this.fadeTime = 1;
        this.fadeHoldTime = 2;
        this.fadeCount = 2;
        this.fadeHoldFrame = true;
        this.fadeViewport = false;
    }

    // Scripts that set the original switch still get the full wait.
    get waitForBackgroundLoading() { return this.backgroundLoadingMode !== "off"; }
    set waitForBackgroundLoading(wait) { this.backgroundLoadingMode = wait ? "full" : "off"; }

    // A second click while the first preview is being prepared used to stack
    // identical dialogs. Closing the top one made Cancel appear to do nothing.
    async promptExportSettings(title, options) {
        if (exportPromptOpen) return null;
        exportPromptOpen = true;
        try {
            return await this.showExportSettings(title, options);
        } finally {
            exportPromptOpen = false;
        }
    }

    // Every user-facing render opens this first: signal format, the recorded-off-a-screen
    // simulation and the compression settings, over a live preview of a real frame.
    // Returns null when the user cancels, in which case the export must not start.
    async showExportSettings(title, {viewId = this.videoExportView, allowImage = false} = {}) {
        const {ViewMan} = await import("./CViewManager");
        const {par} = await import("./par");
        const {NodeMan, Sit, setRenderOne} = await import("./Globals");
        const {showVideoFilterDialog} = await import("./videoFilters/VideoFilterDialog");
        const {createSingleViewCapture} = await import("./SingleViewCapture");
        const view = ViewMan.get(viewId, false) ?? ViewMan.get("lookView", false);
        if (!view?.canvas?.width) return null;
        const saved = {frame: par.frame, time: par.time, paused: par.paused};
        const frame = Math.floor(saved.frame);
        par.paused = true;
        let capture;
        try {
            const plan = createVideoExportFramePlan({startFrame: Sit.aFrame, endFrame: Sit.bFrame,
                sourceFps: Sit.fps, playbackSpeed: par.playbackSpeed ?? 1, pingPong: par.pingPong, loops: this.videoExportLoops});
            capture = await createSingleViewCapture(view, {retina: this.retinaExport, fps: plan.fps});
            await capture.render(frame);
            // Movie settings use a sample of the playhead. The first encoded
            // frame can be somewhere else entirely. A still uses this exact
            // preview as its output, so keep its requested quality.
            if (allowImage && this.waitForBackgroundLoading) {
                await waitForExportFrameSettled({frame, viewIds: view.camera ? [view.id] : [],
                    renderFrame: () => capture.render(frame), logPrefix: "Render preview"});
            }
            const previewCanvas = capture.finish();
            // A newly opened scene may still show sky where the runway
            // will be. Let the user edit settings while the tiles arrive.
            const tiles = !allowImage && view.camera && NodeMan.get("buildings3DTiles", false);
            const isLoading = () => tiles?.getPendingLoadState?.([view.id])?.hasPending;
            let loading = isLoading();
            let previewFrame = frame;
            const refreshPreview = tiles ? () => {
                const wasLoading = loading;
                loading = isLoading();
                const current = Math.floor(par.frame);
                if (!wasLoading && !loading && current === previewFrame) return;
                capture.draw(current);
                capture.finish();
                previewFrame = current;
                return current;
            } : null;
            const encodingSupport = await checkVideoEncodingSupport();
            const settings = await showVideoFilterDialog({
                title, formatOptions: getFilteredVideoFormatOptions(encodingSupport), formatId: this.videoFormat,
                getPreviewCanvas: () => previewCanvas, refreshPreview, sceneEffectsIncluded: capture.sceneEffectsIncluded,
                allowImage, frame, fps: plan.fps,
            });
            if (settings?.encoding?.formatId) this.videoFormat = settings.encoding.formatId;
            return settings;
        } catch (error) {
            showError(`Render preview failed: ${error.message}`);
            return null;
        } finally {
            capture?.dispose();
            // Opening during scene load can overlap restoration of its
            // saved playhead. Keep that position if it has since changed.
            if (par.frame === frame) {
                par.frame = saved.frame;
                par.time = saved.time;
            }
            par.paused = saved.paused;
            setRenderOne(true);
        }
    }

    // Used by the Video menu and each view's camera icon. Keep the target local
    // so opening or cancelling a toolbar render cannot change the menu selection.
    async renderSingleViewVideo(viewId = this.videoExportView) {
        const {ViewMan} = await import("./CViewManager");
        const view = ViewMan.get(viewId, false);
        if (!view?.canvas) return;
        const title = `${t("videoExport.renderSingleVideo.label")} — ${view.uiBar?.titleMenu?._title ?? viewId}`;
        const videoFilter = await this.promptExportSettings(title, {viewId, allowImage: true});
        if (!videoFilter) return;
        if (videoFilter.outputKind === "image") {
            const {downloadRenderedImage} = await import("./ImageExporter");
            const {getExportPrefix} = await import("./utils");
            return downloadRenderedImage(videoFilter.imageBlob, {viewId, frame: videoFilter.frame, prefix: getExportPrefix()});
        }
        if (view.exportVideo) {
            return view.exportVideo(this.videoFormat, this.exportAudio, this.waitForBackgroundLoading, {
                backgroundLoadingMode: this.backgroundLoadingMode,
                loops: this.videoExportLoops,
                uniqueFramesOnly: this.uniqueFramesOnly,
                uniqueFrameMeanAbsDiffThreshold: this.uniqueFrameMeanAbsDiffThreshold,
                videoFilter,
            });
        }
        // Video panes use the canvas compositor, preserving the displayed crop,
        // adjustments and overlays rather than exporting the original source.
        return this.exportViewportVideo({viewId, videoFilter});
    }

    async setupMenu(parentFolder, options = {}) {
        const { ViewMan } = await import("./CViewManager");
        const { setupPanoramaExport } = await import("./PanoramaExporter");

        const getExportableViews = () => {
            const views = [];
            ViewMan.iterate((id, view) => {
                if (!view.overlayView && (view.exportVideo || view.drawAdjustedSourceFrame)) {
                    views.push(id);
                }
            });
            return views;
        };

        const exportableViews = getExportableViews();

        if (exportableViews.length > 0 && !exportableViews.includes(this.videoExportView)) {
            this.videoExportView = exportableViews[0];
        }

        const encodingSupport = await checkVideoEncodingSupport();
        if (!encodingSupport.supported) {
            parentFolder.add({ label: t("videoExport.notAvailable") }, "label")
                .name(t("videoExport.notAvailable"))
                .disable()
                .tooltip(encodingSupport.reason || t("videoExport.notAvailable"));
            return;
        }

        this.videoFormat = getDefaultVideoFormat(encodingSupport);
        const formatOptions = getFilteredVideoFormatOptions(encodingSupport);

        this.renderVideoFolder = parentFolder.addFolder(t("videoExport.folder.title")).close()
            .tooltip(t("videoExport.folder.tooltip"));

        if (exportableViews.length > 0) {
            this.renderVideoFolder.add(this, "videoExportView", exportableViews)
                .name(t("videoExport.renderView.label"))
                .tooltip(t("videoExport.renderView.tooltip"));

            this.renderVideoFolder.add({
                exportVideo: () => this.renderSingleViewVideo(),
            }, "exportVideo").asAction("start").name(t("videoExport.renderSingleVideo.label"))
                .tooltip(t("videoExport.renderSingleVideo.tooltip"));
        }

        if (Object.keys(formatOptions).length > 1) {
            this.renderVideoFolder.add(this, "videoFormat", formatOptions).listen()
                .name(t("videoExport.videoFormat.label"))
                .tooltip(t("videoExport.videoFormat.tooltip"));
        }

        this.renderVideoFolder.add(this, "videoExportLoops", 1, 20, 1)
            .name(t("videoExport.loops.label"))
            .tooltip(t("videoExport.loops.tooltip"));

        this.renderVideoFolder.add({
            exportSourceVideo: async () => {
                const videoFilter = await this.promptExportSettings(t("videoExport.renderSource.label"), {viewId: "video"});
                if (videoFilter) this.exportSourceVideo(videoFilter);
            }
        }, "exportSourceVideo").asAction("start").name(t("videoExport.renderSource.label"))
            .tooltip(t("videoExport.renderSource.tooltip"));

        this.renderVideoFolder.add({
            exportViewport: async () => {
                const videoFilter = await this.promptExportSettings(t("videoExport.renderViewport.label"));
                if (videoFilter) this.exportViewportVideo({videoFilter});
            }
        }, "exportViewport").asAction("start").name(t("videoExport.renderViewport.label"))
            .tooltip(t("videoExport.renderViewport.tooltip"));

        this.renderVideoFolder.add({
            exportFullscreenViewport: async () => {
                const videoFilter = await this.promptExportSettings(t("videoExport.renderFullscreen.label"));
                if (videoFilter) this.exportFullscreenViewportVideo(videoFilter);
            }
        }, "exportFullscreenViewport").asAction("start").name(t("videoExport.renderFullscreen.label"))
            .tooltip(t("videoExport.renderFullscreen.tooltip"));

        this.renderVideoFolder.add({
            exportWindow: async () => {
                const videoFilter = await this.promptExportSettings(t("videoExport.recordWindow.label"));
                if (videoFilter) this.exportWindowVideo(videoFilter);
            }
        }, "exportWindow").asAction("start").name(t("videoExport.recordWindow.label"))
            .tooltip(t("videoExport.recordWindow.tooltip"));

        this.renderVideoFolder.add(this, "retinaExport")
            .name(t("videoExport.retinaExport.label"))
            .tooltip(t("videoExport.retinaExport.tooltip"));

        this.renderVideoFolder.add(this, "exportAudio")
            .name(t("videoExport.includeAudio.label"))
            .tooltip(t("videoExport.includeAudio.tooltip"));

        this.renderVideoFolder.add(this, "uniqueFramesOnly")
            .name(t("videoExport.uniqueFramesOnly.label"))
            .tooltip(t("videoExport.uniqueFramesOnly.tooltip"));

        this.renderVideoFolder.add(this, "uniqueFrameMeanAbsDiffThreshold", 0, 5, 0.05)
            .name(t("videoExport.uniqueFrameThreshold.label"))
            .tooltip(t("videoExport.uniqueFrameThreshold.tooltip"));

        this.renderVideoFolder.add(this, "backgroundLoadingMode", {
            [t("videoExport.waitForLoading.off")]: "off",
            [t("videoExport.waitForLoading.balanced")]: "balanced",
            [t("videoExport.waitForLoading.full")]: "full",
        }).listen()
            .name(t("videoExport.waitForLoading.label"))
            .tooltip(t("videoExport.waitForLoading.tooltip"));

        this.renderVideoFolder.add({
            exportFrameJpg: () => this.exportVideoFrame("jpg")
        }, "exportFrameJpg").name(t("videoExport.exportFrameJpg.label"))
            .tooltip(t("videoExport.exportFrameJpg.tooltip"));

        this.renderVideoFolder.add({
            exportFramePng: () => this.exportVideoFrame("png")
        }, "exportFramePng").name(t("videoExport.exportFramePng.label"))
            .tooltip(t("videoExport.exportFramePng.tooltip"));

        this.setupFadeMenu(this.renderVideoFolder);

        if (!options.skipPanorama) {
            setupPanoramaExport(this.renderVideoFolder);
        }

        return this.renderVideoFolder;
    }

    setupFadeMenu(parentFolder) {
        const fadeFolder = parentFolder.addFolder(t("videoExport.fade.folder.title")).close()
            .tooltip(t("videoExport.fade.folder.tooltip"));

        const startOptions = {};
        startOptions[t("videoExport.fade.startOptions.look")] = "look";
        startOptions[t("videoExport.fade.startOptions.video")] = "video";

        fadeFolder.add(this, "fadeStartView", startOptions)
            .name(t("videoExport.fade.startView.label"))
            .tooltip(t("videoExport.fade.startView.tooltip"));

        fadeFolder.add(this, "fadeInitialDelay", 0, 30, 0.1)
            .name(t("videoExport.fade.initialDelay.label"))
            .tooltip(t("videoExport.fade.initialDelay.tooltip"));

        fadeFolder.add(this, "fadeTime", 0, 30, 0.1)
            .name(t("videoExport.fade.fadeTime.label"))
            .tooltip(t("videoExport.fade.fadeTime.tooltip"));

        fadeFolder.add(this, "fadeHoldTime", 0, 30, 0.1)
            .name(t("videoExport.fade.holdTime.label"))
            .tooltip(t("videoExport.fade.holdTime.tooltip"));

        fadeFolder.add(this, "fadeCount", 1, 20, 1)
            .name(t("videoExport.fade.fades.label"))
            .tooltip(t("videoExport.fade.fades.tooltip"));

        fadeFolder.add(this, "fadeHoldFrame")
            .name(t("videoExport.fade.holdFrame.label"))
            .tooltip(t("videoExport.fade.holdFrame.tooltip"));

        fadeFolder.add(this, "fadeViewport")
            .name(t("videoExport.fade.viewport.label"))
            .tooltip(t("videoExport.fade.viewport.tooltip"));

        fadeFolder.add({
            renderFade: async () => {
                const videoFilter = await this.promptExportSettings(t("videoExport.fade.render.label"));
                if (videoFilter) this.exportFadeVideo(videoFilter);
            }
        }, "renderFade").asAction("start").name(t("videoExport.fade.render.label"))
            .tooltip(t("videoExport.fade.render.tooltip"));

        return fadeFolder;
    }

    // Render the selected view (the "Render Video View" pick, normally the look view) while
    // crossfading the video overlay in and out on a seconds-based schedule.
    async exportFadeVideo(videoFilter = null) {
        const { ViewMan } = await import("./CViewManager");
        const { Sit } = await import("./Globals");
        const { par } = await import("./par");

        const view = ViewMan.get(this.videoExportView, false);
        if (!view || !view.exportVideo) {
            showError(`Render Fade: no exportable view named "${this.videoExportView}".`);
            return;
        }

        const fadeOverlay = findFadeOverlayView(ViewMan, view);
        if (!fadeOverlay) {
            showError(`Render Fade needs the video overlay that the "Vid Overlay Trans %" slider controls, and "${this.videoExportView}" does not have one. Load a video, and export a view the video is mirrored onto (normally the look view).`);
            return;
        }

        const plan = createFadeExportPlan({
            fps: Sit.fps,
            startWithVideo: this.fadeStartView === "video",
            initialDelay: this.fadeInitialDelay,
            fadeTime: this.fadeTime,
            holdTime: this.fadeHoldTime,
            fades: this.fadeCount,
            holdFrame: this.fadeHoldFrame,
            startFrame: Sit.aFrame,
            endFrame: Sit.bFrame,
            frame: par.frame,
        });

        console.log(`Starting fade export: ${plan.totalFrames} frames, ${plan.totalSeconds.toFixed(2)}s at ${plan.fps} fps, ${this.fadeCount} fade(s) starting on ${this.fadeStartView}, ${plan.holdFrame ? `holding frame ${par.frame}` : `playing ${Sit.aFrame}-${Sit.bFrame}`}, ${this.fadeViewport ? "whole viewport" : this.videoExportView}`);

        // Both compositing passes skip overlays that are not effectively visible, so a fade asked
        // for with the overlay hidden would silently render no fade. Force it visible here - the
        // one place both output paths go through - and put transparency and visibility back after.
        const savedTransparency = fadeOverlay.transparency;
        const savedVisible = fadeOverlay.visible;
        fadeOverlay.setVisibleRaw(true);
        try {
            // Audio is left out either way: the schedule holds one frame or wraps the clip, so
            // there is no source timeline for an audio track to follow.
            if (this.fadeViewport) {
                await this.exportViewportVideo({ plan, fadeOverlay, includeAudio: false, videoFilter });
            } else {
                await view.exportVideo(this.videoFormat, false, this.waitForBackgroundLoading, {
                    plan, fadeOverlay, videoFilter, backgroundLoadingMode: this.backgroundLoadingMode,
                });
            }
        } finally {
            fadeOverlay.transparency = savedTransparency;
            if (fadeOverlay.canvas) fadeOverlay.canvas.style.opacity = savedTransparency;
            fadeOverlay.setVisibleRaw(savedVisible);
        }
    }

    async buildDuplicateFrameSetForExport(videoData, startFrame, endFrame, {sourceOnly = false} = {}) {
        const { ExportProgressWidget } = await import("./utils");
        if (!this.uniqueFramesOnly || !videoData) return null;

        const progress = new ExportProgressWidget("Scanning duplicate video frames...", endFrame - startFrame + 1);
        try {
            const duplicateFrameSet = await scanDuplicateVideoFrames(videoData, startFrame, endFrame, progress, {
                sourceOnly,
                meanAbsDiffThreshold: this.uniqueFrameMeanAbsDiffThreshold,
            });
            if (progress.shouldStop()) {
                console.log("Duplicate frame scan cancelled; exporting all frames");
                return null;
            }
            console.log(`Unique frames only: found ${duplicateFrameSet.size} duplicate frame(s) in ${startFrame}-${endFrame} (mean diff <= ${this.uniqueFrameMeanAbsDiffThreshold})`);
            return duplicateFrameSet;
        } finally {
            progress.remove();
        }
    }

    async exportSourceVideo(videoFilter = null) {
        const { GlobalDateTimeNode, NodeMan, Sit, setRenderOne } = await import("./Globals");
        const { par } = await import("./par");
        const { ExportProgressWidget, getExportPrefix } = await import("./utils");

        const videoView = NodeMan.get("video", false);
        if (!videoView || !videoView.videoData || !videoView.drawAdjustedSourceFrame) {
            alert("No source video available to render.");
            return;
        }

        const videoData = videoView.videoData;
        // In and Out are project frames. Export the part of the clip that plays between them.
        const range = clipRange(videoView, Sit) ?? {start: 0, end: Infinity};
        const firstShown = Math.max(0, Sit.aFrame ?? 0, range.start);
        const lastShown = Math.min(Sit.bFrame ?? Infinity, range.end - 1);
        const startFrame = videoView.streamFrame(firstShown);
        // Video 1 plays at the project rate, so a source frame and the project frame
        // that shows it differ by this fixed number of frames.
        const projectOffset = firstShown - startFrame;
        const lastVideoFrame = Math.max(0, (videoData.frames ?? Sit.frames ?? 1) - 1);
        const endFrame = Math.min(videoView.streamFrame(lastShown), lastVideoFrame);
        if (lastShown < firstShown || endFrame < startFrame) {
            alert("Invalid A-B range for source video render.");
            return;
        }

        const sourceCanvas = document.createElement("canvas");
        await requestSourceFrameForExport(videoData, startFrame, 3000);
        if (!videoView.drawAdjustedSourceFrame(startFrame, sourceCanvas)) {
            alert("Could not render the first source video frame.");
            return;
        }

        const width = sourceCanvas.width;
        const height = sourceCanvas.height;
        const duplicateFrameSet = await this.buildDuplicateFrameSetForExport(videoData, startFrame, endFrame, {sourceOnly: true});
        const plan = createVideoExportFramePlan({
            startFrame,
            endFrame,
            sourceFps: videoData.originalFps || Sit.fps || 30,
            playbackSpeed: par.playbackSpeed ?? 1,
            pingPong: par.pingPong,
            loops: this.videoExportLoops,
            duplicateFrameSet,
        });
        if (plan.totalFrames === 0) {
            alert("Source video render failed: no unique frames found in the A-B range.");
            return;
        }

        const bestFormat = await getBestFormatForResolution(this.videoFormat, width, height);
        if (!bestFormat.formatId) {
            alert(`Source video render failed: ${bestFormat.reason}`);
            return;
        }
        if (bestFormat.fallback) {
            console.log(`${bestFormat.reason}, falling back to ${bestFormat.formatId}`);
        }

        const formatId = bestFormat.formatId;
        const extension = getVideoExtension(formatId);

        let audioBuffer = null;
        let audioStartTime = 0;
        let audioDuration = null;
        let originalFps = plan.fps;
        const canIncludeAudio = this.exportAudio && plan.playbackSpeed === 1 && !plan.pingPong && plan.loops === 1 && plan.skippedDuplicateFrames === 0;
        if (canIncludeAudio && videoData.audioHandler && videoData.audioHandler.decodingComplete) {
            audioBuffer = videoData.audioHandler.getAudioBufferForExport();
            originalFps = videoData.audioHandler.originalFps || plan.fps;
            audioStartTime = startFrame / originalFps;
            audioDuration = plan.totalFrames / plan.fps;
        } else if (this.exportAudio && !canIncludeAudio) {
            console.log("Audio export skipped: playback speed, A-B pingpong, loops, or unique-frame export would desync from source audio");
        }

        const speedInfo = getVideoExportSpeedInfo(plan);
        console.log(`Starting source video render (${formatId}): ${plan.totalFrames} output frames from ${plan.totalSourceFrames} source (${startFrame}-${endFrame}) at ${plan.fps} fps${speedInfo}, ${width}x${height}`);

        const savedFrame = par.frame;
        const savedPaused = par.paused;
        par.paused = true;

        const progress = new ExportProgressWidget("Rendering source video...", plan.totalFrames);
        const videoStartDate = GlobalDateTimeNode ? GlobalDateTimeNode.frameToDate(firstShown) : null;

        try {
            const exporter = await createVideoExporter(formatId, {
                width,
                height,
                fps: plan.fps,
                bitrate: 10_000_000,
                keyFrameInterval: Math.max(1, Math.round(plan.fps)),
                misbSourceVideo: true,
                videoFilter,
                videoStartDate,
                audioBuffer,
                audioStartTime,
                audioDuration,
                originalFps,
                hardwareAcceleration: bestFormat.hardwareAcceleration,
            });

            await exporter.initialize();

            for (let i = 0; i < plan.totalFrames; i++) {
                if (progress.shouldStop()) break;

                const frame = plan.frameAt(i);
                const projectFrame = frame + projectOffset;
                par.frame = projectFrame;
                if (GlobalDateTimeNode) GlobalDateTimeNode.update(projectFrame);
                await requestSourceFrameForExport(videoData, frame);

                if (videoView.drawAdjustedSourceFrame(frame, sourceCanvas)) {
                    // Composite annotations on top, at original-video resolution.
                    const annotateOverlay = NodeMan.get("annotateOverlay", false);
                    if (annotateOverlay?.renderToVideoCanvas) {
                        annotateOverlay.renderToVideoCanvas(sourceCanvas, projectFrame);
                    }
                    await exporter.addFrame(sourceCanvas, i);
                }

                if (i % 10 === 0 || i === plan.totalFrames - 1) {
                    progress.update(i + 1);
                    await yieldToBrowser();
                }
            }

            if (progress.shouldSave()) {
                const blob = await exporter.finalize(
                    (current, total) => progress.setFinalizeProgress(current, total),
                    (status) => progress.setStatus(status)
                );

                const filename = `${getExportPrefix()}_source${getVideoExportSpeedSuffix(plan)}${videoFilterFilenameSuffix(videoFilter)}_${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.${extension}`;
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = filename;
                a.click();
                URL.revokeObjectURL(url);

                console.log(`Source video render complete: ${filename}`);
            } else {
                console.log("Source video render aborted by user");
            }
        } catch (e) {
            console.error("Source video render failed:", e);
            alert("Source video render failed: " + e.message);
        } finally {
            progress.remove();
            par.frame = savedFrame;
            par.paused = savedPaused;
            setRenderOne(true);
        }
    }

    async exportVideoFrame(format = "png") {
        const { NodeMan } = await import("./Globals");
        const { par } = await import("./par");
        const { saveAs } = await import("file-saver");
        const { getExportPrefix } = await import("./utils");

        const videoView = NodeMan.get("video", false);
        if (!videoView || !videoView.canvas) {
            alert("No video view available to export.");
            return;
        }

        const frame = Math.floor(par.frame);
        const isJpg = format === "jpg" || format === "jpeg";
        const extension = isJpg ? "jpg" : "png";
        const mimeType = isJpg ? "image/jpeg" : "image/png";
        const quality = isJpg ? 0.92 : undefined;
        const fileName = `${getExportPrefix()}_frame_${String(frame).padStart(5, "0")}.${extension}`;

        // Composite the video canvas with the annotation overlay (if any) so
        // exported frames match what the user sees on screen.
        const annotateOverlay = NodeMan.get("annotateOverlay", false);
        // The size check guards against a 0-sized overlay canvas (parent video view
        // hidden / never laid out) — drawImage throws InvalidStateError on those.
        if (annotateOverlay?.show && annotateOverlay?.canvas && annotateOverlay?.strokes?.length
            && annotateOverlay.canvas.width > 0 && annotateOverlay.canvas.height > 0) {
            const composite = document.createElement("canvas");
            composite.width = videoView.canvas.width;
            composite.height = videoView.canvas.height;
            const cctx = composite.getContext("2d");
            cctx.drawImage(videoView.canvas, 0, 0);
            cctx.drawImage(annotateOverlay.canvas, 0, 0,
                composite.width, composite.height);
            composite.toBlob((blob) => {
                if (blob) saveAs(blob, fileName);
            }, mimeType, quality);
            return;
        }
        videoView.canvas.toBlob((blob) => {
            if (blob) {
                saveAs(blob, fileName);
            }
        }, mimeType, quality);
    }

    // options.download=false runs the export programmatically (e.g. from the regression
    // harness): the encoded blob is returned as {filename, size, totalFrames} instead of
    // being downloaded, and errors are rethrown instead of shown in an alert().
    // options.plan supplies a pre-built frame plan (Render Fade) instead of the A-B one, and
    // options.fadeOverlay is the video overlay whose opacity that plan animates.
    // A plan can also have (Render Widening Video uses all three):
    //   prepareFrame(index)  awaited before each output frame is rendered
    //   footer               {height, draw(ctx, width, height)}: a strip below the views, in
    //                        CSS pixels, drawn with the origin at its top left corner
    //   progressLabel        the title of the progress box
    async exportViewportVideo({ download = true, plan: injectedPlan = null, fadeOverlay = null, includeAudio = null,
        videoFilter = null, viewId = null } = {}) {
        const { ViewMan } = await import("./CViewManager");
        const { GlobalDateTimeNode, NodeMan, Sit } = await import("./Globals");
        const { par } = await import("./par");
        const { beginVideoCapture, drawCaptureView, prepareCaptureFrame } = await import("./VideoCaptureFrame");
        const { updateSize } = await import("./JetStuff");
        const { ExportProgressWidget, drawVideoWatermark } = await import("./utils");
        const { drawAttributionOnCanvas } = await import("./AttributionOverlay");
        const { getMotionAnalysisOverlays } = await import("./CMotionAnalysisUI");
        const { getPointTrackOverlays } = await import("./CObjectTracking");
        const { CNodeView3D } = await import("./nodes/CNodeView3D");
        const {createVideoFormatExportLayer} = await import("./videoFilters/VideoFormatLayer");

        const startFrame = Sit.aFrame;
        const endFrame = Sit.bFrame;

        // Don't size the encoder until the viewport layout has settled (fullscreen
        // transition / menu-bar hide may still be animating when we get here).
        await waitForStableViewportLayout(ViewMan, updateSize);

        const exportView = viewId === null ? null : ViewMan.get(viewId);
        const originX = exportView?.leftPx ?? 0;
        const originY = exportView?.topPx ?? ViewMan.topPx;
        const scale = this.retinaExport ? (window.devicePixelRatio || 1) : 1;
        const footer = injectedPlan?.footer ?? null;
        const viewsHeight = exportView?.heightPx ?? ViewMan.heightPx;
        const width = Math.round((exportView?.widthPx ?? ViewMan.widthPx) * scale);
        const height = Math.round((viewsHeight + (footer?.height ?? 0)) * scale);
        const includesView = view => !exportView || view === exportView || view.overlayView === exportView
            || view.in?.relativeTo === exportView;
        let plan = injectedPlan;
        if (!plan) {
            const duplicateFrameSet = await this.buildDuplicateFrameSetForExport(findFirstVideoData(NodeMan), startFrame, endFrame);
            plan = createVideoExportFramePlan({
                startFrame,
                endFrame,
                gaps: playbackVideoGaps(NodeMan, Sit, par),
                sourceFps: Sit.fps,
                playbackSpeed: par.playbackSpeed ?? 1,
                pingPong: par.pingPong,
                loops: this.videoExportLoops,
                duplicateFrameSet,
            });
        }
        // Drives the fade overlay's opacity - the same 0-1 the Vid Overlay Trans slider writes,
        // which drawOverlay() below reads back when compositing. canvas.style.opacity is kept in
        // step only so the on-screen viewport fades along with the render.
        const setOverlayAlpha = (alpha) => {
            if (!fadeOverlay) return;
            fadeOverlay.transparency = alpha;
            if (fadeOverlay.canvas) fadeOverlay.canvas.style.opacity = alpha;
        };
        const fading = !!(fadeOverlay && plan.alphaAt);
        if (plan.totalFrames === 0) {
            const msg = "Video export failed: no unique frames found in the A-B range.";
            if (!download) throw new Error(msg);
            alert(msg);
            return;
        }

        const bestFormat = await getBestFormatForResolution(this.videoFormat, width, height);
        if (!bestFormat.formatId) {
            const msg = `Video export failed: ${bestFormat.reason}`;
            if (!download) throw new Error(msg);
            alert(msg);
            return;
        }
        if (bestFormat.fallback) {
            console.log(`${bestFormat.reason}, falling back to ${bestFormat.formatId}`);
        }

        const formatId = bestFormat.formatId;
        const extension = getVideoExtension(formatId);

        const speedInfo = getVideoExportSpeedInfo(plan);
        console.log(`Starting viewport video export (${formatId}): ${plan.totalFrames} output frames from ${plan.totalSourceFrames} source (${startFrame}-${endFrame}) at ${plan.fps} fps${speedInfo}, ${width}x${height} (scale: ${scale}x)`);

        const progress = new ExportProgressWidget(plan.progressLabel
            ?? (fading ? 'Exporting viewport fade...' : 'Exporting viewport video...'), plan.totalFrames);
        const settleFrame = this.waitForBackgroundLoading
            ? createVideoFrameSettler(this.backgroundLoadingMode, progress) : null;
        let exportResult = null;

        const compositeCanvas = document.createElement('canvas');
        compositeCanvas.width = width;
        compositeCanvas.height = height;
        const compositeCtx = compositeCanvas.getContext('2d');

        const videoStartDate = GlobalDateTimeNode ? GlobalDateTimeNode.frameToDate(startFrame) : null;

        let audioBuffer = null;
        let audioStartTime = 0;
        let audioDuration = null;
        let originalFps = plan.fps;

        const wantAudio = includeAudio ?? this.exportAudio;
        const canIncludeAudio = wantAudio && plan.playbackSpeed === 1 && !plan.pingPong && plan.loops === 1 && plan.skippedDuplicateFrames === 0;
        const timedClips = canIncludeAudio ? timedAudio(
            exportView?.videoData ? [exportView] : [NodeMan.get("video", false), NodeMan.get("video2", false)],
            Sit, startFrame, plan.totalFrames / plan.fps, plan.gaps
        ) : null;
        if (canIncludeAudio && !timedClips) {
            for (const entry of Object.values(NodeMan.list)) {
                const node = entry.data;
                if (node.videoData && node.videoData.audioHandler &&
                    node.videoData.audioHandler.decodingComplete) {
                    const exportAudioBuffer = node.videoData.audioHandler.getAudioBufferForExport();
                    if (exportAudioBuffer) {
                        audioBuffer = exportAudioBuffer;
                        originalFps = node.videoData.audioHandler.originalFps || plan.fps;
                        audioStartTime = startFrame / originalFps;
                        audioDuration = plan.totalFrames / plan.fps;
                        console.log(`Found audio: ${audioBuffer.duration.toFixed(2)}s, using ${audioDuration.toFixed(2)}s from ${audioStartTime.toFixed(2)}s`);
                        break;
                    }
                }
            }
        } else if (wantAudio && !canIncludeAudio) {
            console.log("Audio export skipped: playback speed, A-B pingpong, loops, or unique-frame export would desync from video");
        }

        let formatLayer = null;
        let singleCapture = null;
        let endCapture, exporter;
        try {
            endCapture = beginVideoCapture();
            if (exportView) {
                const {createSingleViewCapture} = await import("./SingleViewCapture");
                singleCapture = await createSingleViewCapture(exportView, {width, height, fps: plan.fps});
            }
            const host = ViewMan.get("lookView", false);
            if (!singleCapture && host?.widthPx > 0 && host?.heightPx > 0 && includesView(host)) {
                formatLayer = await createVideoFormatExportLayer(host, {
                    width: Math.max(2, Math.round(host.widthPx * scale / 2) * 2),
                    height: Math.max(2, Math.round(host.heightPx * scale / 2) * 2),
                    fps: plan.fps,
                });
            }
            exporter = await createVideoExporter(formatId, {
                width,
                height,
                fps: plan.fps,
                bitrate: 8_000_000 * scale * scale,
                keyFrameInterval: 30,
                videoFilter,
                misbView: exportView,
                misbSourceVideo: !!exportView?.videoData,
                videoStartDate,
                audioChunks: timedClips?.chunks,
                audioBuffer,
                audioStartTime,
                audioDuration,
                originalFps,
                hardwareAcceleration: bestFormat.hardwareAcceleration,
            });

            await exporter.initialize();

            const visible3DViewIds = [];
            const renderCompositeFrame = async (frame, mayRepeat = true, settler = null) => {
                if (singleCapture) {
                    await singleCapture.render(frame, settler);
                    return;
                }
                // The warm-up established which cameras contribute to this layout.
                await prepareCaptureFrame(frame, settler, visible3DViewIds);

                compositeCtx.fillStyle = '#000000';
                compositeCtx.fillRect(0, 0, width, height);

                const nonOverlays = [];
                const overlays = [];

                visible3DViewIds.length = 0;
                ViewMan.updateZOrder();
                ViewMan.computeEffectiveVisibility();

                ViewMan.iterate((id, view) => {
                    if (view._effectivelyVisible && includesView(view)) {
                        if (view.overlayView) {
                            // An overlay composites onto its parent's rectangle. A
                            // separateVisibility overlay (e.g. annotateOverlay) can be
                            // "visible" while its parent view is hidden — its canvas sits
                            // inside the parent's display:none div, laid out at 0x0 — so
                            // it is not on screen and must not be drawn.
                            if (view.overlayView._effectivelyVisible) {
                                overlays.push(view);
                            }
                        } else {
                            nonOverlays.push(view);
                            if (view instanceof CNodeView3D) {
                                visible3DViewIds.push(id);
                            }
                        }
                    }
                });

                // Composite in the on-screen stacking order: updateZOrder assigns
                // zIndex per view (alwaysOnTop / scriptZ / larger-area-lower), so
                // draw bottom-up by zIndex rather than ViewMan insertion order —
                // otherwise a fullscreen view registered after its insets paints
                // over them in the export while sitting below them on screen.
                nonOverlays.sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

                const drawOverlay = (view) => {
                    const alpha = view.transparency !== undefined ? view.transparency : 1;
                    if (alpha <= 0) return;
                    if (view.canvas && (view.canvas.style.display === "none" || view.canvas.style.visibility === "hidden")) {
                        // Hidden overlay canvases can retain stale pixels if they were previously shown.
                        // Skip drawing them to match on-screen presentation.
                        return;
                    }

                    if (view.canvas) {
                        const ctx = view.canvas.getContext('2d');
                        ctx.clearRect(0, 0, view.canvas.width, view.canvas.height);
                    }
                    drawCaptureView(view, frame);
                    // Skip 0-sized canvases (drawImage throws InvalidStateError on them).
                    if (view.canvas && view.canvas.width > 0 && view.canvas.height > 0) {
                        const parentView = view.overlayView;
                        const x = (parentView.leftPx - originX) * scale;
                        const y = (parentView.topPx - originY) * scale;
                        compositeCtx.globalAlpha = alpha;
                        compositeCtx.drawImage(view.canvas, x, y, parentView.widthPx * scale, parentView.heightPx * scale);
                        compositeCtx.globalAlpha = 1;
                    }
                };

                for (const view of nonOverlays) {
                    // Fades and widening can animate the overlays on a still scene.
                    drawCaptureView(view, frame, {viewportVideo: !fading && !plan.prepareFrame, mayRepeat});
                    if (view.renderer) {
                        view.renderer.getContext().finish();
                    }
                    // drawImage throws InvalidStateError on a 0-sized source canvas,
                    // which can happen for a view that has not been laid out yet.
                    if (view.canvas && view.canvas.width > 0 && view.canvas.height > 0) {
                        // Here the composite is in div space, so it is the 3D canvas that has to
                        // go into its letterboxed sub-rect - the mirror image of the single-view
                        // export, where the composite is the canvas and the overlays move. Either
                        // way the sim and the video overlay must land in the same rectangle.
                        const rect = getCanvasDisplayRect(view);
                        const x = (view.leftPx + rect.x - originX) * scale;
                        const y = (view.topPx + rect.y - originY) * scale;
                        compositeCtx.drawImage(view.canvas, x, y, rect.width * scale, rect.height * scale);
                    }
                    // An overlay canvas lives inside its parent's div, so on screen it
                    // stacks with the parent — draw each parent's overlays before the
                    // next (higher) view, not after all views.
                    for (const overlay of overlays) {
                        if (overlay.overlayView === view) {
                            drawOverlay(overlay);
                        }
                    }
                    // The Point Track overlay is a canvas in this view's div, above the
                    // view's overlays. view.renderCanvas() above has just redrawn it.
                    for (const pointTrack of getPointTrackOverlays()) {
                        if (pointTrack.view === view && pointTrack.canvas.width > 0 && pointTrack.canvas.height > 0) {
                            compositeCtx.drawImage(pointTrack.canvas, (view.leftPx - originX) * scale, (view.topPx - originY) * scale,
                                view.widthPx * scale, view.heightPx * scale);
                        }
                    }
                }

                formatLayer?.capture(nonOverlays.flatMap(view =>
                    [view, ...overlays.filter(overlay => overlay.overlayView === view)]));
            };

            const finishCompositeFrame = () => {
                if (singleCapture) {
                    compositeCtx.drawImage(singleCapture.finish(), 0, 0);
                    return;
                }
                if (formatLayer) {
                    const host = formatLayer.host;
                    formatLayer.draw(compositeCtx, (host.leftPx - originX) * scale, (host.topPx - originY) * scale,
                        host.widthPx * scale, host.heightPx * scale);
                }
                const motionOverlays = getMotionAnalysisOverlays();
                if (motionOverlays?.videoView && includesView(motionOverlays.videoView)) {
                    const vv = motionOverlays.videoView;
                    const x = (vv.leftPx - originX) * scale;
                    const y = (vv.topPx - originY) * scale;
                    if (motionOverlays.overlay) {
                        compositeCtx.drawImage(motionOverlays.overlay, x, y, vv.widthPx * scale, vv.heightPx * scale);
                    }
                    if (motionOverlays.graphCanvas) {
                        const gw = 200 * scale;
                        const gh = 80 * scale;
                        const gx = x + vv.widthPx * scale - gw - 10 * scale;
                        const gy = y + vv.heightPx * scale - gh - 10 * scale;
                        compositeCtx.drawImage(motionOverlays.graphCanvas, gx, gy, gw, gh);
                    }
                }

                drawVideoWatermark(compositeCtx, width);
                // The attribution goes at the bottom of the views, above a footer.
                drawAttributionOnCanvas(compositeCtx, width, Math.round(viewsHeight * scale));
                if (footer) {
                    compositeCtx.save();
                    compositeCtx.translate(0, viewsHeight * scale);
                    compositeCtx.scale(scale, scale);
                    footer.draw(compositeCtx, width / scale, footer.height);
                    compositeCtx.restore();
                }
            };

            // Defensive warm-up: render the first output frame a few times before
            // encoding anything. Per-view state that only settles during a render
            // (camera aspect from a fresh layout, matchVideoAspect FOV adjustments,
            // letterboxing) can lag a render behind a viewport change, which showed
            // up as a first frame at the wrong zoom/aspect that jumped on frame 2.
            if (fading) setOverlayAlpha(plan.alphaAt(0));
            await plan.prepareFrame?.(0);
            for (let w = 0; w < 3 && !progress.shouldStop(); w++) {
                await renderCompositeFrame(plan.frameAt(0));
            }

            for (let i = 0; i < plan.totalFrames; i++) {
                if (progress.shouldStop()) break;

                const frame = plan.frameAt(i);
                // Set before rendering: drawOverlay() reads transparency as it composites, so a
                // settle re-render of the same output frame reuses the same alpha.
                if (fading) setOverlayAlpha(plan.alphaAt(i));
                await plan.prepareFrame?.(i);
                // A normal advancing movie needs no paused-scene snapshot. Keep
                // it for warm-up, settling and plans that repeat a source frame.
                const mayRepeat = i === 0 || !!settleFrame || plan.gaps?.length > 0 ||
                    plan.totalSourceFrames === 1;
                await renderCompositeFrame(frame, mayRepeat, settleFrame);
                if (settleFrame) {
                    await settleFrame.wait({
                        frame,
                        viewIds: exportView ? [exportView.id] : visible3DViewIds,
                        renderFrame: () => renderCompositeFrame(frame),
                        logPrefix: "Viewport video export",
                    });
                    if (progress.shouldStop()) break;
                }

                finishCompositeFrame();
                drawVideoGapNotice(compositeCanvas, plan, frame, Sit.fps);
                await exporter.addFrame(compositeCanvas, frame);

                if (settleFrame || i % 10 === 0) {
                    progress.update(i + 1);
                    await yieldToBrowser();
                }
            }

            // Enough can be pressed while the first frame is still loading.
            // Only finalize if there is a video to save.
            if (progress.shouldSave() && exporter.getFrameCount() > 0) {
                const blob = await exporter.finalize(
                    (current, total) => progress.setFinalizeProgress(current, total),
                    (status) => progress.setStatus(status)
                );

                const { getExportPrefix } = await import("./utils");
                const filename = `${getExportPrefix()}_${exportView?.id ?? "viewport"}${getVideoExportSpeedSuffix(plan)}${videoFilterFilenameSuffix(videoFilter)}_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${extension}`;
                exportResult = { filename, size: blob.size, totalFrames: exporter.getFrameCount() };
                if (download) {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    a.click();
                    URL.revokeObjectURL(url);
                }

                console.log(`Viewport video export complete: ${filename}`);
            } else {
                console.log('Viewport video export aborted by user');
            }

        } catch (e) {
            console.error('Export failed:', e);
            if (!download) throw e;
            alert('Viewport video export failed: ' + e.message);
        } finally {
            endCapture?.();
            formatLayer?.dispose();
            singleCapture?.dispose();
            progress.remove();
            await exporter?.dispose();
        }
        return exportResult;
    }

    async exportFullscreenViewportVideo(videoFilter = null) {
        const { Globals } = await import("./Globals");
        const { openFullscreen, closeFullscreen } = await import("./utils");
        const { updateSize } = await import("./JetStuff");

        const uiWasVisible = !Globals.menuBar._hidden;
        try {
            if (uiWasVisible) {
                Globals.menuBar.toggleVisiblity();
            }
            openFullscreen();
            await new Promise(resolve => {
                const handler = () => {
                    document.removeEventListener('fullscreenchange', handler);
                    document.removeEventListener('webkitfullscreenchange', handler);
                    updateSize(true);
                    setTimeout(resolve, 100);
                };
                document.addEventListener('fullscreenchange', handler);
                document.addEventListener('webkitfullscreenchange', handler);
            });
            await this.exportViewportVideo({videoFilter});
        } finally {
            closeFullscreen();
            if (uiWasVisible) {
                Globals.menuBar.toggleVisiblity();
            }
        }
    }

    async exportWindowVideo(videoFilter = null) {
        const { GlobalDateTimeNode, NodeMan, Sit, setRenderOne, guiMenus } = await import("./Globals");
        const { par } = await import("./par");
        const { drawVideoWatermark, getDocumentTitle } = await import("./utils");
        const { drawAttributionOnCanvas } = await import("./AttributionOverlay");

        if (this.renderVideoFolder) {
            this.renderVideoFolder.close();
        }

        const viewMenu = guiMenus.view;
        const viewMenuWasOpen = viewMenu && !viewMenu._closed;
        if (viewMenuWasOpen && viewMenu.mode !== "SIDEBAR_LEFT" && viewMenu.mode !== "SIDEBAR_RIGHT") {
            viewMenu.close();
        }

        let displayStream;
        try {
            displayStream = await navigator.mediaDevices.getDisplayMedia({
                video: { frameRate: { max: 60 } },
                preferCurrentTab: true,
            });
        } catch (e) {
            console.error('getDisplayMedia failed:', e);
            alert('Window recording cancelled or not supported: ' + e.message);
            return;
        }

        const videoTrack = displayStream.getVideoTracks()[0];
        const trackSettings = videoTrack.getSettings();
        const captureWidth = trackSettings.width;
        const captureHeight = trackSettings.height;

        const videoEl = document.createElement('video');
        videoEl.srcObject = displayStream;
        videoEl.muted = true;
        videoEl.playsInline = true;
        await videoEl.play();

        await new Promise(r => setTimeout(r, 200));

        const startFrame = Sit.aFrame;
        const endFrame = Sit.bFrame;
        const duplicateFrameSet = await this.buildDuplicateFrameSetForExport(findFirstVideoData(NodeMan), startFrame, endFrame);
        const plan = createVideoExportFramePlan({
            startFrame,
            endFrame,
            gaps: playbackVideoGaps(NodeMan, Sit, par),
            sourceFps: Sit.fps,
            playbackSpeed: par.playbackSpeed ?? 1,
            pingPong: par.pingPong,
            loops: this.videoExportLoops,
            duplicateFrameSet,
        });

        const width = Math.ceil(captureWidth / 2) * 2;
        const height = Math.ceil(captureHeight / 2) * 2;

        const bestFormat = await getBestFormatForResolution(this.videoFormat, width, height);
        if (!bestFormat.formatId) {
            displayStream.getTracks().forEach(t => t.stop());
            alert(`Video export failed: ${bestFormat.reason}`);
            return;
        }
        if (plan.totalFrames === 0) {
            displayStream.getTracks().forEach(t => t.stop());
            alert("Video export failed: no unique frames found in the A-B range.");
            return;
        }
        if (bestFormat.fallback) {
            console.log(`${bestFormat.reason}, falling back to ${bestFormat.formatId}`);
        }

        const formatId = bestFormat.formatId;
        const extension = getVideoExtension(formatId);

        const winSpeedInfo = getVideoExportSpeedInfo(plan);
        console.log(`Starting window video export (${formatId}): ${plan.totalFrames} output frames from ${plan.totalSourceFrames} source (${startFrame}-${endFrame}) at ${plan.fps} fps${winSpeedInfo}, ${width}x${height}`);

        const savedFrame = par.frame;
        const savedPaused = par.paused;
        const savedTitle = document.title;
        par.paused = true;

        let stopEarly = false;
        let abortExport = false;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') { abortExport = true; }
            if (e.key === 'Enter') { stopEarly = true; }
        };
        document.addEventListener('keydown', onKeyDown);

        const captureCanvas = document.createElement('canvas');
        captureCanvas.width = width;
        captureCanvas.height = height;
        const captureCtx = captureCanvas.getContext('2d');

        const videoStartDate = GlobalDateTimeNode ? GlobalDateTimeNode.frameToDate(startFrame) : null;

        let audioBuffer = null;
        let audioStartTime = 0;
        let audioDuration = null;
        let originalFps = plan.fps;

        const canIncludeAudio = this.exportAudio && plan.playbackSpeed === 1 && !plan.pingPong && plan.loops === 1 && plan.skippedDuplicateFrames === 0;
        const timedClips = canIncludeAudio ? timedAudio(
            [NodeMan.get("video", false), NodeMan.get("video2", false)], Sit, startFrame, plan.totalFrames / plan.fps, plan.gaps
        ) : null;
        if (canIncludeAudio && !timedClips) {
            for (const entry of Object.values(NodeMan.list)) {
                const node = entry.data;
                if (node.videoData && node.videoData.audioHandler &&
                    node.videoData.audioHandler.decodingComplete) {
                    const exportAudioBuffer = node.videoData.audioHandler.getAudioBufferForExport();
                    if (exportAudioBuffer) {
                        audioBuffer = exportAudioBuffer;
                        originalFps = node.videoData.audioHandler.originalFps || plan.fps;
                        audioStartTime = startFrame / originalFps;
                        audioDuration = plan.totalFrames / plan.fps;
                        break;
                    }
                }
            }
        } else if (this.exportAudio && !canIncludeAudio) {
            console.log("Audio export skipped: playback speed, A-B pingpong, loops, or unique-frame export would desync from video");
        }

        const waitForPaint = () => new Promise(resolve => {
            requestAnimationFrame(() => {
                requestAnimationFrame(resolve);
            });
        });

        try {
            const exporter = await createVideoExporter(formatId, {
                width,
                height,
                fps: plan.fps,
                bitrate: 8_000_000,
                keyFrameInterval: 30,
                videoFilter,
                videoStartDate,
                audioChunks: timedClips?.chunks,
                audioBuffer,
                audioStartTime,
                audioDuration,
                originalFps,
                hardwareAcceleration: bestFormat.hardwareAcceleration,
            });

            await exporter.initialize();

            for (let i = 0; i < plan.totalFrames; i++) {
                if (stopEarly || abortExport) break;
                if (videoTrack.readyState !== 'live') {
                    console.warn('Display capture stream ended');
                    break;
                }

                const frame = plan.frameAt(i);
                par.frame = frame;
                if (GlobalDateTimeNode) GlobalDateTimeNode.update(frame);

                for (const entry of Object.values(NodeMan.list)) {
                    const node = entry.data;
                    if (node.videoData) await waitForClipFrame(node, frame);
                }

                const renderWindowFrame = async () => {
                    setRenderOne(true);
                    await waitForPaint();
                };

                await renderWindowFrame();
                if (this.waitForBackgroundLoading) {
                    // Same settling gate as viewport export, but for captured browser-window frames.
                    await waitForExportFrameSettled({
                        frame,
                        renderFrame: renderWindowFrame,
                        logPrefix: "Window video export",
                        video: {progress: {shouldStop: () => stopEarly || abortExport}},
                    });
                    if (stopEarly || abortExport) break;
                }

                captureCtx.fillStyle = '#000000';
                captureCtx.fillRect(0, 0, width, height);
                captureCtx.drawImage(videoEl, 0, 0, width, height);

                drawVideoWatermark(captureCtx, width);
                drawAttributionOnCanvas(captureCtx, width, height);
                drawVideoGapNotice(captureCanvas, plan, frame, Sit.fps);

                await exporter.addFrame(captureCanvas, frame);

                if (i % 10 === 0) {
                    document.title = getDocumentTitle(`Recording ${i + 1}/${plan.totalFrames} [Enter=save, Esc=abort]`);
                    await yieldToBrowser();
                }
            }

            if (!abortExport && exporter.getFrameCount() > 0) {
                document.title = getDocumentTitle('Finalizing video...');
                const blob = await exporter.finalize(
                    null,
                    (status) => { document.title = getDocumentTitle(status); }
                );

                const { getExportPrefix } = await import("./utils");
                const filename = `${getExportPrefix()}_window${getVideoExportSpeedSuffix(plan)}${videoFilterFilenameSuffix(videoFilter)}_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${extension}`;
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                a.click();
                URL.revokeObjectURL(url);

                console.log(`Window video export complete: ${filename}`);
            } else {
                console.log('Window video export aborted by user');
            }

        } catch (e) {
            console.error('Export failed:', e);
            alert('Window video export failed: ' + e.message);
        } finally {
            document.removeEventListener('keydown', onKeyDown);
            document.title = savedTitle;
            displayStream.getTracks().forEach(t => t.stop());
            videoEl.srcObject = null;
            par.frame = savedFrame;
            par.paused = savedPaused;
            setRenderOne(true);
        }
    }
}
