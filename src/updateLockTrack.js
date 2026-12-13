import {Matrix4, Quaternion} from "three";
import {Globals, NodeMan} from "./Globals";
import {radians} from "./utils";
import {trackHeading} from "./trackUtils";
import {getLocalNorthVector, getLocalUpVector} from "./SphericalMath";

// A heading is relative to local north. Both north and up change along
// a route. Rotating by the difference of headings alone makes the camera
// drift when a seek crosses a long stretch of the curved Earth.
function followRotation(position, heading) {
    const up = getLocalUpVector(position);
    const forward = getLocalNorthVector(position).applyAxisAngle(up, -radians(heading));
    const right = forward.clone().cross(up).normalize();
    if (!right.lengthSq()) return new Quaternion();
    forward.crossVectors(up, right);
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, forward, up));
}

// Keep any manual pan, orbit or zoom between draws. Camera restore and
// changes of lock target clear lastLockPos.
export function updateLockTrack(view, f) {
    const id = view.lockTrackName;
    if (Globals.deserializing || id === "default" || id === undefined || !NodeMan.exists(id)) {
        view.lastLockPos = null;
        view.lastLockHeading = null;
        return;
    }
    const track = NodeMan.get(id);
    const position = track.p(f);
    const heading = trackHeading(track, f, position);
    if (view.lastLockPos && (!position.equals(view.lastLockPos) || heading !== view.lastLockHeading)) {
        const camera = view.camera;
        camera.position.sub(view.lastLockPos);
        if (track.frames > 1) {
            const rotation = followRotation(position, heading)
                .multiply(followRotation(view.lastLockPos, view.lastLockHeading).invert()).normalize();
            camera.position.applyQuaternion(rotation);
            camera.quaternion.premultiply(rotation).normalize();
            camera.up.applyQuaternion(rotation);
        }
        camera.position.add(position);
        camera.updateMatrix();
        camera.updateMatrixWorld();
    }
    view.lastLockPos = position;
    view.lastLockHeading = heading;
}
