/**
 * @jest-environment jsdom
 */
import {CTrackFileMISB} from '../src/TrackFiles/CTrackFileMISB';
import {MISB, MISBFields, misbTagInfo} from '../src/MISBFields';
import fs from 'fs';
import path from 'path';
import csv from '../src/utils/CSVParser';

function parseMISBCSVForTest(csvData) {
    const rows = csvData.length;
    let MISBArray = new Array(rows - 1);
    for (let i = 1; i < rows; i++) {
        MISBArray[i - 1] = new Array(MISBFields).fill(null);
    }
    for (let col = 0; col < csvData[0].length; col++) {
        const header = csvData[0][col].replace(/\s/g, "").toLowerCase();
        const field = Object.keys(MISB).find(key => key.toLowerCase() === header);
        if (field !== undefined && MISB[field] !== undefined) {
            const fieldIndex = MISB[field];
            const tagInfo = misbTagInfo && misbTagInfo[fieldIndex];
            const isNumber = tagInfo ? tagInfo.isNumber : false;
            for (let row = 1; row < rows; row++) {
                let value = csvData[row][col];
                if (value === "null" || value === null || value === "") {
                    value = null;
                } else if (isNumber) {
                    value = Number(value);
                }
                MISBArray[row - 1][fieldIndex] = value;
            }
        }
    }
    return MISBArray;
}

function createTestMISBArray(withCenter = false, withAngles = false, withTruth = false) {
    const rows = [];
    for (let i = 0; i < 10; i++) {
        const row = new Array(MISBFields).fill(null);
        row[MISB.UnixTimeStamp] = 1609459200000 + i * 1000;
        row[MISB.SensorLatitude] = 40.0 + i * 0.001;
        row[MISB.SensorLongitude] = -104.0 + i * 0.001;
        row[MISB.SensorTrueAltitude] = 1000 + i * 10;
        if (withCenter) {
            row[MISB.FrameCenterLatitude] = 40.1 + i * 0.001;
            row[MISB.FrameCenterLongitude] = -104.1 + i * 0.001;
            row[MISB.FrameCenterElevation] = 500 + i * 5;
        }
        if (withTruth) {
            row[MISB.TruthLatitude] = 40.2 + i * 0.001;
            row[MISB.TruthLongitude] = -104.2 + i * 0.001;
            row[MISB.TruthAltitude] = 600 + i * 5;
            row[MISB.TruthHeading] = 45;
            row[MISB.TruthSpeed] = 100;
        }
        if (withAngles) {
            row[MISB.PlatformHeadingAngle] = 90 + i;
            row[MISB.PlatformPitchAngle] = 5 + i * 0.1;
            row[MISB.PlatformRollAngle] = i * 0.5;
            row[MISB.SensorRelativeAzimuthAngle] = 180;
            row[MISB.SensorRelativeElevationAngle] = -30;
            row[MISB.SensorRelativeRollAngle] = 0;
            row[MISB.SensorVerticalFieldofView] = 30;
        }
        row[MISB.PlatformTailNumber] = "N12345";
        rows.push(row);
    }
    return rows;
}

