jest.mock("json-stringify-pretty-compact", () => ({
    __esModule: true,
    default: JSON.stringify,
}));
// The production geoid loader fetches its grid over the network, which isn't
// available under Jest, so the synchronous accessor would return 0 and warn.
// Delegate to egm96-universal (bit-identical values) so the MSL->HAE conversion
// in recalculate() is exercised for real. Same pattern as tests/nodes/CNodeTrack.test.js.
jest.mock("../../src/EGM96Geoid", () => {
    const {meanSeaLevel} = require("egm96-universal");
    return {
        meanSeaLevelOffset: (lat, lon) => meanSeaLevel(Math.max(-90, Math.min(90, lat)), lon),
        ensureGeoidLoaded: () => Promise.resolve(),
    };
});

import {CNodeLOSTraverseStraightLine} from "../../src/nodes/CNodeLOSTraverseStraightLine";
import {CNode} from "../../src/nodes/CNode";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {CNodeTrackFromMISB} from "../../src/nodes/CNodeTrackFromMISB";
import {CNodeSmoothedPositionTrack} from "../../src/nodes/CNodeSmoothedPositionTrack";
import {extractFOV} from "../../src/FOVUtils";
import {CNodeMISBDataTrack} from "../../src/nodes/CNodeMISBData";
import {CNodeArray} from "../../src/nodes/CNodeArray";
import {CNodeArrayFromMISBColumn} from "../../src/nodes/CNodeArrayFromMISBColumn";
import {CNodeLazyMISBFlightTrack} from "../../src/nodes/CNodeLazyMISBFlightTrack";
import {parseMISB1CSV} from "../../src/MISBUtils";
import {CNodeDisplayTrack} from "../../src/nodes/CNodeDisplayTrack";
import {sortTransparent} from "../../src/rendering/TransparentSort";
import {CNodeTrack, CNodeTrackFromLLAArray} from "../../src/nodes/CNodeTrack";
import {Color, Group, Vector3} from "three";
import {MISB, MISBFields} from "../../src/MISBFields";
import {setGlobalDateTimeNode, setNodeMan, setSit} from "../../src/Globals";
import {LLAToECEF, ECEFToLLAVD_radii} from "../../src/LLA-ECEF-ENU";

class TestDateTimeNode extends CNode {
    constructor(startTimeMs) {
        super({id: "dateTimeStart"});
        this.startTimeMs = startTimeMs;
    }

    frameToMS(f) { return this.startTimeMs + f * 500; }

    getStartTimeValue() {
        return this.startTimeMs;
    }

    getValueFrame() {
        return this.startTimeMs;
    }
}

class TestMISBDataNode extends CNode {
    constructor(misb, options = {}) {
        super({id: "trackData"});
        this.misb = misb;
        this.useAGL = false;
        this._hasRecordPTS = options.hasRecordPTS ?? false;
    }

    selectSourceColumns() {}
    getLat(i) { return this.misb[i][MISB.SensorLatitude]; }
    getLon(i) { return this.misb[i][MISB.SensorLongitude]; }
    getRawAlt(i) { return this.misb[i][MISB.SensorTrueAltitude]; }
    getTime(i) { return this.misb[i][MISB.UnixTimeStamp]; }
    getPosition(i) { return LLAToECEF(this.getLat(i), this.getLon(i), this.getRawAlt(i)); }
    isValid(i) { return this.misb[i] !== undefined; }
    isTerrainDependent() { return false; }
    isAGLLockActive() { return false; }
    hasRecordPTS() { return this._hasRecordPTS; }
    adjustAlt(alt) { return alt; }
    needsGeoidToHAE() { return true; } // MSL source: pipeline adds geoid N (0 in tests, grid not loaded)
}

function makeMISBRow(timeMs, lat, lon, alt = 1000) {
    const row = new Array(MISBFields).fill(null);
    row[MISB.UnixTimeStamp] = timeMs;
    row[MISB.SensorLatitude] = lat;
    row[MISB.SensorLongitude] = lon;
    row[MISB.SensorTrueAltitude] = alt;
    return row;
}

