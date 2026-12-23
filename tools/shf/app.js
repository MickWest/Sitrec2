// app.js — main thread for the Starlink Flare Predictor.
//
// Responsibilities:
//   * form wiring, airport autocomplete, default date/time = now
//   * resolve origin / destination locations
//   * build the scan request (fixed location or flight path)
//   * obtain Starlink TLE text (file > sessionStorage cache > proxy > direct)
//   * hand off to flareWorker.js and render the returned flare events
//
// All physics lives in the worker / flareEngine.js. This file is pure UI/glue.

// Cache-busting: index.html loads this module as `app.js?v=<build timestamp>`.
// We read that query off our own URL and append it to everything we load, so the
// whole module graph (and airports.json, the worker, etc.) is versioned by the
// same build stamp. Each build => new query => the browser refetches; between
// builds everything stays cached. See VERSION below, reused for the Worker URL.
const VERSION = new URL(import.meta.url).search; // e.g. "?v=1716998400000" (or "")
const [
  { resolveLocation, searchAirports, loadAirports, reverseGeocode, ensureTz },
  { compass16, greatCircleDistanceKm, createObserverAt },
  { equatorialToAltAz, planetEquatorial, moonEquatorial, sunEquatorial },
  { BRIGHT_STARS },
  { compassRose, compassViewBox, horizonView, horizonWindow, flareSimSky, horizonProjection, flareBrightnessAt, skyBodiesSVG, MOTION_SAMPLE_MS, ROSE_CENTER, roseLabelXY },
  { generateDummyTLE },
  { clock, wallInstants, tzOffsetMs, compareSighting, flareLabel, reportRadiusMinutes, activityStats, ACTIVITY_LEVELS, NEAR_MINUTES, parseBearing },
] = await Promise.all([
  import("./location.js" + VERSION),
  import("./geo.js" + VERSION),
  import("./astro.js" + VERSION),
  import("./stars.js" + VERSION),
  import("./skyview.js" + VERSION),
  import("./dummyTLE.js" + VERSION),
  import("./sighting.js" + VERSION),
]);

// ---------------------------------------------------------------------------
// DOM handles
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const els = {
  form: $("form"), go: $("go"),
  origin: $("origin"), dest: $("dest"),
  originSug: $("origin-suggestions"), destSug: $("dest-suggestions"),
  originLocate: $("origin-locate"),
  date: $("date"), time: $("time"), zone: $("zone"), zoneNote: $("zone-note"),
  ground: $("ground"), flight: $("flight"), route: $("route"),
  bearing: $("bearing"), occurrence: $("occurrence"), forecast: $("forecast"), timeEcho: $("time-echo"),
  duration: $("duration"), alt: $("alt"),
  tlefile: $("tlefile"), fetchtle: $("fetchtle"), tlestatus: $("tlestatus"),
  status: $("status"), results: $("results"),
  formScreen: $("form-screen"), resultsScreen: $("results-screen"), edit: $("edit"),
  infoScreen: $("info-screen"), infoBack: $("info-back"),
  infoLookLike: $("info-looklike"), infoRose: $("info-rose"), infoHorizon: $("info-horizon"),
  installWrap: $("install-wrap"), installApp: $("install-app"),
  installModal: $("install-modal"), installModalTitle: $("install-modal-title"),
  installModalBody: $("install-modal-body"), installModalClose: $("install-modal-close"),
  topProgressWrap: $("top-progress"), topProgress: $("top-progress-bar"),
};

// Smallest signed difference a−b on a circle, in (−180, 180].
function angDiff(a, b) { return ((a - b + 540) % 360) - 180; }

// FORMAT=csv, not tle: the TLE format has no room for catalog numbers above
// 99999, so CelesTrak omits every object above that from its TLE feeds.
const CELESTRAK =
  "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=csv";

// ---------------------------------------------------------------------------
// Time-zone aware wall-clock <-> UTC helpers (per spec)
// ---------------------------------------------------------------------------

// Format a UTC ms back into a location's tz (or browser-local when tz empty).
function fmtTime(utcMs, tz, opts) {
  const o = Object.assign(
    { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" },
    opts || {});
  if (tz) o.timeZone = tz;
  return new Intl.DateTimeFormat(undefined, o).format(new Date(utcMs));
}
function fmtDate(utcMs, tz) {
  const o = { weekday: "short", year: "numeric", month: "short", day: "numeric" };
  if (tz) o.timeZone = tz;
  return new Intl.DateTimeFormat(undefined, o).format(new Date(utcMs));
}
function fmtDateShort(utcMs, tz) {   // compact, no year — e.g. "Fri, May 29"
  const o = { weekday: "short", month: "short", day: "numeric" };
  if (tz) o.timeZone = tz;
  return new Intl.DateTimeFormat(undefined, o).format(new Date(utcMs));
}
// Compact 12-hour label for an on-the-hour marker, e.g. "10pm", "12am", "1am".
function fmtHourLabel(utcMs, tz) {
  const o = { hour: "numeric", hour12: true };
  if (tz) o.timeZone = tz;
  return new Intl.DateTimeFormat("en-US", o).format(new Date(utcMs))
    .replace(/\s/g, "").toLowerCase();   // "10 PM" -> "10pm"
}
// Compact 12-hour clock label with minutes, e.g. "7:42pm" (sunset/sunrise markers).
function fmtClockLabel(utcMs, tz) {
  const o = { hour: "numeric", minute: "2-digit", hour12: true };
  if (tz) o.timeZone = tz;
  return new Intl.DateTimeFormat("en-US", o).format(new Date(utcMs))
    .replace(/\s/g, "").toLowerCase();   // "7:42 PM" -> "7:42pm"
}
// Short zone abbreviation (e.g. "PST", "MDT", "UTC") for a zone at a given instant.
// tz "" → the browser's local zone. Used for the form button and every where/when line
// so the location, date, and zone are always spelled out — never a bare "No Flares".
function zoneAbbrev(tz, atMs) {
  const o = { timeZoneName: "short", hour: "2-digit" };
  if (tz) o.timeZone = tz;
  const parts = new Intl.DateTimeFormat("en-US", o).formatToParts(new Date(atMs ?? Date.now()));
  const z = parts.find((p) => p.type === "timeZoneName");
  return z ? z.value : (tz || "local");
}

// ---------------------------------------------------------------------------
// Status / progress helpers
// ---------------------------------------------------------------------------
function setStatus(html) { els.status.innerHTML = html; }
function statusLine(text, cls) {
  const d = document.createElement("div");
  d.className = "line" + (cls ? " " + cls : "");
  d.textContent = text;
  els.status.appendChild(d);
  return d;
}
function showProgressBar() {
  const wrap = document.createElement("div");
  wrap.className = "progress";
  const inner = document.createElement("span");
  wrap.appendChild(inner);
  els.status.appendChild(wrap);
  return inner;
}

// ---------------------------------------------------------------------------
// Autocomplete
// ---------------------------------------------------------------------------
function airportLabel(rec) {
  const code = rec.iata || rec.icao || "";
  const place = [rec.city, rec.country].filter(Boolean).join(", ");
  return { code, name: rec.name || "", place };
}

function wireAutocomplete(input, box, onPick) {
  let items = [];
  let active = -1;
  let seq = 0;   // guards against out-of-order async results from fast typing

  const close = () => {
    box.hidden = true;
    box.innerHTML = "";
    active = -1;
    input.setAttribute("aria-expanded", "false");
  };

  const pick = (rec) => {
    const { code } = airportLabel(rec);
    // Prefer a code (unambiguous to resolveLocation); fall back to name.
    input.value = code || rec.name || `${rec.lat},${rec.lon}`;
    input._resolved = rec;          // cache so we skip a redundant resolve
    input._geoOrigin = null;        // an explicit pick supersedes any geolocated fix
    close();
    if (onPick) onPick(rec);        // e.g. origin → update the time-zone button
  };

  const render = () => {
    box.innerHTML = "";
    items.forEach((rec, i) => {
      const { code, name, place } = airportLabel(rec);
      const row = document.createElement("div");
      row.className = "suggestion" + (i === active ? " active" : "");
      row.setAttribute("role", "option");
      row.innerHTML =
        `<div class="s-code">${code}<span class="s-name">${escapeHtml(name)}</span></div>` +
        (place ? `<div class="s-sub">${escapeHtml(place)}</div>` : "");
      row.addEventListener("mousedown", (e) => { e.preventDefault(); pick(rec); });
      box.appendChild(row);
    });
    box.hidden = items.length === 0;
    input.setAttribute("aria-expanded", items.length ? "true" : "false");
  };

  input.addEventListener("input", async () => {
    input._resolved = null;
    input._geoOrigin = null;        // typing means the user wants THIS text, not the old fix
    const q = input.value.trim();
    const my = ++seq;
    if (q.length < 2) { items = []; close(); return; }
    // searchAirports is async (it awaits the airports dataset). Await it and drop
    // the result if a newer keystroke has since superseded this one.
    let results;
    try { results = await searchAirports(q, 8); } catch { results = []; }
    if (my !== seq) return;
    items = Array.isArray(results) ? results : [];
    active = -1;
    render();
  });

  input.addEventListener("keydown", (e) => {
    if (box.hidden || !items.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); active = (active + 1) % items.length; render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(items[active]); }
    else if (e.key === "Escape") { close(); }
  });

  input.addEventListener("blur", () => setTimeout(close, 120));
  input.form.addEventListener("reset", () => {
    ++seq; // Discard any suggestions still loading for the old location.
    items = [];
    input._resolved = input._geoOrigin = null;
    close();
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------------------------------------------------------------------------
// Location resolution (use cached autocomplete pick when available)
// ---------------------------------------------------------------------------
async function resolveField(input) {
  const q = input.value.trim();
  if (!q) return null;
  // Fixed by the browser's geolocation (the Origin button, or a blank-origin run whose
  // label is still in the box): those coordinates ARE the answer — don't round-trip the
  // display label through the geocoder.
  if (input._geoOrigin) return input._geoOrigin;
  if (input._resolved) {
    const r = input._resolved;
    return await ensureTz({
      lat: r.lat, lon: r.lon,
      altKm: (r.alt || 0) / 1000,
      name: r.name || (r.iata || r.icao || q),
      short: (r.iata || r.icao || "") + (r.city ? ", " + r.city : ""),
      tz: r.tz || "", source: "airport",
    }, r.country);
  }
  return await resolveLocation(q, {ground: !isRoute()});
}

// Ask the browser for the user's position (used when Origin is left blank).
function getBrowserLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser can't share a location — enter a place or airport."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (err) => reject(new Error("Couldn't get your location (" +
        (err && err.message ? err.message : "permission denied") +
        ") — enter a place or airport.")),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }
    );
  });
}

// Reuse a single lookup across blur, the zone preview and submit. An old
// geocode/GPS response must never replace a later edit or a picked airport.
let pendingOrigin = null;
let formOrigin = null;
function clearOrigin() {
  pendingOrigin = formOrigin = null;
  updateZone();
}

// Confirm the resolved place without repeating a coordinate pair or a GPS label.
function previewPlace(origin) {
  if (origin?.source === "nominatim") return origin.short;
  if (origin?.source === "airport") return origin.short || origin.name;
  return "";
}

async function previewDestination() {
  const text = els.dest.value.trim(), note = $("dest-place");
  note.textContent = "";
  if (!isRoute() || !text) return;
  const pick = els.dest._resolved;
  const job = pick ? resolveField(els.dest) : resolveLocation(text, {ground: false, previewOnly: true});
  const dest = await job.catch(() => null);
  if (isRoute() && text === els.dest.value.trim() && pick === els.dest._resolved) note.textContent = previewPlace(dest);
}

// Update the picker without waiting for blur on codes, coordinates and
// recognized departures. Only a committed place can trigger a web lookup.
async function previewTypedOrigin() {
  clearOrigin();
  const query = els.origin.value.trim();
  if (query.length < 3) return;
  const job = resolveLocation(query, {ground: !isRoute(), previewOnly: true});
  const origin = await job.catch(() => null);
  // A pick, blur, submit or later edit takes precedence over this preview.
  if (!origin || pendingOrigin || query !== els.origin.value.trim()) return;
  pendingOrigin = job;
  formOrigin = origin;
  updateZone();
}

async function previewOrigin(gps = false) {
  if (!gps && !els.origin.value.trim()) return;
  if (!pendingOrigin) {
    els.zoneNote.classList.remove("sr-only");
    els.zoneNote.textContent = gps ? "Getting your location…" : "Looking up location…";
    pendingOrigin = gps ? resolveBrowserLocation() : resolveField(els.origin);
  }
  const job = pendingOrigin;
  try {
    const origin = await job;
    if (job !== pendingOrigin) return;
    if (origin.source === "geolocation") {
      els.origin.value = origin.name;
      els.origin._resolved = null;
      els.origin._geoOrigin = origin;
    }
    formOrigin = origin;
    updateZone();
    return origin;
  } catch (err) {
    if (job === pendingOrigin) {
      pendingOrigin = null;
      els.zoneNote.classList.remove("sr-only");
      els.zoneNote.textContent = err.message || "Check the location.";
    }
  }
}

async function resolveBrowserLocation() {
  const pos = await getBrowserLocation();
  const name = await reverseGeocode(pos.lat, pos.lon);
  const label = name || [pos.lat, pos.lon].map(v => v.toFixed(4)).join(", ");
  return ensureTz({...pos, altKm: 0, name: label, short: label, source: "geolocation"});
}

async function locateOrigin() {
  const btn = els.originLocate;
  btn.disabled = true;
  btn.classList.add("busy");
  clearFormError();
  clearOrigin();
  await previewOrigin(true);
  btn.disabled = false;
  btn.classList.remove("busy");
}

// ---------------------------------------------------------------------------
// TLE acquisition
// ---------------------------------------------------------------------------
// True for either element-set format we accept: legacy TLE, or the OMM CSV that
// CelesTrak and Space-Track now publish the full catalogue in. The TLE format
// cannot express catalog numbers above 99999 — a limit the catalogue passed on
// 2026-07-11 — so TLE feeds silently omit the newest Starlinks.
function looksLikeTLE(text) {
  if (typeof text !== "string") return false;
  if (/(^|\n)1 \d/.test(text) && /(^|\n)2 \d/.test(text)) return true;
  // OMM CSV: a header row naming the OMM keywords, NORAD_CAT_ID always present.
  const firstLine = text.slice(0, text.indexOf("\n") + 1 || undefined);
  return firstLine.includes(",") && firstLine.includes("NORAD_CAT_ID");
}

function readFileText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Could not read the selected file."));
    r.readAsText(file);
  });
}

async function tryFetch(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const text = await res.text();
  if (!looksLikeTLE(text)) throw new Error("Response was not TLE data.");
  return text;
}

// Persistent TLE cache (localStorage so it survives reloads / offline use).
const TLE_CACHE_KEY = "starlinkTLE.v2";
const ONE_DAY = 86400000;

function readTLECache() {
  try {
    const o = JSON.parse(localStorage.getItem(TLE_CACHE_KEY));
    if (o && typeof o.text === "string" && looksLikeTLE(o.text) && Number.isFinite(o.fetchedMs)) return o;
  } catch (_) { /* unavailable / corrupt */ }
  return null;
}
function writeTLECache(text) {
  try { localStorage.setItem(TLE_CACHE_KEY, JSON.stringify({ text, fetchedMs: Date.now() })); } catch (_) {}
}

// Set to the in-flight TLE download (the startup background fetch, the Advanced "Fetch
// current TLE" button, or the in-results "Load current satellites" button) so a search
// started *during* the download awaits it instead of falling through to synthetic early.
let tleFetchInFlight = null;

// True once a real current TLE has been successfully loaded this session (background
// startup fetch, manual fetch, or a .tle file). Informational only — getTLEText keys
// off the cache freshness, not this — but the debug bridge surfaces it.
let useRealTLE = false;

// True iff a fresh (< 1 day) real TLE is cached and ready to use right now.
function haveFreshRealTLE() {
  const c = readTLECache();
  return !!(c && Date.now() - c.fetchedMs < ONE_DAY);
}

