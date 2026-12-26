import {hasAirframeDetails, isMeasured, isShapedDrone, isStyledCar} from "./legacyParameters.js";

// Small envelope shared by Sitrec and the standalone designer.
// Increment the generator revision when a geometry change alters saved designs.
export const VEHICLE_GENERATOR = "sitrec-vehicle";
export const SHIP_GENERATOR_REVISION = 11;
export const LEGACY_GENERATOR_REVISION = 13;
const LITTORAL_SHIP_REVISION = 14;
const AIRFRAME_REVISION = 15;
const COMMANDER_REVISION = 16;
export const EXHAUST_REVISION = 17;
export const FIXTURE_REVISION = 18;
export const HIGH_RISE_REVISION = 20;
export const MEASURED_AIRFRAME_REVISION = 21;
// People with a measured body, and animals.
const LIVING_REVISION = 22;
const isLiving = p => /^(person|dog|cat|cow|horse|coyote|deer|bear|raccoon|cougar|bigfoot)$/.test(p.groundKind);
export const VEHICLE_GENERATOR_REVISION = LIVING_REVISION;
export const needsHighRiseRevision = p => ["ribbedTower","plaza"].includes(p.groundKind) ||
    (p.groundKind === "officeBlock" && (p.storeys > 60 || p.height > 300 || p.clearance > 0 || p.ribbonCount > 0 ||
        ["dome","truncated","stepped"].includes(p.roofStyle)));
export const shipRevision = p => p.shipStyle === "freedom" || p.trimaranDetails ? LITTORAL_SHIP_REVISION : SHIP_GENERATOR_REVISION;
export const legacyRevision = p => isLiving(p) ? LIVING_REVISION : isMeasured(p) || isStyledCar(p) || isShapedDrone(p) ? MEASURED_AIRFRAME_REVISION : p.cougarCabin || p.trent500 ? 19 : p.craftStyle === "light" && p.lightType ? FIXTURE_REVISION : p.commanderAirframe ? COMMANDER_REVISION :
    p.thunderboltDetails || p.pusherDetails || p.commanderCabin || p.hornetDetails || p.displayTanks ? AIRFRAME_REVISION :
    (p.craftStyle || hasAirframeDetails(p)) ? LEGACY_GENERATOR_REVISION : undefined;
export function vehicleFileStem(name, maxLength = 80) {
    return String(name || "vehicle").replace(/[^a-z0-9_-]+/gi,"-").replace(/^-|-$/g,"").slice(0,maxLength) || "vehicle";
}
export function copyVehicleRecipe(value, {allowFuture = false} = {}) {
    if (!value || value.format !== "sitrec-procedural-vehicle" || value.version !== 1 ||
        (value.generator && value.generator !== VEHICLE_GENERATOR) || !value.parameters ||
        typeof value.parameters !== "object" || Array.isArray(value.parameters))
        throw new Error("Choose an Object Designer recipe (version 1).");
    let revision = value.generatorRevision ?? 1;
    if (!Number.isInteger(revision) || revision < 1 || (!allowFuture && revision > VEHICLE_GENERATOR_REVISION))
        throw new Error(`Vehicle generator revision ${revision} is not supported. Use its frozen GLB or a compatible Sitrec version.`);
    // Early ship designs used revision 8. Older generators read those ships as aircraft.
    // Update the minimum revision when copying a saved design, including a frozen model's recipe.
    if (value.parameters.vehicleType === "ship") revision = Math.max(revision, shipRevision(value.parameters));
    revision = Math.max(revision, legacyRevision(value.parameters) ?? 1);
    if (value.parameters.jetExhaust) revision = Math.max(revision, EXHAUST_REVISION);
    if (needsHighRiseRevision(value.parameters)) revision = Math.max(revision, HIGH_RISE_REVISION);
    const entries = Object.entries(value.parameters);
    if (entries.length > 400 || entries.some(([key, v]) => key.length > 80 ||
        !["number", "string", "boolean"].includes(typeof v) ||
        (typeof v === "number" && !Number.isFinite(v)) || (typeof v === "string" && v.length > 200)))
        throw new Error("Vehicle recipe parameters are invalid or too large.");
    return {format: value.format, version: 1, generator: VEHICLE_GENERATOR, generatorRevision: revision,
        name: String(value.name ?? "My vehicle").slice(0, 100),
        presetId: typeof value.presetId === "string" ? value.presetId.slice(0, 100) : null,
        parameters: Object.fromEntries(entries)};
}

export function copyProceduralModel(value) {
    if (!value) return null;
    if (!["procedural", "frozen"].includes(value.mode)) throw new Error("Unknown procedural model storage mode.");
    if (value.mode === "frozen" && (typeof value.file !== "string" || !value.file)) throw new Error("Frozen model asset is missing.");
    return {mode: value.mode, recipe: copyVehicleRecipe(value.recipe, {allowFuture: true}),
        ...(value.mode === "frozen" ? {file: value.file} : {})};
}
