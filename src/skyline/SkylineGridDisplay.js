// The search of "Match Skyline", drawn on the terrain in the main view.
//
// A match that comes out wrong asks one question first: did the search look in the right
// place, and what did it find there? This draws what the solver does, as it does it:
//
//   - the circle of the search radius;
//   - the FIRST GRID as a net of lines through the places that are tried. A place that is not
//     judged yet is grey. A judged place takes a color for its score: dark blue explains
//     nothing, through red and yellow, to white for the best place so far. On a wide search the
//     places that the short second pass leaves out stay grey;
//   - each REFINEMENT as a small three-by-three grid round each of the best places, at half the
//     spacing of the grid before it, in a color of its own;
//   - a green ring at the answer, as wide as the position is loose.
//
// The lines are always drawn over the terrain, not hidden by it. The heights come from the
// solver's own elevation data, which is not the mesh that the view draws at that moment, so
// lines that were tested against the mesh would go in and out of it.
//
// Before a run, `preview` draws the circle and the first grid that a run would try, in grey,
// on the app's elevation map: Search Radius and Grid Spacing can then be set by eye.
//
// This is in the lazy chunk, and it is plain scene objects, not a node: nothing here is saved.

import {BufferAttribute, BufferGeometry, Color, Group, Vector3} from "three";
import {SceneLineSegments} from "../SceneLines";
import {SceneLineMaterial} from "../SceneLineMaterial";
import {setAlwaysVisibleOverlay} from "../AlwaysVisibleOverlay";
import {GlobalScene} from "../LocalFrame";
import {LLAToECEFInto} from "../LLA-ECEF-ENU";
import {setRenderOne} from "../Globals";
import * as LAYER from "../LayerMasks";
import {groundUp} from "./SkylineTerrain.js";
import {firstGridPlaces} from "./SkylineSolve.js";

/** The lines are this far over the solver's ground, metres. */
const LIFT = 3;
/** No more than about this many pieces of line in the first grid: a 100 km search has half a
 *  million, more than a screen can show. Past it, only every second (third, ...) line is drawn. */
const MAX_SEGMENTS = 120000;
const PENDING = [0.42, 0.42, 0.42];
/** Score to color, worst to best. */
const RAMP = [[0.10, 0.14, 0.45], [0.75, 0.10, 0.10], [1.0, 0.85, 0.10], [1.0, 1.0, 1.0]];
/** One color for each refinement, coarsest first. */
const LEVEL_COLORS = ["#ff8a00", "#ff3df2", "#00e5ff", "#7dff5a"];
const CIRCLE_COLOR = "#ffffff";
const ANSWER_COLOR = "#30ff30";

// A "ground" is a function (east, north, lift, out) for a place of the search: it puts the
// latitude, longitude and the height `lift` metres over the ground into out, and gives false
// when the height of the ground there is not known (out then has the height `lift` over 0).

/** The solver's ground: its own elevation data, in its own frame. */
function solverGround(terrain) {
    return (east, north, lift, out) => {
        const up = groundUp(terrain, east, north);
        const known = Number.isFinite(up);
        terrain.frame.toLLA(east, north, (known ? up : 0) + lift, out);
        return known;
    };
}

/**
 * The app's ground, for a preview before any terrain of the search is loaded: the elevation
 * map that the app draws from (no raycast of the mesh).
 * @param {object} frame  a frame of SkylineGeodesy, at the centre of the search
 * @param {object} elevationMap  the terrain's elevation map (getElevationInterpolated)
 */
export function appGround(frame, elevationMap) {
    return (east, north, lift, out) => {
        frame.toLLA(east, north, 0, out);
        const h = elevationMap?.getElevationInterpolated(out[0], out[1]);
        const known = Number.isFinite(h);
        out[2] = (known ? h : 0) + lift;
        return known;
    };
}

function rampColor(t, out, at) {
    const s = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
    const k = Math.min(RAMP.length - 2, Math.floor(s)), f = s - k;
    for (let c = 0; c < 3; c++) out[at + c] = RAMP[k][c] + (RAMP[k + 1][c] - RAMP[k][c]) * f;
}

