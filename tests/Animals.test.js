import {Box3, Vector3} from "three";
import "../tools/vehicles/allShapes.js";
import {ANIMAL_PRESETS, animalKinds} from "../tools/vehicles/animalParameters.js";
import {PRESETS, normalizeParameters} from "../tools/vehicles/vehicleParameters.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {resolveVehicleThermal} from "../tools/vehicles/thermalPreview.js";
import {personHeatLoss} from "../tools/thermal/signatures.js";

const make = (kind,changes={}) => generateVehicle(createVehicleRecipe({vehicleType:"ground",groundKind:kind,meshQuality:1,...changes},kind));

test.each(ANIMAL_PRESETS.map(p=>[p.id,p]))("%s stands on the ground with sound geometry",(id)=>{
    const model=generateVehicle(createVehicleRecipe({...PRESETS.find(p=>p.id===id).parameters,meshQuality:1},id,id));
    model.root.traverse(part=>{if (part.isMesh) for (const {array} of Object.values(part.geometry.attributes)) expect([part.name,array.every(Number.isFinite)]).toEqual([part.name,true]);});
    expect(model.bounds.min.y).toBeCloseTo(0,6);
    expect(model.stats.triangles).toBeLessThan(200000);
    disposeVehicle(model.root);
});

test("each body is one closed skin",()=>{
    for (const kind of animalKinds) {
        const model=make(kind,{coatLength:0}), {index}=model.root.getObjectByName("Coat").geometry, edges=new Map();
        for (let i=0;i<index.count;i+=3) for (let k=0;k<3;k++) {const a=index.getX(i+k), b=index.getX(i+(k+1)%3), key=a<b ? a+","+b : b+","+a; edges.set(key,(edges.get(key) ?? 0)+(a<b ? 1 : -1));}
        expect([kind,[...edges.values()].filter(Boolean).length]).toEqual([kind,0]);
        disposeVehicle(model.root);
    }
});

// Length from rump to chest and the depth of the foreleg, as fractions of the shoulder height, from the reference views.
test.each([["cow",1.44],["cat",1.35],["horse",1.10],["dog",1.05],["coyote",1.13],["bear",1.27]])("a %s has the length of the reference",(kind,length)=>{
    // Below the head and beside the tail: from the back of the thighs to the front of the chest.
    const H=normalizeParameters({vehicleType:"ground",groundKind:kind}).height, model=make(kind,{coatLength:0}), P=model.root.getObjectByName("Coat").geometry.attributes.position;
    let back=0, front=0;
    for (let i=0;i<P.count;i++) {
        const x=Math.abs(P.getX(i))/H, y=P.getY(i)/H, z=P.getZ(i)/H;
        if (y>.55 && y<.80 && x>.055) back=Math.min(back,z);
        if (y>.50 && y<.60 && x<.05) front=Math.max(front,z);
    }
    expect(Math.abs(front-back-length)).toBeLessThan(.17);
    disposeVehicle(model.root);
});

test("the pose controls lower the head to graze and seat a dog",()=>{
    const head=pitch=>{const model=make("horse",{headPitch:pitch}), y=new Box3().setFromObject(model.root.getObjectByName("Eyes")).getCenter(new Vector3()).y; disposeVehicle(model.root); return y;};
    expect(head(-106)).toBeLessThan(.45*head(0));
    const rump=pose=>{const model=make("dog",{pose,coatLength:0}), P=model.root.getObjectByName("Coat").geometry.attributes.position; let top=0; for (let i=0;i<P.count;i++) if (P.getZ(i)<-.12) top=Math.max(top,P.getY(i)); disposeVehicle(model.root); return top;};
    expect(rump("sit")).toBeLessThan(.85*rump("stand"));
});

const heat = (parameters,air) => resolveVehicleThermal({parameters:normalizeParameters({vehicleType:"ground",thermalSolarK:0,...parameters})},{airTemperatureK:air}).zones;
test("skin is near body temperature, and clothes and fur are nearer to the air",()=>{
    const person=heat({groundKind:"person",top:"tee"},293);
    expect(person.person_skin.temperatureK).toBeGreaterThan(303);
    expect(person.person_skin.temperatureK).toBeLessThan(309);
    expect(person.person_skin.emissivity).toBeCloseTo(.97);
    expect(person.person_hands.temperatureK).toBeLessThan(person.person_skin.temperatureK);
    expect(person.person_top.temperatureK-293).toBeLessThan(.6*(person.person_skin.temperatureK-293));
    const warm=top=>heat({groundKind:"person",top},273).person_top.temperatureK;
    expect(warm("puffer")).toBeLessThan(warm("jacket"));
    expect(warm("jacket")).toBeLessThan(warm("tee"));
    for (const kind of [...animalKinds,"bigfoot"]) {const z=heat({groundKind:kind},283); expect([kind,z.animal_skin.temperatureK>z.animal_coat.temperatureK && z.animal_coat.temperatureK>283]).toEqual([kind,true]);}
});
test("wind takes heat away, and at body temperature nothing is warmer than the air",()=>{
    expect(personHeatLoss(0)).toBeCloseTo(7.9);
    expect(personHeatLoss(5)).toBeGreaterThan(personHeatLoss(1));
    const at=thermalWind=>heat({groundKind:"person",thermalWind},263);
    expect(at(8).person_skin.temperatureK).toBeLessThan(at(0).person_skin.temperatureK-5);
    expect(heat({groundKind:"person"},310).person_top.temperatureK).toBeCloseTo(310);
});
