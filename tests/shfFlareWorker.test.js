import {execFileSync} from "child_process";
import path from "path";

// Raw SHF modules use top-level await. Run the actual worker and its bundled
// propagator in Node with just the worker message interface supplied here.
const center = Date.parse("2026-10-01T01:59:36Z");
const hour = 3600000;
const fixed = {mode: "fixed", lat: 39, lon: -75, startMs: center};
const report = {...fixed, reportWindowSec: 3600};
// Two synthetic passes from SHF. The second flare first appears as a faint
// tail in an overlap, then reaches its visible peak in the adjacent chunk.
const orbits = `SYNTH-STARLINK 260
1 80260U 26001A   26274.08333333  .00000000  00000-0  00000-0 0  9992
2 80260  53.1545 250.0333 0001000   0.0000  64.1834 15.34697100000000
SYNTH-STARLINK 1062
1 81062U 26001A   26274.08333333  .00000000  00000-0  00000-0 0  9993
2 81062  53.1572 168.8311 0001000   0.0000 128.3246 15.69611902000007`;

function runWorker(script) {
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", `
        let result, progress = 0;
        const previews = [];
        globalThis.self = {postMessage(m) {
            if (m.type === "progress") progress = m.fraction;
            if (m.type === "activity") previews.push({bins: m.bins, progress});
            if (m.type === "result" || m.type === "error") result = m;
        }};
        await import("./flareWorker.js");
        ${script}
    `], {cwd: path.resolve(__dirname, "../tools/shf"), encoding: "utf8", env: {...process.env, TZ: "Asia/Tokyo"}});
    return JSON.parse(out);
}

function scan(req, tleText = orbits) {
    return runWorker(`
        self.onmessage({data: ${JSON.stringify({req, tleText})}});
        console.log(JSON.stringify(result));
    `);
}

test.each([
    ["JFK", "2026-12-18T12:00", "2026-12-18T17:00Z", false],
    ["DAY", "2026-06-20T22:30", "2026-06-21T02:30Z", true],
])("%s at %s local stays quiet in the entered window", (code, wall, utc, inBand) => {
    const {instants, stats, comparison} = runWorker(`
        import {readFileSync} from "node:fs";
        import {wallInstants, compareSighting} from "./sighting.js";
        import {generateDummyTLE} from "./dummyTLE.js";
        const airports = JSON.parse(readFileSync("airports.json", "utf8"));
        const {lat, lon, tz} = airports.find(a => a.iata === "${code}");
        const instants = wallInstants(Date.parse("${wall}Z"), tz);
        const [startMs] = instants;
        const req = {mode: "fixed", lat, lon, altKm: 0, startMs, reportWindowSec: 3600};
        self.onmessage({data: {req, tleText: generateDummyTLE(new Date(startMs))}});
        if (result.type === "error") throw new Error(result.message);
        const comparison = compareSighting(result.flares, startMs, null, 30);
        console.log(JSON.stringify({instants, stats: result.stats, comparison}));
    `);
    const ms = Date.parse(utc);
    expect(instants).toEqual([ms]);
    expect(stats).toMatchObject({
        searchedFromMs: ms - hour, sessionStartMs: ms - hour, sessionEndMs: ms + hour,
        scannedSessions: 1, exhausted: false, flares: 0,
    });
    expect(stats.satsTotal).toBeGreaterThan(0);
    expect(stats.productiveSteps > 0).toBe(inBand);
    expect(comparison).toMatchObject({count: 0, activeMinutes: 0});
}, 30000);

// These are synthetic model fixtures, independent of the device time zone
// and the current satellite feed. LCY covers both occurrences of local 01:30.
test.each([
    {code: "MIA", wall: "2026-06-19T00:12", utc: "2026-06-19T04:12Z", bearing: 335,
        minutes: 60, peaks: 450, matches: 410, nearMinutes: 10, nearPeaks: 82, wider: 687},
    {code: "MIA", wall: "2026-06-19T12:12", utc: "2026-06-19T16:12Z",
        minutes: 0, peaks: 0, nearMinutes: 0, nearPeaks: 0, wider: 0},
    {code: "LCY", wall: "2026-10-25T01:30", utc: "2026-10-25T00:30Z",
        minutes: 0, peaks: 0, nearMinutes: 0, nearPeaks: 0, wider: 8},
    {code: "LCY", wall: "2026-10-25T01:30", utc: "2026-10-25T01:30Z", occurrence: 1,
        minutes: 26, peaks: 34, nearMinutes: 5, nearPeaks: 5, wider: 64},
])("$code $wall ($utc) previews the central hour of a ground report", fixture => {
    const {code, wall, utc, bearing = null, occurrence = 0, minutes, peaks, matches = peaks, nearMinutes, nearPeaks, wider} = fixture;
    const {startMs, comparison, near, previews, visible} = runWorker(`
        import {readFileSync} from "node:fs";
        import {wallInstants, compareSighting} from "./sighting.js";
        import {generateDummyTLE} from "./dummyTLE.js";
        const airports = JSON.parse(readFileSync("airports.json", "utf8"));
        const {lat, lon, tz, alt} = airports.find(a => a.iata === "${code}");
        const startMs = wallInstants(Date.parse("${wall}Z"), tz)[${occurrence}];
        const req = {mode: "fixed", lat, lon, altKm: alt / 1000, startMs, reportWindowSec: 3600};
        self.onmessage({data: {req, tleText: generateDummyTLE(new Date(startMs))}});
        if (result.type === "error") throw new Error(result.message);
        const comparison = compareSighting(result.flares, startMs, ${bearing}, 30);
        const near = compareSighting(result.flares, startMs, ${bearing});
        const visible = result.flares.filter(f => f.visible).length;
        console.log(JSON.stringify({startMs, comparison, near, previews, visible}));
    `);
    expect(startMs).toBe(Date.parse(utc));
    expect(previews).toHaveLength(1);
    expect(previews[0].progress).toBeGreaterThanOrEqual(0.4);
    expect(previews[0].progress).toBeLessThan(0.6);
    expect(comparison.bins).toHaveLength(60);
    expect(previews[0].bins).toEqual(comparison.bins);
    expect(comparison).toMatchObject({activeMinutes: minutes, totalPeaks: peaks, count: matches});
    expect(near).toMatchObject({activeMinutes: nearMinutes, totalPeaks: nearPeaks, count: nearPeaks});
    expect(visible).toBe(wider);
}, 30000);

test("an airborne sighting previews only five minutes either side of the report", () => {
    const req = {...report, airborne: true, altKm: 10};
    const {comparison, previews} = runWorker(`
        import {compareSighting} from "./sighting.js";
        self.onmessage({data: ${JSON.stringify({req, tleText: orbits})}});
        if (result.type === "error") throw new Error(result.message);
        const comparison = compareSighting(result.flares, ${center}, null);
        console.log(JSON.stringify({comparison, previews}));
    `);
    expect(previews).toHaveLength(1);
    expect(previews[0].progress).toBeLessThan(0.25);
    expect(previews[0].bins).toHaveLength(10);
    expect(previews[0].bins).toEqual(comparison.bins);
});

test("report scan includes peaks on both sides and merges the visible peak and core", () => {
    const {stats, flares} = scan(report);
    expect(stats).toMatchObject({
        searchedFromMs: center - hour, sessionStartMs: center - hour, sessionEndMs: center + hour,
        windowSec: 7200, exhausted: false,
    });
    expect(flares.map(f => f.noradId)).toEqual([81062, 80260]);
    expect(flares[0].peakMs).toBeLessThan(center);
    expect(flares[1]).toMatchObject({
        visible: true, peakMs: center + 42000, coreStartMs: center + 16000, coreEndMs: center + 66000,
    });
});

test("a quiet report stays empty even when a forward search finds flares later", () => {
    const daytime = {...fixed, startMs: center - 10 * hour};
    expect(scan({...daytime, reportWindowSec: 3600})).toMatchObject({
        flares: [], stats: {productiveSteps: 0, exhausted: false},
    });
    expect(scan(daytime).flares.length).toBeGreaterThan(0);
    const quiet = scan({...report, reportWindowSec: 1});
    expect(quiet.flares).toEqual([]);
    expect(quiet.stats.productiveSteps).toBeGreaterThan(0);
});

test("flight scans still start at departure and run for the flight duration", () => {
    const flight = scan({
        mode: "flight", origin: {lat: 39, lon: -75}, dest: {lat: 40, lon: -76},
        startMs: center, durationSec: 1800, cruiseAltKm: 10,
    });
    expect(flight.stats).toMatchObject({sessionStartMs: center, sessionEndMs: center + hour / 2});
    expect(flight.flares.length).toBeGreaterThan(0);
    expect(flight.flares[0].obsLat).toBeGreaterThan(39);
});

test("route hour markers and replay follow the aircraft across the Atlantic", () => {
    const {midpoint, markers, sun} = runWorker(`
        // Load the chart functions via SHF's local test hook without starting the form.
        globalThis.document = {readyState: "loading", getElementById() {}, addEventListener() {}};
        globalThis.window = {location: {hostname: "localhost"}, matchMedia: () => ({}), addEventListener() {}};
        globalThis.requestAnimationFrame = () => 0;
        await import("./app.js");
        const req = {mode: "flight", zone: "UTC", startMs: Date.parse("2026-10-01T00:30Z"),
            durationSec: 7 * 3600, cruiseAltKm: 11.2776,
            origin: {lat: 40.6398, lon: -73.7789}, dest: {lat: 51.4706, lon: -0.4619}};
        const t1 = Date.parse("2026-10-01T00:53Z"), t2 = Date.parse("2026-10-01T04:25Z");
        const peakMs = Date.parse("2026-10-01T04:00Z");
        const {observerAt, sunMarks} = window.shfEval("skyForWindow")(req, t1, t2, peakMs);
        const markers = sunMarks.filter(m => !m.kind).map(m => m.azDeg);
        // Identity azimuth projection lets us check the first replay frame in degrees.
        let sun;
        const layers = {".replay-flares": {}, ".replay-sun": {
            setAttribute(key, value) { sun = value; }, querySelector() {}
        }};
        const root = {querySelector: selector => layers[selector], querySelectorAll: () => []};
        const proj = {xOf: az => az, W: 360, padL: 0, padR: 0};
        window.shfEval("startReplay")({root, proj, flares: [], observerAt, t1, t2, peakMs, tz: req.zone});
        console.log(JSON.stringify({midpoint: observerAt(peakMs), markers, sun}));
    `);
    expect(midpoint.lat).toBeCloseTo(52.215, 3);
    expect(midpoint.lon).toBeCloseTo(-41.307, 3);
    expect(markers).toHaveLength(4);
    expect(markers[0]).toBeCloseTo(295.27, 2);
    expect(markers[3]).toBeCloseTo(27.29, 2);
    expect(sun).toBe("translate(27.3,0)");
});

test("a missing catalogue is an error, not a negative observation", () => {
    expect(scan(report, "unreadable")).toMatchObject({type: "error", message: expect.stringMatching(/orbit/)});
});

test("a faint evening glint does not hide the next visible forecast", () => {
    const evening = `SYNTH-STARLINK 11006
1 91006U 26001A   26352.70833333  .00000000  00000-0  00000-0 0  9993
2 91006  53.1573 320.1252 0001000   0.0000 253.3141 16.14985570000003`;
    const morning = `SYNTH-STARLINK 11117
1 91117U 26001A   26352.70833333  .00000000  00000-0  00000-0 0  9996
2 91117  53.1534  30.6284 0001000   0.0000 249.7257 15.11953062000005`;
    const req = {mode: "fixed", lat: 40.64, lon: -73.78, startMs: Date.parse("2026-12-18T17:00Z")};
    const {stats, flares} = scan(req, evening + "\n" + morning);
    expect(stats.scannedSessions).toBe(2);
    expect(flares).toMatchObject([{noradId: 91117, visible: true}]);
});
