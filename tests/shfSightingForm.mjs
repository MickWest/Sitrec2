import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import {JSDOM} from "jsdom";

const root = new URL("../tools/shf/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const $ = id => document.getElementById(id);
let copied, opened, request, mockBins, preview, scrolled;

// No network or browser. Read the same airport and zone files as the PWA.
globalThis.fetch = async url => {
    const asset = new URL(url, root);
    assert.match(asset.pathname, /\/(airports\.json|timezone-borders\.bin\.gz)$/);
    return new Response(readFileSync(asset));
};

// Run the real worker in this process. Sample every tenth synthetic orbit to
// keep UI checks fast. shfFlareWorker.test.js scans the full constellation.
globalThis.self = {};
await import(new URL("flareWorker.js", root));
const {compareSighting} = await import(new URL("sighting.js", root));
globalThis.Worker = class {
    postMessage({req, tleText}) {
        request = req;
        assert.equal(document.querySelector("#results .flare-visibility"), null);
        if (mockBins) {
            const radius = mockBins.length / 2;
            assert.equal($("activity-heading").textContent, "Checking Starlink activity…");
            assert.equal(document.querySelectorAll("#results .minutes .pending").length, req.airborne ? 10 : 12);
            // One peak at 300 degrees, the rest at 315.
            const offsets = mockBins.flatMap((n, m) =>
                Array.from({length: n}, (_, i) => (m - radius) * 60 + (i + 1) * 60 / (n + 1)));
            offsets.push(radius * 60 + 1); // One extra peak just outside the comparison.
            const flares = offsets.map((seconds, i) => {
                const peakMs = req.startMs + seconds * 1000;
                return {peakMs, startMs: peakMs - 3000, endMs: peakMs + 3000, visible: true,
                    azDeg: i === 0 ? 300 : 315, elDeg: 5, intensity: 1, dAzDeg: 1, dElDeg: 0};
            });
            const {count, direction} = compareSighting(flares, req.startMs, req.report.bearingDeg, radius);
            const near = req.airborne ? undefined : compareSighting(flares, req.startMs, req.report.bearingDeg);
            this.onmessage({data: {type: "activity", bins: mockBins, count, direction, near}});
            preview = activity();
            const stats = {sessionStartMs: req.startMs - 3600000, sessionEndMs: req.startMs + 3600000};
            this.onmessage({data: {type: "result", stats, flares}});
            return;
        }
        const sample = tleText.split("\n").filter((_, i) => i % 30 < 3).join("\n");
        self.postMessage = data => this.onmessage({data: structuredClone(data)});
        self.onmessage({data: {req, tleText: sample}});
    }
    terminate() {}
};

async function load(preference = "") {
    const {window} = new JSDOM(html, {url: "https://example.test/sitrec/tools/shf/", pretendToBeVisual: true});
    for (const name of ["window", "document", "history", "localStorage", "sessionStorage", "navigator", "Option",
        "requestAnimationFrame", "cancelAnimationFrame", "FileReader"]) {
        Object.defineProperty(globalThis, name, {value: window[name], configurable: true});
    }
    window.matchMedia = query => ({matches: query === "(max-width: 540px)" && preference === "flight"});
    window.scrollTo = () => {};
    window.HTMLElement.prototype.scrollIntoView = function (options) {
        scrolled = {id: this.id, block: options?.block};
    };
    window.open = url => { opened = new URL(url); };
    window.DeviceOrientationEvent = undefined;
    Object.defineProperty(navigator, "onLine", {value: false});
    navigator.clipboard = {writeText: async text => { copied = text; }};
    const registrations = [];
    navigator.serviceWorker = {register: async (url, options) => registrations.push([url, options.scope])};
    if (preference) localStorage.setItem("shfObserver", preference);
    await import(new URL("app.js?v=" + preference, root));
    if (document.readyState !== "complete") await new Promise(resolve => window.addEventListener("load", resolve, {once: true}));
    assert.deepEqual(registrations, [["sw.js?v=" + preference, "./"]]);
}

function enter(id, value) {
    const el = $(id);
    el.value = value;
    el.dispatchEvent(new window.Event(el.tagName === "SELECT" ? "change" : "input", {bubbles: true}));
}

async function until(check) {
    for (let i = 0; i < 200; i++) {
        if (check()) return;
        await delay(10);
    }
    assert.fail(`Timed out waiting for ${check}. ${$("status").textContent} ${$("zone-note").textContent}`);
}

async function submit(bins) {
    mockBins = bins;
    request = copied = opened = null;
    $("go").click();
    await until(() => request && $("results").dataset.state === "final");
    assert.equal($("results-screen").hidden, false);
    $("opensitrec").click();
    assert.equal(opened.pathname, "/sitrec/");
    return opened.searchParams;
}

async function expectError(id, message, container) {
    scrolled = null;
    $("go").click();
    const errorId = id + "-error";
    await until(() => $(errorId) && !$(errorId).hidden && message.test($(errorId).textContent));
    assert.equal(document.activeElement, $(id));
    assert.equal($(id).getAttribute("aria-invalid"), "true");
    assert.ok($(id).getAttribute("aria-describedby").split(" ").includes(errorId));
    if (container) assert.deepEqual(scrolled, {id: container, block: "center"});
}

await load();
assert.ok($("ground").checked && $("flight-fields").hidden && $("destination").hidden);
assert.equal($("origin").placeholder, "Location");
assert.equal($("zone-note").textContent, "");
assert.equal($("bearing").type, "text");
const zones = $("zone");
const usZones = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
    "America/Anchorage", "Pacific/Honolulu", "America/Phoenix"];
