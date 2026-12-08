// A pool of workers for the first grid of a skyline match. See SkylineWorker.js.
//
// The solver asks for this through `gridRunner`. It answers false when it cannot help (no
// workers in this browser, or too little memory to give each one the terrain), and the solver
// then judges the places itself, one by one, exactly as it does for a small search.

/** Places handed to a worker at a time. Small enough that progress shows; large enough that messages are not the cost. */
const BATCH = 48;
/** Cells of a coarse grid handed to a worker at a time: each is some twenty full scans. */
const CELL_BATCH = 2;
/** The terrain is copied into every worker. Do not let those copies pass this many bytes in all. */
const MEMORY_FOR_COPIES = 800e6;

/** How many workers a match may use: one core left for the page, and the memory limit kept. */
function workerCount(terrainBytes) {
    const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
    return Math.max(0, Math.min(cores - 1, 12, Math.floor(MEMORY_FOR_COPIES / Math.max(1, terrainBytes))));
}

/**
 * The gridRunner judges the places `coords` (east, north pairs) as the solver's judge.scan does,
 * or, with `cell`, as judge.scanBoth: {high (the highest point of each place's cell, pairs, NaN
 * for none), near, open (a source of the open views' horizons, as `rings`, or null)}. With
 * `cells` it judges each place as the cell of a coarse grid, as judge.scanCell: {size, near,
 * steps, highSteps}.
 * @param {object} plan  the terrain plan of the match: where the frame is centred, and the ellipsoid
 * @returns {function} a gridRunner for solveSkyline
 */
export function createGridRunner(plan) {
    return async function gridRunner({coords, tauPx, quick, setup, terrain, signal, onBatch, rings = null, ringCount = 0, cell = null, cells = null}) {
        if (typeof Worker === "undefined") return false;
        // Only the numbers of each patch go to a worker.
        const patches = terrain.patches.map((p) => ({e0: p.e0, n0: p.n0, nx: p.nx, ny: p.ny, cell: p.cell, up: p.up, maxUp: p.maxUp}));
        let bytes = 0;
        for (const p of patches) bytes += p.up.byteLength;
        const n = workerCount(bytes);
        if (n < 2) return false;

        const workers = [];
        const stop = () => { for (const w of workers) w.terminate(); };
        try {
            for (let i = 0; i < n; i++) workers.push(new Worker(new URL("./SkylineWorker.js", import.meta.url)));
        } catch {
            stop();
            return false;
        }

        const total = coords.length / 2;
        let next = 0, finished = 0;
        // The solver's side of a batch (keep the best, draw, report) is awaited, and the
        // batches are passed to it one after another, in whatever order they come back.
        let reporting = Promise.resolve();

        try {
            await new Promise((resolve, reject) => {
                const onAbort = () => resolve();
                signal?.addEventListener("abort", onAbort, {once: true});
                const give = async (worker) => {
                    if (signal?.aborted) return;
                    if (next >= total) {
                        if (finished >= total) reporting.then(resolve, reject);
                        return;
                    }
                    const offset = next;
                    const size = Math.min(cells ? CELL_BATCH : BATCH, total - offset);
                    next += size;
                    const part = coords.slice(2 * offset, 2 * (offset + size));
                    if (cells) {
                        worker.postMessage({type: "cells", id: offset, coords: part, tauPx, ...cells}, [part.buffer]);
                        return;
                    }
                    // The horizons of these places from the graphics card, when it makes them:
                    // the worker then only tries the headings and lenses.
                    const horizons = rings ? await rings(offset, size) : null;
                    const open = cell?.open ? await cell.open(offset, size) : null;
                    if (signal?.aborted) return;
                    const high = cell ? cell.high.slice(2 * offset, 2 * (offset + size)) : null;
                    const transfer = [part.buffer];
                    for (const a of [horizons, open, high]) if (a) transfer.push(a.buffer);
                    worker.postMessage({
                        type: "scan", id: offset, coords: part, tauPx, quick, rings: horizons, ringCount,
                        high, near: cell?.near ?? 0, open,
                    }, transfer);
                };
                for (const worker of workers) {
                    worker.onerror = (event) => reject(new Error(event.message || "A skyline worker failed"));
                    worker.onmessage = (event) => {
                        const m = event.data;
                        if (m.type === "done") {
                            finished += m.results.length;
                            reporting = reporting.then(() => onBatch(m.id, m.results));
                        }
                        give(worker).catch(reject);     // "ready" or "done": either way it is free now
                    };
                    worker.postMessage({
                        type: "setup", a: plan.geodesy.a, b: plan.geodesy.b, lat: plan.lat, lon: plan.lon,
                        radius: terrain.radius, patches, setup,
                    });
                }
            });
            await reporting;
        } finally {
            stop();
        }
        return {workers: n};
    };
}
