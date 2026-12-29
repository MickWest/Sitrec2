import {Matrix4, Quaternion, Vector3} from "three";

// A Three camera looks along -Z, the operator and phone face +Z.
const flip = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI);

export function phoneOrientation(quaternion, up) {
    const forward = new Vector3(0,0,-1).applyQuaternion(quaternion);
    const cameraUp = new Vector3(0,1,0).applyQuaternion(quaternion);
    const heading = forward.clone().projectOnPlane(up);
    // When the lens points vertically the top/bottom of the screen
    // determines the operator's heading.
    if (heading.lengthSq() < 1e-9) heading.copy(cameraUp).multiplyScalar(forward.dot(up)>0?-1:1);
    heading.normalize();
    const left = new Vector3().crossVectors(up,heading).normalize();
    const body = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left,up,heading));
    const relative = body.clone().invert().multiply(quaternion).multiply(flip);
    return {forward, cameraUp, heading, left, body, relative};
}
