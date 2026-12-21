// location.js — location resolution for the Starlink-flare app.
//
// Resolves a free-text query to {lat, lon, altKm, name, tz, tzSource, source}:
//   1) decimal latitude, longitude
//   2) exact IATA or ICAO code
//   3) for fixed observations only, Nominatim geocoder (same endpoint Sitrec uses)
//
// Also provides searchAirports() for autocomplete.
//
// Conventions: distances in KILOMETRES, angles in DEGREES.

// ---- airport data loading -------------------------------------------------
// We are imported as `location.js?v=<build stamp>`; reuse that query on the
// airports.json fetch so it is cache-busted by the same build timestamp.
const VERSION = new URL(import.meta.url).search;

// Cache the PROMISE so the fetch happens exactly once, even if several callers
// await loadAirports() before the first request resolves.
let _airportsPromise = null;

export async function loadAirports() {
    if (_airportsPromise === null) {
        _airportsPromise = fetch("./airports.json" + VERSION).then(async (r) => {
            if (!r.ok) throw new Error("Failed to load airports.json: " + r.status);
            const records = await r.json();
            // The bundled record mislabels Indianola Municipal as New York.
            // Correct it before both the suggestion and exact-code lookups.
            const idl = records.find(a => a.icao === "KIDL" && a.city === "New York");
            if (idl) idl.city = "Indianola";
            return records;
        }).catch(error => {
            _airportsPromise = null;
            throw error;
        });
    }
    return _airportsPromise;
}

// ---- small helpers --------------------------------------------------------
const lc = (s) => (s || "").toLowerCase();

// Readable label for an airport match, e.g. "LAX – Los Angeles Intl, Los Angeles".
function airportLabel(rec) {
    return (rec.iata ? rec.iata + " – " : "") +
        (rec.name || "") +
        (rec.city ? ", " + rec.city : "");
}

// Build the resolved-location object from an airport record.
function fromAirport(rec) {
    return {
        lat: rec.lat,
        lon: rec.lon,
        altKm: (rec.alt || 0) / 1000,
        name: airportLabel(rec),
        // Compact label for the small results line, e.g. "LAX, Los Angeles".
        short: (rec.iata || rec.icao || "") + (rec.city ? ", " + rec.city : ""),
        tz: rec.tz || "",
        source: "airport",
    };
}

// ---- lat/lon -> IANA time zone -------------------------------------------
// Nominatim returns no time zone, and 593 of the airport records carry none either.
// The main lookup uses Sitrec's border map. On an offline device without a cached
// map, estimate from the nearest airport and label the estimate for the user.
//
// Measured leave-one-out over those 6591 (private/probes/ShfNearestAirportTz.mjs): the
// nearest airport's zone has the same UTC offset — checked in BOTH July and January, so
// DST rules have to agree too — for 95.3% of them. Preferring an airport in the same
// country lifts that to 98.0%. The residual misses sit on zone boundaries inside one
// country (the US Eastern/Central line, Australia SA/NSW, Brazil, Russia) and are an hour
// or two, never eight. k=3 and k=5 nearest-neighbour voting were also measured and did
// not help (89.4% vs 89.6% on exact zone name) — near a boundary the neighbours split.

// Nominatim's English country names already agree with airports.json for most of the
// awkward ones — measured 2026-09-09 against the live endpoint with accept-language=en,
// which returned "Cape Verde", "East Timor", "Myanmar", "Turkey" and "Ivory Coast". These
// are the ones that disagreed, plus the official-name variants the endpoint would return
// if it ever switched. A name that maps to nothing simply forfeits the same-country
// preference and falls back to the global nearest — no worse than not having the table.
const COUNTRY_ALIASES = {
    "czechia": "czech republic",                                  // measured
    "democratic republic of the congo": "congo (kinshasa)",       // measured
    "congo-brazzaville": "congo (brazzaville)",                   // measured
    "republic of the congo": "congo (brazzaville)",
    "north macedonia": "macedonia",                               // measured
    "ivory coast": "cote d'ivoire",                               // measured
    "eswatini": "swaziland",
    "cabo verde": "cape verde",
    "timor-leste": "east timor",
    "türkiye": "turkey",
};
const normCountry = (s) => {
    const k = (s || "").trim().toLowerCase();
    return COUNTRY_ALIASES[k] || k;
};

// How much farther a same-country airport may be before we stop preferring it. Without
// this, a remote territory whose geocoded country is the mainland's (St Thomas comes back
// as "United States") gets dragged thousands of km to a mainland zone. Measured sweep:
// no guard 97.63%, 1000 km 97.95%, 500 km 97.95%, 300 km 97.85%, 150 km 97.38%.
const SAME_COUNTRY_SLACK_KM = 500;

