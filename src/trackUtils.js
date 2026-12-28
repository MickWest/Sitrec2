// get heading in the local tangent plane - i.e. the compass heading
import {NodeMan, Sit} from "./Globals";
import {degrees} from "./utils";
import {getLocalUpVector, getLocalNorthVector} from "./SphericalMath";
import {V3} from "./threeUtils";
import {trackMotion, trackTangent} from "./TrackMotion";

// Clockwise from local north. During a hold, use the nearest non-zero
// displacement so visiting the frame directly gives the same heading.
export function trackHeading(source, f, pos=source.p(f)) {
    const up=getLocalUpVector(pos), north=getLocalNorthVector(pos);
    const east=V3().crossVectors(north,up).normalize();
    const {velocity}=trackMotion(source,f,pos,Sit.fps/(Sit.simSpeed || 1));
    velocity.projectOnPlane(up);
    if (velocity.lengthSq() <= 1e-10 && source.frames > 1) {
        velocity.copy(trackTangent(source,f)).projectOnPlane(up);
    }
    if (velocity.lengthSq()<=1e-10) return 0;
    return degrees(Math.atan2(velocity.dot(east),velocity.dot(north)));
}

// per frame velocity vector
// source = track object
// f = frame number
// given that source.p(f) is the position at frame f
// we calculate the velocity vector at f as the position at f+1 minus the position at f
export function trackVelocity(source, f, debugN=0) {
    if (f > Sit.frames - 2) f = Sit.frames - 2; // hand out of range
    if (f < 0) f = 0

    const fwd = source.p(f + 1).sub(source.p(f))
    return fwd
}

// per frame direction vector (normalized velocity)
export function trackDirection(source, f, debugN=0) {
    return trackVelocity(source, f, debugN).normalize();
}

// Coordinated-turn roll comes from horizontal speed and signed heading rate.
// A pull-up or a descent in the same vertical plane has no lateral acceleration.
export function horizontalTurnBank(velocityA, velocityB, velocity, up, secondsBetween, secondsPerFrame) {
    const a = velocityA.clone().projectOnPlane(up);
    const b = velocityB.clone().projectOnPlane(up);
    const speed = velocity.clone().projectOnPlane(up).length() / secondsPerFrame;
    if (!(speed >= 0.01 && a.lengthSq() > 1e-12 && b.lengthSq() > 1e-12 && secondsBetween > 0)) return null;
    const deltaHeading = Math.atan2(-V3().crossVectors(a, b).dot(up), a.dot(b));
    return Math.atan(speed * deltaHeading / (9.77468 * secondsBetween));
}

// Centred second difference in m/s². At an endpoint use the nearest
// complete stencil, and treat a straight two-point segment as unaccelerated.
export function trackAcceleration(source, f) {
    const frames = source.frames || Sit.frames;
    const dt = (Sit.simSpeed ?? 1) / Sit.fps;
    if (frames < 3 || !(dt > 0)) return V3();
    const centre = Math.max(1, Math.min(f, frames - 2));
    const p = source.p(centre);
    const before = p.clone().sub(source.p(centre - 1));
    const after = source.p(centre + 1).clone().sub(p);
    return after.sub(before).divideScalar(dt * dt);
}

// Total 3D acceleration in g, matching CNodeGForce (no gravity offset).
// Keep its end-of-track clamp: the last position is often unreliable.
export function trackGForce(source, f) {
    if (!source) return NaN;
    const frames = source.frames || Sit.frames;
    const fps = (source.fps ?? Sit.fps) / (Sit.simSpeed ?? 1);
    if (frames < 3 || !Number.isFinite(fps) || fps <= 0) return NaN;
    const frame = Math.max(0, Math.min(f, Math.max(0, frames - 4)));
    const p0 = source.p(frame);
    const p1 = source.p(frame + 1);
    const p2 = source.p(frame + 2);
    if (!p0 || !p1 || !p2) return NaN;
    const v0 = p1.clone().sub(p0);
    const v1 = p2.clone().sub(p1);
    return v1.sub(v0).length() * fps * fps / 9.81;
}

// this is the chan
export function closingSpeed(jet, target, f) {
    const d1 = jet.p(f).sub(target.p(f)).length()
    const d2 = jet.p(f + 1).sub(target.p(f + 1)).length()
    return d1 - d2

}