assert.deepEqual([...zones.children].map(el => el.value || el.label),
    ["local", "utc", "U.S. time zones", "Other time zones"]);
assert.deepEqual([...zones.options].map(option => option.value), ["local", "utc", ...usZones,
    ...Intl.supportedValuesOf("timeZone").filter(zone => zone !== "UTC" && !usZones.includes(zone))]);
const zoneLabel = zone => $("zone").querySelector(`option[value="${zone}"]`).text;
const compactZone = () => [$("zone-name").textContent, $("zone-offset").textContent];
// The untouched Tokyo clock is one instant, even when the observer is
// across the date line. A typed time belongs to the observer instead.
const enteredClock = () => $("date").value + "T" + $("time").value;
const openedUTC = new Date(enteredClock()).toISOString().slice(0, 16);
enter("origin", "DAY");
await until(() => zoneLabel("local").includes("UTC"));
assert.ok($("zone-note").textContent.includes(openedUTC.replace("T", " ") + " UTC"));
enter("zone", "utc");
assert.equal(enteredClock(), openedUTC);
enter("zone", "local");
enter("origin", "LAX");
await until(() => /Local · P[DS]T/.test(compactZone()[0]));
enter("zone", "utc");
assert.equal(enteredClock(), openedUTC);
enter("zone", "local");
enter("time", "12:34");
enter("origin", "DAY");
await until(() => /Local · E[DS]T/.test(compactZone()[0]));
assert.equal($("time").value, "12:34");
enter("origin", "");
// No location yet. Preview the clock as typed in each candidate zone, including
// fractional offsets and the opposite daylight-saving season in Australia.
enter("date", "2026-01-15");
enter("time", "12:00");
assert.equal(zoneLabel("local"), "Local at location");
assert.match(zoneLabel("utc"), /UTC\+0/);
assert.ok([...zones.options].slice(1).every(option => /UTC[+−]\d/.test(option.text)));
assert.match(zoneLabel("America/New_York"), /Eastern .*UTC−5$/);
assert.match(zoneLabel("Australia/Lord_Howe"), /UTC\+11$/);
assert.match(zoneLabel("Pacific/Chatham"), /UTC\+13:45$/);
enter("date", "2026-07-15");
assert.match(zoneLabel("America/New_York"), /UTC−4$/);
assert.match(zoneLabel("America/Denver"), /UTC−6$/);
assert.match(zoneLabel("America/Phoenix"), /UTC−7$/);
assert.match(zoneLabel("Australia/Lord_Howe"), /UTC\+10:30$/);
assert.match(zoneLabel("Pacific/Chatham"), /UTC\+12:45$/);
enter("date", "");
assert.doesNotMatch(zoneLabel("America/New_York"), /UTC/);
enter("origin", "DAY");
enter("date", "2026-06-20");
enter("time", "22:30");
const statement = "I saw <two> lights & a flash.\nThey faded after 3 seconds.";
enter("statement", statement);
await until(() => $("zone-note").textContent.includes("2026-06-21 02:30 UTC"));
assert.match($("origin-place").textContent, /DAY.*Dayton/);
assert.ok($("zone-note").classList.contains("sr-only"));
assert.equal($("time-conversion").textContent, "Jun 21 · 02:30 UTC");
assert.match(zoneLabel("local"), /Local .*EDT \(UTC−4\)/);
assert.deepEqual(compactZone(), ["Local · EDT", "UTC−4"]);
// Preserve the instant through a date change and separate Arizona from Mountain in summer.
for (const [zone, date, time] of [
    ["America/New_York", "2026-06-20", "22:30"],
    ["America/Denver", "2026-06-20", "20:30"],
    ["America/Phoenix", "2026-06-20", "19:30"],
    ["Europe/London", "2026-06-21", "03:30"],
    ["local", "2026-06-20", "22:30"],
]) {
    enter("zone", zone);
    assert.equal($("date").value, date);
    assert.equal($("time").value, time);
    assert.match($("zone-note").textContent, /2026-06-21 02:30 UTC/);
    assert.match(zoneLabel("local"), /EDT \(UTC−4\)/);
    if (zone === "America/Denver") assert.deepEqual(compactZone(), ["Mountain", "UTC−6"]);
    if (zone === "Europe/London") assert.deepEqual(compactZone(), ["London", "UTC+1"]);
}
const ground = await submit();
assert.equal(copied, null);
assert.equal(document.querySelector(".statement.review blockquote").textContent, statement);
assert.match($("copy-warning").textContent, /coordinates and the witness statement/);
assert.ok(!document.querySelector(".statement.review two"));
for (const value of [opened.href, JSON.stringify(request), JSON.stringify(localStorage), JSON.stringify(sessionStorage)]) {
    assert.doesNotMatch(value, /faded/);
}
assert.equal(ground.get("mode"), "fixed");
assert.equal(ground.get("sighting"), "1");
assert.ok(ground.get("place"), "retain airport names");
assert.equal(+ground.get("peakMs"), Date.parse("2026-06-21T02:30Z"));
assert.equal(+ground.get("firstMs"), Date.parse("2026-06-21T01:30Z"));
assert.equal(+ground.get("lastMs"), Date.parse("2026-06-21T03:30Z"));
assert.ok(!ground.has("observerAltFt") && !ground.has("bearing"));
assert.equal(request.report.bearingDeg, null);
assert.equal($("activity-heading").textContent, "No Starlink flares predicted");
assert.equal($("activity-rate").textContent, "0 flares per minute on average");
assert.match($("activity-window").textContent, /22:30 ±30 min/);
assert.match($("results").textContent, /no bright flares/i);
assert.match(document.querySelector(".context-line").textContent, /0 predicted bright flares/);
assert.equal(document.querySelector("#results .flare-visibility"), null);
assert.doesNotMatch(document.querySelector(".activity-interpretation").textContent, /outside this window/);
assert.ok(document.querySelector("#results .compass-rose"));
assert.ok(document.querySelector("#results .horizon-view .report-markers"));
$("copy-summary").click();
await until(() => copied);
assert.match(copied, /2026-06-20 22:30/);
assert.match(copied, /2026-06-21 02:30 UTC/);
assert.match(copied, /synthetic/i);
assert.match(copied, /orbits scanned/);
assert.match(copied, /times and directions are illustrative/);
assert.match(copied, /0 of 60 active minutes/);
assert.match(copied, /0 predicted bright flares across all directions/);
assert.match(copied, /visibility threshold/);
assert.match(copied, /can go unseen/);
assert.match(copied, /Witness statement\n> I saw <two> lights & a flash\.\n> They faded after 3 seconds\.\n\nSHF model results/);
$("edit").click();
await until(() => !$("form-screen").hidden);

