import {setSit} from "../src/Globals";
import {Vector3} from "three";
import {angleSamples, chooseAngleWindow, initialAngleWindow, sampleColumns, scoreAngleSample}
    from "../src/analysis/AngleSmoothingEstimate";
import {MISB} from "../src/MISBFields";

beforeEach(() => setSit({lat: 0, lon: 0, fps: 30, frames: 900}));

test("provisional smoothing is limited to sparse, ordered timestamps and short clips are capped", () => {
    const times = (n, rate) => Array.from({length: n}, (_, i) => i * 1e6 / rate);
    expect(initialAngleWindow(times(900, 30), 30)).toBe(0);
    expect(initialAngleWindow(times(150, 4.8), 30)).toBe(120);
    expect(initialAngleWindow(times(26, 5), 30)).toBe(50);
    expect(initialAngleWindow([0, 200000, null, 600000, 800000], 30)).toBe(0);
    expect(initialAngleWindow([0, 200000, 100000, 600000, 800000], 30)).toBe(0);
});

test("sampling spans the clip and only needs local data around each section", () => {
    expect(angleSamples(20, 30, 30)).toHaveLength(0);
    const sections = angleSamples(4500, 30, 30);
    expect(sections).toHaveLength(7);
    expect(sections[0].last).toBeLessThan(450);
    expect(sections.at(-1).first).toBeGreaterThan(4050);
    for (const s of sections) {
        expect(s.first - s.start).toBe(90);
        expect(s.end - s.last).toBe(90);
    }
});

test("use presentation times for angle wrap and full pitch, independent of the live slider", () => {
    const fields = {platformHeading: 5, platformPitch: [90, 6], platformRoll: 7, sensorAz: 18, sensorEl: 19, sensorRoll: 20};
    const los = {in: Object.fromEntries(Object.entries(fields).map(([name, columnIndex]) => [name, {columnIndex}]))};
    const rows = [359, 1].map((heading, i) => {
        const row = Array(100).fill(0);
        row[MISB.PlatformHeadingAngle] = heading;
        row[MISB.PlatformPitchAngleFull] = 25 + 2*i;
        row[MISB.SensorVerticalFieldofView] = 10;
        return row;
    });
    rows.pesPTSus = [0, 200000];
    const c = sampleColumns(rows, [100, 100100, 200100], {start: 0, end: 2}, los);
    expect(c.angles[0][1] % 360).toBeCloseTo(0);
    expect(c.angles[1][1]).toBeCloseTo(26);
});

test("prefer the shortest window within the screen tolerance and convert to project frames", () => {
    const scores = new Map([[0, .014], [30, .005], [60, .0045], [90, .0038]]
        .map(([w, error]) => [w, Array(100).fill(error)]));
    expect(chooseAngleWindow(scores, 30, 60)).toBe(120);
    expect(chooseAngleWindow(new Map([[0, []]]), 30, 30)).toBeNull();
});

test("keep wobble visible in the video and reject the same wobble when the picture is steady", () => {
    const sample = angleSamples(900, 30, 30)[3];
    const n = sample.end - sample.start + 1;
    const angles = Array.from({length: 6}, () => Array(n).fill(0));
    const yaw = angles[3] = Array.from({length: n}, (_, i) => .1 * Math.sin(i * Math.PI / 8));
    const columns = {angles, vfov: Array(n).fill(2), hfov: Array(n).fill(2), valid: Array(n).fill(true)};
    const flow = yaw.map((x, i) => i ? [-.5 * Math.sin((x - yaw[i-1]) * Math.PI / 180) / Math.tan(Math.PI / 180), 0] : null)
        .slice(sample.first - sample.start, sample.last - sample.start + 1);
    flow[0] = null;
    const score = motion => {
        const errors = new Map(sample.windows.map(w => [w, []]));
        scoreAngleSample(sample, columns, new Vector3(6378137, 0, 0), motion, 1, errors);
        return chooseAngleWindow(errors, 30, 30);
    };
    expect(score(flow)).toBe(0);
    expect(score(flow.map(v => v && [0, 0]))).toBeGreaterThan(0);
    expect(score(flow.map(() => null))).toBeNull();
    columns.vfov = yaw.map((_, i) => i % 2 ? 1 : 2);
    expect(score(flow)).toBeNull();
});
