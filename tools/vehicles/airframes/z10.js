// The Z-10 from a side view line drawing, and the Z-19 from side photographs. ../measuredAirframe.js explains the row layouts. The published fuselage
// lengths set the scales. The widths, the stub wings, the paint and the markings are estimates from photographs.
import {box, chinaStar, pane, round, text} from "./markings.js";

const loop = points => [...points, points[0]], stores = (x, list) => list.map(([w, h, r, long, name]) => ({name, mirror: true, material: "missile", sides: 24, rings: round([[x, r * .75], [x + .1, r], [x + long, r], [x + long + .06, r * .85]], w, h)}));

export const Z10 = {
    name: "Z-10", length: 14.15, area: 3.6, base: "#4a5147", seamColor: "#2c302a",
    body: {
        rings: [
            [0, .1, -.1, .0, .06, 1, 1], [.06, .2, -.14, .0, .1, .9, .9], [.35, .32, -.16, .02, .18, .8, .8], [.9, .42, -.18, .05, .36, .7, .75], [1.45, .48, -.22, .1, .56, .62, .7], [1.7, .5, -.36, .12, .68, .56, .66], [1.9, .51, -.46, .14, .96, .52, .62], [2.1, .52, -.49, .16, 1.23, .5, .56], [2.9, .54, -.55, .22, 1.36, .5, .54], [3.3, .56, -.555, .26, 1.55, .5, .54], [3.83, .6, -.56, .3, 1.79, .52, .55], [4.5, .64, -.56, .32, 1.83, .54, .58],
            [5.2, .66, -.55, .34, 1.78, .55, .62], [6.2, .66, -.49, .36, 1.62, .57, .66], [7.4, .62, -.4, .38, 1.35, .62, .74], [8.4, .56, -.32, .39, 1.12, .68, .82], [9.6, .47, -.23, .4, 1.0, .75, .88], [10.7, .39, -.14, .41, .92, .8, .92], [11.6, .3, -.08, .42, .87, .9, .95], [12.5, .18, .02, .44, .78, 1, 1], [12.85, .05, .25, .46, .62, 1, 1]],
        frames: [[1.5], [2.94, -90, 20], [4.55, -90, 60], [7.5, -90, 60], [9.5], [10.85]],
    },
    lofts: [
        {name: "Rotor pylon", painted: true, sides: 44, rings: [[4.2, -.3, .3, 1.6, 2.1, .85], [4.5, -.46, .46, 1.6, 2.28, .65], [5.0, -.52, .52, 1.6, 2.36, .6], [5.9, -.5, .5, 1.5, 2.31, .65], [6.8, -.38, .38, 1.4, 2.05, .8], [7.25, -.2, .2, 1.4, 1.82, 1]]},
        {name: "Engine nacelle", mirror: true, painted: true, sides: 46, rings: [[5.0, .75, 1.12, 1.16, 1.62, 1], [5.1, .58, 1.24, 1.03, 1.77, .92], [5.6, .5, 1.28, .99, 1.81, .85], [7.0, .5, 1.28, .99, 1.81, .85], [7.6, .5, 1.22, 1.0, 1.8, .85]]},
        {name: "Engine intake", mirror: true, material: "dark", sides: 28, rings: round([[4.97, .2], [5.05, .27]], .93, 1.39)}, {name: "Intake cone", mirror: true, material: "hub", sides: 22, rings: round([[4.85, .03], [4.95, .11], [5.06, .15]], .93, 1.39)},
        {name: "Exhaust box", mirror: true, material: "exhaust", sides: 30, rings: [[7.5, .55, 1.18, 1.02, 1.78, .7], [8.0, .6, 1.24, 1.04, 1.86, .5], [8.6, .66, 1.28, 1.12, 1.88, .5], [8.85, .7, 1.24, 1.3, 1.88, .5]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 26, rings: [[8.83, .74, 1.2, 1.35, 1.83, .5], [8.875, .74, 1.2, 1.35, 1.83, .5]]},
        {name: "Side equipment bay", mirror: true, painted: true, sides: 30, rings: [[3.2, .45, .6, -.4, -.05, .8], [3.6, .45, .78, -.48, .1, .55], [6.4, .45, .8, -.44, .1, .55], [7.6, .4, .62, -.32, .02, .8]]},
        ...stores(4.6, [[1.7, -.12, .15, 1.6, "Missile tubes"], [2.3, -.22, .17, 1.4, "Rocket launcher"]]),
        {name: "Tail gearbox", painted: true, sides: 24, rings: [[12.85, -.08, .08, 2.12, 2.4, 1], [13.1, -.17, .17, 2.05, 2.46, 1], [13.6, -.14, .14, 2.08, 2.42, 1], [14.0, -.05, .05, 2.16, 2.32, 1]]},
    ],
    windows: [
        {on: "front", points: [[.04, .74], [.04, 1.16], [.36, 1.14], [.45, .74]]}, {points: [[1.76, .66], [2.12, 1.15], [2.86, 1.28], [2.86, .7], [2.4, .27], [1.97, .27]]}, {points: [[3.0, 1.3], [3.82, 1.7], [4.42, 1.7], [4.42, 1.28], [3.74, .67], [3.0, .67]]}, {on: "front", points: [[.04, 1.42], [.04, 1.7], [.36, 1.68], [.4, 1.42]]},
    ],
    turrets: [{name: "Nose sight", at: [.12, 0, .06], radius: .27}, {name: "Roof sensor", at: [4.1, 0, 2.05], radius: .2}],
    probes: [{name: "Gun barrel", from: [.4, 0, -.44], to: [-1.2, 0, -.44], radius: .035, material: "hub", mirror: false}, {name: "Gun mount", from: [.2, 0, -.44], to: [.88, 0, -.44], radius: .2, material: "hub", mirror: false}, {name: "Gun pivot", from: [.55, 0, -.1], to: [.55, 0, -.35], radius: .14, material: "hub", mirror: false}, {name: "Rotor head cover", from: [5.29, 0, 2.66], to: [5.29, 0, 2.84], radius: .54, tip: .3, material: "body", mirror: false},
        {name: "Lower wire cutter", from: [2.0, 0, -.45], to: [1.45, 0, -.72], radius: .025, mirror: false}, {name: "Upper wire cutter", from: [3.8, 0, 1.8], to: [3.4, 0, 2.08], radius: .025, mirror: false}, {name: "Roof lamp mast", from: [7.53, 0, 1.35], to: [7.53, 0, 2.0], radius: .09, mirror: false}, {name: "Tail rotor shaft", from: [13.25, .1, 2.27], to: [13.25, .48, 2.27], radius: .08, material: "hub", mirror: false}],
    panels: [
        {name: "Stub wing", mirror: true, rows: [[.4, 4.4, 6.2, .5, .22], [.9, 4.5, 6.15, .42, .2], [2.4, 4.85, 6.0, .1, .14], [2.48, 4.95, 5.95, .08, .06]]},
        {name: "Vertical fin", plane: "side", rows: [[-.1, 11.4, 12.75, 0, .3], [.4, 11.2, 13.0, 0, .3], [.88, 11.5, 13.2, 0, .28], [2.17, 12.84, 13.78, 0, .2], [2.5, 13.18, 14.0, 0, .15], [2.63, 13.32, 14.15, 0, .06]]},
        {name: "Ventral fin", plane: "side", rows: [[-.62, 11.35, 11.6, 0, .05], [-.4, 11.1, 12.35, 0, .1], [.0, 10.75, 12.75, 0, .16]]},
        {name: "Tailplane", mirror: true, rows: [[.1, 12.35, 13.3, .95, .14], [1.5, 12.75, 13.45, .72, .09], [1.62, 12.85, 13.45, .7, .04]]},
    ],
    rotors: [
        {name: "Main rotor", at: [5.29, 0, 2.52], axis: [-.05, 0, 1], diameter: 12, blades: 5, turn: 10, direction: -1, cone: .02, hub: {radius: .28, height: .2, cuff: .18}, mast: {length: .4, radius: .14}, rows: [[.12, .09, -.09], [.2, .13, -.2], [.24, .14, -.32], [.9, .14, -.32], [1, -.12, -.42]]},
        {name: "Tail rotor", at: [13.25, .5, 2.27], axis: [0, 1, 0], diameter: 2.5, blades: 4, turn: 12, pitch: 6, twist: -4, hub: {radius: .1, height: .15, cuff: .1}, rows: [[.16, .05, -.05], [.28, .08, -.14], [1, .08, -.14]]},
    ],
    outlets: [{at: [8.95, .97, 1.6], axis: [1, .3, .2], radius: .24, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [3.05, .55, .2], knee: [3.6, 1.0, -.7], axle: [3.73, 1.2, -.99], stub: 1.04, radius: .3, width: .2, strut: .065, braces: [[[2.95, .5, -.45], [3.6, .98, -.72]]]},
        {name: "Tail gear", top: [11.75, 0, -.45], knee: [11.85, 0, -.62], axle: [12.1, 0, -.78], radius: .19, width: .13, strut: .045},
    ]},
    lines: [
        {on: "body", width: .011, paths: [[[1.45, -.12], [2.95, .4], [4.7, .95], [8.2, .88], [10.8, .72], [11.75, .45]], box(3.45, 4.4, -.4, .05), loop(pane(6.0, 6.52, -.38, .68, .1)), loop(pane(6.62, 7.42, -.35, .6, .1)), [[8.25, -.3], [8.25, .85]], box(1.05, 1.5, -.1, .1)]},
        {on: "Vertical fin", paths: [[[12.0, .3], [13.1, 1.95]]]},
    ],
    markings: [{on: "body", at: [8.9, .35], size: .4, shapes: chinaStar}, {on: "body", at: [10.0, .4], size: .3, shapes: text("LH981003", "#c9cbc2", .15, .66)}],
    lights: {wing: [5.4, 2.49, .09], landing: [2.2, .2, -.52], tail: [14.1, 0, 2.5], upper: [6.3, 0, 2.22], lower: [6.4, 0, -.5], nose: [2.8, 0, -.57]},
    brand: {on: "Stub wing", limits: [.8, 2.35], word: [5.8, 1.5, .08], globe: [5.3, 1.15, .1]},
};