describe("CNodeTrackFromMISB timing source selection", () => {
    beforeEach(() => {
        const nodeMan = new CNodeManager();
        setNodeMan(nodeMan);
        setSit({
            frames: 4,
            fps: 1,
            simSpeed: 1,
            lat: 0,
            lon: 0,
            isCustom: true,
            name: "custom",
        });
        const dateTimeNode = new TestDateTimeNode(1_000_000);
        setGlobalDateTimeNode(dateTimeNode);

        nodeMan.add("video", {
            videoData: {
                framePTSus: [0, 1_000_000, 3_000_000, 6_000_000],
                hasRealFramePTS: () => true,
                getFrameTimeMs: frame => [0, 1000, 3000, 6000][frame] ?? null,
            },
        });
    });

    test("a skipped position keeps its slot without logging the track name", () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        try {
            const rows = [makeMISBRow(1700000000000, 35, -119), makeMISBRow(1700000001000, 0, 0)];
            const data = new CNodeMISBDataTrack({id: "TrackData_PrivateMarker387", misb: rows});
            expect(data.array[0].position.isVector3).toBe(true);
            expect(data.array[1]).toEqual({});
            expect(warn).toHaveBeenCalled();
            expect(JSON.stringify(warn.mock.calls)).not.toContain("PrivateMarker387");
        } finally {
            warn.mockRestore();
        }
    });

    test("coincident tracks blend in the same order after any file load or line rebuild", () => {
        const displays = ["Flight", "Flight_1", "Flight_2"].map((shortName, i) => {
            const track = new CNodeTrack({id: "Track_" + shortName, frames: 2});
            track.shortName = shortName;
            track.array = [0, 1].map(f => ({position: LLAToECEF(35, -119 + f * 0.001, 120)}));
            return Object.assign(Object.create(CNodeDisplayTrack.prototype), {
                id: "TrackDisplay_" + shortName, _object: new Group(), trackDisplayStep: 1,
                extendToGround: false, ignoreAB: true, depthFunc: 2,
                inputs: {track, color: {v: () => [0xff0000, 0x00ff00, 0x0000ff][i]}},
            });
        });
        for (const order of ["012", "021", "102", "120", "201", "210"]) {
            for (const i of order) displays[i].recalculate();
            const items = displays.map(({trackLine: object}) => ({
                object, id: object.id, groupOrder: 0, renderOrder: object.renderOrder, z: 0.5,
            }));
            expect(items.sort(sortTransparent).map(item => item.object))
                .toEqual(displays.map(d => d.trackLine));
        }
    });

    test("track ties respect group, explicit order, depth and ordinary transparent objects", () => {
        const item = (id, trackDisplayId) => ({
            id, object: {userData: {trackDisplayId}}, groupOrder: 0, renderOrder: 0, z: 0.5,
        });
        const a = item(4, "A"), b = item(2, "B");
        expect(sortTransparent(a, {...b, groupOrder: -1})).toBeGreaterThan(0);
        expect(sortTransparent(a, {...b, renderOrder: -1})).toBeGreaterThan(0);
        expect(sortTransparent(a, {...b, z: 0.9})).toBeGreaterThan(0);
        expect([a, item(3), b, item(1)].sort(sortTransparent).map(x => x.id)).toEqual([1, 3, 4, 2]);
    });

    test.each([[1, false], [2, false], [2, true]])("short track with %i points and movement %p", (frames, moving) => {
        const track = new CNodeTrack({id: "shortTrack", frames});
        track.array = Array.from({length: frames}, (_, i) => ({
            position: LLAToECEF(35, -119 + (moving ? i * 0.001 : 0), 120),
        }));
        const display = Object.assign(Object.create(CNodeDisplayTrack.prototype), {
            _object: new Group(), trackDisplayStep: 10, extendToGround: false, ignoreAB: true,
            depthFunc: 2, inputs: {track, color: {v: () => 0xffffff}},
        });
        display.recalculate();
        if (moving) expect(display.trackGeometry.instanceCount).toBe(1);
        else expect(display.trackGeometry).toBeNull();
    });

    test.each([true, false])("a KML track shorter than the display step still builds walls (cap %p)", showCap => {
        const track = new CNodeTrackFromLLAArray({id: "shortKML", showCap});
        const corners = [[35, -119, 120], [35, -118.999, 120], [35.001, -118.999, 120], [35.001, -119, 120]];
        track.setArray(showCap ? [...corners, corners[0]] : corners.slice(0, 2));
        const display = Object.assign(Object.create(CNodeDisplayTrack.prototype), {
            _object: new Group(), trackDisplayStep: 10, extendToGround: true, ignoreAB: true,
            minWallStep: 0, showCap, depthFunc: 2, depthWrite: true,
            inputs: {track, color: {v: () => 0xffffff}, dropColor: {v: () => 0xaabbcc}},
        });
        display.recalculate();
        if (showCap) expect(display.trackLine).toBeNull();
        else expect(display.trackGeometry.instanceCount).toBe(1);
        // Two triangles per wall and two more for the roof.
        expect(display.trackWall.geometry.attributes.position.count).toBe(showCap ? 30 : 6);
        expect(display.trackWall.userData.ignoreContextMenu).toBe(!showCap);
        if (display.trackLine) expect(display.trackLine.userData.ignoreContextMenu).toBe(true);
        expect(display.trackLines).toBeDefined();
        display.recalculate();
        expect(display.group.children).toHaveLength(showCap ? 2 : 3);
    });

    test.each([undefined, {position: null}])("an unavailable satellite track skips fractional samples (%p)", first => {
        const track = new CNodeTrack({id: "satelliteTrack", frames: 4});
        track.array = new Array(4);
        track.array[0] = first;
        const sample = jest.spyOn(track, "v");
        const display = Object.assign(Object.create(CNodeDisplayTrack.prototype), {
            _object: new Group(), trackDisplayStep: 0.5, extendToGround: false, ignoreAB: true,
            inputs: {track, color: {v: () => 0xffffff}},
        });
        display.recalculate();
        expect(sample.mock.calls).toEqual([[0]]);
        expect(display.trackGeometry).toBeNull();
    });

    test("raw track display skips gaps at the fractional sampling threshold and clears stale lines", () => {
        // A 4001-row track makes the 4000-point display cap choose a non-integer step.
        const rows = Array.from({length: 4001}, (_, i) => makeMISBRow(1700000000000 + i * 33, 0, 0));
        rows[10][MISB.SensorLatitude] = rows[11][MISB.SensorLatitude] = 35;
        rows[10][MISB.SensorLongitude] = -119;
        rows[11][MISB.SensorLongitude] = -118.999;
        const track = new CNodeMISBDataTrack({id: "sparseData", misb: rows});
        const display = Object.assign(Object.create(CNodeDisplayTrack.prototype), {
            _object: new Group(), trackDisplayStep: 1, extendToGround: false, ignoreAB: true,
            inputs: {track, color: {v: () => 0xffffff}},
        });
        display.recalculate();
        expect(display.trackGeometry.instanceCount).toBe(1);
        track.array[10] = {};
        display.recalculate();
        expect(display.trackLine).toBeNull();
        track.array[11] = {};
        display.recalculate();
        expect(display.trackGeometry).toBeNull();
        expect(display.group.children).toHaveLength(0);
    });

    test("a detached track display contributes no save data and cannot block local saves", () => {
        const display = Object.assign(Object.create(CNodeDisplayTrack.prototype), {
            _object: new Group(), inputs: {track: {timeOffset: 1.25}, color: {}},
            lineColor: new Color(), polyColor: new Color(), simpleSerials: ["trackDisplayStep"],
            trackDisplayStep: 10,
        });
        expect(display.modSerialize(true)).toMatchObject({timeOffset: 1.25, trackDisplayStep: 10});
        delete display.inputs.track;
        expect(display.modSerialize(true)).toEqual({rootTestRemove: true});
        display.modDeserialize({timeOffset: 2});
        display.recalculate();
        expect(display.trackLine).toBeNull();
    });

    test.each(["center", "target"])("%s can start on the equator or prime meridian", kind => {
        const rows = [makeMISBRow(1700000000000, 0, -119), makeMISBRow(1700000001000, 35, 0)];
        rows.derivedTrack = kind;
        const data = new CNodeMISBDataTrack({id: kind, misb: rows});
        expect(data.array.every(p => p.position?.isVector3)).toBe(true);
        expect(data._isValidBasic(0)).toBe(true);
    });

    test("recorded fireballs interpolate in ECEF across the dateline and hold endpoints", () => {
        const data = new TestMISBDataNode([
            makeMISBRow(1_001_000, 0, 179.99, 100000),
            makeMISBRow(1_003_000, 0, -179.99, 80000),
        ]);
        data.fireballObservedInterval = true;
        const track = new CNodeTrackFromMISB({id: "fireball", misb: "trackData"});
        const a=data.getPosition(0), b=data.getPosition(1);
        expect(track.array[0].position.distanceTo(a)).toBeLessThan(0.001);
        expect(track.array[2].position.distanceTo(a.clone().lerp(b,0.5))).toBeLessThan(0.001);
        expect(Math.abs(ECEFToLLAVD_radii(track.array[2].position).y)).toBeCloseTo(180,3);
        expect(track.array[3].position.distanceTo(b)).toBeLessThan(0.001);
    });

    test("validated fireball endpoints at zero coordinates remain valid and use HAE", () => {
        const data = new CNodeMISBDataTrack({id: 'zeroFireball', misb: [
            makeMISBRow(1_001_000, 0, 0, 100000),
            makeMISBRow(1_003_000, 0.1, 0.1, 80000),
        ], fireballObservedInterval: true, altitudeIsHAE: true});
        expect(data.isValid(0)).toBe(true);
        expect(data._isValidBasic(0)).toBe(true);
        expect(data.getAltHAE(0)).toBe(100000);
    });

    test("ignores video PTS for MISB-shaped tracks without per-record PES PTS", () => {
        const start = 1_000_000;
        new TestMISBDataNode([
            makeMISBRow(start, 0, 0),
            makeMISBRow(start + 1000, 0, 1),
            makeMISBRow(start + 2000, 0, 2),
            makeMISBRow(start + 3000, 0, 3),
        ]);

        const track = new CNodeTrackFromMISB({
            id: "track",
            misb: "trackData",
            columns: ["SensorLatitude", "SensorLongitude", "SensorTrueAltitude", "AltitudeAGL"],
        });

        expect(track.array[1].lla[1]).toBeCloseTo(1, 6);
        expect(track.array[2].lla[1]).toBeCloseTo(2, 6);
    });

    test("fractional shifts use the paired video clock at 2x and interpolate between real PTS", () => {
        setSit({frames: 4, fps: 1, simSpeed: 2, lat: 10, lon: 1, isCustom: true, name: "custom"});
        const rows = [0,1,3,6].map(s => {
            const row = makeMISBRow(1_000_000 + 10000 * s, 10, 1 + s / 1000);
            row[MISB.PlatformHeadingAngle] = 10 * s;
            return row;
        });
        rows.pesPTSus = [0, 1_000_000, 3_000_000, 6_000_000];
        const data = new TestMISBDataNode(rows, {hasRecordPTS: true});
        data.timeOffset = .5;
        const track = new CNodeTrackFromMISB({id: "track", misb: data});
        const heading = new CNodeArrayFromMISBColumn({
            id: "heading", misb: track, columnIndex: MISB.PlatformHeadingAngle, degrees: true,
        });
        expect(track.getTimeOffsetFrames()).toBe(.5);
        expect(track.v(1).lla[1]).toBeCloseTo(1.002, 10);
        expect(heading.v(1)).toBeCloseTo(20);
        expect(heading.v(3)).toBeCloseTo(60);
    });

    test("preserves PES PTS pairing when MISB records have per-record PTS", () => {
        const start = 1_000_000;
        const misb = [
            makeMISBRow(start, 0, 0),
            makeMISBRow(start + 10_000, 0, 10),
            makeMISBRow(start + 20_000, 0, 20),
            makeMISBRow(start + 30_000, 0, 30),
        ];
        misb.pesPTSus = [0, 1_000_000, 3_000_000, 6_000_000];
        new TestMISBDataNode(misb, {hasRecordPTS: true});

        const track = new CNodeTrackFromMISB({
            id: "track",
            misb: "trackData",
            columns: ["SensorLatitude", "SensorLongitude", "SensorTrueAltitude", "AltitudeAGL"],
        });

        expect(track.array[1].lla[1]).toBeCloseTo(10, 6);
        expect(track.array[2].lla[1]).toBeCloseTo(20, 6);
    });
});

