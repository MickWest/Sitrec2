// Review recorded samples on their original clock. Never use the reference
// position to estimate orientation or fill in missing pointing measurements.
import {Vector3} from "three";
import {RLLAToECEF} from "../LLA-ECEF-ENU";
import {MISB as M} from "../MISBFields";
import {enuBasisAt} from "../TrackExportMath";
import {misbSensorMatrix} from "../MISBSightline";

const finite = Number.isFinite;
const degrees = 180 / Math.PI;

function position(lat, lon, hae, msl, undulation) {
    if ((lat === 0 && lon === 0) || !finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const alt = finite(hae) ? hae : finite(msl) ? msl + undulation(lat, lon) : null;
    return finite(alt) ? RLLAToECEF(lat / degrees, lon / degrees, alt) : null;
}

function direction(origin, point) {
    if (!origin || !point) return null;
    const delta = point.clone().sub(origin);
    return delta.lengthSq() > 1e-6 ? delta.normalize() : null;
}

function localAxes(lat, lon) {
    const {east, north, up} = enuBasisAt(lat, lon);
    return {east: new Vector3().copy(east), north: new Vector3().copy(north), up: new Vector3().copy(up)};
}

function attitude(origin, row, local) {
    const angles = {
        platformHeading: row[M.PlatformHeadingAngle],
        platformPitch: row[M.PlatformPitchAngleFull] ?? row[M.PlatformPitchAngle],
        platformRoll: row[M.PlatformRollAngleFull] ?? row[M.PlatformRollAngle],
        sensorAz: row[M.SensorRelativeAzimuthAngle],
        sensorEl: row[M.SensorRelativeElevationAngle],
        sensorRoll: row[M.SensorRelativeRollAngle] ?? 0,
    };
    if (!origin || !Object.values(angles).every(finite)) return null;
    const matrix = misbSensorMatrix(origin, angles, local);
    const column = i => new Vector3().setFromMatrixColumn(matrix, i).normalize();
    return {right: column(0), up: column(1), forward: column(2)};
}

function centerBasis(up, forward) {
    if (!forward) return null;
    // A ground point gives no image roll. At nadir even the local
    // horizon cannot define image right. Retain angular separation only.
    const right = forward.clone().cross(up);
    if (right.lengthSq() < 1e-12) return {forward};
    right.normalize();
    return {forward, right, up: right.clone().cross(forward)};
}

function fov(value) {
    return finite(value) && value > 0 && value < 180 ? value : null;
}

// Image fractions are relative to the optical center. +x right, +y down.
// Keep off-frame coordinates for export. Behind-camera rays have no pixel.
export function projectDirection(basis, ray, h, v) {
    if (!basis || !ray) return null;
    const offset = basis.forward.angleTo(ray) * degrees;
    const z = basis.forward.dot(ray);
    if (z <= 0) return {offset, inside: false};
    if (!basis.right || !fov(h) || !fov(v)) return {offset};
    const x = ray.dot(basis.right) / (2 * z * Math.tan(h / (2 * degrees)));
    const y = -ray.dot(basis.up) / (2 * z * Math.tan(v / (2 * degrees)));
    return {offset, x, y, inside: Math.max(Math.abs(x), Math.abs(y)) <= 0.5};
}

export function reviewRecords(rows, undulation, truthRows = []) {
    const truth = new Map(truthRows.map(row => [row[M.UnixTimeStamp], row]));
    const samples = [];
    let reversed = 0;
    let skipped = 0;
    for (const [index, row] of rows.entries()) {
        const t = row?.[M.UnixTimeStamp];
        if (!finite(t) || t <= 0 || !Number.isSafeInteger(t)) {
            skipped++;
            continue;
        }
        if (samples.length && samples.at(-1).t >= t) reversed++;
        const origin = position(row[M.SensorLatitude], row[M.SensorLongitude],
            row[M.SensorEllipsoidHeight], row[M.SensorTrueAltitude], undulation);
        const ground = position(row[M.FrameCenterLatitude], row[M.FrameCenterLongitude],
            row[M.FrameCenterHeightAboveEllipsoid], row[M.FrameCenterElevation], undulation);
        const key = truth.get(t);
        const reference = key ? position(key[M.SensorLatitude], key[M.SensorLongitude],
            key[M.SensorEllipsoidHeight], key[M.SensorTrueAltitude], undulation)
            : position(row[M.TargetLocationLatitude], row[M.TargetLocationLongitude],
                null, row[M.TargetLocationElevation], undulation);
        const kind = key || /^BotBench synthetic\b/i.test(row[M.MissionID]) ? "Truth" : "Target";
        const local = origin && localAxes(row[M.SensorLatitude], row[M.SensorLongitude]);
        const angles = attitude(origin, row, local);
        const center = centerBasis(local?.up, direction(origin, ground));
        const ray = direction(origin, reference);
        const h = fov(row[M.SensorHorizontalFieldofView]);
        const v = fov(row[M.SensorVerticalFieldofView]);
        const measure = basis => basis && ({
            ...basis,
            ref: projectDirection(basis, ray, h, v),
        });
        samples.push({
            t, index, local, origin, reference, pts: rows.pesPTSus?.[index], h, v, kind,
            assumedRoll: !!angles && row[M.SensorRelativeRollAngle] == null,
            angles: measure(angles), center: measure(center),
            gap: projectDirection(angles, center?.forward, h, v),
        });
    }
    if (!samples.length) throw new Error("No valid MISB UTC timestamps");
    if (reversed) samples.sort((a, b) => a.t - b.t);
    const steps = samples.slice(1).map((s, i) => s.t - samples[i].t).filter(dt => dt > 0);
    steps.sort((a, b) => a - b);
    const step = steps[Math.floor(steps.length / 2)] || 33333;
    return {samples, step, skipped, reversed, start: samples[0].t, end: samples.at(-1).t};
}

export function nearestIndex(items, t, field = "t") {
    let lo = 0, hi = items.length - 1;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (items[mid][field] < t) lo = mid + 1;
        else hi = mid;
    }
    return lo && t - items[lo - 1][field] < items[lo][field] - t ? lo - 1 : lo;
}

