import {Euler, Quaternion, Vector3} from "three";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe,readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {hinge, posePerson} from "../tools/vehicles/personRig.js";

const preset = PRESETS.find(p=>p.id==="ground-person");
function make(changes) {
    const recipe = createVehicleRecipe({...preset.parameters,...changes},preset.name,preset.id);
    return generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
}

test.each(["portrait","landscape"])("Person in %s keeps the lens coincident under pitch, yaw, roll and changes of height",orientation=>{
    for (const height of [1.55,1.83,2.03]) {
        const {root,rig} = make({height,orientation,jacketColor:"#7a2a44"});
        try {
            expect(rig.params.jacketColor).toBe("#7a2a44");
            const size=rig.screen.geometry.parameters;
            expect(size.height>size.width).toBe(orientation==="portrait");
            root.position.set(4100000,500000,4800000);
            root.rotation.y=1.9;
            const lens=new Vector3(.055,.90*height,.45);
            for (const pitch of [0,.6,-.7,-1.31,0]) {
                const q=new Quaternion().setFromEuler(new Euler(pitch,.02,.123));
                posePerson(rig,{orientation:q,lens,feet:[.014,-.012]});
                root.updateMatrixWorld(true);
                const aperture = rig.aperture.getWorldPosition(new Vector3());
                expect(aperture.distanceTo(root.localToWorld(lens.clone()))).toBeLessThan(1e-7);
                expect(rig.aperture.getWorldQuaternion(new Quaternion()).angleTo(root.quaternion.clone().multiply(q))).toBeLessThan(1e-6);
                expect(rig.screen.getWorldPosition(new Vector3()).distanceTo(aperture)).toBeCloseTo(Math.hypot(.055,.021,.0138),5);
                expect(rig.limbs[0].shoe.position.y*height/1.83).toBeCloseTo(.014);
                expect(rig.limbs[1].shoe.position.y*height/1.83).toBeCloseTo(-.012);
                for (const limb of rig.limbs) {
                    const reach = node => new Vector3(0,1,0).applyMatrix4(node.matrixWorld);
                    expect(reach(limb.thigh).distanceTo(limb.shin.getWorldPosition(new Vector3()))).toBeLessThan(1e-7);
                    expect(reach(limb.upper).distanceTo(limb.lower.getWorldPosition(new Vector3()))).toBeLessThan(1e-7);
                    expect(limb.lower.scale.y).toBeCloseTo(.288,3);
                    expect(limb.shin.scale.y).toBeCloseTo(.456,3);
                }
            }
        } finally {disposeVehicle(root);}
    }
});

test("standing pose is an editable alternative without a device",()=>{
    const model=make({holdingPhone:false,height:1.75});
    try {
        expect(model.rig.phone.visible).toBe(false);
        expect(model.bounds.min.y).toBeCloseTo(0,5);
        expect(model.bounds.max.y).toBeCloseTo(1.75,2);
        for (const a of model.rig.limbs) expect(a.hand.position.y).toBeLessThan(a.upper.position.y);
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