describe("CNodeTrackFromMISB frame clock", () => {
    // Regression for the accumulated, truncated frame clock. Rows every 100 ms
    // resampled at 30 fps put every row exactly on a frame (row i = frame 3i),
    // but `frameTime += 1/30` summed 300 times is 9.999999999999975 s and
    // Math.floor(frameTime*1000) made that 9999 ms, so the row stamped 10.000 s
    // was not selected until frame 301. The angle columns are keyframed at the
    // frame where the row changes, so every sightline direction ran a frame
    // behind its position. The time is now computed directly from the frame
    // index and not truncated.
    beforeEach(() => {
        const nodeMan = new CNodeManager();
        setNodeMan(nodeMan);
        setSit({
            frames: 331,
            fps: 30,
            simSpeed: 1,
            lat: 0,
            lon: 0,
            isCustom: true,
            name: "custom",
        });
        setGlobalDateTimeNode(new TestDateTimeNode(1_000_000));
    });

    test("a row stamped exactly on a frame is that frame's row, with fraction 0", () => {
        const start = 1_000_000;
        const misb = [];
        for (let i = 0; i <= 111; i++) misb.push(makeMISBRow(start + i * 100, 0, i * 0.001));
        new TestMISBDataNode(misb);

        const track = new CNodeTrackFromMISB({
            id: "track",
            misb: "trackData",
            columns: ["SensorLatitude", "SensorLongitude", "SensorTrueAltitude", "AltitudeAGL"],
        });

        // Frames 3, 300 and 330 are rows 1, 100 and 110 exactly.
        for (const [frame, row] of [[3, 1], [300, 100], [330, 110]]) {
            expect(track.array[frame].misbRow).toBe(misb[row]);
            expect(track.array[frame].misbNextRow).toBe(misb[row + 1]);
            expect(track.array[frame].misbFraction).toBeCloseTo(0, 9);
            expect(track.array[frame].lla[1]).toBeCloseTo(row * 0.001, 9);
        }
        // A frame between rows carries the bracketing pair and its true fraction.
        expect(track.array[301].misbRow).toBe(misb[100]);
        expect(track.array[301].misbNextRow).toBe(misb[101]);
        expect(track.array[301].misbFraction).toBeCloseTo(1 / 3, 9);
    });
});

