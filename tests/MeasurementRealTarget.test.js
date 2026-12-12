/** @jest-environment jsdom */
// The two default traverse measurements (traverse altitude, camera-to-traverse distance) draw
// nothing while the traverse has no real target: "Target Object" following the fixed target that
// nobody has placed. In a sitch with no target they would otherwise measure to the placeholder
// target, which can be thousands of kilometres from the scene.
import {MeasurementManager, traverseHasRealTarget} from "../src/CMeasurementManager";
import {setNodeMan} from "../src/Globals";
import {Vector3} from "three";

jest.mock("../src/nodes/CNodeView", () => ({CNodeView: class {}}));
jest.mock("../src/nodes/CNodeTrackingOverlay", () => ({CNodeActiveOverlay: class {}}));
jest.mock("../src/CFeatureManager", () => ({}));
jest.mock("../src/nodes/CNode3DObject", () => ({}));
jest.mock("../src/nodes/CNodeSatelliteTrack", () => ({}));
jest.mock("../src/MeasurementDialog", () => ({openMeasurementDialog: jest.fn()}));
jest.mock("../src/nodes/CNodeLabels3D", () => ({CNodeMeasurement: class {
    constructor({id, config, resolvePosition}) { Object.assign(this, {id, config, resolvePosition}); }
    setConfig(config) { this.config = config; }
}}));

const CAMERA = {kind: "camera", id: "lookCamera"};
const TRAVERSE = {kind: "traverse", id: "traverseSmoothedTrack"};
const point = new Vector3(1, 2, 3);
const track = {validPoint: () => true, p: () => point};

// A custom graph: the traverse and target switches, the fixed target, and two tracks.
function scene({traverse = "Target Object", target = "fixedTarget", placed = false} = {}) {
    const nodes = {
        LOSTraverseSelectTrack: {choice: traverse},
        targetTrackSwitch: {choice: target},
        fixedTargetPositionWind: {isAtDefinedLLA: () => !placed},
        lookCamera: track, traverseSmoothedTrack: track,
    };
    setNodeMan({get: id => nodes[id], exists: id => id in nodes});
}

afterEach(() => { MeasurementManager.list = {}; });

test("only the unplaced fixed target, through Target Object, is no real target", () => {
    scene();
    expect(traverseHasRealTarget()).toBe(false);
    scene({target: "fixedTarget + Wind"});
    expect(traverseHasRealTarget()).toBe(false);
    scene({placed: true});
    expect(traverseHasRealTarget()).toBe(true);
    scene({target: "N12345 track"});
    expect(traverseHasRealTarget()).toBe(true);
    scene({traverse: "Constant Altitude"});
    expect(traverseHasRealTarget()).toBe(true);
    setNodeMan({get: () => undefined, exists: () => false});   // no custom graph
    expect(traverseHasRealTarget()).toBe(true);
});

test("the default traverse measurements lose their traverse end until there is a real target", () => {
    scene();
    const distance = MeasurementManager.createMeasurement("distanceLabel", {type: "distance", from: CAMERA, to: TRAVERSE});
    const altitude = MeasurementManager.createMeasurement("altitudeLabel2", {type: "altitude", from: TRAVERSE});
    const own = MeasurementManager.createMeasurement(null, {type: "distance", from: CAMERA, to: TRAVERSE});
    expect(distance.resolvePosition(TRAVERSE, 0)).toBeNull();
    expect(altitude.resolvePosition(TRAVERSE, 0)).toBeNull();
    expect(distance.resolvePosition(CAMERA, 0)).toBe(point);
    // A measurement that a user adds to the traverse always draws.
    expect(own.resolvePosition(TRAVERSE, 0)).toBe(point);

    scene({placed: true});
    expect(distance.resolvePosition(TRAVERSE, 0)).toBe(point);
    expect(altitude.resolvePosition(TRAVERSE, 0)).toBe(point);
});
