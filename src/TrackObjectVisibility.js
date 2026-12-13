// Scope object visibility to one view without changing the saved Visible
// settings. The camera and target markers may precede or follow the object
// riding the track in the node list.
const markers = new Set(["traverseObject", "targetObject", "cameraObject"]);
export const isTrackMarker = node => markers.has(node.id);

export function canRepresentTrack(node, camera) {
    if (node.visible === false || node._object?.visible === false || !node.rootTrack) return false;
    if (node.modelOrGeometry === "model" && !node.model) return false;
    const part = node.model ?? node.object;
    if (part?.visible === false && !node.flockEnabled) return false;
    if (!camera?.layers) return true;
    return (!node._object.layers || node._object.layers.test(camera.layers))
        && (!part?.layers || part.layers.test(camera.layers));
}

function insideObject(node, camera) {
    const group = node._object;
    if (!node.cachedBoundingSphere) return group.position.distanceToSquared(camera.position) < 1;
    const sphere = node.cachedBoundingSphere.clone().applyMatrix4(group.matrixWorld);
    if (camera.position.distanceToSquared(sphere.center) >= sphere.radius ** 2) return false;
    // A wingspan-sized sphere used to hide the entire plane when inspecting
    // it from above or below. Test the model's local bounds as well.
    if (node.model && node.cachedModelBox)
        return node.cachedModelBox.containsPoint(group.worldToLocal(camera.position.clone()));
    return true;
}

export function scopeTrackObjects(view, objects) {
    const hidden = new Set(), restore = [];
    view._renderHiddenNodeIDs = hidden;
    const viewer = view.cameraNode;
    const seatedRoot = viewer?.aircraftView && !viewer.freeLook ? viewer.aircraftTrackRoot?.() : null;
    const hide = node => {
        if (hidden.has(node.id)) return;
        hidden.add(node.id);
        for (const part of [node._object, node.label?.group]) {
            if (!part?.visible) continue;
            part.visible = false;
            restore.push(part);
        }
    };
    const occupied = new Set(), placeholders = [];
    for (const node of objects) {
        if (!node._object?.visible) continue;
        if ((seatedRoot && node.rootTrack === seatedRoot) || insideObject(node, view.camera)) {
            hide(node);
            continue;
        }
        if (!canRepresentTrack(node, view.camera)) continue;
        if (isTrackMarker(node)) placeholders.push(node);
        else occupied.add(node.rootTrack);
    }
    // Keep the target in preference to a second marker at the camera.
    placeholders.sort((a, b) => Number(a.id === "cameraObject") - Number(b.id === "cameraObject"));
    for (const node of placeholders) {
        if (occupied.has(node.rootTrack)) hide(node);
        else occupied.add(node.rootTrack);
    }
    return () => { for (const part of restore) part.visible = true; };
}