export const Z19 = {
    name: "Z-19", length: 12.05, area: 3, base: "#3b4146", seamColor: "#23282b",
    body: {
        rings: [
            [0, .05, -.1, .0, .08, 1, 1], [.06, .15, -.18, .0, .14, 1, 1], [.4, .3, -.33, .02, .29, .85, .95], [.93, .41, -.47, .05, .52, .7, .9], [1.15, .45, -.5, .06, .62, .65, .82], [1.5, .5, -.53, .08, .88, .6, .74], [1.94, .54, -.55, .1, 1.13, .56, .68], [2.46, .57, -.57, .12, 1.22, .54, .64], [3.29, .6, -.59, .14, 1.3, .52, .62], [4.1, .63, -.59, .16, 1.36, .52, .62], [5.0, .63, -.57, .16, 1.28, .54, .66],
            [5.8, .6, -.52, .16, 1.12, .58, .72], [6.7, .53, -.44, .14, .86, .66, .82], [7.6, .43, -.37, .12, .64, .76, .9], [8.6, .33, -.3, .08, .46, .85, .95], [9.6, .23, -.24, .05, .34, .95, 1], [10.1, .14, -.18, .04, .26, 1, 1], [10.25, .03, -.02, .04, .1, 1, 1]],
        frames: [[.62], [2.38, -90, 20], [3.75, -90, 60], [6.9, -90, 90], [8.6]],
    },
    lofts: [
        {name: "Rotor pylon", painted: true, sides: 44, rings: [[3.85, -.25, .25, 1.0, 1.5, .85], [4.15, -.42, .42, 1.0, 1.75, .65], [4.6, -.46, .46, 1.0, 1.93, .6], [5.3, -.44, .44, 1.0, 1.88, .65], [5.85, -.34, .34, 1.0, 1.66, .75], [6.3, -.18, .18, .9, 1.3, 1]]},
        {name: "Engine cowl", mirror: true, painted: true, sides: 40, rings: [[4.0, .38, .64, 1.02, 1.42, 1], [4.12, .28, .78, .92, 1.52, .85], [4.8, .22, .84, .85, 1.55, .72], [5.8, .18, .8, .78, 1.42, .72], [6.7, .1, .6, .62, 1.12, .82], [7.6, .05, .36, .45, .72, .95]]},
        {name: "Engine intake", mirror: true, material: "dark", sides: 26, rings: round([[3.97, .16], [4.05, .2]], .53, 1.22)},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 26, rings: round([[5.9, .16], [6.25, .19], [6.5, .19]], .44, 1.27)}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 22, rings: round([[6.49, .16], [6.52, .16]], .44, 1.27)},
        {name: "Drive shaft cover", painted: true, rings: [[6.6, -.13, .13, .6, 1.0, .7], [8.6, -.1, .1, .3, .58, .7], [10.2, -.08, .08, .2, .42, .7]]},
        ...stores(3.55, [[1.35, .02, .12, 1.4, "Missile tubes"], [1.72, -.02, .14, 1.25, "Rocket launcher"]]),
    ],
    windows: [
        {on: "front", points: [[.04, .7], [.04, 1.08], [.34, 1.02], [.42, .68]]}, {points: [[1.22, .62], [1.75, .98], [2.24, 1.06], [2.14, .62], [1.42, .3]]}, {points: [[2.5, 1.1], [3.22, 1.18], [3.52, 1.06], [3.46, .72], [2.54, .54]]},
    ],
    turrets: [{name: "Nose turret", at: [.24, 0, -.36], radius: .2}],
    ducts: [{name: "Ducted fin", width: .34, round: .09, hole: [10.8, .17, .55], stators: 3, outline: [[9.75, .32], [10.08, .8], [10.25, 1.0], [11.45, .92], [11.7, .5], [11.95, .1], [11.55, -.32], [11.0, -.56], [10.4, -.58], [9.9, -.34], [9.5, -.22]]}],
    probes: [{name: "Rotor head cover", from: [4.72, 0, 2.12], to: [4.72, 0, 2.22], radius: .22, tip: .14, material: "hub", mirror: false}, {name: "Roof antenna", from: [6.55, 0, 1.0], to: [6.68, 0, 1.42], radius: .06, tip: .04, mirror: false}, {name: "Belly antenna", from: [7.6, 0, -.36], to: [7.75, 0, -.74], radius: .08, tip: .05, mirror: false}, {name: "Wire cutter", from: [2.3, 0, 1.18], to: [2.15, 0, 1.4], radius: .02, mirror: false}, {name: "Fin antenna", from: [11.6, 0, 2.36], to: [11.55, 0, 2.8], radius: .012, mirror: false}, {name: "Tail bumper", from: [11.5, 0, -.35], to: [11.6, 0, -.52], radius: .03, mirror: false}],
    panels: [
        {name: "Stub wing", mirror: true, rows: [[.4, 3.6, 4.8, .4, .18], [1.8, 3.7, 4.7, .33, .13], [1.9, 3.8, 4.65, .325, .06]]},
        {name: "Upper fin", plane: "side", rows: [[.75, 10.2, 11.5, 0, .22], [1.0, 10.25, 11.5, 0, .2], [2.25, 11.18, 11.98, 0, .11], [2.38, 11.32, 12.03, 0, .06], [2.42, 11.5, 12.05, 0, .025]]},
        {name: "Tailplane", mirror: true, rows: [[.1, 8.95, 9.55, .12, .12], [1.52, 8.95, 9.55, .12, .1]]},
        {name: "Tail end plate", mirror: true, plane: "side", rows: [[-.4, 8.85, 9.35, 1.56, .04], [-.3, 8.78, 9.4, 1.55, .06], [.72, 9.25, 9.8, 1.5, .05], [.78, 9.35, 9.8, 1.5, .02]]},
        {name: "Ventral strake", plane: "side", sharp: true, rows: [[-.78, 9.35, 9.75, 0, .04], [-.25, 8.9, 10.2, 0, .1]]},
    ],
    rotors: [
        {name: "Main rotor", at: [4.72, 0, 2.05], axis: [-.05, 0, 1], diameter: 11.9, blades: 4, turn: 20, direction: -1, cone: .02, hub: {radius: .24, height: .18, cuff: .17}, mast: {length: .35, radius: .12}, rows: [[.12, .09, -.09], [.2, .12, -.2], [.24, .13, -.28], [.93, .13, -.28], [1, -.08, -.38]]},
        {name: "Tail rotor", at: [10.8, 0, .17], axis: [0, 1, 0], diameter: 1.08, blades: 10, turn: 4, pitch: 18, twist: -8, hub: {radius: .14, height: .1, cuff: .05}, rows: [[.26, .03, -.03], [.4, .04, -.06], [1, .04, -.06]]},
    ],
    outlets: [{at: [6.52, .46, 1.27], axis: [1, .25, .1], radius: .15, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [2.6, .55, -.4], knee: [2.95, .9, -.7], axle: [3.05, 1.05, -.95], stub: .94, radius: .24, width: .16, strut: .05, braces: [[[3.2, .6, .1], [3.0, .88, -.65]]]},
        {name: "Tail gear", top: [9.6, 0, -.7], knee: [9.65, 0, -.88], axle: [9.85, 0, -1.02], radius: .15, width: .11, strut: .04},
    ]},
    lines: [{on: "body", width: .01, paths: [[[.62, -.35], [.62, .35]], [[3.75, .8], [6.9, .55]], loop(pane(3.85, 4.4, .45, .75, .06)), box(5.0, 5.6, -.4, -.1), [[1.0, -.3], [3.0, -.32], [6.8, -.25]]]}, {on: "Upper fin", paths: [[[10.95, 1.05], [11.6, 2.3]]]}],
    markings: [{on: "body", at: [5.35, .3], size: .3, shapes: chinaStar}, {on: "body", at: [7.6, .15], size: .22, shapes: text("LH960114", "#c9cbc2", .15, .66)}],
    lights: {wing: [4.2, 1.91, .33], landing: [1.6, .15, -.54], tail: [11.9, 0, .1], upper: [5.7, 0, 1.75], lower: [5.0, 0, -.58], nose: [2.2, 0, -.57]},
    brand: {on: "Stub wing", limits: [.65, 1.75], word: [4.5, 1.15, .06], globe: [4.1, .9, .08]},
};
