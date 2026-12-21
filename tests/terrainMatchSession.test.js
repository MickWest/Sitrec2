/** @jest-environment jsdom */
import {getTerrainComputeBridge} from "../src/LocalComputeBridge";
import {openTerrainMatchPanel} from "../src/skyline/TerrainMatchPanel";
import {TerrainMatchSession, defaultTerrainOptions} from "../src/skyline/TerrainMatchSession";
import {terrainCameraMatch} from "../src/skyline/TerrainCamera";
import {cameraBasis} from "../src/skyline/SkylineSolve";

jest.mock("../src/LocalComputeBridge", () => ({getTerrainComputeBridge: jest.fn()}));
jest.mock("../src/skyline/TerrainMatchPanel", () => ({openTerrainMatchPanel: jest.fn()}));

const frame = {imageUrl: "data:image/jpeg;base64,abcd", width: 800, height: 600, number: 19,
    defaults: defaultTerrainOptions({lat: 20, lon: 70})};
const row = {lat: 20, lon: 70, pitch: -8, heading: 300, hfov: 90, roll: 12, alt_m: 100, aglM: 2, site: 1};
const result = {ranked: [row, {...row, site: 2}], sitesRanked: 2, sitesTested: 2, warnings: ["tie"],
    comparisonHtml: "local viewer", observations: {size: [800, 600]}};

let session, camera, request;
beforeEach(() => {
    camera = {capture: () => frame, current: jest.fn(() => true), apply: jest.fn()};
    request = jest.fn().mockResolvedValue(result);
    getTerrainComputeBridge.mockReturnValue({request});
    session = new TerrainMatchSession(camera);
});

test("capture supplies the image and defaults, the agent receives only a bounded summary", async () => {
    const options = {offline: true, rangeKm: 11};
    expect(() => session.command("run", {image: "remote"})).toThrow(/search object/);
    expect(() => session.command("run", {lat: 50})).toThrow(/options/);
    expect(request).not.toHaveBeenCalled();
    const {jobId, running} = session.command("run", {options});
    expect(running).toBe(true);
    expect(request.mock.calls[0].slice(0, 2)).toMatchObject(["terrain_match",
        {image: "abcd", options: {...frame.defaults, ...options}}]);
    expect(() => session.command("run")).toThrow(/already/);
    await Promise.resolve();
    const status = session.command("status");
    expect(status).toMatchObject({state: "complete", jobId, frame: 19, warnings: ["tie"], ranked: result.ranked});
    for (const key of ["image", "imageUrl", "comparisonHtml", "observations"]) expect(status).not.toHaveProperty(key);
    expect(camera.apply).not.toHaveBeenCalled();
    expect(() => session.command("apply", {jobId, rank: 0})).toThrow(/rank/);
    expect(() => session.command("apply", {jobId: "wrong", rank: 1})).toThrow(/completed/);
    camera.current.mockReturnValue(false);
    expect(session.status().stale).toBe(true);
    expect(() => session.command("apply", {jobId, rank: 1})).toThrow(/searched/);
    expect(camera.apply).not.toHaveBeenCalled();
});

test("a reviewed rank uses its own site and a new run invalidates that selection", async () => {
    await session.start(frame, {sites: [[20, 70], [20, 71, 100]]});
    const {jobId} = session.status();
    session.command("apply", {jobId, rank: 2});
    expect(camera.apply).toHaveBeenCalledWith(result.ranked[1], frame);
    session.command("apply", {jobId, rank: 1});
    expect(camera.apply).toHaveBeenLastCalledWith(row, frame);
    await session.start(frame, {altM: 100});
    expect(() => session.command("apply", {jobId, rank: 1})).toThrow(/completed/);
});

test("review reuses a completed job and excludes competing API commands", async () => {
    openTerrainMatchPanel.mockImplementation(args => ({close: args.onClose}));
    await session.start(frame, {landmarks: [[12, 30, 20, 70]]});
    session.command("open");
    const [props] = openTerrainMatchPanel.mock.calls.at(-1);
    expect(props.initialResult).toBe(result);
    expect(props.initialParams.landmarks).toHaveLength(1);
    expect(() => session.command("run")).toThrow(/close/);
    await props.apply(1);
    expect(camera.apply).toHaveBeenCalledWith(row, frame);
    session.dispose();
    expect(session.panel).toBeNull();
    expect(() => session.command("status")).toThrow(/closed/);
});

test("cancel ignores even a successful late response, and failures stay visible", async () => {
    const running = session.start(frame, {});
    const {jobId} = session.status();
    expect(() => session.command("stop", {jobId: "other"})).toThrow();
    session.command("stop", {jobId});
    expect(request.mock.calls[0][3].aborted).toBe(true);
    await expect(running).rejects.toThrow("Cancelled");
    expect(session.status().state).toBe("cancelled");
    expect(() => session.apply(jobId, 1)).toThrow();
    request.mockRejectedValueOnce(new Error("No cached terrain"));
    await expect(session.start(frame, {})).rejects.toThrow();
    expect(session.status()).toMatchObject({state: "failed", error: "No cached terrain"});
});

test("the Sitrec basis preserves the terrain right axis and the image focal length", () => {
    const m = terrainCameraMatch(row, frame);
    const rad = Math.PI / 180;
    const {right} = cameraBasis(m.azDeg, m.elDeg, m.rollDeg);
    expect(right[2]).toBeCloseTo(-Math.cos(row.pitch * rad) * Math.sin(row.roll * rad), 10);
    expect(frame.height / Math.tan(m.vfovDeg * rad / 2)).toBeCloseTo(frame.width / Math.tan(row.hfov * rad / 2), 9);
    expect(() => terrainCameraMatch({...row, pitch: NaN}, frame)).toThrow(/Invalid/);
});
