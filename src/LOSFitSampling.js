// Optimizer observations are selected in seconds, independently of source fps.
// Explicit frame strides remain available for reproducibility and diagnostics.
export const LOS_FIT_SAMPLE_INTERVAL_SEC = 0.5;

// Both the live node (count, times, excluded) and the analysis gallery
// (n, fps, unobserved) start physics at the first measured ray. Interior
// gaps consume time even though they do not contribute residuals.
export function physicsObservationWindow({count, times, excluded, n = count, fps, unobserved}) {
    const hidden = f => unobserved?.[f] || excluded?.has(f);
    let first = 0, last = n - 1;
    while (first < n && hidden(first)) first++;
    if (first >= n) return {first: 0, last: 0, durationSec: 0};
    while (last > first && hidden(last)) last--;
    const durationSec = times ? times[last] - times[first] : (last - first) / fps;
    return {first, last, durationSec};
}

export function losFitCostFrames({count, times = null, fps = null}, excluded = new Set(),
    {sampleIntervalSec = 0, sampleStride = null} = {}) {
    const active = [];
    for (let f = 0; f < count; f++) if (!excluded.has(f)) active.push(f);
    const at = f => times ? times[f] - times[active[0]] : (f - active[0]) / fps;
    const frames = [];
    if (sampleStride !== null) {
        if (!Number.isFinite(sampleStride) || sampleStride < 1) throw new Error("Invalid fit sample stride");
        for (let k = 0; k < active.length; k += Math.floor(sampleStride)) frames.push(active[k]);
    } else {
        if (!Number.isFinite(sampleIntervalSec) || sampleIntervalSec < 0) throw new Error("Invalid fit sample interval");
        // First measured sample at or after each interval. At sparse cadences
        // every sample qualifies; no interpolation invents extra observations.
        for (const f of active) {
            if (!frames.length || at(f) - at(frames[frames.length - 1]) >= sampleIntervalSec - 1e-6) frames.push(f);
        }
    }
    const last = active[active.length - 1];
    if (active.length && frames[frames.length - 1] !== last) frames.push(last);
    let maxGapSec = 0;
    for (let i = 1; i < frames.length; i++) maxGapSec = Math.max(maxGapSec, at(frames[i]) - at(frames[i - 1]));
    return {frames, sampling: {
        policy: sampleStride !== null ? "frame-stride" : sampleIntervalSec > 0 ? "time-interval" : "all-active",
        sampleIntervalSec: sampleStride !== null ? null : sampleIntervalSec,
        sampleStride: sampleStride !== null ? Math.floor(sampleStride) : null,
        activeCount: active.length, objectiveCount: frames.length, maxGapSec, frameIndices: frames,
    }};
}

// A missing bearing suppresses the measurement, not the motion. Keep the
// ordinary strided steps on observed stretches. Across a gap, propagate the
// heading, curvature and supplied wind at replay cadence. Call once per
// search, using the same list for CPU and GPU. costFrames stays unchanged.
export function aircraftIntegrationFrames({unobserved}, costFrames) {
    if (!unobserved || costFrames.length < 2) return costFrames;
    const frames = [costFrames[0]];
    for (let i = 1; i < costFrames.length; i++) {
        const end = costFrames[i];
        for (let f = costFrames[i - 1] + 1; f < end; f++) {
            if (unobserved[f]) frames.push(f);
        }
        frames.push(end);
    }
    return frames;
}
