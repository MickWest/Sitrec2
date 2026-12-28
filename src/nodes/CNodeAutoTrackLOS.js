// Camera + Point Track - An LOS source that uses the Point Track system (CObjectTracking,
// still "auto tracking" internally) to modify the camera's LOS so it passes through the
// tracked pixel in the video.
//
// This parallels CNodeTrackingOverlay.getValueFrame() (Manual Tracking, "Camera + Object
// Track") but reads the pixel position from the point tracker's trackedPositions
// (interpolated at non-keyframe frames) instead of from manually-placed keyframes. Both
// keep positions in original-video pixels, and both turn a pixel into a ray with the same
// function, videoPixelRay() in VideoPixelRay.js, using the lens matched to the clip.
// The live canvas (its size, letterbox, zoom and pan) plays no part in the LOS.

import {CNode} from "./CNode";
import {NodeMan, Sit} from "../Globals";
import {assert} from "../assert";
import {extractFOV} from "./CNodeControllerVarious";
import {getObjectTracker} from "../CObjectTracking";
import {unobservedLensSpans, videoPixelRay} from "../VideoPixelRay";
import {videoTrackingLens} from "../VideoTrackingLens";
import {hiddenSpanAt} from "../PointTrackHidden";

export class CNodeAutoTrackLOS extends CNode {
    constructor(v) {
        super(v);
        this.input("cameraLOSNode");
        this.input("fovNode");
        // videoView is looked up at eval time (it's not in the compute graph),
        // so we just store its ID here.
        this.videoViewID = v.videoView ?? "video";
        // Must match Sit.frames so that a CNodeSwitch whose current choice is this node
        // reports a non-zero frame count to downstream traverse/display nodes. Without this,
        // the Switch would set its own frames to 0 when this input is selected, and traverse
        // nodes (which iterate 0..LOS.frames) would produce empty arrays.
        this.frames = Sit.frames;
        this.useSitFrames = true;
    }

    getVideoView() {
        return NodeMan.get(this.videoViewID, false);
    }

    hasTrackData() {
        const tracker = getObjectTracker();
        return !!(tracker && tracker.trackedPositions && tracker.trackedPositions.size > 0);
    }

    // The ray needs only the original video's pixel space, which is where the tracker
    // keeps its positions. Nothing about the video view's layout has to be ready.
    hasVideoGeometry() {
        const vv = this.getVideoView();
        if (!vv) return false;
        return vv.originalVideoWidth > 0 && vv.originalVideoHeight > 0;
    }

    // The frames that getValueFrame gives an unobserved LOS for, as sorted runs
    // [{start, end}] (both ends inclusive) that do not touch: every frame of the
    // point track with no point. That is a hidden frame, a frame between two
    // points (interpolated: a missed or a deleted point), a frame beside a hidden
    // section, and a frame before the first point or after the last. The
    // position on such a frame is a guess, and a fit that takes a guess as an
    // observation fits the guess: a 10-frame straight extension gave 13-20 m of
    // error, against 2.6 m with those frames left out. Only measured, user and
    // estimated points are observations. There are none when the LOS falls back
    // to the camera LOS (no tracker, no points, no video geometry).
    // For a calibrated lens, count measured pixels outside the lens too.
    unobservedSpans(includeLens = true) {
        const tracker = getObjectTracker();
        const video = this.getVideoView();
        if (!tracker || !video || !this.hasVideoGeometry()) return [];
        const positions = tracker.trackedPositions;
        if (!positions?.size) return [];
        const frames = this.frames;
        if (includeLens) {
            const manual = NodeMan?.get?.("trackingOverlay", false);
            const lens = videoTrackingLens(video, this.in?.cameraLOSNode, manual?.useCameraLens);
            if (lens) {
                // Match trackedLOS, including any smoothing applied to measured points.
                const output = tracker.getOutputPositions?.() ?? positions;
                return unobservedLensSpans(video, lens, frames, f => {
                    const p = positions.has(f) && output.get(f);
                    return p && [p.x, p.y];
                });
            }
        }
        const cache = this._unobserved;
        if (cache?.positions === positions && cache.revision === positions.revision && cache.frames === frames) {
            return cache.spans;
        }
        const spans = [];
        let start = null;
        for (let f = 0; f < frames; f++) {
            if (!positions.has(f)) { if (start === null) start = f; }
            else if (start !== null) { spans.push({start, end: f - 1}); start = null; }
        }
        if (start !== null) spans.push({start, end: frames - 1});
        this._unobserved = {positions, revision: positions.revision, frames, spans};
        return spans;
    }

