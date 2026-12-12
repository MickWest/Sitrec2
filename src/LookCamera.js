import {setupFisheye} from "./FisheyeProjection";
import {setupPanoramicCamera} from "./PanoramicCamera";
import {NodeMan, Sit} from "./Globals";
import {cameraId, cameraNode, videoForCamera} from "./CameraContext";
import {MASK_LOOKRENDER} from "./LayerMasks";
import {ECEFToLLAVD_radii} from "./LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "./EGM96Geoid";
import {CNodeCameraState} from "./nodes/CNodeCameraState";
import {CNodeFitCameraPoints} from "./nodes/CNodeFitCameraPoints";
import {CNodeMatchSkyline} from "./nodes/CNodeMatchSkyline";
import {CNodeMQ9UI} from "./nodes/CNodeMQ9UI";
import {CNodeCamera} from "./nodes/CNodeCamera";
import {CNodeControllerCustomAzEl, CNodeControllerPTZUI} from "./nodes/CNodeControllerPTZUI";
import {CNodeControllerObjectTilt} from "./nodes/CNodeControllerObjectTilt";
import {CNodeControllerFOV, CNodeControllerMatrix, CNodeControllerTrackPosition,
    CNodeControllerTrackToTrack} from "./nodes/CNodeControllerVarious";
import {CNodeFOVSwitch} from "./nodes/CNodeFOVSwitch";
import {CNodePositionLLA} from "./nodes/CNodePositionLLA";
import {CNodeJetTrack} from "./nodes/CNodeJetTrack";
import {CNodeGUIFlag, CNodeGUIValue} from "./nodes/CNodeGUIValue";
import {CNodeSmoothedPositionTrack} from "./nodes/CNodeSmoothedPositionTrack";
import {CNodeSwitch} from "./nodes/CNodeSwitch";
import {par} from "./par";
import {CNodeGUIColor} from "./nodes/CNodeGUIColor";
import {CNodeDisplayCameraFrustum} from "./nodes/CNodeDisplayCameraFrustum";

