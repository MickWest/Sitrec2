// A worker that judges places for the first grid of a skyline match.
//
// The first grid is the long part of a wide search: tens of thousands of places, each judged
// with no reference to any other. SkylinePool.js gives each worker a copy of the terrain and
// the picture's skyline once, then hands out the places in batches.
//
// The worker builds the SAME judge the page uses (createPlaceEvaluator), from the same plain
// data, so a place scores the same wherever it is judged.

import {createGeodesy} from "./SkylineGeodesy.js";
import {createTerrain} from "./SkylineTerrain.js";
import {createPlaceEvaluator} from "./SkylineSolve.js";

let judge = null;

self.onmessage = (event) => {
    const m = event.data;
    if (m.type === "setup") {
        // The frame is rebuilt here from where it is centred: its methods do not survive the
        // copy into a worker, and the patches are only numbers measured in it.
        const frame = createGeodesy(m.a, m.b).createFrame(m.lat, m.lon, 0);
        judge = createPlaceEvaluator({...m.setup, terrain: createTerrain(m.patches, frame, m.radius)});
        self.postMessage({type: "ready"});
    } else if (m.type === "scan") {
        const count = m.coords.length / 2;
        const results = new Array(count);
        // With `rings`, the horizon of each place was made on the graphics card; with `open`,
        // the horizon of its cell's open view too. With `high`, a place of a coarse grid: judged
        // also in the open view of its cell, from the highest ground in it (NaN: none).
        const n = m.ringCount;
        for (let k = 0; k < count; k++) {
            const ring = m.rings ? m.rings.subarray(k * n, (k + 1) * n) : null;
            const east = m.coords[2 * k], north = m.coords[2 * k + 1];
            const place = m.high
                ? judge.scanBoth(east, north, m.tauPx, m.quick, ring, m.high[2 * k], m.high[2 * k + 1], m.near,
                    m.open ? m.open.subarray(k * n, (k + 1) * n) : null)
                : judge.scan(east, north, m.tauPx, m.quick, ring);
            results[k] = brief(place);
        }
        self.postMessage({type: "done", id: m.id, results});
    } else if (m.type === "cells") {
        // Cells of a coarse grid, each judged again at several points in it (scanCell).
        const count = m.coords.length / 2;
        const results = new Array(count);
        for (let k = 0; k < count; k++) {
            results[k] = brief(judge.scanCell(m.coords[2 * k], m.coords[2 * k + 1], m.size, m.tauPx,
                {near: m.near, steps: m.steps, highSteps: m.highSteps}));
        }
        self.postMessage({type: "done", id: m.id, results});
    }
};

/** Three poses are all that the later stages start from. */
function brief(place) {
    return place ? {east: place.east, north: place.north, cost: place.cost, poses: place.poses.slice(0, 3)} : null;
}
