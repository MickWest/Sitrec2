import {Vector3} from "three";
import {bestOverlap, imageDirection, projectDirection, reviewEvents, reviewRecords,
    sampleAt, summarize, updateObservations} from "../src/analysis/PointingReview";
import {reviewCSV} from "../src/analysis/PointingFiles";

const epoch = 1781553600000000;
const zero = () => 0;
const row = (ms, tags = {}) => Object.assign([], {
    2: epoch + ms * 1000, 5: 0, 6: 0, 7: 0, 13: 30, 14: -100, 15: 3000,
    16: 6, 17: 4, 18: 0, 19: -45, 20: 0, 23: 30.027, 24: -100, 25: 0,
    ...tags,
});
function clip(rows, mode = "auto", truth = []) {
    const c = reviewRecords(rows, zero, truth);
    c.stats = summarize(c, mode);
    c.id = 1;
    return c;
}

test("angle and center pointing work independently with no target", () => {
    const c = clip([row(0, {25: null}), row(100, {7: null}), row(200, {7: null, 25: null})]);
    expect(c.stats).toMatchObject({angles: 1, center: 1, missing: 1, tested: 0});
    expect(c.samples[0].axis.el).toBeCloseTo(-45, 7);
    expect(c.samples[1].axis.el).toBeCloseTo(-45, 0);
    expect(c.samples[1].rate).toBeNull();
    expect(c.samples[2].axis).toBeNull();
    expect(summarize(c, "center").center).toBe(1);
    expect(summarize(c, "angles").angles).toBe(1);
});

test("earth axes, image handedness, full angles and sensor roll", () => {
    const c = clip([row(0, {5: 90, 6: 10, 90: 5, 19: -20, 20: 90})]);
    const s = c.samples[0];
    expect(s.axis.az).toBeCloseTo(90, 8);
    expect(s.axis.el).toBeCloseTo(-15, 8);
    expect(s.angles.up.dot(s.local.north)).toBeCloseTo(-1, 8);
    const xy = {x: 0.13, y: -0.18};
    const ray = imageDirection(s.angles, xy, 6, 4);
    const projection = projectDirection(s.angles, ray, 6, 4);
    expect(projection.x).toBeCloseTo(xy.x, 9);
    expect(projection.y).toBeCloseTo(xy.y, 9);
    expect(projection.inside).toBe(true);
});

test("projection keeps angular information for missing FOV or a ray behind the camera", () => {
    const basis = {forward: new Vector3(0, 0, 1), right: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0)};
    expect(projectDirection(basis, new Vector3(0, 0, -1), 5, 5)).toEqual({offset: 180, inside: false});
    expect(projectDirection(basis, new Vector3(1, 1, 1), null, 5).inside).toBeUndefined();
    const p = projectDirection(basis, new Vector3(1, 1, 1), 45, 45);
    expect(p.x).toBeGreaterThan(0.5);
    expect(p.y).toBeLessThan(-0.5);
    expect(p.inside).toBe(false);
});

test("exact time truth takes priority, generic target coordinates remain estimates", () => {
    const target = {40: 30.027, 41: -100, 42: 0};
    const a = clip([row(0, target), row(100, target), row(200, {40: 0, 41: 0, 42: 0})],
        "auto", [row(0, {13: 30, 14: -99.98, 15: 0})]);
    const [truth, estimate, empty] = a.samples;
    expect(truth.kind).toBe("Truth");
    expect(truth.ref.inside).toBe(false);
    expect(estimate.kind).toBe("Target");
    expect(estimate.ref.inside).toBe(true);
    expect(empty.ref).toBeNull();
    expect(truth.axis).toEqual(estimate.axis);
    expect(a.stats.tested).toBe(2);
    expect(reviewEvents(a, true).map(e => e.type)).toEqual(["Outside frame"]);
    expect(reviewEvents(a, false)).toEqual([]);
});

test("HAE takes priority and a missing platform altitude cannot fabricate a result", () => {
    const rows = [row(0, {75: 3000, 15: 9999, 78: 0, 25: 9999}), row(20, {15: null, 78: 0})];
    const c = reviewRecords(rows, () => {throw Error("unexpected MSL conversion");});
    expect(c.samples[0].gap.offset).toBeLessThan(0.2);
    expect(c.samples[1].angles).toBeNull();
    expect(c.samples[1].center).toBeNull();
});

