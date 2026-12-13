import {changeDesignSource, designName, geometryNames, geometrySource, readObjectDesign} from "../ObjectDesign";
import {commonParams, gTypes, materialTypes} from "../nodes/CNode3DObjectGeometry";
import {createVehicleRecipe, readVehicleRecipe} from "../../tools/vehicles/recipe.js";
import {modelThumbnail} from "../../tools/vehicles/presetGallery.js";
import {vehicleFileStem} from "../../tools/vehicles/recipeFormat.js";
import {modelFilenameLengthM} from "../ModelLoader";

export const copyDesign = objectDesign => readObjectDesign({objectDesign});

export function sourceKey(source) {
    if (source.kind === "geometry") return "geometry:" + source.shape;
    if (source.kind === "model") return "model:" + source.name;
    return source.recipe.presetId;
}

export function objectCatalog(models, files, presets, base) {
    const geometries = geometryNames.map(shape => {
        const source = geometrySource(shape);
        return {source, key:sourceKey(source), section:"geometry", category:"Geometry", name:designName(source),
            thumbnail:modelThumbnail("geometry-" + shape, base)};
    });
    const entries = [];
    for (const [name, {file}] of Object.entries(models)) {
        const stock = name !== file && file.startsWith("data/models/");
        if (!stock && !files?.[file]) continue; // an import from a closed sitch
        const source = {kind:"model", name};
        const thumbnail = stock ? modelThumbnail("model-" + vehicleFileStem(name), base)
            : new URL("thumbnails/imported.svg", base).href;
        entries.push({source, name, key:sourceKey(source), section:"model", category:stock ? "Model" : "Imported model",
            file, stock, thumbnail});
    }
    const designs = presets.map(p => ({...p, key:p.id, section:"procedural",
        recipe:createVehicleRecipe(p.parameters,p.name,p.id), thumbnail:modelThumbnail(p.id,base)}));
    return [...geometries, ...entries, ...designs];
}

export function savedEntry(record) {
    const source = record.objectDesign?.source;
    const recipe = source?.recipe ?? record.recipe;
    return {key:"mine:" + record.id, savedId:record.id, section:source?.kind ?? "procedural",
        category:"My models", vehicleType:recipe?.parameters.vehicleType, thumbnail:record.thumbnail,
        name:source ? designName(source) : recipe.name, objectDesign:record.objectDesign, recipe};
}

export function selectDesign(item, current) {
    if (item.objectDesign) return copyDesign(item.objectDesign);
    const source = item.source ?? {kind:"procedural", mode:"procedural", recipe:readVehicleRecipe(item.recipe)};
    const lengthM = source.kind === "model" && item.file ? modelFilenameLengthM(item.file) : 0;
    return changeDesignSource(copyDesign(current), source, lengthM);
}

// Frozen files belong to the sitch. A portable copy carries the editable recipe.
export function portableDesign(design) {
    const copy = copyDesign(design);
    if (copy.source.mode === "frozen") {
        copy.source.mode = "procedural";
        delete copy.source.file;
    }
    return copy;
}

// Validate imported settings before passing them to geometry constructors
// or allocating a reflection cube. Edited dimensions can exceed a slider's
// initial range. Mesh subdivision and texture resolutions cannot.
function checkParameters(fields, values) {
    for (const [key, value] of Object.entries(values)) {
        const [spec] = fields[key];
        let valid;
        if (!Array.isArray(spec)) {
            valid = typeof value === typeof spec;
        } else if (typeof spec[0] !== "number") {
            valid = spec.includes(value);
        } else if (/segments$|^detail$|^envMapResolution$/i.test(key)) {
            valid = Number.isInteger(value) && value >= spec[1] && value <= spec[2];
        } else {
            valid = Number.isFinite(value);
        }
        if (!valid) throw new Error("Invalid design parameter: " + key);
    }
}

export function importDesign(value, entries, current) {
    if (value?.format !== "sitrec-object-design") return selectDesign({recipe:readVehicleRecipe(value)},current);
    if (!value.objectDesign?.source) throw new Error("Missing object design");
    const design = copyDesign(value.objectDesign);
    const {source} = design;
    if (source.kind === "model" && !entries.some(item => item.key === sourceKey(source))) {
        throw new Error("This design uses a model file. Drop the file into the sitch first.");
    }
    if (source.kind === "procedural") {
        source.recipe = readVehicleRecipe(source.recipe);
        source.mode = "procedural";
        delete source.file;
    }
    if (source.kind === "geometry") checkParameters(gTypes[source.shape].params, source.parameters);
    const {material, transform, thermal} = design;
    checkParameters(materialTypes[material.type.toLowerCase()].params, material.parameters);
    if (!Object.values(transform).every(Number.isFinite) || transform.lengthM < 0 ||
        !commonParams.modelDisplayMode[0].includes(design.displayMode) ||
        ![material.opacity, thermal.temperatureK, thermal.emissivity].every(Number.isFinite) ||
        ![material.applyMaterial, material.wireframe, material.edges, material.depthTest, material.transparent]
            .every(value => typeof value === "boolean")) {
        throw new Error("Invalid size, material or thermal settings in this design.");
    }
    return design;
}
