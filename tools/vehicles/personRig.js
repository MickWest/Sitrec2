// Poses the Person. The space is right-handed and in meters: +Y up, +Z the way the person faces, +X to their left.
// The body data has a rest pose in which no bone is turned, so a posed bone is only a turn and a place.
import {Euler, MathUtils, Matrix4, Quaternion, Vector3} from "three";

const {clamp, degToRad} = MathUtils;
const V = (x=0,y=0,z=0) => new Vector3(x,y,z);
const X = V(1), Y = V(0,1), Z = V(0,0,1);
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
    if (side.lengthSq() < 1e-10) side.copy(Math.abs(axis.y)<.99 ? Y : X).projectOnPlane(axis);
    return start.clone().addScaledVector(axis, x)
        .addScaledVector(side.normalize(),Math.sqrt(Math.max(0,a*a-x*x)));
}

export function footOffset(p, side) {
    return V(side*p.stance/2, 0, side*.05*p.height/adultHeight);
}

// The turn that takes a direction and a second direction across it from the rest pose to the new pose.
const basis = new Matrix4();
function frame(along, across) {
    const y = along.clone().normalize(), z = across.clone().projectOnPlane(y).normalize();
    return new Quaternion().setFromRotationMatrix(basis.makeBasis(V().crossVectors(y,z),y,z));
}
const turnTo = (along0,across0,along,across) => frame(along,across).multiply(frame(along0,across0).invert());

// Finger bends in degrees: knuckle, middle and end joint of the index, middle, ring and little fingers, then the thumb.
const GRIPS = {
    relaxed: {fingers:[[14,20,12],[20,24,14],[24,28,16],[28,30,18]], thumb:[8,6,6], spread:0},
    phone: {fingers:[[38,40,16],[42,44,18],[46,46,20],[52,48,20]], thumb:[-9,2,12], spread:1.5},
    point: {fingers:[[-6,0,0],[62,84,48],[68,88,50],[72,88,50]], thumb:[26,28,30], spread:0},
    flat: {fingers:[[2,6,4],[2,6,4],[2,6,4],[4,8,4]], thumb:[14,4,4], spread:0},
};

export function createRig(params, shape) {
    const {joints, bones, firstSide, sides} = shape, rest = [];
    for (let b=0;b<bones.length+sides;b++) {
        const at = V(...joints[bones[b<bones.length ? b : b-sides]]);
        if (b>=bones.length) at.x *= -1;
        rest.push(at);
    }
    const index = (name,side=1) => {const b=bones.indexOf(name); return b<firstSide || side>0 ? b : b+sides;};
    const point = (name,side=1) => V(...joints[name]).multiply(V(side<0 ? -1 : 1,1,1));
    const rig = {params, rest, index, point, matrices:new Float32Array(rest.length*12), skins:[], grips:GRIPS,
        turn:rest.map(()=>new Quaternion()), place:rest.map(p=>p.clone())};
    rig.length = (a,b) => point(a).distanceTo(point(b));
    rig.arms = [rig.length("shoulder","elbow"),rig.length("elbow","wrist")];
    rig.legs = [rig.length("hip","knee"),rig.length("knee","ankle")];
    /** A joint of the posed body, in the space of the person. */
    rig.joint = (name,side=1) => rig.place[index(name,side)].clone();
    return rig;
}

