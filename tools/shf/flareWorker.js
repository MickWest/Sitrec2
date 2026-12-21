// flareWorker.js — ES MODULE Web Worker.
//
// Receives { req, tleText } from app.js, parses the TLE set, builds an observer-position
// function (fixed point or great-circle flight path), then runs a PROGRESSIVE flare scan
// that STREAMS results as it goes:
//
//   1. Use the report window around the entered time, the flight window, or (for a
//      fixed forecast) seek forward to the next productive band.
//   2. Order short chunks by distance from the report time or, for forecasts, from
//      "prime time" — when the Sun is nearest the optimal flare depression.
//   3. Scan each chunk at full resolution, posting its flares as soon as they're found.
//      The final result merges overlaps and sorts the flares by peak time.
//
// Message protocol (worker -> main):
//   { type:"flares", flares:[...] }   a batch of newly-found (deduped) flares
//   { type:"progress", fraction }     0..1 scan progress (drives the top bar)
//   { type:"activity", bins }         first complete pass over the report interval
//   { type:"result", flares, stats }  final authoritative (deduped, sorted) set + stats
//   { type:"error", message }

// Register the message handler SYNCHRONOUSLY, before the top-level await below, and buffer
// any message that arrives while the dynamic imports are still loading.
let handle = null;
const pending = [];
self.onmessage = (e) => { if (handle) handle(e); else pending.push(e); };

// app.js spawns us as `flareWorker.js?v=<build stamp>`; carry that query into our own
// imports so the worker's module graph is cache-busted by the same stamp.
const VERSION = new URL(import.meta.url).search;
const satellite = await import("./lib/satellite.es.js" + VERSION);
const { createFlareEngine, FLARE_DEFAULTS } = await import("./flareEngine.js" + VERSION);
const { createObserverAt } = await import("./geo.js" + VERSION);
const astro = await import("./astro.js" + VERSION);
const { compareSighting, reportRadiusMinutes } = await import("./sighting.js" + VERSION);

// Optimal Sun depression (degrees below the horizon) for horizon flares — "prime time"
// is the moment in the band nearest this. ~40° below matches the nominal 550 km window.
const OPTIMAL_SUN_EL = -40;
const PROBE_MS = 5 * 60 * 1000;        // 5-min probe for band edges + prime-time search
const CHUNK_TARGET_MS = 4 * 60 * 1000; // aim for ~4-min chunks (bounded 1..60 per band)
const MAX_CHUNKS = 60;
const OVERLAP_MS = 8 * 1000;           // scan a hair past each chunk edge so a boundary-straddling flare isn't clipped