export class SkylineGridDisplay {
    constructor() {
        // The positions are kept RELATIVE to this group, which is put at the centre of the
        // search: the world is ECEF, and a float32 at 6.4e6 metres steps by half a metre.
        this.group = new Group();
        this.group.name = "SkylineSearchGrid";
        this.group.visible = false;
        GlobalScene.add(this.group);
        this.parts = [];            // every line object, for clear()
        this.first = null;          // {lines, colors, ends: Int32Array of place indices, cost}
        this.ground = null;         // see solverGround and appGround
        this.isPreview = false;     // what is drawn is a preview, not a run
        this.origin = new Vector3();
        this.scratch = new Vector3();
        this.lla = [0, 0, 0];
        this.shown = true;
    }

    setVisible(on) {
        this.shown = on;
        this.group.visible = on && this.parts.length > 0;
        setRenderOne(true);
    }

    clear() {
        for (const part of this.parts) {
            this.group.remove(part);
            part.geometry.dispose();
            part.sourceGeometry?.dispose();
            part.material.dispose();
        }
        this.parts = [];
        this.first = null;
        this.group.visible = false;
        setRenderOne(true);
    }

    dispose() {
        this.clear();
        GlobalScene.remove(this.group);
    }

    /** A place of the solver (metres east and north of the search centre) in the group's frame. */
    place(east, north, out, at) {
        if (!this.ground(east, north, LIFT, this.lla)) return false;
        LLAToECEFInto(this.lla[0], this.lla[1], this.lla[2], this.scratch);
        out[at] = this.scratch.x - this.origin.x;
        out[at + 1] = this.scratch.y - this.origin.y;
        out[at + 2] = this.scratch.z - this.origin.z;
        return true;
    }

    /** Line pieces from a flat list of positions, in one color or with a color for each end. */
    addLines(positions, {color = "#ffffff", colors = null, width = 1.5, opacity = 0.9} = {}) {
        const source = new BufferGeometry();
        source.setAttribute("position", new BufferAttribute(positions, 3));
        if (colors) source.setAttribute("color", new BufferAttribute(colors, 3));
        const material = new SceneLineMaterial(colors
            ? {vertexColors: true, linewidth: width, opacity, toneMapped: false}
            : {color: new Color(color), linewidth: width, opacity, toneMapped: false});
        const lines = setAlwaysVisibleOverlay(new SceneLineSegments(source, material));
        lines.layers.mask = LAYER.MASK_HELPERS;        // the main view only
        this.group.add(lines);
        this.parts.push(lines);
        this.group.visible = this.shown;
        return lines;
    }

    /** A circle on the ground, as line pieces. */
    addCircle(east, north, radius, options) {
        const steps = 96, positions = new Float32Array(steps * 6);
        let count = 0;
        for (let k = 0; k < steps; k++) {
            const a0 = 2 * Math.PI * k / steps, a1 = 2 * Math.PI * (k + 1) / steps;
            if (this.place(east + radius * Math.sin(a0), north + radius * Math.cos(a0), positions, count * 6)
                && this.place(east + radius * Math.sin(a1), north + radius * Math.cos(a1), positions, count * 6 + 3)) count++;
        }
        return this.addLines(positions.subarray(0, count * 6), options);
    }

    /**
     * What the solver does, as it does it (the `onGrid` callback of solveSkyline).
     * @param {object} event  {stage: "first"|"progress"|"refine"|"done", ...}
     * @param {object} terrain  the solver's terrain now: plan.terrain
     */
    handle(event, terrain) {
        this.ground = solverGround(terrain);
        this.isPreview = false;
        if (event.stage === "first") this.beginFirst(event);
        else if (event.stage === "progress") this.colorFirst();
        else if (event.stage === "refine") this.addLevel(event);
        else if (event.stage === "done") this.addAnswer(event);
        setRenderOne(true);
    }

