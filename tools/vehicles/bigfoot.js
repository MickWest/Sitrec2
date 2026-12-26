// Bigfoot: the measured human body, much larger, with long arms, a crested head and hair over all of it.
import {Color, Group, MathUtils, Vector3} from "three";
import {shapeBody} from "./personBody.js";
import {cut, poseMesh} from "./personMesh.js";
import {createRig, handFrame, posePerson} from "./personRig.js";
import {measureBody, noise} from "./personTailor.js";
import {makeEyes, makeSkin, measureHead} from "./personHead.js";
import {personDefaults} from "./personParameters.js";
import {eyeMaterial, painted, strands} from "./animal.js";

const {smoothstep, lerp} = MathUtils, V = (x,y,z) => new Vector3(x,y,z);

export function buildBigfoot(p) {
    const s = p.height/1.83, person = {...personDefaults,...p,sex:"male",muscle:.78,age:52,face:14,weight:lerp(24,35,(p.build-.6)/.6)*p.height**2,
        holdingPhone:false,armPose:"relaxed",gaze:p.headPitch,stance:.26*s,beard:"none",hairStyle:"bald",hairColor:p.coatColor};
    const root = new Group(), body = new Group(), shape = shapeBody(person,0);
    body.name = "Bigfoot rig"; root.add(body);
    // Longer arms, from the shoulder out. The hands keep their size.
    const armFrom = new Vector3(...shape.joints.shoulder), wrist0 = new Vector3(...shape.joints.wrist), first = shape.firstSide, hip = shape.bones.indexOf("hip"), wristBone = shape.bones.indexOf("wrist");
    const shift = wrist0.clone().sub(armFrom).multiplyScalar(p.armLength-1);
    const longer = (x,y,z,share,hand) => {const side = x<0 ? -1 : 1, q = V(x*side,y,z); q.addScaledVector(q.clone().sub(armFrom),(p.armLength-1)*share*(1-hand)).addScaledVector(shift,hand); return [q.x*side,q.y,q.z];};
    for (const part of Object.values(shape.parts)) for (let i=0;i<part.count;i++) {
        let arm=0, hand=0;
        for (let k=0;k<4;k++) {const b=part.skinIndex[i*4+k], w=part.skinWeight[i*4+k], own=b<first+shape.sides ? b : b-shape.sides; if (b>first && own>first && own<hip) {arm+=w; if (own>=wristBone) hand+=w;}}
        if (arm>.01) part.position.set(longer(part.position[i*3],part.position[i*3+1],part.position[i*3+2],arm,hand),i*3);
    }
    for (const [name,at] of Object.entries(shape.joints)) if (name==="wrist" || name.startsWith("finger")) shape.joints[name]=longer(...at,1,1); else if (["upperArm","elbow","foreArm"].includes(name)) shape.joints[name]=longer(...at,1,0);
    // The skull rises to a crest at the back, and the brow is heavy.
    const eye = shape.joints.eye, skin = shape.parts.skin.position;
    for (let i=0;i<skin.length;i+=3) {
        const up=(skin[i+1]-eye[1])/s, z=(skin[i+2]-eye[2])/s, x=skin[i]/s;
        if (up>-.02) {
            skin[i+1]+=s*.055*smoothstep(up,.03,.12)*Math.exp(-((x/.045)**2))*(1-smoothstep(z,-.10,.02)*.7);
            skin[i+2]+=s*.012*Math.exp(-(((up-.024)/.012)**2))*smoothstep(z,-.03,.0);
            skin[i+2]-=s*.030*smoothstep(up,.035,.10)*smoothstep(z,-.08,.0);
        }
    }
    const rig = createRig(person,shape);
    Object.assign(rig,{body,head:new Group(),phone:new Group(),hands:[new Group(),new Group()],handFrames:[-1,1].map(side=>handFrame(rig.point,side)),limbs:[-1,1].map(side=>({side,shoe:new Group()})),clear:.22*s});
    const m = measureBody(shape,rig,1), head = measureHead(shape,rig), coat = new Color(p.coatColor), bare = new Color(p.skinColor), c = new Color();
    const face = makeSkin(head,person,new Float32Array(shape.parts.skin.count).fill(-1));
    // Hair stops at the face, the palms and the soles.
    const haired = (x,y,z,armAt) => {
        if (y>head.chin.y-.02*s) {const up=(y-eye[1])/s, near=(z-eye[2])/s; return Math.max(smoothstep(-near,.030,.062),smoothstep(up,.040,.058),.0);}
        return armAt>1.93 ? 0 : 1;
    };
    const tone = (x,y,z) => {const f=.80+.26*noise(x*5/s,y*4/s,z*5/s)+.18*noise(x*21/s,y*13/s,z*21/s); return [coat.r*f*1.05,coat.g*f,coat.b*f*.95];};
    const paint = (surface, arm) => {
        const count=surface.position.length/3, color=surface.color ?? new Float32Array(count*3);
        for (let i=0;i<count;i++) {const v=i*3, P=surface.position, h=haired(P[v],P[v+1],P[v+2],arm?.[i] ?? 0), t=tone(P[v],P[v+1],P[v+2]); c.setRGB(...t).multiplyScalar(.62); for (let k=0;k<3;k++) color[v+k]=lerp(surface.color ? color[v+k] : bare.toArray()[k],c.toArray()[k],h);}
        return color;
    };
    const trunk = cut({position:m.skin,normal:m.skinNormal,armAt:m.armAt,index:m.index,skinIndex:m.fine.skinIndex,skinWeight:m.fine.skinWeight},i=>head.chin.y+.03*s-m.skin[i*3+1]);
    trunk.color = paint(trunk,trunk.armAt); face.color = paint(face);
    poseMesh(rig,body,"Coat",painted(.9),trunk);
    // The head and the hands are the parts of the skin that the body does not cover.
    const handShare = i => {let w=0; for (let k=0;k<4;k++) {const b=face.skinIndex[i*4+k], own=b<first+shape.sides ? b : b-shape.sides; if (own>=wristBone && own<hip) w+=face.skinWeight[i*4+k];} return w;};
    const shown = Float32Array.from({length:face.position.length/3},(_,i)=>Math.max(face.position[i*3+1]-(head.chin.y-.05*s),handShare(i)-.35));
    poseMesh(rig,body,"Bare skin",painted(.62),cut(face,i=>shown[i]));
    poseMesh(rig,body,"Eyes",eyeMaterial(p),makeEyes(head,person));

    // The coat: longer on the arms, back and thighs, short on the head.
    const roots = [], from = [], long = .060+.17*p.coatLength;
    const grow = (P,N,I,W,i,length,way) => {const n=V(N[i*3],N[i*3+1],N[i*3+2]), at=V(P[i*3],P[i*3+1],P[i*3+2]), run=way.projectOnPlane(n).normalize().addScaledVector(n,.24).normalize(), f=1+.22*noise(i*1.7,2,2);
        roots.push({root:at.addScaledVector(n,-.006*s),way:run,out:n,length:length*s*(1+.35*noise(i*.9,1,1)),width:.024*s,tone:tone(at.x,at.y,at.z).map(x=>x*f),rows:3,fall:.5,id:from.length}); from.push([I,W,i]);};
    for (let i=0;i<trunk.position.length/3;i++) {const arm=trunk.armAt[i], y=trunk.position[i*3+1]; if (arm>1.93 || y<.035*s) continue; grow(trunk.position,trunk.normal,trunk.skinIndex,trunk.skinWeight,i,long*(arm>0 ? 1.15 : y<.12*s ? .45 : .9),V(.25*noise(i,3,3),-1,-.18));}
    for (let i=0;i<face.position.length/3;i++) {
        const [x,y,z]=face.position.subarray(i*3,i*3+3); if (y<head.chin.y-.05*s || i%2 || haired(x,y,z,0)<.35) continue;
        grow(face.position,face.normal,face.skinIndex,face.skinWeight,i,long*(y>eye[1]+.03*s ? .40 : .62),V(.2*noise(i,3,3),-.6,-.7));
    }
    const fur = strands(roots), n = fur.roots.length;
    fur.skinIndex = new Uint8Array(n*4); fur.skinWeight = new Float32Array(n*4);
    fur.roots.forEach((id,i)=>{const [I,W,v]=from[id]; for (let k=0;k<4;k++) {fur.skinIndex[i*4+k]=I[v*4+k]; fur.skinWeight[i*4+k]=W[v*4+k];}});
    delete fur.roots;
    poseMesh(rig,body,"Fur",painted(.92),fur);
    posePerson(rig);
    root.updateMatrixWorld(true);
    return {root,propellers:[],lamps:[],stats:{height:p.height}};
}
