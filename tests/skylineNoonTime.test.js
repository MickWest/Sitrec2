// Match Skyline sets the time to local noon when a search starts, but only if no time was
// set: a new custom sitch starts at the current time as a placeholder, and at night the look
// view shows the matched terrain black. A time that was set by hand, by the API, or from a
// photo's creation time (EXIF) is left alone. See CNodeDateTime.isDefaultTime() and
// setDefaultTimeToLocalNoon().

import {CNodeDateTime} from "../src/nodes/CNodeDateTime";
import {setSit} from "../src/Globals";
import {par} from "../src/par";

jest.mock("../src/nodes/CNodeViewUI", () => ({forceUpdateUIText: () => {}}));
jest.mock("../src/JetGUI", () => ({updateGUIFrames: () => {}}));
jest.mock("../src/nodes/CNodeFrameSlider", () => ({updateFrameSlider: () => {}}));
jest.mock("../src/showTimingAnalysis", () => ({showTimingAnalysis: () => {}}));
jest.mock("../src/nodes/CNodeDisplaySkyOverlay", () => ({registerLabel3D: () => {}, unregisterLabel3D: () => {}}));

// 21:00 UTC on 6 December is 05:00 on 7 December in Sarawak (UTC+8): night.
const NOW = "2026-12-06T21:00:00.000Z";
const BAKO = {lat: 1.71669, lon: 110.44347};

// As the constructor does for a sitch with no Sit.startTime.
function makePlaceholderNode({zoneFound = true} = {}) {
    const node = Object.create(CNodeDateTime.prototype);
    node.dateTime = {};
    node.populateStartTimeFromUTCString(NOW);
    node.placeholderTimeSerial = node.timeSetSerial;
    node.liveMode = false;
    node.lookCameraLatLon = () => BAKO;
    node.adjustGUIForTimezone = () => {};
    node.recalculateCascade = () => {};
    node.setTimeZoneFromLocation = jest.fn(async () => {
        if (!zoneFound) return null;
        node.timeZoneName = "BJT UTC+8";
        node.timeZoneOffset = 8;
        return "Asia/Kuching";
    });
    return node;
}

beforeEach(() => {
    setSit({fps: 30, simSpeed: 1, lat: 0, lon: 0});
    par.frame = 0;
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("isDefaultTime", () => {
    test("is true for the placeholder time", () => {
        expect(makePlaceholderNode().isDefaultTime()).toBe(true);
    });

    test("is false after the time is set", () => {
        const node = makePlaceholderNode();
        node.setNowDateTime(new Date("2026-12-06T23:00:00Z"));
        expect(node.isDefaultTime()).toBe(false);
    });

    test("is false in Live Mode", () => {
        const node = makePlaceholderNode();
        node.liveMode = true;
        expect(node.isDefaultTime()).toBe(false);
    });

    test("stays true when startup applies the same placeholder time again (index.js)", () => {
        const node = makePlaceholderNode();
        node.populateStartTimeFromUTCString(node.dateStart.toISOString(), true);
        expect(node.isDefaultTime()).toBe(true);
    });

    test("is false after a different start time is applied (?datetime=, a saved sitch)", () => {
        const node = makePlaceholderNode();
        node.populateStartTimeFromUTCString("2022-02-22T12:34:56Z");
        expect(node.isDefaultTime()).toBe(false);
    });

    test("is false for a sitch that named its start time", () => {
        const node = makePlaceholderNode();
        node.placeholderTimeSerial = null;
        expect(node.isDefaultTime()).toBe(false);
    });
});

describe("setDefaultTimeToLocalNoon", () => {
    test("sets 12:00 in the zone at the camera, on the date there", async () => {
        const node = makePlaceholderNode();
        const result = await node.setDefaultTimeToLocalNoon();
        expect(node.setTimeZoneFromLocation).toHaveBeenCalledWith(BAKO.lat, BAKO.lon, expect.any(Date));
        expect(node.dateNow.toISOString()).toBe("2026-12-07T04:00:00.000Z");
        expect(result).toEqual({time: "2026-12-07T04:00:00.000Z", zone: "BJT UTC+8"});
        expect(node.useTimeZone).toBe(true);
    });

    test("does it once: the noon it set is a time that was set", async () => {
        const node = makePlaceholderNode();
        await node.setDefaultTimeToLocalNoon();
        node.setNowDateTime(new Date("2026-12-07T01:00:00Z"));
        expect(await node.setDefaultTimeToLocalNoon()).toBeNull();
        expect(node.dateNow.toISOString()).toBe("2026-12-07T01:00:00.000Z");
    });

    test("leaves a time from a photo's creation time alone", async () => {
        const node = makePlaceholderNode();
        // EXIF and the other file paths set the start time.
        node.setStartDateTime(new Date("2025-09-20T01:50:27Z"));
        expect(await node.setDefaultTimeToLocalNoon()).toBeNull();
        expect(node.dateStart.toISOString()).toBe("2025-09-20T01:50:27.000Z");
        expect(node.setTimeZoneFromLocation).not.toHaveBeenCalled();
    });

    test("leaves a time set while the zone loads", async () => {
        const node = makePlaceholderNode();
        node.setTimeZoneFromLocation = jest.fn(async () => {
            node.setNowDateTime(new Date("2026-12-06T22:00:00Z"));
            return "Asia/Kuching";
        });
        expect(await node.setDefaultTimeToLocalNoon()).toBeNull();
        expect(node.dateNow.toISOString()).toBe("2026-12-06T22:00:00.000Z");
    });

    test("with no zone, uses the mean solar noon of the camera's longitude", async () => {
        const node = makePlaceholderNode({zoneFound: false});
        const result = await node.setDefaultTimeToLocalNoon();
        const solar = node.dateNow.getTime() + BAKO.lon / 15 * 3600000;
        expect(Math.abs(solar - Date.parse("2026-12-07T12:00:00Z"))).toBeLessThanOrEqual(500);
        expect(node.dateNow.getUTCMilliseconds()).toBe(0);
        expect(result.zone).toMatch(/mean solar time/);
    });
});