// Obtain a Starlink TLE set, returning { text, mode }:
//   file      — user-supplied .tle (Advanced); always wins
//   cache     — the real current TLE (downloaded at startup / on demand), fresh (< 1 day)
//   synthetic — fallback: a synthesised Starlink-like constellation (no network)
//
// Real data is the DEFAULT: a download is kicked off at startup (startBackgroundTLEFetch)
// and reused here whenever fresh. We fall back to synthetic only when the real data is
// unavailable (offline / fetch failed) OR the requested date is out of the TLE's useful
// range (inRange === false) — for those dates synthetic, anchored to that date, is apter.
async function getTLEText(fileInput, log, epochDate, inRange) {
  // 1) a user file is never marked as a current download.
  if (fileInput.files && fileInput.files[0]) {
    log("Reading TLE file…");
    const text = await readFileText(fileInput.files[0]);
    if (!looksLikeTLE(text)) throw new Error("That file does not look like TLE data.");
    return { text, mode: "file" };
  }

  // 2) Out of the current TLE's useful range → synthetic anchored to the requested date.
  //    Real elements are only valid near "now"; for far dates a synthetic constellation
  //    at that date gives the meaningful seasonal flare geometry the user asked about.
  if (!inRange) {
    log("Building a synthetic constellation for this date…");
    return { text: generateDummyTLE(epochDate || new Date()), mode: "synthetic" };
  }

  // 3) In range → prefer the real current TLE. If the startup/on-demand download is still
  //    running, wait for it so the freshly downloaded data applies to THIS search.
  if (tleFetchInFlight) {
    log("Finishing current TLE download…");
    try { await tleFetchInFlight; } catch (_) { /* failed — fall through to cache/synthetic */ }
  }
  const cache = readTLECache();
  if (cache && Date.now() - cache.fetchedMs < ONE_DAY) {
    log("Using current satellite data.");
    return { text: cache.text, mode: "cache" };
  }

  // 4) Real data unavailable (offline / fetch failed) → synthetic fallback.
  log("Couldn't load current satellites — using a synthetic constellation…");
  return { text: generateDummyTLE(epochDate || new Date()), mode: "synthetic" };
}

// Download the current Starlink TLE. Same-origin Sitrec proxy first (allow-listed
// `request`, server-cached, CORS-free), then direct Celestrak. Caches on success;
// throws on failure (e.g. offline).
async function fetchCurrentTLE() {
  // Strip from "/tools/" onward case-INSENSITIVELY (the tool may be served at /tools/SHF/ on a
  // case-insensitive filesystem), matching sitrecBaseURL(), so the proxy base path is always right.
  const basePath = new URL(sitrecBaseURL()).pathname.replace(/\/+$/, "");
  const sources = [basePath + "/sitrecServer/proxy.php?request=CURRENT_STARLINK", CELESTRAK];
  let lastErr;
  for (const url of sources) {
    // Set useRealTLE synchronously on success (before this promise resolves) so a
    // search awaiting the in-flight fetch sees that real data is now available.
    try { const text = await tryFetch(url); writeTLECache(text); useRealTLE = true; return text; }
    catch (e) { lastErr = e; }
  }
  throw new Error(lastErr ? lastErr.message : "network error");
}

// Kick off a current-TLE download in the background at startup, so real data is ready (or
// already cached) by the time the user runs a search. Non-blocking, best-effort: any
// failure (offline, rate-limited) just leaves us on the synthetic fallback. A search
// started before this finishes awaits it via tleFetchInFlight (see getTLEText step 3).
function startBackgroundTLEFetch() {
  // Already have a fresh real set (e.g. downloaded earlier today)? Reuse it, skip the download.
  if (haveFreshRealTLE()) { useRealTLE = true; return; }
  // Skip only when the browser is certain it's offline; otherwise try and fail gracefully.
  if (navigator.onLine === false) return;
  const p = fetchCurrentTLE().catch((e) => {
    console.warn("Background TLE download failed; synthetic until it's available:", e && e.message);
  });
  tleFetchInFlight = p;
  p.finally(() => { if (tleFetchInFlight === p) tleFetchInFlight = null; });
}

// Retry the last search in memory without saving a report to storage.
async function onLoadCurrentSats(btn) {
  if (btn.dataset.loading === "1") return;   // ignore re-clicks while in flight
  btn.dataset.loading = "1";
  btn.disabled = true;
  btn.classList.remove("load-err");
  btn.innerHTML = `<span class="spinner spinner-inline"></span> Loading current satellites…`;
  try {
    const text = await fetchCurrentTLE();
    if (!btn.isConnected || els.resultsScreen.hidden || !lastResults) return;
    const {req, origin, dest} = lastResults;
    runScan({...req, tleMode: "cache"}, origin, dest, text);
  } catch (e) {
    btn.dataset.loading = "0";
    btn.disabled = false;
    btn.classList.add("load-err");
    btn.innerHTML = `Couldn't load satellites (${escapeHtml(e.message || "offline?")}).<br>` +
                    `<span class="synth-cta">TAP TO RETRY</span>`;
  }
}

// ---------------------------------------------------------------------------
// Build request from form
// ---------------------------------------------------------------------------
const observerKey = "shfObserver";
function isRoute() { return els.flight.checked && els.route.checked; }

function showObserver() {
  const flight = els.flight.checked, route = isRoute();
  $("route-choice").hidden = !flight;
  $("flight-fields").hidden = !flight;
  $("destination").hidden = $("duration-field").hidden = !route;
  $("bearing-field").hidden = $("statement-field").hidden = route;
  $("statement").disabled = route;
  els.forecast.hidden = flight;
  els.dest.disabled = els.duration.disabled = !route;
  els.dest.required = route;
  els.alt.disabled = !flight;
  els.bearing.disabled = route;
  els.origin.placeholder = route ? "Departure airport or lat, lon" : flight ? "Aircraft location" : "Location";
  $("origin-label").textContent = els.origin.placeholder;
  $("origin-help").textContent = flight ? "Enter a position or tap the location button to use this device." : "Leave blank for current location.";
  $("alt-label").textContent = route ? "Cruise altitude (ft)" : "Aircraft altitude (ft MSL)";
  $("date-label").textContent = route ? "Departure date" : "Sighting date";
  $("time-label").textContent = route ? "Departure time" : "Sighting time";
  const help = $("bearing-help");
  help.classList.toggle("sr-only", !flight);
  els.bearing.title = help.textContent = flight
    ? "Only know the aircraft heading? Leave blank."
    : "Direction to the light. Enter a compass point or degrees from true north.";
  els.go.textContent = route ? "Check flight route" : "Check sighting";
  clearFormError();
  clearOrigin();
  previewDestination();
  if (els.origin.value.trim()) previewOrigin();
}

function inputZone() {
  const mode = els.zone.value;
  return mode === "utc" ? "UTC" : mode === "local" ? formOrigin?.tz : mode;
}
function wallTime() {
  return Date.parse(els.date.value + "T" + els.time.value + "Z");
}

// Until a date, time or occurrence is entered, the defaults represent the
// instant the form opened, even while a new location's zone is resolving.
let defaultMs = null;
let selectedMs = null;
function updateZone(instant = defaultMs) {
  const zone = inputZone();
  if (zone && instant !== null) {
    const {date, time} = clock(instant, zone);
    els.date.value = date;
    els.time.value = time;
    selectedMs = instant; // select the right occurrence when clocks repeat
  }
  updateTimeEcho();
  const wall = wallTime();
  resolveFormTime(zone, wall);
  updateZoneLabels(wall);
}

function resolveFormTime(zone, wall) {
  $("origin-place").textContent = previewPlace(formOrigin);
  const note = els.zoneNote;
  note.classList.remove("sr-only");
  $("time-conversion").textContent = "";
  const location = formOrigin ? (formOrigin.source === "nominatim" ? formOrigin.name : formOrigin.short || formOrigin.name) + " · " : "";
  const estimate = formOrigin?.tzSource && els.zone.value === "local" ? " · Check zone, estimated from " + formOrigin.tzSource : "";
  const prior = selectedMs;
  selectedMs = null;
  els.occurrence.hidden = $("occurrence-label").hidden = true;
  if (!zone) {
    note.textContent = formOrigin ? "Zone unavailable. Choose UTC or a named time zone." : "";
    return;
  }
  if (!Number.isFinite(wall)) { note.textContent = location + zone + estimate; return; }
  const choices = wallInstants(wall, zone);
  if (!choices.length) {
    note.textContent = "The clock skips this time in " + zone + ". Check the time or enter UTC.";
    return;
  }
  if (choices.length > 1) {
    els.occurrence.hidden = $("occurrence-label").hidden = false;
    els.occurrence.replaceChildren(new Option("Choose a time…", ""));
    const occurrences = choices.map((ms, i) => ({
      ms, order: i === 0 ? "First" : "Second", offset: clock(ms, zone).utcOffset, utc: clock(ms, "UTC").text,
    }));
    for (const {ms, order, offset, utc} of occurrences) {
      els.occurrence.add(new Option(order + " occurrence · " + offset + " · " + utc, String(ms)));
    }
    if (!choices.includes(prior)) {
      note.textContent = location + "Clocks go back in " + zone + "." + estimate;
      // A native phone picker may truncate the timestamp after the offset.
      // Keep both conversions visible until the user picks one.
      for (const {order, offset, utc} of occurrences) {
        const line = document.createElement("div");
        line.textContent = order + " · " + offset + " · " + utc;
        note.appendChild(line);
      }
      return;
    }
    els.occurrence.value = String(prior);
    selectedMs = prior;
  } else {
    selectedMs = choices[0];
  }
  const local = zone === "UTC" ? formOrigin?.tz : zone;
  const display = local && local !== "UTC" ? clock(selectedMs, local).text + " · " : "";
  note.textContent = location + display + clock(selectedMs, "UTC").text + estimate;
  // Keep the full conversion available to screen readers. Show the other
  // clock beside the date, including its date if it crosses midnight.
  note.classList.toggle("sr-only", !estimate && choices.length === 1);
  const otherZone = zone === "UTC" ? local : "UTC";
  if (otherZone && otherZone !== zone) {
    const other = clock(selectedMs, otherZone);
    const date = other.date !== els.date.value ? new Intl.DateTimeFormat("en-US", {
      timeZone: otherZone, month: "short", day: "numeric"
    }).format(selectedMs) + " · " : "";
    $("time-conversion").textContent = date + other.time + " " + zoneAbbrev(otherZone, selectedMs);
  }
}

// Some other countries use the same abbreviations. Only label U.S. zones
// with their seasonal abbreviation, including regional zones like Detroit.
function isUSZone(zone) {
  return zone === "Pacific/Honolulu" || /^America\/(Indiana|Kentucky|North_Dakota)\//.test(zone) ||
    /^America\/(Adak|Anchorage|Boise|Chicago|Denver|Detroit|Indianapolis|Juneau|Los_Angeles|Louisville|Menominee|Metlakatla|New_York|Nome|Phoenix|Sitka|Yakutat)$/.test(zone);
}

function compactOffset(ms, zone) {
  return clock(ms, zone).utcOffset.replace(/:00$/, "").replace(/([+−])0/, "$1");
}

// A zone change converts a known instant. Before the location is known
// (or while a clock change is unresolved), it instead keeps the typed time.
function pickerOffset(zone, wall) {
  if (!zone || !Number.isFinite(wall)) return "";
  if (selectedMs !== null) return compactOffset(selectedMs, zone);
  const times = wallInstants(wall, zone);
  if (!times.length) return "skipped";
  return "UTC" + times.map(ms => compactOffset(ms, zone).slice(3)).join(" / ");
}

// Native phone menus can truncate long names even when the closed control
// fits. Keep the offset at the start on phones, including on iOS system menus.
const phoneZones = window.matchMedia("(max-width: 540px)");
let namedZones, lastPickerTime;
function labelNamedZone({option, name, offset}) {
  option.textContent = !offset ? name : phoneZones.matches
    ? offset + " · " + name : name + " · " + offset;
}
function updateZoneLabels(wall) {
  const local = formOrigin?.tz;
  const offset = pickerOffset(local, wall);
  const abbreviation = local && isUSZone(local) && selectedMs !== null ? zoneAbbrev(local, selectedMs) : "";
  const localName = isRoute() ? "Local at departure" : "Local at location";
  const suffix = abbreviation ? abbreviation + " (" + offset + ")" : offset;
  els.zone.options[0].textContent = localName + (suffix ? " · " + suffix : "");

  // Avoid relabelling hundreds of options on every location keystroke.
  const key = selectedMs === null ? "wall:" + wall : selectedMs;
  if (key !== lastPickerTime) {
    lastPickerTime = key;
    for (const item of namedZones) {
      const next = pickerOffset(item.option.value, wall);
      if (item.offset === next) continue;
      item.offset = next;
      labelNamedZone(item);
    }
  }
  const value = els.zone.value;
  let name = offset ? "Local" + (abbreviation ? " · " + abbreviation : "") : localName;
  let shownOffset = offset;
  if (value === "utc") {
    name = "Zulu";
    shownOffset = "UTC+0";
  } else if (value !== "local") {
    const item = namedZones.find(entry => entry.option.value === value);
    name = item.name.split(" (")[0].split("/").pop();
    shownOffset = item.offset;
  }
  $("zone-name").textContent = name;
  $("zone-offset").textContent = shownOffset;
}

function wireZones() {
  if (Intl.supportedValuesOf) {
    const listed = new Set(Array.from(els.zone.options, option => option.value));
    const group = document.createElement("optgroup");
    group.label = "Other time zones";
    for (const zone of Intl.supportedValuesOf("timeZone")) {
      if (zone === "UTC" || listed.has(zone)) continue;
      group.append(new Option(zone.replace(/_/g, " "), zone));
    }
    els.zone.append(group);
  }
  namedZones = Array.from(els.zone.options).slice(2).map(option => ({option, name: option.text, offset: ""}));
  phoneZones.addEventListener?.("change", () => namedZones.forEach(labelNamedZone));
  // Explicit zone changes convert a known instant, including across midnight.
  els.zone.addEventListener("change", () => updateZone(selectedMs ?? defaultMs));
  els.occurrence.addEventListener("change", () => {
    defaultMs = null;
    selectedMs = els.occurrence.value ? +els.occurrence.value : null;
    updateZone();
  });
  for (const el of [els.date, els.time]) el.addEventListener("input", () => {
    defaultMs = null;
    updateZone();
  });
}

// Both hour cycles for a wire-format "HH:MM" (an <input type="time"> .value is ALWAYS
// 24-hour regardless of how the widget draws it) — e.g. "17:02" -> "17:02 · 5:02 pm".
// Arithmetic, not Intl, so the echo is identical on every browser and locale: an echo that
// inherited the browser's hour cycle would be blank exactly where the widget already is.
function bothHourCycles(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return "";
  const h = +m[1], mm = m[2];
  if (h > 23 || +mm > 59) return "";
  return `${String(h).padStart(2, "0")}:${mm} · ${h % 12 || 12}:${mm} ${h < 12 ? "am" : "pm"}`;
}

// Restate the entered time under the field. Rides the same refresh funnel as the zone chip,
// since both describe what the Time field currently means.
function updateTimeEcho() {
  if (els.timeEcho) els.timeEcho.textContent = bothHourCycles(els.time.value);
}

