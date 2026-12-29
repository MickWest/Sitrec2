import {PerspectiveCamera, Vector2, Vector3} from "three";
import {CameraMapControls} from "../src/js/CameraControls";
import {CNodeControllerPTZUI} from "../src/nodes/CNodeControllerPTZUI";
import {NodeMan} from "../src/Globals";
import {fitViewSyncPan} from "../src/FitViewSync";
import {flushCameraInputUpdates} from "../src/CameraInputUpdates";

jest.mock("../src/Globals", () => ({Globals: {}, Sit: {}, NodeMan: {get: jest.fn(), exists: jest.fn()}, setRenderOne: jest.fn()}));
jest.mock("../src/nodes/CNodeControllerPTZUI", () => ({CNodeControllerPTZUI: class {}}));
jest.mock("../src/threeExt", () => ({}));
jest.mock("../src/LLA-ECEF-ENU", () => ({}));
jest.mock("../src/EGM96Geoid", () => ({}));
jest.mock("../src/SphericalMath", () => ({getLocalUpVector: () => new (require("three").Vector3)(0, 0, 1)}));
jest.mock("../src/mouseMoveView", () => ({}));
jest.mock("../src/KeyBoardHandler", () => ({isKeyHeld: () => false}));
jest.mock("../src/configUtils", () => ({isLocal: false}));
jest.mock("../src/ViewUtils", () => ({
    mouseToView: (v, x, y) => [x, y],
    viewToNDC: (v, x, y) => ({x: x / 100 - 1, y: 1 - y / 100}),
    withDisplayedCamera: (v, fn) => fn(v.camera),
    setRaycasterFromCamera: (caster, ndc, camera) => caster.setFromCamera(ndc, camera),
}));
jest.mock("../src/raycastGround", () => ({}));
jest.mock("../src/nodes/CNodeLabels3D", () => ({}));
jest.mock("../src/nodes/CNodePositionLLA", () => ({}));
jest.mock("../src/LocalFrame", () => ({}));
jest.mock("../src/DragResizeUtils", () => ({isViewDragging: false}));
jest.mock("../src/FisheyeProjection", () => ({fisheyeEquivalentFOVDeg: () => undefined, isFisheyeCamera: () => false}));
jest.mock("../src/PanoramicCamera", () => ({isPanoramicCamera: () => false}));
jest.mock("../src/FitViewSync", () => ({fitViewSyncActive: () => true, fitViewSyncPan: jest.fn()}));

let controls, headingEditor, cameraNode, ptz;
beforeEach(() => {
    ptz = Object.assign(new CNodeControllerPTZUI(), {az: 4, el: 5, fov: 30});
    headingEditor = {isActive: () => true, dragView: jest.fn()};
    cameraNode = {id: "lookCamera", freeLook: false, inputs: {ptz}};
    NodeMan.get.mockImplementation(id => typeof id === "object" ? id
        : ({lookCamera: cameraNode, headingEditor})[id]);
    controls = Object.assign(Object.create(CameraMapControls.prototype), {
        enabled: true, state: 2, button: 0, rotateSpeed: .5,
        camera: new PerspectiveCamera(30),
        view: {id: "lookView", cameraNode, heightPx: 600},
        mouseStart: new Vector2(100, 100), mouseEnd: new Vector2(), mouseDelta: new Vector2(),
        updateMeasureArrow() {}, deferCascade: jest.fn(), fixUp: jest.fn(),
    });
    fitViewSyncPan.mockClear();
});

test("left drag edits heading offsets even while camera-fit video sync is on", () => {
    controls.handleMouseMove({clientX: 120, clientY: 110, buttons: 1});
    expect(headingEditor.dragView).toHaveBeenCalledTimes(1);
    const [pan, tilt] = headingEditor.dragView.mock.calls[0];
    expect(pan).toBeCloseTo(-1); expect(tilt).toBeCloseTo(.5);
    expect(fitViewSyncPan).not.toHaveBeenCalled();
    expect(ptz.az).toBe(4); expect(ptz.el).toBe(5);
    expect(controls.deferCascade).toHaveBeenCalledWith(headingEditor);
});

test("without Heading Editor the same drag still pans the fit-synced video", () => {
    headingEditor.isActive = () => false;
    controls.handleMouseMove({clientX: 120, clientY: 110, buttons: 1});
    expect(fitViewSyncPan).toHaveBeenCalledWith(controls.view, 20, 10);
    expect(headingEditor.dragView).not.toHaveBeenCalled();
});


