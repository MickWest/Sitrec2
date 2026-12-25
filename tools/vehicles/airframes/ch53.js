// The CH-53K King Stallion. Hull, engine housings, windows and tail come from a small three-view line drawing of the CH-53. ../measuredAirframe.js
// explains the row layouts. The rows are in drawing units: the published fuselage length makes a unit 1.04 m. The larger engines and side fairings,
// the canted fin, the seven-blade rotor and the refueling probe of the K follow photographs and published sizes.
import {pane, round, text, usStar} from "./markings.js";

const ink = "#4b5458", loop = points => [...points, points[0]];

export const CH53K = {
    name: "CH-53K King Stallion", length: 21.9, area: 6, seamColor: "#59646a",
    body: {
        rings: [
            [0, .3, -1.35, -1.15, -.95, .9, .9], [.05, .7, -1.48, -1.12, -.72, .75, .8], [.18, .98, -1.6, -1.05, -.42, .62, .7], [.45, 1.22, -1.76, -.92, .05, .52, .6], [.8, 1.36, -1.86, -.8, .52, .46, .55], [1.3, 1.46, -1.9, -.7, .85, .42, .5], [1.9, 1.5, -1.9, -.65, 1.14, .4, .48], [2.5, 1.52, -1.9, -.6, 1.28, .4, .46],
            [4, 1.53, -1.9, -.6, 1.34, .38, .44], [11.4, 1.53, -1.9, -.55, 1.4, .38, .46], [12.3, 1.52, -1.88, -.5, 1.42, .4, .48], [13.4, 1.46, -1.42, -.25, 1.42, .42, .5], [14.6, 1.36, -.98, .0, 1.42, .45, .52], [15.6, 1.2, -.45, .25, 1.42, .48, .55], [16.6, .98, .12, .55, 1.42, .52, .58], [17.3, .82, .55, .75, 1.42, .55, .6], [18.6, .62, .64, .85, 1.4, .6, .65], [20.0, .42, .67, .9, 1.32, .7, .75], [20.4, .12, .85, .95, 1.12, 1, 1]],
        frames: [[2.42, -90, 60], [5.8, -90, 0], [12.35, -80, 90], [15.0, -80, 90], [17.2]],
    },
    lofts: [
        {name: "Rotor pylon", painted: true, sides: 52, rings: [[2.35, -.4, .4, 1.1, 1.36, .9], [3.1, -.85, .85, 1.1, 1.72, .7], [4.6, -1.1, 1.1, 1.1, 2.12, .58], [6.3, -1.22, 1.22, 1.1, 2.4, .5], [8, -1.25, 1.25, 1.1, 2.6, .5], [9.6, -1.22, 1.22, 1.1, 2.64, .52], [10.5, -1.05, 1.05, 1.1, 2.36, .6], [11.2, -.72, .72, 1.1, 1.78, .75], [11.6, -.35, .35, 1.1, 1.45, 1]]},
        {name: "Engine intake barrel", mirror: true, sides: 40, material: "dark", rings: [[2.7, 1.3, 2.15, .68, 1.5, 1], [2.85, 1.12, 2.32, .5, 1.68, 1], [4.4, 1.1, 2.34, .48, 1.7, 1], [4.6, 1.2, 2.24, .58, 1.6, 1]]}, {name: "Intake cap", mirror: true, sides: 36, rings: [[2.62, 1.5, 1.95, .88, 1.3, 1], [2.7, 1.34, 2.11, .7, 1.48, 1], [2.8, 1.28, 2.17, .64, 1.54, 1]]}, ...[3.3, 3.75, 4.2].map((x, i) => ({name: `Intake ring ${i + 1}`, mirror: true, sides: 36, rings: [[x, 1.09, 2.35, .47, 1.71, 1], [x + .07, 1.09, 2.35, .47, 1.71, 1]]})),
        {name: "Engine nacelle", mirror: true, painted: true, sides: 40, rings: [[4.5, 1.0, 2.3, .46, 1.7, .9], [4.8, .95, 2.36, .42, 1.76, .8], [6.4, .9, 2.32, .46, 1.74, .8], [7.3, .95, 2.18, .56, 1.68, .9], [7.7, 1.05, 2.05, .66, 1.6, 1]]},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 30, rings: [[7.62, 1.12, 2.02, .72, 1.56, 1], [8.1, 1.25, 2.1, .76, 1.54, 1]]}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 30, rings: [[8.08, 1.31, 2.04, .81, 1.49, 1], [8.13, 1.31, 2.04, .81, 1.49, 1]]},
        {name: "Side fairing", mirror: true, painted: true, sides: 44, rings: [[3.3, 1.3, 1.7, -1.62, -1.15, 1], [3.9, 1.2, 2.25, -1.86, -.72, .7], [5.2, 1.2, 2.62, -1.94, -.42, .5], [8, 1.2, 2.72, -1.95, -.35, .45], [10.4, 1.2, 2.66, -1.94, -.45, .5], [11.6, 1.2, 2.3, -1.84, -.75, .7], [12.4, 1.25, 1.75, -1.6, -1.1, 1]]},
        {name: "Center intake", painted: true, sides: 32, mouth: {depth: .5, lip: .05}, rings: [[5.0, .05, .95, 1.9, 2.5, .6], [5.2, .02, 1.0, 1.85, 2.56, .6], [6.4, .0, 1.0, 1.8, 2.6, .7]]},
        {name: "Drive shaft cover", painted: true, rings: [[11.2, -.2, .2, 1.2, 1.6, .7], [15, -.17, .17, 1.2, 1.56, .7], [19.6, -.15, .15, 1.1, 1.48, .7]]},
    ],
    windows: [
        {on: "front", points: [[.06, -.14], [.06, .56], [.52, .54], [.56, -.16]]}, {on: "front", points: [[.64, -.16], [.6, .52], [1.02, .4], [1.16, -.2]]}, {on: "front", points: [[.6, -1.45], [.6, -.52], [1.12, -.52], [1.18, -.8], [1.1, -1.35]]},
        {points: [[.62, -.2], [1.02, .55], [1.28, .55], [1.1, -.2]]}, {points: [[1.38, -.2], [1.5, .55], [2.05, .55], [2.05, -.2]]}, {points: [[.42, -1.3], [.44, -.6], [1.0, -.6], [.8, -1.4]]}, {points: [[1.15, -1.7], [1.1, -1.05], [1.75, -1.05], [1.6, -1.7]]},
        ...[3.35, 6.15, 8.94, 11.2].map(x => ({points: pane(x, x + .58, -.36, .22, .06)})),
    ],
    tubes: [{name: "Refueling probe", radius: .07, mirror: false, material: "body", points: [[3.4, -1.45, -1.35], [2.2, -1.62, -1.35], [.4, -1.62, -1.32], [-2.6, -1.62, -1.3]]}],
    probes: [{name: "Refueling probe tip", from: [-2.55, -1.62, -1.3], to: [-2.95, -1.62, -1.3], radius: .1, tip: .07, mirror: false}, {name: "Rotor head cover", from: [7.1, 0, 3.3], to: [7.1, 0, 3.48], radius: .5, tip: .3, material: "hub", mirror: false}, {name: "Air data probe", from: [.4, .8, .1], to: [.1, .95, .14], radius: .025}, {name: "Boom antenna", from: [15.75, 0, 1.42], to: [15.8, 0, 1.75], radius: .08, tip: .05, mirror: false},
        {name: "Tail rotor shaft", from: [21.55, .75, 3.72], to: [21.55, 1.35, 3.95], radius: .14, material: "hub", mirror: false}, {name: "Tailplane strut", from: [20.4, -.0, 2.0], to: [20.9, -1.85, 3.1], radius: .07, mirror: false, material: "body"}],
    turrets: [{name: "Sensor turret", at: [.25, 0, -1.78], radius: .24}],
    panels: [
        // The fin leans to port, and the gull-shaped tailplane leaves its top to starboard.
        {name: "Vertical fin", plane: "side", rows: [[.7, 18.7, 20.4, 0, .45], [1.4, 19.35, 20.75, .08, .42], [3.4, 20.7, 21.8, .7, .34], [3.8, 20.98, 21.9, .82, .26], [3.9, 21.15, 21.8, .85, .1]]},
        {name: "Tailplane", rows: [[-3.6, 20.45, 21.45, 3.42, .1], [-3.45, 20.35, 21.5, 3.4, .15], [-1.7, 20.35, 21.65, 3.2, .22], [.75, 20.5, 21.7, 3.62, .28]]},
    ],
    rotors: [
        {name: "Main rotor", at: [7.1, 0, 3.12], axis: [-.087, 0, 1], diameter: 24.08, blades: 7, turn: 12, cone: .02, hub: {radius: .52, height: .34, cuff: .26}, mast: {length: .7, radius: .3}, rows: [[.11, .12, -.12], [.15, .2, -.3], [.19, .26, -.6], [.94, .26, -.6], [.97, .1, -.68], [1, -.25, -.8]]},
        {name: "Tail rotor", at: [21.55, 1.38, 3.96], axis: [0, .94, .34], diameter: 5.85, blades: 4, turn: 20, pitch: 6, twist: -4, hub: {radius: .22, height: .3, cuff: .18}, rows: [[.16, .08, -.08], [.24, .12, -.28], [1, .12, -.28]]},
    ],
    outlets: [{at: [8.2, 1.7, 1.15], axis: [1, .25, 0], radius: .4, mirror: true}],
    gear: {legs: [
        ...[1.95, 2.45].map((w, i) => ({name: i ? "outer main wheel" : "inner main wheel", mirror: true, top: [10.6, 2.2, -1.7], knee: [10.4, 2.2, -2.0], axle: [10.3, w, -2.3], stub: 2.2, radius: .36, width: .28, strut: .1})),
        {name: "Nose gear", mirror: true, top: [3.2, 0, -1.8], knee: [3.1, 0, -2.0], axle: [3.05, .24, -2.33], stub: 0, radius: .33, width: .24, strut: .09},
    ]},
    lines: [
        {on: "body", width: .012, paths: [[[2.42, .35], [12.35, .35]], [[2.42, -.75], [3.4, -.75]], [[3.32, -.6], [3.32, .35]], [[5.8, -.35], [5.8, .35]], [[10.0, -.35], [10.0, .95]], loop(pane(8.35, 8.5, -.1, .85, .05)), [[12.35, .45], [15.0, .7]], [[12.6, -1.4], [15.0, -.6], [17.1, .3]]]},
        {on: "Vertical fin", paths: [[[19.8, 1.5], [21.2, 3.6]]]},
    ],
    markings: [{on: "body", at: [14.0, .75], size: .5, shapes: text("MARINES", ink, .15, .7)}, {on: "body", at: [12.0, -.95], size: .3, shapes: usStar("#5d676c", "#98a3a7")}, {on: "body", at: [1.1, -.42], size: .28, shapes: text("04", ink, .15, .66)}],
    lights: {wing: [7, 2.74, -.9], landing: [2.6, .5, -1.95], tail: [21.9, .8, 3.6], upper: [10.2, 0, 2.52], lower: [8, 0, -1.92], nose: [3.6, 0, -1.95]},
    brand: {on: "Tailplane", limits: [-3.4, .6], word: [21.2, -1.8, .2], globe: [20.8, -.6, .22]},
};
