/**
 * TraverseHypotheses.js — build the traverse-analysis hypothesis set.
 *
 * The pure half of what used to be AnalyzeTraverse.buildHypotheses(): every
 * hypothesis that is a function of the dataset and the fit results alone.
 * Kept free of the node graph, three.js and lil-gui for the same reason
 * TraverseAnalysis.js is — so the analysis the app actually ranks can be run
 * and measured headless, without a harness re-implementing it and drifting.
 *
 * Three things stayed behind in AnalyzeTraverse.js because they genuinely need
 * the live scene: the two astronomical-catalogue searches (they read the LOS
 * node and the night-sky star field) and the user's own LOS-fit method nodes.
 * They are injected through the `extraHypotheses` callback at exactly the point
 * in the sequence they previously occupied, so hypothesis ORDER is unchanged —
 * which matters, because ranking ties break on it.
 *
 * GUI state that was read from the module-level analyzeTweaks object is now
 * passed in (aoFixedPoint, groundMode); the caller owns it.
 */

import {
    METERS_PER_NM, KNOTS_TO_MS, EARTH_RADIUS_M, meanAngularError, trackMetrics,
    fitFixedPoint, fitFixedDirection, fitGroundPoint, fitGroundVehicle,
    pickConstAirRegime, traverseMinSpeed, straightFlightScore, traversePlausible, datasetForFittedWind, SIGHTLINE_WIND_LIMIT,
    excludedFrames,
} from "./TraverseAnalysis";
import {unpackTrackToECEF} from "./TraverseAnalysisData";
import {fitConstantAcceleration, assessLinearFitConditioning} from "./LOSFitting";
import {classifyFixedWing, classifyQuadcopter} from "./VehicleModels";
import {MULTIROTOR_LIMITS} from "./PhysicalEnvelopes";
import {satelliteECEF, satelliteTrackENU, satelliteSunlit} from "./SatelliteSearch";
import {localFitCompletionWarnings, settledButUnidentifiable} from "./TraverseRanking";
import {physicsObservationWindow} from "./LOSFitSampling";
import {datasetWithWindCorrection, solvedHorizontalWindAt, windPriorCost} from "./TraverseWind";
import {monteCarloName} from "./MonteCarloLOS";
import {minOf} from "./SafeArrays";

export const UNDERGROUND_TOL = 40;
export const UNDERGROUND_MIN_FRACTION = 0.05;
export const GROUND_CONTACT_TOL = 150;
export const VIZ = {
    surface: "#14161a",
    ink: "#e8eaed",
    ink2: "#b9bfc7",
    muted: "#8a9099",
    grid: "#262b33",
    axis: "#3c434c",
    constAir: "#3987e5",   // constant-air-speed traverse (sweep best)
    constAlt: "#d6cf62",   // constant-altitude solution; magenta is reserved for truth
    straightLine: "#a4c78a", // straight-line solution
    aircraft: "#199e70",   // parametric aircraft fit
    slowObj: "#c98500",    // slow-object plausible trajectory / profile
    fastObj: "#9085e9",    // fast-object plausible profile
    ray: "#4a5058",        // LOS rays

    // TRACK ROLE COLORS. One definition for every surface that draws a track by
    // role: the 3D scene (TrackManager), these charts, the Track Browser and the
    // legacy sitches in CommonSitch. Before this there were four palettes and a
    // camera track was a different colour in each.
    //
    // The three roles do not all share a surface, which is what makes one
    // palette possible: TARGET is never drawn on a traverse chart, because there
    // the target IS the hypothesis. So target only has to clear truth, and is
    // free to keep Sitrec's long-standing red.
    //
    // Chosen by measurement, not eye (private/notes/TrackRoleColorProposal.md):
    //   camera #7fd4e8  0.63 from its nearest hypothesis colour, vs 0.50 for the
    //                   Track Browser's old blue against constAir — the most
    //                   common line on a chart. Chromatic rather than grey so it
    //                   reads as a role in 3D instead of sinking into terrain.
    //   target #ff0000  1.14 from truth and 1.10 from slowObj. Softening it to
    //                   #e8564d would have cut those to 0.47 and 0.61, so the
    //                   legacy value is also the best-separated one.
    //   truth  #e0569f  unchanged, and DASHED wherever it shares a surface with
    //                   target: same object, different provenance.
    camera: "#7fd4e8",     // camera / sensor / platform track
    target: "#ff0000",     // the object being tracked
    truth: "#e0569f",      // ground-truth reference track (dashed)
};

// The sensor path in these charts is the camera track under another name. Kept
// as an alias so chart code reads "sensor" where that is the domain word.
VIZ.sensor = VIZ.camera;
export function losAngularRateSeries(dataset) {
    const {n, D, fps} = dataset;
    const rate = new Float64Array(n);
    for (let f = 1; f < n; f++) {
        let d = D[f * 3] * D[(f - 1) * 3] + D[f * 3 + 1] * D[(f - 1) * 3 + 1] + D[f * 3 + 2] * D[(f - 1) * 3 + 2];
        d = d > 1 ? 1 : d < -1 ? -1 : d;
        rate[f] = Math.acos(d) * fps * 180 / Math.PI;
    }
    if (n > 1) rate[0] = rate[1];
    return rate;
}
export function sliceAnalysisDataset(dataset, f0, f1) {
    const lo = Math.max(0, Math.min(dataset.n - 1, f0));
    const hi = Math.max(lo, Math.min(dataset.n - 1, f1));
    const n = hi - lo + 1;
    const copy = (src) => {
        const out = new Float64Array(n * 3);
        for (let f = 0; f < n; f++) {
            const a = (lo + f) * 3, b = f * 3;
            out[b] = src[a];
            out[b + 1] = src[a + 1];
            out[b + 2] = src[a + 2];
        }
        return out;
    };
    return {
        n,
        fps: dataset.fps,
        S: copy(dataset.S),
        D: copy(dataset.D),
        W: copy(dataset.W),
        ...(dataset.unobserved ? {unobserved: dataset.unobserved.slice(lo, hi + 1)} : {}),
    };
}
export function syncRangeProfile(dataset, ranges, options = {}) {
    const out = [];
    const vTarget = options.vTarget ?? null;
    const vSigma = options.vSigma ?? 50 * KNOTS_TO_MS;
    const scoreSpeedWeight = options.scoreSpeedWeight ?? 0;
    for (const startDist of ranges) {
        const {track, lam, wind} = traversePlausible(dataset, startDist, options);
        const m = trackMetrics(datasetForFittedWind(dataset, {wind}), track);
        let score = straightFlightScore(m);
        if (wind) score += windPriorCost(wind.windE, wind.windN);
        if (vTarget !== null && scoreSpeedWeight > 0) {
            score += scoreSpeedWeight * ((m.airSpeed.mean - vTarget) / vSigma) ** 2;
        }
        out.push({
            startDist,
            endDist: lam[dataset.n - 1],
            minDist: minOf(lam),
            score,
            metrics: m,
        });
    }
    return out;
}
export function pinLabel(pin) {
    return pin.name + (pin.side === "lo" ? " (min)" : " (max)");
}

/**
 * Wall-clock time of dataset frame f, from an injected clip start.
 *
 * dataset.fps is EFFECTIVE frames per real second — buildAnalysisDataset sets
 * it to Sit.fps / simSpeed — so elapsed real time is simply frames /
 * dataset.fps. This is algebraically identical to the scene-bound original
 * (dateStart + globalFrame * 1000 * simSpeed / Sit.fps); applying simSpeed on
 * top of dataset.fps as well squares it.
 */
/**
 * Terrain probes for a FLAT-PLANE dataset (surfaceModel "flat-plane"): ground
 * is a level surface at groundZ, so height above ground is just the ENU height
 * minus that. Returns BOTH probes, because supplying only one is the bug this
 * helper exists to prevent — see the both-or-neither check in buildHypotheses.
 */
export function flatTerrainProbes(groundZ = 0) {
    return {
        signedAGL: (_ecefPoint, enuZ) => enuZ - groundZ,
        localGroundZ: () => groundZ,
    };
}

export function clipFrameDate(clipStartMs, dataset, f) {
    return new Date(clipStartMs + ((dataset.frame0 ?? 0) + f) * 1000 / dataset.fps);
}

export const DRONE_CONTROL_KNOTS = 4;
export const toNM = (m) => m / METERS_PER_NM;
export const toKt = (ms) => ms / KNOTS_TO_MS;
export const nm1 = (m) => toNM(m).toFixed(1);
export const kt1 = (ms) => toKt(ms).toFixed(1);

export const ORDER_NAMES = {
    1: "linear (constant velocity)",
    2: "quadratic (constant acceleration)",
    3: "cubic",
    4: "quartic",
    5: "quintic",
};

