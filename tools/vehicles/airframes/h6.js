// The H-6K. Hull, wing, engine housings and tail come from a small three-view line drawing of the Tu-16, which it copies. ../measuredAirframe.js explains
// the row layouts. The rows are in drawing units: the published length and span set the scale. The radar nose, the larger intakes, the sensor turret,
// the pylons with their missiles, the paint and the markings follow photographs.
import {chinaStar, pane, round, text} from "./markings.js";

export const H6K = {
    name: "H-6K", length: 35.3, span: 31.6, area: 160, seamColor: "#5d686d",
    body: {
        rings: [
            [0, .1, -.13, 0, .13, 1, 1], [.1, .3, -.32, 0, .32, 1, 1], [.4, .56, -.6, 0, .54, 1, 1], [1, .82, -.86, 0, .72, 1, 1], [1.8, 1.0, -1.02, .02, .86, 1, 1], [2.6, 1.07, -1.1, .04, .98, 1, 1], [3.1, 1.08, -1.13, .06, 1.2, 1, 1.05], [3.7, 1.08, -1.14, .07, 1.44, 1, 1.05], [4.6, 1.08, -1.15, .07, 1.48, 1, 1], [6, 1.08, -1.15, .07, 1.36, 1, 1],
            [9, 1.08, -1.15, .07, 1.3, 1, 1], [12, .98, -1.15, .07, 1.3, 1, 1], [15, .8, -1.15, .07, 1.3, 1, 1], [19, .78, -1.13, .08, 1.3, 1, 1], [22, .86, -1.07, .11, 1.3, 1, 1], [25, .85, -.98, .16, 1.3, 1, 1], [28.4, .72, -.77, .26, 1.3, 1, 1], [31, .56, -.55, .33, 1.2, 1, 1], [33.4, .4, -.32, .32, .95, 1, 1], [34.4, .27, -.12, .33, .76, 1, 1], [34.8, .1, .12, .33, .54, 1, 1]],
        splits: [{at: 2.0, before: ["Radome", "radome"]}], frames: [[2.0], [6.1], [11.4], [22.0], [28.4]],
    },
    lofts: [
        {name: "Engine housing", mirror: true, painted: true, sides: 52, mouth: {depth: 1.2, lip: .07}, rings: [[9.9, .92, 2.42, -1.02, .78, .85], [10.2, .82, 2.52, -1.14, .9, .85], [11.4, .7, 2.52, -1.15, .95, .85], [13, .6, 2.35, -1.1, .95, .85], [15, .55, 2.3, -1.08, .95, .85], [17.5, .6, 2.46, -1.05, .95, .85], [19.6, .75, 2.45, -.95, .82, .92], [20.8, .95, 2.25, -.75, .58, 1]]},
        {name: "Exhaust duct", mirror: true, material: "metal", sides: 36, shades: [[20.6, "#7a7d7d"], [21.6, "#55524d"]], rings: round([[20.7, .62], [21.6, .52]], 1.6, -.09)}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 32, rings: round([[21.58, .47], [21.62, .47]], 1.6, -.09)},
        {name: "Housing tail", mirror: true, painted: true, sides: 32, rings: [[19.5, .5, 1.2, -.8, .85, 1], [21.5, .5, 1.05, -.7, .7, 1], [23.8, .5, .85, -.4, .5, 1]]},
        {name: "Gear pod", mirror: true, sides: 36, rings: round([[15.8, .04], [16.1, .28], [16.8, .5], [18.2, .64], [19.6, .58], [20.8, .32], [21.5, .05]], 4.4, -.12)},
        {name: "Dorsal fin", painted: true, sides: 24, rings: [[25, -.06, .06, 1.1, 1.33, 1], [26.5, -.2, .2, 1.1, 1.62, .9], [28.2, -.28, .28, 1.1, 1.95, .9], [31, -.26, .26, 1.0, 2.0, .9], [33.3, -.16, .16, .8, 1.9, .9], [34.2, -.06, .06, .9, 1.7, 1]]},
        ...[[5.95, 13.4, -.9], [8.1, 15.0, -1.1], [10.2, 16.5, -1.3]].flatMap(([w, x, h], i) => [
            {name: `Missile ${i + 1}`, mirror: true, material: "missile", sides: 26, rings: round([[x, .03], [x + .3, .2], [x + .9, .3], [x + 6.2, .3], [x + 6.7, .22]], w, h - .35)},
            {name: `Missile pylon ${i + 1}`, mirror: true, sides: 14, rings: [[x + 1.6, w - .04, w + .04, h - .12, h + .1, 1], [x + 2.0, w - .1, w + .1, h - .15, h + .75, .6], [x + 4.4, w - .1, w + .1, h - .15, h + .85, .6], [x + 4.9, w - .04, w + .04, h - .1, h + .7, 1]]}]),
        {name: "Belly blister", sides: 26, rings: [[2.8, -.1, .1, -1.2, -1.05, 1], [3.2, -.3, .3, -1.42, -1.0, .8], [4.0, -.3, .3, -1.42, -1.0, .8], [4.4, -.1, .1, -1.2, -1.05, 1]]},
        {name: "Data link fairing", painted: true, sides: 24, rings: [[7.2, -.1, .1, 1.2, 1.36, 1], [7.7, -.28, .28, 1.2, 1.62, .9], [8.8, -.28, .28, 1.2, 1.62, .9], [9.6, -.1, .1, 1.2, 1.34, 1]]},
    ],
    windows: [
        {on: "front", points: [[.05, 1.0], [.05, 1.3], [.4, 1.26], [.44, .96]]}, {on: "front", points: [[.5, .95], [.46, 1.24], [.68, 1.1], [.76, .86]]}, {points: [[3.05, .78], [3.25, 1.06], [3.75, 1.1], [3.8, .78]]}, {points: [[3.88, .8], [3.88, 1.08], [4.35, 1.06], [4.35, .8]]}, {points: pane(5.2, 5.7, .05, .35, .08)},
    ],
    turrets: [{name: "Sensor turret", at: [2.65, 0, -1.28], radius: .28}],
    probes: [{name: "Air data probe", from: [2.4, 1.0, .1], to: [2.0, 1.2, .1], radius: .025}, {name: "Spine beacon mast", from: [13.0, 0, 1.28], to: [13.0, 0, 1.42], radius: .08, mirror: false}, {name: "Tail lamp", from: [34.7, 0, .33], to: [35.0, 0, .33], radius: .06, tip: .03, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[1.0, 11.2, 17.9, .5, .95], [2.5, 12.55, 18.05, .4, .85], [5.6, 15.5, 19.6, .15, .62], [10, 18.65, 22.1, -.22, .4], [15.1, 22.3, 24.95, -.65, .22], [15.6, 22.9, 25.1, -.69, .14], [15.8, 23.8, 24.9, -.7, .05]]},
        {name: "Wing fence", mirror: true, plane: "side", rows: [[.05, 16.0, 20.0, 6.9, .04], [.42, 16.2, 19.9, 6.9, .04]]},
        {name: "Tailplane", mirror: true, rows: [[.1, 28.4, 32.6, 1.86, .35], [.95, 29.1, 32.9, 1.87, .32], [5.2, 33.5, 35.15, 1.9, .14], [5.45, 34.0, 35.2, 1.9, .06]]},
        {name: "Vertical fin", plane: "side", rows: [[1.6, 27.7, 33.1, 0, .5], [2.0, 28.1, 33.25, 0, .46], [6.5, 32.6, 34.95, 0, .22], [6.95, 33.2, 35.25, 0, .16], [7.1, 33.9, 35.3, 0, .07]]},
    ],
    outlets: [{at: [21.7, 1.6, -.09], axis: [1, .05, 0], radius: .45, mirror: true}],
    gear: {legs: [
        ...[-.75, .75].flatMap((d, i) => [4.0, 4.8].map((w, j) => ({name: `main wheel ${i * 2 + j + 1}`, mirror: true, top: [18.4, 4.4, -.4], knee: [18.6, 4.4, -1.9], axle: [18.6 + d, w, -2.55], stub: 4.4, radius: .5, width: .34, strut: .12}))),
        {name: "Nose gear", mirror: true, top: [5.8, 0, -1.0], knee: [5.5, 0, -1.9], axle: [5.4, .24, -2.6], stub: 0, radius: .45, width: .26, strut: .11, doors: [[[5.0, .45, -1.1], [7.0, .45, -1.1], [6.9, .6, -1.7], [5.1, .6, -1.7]]]},
    ]},
    lines: [
        {on: "body", paths: [[[6.1, .5], [9.8, .5]], [[22.0, .4], [28.4, .5]], [[24.1, -.9], [24.1, 1.0]], [[31.2, -.4], [31.2, 1.0]], [[2.1, .0], [6.0, .1]]]},
        {on: "Wing", width: .03, paths: [[[15.9, 2.6], [18.35, 5.6], [21.3, 9.7], [24.1, 15.3]], [[21.3, 9.7], [21.95, 9.7]]]}, {on: "Wing", paths: [[[13.6, 2.6], [16.2, 5.6], [23.0, 15.3]], [[16.2, 5.6], [18.35, 5.6]]]},
        {on: "Tailplane", width: .025, paths: [[[31.9, 1.1], [34.7, 5.2]]]}, {on: "Vertical fin", width: .025, paths: [[[31.6, 2.1], [34.35, 6.5], [34.85, 6.5]]]},
    ],
    markings: [{on: "Wing", at: [21.8, 11.6], size: .95, faces: [1, -1], shapes: chinaStar}, {on: "body", at: [26.2, .35], size: .8, shapes: chinaStar}, {on: "body", at: [8.0, -.2], size: .8, shapes: text("11097", "#a8343a", .16, .7)}],
    lights: {wing: [23.9, 15.8, -.7], landing: [5.0, .3, -1.18], tail: [35.0, 0, .33], upper: [13.0, 0, 1.45], lower: [14, 0, -1.18], nose: [7.4, 0, -1.18]},
    brand: {on: "Wing", limits: [3, 15], word: [20.4, 8.6, .6], globe: [17.2, 5.6, .9]},
};
