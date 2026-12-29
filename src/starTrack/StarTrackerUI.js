import {canUseSharedStarLabels} from "./StarChartPolicy";
import {yieldToBrowser} from "../YieldToBrowser";
import {makeSkyPhotoPlate} from "./SkyPhotoPlate";
import {activeSkyPhoto, disposeSkyPhoto} from "../SkyPhotoRegistration";
import {findNightView} from "./StarNightView";
import {findTemplateNightView, identifiedStarDirections, solvedFieldDirections} from "./StarTemplateView";
import {applyTemplateInference, templateConstraints, templateOptions} from "../TemplateOptions";
import {dismissTemplateIntro} from "../SitchTemplateInstructions";
import {withInitialCameraPlacement} from "../InitialCameraPosition";
import {Vector3} from "three";
import {registerSurfaceInteraction} from "../SurfaceInteraction";
import {getInteractionRouter} from "../InteractionRouter";
import {starHitsAt} from "./StarOverlayPick";
import {showViewMessage} from "../ViewMessage";
import {commandModifier} from "../GestureActions";
import {addVideoAnalysisResolutionMenu, beginVideoAnalysis} from '../VideoAnalysisResolution';
// Star Tracker: the app-facing layer over the pure Star Track pipeline.
//
// Everything the analysis actually does lives in StarDetect / StarMatch / StarSolve, which are
// pure and testable. This module owns only the parts that need the running app: reading decoded
// video frames, the menu, and the overlay drawn on the video view.
//
// The menu lives under Video, alongside the other motion-analysis tools.

import {FileManager, GlobalDateTimeNode, Globals, guiMenus, NodeMan, Sit, setRenderOne, UndoManager} from "../Globals";
import {getECEFToEQJMatrix, getStarDirectionECEF} from "../CelestialMath";
import {CNodeController} from "../nodes/CNodeController";
import {CNodeArray} from "../nodes/CNodeArray";
import {isLocal, SITREC_APP} from "../configUtils";
import {ECEFToLLAVD_radii, LLAToECEFVD} from "../LLA-ECEF-ENU";
import * as Astronomy from "astronomy-engine";
import {CVideoImageData} from "../CVideoImageData";
import {detectionMaskFromAlpha} from "./StarMask";
import {combineForegroundMask, detectFrameSources, foregroundMaskForFrame, ForegroundMaskSequence} from "./StarForegroundMask";
import {applyQuadTreeGroundMask} from "../SkyMaskTool";
import {applyAffine, invertAffine, viewStabilizationMatrix, viewVideoFrame} from "../CVideoData";
import {registerFrameRemap} from "../VFRTimeline";
import {par} from "../par";
import {clipFrameAt, clipTiming} from "../VideoTiming";
import {abFrameRange} from "../TraverseAnalysisData";
import {hideProgress, initProgress, updateProgress} from "../CProgressIndicator";

import {STAR_DETECT_DEFAULTS, calibrateDetection, chooseDetectionSigma,
    rejectReason} from "./StarDetect";
import {applyTransform, invertTransform, stabilizingMaps} from "./StarMatch";
import {TRIPLE_DEFAULTS} from "./StarTriples";
import {assessBrightTripleIdentification, minimumIdentifyObservations,
    unconfirmedIdentificationStatus} from "./StarIdentificationPolicy";
import {identifyBrightTriplesOffThread} from "./StarTriplesOffThread";
import {STAR_SOLVE_DEFAULTS} from "./StarSolve";
import {solveAfterDetectionOffThread} from "./StarSolveOffThread";
import {STAR_CLUSTER_DEFAULTS, groupMovingClusters} from "./StarCluster";
import {calibrateLens} from "./StarCalibrate";
import {
    attachRays, classifyTracksSpherical, gnomonicChart, statesFromChain2D,
    refineFixedAxisSpherical, tangentBasis,
} from "./StarSolveSphere";
import {refineGlobalSphericalAsync} from "./StarSphereSolvePool";
import {detectInPool, detectWorkersAvailable, ensureDetectPool, terminateDetectWorkers}
    from "./StarDetectPool";
import {framePixelToFrame, frameToRef, makeFrameState, refToFrame, qConj, qMul, qRotate} from "./StarSphere";
import {LENS_PRESETS, lensFOV, lensFromVFOV, lensMaxRho, lensTheta, lensToRay, rayToPixel, serializeLens}
    from "../CameraLens";
import {applyFisheyeState, clampFisheyeFov, fisheye, fisheyeStarLens} from "../FisheyeProjection";
import {fitLensToCatalog, matchCatalogToPixels, matchDirsToPixels, rankLensTypes} from "./StarLensFromCatalog";
import {extractStarTrails} from "./StarTrails";
import {MANUAL_FIT_MIN_POINTS, PLANET_LABELS, brightNamedStars, fitManualPlate, resolveSkyLabel}
    from "./StarManualFit";
import {applyRefractionToDirection, refractionOptsFromUniforms} from "../atmosphere/refraction";
import {
    STAR_IDENTIFY_DEFAULTS,
    buildQuadIndex,
    certifySolve,
    chartSpansBeyondFrame,
    parseStarCatalog,
    parseStarNames,
    raDecToVec,
    scalePriorFromFov,
    solveField,
    solveFieldBrightFirst,
    solveFieldWindowed,
    vecToRaDec,
    windowVfovDegAt,
} from "./StarIdentify";

let folder = null;
let overlay = null;
let overlayCtx = null;
let statusDismissButton = null;
let dismissedOverlayStatus = null;
let result = null;          // the last completed solve
let running = false;
const manualStar = {addOnTap: false};
let trackerHasWork = false;
let autoAnalysisTicket = 0;
let aborted = false;
// "Enough": stop scanning frames and solve what has already been measured. Deliberately NOT
// part of ctx.stale() - staleness means the run's answer is worthless and must be discarded,
// whereas this run's answer is simply drawn from a shorter clip than was asked for.
let enough = false;
// Live preview during the detect pass: the accepted detections of the frame just measured, in
// that run's analysed-video pixels, as {frame, sources, W, H}. Null whenever no run is scanning.
//
// Held separately from `result` rather than being folded into it, because at this point in a run
// nothing has been solved - there is no map, no classification and no magnitude tiering - and a
// re-analysis still has the PREVIOUS result sitting in `result`, describing a different pass.
let liveDetections = null;
// The best verified quads from the last identification, in reference-chart coordinates, as
// {points, mirrored, matched, nImage, fraction}. Kept AFTER the search finishes rather than
// cleared with it: on a good map identification takes under a tenth of a second, so anything
// shown only during the search is invisible - the evidence has to outlive the search to be worth
// drawing at all. Replaced when the next identify starts, and dropped with the solve on Clear.
let liveQuads = [];
// Kept by QUALITY, not recency: these persist, so they are a summary of what the solve found
// rather than a view of it working, and the five that explain the most of the field are the
// five worth leaving on screen.
const MAX_LIVE_QUADS = 5;
// Where detection's share of the progress bar ends and the camera-motion / star-map solve's
// begins. On a long clip the solve takes about as long as detection, so it needs a part of the
// bar that visibly moves; the lens and sky stages that follow start at 96%.
const DETECT_PROGRESS_END = 60;
// The solve stage currently running, for the stages that are ONE GLOBAL OPTIMISATION over the
// whole clip rather than a walk through frames. Those have no "frame N of M" to report - every
// frame is being solved at once - so what is shown instead is the thing each stage is actually
// computing: for the lens, where it currently believes the optical axis is; for the spherical
// solve, the residual it is minimising, falling per iteration.
//   {kind: "lens", principal, size, rms, within, pairs, focalPx, type, stage}
//   {kind: "sphere", title, iteration, iterations, phase, rms, history: number[]}
let liveStage = null;

/**
 * Record one spherical-refinement progress report for the overlay.
 *
 * The residual history is kept per PASS, not across the whole run: pass 2 re-solves on the stars
 * alone and starts from a different cost, so carrying pass 1's trace into it would draw a jump
 * that means nothing. A new title starts a new trace.
 */
function noteSphereProgress(title, p) {
    if (!params.showDuringAnalysis) return;
    const same = liveStage?.kind === "sphere" && liveStage.title === title;
    // The FIRST cost of this pass, kept so the display can show how far it has come. Per pass,
    // not per run: pass 2 re-solves on the stars alone and starts from a different cost, so
    // carrying pass 1's starting point into it would describe a distance never travelled.
    const first = same && Number.isFinite(liveStage.first) ? liveStage.first
        : (Number.isFinite(p.rms) ? p.rms : undefined);
    // Only the cost phase carries an rms; the phase notifications fire on entry, before the
    // iteration has produced one.
    liveStage = {kind: "sphere", title, iteration: p.iteration, iterations: p.iterations,
        phase: p.phase, first,
        rms: Number.isFinite(p.rms) ? p.rms : (same ? liveStage.rms : undefined),
        step: Number.isFinite(p.step) ? p.step : (same ? liveStage.step : undefined),
        tolerance: p.tolerance ?? (same ? liveStage.tolerance : undefined)};
    setRenderOne();
}
// Measured pixel-scale parameters from "Detect Star Size", applied to subsequent analyses.
// Null means the hand-tuned defaults, which were measured on the reference footage.
let calibration = null;
// The video the calibration was measured on. A same-sitch video swap (selectVideo) replaces
// videoData with no teardown, and a plate-scale measurement of one video says nothing about
// another - consumers drop the calibration when this no longer matches.
let calibrationVideoData = null;
let calibrationResolution = null;
let minAreaController = null;
let threshSigmaController = null;
// Whether params.minArea currently holds a MEASURED value rather than a user-chosen one - it
// must fall with the calibration it came from, or teardown leaves a half-calibrated set.
let minAreaCalibrated = false;
// Whether params.minArea was CHOSEN - hand-edited, or picked and verified by the adjustment
// optimizer - as opposed to measured or left at its default. Three states are needed, not two:
// an untouched default must still be calibrated by a chained Detect Star Size, a measured value
// may be re-measured freely, and a chosen one must survive until somebody asks for a measurement
// explicitly. Without this, pressing Optimize and then Star Tracker Analysis silently discarded the blob
// size the optimizer had just verified, and the analysis differed from the one it promised.
let minAreaChosen = false;
// Monotonic ticket for calibration runs: only the newest request may publish. Two clicks in
// quick succession race their decoder waits, and video-identity checks cannot see that - both
// requests belong to the same video, but the older result describes the wrong frame.
let calibrationRequest = 0;
// Whether a calibration is still awaiting its frame - so whoever CANCELS it can also clear the
// "measuring" status, which the cancelled request itself is no longer allowed to touch.
let calibrationPending = false;

const params = {
    autoMaskForeground: true,
    autoMaskVideo: false,
    // Detection
    threshSigma: STAR_DETECT_DEFAULTS.threshSigma,
    // Resolve threshSigma from the footage before each run (chooseDetectionSigma over a few
    // spread frames) instead of trusting the slider. Opt-in: the probe is a heuristic with
    // measured guards, not yet a default.
    autoSigma: false,
    minArea: STAR_DETECT_DEFAULTS.minArea,
    // Classification
    minObservations: STAR_SOLVE_DEFAULTS.minObservations,
    driftSignificance: STAR_SOLVE_DEFAULTS.driftSignificance,
    driftMinSigmas: STAR_SOLVE_DEFAULTS.driftMinSigmas,
    // Identify Bright Triples uses the planets and the stars brighter than this (StarTriples.js).
    // Magnitude 3 over the whole sky is about 180 objects and 255,000 triples in a 101 deg field:
    // about two seconds, in a worker.
    tripleMagLimit: 3.0,
    // On: only those above the horizon at the sitch's place and time. Off by default, so a wrong
    // place or time does not throw out the right objects; the planets are then where they are on
    // the date.
    tripleAboveHorizon: false,
    // Lens. On a wide-angle clip the 2D similarity sky model is biased at the frame edges - a
    // measured ~10-12 px on the reference clip, enough to report edge stars as movers. When this
    // is on, the lens is fitted from the star field and the classification is redone on the
    // sphere. The gate refuses to fit whenever the clip does not constrain a lens, so leaving it
    // on costs nothing on the narrow-field footage that was always fine.
    fitLens: true,
    lensStatus: "not run",
    // The camera did not move, turn or zoom: solve the whole clip's sky motion as ONE axis and
    // ONE rate (the Earth's) instead of an orientation per frame. Three unknowns for the clip
    // rather than three per frame, which is what makes a sparse, sub-pixel-per-frame allsky
    // timelapse solvable at all. Off by default: most footage is hand-held or panned.
    fixedCamera: false,
    // The video is ONE stacked timelapse image of star trails from a fixed camera. Detection
    // then finds the trails instead of points: their centre of rotation, and each trail's START
    // (a star's position when the stack began, at the In frame) and END (at the Out frame).
    // The starts are identified as stars; both ends then calibrate the lens and the camera's
    // fixed orientation. Only meaningful for a still image; implies a fixed camera.
    fromTimelapse: false,
    // Display. Each of these gates ONE thing on the overlay, so any of them can be turned off
    // without taking a neighbour with it: the star circles, the catalog names beside them and
    // the solver's quad lines are three independent layers over the same stars.
    showStars: true,
    showStarNames: true,
    // The Bayer and HIP-number fallback labels, gated separately from the proper names. Nearly
    // every match carries one and only a minority have a real name, so these are the bulk of the
    // label clutter - and they are what the completion fade drops to leave the names alone.
    showHipNumbers: true,
    showQuadLines: true,
    showMoving: true,
    showClusters: true,
    showRejected: false,
    showDuringAnalysis: true,
    useMask: true,
    // Analyse the frame the user is LOOKING at, not the raw decode. Levels, curves, sharpen,
    // blur and the rest of Video Adjustments are what the footage looks like on screen, so an
    // analysis of the raw frame can report stars the user cannot see, or miss ones they can.
    // On by default: with no adjustments set this is a no-op, and when they ARE set the
    // adjusted frame is the honest thing to measure.
    applyAdjustments: true,
    chartTracks: true,
    // Hand the look camera to the solve when it succeeds: "Star Track" selected for both the
    // heading and the FOV, so the rendered sky matches the footage's pointing and framing. As a
    // FLAG rather than a button because the sync is a state, not an event - clearing it has to
    // put the camera back where the user had it, which a button has no way to express.
    syncCameraToStars: true,
    // Retire the solver's working annotation by itself once it has succeeded: the quad lines,
    // then the circles shrinking into their stars while the names slide out to the offset the
    // night sky uses, then the catalog-number labels. What is left is what the user wanted all
    // along - named stars over their own footage - and it arrives without them hunting three
    // checkboxes to get there. Only on SUCCESS: a failed run's annotation is the evidence for
    // what went wrong and must stay on screen.
    fadeAtCompletion: true,
    status: "not run",
};

// ---------------------------------------------------------------------------------------------
// Star catalog, lazily
// ---------------------------------------------------------------------------------------------

// The catalog (2.5 MB) and names file are fetched only when Identify Stars is first pressed,
// and the quad index tiers are built only as the solve needs them - the same cached-promise
// shape EGM96Geoid uses, stable URLs so the browser's HTTP cache carries them across deploys.
const quadIndexes = [];
let catalogPromise = null;
let namesPromise = null;

// Both loaders follow the same discipline: the promise is ASSIGNED before the loader body can
// throw - an async function runs synchronously up to its first await, so a synchronous parse
// error in a "clear the cache" catch would fire before the assignment and then be overwritten
// by the rejected promise, poisoning every retry - and a failed load clears the cache BY
// IDENTITY, so it never clobbers a newer attempt.
function ensureStarCatalog() {
    if (catalogPromise) return catalogPromise;
    const p = (async () => {
        // A night-sky sitch has already fetched the catalog through FileManager; reuse those
        // bytes rather than downloading 2.5 MB again.
        let buffer = FileManager.get?.("BSC5", false);
        if (!buffer) {
            const resp = await fetch(SITREC_APP + "data/nightsky/sitrec_bsc_lite.bin");
            if (!resp.ok) throw new Error(`star catalog fetch failed: ${resp.status}`);
            buffer = await resp.arrayBuffer();
        }
        return parseStarCatalog(buffer);
    })();
    catalogPromise = p;
    p.catch(() => { if (catalogPromise === p) catalogPromise = null; });
    return p;
}

// Names are cached SEPARATELY from the catalog: they are an enrichment, so one failed attempt
// must neither fail the identification nor freeze "nameless" in as the permanent answer - the
// next Identify press simply tries the file again.
function ensureStarNames() {
    if (namesPromise) return namesPromise;
    const p = (async () => {
        let nameText = FileManager.get?.("IAUCSN", false);
        if (!nameText) {
            const resp = await fetch(SITREC_APP + "data/nightsky/IAU-CSN.txt");
            if (!resp.ok) throw new Error(`star names fetch failed: ${resp.status}`);
            nameText = await resp.text();
        }
        return parseStarNames(nameText);
    })();
    namesPromise = p;
    p.catch(() => { if (namesPromise === p) namesPromise = null; });
    return p;
}

async function ensureIdentifyData() {
    const catalog = await ensureStarCatalog();
    let names;
    try {
        names = await ensureStarNames();
    } catch (e) {
        names = new Map();      // nameless identifications are still identifications
    }
    return {catalog, names};
}

/**
 * Set the status readout and ask for a frame.
 *
 * The status has TWO displays with different refresh rules. The menu row polls itself (lil-gui
 * `.listen()`), so a bare assignment reaches it. The copy drawn on the video overlay exists
 * only on a RENDERED frame, and Sitrec renders on demand - so on a paused still, with no
 * candidates to draw and no playhead moving, nothing requests a frame and the overlay line
 * silently keeps whatever it last said. That is the exact failure the overlay line was added to
 * prevent, so every status written DURING a run goes through here.
 *
 * `setRenderOne` coalesces against an already-pending request, so calling this on every
 * progress beat costs a boolean test.
 */
function setStatus(text) {
    params.status = text;
    setRenderOne();
}

/** The video view node, or null when the sitch has no video. */
function videoView() {
    return NodeMan.exists("video") ? NodeMan.get("video") : null;
}

/**
 * The video's own frame index for a global playhead frame.
 *
 * The frame mapping comes from the SNAPSHOT, not from live state. A view locked to the In point
 * maps the global frame to a source frame by subtracting Sit.aFrame, and reading that live means
 * dragging the In marker mid-run silently re-bases the mapping part-way through - the first half
 * of the clip analysed at one offset and the second half at another.
 */
function sourceFrameOf(ctx, globalFrame) {
    return clipFrameAt(ctx.timing, globalFrame);
}

/**
 * The decoded image for a frame, waiting until the decoder has genuinely produced it.
 *
 * getImage() alone returns the nearest ALREADY-DECODED frame when the requested one is not ready,
 * so a not-yet-decoded frame silently masquerades as a duplicate of its predecessor - which the
 * matcher would read as the camera having stopped. Driving par.frame as well keeps the render loop
 * and this pass asking for the same frame, instead of the decoder thrashing between two.
 *
 * drivePlayhead=false decodes WITHOUT moving par.frame. The pipelined pass decodes ahead of the
 * frames it has finished measuring, and the playhead must stay on the finished frame the preview
 * is drawn for, not the decode frontier - the caller walks par.frame forward itself, keeping it
 * within the pipeline depth of the frontier so the render loop's cache window still covers both.
 */
async function frameImage(view, globalFrame, ctx, drivePlayhead = true) {
    const vd = view.videoData;
    if (drivePlayhead) par.frame = globalFrame;
    const f = sourceFrameOf(ctx, globalFrame);
    const cached = () => (typeof vd.isFrameCached === "function") ? vd.isFrameCached(f)
        : (typeof vd.isFrameLoaded === "function") ? vd.isFrameLoaded(f) : false;
    for (let tries = 0; tries < 10 && !cached(); tries++) {
        // Each wait can be six seconds, so ten of them is a minute of hanging on to `running`
        // after the sitch has already been replaced - during which Analyze silently does nothing.
        if (ctx.stale()) return null;
        if (vd.requestFrame) { try { vd.requestFrame(f); } catch (e) { /* request the GOP */ } }
        if (vd.waitForFrame) { try { await vd.waitForFrame(f, 6000); } catch (e) { /* ignore */ } }
    }
    if (!cached()) return null;
    return vd.getImage(f);
}

/**
 * Read one frame's RGBA pixels, or null. Shared by the analysis pass and the calibration.
 *
 * With ctx.applyAdjustments set, the pixels are the DISPLAYED frame rather than the raw decode.
 * The readback itself belongs to the video view, so that this and "Optimize For Star Tracking"
 * measure through one definition of "adjusted" rather than two that can drift apart.
 */
async function framePixels(view, globalFrame, ctx, drivePlayhead = true) {
    // Echo accumulates the PRECEDING frames, and getImage() purges outside a 30-frame window -
    // shorter than the 100 frames echo can be set to. renderCanvas widens that window by declaring
    // echoFramesNeeded, but only while the view is actually rendering, so the declaration is made
    // here too or a purged frame is silently skipped and the analysis measures a shorter echo than
    // the display shows. Declared BEFORE the decode below, which is what does the purging, and
    // only ever RAISED: lowering it would evict frames the video view still wants.
    if (ctx.applyAdjustments) {
        const wantEcho = view.in.echoMin?.value || view.in.echoMax?.value;
        const needed = wantEcho ? Math.round(view.in.echoFrames?.v0 ?? 10) : 0;
        if (needed > (view.videoData.echoFramesNeeded || 0)) view.videoData.echoFramesNeeded = needed;
    }

    const img = await frameImage(view, globalFrame, ctx, drivePlayhead);
    if (!img || !img.width) return null;
    // The SOURCE frame, matching what renderCanvas passes - the filter caches key on it, and a
    // global frame here would make an In-locked view re-filter every already-filtered frame.
    return view.getFramePixels(img, sourceFrameOf(ctx, globalFrame), !!ctx.applyAdjustments);
}

/**
 * The detection settings the analysis would run with right now, for a frame of W x H.
 *
 * Exported so "Optimize For Star Tracking" scores candidate adjustments with the SAME detector and
 * the SAME accept/reject policy the Star Tracker will later apply to them. Optimising against a
 * different threshold, blob gate or calibration would tune the picture for a detector that is never
 * going to look at it.
 */
export function starTrackerDetectOptions(W, H) {
    return {
        threshSigma: params.threshSigma,
        minArea: params.minArea,
        // The "too big to be a star" bound scales with sensor area, exactly as it does in the
        // analysis - the same expression, because a mismatch here is a silent disagreement about
        // which blobs count.
        maxArea: Math.round(STAR_DETECT_DEFAULTS.maxArea * Math.max(1, (W * H) / (1276 * 720))),
        ...(calibration ? {
            apertureRadius: calibration.apertureRadius,
            annulusInner: calibration.annulusInner,
            annulusOuter: calibration.annulusOuter,
        } : {}),
    };
}

/**
 * The video mask an analysis would apply right now, refreshed, or null when it would apply none.
 *
 * Exported for the same reason as starTrackerDetectOptions: scoring candidate adjustments against
 * detections the analysis is going to DISCARD tunes the picture for foliage and rooftops - exactly
 * the things the mask exists to keep out of the answer.
 */
export function starTrackerVideoMask() {
    const maskNode = params.useMask ? NodeMan.get("videoMask", false) : null;
    if (!maskNode || maskNode.maskEnabled === false) return null;
    if (maskNode?.maskCanvas) maskNode.updateMaskImageData();
    const view = videoView();
    if (view?.videoData && videoForegroundMaskEnabled(view) && !view.outsideClip(Math.round(par.frame))) {
        const frame = view.streamFrame(Math.round(par.frame));
        const image = view.videoData.getImage(frame);
        if (image?.width) {
            const px = view.getFramePixels(image, frame, !!params.applyAdjustments);
            if (px) {
                const mask = combineForegroundMask(foregroundMaskForFrame(px.data, px.W, px.H),
                    detectionMaskFromAlpha(maskNode.maskImageData, px.W, px.H), px.W, px.H);
                return {maskCanvas: {width: px.W, height: px.H}, isPointMasked: (x, y) =>
                    x >= 0 && y >= 0 && x < px.W && y < px.H && !!mask[Math.floor(y) * px.W + Math.floor(x)]};
            }
        }
    }
    return (maskNode?.maskCanvas && maskNode.maskImageData) ? maskNode : null;
}

/** Whether an analysis would measure the adjusted frame - reported by the adjustment optimizer. */
export function starTrackerAppliesAdjustments() {
    return !!params.applyAdjustments;
}

// The adjustment optimizer's menu builder, registered by StarAdjustOptimize at load.
//
// A registration hook rather than an import, because that module already imports THIS one for the
// detector settings, the mask and the identification score - importing it back would close a cycle,
// and the same shape is what CMotionAnalysisShared uses between its own two halves.
let starOptimizeMenuBuilder = null;

export function setStarOptimizeMenuBuilder(fn) {
    starOptimizeMenuBuilder = fn;
}

/**
 * Whether the detection threshold is re-derived from the footage before every analysis.
 *
 * The optimizer asks because a threshold it searched for would be overwritten by the next Full
 * Analysis, so with this on there is no point sweeping one - and every reason not to report one.
 */
export function starTrackerAutoSigma() {
    return !!params.autoSigma;
}

/**
 * The searchable detection tweaks, and a way to set them with the sliders following along.
 *
 * The snapshot carries minAreaCalibrated because that flag is the value's PROVENANCE - whether a
 * later Detect Star Size may overwrite it. Restoring a hand-edited minArea through a setter that
 * always marks it "measured" would quietly convert the user's own choice into something the app
 * feels free to discard, which is a strange thing for an Abort to do.
 */
export function getStarTrackerTweaks() {
    return {threshSigma: params.threshSigma, minArea: params.minArea,
        minAreaCalibrated, minAreaChosen};
}

export function setStarTrackerTweaks({threshSigma, minArea,
    minAreaCalibrated: calibrated, minAreaChosen: chosen}) {
    if (threshSigma !== undefined) {
        params.threshSigma = threshSigma;
        threshSigmaController?.updateDisplay();
    }
    if (minArea !== undefined) {
        params.minArea = minArea;
        // A searched value is a CHOICE, not a measurement: it was verified against the catalog,
        // and the chained Detect Star Size inside Star Tracker Analysis must leave it alone or the
        // analysis differs from the one the search just proved. A restore passes both flags back
        // and keeps whatever they were.
        minAreaCalibrated = calibrated ?? false;
        minAreaChosen = chosen ?? true;
        minAreaController?.updateDisplay();
    }
}

/**
 * Snapshot / restore the PUBLISHED analysis, for a tool that runs analyses of its own.
 *
 * The adjustment optimizer runs a dozen single-frame analyses to score candidates, and each one
 * replaces the result the overlay draws, the result Identify and Sync act on, and Globals'
 * published copy. Without this, pressing Optimize would silently demote a completed whole-clip
 * analysis to a one-frame one - and Abort, which promises the state you started with, could not
 * give it back.
 *
 * The camera is re-baked from the restored solve rather than left alone: a synced camera drives
 * from its bake, so restoring the result without the bake would leave the view pointing by one
 * analysis while the menu describes another.
 */
export function captureStarTrackerResult() {
    return {result, quads: liveQuads, status: params.status, foregroundPreview};
}

export function restoreStarTrackerResult(snapshot) {
    if (!snapshot) return;
    clearForegroundPreview();
    foregroundPreview = snapshot.foregroundPreview ?? null;
    if (foregroundPreview && NodeMan.get("videoMask", false) === foregroundPreview.node) {
        foregroundPreview.node.setFrameMaskProvider(foregroundPreview.provider);
    }
    result = snapshot.result;
    liveQuads = snapshot.quads ?? [];
    Globals.starTrackerResult = snapshot.result ?? undefined;
    params.status = snapshot.status;
    const ctrl = NodeMan.get("starTrackCameraController", false);
    if (ctrl?.poseTrack && snapshot.result?.identify && ctrl.bakeFrom(snapshot.result)) {
        attachStarTrackCamera(ctrl, false);
    }
    setRenderOne();
}

/**
 * Run the pipeline on the CURRENT frame alone and report how well the sky identified.
 *
 * This is the objective the tweak search optimises, and it is deliberately the END of the pipeline
 * rather than the middle of it. Measured on the reference still: adjustments tuned purely for
 * detection quality lifted usable detections from 16 to 47 and drove identification from 8 stars to
 * ZERO - the extra detections have no catalog counterpart, so they are clutter in the quad search
 * and the identifier's anti-chance guard correctly threw the whole solve out. Counting detections
 * cannot see that happen. Counting identified stars cannot miss it.
 *
 * Returns matched-star count, with a sub-integer tie-break favouring the tighter fit, or 0 when the
 * identification failed or refused.
 */
export async function scoreStarTrackerIdentification() {
    const analysis = await runStarTracker({singleFrame: true, quiet: true});
    if (!analysis) return {score: 0, matched: 0, rmsPx: 0};
    await identifyStars({scoring: true});
    const solved = analysis.identify?.solved;
    if (!solved || !solved.matches) return {score: 0, matched: 0, rmsPx: 0};
    const rmsPx = solved.rmsPx ?? 0;
    // The tie-break stays well under one match: a better fit breaks a tie, it never outvotes a
    // star. rms is a few pixels at worst, so 0.01x it cannot reach 1.
    return {score: solved.matches.length - 0.01 * rmsPx, matched: solved.matches.length, rmsPx};
}

/**
 * Drop the calibration when it was measured on a DIFFERENT video than the one about to use it.
 *
 * Both the measured parameter set and the measured minArea fall together, exactly as they do in
 * disposeStarTracker and for the same reason: keeping one without the other hands the analysis a
 * half-calibrated mismatch - default apertures against a blob gate measured at some other
 * plate scale. A hand-edited minArea is a preference, not a measurement, and stays.
 */
function dropCalibrationForOtherVideo(videoData) {
    if (!calibration || (calibrationVideoData === videoData
        && calibrationResolution === `${videoData.videoWidth}x${videoData.videoHeight}`)) return;
    calibration = null;
    calibrationVideoData = null;
    calibrationResolution = null;
    if (minAreaCalibrated) {
        params.minArea = STAR_DETECT_DEFAULTS.minArea;
        minAreaCalibrated = false;
        if (minAreaController) minAreaController.updateDisplay();
    }
    // A blob size chosen for the PREVIOUS video is not a choice about this one, so it stops
    // shielding itself from measurement. The value itself stays, exactly as a hand-set one does.
    minAreaChosen = false;
}

/**
 * Measure the star blobs on the CURRENT frame and adopt the pixel-scale parameters they imply.
 *
 * The hand-tuned defaults assume the reference footage's resolution, zoom and exposure; on
 * anything else the same constants are wrong in proportion to the blob size. One measured frame
 * fixes that - see calibrateDetection for what is derived and why.
 *
 * Returns whether the CONTEXT the caller clicked in still stands: false when the sitch or video
 * changed during the decode wait, a newer calibration superseded this one, or there was nothing
 * to run against - true otherwise, including when the measurement itself failed (a failed
 * calibration keeps the previous parameters precisely so analysis remains runnable, so it must
 * not read as "stop"). The chained Star Tracker Analysis button gates on this; a false
 * that went unchecked would let a click's analysis and camera sync land on a video the user
 * swapped in AFTER clicking.
 */
export async function detectStarSize(opts = {}) {
    dismissedOverlayStatus = null;
    trackerHasWork = true;
    const session = beginVideoAnalysis(videoView()?.videoData);
    try { return await detectStarSizeAtResolution(opts, session); }
    finally { session.end(); }
}

const autoMaskedStills = new WeakSet();
let foregroundPreview = null;

function clearForegroundPreview() {
    if (foregroundPreview && foregroundPreview.node.frameMaskProvider === foregroundPreview.provider) {
        foregroundPreview.node.setFrameMaskProvider(null);
    }
    foregroundPreview = null;
}

function videoForegroundMaskEnabled(view) {
    return params.autoMaskVideo && params.useMask && !(view.videoData instanceof CVideoImageData)
        && NodeMan.get("videoMask", false)?.maskEnabled !== false;
}

function startForegroundPreview(view, enabled) {
    clearForegroundPreview();
    const node = NodeMan.get("videoMask", false);
    if (!enabled || !node) return null;
    const videoData = view.videoData, sequence = new ForegroundMaskSequence();
    const provider = frame => {
        if (view.videoData !== videoData || !params.useMask || !params.autoMaskVideo) return null;
        if (view.outsideClip(Math.round(frame))) return null;
        const sourceFrame = view.streamFrame(Math.round(frame));
        return sequence.get(sourceFrame);
    };
    foregroundPreview = {node, provider};
    node.setFrameMaskProvider(provider);
    node.setShowMaskPreview(true);
    return sequence;
}

function prepareStillForegroundMask(view) {
    const data = view?.videoData;
    if (!params.autoMaskForeground || !params.useMask || !(data instanceof CVideoImageData)
        || autoMaskedStills.has(data)) return;
    const node = NodeMan.get("videoMask", false);
    if (!node || node.maskEnabled === false) return;
    // Restored data can still be decoding. A normal new-image import clears the
    // old mask through saveMask(), which advances maskRevision even when empty.
    if (node.maskData && !node.maskRevision) return;
    node.ensureMaskInitialized();
    node.updateMaskImageData();
    // An existing mask belongs to the user. Never regenerate over brush edits,
    // saved masks, or a deliberate clearing after the first automatic proposal.
    const pixels = node.maskImageData?.data;
    if (pixels) for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) return;
    const masked = applyQuadTreeGroundMask();
    if (masked.error) {
        console.warn("Star Tracker foreground mask:", masked.error);
        return;
    }
    autoMaskedStills.add(data);
    node.setShowMaskPreview(true);
}

function starMaskSnapshot() {
    const node = params.useMask ? NodeMan.get("videoMask", false) : null;
    if (!node?.maskCanvas || node.maskEnabled === false) return null;
    node.updateMaskImageData();
    const image = node.maskImageData;
    return image ? {width: image.width, height: image.height,
        data: new Uint8ClampedArray(image.data)} : null;
}

