// City bus and coach. ../styledCar.js explains the curves. The doors are on the right side, for traffic on the right.
import {across, gap, plate} from "./parts.js";

const both = {numbered: true}, wrap = [[-.1, 0, 0], [.5, 0, 0], [.5, 4, 0], [-.1, 4, 0]], right = {sides: [-1]}, left = {sides: [1]};
const box = (w0, h0, w1, h1) => [[w0, h0, 0], [w1, h0, 0], [w1, h1, 0], [w0, h1, 0]];
const pane = (a, b, h0, h1, extra = {}) => ({on: "side", points: box(a, h0, b, h1), steps: 1, trim: false, ...extra});
const panes = (from, to, n, h0, h1, extra) => Array.from({length: n}, (_, i) => pane(from + i*(to - from)/n + .025, from + (i + 1)*(to - from)/n - .025, h0, h1, extra));
// A pair of glass doors in a dark frame.
const doors = (a, b, h0, h1) => ({glass: [[a + .06, (a + b)/2 - .03], [(a + b)/2 + .03, b - .06]].map(([x0, x1]) => pane(x0, x1, h0 + .1, h1 - .08, {name: "Door glass", ...right})), frame: {name: "Door frame", on: "side", sharp: true, points: [[a, h0], [b, h0], [b, h1], [a, h1]], material: "black", ...right}});
const wheel = {radius: .48, arch: .55, style: "truck", rim: .6, setback: .05, color: "#b9bfc3"};
const lamps = (h, extra = []) => [
    {name: "Headlamp", ...both, on: "front", points: [[.82, h], [1.02, h + .02], [1.12, h + .1], [1.1, h + .15], [.94, h + .14], [.82, h + .1]], material: "white", wrap}, {name: "Front indicator", ...both, on: "front", points: [[1.13, h + .06], [1.2, h + .12], [1.2, h + .24], [1.14, h + .18]], material: "amber", wrap},
    {name: "Lamp housing", on: "front", points: [[.76, h - .04], [1.06, h - .04], [1.22, h + .08], [1.23, h + .28], [1.1, h + .22], [.78, h + .16]], material: "housing", wrap}, ...extra];