// returns null when no frame has a valid position (e.g. every row lacks a GPS fix)
export function trackBoundingBox(track) {
    track = NodeMan.get(track);
    const frames = track.frames;
    let min = null;
    let max = null;
    // seed from the first valid frame, as invalid rows (like a leading 0,0 before GPS lock) are stored as {}
    for (let f = 0; f < frames; f++) {
        if (track.validPoint(f)) {
            const p = track.p(f);
            if (min === null) {
                min = p.clone();
                max = p.clone();
            } else {
                min.min(p);  // using min.min instead of Math.min to avoid creating a new vector
                max.max(p);
            }
        }
    }
    if (min === null) return null;
    return {min:min, max:max};
}

// Use the sparse display positions when available. They already omit
// filtered fixes. Sort without changing the source rows, with the same
// last-valid-fix rule as CNodeTrackFromMISB for repeated timestamps.
function timedFixes(track) {
    const fixes = [];
    const displayed = track.array?.length === track.misb.length;
    for (let i = 0; i < track.misb.length; i++) {
        const time = track.getTime(i);
        if (!Number.isFinite(time)) continue;
        const position = displayed ? track.array[i]?.position
            : track.getPosition ? track.getPosition(i) : track.p(i);
        if (Number.isFinite(position?.x) && Number.isFinite(position.y) && Number.isFinite(position.z)) {
            fixes.push({time, position});
        }
    }
    if (fixes.some((p, i) => i && p.time < fixes[i - 1].time)) fixes.sort((a, b) => a.time - b.time);
    let count = 0;
    for (const fix of fixes) {
        if (count && fix.time === fixes[count - 1].time) count--;
        fixes[count++] = fix;
    }
    fixes.length = count;
    return fixes;
}

function interpolateFix(a, b, time) {
    return a.position.clone().lerp(b.position, (time - a.time) / (b.time - a.time));
}

// Use the same interpolation for the camera framing and the closest approach.
export function positionAtTrackTime(track, time) {
    const fixes = timedFixes(track);
    if (!fixes.length || !Number.isFinite(time)) return null;
    if (time <= fixes[0].time) return fixes[0].position.clone();
    for (let i = 1; i < fixes.length; i++) {
        if (time <= fixes[i].time) return interpolateFix(fixes[i - 1], fixes[i], time);
    }
    return fixes[fixes.length - 1].position.clone();
}

// Between successive fixes from either track the relative ECEF displacement
// is linear. Project the origin onto each such segment, including both ends.
export function closestIntersectionTime(track1, track2) {
    track1 = NodeMan.get(track1);
    track2 = NodeMan.get(track2);
    if (!track1.misb?.length || !track2.misb?.length) return null;
    const a = timedFixes(track1), b = timedFixes(track2);
    if (a.length < 2 || b.length < 2) return null;
    const start = Math.max(a[0].time, b[0].time);
    const end = Math.min(a[a.length - 1].time, b[b.length - 1].time);
    // A single shared instant does not establish an overlapping interval.
    if (start >= end) return null;
    const middle = (start + end) / 2;
    let bestTime = null, bestDistanceSq = Infinity;
    let i = 1, j = 1;
    while (i < a.length && j < b.length) {
        const lo = Math.max(a[i - 1].time, b[j - 1].time);
        const hi = Math.min(a[i].time, b[j].time);
        if (lo < hi) {
            const relative = t => interpolateFix(a[i - 1], a[i], t).sub(interpolateFix(b[j - 1], b[j], t));
            const r = relative(lo);
            const delta = relative(hi).sub(r);
            const lengthSq = delta.lengthSq();
            // Keep the previous midpoint preference for constant separation.
            const fraction = lengthSq ? -r.dot(delta) / lengthSq : (middle - lo) / (hi - lo);
            const u = Math.min(1, Math.max(0, fraction));
            const distanceSq = r.addScaledVector(delta, u).lengthSq();
            const time = lo + (hi - lo) * u;
            if (distanceSq < bestDistanceSq ||
                (distanceSq === bestDistanceSq && Math.abs(time - middle) < Math.abs(bestTime - middle))) {
                bestDistanceSq = distanceSq;
                bestTime = time;
            }
        }
        if (a[i].time <= hi) i++;
        if (b[j].time <= hi) j++;
    }
    return bestTime;
}

export function getDistanceBetweenTracks(track1, track2, time) {
    const p1 = track1.getPositionAtTime(time);
    const p2 = track2.getPositionAtTime(time);
    return p1 && p2 ? p1.distanceTo(p2) : null;
}

