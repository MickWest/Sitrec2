jest.mock("../src/Globals", () => ({Globals: {pendingActions: 0}, NodeMan: {list: {}}}));
jest.mock("../src/AsyncOperationRegistry", () => ({asyncOperationRegistry: {getCount: () => 0}}));

import {Globals, NodeMan} from "../src/Globals";
import {createVideoFrameSettler, waitForExportFrameSettled} from "../src/ExportFrameSettler";

describe("export background loading", () => {
    let originalRAF;
    beforeEach(() => {
        originalRAF = global.requestAnimationFrame;
        global.requestAnimationFrame = callback => { callback(); return 0; };
        NodeMan.list = {};
    });
    afterEach(() => { global.requestAnimationFrame = originalRAF; });

    test("a script export keeps settling when its tab goes into the background", async () => {
        const oldDoc = Object.getOwnPropertyDescriptor(global, "document");
        const oldCancel = global.cancelAnimationFrame;
        const doc = new EventTarget();
        doc.visibilityState = "visible";
        Object.defineProperty(global, "document", {value:doc, configurable:true});
        global.requestAnimationFrame = jest.fn(() => {
            queueMicrotask(() => {
                doc.visibilityState = "hidden";
                doc.dispatchEvent(new Event("visibilitychange"));
            });
            return 7;
        });
        global.cancelAnimationFrame = jest.fn();
        try {
            const result = await waitForExportFrameSettled({frame:0, renderFrame:jest.fn(), stableChecks:3});
            expect(result.timedOut).toBe(false);
            expect(global.requestAnimationFrame).toHaveBeenCalledTimes(1);
            expect(global.cancelAnimationFrame).toHaveBeenCalledWith(7);
        } finally {
            global.cancelAnimationFrame = oldCancel;
            if (oldDoc) Object.defineProperty(global, "document", oldDoc);
            else delete global.document;
        }
    });

    test("waits for cached terrain to refine through multiple levels on the same output frame", async () => {
        const map = {_tileEpoch: 1, forEachTile: () => {}};
        NodeMan.list.terrain = {data: {maps: {imagery: {map}}}};
        let renders = 0;
        const frames = [];
        const renderFrame = () => {
            frames.push(284);
            if (++renders <= 8) map._tileEpoch++;
        };
        const result = await waitForExportFrameSettled({frame: 284, renderFrame});
        expect(result.timedOut).toBe(false);
        expect(map._tileEpoch).toBe(9);
        expect(renders).toBe(11);
        expect(new Set(frames)).toEqual(new Set([284]));
    });

    test("settled terrain needs only the normal quiet checks, regardless of camera grace", async () => {
        const map = {_tileEpoch: 50, forEachTile: () => {}};
        NodeMan.list.terrain = {data: {maps: {imagery: {map}}}};
        NodeMan.list.terrainUI = {data: {_subdivGraceFrames: 120}};
        const renderFrame = jest.fn();
        const result = await waitForExportFrameSettled({frame: 0, renderFrame});
        expect(result.timedOut).toBe(false);
        expect(renderFrame).toHaveBeenCalledTimes(3);
    });

    test("rechecks refinement started by the final presentation render", async () => {
        const map = {_tileEpoch: 1, forEachTile: () => {}};
        NodeMan.list.terrain = {data: {maps: {imagery: {map}}}};
        let renders = 0;
        const result = await waitForExportFrameSettled({frame: 0, renderFrame: () => {
            if (++renders === 3) map._tileEpoch++;
        }});
        expect(result.timedOut).toBe(false);
        expect(renders).toBe(6);
    });
});

