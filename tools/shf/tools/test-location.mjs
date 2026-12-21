// Exercise location.js against the actual airport list and Sitrec time zone map.
// Stub the network so the geocoder receives only the expected place queries.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const airportsPath = join(dirname(here), "airports.json");
const airportsText = readFileSync(airportsPath, "utf8");
const borders = readFileSync(join(here, "../../../data/timezones/timezone-borders.bin.gz"));
let mapRequests = 0, geocodes = 0;

globalThis.fetch = async (url) => {
    if (url === "./airports.json?v=test") {
        return { ok: true, status: 200, json: async () => JSON.parse(airportsText), text: async () => airportsText };
    }
    if (url === "../../data/timezones/timezone-borders.bin.gz?v=test") {
        if (++mapRequests <= 2) throw new Error("offline");
        return new Response(borders);
    }
    if (String(url).includes("nominatim")) {
        geocodes++;
        if (new URL(url).searchParams.get("q") === "Lima") {
            return { ok: true, json: async () => [{ lat: "-12.046", lon: "-77.043", display_name: "Lima, Peru" }] };
        }
        return {
            ok: true, status: 200,
            json: async () => ([{ lat: "48.8566", lon: "2.3522", display_name: "Paris, Île-de-France, France" }]),
        };
    }
    throw new Error("unexpected fetch: " + url);
};

const { loadAirports, resolveLocation, searchAirports, ensureTz } = await import("../location.js?v=test");

