/** @jest-environment jsdom */
import {installLookViews} from "../src/LookViews";
import {videoTrackingLens} from "../src/VideoTrackingLens";
import {ViewMan} from "../src/CViewManager";
import {createLookCamera} from "../src/LookCamera";
import {Globals, NodeMan, guiMenus} from "../src/Globals";
import {CGuiMenuBar} from "../src/lil-gui-extras";
import {getRightSidebarMenuIndex, hideRightSidebar} from "../src/PageStructure";
import {CameraAircraft} from "../src/CameraAircraft";
import {CNodeCamera} from "../src/nodes/CNodeCamera";
import {CNodeCameraState} from "../src/nodes/CNodeCameraState";
import {Group, Vector3} from "three";
import {syncObjectCameraControls, updateObjectCamera} from "../src/ObjectCameraControls";
import {EventManager} from "../src/CEventManager";
import {undoManager} from "../src/UndoManager";
import {extraCSS} from "../src/extra.css";
import {stripComments} from "../src/utils";

window.matchMedia ??= () => ({matches: false});
global.ResizeObserver ??= class { observe() {} disconnect() {} };

jest.mock("stats.js", () => jest.fn());
jest.mock("../src/Globals", () => ({
    ...jest.requireActual("../src/Globals"),
    NodeMan: {get: jest.fn(), add: jest.fn()}, guiMenus: {}, Sit: {lat: 0, lon: 0},
    markSitchDirty: jest.fn(), setRenderOne: jest.fn(),
}));
jest.mock("../src/ViewUIBarMenus", () => ({viewMenuKey: (id, slot) => `view:${id}:${slot}`}));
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

