import {Box3,Vector3} from "three";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {generateDisplayVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";

function preset(id, options={}) {
    const p=PRESETS.find(x=>x.id===id);
    return generateDisplayVehicle(createVehicleRecipe({...p.parameters,...options},p.name,p.id));
}

test("maritime helicopter has an independently pivoting nose camera and two animated rotors",()=>{
    const {root,propellers}=preset("heli-cougar",{cameraFollowsLook:true});
    const yaw=root.getObjectByName("Camera azimuth"), pitch=root.getObjectByName("Camera elevation");
    expect(yaw.userData.followLookCamera).toBe(true);
    expect(pitch.parent).toBe(yaw);
    expect(pitch.getWorldPosition(new Vector3()).z).toBeCloseTo(6.032);
    expect(propellers.map(p=>p.children.filter(c=>c.name==="Blade assembly").length)).toEqual([4,5]);
    expect(propellers.map(p=>p.scale.x*15.6)).toEqual([15.6,3.05]);
    disposeVehicle(root);
});

test("A340-600 intake rims follow Airbus AC figures 009 and 022",()=>{
    const {root,stats,thermalAnchors}=preset("a340-600-trent");
    expect(stats.size.x).toBeCloseTo(63.45,2);
    expect(stats.size.z).toBeCloseTo(75.36,2);
    expect(thermalAnchors).toHaveLength(4);
    const positions=[];
    for(let i=0;i<4;i++) {
        const engine=root.getObjectByName("Engine "+(i+1));
        const rim=new Box3().setFromObject(engine.getObjectByName("Intake rim"),true);
        const c=rim.getCenter(new Vector3());
        expect(c.x).toBeCloseTo([9.37,-9.37,19.27,-19.27][i],3);
        expect(37.68-rim.max.z).toBeCloseTo(i<2?27.32:33.95,3);
        expect(new Box3().setFromObject(engine.getObjectByName("Nacelle"),true).getSize(new Vector3()).x).toBeCloseTo(3.14,3);
        positions.push(c);
    }
    expect(positions[2].y-positions[0].y).toBeCloseTo(1.04,3);
    disposeVehicle(root);
});
