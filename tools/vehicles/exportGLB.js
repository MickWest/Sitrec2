import {GLTFExporter} from "three/addons/exporters/GLTFExporter.js";
import {SpotLight} from "three";
import {generateVehicle, prepareVehicle} from "./generator.js";
import {disposeVehicle} from "./vehicle.js";

// glTF has no rectangular emitter. Supply a broad spot with the same
// on-axis candela for other readers. Sitrec uses the embedded dimensions.
function prepareFixture(model) {
    const mount = model.root.children.find(part => part.userData.fixtureMount);
    let lamp = mount.children.find(part => part.isLight);
    if (lamp.isRectAreaLight) {
        const spot = new SpotLight(lamp.color, lamp.intensity*lamp.width*lamp.height, 0, Math.PI/2, 1);
        spot.target.position.set(0,0,-1);
        spot.add(spot.target);
        spot.name = lamp.name;
        spot.userData = lamp.userData;
        lamp.removeFromParent();
        mount.add(spot);
        lamp = spot;
    }
    // Keep a disabled lamp addressable in an otherwise invisible fixture.
    if (!lamp.userData.illuminates) lamp.intensity = 0;
    lamp.visible = true;
}

export async function exportVehicleGLB(recipe) {
    await prepareVehicle(recipe);
    // Rebuild from the recipe, excluding studio lights, wireframe and preview poses.
    const model = generateVehicle(recipe);
    try {
        if (model.updateFixture) prepareFixture(model);
        // Include the transparent plume meshes when freezing a jet. Other
        // thermal-only replacements still stay out of the visible export.
        model.scene.traverse(part => {if (part.userData.exhaust) part.visible = true;});
        const bytes = await new GLTFExporter().parseAsync(model.scene, {binary:true});
        return {bytes, size:model.stats.size.clone()};
    } finally {disposeVehicle(model.scene);}
}

export async function bakeVehicle(recipe) {
    return (await exportVehicleGLB(recipe)).bytes;
}