// Nearest airport that HAS an IANA zone. `country` is the location's country name when the
// geocoder supplied one. Returns {tz, km, airport, sameCountry} or null.
export async function nearestAirportTz(lat, lon, country) {
    const airports = await loadAirports();
    const D = Math.PI / 180, R = 6371;
    const la = lat * D, lo = lon * D, cl = Math.cos(la);
    const qx = cl * Math.cos(lo), qy = cl * Math.sin(lo), qz = Math.sin(la);
    const want = normCountry(country);

    // One pass, tracking the best overall and the best in-country. Ranking by squared
    // CHORD length through the sphere is monotonic in great-circle distance, so it orders
    // identically to a haversine while costing no trig per candidate beyond the position
    // itself — and unlike a lat/lon box it behaves at the poles and across the date line.
    let bg = null, bgD2 = Infinity, bc = null, bcD2 = Infinity;
    for (const a of airports) {
        if (!a.tz) continue;
        const ala = a.lat * D, alo = a.lon * D, ac = Math.cos(ala);
        const dx = ac * Math.cos(alo) - qx, dy = ac * Math.sin(alo) - qy, dz = Math.sin(ala) - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bgD2) { bgD2 = d2; bg = a; }
        if (want && d2 < bcD2 && normCountry(a.country) === want) { bcD2 = d2; bc = a; }
    }
    if (!bg) return null;

    const kmOf = (d2) => 2 * R * Math.asin(Math.min(1, Math.sqrt(d2) / 2));
    const label = (a) => a.iata || a.icao || a.city || a.name || "airport";
    const globalKm = kmOf(bgD2);
    if (bc) {
        const ckm = kmOf(bcD2);
        if (ckm - globalKm <= SAME_COUNTRY_SLACK_KM)
            return { tz: bc.tz, km: ckm, airport: label(bc), sameCountry: true };
    }
    return { tz: bg.tz, km: globalKm, airport: label(bg), sameCountry: false };
}

function supportedZone(tz) {
    if (!tz) return false;
    try {
        new Intl.DateTimeFormat("en", {timeZone: tz});
        return true;
    } catch {
        return false; // time zone data can be newer than the browser
    }
}

// Mutates and returns loc. Use Sitrec's map even for airports. Some old records have
// valid zone names that stopped matching local DST rules (e.g. Mexican border cities).
export async function ensureTz(loc, country) {
    if (!loc) return loc;
    const airportZone = supportedZone(loc.tz) ? loc.tz : "";
    delete loc.tzSource;
    let zones = [];
    try {
        const { loadTimeZoneMap, zonesAtPoint } = await import("./timeZoneMap.js" + VERSION);
        const map = await loadTimeZoneMap("../../", VERSION);
        zones = zonesAtPoint(map, loc.lat, loc.lon).filter(supportedZone);
    } catch (_) { /* Uncached map, offline or no gzip decoder. Try the airport estimate. */ }
    if (zones.length === 1) {
        loc.tz = zones[0];
        return loc;
    }
    const near = airportZone ? null : await nearestAirportTz(loc.lat, loc.lon, country).catch(() => null);
    if (zones.length > 1) {
        const preferred = airportZone || near?.tz;
        loc.tz = zones.includes(preferred) ? preferred : zones[0];
        loc.tzSource = "overlapping time zones (" + zones.join(", ") + ")";
    } else if (airportZone) {
        loc.tz = airportZone;
        loc.tzSource = "airport record (time zone map unavailable)";
    } else if (supportedZone(near?.tz)) {
        loc.tz = near.tz;
        loc.tzSource = `nearest airport (${near.airport}, ${Math.round(near.km)} km)`;
    } else {
        loc.tz = "";
    }
    return loc;
}

