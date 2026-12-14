import {cameraNode as cameraSource, lookViewForVideo} from "../CameraContext";
import {VIDEO_OPTIONAL_INPUTS} from "../VideoControlDefinitions";
import {shouldAnalyzeImportedStarImage} from "../starTrack/StarChartPolicy";
import {shouldAnalyzeTemplateMedia} from "../TemplateOptions";
import {wheelZoomFactor} from "../GestureActions";
/**
 * Video view node for displaying and interacting with video content
 * Extends CNodeViewCanvas2D to provide video-specific rendering and controls
 * 
 * Key responsibilities:
 * - Manages video data objects (CVideoMp4Data, CVideoImageData, etc.)
 * - Handles video rendering with effects and filters
 * - Provides mouse-based zoom, pan, and scrubbing controls
 * - Synchronizes audio playback with video frames
 * - Manages video loading states and error display
 * - Supports drag-and-drop video file loading
 * - Resolves Sitrec object references to temporary fetch URLs while preserving stable refs for serialization
 * 
 * Mouse controls:
 * - Wheel: Zoom in/out
 * - Left drag: Pan video
 * - Right drag: Scrub through frames
 * - Middle drag: Zoom
 * - Double click: Reset to default position
 * 
 * Video effects (optional inputs):
 * - brightness, contrast, blur
 * - hue, invert, saturate
 * - convolutionFilter (sharpen, edge detect, emboss)
 * 
 * Audio synchronization:
 * - Calls audioHandler.play() when playing
 * - Calls audioHandler.pause() when paused
 * - Restarts audio on frame jumps
 */

import {CNodeViewCanvas2D} from "./CNodeViewCanvas";
import {showChoice, showConfirm, showError} from "../showError";
import {analyzeFrameTiming, remapTimelineFrames, unsupportedFrameData} from "../VFRTimeline";
import {par} from "../par";
import {quickToggle} from "../KeyBoardHandler";
import {CustomManager, FileManager, GlobalDateTimeNode, Globals, guiMenus, markSitchDirty, NodeMan, registerFrameBlocker, unregisterFrameBlocker, setRenderOne, Sit, SitchMan} from "../Globals";
import {CMouseHandler} from "../CMouseHandler";
import {CNodeViewUI} from "./CNodeViewUI";
import {CVideoMp4Data} from "../CVideoMp4Data";
import {CVideoH264Data} from "../CVideoH264Data";
import {CVideoStreamData} from "../CVideoStreamData";
import {canStreamVideo, isVideoBuffering, registerBufferingView, unregisterBufferingView} from "../VideoStreaming";
import {CVideoAudioOnly} from "../CVideoAudioOnly";
import {CVideoImageData} from "../CVideoImageData";
import {CVideoPatchedData} from "../CVideoPatchedData";
import {isAudioOnlyFormat} from "../AudioFormats";
import {getFileExtension} from "../utils";
import {assert} from "../assert";
import {EventManager} from "../CEventManager";
import {getFlowAlignRotation} from "../FlowAlignment";
import {VideoLoadingManager} from "../CVideoLoadingManager";
import {clipFrame, clipRange, clipRate, clipStart, readTimelineClip, videoColor, videoNumber, videoTimelineLength, videoViews} from "../VideoTiming";
import {clampSitFrameRange, setSitFpsFromVideo, updateSitFrames} from "../UpdateSitFrames";
import {applyImportedImageMetadata, extractJPEGImportMetadata, stripImageRotationMetadata} from "../EXIFUtils";
import {EXIFInfoPanel} from "../EXIFInfoPanel";
import {isResolvableSitrecReference, resolveURLForFetch} from "../SitrecObjectResolver";
import {t} from "../i18n";
import {setFilenameOverlaySource} from "../AttributionOverlay";
import {
    addFiltersToVideoNode,
    applyByteInvertToImage,
    applyCurvesToImage,
    applyConvolutionToImage,
    applyEchoEffect,
    applyLevelsToImage,
    applySourcePixelFilterToImage,
    applyTonalAdjustmentsToImage,
    clearEchoCache,
    getClipComparisonValue,
    hasActiveTonalAdjustments,
    guiVideoEffectsFolder,
} from "./CNodeVideoViewFilters";
import {analysisMethods} from "./CNodeVideoViewAnalysis";
import {CNodeVideoHistogramView} from "./CNodeVideoHistogramView";
import {CNodeVideoCurvesView} from "./CNodeVideoCurvesView";
import {CNodeVideoLevelsView} from "./CNodeVideoLevelsView";
import {CNodeAudioSpectrumView} from "./CNodeAudioSpectrumView";
import {viewMenuKey} from "../ViewUIBarMenus";
import {effectiveRenderMode} from "../rendering/ViewRenderMode";

// Video > Video Adjustments > Smooth sets ctx.imageSmoothingEnabled when the video is drawn.
const SMOOTH_TOOLTIP = "Smooth the video picture when it is scaled. Off shows each video pixel as a sharp square when you zoom in.";

// Re-export for external consumers (e.g. CMotionAnalysis).
export {addFiltersToVideoNode, applyConvolution} from "./CNodeVideoViewFilters";

// Fraction of the way along something, clipped to the ends. Used by
// getSourceAndDestCoords to clip the displayed video image to the pane.
const clamp01 = (x) => x < 0 ? 0 : (x > 1 ? 1 : x);

// Where the leading edge of a displayed image of size `full` sits inside a pane of size
// `pane`, given where the pan wants to put it — held to what the image can actually cover.
// Big enough to fill the pane: never let an edge come inside it. Not big enough: centred.
//
// This is the same limit clampPanOffset applies, but expressed as a property of the current
// geometry rather than of when a mouse handler last ran. It has to be, because a pane RESIZE
// moves the limit with no mouse involved (and so does deserializing a pan saved against a
// differently-shaped pane) — a stale offset would otherwise open a black gap at one edge.
const coveredEdge = (full, pane, wanted) =>
    full >= pane ? Math.min(0, Math.max(pane - full, wanted)) : (pane - full) / 2;

// True if `img` is a usable, already-decoded drawable (HTMLImageElement, canvas,
// or ImageBitmap) — i.e. something CVideoImageData can read width/height from and
// draw. A raw ArrayBuffer, null/undefined, or a not-yet-loaded Image (width 0) all
// return false. Used to guard against handing CVideoImageData an undefined image.
function isDecodedImage(img) {
    return !!img && typeof img === 'object' &&
        typeof img.width === 'number' && img.width > 0 &&
        typeof img.height === 'number' && img.height > 0;
}

// Decode raw image bytes into a loaded HTMLImageElement, resolving only once the
// browser has actually decoded it (onload). Mirrors the safe decode the
// loadVideoFromEntry restore path already uses, so callers that only have bytes
// (or a stale/undecoded FileManager entry) can still get a guaranteed-ready image.
function decodeImageFromBytes(bytes, fileName) {
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    // HEIC/HEIF can't be decoded by new Image() outside Safari — route through libheif.
    if (ext === 'heic' || ext === 'heif') {
        return import("../HEICUtils").then(({decodeHEICToImage}) => decodeHEICToImage(bytes));
    }
    return new Promise((resolve, reject) => {
        const mimeType = ext === 'png' ? 'image/png' :
            (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' :
            ext === 'gif' ? 'image/gif' :
            ext === 'webp' ? 'image/webp' :
            ext === 'bmp' ? 'image/bmp' : 'image/png';
        const blobURL = URL.createObjectURL(new Blob([bytes], {type: mimeType}));
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(blobURL); resolve(img); };
        img.onerror = (e) => { URL.revokeObjectURL(blobURL); reject(e); };
        img.src = blobURL;
    });
}


export class CNodeVideoView extends CNodeViewCanvas2D {
    constructor(v) {
        super(v);
        registerBufferingView(this);
        registerFrameBlocker(`video-stream-${this.id}`, {
            check: (current, next, playbackTarget = next) => this.blockForStream(current, playbackTarget),
        });
        // this.canvas.addEventListener( 'wheel', e => this.handleMouseWheel(e) );

        this.optionalInputs(VIDEO_OPTIONAL_INPUTS);
        addFiltersToVideoNode(this)
        this.setupHistogramView();
        this.setupLevelsView();
        this.setupCurvesView();
        this.setupSpectrumView();

        this.positioned = false;

        // An OVERLAY video view draws over another view, so the part of its canvas the video
        // does not reach has to stay transparent — the letterbox is a property of a pane the
        // video is being shown IN, and this one is not a pane, it is a layer. Filled black and
        // composited at the Vid Overlay Trans opacity, those bars are a sheet of grey paint over
        // the 3D: at 0.69 the whole look view came back at 31% brightness with only a bright
        // rectangle where the video was. Freestanding video views keep the bars, which is what
        // makes their own pane read as a screen.
        //
        // Clearing is the other half of the same default, and only overlays need it. A
        // freestanding view repaints its whole canvas every frame, but an overlay leaves
        // whatever it did not draw over — so without the clear, zooming the video OUT smears
        // the previous, larger frame around the new one. The three gimbal sitches have always
        // passed `autoClear: true, autoFill: false` by hand; that is this default, written out
        // longhand at each of the call sites that happened to notice.
        const isOverlay = this.overlayView !== undefined;
        this.autoFill = v.autoFill ?? !isOverlay;
        // Whether that was OUR choice. An overlay's fill also has to answer to whether a video
        // is loaded at all (see renderCanvas), and varying it must not overrule a sitch that
        // asked for a particular value.
        this._autoFillIsDefault = v.autoFill === undefined;
        // Phase 1: the window-move gesture is unified to the edit key (Q) in CNodeView.
        // The old `this.shiftDrag = true` override is removed — it was already dead
        // (CNodeView wires makeDraggable with requiredKey "Q", which takes precedence
        // over shiftDrag in onDrag), and it only made this view's config look non-uniform.

        this.scrubFrame = 0; // storing fractiona accumulation of frames while scrubbing

        this.autoClear = (v.autoClear !== undefined) ? v.autoClear : isOverlay;
        // Not clearing is only safe when something else repaints every pixel, and the only thing
        // that does is the fill. So this is a derivation, not an override of the caller: a view
        // that does neither shows last frame's leftovers wherever this frame draws nothing.
        //
        // It has to be derived rather than left to the definitions, because `autoClear: false`
        // is baked into every custom sitch ALREADY SAVED. It was correct in those saves — the
        // overlay filled itself black back then, so clearing first was pure cost — and a saved
        // sitch overrides the sitch definition, so correcting data/custom/SitCustom.js only
        // reaches new ones.
        if (!this.autoFill) this.autoClear = true;

        this.input("zoom", true); // zoom input is optional

        this.videoSpeed = v.videoSpeed ?? 1; // default to 1x speed
        this.alwaysReplace = v.alwaysReplace ?? false;

        // Whether this view owns the global sitch timeline (Sit.frames/fps and the
        // playhead reset on load). The primary "video" view does; a secondary
        // "video2" view must not, so a second clip can't redefine the timeline.
        // Passed down to each videoData so the data-layer Sit.* writes are gated.
        // Defaults true so single-video behavior is unchanged.
        this.ownsTimeline = v.ownsTimeline ?? true;
        if (!this.ownsTimeline) {
            // A clip locked to In moves with In, and the end of the timeline can move with it.
            this.onInOutChanged = () => {
                if (this.lockToInFrame && Sit.framesFromVideo
                    && videoTimelineLength(Sit, ...videoViews(NodeMan)) !== Sit.frames) {
                    const out = Sit.bFrame;
                    this.refreshClipTiming();
                    // Out was at the end and moved with it. The other listeners of this
                    // round saw the old Out, so send the change again when the round ends.
                    // Then the length agrees, and this listener does nothing.
                    if (Sit.bFrame !== out) queueMicrotask(() => EventManager.dispatchEvent("abFrameChanged"));
                }
            };
            EventManager.addEventListener("abFrameChanged", this.onInOutChanged);
        }

        this.lastAudioSyncFrame = -1;
        this.wasPlayingLastFrame = false;

        this.videos = [];
        this.currentVideoIndex = -1;
        this.videoSelectorController = null;

        // When true, this video plays relative to the "in frame" (Sit.aFrame):
        // its own frame 0 is shown when the global playhead reaches Sit.aFrame.
        // Used mainly by the secondary video view to sync a second clip to the in point.
        this.lockToInFrame ??= v.lockToInFrame ?? false;
        this.startOffsetSeconds ??= v.startOffsetSeconds ?? 0;
        this.lockToInFrameController = null;
        // VFR Fix (VFRTimeline.js): play a variable-frame-rate video on a constant-rate
        // timeline. On by default; saved only for such a video (see modSerialize). ??=
        // because the early modDeserialize (inside super()) may already have restored it.
        this.vfrFix ??= v.vfrFix ?? true;
        this.vfrFixController = null;
        this.exifInfoButtonController = null;
        this.exifInfoPanel = new EXIFInfoPanel({
            title: "EXIF/Metadata" + this.viewMenuSuffix(),
            onVisibilityChange: () => this.updateEXIFInfoButton(),
        });
        // Apply any panel state stashed by an early modDeserialize (see applyEXIFPanelState).
        // The menu button itself only appears once this view holds media, which is normally
        // later — refreshEXIFUI() adds it when the video finishes loading.
        this.applyEXIFPanelState();
        this._elaPendingKey = null;
        this._elaResultKey = null;
        this._elaResultCanvas = null;
        this._elaRequestToken = 0;
        this._elaRequestSeq = 0;
        this._elaActiveRequest = null;
        this._elaQueuedRequest = null;
        this._elaWorker = null;
        this._elaWorkerFailed = false;

        this._noisePendingKey = null;
        this._noiseResultKey = null;
        this._noiseResultCanvas = null;
        this._noiseRequestToken = 0;
        this._noiseRequestSeq = 0;
        this._noiseActiveRequest = null;
        this._noiseQueuedRequest = null;
        this._noiseWorker = null;
        this._noiseWorkerFailed = false;
        this.showShadowClipMask = false;
        this.showHighlightClipMask = false;
        this._clipOriginalCanvas = null;
        this._clipAdjustedCanvas = null;
        this._clipMaskCanvas = null;
        this._curvesCanvas = null;
        this._levelsMidpointCanvas = null;

        // Pan offset for zoom+pan mode (fraction of video dimensions, 0 = centered)
        this.panOffsetX = 0;
        this.panOffsetY = 0;

        this.setupMouseHandler();

        // if it's an overlay view then we don't need to add the overlay UI view
        if (!v.overlayView) {
            // Add an overlay view to show status (mostly errors)
            this.overlay = new CNodeViewUI({ id: this.id + "_videoOverlay", overlayView: this })
            this.overlay.ignoreMouseEvents();
        }

        v.id = v.id + "_data"

        if (v.file !== undefined) {
            this.newVideo(v.file, false); // don't clear Sit.frames as legacy code sets it when passing in a video filename this way
        }


    }

    setupHistogramView() {
        if (this.id !== "video") return;
        if (this.histogramView) return;

        this.histogramView = new CNodeVideoHistogramView({
            id: this.id + "Histogram",
            videoView: this,
            relativeTo: this.id,
            left: 0.68,
            top: 0.035,
            width: 0.30,
            height: -0.34,
        });

        this.updateHistogramVisibilityFromVideoAdjustments();
        this.setupVideoAdjustmentsVisibilityHandler();
    }

    setupSpectrumView() {
        if (this.id !== "video") return;
        if (this.spectrumView) return;

        // Free-floating analyzer panel, toggled from Show → Views ("Audio Spectrum"),
        // hidden by default. Unlike the histogram/levels/curves helpers its visibility
        // is user-controlled, so it is NOT excluded from the views menu.
        this.spectrumView = new CNodeAudioSpectrumView({
            id: this.id + "Spectrum",
            menuName: "Audio Spectrum",
            videoView: this,
            left: 0.02,
            top: 0.63,
            width: 0.34,
            height: -0.4,
        });
    }

    isVideoAdjustmentsOpen() {
        const contextMenu = Globals.menuBar?.activeContextMenu || Globals.menuBar?.activePersistentMenu;
        const contextMenuTitle = contextMenu?._title?.textContent || contextMenu?.$title?.textContent;
        return !!(guiVideoEffectsFolder && !guiVideoEffectsFolder._closed)
            || (contextMenuTitle === "Video Adjustments");
    }

    updateHistogramVisibilityFromVideoAdjustments() {
        const showHistogram = this.in.showHistogram?.value !== false;
        this.histogramView?.setVisible(showHistogram && this.isVideoAdjustmentsOpen());
    }

    setupCurvesView() {
        if (this.id !== "video") return;
        if (this.curvesView) return;

        this.curvesView = new CNodeVideoCurvesView({
            id: this.id + "CurveEditor",
            videoView: this,
            relativeTo: this.id,
            left: 0.68,
            top: 0.38,
            width: 0.30,
            height: -1,
        });

        this.updateCurvesVisibility();
        this.setupVideoAdjustmentsVisibilityHandler();
    }

    setupLevelsView() {
        if (this.id !== "video") return;
        if (this.levelsView) return;

        this.levelsView = new CNodeVideoLevelsView({
            id: this.id + "LevelsEditor",
            videoView: this,
            relativeTo: this.id,
            left: 0.68,
            top: 0.38,
            width: 0.30,
            height: -1,
        });

        this.updateLevelsVisibility();
        this.setupVideoAdjustmentsVisibilityHandler();
    }

    setupVideoAdjustmentsVisibilityHandler() {
        if (guiVideoEffectsFolder) {
            guiVideoEffectsFolder.onOpenClose(() => {
                this.updateVideoAdjustmentHelperVisibility();
                setRenderOne(true);
            });
        }
    }

    updateVideoAdjustmentHelperVisibility() {
        this.updateHistogramVisibilityFromVideoAdjustments();
        this.updateLevelsVisibility();
        this.updateCurvesVisibility();
    }

    updateLevelsVisibility() {
        const levelsEnabled = this.in.levels?.value === true;
        const visible = levelsEnabled && this.isVideoAdjustmentsOpen();
        this.levelsView?.setVisible(visible);
        if (visible) this.moveEditorTowardCenterIfOverlapping(this.levelsView, this.curvesView);
    }

    updateCurvesVisibility() {
        const curvesEnabled = this.in.curves?.value === true;
        const showCurves = this.in.showCurves?.value !== false;
        const visible = curvesEnabled && showCurves && this.isVideoAdjustmentsOpen();
        this.curvesView?.setVisible(visible);
        if (visible) this.moveEditorTowardCenterIfOverlapping(this.curvesView, this.levelsView);
    }

