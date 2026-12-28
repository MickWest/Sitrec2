import {ViewMan} from "./CViewManager";
import {Globals, NodeMan, setRenderOne, Sit} from "./Globals";
import {par} from "./par";
import {createSingleViewCapture} from "./SingleViewCapture";
import {createViewportCapture, viewportCaptureLayout} from "./ViewportCapture";
import {drawCaptureView, prepareCaptureFrame} from "./VideoCaptureFrame";
import {waitForExportFrameSettled} from "./ExportFrameSettler";
import {audioChoices} from "./ExportAudio";
import {playbackVideoGaps} from "./VideoTiming";
import {parseRenderScript, scriptRenderPlan} from "./scriptedVideo/ScriptRenderer";
import {
    createVideoExportFramePlan, drawSourceVideoFrame, drawVideoGapNotice, fadePlanForSettings,
    findFadeOverlayView, scriptRenderOptions, sourceExportRange, videoFrameCanvas,
} from "./VideoExporter";

// A render preview owns a temporary playhead and a draft of the export options.
// The encoder receives the same target, plan parameters and view as the preview.
export class RenderPreview {
    constructor(options, {viewId, target = "viewport", fixed = false}) {
        if (Globals.capturingVideo || Globals.scriptedVideoRendering || par.playbackLocked) {
            throw new Error("Another render or analysis is controlling playback.");
        }
        this.options = options;
        this.audioSources = audioChoices(NodeMan);
        this.fixed = fixed;
        this.script = !fixed && Globals.scriptedVideo;
        if (this.script) {
            this.scriptOptions = scriptRenderOptions(this.script);
            this.scriptTime = this.script._currentT < this.script.totalDuration ? this.script._currentT : 0;
        }
        this.video = NodeMan.get("video", false);
        this.source = this.video?.videoData && this.video.drawAdjustedSourceFrame
            ? sourceExportRange(this.video, Sit) : null;
        // Enumerate at open time. Additional Look views are created after menu setup.
        this.views = [];
        ViewMan.iterate((id, view) => {
            const videoView = view.drawAdjustedSourceFrame && (view.videoData || id === viewId);
            if (!view.overlayView && view.canvas && (view.exportVideo || videoView)) {
                this.views.push(view);
            }
        });
        this.fadeViews = this.views.filter(view => view.exportVideo && findFadeOverlayView(ViewMan, view));
        this.viewId = this.views.find(v => v.id === viewId)?.id ?? this.views[0]?.id;
        this.saved = {frame: par.frame, time: par.time, paused: par.paused};
        this.liveIndicator = Globals.showFrameSkipIndicator;
        this.frame = Math.floor(par.frame);
        this.output = "video";
        this.setTarget(target);
        par.paused = true;
    }

    get view() { return ViewMan.get(this.viewId, false); }
    get photorealistic() { return this.target === "script" && this.scriptOptions?.photorealistic === true; }
    get wholeViewport() {
        return ["viewport", "fullscreen", "browser"].includes(this.target)
            || (this.target === "fade" && this.options.fadeViewport);
    }

    unavailable(target) {
        switch (target) {
            case "script": return !this.script && "Scripting is unavailable.";
            case "single": return !this.views.length && "No view is available.";
            case "source": return !this.source && "Load a source video that overlaps the In/Out range.";
            case "frame": return !this.video?.videoData && "Load a video to save its displayed frame.";
            case "fade": return (!this.video?.videoData || !this.fadeViews.length) && "Load a video with an overlay on a Look view.";
            case "panorama": return !ViewMan.get("lookView", false) && "A Look view is required.";
        }
        return false;
    }

    setOutput(output) {
        this.output = output;
        if (output === "image" && this.target === "source") this.setTarget("frame");
        else if (output === "video" && this.target === "frame") this.setTarget("source");
        else this.setTarget(["single", "viewport"].includes(this.target) ? this.target : "viewport");
    }

    setTarget(target) {
        if (this.target === "script" && target !== "script") {
            this.scriptTime = this.index / this.plan.fps;
            this.frame = this.sceneFrame;
        }
        if (target === "script" && this.target !== "script") this.sceneFrame = this.frame;
        if (target === "fade" && this.target !== target) {
            this.fadeFrame = this.frame;
            if (!this.fadeViews.includes(this.view)) this.viewId = this.fadeViews[0]?.id;
        }
        this.target = target;
        this.replan();
    }