async function detectStarSizeAtResolution(opts, resolutionSession) {
    // opts.measure marks the button - an explicit "measure it for me", which overwrites the blob
    // size whatever its provenance. The Star Tracker Analysis chain calls this WITHOUT it, because there
    // the user asked to run an analysis with the settings they have, not to have one of them
    // silently re-derived.
    const measureRequested = !!opts.measure;
    const view = videoView();
    if (!view || !view.videoData || running) return false;
    const generation = Globals.loadGeneration;
    const videoData = view.videoData;
    // "Keeping previous calibration" below is only honest when the previous calibration
    // measured THIS video.
    dropCalibrationForOtherVideo(videoData);
    const ctx = {
        timing: clipTiming(view, Sit),
        applyAdjustments: !!params.applyAdjustments,
        stale: () => resolutionSession.cancelled || Globals.loadGeneration !== generation
            || videoView() !== view || view.videoData !== videoData,
    };
    const request = ++calibrationRequest;
    calibrationPending = true;
    try {
        params.status = "measuring current frame";
        if (view.outsideClip(Math.round(par.frame))) {
            params.status = "the video has no frame at this time";
            return true;
        }
        const px = await framePixels(view, Math.round(par.frame), ctx);
        // The decode wait can outlive the sitch, and it can also outlive a NEWER calibration
        // click on the same video. After it, nothing here may touch state unless this is still
        // both the current video and the current request.
        if (ctx.stale() || request !== calibrationRequest) return false;
        if (!px) { params.status = "no decoded frame to measure"; return true; }
        prepareStillForegroundMask(view);
        const maskImage = starMaskSnapshot();
        const autoVideoMask = videoForegroundMaskEnabled(view);
        const calibrationMask = pixels => combineForegroundMask(autoVideoMask
            ? foregroundMaskForFrame(pixels.data, pixels.W, pixels.H) : null,
        detectionMaskFromAlpha(maskImage, pixels.W, pixels.H), pixels.W, pixels.H);

        let autoNote = "";
        if (params.autoSigma) {
            // Resolve the threshold from the footage itself: probe up to three spread frames
            // of the analysed range and take the median recommendation. Several frames
            // because any single one can be atypical (a cloud, a person, a flare); the
            // median so one bad probe cannot drag the pick. When every probe refuses (too
            // few blobs to read a plateau from), the slider's value stands - refusing to
            // guess IS the sparse guard.
            const ab = abFrameRange(Sit.frames, 1);
            const [af, bf] = view.shownWindow(ab.frame0, ab.frame1) ?? [];
            const probes = af === undefined ? [] : [...new Set([af, Math.round((af + bf) / 2), bf])];
            const sigmas = [];
            // Each probe moves the playhead to decode its frame. Put it back on the
            // frame that was measured, which is the frame the user is looking at.
            const home = par.frame;
            try {
                for (const f of probes) {
                    const ppx = await framePixels(view, f, ctx);
                    if (ctx.stale() || request !== calibrationRequest) return false;
                    if (!ppx) continue;
                    const pick = chooseDetectionSigma(ppx.data, ppx.W, ppx.H,
                        {excludeMask: calibrationMask(ppx)});
                    if (pick.ok) sigmas.push(pick.sigma);
                }
            } finally {
                if (!ctx.stale() && probes.length) {
                    par.frame = home;
                    setRenderOne(true);
                }
            }
            if (sigmas.length) {
                sigmas.sort((x, y) => x - y);
                params.threshSigma = sigmas[sigmas.length >> 1];
                threshSigmaController?.updateDisplay?.();
                autoNote = `auto sigma ${params.threshSigma} (${sigmas.length} frames) - `;
            } else {
                autoNote = `auto sigma: unreadable frames, keeping ${params.threshSigma} - `;
            }
        }

        const cal = calibrateDetection(px.data, px.W, px.H, {threshSigma: params.threshSigma,
            excludeMask: calibrationMask(px)});
        if (!cal.ok) {
            // Keep whatever calibration exists. A failed measurement is not evidence the
            // previous one was wrong - and clearing it while params.minArea kept its measured
            // value would leave a half-calibrated, mismatched parameter set.
            params.status = `calibration failed: only ${cal.count} usable blobs on this frame`
                + (calibration ? "; keeping previous calibration" : "");
            return true;
        }
        calibration = cal;
        calibrationVideoData = videoData;
        calibrationResolution = `${videoData.videoWidth}x${videoData.videoHeight}`;
        // The apertures are always taken - they are pure measurement, and nothing chooses them.
        // The blob size is only taken when it is not somebody's deliberate choice, or when a
        // measurement was explicitly asked for.
        const takeMinArea = measureRequested || !minAreaChosen;
        if (takeMinArea) {
            params.minArea = cal.minArea;
            minAreaCalibrated = true;
            minAreaChosen = false;
            if (minAreaController) minAreaController.updateDisplay();
        }
        params.status = autoNote
            + `${cal.count} blobs, median ${cal.medianArea} px, r ~${cal.rPsf.toFixed(1)} px`
            + ` -> min area ${params.minArea}${takeMinArea ? "" : " (kept)"}`
            + `, aperture ${cal.apertureRadius}`;
        return true;
    } catch (e) {
        // The button fires this without awaiting it, so a throw anywhere above would otherwise
        // become an unhandled rejection with the status stuck at "measuring". Report it - but
        // only if this request still owns the status.
        if (request === calibrationRequest && !ctx.stale()) {
            params.status = `calibration failed: ${e?.message ?? e}`;
            // A throw with the context intact is a measurement failure like any other.
            return true;
        }
        return false;
    } finally {
        // EVERY exit clears the pending flag - stale returns and exceptions included - but
        // only while this is still the current request; a newer one owns the flag otherwise.
        if (request === calibrationRequest) calibrationPending = false;
    }
}

/**
 * Render the solved star map as a chart - just the stars, at their reference-frame positions,
 * sized by measured magnitude - and download it as a PNG.
 *
 * Positions come from the solved map, not from any single frame, so the chart shows each star
 * once, where it sits on the sky in frame-0 pixel coordinates, regardless of when it was
 * visible. Disk size follows the measured instrumental magnitude with the convention every
 * printed chart uses - radius shrinking linearly with magnitude - so relative brightness reads
 * correctly at a glance even though an instrumental scale has no absolute zero point. Movers,
 * artifacts and rejected tracks are exactly what a star chart leaves out.
 */
export function makeStarChart() {
    if (!result) {
        params.status = "no analysis to chart - run Analyze first";
        return;
    }
    const stars = result.solved.classified.filter((c) =>
        c.klass === "star" && c.position && Number.isFinite(c.magnitude));
    if (!stars.length) {
        params.status = "no stars to chart";
        return;
    }

    // The moving objects' tracks, drawn as paths across the same reference frame the stars
    // live in - a chart of what moved against what stayed. Off by a toggle for a stars-only
    // chart.
    const trackPaths = [];
    if (params.chartTracks) {
        for (const c of result.solved.classified) {
            if (c.klass !== "moving") continue;
            const t = result.solved.tracks[c.index];
            const pts = t.obs.filter((o) => Number.isFinite(o.rx)).map((o) => [o.rx, o.ry]);
            if (pts.length >= 2) trackPaths.push({pts, kind: "moving"});
        }
        for (const cl of result.clusters || []) {
            const pts = [];
            for (let f = cl.first; f <= cl.last; f += 2) pts.push(cl.at(f));
            // The stride skips the final frame on odd spans, and the arrowhead marks the
            // path's END - it must sit at the actual endpoint.
            if (pts.length && (cl.last - cl.first) % 2 !== 0) pts.push(cl.at(cl.last));
            if (pts.length >= 2) trackPaths.push({pts, kind: "cluster"});
        }
    }

    // Plain loops, not Math.min(...spread): a long clip's tracks contribute thousands of
    // points, and spreading them into an argument list overflows it.
    const MARGIN = 50;
    let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;
    const grow = (x, y) => {
        if (x < bMinX) bMinX = x;
        if (x > bMaxX) bMaxX = x;
        if (y < bMinY) bMinY = y;
        if (y > bMaxY) bMaxY = y;
    };
    for (const c of stars) grow(c.position[0], c.position[1]);
    for (const tp of trackPaths) for (const [x, y] of tp.pts) grow(x, y);
    const x0 = Math.floor(bMinX) - MARGIN;
    const y0 = Math.floor(bMinY) - MARGIN;
    const fullW = Math.ceil(bMaxX) + MARGIN - x0;
    const fullH = Math.ceil(bMaxY) + MARGIN - y0;
    // The map's bounding box grows with the pan, without limit - a long clip can sweep the
    // reference frame across many thousands of pixels, and asking the browser for a canvas
    // that size gets an allocation failure or a freeze, not a PNG. Scale to fit a safe
    // dimension; positions and disk sizes scale together, so the chart is simply smaller.
    const MAX_DIM = 4096;
    const scale = Math.min(1, MAX_DIM / Math.max(fullW, fullH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(fullW * scale));
    canvas.height = Math.max(1, Math.round(fullH * scale));
    const g = canvas.getContext("2d");
    if (!g) {
        params.status = "star chart failed: no canvas context";
        return;
    }
    g.fillStyle = "#000";
    g.fillRect(0, 0, canvas.width, canvas.height);

    let magMin = Infinity, magMax = -Infinity;
    for (const c of stars) {
        if (c.magnitude < magMin) magMin = c.magnitude;
        if (c.magnitude > magMax) magMax = c.magnitude;
    }
    for (const c of stars) {
        const t = magMax > magMin ? (magMax - c.magnitude) / (magMax - magMin) : 0.5;
        const r = (1.4 + t * 6.6) * Math.max(scale, 0.35);
        const px = (c.position[0] - x0) * scale, py = (c.position[1] - y0) * scale;
        // A soft halo around a solid core, so bright stars read as bright rather than merely
        // large - the closest a clean chart gets to how they look on the footage.
        const halo = g.createRadialGradient(px, py, r * 0.5, px, py, r * 2.2);
        halo.addColorStop(0, "rgba(255,255,255,0.9)");
        halo.addColorStop(0.5, "rgba(255,255,255,0.25)");
        halo.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = halo;
        g.beginPath();
        g.arc(px, py, r * 2.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(px, py, r, 0, Math.PI * 2);
        g.fill();

        // When the field has been identified, the chart says which star is which - proper
        // names a touch larger and in white, fallback designations quiet grey.
        if (result.identify) {
            const id = result.identify.identified.get(c.index);
            if (id) {
                const base = Math.max(10, Math.round(11 * Math.max(scale, 0.35)));
                g.fillStyle = id.named ? "#fff" : "#8a8f96";
                g.font = `${id.named ? base + 1 : base}px sans-serif`;
                g.fillText(id.label, px + r + 4 * scale + 3, py + 4);
            }
        }
    }

    // Object tracks: a path with an arrowhead at its final position, so direction reads at a
    // glance. Movers solid red, cluster ensembles dashed orange - the overlay's colour code.
    for (const tp of trackPaths) {
        const pts = tp.pts.map(([x, y]) => [(x - x0) * scale, (y - y0) * scale]);
        g.strokeStyle = tp.kind === "moving" ? "#ff2a2a" : "#ff9500";
        g.lineWidth = Math.max(1, 1.5 * scale);
        g.setLineDash(tp.kind === "cluster" ? [6, 4] : []);
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.stroke();
        g.setLineDash([]);
        const [ex, ey] = pts[pts.length - 1];
        const [px1, py1] = pts[Math.max(0, pts.length - 2)];
        const ang = Math.atan2(ey - py1, ex - px1);
        const ah = Math.max(5, 8 * scale);
        g.beginPath();
        g.moveTo(ex, ey);
        g.lineTo(ex - ah * Math.cos(ang - 0.4), ey - ah * Math.sin(ang - 0.4));
        g.moveTo(ex, ey);
        g.lineTo(ex - ah * Math.cos(ang + 0.4), ey - ah * Math.sin(ang + 0.4));
        g.stroke();
    }

    canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "star-chart.png";
        a.click();
        // Give the browser time to start the download before the URL goes away.
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }, "image/png");
    params.status = `star chart: ${stars.length} stars`;
}

// ---------------------------------------------------------------------------------------------
// Identification on the sphere: a gnomonic chart of the solved map
// ---------------------------------------------------------------------------------------------
//
// The identifier works on a flat chart - quads hashed with a planar-similarity code, verified
// against a gnomonic projection of the catalog - and on a normal clip the 2D reference chart is
// close enough to one. Through a KNOWN fisheye it is not: a 160-degree field has no plane, and
// the 2D chain that built that chart is wrong by tens of pixels across it. So when the lens came
// from the Fisheye render, the settled star DIRECTIONS are projected gnomonically about the
// camera's own axis, keeping only the central field a tangent plane can carry (the gnomonic
// scale is 1/cos^2(theta): 2x at 45 deg, 4x at 60), and that chart is what gets identified. The
// chart's scale is chosen so it is the size of the video frame, which keeps the identifier's
// pixel tolerances (fractions of the field width) at their tuned meaning.

const SPHERE_CHART_MAX_THETA_DEG = 35;
// A hand-matched render lens is right to a few percent, not to the identifier's usual half a
// percent of the field: the sphere solve does not care (each star's direction is free), the
// plate verification does. So the sphere chart is verified at a wider pixel tolerance; the
// identifier's chance gate still scales with the catalog density inside it.
const SPHERE_CHART_VERIFY_FRACTION = 0.012;

/** Direction -> chart pixel. Null past the chart's usable field. */
function sphereChartProject(chart, d) {
    const {centre, e1, e2, focalPx, offset, cosMax} = chart;
    const z = d[0] * centre[0] + d[1] * centre[1] + d[2] * centre[2];
    if (!(z > cosMax)) return null;
    const a = d[0] * e1[0] + d[1] * e1[1] + d[2] * e1[2];
    const b = d[0] * e2[0] + d[1] * e2[1] + d[2] * e2[2];
    return [focalPx * a / z + offset, focalPx * b / z + offset];
}

/** Chart pixel -> unit direction (the inverse of sphereChartProject). */
function sphereChartUnproject(chart, x, y) {
    const {centre, e1, e2, focalPx, offset} = chart;
    const a = (x - offset) / focalPx, b = (y - offset) / focalPx;
    const v = [
        centre[0] + a * e1[0] + b * e2[0],
        centre[1] + a * e1[1] + b * e2[1],
        centre[2] + a * e1[2] + b * e2[2],
    ];
    const n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
}

/**
 * The identify input for a known-lens run: stars charted from the sphere, or null when this run
 * is not one (the 2D chart path stands). Verdicts here are the SPHERE's (`klass`), not the 2D
 * ones the normal path deliberately keeps - on a fisheye the 2D verdicts are the wrong ones.
 */
function sphereIdentifyChart(r, minIdentifyObs) {
    const li = r?.lensInfo;
    if (!li?.lens || !(li.lens.source === "fisheye" || li.timelapse) || !li.states) return null;
    // The camera's own axis in the reference frame - the gauge pins frame f0 to the identity,
    // so this is simply +z; read through the lens anyway so a gauge change cannot silently
    // move it.
    const size = [r.videoW, r.videoH];
    const f0 = li.states.findIndex((st) => st);
    if (f0 < 0) return null;
    const centre = frameToRef(li.states[f0], li.lens, li.lens.principal[0], li.lens.principal[1], size)
        ?? [0, 0, 1];
    const {e1, e2} = tangentBasis(centre);
    const focalPx = r.videoW / 2 / Math.tan(SPHERE_CHART_MAX_THETA_DEG * Math.PI / 180);
    const chart = {centre, e1, e2, focalPx, offset: r.videoW / 2,
        cosMax: Math.cos(SPHERE_CHART_MAX_THETA_DEG * Math.PI / 180)};
    const stars = [];
    for (const c of r.solved.classified) {
        if (c.klass !== "star" || !Number.isFinite(c.magnitude)) continue;
        if (c.n < minIdentifyObs || r.disabledStars?.has(c.index)) continue;
        const track = r.solved.tracks[c.index];
        const p = track?.ref ? sphereChartProject(chart, track.ref) : null;
        if (!p) continue;
        stars.push({x: p[0], y: p[1], mag: c.magnitude, index: c.index,
            obsF: track.obs.map((o) => o.f), ...pointSourceStats(track)});
    }
    return {chart, stars, fovDeg: 2 * SPHERE_CHART_MAX_THETA_DEG};
}

/**
 * The camera pose for a sphere-charted identification: the optical axis and the camera's UP
 * through this frame's solved orientation, onto the chart, and through the plate solution to
 * the sky. Up is the render's roll undone - the lens carries no roll, the solved orientation
 * absorbed it, and the camera the sync drives will have the render put it back.
 */
function sphereChartPose(r, globalFrame) {
    const id = r.identify, li = r.lensInfo;
    const states = li?.states;
    if (!states || !id?.chart) return null;
    const i = Math.max(0, Math.min(states.length - 1, Math.round(globalFrame) - r.frame0));
    let st = states[i];
    if (!st) {
        // Hold the nearest solved frame, as the 2D path holds its nearest transform.
        for (let d = 1; d < states.length && !st; d++) st = states[i - d] ?? states[i + d];
        if (!st) return null;
    }
    const size = [r.videoW, r.videoH];
    const [px, py] = li.lens.principal;
    const up = Math.max(50, r.videoH * 0.1);
    const roll = (li.rollDeg ?? 0) * Math.PI / 180;
    // Camera-up appears on screen rotated by the render's roll (positive = counterclockwise),
    // so in pixel coordinates (y down) it is the (-sin, -cos) direction from the axis.
    const centreDir = frameToRef(st, li.lens, px, py, size);
    const aboveDir = frameToRef(st, li.lens, px - up * Math.sin(roll), py - up * Math.cos(roll), size);
    if (!centreDir || !aboveDir) return null;
    const c = sphereChartProject(id.chart, centreDir);
    const a = sphereChartProject(id.chart, aboveDir);
    if (!c || !a) return null;
    return {centre: id.solved.refToSky(c[0], c[1]), above: id.solved.refToSky(a[0], a[1])};
}

/**
 * Calibrate the render's fisheye lens from the identified stars.
 *
 * Starts from the identifier's matches (bright stars inside the sphere chart's central field),
 * fits focal + principal + orientation for the user's projection type, then projects the whole
 * verification catalog through that model and matches it to EVERY star track's frame-f0 pixel -
 * which reaches the rim, where the lens curve is actually decided - and refits, twice, with a
 * tightening gate. The other projections are scored on the final set so the Lens field can say
 * whether the chosen one is the footage's.
 *
 * Returns null when there is nothing to fit from; the sphere-chart pose then stands.
 */
function fitFisheyeLensFromCatalog(r, catalog, solved, stars) {
    const li = r.lensInfo;
    const states = li?.states;
    if (!li?.lens || !states) return null;
    const f0 = states.findIndex((st) => st);
    if (f0 < 0) return null;
    const size = [r.videoW, r.videoH];
    const pixelAt = (track) => {
        const o = track?.obs?.find((ob) => ob.f === f0);
        return o ? [o.x, o.y] : null;
    };
    const D2R = Math.PI / 180;
    const corr = [];
    for (const m of solved.matches) {
        const px = pixelAt(r.solved.tracks[stars[m.image]?.index]);
        if (!px) continue;
        corr.push({px, dir: raDecToVec(m.raDeg * D2R, m.decDeg * D2R)});
    }
    const opts = {type: li.lens.type, seedLens: li.lens};
    let fit = fitLensToCatalog(corr, size, opts);
    if (!fit) {
        console.log(`[StarTrack] catalog lens fit: not enough correspondences (${corr.length})`);
        return null;
    }
    // Widen to the whole frame: every sphere-verdict star's f0 pixel against the catalog
    // projected through the current model.
    const pixels = [];
    for (const c of r.solved.classified) {
        if (c.klass !== "star") continue;
        const px = pixelAt(r.solved.tracks[c.index]);
        if (px) pixels.push({px, index: c.index});
    }
    let matched = corr;
    for (const tol of [8, 5]) {
        const m = matchCatalogToPixels(fit.lens, fit.q, catalog, pixels, size,
            STAR_IDENTIFY_DEFAULTS.verifyMagLimit, tol);
        if (m.length < corr.length) break;
        const next = fitLensToCatalog(m, size, {...opts, seedLens: fit.lens, seedQ: fit.q});
        if (!next) break;
        fit = next; matched = m;
    }
    const ranked = rankLensTypes(matched, size, fit.lens, fit.q);
    const L = fit.lens;
    console.log(`[StarTrack] catalog lens fit (${L.type}): f ${L.focalPx.toFixed(1)} px `
        + `(render ${li.lens.focalPx.toFixed(1)}), principal (${L.principal[0].toFixed(1)}, `
        + `${L.principal[1].toFixed(1)}) (render ${li.lens.principal[0].toFixed(1)}, `
        + `${li.lens.principal[1].toFixed(1)}), rms ${fit.rms.toFixed(2)} px over ${fit.inliers}/${fit.n} `
        + `stars (${corr.length} from identify); projections: `
        + ranked.map((k) => `${k.type} ${k.rms.toFixed(2)}`).join(", "));
    const best = ranked[0];
    params.lensStatus += `; catalog fit f ${L.focalPx.toFixed(0)} px, rms ${fit.rms.toFixed(2)} px `
        + `over ${fit.inliers} stars`
        + (best && best.type !== L.type && best.rms < fit.rms * 0.7
            ? ` (${LENS_PRESETS[best.type].label} fits better: ${best.rms.toFixed(2)} px)` : "");
    return {lens: L, q: fit.q, rms: fit.rms, inliers: fit.inliers, n: fit.n, f0, ranked,
        fromIdentify: corr.length};
}

/**
 * The camera pose from the catalog-fitted lens: exact at frame f0 (the fit's own orientation),
 * carried to other frames by the sky solve's per-frame rotation relative to f0. Up is the
 * render's roll undone, as in sphereChartPose.
 */
function catalogFitPose(r, globalFrame) {
    const fit = r.lensFit, li = r.lensInfo;
    const states = li?.states;
    if (!fit || !states) return null;
    const i = Math.max(0, Math.min(states.length - 1, Math.round(globalFrame) - r.frame0));
    let st = states[i];
    if (!st) {
        for (let d = 1; d < states.length && !st; d++) st = states[i - d] ?? states[i + d];
        if (!st) return null;
    }
    const size = [r.videoW, r.videoH];
    const [px, py] = fit.lens.principal;
    const up = Math.max(50, r.videoH * 0.1);
    const roll = (li.rollDeg ?? 0) * Math.PI / 180;
    // sky -> camera at frame i: the fit's orientation at f0, then the solve's f0 -> i rotation
    // (the solve's reference frame IS frame f0's camera, pinned to the identity by its gauge).
    const qi = qMul(st.q, fit.q);
    const toSky = (rayPx) => {
        const ray = lensToRay(fit.lens, rayPx[0], rayPx[1], size);
        if (!ray) return null;
        const v = qRotate(qConj(qi), ray);
        const rd = vecToRaDec(v);
        return {raDeg: rd.ra * 180 / Math.PI, decDeg: rd.dec * 180 / Math.PI};
    };
    const centre = toSky([px, py]);
    const above = toSky([px - up * Math.sin(roll), py - up * Math.cos(roll)]);
    if (!centre || !above) return null;
    return {centre, above};
}

/**
 * Put the catalog-fitted lens into the Fisheye render: same projection, the drawn image circle
 * kept as the user measured it, and the circle's FIELD ANGLE and the centre offsets set from
 * the fit. Returns a description of the change, or null when there is nothing to apply.
 */
function applyFittedLensToFisheye(r) {
    const fit = r?.lensFit;
    if (!fit || !r.videoW || !r.videoH) return null;
    // A timelapse fit chose the projection itself, and the render is how its lens is shown, so
    // it turns the Fisheye render on. Any other fit only refines a render the user turned on.
    if (!fisheye.enabled && !r.timelapse) return null;
    const L = fit.lens;
    const preset = LENS_PRESETS[L.type];
    if (!preset) return null;
    const W = r.videoW, H = r.videoH;
    const before = {fov: fisheye.fov, centerX: fisheye.centerX, centerY: fisheye.centerY,
        type: fisheye.lensType, curveK: fisheye.curveK};
    // The image circle is what the footage shows; its angular radius is what the lens says.
    const circleRadiusPx = (fisheye.circlePct / 100) * H / 2;
    const rho = circleRadiusPx / L.focalPx;
    const thetaEdge = lensTheta(L, Math.min(rho, lensMaxRho(L)));
    if (!fisheye.enabled) {
        // Turned on by a timelapse fit: the fit assumed the lens's own roll (none, with the
        // render off), and a rectangular stack has no image circle to mask - a retained roll
        // or the default circle mask would rotate the stars or black out the corners.
        fisheye.roll = r.lensInfo?.rollDeg ?? 0;
        fisheye.showCircle = false;
    }
    fisheye.enabled = true;
    fisheye.lensType = L.type;
    // Before the FOV: the General curve's FOV cap depends on its k.
    if (L.type === "generalFisheye") fisheye.curveK = L.curveK;
    fisheye.fov = clampFisheyeFov(2 * thetaEdge * 180 / Math.PI);
    fisheye.centerX = (L.principal[0] - W / 2) / H * 100;
    fisheye.centerY = (H / 2 - L.principal[1]) / H * 100;
    applyFisheyeState();
    return {before, after: {fov: fisheye.fov, centerX: fisheye.centerX, centerY: fisheye.centerY,
        type: fisheye.lensType, curveK: fisheye.curveK}};
}

// ---------------------------------------------------------------------------------------------
// From timelapse: one stacked image of star trails from a fixed camera
// ---------------------------------------------------------------------------------------------
//
// The trail finder (StarTrails.js) gives each trail's two ends and the centre the trails turn
// about. The STARTS are handed to the normal pipeline as a still's point detections - so the
// solve, the overlay and the blind identification all run unchanged on them - and the
// identification then names the trails. From there the fit is in the EARTH-FIXED frame: a fixed
// camera has ONE orientation relative to the ground for the whole stack, while each star's
// direction changes with time. So every start is a correspondence at the In frame's instant,
// every end one at the stack's last instant, both computed as the render draws the star
// (aberrated, then refracted for the observer), and one rotation and one lens explain them all.

const SIDEREAL_RAD_PER_SEC = 2 * Math.PI / 86164.0905;

/** A complete trail spans close to the typical turn; near the centre the span is not measurable. */
function isCompleteTrail(t) {
    // A clipped end ran off the profile - the frame edge, or a trail that continues past what was
    // linked - so it is not where the star was at either instant.
    if (t.startClipped || t.endClipped) return false;
    return t.r < 300 || (t.completeness > 0.85 && t.completeness < 1.2);
}

/**
 * Find the trails in a decoded frame and turn them into point detections at their STARTS.
 *
 * The rotation sense decides which end is the start. The sky turns counterclockwise about the
 * north celestial pole as seen looking at it, so when the north pole lies in front of the look
 * camera the trails turn counterclockwise on screen and END at their counterclockwise end; when
 * the south pole is in front, the other way. The look camera only has to be roughly right for
 * that; the lens fit checks the order against the Earth's rotation and swaps it if not.
 */
function extractTimelapseTrails(px, maskNode) {
    const cam = NodeMan.get("lookCamera", false)?.camera;
    let sense = -1;
    if (cam) {
        const fwd = new Vector3();
        cam.getWorldDirection(fwd);
        // ECEF +z is the Earth's axis, toward the north celestial pole.
        if (fwd.z < 0) sense = 1;
    }
    const isMasked = maskNode
        ? (() => {
            const msx = maskNode.maskCanvas.width / px.W, msy = maskNode.maskCanvas.height / px.H;
            return (x, y) => maskNode.isPointMasked(x * msx, y * msy);
        })()
        : null;
    const t0 = Date.now();
    const res = extractStarTrails(px.data, px.W, px.H, {sense, ...(isMasked ? {isMasked} : {})});
    console.log(`[StarTrack] timelapse: ${res.trails.length} trails, ${res.points.length} points near the `
        + `centre, centre ${res.centre ? `(${res.centre[0].toFixed(1)}, ${res.centre[1].toFixed(1)})` : "none"}, `
        + `span ${res.spanRad ? (res.spanRad * 180 / Math.PI).toFixed(2) : "?"} deg, sense ${sense}, `
        + `${Date.now() - t0} ms`, res.stats);
    // Point detections: complete trails at their start, and the stars too near the centre to
    // have a measurable arc at their centroid. Brightness is the trail's whole light, which is
    // the star's flux times the exposure whatever its speed across the frame.
    const sources = [];
    res.trails.forEach((t, i) => {
        if (!isCompleteTrail(t)) return;
        sources.push({x: t.startPx[0], y: t.startPx[1], flux: Math.max(t.totalFlux, 1e-3),
            peakSNR: t.snr, area: Math.max(1, Math.round(t.lengthPx)), elongation: 1, width: 3,
            height: 3, tl: {kind: "trail", i}});
    });
    res.points.forEach((p, i) => {
        sources.push({x: p.x, y: p.y, flux: Math.max(p.totalFlux ?? p.flux, 1e-3), peakSNR: p.snr,
            area: 4, elongation: 1, width: 3, height: 3, tl: {kind: "point", i}});
    });
    return {...res, sense, sources};
}

/**
 * The lens a timelapse run starts from, and the frame states that put the trail starts on the
 * sphere. The Fisheye render's lens when it is on (the user has matched it roughly); otherwise a
 * pinhole at the look camera's vertical FOV. The camera does not move, so every frame's state is
 * the identity: the reference frame IS the camera.
 */
function timelapseLensInfo(solved, size, total) {
    let lens = fisheyeStarLens(size);
    if (!lens) {
        const vfov = NodeMan.get("lookCamera", false)?.camera?.fov ?? 60;
        lens = {...lensFromVFOV(vfov, size), source: "camera"};
    }
    const identity = makeFrameState();
    const states = Array.from({length: Math.max(1, total)}, () => identity);
    attachRays(solved.tracks, states, lens, size);
    return {lens, states, timelapse: true, rollDeg: lens.source === "fisheye" ? fisheye.roll : 0,
        diagnostics: {source: "timelapse"}};
}

/** A star's direction in ECEF at `date`, as the render draws it: aberrated, then refracted. */
function apparentStarECEF(raRad, decRad, date, observer, refrOpts) {
    const d = getStarDirectionECEF(raRad, decRad, date);
    if (observer) applyRefractionToDirection(d, observer, refrOpts, d);
    return [d.x, d.y, d.z];
}

/**
 * The lens and the fixed camera orientation from the identified trails.
 *
 * 1. Fit the seed lens type to the identified STARTS at the In frame.
 * 2. Check the start/end order against the Earth's rotation: unprojected through that fit, a
 *    star's direction must turn WEST (decreasing ECEF longitude) from start to end. If it turns
 *    east the ends were swapped, and the fit is redone from the other ends.
 * 3. Measure how long the stack ran from how far the stars turned (sidereal rate), rather than
 *    assuming the In/Out span - the image says when it ended; only its start is taken on trust.
 * 4. Fit every projection - the General curve with its k free - to the starts AND ends, widen the
 *    match to every catalog star that lands on a trail end, refit, and keep the best projection
 *    (the General curve only when it clearly beats every named one).
 */
function fitTimelapseLens(r, catalog, solved, stars) {
    const tl = r.timelapse, li = r.lensInfo;
    if (!tl || !li?.lens) return null;
    const size = [r.videoW, r.videoH];
    const D2R = Math.PI / 180;
    const observer = NodeMan.get("lookCamera", false)?.camera?.position?.clone() ?? null;
    const refr = refractionOptsFromUniforms();
    const date0 = GlobalDateTimeNode.frameToDate(tl.startFrame);
    const nominalSec = (GlobalDateTimeNode.frameToDate(tl.endFrame) - date0) / 1000;
    const dateAt = (sec) => new Date(date0.getTime() + sec * 1000);

    // The identified trails: catalog direction and the trail (or near-centre point) it drew.
    const ids = [];
    for (const m of solved.matches) {
        const track = r.solved.tracks[stars[m.image]?.index];
        const ref = track?.obs?.[0]?.src?.tl;
        if (!ref) continue;
        ids.push({ra: m.raDeg * D2R, dec: m.decDeg * D2R, ref});
    }
    let swapped = false;
    const pixelOf = (ref, end) => {
        if (ref.kind === "point") return [tl.points[ref.i].x, tl.points[ref.i].y];
        const t = tl.trails[ref.i];
        return (end !== swapped) ? t.endPx : t.startPx;
    };
    // The trails are tied to the MIDDLE of the In/Out window: starts at the middle less half the
    // measured turn, ends at the middle plus half. A measured end lies a little past the true one
    // (about half a pixel on the Allsky stack, from the half-level crossing on a dotted trail),
    // the same at both ends; that lengthens the measured turn but leaves its middle - and so the
    // camera's orientation - where it is. Tying the starts to In instead would turn the camera
    // about the pole by the excess, a few pixels at the frame edge.
    const midSec = nominalSec / 2;
    const startSec = (span) => midSec - span / 2;
    const endSec = (span) => midSec + span / 2;
    // Correspondences: starts and ends about the middle, near-centre points at the middle.
    const corrOf = (list, spanSec, withEnds) => {
        const out = [];
        for (const [end, sec] of withEnds ? [[false, startSec(spanSec)], [true, endSec(spanSec)]]
            : [[false, startSec(spanSec)]]) {
            const date = dateAt(sec);
            for (const id of list) {
                if (id.ref.kind === "point") continue;
                out.push({px: pixelOf(id.ref, end), dir: apparentStarECEF(id.ra, id.dec, date, observer, refr)});
            }
        }
        const mid = dateAt(midSec);
        for (const id of list) {
            if (id.ref.kind !== "point") continue;
            out.push({px: pixelOf(id.ref, false), dir: apparentStarECEF(id.ra, id.dec, mid, observer, refr)});
        }
        return out;
    };
    // How far each complete trail turned, in seconds at the sidereal rate: both ends
    // unprojected through the fit into ECEF, the longitude difference between them. Every star
    // turns by the same angle, so this needs no identification - and the more trails, and the
    // wider their spread of lengths, the better the duration fit below separates the two.
    const trailTurns = (fit) => {
        const out = [];
        for (let i = 0; i < tl.trails.length; i++) {
            if (!isCompleteTrail(tl.trails[i])) continue;
            const ref = {kind: "trail", i};
            const px = [pixelOf(ref, false), pixelOf(ref, true)];
            const ends = px.map((p) => {
                const ray = lensToRay(fit.lens, p[0], p[1], size);
                return ray ? qRotate(qConj(fit.q), ray) : null;
            });
            if (!ends[0] || !ends[1]) continue;
            let dl = Math.atan2(ends[1][1], ends[1][0]) - Math.atan2(ends[0][1], ends[0][0]);
            while (dl > Math.PI) dl -= 2 * Math.PI;
            while (dl < -Math.PI) dl += 2 * Math.PI;
            out.push({sec: -dl / SIDEREAL_RAD_PER_SEC,
                lengthPx: Math.hypot(px[1][0] - px[0][0], px[1][1] - px[0][1])});
        }
        return out;
    };
    const measureSpan = (fit) => {
        const turns = trailTurns(fit).map((t) => t.sec).sort((a, b) => a - b);
        return turns.length ? turns[turns.length >> 1] : null;
    };
    // 1-2: seed fit on the starts, then the order check.
    let fit = fitLensToCatalog(corrOf(ids, nominalSec, false), size, {type: li.lens.type, seedLens: li.lens});
    if (!fit) {
        console.log(`[StarTrack] timelapse lens fit: not enough identified trails (${ids.length})`);
        return null;
    }
    let spanSec = measureSpan(fit);
    if (spanSec !== null && spanSec < 0) {
        swapped = true;
        fit = fitLensToCatalog(corrOf(ids, nominalSec, false), size, {type: li.lens.type, seedLens: li.lens}) ?? fit;
        spanSec = measureSpan(fit);
    }
    if (!(spanSec > 0)) spanSec = nominalSec;

    // 3-4: all projections on both ends, widened to every catalog star on a trail end.
    // Recomputed per call: the end correction can change between widening rounds.
    const pixelSets = () => {
        const starts = [], ends = [], points = [];
        tl.trails.forEach((t, i) => {
            if (!isCompleteTrail(t)) return;
            starts.push({px: pixelOf({kind: "trail", i}, false), index: i});
            ends.push({px: pixelOf({kind: "trail", i}, true), index: i});
        });
        tl.points.forEach((p, i) => points.push({px: [p.x, p.y], index: i}));
        return {starts, ends, points};
    };
    const magLimit = STAR_IDENTIFY_DEFAULTS.verifyMagLimit;
    // Each instant's catalog directions are computed once: the widening asks for the same three
    // instants on every round, and refraction per star is the expensive part.
    const dirCache = new Map();
    const catalogDirs = (sec) => {
        const key = sec.toFixed(3);
        if (dirCache.has(key)) return dirCache.get(key);
        const date = dateAt(sec), out = [];
        for (let i = 0; i < catalog.n; i++) {
            if (catalog.mag[i] > magLimit) continue;
            out.push({cat: i, dir: apparentStarECEF(catalog.ra[i], catalog.dec[i], date, observer, refr)});
        }
        dirCache.set(key, out);
        return out;
    };
    const widen = (f, tol, span) => {
        const P = pixelSets();
        return [
            ...matchDirsToPixels(f.lens, f.q, catalogDirs(startSec(span)), P.starts, size, tol),
            ...matchDirsToPixels(f.lens, f.q, catalogDirs(endSec(span)), P.ends, size, tol),
            ...matchDirsToPixels(f.lens, f.q, catalogDirs(midSec), P.points, size, tol),
        ];
    };
    const pickBest = (ranked) => {
        const named = ranked.filter((k) => k.type !== "generalFisheye");
        const general = ranked.find((k) => k.type === "generalFisheye");
        const bestNamed = named[0];
        // The General curve has one more free parameter, so it must earn it.
        return general && (!bestNamed || general.rms < 0.9 * bestNamed.rms) ? general : bestNamed;
    };
    let corr = corrOf(ids, spanSec, true);
    let ranked = rankLensTypes(corr, size, fit.lens, fit.q);
    let best = pickBest(ranked);
    if (best) fit = best.fit;
    for (const tol of [8, 5, 3]) {
        const m = widen(fit, tol, spanSec);
        if (m.length < corr.length) break;
        ranked = rankLensTypes(m, size, fit.lens, fit.q);
        best = pickBest(ranked);
        if (!best) break;
        fit = best.fit;
        corr = m;
        spanSec = measureSpan(fit) ?? spanSec;
    }

    // The camera's fixed pose in ECEF: the optical axis, and "up" with the render's roll undone
    // (as catalogFitPose does), so the Fisheye render puts the roll back.
    const L = fit.lens;
    const [px, py] = L.principal;
    const upPx = Math.max(50, r.videoH * 0.1);
    const roll = (li.rollDeg ?? 0) * D2R;
    const toECEF = (x, y) => {
        const ray = lensToRay(L, x, y, size);
        return ray ? qRotate(qConj(fit.q), ray) : null;
    };
    const fwd = toECEF(px, py);
    const above = toECEF(px - upPx * Math.sin(roll), py - upPx * Math.cos(roll));
    const label = (k) => `${LENS_PRESETS[k.type]?.label ?? k.type}`
        + (k.type === "generalFisheye" ? ` k ${k.curveK.toFixed(3)}` : "");
    console.log(`[StarTrack] timelapse lens fit: ${label({type: L.type, curveK: L.curveK})}, f ${L.focalPx.toFixed(1)} px, `
        + `principal (${L.principal[0].toFixed(1)}, ${L.principal[1].toFixed(1)}), rms ${fit.rms.toFixed(2)} px over `
        + `${fit.inliers}/${fit.n} trail ends (${ids.length} trails identified), ends ${swapped ? "SWAPPED, " : ""}`
        + `trails turn ${(spanSec / 60).toFixed(2)} min of sidereal time (In/Out ${(nominalSec / 60).toFixed(2)} min); `
        + "projections: " + ranked.map((k) => `${label(k)} ${k.rms.toFixed(2)}`).join(", "));
    params.lensStatus = `timelapse fit: ${label({type: L.type, curveK: L.curveK})}, f ${L.focalPx.toFixed(0)} px, `
        + `centre (${(L.principal[0] - r.videoW / 2).toFixed(0)}, ${(L.principal[1] - r.videoH / 2).toFixed(0)}) px off, `
        + `rms ${fit.rms.toFixed(2)} px over ${fit.inliers} trail ends; trails turn ${(spanSec / 60).toFixed(1)} min`
        + ` (In/Out ${(nominalSec / 60).toFixed(1)})`;
    updateCameraLensMenu({...li, lens: L, rms: fit.rms}, size);
    return {lens: L, q: fit.q, rms: fit.rms, inliers: fit.inliers, n: fit.n, ranked: ranked.map(({fit: _f, ...k}) => k),
        spanSec, nominalSec, swapped, fixedECEF: fwd && above ? {fwd, above} : null,
        fromIdentify: ids.length};
}

