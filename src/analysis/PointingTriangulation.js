import {Vector3} from "three";
import {intersectRays} from "../CameraPointFit";
import {ECEFToLLAVD} from "../LLA-ECEF-ENU";
import {imageDirection} from "./PointingReview";

// Each group uses at most one measurement per stream. Keep real UTC even
// when the review is displaying elapsed times. Never reuse a frame.
export function overlapGroups(clips) {
    const pending = [];
    for (const clip of clips) {
        if (!clip.video || !clip.hasPTS) continue;
        const seen = new Set();
        for (const s of clip.samples) {
            if (!s.frame || !s.origin || !s[s.source]?.right || !s.h || !s.v || seen.has(s.frame.i)) continue;
            seen.add(s.frame.i);
            pending.push({clip, s});
        }
    }
    pending.sort((a, b) => a.s.t - b.s.t);
    const groups = [];
    for (let i = 0; i < pending.length;) {
        const group = [pending[i++]];
        const first = group[0];
        let step = first.clip.step;
        while (i < pending.length) {
            const {clip, s} = pending[i];
            const tolerance = Math.min(20000, 0.5 * Math.min(step, clip.step));
            if (s.t - first.s.t > tolerance || group.some(g => g.clip === clip)) break;
            group.push(pending[i++]);
            step = Math.min(step, clip.step);
        }
        if (group.length > 1) groups.push(group);
    }
    return groups;
}

// Only calibrated origins and measured image rays cross this boundary.
// Neither target coordinates nor reported range contribute to the fit.
export function fitRays(rays) {
    if (rays.length < 2) return null;
    // A fix needs two independent views. The slower camera in the fastest
    // usable pair sets the expected interval between fixes. Keep the original
    // UTC order and use every contributing ray in the intersection.
    const byStep = [...rays].sort((a, b) => a.step - b.step);
    const second = byStep.find((a, i) => byStep.slice(0, i).some(b =>
        a.origin.distanceTo(b.origin) > 1 && Math.abs(a.dir.dot(b.dir)) < Math.cos(Math.PI / 180)));
    if (!second) return null;
    const xyz = intersectRays(rays.map(r => r.origin.toArray()), rays.map(r => r.dir.toArray()));
    if (!xyz?.every(Number.isFinite)) return null;
    const point = new Vector3(...xyz);
    let miss = 0;
    for (const {origin, dir, tolerance} of rays) {
        const delta = point.clone().sub(origin);
        const depth = delta.dot(dir);
        if (depth <= 0) return null;
        const distance = delta.cross(dir).length();
        // Allow for altitude quantization as well as a small image mismatch.
        if (distance > 0.5 + depth * tolerance) return null;
        miss = Math.max(miss, distance);
    }
    return {point, miss, step: second.step};
}

export function reconstruct(groups, undulation) {
    const segments = [];
    let run = [];
    for (const group of groups) {
        const rays = [];
        for (const {s, clip} of group) {
            const observation = clip.ignoreMarks ? s.balloon : s.mark ?? s.balloon;
            const dir = imageDirection(s[s.source], observation, s.h, s.v);
            if (!dir || rays.some(r => r.origin.distanceTo(s.origin) < 1)) continue;
            rays.push({origin: s.origin, dir, t: s.t, step: clip.step,
                tolerance: Math.tan(Math.min(s.h, s.v) * Math.PI / 180 * 0.02)});
        }
        const fit = fitRays(rays);
        if (!fit) continue;
        const {point, miss, step} = fit;
        const t = rays[0].t;
        const prev = run.at(-1);
        if (prev && t <= prev.t) continue;
        if (prev && t - prev.t > 1.6 * Math.max(step, prev.step)) run = [];
        const {x: lat, y: lon, z} = ECEFToLLAVD(point);
        const alt = z - undulation(lat, lon);
        if (![lat, lon, alt].every(Number.isFinite)) continue;
        run.push({t, step, lat, lon, alt, point, miss, count: rays.length});
        if (run.length === 2) segments.push(run);
    }
    return segments;
}

// Compare only after all segments have been constructed. One reference per
// UTC instant avoids counting the same truth position once per camera.
export function compareReconstruction(segments, clips) {
    if (!segments.length) return null;
    const references = new Map();
    const conflicts = new Set();
    for (const clip of clips) {
        for (const s of clip.samples) {
            if (!s.reference) continue;
            const previous = references.get(s.t);
            if (!previous || (previous.kind !== "Truth" && s.kind === "Truth")) {
                references.set(s.t, s);
                conflicts.delete(s.t);
            } else if (s.kind === previous.kind && !s.reference.equals(previous.reference)) {
                conflicts.add(s.t);
            }
        }
    }
    let n = 0, squared = 0, truth = true, total = 0;
    for (const run of segments) for (const {point, t} of run) {
        total++;
        const s = references.get(t);
        if (!s || conflicts.has(t)) continue;
        truth &&= s.kind === "Truth";
        squared += point.distanceToSquared(s.reference);
        n++;
    }
    if (!n) return null;
    const result = {n, rms: Math.sqrt(squared / n), label: truth ? "Truth" : "Reference"};
    // Only offer a one-click import for one continuous, unambiguous reference
    // series. Don't stitch unrelated references together across a gap.
    if (n === total) {
        const first = segments[0][0].t, last = segments.at(-1).at(-1).t;
        const kind = truth ? "Truth" : "Target";
        for (const clip of clips) {
            if (clip.start > first || clip.end < last) continue;
            const samples = clip.samples.filter(s => s.t >= first && s.t <= last && s.reference && s.kind === kind);
            if (samples[0]?.t !== first || samples.at(-1).t !== last) continue;
            if (samples.some(s => conflicts.has(s.t) || references.get(s.t).kind !== kind)) continue;
            if (samples.some((s, i) => i && (s.t <= samples[i-1].t || s.t - samples[i-1].t > 1.6 * clip.step))) continue;
            const times = new Set(samples.map(s => s.t));
            if (!segments.every(run => run.every(p => times.has(p.t)))) continue;
            result.samples = samples;
            break;
        }
    }
    return result;
}
