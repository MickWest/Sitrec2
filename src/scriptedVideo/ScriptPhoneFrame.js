// The physical aperture, the display centre and the point between the
// operator's feet are three different places. Keep them in one local frame.
import {Matrix4, Quaternion, Vector3} from "three";
import {NodeMan} from "../Globals";
import {getLocalUpVector} from "../SphericalMath";
import {phoneDimensions} from "../../tools/vehicles/personRig.js";
import {lerp, smooth} from "./ScriptMath";

const flip = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI);
export const phoneNode = id => NodeMan.get(id === "look" ? "lookCamera" : id,false)?.camera;

export function phoneFrame(camera, options={}, elapsed=0) {
    const lens = camera.position.clone();
    const up = getLocalUpVector(lens);
    const forward = new Vector3(0,0,-1).applyQuaternion(camera.quaternion);
    const cameraUp = new Vector3(0,1,0).applyQuaternion(camera.quaternion);
    const heading = forward.clone().projectOnPlane(up);
    // When the lens points vertically the top/bottom of the screen
    // determines the operator's heading.
    if (heading.lengthSq() < 1e-9) heading.copy(cameraUp).multiplyScalar(forward.dot(up)>0?-1:1);
    heading.normalize();
    const left = new Vector3().crossVectors(up,heading).normalize();
    const body = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left,up,heading));
    const relative = body.clone().invert().multiply(camera.quaternion).multiply(flip);
    const raise = options.raise;
    if (raise) relative.slerpQuaternions(new Quaternion(),relative.clone(),smooth((elapsed-raise[0])/(raise[1]-raise[0])));
    const rotation = body.clone().multiply(relative);
    const dims = phoneDimensions(options.orientation);
    const display = new Vector3(0,0,dims.screenZ).sub(dims.lens).applyQuaternion(rotation).add(lens);
    return {lens,heading,left,up,body,relative,display,dims,forward,cameraUp,fov:camera.getEffectiveFOV()};
}

// Use the phone's frame to follow a pan during a shot. Resolving the pose
// only at Parse time would aim at whichever video frame was visible then.
function vantage(frame,offset) {
    const {lens,heading,left,up} = frame;
    const position = lens.clone().addScaledVector(left,-(offset.right??0))
        .addScaledVector(heading,-(offset.back??2)).addScaledVector(up,offset.up??0);
    return {position,lookTarget:lens.clone().addScaledVector(up,offset.aim??0),up:up.clone(),fov:offset.fov};
}

export function phonePose(e,u,t) {
    const cam = phoneNode(e.target);
    if (!cam) return null;
    const person = e._person, o = e.options, sp = e.startPose;
    const frame = phoneFrame(cam,person?.options,t-(person?.start ?? 0));
    const prev = sp.phoneView;
    const a = prev?.offset && prev.target===e.target ? vantage(frame,prev.offset) : sp;
    const phoneView = {target:e.target,orthographic:false,cover:0};
    if (!o.enter) {
        const offset = phoneView.offset = {...o,fov:o.fov ?? a.fov};
        const b = vantage(frame,offset);
        return {
            position:a.position.clone().lerp(b.position,u),
            lookTarget:a.lookTarget.clone().lerp(b.lookTarget,u),
            up:a.up.clone().lerp(b.up,u).normalize(), fov:lerp(a.fov,b.fov,u), phoneView,
        };
    }

    // Approach on the display side. Frame the *picture* inside the glass,
    // then let it cover the frame while moving the last few cm to the lens.
    // Match both optical axis and camera roll at the end of the move.
    const {display,forward,cameraUp,fov,dims,lens} = frame;
    const aspect = person?._screenAspect ?? cam.aspect;
    const output = NodeMan.get("mainView",false)?.camera?.aspect || 16/9;
    const height = Math.min(dims.screenHeight,dims.screenWidth/aspect) * Math.max(1,aspect/output);
    const distance = height / (2*Math.tan(fov*Math.PI/360));
    const approach = Math.min(1,u/.92);
    const start = a.position.clone().sub(display);
    const travel = Math.max(distance,start.length());
    const dir = start.normalize().lerp(forward.clone().negate(),smooth(Math.min(1,approach*1.19))).normalize();
    const d = travel * Math.pow(distance/travel,approach);
    const position = display.clone().addScaledVector(dir,d);
    const aim = a.lookTarget.clone().lerp(display,smooth(Math.min(1,approach*2.4)));
    const roll = smooth(approach);
    const finish = smooth((u-.965)/.035);
    phoneView.cover = smooth((u-.915)/.05);
    phoneView.enter = u;
    position.lerp(lens,finish);
    aim.lerp(lens.clone().add(forward),finish);
    return {position,lookTarget:aim,up:a.up.clone().lerp(cameraUp,roll).normalize(),
        fov:lerp(a.fov,fov,roll),phoneView};
}
