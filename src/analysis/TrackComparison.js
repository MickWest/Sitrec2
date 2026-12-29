import {positionAt} from "../TrackPositionSample";

// Intervals on one side may be disjoint. Never silently choose between
// conflicting positions or draw a connector between different sources.
function sample(nodes, frame, output) {
    let source = 0;
    for (let i = 0; i < nodes.length; i++) {
        const p = positionAt(nodes[i], frame);
        if (!p) continue;
        if (source) return -1;
        source = i + 1;
        const start = frame * 3;
        output[start] = p.x;
        output[start + 1] = p.y;
        output[start + 2] = p.z;
    }
    return source;
}

function side(frames) {
    return {xyz: new Float64Array(3 * frames), source: new Int32Array(frames)};
}

export async function compareTracks(left, right, frames, upAt, signal, progress) {
    const a = side(frames), b = side(frames);
    const metrics = {};
    for (const key of ["distance", "horizontal", "vertical"]) {
        metrics[key] = {values: new Float64Array(frames).fill(NaN), sum: 0, max: -1, min: -1};
    }
    let count = 0, ambiguous = 0;
    const runs = [];
    function record(metric, f, value) {
        const {values} = metric;
        values[f] = value;
        metric.sum += value * value;
        if (metric.max < 0 || value > values[metric.max]) metric.max = f;
        if (metric.min < 0 || value < values[metric.min]) metric.min = f;
    }
    let last = performance.now();
    for (let f = 0; f < frames; f++) {
        if (f % 512 === 0 && performance.now() - last > 20) {
            progress?.(f / frames);
            await new Promise(resolve => setTimeout(resolve, 0));
            last = performance.now();
        }
        signal?.throwIfAborted();
        a.source[f] = sample(left, f, a.xyz);
        b.source[f] = sample(right, f, b.xyz);
        if (a.source[f] < 0 || b.source[f] < 0) ambiguous++;
        if (a.source[f] <= 0 || b.source[f] <= 0) continue;
        const i = f * 3;
        const dx = a.xyz[i] - b.xyz[i], dy = a.xyz[i+1] - b.xyz[i+1], dz = a.xyz[i+2] - b.xyz[i+2];
        // Resolve the displacement in B's local tangent frame.
        const up = upAt(b.xyz[i], b.xyz[i+1], b.xyz[i+2]);
        const vertical = dx * up.x + dy * up.y + dz * up.z;
        record(metrics.distance, f, Math.hypot(dx, dy, dz));
        record(metrics.vertical, f, Math.abs(vertical));
        record(metrics.horizontal, f, Math.hypot(dx - up.x * vertical, dy - up.y * vertical, dz - up.z * vertical));
        count++;
        if (runs.at(-1)?.end === f - 1 && a.source[f] === a.source[f-1] && b.source[f] === b.source[f-1]) {
            runs.at(-1).end = f;
        } else {
            runs.push({start: f, end: f});
        }
    }
    for (const m of Object.values(metrics)) m.rms = count ? Math.sqrt(m.sum / count) : null;
    return {frames, count, ambiguous, metrics, runs, a, b};
}

export function comparisonCSV(result, timeAt) {
    const {distance, horizontal, vertical} = result.metrics;
    const lines = ["frame,utc,track_a_interval,track_b_interval,distance_m,horizontal_m,vertical_m"];
    for (const {start, end} of result.runs) {
        for (let f = start; f <= end; f++) {
            lines.push([f, timeAt(f), result.a.source[f], result.b.source[f],
                distance.values[f], horizontal.values[f], vertical.values[f]].join(","));
        }
    }
    return lines.join("\n");
}
