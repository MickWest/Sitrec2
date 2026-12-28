import {Globals, NodeMan} from "./Globals";

// Use the calibration of the Look camera that supplies this LOS and is
// matched to this clip. Switching the selected pane or rendering a panorama
// in an unrelated view must never rotate a tracked point. As in Star Track,
// a matched Look lens describes the footage unless the user opts out.
export function videoTrackingLens(video, cameraLOSNode, useCameraLens = true) {
    const camera = cameraLOSNode?.in?.cameraNode;
    if (!useCameraLens || !camera) return null;
    const index = camera.cameraIndex ?? 1;
    const suffix = index > 1 ? index : "";
    const videoIndex = camera.videoIndex ?? index;
    if (camera.id !== "lookCamera" + suffix || video?.id !== "video" + (videoIndex > 1 ? videoIndex : "")) {
        return null;
    }
    const panoramic = index === 1 ? Globals.panoramic : NodeMan.get("PanoramicCamera" + suffix, false)?.settings;
    if (panoramic?.enabled) return {kind: "equirect", settings: panoramic};
    const fisheye = index === 1 ? Globals.fisheye : NodeMan.get("Fisheye" + suffix, false)?.settings;
    if (fisheye?.enabled) return {kind: "radial", settings: fisheye};
    return null;
}

// The lens settings are outside the LOS input graph. Invalidate cached
// tracks and size readouts when a linked calibration changes.
export function refreshTrackingLens(index, force = false) {
    if (Globals.deserializing || Globals.disposing || Globals.dontRecalculate) return;
    const manual = NodeMan?.get?.("trackingOverlay", false);
    if (!force && manual?.useCameraLens === false) return;
    const matches = node => (node?.in?.cameraLOSNode?.in?.cameraNode?.cameraIndex ?? 1) === index;
    if (manual?.keyframes?.length && matches(manual)) {
        manual.updateSizeSolution();
        manual.recalculateCascade();
    }
    const auto = NodeMan?.get?.("autoTrackLOS", false);
    if (auto?.hasTrackData?.() && matches(auto)) auto.recalculateCascade();
}