    replan() {
        const {target, options} = this;
        this.offset = 0;
        if (target === "script" && this.script) {
            this.plan = scriptRenderPlan(this.script, Object.freeze({...this.scriptOptions}));
            this.seek(Math.round((this.scriptTime || 0) * this.plan.fps));
            return;
        }
        if (target === "fade") {
            this.plan = fadePlanForSettings(options, Sit, this.fadeFrame);
            this.seek(0);
            return;
        }
        const source = target === "source" ? this.source : null;
        const still = this.output === "image" && target !== "panorama";
        const fps = (source && this.video.videoData.originalFps) || Sit.fps || 30;
        this.offset = source?.projectOffset ?? 0;
        this.plan = createVideoExportFramePlan({
            startFrame: source?.startFrame ?? (still ? 0 : Sit.aFrame ?? 0),
            endFrame: source?.endFrame ?? (still ? Sit.frames - 1 : Sit.bFrame ?? Sit.frames - 1),
            gaps: source || still ? [] : playbackVideoGaps(NodeMan, Sit, par),
            sourceFps: fps, playbackSpeed: still ? 1 : par.playbackSpeed,
            pingPong: !still && par.pingPong, loops: still ? 1 : options.videoExportLoops,
        });
        // Keep the exact current frame for a still, including a frame outside
        // the movie range. Playback and scrubbing follow the output sequence.
        const relative = this.frame - this.offset;
        const position = this.plan.sourceFrames.indexOf(relative);
        this.index = Math.min(this.plan.totalFrames - 1, Math.max(0,
            Math.round((position < 0 ? relative - this.plan.startFrame : position) / this.plan.frameStep)));
        if (source) this.seek(this.index);
    }

    seek(index) {
        this.index = Math.max(0, Math.min(this.plan.totalFrames - 1, Math.round(index)));
        this.frame = this.plan.frameAt(this.index) + this.offset;
    }

    // New terrain can arrive even when paused. A sitch that was still loading
    // at open may also finish restoring its saved playhead.
    poll() {
        if (this.target !== "script" && this.lastFrame !== undefined && par.frame !== this.lastFrame) {
            this.saved.frame = par.frame;
            this.saved.time = par.time;
            this.frame = Math.floor(par.frame);
            this.replan();
            return true;
        }
        const previous = this.loading;
        this.loading = this.tilesPending();
        return previous || this.loading;
    }

    tilesPending() {
        if (!this.viewIds?.length) return false;
        // The script compositor suspends live scene updates. Drive its terrain
        // refinement here as well as the normal 3D tile refresh.
        if (this.scriptCapture && NodeMan.get("terrainUI", false)?.updateWhilePaused) return true;
        return NodeMan.get("buildings3DTiles", false)?.getPendingLoadState?.(this.viewIds)?.hasPending;
    }

    async getCapture(view, viewport, fps) {
        const retina = this.options.retinaExport;
        const layout = viewport ? viewportCaptureLayout({retina}) : null;
        const viewportVideo = viewport && this.target !== "fade" && !this.fixed;
        const key = viewport
            ? ["viewport", viewportVideo, retina, fps, layout.width, layout.height].join("/")
            : [view.id, retina, fps, view.canvas.width, view.canvas.height, view.widthPx, view.heightPx].join("/");
        if (key !== this.captureKey) {
            this.capture?.dispose();
            this.capture = this.captureKey = null;
            this.capture = viewport ? await createViewportCapture(layout, {fps, viewportVideo})
                : await createSingleViewCapture(view, {retina, fps});
            this.captureKey = key;
        }
        return this.capture;
    }

