import {stockAircraftPreset} from "../AircraftCameraMotion";
import {poseVehicleSpinners} from "./VehicleAnimation";
import {Group, Matrix4} from "three";
import {PRESETS} from "../../tools/vehicles/vehicleParameters.js";
import {createVehicleRecipe,readVehicleRecipe} from "../../tools/vehicles/recipe.js";
import "../../tools/vehicles/allShapes.js";
import {generateDisplayVehicle} from "./VehicleGenerator";
import {disposeVehicle} from "../../tools/vehicles/vehicle.js";
import {cabinLayout,cabinPosition,hasCockpit,hasPassengerSeats} from "../../tools/vehicles/cabinLayout.js";
import {createAircraftCabin,showCabinExterior} from "../../tools/vehicles/aircraftCabin.js";
import {cabinOrigin,trackAircraftExterior} from "./TrackAircraftExterior";

function recipeFor(options) {
    if (options.recipe) return readVehicleRecipe(options.recipe);
    const preset=PRESETS.find(p=>p.id===options.presetId);
    return preset && createVehicleRecipe(preset.parameters,preset.name,preset.id);
}

// Save only the eye reference for a linked camera. It lets us keep a
// hand-adjusted offset relative to the seat when the airframe changes.
export function aircraftEye(options,object) {
    const recipe=recipeFor(options);
    const layout=recipe && cabinLayout(recipe.parameters,recipe.presetId);
    return seatPosition(layout,options.mode,options.seat,object);
}

function seatPosition(layout,mode,code,object) {
    const eye=cabinPosition(layout,mode,code);
    if (!eye || !object) return eye;
    const [x,y,z]=cabinOrigin(object), scale=object.baseScale ?? 1;
    return {...eye,x:(eye.x-x)*scale,y:(eye.y+y)*scale,z:(eye.z+z)*scale};
}

// Loaded only when a look camera actually uses a seat. The scene aircraft
// stays untouched. This camera's cutaway exists only inside its own draw.
export function makeAircraftSeat(options) {
    const {mode,seat,cleanliness,object} = options;
    const recipe = recipeFor(options);
    const layout = recipe && cabinLayout(recipe.parameters,recipe.presetId);
    const position=code=>seatPosition(layout,mode,code,object);
    const eye=position(seat);
    if (!eye) throw new Error("This aircraft has no "+mode+" seat.");
    const model=object ? null : generateDisplayVehicle(recipe);
    const cabin=createAircraftCabin(layout,mode,cleanliness);
    const exterior=object?.model && (!object.installedModel || object.installedModel===object.currentModel)
        ? trackAircraftExterior(object,cabin) : null;
    if (model) showCabinExterior(model.root,cabin);
    const group=new Group();
    group.name="Onboard view";
    group.scale.setScalar(object?.baseScale ?? 1);
    cabin.root.position.fromArray(cabinOrigin(object));
    if (exterior || model) group.add((exterior ?? model).root);
    group.add(cabin.root);
    const matrix=new Matrix4();
    let mask;
    return {
        eye,layout,recipe,mode,
        setCleanliness:cabin.setCleanliness,
        position,
        mount(view,basis,camera,seconds=0) {
            if (!basis || !view.scene) return;
            const {right,up,forward}=basis;
            const spinning=camera._aircraftAnimation!==false;
            if (model) {
                poseVehicleSpinners(model.propellers,seconds,spinning);
                cabin.setSpinning(spinning);
            } else exterior?.update(spinning);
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
            cabin.dispose();
            exterior?.dispose();
            if (model) disposeVehicle(model.root);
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

// The embedded editor may be previewing a different object's design. A
// changed title is harmless, but a different shape or paint must be applied
// to the track first. This check also covers edited versions of stock layouts.
export function matchesTrackDesign(object,design) {
    if (!object) return true;
    const current=aircraftRecipeFor(object,"cockpit");
    if (!current || current.presetId!==design.presetId) return false;
    const params=readVehicleRecipe(current).parameters;
    return Object.keys(params).every(key=>params[key]===design.parameters[key]);
}

export function aircraftChoices(mode) {
    return Object.fromEntries(PRESETS.filter(({parameters:p})=>supportsSeat(p,mode))
        .map(p=>[p.name,p.id]));
}