// ---------------------------------------------------------------------------------------------
// Sync Camera: drive the look camera through the star field
// ---------------------------------------------------------------------------------------------

/**
 * The camera's per-frame pose through the star field, as two SKY DIRECTIONS: where the frame's
 * centre points, and where a point directly above the centre points. Two directions define the
 * whole orientation - boresight and roll together - and sampling them numerically through the
 * per-frame transform and the identify calibration sidesteps every angle-convention question
 * (roll sign, mirroring, pole behaviour) that a formula would have to get right.
 *
 * Frames outside the analysed range hold the nearest solved pose, matching how the overlay
 * treats them.
 */
function starTrackPose(globalFrame) {
    const r = result;
    const id = r?.identify;
    if (!id?.solved?.refToSky || !r.videoW) return null;
    if (r.lensFit) return catalogFitPose(r, globalFrame);
    if (id.chart) return sphereChartPose(r, globalFrame);
    const transforms = r.solved.transforms;
    const i = Math.max(0, Math.min(transforms.length - 1, Math.round(globalFrame) - r.frame0));
    const T = transforms[i];
    if (!T) return null;
    const inv = invertTransform(T);
    if (!inv) return null;
    const cx = r.videoW / 2, cy = r.videoH / 2;
    const upOffset = Math.max(50, r.videoH * 0.1);
    const [rx0, ry0] = applyTransform(inv, cx, cy);
    const [rx1, ry1] = applyTransform(inv, cx, cy - upOffset);
    if (!id.windowed) {
        return {centre: id.solved.refToSky(rx0, ry0), above: id.solved.refToSky(rx1, ry1)};
    }

    // Windowed: each surviving window calibrates its own stretch of the chart, so the pose
    // comes from the window(s) covering THIS frame. In overlaps the two-point poses are
    // blended with triangular weights (distance to the window edge), which fades each model
    // in from zero - the camera path stays continuous across every window boundary.
    //
    // A frame no surviving window covers sits in a stretch whose drift was never calibrated.
    // Refusing it entirely was tried and punishes exactly the honest case: a clip whose
    // blurred middle broke the chart still deserves a camera that follows the calibrated
    // parts, so uncovered frames EXTRAPOLATE from the flanking calibrated windows instead -
    // weighted by proximity, pinned to the accurate models at both edges of the gap, and
    // disclosed as approximate by the Sync status. An interior gap whose two flanks disagree
    // by more than 5 degrees is a different animal (one of them is not the same sky) - that
    // still refuses rather than steering the camera through a fictitious average.
    const D2R = Math.PI / 180;
    let covering = id.windows
        .filter((w) => i >= w.w0 && i < w.w1)
        .map((w) => ({w, wt: Math.min(i - w.w0 + 1, w.w1 - i)}));
    if (!covering.length) {
        const flanks = [];
        let before = null, after = null;
        for (const w of id.windows) {
            if (w.w1 <= i && (!before || w.w1 > before.w1)) before = w;
            if (w.w0 > i && (!after || w.w0 < after.w0)) after = w;
        }
        if (before) flanks.push({w: before, wt: 1 / (i - before.w1 + 1)});
        if (after) flanks.push({w: after, wt: 1 / (after.w0 - i)});
        if (!flanks.length) return null;
        if (flanks.length === 2) {
            const c0d = flanks[0].w.solved.refToSky(rx0, ry0);
            const c1d = flanks[1].w.solved.refToSky(rx0, ry0);
            const v0 = raDecToVec(c0d.raDeg * D2R, c0d.decDeg * D2R);
            const v1 = raDecToVec(c1d.raDeg * D2R, c1d.decDeg * D2R);
            const dot = v0[0] * v1[0] + v0[1] * v1[1] + v0[2] * v1[2];
            if (dot < Math.cos(5 * D2R)) return null;
        }
        covering = flanks;
    }
    const sc = [0, 0, 0], sa = [0, 0, 0];
    for (const {w, wt} of covering) {
        const c = w.solved.refToSky(rx0, ry0);
        const a = w.solved.refToSky(rx1, ry1);
        const vc = raDecToVec(c.raDeg * D2R, c.decDeg * D2R);
        const va = raDecToVec(a.raDeg * D2R, a.decDeg * D2R);
        for (let k = 0; k < 3; k++) {
            sc[k] += wt * vc[k];
            sa[k] += wt * va[k];
        }
    }
    const nc = Math.hypot(...sc), na = Math.hypot(...sa);
    if (nc < 1e-9 || na < 1e-9) {
        // Near-cancelling blend means the windows disagree wildly at this frame - refuse
        // rather than emit the meaningless average.
        return null;
    }
    const toDeg = (v, n) => {
        const rd = vecToRaDec([v[0] / n, v[1] / n, v[2] / n]);
        return {raDeg: rd.ra * 180 / Math.PI, decDeg: rd.dec * 180 / Math.PI};
    };
    return {centre: toDeg(sc, nc), above: toDeg(sa, na)};
}

/**
 * A camera controller that orients the look camera along the star-field solve: boresight at
 * the identified sky position of each frame's centre, rolled so that the sky direction "above
 * centre" in the video is up in the camera. Orientation only - position, and FOV via its own
 * switch, stay under whatever else controls them.
 *
 * The pose is computed AT APPLY TIME from the current result and the frame's own instant, so
 * a changed start time or timezone re-points the camera without any cache to invalidate; and
 * the apply is idempotent - it rebuilds the orientation from scratch each call, never rotating
 * relative to whatever pose it found (CNode3D can run a controller chain many times per frame).
 */
class CNodeControllerStarTrack extends CNodeController {
    constructor(v) {
        super(v);
        // The BAKED pose track: four numbers per analysed frame - the sky position of the
        // frame's centre, and of a point above it - starting at frame0. See bakeFrom().
        this.autoAnalyzeImages = v.autoAnalyzeImages ?? (Sit.templateSource?.name?.trim().toLowerCase() === "star tracker");
        this.allowNightViewDateChange = v.allowNightViewDateChange ?? false;
        this.registerPhotoInSky = v.registerPhotoInSky ?? false;
        this.photoRegistration = v.photoRegistration ?? null;
        this.addSimpleSerials(["autoAnalyzeImages", "allowNightViewDateChange", "registerPhotoInSky", "photoRegistration"]);
        this.frame0 = v.frame0 ?? 0;
        this.poseTrack = Array.isArray(v.poseTrack) ? v.poseTrack : null;
        this.vfovDeg = Number.isFinite(v.vfovDeg) ? v.vfovDeg : null;
        // Per-frame FOV, baked only for windowed solves (a zoom-during-pan clip has no single
        // plate scale). Same indexing as poseTrack; vfovDeg stays as the scalar fallback.
        this.vfovTrack = Array.isArray(v.vfovTrack) ? v.vfovTrack : null;
        // A FIXED camera's pose (a timelapse stack): the optical axis and the up direction in
        // ECEF, constant for every frame. Stars at infinity fix it relative to the ground, so it
        // stays right when the camera's POSITION is adjusted afterwards. Null otherwise.
        this.fixedPose = v.fixedPose ?? null;
    }

    /**
     * Freeze the solve's per-frame pose into plain numbers.
     *
     * The camera track is baked at sync time rather than recomputed at apply time because it has
     * to OUTLIVE the solve. `starTrackPose` reads `result.identify.solved.refToSky`, which is a
     * closure over the plate solution - a function, not data - so the live path cannot be saved
     * and reloaded whatever is written next to it. Two sky directions per frame can, and they
     * are the whole of what the controller needs: boresight and roll together.
     *
     * Baking also removes a second dependency. Nothing has to be re-derived on load, so a saved
     * camera track keeps working across changes to the solver, the lens model or the identify
     * stage - at the price of being frozen, which is the right trade for a recorded result.
     *
     * Rounded to 5 decimal places of a degree (~36 milliarcseconds, far finer than the solve),
     * because full float precision would triple the saved size for digits that are noise.
     */
    bakeFrom(r) {
        const transforms = r?.solved?.transforms;
        if (!transforms || !transforms.length) return false;
        // A timelapse's camera never moved: one Earth-fixed pose, not a sky pose per frame. The
        // pose track keeps a single entry (the In frame's sky pose) so everything that asks
        // "is there a bake" still finds one, without 4 numbers for every frame of the timeline.
        const fixed = r.lensFit?.fixedECEF;
        if (r.timelapse && fixed) {
            const round = (v) => v.map((x) => +x.toFixed(9));
            this.fixedPose = {fwd: round(fixed.fwd), above: round(fixed.above)};
            const date = GlobalDateTimeNode.frameToDate(r.frame0);
            const sky = (d) => {
                const v = new Vector3(...d).applyMatrix4(getECEFToEQJMatrix(date)).normalize();
                const rd = vecToRaDec([v.x, v.y, v.z]);
                return [+(rd.ra * 180 / Math.PI).toFixed(5), +(rd.dec * 180 / Math.PI).toFixed(5)];
            };
            this.frame0 = r.frame0;
            this.poseTrack = [...sky(fixed.fwd), ...sky(fixed.above)];
            this.vfovDeg = null;
            this.vfovTrack = null;
            return true;
        }
        this.fixedPose = null;
        const track = [];
        for (let i = 0; i < transforms.length; i++) {
            const pose = starTrackPose(r.frame0 + i);
            if (!pose) return false;
            track.push(
                +pose.centre.raDeg.toFixed(5), +pose.centre.decDeg.toFixed(5),
                +pose.above.raDeg.toFixed(5), +pose.above.decDeg.toFixed(5),
            );
        }
        this.frame0 = r.frame0;
        this.poseTrack = track;
        // A sphere-charted solve's plate scale is the CHART's, not the video's, and the video's
        // field is the fisheye's own - which the render already has. No FOV is baked for it.
        this.vfovDeg = r.videoH && !r.identify.chart
            ? starTrackVfovDeg(r.identify.solved, r.videoH) : null;
        // A windowed solve carries one plate scale PER WINDOW, and on a zoom-during-pan clip
        // those genuinely differ - baking one window's constant would render the sky at the
        // wrong framing everywhere else. So the FOV is baked per frame, blended across window
        // overlaps with the same weights as the pose. Frames in an uncalibrated stretch (the
        // pose extrapolates there) take the NEAREST calibrated window's scale.
        if (r.identify.windowed && r.videoH) {
            const windows = r.identify.windows;
            const nearestVfov = (i) => {
                let best = null, bestD = Infinity;
                for (const w of windows) {
                    const d = i < w.w0 ? w.w0 - i : (i >= w.w1 ? i - w.w1 + 1 : 0);
                    if (d < bestD) { bestD = d; best = w; }
                }
                return 2 * Math.atan((Math.PI / 180 / best.solved.pxPerDeg) * r.videoH / 2)
                    * 180 / Math.PI;
            };
            this.vfovTrack = Array.from({length: transforms.length}, (_, i) =>
                +(windowVfovDegAt(windows, i, r.videoH) ?? nearestVfov(i)).toFixed(4));
        } else {
            this.vfovTrack = null;
        }
        return true;
    }

    /** The baked pose for a frame, holding the nearest one outside the analysed range - which
     * is how the overlay treats those frames too. */
    posesAt(globalFrame) {
        const track = this.poseTrack;
        if (!track || !track.length) return null;
        const count = track.length / 4;
        const i = Math.max(0, Math.min(count - 1, Math.round(globalFrame) - this.frame0)) * 4;
        return {
            centre: {raDeg: track[i], decDeg: track[i + 1]},
            above: {raDeg: track[i + 2], decDeg: track[i + 3]},
        };
    }

    dispose() {
        disposeSkyPhoto(this);
        super.dispose();
    }

    modSerialize() {
        return {
            ...super.modSerialize(),
            frame0: this.frame0,
            poseTrack: this.poseTrack,
            vfovDeg: this.vfovDeg,
            vfovTrack: this.vfovTrack,
            ...(this.fixedPose ? {fixedPose: this.fixedPose} : {}),
        };
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        if (this.registerPhotoInSky) params.syncCameraToStars = false;
        if (Number.isFinite(v.frame0)) this.frame0 = v.frame0;
        if (Array.isArray(v.poseTrack)) this.poseTrack = v.poseTrack;
        if (Number.isFinite(v.vfovDeg)) this.vfovDeg = v.vfovDeg;
        if (Array.isArray(v.vfovTrack)) this.vfovTrack = v.vfovTrack;
        this.fixedPose = v.fixedPose?.fwd && v.fixedPose?.above ? v.fixedPose : null;
        // Put the "Star Track" entries back in the camera dropdowns. The switches restore their
        // own saved choice through CNodeSwitch's pendingChoice, which waits for the option to be
        // registered - so this is what lets a sitch saved with the camera synced come back
        // synced, rather than silently falling to Manual.
        if (this.poseTrack) attachStarTrackCamera(this);
    }

    apply(f, objectNode) {
        const camera = objectNode.camera;
        if (this.fixedPose) {
            // Earth-fixed: the same ECEF axis and up at every frame.
            const fwd = new Vector3(...this.fixedPose.fwd).normalize();
            const aboveDir = new Vector3(...this.fixedPose.above);
            const up = aboveDir.sub(fwd.clone().multiplyScalar(fwd.dot(aboveDir)));
            if (up.lengthSq() < 1e-12) return;
            camera.up = up.normalize();
            camera.lookAt(camera.position.clone().add(fwd));
            objectNode.syncUIPosition?.();
            return;
        }
        const pose = this.posesAt(f);
        if (!pose) return;
        const date = GlobalDateTimeNode.frameToDate(f);
        const D2R = Math.PI / 180;
        // The solve maps pixels to CATALOG RA/Dec, so recovering where the
        // camera was actually pointing needs the apparent (aberrated)
        // direction — the same one the star field is drawn at.
        const fwd = getStarDirectionECEF(
            pose.centre.raDeg * D2R, pose.centre.decDeg * D2R, date);
        const aboveDir = getStarDirectionECEF(
            pose.above.raDeg * D2R, pose.above.decDeg * D2R, date);
        // Up = the above-centre direction, orthogonalised against the boresight.
        const up = aboveDir.clone().sub(fwd.clone().multiplyScalar(fwd.dot(aboveDir)));
        if (up.lengthSq() < 1e-12) return;
        up.normalize();
        camera.up = up;
        camera.lookAt(camera.position.clone().add(fwd));
        objectNode.syncUIPosition?.();
    }
}

/** The constant vertical FOV the solve implies, in degrees: the fitted plate scale applied to
 * the frame height through the pinhole model. */
function starTrackVfovDeg(solvedIdentify, videoH) {
    const tanPerPx = (Math.PI / 180) / solvedIdentify.pxPerDeg;
    return 2 * Math.atan(tanPerPx * videoH / 2) * 180 / Math.PI;
}

// ---------------------------------------------------------------------------------------------
// The Camera menu's Lens folder
// ---------------------------------------------------------------------------------------------

/**
 * What the star field measured about the LENS, shown in the Camera menu where a lens belongs.
 *
 * Field of view alone does not describe a camera: it says how much sky the frame covers, not how
 * that sky is laid out across the pixels. Two cameras with the same 96-degree horizontal field
 * put a star 40 degrees off axis in completely different places if one is a pinhole and the other
 * a fisheye, and that difference is the whole reason the flat model called 70 real stars "moving".
 * So once the calibration has measured a lens, the measurement is worth showing next to the FOV
 * it qualifies - and it is the ONLY place in Sitrec where the pinhole assumption is ever lifted.
 *
 * Read-only by design. These are measurements, and a hand-edited focal length would silently
 * disagree with the classification, the chart and the sync that were computed from the fitted one.
 * (Letting the user assert a KNOWN lens and re-running the spherical pass under it is a real
 * feature, but it is that - a feature - not an editable text field.)
 */
const lensParams = {
    type: "-", focal: "-", principal: "-", offset: "-", distortion: "-",
    hfov: "-", vfov: "-", dfov: "-", fit: "-",
    copy: () => {
        const lens = result?.lensInfo?.lens;
        if (!lens) return;
        const text = JSON.stringify(serializeLens(lens), null, 2);
        // Reported on `status`, not `lensStatus`: lensStatus holds the fit summary for as long as
        // the fit stands, and a transient "copied!" would eat it until the next analysis.
        navigator.clipboard?.writeText(text)
            .then(() => { params.status = "lens JSON copied to clipboard"; })
            .catch(() => { console.log(text); params.status = "lens JSON logged to console"; });
    },
};
let lensControllers = [];

/**
 * Fill in (and reveal) the Camera > Lens folder from a completed calibration, or empty it when
 * there is no lens to describe.
 *
 * The folder is a permanent shell but its CONTROLS are not - menuBar.destroy(false) keeps the
 * folder and takes everything in it - so an existing controller list proves nothing about what is
 * on screen. The DOM is the authority, exactly as setupStarTrackerMenu treats its own folder.
 */
function updateCameraLensMenu(lensInfo, size) {
    const folder = guiMenus.cameraLens;
    if (!folder) return;

    // Drop whatever is there. On a sitch teardown the menu bar has already destroyed these, so
    // destroy() may be a second call on a dead controller - hence the guard.
    const clear = () => {
        for (const c of lensControllers) { try { c.destroy(); } catch { /* already gone */ } }
        lensControllers = [];
    };
    // An existing list is only trustworthy while its controls are still ON SCREEN.
    if (!lensControllers.length || !lensControllers[0].domElement?.isConnected) clear();

    if (!lensInfo?.lens) {
        clear();
        folder.hide();
        return;
    }

    const lens = lensInfo.lens;
    const fov = lensFOV(lens, size);
    const d3 = (v) => (v == null ? "-" : v.toFixed(3));
    lensParams.type = LENS_PRESETS[lens.type]?.label ?? lens.type;
    lensParams.focal = `${lens.focalPx.toFixed(1)} px`;
    // Kept short: the lil-gui value column truncates, and a clipped number is worse than a
    // slightly less precise one. The reference size it is measured in lives in the tooltip.
    lensParams.principal = `${lens.principal[0].toFixed(1)}, ${lens.principal[1].toFixed(1)} px`;
    // Where the optical axis sits RELATIVE to the frame centre, which is the number that says
    // whether the footage has been cropped, and how. A centred digital zoom leaves this at zero;
    // an uneven crop moves it by whatever was taken off one side, and a hard enough crop puts the
    // axis outside the frame entirely - a real, ordinary thing for cropped video, and the case
    // the fit's own bound cannot follow past.
    const [w, h] = lens.refSize;
    const ox = lens.principal[0] - w / 2, oy = lens.principal[1] - h / 2;
    const offFrame = lens.principal[0] < 0 || lens.principal[0] > w
        || lens.principal[1] < 0 || lens.principal[1] > h;
    lensParams.offset = `${ox >= 0 ? "+" : ""}${ox.toFixed(1)}, `
        + `${oy >= 0 ? "+" : ""}${oy.toFixed(1)} px `
        + `(${(100 * Math.abs(ox) / w).toFixed(1)}%, ${(100 * Math.abs(oy) / h).toFixed(1)}%)`
        + (offFrame ? " - OUTSIDE THE FRAME" : "")
        + (lensInfo.diagnostics?.principalClamped ? " - CLAMPED, may be cropped further" : "");
    // Only the custom curve has coefficients, and the General curve its k; for a named preset
    // the shape IS the type.
    lensParams.distortion = lens.type === "custom"
        ? lens.distortion.map((v) => v.toFixed(3)).join(", ")
        : lens.type === "generalFisheye" ? `curve k ${lens.curveK.toFixed(3)}`
        : "(none - preset curve)";
    lensParams.hfov = fov ? `${d3(fov.hfov)} deg` : "-";
    lensParams.vfov = fov ? `${d3(fov.vfov)} deg` : "-";
    lensParams.dfov = fov ? `${d3(fov.dfov)} deg` : "-";
    // A lens taken as given (a timelapse's seed, before Identify fits it) has no fit yet.
    lensParams.fit = !Number.isFinite(lensInfo.rms) ? "-" : `${lensInfo.rms.toFixed(2)} px rms`
        + (lensInfo.diagnostics?.holdoutRms != null
            ? `, ${lensInfo.diagnostics.holdoutRms.toFixed(2)} px held out` : "");

    if (!lensControllers.length) {
        const ro = (prop, name, tip) => {
            const c = folder.add(lensParams, prop).name(name).listen().disable();
            if (tip) c.tooltip(tip);
            lensControllers.push(c);
        };
        ro("type", "Type", "The lens projection: the curve that maps the angle from the optical axis to "
            + "the distance from the image center. Set by Video > Star Tracker: fitted from the stars, "
            + "or taken from Camera > FOV (Zoom) > Fisheye when the look view renders through it.");
        ro("focal", "Focal length", "In the pixels the analysis ran in, not the source video's - "
            + "see the reference size beside the principal point.");
        ro("principal", "Principal point", `Where the optical axis meets the image, in the pixels `
            + `the analysis ran in (${lens.refSize[0]}x${lens.refSize[1]}). On uncropped footage a `
            + `fitted one lands near the frame center.`);
        ro("offset", "Axis off center", "Distance of the optical axis from the frame center, in pixels "
            + "and as a percentage of the frame size. It shows CROPPING: a centered digital zoom "
            + "leaves it near zero, and an UNEVEN crop moves it by what was cut off one side. "
            + "A hard crop can put the axis outside the frame, which is normal for cropped video.\n"
            + "\"CLAMPED\" means the fit reached its search limit, so the real value can be larger.");
        ro("distortion", "Distortion (d3, d5, d7)",
            "Coefficients of the fitted Custom lens curve. A General fisheye shows its curve k; "
            + "a preset type shows none.\n"
            + "theta = rho + d3 rho^3 + d5 rho^5 + d7 rho^7, with the linear term pinned to 1 so "
            + "the focal length alone sets the paraxial scale.");
        ro("hfov", "Horizontal FOV", "Horizontal field of view, in degrees, measured across the full "
            + "frame through the lens curve. An off-center principal point is included.");
        ro("vfov", "Vertical FOV", "Vertical field of view, in degrees, measured in the same way as "
            + "Horizontal FOV.");
        ro("dfov", "Diagonal FOV", "Diagonal field of view, corner to corner, in degrees, measured in "
            + "the same way as Horizontal FOV.");
        ro("fit", "Fit residual", "RMS (root mean square) error, in pixels, of the measured star "
            + "motion against one camera rotation through this lens. The \"held out\" value is "
            + "scored on star matches that the fit did not use, so it shows whether the fit holds "
            + "for new data.");
        lensControllers.push(folder.add(lensParams, "copy").name("Copy lens JSON")
            .tooltip("Copy the lens values to the clipboard as JSON text. When the clipboard cannot "
                + "be used, the text goes to the browser console."));
    }
    folder.show();
}

/**
 * Register the star-field camera in the Camera menu's Heading (and FOV) source dropdowns and
 * switch to it. The user can switch back to Manual - or anything else - in the Camera menu;
 * the option stays available until the analysis is cleared.
 */
/**
 * Build the Star Track camera controller node.
 *
 * Exported so CustomManagerSetup can create it up front, which it must: the node carries the
 * baked camera track in its own mod, and a mod is only ever applied to a node that already
 * exists. Kept here rather than there so the class stays private to this module.
 */
export function makeStarTrackCameraController(id) {
    return new CNodeControllerStarTrack({id});
}

/**
 * Register the Star Track entries in the camera dropdowns from a controller that already holds
 * a baked track, and select them.
 *
 * Shared by Sync Camera and by the controller's own modDeserialize, so a reloaded sitch takes
 * exactly the path a freshly synced one does - the alternative being a second, load-only copy
 * of this wiring that would drift from it.
 *
 * @param select when false the options are registered but not chosen, leaving the saved switch
 *               choices to decide - which is what a restore wants, since a sitch saved on
 *               Manual must come back on Manual even though a track is present.
 */
function attachStarTrackCamera(controller, select = false) {
    const lookCamera = NodeMan.get("lookCamera", false);
    const headingSwitch = NodeMan.get("CameraLOSController", false);
    if (!lookCamera || !headingSwitch) return false;

    // Controllers are attached as INPUTS (addControllerNode -> addInput), so that is where
    // "already attached" is asked. Attaching twice would run the pose twice per frame.
    if (!lookCamera.inputs[controller.id]) {
        lookCamera.addControllerNode(controller);
        // Tracking Wobble is attached at setup time; an absolute pose applied BEFORE it would
        // be wobbled, applied after it would wipe the wobble - keep wobble last.
        lookCamera.moveControllerToEnd?.("trackingWobbleController");
    }
    headingSwitch.replaceOption("Star Track", controller);
    if (select) headingSwitch.selectOption("Star Track");

    // The solve knows the zoom too: the vertical FOV from the fitted plate scale, selectable
    // alongside the heading so the rendered sky matches the video's framing. A windowed solve
    // baked one FOV PER FRAME (zoom can change mid-pan); otherwise the scalar fills the
    // timeline. Frames outside the analysed range hold the nearest baked value, exactly as
    // the pose does.
    const fovSwitch = NodeMan.get("fovSwitch", false);
    const vt = controller.vfovTrack;
    if (fovSwitch && (vt?.length || Number.isFinite(controller.vfovDeg))) {
        const fovArray = Array.from({length: Sit.frames}, (_, f) => (vt?.length
            ? vt[Math.max(0, Math.min(vt.length - 1, f - controller.frame0))]
            : controller.vfovDeg));
        let fovNode = NodeMan.get("starTrackFOV", false);
        if (fovNode) {
            fovNode.array = fovArray;
        } else {
            fovNode = new CNodeArray({id: "starTrackFOV", array: fovArray});
        }
        fovSwitch.replaceOption("Star Track", fovNode);
        if (select) fovSwitch.selectOption("Star Track");
    }
    return true;
}

export function syncCameraToStarTrack() {
    if (!result?.identify?.solved?.ok) {
        params.status = "run Analyze and Identify Stars first";
        return;
    }
    const controller = NodeMan.get("starTrackCameraController", false);
    if (!controller) {
        params.status = "no star track controller in this sitch";
        return;
    }
    // Before anything is selected, so clearing the flag has somewhere to go back to.
    rememberCameraChoices();
    // A fisheye run with a catalog lens fit syncs the LENS as well as the pose: the render's
    // FOV and centre are set from the stars, the projection type and the drawn circle kept.
    const lensChange = applyFittedLensToFisheye(result);
    // Bake BEFORE attaching: the controller drives the camera from its baked track, so
    // attaching one that is still empty would point the camera at nothing.
    if (!controller.bakeFrom(result)) {
        const id = result.identify;
        // Uncalibrated stretches are normally bridged by extrapolating the flanking windows;
        // the bake only refuses when even that is dishonest - the flanks disagree on the sky.
        params.status = id?.windowed && id.partial
            ? "identify calibrated frames "
                + id.covered.map(([a, b]) => `${result.frame0 + a}-${result.frame0 + b - 1}`)
                    .join(", ")
                + " only, and the calibrated stretches disagree - cannot bridge the gap"
            : "the solve has no per-frame transforms to sync to";
        return;
    }
    if (!attachStarTrackCamera(controller, true)) {
        params.status = "no look camera to sync in this sitch";
        return;
    }

    enableSharedStarLabels();

    // Partial identify still syncs - the camera follows the calibrated stretches exactly and
    // the bridged frames approximately - but say which is which.
    params.status = result.identify?.windowed && result.identify.partial
        ? "camera synced - frames "
            + result.identify.covered
                .map(([a, b]) => `${result.frame0 + a}-${result.frame0 + b - 1}`).join(", ")
            + " calibrated, the rest approximate"
        : "camera synced to the star field"
            + (lensChange
                ? " - "
                    + (lensChange.before.type !== lensChange.after.type
                        || (lensChange.after.type === "generalFisheye"
                            && lensChange.before.curveK !== lensChange.after.curveK)
                        ? `${LENS_PRESETS[lensChange.after.type]?.label ?? lensChange.after.type}`
                            + (lensChange.after.type === "generalFisheye"
                                ? ` k ${lensChange.after.curveK.toFixed(3)}` : "") + ", "
                        : "")
                    + `fisheye FOV ${lensChange.before.fov.toFixed(1)} -> ${lensChange.after.fov.toFixed(1)} deg, `
                    + `centre (${lensChange.before.centerX.toFixed(1)}, ${lensChange.before.centerY.toFixed(1)}) -> `
                    + `(${lensChange.after.centerX.toFixed(1)}, ${lensChange.after.centerY.toFixed(1)}) %`
                : "");
    setRenderOne();
}

/**
 * What the camera switches were set to before the star track took them over.
 *
 * Held so that clearing "Sync camera to star field" returns the camera to the source the user
 * had chosen, rather than leaving it on a dropdown entry they never picked. Captured once per
 * sync, so a re-identify that re-syncs does not overwrite the original pre-sync state with
 * "Star Track".
 */
let cameraSyncPrev = null;

/** Record the heading and FOV sources, unless we are already holding a set. */
function rememberCameraChoices() {
    if (cameraSyncPrev) return;
    cameraSyncPrev = {
        heading: NodeMan.get("CameraLOSController", false)?.choice ?? null,
        fov: NodeMan.get("fovSwitch", false)?.choice ?? null,
    };
}

/**
 * Put the heading and FOV switches back to what they were before the sync.
 *
 * A switch the user has since moved somewhere else themselves is left alone - the flag governs
 * the star track's claim on the camera, not the user's later choices. A switch that was ALREADY
 * on Star Track when the sync happened (a reloaded sitch that saved it there) has no earlier
 * choice to return to, so it takes the first other source rather than sitting on one the flag
 * now says is off.
 */
function restoreCameraChoices() {
    const prev = cameraSyncPrev;
    cameraSyncPrev = null;
    if (!prev) return;
    for (const [id, was] of [["CameraLOSController", prev.heading], ["fovSwitch", prev.fov]]) {
        const sw = NodeMan.get(id, false);
        if (!sw || sw.choice !== "Star Track") continue;
        const target = (was && was !== "Star Track" && sw.inputs[was])
            ? was
            : Object.keys(sw.inputs).find((k) => k !== "Star Track");
        if (target) sw.selectOption(target);
    }
    setRenderOne();
}

/** Take the Star Track options out of the camera dropdowns - BEFORE the solve they rest on
 * goes away, so the switches fall back to a valid choice rather than a dangling one. */
function detachStarTrackCamera() {
    NodeMan.get("CameraLOSController", false)?.removeOption?.("Star Track");
    NodeMan.get("fovSwitch", false)?.removeOption?.("Star Track");
    // The controller node itself stays attached to the camera across solves. removeOption only
    // stops the switch MANAGING its enabled flag - it does not clear it - and a stale
    // enabled=true would sit dormant while there is no solve, then silently override Manual
    // the moment a new analysis gives it data again.
    const ctrl = NodeMan.get("starTrackCameraController", false);
    if (ctrl) ctrl.enabled = false;
}

/**
 * Give the camera back when the solve it was baked from is withdrawn, without discarding the
 * analysis: the heading and FOV return to the sources they had before the sync (while Star Track
 * is still an option to move away from), the Star Track options leave the dropdowns, and the
 * baked track is emptied so a save cannot keep a pose that nothing supports any more. A later
 * solve syncs again through applySolveToCamera.
 */
function releaseStarTrackCamera() {
    restoreCameraChoices();
    detachStarTrackCamera();
    const ctrl = NodeMan.get("starTrackCameraController", false);
    if (ctrl) {
        ctrl.poseTrack = null;
        ctrl.vfovDeg = null;
        ctrl.vfovTrack = null;
        ctrl.fixedPose = null;
    }
    setRenderOne();
}

/**
 * Blind-identify the solved star map against the star catalog: no location, no time, no
 * pointing assumed - the field is found purely from the geometry of the stars themselves
 * (quad hashing; see StarIdentify). On success each confirmed star gains a name, and the
 * overlay and chart label them.
 */
/**
 * Point-source measurements for one track, medianed over its own detections.
 *
 * `peakSNR` is how far the blob's PEAK stands above the local noise, which is what separates a
 * star from lit foliage: a leaf clump is bright because it is large, so it carries a big
 * integrated flux with an unremarkable peak. `extent` and `elongation` say whether the blob is
 * the compact round shape a point source makes. `saturated` is the fraction of the blob's pixels
 * at the clip level: above zero, the peak has stopped measuring brightness (rankPointSources).
 *
 * Returns an empty object when the detector records are unavailable, so the caller simply omits
 * the fields and the solver falls back to ranking by brightness.
 */
function pointSourceStats(track) {
    const snr = [], extent = [], elongation = [], saturated = [];
    for (const o of track?.obs ?? []) {
        const s = o.src;
        if (!s) continue;
        if (Number.isFinite(s.peakSNR)) snr.push(s.peakSNR);
        if (Number.isFinite(s.width) && Number.isFinite(s.height)) {
            extent.push(Math.max(s.width, s.height));
        }
        if (Number.isFinite(s.elongation)) elongation.push(s.elongation);
        if (Number.isFinite(s.saturatedFrac)) saturated.push(s.saturatedFrac);
    }
    const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : undefined);
    const out = {};
    if (snr.length) out.snr = median(snr);
    if (extent.length) out.extent = median(extent);
    if (elongation.length) out.elongation = median(elongation);
    if (saturated.length) out.saturated = median(saturated);
    return out;
}