    /** The first grid: lines between the places next to each other, east-west and north-south. */
    beginFirst({radius, spacing, coords, cost, cells, half, indexAt}) {
        this.clear();
        // The centre of the search, on the ground.
        this.ground(0, 0, 0, this.lla);
        LLAToECEFInto(this.lla[0], this.lla[1], this.lla[2], this.origin);
        this.group.position.copy(this.origin);
        this.group.updateMatrix();
        this.group.updateMatrixWorld();

        const count = coords.length / 2;
        if (count < 2 || !(radius > 0)) return;
        const side = 2 * half + 1;
        // Every `stride`-th line, so that the pieces stay under the limit.
        const stride = Math.max(1, Math.ceil(2 * count / MAX_SEGMENTS));
        // A place is put on the ground only when a line that is drawn uses it: past the limit,
        // most places are on no line.
        const world = new Float32Array(count * 3), known = new Uint8Array(count);   // 0 not yet, 1 placed, 2 no ground
        const placed = (k) => {
            if (!known[k]) known[k] = this.place(coords[2 * k], coords[2 * k + 1], world, 3 * k) ? 1 : 2;
            return known[k] === 1;
        };
        const positions = [], ends = [];
        const link = (a, b) => {
            if (b < 0 || !placed(a) || !placed(b)) return;
            positions.push(world[3 * a], world[3 * a + 1], world[3 * a + 2], world[3 * b], world[3 * b + 1], world[3 * b + 2]);
            ends.push(a, b);
        };
        for (let k = 0; k < count; k++) {
            const i = cells[2 * k], j = cells[2 * k + 1];
            // East along a row that is drawn, north along a column that is drawn.
            if (j % stride === 0 && i < half) link(k, indexAt[(j + half) * side + i + 1 + half]);
            if (i % stride === 0 && j < half) link(k, indexAt[(j + 1 + half) * side + i + half]);
        }
        const colors = new Float32Array(positions.length);
        const lines = this.addLines(Float32Array.from(positions), {colors, width: 1.2, opacity: 0.85});
        this.first = {lines, colors, ends: Int32Array.from(ends), cost};
        this.colorFirst();
        this.addCircle(0, 0, radius, {color: CIRCLE_COLOR, width: 1.5, opacity: 0.8});
    }

    /**
     * Before a run: the circle of the search radius and the first grid that a run would try,
     * in grey (nothing is judged yet), on the app's ground. A run draws over it.
     * @param {object} p
     * @param {function} p.ground   appGround(frame, elevationMap)
     * @param {number} p.radius     metres
     * @param {number} p.spacing    metres between places (firstGridSpacing)
     */
    preview({ground, radius, spacing}) {
        this.ground = ground;
        this.isPreview = true;
        if (!(radius > 0)) {
            this.clear();
            return;
        }
        const grid = firstGridPlaces(radius, spacing);
        this.beginFirst({radius, spacing, ...grid, cost: new Float32Array(grid.coords.length / 2).fill(NaN)});
        setRenderOne(true);
    }

    /** Color the first grid from the costs that are known now. */
    colorFirst() {
        const first = this.first;
        if (!first) return;
        const {colors, ends, cost} = first;
        // The best place so far is white, and a place that explains nothing is dark blue.
        let best = 1;
        for (let k = 0; k < cost.length; k++) if (cost[k] < best) best = cost[k];
        const span = Math.max(0.05, 1 - best);
        for (let e = 0; e < ends.length; e++) {
            const c = cost[ends[e]];
            if (c === c) {
                const t = (1 - Math.min(1, c)) / span;
                rampColor(t * t, colors, 3 * e);
            } else {
                colors[3 * e] = PENDING[0]; colors[3 * e + 1] = PENDING[1]; colors[3 * e + 2] = PENDING[2];
            }
        }
        first.lines.sourceGeometry.getAttribute("color").needsUpdate = true;
        first.lines.syncGeometry();
    }

    /** One refinement: a three-by-three grid round each parent place, at the new spacing. */
    addLevel({level, spacing, parents}) {
        const positions = new Float32Array(parents.length * 12 * 6);
        let count = 0;
        const piece = (e0, n0, e1, n1) => {
            if (this.place(e0, n0, positions, count * 6) && this.place(e1, n1, positions, count * 6 + 3)) count++;
        };
        for (const [east, north] of parents) {
            for (let a = -1; a <= 1; a++) {
                for (let b = -1; b < 1; b++) {
                    piece(east + b * spacing, north + a * spacing, east + (b + 1) * spacing, north + a * spacing);
                    piece(east + a * spacing, north + b * spacing, east + a * spacing, north + (b + 1) * spacing);
                }
            }
        }
        this.addLines(positions.subarray(0, count * 6), {color: LEVEL_COLORS[level % LEVEL_COLORS.length], width: 2});
    }

    /** The answer: a ring as wide as the position is loose (and never too small to see). */
    addAnswer({east, north, spread}) {
        this.addCircle(east, north, Math.max(15, spread ?? 0), {color: ANSWER_COLOR, width: 2.5, opacity: 1});
    }
}
