import {
    cameraNode, lookViewForCamera, projectionIndex, selectedCameraIndex, selectedCameraNode, videoForCamera,
} from "../src/CameraContext";
import {NodeMan} from "../src/Globals";

jest.mock("../src/Globals", () => ({NodeMan: {get: jest.fn()}}));

let nodes;
beforeEach(() => {
    nodes = {
        lookCamera: {cameraIndex: 1, camera: {}},
        lookCamera2: {cameraIndex: 2, videoIndex: 1},
        lookCamera3: {cameraIndex: 3, videoIndex: 2},
        lookView: {cameraID: "lookCamera3"},
        lookView2: {cameraID: "lookCamera"},
        headingEditor: {}, headingEditor2: {}, headingEditor3: {},
        video: {}, video2: {}, mirrorVideo: {},
    };
    NodeMan.get.mockImplementation(id => nodes[id]);
});

test("the Camera menu, a reassigned Look pane and its reference clip are independent", () => {
    const {lookView, lookView2, lookCamera2} = nodes;
    lookView.lookSystem = {activeCamera: lookCamera2, views: [lookView, lookView2]};
    expect(selectedCameraNode("headingEditor")).toBe(nodes.headingEditor2);
    expect(lookViewForCamera(3)).toBe(lookView);
    expect(lookViewForCamera(2)).toBeUndefined();
    expect(lookViewForCamera(1)).toBe(lookView2);
    const owner = nodes[lookView.cameraID].cameraIndex;
    expect(cameraNode("headingEditor", owner)).toBe(nodes.headingEditor3);
    expect(videoForCamera(owner, true)).toBe(nodes.video2);
    expect(videoForCamera(selectedCameraIndex(), true)).toBe(nodes.mirrorVideo);

    // Change a reference without reassigning either pane or changing the menu.
    nodes.lookCamera3.videoIndex = 1;
    expect(videoForCamera(owner)).toBe(nodes.video);
    expect(lookViewForCamera(owner)).toBe(lookView);
    expect(selectedCameraIndex()).toBe(2);
});

test("a projected camera copy keeps the lens of its source camera", () => {
    const camera = {_lookCameraIndex: 4};
    expect(projectionIndex(camera)).toBe(4);
    expect(projectionIndex({_fisheyeProxyFor: camera})).toBe(4);
    expect(projectionIndex({_panoramaProxyFor: camera})).toBe(4);
    expect(projectionIndex({})).toBeUndefined();
});

test("a single-camera scene keeps the original node IDs and unnumbered view", () => {
    expect(selectedCameraIndex()).toBe(1);
    expect(selectedCameraNode("headingEditor")).toBe(nodes.headingEditor);
    expect(lookViewForCamera()).toBe(nodes.lookView);
    expect(videoForCamera()).toBe(nodes.video);
    expect(projectionIndex(nodes.lookCamera.camera)).toBe(1);
});
