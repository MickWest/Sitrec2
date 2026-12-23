import {changeDesignSource, colorParameters, geometryNames, geometrySource, materialNames, materialParameters, objectColor} from "./ObjectDesign";
import {commonMaterialParams, commonParams, gTypes, materialTypes} from "./nodes/CNode3DObjectGeometry";
import {isSize, parameterLabel} from "./ObjectDesignControls";
import {thermalFractions} from "./rendering/ThermalLoader";

// Old scripts name controls by either their key or their displayed label.
const normalized = name => name.toLowerCase().replace(/\s*\([^)]*\)$/, "").replace(/[ °_-]/g, "");

// Compatibility for setMenuValue and the object commands. Resolve only a named
// design field, on demand, including fields only available in the designer.
export function objectDesignControl(node, path, smallToMeters = 1) {
    const parts = path.split("/").map(normalized);
    if (parts.length > 2) return;
    const key = parts.pop();
    const group = parts.pop();
    function control(current, write, options) {
        return {property: key, getValue: () => current, _values: options, setValue(value) {
            const design = node.getObjectDesign();
            write(design, value);
            node.applyObjectDesign(design);
        }};
    }
    function parameter(fields, values, target) {
        const name = Object.keys(fields).find(field => normalized(field) === key || normalized(parameterLabel(field)) === key);
        if (!name) return;
        const [range] = fields[name];
        const options = Array.isArray(range) && typeof range[0] === "string" ? range : undefined;
        return control(values[name], (design, value) => {
            if (typeof value === "number") {
                if (!Number.isFinite(value)) throw new Error("Expected a finite number");
                if (Array.isArray(range) && !isSize(name)) {
                    value = Math.max(range[1], Math.min(range[2], value));
                    if (range[3] === 1) value = Math.round(value);
                }
            }
            target(design)[name] = colorParameters.has(name) ? objectColor(value) : value;
        }, options);
    }
    const geometry = node.modelOrGeometry === "geometry";
    if (!group && (key === "model" || key === "selectmodel")) {
        return control(node.selectModel, (d, name) => changeDesignSource(d, {kind: "model", name}, node.modelLengthHint(name)),
            Object.keys(node.objectModels));
    }
    if (!group && key === "modelorgeometry") {
        return control(node.modelOrGeometry, (d, mode) => {
            if (mode !== node.modelOrGeometry) changeDesignSource(d, mode === "geometry"
                ? geometrySource("sphere") : {kind: "model", name: "F/A-18F"});
        }, ["model", "geometry"]);
    }
    if (!group && key === "geometry") {
        return control(node.common.geometry, (d, shape) => {
            if (d.source.shape !== shape) changeDesignSource(d, geometrySource(shape));
        }, geometryNames);
    }
    if (!group && (key === "modellength" || key === "modellengthm")) {
        const unit = key === "modellengthm" || /\(m\)$/i.test(path) ? 1 : smallToMeters;
        return control(node.modelLengthM / unit, (d, value) => {d.transform.lengthM = value * unit;});
    }
    if (group === "material" || (!group && key === "material")) {
        if (key === "material" || key === "materialtype" || key === "type") {
            return control(node.common.material, (d, type) => {
                d.material.type = type;
                d.material.parameters = materialParameters(type, d.material.parameters);
            }, materialNames);
        }
        return parameter(commonMaterialParams, node.common, d => d.material)
            ?? parameter(materialTypes[node.common.material.toLowerCase()].params, node.materialParams, d => d.material.parameters);
    }
    if (group === "thermalsurface" || group === "thermal") {
        if (["emissivity", "transmittance", "reflectance"].includes(key)) {
            const fractions = state => thermalFractions(k => state[k], values => Object.assign(state, values));
            return control(fractions(node.thermal)[key], (design, value) => {
                if (!Number.isFinite(value)) throw new Error("Expected a finite number");
                fractions(design.thermal)[key] = Math.max(0, Math.min(1, value));
            });
        }
        return parameter({mode: [["inherit", "uniform"]], temperatureK: [[293, 0, 3000, 1]], skyGroundReflection: [[0, 0, 1, .01]]},
            node.thermal, d => d.thermal);
    }
    if (group === "solarsurfaceheating") {
        const field = Object.keys(node.solarSurface).find(name => normalized(name) === key);
        if (field) return control(node.solarSurface[field], (d, value) => {d.solarSurface[field] = value;});
    }
    if (!group) {
        if (key === "applymaterial") return control(node.common.applyMaterial, (d, value) => {d.material.applyMaterial = value;});
        if (key === "modeldisplaymode") return control(node.common.modelDisplayMode,
            (d, value) => {d.displayMode = value;}, commonParams.modelDisplayMode[0]);
        if (/^rotate[xyz]$/.test(key)) return parameter(commonParams, node.common, d => d.transform);
    }
    if (geometry && (!group || group === "meshdetail" || group === "geometry")) {
        return parameter(gTypes[node.common.geometry].params, node.geometryParams, d => d.source.parameters);
    }
}
