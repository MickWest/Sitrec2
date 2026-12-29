import {Vector3} from "three";
import {selectedCameraIndex, selectedCameraNode} from "./CameraContext";
import {bindControllerUndo} from "./ControllerUndo";
import {poseCameraMount} from "./ObjectCameraMount";
import {objectFocusTrack, sameFocusTrack} from "./CameraFocusUI";
import {cameraOffsetsFromDisplacement} from "./CameraPositionOffset";
import {prepareObjectForPick} from "./ContextObjectPicking";
import {EventManager} from "./CEventManager";
import {NodeMan, setRenderOne} from "./Globals";
import {par} from "./par";
import {undoManager} from "./UndoManager";

function ready(object) {
    return object.modelOrGeometry === "model" && object.cameraMount && object.installedModel === object.currentModel;
}

function followsCamera(object) {
    return object.followCamera ?? object.cameraMount?.followByDefault ?? false;
}

// Called after applying this view's final object transform. Following only
// changes the display model. It never writes to the camera or track.
export function updateObjectCamera(object) {
    const mount = object.cameraMount;
    if (!mount?.aim) return;
    if (followsCamera(object)) poseCameraMount(mount, selectedCameraNode("lookCamera")?.camera);
    else if (mount.posed) poseCameraMount(mount, null);
}

export function syncObjectCameraControls(object) {
    if (!ready(object)) {
        object.cameraOffsetButton?.hide();
        object.followCameraControl?.hide();
        return;
    }
    if (!object.cameraOffsetButton) {
        const {id} = object;
        const actions = {
            applyCameraOffset: () => applyCameraOffset(object),
            get followCamera() {return followsCamera(object);},
            set followCamera(value) {object.followCamera = value;},
        };
        object.followCameraControl = object.gui.add(actions, "followCamera").name("Follow Camera").listen()
            .tooltip("Aim the person’s phone or the vehicle’s camera with the selected Look camera.")
            .onChange(() => setRenderOne(true))
            .moveAfter("Follow Camera Here");
        bindControllerUndo(object.followCameraControl, () => actions.followCamera, value => {
            NodeMan.get(id).followCamera = value;
            setRenderOne(true);
        });
        object.cameraOffsetButton = object.gui.add(actions, "applyCameraOffset")
            .tooltip("Use the lens or gimbal position as the selected camera's offset. Keep its heading, tilt and zoom.")
            .moveAfter("Follow Camera Here");
        object.onLookCameraSelected = index => {
            object.cameraOffsetButton.name("Apply Camera Offset to Camera " + index);
        };
        EventManager.addEventListener("lookCameraSelected", object.onLookCameraSelected);
    }
    object.onLookCameraSelected(selectedCameraIndex());
    object.cameraOffsetButton.show();
    object.followCameraControl.show(!!object.cameraMount.aim);
}

export function applyCameraOffset(object) {
    const camera = selectedCameraNode("lookCamera");
    const track = camera?.getPositionTrack();
    if (!track || !ready(object)) return;

    // Use the Look transform, including model and instance rotations, even
    // if Main drew last with an exaggerated object scale.
    const restore = prepareObjectForPick(object, {id: "lookView"});
    const delta = new Vector3();
    try {
        object.cameraMount.anchor.getWorldPosition(delta);
        // Include any lift from the track to the operator's feet. Onboard
        // cameras already account for ground clearance. For another track
        // copy just the offset, never the distance between the tracks.
        const origin = !camera.aircraftView && sameFocusTrack(objectFocusTrack(object), track)
            ? track.p(par.frame) : object.group.getWorldPosition(new Vector3());
        delta.sub(origin);
    } finally {
        restore?.();
    }

    const after = cameraOffsetsFromDisplacement(delta, track, par.frame, camera.aircraftView ? camera._aircraftBasis : null);
    const before = Object.fromEntries(Object.keys(after).map(key => [key, camera[key]]));
    const id = camera.id;
    const apply = offsets => {
        const target = NodeMan.get(id);
        Object.assign(target, offsets);
        target.recalculateCascade();
        setRenderOne(true);
    };
    apply(after);
    undoManager.recordState("Apply camera position offset", before, after, apply);
}
