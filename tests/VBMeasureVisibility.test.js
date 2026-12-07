/** @jest-environment jsdom */
import {PerspectiveCamera, Scene} from "three";
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import {NodeMan, setFileManager, setNodeMan, setSit, setUnits, setupGUIGlobals} from "../src/Globals";
import {setupScene} from "../src/LocalFrame";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {CameraMapControls} from "../src/js/CameraControls";
import {measurementUIVars, removeMeasurementUI, setupMeasurementUI} from "../src/nodes/CNodeLabels3D";
import {MASK_HELPERS, MASK_LOOK} from "../src/LayerMasks";
import {DebugArrows} from "../src/threeExt";

test("ordinary measurements and the placed V/B ruler can occupy opposite views or be hidden independently", () => {
    window.matchMedia ??= () => ({matches: false, addListener() {}, removeListener() {}});
    const folder = new GUI({container: document.body});
    setupGUIGlobals(folder, folder);
    setupScene(new Scene());
    setNodeMan(new CNodeManager());
    setSit({lat: 0, lon: 0, frames: 1});
    setFileManager({removeExportButton() {}});
    setUnits({withUnits: String});
    setupMeasurementUI();
    const controls = new CameraMapControls(new PerspectiveCamera(), document.createElement("canvas"), {id: "mainView"});
    try {
        NodeMan.get("globalMeasureA").setXYZ(6378500, 0, 0);
        NodeMan.get("globalMeasureB").setXYZ(6378200, 500, 0);
        controls.updateMeasureArrow();
        controls.refreshMeasureArrowVisuals();
        const ruler = NodeMan.get("globalMeasureArrow");
        const ordinary = NodeMan.get("MeasurementsGroupNode").group;
        const {controller, controllerLook, vbController, vbControllerLook, vbCircleControllerLook} = measurementUIVars;
        controllerLook.setValue(true);
        vbController.setValue(false);
        vbControllerLook.setValue(true);
        vbCircleControllerLook.setValue(true);
        controllerLook.setValue(false);
        ruler.update(0);
        expect(ordinary.layers.mask).toBe(MASK_HELPERS);
        expect(ruler.groupNode.group.layers.mask & ruler.layerMask).toBe(MASK_LOOK);
        controller.setValue(false);
        expect(ordinary.visible).toBe(false);
        expect(ruler.group.visible && ruler.group.parent.visible).toBe(true);
        for (const id of ["globalMeasureArrowstart", "globalMeasureArrowend", "globalMeasureDownA", "globalMeasureDownB"]) {
            expect(DebugArrows[id].parent).toBe(ruler.group);
            expect(DebugArrows[id].line.layers.mask).toBe(MASK_LOOK);
        }
        vbController.setValue(true);
        expect(ruler.circle.layers.mask).toBe(MASK_LOOK);
        vbControllerLook.setValue(false);
        vbController.setValue(false);
        controller.setValue(true);
        expect(ordinary.visible).toBe(true);
        expect(ruler.group.visible).toBe(false);
    } finally {
        controls.dispose();
        removeMeasurementUI();
        folder.destroy();
    }
});
