import {isHiddenFrame, normalizeHiddenSpans} from "./PointTrackHidden";

// Keep raw observations separate from derived output, and cheaply detect edits
// when a cached smoothed track is used by many display/LOS consumers.
//
// hiddenSpans (PointTrackHidden.js) are the sections where the object cannot
// be seen. A hidden frame never holds a point: set() refuses one, so no
// tracking path, estimate or restore can put a position there.
//
// coveredPoints are the points that a hidden section covers, kept aside as
// {point, user} (user: it was a user point). No reader of the track sees
// them. When a frame is shown again, its point comes back (setHiddenSpans), so
// Hidden From Here followed by Visible From Here loses nothing.
//
// unmeasuredFrames are the frames where the tracker looked and did not find
// the object. They are for the tracking run only (CObjectTracking
// getRawInterpolatedPosition): everywhere else such a frame is like a frame
// that was never tracked, and it is not saved.
export class TrackPositionMap extends Map {
    coveredPoints = new Map();

    set(frame, position) {
        if (this.hiddenSpans?.length && isHiddenFrame(this.hiddenSpans, frame)) return this;
        this.revision = (this.revision || 0) + 1;
        this.unmeasuredFrames?.delete(frame);
        return super.set(frame, position);
    }
    // Replace the hidden sections. A point inside a section goes into
    // coveredPoints, marked as a user point when `userPoints` has its frame; a
    // covered point whose frame is no longer hidden comes back. Returns the
    // frames of the user points that came back. Clearing points keeps the
    // sections.
    setHiddenSpans(spans, userPoints = null) {
        this.hiddenSpans = normalizeHiddenSpans(spans);
        const back = [];
        for (const [frame, kept] of this.coveredPoints) {
            if (isHiddenFrame(this.hiddenSpans, frame)) continue;
            this.coveredPoints.delete(frame);
            super.set(frame, kept.point);
            if (kept.user) back.push(frame);
        }
        for (const frame of [...this.keys()]) {
            if (!isHiddenFrame(this.hiddenSpans, frame)) continue;
            this.coveredPoints.set(frame, {point: this.get(frame), user: !!userPoints?.has(frame)});
            super.delete(frame);
        }
        for (const frame of [...(this.unmeasuredFrames ?? [])]) {
            if (isHiddenFrame(this.hiddenSpans, frame)) this.unmeasuredFrames.delete(frame);
        }
        this.revision = (this.revision || 0) + 1;
        return back;
    }
    // Set or remove (kept = null) the covered point of one frame: for undo and
    // for loading a save.
    setCovered(frame, kept) {
        if (kept) this.coveredPoints.set(frame, {point: {...kept.point}, user: !!kept.user});
        else this.coveredPoints.delete(frame);
    }
    // Forget the covered points that test(frame, kept) picks: a clear of
    // points clears them too, so a cleared point never comes back.
    forgetCovered(test) {
        for (const [frame, kept] of this.coveredPoints) if (test(frame, kept)) this.coveredPoints.delete(frame);
    }
    delete(frame) {
        if (!this.has(frame)) return false;
        this.revision = (this.revision || 0) + 1;
        return super.delete(frame);
    }
    clear() {
        this.revision = (this.revision || 0) + 1;
        this.unmeasuredFrames?.clear();
        this.coveredPoints.clear();
        super.clear();
    }
    markUnmeasured(frame) {
        super.delete(frame);
        // A hidden frame is already "no position", for a stated reason.
        if (this.hiddenSpans?.length && isHiddenFrame(this.hiddenSpans, frame)) return;
        if (!this.unmeasuredFrames) this.unmeasuredFrames = new Set();
        this.unmeasuredFrames.add(frame);
        this.revision = (this.revision || 0) + 1;
    }
}

export function normalizeTrackSmoothing(frames) {
    const n = Math.round(Number(frames));
    return Number.isFinite(n) && n >= 2 ? Math.min(10, n) : 0;
}

export function smoothPointTrack(positions, userPoints, frames) {
    const n = normalizeTrackSmoothing(frames);
    if (!n) return positions;
    const output = new Map();
    output.hiddenSpans = positions.hiddenSpans;
    const radius = Math.ceil((n - 1) / 2);
    for (const [frame, point] of positions) {
        if (userPoints.has(frame)) { output.set(frame, {...point}); continue; }
        let x = point.x, y = point.y, weight = 1;
        // Always take pairs at equal time offsets: no phase lag on a constant
        // velocity track, including at the ends. Stop at gaps and user anchors.
        for (let d = 1; d <= radius; d++) {
            const left = positions.get(frame - d), right = positions.get(frame + d);
            if (!left || !right) break;
            // Even windows share the outer sample between both ends, keeping
            // the filter centered on the requested frame rather than halfway
            // between frames.
            const w = n % 2 === 0 && d === radius ? 0.5 : 1;
            x += w * (left.x + right.x);
            y += w * (left.y + right.y);
            weight += 2 * w;
            if (userPoints.has(frame - d) || userPoints.has(frame + d)) break;
        }
        output.set(frame, {...point, x: x / weight, y: y / weight});
    }
    return output;
}