export function sampleAt(clip, t) {
    if (t < clip.start || t > clip.end) return null;
    const s = clip.samples[nearestIndex(clip.samples, t)];
    return Math.abs(s.t - t) <= clip.step * 1.5 ? s : null;
}

export function summarize(clip, mode) {
    let previous;
    const stats = {angles: 0, center: 0, missing: 0, inside: 0, tested: 0, assumptions: 0};
    for (const s of clip.samples) {
        const useAngles = mode === "angles" || (mode === "auto" && s.angles);
        const solution = useAngles ? s.angles : s.center;
        s.source = solution ? useAngles ? "angles" : "center" : "missing";
        stats[s.source]++;
        if (s.source === "center" || (s.source === "angles" && s.assumedRoll)) stats.assumptions++;
        s.axis = bearing(s.local, solution?.forward);
        s.ref = solution?.ref;
        s.offset = s.ref?.offset;
        s.disagreement = s.gap?.offset;
        if (s.ref?.inside != null) {
            stats.tested++;
            if (s.ref.inside) stats.inside++;
        }
        const dt = previous && s.t - previous.t;
        s.rate = dt > 0 && dt <= 3 * clip.step && solution && previous.source === s.source
            ? solution.forward.angleTo(previous[s.source].forward) * degrees * 1e6 / dt : null;
        previous = s;
    }
    for (const field of ["offset", "disagreement", "rate", "v"]) {
        const sorted = clip.samples.filter(s => finite(s[field])).sort((a, b) => a[field] - b[field]);
        stats[field] = {n: sorted.length, peak: sorted.at(-1),
            median: sorted[Math.floor(sorted.length / 2)]?.[field],
            p95: sorted[Math.ceil(sorted.length * 0.95) - 1]?.[field]};
    }
    return stats;
}

// Group consecutive out-of-frame samples. A gap, a change of source or an
// unknown projection ends a run and cannot be counted as continued absence.
export function reviewEvents(clip, reveal) {
    const events = [];
    let run;
    let previous;
    for (const s of clip.samples) {
        const gap = previous && s.t - previous.t > 3 * clip.step;
        if (gap) events.push({type: "Time gap", first: previous, last: s});
        const type = s.source === "missing" ? "No pointing"
            : reveal && s.ref?.inside === false ? "Outside frame" : null;
        if (type && !gap && run?.type === type && run.last.source === s.source) {
            run.last = s;
        } else {
            run = type ? {type, first: s, last: s} : null;
            if (run) events.push(run);
        }
        if (s.mark) events.push({type: "Observation", first: s, last: s});
        previous = s;
    }
    return events;
}