describe("movie tile waits", () => {
    const originalRAF = global.requestAnimationFrame;
    let now, progress, renderFrame;
    beforeEach(() => {
        now = 0;
        jest.spyOn(performance, "now").mockImplementation(() => now);
        global.requestAnimationFrame = callback => callback(now += 16);
        Globals.capturingVideo = true;
        NodeMan.list = {};
        progress = {shouldStop: () => false, setStatus: jest.fn()};
        renderFrame = jest.fn();
    });
    afterEach(() => {
        jest.restoreAllMocks();
        global.requestAnimationFrame = originalRAF;
        Globals.capturingVideo = false;
    });

    function addTiles(backlog) {
        const tiles = {
            id: "tiles",
            advanceExportTiles: jest.fn(() => ({pending: true, backlog, changed: false})),
            getPendingLoadState: (_, {allowTileStreaming}) => ({hasPending: !allowTileStreaming}),
        };
        NodeMan.list.tiles = {data: tiles};
        return tiles;
    }

    test("a shared pane waits for its active clip and rechecks the mapped frame after decoding", async () => {
        const unused = jest.fn(() => false);
        const cache = jest.fn().mockReturnValueOnce(null).mockReturnValue(true);
        NodeMan.list.video = {data: {outsideClip: () => true, videoData: {isFrameCached: unused}}};
        NodeMan.list.video2 = {data: {id: "video2", visible: false, clipVisible: () => true,
            streamFrame: f => Math.floor((f - 450) / 2), videoData: {isFrameCached: cache}}};
        NodeMan.list.video3 = {data: {visible: false, videoData: {isFrameCached: unused}}};
        const result = await createVideoFrameSettler("balanced", progress).wait({frame: 471, renderFrame});
        expect(result.timedOut).toBe(false);
        expect(renderFrame).toHaveBeenCalled();
        expect(cache.mock.calls.length).toBeGreaterThan(1);
        expect(new Set(cache.mock.calls.flat())).toEqual(new Set([10]));
        expect(unused).not.toHaveBeenCalled();
    });

    test("balanced ignores a small backlog and signals when a ground update is needed", async () => {
        const tiles = addTiles(0.01);
        const settle = createVideoFrameSettler("balanced", progress);
        expect(await settle.prepareTiles(1, ["zoom"])).toBe(false);
        await settle.wait({frame: 1, viewIds: ["zoom"], renderFrame});
        expect(tiles.advanceExportTiles).toHaveBeenCalledWith(["zoom"], false, 1);
        expect(renderFrame).not.toHaveBeenCalled();
        tiles.advanceExportTiles.mockReturnValue({backlog: 0.01, pending: true, changed: true});
        expect(await settle.prepareTiles(2, ["zoom"])).toBe(true);
        expect(now).toBe(0);
    });

    test("a large backlog gets more time without redrawing every pane on each tick", async () => {
        const tiles = addTiles(0.12);
        const settle = createVideoFrameSettler("balanced", progress);
        expect(await settle.prepareTiles(1)).toBe(true);
        await settle.wait({frame: 1, renderFrame});
        const detailTime = now;
        expect(detailTime).toBeGreaterThan(0);
        expect(detailTime).toBeLessThan(150);
        tiles.advanceExportTiles.mockImplementation(() => ({
            pending: true, backlog: now < 900 ? 2 : 0.01, changed: true,
        }));
        expect(await settle.prepareTiles(2)).toBe(true);
        await settle.wait({frame: 2, renderFrame});
        expect(now).toBeGreaterThanOrEqual(900);
        expect(now).toBeLessThan(950);
        expect(progress.setStatus).toHaveBeenCalled();
        expect(renderFrame).not.toHaveBeenCalled();
    });

    test("a stalled tile service only gets one long wait until it recovers", async () => {
        const tiles = addTiles(1);
        const settle = createVideoFrameSettler("balanced", progress);
        await settle.prepareTiles(1);
        const firstWait = now;
        expect(firstWait).toBeGreaterThan(1000);
        expect(firstWait).toBeLessThan(10000);
        await settle.prepareTiles(2);
        expect(now - firstWait).toBeLessThan(150);
        tiles.advanceExportTiles.mockReturnValueOnce({pending: false, backlog: 0});
        await settle.prepareTiles(3);
        const recovered = now;
        await settle.prepareTiles(4);
        expect(now - recovered).toBe(firstWait);
    });

    test("balanced does not waive the thermal or terrain checks", async () => {
        addTiles(0.01);
        const map = {_tileEpoch: 1, forEachTile() {}};
        NodeMan.list.map = {data: {maps: {base: {map}}}};
        let ready = false;
        NodeMan.list.look = {data: {id: "look", getPendingLoadState: () => ({hasPending: !ready})}};
        renderFrame.mockImplementation(() => {
            if (now >= 100) ready = true;
            if (now < 160) map._tileEpoch++;
        });
        const settle = createVideoFrameSettler("balanced", progress);
        await settle.wait({frame: 1, renderFrame});
        expect(ready).toBe(true);
        expect(now).toBeGreaterThan(160);
        renderFrame.mockClear();
        await settle.wait({frame: 2, renderFrame});
        expect(renderFrame).not.toHaveBeenCalled();
    });

    test("the full wait drains even a small queue and checks the final presentation", async () => {
        const tiles = addTiles(0.01);
        tiles.advanceExportTiles.mockImplementation(() => ({pending: now < 400, backlog: 0.01, changed: true}));
        tiles.getPendingLoadState = () => ({hasPending: now < 400});
        const settle = createVideoFrameSettler("full", progress);
        await settle.prepareTiles(1, ["main"]);
        const result = await settle.wait({frame: 1, viewIds: ["main"], renderFrame});
        expect(tiles.advanceExportTiles).toHaveBeenCalledWith(["main"], true, 1);
        expect(now).toBeGreaterThan(400);
        expect(renderFrame.mock.calls.length).toBeLessThan(6);
        expect(result.timedOut).toBe(false);
    });

    test("Abort during a non-tile wait ends before the next render", async () => {
        NodeMan.list.look = {data: {getPendingLoadState: () => ({hasPending: true})}};
        progress.shouldStop = () => now >= 16;
        const result = await createVideoFrameSettler("full", progress).wait({frame: 4, renderFrame});
        expect(result.cancelled).toBe(true);
        expect(renderFrame).not.toHaveBeenCalled();
    });
});