// A skipped local time cannot be submitted. A repeated time requires a choice.
enter("date", "2026-03-08");
enter("time", "02:30");
assert.match(zoneLabel("America/New_York"), /skipped/);
assert.equal($("zone-offset").textContent, "skipped");
await expectError("time", /skips/);
enter("date", "2026-11-01");
enter("time", "01:30");
assert.ok(!$("occurrence").hidden);
assert.match(zoneLabel("America/New_York"), /UTC−4 \/ −5$/);
assert.equal($("zone-offset").textContent, "UTC−4 / −5");
assert.ok(!$("zone-note").classList.contains("sr-only"));
assert.deepEqual([...$("occurrence").options].slice(1).map(o => +o.value),
    [Date.parse("2026-11-01T05:30Z"), Date.parse("2026-11-01T06:30Z")]);
assert.match($("occurrence").options[1].text, /First occurrence · UTC−04:00 · 2026-11-01 05:30 UTC/);
assert.match($("occurrence").options[2].text, /Second occurrence · UTC−05:00 · 2026-11-01 06:30 UTC/);
assert.equal($("zone-note").children.length, 2);
await expectError("occurrence", /occurrence/);
enter("occurrence", String(Date.parse("2026-11-01T05:30Z")));
assert.deepEqual(compactZone(), ["Local · EDT", "UTC−4"]);
assert.match(zoneLabel("America/New_York"), /UTC−4$/);
enter("occurrence", String(Date.parse("2026-11-01T06:30Z")));
assert.deepEqual(compactZone(), ["Local · EST", "UTC−5"]);
assert.match(zoneLabel("America/New_York"), /UTC−5$/);
assert.equal($("occurrence").getAttribute("aria-describedby"), "zone-note");
assert.equal($("zone-note").children.length, 0);
assert.match($("zone-note").textContent, /UTC−05:00.*06:30 UTC/);
enter("zone", "utc");
assert.equal($("time").value, "06:30");
assert.ok($("occurrence").hidden);
enter("time", "05:59");
assert.match(zoneLabel("local"), /EDT \(UTC−4\)/);
enter("time", "06:00");
assert.match(zoneLabel("local"), /EST \(UTC−5\)/);
assert.match(zoneLabel("America/Chicago"), /UTC−5$/);

