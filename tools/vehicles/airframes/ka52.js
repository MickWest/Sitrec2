// The Ka-52, measured on side photographs. ../measuredAirframe.js explains the row layouts. The published fuselage length sets the scale.
// The widths, the wings and the stores are estimates from photographs at other angles.
import {box, pane, redStar, round, text} from "./markings.js";

const loop = points => [...points, points[0]];

export const KA52 = {
    name: "Ka-52", length: 13.5, area: 5, bladeColor: "#2b2f2b", base: "#6d7550", camo: [{color: "#a39a6f", size: 5.2, seed: 1.1, level: .35, soft: .05}, {color: "#474f3c", size: 5, seed: 3.6, level: .95, soft: .05}], belly: {color: "#8fa8b0", line: [[0, -.4], [2, -.22], [6, -.25], [9, .15], [13.5, .75]], soft: .05}, seamColor: "#3c4233",
    body: {
        rings: [
            [0, .03, -.05, .0, .05, 1, 1], [.06, .15, -.13, .0, .13, 1, 1], [.2, .29, -.22, .0, .22, 1, 1], [.5, .45, -.31, .0, .34, 1, 1], [.92, .6, -.38, .02, .43, .95, 1], [1.4, .73, -.46, .04, .55, .8, .85], [1.7, .8, -.56, .05, .63, .68, .74], [2.05, .85, -.64, .07, .92, .6, .66], [2.32, .88, -.66, .09, 1.1, .56, .62], [2.8, .92, -.68, .12, 1.22, .54, .6], [3.3, .94, -.68, .15, 1.31, .54, .6], [3.9, .95, -.68, .18, 1.5, .54, .62], [4.7, .95, -.68, .2, 1.72, .54, .66],
            [5.5, .94, -.66, .22, 1.74, .55, .68], [6.6, .88, -.6, .26, 1.5, .58, .68], [7.7, .74, -.42, .34, 1.41, .62, .66], [8.8, .6, -.17, .45, 1.32, .68, .68], [9.8, .48, .08, .56, 1.23, .72, .72], [11, .34, .33, .68, 1.13, .8, .8], [12, .22, .52, .76, 1.05, .9, .9], [12.9, .12, .67, .82, .98, 1, 1], [13.4, .03, .76, .83, .9, 1, 1]],
        splits: [{at: .93, before: ["Radome", "radome"]}], frames: [[.93], [3.45, -90, 60], [6.95, -90, 90], [9.2]],
    },
    lofts: [
        {name: "Engine nacelle", mirror: true, painted: true, sides: 48, rings: [[3.95, .8, 1.35, .98, 1.62, 1], [4.05, .66, 1.52, .84, 1.76, .92], [4.6, .55, 1.6, .74, 1.86, .85], [5.6, .5, 1.6, .72, 1.86, .82], [6.3, .45, 1.45, .74, 1.78, .85], [6.9, .4, 1.1, .8, 1.6, .92]]},
        {name: "Dust separator", mirror: true, material: "hub", sides: 32, rings: round([[3.64, .04], [3.7, .19], [3.85, .29], [4.02, .33]], 1.08, 1.3)},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 28, rings: [[5.75, 1.3, 1.5, 1.05, 1.6, 1], [5.95, 1.3, 1.74, .98, 1.66, 1], [6.35, 1.25, 1.76, .98, 1.66, 1], [6.55, 1.2, 1.5, 1.05, 1.6, 1]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 24, rings: [[5.95, 1.6, 1.765, 1.08, 1.57, 1], [6.05, 1.6, 1.79, 1.04, 1.6, 1], [6.32, 1.6, 1.79, 1.04, 1.6, 1], [6.4, 1.6, 1.765, 1.08, 1.57, 1]]},
        {name: "Rotor pylon", painted: true, sides: 36, rings: [[4.3, -.3, .3, 1.4, 1.72, 1], [4.7, -.48, .48, 1.4, 1.92, .7], [5.5, -.48, .48, 1.4, 1.94, .7], [6.4, -.36, .36, 1.3, 1.7, .8], [7.3, -.2, .2, 1.2, 1.5, 1]]},
        {name: "Side strake", mirror: true, painted: true, sides: 28, rings: [[1.3, .55, .8, -.42, -.18, .8], [2.0, .6, 1.02, -.5, -.05, .5], [5.4, .6, 1.08, -.52, -.05, .5], [7.6, .5, .85, -.36, .02, .8]]},
        {name: "Spine equipment", painted: true, sides: 26, rings: [[7.2, -.25, .25, 1.2, 1.5, .6], [7.5, -.3, .3, 1.2, 1.62, .4], [8.2, -.3, .3, 1.15, 1.6, .4], [8.5, -.25, .25, 1.1, 1.42, .6]]},
        {name: "Wingtip pod", mirror: true, sides: 26, rings: round([[4.55, .06], [4.7, .17], [5.2, .2], [6.1, .2], [6.6, .14], [6.75, .06]], 3.45, .52)},
        ...[[1.95, .06, .2, "Rocket launcher"], [2.7, -.04, .17, "Missile tubes"]].map(([w, h, r, name]) => ({name, mirror: true, material: "missile", sides: 26, rings: round([[4.55, r * .8], [4.65, r], [6.35, r], [6.42, r * .85]], w, h)})),
        ...[1.95, 2.7].map((w, i) => ({name: `Weapon pylon ${i + 1}`, mirror: true, sides: 14, rings: [[4.9, w - .03, w + .03, .22, .5, .8], [5.1, w - .06, w + .06, .16, .64, .6], [6.0, w - .06, w + .06, .16, .64, .6], [6.2, w - .03, w + .03, .22, .5, .8]]})),
    ],
    windows: [
        {on: "front", points: [[.05, .7], [.05, 1.08], [.52, 1.04], [.62, .68]]}, {points: [[1.74, .6], [2.24, 1.02], [2.27, .66]]}, {points: [[2.38, .68], [2.38, 1.06], [2.9, 1.16], [3.18, 1.16], [2.98, .8]]}, {on: "top", points: [[2.6, .15], [2.6, .5], [3.05, .5], [3.05, .15]]},
    ],
    turrets: [{name: "Nose turret", at: [1.2, 0, -.62], radius: .33}],
    probes: [
        {name: "Rotor mast", from: [5.13, 0, 1.6], to: [5.13, 0, 3.35], radius: .16, material: "hub", mirror: false}, {name: "Mast sleeve", from: [5.13, 0, 2.2], to: [5.13, 0, 2.85], radius: .24, tip: .19, material: "hub", mirror: false}, ...[-.3, .3].map((d, i) => ({name: `Rotor control rod ${i + 1}`, from: [5.13 + d, .1, 2.15], to: [5.13 + d, .1, 3.25], radius: .035, material: "hub"})),
        {name: "Gun barrel", from: [5.0, -1.12, -.38], to: [2.6, -1.12, -.42], radius: .05, material: "hub", mirror: false}, {name: "Gun mount", from: [4.3, -1.05, -.3], to: [5.6, -1.05, -.3], radius: .17, material: "hub", mirror: false}, {name: "Roof sensor", from: [3.75, 0, 1.4], to: [3.75, 0, 1.62], radius: .17, tip: .12, mirror: false}, {name: "Air data probe", from: [1.35, .4, .5], to: [1.15, .4, .74], radius: .015}, {name: "Belly antenna", from: [8.2, 0, -.32], to: [8.25, 0, -.62], radius: .09, mirror: false},
    ],
    panels: [
        {name: "Wing", mirror: true, rows: [[.7, 4.5, 6.25, .8, .24], [1.5, 4.65, 6.2, .74, .21], [3.4, 5.0, 6.05, .56, .14]]},
        {name: "Tailplane", mirror: true, rows: [[.05, 9.75, 10.75, 1.05, .14], [.3, 9.75, 10.75, 1.12, .14], [1.72, 9.75, 10.7, 1.22, .1]]},
        {name: "Tail end plate", mirror: true, plane: "side", rows: [[.75, 9.7, 10.3, 1.74, .05], [.85, 9.6, 10.4, 1.74, .08], [1.55, 9.62, 10.25, 1.74, .08], [1.72, 9.68, 10.2, 1.74, .04]]},
        {name: "Vertical fin", plane: "side", rows: [[.68, 11.4, 13.3, 0, .2], [1.1, 11.3, 13.45, 0, .22], [1.45, 12.15, 13.5, 0, .2], [2.8, 12.72, 13.46, 0, .11], [2.94, 12.82, 13.42, 0, .05]]},
    ],
    rotors: [
        {name: "Main rotor", at: [5.13, 0, 2.05], axis: [-.05, 0, 1], diameter: 14.5, blades: 3, turn: 22, direction: 1, cone: .02, hub: {radius: .27, height: .2, cuff: .2}, rows: [[.12, .09, -.09], [.2, .12, -.2], [.24, .16, -.37], [.93, .16, -.37], [1, -.12, -.5]]},
        {name: "Main rotor", main: true, at: [5.13, 0, 3.3], axis: [-.05, 0, 1], diameter: 14.5, blades: 3, turn: 52, direction: -1, cone: .02, hub: {radius: .27, height: .24, cuff: .2}, rows: [[.12, .09, -.09], [.2, .12, -.2], [.24, .16, -.37], [.93, .16, -.37], [1, -.12, -.5]]},
    ],
    outlets: [{at: [6.2, 1.78, 1.32], axis: [.5, 1, 0], radius: .28, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [6.3, .85, -.3], knee: [6.25, 1.1, -.85], axle: [6.2, 1.32, -1.2], stub: 1.16, radius: .33, width: .22, strut: .07, braces: [[[7.0, .8, -.2], [6.3, 1.06, -.8]]]},
        {name: "Nose gear", mirror: true, top: [1.95, 0, -.55], knee: [1.88, 0, -.95], axle: [1.85, .14, -1.33], stub: 0, radius: .2, width: .13, strut: .055},
    ]},
    lines: [
        {on: "body", width: .011, paths: [[[2.34, .62], [2.34, 1.05], [3.1, 1.2], [3.25, .7], [2.6, .3], [2.34, .62]], box(3.5, 4.5, -.1, .55), box(7.8, 9.2, .25, .85), box(6.75, 7.3, -.3, .4), [[7.0, .9], [9.2, .9]], [[9.2, .7], [12.4, .85]]]},
        {on: "Vertical fin", paths: [[[12.35, .85], [12.7, 1.95], [12.45, 1.95]]]},
    ],
    markings: [{on: "Vertical fin", at: [13.0, 2.3], size: .5, shapes: redStar}, {on: "body", at: [8.4, 1.0], size: .3, shapes: text("RF-90385", "#dfe2dc", .15, .7)}, {on: "body", at: [4.9, 1.3], size: .42, shapes: text("52", "#cfb24a", .17, .66)}],
    lights: {wing: [5.4, 3.66, .52], landing: [2.3, .3, -.68], tail: [13.45, 0, 1.8], upper: [7.9, 0, 1.64], lower: [5.2, 0, -.7], nose: [3.2, 0, -.7]},
    brand: {on: "Wing", limits: [1.7, 3.3], word: [5.9, 2.5, .09], globe: [5.3, 2.0, .11]},
};