    getValueFrame(f) {
        const videoView = this.getVideoView();
        const tracker = getObjectTracker();

        // Fall back to the plain camera LOS if prerequisites aren't met.
        // This keeps the option usable even before the user has started tracking.
        if (!tracker || !videoView || !this.hasVideoGeometry()) {
            return this.in.cameraLOSNode.getValueFrame(f);
        }

        // Check just the cached point gaps here. trackedLOS already tests
        // the lens on this frame. Only the traverse needs a full mask scan.
        const run = hiddenSpanAt(this.unobservedSpans(false), Math.floor(f));
        if (run) return this.unobservedLOS(f, run, tracker, videoView);
        return this.trackedLOS(f, tracker, videoView) ?? this.in.cameraLOSNode.getValueFrame(f);
    }

    // The ray through the tracked pixel on frame f, or null when the frame has
    // no position or the camera LOS has no image axes. Position and heading are
    // new objects; the camera LOS node's own values are not changed.
    trackedLOS(f, tracker, videoView) {
        const los = this.in.cameraLOSNode.getValueFrame(f);

        // Auto tracker output stays in original source pixels, regardless of
        // the playback cap or analysis resolution.
        const pos = tracker.getInterpolatedPosition(Math.floor(f));
        if (!pos) return null;

        const vFOV = extractFOV(this.in.fovNode.getValueFrame(f));

        // If the camera LOS didn't supply up/right (some LOS sources don't), we can't build the ray.
        if (!los.up || !los.right || !los.heading) return null;

        const manual = NodeMan?.get?.("trackingOverlay", false);
        const lens = videoTrackingLens(videoView, this.in.cameraLOSNode, manual?.useCameraLens);
        const heading = videoPixelRay(los, vFOV, pos.x, pos.y,
            videoView.originalVideoWidth, videoView.originalVideoHeight,
            videoView.videoData?.effectiveRotation ?? 0, lens);
        if (!heading) return {...los, unobserved: true, angularSize: null};
        los.heading = heading;
        // A tracked pixel can be a different object from the recorded
        // centreline target. It needs its own size observation.
        los.angularSize = null;
        // up and right are no longer valid after the tilted heading; downstream consumers only use heading.
        los.up = undefined;
        los.right = undefined;

        assert(!isNaN(los.heading.x) && !isNaN(los.heading.y) && !isNaN(los.heading.z),
            "CNodeAutoTrackLOS:getValueFrame: los.heading is NaN at frame " + f);

        return los;
    }

    // A frame in the run {start, end} of frames with no point (a hidden section,
    // a gap between points, or the frames past an end). It carries `unobserved: true`:
    // the traverse methods and fits leave it out. Every LOS consumer still gets
    // a finite ray, so the heading is a placeholder, not a measurement: the
    // direction moves at an even rate from the tracked ray just before the
    // section to the one just after it (normalized linear interpolation), or
    // holds the one side that has a ray, or is the camera boresight. The
    // position is the camera position on this frame.
    unobservedLOS(f, {start, end}, tracker, videoView) {
        const los = this.in.cameraLOSNode.getValueFrame(f);
        const before = start > 0 ? this.trackedLOS(start - 1, tracker, videoView) : null;
        const after = end + 1 < this.frames ? this.trackedLOS(end + 1, tracker, videoView) : null;
        if (before || after) {
            const part = before && after ? (f - (start - 1)) / (end + 1 - (start - 1)) : before ? 0 : 1;
            const from = (before ?? after).heading, to = (after ?? before).heading;
            const heading = from.clone().lerp(to, part);
            if (heading.lengthSq() > 1e-12) los.heading = heading.normalize();
            los.up = undefined;
            los.right = undefined;
        }
        los.angularSize = null;
        los.unobserved = true;
        return los;
    }
}
