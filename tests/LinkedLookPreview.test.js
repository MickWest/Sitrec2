/** @jest-environment jsdom */
import {installLookViews} from "../src/LookViews";
import {createLookCamera} from "../src/LookCamera";
import {NodeMan, guiMenus} from "../src/Globals";
import GUI from "../src/js/lil-gui.esm";
import "../src/lil-gui-extras";
import {CameraAircraft} from "../src/CameraAircraft";
import {CNodeCamera} from "../src/nodes/CNodeCamera";
import {extraCSS} from "../src/extra.css";
import {stripComments} from "../src/utils";

window.matchMedia ??= () => ({matches: false});

jest.mock("../src/Globals", () => ({
    ...jest.requireActual("../src/Globals"),
    NodeMan: {get: jest.fn()}, guiMenus: {}, markSitchDirty: jest.fn(), setRenderOne: jest.fn(),
}));
jest.mock("../src/ViewUIBarMenus", () => ({}));
jest.mock("../src/CameraFOVControls", () => ({updateCameraFOVControls: jest.fn()}));
jest.mock("../src/LookCamera", () => ({watchCameraSources: jest.fn(), createLookCamera: jest.fn()}));
jest.mock("../src/ViewTerrain", () => ({}));
jest.mock("../src/nodes/CNodeDisplaySkyOverlay", () => ({}));
jest.mock("../src/nodes/CNodeView3D", () => ({CNodeView3D: class {
    constructor(options) {
        this.id = options.id;
        this.controls = {};
        this.fastPhysicalPreview = true;
    }
    get camera() {return this.controls.camera;}
    addOrbitControls() {}
    renderCanvas() {this.drawnFast = this.fastPhysicalPreview;}
}}));

test("linked Look panes copy the fast IR preview setting at creation and on each draw", () => {
    const menu = {$children: {prepend() {}}};
    for (const method of ["add", "addFolder", "name", "listen", "onChange", "tooltip", "open"]) {
        menu[method] = () => menu;
    }
    guiMenus.view = guiMenus.camera = menu;
    const camera = {aspect: 1, updateProjectionMatrix() {}};
    const lookView = {id: "lookView", camera, controls: {}, renderMode: "physicalThermal", fastPhysicalPreview: false};
    const nodes = {lookView, mainView: {}, lookCamera: {id: "lookCamera", cameraIndex: 1, camera}, fixedCameraPosition: {}};
    NodeMan.get.mockImplementation(id => nodes[id]);
    installLookViews({});
    const second = lookView.lookSystem.addView();
    expect(second.renderMode).toBe("physicalThermal");
    expect(second.fastPhysicalPreview).toBe(false);

    lookView.fastPhysicalPreview = true;
    second.renderCanvas(1);
    expect(second.drawnFast).toBe(true);
    lookView.fastPhysicalPreview = false;
    second.renderCanvas(2);
    expect(second.drawnFast).toBe(false);

    second.linkDisplay = false;
    lookView.fastPhysicalPreview = true;
    second.renderCanvas(3);
    expect(second.drawnFast).toBe(false);
});

test("a detached offset folder stays in place and edits only the selected camera", () => {
    const style = document.createElement("style");
    style.textContent = stripComments(extraCSS);
    const container = document.createElement("div");
    document.body.append(container);
    try {
        const menu = guiMenus.camera = new GUI({container});
        // Sitrec installs its overrides after lil-gui injects its stylesheet.
        document.head.append(style);
        guiMenus.view = new GUI({container});
        for (const key of ["cameraLocation", "cameraHeading", "cameraFOV", "cameraTweaks"]) {
            guiMenus[key] = menu.addFolder(key);
        }
        const makeCamera = index => {
            const camera = {id: index === 1 ? "lookCamera" : "lookCamera" + index, cameraIndex: index,
                camera: {}, positionOffsetX: 0, positionOffsetY: 0, positionOffsetZ: 0,
                changeUnits: CNodeCamera.prototype.changeUnits};
            camera.aircraft = new CameraAircraft(camera);
            camera.aircraft.change = jest.fn();
            CNodeCamera.prototype.addPositionOffsetGUI.call(camera);
            return camera;
        };
        const lookView = {id: "lookView", controls: {}};
        const nodes = {lookView, mainView: {}, lookCamera: makeCamera(1), fixedCameraPosition: {}};
        NodeMan.get.mockImplementation(id => nodes[id]);
        createLookCamera.mockImplementation(makeCamera);
        installLookViews({});
        const system = lookView.lookSystem;
        const first = nodes.lookCamera.aircraft;
        const second = system.addCamera().aircraft;
        expect(first.folder).toBe(second.folder);
        const floating = first.folder.open();
        // Tearing out a folder moves it outside the original lil-gui root.
        container.append(floating.domElement);
        floating.domElement.classList.add("root");
        const visible = () => [first, second].filter(a => getComputedStyle(a.controlGroup).display !== "none");
        expect(visible()).toEqual([second]);
        expect(floating.$title.dataset.cameraLabel).toBe("Camera 2");
        system.selector.setValue("lookCamera");
        expect(visible()).toEqual([first]);
        expect(floating.domElement.parentElement).toBe(container);
        expect(getComputedStyle(floating.domElement).display).not.toBe("none");
        expect(floating.$title.dataset.cameraLabel).toBe("Camera 1");
        expect(floating.$title.innerHTML).toBe("Camera Position Offset");
        const select = visible()[0].controlGroup.querySelector("select");
        select.value = "Cockpit view";
        select.dispatchEvent(new Event("change", {bubbles: true}));
        expect(first.change).toHaveBeenCalledWith({mode: "cockpit"});
        expect(second.change).not.toHaveBeenCalled();
        system.selector.setValue("lookCamera2");
        // A late update to the first aircraft must stay with its own controls.
        first.object = {modelOrGeometry: "model", currentModel: {file: "unknown.glb"}};
        first.buildDetails();
        expect(first.details[0].domElement.parentElement).toBe(first.controlGroup);
        expect(visible()).toEqual([second]);
        expect(second.controlGroup.contains(second.camera.positionOffsetControllers[0].domElement)).toBe(true);
    } finally {
        container.remove();
        style.remove();
    }
});