describe("observed fixes and the clock shared by position and attitude", () => {
    const epoch = Date.UTC(2026, 0, 1);
    beforeEach(() => {
        setNodeMan(new CNodeManager());
        setSit({frames: 9, fps: 2, simSpeed: 1, lat: 10, lon: 1, isCustom: true, name: "custom"});
        setGlobalDateTimeNode(new TestDateTimeNode(epoch));
    });

    const rowsFor = altitudes => altitudes.map((alt, i) => {
        const row = makeMISBRow(epoch + 1000 * i, 10, 1, alt);
        row[MISB.PlatformHeadingAngle] = 10 * i;
        return row;
    });
    const angles = track => new CNodeArrayFromMISBColumn({
        id: "heading", misb: track, columnIndex: MISB.PlatformHeadingAngle, degrees: true,
    });
    test.each([false, true])("filter toggle refreshes repaired and rejected heights (HAE %s)", altitudeIsHAE => {
        const rows = rowsFor([100, 500, 100]);
        const data = new CNodeMISBDataTrack({id: "source", misb: rows, altitudeIsHAE});
        data.altitudeOffset = 12;
        const track = new CNodeTrackFromMISB({id: "raw", misb: data});
        const original = track.v(2).lla[2];
        expect(original).toBeCloseTo(data.getAltHAE(1));
        data.filterEnabled = true;
        data.recalculateCascade();
        expect(data.altitudeFixedSlots.has(1)).toBe(true);
        expect(track.v(2).lla[2]).toBeCloseTo(original - 400);
        expect(track.v(2).lla[2]).toBeCloseTo(data.getAltHAE(1));
        data.tryAltitudeFirst = false;
        data.recalculateCascade();
        expect(data.filteredSlots.has(1)).toBe(true);
        expect(track.v(2).misbRow).toBe(rows[0]);
        expect(track.v(2).misbNextRow).toBe(rows[2]);
        expect(track.v(2).lla[2]).toBeCloseTo(original - 400);
        data.filterEnabled = false;
        data.recalculateCascade();
        expect(track.v(2).lla[2]).toBeCloseTo(original);
        expect(rows[1][MISB.SensorTrueAltitude]).toBe(500);
    });

    test("a missing fix does not displace the measured position or direction before a gap", () => {
        const rows = rowsFor([100, 100, null, 100, 100]);
        rows.forEach((row,i) => {
            row[MISB.SensorLongitude] = 1 + Math.min(i, 3) / 1000;
            row[MISB.PlatformHeadingAngle] = [0,10,200,30,30][i];
        });
        const data = new CNodeMISBDataTrack({id:"source", misb:rows});
        const track = new CNodeTrackFromMISB({id:"raw", misb:data});
        expect(track.v(2).lla[1]).toBeCloseTo(1.001, 10);
        expect(track.v(4).lla[1]).toBeCloseTo(1.002, 10);
        expect(track.v(6).lla[1]).toBeCloseTo(1.003, 10);
        expect(angles(track).array).toEqual([0,5,10,15,20,25,30,30,30]);
    });

    test("blank CSV altitude is missing, a recorded zero is valid even as the only fix", () => {
        const rows = parseMISB1CSV([
            ["UnixTimeStamp", "SensorLatitude", "SensorLongitude", "SensorTrueAltitude"],
            ...["", "0", ""].map((h, i) => [String(epoch + 1000*i), "10", "1", h]),
        ]);
        const data = new CNodeMISBDataTrack({id:"source", misb:rows});
        expect(rows.map((_,i) => data.isValid(i))).toEqual([false, true, false]);
        const track = new CNodeTrackFromMISB({id:"raw", misb:data});
        expect(track.getDataFrameSpan()).toEqual({first:1.5, last:2.5});
        expect(track.v(0).position.distanceTo(data.getPosition(1))).toBeLessThan(1e-6);
        expect(track.v(8).misbRow).toBe(rows[1]);
    });

    test.each([MISB.SensorLatitude, MISB.SensorLongitude, MISB.UnixTimeStamp])(
        "blank position or time in column %i stays distinct from a real zero", column => {
            const rows = rowsFor([100,100,100,100]);
            rows.derivedTrack = "target";
            rows[0][column] = 0;
            rows[1][column] = null;
            rows[2][column] = "   ";
            const data = new CNodeMISBDataTrack({id: "sparse", misb: rows});
            for (const check of ["isValid", "_isValidBasic"]) {
                expect(rows.map((_, i) => data[check](i))).toEqual([true, false, false, true]);
            }
        }
    );

    test("out-of-order fixes and duplicate times retain the last valid fix without changing the file", () => {
        const rows = rowsFor([100, 200, 300, 400]);
        rows[2][MISB.UnixTimeStamp] = epoch + 1000;
        const reordered = [rows[3], rows[1], rows[0], rows[2]];
        const data = new CNodeMISBDataTrack({id: "source", misb: reordered, altitudeIsHAE: true});
        const track = new CNodeTrackFromMISB({id: "raw", misb: data});
        expect(track.v(2).misbRow).toBe(rows[2]);
        expect(track.v(4).lla[2]).toBeCloseTo(350);
        expect(data.misb.map(row => row[MISB.SensorTrueAltitude])).toEqual([400,200,100,300]);
    });

    test.each(["timed", "spline"])("%s keeps position and heading from the same last valid fix", method => {
        const rows = rowsFor([100, 200, 300, 400, null]);
        rows.forEach((row, i) => {
            row[MISB.UnixTimeStamp] = epoch + [0, 1, 1, 2, 1][i] * 1000;
            row[MISB.PlatformHeadingAngle] = 10 * (i + 1);
        });
        const data = new CNodeMISBDataTrack({id: "source", misb: [rows[3], rows[1], rows[0], rows[2], rows[4]],
            altitudeIsHAE: true});
        const raw = new CNodeTrackFromMISB({id: "raw", misb: data});
        const lazy = new CNodeLazyMISBFlightTrack({id: "lazy", misb: data});
        const visible = new CNodeSmoothedPositionTrack({id: "visible", source: raw, method, dataTrack: data, copyData: true});
        for (const [f, i] of [[0, 0], [2, 2], [4, 3]]) {
            const expected = LLAToECEF(10, 1, rows[i][MISB.SensorTrueAltitude]);
            expect(data.getPositionAtTime(epoch + 500 * f).distanceTo(expected)).toBeLessThan(1e-6);
            for (const track of [raw, visible, lazy]) expect(track.p(f).distanceTo(expected)).toBeLessThan(1e-6);
        }
        expect(visible.v(2).misbRow[MISB.PlatformHeadingAngle]).toBe(30);
        expect(data.misb.map(row => row[MISB.SensorTrueAltitude])).toEqual([400, 200, 100, 300, null]);
    });

    test.each([[-1, 30], [0, 30], [.25, 25], [.5, 20], [1, 10], [2, 10]])(
        "live and exported FOV agree at a track offset of %s seconds", (seconds, expected) => {
            const rows = rowsFor([100, 100]);
            rows.forEach((row, i) => {
                row[MISB.SensorVerticalFieldofView] = [30, 10][i];
                row[MISB.SensorHorizontalFieldofView] = [60, 20][i];
            });
            const data = new CNodeMISBDataTrack({id: "source", misb: rows});
            const track = new CNodeTrackFromMISB({id: "raw", misb: data});
            data.timeOffset = seconds;
            const frame = track.v(0);
            const csv = track.exportMISBCompliantCSV(true).csv.split("\n")[1].split(",").map(Number);
            expect(extractFOV(frame)).toBeCloseTo(expected, 8);
            expect(frame.vFOV).toBeCloseTo(expected, 8);
            expect(csv[5]).toBeCloseTo(expected, 8);
            expect(csv[4]).toBeCloseTo(2 * expected, 8);
            expect(rows.map(row => row[MISB.SensorVerticalFieldofView])).toEqual([30, 10]);
        });

    test.each([1, -1])("crosses the antimeridian by the short route in direction %i", sign => {
        const rows = rowsFor([100,100]);
        rows[0][MISB.SensorLongitude] = 179.999 * sign;
        rows[1][MISB.SensorLongitude] = -179.999 * sign;
        const data = new CNodeMISBDataTrack({id:"source", misb:rows});
        const track = new CNodeTrackFromMISB({id:"raw", misb:data});
        expect(Math.abs(track.v(1).lla[1])).toBeCloseTo(180, 8);
        expect(track.p(0).distanceTo(track.p(1))).toBeLessThan(110);
        expect(track.p(1).distanceTo(track.p(2))).toBeLessThan(110);
    });

    test("per-frame arrays apply the node's value modifier even without an ECEF field", () => {
        const values = new CNodeArray({id: "scalar", array: [35, 45]});
        values.modify = x => x * 2;
        expect(values.exportArray(true).csv).toContain(`0,${epoch},70\n`);
        const places = new CNodeArray({id: "places", array: [{lla: [10, 20, 30]}, {lla: [40, 50, 60]}]});
        places.modify = ({lla: [lat, lon, alt]}) => ({lla: [lat, lon, alt + 12]});
        expect(places.exportArray(true).csv).toContain(`0,${epoch},10,20,42\n`);
    });

    test.each([.25, 1, 2])("per-frame exports use the displayed UTC shift of %s s, source export stays raw", seconds => {
        const rows = rowsFor([100,100,100]);
        rows.forEach((row,i) => { row[MISB.SensorLongitude] += i * .001; });
        const data = new CNodeMISBDataTrack({id:"source", misb:rows});
        const track = new CNodeTrackFromMISB({id:"raw", misb:data});
        const source = data.exportMISBCSV(true).csv;
        data.timeOffset = seconds;
        const first = exportData => exportData.csv.split("\n")[1].split(",").map(Number);
        const plain = first(track.exportTrackCSV(true));
        const misb = first(track.exportMISBCompliantCSV(true));
        expect(plain[3]).toBeCloseTo(1 + seconds * .001, 8);
        expect(misb[2]).toBeCloseTo(plain[3], 10);
        expect(misb[6]).toBeCloseTo(seconds * 10, 6);
        expect(data.exportMISBCSV(true).csv).toEqual(source);
    });

    test("fractional UTC shift uses the same two fixes for angles and position", () => {
        const rows = rowsFor([100,100,100]);
        rows.forEach((row,i) => { row[MISB.SensorLongitude] += i * .001; });
        const data = new CNodeMISBDataTrack({id:"source", misb:rows});
        const track = new CNodeTrackFromMISB({id:"raw", misb:data});
        data.timeOffset = .25;
        const heading = angles(track);
        expect(track.v(0).lla[1]).toBeCloseTo(1.00025, 10);
        expect(heading.v(0)).toBeCloseTo(2.5);
        expect(heading.v(2)).toBeCloseTo(12.5);
        data.timeOffset = -.25;
        heading.recalculate();
        expect(heading.v(2)).toBeCloseTo(7.5);
    });

    test("at 2x, a one-second shift advances 15 frames on UTC tracks including lazy flight", () => {
        setSit({frames:61, fps:30, simSpeed:2, lat:10, lon:1, isCustom:true, name:"custom"});
        const rows = rowsFor([100,100,100,100,100]);
        rows.forEach((row,i) => { row[MISB.SensorLongitude] += i * .001; });
        const data = new CNodeMISBDataTrack({id:"source", misb:rows});
        data.timeOffset = .4;
        data.getTrackStartTimeOffsetSeconds = () => .6;
        const track = new CNodeTrackFromMISB({id:"raw", misb:data});
        expect(track.getTimeOffsetFrames()).toBe(15);
        expect(track.p(0).distanceTo(data.getPosition(1))).toBeLessThan(1e-6);
        expect(angles(track).v(0)).toBeCloseTo(10);
        const lazy = new CNodeLazyMISBFlightTrack({id:"lazy", misb:data});
        expect(lazy.p(0).distanceTo(data.getPosition(1))).toBeLessThan(1e-6);
    });
});

