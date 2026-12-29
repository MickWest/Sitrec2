/** @jest-environment jsdom */
import {PerspectiveCamera, Scene, Vector3} from "three";
import {compareTracks, comparisonCSV} from "../src/analysis/TrackComparison";
import {openTrackComparison} from "../src/analysis/TrackComparisonUI";
import {highlightTracks} from "../src/analysis/TrackComparisonView";
import {NodeMan, TrackManager, Globals, GlobalDateTimeNode} from "../src/Globals";
import {setupScene} from "../src/LocalFrame";
import {par} from "../src/par";
import {positionAt} from "../src/TrackPositionSample";

jest.mock("../src/analysis/TrackComparison.css?raw", () => "", {virtual: true});
jest.mock("../src/DragResizeUtils", () => ({blockViewEvents() {}, makeDraggable() {}, removeDraggable() {}}));
jest.mock("../src/SphericalMath", () => ({getLocalUpVector: () => new (require("three").Vector3)(0, 0, 1)}));
jest.mock("../src/Globals", () => ({
    Globals: {loadGeneration: 0}, Sit: {frames: 3, fps: 1, simSpeed: 1}, setRenderOne() {},
    NodeMan: {get: jest.fn(), iterate() {}}, TrackManager: {iterate: jest.fn()},
    GlobalDateTimeNode: {
        dateStart: new Date(0), frameToDate: f => new Date(f * 1000),
        pauseTimeEditing() { this.liveMode = false; },
    },
}));

const up = () => ({x: 0, y: 0, z: 1});
const node = (fn, first, last) => ({
    getValue: f => ({position: fn(f)}),
    in: {source: {getDataFrameSpan: () => ({first, last})}},
});
const base = node(f => ({x: 100 + f, y: 0, z: 0}), 0, 9);

test("separate runs compare only where both positions are observed", async () => {
    const early = node(f => ({x: 103 + f, y: 4, z: -12}), -0.5, 2.5);
    const late = node(f => ({x: 100 + f, y: 0, z: f - 8}), 7.5, 9.5);
    const result = await compareTracks([early, late], [base], 10, up);
    expect(result.count).toBe(5);
    expect(result.runs).toEqual([{start: 0, end: 2}, {start: 8, end: 9}]);
    const {distance, horizontal, vertical} = result.metrics;
    expect(distance.rms).toBeCloseTo(Math.sqrt((3 * 169 + 1) / 5));
    expect(distance.min).toBe(8);
    expect(distance.max).toBe(0);
    expect(distance.values[7]).toBeNaN();
    expect(horizontal.values[0]).toBe(5);
    expect(vertical.values[0]).toBe(12);
    const csv = comparisonCSV(result, f => "t" + f).split("\n");
    expect(csv).toHaveLength(6);
    expect(csv[4]).toBe("8,t8,2,1,0,0,0");
});

test("excludes ambiguous sources and handles no overlap", async () => {
    const result = await compareTracks([base, base], [base], 10, up);
    expect(result).toMatchObject({ambiguous: 10, count: 0, runs: []});
    expect(result.metrics.distance.rms).toBeNull();
    const late = node(() => ({x: 1, y: 2, z: 3}), 10, 20);
    expect((await compareTracks([base], [late], 21, up)).count).toBe(0);
});

test("hidden, invalid and out-of-range samples are not held", () => {
    const position = {x: 1, y: 2, z: 3};
    const samples = [{hidden: true, position}, {unobserved: true, position}, {position: {...position, x: NaN}}, {position}];
    const track = {getValue: f => samples[f] ?? position, frames: 4};
    expect([0,1,2,3,4].map(f => positionAt(track, f))).toEqual([null,null,null,position,null]);
    track.getDataFrameSpan = () => null;
    expect(positionAt(track, 3)).toBeNull();
});

test("zero distances are valid and a cancelled comparison stops before querying nodes", async () => {
    const result = await compareTracks([base], [base], 3, up);
    expect(result.metrics.distance).toMatchObject({rms: 0, min: 0, max: 0});
    const control = new AbortController();
    control.abort();
    await expect(compareTracks([], [], 1, up, control.signal)).rejects.toHaveProperty("name", "AbortError");
});

