/** @jest-environment jsdom */
jest.mock('../src/Globals', () => ({
    Globals: {}, Sit: {}, guiMenus: {},
    NodeMan: {get: jest.fn(() => null)}, setRenderOne: jest.fn(),
}));
jest.mock('../src/par', () => ({par: {}}));
jest.mock('../src/openCVLoader', () => ({loadOpenCV: jest.fn(), getCV: jest.fn()}));
jest.mock('../src/VideoAnalysisResolution', () => ({
    addVideoAnalysisResolutionMenu: jest.fn(), beginVideoAnalysis: jest.fn(),
}));
jest.mock('../src/nodes/CNodeTrack', () => ({CNodeTrack: class {
    constructor(v) {
        const {NodeMan} = require('../src/Globals');
        this.frames = v.frames;
        this.in = {origin: NodeMan.get(v.origin)};
        NodeMan.add(v.id, this);
    }
    input() {}
    addSimpleSerial() {}
    modDeserialize(values) { Object.assign(this, values); }
}}));
jest.mock('../src/nodes/CNodeControllerCameraMotionOrientation', () => ({
    CNodeControllerCameraMotionOrientation: class {},
}));
jest.mock('../src/nodes/CNodeDisplayTrack', () => ({CNodeDisplayTrack: class {}}));
jest.mock('../src/SphericalMath', () => ({
    altitudeHAE: jest.fn(), getLocalUpVector: jest.fn(), setAltitudeHAE: p => p,
    getLocalEastVector: () => new (require('three').Vector3)(1, 0, 0),
    getLocalNorthVector: () => new (require('three').Vector3)(0, 0, -1),
}));
jest.mock('../src/threeUtils', () => ({V3: (...args) => new (jest.requireActual('three').Vector3)(...args)}));

import {PerspectiveCamera, Vector3} from 'three';
import {guiMenus, NodeMan} from '../src/Globals';
import {altitudeHAE, getLocalUpVector} from '../src/SphericalMath';
import {
    cameraMotionCacheKey, geometricMetersPerPixel, encodeCameraMotionData, decodeCameraMotionData, smoothMotion,
    setupCameraMotionMenu,
} from '../src/CameraMotionFromVideo';

let camera, video;
beforeEach(() => {
    // 1000 m above a plane, looking down 30 degrees: the centre slant range is
    // 2000 m. A 90-degree image spans 4000 m transversely, or 4 m per pixel.
    camera = new PerspectiveCamera(90, 1, 1, 10000);
    camera.position.set(0, 1000, 0);
    camera.lookAt(0, 0, -1000 * Math.sqrt(3));
    video = {videoData: {videoWidth: 1000, videoHeight: 1000}};
    const nodes = {video, lookCamera: {camera, addControllerNode() {}},
        fixedCameraPosition: {id: 'fixedCameraPosition', p: () => camera.position}};
    NodeMan.get.mockImplementation(id => nodes[id] ?? null);
    NodeMan.add = (id, node) => { nodes[id] = node; };
    NodeMan.exists = id => !!nodes[id];
    NodeMan.iterate = visit => Object.keys(nodes).forEach(id => visit(id));
    NodeMan.unlinkDisposeRemove = id => { delete nodes[id]; };
    altitudeHAE.mockReturnValue(1000);
    getLocalUpVector.mockImplementation(() => new Vector3(0, 1, 0));
});

test('physical camera-motion scale is independent of viewport padding', () => {
    expect(geometricMetersPerPixel({backgroundAlt: 0}, 1000)).toBeCloseTo(4, 12);
    camera.renderedFOV = 120;
    expect(geometricMetersPerPixel({backgroundAlt: 0}, 1000)).toBeCloseTo(4, 12);
});

test('rebuilding at a different playback resolution retains the measured pixel scale', () => {
    video.videoData.videoHeight = 500;
    // A ten-pixel displacement measured at 1000 px stays 40 m after playback
    // returns to a 500 px decode. It must not silently double to 80 m.
    expect(10 * geometricMetersPerPixel({backgroundAlt: 0}, 1000)).toBeCloseTo(40, 12);
    // Measuring that same displacement at half resolution gives five pixels.
    expect(5 * geometricMetersPerPixel({backgroundAlt: 0}, 500)).toBeCloseTo(40, 12);
});

