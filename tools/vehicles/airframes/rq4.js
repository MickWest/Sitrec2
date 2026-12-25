// The RQ-4B Global Hawk, measured on a side photograph. ../measuredAirframe.js explains the row layouts.
// The widths and the wing plan are estimates from photographs at other angles and the published span.
import {pane, text, usStar} from "./markings.js";

const ink = "#2f363a", loop = points => [...points, points[0]];

export const RQ4B = {
    name: "RQ-4B Global Hawk", length: 14.5, span: 39.9, area: 62, seamColor: "#59646a",
    body: {
        rings: [
            [0, .1, -.12, .02, .16, 1, 1], [.05, .26, -.27, .04, .38, 1, 1], [.2, .44, -.46, .08, .68, .95, 1], [.45, .6, -.63, .14, .98, .88, 1], [.95, .75, -.74, .24, 1.35, .8, 1], [1.75, .83, -.78, .32, 1.61, .74, 1], [2.6, .84, -.8, .32, 1.65, .72, 1], [3.6, .8, -.8, .28, 1.47, .72, 1], [5, .74, -.78, .2, 1.11, .72, .98], [6.3, .72, -.72, .14, .97, .72, .95],
            [8.2, .72, -.42, .16, .95, .72, .95], [10.5, .66, -.28, .2, .95, .74, .95], [12.3, .52, -.16, .28, .9, .8, .95], [13.4, .34, .12, .42, .84, .9, 1], [14.1, .14, .48, .6, .76, 1, 1], [14.25, .03, .58, .62, .68, 1, 1]],
        frames: [[4.95], [9.4]],
    },
    lofts: [
        {name: "Engine nacelle", painted: true, sides: 52, rake: .22, fade: 1.2, mouth: {depth: .9, lip: .05}, rings: [[7.05, -.52, .52, .98, 1.82, .85], [7.5, -.6, .6, .9, 1.98, .85], [8.6, -.64, .64, .8, 2.05, .85], [10.6, -.62, .62, .75, 2.05, .87], [12.2, -.5, .5, .75, 1.88, .92], [13.0, -.4, .4, .78, 1.62, .97]]},
        {name: "Exhaust opening", material: "dark", sides: 32, rings: [[12.99, -.34, .34, .84, 1.56, 1], [13.03, -.34, .34, .84, 1.56, 1]]},
        {name: "Belly antenna fairing", painted: true, sides: 34, rings: [[3.7, -.4, .4, -.92, -.7, .8], [4.0, -.6, .6, -1.02, -.65, .5], [6.6, -.6, .6, -1.0, -.6, .5], [7.4, -.45, .45, -.8, -.5, .8]]},
        {name: "Rear belly radome", painted: true, sides: 28, rings: [[10.0, -.2, .2, -.42, -.22, 1], [10.3, -.36, .36, -.62, -.2, .9], [10.9, -.3, .3, -.6, -.2, 1], [11.3, -.12, .12, -.36, -.18, 1]]},
        {name: "Rear skid fairing", painted: true, sides: 22, rings: [[11.9, -.24, .24, -.24, -.05, .7], [12.4, -.28, .28, -.4, .0, .5], [13.7, -.22, .22, -.02, .3, .7]]},
    ],
    turrets: [{name: "Nose sensor", at: [1.9, 0, -.8], radius: .3}],
    probes: [{name: "Air data probe", from: [.4, .5, .9], to: [.1, .62, 1.0], radius: .018}, {name: "Upper antenna", from: [8.9, 0, 2.04], to: [8.9, 0, 2.24], radius: .16, tip: .2, mirror: false}, {name: "Tail probe", from: [13.9, 2.45, 3.35], to: [13.2, 2.45, 3.35], radius: .02}, {name: "Wing probe", from: [7.6, 13, .33], to: [7.0, 13, .33], radius: .02}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.35, 6.0, 8.15, -.02, .34], [.75, 6.08, 8.1, .0, .32], [3.0, 6.32, 8.12, .06, .26], [10, 7.05, 8.42, .22, .19], [19.4, 8.02, 8.82, .44, .1], [19.85, 8.1, 8.8, .45, .07], [19.95, 8.35, 8.72, .45, .03]]},
        {name: "V-tail", mirror: true, rows: [[.08, 12.45, 13.9, .45, .22], [.3, 12.55, 14.0, .72, .22], [.62, 12.8, 14.12, 1.12, .2], [2.42, 13.55, 14.48, 3.4, .13], [2.5, 13.62, 14.5, 3.5, .06]]},
    ],
    outlets: [{at: [13.05, 0, 1.2], axis: [1, 0, .1], radius: .33}],
    gear: {legs: [
        ...[1.7, 1.98].map((w, i) => ({name: i ? "outer main wheel" : "inner main wheel", mirror: true, top: [7.8, 1.6, .0], knee: [7.95, 1.75, -.8], axle: [8.05, w, -1.42], stub: 1.84, radius: .24, width: .13, strut: .07, doors: i ? [[[7.6, 2.12, -.02], [8.3, 2.12, -.02], [8.28, 2.15, -.95], [7.65, 2.15, -.95]]] : []})),
        {name: "Nose gear", top: [3.2, 0, -.75], knee: [3.12, 0, -1.15], axle: [3.08, 0, -1.45], radius: .21, width: .14, strut: .06},
    ]},
    lines: [
        {on: "body", paths: [[[.4, -.3], [4.8, -.35]], [[5.0, .2], [7.0, .25]], loop(pane(7.6, 8.6, .0, .5, .06)), [[8.65, .3], [12.4, .35]], loop(pane(9.7, 11.0, 1.15, 1.65, .06))]},
        {on: "Wing", width: .014, paths: [[[7.75, 1.0], [7.85, 6], [8.6, 19.2]], [[7.85, 5.9], [8.2, 5.9]], [[8.1, 10.5], [8.42, 10.5]]]}, {on: "V-tail", width: .014, paths: [[[13.7, .7], [14.2, 2.35]]]},
    ],
    markings: [{on: "body", at: [10.0, 1.4], size: .5, shapes: usStar(ink, "#8d979b")}, {on: "body", at: [6.35, .42], size: .24, shapes: text("U.S. AIR FORCE", ink, .15, .72)}],
    lights: {wing: [8.4, 19.9, .45], landing: [3.0, .1, -.82], tail: [14.24, 0, .63], upper: [9.6, 0, 2.08], lower: [8.8, 0, -.4], nose: [2.6, 0, -.82]},
    brand: {on: "Wing", limits: [1.2, 19], word: [7.75, 5.4, .13], globe: [6.95, 4.2, .17]},
};
