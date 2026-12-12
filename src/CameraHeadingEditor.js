import {guiMenus, NodeMan} from "./Globals";
import {CNodeControllerHeadingEditor} from "./nodes/CNodeControllerHeadingEditor";
import {setupCameraEditorMenu} from "./CameraEditorMenu";
import {cameraId, cameraNode} from "./CameraContext";

export function setupHeadingEditor(index = 1) {
    const source = cameraNode("CameraLOSController", index);
    const camera = cameraNode("lookCamera", index);
    const id = cameraId("headingEditor", index);
    if (!source || !camera || NodeMan.exists(id)) return;
    const editor = new CNodeControllerHeadingEditor({id, cameraIndex: index});
    camera.headingEditor = editor;
    camera.addControllerNode(editor);
    setupCameraEditorMenu(guiMenus.cameraHeading, editor, "Heading");
}
