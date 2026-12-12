import {NodeMan} from "./Globals";

// Keep the original IDs for Camera 1 and for sitches without a camera selector.
// The number belongs to the camera, even when two panes show the same camera.
export function cameraId(name, index = 1) {
    return index > 1 ? name + index : name;
}

export function cameraNode(name, index) {
    return NodeMan.get(cameraId(name, index), false);
}

// Menu commands use the selection. Rendering, sampling, and view gestures must
// instead use the camera that owns the operation.
export function selectedCameraIndex() {
    return NodeMan?.get?.("lookView", false)?.lookSystem?.activeCamera?.cameraIndex ?? 1;
}

export function selectedCameraNode(name) {
    return cameraNode(name, selectedCameraIndex());
}

export function lookViewForCamera(index) {
    const first = NodeMan.get("lookView", false);
    if (!first?.lookSystem) return first;
    return first.lookSystem.views.find(view => view.cameraID === cameraId("lookCamera", index));
}

export function videoForCamera(index = 1, mirror = false) {
    const number = cameraNode("lookCamera", index)?.videoIndex ?? index;
    if (mirror) {
        const linked = cameraNode("mirrorVideo", number);
        if (linked) return linked;
    }
    return cameraNode("video", number);
}

// Sky labels and other CPU projections can use a tagged copy of the render camera.
export function projectionIndex(camera) {
    const live = camera?._fisheyeProxyFor ?? camera?._panoramaProxyFor ?? camera;
    if (!live) return;
    return live._lookCameraIndex ?? (NodeMan?.get?.("lookCamera", false)?.camera === live ? 1 : undefined);
}
