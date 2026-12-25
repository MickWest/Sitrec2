// The AW159 Wildcat. Cabin, engine deck, boom and rotor come from a small three-view line drawing of the Lynx. ../measuredAirframe.js explains
// the row layouts. The published length over the turning rotors sets the scale. The nose with its radar and sensor turret, the angular fin,
// the low tailplane and the wheels of the AW159 follow photographs.
import {pane, roundel, text} from "./markings.js";

const loop = points => [...points, points[0]], ink = "#33393c";

export const AW159 = {
    name: "AW159 Wildcat", length: 12.35, area: 3, seamColor: "#5b666b",
    body: {
        rings: [
            [0, .1, -.72, -.6, -.48, 1, 1], [.04, .28, -.82, -.6, -.38, .85, .85], [.15, .44, -.9, -.6, -.28, .7, .7], [.4, .58, -.95, -.58, -.2, .58, .6], [.9, .7, -.98, -.55, -.12, .5, .55], [1.35, .79, -1.0, -.5, -.02, .47, .55], [1.7, .85, -1.01, -.45, .34, .46, .55], [2.05, .89, -1.02, -.42, .69, .45, .52], [2.35, .91, -1.02, -.4, .81, .45, .5], [3, .93, -1.03, -.4, .83, .45, .5],
            [4, .94, -1.02, -.4, .8, .46, .52], [5, .9, -.93, -.35, .74, .5, .55], [6, .73, -.68, -.2, .7, .56, .6], [6.8, .54, -.41, -.02, .69, .62, .65], [7.6, .36, -.02, .22, .675, .68, .7], [9, .29, -.01, .25, .61, .7, .72], [10.5, .22, .0, .26, .53, .75, .78], [11.4, .15, .02, .26, .48, .85, .85], [11.7, .05, .14, .26, .38, 1, 1]],
        frames: [[1.28], [2.75, -90, 60], [7.58]],
    },
    lofts: [
        {name: "Engine deck", painted: true, sides: 48, rings: [[2.9, -.25, .25, .6, .84, 1], [3.2, -.48, .48, .6, .96, .8], [3.6, -.6, .6, .55, 1.12, .65], [4.1, -.68, .68, .5, 1.19, .58], [5.2, -.7, .7, .5, 1.17, .58], [6.0, -.58, .58, .5, 1.02, .65], [6.6, -.38, .38, .5, .82, .8], [7.0, -.15, .15, .45, .69, 1]]},
        {name: "Engine housing", mirror: true, painted: true, sides: 32, rings: [[4.35, .42, .7, .62, 1.02, .8], [4.5, .38, .8, .54, 1.1, .6], [5.4, .36, .8, .54, 1.1, .6], [5.9, .4, .7, .6, 1.02, .8]]}, {name: "Engine intake", mirror: true, material: "dark", sides: 24, rings: [[4.32, .46, .68, .66, .98, .8], [4.38, .46, .69, .65, .99, .8]]},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 26, rings: [[5.7, .4, .7, .72, 1.04, 1], [6.05, .5, .82, .8, 1.12, 1], [6.25, .56, .88, .83, 1.15, 1]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 26, rings: [[6.235, .59, .85, .86, 1.12, 1], [6.265, .59, .85, .86, 1.12, 1]]},
        {name: "Search radar", sides: 44, rings: [[.42, -.18, .18, -1.24, -1.0, 1], [.5, -.42, .42, -1.32, -.95, .7], [.95, -.56, .56, -1.35, -.92, .62], [1.4, -.42, .42, -1.32, -.95, .7], [1.48, -.18, .18, -1.24, -1.0, 1]]},
        {name: "Main gear fairing", mirror: true, painted: true, sides: 32, rings: [[4.2, .8, .96, -.92, -.7, 1], [4.45, .74, 1.16, -1.0, -.52, .7], [5.2, .7, 1.26, -1.02, -.45, .58], [5.8, .62, 1.14, -.96, -.5, .7], [6.15, .58, .85, -.82, -.62, 1]]},
        {name: "Drive shaft cover", painted: true, rings: [[6.8, -.09, .09, .5, .8, .7], [10.4, -.08, .08, .4, .62, .7]]},
    ],
    turrets: [{name: "Sensor turret", at: [.42, 0, .06], radius: .2}],
    windows: [
        {on: "front", points: [[.04, .12], [.04, .62], [.42, .6], [.6, .46], [.68, .1]]}, {on: "front", points: [[.08, .69], [.38, .67], [.36, .76], [.08, .78]]},
        {points: [[1.55, -.12], [1.9, .42], [2.08, .42], [2.0, -.18]]}, {points: [[2.07, .02], [2.17, .44], [2.68, .44], [2.68, .02]]}, {points: [[2.0, -.05], [2.0, -.32], [2.24, -.42], [2.46, -.32], [2.62, -.05]]}, {points: [[1.42, -.7], [1.46, -.28], [1.82, -.28], [1.82, -.7]]}, {points: pane(2.93, 3.7, -.3, .4, .07)},
    ],
    probes: [{name: "Turret mount", from: [.42, 0, -.25], to: [.42, 0, .0], radius: .13, mirror: false, material: "body"}, {name: "Rotor head cover", from: [4.07, 0, 1.45], to: [4.07, 0, 1.53], radius: .2, tip: .14, material: "hub", mirror: false}, {name: "Air data probe", from: [1.0, .68, -.35], to: [.8, .85, -.35], radius: .015}, {name: "Tail rotor shaft", from: [11.85, .05, 1.36], to: [11.85, .36, 1.36], radius: .07, material: "hub", mirror: false},
        ...[7.95, 9.0].map((x, i) => ({name: `Boom antenna ${i + 1}`, from: [x, 0, .0], to: [x + .04, 0, -.3], radius: .07, tip: .05, mirror: false})), {name: "Weapon pylon", from: [4.0, .9, -.55], to: [4.0, 1.45, -.5], radius: .07, material: "body"}, {name: "Weapon rail", from: [3.5, 1.42, -.55], to: [4.7, 1.42, -.55], radius: .06}],
    panels: [
        {name: "Vertical fin", plane: "side", rows: [[.05, 10.7, 11.75, 0, .2], [.5, 10.55, 11.95, 0, .19], [1.35, 11.35, 12.28, 0, .15], [1.62, 11.58, 12.35, 0, .11], [1.66, 11.68, 12.3, 0, .05]]},
        {name: "Tailplane", mirror: true, rows: [[.05, 10.6, 11.5, .3, .1], [1.25, 10.85, 11.45, .3, .07], [1.35, 10.95, 11.44, .3, .03]]},
        {name: "Tail end plate", mirror: true, plane: "side", rows: [[.02, 10.95, 11.4, 1.3, .04], [.6, 10.9, 11.55, 1.3, .05]]},
    ],
    rotors: [
        {name: "Main rotor", at: [4.07, 0, 1.36], axis: [-.07, 0, 1], diameter: 12.8, blades: 4, turn: 22, cone: .03, hub: {radius: .2, height: .16, cuff: .16}, mast: {length: .4, radius: .13}, rows: [[.12, .08, -.08], [.2, .11, -.17], [.24, .13, -.27], [.83, .13, -.27], [.86, .25, -.27], [.94, .23, -.27], [.965, .0, -.3], [1, -.18, -.35]]},
        {name: "Tail rotor", at: [11.85, .38, 1.36], axis: [0, 1, 0], diameter: 2.36, blades: 4, turn: 24, pitch: 6, twist: -4, hub: {radius: .09, height: .13, cuff: .09}, rows: [[.18, .04, -.04], [.28, .06, -.12], [1, .06, -.12]]},
    ],
    outlets: [{at: [6.32, .72, .99], axis: [1, .25, .15], radius: .15, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [5.2, 1.0, -.85], knee: [5.25, 1.08, -1.05], axle: [5.3, 1.24, -1.3], stub: 1.1, radius: .24, width: .16, strut: .05},
        {name: "Nose gear", mirror: true, top: [1.95, 0, -.95], knee: [1.95, 0, -1.15], axle: [1.95, .12, -1.36], stub: 0, radius: .18, width: .11, strut: .045},
    ]},
    lines: [{on: "body", width: .01, paths: [loop([[2.75, -.72], [2.75, .46], [3.93, .46], [3.93, -.72]]), [[1.3, -.8], [2.75, -.82]], [[3.93, .46], [7.5, .43]], [[2.75, -.7], [5.15, -.7]], [[4.45, .5], [4.45, 1.1]], [[7.7, .4], [10.9, .35]], loop([[.3, -.75], [1.2, -.78], [1.2, -.3], [.3, -.34]])]}, {on: "Vertical fin", paths: [[[11.0, .5], [11.95, 1.35]]]}],
    markings: [{on: "body", at: [8.4, .25], size: .16, shapes: roundel(["#4c5a78", 1], ["#97504e", .42])}, {on: "body", at: [9.7, .24], size: .17, shapes: text("ROYAL NAVY", ink, .15, .7)}, {on: "Vertical fin", at: [11.75, .85], size: .2, shapes: text("ZZ 396", ink, .15, .62)}],
    lights: {wing: [5.0, 1.27, -.7], landing: [1.8, .25, -1.02], tail: [12.35, 0, 1.4], upper: [5.9, 0, 1.04], lower: [4.2, 0, -1.04], nose: [2.1, 0, -1.04]},
    brand: {on: "Tailplane", limits: [.2, 1.25], word: [11.3, .7, .06], globe: [11.0, .45, .07]},
};
