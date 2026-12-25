// The Mi-28N, read from a small three-view line drawing. ../measuredAirframe.js explains the row layouts. x starts at the nose sensor.
// The rows are in drawing units: the published fuselage length sets the scale. The plan view is 15% smaller than the others and shows the aircraft from below. Paint comes from photographs.
import {box, pane, redStar, round, text} from "./markings.js";

const loop = points => [...points, points[0]];

export const MI28N = {
    name: "Mi-28N", length: 17.55, area: 4, base: "#5d6b52", camo: [{color: "#8b8161", size: 5.2, seed: 2.7, level: .45, soft: .06}], belly: {color: "#8fa9b5", line: [[0, -2.2], [4, -2.15], [9, -1.85], [15, -1.35], [17.5, -1.2]], soft: .05}, seamColor: "#3b4336",
    body: {
        rings: [
            [.95, .3, -1.95, -1.55, -1.15, 1, 1], [1.05, .45, -2.15, -1.62, -1.07, .9, .9], [1.35, .66, -2.31, -1.66, -.98, .75, .8], [1.75, .78, -2.34, -1.68, -.78, .65, .75], [2.15, .85, -2.34, -1.68, -.62, .6, .75], [2.6, .89, -2.34, -1.68, -.49, .58, .75], [3.15, .92, -2.34, -1.68, -.39, .56, .78], [3.3, .93, -2.34, -1.68, -.18, .56, .85], [3.55, .94, -2.34, -1.67, .05, .56, .9], [3.9, .95, -2.34, -1.66, .21, .56, .92], [4.6, .97, -2.34, -1.64, .32, .56, .95],
            [5.5, .98, -2.34, -1.62, .36, .56, .95], [7.0, .96, -2.33, -1.58, .32, .58, .95], [8, .88, -2.24, -1.5, .16, .62, .95], [8.8, .78, -2.08, -1.4, -.08, .68, .9], [9.35, .68, -1.94, -1.3, -.35, .74, .8], [9.6, .62, -1.88, -1.25, -.72, .78, .7], [11, .53, -1.77, -1.22, -.73, .8, .75], [13, .42, -1.63, -1.18, -.73, .85, .8], [15.0, .31, -1.49, -1.1, -.73, .9, .85], [15.9, .22, -1.44, -1.06, -.72, 1, 1], [16.3, .06, -1.25, -1.05, -.88, 1, 1]],
        frames: [[2.2, -90, 30], [3.25, -90, 40], [4.75, -90, 80], [9.48]],
    },
    lofts: [
        {name: "Nose sensor", sides: 32, material: "radome", rings: round([[0, .03], [.05, .13], [.18, .2], [.6, .21], [1.2, .24]], 0, -1.27)}, {name: "Nose shelf", painted: true, sides: 30, rings: [[.62, -.25, .25, -1.5, -1.08, .8], [1.0, -.42, .42, -1.62, -1.05, .7], [1.6, -.55, .55, -1.7, -.95, .7]]},
        {name: "Engine nacelle", mirror: true, painted: true, sides: 48, rings: [[4.95, .8, 1.4, -.85, -.22, 1], [5.05, .58, 1.6, -1.0, -.05, .85], [5.4, .5, 1.66, -1.05, .12, .75], [6.9, .5, 1.66, -1.05, .12, .72], [8.0, .5, 1.56, -1.04, .05, .78], [8.8, .45, 1.3, -.98, -.1, .85], [9.35, .4, .95, -.9, -.3, 1]]},
        {name: "Dust separator", mirror: true, material: "hub", sides: 34, rings: round([[4.7, .05], [4.76, .22], [4.9, .36], [5.1, .43], [5.3, .44]], 1.1, -.5)},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 28, rings: [[7.3, 1.35, 1.6, -.85, -.15, .9], [7.45, 1.35, 1.92, -1.02, -.12, .8], [8.0, 1.3, 1.95, -1.06, -.15, .8], [8.2, 1.3, 1.6, -.9, -.25, .9]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 24, rings: [[7.5, 1.6, 1.94, -.95, -.25, .8], [7.6, 1.6, 1.965, -.98, -.2, .8], [7.95, 1.6, 1.965, -1.0, -.2, .8], [8.02, 1.6, 1.94, -.97, -.25, .8]]},
        {name: "Side fairing", mirror: true, painted: true, sides: 30, rings: [[1.65, .6, .85, -1.9, -1.72, .9], [1.8, .6, 1.08, -2.04, -1.6, .7], [3.5, .6, 1.12, -2.04, -1.6, .65], [3.68, .6, .95, -1.92, -1.7, .9]]}, {name: "Rear side fairing", mirror: true, painted: true, sides: 30, rings: [[4.9, .7, .95, -2.25, -1.9, .6], [5.0, .7, 1.12, -2.31, -1.83, .4], [6.9, .7, 1.12, -2.31, -1.83, .4], [7.0, .7, .95, -2.25, -1.9, .6]]},
        {name: "Rotor pylon", painted: true, sides: 32, rings: [[4.4, -.25, .25, .1, .34, 1], [5.0, -.42, .42, .1, .62, .7], [5.3, -.46, .46, .1, .74, .6], [6.1, -.46, .46, .1, .74, .6], [6.35, -.42, .42, .1, .5, .7], [7.5, -.3, .3, .0, .38, .9], [9.3, -.18, .18, -.5, -.18, .9]]},
        {name: "Drive shaft cover", painted: true, rings: [[9.3, -.15, .15, -.8, -.46, .7], [15.4, -.11, .11, -.8, -.47, .7]]},
        {name: "Tail gearbox housing", painted: true, sides: 28, rings: [[16.05, -.1, .1, 1.1, 1.35, 1], [16.2, -.24, .24, 1.0, 1.42, 1], [16.7, -.28, .28, .97, 1.46, 1], [17.2, -.2, .2, 1.0, 1.38, 1], [17.55, -.05, .05, 1.1, 1.24, 1]]},
        ...[[1.75, -.98], [2.45, -1.15]].map(([w, h], i) => ({name: `Weapon rack ${i + 1}`, mirror: true, material: "missile", sides: 26, rings: round([[4.9 + i * .2, i ? .12 : .16], [5.0 + i * .2, i ? .17 : .2], [7.1, i ? .17 : .2], [7.15, i ? .15 : .18]], w, h - .42)})),
    ],
    windows: [
        {on: "front", points: [[.05, -.86], [.05, -.57], [.36, -.6], [.42, -.86]]}, {on: "front", points: [[.06, -.3], [.06, .08], [.34, .06], [.46, -.32]]}, {points: [[2.12, -1.03], [2.28, -.86], [2.7, -.76], [3.12, -.72], [3.12, -1.03]]}, {points: [[3.4, -.32], [3.75, .04], [4.55, .12], [4.55, -.2], [3.65, -.66]]},
    ],
    turrets: [{name: "Sight turret", at: [1.15, 0, -1.98], radius: .34}, {name: "Rotor head sensor", at: [5.62, 0, 1.32], radius: .26}],
    probes: [
        {name: "Gun barrel", from: [1.75, 0, -2.68], to: [.0, 0, -2.68], radius: .045, material: "hub", mirror: false}, {name: "Gun muzzle", from: [.22, 0, -2.68], to: [-.1, 0, -2.68], radius: .085, tip: .06, material: "hub", mirror: false}, {name: "Gun mount", from: [1.7, 0, -2.6], to: [3.2, 0, -2.6], radius: .24, tip: .26, material: "hub", mirror: false}, {name: "Gun ammunition box", from: [2.3, .38, -2.58], to: [3.0, .38, -2.58], radius: .17, material: "hub"},
        {name: "Roof sight", from: [1.62, 0, -.95], to: [1.62, 0, -.7], radius: .16, mirror: false}, {name: "Boom antenna", from: [11.3, 0, -.47], to: [11.35, 0, -.22], radius: .04, mirror: false}, {name: "Boom antenna blade", from: [11.05, 0, -.24], to: [11.65, 0, -.22], radius: .035, mirror: false}, {name: "Tail rotor shaft", from: [16.75, -.2, 1.18], to: [16.75, -.58, 1.18], radius: .11, material: "hub", mirror: false},
        {name: "Rotor mast", from: [5.62, 0, .7], to: [5.62, 0, 1.12], radius: .17, material: "hub", mirror: false},
    ],
    panels: [
        {name: "Stub wing", mirror: true, rows: [[.85, 5.35, 7.05, -.88, .22], [1.6, 5.5, 7.05, -.93, .19], [2.55, 5.7, 7.0, -1.1, .15], [2.64, 5.75, 6.98, -1.12, .06]]},
        {name: "Vertical fin", plane: "side", rows: [[-1.62, 15.85, 16.05, 0, .1], [-1.3, 15.5, 16.25, 0, .24], [-.5, 15.4, 16.7, 0, .26], [.95, 16.35, 17.45, 0, .22], [1.05, 16.45, 17.45, 0, .2]]},
        {name: "Tailplane", rows: [[.0, 16.35, 17.2, .72, .14], [1.85, 16.45, 17.18, .72, .1], [1.95, 16.5, 17.15, .72, .06]]},
    ],
    rotors: [
        {name: "Main rotor", at: [5.62, 0, .95], axis: [-.08, 0, 1], diameter: 17.2, blades: 5, turn: 8, direction: -1, cone: .02, hub: {radius: .34, height: .26, cuff: .2}, mast: {length: .4, radius: .2}, rows: [[.1, .1, -.1], [.15, .16, -.2], [.19, .2, -.47], [.94, .2, -.47], [.97, .08, -.5], [1, -.2, -.56]]},
        {name: "Tail rotor", at: [16.75, -.6, 1.18], axis: [0, -1, 0], diameter: 3.84, blades: 4, turn: 12, pitch: 6, twist: -4, hub: {radius: .14, height: .2, cuff: .12}, rows: [[.16, .06, -.06], [.26, .1, -.14], [1, .1, -.14]]},
    ],
    outlets: [{at: [7.8, 1.95, -.6], axis: [.3, 1, 0], radius: .33, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [3.75, .8, -2.2], knee: [4.5, 1.05, -2.8], axle: [4.75, 1.28, -3.02], stub: 1.08, radius: .36, width: .24, strut: .08, braces: [[[5.0, .8, -2.3], [4.6, 1.02, -2.75]]]},
        {name: "Tail gear", top: [16.0, 0, -1.4], knee: [16.0, 0, -1.7], axle: [16.35, 0, -1.9], radius: .25, width: .17, strut: .055},
    ]},
    lines: [
        {on: "body", width: .012, paths: [[[2.12, -1.25], [2.12, -1.05], [3.25, -1.05]], [[3.3, -1.03], [4.75, -.35]], [[2.15, -1.6], [2.9, -1.3], [4.4, -1.3], [4.75, -1.02]], [[4.75, -1.0], [9.4, -1.0]], box(7.25, 7.6, -1.5, -1.2), box(7.6, 7.8, -1.95, -1.75), loop(pane(7.95, 8.65, -1.85, -1.1, .15)), [[12.0, -.75], [12.0, -1.65]]]},
        {on: "Vertical fin", paths: [[[15.9, -.55], [16.8, .9]]]},
    ],
    markings: [{on: "body", at: [10.4, -1.25], size: .3, shapes: redStar}, {on: "body", at: [4.0, -1.5], size: .34, shapes: text("50", "#d8d3b8", .17, .66)}, {on: "body", at: [13.2, -1.15], size: .26, shapes: text("RF-95314", "#262b22", .15, .66)}],
    lights: {wing: [6.4, 2.66, -1.12], landing: [3.4, .4, -2.4], tail: [17.55, 0, 1.17], upper: [7.6, 0, .4], lower: [7.4, 0, -2.36], nose: [3.8, 0, -2.38]},
    brand: {on: "Stub wing", limits: [1.0, 2.5], word: [6.6, 1.8, .09], globe: [6.0, 1.45, .12]},
};