function fmtDuration(sec) {
  const minutes = Math.round(sec / 60);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} h`;
  return `${m} min`;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
// --- screen toggling -------------------------------------------------------
let activeWorker = null;

// Render a screen by name ("form" | "results" | "info") — toggles visibility ONLY,
// with no history changes, so it is safe to call from both navigation and the
// popstate handler. Preserves the side effects the old togglers had: terminate the
// flare worker when landing on the form, and build the info visuals (once) for info.
function renderScreen(name) {
  if (name !== "results") stopReplay();   // tear down the replay rAF/listeners when leaving results
  // Orientation sensors only run while the compass is actually on screen.
  if (name === "results") startCompassSensors(); else stopCompassSensors();
  if (name === "form" && activeWorker) { activeWorker.terminate(); activeWorker = null; }
  if (name === "form") { scanId++; stopLiveBurst(); stopLiveTimer(); showTopProgress(false); }   // leaving a running scan
  if (name === "info") buildInfoVisuals();
  els.formScreen.hidden = name !== "form";
  els.resultsScreen.hidden = name !== "results";
  els.infoScreen.hidden = name !== "info";
  window.scrollTo(0, 0);
}

// --- history-backed navigation ---------------------------------------------
// Entering a sub-view (results/info) pushes a history entry, so the browser's (and
// mouse's) Back button returns to the previous screen; the on-screen Edit/Back
// buttons call history.back() so manual and browser navigation share one code path
// and never desync the stack. The form is the base entry (replaceState in init);
// popstate renders the target screen WITHOUT pushing. Back from info pops to
// whatever entry was underneath (form or results), so no return-screen bookkeeping
// is needed — the history stack reproduces it losslessly.
function navigateResults() {
  // onSubmit is only reachable from the form, but guard against stacking a second
  // results entry on a re-submit so a single Back always reaches the form.
  if (history.state && history.state.screen === "results") {
    history.replaceState({ screen: "results" }, "");
  } else {
    history.pushState({ screen: "results" }, "");
  }
  renderScreen("results");
}

function navigateInfo() {
  history.pushState({ screen: "info" }, "");
  renderScreen("info");
}

function newReport() {
  if ($("statement").value.trim() &&
      !window.confirm("Start a new report? This clears the witness statement and all other report details.")) return;

  // Return to the original form entry so the next search replaces this
  // result in history. Forward must never reopen a discarded report.
  history.replaceState({screen: "form"}, "");
  history.back();
  renderScreen("form");
  lastResults = liveCtx = _fitState = null;
  liveStatusEl = liveHorizonEl = liveDirEl = null;
  liveFlares = [];
  horizonZoom = 1;
  horizonMode = "replay";
  els.results.replaceChildren();
  delete els.results.dataset.state;
  $("result-place").textContent = "Starlink Horizon Flares";
  $("result-announcement").textContent = "";

  const flight = els.flight.checked;
  els.form.reset();
  if (flight) els.flight.checked = true;
  for (const details of els.form.querySelectorAll("details")) details.open = false;
  els.occurrence.replaceChildren();
  els.tlestatus.textContent = "";
  setNowDefaults();
  showObserver();
  els.origin.focus({preventScroll: true});
}

// --- info screen visuals ---------------------------------------------------
let infoBuilt = false;

// Build the info screen's two live visuals once (they animate via SMIL forever):
//   * the "it looks like" naked-eye flare-train preview, and
//   * a demo of the same animated compass rose the results page shows.
function buildInfoVisuals() {
  if (infoBuilt) return;
  infoBuilt = true;
  if (els.infoLookLike) els.infoLookLike.innerHTML = flareSimSky();
  if (els.infoRose) {
    const arrows = [{ azDeg: 296 }, { azDeg: 322 }];
    const flares = [];
    for (let i = 0; i < 40; i++) flares.push({ azDeg: 296 + Math.random() * 26 });
    els.infoRose.innerHTML = compassRose(arrows, flares);
  }
  if (els.infoHorizon) {
    // A stylised example of the horizon "view from here": a low NW flare swarm with
    // drift arrows, a few orientation stars (unlabelled), and three hourly Sun markers
    // sliding across the top — the same builder the results page uses.
    const flares = [];
    for (let i = 0; i < 38; i++) {
      flares.push({
        azDeg: 296 + Math.random() * 26, elDeg: 4 + Math.random() * 13,
        dAzDeg: 0.7 + Math.random() * 0.6, dElDeg: (Math.random() - 0.35) * 0.5, intensity: 0.85,
      });
    }
    const stars = [
      { name: "", azDeg: 288, altDeg: 24, mag: 2.0 },
      { name: "", azDeg: 312, altDeg: 27, mag: 2.2 },
      { name: "", azDeg: 330, altDeg: 17, mag: 1.9 },
    ];
    const sunMarks = [
      { azDeg: 299, label: "10pm" }, { azDeg: 309, label: "11pm" }, { azDeg: 319, label: "12am" },
    ];
    els.infoHorizon.innerHTML =
      horizonView({ stars, bodies: [], flares, sunMarks, ...horizonWindow(flares) });
  }
}

// --- Merged scanning + results view --------------------------------------------
// There is no separate loading screen: the results layout appears immediately and the
// compass rose + horizon view populate in real time as the worker STREAMS flares. A thin
// orange bar at the top of the window shows scan progress. We re-render at 10 Hz from the
// flares accumulated so far; the final worker "result" then replaces the live view with
// the polished renderResults (animated rose, Open-in-Sitrec, notes).
let liveFlares = [];
let liveDirty = false;
let liveTimer = null;
let liveCtx = null;                              // { req, origin, dest }
let liveStatusEl = null, liveHorizonEl = null;
let liveDirEl = null;

// While scanning, each newly-found flare fires a ONE-SHOT 60× playback of its moving dot
// along its path (over the replay-mode dim-streak backdrop), so the wide view fills with a
// flurry of dots as the area populates. Distinct from the post-scan replay (1× looping).
// reg = active bursts {f, t0}; seen = flares already fired; proj = current framing. The rAF
// redraws the .replay-flares group of the LIVE horizon SVG each frame from the registry, so
// dots survive the 10 Hz SVG rebuilds (which only redraw the static backdrop).
let liveBurst = null;
const LIVE_BURST_SPEED = 60;
// Wide-view flare style, cycled by the ★ button: 'dots' (disk + arrow) → 'streaks' (timelapse
// lines) → 'replay' (animated, time-driven playback). Default is the replay animation (looping,
// non-live); the ★ cycles on to dots/streaks. Persists across renders this session.
let horizonMode = "replay";
const HMODES = ["dots", "streaks", "replay"];

// Wide-view zoom, cycled by the magnifier button: 1× (default) → 2× → 4× → 1×. Zoom narrows the
// projection window (halfWidth/elMax ÷ factor) so POSITIONS spread out while element sizes (text,
// dots, lines — all absolute px) stay the same; everything re-frames around the same centre.
let horizonZoom = 1;
const ZOOMS = [1, 2, 4];
function zoomWin(win) {
  return horizonZoom > 1
    ? { ...win, halfWidthDeg: win.halfWidthDeg / horizonZoom, elMaxDeg: win.elMaxDeg / horizonZoom }
    : win;
}

// Wide-view container: the horizon SVG (rebuilt on render/toggle) plus two persistent overlay
// buttons at the left edge that survive the SVG rebuilds — ★ cycles the style, and ⏱ (shown
// only when "now" is inside the flaring window) plays the replay anchored to the real clock.
function horizonWrapHTML(svg) {
  return `<div class="horizon-wrap"><div class="horizon-svg">${svg}</div>`
    + `<button type="button" class="hv-zoom${horizonZoom > 1 ? " on" : ""}" `
    + `aria-label="Zoom the wide view: 1×, 2×, 4×" title="Zoom: 1× → 2× → 4×">${horizonZoom}×</button>`
    + `<button type="button" class="hv-toggle${horizonMode !== "dots" ? " on" : ""}" `
    + `aria-label="Cycle wide-view style: dots, streaks, replay" `
    + `title="View: dots → timelapse streaks → replay">★</button>`
    + `</div>`;
}

// Thin orange progress bar fixed at the very top of the window.
function setTopProgress(frac) {
  if (!els.topProgress) return;
  els.topProgress.style.width = (Math.max(0, Math.min(1, frac || 0)) * 100).toFixed(1) + "%";
}
function showTopProgress(on) {
  if (els.topProgressWrap) els.topProgressWrap.classList.toggle("on", !!on);
  if (!on) setTopProgress(0);
}

function setLiveStatus(html) { if (liveStatusEl) liveStatusEl.innerHTML = html; }

// A flight can cross midnight on either clock. Date each range independently,
// and label both offsets if the flight spans a daylight-saving transition.
function routeRange(t1, t2, zone) {
  const start = clock(t1, zone), end = clock(t2, zone);
  const day = new Intl.DateTimeFormat("en-US", {timeZone: zone, month: "short", day: "numeric"});
  const changed = start.utcOffset !== end.utcOffset;
  const first = day.format(t1) + " " + start.time + (changed ? " " + zoneAbbrev(zone, t1) : "");
  if (t1 === t2) return first + " " + zoneAbbrev(zone, t1);
  const split = start.date !== end.date;
  return first + (split ? " – " + day.format(t2) + " " : "–") + end.time + " " + zoneAbbrev(zone, t2);
}

function routeMeta(req, origin, dest, t1, t2) {
  const label = loc => loc.source === "airport" ? loc.short.split(",")[0] : loc.short || loc.name;
  const other = req.zone === "UTC" ? origin.tz : "UTC";
  return label(origin) + " → " + label(dest) +
    (other && other !== req.zone ? " · " + routeRange(t1, t2, other) : "");
}

function routeSchedule(req, origin, dest) {
  const end = req.startMs + req.durationSec * 1000;
  return "Flight forecast · " + routeRange(req.startMs, end, req.zone) + " · " +
    routeMeta(req, origin, dest, req.startMs, end);
}

function routeNote(req) {
  if (req?.mode !== "flight") return "";
  const altitude = Math.round(req.cruiseAltKm / 0.0003048).toLocaleString("en-US");
  return '<div class="sim-note route-note">' + fmtDuration(req.durationSec) + (req.autoDuration ? " (estimated)" : "") +
    " · " + altitude + " ft" + (req.assumedAltitude ? " (assumed)" : "") +
    ". SHF models a level flight along a great-circle route. Sitrec adds climb and descent.</div>";
}

// Build the live results scaffold once: a status line + the two SVG panels + legend.
// The panels stay empty until flares stream in; setLiveStatus narrates the pre-scan
// phases (locating, loading TLE) and then the running flare count.
function setupLiveResults(req, origin, dest) {
  stopReplay();      // a fresh scan tears down any replay animation from the previous result
  stopLiveBurst();   // …and any leftover live-burst animator
  $("result-place").textContent = req.report
    ? (origin.short || origin.name) + " · " + req.report.timeLabel + " " + zoneAbbrev(req.zone, req.startMs)
    : "Starlink Horizon Flares";
  $("result-announcement").textContent = req.report ? "Checking sighting…" : "Scanning for flares…";
  if (req.report) {
    const pending = Array(2 * reportRadiusMinutes(req.airborne)).fill(null);
    els.results.innerHTML = sightingHeader(req) + reportPanels(pending, horizonWrapHTML(emptyReportSky(req))) +
      '<div class="results-tail-reserve result-actions" aria-hidden="true"></div>';
  } else {
    const place = dest ? routeSchedule(req, origin, dest) : origin.short || origin.name;
    els.results.innerHTML =
      '<div class="r-when" id="live-status">Preparing scan…</div>' +
      '<div class="r-dir" id="live-dir"></div>' +
      '<div class="r-meta" id="live-meta">' + escapeHtml(place) + '</div>' +
      '<div class="sky-panels">' + roseBoxHTML() +
      horizonWrapHTML('<svg viewBox="0 -30 760 330" class="horizon-view"></svg>') + '</div>' +
      skyLegend() + '<div class="results-tail-reserve" aria-hidden="true">' +
      '<button type="button" class="go-btn sitrec-btn" tabindex="-1">Open in Sitrec ↗</button>' +
      routeNote(req) + '<div class="sim-note synth">⚠<br><span class="synth-cta">&nbsp;</span></div></div>';
  }
  // The live scaffold reuses ".r-when" for its status line, so tests/automation must NOT treat
  // that class as "results are final". data-state is the unambiguous marker: "scanning" now,
  // flipped to "final" by renderResults/renderNoFlares/renderError when the real screen renders.
  els.results.dataset.state = "scanning";
  liveStatusEl = document.getElementById("live-status");
  liveDirEl = document.getElementById("live-dir");
  liveHorizonEl = els.results.querySelector(".horizon-svg");   // the SVG holder inside the wrap
  // A new results session: re-measure the compass size once, then hold it. Painting an
  // empty rose (no arrows, no flares) right away means the box is at its final size from
  // the very first frame instead of collapsing to zero height until flares arrive.
  _roseW = 0;
  _fitState = { arrows: [], flares: [], live: true };
  paintRose([], [], true);
  scheduleFit();      // re-measure once laid out, in case the first paint was pre-layout
  wireRoseCompass();
  const btn = els.results.querySelector(".hv-toggle");
  if (btn) btn.addEventListener("click", () => {
    horizonMode = HMODES[(HMODES.indexOf(horizonMode) + 1) % HMODES.length];
    btn.classList.toggle("on", horizonMode !== "dots");
    liveRender();   // re-draw immediately (replay shows as static streaks until the scan finishes)
  });
  const zbtn = els.results.querySelector(".hv-zoom");
  if (zbtn) zbtn.addEventListener("click", () => {
    horizonZoom = ZOOMS[(ZOOMS.indexOf(horizonZoom) + 1) % ZOOMS.length];
    zbtn.textContent = horizonZoom + "×";
    zbtn.classList.toggle("on", horizonZoom > 1);
    liveRender();
  });
  startLiveBurst();   // begin the rAF loop that animates each newly-found flare's 60× dot burst
}

// --- live "flurry of dots" burst animator ----------------------------------
function stopLiveBurst() {
  if (liveBurst) { if (liveBurst.raf) cancelAnimationFrame(liveBurst.raf); liveBurst = null; }
}

function startLiveBurst() {
  stopLiveBurst();
  liveBurst = { reg: [], seen: new Set(), proj: null, raf: 0 };
  const frame = () => {
    if (!liveBurst) return;
    drawLiveBurst();
    liveBurst.raf = requestAnimationFrame(frame);
  };
  liveBurst.raf = requestAnimationFrame(frame);
}

// Register any newly-arrived visible flares for a one-shot burst (t0 = now), and keep the
// projection in sync — the framing window grows as flares accumulate, so the dots' screen
// positions must use the CURRENT projection (recomputed by liveRender each redraw).
function updateLiveBurst(flares, proj) {
  if (!liveBurst) return;
  liveBurst.proj = proj;
  for (const f of flares) {
    if (liveBurst.seen.has(f)) continue;
    liveBurst.seen.add(f);
    liveBurst.reg.push({ f, t0: performance.now() });
  }
}

// Draw the currently-bursting dots into the live horizon SVG's .replay-flares group. Each
// flare plays from its start to its end at 60× wall-clock, then drops out of the registry
// (leaving only its dim streak in the backdrop). Mirrors startReplay's per-dot drawing.
function drawLiveBurst() {
  const lb = liveBurst;
  if (!lb || !lb.proj || !liveHorizonEl) return;
  const g = liveHorizonEl.querySelector(".replay-flares");
  if (!g) return;   // not in replay mode (no animated layer) — nothing to draw
  const proj = lb.proj, now = performance.now();
  let s = "";
  for (let i = lb.reg.length - 1; i >= 0; i--) {
    const { f, t0 } = lb.reg[i];
    const dur = (f.endMs - f.startMs) || 1;
    const elapsed = (now - t0) * LIVE_BURST_SPEED;   // scaled real-ms since the flare's start
    if (elapsed > dur) { lb.reg.splice(i, 1); continue; }   // one-shot finished
    const t = f.startMs + elapsed;
    const b = flareBrightnessAt(f, t);
    if (b <= 0.01) continue;
    const k = (t - (f.peakMs ?? t)) / MOTION_SAMPLE_MS;
    const az = f.azDeg + (f.dAzDeg || 0) * k;
    if (!proj.inWin(az)) continue;
    const x = proj.xOf(az), y = proj.yOf(f.elDeg + (f.dElDeg || 0) * k);
    const r = (1.0 + 2.0 * b).toFixed(2);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="url(#rflareDot)" opacity="${Math.min(1, 0.5 + b).toFixed(3)}"/>`;
  }
  g.innerHTML = s;
}

function startLiveTimer() {
  stopLiveTimer();
  liveTimer = setInterval(() => { if (liveDirty) { liveDirty = false; liveRender(); } }, 100);   // 10 Hz
}
function stopLiveTimer() { if (liveTimer) { clearInterval(liveTimer); liveTimer = null; } }