    async render({settle = false} = {}) {
        const {frame, index, plan, target, wholeViewport} = this;
        const reason = this.unavailable(target);
        if (reason) throw new Error(reason);
        this.viewIds = [];
        this.sceneEffectsIncluded = false;
        this.loading = false;
        if (this.scriptCapture && target !== "script") {
            this.scriptCapture.dispose();
            this.scriptCapture = null;
            this.lastFrame = undefined;
        }
        if (target === "script") {
            this.capture?.dispose();
            this.capture = this.captureKey = null;
            if (!this.scriptParsed) {
                await parseRenderScript(this.script);
                if (this.closed || this.target !== "script") return;
                this.scriptParsed = true;
                this.replan();
            }
            const key = JSON.stringify(this.scriptOptions);
            if (!this.scriptCapture || key !== this.scriptKey) {
                this.scriptCapture?.dispose();
                this.scriptCapture = null;
                this.scriptCapture = this.plan.createCapture({preview: true});
                this.scriptKey = key;
            }
            Globals.showFrameSkipIndicator = this.options.includeFrameSkipIndicator;
            const before = this.scriptCapture.styledDraws;
            await this.scriptCapture.render(this.frame, null, true, this.index);
            this.viewIds = this.scriptCapture.visible3DViewIds;
            this.loading = this.tilesPending();
            const canvas = this.scriptCapture.finish();
            // The draw count accumulates across scrubs. Describe this frame only.
            this.noStyledSurfaces = this.scriptCapture.styledDraws === before;
            return canvas;
        }
        Globals.showFrameSkipIndicator = this.output === "image" ? this.liveIndicator : this.options.includeFrameSkipIndicator;
        if (target === "source" || target === "frame") {
            this.lastFrame = frame;
            await prepareCaptureFrame(frame);
            if (this.closed) return;
            const annotation = NodeMan.get("annotateOverlay", false);
            if (target === "frame") {
                drawCaptureView(this.video, frame);
                // A paused player can still have the last frame's fading strokes.
                if (annotation?.show && annotation.strokes?.length) drawCaptureView(annotation, frame);
                return videoFrameCanvas(this.video, annotation);
            }
            this.sourceCanvas ??= document.createElement("canvas");
            if (!drawSourceVideoFrame(this.video, this.sourceCanvas, frame, annotation, this.options.includeFrameSkipIndicator)) {
                throw new Error("The source frame is unavailable.");
            }
            return this.sourceCanvas;
        }
        const view = target === "panorama" ? ViewMan.get("lookView") : this.view;
        const capture = await this.getCapture(view, wholeViewport, plan.fps);
        if (this.closed) return;
        const overlay = target === "fade" && findFadeOverlayView(ViewMan, view);
        const visible = overlay?.visible;
        const alpha = overlay?.transparency;
        const opacity = overlay?.canvas?.style.opacity;
        this.lastFrame = frame;
        try {
            if (overlay) {
                overlay.setVisibleRaw(true);
                overlay.transparency = plan.alphaAt(index);
                if (overlay.canvas) overlay.canvas.style.opacity = overlay.transparency;
            }
            await capture.render(frame);
            if (this.closed) return;
            this.viewIds = wholeViewport ? capture.visible3DViewIds : view.camera ? [view.id] : [];
            // Never block the preview on the last few tiles. Only the final
            // still needs the requested settle pass, which Cancel can interrupt.
            if (settle && this.options.backgroundLoadingMode !== "off") {
                await waitForExportFrameSettled({
                    frame, viewIds: this.viewIds, renderFrame: () => capture.render(frame),
                    shouldStop: () => this.closed, logPrefix: "Render image",
                });
                if (this.closed) return;
            }
            const canvas = capture.finish(index);
            if (this.output === "video") drawVideoGapNotice(canvas, plan, frame, Sit.fps);
            this.loading = this.tilesPending();
            this.sceneEffectsIncluded = capture.sceneEffectsIncluded;
            return canvas;
        } finally {
            if (overlay) {
                overlay.transparency = alpha;
                if (overlay.canvas) overlay.canvas.style.opacity = opacity;
                overlay.setVisibleRaw(visible);
            }
        }
    }

    dispose() {
        this.closed = true;
        this.scriptCapture?.dispose();
        this.capture?.dispose();
        Globals.showFrameSkipIndicator = this.liveIndicator;
        if (par.frame === this.lastFrame) {
            par.frame = this.saved.frame;
            par.time = this.saved.time;
        }
        par.paused = this.saved.paused;
        Globals.lastNodeUpdateFrame = undefined;
        setRenderOne(true);
    }
}
