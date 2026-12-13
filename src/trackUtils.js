// get heading in the local tangent plane - i.e. the compass heading
import {NodeMan, Sit} from "./Globals";
import {degrees} from "./utils";
import {assert} from "./assert";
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

// per frame acceleration
// essential the first derivative of the position
export function trackAcceleration(source, f) {
    const v1 = trackVelocity(source, f,     0)
    const v2 = trackVelocity(source, f + 1, 1)
    const fwd = v2.clone().sub(v1)
    return fwd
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

// given two CNodeMISBDataTrack data nodes, find the time at which they are closest
// simply find the start and end overlap times
// then iterate over that time range for both tracks to find the closest time
// returns null if either track has no MISB data or the two never overlap in time
export function closestIntersectionTime(track1, track2) {
    console.log(track1, track2)

    track1 = NodeMan.get(track1);
    track2 = NodeMan.get(track2);
    const misb1 = track1.misb;
    const misb2 = track2.misb;
    // synthetic and balloon tracks are computed per frame and have no timestamps to compare
    if (!misb1?.length || !misb2?.length) return null;
    const frames1 = misb1.length;
    const frames2 = misb2.length;

    // Need to use getTime to get the time in milliseconds
    // as some of the timestamps are in microseconds
    const start1 = track1.getTime(0);
    const start2 = track2.getTime(0);
    const end1 = track1.getTime(frames1 - 1);
    const end2 = track2.getTime(frames2 - 1);

    // convert all four times to strings
    const start1String = new Date(start1).toISOString();
    const start2String = new Date(start2).toISOString();
    const end1String = new Date(end1).toISOString();
    const end2String = new Date(end2).toISOString();
    console.log(`Start1: ${start1String}, Start2: ${start2String}, End1: ${end1String}, End2: ${end2String}`);

    // assert they are all defined, one assert per line, with message
    assert(start1 !== undefined, "Missing start1");
    assert(start2 !== undefined, "Missing start2");
    assert(end1 !== undefined, "Missing end1");
    assert(end2 !== undefined, "Missing end2");
    const start = Math.max(start1, start2);
    const end = Math.min(end1, end2);
    // a real check, not an assert (those are stripped in production): with no overlap
    // there is no closest approach, and the midpoint of the gap is meaningless
    if (!(start < end)) return null;

    const startString = new Date(start).toISOString();
    const endString = new Date(end).toISOString();
//    console.log(`INTERSECTION Start: ${startString}, End: ${endString}`);


    // use the middle of the time as default best time
    let bestTime = (start+end)/2;
    let bestDistance = getDistanceBetweenTracks(track1, track2, bestTime);

    for (let time = start; time < end; time += 1000) {
        const p1 = track1.getPositionAtTime(time);
        const p2 = track2.getPositionAtTime(time);
        const distance = p1.distanceTo(p2);
       // console.log(`Time: ${time}, Distance: ${distance}`);
        if (distance < bestDistance) {
//            console.log(`New Best Time: ${timeString}, Distance: ${distance}`);
            bestDistance = distance;
            bestTime = time;
        }
    }
    const timeString = new Date(bestTime).toISOString();
//    console.log(`New Best Time: ${timeString}, Distance: ${bestDistance}`);

    return bestTime;

}

export function getDistanceBetweenTracks(track1, track2, time) {
    const p1 = track1.getPositionAtTime(time);
    const p2 = track2.getPositionAtTime(time);
    return p1.distanceTo(p2);
}