// Redraw the rose + horizon + status from the flares accumulated so far. Cheap enough to
// run at 10 Hz; the compass rose is drawn in "live" mode (no animated sprinkle, which
// would otherwise restart every frame).
function liveRender() {
  if (!liveCtx) return;
  const {req} = liveCtx;
  // Only visible flares drive the live count/plot (the shared f.visible flag, as final).
  const flares = liveFlares.filter((f) => f.visible);
  if (!flares.length) return;
  const tz = liveCtx.req.zone;
  let t1 = Infinity, t2 = -Infinity, startAz = flares[0].azDeg, endAz = flares[0].azDeg;
  let startT = Infinity, endT = -Infinity;
  for (const f of flares) {
    if (f.startMs < t1) t1 = f.startMs;
    if (f.endMs > t2) t2 = f.endMs;
    if (f.peakMs < startT) { startT = f.peakMs; startAz = f.azDeg; }
    if (f.peakMs > endT) { endT = f.peakMs; endAz = f.azDeg; }
  }
  const {stars, bodies, sunMarks} = skyForWindow(req, t1, t2, req.report ? req.startMs : t1);
  const hvFlares = flares.map((f) =>
    ({ azDeg: f.azDeg, elDeg: f.elDeg, dAzDeg: f.dAzDeg, dElDeg: f.dElDeg, intensity: f.intensity,
       startMs: f.startMs, peakMs: f.peakMs, endMs: f.endMs, coreStartMs: f.coreStartMs, coreEndMs: f.coreEndMs }));
  const win = horizonWindow(hvFlares);
  const moved = compass16(startAz) !== compass16(endAz) && Math.abs(angDiff(endAz, startAz)) >= 12;
  const arrows = moved ? [{ azDeg: startAz }, { azDeg: endAz }] : [{ azDeg: startAz }];
  if (!req.report) {
    const range = liveCtx.dest ? escapeHtml(routeRange(t1, t2, tz)) :
      fmtTime(t1, tz, {second: undefined}) + "–" + fmtTime(t2, tz, {second: undefined}) + " " + escapeHtml(zoneAbbrev(tz, t1));
    if (liveCtx.dest) $("live-meta").textContent = routeMeta(req, liveCtx.origin, liveCtx.dest, t1, t2);
    setLiveStatus("Scanning… <b>" + flares.length + "</b> flare" + (flares.length === 1 ? "" : "s") + " · <span>" + range + "</span>");
  }
  // "Look …" direction line — same content as the final header, shown live for a stable layout.
  if (liveDirEl) liveDirEl.innerHTML = moved ? `Look <b>${compass16(startAz)}</b> → <b>${compass16(endAz)}</b>` : `Look <b>${compass16(startAz)}</b>`;
  _fitState = { arrows, flares: hvFlares, live: true };
  paintRose(arrows, hvFlares, true);      // frozen width — the box never resizes mid-scan
  // Use replay mode live: it draws the dim (12%) streak backdrop AND the empty .replay-flares
  // layer the burst animator fills with the 60× flurry of dots as flares stream in. (dots/
  // streaks modes have no animated layer, so the burst simply doesn't draw there.)
  const liveMode = horizonMode;
  if (liveHorizonEl) liveHorizonEl.innerHTML = horizonView({ stars, bodies, flares: hvFlares, sunMarks, reserveHours: true, report: liveCtx.req.report, mode: liveMode, ...zoomWin(win) });
  if (liveMode === "replay") updateLiveBurst(flares, horizonProjection(zoomWin(win)));
}

// Include both dates when the UTC conversion crosses midnight.
function whereWhenInner(req, origin, dest) {
  if (!req || !origin || !Number.isFinite(req.startMs)) return "";
  const place = dest ? (origin.short || origin.name) + " → " + (dest.short || dest.name)
                     : origin.short || origin.name;
  const zone = req.zone === "UTC" ? origin.tz : req.zone;
  const local = zone && zone !== "UTC" ? clock(req.startMs, zone).text + " · " : "";
  const label = dest ? "Departure" : req.report ? "Sighting" : "From";
  return escapeHtml(place + " · " + label + " " + local + clock(req.startMs, "UTC").text);
}
function whereWhenLine(req, origin, dest) {
  const inner = whereWhenInner(req, origin, dest);
  return inner ? `<div class="r-meta">${inner}</div>` : "";
}

function renderError(msg, req, origin, dest) {
  stopLiveBurst();   // the live DOM (and its .replay-flares target) is about to be replaced
  els.results.innerHTML =
    `<div class="verdict no">Couldn't compute flares</div>${whereWhenLine(req, origin, dest)}
     <div class="no-flares"><p>${escapeHtml(msg)}</p>
       <p>Use <b>Edit</b> (top-left) to change your inputs and try again.</p></div>`;
  $("result-announcement").textContent = "Couldn’t compute flares. " + msg;
  els.results.dataset.state = "final";   // real (error) screen is up (see setupLiveResults)
}

// {name, azDeg, altDeg, mag} for bright stars above the horizon at a place/time.
function visibleStars(latDeg, lonDeg, date) {
  const out = [];
  for (const s of BRIGHT_STARS) {
    const aa = equatorialToAltAz(s.raDeg, s.decDeg, latDeg, lonDeg, date);
    if (aa.altDeg > -1) out.push({ name: s.name, azDeg: aa.azDeg, altDeg: aa.altDeg, mag: s.mag });
  }
  return out;
}

// Bright planets (distinct colours) and the Moon (grey, 2× size) above the horizon.
const PLANET_COLORS = [
  ["Venus", "#5dff8a"],   // green
  ["Mars", "#ff5a4d"],    // red
  ["Jupiter", "#ffd24a"], // yellow
  ["Saturn", "#6db4ff"],  // blue
];
function visibleBodies(latDeg, lonDeg, date) {
  const out = [];
  for (const [name, color] of PLANET_COLORS) {
    const eq = planetEquatorial(name, date);
    if (!eq) continue;
    const aa = equatorialToAltAz(eq.raDeg, eq.decDeg, latDeg, lonDeg, date);
    if (aa.altDeg > -1) out.push({ name, azDeg: aa.azDeg, altDeg: aa.altDeg, color, r: 3.4 });
  }
  const m = moonEquatorial(date);
  const ma = equatorialToAltAz(m.raDeg, m.decDeg, latDeg, lonDeg, date);
  if (ma.altDeg > -1) out.push({ name: "Moon", azDeg: ma.azDeg, altDeg: ma.altDeg, color: "#cfd4dc", r: 6.8 });
  return out;
}

// On a flight, the Sun markers, replay and flare predictions all need the
// aircraft's position at the marked time. The first flare can be hours away.
function skyForWindow(req, t1, t2, skyMs) {
  const observerAt = createObserverAt(req);
  const {lat, lon} = observerAt(skyMs);
  const date = new Date(skyMs);
  const sunMarks = [
    ...sunRiseSetMarkers(t1, t2, req.zone, observerAt),
    ...sunHourMarkers(t1, t2, req.zone, observerAt),
  ];
  return {observerAt, stars: visibleStars(lat, lon, date), bodies: visibleBodies(lat, lon, date), sunMarks};
}

function sunPositionAt(utcMs, {lat, lon}) {
  const d = new Date(utcMs);
  const eq = sunEquatorial(d);
  return equatorialToAltAz(eq.raDeg, eq.decDeg, lat, lon, d);
}

function sunAzimuthAt(utcMs, lat, lon) {
  return sunPositionAt(utcMs, {lat, lon}).azDeg;
}

// One Sun azimuth marker per whole local hour in the visible window.
function sunHourMarkers(t1, t2, tz, observerAt) {
  const HOUR = 3600000;
  // ms the zone is ahead of UTC at a given instant (browser-local when tz empty).
  const offAt = (ms) => tz ? tzOffsetMs(new Date(ms), tz)
                           : -new Date(ms).getTimezoneOffset() * 60000;
  const off0 = offAt(t1);
  const out = [];
  // First whole local hour at or after t1, then step hour by hour to t2. Each
  // local-hour boundary is re-projected to UTC with the offset at that instant,
  // so a DST/odd-offset change inside the (short) window is still placed correctly.
  let local = Math.ceil((t1 + off0) / HOUR) * HOUR;
  for (let i = 0; i < 48; i++, local += HOUR) {        // 48 = generous safety cap
    const utc = local - offAt(local - off0);
    if (utc > t2) break;
    if (utc < t1) continue;
    out.push({ azDeg: sunPositionAt(utc, observerAt(utc)).azDeg, label: fmtHourLabel(utc, tz) });
  }
  return out;
}

