// A clothed adult. The body comes from measured shapes (personBody.js), the clothes are cut and draped on it
// (personTailor.js, personOutfits.js), and personRig.js poses it. Use the same model for the picker, GLB and film.
import {
    CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
} from "three";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {completePerson, personFields} from "./personParameters.js";
import {createRig, handFrame, phoneDimensions, posePerson} from "./personRig.js";
import {withSRGBInputs} from "./designColors.js";
import {shapeBody} from "./personBody.js";
import {cut, join, poseMesh} from "./personMesh.js";
import {alongLimb, drape, dye, hemmed, measureBody, onCloth} from "./personTailor.js";
import {makeBottoms, makeTop, soleOf} from "./personOutfits.js";
import {makeBrows, makeEyes, makeGlasses, makeHair, makeHat, makeSkin, measureHead} from "./personHead.js";
import {makeShoes} from "./personShoes.js";

const finish = (color, roughness=.82, metalness=0) => new MeshStandardMaterial({color,roughness,metalness});
// The color of cloth, skin and hair is in the vertices.
const painted = (roughness, options={}) => new MeshStandardMaterial({color:"#ffffff",vertexColors:true,roughness,metalness:0,...options});
const cloth = roughness => [roughness,{side:DoubleSide}];

function add(parent, name, obj, x=0,y=0,z=0) {
    obj.name = name;
    obj.position.set(x,y,z);
    parent.add(obj);
    return obj;
}
const group = (parent, name, ...pos) => add(parent,name,new Group(),...pos);
const mesh = (parent,name,mat,shape,...pos) => add(parent,name,new Mesh(shape,mat),...pos);

function device(parent,p) {
    const phone = group(parent,"Phone"), dim = phoneDimensions(p.orientation);
    const {width:w,height:h,lens} = dim, black = finish("#080b11",.2), steel = finish("#9ba3aa",.3,.7), optic = finish("#0a1829",.13,.46);
    mesh(phone,"Case",finish(p.phoneColor,.46,.3),new RoundedBoxGeometry(w,h,.010,5,.0043));
    mesh(phone,"Bezel",black,new RoundedBoxGeometry(w-.003,h-.003,.0022,4,.001),0,0,-.0046);
    const glass = new MeshBasicMaterial({color:"#1a283a",toneMapped:false});
    const screen = mesh(phone,"Display",glass,new PlaneGeometry(dim.screenWidth,dim.screenHeight),0,0,dim.screenZ);
    screen.rotation.y = Math.PI;
    // The aperture and screen center are deliberately distinct anchors.
    const aperture = group(phone,"Lens",...lens.toArray());
    const portrait = p.orientation==="portrait";
    const pod = group(phone,"Camera housing",lens.x,lens.y,.005);
    if (!portrait) pod.rotation.z=Math.PI/2;
    mesh(pod,"Camera bump",steel,new RoundedBoxGeometry(.024,.039,.002,4,.001),0,-.008,.0004);
    for (const y of [0,-.0165]) {
        for (const [r,z,mat] of [[.0076,.0019,black],[.0059,.0024,steel],[.0052,.0027,optic]]) {
            mesh(pod,"Camera lens",mat,new CylinderGeometry(r,r,.0006,24),0,y,z).rotation.x=Math.PI/2;
        }
    }
    mesh(phone,"Side button",steel,new RoundedBoxGeometry(.0018,.02,.004,2,.0008),-w/2,.013,0);
    return {phone,screen,aperture};
}

/** How far each point of the skin is under the clothes, in meters from their edge. Below zero it is in the open. */
function coveredSkin(m, shape, {top,bottoms,shoes}) {
    const {skin} = shape.parts, P=skin.position, first=shape.firstSide, hip=shape.bones.indexOf("hip"), under=new Float32Array(skin.count);
    const legEnd = top.legEnd ?? bottoms.legEnd, skirt = bottoms.skirtEnd ?? top.skirtEnd;
    for (let i=0;i<skin.count;i++) {
        const x=P[i*3], y=P[i*3+1], z=P[i*3+2], limbs=m.limbs[x<0 ? -1 : 1];
        let arm=0, leg=0;
        for (let k=0;k<4;k++) {
            const b=skin.skinIndex[i*4+k], w=skin.skinWeight[i*4+k];
            if (b<=first || b===first+shape.sides) continue;
            if ((b<first+shape.sides ? b : b-shape.sides)>=hip) leg+=w; else arm+=w;
        }
        if (arm>.5) under[i]=(top.armEnd-alongLimb(x,y,z,limbs.arm)[0])*.27;
        else if (leg>.5) under[i]=Math.max(skirt!==undefined ? y-skirt-.07 : (legEnd-alongLimb(x,y,z,limbs.leg)[0])*.44,shoes.line(z)-y);
        else under[i]=top.neck(x,y,z);
    }
    return under;
}

