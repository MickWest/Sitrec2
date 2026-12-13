import {stockAircraftPreset} from "../AircraftCameraMotion";
import {poseVehicleSpinners} from "./VehicleAnimation";
import {Group, Matrix4} from "three";
import {PRESETS} from "../../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe,readVehicleRecipe} from "../../tools/vehicles/recipe.js";
import {generateDisplayVehicle} from "./VehicleGenerator";
import {disposeVehicle} from "../../tools/vehicles/vehicle.js";
import {cabinLayout,cabinPosition,hasCockpit,hasPassengerSeats} from "../../tools/vehicles/cabinLayout.js";
import {createAircraftCabin,showCabinExterior} from "../../tools/vehicles/aircraftCabin.js";

// Loaded only when a look camera actually uses a seat. The scene aircraft
// stays untouched. This camera's cutaway exists only inside its own draw.
export function makeAircraftSeat(options) {
    const {mode,presetId,seat,cleanliness} = options;
    const preset = PRESETS.find(p=>p.id===presetId);
    const recipe = options.recipe ? readVehicleRecipe(options.recipe) :
        preset && createVehicleRecipe(preset.parameters,preset.name,preset.id);
    const layout = recipe && cabinLayout(recipe.parameters,recipe.presetId);
    const eye=cabinPosition(layout,mode,seat);
    if (!eye) throw new Error("This aircraft has no "+mode+" seat.");
    const model=generateDisplayVehicle(recipe);
    const cabin=createAircraftCabin(layout,mode,cleanliness);
    showCabinExterior(model.root,cabin);
    const group=new Group();
    group.name="Onboard view";
    group.add(model.root,cabin.root);
    const matrix=new Matrix4();
    let mask;
    return {
        eye,layout,recipe,mode,
        setCleanliness:cabin.setCleanliness,
        position:code=>cabinPosition(layout,mode,code),
        mount(view,basis,camera,seconds=0) {
            if (!basis || !view.scene) return;
            const {right,up,forward}=basis;
            const spinning=camera._aircraftAnimation!==false;
            poseVehicleSpinners(model.propellers,seconds,spinning);
            cabin.setSpinning(spinning);
            group.position.copy(view.camera.position)
                .addScaledVector(right,-camera.positionOffsetX)
                .addScaledVector(up,-camera.positionOffsetY)
                .addScaledVector(forward,-camera.positionOffsetZ);
            group.quaternion.setFromRotationMatrix(matrix.makeBasis(right.clone().negate(),up,forward));
            if (mask!==view.camera.layers.mask) {
                mask=view.camera.layers.mask;
                group.traverse(object=>{object.layers.mask=mask;});
            }
            view.scene.add(group);
            group.updateMatrixWorld(true);
            return ()=>group.removeFromParent();
        },
        dispose() {
            group.removeFromParent();
            cabin.dispose(); disposeVehicle(model.root);
        }
    };
}

export function supportsSeat(p,mode) {
    return mode === "passenger" ? hasPassengerSeats(p) : hasCockpit(p);
}

export function aircraftRecipeFor(node,mode) {
    if (node?.modelOrGeometry!=="model") return;
    let recipe=node.proceduralModel?.recipe;
    if (!recipe) {
        const id=stockAircraftPreset(node);
        const preset=id && PRESETS.find(p=>p.id===id);
        if (preset) recipe=createVehicleRecipe(preset.parameters,preset.name,preset.id);
    }
    if (supportsSeat(recipe?.parameters,mode)) return recipe;
}

export function aircraftChoices(mode) {
    return Object.fromEntries(PRESETS.filter(({parameters:p})=>supportsSeat(p,mode))
        .map(p=>[p.name,p.id]));
}