// Sunset before the window and sunrise after it, as { azDeg, label, kind } markers for the
// same headroom band as the hourly ticks. "Set"/"rise" is the standard −0.833° (refraction plus
// the solar semi-diameter). Each is searched up to 24 h out in 10-minute steps, then bisected
// to ~1 s. A polar day or night has no crossing, so that marker is simply omitted.
function sunRiseSetMarkers(t1, t2, tz, observerAt) {
  const SET_ALT = -0.833, STEP = 600000, SPAN = 24 * 3600000;
  const up = (t) => sunPositionAt(t, observerAt(t)).altDeg > SET_ALT;
  // Bisect a crossing bracketed by [a, b], where up(a) !== up(b).
  const refine = (a, b) => {
    const upA = up(a);
    while (b - a > 1000) { const m = (a + b) / 2; if (up(m) === upA) a = m; else b = m; }
    return (a + b) / 2;
  };
  const mark = (t, kind) => ({
    azDeg: sunPositionAt(t, observerAt(t)).azDeg, kind,
    label: `${kind === "sunset" ? "Sunset" : "Sunrise"} ${fmtClockLabel(t, tz)}`,
  });
  const out = [];
  for (let t = t1; t > t1 - SPAN; t -= STEP) {          // last up→down crossing before t1
    if (!up(t) && up(t - STEP)) { out.push(mark(refine(t - STEP, t), "sunset")); break; }
  }
  for (let t = t2; t < t2 + SPAN; t += STEP) {          // first down→up crossing after t2
    if (!up(t) && up(t + STEP)) { out.push(mark(refine(t, t + STEP), "sunrise")); break; }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Replay mode — animate the flares over the window at 1× real time
// ---------------------------------------------------------------------------
// The ★ "replay" view plays the prediction the way it will actually look: each satellite
// brightens, holds, and fades over its REAL duration (shared flareBrightnessAt), drifting along
// its real apparent path, with the faint timelapse streaks behind for context. A draggable Sun
// under the horizon marks the current instant (at the Sun's true azimuth) and scrubs time.
// Playback starts at the busiest minute and loops over the window; long gaps with nothing
// visible are skipped (each flare still plays at 1×). The ⏱ button anchors it to the real
// clock instead (only offered when "now" is inside the window). One rAF loop drives it all.
let replayCtl = null;

function stopReplay() {
  if (replayCtl) { replayCtl.stop(); replayCtl = null; }
}

function startReplay(o) {
  stopReplay();
  const root = o.root.querySelector("svg") || o.root;
  const flaresG = root.querySelector(".replay-flares");
  if (!flaresG) return;
  const sunG = root.querySelector(".replay-sun");
  const bodiesG = root.querySelector(".replay-bodies");   // stars + planets (redrawn each second)
  const timeEl = root.querySelector(".replay-time");      // live HH:MM:SS readout
  // LIVE badges (above the time, below the Sun) show only when anchored to the real clock.
  root.querySelectorAll(".replay-live").forEach((e) => e.setAttribute("visibility", o.realtime ? "visible" : "hidden"));
  const { proj, flares, t1, t2, peakMs, observerAt, tz } = o;
  const clampT = (t) => (t < t1 ? t1 : t > t2 ? t2 : t);
  let lastSec = null;   // throttles the slow-moving sky + the seconds readout to 1 Hz

  // Pre-sample the Sun's screen-x across the window for placing + scrubbing the Sun icon.
  const NS = 120, sunX = new Array(NS + 1), sunT = new Array(NS + 1);
  for (let i = 0; i <= NS; i++) {
    const t = t1 + (t2 - t1) * (i / NS);
    sunT[i] = t;
    sunX[i] = proj.xOf(sunPositionAt(t, observerAt(t)).azDeg);
  }
  const clampX = (x) => Math.max(proj.padL, Math.min(proj.W - proj.padR, x));
  const anyActive = (t) => flares.some((f) => t >= f.startMs - 500 && t <= f.endMs + 400);
  const nextStart = (t) => { let m = Infinity; for (const f of flares) if (f.startMs > t && f.startMs < m) m = f.startMs; return m; };

  const ctl = { realtime: !!o.realtime, dragging: false, stopped: false, raf: 0,
                t: o.realtime ? clampT(Date.now()) : peakMs, last: 0 };
  replayCtl = ctl;

  // Render the flares active at time t (positioned + brightened), and move the Sun.
  function draw(t) {
    let s = "";
    for (const f of flares) {
      const b = flareBrightnessAt(f, t);
      if (b <= 0.01) continue;
      const k = (t - (f.peakMs ?? t)) / MOTION_SAMPLE_MS;
      const az = f.azDeg + (f.dAzDeg || 0) * k;
      if (!proj.inWin(az)) continue;
      const x = proj.xOf(az), y = proj.yOf(f.elDeg + (f.dElDeg || 0) * k);
      // A single white dot sized by brightness, edge-softened by the gradient (the solid part
      // is ~88% of r, so the visible disk ≈ 0.9 + 1.8·b px with just a ~12% feather beyond it).
      const r = (1.0 + 2.0 * b).toFixed(2);
      s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="url(#rflareDot)" opacity="${Math.min(1, 0.5 + b).toFixed(3)}"/>`;
    }
    flaresG.innerHTML = s;
    const {lat: obsLat, lon: obsLon} = observerAt(t);
    if (sunG) sunG.setAttribute("transform",
      `translate(${clampX(proj.xOf(sunAzimuthAt(t, obsLat, obsLon))).toFixed(1)},0)`);
    // Once per second: advance the (slowly rotating) stars/planets and the time readout.
    const sec = Math.floor(t / 1000);
    if (sec !== lastSec) {
      lastSec = sec;
      const d = new Date(t);
      if (bodiesG) bodiesG.innerHTML = skyBodiesSVG(visibleStars(obsLat, obsLon, d), visibleBodies(obsLat, obsLon, d), proj);
      if (timeEl) timeEl.textContent = fmtTime(t, tz) + " " + zoneAbbrev(tz, t);
    }
  }

  function frame(ts) {
    if (ctl.stopped) return;
    if (ctl.realtime) {
      ctl.t = clampT(Date.now());
    } else if (!ctl.dragging) {
      if (ctl.last) {
        ctl.t += (ts - ctl.last);                     // 1× real time
        if (ctl.t > t2) ctl.t = t1;                   // loop the window
        else if (!o.report && !anyActive(ctl.t)) {                 // skip long dead gaps between flares
          const ns = nextStart(ctl.t);
          if (ns === Infinity) ctl.t = t1;
          else if (ns - ctl.t > 1500) ctl.t = ns - 600;
        }
      }
      ctl.last = ts;
    } else {
      ctl.last = ts;                                  // dragging — hold time, keep last fresh
    }
    draw(ctl.t);
    ctl.raf = requestAnimationFrame(frame);
  }

  // --- Sun drag = scrub time (map pointer-x to the nearest pre-sampled instant) ---
  function xToTime(clientX, clientY) {
    let lx;
    try {
      const p = root.createSVGPoint(); p.x = clientX; p.y = clientY;
      lx = p.matrixTransform(root.getScreenCTM().inverse()).x;
    } catch (_) {
      const r = root.getBoundingClientRect();
      lx = (clientX - r.left) / r.width * proj.W;     // rough fallback
    }
    let bi = 0, bd = Infinity;
    for (let i = 0; i <= NS; i++) { const d = Math.abs(sunX[i] - lx); if (d < bd) { bd = d; bi = i; } }
    return sunT[bi];
  }
  const hit = sunG && sunG.querySelector(".replay-sun-hit");
  function onDown(e) {
    if (ctl.realtime) return;                         // real-time isn't scrubbable
    ctl.dragging = true;
    if (hit) { hit.style.cursor = "grabbing"; if (hit.setPointerCapture && e.pointerId != null) { try { hit.setPointerCapture(e.pointerId); } catch (_) {} } }
    ctl.t = xToTime(e.clientX, e.clientY);
    e.preventDefault();
  }
  function onMove(e) { if (ctl.dragging) { ctl.t = xToTime(e.clientX, e.clientY); e.preventDefault(); } }
  function onUp() { if (ctl.dragging) { ctl.dragging = false; if (hit) hit.style.cursor = "grab"; } }
  if (hit) {
    hit.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  ctl.stop = function () {
    ctl.stopped = true;
    if (ctl.raf) cancelAnimationFrame(ctl.raf);
    if (hit) hit.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };

  draw(ctl.t);
  ctl.raf = requestAnimationFrame(frame);
}

// Base URL of the Sitrec app that hosts this tool: the tool lives at
// <origin><base>/tools/<name>/, so Sitrec is at <origin><base>/. Using the SAME
// host means local.metabunk.org opens local Sitrec, production opens production.
//
// Strip from "/tools/" onward, case-INSENSITIVELY: the tool may be served at a
// differently-cased path (e.g. /tools/SHF/ on a case-insensitive filesystem), and
// matching only lowercase "shf" left the SHF tool's OWN URL here — which the installed
// SHF PWA then captured, opening the tool again instead of the Sitrec desktop site.
function sitrecBaseURL() {
  const base = window.location.pathname.replace(/\/tools\/.*$/i, "")
    .replace(/\/builds\/[a-z0-9-]+$/i, "").replace(/\/+$/, "");
  return window.location.origin + base + "/";
}

// Reports open paused at the entered time, even with no flares. Forecasts
// play from the busiest minute or the middle of a quiet forecast window.
function openInSitrec(req, flares, origin, dest, peakMs) {
  let t1, t2, peakAz, peakEl, pkMs;
  if (req.report) {
    pkMs = req.startMs;
    t1 = pkMs - req.reportWindowSec * 1000;
    t2 = pkMs + req.reportWindowSec * 1000;
    peakAz = req.report.bearingDeg ?? req.report.azDeg;
    peakEl = 5;
  } else if (flares && flares.length) {
    // Peak look direction = the flare nearest the peak (busiest) minute.
    let peak = flares[0], best = Infinity;
    for (const f of flares) { const d = Math.abs(f.peakMs - peakMs); if (d < best) { best = d; peak = f; } }
    t1 = Math.min(...flares.map((f) => f.startMs));
    t2 = Math.max(...flares.map((f) => f.endMs));
    peakAz = peak.azDeg; peakEl = peak.elDeg; pkMs = peakMs;
  } else {
    // No flares: open the searched window (flight duration, or a couple of hours at a
    // fixed site) and aim at where flares would be — the Sun's azimuth, low on the horizon.
    t1 = req.startMs;
    t2 = req.startMs + (req.mode === "flight" ? (req.durationSec || 3600) : 2 * 3600) * 1000;
    pkMs = Math.round((t1 + t2) / 2);
    const eq = sunEquatorial(new Date(pkMs));
    const aa = equatorialToAltAz(eq.raDeg, eq.decDeg, origin.lat, origin.lon, new Date(pkMs));
    peakAz = aa.azDeg; peakEl = 8;   // flares hug the horizon; the Sun itself is below it
  }

  const q = new URLSearchParams();
  if (/\/builds\/beta-[a-z0-9-]+\/tools\//i.test(window.location.pathname)) q.set("channel", "beta");
  q.set("fromapp", "1");
  if (req.report) {
    q.set("sighting", "1");
    if (req.report.bearingDeg !== null) q.set("bearing", String(req.report.bearingDeg));
    if (req.airborne) q.set("observerAltFt", String(Math.round(req.altKm / 0.0003048)));
  }
  q.set("mode", dest ? "flight" : "fixed");
  q.set("lat", origin.lat.toFixed(5));
  q.set("lon", origin.lon.toFixed(5));
  q.set("peakAz", peakAz.toFixed(1));
  q.set("peakEl", peakEl.toFixed(1));
  // The timeline opens at the reported instant or the forecast peak.
  q.set("firstMs", String(Math.round(t1)));
  q.set("lastMs", String(Math.round(t2)));
  q.set("peakMs", String(Math.round(pkMs)));
  // A coordinate input uses the original text as its display name. Only
  // the rounded lat/lon fields belong in the URL for that kind of input.
  if (origin.name && origin.source !== "coordinates") q.set("place", origin.name);

  if (dest) {
    q.set("dlat", dest.lat.toFixed(5));
    q.set("dlon", dest.lon.toFixed(5));
    q.set("cruiseAltFt", String(Math.round((req.cruiseAltKm || 11.2772) * 1000 / 0.3048)));
    // The flight envelope (departure + duration) lets Sitrec place the camera at the
    // correct point along the route for each moment of the (shorter) flare window.
    q.set("flightStartMs", String(Math.round(req.startMs)));
    q.set("flightDurSec", String(Math.round(req.durationSec || ((t2 - req.startMs) / 1000))));
  }
  window.open(sitrecBaseURL() + "?" + q.toString(), "_blank", "noopener");
}

// Whether a flare is bright enough to actually SEE now lives in the shared flarePhysics
// model (flareEngine sets f.visible via isFlareVisible), so SHF and Sitrec agree on the
// definition. The display simply filters on f.visible.

// ---------------------------------------------------------------------------
// Live compass (device orientation)
// ---------------------------------------------------------------------------
// The results rose is a live magnetic compass BY DEFAULT: the dial — ticks, flare-density
// arc, satellite sprinkle, direction arrows — turns so its N points at TRUE north, and the
// cardinal letters orbit with it while staying upright. Hold the phone flat and the yellow
// arrow points the way you physically have to look. Heading comes from
// tools/src/DeviceOrientationCompass.js, the same shared library tools/compass uses,
// imported LAZILY the first time a results screen appears — so the app still boots (and
// runs offline) on a device that has no sensors at all.
//
// "By default" has one unavoidable platform exception: iOS gates orientation behind a
// permission prompt that must originate in a user gesture, so there the rose stays
// north-up until the toggle is tapped once. Everywhere else it starts on its own.
let compassOn = true;          // user's intent — default on; survives re-renders of the rose
let compassRunning = false;    // sensors actually attached and feeding headings
let compassDev = null;         // DeviceOrientationCompass instance, once imported
let compassHeadingDeg = 0;     // smoothed heading, degrees clockwise from true north
let compassFrame = 0;          // pending rAF handle (coalesces sensor events to frames)

// iOS 13+ only. Where this is true the sensors cannot be started without a tap.
function needsOrientationPermission() {
  return typeof DeviceOrientationEvent !== "undefined" &&
         typeof DeviceOrientationEvent.requestPermission === "function";
}

// Feed a raw sensor heading in. Smoothed exponentially along the SHORT way round, so
// the dial neither jitters with the raw magnetometer nor spins the long way through
// the 360°/0° wrap. Redraw is deferred to the next frame — the sensor can fire faster
// than the display refreshes, and one DOM write per frame is plenty.
function pushHeading(raw) {
  if (!Number.isFinite(raw)) return;
  compassHeadingDeg = (compassHeadingDeg + angDiff(raw, compassHeadingDeg) * 0.25 + 360) % 360;
  if (!compassFrame) compassFrame = requestAnimationFrame(applyRoseHeading);
}

// Point whichever results rose is currently up (live-scanning or final) at the smoothed
// heading. Deliberately cheap: one transform attribute plus eight label moves, never an
// SVG rebuild — so this is safe to run every frame. With the compass off it re-runs at
// heading 0, which is what snaps the dial back to north-up.
function applyRoseHeading() {
  compassFrame = 0;
  const svg = els.results.querySelector(".compass-rose");
  if (!svg) return;
  const h = compassRunning ? compassHeadingDeg : 0;
  const dial = svg.querySelector(".rose-dial");
  if (dial) dial.setAttribute("transform", `rotate(${(-h).toFixed(2)} ${ROSE_CENTER.cx} ${ROSE_CENTER.cy})`);
  for (const lab of svg.querySelectorAll(".rose-lab")) {
    const p = roseLabelXY(+lab.dataset.az, h);
    lab.setAttribute("x", p.x.toFixed(1));
    lab.setAttribute("y", p.y.toFixed(1));
  }
}

// Import the shared library and wire it up. Separate from starting the sensors so the
// import can be awaited outside a user gesture (auto-start) or inside one (iOS tap).
async function ensureCompassDev() {
  if (!compassDev) {
    const mod = await import("../src/DeviceOrientationCompass.js" + VERSION);
    compassDev = new mod.DeviceOrientationCompass();
    compassDev.onUpdate = (r) => pushHeading(r.heading);
  }
  return compassDev;
}

// Sensors run only while the results screen is showing (renderScreen drives this) — an
// orientation listener left attached in the background is pure battery drain. This is
// also the auto-start path: on anything but iOS it brings the compass up unprompted.
async function startCompassSensors() {
  if (compassRunning || !compassOn || !window.DeviceOrientationEvent) return;
  // iOS: cannot prompt outside a gesture. Stay north-up until the toggle is tapped.
  if (!compassDev && needsOrientationPermission()) return;
  try {
    await ensureCompassDev();
    compassDev.startListening();
    compassRunning = true;
    syncCompassButton();
  } catch (_) { /* no sensors, or the library is unreachable offline — stays north-up */ }
}

function stopCompassSensors() {
  if (compassDev) compassDev.stopListening();
  compassRunning = false;
  syncCompassButton();
}

// The button lights up only when headings are actually arriving, so it never claims to
// be live while iOS is still waiting for its permission tap.
function syncCompassButton() {
  const btn = els.results.querySelector(".rose-compass");
  if (btn) {
    btn.classList.toggle("on", compassRunning);
    btn.setAttribute("aria-pressed", String(compassRunning));
  }
}

async function toggleRoseCompass(btn) {
  if (compassRunning) {
    compassOn = false;
    stopCompassSensors();
    applyRoseHeading();                 // back to north-up
    return;
  }
  try {
    // iOS 13+ only grants orientation access when requestPermission() is called from
    // inside the tap itself, so it goes FIRST — awaiting the module import below would
    // end the user-gesture window and the prompt would be refused. (The library has its
    // own requestPermission(); calling it after the import is exactly the trap.)
    if (needsOrientationPermission() &&
        (await DeviceOrientationEvent.requestPermission()) !== "granted") return;
    compassHeadingDeg = 0;
    compassOn = true;
    await ensureCompassDev();
    compassDev.startListening();
    compassRunning = true;
    syncCompassButton();
  } catch (_) {
    // Refused permission, or the shared library is unreachable offline: the toggle
    // simply stays off and the rose stays north-up.
    compassOn = false;
    compassRunning = false;
    syncCompassButton();
  }
}

// Left to right in time, independent of the rotating dial. Both halves use
// the same vertical scale. Reserve all bars before the counts are available.
function minuteGroups(bins) {
  const pending = bins[0] === null;
  const step = bins.length === 60 ? 5 : 1;
  const bars = [];
  for (let i = 0; i < bins.length; i += step) {
    bars.push(bins.slice(i, i + step).reduce((sum, n) => sum + n, 0));
  }
  const max = Math.max(1, ...bars);
  const half = bins.length / 2;
  function group(values, side) {
    const total = values.reduce((sum, n) => sum + n, 0);
    const label = half + " min " + side;
    const description = label + " the report, " + (pending ? "scanning" :
      total + " " + flareLabel(total) + " in successive " + step + "-minute intervals, " + values.join(", "));
    const blocks = values.map(n => '<span class="' + (pending ? "pending" : n ? "active" : "") +
      '" style="--fill:' + (100 * n / max).toFixed(2) + '%"></span>').join("");
    return '<div class="minute-group" role="img" aria-label="' + description + '">' +
      label + '<div class="minutes">' + blocks + '</div><strong>' +
      (pending ? "—" : formatRate(total / half)) + '/min</strong></div>';
  }
  return [group(bars.slice(0, bars.length / 2), "before"), group(bars.slice(bars.length / 2), "after")];
}

// Forecasts omit the scale. The toggle and bars sit outside the wrap that
// paintRose replaces when the compass turns.
function roseBoxHTML(bins) {
  const btn = window.DeviceOrientationEvent
    ? `<button type="button" class="rose-compass${compassRunning ? " on" : ""}" `
      + `aria-label="Turn the compass to match the way the phone is pointing" `
      + `title="Point the compass at true north">`
      + `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">`
      + `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/>`
      + `<polygon points="12,4.5 15,13 12,11.4 9,13" fill="currentColor"/>`
      + `<polygon points="12,19.5 9,11 12,12.6 15,11" fill="currentColor" opacity="0.45"/>`
      + `</svg></button>`
    : "";
  const wrap = '<div class="rose-wrap"></div>';
  if (bins === undefined) return '<div class="rose-box">' + wrap + btn + '</div>';
  const [before, after] = minuteGroups(bins);
  return '<div class="rose-box with-scale">' + before + wrap + after + btn + '</div>';
}

// Wire the toggle after any render that rebuilt the results DOM. renderScreen kicks the
// sensors off before this DOM exists (and the import is async anyway), so re-sync the
// button here as well as aiming the dial.
function wireRoseCompass() {
  const btn = els.results.querySelector(".rose-compass");
  if (btn) btn.addEventListener("click", () => toggleRoseCompass(btn));
  syncCompassButton();
  applyRoseHeading();
}

// Size the results compass ONCE per results session and keep it there, so it does not
// move or resize when the screen flips from scanning to final results. Two things make
// that work together:
//   * the live scaffold reserves the space the "Open in Sitrec" button and the
//     data-source note will later occupy (visibility:hidden reserves height but draws
//     nothing), so the layout measured DURING the scan is already the final layout; and
//   * the width that measurement yields is frozen in _roseW and reused by every later
//     repaint — including the 10 Hz live one — instead of being recomputed against
//     whatever happens to be on screen at that moment.
// Measured before this: on a 375x667 screen the rose went 0 -> 300px -> 177px, dragging
// the wide view 123px up the instant results appeared.
//
// The size still adapts to the viewport (grow into spare room, shrink rather than
// overflow); a resize just unfreezes it for one recompute.
let _fitState = null;            // { arrows, flares, live } for the current results screen
let _roseW = 0;                  // frozen on-screen width (px) for this results session
let _fitQueued = false;

// Draw the rose into the results wrap at the session's frozen width. EVERY render, live
// and final, goes through here — that single path is what keeps the size stable.
function paintRose(arrows, flares, live) {
  const wrap = els.results.querySelector(".rose-wrap");
  if (!wrap) return;
  const vb = compassViewBox();
  if (wrap.closest(".with-scale") || (wrap.closest(".sky-panels") && window.matchMedia("(min-width: 850px)").matches)) {
    _roseW = wrap.clientWidth;
  }
  if (!_roseW) {
    // First paint of the session: draw at the CSS default, measure the room left under
    // the status and charts, then freeze the width that just fills it.
    wrap.innerHTML = compassRose(arrows, flares, { live });
    const rose = wrap.querySelector(".compass-rose");
    const curH = rose ? rose.getBoundingClientRect().height : 0;
    if (!curH) return;                 // not laid out yet — the next scheduleFit retries
    const safeBottom = 12;
    const slack = (window.innerHeight - safeBottom) - els.results.getBoundingClientRect().bottom;
    const maxW = Math.min(wrap.clientWidth || 9999, 460);
    _roseW = Math.max(150, Math.min(maxW, (curH + slack) * (vb.w / vb.h)));
  }
  // Keep the sprinkle dots at a constant on-screen size whatever the rose's size:
  // dotScale = (reference px-per-unit) / (this render's px-per-unit). Capped at 1 so a
  // small rose never gets bigger-than-original dots.
  const dotScale = Math.min(1, (196 / 220) * vb.w / _roseW);
  wrap.innerHTML = compassRose(arrows, flares, { live, dotScale });
  const svg = wrap.querySelector(".compass-rose");
  if (svg) svg.style.width = _roseW + "px";
  applyRoseHeading();                  // a freshly built dial starts north-up; re-aim it
}

function repaintRose() {
  if (_fitState) paintRose(_fitState.arrows, _fitState.flares, _fitState.live);
}
function scheduleFit() {
  if (_fitQueued) return;
  _fitQueued = true;
  requestAnimationFrame(() => { _fitQueued = false; repaintRose(); });
}
// A viewport change invalidates the frozen width — recompute once, then freeze again.
function unfreezeRose() { _roseW = 0; scheduleFit(); }
window.addEventListener("resize", unfreezeRose);
window.addEventListener("orientationchange", unfreezeRose);

function orbitSource(mode) {
  if (!mode) return "Checking orbit data…";
  return mode === "synthetic" ? "Synthetic orbits · Approximate activity only"
    : mode === "file" ? "Uploaded orbits · Verify satellites and dates" : "Current orbits · Model estimate";
}

// Classify before rounding. Two decimal places keep even one flare in an
// hour distinct from zero, without implying uniform spacing between flares.
function formatRate(rate) {
  return String(Number(rate.toFixed(2)));
}

function activityHeading(activity, mode) {
  const subject = mode === "file" ? "flare activity" : "Starlink activity";
  if (!activity) return "Checking " + subject + "…";
  if (activity.totalPeaks) return activity.label + " " + subject;
  return mode === "file" ? "No flares predicted" : "No Starlink flares predicted";
}

function rateText(activity) {
  const rate = activity?.rate;
  return (activity ? formatRate(rate) : "—") + " " + flareLabel(rate) + " per minute on average";
}

function activityEvidence({totalPeaks, activeMinutes, bins}) {
  if (!totalPeaks) return "No bright flares in these " + bins.length + " minutes";
  return totalPeaks + " " + flareLabel(totalPeaks) + " in " +
    (activeMinutes === bins.length ? "all " : activeMinutes + " of ") + bins.length + " minutes";
}

function sightingHeader(req, comparison, near) {
  const radius = reportRadiusMinutes(req.airborne);
  let status = '<div id="live-status">Preparing scan…</div>';
  if (comparison) {
    const {direction, count} = comparison;
    if (direction && !count) {
      status = '<div class="direction-count mismatch"><strong>No match</strong> · ' + escapeHtml(direction) + '</div>';
    } else if (direction) {
      status = '<div class="direction-count">' + escapeHtml(direction) + '</div>';
    } else {
      status = '<div class="result-verdict">' + activityEvidence(comparison) + '</div>';
    }
    if (near) {
      // Highlight a quiet interval or a missed bearing even in a busy hour.
      const missed = count && !near.count;
      const total = near.totalPeaks;
      const text = direction && total
        ? total + " total · " + (near.count ? near.count + " near bearing" : "No match at bearing")
        : total + " " + flareLabel(total) + (total ? " across all directions" : " in any direction");
      status += '<div class="near-time' + (missed ? ' mismatch' : '') + '">±' + NEAR_MINUTES + ' min · ' + text + '</div>';
    }
  }
  return '<section class="sighting-result" aria-labelledby="activity-heading">' +
    '<h2 id="activity-heading" aria-describedby="activity-rate activity-window orbit-source">' +
    activityHeading(comparison, req.tleMode) + '</h2>' +
    '<div id="activity-rate">' + rateText(comparison) + '</div>' +
    '<div id="activity-window" class="activity-window">Predicted · All directions · ' + escapeHtml(req.report.timeLabel) + ' ±' + radius + ' min</div>' +
    '<div id="orbit-source" class="result-source ' + (req.tleMode === "synthetic" ? "simulated" : "") + '">' +
    orbitSource(req.tleMode) + '</div><div class="comparison-lines' + (radius > NEAR_MINUTES ? ' with-near' : '') +
    '">' + status + '</div></section>';
}

function showEarlyActivity(req, message) {
  const {bins, direction, count} = message;
  const comparison = {bins, direction, count, ...activityStats(bins)};
  els.results.querySelector(".sighting-result").outerHTML = sightingHeader(req, comparison, message.near);
  liveStatusEl = null;
  const groups = els.results.querySelectorAll(".minute-group");
  minuteGroups(bins).forEach((html, i) => { groups[i].outerHTML = html; });
}

function skyLegend(empty = false) {
  return '<div class="legend">' + (empty ? 'Sun line for reference · No flares plotted' :
    '<span class="lg-flare">●</span> flare · <span class="lg-star">●</span> star · <span class="lg-arrow">↗</span> motion · <span class="lg-hour">↓</span> Sun by hour') + '</div>';
}

const peakDefinition = "A flare peaks when a satellite reflects sunlight most directly toward the observer.";
const visibilityNote = "SHF counts a flare once, at its peak, if it meets the model’s visibility threshold. Even a predicted bright flare can go unseen.";
const countLimit = "The count measures activity. It cannot tell you how bright a light was or how likely it was to be a satellite.";

function reportPanels(bins, horizon, count) {
  const scope = count == null ? "Scanning…" : count + " predicted bright " + flareLabel(count);
  return '<div class="sky-panels report-panels">' + roseBoxHTML(bins) + horizon + '</div>' +
    '<div class="report-caption"><div class="context-line">Sky view · ±1 hour · ' + scope + '</div>' +
    skyLegend(count === 0) + '<p id="peak-definition">' + peakDefinition + '</p></div>';
}

function emptyReportSky(req) {
  return horizonView({...horizonWindow([]), azCenter: req.report.azDeg, report: req.report});
}

function explainActivity(comparison, widerCount) {
  const {totalPeaks, activeMinutes, bins} = comparison;
  const radius = bins.length / 2;
  const window = "the " + radius + " minutes before and " + radius + " minutes after the report";
  if (!totalPeaks) {
    return "SHF predicts no bright flares in any direction during " + window + "." +
      (widerCount ? " The sky view includes activity outside this window." : "");
  }
  const minutes = activeMinutes === 1 ? "one minute" : activeMinutes + " different minutes";
  return "SHF predicts " + totalPeaks + " bright " + flareLabel(totalPeaks) + " across all directions during " + window +
    ". " + (totalPeaks === 1 ? "Only one minute is active." : "They peak in " + minutes + ".") +
    " The average includes quiet minutes. Flares can come in bursts.";
}

function scaleHTML(comparison) {
  const block = comparison.bins.length === 60 ? "five minutes" : "one minute";
  const levels = [{label: "None", range: "0"}, ...ACTIVITY_LEVELS.map(({label, min}, i) => {
    const next = ACTIVITY_LEVELS[i + 1];
    const range = !min ? "Above 0, below " + next.min : next ? min + " to under " + next.min : min + " or more";
    return {label, range};
  })];
  const rows = levels.map(({label, range}) => '<tr' + (comparison.label === label ? ' class="selected-level"' : '') +
    '><th scope="row">' + label + '</th><td>' + range + '</td></tr>').join("");
  return '<details class="activity-scale"><summary>How SHF rates activity</summary>' +
    '<p>SHF divides the predicted number of bright flares in all directions by all ' +
    comparison.bins.length + ' minutes, including quiet ones. A bearing filters only the separate direction count.</p>' +
    '<table><thead><tr><th scope="col">Activity</th><th scope="col">Average flares per minute</th></tr></thead><tbody>' +
    rows + '</tbody></table><p>These labels describe the predicted rate for this location and time. ' + countLimit + '</p>' +
    '<p>Read the bars beside the compass from left to right. Each covers ' + block +
    '. Taller bars mean more flares. The two rates are averages before and after the report.</p>' +
    '<p>In the model, the flash of reflected sunlight must add at least as much light as a normally lit satellite provides.</p></details>';
}

// The entered instant, the comparison interval and the context plot are
// deliberately distinct. Keep the text used for handoff in step with the UI.
function sightingResult(req, origin, visible) {
  const {startMs, zone, report, tleMode} = req;
  const minutes = reportRadiusMinutes(req.airborne);
  const comparison = compareSighting(visible, startMs, report.bearingDeg, minutes);
  const near = minutes > NEAR_MINUTES ? compareSighting(visible, startMs, report.bearingDeg) : null;
  const nearText = near ? "Within " + NEAR_MINUTES + " min of " + report.timeLabel + " · " + near.totalPeaks + " " +
    flareLabel(near.totalPeaks) + " across all directions" + (near.direction ? " · " + near.direction : "") : "";
  const {title, detail, direction, activeMinutes, bins, nearest, count} = comparison;
  const position = req.airborne ? "In flight · " + Math.round(req.altKm / 0.0003048).toLocaleString("en-US") +
    " ft MSL" + (req.assumedAltitude ? " (assumed)" : "") + " · fixed position" : "On ground";
  const coords = [origin.lat, origin.lon].map(v => v.toFixed(5)).join(", ");
  const place = origin.source === "coordinates" ? coords : (origin.short || origin.name) + " · " + coords;
  const localZone = zone === "UTC" ? origin.tz : zone;
  const local = localZone && localZone !== "UTC" ? clock(startMs, localZone).text + " · " : "";
  const when = local + clock(startMs, "UTC").text;
  const source = orbitSource(tleMode);
  const score = activeMinutes + " of " + bins.length + " active minutes · All directions";
  const assessment = activityHeading(comparison, tleMode) + " · " + rateText(comparison);
  const interpretation = explainActivity(comparison, visible.length);
  const nearestLabel = report.bearingDeg === null ? "Nearest peak in time" :
    count ? "Nearest peak in the reported direction" : "Nearest peak in time, outside bearing range";
  // Synthetic orbits can illustrate a pattern, but their individual peak
  // times and positions do not come from the satellites in the reported sky.
  const nearestText = nearest && tleMode !== "synthetic" ? nearestLabel +
    " · " + fmtTime(nearest.peakMs, zone) + " " + zoneAbbrev(zone, nearest.peakMs) +
    " · " + nearest.azDeg.toFixed(1) + "° " + compass16(nearest.azDeg) + " · " + nearest.elDeg.toFixed(1) + "° above horizon" : "";
  const reference = "Sun at " + report.timeLabel + " " + zoneAbbrev(zone, startMs) + " · " + report.azDeg.toFixed(1) + "° true";
  const bearingText = report.bearingText?.trim();
  const original = bearingText && bearingText !== String(report.bearingDeg) && bearingText !== report.bearingDeg + "°"
    ? "“" + bearingText + "” · compared at " : "";
  const observed = report.bearingDeg === null ? "No bearing reported" : "Reported bearing " + original + report.bearingDeg + "° true";
  const context = visible.length + " predicted bright " + flareLabel(visible.length) + " in the full two hours (±1 h)";
  const limit = "This check alone cannot identify or rule out the source of the light.";
  const estimate = origin.tzSource && localZone === origin.tz ? "Check estimated time zone · " + origin.tzSource : "";
  // Keep witness text out of the request, URLs, markup and browser storage.
  // Prefix every quoted line so copied multi-line accounts stay distinct.
  const statement = $("statement").value.trim();
  const quote = statement ? "\nWitness statement\n" + statement.split("\n").map(line => "> " + line).join("\n") : "";
  const syntheticNote = tleMode === "synthetic" ? "Individual flare times and directions are illustrative." : "";
  const summary = ["Starlink Horizon Flares — sighting check", position, place, when, estimate,
    observed, quote, "\nSHF model results", source, req.orbitRecord, syntheticNote, assessment, detail, score, direction, nearText, nearestText, reference, context,
    peakDefinition, visibilityNote, "The average includes quiet minutes. Flares can come in bursts.", countLimit, limit].filter(Boolean).join("\n");
  const details = '<section class="report-details" aria-label="Sighting details">' +
    (direction ? '<strong>' + escapeHtml(title) + ' (±' + minutes + ' min)</strong>' : "") +
    '<p class="activity-interpretation">' + interpretation + '</p>' +
    (syntheticNote ? '<p class="simulated">' + syntheticNote + '</p>' : "") +
    '<p>' + visibilityNote + '</p>' +
    scaleHTML(comparison) +
    (nearestText ? '<div class="nearest">' + escapeHtml(nearestText) + '</div>' : "") +
    '<div class="report-location">' + escapeHtml(position + " · " + place) + '</div>' +
    '<div class="report-time">' + escapeHtml(when) + '</div>' +
    (estimate ? '<div class="simulated">' + escapeHtml(estimate) + '</div>' : "") +
    '<div>' + escapeHtml(reference) + '</div>' +
    '<p>' + limit + '</p></section>';
  const announcement = [direction && !count ? "No match for the reported bearing" : "", assessment,
    detail, direction, direction ? title : "", nearText, source].filter(Boolean).join(". ");
  return {html: sightingHeader(req, comparison, near), details, bins, summary, announcement, statement};
}

function actionsHTML(req, result) {
  return '<div class="actions result-actions">' +
    (req.report ? '<button id="copy-summary" type="button" class="secondary-btn" aria-describedby="copy-warning">Copy summary</button>' : "") +
    '<button id="opensitrec" type="button" class="go-btn sitrec-btn">Open in Sitrec ↗</button></div>' +
    (req.report ? '<div id="copy-warning">Copy includes coordinates' +
      (result?.statement ? ' and the witness statement' : '') + '.</div>' : "") +
    '<div id="copy-status" role="status"></div>' + (result?.details || "") + notesHTML(req);
}

function wireActions(req, visible, origin, dest, peakMs, result) {
  $("opensitrec").addEventListener("click", () => openInSitrec(req, visible, origin, dest, peakMs));
  if (!result) return;
  if (result.statement) {
    const review = document.createElement("details");
    review.className = "statement review";
    review.innerHTML = "<summary>Witness statement · included in copy</summary><blockquote></blockquote>";
    review.querySelector("blockquote").textContent = result.statement;
    els.results.querySelector(".report-details").before(review);
  }
  const status = $("copy-status");
  $("copy-summary").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(result.summary);
      status.textContent = "Summary copied";
    } catch {
      status.textContent = "Select and copy the summary below.";
      const area = document.createElement("textarea");
      area.readOnly = true;
      area.rows = 8;
      area.value = result.summary;
      area.setAttribute("aria-label", "Sighting summary");
      status.appendChild(area);
      area.select();
    }
  });
}

function renderResults(flares, stats, req, origin, dest) {
  stopLiveBurst();
  const all = flares.slice().sort((a, b) => a.peakMs - b.peakMs);
  const visible = all.filter(f => f.visible);
  const result = req.report ? sightingResult(req, origin, visible) : null;
  if (!visible.length) { renderNoFlares(stats, req, origin, dest, result); return; }
  const tz = req.zone;
  const t1 = result ? stats.sessionStartMs : Math.min(...visible.map((f) => f.startMs));
  const t2 = result ? stats.sessionEndMs : Math.max(...visible.map((f) => f.endMs));
  const startAz = visible[0].azDeg, endAz = visible[visible.length - 1].azDeg;
  const startC = visible[0].compass || compass16(startAz);
  const endC = visible[visible.length - 1].compass || compass16(endAz);
  const moved = startC !== endC && Math.abs(angDiff(endAz, startAz)) >= 12;
  const zone = zoneAbbrev(tz, t1);

  // Compact three-line header (no big banner) — tuned to fit an iPhone SE.
  const localT = `${fmtTime(t1, tz, { second: undefined })}–${fmtTime(t2, tz, { second: undefined })}`;
  const utcT = `${fmtTime(t1, "UTC", { second: undefined })}–${fmtTime(t2, "UTC", { second: undefined })}`;
  const dirLine = moved ? `Look <b>${startC}</b> → <b>${endC}</b>` : `Look <b>${startC}</b>`;

  // Peak = the busiest minute (greatest flare density) among the VISIBLE flares.
  const peakMs = result ? req.startMs : (() => {
    const bin = 60000, m = new Map();
    for (const f of visible) { const b = Math.round(f.peakMs / bin); m.set(b, (m.get(b) || 0) + 1); }
    let bestBin = Math.round(visible[0].peakMs / bin), bestN = -1;
    for (const [b, n] of m) if (n > bestN) { bestN = n; bestBin = b; }
    return bestBin * bin;
  })();
  const peakT = fmtTime(peakMs, tz, { second: undefined });

  const arrows = moved ? [{ azDeg: startAz }, { azDeg: endAz }] : [{ azDeg: startAz }];

  const {observerAt, stars, bodies, sunMarks} = skyForWindow(req, t1, t2, peakMs);
  const hvFlares = visible.map((f) => ({
    azDeg: f.azDeg, elDeg: f.elDeg, dAzDeg: f.dAzDeg, dElDeg: f.dElDeg, intensity: f.intensity,
    startMs: f.startMs, peakMs: f.peakMs, endMs: f.endMs, coreStartMs: f.coreStartMs, coreEndMs: f.coreEndMs,
  }));
  const win = horizonWindow(hvFlares);

  const when = dest ? 'Flight forecast · <b>' + escapeHtml(routeRange(t1, t2, tz)) + '</b>' :
    'Next flares · <b>' + localT + '</b> ' + escapeHtml(zone) + ' · <span>peak <b>' + peakT + '</b></span>';
  const meta = dest ? routeMeta(req, origin, dest, t1, t2) + " · peak " + routeRange(peakMs, peakMs, tz) :
    (origin.short || origin.name) + ' · ' + fmtDateShort(t1, tz) + ' · ' + utcT + ' UTC';
  const forecastHeader = '<div class="r-when">' + when + '</div>' +
    '<div class="r-dir">' + dirLine + '</div><div class="r-meta">' + escapeHtml(meta) + '</div>';
  const horizon = horizonWrapHTML(horizonView({ stars, bodies, flares: hvFlares, sunMarks, reserveHours: true, report: req.report, mode: horizonMode, ...zoomWin(win) }));
  els.results.innerHTML = (result
    ? result.html + reportPanels(result.bins, horizon, visible.length)
    : forecastHeader + '<div class="sky-panels">' + roseBoxHTML() + horizon +
      '</div>' + skyLegend()) +
    '<p class="flare-visibility">Not all predicted flares will be visible. Visibility depends on lighting and atmospheric conditions.</p>' +
    actionsHTML(req, result);
  $("result-announcement").textContent = result?.announcement ||
    els.results.querySelector(".r-when").textContent + ". " + els.results.querySelector(".r-dir").textContent + ". " + orbitSource(req.tleMode);
  els.results.dataset.state = "final";   // real results screen is up (see setupLiveResults)
  // Use the measured compass size on phones. Wide screens use a separate column.
  _fitState = { arrows, flares: hvFlares, live: false };
  paintRose(arrows, hvFlares, false);
  wireRoseCompass();
  wireActions(req, visible, origin, dest, peakMs, result);

  // Wide-view controls. ★ cycles dots → streaks → replay; ⏱ (only when "now" is inside the
  // flaring window) jumps to replay anchored to the real clock. Replay animates the flares over
  // the window at 1× via startReplay; dots/streaks are static SVG. renderHorizon rebuilds the
  // SVG for the current mode and (re)starts or stops the animation accordingly.
  const hvBtn = els.results.querySelector(".hv-toggle");
  const hvZoom = els.results.querySelector(".hv-zoom");
  const hvSvg = els.results.querySelector(".horizon-svg");
  const nowInWindow = Date.now() >= t1 && Date.now() <= t2;

  function renderHorizon(realtime) {
    stopReplay();
    const zwin = zoomWin(win);                 // zoom narrows the window; proj must match it
    const proj = horizonProjection(zwin);
    hvSvg.innerHTML = horizonView({ stars, bodies, flares: hvFlares, sunMarks, reserveHours: true, report: req.report, mode: horizonMode,
                                    liveButton: nowInWindow, ...zwin });
    if (hvBtn) hvBtn.classList.toggle("on", horizonMode !== "dots");
    if (hvZoom) { hvZoom.textContent = horizonZoom + "×"; hvZoom.classList.toggle("on", horizonZoom > 1); }
    if (horizonMode === "replay") {
      // The LIVE badge above the time is the real-time toggle (rebuilt with the SVG, so re-wire it).
      const liveBtn = hvSvg.querySelector(".replay-live-btn");
      if (liveBtn) {
        liveBtn.classList.toggle("on", !!realtime);
        liveBtn.addEventListener("click", () => renderHorizon(!(replayCtl && replayCtl.realtime)));
      }
      startReplay({ root: hvSvg, flares: hvFlares, proj, t1, t2, peakMs, report: !!result, observerAt, tz,
                    realtime: !!realtime && nowInWindow });
    }
  }

  if (hvBtn) hvBtn.addEventListener("click", () => {
    horizonMode = HMODES[(HMODES.indexOf(horizonMode) + 1) % HMODES.length];
    renderHorizon(false);
  });
  if (hvZoom) hvZoom.addEventListener("click", () => {
    horizonZoom = ZOOMS[(ZOOMS.indexOf(horizonZoom) + 1) % ZOOMS.length];
    renderHorizon(!!(replayCtl && replayCtl.realtime));   // re-frame, keeping the current real-time state
  });
  // Arrived already in replay mode (persisted from a previous view)? Start the animation now.
  if (horizonMode === "replay") renderHorizon(false);

  // Per-flare detail list — hidden in production for a cleaner page, but shown on local
  // dev hosts as a DEBUG aid: each card lists the satellite, peak time, peak glint, az/el,
  // and the estimated peak magnitude, so the SHF flares can be cross-referenced against what
  // Sitrec actually renders (e.g. faint flares are the ones Sitrec's brightness
  // floor drops). Sorted by time to match scrubbing the Sitrec timeline. Suppressed under
  // automation (navigator.webdriver) — same as the service worker — so the headless e2e test
  // sees the production-clean results page (the local test server is itself a "local host").
  const SHOW_FLARE_LIST = isLocalHost && !navigator.webdriver;
  if (SHOW_FLARE_LIST) {
    const plural = all.length === 1 ? "" : "s";
    const faintN = all.length - visible.length;
    const det = document.createElement("details");
    det.className = "flare-details";
    det.open = !result;
    det.innerHTML = `<summary>${all.length} flare${plural} · ${visible.length} visible` +
      `${faintN ? ` · ${faintN} too faint to see` : ""}` +
      ` · scanned ${stats.satsTotal} satellites · debug</summary>`;
    for (const f of all) {
      const card = flareCard(f, tz);
      if (!f.visible) card.classList.add("faint");
      det.appendChild(card);
    }
    els.results.appendChild(det);
  }
}

function flareCard(f, tz) {
  const card = document.createElement("div");
  card.className = "card";
  const compass = f.compass || compass16(f.azDeg);
  const dur = Math.max(0, (f.endMs - f.startMs) / 1000);
  // Sitrec's photometric estimate for an unknown Starlink design (flareEngine.js).
  const magnitude = Number.isFinite(f.peakMagnitude) ? f.peakMagnitude.toFixed(1).replace("-", "−") : "—";

  card.innerHTML = `
    <div class="card-top">
      <div>
        <div class="time">${fmtTime(f.peakMs, tz)}</div>
        <div class="dur">${dur.toFixed(1)} s · peak glint ${f.peakGlintDeg.toFixed(2)}°</div>
      </div>
      <div class="sat">
        ${escapeHtml(f.satName || "Starlink")}<br>
        <span class="norad">NORAD ${f.noradId ?? "—"}</span>
      </div>
    </div>
    <div class="dir">
      <span class="compass">${compass}</span>
      <span class="az">azimuth ${f.azDeg.toFixed(0)}°</span>
      <span class="el">elevation <b>${f.elDeg.toFixed(0)}°</b></span>
    </div>
    <div class="meta">
      <span><b>Range</b> ${Math.round(f.rangeKm)} km</span>
      <span><b>Sat altitude</b> ${Math.round(f.satAltKm)} km</span>
    </div>
    <div class="meta">
      <span><b>Peak magnitude</b> about ${magnitude} (estimate; lower is brighter)</span>
    </div>`;
  return card;
}

function renderNoFlares(stats, req, origin, dest, result) {
  _fitState = null;
  let html;
  if (result) {
    const horizon = '<div class="horizon-wrap"><div class="horizon-svg">' + emptyReportSky(req) + '</div></div>';
    html = result.html + reportPanels(result.bins, horizon, 0);
  } else {
    const scope = dest ? "this flight" : "the next 24 hours";
    const context = dest ? '<div class="r-meta">' + escapeHtml(routeSchedule(req, origin, dest)) + '</div>'
      : whereWhenLine(req, origin, dest);
    html = '<div class="verdict no">No bright flares predicted</div>' + context +
      '<div class="no-flares">SHF predicts no bright flares for ' + scope +
      '. This is a model estimate. Check the time, position and orbit data.</div>';
  }
  els.results.innerHTML = html + actionsHTML(req, result);
  if (result) {
    _fitState = {arrows: [], flares: [], live: false};
    repaintRose();
    wireRoseCompass();
  }
  $("result-announcement").textContent = result?.announcement ||
    els.results.querySelector(".no-flares").textContent + " " + orbitSource(req.tleMode);
  wireActions(req, [], origin, dest, null, result);
  els.results.dataset.state = "final";
}

// Advisory banners: out-of-range date fallback, and which satellite data was used.
// The data-source note shows on EVERY run so it is always clear whether the
// positions came from synthetic (approximate) or real Starlink elements.
function notesHTML(req) {
  let html = routeNote(req);
  if (req && req.tleMode === "synthetic") {
    if (req.outOfRange)
      // Out of the current TLE's range → synthetic by design (anchored to the requested
      // date). Loading real data wouldn't help, so this is an explanation, not a button.
      html += `<div class="sim-note synth">⚠ Synthetic satellites — this date is beyond the current data's range, ` +
              `so an approximate constellation for that date is used.</div>`;
    else
      // In range but the real data isn't loaded (offline / download failed). The whole
      // note is a button: clicking it downloads the current TLE (with a loading
      // indicator) and repeats this search with real data.
      html += `<button type="button" class="sim-note synth synth-load" id="loadsats">` +
              `⚠ Synthetic satellites — couldn't load current data.<br>` +
              `<span class="synth-cta">CLICK HERE TO LOAD CURRENT SATELLITES</span></button>`;
  }
  else if (req && req.tleMode === "cache")
    html += `<div class="sim-note real">Real Starlink data (current TLE).</div>`;
  else if (req && req.tleMode === "file")
    html += `<div class="sim-note synth">SHF checked the orbits in your file. Verify that the satellites are Starlink and the dates cover your report. Sitrec loads its own orbit data.</div>`;
  return html;
}

// ---------------------------------------------------------------------------
// Main submit handler
// ---------------------------------------------------------------------------
// Show one message at the field to correct. Keep any existing help in the
// accessible description and restore it when the user edits the form.
let fieldError = null;
function clearFormError() {
  setStatus("");
  if (!fieldError) return;
  const {input, error, help} = fieldError;
  error.hidden = true;
  input.removeAttribute("aria-invalid");
  if (help) input.setAttribute("aria-describedby", help);
  else input.removeAttribute("aria-describedby");
  fieldError = null;
}

function formError(input, message) {
  const field = input.closest(".field");
  const id = input.id + "-error";
  let error = $(id);
  if (!error) {
    error = document.createElement("div");
    error.id = id;
    error.className = "help err";
    error.setAttribute("role", "alert");
    field.appendChild(error);
  }
  error.hidden = false;
  error.textContent = message;
  const help = input.getAttribute("aria-describedby");
  fieldError = {input, error, help};
  input.setAttribute("aria-invalid", "true");
  input.setAttribute("aria-describedby", help ? help + " " + id : id);
  input.focus({preventScroll: true});
  field.scrollIntoView({block: "center"});
}

async function onSubmit(e) {
  e.preventDefault();
  if (els.go.disabled) return;
  clearFormError();
  if (!Number.isFinite(wallTime())) return formError(els.date.value ? els.time : els.date, "Choose a valid date and time.");
  const flight = els.flight.checked, route = isRoute();
  const report = !route && e.submitter !== els.forecast;
  if (flight && !els.origin.value.trim()) return formError(els.origin,
    route ? "Choose a departure airport or enter coordinates." :
      "Enter the aircraft position at the sighting, or use the location button if you are there now.");
  if (route && !els.dest.value.trim()) return formError(els.dest, "Enter a destination for the route.");
  const bearingDeg = report ? parseBearing(els.bearing.value) : null;
  if (Number.isNaN(bearingDeg)) return formError(els.bearing,
    "Enter a compass direction such as NW or a true bearing from 0° to 360°. You can also leave it blank.");
  if (flight && (!els.alt.validity.valid || (els.alt.value && +els.alt.value <= 0)))
    return formError(els.alt, "Enter a positive aircraft altitude in feet or leave blank for 37,000 ft.");
  if (route && (!els.duration.validity.valid || (els.duration.value && (+els.duration.value <= 0 || +els.duration.value > 48))))
    return formError(els.duration, "Enter a duration up to 48 hours or leave it blank for an estimate.");

  els.go.disabled = els.forecast.disabled = true;
  try {
    const origin = await previewOrigin(!els.origin.value.trim());
    if (!origin) return formError(els.origin, els.zoneNote.textContent);
    if (selectedMs === null) {
      if (!els.occurrence.hidden) return formError(els.occurrence, "Choose which occurrence of this time to check.");
      return formError(inputZone() ? els.time : els.zone, els.zoneNote.textContent);
    }
    const startMs = selectedMs;
    const req = {startMs, zone: inputZone(), airborne: flight, assumedAltitude: flight && !els.alt.value, options: {}};
    const altitude = (+els.alt.value || 37000) * 0.0003048;
    let dest = null;
    if (route) {
      try {
        dest = await resolveField(els.dest);
      } catch (err) {
        if (isRoute()) formError(els.dest, err.message);
        return;
      }
      const distKm = greatCircleDistanceKm(origin.lat, origin.lon, dest.lat, dest.lon);
      const durationSec = els.duration.value ? +els.duration.value * 3600 : distKm / 875 * 3600 + 1800;
      Object.assign(req, {mode: "flight", origin: {lat: origin.lat, lon: origin.lon},
        dest: {lat: dest.lat, lon: dest.lon}, cruiseAltKm: altitude, durationSec, autoDuration: !els.duration.value});
    } else {
      Object.assign(req, {mode: "fixed", lat: origin.lat, lon: origin.lon,
        altKm: flight ? altitude : origin.altKm || 0});
      if (report) {
        req.reportWindowSec = 3600;
        req.report = {azDeg: sunAzimuthAt(startMs, origin.lat, origin.lon),
          timeLabel: clock(startMs, req.zone).time,
          bearingDeg, bearingText: els.bearing.value.trim()};
      } else req.maxLookAheadSec = 86400;
    }
    req.outOfRange = Math.abs(startMs - Date.now()) > 7 * ONE_DAY;
    if (els.formScreen.hidden || origin !== formOrigin || flight !== els.flight.checked || route !== isRoute()) return;
    runScan(req, origin, dest);
  } catch (err) {
    statusLine(err.message, "err");
  } finally {
    els.go.disabled = els.forecast.disabled = false;
  }
}

let scanId = 0;
function orbitRecord(stats) {
  const build = new URLSearchParams(VERSION).get("v");
  const record = ["Checked " + new Date().toISOString().slice(0, 19).replace("T", " ") + " UTC"];
  if (/^\d+$/.test(build)) record.push("SHF build " + build);
  if (stats.satsTotal) record.push(stats.satsTotal.toLocaleString("en-US") +
    (stats.satsTotal === 1 ? " orbit scanned" : " orbits scanned"));
  if (stats.orbitEpochs) {
    const dates = stats.orbitEpochs.map(ms => new Date(ms).toISOString().slice(0, 10));
    record.push("Orbit reference dates (UTC) " + [...new Set(dates)].join(" to "));
  }
  return record.join(" · ");
}

async function runScan(req, origin, dest, tleText) {
  const id = ++scanId;
  if (activeWorker) { activeWorker.terminate(); activeWorker = null; }
  stopLiveTimer();
  lastResults = null;
  navigateResults();
  setupLiveResults(req, origin, dest);
  showTopProgress(true); setTopProgress(0);
  liveFlares = []; liveDirty = false; liveCtx = null;
  try {
    if (!tleText) {
      setLiveStatus("Loading satellite data…");
      const tle = await getTLEText(els.tlefile, m => {
        if (id === scanId && !req.report) setLiveStatus(escapeHtml(m));
      }, new Date(req.startMs), !req.outOfRange);
      if (id !== scanId) return;
      tleText = tle.text;
      req.tleMode = tle.mode;
    }

    // --- run the STREAMING worker; populate the page live at 10 Hz ---
    if (req.report) {
      const source = els.results.querySelector(".result-source");
      $("activity-heading").textContent = activityHeading(null, req.tleMode);
      source.textContent = orbitSource(req.tleMode);
      source.classList.toggle("simulated", req.tleMode === "synthetic");
    }
    setLiveStatus(req.report ? "Scanning the reported time…" : "Scanning…");
    liveCtx = { req, origin, dest };
    liveFlares = []; liveDirty = false;
    startLiveTimer();

    const w = new Worker("flareWorker.js" + VERSION, { type: "module" });
    activeWorker = w;
    w.onmessage = (ev) => {
      if (id !== scanId) return;
      const m = ev.data || {};
      if (m.type === "flares") {
        // A loop, not push(...m.flares): a large batch would pass the argument limit.
        if (m.flares && m.flares.length) { for (const f of m.flares) liveFlares.push(f); liveDirty = true; }
      } else if (m.type === "activity" && req.report) {
        showEarlyActivity(req, m);
      } else if (m.type === "progress") {
        setTopProgress(m.fraction);
      } else if (m.type === "result") {
        // Final authoritative (deduped, sorted) set — replace the live view with the
        // polished results (animated rose, Open-in-Sitrec, notes).
        stopLiveTimer(); showTopProgress(false);
        if (req.report) req.orbitRecord = orbitRecord(m.stats);
        lastResults = { flares: m.flares, stats: m.stats, req, origin, dest };
        renderResults(m.flares, m.stats, req, origin, dest);
        w.terminate(); activeWorker = null;
      } else if (m.type === "error") {
        stopLiveTimer(); showTopProgress(false);
        renderError(m.message || "unknown computation error", req, origin, dest);
        w.terminate(); activeWorker = null;
      }
    };
    w.onerror = (err) => {
      if (id !== scanId) return;
      stopLiveTimer(); showTopProgress(false);
      renderError(err.message || "the worker failed to run", req, origin, dest);
      try { w.terminate(); } catch (_) {}
      activeWorker = null;
    };
    w.postMessage({ req, tleText });
  } catch (err) {
    if (id !== scanId) return;
    stopLiveTimer(); showTopProgress(false);
    renderError(err && err.message ? err.message : String(err), req, origin, dest);
  }
}

// ---------------------------------------------------------------------------
// MCP / debug bridge
// ---------------------------------------------------------------------------
// The SitrecBridge browser extension already injects into this page (it matches
// any /sitrec/tools/ path and treats it as "ready"), so its sitrec_eval works
// here. But sitrec_eval runs `new Function()` in the extension's own scope, which
// only sees `window.*` — and app.js is a non-bundled ES module, so els, lastResults,
// the imported helpers, etc. live in module scope, invisible to it.
//
// Two hooks bridge that gap:
//   * window.shf      — curated live handles; reachable straight from sitrec_eval:
//                         sitrec_eval({ expression: "shf.lastResults?.flares.length" })
//                         sitrec_eval({ expression: "shf.els.origin.value" })
//   * window.shfEval  — runs a DIRECT eval() inside this module, so it can reach any
//                       module-private binding (works because tools are served as raw,
//                       un-minified ES modules — names are preserved):
//                         sitrec_eval({ expression: "shfEval('horizonWindow(lastResults.flares)')" })
//                         sitrec_eval({ expression: "shfEval('Object.keys(lastResults.stats)')" })
// No secrets live in this module (it is all public client-side code), but to avoid
// shipping an eval gadget to production we attach the hooks ONLY on local dev hosts
// (local.metabunk.org / localhost / 127.0.0.1) — never on www.metabunk.org.
let lastResults = null;       // { flares, stats, req, origin, dest } from the most recent run
const isLocalHost = /^(local\.metabunk\.org|localhost|127\.0\.0\.1)$/.test(window.location.hostname);
if (isLocalHost) {
  window.shfEval = (code) => eval(code);   // direct eval => this module's scope
  window.shf = {
    VERSION,
    get els() { return els; },
    get lastResults() { return lastResults; },
    get activeWorker() { return activeWorker; },
    get useRealTLE() { return useRealTLE; },
    get freshRealTLE() { return haveFreshRealTLE(); },
    get tleFetchInFlight() { return !!tleFetchInFlight; },
    get horizonMode() { return horizonMode; },
    get replayCtl() { return replayCtl; },
    get compassOn() { return compassOn; },
    get compassRunning() { return compassRunning; },
    get compassHeading() { return compassHeadingDeg; },
    get roseWidth() { return _roseW; },
    // Aim the rose without sensors (desktop / MCP testing): the dial lands exactly where
    // it would on a phone pointed at `deg`. Pass null to switch back to north-up.
    setCompassHeading(deg) {
      if (deg === null) {
        // Hand the dial back to the real state rather than forcing it "off".
        compassRunning = !!compassDev && compassOn;
        compassHeadingDeg = 0;
      } else {
        compassRunning = true;
        compassHeadingDeg = ((deg % 360) + 360) % 360;
      }
      applyRoseHeading();
      return compassHeadingDeg;
    },
    // live module helpers, callable from the MCP / console for ad-hoc checks
    horizonView, horizonWindow, compassRose, horizonProjection, flareBrightnessAt,
    equatorialToAltAz, sunEquatorial, planetEquatorial, moonEquatorial,
    resolveLocation, greatCircleDistanceKm,
  };
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
function setNowDefaults() {
  const now = new Date();
  defaultMs = Math.floor(now.getTime() / 60000) * 60000;
  const pad = (n) => String(n).padStart(2, "0");
  els.date.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  els.time.value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

const countSats = (text) => (text.match(/^1 \d/gm) || []).length;

function wireTLEControls() {
  // "Fetch current TLE" — manual (re)download; real data is also fetched automatically
  // in the background at startup (startBackgroundTLEFetch), so this is mainly a retry.
  els.fetchtle.addEventListener("click", async () => {
    els.fetchtle.disabled = true;
    els.tlestatus.className = "help";
    els.tlestatus.textContent = "Downloading current satellite data…";
    const p = fetchCurrentTLE();
    tleFetchInFlight = p;   // so a search started now waits for this download
    try {
      const text = await p;
      els.tlefile.value = "";
      els.tlestatus.className = "help ok";
      const n = countSats(text);
      els.tlestatus.textContent = `✓ Current TLE loaded — ${n} satellite${n === 1 ? "" : "s"}. (Used for the next search.)`;
    } catch (e) {
      els.tlestatus.className = "help err";
      els.tlestatus.textContent = `Couldn't fetch (${e.message || "offline?"}); the synthetic set will be used.`;
    } finally {
      if (tleFetchInFlight === p) tleFetchInFlight = null;
      els.fetchtle.disabled = false;
    }
  });
  // Reflect a chosen .tle file in the status line.
  els.tlefile.addEventListener("change", () => {
    const file = els.tlefile.files && els.tlefile.files[0];
    els.tlestatus.className = file ? "help ok" : "help";
    els.tlestatus.textContent = file ? `✓ Using file: ${file.name}` : "";
  });
}

// Register the service worker that makes this an installable, offline-capable PWA.
// Use the build URL for the worker too. updateViaCache skips the browser cache,
// but a CDN can still serve an older copy of an unversioned sw.js.
// Skipped under automation (navigator.webdriver) to keep e2e runs deterministic.
function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || navigator.webdriver) return;
  const register = () => {
    navigator.serviceWorker.register("sw.js" + VERSION, { scope: "./", updateViaCache: "none" })
      .catch((e) => console.warn("Service worker registration failed:", e && e.message));
  };
  // The dynamic imports at the top of this module can finish after window.load.
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, {once: true});
}

