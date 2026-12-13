import {
    hasOnboardViewWithoutVideo, cameraNode, lookViewForCamera, lookViewForVideo, projectionIndex, selectedCameraIndex, selectedCameraNode,
    videoForCamera,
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

test("Video 1 overlays use a shown pane, then the lowest camera that uses Video 1", () => {
    const pane = (cameraNode, visible = true) => ({cameraNode, visible});
    const look1 = pane(nodes.lookCamera2), look2 = pane(nodes.lookCamera), look3 = pane(nodes.lookCamera, false);
    nodes.lookView = look1;
    look1.lookSystem = {views: [look1, look2, look3]};
    // Camera 2 also uses Video 1, but camera 1 comes first, whatever the pane order.
    expect(lookViewForVideo({id: "video"})).toBe(look2);
    look1.lookSystem.views = [look3, look1, look2];
    expect(lookViewForVideo({id: "video"})).toBe(look2);
    // A shown pane of camera 2 comes before a hidden pane of camera 1.
    look2.visible = false;
    expect(lookViewForVideo({id: "video"})).toBe(look1);
    // With no shown pane, a hidden pane of the lowest camera.
    look1.visible = false;
    expect(lookViewForVideo({id: "video"})).toBe(look3);
    expect(lookViewForVideo({id: "video2"})).toBeUndefined();
});

test("a visible onboard view can move continuously only when neither video has a clip", () => {
    const {lookView,lookView2,lookCamera2} = nodes;
    lookView.lookSystem = {views:[lookView,lookView2]};
    Object.assign(lookView2,{cameraNode:lookCamera2,visible:true});
    expect(hasOnboardViewWithoutVideo()).toBe(false);
    lookCamera2.aircraftView = {mode:"passenger"};
    expect(hasOnboardViewWithoutVideo()).toBe(true);
    for (const clip of [nodes.video,nodes.video2]) {
        for (const key of ["videoData","videoLoadPending","pendingVideoRestore"]) {
            clip[key] = {};
            expect(hasOnboardViewWithoutVideo()).toBe(false);
            delete clip[key];
        }
    }
    lookView2._effectivelyVisible = false;
    expect(hasOnboardViewWithoutVideo()).toBe(false);
    lookView2._effectivelyVisible = true;
    lookCamera2.freeLook = true;
    expect(hasOnboardViewWithoutVideo()).toBe(false);
    lookCamera2.freeLook = false;
    lookView2.visible = false;
    expect(hasOnboardViewWithoutVideo()).toBe(false);
    delete lookView.lookSystem;
    Object.assign(lookView,{cameraNode:lookCamera2,visible:true});
    expect(hasOnboardViewWithoutVideo()).toBe(true);
});
