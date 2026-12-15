import {MISB} from "../MISBFields";
import {ExpandMISBKeyframes} from "../utils";
import {RollingAverageDegrees} from "../smoothing";
import {misbSensorMatrix} from "../MISBSightline";

const angleNames = ["platformHeading", "platformPitch", "platformRoll", "sensorAz", "sensorEl", "sensorRoll"];

function median(values) {
    values.sort((a, b) => a - b);
    const i = values.length >> 1;
    return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
}

// The first view can be drawn before the video decoder is ready. Only give
// sparse, timestamped streams a provisional window. Dense streams start raw.
export function initialAngleWindow(pts, fps) {
    if (!pts || pts.length < 5 || !(fps > 0)) return 0;
    const intervals = [];
    for (let i = 1; i < pts.length; i++) {
        if (!Number.isFinite(pts[i - 1]) || !Number.isFinite(pts[i]) || pts[i] < pts[i - 1]) return 0;
        intervals.push((pts[i] - pts[i - 1]) / 1e6);
    }
    const interval = median(intervals);
    if (interval * fps < 2) return 0;
    return Math.min(1000, Math.round(fps * Math.min(4, 20 * interval, (pts.at(-1) - pts[0]) / 3e6)));
}

// Motion is measured in source frames. The slider counts project frames.
export function angleSamples(count, rate, fps) {
    const length = Math.min(count, Math.round(3 * rate));
    const sections = Math.min(7, Math.floor(count / length));
    if (!sections || length < 12 || count < rate * 2) return [];
    const windows = [...new Set([0, 2, 4, 6, 8, 12, 18, 24, 30, 44, 60, 90, 120, 180]
        .map(w => 2 * Math.round(w * rate / 60)).filter(w => w <= count / 3 && w * fps / rate <= 1000))];
    const pad = windows.at(-1) / 2;
    return Array.from({length: sections}, (_, i) => {
        const first = Math.round(count * (i + .5) / sections - length / 2);
        const last = first + length - 1;
        return {first, last, start: Math.max(0, first - pad), end: Math.min(count - 1, last + pad), rate, fps, windows};
    });
}

// Rebuild only a short padded portion of the raw source. Never read the
// already-filtered columns or temporarily move the slider to try a candidate.
export function sampleColumns(rows, pts, sample, los) {
    const times = rows.pesPTSus;
    const entries = [];
    let i = 0;
    for (let f = sample.start; f <= sample.end; f++) {
        const t = pts[f] - pts[0];
        while (i < times.length - 2 && times[i + 1] <= t) i++;
        const fraction = (t - times[i]) / (times[i + 1] - times[i] || 1);
        entries.push({misbRow: rows[i], misbNextRow: rows[i+1], misbFraction: Math.max(0, Math.min(1, fraction)),
            valid: t >= times[0] && t <= times.at(-1) && times[i + 1] - times[i] < 1e6});
    }
    const column = index => ExpandMISBKeyframes(entries, index, true);
    return {
        angles: angleNames.map(name => column(los.in[name].columnIndex)),
        vfov: column(MISB.SensorVerticalFieldofView),
        hfov: column(MISB.SensorHorizontalFieldofView),
        valid: entries.map(e => e.valid),
    };
}

// Remove local drift (translation and parallax) from the displacement over
// 0.2 seconds. Apply the same filter to both series and only compare frames
// with reliable background motion throughout that short displacement.
function fluctuations(flow, rate) {
    const span = Math.max(1, Math.round(.2 * rate)), sigma = .43 * rate;
    const totals = flow.map((_, i) => {
        if (i < span) return;
        let x = 0, y = 0;
        for (let j = i - span + 1; j <= i; j++) {
            if (!flow[j]) return;
            x += flow[j][0];
            y += flow[j][1];
        }
        return [x, y];
    });
    return totals.map((v, i) => {
        if (!v) return;
        let x = 0, y = 0, weight = 0;
        for (let j = 0; j < totals.length; j++) {
            if (!totals[j]) continue;
            const k = Math.exp(-.5 * ((i - j) / sigma) ** 2);
            x += totals[j][0] * k;
            y += totals[j][1] * k;
            weight += k;
        }
        if (weight >= sigma) return [v[0] - x / weight, v[1] - y / weight];
    });
}

// Both series are in fractions of picture height. Use a fixed local basis
// for this short sample, so a moving camera's position adds no angular trend.
export function scoreAngleSample(sample, columns, position, flow, aspect, errors) {
    const {first, last, start, windows, rate} = sample;
    const {angles, vfov, hfov, valid} = columns;
    const observed = fluctuations(flow, rate);
    const scale = observed.map((v, i) => {
        const j = first - start + i;
        if (!v || !valid[j] || !(vfov[j] > 0 && vfov[j] < 180)) return;
        // Skip zoom transitions, where feature motion includes lens changes.
        const radius = Math.round(rate);
        for (let k = Math.max(0, j - radius); k <= Math.min(j + radius, vfov.length - 1); k++) {
            if (Math.abs(vfov[k] / vfov[j] - 1) > .05) return;
        }
        const y = .5 / Math.tan(vfov[j] * Math.PI / 360);
        return [hfov[j] > 0 ? .5 * aspect / Math.tan(hfov[j] * Math.PI / 360) : y, y];
    });
    if (!scale.some(Boolean)) return;
    for (const window of windows) {
        const data = window ? angles.map(a => RollingAverageDegrees(a, window)) : angles;
        const predicted = [];
        const pose = {};
        let previous;
        for (let f = first; f <= last; f++) {
            const i = f - first;
            for (let c = 0; c < data.length; c++) pose[angleNames[c]] = data[c][f - start];
            const m = misbSensorMatrix(position, pose).elements;
            const dot = k => m[k]*previous[8] + m[k+1]*previous[9] + m[k+2]*previous[10];
            predicted.push(previous && flow[i] ? [dot(0), -dot(4)] : null);
            previous = m;
        }
        const motion = fluctuations(predicted, rate);
        const scores = errors.get(window);
        for (let i = 0; i < motion.length; i++) {
            if (!motion[i] || !scale[i]) continue;
            const error = Math.hypot(observed[i][0] - motion[i][0]*scale[i][0],
                observed[i][1] - motion[i][1]*scale[i][1]);
            if (Number.isFinite(error)) scores.push(error);
        }
    }
}

export function chooseAngleWindow(errors, rate, fps) {
    const scores = [];
    for (const [window, values] of errors) {
        if (values.length < Math.max(12, rate)) return null;
        scores.push({window, error: median(values)});
    }
    // Prefer the least filtering within one part in a thousand of the
    // picture height of the lowest median discrepancy.
    const best = Math.min(...scores.map(s => s.error));
    const chosen = scores.find(s => s.error <= best + .001);
    return chosen ? Math.round(chosen.window * fps / rate) : null;
}
