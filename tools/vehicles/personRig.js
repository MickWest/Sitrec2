// Person space is right-handed, metres, +Y up, +Z facing forward. The
// skeleton is drawn at 1.83 m and scaled once. The phone stays real size.
import {Euler, Quaternion, Vector3} from "three";

const V = (x=0,y=0,z=0) => new Vector3(x,y,z);
const Y = V(0,1,0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi,n));
export const adultHeight = 1.83;

export function phoneDimensions(orientation) {
    const portrait = orientation !== "landscape";
    const width = portrait ? .076 : .154, height = portrait ? .154 : .076;
    const lens = portrait ? V(.021,.055,.008) : V(-.055,.021,.008);
    return {width,height,lens,screenWidth:portrait ? .068 : .136,
        screenHeight:portrait ? .136 : .068, screenZ:-.0058};
}

// Intersect two spheres in the plane of the preferred elbow/knee bend.
// Straighten at the limit instead of taking sqrt of a negative number.
export function hinge(start, end, a, b, bend) {
    const axis = end.clone().sub(start);
    const distance = axis.length();
    if (distance < 1e-7) return start.clone().addScaledVector(bend.clone().normalize(),a);
    axis.divideScalar(distance);
    const d = clamp(distance, Math.abs(a-b)+1e-6, a+b);
    const x = (d*d + a*a - b*b) / (2*d);
    const side = bend.clone().projectOnPlane(axis);
    if (side.lengthSq() < 1e-10) side.copy(Math.abs(axis.y)<.99 ? Y : V(1)).projectOnPlane(axis);
    return start.clone().addScaledVector(axis, x)
        .addScaledVector(side.normalize(),Math.sqrt(Math.max(0,a*a-x*x)));
}

// Skin sections live along normalized local Y. Their overlap at the joints
// hides seams as the elbows bend. Length is independent of sleeve width.
function segment(node, start, end) {
    const delta = end.clone().sub(start);
    node.position.copy(start);
    node.scale.y = delta.length();
    node.quaternion.setFromUnitVectors(Y,delta.normalize());
}

export function footOffset(p, side) {
    return V(side*p.stance/2, 0, side*.084*p.height/adultHeight);
}

// Pose from absolute inputs on every sample. There is no integration state
// to reset after a seek, an out-of-order render or a change of camera.
export function posePerson(rig, {lens, orientation, feet = [0,0], pivot = [0,0], footprints, yaw = 0} = {}) {
    const {body, chest, head, limbs, phone, params:p} = rig;
    const s = p.height / adultHeight, holding = p.holdingPhone;
    const roll = p.phoneRoll*Math.PI/180, pitch = -p.phoneTilt*Math.PI/180;
    const rotation = orientation ?? new Quaternion().setFromEuler(new Euler(pitch,0,roll,"YXZ"));
    const eye = lens ?? V(.055*s,1.65*s,p.reach);
    const dimensions = phoneDimensions(p.orientation);
    body.scale.setScalar(s);
    phone.visible = holding;
    phone.scale.setScalar(1 / s);
    phone.quaternion.copy(rotation);
    phone.position.copy(eye).sub(dimensions.lens.applyQuaternion(rotation)).divideScalar(s);
    const low = holding ? clamp((1.39 - eye.y/s)*.71,0,.36) : 0;
    let hipY = .969 + Math.min(...feet)/s - low;
    const ankles = limbs.map(({side, shoe},i) => {
        const offset = (footprints?.[i]?.clone() ?? footOffset(p, side)).divideScalar(s);
        offset.y = feet[i]/s;
        shoe.position.copy(offset);
        shoe.rotation.y = side * .145 + pivot[i];
        const ankle = offset.clone().addScaledVector(Y,.087);
        const dx = ankle.x - side*.098*p.build;
        hipY = Math.min(hipY, ankle.y + Math.sqrt(Math.max(0,.904**2-dx*dx-(ankle.z+.018)**2)));
        return ankle;
    });
    const high = holding ? clamp((eye.y/s-1.77)*.24,0,.08) : 0;
    chest.position.set(0,hipY,0);
    chest.rotation.y = yaw;
    // A shorter person leans forward to film at the same lens distance.
    // Take up the reach in the trunk before extending either shoulder.
    chest.rotation.x = holding ? clamp(low*.56 + Math.max(0,eye.z/s-.455)*1.65,0,.49) : 0;
    chest.updateMatrix();
    const headAnchor = V(0,.649,.017).applyMatrix4(chest.matrix);
    head.position.copy(headAnchor);
    const toScreen = phone.position.clone().sub(headAnchor);
    const pitchToScreen = Math.atan2(toScreen.y-.079, Math.hypot(toScreen.x, toScreen.z));
    const lensAim = V(0,0,1).applyQuaternion(rotation);
    head.rotation.set(holding ? clamp(-.57*pitchToScreen-.22*Math.asin(clamp(lensAim.y,-1,1)),-.55,.47) : 0,
        holding ? Math.atan2(toScreen.x,toScreen.z)*.8 : yaw,0,"YXZ");
    for (const [i,leg] of limbs.entries()) {
        const {side,thigh,shin,upper,lower,hand} = leg;
        const hip = V(side*.098*p.build,hipY,-.018), ankle = ankles[i];
        const knee = hinge(hip,ankle,.453,.456,V(side*.18,0,1));
        segment(thigh,hip,knee);
        segment(shin,knee,ankle);
        const shoulder = V(side*.211*p.build,.522+high,.021+high*.44).applyMatrix4(chest.matrix);
        if (holding) {
            // Both hands stay on the bezel. The fingers wrap the far side.
            hand.position.set(side*(dimensions.width/2+.016*s),-.011*s+side*.004*s,0)
                .applyQuaternion(rotation).divideScalar(s).add(phone.position);
            hand.quaternion.copy(rotation);
        } else {
            hand.position.copy(shoulder).add(V(side*.061,-.676,.064));
            hand.rotation.set(.1,0,side*-.13);
        }
        const wrist = (holding ? V(side*.027,-.058,-.037) : V(0,.069,-.015))
            .applyQuaternion(hand.quaternion).add(hand.position);
        const reach = wrist.clone().sub(shoulder);
        const extra = clamp(reach.length()-.614,0,.065);
        shoulder.addScaledVector(reach.normalize(),extra);
        const elbow = hinge(shoulder,wrist,.343,.288,holding ? V(side*.45,-1,-.26) : V(side*.2,-.24,-1));
        segment(upper,shoulder,elbow);
        segment(lower,elbow,wrist);
    }
    body.updateMatrixWorld(true);
    return rig;
}
