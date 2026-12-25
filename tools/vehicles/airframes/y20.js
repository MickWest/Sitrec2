// The Y-20A and the YY-20A tanker. Hull, fairings, fin and engine positions are measured on a side photograph, which shows the nose 3 degrees high.
// ../measuredAirframe.js explains the row layouts. The widths and the wing plan are estimates from photographs at other angles and published sizes.
import {pylon, turbofan} from "./engines.js";
import {chinaStar, pane, round, text} from "./markings.js";

const ink = "#c9cfd1", loop = points => [...points, points[0]];

const airframe = ({tanker, ...own}) => ({
    length: 47, span: 50, area: 310, seamColor: "#505a5f",
    body: {
        rings: [
            [0, .08, -.1, .0, .1, 1, 1], [.1, .34, -.38, .0, .36, 1, 1], [.35, .66, -.72, .02, .7, 1, 1], [.8, 1.04, -1.05, .06, 1.08, 1, 1], [1.4, 1.42, -1.33, .12, 1.42, 1, .98], [2.1, 1.78, -1.55, .2, 1.95, 1, .95], [2.8, 2.05, -1.7, .28, 2.45, 1, .95], [3.6, 2.28, -1.83, .36, 2.78, 1, .97], [5, 2.55, -1.98, .46, 3.02, 1, 1], [7, 2.72, -2.08, .54, 3.24, 1, 1], [9, 2.75, -2.12, .58, 3.36, 1, 1],
            [24, 2.75, -2.1, .6, 3.4, 1, 1], [27, 2.74, -1.85, .74, 3.42, .98, 1], [30, 2.66, -1.2, 1.05, 3.44, .95, 1], [33, 2.42, -.45, 1.45, 3.44, .94, 1], [36, 1.95, .38, 1.88, 3.4, .95, 1], [38, 1.45, .98, 2.12, 3.24, .97, 1], [39.4, .92, 1.45, 2.22, 2.96, 1, 1], [40.2, .4, 1.85, 2.24, 2.6, 1, 1], [40.45, .08, 2.12, 2.24, 2.34, 1, 1]],
        splits: [{at: 1.0, before: ["Radome", "radome"]}], frames: [[1.0], [3.7], [12.0, -80, 90], [26.6, -90, 90], [33.4, 0, 90]],
    },
    lofts: [
        {name: "Wing fairing", painted: true, sides: 48, rings: [[11.2, -.6, .6, 2.9, 3.4, 1], [12.6, -1.7, 1.7, 2.7, 3.85, .85], [14.6, -2.5, 2.5, 2.4, 4.28, .7], [18, -2.7, 2.7, 2.3, 4.42, .66], [22, -2.5, 2.5, 2.5, 4.2, .7], [25.5, -1.6, 1.6, 2.9, 3.75, .85], [28.5, -.5, .5, 3.2, 3.5, 1]]},
        {name: "Main gear fairing", mirror: true, painted: true, sides: 48, rings: [[10.6, 2.2, 2.75, -1.3, -.6, 1], [12.0, 1.8, 3.4, -1.9, -.1, .85], [14.5, 1.6, 3.95, -2.45, .2, .7], [18, 1.6, 4.15, -2.6, .25, .65], [22, 1.6, 3.95, -2.45, .1, .7], [25, 1.8, 3.4, -1.9, -.2, .85], [27, 2.1, 2.7, -1.35, -.6, 1]]},
        {name: "Belly gear fairing", painted: true, sides: 40, rings: [[11.5, -.8, .8, -2.35, -1.9, 1], [13.5, -2.2, 2.2, -2.72, -1.8, .7], [22, -2.2, 2.2, -2.72, -1.8, .7], [25.5, -.8, .8, -2.25, -1.8, 1]]},
        ...turbofan("Inner engine", {x: 11.9, w: 6.9, h: 1.0, r: 1.14, fan: 5.9, metal: ["#9a9b95", "#6b675f"]}), ...turbofan("Outer engine", {x: 14.8, w: 11.6, h: .75, r: 1.14, fan: 5.9, metal: ["#9a9b95", "#6b675f"]}),
        ...[[4.6, 24.6, 3.55], [7.6, 24.9, 3.3], [10.4, 25.2, 3.05], [13.6, 25.9, 2.78]].map(([w, x, h], i) => ({name: `Flap track fairing ${i + 1}`, mirror: true, sides: 16, rings: [[x - 4, w - .05, w + .05, h - .55, h - .4, 1], [x - 2.8, w - .2, w + .2, h - .95, h - .2, .9], [x - .5, w - .22, w + .22, h - .9, h - .15, .9], [x + 1.2, w - .05, w + .05, h - .5, h - .35, 1]]})),
        {name: "Fin tip bullet", painted: true, sides: 32, rings: [[37.6, -.05, .05, 9.7, 9.9, 1], [38.2, -.36, .36, 9.35, 10.3, 1], [40, -.5, .5, 9.2, 10.4, 1], [42.5, -.42, .42, 9.2, 10.15, 1], [44.2, -.1, .1, 9.45, 9.75, 1]]},
        ...tanker ? [...[[17.6, 1.5, "Refueling pod"]].flatMap(([w, h, name]) => [{name, mirror: true, sides: 28, rings: round([[20.8, .04], [21.1, .24], [21.8, .38], [24.4, .38], [25.4, .27], [25.7, .17]], w, h)}, {name: `${name} pylon`, mirror: true, sides: 14, rings: [[21.6, w - .04, w + .04, h + .3, h + .6, .8], [22.0, w - .12, w + .12, h + .3, h + 1.05, .6], [23.8, w - .12, w + .12, h + .3, h + 1.1, .6], [24.6, w - .04, w + .04, h + .3, h + .9, .8]]}]),
            {name: "Fuselage refueling fairing", painted: true, sides: 26, rings: [[27.0, .4, .7, -1.95, -1.6, 1], [27.6, .1, 1.0, -2.05, -1.2, .8], [29.6, .1, 1.0, -1.65, -.8, .8], [30.4, .4, .7, -1.2, -.8, 1]]}] : [],
    ],
    windows: [
        {on: "front", points: [[.07, 1.62], [.07, 2.22], [.85, 2.12], [.95, 1.54]]}, {on: "front", points: [[1.04, 1.52], [.94, 2.08], [1.42, 1.86], [1.6, 1.34]]}, {points: [[1.95, 1.18], [2.35, 1.82], [2.8, 1.96], [2.72, 1.22]]}, {points: [[2.86, 1.24], [2.94, 1.98], [3.5, 1.95], [3.5, 1.26]]},
        {points: pane(9.6, 10.0, 1.3, 1.75, .1)}, {points: pane(23.4, 23.8, 1.3, 1.75, .1)},
    ],
    probes: [{name: "Air data probe", from: [1.8, 1.55, .2], to: [1.45, 1.75, .2], radius: .03}, ...[7.0, 27.4, 29.4].map((x, i) => ({name: `Spine antenna ${i + 1}`, from: [x, 0, 3.24 + (i ? .2 : 0)], to: [x + .2, 0, 3.75 + (i ? .15 : 0)], radius: .09, tip: .05, mirror: false})), {name: "Belly antenna", from: [8.6, 0, -2.08], to: [8.75, 0, -2.5], radius: .09, tip: .05, mirror: false}, ...tanker ? [{name: "Pod hose drogue", from: [25.6, 17.6, 1.5], to: [26.2, 17.6, 1.5], radius: .1, tip: .24, material: "dark"}] : []],
    panels: [
        {name: "Wing", mirror: true, rows: [[1.4, 12.4, 24.1, 3.75, 1.5], [2.8, 13.2, 24.2, 3.65, 1.4], [6.9, 15.45, 24.5, 3.32, 1.05], [11.8, 18.15, 24.95, 2.92, .76], [18, 21.55, 26.8, 2.42, .52], [24.5, 25.15, 28.75, 1.9, .34], [24.9, 25.75, 28.85, 1.87, .18], [25, 26.4, 28.7, 1.86, .07]]},
        pylon("Inner", {w: 6.9, x: 12.9, chord: 5.5, bottom: 2.0, top: 3.2, sweep: 2.6, thickness: .42}), pylon("Outer", {w: 11.6, x: 15.8, chord: 5.2, bottom: 1.75, top: 2.82, sweep: 2.6, thickness: .42}),
        {name: "Tailplane", mirror: true, rows: [[.1, 38.9, 44.0, 9.95, .6], [1.5, 39.75, 44.15, 9.93, .52], [8.8, 44.6, 46.85, 9.6, .22], [9.1, 45.2, 47, 9.58, .09]]},
        {name: "Vertical fin", plane: "side", rows: [[2.8, 28.6, 38.5, 0, .7], [3.45, 31.0, 38.7, 0, .7], [4.6, 32.3, 39.3, 0, .66], [9.4, 36.6, 42.0, 0, .48], [10.3, 37.55, 42.4, 0, .36], [10.5, 38.2, 41.4, 0, .14]]},
    ],
    outlets: [[18.3, 6.9, 1.0], [21.1, 11.6, .75]].map(([x, w, h]) => ({at: [x, w, h], axis: [1, 0, 0], radius: .8, mirror: true})),
    gear: {legs: [
        ...[16.6, 18.1, 19.6].flatMap((x, i) => [2.1, 2.95].map((w, j) => ({name: `main wheel ${i * 2 + j + 1}`, mirror: true, top: [x, 2.5, -2.3], knee: [x, 2.52, -2.95], axle: [x, w, -3.5], stub: 2.52, radius: .62, width: .44, strut: .17}))),
        {name: "Nose gear", mirror: true, top: [4.4, 0, -1.8], knee: [4.0, 0, -2.8], axle: [3.85, .35, -3.6], stub: 0, radius: .52, width: .34, strut: .15, doors: [[[3.0, .6, -1.8], [5.4, .6, -2.0], [5.3, .75, -2.7], [3.1, .75, -2.7]]]},
    ]},
    lines: [
        {on: "body", paths: [loop(pane(6.6, 7.8, -.95, 1.15, .15)), loop(pane(9.4, 10.1, 1.1, 2.0, .12)), loop(pane(23.2, 24.0, 1.1, 2.0, .12)), loop(pane(24.6, 25.4, -.5, .7, .12)), [[26.6, -1.8], [36.6, .7]], [[27, 1.0], [38, 2.4]], [[11.4, 1.8], [22.8, 1.85]]]},
        {on: "Wing", width: .035, paths: [[[21.8, 3.0], [22.4, 11.8], [27.6, 24.2]], [[22.5, 12.0], [25.0, 12.1]], [[25.0, 17.8], [26.7, 17.8]]]}, {on: "Wing", paths: [[[15.0, 3.0], [19.7, 11.8], [26.2, 24.2]]]},
        {on: "Tailplane", width: .03, paths: [[[42.6, 1.6], [46.3, 8.7]]]}, {on: "Vertical fin", width: .03, paths: [[[36.6, 3.8], [40.4, 9.6]], [[38.6, 6.5], [40.3, 6.6]]]},
    ],
    lights: {wing: [26.9, 24.95, 1.87], landing: [4.3, .7, -1.9], tail: [40.45, 0, 2.24], upper: [16, 0, 4.42], lower: [17, 0, -2.75], nose: [6.4, 0, -2.08]},
    brand: {on: "Wing", limits: [3.2, 23.5], word: [23.3, 13.5, .85], globe: [20.0, 9.0, 1.25]},
    ...own,
});
const marks = number => [{on: "body", at: [30.4, 1.65], size: 1.25, shapes: chinaStar}, {on: "Vertical fin", at: [37.3, 6.2], size: .75, shapes: text(number, ink, .16, .68)}, {on: "Wing", at: [24.6, 19.0], size: 1.5, faces: [1, -1], shapes: chinaStar}];

export const Y20 = airframe({name: "Y-20A", markings: marks("20041")});
export const YY20 = airframe({name: "YY-20A", tanker: true, markings: marks("20144")});