/**
 * After a new identification - blind or manual - put it on the camera.
 */
function applySolveToCamera(r) {
    applyTemplateStarSetup(r);
    const registration = NodeMan.get("starTrackCameraController", false);
    if (registration?.registerPhotoInSky && videoView()?.videoData instanceof CVideoImageData) {
        if (!activeSkyPhoto()) registerSkyPhoto();
        return;
    }
    // With the sync flag set, a successful identify TAKES the camera - that is what the
    // flag means, and it is why the flag replaced a button. syncCameraToStarTrack does
    // the bake, the attach and the option selection, and writes its own status; the
    // caller's "identified N/M stars" line lands after it and wins the readout, which is
    // the right way round.
    if (params.syncCameraToStars) {
        syncCameraToStarTrack();
        return;
    }
    // A previously-synced camera keeps driving from its BAKE, so a re-identification
    // (say, after toggling stars off) must RE-BAKE it whole. Refreshing only the live
    // FOV array - the old behaviour - left the heading and the serialized vfovDeg/
    // vfovTrack on the previous solve: zoom and heading came from two different
    // solves, and a save then froze the stale pair for every reload. When the new
    // solve cannot bake (a windowed identify with partial coverage), the old bake is
    // left intact rather than half-updated; pressing Sync explains why.
    const ctrl = NodeMan.get("starTrackCameraController", false);
    if (!ctrl?.poseTrack) return;
    if (ctrl.bakeFrom(r)) {
        attachStarTrackCamera(ctrl, false);
        setRenderOne();
    }
}

/**
 * The analysis of the video on screen. When there is none yet (or only one of another video),
 * run Find Candidate Stars first, as its button does, so the identify buttons work on a fresh
 * sitch. False when that run fails or is aborted: its own status then stays on screen.
 */
async function ensureCandidateStars() {
    if (result && result.videoData === videoView()?.videoData) return true;
    const analyzed = await runStarTracker();
    setRenderOne();
    return !!analyzed && !!result;
}

export async function identifyStars(opts = {}) {
    dismissedOverlayStatus = null;
    // opts.scoring marks a run whose ONLY purpose is to produce a number for a search. It still
    // identifies - that is the number - but it must not steer the user's camera while doing it.
    const scoring = !!opts.scoring;
    // A scoring run always follows an analysis of its own; it must not start one.
    if (!scoring && !await ensureCandidateStars()) return;
    if (!result) {
        params.status = "run Find Candidate Stars first";
        return;
    }
    const myResult = result;
    const generation = myResult.generation;
    liveQuads = [];
    // A previous completion fade left the circles, lines and catalog numbers switched off. This
    // run is about to draw all three again, so put back whatever the fade retired - otherwise a
    // second identify appears to do nothing at all.
    resetCompletionFade();
    // Freshness includes the VIDEO's identity: replacing the video in the same view does not
    // change the result object or the generation, and an identification of the old sky must
    // not attach to (or report status over) the new one.
    const fresh = () => !opts.signal?.aborted && result === myResult
        && Globals.loadGeneration === generation
        && videoView()?.videoData === myResult.videoData;
    try {
        setStatus("loading star catalog");
        await yieldToBrowser();
        const {catalog, names} = await ensureIdentifyData();
        if (!fresh()) return;

        // Identify from the WELL-OBSERVED stars only. A long panning range tracks through
        // rough stretches (blur, weak fits) that break some tracks into short fragments, and
        // the pieces land displaced by the very registration error that broke them - so each
        // fragment enters the map as an extra "star" that no catalog position will ever match,
        // inflating the consensus denominator while contributing nothing to the numerator.
        // Span length is the discriminator: real anchor stars persist, fragments are short
        // BECAUSE they are broken. Stills keep everything (every star there has one observation
        // by construction).
        // On a still every star has exactly ONE observation by construction, and its transforms
        // array is the single solve EXPANDED across the nominal timeline - so the threshold must
        // come from the still flag, never from transform count, or every star gets filtered.
        const totalFrames = myResult.solved.transforms.length || 1;
        const minIdentifyObs = minimumIdentifyObservations(totalFrames, myResult.still);
        // disabledStars holds the circles the user clicked off in the video view - their call,
        // no questions asked: a light they know is a planet, a plane, or a bad track.
        // Identification runs on the 2D reference chart and on the star set THAT chart produced -
        // `klass2D` when the lens fit has re-judged the classification, `klass` otherwise.
        //
        // Deliberately not the improved star set. Identify hashes quads with a planar-similarity
        // code and verifies against a gnomonic field, and it is calibrated end to end against
        // what the 2D chart yields; feeding it the ~60 additional EDGE stars the lens fit
        // recovers loses its match consensus on the reference clip. Projecting the spherical map
        // gnomonically instead was tried and did not fix it either - plausibly because the chart
        // then spans the true ~87 deg rather than the ~21 deg the similarity chain compressed it
        // to, which is a wider field than the identifier's tiers cover. Migrating Identify to the
        // sphere is its own piece of work; until then the two features stay decoupled.
        // A KNOWN fisheye lens has no usable 2D chart - a 160-degree field is not a plane -
        // so the identifier is handed a gnomonic chart of the solved SPHERE instead, limited to
        // the central field a plane can represent. See sphereIdentifyChart.
        const sphereChart = sphereIdentifyChart(myResult, minIdentifyObs);
        myResult.sphereChart = sphereChart;
        const stars = sphereChart ? sphereChart.stars : myResult.solved.classified
            .filter((c) => (c.klass2D ?? c.klass) === "star" && c.position
                && Number.isFinite(c.magnitude)
                && c.n >= minIdentifyObs
                && !myResult.disabledStars?.has(c.index))
            .map((c) => ({x: c.position[0], y: c.position[1], mag: c.magnitude, index: c.index,
                // The track's ACTUAL observation frames. Windowed identification cuts and
                // admits by these - tracks are gappy, and a [first, last] span overstates what
                // any given window really saw of them.
                obsF: myResult.solved.tracks[c.index].obs.map((o) => o.f),
                // How much this track looks like a POINT SOURCE, for choosing quad anchors.
                // Read off the detector's own records rather than recomputed, and medianed over
                // the track's detections so one bad frame cannot decide it. Without these the
                // solver ranks anchors by brightness, which on a twilight photo means the
                // treeline - lit foliage is bright because a clump is large.
                ...pointSourceStats(myResult.solved.tracks[c.index])}));

        // When the source carries optics metadata, the plate scale is KNOWN - the strongest
        // prune a blind solver can be handed - and the field of view says which index tier to
        // try first: a 24mm phone frame spans ~67 deg, which only the wide tier can represent.
        const optics = myResult.videoData?.importMetadata?.optics;
        // The metadata's vertical FOV describes the sensor's SHORT axis, and the solver's scale
        // lives in gnomonic tangent units - scalePriorFromFov handles both, so portrait photos
        // do not arrive with a 40% prior error that fails every tier.
        const scalePrior = optics?.verticalFovDeg > 0 && myResult.videoH
            ? scalePriorFromFov(optics.verticalFovDeg, myResult.videoW, myResult.videoH)
            : undefined;
        // The long axis' field, and the same tangent-vs-radian trap the solver's own guard fell
        // into: scalePrior is TANGENT UNITS per pixel, so half the frame spans tan(fov/2) and the
        // angle is the arctangent. Read linearly this crossed the 35 deg threshold at a true 34.0
        // deg - a small error, but it decides which index tier is tried first.
        const fovWdeg = scalePrior
            ? 2 * Math.atan(scalePrior * Math.max(myResult.videoW, myResult.videoH) / 2)
                * 180 / Math.PI
            : (sphereChart ? sphereChart.fovDeg : 0);
        const tierOrder = STAR_IDENTIFY_DEFAULTS.tiers.map((_, i) => i);
        if (fovWdeg > 35) tierOrder.reverse();

        // Everything below may run several solves - a windowed clip runs one per window - and
        // they all share the same scale prior and live-display options.
        // What the search is currently working through, for the progress line. Each stage sets
        // it before its own solve; the solver supplies the numbers, the stage supplies the
        // name, because only the caller knows whether this is tier 2, a 12-star retry or the
        // fourth window of a pan.
        let searchLabel = "matching";
        const commonSolveOpts = {
            ...(!sphereChart && myResult.visibilityMask ? {visibilityMask: myResult.visibilityMask} : {}),
            ...(scalePrior ? {scalePrior} : {}),
            ...(sphereChart ? {verifyPixelFraction: SPHERE_CHART_VERIFY_FRACTION} : {}),
            // Yielding and progress are NOT gated on showDuringAnalysis - that toggle governs
            // the live quad DRAWING, not whether the page stays alive and says what it is
            // doing. With it off the hypothesis search used to run as one uninterruptible
            // block: several seconds of frozen page under a status line that had not changed
            // since the tier began, which is indistinguishable from a hang.
            onYield: yieldToBrowser,
            onProgress: ({tried, maxHypotheses, candidates, quadsDone, quadsTotal}) => {
                if (!fresh()) return;
                // setStatus, not a bare assignment: the overlay copy of this line only exists
                // on a rendered frame, and a paused still that verifies no candidates requests
                // none. Without the render request the one line that proves the search is
                // alive would be the one thing on screen that never moves.
                setStatus(`${searchLabel}: quad ${quadsDone}/${quadsTotal}, `
                    + `tried ${tried}/${maxHypotheses}, ${candidates} candidate`
                    + (candidates === 1 ? "" : "s"));
            },
            ...(params.showDuringAnalysis ? {
                onCandidate: (q) => {
                    // Best-last, so the strongest quad paints on top of the others.
                    liveQuads.push(q);
                    liveQuads.sort((a, b) => a.fraction - b.fraction);
                    if (liveQuads.length > MAX_LIVE_QUADS) liveQuads.shift();
                    setRenderOne();
                },
            } : {}),
        };
        const ensureIndex = async (tier) => {
            if (!quadIndexes[tier]) {
                setStatus(`building star geometry index (tier ${tier + 1})`);
                await yieldToBrowser();
                quadIndexes[tier] = buildQuadIndex(catalog, STAR_IDENTIFY_DEFAULTS.tiers[tier]);
            }
            return quadIndexes[tier];
        };
        // Join the names on, keyed by the classified-track index the overlay draws from.
        const joinNames = (entries) => {
            const identified = new Map();
            for (const [index, m] of entries) {
                const nm = names.get(m.hip);
                const label = nm?.name
                    || (nm?.greek ? `${nm.greek} ${nm.constellation}` : `HIP ${m.hip}`);
                identified.set(index, {
                    label, hip: m.hip, mag: m.mag, raDeg: m.raDeg, decDeg: m.decDeg,
                    dPx: m.dPx,
                    // A PROPER name (Altair, Deneb) - drawn more prominently than the Bayer
                    // and HIP-number fallbacks.
                    named: !!nm?.name,
                });
            }
            return identified;
        };
        const refreshSyncedCamera = () => {
            // A scoring run's solve covers ONE frame and is thrown away moments later. Re-baking a
            // camera the user synced from a whole clip onto it would swing their view for every
            // candidate a search tries, and leave it pointing at the last one.
            if (scoring) return;
            applySolveToCamera(myResult);
        };

        // A clip whose chart robustly extends well beyond the video frame is a PAN, and a
        // pan's chart carries time-accumulated stitching drift that no single plate model can
        // fit (the windowed-identification block in StarIdentify.js holds the measurements).
        // Such clips are identified per time window and the labels merged; everything else
        // takes the single whole-chart solve below, exactly as before.
        // The bounds the blind solve verifies within. On the 2D chart: the UNION of the video
        // rectangle and the map's bounding box (see below). On a sphere chart there is no video
        // rectangle - the chart is its own frame - so the stars' own extent is the field.
        const starBounds = (set) => {
            let bx0 = sphereChart ? Infinity : 0, by0 = sphereChart ? Infinity : 0;
            let bx1 = sphereChart ? -Infinity : (myResult.videoW || 0);
            let by1 = sphereChart ? -Infinity : (myResult.videoH || 0);
            for (const s of set) {
                if (s.x < bx0) bx0 = s.x;
                if (s.x > bx1) bx1 = s.x;
                if (s.y < by0) by0 = s.y;
                if (s.y > by1) by1 = s.y;
            }
            return {bx0, by0, bx1, by1};
        };
        const transforms = myResult.solved.transforms;
        if (!myResult.still && !sphereChart && myResult.videoW && transforms?.length > 1
            && chartSpansBeyondFrame(stars, myResult.videoW, myResult.videoH)) {
            const indexes = [];
            for (const tier of tierOrder) {
                indexes.push(await ensureIndex(tier));
                if (!fresh()) return;
            }
            const win = await solveFieldWindowed(stars, catalog, indexes, {
                videoW: myResult.videoW,
                videoH: myResult.videoH,
                transforms,
                totalFrames: transforms.length,
                solveOpts: commonSolveOpts,
                onWindowStatus: (k, n) => {
                    searchLabel = `window ${k}/${n}`;
                    setStatus(`matching window ${k}/${n}`);
                },
                shouldStop: () => !fresh(),
            });
            if (!win || !fresh()) return;
            if (win.ok) {
                myResult.identify = {
                    solved: win.primary.solved,
                    windowed: true,
                    // The surviving windows, for the per-frame pose lookup: each covers
                    // [w0, w1) in analysed-frame numbers and carries its own calibration.
                    windows: win.surviving.map((w) => ({w0: w.w0, w1: w.w1, solved: w.solved})),
                    partial: win.partial,
                    covered: win.covered,
                    report: win.windows,
                    identified: joinNames(win.labels),
                };
                refreshSyncedCamera();
                // The status zoom figure comes from the primary window; when the windows
                // disagree on plate scale beyond noise the baked FOV varies per frame, and
                // the status says so.
                const scales = win.surviving.map((w) => w.solved.pxPerDeg);
                const spread = (Math.max(...scales) - Math.min(...scales))
                    / Math.min(...scales);
                const uncovered = win.partial
                    ? " - frames " + win.covered.map(([a, b]) =>
                        `${myResult.frame0 + a}-${myResult.frame0 + b - 1}`).join(", ")
                        + " only"
                    : "";
                params.status = `identified ${myResult.identify.identified.size}`
                    + `/${stars.length} stars in ${win.surviving.length}`
                    + `/${win.windows.length} windows${uncovered}`
                    + (spread > 0.02 ? " - zoom varies across the pan" : "");
                if (!scoring) startCompletionFade();
                setRenderOne();
                return;
            }
            setStatus("no window solved - trying the whole chart");
            await yieldToBrowser();
        }

        let solved = null;
        const denseStill = myResult.still && stars.length > 200;
        const solveFullField = async () => {
            for (const tier of tierOrder) {
                await ensureIndex(tier);
                if (!fresh()) return;
                searchLabel = `tier ${tier + 1}`;
                setStatus(`matching against ${quadIndexes[tier].n} catalog quads (tier ${tier + 1})`);
                await yieldToBrowser();
                // The reference frame is frame-0 pixels, but a panning clip carries the star map
                // far beyond the frame-0 rectangle - stars that entered the view later live at
                // reference positions outside it, and confining the solver's bounds to the video
                // rect makes those stars unmatchable while still counting them in the consensus
                // denominator (a wide-range solve fails outright on exactly the map that has the
                // MOST evidence). The field is therefore the UNION of the video rectangle and the
                // map's own bounding box: never smaller than the frame - so a sparse or lopsided
                // sky cannot misstate a narrow field - and exactly as large as the pan made it.
                const {bx0, by0, bx1, by1} = starBounds(stars);
                const boundsPad = 12;
                solved = await solveField(stars, catalog, [quadIndexes[tier]], {
                    retryCompactQuads: myResult.still && !myResult.timelapse && !denseStill,
                    shouldStop: () => !fresh(),
                    ...(myResult.videoW ? {
                        center: [(bx0 + bx1) / 2, (by0 + by1) / 2],
                        width: Math.max(bx1 - bx0, by1 - by0),
                        bounds: [bx0 - boundsPad, by0 - boundsPad, bx1 + boundsPad, by1 + boundsPad],
                    } : {}),
                    ...commonSolveOpts,
                });
                if (!fresh()) return;
                if (solved.ok) break;
            }
        };
        // A strong bright-star match plus independent holdout evidence is enough.
        // Do not make a dense image wait for every faint detection to be identified.
        if (stars.length >= 100) {
            const {bx0, by0, bx1, by1} = starBounds(stars);
            solved = await solveFieldBrightFirst(stars, catalog, ensureIndex, tierOrder, {
                center: [(bx0 + bx1) / 2, (by0 + by1) / 2],
                width: Math.max(bx1 - bx0, by1 - by0),
                bounds: [bx0 - 12, by0 - 12, bx1 + 12, by1 + 12],
                ...commonSolveOpts,
                shouldStop: () => !fresh(),
                onSearch: ({cap, tier}) => {
                    searchLabel = `${cap} bright point sources, tier ${tier + 1}`;
                    setStatus(`matching ${searchLabel}`);
                },
            });
        }
        if (!fresh()) return;
        if (!denseStill && !solved?.ok) await solveFullField();
        if (!fresh()) return;
        if (!solved || !solved.ok) {
            // Bright samples for dense stills, or a failure ladder for other inputs.
            // A knife-edge input - one or two marginal tracks the solver
            // cannot digest - can starve quad generation while the field remains perfectly
            // solvable from its reliable core (measured: inputs that failed outright solved
            // from their 11-12 most persistent tracks). So retry on progressively smaller
            // views ranked by persistence. A capped view shrinks every consensus denominator
            // though, which makes acceptance structurally EASIER - so a view's solve may not
            // ship until certifySolve has re-verified its pose against the full input with
            // the full input's own arithmetic. Labels then come from that certification, so
            // a rescued solve still names every star the pose explains, not just the view.
            const boundsOpts = (set) => {
                const {bx0, by0, bx1, by1} = starBounds(set);
                return {
                    center: [(bx0 + bx1) / 2, (by0 + by1) / 2],
                    width: Math.max(bx1 - bx0, by1 - by0),
                    bounds: [bx0 - 12, by0 - 12, bx1 + 12, by1 + 12],
                };
            };
            // A dense still needs a bright-star sample large enough to span the field.
            // The small video retries can contain mostly planets and bloomed stars, while
            // ranking against thousands of faint sources rejects the bright stars as large.
            const rescueCaps = denseStill ? [50, 100, ...RESCUE_CAPS] : RESCUE_CAPS;
            for (const cap of rescueCaps) {
                if (stars.length <= cap) continue;
                const view = [...stars]
                    .sort((a, b) => b.n - a.n || a.mag - b.mag || a.index - b.index)
                    .slice(0, cap);
                setStatus(`${denseStill ? "matching" : "identify failed - retrying with"} the ${cap} `
                    + (myResult.still ? "brightest stars" : "most persistent stars"));
                await yieldToBrowser();
                let attempt = null;
                for (const tier of tierOrder) {
                    await ensureIndex(tier);
                    if (!fresh()) return;
                    searchLabel = `${cap}-star search, tier ${tier + 1}`;
                    attempt = await solveField(view, catalog, [quadIndexes[tier]], {
                        ...(myResult.videoW ? boundsOpts(view) : {}),
                        ...commonSolveOpts,
                    });
                    if (!fresh()) return;
                    if (attempt.ok) break;
                }
                if (!attempt?.ok) continue;
                const cert = certifySolve(attempt, stars, catalog, {
                    ...(myResult.still ? boundsOpts(stars) : {}),
                    ...commonSolveOpts,
                    refine: denseStill && cap >= 50,
                });
                if (!cert.ok) continue;
                solved = {...(cert.refinedSolve ?? attempt), matches: cert.matches, nImage: cert.nImage,
                    matchedFraction: cert.matchedFraction, rmsPx: cert.rmsPx,
                    tolPx: cert.tolPx, certifiedFromCap: cap};
                break;
            }
        }
        if (denseStill && !solved?.ok) {
            await solveFullField();
            if (!fresh()) return;
        }
        if (!solved || !solved.ok) {
            params.status = `identify failed: ${solved ? solved.reason : "no result"}`;
            // Too few stars for quads is what triples are for. Not on a scoring run, which
            // must not steer the camera.
            if (!scoring) await identifyByBrightTriples({auto: true});
            return;
        }

        myResult.identify = {solved,
            identified: joinNames(solved.matches.map((m) => [stars[m.image].index, m])),
            // The chart the plate solution is expressed in, when it is the sphere's: the
            // camera pose then goes pixel -> direction -> chart -> sky (sphereChartPose).
            chart: sphereChart ? sphereChart.chart : null};
        // Named stars are pixel <-> catalog correspondences, and on a known-lens run they are
        // used to CALIBRATE that lens: the hand-matched render is right to a few percent, the
        // stars say exactly. The user's projection type is kept; focal, centre and the
        // orientation are fitted, then widened to every star the frame holds.
        myResult.lensFit = myResult.timelapse
            ? fitTimelapseLens(myResult, catalog, solved, stars)
            : (sphereChart ? fitFisheyeLensFromCatalog(myResult, catalog, solved, stars) : null);
        refreshSyncedCamera();
        const raH = solved.centerRaDeg / 15;
        const identifiedSummary = solved.brightStarCap
            ? `${solved.matches.length}/${solved.nImage} bright stars from ${stars.length} detections`
            : `${solved.matches.length}/${stars.length} stars`;
        params.status = `identified ${identifiedSummary} - `
            + `field ${solved.fovDeg.toFixed(1)} deg at RA ${raH.toFixed(2)}h `
            + `Dec ${solved.centerDecDeg.toFixed(1)} deg, rms ${solved.rmsPx.toFixed(1)} px`
            + (solved.brightStarCap
                ? ` (${solved.brightStarCap}-star search; ${solved.validationMatches} independent checks)` : "")
            + (solved.certifiedFromCap
                ? ` (rescued from a ${solved.certifiedFromCap}-star retry, certified)` : "");
        // Not on a scoring run: that solve exists to produce one number for a search and is
        // discarded moments later, so animating the user's overlay for it would be three
        // seconds of motion advertising a result nobody asked to see.
        if (!scoring) startCompletionFade();
        setRenderOne();
    } catch (e) {
        // Only while this run still owns the state - a failure surfacing after a sitch change
        // must not write over the new sitch's status.
        if (fresh()) params.status = `identify failed: ${e?.message ?? e}`;
    } finally {
        // Deliberately NOT cleared: the quads stay on screen as the visible evidence for the
        // identification. Nothing misleading survives a failure either, since onCandidate only
        // ever fires for a hypothesis that passed verification - a failed solve verified none,
        // so there is nothing in the list to leave behind.
        setRenderOne();
    }
}

/**
 * Detect, solve, and classify over the In/Out (A-B) window.
 *
 * The window comes from abFrameRange, the same authority every other Sitrec analysis uses, so
 * moving the In/Out markers changes what this analyses in the way the user expects.
 *
 * opts.singleFrame analyses ONLY the frame on screen, on the same terms a still image is analysed:
 * one exposure of the sky, every detection presumed a star, nothing to classify as moving. It
 * exists for the tweak optimizer, which needs an answer per candidate in seconds - a full pass over
 * a 900-frame clip per candidate would be an afternoon. opts.quiet suppresses the blocking progress
 * overlay, which the same caller needs: it runs this repeatedly, and an input blocker flashing up
 * ten times would take the user's own Abort button away from them.
 */
export async function runStarTracker(opts = {}) {
    dismissedOverlayStatus = null;
    trackerHasWork = true;
    const session = beginVideoAnalysis(videoView()?.videoData, () => { aborted = true; });
    try { return await runStarTrackerAtResolution(opts); }
    finally { session.end(); }
}