let fails = 0;
function ok(name, cond, extra = "") {
    console.log((cond ? "  ok   " : "  FAIL ") + name + (extra ? "  " + extra : ""));
    if (!cond) fails++;
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

console.log("== location: dataset loads ==");
const list = await loadAirports();
ok("airports.json loads as array", Array.isArray(list) && list.length > 5000, `n=${list.length}`);
ok("zone map stays unloaded until a location is resolved", mapRequests === 0);

const estimated = await resolveLocation("34.05, -118.24");
ok("offline estimate is labeled", estimated.tz === "America/Los_Angeles" && /nearest airport/.test(estimated.tzSource));

console.log("== location: resolveLocation ==");
const lax = await resolveLocation("LAX");
ok("IATA 'LAX' -> Los Angeles", lax.source === "airport" && near(lax.lat, 33.94, 0.1) && near(lax.lon, -118.41, 0.1),
    `${lax.name} (${lax.lat},${lax.lon}) tz=${lax.tz}`);
ok("LAX has tz America/Los_Angeles", lax.tz === "America/Los_Angeles", lax.tz);
ok("airport record used offline", /airport record/.test(lax.tzSource));
ok("LAX altKm small & non-negative", lax.altKm >= 0 && lax.altKm < 1, String(lax.altKm));

const klax = await resolveLocation("KLAX");
ok("ICAO 'KLAX' resolves to LAX coords", near(klax.lat, lax.lat, 1e-6) && near(klax.lon, lax.lon, 1e-6));

const laxLower = await resolveLocation("lax");
ok("lowercase 'lax' matches IATA", near(laxLower.lat, lax.lat, 1e-6), laxLower.name);

const jfk = await resolveLocation("JFK");
ok("IATA 'JFK' -> New York", jfk.source === "airport" && near(jfk.lat, 40.64, 0.2) && near(jfk.lon, -73.78, 0.3),
    `${jfk.name}`);

console.log("== location: coordinates and time zone map ==");
const mam = await resolveLocation("MAM");
ok("map corrects stale border airport DST rules", mam.tz === "America/Matamoros" && !mam.tzSource);
const hopi = await resolveLocation("35.875°, -110.620°");
ok("retried map resolves a no-DST enclave", hopi.tz === "America/Phoenix" && !hopi.tzSource);
const navajo = await ensureTz({lat: 36.135, lon: -111.240, source: "geolocation"});
ok("nearby GPS fix in the surrounding DST zone", navajo.tz === "America/Denver" && !navajo.tzSource);
const ocean = await resolveLocation("0, 0");
ok("zero coordinates are valid", ocean.source === "coordinates" && ocean.lat === 0 && ocean.lon === 0 && ocean.tz);
ok("map loads once after retry", mapRequests === 3);
for (const text of ["90.1, 0", "0, -181", "1,2,3"]) {
    let rejected = false;
    try { await resolveLocation(text); } catch { rejected = true; }
    ok("invalid coordinates rejected " + text, rejected);
}
ok("no coordinates sent to the geocoder", geocodes === 0);

console.log("== location: flight routes ==");
const nyc = await searchAirports("New York");
ok("New York suggests JFK, never Indianola", nyc.some(a => a.iata === "JFK") && !nyc.some(a => a.iata === "IDL"));
ok("Indianola keeps its own code", (await resolveLocation("IDL")).short === "IDL, Indianola");
const route = {ground: false};
const preview = {...route, previewOnly: true};
for (const query of ["New York", "London", "Heathrow", "Lima", "123 nowhere boulevard zzz"]) {
    ok("no automatic route preview for " + query, await resolveLocation(query, preview) === null);
    let error;
    try { await resolveLocation(query, route); } catch (e) { error = e.message; }
    ok("route asks for a specific airport or coordinates for " + query,
        /select an airport.*code.*latitude, longitude/i.test(error));
}
ok("unambiguous lowercase ICAO code previews JFK", (await resolveLocation("kjfk", preview)).lat === jfk.lat);
ok("explicit uppercase LIMA selects the Italian airport", (await resolveLocation("LIMA", route)).tz === "Europe/Rome");
const lhr = (await searchAirports("Heathrow")).find(a => a.iata === "LHR");
ok("Heathrow is still offered for selection", lhr && near(lhr.lat, 51.47, 0.2) && near(lhr.lon, -0.45, 0.3));
ok("route coordinates preview locally", (await resolveLocation("40.64, -73.78", preview)).tz === "America/New_York");
ok("routes never query the geocoder", geocodes === 0);

console.log("== location: fixed observations ==");
const ground = {ground: true};
ok("partial place input stays local", await resolveLocation("Pari", {...ground, previewOnly: true}) === null && geocodes === 0);
const city = await resolveLocation("Paris", ground);
ok("typed city bypasses airport substrings", city.source === "nominatim" && city.tz === "Europe/Paris" && !city.tzSource);
ok("ground airport codes still resolve", (await resolveLocation("klax", ground)).lat === lax.lat);
ok("Lima names the city", (await resolveLocation("Lima", ground)).source === "nominatim");
ok("LIMA names the ICAO airport", (await resolveLocation("LIMA", ground)).source === "airport");

console.log("== location: Nominatim fallback ==");
const paris = await resolveLocation("123 nowhere boulevard zzz", ground);
ok("non-airport falls back to Nominatim", paris.source === "nominatim" && near(paris.lat, 48.8566, 0.01),
    `${paris.name} (${paris.lat},${paris.lon})`);

console.log("== location: searchAirports (autocomplete) ==");
const lonResults = await searchAirports("Lond", 8);
ok("'Lond' returns London-area airports", lonResults.length > 0 &&
    lonResults.some((a) => /london/i.test(a.city + " " + a.name)), `n=${lonResults.length}`);
ok("searchAirports respects limit", (await searchAirports("a", 5)).length <= 5);
const sfoSug = await searchAirports("SFO", 8);
ok("'SFO' ranks the exact IATA first", sfoSug.length > 0 && sfoSug[0].iata === "SFO", sfoSug[0] && sfoSug[0].iata);

console.log("== location: error handling ==");
let threw = false;
try { await resolveLocation(""); } catch (_) { threw = true; }
ok("empty query throws", threw);

console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILURE(S)`);
process.exit(fails === 0 ? 0 : 1);
