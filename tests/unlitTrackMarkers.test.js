// An imported track's default marker is unlit (MeshBasicMaterial), so it shows its full track
// colour by night as by day. A fitted candidate from an analysis handoff (named by the sender
// through TrackManager.setCandidateTrackNames) keeps phong. Truth follows its recording.
// makeMotionTrack and reassignTrackColors are taken from their class (the module imports the
// whole scene) and run against stub nodes.

import fs from "fs";
import path from "path";
import vm from "vm";
import {transformSync} from "@babel/core";
import {Color, MeshBasicMaterial, Vector3} from "three";
import {videoColor, videoNumber, videoViews} from "../src/VideoTiming";
import {transportName} from "../src/MISBVideoTiming";
import {CManager} from "../src/CManager";
import {MISB} from "../src/MISBFields";

// The named methods of one class in a source file, as a prototype object.
function classMethods(file, className, methodNames, context) {
    const source = fs.readFileSync(file, "utf8");
    const code = transformSync(source, {configFile: false, plugins: [() => ({visitor: {Program(path) {
        const statement = path.node.body.find(node => (node.declaration ?? node).id?.name === className);
        const declaration = statement.declaration ?? statement;
        declaration.body.body = declaration.body.body.filter(member => methodNames.includes(member.key?.name));
        path.node.body = [declaration];
    }}})]}).code;
    vm.createContext(context);
    vm.runInContext(`${code};globalThis.extracted=${className}.prototype;`, context);
    return context.extracted;
}

// Records what it was built with.
class StubNode {
    constructor(props) { this.props = props; }
    addController() {}
}

let context;
let trackManager;
let files;

beforeEach(() => {
    files = {};
    context = {
        console, Color, CManager, MISB, videoColor, videoNumber, videoViews, transportName, setRenderOne: jest.fn(),
        CNodeConstant: StubNode, CNodeDisplayTrack: StubNode, CNode3DObject: StubNode,
        CNodeDisplayBalloonSphere: StubNode, CNodeSondeColor: StubNode,
        CNodeDisplaySondeWind: StubNode, CNodeAtmosphericProfile: StubNode,
        LAYER: {MASK_HELPERS: 1, MASK_TARGET: 2},
        Sit: {frames: 100},
        DEFAULT_TRACK_SPHERE_RADIUS_M: 40,
        // The real one reads names and BOT files; the name is enough here.
        isTruthTrack: (trackOb, shortName) => shortName === "truth",
        getEnv: () => undefined,
        process: {env: {}},
        ModelFiles: {},
        NodeMan: {get: () => null},
        FileManager: {get: (name) => files[name]},
        TRACK_PALETTE: [new Color(0.5, 1.0, 0.5), new Color(0.6, 0.6, 1.0)],
        VIZ: {truth: "#e0569f"},
    };
    const methods = classMethods(path.resolve(__dirname, "../src/TrackManager.js"), "CTrackManager",
        ["setCandidateTrackNames", "isCandidateTrack", "makeMotionTrack", "reassignTrackColors", "setTrackColor",
            "truthSource", "truthMarkerForLook", "initialTruthRadius", "disposeAll"], context);
    trackManager = Object.assign(Object.create(methods), new CManager());
    trackManager.setCandidateTrackNames([]);
});

function markerFor(shortName, {trackIndex = 0, file = {}, trackDataNode} = {}) {
    const trackFileName = shortName + ".csv";
    files[trackFileName] = file;
    const trackOb = {trackFileName, trackIndex, menuText: shortName, trackDataNode};
    trackManager.makeMotionTrack(trackOb, shortName, new Color(0.5, 1, 0.5), new Color(0.4, 0.75, 0.4), "Track_" + shortName);
    return trackOb.displayTargetSphere.props;
}

test("an ordinary imported track gets an unlit sphere", () => {
    const marker = markerFor("N12345");
    expect(marker.geometry).toBe("sphere");
    expect(marker.material).toBe("basic");
});

test("a fitted candidate named by the handoff keeps phong", () => {
    trackManager.setCandidateTrackNames(["c_drone", "w_lantern"]);
    expect(markerFor("c_drone").material).toBe("phong");
    expect(markerFor("w_lantern").material).toBe("phong");
    // The prefix alone does not make a candidate.
    expect(markerFor("c_mytrack").material).toBe("basic");
});

test("New Sitch forgets the handoff's candidate names", () => {
    trackManager.setCandidateTrackNames(["c_drone"]);
    trackManager.disposeAll();
    // An ordinary track in the next sitch that reuses the name gets the ordinary marker.
    expect(markerFor("c_drone").material).toBe("basic");
});

test("ground truth keeps its track color in shadow with an unlit icosahedron", () => {
    const marker = markerFor("truth");
    expect(marker.geometry).toBe("icosahedron");
    expect(marker.radius).toBe(40); // no positions or camera available
    expect(marker.material).toBe("basic");
});

test("truth radius uses the first shared sample from its own recording, before video sync", () => {
    const camera = {
        getTime: i => 1000 + i * 100,
        array: [0, 50, 80].map(x => ({position: new Vector3(x, 0, 0)})),
        misb: [35, 10, 20].map(fov => ({[MISB.SensorVerticalFieldofView]: fov})),
    };
    trackManager.add("unrelated", {trackIndex: 0, trackFileName: "other.csv", trackDataNode: {}});
    trackManager.add("source", {trackIndex: 0, trackFileName: "truth.csv", trackDataNode: camera});
    const truth = {getTime: i => 1100 + i * 100, array: [
        {position: new Vector3(50, 1000, 0)}, {position: new Vector3(80, 2000, 0)},
    ]};
    const marker = markerFor("truth", {trackIndex: 2, trackDataNode: truth});
    const diameterDegrees = 2 * Math.asin(marker.radius / 1000) * 180 / Math.PI;
    expect(diameterDegrees).toBeCloseTo(0.05 * 10, 8);
    expect(marker.truthMarkerHeight).toBeUndefined();
});