// An airborne report uses a single position. Only a route needs a destination.
$("flight").click();
const preference = localStorage.getItem("shfObserver");
assert.equal(preference, "flight");
window.close();
await load(preference);
// On phones every long native menu entry starts with its offset, so it
// remains readable even in a system picker that clips the far end.
assert.ok([...$("zone").options].slice(2).every(o => /^UTC[+−]\d/.test(o.text)));
assert.match(zoneLabel("America/North_Dakota/New_Salem"), /^UTC−[56] · America\/North Dakota\/New Salem$/);
enter("date", "2026-11-01");
enter("time", "01:30");
assert.match(zoneLabel("America/New_York"), /^UTC−4 \/ −5 · Eastern/);
assert.match(zoneLabel("Pacific/Chatham"), /^UTC\+13:45 · Pacific\/Chatham/);
assert.ok($("flight").checked && !$("flight-fields").hidden && $("destination").hidden && $("duration-field").hidden);
await expectError("origin", /aircraft position/);
enter("origin", "DAY");
enter("zone", "utc");
enter("date", "2026-10-01");
enter("time", "02:30");
enter("alt", "36000");
enter("bearing", "361");
await expectError("bearing", /bearing/i, "bearing-field");
enter("bearing", "NNX");
await expectError("bearing", /compass/i, "bearing-field");
assert.equal($("bearing").getAttribute("aria-describedby"), "bearing-help bearing-error");
enter("bearing", "300");
assert.equal($("bearing").getAttribute("aria-describedby"), "bearing-help");
const flight = await submit();
assert.equal(flight.get("mode"), "fixed");
assert.equal(+flight.get("observerAltFt"), 36000);
assert.equal(+flight.get("peakMs"), Date.parse("2026-10-01T02:30Z"));
assert.equal(+flight.get("peakAz"), 300);
assert.equal(+flight.get("bearing"), 300);
assert.ok(document.querySelector(".minutes .active"));
assert.match(document.querySelector(".report-markers").textContent, /Report 300°/);
$("copy-summary").click();
await until(() => copied);
assert.match(copied, /300°/);
assert.match(copied, /36,000 ft/);
assert.doesNotMatch(copied, /Witness statement/);
assert.match(copied, /All directions/);
assert.match(copied, /within ±10° of 300° true/);
$("edit").click();
await until(() => !$("form-screen").hidden);

// Uploaded elements can belong to a different constellation. Record the
// epoch and assumed altitude without treating them as verified Starlink.
const uploaded = "EXAMPLE\n1 80260U 26001A   26274.08333333  .00000000  00000-0  00000-0 0  9992\n" +
    "2 80260  53.1545 250.0333 0001000   0.0000  64.1834 15.34697100000000";