// ---- main resolver --------------------------------------------------------
export async function resolveLocation(query, {ground = false, previewOnly = false} = {}) {
    const q = (query || "").trim();
    if (!q) throw new Error("Empty location query");

    // Handle coordinates locally, including the degree signs on SHF's GPS labels.
    const pair = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*°?\s*,\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*°?$/.exec(q);
    if (pair) {
        const lat = Number(pair[1]), lon = Number(pair[2]);
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180)
            throw new Error("Latitude must be between −90 and 90 and longitude between −180 and 180.");
        return ensureTz({lat, lon, altKm: 0, name: q, short: q, source: "coordinates"});
    }
    if (q.includes(",") && /^[\d.,+\s°-]+$/.test(q))
        throw new Error("Enter two decimal coordinates, latitude first (e.g. 34.05, -118.24).");

    const qUpper = q.toUpperCase();
    const qLower = q.toLowerCase();
    const couldBeCode = /^[A-Z]{3,4}$/.test(qUpper);

    // Exact codes still work offline. Where a code doubles as a city name,
    // require uppercase ("Lima" is a city in Peru, "LIMA" is an airport in Italy).
    if (couldBeCode) {
        const airports = await loadAirports();
        const key = q.length === 3 ? "iata" : "icao";
        const matches = airports.filter(a => (a[key] || "").toUpperCase() === qUpper);
        const hit = matches[0];
        if (hit && (ground || matches.length === 1) && (q === qUpper || !airports.some(a => lc(a.city) === qLower)))
            return ensureTz(fromAirport(hit), hit.country);
    }

    // A partially typed place must never be sent to the geocoder.
    if (previewOnly) return null;

    // Route names are suggestions only. "New York" previously chose the first
    // matching airport in the file, which could be in a different time zone.
    if (!ground) {
        throw new Error("Select an airport from the suggestions, enter its code (JFK or KJFK), or enter latitude, longitude.");
    }

    // Nominatim — same endpoint Sitrec uses. addressdetails gives us the country, and
    // accept-language pins it (and display_name) to English: the country is matched against
    // airports.json's English names to pick the zone, and would otherwise arrive in whatever
    // language the browser asks for.
    let d;
    try {
        const r = await fetch(
            "https://nominatim.openstreetmap.org/search?format=json&addressdetails=1" +
                "&accept-language=en&limit=1&q=" + encodeURIComponent(q),
            { headers: { "User-Agent": "Sitrec-StarlinkFlares/1.0" } }
        );
        if (!r.ok) throw new Error("Geocoding failed");
        d = await r.json();
    } catch {
        throw new Error("Place search unavailable. Enter latitude, longitude or an airport code.");
    }
    if (!d.length) throw new Error("Couldn’t find that place. Check the spelling or enter latitude, longitude.");
    const dn = d[0].display_name || q;
    const address = d[0].address || {};
    const country = address.country || dn.split(",").pop().trim();
    const locality = address.city || address.town || address.village;
    const parts = [dn.split(",")[0].trim(), locality, address.state || address.region, country].filter(Boolean);
    return await ensureTz({
        lat: +d[0].lat,
        lon: +d[0].lon,
        altKm: 0,
        name: dn,
        short: [...new Set(parts)].join(", "),
        tz: "",
        source: "nominatim",
    }, country);
}

// Reverse-geocode a lat/lon to a short readable place name (city-ish + country),
// e.g. for a browser-geolocated origin. Returns a string or null if nothing usable.
export async function reverseGeocode(lat, lon) {
    try {
        const r = await fetch(
            "https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&accept-language=en&lat=" +
                encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lon),
            { headers: { "User-Agent": "Sitrec-StarlinkFlares/1.0" } }
        );
        if (!r.ok) return null;
        const d = await r.json();
        if (!d || d.error) return null;
        const a = d.address || {};
        const place = a.city || a.town || a.village || a.hamlet || a.suburb ||
            a.county || a.state || a.region;
        if (place && a.country) return place + ", " + a.country;
        return place || d.display_name || null;
    } catch {
        return null;
    }
}

// ---- autocomplete ---------------------------------------------------------
// Match where iata/icao/name/city contains the query (case-insensitive).
// Rank: exact code first, then prefix matches, then plain substring.
export async function searchAirports(query, limit = 8) {
    const q = (query || "").trim();
    if (!q) return [];

    const airports = await loadAirports();
    const qLower = q.toLowerCase();

    const scored = [];
    for (const a of airports) {
        const iata = lc(a.iata);
        const icao = lc(a.icao);
        const name = lc(a.name);
        const city = lc(a.city);

        // Skip records that don't match at all.
        const inIata = iata.includes(qLower);
        const inIcao = icao.includes(qLower);
        const inName = name.includes(qLower);
        const inCity = city.includes(qLower);
        if (!inIata && !inIcao && !inName && !inCity) continue;

        // Lower score = better. Exact code beats prefix beats substring.
        let score = 5;
        if (iata === qLower || icao === qLower) {
            score = 0;                              // exact code
        } else if (iata.startsWith(qLower) || icao.startsWith(qLower)) {
            score = 1;                              // code prefix
        } else if (name.startsWith(qLower) || city.startsWith(qLower)) {
            score = 2;                              // name/city prefix
        } else if (inName || inCity) {
            score = 3;                              // name/city substring
        } else {
            score = 4;                              // code substring (mid-string)
        }
        // Mild preference for "real" airports that have an IATA code.
        if (!a.iata) score += 0.5;

        scored.push({ rec: a, score });
    }

    scored.sort((p, q2) => p.score - q2.score);
    return scored.slice(0, limit).map((s) => s.rec);
}