async function runStarTrackerAtResolution(opts) {
    const singleFrame = !!opts.singleFrame;
    const quiet = !!opts.quiet;
    const view = videoView();
    if (!view || !view.videoData || running) return null;
    // Only the frames that show the clip. Before a delayed clip or after its end,
    // every frame would read the clip's first or last picture.
    const ab = abFrameRange(Sit.frames, 1);
    const shown = view.shownWindow(ab.frame0, ab.frame1);
    if (!shown || (singleFrame && view.outsideClip(Math.floor(par.frame)))) {
        params.status = singleFrame ? "the video has no frame at this time"
            : "the video has no frames between In and Out";
        return null;
    }
    running = true;
    manualStar.addOnTap = false;
    aborted = false;
    enough = false;

    // Everything this run is tied to, captured once at the start.
    //
    // The settings are SNAPSHOTTED rather than read per frame: the controls stay live during the
    // pass, so reading them each iteration would let a mid-run edit produce a result where the
    // first half of the clip was detected at one threshold and the second half at another - a
    // silently inconsistent dataset that looks like a normal one. The In point and the view's
    // lock-to-In flag are captured for the same reason: both change where a global frame number
    // reads from.
    //
    // The generation and videoData identity are captured for the reason a sitch load guards on
    // Globals.loadGeneration: this loop awaits the decoder hundreds of times, and a sitch reload
    // part-way through would otherwise finish against the OLD video and then restore par.frame
    // and attach its results over the new one.
    const generation = Globals.loadGeneration;
    const videoData = view.videoData;
    // The analysis must read the frames as recorded. Stabilize on Stars came from the solve that
    // this run replaces, so it goes off; it can be turned on again for the new solve.
    if (videoData.stabilizationAffine) videoData.clearStabilization();
    // The snapshot below trusts `calibration`; a same-sitch video swap must not let it carry
    // another video's plate scale into this analysis.
    dropCalibrationForOtherVideo(videoData);
    const ctx = {
        threshSigma: params.threshSigma,
        minArea: params.minArea,
        minObservations: params.minObservations,
        driftSignificance: params.driftSignificance,
        driftMinSigmas: params.driftMinSigmas,
        // The measured pixel-scale parameters, snapshotted with everything else. Split into the
        // options each stage understands: blob-scale apertures for the detector, and the
        // blob-scale association gate and artifact bound for the solver.
        calDetect: calibration ? {
            apertureRadius: calibration.apertureRadius,
            annulusInner: calibration.annulusInner,
            annulusOuter: calibration.annulusOuter,
        } : {},
        calSolve: {
            // Dropout tolerance is a DURATION: the same 0.3 s dropout spans twice the frames at
            // twice the frame rate, so a gap allowance fixed in frames fragments identical
            // footage differently across frame rates. The floor is ZERO, not one - at very low
            // frame rates even a single missing frame exceeds the tolerated duration, and a
            // floor of one would quietly tolerate a full second's gap at 1 fps. A zero gap
            // still links consecutive frames; it only refuses to coast across missing ones.
            trackMaxGap: Math.max(0,
                Math.round(STAR_SOLVE_DEFAULTS.trackMaxGap * (Sit.fps || 30) / 30)),
            ...(calibration ? {
                trackRadius: calibration.trackRadius,
                cameraFixedMaxRawSpan: calibration.cameraFixedMaxRawSpan,
            } : {}),
        },
        // The cluster gates are stated at the reference footage's scale: pixel radii assume its
        // plate scale, and the px-per-frame speed gates additionally assume its 30 fps - the
        // same object filmed at 60 fps moves half as far per frame. Both are scaled to what
        // THIS clip measures, or equivalent footage at another resolution or frame rate would
        // be classified differently. The plate-scale ratio comes from the measured PSF radius
        // directly - the derived trackRadius is CLAMPED for its own purposes, and a clamped
        // proxy would cap the scale at the clamp ratio.
        calCluster: (() => {
            // calibrateDetection sets trackRadius = 3 * rPsf, so the defaults' trackRadius of 6
            // corresponds to a reference PSF radius of 2 px.
            //
            // Bounded, because the PSF radius is only a PROXY for plate scale: zoom enlarges
            // blobs and separations and motion together, but defocus, haze or long exposure
            // enlarge only the blobs. The proxy cannot tell the two apart, so each gate is
            // bounded in the direction its own failure costs most. The SPEED gates exist to
            // reject solve drift, and over-scaling them rejects real movers - an accepted
            // 4000 px blob would scale the minimum speed ~18x - so they stay within a factor
            // of four of reference, where the proxy is more right than a fixed default. The
            // RADII fail the other way round: UNDER-scaling them rejects genuinely wide
            // formations on genuinely long lenses, while over-scaling merely widens a search
            // area that the velocity-agreement, light-count and drift gates still police - so
            // they follow the measurement twice as far.
            const raw = calibration ? calibration.rPsf / 2.0 : 1;
            const pxScaleRadii = Math.min(8, Math.max(0.5, raw));
            const pxScaleSpeed = Math.min(4, Math.max(0.5, raw));
            const fpsScale = 30 / (Sit.fps || 30);
            return {
                clusterRadius: STAR_CLUSTER_DEFAULTS.clusterRadius * pxScaleRadii,
                clusterAttachRadius: STAR_CLUSTER_DEFAULTS.clusterAttachRadius * pxScaleRadii,
                clusterVelocityFloor: STAR_CLUSTER_DEFAULTS.clusterVelocityFloor * pxScaleSpeed * fpsScale,
                clusterMinSpeed: STAR_CLUSTER_DEFAULTS.clusterMinSpeed * pxScaleSpeed * fpsScale,
            };
        })(),
        timing: clipTiming(view, Sit),
        applyAdjustments: !!params.applyAdjustments,
        stale: () => aborted || opts.signal?.aborted
            || Globals.loadGeneration !== generation
            || videoView() !== view
            || view.videoData !== videoData,
    };

    // A single-frame run analyses the frame on screen, clamped into the shown A-B window so it
    // cannot measure a frame the rest of the run would refuse to look at.
    const frame0 = singleFrame
        ? Math.max(shown[0], Math.min(shown[1], Math.floor(par.frame)))
        : shown[0];
    const frame1 = singleFrame ? frame0 : shown[1];
    const total = frame1 - frame0 + 1;
    const savedFrame = par.frame;

    // A still image on a video timeline (CVideoImageData) has ONE real frame however many the
    // timeline claims - detecting it hundreds of times over would be minutes of work for one
    // answer, and with no motion there is nothing to solve or classify: every detected point
    // is presumed a star, which is all a single exposure of the sky can honestly claim.
    // Established before the progress UI, which offers "Enough" only for a real multi-frame pass.
    //
    // A deliberate single-frame run is the same situation arrived at by choice rather than by the
    // source's nature - one exposure, nothing to compare it against - so it takes the same path.
    const still = videoData instanceof CVideoImageData || singleFrame;
    // A timelapse stack is a still whose detections are trail ENDS (see extractTimelapseTrails).
    // The Out frame is snapshotted with it: it is when the trails end.
    const timelapse = still && !singleFrame && !!params.fromTimelapse;
    let trailInfo = null;

    const wasPaused = par.paused;
    // The previous identification's quads describe the previous solve. A new analysis replaces
    // the map they were drawn against, so they go now rather than lingering over fresh results.
    liveQuads = [];
    // Same reasoning for the completion fade's end state: it hid the annotation this run is
    // about to produce.
    resetCompletionFade();
    // Set once the analysis has produced a result, so the finally can tell "finished" (park on the
    // first analysed frame, which is what the overlay now describes) from "aborted or failed"
    // (put the user back where they were, since nothing was produced to look at).
    let completed = false;

    try {
        // The detect pass steps par.frame itself, one analysed frame at a time. If normal playback
        // is running it advances the same counter, so the two interleave and frames get measured
        // out of order or skipped. Pause it, and hold the lock so nothing can resume mid-pass.
        //
        // Taken INSIDE the try, together with everything else that must be undone: acquiring the
        // lock before it would leave playback locked forever if the setup below threw.
        par.paused = true;
        par.pausedLock = true;

        // The later updateProgress calls need no guard: with no overlay shown they write to
        // hidden elements and do nothing. Only initProgress blocks input, and only hideProgress
        // un-blocks it, so those are the two that a quiet run must not make.
        //
        // "Enough" is only worth offering when there is more than one frame to stop short of,
        // and only while frames are being scanned - see where detection ends.
        const offerEnough = !still && total > 1;
        const showProgressOverlay = (withEnough) => initProgress({
            title: "Star Tracker",
            filename: `Analyzing frames ${frame0}-${frame1}`,
            showAbort: true,
            onAbort: () => { aborted = true; },
            showEnough: withEnough,
            onEnough: () => { enough = true; },
            enoughLabel: "Enough (solve what we have)",
        });
        if (!quiet) showProgressOverlay(offerEnough);

        const perFrame = [];
        let videoW = 0, videoH = 0;
        const rejectCounts = {};
        const rejectSamples = [];

        // Snapshot once so editing a mask while a worker runs cannot change the
        // meaning of its result. The same pixels feed extraction and verification.
        prepareStillForegroundMask(view);
        const maskNode = params.useMask ? NodeMan.get("videoMask", false) : null;
        const maskImage = starMaskSnapshot();
        const maskUsable = !!maskImage;
        const autoVideoMask = videoForegroundMaskEnabled(view);
        const foregroundMasks = startForegroundPreview(view, autoVideoMask);
        const foregroundMaskStats = {measured: 0, declined: 0};
        let stillMask = null;
        const masksBySize = new Map();
        const maskAtSize = (W, H) => {
            const key = `${W}x${H}`;
            if (!masksBySize.has(key)) masksBySize.set(key, detectionMaskFromAlpha(maskImage, W, H));
            return masksBySize.get(key);
        };

        const lastFrame = still ? frame0 : frame1;
        // The frame the run actually reached. Reported as the result's frame1 so the overlay and
        // the pose lookup, which both map a global frame to an index via frame0, describe the
        // clip that was measured rather than the one that was requested.
        let analysedLast = lastFrame;

        // The "too big to be a star" bound scales with SENSOR AREA: the default was
        // measured on 720p-class footage, and on a 12-megapixel astrophoto the saturated
        // disk of a first-magnitude star legitimately covers tens of thousands of pixels -
        // a fixed bound silently deletes exactly the brightest stars in the image.
        const dynMaxArea = (W, H) => Math.round(STAR_DETECT_DEFAULTS.maxArea
            * Math.max(1, (W * H) / (1276 * 720)));
        const detectOpts = (maxArea, W, H) => ({
            excludeMask: maskAtSize(W, H),
            autoMaskForeground: autoVideoMask,
            threshSigma: ctx.threshSigma,
            minArea: ctx.minArea,
            maxArea,
            ...ctx.calDetect,
        });

        // Everything that happens to a frame AFTER detection, shared by the parallel pass and
        // the synchronous one so the two cannot disagree. Runs strictly in frame order however
        // detections complete: perFrame is indexed by frame, and the first-200 cap on
        // rejectSamples makes even the tally order-sensitive. `det` is null for a frame that
        // yielded no pixels, else {sources, W, H, maxArea} carrying the settings detection ran
        // with - rejection must judge with the SAME maxArea the detector used, or the two
        // disagree about "huge" exactly when frames differ in size.
        const finalizeFrame = (f, det) => {
            // The playhead follows the FINISHED frames, not the decode. In the synchronous pass
            // the two are the same and this re-asserts what frameImage already set; in the
            // pipelined pass the decode runs ahead, and the video on screen must stay on the
            // frame the preview circles were measured on - drawing frame N's detections over
            // frame N+8 of a panning sky visibly misplaces every circle. The decode frontier
            // stays within the pipeline depth of this, comfortably inside the 30-frame cache
            // window the render loop maintains around par.frame.
            par.frame = f;
            if (!det) { perFrame.push([]); return; }
            if (det.foregroundMask) {
                foregroundMasks?.set(sourceFrameOf(ctx, f), det.foregroundMask);
                foregroundMaskStats.measured++;
                if (!det.foregroundMask.reliable) foregroundMaskStats.declined++;
            }
            if (still) stillMask = combineForegroundMask(det.foregroundMask, maskAtSize(det.W, det.H), det.W, det.H);
            // The WHOLE detector record is kept, not a trimmed copy. Stage 3's photometry reads
            // apertureFlux/apertureComplete/apertureContaminated off it, and stripping the object
            // down to positions silently demotes every magnitude to the biased isophotal fallback.
            // Rejection runs with the SAME settings detection did, or the two disagree about
            // minArea and quietly re-reject blobs the user's setting admitted. What gets
            // rejected, and why, is tallied onto the result - "why is that star not circled"
            // should be answerable by looking.
            const kept = [];
            for (const s of det.sources) {
                // Trail ends are not blobs: the blob tests (area, elongation) do not apply.
                const why = det.prefiltered ? null : rejectReason(s, {minArea: ctx.minArea, maxArea: det.maxArea});
                if (why) {
                    rejectCounts[why] = (rejectCounts[why] || 0) + 1;
                    if (rejectSamples.length < 200) {
                        rejectSamples.push({
                            why, f, x: Math.round(s.x), y: Math.round(s.y),
                            area: s.area, elongation: +s.elongation.toFixed(2),
                            peakSNR: +s.peakSNR.toFixed(1),
                        });
                    }
                } else {
                    kept.push(s);
                }
            }

            // Trail extraction has its own mask handling; ordinary detections
            // already excluded the mask before measuring background or sources.
            const accepted = kept;
            perFrame.push(accepted);

            // Live preview. `accepted` is handed over by reference rather than copied: the array
            // is freshly built each frame and only read by the draw, so a copy per frame would
            // be pure waste on a pass that already has thousands of frames to get through.
            if (params.showDuringAnalysis && ensureOverlay()) {
                // What SURVIVED, not what was detected: showing masked detections would make the
                // mask look like it was not working while it was.
                liveDetections = {frame: f, sources: accepted, W: det.W, H: det.H};
                setRenderOne();
            }
        };

        const tDetect = Date.now();
        let workerCount = 0;

        if (still || total <= 1 || !detectWorkersAvailable()) {
            // The synchronous pass: stills and single frames (one real detection, so a pool
            // would cost more than it saves) and environments with no Worker. Frame by frame,
            // exactly the shape the analysis always had.
            for (let f = frame0; f <= lastFrame; f++) {
                if (ctx.stale()) {
                    params.status = aborted ? "aborted" : "cancelled (video changed)";
                    return null;
                }
                // Tested at the TOP of the loop, and never on the first frame: it must also
                // short-circuit the `continue` taken when a frame yields no pixels, and a solve
                // needs at least one measured frame to have anything to say.
                if (enough && f > frame0) {
                    analysedLast = f - 1;
                    console.log(`Star Tracker: stopped early at frame ${analysedLast} of ${lastFrame}`);
                    break;
                }
                const done = f - frame0 + 1;
                params.status = still ? "detecting (still image)" : `detecting ${done}/${total}`;
                updateProgress({
                    percent: still ? 40 : (done / total) * DETECT_PROGRESS_END,
                    status: still ? "Detecting sources in the still image"
                        : `Detecting sources: ${done}/${total}`,
                });

                await yieldToBrowser();
                const px = await framePixels(view, f, ctx);
                if (!px) { perFrame.push([]); continue; }
                if (!videoW) { videoW = px.W; videoH = px.H; }

                if (timelapse) {
                    params.status = "finding star trails";
                    updateProgress({percent: 40, status: "Finding star trails and their centre of rotation"});
                    await yieldToBrowser();
                    trailInfo = extractTimelapseTrails(px, maskUsable ? maskNode : null);
                    if (!trailInfo.centre) {
                        params.status = `From timelapse: ${trailInfo.reason}`;
                        return null;
                    }
                    finalizeFrame(f, {sources: trailInfo.sources, W: px.W, H: px.H, prefiltered: true});
                    continue;
                }
                const maxArea = dynMaxArea(px.W, px.H);
                const detected = detectFrameSources(px.data, px.W, px.H, detectOpts(maxArea, px.W, px.H));
                finalizeFrame(f, {...detected, W: px.W, H: px.H, maxArea});
            }
        } else {
            // The pipelined pass. Decode stays HERE - the decoder, the canvas readback and
            // par.frame are all main-thread - and each decoded frame is handed to the worker
            // pool while the next one decodes, so decode and detection overlap and detection
            // itself runs across the cores. Nothing about a frame's ANSWER changes: the workers
            // run the same detectSources on the same bytes, and finalizeFrame runs in strict
            // frame order however the completions interleave.
            //
            // The decode runs AHEAD of the finished detections by at most the pool size plus a
            // small buffer - enough that no worker ever waits for pixels. The bound matters
            // twice over: each in-flight frame is a multi-megabyte RGBA buffer, and the
            // decoder's getImage purges its GOP cache outside a 30-frame window of the frame it
            // is asked for, so a decode frontier further ahead than that would fight the render
            // loop over the cache. The pool caps at 8, so the frontier stays well inside both.
            const results = new Map();   // frame index -> det record, null, or {retry: frame}
            let nextIdx = 0;             // the next frame index finalizeFrame is owed
            let dispatched = 0;          // frame indices handed to the pipeline so far
            let inFlight = 0;
            let maxInFlight = 1;         // grows once the pool exists and its size is known
            let workersBroken = false;
            // The completion gate. A single main flow waits on it, so one waiter at most.
            let wake = null;
            const wakeUp = () => { const w = wake; wake = null; if (w) w(); };
            const waitWake = () => new Promise((r) => { wake = r; });

            const announce = () => {
                params.status = `detecting ${nextIdx}/${total}`;
                updateProgress({
                    percent: (nextIdx / total) * DETECT_PROGRESS_END,
                    status: `Detecting sources: ${nextIdx}/${total}`,
                });
            };

            // Finalize every frame whose result has arrived, in order. A frame whose worker
            // failed is re-decoded and detected here on the main thread: its pixel buffer went
            // to the worker as a TRANSFER, so re-decoding is the recovery - same detector, same
            // answer, just slower.
            const settle = async () => {
                while (nextIdx < dispatched && results.has(nextIdx)) {
                    let det = results.get(nextIdx);
                    results.delete(nextIdx);
                    if (det && det.retry !== undefined) {
                        const px = await framePixels(view, det.retry, ctx);
                        if (px) {
                            const maxArea = dynMaxArea(px.W, px.H);
                            det = {...detectFrameSources(px.data, px.W, px.H,
                                detectOpts(maxArea, px.W, px.H)), W: px.W, H: px.H, maxArea};
                        } else {
                            det = null;
                        }
                    }
                    finalizeFrame(frame0 + nextIdx, det);
                    nextIdx++;
                    announce();
                }
            };

            // One real yield before the dispatch loop, so the progress dialog paints before the
            // first burst of decodes. After that the loop yields naturally: every wait on the
            // gate below is a macrotask boundary, which is when worker replies arrive and the
            // browser repaints - a per-frame yield here would put the ~4 ms setTimeout clamp
            // back into a loop this change exists to unblock.
            await yieldToBrowser();

            // The playhead moves to the analysed window BEFORE the first decode, then advances
            // per FINISHED frame in finalizeFrame while the decodes below run ahead of it
            // without touching it. It cannot be left where the user parked it: the render loop
            // purges the decoder's cache outside a 30-frame window of par.frame, so a playhead
            // far from frame0 would evict the very groups the first dispatches are decoding.
            par.frame = frame0;

            for (let f = frame0; f <= lastFrame; f++) {
                if (ctx.stale()) {
                    params.status = aborted ? "aborted" : "cancelled (video changed)";
                    // In-flight frames are pure waste now - stop burning cores on them.
                    terminateDetectWorkers();
                    return null;
                }
                // Tested at the TOP of the loop, and never on the first frame, exactly as the
                // synchronous pass tests it. Frames already handed to the pipeline still finish
                // in the drain below, so "Enough" keeps everything measured up to the click.
                if (enough && f > frame0) {
                    analysedLast = f - 1;
                    console.log(`Star Tracker: stopped early at frame ${analysedLast} of ${lastFrame}`);
                    break;
                }
                await settle();
                while (inFlight >= maxInFlight) { await waitWake(); await settle(); }

                const px = await framePixels(view, f, ctx, false);
                const idx = f - frame0;
                dispatched = idx + 1;
                if (!px) { results.set(idx, null); continue; }
                if (!videoW) { videoW = px.W; videoH = px.H; }
                const maxArea = dynMaxArea(px.W, px.H);

                // The pool is sized from the frames it will actually chew on - the memory bound
                // in workerCountFor needs real dimensions - so it cannot be built until the
                // first one is decoded.
                if (!workersBroken && !workerCount) {
                    try {
                        workerCount = ensureDetectPool(px.W, px.H);
                        maxInFlight = workerCount + 2;
                    } catch (e) {
                        console.warn("[StarTrack] detect worker pool failed to start; "
                            + "detecting on the main thread", e);
                        terminateDetectWorkers();
                        workersBroken = true;
                    }
                }
                if (workersBroken) {
                    // The synchronous pass's shape, one frame at a time, yield included.
                    await yieldToBrowser();
                    const detected = detectFrameSources(px.data, px.W, px.H, detectOpts(maxArea, px.W, px.H));
                    results.set(idx, {...detected, W: px.W, H: px.H, maxArea});
                    continue;
                }

                inFlight++;
                detectInPool(px.data, px.W, px.H, detectOpts(maxArea, px.W, px.H))
                    .then((detected) => { results.set(idx, {...detected, W: px.W, H: px.H, maxArea}); })
                    .catch((e) => {
                        // Rejected because the run went stale and tore the pool down: the loop
                        // has already returned, nothing will read this frame, and warning would
                        // blame a worker for an abort.
                        if (ctx.stale()) { results.set(idx, {retry: f}); return; }
                        if (!workersBroken) {
                            workersBroken = true;
                            console.warn("[StarTrack] detect worker failed; "
                                + "detecting remaining frames on the main thread", e);
                            // A broken pool can leave jobs parked on workers that will never
                            // answer. Tearing it down fails them all NOW, into this retry path,
                            // instead of hanging the pass on a reply that never comes.
                            terminateDetectWorkers();
                        }
                        results.set(idx, {retry: f});
                    })
                    .finally(() => { inFlight--; wakeUp(); });
            }

            // Drain: every dispatched frame is finalized before the solve reads perFrame.
            while (nextIdx < dispatched) {
                if (ctx.stale()) {
                    params.status = aborted ? "aborted" : "cancelled (video changed)";
                    terminateDetectWorkers();
                    return null;
                }
                await settle();
                if (nextIdx < dispatched && !results.has(nextIdx)) await waitWake();
            }
        }

        console.log(`[StarTrack] detect pass ${Date.now() - tDetect}ms `
            + `(${perFrame.length} frames, ${workerCount ? `${workerCount} workers` : "main thread"})`);

        // Scanning is over, so the per-frame preview stops owning the overlay - the solve stages
        // below have their own displays, and the draw order prefers this one. Cleared here rather
        // than in the finally, which only runs once the whole analysis has finished.
        //
        // Wiping the canvas as well as the state is the point: dropping the state alone stops it
        // being REDRAWN but leaves the last frame's circles painted, so they sit there through
        // stages they have nothing to do with, looking like live output.
        liveDetections = null;
        clearOverlayCanvas();

        if (ctx.stale()) {
            params.status = aborted ? "aborted" : "cancelled (video changed)";
            return null;
        }

        // Detection is over, and so is the only thing "Enough" can cut short: the solve below
        // already solves what we have. The overlay is shown again without the button rather than
        // leaving one that does nothing.
        if (!quiet && offerEnough) showProgressOverlay(false);

        // The camera-motion and star-map solves: most of a minute on a long clip, so they run in
        // a worker (see StarSolveJob.js) and the page stays live - the bar moves, Abort works.
        // Detection filled the bar to DETECT_PROGRESS_END; the solve fills it from there to where
        // the next stage starts, which is the lens fit's 96% when one follows, so the bar never
        // moves backwards.
        const solveTop = !still && (params.fitLens || fisheye.enabled) ? 96 : 99;
        const showSolveProgress = (stage, fraction) => {
            const pct = Math.floor(fraction * 100);
            setStatus(`solving ${pct}%`);
            updateProgress({
                percent: DETECT_PROGRESS_END + (solveTop - DETECT_PROGRESS_END) * fraction,
                status: `${stage === "chain" ? "Solving camera motion" : "Building star map"}: ${pct}%`,
            });
        };
        showSolveProgress("chain", 0);
        await yieldToBrowser();
        let solvedOut;
        try {
            solvedOut = await solveAfterDetectionOffThread(perFrame, {
                // On a still, single observations carry the whole claim, and two detections in
                // one frame are two stars by definition - so merging is off.
                minObservations: still ? 1 : ctx.minObservations,
                ...(still ? {starMergeRadius: 0} : {}),
                driftSignificance: ctx.driftSignificance,
                driftMinSigmas: ctx.driftMinSigmas,
                ...ctx.calSolve,
                frameRate: Sit.fps,
            }, {
                onProgress: showSolveProgress,
                shouldAbort: () => ctx.stale(),
                onYield: yieldToBrowser,
            });
        } catch (e) {
            // The solve threw, or its worker failed to load or crashed. Reported like any failed
            // run: the finally below takes the overlay down and releases playback.
            console.warn("[StarTrack] solve failed", e);
            if (ctx.stale()) return null;
            detachStarTrackCamera();
            result = null;
            Globals.starTrackerResult = undefined;
            params.status = `solve failed: ${e?.message ?? e}`;
            return null;
        }
        if (!solvedOut || ctx.stale()) {
            params.status = aborted ? "aborted" : "cancelled (video changed)";
            return null;
        }
        const {chain, solved} = solvedOut;

        // A still's solve covers one frame; the overlay indexes transforms by the CURRENT
        // slider position, and the image is the same at every one of them - so the single
        // transform is held across the whole nominal range.
        if (still) {
            const T0 = solved.transforms[0] ?? {A: [1, 0], B: [0, 0]};
            solved.transforms = Array.from({length: total}, () => T0);
        }

        // Stage 3b: fit the LENS and re-judge the classification on the sphere.
        //
        // Everything above stays exactly as it was. The 2D solve still decides which detections
        // belong to which track and still supplies the reference chart the overlay draws in -
        // it is good at both, and its ~10 px edge error is nothing next to a 6-24 px circle.
        // What it is not good enough for is deciding whether a star MOVED, because that same
        // 10 px is the whole measurement. So the geometry is redone here and only the verdict
        // is overwritten.
        //
        // Measured on the reference clip (a ~89 deg IR monocular, sky rotating about a pole just
        // past the top-right corner): the 2D model explains 84 of 129 star correspondences with
        // an 11.7 px worst case and reports ~70 real stars as moving; one rotation through the
        // fitted lens explains all of them under 2.5 px.
        let lensInfo = null;
        // A KNOWN lens beats a fitted one. When the look view is rendering through the Fisheye
        // mode, the user has already matched that lens to this footage by eye, and it is taken
        // as the camera's optics outright: no calibration scan, no gate - which matters,
        // because a mounted allsky camera never turns, and calibrateLens rightly refuses a
        // clip that does not exercise the lens.
        const size = [videoW, videoH];
        const knownLens = still ? null : fisheyeStarLens(size);
        if (timelapse) {
            lensInfo = timelapseLensInfo(solved, size, total);
            params.lensStatus = `${lensInfo.lens.source === "fisheye" ? "fisheye (Camera menu)" : "camera FOV"} `
                + `${LENS_PRESETS[lensInfo.lens.type]?.label ?? lensInfo.lens.type} as the seed; `
                + "Identify fits the lens from the trails";
        }
        if (!still && (knownLens || params.fitLens) && solved.tracks.length) {
            try {
                // Awaited, and handed a yield: the scans inside take tens of seconds on a
                // well-populated clip and this is the UI thread. Without it the page stops
                // answering for the duration - long enough that even tooling times out.
                let cal;
                if (knownLens) {
                    cal = {accepted: true, lens: knownLens, diagnostics: {source: "fisheye"}};
                    console.log(`[StarTrack] lens from the Fisheye render: ${knownLens.type}, `
                        + `f ${knownLens.focalPx.toFixed(1)} px, principal `
                        + `(${knownLens.principal[0].toFixed(1)}, ${knownLens.principal[1].toFixed(1)})`);
                } else {
                    const tLens = Date.now();
                    updateProgress({percent: 96, status: "Fitting camera lens"});
                    await yieldToBrowser();
                    cal = await calibrateLens(solved.tracks, solved.transforms.length,
                        [videoW, videoH], {
                            onYield: yieldToBrowser,
                            ...(params.showDuringAnalysis ? {
                                onProgress: (p) => { liveStage = {kind: "lens", ...p}; setRenderOne(); },
                            } : {}),
                        });
                    console.log(`[StarTrack] calibrateLens ${Date.now() - tLens}ms`);
                }
                if (cal.accepted) {
                    const lens = cal.lens;
                    const states = statesFromChain2D(solved.transforms, lens, size);
                    attachRays(solved.tracks, states, lens, size);

                    // CAMERA-FIXED ARTIFACTS ARE THE 2D PASS'S TO DECIDE, AND ITS ANSWER STANDS.
                    // classifyTracksSpherical has no artifact test, and a hot pixel holds its
                    // PIXEL position while the sky rotates - so on the sphere it sweeps, and
                    // re-judging it here would turn dust and a reticle into confident movers.
                    // They are also kept out of the fit: they are a large, perfectly coherent
                    // contaminant, which is the kind robust trimming handles worst.
                    const artifacts = new Set();
                    for (const c of solved.classified) {
                        if (c.klass === "cameraFixed") artifacts.add(c.index);
                    }

                    // The sky-rotation solve, in one of two forms. Free: an orientation per
                    // frame, off the UI thread and across a worker pool (on a dense field this
                    // stage used to be ~121 s of a ~150 s run, synchronous, with the page
                    // unresponsive throughout - Chrome offered to kill it repeatedly; the pool
                    // returns the same numbers, not merely close ones, see
                    // StarSphereSolvePool.js). Fixed camera: one axis and one rate for the
                    // whole clip - three unknowns, cheap enough to stay on this thread with a
                    // yield per iteration.
                    const fixedCam = params.fixedCamera;
                    const solveSky = (states0, exclude, note, pct0, pctSpan) => {
                        const common = {
                            exclude,
                            shouldAbort: () => ctx.stale(),
                            onProgress: (p) => {
                                updateProgress({
                                    percent: pct0 + pctSpan * (p.iteration - 1) / p.iterations,
                                    status: `${note.status}: iteration ${p.iteration}`,
                                });
                                noteSphereProgress(note.stage, p);
                            },
                        };
                        // Three unknowns make an iteration cheap, and the alternation with
                        // the map settles more slowly than the per-frame fit's - so it is
                        // given more of them rather than reported unconverged at 0.33 px.
                        return fixedCam
                            ? refineFixedAxisSpherical(solved.tracks, states0, lens, size,
                                {...common, onYield: yieldToBrowser, refineIterations: 40})
                            : refineGlobalSphericalAsync(solved.tracks, states0, lens, size, common);
                    };
                    const tSph = Date.now();
                    updateProgress({percent: 96.5, status: "Solving sky rotation"});
                    await yieldToBrowser();
                    let refined = await solveSky(states, artifacts,
                        {status: "Solving sky rotation: pass 1", stage: "Solving sky rotation (pass 1)"},
                        96.5, 1.5);
                    if (!refined) {
                        params.status = aborted ? "aborted" : "cancelled (video changed)";
                        return null;
                    }
                    console.log(`[StarTrack] ${fixedCam ? "refineFixedAxisSpherical" : "refineGlobalSpherical"}#1 `
                        + `${Date.now() - tSph}ms (${solved.tracks.length} tracks, `
                        + `${refined.iterations} iterations, converged=${refined.converged})`);
                    const classifyOpts = {
                        minObservations: ctx.minObservations,
                        driftSignificance: ctx.driftSignificance,
                        driftMinSigmas: ctx.driftMinSigmas,
                    };
                    let sph = classifyTracksSpherical(solved.tracks, refined.states, lens, size,
                        {...classifyOpts, exclude: artifacts});

                    // STAR-ONLY RE-SOLVE, as solveStarField does for the same reason: the first
                    // pass necessarily includes the movers, and those pull on the very
                    // orientations used to judge them. Re-solve on what looks like sky, then
                    // re-classify everything against that.
                    const notSky = new Set(artifacts);
                    for (const s of sph) if (s.klass !== "star") notSky.add(s.index);
                    const skyCount = solved.tracks.length - notSky.size;
                    if (skyCount >= 8) {
                        const tSph2 = Date.now();
                        updateProgress({percent: 98, status: "Re-solving on stars only"});
                        await yieldToBrowser();
                        const re = await solveSky(refined.states, notSky,
                            {status: "Re-solving on stars only", stage: "Re-solving on stars only"},
                            98, 1.0);
                        if (!re) {
                            params.status = aborted ? "aborted" : "cancelled (video changed)";
                            return null;
                        }
                        refined = re;
                        console.log(`[StarTrack] ${fixedCam ? "refineFixedAxisSpherical" : "refineGlobalSpherical"}#2 `
                            + `${Date.now() - tSph2}ms (${refined.iterations} iterations, `
                            + `converged=${refined.converged})`);
                        sph = classifyTracksSpherical(solved.tracks, refined.states, lens, size,
                            {...classifyOpts, exclude: notSky});
                    }

                    // Overwrite only the VERDICT and the numbers behind it. position, magnitude,
                    // rx/ry and everything the overlay and Identify read stay on the 2D chart.
                    let changed = 0;
                    for (const s of sph) {
                        const c = solved.classified[s.index];
                        if (!c) continue;
                        if (c.klass === "cameraFixed") continue;   // the 2D pass owns this verdict
                        if (c.klass !== s.klass) changed++;
                        // Keep the 2D verdict. Star IDENTIFICATION still consumes the 2D
                        // reference chart and is calibrated against the star set that chart
                        // produced; handing it the ~60 extra edge stars this fix recovers breaks
                        // its match consensus (measured on the reference clip: identify succeeded
                        // before, failed after). Until Identify is migrated to the spherical map
                        // it keeps the input it was tuned for. This decouples the two features
                        // rather than trading one regression for another. (A KNOWN fisheye lens
                        // is the exception - its 2D chart is meaningless, so identifyStars
                        // charts the sphere instead; see sphereIdentifyChart.)
                        c.klass2D = c.klass;
                        c.klass = s.klass;
                        c.totalDrift = s.totalDrift;
                        c.significance = s.significance;
                        c.sigma = s.sigma;
                    }
                    // A flat gnomonic chart of the settled map, for the star IDENTIFIER.
                    //
                    // Identify hashes quads with a planar-similarity-invariant code and verifies
                    // against a gnomonic field, so it needs a chart where great circles are
                    // straight. The 2D reference chart is not one - it carries the same edge warp
                    // that made the classification wrong - and handing it 60-odd newly-recovered
                    // EDGE stars, which is exactly what this feature does, pushed it past the
                    // point where it could hold consensus. Measured: identify succeeded before
                    // this change and failed after it, on the same clip.
                    const chartOut = gnomonicChart(solved.tracks.map((t) => t.ref), lens.focalPx);
                    const chart = chartOut.positions;

                    const fov = lensFOV(lens, size);
                    lensInfo = {lens, diagnostics: cal.diagnostics, changed, rms: refined.rms,
                        chart, chartCentre: chartOut.centre, states: refined.states,
                        // The render's roll is not part of the lens (the per-frame orientation
                        // absorbs it); the camera sync puts it back. Zero for a fitted lens.
                        rollDeg: knownLens ? fisheye.roll : 0};
                    const lensLabel = knownLens
                        ? `fisheye (Camera menu) ${LENS_PRESETS[lens.type]?.label ?? lens.type}`
                        : lens.type;
                    let fixedNote = "";
                    if (fixedCam && refined.axis) {
                        // The fitted rate against the sidereal rate gives the exposure interval
                        // the timeline implies - a check on the timelapse, not an assumption of
                        // it. The rotation axis is the celestial pole; whichever of its two ends
                        // lies in front of the camera is the one the footage can show.
                        const rateDeg = refined.ratePerFrame * 180 / Math.PI;
                        const siderealDegPerSec = 360 / 86164.0905;
                        const secondsPerFrame = rateDeg / siderealDegPerSec;
                        const ax = refined.axis;
                        const front = ax[2] >= 0 ? ax : [-ax[0], -ax[1], -ax[2]];
                        const polePx = rayToPixel(lens, front, size);
                        lensInfo.fixedAxis = {axis: ax, ratePerFrameDeg: rateDeg, secondsPerFrame,
                            polePx, f0: refined.f0};
                        fixedNote = `; fixed camera, sky ${rateDeg.toFixed(4)} deg/frame`
                            + ` (${secondsPerFrame.toFixed(1)} s/frame)`;
                        console.log(`[StarTrack] fixed camera: rate ${rateDeg.toFixed(5)} deg/frame = `
                            + `${secondsPerFrame.toFixed(2)} s/frame at the sidereal rate; celestial pole at `
                            + (polePx ? `(${polePx[0].toFixed(1)}, ${polePx[1].toFixed(1)}) px` : "no image")
                            + ` in analysed frame ${refined.f0}`);
                    }
                    // A known lens is described by its image circle, as the Camera menu does;
                    // lensFOV's frame-edge figure would quote the model well past the circle.
                    const fovNote = knownLens ? `${fisheye.fov.toFixed(1)} deg circle` : `${fov.hfov.toFixed(0)} deg`;
                    params.lensStatus = `${lensLabel}, ${fovNote}, rms ${refined.rms.toFixed(2)} px`
                        + (changed ? `, ${changed} reclassified` : "") + fixedNote;
                } else {
                    params.lensStatus = `not fitted: ${cal.reason}`;
                }
            } catch (e) {
                // A calibration failure must never take the whole analysis down with it - the 2D
                // result above is still a usable answer.
                console.warn("Star Track lens calibration failed", e);
                params.lensStatus = "failed (see console)";
            }
        } else if (!params.fitLens) {
            params.lensStatus = "off";
        }

        // Stage 4: the lights that move TOGETHER - an aircraft's flashing cluster - grouped into
        // objects that no individual track is good enough to establish. Meaningless for a
        // still: motion is the one thing a single exposure cannot show.
        updateProgress({percent: 99, status: "Grouping moving clusters"});
        await yieldToBrowser();
        const sigma = solved.classified.find((c) => c.sigma)?.sigma ?? 1;
        const clusters = still ? [] : groupMovingClusters(solved.tracks, solved.classified,
            solved.transforms, sigma, {...ctx.calSolve, ...ctx.calCluster});

        // Reference-frame positions of every observation, recomputed against the FINAL transforms.
        // The rx/ry stored during association were measured against the first refinement, and the
        // star-only re-solve moves the map afterwards - drawing a mover from those stale
        // coordinates displaces its marker from the object it is meant to be circling.
        for (const t of solved.tracks) {
            for (const o of t.obs) {
                const T = solved.transforms[o.f];
                if (!T) continue;
                const inv = invertTransform(T);
                if (!inv) continue;
                const [rx, ry] = applyTransform(inv, o.x, o.y);
                o.rx = rx; o.ry = ry;
            }
        }

        // The camera options registered by Sync Camera rest on the PREVIOUS solve - its
        // refToSky, its plate scale. Detach them before the result they describe is replaced,
        // or the heading stays selected but inert (the fresh result has no identify yet) and
        // the FOV keeps serving the old solve's zoom.
        detachStarTrackCamera();
        result = {frame0, frame1: analysedLast, generation, videoData, perFrame, chain, solved,
            clusters, videoW, videoH, still, rejectCounts, rejectSamples, lensInfo,
            foregroundMaskStats: autoVideoMask ? foregroundMaskStats : null,
            // A still's reference chart is its pixel grid. A stitched video chart
            // is not: do not apply a fixed frame mask to its transformed stars.
            visibilityMask: stillMask ? {
                data: stillMask, width: videoW, height: videoH,
                bounds: [0, 0, videoW, videoH],
            } : null,
            stoppedEarly: analysedLast < lastFrame,
            // The trails, for the lens fit: starts at the In frame, ends at the Out frame.
            timelapse: trailInfo ? {...trailInfo, startFrame: frame0, endFrame: frame1} : null};
        // Published for inspection and for other tools, the way camera motion publishes its own
        // per-video data on Globals.
        Globals.starTrackerResult = result;
        // The lens is a CAMERA property, so it is reported in the Camera menu too - and cleared
        // there when this run did not fit one, rather than leaving the previous clip's optics on
        // screen describing footage that is no longer loaded.
        updateCameraLensMenu(lensInfo, [videoW, videoH]);
        const counts = {};
        for (const c of solved.classified) counts[c.klass] = (counts[c.klass] || 0) + 1;
        params.status = trailInfo
            ? `${counts.star || 0} trail starts (timelapse): centre of rotation `
                + `(${trailInfo.centre[0].toFixed(0)}, ${trailInfo.centre[1].toFixed(0)}), `
                + `trails turn ${(trailInfo.spanRad * 180 / Math.PI).toFixed(2)} deg`
            : still
            ? `${counts.star || 0} stars (still image)`
            : `${counts.star || 0} stars, ${counts.moving || 0} moving`
                + (clusters.length ? `, ${clusters.length} light cluster${clusters.length > 1 ? "s" : ""}` : "")
                + `, sigma ${solved.classified[0] ? solved.classified[0].sigma.toFixed(2) : "?"} px`
                // Said out loud: these numbers came from part of the clip, and a reader comparing
                // them with a full pass needs to know that without going back to the console.
                + (result.stoppedEarly ? ` (stopped early, ${analysedLast - frame0 + 1}/${total} frames)` : "");
        ensureOverlay();
        if (autoVideoMask || (still && params.autoMaskForeground)) {
            NodeMan.get("videoMask", false)?.setShowMaskPreview(false);
        }
        completed = true;
        return result;
    } finally {
        running = false;
        // Hand the overlay back to the finished result (or to nothing). Cleared before the final
        // render below, or the preview's last frame would sit on screen over the real answer.
        liveDetections = null;
        liveStage = null;
        if (!quiet) hideProgress();
        // Release before touching par.paused, or the lock refuses our own restore.
        par.pausedLock = false;
        if (Globals.loadGeneration === generation) {
            // Park on the first analysed frame rather than wherever the user was: that frame is
            // the start of what was just measured, and the overlay is drawn for it. An abort
            // produced nothing to look at, so that case goes back where it came from.
            par.frame = completed ? frame0 : savedFrame;
        }
        // Stay paused after a completed run. Restoring "was playing" would immediately run the
        // video away from the frame we just parked on, which is the opposite of useful. This holds
        // for a quiet scoring run too: analysis is a "stop and look at this frame" operation, and
        // that is as true when a search asked for it as when the user did.
        if (!completed) par.paused = wasPaused;
        setRenderOne();
    }
}

// The view whose renderCanvas we have patched. Held as the view itself rather than a boolean:
// loading a new sitch builds a NEW video view, and a boolean would report the patch as installed
// while the new view went unhooked, leaving the overlay frozen on the last drawn frame.
let hookedView = null;

// The star circles as drawn THIS frame, in overlay-canvas pixels: {x, y, r, index}. Rebuilt on
// every overlay draw, so click hit-testing always tests against exactly what is on screen - the
// same transform, rescale and visibility filters, with no second copy of the mapping to drift.
let overlayStarHits = [];

/**
 * Toggle the clicked stars in or out of the working set: dimmed on the overlay, excluded from
 * Identify. One click, one outcome: if ANY of the clicked circles is still enabled the click
 * disables them all, otherwise it re-enables them all - a clump in mixed states unifies rather
 * than each circle flipping independently, which would swap the states forever without ever
 * reaching "all off".
 */
function toggleStarsEnabled(indices) {
    if (!result || !indices.length) return;
    if (!result.disabledStars) result.disabledStars = new Set();
    const editedResult = result, before = [...result.disabledStars];
    const disableAll = indices.some((ix) => !result.disabledStars.has(ix));
    for (const ix of indices) {
        if (disableAll) result.disabledStars.add(ix);
        else result.disabledStars.delete(ix);
    }
    const after = [...result.disabledStars];
    const restore = state => {
        editedResult.disabledStars = new Set(state);
        // A circle turned off leaves the manual fit, and one turned back on rejoins it.
        if (editedResult === result && editedResult.manualLabels?.size) applyManualLabels();
        setRenderOne();
    };
    UndoManager.add({description: "Toggle star selection", undo: () => restore(before), redo: () => restore(after)});
    restore(after);
}

// ---------------------------------------------------------------------------------------------
// Manual identification: name the circles by hand
// ---------------------------------------------------------------------------------------------
//
// A clip with only a few bright dots - planets and one or two stars in twilight - has too few
// stars for the blind identification. The user can see which dot is which, so a right-click on a
// circle names it, and a Ctrl/Cmd-click adds a circle where the tracker found none. When three
// enabled circles have names, the plate model is fitted to them (StarManualFit) and the camera
// is synced exactly as after a blind identification.

const D2R = Math.PI / 180;

// Named stars brighter than this, and above the horizon, are offered in the label menu. Any
// other star can be typed by name or HIP number.
const LABEL_MENU_MAG_LIMIT = 3.5;

/** The classified entry for a track index. */
function classifiedByIndex(r, index) {
    return r.solved.classified.find((c) => c.index === index) ?? null;
}

/** The observer for planet positions: the look camera, or the sitch origin before it is placed. */
function observerECEF() {
    const pos = NodeMan.get("lookCamera", false)?.camera?.position;
    if (pos && pos.lengthSq() > 1e12) return pos.clone();
    return LLAToECEFVD(new Vector3(Sit.lat, Sit.lon, 0));
}

/**
 * A planet's RA/Dec in the frame the star catalog uses: J2000 axes, seen from the observer
 * (the Moon's parallax is about a degree), and WITHOUT aberration - the camera sync adds
 * aberration to whatever the plate model says (getStarDirectionECEF), as it does for the stars.
 */
function planetRaDecJ2000(body, date, observerPos) {
    const lla = ECEFToLLAVD_radii(observerPos);
    const observer = new Astronomy.Observer(lla.x, lla.y, lla.z);
    const eq = Astronomy.Equator(body, date, observer, false, false);
    return {raDeg: eq.ra * 15, decDeg: eq.dec};
}

/**
 * Name a circle, or remove its name (entry null). One name belongs to one circle, so naming a
 * second circle "Jupiter" moves the name. Naming a circle that was clicked off turns it back on.
 */
function setStarLabel(index, entry) {
    const r = result;
    if (!r) return;
    const snapshot = () => ({labels: new Map(r.manualLabels ?? []), disabled: new Set(r.disabledStars ?? [])});
    const before = snapshot();
    const labels = new Map(before.labels), disabled = new Set(before.disabled);
    if (entry) {
        for (const [ix, e] of labels) if (e.label === entry.label) labels.delete(ix);
        labels.set(index, entry);
        disabled.delete(index);
    } else {
        labels.delete(index);
    }
    const after = {labels, disabled};
    const restore = (state) => {
        if (result !== r) return;
        r.manualLabels = new Map(state.labels);
        r.disabledStars = new Set(state.disabled);
        applyManualLabels();
    };
    UndoManager.add({description: entry ? "Name star" : "Remove star name",
        undo: () => restore(before), redo: () => restore(after)});
    restore(after);
}

/**
 * Fit the camera to the named circles, or say how many more names it needs.
 *
 * The circles' reference-chart positions are the image, and the frame centre is taken as the
 * optical axis - a pinhole camera with no lens distortion, which is all three points can
 * constrain. The fit replaces any earlier identification, and syncs the camera under the same
 * rule a blind identification does.
 */
