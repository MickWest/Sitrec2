/** @jest-environment jsdom */
import {installLookViews} from "../src/LookViews";
import {NodeMan, guiMenus} from "../src/Globals";

jest.mock("../src/Globals", () => ({
    NodeMan: {get: jest.fn()}, guiMenus: {}, markSitchDirty: jest.fn(), setRenderOne: jest.fn(),
}));
jest.mock("../src/ViewUIBarMenus", () => ({}));
jest.mock("../src/CameraFOVControls", () => ({}));
jest.mock("../src/LookCamera", () => ({watchCameraSources: jest.fn()}));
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
