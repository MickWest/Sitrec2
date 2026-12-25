// Propeller drones with a rear engine. ../measuredAirframe.js explains the row layouts. The MQ-9A is measured on a side photograph and on the published
// NASA wing chords. The others share its layout: their outlines come from photographs, and the Shahed 129 plan from a silhouette drawing.
import {box, chinaStar, iranFlag, redStar, round, text, usStar} from "./markings.js";

// A tail panel at an angle: from (w, h) at its root to (W, H) at its tip.
const vee = (name, root, tip, thickness = .12) => ({name, mirror: true, rows: [[root[0], root[2], root[3], root[1], thickness], [(root[0] + tip[0] * 11) / 12, (root[2] + tip[2] * 11) / 12, (root[3] + tip[3] * 11) / 12, (root[1] + tip[1] * 11) / 12, thickness * .62], [tip[0], tip[2] + .08, tip[3] - .02, tip[1], thickness * .3]]});
const pusher = ({name, length, span, area, seam = "#7d888d", x, h, prop, blades = 3, spinner = .2, tail, ...own}) => ({
    name, length, span, area, seamColor: seam,
    propellers: [{name: "Propeller", at: [x, 0, h], diameter: prop, blades, turn: 25, direction: -1, hub: {radius: spinner * .6, height: .14, cuff: .08}, nosePaint: "radome", spinner: [[-tail, .005], [-tail * .85, spinner * .3], [-tail * .5, spinner * .7], [-tail * .15, spinner * .95], [.08, spinner]],
        rows: [[.16, .05, -.06], [.28, .08, -.1], [.6, .07, -.1], [.92, .04, -.07], [1, .01, -.05]]}],
    ...own,
});
const legs = (main, nose) => ({legs: [
    {name: "main gear", mirror: true, top: main[0], knee: main[1], axle: main[2], stub: main[1][1], radius: main[3], width: main[3] * .5, strut: main[3] * .2},
    {name: "Nose gear", top: nose[0], knee: nose[1], axle: nose[2], radius: nose[3], width: nose[3] * .55, strut: nose[3] * .22}]});

