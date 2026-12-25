// The Mi-26, read from a three-view line drawing. ../measuredAirframe.js explains the row layouts. The rows are in drawing units: the published
// fuselage length sets the scale, and the rotor has its published diameter. The plan view is 11% larger than the others and shows the aircraft from below.
import {box, pane, redStar, round, text} from "./markings.js";

const loop = points => [...points, points[0]];

export const MI26 = {
    name: "Mi-26", length: 34.65, area: 8, base: "#8f9aa0", belly: {color: "#a9b9c1", line: [[0, -3.4], [17, -3.3], [24, -.6], [34, .2]], soft: .15}, seamColor: "#59646a",
    body: {
        rings: [
            [0, .1, -3.22, -3.1, -2.98, 1, 1], [.12, .36, -3.36, -3.09, -2.84, 1, 1], [.3, .58, -3.5, -3.07, -2.75, 1, 1], [.7, .9, -3.74, -3.02, -2.47, 1, 1], [1.2, 1.18, -3.93, -2.96, -2.2, 1, 1], [1.65, 1.38, -4.06, -2.9, -2.02, .98, .98], [1.95, 1.5, -4.13, -2.85, -1.5, .95, .95], [2.3, 1.62, -4.2, -2.8, -1.2, .92, .92], [3.1, 1.86, -4.31, -2.68, -.9, .85, .85], [4.1, 2.03, -4.36, -2.55, -.65, .78, .75], [5.5, 2.07, -4.37, -2.45, -.37, .75, .6], [6.9, 2.07, -4.37, -2.4, -.2, .75, .52],
            [16, 2.06, -4.36, -2.35, -.18, .75, .52], [17.4, 2.0, -4.33, -2.2, -.05, .75, .58], [18.5, 1.86, -4.02, -1.9, .3, .76, .68], [20, 1.58, -3.32, -1.35, .62, .78, .78], [22, 1.2, -2.0, -.6, .78, .82, .84], [23.7, .8, -.72, -.02, .82, .86, .88], [24.6, .58, -.42, .16, .84, .9, .9], [28, .47, -.34, .22, .86, .9, .9], [31, .35, -.26, .26, .86, .9, .9], [31.8, .1, -.05, .28, .6, 1, 1]],
        frames: [[1.25], [8.0, -90, 90], [13.5, 30, 90], [17.4, -90, 0], [24.4]],
    },
    lofts: [
        {name: "Engine deck", painted: true, sides: 56, rings: [[6.75, -1.55, 1.55, -.35, .72, .6], [7.0, -1.68, 1.68, -.4, .92, .5], [9.5, -1.75, 1.75, -.4, 1.08, .45], [12.5, -1.72, 1.72, -.4, 1.12, .48], [14.2, -1.5, 1.5, -.4, 1.2, .55], [15.8, -1.1, 1.1, -.3, 1.15, .7], [17, -.6, .6, .0, .86, .9]]},
        {name: "Rotor pylon", painted: true, sides: 44, rings: [[9.62, -1.0, 1.0, .8, 1.55, .5], [9.85, -1.12, 1.12, .8, 1.75, .5], [12, -1.15, 1.15, .8, 2.12, .55], [14, -1.05, 1.05, .8, 2.33, .6], [15.6, -.85, .85, .8, 2.37, .7], [16.3, -.62, .62, .9, 2.22, .8], [16.6, -.35, .35, 1.3, 1.95, 1]]},
        {name: "Oil cooler intake", material: "dark", sides: 28, rings: round([[9.58, .36], [9.64, .36]], 0, 1.32)},
        {name: "Dust separator", mirror: true, material: "hub", sides: 34, rings: round([[6.42, .06], [6.5, .36], [6.65, .52], [6.85, .6], [7.02, .62]], .92, .4)}, {name: "Engine intake", mirror: true, material: "dark", sides: 34, rings: round([[6.73, .72], [6.9, .74]], .92, .4)},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 30, rings: [[10.35, 1.5, 1.72, .1, .95, 1], [10.5, 1.5, 1.98, .0, 1.05, 1], [11.2, 1.5, 2.02, .0, 1.05, 1], [11.4, 1.5, 1.72, .1, .95, 1]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 26, rings: [[10.52, 1.8, 2.0, .12, .93, 1], [10.65, 1.8, 2.03, .08, .98, 1], [11.1, 1.8, 2.05, .08, .98, 1], [11.22, 1.8, 2.03, .12, .93, 1]]},
        {name: "Tail rotor gearbox", sides: 28, rings: [[32.5, -.5, .2, 3.95, 4.4, 1], [32.8, -.7, .26, 3.8, 4.58, .9], [33.7, -.72, .26, 3.75, 4.66, .9], [34.3, -.5, .22, 3.85, 4.5, .9], [34.65, -.1, .1, 4.0, 4.25, 1]]},
    ],
    windows: [
        {on: "front", points: [[-.33, -1.78], [-.32, -1.28], [.32, -1.28], [.33, -1.78]]}, {on: "front", points: [[.42, -1.8], [.38, -1.28], [.88, -1.38], [1.1, -1.95]]}, {points: [[1.98, -2.25], [2.38, -1.6], [2.98, -1.6], [2.98, -2.25]]}, {points: pane(3.55, 4.3, -2.28, -1.62, .08)}, {points: [[1.55, -2.18], [1.85, -1.66], [2.25, -1.62], [1.86, -2.25]]},
        ...[9.4, 12.12, 16.2].map(x => ({points: pane(x, x + .6, -2.55, -1.95, .3)})),
    ],
    probes: [{name: "Air data probe", from: [1.1, 1.1, -2.6], to: [.7, 1.25, -2.6], radius: .03}, {name: "Rotor head cap", from: [12.1, 0, 3.0], to: [12.1, 0, 3.68], radius: .36, tip: .28, material: "hub", mirror: false}, {name: "Rotor head plate", from: [12.1, 0, 2.62], to: [12.1, 0, 2.7], radius: 1.05, material: "hub", mirror: false}, {name: "Upper rotor head plate", from: [12.1, 0, 3.08], to: [12.1, 0, 3.16], radius: 1.0, material: "hub", mirror: false},
        {name: "Tail skid", from: [29.8, 0, .4], to: [31.4, 0, -1.05], radius: .09, mirror: false}, {name: "Tail skid strut", from: [31.45, 0, -.1], to: [31.45, 0, -1.05], radius: .06, mirror: false}, {name: "Tail skid foot", from: [31.4, 0, -1.05], to: [31.95, 0, -1.12], radius: .08, mirror: false}, {name: "Tail rotor shaft", from: [33.4, -.5, 4.15], to: [33.4, -1.05, 4.15], radius: .16, material: "hub", mirror: false}],
    panels: [
        {name: "Vertical fin", plane: "side", rows: [[-.15, 28.9, 31.6, 0, .45], [.85, 29.45, 32.35, 0, .44], [2.6, 30.98, 33.55, 0, .38], [4.0, 32.25, 34.5, 0, .32], [4.4, 32.6, 34.3, 0, .24]]},
        {name: "Tailplane", mirror: true, rows: [[.1, 29.0, 31.8, 1.28, .3], [2.5, 29.35, 31.78, 1.28, .2], [2.6, 29.5, 31.7, 1.28, .08]]},
    ],
    rotors: [
        {name: "Main rotor", at: [12.1, 0, 2.88], axis: [-.075, 0, 1], diameter: 32, blades: 8, turn: 6, direction: -1, cone: .03, hub: {radius: .62, height: .4, cuff: .3}, mast: {length: .9, radius: .34}, rows: [[.09, .16, -.16], [.13, .22, -.4], [.17, .26, -.62], [.96, .2, -.5], [1, .1, -.5]]},
        {name: "Tail rotor", at: [33.4, -1.1, 4.15], axis: [0, -1, 0], diameter: 7.6, blades: 5, turn: 10, pitch: 6, twist: -4, hub: {radius: .26, height: .36, cuff: .2}, rows: [[.14, .1, -.1], [.24, .16, -.28], [1, .14, -.24]]},
    ],
    outlets: [{at: [10.9, 2.05, .53], axis: [.25, 1, 0], radius: .46, mirror: true}],
    gear: {legs: [
        ...[2.18, 2.86].map((w, i) => ({name: i ? "outer main wheel" : "inner main wheel", mirror: true, top: [14.2, 2.0, -3.5], knee: [14.2, 2.52, -4.0], axle: [14.3, w, -4.72], stub: 2.52, radius: .56, width: .46, strut: .13, braces: i ? [[[12.9, 1.9, -3.65], [14.1, 2.48, -4.1]]] : []})),
        {name: "Nose gear", mirror: true, top: [4.3, 0, -4.2], knee: [4.4, 0, -4.6], axle: [4.5, .22, -4.95], stub: 0, radius: .33, width: .28, strut: .12},
    ]},
    lines: [{on: "body", width: .02, paths: [loop(pane(4.9, 5.95, -3.62, -1.78, .15)), loop(pane(15.15, 16.0, -3.62, -1.8, .15)), [[17.5, -4.2], [17.5, -3.85], [22.4, -.45]], [[20.0, -2.05], [20.6, -3.0]], [[13.5, -.36], [22.4, -.4]], ...[8.2, 8.8, 9.4].map(x => box(x, x + .35, .55, .8)), ...[8.2, 8.8].map(x => box(x, x + .35, .13, .38))]}],
    markings: [{on: "body", at: [26.6, .25], size: .55, shapes: redStar}, {on: "body", at: [19.0, -.75], size: .75, shapes: text("RF-95571", "#2f3a40", .15, .68)}, {on: "body", at: [7.2, -1.3], size: .8, shapes: text("80", "#a8272c", .17, .66)}],
    lights: {wing: [14.2, 2.55, -3.6], landing: [4.0, .8, -4.38], tail: [34.6, 0, 4.12], upper: [15.4, 0, 2.4], lower: [11, 0, -4.4], nose: [6, 0, -4.4]},
    brand: {on: "Tailplane", limits: [.4, 2.4], word: [31.0, 1.4, .2], globe: [30.2, .9, .24]},
};