function applyManualLabels() {
    const r = result;
    if (!r) return;
    const labels = r.manualLabels ?? new Map();
    const date = GlobalDateTimeNode.frameToDate(r.frame0);
    const observerPos = observerECEF();
    const points = [];
    for (const [index, e] of labels) {
        if (r.disabledStars?.has(index)) continue;
        const c = classifiedByIndex(r, index);
        if (!c?.position) continue;
        const sky = e.planet ? planetRaDecJ2000(e.planet, date, observerPos) : e;
        points.push({x: c.position[0], y: c.position[1], raDeg: sky.raDeg, decDeg: sky.decDeg,
            hip: e.hip ?? null, mag: e.mag, index, label: e.label});
    }
    const dropManualSolve = () => {
        if (!r.identify?.manual) return;
        r.identify = null;
        if (r.lensStatusBeforeManual !== undefined) params.lensStatus = r.lensStatusBeforeManual;
        // The camera was baked from the fit being withdrawn, and must not go on following it.
        releaseStarTrackCamera();
    };
    if (points.length < MANUAL_FIT_MIN_POINTS) {
        dropManualSolve();
        const need = MANUAL_FIT_MIN_POINTS - points.length;
        params.status = `${points.length} star${points.length === 1 ? "" : "s"} named - name `
            + `${need} more to fit the camera`;
        setRenderOne();
        return;
    }
    const solved = fitManualPlate(points, [r.videoW / 2, r.videoH / 2], r.videoW);
    if (!solved.ok) {
        dropManualSolve();
        params.status = `manual fit failed: ${solved.reason}`;
        setRenderOne();
        return;
    }
    r.identify = {
        solved,
        manual: true,
        chart: null,
        identified: new Map(points.map((p, k) => [p.index, {label: p.label, hip: p.hip,
            mag: p.mag, raDeg: p.raDeg, decDeg: p.decDeg, dPx: solved.matches[k].dPx, named: true}])),
    };
    // A catalog lens fit belongs to a blind identification of a fisheye run; the manual fit is
    // a pinhole model, so the pose must come from it alone.
    r.lensFit = null;
    // The analysis's own lens line comes back if the names drop below three again.
    if (r.lensStatusBeforeManual === undefined) r.lensStatusBeforeManual = params.lensStatus;
    const vfov = starTrackVfovDeg(solved, r.videoH);
    params.lensStatus = `manual: pinhole, vertical FOV ${vfov.toFixed(2)} deg, `
        + `from ${points.length} named stars`;
    applySolveToCamera(r);
    // Measured on the clip this was made for: the right names fit to 0.2 px, and the same names
    // with two swapped fit to 91 px. The warning threshold sits between, at 1% of the frame
    // height. It is not a lens model: on a strongly distorted lens, correctly named dots far
    // apart could exceed it, so it says "may".
    const suspect = solved.maxPx > 0.01 * r.videoH;
    params.status = `fitted to ${points.length} named stars - vertical FOV ${vfov.toFixed(2)} deg, `
        + `rms ${solved.rmsPx.toFixed(1)} px, worst ${solved.maxPx.toFixed(1)} px`
        + (suspect ? " - a name may be wrong" : "")
        + (solved.mirrored ? " - the video is a mirror image" : "");
    setRenderOne();
}

/**
 * Name a few bright dots from their triangles (StarTriples.js), for a clip with too few stars for
 * the quad solver. The catalog is made for the In frame's time and place: the planets and the
 * stars brighter than tripleMagLimit that are above the horizon. A triple may be no wider than
 * the camera's widest angle, its diagonal field of view. The names it finds fit the camera as
 * names given by hand do (applyManualLabels), as one undo step.
 *
 * opts.auto: run because the quad solve failed. Names that the user gave are then left alone,
 * and the triples are not tried. Only a confirmed match is applied to the scene.
 */
export async function identifyByBrightTriples(opts = {}) {
    dismissedOverlayStatus = null;
    if (!await ensureCandidateStars()) return false;
    const r = result;
    if (!r) {
        params.status = "run Find Candidate Stars first";
        setRenderOne();
        return false;
    }
    resetCompletionFade();
    const fresh = () => result === r && videoView()?.videoData === r.videoData
        && Globals.loadGeneration === r.generation;
    const unconfirmed = reason => {
        if (!fresh()) return false;
        params.status = unconfirmedIdentificationStatus(r, reason);
        if (r.videoData._templateStarSetupPending) {
            r.videoData._templateViewingStatus = 'Not set: stars not reliably identified';
        }
        // No fade: the star circles stay, so they can be right-clicked and named by hand.
        setRenderOne();
        return false;
    };
    const userNamed = [...(r.manualLabels?.values() ?? [])].some((e) => e.source !== "triples");
    if (opts.auto && userNamed) {
        params.status = 'Catalog search inconclusive; existing star names kept';
        setRenderOne();
        return false;
    }
    let data;
    try {
        data = await ensureIdentifyData();
    } catch (e) {
        params.status = `star catalog failed to load: ${e?.message ?? e}`;
        return false;
    }
    if (!fresh()) return false;
    const {catalog, names} = data;
    const date = GlobalDateTimeNode.frameToDate(r.frame0);
    const observerPos = observerECEF();
    const up = observerPos.clone().normalize();
    // The same horizon test as the label menu, unless the place or the time is not certain.
    const above = params.tripleAboveHorizon
        ? (raDeg, decDeg) => getStarDirectionECEF(raDeg * D2R, decDeg * D2R, date).dot(up) > -0.02
        : () => true;
    const limit = params.tripleMagLimit;
    const objects = [];
    // Planet positions depend on the date. A template's placeholder date cannot
    // identify a planet and then be replaced by a different inferred date.
    const timeKnown = !Sit.templateSource || templateConstraints(Sit, templateContextSnapshot()).timeKnown;
    for (const body of timeKnown ? PLANET_LABELS : []) {
        if (body === "Moon") continue;              // a disk, not a point of light
        const mag = Astronomy.Illumination(body, date).mag;
        if (!(mag <= limit)) continue;
        const {raDeg, decDeg} = planetRaDecJ2000(body, date, observerPos);
        if (above(raDeg, decDeg)) objects.push({label: body, planet: body, raDeg, decDeg, mag});
    }
    for (let i = 0; i < catalog.n; i++) {
        if (!(catalog.mag[i] <= limit)) continue;
        const raDeg = catalog.ra[i] / D2R, decDeg = catalog.dec[i] / D2R;
        if (!above(raDeg, decDeg)) continue;
        const hip = catalog.hip[i];
        objects.push({label: names.get(hip)?.name ?? `HIP ${hip}`, hip, raDeg, decDeg, mag: catalog.mag[i]});
    }
    // Also a track that the classifier set aside as incoherent, but that was seen in nearly every
    // frame and scatters only a little. On a sparse field seen through a wide lens, the flat model
    // leaves a steady star slightly off: Mars on the Jupiter clip was seen in all 197 frames and
    // scattered 0.66 px, against a limit of 0.6 px.
    const nFrames = r.solved.transforms.length;
    const minObservations = minimumIdentifyObservations(nFrames, r.still);
    const nearlySteady = (c) => (c.klass2D ?? c.klass) === "incoherent" && c.n >= 0.9 * nFrames
        && Number.isFinite(c.scatter) && c.scatter <= 0.001 * r.videoH;
    const stars = r.solved.classified
        .filter((c) => ((c.klass2D ?? c.klass) === "star" || nearlySteady(c)) && c.position
            && (c.manual || c.n >= minObservations)
            && !r.disabledStars?.has(c.index) && (Number.isFinite(c.magnitude) || c.manual))
        // With the point-source measurements, as for identify: they say which candidate stars
        // are the brightest point sources, and only those take part (maxCandidateStars).
        .map((c) => ({x: c.position[0], y: c.position[1], mag: c.magnitude, index: c.index,
            ...pointSourceStats(r.solved.tracks[c.index])}));
    if (stars.length < 4) return unconfirmed(`only ${stars.length} persistent candidate stars; at least 4 are needed`);
    const vfov = NodeMan.get("lookCamera", false)?.camera?.fov ?? 60;
    const maxFovDeg = 2 * Math.atan(Math.tan(vfov * D2R / 2) * Math.hypot(1, r.videoW / r.videoH)) / D2R;
    const taking = Math.min(stars.length, TRIPLE_DEFAULTS.maxCandidateStars);
    const starCount = taking < stars.length
        ? `the ${taking} best of ${stars.length} candidate stars` : `${stars.length} candidate stars`;
    setStatus(`Checking bright-star patterns: ${starCount}, ${objects.length} objects `
        + `brighter than mag ${limit}${params.tripleAboveHorizon ? " above the horizon" : " in the whole sky"}`);
    await yieldToBrowser();
    if (!fresh()) return false;

    // In a worker, behind the Star Tracker's progress window, which can stop it. Building the
    // catalog triples is about a sixth of the time, matching the rest.
    let aborted = false;
    initProgress({title: "Bright Triples", filename: `${objects.length} objects, ${starCount}`,
        showAbort: true, onAbort: () => { aborted = true; }});
    const t0 = performance.now();
    let res;
    try {
        res = await identifyBrightTriplesOffThread(
            {stars, objects, width: r.videoW, height: r.videoH, maxFovDeg, visibilityMask: r.visibilityMask},
            {
                onProgress: (stage, f) => updateProgress(stage === "catalog"
                    ? {percent: 15 * f, status: "Making the triangles of bright objects"}
                    : {percent: 15 + 85 * f, status: "Matching the triangles of candidate stars"}),
                shouldAbort: () => aborted || !fresh(),
            });
    } catch (e) {
        return unconfirmed(`bright-star search could not finish: ${e?.message ?? e}`);
    } finally {
        hideProgress();
    }
    const ms = performance.now() - t0;
    if (!res) {
        return unconfirmed('bright-star search stopped');
    }
    if (!fresh()) return false;
    // The inputs too, so a run that names the wrong objects can be checked from the console.
    r.tripleReport = {...res, maxFovDeg, magLimit: limit, aboveHorizon: params.tripleAboveHorizon, ms, date, observer: ECEFToLLAVD_radii(observerPos),
        objects: objects.map(({label, raDeg, decDeg, mag}) => ({label, raDeg, decDeg, mag})), stars};
    const assessment = assessBrightTripleIdentification(res, r.videoW, r.videoH);
    r.tripleReport.assessment = {accepted: assessment.accepted, reason: assessment.reason};
    if (!assessment.accepted) return unconfirmed(assessment.reason);

    const labels = new Map();
    for (const {star, object} of res.best.matches) {
        labels.set(star.index, object.planet
            ? {label: object.label, planet: object.planet, named: true, source: "triples"}
            : {label: object.label, hip: object.hip, raDeg: object.raDeg, decDeg: object.decDeg,
                mag: object.mag, named: true, source: "triples"});
    }
    // A named track that is not a star circle becomes one: names and clicks are drawn on star
    // circles only. Undo puts its class back.
    const promoted = res.best.matches.map((m) => classifiedByIndex(r, m.star.index))
        .filter((c) => c && (c.klass2D ?? c.klass) !== "star")
        .map((c) => ({c, klass: c.klass, klass2D: c.klass2D}));
    const setPromoted = (on) => {
        for (const p of promoted) {
            p.c.klass = on ? "star" : p.klass;
            if (p.klass2D !== undefined) p.c.klass2D = on ? "star" : p.klass2D;
        }
    };
    const before = {labels: new Map(r.manualLabels ?? []), disabled: new Set(r.disabledStars ?? []), promoted: false};
    const after = {labels, disabled: before.disabled, promoted: true};
    const restore = (state) => {
        if (result !== r) return;
        r.manualLabels = new Map(state.labels);
        r.disabledStars = new Set(state.disabled);
        setPromoted(state.promoted);
        applyManualLabels();
    };
    UndoManager.add({description: "Identify Bright Triples", undo: () => restore(before), redo: () => restore(after)});
    restore(after);
    params.status = `Identified ${res.best.nMatched} stars with Bright Triples; `
        + `rms ${assessment.fit.rmsPx.toFixed(1)} px`;
    startCompletionFade();
    setRenderOne();
    return true;
}

/**
 * The centre of the point of light nearest a click, in analysed-frame pixels, or the click
 * itself when nothing there stands out from the background. A click on a small dot in a scaled
 * video view is easily several video pixels off, which is a large error for a fit to three dots.
 */
function snapToPointSource(view, r, vx, vy) {
    const vd = view.videoData;
    if (view.outsideClip(Math.round(par.frame))) return [vx, vy];
    const f = view.streamFrame(Math.round(par.frame));
    const img = vd?.getImage?.(f);
    if (!img?.width) return [vx, vy];
    const px = view.getFramePixels(img, f, !!params.applyAdjustments);
    if (!px) return [vx, vy];
    const sx = px.W / r.videoW, sy = px.H / r.videoH;
    const cx = Math.round(vx * sx), cy = Math.round(vy * sy);
    const R = Math.max(4, Math.round(12 * sx));
    const lum = (x, y) => {
        const k = (y * px.W + x) * 4;
        return 0.299 * px.data[k] + 0.587 * px.data[k + 1] + 0.114 * px.data[k + 2];
    };
    const values = [];
    let peak = -1, peakX = cx, peakY = cy;
    for (let y = Math.max(0, cy - R); y <= Math.min(px.H - 1, cy + R); y++) {
        for (let x = Math.max(0, cx - R); x <= Math.min(px.W - 1, cx + R); x++) {
            const v = lum(x, y);
            values.push(v);
            if (v > peak) { peak = v; peakX = x; peakY = y; }
        }
    }
    if (!values.length) return [vx, vy];
    values.sort((a, b) => a - b);
    const background = values[values.length >> 1];
    if (peak - background < 12) return [vx, vy];
    // Centroid of everything above half the peak's height over the background, near the peak.
    const half = background + (peak - background) / 2;
    const rc = Math.max(2, Math.round(4 * sx));
    let sw = 0, swx = 0, swy = 0;
    for (let y = Math.max(0, peakY - rc); y <= Math.min(px.H - 1, peakY + rc); y++) {
        for (let x = Math.max(0, peakX - rc); x <= Math.min(px.W - 1, peakX + rc); x++) {
            const w = lum(x, y) - half;
            if (w <= 0) continue;
            sw += w; swx += w * x; swy += w * y;
        }
    }
    if (sw <= 0) return [vx, vy];
    return [swx / sw / sx, swy / sw / sy];
}

/**
 * Add a star circle at an overlay-canvas point, on the frame on screen. It goes into the solve
 * as a star seen once, at the place the click maps to on the reference chart, so it is drawn on
 * every frame with the other stars and can be named like them.
 */
function addStarAt(ox, oy) {
    const r = result, view = videoView();
    if (!r || !view) return;
    const i = Math.round(par.frame) - r.frame0;
    const T = r.solved.transforms[i];
    const inv = T ? invertTransform(T) : null;
    if (!inv) {
        params.status = "go to a frame between In and Out to add a star";
        setRenderOne();
        return;
    }
    const rsx = r.videoW ? view.videoWidth / r.videoW : 1;
    const rsy = r.videoH ? view.videoHeight / r.videoH : 1;
    const [dx, dy] = view.canvasToVideoCoords(ox, oy);
    // The snap reads the picture on screen, so it works where the click is. On a stabilized
    // picture the result is then taken back to the frame as recorded, where the tracks live.
    let [vx, vy] = snapToPointSource(view, r, dx / rsx, dy / rsy);
    const stab = displayedStabilization(view);
    const unstab = stab && invertAffine(stab);
    if (unstab) {
        const [ux, uy] = applyAffine(unstab, vx * rsx, vy * rsy);
        vx = ux / rsx;
        vy = uy / rsy;
    }
    const [rx, ry] = applyTransform(inv, vx, vy);
    const index = r.solved.tracks.length;
    const track = {obs: [{f: i, x: vx, y: vy, rx, ry}], manual: true};
    // On a run with a fitted lens the circles are placed on the sphere, from each track's
    // direction; give the new one a direction too.
    const st = r.lensInfo?.states?.[i];
    if (st && r.lensInfo.lens) {
        const ref = frameToRef(st, r.lensInfo.lens, vx, vy, [r.videoW, r.videoH]);
        if (ref) track.ref = ref;
    }
    const entry = {index, klass: "star", position: [rx, ry], magnitude: NaN, n: 1,
        first: i, last: i, manual: true};
    const add = () => {
        r.solved.tracks[index] = track;
        if (!r.solved.classified.includes(entry)) r.solved.classified.push(entry);
        params.status = Globals.isMobile ? "Star added. Touch and hold it for options."
            : "star added - right-click it for its menu";
        setRenderOne();
    };
    const remove = () => {
        const k = r.solved.classified.indexOf(entry);
        if (k >= 0) r.solved.classified.splice(k, 1);
        if (r.manualLabels?.delete(index) && result === r) applyManualLabels();
        setRenderOne();
    };
    UndoManager.add({description: "Add star", undo: remove, redo: add});
    add();
}

/**
 * The right-click menu on a star circle: everything that can be done to that point. Name it as a
 * planet or a star, or remove its name; leave it out of the identification or put it back (the
 * same group a click toggles); delete it, when it is a circle added by hand.
 *
 * @param {number[]} group - the circles under the pointer, nearest first: the nearest is named
 */
async function showStarMenu(group, clientX, clientY) {
    const r = result;
    if (!r) return;
    const index = group[0];
    let data;
    const loading = "loading star catalog", statusBefore = params.status;
    try {
        if (!catalogPromise) setStatus(loading);
        data = await ensureIdentifyData();
    } catch (e) {
        params.status = `star catalog failed to load: ${e?.message ?? e}`;
        return;
    }
    if (params.status === loading) setStatus(statusBefore);
    if (result !== r) return;
    const {catalog, names} = data;
    const current = r.manualLabels?.get(index);
    const menu = Globals.menuBar?.createStandaloneMenu(
        current ? `Star: ${current.label}` : "Star circle", clientX, clientY, true, true);
    if (!menu) return;

    // Only what is above the horizon at the sitch's time and place: that is a short list, and a
    // name below the horizon cannot be the dot. Typing still reaches everything.
    const date = GlobalDateTimeNode.frameToDate(r.frame0);
    const observerPos = observerECEF();
    const up = observerPos.clone().normalize();
    const above = (raDeg, decDeg) => getStarDirectionECEF(raDeg * D2R, decDeg * D2R, date).dot(up) > -0.02;
    const options = {"(choose a name)": ""};
    for (const body of PLANET_LABELS) {
        const {raDeg, decDeg} = planetRaDecJ2000(body, date, observerPos);
        if (above(raDeg, decDeg)) options[body] = body;
    }
    for (const s of brightNamedStars(catalog, names, LABEL_MENU_MAG_LIMIT)) {
        if (above(s.raDeg, s.decDeg)) options[`${s.name} (mag ${s.mag.toFixed(1)})`] = s.name;
    }

    const apply = (text) => {
        const res = resolveSkyLabel(text, catalog, names);
        if (res.error) {
            params.status = res.error;
            setRenderOne();
            return false;
        }
        setStarLabel(index, res.planet
            ? {label: res.planet, planet: res.planet, named: true}
            : {label: res.label, hip: res.hip, raDeg: res.raDeg, decDeg: res.decDeg, mag: res.mag,
                named: true});
        return true;
    };
    const pick = {name: "", other: ""};
    menu.add(pick, "name", options).name("Name")
        .tooltip("The planets, and the named stars brighter than magnitude "
            + `${LABEL_MENU_MAG_LIMIT}, that are above the horizon at the start of the analysed range.`)
        .onChange((v) => { if (v && apply(v)) menu.destroy(); });
    menu.add(pick, "other").name("Other name")
        .tooltip("Type any star's name, or its Hipparcos number as \"HIP 49669\", then press Enter. "
            + "The start of a name is enough when only one star name starts that way.")
        .onFinishChange((v) => { if (v && apply(v)) menu.destroy(); });
    if (current) {
        menu.add({run: () => { menu.destroy(); setStarLabel(index, null); }}, "run")
            .name("Remove name");
    }
    const anyOn = group.some((ix) => !r.disabledStars?.has(ix));
    menu.add({run: () => { menu.destroy(); toggleStarsEnabled(group); }}, "run")
        .name(anyOn ? "Leave out of identification" : "Use in identification")
        .tooltip(anyOn
            ? "Dim this circle and leave it out of Identify Stars and of a fit to names. A plain click does the same."
            : "Put this circle back into the identification. A plain click does the same.");
    if (classifiedByIndex(r, index)?.manual) {
        menu.add({run: () => { menu.destroy(); deleteStarCircle(index); }}, "run")
            .name("Delete Point")
            .tooltip("Delete this circle, which you added by hand. Undo puts it back.");
    }
    menu.open();
}

/** Delete a circle added by hand, with its name. One undo step. */
function deleteStarCircle(index) {
    const r = result;
    const entry = r && classifiedByIndex(r, index);
    if (!entry?.manual) return;
    const label = r.manualLabels?.get(index) ?? null;
    const wasOff = !!r.disabledStars?.has(index);
    const remove = () => {
        if (result !== r) return;
        const k = r.solved.classified.indexOf(entry);
        if (k >= 0) r.solved.classified.splice(k, 1);
        r.disabledStars?.delete(index);
        if (r.manualLabels?.delete(index)) applyManualLabels();
        else params.status = "circle deleted";
        setRenderOne();
    };
    const restore = () => {
        if (result !== r) return;
        if (!r.solved.classified.includes(entry)) r.solved.classified.push(entry);
        if (wasOff) (r.disabledStars ??= new Set()).add(index);
        if (label) {
            (r.manualLabels ??= new Map()).set(index, label);
            applyManualLabels();
        }
        setRenderOne();
    };
    UndoManager.add({description: "Delete star circle", undo: restore, redo: remove});
    remove();
}

/** The overlay canvas, created lazily over the video view, and hooked to redraw each frame. */
function ensureOverlay() {
    const view = videoView();
    if (!view || !view.div) return false;

    if (!overlay || overlay.parentNode !== view.div) {
        overlay = document.createElement("canvas");
        overlay.style.cssText =
            "position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:100";
        if (Globals.isMobile) overlay.style.zIndex = "54"; // Keep touch instructions above the markers.
        view.div.appendChild(overlay);
        overlayCtx = overlay.getContext("2d");

        statusDismissButton?.remove();
        statusDismissButton = document.createElement("button");
        statusDismissButton.type = "button";
        statusDismissButton.dataset.starTrackerDismiss = "";
        statusDismissButton.textContent = "×";
        statusDismissButton.title = "Dismiss star tracker results";
        statusDismissButton.setAttribute("aria-label", "Dismiss star tracker results");
        statusDismissButton.style.cssText = "position:absolute;bottom:8px;right:8px;width:22px;height:22px;"
            + "padding:0;border:0;border-radius:3px;background:rgba(0,0,0,0.65);color:#e6e6e6;"
            + "font:18px sans-serif;cursor:pointer;z-index:101;pointer-events:auto";
        if (Globals.isMobile) {
            Object.assign(statusDismissButton.style, {width: "40px", height: "40px", fontSize: "24px"});
        }
        statusDismissButton.hidden = true;
        for (const type of ["pointerdown", "pointerup", "dblclick"]) {
            statusDismissButton.addEventListener(type, event => event.stopPropagation());
        }
        statusDismissButton.addEventListener("click", event => {
            event.stopPropagation();
            dismissedOverlayStatus = params.status;
            statusDismissButton.hidden = true;
            setRenderOne();
        });
        view.div.appendChild(statusDismissButton);
    }

    if (!view._starTrackInteraction) {
        const local = e => {
            const rect = overlay.getBoundingClientRect();
            return [e.clientX - rect.left, e.clientY - rect.top];
        };
        // Nearest circle first, so a right-click on overlapping circles names the one aimed at.
        const hits = e => {
            const [x, y] = local(e);
            return starHitsAt(overlayStarHits, x, y, e)
                .sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y))
                .map(h => h.index);
        };
        let clicked = [], addAt = null;
        view._starTrackInteraction = registerSurfaceInteraction(view.canvas, {
            id: "starTracker:circles", model: view, view, content: false, profile: "stars",
            enabled: () => !!result && !!overlay && overlay.parentNode === view.div,
            intent: {kind: "pending", priority: 30},
            // Sitrec's gestures for points (GestureActions.js): Ctrl/Cmd-click adds one, as in
            // Manual Tracking and Ground Track, and right-click opens a point's menu. Off a circle,
            // a Ctrl/Cmd-click is ours. A plain click on a circle toggles it in or out of the
            // identification: the quick way to leave many out, and the menu offers the same.
            hitTest: e => manualStar.addOnTap || hits(e).length || commandModifier(e) ? {} : null,
            // The right-click menu only over a circle; elsewhere the video's own menu stays.
            hitSurface: e => hits(e).length > 0,
            begin: e => {
                clicked = manualStar.addOnTap ? [] : hits(e);
                addAt = manualStar.addOnTap || (!clicked.length && commandModifier(e)) ? local(e) : null;
            },
            click: () => {
                if (!addAt) return toggleStarsEnabled(clicked);
                if (manualStar.addOnTap) {
                    const [x, y] = view.canvasToVideoCoords(...addAt);
                    if (!(x >= 0 && y >= 0 && x < view.videoWidth && y < view.videoHeight)) {
                        showViewMessage(view, "Tap inside the picture.", {wrap: true});
                        return;
                    }
                    manualStar.addOnTap = false;
                }
                addStarAt(...addAt);
            },
            contextMenu: e => {
                const group = hits(e);
                if (group.length) showStarMenu(group, e.clientX, e.clientY);
            },
        });
    }

    // Redraw after the view has painted the frame, so the circles land on the frame they describe.
    if (hookedView !== view && typeof view.renderCanvas === "function") {
        hookedView = view;
        const original = view.renderCanvas.bind(view);
        view.renderCanvas = (frame) => {
            original(frame);
            // While a run is scanning, the live preview OWNS the overlay. `result` may still hold
            // the previous analysis, and letting it paint here would fight the preview frame by
            // frame - two different passes' circles alternating on screen.
            if (liveDetections) drawLiveDetections();
            else if (liveStage) drawLiveStage();
            else if (result) drawStarTrackerOverlay();
        };
    }
    return true;
}

const COLORS = {
    star: "#2bff7a",
    moving: "#ff2a2a",
    cameraFixed: "#ffc400",
    incoherent: "#8a8a8a",
    cluster: "#ff9500",
    // Transient views of the solver working, deliberately unlike any classification colour: none
    // of these is a verdict about anything on screen.
    quad: "#4db8ff",
    lens: "#ff5edb",
    sphere: "#7cf6ff",
    // The status line. Deliberately neutral: it describes the RUN, not anything on screen, so it
    // must not read as a verdict about a circle near it.
    status: "#e6e6e6",
    // A name the user gave a circle, unlike the catalog's white so the two are told apart.
    manualName: "#ffe14d",
};

// How many wrapped lines of status the overlay will draw before it gives up and elides. Three at
// 15 px is 45 px of a frame - enough for the long failure lines, short of curtaining the footage
// the overlay exists to annotate.
const STATUS_MAX_LINES = 3;

// One light colour per drawn quad, so five overlapping four-star shapes can be told apart - they
// share stars and cross each other, and in a single colour they read as one tangle. Green and red
// are avoided throughout: those mean "star" and "moving" everywhere else on this overlay.
const QUAD_COLORS = ["#7cf6ff", "#ffd866", "#ff9ecd", "#b8a6ff", "#ffb38a"];

// How many star circles are drawn at full strength. A dense field solves thousands of stars - 882
// on the Milky Way timelapse this was tuned against - and at full weight the overlay becomes a
// wall of green that hides the footage it is annotating. The rest are still drawn, because "why is
// that star not circled" has to stay answerable by looking, just quietly enough to see through.
const BRIGHT_CIRCLES = 100;

let brightCutoffFor = null, brightCutoffMag = Infinity;

/**
 * The magnitude at which a star stops being drawn at full strength: the BRIGHT_CIRCLES'th
 * brightest, or Infinity when there are few enough to show them all.
 *
 * Cached against the result object's identity rather than recomputed per frame - this is a render
 * loop, and the sort plus its temporary array would otherwise run at frame rate for an answer that
 * only changes when a new analysis replaces the old one.
 */
function brightMagnitudeCutoff() {
    if (brightCutoffFor === result) return brightCutoffMag;
    const mags = [];
    for (const c of result.solved.classified) {
        if (c.klass === "star" && Number.isFinite(c.magnitude)) mags.push(c.magnitude);
    }
    mags.sort((a, b) => a - b);          // astronomical convention: SMALLER is brighter
    brightCutoffMag = mags.length > BRIGHT_CIRCLES ? mags[BRIGHT_CIRCLES - 1] : Infinity;
    brightCutoffFor = result;
    return brightCutoffMag;
}

/**
 * Draw the classification over the video for the current frame.
 *
 * Circles are placed from the SOLVED star map rather than from that frame's detections, so they
 * stay put through a frame where a star was missed - which is the whole point of having solved the
 * camera motion. Radius comes from the measured magnitude.
 */
/**
 * Draw the raw detections of the frame currently being measured, during a run.
 *
 * Deliberately plain, and deliberately different from the finished overlay: nothing has been
 * solved yet, so there is no classification, no magnitude tiering, no name and no click target.
 * Every accepted blob draws the same small ring, which is an honest picture of what the detector
 * is handing the solver - and makes a bad threshold or blob-size setting obvious while the pass
 * is still running, rather than after minutes of waiting.
 *
 * Circles come from THIS frame's detections, so a star missed on one frame simply is not circled
 * on it. That is the opposite of the finished overlay, which places circles from the solved map
 * precisely so they stay put through a missed frame.
 */
function drawLiveDetections() {
    const view = videoView();
    if (!view || !overlay || !overlayCtx || !liveDetections) return;

    const rect = view.div.getBoundingClientRect();
    if (overlay.width !== rect.width || overlay.height !== rect.height) {
        overlay.width = rect.width;
        overlay.height = rect.height;
    }
    overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    // Nothing here is clickable - there are no solved stars to toggle yet - so any hits left over
    // from a previous result must not stay live under the preview.
    overlayStarHits = [];

    // The detections belong to one frame. The render loop paints frames the scan has already moved
    // past, so drawing them on any other frame would show last frame's circles against this one.
    // The pipelined analysis keeps this exact: it advances par.frame per FINISHED frame, together
    // with liveDetections, while its decode runs ahead without touching the playhead.
    if (Math.round(par.frame) !== liveDetections.frame) return;

    // Same rescale as the finished overlay: the analysis works in the DECODED pixel space, which
    // is a user setting and may differ from the view's current decode size.
    const rsx = liveDetections.W ? view.videoWidth / liveDetections.W : 1;
    const rsy = liveDetections.H ? view.videoHeight / liveDetections.H : 1;

    overlayCtx.strokeStyle = COLORS.star;
    overlayCtx.lineWidth = 1.2;
    overlayCtx.globalAlpha = 0.85;
    overlayCtx.setLineDash([]);
    for (const s of liveDetections.sources) {
        const [px, py] = view.videoToCanvasCoords(s.x * rsx, s.y * rsy);
        if (px < -20 || py < -20 || px > overlay.width + 20 || py > overlay.height + 20) continue;
        overlayCtx.beginPath();
        overlayCtx.arc(px, py, 7, 0, Math.PI * 2);
        overlayCtx.stroke();
    }
    overlayCtx.globalAlpha = 1;

    overlayCtx.fillStyle = COLORS.star;
    overlayCtx.font = "bold 13px sans-serif";
    overlayCtx.fillText(`${liveDetections.sources.length} detected`, 10, 20);
    drawOverlayStatus();
}

/**
 * Draw what the current whole-clip solve stage is computing.
 *
 * These stages have no per-frame progress to report - the lens fit and the spherical refinement
 * each solve over the entire clip at once - so a bar would be inventing a granularity that does
 * not exist. What is drawn instead is the stage's own working state.
 */
/**
 * Wipe the overlay now, rather than waiting for something to redraw it.
 *
 * The draw paths only run when they have something to draw, so dropping their state stops the
 * REDRAW but leaves whatever was last painted on screen - stale circles outliving the stage that
 * produced them. Whoever clears the state clears the canvas.
 */
function clearOverlayCanvas() {
    if (overlay && overlayCtx) overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    overlayStarHits = [];
}

// ---------------------------------------------------------------------------------------------
// The completion fade
// ---------------------------------------------------------------------------------------------

/**
 * View sizes the identification failure ladder retries on, in the order it tries them.
 *
 * The ladder exists because a blind solve can fail with a perfectly solvable field: the 3000
 * hypotheses are spent on quads anchored in noise, and the TRUE hypothesis is never generated.
 * Retrying on a handful of the most persistent stars gets the real ones a turn at forming a
 * quad. When it works the difference is not marginal - on the reference still the main solve
 * peaks at 58-78 matches against a bar of 62-87 and refuses, while the rescued pose explains
 * 102 of 175 stars at 2.4 px rms.
 *
 * Which is exactly why TWO view sizes was too few. Whether 12 brightest detections happen to
 * contain four real stars the index shares a quad family with is close to a coin toss, and it
 * showed: over detect thresholds 13-20 on the reference still, only sigma 16 and 18 solved,
 * with 17 refusing at 58 matches of 62 between two neighbours that both succeeded. The response
 * was not monotone in anything - it was luck.
 *
 * Widening the ladder does NOT lower the bar. Every rescue still passes certifySolve, which
 * re-verifies the pose against the FULL star set with the full set's own bounds, tolerance,
 * consensus fraction and chance gate - the identical standard the main solve is held to. More
 * caps buy more STARTING POINTS, not more leniency: a wrong pose fails certification however
 * many views proposed it.
 *
 * 12 and 11 lead, unchanged, so every input that solves today takes exactly the path it takes
 * today and returns exactly the same answer. The rest are only ever reached by an input that
 * has already failed outright. Larger views come before smaller ones because they carry more
 * real stars; the floor is 8, below which four points barely constrain a similarity.
 */
const RESCUE_CAPS = [12, 11, 14, 16, 18, 20, 10, 9, 8];

/** One second per stage. */
const FADE_MS = 1000;

/**
 * The stages, in order. Each fades one layer out over FADE_MS and then switches that layer's
 * own display flag off.
 *
 * Retiring through the REAL flag rather than an internal animation state is the point: when the
 * fade has finished, the menu says exactly what is drawn, the user can put any layer back with
 * the checkbox they already know, and nothing downstream has to learn about fading. The end
 * state is one a user could have reached by hand.
 */
const FADE_STAGES = [
    {key: "lines", flag: "showQuadLines"},
    {key: "circles", flag: "showStars"},
    {key: "hip", flag: "showHipNumbers"},
];

/**
 * The fewest labels the completion fade will leave on screen.
 *
 * The last stage retires the Bayer and HIP-number labels on the assumption they are clutter over
 * the real answer. That holds when a solve names plenty of stars and is badly wrong when it does
 * not: on a 15 deg field in Draco the identification SUCCEEDED with 26 stars of which exactly
 * three - Eltanin, Rastaban, Alruba - carry proper names, so retiring the other 23 took 92% of
 * the overlay with it (measured: 19271 lit pixels down to 1637) and left a correct, confident
 * result looking like a failed one.
 *
 * So the stage no longer hides ALL of them. It keeps the brightest catalog-numbered stars needed
 * to bring the labelled total up to this many, which reads as an annotated sky rather than an
 * empty one whatever the field happens to contain. A solve with twelve or more proper names pads
 * with nothing and fades exactly as before.
 */
const FADE_MIN_LABELS = 12;

/**
 * Track indices of the catalog-numbered stars the current fade is keeping as padding.
 *
 * Belongs to the FADE, not to the `showHipNumbers` flag: a user who unticks that box has asked
 * for the numbers gone and gets them gone. This only softens what the fade does on its own.
 */
let fadeKeptHip = new Set();

/**
 * Choose the padding: every proper name, then the brightest catalog-numbered stars until there
 * are FADE_MIN_LABELS labels, by CATALOG magnitude - the brightest stars are both the most
 * recognisable and the ones a reader can check against the sky.
 */