test("a standalone truth track uses the Look camera once and skips invalid positions", () => {
    const camera = {position: new Vector3(0, 0, 100), fov: 60};
    context.NodeMan.get = id => id === "lookView" ? {camera} : null;
    const truth = {array: [{}, {position: new Vector3(0, 0, 300)}]};
    const marker = markerFor("truth", {trackDataNode: truth});
    const expected = 200 * Math.sin(1.5 * Math.PI / 180);
    expect(marker.radius).toBeCloseTo(expected, 8);
    camera.fov = 5;
    camera.position.z = -1000;
    expect(marker.radius).toBeCloseTo(expected, 8);
});

test("truth markers match their own lines after out-of-order imports and a Line Color edit", () => {
    const addTruth = shortName => {
        const trackColor = new Color(context.VIZ.truth);
        const display = () => ({in: {color: {value: trackColor.clone()}}, lineColor: trackColor.clone(), recalculate: jest.fn()});
        const track = {
            shortName, isTruth: true, paletteColored: true, trackColor, trackID: "Track_" + shortName,
            trackFileName: shortName + ".klv",
            trackDisplayNode: display(), trackDisplayDataNode: display(),
            displayTargetSphere: {
                common: {geometry: "icosahedron"}, modelOrGeometry: "geometry", props: {},
                materialParams: {color: context.VIZ.truth}, material: new MeshBasicMaterial({color: trackColor}),
            },
        };
        trackManager.add("Track_" + shortName, track);
        trackManager.reassignTrackColors();
        return track;
    };
    const check = (track, color) => {
        const marker = track.displayTargetSphere;
        expect(track.trackColor.getHex()).toBe(color.getHex());
        expect(track.trackDisplayNode.lineColor.getHex()).toBe(color.getHex());
        expect(track.trackDisplayNode.in.color.value.getHex()).toBe(color.getHex());
        expect(marker.material.color.getHex()).toBe(color.getHex());
        expect(marker.materialParams.color).toBe("#" + color.getHexString());
    };
    const b = addTruth("Target_B");
    check(b, new Color(context.VIZ.truth));
    const a = addTruth("Target_A");
    check(a, new Color(context.VIZ.truth));
    check(b, context.TRACK_PALETTE[0]);
    expect(b.trackDisplayDataNode.lineColor.getHex()).toBe(b.trackColor.getHex());
    trackManager.add("cameraB", {trackFileName: b.trackFileName});
    context.cameraNode = () => ({choice: "B", inputs: {B: {id: "cameraB"}}});
    expect(trackManager.truthMarkerForLook({isLookView: true})).toBe(b.displayTargetSphere);
    expect(trackManager.truthMarkerForLook({id: "mainView"})).toBeUndefined();

    const methods = classMethods(path.resolve(__dirname, "../src/nodes/CNodeDisplayTrack.js"), "CNodeDisplayTrack",
        ["syncTruthColor"], {CNode3DGroup: class {}, TrackManager: trackManager});
    const custom = new Color("#22aabb");
    const display = b.trackDisplayNode;
    display.metaTrack = b;
    display.in.color.value = display.lineColor = custom;
    methods.syncTruthColor.call(display);
    addTruth("Target_C");
    check(b, custom);
    check(a, new Color(context.VIZ.truth));

    // Slots are assigned after import. Match by recording even when the
    // truth occupies a different PID and slots are out of name order.
    a.trackDataNode = {misb: {sourceFile: "alpha.ts_klv_481.klv"}};
    b.trackDataNode = {misb: {sourceFile: "beta.ts"}};
    const views = {
        video: {id: "video", videoData: {}, fileName: "beta.ts_h264_256.h264"},
        video2: {id: "video2", videoData: {}, fileName: "alpha.ts_h264_256.h264"},
    };
    context.NodeMan.get = id => views[id];
    trackManager.reassignTrackColors({truthOnly: true});
    check(a, new Color(videoColor(2)));
    check(b, custom);
    expect(a.trackDisplayNode.recalculate).toHaveBeenCalledTimes(1);
    trackManager.reassignTrackColors({truthOnly: true});
    expect(a.trackDisplayNode.recalculate).toHaveBeenCalledTimes(1);
});

test("a supplementary object track (MISB Target Location) is unlit like the default marker", () => {
    const file = {isSupplementaryTrack: () => true, supplementaryTrackIsObject: () => true};
    const marker = markerFor("Target_N12345", {trackIndex: 1, file});
    expect(marker.visible).toBe(true);
    expect(marker.material).toBe("basic");
});

test("re-colouring a track re-colours an unlit marker", () => {
    // A basic marker as CNode3DObject builds one: materialParams.color is the hex string.
    const material = new MeshBasicMaterial({color: new Color(0.6, 0.6, 1.0)});
    const marker = {
        modelOrGeometry: "geometry", material, props: {},
        materialParams: {color: "#" + material.color.getHexString(), fog: true},
    };
    trackManager.add("Track_A", {
        paletteColored: true, shortName: "A", trackColor: material.color.clone(), displayTargetSphere: marker,
    });

    trackManager.reassignTrackColors();

    const expected = context.TRACK_PALETTE[0];
    expect(material.color.getHex()).toBe(expected.getHex());
    expect(marker.materialParams.color).toBe("#" + expected.getHexString());
});
