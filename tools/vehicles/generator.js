import {buildVehicle} from "./vehicle.js";
import {readVehicleRecipe} from "./recipe.js";
import {registerVehicleSpinners} from "./motion.js";
import {loadShape} from "./shapes.js";
import {Matrix4} from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";

// Wait for this before a model is built from a recipe, unless allShapes.js is imported.
export const prepareVehicle = recipe => loadShape(readVehicleRecipe(recipe).parameters);

// The editor, picker, native scene and GLB exporter all build the same model.
export function generateVehicle(value) {
    const recipe = readVehicleRecipe(value), model = buildVehicle(recipe.parameters);
    model.root.name = recipe.name;
    model.root.userData.sitrecVehicleRecipe = recipe;
    model.root.userData.sitrecModelFormat = "procedural";
    registerVehicleSpinners(model.propellers);
    return {...model, scene:model.root, format:"procedural", recipe};
}

// A 737 can otherwise submit over a hundred draws per view just for
// identical panes and static fan blades. Leave editable and exported meshes
// separate. Merge only repeated, opaque parts under the same transform and
// with the same material and thermal zone. Lights and moving parts stay live.
export function generateDisplayVehicle(value) {
    const model = generateVehicle(value);
    if (model.recipe.parameters.vehicleType !== "aircraft") return model;
    const batches = new Map();
    model.root.traverse(part => {
        if (!part.isMesh || part.children.length || !part.visible || Array.isArray(part.material) || part.material.transparent) return;
        if (!/^(Cabin window|Upper window|Windshield|Fan blade|(?:Forward|Aft|Passenger) .*? (?:window|outline))\b/.test(part.name)) return;
        const key = [part.parent.id, part.material.id, part.userData.thermal?.zone, !!part.geometry.index, Object.keys(part.geometry.attributes)].join("/");
        if (!batches.has(key)) batches.set(key, []);
        batches.get(key).push(part);
    });
    const identity = new Matrix4();
    for (const parts of batches.values()) {
        if (parts.length < 4) continue;
        const first = parts[0];
        // The generator has updated local matrices. These particular parts
        // have independent vertex buffers and a single material each.
        const geometry = mergeGeometries(parts.map(part =>
            part.matrix.equals(identity) ? part.geometry : part.geometry.clone().applyMatrix4(part.matrix)));
        if (!geometry) continue;
        for (const part of parts) part.geometry.dispose();
        first.geometry = geometry;
        first.position.set(0,0,0);
        first.quaternion.identity();
        first.scale.setScalar(1);
        first.updateMatrixWorld(true);
        first.parent.remove(...parts.slice(1));
    }
    return model;
}