Object.defineProperty($("tlefile"), "files", {value: [new window.File([uploaded], "sample.tle")], configurable: true});
enter("alt", "");
await submit();
assert.doesNotMatch($("activity-heading").textContent, /Starlink/);
assert.match($("orbit-source").textContent, /Uploaded orbits/);
$("copy-summary").click();
await until(() => copied);
assert.match(copied, /37,000 ft MSL \(assumed\)/);
assert.match(copied, /Orbit reference dates \(UTC\) 2026-10-01/);
assert.doesNotMatch(copied, /sample.tle/);
$("edit").click();
await until(() => !$("form-screen").hidden);
delete $("tlefile").files;
enter("alt", "36000");

// The headline covers the ten-minute comparison, independently of the
// two-hour chart or the smaller set near the reported bearing.
window.innerWidth = 375;
window.innerHeight = 667;
function activity() {
    const groups = [...document.querySelectorAll("#results .rose-box .minute-group")];
    return {
        headline: document.querySelector("#results .sighting-result h2")?.textContent.replace(/\s+/g, " "),
        rate: $("activity-rate")?.textContent,
        scope: $("activity-window")?.textContent,
        direction: document.querySelector("#results .direction-count")?.textContent,
        near: document.querySelector("#results .sighting-result .near-time")?.textContent,
        definition: $("peak-definition")?.textContent,
        active: groups.map(group => [...group.querySelectorAll(".minutes span")].map(span => span.matches(".active"))),
    };
}
async function checkHeadline(bins, level) {
    await submit(bins);
    const section = document.querySelector(".sighting-result");
    assert.equal(section.firstElementChild, section.querySelector("h2"));
    assert.ok(section.querySelector("h2 ~ .result-source"));
    const final = activity();
    assert.deepEqual(preview, final);
    const peaks = bins.reduce((sum, n) => sum + n, 0);
    assert.equal(final.headline, peaks ? level + " Starlink activity" : "No Starlink flares predicted");
    assert.equal(final.rate, peaks / 10 + " flares per minute on average");
    assert.equal(document.querySelector(".selected-level th").textContent, level);
    assert.ok(!document.querySelector(".near-time"));
    assert.equal(final.scope, "Predicted · All directions · 02:30 ±5 min");
    assert.match(final.definition, /reflects sunlight most directly toward the observer/);
    assert.equal($("activity-heading").getAttribute("aria-describedby"), "activity-rate activity-window orbit-source");
    assert.match(document.querySelector(".report-details").textContent, /visibility threshold/);
    assert.match(document.querySelector(".report-details").textContent, /can go unseen/);
    assert.match(document.querySelector(".result-source").textContent, /Synthetic orbits/);
    const explanation = document.querySelector(".activity-interpretation").textContent;
    if (peaks) assert.match(section.querySelector(".direction-count").textContent, /\b1 flare within/i);
    else assert.match(explanation, /outside this window/);
    if (peaks === 5) assert.match(explanation, /5 bright flares.*5 different minutes/);
    if (peaks === 4) assert.match(explanation, /4 bright flares.*3 different minutes/);
    assert.ok(document.querySelector(".minute-group + .rose-wrap + .minute-group"));
    assert.deepEqual(final.active, [bins.slice(0, 5).map(Boolean), bins.slice(5).map(Boolean)]);
    $("edit").click();
    await until(() => !$("form-screen").hidden);
}
await checkHeadline([8, 8, 8, 8, 9, 9, 8, 8, 8, 8], "Major"); // 82 peaks over 10 minutes
await checkHeadline([1, 1, 0, 0, 0, 0, 0, 1, 1, 1], "Light"); // Five flares in five separate minutes.
await checkHeadline([2, 0, 0, 1, 0, 0, 1, 0, 0, 0], "Light");
await checkHeadline([0, 0, 0, 0, 0, 0, 1, 0, 0, 0], "Very light");
await checkHeadline(Array(10).fill(0), "None");

// A busy sky does not imply a match in the reported direction.
enter("bearing", "180");
await submit([8, 8, 8, 8, 9, 9, 8, 8, 8, 8]);
assert.equal(activity().headline, "Major Starlink activity");
assert.equal(activity().rate, "8.2 flares per minute on average");
assert.deepEqual(preview, activity());
assert.match(document.querySelector(".sighting-result .mismatch").textContent, /No match · 0 flares within ±10° of 180° true/);
assert.match($("result-announcement").textContent, /another direction/);
assert.match(document.querySelector(".context-line").textContent, /83 predicted bright flares/);
assert.match(document.querySelector("#results .flare-visibility").textContent, /lighting and atmospheric conditions/);
$("copy-summary").click();
await until(() => copied);
assert.match(copied, /82 predicted bright flares across all directions within ±5 min/);
assert.match(copied, /0 flares within ±10° of 180° true/);
$("edit").click();
await until(() => !$("form-screen").hidden);

