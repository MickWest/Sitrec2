import {getLocalEastVector, getLocalUpVector} from "./SphericalMath";
import {degrees} from "./mathUtils";

// Signed bank about the view axis in degrees. For KML and MISB a positive
// roll tips camera up toward the right, opposite the PTZ rotateZ slider.
export function extractRoll(position, forward, camUp) {
    // Use the ellipsoid normal under the camera for the unrolled basis.
    // Both reference axes need unit length even at steep elevations.
    let right = forward.clone().cross(getLocalUpVector(position));
    if (right.lengthSq() < 1e-10) {
        // getAzElFromPositionAndForward reports zero azimuth at zenith and
        // nadir, so east is the zero-roll right and roll carries all twist.
        right = getLocalEastVector(position);
    } else {
        right.normalize();
    }
    const up = right.clone().cross(forward).normalize();
    return degrees(Math.atan2(camUp.dot(right), camUp.dot(up)));
}
