// The scene menu edits the live instance. Object Designer binds the same
// fields, units and slider ranges to a detached draft.
import {t} from "./i18n";
import {colorParameters} from "./ObjectDesign";
import {gTypes, NON_DIMENSIONAL_GEOMETRY_PARAMS} from "./nodes/CNode3DObjectGeometry";

export function parameterLabel(key) {
    const words = key.replace(/([a-z])([A-Z])/g, "$1 $2");
    const split = words.charAt(0).toUpperCase() + words.slice(1);
    const label = isSize(key) ? t("nodes3dObject.sizeParamLabel", {label: split}) : split;
    return t(`nodes3dObject.paramLabels.${key}`, {defaultValue: label});
}

const dimensions = new Set(Object.values(gTypes).flatMap(({params}) =>
    Object.keys(params).filter(key => !NON_DIMENSIONAL_GEOMETRY_PARAMS.has(key))));

export function isSize(key) {
    return dimensions.has(key);
}

export function addField(gui, target, key, [field, tip], label = parameterLabel(key)) {
    const numeric = Array.isArray(field) && typeof field[0] === "number";
    const args = numeric ? field.slice(1) : Array.isArray(field) ? [field] : [];
    const control = colorParameters.has(key) ? gui.addColor(target, key) : gui.add(target, key, ...args);
    control.name(label).tooltip(tip);
    if (numeric && isSize(key)) control.elastic(field[2] / 100, field[2] * 1000);
    return control;
}

export function addLengthControl(gui, target, key) {
    return gui.add(target, key, 0, 500, .01).name("Model length (m)").elastic(5, 500000)
        .tooltip("Scale all dimensions to give this length along the local Z axis. Set to 0 to use the native size.");
}

// Keep the principal dimensions close at hand. Fine details such as individual
// legs, segment counts and partial arcs are available in the designer.
export function dimensionKeys(shape) {
    return Object.keys(gTypes[shape].params).filter(key =>
        (isSize(key) && !key.startsWith("leg")) || key === "aspect" || key === "sharpness");
}
