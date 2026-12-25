// The Atlantique 2, measured on a side photograph. ../measuredAirframe.js explains the row layouts. The published length includes the tail boom.
// The widths and the wing plan are estimates from photographs at other angles and the published span.
import {pane, roundel, round, text} from "./markings.js";

const ink = "#5d676c", france = roundel(["#96484c", 1], ["#c6ccce", .68], ["#4c5a78", .36]), loop = points => [...points, points[0]];

export const ATLANTIQUE2 = {
    name: "Atlantique 2", length: 33.63, span: 37.42, area: 120.3, seamColor: "#636e73",
    // The hull has two lobes: the wide pressure cabin above, and a narrower weapon bay below.
    body: {
        rings: [
            [0, .06, -.12, .0, .12, 1, 1], [.08, .32, -.42, .02, .4, 1, 1], [.3, .62, -.8, .04, .7, 1, 1], [.9, .98, -1.0, .1, 1.18, 1, 1], [1.7, 1.2, -1.16, .3, 1.62, .95, 1], [2.1, 1.28, -1.23, .45, 1.9, .9, .98], [2.7, 1.36, -1.32, .7, 2.44, .86, .97], [3.3, 1.42, -1.39, .9, 2.68, .84, .98], [4.4, 1.47, -1.49, 1.1, 2.8, .82, 1], [6, 1.5, -1.58, 1.18, 2.84, .82, 1],
            [15, 1.5, -1.62, 1.18, 2.86, .82, 1], [18.6, 1.49, -1.47, 1.2, 2.87, .84, 1], [21.3, 1.42, -1.04, 1.28, 2.85, .88, 1], [24, 1.24, -.36, 1.45, 2.76, .94, 1], [26.7, .92, .55, 1.68, 2.55, 1, 1], [28.4, .6, 1.12, 1.82, 2.38, 1, 1], [29.4, .4, 1.36, 1.9, 2.32, 1, 1]],
        frames: [[1.5], [4.0], [12.6], [18.4], [22.8, 0, 90]],
    },
    lofts: [
        {name: "Magnetic sensor boom", painted: true, sides: 24, rings: [[28.8, -.42, .42, 1.3, 2.32, 1], [30.5, -.33, .33, 1.48, 2.28, 1], [32.6, -.26, .26, 1.7, 2.26, 1], [33.4, -.2, .2, 1.8, 2.22, 1], [33.63, -.05, .05, 1.95, 2.08, 1]]},
        {name: "Engine nacelle", mirror: true, sides: 48, rings: [[4.05, 3.95, 4.85, -.3, .62, 1], [4.2, 3.74, 5.06, -.68, .85, .92], [5.4, 3.6, 5.2, -.98, 1.05, .82], [7.5, 3.6, 5.2, -1.02, 1.08, .8], [9.6, 3.68, 5.12, -.92, .95, .84], [11.6, 3.9, 4.9, -.62, .6, .92], [13.0, 4.2, 4.6, -.3, .22, 1]]},
        {name: "Nacelle intake", mirror: true, material: "dark", sides: 26, rings: [[4.15, 4.05, 4.75, -.62, -.32, .7], [4.22, 4.05, 4.75, -.66, -.3, .7]]}, {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 24, rings: round([[11.8, .32], [13.1, .3]], 4.4, .55)}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 22, rings: round([[13.09, .26], [13.12, .26]], 4.4, .55)},
        {name: "Side sensor fairing", mirror: true, painted: true, sides: 24, rings: [[1.3, .9, 1.15, -.42, -.1, 1], [1.7, .9, 1.42, -.62, .1, .7], [3.4, 1.0, 1.58, -.62, .1, .7], [4.2, 1.2, 1.45, -.42, -.1, 1]]},
        {name: "Wingtip pod", mirror: true, sides: 28, rings: round([[9.0, .05], [9.15, .2], [9.6, .28], [11.5, .28], [12.1, .2], [12.4, .06]], 18.42, 1.12)},
        {name: "Search radar", sides: 40, material: "radome", rings: [[4.4, -.3, .3, -1.75, -1.4, 1], [4.6, -.75, .75, -2.0, -1.3, .9], [5.4, -.95, .95, -2.12, -1.3, .85], [6.2, -.75, .75, -2.0, -1.3, .9], [6.4, -.3, .3, -1.75, -1.4, 1]]},
        {name: "Spine fairing", painted: true, sides: 22, rings: [[12.4, -.2, .2, 2.7, 2.88, .8], [12.6, -.4, .4, 2.7, 3.04, .6], [14.8, -.4, .4, 2.7, 3.04, .6], [15.0, -.2, .2, 2.7, 2.88, .8]]},
        {name: "Fin tip antenna", sides: 22, rings: [[25.2, -.05, .05, 8.4, 8.56, 1], [25.5, -.2, .2, 8.2, 8.72, 1], [26.2, -.16, .16, 8.2, 8.6, 1], [27.0, -.05, .05, 8.25, 8.4, 1]]},
        {name: "Dorsal fin", painted: true, sides: 24, rings: [[17.6, -.05, .05, 2.7, 2.9, 1], [20.5, -.14, .14, 2.6, 3.25, .9], [23.4, -.24, .24, 2.6, 3.98, .8], [25.5, -.26, .26, 2.5, 4.3, .8], [28.2, -.18, .18, 2.2, 3.2, .9]]},
    ],
    turrets: [{name: "Nose sensor turret", at: [.5, 0, -.9], radius: .3}],
    windows: [
        {on: "front", points: [[.04, 1.72], [.04, 2.22], [.46, 2.18], [.52, 1.68]]}, {on: "front", points: [[.58, 1.66], [.52, 2.14], [.86, 1.98], [.98, 1.54]]}, {points: [[1.95, 1.45], [2.3, 1.88], [2.44, 1.9], [2.36, 1.42]]}, {points: pane(2.44, 2.72, 1.42, 1.98, .1)}, {points: pane(2.8, 3.08, 1.42, 1.98, .1)}, {points: pane(18.48, 19.05, 1.35, 1.92, .27)}, {points: [[.12, -.25], [.12, .3], [.5, .5], [.5, -.25]]},
    ],
    probes: [{name: "Roof antenna", from: [3.0, 0, 2.55], to: [3.05, 0, 2.98], radius: .1, tip: .08, mirror: false}, {name: "Spine lamp mast", from: [11.0, 0, 2.8], to: [11.0, 0, 3.02], radius: .16, tip: .12, mirror: false}, {name: "Air data probe", from: [1.6, 1.1, 1.1], to: [1.2, 1.25, 1.1], radius: .025}, ...[16.2, 17.0].map((x, i) => ({name: `Belly antenna ${i + 1}`, from: [x, 0, -1.58], to: [x + .02, 0, -1.95], radius: .03, mirror: false}))],
    panels: [
        {name: "Wing", mirror: true, rows: [[.9, 6.9, 12.7, -.18, .85], [1.5, 7.05, 12.55, -.13, .8], [4.4, 7.6, 11.95, .1, .66], [9, 8.45, 11.45, .47, .46], [18.0, 9.95, 11.9, 1.08, .24], [18.4, 10.05, 11.85, 1.12, .2]]},
        {name: "Tailplane", mirror: true, rows: [[.3, 23.1, 27.1, 2.02, .4], [1.0, 23.3, 27.05, 2.1, .36], [5.85, 24.9, 26.7, 2.62, .17], [6.1, 25.1, 26.65, 2.65, .1], [6.17, 25.5, 26.5, 2.65, .04]]},
        {name: "Vertical fin", plane: "side", rows: [[2.2, 23.4, 28.65, 0, .5], [4.3, 24.15, 28.3, 0, .44], [8.0, 25.45, 27.7, 0, .24], [8.25, 25.55, 27.66, 0, .18], [8.32, 25.9, 27.5, 0, .06]]},
    ],
    propellers: [{name: "Propeller", mirror: true, at: [3.72, 4.4, .16], turn: 12, diameter: 4.88, blades: 4, hub: {radius: .25, height: .36, cuff: .18}, spinner: [[-.32, .46], [-.05, .45], [.2, .38], [.45, .25], [.62, .1], [.66, .01]], rows: [[.12, .12, -.12], [.22, .2, -.22], [.5, .2, -.28], [.88, .18, -.28], [1, .08, -.2]]}],
    outlets: [{at: [13.15, 4.4, .55], axis: [1, 0, 0], radius: .25, mirror: true}],
    gear: {legs: [
        ...[4.05, 4.75].map((w, i) => ({name: i ? "outer main wheel" : "inner main wheel", mirror: true, top: [10.6, 4.4, -.8], knee: [10.95, 4.4, -1.9], axle: [11.0, w, -2.62], stub: 4.4, radius: .56, width: .36, strut: .14, doors: i ? [[[9.6, 5.0, -.85], [12.2, 5.0, -.6], [12.1, 5.1, -1.35], [9.7, 5.1, -1.5]]] : []})),
        {name: "Nose gear", mirror: true, top: [1.75, 0, -1.1], knee: [1.7, 0, -2.1], axle: [1.65, .24, -2.8], stub: 0, radius: .38, width: .2, strut: .11, doors: [[[1.2, .35, -1.05], [2.4, .35, -1.25], [2.35, .45, -1.8], [1.25, .45, -1.7]]]},
    ]},
    lines: [
        {on: "body", width: .03, paths: [[[1.2, .55], [21.6, .55], [27.6, 1.45]]]}, {on: "body", paths: [loop(pane(11.95, 12.55, 1.1, 2.1, .1)), loop(pane(21.2, 22.2, .7, 2.0, .1)), [[12.7, .5], [12.7, -1.4]], [[15.3, .5], [15.3, -1.45]], loop([[7.6, -1.45], [15.3, -1.45], [15.3, -.8], [7.6, -.8]])]},
        {on: "Wing", width: .025, paths: [[[11.0, 1.7], [10.7, 4.2]], [[10.5, 5.0], [10.3, 11.6], [11.0, 17.8]], [[10.35, 11.5], [11.5, 11.5]]]}, {on: "Wing", paths: [[[8.4, 1.7], [9.3, 9], [10.5, 17.8]]]},
        {on: "Tailplane", width: .022, paths: [[[25.7, .9], [26.1, 5.9]]]}, {on: "Vertical fin", width: .022, paths: [[[27.0, 2.6], [26.65, 8.0]]]},
    ],
    markings: [{on: "body", at: [17.35, 1.15], size: .36, shapes: france}, {on: "body", at: [17.4, .15], size: .42, shapes: text("MARINE", ink, .14, .74)}, {on: "Vertical fin", at: [26.0, 6.6], size: .5, shapes: text("15", "#c6ccce", .16, .68)}, {on: "Wing", at: [10.1, 13.2], size: .62, faces: [1, -1], shapes: france}],
    lights: {wing: [9.2, 18.7, 1.12], landing: [2.6, .5, -1.32], tail: [33.63, 0, 2.0], upper: [9.2, 0, 2.87], lower: [16.2, 0, -1.62], nose: [3.8, 0, -1.48]},
    brand: {on: "Wing", limits: [2.2, 17.6], word: [10.6, 7.2, .4], globe: [9.0, 7.2, .5]},
};