// A mark locates a direction, never a distance. This is the inverse of
// projectDirection, including the downward sign of screen Y.
export function imageDirection(basis, p, h, v) {
    if (!basis?.right || !p || !fov(h) || !fov(v)) return null;
    return basis.forward.clone()
        .addScaledVector(basis.right, 2 * p.x * Math.tan(h / (2 * degrees)))
        .addScaledVector(basis.up, -2 * p.y * Math.tan(v / (2 * degrees))).normalize();
}

function bearing(local, direction) {
    if (!local || !direction) return null;
    const e = direction.dot(local.east);
    const n = direction.dot(local.north);
    const horizontal = Math.hypot(e, n);
    return {
        az: horizontal < 1e-10 ? null : (360 + degrees * Math.atan2(e, n)) % 360,
        el: degrees * Math.atan2(direction.dot(local.up), horizontal),
    };
}

export function markError(s) {
    const p = s.observation;
    if (!p || !finite(s.ref?.x)) return null;
    return Math.hypot((p.x - s.ref.x) * p.width, (p.y - s.ref.y) * p.height);
}

// Interpolate in image space, using elapsed time, only between user clicks.
// Missing frames, switches in pointing source and changes in raster size
// split a segment. No extrapolation and no reference enters the estimate.
export function updateObservations(clip, maxGapSeconds) {
    let prev = null;
    const samples = clip.samples;
    for (const [i, s] of samples.entries()) {
        s.observation = clip.ignoreMarks ? s.balloon : s.mark ?? s.balloon;
        if (!s.frame || (i && (s.t - samples[i - 1].t > 3 * clip.step ||
            s.source !== samples[i - 1].source || s.t <= samples[i - 1].t))) prev = null;
        if (!s.mark || clip.ignoreMarks) continue;
        const a = prev == null ? null : samples[prev];
        if (a && s.t - a.t <= maxGapSeconds * 1e6 && a.mark.width === s.mark.width && a.mark.height === s.mark.height) {
            for (let j = prev + 1; j < i; j++) {
                const f = (samples[j].t - a.t) / (s.t - a.t);
                if (samples[j].balloon) continue;
                samples[j].observation = {...a.mark, x: a.mark.x + f * (s.mark.x - a.mark.x),
                    y: a.mark.y + f * (s.mark.y - a.mark.y)};
            }
        }
        prev = i;
    }
    let marks = 0, automatic = 0;
    let interpolated = 0;
    let errorSum = 0;
    let compared = 0;
    let worst;
    for (const s of samples) {
        const basis = s[s.source];
        const ray = imageDirection(basis, s.observation, s.h, s.v);
        s.observedBearing = bearing(s.local, ray);
        s.observedOffset = ray ? basis.forward.angleTo(ray) * degrees : null;
        s.error = markError(s);
        if (!s.observation) continue;
        if (s.mark && !clip.ignoreMarks) marks++;
        else if (s.balloon) automatic++;
        else interpolated++;
        if (finite(s.error)) {
            errorSum += s.error ** 2;
            compared++;
            if (!worst || s.error > worst.error) worst = s;
        }
    }
    clip.observations = {marks, automatic, interpolated, compared, worst, rms: compared ? Math.sqrt(errorSum / compared) : null};
    for (const field of ["error", "observedOffset"]) {
        let peak;
        for (const s of samples) if (finite(s[field]) && (!peak || s[field] > peak[field])) peak = s;
        clip.stats[field] = {peak};
    }
}

// Longest interval with the maximum number of overlapping clip spans.
// This is a navigation aid. Individual sample gaps are still blank.
export function bestOverlap(clips) {
    const changes = new Map();
    for (const c of clips) {
        for (const [t, delta] of [[c.start, 1], [c.end, -1]]) changes.set(t, (changes.get(t) || 0) + delta);
    }
    let best = null;
    let count = 0;
    let start;
    for (const [t, delta] of [...changes].sort((a, b) => a[0] - b[0])) {
        if (count >= 2 && (count > (best?.count ?? 0) || (count === best.count && t - start > best.end - best.start))) {
            best = {start, end: t, count};
        }
        count += delta;
        start = t;
    }
    return best;
}
