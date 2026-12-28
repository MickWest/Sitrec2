import {effectiveRenderMode} from "../rendering/ViewRenderMode";

// Check the current frame before loading the material code. Keep the panorama
// module out of the performance preset's lightweight dependency chain.
export function canStylePhotoView(view, isPanoramicCamera) {
    if (!view.camera || (view.id !== "mainView" && view.id !== "lookView" && !view.isLookView)) return false;
    if (view.isIR || view.frameBand === "IR" || effectiveRenderMode(view) === "physicalThermal" ||
        view.isXRPresenting?.() || isPanoramicCamera(view.camera)) return false;
    if (view.frameBand !== "EO" && view.effectsEnabled) {
        for (const id in view.effectPasses) {
            const effect = view.effectPasses[id];
            if (effect.enabled && effect.effectName === "Thermal") return false;
        }
    }
    return true;
}

export function disposeLivePhotoMaterials(nodeMan) {
    nodeMan?.iterate((id, node) => node?.disposePhotoMaterials?.());
}
