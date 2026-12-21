import {activityStats, clock, compareSighting, parseBearing, wallInstants} from "../tools/shf/sighting.js";
import {compass16} from "../tools/shf/geo.js";

describe("SHF reported bearing", () => {
    test("all 16 compass points round-trip in abbreviated and written forms", () => {
        const words = ["north", "North-NorthEast", "north east", "east northeast",
            "east", "east-southeast", "southeast", "south southeast",
            "south", "south-southwest", "south west", "west southwest",
            "west", "west northwest", "north-west", "north‑northwest"];
        words.forEach((word, i) => {
            const degrees = i * 22.5;
            const abbreviation = compass16(degrees);
            expect(parseBearing(abbreviation)).toBe(degrees);
            expect(parseBearing(abbreviation.toLowerCase())).toBe(degrees);
            expect(parseBearing(" " + word + " ")).toBe(degrees);
        });
    });

    test.each([
        ["", null], ["  ", null], ["0", 0], ["360", 0], ["360.0 °", 0],
        ["090", 90], [" 312.5° ", 312.5], [".5", 0.5],
    ])("parses %j as %s", (input, expected) => {
        expect(parseBearing(input)).toBe(expected);
    });

    test.each(["-1", "360.1", "2e2", "°", "90°W", "NW 315", "east west", "NNEE", "unknown"])(
        "rejects %j instead of treating it as blank", input => expect(parseBearing(input)).toBeNaN()
    );
});

describe("SHF time and bearing comparison", () => {
    const ms = Date.parse("2026-06-21T02:30Z");
    const peak = (seconds, azDeg, visible = true) => ({peakMs: ms + seconds * 1000, azDeg, visible});

    test("multiple peaks in one minute count once, even across north", () => {
        const flares = [peak(-45, 350), peak(-30, 359), peak(-1, 10), peak(-20, 11)];
        const north = compareSighting(flares, ms, 0);
        const south = compareSighting(flares, ms, 180);
        expect(north).toMatchObject({count: 3, activeMinutes: 1, nearest: flares[2]});
        expect(north.label).toBe("Light");
        expect(north.direction).toContain("±10° of 0° true");
        expect(south).toMatchObject({count: 0, activeMinutes: 1, bins: north.bins, detail: north.detail});
        expect(south.title).toMatch(/another direction/);
        expect(compareSighting(flares, ms, null)).toMatchObject({count: 4, direction: ""});
    });

    test.each([
        [0, "None"], [1, "Very light"], [11, "Very light"], [12, "Light"], [59, "Light"],
        [60, "Moderate"], [119, "Moderate"], [120, "Heavy"], [179, "Heavy"], [180, "Major"],
    ])("rates %i predicted flares over an hour as %s, including quiet minutes", (total, label) => {
        const bins = Array(60).fill(0);
        bins[0] = total;
        expect(activityStats(bins)).toMatchObject({rate: total / 60, label, totalPeaks: total});
    });

    test("ground includes both 30-minute edges and ignores the bearing for the rate", () => {
        const flares = [peak(-1801, 45), peak(-1800, 45), peak(1800, 270), peak(1801, 45), peak(15, 45, false)];
        const hour = compareSighting(flares, ms, 45, 30);
        expect(hour).toMatchObject({count: 1, totalPeaks: 2, activeMinutes: 2, rate: 2 / 60});
        expect(hour.bins[0]).toBe(1);
        expect(hour.bins[59]).toBe(1);
        expect(compareSighting(flares, ms, 45)).toMatchObject({totalPeaks: 0, label: "None"});
    });

    test("only visible peaks within five minutes count, including both boundaries", () => {
        const flares = [peak(-301, 0), peak(-300, 0), peak(0, 0, false), peak(300, 0), peak(301, 0)];
        expect(compareSighting(flares, ms, null)).toMatchObject({
            count: 2, activeMinutes: 2, bins: [1,0,0,0,0,0,0,0,0,1],
        });
        expect(compareSighting([peak(900, 0), peak(0, 0, false)], ms, 0)).toMatchObject({
            activeMinutes: 0, count: 0, nearest: null,
        });
    });

    test("ten occupied minutes reach the top of the scale even with no bearing matches", () => {
        const peaks = Array.from({length: 10}, (_, n) => peak((n - 5) * 60, 90));
        expect(compareSighting(peaks, ms, 270)).toMatchObject({activeMinutes: 10, count: 0});
    });

    test("quarter-hour offsets roll across midnight and half-hour transitions round-trip", () => {
        const zone = "Asia/Kathmandu";
        expect(clock(ms, zone).time).toBe("08:15");
        expect(wallInstants(Date.parse("2026-06-21T00:05Z"), zone)).toEqual([Date.parse("2026-06-20T18:20Z")]);
        const island = "Australia/Lord_Howe";
        expect(wallInstants(Date.parse("2026-04-05T01:45Z"), island)).toEqual([
            Date.parse("2026-04-04T14:45Z"), Date.parse("2026-04-04T15:15Z"),
        ]);
        expect(wallInstants(Date.parse("2026-10-04T02:15Z"), island)).toEqual([]);
    });
});
