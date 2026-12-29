import {GlobalDateTimeNode, Globals, guiMenus, NodeMan, setRenderOne, Sit, unregisterFrameBlocker} from "./Globals";
import {acquirePlaybackControl, par} from "./par";
import {getCV, loadOpenCV} from "./openCVLoader";
import {getJsfeat, loadJsfeat} from "./jsfeatLoader";
import {applyAffine, interpolatePosition, invertAffine, viewStabilizationMatrix} from "./CVideoData";
import {EventManager} from "./CEventManager";
import {isKeyHeld, KeyMan} from "./KeyBoardHandler";
import {isAltRequired, registerBareKeyOwner} from "./AltShortcuts";
import {pointerHitRadius} from "./HandleStyle";
import {registerSurfaceInteraction} from "./SurfaceInteraction";
import {createVideoExporter, DefaultVideoFormat, getBestFormatForResolution, getVideoExtension} from "./VideoExporter";
import {drawVideoWatermark, ExportProgressWidget, getExportPrefix} from "./utils";
import {showConfirm, showError} from "./showError";
import {drawAttributionOnCanvas} from "./AttributionOverlay";
import {isLocal} from "./configUtils";
import {t} from "./i18n";
import {Color} from "three";
import {MotionBackgroundTracker} from "./MotionBackgroundTracker";
import {chooseMotionCalibration} from "./MotionCalibration";
import {measureAppearance, recommendMethod} from "./PointTrackRecommend";
import {MotionReacquisition} from './MotionReacquisition';
import {MotionTrackingRegime} from './MotionTrackingRegime';
import {addVideoAnalysisResolutionMenu, beginVideoAnalysis} from './VideoAnalysisResolution';
import {normalizeTrackSmoothing, smoothPointTrack, TrackPositionMap} from './PointTrackSmoothing';
import {
    ESTIMATED_COLOR, HIDDEN_COLOR, INTERPOLATED_COLOR, isUntrackedStatus, lostBetween, nextUntrackedFrame,
    sortedTrackFrames, TRACK_FRAME, trackFrameStatus,
} from './PointTrackCoverage';
import {hiddenBetween, hiddenRunAt, hideFromFrame, isHiddenFrame, serializeHiddenSpans, showFromFrame} from './PointTrackHidden';
import {showViewMessage} from './ViewMessage';
import {registerFrameRemap, remapFrameEntries} from './VFRTimeline';
import {addPointTrackFrequencyMenu, getPointTrackFrequencyAperture, getPointTrackFrequencyView,
    showPointTrackFrequencyGraph, removePointTrackFrequencyGraph, clampFrequencyRadiusOverride,
    setPointTrackFrequencyRadius, showNewPointTrackFrequencyGraph} from './PointTrackFrequencyGraph';
import {maxOf, minOf} from "./SafeArrays";
import {undoManager} from "./UndoManager";
import {PointTrackEdit} from "./PointTrackEdit";
import {pointTracks} from './PointTrackRegistry';
import {yieldToBrowser} from "./YieldToBrowser";

let cv = null;

// A user point resets the tracker's idea of where the object is: it becomes the
// newest anchor, any pending candidate is dropped and the miss count goes back
// to zero. Without that the tracker keeps aiming from a stale anchor and ignores
// the correction it was just handed.
function anchorsFromUserPoint(tracker, frame, x, y) {
    // A correction also invalidates the old velocity. Extrapolating the jump
    // from an erroneous auto point would immediately steer away from the click.
    tracker.motionAnchors = [{frame, x, y}];
    tracker.motionLastFrame = frame;
    tracker.motionCandidate = null;
    tracker.motionTrail = [];
    tracker.motionScores = [];
    tracker.motionMisses = 0;
    tracker.motionOffscreen = false;
    tracker.motionReacquisition?.reset();
    tracker.motionRegime?.reset();
}

// Settings the user can change from the menu BEFORE Point Track is enabled —
// that is, before the tracker object exists at all. Without somewhere to hold
// them the menu silently reverts: the setter has no tracker to write to and
// drops the value, then .listen() repaints the old one, with no error anywhere.
// These are applied to the tracker the moment it is created. The defaults are the
// ObjectTracker constructor's, so a tracker made with no menu changes is unchanged.
const pendingTrackingSettings = {
    // Motion (Background) is the default: it is the method that tracks small objects over
    // moving terrain, sea or sky, which is most of what gets tracked. Saves that never
    // recorded a method still load as Template Match (see deserializeAutoTracking).
    trackingMethod: 'motion',
    motionPolarity: 'both',
    motionGap: 3,
    motionSamples: 8,
    motionSlack: 0,
    motionThreshold: 6,
    smoothingFrames: 0,
    trackRadius: 30,
    searchRadius: 50,
    featureSize: 4,
    useMask: true,
    brightnessThreshold: 128,
    trackingColor: new Color(0xff0000),
    colorDistance: 80,
};

function applyPendingTrackingSettings(tracker) {
    // A Color is copied, never shared: the menu edits the pending one in place.
    for (const [key, value] of Object.entries(pendingTrackingSettings)) {
        tracker[key] = value instanceof Color ? value.clone() : value;
    }
}

// Auto Tracking - Automatic object tracking using OpenCV template matching or centroid tracking
// This is distinct from Manual Tracking (CNodeTrackingOverlay) which requires manual keyframe placement

// Separable Gaussian blur on a Float32Array luma plane. Used by peak tracking
// to suppress noise and emphasise features near the chosen size scale.
function gaussianBlur1D(luma, w, h, sigma) {
    const radius = Math.max(1, Math.ceil(sigma * 3));
    const size = radius * 2 + 1;
    const kernel = new Float32Array(size);
    const denom = 2 * sigma * sigma;
    let sum = 0;
    for (let i = 0; i < size; i++) {
        const x = i - radius;
        kernel[i] = Math.exp(-(x * x) / denom);
        sum += kernel[i];
    }
    for (let i = 0; i < size; i++) kernel[i] /= sum;

    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let v = 0;
            for (let k = -radius; k <= radius; k++) {
                const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
                v += luma[y * w + xx] * kernel[k + radius];
            }
            tmp[y * w + x] = v;
        }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let v = 0;
            for (let k = -radius; k <= radius; k++) {
                const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
                v += tmp[yy * w + x] * kernel[k + radius];
            }
            out[y * w + x] = v;
        }
    }
    return out;
}

export class ObjectTracker {
    // Unmanaged instances are also used by the tracking probes and unit tests.
    get editable() { return !this.trackId || this === objectTracker; }
    get isAutoPoint() { return this.trackingMethod === 'autoPoint' || this.trackingMethod === 'autoDarkPoint'; }

    constructor(videoView) {
        this.videoView = videoView;
        this.enabled = false;
        this.tracking = false;
        this.overlayCreated = false;
        this.overlay = null;
        this.overlayCtx = null;

        this.trackX = 0;
        this.trackY = 0;
        // True once trackX/trackY hold a real position rather than the placeholder
        // above - set when a save is restored. createOverlay() seeds the cursor to
        // the middle of the video only while this is false.
        this.trackPositionSet = false;
        this.trackRadius = 30;

        this.trackedPositions = new Map();
        this.smoothingFrames = 0;
        this.manualKeyframes = new Set();

        this.isDragging = false;
        this.draggingKeyframe = null;
        this.lastMouseX = 0;
        this.lastMouseY = 0;

        this.tracker = null;
        this.trackerType = 'CSRT';

        // Hold-key loops: ' (advance & track at fps) and ; (rewind & delete keyframes)
        this.holdLoopActive = false;

        this.brightnessThreshold = 128;  // 0-255, used by centerOnBright/centerOnDark methods

        // Skip masked pixels when centring (see calculateWeightedCentroid). Default ON, which
        // changes nothing for anyone without a mask - and someone who has painted one has
        // already said those pixels are not to be used.
        this.useMask = true;

        // Used by centerOnColor: target color (Three.js Color) and the maximum
        // RGB Euclidean distance (0..441) a pixel may be from that color and
        // still contribute to the centroid. The weight is (distance - colorDistance),
        // so pixels closer to the target color dominate, exactly mirroring the
        // (brightness - threshold) weight used by Center on Bright.
        this.trackingColor = new Color(0xff0000);
        this.colorDistance = 80;

        // Feature size in image pixels — Gaussian sigma applied before peak
        // detection. Higher = smoother / larger features, smaller noise
        // suppressed. Range 2..20 in the GUI.
        this.featureSize = 4;
        this.featureSizePreview = false;

        // Search radius - how far from previous position to search for template match
        this.searchRadius = 50;  // pixels

        // Tracking method:
        //   'template'        — OpenCV template matching
        //   'opticalflow'     — jsfeat Lucas-Kanade
        //   'centerOnBright'  — brightness-weighted centroid above threshold
        //   'centerOnDark'    — brightness-weighted centroid below threshold
        //   'centerOnColor'   — color-similarity-weighted centroid within colorDistance
        //   'highPeak'        — local-maximum peak (blob-shaped, motion-extrapolated)
        //   'lowPeak'         — local-minimum peak (dark blob)
        //   'motion'          — background-motion subtraction (see below; default)
        //   'sam2'            — server-side SAM2 segmentation
        this.trackingMethod = 'motion';

        // Motion tracking: the only method that does not key on appearance. It
        // asks what is inconsistent with the BACKGROUND's own motion, so it can
        // follow a target across clutter of identical brightness and texture,
        // where template matching and the centroid methods have nothing to lock
        // onto. See MotionBackgroundTracker.js.
        this.motionTracker = null;
        // Frames between the background samples. Larger separates the target
        // from where it used to be; too large and the planar-background
        // assumption starts to break down.
        this.motionGap = 3;
        // How many earlier frames the background median is built from.
        this.motionSamples = 8;
        // Px of background displacement to forgive. 0 for a flat, nadir scene;
        // 2-3 for rugged terrain viewed obliquely, where real parallax means no
        // single homography can cancel the background exactly.
        this.motionSlack = 0;
        // Detection threshold, in units of the response's own robust noise.
        this.motionThreshold = 6;
        // Which way the target differs from its background.
        this.motionPolarity = 'both';
        // Consecutive frames with no trusted detection, and how many of those to
        // ride out before giving up and holding still.
        this.motionMisses = 0;
        this.motionMaxCoast = 15;
        this.motionRegime = new MotionTrackingRegime();
        // While lost, attempt a wide re-acquisition this often (frames).
        this.motionReacquireEvery = 5;
        // Largest believable frame-to-frame jump, in decoded-image pixels, for an
        // object that is otherwise stationary. Scaled up by how fast the object
        // has actually been moving, so a fast target is not held back.
        this.motionMinJump = 6;
        // A sighting waiting for a second one to confirm it.
        this.motionCandidate = null;
        // Scores of recent accepted detections, so the tracker can judge a new
        // sighting against what this particular clip has been yielding rather
        // than against a fixed number.
        this.motionScores = [];
        // Recent unconfirmed sightings, for the coherence test.
        this.motionTrail = [];
        // Largest believable change of velocity between sightings, px/frame^2.
        this.motionCoherence = 4;
        // Draw the motion field itself instead of the video — what the detector
        // is actually working from.
        this.showMotionField = false;
        this.motionFieldCache = null;
        this.motionLastFrame = null;
        this.motionOffscreen = false;
        this.motionReacquisition = new MotionReacquisition();
        // Frames where the object was actually measured, in decoded-image
        // coordinates. The gate is aimed from these and from nothing else.
        this.motionAnchors = [];
        // Rolling record of why each frame was accepted or rejected. Diagnosing
        // a lost lock from the resulting track alone is guesswork — the track
        // cannot tell you whether the detector saw nothing or the gate was
        // pointed somewhere else, and those need opposite fixes. Local builds
        // only, alongside the window._objectTracker hook.
        this.motionDebug = isLocal ? [] : null;

        // Maximum number of keyframes to display (0 = none, 100 = all)
        this.showMaxKeyframes = 20;

        // "Edit Head Only": restrict dragging to the head - the point at the
        // current frame, under the yellow cursor. With a dense track the older
        // keyframes crowd the cursor and win the click, so nudging the current
        // point silently moves a neighbour instead. Everything still DRAWS; the
        // parts that can no longer be grabbed just fade back (see renderOverlay).
        this.editHeadOnly = false;

        // {frame0, frame1, font, inColor, outColor} while a render animates
        // In/Out (Render Widening Video): the overlay then draws only that part
        // of the track, with the frame number at each end, in place of the
        // whole trail.
        this.trackSpan = null;

        // Optical flow state (for absolute tracking from initial frame)
        this.initialGrayImage = null;
        this.initialPyramid = null;
        this.initialKeypoints = null;
        this.initialKeypointCoords = null;
        this.initialCenter = null;

        // Store initial template for absolute tracking (prevents drift)
        this.initialTemplate = null;
        this.initialTemplateFrame = null;

        this.guiFolder = null;
        this.playbackControl = null;
        this.lastTrackedFrame = undefined;

        // Track video dimensions to detect when video changes
        // Start can be pressed before the overlay has rendered even once.
        // The first render must not treat the current video as a replacement.
        const initialVideoDimensions = this.getImageDimensions();
        this.lastVideoWidth = initialVideoDimensions.width;
        this.lastVideoHeight = initialVideoDimensions.height;
        
        this.thresholdPreview = false;
    }
    
    createOverlay() {
        if (this.overlayCreated) return;
        this.overlayCreated = true;
        
        this.overlay = document.createElement('canvas');
        this.overlay.style.position = 'absolute';
        this.overlay.style.top = '0';
        this.overlay.style.left = '0';
        this.overlay.style.width = '100%';
        this.overlay.style.height = '100%';
        this.overlay.style.pointerEvents = 'none';
        this.overlay.style.zIndex = '100';
        this.videoView.div.appendChild(this.overlay);
        this.overlayCtx = this.overlay.getContext('2d');
        
        this.hookMouseHandler();
        
        // Seed the cursor only when nothing has placed it yet. A tracker restored
        // from a save already has its position, and the overlay may not be created
        // until well after the restore (a track loaded disabled creates it on the
        // user's first enable) - seeding then would discard the saved position.
        if (!this.trackPositionSet) {
            const {width, height} = this.getImageDimensions();
            this.trackX = width / 2;
            this.trackY = height / 2;
            this.trackPositionSet = true;
        }
    }
    
    finishPointEdit(edit, description) {
        if (!edit || (this.trackId && !pointTracks.includes(this))) return;
        const id = this.trackId;
        const action = edit.action(this, description, () => id ? pointTracks.find(track => track.trackId === id) : this);
        if (action) undoManager.add(action);
    }

    hookMouseHandler() {
        const view = this.videoView;
        const mouse = view.mouse;
        if (!mouse) return;

        // The cursor and the keyframes are grabbed through the interaction router, above the
        // view's own chrome: the header strip (priority 100) and the edge-resize handles (110).
        // Both lie over the top of the video, so a point near the top edge could not be picked
        // up - the press moved or resized the view instead. Header icons and open menus still
        // keep their presses, because they stop pointerdown before it reaches the router.
        this.unregisterGrabInteraction = registerSurfaceInteraction(view.div, {
            view, model: this, content: false, profile: "pointTrack",
            intent: {priority: 120},
            // Step aside for the view-edit key, as the view's own handler does (CMouseHandler).
            enabled: () => this.enabled && this.editable && !(view.dragKey && isKeyHeld(view.dragKey)),
            // Shift-click anywhere on the picture puts the cursor there, also
            // inside the cursor's circle and on a cross. It has a low priority,
            // so the tools that use Shift on the video keep it: the mask
            // rectangle (90) and the manual tracking handles (70).
            hitTest: e => e.shiftKey ? (this.videoPointAt(e.clientX, e.clientY) ? {priority: 50} : null)
                : this.grabAt(e.clientX, e.clientY, e) ? {} : null,
            begin: e => {
                const place = e.shiftKey ? this.videoPointAt(e.clientX, e.clientY) : null;
                const grab = e.shiftKey ? null : this.grabAt(e.clientX, e.clientY, e);
                if (!grab && !place) return false;
                // A hidden frame takes no point: say so, or the drag looks broken.
                const hidden = hiddenRunAt(this.hiddenSpans, Math.floor(par.frame));
                if (hidden) showViewMessage(view, t("tracking.hidden.noPoint", {...hidden, frame: Math.floor(par.frame)}));
                mouse.newPosition(e, true);
                this.isDragging = true;
                this.dragEdit = new PointTrackEdit(this);
                this.touchOnHead = e.pointerType === "touch" && grab?.keyframe === null;
                if (grab) {
                    this.draggingKeyframe = grab.keyframe;
                    this.lastMouseX = grab.vX;
                    this.lastMouseY = grab.vY;
                    return;
                }
                // Shift-click: a user point at the click, as if the cursor had
                // been dragged there. The press then drags it on. On a
                // stabilized picture the point is the one shown under the click,
                // and stabilization goes off, so the drag is on the frame's own
                // picture.
                this.stopStabilizationForTracking();
                this.draggingKeyframe = null;
                this.dragEdit.touch(this, Math.floor(par.frame));
                this.placeUserPoint(place.vX, place.vY);
                // The drag moves the point by the mouse's own motion: start from
                // the screen position, not from the point (they differ by the
                // stabilization shift that was on).
                [this.lastMouseX, this.lastMouseY] = this.videoCoordsAt(e.clientX, e.clientY);
                this.updateSliderStatus();
            },
            move: e => {
                this.touchOnHead = false;
                mouse.newPosition(e);
                const [vX, vY] = view.canvasToVideoCoordsOriginal(mouse.x, mouse.y);

                const dx = vX - this.lastMouseX;
                const dy = vY - this.lastMouseY;
                this.lastMouseX = vX;
                this.lastMouseY = vY;

                this.dragEdit?.touch(this, this.draggingKeyframe ?? Math.floor(par.frame));
                if (this.draggingKeyframe !== null) {
                    const pos = this.trackedPositions.get(this.draggingKeyframe);
                    if (pos) {
                        pos.x += dx;
                        pos.y += dy;
                        this.trackedPositions.set(this.draggingKeyframe, pos);
                    }
                } else {
                    this.placeUserPoint(this.trackX + dx, this.trackY + dy);
                }
                this.updateSliderStatus();
            },
            rollback: () => {
                const action = this.dragEdit?.action(this, "", () => this);
                action?.undo();
                this.dragEdit = null;
                this.isDragging = false;
                this.draggingKeyframe = null;
            },
            end: (e, reason) => {
                if (!this.isDragging) return;
                // A stationary tap inside the cursor is still a placement.
                // A drag instead uses the original offset under the finger.
                if (this.touchOnHead && reason === "released" && !this.tracking && !par.playbackLocked) {
                    const point = this.videoPointAt(e.clientX, e.clientY);
                    if (point) {
                        this.dragEdit.touch(this, Math.floor(par.frame));
                        this.placeUserPoint(point.vX, point.vY);
                        this.updateSliderStatus();
                    }
                }
                if (!this.runEdit && !this.holdLoopActive) this.finishPointEdit(this.dragEdit, "Move tracked point");
                this.dragEdit = null;
                this.isDragging = false;
                this.draggingKeyframe = null;
                if (this.tracking) {
                    this.initializeTracker();
                }
            },
            // Winning the press here also wins the hover, so the view's own handler stops
            // hearing the pointer over a grabbable point. Pass the moves on: the Delete key
            // finds its keyframe from mouse.x / mouse.y.
            hover: e => { if (e) mouse.handleMouseMove(e); },
        });

        // A touch away from the cursor can be the start of a pan or pinch. Wait
        // for release before placing the point, leaving star circles and other
        // tools above this action, and preserving the video's long-press menu.
        this.unregisterTapInteraction = registerSurfaceInteraction(view.canvas, {
            view, model: this, content: false, profile: "pointTrack",
            enabled: () => this.enabled && this.editable && !this.tracking && !this.holdLoopActive
                && !par.playbackLocked && !(view.dragKey && isKeyHeld(view.dragKey)),
            intent: {kind: "pending", priority: 20},
            hitTest: e => e.pointerType === "touch" && this.videoPointAt(e.clientX, e.clientY) ? {} : null,
            hitSurface: () => false,
            contextMenu: e => mouse.handleContextMenu(e),
            click: e => {
                const place = this.videoPointAt(e.clientX, e.clientY);
                if (!place) return;
                const frame = Math.floor(par.frame);
                const hidden = hiddenRunAt(this.hiddenSpans, frame);
                if (hidden) {
                    showViewMessage(view, t("tracking.hidden.noPoint", {...hidden, frame}));
                    return;
                }
                this.stopStabilizationForTracking();
                const edit = new PointTrackEdit(this);
                edit.touch(this, frame);
                this.placeUserPoint(place.vX, place.vY);
                this.finishPointEdit(edit, "Place tracked point");
                this.updateSliderStatus();
            },
        });

        // An unpinned header must not come up over a point it would hide and take the press of.
        this.removeHeaderRevealBlocker = view.addHeaderRevealBlocker?.(
            (x, y) => this.enabled && this.editable && this.grabAt(x, y) !== null);

        this.keydownListener = (data) => {
            if (!this.enabled || !this.editable) return;
            // Ignore OS auto-repeat — hold loops start once on first keydown
            // and run until KeyMan reports the key released.
            if (data.event?.repeat) return;
            const key = data.key.toLowerCase();
            if (key === 'backspace' || key === 'delete') {
                // The crosses are not drawn on a stabilized picture, and the mouse
                // is over the moved picture: there is nothing to pick.
                if (this.isStabilized()) return;
                const x = mouse.x;
                const y = mouse.y;
                const [vX, vY] = this.videoView.canvasToVideoCoordsOriginal(x, y);
                const clickedKeyframe = this.findClickedKeyframe(vX, vY);
                if (clickedKeyframe !== null) {
                    const edit = new PointTrackEdit(this);
                    edit.touch(this, clickedKeyframe);
                    this.trackedPositions.delete(clickedKeyframe);
                    this.manualKeyframes.delete(clickedKeyframe);
                    if (!this.runEdit && !this.holdLoopActive) this.finishPointEdit(edit, "Delete tracked point");
                    this.updateSliderStatus();
                    setRenderOne(true);
                }
            } else if ((key === "'" || key === ";")
                // Alt+; and Alt+' nudge the Start Time while Alt is required (AltShortcuts.js);
                // Point Track keeps the bare keys.
                && !(isAltRequired() && data.event?.altKey)
                && !this.holdLoopActive && !this.tracking) {
                this.stopStabilizationForTracking();
                this.holdLoopActive = true;
                this.runHoldLoop(key === "'" ? 'forward' : 'backward').catch(error => {
                    console.error('Point tracking failed', error);
                    showError(`Point tracking failed: ${error.message}`);
                });
            }
        };
        EventManager.addEventListener("keydown", this.keydownListener);
    }

    // Hold-key playback used to combine auto and manual tracking:
    //   '  : advance frame-by-frame at video fps, running the tracker on
    //        each new frame. Lets the user step into the track and verify
    //        each step before committing.
    //   ;  : step backward at video fps, deleting any tracked keyframe at
    //        each frame. Lets the user rewind through a bad auto-track
    //        section, then re-anchor manually.
    async runHoldLoop(direction) {
        const videoData = this.videoView?.videoData;
        if (!videoData) { this.holdLoopActive = false; return; }

        const fps = Sit.fps || 30;
        const targetInterval = 1000 / fps;
        const lastFrame = Sit.bFrame ?? (Sit.frames - 1);
        const firstFrame = Sit.aFrame ?? 0;
        const heldKey = direction === 'forward' ? "'" : ";";

        const edit = new PointTrackEdit(this, true);
        const savedPaused = par.paused;
        par.paused = true;

        // Forward mode runs the actual tracking algorithm. Re-init the
        // template/keypoints from the current position so a fresh hold press
        // (after the user has e.g. just placed a manual keyframe) starts
        // matching from there, not from a stale earlier feature.
        try {
            if (direction === 'forward') {
                // The keyboard path can be used before Start or Analyse Object
                // has loaded the selected method's library.
                if (this.isAutoPoint) {
                    const {AutoPointTracker} = await import("./PointTrackAuto");
                    this.autoPoint = new AutoPointTracker({dark: this.trackingMethod === 'autoDarkPoint'});
                } else if (this.trackingMethod === 'motion' || this.trackingMethod === 'template') {
                    await loadOpenCV();
                    cv = getCV();
                } else if (this.trackingMethod === 'opticalflow' && !getJsfeat()) {
                    await loadJsfeat();
                }
                if (!this.enabled || !this.editable || !this.holdLoopActive || !KeyMan.isKeyHeld(heldKey)) return;
                this.analysisResolutionSession = beginVideoAnalysis(videoData, () => { this.tracking = false; });
                this.tracking = true;
                this.lastTrackedFrame = Math.floor(par.frame);
                this.initializeTracker();
                Globals.justVideoAnalysis = true;
            }
            while (this.holdLoopActive && this.editable && KeyMan.isKeyHeld(heldKey) && (direction !== 'forward' || this.tracking)) {
                const tickStart = performance.now();
                const cur = Math.floor(par.frame);

                if (direction === 'forward') {
                    let nf = cur + 1;
                    if (nf > lastFrame) break;
                    if (this.isHiddenFrame(nf)) {
                        nf = this.resumeAfterHidden(nf, lastFrame, frame => { par.frame = frame; });
                        if (nf === null) break;
                    }
                    par.frame = nf;
                    // force=true so we re-run the algorithm even if the new
                    // frame already has a stale stored position.
                    if (!await this.trackStep(videoData, nf, () => KeyMan.isKeyHeld(heldKey) && this.tracking, true)) break;
                } else {
                    // Delete any keyframe at the current frame, then step back.
                    this.trackedPositions.delete(cur);
                    this.manualKeyframes.delete(cur);
                    const nf = cur - 1;
                    if (nf < firstFrame) break;
                    par.frame = nf;
                    videoData.getImage(nf);
                    await videoData.waitForFrame(nf, 5000);
                    // Snap the cursor to whatever interpolated position remains
                    // (or leave it where it was if the track is now empty).
                    const ip = this.getInterpolatedPosition(nf);
                    if (ip) { this.trackX = ip.x; this.trackY = ip.y; }
                }

                if (this.videoView?.renderCanvas) {
                    this.videoView.renderCanvas(par.frame);
                }
                this.updateSliderStatus();

                const elapsed = performance.now() - tickStart;
                const sleep = Math.max(0, targetInterval - elapsed);
                await new Promise(r => setTimeout(r, sleep));
            }
        } finally {
            if (direction === 'forward') {
                this.analysisResolutionSession?.end();
                this.analysisResolutionSession = null;
                this.tracking = false;
                Globals.justVideoAnalysis = false;
            }
            par.paused = savedPaused;
            this.holdLoopActive = false;
            this.finishPointEdit(edit, direction === "forward" ? "Track forward" : "Rewind tracked points");
            setRenderOne(true);
        }
    }
    