    moveEditorTowardCenterIfOverlapping(editor, otherEditor) {
        if (!editor?.visible || !otherEditor?.visible) return;
        if (!this.editorRectsOverlap(editor, otherEditor)) return;

        const gap = 12;
        const containerLeft = editor.containerLeft();
        const containerRight = containerLeft + editor.containerWidth();
        const containerCenter = containerLeft + editor.containerWidth() / 2;
        const editorCenter = editor.leftPx + editor.widthPx / 2;
        const moveLeftTowardCenter = editorCenter >= containerCenter;
        const preferredLeft = moveLeftTowardCenter
            ? otherEditor.leftPx - editor.widthPx - gap
            : otherEditor.leftPx + otherEditor.widthPx + gap;
        const clampedLeft = Math.max(containerLeft, Math.min(containerRight - editor.widthPx, preferredLeft));

        editor.leftPx = clampedLeft;
        editor.left = (editor.leftPx - editor.containerLeft()) / editor.containerWidth();
        editor.div.style.left = `${editor.leftPx}px`;
    }

    editorRectsOverlap(a, b) {
        return a.leftPx < b.leftPx + b.widthPx &&
            a.leftPx + a.widthPx > b.leftPx &&
            a.topPx < b.topPx + b.heightPx &&
            a.topPx + a.heightPx > b.topPx;
    }

    invalidateLevelsResult() {
        this._levelsLastImage = undefined;
        this._levelsLastKey = undefined;
        this._levelsMidpointLUT = null;
        this.invalidateCurveResult();
    }

    getLevelsSettings() {
        return {
            inputBlack: this.in.levelsInputBlack?.v0 ?? 0,
            inputWhite: this.in.levelsInputWhite?.v0 ?? 255,
            midpoint: this.in.levelsMidpoint?.v0 ?? 1,
            outputBlack: this.in.levelsOutputBlack?.v0 ?? 0,
            outputWhite: this.in.levelsOutputWhite?.v0 ?? 255,
        };
    }

    hasActiveLevels() {
        const levels = this.getLevelsSettings();
        return this.in.levels?.value === true ||
            levels.inputBlack !== 0 ||
            levels.inputWhite !== 255 ||
            levels.midpoint !== 1 ||
            levels.outputBlack !== 0 ||
            levels.outputWhite !== 255;
    }

    invalidateCurveResult() {
        this._curvesLastImage = undefined;
        this._curvesLastFrame = undefined;
        this._curvesLastRevision = undefined;
    }

    // A fingerprint of every cached-stage filter setting. Used to detect when the
    // user has changed any video filter so the whole chain can be re-filtered.
    // The cached filter stages (convolution → levels → curves → tonal → invert) each
    // key their cache on the IDENTITY of their input canvas, but every stage reuses
    // the same output-canvas object across renders. So when an upstream param changes
    // while paused on a frame, a downstream stage sees the same input-canvas identity,
    // same frame, and same own-params, and returns a STALE result. Flushing all caches
    // whenever this key changes forces the current frame to be fully re-filtered.
    getFilterStateKey() {
        const effectsEnabled = this.in.enableVideoEffects ? this.in.enableVideoEffects.v0 : true;
        // Echo runs with the master toggle off too, so it is part of both keys.
        // Its pixel cache holds stabilized frames, so the stabilization state is too.
        const echo = `echo:${this.in.echoMin?.value ?? false}:${this.in.echoMax?.value ?? false}:${Math.round(this.in.echoFrames?.v0 ?? 10)}`
            + `:stab:${this.videoData?.getStabilizationKey?.() ?? "none"}`;
        if (!effectsEnabled) return `off|${echo}`;
        const levels = this.getLevelsSettings();
        return [
            "on",
            `conv:${this.in.convolutionFilter?.value ?? "none"}:${this.in.sharpenAmount?.v0 ?? 1}:${this.in.edgeDetectThreshold?.v0 ?? 0}:${this.in.embossDepth?.v0 ?? 1}`,
            echo,
            `levels:${this.hasActiveLevels()}:${levels.inputBlack}:${levels.inputWhite}:${levels.midpoint}:${levels.outputBlack}:${levels.outputWhite}`,
            `curves:${this.in.curves?.value === true}:${this.curvesView?.curveRevision ?? 0}`,
            `tonal:${this.in.shadows?.v0 ?? 0}:${this.in.highlights?.v0 ?? 0}:${this.in.dehaze?.v0 ?? 0}`,
            `invert:${this.in.invert?.value === true || this.in.invert?.value === 1}`,
        ].join("|");
    }

    // Flush every cached filter stage so the current frame is re-filtered from scratch.
    invalidateAllFilterCaches() {
        // Convolution
        this._convLastImage = undefined;
        this._convLastFrame = undefined;
        this._convLastKernel = undefined;
        this._convLastAmount = undefined;
        this._convLastThreshold = undefined;
        this._convLastStrength = undefined;
        // Levels (also clears curves via invalidateCurveResult)
        this.invalidateLevelsResult();
        // Tonal adjustments
        this._tonalAdjustLastImage = undefined;
        this._tonalAdjustLastFrame = undefined;
        this._tonalAdjustLastKey = undefined;
        // Invert
        this._invertLastImage = undefined;
        this._invertLastFrame = undefined;
        this._invertLastSourceKey = undefined;
        // Echo. Its accumulator and per-frame pixel cache are a filter stage too,
        // and leaving them behind here served a stale echo after a flush.
        clearEchoCache(this);
    }

    setClipWarningMaskEnabled(shadowEnabled, highlightEnabled) {
        this.showShadowClipMask = shadowEnabled;
        this.showHighlightClipMask = highlightEnabled;
        setRenderOne(true);
    }

    get videoWidth() {
        return this.videoData?.videoWidth || 0;
    }

    get videoHeight() {
        return this.videoData?.videoHeight || 0;
    }

    get originalVideoWidth() {
        return this.videoData?.originalVideoWidth || this.videoWidth;
    }

    get originalVideoHeight() {
        return this.videoData?.originalVideoHeight || this.videoHeight;
    }

    dispatchVideoAvailabilityChanged() {
        // Every load, selection and removal passes through here, which makes it the one place
        // the Remove entry has to follow to appear and disappear with the media.
        this.updateRemoveVideoButton();
        this.updateVFRFixControl();
        // Custom-sitch UI depends on whether the video view has a real pixel coordinate system yet.
        EventManager.dispatchEvent("videoAvailabilityChanged", {
            viewId: this.id,
            hasVideo: this.videoWidth > 0 &&
                this.videoHeight > 0 &&
                this.originalVideoWidth > 0 &&
                this.originalVideoHeight > 0
        });
    }