test("heading drag refreshes the camera on the next draw and keeps the expensive cascade deferred", () => {
    jest.useFakeTimers();
    cameraNode.update = jest.fn();
    headingEditor.id = "headingEditor";
    headingEditor.recalculateCascade = jest.fn();
    NodeMan.exists.mockReturnValue(true);
    controls.deferCascade = CameraMapControls.prototype.deferCascade;
    try {
        controls.handleMouseMove({clientX: 120, clientY: 110, buttons: 1});
        controls.handleMouseMove({clientX: 130, clientY: 115, buttons: 1});
        expect(cameraNode.update).not.toHaveBeenCalled();
        flushCameraInputUpdates(22);
        expect(cameraNode.update).toHaveBeenCalledTimes(1);
        expect(cameraNode.update).toHaveBeenCalledWith(22);
        jest.advanceTimersByTime(499);
        expect(headingEditor.recalculateCascade).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(headingEditor.recalculateCascade).toHaveBeenCalledTimes(1);
    } finally {
        controls.dispose();
        flushCameraInputUpdates(0, true);
        jest.useRealTimers();
    }
});

test("Free Look direct pan does not enqueue controllers, but its PTZ FOV zoom does", () => {
    cameraNode.freeLook = true;
    cameraNode.update = jest.fn();
    controls.button = 2;
    controls.handleMouseMove({clientX: 120, clientY: 110, buttons: 2});
    flushCameraInputUpdates(9);
    expect(cameraNode.update).not.toHaveBeenCalled();
    controls.zoomGestures = controls.enableZoom = true;
    controls.minZoom = 0.0001;
    controls.maxZoom = 170;
    controls.zoomFovBy(0.1);
    flushCameraInputUpdates(9);
    expect(cameraNode.update).toHaveBeenCalledWith(9);
});

test("wheel zoom on a second Look camera leaves the primary manual FOV alone", () => {
    const base = {setValue: jest.fn()};
    cameraNode.id = "terrainLookCamera";
    ptz.independentLens = true;
    NodeMan.get.mockImplementation(id => id === "fovUI" ? base : id);
    Object.assign(controls, {zoomGestures: true, enableZoom: true, minZoom: 0.01, maxZoom: 150});
    controls.zoomFovBy(-1);
    expect(ptz.fov).toBeLessThan(30);
    expect(base.setValue).not.toHaveBeenCalled();
});

test("dragging Look 1 when it shows Camera 3 edits only Camera 3's heading", () => {
    const third = {isActive: () => true, dragView: jest.fn()};
    controls.view.cameraNode = {...cameraNode, id: "lookCamera3", cameraIndex: 3, headingEditor: third};
    controls.handleMouseMove({clientX: 120, clientY: 110, buttons: 1});
    expect(third.dragView).toHaveBeenCalledTimes(1);
    expect(headingEditor.dragView).not.toHaveBeenCalled();
    expect(controls.deferCascade).toHaveBeenCalledWith(third);
});

test("drag translates at the picked altitude and keeps the grab point under the pointer", () => {
    const camera = controls.view.camera = controls.camera;
    camera.position.set(0, 0, 1000);
    camera.updateMatrixWorld();
    controls.target = new Vector3(0, 0, 900);
    const plane = controls.pickedDragPlane();
    controls.mouseEnd.set(125, 110);
    controls.dragOnPickedPlane(plane);
    expect(camera.position.z).toBe(1000);
    const projected = controls.target.clone().project(camera);
    expect(projected.x).toBeCloseTo(.25);
    expect(projected.y).toBeCloseTo(-.1);
});

test("wheel zoom cannot cross the near plane of a picked track", () => {
    cameraNode.freeLook = true;
    controls.camera.near = 1;
    controls.camera.position.set(0, 0, 101);
    Object.assign(controls, {target: new Vector3(0, 0, 100), zoomGestures: true, enableZoom: true, zoomSpeed: 1});
    controls.zoomBy(-10, true);
    expect(controls.camera.position.z).toBeCloseTo(101);
    controls.camera.position.z = 110;
    controls.zoomBy(-100, true);
    expect(controls.camera.position.z).toBeCloseTo(101.1);
    controls.zoomBy(1, true);
    expect(controls.camera.position.z).toBeGreaterThan(101.1);
});

test.each([4, 20])("a drag starting %d degrees below the horizon stays under the pointer through the horizon", angle => {
    const camera = controls.view.camera = controls.camera = new PerspectiveCamera(60, 1, 1, 1e6);
    camera.up.set(0, 0, 1);
    camera.position.set(0, 0, 1000);
    const radians = angle * Math.PI / 180;
    controls.target = new Vector3(0, 1000 * Math.cos(radians), 1000 * (1 - Math.sin(radians)));
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    const plane = controls.pickedDragPlane();
    for (let y = 99; y >= 20; --y) {
        const previous = camera.position.clone();
        controls.mouseEnd.set(100, y);
        controls.dragOnPickedPlane(plane);
        controls.mouseStart.copy(controls.mouseEnd);
        expect(camera.position.distanceTo(previous)).toBeLessThan(75);
        expect(controls.target.clone().project(camera).y).toBeCloseTo(1 - y / 100, 6);
    }
});
