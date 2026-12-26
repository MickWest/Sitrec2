import {Euler, Quaternion, Vector3} from "three";
import "../tools/vehicles/allShapes.js";
import {PRESETS, normalizeParameters} from "../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe,readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {hinge, posePerson} from "../tools/vehicles/personRig.js";
import {shapeBody, solveBuild} from "../tools/vehicles/personBody.js";
import {PERSON_GROUPS, PERSON_PRESETS, personDefaults} from "../tools/vehicles/personParameters.js";

const preset = PRESETS.find(p=>p.id==="ground-person");
function make(changes) {
    const recipe = createVehicleRecipe({...preset.parameters,...changes},preset.name,preset.id);
    return generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
}
const mesh = (model,name) => model.root.getObjectByName(name);
const finite = model => model.root.traverse(part => {
    if (!part.isMesh) return;
    for (const {array} of Object.values(part.geometry.attributes)) expect([part.name,array.every(Number.isFinite)]).toEqual([part.name,true]);
});

test.each(["portrait","landscape"])("Person in %s keeps the lens coincident under pitch, yaw, roll and changes of height",orientation=>{
    for (const height of [1.55,1.83,2.03]) {
        const {root,rig} = make({meshQuality:1,height,orientation,jacketColor:"#7a2a44"});
        try {
            expect(rig.params.jacketColor).toBe("#7a2a44");
            const size=rig.screen.geometry.parameters;
            expect(size.height>size.width).toBe(orientation==="portrait");
            root.position.set(4100000,500000,4800000);
            root.rotation.y=1.9;
            const lens=new Vector3(.021,.90*height,.50);
            for (const pitch of [0,.6,-.7,-1.31,0]) {
                const q=new Quaternion().setFromEuler(new Euler(pitch,.02,.123));
                posePerson(rig,{orientation:q,lens,feet:[.014,-.012]});
                root.updateMatrixWorld(true);
                const aperture = rig.aperture.getWorldPosition(new Vector3());
                expect(aperture.distanceTo(root.localToWorld(lens.clone()))).toBeLessThan(1e-7);
                expect(rig.aperture.getWorldQuaternion(new Quaternion()).angleTo(root.quaternion.clone().multiply(q))).toBeLessThan(1e-6);
                expect(rig.screen.getWorldPosition(new Vector3()).distanceTo(aperture)).toBeCloseTo(Math.hypot(.055,.021,.0138),5);
                expect(rig.limbs[0].shoe.position.y).toBeCloseTo(.014);
                expect(rig.limbs[1].shoe.position.y).toBeCloseTo(-.012);
                for (const side of [-1,1]) {
                    // The bones keep their length, and the hands reach the phone.
                    expect(rig.joint("elbow",side).distanceTo(rig.joint("wrist",side))).toBeCloseTo(rig.arms[1],2);
                    expect(rig.joint("knee",side).distanceTo(rig.joint("ankle",side))).toBeCloseTo(rig.legs[1],2);
                    expect(rig.joint("wrist",side).distanceTo(rig.phone.position)).toBeLessThan(.19);
                }
            }
        } finally {disposeVehicle(root);}
    }
});

test("without a phone the person stands on the ground at the given height, with the hands low",()=>{
    const model=make({holdingPhone:false,height:1.75,hairStyle:"crop"});
    try {
        expect(model.rig.phone.visible).toBe(false);
        expect(model.bounds.min.y).toBeCloseTo(0,6);
        expect(Math.abs(model.bounds.max.y-1.75)).toBeLessThan(.02);
        for (const side of [-1,1]) expect(model.rig.joint("wrist",side).y).toBeLessThan(model.rig.joint("elbow",side).y);
    } finally {disposeVehicle(model.root);}
});

test("the two-link solve stays finite at full extension and folded limits",()=>{
    const a=new Vector3(), pole=new Vector3(0,-1,0);
    for (const end of [new Vector3(.1,.2,.2),new Vector3(0,-.3,0),a,new Vector3(0,10,0)]) {
        const elbow=hinge(a,end,.34,.29,pole);
        expect(elbow.distanceTo(a)).toBeCloseTo(.34,7);
        if (end.length()>=.05 && end.length()<=.63) expect(elbow.distanceTo(end)).toBeCloseTo(.29,7);
    }
});