describe("Camera submenus", () => {
    let bar, style, system, primary, nodes;

    beforeEach(() => {
        bar = Globals.menuBar = new CGuiMenuBar();
        const menu = guiMenus.camera = bar.addFolder("Camera");
        // Sitrec installs its overrides after lil-gui injects its stylesheet.
        style = document.createElement("style");
        style.textContent = stripComments(extraCSS);
        document.head.append(style);
        guiMenus.view = bar.addFolder("View");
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
            camera.editor = guiMenus.cameraHeading.addFolder("Heading Editor").close();
            camera.enabled = false;
            camera.editor.add(camera, "enabled").asFolderToggle();
            camera.data = new CNodeCameraState({id: "cameraState" + index});
            return camera;
        };
        const lookView = {id: "lookView", controls: {}};
        nodes = {lookView, mainView: {}, lookCamera: makeCamera(1), fixedCameraPosition: {}};
        NodeMan.get.mockImplementation(id => nodes[id]);
        createLookCamera.mockImplementation(makeCamera);
        installLookViews({});
        system = lookView.lookSystem;
        primary = nodes.lookCamera;
    });

    afterEach(() => {
        bar.destroy();
        hideRightSidebar();
        style.remove();
    });

    test("the mirrored lens button follows camera selection and undo stays with the camera edited", () => {
        const folder = bar.addFolder("Camera Object");
        folder.add({follow: false}, "follow").name("Follow Camera Here");
        const group = new Group(), phone = new Group(), lens = new Group();
        group.add(phone);
        phone.add(lens);
        phone.name = "Phone";
        lens.name = "Lens";
        phone.position.set(0.01, 1.7, 0.4);
        lens.position.set(0.01, 0.05, 0.01);
        const aim = jest.fn();
        const model = {};
        const sourceTrack = {frames: 1, p: () => new Vector3(6378137, 0, 0)};
        group.position.set(6378137.1, 0, 0);
        group.up.set(1, 0, 0);
        group.lookAt(6378137.1, 0, 1);
        const object = nodes.cameraObject = {id: "cameraObject", gui: folder, group, modelOrGeometry: "model", installedModel: model, currentModel: model,
            inputs: {track: sourceTrack}, cameraMount: {anchor: lens, aim}, baseScale: 1, _viewScale: 1};
        syncObjectCameraControls(object);
        const panel = bar.createStandaloneMenu("Camera Object", 0, 0, false, false, "object");
        panel.mirrorFolderFrom(folder);
        const button = panel.controllers.find(row => row.property === "applyCameraOffset");
        const follow = panel.controllers.find(row => row.property === "followCamera");
        try {
            expect(button._name).toBe("Apply Camera Offset to Camera 1");
            const second = nodes.lookCamera2 = system.addCamera();
            Object.assign(second, {getPositionTrack: () => sourceTrack, recalculateCascade: jest.fn(),
                positionOffsetY: 3, ptz: {az: 30, el: 15, fov: 60}});
            expect(button._name).toBe("Apply Camera Offset to Camera 2");
            button.$button.click();
            expect(second.positionOffsetX).toBeCloseTo(-0.02);
            expect(second.positionOffsetY).toBeCloseTo(1.85);
            expect(second.positionOffsetZ).toBeCloseTo(0.41);
            expect(second.ptz).toEqual({az: 30, el: 15, fov: 60});
            expect(primary.positionOffsetY).toBe(0);
            system.selected = primary.id;
            system.showCamera();
            expect(button._name).toBe("Apply Camera Offset to Camera 1");
            expect(undoManager.undo()).toBe(true);
            expect(second.positionOffsetY).toBe(3);
            expect(undoManager.redo()).toBe(true);
            expect(second.positionOffsetY).toBeCloseTo(1.85);
            expect(second.recalculateCascade).toHaveBeenCalledTimes(3);
            expect(follow.getValue()).toBe(false);
            follow.$input.click();
            updateObjectCamera(object);
            expect(aim).toHaveBeenCalledWith(primary.camera);
            system.selected = second.id;
            system.showCamera();
            updateObjectCamera(object);
            expect(aim).toHaveBeenLastCalledWith(second.camera);
            expect(undoManager.undo()).toBe(true);
            updateObjectCamera(object);
            expect(aim).toHaveBeenLastCalledWith(null);
            expect(undoManager.redo()).toBe(true);
            expect(follow.getValue()).toBe(true);
            object.currentModel = {};
            syncObjectCameraControls(object);
            expect(button._hidden).toBe(true);
            expect(follow._hidden).toBe(true);
        } finally {
            EventManager.removeEventListener("lookCameraSelected", object.onLookCameraSelected);
            panel.destroy();
            undoManager.clear();
        }
    });

    test("relinking equal-size videos refreshes cached size and both tracks with the new lens", () => {
        nodes.video = {id: "video", originalVideoWidth: 1000, originalVideoHeight: 1000};
        nodes.video2 = {...nodes.video, id: "video2"};
        const cameraLOSNode = {in: {cameraNode: primary}};
        const lens = () => videoTrackingLens(nodes.video, cameraLOSNode)?.kind ?? "pinhole";
        const manual = nodes.trackingOverlay = {in: {cameraLOSNode}, keyframes: [{frame: 0}],
            updateSizeSolution: jest.fn(lens), recalculateCascade: jest.fn(lens)};
        const auto = nodes.autoTrackLOS = {in: {cameraLOSNode}, hasTrackData: () => true,
            recalculateCascade: jest.fn(lens)};
        Globals.fisheye = {enabled: true};
        try {
            expect(lens()).toBe("radial");
            system.referenceVideo = 2;
            system.referenceVideo = 2; // unchanged
            system.referenceVideo = 1;
            for (const refresh of [manual.updateSizeSolution, manual.recalculateCascade, auto.recalculateCascade]) {
                expect(refresh.mock.results.map(r => r.value)).toEqual(["pinhole", "radial"]);
            }
        } finally {
            delete Globals.fisheye;
        }
    });

    test("a checked camera panel follows its camera and hides while no pane shows it", () => {
        const first = Object.assign(nodes.lookView, {visible: true, in: {}});
        const panel = nodes.MQ9UI2 = {
            visible: true, in: {relativeTo: first}, showHideController: {tooltip: jest.fn(), shareAs: jest.fn()},
            removeInput(key) { delete this.in[key]; },
            addInput(key, host) { this.in[key] = host; },
            updateWH: jest.fn(),
        };
        const isShown = () => {
            panel._evComputed = false;
            return ViewMan._computeEV(panel);
        };
        const camera = system.addCamera();
        expect(isShown()).toBe(false);
        const second = {id: "lookView2", controls: {}, visible: true, in: {}};
        system.views.push(second);
        system.bind(second, camera.id);
        expect(isShown()).toBe(true);
        expect(panel.in.relativeTo).toBe(second);
        expect(panel.showHideController.shareAs).toHaveBeenLastCalledWith("view:lookView2:MQ9UI");
        expect(panel.showHideController.tooltip).toHaveBeenLastCalledWith(expect.stringContaining("Look 2"));
        system.bind(second, primary.id);
        expect(isShown()).toBe(false);
        expect(panel.visible).toBe(true);
        system.bind(first, camera.id);
        expect(isShown()).toBe(true);
        expect(panel.in.relativeTo).toBe(first);
        expect(panel.showHideController.shareAs).toHaveBeenLastCalledWith("view:lookView:MQ9UI");
        expect(panel.showHideController.tooltip).toHaveBeenLastCalledWith(expect.stringContaining("Look 1"));
    });

    test("a new TS defaults once on each matching camera and a re-sync respects manual changes", () => {
        const second = system.addCamera();
        nodes.MQ9UI = {setVisible: jest.fn()};
        nodes.MQ9UI2 = {setVisible: jest.fn()};
        const entry = {};
        system.transportImported("video", entry);
        expect(nodes.MQ9UI.setVisible).toHaveBeenCalledWith(true);
        expect(nodes.MQ9UI2.setVisible).not.toHaveBeenCalled();
        system.applyTransportDefault(second, entry);
        expect(nodes.MQ9UI2.setVisible).toHaveBeenCalledWith(true);
        system.applyTransportDefault(second, entry);
        system.applyTransportDefault(primary, entry);
        system.applyTransportDefault(primary, {}); // restored entry
        expect(nodes.MQ9UI.setVisible).toHaveBeenCalledTimes(1);
        expect(nodes.MQ9UI2.setVisible).toHaveBeenCalledTimes(1);
    });

    test("a floating offset panel stays in place and edits only the selected camera", () => {
        const first = primary.aircraft;
        const panel = bar._detachFolder(first.folder, {x: 75, y: 100});
        const second = system.addCamera().aircraft;
        expect(panel.childElementCount).toBe(1);
        expect(panel.firstElementChild).toBe(second.folder.domElement);
        expect(second.folder.$title.dataset.cameraLabel).toBe("Camera 2");
        system.selector.setValue("lookCamera");
        expect(panel.firstElementChild).toBe(first.folder.domElement);
        expect(getComputedStyle(first.folder.domElement).display).not.toBe("none");
        expect(getComputedStyle(second.folder.domElement).display).toBe("none");
        expect(first.folder.$title.dataset.cameraLabel).toBe("Camera 1");
        expect(first.folder.$title.innerHTML).toBe("Camera Position Offset");
        const select = panel.querySelector("select");
        select.value = "Cockpit view";
        select.dispatchEvent(new Event("change", {bubbles: true}));
        expect(first.change).toHaveBeenCalledWith({mode: "cockpit"});
        expect(second.change).not.toHaveBeenCalled();
        system.selector.setValue("lookCamera2");
        // A late update to the first aircraft must stay with its own controls.
        first.object = {modelOrGeometry: "model", currentModel: {file: "unknown.glb"}};
        first.buildDetails();
        expect(first.details[0].domElement.parentElement).toBe(first.folder.$children);
        expect(panel.contains(first.details[0].domElement)).toBe(false);
        expect(panel.contains(second.camera.positionOffsetControllers[0].domElement)).toBe(true);
        bar.restoreFolderToParent(second.folder);
        expect(second.folder.domElement.parentElement).toBe(guiMenus.cameraTweaks.$children);
    });

    test("a docked editor keeps its place and its title checkbox follows the selected camera", () => {
        const second = system.addCamera();
        const panel = bar._detachFolder(second.editor);
        // Docking fires a resize. jsdom's zero-sized title reads as off screen.
        second.editor.$title.getBoundingClientRect = () => new DOMRect(100, 100, 200, 24);
        bar.dockToSidebar(second.editor, "right");
        const slot = getRightSidebarMenuIndex(second.editor);
        expect(slot).toBeGreaterThanOrEqual(0);
        const third = system.addCamera();
        system.selector.setValue(primary.id);
        expect(getRightSidebarMenuIndex(primary.editor)).toBe(slot);
        expect(getRightSidebarMenuIndex(second.editor)).toBe(-1);
        panel.querySelector(".lil-folder-toggle").click();
        expect([primary.enabled, second.enabled, third.enabled]).toEqual([true, false, false]);
        system.selector.setValue(third.id);
        expect(panel.querySelector(".lil-folder-toggle").checked).toBe(false);
        expect(getRightSidebarMenuIndex(third.editor)).toBe(slot);
        bar.restoreFolderToParent(third.editor);
        expect(getRightSidebarMenuIndex(third.editor)).toBe(-1);
        expect(third.editor.domElement.parentElement).toBe(guiMenus.cameraHeading.$children);
    });

    test("one layout per title is saved and restored, including nested detached folders", () => {
        const second = system.addCamera();
        second.editor.open();
        system.selector.setValue(primary.id);
        expect(primary.editor._closed).toBe(false);
        const heading = guiMenus.cameraHeading;
        bar._detachFolder(heading, {x: 50, y: 80});
        bar._detachFolder(primary.editor, {x: 300, y: 120});
        const saved = bar.modSerialize();
        system.selector.setValue(second.id);
        bar.modDeserialize(saved);
        expect(bar.detachedFolders.size).toBe(2);
        expect(heading.$title.dataset.cameraLabel).toBe("Camera 2");
        expect(heading._detachedContainer.style.left).toBe("50px");
        expect(second.editor._detachedContainer.style.left).toBe("300px");
        expect(primary.editor._detachedContainer).toBeUndefined();
        system.selector.setValue(primary.id);
        expect(heading.$title.dataset.cameraLabel).toBe("Camera 1");
        expect(primary.editor._detachedContainer.style.top).toBe("120px");
        bar.restoreFolderToParent(primary.editor);
        expect(heading.domElement.contains(primary.editor.domElement)).toBe(true);
    });

    test("a camera without data keeps the floating panel but exposes no stale controls", () => {
        const second = system.addCamera();
        const data = second.data.guiFolder;
        const empty = primary.data.guiFolder;
        second.data.setTable({rows: [{frame: 0, mode: "IR", band: "IR"}]});
        const panel = bar._detachFolder(data);
        system.selector.setValue(primary.id);
        expect(panel.contains(empty.$title)).toBe(true);
        expect(empty.domElement.classList.contains("root")).toBe(true);
        expect(empty.domElement.dataset.emptyMessage).toBe("No data loaded for this camera.");
        expect(getComputedStyle(empty.$children).display).toBe("none");
        system.selector.setValue(second.id);
        expect(panel.contains(data.$children)).toBe(true);
        expect(getComputedStyle(data.$children).display).not.toBe("none");
        second.data.clear();
        expect(getComputedStyle(data.$children).display).toBe("none");
        bar.restoreFolderToParent(data);
        expect(getComputedStyle(data.domElement).display).toBe("none");
    });
});