// ---------------------------------------------------------------------------
// Install-as-app (PWA)
// ---------------------------------------------------------------------------
// True when the page is already running as an installed app (so there's nothing
// to install). Covers the standard display-mode and iOS Safari's navigator.standalone.
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.matchMedia("(display-mode: window-controls-overlay)").matches
    || window.navigator.standalone === true;
}

// Detect platform + browser so the MANUAL install steps match what the user sees.
// (The automated path is chosen purely by whether `beforeinstallprompt` fired, which
// no iOS browser and no desktop Safari/Firefox ever do — so detection only drives the
// instruction text.) Since iOS 16.4 every iOS browser, not just Safari, can Add to
// Home Screen, but the Share button lives in a different place in each.
function platformInfo() {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports a desktop (MacIntel) UA, so fall back to the touch-point test.
  const ios = /iphone|ipad|ipod/i.test(ua)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  const iosChrome = ios && /CriOS\//.test(ua);                 // Chrome on iOS
  const iosSafari = ios && !/CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\/|OPT\//.test(ua); // Safari (not a wrapper)
  const macSafari = !ios && /Macintosh/.test(ua) && /Safari\//.test(ua)
    && !/Chrom(e|ium)|Edg\/|OPR\//.test(ua);                   // Safari on macOS
  const firefoxDesktop = !ios && !android && /Firefox\//.test(ua);
  return { ios, android, iosChrome, iosSafari, macSafari, firefoxDesktop };
}

