/** @jest-environment jsdom */
import {writeCameraMatch, applyMatch} from "../src/skyline/SkylineMatchTool";
import {createTerrainSession} from "../src/skyline/TerrainMatchTool";
import {terrainCameraMatch} from "../src/skyline/TerrainCamera";
import {cameraNode} from "../src/CameraContext";
import {UndoManager} from "../src/Globals";
import {lookViewLens} from "../src/skyline/SkylineLookLens";

jest.mock("../src/CameraContext", () => ({cameraNode: jest.fn()}));
jest.mock("../src/Globals", () => ({UndoManager: {add: jest.fn()}, setRenderOne: jest.fn()}));
jest.mock("../src/par", () => ({par: {frame: 0}}));
jest.mock("../src/LLA-ECEF-ENU", () => ({ECEFToLLAVD_radii: () => ({x: 32, y: 105})}));
jest.mock("../src/skyline/TerrainCamera", () => ({
    ...jest.requireActual("../src/skyline/TerrainCamera"),
    encodeTerrainFrame: () => ({imageUrl: "data:image/jpeg;base64,abcd", width: 800, height: 600}),
}));
jest.mock("../src/EGM96Geoid", () => ({meanSeaLevelOffset: () => 15}));
jest.mock("../src/skyline/SkylineLookLens", () => ({
    lookViewLens: jest.fn(), lensKey: lens => lens?.kind || "pinhole",
}));
jest.mock("../src/skyline/SkylinePool", () => ({}));
jest.mock("../src/skyline/SkylineAppTerrain", () => ({}));
jest.mock("../src/skyline/SkylineGridDisplay", () => ({}));
jest.mock("../src/skyline/SkylineEditor", () => ({}));
jest.mock("../src/skyline/SkylineGpuHorizon", () => ({}));
jest.mock("../src/gpu/WebGPUCompute", () => ({}));

const row = {lat: 32, lon: 105, heading: 320, pitch: -8, roll: -2, hfov: 74, alt_m: 255, aglM: 5};
const frame = {width: 800, height: 600};
let before, fit, node;
beforeEach(() => {
    jest.clearAllMocks();
    before = {lla: [30, 110, 42], agl: true, az: 10, el: 5, roll: 0, fov: 28, satellite: true,
        choices: {cameraTrackSwitch: "track", CameraLOSController: "Auto", fovSwitch: "trackFOV"}};
    fit = {captureCameraState: () => before, restoreCameraState: jest.fn()};
    cameraNode.mockReturnValue(fit);
    node = {cameraIndex: 2, matchIndex: 7};
});

test.each([true, false])(
    "camera AGL %s, preserve worker MSL height and restore both directions",
    agl => {
        before.agl = agl;
        const match = terrainCameraMatch(row, frame);
        expect(writeCameraMatch(node, match, "Match Terrain")).toEqual({ok: true});
        expect(cameraNode).toHaveBeenCalledWith("fitCameraPoints", 2);
        expect(node.matchIndex).toBe(7);
        const after = {lla: [32, 105, 255], agl: false, az: -40, el: -8, roll: 2,
            fov: match.vfovDeg, satellite: false,
            choices: {CameraLOSController: "Manual", cameraTrackSwitch: "fixedCamera", fovSwitch: "userFOV"}};
        expect(fit.restoreCameraState).toHaveBeenLastCalledWith(after);
        expect(UndoManager.add).toHaveBeenCalledTimes(1);
        const step = UndoManager.add.mock.calls[0][0];
        expect(step.description).toBe("Match Terrain");
        step.undo();
        expect(fit.restoreCameraState).toHaveBeenLastCalledWith(before);
        step.redo();
        expect(fit.restoreCameraState).toHaveBeenLastCalledWith(after);
    });

test("a changed lens prevents the write", () => {
    lookViewLens.mockReturnValueOnce({kind: "fisheye"});
    expect(writeCameraMatch(node, terrainCameraMatch(row, frame)).ok).toBe(false);
    expect(UndoManager.add).not.toHaveBeenCalled();
    expect(fit.restoreCameraState).not.toHaveBeenCalled();
});

test("Match Skyline still converts ellipsoid height and updates its active curve", () => {
    before.agl = false;
    const match = {...terrainCameraMatch(row, frame), mslMetres: undefined, height: 300, curve: [1, 2]};
    node.matches = [match];
    expect(applyMatch(node, 0)).toEqual({ok: true});
    expect(fit.restoreCameraState).toHaveBeenCalledWith(expect.objectContaining({lla: [32, 105, 285]}));
    expect(node.matchIndex).toBe(0);
    expect(node.horizonCurve).toBe(match.curve);
    expect(UndoManager.add.mock.calls[0][0].description).toBe("Match Skyline");
});

test("exact frame, orientation, camera tweaks and manual pointing guard the selected view", () => {
    const session = createTerrainSession(node);
    expect(() => session.camera.capture()).toThrow(/Drop a photo/);
    const videoData = {effectiveRotation: 0, getImage: () => ({width: 800, height: 600}),
        isFrameCached: jest.fn(() => undefined), isFrameLoaded: () => true};
    node.overlayView = {videoData, outsideClip: () => false, streamFrame: () => 5, getFramePixels: jest.fn(() => ({}))};
    expect(() => session.camera.capture()).toThrow(/exact frame/);
    expect(node.overlayView.getFramePixels).not.toHaveBeenCalled();
    videoData.isFrameCached.mockReturnValue(true);
    fit.currentCameraState = () => ({position: [1,2,3]});
    const ptz = {relative: true};
    cameraNode.mockImplementation(id => ({fitCameraPoints: fit, ptzAngles: ptz})[id]);
    const captured = session.camera.capture();
    expect(captured.defaults).toMatchObject({lat: 32, lon: 105});
    expect(node.overlayView.getFramePixels).toHaveBeenCalledWith(expect.anything(), 5, true);
    expect(session.camera.current(captured)).toBe(true);
    videoData.effectiveRotation = 180;
    expect(session.camera.current(captured)).toBe(false);
    videoData.effectiveRotation = 0;
    expect(() => session.camera.apply(row, captured)).toThrow(/relative/);
    ptz.relative = false;
    ptz.yOffset = 1;
    expect(() => session.camera.apply(row, captured)).toThrow(/offsets/);
    expect(fit.restoreCameraState).not.toHaveBeenCalled();
    ptz.yOffset = 0;
    session.camera.apply(row, captured);
    expect(fit.restoreCameraState).toHaveBeenCalledWith(expect.objectContaining({lla: [32,105,255], agl: false}));
});