function chooseFadePadding() {
    fadeKeptHip = new Set();
    const identified = result?.identify?.identified;
    if (!identified) return;
    const others = [];
    let proper = 0;
    for (const [index, v] of identified) {
        if (v.named) proper++; else others.push([index, v.mag ?? Infinity]);
    }
    const need = FADE_MIN_LABELS - proper;
    if (need <= 0) return;
    others.sort((a, b) => a[1] - b[1]);
    for (const [index] of others.slice(0, need)) fadeKeptHip.add(index);
}

/** The run in progress: {stage, t0, stages}, or null. `stages` is the subset of FADE_STAGES
 * this particular run will play - see startCompletionFade. */
let fadeRun = null;
/** The interval driving it. See startCompletionFade for why this is not driven by the draw. */
let fadeTimer = null;
/**
 * The flags THIS feature switched off, so the next run can put back exactly those and nothing
 * else. Restoring all three unconditionally would override a user who had turned the circles
 * off by hand before pressing Analyze.
 */
let fadeRetired = [];

/** How often the fade advances its own clock and asks for a frame - 30 a second, which is
 * smooth for an opacity ramp and half the wake-ups of matching the display. */
const FADE_TICK_MS = 33;

/** Where a name sits once its marker is gone: the offset CNodeDisplaySkyOverlay uses for star
 * names in the look view, so a faded-out star tracker label lands exactly where the night sky
 * puts the same star's name. */
const NAME_OFFSET_X = 5, NAME_OFFSET_Y = -5;

function stopFadeTimer() {
    if (fadeTimer !== null) {
        clearInterval(fadeTimer);
        fadeTimer = null;
    }
}

/**
 * Begin the completion fade. Called only on a successful, non-scoring identify.
 *
 * Driven by a TIMER, and deliberately not by the drawing pass.
 *
 * The obvious implementation - advance the animation inside the overlay draw and have it ask
 * for the next frame - does not survive this render model. The overlay is drawn from
 * `view.renderCanvas`, which runs only when the render loop runs a pass, and under
 * render-on-demand the loop parks whenever nothing has asked for one. The sequence then
 * advances only as long as something ELSE keeps requesting frames, and the moment that dries up
 * it stops dead. Measured here: it stranded after two stages of three, leaving the quad lines
 * and circles retired, the catalog numbers still on, and nothing to tell the user why. A
 * half-applied end state is worse than no fade at all.
 *
 * On a timer the STATE is right whatever the renderer does - every stage completes and every
 * flag lands - and setRenderOne on each tick keeps the picture with it whenever the loop is
 * alive. The draw becomes a pure function of the clock, which is what it should have been.
 */
function startCompletionFade() {
    if (!params.fadeAtCompletion) return;
    stopFadeTimer();
    // Which catalog-numbered labels survive the last stage, so it can never empty the screen.
    chooseFadePadding();
    fadeRun = {stage: 0, t0: performance.now(), stages: FADE_STAGES};
    fadeTimer = setInterval(advanceCompletionFade, FADE_TICK_MS);
    setRenderOne();
}

/** One tick: retire the current stage if its second is up, and keep the picture current. */
function advanceCompletionFade() {
    if (!fadeRun) {
        stopFadeTimer();
        return;
    }
    if (performance.now() - fadeRun.t0 >= FADE_MS) {
        const {flag} = fadeRun.stages[fadeRun.stage];
        // Guarded: a layer the user switched off by hand mid-sequence was not retired BY the
        // fade, so the next run must not switch it back on.
        if (params[flag]) {
            params[flag] = false;
            fadeRetired.push(flag);
        }
        fadeRun = fadeRun.stage + 1 < fadeRun.stages.length
            ? {stage: fadeRun.stage + 1, t0: performance.now(), stages: fadeRun.stages}
            : null;
        if (!fadeRun) stopFadeTimer();
    }
    setRenderOne();
}

/**
 * Abandon any fade and restore what it retired.
 *
 * Called when a new run starts, and by Clear: the fade's end state hides the very annotation
 * the new run is about to produce, so without this a second analysis draws nothing and looks
 * broken.
 */
function resetCompletionFade() {
    stopFadeTimer();
    fadeRun = null;
    fadeKeptHip = new Set();
    for (const flag of fadeRetired) params[flag] = true;
    fadeRetired = [];
}

/**
 * The opacity of the one layer currently mid-fade, read from the clock. Pure - the timer owns
 * the state.
 *
 * ONLY the stage in progress gets a value below 1. A COMPLETED stage deliberately gets none:
 * it ended by switching its own display flag off, and that flag is the single authority on
 * whether the layer draws. Holding a completed layer at zero here would make its checkbox lie -
 * tick "Show star markers" back on after a fade and nothing would appear, while the circles'
 * click targets went on being registered all the same, leaving invisible hit areas over the
 * video. Switching a layer back on, during the sequence or after it, must simply show it.
 *
 * @returns {{lines: number, circles: number, hip: number}} 1 = full strength, 0..1 mid-fade.
 */
function completionFadeOpacities() {
    const out = {lines: 1, circles: 1, hip: 1};
    if (fadeRun) {
        out[fadeRun.stages[fadeRun.stage].key] =
            1 - Math.min(1, (performance.now() - fadeRun.t0) / FADE_MS);
    }
    return out;
}


/**
 * Draw the Star Tracker's status at the bottom of the video, with a dismiss button.
 *
 * EVERY pass that owns the overlay calls this, not only the one with quads to show. The menu's
 * Status row is usually behind a collapsed folder, or scrolled off, while the user is watching
 * the video - and the run that most needs to say what it is doing is a blind solve that
 * verifies nothing, which draws no quads and so leaves no other mark on screen at all. Without
 * this, a search working normally is indistinguishable from a hung one. That is not
 * hypothetical: Star Tracker Analysis calls hideProgress() before identifyStars(), so the modal
 * progress bar disappears and the longest stage of the run has the screen to itself.
 *
 * Wrapped rather than truncated - a failure line now carries the arithmetic that explains it
 * ("best matched 221 of 289 needed...") and the tail is the useful half - but capped at
 * STATUS_MAX_LINES so it cannot curtain the frame.
 *
 */
function drawOverlayStatus() {
    const text = params.status;
    if (statusDismissButton) statusDismissButton.hidden = true;
    if (!text || text === "not run" || text === dismissedOverlayStatus) return;
    if (statusDismissButton) statusDismissButton.hidden = false;
    overlayCtx.font = "12px sans-serif";

    // Greedy wrap on spaces. A word too long for the line is left to overhang rather than
    // broken: these strings are prose and numbers, never long unbroken tokens, so hyphenation
    // logic would be code that never runs.
    const maxWidth = Math.max(80, overlay.width - (Globals.isMobile ? 64 : 50));
    const lines = [];
    let line = "";
    for (const word of text.split(" ")) {
        const next = line ? `${line} ${word}` : word;
        if (line && overlayCtx.measureText(next).width > maxWidth) {
            lines.push(line);
            line = word;
        } else {
            line = next;
        }
    }
    if (line) lines.push(line);
    if (lines.length > STATUS_MAX_LINES) {
        lines.length = STATUS_MAX_LINES;
        lines[STATUS_MAX_LINES - 1] += " ...";
    }

    // Haloed, unlike the short captions above it. This is a long run of small text landing on
    // whatever the sky is doing - bright cloud on the image this was written for, black sky on
    // the next - and a stroke behind the fill is what keeps it readable on both.
    overlayCtx.lineJoin = "round";
    overlayCtx.lineWidth = 3;
    overlayCtx.strokeStyle = "rgba(0, 0, 0, 0.7)";
    overlayCtx.fillStyle = COLORS.status;
    let y = overlay.height - 12 - (lines.length - 1) * 15;
    for (const l of lines) {
        overlayCtx.strokeText(l, 10, y);
        overlayCtx.fillText(l, 10, y);
        y += 15;
    }
    overlayCtx.lineWidth = 1;
}

function drawLiveStage() {
    const view = videoView();
    if (!view || !overlay || !overlayCtx || !liveStage) return;

    const rect = view.div.getBoundingClientRect();
    if (overlay.width !== rect.width || overlay.height !== rect.height) {
        overlay.width = rect.width;
        overlay.height = rect.height;
    }
    overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    overlayStarHits = [];
    overlayCtx.setLineDash([]);

    if (liveStage.kind === "lens") {
        // The optical axis, in the analysed frame's pixels. On cropped footage this walks a long
        // way from the frame centre, which is the whole reason the stage exists - so the crosshair
        // is drawn against a marker at the centre, making the offset the visible quantity.
        const [w, h] = liveStage.size || [0, 0];
        const rsx = w ? view.videoWidth / w : 1;
        const rsy = h ? view.videoHeight / h : 1;
        const [cx, cy] = view.videoToCanvasCoords((w / 2) * rsx, (h / 2) * rsy);
        const [ax, ay] = view.videoToCanvasCoords(liveStage.principal[0] * rsx,
            liveStage.principal[1] * rsy);

        overlayCtx.strokeStyle = "#8899aa";
        overlayCtx.lineWidth = 1;
        overlayCtx.setLineDash([3, 3]);
        overlayCtx.beginPath();
        overlayCtx.moveTo(cx, cy);
        overlayCtx.lineTo(ax, ay);
        overlayCtx.stroke();
        overlayCtx.setLineDash([]);

        // Settled draws solid and bright; a candidate mid-search draws lighter, so the moment the
        // search stops wandering and commits is visible without reading the text.
        const settled = liveStage.stage === "refined";
        overlayCtx.strokeStyle = COLORS.lens;
        overlayCtx.globalAlpha = settled ? 1 : 0.6;
        overlayCtx.lineWidth = settled ? 2.5 : 1.5;
        const r = settled ? 22 : 15;
        overlayCtx.beginPath();
        overlayCtx.arc(ax, ay, r, 0, Math.PI * 2);
        overlayCtx.moveTo(ax - r * 1.6, ay);
        overlayCtx.lineTo(ax + r * 1.6, ay);
        overlayCtx.moveTo(ax, ay - r * 1.6);
        overlayCtx.lineTo(ax, ay + r * 1.6);
        overlayCtx.stroke();
        overlayCtx.globalAlpha = 1;

        const dx = Math.round(liveStage.principal[0] - w / 2);
        const dy = Math.round(liveStage.principal[1] - h / 2);
        const bits = [`optical axis ${dx >= 0 ? "+" : ""}${dx}, ${dy >= 0 ? "+" : ""}${dy} px from centre`];
        if (Number.isFinite(liveStage.rms)) bits.push(`rms ${liveStage.rms.toFixed(2)}`);
        if (liveStage.within !== undefined && liveStage.pairs) {
            bits.push(`${liveStage.within}/${liveStage.pairs} pairs`);
        }
        if (liveStage.focalPx) bits.push(`f ${Math.round(liveStage.focalPx)} px`);
        overlayCtx.fillStyle = COLORS.lens;
        overlayCtx.font = "bold 13px sans-serif";
        overlayCtx.fillText(settled ? "lens fitted" : "fitting camera lens", 10, 20);
        overlayCtx.font = "12px sans-serif";
        overlayCtx.fillText(bits.join("  -  "), 10, 38);
        drawOverlayStatus();
        return;
    }

    if (liveStage.kind === "sphere") {
        // Numbers, not a chart. A residual trace over 4-12 points with no axes says only "it went
        // down", which the iteration counter already implies - the question a viewer actually has
        // is "is this nearly finished, or stuck?", and that is answered by the STOPPING TEST: the
        // loop ends when the per-iteration step falls below the tolerance. So the step and the
        // tolerance are shown side by side, and how far the residual has come from where it began.
        overlayCtx.fillStyle = COLORS.sphere;
        overlayCtx.font = "bold 13px sans-serif";
        overlayCtx.fillText(liveStage.title, 10, 20);
        overlayCtx.font = "12px sans-serif";
        overlayCtx.fillText([`iteration ${liveStage.iteration}/${liveStage.iterations}`,
            liveStage.phase ? `phase: ${liveStage.phase}` : null,
        ].filter(Boolean).join("  -  "), 10, 38);

        // Stack the optional detail rows below the stage title.
        let y = 56;
        if (Number.isFinite(liveStage.rms)) {
            const from = Number.isFinite(liveStage.first) && liveStage.first !== liveStage.rms
                ? ` (from ${liveStage.first.toFixed(3)})` : "";
            overlayCtx.fillText(`residual ${liveStage.rms.toFixed(4)} px${from}`, 10, y);
            y += 18;
        }
        if (Number.isFinite(liveStage.step) && Number.isFinite(liveStage.tolerance)) {
            const done = liveStage.step < liveStage.tolerance;
            overlayCtx.fillStyle = done ? COLORS.star : COLORS.sphere;
            overlayCtx.fillText(
                `step ${liveStage.step.toExponential(1)} `
                + `${done ? "<" : "vs"} ${liveStage.tolerance.toExponential(0)} to stop`, 10, y);
            y += 18;
        }
        drawOverlayStatus();
    }
}

export function drawStarTrackerOverlay() {
    if (!result) return;
    const view = videoView();
    // A solve belongs to one video. Loading a different video into the SAME view leaves the view
    // identity unchanged, so without comparing videoData the previous video's star map would go on
    // being painted over the new footage - and published on Globals as if it described it.
    if (!view || view.videoData !== result.videoData
        || Globals.loadGeneration !== result.generation) {
        resetStarTracker();
        return;
    }
    if (!ensureOverlay()) return;
    const rect = view.div.getBoundingClientRect();
    if (overlay.width !== rect.width || overlay.height !== rect.height) {
        overlay.width = rect.width;
        overlay.height = rect.height;
    }
    overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    // Cleared with the canvas, not inside the star loop: any early return below leaves the
    // screen empty, and an empty screen must not keep last frame's invisible circles clickable.
    overlayStarHits = [];

    // Read once, so every layer in this frame agrees on where the sequence has got to. The
    // timer owns the state; this only reports it.
    const fade = completionFadeOpacities();

    const i = Math.round(par.frame) - result.frame0;
    const T = result.solved.transforms[i];
    // A frame outside the analysed range has no transform, so nothing else on this overlay can
    // be placed - but the status still can, and an empty screen with no word on it is the exact
    // thing this is here to prevent.
    if (!T) { drawOverlayStatus(); return; }

    // The analysis lives in the DECODED pixel space of its run - and the decode size is a user
    // setting (Settings > Performance Tweaks > Max Resolution), so a 4K source may have been
    // analysed at 1080P or 720P, and the setting can change after the run. Coordinates are
    // therefore rescaled from the analysed frame size to the CURRENT decoded size before the
    // display mapping; when nothing changed the factor is one.
    const rsx = result.videoW ? view.videoWidth / result.videoW : 1;
    const rsy = result.videoH ? view.videoHeight / result.videoH : 1;
    // A stabilized picture is moved, and perhaps rotated, before it is drawn; the marks move
    // with it. The hit list is filled from these positions, so clicks follow too.
    const stab = displayedStabilization(view);
    const toCanvas = (vx, vy) => {
        let x = vx * rsx, y = vy * rsy;
        if (stab) [x, y] = applyAffine(stab, x, y);
        return view.videoToCanvasCoords(x, y);
    };

    // WHERE A CIRCLE GOES, and why there are two answers.
    //
    // The 2D similarity `T` has four degrees of freedom - one rotation, one uniform scale, one
    // shift - so it moves the whole field of circles RIGIDLY. It cannot bend, and a wide lens
    // bends: theta(rho) is nonlinear, so one sky rotation moves an edge star a different number
    // of PIXELS than a centre star. A similarity has one scale for the whole image, so it can
    // only be right at one radius and its error grows outward from the optical axis. Measured on
    // the cropped Starlink clip at frame 84, median error against the actual detections:
    //
    //     distance from optical axis    0-200   200-400   400-600   600-800   800-1000
    //     placed by the 2D similarity    0.30      0.39      3.10      7.42      11.35   px
    //     placed on the sphere           0.17      0.19      0.23      0.17       0.33   px
    //
    // with a worst case of 23.7 px against 0.89 px. Circle radii are 6-24 px, so out at the edge
    // the 2D model misses by a full circle width - the reported symptom, and asymmetric on a
    // cropped clip because the optical axis is not the frame centre. Adding degrees of freedom
    // does not rescue it: a homography measured 11.4 px against the similarity's 11.7, because
    // K R K^-1 models perspective and radial compression is not a projective map.
    //
    // So stars are placed from their own settled DIRECTION through that frame's solved
    // ORIENTATION whenever the lens was fitted, and the 2D chart remains the fallback for runs
    // where it was not. Star IDENTIFICATION is deliberately NOT moved with them - it consumes
    // the 2D chart and is calibrated against the star set that chart produced.
    const lensInfo = result.lensInfo;
    const sphStates = lensInfo && lensInfo.states;
    const sphState = sphStates ? sphStates[i] : null;
    const sphSize = [result.videoW, result.videoH];

    let magMin = Infinity, magMax = -Infinity;
    for (const c of result.solved.classified) {
        if (!Number.isFinite(c.magnitude)) continue;
        if (c.magnitude < magMin) magMin = c.magnitude;
        if (c.magnitude > magMax) magMax = c.magnitude;
    }
    // When every magnitude is the SAME finite value the range stays empty and the radius
    // formula's magMax > magMin guard falls through to its mid-size default. Substituting an
    // arbitrary range here instead would put that one real magnitude OUTSIDE it, drive the
    // radius negative, and abort the whole overlay when arc() throws.

    const brightCutoff = brightMagnitudeCutoff();

    for (const c of result.solved.classified) {
        if (!c.position) continue;
        if (c.klass === "short") continue;
        // A star is dropped only when NEITHER of its two layers is wanted. "Show star markers"
        // governs the circle alone, so with it off and names on the label still has to be placed,
        // which needs the star's position computed exactly as before.
        if (c.klass === "star" && !params.showStars && !params.showStarNames) continue;
        if (c.klass === "moving" && !params.showMoving) continue;
        if ((c.klass === "incoherent" || c.klass === "cameraFixed") && !params.showRejected) continue;

        const track = result.solved.tracks[c.index];
        let rx = c.position[0], ry = c.position[1];
        // `point` is the spherical placement; `noImage` distinguishes "the lens says this ray
        // falls outside what the camera can see in this frame", which must skip the circle, from
        // "there was nothing to project", which falls back to the 2D chart.
        let point = null, noImage = false;

        if (c.klass === "moving") {
            // Only while the track is actually following the object: the nearest-observation
            // mapping below would happily carry its position to every OTHER frame too, pinning
            // a red circle to the sky before the object appears and after it has gone.
            if (i < c.first || i > c.last) continue;
            // A mover has no fixed map position, so show it where it actually was in the nearest
            // frame it was seen, brought into this frame through the solved transform.
            const o = track.obs.reduce((a, b) => (Math.abs(b.f - i) < Math.abs(a.f - i) ? b : a));
            rx = o.rx; ry = o.ry;
            // On the sphere the same hop is pixel -> ray in the frame it was SEEN -> pixel in
            // this one. A mover's `ref` is a single settled direction and using it would pin the
            // marker still, which is exactly the motion the red circle exists to show.
            if (sphState && sphStates[o.f]) {
                point = framePixelToFrame(sphStates[o.f], sphState, lensInfo.lens, o.x, o.y, sphSize);
                noImage = !point;
            }
        } else if (sphState && track && track.ref) {
            point = refToFrame(sphState, lensInfo.lens, track.ref, sphSize);
            noImage = !point;
        }

        // Skipping is the honest answer to "this star has no image in this frame". The 2D model
        // always returned a point, which is how a circle ends up drawn where the star cannot be.
        if (noImage) continue;
        const [vx, vy] = point || applyTransform(T, rx, ry);
        // Display-space mapping, not videoToCanvasCoordsOriginal: that one expects ORIGINAL
        // source coordinates, and on a 4K clip decoded at a capped resolution it compresses
        // every circle toward the top-left, parting them from their stars.
        const [px, py] = toCanvas(vx, vy);
        if (px < -40 || py < -40 || px > overlay.width + 40 || py > overlay.height + 40) continue;

        const t01 = Number.isFinite(c.magnitude) && magMax > magMin
            ? (magMax - c.magnitude) / (magMax - magMin) : 0.5;
        const radius = 6 + t01 * 18;

        // A star the catalog gave a PROPER name - Pollux, Deneb - is always drawn at full
        // strength however faint it measured. The name is the whole point of annotating it, and
        // a label at quarter opacity over video is unreadable. Bayer designations and HIP
        // numbers do not qualify: those are catalog identifiers rather than names, and nearly
        // every match has one, so honouring them would defeat the tiering entirely.
        // A name the user gave wins over the catalog's: it is their call, and it is shown
        // before there are enough of them to fit.
        const manualLabel = c.klass === "star" ? result.manualLabels?.get(c.index) : null;
        const identifiedStar = manualLabel ?? (c.klass === "star" && result.identify
            ? result.identify.identified.get(c.index)
            : null);
        const properlyNamed = !!identifiedStar?.named;

        // Everything below the brightest BRIGHT_CIRCLES draws as a thin, faint ring. An
        // UNMEASURED magnitude counts as faint - a star with no photometry cannot claim to be in
        // the top hundred. Only stars are demoted: movers are the point of the analysis and there
        // are few of them, and the rejected classes are off by default anyway.
        // A circle the user added has no measured magnitude, but they added it on purpose.
        const faint = c.klass === "star"
            && !properlyNamed && !c.manual
            && !(Number.isFinite(c.magnitude) && c.magnitude <= brightCutoff);

        // Stars are clickable: register the circle as drawn, and dim a toggled-off star - still
        // visible enough to click back on, clearly out of the working set. The disabled and faint
        // states are multiplied rather than merged so BOTH stay readable: a faint star still
        // visibly changes when it is toggled off. Movers draw at half strength so the circle and
        // its label mark the object without painting over it.
        const disabled = c.klass === "star" && result.disabledStars?.has(c.index);
        // The circle is what the user clicks, so the hit follows the circle rather than the star:
        // with the markers hidden there is nothing to aim at, and a registered hit would toggle a
        // star out of the working set on a click that appeared to land on empty sky.
        const drawMarker = c.klass !== "star" || params.showStars;
        // The completion fade shrinks a star's circle INTO its star as it goes, so the marker
        // collapses onto the thing it marks instead of dissolving where it stands. Movers and
        // the rejected classes are untouched: `showStars` governs star markers alone, and a
        // mover's circle is a FINDING, not the solver's scaffolding.
        const starFade = c.klass === "star" ? fade.circles : 1;
        // The hit follows the DRAWN circle, mid-fade included - the same rule the hidden-marker
        // case already follows, and for the same reason: a hit target larger than what is on
        // screen toggles a star out of the working set on a click that appeared to land on
        // empty sky. Below a couple of pixels there is nothing left to aim at, so nothing is
        // registered.
        const hitRadius = radius * starFade;
        if (c.klass === "star" && drawMarker && hitRadius >= 2) {
            overlayStarHits.push({x: px, y: py, r: hitRadius, index: c.index});
        }
        const alpha = disabled
            ? (faint ? 0.15 : 0.3)
            : (faint ? 0.25 : c.klass === "moving" ? 0.5 : 1);

        if (drawMarker && starFade > 0) {
            overlayCtx.globalAlpha = alpha * starFade;
            overlayCtx.beginPath();
            overlayCtx.arc(px, py, radius * starFade, 0, Math.PI * 2);
            overlayCtx.strokeStyle = COLORS[c.klass] || "#888";
            overlayCtx.lineWidth = c.klass === "moving" ? 3 : faint ? 1 : 1.8;
            overlayCtx.setLineDash(c.klass === "incoherent" ? [4, 4] : []);
            overlayCtx.stroke();
            overlayCtx.globalAlpha = 1;
        }

        if (c.klass === "moving") {
            overlayCtx.globalAlpha = alpha;
            overlayCtx.setLineDash([]);
            overlayCtx.fillStyle = COLORS.moving;
            overlayCtx.font = "bold 13px sans-serif";
            overlayCtx.fillText(`moves ${c.totalDrift.toFixed(0)} px vs stars`, px + radius + 6, py + 4);
            overlayCtx.globalAlpha = 1;
        }

        // Identified stars carry their catalog names. A star with a PROPER name reads a
        // touch larger and in white; Bayer and HIP-number fallbacks stay quiet, and are gated
        // separately so the completion fade can drop them and leave the names.
        // A padded label is exempt from the HIP stage entirely - it neither fades nor goes when
        // the stage sets the flag, because it IS part of the result the fade is revealing.
        const keptLabel = properlyNamed || (identifiedStar && fadeKeptHip.has(c.index));
        const labelFade = keptLabel ? 1 : (params.showHipNumbers ? fade.hip : 0);
        if (params.showStarNames && !sharedStarLabelsActive() && identifiedStar && labelFade > 0) {
            // Where the name sits, relative to its star. With a marker drawn it clears the
            // circle; with none it takes the offset the night sky gives star names. The fade
            // interpolates between the two AS THE CIRCLE SHRINKS, so the name reaches the sky
            // view's offset at the instant the circle reaches nothing - one continuous move,
            // with no jump when the flag finally flips.
            const slide = drawMarker ? 1 - starFade : 1;
            const lx = px + (radius + 4) * (1 - slide) + NAME_OFFSET_X * slide;
            const ly = py + 4 * (1 - slide) + NAME_OFFSET_Y * slide;
            overlayCtx.globalAlpha = alpha * labelFade;
            overlayCtx.setLineDash([]);
            overlayCtx.fillStyle = manualLabel ? COLORS.manualName : properlyNamed ? "#fff" : "#9fdcb0";
            overlayCtx.font = properlyNamed ? "12px sans-serif" : "11px sans-serif";
            overlayCtx.fillText(identifiedStar.label, lx, ly);
            overlayCtx.globalAlpha = 1;
        }
    }

    // Light clusters - several lights moving together, no one of them trackable on its own.
    // Drawn from the ensemble's motion model, clamped to its lifetime so the ring rides the
    // object between flashes rather than extrapolating off into the dark.
    if (params.showClusters && result.clusters) {
        for (const cl of result.clusters) {
            if (i < cl.first - 3 || i > cl.last + 3) continue;
            const [rx, ry] = cl.at(Math.min(Math.max(i, cl.first), cl.last));
            // Still the 2D placement, deliberately. A cluster's motion model lives in
            // reference-chart coordinates, and there is no chart-to-direction map to carry it
            // onto the sphere - the chart is a chain of similarities, not a projection of one.
            // The edge error it inherits is small against a ring whose radius is the formation's
            // own extent (>= 20 px), so this is a real limitation but not a visible one.
            const [vx, vy] = applyTransform(T, rx, ry);
            const [px, py] = toCanvas(vx, vy);
            if (px < -80 || py < -80 || px > overlay.width + 80 || py > overlay.height + 80) continue;
            // The ring's radius is the formation extent, mapped through the same video-to-canvas
            // scaling as the position so it hugs the same pixels at any window size.
            const [ex, ey] = toCanvas(vx + cl.extent + 10, vy);
            const radius = Math.max(20, Math.hypot(ex - px, ey - py));
            overlayCtx.beginPath();
            overlayCtx.arc(px, py, radius, 0, Math.PI * 2);
            overlayCtx.strokeStyle = COLORS.cluster;
            overlayCtx.lineWidth = 2.5;
            overlayCtx.setLineDash([8, 5]);
            overlayCtx.stroke();
            overlayCtx.setLineDash([]);
            overlayCtx.fillStyle = COLORS.cluster;
            overlayCtx.font = "bold 13px sans-serif";
            overlayCtx.fillText(
                cl.lights >= 2
                    ? `${cl.lights} lights moving together, ${cl.totalDrift.toFixed(0)} px`
                    : `faint moving object, ${cl.totalDrift.toFixed(0)} px`,
                px + radius + 6, py + 4);
        }
    }

    // Quads the blind solve has verified, while it is still searching. Drawn last so they sit
    // over the star circles, and in the 2D chart placement because identification works on that
    // chart - the same reason the clusters above do.
    //
    // Line weight is the fraction of the whole field the hypothesis explains, which is the
    // honest measure of quality here: any accepted quad fits its own four points well, so
    // thickness by quad residual would draw every candidate the same. A wrong quad explains a
    // handful of stars and stays hairline; the winning one explains most of the field and is
    // unmistakable.
    if (params.showQuadLines && liveQuads.length) {
        liveQuads.forEach((q, qi) => {
            const sChart = result.sphereChart?.chart;
            const pts = q.points.map(([qx, qy]) => {
                // The solver codes each quad in both parities, and a mirrored hit carries
                // negated y. Undo that before drawing, or half the quads land reflected about
                // the chart's x-axis, nowhere near their stars.
                const cy = q.mirrored ? -qy : qy;
                // A sphere chart's quad comes back through the chart's projection and this
                // frame's orientation; the 2D chart's through the frame transform.
                let v;
                if (sChart && sphState) {
                    v = refToFrame(sphState, lensInfo.lens, sphereChartUnproject(sChart, qx, cy), sphSize);
                    if (!v) return [NaN, NaN];
                } else {
                    v = applyTransform(T, qx, cy);
                }
                return toCanvas(v[0], v[1]);
            });
            if (pts.some(([px, py]) => !Number.isFinite(px) || !Number.isFinite(py))) return;

            // Indexed from the END, so the strongest quad keeps the same colour whether one
            // survived or five did - the list is sorted worst-first and a short list would
            // otherwise re-colour everything.
            overlayCtx.strokeStyle =
                QUAD_COLORS[(liveQuads.length - 1 - qi) % QUAD_COLORS.length];
            overlayCtx.lineWidth = 0.8 + 5 * Math.min(1, Math.max(0, q.fraction));
            overlayCtx.globalAlpha = (0.55 + 0.45 * Math.min(1, Math.max(0, q.fraction)))
                * fade.lines;
            overlayCtx.setLineDash([]);
            // The quad as a closed shape through its four stars, plus both diagonals - the code
            // is built from the two most separated of them, and the diagonals make which pair
            // that is readable at a glance.
            overlayCtx.beginPath();
            for (let j = 0; j < 4; j++) {
                const [ax, ay] = pts[j];
                const [bx2, by2] = pts[(j + 1) % 4];
                overlayCtx.moveTo(ax, ay);
                overlayCtx.lineTo(bx2, by2);
            }
            overlayCtx.moveTo(pts[0][0], pts[0][1]);
            overlayCtx.lineTo(pts[2][0], pts[2][1]);
            overlayCtx.moveTo(pts[1][0], pts[1][1]);
            overlayCtx.lineTo(pts[3][0], pts[3][1]);
            overlayCtx.stroke();
            overlayCtx.globalAlpha = 1;
        });
        // What the strongest quad actually explains, so the number the thickness encodes is
        // legible and not merely suggestive.
        const best = liveQuads[liveQuads.length - 1];
        overlayCtx.globalAlpha = fade.lines;
        overlayCtx.fillStyle = QUAD_COLORS[0];
        overlayCtx.font = "bold 13px sans-serif";
        overlayCtx.fillText(`${liveQuads.length} best matching quad`
            + `${liveQuads.length > 1 ? "s" : ""} - `
            + `strongest explains ${best.matched}/${best.nImage} stars`, 10, 20);
        overlayCtx.globalAlpha = 1;
    }

    // Also show progress and failure reasons when a blind solve has no quads to draw.
    drawOverlayStatus();

    overlayCtx.setLineDash([]);
}

// ---------------------------------------------------------------------------------------------
// Stabilize on stars
// ---------------------------------------------------------------------------------------------

/**
 * What stabilization does to the picture the video view shows now, as a 2D map in decoded
 * pixels, or null. Any stabilization, not only this one: the marks must follow the picture
 * whatever moved it. viewStabilizationMatrix uses the frame that the view gives the decoder.
 */
function displayedStabilization(view) {
    return viewStabilizationMatrix(view, par.frame, view?.videoWidth, view?.videoHeight);
}

/**
 * Maps that hold the stars still: each star lands where it is on the In frame, and the edges of
 * the picture move instead (stabilizingMaps). They come from the solve's frame-to-frame chain - a
 * shift and a rotation, as the solve holds the scale fixed - so this works on any run that
 * tracked the field, with or without names. They do not undo lens distortion. Keyed by the
 * video's own frame numbers, which getImage() stabilizes by.
 */
function starStabilizationMaps(r, view) {
    const maps = new Map();
    stabilizingMaps(r.solved.transforms).forEach((m, i) => {
        if (m) maps.set(viewVideoFrame(view, r.frame0 + i), m);
    });
    return maps;
}

// VFR Fix changes the frame numbers of the video, so the star maps (and the analysis they came
// from) no longer fit it. Turn the stabilization off on both videos, as a new analysis does.
registerFrameRemap("starStabilization", (remap, {from, to}) => {
    for (const vd of [from, to]) if (vd?.stabilizationAffine) vd.clearStabilization();
});

function starStabilizationOn() {
    const vd = videoView()?.videoData;
    return !!(vd?.stabilizationEnabled && vd.stabilizationAffine);
}

function setStarStabilization(on) {
    const view = videoView(), vd = view?.videoData;
    if (!on) {
        if (vd?.stabilizationAffine) vd.clearStabilization();
        setRenderOne(true);
        return;
    }
    const r = result;
    const transforms = r?.solved?.transforms;
    if (!r || !vd || r.videoData !== vd || r.still || !(transforms?.length > 1)) {
        params.status = "Stabilize on Stars needs a Find Candidate Stars run on this video";
        setRenderOne(true);
        return;
    }
    vd.setStabilizationTransforms(starStabilizationMaps(r, view), r.videoW, r.videoH);
    vd.setStabilizationEnabled(true);
    const last = r.frame0 + transforms.length - 1;
    params.status = `stabilized on the stars, frames ${r.frame0}-${last}: `
        + `the stars stay where they are on frame ${r.frame0}`;
    setRenderOne(true);
}

/**
 * Discard the solve and clear the overlay. Called on sitch teardown and by the Clear button.
 *
 * `hookedView` is deliberately NOT cleared here. The renderCanvas wrapper is harmless with no
 * result - it checks before drawing - and clearing the marker would make the next analysis wrap
 * the already-wrapped function, so every Clear/Analyze cycle would add another overlay draw per
 * rendered frame. The wrapper is replaced only when the VIEW itself changes, which is the only
 * time a fresh one is needed.
 */
export function resetStarTracker() {
    manualStar.addOnTap = false;
    clearForegroundPreview();
    // Stabilize on Stars was made from this solve.
    if (result?.videoData?.stabilizationAffine) result.videoData.clearStabilization();
    // The camera options rest on the solve being discarded; remove them FIRST so the switches
    // fall back to a valid choice rather than a dangling one.
    detachStarTrackCamera();
    result = null;
    Globals.starTrackerResult = undefined;
    overlayStarHits = [];
    // The quads are evidence for a solve that no longer exists, and they are placed through its
    // transforms - keeping them would draw the old identification over whatever comes next.
    liveQuads = [];
    // Clear puts the tracker back to how it started, and that includes undoing the display flags
    // a completion fade switched off - otherwise Clear leaves the user with three layers
    // silently disabled and no solve left to explain why.
    resetCompletionFade();
    // detachStarTrackCamera above has already taken the Star Track options off the switches, so
    // there is nothing left to restore TO - just drop the record.
    cameraSyncPrev = null;
    params.status = "not run";
    dismissedOverlayStatus = null;
    if (statusDismissButton) statusDismissButton.hidden = true;
    // The Camera menu's Lens folder described THAT solve's optics; with the solve gone it would
    // be stating a measurement nothing in the app still holds.
    updateCameraLensMenu(null);
    if (overlay && overlayCtx) overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
}

/**
 * Full teardown for a sitch change: drop the solve AND the GUI folder.
 *
 * The folder is not permanent, so the menu bar destroys it on teardown - after which the `if
 * (folder) return` guard in setup would see a stale truthy reference and decline to build a new
 * one, and the Star Tracker menu would simply not come back. The overlay belongs to the old
 * video view's div and goes with it.
 */