test("a finite fallback from a failed fit splits paired intervals and stays out of CSV", async () => {
    const fit = {getValue: f => ({...base.getValue(f), bad: f === 1})};
    const result = await compareTracks([fit], [base], 3, up);
    expect(result.count).toBe(2);
    expect(result.runs).toEqual([{start: 0, end: 0}, {start: 2, end: 2}]);
    expect(comparisonCSV(result, String).split("\n").slice(1).map(line => line.split(",")[0])).toEqual(["0", "2"]);
});

test("highlights keep isolated samples and follow the current frame without holding gaps", async () => {
    const scene = new Scene();
    setupScene(scene);
    const isolated = node(f => ({x: 100 + f, y: 1, z: 0}), 1, 1);
    const result = await compareTracks([isolated], [base], 3, up);
    const dispose = highlightTracks(result);
    const [path, , a, b] = scene.children;
    expect(path.geometry.instanceCount).toBe(1);
    par.frame = 1;
    scene.updateMatrixWorld();
    expect(a.visible).toBe(true);
    expect(a.position.toArray()).toEqual([101, 1, 0]);
    par.frame = 2;
    scene.updateMatrixWorld();
    expect(a.visible).toBe(false);
    expect(b.position.toArray()).toEqual([102, 0, 0]);
    dispose();
    expect(scene.children).toHaveLength(0);
});

describe("comparison panel", () => {
    const ui = id => document.querySelector('[data-id="' + id + '"]');
    const selections = () => [...ui("choices").querySelectorAll("select")].map(s => s.value);
    let ids, camera;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({clearRect() {}, fillRect() {}});
        setupScene(new Scene());
        camera = new PerspectiveCamera();
        NodeMan.get.mockImplementation(id => id === "mainView" ? {cameraNode: {camera}} : undefined);
        ids = ["one", "two", "three"];
        TrackManager.iterate.mockImplementation(fn => ids.forEach(id => fn(id, {trackNode: {...base, id}})));
        Globals.loadGeneration++;
        GlobalDateTimeNode.liveMode = false;
        par.frame = 0;
    });
    afterEach(() => {
        ui("close")?.click();
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    test("explicit selections work on first open and reuse, and a deleted track leaves Restore available", async () => {
        openTrackComparison([["three"], ["two"]]);
        expect(selections()).toEqual(["three", "two"]);
        openTrackComparison([["two"], ["one"]]);
        await Promise.resolve();
        expect(selections()).toEqual(["two", "one"]);
        ui("peak").click();
        expect(camera.position.length()).toBeGreaterThan(0);
        ids.shift();
        ui("refresh").click();
        expect(selections()).toEqual(["two", ""]);
        expect(ui("csv").disabled).toBe(true);
        expect(ui("restore").closest("[hidden]")).toBeNull();
        ui("restore").click();
        expect(camera.position).toEqual(new Vector3());
    });

    test("a missing first interval can be removed without losing the other selections", async () => {
        openTrackComparison([["gone", "two"], ["one"]]);
        expect(selections()).toEqual(["", "two", "one"]);
        expect(ui("csv").disabled).toBe(true);
        ui("choices").querySelector("button").click();
        await Promise.resolve();
        expect(selections()).toEqual(["two", "one"]);
        expect(ui("csv").disabled).toBe(false);
    });

    test("live clock changes do not restart comparisons until live mode is paused", async () => {
        GlobalDateTimeNode.liveMode = true;
        openTrackComparison();
        const first = ui("choices").firstElementChild;
        GlobalDateTimeNode.dateStart = new Date(1000);
        jest.advanceTimersByTime(500);
        expect(ui("choices").firstElementChild).toBe(first);
        expect(ui("pauseLive").hidden).toBe(false);
        expect(ui("csv").disabled).toBe(true);
        ui("pauseLive").click();
        await Promise.resolve();
        expect(ui("pauseLive").hidden).toBe(true);
        expect(ui("count").textContent).toBe("3");
    });
});
