// The sitch, the designer draft and undo all use the same detached description.
// Only the selected source is saved. Old objects also held the *inactive* model
// name, and could retain a recipe after switching back to a shape.
import {Color} from "three";
import {commonMaterialParams, commonParams, gTypes, materialTypes} from "./nodes/CNode3DObjectGeometry";
import {objectThermalState} from "./rendering/ThermalLoader";
import {solarSurfaceState} from "../tools/thermal/solarSurface.js";
import {copyProceduralModel} from "../tools/vehicles/recipeFormat.js";

export const colorParameters = new Set(["color", "color1", "color2", "emissive", "specular", "specularColor", "sheenColor", "baseColor"]);
export const geometryNames = commonParams.geometry[0];
export const materialNames = commonMaterialParams.material[0];

export function objectColor(value) {
    const color = Array.isArray(value) ? new Color(...value) : new Color(value);
    return "#" + color.getHexString();
}

// Use the registry order even if a JSON writer sorted the keys. The geometry
// constructors take positional arguments. A saved shape can predate a parameter.
export function objectParameters(fields, values = {}) {
    const result = {};
    for (const [key, [field]] of Object.entries(fields)) {
        const initial = Array.isArray(field) ? field[0] : field;
        const value = values[key] ?? initial;
        result[key] = colorParameters.has(key) ? objectColor(value) : value;
    }
    return result;
}

export function geometrySource(shape, values) {
    const name = String(shape).toLowerCase();
    if (!geometryNames.includes(name)) throw new Error("Unknown geometry: " + shape);
    return {kind: "geometry", shape: name, parameters: objectParameters(gTypes[name].params, values)};
}

export function materialParameters(type, values = {}) {
    const def = materialTypes[type.toLowerCase()];
    if (!def?.params) throw new Error("Unknown material: " + type);
    if (values.specularcolor !== undefined) {
        const key = type === "phong" ? "specular" : "specularColor";
        values = {...values, [key]: values[key] ?? values.specularcolor};
    }
    return objectParameters(def.params, values);
}

export function createObjectGeometry({shape, parameters}) {
    const def = gTypes[shape];
    const geometry = new def.g(...Object.keys(def.params).map(key => parameters[key]));
    if (shape === "capsule" || shape === "tictac") geometry.rotateX(Math.PI / 2);
    return geometry;
}

// A new selection starts at its own size. Keep the scene orientation and the
// surface chosen for shapes, but use a model's own paint unless overridden.
export function changeDesignSource(design, source, lengthM = 0) {
    design.source = readSource(source);
    design.transform.lengthM = lengthM;
    design.displayMode = "normal";
    design.material.applyMaterial = false;
    design.thermal.zones = {};
    return design;
}

function proceduralSource(model, animation, lightOverrides) {
    return {kind: "procedural", ...copyProceduralModel(model), animation: animation ?? true,
        lightOverrides: JSON.parse(JSON.stringify(lightOverrides ?? {}))};
}

function legacySource(value, common) {
    const mode = value.modelOrGeometry?.toLowerCase() ?? (value.model !== undefined || value.proceduralModel ? "model" : "geometry");
    if (mode === "geometry" || mode === "sphere") {
        return geometrySource(common.geometry ?? "sphere", value.geometryParams ?? value);
    }
    if (value.proceduralModel) return proceduralSource(value.proceduralModel, value.vehicleAnimation, value.vehicleLightOverrides);
    return {kind: "model", name: value.model ?? "F/A-18F"};
}

function readSource(source) {
    switch (source?.kind) {
        case "geometry": return geometrySource(source.shape, source.parameters);
        case "model":
            if (typeof source.name !== "string" || !source.name) throw new Error("Missing model name");
            return {kind: "model", name: source.name};
        case "procedural": return proceduralSource(source, source.animation, source.lightOverrides);
        default: throw new Error("Unknown object source");
    }
}

