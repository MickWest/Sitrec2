// Lazily loaded adapter between the selected Sitrec camera and local terrain search.
import {Vector3} from "three";
import {cameraNode} from "../CameraContext";
import {ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {par} from "../par";
import {lookViewLens} from "./SkylineLookLens";
import {currentFrame, writeCameraMatch} from "./SkylineMatchTool";
import {defaultTerrainOptions, TerrainMatchSession} from "./TerrainMatchSession";
import {encodeTerrainFrame, terrainCameraMatch} from "./TerrainCamera";

export function createTerrainSession(node) {
    const index = node.cameraIndex;
    const fit = () => cameraNode("fitCameraPoints", index);
    return new TerrainMatchSession({
        capture() {
            const now = currentFrame(node);
            if (now.error) throw new Error(now.error + ". Drop a photo into Sitrec or pause on a decoded frame.");
            const {view, frame, image} = now;
            const video = view.videoData;
            // Codecs can substitute a nearby frame or a placeholder while decoding.
            const ready = video.isFrameCached ?? video.isFrameLoaded;
            if (ready && !ready.call(video, frame)) throw new Error("Wait for this exact frame to finish decoding.");
            if (lookViewLens(image.width, image.height, index)) {
                throw new Error("Match Terrain needs a rectilinear image. Turn off fisheye and panorama first.");
            }
            const state = fit()?.currentCameraState(Math.round(par.frame));
            if (!state) throw new Error("No look camera for this image");
            const lla = ECEFToLLAVD_radii(new Vector3(...state.position));
            const px = view.getFramePixels(image, frame, true);
            if (!px) throw new Error("Could not read the current image");
            return {
                ...encodeTerrainFrame(px), video, number: frame,
                rotation: video.effectiveRotation, speed: video.videoSpeed,
                stabilization: video.getStabilizationKey?.(),
                defaults: defaultTerrainOptions({lat: lla.x, lon: lla.y}),
            };
        },
        current(frame) {
            const view = node.overlayView;
            const time = Math.round(par.frame);
            return !!view?.videoData && view.videoData === frame.video && !view.outsideClip(time)
                && view.streamFrame(time) === frame.number
                && frame.video.effectiveRotation === frame.rotation && frame.video.videoSpeed === frame.speed
                && frame.video.getStabilizationKey?.() === frame.stabilization;
        },
        apply(row, frame) {
            if (node.running || cameraNode("lookCamera", index)?.freeLook) {
                throw new Error("Finish Match Skyline and turn off Free Look before applying a terrain match.");
            }
            const ptz = cameraNode("ptzAngles", index);
            if (ptz?.relative || ptz?.xOffset || ptz?.yOffset) {
                throw new Error("Turn off relative pointing and zero the camera angle offsets before applying.");
            }
            const match = terrainCameraMatch(row, frame);
            const result = writeCameraMatch(node, match, "Match Terrain");
            if (!result.ok) throw new Error(result.reason);
        },
    });
}
