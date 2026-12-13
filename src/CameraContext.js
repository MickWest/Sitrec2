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

// The Look view that shows a camera whose reference video is this video view.
// Overlays drawn on a video project through that view. With no camera selector
// it is Look 1. It is undefined when no Look view shows such a camera.
// A shown pane comes first: only a pane that is drawn makes the Video 1 ridgeline.
// Then the lowest camera number, so the order of the panes does not decide.
export function lookViewForVideo(video) {
    const first = NodeMan.get("lookView", false);
    const views = first?.lookSystem?.views;
    if (!views) return first;
    const number = video?.id === "video" ? 1 : Number(/^video(\d+)$/.exec(video?.id ?? "")?.[1]);
    const cameraOf = view => view.cameraNode?.cameraIndex ?? 1;
    const hidden = view => !(view.visible && view._effectivelyVisible !== false);
    const rank = view => (hidden(view) ? 1e6 : 0) + cameraOf(view);
    let best;
    for (const view of views) {
        if ((view.cameraNode?.videoIndex ?? cameraOf(view)) !== number) continue;
        if (!best || rank(view) < rank(best)) best = view;
    }
    return best;
}

export function videoForCamera(index = 1, mirror = false) {
    const number = cameraNode("lookCamera", index)?.videoIndex ?? index;
    if (mirror) {
        const linked = cameraNode("mirrorVideo", number);
        if (linked) return linked;
    }
    return cameraNode("video", number);
}

// With a real clip the project must continue to follow its frame clock,
// even when the video pane is hidden or the other camera is selected.
export function hasOnboardViewWithoutVideo() {
    const first = NodeMan.get("lookView", false);
    if (!first) return false;
    const views = first.lookSystem?.views ?? [first];
    if (!views.some(v => v.visible && v._effectivelyVisible !== false &&
        v.cameraNode?.aircraftView && !v.cameraNode.freeLook)) return false;
    for (const id of ["video", "video2"]) {
        const clip = NodeMan.get(id, false);
        if (clip?.videoData || clip?.videoLoadPending || clip?.pendingVideoRestore) return false;
    }
    return true;
}

// Sky labels and other CPU projections can use a tagged copy of the render camera.
export function projectionIndex(camera) {
    const live = camera?._fisheyeProxyFor ?? camera?._panoramaProxyFor ?? camera;
    if (!live) return;
    return live._lookCameraIndex ?? (NodeMan?.get?.("lookCamera", false)?.camera === live ? 1 : undefined);
}
