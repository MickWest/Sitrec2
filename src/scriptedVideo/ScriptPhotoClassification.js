import {groundKind} from "./ScriptPhotoGround";
import {excludedPart, modelCandidate, modelCutout, modelKind} from "./ScriptPhotoModels";
import {surfaceMapName} from "./ScriptPhotoTextures";

const concrete = {kind: "concrete", map: "concrete"};

// A procedural building can use three unnamed slots. Reordering its
// material array in place changes the role of the submitted material.
function slotRole(material, source) {
    if (!Array.isArray(material)) return null;
    if (material.length === 3) {
        if (source === material[0]) return "masonry";
        if (source === material[1]) return "roof";
    }
    return "other";
}

// Keep only classification inputs. Reparenting to an equivalent hierarchy
// needs no work, and the cache never keeps the old parents alive. Checking
// these values also catches edits made between draws in the same frame.
function checkPath(mesh, path, capture = false) {
    let i = 0;
    for (let node = mesh; node && !node.isScene; node = node.parent) {
        const u = node.userData;
        const p = u?.parameters ?? u?.sitrecVehicleRecipe?.parameters;
        const old = path[i++];
        if (capture) {
            path.push({
                name: node.name, nodeId: u?.nodeId, excluded: excludedPart(u),
                md900: !!u?.md900Preset, airliner: !!u?.airlinerPreset,
                vehicle: p?.vehicleType, rotor: p?.rotorLayout,
            });
        } else if (!old || old.name !== node.name || old.nodeId !== u?.nodeId ||
            old.excluded !== excludedPart(u) || old.md900 !== !!u?.md900Preset ||
            old.airliner !== !!u?.airlinerPreset || old.vehicle !== p?.vehicleType ||
            old.rotor !== p?.rotorLayout) return false;
    }
    return i === path.length;
}

// Classification is independent of camera, projected size and map loading.
// Cache both hits and exclusions. Weak keys let streamed meshes and replaced
// materials leave the cache as soon as the scene releases them.
export class ScriptPhotoClassification {
    meshes = new WeakMap();

    get(source, object, hasRest = false) {
        // A slab overlay can change its dimensions during an edit. Keep its
        // cheap uniform test live, and leave streamed terrain untouched.
        if (source?.isShaderMaterial) {
            return !object?.isSitrecTile && groundKind(source) === "concrete" ? concrete : null;
        }
        if (!modelCandidate(source, object)) return null;
        let slots = this.meshes.get(object);
        if (!slots) this.meshes.set(object, slots = new WeakMap());
        const old = slots.get(source);
        const slot = slotRole(object.material, source);
        const ignored = !!object.userData?.ignoreContextMenu;
        const cutout = modelCutout(source);
        if (old && old.name === source.name && old.part === object.name &&
            old.standard === source.isMeshStandardMaterial && old.basic === source.isMeshBasicMaterial &&
            old.cutout === cutout && old.slot === slot && old.ignored === ignored &&
            old.hasRest === hasRest && checkPath(object, old.path)) return old.result;

        const kind = modelKind(source, object, hasRest);
        const result = kind ? {kind, map: surfaceMapName(kind, source, object)} : null;
        const path = [];
        checkPath(object, path, true);
        slots.set(source, {
            name: source.name, part: object.name, standard: source.isMeshStandardMaterial,
            basic: source.isMeshBasicMaterial, cutout, slot, ignored, hasRest, path, result,
        });
        return result;
    }
}