const front = doors(.42, 1.62, .32, 2.45), middle = doors(5.4, 6.75, .32, 2.45), aft = doors(9.55, 10.8, .32, 2.45);
export const cityBus = {
    name: "City bus", length: 12, width: 2.55, height: 3.15, tumble: .006, sharp: [11.9],
    top: [[0, .6], [.01, .9], [.03, 1.25], [.06, 1.65], [.1, 2.05], [.15, 2.45], [.2, 2.7], [.27, 2.84], [.4, 2.92], [.7, 2.95], [11.4, 2.95], [11.75, 2.92], [11.87, 2.83], [11.92, 2.6], [11.945, 2.0], [11.965, 1.3], [11.985, .8], [12, .5]],
    edge: [[0, 1.0, .01], [.05, 1.1, .03], [.15, 1.14, .05], [.4, 1.15, .06], [1, 1.155, .06], [11.5, 1.155, .06], [11.9, 1.14, .05], [12, 1.05, .02]],
    belt: [[0, .66, .01], [.06, 1.02, .02], [.3, 1.08, .02], [11.7, 1.08, .02], [11.95, 1.05, .02], [12, .56, .01]],
    plan: [[0, .98, .62], [.01, 1.05, .7], [.03, 1.1, .75], [.08, 1.165, .8], [.16, 1.215, .85], [.3, 1.255, .9], [.5, 1.275, .9], [11.7, 1.275, .9], [11.85, 1.25, .9], [11.95, 1.2, .8], [12, 1.1, .6]],
    low: [[0, .42, .02], [.02, .34, .03], [.1, .29, .04], [.6, .28, .03], [11.3, .28, .03], [11.8, .4, .04], [12, .44, .03]],
    wheel: {...wheel, axles: [2.72, 8.6], front: 2.72, rear: 8.6, dual: true}, roof: [1.5, 10.5], cabin: [.1, 11.6],
    windows: [
        {on: "front", points: [[0, 1.08], [.7, 1.07], [1.06, 1.05], [1.15, 1.04, 0], [1.14, 1.6], [1.1, 2.36, 0], [.6, 2.41], [0, 2.42]]}, {on: "rear", points: [[0, 2.5], [.6, 2.49], [.98, 2.46, 0], [1.02, 2.1], [1.04, 1.66, 0], [.6, 1.65], [0, 1.65]]},
        pane(.44, 1.55, 1.0, 2.3, left), ...panes(1.75, 11.1, 7, 1.1, 2.35, left),
        ...front.glass, ...middle.glass, ...aft.glass, ...panes(1.75, 5.32, 3, 1.1, 2.35, right), ...panes(6.83, 9.47, 2, 1.1, 2.35, right),
    ],
    details: [
        ...lamps(.62), {name: "Destination sign", on: "front", single: true, sharp: true, points: [[-.72, 2.52], [.72, 2.52], [.72, 2.72], [-.72, 2.72]], material: "sign"}, across("Sign glass", [[1.05, 2.8], [1.09, 2.45]], "gloss"),
        front.frame, middle.frame, aft.frame, {name: "Window band", on: "side", sharp: true, points: [[.4, 1.04], [11.2, 1.04], [11.2, 2.41], [.4, 2.41]], material: "gloss"},
        {name: "Destination sign", on: "side", sharp: true, points: [[1.95, 2.47], [2.9, 2.47], [2.9, 2.62], [1.95, 2.62]], material: "sign", ...right},
        {name: "Tail lamp", ...both, on: "rear", points: box(1.0, 1.02, 1.14, 1.3), material: "red"}, {name: "Rear indicator", on: "rear", points: box(1.0, 1.32, 1.14, 1.5), material: "amber"}, {name: "Engine grille", on: "rear", single: true, points: [[-.8, 1.0, 0], [.8, 1.0, 0], [.8, .72, 0], [-.8, .72, 0]], material: "black"}, {on: "rear", sharp: true, path: [[.92, .6], [.92, 1.56], [0, 1.56]], width: .012}, plate(.56),
        {name: "Side vent", on: "side", sharp: true, points: [[10.95, .6], [11.55, .6], [11.55, .95], [10.95, .95]], material: "black", ...left},
        {on: "side", sharp: true, path: [[.5, .52], [2.1, .52]], width: .008}, ...[3.35, 4.4, 5.4, 6.75, 7.9, 9.3, 10.2].map(x => ({on: "side", sharp: true, path: [[x, .3], [x, 1.02]], width: .008})), {on: "side", sharp: true, path: [[3.35, .98], [7.95, .98]], width: .008},
    ],
    face: [across("Lower intake", [[.6, .52], [.56, .42]], "black"), plate(.56, true)],
    interior: {dash: [.75, 1.0], floor: .36, driver: .7, wheelTilt: -1.1, seats: [[1.7, .78, [.72]]], rows: {from: 2.6, to: 11.2, step: .82, at: [1.0, .54, -.54, -1.0], floor: .5, free: [[5.0, 7.2, -1], [9.2, 11.2, -1], [6.4, 7.6, 1]]}},
    mirror: [.12, 2.12, 1.7, 1.9], mirrorMaterial: "black", handles: [], wipers: [[.045, .95, 1.1, .085, .15, 1.45], [.045, .02, 1.1, .085, -.8, 1.4]], stripe: [[3.4, .55], [8, .55], [8, .75], [3.4, .75]],
    boxes: [{name: "Roof unit", size: [1.75, .19, 2.4], at: [3.6, 0, 3.04], material: "paint", single: true, round: .35}, {name: "Roof unit", size: [1.6, .17, 1.9], at: [8.9, 0, 3.03], material: "paint", single: true, round: .35}, {name: "Roof vent", size: [.7, .07, .7], at: [6.2, 0, 2.97], material: "plate", single: true, round: .4}],
};