// The depth of the trunk where it is largest, in a band of heights, and the girth of a section as a tape measures it.
function girth(shape, y) {
    const {position:P,quads,skinIndex,skinWeight,count} = shape.parts.suit, trunk=Array.from({length:count},(_,i)=>{let w=0; for (let k=0;k<4;k++) if (skinIndex[i*4+k]<=shape.firstSide || shape.bones[skinIndex[i*4+k]%shape.sides]) {const b=skinIndex[i*4+k], own=b<shape.firstSide+shape.sides ? b : b-shape.sides; if (b<shape.firstSide || ["clavicle","hip"].includes(shape.bones[own])) w+=skinWeight[i*4+k];} return w>.55;}), points=[];
    for (let i=0;i<quads.length;i+=4) for (let k=0;k<4;k++) {
        const a=quads[i+k], b=quads[i+(k+1)%4], u=P[a*3+1]-y, v=P[b*3+1]-y;
        if (!trunk[a] || !trunk[b] || u*v>=0) continue;
        const t=u/(u-v); points.push([P[a*3]+(P[b*3]-P[a*3])*t,P[a*3+2]+(P[b*3+2]-P[a*3+2])*t]);
    }
    // The perimeter of the convex outline is the mean width in all directions, times pi.
    let sum=0; for (let k=0;k<90;k++) {const c=Math.cos(k*Math.PI/90), s=Math.sin(k*Math.PI/90), far=points.map(([x,z])=>x*c+z*s); sum+=Math.max(...far)-Math.min(...far);}
    return sum/90*Math.PI;
}
// Averages of the people of this size in a public survey of about 6,000 measured adults.
test.each([["male",1.83,80,.873,.984],["male",1.83,110,1.096,1.133],["female",1.63,62,.806,.986]])("a %s of %f m and %f kg has the waist and hips of real people",(sex,height,weight,waist,hips)=>{
    const shape=shapeBody({...personDefaults,sex,height,weight},0);
    expect(Math.abs(girth(shape,.608*height)/waist-1)).toBeLessThan(.09);
    expect(Math.abs(girth(shape,.515*height)/hips-1)).toBeLessThan(.09);
});

test("more weight at the same height is more body, and a tall person is not a scaled short one",()=>{
    const at=changes=>solveBuild({...personDefaults,...changes});
    expect(at({weight:110}).weight).toBeGreaterThan(at({weight:80}).weight);
    expect(at({weight:80,height:2}).weight).toBeLessThan(at({weight:80,height:1.6}).weight);
    const share=height=>{const {joints}=shapeBody({...personDefaults,height,weight:22*height**2},0); return joints.hip[1]/height;};
    expect(share(2.05)).toBeGreaterThan(share(1.5)+.01);
});

test("every garment, hat and style builds with finite geometry",()=>{
    const options=key=>Object.keys(PERSON_GROUPS.flatMap(g=>g.fields).find(f=>f.key===key).options);
    for (const [key,extra] of [["top",{}],["bottoms",{top:"shirt"}],["shoes",{bottoms:"shorts",top:"tee"}],["hat",{}],["hairStyle",{sex:"female"}],["beard",{}],["armPose",{}]])
        for (const value of options(key)) {const model=make({holdingPhone:false,meshQuality:1,...extra,[key]:value}); finite(model); disposeVehicle(model.root);}
},60000);

test("the presets include people with and without a phone, in many outfits",()=>{
    const all=PERSON_PRESETS.map(p=>normalizeParameters(p.parameters));
    expect(all.filter(p=>p.holdingPhone).length).toBeGreaterThanOrEqual(5);
    expect(all.filter(p=>!p.holdingPhone).length).toBeGreaterThanOrEqual(5);
    expect(new Set(all.map(p=>p.top)).size).toBeGreaterThanOrEqual(10);
});

test("a design from before the weight control keeps its size, colors and pose",()=>{
    const old={vehicleType:"ground",groundKind:"person",height:1.73,build:1.1,stance:.38,holdingPhone:false,jacketColor:"#224466",reach:.48};
    const p=normalizeParameters(old);
    expect(p).toMatchObject({height:1.73,stance:.38,holdingPhone:false,jacketColor:"#224466",top:"jacket"});
    expect(p.weight).toBe(Math.round(23.9*(1.1*1.73)**2));
    expect(p.build).toBeUndefined();
    expect(readVehicleRecipe({format:"sitrec-procedural-vehicle",version:1,generatorRevision:1,name:"Old",parameters:old}).generatorRevision).toBe(22);
});

test("skin, hands, hair, clothes and phone are separate surfaces",()=>{
    const model=make({top:"tee",meshQuality:1});
    const zone=name=>mesh(model,name).userData.thermal.zone;
    expect([zone("Skin"),zone("Hands"),zone("Hair"),zone("Top"),zone("Bottoms"),zone("Shoes"),zone("Case")])
        .toEqual(["person_skin","person_hands","person_hair","person_top","person_bottoms","person_footwear","person_phone"]);
    disposeVehicle(model.root);
});