test("no time extrapolation or rate across gaps, original record numbers survive sorting", () => {
    const c = clip([100, 0, 200, 300, 5000, 5100].map(t => row(t)));
    expect(c.reversed).toBe(1);
    expect(sampleAt(c, epoch).index).toBe(1);
    expect(sampleAt(c, epoch - 1)).toBeNull();
    expect(sampleAt(c, epoch + 3e6)).toBeNull();
    expect(c.samples[4].rate).toBeNull();
    expect(reviewEvents(c, false).map(e => e.type)).toEqual(["Time gap"]);
});

test("mark interpolation is bounded, does not use reference and is distinguishable in CSV", () => {
    const c = clip([0, 100, 250, 300, 350].map(t => row(t, {40: 30.027, 41: -100, 42: 0})));
    const mark = {width: 640, height: 480, x: 0, y: 0};
    for (const s of c.samples) s.frame = {t: s.t - epoch};
    c.samples[0].mark = mark;
    c.samples[2].mark = {...mark, x: 0.25};
    updateObservations(c, 1);
    expect(c.observations).toMatchObject({marks: 2, interpolated: 1, compared: 3});
    expect(c.samples[0].observedBearing.el).toBeCloseTo(c.samples[0].axis.el, 9);
    expect(c.samples[1].observation.x).toBeCloseTo(0.1);
    expect(c.samples[1].observedBearing.az).toBeGreaterThan(0);
    expect(c.samples[3].observation).toBeUndefined();
    const blind = reviewCSV([c], false);
    expect(blind).toContain("interpolated");
    expect(blind).not.toContain("Target");
    const [header, line] = blind.split("\r\n").map(l => l.split(","));
    expect(line.length).toBe(header.length);
    expect(line[header.indexOf("error_px")]).toBe("");
    expect(reviewCSV([c], true)).toContain("Target");
    updateObservations(c, 0);
    expect(c.observations.interpolated).toBe(0);
    delete c.samples[1].frame;
    updateObservations(c, 1);
    expect(c.observations.interpolated).toBe(0);
});

test("overlap uses original UTC spans and handles non-overlapping clips", () => {
    const spans = [[0,90],[-15,45],[15,45],[80,110]].map(([start,end]) => ({start,end}));
    expect(bestOverlap(spans)).toEqual({start: 15, end: 45, count: 3});
    expect(bestOverlap(spans.slice(2))).toBeNull();
});