export function disposeStarTracker() {
    trackerHasWork = false;
    autoAnalysisTicket++;
    resetStarTracker();
    folder = null;
    overlay = null;
    overlayCtx = null;
    statusDismissButton?.remove();
    statusDismissButton = null;
    hookedView = null;
    // Calibration was measured on THIS sitch's video; the next sitch's plate scale is unknown.
    // A minArea that CAME from that calibration falls with it - leaving the measured value
    // behind while the apertures and gates revert to defaults would hand the next sitch the
    // same half-calibrated mismatch a failed recalibration must not create. A value the user
    // set by hand is a preference, not a measurement, and stays.
    calibration = null;
    calibrationVideoData = null;
    if (minAreaCalibrated) {
        params.minArea = STAR_DETECT_DEFAULTS.minArea;
        minAreaCalibrated = false;
    }
    minAreaChosen = false;
    minAreaController = null;
    threshSigmaController = null;
    // A calibration still in flight belongs to the departing sitch; without this, the next
    // sitch's first minArea edit would report cancelling work that no longer exists.
    calibrationPending = false;
}

/** The last solve, for callers that want the star map or the classification. */
export function getStarTrackerResult() {
    return result;
}

// Keep the video object, feature descriptors and full star catalog in the page.
export async function solveStarFrame(signal) {
    if (running || calibrationPending) throw new Error("Wait for the current star analysis to finish.");
    const analysis = await runStarTracker({singleFrame:true, quiet:true, signal});
    if (!analysis || signal.aborted) throw new Error("No star solution. Check the current video frame and star detection settings.");
    await identifyStars({scoring:true, signal});
    if (signal.aborted || result !== analysis) throw new Error("Star analysis changed or was stopped.");
    return starAnalysisSummary();
}

export function starAnalysisSummary() {
    const r = result?.videoData === videoView()?.videoData ? result : null;
    if (!r) return {running, available:false, next:"Run Star Tracker Analysis on the primary video."};
    const solution = r.identify?.solved;
    return {running, available:true, startFrame:r.frame0, endFrame:r.frame1, stoppedEarly:r.stoppedEarly,
        tracks:r.solved?.tracks?.length, identified:r.identify?.identified?.size ?? 0,
        solved:!!solution?.ok, partial:!!r.identify?.partial, mirrored:!!solution?.mirrored,
        rmsPx:solution?.rmsPx ?? null, vfovDeg:solution?.ok && solution.pxPerDeg > 0
            ? starTrackVfovDeg(solution,r.videoH) : null};
}

export function autoAnalyzeStarImage({videoData, viewId}) {
    if (viewId !== "video" || !videoData?._autoStarAnalysis) return;
    delete videoData._autoStarAnalysis;
    const fromTemplate = !!videoData._templateStarAnalysis;
    if (!fromTemplate && (trackerHasWork || minAreaChosen || running || result || calibrationPending)) return;
    const generation = Globals.loadGeneration, ticket = ++autoAnalysisTicket;
    // Let image metadata, timeline setup and the import's synchronous UI finish first.
    const start = () => {
        if (ticket !== autoAnalysisTicket || generation !== Globals.loadGeneration
            || videoView()?.videoData !== videoData) return;
        if (fromTemplate && (running || calibrationPending)) { setTimeout(start, 100); return; }
        if (!fromTemplate && (trackerHasWork || minAreaChosen || running || result)) return;
        if (fromTemplate) {
            dismissTemplateIntro();
            resetStarTracker();
            videoData._templateStarSetupPending = true;
            par.paused = true;
        }
        runFullStarTracker().then(() => {
            if (videoView()?.videoData === videoData && result?.identify?.solved?.ok && videoData._templateViewingStatus) {
                params.status += `; ${videoData._templateViewingStatus}`;
                setRenderOne();
            }
        }).catch(error => { params.status = `star analysis failed: ${error.message}`; setRenderOne(); });
    };
    setTimeout(start, 0);
}

function templateContextSnapshot() {
    return {timeSerial: GlobalDateTimeNode.timeSetSerial,
        location: NodeMan.get('fixedCameraPosition', false)?._LLA,
        cameraChoice: NodeMan.get('cameraTrackSwitch', false)?.choice};
}

// Run only for a new imported media item, after its stars have actually been
// identified. Saved scenes and failed/partial solves never trigger a relocation.
function applyTemplateStarSetup(r) {
    const video = videoView(), data = video?.videoData;
    if (!data?._templateStarSetupPending || r?.videoData !== data || !r.identify?.solved?.ok) return;
    const options = templateOptions(Sit);
    if (r.identify.partial || r.identify.solved.mirrored) {
        // Still pending: a later full identification of this media can set the view.
        if (options.findNightView) data._templateViewingStatus = r.identify.partial
            ? 'Not set: only part of the video was identified' : 'Not set: the solved field is mirrored';
        return;
    }
    const controller = NodeMan.get('starTrackCameraController', false);
    if (!controller || !controller.bakeFrom(r)) return;
    data._templateStarSetupPending = false;
    const constraints = templateConstraints(Sit, templateContextSnapshot());
    if (options.findNightView && !(constraints.locationKnown && constraints.timeKnown)) {
        const pose = controller.posesAt(par.frame);
        const vfov = controller.vfovTrack?.[Math.max(0, par.frame - controller.frame0)]
            ?? controller.vfovDeg ?? NodeMan.get('lookCamera').camera.fov;
        const directions = solvedFieldDirections(pose, vfov, r.videoW / r.videoH);
        const lla = ECEFToLLAVD_radii(NodeMan.get('lookCamera').camera.position);
        const choice = findTemplateNightView(directions, {
            date: constraints.timeKnown ? new Date(GlobalDateTimeNode.dateNow) : new Date(),
            location: constraints.locationKnown ? {latitude: lla.x, longitude: lla.y} : null,
            timeKnown: constraints.timeKnown,
            stars: identifiedStarDirections(r.identify.identified?.values()),
        });
        if (choice) {
            const position = NodeMan.get('fixedCameraPosition', false);
            const before = {lla: position?._LLA.slice(), agl: position?.agl,
                date: new Date(GlobalDateTimeNode.dateNow), cameraChoice: NodeMan.get('cameraTrackSwitch').choice};
            const apply = (location, agl, date, cameraChoice) => applyTemplateInference(Sit, () => {
                if (!constraints.locationKnown && position) {
                    // An initial placement, so Go To can still move a camera the user has not moved.
                    withInitialCameraPlacement(position, () => {
                        NodeMan.get('cameraTrackSwitch').selectOption(cameraChoice);
                        position.gotoLLA(...location, agl);
                    });
                }
                if (!constraints.timeKnown) GlobalDateTimeNode.setNowDateTime(date);
                setRenderOne();
            }, templateContextSnapshot);
            const after = {lla: [choice.latitude, choice.longitude, 2], agl: true, date: choice.date, cameraChoice: 'fixedCamera'};
            const restore = state => apply(state.lla, state.agl, state.date, state.cameraChoice);
            restore(after);
            UndoManager.add({description: 'Set star viewing location and time', undo: () => restore(before), redo: () => restore(after)});
            const changed = [!constraints.locationKnown && `location ${choice.latitude.toFixed(2)}, ${choice.longitude.toFixed(2)} (${choice.region})`,
                !constraints.timeKnown && `time ${choice.date.toISOString()}`].filter(Boolean).join('; ');
            const clearance = choice.lowFrame
                ? `identified stars above ${choice.minAltitude.toFixed(0)}°, lower part of the frame `
                    + `${choice.fieldMinAltitude < 0 ? 'below' : 'near'} the horizon`
                : `field above ${choice.minAltitude.toFixed(0)}°`;
            data._templateViewingStatus = `assumed viewing ${changed}; ${clearance}, Sun ${choice.sunAltitude.toFixed(0)}° — not capture metadata`;
        } else {
            data._templateViewingStatus = 'no clear nighttime view satisfies the known location/time; kept them unchanged';
        }
    } else if (options.findNightView) {
        data._templateViewingStatus = 'Location and time known; unchanged';
    }
    if (options.frameStars) params.syncCameraToStars = true;
}

function sharedStarLabelsActive() {
    return !!activeSkyPhoto() || canUseSharedStarLabels(result, NodeMan.get("CameraLOSController", false)?.choice,
        NodeMan.get("fovSwitch", false)?.choice);
}

function releaseRegisteredPhotoCamera() {
    const camera = NodeMan.get("lookCamera", false)?.camera;
    if (!camera) return;
    NodeMan.get("ptzAngles", false)?.syncFromCamera(camera);
    NodeMan.get("CameraLOSController", false)?.selectOption("Manual");
    NodeMan.get("fovSwitch", false)?.selectOption("userFOV");
    camera.zoom = 1;
    params.syncCameraToStars = false;
    setRenderOne();
}

function registerSkyPhoto() {
    const video = videoView(), controller = NodeMan.get("starTrackCameraController", false);
    if (!controller || !(video?.videoData instanceof CVideoImageData)) {
        params.status = "sky registration requires a still photo";
        return false;
    }
    if (result?.videoData !== video.videoData || !result.identify?.solved?.ok) {
        params.status = "identify the stars to register this photo";
        return false;
    }
    const plate = makeSkyPhotoPlate(result, result.frame0);
    if (!plate) { params.status = "this solve has no photo calibration"; return false; }
    plate.source = video.imageFileID || video.fileName;
    // Aim at the photo once; after this, Look and Video have independent projections.
    syncCameraToStarTrack();
    NodeMan.get("lookCamera")?.update(par.frame);
    controller.photoRegistration = plate;
    controller.registerPhotoInSky = true;
    releaseRegisteredPhotoCamera();
    enableSharedStarLabels();
    params.status = "photo registered in the sky — Look can pan and zoom independently";
    setRenderOne();
    return true;
}

function enableSharedStarLabels() {
    if (!sharedStarLabelsActive()) return;
    const overlay = NodeMan.get("video_NightSkyOverlay", false);
    const sky = NodeMan.get("NightSkyNode", false);
    if (!overlay || !sky) return;
    overlay.showStarNames = true;
    overlay.onlyLabelPlanets = false;
    overlay.onlyPlanetsController?.enable(true);
    sky.showConstellationNamesVideo = true;
    sky.showConstellationsVideo = true;
    sky.showDeepSkyObjectsVideo = true;
    sky.updateVideoSkyLines();
}

export function moveToNightView() {
    const controller = NodeMan.get("starTrackCameraController", false);
    const pose = controller?.posesAt(par.frame);
    if (!pose) { params.status = "identify and sync the star field first"; return; }
    const toVector = rd => new Vector3(...raDecToVec(rd.raDeg * Math.PI / 180, rd.decDeg * Math.PI / 180));
    const center = toVector(pose.centre), above = toVector(pose.above);
    const up = above.addScaledVector(center, -above.dot(center)).normalize();
    const right = new Vector3().crossVectors(center, up).normalize();
    const video = videoView();
    const vfov = controller.vfovTrack?.[Math.max(0, Math.min(controller.vfovTrack.length - 1, par.frame - controller.frame0))]
        ?? controller.vfovDeg ?? NodeMan.get("lookCamera").camera.fov;
    const halfY = Math.tan(Math.min(160, vfov) * Math.PI / 360);
    const halfX = halfY * (video?.videoWidth / video?.videoHeight || 1);
    const directions = [center];
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
        directions.push(center.clone().addScaledVector(right, x * halfX).addScaledVector(up, y * halfY).normalize());
    }
    const choice = findNightView(directions, GlobalDateTimeNode.dateNow, controller.allowNightViewDateChange);
    if (!choice || choice.minAltitude < 5) {
        params.status = "no clear nighttime view on this date; enable Allow Date Change and try again";
        return;
    }
    const position = NodeMan.get("fixedCameraPosition", false);
    if (!position) return;
    const camera = NodeMan.get("lookCamera");
    const before = {lla: [...position._LLA], agl: position.agl, date: new Date(GlobalDateTimeNode.dateNow),
        positionChoice: NodeMan.get("cameraTrackSwitch").choice, forceAboveSurface: camera.forceAboveSurface,
        headingChoice: NodeMan.get("CameraLOSController").choice, fovChoice: NodeMan.get("fovSwitch").choice,
        fixedPose: controller.fixedPose};
    const after = {lla: [choice.latitude, choice.longitude, 10000], agl: false, date: choice.date,
        headingChoice: "Star Track", fovChoice: controller.vfovDeg || controller.vfovTrack ? "Star Track" : before.fovChoice,
        positionChoice: "fixedCamera", forceAboveSurface: false, fixedPose: null};
    const apply = state => {
        controller.fixedPose = state.fixedPose;
        camera.forceAboveSurface = state.forceAboveSurface;
        NodeMan.get("cameraTrackSwitch").selectOption(state.positionChoice);
        position.gotoLLA(...state.lla, state.agl);
        GlobalDateTimeNode.setNowDateTime(state.date);
        NodeMan.get("CameraLOSController").selectOption(state.headingChoice);
        NodeMan.get("fovSwitch").selectOption(state.fovChoice);
        setRenderOne();
    };
    apply(after);
    UndoManager.add({description: "Find Nighttime Viewpoint", undo: () => apply(before), redo: () => apply(after)});
    params.status = `viewing location ${choice.latitude.toFixed(2)}, ${choice.longitude.toFixed(2)}; `
        + `field above ${choice.minAltitude.toFixed(0)}°, Sun ${choice.sunAltitude.toFixed(0)}°; `
        + `${choice.date.toISOString().slice(0, 10)} (not the photo location)`;
}

/**
 * The one-click path: calibrate on the current frame, analyze the In/Out range, identify the
 * stars against the catalog, and sync the camera to the solve.
 *
 * Each stage gates the next on what it actually produced, not on the shared module state: a
 * calibration whose context died (sitch/video changed mid-decode, or a newer calibration click
 * superseded it) returns false, a failed or aborted analysis returns null, and an identify that
 * found nothing leaves no solved.ok - in each case the chain stops so the stage's own failure
 * status stays on screen rather than being overwritten by the next stage's "run Analyze first"
 * complaint, and so a click's analysis and camera sync can never land on a video swapped in
 * after the click. A failed MEASUREMENT does not stop the chain: detectStarSize keeps the
 * previous (or default) parameters on failure precisely so the analysis remains runnable.
 */
async function runFullStarTracker() {
    if (!await detectStarSize()) return;
    const analyzed = await runStarTracker();
    setRenderOne();
    if (!analyzed) return;
    // No sync call here any more: identifyStars does it whenever "Sync camera to star field"
    // is set, so the one-click path and the Identify button now agree, and clearing the flag
    // means Star Tracker Analysis leaves the camera alone rather than quietly taking it anyway.
    await identifyStars();
}

/**
 * Add the "Star Tracker" folder under Video.
 *
 * Idempotent, and a no-op without a video - the same guards the neighbouring motion-analysis
 * menus use, so a sitch with no video does not grow a dead folder.
 */
export function setupStarTrackerMenu() {
    if (!guiMenus.video) return;
    if (!NodeMan.exists("video")) return;
    // A folder whose DOM has gone was destroyed with the menu bar; treat it as absent rather than
    // letting a stale reference suppress the rebuild.
    if (folder && folder.domElement && folder.domElement.isConnected) return;
    folder = null;

    // Development hook, for driving and inspecting the manual naming through the browser bridge.
    // Installed here, not at module scope: isLocal is resolved during startup, after this file
    // is evaluated (the same reason StarAdjustOptimize installs its hook late).
    if (isLocal && typeof window !== "undefined") {
        window.__starTracker = {result: () => result, setStarLabel, addStarAt, applyManualLabels,
            runFullStarTracker, moveToNightView, enableSharedStarLabels, sharedStarLabelsActive, registerSkyPhoto,
            status: () => ({running, trackerHasWork, status: params.status}),
            router: () => getInteractionRouter()};
    }

    folder = guiMenus.video.addFolder("Star Tracker").close()
        .tooltip("Find the stars in the video, track them from the In frame to the Out frame, and identify them "
            + "against a star catalog. The result can point the look camera to match the footage, "
            + "and finds objects that move against the stars.");
    // The first row of the folder: it is the one-click path, and the row most people open the
    // folder for.
    folder.add({all: () => { runFullStarTracker(); }}, "all").asAction("start")
        .name("Star Tracker Analysis")
        .tooltip("Run every step: Detect Star Size on the current frame, Find Candidate Stars from the In frame "
            + "to the Out frame, then Identify Stars (catalog).\n"
            + "With Sync Camera to Star Field on, a successful identification also points the look camera. "
            + "The first identification downloads a 2.5 MB star catalog.");
    if (Globals.isMobile) {
        folder.add(manualStar, "addOnTap").name("Tap to Add a Star").listen()
            .tooltip("After finding candidate stars, tap a missed star. Touch and hold a circle to name it.")
            .onChange(on => {
                if (!on) return;
                if (!result || running) {
                    manualStar.addOnTap = false;
                    showViewMessage(videoView(), running ? "Wait for the analysis to finish." : "Run Find Candidate Stars first.", {wrap: true});
                    return;
                }
                resetCompletionFade();
                params.showStars = true;
                if (guiMenus.video.mode === "DOCKED" && Globals.menuBar?.slots?.includes(guiMenus.video)) {
                    guiMenus.video.close();
                }
                showViewMessage(videoView(), "Tap a missing star. Hold a circle to name it.", {wrap: true});
                setRenderOne();
            });
    }
    const starController = NodeMan.get("starTrackCameraController", false);
    if (starController) {
        if (!Sit.templateSource) {
            folder.add(starController, "autoAnalyzeImages").name("Analyze New Images").listen()
                .tooltip("Automatically analyze an imported image in a fresh scene, before a search, camera setup or earlier analysis.");
        } else if (templateOptions(Sit).findNightView) {
            folder.add({get setup() { return videoView()?.videoData?._templateViewingStatus || 'Waiting for a solved star field'; }}, 'setup')
                .name('Viewing Setup').listen().disable()
                .tooltip('Missing location and time are chosen for a clear nighttime view. User edits and metadata are preserved. Inferred viewing values do not identify where or when the image was captured.');
        }
        folder.add(starController, "registerPhotoInSky").name("Register Photo in Sky").listen()
            .onChange(on => {
                if (on) {
                    if (activeSkyPhoto()) { releaseRegisteredPhotoCamera(); enableSharedStarLabels(); }
                    else registerSkyPhoto();
                }
                setRenderOne();
            })
            .tooltip("Keep this photo at its solved position in the sky. Look can pan and zoom independently; Video labels stay on the photo. Turn on before analysis to register the first successful solve. The Look photo overlay and its opacity controls still apply. Registration is saved with the scene.");
        folder.add({register: registerSkyPhoto}, "register").name("Re-register Photo")
            .tooltip("Replace the saved photo registration with the current successful solve and center Look on it.");
        folder.add({move: moveToNightView}, "move").name("Find Nighttime Viewpoint")
            .tooltip("Move to a dark viewing location with the fitted star field above the horizon. This is a viewing aid, not a measurement of where the photograph was taken. Undo restores the previous location and time.");
        folder.add(starController, "allowNightViewDateChange").name("Allow Date Change").listen()
            .tooltip("Let Find Nighttime Viewpoint choose a nearby date if this field cannot be seen clearly at night on the current date.");
    }
    addVideoAnalysisResolutionMenu(folder, () => videoView()?.videoData);
    // The separate steps of Star Tracker Analysis, and the chart export, in the main folder so they
    // are next to the button that runs them all. Detect Star Size stays in Tweaks with the sliders
    // it sets.
    folder.add({run: async () => { await runStarTracker(); setRenderOne(); }}, "run").asAction("start")
        .name("Find Candidate Stars")
        .tooltip("Detect blobs on every frame from the In frame to the Out frame, link them into tracks, "
            + "and sort the tracks into stars, moving objects, light clusters and rejects. "
            + "It does not identify the stars.");
    folder.add({identify: () => { identifyStars(); }}, "identify").asAction("start")
        .name("Identify Stars (catalog)")
        .tooltip("Match the stars from Find Candidate Stars to a star catalog, and label them. Stars "
            + "you clicked off are left out. With no analysis of this video yet, it runs Find Candidate "
            + "Stars first. The first use downloads a 2.5 MB catalog.\n"
            + "With Sync Camera to Star Field on, a success also points the look camera.");
    folder.add({triples: () => { identifyByBrightTriples(); }}, "triples").asAction("start")
        .name("Identify Bright Triples")
        .tooltip("Name a few bright dots from their triangles, for a clip with too few stars for Identify "
            + "Stars, which runs this by itself when it fails. It uses the planets and the stars brighter "
            + "than Bright Triples: magnitude limit (in Tweaks), above the horizon at the In frame unless "
            + "Bright Triples: above horizon only is off. The names then fit the camera as names given by "
            + "hand do. It replaces the names on the circles; Undo puts them back. With no analysis of "
            + "this video yet, it runs Find Candidate Stars first.");
    folder.add({chart: () => { makeStarChart(); }}, "chart").name("Make Star Chart (PNG)")
        .tooltip("Download star-chart.png: each star found, drawn once at its place on the solved sky "
            + "map and sized by its measured brightness. Identified stars get their names.\n"
            + "Chart: object tracks adds the paths of moving objects.");
    // In the main folder, not down in Tweaks. Star Tracker Analysis syncs the camera itself on
    // success, so this is the button for the case where it did NOT - a run that had to be tuned
    // by hand, or one whose sync was undone by moving the camera afterwards. That is a
    // main-folder action following a main-folder action, not a tweak.
    folder.add(params, "syncCameraToStars").name("Sync Camera to Star Field").listen()
        .onChange((v) => { if (v) syncCameraToStarTrack(); else restoreCameraChoices(); })
        .tooltip("Point the look camera with the solve: \"Star Track\" selected as both the "
            + "heading and the FOV source, so the rendered sky matches the footage's pointing "
            + "and framing. Applied whenever an identification succeeds. Clearing it puts both "
            + "back to the sources they were on before - it does not merely stop updating "
            + "them - so you can compare the solved pointing against your own and switch "
            + "between them.");
    // The box reads the video, not a stored flag: Point Track or Motion Analysis can replace this
    // stabilization, and a new analysis turns it off, and the box must show that.
    const stabilizeRow = {
        get stabilizeOnStars() { return starStabilizationOn(); },
        set stabilizeOnStars(on) { setStarStabilization(on); },
    };
    folder.add(stabilizeRow, "stabilizeOnStars").name("Stabilize on Stars").listen()
        .tooltip("Hold the stars still in the video. Each frame is moved and rotated so that the stars "
            + "stay where they are on the In frame, and the edges of the picture move instead. Uses the "
            + "frame-to-frame fit from Find Candidate Stars, so the stars do not need names.\n"
            + "It replaces any other stabilization. A new analysis turns it off, because the analysis "
            + "must read the frames as recorded.");
    folder.add(params, "fadeAtCompletion").name("Fade at completion")
        .tooltip("When an identification succeeds, fade out the working marks one layer at a time, one "
            + "second each: the quad lines, then the star circles, then the catalog-number labels. "
            + "The named stars keep their labels. If fewer than 12 stars have names, the brightest "
            + "numbered stars keep theirs too.\n"
            + "Each layer's switch in Star Tracker Display is turned off as it goes, so you can turn it back on. "
            + "An inconclusive or failed search keeps its markers, so you can inspect its candidates and name stars by hand.");
    // The same optimization the Video Adjustments folder offers, reachable from here as well: it
    // tunes the picture FOR this analysis, so this is where somebody about to run one looks for it.
    // The builder adds its own Enough / Abort / status alongside, so a run started here can also be
    // stopped here.
    starOptimizeMenuBuilder?.(folder, "Optimize Adjustments for Frame");
    const statusController = folder.add(params, "status").name("Status").listen().disable()
        .tooltip("Shows what the Star Tracker is doing now, or the result of its last step. "
            + "Hold the pointer over the value to read a long message in full.");
    // Status strings routinely outgrow the readout ("identify failed: round-0 rematch
    // collapsed" shows as "identify failed: round-...") so the full text rides the row's
    // hover tooltip. The VISIBLE menu rows are MenuMirror twins of this controller, not its
    // own DOM, and twins only copy a tooltip at creation - so each frame the title is
    // stamped onto every Status row currently displaying this status text (an unrelated
    // Status row can only collide when its text is identical, making the stamp a no-op in
    // meaning). The loop retires when this folder's own row leaves the document - a menu
    // rebuild spawns a fresh one.
    const statusInput = statusController.domElement?.querySelector?.("input");
    if (statusInput) {
        // A timer rather than requestAnimationFrame: rAF pauses in hidden tabs, and a hover
        // tooltip needs half-second freshness, not frame accuracy.
        let wasConnected = false;
        const timer = setInterval(() => {
            const connected = statusInput.isConnected;
            if (connected) wasConnected = true;
            if (wasConnected && !connected) {
                clearInterval(timer);
                return;
            }
            for (const row of document.querySelectorAll(".controller.string")) {
                if (row.querySelector(".name")?.textContent !== "Status") continue;
                const inp = row.querySelector("input");
                if (inp && inp.value === params.status && inp.title !== params.status) {
                    inp.title = params.status;
                }
            }
        }, 500);
    }

    folder.add(params, "useMask").name("Use mask")
        .tooltip("Exclude the enabled Video > Masking mask from star detection, background "
            + "measurement and photometry. On still images, identification also excludes "
            + "catalog stars hidden by the mask. Use Mask Ground (auto) to mask foreground.");
    folder.add(params, "autoMaskForeground").name("Auto mask still images")
        .tooltip("Mask foreground in still images using color and texture.");
    folder.add(params, "autoMaskVideo").name("Auto mask video (experimental)")
        .tooltip("Off by default. Recompute foreground for each analyzed video frame to follow pans "
            + "and zooms. Adds processing time and can exclude sky. Near-black frames are left "
            + "unmasked. Inspect Show Mask before relying on it. Painted masks remain separate.")
        .onChange(() => { clearForegroundPreview(); setRenderOne(); });
    folder.add(params, "applyAdjustments").name("Apply adjustments")
        .tooltip("Analyze the frame as you SEE it, with the Video Adjustments applied - levels, "
            + "curves, sharpen, blur, brightness and the rest. Off analyzes the raw decoded "
            + "frame instead, which can find stars that are not visible on screen, or miss ones "
            + "that only the adjustments bring out. Does nothing when no adjustments are set.");
    folder.add(params, "fitLens").name("Fit lens from stars")
        .tooltip("Fit the camera lens from the star field and judge motion on the sphere instead "
            + "of with a flat 2D model. On a wide-angle clip the flat model is biased at the frame "
            + "edges and reports edge stars as moving. Refuses to fit when the clip does not "
            + "constrain a lens, so it is safe to leave on.");
    folder.add(params, "fixedCamera").name("Fixed camera")
        .tooltip("The camera did not move, turn or zoom during the clip (a mounted allsky or "
            + "meteor camera). The sky then turns rigidly about one axis at one rate, so the "
            + "solver fits three numbers for the whole clip instead of an orientation per "
            + "frame - far more robust on a sparse or very wide field, and it reports the "
            + "exposure interval the fitted rate implies. Leave off for hand-held or panned "
            + "footage.");
    folder.add(params, "fromTimelapse").name("From timelapse")
        .tooltip("The video is a single stacked timelapse image of star trails, taken by a "
            + "fixed camera between the In and Out frames. Star Tracker Analysis then finds the trails "
            + "and their center of rotation, takes each trail's START as the star's position at "
            + "the In frame, identifies those stars, and fits the lens (projection, curve, focal "
            + "length and optical centre) and the fixed camera's pointing from both ends of every "
            + "trail, with refraction. Sync Camera to Star Field then sets the Fisheye render and "
            + "holds the camera still relative to the ground.");
    folder.add(params, "lensStatus").name("Lens").listen().disable()
        .tooltip("Shows the result of the lens fit: the lens type, its field of view and the fit error, "
            + "or why no lens was fitted. \"off\" means Fit lens from stars is off. "
            + "The full lens is shown in Camera > Lens.");
    // The overlay switches, in a sub-menu of their own so the main folder stays short. In the
    // order they are reached for: the circles, the names beside them, the solver's quad lines,
    // then the less-used classes. Each gates exactly one layer.
    // The three the completion fade retires are .listen()ed, because it turns them off from
    // code and a checkbox that still reads "on" over a layer that is gone is worse than no
    // checkbox at all. lil-gui polls the value, and the poll reaches the menu-bar mirror twins
    // the same way the Status row's does.
    const display = folder.addFolder("Star Tracker Display").close()
        .tooltip("What the Star Tracker draws on the video: the star circles, names and quad lines, the "
            + "moving objects, the light clusters and the rejected tracks. Also the detections shown "
            + "during a scan, and the object tracks on the star chart.");
    display.add(params, "showStars").name("Show star markers").onChange(setRenderOne).listen()
        .tooltip("Draw a green circle around each star that the tracker found, identified or not. Only the "
            + "circles - the catalog names and the quad lines have their own switches, so the names "
            + "can be read over clean video with every circle hidden.\n"
            + "Click a circle to leave that star out of Identify Stars; click it again to put it back.\n"
            + "Right-click a circle for its menu: name it as a planet or a star, leave it out, or delete a "
            + "circle you added. When three circles have names, the camera is fitted to them.\n"
            + "Ctrl-click (Cmd-click on a Mac) the video to add a circle where none was found.");
    display.add(params, "showStarNames").name("Show star names").onChange(setRenderOne)
        .tooltip("Label identified stars when the camera is not well registered. After a good camera sync, "
            + "use Show > Celestial > Labels > Star/Planet Names in Video instead. Star markers have their own switch.");
    display.add(params, "showHipNumbers").name("Show HIP star numbers").onChange(setRenderOne)
        .listen()
        .tooltip("Include the stars whose catalog entry has no proper name - Bayer designations "
            + "(Alpha Cas) and bare HIP numbers. Most matches are these, so they are most of the "
            + "labelling; turning them off leaves the named stars - Deneb, Schedar - on their "
            + "own. Needs Show star names.");
    display.add(params, "showQuadLines").name("Show quad lines").onChange(setRenderOne).listen()
        .tooltip("Draw the four-star shapes the blind solve matched against the catalog, with "
            + "line weight showing how much of the field each one explains. They are the visible "
            + "evidence for the identification; turn them off once you trust it.");
    display.add(params, "showMoving").name("Show moving").onChange(setRenderOne)
        .tooltip("Draw a red circle on each track that moves against the stars, labeled with how far it "
            + "moved, in pixels. It shows only on the frames where the track was seen.");
    display.add(params, "showClusters").name("Show light clusters").onChange(setRenderOne)
        .tooltip("Draw a dashed orange ring around lights that move together, and around faint moving "
            + "objects that no single track follows. The label gives the number of lights and the "
            + "distance moved, in pixels.");
    display.add(params, "showRejected").name("Show rejected").onChange(setRenderOne)
        .tooltip("Draw the tracks that are neither stars nor moving objects.\n"
            + "Gray dashed circle: seen too rarely, or too scattered, to be a steady source.\n"
            + "Yellow circle: fixed in the frame, not on the sky, for example a hot pixel or burned-in text.");
    display.add(params, "showDuringAnalysis").name("Display during analysis")
        .tooltip("While an analysis is scanning, circle each frame's detections as they are "
            + "found. Nothing is solved yet at that point, so these are raw detections - every "
            + "one drawn the same, with no classification or names - which is what makes a bad "
            + "detect threshold or blob size obvious without waiting for the run to finish.");
    display.add(params, "chartTracks").name("Chart: object tracks")
        .tooltip("Include the paths of moving objects (solid red) and light clusters (dashed orange) in "
            + "Make Star Chart (PNG), with an arrowhead at the end of each path. Off: the chart shows stars only.");

    const tweaks = folder.addFolder("Star Tracker Tweaks").close()
        .tooltip("Detection and classification settings, and Detect Star Size, the first step of Star Tracker Analysis.");

    tweaks.add(params, "autoSigma").name("Auto detect threshold")
        .tooltip("Set Detect threshold from the footage when Star Tracker Analysis or Detect Star Size runs, "
            + "instead of using the slider value. It tests the In, middle and Out frames, and picks the "
            + "level where the blob count stops falling as the threshold goes up.\n"
            + "The slider then shows the chosen value. When the frames have too few blobs to judge, "
            + "the slider value is used.");
    threshSigmaController =
        tweaks.add(params, "threshSigma", 2, 10, 0.25).name("Detect threshold (sigma)")
            .tooltip("How far above the surrounding background a blob must be to count as a detection, in "
                + "sigma (standard deviations of the background noise). Higher = fewer, brighter "
                + "detections.\nAuto detect threshold sets this value when it is on.");
    // A hand-edited value is a user preference, not a measurement - it must survive sitch
    // teardown, where a calibrated one falls with its calibration. The edit also invalidates
    // any calibration still awaiting its frame, or that request would land afterwards,
    // overwrite the user's choice, and mark it calibrated.
    minAreaController = tweaks.add(params, "minArea", 2, 40, 1).name("Min blob area (px)")
        .onFinishChange(() => {
            minAreaCalibrated = false;
            // Deliberate, so a Star Tracker Analysis will now run with it rather than quietly measuring
            // over it. Pressing Detect Star Size still overwrites it - that is what it is for.
            minAreaChosen = true;
            calibrationRequest++;
            // The cancelled request may never return; its "measuring" status is now ours to
            // clear, or it sits there describing work that no longer exists.
            if (calibrationPending) {
                calibrationPending = false;
                params.status = "calibration cancelled by edit";
            }
        })
        .tooltip("Smallest blob, in pixels, that counts as a star. Smaller blobs are rejected as noise.\n"
            + "Detect Star Size measures it. A value you set by hand is kept by Star Tracker Analysis, "
            + "until you press Detect Star Size.");
    // Blob sizes depend on resolution, zoom and exposure, so the pixel-scale settings are
    // measurable rather than guessable - this measures them from the frame on screen.
    // measure:true - pressing this IS the request to re-measure, so it overwrites a blob size
    // however it was arrived at. The chained call inside Star Tracker Analysis deliberately does not.
    tweaks.add({cal: () => { detectStarSize({measure: true}); }}, "cal")
        .name("Detect Star Size (current frame)")
        .tooltip("Measure the star blobs on the current frame, and set Min blob area and the measuring "
            + "apertures from them. Use a typical frame.\n"
            + "Star Tracker Analysis also does this first, but keeps a Min blob area that you set by hand.");
    tweaks.add(params, "minObservations", 3, 40, 1).name("Min detections per track")
        .tooltip("Fewest detections a track needs before it is classified. Shorter tracks are ignored.");
    tweaks.add(params, "driftSignificance", 2, 20, 0.5).name("Moving: significance")
        .tooltip("How certain a track's drift against the stars must be before the track is called "
            + "moving: the drift divided by its uncertainty. Higher = fewer false movers.");
    tweaks.add(params, "driftMinSigmas", 2, 40, 1).name("Moving: min drift (sigma)")
        .tooltip("Smallest total drift, over the life of a track, for the track to be called moving, in "
            + "multiples of the measured position noise. It stops a tiny but certain drift from "
            + "counting as motion.");
    tweaks.add(params, "tripleMagLimit", -1.5, 3, 0.1).name("Bright Triples: magnitude limit")
        .tooltip("Identify Bright Triples uses the planets and the stars brighter than this magnitude. "
            + "Smaller numbers are brighter. 3, the default, gives about 180 objects over the whole sky "
            + "and takes a few seconds; 2 gives about 50 and takes a fraction of a second. A higher "
            + "limit can name fainter stars, and finds more triples that fit by chance.");
    tweaks.add(params, "tripleAboveHorizon").name("Bright Triples: above horizon only")
        .tooltip("Off by default: Identify Bright Triples uses the whole sky, with the planets where they "
            + "are on the sitch's date, so a wrong place or time does not throw out the right stars. Turn "
            + "it on when the place and time are certain: it then uses only the objects above the horizon, "
            + "which is faster and gives fewer triples that fit by chance.");


    folder.add({clear: () => { resetStarTracker(); setRenderOne(); }}, "clear").asAction("reset").name("Clear")
        .tooltip("Discard the analysis, its overlay and the Camera > Lens values, and remove the Star "
            + "Track choices from the camera heading and FOV. Your settings are kept.");
}