// Pose from absolute inputs on every sample. There is no integration state
// to reset after a seek, an out-of-order render or a change of camera.
export function posePerson(rig, {lens, orientation, feet = [0,0], pivot = [0,0], footprints, yaw = 0} = {}) {
    const {head, limbs, phone, params:p, turn, place, index, point} = rig;
    const s = p.height/adultHeight, holding = p.holdingPhone, pose = holding ? "phone" : p.armPose;
    const elevation = degToRad(holding ? p.phoneTilt : p.gaze);
    const rotation = orientation ?? new Quaternion().setFromEuler(new Euler(-elevation,0,degToRad(p.phoneRoll),"YXZ"));
    const dimensions = phoneDimensions(p.orientation);
    const lensOffset = dimensions.lens.clone().applyQuaternion(rotation);
    // People lift a phone as they aim it up, to keep the display in front of the eyes.
    const lift = clamp(elevation*.62-.12,-.75,1.05), eyes = point("eye").setX(0);
    const aperture = lens?.clone() ?? eyes.clone().add(V(0,Math.sin(lift),Math.cos(lift)).multiplyScalar(p.reach)).add(V(.021));
    const device = aperture.clone().sub(lensOffset);
    phone.visible = holding;
    phone.quaternion.copy(rotation);
    phone.position.copy(device);

    // Legs. Set the hips as high as both legs reach, less a small bend of the knees.
    const low = holding ? clamp(.76*p.height-aperture.y,0,.2*p.height)*.9 : 0;
    const [thigh,shin] = rig.legs, reach = (thigh+shin)*.9985, age = clamp((p.age-45)/45,0,1);
    const hip0 = point("hip"), hips0 = point("hips"), ankle0 = point("ankle");
    let hipY = hip0.y - low - .008*s - .02*age*s + Math.min(...feet);
    const stride = footprints ? 0 : p.stride ?? 0, ankles = limbs.map(({side,shoe},i) => {
        const at = footprints?.[i]?.clone() ?? footOffset(p,side);
        at.y = feet[i];
        const toe = side*.17*(1-.6*Math.min(1,stride))+pivot[i];
        shoe.position.copy(at);
        shoe.quaternion.setFromAxisAngle(Y,toe);
        const ankle = at.clone().setY(at.y+ankle0.y);
        if (stride) {
            // The left foot is in front, on its heel. The right foot is about to leave the ground, on its toe.
            const ahead = side>0, lift = Math.min(1,stride/(.55*p.height))*(ahead ? -.20 : .50), ball = V(0,-ankle0.y,ahead ? -.075*s : point("ball").z-ankle0.z+.080*s);
            at.x *= .55; at.z += side*stride/2; ankle.copy(at).setY(at.y+ankle0.y);
            shoe.quaternion.multiply(new Quaternion().setFromAxisAngle(X,lift));
            const pivotAt = ball.clone().applyAxisAngle(Y,toe).add(ankle);
            ankle.copy(pivotAt).sub(ball.clone().applyQuaternion(shoe.quaternion));
            // The toe of a sole turns up a little, so the back foot goes down by that much.
            if (!ahead) ankle.y -= .0125*s;
            shoe.position.copy(ankle).sub(V(0,ankle0.y).applyQuaternion(shoe.quaternion));
        }
        const dx = ankle.x-side*hip0.x, dz = ankle.z-(hip0.z-ankle0.z);
        hipY = Math.min(hipY,ankle.y+Math.sqrt(Math.max(.01,reach**2-dx*dx-dz*dz)));
        turn[index("ankle",side)].copy(shoe.quaternion);
        place[index("ankle",side)].copy(ankle);
        return {ankle,toe};
    });

    // Trunk. A low or distant phone draws the chest forward. Old age rounds the back.
    const lookUp = clamp(elevation,-.6,1.2), arch = -.12*Math.max(0,lookUp);
    const bend = (name,parent,x,twist) => {
        const i = index(name), up = parent === null ? null : index(parent);
        turn[i].setFromEuler(new Euler(x,twist,0,"YXZ"));
        if (up !== null) place[i].copy(rig.rest[i]).sub(rig.rest[up]).applyQuaternion(turn[up]).add(place[up]);
    };
    // Where the wrists go to hold the phone: behind its lower half, with the fingers around the edges.
    const landscape = p.orientation === "landscape", span = rig.arms[0]+rig.arms[1];
    const hold = side => V(side*(dimensions.width/2+.036),landscape ? -.124 : -.122,-.007).applyQuaternion(rotation).add(device);
    let lean = holding ? clamp(low*.6,0,.4) : 0, ahead = 0;
    for (let round=0;round<6;round++) {
        place[0].set(0,hipY+hips0.y-hip0.y,hips0.z-ankle0.z-lean*.16+ahead);
        bend("hips",null,lean*.35,yaw*.4);
        bend("waist","hips",lean*.75+.04*age+arch*.4,yaw*.7);
        bend("chest","waist",lean+.16*age+arch,yaw);
        bend("neck","chest",0,0);
        if (!holding) break;
        // Lean and step into the reach until both arms can hold the phone.
        const chest = index("chest"), short = Math.max(...[-1,1].map(side=>point("shoulder",side).sub(rig.rest[chest]).applyQuaternion(turn[chest]).add(place[chest]).distanceTo(hold(side))))-span*.985;
        if (short<=0) break;
        if (!lens) {
            // Nobody has fixed the place of the camera, so hold the phone nearer to the eyes.
            const nearer = eyes.clone().sub(aperture).setLength(short*1.25);
            aperture.add(nearer); device.add(nearer); phone.position.copy(device);
            continue;
        }
        lean = Math.min(.8,lean+short*1.3); ahead = Math.min(.16*s,ahead+short*.55);
    }
    // The head turns about its own joint, so aim from there. The neck shares the turn.
    const neck = place[index("neck")], aim = holding ? device.clone().sub(neck).sub(V(0,eyes.y-point("neck").y,.05)) : null;
    const headYaw = aim ? clamp(Math.atan2(aim.x,aim.z),-1,1) : yaw+degToRad(p.headTurn ?? 0);
    const headPitch = aim ? clamp(-Math.atan2(aim.y,Math.hypot(aim.x,aim.z))*.82,-.95,.7) : clamp(-elevation*.8,-.95,.6);
    const headTurn = new Quaternion().setFromEuler(new Euler(headPitch+.03,headYaw,0,"YXZ"));
    turn[index("neck")].copy(turn[index("chest")]).slerp(headTurn,.5);
    const h = index("head");
    place[h].copy(rig.rest[h]).sub(rig.rest[index("neck")]).applyQuaternion(turn[index("neck")]).add(neck);
    turn[h].copy(headTurn);
    head.position.copy(place[h]);
    head.quaternion.copy(headTurn);

    for (const [i,{side}] of limbs.entries()) {
        const at = (name,parent) => {
            const b = index(name,side), up = index(parent,side);
            return place[b].copy(rig.rest[b]).sub(rig.rest[up]).applyQuaternion(turn[up]).add(place[up]);
        };
        // Leg: the knee points the way of the foot.
        const hip = at("hip","hips").clone(), {ankle,toe} = ankles[i], forward = V(Math.sin(toe*.8),0,Math.cos(toe*.8));
        const knee = hinge(hip,ankle,thigh,shin,forward);
        const limb = (name,from0,to0,from,to,pole0,pole) => {
            const b = index(name,side);
            turn[b].copy(turnTo(to0.clone().sub(from0),pole0,to.clone().sub(from),pole));
            place[b].copy(from);
        };
        limb("hip",point("hip",side),point("knee",side),hip,knee,Z,forward);
        limb("knee",point("knee",side),point("ankle",side),knee,ankle,Z,forward);

        // Arm. First where the hand goes, and which way it points and faces.
        const chestTurn = turn[index("chest")], act = pose === "phone" ? "phone" : pose !== "relaxed" && side<0 ? pose : "relaxed";
        const hand = rig.hands[i], shoulder0 = point("shoulder",side).sub(rig.rest[index("chest")]).applyQuaternion(chestTurn).add(place[index("chest")]);
        let wrist, along, palm, pole, grip = act;
        if (act === "phone") {
            along = V(-side*(landscape ? .10 : .16),.86,.40);
            palm = V(-side*.98,-.05,-.06);
            wrist = hold(side);
            for (const v of [along,palm]) v.applyQuaternion(rotation);
            pole = V(side*.62,-1,-.2);
        } else if (act === "point") {
            const way = V(-.10,Math.sin(elevation),Math.cos(elevation)).normalize();
            wrist = shoulder0.clone().addScaledVector(way,span*.975);
            along = way; palm = V(.45,-1,0); pole = V(-.5,-1,0);
        } else if (act === "shade") {
            const brow = point("eye",side).add(V(side*.052,.052,.030)).sub(rig.rest[h]).applyQuaternion(headTurn).add(place[h]);
            along = V(-side*.80,.12,.50).applyQuaternion(headTurn);
            palm = V(0,-1,.12).applyQuaternion(headTurn);
            wrist = brow.addScaledVector(along,-.055); pole = V(side,-.55,-.2); grip = "flat";
        } else {
            wrist = V(side*Math.max(point("shoulder").x+.045*s,rig.clear+.052*s),shoulder0.y-span*.972,shoulder0.z+.075*s);
            const out = V(wrist.x-shoulder0.x,wrist.y-shoulder0.y,wrist.z-shoulder0.z);
            if (out.length()>span*.985) wrist = shoulder0.clone().addScaledVector(out.normalize(),span*.985);
            // In a walk each arm swings with the opposite leg.
            if (stride) {const swing = -side*Math.min(.62,.62*stride/s), arm = wrist.clone().sub(shoulder0).applyAxisAngle(X,-swing); wrist = shoulder0.clone().add(arm.multiplyScalar(.965));}
            along = V(-side*.03,-1,.20); palm = V(-side*1,0,-.22); pole = V(side*.42,0,-1);
        }
        if (act === "point") grip = "point";
        // The collar bone lifts and swings a little toward a raised hand.
        const way = wrist.clone().sub(shoulder0).normalize();
        // It drops when the arm hangs: the body data has the arms held out, with the shoulders up.
        const raise = way.y>-.25 ? Math.min(.32,.30*(way.y+.25)) : .16*(way.y+.25), swing = clamp(.28*way.z,0,.24);
        const collar = index("clavicle",side);
        at("clavicle","chest");
        turn[collar].copy(chestTurn).multiply(new Quaternion().setFromEuler(new Euler(0,-side*swing,side*raise)));
        const shoulder = at("shoulder","clavicle").clone();
        const gap = wrist.clone().sub(shoulder);
        if (gap.length()>span*.998) shoulder.addScaledVector(gap.normalize(),Math.min(.07*s,wrist.distanceTo(shoulder)-span*.998));
        const elbow = hinge(shoulder,wrist,...rig.arms,pole);
        const s0 = point("shoulder",side), e0 = point("elbow",side), w0 = point("wrist",side);
        const bend0 = V().crossVectors(e0.clone().sub(s0),w0.clone().sub(e0)).normalize();
        const bend1 = V().crossVectors(elbow.clone().sub(shoulder),wrist.clone().sub(elbow));
        if (bend1.length()<1e-6) bend1.crossVectors(elbow.clone().sub(shoulder),pole.clone().negate());
        bend1.normalize();
        limb("upperArm",s0,e0,shoulder,elbow,bend0,bend1);
        limb("elbow",e0,w0,elbow,wrist,bend0,bend1);
        // Share the twist of the upper arm with the shoulder, and that of the hand with the forearm.
        const full = turn[index("upperArm",side)], first = index("shoulder",side);
        const plain = new Quaternion().setFromUnitVectors(e0.clone().sub(s0).applyQuaternion(turn[collar]).normalize(),elbow.clone().sub(shoulder).normalize()).multiply(turn[collar]);
        turn[first].copy(plain).slerp(full,.5);
        place[first].copy(shoulder);
        at("upperArm","shoulder");

        const hand0 = rig.handFrames[i];
        const handTurn = turnTo(hand0.along,hand0.palm,along,palm), w = index("wrist",side), fore = index("foreArm",side);
        turn[w].copy(handTurn);
        place[w].copy(wrist);
        const axis = w0.clone().sub(e0).normalize();
        const straight = new Quaternion().setFromUnitVectors(axis.clone().applyQuaternion(handTurn).normalize(),wrist.clone().sub(elbow).normalize()).multiply(handTurn);
        turn[fore].copy(turn[index("elbow",side)]).slerp(straight,.55);
        at("foreArm","elbow");
        hand.position.copy(wrist);
        hand.quaternion.copy(handTurn);

        const {fingers,thumb,spread} = GRIPS[grip];
        for (let finger=1;finger<=5;finger++) for (let link=1;link<=3;link++) {
            const b = index(`finger${finger}-${link}`,side), up = link===1 ? w : b-1;
            place[b].copy(rig.rest[b]).sub(rig.rest[up]).applyQuaternion(turn[up]).add(place[up]);
            const angle = degToRad(finger===1 ? thumb[link-1] : fingers[finger-2][link-1]);
            turn[b].copy(turn[up]).multiply(new Quaternion().setFromAxisAngle(hand0.axes[finger-1],angle));
            if (link===1 && finger>1 && spread) turn[b].multiply(new Quaternion().setFromAxisAngle(hand0.palm,degToRad(spread*(finger-3.5)*side)));
        }
    }
    skinPerson(rig);
    // Stand exactly on the ground, unless the caller has fixed the place of the camera or of the feet.
    rig.body.position.y = lens || footprints ? 0 : -Math.min(...rig.skins.map(({geometry})=>geometry.boundingBox.min.y));
    rig.body.updateMatrixWorld(true);
    return rig;
}

