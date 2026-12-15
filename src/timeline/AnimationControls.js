// Animation is opt-in. Register the actual control or its owning scene object in
// application code. A file, label, menu name or bridge argument grants no access.
// Agents must ask the user before adding a registration. Audit both change hooks,
// including the callbacks they call, and test playback and restoration.
const controls = new WeakMap();
const properties = new WeakMap();
const overlayImages = new WeakSet();

export function allowAnimation(control) {
    if (control) controls.set(control, {object: control.object, property: control.property});
    return control;
}

// Use for a group of visual properties on one live object. Never pass keys
// supplied by a file or derive this list from the contents of a menu.
export function allowAnimationProperties(object, ...names) {
    let keys = properties.get(object);
    if (!keys) properties.set(object, keys = new Set());
    for (const name of names) keys.add(name);
}

// The sole free-text track is a ground overlay's image. Its discrete keys
// come from a saved timeline or an explicit setParameterTrack call.
export function allowOverlayImage(control) {
    overlayImages.add(control);
    return allowAnimation(control);
}

export function canAnimate(c, {overlay = false} = {}) {
    if (!c?.object || !c.getValue || !c.setValue || c._displayOnly || c._disabled) return false;
    const binding = controls.get(c);
    if (!(binding && binding.object === c.object && binding.property === c.property) &&
        !properties.get(c.object)?.has(c.property)) return false;
    if (overlayImages.has(c)) return overlay && c.property === "imageURL";
    return !!(c._format || c._values) || ["number", "boolean"].includes(typeof c.getValue());
}

// Animation calls the same synchronous change and finish hooks as a manual
// edit. Guard the entire call, including nested edits and base restoration.
export let applyingAnimation = false;

export function applyAnimatedChange(change) {
    const previous = applyingAnimation;
    applyingAnimation = true;
    try {
        return change();
    } finally {
        applyingAnimation = previous;
    }
}