// Whether the user dismissed the install suggestion this session (sessionStorage
// can throw in some privacy modes, so guard it).
function installDismissed() {
  try { return sessionStorage.getItem("shfInstallDismissed") === "1"; } catch (_) { return false; }
}

// Show the Install button only when not already installed and not dismissed.
function updateInstallButton() {
  if (els.installWrap) els.installWrap.hidden = isStandalone() || installDismissed();
}

function openInstallModal(title, bodyHTML) {
  els.installModalTitle.textContent = title;
  els.installModalBody.innerHTML = bodyHTML;
  els.installModal.hidden = false;
}
function closeInstallModal() { els.installModal.hidden = true; }

// The iOS share glyph (a box with an up-arrow), drawn inline so the steps are unambiguous.
const SHARE_ICON =
  `<svg class="share-ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
     <path d="M12 3 L12 15 M8.5 6.5 L12 3 L15.5 6.5" fill="none" stroke="#7fd0ff"
           stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M7 10 L5 10 L5 21 L19 21 L19 10 L17 10" fill="none" stroke="#7fd0ff"
           stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
   </svg>`;

// Platform-specific manual instructions (used when there's no automated prompt).
function manualInstall() {
  const p = platformInfo();
  if (p.ios) {
    // Where the Share button is differs by iOS browser; all then offer Add to Home Screen.
    const whereShare = p.iosSafari
      ? `the <strong>Share</strong> button ${SHARE_ICON} in the toolbar (bottom of the screen)`
      : p.iosChrome
        ? `the <strong>Share</strong> button ${SHARE_ICON} (in the address bar, or the <strong>⋯</strong> menu)`
        : `your browser's <strong>Share</strong> ${SHARE_ICON} option (usually in the <strong>⋯</strong> menu)`;
    return {
      title: "Add to your Home Screen",
      body: `<p>To install on iPhone or iPad:</p>
        <ol>
          <li>Tap ${whereShare}.</li>
          <li>Scroll down and tap <strong>“Add to Home Screen”</strong>.</li>
          <li>Tap <strong>Add</strong>.</li>
        </ol>
        <p class="modal-note">In non-Safari browsers this needs iOS/iPadOS 16.4 or later. The
          app then opens full-screen and works offline.</p>`,
    };
  }
  if (p.android) {
    return {
      title: "Add to your Home Screen",
      body: `<p>To install on Android:</p>
        <ol>
          <li>Tap the <strong>⋮</strong> menu (top-right).</li>
          <li>Tap <strong>“Install app”</strong> (or <strong>“Add to Home screen”</strong>).</li>
          <li>Tap <strong>Install</strong>.</li>
        </ol>`,
    };
  }
  if (p.macSafari) {
    return {
      title: "Install the app",
      body: `<p>To install in Safari on a Mac:</p>
        <ol>
          <li>In the menu bar, choose <strong>File → Add to Dock</strong>.</li>
          <li>Click <strong>Add</strong>.</li>
        </ol>
        <p class="modal-note">Requires macOS Sonoma (14) or later.</p>`,
    };
  }
  if (p.firefoxDesktop) {
    return {
      title: "Install the app",
      body: `<p>Firefox on the desktop can't install web apps. To install Starlink Horizon
        Flares, open this page in desktop <strong>Chrome</strong> or <strong>Edge</strong>,
        <strong>Safari</strong> on a Mac, or use <strong>Add to Home Screen</strong> on your
        phone.</p>`,
    };
  }
  // Desktop Chrome / Edge (and anything else with an address-bar install affordance).
  return {
    title: "Install the app",
    body: `<p>To install on this device:</p>
      <ol>
        <li>Click the <strong>install icon</strong> in the address bar (a monitor with a ↓),
          or open the browser's <strong>⋮</strong> menu.</li>
        <li>Choose <strong>“Install Starlink Horizon Flares…”</strong>.</li>
      </ol>`,
  };
}