    /**
     * Loads a video (or image-as-video) into this view.
     *
     * Reference-aware behavior:
     * - If `fileName` is a Sitrec object reference and `storedRef` is omitted, the method first resolves
     *   a temporary fetch URL and then re-enters itself with `storedRef` set to the original reference.
     * - `staticURL` is set to the stable reference (`storedRef`) when available so serialization/share links
     *   preserve host-agnostic object identity instead of short-lived presigned URLs.
     *
     * @param {string} fileName - Concrete URL/path or resolvable Sitrec reference.
     * @param {boolean} [newImport=true] - True for a new import whose frame count is not known yet,
     *   so it is never streamed against the current Sit.frames. Sit.frames itself keeps its value
     *   until the loader replaces it (updateSitFrames), as a dropped file does.
     * @param {string|undefined} [storedRef=undefined] - Stable original ref for serialization/restoration.
     * @returns {void}
     */
    // restoreIndex: when this load is part of a multi-video restore, the source
    // slot index it fills. Carried through to the created videoData (_restoreIndex)
    // so the completion assigns itself to the correct slot by identity, and so a
    // restore-originated straggler never adds a duplicate entry. undefined for
    // normal (drag-drop / single) loads, which keep the add-on-load behavior.
    newVideo(fileName, newImport = true, storedRef = undefined, restoreIndex = undefined) {
        if (storedRef === undefined && isResolvableSitrecReference(fileName)) {
            resolveURLForFetch(fileName).then(resolvedUrl => {
                this.newVideo(resolvedUrl, newImport, fileName, restoreIndex);
            }).catch(error => {
                console.error(`[VideoNew] Failed to resolve video ref: ${fileName}`, error);
                this.errorCallback(error);
            });
            return;
        }

        // What the timeline looked like before any video touched it, captured at the moment the
        // FIRST one arrives and never overwritten while videos remain. Remove Video restores
        // this; without it there is no way back to the sitch's own duration, because the value
        // is replaced when the video's own frame count arrives.
        //
        // Not captured while deserializing: a sitch being rebuilt from a save is not a user
        // loading a video, and the "before" it would record is a half-built graph.
        if (this.ownsTimeline && !this._preVideoTimeline && !this.hasMedia() && !Globals.deserializing) {
            this._preVideoTimeline = {
                frames: Sit.frames, fps: Sit.fps, aFrame: Sit.aFrame, bFrame: Sit.bFrame,
            };
        }

        // Sit.frames is NOT cleared while the video loads. It feeds CNodeMath through the "frames"
        // node, and the graph recalculates during the load (the render loop, and the early
        // "videoLoaded" event), so undefined here made the import fail. See restorePreVideoTimeline.
        EventManager.dispatchEvent("videoImportStarted", {viewId: this.id, fileName});
        this.fileName = fileName;
        setFilenameOverlaySource(this.fileName);
        this.invalidateELAResult();
        if (this.pendingVideoRestore) {
            this.videoData = null;
            this.staticURL = undefined;
        } else {
            this.disposeVideoData()
        }

        // to make the quite test even quicker, we don't lad videos, just amke a red square.
        if (Globals.quickTerrain) {
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = 480;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FF0000';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            this.videoData = new CVideoImageData({
                id: this.id + "_data_" + this.videos.length,
                filename: fileName,
                img: canvas,
                deleteAfterUsing: false
            },
                this.loadedCallback.bind(this), this.errorCallback.bind(this));
            if (restoreIndex !== undefined && this.videoData) {
                this.videoData._restoreIndex = restoreIndex;
            }
            this.positioned = false;
            if (this.ownsTimeline) {
                par.frame = 0;
                par.paused = false;
            }
            return;
        }

        Globals.pendingActions++;
        this.videoLoadPending = true;

        const videoIndex = this.videos.length;
        const videoDataId = this.id + "_data_" + videoIndex;
        console.log(`[VideoNew] Creating video[${videoIndex}]: "${fileName}", id="${videoDataId}"`);

        // Check if it's an image file — load as single-frame pseudo-video
        const fileExt = getFileExtension(fileName);
        if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif'].includes(fileExt)) {
            console.log(`[VideoNew] Detected image file for video[${videoIndex}]`);
            const { FileManager } = require("../Globals");
            FileManager.loadAsset(fileName).then(async (result) => {
                const fileEntry = FileManager.list[fileName];
                let importMetadata = fileEntry?.original
                    ? await extractJPEGImportMetadata(fileEntry.original, fileName).catch(err => {
                        console.warn(`[EXIF] Failed to parse metadata for ${fileName}:`, err);
                        return null;
                    })
                    : null;
                // HEIC pixels are decoded upright by libheif (irot applied), so drop the
                // EXIF rotation to avoid double-rotating on this restore-from-save path.
                if (fileExt === 'heic' || fileExt === 'heif') {
                    importMetadata = stripImageRotationMetadata(importMetadata);
                }
                // result.parsed is normally the decoded image (the FileManager entry's
                // .data), but under load contention loadAsset can resolve from a list
                // entry whose .data isn't populated yet, handing us an undefined image —
                // which trips CVideoImageData's `img is undefined` assert (the
                // intermittent Atremis Starlink load failure). Guard it: if we didn't get
                // a usable, already-decoded image, decode one from the original bytes
                // (same as the loadVideoFromEntry restore path) before continuing, and
                // fail gracefully rather than asserting if even that yields nothing.
                let img = result?.parsed;
                if (!isDecodedImage(img) && fileEntry?.original) {
                    img = await decodeImageFromBytes(fileEntry.original, fileName).catch(err => {
                        console.error(`[VideoNew] Fallback image decode failed for ${fileName}:`, err);
                        return null;
                    });
                }
                if (!isDecodedImage(img)) {
                    console.error(`[VideoNew] Image asset "${fileName}" produced no decoded image; skipping`);
                    Globals.pendingActions--;
                    this.videoLoadPending = false;
                    return;
                }
                this.makeImageVideo(fileName, img, false, undefined, importMetadata, true, restoreIndex);
                this.staticURL = fileName;
            }).catch(err => {
                console.error(`[VideoNew] Error loading image as video: ${fileName}`, err);
                Globals.pendingActions--;
                this.videoLoadPending = false;
            });
            return;
        }

        // Check if it's an audio-only file based on extension
        if (isAudioOnlyFormat(fileName)) {
            console.log(`[VideoNew] Using audio-only handler for video[${videoIndex}]`);
            // ownsTimeline is passed here for the same reason the H264/Mp4 sites
            // below pass it: a secondary view ("video2") must not define the sitch
            // timeline. Omitting it left CVideoData's `?? true` default in charge,
            // so CVideoAudioOnly.definesSitchTimeline()'s ownsTimeline test could
            // never fail and an audio file dropped into a secondary view redefined
            // the timeline anyway.
            this.videoData = new CVideoAudioOnly({ id: videoDataId, filename: fileName, videoSpeed: this.videoSpeed, ownsTimeline: this.ownsTimeline },
                this.loadedCallback.bind(this), this.errorCallback.bind(this))
        } else {
            // Pick the right codec class by filename extension. Without this,
            // a sitch saved with a `.h264` substream as videoFile (the unified
            // TS persistence model) routes to CVideoMp4Data which fails on
            // raw H.264 (no MP4 container) and shows an error dialog before
            // the upload-path fallback kicks in. Routing by extension here
            // avoids that wasted attempt.
            const ext = (getFileExtension(fileName) || "").toLowerCase();
            if (!newImport && canStreamVideo(storedRef || fileName, Sit)) {
                this.videoData = new CVideoStreamData({id: videoDataId, file: fileName,
                    sourceRef: storedRef || fileName, streamFrames: Sit.frames, viewId: this.id,
                    videoSpeed: this.videoSpeed, ownsTimeline: this.ownsTimeline},
                    this.loadedCallback.bind(this), this.errorCallback.bind(this));
            } else if (ext === "h264" || ext === "dad") {
                console.log(`[VideoNew] Using CVideoH264Data for video[${videoIndex}]`);
                this.videoData = new CVideoH264Data({ id: videoDataId, file: fileName, videoSpeed: this.videoSpeed, ownsTimeline: this.ownsTimeline },
                    this.loadedCallback.bind(this), this.errorCallback.bind(this));
            } else {
                console.log(`[VideoNew] Using CVideoMp4Data for video[${videoIndex}]`);
                this.videoData = new CVideoMp4Data({ id: videoDataId, file: fileName, videoSpeed: this.videoSpeed, ownsTimeline: this.ownsTimeline },
                    this.loadedCallback.bind(this), this.errorCallback.bind(this))
            }
        }

        if (newImport && shouldAnalyzeTemplateMedia(Sit, {
            primary: this.id === "video", image: false, audio: isAudioOnlyFormat(fileName),
            restoring: Globals.deserializing || restoreIndex !== undefined || !!this.pendingVideoRestore,
        })) {
            this.videoData._autoStarAnalysis = true;
            this.videoData._templateStarAnalysis = true;
        }

        console.log(`[VideoNew] Created videoData for video[${videoIndex}]: imageCache.length=${this.videoData?.imageCache?.length}`);

        VideoLoadingManager.registerLoading(videoDataId, fileName);
        this.videoData._loadingId = videoDataId;
        // Tag restore-originated loads so the completion lands in its own slot.
        if (restoreIndex !== undefined && this.videoData) {
            this.videoData._restoreIndex = restoreIndex;
        }

        // loaded from a URL, so we can set the staticURL
        this.staticURL = storedRef || this.fileName;

        // Add to videos array immediately only for NON-restore loads. A restore
        // pre-creates its slots and assigns by index in continueVideoRestore; a
        // restore-originated straggler (restoreIndex defined) must never push a
        // duplicate entry here even if it completes after restore has finished.
        if (restoreIndex === undefined && !this.pendingVideoRestore) {
            this.addVideoEntry(fileName, this.staticURL, false);
        }

        this.positioned = false;
        if (this.ownsTimeline) {
            par.frame = 0;
            par.paused = false; // unpause, otherwise we see nothing.
        }
        this.addLoadingMessage()
        this.addDownloadButton()


    }

    showOverlay() {
        if (this.overlay?.canvas) {
            this.overlay.canvas.style.display = '';
        }
    }

    hideOverlay() {
        if (this.overlay?.canvas) {
            this.overlay.canvas.style.display = 'none';
        }
    }

    addLoadingMessage() {
        if (this.overlay) {
            this.showOverlay();
            this.overlay.addText("videoLoading", "LOADING", 50, 50, 5, "#f0f000")
        }
    }


    removeText() {
        if (this.overlay) {
            this.overlay.removeText("videoLoading")
            this.overlay.removeText("videoError")
            this.overlay.removeText("videoErrorName")
            this.overlay.removeText("videoNo")
            this.hideOverlay();
        }
    }


    stopStreaming() {
        this.removeText()
        if (this.ownsTimeline) {
            par.frame = 0
            par.paused = false;
        }
        if (this.videoData) {
            this.videoData.stopStreaming()
        }
        this.positioned = false;
    }



    loadedCallback(videoData) {
        this.removeText();


        // in the case where the videoData is immediately set up ina  constructor,
        // allow video data derived constructors to pass in "this" so we can get the width and height
        // Speicifically this handles the case where a "video" is a single image.
        if (videoData === undefined)
            videoData = this.videoData;

        assert(videoData, "CNodeVideoView loadedCallback called with no videoData, possibly because it's called in the constructor before the this.videoData is assigned");
        const importActions = {_autoStarAnalysis: videoData._autoStarAnalysis,
            _templateStarAnalysis: videoData._templateStarAnalysis};
        this.dispatchVideoAvailabilityChanged();
        setFilenameOverlaySource(this.fileName ?? videoData?.filename);

        // Decrement pendingActions if this video was registered with the VideoLoadingManager
        // Use _loadingId to track per-video pending state (not videoLoadPending which is shared)
        console.log(`[VideoLoaded] _loadingId check: "${videoData._loadingId}", filename: "${videoData?.filename}"`);
        if (videoData._loadingId) {
            console.log(`[VideoLoaded] Calling completeLoading for: ${videoData._loadingId}`);
            VideoLoadingManager.completeLoading(videoData._loadingId);
            Globals.pendingActions--;
            console.log(`[VideoLoaded] pendingActions decremented to: ${Globals.pendingActions}`);
        } else if (this.videoLoadPending || this.pendingVideoRestore) {
            // Fallback for videos without _loadingId (legacy path)
            Globals.pendingActions--;
            console.log(`[VideoLoaded] pendingActions decremented (legacy) to: ${Globals.pendingActions}`);
        }
        this.videoLoadPending = false;

        let vd = videoData;
        console.log(`[VideoLoaded] ========== Video Load Complete ==========`);
        console.log(`[VideoLoaded]   filename: "${vd?.filename}"`);
        console.log(`[VideoLoaded]   dimensions: ${vd?.videoWidth}x${vd?.videoHeight}`);
        console.log(`[VideoLoaded]   frames: ${vd?.frames}, groups: ${vd?.groups?.length}, chunks: ${vd?.chunks?.length}`);
        console.log(`[VideoLoaded]   imageCache: length=${vd?.imageCache?.length}, type=${vd?.imageCache?.constructor?.name}`);
        console.log(`[VideoLoaded]   this.videos.length: ${this.videos.length}, pendingRestore: ${!!this.pendingVideoRestore}`);

        // Wrap dropped-frame video with a uniform-cadence virtual timeline so
        // KLV/RTC pairing stays drift-free without re-timing the unaltered
        // KLV stream. See docs/dev/misb-timing.md.
        // Check the rate of the clip that finished loading. Video 2 can have a
        // slower cadence than the project, and restore slots finish out of order.
        const patchFps = clipRate({ownsTimeline: this.ownsTimeline, videoData: vd}, Sit);
        if (Globals.useVideoPatching && patchFps && CVideoPatchedData.shouldWrap(vd, patchFps)) {
            const sourceFrames = vd.frames;
            const patched = new CVideoPatchedData(vd, {fps: patchFps, fillMode: "hold"});
            // Preserve the restore-slot tag so continueVideoRestore still routes this
            // (now-wrapped) completion to its own slot.
            if (vd._restoreIndex !== undefined) patched._restoreIndex = vd._restoreIndex;
            const stats = patched.getPatchStats();
            console.log(`[VideoPatch] wrapping: source=${sourceFrames} virtual=${patched.frames} held=${stats.heldFrames} longestHold=${stats.longestHoldFrames}f (${Math.round(stats.longestHoldMs)}ms)`);
            this.replaceVideoData(vd, patched);
            vd = patched;
            if (this.ownsTimeline) {
                // Replace the primary clip's source count before the graph recalculates.
                Sit.videoFrames = patched.frames;
                updateSitFrames();
            }
        } else if (this.ownsTimeline && vd.hasRealFramePTS?.()) {
            // VFR Fix (VFRTimeline.js): a video that the dropped-frame wrap leaves alone may
            // still have a variable frame rate. Wrap it now if the Fix is on; settleVFR
            // makes the final decision once the sitch restore has finished.
            vd.frameTiming = analyzeFrameTiming(CVideoPatchedData.getSourceTimestamps(vd), vd.frames);
            // A new import, not a sitch restore: no saved setting applies to this video.
            if (!this.pendingVideoRestore && !Globals.deserializing) this.vfrFixSaved = false;
            if (vd.frameTiming?.variable) {
                const timing = vd.frameTiming;
                console.log(`[VFR] ${timing.steadyMinFps}–${timing.steadyMaxFps} fps, mean ${timing.meanFps.toFixed(3)}, drift up to ${timing.maxDriftS.toFixed(3)} s`);
                if (this.vfrFix) {
                    const wrapper = this.makeVFRWrapper(vd);
                    this.switchTimeline(vd, wrapper, null);
                    vd = wrapper;
                }
                this.vfrPending = Globals.loadGeneration;
            }
        }

        // if we loaded from a mod or custom
        // then we might want to set the frame nubmer
        if (Sit.pars !== undefined && Sit.pars.frame !== undefined) {
            par.frame = Sit.pars.frame;
        }


        // if we don't have a zoom input, then we are using the mouse zooming and panning
        // i.e. zoomView()
        // So we need to set the default position to get the right aspect ratio
        // this may not responde well to dynamic resizing, but that's a more complex problem to solve.
        if (!this.in.zoom) {
            this.defaultPosition();
        }

        // Setup/update rotation dropdown now that video is loaded
        this.setupRotationDropdown();
        this.setupClipTimingControls();

        // Apply EXIF metadata if present and not yet applied (single convergence point
        // for drag-drop, newVideo, and importMedia paths)
        const importMeta = videoData?.importMetadata;
        if (importMeta && !importMeta.applied) {
            importMeta.applied = applyImportedImageMetadata(
                importMeta,
                this.fileName ?? videoData?.filename ?? "",
                {restoring: vd?._restoreIndex !== undefined || !!this.pendingVideoRestore || Globals.deserializing}
            );
        }

        // Refresh from whichever video is actually SELECTED, not necessarily the one that just
        // finished. Restore loads complete out of order (see _preCreateRestoreSlots), so a late
        // completion for a non-selected slot would otherwise repaint the panel with that clip's
        // size/codec/bitrate under the selected clip's filename. vd is the fallback for the case
        // documented below — this.videoData isn't assigned yet when the first media loads.
        this.refreshEXIFUI(this.videoData ?? vd);

        // Handle pending multi-video restore
        // Pass vd (the videoData from callback parameter) since this.videoData may not be set yet
        // (CVideoImageData calls loadedCallback synchronously from within its constructor)
        if (this.pendingVideoRestore) {
            this.continueVideoRestore(vd);
        }

        this.updateVFRFixControl();
        const importedVideoSelected = vd === this.videoData;
        this.settleVFR();
        if (this.timelineClip || this.startOffsetSeconds || (!this.ownsTimeline && NodeMan.get("video", false)?.startOffsetSeconds)) this.refreshClipTiming();
        // Timeline wrappers must retain the one-shot actions belonging to this import.
        if (importedVideoSelected) Object.assign(this.videoData, importActions);
        // After the wrap decision: what other nodes can rely on for the video's frame
        // numbers (an MP4 sends videoLoaded earlier, before that decision).
        // A batch can finish out of selection order. Identify the actual clip
        // after wrapping, so the default follows it into a matching Look pane.
        const transportEntry = videoData._newTransport && !Globals.deserializing
            ? this.videos.find(entry => entry.videoData === vd) : undefined;
        delete videoData._newTransport;
        EventManager.dispatchEvent("videoTimelineReady", {videoData: this.videoData, viewId: this.id, transportEntry});
    }

    // Put `to` in place of `from`, in this view and in its list of videos.
    replaceVideoData(from, to) {
        const idx = this.videos.findIndex(entry => entry.videoData === from);
        if (idx >= 0) this.videos[idx].videoData = to;
        this.videoData = to;
    }

    // The timeline video of this view, unwrapped from a VFR Fix wrapper, has its frame
    // timing here once it has loaded (analyzeFrameTiming).
    videoFrameTiming() {
        const videoData = this.videoData;
        return (videoData?.vfr ? videoData.source : videoData)?.frameTiming;
    }

    // VFR Fix: a constant-rate timeline at the video's fastest steady rate, where each
    // frame shows the video frame nearest its real time.
    makeVFRWrapper(source) {
        const wrapper = new CVideoPatchedData(source, {fps: source.frameTiming.steadyMaxFps, fillMode: "hold", vfr: true});
        // Keep the restore-slot tag so continueVideoRestore routes the completion to its slot.
        if (source._restoreIndex !== undefined) wrapper._restoreIndex = source._restoreIndex;
        return wrapper;
    }

    // Sit's frame rate and length follow the timeline video: a VFR Fix wrapper runs at
    // its own constant rate, any other video at its source rate. A typed fps override wins.
    applyVideoTimeline(videoData) {
        setSitFpsFromVideo(videoData.vfr ? videoData.fps : (videoData.originalFps ?? videoData.fps), videoData);
        Sit.videoFrames = videoData.frames * (videoData.videoSpeed ?? 1);
        updateSitFrames();
    }

    // Swap the timeline video between a VFR Fix wrapper and its source. map(frame) converts
    // every frame number (VFRTimeline.js); null when the frame data already belongs to `to`.
    // inverse(newFrame) is the old frame that shows the same image, for per-frame arrays.
    switchTimeline(from, to, map, inverse = null) {
        if (this.videoData !== to) this.replaceVideoData(from, to);
        if (map) {
            const nodes = [];
            NodeMan.iterate((id, node) => nodes.push(node));
            remapTimelineFrames(map, {oldFrames: from.frames, newFrames: to.frames, from, to, inverse}, nodes);
        }
        this.applyVideoTimeline(to);
        this.updateVFRFixControl();
        this.refreshEXIFUI(to);
        setRenderOne(true);
    }

    // Kinds of frame data in this sitch that the VFR Fix cannot convert yet.
    vfrBlockers() {
        try {
            return unsupportedFrameData(JSON.parse(CustomManager.getCustomSitchString(true)));
        } catch (error) {
            console.warn("[VFR] Could not check the sitch for frame data:", error);
            return ["unknown"];
        }
    }

    // The final VFR Fix decision for a variable-frame-rate video, once it has loaded AND
    // the sitch restore has finished (whichever is later; finishDeserialization calls this
    // too). A save with a vfrFix field has its frame numbers in that setting's frames. An
    // older save has them in the video's own frames: convert them, or, if the sitch has a
    // kind of frame data with no converter, keep the Fix off.
    settleVFR() {
        if (this.vfrPending !== Globals.loadGeneration) return;
        if (Globals.restoredLoadGeneration !== Globals.loadGeneration) return;
        this.vfrPending = undefined;
        const current = this.videoData;
        const source = current?.vfr ? current.source : current;
        if (!source?.frameTiming?.variable) return;
        if (this.vfrFixSaved) {
            if (!!current.vfr === this.vfrFix) this.applyVideoTimeline(current);
            else this.switchTimeline(current, this.vfrFix ? this.makeVFRWrapper(source) : source, null);
            return;
        }
        if (!current.vfr) return;
        this.vfrBlocked = this.vfrBlockers();
        if (this.vfrBlocked.length) {
            console.warn(`[VFR] Fix kept off for this older sitch; no converter for: ${this.vfrBlocked.join(", ")}`);
            this.vfrFix = false;
            this.switchTimeline(current, source, null);
        } else {
            this.switchTimeline(source, current, frame => current.sourceToVirtual(frame), frame => current.virtualToSource(frame));
        }
    }

    // The VFR Fix control (menu and title bar). Turning it on or off converts every
    // frame number, unless the sitch holds a kind that has no converter yet.
    setVFRFix(on) {
        const current = this.videoData;
        const source = current?.vfr ? current.source : current;
        if (!source?.frameTiming?.variable || !!current.vfr === on) return;
        this.vfrBlocked = this.vfrBlockers();
        if (this.vfrBlocked.length) {
            this.vfrFix = !!current.vfr;
            this.updateVFRFixControl();
            showError(t("vfr.fix.blockedError", {kinds: this.vfrBlockedText()}));
            return;
        }
        this.vfrFix = on;
        if (on) {
            const wrapper = this.makeVFRWrapper(source);
            this.switchTimeline(current, wrapper, frame => wrapper.sourceToVirtual(frame), frame => wrapper.virtualToSource(frame));
        } else {
            this.switchTimeline(current, source, frame => current.virtualToSource(frame), frame => current.sourceToVirtual(frame));
        }
        // A saved sitch records the setting and its frame numbers.
        markSitchDirty();
    }

    vfrBlockedText() {
        return (this.vfrBlocked ?? []).map(id => t(`vfr.kinds.${id}`)).join(", ");
    }

    // The Video menu's VFR Fix entry, and its title-bar button, exist only while this
    // view's timeline video has a variable frame rate. The hover text explains it.
    updateVFRFixControl() {
        if (!guiMenus.video || this.isMirrorView || !this.ownsTimeline) return;
        const timing = this.videoFrameTiming();
        if (!timing?.variable) {
            this.vfrFixController?.destroy();
            this.vfrFixController = null;
            return;
        }
        let tooltip = t("vfr.fix.tooltip", {min: timing.steadyMinFps, max: timing.steadyMaxFps,
            mean: timing.meanFps.toFixed(2), drift: timing.maxDriftS.toFixed(2), fps: timing.steadyMaxFps});
        if (this.vfrBlocked?.length) tooltip += "\n\n" + t("vfr.fix.blocked", {kinds: this.vfrBlockedText()});
        if (!this.vfrFixController) {
            // Tooltip before shareAs: the title-bar button copies it when it binds.
            this.vfrFixController = guiMenus.video.add(this, "vfrFix")
                .name(t("vfr.fix.label") + this.viewMenuSuffix())
                .tooltip(tooltip)
                .onChange(on => this.setVFRFix(on));
            this.vfrFixController.shareAs(viewMenuKey(this.id, "vfrFix"));
            this.addVFRFixIcon();
        }
        this.vfrFixController.tooltip(tooltip);
        this.vfrFixController.updateDisplay();
    }

    // On the right of the title bar, before the standard buttons.
    addVFRFixIcon() {
        const bar = this.uiBar;
        if (!bar || this.vfrFixIcon) return;
        this.vfrFixIcon = bar.addControlIcon(viewMenuKey(this.id, "vfrFix"),
            {html: t("vfr.fix.label"), label: t("vfr.fix.label"), action: "vfr-fix", left: false});
        const first = bar.right.querySelector('[data-uibar-action="darklight"],[data-uibar-action="fullscreen"],'
            + '[data-uibar-action="popout"],[data-uibar-action="pin"],[data-uibar-action="close"]');
        if (first) bar.right.insertBefore(this.vfrFixIcon, first);
    }

    // Pre-create one output slot per saved video, in order, with videoData=null.
    // This makes the restore IDENTITY-BASED rather than completion-order-based:
    // each saved entry has a FIXED slot, so out-of-order or duplicate async
    // completions (which happen because images load via mixed fast/URL-fallback
    // paths and shared S3 URLs) can no longer be mis-paired into the wrong slot,
    // and selection is stable from the start. Each load is tagged with its source
    // index (restoreIndex) and writes only to its own slot.
    _preCreateRestoreSlots() {
        const pr = this.pendingVideoRestore;
        if (!pr || pr._slotsCreated) return;
        this.videos = pr.videos.map(v => ({
            fileName: v.fileName,
            staticURL: v.staticURL,
            isImage: v.isImage || false,
            imageFileID: v.imageFileID,
            videoData: null,
        }));
        pr._slotsCreated = true;
        pr.loadingIndex = 0;
        const ti = pr.targetIndex;
        this.currentVideoIndex = (ti >= 0 && ti < this.videos.length) ? ti : 0;
        this.updateVideoSelector();
    }

    continueVideoRestore(loadedVideoData) {
        if (!this.pendingVideoRestore) return;
        const pr = this.pendingVideoRestore;
        const total = pr.videos.length;

        // Identity-based assignment: a completion carries the source index it was
        // started for (_restoreIndex). Write it ONLY to its own slot, never to a
        // positional "next" slot. A stale/duplicate completion for an
        // already-filled slot is simply dropped.
        const idx = loadedVideoData?._restoreIndex;
        console.log(`[VideoRestore] completion for slot ${idx}: filename=${loadedVideoData?.filename}, loadingIndex=${pr.loadingIndex}/${total}`);
        if (idx !== undefined && idx >= 0 && idx < this.videos.length && !this.videos[idx].videoData) {
            this.videos[idx].videoData = loadedVideoData;
        }

        // Only advance/start the next load when the slot we are CURRENTLY waiting
        // for (loadingIndex) is resolved. A straggler completion for a different
        // slot must not advance the chain or kick off a duplicate load.
        const cur = this.videos[pr.loadingIndex];
        if (!cur || !(cur.videoData || cur._restoreFailed)) {
            return; // straggler — keep waiting for loadingIndex's own completion
        }
        while (pr.loadingIndex < total &&
               (this.videos[pr.loadingIndex].videoData || this.videos[pr.loadingIndex]._restoreFailed)) {
            pr.loadingIndex++;
        }
        if (pr.loadingIndex < total) {
            this.loadVideoFromEntry(pr.videos[pr.loadingIndex], pr.loadingIndex);
        } else {
            this._finalizeVideoRestore();
        }
    }

    // Compact out any slots whose load failed, apply the (possibly shifted) target
    // selection, and clear restore state. Selection is authoritative here — the
    // saved currentVideoIndex always wins, never a late add.
    _finalizeVideoRestore() {
        const pr = this.pendingVideoRestore;
        if (!pr) return;
        const targetIndex = pr.targetIndex;
        let target = targetIndex;
        const kept = [];
        for (let i = 0; i < this.videos.length; i++) {
            const slot = this.videos[i];
            if (slot._restoreFailed && !slot.videoData) {
                if (i < targetIndex) target--; // a removed-before-target slot shifts target left
                continue;
            }
            delete slot._restoreFailed;
            kept.push(slot);
        }
        this.videos = kept;
        delete this.pendingVideoRestore;
        console.log(`[VideoRestore] All slots resolved. ${this.videos.length} kept, selecting targetIndex=${target}`);
        this.logVideoArrayState();
        const finalTarget = (target >= 0 && target < this.videos.length) ? target : 0;
        // Force selectVideo to (re)apply the videoData/selection unconditionally.
        this.currentVideoIndex = -1;
        if (this.videos.length > 0) {
            this.selectVideo(finalTarget);
        }
        this.ensureVideoSelectorUpdated();

        // Re-apply auto-tracking once videoData is available. finishDeserialization
        // runs deserializeAutoTracking before the async video load completes, so it
        // bails out early on the first pass (no videoData). Any saved track
        // counts, not only the active one, and so does a track that has only
        // hidden sections, or points that hidden sections cover.
        const saved = Sit.autoTracking;
        const savedTracks = Array.isArray(saved?.tracks) && saved.tracks.length ? saved.tracks : (saved ? [saved] : []);
        if (savedTracks.some(track => track?.trackedPositions?.length > 0 || track?.hiddenSpans?.length > 0
            || track?.hiddenPoints?.length > 0)) {
            import("../CObjectTracking").then(m => {
                m.deserializeAutoTracking(Sit.autoTracking);
            });
        }
    }

    logVideoArrayState() {
        console.log(`[VideoState] videos array (${this.videos.length} entries):`);
        this.videos.forEach((v, i) => {
            const vd = v.videoData;
            console.log(`  [${i}] "${v.fileName}" - hasVideoData=${!!vd}, frames=${vd?.frames}, imageCache=${vd?.imageCache?.length}, groups=${vd?.groups?.length}, loaded=${vd?.loaded}`);
        });
        console.log(`[VideoState] currentVideoIndex=${this.currentVideoIndex}, this.videoData.filename=${this.videoData?.filename}`);
    }

    isValidVideoURL(url) {
        if (typeof url !== 'string' || !url) return false;
        // Same-origin media paths are valid web URLs, including saved scenes
        // served through a local preview proxy. They do not need a working folder.
        if (url.startsWith('/') && !url.startsWith('//')) return true;
        if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
            return true;
        }
        // Local working-folder videos are stored as relative paths like "local/media/foo.mp4".
        const {FileManager} = require("../Globals");
        return !!FileManager?.directoryHandle && typeof url === "string" && !url.startsWith("/");
    }
    
    /**
     * Restores/loads a video entry from serialized multi-video state.
     *
     * For remote media, `entry.staticURL` (or fallback `entry.fileName`) may be a Sitrec reference.
     * This method resolves it to a temporary fetch URL while preserving the original stable reference
     * for subsequent serialization (`staticURL`).
     *
     * @param {{
     *   fileName: string,
     *   staticURL?: string,
     *   isImage?: boolean,
     *   imageFileID?: string
     * }} entry
     * @returns {Promise<void>}
     */
    async loadVideoFromEntry(entry, restoreIndex = undefined) {
        // First restore load: pre-create all output slots so completions assign by
        // identity (their own source index) rather than by arrival order.
        if (this.pendingVideoRestore && !this.pendingVideoRestore._slotsCreated) {
            this._preCreateRestoreSlots();
        }
        // During a restore, every load carries the index of the slot it fills. The
        // initial trigger calls loadVideoFromEntry(videos[0]) with no index, so fall
        // back to the current loadingIndex (0 at the start).
        if (restoreIndex === undefined && this.pendingVideoRestore) {
            restoreIndex = this.pendingVideoRestore.loadingIndex ?? 0;
        }
        const nextIdx = restoreIndex ?? this.videos.length;
        const storedRef = entry.staticURL || Sit.loadedFiles?.[entry.fileName] || entry.fileName;
        console.log(`[VideoLoad] loadVideoFromEntry[${nextIdx}]: "${entry.fileName}", isImage=${entry.isImage}, source=${storedRef?.substring(0, 80)}...`);
        const { FileManager } = require("../Globals");

        if (entry.isImage) {
            const imageFileID = entry.imageFileID || entry.fileName;
            const fileEntry = FileManager.list[imageFileID] || FileManager.list[entry.fileName];

            // Use .original which contains the ArrayBuffer (not .data which may be the parsed Image object)
            if (fileEntry && fileEntry.original) {
                console.log(`[VideoLoad] Loading image[${nextIdx}] from FileManager (id=${imageFileID})`);
                Globals.pendingActions++;
                const ext = entry.fileName.split('.').pop().toLowerCase();
                const mimeType = ext === 'png' ? 'image/png' :
                                ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' :
                                ext === 'gif' ? 'image/gif' :
                                ext === 'webp' ? 'image/webp' : 'image/png';
                const blob = new Blob([fileEntry.original], { type: mimeType });
                const blobURL = URL.createObjectURL(blob);
                const img = new Image();
                img.onload = () => {
                    console.log(`[VideoLoad] Image[${nextIdx}] loaded: ${img.width}x${img.height}`);
                    this.makeImageVideo(entry.fileName, img, false, imageFileID, undefined, false, restoreIndex);
                    this.imageFileID = imageFileID;
                    // NOTE: Don't call loadedCallback here - CVideoImageData constructor
                    // already queues it via queueMicrotask. Calling it twice would
                    // corrupt the video array by adding duplicate entries.
                };
                img.onerror = (err) => {
                    console.error(`[VideoLoad] Failed to load image[${nextIdx}] "${entry.fileName}":`, err);
                    Globals.pendingActions--;
                    this.skipCurrentVideoRestore();
                };
                img.src = blobURL;
                return;
            }

            const url = await resolveURLForFetch(storedRef).catch(error => {
                console.error(`[VideoLoad] Failed to resolve image[${nextIdx}] "${entry.fileName}":`, error);
                return null;
            });
            if (this.isValidVideoURL(url)) {
                console.log(`[VideoLoad] Loading image[${nextIdx}] from URL fallback: ${url.substring(0, 80)}...`);
                this.newVideo(url, false, storedRef, restoreIndex);
            } else {
                console.warn(`[VideoLoad] Cannot restore image[${nextIdx}] "${entry.fileName}" - source unavailable`);
                this.skipCurrentVideoRestore();
            }
        } else {
            const isImportedLocalPath = FileManager?.isLikelyImportedLocalAssetPath?.(storedRef);
            if (isImportedLocalPath) {
                const hasWorkingFolder = await FileManager.ensureWorkingFolderForImportedLocalAsset(storedRef);
                if (!hasWorkingFolder) {
                    console.warn(`[VideoLoad] Cannot restore video[${nextIdx}] "${entry.fileName}" - Local Sitch Folder is required`);
                    this.skipCurrentVideoRestore();
                    return;
                }

                try {
                    await FileManager.getWorkingFolderFileHandle(storedRef, {create: false});
                } catch (error) {
                    if (error?.name === "NotFoundError") {
                        FileManager.showMissingLocalAssetInSelectedFolder(storedRef, error);
                        this.skipCurrentVideoRestore();
                        return;
                    }
                    throw error;
                }
            }

            const url = await resolveURLForFetch(storedRef).catch(error => {
                console.error(`[VideoLoad] Failed to resolve video[${nextIdx}] "${entry.fileName}":`, error);
                return null;
            });
            if (this.isValidVideoURL(url)) {
                console.log(`[VideoLoad] Loading video[${nextIdx}] from URL: ${url.substring(0, 80)}...`);
                this.newVideo(url, false, storedRef, restoreIndex);
            } else {
                console.warn(`[VideoLoad] Cannot restore video[${nextIdx}] "${entry.fileName}" - invalid URL (local files must be re-imported)`);
                this.skipCurrentVideoRestore();
            }
        }
    }

    skipCurrentVideoRestore() {
        if (!this.pendingVideoRestore) return;
        const pr = this.pendingVideoRestore;
        const total = pr.videos.length;

        // Mark the slot we were loading as failed so the index-based chain skips it
        // (it is compacted out at finalize). Then advance exactly like a completion.
        if (pr.loadingIndex < this.videos.length) {
            this.videos[pr.loadingIndex]._restoreFailed = true;
        }
        console.warn(`[VideoRestore] Skipping slot ${pr.loadingIndex} ("${pr.videos[pr.loadingIndex]?.fileName}")`);

        while (pr.loadingIndex < total &&
               (this.videos[pr.loadingIndex].videoData || this.videos[pr.loadingIndex]._restoreFailed)) {
            pr.loadingIndex++;
        }
        if (pr.loadingIndex < total) {
            this.loadVideoFromEntry(pr.videos[pr.loadingIndex], pr.loadingIndex);
        } else {
            this._finalizeVideoRestore();
        }
    }

    errorCallback(err, isDeferral = false) {
        if (this.videoData?._loadingId) {
            VideoLoadingManager.completeLoading(this.videoData._loadingId);
        }
        if (this.videoLoadPending || this.pendingVideoRestore) {
            Globals.pendingActions--;
            this.videoLoadPending = false;
        }
        if (this.videoData) {
            this.videoData.error = true;
        }
        if (this.overlay) {
            this.overlay.removeText("videoLoading")
            this.showOverlay();
            if (isDeferral) {
                // The first attempt expectedly bailed (e.g. a URL pre-fetch on a
                // sitch reload that's about to be served via uploadFile from the
                // loadedFiles dispatch). Showing "Error Loading" here scares the
                // user when nothing is actually wrong — keep the LOADING text
                // until the deferred path either completes or genuinely fails.
                this.overlay.addText("videoLoading", "LOADING", 50, 50, 5, "#f0f000");
            } else {
                this.overlay.addText("videoError", "Error Loading", 50, 45, 5, "#f0f000", "center")
                this.overlay.addText("videoErrorName", this.fileName, 50, 55, 1.5, "#f0f000", "center")
            }
        }

        // If we are in a restore sequence, an error means we should probably skip this video
        // and try to load the rest, rather than stalling the entire chain.
        if (this.pendingVideoRestore && !isDeferral) {
            console.warn(`[VideoRestore] Error loading video "${this.fileName}", skipping and continuing restore...`);
            this.skipCurrentVideoRestore();
        }
    }

    onMouseWheel(e) {

        if (this.overlayView !== undefined) {
            // if this is an overlay view, then we don't want to zoom
            // as the overlay view is not zoomable
            // so we just pass the event to the overlaid view
            if (this.overlayView.onMouseWheel !== undefined) {
                this.overlayView.onMouseWheel(e);
            }
            return;
        }

        const scale = wheelZoomFactor(e, "video");
        if (scale !== 1) this.zoomAtMouse(scale);
    }

    zoomAtMouse(scale) {
        if (this.in.zoom !== undefined) {
            const oldZoom = this.in.zoom.v0 / 100;
            const newZoom = oldZoom * scale; // scale < 1 = scroll down = zoom out

            // Zoom around cursor: adjust panOffset to keep mouse position stable
            if (this.mouse && this.videoWidth > 0 && this.videoHeight > 0) {
                const [mouseVX, mouseVY] = this.canvasToVideoCoords(this.mouse.anchorX, this.mouse.anchorY);
                const mouseFracX = mouseVX / this.videoWidth;
                const mouseFracY = mouseVY / this.videoHeight;
                const ratio = oldZoom / newZoom;
                this.panOffsetX = (mouseFracX - 0.5) * (1 - ratio) + this.panOffsetX * ratio;
                this.panOffsetY = (mouseFracY - 0.5) * (1 - ratio) + this.panOffsetY * ratio;
            }

            const videoZoom = this.in.zoom ?? NodeMan.get("videoZoom", false);
            if (videoZoom !== undefined) {
                videoZoom.setValue(newZoom * 100);
            }
            this.clampPanOffset();
        } else {
            // Fallback to pos-based zoom when no zoom input
            this.zoomView(scale);
        }
    }


    // Check if mouse position is over a tracking overlay control point
    _isOverOverlayControl(canvasX, canvasY) {
        const trackingOverlay = NodeMan.get("trackingOverlay", false);
        if (trackingOverlay && trackingOverlay.draggable
            && trackingOverlay.draggable.some(d => d.isWithin(canvasX, canvasY))) return true;
        const cameras = NodeMan.get("lookView", false)?.lookSystem?.cameras ?? [{}];
        return cameras.some(camera => {
            const fit = cameraSource("fitCameraPoints", camera.cameraIndex);
            return fit?.overlayView === this && fit.enabled && fit.pointNear(canvasX, canvasY);
        });
    }

    setupMouseHandler() {
        this.mouse = new CMouseHandler(this, {

            down: (e) => {
                if (e.button === 0) {
                    this.fixCrosshair();
                }
            },

            move: (e) => {
                // Show grab cursor when hovering over a tracking overlay control point
                const overControl = this._isOverOverlayControl(this.mouse.x, this.mouse.y);
                this.canvas.style.cursor = overControl ? 'grab' : '';
            },

            wheel: (e) => this.onMouseWheel(e),
            pinch: scale => { this.zoomAtMouse(scale); setRenderOne(true); },

            drag: (e) => {
                if (this.in.zoom !== undefined) {
                    // Pan via panOffset when using videoZoom
                    this.getSourceAndDestCoords();
                    // Convert mouse pixel delta to video-fraction delta
                    this.panOffsetX -= (this.mouse.dx / this.dWidth) * (this.sWidth / this.videoWidth);
                    this.panOffsetY -= (this.mouse.dy / this.dHeight) * (this.sHeight / this.videoHeight);
                    this.clampPanOffset();
                } else {
                    // Pos-based pan when no zoom input
                    const moveX = this.mouse.dx / this.widthPx;
                    const moveY = this.mouse.dy / this.widthPx
                    this.posLeft += moveX
                    this.posRight += moveX
                    this.posTop += moveY
                    this.posBot += moveY
                }
                setRenderOne(true);
            },


            rightDrag: () => {
                if (par.playbackLocked) return;
                const slider = NodeMan.get("FrameSlider", false);
                if (slider) slider.scrubbing = true;
                this.scrubFrame += this.mouse.dx / 4
                if (this.scrubFrame >= 1.0 || this.scrubFrame <= -1.0) {
                    const whole = Math.floor(this.scrubFrame)
                    par.frame += whole
                    this.scrubFrame -= whole;
                }

                setRenderOne(true);
            },

            up: () => NodeMan.get("FrameSlider", false)?.endScrub?.(),

            centerDrag: (e) => {
                if (this.in.zoom !== undefined) {
                    // Zoom via videoZoom when using zoom input
                    const scale = 100 / (100 - this.mouse.dx);
                    const oldZoom = this.in.zoom.v0 / 100;
                    const newZoom = oldZoom * scale;
                    const videoZoom = this.in.zoom ?? NodeMan.get("videoZoom", false);
                    if (videoZoom !== undefined) {
                        videoZoom.setValue(newZoom * 100);
                    }
                    this.clampPanOffset();
                } else {
                    this.zoomView(100 / (100 - this.mouse.dx))
                }
            },

            dblClick: (e) => {
                this.panOffsetX = 0;
                this.panOffsetY = 0;
                if (this.in.zoom !== undefined) {
                    const videoZoom = this.in.zoom ?? NodeMan.get("videoZoom", false);
                    if (videoZoom !== undefined) {
                        videoZoom.setValue(100);
                    }
                }
                this.defaultPosition();
            },

            contextMenu: (e) => {
                // Show Video Adjustments as a context menu at click position
                if (!Globals.menuBar || !guiMenus.video || !CustomManager) return;
                const adjFolder = guiMenus.video.folders.find(
                    f => (f._title?.textContent || f.$title?.textContent) === 'Video Adjustments'
                );
                if (!adjFolder) return;
                const menu = Globals.menuBar.createStandaloneMenu(
                    "Video Adjustments", e.clientX, e.clientY, false
                );
                if (!menu) return;
                if (menu._escapeKeyHandler) {
                    document.removeEventListener('keydown', menu._escapeKeyHandler);
                    menu._escapeKeyHandler = null;
                }
                this.updateVideoAdjustmentHelperVisibility();
                const destroyMenu = menu.destroy.bind(menu);
                menu.destroy = (...args) => {
                    const result = destroyMenu(...args);
                    this.updateVideoAdjustmentHelperVisibility();
                    return result;
                };
                CustomManager.setupDynamicMirroring(adjFolder, menu);
                this.updateVideoAdjustmentHelperVisibility();
            }

        })
    }

    toSerializeCNodeVideoView = ["posLeft", "posRight", "posTop", "posBot", "panOffsetX", "panOffsetY", "lockToInFrame"]

    modSerialize() {
        const result = {
            ...super.modSerialize(),
            ...this.simpleSerialize(this.toSerializeCNodeVideoView),
            exifPanel: this.exifInfoPanel.getState(),
        };
        if (this.videos && this.videos.length > 1) {
            result.currentVideoIndex = this.currentVideoIndex;
        }
        if (this.startOffsetSeconds) result.startOffsetSeconds = this.startOffsetSeconds;
        if (this.timelineClip && !this.isMirrorView) result.timelineClip = {...this.timelineClip};
        // Only for a variable-frame-rate video. Its presence also records that the saved
        // frame numbers belong to this setting; a save without it predates the VFR Fix,
        // and settleVFR converts its frame numbers.
        if (this.videoFrameTiming()?.variable) result.vfrFix = this.vfrFix;
        return result;
    }

    modDeserialize(v) {
        super.modDeserialize(v)
        const timing = [this.startOffsetSeconds, this.lockToInFrame, this.timelineClip];
        this.timelineClip = readTimelineClip(v.timelineClip);
        // modSerialize leaves out an offset of 0, so a missing offset is 0. Otherwise a
        // chapter switch keeps the offset of the chapter before it.
        this.startOffsetSeconds = Number.isFinite(v.startOffsetSeconds) ? v.startOffsetSeconds : 0;
        // Selecting different footage resets the crop. Apply the saved framing afterwards.
        if (v.currentVideoIndex !== undefined && this.videos && this.videos.length > 1) {
            this.selectVideo(v.currentVideoIndex);
        }
        this.simpleDeserialize(v, this.toSerializeCNodeVideoView)
        // A clip that is still loading gets the new timing from loadedCallback.
        if (this.videoData && (timing[0] !== this.startOffsetSeconds || timing[1] !== this.lockToInFrame || timing[2] !== this.timelineClip)) {
            this.refreshClipTiming();
        }
        if (typeof v.vfrFix === "boolean") {
            this.vfrFix = v.vfrFix;
            this.vfrFixSaved = true;
        }
        this.positioned = true;
        // Floating EXIF panel state (open/closed, position, size, compact/raw). Only
        // STASHED here, because CNodeView's constructor calls applyEarlyMods(), which
        // dispatches to this override before our own constructor body has created
        // exifInfoPanel — touching the panel here would abort construction. Whichever
        // runs second (this call on the normal path, or the constructor) applies it.
        if (v.exifPanel !== undefined) this.exifPanelState = v.exifPanel;
        this.applyEXIFPanelState();
    }

    // Restoring the panel is safe before the media has loaded: it just reads "no EXIF"
    // until loadedCallback's refreshEXIFUI() feeds it the image's metadata.
    applyEXIFPanelState() {
        if (!this.exifInfoPanel) return;    // early modDeserialize, panel not built yet
        this.exifInfoPanel.setState(this.exifPanelState);
        this.updateEXIFInfoButton();
    }

    disposeVideoData() {
        if (this.videoData) {
            const isInArray = this.videos.some(v => v.videoData === this.videoData);
            if (isInArray) {
                this.videoData = null;
            } else {
                this.videoData.stopStreaming()
                this.videoData.dispose();
                this.videoData = null;
            }
        }
        this.staticURL = undefined; // clear the static URL, so we will rehost any dropped file
        this.dispatchVideoAvailabilityChanged();
    }

    addVideoEntry(fileName, staticURL = undefined, isImage = false, imageFileID = undefined, videoData = undefined) {
        const vd = videoData || this.videoData;
        const newIndex = this.videos.length;
        console.log(`[VideoEntry] Adding video[${newIndex}]: "${fileName}"`);
        console.log(`[VideoEntry]   videoData: filename=${vd?.filename}, frames=${vd?.frames}, imageCache.length=${vd?.imageCache?.length}, groups=${vd?.groups?.length}`);

        const entry = {
            fileName: fileName,
            staticURL: staticURL,
            isImage: isImage,
            imageFileID: imageFileID,
            videoData: vd
        };
        this.videos.push(entry);
        this.currentVideoIndex = newIndex;
        console.log(`[VideoEntry] currentVideoIndex now ${this.currentVideoIndex}`);
        this.updateVideoSelector();
        return entry;
    }

    getCurrentVideoEntry() {
        if (this.currentVideoIndex >= 0 && this.currentVideoIndex < this.videos.length) {
            return this.videos[this.currentVideoIndex];
        }
        return null;
    }

    updateCurrentVideoEntry() {
        if (this.videoLoadPending || this.pendingVideoRestore) {
            return;
        }
        const entry = this.getCurrentVideoEntry();
        if (entry) {
            entry.staticURL = this.staticURL;
            entry.videoData = this.videoData;
            if (this.imageFileID) {
                entry.imageFileID = this.imageFileID;
            }
        }
    }

    selectVideo(index) {
        if (index < 0 || index >= this.videos.length) return;
        if (index === this.currentVideoIndex) return;

        console.log(`[VideoSwitch] ========== Switching from video[${this.currentVideoIndex}] to video[${index}] ==========`);
        this.logVideoArrayState();

        this.updateCurrentVideoEntry();

        this.currentVideoIndex = index;
        const entry = this.videos[index];
        const vd = entry.videoData;

        console.log(`[VideoSwitch] Target video[${index}]:`);
        console.log(`[VideoSwitch]   fileName: "${entry.fileName}"`);
        console.log(`[VideoSwitch]   videoData: filename=${vd?.filename}, frames=${vd?.frames}`);
        console.log(`[VideoSwitch]   imageCache: length=${vd?.imageCache?.length}, type=${vd?.imageCache?.constructor?.name}`);
        console.log(`[VideoSwitch]   groups: ${vd?.groups?.length}, chunks: ${vd?.chunks?.length}`);
        console.log(`[VideoSwitch]   loaded: ${vd?.loaded}, percentLoaded: ${vd?.percentLoaded}`);

        this.fileName = entry.fileName;
        setFilenameOverlaySource(this.fileName ?? vd?.filename);
        this.staticURL = entry.staticURL;
        this.videoData = entry.videoData;
        this.imageFileID = entry.imageFileID || null;
        this.invalidateELAResult();

        this.positioned = false;
        this.defaultPosition();
        if (this.timelineClip || this.startOffsetSeconds || (!this.ownsTimeline && NodeMan.get("video", false)?.startOffsetSeconds)) this.refreshClipTiming();
        this._lastSwitchDebug = true;
        setRenderOne(true);

        this.updateVideoSelector();
        this.updateRotationDropdown();
        this.refreshEXIFUI();
    }

    getVideoDisplayName(entry, index) {
        if (!entry || !entry.fileName) return `Video ${index + 1}`;
        let name = entry.fileName;
        if (name.includes('/')) {
            name = name.split('/').pop();
        }
        if (name.length > 30) {
            name = name.substring(0, 27) + "...";
        }
        return name;
    }

    updateVideoSelector() {
        console.log(`[VideoSelector] updateVideoSelector called: guiMenus.view=${!!guiMenus.view}, videos.length=${this.videos.length}`);

        if (!guiMenus.view) {
            console.log(`[VideoSelector] Skipping - guiMenus.view not available`);
            return;
        }

        if (this.videos.length <= 1) {
            console.log(`[VideoSelector] Skipping - only ${this.videos.length} video(s)`);
            if (this.videoSelectorController) {
                this.videoSelectorController.destroy();
                this.videoSelectorController = null;
            }
            return;
        }

        const options = {};
        for (let i = 0; i < this.videos.length; i++) {
            options[this.getVideoDisplayName(this.videos[i], i)] = i;
        }

        if (this.videoSelectorController) {
            this.videoSelectorController.destroy();
        }

        this.currentVideoSelection = this.currentVideoIndex;
        console.log(`[VideoSelector] Creating selector with ${Object.keys(options).length} options`);
        this.videoSelectorController = guiMenus.video.add(this, "currentVideoSelection", options)
            .name(t("videoView.currentVideo.label") + this.viewMenuSuffix())
            .tooltip(t("videoView.currentVideo.tooltip"))
            .onChange((value) => {
                this.selectVideo(value);
            });
        console.log(`[VideoSelector] Selector created: ${!!this.videoSelectorController}`);
    }

    ensureVideoSelectorUpdated(retries = 10) {
        if (guiMenus.view) {
            this.updateVideoSelector();
            this.setupRotationDropdown();
            this.setupClipTimingControls();
            this.refreshEXIFUI();
        } else if (retries > 0) {
            setTimeout(() => this.ensureVideoSelectorUpdated(retries - 1), 100);
        }
    }

    /**
     * Set up the video rotation dropdown in the View menu
     * Allows user to rotate video by 0°, 90° CW, 180°, or 90° CCW
     */
    setupRotationDropdown() {
        if (!guiMenus.view) return;

        // Destroy existing controller if it exists
        if (this.rotationController) {
            this.rotationController.destroy();
            this.rotationController = null;
        }

        // Only show rotation dropdown if we have video data
        if (!this.videoData) return;

        // Rotation options: display name -> degrees value
        const rotationOptions = {
            "0°": 0,
            "90° CW": 90,
            "180°": 180,
            "90° CCW": 270
        };

        // Get current rotation from video data
        this.currentRotation = this.videoData.userRotation || 0;

        this.rotationController = guiMenus.video.add(this, "currentRotation", rotationOptions)
            .name(t("videoView.videoRotation.label") + this.viewMenuSuffix())
            .tooltip(t("videoView.videoRotation.tooltip"))
            .onChange((value) => {
                if (this.videoData) {
                    this.videoData.setUserRotation(value);
                    this.positioned = false;  // Force layout recalculation
                    setRenderOne(true);
                }
            });
        // Re-registering under the same key rebuilds the header row rather than adding a second
        // one — this controller is destroyed and rebuilt on every video load (above).
        this.rotationController.shareAs(viewMenuKey(this.id, "rotation"));
    }

    // True for views that just re-show another view's videoData (see CNodeMirrorVideoView).
    // A prototype getter rather than an instance flag, so it is already answerable while the
    // base constructor runs. Such a view has no media of its own, so it must not add its own
    // copies of the shared Video-menu controls.
    get isMirrorView() { return false; }

    // Suffix used to distinguish this view's controls in the shared Video menu.
    // Empty for the primary "video" view, " (2)" etc. for secondary views.
    viewMenuSuffix() {
        return this.id === "video" ? "" : " (" + videoNumber(this.id) + ")";
    }

    refreshClipTiming() {
        if (Sit.framesFromVideo && Sit.videoFrames && GlobalDateTimeNode) updateSitFrames();
        setRenderOne(true);
    }

    removeClipTimingControls() {
        for (const key of ["offsetController", "jumpController", "lockToInFrameController"]) {
            this[key]?.destroy();
            this[key] = null;
        }
    }

    setupClipTimingControls() {
        if (!guiMenus.video || !this.videoData || this.isMirrorView) return;
        if (!this.offsetController) {
            const label = "Video " + videoNumber(this.id);
            this.offsetController = guiMenus.video.add(this, "startOffsetSeconds", undefined, undefined, 0.001)
                .name(label + " start (s)").listen()
                .tooltip("Seconds from the scene start, or from In when locked. Positive starts later. Negative skips footage.")
                .onFinishChange(() => {
                    this.refreshClipTiming();
                    markSitchDirty();
                });
            this.jumpController = guiMenus.video.add({jump: () => {
                par.paused = true;
                par.frame = Math.min(Sit.bFrame, Math.max(Sit.aFrame, clipStart(this, Sit)));
                setRenderOne(true);
            }}, "jump").name("Go to " + label + " start");
        }
        if (this.id === "video") return;       // primary defines the timeline
        if (this.lockToInFrameController) return;

        this.lockToInFrameController = guiMenus.video.add(this, "lockToInFrame")
            .name("Lock to In Frame" + this.viewMenuSuffix())
            .tooltip("Play this video relative to the in frame (set with the I key). " +
                "The start offset is added to the in frame.")
            .onChange(() => {
                this.refreshClipTiming();
                markSitchDirty();
            });
    }

    /**
     * Update rotation dropdown to reflect current video's rotation
     * Called when switching between videos
     */
    updateRotationDropdown() {
        if (this.rotationController && this.videoData) {
            this.currentRotation = this.videoData.userRotation || 0;
            this.rotationController.updateDisplay();
        }
    }

    getCurrentImportMetadata() {
        return this.videoData?.importMetadata ?? null;
    }

    applyCurrentEXIFCameraPosition() {
        const metadata = this.getCurrentImportMetadata();
        if (!metadata) {
            console.log("[EXIF] No imported metadata is available for the current image");
            return;
        }

        const applied = applyImportedImageMetadata(
            metadata,
            this.fileName ?? this.videoData?.filename ?? ""
        );

        if (!applied) {
            return;
        }

        metadata.applied = {
            ...(metadata.applied ?? {}),
            ...applied,
        };

        this.refreshEXIFUI();
    }

    toggleEXIFInfoPanel() {
        this.syncEXIFInfoPanel();
        this.exifInfoPanel.toggle();
    }

    // Push the given media's EXIF and container/stream info into the panel. Defaults to the
    // currently selected video, but loadedCallback passes its own videoData explicitly
    // because this.videoData isn't necessarily assigned yet at that point.
    syncEXIFInfoPanel(videoData = this.videoData) {
        this.exifInfoPanel.setMetadata(
            videoData?.importMetadata ?? null,
            this.fileName ?? videoData?.filename ?? "",
            videoData?.getMediaInfo?.() ?? null
        );
    }

    // True once this view actually holds a video or image. The Video menu is shared by every
    // video view, so an empty one must not contribute an entry to it.
    hasMedia() {
        return this.videos?.length > 0 || !!this.videoData;
    }

    // Unlike the EXIF-GPS button, this one is NOT gated on the media having EXIF — every video
    // has size/fps/codec/bitrate to show even when it carries no EXIF at all. It IS gated on
    // the view holding media. While it exists the controller is relabelled in place rather
    // than recreated, so toggling the panel doesn't shuffle its position in the menu.
    updateEXIFInfoButton() {
        if (!guiMenus.video) return;
        if (this.isMirrorView) return;   // the view it mirrors already owns this button

        if (!this.hasMedia()) {
            if (this.exifInfoButtonController) {
                this.exifInfoButtonController.destroy();
                this.exifInfoButtonController = null;
            }
            return;
        }

        const label = (this.exifInfoPanel.visible ? "Hide EXIF/Metadata" : "Show EXIF/Metadata")
            + this.viewMenuSuffix();

        if (this.exifInfoButtonController) {
            this.exifInfoButtonController.name(label);
            return;
        }

        this.exifInfoButtonController = guiMenus.video.add(this, "toggleEXIFInfoPanel")
            .name(label)
            .tooltip("Show or hide a panel with the file's metadata: picture size, frame rate, codec, and any EXIF data such as the camera, capture date and GPS position.");
        this.exifInfoButtonController.shareAs(viewMenuKey(this.id, "exifPanel"));
    }

    // Single convergence point for the EXIF UI: an open panel follows the currently
    // selected media, and both Video-menu entries follow from that.
    refreshEXIFUI(videoData = this.videoData) {
        this.syncEXIFInfoPanel(videoData);
        this.updateEXIFPositionButton();
        this.updateEXIFInfoButton();
    }

    updateEXIFPositionButton() {
        if (!guiMenus.video) return;

        if (this.exifPositionController) {
            this.exifPositionController.destroy();
            this.exifPositionController = null;
        }

        const metadata = this.getCurrentImportMetadata();
        if (!metadata?.placement?.hasLocation) return;

        this.exifPositionController = guiMenus.video.add(this, "applyCurrentEXIFCameraPosition")
            .name(t("videoView.setCameraToExifGps.label"))
            .tooltip(t("videoView.setCameraToExifGps.tooltip"));
    }

    // Ask the user what to do when media is dropped/imported while a video or
    // image is already loaded. Returns "add", "replace", or "cancel" (cancel is
    // also returned on Escape / backdrop dismissal). Uses the shared custom
    // showChoice dialog rather than a native confirm() (which blocks the main
    // thread and stalls automation).
    async promptAddOrReplace() {
        return showChoice("A video or image is already loaded. What would you like to do with the new one?", {
            title: "Media Already Loaded",
            cancelValue: "cancel",
            options: [
                {
                    label: "Replace",
                    description: "Remove the current video/image and use the new one instead.",
                    value: "replace",
                    color: "#b8860b",
                },
                {
                    label: "Add",
                    description: "Keep both — switch between them in the Video view's selector.",
                    value: "add",
                    primary: true,
                    color: "#388e3c",
                },
                {
                    label: "Cancel",
                    description: "Don't import the new video/image.",
                    value: "cancel",
                    cancel: true,
                },
            ],
        });
    }

    removeVideo(index) {
        if (index < 0 || index >= this.videos.length) return;

        const removedEntry = this.videos.splice(index, 1)[0];

        // Dispose the removed video's data
        if (removedEntry && removedEntry.videoData) {
            removedEntry.videoData.stopStreaming?.();
            removedEntry.videoData.dispose?.();
        }

        if (this.videos.length === 0) {
            this.currentVideoIndex = -1;
            this.videoData = null;
        } else if (this.currentVideoIndex >= this.videos.length) {
            this.currentVideoIndex = this.videos.length - 1;
            this.selectVideo(this.currentVideoIndex);
        } else if (index === this.currentVideoIndex) {
            this.selectVideo(this.currentVideoIndex);
        } else if (index < this.currentVideoIndex) {
            this.currentVideoIndex--;
        }

        this.invalidateELAResult();
        this.updateVideoSelector();
        this.refreshEXIFUI();
        this.dispatchVideoAvailabilityChanged();
    }

    disposeAllVideos() {
        for (const entry of this.videos) {
            if (entry.videoData) {
                entry.videoData.stopStreaming?.();
                entry.videoData.dispose?.();
            }
        }
        this.videos = [];
        this.currentVideoIndex = -1;
        this.videoData = null;
        this.refreshEXIFUI();
        this.invalidateELAResult();
        this.updateVideoSelector();
        this.dispatchVideoAvailabilityChanged();
    }

    /**
     * Ask, then remove. Destructive and not undoable - a painted mask, a manual track and any
     * analysis keyed to this footage go with it - so it asks first, which dropping a video
     * never has to.
     */
    async promptRemoveVideo() {
        const name = this.videos.length > 1
            ? `${this.videos.length} videos`
            : `"${this.currentVideoName() ?? this.fileName ?? "this video"}"`;
        const yes = await showConfirm(
            `Remove ${name} from this view?\n\n`
            + "The view returns to the state it was in before any video was loaded, and the "
            + "sitch's own start time and duration come back. Anything measured from the "
            + "footage - a painted mask, tracking, an analysis - is not kept.",
            {title: "Remove Video", yesLabel: "Remove", noLabel: "Cancel"});
        if (!yes) return;
        this.removeAllVideosAndReset();
    }

    /** The selected entry's own name, for the confirmation text. */
    currentVideoName() {
        return this.videos[this.currentVideoIndex]?.fileName;
    }

    /**
     * Remove every video from this view and leave it as though none had ever been loaded.
     *
     * Per VIEW rather than global: the second video view owns its own media and gets its own
     * menu entry, so removing the primary video must not silently take the other one with it.
     *
     * disposeAllVideos() already does the media half - decoders, audio, the videos array, the
     * selector, the EXIF panel and the availability event. What it does NOT do is the part that
     * makes this "never loaded" rather than "emptied": the file registration, the timeline the
     * video took over, the sitch's record of what to reload, and the view's own visibility.
     */
    removeAllVideosAndReset() {
        // Read the names BEFORE disposeAllVideos empties the array.
        const fileNames = this.videos.map((e) => e.fileName).filter((n) => typeof n === "string");

        this.stopStreaming();
        this.disposeAllVideos();
        this.removeClipTimingControls();
        const hadOffset = this.startOffsetSeconds || this.timelineClip;
        this.timelineClip = undefined;
        this.startOffsetSeconds = 0;
        if (!this.ownsTimeline && (hadOffset || NodeMan.get("video", false)?.startOffsetSeconds)) this.refreshClipTiming();

        // Only the files this view brought in. A DROPPED video is registered in FileManager
        // under its own name (DragDropHandler), where it would otherwise be written into the
        // next save; one loaded from a URL never enters FileManager at all, so exists() is what
        // separates the two rather than the file's kind.
        for (const name of fileNames) {
            if (FileManager.exists(name)) {
                FileManager.remove(name);
            }
        }

        this.fileName = undefined;
        this.staticURL = undefined;
        this.pendingVideoRestore = null;
        this.positioned = false;
        this.removeText();
        setFilenameOverlaySource(undefined);

        this.restorePreVideoTimeline();

        // The sitch's own record of what to load back. Left in place these would resurrect the
        // video on the next save/reload, which is the one thing "removed" must not do.
        if (this.id === "video") {
            Sit.videos = undefined;
            Sit.currentVideoIndex = undefined;
            Sit.videoFile = undefined;
            if (Sit.files) Sit.files.videoFile = undefined;
        } else if (this.id === "video2") {
            Sit.videos2 = undefined;
            Sit.currentVideoIndex2 = undefined;
            Sit.videoFile2 = undefined;
        }

        // Hidden is how the sitch itself defines this view before a video arrives
        // (SitCustom.js: videoView {... visible: false}), not a state the user has to tidy up.
        this.setVisible(false);

        NodeMan.recalculateAllRootFirst();
        setRenderOne(true);
    }

    /**
     * Put Sit's timeline back to what it was before the video replaced it.
     *
     * Clearing it is not an option: Sit.frames feeds CNodeMath through the "frames" node, which
     * asserts the moment the graph recalculates with it undefined - so a half-done removal takes
     * the whole app down rather than leaving a shorter timeline.
     *
     * Sit.videoFrames goes too, and updateSitFrames() is deliberately NOT called afterwards:
     * with framesFromVideo set it asserts on exactly the undefined it would then be reading.
     */
    restorePreVideoTimeline() {
        if (!this.ownsTimeline) return;

        // The capture from this session, or - for a sitch that was LOADED with its video already
        // in it, where no before-state was ever seen - the sitch definition SitchMan still holds.
        let before = this._preVideoTimeline;
        if (!before) {
            const def = Sit.name ? SitchMan.get(Sit.name, false) : null;
            if (def && Number.isFinite(def.frames)) {
                before = {frames: def.frames, fps: def.fps, aFrame: def.aFrame, bFrame: def.bFrame};
            }
        }

        Sit.videoFrames = undefined;
        Sit.fpsOverride = undefined;   // it was set for the video that is going

        if (before && Number.isFinite(before.frames)) {
            Sit.frames = before.frames;
            if (Number.isFinite(before.fps)) Sit.fps = before.fps;
            if (Number.isFinite(before.aFrame)) Sit.aFrame = before.aFrame;
            if (Number.isFinite(before.bFrame)) Sit.bFrame = before.bFrame;
        }
        this._preVideoTimeline = undefined;

        clampSitFrameRange();
        par.frame = 0;
        par.paused = true;
        GlobalDateTimeNode?.changedFrames?.();
    }

    /**
     * The Video menu's Remove entry, gated on this view actually holding media so it never
     * offers to remove nothing. Created and destroyed from dispatchVideoAvailabilityChanged(),
     * which is already the convergence point for every load, selection and removal.
     */
    updateRemoveVideoButton() {
        if (!guiMenus.video) return;
        if (this.isMirrorView) return;   // the view it mirrors owns the media, so it owns this

        if (!this.hasMedia()) {
            if (this.removeVideoController) {
                this.removeVideoController.destroy();
                this.removeVideoController = null;
            }
            return;
        }

        if (this.removeVideoController) return;

        this.removeVideoController = guiMenus.video.add(this, "promptRemoveVideo")
            .name(t("videoView.removeVideo.label") + this.viewMenuSuffix())
            .tooltip(t("videoView.removeVideo.tooltip"));
        this.removeVideoController.shareAs(viewMenuKey(this.id, "removeVideo"));
    }

    /**
     * Synchronize audio playback with current video frame
     * Handles play/pause state changes and frame position jumps
     * @param {number} frame - Current video frame number
     */
    syncAudioWithVideo(frame) {
        if (!this.videoData || !this.videoData.audioHandler) {
            return;
        }

        const isPlaying = !par.paused && par.direction > 0 && !isVideoBuffering();
        const frameChanged = Math.abs(frame - this.lastAudioSyncFrame) > 0.5;

        if (frameChanged || isPlaying !== this.wasPlayingLastFrame) {
            this.lastAudioSyncFrame = frame;
            this.wasPlayingLastFrame = isPlaying;

            if (isPlaying) {
                // A wrapped video's audio counts in its source's frames (CVideoPatchedData.audioTiming).
                const fps = clipRate(this, Sit);
                const audio = this.videoData.audioTiming?.(Math.floor(frame), fps) ?? {frame: Math.floor(frame), fps};
                this.videoData.audioHandler.play(audio.frame, audio.fps, par.playbackSpeed ?? 1);
            } else {
                this.videoData.audioHandler.pause();
            }
        }
    }

    /**
     * Clean up video view resources including video data and audio
     * Critical for stopping audio playback when switching views
     */
    dispose() {
        if (this.onInOutChanged) EventManager.removeEventListener("abFrameChanged", this.onInOutChanged);
        unregisterFrameBlocker(`video-stream-${this.id}`);
        unregisterBufferingView(this);
        this.removeClipTimingControls();
        this._streamRetryButton?.remove();
        // Dispose of all video data including audio
        this.disposeAllVideos();
        this.disposeELAWorker();
        this.exifInfoPanel.destroy();
        // The button outlives the media now, so it has to be taken down with the view
        // (node disposal runs before the menu bar is torn down on a sitch change).
        if (this.exifInfoButtonController) {
            this.exifInfoButtonController.destroy();
            this.exifInfoButtonController = null;
        }
        // Outlives the media for the same reason, and by the same route.
        if (this.removeVideoController) {
            this.removeVideoController.destroy();
            this.removeVideoController = null;
        }
        this.vfrFixController?.destroy();
        this.vfrFixController = null;
        // Call parent dispose
        super.dispose();
    }

    makeImageVideo(filename, img, deleteAfterUsing = false, imageFileID = undefined, importMetadata = undefined, pauseTimelineOnLoad = false, restoreIndex = undefined) {

        // A mask belongs to the picture it was drawn on. Cleared HERE, before the new image is
        // installed, because initMask() carries an existing mask forward by SCALING it into the
        // new canvas - so one left behind does not merely linger, it is stretched onto a picture
        // whose horizon is somewhere else entirely.
        //
        // In makeImageVideo rather than at the import call sites because there are several of
        // those (drag-drop, the file menu, the parse pipeline) and they all arrive here. The two
        // guards are what separate "the user loaded a new picture" from "a saved sitch is being
        // rebuilt", which must keep the mask that was saved with it.
        if (!Globals.deserializing && restoreIndex === undefined) {
            NodeMan.get("videoMask", false)?.clearMask();
        }

        const starTracker = NodeMan.get("starTrackCameraController", false);
        if (this.id === "video" && starTracker && !Globals.deserializing
            && restoreIndex === undefined && !this.pendingVideoRestore) {
            starTracker.photoRegistration = null;
        }
        const templateStarAnalysis = shouldAnalyzeTemplateMedia(Sit, {
            primary: this.id === "video", image: true,
            restoring: Globals.deserializing || restoreIndex !== undefined || !!this.pendingVideoRestore,
        });
        const autoStarAnalysis = templateStarAnalysis || (!Sit.templateSource && shouldAnalyzeImportedStarImage({
            template: Sit.templateSource?.name,
            automatic: starTracker?.autoAnalyzeImages,
            established: Globals.sitchEstablished, restoring: Globals.deserializing || restoreIndex !== undefined || !!this.pendingVideoRestore,
            primary: this.id === "video", hasWork: !!this.videoData
                || (starTracker?.autoImageTimeSerial !== undefined
                    && starTracker.autoImageTimeSerial !== GlobalDateTimeNode.timeSetSerial),
        }));
        this.fileName = filename;
        setFilenameOverlaySource(this.fileName);
        this.imageFileID = imageFileID ?? null;
        this.invalidateELAResult();

        this.videoData = new CVideoImageData({
            id: this.id + "_data_" + this.videos.length,
            filename: filename,
            img: img,
            deleteAfterUsing: deleteAfterUsing,
            importMetadata: importMetadata,
        },
            this.loadedCallback.bind(this), this.errorCallback.bind(this))

        this.videoData._autoStarAnalysis = autoStarAnalysis;
        this.videoData._templateStarAnalysis = templateStarAnalysis;

        // Tag restore-originated loads so the completion (CVideoImageData queues
        // loadedCallback as a microtask, after this assignment) lands in its own
        // slot via continueVideoRestore.
        if (restoreIndex !== undefined) {
            this.videoData._restoreIndex = restoreIndex;
        }

        // Add to videos array immediately only for NON-restore loads. A restore
        // pre-creates its slots and assigns by index; a restore-originated straggler
        // (restoreIndex defined) must never push a duplicate entry here, even if it
        // completes after restore has finished and pendingVideoRestore is gone.
        if (restoreIndex === undefined && !this.pendingVideoRestore) {
            this.addVideoEntry(filename, undefined, true, imageFileID);
        }
        
        this.positioned = false;
        if (this.ownsTimeline) {
            par.frame = 0;
            par.paused = pauseTimelineOnLoad ? true : false;
        }
        EventManager.dispatchEvent("videoLoaded", {
            width: img.width, height: img.height,
            videoData: this
        });
        this.dispatchVideoAvailabilityChanged();
    }

    drawAdjustedSourceFrame(frame, canvas) {
        if (!this.videoData) return false;

        this.videoData.update();
        const image = this.videoData.getImage(frame);
        if (!image) return false;

        const sourceWidth = image.width || this.videoWidth;
        const sourceHeight = image.height || this.videoHeight;
        if (!sourceWidth || !sourceHeight) return false;

        const rotationSwapsDimensions = this.videoData.effectiveRotation === 90 || this.videoData.effectiveRotation === 270;
        const outputWidth = rotationSwapsDimensions
            ? (this.originalVideoHeight || sourceWidth)
            : (this.originalVideoWidth || sourceWidth);
        const outputHeight = rotationSwapsDimensions
            ? (this.originalVideoWidth || sourceHeight)
            : (this.originalVideoHeight || sourceHeight);

        canvas.width = outputWidth;
        canvas.height = outputHeight;

        const {sourceImage, filter, fullABOverlay} = this.getAdjustedVideoFrameSource(image, frame);

        const ctx = canvas.getContext("2d");
        let srcX = 0;
        let srcY = 0;
        let srcWidth = sourceWidth;
        let srcHeight = sourceHeight;

        if (this.in.zoom !== undefined && this.in.zoom.v0 > 100) {
            const zoom = this.in.zoom.v0 / 100;
            srcWidth = sourceWidth / zoom;
            srcHeight = sourceHeight / zoom;
            srcX = (sourceWidth - srcWidth) / 2 + this.panOffsetX * sourceWidth;
            srcY = (sourceHeight - srcHeight) / 2 + this.panOffsetY * sourceHeight;

            srcX = Math.max(0, Math.min(sourceWidth - srcWidth, srcX));
            srcY = Math.max(0, Math.min(sourceHeight - srcHeight, srcY));
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = quickToggle("Smooth", false, guiVideoEffectsFolder, SMOOTH_TOOLTIP);
        ctx.filter = filter || "none";
        ctx.drawImage(sourceImage, srcX, srcY, srcWidth, srcHeight, 0, 0, outputWidth, outputHeight);
        if (fullABOverlay) {
            ctx.save();
            ctx.filter = "none";
            ctx.globalAlpha = fullABOverlay.opacity;
            ctx.drawImage(fullABOverlay.image, srcX, srcY, srcWidth, srcHeight, 0, 0, outputWidth, outputHeight);
            ctx.restore();
        }
        ctx.imageSmoothingEnabled = true;
        ctx.filter = "none";
        return true;
    }

    getAdjustedVideoFrameSource(image, frame, data = this.videoData) {
        // If any filter setting changed since the last render, flush every cached
        // stage so the current frame is fully re-filtered. Without this, a downstream
        // stage can return a stale result when an upstream param changes (it keys on
        // its input-canvas identity, which is reused across renders). During playback
        // the key is stable, so the normal per-frame caches are untouched.
        const filterStateKey = this.getFilterStateKey();
        if (filterStateKey !== this._lastFilterStateKey) {
            this.invalidateAllFilterCaches();
            this._lastFilterStateKey = filterStateKey;
        }

        // Every cache below is keyed by FRAME NUMBER, so loading or switching to a
        // different video invalidates all of them at once — frame 100 now means a
        // different picture. Nothing else catches this: the caches reset on a size
        // change, and a swap usually keeps the same dimensions. Each load builds a
        // fresh videoData, and switching entries picks a different one, so object
        // identity is the reliable signal.
        if (this._lastFilterVideoData !== data) {
            this.invalidateAllFilterCaches();
            this._lastFilterVideoData = data;
        }

        let sourceImage = image;
        let filter = "";
        let invertSourceKey = "";
        const effectsEnabled = this.in.enableVideoEffects ? this.in.enableVideoEffects.v0 : true;

        if (effectsEnabled && this.in.convolutionFilter && this.in.convolutionFilter.value !== "none") {
            const filterType = this.in.convolutionFilter.value;
            const params = {
                amount: this.in.sharpenAmount?.v0 ?? 1,
                threshold: this.in.edgeDetectThreshold?.v0 ?? 0,
                strength: (filterType === "emboss" ? this.in.embossDepth?.v0 : 1) ?? 1
            };
            sourceImage = applyConvolutionToImage(image, filterType, params, this, frame);
            invertSourceKey += `conv:${filterType}:${params.amount}:${params.threshold}:${params.strength}|`;
        }

        const hasFullABOverlay = this._fullABEchoResult && (this.in.fullABEcho?.value || this.in.fullABBlend?.value || this.in.fullABExposure?.value);
        if (hasFullABOverlay && this._fullABEchoRunning) {
            sourceImage = this._fullABEchoResult;
            invertSourceKey += `fullABRunning:${this.in.fullABEcho?.value}:${this.in.fullABBlend?.value}:${this.in.fullABExposure?.value}|`;
        } else if (!hasFullABOverlay) {
            // Echo is Video Processing, like Full A-B Echo above, so the Video
            // Adjustments master toggle does not gate it. It did, from before the
            // folders were split, and with that toggle off Echo silently did nothing.
            const wantEchoMin = this.in.echoMin?.value ?? false;
            const wantEchoMax = this.in.echoMax?.value ?? false;
            if (wantEchoMin || wantEchoMax) {
                sourceImage = applyEchoEffect(this, sourceImage, frame, wantEchoMin, wantEchoMax);
                invertSourceKey += `echo:${wantEchoMin}:${wantEchoMax}:${Math.round(this.in.echoFrames?.v0 ?? 10)}|`;
            } else if (this._echoPixelCache) {
                clearEchoCache(this);
            }
        }

        if (effectsEnabled && this.hasActiveLevels()) {
            const levels = this.getLevelsSettings();
            sourceImage = applyLevelsToImage(sourceImage, levels, this, frame);
            invertSourceKey += `levels:${levels.inputBlack}:${levels.inputWhite}:${levels.midpoint}:${levels.outputBlack}:${levels.outputWhite}|`;
        }

        if (effectsEnabled && this.in.curves?.value === true && this.curvesView) {
            sourceImage = applyCurvesToImage(sourceImage, this.curvesView.getCurveLUT(), this, frame);
            invertSourceKey += `curves:${this.curvesView.curveRevision ?? 0}|`;
        }

        const tonalAdjustments = {
            shadows: this.in.shadows?.v0 ?? 0,
            highlights: this.in.highlights?.v0 ?? 0,
            dehaze: this.in.dehaze?.v0 ?? 0,
        };
        if (effectsEnabled && hasActiveTonalAdjustments(tonalAdjustments)) {
            sourceImage = applyTonalAdjustmentsToImage(sourceImage, tonalAdjustments, this, frame);
            invertSourceKey += `tonal:${tonalAdjustments.shadows}:${tonalAdjustments.highlights}:${tonalAdjustments.dehaze}|`;
        }

        if (effectsEnabled && (this.in.invert?.value === true || this.in.invert?.value === 1)) {
            sourceImage = applyByteInvertToImage(sourceImage, this, frame, invertSourceKey);
        }

        const blurPx = effectsEnabled ? (this.in.blur?.v0 ?? 0) : 0;
        if (effectsEnabled && blurPx !== 0) {
            let sourceFilter = "";
            if (this.in.contrast && this.in.contrast.v0 !== 1) {
                sourceFilter += "contrast(" + this.in.contrast.v0 + ") ";
            }
            if (this.in.brightness && this.in.brightness.v0 !== 1) {
                sourceFilter += "brightness(" + this.in.brightness.v0 + ") ";
            }
            sourceFilter += "blur(" + blurPx + "px) ";
            sourceImage = applySourcePixelFilterToImage(sourceImage, sourceFilter, this);
        } else if (effectsEnabled) {
            if (this.in.contrast && this.in.contrast.v0 !== 1) {
                filter += "contrast(" + this.in.contrast.v0 + ") ";
            }
            if (this.in.brightness && this.in.brightness.v0 !== 1) {
                filter += "brightness(" + this.in.brightness.v0 + ") ";
            }
        }

        if (effectsEnabled) {
            if (this.in.hue && this.in.hue.v0 !== 0) {
                filter += "hue-rotate(" + this.in.hue.v0 + "deg) ";
            }
            if (this.in.saturate && this.in.saturate.v0 !== 1) {
                filter += "saturate(" + this.in.saturate.v0 + ") ";
            }
        }

        return {
            sourceImage,
            filter,
            invertActive: effectsEnabled && (this.in.invert?.value === true || this.in.invert?.value === 1),
            fullABOverlay: hasFullABOverlay && !this._fullABEchoRunning
                ? {image: this._fullABEchoResult, opacity: (this.in.fullABEchoOpacity?.v0 ?? 100) / 100}
                : null
        };
    }

    /**
     * One decoded frame's RGBA pixels, with the Video Adjustments applied - the pixels a tool
     * should MEASURE when it wants to measure what the user is actually looking at.
     *
     * The adjustment stages hand back canvases this view OWNS and reuses, which the render loop
     * overwrites for its own frame, so the draw is deliberately synchronous with the call that
     * produced them: nothing may await between getAdjustedVideoFrameSource() and the readback.
     *
     * One canvas for every readback, not one per call - the Star Tracker's analysis pass runs
     * this hundreds of times and a fresh canvas each time is pure allocator churn. Assigning
     * width/height resets it to the same blank state a new one starts in, even when the size is
     * unchanged, and that reset is also why the filter is set AFTER the resize.
     */
    getFramePixels(image, frame, applyAdjustments = true) {
        if (!image || !image.width) return null;

        let source = image;
        let filter = "";
        let overlay = null;
        if (applyAdjustments) {
            const adjusted = this.getAdjustedVideoFrameSource(image, frame);
            if (adjusted) {
                source = adjusted.sourceImage || image;
                filter = adjusted.filter || "";
                overlay = adjusted.fullABOverlay || null;
            }
        }

        if (!this._readbackCanvas) {
            this._readbackCanvas = document.createElement("canvas");
            this._readbackCtx = this._readbackCanvas.getContext("2d", {willReadFrequently: true});
        }
        // Every adjustment stage preserves the source dimensions, so this is the decode's size.
        const W = image.width;
        const H = image.height;
        const ctx = this._readbackCtx;
        this._readbackCanvas.width = W;
        this._readbackCanvas.height = H;
        ctx.filter = filter || "none";
        ctx.drawImage(source, 0, 0, W, H);
        if (overlay) {
            ctx.filter = "none";
            ctx.globalAlpha = overlay.opacity;
            ctx.drawImage(overlay.image, 0, 0, W, H);
            ctx.globalAlpha = 1;
        }
        ctx.filter = "none";
        return {data: ctx.getImageData(0, 0, W, H).data, W, H};
    }

    getClipWarningMask(image, adjusted) {
        if (!this.showShadowClipMask && !this.showHighlightClipMask) return null;

        const sourceImage = adjusted.sourceImage || image;
        const sourceWidth = sourceImage.videoWidth || sourceImage.naturalWidth || sourceImage.width || this.videoWidth;
        const sourceHeight = sourceImage.videoHeight || sourceImage.naturalHeight || sourceImage.height || this.videoHeight;
        if (!sourceWidth || !sourceHeight) return null;

        if (!this._clipOriginalCanvas) {
            this._clipOriginalCanvas = document.createElement("canvas");
            this._clipAdjustedCanvas = document.createElement("canvas");
            this._clipMaskCanvas = document.createElement("canvas");
            this._clipOriginalCtx = this._clipOriginalCanvas.getContext("2d", {willReadFrequently: true});
            this._clipAdjustedCtx = this._clipAdjustedCanvas.getContext("2d", {willReadFrequently: true});
            this._clipMaskCtx = this._clipMaskCanvas.getContext("2d");
        }

        for (const canvas of [this._clipOriginalCanvas, this._clipAdjustedCanvas, this._clipMaskCanvas]) {
            if (canvas.width !== sourceWidth || canvas.height !== sourceHeight) {
                canvas.width = sourceWidth;
                canvas.height = sourceHeight;
            }
        }

        this.drawClipComparisonFrame(this._clipOriginalCtx, image, sourceWidth, sourceHeight, "none", null);
        this.drawClipComparisonFrame(this._clipAdjustedCtx, sourceImage, sourceWidth, sourceHeight, adjusted.filter || "none", adjusted.fullABOverlay);

        const originalData = this._clipOriginalCtx.getImageData(0, 0, sourceWidth, sourceHeight).data;
        const adjustedData = this._clipAdjustedCtx.getImageData(0, 0, sourceWidth, sourceHeight).data;
        const maskImage = this._clipMaskCtx.createImageData(sourceWidth, sourceHeight);
        const maskData = maskImage.data;

        let shadowCount = 0;
        let highlightCount = 0;
        for (let i = 0; i < adjustedData.length; i += 4) {
            const adjustedR = adjustedData[i];
            const adjustedG = adjustedData[i + 1];
            const adjustedB = adjustedData[i + 2];
            const originalR = getClipComparisonValue(originalData[i], adjusted.invertActive);
            const originalG = getClipComparisonValue(originalData[i + 1], adjusted.invertActive);
            const originalB = getClipComparisonValue(originalData[i + 2], adjusted.invertActive);
            const shadowClipped = this.showShadowClipMask &&
                ((adjustedR === 0 && originalR !== 0) ||
                    (adjustedG === 0 && originalG !== 0) ||
                    (adjustedB === 0 && originalB !== 0));
            const highlightClipped = this.showHighlightClipMask &&
                ((adjustedR === 255 && originalR !== 255) ||
                    (adjustedG === 255 && originalG !== 255) ||
                    (adjustedB === 255 && originalB !== 255));

            if (highlightClipped) {
                maskData[i] = 255;
                maskData[i + 1] = 0;
                maskData[i + 2] = 0;
                maskData[i + 3] = 255;
                highlightCount++;
            } else if (shadowClipped) {
                maskData[i] = 0;
                maskData[i + 1] = 72;
                maskData[i + 2] = 255;
                maskData[i + 3] = 255;
                shadowCount++;
            }
        }

        this._clipMaskCtx.putImageData(maskImage, 0, 0);
        this._clipMaskShadowCount = shadowCount;
        this._clipMaskHighlightCount = highlightCount;
        return this._clipMaskCanvas;
    }

    drawClipComparisonFrame(ctx, image, width, height, filter, fullABOverlay) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = false;
        ctx.filter = filter;
        ctx.drawImage(image, 0, 0, width, height);
        if (fullABOverlay) {
            ctx.filter = "none";
            ctx.globalAlpha = fullABOverlay.opacity;
            ctx.drawImage(fullABOverlay.image, 0, 0, width, height);
        }
        ctx.restore();
    }

    drawClipWarningMask(maskCanvas, ctx) {
        if (!maskCanvas) return;

        ctx.save();
        ctx.filter = "none";
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = false;
        if (this.in.zoom !== undefined) {
            ctx.drawImage(maskCanvas, this.sx, this.sy, this.sWidth, this.sHeight,
                this.dx, this.dy, this.dWidth, this.dHeight);
        } else {
            ctx.drawImage(maskCanvas,
                0, 0, this.videoWidth, this.videoHeight,
                this.widthPx * (0.5 + this.posLeft), this.heightPx * 0.5 + this.widthPx * this.posTop,
                this.widthPx * (this.posRight - this.posLeft), this.widthPx * (this.posBot - this.posTop));
        }
        ctx.restore();
    }

    // Keep both decoders on their own clocks. Only the presentation changes.
    // Showing the second pane explicitly restores the normal two-camera layout.
    sharedVideo() {
        if (this.id !== "video" || !par.shareVideoView) return;
        const second = NodeMan.get("video2", false);
        if (second?.videoData && !second.visible) return second;
    }

    clipVisible() {
        if (this.visible) return true;
        if (this.id !== "video2" || !par.shareVideoView) return false;
        const primary = NodeMan.get("video", false);
        return !!primary?.visible && primary.sharedVideo() === this;
    }

    displayClip(frame) {
        const second = this.sharedVideo();
        if (second && this.outsideClip(frame) && !second.outsideClip(frame)) return second;
        return this;
    }

    // Regression settle gate: is this view's CURRENT display frame decoded and
    // ready to render? A visible video view that is still loading its source, or
    // whose current frame hasn't decoded yet, must hold the settle open — otherwise
    // (especially under concurrent load, where decode is slower) the screenshot can
    // be captured over a stale or blank video region, producing a non-deterministic
    // diff. Mirrors the display-frame mapping used by renderCanvas(). Returns true
    // (ready, no gating) for hidden views and empty drop targets.
    isSettleVideoReady() {
        if (!this.clipVisible()) return true;
        if (this.videoLoadPending || this.pendingVideoRestore) return false;
        if (!this.videoData) return true;
        if (this.outsideClip(par.frame)) return true;
        const frame = this.streamFrame(Math.round(par.frame ?? 0));
        if (typeof this.videoData.isFrameLoaded !== 'function') return true;
        return this.videoData.isFrameLoaded(frame);
    }

    streamFrame(frame) {
        return clipFrame(this, Sit, frame);
    }

    outsideClip(frame) {
        const range = clipRange(this, Sit);
        if (!range) return false;
        if (this.timelineClip?.floor || this.timelineClip?.head || this.timelineClip?.tail || this.timelineClip?.duration) {
            return frame < range.start || frame >= range.end;
        }
        if (this.videoData instanceof CVideoImageData) return false;
        if (!par.skipVideoGaps && this.ownsTimeline && !this.extraVideoViews?.length &&
            !this.startOffsetSeconds && !NodeMan.get("video2", false)?.startOffsetSeconds) return false;
        return (frame < range.start && !!this.startOffsetSeconds) || frame >= range.end;
    }

    // The project frames in [first, last] that show this clip, as [first, last], or
    // undefined when none do. Frames outside the clip are a run at each end.
    // An analysis must not read them: they all give the clip's first or last picture.
    shownWindow(first, last) {
        const range = clipRange(this, Sit);
        const a = range && this.outsideClip(first) ? Math.max(first, range.start) : first;
        const b = range && this.outsideClip(last) ? Math.min(last, range.end - 1) : last;
        return a <= b && !this.outsideClip(a) && !this.outsideClip(b) ? [a, b] : undefined;
    }

    streamReady(frame) {
        return this.outsideClip(frame) || this.videoData.isStreamFrameReady(this.streamFrame(frame));
    }

    blockForStream(current, target) {
        this._blockedStreamTarget = null;
        const video = this.videoData;
        if (!this.clipVisible() || !video?.isStreamFrameReady) return false;
        const missing = !this.streamReady(current) ? current
            : !this.streamReady(target) ? target : null;
        if (missing === null) return false;
        this._blockedStreamTarget = {current, target: missing};
        return true;
    }

    usesTimelineVideoPreview() {
        if (!this.videoData?.getScrubImage || par.playbackLocked || NodeMan.get("FrameSlider", false)?.scrubbing !== true) return false;
        const look = lookViewForVideo(this);
        // Keep the physical pipeline's own quality and capture controls.
        if (look && effectiveRenderMode(look) === "physicalThermal") {
            return look.visible && look._effectivelyVisible !== false && look._thermalAdapter?.wantsScrub() === true;
        }
        // Analysis and capture also draw the video pane, outside the interactive loop.
        return Globals.inMainViewRender === true && !Globals.viewportVideoDraw;
    }

    getStreamBufferingTarget() {
        const video = this.videoData;
        if (!this.clipVisible() || !video?.isStreamFrameReady) return null;
        const current = Math.floor(par.frame);
        if (this.usesTimelineVideoPreview()) {
            if (this.outsideClip(current)) return null;
            // isStreamFrameReady requests the entire group. During a drag the
            // buffered byte range is sufficient to decide whether to show a network wait.
            const selected = this.streamFrame(current);
            return video.downloadFinished || Math.floor(selected / video.videoSpeed) < video.bufferedFrames ? null : selected;
        }
        if (!this.streamReady(current)) return this.streamFrame(current);
        const blocked = this._blockedStreamTarget;
        if (!par.paused && blocked?.current === current && !this.streamReady(blocked.target)) {
            return this.streamFrame(blocked.target);
        }
        return null;
    }

    retryStreamDownload() {
        const video = this.videoData;
        const source = video.streamByteSource;
        if (video.loaded && source.status === 'failed' && source.canResume) {
            video.retryDownload();
            return;
        }
        // Replace a failed parser/decoder in its existing slot, preserving the
        // user's seek and pause state across the normal newVideo callbacks.
        const index = this.videos.findIndex(entry => entry.videoData === video);
        if (index >= 0) this.videos[index].videoData = null;
        const frame = par.frame, paused = par.paused;
        this.newVideo(video.filename, false, video.sourceRef, index >= 0 ? index : undefined);
        if (index >= 0) this.videos[index].videoData = this.videoData;
        par.frame = frame;
        par.paused = paused;
        this.videoData.loadedCallback = data => {
            const current = par.frame, isPaused = par.paused;
            this.loadedCallback(data);
            par.frame = current;
            par.paused = isPaused;
        };
    }

    drawStreamBuffering(frame, clip = this) {
        const video = clip.videoData;
        const source = video?.streamByteSource;
        if (this._streamRetryButton) this._streamRetryButton.style.display = 'none';
        if (!source || video.downloadFinished) return;
        const target = clip.getStreamBufferingTarget();
        if (target === null && !video.streamError) return;
        // Decoding cached/downloaded frames is ordinary scrubbing, not a
        // network wait. Only cover the video when more source bytes are needed.
        if (!video.streamError && (source.status === 'complete' ||
            Math.floor(target / video.videoSpeed) < video.bufferedFrames)) return;
        const time = f => {
            const seconds = Math.floor(f / (Sit.fps || 30));
            return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
        };
        const text = video.streamError ? 'Video download interrupted' : `Buffering for ${time(target ?? frame)}`;
        const progress = source.total ? Math.min(1, source.received / source.total) : null;
        const detail = video.streamError ||
            `${progress === null ? (source.received / 1048576).toFixed(1) + ' MB' : Math.floor(progress * 100) + '%'} downloaded · playable through ${time(video.bufferedFrames * video.videoSpeed)}`;
        const ctx = this.ctx;
        const width = Math.max(1, Math.min(390, this.widthPx - 24));
        const x = (this.widthPx - width) / 2;
        const y = Math.max(4, (this.heightPx - 100) / 2);
        ctx.save();
        ctx.filter = 'none';
        ctx.fillStyle = 'rgba(12, 18, 27, 0.9)';
        ctx.fillRect(x, y, width, 100);
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.font = '16px sans-serif';
        ctx.fillText(text, this.widthPx / 2, y + 26, width - 20);
        ctx.font = '12px sans-serif';
        ctx.fillText(detail, this.widthPx / 2, y + 49, width - 20);
        ctx.fillStyle = '#344253';
        ctx.fillRect(x + 12, y + 64, width - 24, 7);
        ctx.fillStyle = video.streamError ? '#e49a54' : '#56b9ff';
        ctx.fillRect(x + 12, y + 64, (width - 24) * (progress ?? 0.2), 7);
        if (source.status === 'retrying') ctx.fillText('Retrying download…', this.widthPx / 2, y + 90, width - 20);
        ctx.restore();
        if (video.streamError) {
            if (!this._streamRetryButton) {
                const button = document.createElement('button');
                button.textContent = 'Retry video download';
                button.style.cssText = 'position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:30;pointer-events:auto;padding:6px 12px;';
                button.onclick = event => {
                    event.stopPropagation();
                    this.displayClip(par.frame).retryStreamDownload();
                    setRenderOne(true);
                };
                this.div.appendChild(button);
                this._streamRetryButton = button;
            }
            this._streamRetryButton.style.display = 'block';
        }
    }

    renderCanvas(frame = 0) {
        // An overlay with NO video is documented to act as a black screen, so that Vid Overlay
        // Trans still does something before a video is loaded (see the slider's tooltip in
        // CNodeViewCanvas). Once there is a video, the fill has to go, or the letterbox around
        // it becomes a sheet of paint over the 3D — which is the whole point of the autoFill
        // default above. Both are the same rule: fill exactly the area the overlay is standing
        // in for. The choice can only be made here because videoData arrives, and can go away
        // again, long after construction.
        if (this.overlayView !== undefined && this._autoFillIsDefault) {
            this.autoFill = !this.videoData;
        }

        super.renderCanvas(frame); // needed for setting window size

        if (!this.visible) return;

        // if no video file, this is just a drop target for now
        if (!this.videoData) {
            if (this._streamRetryButton) this._streamRetryButton.style.display = 'none';
            return;
        }

        const clip = this.displayClip(frame);
        const data = clip.videoData;
        const gap = !clip.videoLoadPending && clip.outsideClip(frame);
        // A seek can cross the entire gap without ever drawing a blank frame.
        const previous = this._lastDrawnClip;
        if (previous && (previous !== clip || gap) && previous.wasPlayingLastFrame) {
            previous.videoData?.audioHandler?.pause();
            previous.wasPlayingLastFrame = false;
        }
        this._lastDrawnClip = gap ? null : clip;
        if (gap) {
            // The linked Look still renders during gaps. Keep its letterbox
            // correction current even before the first decoded frame, so
            // seeking back or resizing cannot change the projected horizon.
            if (this.in.zoom !== undefined) this.getSourceAndDestCoords();
            const ctx = this.canvas.getContext("2d");
            const start = clipStart(this, Sit);
            const label = "Video " + videoNumber(this.id);
            ctx.save();
            ctx.resetTransform();
            ctx.fillStyle = "#111821";
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
            ctx.fillStyle = videoColor(videoNumber(this.id));
            ctx.textAlign = "center";
            ctx.font = (16 * this.canvas.width / this.widthPx) + "px sans-serif";
            const message = this.sharedVideo() ? "No video at this time"
                : label + (frame < start ? " starts at " + (start / Sit.fps).toFixed(2) + " s" : " ended");
            ctx.fillText(message,
                this.canvas.width / 2, this.canvas.height / 2);
            ctx.restore();
            return;
        }
        frame = clip.streamFrame(frame);

        // While loading, don't render video - the loading message is shown via overlay
        if (clip.videoLoadPending) {
            this.drawStreamBuffering(frame, clip);
            return;
        }

        clip.syncAudioWithVideo(frame);

        const wantEcho = this.in.echoMin?.value || this.in.echoMax?.value;
        data.echoFramesNeeded = wantEcho ? Math.round(this.in.echoFrames?.v0 ?? 10) : 0;

        data.update()
        this.updateCacheOverlay();
        const image = data.getScrubImage && clip.usesTimelineVideoPreview() ? data.getScrubImage(frame) : data.getImage(frame);
        if (this.videos.length > 1 && this._lastSwitchDebug) {
            const cachedCount = data?.imageCache?.filter(x => x && x.width > 0).length || 0;
            console.log(`[renderCanvas] frame=${frame}, image=`, image, 'cachedFrames:', cachedCount, '/', data?.imageCache?.length, 'groups:', data?.groups?.length);
            this._lastSwitchDebug = false;
        }
        if (image) {

            const ctx = this.ctx;

            // video width might change, for example, with the tiny images used by the old Gimbal video
            if (clip.videoWidth !== image.width) {
                console.log("🍿🍿🍿Video width changed from " + clip.videoWidth + " to " + image.width)
                data.videoWidth = image.width;
                data.videoHeight = image.height;
            }

            if (!this.positioned) {
                this.defaultPosition()
            }
            // positions are a PERCENTAGE OF THE WIDTH

            ctx.imageSmoothingEnabled = quickToggle("Smooth", false, guiVideoEffectsFolder, SMOOTH_TOOLTIP);

            const elaOverlay = this.getELAOverlayState(frame, image);
            if (elaOverlay.enabled) {
                this.requestELAOverlay(image, elaOverlay);
            }
            const noiseOverlay = this.getNoiseOverlayState(frame, image);
            if (noiseOverlay.enabled) {
                this.requestNoiseOverlay(image, noiseOverlay);
            }

            const adjustedFrame = this.getAdjustedVideoFrameSource(image, frame, data);
            const {sourceImage, filter, fullABOverlay} = adjustedFrame;

            ctx.filter = filter || 'none';

            const flowRotation = getFlowAlignRotation(frame);
            if (flowRotation !== 0) {
                ctx.save();
                ctx.translate(this.widthPx / 2, this.heightPx / 2);
                ctx.rotate(flowRotation);
                ctx.translate(-this.widthPx / 2, -this.heightPx / 2);
            }

            // TODO - combine this zoom input with the mouse zoom
            if (this.in.zoom !== undefined) {

                this.getSourceAndDestCoords(clip);
                ctx.drawImage(sourceImage, this.sx, this.sy, this.sWidth, this.sHeight,
                    this.dx, this.dy, this.dWidth, this.dHeight);

            } else {
                // Here the zoom is being controlled by zoomView
                // which zooming in and out around the mouse
                ctx.drawImage(sourceImage,
                    0, 0, clip.videoWidth, clip.videoHeight,
                    this.widthPx * (0.5 + this.posLeft), this.heightPx * 0.5 + this.widthPx * this.posTop,
                    this.widthPx * (this.posRight - this.posLeft), this.widthPx * (this.posBot - this.posTop))
                ctx.imageSmoothingEnabled = true;

            }

            if (fullABOverlay) {
                ctx.save();
                ctx.filter = 'none';
                ctx.globalAlpha = fullABOverlay.opacity;
                if (this.in.zoom !== undefined) {
                    ctx.drawImage(fullABOverlay.image, this.sx, this.sy, this.sWidth, this.sHeight,
                        this.dx, this.dy, this.dWidth, this.dHeight);
                } else {
                    ctx.drawImage(fullABOverlay.image,
                        0, 0, clip.videoWidth, clip.videoHeight,
                        this.widthPx * (0.5 + this.posLeft), this.heightPx * 0.5 + this.widthPx * this.posTop,
                        this.widthPx * (this.posRight - this.posLeft), this.widthPx * (this.posBot - this.posTop));
                }
                ctx.restore();
            }

            if (elaOverlay.enabled && this._elaResultCanvas) {
                ctx.save();
                ctx.filter = 'none';
                ctx.globalAlpha = elaOverlay.opacity;
                if (this.in.zoom !== undefined) {
                    ctx.drawImage(this._elaResultCanvas, this.sx, this.sy, this.sWidth, this.sHeight,
                        this.dx, this.dy, this.dWidth, this.dHeight);
                } else {
                    ctx.drawImage(this._elaResultCanvas,
                        0, 0, clip.videoWidth, clip.videoHeight,
                        this.widthPx * (0.5 + this.posLeft), this.heightPx * 0.5 + this.widthPx * this.posTop,
                        this.widthPx * (this.posRight - this.posLeft), this.widthPx * (this.posBot - this.posTop));
                }
                ctx.restore();
            }

            if (noiseOverlay.enabled && this._noiseResultCanvas) {
                ctx.save();
                ctx.filter = 'none';
                ctx.globalAlpha = noiseOverlay.opacity;
                if (this.in.zoom !== undefined) {
                    ctx.drawImage(this._noiseResultCanvas, this.sx, this.sy, this.sWidth, this.sHeight,
                        this.dx, this.dy, this.dWidth, this.dHeight);
                } else {
                    ctx.drawImage(this._noiseResultCanvas,
                        0, 0, clip.videoWidth, clip.videoHeight,
                        this.widthPx * (0.5 + this.posLeft), this.heightPx * 0.5 + this.widthPx * this.posTop,
                        this.widthPx * (this.posRight - this.posLeft), this.widthPx * (this.posBot - this.posTop));
                }
                ctx.restore();
            }

            this.drawClipWarningMask(this.getClipWarningMask(image, adjustedFrame), ctx);

            if (flowRotation !== 0) {
                ctx.restore();
            }



            ctx.filter = 'none';


        }

        // LAST, over the finished frame: let anything in the view underneath that
        // matches the Key Color come through the overlay blend at full strength.
        // No-op unless Key Tolerance is above zero.
        this.applyColorKeyFromUnderlyingView();

        this.drawCrosshairIfKeyHeld();
        this.drawStreamBuffering(frame, clip);
    }


    restartFullABEchoIfActive() {
        const isEcho = this.in.fullABEcho?.value;
        const isBlend = this.in.fullABBlend?.value;
        const isExposure = this.in.fullABExposure?.value;
        if (!isEcho && !isBlend && !isExposure) return;
        if (this._fullABEchoRunning) {
            this._fullABEchoRunning = false;
            Globals.justVideoAnalysis = false;
            par.paused = this._fullABEchoSavedPaused ?? false;
        }
        this._fullABEchoResult = null;

        if (isExposure) {
            this.startFullABExposure();
            return;
        }

        if (isBlend) {
            this.startFullABBlend();
            return;
        }

        const wantMin = this.in.echoMin?.value ?? false;
        const wantMax = this.in.echoMax?.value ?? false;
        if (!wantMin && !wantMax) {
            setRenderOne(true);
            return;
        }

        this.startFullABEcho();
    }


    // so we need to account for the mouse position, in this fractional system
    zoomView(scale) {
        var offX = (this.mouse.anchorX - this.widthPx / 2) / this.widthPx;
        var offY = (this.mouse.anchorY - this.heightPx / 2) / this.widthPx;

        this.posLeft -= offX;
        this.posRight -= offX;
        this.posTop -= offY;
        this.posBot -= offY;

        this.posLeft *= scale;
        this.posRight *= scale;
        this.posTop *= scale;
        this.posBot *= scale;

        this.posLeft += offX;
        this.posRight += offX;
        this.posTop += offY;
        this.posBot += offY;

        setRenderOne(true);
    }

    defaultPosition() {
        const sourceW = this.videoWidth;
        const sourceH = this.videoHeight
        // rendering fill the view in at least one direction
        const aspectSource = sourceW / sourceH
        const aspectView = this.widthPx / this.heightPx

        if (aspectSource > aspectView) {
            // fill for width
            this.posLeft = -0.5;
            this.posTop = this.posLeft / aspectSource;
        } else {
            // fill to height
            //this.posTop = -0.5;
            //this.posLeft = -0.5*sourceW/sourceH;

            // we want to distance to the top as a percentage of the width
            this.posTop = -0.5 / aspectView

            this.posLeft = this.posTop * aspectSource;

        }
        this.posRight = -this.posLeft;
        this.posBot = -this.posTop;
        this.panOffsetX = 0;
        this.panOffsetY = 0;
        this.positioned = true;
        setRenderOne(true);
    }

    // Clamp panOffset so the source crop stays within the image bounds
    clampPanOffset() {
        if (this.in.zoom === undefined) return;
        const zoom = this.in.zoom.v0 / 100;
        if (zoom <= 1) {
            this.panOffsetX = 0;
            this.panOffsetY = 0;
            return;
        }
        let maxPanX, maxPanY;
        if (this.lockedToVideoAspect()) {
            // Crop-only mode: the visible fraction is 1/zoom in BOTH axes whatever the pane's
            // aspect, so the image edge arrives at the same offset either way.
            maxPanX = maxPanY = (1 - 1 / zoom) / 2;
        } else {
            // Fill mode: the visible fraction is however much of the magnified image the pane
            // covers, and that differs per axis. Along the letterboxed axis the pane covers MORE
            // of the image than 1/zoom, so there is LESS pan headroom there than the symmetric
            // limit allows — using it would let a black bar back in at the far edge of a pan.
            const [sourceW, sourceH] = this.videoSourceSize();
            const {baseW, baseH} = this.videoFitInPane(sourceW, sourceH);
            const fullW = baseW * zoom;
            const fullH = baseH * zoom;
            maxPanX = fullW > 0 ? (1 - Math.min(1, this.widthPx / fullW)) / 2 : 0;
            maxPanY = fullH > 0 ? (1 - Math.min(1, this.heightPx / fullH)) / 2 : 0;
        }
        this.panOffsetX = Math.max(-maxPanX, Math.min(maxPanX, this.panOffsetX));
        this.panOffsetY = Math.max(-maxPanY, Math.min(maxPanY, this.panOffsetY));
    }

    /**
     * The video's dimensions, falling back to the pane's before a frame has decoded.
     */
    videoSourceSize() {
        const w = this.videoWidth, h = this.videoHeight;
        if (!(w > 0) || !(h > 0)) return [this.widthPx, this.heightPx];
        return [w, h];
    }

    /**
     * The size in pane pixels the video occupies AT ZOOM 1: scaled to fit entirely inside the
     * pane ("contain"), which leaves black bars on two sides whenever the video and the pane
     * disagree on aspect. Everything else here is this rectangle scaled by the zoom, so the
     * drawn image and the pan limits are derived from one definition rather than two.
     */
    videoFitInPane(sourceW, sourceH) {
        const aspectSource = sourceW / sourceH;
        const aspectView = this.widthPx / this.heightPx;
        return aspectSource > aspectView
            ? {baseW: this.widthPx, baseH: this.widthPx / aspectSource}
            : {baseW: this.heightPx * aspectSource, baseH: this.heightPx};
    }

    /**
     * Is the look view currently framing the 3D exactly like the video — "Match Video Aspect"?
     *
     * That option is a contract between the two panes: CNodeView3D letterboxes the look view's
     * CANVAS to the video's aspect and points a camera through it that sees precisely the video's
     * centred 1/zoom crop. So the video pane has to hold that same aspect for the two pictures to
     * be a like-for-like comparison — filling the pane there would show image the 3D beside it
     * does not have.
     *
     * With it OFF the look view instead fills its div and widens the camera's vertical field by
     * 1/fovCoverage, which means the WHOLE pane already corresponds to the whole displayed video
     * image, and the video pane is free to fill.
     *
     * Read through the same node under the same conditions CNodeView3D uses, so the two can never
     * disagree about which mode is in force.
     */
    lockedToVideoAspect() {
        const look = NodeMan.get("lookView", false);
        if (!look || !look.cameraNode) return false;
        const source = this.in.mirror ?? this;
        return (look.lookSystem?.views ?? [look]).some(view => {
            // A video can be the reference for several cameras. Preserve its
            // framing if any of those Look panes has locked the video aspect.
            const video = view.cameraVideo;
            if ((video?.in?.mirror ?? video) !== source) return false;
            const frustum = view.aspectSource;
            return !!(frustum?.matchVideoAspect && frustum.videoAspect);
        });
    }


    // as per https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/drawImage

    getSourceAndDestCoords(clip = this) {
        // Ensure dimensions are current - important when overlays call this before the video view renders
        if (this.div && (this.widthPx !== this.div.clientWidth || this.heightPx !== this.div.clientHeight)) {
            this.setFromDiv(this.div);
        }

        // videoWidth and videoHeight are the original video dimensions
        const [sourceW, sourceH] = clip.videoSourceSize();

        if (this.in.zoom !== undefined) {
            const zoom = this.in.zoom.v0 / 100;
            const {baseW, baseH} = this.videoFitInPane(sourceW, sourceH);

            // fovCoverage is the vertical fraction of the pane the video covers AT ZOOM 1, and is
            // deliberately zoom-INdependent: the look view applies the same zoom separately, as
            // camera.zoom, so folding it in here would apply it twice. What it actually is, is the
            // scale factor that makes one pane pixel mean the same angle in both views.
            //
            // The zero-height guard is not theoretical: a hidden pane reports clientHeight 0, and
            // the look view DIVIDES its camera FOV by this (CNodeView3D), testing only for
            // undefined — so a NaN here becomes a NaN field of view for that frame.
            this.fovCoverage = this.heightPx > 0 ? baseH / this.heightPx : 1;

            if (this.lockedToVideoAspect()) {
                // Crop only, keeping the video's own aspect and its letterbox — see
                // lockedToVideoAspect() for why the pane is not free to fill in this mode.
                // panOffsetX/Y are fractions of the video dimensions, 0 = centered.
                this.sWidth = sourceW / zoom;
                this.sHeight = sourceH / zoom;
                this.sx = (sourceW - this.sWidth) / 2 + this.panOffsetX * sourceW;
                this.sy = (sourceH - this.sHeight) / 2 + this.panOffsetY * sourceH;
                this.dx = (this.widthPx - baseW) / 2;
                this.dy = (this.heightPx - baseH) / 2;
                this.dWidth = baseW;
                this.dHeight = baseH;
            } else {
                // Free to fill. Zoom magnifies the whole displayed image about the pane centre
                // (offset by the pan) and the pane shows whichever part of it lands inside — so
                // once the zoom passes the ratio of the two aspects the black bars are pushed off
                // the pane entirely and the video covers all of it. That is the point: past that
                // zoom there IS image for every pane pixel, and a fixed letterbox threw it away.
                //
                // This stays aligned with the 3D for free rather than by a second calculation.
                // With Match Video Aspect off the look view's camera is widened by 1/fovCoverage
                // and zoomed by camera.zoom, so its full pane height spans exactly the displayed
                // image height fullH — the same mapping used here.
                const fullW = baseW * zoom;
                const fullH = baseH * zoom;

                if (!(fullW > 0) || !(fullH > 0)) {
                    // Pane not laid out yet (a hidden div reports zero size). Draw nothing rather
                    // than divide by it — same nothing the old code drew.
                    this.sx = 0;
                    this.sy = 0;
                    this.sWidth = sourceW;
                    this.sHeight = sourceH;
                    this.dx = 0;
                    this.dy = 0;
                    this.dWidth = 0;
                    this.dHeight = 0;
                } else {
                    // Top-left of the displayed image in pane pixels. The pan is a fraction of the
                    // video, so as a pane offset it scales with the displayed image.
                    let imgX = (this.widthPx - fullW) / 2 - this.panOffsetX * fullW;
                    let imgY = (this.heightPx - fullH) / 2 - this.panOffsetY * fullH;

                    // Hold it to what the image covers, and write back the pan that implies so a
                    // later drag carries on from what is on screen instead of unwinding a stale
                    // offset first. Only on a real correction, so the common case never makes a
                    // round trip through the division.
                    const heldX = coveredEdge(fullW, this.widthPx, imgX);
                    if (heldX !== imgX) {
                        imgX = heldX;
                        this.panOffsetX = ((this.widthPx - fullW) / 2 - imgX) / fullW;
                    }
                    const heldY = coveredEdge(fullH, this.heightPx, imgY);
                    if (heldY !== imgY) {
                        imgY = heldY;
                        this.panOffsetY = ((this.heightPx - fullH) / 2 - imgY) / fullH;
                    }

                    // Clip in FRACTIONS of the displayed image, and derive both rectangles from
                    // the same pair. Clipping the two rectangles separately would let rounding
                    // put a scale error between them; more usefully, a fraction lands on exactly
                    // 0 and exactly 1 when the image is wholly inside the pane, which makes the
                    // whole zoom-1 case bit-for-bit what it was before this fill mode existed.
                    const fx0 = clamp01(-imgX / fullW);
                    const fx1 = clamp01((this.widthPx - imgX) / fullW);
                    const fy0 = clamp01(-imgY / fullH);
                    const fy1 = clamp01((this.heightPx - imgY) / fullH);

                    this.dx = imgX + fx0 * fullW;
                    this.dy = imgY + fy0 * fullH;
                    this.dWidth = (fx1 - fx0) * fullW;
                    this.dHeight = (fy1 - fy0) * fullH;

                    this.sx = fx0 * sourceW;
                    this.sy = fy0 * sourceH;
                    this.sWidth = (fx1 - fx0) * sourceW;
                    this.sHeight = (fy1 - fy0) * sourceH;
                }
            }
        } else {
            this.sx = 0;
            this.sy = 0;
            this.sWidth = sourceW;
            this.sHeight = sourceH;
            this.dx = this.widthPx * (0.5 + this.posLeft);
            this.dy = this.heightPx * 0.5 + this.widthPx * this.posTop;
            assert(this.posRight !== undefined, "posRight is undefined in getSourceAndDestCoords, this=" + this.id);
            this.dWidth = this.widthPx * (this.posRight - this.posLeft);
            this.dHeight = this.widthPx * (this.posBot - this.posTop);
            this.fovCoverage = this.dHeight / this.heightPx;
        }
        assert(!isNaN(this.dWidth) && !isNaN(this.dHeight), "getSourceAndDestCoords returned NaN for dWidth or dHeight, this=" + this.id);

    }

    /**
     * Convert a canvas x,y point to relative video coordinates vX, vY
     * Returns values that can be outside [0,1]
     */
    canvasToVideoCoords(x, y) {
        this.getSourceAndDestCoords()

        // we have the source and destination coordinates s and d
        // as in // ctx.drawImage(image, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight)
        // so we can calculate the relative video coordinates
        const vX = (x - this.dx) / this.dWidth * this.sWidth + this.sx;
        const vY = (y - this.dy) / this.dHeight * this.sHeight + this.sy;
        // return as video pixels, not canvas pixels
        return [vX, vY];


    }

    // and the inverse, convert video coordinates to canvas coordinates
    videoToCanvasCoords(vX, vY) {
        this.getSourceAndDestCoords()

        // we have the source and destination coordinates s and d
        // as in // ctx.drawImage(image, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight)
        // so we can calculate the relative video coordinates
        const cX = (vX - this.sx) / this.sWidth * this.dWidth + this.dx;
        const cY = (vY - this.sy) / this.sHeight * this.dHeight + this.dy;
        // return as canvas pixels
        return [cX, cY];
    }

    /**
     * Convert canvas coordinates to ORIGINAL video coordinates.
     * Used for tracking/analysis to ensure coordinates are resolution-independent.
     * Keyframes should be stored in original video coordinates.
     */
    canvasToVideoCoordsOriginal(x, y) {
        // First convert to display video coordinates
        const [displayX, displayY] = this.canvasToVideoCoords(x, y);

        // Scale from display to original coordinates
        const scaleX = this.originalVideoWidth / this.videoWidth;
        const scaleY = this.originalVideoHeight / this.videoHeight;

        return [displayX * scaleX, displayY * scaleY];
    }

    /**
     * Convert ORIGINAL video coordinates to canvas coordinates.
     * Used for tracking/analysis to render overlays and calculate LOS.
     * Keyframes stored in original coordinates are converted for display.
     */
    videoToCanvasCoordsOriginal(vX, vY) {
        // Scale from original to display coordinates
        const scaleX = this.videoWidth / this.originalVideoWidth;
        const scaleY = this.videoHeight / this.originalVideoHeight;

        const displayX = vX * scaleX;
        const displayY = vY * scaleY;

        // Then convert display video coordinates to canvas
        return this.videoToCanvasCoords(displayX, displayY);
    }

    updateCacheOverlay() {
        const frameSlider = NodeMan.get("FrameSlider", false);
        if (!frameSlider) return;

        // The cache line is cacheOverlay, not statusOverlay: that one belongs to
        // Point Track and the other analyses, and must stay when Show Cache is off.
        const showingCache = this.in.showCache?.value ?? false;
        if (!showingCache) {
            if (frameSlider.cacheOverlay || frameSlider.groupOverlay) {
                frameSlider.cacheOverlay = null;
                frameSlider.groupOverlay = null;
                frameSlider.needsCanvasRedraw = true;
            }
            return;
        }

        const vd = this.videoData;
        const cache = vd?.imageCache;
        if (!cache) return;

        const totalFrames = Sit.frames;
        if (!frameSlider.cacheOverlay || frameSlider.cacheOverlay.length !== totalFrames) {
            frameSlider.cacheOverlay = new Uint8Array(totalFrames);
        }

        let changed = false;
        for (let i = 0; i < totalFrames; i++) {
            const loaded = (cache[i] && cache[i].width > 0) ? 1 : 0;
            if (frameSlider.cacheOverlay[i] !== loaded) {
                frameSlider.cacheOverlay[i] = loaded;
                changed = true;
            }
        }

        if (vd.groups && vd.groups.length > 0) {
            const newGroupOverlay = [];
            for (const group of vd.groups) {
                let status;
                if (group.pending > 0) {
                    status = 'requested';
                } else if (group.loaded) {
                    let allCached = true;
                    for (let i = group.frame; i < group.frame + group.length; i++) {
                        if (!cache[i] || !cache[i].width) { allCached = false; break; }
                    }
                    status = allCached ? 'cached' : 'partial';
                } else {
                    let anyCached = false;
                    for (let i = group.frame; i < group.frame + group.length; i++) {
                        if (cache[i] && cache[i].width > 0) { anyCached = true; break; }
                    }
                    status = anyCached ? 'partial' : null;
                }
                if (status) {
                    newGroupOverlay.push({ start: group.frame, end: group.frame + group.length, status });
                }
            }
            const newJSON = JSON.stringify(newGroupOverlay);
            if (newJSON !== this._lastGroupOverlayJSON) {
                frameSlider.groupOverlay = newGroupOverlay;
                this._lastGroupOverlayJSON = newJSON;
                changed = true;
            }
        }

        if (changed) {
            frameSlider.needsCanvasRedraw = true;
        }
    }

}

// Install ELA, Noise and Full A-B analysis overlay methods on the prototype.
Object.assign(CNodeVideoView.prototype, analysisMethods);