// Dynamic cameras use the custom sitch's control definitions, with their own
// source switches. Imported data can be shared, controller enable flags cannot.
export function createLookCamera(index, source, setup, saved) {
    const id = name => cameraId(name, index);
    const camera = new CNodeCamera({id: id("lookCamera"), cameraIndex: index,
        ...source.captureCameraPose(), fov: source.camera.fov, aspect: 1,
        near: source.camera.near, far: source.camera.far, layers: MASK_LOOKRENDER});
    camera.videoIndex = saved?.videoIndex ?? (index === 2 ? 2 : source.videoIndex ?? 1);
    const {x: lat, y: lon, z: hae} = ECEFToLLAVD_radii(source.camera.position);
    // Older multi-look saves predate the numbered graph nodes. Seed the graph
    // from their inline pose, then the normal mods pass restores all new saves.
    const location = saved?.location;
    const fixed = new CNodePositionLLA({...Sit.fixedCameraPosition,
        id: id("fixedCameraPosition"), guiIDPrefix: id("lookCamera"),
        LLA: [location?.lat ?? lat, location?.lon ?? lon, location?.altitude ?? (hae - meanSeaLevelOffset(lat, lon))]});
    fixed.cameraIndex = index;
    new CNodeJetTrack({...Sit.flightSimCameraPosition, id: id("flightSimCameraPosition"), origin: fixed,
        legLength: "legLength", transitionTime: "transitionTime", climbRate: "climbRate"});
    const position = new CNodeSwitch({...Sit.cameraTrackSwitch, id: id("cameraTrackSwitch"),
        labels: {...Sit.cameraTrackSwitch.labels}, default: "fixedCamera",
        inputs: {fixedCamera: fixed, flightSimCamera: id("flightSimCameraPosition")}});
    const track = new CNodeSmoothedPositionTrack({id: id("cameraTrackSwitchSmooth"), source: position, method: "none"});
    track.method = "savgol";
    setup.upgradeCameraSmoothingControls(index);

    const fov = saved?.ptz?.fov ?? source.camera.fov;
    const manual = new CNodeGUIValue({...Sit.fovUI, id: id("fovUI"), value: fov});
    const lens = new CNodeFOVSwitch({...Sit.fovSwitch, id: id("fovSwitch"), default: "userFOV",
        labels: {...Sit.fovSwitch.labels}, inputs: {userFOV: manual}});
    camera.addControllerNode(new CNodeControllerFOV({id: id("fovController"), source: lens}));
    camera.addControllerNode(new CNodeControllerTrackPosition({id: id("trackPositionController"), sourceTrack: track}));
    camera.addControllerNode(new CNodeControllerObjectTilt({id: id("orientCameraController"), track}));
    const ptz = new CNodeControllerPTZUI({...Sit.ptzAngles, id: id("ptzAngles"), cameraIndex: index,
        gui: "cameraHeading", showGUI: true, fov});
    camera.ptz = ptz;
    camera.addControllerNode(ptz);
    const target = new CNodeControllerTrackToTrack({id: id("trackToTrackController"),
        sourceTrack: track, targetTrack: "targetTrackSwitchSmooth", roll: ptz});
    camera.addControllerNode(target);
    const heading = new CNodeSwitch({...Sit.CameraLOSController, id: id("CameraLOSController"),
        default: "Manual", inputs: {Manual: ptz, "To Target": target}});

    const video = videoForCamera(index);
    if (video) {
        new CNodeFitCameraPoints({id: id("fitCameraPoints"), cameraIndex: index, overlayView: video});
        new CNodeMatchSkyline({id: id("matchSkyline"), cameraIndex: index, overlayView: video});
    }
    new CNodeCameraState({id: id("cameraState")});
    if (NodeMan.exists("MQ9UI")) {
        new CNodeMQ9UI({...Sit.MQ9UI, id: id("MQ9UI"), camera: camera.id, relativeTo: "lookView",
            menuName: `MQ9 (Camera ${index})`, visible: false, passThrough: true});
    }

    setup.setupCameraHeading(index);
    setup.setupCameraSourceSync(index);
    if (NodeMan.exists("renderCameraTrackTraverse")) {
        new CNodeGUIFlag({id: id("renderCameraTrackTraverse"), value: false,
            desc: "Render Camera Use Traverse Track", gui: "cameraHeading",
            tooltip: "Aim this camera's Look views at the traverse solution during rendering."});
    }
    setup.setupFOVEditor(index);
    setupFisheye(index);
    setupPanoramicCamera(index);
    setup.setupCameraMXRoll(index);
    setup.setupCameraOrbit(index);
    if (NodeMan.exists("lookCamera_Frustum")) {
        const color = new CNodeGUIColor({...Sit.frustumColor, id: id("frustumColor"),
            value: ["#ffb84d", "#bc8cff", "#85e89d"][(index - 2) % 3], gui: "contents"});
        const frustum = new CNodeDisplayCameraFrustum({...Sit.DisplayCameraFrustum,
            id: camera.id + "_Frustum", camera: camera.id, color});
        // The first multi-camera saves stored this directly on the camera.
        frustum.matchVideoAspect = Sit.mods?.[camera.id]?.matchVideoAspect ?? false;
    }

    if (saved?.ptz) {
        for (const key of ["az", "el", "roll", "satellite", "rotation"]) {
            if (typeof saved.ptz[key] === typeof ptz[key]) ptz[key] = saved.ptz[key];
        }
    } else {
        ptz.syncFromCamera(source.camera, false, source.camera.quaternion);
        // Don't display near-zero conversion noise as a truncated exponent.
        for (const key of ["az", "el", "roll"]) if (Math.abs(ptz[key]) < 1e-7) ptz[key] = 0;
    }
    for (const name of sharedCameraSources) {
        const primary = NodeMan.get(name, false);
        if (!primary) continue;
        for (const option of Object.keys(primary.inputs)) syncCameraOption(camera, primary, option);
    }
    if (location?.track) {
        const key = Object.keys(position.inputs).find(k => position.inputs[k].id === location.track);
        if (key) position.selectOption(key);
        if (location.offset) camera.positionOffsetY = location.offset;
    }
    const aimTarget = saved?.aim ?? location?.aim;
    if (aimTarget && NodeMan.exists(aimTarget)) {
        const aim = new CNodeControllerTrackToTrack({id: id("aimController"),
            sourceTrack: track, targetTrack: aimTarget, roll: ptz});
        camera.addControllerNode(aim);
        heading.addOption(aimTarget, aim);
        heading.selectOption(aimTarget);
        camera.aimTarget = aimTarget;
    }
    // Gate every absolute heading controller before the first camera update.
    // The primary graph gets this pass during setup, dynamic graphs arrive later.
    heading.recalculate();
    position.recalculate();
    lens.recalculate();
    camera.update(par.frame);
    return camera;
}

const sharedCameraSources = ["cameraTrackSwitch", "orbitTargetSwitch", "fovSwitch", "CameraLOSController"];

// Keep options current even when a track arrives after the saved camera choices,
// or while another camera's menu is open. Each switch retains its own selection.
export function watchCameraSources(cameras) {
    for (const name of sharedCameraSources) {
        const primary = NodeMan.get(name, false);
        if (!primary) continue;
        primary.onOptionChanged = (option, replacing) => {
            for (const camera of cameras.slice(1)) syncCameraOption(camera, primary, option, replacing);
        };
    }
}

function syncCameraOption(camera, primary, option, replacing = false) {
    const index = camera.cameraIndex;
    const local = cameraNode(primary.id, index);
    if (!local || option === "fitPoints" || option === "Fit Points") return;
    const source = primary.inputs[option];
    const existing = local.inputs[option];
    if (!source) {
        if (!existing) return;
        local.removeOption(option, replacing);
        if (existing.isController && existing.importedCameraSource) {
            NodeMan.unlinkDisposeRemove(existing.id);
        }
        return;
    }
    const label = primary.guiLabels?.[option];
    if (existing) {
        if (existing === source || existing.importedCameraSource === source) local.setOptionLabel(option, label);
        return;
    }
    let node = source;
    if (primary.id === "CameraLOSController") {
        const id = camera.id + "_" + source.id;
        if (source instanceof CNodeControllerMatrix) {
            node = new CNodeControllerMatrix({id, source: source.in.source});
        } else if (source instanceof CNodeControllerCustomAzEl) {
            node = new CNodeControllerCustomAzEl({id, angleData: source, fallback: camera.ptz.id});
        } else return;
        node.importedCameraSource = source;
        camera.addControllerNode(node);
        camera.moveControllerToEnd(cameraId("trackingWobbleController", index));
    } else if (source.isController) return;
    local.addOption(option, node, label);
    local.recalculate();
}