async function onInstallClick() {
  const bip = window.__bipEvent;
  if (bip) {
    // Automated path (Android Chrome/Edge/Opera/Firefox, desktop Chrome/Edge): confirm,
    // then show the browser's native install prompt.
    if (!window.confirm("Install the Starlink Horizon Flares app on this device?")) return;
    bip.prompt();
    try {
      const choice = await bip.userChoice;
      if (choice && choice.outcome === "accepted") {
        window.__bipEvent = null;          // a prompt can only be used once
        updateInstallButton();
      }
    } catch (_) { /* user dismissed — leave the button in place */ }
    return;
  }
  // Manual path (all iOS browsers, desktop Safari/Firefox): platform-specific steps.
  const { title, body } = manualInstall();
  openInstallModal(title, body);
}

function wireInstall() {
  if (!els.installApp) return;
  els.installApp.addEventListener("click", onInstallClick);
  els.installModalClose.addEventListener("click", closeInstallModal);
  els.installModal.querySelector("[data-close]").addEventListener("click", closeInstallModal);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.installModal.hidden) closeInstallModal();
  });
  // The early-capture inline script (in index.html) re-fires these on window.
  window.addEventListener("bip-ready", updateInstallButton);
  window.addEventListener("app-installed", () => { closeInstallModal(); updateInstallButton(); });
  // Dismiss "×" — hide the install suggestion for the rest of the session.
  const dismiss = document.getElementById("install-dismiss");
  if (dismiss) dismiss.addEventListener("click", () => {
    try { sessionStorage.setItem("shfInstallDismissed", "1"); } catch (_) { /* ignore */ }
    updateInstallButton();
  });
  updateInstallButton();
}

function init() {
  setNowDefaults();
  startBackgroundTLEFetch();   // start downloading the current TLE immediately (best-effort)
  loadAirports().catch(() => {});   // coordinates still work without the airport list
  wireZones();
  wireAutocomplete(els.origin, els.originSug, () => { clearFormError(); clearOrigin(); previewOrigin(); });
  wireAutocomplete(els.dest, els.destSug, () => { clearFormError(); previewDestination(); });
  els.dest.addEventListener("input", previewDestination);
  els.originLocate.addEventListener("click", locateOrigin);
  els.origin.addEventListener("input", previewTypedOrigin);
  els.origin.addEventListener("blur", () => previewOrigin());
  try { if (localStorage.getItem(observerKey) === "flight") els.flight.checked = true; } catch (_) {}
  for (const input of [els.flight, els.ground, els.route]) {
    input.addEventListener("change", () => {
      try { localStorage.setItem(observerKey, els.flight.checked ? "flight" : "ground"); } catch (_) {}
      showObserver();
    });
  }
  showObserver();
  wireTLEControls();
  // Delegated: the synthetic-data note is re-rendered as a button on each result; one
  // listener on the stable container handles every instance without re-binding.
  els.results.addEventListener("click", (e) => {
    const btn = e.target.closest("#loadsats");
    if (btn) onLoadCurrentSats(btn);
  });
  els.form.addEventListener("input", clearFormError);
  els.form.addEventListener("change", clearFormError);
  els.form.addEventListener("submit", onSubmit);
  // History-backed navigation: the form is the base entry; sub-views push a state and
  // popstate renders the target. Edit/Back go through history.back() so the on-screen
  // buttons and the browser/mouse Back button share one path.
  history.replaceState({ screen: "form" }, "");
  window.addEventListener("popstate", (e) => renderScreen((e.state && e.state.screen) || "form"));
  els.edit.addEventListener("click", () => history.back());   // results → back to the form
  $("new-report").addEventListener("click", newReport);
  // "i" buttons (one per screen) open the info page; Back returns to the caller.
  for (const b of document.querySelectorAll("[data-info]")) b.addEventListener("click", navigateInfo);
  if (els.infoBack) els.infoBack.addEventListener("click", () => history.back());
  wireInstall();
  registerServiceWorker();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