export function computeSaddle(dataset, slowProfile, slowOpts = {}) {
    const {n, fps} = dataset;
    if (!slowProfile || slowProfile.length < 3 || n < 4) return null;

    // 1) Low-motion window: smooth the LOS rate, find its minimum, and grow a
    //    contiguous window around it while the rate stays near that minimum.
    const rate = losAngularRateSeries(dataset);
    const W = Math.max(1, Math.round(fps));           // ~1 s smoothing
    const sm = new Float64Array(n);
    for (let f = 0; f < n; f++) {
        let s = 0, c = 0;
        for (let k = -W; k <= W; k++) { const g = f + k; if (g >= 0 && g < n) { s += rate[g]; c++; } }
        sm[f] = s / c;
    }
    let fStar = 0;
    for (let f = 1; f < n; f++) if (sm[f] < sm[fStar]) fStar = f;
    const sorted = Array.from(sm).sort((a, b) => a - b);
    const minRate = sm[fStar];
    const medRate = sorted[Math.floor(n / 2)];
    const cut = minRate + 0.35 * (medRate - minRate);
    let f0 = fStar, f1 = fStar;
    while (f0 > 0 && sm[f0 - 1] <= cut) f0--;
    while (f1 < n - 1 && sm[f1 + 1] <= cut) f1++;

    // Genuine-window gate: a saddle window only means something if the LOS
    // rate genuinely DIPS (min well below the median) for a sustained stretch.
    // On a continuously rotating LOS (a sensor orbiting a crossing object) the
    // "minimum" is just the boxcar-smoothing tail at the clip edge — a
    // sub-second window over which EVERY range trivially fits, yielding a
    // bogus "all ranges fit equally" family.
    const genuineWindow = (minRate < 0.35 * medRate) && ((f1 - f0 + 1) / fps >= 2);

    // 2) Family band: score the same range grid over ONLY the low-motion window.
    //    The full-clip slow profile can reject the visually obvious saddle
    //    because later high-rate frames force any close, slow object into a hard
    //    maneuver. For the saddle interpretation, the family lives where the
    //    bearing barely moves. Without a genuine window, the family comes from
    //    the FULL-CLIP slow profile (already computed by the caller — free).
    let rows;
    if (genuineWindow) {
        const ranges = slowProfile.map((p) => p.startDist).filter((v) => isFinite(v) && v > 0);
        const windowDataset = sliceAnalysisDataset(dataset, f0, f1);
        const windowOpts = {
            ...slowOpts,
            K: Math.min(slowOpts.K ?? 25, Math.max(7, Math.floor(windowDataset.n / 2))),
        };
        rows = syncRangeProfile(windowDataset, ranges, windowOpts).filter((p) => isFinite(p.score));
    } else {
        rows = slowProfile.filter((p) => isFinite(p.score) && isFinite(p.startDist) && p.startDist > 0);
    }
    if (rows.length < 3) return null;
    let bi = 0;
    for (let i = 1; i < rows.length; i++) if (rows[i].score < rows[bi].score) bi = i;
    const sBest = rows[bi].score;
    const sSorted = rows.map((p) => p.score).sort((a, b) => a - b);
    const sMed = sSorted[Math.floor(sSorted.length / 2)];
    const sThresh = sBest + 0.5 * (sMed - sBest);
    let lo = bi, hi = bi;
    while (lo > 0 && rows[lo - 1].score <= sThresh) lo--;
    while (hi < rows.length - 1 && rows[hi + 1].score <= sThresh) hi++;
    // 3) Representative traversal: the SLOWEST object consistent with the whole
    //    clip (minimum air speed on the rays). The saddle exists precisely
    //    because a sensor orbiting a slow object shows mostly parallax, so the
    //    minimum-speed member is the natural representative — a barely-drifting
    //    lantern/balloon — not the fast least-maneuvering path a fixed range
    //    would force outside the low-motion window. (Anchoring one range and
    //    minimizing maneuvering gave tens of kt here; minimizing speed gives
    //    the ~10 kt drift that actually matches these cases.)
    const {track, lam, wind} = traverseMinSpeed(dataset, {minDist: 120, fitWind: slowOpts.fitWind});
    let windowMetrics = null;
    if (genuineWindow) {
        const windowDataset = sliceAnalysisDataset(dataset, f0, f1);
        const windowTrack = new Float64Array(windowDataset.n * 3);
        for (let f = 0; f < windowDataset.n; f++) {
            const s = (f0 + f) * 3, d = f * 3;
            windowTrack[d] = track[s]; windowTrack[d + 1] = track[s + 1]; windowTrack[d + 2] = track[s + 2];
        }
        windowMetrics = trackMetrics(datasetForFittedWind(windowDataset, {wind}), windowTrack);
    }
    const errDeg = meanAngularError(dataset, track) * 180 / Math.PI;
    // headline range = the min-speed track's median slant range (lam = range on ray)
    const lamSorted = Array.from(lam).sort((a, b) => a - b);
    const medRange = lamSorted[Math.floor(lamSorted.length / 2)];

    return {
        track, errDeg, wind,
        window: genuineWindow
            ? {f0, f1, fStar, t0: f0 / fps, t1: f1 / fps, minRateDegS: minRate, medRateDegS: medRate}
            : null,
        family: {
            loM: rows[lo].startDist, hiM: rows[hi].startDist, repM: medRange,
            count: hi - lo + 1, total: rows.length,
        },
        boundaryLimited: lo === 0 || hi === rows.length - 1 || !!slowProfile.boundaryLimited,
        boundarySides: {
            lo: lo === 0 || !!slowProfile.boundarySides?.lo,
            hi: hi === rows.length - 1 || !!slowProfile.boundarySides?.hi,
        },
        windowMetrics,
    };
}
// Terrain constrains the path between measurements, including interior gaps.
// Extrapolation before takeoff or after landing is only for display. Keep the
// same sample positions for hypothesis grading, family screens and the cache.
export function trackGroundFrames(dataset, samples = 48) {
    const {first, last} = physicsObservationWindow(dataset);
    if (!dataset.n || dataset.unobserved?.[first] || dataset.excluded?.has(first)) return [];
    const step = Math.max(1, Math.floor((last - first) / samples) || 1);
    const frames = [];
    for (let f = first; f < last; f += step) frames.push(f);
    frames.push(last);
    return frames;
}

// signedAGL(ecefPoint, enuZ) -> metres above local ground. INJECTED, because
// the real implementation reaches getPointBelow/calculateAltitude in threeExt
// and therefore the loaded scene.
//
// The ENU height is passed alongside the ECEF point so a flat-plane probe can
// answer directly (enuZ - groundZ) instead of converting back out of ECEF; the
// scene-backed probe ignores it. See flatTerrainProbes().
export function trackGroundStats(track, frames, originLat, originLon, signedAGL, samples = 48) {
    // A frame count still means an uninterrupted track for standalone callers.
    if (typeof frames === "number") frames = trackGroundFrames({n: frames}, samples);
    if (!track || !frames.length || typeof signedAGL !== "function") return null;
    const ecef = unpackTrackToECEF(track, track.length / 3, originLat, originLon);
    let minAGL = Infinity, maxAGL = -Infinity, below = 0, startAGL, endAGL;
    // Frozen ground TRACE: the local terrain level directly under each
    // sampled track point ([x, y, zGround] metres, ENU). At the same
    // horizontal location the geodetic-altitude difference IS the local-z
    // difference, so zGround = trackZ - AGL with no extra conversions. The
    // 3D graphs draw this under an underground-flagged candidate so a local
    // burial is visible against the LOCAL terrain, which a single flat
    // minimum plane cannot show on sloped ground.
    const trace = [];
    for (const f of frames) {
        const agl = signedAGL(ecef[f].position, track[f * 3 + 2]);
        if (f === frames[0]) startAGL = agl;
        if (f === frames[frames.length - 1]) endAGL = agl;
        if (agl < minAGL) minAGL = agl;
        if (agl > maxAGL) maxAGL = agl;
        if (agl < -UNDERGROUND_TOL) below++;
        if (Number.isFinite(agl)) {
            trace.push(track[f * 3], track[f * 3 + 1], track[f * 3 + 2] - agl);
        }
    }
    return {
        minAGL, maxAGL, startAGL, endAGL,
        fracBelow: below / frames.length,
        trace: Float64Array.from(trace),
    };
}
export function groundContactViolation(stats, mode) {
    if (!stats) return null;
    switch (mode) {
        case "On the ground":
            return stats.maxAGL > GROUND_CONTACT_TOL ? "airborne (not a ground vehicle)" : null;
        case "Starts on ground":
            return stats.startAGL > GROUND_CONTACT_TOL ? "does not start on the ground" : null;
        case "Ends on ground":
            return stats.endAGL > GROUND_CONTACT_TOL ? "does not end on the ground" : null;
        default:
            return null;
    }
}
function observedStartRange(S, track, first) {
    const i = 3 * first;
    return Math.hypot(track[i] - S[i], track[i + 1] - S[i + 1], track[i + 2] - S[i + 2]);
}

export function datasetForSolvedModelWind(dataset, track, solved, modelKind) {
    if (!solved || !Number.isFinite(solved.windE) || !Number.isFinite(solved.windN)) {
        return dataset;
    }
    const W = new Float64Array(dataset.n * 3);
    const dt = 1 / dataset.fps;
    const {first} = physicsObservationWindow(dataset);
    const x0 = track[first * 3], y0 = track[first * 3 + 1], z0 = track[first * 3 + 2];
    const h0 = z0 + (x0 * x0 + y0 * y0) / (2 * EARTH_RADIUS_M);
    // The fitted polynomial still uses the full clip length as its scale.
    // Its clock starts at the first measurement, held through the prefix.
    const nm1 = Math.max(1, dataset.n - 1);
    for (let f = 0; f < dataset.n; f++) {
        const x = track[f * 3], y = track[f * 3 + 1], z = track[f * 3 + 2];
        const altitudeM = z + (x * x + y * y) / (2 * EARTH_RADIUS_M);
        const wind = solvedHorizontalWindAt(solved, {
            modelKind,
            normalizedTime: Math.max(0, f - first) / nm1,
            altitudeM,
            referenceAltitudeM: h0,
        });
        W[f * 3] = wind.u * dt;
        W[f * 3 + 1] = wind.v * dt;
    }
    return {...dataset, W};
}
export function splitBoundPins(records, include, constraintId = (p) => p.name) {
    const active = new Map();
    const inactive = new Map();
    const unstable = new Map();
    for (const pin of records || []) {
        if (!include(pin)) continue;
        const target = pin.inwardBetter ? unstable : pin.loadBearing === false ? inactive : active;
        const id = constraintId(pin);
        if (!target.has(id)) target.set(id, pinLabel(pin));
    }
    return {active, inactive, unstable};
}
export function physicsBoundSubtitle(base, active, inactive, unstable = []) {
    const parts = [];
    if (active.length) parts.push(`locally load-bearing limit${active.length === 1 ? "" : "s"}: ${active.join(", ")}`);
    if (inactive.length) parts.push(`unconstrained at bound: ${inactive.join(", ")}`);
    if (unstable.length) parts.push(`inward probe improved the fit: ${unstable.join(", ")}`);
    return parts.length ? `${base} — ${parts.join("; ")}` : base;
}
// A lifecycle parameterization alone is not evidence of a lantern. Only use
// lantern wording when the fitted window actually includes appreciable ascent
// and descent. This is a presentation hint, never an object identification.
export function balloonDisplayName(solved, clipT, stage) {
    if (stage && stage !== "lifecycle") return "Balloon";
    const {vRise, vSink, tBurn, tauCool} = solved;
    if (![vRise, vSink, tBurn, tauCool, clipT].every(Number.isFinite)
        || vRise < 0.1 || vSink <= 0.1 || tBurn < 0 || tauCool <= 0) return "Balloon";
    const crosses = tBurn + tauCool * Math.log((vRise + vSink) / vSink);
    const endSpeed = -vSink + (vRise + vSink) * Math.exp(-(clipT - tBurn) / tauCool);
    return crosses >= 1 && crosses <= clipT - 1 && endSpeed <= -0.1
        ? "Possible sky lantern (rise then fall)" : "Balloon";
}