handle = (e) => {
    const { req, tleText } = e.data || {};
    try {
        const engine = createFlareEngine(satellite);
        const sats = engine.parseTLE(tleText);
        if (!sats.length) throw new Error("No usable satellite orbits found. Check the satellite data and try again.");
        const opt = req.options || {};
        const maxSunEl = opt.maxSunElevationDeg ?? FLARE_DEFAULTS.maxSunElevationDeg;
        const minSunEl = opt.minSunElevationDeg ?? FLARE_DEFAULTS.minSunElevationDeg;
        const startMs = req.startMs;
        const isReport = req.mode === "fixed" && req.reportWindowSec != null;
        if (isReport && (!Number.isFinite(req.reportWindowSec) || req.reportWindowSec <= 0)) {
            throw new Error("Invalid report time window.");
        }

        const observerAt = createObserverAt(req);
        const inBand = (t) => {
            const lla = observerAt(t);
            const el = astro.sunElevationDeg(lla.lat, lla.lon, new Date(t));
            return el <= maxSunEl && el >= minSunEl;
        };

        // --- streaming dedup. Chunks overlap, so a flare run that crosses a chunk boundary
        // can be reported by two adjacent chunks (typically once in full, once as a short
        // boundary tail). A satellite flares once per pass, and the engine only splits
        // genuinely separate flares with a glint-above-cone gap between them — so two reports
        // of the SAME run always have OVERLAPPING time ranges, while two real flares do not.
        // Dedup by noradId + range overlap (keeping the lower-glint, i.e. better, peak); emit
        // only net-new flares. (A coarse peak-time bucket missed these: the split halves' peaks
        // can be tens of seconds apart even though their ranges overlap.)
        const allFlares = [];
        const byId = new Map();          // noradId -> [accepted flare refs in allFlares]
        const EPS = 3000;                // ms: near-touching ranges count as the same run
        const emit = (batch) => {
            const fresh = [];
            for (const f of batch) {
                const list = byId.get(f.noradId);
                let merged = false;
                if (list) {
                    for (const g of list) {
                        if (f.startMs <= g.endMs + EPS && g.startMs <= f.endMs + EPS) {
                            // Keep all peak fields together (including visibility and fade).
                            // The run and its full-brightness core can span both chunks.
                            const peak = f.peakGlintDeg < g.peakGlintDeg ? f : g;
                            Object.assign(g, peak, {
                                startMs: Math.min(g.startMs, f.startMs),
                                endMs: Math.max(g.endMs, f.endMs),
                                coreStartMs: Math.min(g.coreStartMs || f.coreStartMs, f.coreStartMs || g.coreStartMs),
                                coreEndMs: Math.max(g.coreEndMs || f.coreEndMs, f.coreEndMs || g.coreEndMs),
                            });
                            merged = true;
                            break;
                        }
                    }
                }
                if (merged) continue;
                allFlares.push(f);
                if (list) list.push(f); else byId.set(f.noradId, [f]);
                fresh.push(f);
            }
            if (fresh.length) self.postMessage({ type: "flares", flares: fresh });
        };

        // Prime time: the in-band sample whose Sun elevation is nearest OPTIMAL_SUN_EL.
        const findPrimeTime = (w0, w1) => {
            let best = null, bestErr = Infinity;
            for (let t = w0; t <= w1; t += PROBE_MS) {
                const lla = observerAt(t);
                const el = astro.sunElevationDeg(lla.lat, lla.lon, new Date(t));
                if (el > maxSunEl || el < minSunEl) continue;
                const err = Math.abs(el - OPTIMAL_SUN_EL);
                if (err < bestErr) { bestErr = err; best = t; }
            }
            return best;
        };

        let productiveSteps = 0;
        // Scan a window [w0,w1] in short chunks ordered by distance from time tP,
        // streaming each chunk's flares. Return true if any new peak is visible.
        const scanWindow = (w0, w1, tP) => {
            const span = w1 - w0;
            const nChunks = Math.max(1, Math.min(MAX_CHUNKS, Math.round(span / CHUNK_TARGET_MS)));
            const chunkMs = span / nChunks;
            const chunks = [];
            for (let i = 0; i < nChunks; i++) chunks.push([w0 + i * chunkMs, w0 + (i + 1) * chunkMs]);
            chunks.sort((a, b) => Math.abs((a[0] + a[1]) / 2 - tP) - Math.abs((b[0] + b[1]) / 2 - tP));
            const before = allFlares.length;
            // Use the merged runs here. Early streamed copies can be missing a
            // brighter peak in the next chunk. Wait for both sides, even on a quiet day.
            const minutes = reportRadiusMinutes(req.airborne);
            const lastReportChunk = isReport ? chunks.findLastIndex(([a, b]) =>
                a <= startMs + minutes * 60000 && b >= startMs - minutes * 60000) : -1;
            for (let i = 0; i < chunks.length; i++) {
                const { stats } = engine.scan({
                    sats, observerAt,
                    startMs: Math.max(w0, chunks[i][0] - OVERLAP_MS),
                    endMs: Math.min(w1, chunks[i][1] + OVERLAP_MS),
                    options: opt,
                    onFlares: emit,
                });
                productiveSteps += stats.productiveSteps;
                if (i === lastReportChunk) {
                    const {bins, count, direction} = compareSighting(allFlares, startMs, req.report?.bearingDeg, minutes);
                    let near;
                    if (!req.airborne) {
                        const result = compareSighting(allFlares, startMs, req.report?.bearingDeg);
                        near = {totalPeaks: result.totalPeaks, count: result.count};
                    }
                    self.postMessage({type: "activity", bins, count, direction, near});
                }
                self.postMessage({ type: "progress", fraction: (i + 1) / chunks.length });
            }
            for (let i = before; i < allFlares.length; i++) {
                if (allFlares[i].visible) return true;
            }
            return false;
        };

        let scannedSessions = 0;
        let bandStart = null, bandEnd = null;

        if (isReport) {
            // A report is about a specific instant. Include activity before that
            // instant, and never substitute a later session if this window is quiet.
            const radiusMs = req.reportWindowSec * 1000;
            bandStart = startMs - radiusMs;
            bandEnd = startMs + radiusMs;
            scannedSessions = 1;
            scanWindow(bandStart, bandEnd, startMs);
        } else if (req.mode === "flight") {
            bandStart = startMs;
            bandEnd = startMs + req.durationSec * 1000;
            const tP = findPrimeTime(bandStart, bandEnd) ?? (bandStart + bandEnd) / 2;
            scannedSessions = 1;
            scanWindow(bandStart, bandEnd, tP);
        } else {
            // A band with just faint glints must not end a visible-flare forecast.
            const lookAheadSec = req.maxLookAheadSec || 86400;
            const limitMs = startMs + lookAheadSec * 1000;
            let cursor = startMs;
            while (cursor < limitMs) {
                // Seek to the start of the next band.
                let bStart = null;
                for (let t = cursor; t <= limitMs; t += PROBE_MS) {
                    if (inBand(t)) { bStart = t; break; }
                    self.postMessage({ type: "progress", fraction: 0 });   // still searching for the window
                }
                if (bStart === null) break;
                // Probe from the first in-band sample. The padding added to
                // the start of the scan can itself be outside the band.
                let bEnd = limitMs;
                for (let t = bStart + PROBE_MS; t <= limitMs; t += PROBE_MS) {
                    if (!inBand(t)) { bEnd = Math.min(limitMs, t + PROBE_MS); break; }
                }
                bStart = Math.max(startMs, bStart - PROBE_MS);
                scannedSessions++;
                const tP = findPrimeTime(bStart, bEnd) ?? (bStart + bEnd) / 2;
                const found = scanWindow(bStart, bEnd, tP);
                if (found) { bandStart = bStart; bandEnd = bEnd; break; }
                allFlares.length = 0;
                byId.clear();
                cursor = bEnd + PROBE_MS;
            }
            if (bandStart === null) { bandStart = startMs; bandEnd = startMs; }   // none found
        }

        allFlares.sort((a, b) => a.peakMs - b.peakMs);
        const stats = {
            satsTotal: sats.length,
            satsCandidates: sats.length,
            satsFlaring: new Set(allFlares.map((f) => f.noradId)).size,
            flares: allFlares.length,
            windowSec: (bandEnd - bandStart) / 1000,
            productiveSteps,
            scannedSessions,
            searchedFromMs: isReport ? bandStart : startMs,
            sessionStartMs: bandStart,
            sessionEndMs: bandEnd,
            lookAheadSec: isReport ? req.reportWindowSec : req.maxLookAheadSec || 86400,
            exhausted: !isReport && req.mode !== "flight" && allFlares.length === 0,
        };
        // Element epochs identify the input data. They are not a guarantee
        // of orbital accuracy throughout that date range.
        if (isReport && req.tleMode !== "synthetic") {
            let first = Infinity, last = -Infinity;
            for (const {satrec} of sats) {
                const epoch = (satrec.jdsatepoch - 2440587.5) * 86400000;
                if (!Number.isFinite(epoch)) continue;
                first = Math.min(first, epoch);
                last = Math.max(last, epoch);
            }
            if (first <= last) stats.orbitEpochs = [first, last];
        }
        self.postMessage({ type: "result", flares: allFlares, stats });
    } catch (err) {
        self.postMessage({ type: "error", message: err && err.message ? err.message : String(err) });
    }
};

// Drain any message that arrived while the imports were still loading.
for (const e of pending) handle(e);
pending.length = 0;
