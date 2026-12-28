/**
 * @jest-environment jsdom
 *
 * Regression test: exportMISBCompliantCSV(inspect=true) must emit only the
 * header plus ONE example data row, and must do only one frame's worth of the
 * expensive per-frame work. makeExportButton (CFileManager) calls the exporter
 * in inspect mode at node CREATION time purely to build a tooltip; computing
 * every frame there ran the per-frame ground raycast (frameCenterGroundPoint)
 * during sitch load — ~10 s of frozen UI on a 20,000-frame save. A real export
 * (inspect=false) must still emit every frame, and the inspect example row must
 * be byte-identical to the real export's first row.
 */

jest.mock("../src/showError", () => ({showError: jest.fn()}));
// The production geoid loader fetches its grid over the network, which isn't
// available under Jest, so the synchronous accessor would return 0 and warn.
// Delegate to egm96-universal (bit-identical values) so the exporter's HAE->MSL
// conversion is exercised for real. Same pattern as tests/nodes/CNodeTrack.test.js.
jest.mock("../src/EGM96Geoid", () => {
    const {meanSeaLevel} = require("egm96-universal");
    return {
        meanSeaLevelOffset: (lat, lon) => meanSeaLevel(Math.max(-90, Math.min(90, lat)), lon),
        ensureGeoidLoaded: () => Promise.resolve(),
    };
});
jest.mock("file-saver", () => ({saveAs: jest.fn()}));
jest.mock("../src/Globals", () => {
    const actual = jest.requireActual("../src/Globals");
    return {
        ...actual,
        // The exporter only needs frame->time mapping, fps, and (absent) nodes.
        GlobalDateTimeNode: {frameToMS: (f) => 1700000000000 + f * 33},
        NodeMan: {get: () => null, exists: () => false},
        Sit: {fps: 30, name: "test", lat: 0, lon: 0},
    };
});

jest.mock("../src/CFeatureManager", () => ({FeatureManager: {addFeature: jest.fn()}}));
import {Vector3} from "three";
import {parseMISB1CSV} from "../src/MISBUtils";
import {CTrackFileKML} from "../src/TrackFiles/CTrackFileKML";
import {parseXml} from "../src/parseXml";
import {CNodeArray} from "../src/nodes/CNodeArray";
import {misbSensorMatrix} from "../src/MISBSightline";
import {CNodeTrack} from "../src/nodes/CNodeTrack";
import {saveAs} from "file-saver";

const FRAMES = 6;

// LOS-shaped track: frames carry a position and a heading VECTOR, which is
// what routes the export through the per-frame frameCenterGroundPoint raycast
// (the expensive path this test exists to bound). The raycast itself is
// replaced with a spy — the contract under test is how often it is called.
function makeLOSTrack() {
    return {
        id: "inspectTest",
        frames: FRAMES,
        v(f) {
            return {
                position: new Vector3(6378137 + f, 0, 0),
                heading: new Vector3(0, 0, -1),
            };
        },
        frameCenterGroundPoint: jest.fn(() => null),
        resolveTruthTargetTrack: () => null,
        // The real export names its file through this CNodeArray helper, so the
        // stub has to model it too. Borrowed rather than reimplemented, so the
        // test keeps exercising the production naming rule.
        exportFileStem: CNodeArray.prototype.exportFileStem,
    };
}

async function blobText(blob) {
    // jsdom's Blob has no .text(); go through FileReader
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(blob);
    });
}

describe("exportMISBCompliantCSV inspect mode", () => {
    test("inspect=true does ONE frame of work and emits header + one example row", () => {
        const track = makeLOSTrack();
        const result = CNodeTrack.prototype.exportMISBCompliantCSV.call(track, true);
        expect(result.desc).toBe("MISB Compliant CSV");
        // the expensive per-frame ground raycast ran exactly once, not FRAMES times
        expect(track.frameCenterGroundPoint).toHaveBeenCalledTimes(1);
        const lines = result.csv.trimEnd().split("\n");
        expect(lines.length).toBe(2);
        expect(lines[0].startsWith("UnixTimeStamp,")).toBe(true);
        expect(lines[1].startsWith("1700000000000,")).toBe(true);
    });

    test("inspect=true on an empty track emits just the header", () => {
        const empty = {id: "empty", frames: 0, v: () => null};
        const result = CNodeTrack.prototype.exportMISBCompliantCSV.call(empty, true);
        expect(result.csv.trimEnd().split("\n").length).toBe(1);
    });

    test("real export emits every frame; inspect row is byte-identical to its first row", async () => {
        const inspected = CNodeTrack.prototype.exportMISBCompliantCSV.call(makeLOSTrack(), true);

        const track = makeLOSTrack();
        CNodeTrack.prototype.exportMISBCompliantCSV.call(track, false);
        expect(track.frameCenterGroundPoint).toHaveBeenCalledTimes(FRAMES);
        expect(saveAs).toHaveBeenCalledTimes(1);
        const text = await blobText(saveAs.mock.calls[0][0]);

        const fullLines = text.trimEnd().split("\n");
        expect(fullLines.length).toBe(1 + FRAMES);
        // header + first data row of the real export === the inspect example
        expect(fullLines.slice(0, 2).join("\n") + "\n").toBe(inspected.csv);
    });
});