describe('CTrackFileMISB', () => {
    let misbArray;
    let trackFile;
    let misbWithCenter;
    let trackFileWithCenter;

    beforeAll(() => {
        misbArray = createTestMISBArray(false, true);
        trackFile = new CTrackFileMISB(misbArray);
        misbWithCenter = createTestMISBArray(true, true);
        trackFileWithCenter = new CTrackFileMISB(misbWithCenter);
    });

    test('MISB imports keep recorded camera angles with or without video timestamps', () => {
        const rows = createTestMISBArray(false, true);
        rows.pesPTSus = rows.map((_, i) => i * 1e6 / 30);
        expect(new CTrackFileMISB(rows).anglesSmoothing()).toBe(0);
        expect(trackFile.anglesSmoothing()).toBe(0);
        rows.pesPTSus = rows.map(() => null);
        expect(new CTrackFileMISB(rows).anglesSmoothing()).toBe(0);
    });

    test("sparse center and target tracks skip bad fixes and retain the matching PTS", () => {
        const rows = createTestMISBArray();
        rows.pesPTSus = rows.map((_, i) => i * 1000000);
        const fixes = [[0, 0], [0, -104], [NaN, 4], [45, 0], [91, 0], [30, Infinity],
            ["N/A", "N/A"], ["0", "0"], [40, -104], [null, 30]];
        rows.forEach((row, i) => {
            [row[MISB.FrameCenterLatitude], row[MISB.FrameCenterLongitude]] = fixes[i];
            [row[MISB.TargetLocationLatitude], row[MISB.TargetLocationLongitude]] = fixes[i];
            row[MISB.TargetLocationElevation] = i === 8 ? NaN : 0;
        });
        const file = new CTrackFileMISB(rows);
        expect(file.getTrackCount()).toBe(3);
        expect(file.toMISB(1).pesPTSus).toEqual([1000000, 3000000, 8000000]);
        expect(file.toMISB(2).pesPTSus).toEqual([1000000, 3000000]);
        expect(file.toMISB(0)).toHaveLength(10);
    });

    describe('canHandle', () => {
        test('returns true for valid MISB array data', () => {
            expect(CTrackFileMISB.canHandle('test.klv', misbArray)).toBe(true);
        });

        test('returns false for empty array', () => {
            expect(CTrackFileMISB.canHandle('test.klv', [])).toBe(false);
        });

        test('returns false for null data', () => {
            expect(CTrackFileMISB.canHandle('test.klv', null)).toBe(false);
        });

        test('returns false for string data', () => {
            expect(CTrackFileMISB.canHandle('test.klv', 'not an array')).toBe(false);
        });

        test('returns false for object data', () => {
            expect(CTrackFileMISB.canHandle('test.klv', {kml: {}})).toBe(false);
        });
    });

    describe('doesContainTrack', () => {
        test('returns true for valid MISB data', () => {
            expect(trackFile.doesContainTrack()).toBe(true);
        });

        test('returns false for empty array', () => {
            const emptyTrack = new CTrackFileMISB([]);
            expect(emptyTrack.doesContainTrack()).toBe(false);
        });

        test('returns false for null data', () => {
            const nullTrack = new CTrackFileMISB(null);
            expect(nullTrack.doesContainTrack()).toBe(false);
        });
    });

    describe('toMISB', () => {
        test('returns MISB array for track index 0', () => {
            const misb = trackFile.toMISB(0);
            expect(Array.isArray(misb)).toBe(true);
            expect(misb.length).toBeGreaterThan(0);
        });

        test('track index 0 returns the original data', () => {
            const misb = trackFile.toMISB(0);
            expect(misb).toBe(misbArray);
        });

        test('first entry has sensor latitude', () => {
            const misb = trackFile.toMISB(0);
            expect(misb[0][MISB.SensorLatitude]).toBeDefined();
            expect(typeof misb[0][MISB.SensorLatitude]).toBe('number');
        });

        test('first entry has sensor longitude', () => {
            const misb = trackFile.toMISB(0);
            expect(misb[0][MISB.SensorLongitude]).toBeDefined();
            expect(typeof misb[0][MISB.SensorLongitude]).toBe('number');
        });

        test('first entry has timestamp', () => {
            const misb = trackFile.toMISB(0);
            expect(misb[0][MISB.UnixTimeStamp]).toBeDefined();
        });

        test('returns false for invalid track index', () => {
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const result = trackFile.toMISB(99);
            expect(result).toBe(false);
            warnSpy.mockRestore();
        });

        test('returns false for negative track index', () => {
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const result = trackFile.toMISB(-1);
            expect(result).toBe(false);
            warnSpy.mockRestore();
        });
    });

    describe('target track (ST 0601 tags 40/41/42)', () => {
        // Build rows carrying Target Location. `elevationRows` picks which rows
        // get tag 42, so the optional-elevation cases are expressible.
        const withTarget = (elevationRows = null) => {
            const rows = createTestMISBArray(true, true);
            rows.forEach((row, i) => {
                row[MISB.TargetLocationLatitude] = 40.3 + i * 0.001;
                row[MISB.TargetLocationLongitude] = -104.3 + i * 0.001;
                if (elevationRows === null || elevationRows.includes(i)) {
                    row[MISB.TargetLocationElevation] = 4600 + i;
                }
            });
            return new CTrackFileMISB(rows);
        };

        test('only a matching synthetic stream promotes Target to ground truth', () => {
            const tf = withTarget();
            const rows = tf.data;
            rows.klvStreamType = 0x15;
            rows.pesPTSus = rows.map((row, i) => {
                row[MISB.PlatformTailNumber] = null;
                row[MISB.UASDatalinkLSVersionNumber] = 13;
                row[MISB.SlantRange] = 500;
                row[MISB.PlatformHeadingAngle] = row[MISB.PlatformPitchAngle] = row[MISB.PlatformRollAngle] = 0;
                row[MISB.UnixTimeStamp] = 1609459200000000 + i * 40000;
                return i * 40000;
            });
            expect(tf.isGroundTruthTrack(1)).toBe(false);
            expect(tf.anglesSmoothing(0)).toBe(0);
            expect(tf.trackIsTruth(2)).toBe(true);
            expect(tf.isGroundTruthTrack(2)).toBe(true);
            rows.pesPTSus[3] += 100;
            expect(tf.trackIsTruth(2)).toBe(false);
            rows.pesPTSus[3] -= 100;
            rows[0][MISB.PlatformTailNumber] = 'N12345';
            expect(tf.trackIsTruth(2)).toBe(false);
            rows[0][MISB.MissionID] = 'BotBench synthetic example';
            expect(tf.trackIsTruth(2)).toBe(true);
            rows[0][MISB.TruthLatitude] = 40;
            rows[0][MISB.TruthLongitude] = -100;
            expect(tf.trackIsTruth(2)).toBe(true); // explicit Truth
            expect(tf.trackIsTruth(3)).toBe(false); // Target
        });

        test('adds a Target sub-track AFTER Center, so existing indices do not move', () => {
            const tf = withTarget();
            expect(tf.getTrackCount()).toBe(3);
            expect(tf.getShortName(1)).toMatch(/^Center_/);
            expect(tf.getShortName(2)).toMatch(/^Target_/);
        });

        test('carries the target position, not the frame centre', () => {
            const target = withTarget().toMISB(2);
            expect(target).toHaveLength(10);
            expect(target[0][MISB.SensorLatitude]).toBeCloseTo(40.3, 6);
            expect(target[0][MISB.SensorTrueAltitude]).toBe(4600);
        });

        test('is the observed target, never ground truth', () => {
            const tf = withTarget();
            // Truth would put the answer-key marker on what is, in a real
            // capture, the platform's own estimate.
            expect(tf.trackIsTruth(2)).toBe(false);
            expect(tf.isGroundTruthTrack(2)).toBe(false);
            // Still supplementary: it shares the sensor's file, so it must stay
            // out of closest-approach timing.
            expect(tf.isSupplementaryTrack(2)).toBe(true);
            expect(tf.cpaCandidate(2)).toBe(false);
        });

        test('is drawn, unlike the Center track it sits beside', () => {
            const tf = withTarget();
            expect(tf.supplementaryTrackIsObject(2)).toBe(true);
            // The frame centre is a point on the ground, not an object.
            expect(tf.supplementaryTrackIsObject(1)).toBe(false);
        });

        test('declares NO track role, so switch auto-selection is untouched', () => {
            // Regression guard. Declaring the target through trackRoleHint puts
            // TrackManager into role-based auto-selection for the whole file,
            // and the roleless sensor track then selects into no switch at all:
            // cameraTrackSwitch stayed on fixedCamera while targetTrackSwitch
            // held the imported target, so the view never followed the sensor.
            // Visibility is settled by supplementaryTrackIsObject instead.
            const tf = withTarget();
            for (let i = 0; i < tf.getTrackCount(); i++) {
                expect(tf.trackRoleHint(i)).toBe(null);
            }
        });

        test('skips a row whose optional elevation is absent rather than placing it at 0 m', () => {
            const target = withTarget([0, 1, 2]).toMISB(2);
            expect(target).toHaveLength(3);
            expect(target.every(row => row[MISB.SensorTrueAltitude] >= 4600)).toBe(true);
        });

        test('advertises no Target sub-track when no row has an elevation', () => {
            const tf = withTarget([]);
            expect(tf.getTrackCount()).toBe(2);
            expect(tf.getShortName(1)).toMatch(/^Center_/);
        });
    });

    describe('center track (index 1)', () => {
        test('trackFile without center has 1 track', () => {
            expect(trackFile._hasCenter()).toBe(false);
            expect(trackFile.getTrackCount()).toBe(1);
        });

        test('trackFileWithCenter has 2 tracks', () => {
            expect(trackFileWithCenter._hasCenter()).toBe(true);
            expect(trackFileWithCenter.getTrackCount()).toBe(2);
        });

        test('toMISB(1) returns center data with correct values', () => {
            const centerMisb = trackFileWithCenter.toMISB(1);
            expect(Array.isArray(centerMisb)).toBe(true);
            expect(centerMisb.length).toBe(10);
            expect(centerMisb[0][MISB.SensorLatitude]).toBeCloseTo(40.1, 3);
            expect(centerMisb[0][MISB.SensorLongitude]).toBeCloseTo(-104.1, 3);
            expect(centerMisb[0][MISB.SensorTrueAltitude]).toBe(500);
        });

        test('marks the center rows as derived, and the source rows as not', () => {
            expect(trackFileWithCenter.toMISB(1).derivedTrack).toBe("center");
            expect(trackFileWithCenter.toMISB(0).derivedTrack).toBeUndefined();
        });

        test('copies the source stream ids onto the center rows', () => {
            const rows = createTestMISBArray(true, true);
            rows.klvPid = 4098;
            rows.klvStreamIndex = 3;
            rows.klvStreamType = 0x15;
            const center = new CTrackFileMISB(rows).toMISB(1);
            expect(center).toMatchObject({klvPid: 4098, klvStreamIndex: 3, klvStreamType: 0x15});
            expect(trackFileWithCenter.toMISB(1).klvPid).toBeUndefined();
        });

        test('keeps the stream ids on the rows of a multi-TrackID file', () => {
            const rows = createTestMISBArray(false, false);
            rows.forEach((row, i) => { row[MISB.TrackID] = i % 2 === 0 ? "5" : "7"; });
            rows.klvPid = 4098;
            rows.tsIds = {pesStreamIds: [0xFC]};
            rows.klvDecodeStats = {packets: 2};
            rows.sourceFile = "falls.ts";
            const file = new CTrackFileMISB(rows);
            expect(file.getTrackCount()).toBe(2);
            const second = file.toMISB(1);
            expect(second.every(row => row[MISB.TrackID] === "7")).toBe(true);
            expect(second).toMatchObject({klvPid: 4098, tsIds: {pesStreamIds: [0xFC]}, klvDecodeStats: {packets: 2}, sourceFile: "falls.ts"});
            expect(second.derivedTrack).toBeUndefined();
        });

        test('toMISB(1) returns false for track without center', () => {
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const result = trackFile.toMISB(1);
            expect(result).toBe(false);
            warnSpy.mockRestore();
        });

        test('toMISB(1) preserves FrameCenter tag 78 (HAE) when tag 25 is absent', () => {
            // Frame center has ONLY FrameCenterHeightAboveEllipsoid (tag 78, HAE), no
            // FrameCenterElevation (tag 25). The HAE value must be kept in the
            // ellipsoid-height column (not lost as SensorTrueAltitude = 0).
            const rows = [];
            for (let i = 0; i < 3; i++) {
                const row = new Array(MISBFields).fill(null);
                row[MISB.UnixTimeStamp] = 1609459200000 + i * 1000;
                row[MISB.SensorLatitude] = 40.0 + i * 0.001;
                row[MISB.SensorLongitude] = -104.0 + i * 0.001;
                row[MISB.SensorTrueAltitude] = 1000 + i * 10;
                row[MISB.FrameCenterLatitude] = 40.1 + i * 0.001;
                row[MISB.FrameCenterLongitude] = -104.1 + i * 0.001;
                row[MISB.FrameCenterHeightAboveEllipsoid] = 480 + i * 5; // tag 78, no tag 25
                rows.push(row);
            }
            const tf = new CTrackFileMISB(rows);
            const centerMisb = tf.toMISB(1);
            expect(centerMisb[0][MISB.SensorEllipsoidHeight]).toBe(480);   // HAE preserved
            expect(centerMisb[0][MISB.SensorTrueAltitude]).toBe(null);     // not a bogus 0
        });
    });

    describe('truth track', () => {
        let misbWithTruth;
        let trackFileWithTruth;
        let misbWithCenterAndTruth;
        let trackFileWithCenterAndTruth;

        beforeAll(() => {
            misbWithTruth = createTestMISBArray(false, false, true);
            trackFileWithTruth = new CTrackFileMISB(misbWithTruth);
            misbWithCenterAndTruth = createTestMISBArray(true, false, true);
            trackFileWithCenterAndTruth = new CTrackFileMISB(misbWithCenterAndTruth);
        });

        test('trackFile without truth has no truth track', () => {
            expect(trackFile._hasTruth()).toBe(false);
            expect(trackFileWithCenter._hasTruth()).toBe(false);
        });

        test('truth-only file has 2 tracks, truth at index 1', () => {
            expect(trackFileWithTruth._hasTruth()).toBe(true);
            expect(trackFileWithTruth.getTrackCount()).toBe(2);
            const truthMisb = trackFileWithTruth.toMISB(1);
            expect(truthMisb.length).toBe(10);
            expect(truthMisb[0][MISB.SensorLatitude]).toBeCloseTo(40.2, 3);
            expect(truthMisb[0][MISB.SensorLongitude]).toBeCloseTo(-104.2, 3);
            // truth_alt defaults to feet: 600 ft → 182.88 m
            expect(truthMisb[0][MISB.SensorTrueAltitude]).toBeCloseTo(600 * 0.3048, 6);
            expect(truthMisb[0][MISB.UnixTimeStamp]).toBe(1609459200000);
        });

        test('center + truth file has 3 tracks: sensor, center, truth', () => {
            expect(trackFileWithCenterAndTruth.getTrackCount()).toBe(3);
            const centerMisb = trackFileWithCenterAndTruth.toMISB(1);
            expect(centerMisb[0][MISB.SensorLatitude]).toBeCloseTo(40.1, 3);
            const truthMisb = trackFileWithCenterAndTruth.toMISB(2);
            expect(truthMisb[0][MISB.SensorLatitude]).toBeCloseTo(40.2, 3);
            expect(truthMisb[0][MISB.SensorTrueAltitude]).toBeCloseTo(600 * 0.3048, 6);
        });

        test('truth track has ambiguous altitude units; other tracks do not', () => {
            expect(trackFileWithCenterAndTruth.hasAmbiguousAltitudeUnits(0)).toBe(false);
            expect(trackFileWithCenterAndTruth.hasAmbiguousAltitudeUnits(1)).toBe(false); // center
            expect(trackFileWithCenterAndTruth.hasAmbiguousAltitudeUnits(2)).toBe(true);  // truth
            expect(trackFileWithTruth.hasAmbiguousAltitudeUnits(1)).toBe(true);           // truth, no center
            expect(trackFileWithCenter.hasAmbiguousAltitudeUnits(1)).toBe(false);
        });

        test('setSourceAltitudeMeters(true) re-derives truth altitude as meters', () => {
            const misb = createTestMISBArray(false, false, true);
            const tf = new CTrackFileMISB(misb);
            // default = feet
            expect(tf.getSourceAltitudeMeters(1)).toBe(false);
            expect(tf.toMISB(1)[0][MISB.SensorTrueAltitude]).toBeCloseTo(600 * 0.3048, 6);
            // meters ON: raw value passes through
            tf.setSourceAltitudeMeters(1, true);
            expect(tf.toMISB(1)[0][MISB.SensorTrueAltitude]).toBe(600);
            // back to feet
            tf.setSourceAltitudeMeters(1, false);
            expect(tf.toMISB(1)[0][MISB.SensorTrueAltitude]).toBeCloseTo(600 * 0.3048, 6);
        });

        test('getShortName prefixes derived tracks by type', () => {
            expect(trackFileWithCenterAndTruth.getShortName(0)).toBe('N12345');
            expect(trackFileWithCenterAndTruth.getShortName(1)).toBe('Center_N12345');
            expect(trackFileWithCenterAndTruth.getShortName(2)).toBe('Truth_N12345');
            expect(trackFileWithTruth.getShortName(1)).toBe('Truth_N12345');
        });

        test('hasMoreTracks iterates through all three tracks', () => {
            expect(trackFileWithCenterAndTruth.hasMoreTracks(0)).toBe(true);
            expect(trackFileWithCenterAndTruth.hasMoreTracks(1)).toBe(true);
            expect(trackFileWithCenterAndTruth.hasMoreTracks(2)).toBe(false);
        });

        test('getImportTrackCount stays 1 so no multi-track picker appears', () => {
            expect(trackFileWithCenterAndTruth.getImportTrackCount()).toBe(1);
            expect(trackFileWithCenter.getImportTrackCount()).toBe(1);
        });

        test('derived tracks are supplementary', () => {
            expect(trackFileWithCenterAndTruth.isSupplementaryTrack(0)).toBe(false);
            expect(trackFileWithCenterAndTruth.isSupplementaryTrack(1)).toBe(true);
            expect(trackFileWithCenterAndTruth.isSupplementaryTrack(2)).toBe(true);
        });

        test('rows without truth lat/lon are skipped', () => {
            const sparse = createTestMISBArray(false, false, true);
            sparse[0][MISB.TruthLatitude] = null;
            sparse[3][MISB.TruthLongitude] = null;
            const tf = new CTrackFileMISB(sparse);
            expect(tf._hasTruth()).toBe(true);
            const truthMisb = tf.toMISB(1);
            expect(truthMisb.length).toBe(8);
        });

        test('missing truth_alt falls back to 0', () => {
            const noAlt = createTestMISBArray(false, false, true);
            for (const row of noAlt) row[MISB.TruthAltitude] = null;
            const tf = new CTrackFileMISB(noAlt);
            const truthMisb = tf.toMISB(1);
            expect(truthMisb[0][MISB.SensorTrueAltitude]).toBe(0);
        });

        test('truth detection scans past leading rows without truth data', () => {
            const lateTruth = createTestMISBArray(false, false, true);
            for (let i = 0; i < 5; i++) {
                lateTruth[i][MISB.TruthLatitude] = null;
                lateTruth[i][MISB.TruthLongitude] = null;
            }
            const tf = new CTrackFileMISB(lateTruth);
            expect(tf._hasTruth()).toBe(true);
            expect(tf.toMISB(1).length).toBe(5);
        });
    });

    describe('getShortName', () => {
        test('prioritizes tail number over filename for track 0', () => {
            const name = trackFile.getShortName(0, 'Truck.klv');
            expect(name).toBe('N12345');
        });

        test('returns Center_ prefix with tail number for track 1', () => {
            const name = trackFileWithCenter.getShortName(1, 'Truck.klv');
            expect(name).toBe('Center_N12345');
        });

        test('uses tail number if available and no filename', () => {
            const name = trackFile.getShortName(0, '');
            expect(name).toBe('N12345');
        });

        test('falls back to filename if no tail number', () => {
            const noTailMisb = createTestMISBArray(false, false);
            noTailMisb[0][MISB.PlatformTailNumber] = null;
            const noTailFile = new CTrackFileMISB(noTailMisb);
            const name = noTailFile.getShortName(0, 'Truck.klv');
            expect(name).toBe('Truck');
        });

        test('returns default name if no tail number and no filename', () => {
            const noTailMisb = createTestMISBArray(false, false);
            noTailMisb[0][MISB.PlatformTailNumber] = null;
            const noTailFile = new CTrackFileMISB(noTailMisb);
            const name = noTailFile.getShortName(0, '');
            expect(name).toBe('MISB Track');
        });
    });

    // The display name of a track from a TS stream: "S<n> LS<v>", then the tail number
    // or the derived kind (MISBStreamTrackName.js). The short name does not change.
    describe('getDefaultDisplayName', () => {
        // A stream as the TS demux gives it: ffprobe #0:<index>, PID, tag 65 in each row.
        const fromTS = ({index = 1, version = 7, tail = 'AF00371', target = false} = {}) => {
            const rows = createTestMISBArray(true, false);
            rows.forEach((row, i) => {
                row[MISB.UASDatalinkLSVersionNumber] = version;
                row[MISB.PlatformTailNumber] = tail;
                if (target) {
                    row[MISB.TargetLocationLatitude] = 40.3 + i * 0.001;
                    row[MISB.TargetLocationLongitude] = -104.3 + i * 0.001;
                    row[MISB.TargetLocationElevation] = 4600;
                }
            });
            rows.klvPid = 0x100 + index;
            rows.klvStreamIndex = index;
            return new CTrackFileMISB(rows);
        };

        test('names the platform track by stream, tag 65 and tail number', () => {
            const tf = fromTS();
            expect(tf.getDefaultDisplayName(0)).toBe('S1 LS7 AF00371');
            expect(tf.getStreamNameParts(0)).toEqual({stream: 1, version: 7, tail: 'AF00371', kind: null});
        });

        test('names a derived track by its kind, not the tail number', () => {
            const tf = fromTS({index: 0, version: 5, target: true});
            expect(tf.getDefaultDisplayName(1)).toBe('S0 LS5 Frame Center');
            expect(tf.getDefaultDisplayName(2)).toBe('S0 LS5 Target Location');
        });

        test('names a platform track with no tail number "Platform"', () => {
            expect(fromTS({index: 0, version: 5, tail: null}).getDefaultDisplayName(0)).toBe('S0 LS5 Platform');
        });

        test('does not change the short name, which is a key', () => {
            const tf = fromTS();
            expect(tf.getShortName(0, 'clip.mpg_klv_257.klv')).toBe('AF00371');
            expect(tf.getShortName(1, 'clip.mpg_klv_257.klv')).toBe('Center_AF00371');
        });

        test('gives no name for a file that is not from a TS', () => {
            expect(trackFile.getDefaultDisplayName(0)).toBeNull();
            expect(trackFile.getStreamNameParts(0)).toBeNull();
        });
    });

    describe('hasMoreTracks', () => {
        test('returns false for track 0 if no center track', () => {
            expect(trackFile.hasMoreTracks(0)).toBe(false);
        });

        test('returns true for track 0 if has center track', () => {
            expect(trackFileWithCenter.hasMoreTracks(0)).toBe(true);
        });

        test('returns false for last track', () => {
            expect(trackFileWithCenter.hasMoreTracks(1)).toBe(false);
        });
    });

    describe('getTrackCount', () => {
        test('returns 1 without center track', () => {
            expect(trackFile.getTrackCount()).toBe(1);
        });

        test('returns 2 with center track', () => {
            expect(trackFileWithCenter.getTrackCount()).toBe(2);
        });
    });

    describe('angle data detection', () => {
        test('_hasAngles returns true for data with angles', () => {
            expect(trackFile._hasAngles()).toBe(true);
        });

        test('_hasAngles returns false for data without angles', () => {
            const noAnglesMisb = createTestMISBArray(false, false);
            const noAnglesFile = new CTrackFileMISB(noAnglesMisb);
            expect(noAnglesFile._hasAngles()).toBe(false);
        });

        test('_hasFOV returns true for data with FOV', () => {
            expect(trackFile._hasFOV()).toBe(true);
        });

        test('_hasFOV returns false for data without FOV', () => {
            const noFOVMisb = createTestMISBArray(false, false);
            const noFOVFile = new CTrackFileMISB(noFOVMisb);
            expect(noFOVFile._hasFOV()).toBe(false);
        });
    });

    describe('extractObjects', () => {
        test('does not throw', () => {
            expect(() => trackFile.extractObjects()).not.toThrow();
        });
    });
});