    getImageDimensions() {
        // Returns the source video's *original* dimensions — the canonical
        // reference for tracker positions. This is stable across resolution
        // changes from the videoMaxSize quality preset, so positions saved at
        // one preset render correctly under any other.
        const videoData = this.videoView?.videoData;
        if (!videoData) return {width: 1920, height: 1080};
        return {
            width: videoData.originalVideoWidth || videoData.videoWidth || 1920,
            height: videoData.originalVideoHeight || videoData.videoHeight || 1080,
        };
    }

    // Scale a tracker-coord (original-video) point to actual decoded image
    // coords for pixel-level operations on a specific image.
    trackerToImage(p, image) {
        const vd = this.videoView?.videoData;
        const origW = vd?.originalVideoWidth;
        const origH = vd?.originalVideoHeight;
        if (!origW || !origH) return {x: p.x, y: p.y};
        const w = image?.width || image?.videoWidth || vd?.videoWidth || origW;
        const h = image?.height || image?.videoHeight || vd?.videoHeight || origH;
        return {x: p.x * w / origW, y: p.y * h / origH};
    }

    // Inverse of trackerToImage — for converting an algorithm result back to
    // tracker (original-video) coords before storing.
    imageToTracker(p, image) {
        const vd = this.videoView?.videoData;
        const origW = vd?.originalVideoWidth;
        const origH = vd?.originalVideoHeight;
        if (!origW || !origH) return {x: p.x, y: p.y};
        const w = image?.width || image?.videoWidth || vd?.videoWidth || origW;
        const h = image?.height || image?.videoHeight || vd?.videoHeight || origH;
        return {x: p.x * origW / w, y: p.y * origH / h};
    }
    
    showOverlay() {
        if (this.overlay) this.overlay.style.display = 'block';
    }
    
    hideOverlay() {
        if (this.overlay) {
            this.overlay.style.display = 'none';
            if (this.overlayCtx) {
                this.overlayCtx.clearRect(0, 0, this.overlay.width, this.overlay.height);
            }
        }
    }
    
    enable() {
        this.enabled = true;
        this.createOverlay();
        this.showOverlay();
        // The timeline shows the track for as long as Point Track is on, not
        // only after the next edit or run.
        this.updateSliderStatus();
        setRenderOne(true);
    }
    
    disable() {
        this.holdLoopActive = false;
        if (this.tracking) this.stopTracking();
        this.analysisResolutionSession?.end();
        this.analysisResolutionSession = null;
        this.motionFieldResolutionSession?.end();
        this.motionFieldResolutionSession = null;
        this.enabled = false;
        this.tracking = false;
        this.hideOverlay();
        this.clearSliderStatus();
        unregisterFrameBlocker('objectTracking');
    }
    
    startTracking() {
        if (!this.enabled || !this.editable || this.tracking || this.holdLoopActive) return;
        const run = hiddenRunAt(this.hiddenSpans, Math.floor(par.frame));
        if (run) {
            showViewMessage(this.videoView, t("tracking.hidden.cannotStart", {...run, next: run.end + 1}));
            return;
        }
        this.stopStabilizationForTracking();
        this.playbackControl = acquirePlaybackControl(() => this.stopTracking());
        if (!this.playbackControl) return;
        this.runEdit = new PointTrackEdit(this, true);
        this.trackingRunId = (this.trackingRunId || 0) + 1;
        this.tracking = true;
        this.lastTrackedFrame = Math.floor(par.frame);
        if (GlobalDateTimeNode) GlobalDateTimeNode.liveMode = false;
        KeyMan.clearAll();
        if (startMenuItem) startMenuItem.name(t("tracking.start.stopLabel"));
        this.updateSliderStatus();
        Globals.justVideoAnalysis = true;
        NodeMan.get('FrameSlider', false)?.updatePlaybackControls();

        // Acquire the playhead before loading libraries, so Space/Stop can
        // cancel startup too, and a late load cannot restart a stopped run.
        this.trackingPromise = this.runFastTrackingLoop().catch(error => {
            console.error('Point tracking failed', error);
            showError(`Point tracking failed: ${error.message}`);
        });
    }
    
    async runFastTrackingLoop() {
        const runId = this.trackingRunId;
        try {
            if (this.playbackControl) {
                if (this.trackingMethod === 'sam2') {
                    await runSAM2Tracking(this, runId);
                    return;
                }
                if (this.isAutoPoint) {
                    const {AutoPointTracker} = await import("./PointTrackAuto");
                    this.autoPoint = new AutoPointTracker({dark: this.trackingMethod === 'autoDarkPoint'});
                } else if (this.trackingMethod === 'motion' || this.trackingMethod === 'template') {
                    await loadOpenCV();
                    cv = getCV();
                } else if (this.trackingMethod === 'opticalflow' && !getJsfeat()) {
                    await loadJsfeat();
                }
                if (!this.tracking || runId !== this.trackingRunId) return;
                this.analysisResolutionSession = beginVideoAnalysis(this.videoView?.videoData, () => this.stopTracking());
                this.initializeTracker();
            }
            await this.trackFrames(runId);
        } finally {
            // A stopped run may still be returning from a decode wait after
            // the user has already started another one.
            if (runId === this.trackingRunId) this.onTrackingComplete();
        }
    }

    async trackFrames(runId) {
        const startFrame = Math.floor(par.frame);
        const bFrame = Sit.bFrame ?? (Sit.frames - 1);
        const videoData = this.videoView?.videoData;

        if (!videoData) return;

        // Target 25 FPS for visual updates (40ms per render)
        const targetRenderInterval = 40; // ms
        let lastRenderTime = performance.now();

        const running = () => this.tracking && runId === this.trackingRunId;

        for (let frame = startFrame; frame <= bFrame; frame++) {
            if (!running()) break;

            // A hidden section: go on from a user point just after it, or stop.
            if (this.isHiddenFrame(frame)) {
                const next = this.resumeAfterHidden(frame, bFrame, f => {
                    if (this.playbackControl) this.playbackControl.setFrame(f); else par.frame = f;
                });
                if (next === null) break;
                frame = next;
            }

            // Set current frame
            if (this.playbackControl) this.playbackControl.setFrame(frame);
            else par.frame = frame; // Hold-key / standalone tracking callers.

            if (!await this.trackStep(videoData, frame, running)) break;

            // Only render and yield if enough time has passed (target 25 FPS visual updates)
            const now = performance.now();
            const shouldRender = (now - lastRenderTime >= targetRenderInterval) || (frame === bFrame);

            if (shouldRender) {
                // Render the video viewport
                if (this.videoView && this.videoView.renderCanvas) {
                    this.videoView.renderCanvas(frame);
                }
                // Update slider status
                this.updateSliderStatus();

                lastRenderTime = now;

                // Only yield to browser when we render (keep UI responsive)
                await yieldToBrowser();
            }
        }

    }

    // Measure one frame. Start and the ' hold key both step through this, so a
    // frame that cannot be measured is handled the same way in each. Returns
    // false only when stillRunning() turned false during the wait.
    async trackStep(videoData, frame, stillRunning, force = false) {
        // Nothing is measured on a hidden frame.
        if (this.isHiddenFrame(frame)) return true;
        // Skip held (synthesized duplicate) frames: identical pixels as the
        // prior canonical V, so template-matching would produce the same answer
        // at the same wall-clock budget. Carry the previous tracked position
        // forward so any consumer reading trackedPositions.get(frame) sees a
        // value, but skip the work.
        if (typeof videoData.isHeldFrame === "function" && videoData.isHeldFrame(frame) && !this.isUserPoint(frame)) {
            const prev = this.trackedPositions.get(frame - 1);
            if (prev) {
                this.trackedPositions.set(frame, {...prev});
                this.lastTrackedFrame = frame;
            }
            else if (this.trackingMethod === 'motion' || this.isAutoPoint) this.trackedPositions.markUnmeasured(frame);
            return true;
        }

        videoData.getImage(frame);
        const ready = await videoData.waitForFrame(frame, 5000);
        if (!stillRunning()) return false;
        // A frame that did not decode (a corrupt frame, or a timeout) stays
        // unmeasured and tracking continues with the next frame. getImage()
        // may show a nearby frame for smooth playback; never turn that
        // fallback into a measurement at the requested time. A forced
        // re-track replaces the frame's old auto point, so that point must
        // not survive as a measurement either; a user point always stays.
        if (!ready) {
            if (this.isAutoPoint && this.autoPoint) this.autoPoint.pending = null;
            if (force && !this.isUserPoint(frame)) this.trackedPositions.markUnmeasured(frame);
            return true;
        }

        this.trackFrame(frame, force);
        if (this.trackedPositions.has(frame)) this.lastTrackedFrame = frame;
        return true;
    }

    stopTracking() {
        if (!this.tracking && !this.playbackControl) return;
        this.trackingRunId = (this.trackingRunId || 0) + 1;
        this.tracking = false;
        this.analysisResolutionSession?.end();
        this.analysisResolutionSession = null;
        if (this.tracker) {
            this.tracker = null;
        }
        par.paused = true;
        if (this.playbackControl) {
            this.playbackControl.setFrame(this.lastTrackedFrame);
            this.playbackControl.release();
            this.playbackControl = null;
        } else if (this.lastTrackedFrame !== undefined) {
            par.frame = this.lastTrackedFrame;
        }
        Globals.justVideoAnalysis = false;
        this.finishPointEdit(this.runEdit, "Track object");
        this.runEdit = null;
        this.refreshSmoothedOutput();
        this.updateSliderStatus();
        NodeMan.get('FrameSlider', false)?.updatePlaybackControls();
        if (startMenuItem) startMenuItem.name(t("tracking.start.label"));
        setRenderOne(true);
    }
    
    onTrackingComplete() {
        this.stopTracking();
    }
    
    initializeTracker() {
        const frame = Math.floor(par.frame);
        const given = this.trackedPositions.get(frame);
        if (given) {
            this.trackX = given.x;
            this.trackY = given.y;
        } else {
            this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
        }
        
        this.resetTemplates();
        
        this.initialGrayImage = null;
        this.initialPyramid = null;
        this.initialKeypoints = null;
        this.initialKeypointCoords = null;
        this.initialCenter = null;

        // Cached homographies describe one forward walk through one clip; a
        // fresh run must not compose them into a different one.
        this.resetMotionHistory();
    }

    // Motion (Background) state that refers to earlier frames: prediction anchors,
    // homographies, the trail. Reset when a run restarts, the track is cleared, or the
    // frame numbers change (VFR Fix).
    resetMotionHistory() {
        if (this.motionTracker) this.motionTracker.reset();
        this.motionMisses = 0;
        this.motionOffscreen = false;
        this.motionLastFrame = null;
        this.motionReacquisition?.reset();
        this.motionAnchors = [];
        this.motionCandidate = null;
        this.motionScores = [];
        this.motionTrail = [];
    }
    
    isWithinTrackPoint(vX, vY) {
        const dx = vX - this.trackX;
        const dy = vY - this.trackY;
        return (dx * dx + dy * dy) <= (this.trackRadius * this.trackRadius);
    }

    // What a press at this page point would pick up: a manual keyframe ({keyframe: frame}),
    // the head ({keyframe: null}), or nothing (null). vX / vY are the point in original-video
    // coordinates. Edit Head Only skips the keyframe test entirely, so an old keyframe lying
    // near the cursor cannot take the drag.
    // The point under a screen position, in original video pixels.
    videoCoordsAt(clientX, clientY) {
        const rect = this.videoView.canvas.getBoundingClientRect();
        return this.videoView.canvasToVideoCoordsOriginal(clientX - rect.left, clientY - rect.top);
    }

    // The point on the frame's own picture under a screen position, or null
    // when the position is not on the picture. On a stabilized picture it is
    // the point that stabilization draws there.
    videoPointAt(clientX, clientY) {
        let [vX, vY] = this.videoCoordsAt(clientX, clientY);
        if (this.isStabilized()) ({x: vX, y: vY} = this.unstabilizedPoint(par.frame, {x: vX, y: vY}));
        const {width, height} = this.getImageDimensions();
        return vX >= 0 && vY >= 0 && vX < width && vY < height ? {vX, vY} : null;
    }

    // True while the video view shows the stabilized picture. That picture is
    // moved, so Point Track does not draw its cursor, trail or crosses on it.
    isStabilized() {
        const vd = this.videoView?.videoData;
        return !!(vd?.stabilizationEnabled && vd.stabilizationData && vd.stabilizationReferencePoint);
    }

    // More point tracking turns stabilization off first, and says so. A run
    // (Start Point Track, or holding ; or ') reads the picture that the view
    // shows, so on a stabilized picture its points would be in the wrong
    // place. Enable Stabilization turns it on again.
    stopStabilizationForTracking() {
        if (!this.isStabilized()) return false;
        this.videoView.videoData.setStabilizationEnabled(false);
        stabilizeToggleMenuItem?.name(t("tracking.stabilizeToggle.enableLabel"));
        // Motion Analysis keeps its own label for its own stabilization.
        EventManager.dispatchEvent("videoStabilizationChanged", {videoData: this.videoView.videoData});
        showViewMessage(this.videoView, t("tracking.stabilizeToggle.offForTracking"));
        setRenderOne(true);
        return true;
    }

    // The cursor goes to (x, y), and the current frame gets a user point there:
    // what a drag of the cursor and a shift-click do. A hidden frame holds no
    // point (PointTrackHidden.js): the cursor moves, but nothing is stored.
    placeUserPoint(x, y) {
        this.trackX = x;
        this.trackY = y;
        const frame = Math.floor(par.frame);
        if (this.isHiddenFrame(frame)) return;
        this.trackedPositions.set(frame, {x, y});
        this.manualKeyframes.add(frame);
    }

    grabAt(clientX, clientY, event) {
        // The cursor and the crosses are not drawn on a stabilized picture.
        if (this.isStabilized()) return null;
        const [vX, vY] = this.videoCoordsAt(clientX, clientY);
        if (event?.pointerType === "touch") {
            // Compare in screen pixels, including when only a crop of the source
            // is visible. Prefer the closest point in a cluster of small crosses.
            const view = this.videoView;
            const scale = view.dWidth / (view.sWidth || view.videoWidth || view.originalVideoWidth)
                * ((view.videoWidth || view.originalVideoWidth) / view.originalVideoWidth);
            if (scale > 0) {
                const radius = pointerHitRadius(event, 5) / scale;
                const headDistance = Math.hypot(vX - this.trackX, vY - this.trackY);
                let nearest = Math.min(radius, headDistance);
                let keyframe = null;
                if (!this.editHeadOnly) {
                    for (const frame of this.manualKeyframes) {
                        const pos = this.trackedPositions.get(frame);
                        if (!pos) continue;
                        const distance = Math.hypot(vX - pos.x, vY - pos.y);
                        if (distance <= nearest) {
                            nearest = distance;
                            keyframe = frame;
                        }
                    }
                }
                if (keyframe !== null || headDistance <= Math.max(radius, this.trackRadius)) {
                    return {keyframe, vX, vY};
                }
                return null;
            }
        }
        const keyframe = this.editHeadOnly ? null : this.findClickedKeyframe(vX, vY);
        if (keyframe !== null) return {keyframe, vX, vY};
        if (this.isWithinTrackPoint(vX, vY)) return {keyframe: null, vX, vY};
        return null;
    }

    findClickedKeyframe(vX, vY) {
        // 5 screen pixels converted to *original-video* coords (the space
        // tracker positions live in). sWidth is the displayed video width;
        // scale through originalVideoWidth so it matches stored positions.
        const view = this.videoView;
        view.getSourceAndDestCoords();
        const origW = view.originalVideoWidth || view.videoWidth || view.sWidth || 1;
        const clickRadius = 5 * origW / view.dWidth;
        for (const frame of this.manualKeyframes) {
            const pos = this.trackedPositions.get(frame);
            if (pos) {
                const dx = vX - pos.x;
                const dy = vY - pos.y;
                if (dx * dx + dy * dy <= clickRadius * clickRadius) {
                    return frame;
                }
            }
        }
        return null;
    }

    // Resolve once per search pass. The mask lives in original video pixels,
    // even when the search runs on a reduced-resolution decode.
    pointMaskFor(image) {
        const mask = this.useMask ? NodeMan.get("videoMask", false) : null;
        const canvas = mask?.maskImageData && mask.maskCanvas;
        if (!canvas) return null;
        const sx = canvas.width / (image.width || image.videoWidth);
        const sy = canvas.height / (image.height || image.videoHeight);
        return (x, y) => mask.isPointMasked(x * sx, y * sy);
    }

    // Weighted centroid of the connected object under the seed, within the
    // track circle. Disconnected matching objects must not pull its centre.
    // Returns {x, y} in image coordinates or null if no pixel contributed.
    // weightFn must return 0 for "ignore", positive for "include with weight".
    // Used by all three centroid methods (bright, dark, color) so the ROI
    // extraction, circular gate, and centroid math live in one place.
    calculateWeightedCentroid(image, centerX, centerY, radius, weightFn) {
        const imgWidth = image.width || image.videoWidth;
        const imgHeight = image.height || image.videoHeight;

        // Define ROI bounds (rectangle that contains the circle)
        const minX = Math.max(0, Math.floor(centerX - radius));
        const maxX = Math.min(imgWidth - 1, Math.ceil(centerX + radius));
        const minY = Math.max(0, Math.floor(centerY - radius));
        const maxY = Math.min(imgHeight - 1, Math.ceil(centerY + radius));

        const roiWidth = maxX - minX + 1;
        const roiHeight = maxY - minY + 1;
        if (roiWidth < 1 || roiHeight < 1) return null;

        const data = this.readROI(image, minX, minY, roiWidth, roiHeight);
        const weights = new Float32Array(roiWidth * roiHeight);

        let totalWeight = 0;
        let weightedX = 0;
        let weightedY = 0;
        let pixelCount = 0;

        const radiusSquared = radius * radius;

        const isMasked = this.pointMaskFor(image);

        let seed = -1, seedDistance = Infinity;
        for (let roiY = 0; roiY < roiHeight; roiY++) {
            for (let roiX = 0; roiX < roiWidth; roiX++) {
                const imgX = minX + roiX;
                const imgY = minY + roiY;

                // Circular gate (the ROI rectangle is larger than the disk)
                const dx = imgX - centerX;
                const dy = imgY - centerY;
                if (dx * dx + dy * dy > radiusSquared) continue;

                if (isMasked && isMasked(imgX, imgY)) continue;

                const index = (roiY * roiWidth + roiX) * 4;
                const w = weightFn(data[index], data[index + 1], data[index + 2]);
                if (w > 0) {
                    weights[roiY * roiWidth + roiX] = w;
                    const distance = dx * dx + dy * dy;
                    if (distance < seedDistance) {
                        seed = roiY * roiWidth + roiX;
                        seedDistance = distance;
                    }
                }
            }
        }

        if (seed < 0) return null;
        // Eight-connected pixels retain diagonal/irregular objects, while
        // a background gap separates neighbouring lights. Clear on enqueue
        // so each pixel is visited once, including at the image boundary.
        const queue = new Int32Array(weights.length);
        let head = 0, tail = 0;
        const enqueue = i => {
            const w = weights[i];
            if (!(w > 0)) return;
            weights[i] = 0;
            queue[tail++] = i;
            totalWeight += w;
            weightedX += (minX + i % roiWidth) * w;
            weightedY += (minY + Math.floor(i / roiWidth)) * w;
            pixelCount++;
        };
        enqueue(seed);
        while (head < tail) {
            const i = queue[head++], x = i % roiWidth, y = Math.floor(i / roiWidth);
            for (let yy = Math.max(0, y - 1); yy <= Math.min(roiHeight - 1, y + 1); yy++) {
                for (let xx = Math.max(0, x - 1); xx <= Math.min(roiWidth - 1, x + 1); xx++) {
                    enqueue(yy * roiWidth + xx);
                }
            }
        }

        if (totalWeight > 0 && pixelCount > 0) {
            return {
                x: weightedX / totalWeight,
                y: weightedY / totalWeight,
            };
        }
        return null;
    }

    // Centroid weight rules — each one returns 0 for "skip" or a positive
    // weight that biases the centroid toward the most-matching pixels.
    _brightWeight(r, g, b) {
        const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
        return brightness > this.brightnessThreshold ? brightness - this.brightnessThreshold : 0;
    }

    _darkWeight(r, g, b) {
        const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
        return brightness < this.brightnessThreshold ? this.brightnessThreshold - brightness : 0;
    }

    _colorWeight(r, g, b) {
        const tr = this.trackingColor.r * 255;
        const tg = this.trackingColor.g * 255;
        const tb = this.trackingColor.b * 255;
        const dr = r - tr, dg = g - tg, db = b - tb;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        return dist < this.colorDistance ? this.colorDistance - dist : 0;
    }

    trackFrame(frame, force = false) {
        if (!this.tracking || !this.enabled) return;

        frame = Math.floor(frame);

        // User points outrank every algorithm, including forced re-tracking and
        // held frames. Handle them before the already-tracked fast path so they
        // actually reset the motion prediction in a normal Start Tracking run.
        const given = this.isUserPoint(frame) && this.trackedPositions.get(frame);
        if (given) {
            this.trackX = given.x;
            this.trackY = given.y;
            this.autoPoint?.reset();
            this.anchorMotionPoint(frame, given);
            // A user point is what the object looks like NOW: take the next template from it.
            this.resetTemplates();
            return;
        }

        // Skip already-tracked frames in the full-speed loop. The ' hold-loop
        // passes force=true so the user can deliberately re-run tracking over
        // a stale section (e.g. a stuck auto-track that wrote the same dud
        // position across many frames).
        if (!force && this.trackedPositions.has(frame)) {
            const pos = this.trackedPositions.get(frame);
            this.trackX = pos.x;
            this.trackY = pos.y;
            // Stored auto points have no saved measurement confidence. Start a
            // new prediction at the end of this section instead of retaining a
            // velocity from before the skipped frames.
            // A repeated request for the frame just measured must retain its
            // anchors for the next tracking step.
            if (this.trackingMethod === 'motion' && this.motionLastFrame !== frame) this.motionLastFrame = null;
            return;
        }

        if (!force && this.trackingMethod === 'motion' && this.motionLastFrame === frame) return;

        // Seed selection:
        //   force=true (' hold-loop): use current cursor position so a freshly-
        //     placed manual keyframe drives the algorithm, not stale stored data.
        //   peak/centroid methods: use motion-extrapolated prediction from recent
        //     tracked frames so a moving feature is followed even when the
        //     stored position at frame-1 is also stale.
        //   other methods: use the interpolated position at frame-1.
        const predictsPosition = ['autoPoint', 'autoDarkPoint', 'highPeak', 'lowPeak', 'centerOnBright', 'centerOnDark', 'centerOnColor']
            .includes(this.trackingMethod);
        let prevPos;
        if (force) {
            prevPos = {x: this.trackX, y: this.trackY};
        } else if (predictsPosition) {
            prevPos = this.predictPosition(frame) ?? this.getRawInterpolatedPosition(frame - 1);
        } else {
            prevPos = this.getRawInterpolatedPosition(frame - 1);
        }
        if (!prevPos && this.trackingMethod === 'motion') prevPos = {x: this.trackX, y: this.trackY};
        // After a frame recorded as missing there is no position at frame-1 to start from.
        // Search from the last measured position instead of stopping the run.
        if (!prevPos) prevPos = this.predictPosition(frame);
        if (!prevPos) return;

        const videoData = this.videoView?.videoData;
        if (!videoData) return;

        if (videoData.isFrameLoaded && !videoData.isFrameLoaded(frame)) return;
        const currImage = videoData.getImage(frame);

        if (!currImage || !currImage.width) return;

        // Algorithms operate in actual decoded image coords (pixel-level ops).
        // Tracker positions live in original-video coords. Scale at the
        // boundary: the wrapper converts prevPos and trackRadius/searchRadius
        // into image coords for the algorithm, then converts the algorithm's
        // output back to tracker coords.
        this.runAlgorithm(frame, currImage, prevPos, (img, pp) => {
            switch (this.trackingMethod) {
                case 'autoPoint':
                case 'autoDarkPoint':
                    this.autoPoint?.measure(this, frame, img, pp);
                    break;
                case 'centerOnBright':
                    this.trackBrightCentroid(frame, img, pp);
                    break;
                case 'centerOnDark':
                    this.trackDarkCentroid(frame, img, pp);
                    break;
                case 'centerOnColor':
                    this.trackColorCentroid(frame, img, pp);
                    break;
                case 'highPeak':
                    this.trackPeak(frame, img, pp, true);
                    break;
                case 'lowPeak':
                    this.trackPeak(frame, img, pp, false);
                    break;
                case 'motion':
                    this.trackMotion(frame, img, pp, videoData);
                    break;
                case 'opticalflow':
                    this.trackOpticalFlow(frame, img, pp, videoData);
                    break;
                case 'template':
                default:
                    this.trackTemplateMatch(frame, img, pp, videoData);
                    break;
            }
        });
    }

    // Where to look for the object at `frame`, from the positions the tracker actually MEASURED.
    //
    // Estimated and missing frames are skipped. The previous version extrapolated from the
    // tracker's own last two outputs, so a peak found at the front of the search window raised
    // the velocity every frame, and once the prediction left the image it was stored as the
    // position and drifted on forever — measured at over 250,000 px on three test clips.
    //
    // A short gap keeps the last velocity; a long one searches where the object was last seen,
    // because the velocity before a loss says little about where the object is now.
    predictPosition(frame, maxLook = 60, maxCoast = 10) {

        // Velocity over about five frames, not one: a single wrong measurement next to the
        // latest one must not set the direction of the whole search. The look-back stops at
        // a hidden section: a point from before a camera change says nothing about after it.
        let recent = null, older = null;
        for (let f = frame - 1; f >= frame - maxLook; f--) {
            if (this.isHiddenFrame(f)) break;
            const p = this.trackedPositions.get(f);
            if (!p || p.estimated) continue;
            if (!recent) recent = {frame: f, x: p.x, y: p.y};
            else {
                older = {frame: f, x: p.x, y: p.y};
                if (recent.frame - f >= 5) break;
            }
            // A manual correction can be far from a false lock. The jump to
            // the new spot says nothing about its velocity.
            if (this.isAutoPoint && this.isUserPoint(f)) break;
        }
        if (!recent) {
            // Unseen for longer than the look-back: keep searching where it was last seen,
            // rather than stopping the search altogether.
            let lastFrame = -Infinity;
            for (const [f, p] of this.trackedPositions) if (f < frame && f > lastFrame && !p.estimated) lastFrame = f;
            if (lastFrame === -Infinity || hiddenBetween(this.hiddenSpans, lastFrame, frame)) return null;
            const p = this.trackedPositions.get(lastFrame);
            return {x: p.x, y: p.y};
        }
        const ahead = frame - recent.frame;
        if (!older || ahead > maxCoast) return {x: recent.x, y: recent.y};
        const dt = recent.frame - older.frame;
        return {
            x: recent.x + (recent.x - older.x) * ahead / dt,
            y: recent.y + (recent.y - older.y) * ahead / dt,
        };
    }