// Cut and drape everything, as a list of surfaces at rest.
function dress(p, shape, rig) {
    const m = measureBody(shape,rig,p.meshQuality), surfaces = [];
    const bottoms = makeBottoms(m,p), top = makeTop(m,p,bottoms), shoes = makeShoes(m,p), head = measureHead(shape,rig);
    const put = (name,look,surface) => {if (surface?.index.length) surfaces.push({name,look,surface});};
    const covered = coveredSkin(m,shape,{top,bottoms,shoes});
    // The hands are a surface of their own, because they are cooler than the face.
    const skin = makeSkin(head,p,covered), wrist = shape.bones.indexOf("wrist"), hip = shape.bones.indexOf("hip");
    const hand = i => {let w=0; for (let k=0;k<4;k++) {const b=skin.skinIndex[i*4+k], own=b<shape.firstSide+shape.sides ? b : b-shape.sides; if (own>=wrist && own<hip) w+=skin.skinWeight[i*4+k];} return w-.5;};
    put("Skin",[.56],cut(skin,i=>-hand(i)));
    put("Hands",[.56],cut(skin,hand));
    put("Eyes",[.14],makeEyes(head,p));
    put("Brows and lashes",cloth(.8),makeBrows(head,p));
    // Long hair falls outside the clothes on the back.
    const back = onCloth(top.layer,-1);
    const hat = makeHat(head,p);
    put("Hair",cloth(.68),makeHair(head,p,back,!!hat));
    put("Hat",cloth(p.hat==="hardhat" ? .32 : .86),hat);
    if (p.glasses) put("Glasses",cloth(.3),makeGlasses(head));
    put("Bottoms",cloth(.88),bottoms.cloth.length ? join(bottoms.cloth) : null);
    put("Top",cloth({jacket:.62,puffer:.50,vest:.75,suit:.80}[p.top] ?? .88),join(top.cloth));
    const metal = [...bottoms.metal,...top.metal];
    put("Buckles",[.35,{metalness:.7,side:DoubleSide}],metal.length ? join(metal) : null);
    // Socks show with shorts.
    if (p.bottoms==="shorts" && !["dress","coveralls"].includes(p.top) && p.shoes!=="boots") {
        const layer = drape(m,{trunk:false,ease:.002,gap:.0025,soften:1,folds:0}), end = p.shoes==="leather" ? 1.62 : 1.80;
        const sock = cut(layer,i=>Math.min((layer.legAt[i]-end)*.44,shoes.line(layer.position[i*3+2])+.03-layer.position[i*3+1],m.leg[i]-.5));
        if (sock.index.length) put("Socks",cloth(.95),hemmed(dye(sock,p.shoes==="leather" ? "#34363d" : "#d9d7d1"),.003));
    }
    put("Shoes",cloth(p.shoes==="leather" ? .34 : .72),shoes.upper);
    put("Soles",cloth(.85),shoes.sole);
    // Room for the arms beside the hips.
    let wide = 0;
    for (const {surface:{position,skinWeight,skinIndex}} of surfaces) for (let i=0;i<position.length;i+=3) {
        const at=i/3*4; if (position[i+1]<m.rig.point("chest").y && position[i+1]>m.crotch-.06 && skinIndex[at]<shape.firstSide && skinWeight[at]>.45) wide=Math.max(wide,position[i]);
    }
    return {shape,surfaces,wide};
}

// The clothes take most of the time, and a new pose does not change them. Keep the last few people.
const POSE = ["holdingPhone","orientation","reach","phoneTilt","phoneRoll","phoneColor","armPose","gaze","headTurn"], wardrobe = new Map();
function dressed(p, build) {
    const key = JSON.stringify([...personFields.filter(f=>!POSE.includes(f.key)).map(f=>p[f.key]),p.meshQuality]);
    const known = wardrobe.get(key) ?? build();
    wardrobe.delete(key); wardrobe.set(key,known);
    if (wardrobe.size>4) wardrobe.delete(wardrobe.keys().next().value);
    return known;
}

export function buildPerson(values={}) {
    const p = completePerson(values);
    return withSRGBInputs(()=>{
        const root = new Group(), body = group(root,"Person rig");
        const {shape,surfaces,wide} = dressed(p,()=>{const measured=shapeBody(p,soleOf(p)); return dress(p,measured,createRig(p,measured));});
        const rig = createRig(p,shape);
        rig.body = body;
        rig.head = group(body,"Head");
        rig.hands = [-1,1].map(side=>group(body,side>0 ? "Left hand" : "Right hand"));
        rig.handFrames = [-1,1].map(side=>handFrame(rig.point,side));
        // The feet are groups on the ground, for shadows and other things that belong to a footprint.
        rig.limbs = [-1,1].map(side=>({side,shoe:group(body,side>0 ? "Left foot" : "Right foot")}));
        rig.clear = wide;
        for (const {name,look,surface} of surfaces) poseMesh(rig,body,name,painted(...look),surface);
        Object.assign(rig,device(body,p));
        rig.pose = options => posePerson(rig, options);
        rig.pose();
        root.updateMatrixWorld(true);
        return {root, rig, propellers:[], lamps:[], stats:{height:p.height}};
    });
}
