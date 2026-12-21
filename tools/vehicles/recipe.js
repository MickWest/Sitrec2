import {isAirline} from "./airlineLiveries.js";
import {normalizeParameters, readParameterFile} from "./vehicleSchema.js";
import {copyVehicleRecipe, EXHAUST_REVISION, HIGH_RISE_REVISION, needsHighRiseRevision, legacyRevision, shipRevision, VEHICLE_GENERATOR} from "./recipeFormat.js";

export function createVehicleRecipe(parameters, name = "My vehicle", presetId = null) {
    const normalized = normalizeParameters(parameters);
    // Record the earliest generator that can reproduce this shape.
    const revisions = {pylon: 2, radioTower: 3, brickWall: 4, chainLink: 4, woodFence: 4, railing: 4,
        archedHangar: 8, officeBlock: 8, warehouse: 8};
    const pterosaur = normalized.wingTip === "membrane" || normalized.billShape === "jaws";
    const birdRevision = normalized.length > 2 || normalized.wingspan > 3.6 ? 7 : pterosaur ? 6 : normalized.headCrest > 0 ? 5 : 1;
    const delivery = ["cargo","hybrid","courier"].includes(normalized.droneBody) ||
        (normalized.deliveryLoad && normalized.deliveryLoad !== "none");
    const needsDetail = delivery || (normalized.wingLowerColor !== undefined && normalized.wingLowerColor !== normalized.wingColor) ||
        (isAirline(normalized.livery) && normalized.livery !== "british") || (normalized.meshQuality ?? 3) !== 3 || normalized.bodyStyle === "pusher" ||
        normalized.tailStyle === "y" || normalized.fairings || ["piston","twin","boeing737"].includes(normalized.noseProfile) || normalized.doorLayout === "singleExit" ||
        normalized.wingPanels || normalized.gearStyle?.endsWith("Pair") || normalized.gearWheelbase > 0 || (!!normalized.cabinStyle && normalized.cabinStyle !== "standard") ||
        normalized.engineMount === "inline" || normalized.wheelFairings || normalized.gearTrack > 0 ||
        normalized.wingPlanform === "semi" || (normalized.tailTaper ?? .4) !== .4 || normalized.roadShape === "sculpted" || normalized.storeyHeight !== undefined;
    const revision = normalized.vehicleType === "bird" ? birdRevision : revisions[normalized.groundKind] ?? 1;
    const needsDelta = normalized.noseProfile === "concorde" || normalized.wingPlanform === "ogival" ||
        normalized.gearStyle === "bogie" || normalized.engineMount === "ducts" || normalized.engineLength > 9;
    const generatorRevision = needsHighRiseRevision(normalized) ? HIGH_RISE_REVISION :
        normalized.vehicleType === "ship" ? shipRevision(normalized) : legacyRevision(normalized) ?? (needsDelta ? 12 :
        ["house","garage"].includes(normalized.groundKind) ? 10 : needsDetail ? 9 : revision);
    return {format: "sitrec-procedural-vehicle", version: 1, generator: VEHICLE_GENERATOR,
        generatorRevision: normalized.jetExhaust ? Math.max(generatorRevision, EXHAUST_REVISION) : generatorRevision, name: String(name).slice(0, 100),
        presetId, parameters: normalized};
}
export function readVehicleRecipe(value) {
    if (value?.format === "sitrec-object-design") value = value.objectDesign?.source?.recipe;
    if (value?.format === "sitrec-procedural-aircraft") {
        const legacy = readParameterFile(value);
        return createVehicleRecipe(legacy.parameters, legacy.name);
    }
    const recipe = copyVehicleRecipe(value);
    return {...recipe, parameters: normalizeParameters(recipe.parameters)};
}