test.each([[0, 0, 30], [22, -60, 30], [298, 83, -40], [70, 90, 15], [35, -90, -120]])(
    "camera CSV preserves all axes at az=%d, el=%d, roll=%d",
    (sensorAz, sensorEl, sensorRoll) => {
        const position = new Vector3(6379137, 0, 0);
        const original = misbSensorMatrix(position, {
            platformHeading: 0, platformPitch: 0, platformRoll: 0, sensorAz, sensorEl, sensorRoll,
        });
        const axis = (matrix, index) => new Vector3().setFromMatrixColumn(matrix, index);
        const track = makeLOSTrack();
        track.v = () => ({
            position, heading: axis(original, 2), up: axis(original, 1), right: axis(original, 0),
        });
        const {csv} = CNodeTrack.prototype.exportMISBCompliantCSV.call(track, true);
        const angles = csv.trim().split("\n")[1].split(",").slice(6, 12).map(Number);
        const replay = misbSensorMatrix(position, {
            platformHeading: angles[0], platformPitch: angles[1], platformRoll: angles[2],
            sensorAz: angles[3], sensorEl: angles[4], sensorRoll: angles[5],
        });
        for (let i = 0; i < 3; ++i) {
            expect(axis(replay, i).distanceTo(axis(original, i))).toBeLessThan(1e-8);
        }
    }
);

test("CSV, KML and MISB use the evaluated frame and interpolate wrapped metadata through the last fix", async () => {
    const {MISB} = require("../src/MISBFields");
    const a = [], b = [];
    a[MISB.PlatformHeadingAngle] = 359; b[MISB.PlatformHeadingAngle] = 1;
    a[MISB.SensorRelativeElevationAngle] = -10; b[MISB.SensorRelativeElevationAngle] = 10;
    a[MISB.SensorVerticalFieldofView] = 30; b[MISB.SensorVerticalFieldofView] = 40;
    const track = {...makeLOSTrack(), frames: 3, array: Array(3).fill({lla:[4,5,6]}),
        v: f => ({position: new Vector3(6378137 + 200 + f, 0, 0), lla:[4,5,6],
            misbRow:a, misbNextRow:b, misbFraction:f/2, vFOV:30})};
    const saved = async method => {
        saveAs.mockClear();
        method.call(track);
        return blobText(saveAs.mock.calls[0][0]);
    };
    const csv = await saved(CNodeArray.prototype.exportArray);
    expect(csv.trim().split("\n").slice(1).map(row => row.split(",").slice(2).map(Number)))
        .toEqual([[0,0,200],[0,0,201],[0,0,202]]);
    const kml = await saved(CNodeArray.prototype.exportTrackKML);
    const [{samples}] = new CTrackFileKML(parseXml(kml)).extractTrackGroups();
    const coords = samples.map(({lat, lon, alt}) => [lat, lon, alt]);
    const misb = await saved(CNodeTrack.prototype.exportMISBCompliantCSV);
    const rows = parseMISB1CSV(misb.trim().split("\n").map(row => row.split(",")));
    expect(rows.map(r => r[MISB.PlatformHeadingAngle])).toEqual([359,0,1]);
    expect(rows.map(r => r[MISB.SensorRelativeElevationAngle])).toEqual([-10,0,10]);
    expect(rows.map(r => r[MISB.SensorVerticalFieldofView])).toEqual([30,35,40]);
    for (let i=0; i<3; i++) {
        expect(coords[i].slice(0,2)).toEqual([0,0]);
        const row = rows[i];
        expect(row[MISB.UnixTimeStamp]).toBe(samples[i].t);
        expect([row[MISB.SensorLatitude], row[MISB.SensorLongitude], row[MISB.SensorTrueAltitude]]).toEqual(coords[i]);
        expect(row[MISB.SensorTrueAltitude]).toBeCloseTo(200 + i - require("../src/EGM96Geoid").meanSeaLevelOffset(0,0), 6);
    }
});

test("unusable finite positions are omitted in all per-frame exports", async () => {
    const array = Array.from({length:5}, (_, f) => ({position:new Vector3(6379137 + f, 0, 0), bad:f === 2}));
    const track = {...makeLOSTrack(), frames: array.length, array, v: f => array[f]};
    const saved = async method => {
        saveAs.mockClear();
        method.call(track);
        return blobText(saveAs.mock.calls[0][0]);
    };
    const xml = await saved(CNodeArray.prototype.exportTrackKML);
    expect(xml.match(/<gx:Track>/g)).toHaveLength(2);
    expect(xml.match(/<when>/g)).toHaveLength(4);
    expect(xml).toContain("<gx:interpolate>0</gx:interpolate>");
    const csv = await saved(CNodeArray.prototype.exportArray);
    expect(csv.split("\n")[3].split(",").slice(2)).toEqual(["","",""]);
    const misb = await saved(CNodeTrack.prototype.exportMISBCompliantCSV);
    expect(misb.split("\n")[3].split(",").slice(1,4)).toEqual(["","",""]);
});