    trackPeak(frame, currImage, prevPos, isHigh) {
        const w = currImage.width || currImage.videoWidth;
        const h = currImage.height || currImage.videoHeight;
        // Search from inside the image even if the prediction is outside it.
        const cx = Math.min(w - 1, Math.max(0, prevPos.x));
        const cy = Math.min(h - 1, Math.max(0, prevPos.y));
        const peak = this.findLocalPeak(currImage, cx, cy, this.searchRadius, this.featureSize, isHigh);
        if (peak) {
            this.trackX = peak.x;
            this.trackY = peak.y;
            this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
        } else {
            // Nothing clear: record the frame as missing rather than inventing a position.
            // The cursor stays at the last position as an editing handle.
            this.trackedPositions.markUnmeasured(frame);
        }
        this.updateSliderStatus();
    }

    // Find the object's peak (max if isHigh, min if !isHigh) in a search ROI.
    // - Gaussian-blurs with sigma=featureSize to suppress noise and emphasise
    //   features of approximately that scale.
    // - Rejects line-like ridges via Hessian eigenvalue ratio (Harris-style).
    // - Relative-brightness gate: peak's *original* luminance must sit in the
    //   top 5% (high) or bottom 5% (low) of the ROI's pixels. This adapts to
    //   per-frame lighting where a fixed brightnessThreshold can't.
    // - Candidates are ranked by contrast above the ROI's median, weighted by nearness to the
    //   search centre (half weight at the edge of the search radius). Without the nearness
    //   prior the brightest blob anywhere in the window wins, and the track jumps to it.
    // - A candidate that does not clearly beat the runner-up (the same 1.6 ratio the motion
    //   method uses) is ambiguous, and null is returned rather than a guess.
    // - The winner is refined to sub-pixel precision with a parabola through the blurred
    //   values either side of it.
    // Returns {x, y} in IMAGE coords, or null if no clear peak.
    findLocalPeak(image, centerX, centerY, searchRadius, sigma, isHigh) {
        const imgW = image.width || image.videoWidth;
        const imgH = image.height || image.videoHeight;
        const minX = Math.max(0, Math.floor(centerX - searchRadius));
        const maxX = Math.min(imgW - 1, Math.ceil(centerX + searchRadius));
        const minY = Math.max(0, Math.floor(centerY - searchRadius));
        const maxY = Math.min(imgH - 1, Math.ceil(centerY + searchRadius));
        const roiW = maxX - minX + 1;
        const roiH = maxY - minY + 1;
        if (roiW < 5 || roiH < 5) return null;

        const luma = this.extractGrayROI(image, minX, minY, roiW, roiH);
        const blurred = sigma > 0.3 ? gaussianBlur1D(luma, roiW, roiH, sigma) : luma;
        const threshold = this.percentileLuma(luma, isHigh ? 0.95 : 0.05);
        const background = this.percentileLuma(luma, 0.5);
        const gate2 = Math.max(1, searchRadius * searchRadius);

        const candidates = [];
        for (let y = 1; y < roiH - 1; y++) {
            for (let x = 1; x < roiW - 1; x++) {
                const v = blurred[y * roiW + x];
                // Strict 3x3 neighborhood peak (ties broken upper-left).
                let isPeak = true;
                for (let dy = -1; dy <= 1 && isPeak; dy++) {
                    for (let dx = -1; dx <= 1 && isPeak; dx++) {
                        if (dx === 0 && dy === 0) continue;
                        const nv = blurred[(y + dy) * roiW + (x + dx)];
                        if (isHigh ? nv >= v : nv <= v) {
                            if (nv === v && (dy < 0 || (dy === 0 && dx < 0))) isPeak = false;
                            else if (nv !== v) isPeak = false;
                        }
                    }
                }
                if (!isPeak) continue;

                // Relative-brightness gate (on the *original* ROI).
                const orig = luma[y * roiW + x];
                if (isHigh ? orig < threshold : orig > threshold) continue;

                // Hessian for blob-vs-line discrimination.
                const hxx = blurred[y * roiW + (x + 1)] - 2 * v + blurred[y * roiW + (x - 1)];
                const hyy = blurred[(y + 1) * roiW + x] - 2 * v + blurred[(y - 1) * roiW + x];
                const hxy = (blurred[(y + 1) * roiW + (x + 1)]
                           - blurred[(y + 1) * roiW + (x - 1)]
                           - blurred[(y - 1) * roiW + (x + 1)]
                           + blurred[(y - 1) * roiW + (x - 1)]) / 4;
                const det = hxx * hyy - hxy * hxy;
                const trace = hxx + hyy;
                if ((isHigh ? trace >= 0 : trace <= 0)) continue;
                if (det <= 0) continue;
                if ((trace * trace) / det > 12) continue;

                const contrast = isHigh ? v - background : background - v;
                if (contrast <= 0) continue;
                const dx = x + minX - centerX, dy = y + minY - centerY;
                candidates.push({x, y, rank: contrast / (1 + (dx * dx + dy * dy) / gate2)});
            }
        }
        if (!candidates.length) return null;
        candidates.sort((a, b) => b.rank - a.rank);
        const best = candidates[0];
        // The runner-up must lie outside the winner's own blob.
        const keepOut = Math.max(3, 3 * sigma);
        const second = candidates.find(c => Math.hypot(c.x - best.x, c.y - best.y) > keepOut);
        if (second && best.rank < 1.6 * second.rank) return null;

        // Sub-pixel refinement: vertex of the parabola through three samples on each axis.
        const at = (x, y) => blurred[y * roiW + x];
        const vertex = (a, b, c) => {
            const d = a - 2 * b + c;
            return d !== 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * d))) : 0;
        };
        const ox = vertex(at(best.x - 1, best.y), at(best.x, best.y), at(best.x + 1, best.y));
        const oy = vertex(at(best.x, best.y - 1), at(best.x, best.y), at(best.x, best.y + 1));
        return {x: best.x + minX + ox, y: best.y + minY + oy};
    }

    // Stride-sampled percentile of a Float32Array, avoids sorting the full
    // luma plane on every frame. Stride scaled to give ~1024 samples max.
    percentileLuma(luma, p) {
        const stride = Math.max(1, Math.floor(luma.length / 1024));
        const sample = [];
        for (let i = 0; i < luma.length; i += stride) sample.push(luma[i]);
        sample.sort((a, b) => a - b);
        const idx = Math.max(0, Math.min(sample.length - 1, Math.floor(sample.length * p)));
        return sample[idx];
    }

    extractGrayROI(image, minX, minY, roiW, roiH) {
        const data = this.readROI(image, minX, minY, roiW, roiH);
        const luma = new Float32Array(roiW * roiH);
        for (let i = 0; i < roiW * roiH; i++) {
            const k = i * 4;
            luma[i] = 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
        }
        return luma;
    }

    // RGBA pixels of one rectangle of the frame. Draws only that rectangle, into one canvas
    // kept for the tracker's lifetime: the methods used to copy the WHOLE frame into a new
    // canvas on every call, which at 1080p cost far more than the tracking itself.
    readROI(image, minX, minY, roiW, roiH) {
        if (!this._roiCanvas) {
            this._roiCanvas = document.createElement('canvas');
            this._roiCtx = this._roiCanvas.getContext('2d', {willReadFrequently: true});
        }
        const canvas = this._roiCanvas;
        if (canvas.width < roiW || canvas.height < roiH) {
            canvas.width = Math.max(canvas.width, roiW);
            canvas.height = Math.max(canvas.height, roiH);
        }
        this._roiCtx.clearRect(0, 0, roiW, roiH);
        this._roiCtx.drawImage(image, minX, minY, roiW, roiH, 0, 0, roiW, roiH);
        return this._roiCtx.getImageData(0, 0, roiW, roiH).data;
    }

    runAlgorithm(frame, currImage, prevPos, fn) {
        const vd = this.videoView?.videoData;
        const origW = vd?.originalVideoWidth, origH = vd?.originalVideoHeight;
        if (!origW || !origH) {
            // No reference resolution available — algorithm coords match
            // tracker coords. Pass through.
            fn(currImage, prevPos);
            return;
        }
        const w = currImage.width || currImage.videoWidth;
        const h = currImage.height || currImage.videoHeight;
        if (!w || !h) { fn(currImage, prevPos); return; }
        const sx = w / origW, sy = h / origH;

        // Scale prevPos and radii into image coords
        const ip = {x: prevPos.x * sx, y: prevPos.y * sy};
        const trackRadiusTracker = this.trackRadius;
        const searchRadiusTracker = this.searchRadius;
        const cursor = {x: this.trackX, y: this.trackY};
        // Even a waiting/no-result branch must leave image coordinates here.
        // Otherwise the finally block scales an untouched original coordinate
        // a second time on reduced-resolution decodes.
        this.trackX *= sx;
        this.trackY *= sy;
        this.trackRadius = trackRadiusTracker * sx;
        this.searchRadius = searchRadiusTracker * sx;
        try {
            fn(currImage, ip);
        } catch (e) {
            this.trackX = cursor.x * sx;
            this.trackY = cursor.y * sy;
            throw e;
        } finally {
            this.trackRadius = trackRadiusTracker;
            this.searchRadius = searchRadiusTracker;
            // Algorithm wrote trackX/Y and trackedPositions[frame] in image
            // coords; map both back to tracker coords.
            this.trackX = this.trackX * origW / w;
            this.trackY = this.trackY * origH / h;
            const position = this.trackedPositions.get(frame);
            if (position) this.trackedPositions.set(frame, {...position, x: this.trackX, y: this.trackY});
        }
    }

    // Scan the disk of `radius` around (centerX, centerY) for the best-scoring
    // pixel under `weightFn`, weighted by distance from the prediction. A wide
    // search remains available for jumps without making every neighbour equally
    // plausible. This lets a dimming target beat a brighter-but-distant object
    // — without it a global maximum over a large window jumps to whatever blob
    // happens to be brightest anywhere in range. Returns {x, y} in image coords,
    // or null if nothing qualified.
    //
    // This is the "catch" pass for the Center-on-* methods: it is run over the
    // SEARCH radius so a feature that moved more than a Track Radius between
    // frames is still re-acquired (the old code only looked inside the Track
    // Radius, so any motion larger than that silently lost the track).
    findBestWeightedPixel(image, centerX, centerY, radius, weightFn, proximityRadius = radius) {
        const imgWidth = image.width || image.videoWidth;
        const imgHeight = image.height || image.videoHeight;

        const minX = Math.max(0, Math.floor(centerX - radius));
        const maxX = Math.min(imgWidth - 1, Math.ceil(centerX + radius));
        const minY = Math.max(0, Math.floor(centerY - radius));
        const maxY = Math.min(imgHeight - 1, Math.ceil(centerY + radius));
        const roiWidth = maxX - minX + 1;
        const roiHeight = maxY - minY + 1;
        if (roiWidth < 1 || roiHeight < 1) return null;

        const data = this.readROI(image, minX, minY, roiWidth, roiHeight);
        const isMasked = this.pointMaskFor(image);

        const radiusSquared = radius * radius;
        const proximitySquared = Math.max(1, proximityRadius * proximityRadius);
        const invRadius = radius > 0 ? 1 / radius : 0;
        let bestScore = 0, bestX = -1, bestY = -1;
        for (let roiY = 0; roiY < roiHeight; roiY++) {
            for (let roiX = 0; roiX < roiWidth; roiX++) {
                const imgX = minX + roiX;
                const imgY = minY + roiY;
                const dx = imgX - centerX;
                const dy = imgY - centerY;
                const dist2 = dx * dx + dy * dy;
                if (dist2 > radiusSquared) continue;
                if (isMasked && isMasked(imgX, imgY)) continue;
                const index = (roiY * roiWidth + roiX) * 4;
                const w = weightFn(data[index], data[index + 1], data[index + 2]);
                if (w <= 0) continue;
                const falloff = 1 - Math.sqrt(dist2) * invRadius;  // 1 at centre → 0 at rim
                const score = w * falloff / (1 + dist2 / proximitySquared);
                if (score > bestScore) {
                    bestScore = score;
                    bestX = imgX;
                    bestY = imgY;
                }
            }
        }
        if (bestX < 0) return null;
        return {x: bestX, y: bestY};
    }

    // Shared two-stage tracker for all three centroid-based methods:
    //   1. SEARCH RADIUS pass — find the strongest matching pixel anywhere
    //      within searchRadius of the previous position (re-acquisition).
    //   2. TRACK RADIUS pass — refine the connected object containing that
    //      seed, excluding separate matching objects even inside Track Radius.
    // No matching pixels means no measurement, rather than a held auto point.
    _trackCentroid(frame, currImage, prevPos, weightFn) {
        const seed = this.findBestWeightedPixel(
            currImage, prevPos.x, prevPos.y, this.searchRadius, weightFn,
            Math.min(this.searchRadius, Math.max(6, 3 * this.featureSize)));
        const centroid = seed && this.calculateWeightedCentroid(
            currImage, seed.x, seed.y, this.trackRadius, weightFn);
        if (centroid) {
            this.trackX = centroid.x;
            this.trackY = centroid.y;
            this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
        } else this.trackedPositions.markUnmeasured(frame);
        this.updateSliderStatus();
    }

    trackBrightCentroid(frame, currImage, prevPos) {
        this._trackCentroid(frame, currImage, prevPos, (r, g, b) => this._brightWeight(r, g, b));
    }

    trackDarkCentroid(frame, currImage, prevPos) {
        this._trackCentroid(frame, currImage, prevPos, (r, g, b) => this._darkWeight(r, g, b));
    }

    trackColorCentroid(frame, currImage, prevPos) {
        this._trackCentroid(frame, currImage, prevPos, (r, g, b) => this._colorWeight(r, g, b));
    }

    // Background-motion tracking. Unlike every other method here, this one does
    // not ask what the target looks like — it asks which pixels disagree with
    // the motion of the background around them. That is what lets it follow a
    // target across clutter it is indistinguishable from.
    //
    // The heavy lifting is in MotionBackgroundTracker; this wrapper supplies the
    // prediction, decides whether a detection is trustworthy, and coasts on the
    // last known velocity when it is not.
    // Median of recent accepted detection scores — what a good detection looks
    // like in THIS clip. Zero until enough have been seen to be meaningful.
    motionTypicalScore() {
        if (this.motionScores.length < 5) return 0;
        const sorted = [...this.motionScores].sort((a, b) => a - b);
        return sorted[sorted.length >> 1];
    }

    anchorMotionPoint(frame, point) {
        if (this.trackingMethod !== 'motion') return;
        const videoData = this.videoView?.videoData;
        const sx = (videoData?.videoWidth || 1) / (videoData?.originalVideoWidth || videoData?.videoWidth || 1);
        const sy = (videoData?.videoHeight || 1) / (videoData?.originalVideoHeight || videoData?.videoHeight || 1);
        if (this.motionOffscreen && this.motionTracker && this.motionAnchors.length) {
            this.motionTracker.recordCameraMotion(videoData, frame,
                {gap: this.motionGap, samples: this.motionSamples, mask: this.getMotionMask()});
            const previous = this.motionAnchors[this.motionAnchors.length - 1];
            const gap = this.motionTracker.cameraPath.reconstruct(previous, {frame, x: point.x * sx, y: point.y * sy});
            if (gap) for (const [f, p] of gap) {
                if (!this.isUserPoint(f)) this.trackedPositions.set(f,
                    {x: p.x / sx, y: p.y / sy, estimated: 'background'});
            }
        }
        anchorsFromUserPoint(this, frame, point.x * sx, point.y * sy);
    }

    getMotionMask() {
        const mask = this.useMask ? NodeMan.get('videoMask', false) : null;
        return mask?.maskImageData ? {imageData: mask.maskImageData, revision: mask.maskRevision} : null;
    }

    trackMotion(frame, currImage, prevPos, videoData) {
        if (!cv) return;
        if (!this.motionTracker) this.motionTracker = new MotionBackgroundTracker(cv);

        // A jump backwards, or a gap, means the caller is no longer walking
        // forward through the clip, so the cached homography chain no longer
        // describes the frames being asked about.
        if (this.motionLastFrame === null || frame <= this.motionLastFrame ||
            frame - this.motionLastFrame > 4 * this.motionGap) {
            this.motionTracker.reset();
            this.motionMisses = 0;
            this.motionOffscreen = false;
            this.motionReacquisition.reset();
            this.motionRegime.reset();
            this.motionAnchors = [];
            this.motionCandidate = null;
            this.motionScores = [];
            this.motionTrail = [];
        }
        this.motionLastFrame = frame;

        const width = currImage.width || currImage.videoWidth;
        const height = currImage.height || currImage.videoHeight;
        // Keep numeric camera transforms even on frames where a wide search is
        // skipped. The decoded images and OpenCV matrices remain bounded.
        this.motionTracker.recordCameraMotion(videoData, frame, {
            gap: this.motionGap, samples: this.motionSamples, mask: this.getMotionMask(),
        });
        const cameraPath = this.motionTracker.cameraPath;
        this.motionRegime.updateCamera(cameraPath, frame, width, height);

        // The gate is aimed from ANCHORS — frames where the object was actually
        // measured — never from positions this method wrote itself. That
        // distinction is the whole stability story: a prediction derived from
        // its own previous output feeds back on itself, so one bad frame shifts
        // the gate, which makes the next frame worse, and the track walks off the
        // screen. Anchored, a run of misses cannot compound, because the anchor
        // it is measured from does not move.
        const anchors = this.motionAnchors;
        const last = anchors.length ? anchors[anchors.length - 1] : null;
        let speed = 0;
        if (anchors.length >= 2) {
            const before = anchors[anchors.length - 2];
            const span = last.frame - before.frame;
            if (span > 0) speed = Math.hypot(last.x - before.x, last.y - before.y) / span;
        }
        let searching = this.motionMisses > this.motionMaxCoast || this.motionOffscreen;
        const cameraTransition = frame <= this.motionRegime.transitionUntil;
        // A ground lock removes camera motion, not the object's own motion.
        // Its former small screen speed must not cap the next search when the
        // target now crosses a stationary image at its relative-ground speed.
        if (searching || cameraTransition) speed = Math.max(speed, this.motionRegime.relativeSpeed);

        // An unconfirmed candidate still steers the search, even though it is not
        // yet trusted enough to anchor. Without this the gate stays behind at the
        // old anchor, the object leaves it, and the corroborating sighting can
        // never arrive — the check meant to protect the track would be what
        // destroys it.
        // Only a SURPRISING candidate steers the search — one found while the
        // tracker still basically knew where the object was, which jumped
        // further than expected. Following that for a frame is how a real jolt
        // gets confirmed instead of lost.
        //
        // A candidate from the wide re-acquisition search must not steer. Doing
        // so both narrows the gate and stops the periodic wide sweep, so one
        // marginal peak parks the search on empty ground for ten frames at a
        // time; measured on the turbine clip that alone took a healthy 92% track
        // down to 51% and shredded it into fragments.
        //
        // It must also be about as convincing as what this clip has actually
        // been yielding, judged against a running median rather than a fixed
        // number, because what counts as a strong detection differs per clip.
        const typical = this.motionTypicalScore();
        const cand = this.motionCandidate;
        const pending = cand && !cand.fromSearch &&
            (frame - cand.frame) <= 2 * this.motionReacquireEvery &&
            cand.score >= 0.8 * typical ? cand : null;

        let predicted = prevPos;
        if (pending) {
            predicted = {x: pending.x, y: pending.y};
        } else if (last && !searching) {
            // A brief dropout: the object is very likely still going the way it
            // was, so follow it.
            let vx = 0, vy = 0;
            if (anchors.length >= 2) {
                const before = anchors[anchors.length - 2];
                const span = last.frame - before.frame;
                if (span > 0) {
                    vx = (last.x - before.x) / span;
                    vy = (last.y - before.y) / span;
                }
            }
            const ahead = frame - last.frame;
            predicted = {x: last.x + vx * ahead, y: last.y + vy * ahead};
        } else if (last) {
            // Genuinely lost. Do NOT keep extrapolating: the velocity measured
            // just before a loss says nothing about where the object is now, and
            // it routinely points the search the wrong way — measured on this
            // clip, the object was last seen moving left, immediately went right,
            // and the extrapolated gate chased it into empty desert for 185
            // frames while the object sat at 14 sigma just outside the search.
            // Search around where it was last SEEN instead.
            predicted = {x: last.x, y: last.y};
        }
        const imagePrediction = predicted;
        const cameraPrediction = last ? cameraPath.predict(anchors, frame) ||
            this.motionRegime.stationaryPrediction(last, frame) : null;
        // Camera slews affect an on-screen target too. A screen-velocity-only
        // predictor lags a reversal and can abandon a clearly visible object.
        if (!pending && !searching && cameraPrediction) predicted = cameraPrediction;
        const edge = Math.max(10, 3 * this.featureSize);
        const outside = p => p && (p.x < edge || p.x >= width - edge || p.y < edge || p.y >= height - edge);
        // A target crossing the image edge cannot turn into a nearby OSD mark.
        // Keep its camera-compensated prediction private until a return is seen.
        const nearEdge = last && (last.x < edge + this.searchRadius || last.x > width - edge - this.searchRadius ||
            last.y < edge + this.searchRadius || last.y > height - edge - this.searchRadius);
        if (nearEdge && outside(predicted)) this.motionOffscreen = true;
        if (this.motionOffscreen) {
            searching = true;
            predicted = cameraPrediction || predicted;
        }
        // An off-screen prediction is a search hint, not proof of absence.
        // Periodically inspect the whole image even if that prediction has
        // drifted away. Use independent multi-frame confirmation for this sweep.
        const elapsed = last ? frame - last.frame : 0;
        const broadReturn = this.motionOffscreen && elapsed > this.motionMaxCoast &&
            elapsed % (3 * this.motionReacquireEvery) === 0;
        const temporalSearch = searching && (!this.motionOffscreen || broadReturn);
        const seedX = broadReturn ? width / 2 : Math.min(width - edge, Math.max(edge, predicted.x));
        const seedY = broadReturn ? height / 2 : Math.min(height - edge, Math.max(edge, predicted.y));

        // While the object is lost the search has to cover everywhere it could
        // have got to, which is (time since it was last seen) x (how fast it was
        // going) — not some fixed multiple of the frame-to-frame gate. Sizing it
        // by uncertainty rather than by a constant is the difference between
        // re-acquiring and never seeing it again.
        const maxGate = searching && !this.motionOffscreen
            ? Math.hypot(width, height) : Math.min(width, height) / 5;
        // Even when merely following, the gate has to allow for the object's own
        // speed. Search Radius says how far beyond the PREDICTED position to
        // look, but the prediction is only as good as the velocity estimate, and
        // a manoeuvring object's velocity is uncertain by roughly its own speed.
        // Measured on a hand-slewed clip: the object accelerated to 20 px/frame
        // while the gate was 20 px, so it sat exactly on the boundary and fell
        // out — detection was 11-28 sigma at every one of those frames, with the
        // runner-up under 4, so nothing was ambiguous. The track was lost purely
        // by looking in a place a fraction too small.
        // One rule for how far to look, growing with how long it has been since
        // the object was actually seen: Search Radius, plus the distance it
        // could have travelled in that time at its own speed. A constant gate
        // during a dropout is why an intermittently-visible object gets lost —
        // measured on one clip, detections of 7-10 sigma were sitting there
        // unfound at frames 143 to 167 simply because the gate was still centred
        // where the object had been ten frames earlier.
        const gate = broadReturn ? Math.hypot(width, height) : pending
            ? this.searchRadius + speed
            : Math.min(maxGate, this.searchRadius + Math.max(2, speed) * Math.max(1, elapsed));
        // A wider search gives noise more chances to clear the threshold, so
        // what comes back has to be convincing rather than merely present.
        const bar = searching ? this.motionThreshold * 1.5 : this.motionThreshold;

        // Re-acquiring over a wide area costs far more than a normal step, so do
        // it periodically rather than every frame — a couple of times a second is
        // ample for an object that has already been missing for a while, and the
        // frames in between get filled in by interpolation once it is found.
        if (searching && !pending && !cameraTransition && (elapsed % this.motionReacquireEvery) !== 0) {
            this.motionMisses++;
            this.trackedPositions.markUnmeasured(frame);
            return;
        }

        const measureOptions = {
            gap: this.motionGap,
            samples: this.motionSamples,
            gate,
            targetRadius: this.trackRadius,
            // Feature Size is the scale of the thing being detected; Track Radius
            // is how big the object is. For a small point target they are very
            // different numbers, and using the latter for both loses the target.
            featureScale: this.featureSize,
            slack: this.motionSlack,
            polarity: this.motionPolarity,
            preferNear: true,
            // Search Radius bounds reacquisition; it is not the uncertainty
            // of a continuing track. A broad gate must not make neighbouring
            // objects equally plausible on the very first step.
            proximityRadius: searching ? gate : Math.min(gate, Math.max(
                this.motionMinJump, 3 * this.featureSize,
                speed * Math.max(1, elapsed) + this.motionMinJump)),
            requireAppearance: temporalSearch,
            maxCandidates: temporalSearch ? 12 : 1,
            mask: this.getMotionMask(),
            firstFrame: Sit.aFrame ?? 0,
            lastFrame: Sit.bFrame ?? (Sit.frames - 1),
        };
        let hit = this.motionOffscreen && !broadReturn && cameraPrediction &&
            (predicted.x < -gate || predicted.x > width + gate || predicted.y < -gate || predicted.y > height + gate)
            ? null : this.motionTracker.measure(videoData, frame, seedX, seedY, measureOptions);
        const clearHit = h => h && !h.waiting && h.score >= bar && h.score >= 1.6 * Math.max(h.second, 1e-6);
        // Both motion models can explain a valid observation, so both must get
        // a chance to find it. A bad background fit can move its gate away from
        // a smoothly continuing target well before the camera-state detector
        // can confirm a transition. Try the observed image trajectory when the
        // camera-centered search is ambiguous; require the same clear peak.
        if (!searching && !pending && cameraPrediction && !clearHit(hit) &&
            Math.hypot(imagePrediction.x - predicted.x, imagePrediction.y - predicted.y) > this.motionMinJump) {
            const alternative = this.motionTracker.measure(videoData, frame,
                imagePrediction.x, imagePrediction.y, measureOptions);
            if (clearHit(alternative)) hit = alternative;
        }

        if (hit && hit.waiting) {
            // The background window has not been decoded yet — tracking starts at
            // the seed frame, so there is no history behind it. Hold exactly
            // still: coasting here would walk the gate away from a target that
            // has not actually been looked for.
            this.trackedPositions.markUnmeasured(frame);
            return;
        }

        // Accept only a detection that is strong in absolute terms AND clearly
        // stronger than the next peak in the gate. An ambiguous gate is how a
        // tracker silently steps onto clutter and never comes back.
        let temporalReturn = false;
        if (temporalSearch) {
            const before = anchors[Math.max(0, anchors.length - 6)];
            const old = before && cameraPath.transport(before, before.frame, last.frame);
            const relativeSpeed = old && last.frame > before.frame
                ? Math.hypot(last.x - old.x, last.y - old.y) / (last.frame - before.frame) : speed;
            const confirmed = this.motionReacquisition.update(frame, hit?.candidates || [], cameraPath, {
                threshold: bar, scale: this.featureSize, speed: Math.max(relativeSpeed, this.motionRegime.relativeSpeed),
                interval: this.motionReacquireEvery * (broadReturn ? 3 : 1), coherence: this.motionCoherence,
            });
            if (confirmed) { hit = confirmed; temporalReturn = true; }
        }
        let trusted = temporalReturn || ((!searching || (this.motionOffscreen && !broadReturn)) && hit && hit.score >= bar &&
            hit.score >= 1.6 * Math.max(hit.second, 1e-6));

        // A strong peak is not enough: it also has to be somewhere the object
        // could actually have got to. Without this, the first false peak after a
        // brief dropout becomes the new anchor and the track walks away from a
        // target it had been holding perfectly — measured on a clip whose object
        // drifts at under 1 px/frame, a peak 130 px away was accepted four frames
        // after the object dimmed behind a dark turbine.
        //
        // Only while merely coasting, though. Re-acquisition after a real loss is
        // exactly the case where the object legitimately turns up somewhere else,
        // and there the widened search and raised bar do the filtering instead.
        // How far the object could plausibly be from where it was last seen: as
        // far as its own speed carries it, plus a fixed tolerance and a small
        // allowance for manoeuvre. Note this is a DISTANCE, not a per-frame rate
        // multiplied by the gap — an object does not speed up merely because we
        // stopped seeing it, and treating the allowance as per-frame lets a
        // five-frame dropout admit a 50 px jump.
        const reach = (step) => speed * step + this.motionMinJump + 0.5 * step;
        let surprising = false;
        if (trusted && last && !searching) {
            const step = Math.max(1, frame - last.frame);
            // Registration can briefly follow a different depth plane. A point
            // continuing its observed screen motion is still plausible even
            // when that camera prediction disagrees; either model can explain
            // the step, but a jump unexplained by both needs corroboration.
            surprising = Math.hypot(hit.x - last.x, hit.y - last.y) > reach(step) &&
                (!cameraPrediction || Math.hypot(hit.x - cameraPrediction.x, hit.y - cameraPrediction.y) > reach(step));
        }

        // Two kinds of detection are not believed on their own: one found by the
        // wide re-acquisition search, and one that implies a jump the object
        // should not have been able to make. Both are held as a candidate and
        // only become the new anchor once a second sighting turns up somewhere
        // the object could have moved to since. Noise does not repeat in the same
        // place; an object does.
        //
        // Corroboration rather than rejection, because a threshold cannot tell
        // these apart: measured across the two test clips, a spurious jump was
        // 5.2x the object's own speed and a perfectly good one — a hand-slewed
        // camera jolting 22 px in a single frame — was 4.2x. Rejecting the first
        // by threshold necessarily rejects the second, and losing one true
        // detection is enough to unravel everything after it.
        if (trusted && !temporalReturn && (searching || surprising)) {
            const seen = this.motionCandidate;
            const gap2 = seen ? frame - seen.frame : 0;
            // Two different questions, because the two cases fail differently.
            //
            // From the WIDE search, the gate spans a fifth of the frame, so the
            // risk is two unrelated noise peaks vouching for each other:
            // consistency has to be tight, measured against how far the object
            // could actually have travelled.
            //
            // From a SURPRISING detection the risk is the opposite — the bound
            // must not be the object's OLD speed, because the reason it looked
            // surprising is that it stopped moving at that speed. So instead of
            // asking "is it close?", ask "are these sightings COHERENT?" — three
            // in a row on a near-constant velocity. Measured on a hand-slewed
            // clip the object accelerated to 21 px/frame with a second
            // difference of 0.5 px/frame^2, unmistakably a moving object, while
            // post-loss noise on the turbine clip is strong but never coherent.
            // This asks nothing about the previous speed, so real acceleration
            // is accepted and noise is not.
            let confirms;
            if (seen && seen.fromSearch) {
                const expected = this.motionOffscreen
                    ? cameraPath.predict([last, seen], frame) || seen : seen;
                confirms = gap2 > 0 && gap2 <= 3 * this.motionReacquireEvery &&
                    Math.hypot(hit.x - expected.x, hit.y - expected.y) <=
                        (this.motionOffscreen ? this.motionMinJump + 0.5 * gap2 : reach(gap2));
            } else {
                const trail = this.motionTrail;
                if (trail.length && frame - trail[trail.length - 1].frame > 3) trail.length = 0;
                trail.push({frame, x: hit.x, y: hit.y});
                if (trail.length > 3) trail.shift();
                confirms = false;
                if (trail.length === 3) {
                    const [a, b, c] = trail;
                    const dt1 = b.frame - a.frame, dt2 = c.frame - b.frame;
                    if (dt1 > 0 && dt2 > 0) {
                        const change = Math.hypot(
                            (c.x - b.x) / dt2 - (b.x - a.x) / dt1,
                            (c.y - b.y) / dt2 - (b.y - a.y) / dt1);
                        confirms = change <= this.motionCoherence;
                    }
                }
                if (confirms) this.motionTrail = [];
            }
            if (confirms) {
                this.motionCandidate = null;
            } else {
                this.motionCandidate = {frame, x: hit.x, y: hit.y, score: hit.score,
                    fromSearch: searching};
                trusted = false;
            }
        }
        if (trusted) this.motionCandidate = null;

        if (trusted) {
            this.motionScores.push(hit.score);
            if (this.motionScores.length > 20) this.motionScores.shift();
            const previous = anchors.length ? anchors[anchors.length - 1] : null;
            // Only confirmed endpoints authorize an estimated gap. Use the
            // measured camera path for an off-screen interval; a straight image
            // line would ignore the slew that made the target disappear.
            if (previous && frame - previous.frame > 1) {
                const toTracker = (videoData?.originalVideoWidth || width) / width;
                const toTrackerY = (videoData?.originalVideoHeight || height) / height;
                // Background fits can switch depth planes at a tower crossing.
                // Importing those per-frame shifts into an ordinary short gap
                // invents spikes even when its endpoints follow a smooth track.
                // Reserve camera reconstruction for an actual edge excursion;
                // in-frame losses reconnect the confirmed image observations.
                const reconstructed = this.motionOffscreen
                    ? cameraPath.reconstruct(previous, {frame, x: hit.x, y: hit.y}) : null;
                const span = frame - previous.frame;
                for (let f = previous.frame + 1; f < frame; f++) {
                    if (this.isUserPoint(f)) continue;
                    const t = (f - previous.frame) / span;
                    const p = reconstructed?.get(f) || (!this.motionOffscreen ? {
                        x: previous.x + (hit.x - previous.x) * t,
                        y: previous.y + (hit.y - previous.y) * t,
                    } : null);
                    // Missing/failed registration leaves a visible gap, not an
                    // invented claim that the camera stood still.
                    if (p) this.trackedPositions.set(f, {
                        x: p.x * toTracker, y: p.y * toTrackerY,
                        estimated: reconstructed ? 'background' : 'linear',
                    });
                }
            }
            anchors.push({frame, x: hit.x, y: hit.y});
            this.motionRegime.observeTarget({frame, x: hit.x, y: hit.y}, cameraPath);
            if (anchors.length > 8) anchors.shift();
            this.trackX = hit.x;
            this.trackY = hit.y;
            this.motionMisses = 0;
            this.motionOffscreen = false;
            this.motionReacquisition.reset();
            this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
        } else {
            // Keep the last visible cursor for editing, but publish no guessed
            // position while searching. Reacquisition backfills confirmed gaps.
            this.motionMisses++;
            this.trackedPositions.markUnmeasured(frame);
        }
        if (this.motionDebug) {
            this.motionDebug.push({
                f: frame, ok: trusted ? 1 : 0,
                s: hit ? +hit.score.toFixed(1) : -1,
                r: hit ? +hit.second.toFixed(1) : -1,
                g: +gate.toFixed(0), b: +bar.toFixed(1),
                n: hit ? (hit.samples || 0) : 0,
                m: this.motionMisses, offscreen: this.motionOffscreen,
                background: this.motionRegime.state,
                backgroundSpeed: this.motionRegime.cameraSpeed,
                px: cameraPrediction ? +cameraPrediction.x.toFixed(1) : null,
                py: cameraPrediction ? +cameraPrediction.y.toFixed(1) : null,
                x: +this.trackX.toFixed(1), y: +this.trackY.toFixed(1),
                hx: hit && hit.x !== undefined ? +hit.x.toFixed(1) : null,
                hy: hit && hit.y !== undefined ? +hit.y.toFixed(1) : null,
            });
            if (this.motionDebug.length > 4000) this.motionDebug.shift();
        }
        this.updateSliderStatus();
    }

    resetTemplates() {
        this.templateScores = [];
        this.initialTemplate?.delete();
        this.initialTemplate = null;
        this.initialTemplateFrame = null;
    }

    // Grey OpenCV patch of the image, clipped to the frame. The caller owns (deletes) it.
    grayPatch(image, x, y, w, h) {
        const width = image.width || image.videoWidth;
        const height = image.height || image.videoHeight;
        const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
        const x1 = Math.min(width, Math.floor(x) + w), y1 = Math.min(height, Math.floor(y) + h);
        if (x1 - x0 < 4 || y1 - y0 < 4) return null;
        const data = this.readROI(image, x0, y0, x1 - x0, y1 - y0);
        const rgba = cv.matFromImageData(new ImageData(data, x1 - x0, y1 - y0));
        const gray = new cv.Mat();
        cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
        rgba.delete();
        return {mat: gray, x: x0, y: y0};
    }

    // Template Match against the patch captured on the first tracked frame.
    //
    // The template is deliberately NOT updated as the track goes, and the search window and
    // capture are unchanged from the original method. Refreshing the template, a wider search
    // and a nearness preference were all measured on the truck and ISS test clips, and each one
    // made the track worse: a refreshed patch takes in background and drifts, and the truck's
    // patch matches almost equally well at two places a few pixels apart, so any change to the
    // search tips it between them. When the object's appearance changes too much — the truck
    // turning on screen as the aircraft circles — place a user point: the template restarts
    // from what the object looks like there.
    //
    // What changed: a match is no longer accepted however poor. Its correlation is judged
    // against the clip's own recent matches, because the values mean different things on
    // different clips (a correct match on the truck clip scores about 0.45). A collapse to under
    // half of that — a lost track — is recorded as missing instead of walking onto the road and
    // the overlay text. And only the needed rectangles of the frame are read, not the whole frame.
    trackTemplateMatch(frame, currImage, prevPos, videoData) {
        if (!cv) return;
        const width = currImage.width || currImage.videoWidth;
        const height = currImage.height || currImage.videoHeight;

        // Capture the template, centred on the start position. At the start of a run this is
        // the first tracked frame, as it always was. After a user point (which resets the
        // template), take it from the user point's own frame when that is still decoded:
        // capturing it one frame later, at the user point's coordinates, would include
        // background whenever the object moved more than Track Radius in that frame.
        if (!this.initialTemplate) {
            const userFrame = this.isUserPoint(frame - 1) && videoData?.isFrameLoaded?.(frame - 1)
                ? videoData.getImage(frame - 1) : null;
            const source = userFrame?.width ? userFrame : currImage;
            const r = this.trackRadius;
            const templateX = Math.max(0, Math.floor(prevPos.x - r));
            const templateY = Math.max(0, Math.floor(prevPos.y - r));
            const templateW = Math.min(r * 2, width - templateX);
            const templateH = Math.min(r * 2, height - templateY);
            const patch = this.grayPatch(source, templateX, templateY, templateW, templateH);
            if (!patch) return;
            this.initialTemplate = patch.mat;
            this.initialTemplateFrame = frame;
            this.templateScores = [];
            if (source === currImage) {
                this.trackX = prevPos.x;
                this.trackY = prevPos.y;
                this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
                this.updateSliderStatus();
                return;
            }
        }

        const templateW = this.initialTemplate.cols;
        const templateH = this.initialTemplate.rows;
        const searchX = Math.max(0, Math.floor(prevPos.x - this.searchRadius));
        const searchY = Math.max(0, Math.floor(prevPos.y - this.searchRadius));
        const searchW = Math.min(this.searchRadius * 2, width - searchX);
        const searchH = Math.min(this.searchRadius * 2, height - searchY);
        if (searchW <= templateW || searchH <= templateH) {
            this.trackedPositions.markUnmeasured(frame);
            this.updateSliderStatus();
            return;
        }
        const area = this.grayPatch(currImage, searchX, searchY, searchW, searchH);
        if (!area) return;
        const result = new cv.Mat();
        cv.matchTemplate(area.mat, this.initialTemplate, result, cv.TM_CCOEFF_NORMED);
        const mm = cv.minMaxLoc(result);
        result.delete();
        area.mat.delete();
        const x = area.x + mm.maxLoc.x + templateW / 2;
        const y = area.y + mm.maxLoc.y + templateH / 2;

        const recent = this.templateScores ?? (this.templateScores = []);
        const typical = recent.length >= 5 ? [...recent].sort((a, b) => a - b)[recent.length >> 1] : null;
        const accepted = mm.maxVal > 0 && (typical === null || mm.maxVal >= 0.5 * typical);
        if (this.motionDebug) {
            this.motionDebug.push({f: frame, method: 'template', score: +mm.maxVal.toFixed(3),
                typical: typical && +typical.toFixed(3), x: +x.toFixed(1), y: +y.toFixed(1), ok: accepted ? 1 : 0});
            if (this.motionDebug.length > 4000) this.motionDebug.shift();
        }
        if (!accepted) {
            this.trackedPositions.markUnmeasured(frame);
            this.updateSliderStatus();
            return;
        }
        recent.push(mm.maxVal);
        if (recent.length > 30) recent.shift();
        this.trackX = x;
        this.trackY = y;
        this.trackedPositions.set(frame, {x, y});
        this.updateSliderStatus();
    }

    trackOpticalFlow(frame, currImage, prevPos, videoData) {
        const jsfeat = getJsfeat();
        if (!jsfeat) {
            console.warn("Optical flow: jsfeat not loaded");
            return;
        }

        const width = currImage.width || currImage.videoWidth;
        const height = currImage.height || currImage.videoHeight;

        const currCanvas = document.createElement('canvas');
        currCanvas.width = width;
        currCanvas.height = height;
        const currCtx = currCanvas.getContext('2d');
        currCtx.drawImage(currImage, 0, 0, width, height);
        const currImageData = currCtx.getImageData(0, 0, width, height);

        const currGray = new jsfeat.matrix_t(width, height, jsfeat.U8_t | jsfeat.C1_t);
        jsfeat.imgproc.grayscale(currImageData.data, width, height, currGray);

        if (!this.initialPyramid || !this.initialKeypoints) {
            const roiX = Math.max(0, Math.floor(prevPos.x - this.trackRadius));
            const roiY = Math.max(0, Math.floor(prevPos.y - this.trackRadius));
            const roiW = Math.min(this.trackRadius * 2, width - roiX);
            const roiH = Math.min(this.trackRadius * 2, height - roiY);

            // Too small for corner detection (Track Radius 5 or less, or the
            // image edge). Recording prevPos here would look like a successful,
            // stationary track; record the frame as missing instead.
            if (roiW < 11 || roiH < 7) {
                this.trackedPositions.markUnmeasured(frame);
                this.updateSliderStatus();
                return;
            }

            this.initialGrayImage = currGray;
            const pyrLevels = 3;
            this.initialPyramid = new jsfeat.pyramid_t(pyrLevels);
            this.initialPyramid.allocate(width, height, jsfeat.U8_t | jsfeat.C1_t);
            this.initialPyramid.build(currGray, false);

            const cornerMat = new jsfeat.matrix_t(roiW, roiH, jsfeat.U8_t | jsfeat.C1_t);
            for (let y = 0; y < roiH; y++) {
                for (let x = 0; x < roiW; x++) {
                    cornerMat.data[y * roiW + x] = currGray.data[(roiY + y) * width + (roiX + x)];
                }
            }

            const maxCorners = Math.ceil((roiW * roiH) / 4);
            const cornersArray = [];
            for (let i = 0; i < maxCorners; i++) {
                cornersArray.push(new jsfeat.keypoint_t(0, 0, 0, 0));
            }

            jsfeat.yape06.laplacian_threshold = 30;
            jsfeat.yape06.min_eigen_value_threshold = 25;
            const detectedCount = jsfeat.yape06.detect(cornerMat, cornersArray, 5);
            const count = Math.min(detectedCount, 100);

            // No corners to follow. As above, prevPos is not a measurement:
            // record the frame as missing. The cursor stays at prevPos, and the
            // next frame initialises again.
            if (count === 0) {
                this.trackX = prevPos.x;
                this.trackY = prevPos.y;
                this.trackedPositions.markUnmeasured(frame);
                this.updateSliderStatus();
                this.initialPyramid = null;
                return;
            }

            this.initialKeypoints = new Float32Array(count * 2);
            for (let i = 0; i < count; i++) {
                this.initialKeypoints[i * 2] = roiX + cornersArray[i].x;
                this.initialKeypoints[i * 2 + 1] = roiY + cornersArray[i].y;
            }
            this.initialCenter = {x: prevPos.x, y: prevPos.y};

            this.trackX = prevPos.x;
            this.trackY = prevPos.y;
            this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
            this.updateSliderStatus();
            return;
        }

        const pyrLevels = 3;
        const currPyr = new jsfeat.pyramid_t(pyrLevels);
        currPyr.allocate(width, height, jsfeat.U8_t | jsfeat.C1_t);
        currPyr.build(currGray, false);

        const count = this.initialKeypoints.length / 2;
        const currXY = new Float32Array(count * 2);
        const status = new Uint8Array(count);

        const winSize = 21;
        const maxIterations = 30;
        const epsilon = 0.01;
        const minEigen = 0.0001;

        jsfeat.optical_flow_lk.track(
            this.initialPyramid, currPyr,
            this.initialKeypoints, currXY,
            count,
            winSize, maxIterations, status, epsilon, minEigen
        );

        let sumX = 0, sumY = 0, validCount = 0;
        for (let i = 0; i < count; i++) {
            if (status[i] === 1) {
                const initialX = this.initialKeypoints[i * 2];
                const initialY = this.initialKeypoints[i * 2 + 1];
                const currX = currXY[i * 2];
                const currY = currXY[i * 2 + 1];
                const dx = currX - initialX;
                const dy = currY - initialY;
                if (Math.abs(dx) < this.searchRadius && Math.abs(dy) < this.searchRadius) {
                    sumX += currX;
                    sumY += currY;
                    validCount++;
                }
            }
        }

        // No keypoint was followed: record the frame as missing rather than
        // holding prevPos as if it were measured. The cursor stays at prevPos,
        // and the keypoints are kept for the next frame.
        if (validCount === 0) {
            this.trackX = prevPos.x;
            this.trackY = prevPos.y;
            this.trackedPositions.markUnmeasured(frame);
            this.updateSliderStatus();
            return;
        }

        const avgX = sumX / validCount;
        const avgY = sumY / validCount;
        const initialAvgX = this.initialKeypoints.reduce((sum, v, i) => i % 2 === 0 ? sum + v : sum, 0) / count;
        const initialAvgY = this.initialKeypoints.reduce((sum, v, i) => i % 2 === 1 ? sum + v : sum, 0) / count;
        this.trackX = this.initialCenter.x + (avgX - initialAvgX);
        this.trackY = this.initialCenter.y + (avgY - initialAvgY);

        this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
        this.updateSliderStatus();
    }
    
    // Returns the per-pixel weight function used by the centroid algorithm
    // for the current tracking method, or null if the method has no weight
    // rule (template/optical flow/peak/sam2 — no preview to draw).
    _currentWeightFn() {
        switch (this.trackingMethod) {
            case 'centerOnBright': return (r, g, b) => this._brightWeight(r, g, b);
            case 'centerOnDark':   return (r, g, b) => this._darkWeight(r, g, b);
            case 'centerOnColor':  return (r, g, b) => this._colorWeight(r, g, b);
            default:               return null;
        }
    }

    // A user point resets the tracker's idea of where the object is: it becomes
    // the newest anchor, any pending candidate is dropped, and the miss count
    // goes back to zero. Without that the tracker would keep aiming from a stale
    // anchor and ignore the correction it was just handed.
    // (Defined as a free function so trackMotion reads in one line.)

    // Measure the object under the cursor and set the motion settings to suit
    // it, once, instead of leaving the user to guess or the tracker to re-decide
    // every frame.
    //
    // The two clips this was built against sit at opposite ends of the range —
    // a 3 px dot on a smooth background, and an amorphous blob on heavily
    // textured terrain — and no single set of numbers serves both. But the
    // settings that DO serve each are measurable in a couple of seconds: sweep
    // detection scale, polarity and parallax slack at the seed point and keep
    // whichever combination makes the object stand out most against its own
    // surroundings. Doing it once and committing is what keeps the track stable;
    // re-deciding per frame lets a wrong choice win occasionally and fragments
    // the result.
    async analyseObject(onProgress) {
        // It reads the picture at the cursor, so it needs the original picture too.
        this.stopStabilizationForTracking();
        const session = beginVideoAnalysis(this.videoView?.videoData);
        this.analysingObject = true;
        try {
            return await this.analyseObjectAtResolution(onProgress, session);
        } finally {
            this.analysingObject = false;
            session.end();
        }
    }

    async analyseObjectAtResolution(onProgress, session) {
        const say = onProgress || (() => {});
        const videoData = this.videoView?.videoData;
        if (!videoData) return null;
        const frame = Math.floor(par.frame);
        const point = {x: this.trackX, y: this.trackY};

        // Do the waiting here rather than handing the user a button that does
        // nothing the first time and works the second.
        if (!cv) {
            cv = getCV();
            if (!cv) {
                say("loading OpenCV");
                try { await loadOpenCV(); cv = getCV(); } catch (e) {
                    console.warn("Analyse Object: OpenCV failed to load", e);
                    return {error: "OpenCV failed to load"};
                }
            }
        }
        if (!this.motionTracker) this.motionTracker = new MotionBackgroundTracker(cv);

        // The background model needs the frames either side of this one, and at
        // the start of a clip — where a user naturally begins — none of them have
        // been decoded. Ask for them and wait, instead of reporting a failure
        // that is really just "not ready yet".
        say("reading frames");
        const first = Sit.aFrame ?? 0;
        const last = Sit.bFrame ?? (Sit.frames - 1);
        const gaps = this.motionGap === 1 ? [1] : [this.motionGap, 1];
        const wanted = new Set([frame]);
        // The gap-1 fallback needs its own neighbors too. Otherwise its result
        // depends on which extra frames happen to remain in the playback cache.
        for (const gap of gaps) for (let k = 1; k <= this.motionSamples; k++) {
            for (const f of [frame - k * gap, frame + k * gap]) {
                if (f >= first && f <= last) wanted.add(f);
            }
        }
        for (const f of wanted) videoData.getImage(f);
        await Promise.all([...wanted]
            .map(f => videoData.waitForFrame(f, 4000).catch(() => false)));
        if (session.cancelled) return {error: 'resolution changed; analyse again'};

        if (videoData.isFrameLoaded && !videoData.isFrameLoaded(frame)) {
            return {error: 'selected frame has not decoded; try again'};
        }

        const image = videoData.getImage(frame);
        if (!image || !image.width) return null;
        const w = image.width || image.videoWidth;
        const origW = videoData.originalVideoWidth || w;
        const scale = w / origW;
        const cx = point.x * scale;
        const cy = point.y * (image.height || image.videoHeight) / (videoData.originalVideoHeight || image.height);

        // What the raw image shows at the seed, for recommending a method (PointTrackRecommend.js).
        // Advice only: if the pixels cannot be read, make no recommendation rather than fail.
        let appearance = null;
        try { appearance = this.appearanceAtSeed(image, cx, cy, scale); } catch (e) { appearance = null; }
        const recommend = (motionFound, motionPolarity) => appearance ? {
            ...recommendMethod({...appearance, motionFound, motionPolarity}), appearance,
        } : undefined;

        let best = null;
        const tried = [];
        // A fast pan can move the selected region outside every older sample.
        // Retry with closer samples only if the requested spacing cannot
        // measure the seed; retain the user's spacing when it works.
        for (const gap of gaps) {
            for (const polarity of ['bright', 'dark']) {
                for (const slack of [0, 2]) {
                    for (const featureScale of [1, 2, 4, 8]) {
                        say(`testing ${polarity} scale ${featureScale}`);
                        const options = {
                            gap,
                            samples: this.motionSamples,
                            // A tight gate: we are asking "how well does the object
                            // right here show up", not "find me something".
                            // Track Radius can include a nearby reticle or another
                            // object. Calibration must stay at the selected point.
                            gate: Math.min(8, Math.max(4, this.trackRadius * scale)),
                            targetRadius: this.trackRadius * scale,
                            featureScale,
                            slack,
                            polarity,
                            mask: this.getMotionMask(),
                            firstFrame: Sit.aFrame ?? 0,
                            lastFrame: Sit.bFrame ?? (Sit.frames - 1),
                        };
                        const hit = this.motionTracker.measure(videoData, frame, cx, cy, options);
                        if (!hit || hit.waiting) continue;
                        // Separately, what the tracker itself will face: the object
                        // against the strongest competitor in its own search gate.
                        // The tight gate above cannot contain a competitor at all.
                        const wide = this.motionTracker.measure(videoData, frame, cx, cy,
                            {...options, gate: this.searchRadius * scale, preferNear: true});
                        const ratio = wide && !wide.waiting
                            ? wide.score / Math.max(wide.second, 1e-6) : undefined;
                        tried.push({score: hit.score, ratio, polarity, slack, featureScale, gap});
                    }
                }
            }
            best = chooseMotionCalibration(tried, this.motionThreshold);
            if (best?.score >= this.motionThreshold) break;
        }
        if (!best) return {error: "nothing measurable here", recommendation: recommend(false)};
        // A weak best is not a measurement of the object, it is a measurement of
        // noise — and committing settings derived from it is worse than doing
        // nothing, because they look deliberate. Say so and change nothing.
        if (best.score < this.motionThreshold) {
            return {error: `object not clear here (best ${best.score.toFixed(1)} sigma)`,
                recommendation: recommend(false)};
        }

        this.motionPolarity = best.polarity;
        this.motionSlack = best.slack;
        this.featureSize = best.featureScale;
        this.motionGap = best.gap;
        this.motionFieldCache = null;

        // Report the close runners-up too. This measures ONE frame, and a
        // target's apparent size changes over a long clip. Showing the
        // alternatives lets the user try another one instead of trusting a
        // single number. (Where the strongest setting leaves clutter almost as
        // strong as the object, chooseMotionCalibration already prefers a
        // comparably strong setting that separates it; see MotionCalibration.js.)
        const alternatives = tried
            .filter(t => t.polarity === best.polarity && t.featureScale !== best.featureScale
                && t.score > best.score * 0.6)
            .sort((a, b) => b.score - a.score)
            .filter((t, i, all) => all.findIndex(v => v.featureScale === t.featureScale) === i)
            .slice(0, 2)
            .map(t => `size ${t.featureScale} at ${t.score.toFixed(0)}`);
        return {score: best.score, polarity: best.polarity, slack: best.slack,
            featureScale: best.featureScale, gap: best.gap, alternatives,
            recommendation: recommend(true, best.polarity),
            ...(best.clearer ? {clearer: true} : {})};
    }

    // Raw appearance at the seed (image coordinates): polarity, isolation from the background,
    // and whether the peak detector finds a clear peak right there. See PointTrackRecommend.js.
    appearanceAtSeed(image, cx, cy, scale) {
        const w = image.width || image.videoWidth, h = image.height || image.videoHeight;
        let r = Math.max(8, Math.round(this.searchRadius * scale));
        r = Math.min(r, Math.floor(cx), Math.floor(cy), Math.floor(w - 1 - cx), Math.floor(h - 1 - cy));
        if (r < 4) return {rawPolarity: 'bright', contrast: 0, spread: 1, isolation: 0, peakAtSeed: false};
        const size = 2 * r + 1;
        const luma = this.extractGrayROI(image, Math.round(cx) - r, Math.round(cy) - r, size, size);
        const measured = measureAppearance(luma, size, Math.min(r, 4));
        const sigma = 1.5;
        const peak = this.findLocalPeak(image, cx, cy, r, sigma, measured.rawPolarity === 'bright');
        const peakAtSeed = !!peak && Math.hypot(peak.x - cx, peak.y - cy) <= 4;
        return {...measured, peakAtSeed};
    }

    // Draw the motion field — the current frame with the background's own
    // motion subtracted away. Mid-grey is "explained by the background", bright
    // is "brighter than the background predicts", black is masked out. This is
    // the picture that says whether a target is there to be found at all, which
    // the resulting track never can.
    renderMotionField(ctx) {
        const videoData = this.videoView?.videoData;
        if (!videoData) return;
        if (!this.motionFieldResolutionSession) {
            this.motionFieldResolutionSession = beginVideoAnalysis(videoData, () => {
                this.motionFieldCache = null;
                this.motionTracker?.reset();
            });
        }
        // The field can be switched on before tracking has ever run, which is
        // exactly when it is most useful — so fetch or start the OpenCV load
        // here rather than relying on the tracking path having done it.
        if (!cv) {
            cv = getCV();
            if (!cv) {
                if (!this.motionFieldLoading) {
                    this.motionFieldLoading = true;
                    loadOpenCV().then(() => { cv = getCV(); setRenderOne(true); })
                        .catch(e => console.warn("Motion Field: OpenCV load failed", e));
                }
                return;
            }
        }
        if (!this.motionTracker) this.motionTracker = new MotionBackgroundTracker(cv);

        const frame = Math.floor(par.frame);
        const mask = this.getMotionMask();
        const settingsKey = [videoData.frameCacheGeneration, this.motionGap, this.motionSamples,
            this.motionSlack, this.motionPolarity, Sit.aFrame, Sit.bFrame, mask?.revision].join(':');
        let cached = this.motionFieldCache;
        if (!cached || cached.frame !== frame || cached.settingsKey !== settingsKey) {
            const f = this.motionTracker.field(videoData, frame, {
                gap: this.motionGap,
                samples: this.motionSamples,
                slack: this.motionSlack,
                polarity: this.motionPolarity,
                mask,
                firstFrame: Sit.aFrame ?? 0,
                lastFrame: Sit.bFrame ?? (Sit.frames - 1),
            });
            if (!f) return;
            const canvas = document.createElement('canvas');
            canvas.width = f.width;
            canvas.height = f.height;
            canvas.getContext('2d').putImageData(
                new ImageData(f.data, f.width, f.height), 0, 0);
            cached = this.motionFieldCache = {frame, settingsKey, canvas, f};
        }

        // Blit through the same zoom/pan transform the rest of the overlay uses,
        // so the field stays registered with the video underneath. The field
        // covers the image inset by its border, in decoded-image pixels, so map
        // that rectangle into original-video coords first.
        const img = videoData.getImage(frame);
        const imgW = img?.width || img?.videoWidth || 1;
        const imgH = img?.height || img?.videoHeight || 1;
        const toOrigX = (videoData.originalVideoWidth || imgW) / imgW;
        const toOrigY = (videoData.originalVideoHeight || imgH) / imgH;
        const {f} = cached;
        const [ax, ay] = this.videoView.videoToCanvasCoordsOriginal(
            f.x0 * toOrigX, f.y0 * toOrigY);
        const [bx, by] = this.videoView.videoToCanvasCoordsOriginal(
            (f.x0 + f.width) * toOrigX, (f.y0 + f.height) * toOrigY);
        ctx.drawImage(cached.canvas, ax, ay, bx - ax, by - ay);
    }

    renderThresholdPreview(ctx, width, height) {
        const videoData = this.videoView?.videoData;
        if (!videoData) return;

        const frame = Math.floor(par.frame);
        const image = videoData.getImage(frame);
        if (!image || !image.width) return;

        // Pick the weight rule for whichever centroid method is active.
        // Pixels with weight > 0 light up white (i.e. they'd contribute to the
        // centroid), everything else goes black — so the preview shows exactly
        // the pixel set the algorithm would consider.
        const weightFn = this._currentWeightFn();
        if (!weightFn) return;

        const imgWidth = image.width || image.videoWidth;
        const imgHeight = image.height || image.videoHeight;

        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = imgWidth;
        tempCanvas.height = imgHeight;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.drawImage(image, 0, 0, imgWidth, imgHeight);

        const imageData = tempCtx.getImageData(0, 0, imgWidth, imgHeight);
        const data = imageData.data;

        for (let i = 0; i < data.length; i += 4) {
            const on = weightFn(data[i], data[i + 1], data[i + 2]) > 0 ? 255 : 0;
            data[i]     = on;
            data[i + 1] = on;
            data[i + 2] = on;
        }

        tempCtx.putImageData(imageData, 0, 0);

        // Draw the binary mask through the SAME zoom/pan transform the rest of
        // the overlay uses, instead of stretching it across the whole canvas.
        // The mask spans original-video coords 0..origW / 0..origH, so map those
        // corners to canvas space and blit into that rectangle — now it stays
        // registered with the video underneath when the view is zoomed/panned.
        const origW = videoData.originalVideoWidth || imgWidth;
        const origH = videoData.originalVideoHeight || imgHeight;
        const [x0, y0] = this.videoView.videoToCanvasCoordsOriginal(0, 0);
        const [x1, y1] = this.videoView.videoToCanvasCoordsOriginal(origW, origH);
        ctx.drawImage(tempCanvas, x0, y0, x1 - x0, y1 - y0);

        // Overlay the Search/Track radii at the current cursor so the user can
        // see which white (above-threshold) blobs actually fall in range.
        const [cx, cy] = this.videoView.videoToCanvasCoordsOriginal(this.trackX, this.trackY);
        this.drawTrackingCircles(ctx, cx, cy);
    }

    // Live preview of the High/Low Peak detector while the Feature Size slider
    // is being dragged. Scans a window around the current cursor for both
    // local maxima and local minima at the chosen sigma; high peaks render
    // green, low peaks render red. Lets the user pick a sigma where the
    // intended feature shows up cleanly without flooding the frame with noise.
    renderFeatureSizePreview(ctx, width, height) {
        const videoData = this.videoView?.videoData;
        if (!videoData) return;
        const frame = Math.floor(par.frame);
        const image = videoData.getImage(frame);
        if (!image || !image.width) return;

        const imgW = image.width || image.videoWidth;
        const imgH = image.height || image.videoHeight;
        const origW = videoData.originalVideoWidth || imgW;
        const origH = videoData.originalVideoHeight || imgH;

        // Center the preview window on the cursor (in image coords).
        const sx = imgW / origW, sy = imgH / origH;
        const cx = this.trackX * sx;
        const cy = this.trackY * sy;
        // 3× searchRadius window — enough to see candidate features without
        // running peak detection over the whole frame each slider tick.
        const r = (this.searchRadius * sx) * 3;
        const minX = Math.max(0, Math.floor(cx - r));
        const maxX = Math.min(imgW - 1, Math.ceil(cx + r));
        const minY = Math.max(0, Math.floor(cy - r));
        const maxY = Math.min(imgH - 1, Math.ceil(cy + r));
        const roiW = maxX - minX + 1;
        const roiH = maxY - minY + 1;
        if (roiW < 5 || roiH < 5) return;

        const luma = this.extractGrayROI(image, minX, minY, roiW, roiH);
        const sigma = Math.max(0.3, this.featureSize);
        const blurred = sigma > 0.3 ? gaussianBlur1D(luma, roiW, roiH, sigma) : luma;
        const highThresh = this.percentileLuma(luma, 0.95);
        const lowThresh = this.percentileLuma(luma, 0.05);

        // Collect both polarities so the user sees high (green) and low (red)
        // candidates simultaneously while sliding. Each polarity is gated by
        // the same relative-brightness percentile the picker uses, so what
        // you see is what'd actually be selected.
        const draw = (isHigh, color) => {
            const thresh = isHigh ? highThresh : lowThresh;
            ctx.fillStyle = color;
            for (let y = 1; y < roiH - 1; y++) {
                for (let x = 1; x < roiW - 1; x++) {
                    const v = blurred[y * roiW + x];
                    let isPeak = true;
                    for (let dy = -1; dy <= 1 && isPeak; dy++) {
                        for (let dx = -1; dx <= 1 && isPeak; dx++) {
                            if (dx === 0 && dy === 0) continue;
                            const nv = blurred[(y + dy) * roiW + (x + dx)];
                            if (isHigh ? nv >= v : nv <= v) {
                                if (nv === v && (dy < 0 || (dy === 0 && dx < 0))) isPeak = false;
                                else if (nv !== v) isPeak = false;
                            }
                        }
                    }
                    if (!isPeak) continue;

                    // Same relative-brightness gate the picker uses.
                    const orig = luma[y * roiW + x];
                    if (isHigh ? orig < thresh : orig > thresh) continue;

                    const hxx = blurred[y * roiW + (x + 1)] - 2 * v + blurred[y * roiW + (x - 1)];
                    const hyy = blurred[(y + 1) * roiW + x] - 2 * v + blurred[(y - 1) * roiW + x];
                    const hxy = (blurred[(y + 1) * roiW + (x + 1)]
                               - blurred[(y + 1) * roiW + (x - 1)]
                               - blurred[(y - 1) * roiW + (x + 1)]
                               + blurred[(y - 1) * roiW + (x - 1)]) / 4;
                    const det = hxx * hyy - hxy * hxy;
                    const trace = hxx + hyy;
                    if ((isHigh ? trace >= 0 : trace <= 0)) continue;
                    if (det <= 0) continue;
                    if ((trace * trace) / det > 12) continue;

                    // Convert image coords back to original-video coords, then
                    // to canvas. Reusing the existing video→canvas helper keeps
                    // the marker aligned with the actual on-screen feature.
                    const ox = (x + minX) * origW / imgW;
                    const oy = (y + minY) * origH / imgH;
                    const [px, py] = this.videoView.videoToCanvasCoordsOriginal(ox, oy);
                    ctx.beginPath();
                    ctx.arc(px, py, 3, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        };
        draw(true, 'rgba(0, 255, 0, 0.85)');
        draw(false, 'rgba(255, 0, 0, 0.85)');
    }

    // True for every method that actually consults searchRadius, so the GUI /
    // overlay only advertises the Search Radius when it has an effect. (SAM2
    // segments the whole frame and ignores both radii.)
    methodUsesSearchRadius() {
        switch (this.trackingMethod) {
            case 'motion':
            case 'centerOnBright':
            case 'centerOnDark':
            case 'centerOnColor':
            case 'highPeak':
            case 'lowPeak':
            case 'template':
            case 'opticalflow':
                return true;
            default:
                return false;
        }
    }

    // Draw the Search Radius (dashed, outer "catch" range) and Track Radius
    // (solid, inner feature/centroid disk) plus crosshair at a canvas point.
    // Shared by the live overlay and the threshold preview so both radii are
    // always visible and the user can see how a bright blob relates to each.
    // Returns the canvas-space Track Radius (callers reuse it for labels etc.).
    drawTrackingCircles(ctx, cx, cy) {
        // Use the same source-pixel transform as the cursor. dWidth/refW
        // ignores the zoomed crop and understates the actual search area.
        const [x0, y0] = this.videoView.videoToCanvasCoordsOriginal(0, 0);
        const [x1, y1] = this.videoView.videoToCanvasCoordsOriginal(1, 0);
        const scale = Math.hypot(x1 - x0, y1 - y0);
        const missing = this.isHiddenFrame(par.frame);
        // Red where the cursor is on the line between two points, not on a point.
        const interpolated = !this.tracking && this.frameStatus(par.frame) === TRACK_FRAME.interpolated;
        const trackColor = missing ? '#aaaaaa' : interpolated ? INTERPOLATED_COLOR : this.tracking ? '#00ff00' : '#ffff00';
        const dimColor = missing ? 'rgba(170, 170, 170, 0.5)' : interpolated ? 'rgba(255, 64, 64, 0.5)' :
            this.tracking ? 'rgba(0, 255, 0, 0.5)' : 'rgba(255, 255, 0, 0.5)';

        // Search Radius — only drawn for methods that use it.
        if (this.methodUsesSearchRadius()) {
            ctx.strokeStyle = dimColor;
            ctx.lineWidth = 1;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.arc(cx, cy, this.searchRadius * scale, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // Track Radius — solid circle + crosshair.
        const canvasRadius = this.trackRadius * scale;
        ctx.strokeStyle = trackColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, canvasRadius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = dimColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - canvasRadius - 5, cy);
        ctx.lineTo(cx + canvasRadius + 5, cy);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, cy - canvasRadius - 5);
        ctx.lineTo(cx, cy + canvasRadius + 5);
        ctx.stroke();

        return canvasRadius;
    }

    // Where a point on the picture of a frame, in original video pixels, is
    // drawn once stabilization has moved (and perhaps rotated) that picture.
    stabilizedPoint(frame, point) {
        const video = this.videoView.videoData;
        const width = video?.originalVideoWidth || video?.videoWidth;
        const height = video?.originalVideoHeight || video?.videoHeight;
        const m = viewStabilizationMatrix(this.videoView, frame, width, height);
        if (!m) return point;
        const [x, y] = applyAffine(m, point.x, point.y);
        return {x, y};
    }

    // The reverse: the point on the frame's own picture that stabilization
    // draws at `point`.
    unstabilizedPoint(frame, point) {
        const video = this.videoView.videoData;
        const width = video?.originalVideoWidth || video?.videoWidth;
        const height = video?.originalVideoHeight || video?.videoHeight;
        const m = viewStabilizationMatrix(this.videoView, frame, width, height);
        const inverse = m && invertAffine(m);
        if (!inverse) return point;
        const [x, y] = applyAffine(inverse, point.x, point.y);
        return {x, y};
    }

    drawFrequencyAperture(ctx, frame) {
        const aperture = getPointTrackFrequencyAperture(this.trackId);
        if (!aperture) return;
        const f = Math.floor(frame);
        // Where Frequency Analysis measures this frame. On a frame with no
        // measured point that is the estimated point or the track line, and
        // the circle is dashed: the position is a guess.
        const point = this.trackedPositions.get(f);
        const guessed = point ? !!point.estimated : this.frameStatus(f) === TRACK_FRAME.interpolated;
        if (!point && !guessed) return;
        const position = this.getInterpolatedPosition(f);
        if (!position) return;

        const {x, y} = this.stabilizedPoint(f, position);
        const [cx, cy] = this.videoView.videoToCanvasCoordsOriginal(x, y);
        const [edgeX, edgeY] = this.videoView.videoToCanvasCoordsOriginal(x + aperture.radius, y);
        ctx.save();
        ctx.strokeStyle = aperture.color;
        ctx.lineWidth = 2;
        ctx.setLineDash(guessed ? [4, 4] : []);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.hypot(edgeX - cx, edgeY - cy), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    // Stroke the track through `vertices` ([{frame, x, y, estimated,
    // interpolated}], canvas coordinates, in frame order). A segment between two
    // measured points on successive frames has the given color and width. A
    // segment across frames that have no point is red and wider: the track is
    // interpolated there. A segment to or from a point that the tracker
    // estimated is amber. Across a hidden section there is no line. `alpha`
    // is for the red and the amber.
    strokeTrackLine(ctx, vertices, positions, {color, width, alpha = 1}) {
        const kinds = vertices.map((to, i) => {
            if (!i) return null;
            const from = vertices[i - 1];
            if (to.frame > from.frame + 1) return lostBetween(positions, from.frame, to.frame) ? null : 'interpolated';
            return from.interpolated || to.interpolated ? 'interpolated' : from.estimated || to.estimated ? 'estimated' : 'tracked';
        });
        const styles = {
            tracked: {color, width, alpha: 1},
            estimated: {color: ESTIMATED_COLOR, width: width + 1, alpha},
            interpolated: {color: INTERPOLATED_COLOR, width: width + 1, alpha},
        };
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        // Red last, so that a short gap is not hidden under its neighbors.
        for (const [kind, style] of Object.entries(styles)) {
            ctx.strokeStyle = style.color;
            ctx.lineWidth = style.width;
            ctx.globalAlpha = style.alpha;
            ctx.beginPath();
            let joined = false;
            for (let i = 1; i < vertices.length; i++) {
                if (kinds[i] !== kind) { joined = false; continue; }
                if (!joined) ctx.moveTo(vertices[i - 1].x, vertices[i - 1].y);
                ctx.lineTo(vertices[i].x, vertices[i].y);
                joined = true;
            }
            ctx.stroke();
        }
        ctx.restore();
    }

    // The track from trackSpan.frame0 to trackSpan.frame1 on the picture of
    // `frame`, with the frame number at each end, in the font and the two
    // colors that trackSpan gives. An end outside the tracked frames gets no
    // number.
    drawTrackSpan(ctx, frame) {
        const {frame0, frame1, font, inColor, outColor} = this.trackSpan;
        const positions = this.getOutputPositions();
        const tracked = Array.from(positions.keys()).filter(f => f >= frame0 && f <= frame1).sort((a, b) => a - b);
        if (!tracked.length) return;
        const toCanvas = point => {
            const p = this.stabilizedPoint(frame, point);
            return this.videoView.videoToCanvasCoordsOriginal(p.x, p.y);
        };
        // A sparse track has no point exactly at In or Out, so those two come from
        // interpolation. Past the ends of the track that would be an extrapolation.
        const firstTracked = minOf(positions.keys()), lastTracked = maxOf(positions.keys());
        const endPoint = f => {
            const point = f >= firstTracked && f <= lastTracked ? this.getInterpolatedPosition(f) : null;
            return point ? toCanvas(point) : null;
        };
        const start = endPoint(frame0), end = endPoint(frame1);

        ctx.save();
        // The same colors and breaks as the whole trail. An end that is not on
        // a point is on the line between two points, so it is interpolated.
        const vertices = [];
        if (start && tracked[0] !== frame0) vertices.push({frame: frame0, x: start[0], y: start[1], interpolated: true});
        for (const f of tracked) {
            const point = positions.get(f), [px, py] = toCanvas(point);
            vertices.push({frame: f, x: px, y: py, estimated: point.estimated});
        }
        if (end && tracked.at(-1) !== frame1) vertices.push({frame: frame1, x: end[0], y: end[1], interpolated: true});
        this.strokeTrackLine(ctx, vertices, positions, {color: '#00ffff', width: 2});

        // Each number goes on the side away from the other end, clear of the line.
        let dx = start && end ? start[0] - end[0] : -1, dy = start && end ? start[1] - end[1] : 0;
        const length = Math.hypot(dx, dy);
        if (length < 1) { dx = -1; dy = 0; } else { dx /= length; dy /= length; }
        ctx.font = font;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
        for (const [point, f, color, sign] of [[start, frame0, inColor, 1], [end, frame1, outColor, -1]]) {
            if (!point) continue;
            const ux = dx * sign, uy = dy * sign;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(point[0], point[1], 3.5, 0, Math.PI * 2);
            ctx.fill();
            const horizontal = Math.abs(ux) >= Math.abs(uy);
            ctx.textAlign = horizontal ? (ux < 0 ? 'right' : 'left') : 'center';
            ctx.textBaseline = horizontal ? 'middle' : (uy < 0 ? 'bottom' : 'top');
            ctx.strokeText(String(f), point[0] + ux * 12, point[1] + uy * 12);
            ctx.fillText(String(f), point[0] + ux * 12, point[1] + uy * 12);
        }
        ctx.restore();
    }

    renderOverlay(frame) {
        if (!this.enabled || !this.overlay) return;

        const width = this.videoView.widthPx;
        const height = this.videoView.heightPx;

        if (this.overlay.width !== width || this.overlay.height !== height) {
            this.overlay.width = width;
            this.overlay.height = height;
        }

        const ctx = this.overlayCtx;
        ctx.clearRect(0, 0, width, height);

        if (this.editable && this.thresholdPreview) {
            this.renderThresholdPreview(ctx, width, height);
            return;
        }

        if (this.editable && this.showMotionField && this.trackingMethod === 'motion') {
            this.renderMotionField(ctx);
            // fall through so the cursor still draws on top of the field
        }

        if (this.editable && this.featureSizePreview) {
            this.renderFeatureSizePreview(ctx, width, height);
            // fall through so the cursor and existing-keyframe markers still draw
        }

        // Check if video dimensions have changed (e.g., new video loaded)
        const videoDims = this.getImageDimensions();
        if (videoDims.width !== this.lastVideoWidth || videoDims.height !== this.lastVideoHeight) {
            // Video dimensions changed - recenter cursor
            if (videoDims.width > 0 && videoDims.height > 0) {
                this.trackX = videoDims.width / 2;
                this.trackY = videoDims.height / 2;
                this.lastVideoWidth = videoDims.width;
                this.lastVideoHeight = videoDims.height;
                // Clear any old tracking data since it's for a different video
                // Must clear even during active tracking — old positions are for wrong video
                if (this.tracking) {
                    this.stopTracking();
                }
                this.trackedPositions.clear();
                this.trackedPositions.set(Math.floor(par.frame), {x: this.trackX, y: this.trackY});
            }
        }

        if (!this.editable) {
            this.renderDisplayTrack(ctx, frame);
            return;
        }

        // Only the tracking loop measures frames. Rendering a frame while its
        // decode is pending must not race the loop or write an extra point.
        if (!this.tracking) {
            const f = Math.floor(frame);
            const pos = this.getInterpolatedPosition(f);
            if (pos) {
                this.trackX = pos.x;
                this.trackY = pos.y;
            }
        }

        const videoData = this.videoView?.videoData;
        const stabEnabled = this.isStabilized();

        // Intentionally hide tracking cursor after stabilization is applied,
        // since the overlay would be misaligned with the stabilized video.
        if (stabEnabled) {
            if (this.trackSpan) this.drawTrackSpan(ctx, frame);
            this.drawFrequencyAperture(ctx, frame);
            return;
        }
        
        const getStabOffset = (f) => {
            if (!stabEnabled) return {x: 0, y: 0};
            const trackPos = videoData.stabilizationData.get(Math.floor(f));
            if (!trackPos) return {x: 0, y: 0};
            if (videoData.stabilizationDirectOffset) {
                return {x: trackPos.x, y: trackPos.y};
            }
            return {
                x: videoData.stabilizationReferencePoint.x - trackPos.x,
                y: videoData.stabilizationReferencePoint.y - trackPos.y
            };
        };

        const stabOffset = getStabOffset(frame);
        const [cx, cy] = this.videoView.videoToCanvasCoordsOriginal(this.trackX + stabOffset.x, this.trackY + stabOffset.y);

        const pointFrame = Math.floor(frame);
        const hiddenRun = hiddenRunAt(this.hiddenSpans, pointFrame);
        const estimated = this.trackedPositions.get(pointFrame)?.estimated;
        // No point on this frame: the cursor is on the line between two points.
        const interpolated = !this.tracking && this.frameStatus(pointFrame) === TRACK_FRAME.interpolated;
        const canvasRadius = this.drawTrackingCircles(ctx, cx, cy);

        ctx.font = '12px monospace';
        ctx.fillStyle = hiddenRun ? HIDDEN_COLOR : estimated ? ESTIMATED_COLOR
            : interpolated ? INTERPOLATED_COLOR : this.tracking ? '#00ff00' : '#ffff00';
        // The frame number rather than a state word: which frame you are looking
        // at is what you actually need when reading a track back, and the colour
        // already says whether tracking is running.
        const label = hiddenRun ? t("tracking.hidden.cursorLabel", {frame: pointFrame, ...hiddenRun}) :
            `${this.trackName ? this.trackName + ': ' : ''}${pointFrame} (${Math.round(this.trackX)}, ${Math.round(this.trackY)})${estimated ? ' estimated' : interpolated ? ' interpolated' : ''}`;
        const labelX = hiddenRun ? 12 : cx + canvasRadius + 10;
        if (Globals.isMobile && labelX + ctx.measureText(label).width > width - 4) {
            // On a portrait split there may be no room beside the marker.
            const y = cy < height / 2 ? cy + canvasRadius + 18 : cy - canvasRadius - 8;
            ctx.fillText(label, 4, hiddenRun ? 24 : Math.max(14, Math.min(height - 5, y)), Math.max(1, width - 8));
        } else {
            ctx.fillText(label, labelX, hiddenRun ? 24 : cy);
        }
        if (this.tracking && this.trackingMethod === 'motion') {
            const background = this.motionRegime.state === 'unknown'
                ? 'registration unavailable' : this.motionRegime.state;
            ctx.fillText(`Background: ${background}`, 12, hiddenRun ? 42 : 24);
        }
        
        // Edit Head Only fades back everything a drag can no longer reach, so
        // what stays bright is exactly what is still editable.
        if (this.trackSpan) {
            this.drawTrackSpan(ctx, frame);
        } else if (this.trackedPositions.size > 1) {
            const outputPositions = this.getOutputPositions();
            const vertices = sortedTrackFrames(outputPositions).map(f => {
                const pos = outputPositions.get(f);
                const offset = getStabOffset(f);
                const [px, py] = this.videoView.videoToCanvasCoordsOriginal(pos.x + offset.x, pos.y + offset.y);
                return {frame: f, x: px, y: py, estimated: pos.estimated};
            });
            this.strokeTrackLine(ctx, vertices, outputPositions, this.editHeadOnly
                ? {color: 'rgba(0, 255, 255, 0.25)', width: 1, alpha: 0.5}
                : {color: 'rgba(0, 255, 255, 0.5)', width: 1});
        }

        const keyframeRadius = Math.min(6, canvasRadius * 0.3);
        // Show only the N keyframes nearest to the current frame
        let keyframesToDraw = Array.from(this.manualKeyframes);
        if (this.showMaxKeyframes < keyframesToDraw.length) {
            keyframesToDraw.sort((a, b) => Math.abs(a - frame) - Math.abs(b - frame));
            keyframesToDraw = keyframesToDraw.slice(0, this.showMaxKeyframes);
        }
        const headFrame = Math.floor(frame);
        for (const f of keyframesToDraw) {
            const pos = this.trackedPositions.get(f);
            if (pos) {
                const offset = getStabOffset(f);
                const [kx, ky] = this.videoView.videoToCanvasCoordsOriginal(pos.x + offset.x, pos.y + offset.y);
                // The keyframe at the current frame sits under the yellow cursor
                // and IS the head, so it keeps full opacity; the others recede.
                ctx.strokeStyle = (this.editHeadOnly && f !== headFrame)
                    ? 'rgba(255, 0, 255, 0.1)' : '#ff00ff';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(kx, ky, keyframeRadius, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(kx - keyframeRadius - 3, ky);
                ctx.lineTo(kx + keyframeRadius + 3, ky);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(kx, ky - keyframeRadius - 3);
                ctx.lineTo(kx, ky + keyframeRadius + 3);
                ctx.stroke();
            }
        }
        this.drawFrequencyAperture(ctx, frame);
    }

    renderDisplayTrack(ctx, frame) {
        const positions = this.getOutputPositions();
        // All tracks share the same video stabilization transform at this frame.
        const canvasPoint = p => {
            const s = this.stabilizedPoint(frame, p);
            return this.videoView.videoToCanvasCoordsOriginal(s.x, s.y);
        };
        const vertices = sortedTrackFrames(positions).map(f => {
            const p = positions.get(f), [x, y] = canvasPoint(p);
            return {frame: f, x, y, estimated: p.estimated};
        });
        this.strokeTrackLine(ctx, vertices, positions, {color: this.displayColor, width: 1, alpha: .6});
        const p = this.getInterpolatedPosition(Math.floor(frame));
        if (p) {
            const [x, y] = canvasPoint(p);
            ctx.strokeStyle = ctx.fillStyle = this.displayColor;
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.stroke();
            ctx.font = '12px monospace';
            ctx.fillText(this.trackName, x + 10, y - 8);
        }
        this.drawFrequencyAperture(ctx, frame);
    }
    
    // Delete every point. The hidden sections stay, unless `hidden` is true:
    // Reset All Point Track deletes them too, in the same undo step.
    clearTrack({hidden = false} = {}) {
        const edit = new PointTrackEdit(this, true);
        this.trackedPositions.clear();
        if (hidden) this.trackedPositions.setHiddenSpans([]);
        this.manualKeyframes.clear();
        this.resetMotionHistory();
        // Recenter the cursor to the middle of the (original-coords) video so
        // a freshly-cleared track has a sane seed point. The current frame
        // gets that center as its sole keyframe.
        const {width, height} = this.getImageDimensions();
        this.trackX = width / 2;
        this.trackY = height / 2;
        const frame = Math.floor(par.frame);
        this.trackedPositions.set(frame, {x: this.trackX, y: this.trackY});
        this.updateSliderStatus();
        
        const videoData = this.videoView?.videoData;
        undoManager.group(hidden ? "Reset point track" : "Clear point track", () => {
            this.finishPointEdit(edit, hidden ? "Reset point track" : "Clear tracked points");
            // Only the stabilization made from a point track (as refreshSmoothedOutput
            // tells it): Motion Analysis (direct offsets) and Star Tracker (maps) keep theirs.
            if (videoData && !videoData.stabilizationAffine && !videoData.stabilizationDirectOffset) {
                const points = videoData.stabilizationData;
                const reference = videoData.stabilizationReferencePoint;
                const direct = videoData.stabilizationDirectOffset;
                const enabled = videoData.stabilizationEnabled;
                const clear = () => {
                    videoData.setStabilizationEnabled(false);
                    videoData.stabilizationData = null;
                    videoData.stabilizationReferencePoint = null;
                    stabilizeToggleMenuItem?.name(t("tracking.stabilizeToggle.enableLabel"));
                };
                clear();
                if (points) undoManager.add({description: "Clear track stabilization",
                    undo: () => {
                        videoData.setStabilizationData(points, reference, direct);
                        videoData.setStabilizationEnabled(enabled);
                        stabilizeToggleMenuItem?.name(t(enabled ? "tracking.stabilizeToggle.disableLabel" : "tracking.stabilizeToggle.enableLabel"));
                    }, redo: clear});
            }
        });
        setRenderOne(true);
    }

    clearFromHere(currentFrame = Math.floor(par.frame), bFrame = Sit.bFrame ?? (Sit.frames - 1)) {
        const edit = new PointTrackEdit(this, true);
        for (const f of this.trackedPositions.keys()) {
            if (f >= currentFrame && f <= bFrame) {
                this.trackedPositions.delete(f);
                this.manualKeyframes.delete(f);
            }
        }
        for (const f of this.trackedPositions.unmeasuredFrames || []) {
            if (f >= currentFrame && f <= bFrame) this.trackedPositions.unmeasuredFrames.delete(f);
        }
        this.trackedPositions.forgetCovered(f => f >= currentFrame && f <= bFrame);
        this.updateSliderStatus();
        setRenderOne(true);
        if (!this.runEdit && !this.holdLoopActive) this.finishPointEdit(edit, "Clear tracked range");
    }

    get trackedPositions() { return this._trackedPositions; }
    set trackedPositions(positions) {
        this._trackedPositions = positions instanceof TrackPositionMap ? positions : new TrackPositionMap(positions);
        if (positions?.unmeasuredFrames) this._trackedPositions.unmeasuredFrames = new Set(positions.unmeasuredFrames);
        if (positions?.hiddenSpans) this._trackedPositions.setHiddenSpans(positions.hiddenSpans);
        if (positions?.coveredPoints && positions !== this._trackedPositions) {
            for (const [frame, kept] of positions.coveredPoints) this._trackedPositions.setCovered(frame, kept);
        }
        this._smoothedCache = null;
    }

    // Hidden sections (PointTrackHidden.js): where the person says the object
    // cannot be seen. They are kept with the positions, so that interpolation,
    // smoothing, stabilization and the timeline all see them.
    get hiddenSpans() { return this.trackedPositions.hiddenSpans ?? []; }

    isHiddenFrame(frame) {
        return isHiddenFrame(this.trackedPositions.hiddenSpans, frame);
    }

    // Replace the sections. The points inside them are kept aside, user points
    // too (TrackPositionMap.coveredPoints); the points of frames that are
    // shown again come back, with their user-point marks.
    setHiddenSpans(spans) {
        const back = this.trackedPositions.setHiddenSpans(spans, this.manualKeyframes);
        for (const frame of [...this.manualKeyframes]) if (this.isHiddenFrame(frame)) this.manualKeyframes.delete(frame);
        for (const frame of back) this.manualKeyframes.add(frame);
    }

    // A run (tracking or the ' key) has come to a hidden frame. When a user
    // point is on the first frame after the hidden section, the run goes on
    // from it, as if Start had been pressed there: the background samples and
    // templates from before the section do not apply after a camera change.
    // Returns that frame, or null when the run must stop. Then the playhead
    // goes to that frame, ready for the cursor, and the video says why.
    resumeAfterHidden(frame, lastFrame, setFrame) {
        const run = hiddenRunAt(this.hiddenSpans, frame);
        const next = run.end + 1;
        if (next <= lastFrame && this.isUserPoint(next)) {
            setFrame(next);
            this.initializeTracker();
            this.lastTrackedFrame = next;
            return next;
        }
        if (next <= lastFrame) this.lastTrackedFrame = next;
        showViewMessage(this.videoView, next <= lastFrame
            ? t("tracking.hidden.stopped", {...run, next})
            : t("tracking.hidden.stoppedAtEnd", run));
        return null;
    }

    // Hidden From Here: the frames from this one on are hidden, up to the next
    // hidden section or the end of the clip. Visible From Here then ends it.
    // Returns the new section, or {already} when the frame is hidden.
    hideFromHere(frame = Math.floor(par.frame)) {
        if (this.tracking || this.holdLoopActive) return null;
        const spans = hideFromFrame(this.hiddenSpans, frame, Sit.frames - 1);
        if (!spans) return {already: hiddenRunAt(this.hiddenSpans, frame)};
        const edit = new PointTrackEdit(this, true);
        this.setHiddenSpans(spans);
        this.afterHiddenChange();
        this.finishPointEdit(edit, "Hidden from here");
        return {span: spans.find(span => span.start === Math.floor(frame))};
    }

    // Visible From Here: the hidden section that holds this frame ends just
    // before it; at its first frame the section goes. Returns {span} (the
    // shortened section, or null when it went), or {notHidden: true}.
    visibleFromHere(frame = Math.floor(par.frame)) {
        if (this.tracking || this.holdLoopActive) return null;
        const f = Math.floor(frame);
        const spans = showFromFrame(this.hiddenSpans, f);
        if (!spans) return {notHidden: true};
        const edit = new PointTrackEdit(this, true);
        this.setHiddenSpans(spans);
        this.afterHiddenChange();
        this.finishPointEdit(edit, "Visible from here");
        return {span: spans.find(span => span.end === f - 1) ?? null};
    }

    // Clear Hidden/Visible: every hidden section goes, and the points that the
    // sections covered come back. The other frames that were hidden have no
    // points, so they show as untracked.
    // Returns the number of sections removed, or null during a run.
    clearHiddenSpans() {
        if (this.tracking || this.holdLoopActive) return null;
        const count = this.hiddenSpans.length;
        if (!count) return 0;
        // Bulk: the points that come back, user marks included, are part of the undo.
        const edit = new PointTrackEdit(this, true);
        this.setHiddenSpans([]);
        this.afterHiddenChange();
        this.finishPointEdit(edit, "Clear hidden sections");
        return count;
    }

    afterHiddenChange() {
        this.resetMotionHistory();
        this.refreshSmoothedOutput();
        this.updateSliderStatus();
        setRenderOne(true);
    }

    getOutputPositions() {
        const n = normalizeTrackSmoothing(this.smoothingFrames);
        if (!n) return this.trackedPositions;
        const key = `${this.trackedPositions.revision}:${n}:${Array.from(this.manualKeyframes).join(',')}`;
        if (this._smoothedCache?.key !== key) {
            this._smoothedCache = {key, positions: smoothPointTrack(this.trackedPositions, this.manualKeyframes, n)};
        }
        return this._smoothedCache.positions;
    }

    // The start of the search on the next frame of a run. It is the only
    // reader of the missed frames: from one, the search starts where the
    // object was last seen (predictPosition, or the cursor for Motion), not
    // on a line across the gap.
    getRawInterpolatedPosition(frame) {
        return interpolatePosition(this.trackedPositions, frame, this.trackedPositions.unmeasuredFrames);
    }

    getInterpolatedPosition(frame) {
        return interpolatePosition(this.getOutputPositions(), frame);
    }

    setSmoothingFrames(frames) {
        this.smoothingFrames = normalizeTrackSmoothing(frames);
        this.refreshSmoothedOutput();
    }

    refreshSmoothedOutput() {
        const vd = this.videoView?.videoData;
        if (this.editable && vd?.stabilizationEnabled && !vd.stabilizationDirectOffset && !vd.stabilizationAffine
            && this.trackedPositions.size) {
            const points = this.getOutputPositions();
            const first = minOf(points.keys());
            vd.setStabilizationData(points, points.get(first));
        }
        NodeMan.get('autoTrackLOS', false)?.recalculateCascade();
        setRenderOne(true);
    }
    
    // How each frame gets its position (TRACK_FRAME in PointTrackCoverage):
    // 1 = a point the tracker measured, 2 = a point a person placed, 3 = a
    // point the tracker estimated, 4 = no point, so the position is on the line
    // between the points on each side. The slider draws each value in its own
    // colour, so the user points a track depends on, and the frames that are
    // not measurements, are visible at a glance along the timeline.
    getCacheStatusArray() {
        return trackFrameStatus(this.trackedPositions, this.manualKeyframes, Sit.frames);
    }

    // The same status for one frame, without the cost of the whole array.
    frameStatus(frame) {
        const f = Math.floor(frame), point = this.trackedPositions.get(f);
        if (this.isHiddenFrame(f)) return TRACK_FRAME.hidden;
        if (point) {
            return this.manualKeyframes.has(f) ? TRACK_FRAME.user
                : point.estimated ? TRACK_FRAME.estimated : TRACK_FRAME.measured;
        }
        let before = -Infinity, after = Infinity;
        for (const tracked of this.trackedPositions.keys()) {
            if (tracked < f) before = Math.max(before, tracked); else after = Math.min(after, tracked);
        }
        return Number.isFinite(before) && Number.isFinite(after) && !lostBetween(this.trackedPositions, before, after)
            ? TRACK_FRAME.interpolated : TRACK_FRAME.none;
    }

    // Move the playhead to the start of the next run of frames, from In to
    // Out, that have no measured point: interpolated, estimated or with no
    // position. After the last run it goes back to the first one. Returns the
    // run as {first, last}, or null when there is no such frame or the
    // playhead cannot move.
    goToNextUntracked() {
        if (this.tracking || par.playbackLocked) return null;
        const first = Math.max(0, Sit.aFrame ?? 0), last = Math.min(Sit.frames - 1, Sit.bFrame ?? Sit.frames - 1);
        const status = this.getCacheStatusArray();
        const frame = nextUntrackedFrame(status, Math.floor(par.frame), first, last);
        if (frame === null) return null;
        let end = frame;
        while (end < last && isUntrackedStatus(status[end + 1])) end++;
        par.frame = frame;
        par.paused = true;
        setRenderOne(2);
        return {first: frame, last: end};
    }

    // Points a person placed. These are evidence, not estimates: the tracker
    // never overwrites one, and uses them to re-seed itself.
    isUserPoint(frame) {
        return this.manualKeyframes.has(Math.floor(frame));
    }

    clearUserPoints() {
        const edit = new PointTrackEdit(this, true);
        for (const f of Array.from(this.manualKeyframes)) this.trackedPositions.delete(f);
        this.manualKeyframes.clear();
        this.trackedPositions.forgetCovered((f, kept) => kept.user);
        this.updateSliderStatus();
        setRenderOne(true);
        if (!this.runEdit && !this.holdLoopActive) this.finishPointEdit(edit, "Clear manual track points");
    }

    clearAutoPoints() {
        const edit = new PointTrackEdit(this, true);
        for (const f of Array.from(this.trackedPositions.keys())) {
            if (!this.manualKeyframes.has(f)) this.trackedPositions.delete(f);
        }
        this.trackedPositions.forgetCovered((f, kept) => !kept.user);
        this.trackedPositions.unmeasuredFrames?.clear();
        if (this.motionTracker) this.motionTracker.reset();
        this.motionAnchors = [];
        this.motionCandidate = null;
        this.motionTrail = [];
        this.motionScores = [];
        this.motionMisses = 0;
        this.motionOffscreen = false;
        this.motionLastFrame = null;
        this.updateSliderStatus();
        setRenderOne(true);
        if (!this.runEdit && !this.holdLoopActive) this.finishPointEdit(edit, "Clear automatic track points");
    }
    
    updateSliderStatus() {
        if (!this.editable || !this.enabled) return;
        const slider = NodeMan.get("FrameSlider", false);
        if (slider) {
            slider.setStatusOverlay(this.getCacheStatusArray(), 2, "Point Track");
        }
    }
    
    clearSliderStatus() {
        if (!this.editable) return;
        const slider = NodeMan.get("FrameSlider", false);
        if (slider) {
            slider.clearStatusOverlay("Point Track");
        }
    }
}

let objectTracker = null;
let nextTrackId = 1;
const TRACK_COLORS = ['#54e2a8', '#71b7ff', '#ffaf70', '#df95ff', '#ff8098', '#e2db70'];
let trackingFolder = null;
let trackListFolder = null;
let editTrackMenuItem = null;
let enableMenuItem = null;
let startMenuItem = null;
let analyseMenuItem = null;
let renderHookView = null;
let trackRenderHook = null;

export function getPointTracks() { return [...pointTracks]; }

// Point Track steps with a bare ; and ' while a track is editable, so those presses are not
// accidents and get no "this key now needs Alt" hint (AltShortcuts.js).
registerBareKeyOwner(code => (code === "Semicolon" || code === "Quote")
    && pointTracks.some(track => track.enabled && track.editable));

function hookTrackRendering(videoView) {
    if (renderHookView === videoView) return;
    unhookTrackRendering();
    renderHookView = videoView;
    const hook = {original: videoView.renderCanvas, active: true};
    hook.render = function(frame) {
        hook.original.call(this, frame);
        if (hook.active) for (const tracker of pointTracks) if (tracker.enabled) tracker.renderOverlay(frame);
    };
    trackRenderHook = hook;
    videoView.renderCanvas = hook.render;
}

function unhookTrackRendering() {
    if (trackRenderHook) {
        trackRenderHook.active = false;
        // Another analysis may wrap rendering after us. Leave its wrapper intact;
        // our old hook becomes inert even if it remains inside that chain.
        if (renderHookView.renderCanvas === trackRenderHook.render) renderHookView.renderCanvas = trackRenderHook.original;
    }
    renderHookView = trackRenderHook = null;
}

function createPointTracker(videoView, data = {}) {
    const tracker = new ObjectTracker(videoView);
    applyPendingTrackingSettings(tracker);
    tracker.trackId = data.trackId || `track${nextTrackId++}`;
    tracker.trackName = data.trackName || `Track ${pointTracks.length + 1}`;
    tracker.displayColor = data.displayColor || TRACK_COLORS[pointTracks.length % TRACK_COLORS.length];
    tracker.frequencyRadius = clampFrequencyRadiusOverride(data.frequencyRadius);
    pointTracks.push(tracker);
    hookTrackRendering(videoView);
    return tracker;
}

function syncTrackControls() {
    enableMenuItem?.name(t(objectTracker?.enabled ? 'tracking.enable.disableLabel' : 'tracking.enable.label'));
    startMenuItem?.name(t(objectTracker?.tracking ? 'tracking.start.stopLabel' : 'tracking.start.label'));
    if (isLocal) {
        window._objectTracker = objectTracker;
        window._pointTracks = {list: getPointTracks, add: addPointTrack, select: selectPointTrack,
            remove: removePointTrack, serialize: serializeAutoTracking};
    }
    setRenderOne(true);
}

export function selectPointTrack(id) {
    const tracker = pointTracks.find(track => track.trackId === id);
    if (!tracker || tracker === objectTracker) return tracker ?? null;
    if (par.playbackLocked || objectTracker?.holdLoopActive || objectTracker?.analysingObject || objectTracker?.analysisResolutionSession) return null;
    objectTracker?.clearSliderStatus();
    if (objectTracker) {
        objectTracker.isDragging = false;
        objectTracker.draggingKeyframe = null;
        objectTracker.thresholdPreview = objectTracker.featureSizePreview = false;
        objectTracker.showMotionField = false;
        objectTracker.motionFieldResolutionSession?.end();
        objectTracker.motionFieldResolutionSession = null;
    }
    objectTracker = tracker;
    NodeMan.get('autoTrackLOS', false)?.recalculateCascade();
    if (tracker.enabled) tracker.updateSliderStatus();
    const videoData = tracker.videoView.videoData;
    // Stabilization by per-frame maps (Star Tracker > Stabilize on Stars) is not this track's.
    if (videoData?.stabilizationEnabled && !videoData.stabilizationAffine) {
        if (tracker.trackedPositions.size) applyTrackStabilization(videoData, videoData.stabilizeCenters, videoData.stabilizationDirectOffset);
        else {
            videoData.setStabilizationEnabled(false);
            stabilizeToggleMenuItem?.name(t('tracking.stabilizeToggle.enableLabel'));
        }
    }
    syncTrackControls();
    return tracker;
}

export function addPointTrack() {
    if (par.playbackLocked || objectTracker?.holdLoopActive || objectTracker?.analysingObject || objectTracker?.analysisResolutionSession) return null;
    const videoView = NodeMan.get('video', false);
    if (!videoView) return null;
    const previousId = objectTracker?.trackId;
    // Start the new cursor in the middle of the image; no measurements are copied.
    const tracker = createPointTracker(videoView);
    selectPointTrack(tracker.trackId);
    tracker.enable();
    showPointPlacementHint(tracker);
    showNewPointTrackFrequencyGraph(tracker.trackId);
    refreshPointTrackList();
    syncTrackControls();
    recordPointTrackPresence(tracker, true, previousId);
    return tracker;
}

function disposePointTracker(tracker) {
    tracker.disable();
    tracker.unregisterGrabInteraction?.();
    tracker.unregisterTapInteraction?.();
    tracker.removeHeaderRevealBlocker?.();
    if (tracker.keydownListener) EventManager.removeEventListener('keydown', tracker.keydownListener);
    tracker.overlay?.remove?.();
    tracker.motionTracker?.dispose();
    tracker.motionTracker = null;
    tracker.resetTemplates();
}

function recordPointTrackPresence(tracker, created, previousId) {
    const saved = structuredClone(serializePointTracker(tracker));
    const index = pointTracks.indexOf(tracker);
    const activeId = objectTracker?.trackId;
    const graph = getPointTrackFrequencyView(tracker.trackId);
    const showGraph = graph?.visible;
    const view = tracker.videoView;
    const insert = () => {
        const restored = createPointTracker(view, saved);
        pointTracks.pop();
        pointTracks.splice(index, 0, restored);
        restorePointTracker(restored, saved, view.videoData ?? {});
        if (activeId === saved.trackId) selectPointTrack(saved.trackId);
        if (saved.enabled) restored.enable();
        if (activeId === saved.trackId && saved.stabilizationEnabled && !view.videoData?.stabilizationAffine) {
            applyTrackStabilization(view.videoData, saved.stabilizeCenters, saved.stabilizationDirectOffset);
        }
        if (showGraph) showPointTrackFrequencyGraph(true, null, saved.trackId);
        refreshPointTrackList();
        syncTrackControls();
    };
    const remove = () => {
        if (!removePointTrack(saved.trackId, false)) throw new Error("Point track is busy");
        if (created && previousId) selectPointTrack(previousId);
    };
    undoManager.add({description: created ? "Add point track" : "Delete point track",
        undo: created ? remove : insert, redo: created ? insert : remove});
}

export function removePointTrack(id, record = true) {
    if (par.playbackLocked || objectTracker?.holdLoopActive || objectTracker?.analysingObject || objectTracker?.analysisResolutionSession) return false;
    const index = pointTracks.findIndex(track => track.trackId === id);
    if (index < 0) return false;
    const tracker = pointTracks[index];
    const wasActive = tracker === objectTracker;
    if (record) recordPointTrackPresence(tracker, false);
    disposePointTracker(tracker);
    removePointTrackFrequencyGraph(id);
    pointTracks.splice(index, 1);
    if (wasActive) {
        objectTracker = null;
        const replacement = pointTracks[Math.min(index, pointTracks.length - 1)];
        if (replacement) selectPointTrack(replacement.trackId);
        else {
            const videoData = tracker.videoView.videoData;
            if (!videoData?.stabilizationAffine) videoData?.setStabilizationEnabled(false);
            NodeMan.get('autoTrackLOS', false)?.recalculateCascade();
            stabilizeToggleMenuItem?.name(t('tracking.stabilizeToggle.enableLabel'));
        }
    }
    refreshPointTrackList();
    syncTrackControls();
    return true;
}

function refreshPointTrackList() {
    const options = Object.fromEntries(pointTracks.map((track, i) => [`${i + 1}. ${track.trackName}`, track.trackId]));
    editTrackMenuItem?.options?.(pointTracks.length ? options : {'No tracks': ''});
    if (!trackListFolder) return;
    for (const folder of [...(trackListFolder.folders ?? [])]) folder.destroy();
    for (const tracker of pointTracks) {
        const folder = trackListFolder.addFolder(tracker.trackName).close();
        const proxy = {
            get display() { return tracker.enabled; },
            set display(value) {
                if (value) tracker.enable(); else tracker.disable();
                syncTrackControls();
            },
            get graph() { return getPointTrackFrequencyView(tracker.trackId)?.visible ?? false; },
            set graph(value) { showPointTrackFrequencyGraph(value, null, tracker.trackId); },
            get objectRadius() { return tracker.frequencyRadius; },
            set objectRadius(value) { setPointTrackFrequencyRadius(tracker.trackId, value); },
            edit() { selectPointTrack(tracker.trackId); },
        };
        folder.add(proxy, 'display').name('Display Track').listen();
        folder.add(proxy, 'graph').name('Frequency Analysis').listen();
        folder.add(proxy, 'objectRadius', 0, 100, 1).name('Frequency Radius').listen()
            .tooltip('Frequency-analysis aperture radius in original video pixels. 0 uses the common Frequency Radius in Frequency Analysis Settings. A nonzero override is at least 2 pixels.');
        folder.add(proxy, 'edit').name('Edit This Track');
    }
}

function addPointTrackListMenu(folder) {
    const proxy = {
        get editTrack() { return objectTracker?.trackId ?? ''; },
        set editTrack(id) { selectPointTrack(id); },
        get trackName() { return objectTracker?.trackName ?? ''; },
        set trackName(name) { if (objectTracker) objectTracker.trackName = String(name).trim() || 'Track'; },
        addTrack: addPointTrack,
        async deleteTrack() {
            const tracker = objectTracker;
            if (!tracker) return;
            if (!await showConfirm(`Delete "${tracker.trackName}" and all its points?`,
                {title: 'Delete Point Track', yesLabel: 'Delete', noLabel: 'Keep'})) return;
            if (pointTracks.includes(tracker)) removePointTrack(tracker.trackId);
        },
    };
    editTrackMenuItem = folder.add(proxy, 'editTrack', {'No tracks': ''}).name('Edit Track').listen().perm()
        .tooltip('Choose the track to edit, analyze, stabilize on, and use as the Point Track line of sight. Other displayed tracks stay visible.');
    folder.add(proxy, 'trackName').name('Track Name').listen().perm().onFinishChange(refreshPointTrackList);
    folder.add(proxy, 'addTrack').name('Add Point Track').perm();
    folder.add(proxy, 'deleteTrack').name('Delete Selected Track').perm();
    trackListFolder = folder.addFolder('Track List').close().perm()
        .tooltip('Show or hide each track, and its frequency graph or its line on the single graph, independently.');
    refreshPointTrackList();
}

export function resetObjectTracking() {
    const videoData = objectTracker?.videoView?.videoData;
    if (videoData) {
        videoData.setStabilizationEnabled(false);
        videoData.stabilizationData = null;
        videoData.stabilizationReferencePoint = null;
    }
    for (const tracker of pointTracks) disposePointTracker(tracker);
    pointTracks.length = 0;
    objectTracker = null;
    nextTrackId = 1;
    unhookTrackRendering();
    refreshPointTrackList();
    syncTrackControls();
    stabilizeToggleMenuItem?.name(t('tracking.stabilizeToggle.enableLabel'));
}

function showPointPlacementHint(tracker) {
    if (!Globals.isMobile) return;
    const menu = guiMenus.video;
    if (menu?.mode === "DOCKED" && Globals.menuBar?.slots?.includes(menu)) menu.close();
    showViewMessage(tracker.videoView, "Tap to place the point. Drag to adjust. Pinch to zoom.", {wrap: true});
}

function toggleEnableTracking() {
    const videoView = NodeMan.get("video", false);
    if (!videoView) {
        showError("No video view found");
        return;
    }

    if (objectTracker && objectTracker.enabled) {
        objectTracker.disable();
        if (enableMenuItem) enableMenuItem.name(t("tracking.enable.label"));
        if (startMenuItem) startMenuItem.name(t("tracking.start.label"));
        if (trackingFolder) trackingFolder.close();
        setRenderOne(true);
        return;
    }
    
    if (!objectTracker) {
        objectTracker = createPointTracker(videoView);
        refreshPointTrackList();
        syncTrackControls();
    }
    
    objectTracker.enable();
    if (enableMenuItem) enableMenuItem.name(t("tracking.enable.disableLabel"));
    
    setRenderOne(true);
}

function toggleStartTracking() {
    if (!objectTracker || !objectTracker.enabled) {
        toggleEnableTracking();
        if (!objectTracker || !objectTracker.enabled) {
            return;
        }
    }
    
    if (objectTracker.tracking) {
        objectTracker.stopTracking();
        if (startMenuItem) startMenuItem.name(t("tracking.start.label"));
        setRenderOne(true);
        return;
    }

    objectTracker.startTracking();
}

async function runSAM2Tracking(objectTracker, runId) {
    const isCurrentRun = () => objectTracker.tracking && objectTracker.trackingRunId === runId;
    const videoView = objectTracker.videoView;
    const videoData = videoView?.videoData;

    if (!videoData) {
        showError("No video loaded.");
        return;
    }

    // Get the video file data (ArrayBuffer stored from file load or drop)
    const videoBuffer = videoData.videoDroppedData;
    if (!videoBuffer) {
        showError("SAM2 tracking requires a loaded video file (drag-and-drop or file picker). URL-only videos are not yet supported.");
        return;
    }

    const clickX = objectTracker.trackX;
    const clickY = objectTracker.trackY;
    const clickFrame = Math.floor(par.frame);

    setRenderOne(true);

    try {
        // SAM2 service is proxied through the web server at /sam2/
        const sam2Base = '/sam2';
        const healthResp = await fetch(`${sam2Base}/health`).catch(() => null);
        if (!isCurrentRun()) return;
        if (!healthResp || !healthResp.ok) {
            showError("SAM2 service is not running.\n\nStart it with:\n  cd sam2-service && ./start.sh\n\nMake sure your web server proxies /sam2/ to port 8001.");
            if (startMenuItem) startMenuItem.name(t("tracking.start.label"));
            return;
        }

        // Upload video and start tracking job
        setRenderOne(true);
        await yieldToBrowser();
        if (!isCurrentRun()) return;

        const formData = new FormData();
        const blob = new Blob([videoBuffer], { type: 'video/mp4' });
        formData.append('video', blob, 'video.mp4');
        formData.append('x', clickX.toString());
        formData.append('y', clickY.toString());
        formData.append('frame', clickFrame.toString());

        const startResp = await fetch(`${sam2Base}/track`, {
            method: 'POST',
            body: formData,
        });
        if (!isCurrentRun()) return;

        if (!startResp.ok) {
            const errText = await startResp.text();
            throw new Error(`SAM2 service error (${startResp.status}): ${errText}`);
        }

        const { job_id } = await startResp.json();
        if (!isCurrentRun()) return;
        console.log(`[SAM2] Job started: ${job_id}`);

        // Poll for progress
        let results = null;
        while (true) {
            await new Promise(resolve => setTimeout(resolve, 1000));
            if (!isCurrentRun()) return;

            const pollResp = await fetch(`${sam2Base}/track/${job_id}`);
            if (!pollResp.ok) {
                throw new Error(`SAM2 poll error (${pollResp.status})`);
            }

            const job = await pollResp.json();
            if (!isCurrentRun()) return;

            if (job.status === 'error') {
                throw new Error(job.error || 'SAM2 tracking failed');
            }

            // Keep the Stop Point Track action available while the server works.
            setRenderOne(true);

            if (job.status === 'complete') {
                results = job.results;
                break;
            }
        }

        // Store the initial click position
        objectTracker.trackedPositions.set(clickFrame, { x: clickX, y: clickY });

        // Populate tracked positions from SAM2 results
        let validCount = 0;
        let lostCount = 0;
        for (const r of results) {
            if (r.cx >= 0 && r.cy >= 0) {
                objectTracker.trackedPositions.set(r.frame, { x: r.cx, y: r.cy });
                objectTracker.lastTrackedFrame = Math.max(objectTracker.lastTrackedFrame, r.frame);
                validCount++;
            } else {
                lostCount++;
            }
        }

        console.log(`[SAM2] Got ${results.length} frames: ${validCount} valid, ${lostCount} lost. trackedPositions size: ${objectTracker.trackedPositions.size}`);
        if (results.length > 0) {
            console.log(`[SAM2] Frame range: ${results[0].frame} - ${results[results.length - 1].frame}`);
            console.log(`[SAM2] First result:`, results[0], `Last:`, results[results.length - 1]);
        }

        if (startMenuItem) startMenuItem.name(t("tracking.start.label"));
        objectTracker.updateSliderStatus();
        setRenderOne(true);

    } catch (e) {
        if (!isCurrentRun()) return;
        console.error("[SAM2] Tracking failed:", e);
        showError("SAM2 tracking failed: " + e.message, e);
        if (startMenuItem) startMenuItem.name(t("tracking.start.label"));
    }
}

function clearTrack() {
    if (objectTracker) {
        objectTracker.clearTrack();
        if (stabilizeToggleMenuItem) {
            stabilizeToggleMenuItem.name(t("tracking.stabilizeToggle.enableLabel"));
        }
    }
}

// Asks first only when the range holds points placed by hand, as Clear User Points does: auto
// points can be tracked again, the points a person placed cannot.
async function clearFromHere() {
    const tracker = objectTracker;
    if (!tracker) return;
    const from = Math.floor(par.frame);
    const to = Sit.bFrame ?? (Sit.frames - 1);
    // The user points that hidden sections cover count too: the clear deletes them.
    const placed = [...tracker.manualKeyframes].filter((f) => f >= from && f <= to).length
        + [...tracker.trackedPositions.coveredPoints].filter(([f, kept]) => kept.user && f >= from && f <= to).length;
    if (placed > 0) {
        const ok = await showConfirm(
            `Delete the tracked points from frame ${from} to ${to}, including the ${placed} `
            + `point${placed === 1 ? "" : "s"} you placed by hand?`,
            {title: "Clear from Here", yesLabel: "Delete", noLabel: "Keep"});
        if (!ok || objectTracker !== tracker) return;
    }
    tracker.clearFromHere(from, to);
}

// Hidden From Here / Visible From Here. The video says what changed, so that
// a press that changes nothing does not look broken.
function hideFromHere() {
    const tracker = objectTracker;
    if (!tracker || tracker.tracking || tracker.holdLoopActive) return;
    const result = tracker.hideFromHere();
    if (!result) return;
    showViewMessage(tracker.videoView, result.already
        ? t("tracking.hidden.already", result.already) : t("tracking.hidden.hiddenFrom", result.span));
}

function visibleFromHere() {
    const tracker = objectTracker;
    if (!tracker || tracker.tracking || tracker.holdLoopActive) return;
    const frame = Math.floor(par.frame);
    const result = tracker.visibleFromHere(frame);
    if (!result) return;
    showViewMessage(tracker.videoView, result.notHidden ? t("tracking.visible.notHidden", {frame})
        : result.span ? t("tracking.visible.shortened", result.span) : t("tracking.visible.removed"));
}

function clearHiddenVisible() {
    const tracker = objectTracker;
    if (!tracker || tracker.tracking || tracker.holdLoopActive) return;
    const count = tracker.clearHiddenSpans();
    if (count === null) return;
    showViewMessage(tracker.videoView, count
        ? t("tracking.clearHidden.removed", {count}) : t("tracking.clearHidden.none"));
}

// Reset All Point Track: every point, every hidden section and the
// stabilization from the track go; the settings stay. A run stops before the
// question, because it writes points while it goes: the counts in the question
// must not change behind it. It asks when there is more than the one seed
// point that a reset leaves.
async function resetAllPointTrack() {
    const tracker = objectTracker;
    if (!tracker || tracker.holdLoopActive) return;
    const stopRun = () => {
        if (!tracker.tracking) return;
        tracker.stopTracking();
        startMenuItem?.name(t("tracking.start.label"));
    };
    stopRun();
    // The points that hidden sections cover count too: the reset deletes them.
    const covered = [...tracker.trackedPositions.coveredPoints.values()];
    const userPoints = tracker.manualKeyframes.size + covered.filter(kept => kept.user).length;
    const points = [...tracker.trackedPositions.keys()].filter(f => !tracker.manualKeyframes.has(f)).length
        + covered.filter(kept => !kept.user).length;
    const sections = tracker.hiddenSpans.length;
    if (userPoints > 0 || sections > 0 || points > 1) {
        const ok = await showConfirm(t("tracking.resetAll.confirm", {points, userPoints, sections}),
            {title: t("tracking.resetAll.label"), yesLabel: t("tracking.resetAll.yes"), noLabel: t("tracking.resetAll.no")});
        if (!ok || objectTracker !== tracker || tracker.holdLoopActive) return;
    }
    stopRun();   // a run started while the question was open
    tracker.clearTrack({hidden: true});
}

// Go to Next Untracked. The video says which frames the playhead is now at, or
// that there are none: without that, a press that finds nothing looks broken.
function goToNextUntracked() {
    if (!objectTracker || objectTracker.tracking || par.playbackLocked) return;
    const run = objectTracker.goToNextUntracked();
    const text = !run ? t("tracking.goToNextUntracked.none")
        : run.last > run.first ? t("tracking.goToNextUntracked.run", {...run, count: run.last - run.first + 1})
        : t("tracking.goToNextUntracked.one", {frame: run.first});
    showViewMessage(objectTracker.videoView, text);
}

function stabilizeVideo() {
    if (!objectTracker || !objectTracker.enabled) {
        showError("Please enable tracking first and track an object before stabilizing.");
        return;
    }

    if (objectTracker.trackedPositions.size === 0) {
        showError("No tracking data available. Please track an object first.");
        return;
    }

    const videoView = objectTracker.videoView;
    const videoData = videoView?.videoData;

    if (!videoData) {
        showError("No video data available.");
        return;
    }

    // Use the first tracked frame as the reference point
    const outputPositions = objectTracker.getOutputPositions();
    const firstFrame = minOf(outputPositions.keys());
    const referencePoint = outputPositions.get(firstFrame);

    if (!referencePoint) {
        showError("Could not determine reference point.");
        return;
    }

    // Pass tracking data to video system
    videoData.setStabilizationData(outputPositions, referencePoint);
    videoData.setStabilizationEnabled(true);

    if (stabilizeToggleMenuItem) {
        stabilizeToggleMenuItem.name(t("tracking.stabilizeToggle.disableLabel"));
    }

    setRenderOne(true);
}

function toggleStabilization() {
    if (!objectTracker || !objectTracker.enabled) {
        return;
    }

    const videoView = objectTracker.videoView;
    const videoData = videoView?.videoData;

    if (!videoData || !videoData.stabilizationData) {
        showError("No stabilization data available. Use 'Stabilize' first.");
        return;
    }

    const newState = !videoData.stabilizationEnabled;
    // Point Track's own stabilization (no direct offsets, no per-frame maps) is
    // kept up to date only while it is on (refreshSmoothedOutput). Switching it
    // on again, as the message after more point tracking says to, must use the
    // track as it is now, not as it was when the stabilization went off.
    if (newState && !videoData.stabilizationDirectOffset && !videoData.stabilizationAffine
        && objectTracker.trackedPositions.size) {
        applyTrackStabilization(videoData, videoData.stabilizeCenters, false);
    } else {
        videoData.setStabilizationEnabled(newState);
    }

    if (stabilizeToggleMenuItem) {
        stabilizeToggleMenuItem.name(t(newState ? "tracking.stabilizeToggle.disableLabel" : "tracking.stabilizeToggle.enableLabel"));
    }

    setRenderOne(true);
}

// Calculate the stabilization offset bounds across all frames
export function pointTrackingShift(videoData, point, reference, width = videoData.videoWidth, height = videoData.videoHeight) {
    if (!point || !reference) return {x: 0, y: 0};
    const sx = width / (videoData.originalVideoWidth || width);
    const sy = height / (videoData.originalVideoHeight || height);
    return videoData.stabilizeCenters
        ? {x: width / 2 - point.x * sx, y: height / 2 - point.y * sy}
        : {x: (reference.x - point.x) * sx, y: (reference.y - point.y) * sy};
}

function getStabilizationBounds() {
    if (!objectTracker || !objectTracker.trackedPositions || objectTracker.trackedPositions.size === 0) {
        return null;
    }

    const videoView = objectTracker.videoView;
    const videoData = videoView?.videoData;
    if (!videoData) return null;

    const outputPositions = objectTracker.getOutputPositions();
    const firstFrame = minOf(outputPositions.keys());
    const referencePoint = outputPositions.get(firstFrame);
    if (!referencePoint) return null;

    let minX = 0, maxX = 0, minY = 0, maxY = 0;

    for (const pos of outputPositions.values()) {
        const {x: shiftX, y: shiftY} = pointTrackingShift(videoData, pos, referencePoint);
        minX = Math.min(minX, shiftX);
        maxX = Math.max(maxX, shiftX);
        minY = Math.min(minY, shiftY);
        maxY = Math.max(maxY, shiftY);
    }

    return { minX, maxX, minY, maxY };
}

// Controls whether the "Render Stabilized Video" exports include the
// Video Readout items (frame counters, timestamps, etc.) and the
// OSD Tracker data series. Toggled from the Auto Tracking menu.
let includeVideoInfoOnExport = false;

async function renderStabilizedVideo(expanded = false) {
    if (!objectTracker || !objectTracker.enabled) {
        showError("Please enable tracking first and track an object before rendering.");
        return;
    }

    if (objectTracker.trackedPositions.size === 0) {
        showError("No tracking data available. Please track an object first.");
        return;
    }

    const videoView = objectTracker.videoView;
    const videoData = videoView?.videoData;

    if (!videoData) {
        showError("No video data available.");
        return;
    }

    const startFrame = Sit.aFrame;
    const endFrame = Sit.bFrame;
    const totalFrames = endFrame - startFrame + 1;
    const fps = Sit.fps;

    // Get video dimensions
    let width = videoData.videoWidth;
    let height = videoData.videoHeight;
    let offsetX = 0;
    let offsetY = 0;

    // For expanded mode, calculate extra canvas size needed
    if (expanded) {
        const bounds = getStabilizationBounds();
        if (bounds) {
            // Expand canvas to fit all shifts
            const extraLeft = Math.ceil(Math.abs(Math.min(0, bounds.minX)));
            const extraRight = Math.ceil(Math.max(0, bounds.maxX));
            const extraTop = Math.ceil(Math.abs(Math.min(0, bounds.minY)));
            const extraBottom = Math.ceil(Math.max(0, bounds.maxY));

            width += extraLeft + extraRight;
            height += extraTop + extraBottom;
            offsetX = extraLeft;
            offsetY = extraTop;
        }
    }

    const bestFormat = await getBestFormatForResolution(DefaultVideoFormat, width, height);
    if (!bestFormat.formatId) {
        showError(`Video export failed: ${bestFormat.reason}`);
        return;
    }

    const formatId = bestFormat.formatId;
    const extension = getVideoExtension(formatId);
    const modeLabel = expanded ? "expanded" : "original size";

    console.log(`Starting stabilized video export (${modeLabel}, ${formatId}): ${totalFrames} frames at ${fps} fps, ${width}x${height}`);

    const savedFrame = par.frame;
    const savedPaused = par.paused;
    const savedStabilizationEnabled = videoData.stabilizationEnabled;
    videoData.stabilizationEnabled = false;  // Disable during export to prevent stabilizedImageCache growth
    par.paused = true;

    const progress = new ExportProgressWidget(`Exporting stabilized video (${modeLabel})...`, totalFrames);

    const videoStartDate = GlobalDateTimeNode ? GlobalDateTimeNode.frameToDate(startFrame) : null;

    // Get reference point for stabilization
    const outputPositions = objectTracker.getOutputPositions();
    const firstFrame = minOf(outputPositions.keys());
    const referencePoint = outputPositions.get(firstFrame);

    const compositeCanvas = document.createElement('canvas');
    compositeCanvas.width = width;
    compositeCanvas.height = height;
    const compositeCtx = compositeCanvas.getContext('2d');

    try {
        const exporter = await createVideoExporter(formatId, {
            width,
            height,
            fps,
            bitrate: 5_000_000,
            keyFrameInterval: 30,
            videoStartDate,
            hardwareAcceleration: bestFormat.hardwareAcceleration,
        });

        await exporter.initialize();

        for (let i = 0; i < totalFrames; i++) {
            if (progress.shouldStop()) break;

            const frame = startFrame + i;
            par.frame = frame;

            // Wait for video frame
            videoData.getImage(frame);
            if (!await videoData.waitForFrame(frame)) continue;

            const originalImage = videoData.getImage(frame);
            if (!originalImage || !originalImage.width) continue;

            // Calculate stabilization shift for this frame
            // Must match the logic in CVideoData.getStabilizedImage()
            const trackPos = interpolatePosition(outputPositions, frame);
            const {x: shiftX, y: shiftY} = pointTrackingShift(videoData, trackPos, referencePoint,
                originalImage.width, originalImage.height);

            // Clear and draw stabilized frame
            compositeCtx.fillStyle = 'black';
            compositeCtx.fillRect(0, 0, width, height);
            compositeCtx.drawImage(originalImage, offsetX + shiftX, offsetY + shiftY);

            drawVideoWatermark(compositeCtx, width);
            drawAttributionOnCanvas(compositeCtx, width, height);

            if (includeVideoInfoOnExport) {
                // Reuse the live Video Readout draw path so anything
                // enabled in the Video Readout menu (frame counter,
                // timecode, dates) AND any visible OSD Tracker data series
                // is composited into the export at native resolution.
                const videoInfo = NodeMan.get("videoInfo", false);
                if (videoInfo && typeof videoInfo.drawInfoToContext === "function") {
                    videoInfo.drawInfoToContext(
                        compositeCtx, width, height,
                        { x: 0, y: 0, w: width, h: height },
                        frame
                    );
                }
            }

            await exporter.addFrame(compositeCanvas, i);

            if (i % 10 === 0) {
                progress.update(i + 1);
                await yieldToBrowser();
            }
        }

        if (progress.shouldSave()) {
            const blob = await exporter.finalize(
                (current, total) => progress.setFinalizeProgress(current, total),
                (status) => progress.setStatus(status)
            );

            const filename = `${getExportPrefix()}_stabilized_${expanded ? 'expanded_' : ''}${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${extension}`;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            URL.revokeObjectURL(url);

            console.log(`Stabilized video export complete: ${filename}`);
        } else {
            console.log('Stabilized video export aborted by user');
        }

    } catch (e) {
        console.error('Export failed:', e);
        showError('Video export failed: ' + e.message, e);
    } finally {
        progress.remove();
        par.frame = savedFrame;
        par.paused = savedPaused;
        videoData.stabilizationEnabled = savedStabilizationEnabled;
        setRenderOne(true);
    }
}

let radiusController = null;
let stabilizeToggleMenuItem = null;

export function addObjectTrackingMenu() {
    if (!guiMenus.view) return;

    trackingFolder = guiMenus.video.addFolder("Point Track").close().perm()
        .tooltip("Follow multiple objects through the video. Edit Track chooses the track used by the controls, stabilization, and the Point Track line of sight.");
    addPointTrackListMenu(trackingFolder);
    addVideoAnalysisResolutionMenu(trackingFolder, () => NodeMan.get('video', false)?.videoData);
    const smoothing = {
        get smoothingFrames() { return objectTracker?.smoothingFrames ?? pendingTrackingSettings.smoothingFrames; },
        set smoothingFrames(v) {
            pendingTrackingSettings.smoothingFrames = normalizeTrackSmoothing(v);
            objectTracker?.setSmoothingFrames(v);
        },
    };
    trackingFolder.add(smoothing, 'smoothingFrames', {
        'Off': 0, '2 frames': 2, '3 frames': 3, '4 frames': 4, '5 frames': 5,
        '6 frames': 6, '7 frames': 7, '8 frames': 8, '9 frames': 9, '10 frames': 10,
    }).name('Output Smoothing').listen().perm()
        .tooltip('Centered average of the output track. Smooths the trail, graphs, line of sight and stabilization. Raw measurements and user points are preserved. Try 3–5 frames for jumps between parts of an object.');

    addPointTrackFrequencyMenu(trackingFolder);

    const menuActions = {
        enableTracking: () => {
            toggleEnableTracking();
            if (objectTracker?.enabled) showPointPlacementHint(objectTracker);
        },
        startTracking: toggleStartTracking,
        goToNextUntracked: goToNextUntracked,
        hideFromHere: hideFromHere,
        visibleFromHere: visibleFromHere,
        clearHiddenVisible: clearHiddenVisible,
        clearFromHere: clearFromHere,
        resetAllPointTrack: resetAllPointTrack,
        clearTrack: clearTrack,
        stabilizeVideo: stabilizeVideo,
        toggleStabilization: toggleStabilization,
        renderStabilized: () => renderStabilizedVideo(false),
        renderStabilizedExpanded: () => renderStabilizedVideo(true),
    };

    enableMenuItem = trackingFolder.add(menuActions, 'enableTracking')
        .name(t("tracking.enable.label"))
        .tooltip(t("tracking.enable.tooltip"))
        .perm();

    startMenuItem = trackingFolder.add(menuActions, 'startTracking')
        .asAction(name => name === t("tracking.start.stopLabel") ? "stop" : "start")
        .name(t("tracking.start.label"))
        .tooltip(t("tracking.start.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'goToNextUntracked')
        .name(t("tracking.goToNextUntracked.label"))
        .tooltip(t("tracking.goToNextUntracked.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'hideFromHere')
        .name(t("tracking.hidden.label"))
        .tooltip(t("tracking.hidden.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'visibleFromHere')
        .name(t("tracking.visible.label"))
        .tooltip(t("tracking.visible.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'clearHiddenVisible').asAction("reset")
        .name(t("tracking.clearHidden.label"))
        .tooltip(t("tracking.clearHidden.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'clearFromHere').asAction("reset")
        .name(t("tracking.clearFromHere.label"))
        .tooltip(t("tracking.clearFromHere.tooltip"))
        .perm();

    // Two separate actions, because the two kinds of point are not equivalent:
    // auto points can always be recomputed, the points a person placed cannot.
    // Only the destructive one asks.
    const clearActions = {
        async clearUserPoints() {
            if (!objectTracker) return;
            const tracker = objectTracker;
            // The user points that hidden sections cover count too: the clear deletes them.
            const count = tracker.manualKeyframes.size
                + [...tracker.trackedPositions.coveredPoints.values()].filter(kept => kept.user).length;
            if (count === 0) return;
            const ok = await showConfirm(
                `Delete the ${count} point${count === 1 ? "" : "s"} you placed by hand? `
                + "The automatically tracked points are not affected, and cannot replace "
                + "these — they are what the tracker uses to correct itself.",
                {title: "Clear User Points", yesLabel: "Delete", noLabel: "Keep"});
            if (ok && objectTracker === tracker) tracker.clearUserPoints();
        },
        clearAutoPoints() {
            if (objectTracker) objectTracker.clearAutoPoints();
        },
    };

    trackingFolder.add(clearActions, 'clearUserPoints').asAction("reset")
        .name(t("tracking.clearUserPoints.label"))
        .tooltip(t("tracking.clearUserPoints.tooltip"))
        .perm();

    trackingFolder.add(clearActions, 'clearAutoPoints').asAction("reset")
        .name(t("tracking.clearAutoPoints.label"))
        .tooltip(t("tracking.clearAutoPoints.tooltip"))
        .perm();

    // Red: it deletes all the work on the track, not only one kind of point.
    trackingFolder.add(menuActions, 'resetAllPointTrack').asAction("stop")
        .name(t("tracking.resetAll.label"))
        .tooltip(t("tracking.resetAll.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'stabilizeVideo')
        .name(t("tracking.stabilize.label"))
        .tooltip(t("tracking.stabilize.tooltip"))
        .perm();

    stabilizeToggleMenuItem = trackingFolder.add(menuActions, 'toggleStabilization')
        .name(t("tracking.stabilizeToggle.enableLabel"))
        .tooltip(t("tracking.stabilizeToggle.tooltip"))
        .perm();

    const stabilizeCentersParams = {
        get stabilizeCenters() {
            const videoData = objectTracker?.videoView?.videoData;
            return videoData?.stabilizeCenters ?? true;
        },
        set stabilizeCenters(v) {
            const videoData = objectTracker?.videoView?.videoData;
            if (videoData) {
                videoData.stabilizeCenters = v;
                videoData.stabilizedImageCache = [];
                setRenderOne(true);
            }
        }
    };

    trackingFolder.add(stabilizeCentersParams, 'stabilizeCenters')
        .name(t("tracking.stabilizeCenters.label"))
        .tooltip(t("tracking.stabilizeCenters.tooltip"))
        .listen()
        .perm();

    trackingFolder.add(menuActions, 'renderStabilized').asAction("start")
        .name(t("tracking.renderStabilized.label"))
        .tooltip(t("tracking.renderStabilized.tooltip"))
        .perm();

    trackingFolder.add(menuActions, 'renderStabilizedExpanded').asAction("start")
        .name(t("tracking.renderStabilizedExpanded.label"))
        .tooltip(t("tracking.renderStabilizedExpanded.tooltip"))
        .perm();

    const includeInfoParams = {
        get includeVideoInfo() { return includeVideoInfoOnExport; },
        set includeVideoInfo(v) { includeVideoInfoOnExport = v; },
    };
    trackingFolder.add(includeInfoParams, 'includeVideoInfo')
        .name(t("tracking.includeVideoInfo.label"))
        .tooltip(t("tracking.includeVideoInfo.tooltip"))
        .listen()
        .perm();

    // Settings that also have to survive being set before Enable: kept in
    // pendingTrackingSettings, and in the tracker when there is one.
    const setTrackingSetting = (key, value) => {
        pendingTrackingSettings[key] = value;
        if (objectTracker) {
            objectTracker[key] = value;
            setRenderOne(true);
        }
    };

    const radiusParams = {
        get trackRadius() { return objectTracker?.trackRadius ?? pendingTrackingSettings.trackRadius; },
        set trackRadius(v) { setTrackingSetting('trackRadius', v); }
    };
    
    radiusController = trackingFolder.add(radiusParams, 'trackRadius', 1, 100, 1)
        .name(t("tracking.trackRadius.label"))
        .tooltip(t("tracking.trackRadius.tooltip"))
        .listen()
        .perm();

    const searchRadiusParams = {
        get searchRadius() { return objectTracker?.searchRadius ?? pendingTrackingSettings.searchRadius; },
        set searchRadius(v) { setTrackingSetting('searchRadius', v); }
    };
    
    trackingFolder.add(searchRadiusParams, 'searchRadius', 1, 300, 1)
        .name(t("tracking.searchRadius.label"))
        .tooltip(t("tracking.searchRadius.tooltip"))
        .listen()
        .perm();

    const trackingMethodOptions = {
        'Template Match': 'template',
        'Optical Flow': 'opticalflow',
        'Auto Bright Spot': 'autoPoint',
        'Auto Dark Spot': 'autoDarkPoint',
        'Center on Bright': 'centerOnBright',
        'Center on Dark': 'centerOnDark',
        'Center on Color': 'centerOnColor',
        'High Peak': 'highPeak',
        'Low Peak': 'lowPeak',
        'Motion (Background)': 'motion',
        ...(isLocal ? {'SAM2 (Meta)': 'sam2'} : {}),
    };
    
    const trackingMethodParams = {
        get trackingMethod() {
            const method = objectTracker?.trackingMethod ?? pendingTrackingSettings.trackingMethod;
            return Object.keys(trackingMethodOptions).find(k => trackingMethodOptions[k] === method) || 'Motion (Background)';
        },
        set trackingMethod(v) {
            pendingTrackingSettings.trackingMethod = trackingMethodOptions[v] || 'motion';
            if (objectTracker) {
                objectTracker.trackingMethod = pendingTrackingSettings.trackingMethod;
                if (objectTracker.tracking) {
                    objectTracker.clearTrack();
                }
            }
            setRenderOne(true);
        }
    };

    trackingFolder.add(trackingMethodParams, 'trackingMethod', Object.keys(trackingMethodOptions))
        .name(t("tracking.trackingMethod.label"))
        .tooltip(t("tracking.trackingMethod.tooltip"))
        .listen()
        .perm();

    // Controls for the Motion (Background) method. Track Radius and Search
    // Radius above are reused as the target size and the gate, so only what is
    // specific to this method appears here.
    const motionPolarityOptions = {
        'Either': 'both',
        'Brighter than background': 'bright',
        'Darker than background': 'dark',
    };
    const setMotion = (key, value) => {
        pendingTrackingSettings[key] = value;
        if (objectTracker) objectTracker[key] = value;
    };
    const motionParams = {
        get motionPolarity() {
            const v = objectTracker?.motionPolarity ?? pendingTrackingSettings.motionPolarity;
            return Object.keys(motionPolarityOptions).find(k => motionPolarityOptions[k] === v) || 'Either';
        },
        set motionPolarity(v) { setMotion('motionPolarity', motionPolarityOptions[v] || 'both'); },
        get motionGap() { return objectTracker?.motionGap ?? pendingTrackingSettings.motionGap; },
        set motionGap(v) { setMotion('motionGap', v); },
        get motionSlack() { return objectTracker?.motionSlack ?? pendingTrackingSettings.motionSlack; },
        set motionSlack(v) { setMotion('motionSlack', v); },
        get motionThreshold() { return objectTracker?.motionThreshold ?? pendingTrackingSettings.motionThreshold; },
        set motionThreshold(v) { setMotion('motionThreshold', v); },
    };

    trackingFolder.add(motionParams, 'motionPolarity', Object.keys(motionPolarityOptions))
        .name(t("tracking.motionPolarity.label"))
        .tooltip(t("tracking.motionPolarity.tooltip"))
        .listen()
        .perm();

    trackingFolder.add(motionParams, 'motionGap', 1, 12, 1)
        .name(t("tracking.motionGap.label"))
        .tooltip(t("tracking.motionGap.tooltip"))
        .listen()
        .perm();

    trackingFolder.add(motionParams, 'motionSlack', 0, 5, 1)
        .name(t("tracking.motionSlack.label"))
        .tooltip(t("tracking.motionSlack.tooltip"))
        .listen()
        .perm();

    trackingFolder.add(motionParams, 'motionThreshold', 3, 30, 0.5)
        .name(t("tracking.motionThreshold.label"))
        .tooltip(t("tracking.motionThreshold.tooltip"))
        .listen()
        .perm();

    // The result has to appear on the button itself. A menu action whose only
    // output goes to the console reads as doing nothing at all, which is exactly
    // how this first landed.
    const analyseAction = {
        async analyseObject() {
            if (!objectTracker || analyseAction.busy) return;
            analyseAction.busy = true;
            const label = t("tracking.analyseObject.label");
            const show = (text) => { if (analyseMenuItem) analyseMenuItem.name(text); };
            try {
                const found = await objectTracker.analyseObject(
                    (step) => show(`${label}: ${step}...`));
                // A method better suited to this object than the one selected. Shown, not applied:
                // switching method clears a running track, so the choice stays the user's.
                const rec = found?.recommendation;
                const methodName = m => Object.keys(trackingMethodOptions).find(k => trackingMethodOptions[k] === m) || m;
                const suggest = rec && rec.method !== objectTracker.trackingMethod ? rec : null;
                if (suggest) {
                    show(`Try ${methodName(suggest.method)}: ${suggest.reason}`);
                    console.log(`Analyse Object recommends ${methodName(suggest.method)}: ${suggest.reason}. `
                        + `Raw image at the cursor: ${rec.appearance.rawPolarity}, `
                        + `${rec.appearance.isolation.toFixed(1)} times the background spread`
                        + (rec.appearance.peakAtSeed ? ", a clear peak." : ", no clear peak.")
                        + (found.error ? ` Motion (Background): ${found.error}.` : ""));
                }
                if (!found || found.error) {
                    if (!suggest) show(`${label}: ${found?.error || "nothing found"}`);
                    console.warn("Analyse Object: " + (found?.error || "nothing measurable") +
                        " — put the cursor on the object, at a frame where it is visible.");
                } else if (suggest) {
                    console.log(`Analyse Object: Motion (Background) settings were still set: `
                        + `${found.polarity}, feature size ${found.featureScale}, gap ${found.gap}, slack ${found.slack}.`);
                } else {
                    show(`${found.polarity}, size ${found.featureScale}, gap ${found.gap}, `
                        + `slack ${found.slack} (${found.score.toFixed(0)} sigma)`);
                    console.log(`Analyse Object: ${found.polarity}, feature size `
                        + `${found.featureScale}, parallax slack ${found.slack} — the object `
                        + `stands out at ${found.score.toFixed(1)} sigma with those settings.`
                        + (found.clearer
                            ? ` Chosen over a stronger setting that left nearby clutter`
                              + ` almost as strong as the object.`
                            : "")
                        + (found.alternatives?.length
                            ? ` Close alternatives: ${found.alternatives.join(", ")} —`
                              + ` this measures one frame, so if tracking fades later,`
                              + ` try one of those or re-analyse further into the clip.`
                            : ""));
                }
            } finally {
                analyseAction.busy = false;
                setRenderOne(true);
                setTimeout(() => show(label), 6000);
            }
        }
    };
    analyseMenuItem = trackingFolder.add(analyseAction, 'analyseObject').asAction("start")
        .name(t("tracking.analyseObject.label"))
        .tooltip(t("tracking.analyseObject.tooltip"))
        .perm();

    const motionFieldParams = {
        get showMotionField() { return objectTracker?.showMotionField ?? false; },
        set showMotionField(v) {
            if (objectTracker) {
                objectTracker.showMotionField = v;
                if (!v) {
                    objectTracker.motionFieldResolutionSession?.end();
                    objectTracker.motionFieldResolutionSession = null;
                }
                objectTracker.motionFieldCache = null;
                setRenderOne(true);
            }
        }
    };
    trackingFolder.add(motionFieldParams, 'showMotionField')
        .name(t("tracking.showMotionField.label"))
        .tooltip(t("tracking.showMotionField.tooltip"))
        .listen()
        .perm();

    // Feature Size: Gaussian sigma in image pixels for the High Peak / Low Peak
    // methods. Sliding shows a peak-marker preview overlay so the user can see
    // which features the algorithm currently treats as blobs.
    const featureSizeParams = {
        get featureSize() { return objectTracker?.featureSize ?? pendingTrackingSettings.featureSize; },
        set featureSize(v) { setTrackingSetting('featureSize', v); }
    };

    trackingFolder.add(featureSizeParams, 'featureSize', 1, 20, 0.5)
        .name("Feature Size")
        .tooltip("Size in video pixels of the features the tracker looks for (the sigma of a Gaussian blur). Used by High Peak, Low Peak and Motion (Background).\nHigher values find larger, smoother features and ignore small noise.\nWhile you drag the slider, the video marks the peaks found near the cursor: green for bright, red for dark.")
        .onChange(() => {
            if (objectTracker) {
                objectTracker.featureSizePreview = true;
                setRenderOne(true);
            }
        })
        .onFinishChange(() => {
            if (objectTracker) {
                objectTracker.featureSizePreview = false;
                setRenderOne(true);
            }
        })
        .listen()
        .perm();

    const maskParams = {
        get useMask() { return objectTracker?.useMask ?? pendingTrackingSettings.useMask; },
        set useMask(v) { setTrackingSetting('useMask', v); }
    };

    trackingFolder.add(maskParams, 'useMask')
        .name(t("tracking.useMask.label"))
        .tooltip(t("tracking.useMask.tooltip"))
        .listen()
        .perm();

    const brightnessParams = {
        get brightnessThreshold() { return objectTracker?.brightnessThreshold ?? pendingTrackingSettings.brightnessThreshold; },
        set brightnessThreshold(v) { setTrackingSetting('brightnessThreshold', v); }
    };

    trackingFolder.add(brightnessParams, 'brightnessThreshold', 0, 255, 1)
        .name(t("tracking.brightnessThreshold.label"))
        .tooltip(t("tracking.brightnessThreshold.tooltip"))
        .onChange(() => {
            if (objectTracker) {
                objectTracker.thresholdPreview = true;
                setRenderOne(true);
            }
        })
        .onFinishChange(() => {
            if (objectTracker) {
                objectTracker.thresholdPreview = false;
                setRenderOne(true);
            }
        })
        .listen()
        .perm();

    // Center on Color controls. Same getter/setter shape as the brightness
    // threshold so listen() can keep the GUI in sync if the tracker is
    // created or replaced after the menu is built. The pending and tracker
    // colors are separate objects: each is copied into, never shared.
    const colorParams = {
        get trackingColor() { return objectTracker?.trackingColor ?? pendingTrackingSettings.trackingColor; },
        set trackingColor(v) {
            const color = v instanceof Color ? v : new Color(v);
            pendingTrackingSettings.trackingColor.copy(color);
            if (objectTracker) {
                objectTracker.trackingColor.copy(color);
                setRenderOne(true);
            }
        }
    };

    trackingFolder.addColor(colorParams, 'trackingColor')
        .name(t("tracking.trackingColor.label"))
        .tooltip(t("tracking.trackingColor.tooltip"))
        .onChange(() => {
            if (objectTracker) {
                // lil-gui edits a Color object in place, through the getter,
                // and never calls the setter. Keep the pending copy in step.
                pendingTrackingSettings.trackingColor.copy(objectTracker.trackingColor);
                objectTracker.thresholdPreview = true;
                setRenderOne(true);
            }
        })
        .onFinishChange(() => {
            if (objectTracker) {
                objectTracker.thresholdPreview = false;
                setRenderOne(true);
            }
        })
        .listen()
        .perm();

    const colorDistanceParams = {
        get colorDistance() { return objectTracker?.colorDistance ?? pendingTrackingSettings.colorDistance; },
        set colorDistance(v) { setTrackingSetting('colorDistance', v); }
    };

    // Max RGB Euclidean distance is sqrt(3) * 255 ≈ 441; rounded to 442 so the
    // slider can hit "everything matches" exactly.
    trackingFolder.add(colorDistanceParams, 'colorDistance', 0, 442, 1)
        .name(t("tracking.colorDistance.label"))
        .tooltip(t("tracking.colorDistance.tooltip"))
        .onChange(() => {
            if (objectTracker) {
                objectTracker.thresholdPreview = true;
                setRenderOne(true);
            }
        })
        .onFinishChange(() => {
            if (objectTracker) {
                objectTracker.thresholdPreview = false;
                setRenderOne(true);
            }
        })
        .listen()
        .perm();

    const editHeadOnlyParams = {
        get editHeadOnly() { return objectTracker?.editHeadOnly ?? false; },
        set editHeadOnly(v) {
            if (objectTracker) {
                objectTracker.editHeadOnly = v;
                setRenderOne(true);
            }
        }
    };

    trackingFolder.add(editHeadOnlyParams, 'editHeadOnly')
        .name(t("tracking.editHeadOnly.label"))
        .tooltip(t("tracking.editHeadOnly.tooltip"))
        .listen()
        .perm();

    const showMaxKeyframesParams = {
        get showMaxKeyframes() { return objectTracker?.showMaxKeyframes ?? 20; },
        set showMaxKeyframes(v) {
            if (objectTracker) {
                objectTracker.showMaxKeyframes = v;
                setRenderOne(true);
            }
        }
    };

    trackingFolder.add(showMaxKeyframesParams, 'showMaxKeyframes', 0, 100, 1)
        .name("Show N Keyframes")
        .tooltip("How many of the points you placed by hand (the magenta markers) to draw, nearest to the current frame first. 0 draws none.\nThe points stay in the track when they are not drawn.")
        .listen()
        .perm();
}

export function getObjectTracker(id) {
    return id == null ? objectTracker : pointTracks.find(track => track.trackId === id) ?? null;
}

// The Point Track overlay, while it shows on screen: its canvas and the view
// it lies over. It is a plain canvas in that view's div, not a view, so a
// video export must draw it by itself.
export function getPointTrackOverlay() {
    const overlay = objectTracker?.enabled ? objectTracker.overlay : null;
    if (!overlay || overlay.style.display === 'none') return null;
    return {canvas: overlay, view: objectTracker.videoView};
}

export function getPointTrackOverlays() {
    return pointTracks.filter(track => track.enabled && track.overlay && track.overlay.style.display !== 'none')
        .map(track => ({canvas: track.overlay, view: track.videoView}));
}

export function serializeAutoTracking() {
    if (!pointTracks.length) return null;
    return {...serializePointTracker(objectTracker), version: 2, activeTrackId: objectTracker?.trackId,
        nextTrackId, tracks: pointTracks.map(serializePointTracker)};
}

function serializePointTracker(objectTracker) {
    const videoView = objectTracker.videoView;
    const videoData = videoView?.videoData;

    // Positions are already in original-video coords (the runtime contract),
    // so no scaling is needed at serialize time.
    return {
        coordSpace: "original",
        trackId: objectTracker.trackId,
        trackName: objectTracker.trackName,
        displayColor: objectTracker.displayColor,
        frequencyRadius: objectTracker.frequencyRadius,
        // Whether the tracker is switched on. Disabling leaves the tracker and its
        // trackedPositions intact, so without this flag a disabled tracker serializes
        // identically to an enabled one and always comes back enabled.
        enabled: objectTracker.enabled,
        referenceVideoWidth: videoData?.originalVideoWidth ?? null,
        referenceVideoHeight: videoData?.originalVideoHeight ?? null,
        trackX: objectTracker.trackX,
        trackY: objectTracker.trackY,
        trackRadius: objectTracker.trackRadius,
        searchRadius: objectTracker.searchRadius,
        brightnessThreshold: objectTracker.brightnessThreshold,
        trackingColor: "#" + objectTracker.trackingColor.getHexString(),
        colorDistance: objectTracker.colorDistance,
        useMask: objectTracker.useMask,
        featureSize: objectTracker.featureSize,
        smoothingFrames: objectTracker.smoothingFrames,
        trackingMethod: objectTracker.trackingMethod,
        // Motion (Background) settings. trackingMethod is saved, so without
        // these a sitch saved with this method reopens using it with different
        // parameters — the track would not reproduce.
        motionPolarity: objectTracker.motionPolarity,
        motionGap: objectTracker.motionGap,
        motionSamples: objectTracker.motionSamples,
        motionSlack: objectTracker.motionSlack,
        motionThreshold: objectTracker.motionThreshold,
        showMaxKeyframes: objectTracker.showMaxKeyframes,
        editHeadOnly: objectTracker.editHeadOnly,
        trackedPositions: Array.from(objectTracker.trackedPositions.entries()),
        // The frames where the object was not found are not saved: they are
        // the same as frames that were never tracked (an old save's list is ignored).
        // Sections where the object cannot be seen, as [first, last] frames.
        hiddenSpans: serializeHiddenSpans(objectTracker.hiddenSpans),
        // The points those sections cover, as [frame, point, user]: Visible
        // From Here brings them back after a reload too.
        hiddenPoints: Array.from(objectTracker.trackedPositions.coveredPoints,
            ([frame, kept]) => [frame, kept.point, kept.user ? 1 : 0]),
        // Which frames were placed manually (vs auto-tracked) — drives the
        // keyframe overlay (magenta circles) and the "delete keyframe under
        // cursor" hit-test.
        manualKeyframes: Array.from(objectTracker.manualKeyframes),
        stabilizationEnabled: videoData?.stabilizationEnabled ?? false,
        stabilizationDirectOffset: videoData?.stabilizationDirectOffset ?? false,
        stabilizeCenters: videoData?.stabilizeCenters ?? true,
    };
}

export async function deserializeAutoTracking(data) {
    if (!data) return;

    const videoView = NodeMan.get("video", false);
    if (!videoView) return;

    // Tracker positions, stabilization data, and stabilization reference point
    // all live in the source video's *original* coordinate space (referenced to
    // videoData.originalVideoWidth × originalVideoHeight). Boundary code scales
    // to the actual decoded image dimensions only where pixels are touched
    // (renderOverlay, getStabilizedImage, tracking algorithms). This keeps
    // saves immune to the videoMaxSize quality preset and avoids the load-time
    // race where videoData.videoWidth reads as the pre-resize value.
    const videoData = videoView.videoData;
    if (!videoData) return;

    resetObjectTracking();
    const tracks = Array.isArray(data.tracks) && data.tracks.length ? data.tracks : [data];
    for (const saved of tracks) {
        const tracker = createPointTracker(videoView, saved);
        restorePointTracker(tracker, saved, videoData);
    }
    nextTrackId = Math.max(Number(data.nextTrackId) || 1, ...pointTracks.map(track =>
        (Number(track.trackId.replace(/^track/, '')) || 0) + 1));
    objectTracker = pointTracks.find(track => track.trackId === data.activeTrackId) ?? pointTracks[0];
    for (const tracker of pointTracks) if (tracker.restoreEnabled) tracker.enable();
    if (data.stabilizationEnabled) {
        applyTrackStabilization(videoData, data.stabilizeCenters ?? true, data.stabilizationDirectOffset ?? false);
    }
    refreshPointTrackList();
    syncTrackControls();
    if (objectTracker.enabled) objectTracker.updateSliderStatus();
}

function restorePointTracker(objectTracker, data, videoData) {
    objectTracker.restoreEnabled = data.enabled ?? true;
    // Restore tracker state (positions stored in original-video coords)
    objectTracker.trackX = data.trackX ?? 0;
    objectTracker.trackY = data.trackY ?? 0;
    // The restored position has to survive a createOverlay() that happens later:
    // a track loaded disabled does not build its overlay until the user first
    // enables it, by which point the track may even have been cleared.
    if (data.trackX !== undefined) {
        objectTracker.trackPositionSet = true;
    }
    objectTracker.trackRadius = data.trackRadius ?? 30;
    objectTracker.searchRadius = data.searchRadius ?? 50;
    objectTracker.brightnessThreshold = data.brightnessThreshold ?? 128;
    // Like every setting here, a value the save lacks gets the default, never the
    // menu's pending one: a save loads the same whatever was set before it.
    objectTracker.trackingColor = new Color(data.trackingColor ?? 0xff0000);
    objectTracker.colorDistance = data.colorDistance ?? 80;
    objectTracker.useMask = data.useMask ?? true;
    objectTracker.featureSize = data.featureSize ?? 4;
    objectTracker.smoothingFrames = normalizeTrackSmoothing(data.smoothingFrames);
    objectTracker.showMaxKeyframes = data.showMaxKeyframes ?? 20;
    objectTracker.editHeadOnly = data.editHeadOnly ?? false;
    objectTracker.motionPolarity = data.motionPolarity ?? 'both';
    objectTracker.motionGap = data.motionGap ?? 3;
    objectTracker.motionSamples = data.motionSamples ?? 8;
    objectTracker.motionSlack = data.motionSlack ?? 0;
    objectTracker.motionThreshold = data.motionThreshold ?? 6;
    // Legacy migration: pre-2.50.7 saves used separate centerOnBright/Dark
    // checkboxes. Map them onto the unified trackingMethod dropdown.
    if (data.trackingMethod) {
        objectTracker.trackingMethod = data.trackingMethod;
    } else if (data.centerOnBright) {
        objectTracker.trackingMethod = 'centerOnBright';
    } else if (data.centerOnDark) {
        objectTracker.trackingMethod = 'centerOnDark';
    } else {
        objectTracker.trackingMethod = 'template';
    }

    if (data.trackedPositions) {
        objectTracker.trackedPositions = new Map(
            data.trackedPositions.map(([f, p]) => [f, {x: p.x, y: p.y,
                ...(p.estimated ? {estimated: p.estimated} : {})}])
        );
    }
    objectTracker.trackedPositions.unmeasuredFrames?.clear();
    objectTracker.manualKeyframes = new Set(data.manualKeyframes ?? []);
    objectTracker.setHiddenSpans(data.hiddenSpans ?? []);
    for (const [frame, p, user] of data.hiddenPoints ?? []) {
        if (!objectTracker.isHiddenFrame(frame)) continue;
        objectTracker.trackedPositions.setCovered(frame, {point: {x: p.x, y: p.y,
            ...(p.estimated ? {estimated: p.estimated} : {})}, user: !!user});
    }

    // Tracker tracks the original video size for the "video changed?" check
    const origW = videoData.originalVideoWidth || videoData.videoWidth || 0;
    const origH = videoData.originalVideoHeight || videoData.videoHeight || 0;
    objectTracker.lastVideoWidth = origW;
    objectTracker.lastVideoHeight = origH;

    setRenderOne(true);
}

// Stabilize videoData on the track, from the track's first frame.
function applyTrackStabilization(videoData, stabilizeCenters, directOffset) {
    if (!objectTracker?.trackedPositions.size) return;
    const outputPositions = objectTracker.getOutputPositions();
    const referencePoint = outputPositions.get(minOf(outputPositions.keys()));
    if (!referencePoint) return;
    videoData.stabilizeCenters = stabilizeCenters;
    videoData.setStabilizationData(outputPositions, referencePoint, directOffset);
    videoData.setStabilizationEnabled(true);
    if (stabilizeToggleMenuItem) {
        stabilizeToggleMenuItem.name(t("tracking.stabilizeToggle.disableLabel"));
    }
}

// VFR Fix (VFRTimeline.js): move the track to the new frame numbers, in the live tracker
// and in the saved copy (Sit.autoTracking) that the video view loads again once the
// video has arrived. Stabilization lives on the video data, so it is rebuilt there.
registerFrameRemap("pointTracking", (remap, {from, to}) => {
    const saved = Sit.autoTracking;
    for (const track of saved ? [saved, ...(saved.tracks ?? [])] : []) {
        if (Array.isArray(track.trackedPositions)) track.trackedPositions = [...remapFrameEntries(track.trackedPositions, remap)];
        if (Array.isArray(track.manualKeyframes)) track.manualKeyframes = track.manualKeyframes.map(remap);
        if (Array.isArray(track.hiddenSpans)) track.hiddenSpans = track.hiddenSpans.map(([start, end]) => [remap(start), remap(end)]);
        if (Array.isArray(track.hiddenPoints)) track.hiddenPoints = track.hiddenPoints.map(([frame, p, user]) => [remap(frame), p, user]);
    }
    for (const tracker of pointTracks) {
        const positions = remapFrameEntries(tracker.trackedPositions, remap);
        positions.unmeasuredFrames = new Set([...(tracker.trackedPositions.unmeasuredFrames ?? [])].map(remap));
        const hidden = tracker.hiddenSpans.map(({start, end}) => ({start: remap(start), end: remap(end)}));
        const covered = [...tracker.trackedPositions.coveredPoints].map(([frame, kept]) => [remap(frame), kept]);
        tracker.trackedPositions = positions;
        tracker.manualKeyframes = new Set([...tracker.manualKeyframes].map(remap));
        tracker.setHiddenSpans(hidden);
        for (const [frame, kept] of covered) tracker.trackedPositions.setCovered(frame, kept);
        if (Number.isFinite(tracker.lastTrackedFrame)) tracker.lastTrackedFrame = remap(tracker.lastTrackedFrame);
        tracker.resetMotionHistory();
        tracker.updateSliderStatus();
    }
    if (from?.stabilizationEnabled && to && to !== from) {
        applyTrackStabilization(to, from.stabilizeCenters ?? true, from.stabilizationDirectOffset ?? false);
        // A VFR Fix wrapper draws its own stabilization over its source's picture, so the
        // stabilization must not stay on as well on the video it moved from.
        if (to.stabilizationEnabled) from.setStabilizationEnabled(false);
    }
});
