// The Tu-95MS, read from a three-view line drawing at 49.13 m of length with the refueling probe. ../measuredAirframe.js explains the row layouts.
// x starts at the tip of the refueling probe and h at the middle of the nose radome. Paint and markings come from photographs.
import {pane, redStar, round, text} from "./markings.js";

const blade = [[.13, .1, -.1], [.25, .22, -.2], [.55, .25, -.24], [.88, .2, -.2], [.97, .1, -.14], [1, .02, -.08]];
const engines = [{x: 11.35, w: 6.28, h: .05, tag: "Inner"}, {x: 14.65, w: 12.2, h: -.1, tag: "Outer"}];

export const TU95MS = {
    name: "Tu-95MS", length: 49.13, span: 50.04, area: 290, seamColor: "#8f979a",
    body: {
        rings: [
            [2.05, .03, -.13, -.1, -.07, 1, 1], [2.12, .26, -.3, -.1, .1, 1, 1], [2.35, .52, -.45, -.08, .42, 1, 1], [2.8, .8, -.6, -.02, .78, 1, 1], [3.5, 1.06, -.74, .08, 1.08, .97, 1], [4.4, 1.23, -.82, .18, 1.28, .94, 1], [5.4, 1.3, -.84, .28, 1.4, .93, 1], [5.65, 1.31, -.84, .32, 1.55, .93, .97], [6.2, 1.33, -.84, .4, 1.86, .93, .96], [6.8, 1.35, -.83, .47, 1.94, .95, .98], [7.8, 1.355, -.82, .55, 1.94, 1, 1],
            [30, 1.355, -.82, .56, 1.94, 1, 1], [33, 1.28, -.72, .6, 1.92, 1, 1], [36, 1.16, -.5, .7, 1.9, 1, 1], [40, .97, -.16, .85, 1.86, 1, 1], [43, .84, .07, .95, 1.82, 1, 1], [45.4, .75, .28, 1.0, 1.72, .95, .95], [46.4, .62, .42, 1.0, 1.58, .9, .9], [47.2, .4, .62, 1.02, 1.42, .9, .9], [47.4, .2, .8, 1.03, 1.26, 1, 1]],
        splits: [{at: 3.9, before: ["Radome", "radome"]}], frames: [[7.0], [11.2], [27.8], [32.0], [40.6, -90, 20]],
    },
    lofts: [
        {name: "Chin radome", sides: 32, painted: true, rings: [[3.3, -.4, .4, -.82, -.5, 1], [3.8, -.75, .75, -1.02, -.4, .9], [5.0, -.85, .85, -1.1, -.4, .85], [6.4, -.75, .75, -1.02, -.4, .9], [7.0, -.35, .35, -.86, -.5, 1]]},
        ...engines.flatMap(({x, w, h, tag}, i) => [
            {name: `${tag} nacelle`, mirror: true, sides: 40, rings: [[x + 1.1, w - .52, w + .52, h - .52, h + .52, 1], [x + 1.25, w - .66, w + .66, h - .72, h + .66, 1], [x + 1.8, w - .78, w + .78, h - .88, h + .8, .95], [x + 3.5, w - .82, w + .82, h - .96, h + .92, .92], [x + 5.5, w - .82, w + .82, h - 1.0, h + .95, .92], [x + 7.2, w - .74, w + .74, h - .92, h + .85, .95], [x + 8.6, w - .5, w + .5, h - .7, h + .65, 1], [x + 9.4, w - .15, w + .15, h - .3, h + .3, 1]]},
            {name: `${tag} intake`, mirror: true, material: "dark", sides: 32, rings: round([[x + 1.07, .47], [x + 1.14, .47]], w, h)},
            {name: `${tag} oil cooler`, mirror: true, sides: 28, mouth: {depth: .6, lip: .04}, rings: [[x + 2.6, w - .36, w + .36, h - 1.38, h - .86, .7], [x + 3.2, w - .42, w + .42, h - 1.44, h - .7, .7], [x + 4.8, w - .4, w + .4, h - 1.36, h - .6, .8], [x + 6, w - .2, w + .2, h - 1.1, h - .6, 1]]},
            {name: `${tag} exhaust`, mirror: true, material: "exhaust", sides: 24, rings: [[x + 6.6, w + .5, w + .92, h - .55, h - .05, 1], [x + 7.0, w + .5, w + 1.02, h - .6, h - .02, 1], [x + 7.5, w + .5, w + 1.04, h - .6, h - .02, 1]]}, {name: `${tag} exhaust opening`, mirror: true, material: "dark", sides: 24, rings: [[x + 7.47, w + .56, w + 1.0, h - .56, h - .06, 1], [x + 7.52, w + .56, w + 1.0, h - .56, h - .06, 1]]},
        ]),
        {name: "Main gear pod", mirror: true, sides: 40, rings: [[19.4, 6.0, 6.55, -.3, .3, 1], [20.4, 5.7, 6.86, -.75, .62, .95], [22, 5.52, 7.05, -1.05, .72, .85], [24.5, 5.48, 7.1, -1.12, .66, .82], [26.2, 5.62, 6.96, -.95, .5, .88], [27.4, 5.95, 6.62, -.55, .2, 1], [27.95, 6.24, 6.32, -.2, -.05, 1]]},
        {name: "Dorsal antenna fairing", painted: true, sides: 20, rings: [[12.0, -.06, .06, 1.8, 1.96, 1], [12.3, -.13, .13, 1.8, 2.1, .7], [15.7, -.13, .13, 1.8, 2.1, .7], [16.0, -.06, .06, 1.8, 1.96, 1]]}, {name: "Rear antenna fairing", painted: true, sides: 20, rings: [[25.0, -.08, .08, 1.8, 1.97, 1], [25.3, -.18, .18, 1.8, 2.16, .7], [28.4, -.18, .18, 1.8, 2.16, .7], [28.8, -.08, .08, 1.8, 1.97, 1]]},
        {name: "Side antenna fairing", mirror: true, painted: true, sides: 20, rings: [[4.7, 1.2, 1.36, -.12, .08, 1], [5.2, 1.15, 1.48, -.2, .16, .8], [10.6, 1.15, 1.48, -.2, .16, .8], [11.2, 1.25, 1.38, -.1, .08, 1]]},
        {name: "Fin tip pod", painted: true, sides: 24, rings: [[46.7, -.05, .05, 9.12, 9.24, 1], [47.2, -.2, .2, 8.98, 9.38, 1], [48.4, -.22, .22, 8.96, 9.4, 1], [49.0, -.08, .08, 9.1, 9.28, 1], [49.13, -.02, .02, 9.17, 9.21, 1]]},
        {name: "Tail turret", painted: true, sides: 28, rings: [[45.6, -.55, .55, .75, 1.6, .9], [46.6, -.6, .6, .55, 1.55, .85], [47.4, -.5, .5, .6, 1.45, .85], [47.75, -.25, .25, .8, 1.25, 1]]},
        {name: "Fin root fairing", painted: true, sides: 24, rings: [[35.6, -.05, .05, 1.7, 1.93, 1], [38, -.3, .3, 1.6, 2.35, .95], [40.5, -.42, .42, 1.6, 2.9, .9], [44, -.42, .42, 1.5, 2.95, .9], [46.4, -.25, .25, 1.4, 2.7, .95], [47.1, -.08, .08, 1.6, 2.4, 1]]},
    ],
    windows: [
        {on: "front", points: [[.05, 1.5], [.05, 1.78], [.42, 1.74], [.48, 1.46]]}, {on: "front", points: [[.56, 1.44], [.5, 1.72], [.82, 1.56], [.92, 1.36]]}, {points: [[5.75, 1.28], [6.0, 1.62], [6.28, 1.72], [6.24, 1.26]]}, {points: pane(6.36, 6.85, 1.27, 1.7, .05)},
        ...[7.75, 9.9].map(x => ({points: pane(x, x + .45, 1.0, 1.36, .05)})), {points: pane(43.8, 44.4, .9, 1.4, .1)},
    ],
    tubes: [{name: "Refueling probe", radius: .075, mirror: false, material: "body", points: [[5.6, 0, 1.36], [4.5, 0, 1.4], [3.4, 0, 1.36], [.35, 0, 1.24]]}],
    probes: [{name: "Refueling probe tip", from: [.4, 0, 1.24], to: [.001, 0, 1.225], radius: .06, tip: .02, mirror: false}, ...[.16, .34].map((w, i) => ({name: `Tail gun ${i + 1}`, from: [47.6, w, 1.0], to: [48.9, w, 1.0], radius: .035, material: "hub"})), {name: "Roof antenna", from: [7.1, 0, 1.93], to: [7.3, 0, 2.38], radius: .07, tip: .03, mirror: false}, {name: "Fin antenna wire mast", from: [45.9, 0, 9.0], to: [45.9, 0, 9.9], radius: .03, tip: .015, mirror: false}, {name: "Belly antenna", from: [41.6, 0, -.05], to: [41.8, 0, -.6], radius: .1, tip: .06, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.9, 12.75, 21.1, 1.05, 1.35], [1.35, 13.08, 21.3, 1.04, 1.3], [6.3, 16.6, 23.62, .82, 1.0], [12.2, 20.9, 26.3, .54, .72], [24.3, 28.9, 31.8, .02, .28], [24.85, 29.4, 32.0, .0, .18], [25.02, 30.2, 31.95, -.01, .05]]},
        {name: "Tailplane", mirror: true, rows: [[.3, 40.3, 45.0, 2.0, .45], [.8, 40.8, 45.35, 2.02, .42], [7.1, 46.2, 48.9, 2.2, .16], [7.35, 46.6, 48.95, 2.21, .1], [7.42, 47.2, 48.9, 2.21, .04]]},
        {name: "Vertical fin", plane: "side", rows: [[1.7, 35.8, 46.4, 0, .3], [2.4, 38.6, 46.75, 0, .42], [2.95, 40.1, 46.95, 0, .46], [8.9, 45.85, 48.55, 0, .2], [9.3, 46.25, 48.6, 0, .14], [9.45, 46.7, 48.3, 0, .06]]},
        ...[[8.9, 1.25], [14.4, .95]].map(([w, top], i) => ({name: i ? "Outer wing fence" : "Inner wing fence", mirror: true, plane: "side", sharp: true, rows: [[top - .8, 19 + i * 3.9, 24.3 + i * 2.8, w, .05], [top, 19.6 + i * 3.8, 24.1 + i * 2.8, w, .04]]})),
    ],
    propellers: engines.flatMap(({x, w, h, tag}) => [
        {name: `${tag} front propeller`, mirror: true, at: [x, w, h], diameter: 5.6, blades: 4, turn: 10, direction: 1, hub: {radius: .4, height: .4, cuff: .16}, spinner: [[-.3, .46], [0, .44], [.35, .34], [.7, .16], [.85, .02]], rows: blade},
        {name: `${tag} rear propeller`, mirror: true, at: [x + .78, w, h], diameter: 5.6, blades: 4, turn: 52, direction: -1, hub: {radius: .46, height: .55, cuff: .16}, rows: blade}]),
    outlets: engines.map(({x, w, h}) => ({at: [x + 7.55, w + .78, h - .3], axis: [1, .2, 0], radius: .24, mirror: true})),
    gear: {legs: [
        ...[21.4, 22.9].flatMap((x, i) => [5.95, 6.65].map((w, j) => ({name: `main gear ${i * 2 + j + 1}`, mirror: true, top: [22.2, 6.3, -.8], knee: [22.2, 6.3, -2.2], axle: [x, w, -3.2], stub: 6.3, radius: .74, width: .42, strut: .15}))),
        {name: "Nose gear", mirror: true, top: [7.6, 0, -.8], knee: [7.0, 0, -2.4], axle: [6.8, .32, -3.4], stub: 0, radius: .54, width: .34, strut: .13},
    ]},
    lines: [
        {on: "body", width: .02, paths: [[[3.95, .3], [7.0, .4]], [[13, .0], [27.6, .0]], [[20, -.6], [20, 1.6]], [[28, 1.2], [32, 1.2]], [[35.8, .4], [40.5, .5]], [[37, -.2], [37, 1.6]]]},
        {on: "Wing", width: .03, paths: [[[14.5, 1.8], [23, 13.3]], [[19.0, 1.6], [21.7, 5.4]], [[21.6, 7.3], [22.9, 9.0], [25.6, 14.3]], [[23.4, 15.9], [25.9, 14.7], [28.2, 17.9], [30.9, 24.2]], [[28.1, 17.9], [28.95, 17.9]], [[24.2, 14.8], [29.7, 24.0]]]},
        {on: "Tailplane", width: .025, paths: [[[44.0, 1.0], [48.1, 7.0]], [[41.9, 1.0], [46.9, 7.0]]]}, {on: "Vertical fin", width: .025, paths: [[[44.1, 3.1], [47.5, 8.9]], [[41.3, 3.1], [46.2, 8.4]]]},
    ],
    markings: [{on: "Vertical fin", at: [45.6, 6.2], size: 1.4, shapes: redStar}, {on: "Wing", at: [27.6, 19.6], size: 1.7, faces: [1, -1], shapes: redStar}, {on: "body", at: [9.6, .55], size: .7, shapes: text("22", "#b0282c", .16, .66)}, {on: "body", at: [35.0, .9], size: .55, shapes: text("RF-94128", "#3b464c", .14, .7)}],
    lights: {wing: [31.0, 25.0, -.01], landing: [6.9, .4, -1.4], tail: [49.13, 0, 9.19], upper: [20, 0, 1.96], lower: [20, 0, -.84], nose: [7.2, 0, -1.6]},
    brand: {on: "Wing", limits: [14.6, 24.5], word: [27.2, 17.6, .6], globe: [20.8, 9.6, .7]},
};
