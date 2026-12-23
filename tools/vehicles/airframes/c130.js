// The C-130 Hercules family, read from a detailed three-view line drawing of the C-130J with its panel
// joints. ../measuredAirframe.js explains the row layouts. The length and span of the drawing agree with the published
// 29.79 m and 40.41 m to .3%. The C-130H has the same airframe with four-blade propellers and wing tanks. The
// C-130J-30 has two fuselage plugs of 2.54 m and 2.03 m. Paint and markings come from photographs.
import {shiftStations} from "./stations.js";

const circle = (x, h, r = .165, n = 20) => Array.from({length: n}, (_, i) => [x + r*Math.cos(i/n*2*Math.PI), h + r*Math.sin(i/n*2*Math.PI)]);
const loop = points => [...points, points[0]];
const box = (x0, x1, y0, y1) => loop([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const round = (w, h, rows) => rows.map(([x, r]) => [x, w - r, w + r, h - r, h + r, 1]);
const text = (value, hex, weight = .15, squeeze = .72) => [[hex, "text", value, weight, squeeze]];
const portholes = [[5.95, -.18], [7.05, -.18], [8.08, -.18], [9.9, .52], [15.0, .65], [15.95, .58], [17.1, .5]];
// [name, distance from the centerline, height above the inner engine]
const engines = [["Inner", 4.97, 0], ["Outer", 10.02, .24]];

function hercules({name, blades, spinner, tanks = true, base, camo, markings, tone = "#5b6266"}) {
    return {
        name, length: 29.79, span: 40.41, area: 162.1, base, camo, seamColor: tone, bladeColor: "#25272a",
        body: {
            rings: [
                [0, .02, -.06, -.02, .02, 1, 1], [.03, .22, -.2, -.02, .19, 1, 1], [.1, .4, -.35, -.02, .34, 1, 1], [.25, .53, -.49, -.01, .47, 1, 1], [.5, .64, -.6, 0, .6, 1, 1], [1, .86, -.78, .01, .73, .97, 1], [1.25, .98, -.87, .03, .84, .95, .98],
                [1.5, 1.1, -.96, .06, 1.1, .92, .95], [1.7, 1.2, -1.03, .1, 1.35, .9, .92], [2.0, 1.34, -1.13, .16, 1.68, .88, .92], [2.35, 1.48, -1.23, .22, 1.95, .87, .94], [2.7, 1.62, -1.31, .27, 2.14, .86, .96], [3.4, 1.86, -1.43, .32, 2.34, .86, .98],
                [4, 2.0, -1.49, .36, 2.44, .85, 1], [4.6, 2.09, -1.5, .39, 2.5, .85, 1], [5.3, 2.14, -1.5, .42, 2.52, .85, 1], [8, 2.15, -1.5, .42, 2.52, .85, 1], [16.3, 2.16, -1.5, .42, 2.52, .85, 1], [17, 2.16, -1.45, .43, 2.52, .85, 1], [17.7, 2.15, -1.3, .47, 2.52, .85, 1],
                [18.5, 2.15, -1.05, .56, 2.52, .83, 1], [19.3, 2.14, -.74, .68, 2.52, .8, 1], [20.3, 2.13, -.34, .86, 2.52, .77, 1], [21.2, 2.11, .02, 1.06, 2.52, .74, 1], [22, 2.07, .38, 1.27, 2.52, .72, .98], [23, 1.94, .83, 1.56, 2.52, .7, .95],
                [24, 1.77, 1.29, 1.85, 2.52, .7, .9], [25, 1.58, 1.7, 2.12, 2.53, .72, .85], [26, 1.4, 1.79, 2.18, 2.54, .75, .85], [26.7, 1.3, 1.9, 2.24, 2.55, .78, .85], [27.5, 1.17, 2.09, 2.34, 2.57, .8, .85], [28.3, .98, 2.26, 2.43, 2.58, .85, .9],
                [28.9, .76, 2.32, 2.46, 2.59, .9, .95], [29.4, .56, 2.34, 2.47, 2.6, 1, 1], [29.68, .33, 2.38, 2.48, 2.58, 1, 1], [29.79, .04, 2.46, 2.48, 2.5, 1, 1],
            ],
            splits: [{at: 1.12, before: ["Radome", "radome"]}],
            frames: [[1.12], [3.4], [5.35, -90, 90], [7.8, -90, 90], [16.65, 20, 90], [17.7], [20.45, 0, 90], [22.9, 0, 90]],
        },
        // The engines and tanks are not "painted": hull windows and lines would jump out to them.
        lofts: [
            {name: "Main gear fairing", mirror: true, painted: true, sides: 40, rings: [
                [9.18, 1.9, 2.2, -.68, -.48, 1], [9.3, 1.7, 2.31, -.86, -.26, .8], [9.7, 1.6, 2.41, -1.08, .05, .6], [10.3, 1.6, 2.46, -1.28, .25, .48], [11.1, 1.6, 2.49, -1.43, .42, .4], [11.7, 1.6, 2.5, -1.47, .47, .38], [14.4, 1.6, 2.5, -1.48, .47, .38],
                [15.4, 1.6, 2.46, -1.32, .43, .42], [16.2, 1.6, 2.36, -1.12, .37, .5], [16.55, 1.6, 2.24, -1.02, .31, .6]]},
            // The wing passes over the cabin under a shallow fairing.
            {name: "Wing center fairing", painted: true, sides: 36, rings: [[9.9, -.7, .7, 1.8, 2.52, .9], [10.5, -1.5, 1.5, 1.6, 2.6, .75], [11.3, -1.95, 1.95, 1.4, 2.7, .6], [12.5, -2.05, 2.05, 1.4, 2.9, .55], [14, -2.05, 2.05, 1.4, 2.82, .55], [15.5, -1.9, 1.9, 1.4, 2.62, .65], [16.2, -1.4, 1.4, 1.7, 2.53, .8], [16.6, -.7, .7, 2.0, 2.46, .9]]},
            ...engines.flatMap(([side, w, up]) => [
                {name: `${side} engine nacelle`, mirror: true, sides: 36, rings: [[9.1, .34, 1.62, 2.28, .95], [9.18, .4, 1.25, 2.36, .75], [9.5, .455, 1.1, 2.45, .68], [10.2, .5, 1.04, 2.55, .62], [11.2, .52, 1.1, 2.6, .62], [12, .5, 1.26, 2.52, .68], [12.7, .42, 1.58, 2.4, .78], [13.3, .3, 1.84, 2.3, .9], [13.8, .1, 2.04, 2.2, 1]]
                    .map(([x, half, low, high, e]) => [x, w - half, w + half, low + up, high + up, e])},
                {name: `${side} engine air scoop`, mirror: true, material: "dark", sides: 24, rings: [[9.14, w - .24, w + .24, 1.33 + up, 1.56 + up, .8], [9.2, w - .25, w + .25, 1.32 + up, 1.57 + up, .8]]},
                {name: `${side} exhaust duct`, mirror: true, material: "exhaust", sides: 24, rings: [[12.2, w - .2, w + .2, 1.36 + up, 1.75 + up, 1], [12.75, w - .24, w + .24, 1.38 + up, 1.84 + up, 1], [13.05, w - .24, w + .24, 1.4 + up, 1.86 + up, 1]]},
                {name: `${side} exhaust opening`, mirror: true, material: "dark", sides: 24, rings: [[13.0, w - .21, w + .21, 1.43 + up, 1.83 + up, 1], [13.062, w - .21, w + .21, 1.43 + up, 1.83 + up, 1]]},
            ]),
            ...tanks ? [
                {name: "External fuel tank", mirror: true, sides: 32, rings: round(7.42, .82, [[9.83, .04], [9.88, .15], [10.05, .29], [10.4, .43], [10.9, .54], [11.5, .575], [15.4, .575], [16.0, .46], [16.8, .25], [17.4, .1], [17.52, .03]])},
                {name: "Fuel tank pylon", mirror: true, sides: 12, rings: [[11.9, 7.38, 7.46, 1.3, 2.0, .5], [12.2, 7.33, 7.51, 1.3, 2.1, .5], [14.6, 7.33, 7.51, 1.3, 2.1, .5], [15.1, 7.39, 7.45, 1.3, 2.0, .5]]}] : [],
        ],
        windows: [
            {on: "front", single: 1, points: [[-.25, 1.24], [.25, 1.24], [.23, 1.62], [-.23, 1.62]]},
            {on: "front", points: [[.31, 1.23], [.6, 1.18], [.66, 1.54], [.29, 1.62]]}, {on: "front", points: [[.67, 1.16], [.92, 1.12], [1.02, 1.46], [.74, 1.53]]},
            // Side panes in two rows, two small ones low in front, and the pair next to the pilots' feet.
            {points: [[2.05, 1.22], [2.25, 1.2], [2.4, 1.55], [2.2, 1.6]]}, {points: [[2.33, 1.17], [2.61, 1.14], [2.74, 1.56], [2.48, 1.59]]}, {points: [[2.69, 1.14], [2.97, 1.14], [3.07, 1.55], [2.81, 1.56]]},
            {points: [[2.27, 1.66], [2.45, 1.64], [2.53, 1.85], [2.38, 1.86]]}, {points: [[2.54, 1.64], [2.77, 1.63], [2.83, 1.85], [2.62, 1.86]]}, {points: [[2.87, 1.63], [3.08, 1.63], [3.08, 1.85], [2.91, 1.86]]},
            {points: [[1.36, .6], [1.5, .57], [1.61, .76], [1.47, .8]]}, {points: [[1.52, .86], [1.64, .84], [1.76, 1.06], [1.66, 1.08]]},
            {points: [[1.89, .2], [2.1, .2], [2.1, .7], [1.89, .7]]}, {points: [[2.2, .2], [2.46, .2], [2.46, .7], [2.2, .7]]},
            ...portholes.map(([x, h]) => ({points: circle(x, h)})),
        ],
        probes: [
            {name: "Air data probe", from: [2.75, 1.2, 1.9], to: [2.65, 1.42, 1.95], radius: .02, tip: .015}, {name: "Air data tube", from: [2.7, 1.42, 1.95], to: [2.35, 1.42, 1.95], radius: .016},
            {name: "Upper antenna", from: [6.6, 0, 2.5], to: [6.8, 0, 2.85], radius: .04, tip: .02, mirror: false}, {name: "Belly antenna", from: [6.6, 0, -1.48], to: [6.8, 0, -1.8], radius: .04, tip: .02, mirror: false},
        ],
        panels: [
            {name: "Wing", mirror: true, step: .8, rows: [[1.6, 11.24, 16.15, 2.2, .84], [5.62, 11.3, 16.15, 2.2, .82], [10, 11.5, 15.6, 2.33, .66], [13.9, 11.65, 15.1, 2.47, .5], [19.72, 11.87, 14.38, 2.72, .27], [20.05, 12.0, 13.75, 2.73, .18], [20.205, 12.45, 13.1, 2.73, .05]]},
            {name: "Tailplane", mirror: true, rows: [[.7, 24.02, 28.4, 2.36, .46], [1.75, 24.3, 28.2, 2.37, .42], [7.4, 25.58, 27.5, 2.4, .2], [7.78, 25.82, 27.46, 2.4, .14], [7.95, 26.3, 27.3, 2.4, .04]]},
            {name: "Dorsal fin", plane: "side", material: "body", rows: [[2.38, 17.0, 24.8, 0, .5], [2.52, 17.75, 24.6, 0, .4], [3.0, 20.1, 24.4, 0, .3], [3.5, 22.65, 24.2, 0, .24], [3.62, 22.95, 24.2, 0, .2]]},
            {name: "Vertical fin", plane: "side", rows: [[2.4, 22.5, 28.94, 0, .8], [3.6, 22.95, 28.74, 0, .72], [4.0, 23.28, 28.68, 0, .7], [8.4, 25.74, 28.0, 0, .33], [8.9, 25.97, 27.92, 0, .28], [9.25, 26.17, 27.78, 0, .2], [9.41, 26.45, 27.5, 0, .06]]},
        ],
        propellers: engines.map(([side, w, up]) => ({name: `${side} propeller`, mirror: true, at: [8.87, w, 1.95 + up], direction: -1, diameter: 4.11, hub: {radius: .2, height: .3, cuff: .12}, spinner, ...blades})),
        outlets: engines.map(([, w, up]) => ({at: [13.07, w, 1.63 + up], axis: [1, 0, 0], radius: .2, mirror: true})),
        gear: {legs: [
            {name: "forward main gear", mirror: true, top: [12.35, 2.1, -.9], knee: [12.35, 2.1, -1.2], axle: [12.35, 2.14, -1.57], stub: 1.9, radius: .6, width: .46, strut: .1},
            {name: "aft main gear", mirror: true, top: [13.88, 2.1, -.9], knee: [13.88, 2.1, -1.2], axle: [13.88, 2.14, -1.57], stub: 1.9, radius: .6, width: .46, strut: .1},
            {name: "Nose gear", mirror: true, top: [3.35, 0, -1.3], knee: [3.4, 0, -1.5], axle: [3.45, .27, -1.69], stub: 0, radius: .48, width: .3, strut: .09, doors: [[[2.7, .5, -1.3], [4.1, .5, -1.5], [4.0, .62, -1.85], [2.8, .62, -1.7]]]},
        ]},
        lines: [
            {on: "body", paths: [box(1.6, 3.35, -1.0, .15), [[3.4, .15], [5.35, .15], [5.35, -1.15], [3.4, -1.15]], [[3.1, 1.05], [4.45, 1.05], [5.35, .97]], [[1.12, .75], [1.6, .15]], box(16.63, 17.5, -1.0, .74), [[5.35, 1.78], [16.6, 1.78]], [[5.35, -1.12], [9.3, -1.12]], [[6.62, -1.12], [6.62, 1.78]],
                [[8.52, -.62], [8.52, 1.15], [9.3, 1.15]], box(9.64, 10.17, .24, .97), [[17.7, 1.62], [19.2, 1.92], [22, 2.08], [24, 2.18]], [[17.7, -.55], [18.6, -.38], [20.3, .2], [24.7, 2.0]], [[19.4, -.05], [19.4, 1.95]], [[21.2, .5], [21.2, 2.04]]]},
            {on: "body", paths: [[[11.65, -1.4], [11.65, .45]], [[14.7, -1.4], [14.7, .45]], [[9.35, -.65], [14.7, -.65]], [[10.3, -1.2], [10.3, -.55], [11.3, -.5], [11.3, -1.35]]]},
            {on: "Wing", width: .03, paths: [[[14.25, 2.2], [14.25, 5.62], [13.85, 13.85], [15.05, 13.95]], [[13.85, 13.85], [13.65, 19.6]]]},
            {on: "Wing", paths: [[[12.1, 2.2], [12.25, 19.7]], [[13.55, 2.2], [13.2, 19.7]], [[11.3, 5.62], [16.1, 5.62]], [[14.25, 9.9], [15.55, 9.9]], [[11.52, 10.7], [12.1, 10.7]], [[11.6, 12.05], [12.1, 12.05]], [[11.75, 16.6], [12.2, 16.6]]]},
            {on: "Wing", faces: [1], paths: [14.0, 15.7, 17.4, 19.1].map(w => box(12.65, 13.12, w - 1.2, w))},
            {on: "Tailplane", width: .03, paths: [[[26.8, 1.3], [26.8, 7.8]]]}, {on: "Tailplane", paths: [[[25.1, 1.8], [26.05, 7.4]], [[25.0, 4.5], [25.55, 4.35]]]},
            {on: "Vertical fin", width: .03, paths: [[[27.4, 2.7], [27.4, 9.2]]]}, {on: "Vertical fin", paths: [[[24.3, 4.0], [26.15, 8.85]], [[25.9, 8.9], [27.4, 8.9]], [[27.4, 6.3], [28.3, 6.3]]]},
            {on: "top", paths: [[[5.4, .55], [9.9, .55]], [[5.4, 1.55], [9.9, 1.55]], [[17.7, .55], [24.5, .55]]]},
        ],
        markings,
        lights: {wing: [12.6, 20.17, 2.73], landing: [11.4, 7.0, 2.1], tail: [29.84, 0, 2.48], upper: [9.0, 0, 2.6], lower: [8.0, 0, -1.58], nose: [3.4, 0, -1.55]},
        brand: {on: "Wing", limits: [2.6, 19], word: [14.4, 9.5, .95], globe: [12.9, 7.6, 1.1]},
    };
}

const four = {blades: 4, turn: 45, rows: [[.12, .06, -.07], [.2, .12, -.13], [.35, .2, -.2], [.6, .235, -.235], [.99, .21, -.21], [1, .19, -.19]]};
const six = {blades: 6, turn: 30, rows: [[.12, .06, -.07], [.2, .12, -.12], [.35, .2, -.15], [.55, .23, -.17], [.75, .18, -.23], [.9, .05, -.32], [1, -.16, -.37]]};
const cone = [[-.26, .33], [-.1, .325], [.1, .28], [.3, .19], [.45, .08], [.52, .005]];
const ink = "#3d4448", red = "#a8262a", white = "#dfe0da", green = "#2c6b43";
const insignia = [[ink, "rect", -1, -.24, -.47, .24], [ink, "rect", .47, -.24, 1, .24], [ink, "circle", .5], ["#949ca1", "star", .47]];
const airForce = serial => [
    {on: "body", at: [6.7, 1.42], size: .42, shapes: text("US AIR FORCE", ink)}, {on: "body", at: [20.3, 1.2], size: .72, shapes: insignia},
    {on: "Vertical fin", at: [26.1, 5.6], size: .55, shapes: text(serial, ink)}, {on: "Wing", at: [13.2, 16.6], size: 1.1, sides: [1], shapes: insignia},
];
export const C130H = hercules({name: "C-130H Hercules", blades: four, spinner: cone, markings: airForce("30584")});
export const C130H_IRAN = hercules({name: "C-130H Hercules · Iranian scheme", blades: four, spinner: cone, tone: "#6d5a3d", base: "#c2a26b", camo: [{color: "#86653f", size: 7.5, seed: 2.6, level: .15, soft: .3}], markings: [
    {on: "body", at: [20.3, 1.2], size: .36, shapes: [[green, "circle", 1], [white, "circle", .72], [red, "circle", .42]]},
    {on: "Vertical fin", at: [26.4, 6.6], size: .8, hoist: true, shapes: [[green, "rect", -1, .17, 1, .5], [white, "rect", -1, -.17, 1, .17], [red, "rect", -1, -.5, 1, -.17]]},
    {on: "Vertical fin", at: [26.2, 5.4], size: .5, shapes: text("5-8503", "#1c1d19")},
]});
// The first plug is ahead of the wing, and the second one is behind the wheels.
const J = hercules({name: "C-130J-30 Super Hercules", blades: six, spinner: cone, tanks: false, markings: airForce("85714")});
export const C130J30 = {...shiftStations(J, x => x + (x > 6.55 ? 2.54 : 0) + (x > 16.6 ? 2.03 : 0)), length: 34.36, span: 40.41};
