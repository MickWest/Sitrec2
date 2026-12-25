// The Tiger, read from a side view drawing. ../measuredAirframe.js explains the row layouts. The published fuselage length sets the scale.
// The widths, the stub wings, the tailplane, the wheels, the paint and the markings are estimates from photographs.
import {box, pane, roundel, round, text} from "./markings.js";

const ink = "#22261f", loop = points => [...points, points[0]];

export const TIGER = {
    name: "Tiger", length: 13.85, area: 3.5, base: "#56604a", camo: [{color: "#6f5f47", size: 5, seed: 2.2, level: .55, soft: .05}, {color: "#30332d", size: 5, seed: 4.7, level: 1.05, soft: .05}], seamColor: "#30342b",
    body: {
        rings: [
            [0, .06, -.12, -.02, .08, 1, 1], [.06, .16, -.2, -.02, .16, 1, 1], [.25, .26, -.27, .0, .27, 1, 1], [.7, .37, -.32, .04, .42, .9, .95], [1.28, .46, -.37, .1, .6, .75, .9], [1.55, .49, -.45, .14, .7, .62, .8], [1.8, .5, -.54, .16, .99, .52, .72], [2.0, .5, -.54, .18, 1.29, .5, .62], [2.8, .51, -.53, .25, 1.45, .48, .56], [3.1, .52, -.52, .28, 1.62, .48, .55], [3.5, .54, -.5, .3, 1.88, .5, .56], [4.2, .58, -.48, .32, 1.96, .52, .58],
            [5.0, .62, -.46, .34, 1.9, .54, .62], [5.8, .63, -.43, .36, 1.75, .56, .66], [7, .6, -.32, .38, 1.4, .62, .74], [8, .52, -.2, .4, 1.15, .7, .82], [9.1, .43, -.12, .42, 1.04, .78, .88], [10.1, .35, -.04, .42, .97, .85, .92], [11.1, .27, .05, .44, .9, .9, .95], [11.9, .16, .2, .5, .82, 1, 1], [12.2, .04, .4, .52, .64, 1, 1]],
        splits: [{at: 1.3, before: ["Nose cover", "radome"]}], frames: [[1.3], [3.0, -90, 20], [4.42, -90, 60], [7.9, -90, 60], [10.15]],
    },
    lofts: [
        {name: "Rotor pylon", painted: true, sides: 44, rings: [[4.25, -.3, .3, 1.7, 2.35, .8], [4.45, -.46, .46, 1.7, 2.58, .6], [5.2, -.5, .5, 1.6, 2.63, .6], [6.3, -.48, .48, 1.5, 2.56, .65], [7.05, -.36, .36, 1.4, 2.3, .75], [7.35, -.22, .22, 1.4, 2.05, .9]]},
        {name: "Engine housing", mirror: true, painted: true, sides: 44, rings: [[4.95, .4, .85, 1.0, 1.65, .8], [5.2, .35, 1.02, .88, 1.88, .6], [6.4, .3, 1.08, .85, 1.95, .55], [7.6, .25, 1.0, .85, 1.82, .6], [8.5, .15, .78, .85, 1.62, .7], [9.0, .1, .5, .85, 1.28, .9]]},
        {name: "Engine intake", mirror: true, material: "dark", sides: 26, rings: [[4.92, .5, .82, 1.08, 1.58, .8], [5.05, .5, .92, 1.0, 1.7, .7]]},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 28, rings: [[8.0, .4, .9, 1.02, 1.6, 1], [8.7, .52, .98, 1.08, 1.6, 1], [8.95, .58, 1.0, 1.12, 1.6, 1]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 24, rings: [[8.93, .62, .97, 1.16, 1.56, 1], [8.97, .62, .97, 1.16, 1.56, 1]]},
        {name: "Roof sight", sides: 30, rings: [[3.55, -.18, .18, 1.95, 2.4, .8], [3.62, -.27, .27, 1.9, 2.46, .5], [4.1, -.27, .27, 1.9, 2.48, .5], [4.25, -.18, .18, 1.95, 2.4, .8]]}, {name: "Roof sight window", material: "window", sides: 24, rings: [[3.53, -.17, .17, 2.06, 2.36, .6], [3.6, -.21, .21, 2.02, 2.4, .5]]},
        {name: "Side equipment bay", mirror: true, painted: true, sides: 30, rings: [[3.1, .4, .56, -.35, .1, .8], [3.6, .4, .74, -.42, .26, .55], [6.0, .4, .78, -.4, .3, .55], [7.6, .35, .6, -.24, .2, .8]]},
        ...[[2.12, .16, "Rocket launcher"], [1.55, .13, "Missile tube"]].map(([w, r, name], i) => ({name, mirror: true, material: "missile", sides: 26, rings: round([[4.0 + i * .2, r * .8], [4.08 + i * .2, r], [5.9, r], [5.95, r * .85]], w, i ? .12 : .02)})),
        {name: "Fin tip fairing", painted: true, sides: 22, rings: [[12.45, -.06, .06, 2.0, 2.3, 1], [12.75, -.15, .15, 1.95, 2.42, 1], [13.3, -.13, .13, 2.0, 2.45, 1], [13.7, -.05, .05, 2.1, 2.36, 1]]},
    ],
    windows: [
        {on: "front", points: [[.04, .76], [.04, 1.2], [.34, 1.18], [.43, .76]]}, {points: [[1.62, .7], [1.98, 1.21], [2.72, 1.38], [2.72, .88], [2.2, .38], [1.88, .38]]}, {points: [[2.96, 1.44], [3.5, 1.8], [4.18, 1.82], [4.18, 1.42], [3.66, .92], [2.96, .92]]}, {on: "front", points: [[.04, 1.5], [.04, 1.8], [.34, 1.78], [.38, 1.5]]},
    ],
    turrets: [{name: "Gun turret", at: [.55, 0, -.42], radius: .24}],
    probes: [{name: "Gun barrel", from: [.45, 0, -.42], to: [-1.0, 0, -.28], radius: .045, tip: .035, material: "hub", mirror: false}, {name: "Rotor head cover", from: [4.85, 0, 2.92], to: [4.85, 0, 3.05], radius: .42, tip: .28, material: "hub", mirror: false}, {name: "Air data probe", from: [1.4, .42, .4], to: [1.1, .55, .42], radius: .015}, {name: "Tail rotor shaft", from: [12.95, -.05, 2.2], to: [12.95, -.42, 2.2], radius: .08, material: "hub", mirror: false}, {name: "Belly antenna", from: [8.3, 0, -.18], to: [8.4, 0, -.45], radius: .1, tip: .06, mirror: false}],
    panels: [
        {name: "Stub wing", mirror: true, rows: [[.4, 4.2, 5.7, .82, .2], [1.0, 4.3, 5.65, .7, .18], [2.2, 4.5, 5.5, .38, .13], [2.26, 4.6, 5.45, .36, .06]]},
        {name: "Vertical fin", plane: "side", rows: [[-.5, 10.75, 11.4, 0, .1], [-.3, 10.5, 11.85, 0, .2], [.3, 10.3, 12.4, 0, .28], [.95, 11.2, 12.85, 0, .27], [2.2, 12.6, 13.4, 0, .2], [2.6, 13.02, 13.75, 0, .13], [2.74, 13.2, 13.85, 0, .05]]},
        {name: "Tailplane", mirror: true, rows: [[.1, 11.9, 12.7, .62, .14], [1.72, 12.1, 12.75, .62, .1]]},
        {name: "Tail end plate", mirror: true, plane: "side", rows: [[.1, 12.35, 13.0, 1.76, .05], [.2, 12.2, 13.05, 1.76, .08], [1.1, 12.5, 13.3, 1.76, .06], [1.2, 12.62, 13.3, 1.76, .03]]},
    ],
    rotors: [
        {name: "Main rotor", at: [4.85, 0, 2.82], axis: [-.06, 0, 1], diameter: 13, blades: 4, turn: 24, direction: -1, cone: .02, hub: {radius: .3, height: .22, cuff: .2}, mast: {length: .4, radius: .15}, rows: [[.12, .09, -.09], [.2, .13, -.22], [.24, .14, -.36], [.94, .14, -.36], [1, -.05, -.42]]},
        {name: "Tail rotor", at: [12.95, -.44, 2.2], axis: [0, -1, 0], diameter: 2.7, blades: 3, turn: 20, pitch: 6, twist: -4, hub: {radius: .1, height: .15, cuff: .1}, rows: [[.16, .05, -.05], [.28, .08, -.15], [1, .08, -.15]]},
    ],
    outlets: [{at: [9.0, .8, 1.36], axis: [1, .2, .15], radius: .2, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [3.5, .5, .1], knee: [3.75, .95, -.75], axle: [3.85, 1.18, -1.05], stub: 1.0, radius: .29, width: .19, strut: .065, braces: [[[4.5, .5, -.4], [3.85, .92, -.75]]]},
        {name: "Tail gear", top: [11.1, 0, -.4], knee: [11.15, 0, -.75], axle: [11.4, 0, -1.02], radius: .19, width: .14, strut: .05},
    ]},
    lines: [
        {on: "body", width: .011, paths: [[[1.35, -.1], [1.75, -.42]], [[1.75, -.3], [3.05, -.3]], [[4.45, .45], [8.9, .5], [10.9, .7]], box(6.3, 6.9, .1, .6), loop(pane(7.0, 7.7, -.05, .55, .08)), [[4.45, 1.0], [5.2, 1.0]], [[9.0, .95], [10.9, .8]]]},
        {on: "Vertical fin", paths: [[[11.1, .2], [12.75, 2.1]]]},
    ],
    markings: [{on: "body", at: [9.6, .42], size: .24, shapes: roundel(["#7d4643", 1], ["#8f948b", .68], ["#3f4d63", .36])}, {on: "body", at: [8.55, .4], size: .2, shapes: text("ARMEE DE TERRE", ink, .15, .7)}, {on: "body", at: [2.3, .02], size: .26, shapes: text("BHD", ink, .16, .66)}],
    lights: {wing: [5.0, 2.27, .37], landing: [1.7, .2, -.5], tail: [13.8, 0, 2.6], upper: [6.6, 0, 2.52], lower: [6.4, 0, -.42], nose: [2.4, 0, -.56]},
    brand: {on: "Stub wing", limits: [.8, 2.15], word: [5.3, 1.4, .07], globe: [4.9, 1.1, .09]},
};