const entry = doors(.62, 1.5, .4, 3.1), exit = doors(7.55, 8.35, .4, 3.1);
export const coach = {
    name: "Touring coach", length: 13, width: 2.55, height: 3.75, tumble: .008, sharp: [12.9],
    top: [[0, .62], [.015, .85], [.04, 1.1], [.07, 1.3], [.13, 1.7], [.22, 2.2], [.33, 2.7], [.45, 3.1], [.56, 3.34], [.7, 3.48], [.95, 3.58], [1.4, 3.625], [2.2, 3.635], [12.0, 3.635], [12.45, 3.6], [12.68, 3.48], [12.78, 3.22], [12.84, 2.7], [12.9, 1.9], [12.95, 1.2], [12.98, .8], [13, .55]],
    edge: [[0, .95, .01], [.05, 1.06, .03], [.13, 1.1, .07], [.33, 1.13, .11], [.56, 1.1, .13], [.95, 1.04, .13], [1.6, 1.03, .11], [12.2, 1.03, .11], [12.7, 1.03, .1], [12.9, 1.1, .05], [13, 1.0, .02]],
    belt: [[0, .68, .01], [.05, 1.1, .02], [.2, 1.6, .02], [.6, 1.68, .015], [12.6, 1.68, .015], [12.9, 1.6, .02], [13, .6, .01]],
    plan: [[0, .93, .64], [.01, 1.01, .7], [.03, 1.07, .8], [.08, 1.14, .9], [.16, 1.195, 1], [.3, 1.24, 1.1], [.55, 1.275, 1.15], [12.7, 1.275, 1.15], [12.85, 1.25, 1.1], [12.95, 1.2, .9], [13, 1.08, .65]],
    low: [[0, .42, .02], [.02, .34, .03], [.1, .29, .04], [.6, .28, .03], [12.3, .28, .03], [12.8, .4, .04], [13, .46, .03]],
    wheel: {...wheel, axles: [2.9, 9.3, 10.65], front: 2.9, rear: 10.65, radius: .5, arch: .565}, roof: [2.2, 11.5], cabin: [.12, 12.75],
    windows: [
        {on: "front", points: [[0, 1.42], [.7, 1.41], [1.02, 1.39], [1.13, 1.38, 0], [1.13, 2.0], [1.08, 3.0, 0], [.6, 3.1], [0, 3.13]]}, {on: "rear", points: [[0, 3.32], [.5, 3.3], [.84, 3.24, 0], [.94, 2.9], [1.0, 2.45, 0], [.5, 2.44], [0, 2.44]]},
        pane(.66, 1.6, 1.6, 2.9, left), ...panes(1.72, 12.3, 7, 1.78, 3.06, left), ...entry.glass, ...exit.glass, ...panes(1.6, 7.47, 4, 1.78, 3.06, right), ...panes(8.43, 12.3, 3, 1.78, 3.06, right),
    ],
    details: [
        ...lamps(.76), entry.frame, exit.frame, {name: "Window band", on: "side", points: [[.5, 1.62, 0], [.52, 2.4], [.68, 3.02], [1.0, 3.14], [2.2, 3.16], [12.0, 3.16], [12.52, 3.12, 0], [12.62, 1.72, 0], [2.2, 1.72], [1.2, 1.6]], material: "gloss"},
        {name: "Tail lamp", ...both, on: "rear", points: box(1.02, 1.25, 1.15, 1.75), material: "red"}, {name: "Rear indicator", on: "rear", points: box(1.02, 1.06, 1.15, 1.23), material: "amber"}, {on: "rear", sharp: true, path: [[.92, .7], [.92, 2.2], [0, 2.2]], width: .012}, {name: "Engine grille", on: "rear", single: true, points: [[-.75, 1.1, 0], [.75, 1.1, 0], [.75, .85, 0], [-.75, .85, 0]], material: "black"}, plate(.62),
        // The doors of the luggage hold.
        ...[3.62, 4.9, 6.2, 7.5, 8.42, 11.4, 12.2].map(x => ({on: "side", sharp: true, path: [[x, .32], [x, 1.5]], width: .01})), {on: "side", sharp: true, path: [[3.62, 1.5], [8.5, 1.5]], width: .01}, {on: "side", sharp: true, path: [[3.62, .5], [8.5, .5]], width: .01}, {name: "Side vent", on: "side", sharp: true, points: [[11.5, .7], [12.1, .7], [12.1, 1.3], [11.5, 1.3]], material: "black"},
    ],
    face: [across("Lower intake", [[.65, .58], [.6, .44]], "black"), across("Front panel", [[.8, 1.3], [.7, 1.12]], "gloss"), plate(.62, true)],
    interior: {dash: [.85, 1.35], floor: .75, driver: .68, wheelTilt: -1.0, seats: [[1.75, 1.2, [.7]]], rows: {from: 2.4, to: 12.0, step: .84, at: [.98, .52, -.52, -.98], floor: 1.35, free: [[7.3, 8.6, -1]]}},
    mirror: [.3, 2.5, 1.7, 2.1], mirrorMaterial: "black", handles: [], wipers: [[.08, .95, 1.44, .13, .1, 1.75], [.08, .02, 1.44, .13, -.8, 1.72]], stripe: [[3.6, .8], [9, .8], [9, 1.05], [3.6, 1.05]],
    boxes: [{name: "Roof unit", size: [1.9, .16, 2.6], at: [7.0, 0, 3.67], material: "paint", single: true, round: .4}],
};