// Ground reports include the half-hour on each side. The five-minute
// comparison and the wider chart must not change the hour's average.
$("ground").click();
enter("bearing", "nw");
const hourBins = Array(60).fill(0);
hourBins[0] = 1;
const cardinal = await submit(hourBins);
assert.equal(request.report.bearingDeg, 315);
assert.equal(cardinal.get("bearing"), "315");
assert.match(document.querySelector(".report-markers").textContent, /Report 315°/);
assert.deepEqual(preview, activity());
assert.equal(activity().headline, "Very light Starlink activity");
assert.equal(activity().rate, "0.02 flares per minute on average");
assert.match(activity().scope, /±30 min/);
assert.equal(activity().active.flat().length, 12);
assert.match(activity().near, /±5 min.*0 flares in any direction/);
assert.ok(!document.querySelector(".nearest"));
$("copy-summary").click();
await until(() => copied);
assert.match(copied, /“nw” · compared at 315° true/);
assert.doesNotMatch(copied, /Nearest peak/);
assert.match(document.querySelector(".context-line").textContent, /2 predicted bright flares/);
$("edit").click();
await until(() => !$("form-screen").hidden);
enter("bearing", "south");
await submit(Array(60).fill(3));
assert.deepEqual(preview, activity());
assert.equal(activity().headline, "Major Starlink activity");
assert.match(activity().direction, /No match · 0 flares within ±10° of 180° true/);
assert.match(activity().near, /±5 min.*30 total.*No match at bearing/);
$("copy-summary").click();
await until(() => copied);
assert.match(copied, /Major Starlink activity · 3 flares per minute on average/);
assert.match(copied, /180 predicted bright flares across all directions within ±30 min/);
assert.match(copied, /60 of 60 active minutes/);
$("edit").click();
await until(() => !$("form-screen").hidden);
$("flight").click();
$("route").click();
assert.ok(!$("destination").hidden && !$("duration-field").hidden && $("bearing").disabled);
// The first option tracks the departure even while UTC is selected. No blur,
// form submission or destination change should be necessary to refresh it.
assert.equal($("zone").value, "utc");
enter("origin", "JFK");
await until(() => zoneLabel("local") === "Local at departure · EDT (UTC−4)");
enter("origin", "LAX");
await until(() => zoneLabel("local") === "Local at departure · PDT (UTC−7)");
enter("origin", "LCY");
await until(() => zoneLabel("local") === "Local at departure · UTC+1");
assert.deepEqual(compactZone(), ["Zulu", "UTC+0"]);
enter("zone", "local");
assert.deepEqual(compactZone(), ["Local", "UTC+1"]);
enter("origin", "40.64, -73.78");
await until(() => $("zone-name").textContent === "Local · EDT");
enter("origin", "ORD");
enter("origin", "LAX");
enter("origin", "DAY");
await until(() => $("zone-name").textContent === "Local · EDT");
assert.equal($("time").value, "03:30");
enter("origin", "");
assert.deepEqual(compactZone(), ["Local at departure", ""]);
enter("zone", "utc");
enter("time", "02:30");
enter("origin", "DAY");
await until(() => zoneLabel("local").includes("EDT"));
assert.ok($("dest").required);
await expectError("dest", /destination/i, "destination");
$("route").click();
assert.ok(!$("dest").required && $("dest-error").hidden);
assert.notEqual($("dest").getAttribute("aria-invalid"), "true");
$("route").click();
await expectError("dest", /destination/i, "destination");
enter("dest", "ORD");
assert.ok($("dest-error").hidden);
assert.notEqual($("dest").getAttribute("aria-invalid"), "true");
enter("duration", "49");
await expectError("duration", /48/, "duration-field");
enter("duration", "1.5");
const route = await submit();
assert.equal(route.get("mode"), "flight");
assert.equal(+route.get("cruiseAltFt"), 36000);
assert.equal(+route.get("flightDurSec"), 5400);
assert.equal(+route.get("flightStartMs"), Date.parse("2026-10-01T02:30Z"));
assert.ok(!route.has("sighting") && !route.has("bearing"));
assert.equal($("copy-summary"), null);
const routeNote = () => document.querySelector("#results .route-note").textContent;
assert.match(routeNote(), /1 h 30 min · 36,000 ft/);
assert.doesNotMatch(routeNote(), /assumed|estimated/);
assert.match(document.querySelector("#results .r-meta").textContent, /DAY → ORD · Sep 30 .* EDT/);

