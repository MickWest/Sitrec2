import {Vector3} from "three";
import {quantizeMISBValue} from "../MISBEncoder";
import {misbSensorMatrix} from "../MISBSightline";
import {getLocalEastVector, getLocalNorthVector, getLocalUpVector} from "../SphericalMath";
import {horizontalTurnBank} from "../trackUtils";
import {degrees} from "../utils";

const wrap = angle => (angle + 360) % 360;

function positionAt(path, f) {
    if (Number.isInteger(f)) return path[f];
    const lo = Math.floor(f);
    return path[lo].clone().lerp(path[lo + 1], f - lo);
}

// Two half-second chords smooth over the linear interpolation from 10 Hz to
// video frames. Evaluate the quadratic tangent at f, including at both ends
// where the nearest complete pair of chords is off centre.
function flightMotion(path, f, fps, up) {
    const last = path.length - 1;
    if (last < 2) return {velocity: path[last].clone().sub(path[0]).multiplyScalar(fps), bank: 0};
    const step = Math.min(Math.max(1, Math.round(fps / 2)), Math.floor(last / 2));
    const mid = Math.max(step, Math.min(last - step, f));
    const dt = step / fps;
    const point = positionAt(path, mid);
    const a = point.clone().sub(positionAt(path, mid - step)).divideScalar(dt);
    const b = positionAt(path, mid + step).clone().sub(point).divideScalar(dt);
    const velocity = a.clone().lerp(b, 0.5 + (f - mid) / step);
    const bank = horizontalTurnBank(a, b, velocity, up, dt, 1) ?? 0;
    return {velocity, bank};
}

// No wind model: heading follows the ground track. Trim is a synthetic
// assumption about the nose angle above the velocity vector in steady flight.
export function syntheticPlatformAngles(path, f, fps, pitchTrimDeg = 2) {
    const pos = positionAt(path, f), up = getLocalUpVector(pos);
    const {velocity, bank} = flightMotion(path, f, fps, up);
    const east = velocity.dot(getLocalEastVector(pos)), north = velocity.dot(getLocalNorthVector(pos));
    const speed = Math.hypot(east, north);
    if (speed < 0.01) return {5: 0, 6: 0, 7: 0};
    const pitch = degrees(Math.atan2(velocity.dot(up), speed)) + pitchTrimDeg;
    return {
        5: quantizeMISBValue(5, wrap(degrees(Math.atan2(east, north)))),
        6: quantizeMISBValue(6, Math.max(-20, Math.min(20, pitch))),
        7: quantizeMISBValue(7, Math.max(-50, Math.min(50, degrees(bank)))),
    };
}

// Invert the importer's rotation order in the *encoded* platform frame.
// Rounding the 16-bit platform angles afterwards would move a narrow view
// by several pixels. Preserve both the rendered direction and image roll.
export function syntheticCameraAngles(path, f, fps, forward, imageUp, pitchTrimDeg) {
    const platform = syntheticPlatformAngles(path, f, fps, pitchTrimDeg);
    const basis = misbSensorMatrix(positionAt(path, f), {
        platformHeading: platform[5], platformPitch: platform[6], platformRoll: platform[7],
        sensorAz: 0, sensorEl: 0, sensorRoll: 0,
    });
    const right = new Vector3().setFromMatrixColumn(basis, 0);
    const up = new Vector3().setFromMatrixColumn(basis, 1);
    const nose = new Vector3().setFromMatrixColumn(basis, 2);
    const x = forward.dot(right), z = forward.dot(nose);
    const horizontal = Math.hypot(x, z);
    // At a pole yaw is arbitrary. Let roll carry the entire image rotation.
    const az = horizontal < 1e-12 ? 0 : Math.atan2(x, z);
    const el = Math.atan2(forward.dot(up), horizontal);
    const levelRight = right.multiplyScalar(Math.cos(az)).addScaledVector(nose, -Math.sin(az));
    const levelUp = levelRight.clone().cross(forward).normalize();
    const roll = Math.atan2(imageUp.dot(levelRight), imageUp.dot(levelUp));
    return {...platform, 18: wrap(degrees(az)), 19: degrees(el), 20: wrap(degrees(roll))};
}

// Rebuild metadata from saved render poses, including older recordings with
// absolute camera angles. Sparse exports sample between video frames. Interpolate
// the image axes first so platform rounding at that instant is compensated too.
export function recordedCameraAngleSampler(plan, records) {
    const positions = records.map(r => new Vector3(...r.sensorECEF));
    return f => {
        const lo = Math.floor(f);
        const axis = key => {
            const v = new Vector3(...records[lo][key]);
            return lo === f ? v : v.lerp(new Vector3(...records[lo + 1][key]), f - lo);
        };
        const forward = axis("directionECEF").normalize();
        const up = axis("upECEF").projectOnPlane(forward).normalize();
        return syntheticCameraAngles(positions, f, plan.fps, forward, up, plan.pitchTrimDeg);
    };
}