// New saves store only metres. Before modelLengthSI, a length was in the
// sitch's small units. Geometry dimensions have always been in metres.
export function readObjectDesign(value, smallToMeters = 1, modelLengthHint) {
    const design = value.objectDesign;
    if (design && design.version !== 1) throw new Error("Unsupported object design version " + design.version);
    const common = value.common ?? value;
    const source = design ? readSource(design.source) : legacySource(value, common);
    const surface = design?.material ?? common;
    const typeName = design ? surface.type : common.material;
    const type = materialNames.find(name => name.toLowerCase() === (typeName ?? "basic").toLowerCase());
    if (!type) throw new Error("Unknown material: " + typeName);
    const parameters = materialParameters(type, design ? surface.parameters : value.materialParams ?? value);
    const transform = design?.transform ?? common;
    // For a Super egg, the constructor's length is the shape parameter. The
    // obsolete length alias used for scaling lives in a saved common block.
    const legacyLength = common.modelLength ?? common.longestSide ?? common.targetLength ??
        (value.common || source.shape !== "superegg" ? common.length : undefined);
    const lengthM = design ? transform.lengthM ?? 0 : common.modelLengthSI ??
        (legacyLength != null ? legacyLength * smallToMeters :
            source.kind === "model" ? modelLengthHint?.(source.name) ?? 0 : 0);
    return {
        version: 1,
        source,
        material: {
            type, parameters, applyMaterial: surface.applyMaterial ?? false,
            wireframe: surface.wireframe ?? false, edges: surface.edges ?? false,
            depthTest: surface.depthTest ?? true, opacity: surface.opacity ?? 1, transparent: surface.transparent ?? false,
        },
        displayMode: design?.displayMode ?? common.modelDisplayMode ?? (common.debugTextureOnly ? "rawTexture" : "normal"),
        transform: {lengthM, rotateX: transform.rotateX ?? 0, rotateY: transform.rotateY ?? 0, rotateZ: transform.rotateZ ?? 0},
        thermal: objectThermalState((design ?? value).thermal),
        solarSurface: solarSurfaceState((design ?? value).solarSurface),
    };
}

// The old Model Length slider wrote a second mod in the sitch's display
// units. Merge it only when the owner did not already save a size.
export function migrateObjectLengths(mods, nodes, smallToMeters) {
    const suffix = "_modelLength";
    for (const id of Object.keys(mods)) {
        if (!id.endsWith(suffix) || nodes.exists(id)) continue;
        const ownerID = id.slice(0, -suffix.length);
        const owner = nodes.get(ownerID, false);
        if (!owner?.getObjectDesign) continue;
        const length = mods[id]?.value;
        delete mods[id];
        const mod = mods[ownerID];
        if (!Number.isFinite(length) || mod?.objectDesign) continue;
        if (mod) {
            const fields = mod.common ?? mod;
            const existing = fields.modelLengthSI ?? fields.modelLength ?? fields.longestSide ?? fields.targetLength ?? fields.length;
            if (existing == null) fields.modelLength = length;
        } else {
            const design = owner.getObjectDesign();
            design.transform.lengthM = length * smallToMeters;
            owner.applyObjectDesign(design, {record: false});
        }
    }
}

export function captureObjectDesign(node) {
    return readObjectDesign({
        modelOrGeometry: node.modelOrGeometry, model: node.selectModel, proceduralModel: node.proceduralModel,
        vehicleAnimation: node.vehicleAnimation, vehicleLightOverrides: node.proceduralModel ? node.captureVehicleOverrides() : undefined,
        common: {...node.common, modelLengthSI: node.modelLengthM ?? 0},
        geometryParams: node.geometryParams, materialParams: node.materialParams,
        thermal: node.thermal, solarSurface: node.solarSurface,
    });
}

// The renderer, track controls and thermal adapter use these live fields. Keep
// the thermal bindings stable across loads, chapter switches and undo.
export function installObjectDesign(node, design, resolveAlias) {
    const {source, material, transform} = design;
    const {type, parameters, ...flags} = material;
    const {lengthM, ...rotations} = transform;
    // When only the dimensions change the live menu can keep its slider
    // bindings (including a drag in progress) and just refresh the values.
    const sameShape = source.kind === "geometry" && node.common?.geometry === source.shape;
    node.geometryParams = source.kind === "geometry"
        ? Object.assign(sameShape ? node.geometryParams : {}, source.parameters) : {};
    node.common = {...flags, ...rotations, geometry: source.shape, material: type, modelDisplayMode: design.displayMode};
    node.materialParams = parameters;
    node.modelOrGeometry = source.kind === "geometry" ? "geometry" : "model";
    node.selectModel = source.kind === "model" ? resolveAlias(source.name) : undefined;
    node.proceduralModel = source.kind === "procedural" ? copyProceduralModel(source) : null;
    node.vehicleLightOverrides = source.lightOverrides ?? {};
    node.vehicleAnimation = source.animation ?? true;
    node.modelLengthM = lengthM;
    Object.assign(node.thermal ??= {}, design.thermal);
    Object.assign(node.solarSurface ??= {}, design.solarSurface);
}

export function designName(source) {
    if (source.kind === "model") return source.name;
    if (source.kind === "procedural") return source.recipe.name;
    return ({torusknot: "Torus knot", tictac: "Tic Tac", superegg: "Super egg"})[source.shape]
        ?? source.shape[0].toUpperCase() + source.shape.slice(1);
}