// The flare window crosses midnight at JFK while the UTC window stays on Oct 1.
$("edit").click();
await until(() => !$("form-screen").hidden);
enter("origin", "JFK");
enter("dest", "LHR");
enter("zone", "local");
enter("date", "2026-09-30");
enter("time", "21:30");
enter("duration", "");
enter("alt", "");
const overnight = await submit();
assert.equal(+overnight.get("flightStartMs"), Date.parse("2026-10-01T01:30Z"));
assert.match(document.querySelector("#results .r-when").textContent, /Flight forecast · Sep 30 .* – Oct 1 .* EDT/);
assert.match(document.querySelector("#results .flare-visibility").textContent, /Not all predicted flares will be visible/);
assert.match(document.querySelector("#results .r-meta").textContent, /JFK → LHR · Oct 1 \d\d:\d\d–\d\d:\d\d UTC · peak .* EDT/);
assert.match(routeNote(), /\(estimated\) · 37,000 ft \(assumed\)/);
assert.match(routeNote(), /level flight .*great-circle.*Sitrec adds climb and descent/);

// With no bright flares, show the entire scheduled interval in both zones.
$("edit").click();
await until(() => !$("form-screen").hidden);
enter("dest", "DAY");
enter("date", "2026-10-01");
enter("time", "08:30");
enter("duration", "1.5");
await submit();
assert.match(document.querySelector("#results .verdict").textContent, /No bright flares predicted/);
assert.equal(document.querySelector("#results .flare-visibility"), null);
assert.match(document.querySelector("#results .r-meta").textContent,
    /Flight forecast · Oct 1 08:30–10:00 EDT · JFK → DAY · Oct 1 12:30–14:00 UTC/);
assert.match(routeNote(), /1 h 30 min · 37,000 ft \(assumed\)/);

// New report clears route and sighting data, including inactive form fields.
async function navigate(action) {
    let returned = false;
    window.addEventListener("popstate", () => { returned = true; }, {once: true});
    action();
    await until(() => returned);
    assert.equal(history.state.screen, "form");
    assert.ok(!$("form-screen").hidden && $("results-screen").hidden);
    assert.equal($("results").childElementCount, 0);
    assert.equal($("result-announcement").textContent, "");
    for (const id of ["origin", "dest", "duration", "alt", "statement", "bearing", "tlefile"]) {
        assert.equal($(id).value, "", id);
    }
    assert.equal($("zone").value, "local");
    assert.ok(!$("route").checked && $("destination").hidden);
    assert.ok($("origin-suggestions").hidden && $("dest-suggestions").hidden);
    assert.ok(Math.abs(Date.now() - Date.parse(enteredClock())) < 61000);
}
await navigate(() => $("new-report").click());
assert.ok($("flight").checked);

// Cancel keeps the witness's words. Confirm clears them and the GPS fix
// even when using Forward to revisit the previous history entry.
$("ground").click();
navigator.geolocation = {getCurrentPosition: done => done({coords: {latitude: 39.9, longitude: -84.2}})};
$("origin-locate").click();
await until(() => $("origin")._geoOrigin);
$("statement-field").open = true;
enter("statement", statement);
await submit(Array(60).fill(0));
window.confirm = () => false;
$("new-report").click();
assert.ok(!$("results-screen").hidden);
assert.equal(document.querySelector(".statement.review blockquote").textContent, statement);
window.confirm = () => true;
await navigate(() => $("new-report").click());
assert.ok($("ground").checked && !$("statement-field").open);
assert.equal($("origin")._geoOrigin, null);
await navigate(() => history.forward());
enter("origin", "39.91234567, -84.21234567");
await until(() => $("zone-name").textContent.startsWith("Local · "));
const coordinates = await submit(Array(60).fill(0));
assert.equal(coordinates.get("lat"), "39.91235");
assert.equal(coordinates.get("lon"), "-84.21235");
assert.ok(!coordinates.has("place"));
assert.doesNotMatch(decodeURIComponent(opened.href), /39\.91234567|84\.21234567/);
window.close();
console.log("ALL PASS");