// The rest directions of a hand: the way it points, the way the palm faces, and the axis on which each finger curls.
export function handFrame(point, side) {
    const wrist = point("wrist",side), along = point("finger3-1",side).sub(wrist).normalize();
    const across = point("finger2-1",side).sub(point("finger5-1",side));
    const palm = V().crossVectors(along,across).normalize();
    // At rest the fingers already curl a little toward the palm.
    const curl = point("finger3-4",side).sub(point("finger3-1",side)).normalize();
    if (curl.dot(palm)<0) palm.negate();
    const axes = [1,2,3,4,5].map(finger => {
        const way = point(`finger${finger}-3`,side).sub(point(`finger${finger}-1`,side)).normalize();
        // The thumb closes across the palm, toward the root of the little finger.
        const toward = finger===1 ? point("finger5-1",side).sub(point("finger1-2",side)).normalize() : palm;
        return V().crossVectors(way,toward).normalize();
    });
    return {along,palm,axes};
}

// Blend the bones for each vertex. A plain mesh, posed here, works in every view, export and copy of the model.
function skinPerson(rig) {
    const {turn, place, rest, matrices:M} = rig, m = new Matrix4(), moved = V();
    for (let b=0;b<rest.length;b++) {
        const e = m.makeRotationFromQuaternion(turn[b]).elements, at = moved.copy(rest[b]).applyQuaternion(turn[b]).negate().add(place[b]);
        M.set([e[0],e[1],e[2],e[4],e[5],e[6],e[8],e[9],e[10],at.x,at.y,at.z],b*12);
    }
    const B = new Float32Array(12);
    for (const {geometry, position, normal, skinIndex, skinWeight} of rig.skins) {
        const P = geometry.attributes.position.array, N = geometry.attributes.normal.array;
        for (let i=0,v=0;v<P.length;i+=4,v+=3) {
            B.fill(0);
            for (let k=0;k<4;k++) {
                const w = skinWeight[i+k];
                if (!w) continue;
                const o = skinIndex[i+k]*12;
                for (let j=0;j<12;j++) B[j] += w*M[o+j];
            }
            const x=position[v],y=position[v+1],z=position[v+2],a=normal[v],b=normal[v+1],c=normal[v+2];
            P[v] = B[0]*x+B[3]*y+B[6]*z+B[9]; P[v+1] = B[1]*x+B[4]*y+B[7]*z+B[10]; P[v+2] = B[2]*x+B[5]*y+B[8]*z+B[11];
            const nx = B[0]*a+B[3]*b+B[6]*c, ny = B[1]*a+B[4]*b+B[7]*c, nz = B[2]*a+B[5]*b+B[8]*c, n = Math.sqrt(nx*nx+ny*ny+nz*nz)||1;
            N[v] = nx/n; N[v+1] = ny/n; N[v+2] = nz/n;
        }
        geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true;
        geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    }
}