export const MQ9A = pusher({
    name: "MQ-9A Reaper", length: 10.9728, span: 20.1168, area: 23.5, seam: "#7d888d", x: 10.42, h: .12, prop: 2.79, tail: .55,
    body: {
        rings: [[0, .04, -.08, .0, .07, 1, 1], [.05, .16, -.14, .02, .15, 1, 1], [.23, .32, -.2, .06, .34, .95, 1], [.5, .45, -.25, .12, .55, .85, 1], [.75, .53, -.28, .18, .71, .8, 1], [1.27, .6, -.31, .24, .87, .75, 1], [1.7, .62, -.33, .26, .86, .75, 1], [2.2, .6, -.345, .24, .76, .78, 1], [3.1, .52, -.375, .16, .56, .85, 1], [4.2, .46, -.39, .08, .47, .9, 1],
            [6.4, .45, -.405, .02, .43, .9, 1], [7.8, .44, -.42, .0, .4, .92, 1], [8.6, .41, -.39, .02, .42, .95, 1], [9.5, .34, -.27, .08, .43, 1, 1], [10.3, .25, -.14, .12, .38, 1, 1], [10.38, .22, -.11, .12, .35, 1, 1]],
        frames: [[2.85], [7.4], [8.3]],
    },
    lofts: [
        {name: "Engine intake", painted: true, sides: 38, mouth: {depth: .5, lip: .03}, rings: [[7.72, -.28, .28, .4, .76, .9], [7.95, -.33, .33, .3, .85, .9], [8.6, -.36, .36, .2, .87, .92], [9.4, -.32, .32, .15, .76, .95], [10.2, -.24, .24, .1, .45, 1]]},
        {name: "Exhaust stub", mirror: true, material: "exhaust", sides: 22, rings: round([[9.2, .1], [9.75, .11]], .34, .28)},
        ...[1.75, 3.2, 4.4].map((w, i) => ({name: `Weapon pylon ${i + 1}`, mirror: true, sides: 14, rings: [[4.8, w - .02, w + .02, -.14, -.08, 1], [4.95, w - .05, w + .05, -.26, .04, .7], [5.75, w - .05, w + .05, -.26, .05, .6], [5.95, w - .02, w + .02, -.14, .0, 1]]})),
    ],
    turrets: [{name: "Sensor turret", at: [.98, 0, -.52], radius: .23}],
    probes: [{name: "Nose probe", from: [.05, 0, .06], to: [-.5, 0, .08], radius: .018, tip: .008, mirror: false}, {name: "Antenna mast", from: [2.75, 0, -.34], to: [2.75, 0, -.6], radius: .06, tip: .13, mirror: false}, {name: "Upper antenna", from: [3.55, 0, .5], to: [3.8, 0, .8], radius: .035, tip: .02, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.25, 4.78, 6.42, .16, .3], [.5, 4.8, 6.41, .16, .29], [5, 5.0, 6.12, .21, .19], [9.7, 5.2, 5.94, .26, .1], [10.0, 5.24, 5.93, .265, .06]]},
        {name: "Wingtip fence", mirror: true, plane: "side", rows: [[.02, 5.35, 5.95, 10.03, .02], [.27, 5.25, 5.93, 10.03, .03], [.5, 5.45, 5.95, 10.03, .02]]},
        vee("V-tail", [.25, .15, 8.25, 9.65], [3.38, 1.76, 8.95, 9.67], .15), {name: "Ventral fin", plane: "side", rows: [[-1.62, 9.0, 9.55, 0, .04], [-1.5, 8.85, 9.6, 0, .06], [-.2, 8.3, 9.68, 0, .12]]},
    ],
    outlets: [{at: [9.78, .34, .28], axis: [1, .3, 0], radius: .09, mirror: true}],
    gear: legs([[5.5, .3, -.3], [6.0, 1.3, -1.35], [6.1, 1.55, -1.55], .27], [[2.2, 0, -.3], [2.15, 0, -1.3], [2.05, 0, -1.6], .22]),
    lines: [{on: "body", paths: [box(3.2, 4.5, -.1, .3), [[.4, -.1], [2.85, -.12]], [[7.4, .1], [8.3, .1]]]}, {on: "Wing", width: .014, paths: [[[6.0, .6], [5.75, 5], [5.72, 9.6]], [[5.78, 5.6], [6.08, 5.6]]]}, {on: "V-tail", width: .012, paths: [[[9.27, .5], [9.46, 3.2]]]}],
    markings: [{on: "body", at: [7.0, .02], size: .32, shapes: usStar("#5d676c", "#a9b1b4")}, {on: "V-tail", at: [9.05, 2.1], size: .28, shapes: text("CH", "#4c565b", .16, .66)}],
    lights: {wing: [5.5, 10.05, .28], landing: [2.1, .05, -.36], tail: [9.7, 0, -.8], upper: [6.6, 0, .45], lower: [6.6, 0, -.42], nose: [2.4, 0, -.36]},
    brand: {on: "Wing", limits: [.8, 9.5], word: [5.9, 2.9, .1], globe: [5.25, 2.3, .13]},
});
export const WINGLOONG2 = pusher({
    name: "Wing Loong II", length: 11, span: 20.5, area: 24, x: 10.5, h: .1, prop: 2.5, tail: .5,
    body: {
        rings: [[0, .1, -.3, -.24, -.18, .8, .9], [.06, .24, -.35, -.22, -.06, .7, .9], [.3, .4, -.39, -.16, .2, .6, .95], [.7, .52, -.42, -.08, .5, .55, 1], [1.2, .6, -.44, .0, .74, .55, 1], [1.8, .63, -.45, .06, .84, .56, 1], [2.5, .61, -.45, .06, .8, .6, 1], [3.4, .55, -.45, .02, .62, .68, 1], [4.4, .48, -.45, -.02, .46, .78, 1],
            [6.6, .44, -.43, -.02, .38, .85, 1], [8.2, .4, -.38, .0, .36, .9, 1], [9.6, .3, -.22, .06, .36, 1, 1], [10.4, .22, -.12, .1, .32, 1, 1]],
        frames: [[2.9], [7.8]],
    },
    lofts: [
        {name: "Engine intake", painted: true, sides: 36, mouth: {depth: .5, lip: .03}, rings: [[8.0, -.24, .24, .36, .68, .9], [8.25, -.29, .29, .26, .76, .9], [9.0, -.31, .31, .18, .77, .92], [9.8, -.26, .26, .12, .62, .95], [10.38, -.21, .21, .1, .36, 1]]}, {name: "Exhaust stub", mirror: true, material: "exhaust", sides: 22, rings: round([[9.4, .09], [9.9, .1]], .3, .24)},
        ...[1.7, 2.8, 3.9].flatMap((w, i) => [{name: `Weapon pylon ${i + 1}`, mirror: true, sides: 14, rings: [[5.0, w - .02, w + .02, -.1, -.04, 1], [5.15, w - .05, w + .05, -.24, .08, .7], [5.9, w - .05, w + .05, -.24, .09, .6], [6.1, w - .02, w + .02, -.1, .04, 1]]}, {name: `Missile ${i + 1}`, mirror: true, material: "missile", sides: 20, rings: round([[4.55, .02], [4.65, .07], [4.8, .085], [6.3, .085], [6.35, .07]], w, -.34)}]),
        {name: "Upper antenna dome", painted: true, sides: 26, rings: [[5.2, -.08, .08, .34, .44, 1], [5.45, -.2, .2, .3, .54, 1], [5.9, -.2, .2, .3, .53, 1], [6.2, -.08, .08, .32, .42, 1]]},
    ],
    turrets: [{name: "Sensor turret", at: [1.45, 0, -.68], radius: .28}], probes: [{name: "Nose probe", from: [.05, 0, -.24], to: [-.7, 0, -.24], radius: .022, tip: .01, mirror: false}, {name: "Upper antenna", from: [3.6, 0, .55], to: [3.85, 0, .85], radius: .03, tip: .02, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.25, 4.85, 6.65, .16, .32], [.5, 4.9, 6.62, .16, .3], [3, 5.12, 6.38, .2, .24], [9.8, 5.6, 6.3, .33, .11], [10.18, 5.7, 6.3, .34, .06], [10.25, 5.9, 6.25, .34, .03]]},
        {name: "Winglet", mirror: true, plane: "side", rows: [[.32, 5.65, 6.3, 10.18, .05], [.85, 6.0, 6.4, 10.235, .03]]}, vee("V-tail", [.2, .15, 8.5, 9.85], [2.3, 2.0, 9.15, 9.9], .15), {name: "Ventral fin", mirror: true, plane: "side", rows: [[-.95, 9.1, 9.6, .5, .03], [-.15, 8.6, 9.75, .2, .07]]},
    ],
    outlets: [{at: [9.95, .3, .24], axis: [1, .3, 0], radius: .08, mirror: true}],
    gear: legs([[5.8, .3, -.32], [6.3, 1.25, -1.3], [6.4, 1.5, -1.5], .27], [[2.6, 0, -.4], [2.62, 0, -1.25], [2.52, 0, -1.55], .23]),
    lines: [{on: "body", paths: [[[.5, -.2], [2.9, -.2]], box(3.4, 4.6, -.15, .3), [[7.8, .0], [9.6, .05]]]}, {on: "Wing", width: .014, paths: [[[6.2, .6], [6.02, 5], [6.05, 9.8]]]}, {on: "V-tail", width: .012, paths: [[[9.45, .5], [9.6, 2.15]]]}],
    markings: [{on: "body", at: [7.1, .0], size: .32, shapes: chinaStar}, {on: "body", at: [3.0, .2], size: .2, shapes: text("WING LOONG II", "#33393c", .15, .72)}],
    lights: {wing: [5.95, 10.25, .34], landing: [2.4, .05, -.46], tail: [9.88, 2.25, 1.96], upper: [6.8, 0, .4], lower: [7.0, 0, -.43], nose: [2.9, 0, -.46]}, brand: {on: "Wing", limits: [.8, 9.6], word: [6.1, 2.9, .1], globe: [5.45, 2.3, .13]},
});
export const CH4B = pusher({
    name: "CH-4B", length: 8.5, span: 18, area: 18, x: 8.12, h: .06, prop: 1.9, tail: .38, spinner: .16,
    body: {
        rings: [[0, .05, -.1, -.04, .02, 1, 1], [.05, .16, -.17, -.03, .1, 1, 1], [.25, .3, -.24, .02, .3, .9, 1], [.6, .42, -.28, .08, .52, .8, 1], [1.05, .48, -.3, .13, .65, .76, 1], [1.6, .48, -.31, .13, .64, .78, 1], [2.3, .42, -.32, .08, .48, .86, 1], [3.1, .37, -.33, .02, .36, .92, 1], [5, .35, -.33, .0, .32, .95, 1], [6.4, .33, -.31, .0, .31, .95, 1], [7.3, .26, -.2, .04, .29, 1, 1], [8.05, .18, -.1, .06, .23, 1, 1]],
        frames: [[2.2], [6.0]],
    },
    lofts: [{name: "Engine intake", painted: true, sides: 34, mouth: {depth: .4, lip: .025}, rings: [[6.3, -.18, .18, .3, .54, .9], [6.5, -.22, .22, .22, .6, .9], [7.1, -.23, .23, .15, .58, .92], [7.7, -.19, .19, .1, .42, .95], [8.04, -.17, .17, .06, .25, 1]]}, {name: "Exhaust stub", mirror: true, material: "exhaust", sides: 20, rings: round([[7.1, .06], [7.45, .065]], .25, .12)},
        ...[1.5, 2.6].flatMap((w, i) => [{name: `Weapon pylon ${i + 1}`, mirror: true, sides: 14, rings: [[3.9, w - .02, w + .02, -.08, -.02, 1], [4.0, w - .04, w + .04, -.2, .08, .7], [4.65, w - .04, w + .04, -.2, .09, .6], [4.8, w - .02, w + .02, -.08, .04, 1]]}, {name: `Missile ${i + 1}`, mirror: true, material: "missile", sides: 20, rings: round([[3.5, .02], [3.6, .06], [3.75, .075], [5.1, .075], [5.15, .06]], w, -.28)}])],
    turrets: [{name: "Sensor turret", at: [1.15, 0, -.5], radius: .22}], probes: [{name: "Nose probe", from: [.05, 0, -.04], to: [-.45, 0, -.04], radius: .015, tip: .008, mirror: false}, {name: "Upper antenna", from: [5.4, 0, .3], to: [5.45, 0, .62], radius: .04, tip: .03, mirror: false}, {name: "Rear upper antenna", from: [4.6, 0, .3], to: [4.65, 0, .6], radius: .04, tip: .03, mirror: false}],
    panels: [{name: "Wing", mirror: true, rows: [[.2, 3.75, 5.12, .16, .25], [.4, 3.78, 5.1, .16, .24], [3, 3.95, 4.88, .19, .18], [8.7, 4.25, 4.82, .27, .09], [8.95, 4.35, 4.82, .275, .05], [9, 4.5, 4.78, .275, .025]]}, vee("V-tail", [.18, .12, 6.55, 7.6], [1.75, 1.6, 7.0, 7.6], .12), {name: "Ventral fin", mirror: true, plane: "side", rows: [[-.72, 7.0, 7.4, .34, .025], [-.12, 6.7, 7.5, .14, .06]]}],
    outlets: [{at: [7.5, .25, .12], axis: [1, .3, 0], radius: .05, mirror: true}], gear: legs([[4.4, .25, -.25], [4.8, 1.0, -1.0], [4.88, 1.2, -1.18], .21], [[1.9, 0, -.28], [1.9, 0, -.95], [1.84, 0, -1.22], .17]),
    lines: [{on: "body", paths: [[[.4, -.1], [2.2, -.1]], box(2.5, 3.5, -.12, .2)]}, {on: "Wing", width: .012, paths: [[[4.72, .5], [4.6, 5], [4.62, 8.7]]]}],
    markings: [{on: "body", at: [5.6, .0], size: .24, shapes: chinaStar}, {on: "body", at: [3.2, .1], size: .15, shapes: text("CH-4", "#33393c", .16, .7)}], lights: {wing: [4.6, 9, .275], landing: [1.8, .04, -.31], tail: [7.6, 1.72, 1.58], upper: [5.2, 0, .33], lower: [5.4, 0, -.33], nose: [2.1, 0, -.32]}, brand: {on: "Wing", limits: [.7, 8.5], word: [4.65, 2.4, .08], globe: [4.15, 1.9, .1]},
});
export const ORION = pusher({
    name: "Orion", length: 8, span: 16, area: 14, x: 7.62, h: .16, prop: 1.9, blades: 2, tail: .38, spinner: .17,
    body: {
        rings: [[0, .05, -.24, -.18, -.12, .9, 1], [.05, .16, -.29, -.17, -.03, .8, 1], [.25, .3, -.32, -.12, .15, .7, 1], [.6, .4, -.33, -.05, .3, .65, 1], [1.05, .43, -.33, .0, .37, .65, 1], [1.65, .38, -.31, .02, .34, .72, 1], [2.3, .3, -.27, .03, .29, .82, .95], [3.2, .28, -.24, .04, .29, .85, .9], [5.2, .26, -.2, .05, .29, .88, .9], [6.2, .25, -.15, .09, .33, .92, 1], [6.9, .25, -.12, .14, .4, .95, 1], [7.55, .19, -.04, .16, .36, 1, 1]],
        splits: [{at: 1.62, before: ["Nose cover", "radome"]}], frames: [[1.62], [2.6], [5.6]],
    },
    lofts: [{name: "Engine intake", painted: true, sides: 32, mouth: {depth: .3, lip: .02}, rings: [[6.25, -.13, .13, -.36, -.16, .8], [6.4, -.17, .17, -.4, -.1, .8], [7.0, -.17, .17, -.34, -.02, .85], [7.45, -.12, .12, -.16, .08, .95]]}, {name: "Wing fairing", painted: true, sides: 36, rings: [[3.3, -.2, .2, .1, .3, 1], [3.8, -.34, .34, .02, .38, .8], [4.8, -.34, .34, .02, .38, .8], [5.5, -.2, .2, .08, .31, 1]]}, {name: "Satellite antenna fairing", painted: true, sides: 26, rings: [[5.3, -.12, .12, -.5, -.38, 1], [5.45, -.22, .22, -.58, -.34, .7], [5.8, -.22, .22, -.58, -.34, .7], [5.95, -.12, .12, -.5, -.38, 1]]}],
    turrets: [{name: "Sensor turret", at: [1.45, 0, -.56], radius: .23}], probes: [{name: "Antenna strut", from: [5.65, 0, -.15], to: [5.62, 0, -.4], radius: .08, tip: .09, mirror: false, material: "body"}],
    panels: [{name: "Wing", mirror: true, rows: [[.2, 3.6, 4.95, .24, .24], [.4, 3.62, 4.92, .24, .23], [3, 3.75, 4.72, .27, .17], [7.6, 3.95, 4.62, .34, .09], [7.95, 4.05, 4.62, .345, .05], [8, 4.2, 4.58, .345, .025]]}, vee("V-tail", [.18, .25, 5.95, 7.25], [1.6, 1.9, 6.95, 7.55], .13)],
    outlets: [{at: [7.45, .12, .0], axis: [1, .3, -.3], radius: .05, mirror: true}], gear: legs([[4.5, .22, -.15], [4.62, .92, -.95], [4.7, 1.1, -1.13], .2], [[1.85, 0, -.28], [1.95, 0, -.9], [1.98, 0, -1.17], .16]),
    lines: [{on: "body", paths: [[[2.0, .15], [3.4, .18]], box(2.8, 3.4, -.12, .1)]}, {on: "Wing", width: .012, paths: [[[4.6, .5], [4.42, 4], [4.4, 7.6]]]}, {on: "V-tail", width: .012, paths: [[[6.95, .4], [7.25, 1.5]]]}],
    markings: [{on: "V-tail", at: [6.95, 1.15], size: .32, shapes: redStar}, {on: "body", at: [2.75, .05], size: .16, shapes: text("ORION", "#33393c", .16, .7)}], lights: {wing: [4.35, 8, .345], landing: [1.8, .04, -.31], tail: [7.5, 1.58, 1.88], upper: [5.0, 0, .32], lower: [4.8, 0, -.22], nose: [2.2, 0, -.29]}, brand: {on: "Wing", limits: [.7, 7.5], word: [4.5, 2.2, .08], globe: [4.0, 1.75, .1]},
});
export const SHAHED129 = pusher({
    name: "Shahed 129", length: 8, span: 14.2, area: 13, seam: "#7b6a48", base: "#c9ad78", belly: {color: "#a9aca8", line: [[0, .02], [8, .02]], soft: .02, wings: false}, x: 7.72, h: .1, prop: 1.5, tail: .28, spinner: .14,
    body: {
        rings: [[0, .04, -.05, .0, .05, 1, 1], [.04, .12, -.13, .0, .13, 1, 1], [.2, .22, -.23, .0, .23, 1, 1], [.5, .3, -.29, .01, .33, 1, 1], [.95, .34, -.32, .02, .38, 1, 1], [1.6, .345, -.33, .02, .38, 1, 1], [3.0, .335, -.32, .02, .35, 1, 1], [5.2, .32, -.29, .03, .34, 1, 1], [6.3, .3, -.24, .06, .34, 1, 1], [7.0, .24, -.12, .09, .3, 1, 1], [7.62, .15, -.03, .1, .23, 1, 1]],
        frames: [[1.1], [2.6], [6.0]],
    },
    lofts: [{name: "Engine cowl", painted: true, sides: 30, mouth: {depth: .3, lip: .02}, rings: [[6.0, -.17, .17, .24, .46, .8], [6.2, -.2, .2, .2, .5, .8], [6.9, -.19, .19, .16, .46, .85], [7.5, -.14, .14, .1, .3, .95]]}, {name: "Belly rail", painted: true, sides: 20, rings: [[1.3, -.06, .06, -.42, -.32, .8], [1.45, -.1, .1, -.45, -.3, .5], [2.9, -.1, .1, -.42, -.28, .5], [3.0, -.06, .06, -.36, -.28, .8]]},
        ...[[1.15, 0]].flatMap(([w], i) => [{name: "Weapon rack", mirror: true, sides: 14, rings: [[3.85, w - .05, w + .05, -.22, .02, .7], [4.0, w - .2, w + .2, -.28, .1, .4], [4.8, w - .2, w + .2, -.28, .1, .4], [4.95, w - .05, w + .05, -.2, .02, .7]]}, ...[-.18, .18].map((d, k) => ({name: `Guided bomb ${k + 1}`, mirror: true, material: "missile", sides: 20, rings: round([[3.3, .02], [3.4, .07], [3.55, .085], [4.9, .085], [4.95, .06]], w + d, -.38)}))])],
    turrets: [{name: "Sensor turret", at: [.98, 0, -.42], radius: .2}], probes: [{name: "Nose probe", from: [.05, 0, 0], to: [-.42, 0, .02], radius: .013, tip: .007, mirror: false}],
    panels: [{name: "Wing", mirror: true, rows: [[.05, 3.6, 4.65, .27, .2], [.42, 3.62, 4.63, .3, .19], [3, 3.68, 4.6, .32, .16], [6.9, 3.84, 4.57, .36, .1], [7.06, 3.92, 4.56, .36, .05], [7.1, 4.05, 4.5, .36, .02]]}, vee("V-tail", [.2, .22, 6.42, 7.32], [2.1, 1.75, 6.58, 7.35], .11)],
    outlets: [{at: [7.5, .13, .06], axis: [1, .3, 0], radius: .05, mirror: true}], gear: legs([[4.2, .26, -.22], [4.32, .85, -.88], [4.38, 1.02, -1.05], .17], [[1.45, 0, -.3], [1.45, 0, -.8], [1.4, 0, -1.08], .16]),
    lines: [{on: "body", width: .02, paths: [[[.15, .02], [6.6, .02]]]}, {on: "body", paths: [box(.55, 1.3, .1, .3)]}, {on: "Wing", width: .012, paths: [[[4.4, .5], [4.38, 6.9]]]}],
    markings: [{on: "body", at: [1.75, .1], size: .17, shapes: text("129", "#26272a", .17, .7)}, {on: "V-tail", at: [6.95, 1.4], size: .2, shapes: iranFlag}], lights: {wing: [4.2, 7.1, .36], landing: [1.6, .04, -.35], tail: [7.3, 2.05, 1.72], upper: [5.0, 0, .35], lower: [5.2, 0, -.3], nose: [3.2, 0, -.33]}, brand: {on: "Wing", limits: [.7, 6.7], word: [4.5, 2.6, .07], globe: [4.0, 2.2, .09]},
});
// The Mohajer-6 has a short body with the propeller between two tail booms. Its side photograph gives the outline.
export const MOHAJER6 = pusher({
    name: "Mohajer-6", length: 5.67, span: 10, area: 8, seam: "#8d8b78", x: 4.3, h: .5, prop: 1.45, blades: 3, tail: .2, spinner: .13,
    body: {
        rings: [[0, .03, -.02, .02, .06, 1, 1], [.05, .09, -.035, .04, .12, 1, 1], [.25, .18, -.05, .1, .24, .9, 1], [.6, .26, -.05, .18, .38, .75, 1], [1.1, .32, -.05, .24, .52, .62, .9], [1.7, .35, -.05, .27, .58, .56, .8], [2.4, .36, -.055, .28, .61, .55, .75], [3.1, .36, -.08, .28, .63, .56, .75], [3.65, .34, -.11, .28, .63, .6, .78], [3.95, .3, -.04, .32, .62, .7, .8], [4.12, .22, .22, .44, .6, .9, .9]],
        frames: [[.95], [2.2], [3.3]],
    },
    lofts: [
        {name: "Wing fairing", painted: true, sides: 32, rings: [[2.05, -.2, .2, .5, .66, 1], [2.35, -.33, .33, .45, .77, .7], [3.3, -.33, .33, .45, .78, .7], [3.8, -.2, .2, .5, .68, .9]]},
        {name: "Tail boom", mirror: true, painted: true, sides: 24, rings: [[2.25, .98, 1.06, .62, .72, 1], [2.45, .92, 1.12, .57, .79, .8], [4.0, .93, 1.11, .59, .77, .8], [5.45, .95, 1.09, .62, .76, .9], [5.67, .99, 1.05, .66, .72, 1]]},
        {name: "Missile rail", mirror: true, sides: 14, rings: [[2.3, 1.78, 1.82, .5, .56, 1], [2.4, 1.76, 1.84, .4, .66, .7], [3.1, 1.76, 1.84, .4, .66, .6], [3.2, 1.78, 1.82, .5, .6, 1]]}, {name: "Guided missile", mirror: true, material: "missile", sides: 20, rings: round([[1.95, .02], [2.02, .06], [2.12, .076], [3.3, .076], [3.35, .06]], 1.8, .33)},
    ],
    turrets: [{name: "Sensor turret", at: [2.6, 0, -.2], radius: .17}], probes: [{name: "Nose probe", from: [.04, 0, .03], to: [-.22, 0, .03], radius: .01, tip: .006, mirror: false}, {name: "Antenna", from: [1.85, 0, -.04], to: [1.85, 0, -.28], radius: .012, tip: .04, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.2, 2.3, 3.25, .72, .16], [1.02, 2.33, 3.23, .725, .15], [3, 2.45, 3.12, .74, .11], [4.85, 2.55, 3.02, .755, .07], [4.97, 2.62, 3.0, .757, .04], [5, 2.7, 2.97, .757, .02]]},
        {name: "Tail fin", mirror: true, plane: "side", rows: [[.62, 4.35, 5.6, 1.02, .07], [.85, 4.55, 5.6, 1.02, .07], [1.52, 4.9, 5.62, 1.02, .05], [1.62, 5.0, 5.62, 1.02, .02]]}, {name: "High tailplane", mirror: true, rows: [[0, 4.98, 5.6, 1.58, .06], [1.05, 4.98, 5.6, 1.58, .06]]},
    ],
    outlets: [{at: [4.1, .2, .2], axis: [1, .4, -.2], radius: .04, mirror: true}], gear: legs([[2.9, .26, .0], [3.05, .72, -.52], [3.1, .86, -.66], .16], [[1.15, 0, -.03], [1.15, 0, -.5], [1.1, 0, -.7], .12]),
    lines: [{on: "body", paths: [[[.95, .3], [2.2, .32]], box(2.4, 3.1, .05, .35)]}, {on: "Wing", width: .01, paths: [[[3.0, 1.25], [2.9, 4.8]]]}], markings: [{on: "body", at: [1.55, .28], size: .13, shapes: text("P071A-020", "#26272a", .16, .66)}, {on: "body", at: [.75, .24], size: .07, shapes: iranFlag}],
    lights: {wing: [2.8, 5, .757], landing: [1.0, .03, -.05], tail: [5.6, 1.05, 1.55], upper: [3.0, 0, .77], lower: [3.4, 0, -.1], nose: [1.5, 0, -.05]}, brand: {on: "Wing", limits: [1.2, 4.7], word: [3.03, 2.3, .055], globe: [2.62, 2.05, .07]},
});