test.each([true, false])("ground-relative polygon across longitude wrap preserves signed height, cap=%s", showCap => {
    const nodes = new CNodeManager();
    setNodeMan(nodes);
    setSit({frames: 4, fps: 1, simSpeed: 1, lat: 10, lon: 180});
    const ground = jest.fn((position, offset) => {
        const {x, y} = ECEFToLLAVD_radii(position);
        return LLAToECEF(x, y, (Math.abs(y) > 179 ? -30 : 200) + offset);
    });
    nodes.add("TerrainModel", {getPointBelow: ground});
    const track = new CNodeTrackFromLLAArray({id: "polygon", altitudeMode: "relativeToGround", altitudeReference: "MSL", showCap});
    track.setArray([[10,179.9,10],[10,-179.9,10],[11,-179.9,10],[11,179.9,10],[10,179.9,10]]);
    track.recalculate();
    for (let f=0; f<track.frames; f++) expect(ECEFToLLAVD_radii(track.p(f)).z).toBeCloseTo(-20, 5);
    if (showCap) {
        const center = ECEFToLLAVD_radii(ground.mock.calls[0][0]);
        expect(Math.abs(center.y)).toBeCloseTo(180, 6);
        expect(center.x).toBeCloseTo(10.5, 6);
    }
});

test("a backward intersection on the straight line path cannot masquerade as a solved step", () => {
    setSit({lat:0,lon:0,frames:2,fps:1,simSpeed:1});
    const node = {in:{
        LOS: {frames:2, v:f => ({position:new Vector3(6378137,0,0), heading:new Vector3(0,f?-1:1,0)})},
        startDist:{v:()=>1000}, lineHeading:{v:()=>0},
    }};
    CNodeLOSTraverseStraightLine.prototype.recalculate.call(node);
    expect(node.array[1].position.y).toBeCloseTo(-1000);
    expect(node.array[1].bad).toBe(true);
});