export function lanternHypothesis(fit, dataset, errFloor, {key, name, notes, windPolicy, windEvidenceRole}) {
    if (!fit || !fit.positions) {
        return {
            key, name, subtitle: "Wind-drift model unavailable", color: VIZ.slowObj,
            track: null, metricsFull: null, errDeg: NaN, params: {}, windEvidenceRole,
            notes: "Fit failed — no plausible buoyant-object trajectory converged.",
        };
    }
    const {first, last, durationSec: lanternClipT} = physicsObservationWindow(dataset);
    const track = fit.positions;
    const range0 = observedStartRange(dataset.S, track, first);
    const solved = fit.params.solved || {};
    name = balloonDisplayName(solved, lanternClipT, fit.params.modelSelection?.selectedStage);
    const lanternMetrics = trackMetrics(
        fit.params.windMode === "corrected" ? datasetWithWindCorrection(dataset, solved.windE, solved.windN)
            : datasetForSolvedModelWind(dataset, track, solved, "lantern"), track);
    // Side-aware bound pins: a pin at a natural ZERO (vRise/vSink lo bound =
    // "not rising/sinking") is physical for a becalmed balloon; only capability
    // MAX pins and range/wind extremes mean "the data wants more than a balloon".
    const lanSplit = splitBoundPins(fit.params.pinned,
        (p) => (["initialRange", "verticalSpeed", "windE", "windN", "shearPerM",
            "windDriftE", "windDriftN", "windCurveE", "windCurveN"].includes(p.name))
            || (["vRise", "vSink"].includes(p.name) && p.side === "hi"),
        (p) => p.name === "shearPerM" ? "windShear" : p.name);
    const lanClamps = [];
    if (Number.isFinite(solved.shearPerM)) {
        const x0 = track[first * 3], y0 = track[first * 3 + 1], z0 = track[first * 3 + 2];
        const h0 = z0 + (x0 * x0 + y0 * y0) / (2 * EARTH_RADIUS_M);
        let hitsShearClamp = false;
        for (let f = first; f <= last; f++) {
            const x = track[f * 3], y = track[f * 3 + 1], z = track[f * 3 + 2];
            const h = z + (x * x + y * y) / (2 * EARTH_RADIUS_M);
            const raw = 1 + solved.shearPerM * (h - h0);
            if (raw <= 0.25 * 1.001 || raw >= 3 / 1.001) { hitsShearClamp = true; break; }
        }
        if (hitsShearClamp) lanClamps.push("wind shear multiplier (0.25–3× clamp)");
    }
    const lanPins = Array.from(lanSplit.active.values());
    const lanInactive = Array.from(lanSplit.inactive.values());
    const lanUnstable = Array.from(lanSplit.unstable.values());
    // Identifiability vs incompleteness: with flame-out solved at/beyond the
    // clip end the sink/cool-down parameters never affect the fitted window,
    // so they legitimately hold the Nelder-Mead simplex wide and the
    // iteration-limit stop is NOT an unfinished search (measured: a genuine
    // easy balloon was badged "Optimizer incomplete" for exactly this). The
    // note replaces the warning ONLY when the objective is settled and the
    // wide dimensions are exactly the lifecycle set — see
    // settledButUnidentifiable in TraverseRanking.js.
    // The gate requires the WHOLE final simplex's tBurn at/beyond the clip
    // end (requireMinAtLeast), not just the best vertex — a simplex
    // straddling the clip end is a real still-burning/already-cooling
    // ambiguity and stays a genuine incomplete.
    const lanternLifecycleNote = (Number.isFinite(solved.tBurn)
        && solved.tBurn >= lanternClipT)
        ? settledButUnidentifiable(fit.params.optimizer, ["vSink", "tauCool", "tBurn"],
            {tBurn: lanternClipT})
        : null;
    return {
        key, name,
        subtitle: physicsBoundSubtitle(fit.params.modelSelection ? `Balloon: ${fit.params.modelSelection.selectedStage} model` : "Bounded wind-drift/life-cycle model", lanPins, lanInactive, lanUnstable)
            + (lanClamps.length ? `; internal clamp reached: ${lanClamps.join(", ")}` : "")
            + (lanternLifecycleNote ? `; ${lanternLifecycleNote}` : ""),
        color: VIZ.slowObj,
        windEvidenceRole,
        track,
        metricsFull: lanternMetrics,
        errDeg: fit.params.errDeg,
        boundPinned: lanPins,
        boundInactive: lanInactive,
        modelClamps: lanClamps,
        // Includes the optimizer's own completion state (iteration-limit
        // stops), matching the drone fit — this also gates the wind-evidence
        // rating, which must not call an unconverged fit "supporting".
        optimizerWarnings: [
            ...lanUnstable.map((w) => `inward bound probe improved ${w}`),
            // Suppressed when the stop is a settled-objective identifiability
            // limit (lanternLifecycleNote above) — the note is carried in the
            // subtitle instead, and those parameters are still reported as
            // NOT measured.
            ...(lanternLifecycleNote ? [] : localFitCompletionWarnings(fit.params.optimizer)),
        ],
        ...(lanternLifecycleNote ? {identifiabilityNote: lanternLifecycleNote} : {}),
        params: {
            range: range0,
            modelSelection: fit.params.modelSelection,
            verticalSpeed: solved.verticalSpeed,
            windCorrectionSigmaMS: fit.params.windCorrectionSigmaMS,
            windCorrectionE: fit.params.windMode === "corrected" ? solved.windE : undefined,
            windCorrectionN: fit.params.windMode === "corrected" ? solved.windN : undefined,
            windE: solved.windE, windN: solved.windN, shearPerM: solved.shearPerM,
            // Time-varying wind coefficients (linear + quadratic change in each
            // component across the clip), disclosed so the fit is reproducible
            // from the visible parameters — see TA-04.
            windDriftE: solved.windDriftE, windDriftN: solved.windDriftN,
            windCurveE: solved.windCurveE, windCurveN: solved.windCurveN,
            vRise: solved.vRise, vSink: solved.vSink, tBurn: solved.tBurn, tauCool: solved.tauCool,
            clipT: lanternClipT,                  // observed duration
            windClipT: (dataset.n - 1) / dataset.fps,  // model's wind polynomial scale
            windPolicy,
            // Soft-prior cost at the solution, so a tile that says its wind was
            // INFERRED can be checked against what the calm-wind prior paid.
            priors: fit.params.priors,
            errFloor,
        },
        notes: notes + (name.startsWith("Possible")
            ? " The fitted rise-to-fall transition is consistent with lantern cooling, but does not identify the object as a lantern."
            : " No lantern-specific rise-to-fall transition is established within this clip."),
    };
}

