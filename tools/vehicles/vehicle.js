import {buildLegacyVehicle} from "./legacyVehicle.js";
import {buildAircraft, disposeAircraft} from "./aircraft.js";
import {buildRoadVehicle} from "./roadVehicle.js";
import {isRoad, isMultirotor, isBalloon, isKite, isBird, isGroundObject, normalizeParameters} from "./vehicleSchema.js";
import {buildMultirotor} from "./multirotor.js";
import {buildBalloon} from "./balloon.js";
import {buildKite} from "./kite.js";
import {buildBird} from "./bird.js";
import {buildShip} from "./ship.js";
import {isShip} from "./shipParameters.js";
import {buildGroundObject} from "./groundObject.js";
import {buildPerson} from "./person.js";
import {buildAnimal} from "./animal.js";
import {buildBigfoot} from "./bigfoot.js";
import {isAnimal} from "./animalParameters.js";
import {withSRGBInputs} from "./designColors.js";
import {addVehicleLights} from "./vehicleLights.js";
import {addVehicleLivery} from "./vehicleLivery.js";
import {visibleVehicleBounds, heatAirframe, tagThermalMesh} from "./thermalTags.js";
import {Box3, Group, Vector3} from "three";
// People and animals are here and not in groundObject.js, which is part of the startup bundle.
const buildGround = p => p.groundKind === "person" ? buildPerson(p) : p.groundKind === "bigfoot" ? buildBigfoot(p) : isAnimal(p.groundKind) ? buildAnimal(p) : buildGroundObject(p);

export function buildVehicle(input) {
    return withSRGBInputs(() => buildModel(input));
}

function buildModel(input) {
    const p = normalizeParameters(input), ground = isGroundObject(p), plain = !!p.craftStyle || ground || isShip(p) || isKite(p) || isBird(p);
    const styled = p.brandLivery === "sitrec" && !plain ? {...p,bodyColor:"#f1f5f7",wingColor:"#e3eaed",wingLowerColor:"#d8dfe2",cargoColor:"#f1f5f7",trimColor:p.brandColor,accentColor:p.brandColor,engineColor:p.brandColor,livery:"tail",sideStripe:false,...(isBalloon(p)?{balloonPattern:"solid"}:{})} : p;
    const model = p.craftStyle ? buildLegacyVehicle(p) : isShip(p) ? buildShip(p) : ground ? buildGround(p) : isKite(p)?buildKite(p):isBird(p)?buildBird(p):isMultirotor(p)?buildMultirotor(styled):isBalloon(p)?buildBalloon(styled):isRoad(p) ? buildRoadVehicle(styled) : buildAircraft(styled);
    model.root.userData.parameters = p;
    model.root.userData.generator = "Sitrec Vehicle Designer";
    model.root.userData.units = "metres";
    model.root.userData.up = "+Y";
    model.root.userData.forward = "+Z";
    if (!plain) addVehicleLivery(model,p);
    if (!p.craftStyle && ((!ground && !isShip(p)) || model.obstructionLamps)) addVehicleLights(model, p);
    model.root.traverse(object => {if (object.isMesh) tagThermalMesh(object, p);});
    heatAirframe(model, p);
    const scale = p.overallScale;
    if (scale !== 1) {
        // The scale is on a group inside the root, not on the root: Sitrec measures a model with the
        // scale of its root set to 1, and the motion of the parts stays in full-size metres. At a
        // scale of 1 there is no group, so the model is the same as before this control existed.
        const group = new Group(); group.name = "Overall scale"; group.scale.setScalar(scale);
        group.add(...model.root.children.filter(child => !child.isLight)); model.root.add(group);
        // Fixed lamps stay on the root, at their scaled positions. Tail LEDs stay attached to
        // their moving joints. Intensity goes with the square of the scale, so the scale model looks
        // the same as the full-size object from a distance that is in proportion.
        for (const light of model.root.children) if (light.isLight) {light.position.multiplyScalar(scale); light.intensity *= scale * scale;}
        for (const lamp of model.lamps ?? []) {
            lamp.intensity *= scale * scale;
            if (lamp.light.parent !== model.root) lamp.light.intensity *= scale * scale;
        }
        // The builders made these for the full-size model.
        if (model.sweepBounds) {model.sweepBounds.min.multiplyScalar(scale); model.sweepBounds.max.multiplyScalar(scale);}
        for (const key of ["wingspan", "width", "height", "wheelbase", "bodyLength"]) if (Number.isFinite(model.stats[key])) model.stats[key] *= scale;
        for (const key of ["area", "wingArea"]) if (Number.isFinite(model.stats[key])) model.stats[key] *= scale * scale;
    }
    model.root.updateMatrixWorld(true);
    // A hidden emitter still has dimensions and an editable mounting point.
    model.bounds = model.updateFixture ? new Box3().setFromObject(model.root) : visibleVehicleBounds(model.root);
    // Lamp lenses, lettering and payloads can extend beyond the original rotor sweep.
    model.sweepBounds?.union(model.bounds);
    model.stats.size = (isMultirotor(p) ? model.sweepBounds : model.bounds).getSize(new Vector3());
    model.stats.triangles = 0;
    model.root.traverse(o => {if (o.isMesh && !o.userData.thermalOnly) model.stats.triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count)/3;});
    return model;
}
export const disposeVehicle = disposeAircraft;