describe('CTrackFileMISB exported CSV comparison', () => {
    const csvPath = path.join(__dirname, '../data/test/MISB-DATATrackData_N97826.csv');

    let csvMisb;
    let csvTrackFile;

    beforeAll(() => {
        const csvText = fs.readFileSync(csvPath, 'utf-8');
        const csvParsed = csv.toArrays(csvText);
        csvMisb = parseMISBCSVForTest(csvParsed);
        csvTrackFile = new CTrackFileMISB(csvMisb);
    });

    test('CSV file loads successfully', () => {
        expect(csvMisb).toBeDefined();
        expect(csvMisb.length).toBeGreaterThan(0);
    });

    test('CSV has expected number of rows (711 from the exported KLV)', () => {
        expect(csvMisb.length).toBe(711);
    });

    test('CSV has valid timestamps', () => {
        expect(Number(csvMisb[0][MISB.UnixTimeStamp])).toBe(1348087826484970);
    });

    test('CSV has valid sensor positions', () => {
        expect(Number(csvMisb[0][MISB.SensorLatitude])).toBeCloseTo(41.09574003196121, 10);
        expect(Number(csvMisb[0][MISB.SensorLongitude])).toBeCloseTo(-104.87021569389394, 10);
        expect(Number(csvMisb[0][MISB.SensorTrueAltitude])).toBeCloseTo(2933.0312046997788, 6);
    });

    test('CSV has valid center positions', () => {
        expect(Number(csvMisb[0][MISB.FrameCenterLatitude])).toBeCloseTo(41.10680242586267, 10);
        expect(Number(csvMisb[0][MISB.FrameCenterLongitude])).toBeCloseTo(-104.85100629965356, 10);
    });

    test('CSV has valid platform angles', () => {
        expect(Number(csvMisb[0][MISB.PlatformHeadingAngle])).toBeCloseTo(157.60128175783933, 10);
        expect(Number(csvMisb[0][MISB.PlatformPitchAngle])).toBeCloseTo(3.390606402783291, 10);
        expect(Number(csvMisb[0][MISB.PlatformRollAngle])).toBeCloseTo(-6.491286965544603, 10);
    });

    test('CSV has valid sensor angles', () => {
        expect(Number(csvMisb[0][MISB.SensorRelativeAzimuthAngle])).toBeCloseTo(254.25000015978006, 10);
        expect(Number(csvMisb[0][MISB.SensorRelativeElevationAngle])).toBeCloseTo(-20.38281248900239, 10);
    });

    test('CSV has valid FOV', () => {
        expect(Number(csvMisb[0][MISB.SensorVerticalFieldofView])).toBeCloseTo(1.7221332112611583, 10);
    });

    test('CSV has tail number N97826', () => {
        expect(csvMisb[0][MISB.PlatformTailNumber]).toBe('N97826');
    });

    test('CTrackFileMISB detects center track', () => {
        expect(csvTrackFile.getTrackCount()).toBe(2);
        expect(csvTrackFile.hasMoreTracks(0)).toBe(true);
        expect(csvTrackFile.hasMoreTracks(1)).toBe(false);
    });

    test('CTrackFileMISB detects angles', () => {
        expect(csvTrackFile._hasAngles()).toBe(true);
    });

    test('CTrackFileMISB detects FOV', () => {
        expect(csvTrackFile._hasFOV()).toBe(true);
    });

    test('toMISB(0) returns original data', () => {
        const track0 = csvTrackFile.toMISB(0);
        expect(track0.length).toBe(711);
        expect(track0).toBe(csvMisb);
    });

    test('toMISB(1) returns center track with promoted lat/lon', () => {
        const centerTrack = csvTrackFile.toMISB(1);
        expect(centerTrack.length).toBeGreaterThan(0);
        expect(Number(centerTrack[0][MISB.SensorLatitude])).toBeCloseTo(41.10680242586267, 10);
        expect(Number(centerTrack[0][MISB.SensorLongitude])).toBeCloseTo(-104.85100629965356, 10);
    });

    test('getShortName returns tail number N97826', () => {
        expect(csvTrackFile.getShortName(0)).toBe('N97826');
    });

    test('getShortName returns Center_N97826 for track 1', () => {
        expect(csvTrackFile.getShortName(1)).toBe('Center_N97826');
    });
});