describe("multi-camera reconstruction", () => {
    const {overlapGroups, reconstruct, compareReconstruction, fitRays} = require("../src/analysis/PointingTriangulation");
    const camera = (lon, fps = 25, count = 5) => {
        const c = clip(Array.from({length: count}, (_, i) => row(Math.round(i * 1e6 / fps) / 1000, {14: lon})), "center");
        c.hasPTS = true;
        c.video = {};
        c.samples.forEach((s, i) => {
            s.frame = {i};
            s.balloon = {x: 0, y: 0, width: 640, height: 480};
        });
        return c;
    };
    test("uses measured UTC overlaps and splits missing observations before validation", () => {
        const a = camera(-100.01), b = camera(-99.99);
        delete b.samples[2].balloon;
        b.samples[2].observation = {x: 0, y: 0};
        const groups = overlapGroups([a, b]);
        const result = reconstruct(groups, zero);
        expect(result.map(run => run.length)).toEqual([2, 2]);
        expect(result[0][0].lat).toBeCloseTo(30.027, 6);
        expect(compareReconstruction(result, [a, b])).toBeNull();
        a.samples[0].reference = result[0][0].point.clone().addScalar(10);
        expect(reconstruct(groups, zero)).toEqual(result);
        expect(compareReconstruction(result, [a, b]).rms).toBeCloseTo(Math.sqrt(300));
        b.hasPTS = false;
        expect(overlapGroups([a, b])).toEqual([]);
    });
    test("mixed camera rates use the fastest independent pair and still split at missing fixes", () => {
        const fast = camera(-100.01, 30, 9);
        const slow = camera(-99.99, 15);
        const lengths = (...clips) => reconstruct(overlapGroups(clips), zero).map(run => run.length);
        expect(lengths(fast, slow)).toEqual([5]);
        // A second fast camera too close to the first to triangulate still needs the slow view.
        expect(lengths(fast, slow, camera(-100.0101, 30, 9))).toEqual([5]);
        delete slow.samples[2].balloon;
        expect(lengths(fast, slow)).toEqual([2, 2]);
        // Two independent fast cameras can support a 30 Hz reconstruction.
        const other = camera(-100, 30, 9);
        expect(lengths(fast, slow, other)).toEqual([9]);
        delete other.samples[3].balloon;
        expect(lengths(fast, slow, other)).toEqual([3, 5]);
    });
    test("reference import requires continuous, consistent samples across the reconstructed span", () => {
        const a = camera(-100.01), b = camera(-99.99);
        delete b.samples[2].balloon;
        const result = reconstruct(overlapGroups([a, b]), zero);
        for (const s of a.samples) s.reference = new Vector3(10, 20, 30);
        const validate = () => compareReconstruction(result, [a, b]);
        expect(validate().label).toBe("Reference");
        expect(validate().samples).toEqual(a.samples);
        for (const s of a.samples) s.kind = "Truth";
        expect(validate().label).toBe("Truth");
        expect(validate().samples).toEqual(a.samples);
        // A conflict excludes the instant from RMS regardless of camera order.
        Object.assign(b.samples[1], {kind: "Truth", reference: new Vector3(10, 20, 31)});
        expect(validate().n).toBe(3);
        expect(compareReconstruction(result, [b, a]).n).toBe(3);
        expect(validate().samples).toBeUndefined();
        delete b.samples[1].reference;
        delete a.samples[2].reference;
        expect(validate().n).toBe(4);
        expect(validate().samples).toBeUndefined();
    });
    test("rejects parallel rays and intersections behind the camera", () => {
        const a = {origin: new Vector3(), dir: new Vector3(1, 0, 0), tolerance: 0.01};
        const b = {...a, origin: new Vector3(5, 5, 0)};
        expect(fitRays([a, b])).toBeNull();
        b.dir = new Vector3(0, 1, 0);
        expect(fitRays([a, b])).toBeNull();
    });
});

test("manual corrections can be switched off without losing the raw measurement", () => {
    const c = clip([row(0)]);
    const s = c.samples[0];
    s.balloon = {x: 0.04, y: 0.05, width: 640, height: 480};
    s.mark = {...s.balloon, x: -0.1};
    updateObservations(c, 0);
    expect(s.observation).toBe(s.mark);
    c.ignoreMarks = true;
    updateObservations(c, 0);
    expect(s.observation).toBe(s.balloon);
    expect(c.observations.automatic).toBe(1);
    expect(reviewCSV([c], false)).toContain(",automatic,");
    expect(s.mark.x).toBe(-0.1);
});

test.each([false, true])("CSV preserves both measurements when ignoring marks is %s", ignoreMarks => {
    const c = clip([row(0), row(100)]);
    c.ignoreMarks = ignoreMarks;
    const [both, manualOnly] = c.samples;
    both.balloon = {x: 0.04, y: 0, width: 640, height: 480};
    both.mark = manualOnly.mark = {x: -0.1, y: 0.05, width: 640, height: 480};
    updateObservations(c, 0);
    const [header, first, second] = reviewCSV([c], false).split("\r\n").map(line => line.split(","));
    expect(first).toHaveLength(header.length);
    const fields = cells => Object.fromEntries(header.map((name, i) => [name, cells[i]]));
    expect(fields(first)).toMatchObject({
        observation_type: ignoreMarks ? "automatic" : "manual",
        observation_x_from_center: ignoreMarks ? "0.04" : "-0.1",
        manual_x_from_center: "-0.1", manual_y_from_center: "0.05",
        automatic_x_from_center: "0.04", automatic_y_from_center: "0",
        automatic_width: "640", automatic_height: "480",
    });
    expect(fields(second)).toMatchObject({
        observation_type: ignoreMarks ? "" : "manual",
        manual_x_from_center: "-0.1", manual_y_from_center: "0.05",
        manual_width: "640", manual_height: "480",
        automatic_x_from_center: "", automatic_y_from_center: "",
    });
});
