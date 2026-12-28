// Exercise the actual frame and render paths without starting a texture worker.
jest.mock("../src/clouds/CloudNoiseTextures", () => ({}));

import {createContrailMaterial} from "../src/rendering/ContrailMaterial";
import {Group, Vector3} from "three";
import {setGlobalDateTimeNode, setNodeMan, setSit, Sit} from "../src/Globals";
import {par} from "../src/par";
import {CNodeCloudLayers} from "../src/nodes/CNodeCloudLayers";
import {CNodeCloudField} from "../src/nodes/CNodeCloudField";
import {CNodeContrail} from "../src/nodes/CNodeContrail";
import {CNodeWind} from "../src/nodes/CNodeWind";
import {METERS_PER_SECOND_PER_KNOT} from "../src/clouds/CloudMath";

beforeEach(() => {
    setSit({frames: 120, fps: 30, simSpeed: 10});
    par.frame = 30;
    setGlobalDateTimeNode({getStartTimeValue: () => 10000});
    setNodeMan({get: id => id === "localWind" ? {from: 270, knots: 10 / METERS_PER_SECOND_PER_KNOT} : null});
});

test("layer displacement, wind integration cache and field epoch all use scene seconds", () => {
    const layers = ["custom", "local"].map(mode => ({visible: true, baseAltitude: 3000, thickness: 1000,
        wind: {mode, from: 270, knots: 10 / METERS_PER_SECOND_PER_KNOT}}));
    const visibleDerived = layers.map(() => ({anchorLat: 0, anchorLon: 0,
        east: [0, 1, 0], north: [0, 0, 1], velocity: {}, windECEF: [], windDir: []}));
    const node = Object.assign(Object.create(CNodeCloudLayers.prototype), {
        layers, showMain: true, visibleLayers: layers, visibleDerived, _windPoint: [], _windPosition: new Vector3(),
        _displacement: {}, _night: {}, _renderState: {radii: {}, sun: {dir: new Vector3()}},
    });
    const field = {epochFrame: 6, originECEF: new Vector3(), windVelocity: new Vector3(0, 10, 0), group: new Group()};
    for (const speed of [10, .5, 1]) {
        Sit.simSpeed = speed;
        node.update(par.frame);
        node.renderState({position: new Vector3(6379137, 0, 0)});
        for (const layer of visibleDerived) expect(layer.windECEF[1]).toBeCloseTo(10 * speed, 9);
        CNodeCloudField.prototype.preRender.call(field);
        expect(field.group.position.y).toBeCloseTo(8 * speed, 9);
    }
});

test.each(["field", "fallback"])("one second of contrail age and %s wind covers three frames and ten metres", mode => {
    const position = new Vector3(6379137, 0, 0);
    const track = {frames: 120, v: jest.fn(() => position)};
    const wind = Object.assign(Object.create(CNodeWind.prototype), {
        windStateAt: () => ({from: 270, knots: 10 / .514444}),
    });
    const windField = {windU: true, sampleWindAtAltitude: () => mode === "field" ? {u: 10, v: 0} : null};
    const trail = Object.assign(Object.create(CNodeContrail.prototype), {
        inputs: {track, wind, windField}, duration: 1, sampleInterval: 1, rampDistance: 0,
        ribbonWidth: 10, spread: 0, material: createContrailMaterial(), _object: new Group(), propagateLayerMask: () => {},
    });
    trail.rebuildRibbon(30);
    expect(track.v.mock.calls).toEqual([[27], [30]]);
    // The ribbon mesh is relative to the midpoint of the two samples.
    expect(trail.mesh.position.y).toBeCloseTo(5, 7);
    trail.inputs.dataTrack = {frames: 3, getTime: f => 8000 + 1000 * f,
        v: f => ({position: new Vector3(6379137, f, 0)}), p: f => new Vector3(6379137, f, 0)};
    expect(trail.getPositionAtFrame(-3).y).toBe(1);
});