export function buildHypotheses({dataset, sweep, ca, horizontalSpeed, plausible, aircraft, lantern,
    quad, satellite, slowProfile, slowOpts, originLat, originLon, provenance = null,
    failures = null, windPrior = null, mcSweep = null, monteCarlo = null, droneCtl = null,
    constantVelocity = null, constantAcceleration = null,
    windFits = [], windModes = {},
    // The Kalman smoother fit the battery seeds the physics models from. It
    // becomes a candidate of its own only when `kalmanCandidate` is set: the live
    // analysis already reads that candidate off its Kalman method node, and a
    // second copy would compete with the first.
    kalman = null, kalmanCandidate = false,
    // The candidate keys to build, as a Set, or null for every one. A key that
    // is not in the set is left out entirely — no tile, no failure tile — as if
    // that solver had never been run. Sweep tiles are keyed `<strategy>:<order>`.
    include = null,
    // GUI state, previously read from the enclosing module.
    aoFixedPoint = true, groundMode = "Airborne (any)",
    // Absolute clip start, in epoch ms. Previously read from
    // GlobalDateTimeNode / Sit, which are null without a scene — so every
    // date-dependent hypothesis threw headless. Passing it in makes the builder
    // a function of its arguments. Null disables the hypotheses that need a
    // wall-clock time (currently the catalogued-satellite pass).
    //
    // There is deliberately NO simSpeed parameter: dataset.fps is already
    // EFFECTIVE frames per real second (buildAnalysisDataset sets it to
    // Sit.fps / simSpeed), so elapsed time is frames / dataset.fps. Passing
    // simSpeed as well applied it twice — harmless at the default 1, but a
    // 10x-speed sitch got 100x the time offset.
    clipStartMs = null,
    // Terrain probes. The real implementations reach getPointBelow /
    // calculateAltitude in threeExt and therefore the loaded scene, so they are
    // injected. Null disables the ground-dependent hypotheses and checks — the
    // correct behaviour for a flat-plane dataset with no terrain. A headless
    // caller on flat ground should pass localGroundZ: () => 0 explicitly rather
    // than let a default guess for it.
    signedAGL = null, localGroundZ = null,
    // Scene-coupled hypotheses (astronomy, satellite, live method nodes),
    // spliced in where sections 8-9 used to sit so ordering — and therefore
    // tie-breaking — is exactly what it was.
    extraHypotheses = null}) {
    // Both terrain probes or neither. With only localGroundZ the ground
    // hypotheses are built but trackGroundStats returns null, so the
    // underground and ground-contact rejections never fire and a trajectory
    // diving below the surface ranks as an eligible candidate — silent
    // app-vs-headless ranking drift. With only signedAGL the ground
    // hypotheses vanish instead. Fail loudly; flatTerrainProbes() returns a
    // correct pair for flat-plane datasets.
    if (Boolean(signedAGL) !== Boolean(localGroundZ)) {
        throw new Error("buildHypotheses: signedAGL and localGroundZ must be "
            + "supplied together (got "
            + (signedAGL ? "signedAGL only" : "localGroundZ only")
            + "). Use flatTerrainProbes() for a flat-plane dataset.");
    }
    const S = dataset.S;
    const {first, last, durationSec} = physicsObservationWindow(dataset);
    const globalFrame = (f) => (dataset.frame0 ?? 0) + f;
    const dateForDatasetFrame = clipStartMs == null ? null
        : (f) => clipFrameDate(clipStartMs, dataset, f);
    const list = [];
    const has = (key) => !include || include.has(key);
    // Surface motion is constrained relative to Earth, not the air mass. Use a
    // zero-wind metric view so road speed, acceleration/g and headings are
    // ground-relative; otherwise a head/tailwind changes the vehicle verdict.
    const groundMetricDataset = {...dataset, W: new Float64Array(dataset.W.length)};

    // Generic reference residual (degrees): the mean angular error left by a
    // deterministic constant-acceleration path with no object-type assumption.
    // It combines pointing error, real target maneuver, and model mismatch; it
    // is useful scale context but is not a measured sensor-noise floor.
    let errFloor = NaN;
    try {
        const fTimes = new Float64Array(dataset.n);
        for (let f = 0; f < dataset.n; f++) fTimes[f] = f / dataset.fps;
        // minRange keeps the free fit off its degenerate optimum: on a
        // straight-and-level sensor the unconstrained CA fit collapses onto
        // the sensor's own path (zero perpendicular residual, ~90 deg angular
        // error) and the floor annotation would silently lie.
        const caFree = fitConstantAcceleration(
            {sensorPos: dataset.S, losDir: dataset.D, times: fTimes, count: dataset.n,
                maxRange: null, minRange: 500},
            excludedFrames(dataset));
        if (caFree && caFree.positions) {
            errFloor = meanAngularError(dataset, caFree.positions) * 180 / Math.PI;
        }
    } catch (e) { /* annotation degrades gracefully; floor stays NaN */ }

    // 1. Constant air speed — smoothest ray-following path that holds a fixed
    //    air speed (QP solve; honest small residual). The sweep's family
    //    representative is prior-anchored on the Target Speed GUI value (a
    //    fast-jet default), so a genuinely SLOW object (balloon, drifting
    //    debris) can live in the slow range-profile valley the sweep never
    //    represents. Build an honest constant-air-speed candidate at the slow
    //    valley's best range too, re-score both on the same neutral metric
    //    (their internal scores use different priors/smoothing and must never
    //    be compared raw), and keep the fast pick unless the slow candidate
    //    wins DECISIVELY (see slowRegimeWins).
    if (has("constAir") && sweep) {
        const regimePick = pickConstAirRegime(dataset, sweep, slowProfile);
        const fastTrack = regimePick.fast.track;
        const fastScored = regimePick.fast.scored;
        const slowPick = regimePick.useSlow
            ? {...regimePick.slow, fastScore: fastScored.score}
            : null;

        const boundaryPins = [];
        if (slowPick) {
            if (slowProfile.boundaryLimited) boundaryPins.push("range (slow-profile search edge)");
        } else {
            if (sweep.boundaryAxes?.range) {
                const rLo = Math.min(...sweep.ranges), rHi = Math.max(...sweep.ranges);
                if (sweep.familyBand?.rangeLo <= rLo * 1.001) boundaryPins.push("range (lower search edge)");
                if (sweep.familyBand?.rangeHi >= rHi * 0.999) boundaryPins.push("range (upper search edge)");
            }
            if (sweep.boundaryAxes?.speed) {
                const vLo = Math.min(...sweep.speeds), vHi = Math.max(...sweep.speeds);
                if (sweep.familyBand?.speedLo <= vLo * 1.001) boundaryPins.push("speed (lower search edge)");
                if (sweep.familyBand?.speedHi >= vHi * 0.999) boundaryPins.push("speed (upper search edge)");
            }
        }

        if (slowPick) {
            list.push({
                key: "constAir",
                name: "Constant Air Speed",
                subtitle: `Slow-drift valley: ~${kt1(slowPick.speed)} kt near ${nm1(slowPick.row.startDist)} NM`,
                color: VIZ.constAir,
                track: slowPick.track,
                metricsFull: slowPick.scored.metrics,
                errDeg: slowPick.scored.errDeg,
                searchBounds: boundaryPins.length ? boundaryPins : undefined,
                params: {
                    range: slowPick.row.startDist, airSpeed: slowPick.speed, errFloor, ...slowPick.wind,
                    speedTarget: sweep.speedTarget,
                    regime: "slow",
                    slowScore: slowPick.scored.score, fastScore: slowPick.fastScore,
                    boundaryLimited: slowProfile.boundaryLimited ? 1 : 0,
                },
                notes: "The smoothest path following the LOS rays while holding air speed fixed. "
                    + `The slow-object range valley (${nm1(slowPick.row.startDist)} NM at ~${kt1(slowPick.speed)} kt) `
                    + `outscored the fast sweep's prior-anchored representative on the shared smoothness${sweep.fitWind ? " and wind-prior" : ""} metric `
                    + `(${slowPick.scored.score.toFixed(2)} vs ${slowPick.fastScore.toFixed(2)}, lower is better) — `
                    + `the evidence prefers a slow drifting object over anything near the Target Speed prior.`,
            });
        } else {
            list.push({
                key: "constAir",
                name: "Constant Air Speed",
                subtitle: (sweep.familyBand && sweep.familyBand.count > 1)
                    ? `Family: ${kt1(sweep.familyBand.speedLo)}–${kt1(sweep.familyBand.speedHi)} kt at ` +
                      `${nm1(sweep.familyBand.rangeLo)}–${nm1(sweep.familyBand.rangeHi)} NM fit about equally`
                    : "Fixed airspeed, wind-corrected",
                color: VIZ.constAir,
                track: fastTrack,
                metricsFull: fastScored.metrics,
                errDeg: fastScored.errDeg,
                searchBounds: boundaryPins.length ? boundaryPins : undefined,
                params: {
                    range: sweep.best.startDist, airSpeed: sweep.best.speed, errFloor, ...regimePick.fast.wind,
                    speedTarget: sweep.speedTarget,
                    familyRangeLo: sweep.familyBand?.rangeLo, familyRangeHi: sweep.familyBand?.rangeHi,
                    familySpeedLo: sweep.familyBand?.speedLo, familySpeedHi: sweep.familyBand?.speedHi,
                    familyCount: sweep.familyBand?.count,
                    boundaryLimited: sweep.boundaryLimited ? 1 : 0,
                },
                notes: "The smoothest path following the LOS rays while holding air speed fixed."
                    + ((sweep.familyBand && sweep.familyBand.count > 1)
                        ? ` ${sweep.familyBand.count} grid cells fit about equally — the shown cell is the`
                          + ` family member closest to the Target Speed prior, not a uniquely determined answer.`
                        : "")
                    + (sweep.boundaryLimited
                        ? ` The supported family reaches the ${[
                            sweep.boundaryAxes?.range ? "range" : null,
                            sweep.boundaryAxes?.speed ? "speed" : null,
                        ].filter(Boolean).join(" and ")} search boundary — treat the affected value as a bound, not a resolved optimum.`
                        : ""),
            });
        }
    }

    // 2. Constant altitude — level flight crossing each ray at a fixed height.
    //    The displayed track is the lightly SMOOTHED ray-rider (honest small
    //    errDeg); near-horizontal sightlines never cross a constant-altitude
    //    plane, in which case the fit reports failure and gets a null tile.
    if (!has("constAlt")) {
        // not asked for
    } else if (ca && !ca.failed) {
        const track = ca.track;
        list.push({
            key: "constAlt",
            name: "Constant Altitude",
            subtitle: "Level flight at a fixed height",
            color: VIZ.constAlt,
            track,
            metricsFull: trackMetrics(datasetForFittedWind(dataset, ca), track),
            errDeg: ca.errDeg ?? 0,
            params: {range: ca.startDist, altZ: ca.altZ, ...ca.wind, errFloor,
                boundaryLimited: ca.boundaryLimited ? 1 : 0},
            notes: "Object held at a fixed geodetic altitude, following the sightlines to a small residual."
                + (ca.boundaryLimited ? " The selected altitude reaches the search edge and is unresolved." : ""),
        });
    } else {
        list.push({
            key: "constAlt",
            name: "Constant Altitude",
            subtitle: "Level flight at a fixed height",
            color: VIZ.constAlt,
            track: null,
            metricsFull: null,
            errDeg: NaN,
            params: {},
            notes: "Fit failed — the sightlines are near-horizontal and never cross a constant-altitude plane.",
        });
    }

    // 3. Horizontal constant-speed manoeuvres — find the interior altitude
    //    valley where a broadly smoothed level track changes horizontal speed
    //    least. Turns are allowed; the invariant is speed magnitude.
    if (!has("horizontalSpeed")) {
        // not asked for
    } else if (horizontalSpeed && !horizontalSpeed.failed) {
        const track = horizontalSpeed.track;
        list.push({
            key: "horizontalSpeed",
            name: "Horizontal Speed Valley",
            subtitle: "Level flight; turns allowed, horizontal speed held",
            color: "#ef9b45",
            track,
            metricsFull: trackMetrics(dataset, track),
            errDeg: horizontalSpeed.errDeg,
            params: {
                range: horizontalSpeed.startDist,
                altZ: horizontalSpeed.altZ,
                score: horizontalSpeed.score,
                rmsScore: horizontalSpeed.rmsScore,
                madScore: horizontalSpeed.madScore,
                blockMedianScore: horizontalSpeed.blockMedianScore,
                multiscaleScore: horizontalSpeed.multiscaleScore,
                consensusScore: horizontalSpeed.consensusScore,
                modeScore: horizontalSpeed.modeScore,
                modeWeight: horizontalSpeed.modeWeight,
                dominantModeExplainedFraction: horizontalSpeed.dominantModeExplainedFraction,
                consensusAltitude: horizontalSpeed.consensusAltitude,
                modeAltitude: horizontalSpeed.modeAltitude,
                modeAgreementM: horizontalSpeed.modeAgreementM,
                valleyProminence: horizontalSpeed.valleyProminence,
                basinLowAltitude: horizontalSpeed.basinLowAltitude,
                basinHighAltitude: horizontalSpeed.basinHighAltitude,
                bootstrapConfidence: horizontalSpeed.bootstrapConfidence,
                bootstrapUnavailableReason: horizontalSpeed.bootstrapUnavailableReason,
                bootstrapTrials: horizontalSpeed.bootstrapTrials,
                bootstrapResolvedTrials: horizontalSpeed.bootstrapResolvedTrials,
                bootstrapAltitudeP10: horizontalSpeed.bootstrapAltitudeP10,
                bootstrapAltitudeMedian: horizontalSpeed.bootstrapAltitudeMedian,
                bootstrapAltitudeP90: horizontalSpeed.bootstrapAltitudeP90,
                bootstrapBlockSeconds: horizontalSpeed.bootstrapBlockSeconds,
                meanSpeed: horizontalSpeed.meanSpeed,
                medianSpeed: horizontalSpeed.medianSpeed,
                smoothSeconds: horizontalSpeed.smoothSeconds,
                velocitySeconds: horizontalSpeed.velocitySeconds,
                altitudeMin: horizontalSpeed.altitudeMin,
                altitudeMax: horizontalSpeed.altitudeMax,
                platformAltitude: horizontalSpeed.platformAltitude,
                platformGuard: horizontalSpeed.platformGuard,
                alternativeScore: horizontalSpeed.alternativeScore,
                localMinima: horizontalSpeed.localMinima,
                errFloor,
                motionFrame: "ground",
            },
            notes: `Speculative altitude inference for a level target whose horizontal speed stays constant `
                + `while it turns. It combines persistent speed-variation minima with cancellation of the `
                + `dominant altitude-dependent speed waveform, selecting an interior valley at `
                + `${horizontalSpeed.altZ.toFixed(0)} m; the upper ${(100 * horizontalSpeed.platformGuard).toFixed(0)}% `
                + `of the ground-to-platform altitude band is excluded to reject the mathematical collapse `
                + `onto the platform track. Moving-block bootstrap basin confidence is `
                + `${Number.isFinite(horizontalSpeed.bootstrapConfidence)
                    ? `${(100 * horizontalSpeed.bootstrapConfidence).toFixed(0)}%` : "unavailable"}.`
                + (horizontalSpeed.bootstrapUnavailableReason ? ` ${horizontalSpeed.bootstrapUnavailableReason}.` : ""),
        });
    } else {
        list.push({
            key: "horizontalSpeed",
            name: "Horizontal Speed Valley",
            subtitle: "Level flight; turns allowed, horizontal speed held",
            color: "#ef9b45",
            track: null,
            metricsFull: null,
            errDeg: NaN,
            params: {},
            notes: `Fit failed — ${horizontalSpeed?.failureReason ?? "no distinct interior altitude valley was found"}.`,
        });
    }

    // 4. Least-maneuvering plausible path — smoothest ray-riding trajectory.
    //    Two-stage: geometry-decisive scenes pick the range purely by
    //    smoothness; narrow-baseline scenes fall back to the soft speed target.
    if (has("plausible") && plausible && plausible.track) {
        const track = plausible.track;
        list.push({
            key: "plausible",
            name: "Minimum Acceleration",
            subtitle: plausible.usedSpeedTarget
                ? "Acceleration-minimizing path at any range (soft speed target)"
                : "Acceleration-minimizing path at any range (geometry-picked)",
            color: VIZ.fastObj,
            track,
            metricsFull: trackMetrics(datasetForFittedWind(dataset, plausible), track),
            errDeg: meanAngularError(dataset, track) * 180 / Math.PI,
            searchBounds: plausible.boundaryLimited ? [
                plausible.boundarySides?.lo ? "range (lower search edge)" : null,
                plausible.boundarySides?.hi ? "range (upper search edge)" : null,
            ].filter(Boolean) : undefined,
            params: {
                range: plausible.startDist, ...plausible.wind,
                usedSpeedTarget: plausible.usedSpeedTarget,
                decisiveness: plausible.decisiveness,
                boundaryLimited: plausible.boundaryLimited ? 1 : 0,
                // Stage-1 valley diagnostics (see fitPlausibleBestRange):
                // together with usedSpeedTarget they record whether pure
                // geometry PINNED the range — the cheap extraction-attempt
                // verdict BOTBench surfaces as its Probe column.
                valleyWidthLog: plausible.valleyWidthLog,
                valleyMultimodal: plausible.valleyMultimodal ? 1 : 0,
                valleyFloorShaped: plausible.valleyFloorShaped ? 1 : 0,
                geometryDecisive: plausible.geometryDecisive ? 1 : 0,
                speedSanityOverride: plausible.speedSanityOverride ? 1 : 0,
                errFloor,
            },
            notes: (plausible.usedSpeedTarget
                ? "The smoothest trajectory that follows every line of sight; the geometry left the range " +
                  "ambiguous, so the soft speed target picked the representative member."
                : "The smoothest trajectory that follows every line of sight; the smoothness-vs-range " +
                  "profile picks the range on its own, so no speed assumption was needed.")
                + (plausible.boundaryLimited
                    ? " The selected range is on the search edge and is therefore unresolved."
                    : ""),
        });
    }

    // 3b. Saddle traversal — the slow/near-static family anchored on the region
    //     of least LOS motion (a sensor orbiting a slow object). Represents the
    //     "it's a mundane slow thing and the motion is parallax" reading, and
    //     the family (range band) that the low-motion geometry leaves open.
    if (has("saddle")) {
        const saddle = computeSaddle(dataset, slowProfile, slowOpts);
        if (saddle) {
            const m = trackMetrics(datasetForFittedWind(dataset, saddle), saddle.track);
            const w = saddle.window, fam = saddle.family;
            // Window params/notes only when a GENUINE low-motion window exists
            // (w is null on a continuously rotating LOS — then the family band
            // comes from the full-clip slow profile and the range is pinned
            // rather than ambiguous).
            const windowParams = w ? {
                saddleT0: w.t0, saddleT1: w.t1, saddleFStar: w.fStar,
                minRateDegS: w.minRateDegS, medRateDegS: w.medRateDegS,
                windowAirMean: saddle.windowMetrics.airSpeed.mean,
                windowAirMax: saddle.windowMetrics.airSpeed.max,
                windowGMax: saddle.windowMetrics.gLoad.max,
            } : {};
            const familyNote = w
                ? `Over the ${w.t0.toFixed(1)}–${w.t1.toFixed(1)} s low-motion window the bearing barely moves, `
                    + `so a whole range band (${nm1(fam.loM)}–${nm1(fam.hiM)} NM) fits about equally.`
                : `The slow-object cost valley pins the range to ${nm1(fam.loM)}–${nm1(fam.hiM)} NM `
                    + `(${fam.count} of ${fam.total} grid ranges); no low-motion window exists in this clip.`;
            list.push({
                key: "saddle",
                name: "Minimum Speed",
                subtitle: "Slowest object consistent with the sightlines",
                color: "#e0a35e",
                track: saddle.track,
                metricsFull: m,
                errDeg: saddle.errDeg,
                params: {
                    range: fam.repM, ...saddle.wind,
                    ...windowParams,
                    familyLoM: fam.loM, familyHiM: fam.hiM, familyCount: fam.count, familyTotal: fam.total,
                    boundaryLimited: saddle.boundaryLimited ? 1 : 0,
                    errFloor,
                },
                searchBounds: saddle.boundaryLimited ? [
                    saddle.boundarySides?.lo ? "range (lower search edge)" : null,
                    saddle.boundarySides?.hi ? "range (upper search edge)" : null,
                ].filter(Boolean) : undefined,
                notes: `The slowest object that stays on the sightlines (${kt1(m.airSpeed.mean)} kt mean). `
                    + familyNote
                    + (saddle.boundaryLimited ? " The supported family reaches the search boundary and is incomplete." : ""),
            });
        }
    }

    // 4. Fixed-wing aircraft model — parametric fit with a small residual error.
    if (has("aircraft") && aircraft && aircraft.track) {
        const track = aircraft.track;
        const aircraftMetrics = trackMetrics(
            datasetForSolvedModelWind(dataset, track, aircraft.params, "aircraft"), track);
        // Only locally load-bearing bounds demote the model. Coordinates that
        // happen to sit at a bound in a flat/inactive direction are reported as
        // unresolved rather than misrepresented as capability violations.
        const fwSplit = splitBoundPins(aircraft.pinned,
            (p) => ["startDist", "tas", "turnRate", "turnAccel", "climb", "windE", "windN"].includes(p.name));
        const fwPins = Array.from(fwSplit.active.values());
        const fwInactive = Array.from(fwSplit.inactive.values());
        const fwUnstable = Array.from(fwSplit.unstable.values());
        // Name the nearest common fixed-wing type from the solved TAS/climb —
        // a closest PERFORMANCE ENVELOPE, never an identification.
        const totalAirSpeed = Math.hypot(aircraft.params.tas, aircraft.params.climb);
        const fwClass = classifyFixedWing(totalAirSpeed, aircraft.params.climb,
            aircraftMetrics.gLoad.max, aircraftMetrics.altitude.max);
        const nearFW = !fwPins.length && fwClass.compatible ? fwClass.model : null;
        list.push({
            key: "aircraft",
            name: "Fixed-Wing Aircraft (generic prior)",
            subtitle: physicsBoundSubtitle(
                nearFW ? "Closest containing envelope: " + nearFW.name + " (not an ID)"
                    : "Generic fixed-wing fit; no named catalog envelope contains the solved motion",
                fwPins, fwInactive, fwUnstable),
            color: VIZ.aircraft,
            track,
            metricsFull: aircraftMetrics,
            errDeg: aircraft.errDeg,
            boundPinned: fwPins,
            boundInactive: fwInactive,
            optimizerWarnings: fwUnstable.map((w) => `inward bound probe improved ${w}`),
            params: {
                range: aircraft.params.startDist,
                heading: aircraft.params.heading,
                tas: aircraft.params.tas,
                totalAirSpeed,
                windE: aircraft.params.windE, windN: aircraft.params.windN,
                turn: aircraft.params.turnRate,
                climb: aircraft.params.climb,
                closest: nearFW ? nearFW.name : null,
                priors: aircraft.params.priors,
                errFloor,
            },
            notes: "Constant horizontal-air-speed fixed-wing model fit to the sightlines by differential evolution."
                + (fwPins.length ? " Locally load-bearing parameters reach the generic prior limits (" + fwPins.join(", ")
                    + ") — treat this model test as incomplete, not as excluding every fixed-wing aircraft."
                    : (nearFW ? " Closest common type by performance envelope: " + nearFW.name + " (not an identification)." : "")),
        });
    }

    // Both wind treatments use the same model, terrain checks and judges.
    if (has("lantern")) list.push(lanternHypothesis(lantern, dataset, errFloor, {
        key: "lantern", name: "Balloon",
        windEvidenceRole: "free",
        windPolicy: "wind fitted by this model, no supplied wind input",
        notes: "Passive balloon drift fit to the sightlines, with more complex wind or vertical motion selected only when needed.",
    }));

    // 5b. Quadcopter (multirotor drone) physics model — a hover-capable
    //     near-field object. Its range is capped at 20 km, so far-field
    //     scenes give a poor (correctly implausible) fit. Degrade gracefully.
    if (!has("quadcopter")) {
        // not asked for
    } else if (quad && quad.positions) {
        const track = quad.positions;
        const range0 = observedStartRange(dataset.S, track, first);
        const solved = quad.params.solved || {};
        const quadMetrics = trackMetrics(
            datasetForSolvedModelWind(dataset, track, solved, "quadcopter"), track);
        const T = durationSec;
        const peakSpeed = Math.max(Math.abs(solved.speed || 0),
            Math.abs((solved.speed || 0) + (solved.accel || 0) * T));
        // Side-aware: zero air-relative speed is passive drift and is not a
        // capability violation; speed MAX, range extremes, and climb extremes are.
        const quadSplit = splitBoundPins(quad.params.pinned,
            (p) => (p.name === "initialRange")
                || (p.name === "speed" && p.side === "hi")
                || ["accel", "turnRate", "turnAccel", "climb", "windE", "windN"].includes(p.name),
            (p) => p.name === "speed" ? "speedEnvelope" : p.name);
        // Acceleration can drive the derived speed beyond the model envelope
        // even when the initial-speed parameter itself is not pinned.
        if (peakSpeed > MULTIROTOR_LIMITS.maxSpeed * 1.001) {
            quadSplit.active.set("speedEnvelope", "derived speed (above max)");
            quadSplit.inactive.delete("speedEnvelope");
        }
        const quadPins = Array.from(quadSplit.active.values());
        const quadInactive = Array.from(quadSplit.inactive.values());
        const quadUnstable = Array.from(quadSplit.unstable.values());
        // Signed climb: a descent must be checked against maxDescent, not
        // Math.max(ascent, descent) — see classifyQuadcopter.
        const quadClass = classifyQuadcopter(peakSpeed, solved.climb || 0);
        const near = !quadPins.length && quadClass.compatible ? quadClass.model : null;
        list.push({
            key: "quadcopter",
            name: "Quadcopter",
            subtitle: physicsBoundSubtitle(
                near ? "Closest containing envelope: " + near.name + " (not an ID)"
                    : "Generic multirotor fit; no named catalog envelope contains the solved motion",
                quadPins, quadInactive, quadUnstable),
            color: "#5bb1c9",
            track,
            metricsFull: quadMetrics,
            errDeg: quad.params.errDeg,
            boundPinned: quadPins,
            boundInactive: quadInactive,
            optimizerWarnings: [
                ...quadUnstable.map((w) => `inward bound probe improved ${w}`),
                ...localFitCompletionWarnings(quad.params.optimizer),
            ],
            params: {
                range: range0,
                speed: solved.speed,
                peakSpeed,
                climb: solved.climb,
                windE: solved.windE,
                windN: solved.windN,
                closest: near ? near.name : null,
                windPolicy: "wind fitted by this model",
                optimizer: quad.params.optimizer,
                // Nothing wires a wind prior into this model, so its calm-wind
                // fallback is ALWAYS the active branch — worth showing.
                priors: quad.params.priors,
                errFloor,
            },
            notes: "Hover-capable multirotor kinematics (bounded/penalized air-relative speed, climb and turn rate) "
                + "fit to the sightlines"
                + (quadPins.length ? "; the solve rammed the model's own limits (" + quadPins.join(", ")
                    + ") — this generic multirotor test is boundary-limited."
                    : (near ? "; closest common model by envelope: " + near.name + " (not an identification)." : ".")),
        });
    } else {
        list.push({
            key: "quadcopter",
            name: "Quadcopter",
            subtitle: "Multirotor model unavailable",
            color: "#5bb1c9",
            track: null,
            metricsFull: null,
            errDeg: NaN,
            params: {},
            notes: "Fit failed — no plausible multirotor trajectory converged "
                + "(e.g. the object is too far or too fast for a drone).",
        });
    }

    // 5c. Drone as CONTROL INPUTS — the plausible-flight counterpart to the
    //     free multirotor above. Same object class, different question: not
    //     "is there ANY path inside the drone envelope that fits?" (almost
    //     always yes, which is why the free fit produced a 61-revolution
    //     corkscrew on Aguadilla) but "is there a path a drone is actually
    //     FLOWN along that fits?" — a few held inputs with occasional changes.
    //     Plausibility is priced in the control effort, so nothing is
    //     foreclosed: an aggressive manoeuvre is affordable if the sightlines
    //     genuinely demand it, and only motion that buys nothing is priced out.
    if (has("droneControl") && droneCtl && droneCtl.positions) {
        const track = droneCtl.positions;
        // The battery took these off the model when it fitted: the knot count, the
        // description, the heading travel and the seed clamping. A stored unit
        // carries them where a class instance could not travel.
        const described = typeof droneCtl.description === "string";
        const dm = trackMetrics(dataset, track);
        const range0 = observedStartRange(dataset.S, track, first);
        const headingTravel = Number.isFinite(droneCtl.headingTravelDeg) ? droneCtl.headingTravelDeg : NaN;
        // The comparison that makes this hypothesis mean something: how much
        // better the UNCONSTRAINED multirotor did. A small gap says an ordinary
        // flight explains the sightlines as well as any contortion; a large one
        // says they demand motion outside ordinary drone flight, which is a
        // finding rather than something to hide behind a contorted "fit".
        const freeErr = (quad && quad.params && Number.isFinite(quad.params.errDeg))
            ? quad.params.errDeg : null;
        const ownErr = droneCtl.params.errDeg;
        const gap = freeErr !== null ? ownErr - freeErr : null;
        // Convergence + seed-clamp status (TA-09). The fast local fit remains
        // useful when it reaches the 400-iteration budget, but that is a
        // provisional iterate rather than demonstrated convergence, so retain the
        // tile and mark it incomplete/ineligible. Seed clamping is independently
        // incomplete because it means refinement began somewhere unintended.
        const dcOpt = droneCtl.params.optimizer || null;
        const dcClamp = droneCtl.seedClamping ?? null;
        const droneWarnings = localFitCompletionWarnings(dcOpt);
        if (dcClamp) {
            droneWarnings.push(`seed clamped to bounds (${dcClamp.intervals} interval(s), worst ${dcClamp.worstExcessDeg.toFixed(0)}° over) — fit started off the intended seed`);
        }
        list.push({
            key: "droneControl",
            name: "Drone (flown inputs)",
            subtitle: described ? droneCtl.description : "Control-input fit",
            color: "#7fc4d0",
            track,
            metricsFull: dm,
            errDeg: ownErr,
            optimizerWarnings: droneWarnings,
            params: {
                range: range0,
                headingTravelDeg: headingTravel,
                knots: Number.isFinite(droneCtl.knots) ? droneCtl.knots : DRONE_CONTROL_KNOTS,
                freeModelErrDeg: freeErr,
                plausibleVsPossibleGapDeg: gap,
                priors: droneCtl.params.priors,
                optimizer: dcOpt,
                seedClamping: dcClamp,
                errFloor,
            },
            notes: (described ? `Fitted as the control inputs a drone would be flown with — ${droneCtl.description}. ` : "")
                + "Seeded from the best geometric path (Kalman smoother or least-manoeuvring track), "
                + "inverted into the speed, heading and climb history needed to fly it, then refined "
                + "against the sightlines. "
                + "Holding an input costs nothing; changing one costs, so an ordinary flight is free "
                + "and only motion that buys no residual is priced out. Nothing is forbidden — an "
                + "aggressive manoeuvre remains reachable if the sightlines require it.\n\n"
                + (Number.isFinite(headingTravel)
                    ? `Total heading change over the clip: ${headingTravel.toFixed(0)}°`
                        + (headingTravel > 720 ? ` (${(headingTravel / 360).toFixed(1)} revolutions — unusual for a deliberate flight).` : ".")
                    : "")
                + (gap !== null
                    ? ` The unconstrained multirotor reaches ${freeErr.toFixed(3)}°, so an ordinary flight `
                        + (gap <= 0
                            ? "matches or beats it — the sightlines need no unusual motion."
                            : `costs ${gap.toFixed(3)}° more. Compare that against the scene's own `
                                + `${Number.isFinite(errFloor) ? errFloor.toFixed(2) : "?"}° reference before reading it as significant.`)
                    : "")
                + (dcOpt
                    ? `\n\nLocal refinement: ${dcOpt.iterations} Nelder-Mead iteration(s), `
                        + (dcOpt.stopReason === "iteration_limit"
                            ? "stopped at the iteration budget before convergence — the path is retained as a provisional result and marked optimizer-incomplete."
                            : "converged to tolerance.")
                        + (dcClamp ? " NOTE: the seed was clamped to its bounds, so the fit began off the intended seed — read this tile with caution." : "")
                    : ""),
        });
    }

    // 6. Ground object — a stationary light pinned to the LOCAL SURFACE height
    //    (terrain where loaded, sea level over ocean — localGroundZ), not raw
    //    ENU z=0: over land a z=0 pin sits below the terrain and was wrongly
    //    auto-flagged Underground. Always runs; cheap closed-form fit.
    //    Rejected, as the Ground Vehicle is, when the fitted point could not
    //    be seen: behind the sensor or beyond its horizon. Sightlines that keep
    //    one bearing near the horizon otherwise run the point out to 1e20 m and
    //    more, and its truth comparison then carries that onto the charts.
    if (has("ground") && localGroundZ) {
        const groundZ0 = localGroundZ(dataset, originLat, originLon);
        const ground = fitGroundPoint(dataset, groundZ0);
        if (ground.visibleFraction >= 0.98) {
            list.push({
                key: "ground",
                name: "Ground Object",
                subtitle: "A fixed light on the surface",
                color: "#8a6f4a",
                track: ground.track,
                metricsFull: trackMetrics(groundMetricDataset, ground.track),
                errDeg: ground.errDeg,
                params: {distance: ground.distance, groundZ: groundZ0, motionFrame: "ground"},
                notes: "A stationary light on the local surface; high LOS error means the sightlines don't converge on a ground point.",
            });
        } else {
            list.push({
                key: "ground",
                name: "Ground Object",
                subtitle: "A fixed light on the surface",
                color: "#8a6f4a",
                track: null, metricsFull: null, errDeg: NaN,
                params: {groundZ: groundZ0, visibleFraction: ground.visibleFraction},
                notes: `The best-fitting surface point could be seen on only ${(100 * ground.visibleFraction).toFixed(0)}% `
                    + "of frames; on the rest it lies behind the sensor or beyond the horizon. No light on the ground "
                    + "can make these sightlines, so this candidate is rejected.",
            });
        }
    }

    // 7. Fixed point in space — a stationary object at an unknown location, or a
    //    fixed (parallax-free / astronomical) direction if very distant. Cheap;
    //    gated only so the user can hide it (default on).
    if (has("fixedPoint") && aoFixedPoint) {
        const fixedPt = fitFixedPoint(dataset, {});
        const fixedDir = fitFixedDirection(dataset);
        // A stationary object is either a finite point (sightlines converge on
        // it) or — if the fixed-DIRECTION fit is as good — an object so distant
        // the sightlines stay parallel: a "fixed point in the sky" like the Moon
        // or a star, effectively at infinity. Draw the latter as parallel rays,
        // not a converging point.
        const atInfinity = fixedDir.errDeg <= fixedPt.errDeg;
        list.push({
            key: "fixedPoint",
            name: atInfinity ? "Fixed Point in the Sky" : "Stationary Point in Space",
            subtitle: atInfinity ? "Distant light, effectively at infinity (e.g. the Moon)"
                                 : "Stationary object at a fixed location",
            color: "#9aa0a8",
            track: fixedPt.track,
            atInfinity,
            identity: atInfinity,   // a point at infinity has no finite traverse to apply
            metricsFull: trackMetrics(dataset, fixedPt.track),
            errDeg: Math.min(fixedPt.errDeg, fixedDir.errDeg),
            params: {distance: fixedPt.distance, dirErrDeg: fixedDir.errDeg},
            notes: atInfinity
                ? "A fixed point in the sky — a light so far the sightlines stay parallel (like the Moon or a star). The LOS error says whether one fixed direction explains the sightlines."
                : "A single stationary point in space; the LOS error says whether the object could be sitting still at one location.",
        });
    }

    // 7b. Satellite (LEO pass) — a real catalogued object propagated by SGP4,
    //     the best match out of the whole LEO catalogue for the sitch's date.
    if (has("satellite") && satellite && satellite.best && dateForDatasetFrame) {
        const b = satellite.best;
        const track = satelliteTrackENU(b.satrec, dataset.n, dateForDatasetFrame, originLat, originLon);
        const midF = Math.floor(dataset.n / 2);
        const satEcefMid = satelliteECEF(b.satrec, dateForDatasetFrame(midF));
        const sunlit = satEcefMid ? satelliteSunlit(satEcefMid, dateForDatasetFrame(midF)) : null;
        const altKm = satEcefMid ? Math.round((satEcefMid.length() - 6371000) / 1000) : null;
        list.push({
            key: "satellite",
            name: "Satellite: " + b.name,
            subtitle: `Best LEO pass of ${satellite.loaded} checked`,
            color: "#6fd3c9",
            track,
            identity: true,   // an identification, not a selectable traverse method
            metricsFull: trackMetrics(dataset, track),
            errDeg: b.errDeg,
            params: {satellite: b.name, satnum: b.satnum, offsetDeg: b.errDeg, sunlit,
                altitudeKm: altKm, loaded: satellite.loaded},
            notes: `${b.name} passes ${b.errDeg.toFixed(2)}° from the sightlines`
                + (sunlit === false ? ", but is in Earth's shadow (not sunlit)"
                    : sunlit ? " and is sunlit" : "") + ".",
        });
    }

    // ---- Direct global curve fits -----------------------------------------
    // These are the direct pseudo-linear batch least-squares CV/CA algorithms
    // used by the live traverse nodes. Keeping them in the battery makes the
    // live analysis and BOTBench use one implementation and one candidate
    // shape. They minimize perpendicular distance in metres, so they carry the
    // same range-conditioning and collapse warnings as the Kalman seed.
    const addDirectCurveFit = (fit, {
        key, name, subtitle, color, methodLabel, motion,
    }) => {
        if (!has(key) || !fit?.positions) return;
        const track = Float64Array.from(fit.positions);
        const metricsFull = trackMetrics(dataset, track);
        const errDeg = meanAngularError(dataset, track) * 180 / Math.PI;
        const nonPhysical = !isFinite(metricsFull.airSpeed.mean)
            || metricsFull.airSpeed.mean / KNOTS_TO_MS > 20000 || !(metricsFull.gLoad.max < 2000);
        const ranges = new Float64Array(dataset.n);
        for (let f = 0; f < dataset.n; f++) {
            ranges[f] = Math.hypot(track[f * 3] - S[f * 3],
                track[f * 3 + 1] - S[f * 3 + 1], track[f * 3 + 2] - S[f * 3 + 2]);
        }
        const sortedR = Array.from(ranges).sort((a, b) => a - b);
        const linearConditioning = assessLinearFitConditioning(dataset, {
            positions: track, model: key === "gfCA" ? "CA" : "CV", design: fit.conditioning,
        });
        const caNote = key === "gfCA"
            ? ` CA geometry: ${linearConditioning.conditioning}, rank ${linearConditioning.effectiveRank}/9.`
                + (linearConditioning.rangeConstraintsApplied
                    ? ` Soft range limits applied to ${linearConditioning.rangeConstraintsApplied} samples.` : "")
            : "";
        const collapsedNote = !linearConditioning?.collapse ? ""
            : linearConditioning.collapseReason === "near-camera-weak-geometry"
                ? " CAUTION: near-camera result under poor conditioning — "
                    + "high artifact risk; treat its range and speed as unreliable."
                : " CAUTION: this fit has collapsed onto the sensor path — its "
                    + "range and speed are artifacts, not measurements.";
        list.push({
            key, name, subtitle, color,
            track, metricsFull, errDeg, nonPhysical, linearConditioning,
            params: {
                range: sortedR[Math.floor(dataset.n / 2)], methodLabel,
                activeCount: fit.activeCount ?? null, errFloor,
            },
            notes: `A direct least-squares fit of ${motion} to all sightlines. It minimizes the `
                + "perpendicular distance from the fitted trajectory to each LOS ray. The fit has no "
                + "independent range measurement, so weak viewing geometry can make its distance "
                + "unstable or collapse the result toward the sensor. Read it as a fitting-method "
                + "comparison, not as an object hypothesis." + caNote + collapsedNote,
        });
    };
    addDirectCurveFit(constantVelocity, {
        key: "gfCV", name: "Global Fit: Constant Velocity",
        subtitle: "Least-squares constant-velocity fit", color: "#8bd17c",
        methodLabel: "Global Fit: Constant Velocity",
        motion: "one 3D position and one constant 3D velocity",
    });
    addDirectCurveFit(constantAcceleration, {
        key: "gfCA", name: "Global Fit: Constant Acceleration",
        subtitle: "Least-squares constant-acceleration fit", color: "#67b89a",
        // This is the serialized live switch-input key; the visible label uses
        // the full word "Constant Acceleration".
        methodLabel: "Global Fit: Const Acceleration",
        motion: "one 3D position, velocity, and constant acceleration",
    });

    // ---- Scene-coupled hypotheses ----------------------------------------
    // Sections 8 and 9 (astronomical catalogue searches) and the remaining
    // live method nodes need the node graph, so they live in AnalyzeTraverse.js
    // and are spliced in here, where they used to be.
    if (extraHypotheses) {
        for (const h of extraHypotheses({
            dataset, originLat, originLon, sweep, globalFrame, dateForDatasetFrame,
        })) {
            if (h) list.push(h);
        }
    }

    // The Kalman smoother as a candidate, where the live analysis's method-node
    // version sits in the order. Same shape as that version: a curve fit through
    // the sightlines, judged like the other global fits, with the CV-family
    // conditioning note and the non-physical flag a hand-set method would carry.
    if (kalmanCandidate && has("gfKalman") && kalman && kalman.positions) {
        const track = Float64Array.from(kalman.positions);
        const m = trackMetrics(dataset, track);
        const errDeg = meanAngularError(dataset, track) * 180 / Math.PI;
        const nonPhysical = !isFinite(m.airSpeed.mean)
            || m.airSpeed.mean / KNOTS_TO_MS > 20000 || !(m.gLoad.max < 2000);
        const ranges = new Float64Array(dataset.n);
        for (let f = 0; f < dataset.n; f++) {
            ranges[f] = Math.hypot(track[f * 3] - S[f * 3],
                track[f * 3 + 1] - S[f * 3 + 1], track[f * 3 + 2] - S[f * 3 + 2]);
        }
        const sortedR = Array.from(ranges).sort((a, b) => a - b);
        const linearConditioning = assessLinearFitConditioning(dataset, {positions: track});
        const collapsedNote = !linearConditioning?.collapse ? ""
            : linearConditioning.collapseReason === "near-camera-weak-geometry"
                ? " CAUTION: near-camera result under poor CV-family conditioning — "
                    + "high artifact risk; treat its range and speed as unreliable."
                : " CAUTION: this fit has collapsed onto the sensor path — its "
                    + "range and speed are artifacts, not measurements.";
        list.push({
            key: "gfKalman",
            name: "Global Fit: Kalman Smoother",
            subtitle: "Kalman-smoothed LOS fit",
            color: "#57a8c6",
            track, metricsFull: m, errDeg, nonPhysical, linearConditioning,
            // errFloor rides along as it does on the fitted candidates, so a run
            // of this candidate alone is graded on the same scene residual scale.
            params: {range: sortedR[Math.floor(dataset.n / 2)], methodLabel: "Global Fit: Kalman Smoother",
                activeCount: kalman.activeCount ?? null, errFloor},
            notes: "A constant-velocity Kalman filter run forward over the sightlines and smoothed "
                + "backward (Rauch-Tung-Striebel), seeded from the least-squares constant-velocity fit "
                + "with a range floor. It penalises acceleration rather than assuming an object, and it "
                + "is the seed the balloon and drone-control fits start from. A curve fit through the "
                + "sightlines carries no independent range information, so read it as a method "
                + "comparison, not as an object hypothesis." + collapsedNote,
        });
    }


    // ---- Curve-fit polynomial-order sweep tiles ---------------------------
    // Each fitting strategy is swept over polynomial order and every order gets
    // its own tile. The sitch's single shared "MC Polynomial Order" control
    // (mcOrder) is almost always left at its default 1 — where the curve is a
    // straight line in time, i.e. constant velocity — so without the sweep the
    // Monte Carlo tiles were near-duplicates of the constant-velocity fit and
    // the effect of order was invisible.
    //
    // Swept here rather than read off the live CNodeLOSFitMonteCarlo nodes (as
    // the other Global Fit methods are), because driving them would mean
    // mutating that shared GUI value once per order and firing its change
    // handlers. Every strategy is still reproducible — the Monte Carlo pair via
    // a fixed random seed, the alternating fit because it uses no randomness —
    // and "Use exact" installs the reviewed trajectory via applyContext below.
    //
    // READ THESE AS A METHOD DIAGNOSTIC, NOT A RANKING. A higher-order curve can
    // always hug the sightlines more closely simply because it bends more, so a
    // low residual high in the sweep is arithmetic rather than evidence about
    // the object. Measured on a real sitch, one strategy beat another on
    // residual at every order while being FURTHER from the truth track at every
    // order. What the sweep genuinely shows is how much curvature the
    // sightlines admit, and where extra order stops buying anything.
    //
    // The fits themselves run in runTraverseAnalysis (far too slow to do
    // synchronously here — see sweepPolynomialOrders); this only turns the
    // finished results into tiles.
    {
        const mcTrials = mcSweep?.numTrials;
        for (const {variant, order, result: res} of (mcSweep?.results ?? [])) {
            if (!variant || !has(`${variant.key}:${order}`)) continue;
            {
                const track = Float64Array.from(res.positions);
                const m = trackMetrics(dataset, track);
                const errDeg = meanAngularError(dataset, track) * 180 / Math.PI;
                const nonPhysical = !isFinite(m.airSpeed.mean)
                    || m.airSpeed.mean / KNOTS_TO_MS > 20000 || !(m.gLoad.max < 2000);
                const ranges = new Float64Array(dataset.n);
                for (let f = 0; f < dataset.n; f++) {
                    ranges[f] = Math.hypot(track[f * 3] - S[f * 3],
                        track[f * 3 + 1] - S[f * 3 + 1], track[f * 3 + 2] - S[f * 3 + 2]);
                }
                const sortedR = Array.from(ranges).sort((a, b) => a - b);
                // CV-family conditioning: the MC pair samples only near the
                // CV seed and the alternating fit seeds from it, so all three
                // inherit the linear family's range degeneracy. The caution
                // sentence is rank-neutral (notes only).
                const sweepConditioning = assessLinearFitConditioning(dataset, {positions: track});
                const sweepCollapseNote = !sweepConditioning.collapse ? ""
                    : sweepConditioning.collapseReason === "near-camera-weak-geometry"
                        ? " CAUTION: near-camera result under poor CV-family "
                            + "conditioning — high artifact risk; treat its range "
                            + "and speed as unreliable."
                        : " CAUTION: this fit has collapsed onto the sensor path — "
                            + "its range and speed are artifacts, not measurements.";
                list.push({
                    key: variant.key,
                    linearConditioning: sweepConditioning,
                    name: `${variant.name} (order ${order})`,
                    subtitle: `${ORDER_NAMES[order] ?? ("order " + order)} — ${variant.flavour}`
                        + (variant.key === "gfPolyALS" ? "" : ", fixed seed"),
                    color: variant.color,
                    track, metricsFull: m, errDeg, nonPhysical,
                    params: {
                        range: sortedR[Math.floor(dataset.n / 2)],
                        mcOrder: order,
                        // The alternating fit doesn't sample, so the trial count
                        // and LOS-uncertainty settings don't apply to it.
                        ...(variant.key === "gfPolyALS" ? {} : {
                            mcTrials,
                            mcLOSUncertaintyDeg: mcSweep?.losUncertaintyDeg,
                        }),
                    },
                    notes: (variant.key === "gfPolyALS"
                        ? `A curve of degree ${order} (${ORDER_NAMES[order] ?? "higher order"}) fitted to `
                            + "the sightlines by repeated best-fit: guess how far away the object was on each "
                            + "sightline, draw the best curve through those points, slide each point along its "
                            + "own sightline to sit nearest that curve, and repeat. No random guessing, so it "
                            + "gives the same answer every time. Its distances are free to move well away from "
                            + "the constant-velocity starting guess, unlike the Monte Carlo fits."
                        : `Monte-Carlo curve fit of degree ${order} `
                            + `(${ORDER_NAMES[order] ?? "higher order"}) to the sightlines, `
                            + `${mcTrials ?? 500} random trials at a fixed seed. Its distances are only `
                            + "ever sampled within 0.9x to 1.1x of the constant-velocity fit"
                            + (Number.isFinite(mcSweep?.seedMedian)
                                ? ` (median ${(mcSweep.seedMedian / METERS_PER_NM).toFixed(2)} NM)`
                                : "")
                            + ", so it cannot propose a much nearer or further object than that fit "
                            + "already found.")
                        + " "
                        + (order === 1
                            ? "Degree 1 is a straight line in time — a constant-speed, constant-direction path — "
                                + "so this tile should closely match the constant-velocity fit."
                            : "A higher degree can always hug the sightlines more closely, simply because it has "
                                + "more freedom to bend, so a lower error here is NOT by itself proof of a better "
                                + "answer — in testing, higher degrees sometimes matched the sightlines better "
                                + "while drifting further from the real path. Compare against the lower degrees: "
                                + "a large improvement suggests the sightlines genuinely require a curved path, a "
                                + "small one suggests the extra freedom is just absorbing noise. Note also that a "
                                + `degree-${order} curve can only change direction about ${Math.max(1, Math.floor(order / 2))} `
                                + "time(s) across the whole clip.")
                        + " Shown as a fitting-method diagnostic, not an independent object hypothesis."
                        + sweepCollapseNote,
                });
            }
        }
    }

    for (const [id, result] of Object.entries(monteCarlo ?? {})) {
        if (!has(id) || !result?.positions) continue;
        const track = Float64Array.from(result.positions);
        const metricsFull = trackMetrics(dataset, track);
        const p = result.params;
        const range = Math.hypot(track[0] - S[0], track[1] - S[1], track[2] - S[2]);
        list.push({
            key: id, name: monteCarloName(id), color: "#b79be0",
            subtitle: `${p.numTrials.toLocaleString("en-US")} blind-range trials · order ${p.order} · ${p.losUncertaintyDeg}°`,
            track, metricsFull, errDeg: meanAngularError(dataset, track) * 180 / Math.PI,
            nonPhysical: !Number.isFinite(metricsFull.airSpeed.mean)
                || metricsFull.airSpeed.mean / KNOTS_TO_MS > 20000 || !(metricsFull.gLoad.max < 2000),
            linearConditioning: assessLinearFitConditioning(dataset, {positions: track}),
            params: {range, mcPreset: id, polynomialOrder: p.order, mcTrials: p.numTrials,
                mcLOSUncertaintyDeg: p.losUncertaintyDeg, seed: p.seed,
                maxDistance: p.maxDistance, backend: p.backend},
            notes: `Samples ${p.numTrials.toLocaleString("en-US")} polynomial paths using random points along the sightlines, `
                + `with ${p.losUncertaintyDeg}° angular perturbations. Ranges are sampled from zero to `
                + `${(p.maxDistance / METERS_PER_NM).toFixed(2)} NM, limited further by each observation's MaxRange when supplied. `
                + "The path with the smallest mean angular error is retained. The GPU searches the trials and the best candidates "
                + "are checked in double precision. Sampling is independent of the range anchor and the constant-velocity fit. "
                + "This is a fitting-method comparison, not an object identification or a confidence interval. "
                + "The range limits constrain sampled points; the fitted path can extend beyond them.",
        });
    }

    // Ground Vehicle — where the sightlines meet a curved constant-elevation shell at the
    // local terrain height. A moving ground point, distinct from the stationary
    // Ground Object. Offered when the analysis is constrained to on-ground
    // solutions; only meaningful if most sightlines actually reach the ground.
    if (has("groundVehicle") && groundMode === "On the ground" && localGroundZ) {
        const groundZ = localGroundZ(dataset, originLat, originLon);
        const gv = fitGroundVehicle(dataset, groundZ);
        if (gv.fracValid >= 0.98) {
            const track = gv.track;
            list.push({
                key: "groundVehicle",
                name: "Ground Vehicle",
                subtitle: "A vehicle moving on the surface",
                color: "#9c7a4a",
                track,
                metricsFull: trackMetrics(groundMetricDataset, track),
                errDeg: meanAngularError(dataset, track) * 180 / Math.PI,
                params: {groundZ, fracValid: gv.fracValid, errFloor, motionFrame: "ground"},
                notes: "The moving point where each sightline meets the ground. A high implied speed means "
                    + "no ordinary ground vehicle can be the object.",
            });
        } else {
            list.push({
                key: "groundVehicle",
                name: "Ground Vehicle",
                subtitle: "A vehicle moving on the surface",
                color: "#9c7a4a",
                track: null, metricsFull: null, errDeg: NaN,
                params: {fracValid: gv.fracValid},
                notes: `Only ${(100 * gv.fracValid).toFixed(0)}% of sightlines reach the ground surface. `
                    + "A track made by holding the last intersection through invalid frames would be artificial, "
                    + "so this candidate is rejected.",
            });
        }
    }

    // Ground-contact / underground flagging. In EVERY mode, reject candidates
    // that pass underground (never a valid solution). In a constrained mode,
    // additionally flag candidates that don't meet the requested ground
    // contact. Only near-field physical tracks are tested — not points at
    // infinity, astronomical bodies, or satellite identifications.
    {
        const mode = groundMode;
        const frames = trackGroundFrames(dataset);
        for (const h of list) {
            if (!h.track || h.atInfinity || h.identity) continue;
            if (h.params && (h.params.object !== undefined || h.params.satellite !== undefined)) continue;
            const stats = trackGroundStats(h.track, frames, originLat, originLon, signedAGL);
            if (!stats) continue;
            h.groundStats = stats;
            // Even ground-native solvers use an idealized curved shell sampled
            // from one terrain point. Validate them against the actual terrain;
            // otherwise a shell can pass through a ridge and still be promoted.
            if (stats.minAGL < -UNDERGROUND_TOL && stats.fracBelow >= UNDERGROUND_MIN_FRACTION) {
                h.underground = {depth: -stats.minAGL, frac: stats.fracBelow};
                // The tile draws the LOCAL terrain under this track, so the
                // burial is visible even where sloped ground sits above the
                // flat area-minimum plane.
                h.groundTrace = stats.trace;
            }
            const violation = groundContactViolation(stats, mode);
            if (violation) h.groundMismatch = {mode, reason: violation};
        }
    }

    // Metadata needed to install the exact reviewed ENU trajectory into the
    // live scene without re-running a different solver.
    for (const h of list) {
        if (h.track) {
            h.applyContext = {
                originLat,
                originLon,
                frame0: dataset.frame0 ?? 0,
            };
        }
    }
    // Keep the base key for object-class aggregation, with wind mode as the
    // candidate identity. Each variant is rebuilt through these same checks.
    for (const h of list) {
        const mode = windModes[h.key];
        if (!mode) continue;
        h.windMode = mode;
        h.windEvidenceRole = mode === "fitted" ? "free" : "externally-conditioned";
        h.name += h.params.unconstrained ? " (wind undetermined)"
            : mode === "corrected" ? " (supplied wind + correction)" : ` (${mode} wind)`;
        if (h.params.unconstrained) {
            h.params.motionFrame = "ground";
            h.windIdentifiability = "Wind is not determined by this method; ground motion is shown.";
        }
        if (h.track) {
            const altitude = (f) => h.track[f * 3 + 2]
                + (h.track[f * 3] ** 2 + h.track[f * 3 + 1] ** 2) / (2 * EARTH_RADIUS_M);
            // The midpoint can fall halfway between two frames. Interpolate
            // the sampled inputs there and evaluate the polynomial at that time.
            h.windSamples = [first, (first + last) / 2, last].map(f => {
                const lo = Math.floor(f), hi = Math.ceil(f);
                if (mode !== "fitted") {
                    const component = k => (dataset.W[lo * 3 + k] + dataset.W[hi * 3 + k]) * dataset.fps / 2;
                    return {u: component(0) + (h.params.windCorrectionE ?? 0),
                        v: component(1) + (h.params.windCorrectionN ?? 0)};
                }
                return solvedHorizontalWindAt(h.params, {modelKind: h.key,
                    normalizedTime: (f - first) / Math.max(1, dataset.n - 1),
                    altitudeM: (altitude(lo) + altitude(hi)) / 2, referenceAltitudeM: altitude(first)});
            });
        }
        h.params.windPolicy = h.params.unconstrained ? "wind is not determined; ground motion is shown"
            : mode === "corrected" ? "supplied series plus a constant correction penalized by the stated uncertainty"
            : mode === "supplied"
            ? "supplied wind held fixed throughout the fit; an input assumption, not independent wind evidence"
            : "wind fitted as model parameters without consuming the supplied wind";
        if (mode === "fitted" && ["constAir", "constAlt", "plausible", "saddle"].includes(h.key)) {
            const pins = ["windE", "windN"].filter(k => Math.abs(h.params[k]) >= SIGHTLINE_WIND_LIMIT - 1e-6);
            if (pins.length) {
                h.windSearchBounds = pins.map(k => `${k} (wind search edge)`);
                h.searchBounds = [...(h.searchBounds ?? []), ...h.windSearchBounds];
                h.params.boundaryLimited = true;
            }
        }
        // Wind search limits describe the environment search, not vehicle capability.
        const windPins = (h.boundPinned ?? []).filter(pin => /wind|shear/i.test(pin));
        if (windPins.length) {
            h.windSearchBounds = [...(h.windSearchBounds ?? []), ...windPins];
            h.searchBounds = [...(h.searchBounds ?? []), ...windPins];
            h.boundPinned = h.boundPinned.filter(pin => !windPins.includes(pin));
            h.params.boundaryLimited = true;
        }
        if (h.params.unconstrained) h.windSamples = null;
        h.notes += mode === "supplied"
            ? " The supplied per-frame wind is held fixed, including calm if configured."
            : " Wind is fitted within the model's wind bounds and priors.";
    }
    for (const variant of windFits) {
        if (!has(variant.key)) continue;
        const candidates = buildHypotheses({...arguments[0],
            ...variant.overrides,
            [variant.field]: variant.fit,
            dataset: variant.dataset ?? dataset,
            include: new Set([variant.key]), extraHypotheses: null,
            windFits: [], windModes: {[variant.key]: variant.mode},
        });
        const index = list.findIndex(h => h.key === variant.key);
        list.splice(index < 0 ? list.length : index + 1, 0, ...candidates);
    }
    return list;
}