test('background elevation affects range instead of being treated as camera height', () => {
    expect(geometricMetersPerPixel({backgroundAlt: 500}, 1000)).toBeCloseTo(2, 12);
    expect(geometricMetersPerPixel({backgroundAlt: 1000}, 1000)).toBeNull();
});

const measuredMotion = () => Object.assign([
    {dx: 0, dy: 0, theta: 0, scale: 1, confidence: 1},
    {dx: 10, dy: -2, theta: 0.01, scale: 1.02, confidence: 0.9},
    {dx: 20, dy: -4, theta: 0.02, scale: 1.01, confidence: 0.8},
], {imageWidth: 1000, imageHeight: 1000});

test('cached motion retains the dimensions needed to recover physical displacement', () => {
    const restored = decodeCameraMotionData(encodeCameraMotionData(measuredMotion()));
    video.videoData.videoHeight = 500;
    expect(restored.imageWidth).toBe(1000);
    expect(restored.imageHeight).toBe(1000);
    expect(restored[1].dx * geometricMetersPerPixel({}, restored.imageHeight)).toBeCloseTo(40, 12);
});

test('changing the smoothing window retains the original measurement dimensions', () => {
    const smoothed = smoothMotion(measuredMotion(), 3);
    expect(smoothed[1].dx).toBe(10);
    const restored = decodeCameraMotionData(encodeCameraMotionData(smoothed));
    expect(restored.imageWidth).toBe(1000);
    expect(restored.imageHeight).toBe(1000);
});

test('old caches without a measurement scale require a new analysis', () => {
    expect(decodeCameraMotionData('[[0,0,0,1,1],[10,-2,0.01,1.02,0.9]]')).toBeNull();
    expect(encodeCameraMotionData([{dx: 10, dy: 0}])).toBeNull();
});

test('restored camera controls keep legacy east motion through a scale change and rebuild', () => {
    const controls = {};
    guiMenus.video = {
        addFolder() { return this; }, close() { return this; }, tooltip() { return this; },
        add(object, key) {
            return controls[key] = {object, name() { return this; }, listen() { return this; },
                asAction() { return this; }, tooltip() { return this; },
                onChange(fn) { this.change = fn; return this; },
                set(value) { object[key] = value; this.change?.(value); }};
        },
    };
    const legacy = Object.freeze({signE: -1, signN: -1, metersPerPixel: 4});
    const globals = require('../src/Globals');
    globals.Sit = {frames: 3, mods: {cameraMotionTrack: legacy}};
    Object.assign(video.videoData, {filename: 'clip.mp4', frames: 3});
    localStorage.setItem(cameraMotionCacheKey('clip.mp4', 3), encodeCameraMotionData(measuredMotion()));
    const track = () => NodeMan.get('cameraMotionTrack');
    const east = () => track().array[1].position.x;
    setupCameraMotionMenu();
    track().modDeserialize(legacy);
    track().recalculate();
    expect(east()).toBeCloseTo(40);
    expect(controls.signE.object.signE).toBe(1);
    controls.backgroundAlt.set(500);
    expect(east()).toBeCloseTo(20);
    controls.rebuild.object.rebuild();
    expect(east()).toBeCloseTo(20);
    controls.signE.set(-1);
    controls.rebuild.object.rebuild();
    expect(east()).toBeCloseTo(-20);

    // A second sitch can reuse the permanent folder and find its cache
    // after the normal node mods pass. Do not invert a current sign again.
    jest.useFakeTimers();
    try {
        NodeMan.unlinkDisposeRemove('cameraMotionTrack');
        globals.Sit = {frames: 3, mods: {cameraMotionTrack: {eastAxisVersion: 2, signE: 1, swapEN: true}}};
        delete video.videoData.frames;
        setupCameraMotionMenu();
        expect(track()).toBeNull();
        video.videoData.frames = 3;
        jest.advanceTimersByTime(1500);
        expect(track().signE).toBe(1);
        expect(track().swapEN).toBe(true);
        expect(east()).toBeLessThan(0); // dy = -2
    } finally {
        jest.useRealTimers();
    }
});
