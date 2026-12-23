// CH-47 Chinook, read from a small three-view line drawing and checked against photographs.
// ../measuredAirframe.js explains the row layouts. The 15.54 m fuselage sets the scale, and it agrees with
// the published width, height and distance between the rotors to 2%. The window outlines, engine screens,
// rotor heads and wheel positions are placed from photographs.
const circle = (x, h, r, n = 24) => Array.from({length: n}, (_, i) => [x + r*Math.cos(i/n*2*Math.PI), h + r*Math.sin(i/n*2*Math.PI)]);
const loop = points => [...points, points[0]];
const box = (x0, x1, y0, y1) => loop([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const round = (h, w, rows) => rows.map(([x, r]) => [x, w - r, w + r, h - r, h + r, 1]);
const blade = [[.1, .1, -.1], [.16, .13, -.18], [.2, .2, -.61], [.97, .2, -.61], [1, .12, -.6]];
const portholes = [5.07, 7.07, 9.1, 11.1];

function chinook({name, base, camo, screens = true, markings}) {
    return {
        name, length: 15.54, base, camo,
        seamColor: "#3f3f33",
        body: {
            rings: [
                [0, .1, -.12, -.06, 0, 1, 1], [.015, .27, -.25, -.06, .09, .95, .95], [.05, .42, -.33, -.06, .15, .85, .9], [.12, .58, -.44, -.06, .22, .75, .85], [.25, .75, -.57, -.06, .3, .65, .8], [.5, .92, -.7, -.06, .4, .55, .75],
                [.75, 1.05, -.78, -.05, .47, .48, .7], [.86, 1.09, -.805, -.04, .54, .45, .62], [.97, 1.125, -.825, -.02, .8, .42, .55], [1.1, 1.16, -.85, 0, 1.08, .4, .52], [1.25, 1.2, -.87, 0, 1.29, .38, .55], [1.5, 1.26, -.9, 0, 1.42, .35, .6], [2, 1.32, -.95, 0, 1.5, .32, .64],
                [2.6, 1.36, -.975, 0, 1.53, .3, .66], [3.6, 1.38, -1, 0, 1.54, .3, .66], [6, 1.38, -1.01, 0, 1.54, .3, .66], [11.7, 1.38, -1.02, 0, 1.53, .3, .66], [12.5, 1.37, -.95, .02, 1.5, .33, .66], [13, 1.36, -.86, .06, 1.46, .36, .68], [13.5, 1.35, -.67, .12, 1.4, .4, .7],
                [14, 1.32, -.42, .25, 1.32, .45, .72], [14.5, 1.25, -.1, .42, 1.22, .45, .7], [15, 1.12, .3, .63, 1.09, .48, .65], [15.3, .9, .58, .77, 1.01, .5, .65], [15.45, .66, .73, .84, .96, .55, .7], [15.52, .44, .82, .87, .93, .6, .7], [15.54, .3, .86, .88, .9, .7, .8],
            ],
            frames: [[3.68], [6.2, 0, 90], [8.2, 0, 90], [10.2, 0, 90], [11.7], [14.5]],
        },
        lofts: [
            {name: "Fuel tank fairing", mirror: true, painted: true, sides: 40, rings: [
                [3.62, 1.1, 1.4, -.82, -.02, .7], [3.75, 1.1, 1.52, -.92, .03, .65], [4.0, 1.05, 1.68, -.97, .07, .62], [4.4, 1.0, 1.8, -.995, .1, .6], [5.2, 1.0, 1.87, -1.01, .11, .58], [11.7, 1.0, 1.89, -1.025, .1, .58], [12.3, 1.0, 1.8, -.96, .09, .6], [12.9, 1.0, 1.55, -.86, .05, .65], [13.35, 1.0, 1.36, -.7, -.02, .7]]},
            {name: "Forward pylon", painted: true, sides: 36, step: .1, rings: [
                [1.14, -.18, .18, 1.0, 2.2, .8], [1.2, -.33, .33, 1.1, 2.33, .6], [1.36, -.44, .44, 1.2, 2.42, .5], [2.0, -.47, .47, 1.2, 2.45, .48], [2.7, -.45, .45, 1.2, 2.41, .5], [3.3, -.38, .38, 1.2, 2.27, .6], [3.68, -.28, .28, 1.2, 2.14, .7], [3.78, -.14, .14, 1.2, 1.95, .9]]},
            {name: "Drive shaft tunnel", painted: true, sides: 20, rings: [[3.6, -.3, .3, 1.3, 1.6, .6], [7, -.28, .28, 1.3, 1.61, .6], [11, -.3, .3, 1.3, 1.61, .6]]},
            // The engine has a domed wire screen over its intake, and a dark exhaust duct.
            {name: "Engine nacelle", mirror: true, painted: true, sides: 32, rings: round(1.68, 1.33, [[11.5, .26], [11.62, .3], [12.0, .33], [12.6, .33], [13.05, .29], [13.1, .26]])},
            ...screens ? [{name: "Engine intake screen", mirror: true, material: "exhaust", sides: 32, step: .06, rings: round(1.68, 1.33, [[10.98, .03], [11.01, .13], [11.1, .25], [11.25, .35], [11.42, .41], [11.55, .43], [11.63, .42], [11.72, .34]])}]
                : [{name: "Engine intake", mirror: true, sides: 32, mouth: {depth: .4, lip: .04}, rings: round(1.68, 1.33, [[11.12, .26], [11.18, .28], [11.55, .29]])}],
            {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 32, rings: round(1.68, 1.33, [[13.05, .25], [13.3, .27], [13.56, .27]])},
            {name: "Exhaust opening", mirror: true, material: "dark", sides: 32, rings: round(1.68, 1.33, [[13.5, .24], [13.572, .24]])},
            {name: "Engine mount fairing", mirror: true, sides: 20, rings: [[11.7, .75, 1.3, 1.36, 1.5, .7], [12.0, .7, 1.36, 1.3, 1.6, .6], [12.7, .7, 1.36, 1.3, 1.6, .6], [13.0, .75, 1.3, 1.36, 1.5, .7]]},
            {name: "Forward rotor collar", material: "hub", sides: 32, rings: [[1.32, -.1, .1, 2.38, 2.5, 1], [1.38, -.24, .24, 2.36, 2.54, .9], [1.78, -.43, .43, 2.36, 2.56, .8], [2.18, -.24, .24, 2.36, 2.54, .9], [2.24, -.1, .1, 2.38, 2.5, 1]]},
            {name: "Aft rotor collar", material: "hub", sides: 32, rings: [[13.0, -.1, .1, 3.6, 3.78, 1], [13.06, -.24, .24, 3.58, 3.83, .9], [13.46, -.43, .43, 3.58, 3.86, .8], [13.86, -.24, .24, 3.58, 3.83, .9], [13.92, -.1, .1, 3.6, 3.78, 1]]},
        ],
        windows: [
            // Windscreen, chin and eyebrow panes, then the cockpit door panes and the portholes.
            {on: "front", single: 1, points: [[-.22, .55], [.22, .55], [.22, 1.12], [-.22, 1.12]]},
            {on: "front", points: [[.29, .55], [1.0, .48], [.97, .85], [.88, 1.1], [.29, 1.12]]},
            {on: "front", points: [[1.0, .36], [.86, .28], [.2, -.22], [.2, -.57], [.55, -.6], [.86, -.46], [1.0, -.1]]},
            {points: [[1.0, .22], [1.72, .22], [1.5, -.48], [.8, -.4]]}, {points: [[1.42, .92], [1.86, .92], [1.96, .7], [1.8, .33], [1.17, .33]]},
            {on: "top", points: [[1.3, .54], [1.22, .92], [1.55, 1.02], [1.7, .8], [1.72, .54]]},
            ...[3.07, ...portholes].map(x => ({points: circle(x, .46, .29)})),
            {points: [[11.32, 2.62], [11.42, 2.95], [11.62, 2.95], [11.62, 2.62]], material: "dark"},
        ],
        panels: [
            {name: "Aft pylon", plane: "side", material: "body", columns: 26, step: .2, rows: [
                [.9, 10.45, 15.5, 0, 1.02], [1.5, 10.64, 15.43, 0, 1.0], [2.4, 11.02, 15.33, 0, .96], [3.05, 11.3, 15.26, 0, .92], [3.25, 11.52, 15.23, 0, .88], [3.45, 12.05, 15.2, 0, .8], [3.6, 12.6, 15.14, 0, .68], [3.7, 13.1, 15.0, 0, .5], [3.74, 13.6, 14.8, 0, .2]]},
        ],
        rotors: [
            {name: "Main rotor", at: [1.76, 0, 2.7], axis: [-.12, 0, 1], diameter: 18.29, blades: 3, turn: 20, cone: .03, hub: {radius: .24, height: .26, cuff: .2, weights: .5}, mast: {length: .28, radius: .2}, rows: blade},
            {name: "Main rotor", main: true, at: [13.45, 0, 4.0], axis: [-.08, 0, 1], direction: -1, diameter: 18.29, blades: 3, turn: 80, cone: .03, hub: {radius: .24, height: .26, cuff: .2, weights: .5}, mast: {length: .28, radius: .2}, rows: blade},
        ],
        outlets: [{at: [13.58, 1.33, 1.68], axis: [1, .1, 0], radius: .24, mirror: true}],
        probes: [
            {name: "Air data probe", from: [.3, .45, .22], to: [-.22, .52, .24], radius: .022, tip: .012}, {name: "Engine strut", from: [11.55, .55, 1.6], to: [11.4, 1.2, 1.55], radius: .05},
            {name: "Radio antenna", from: [4.7, 0, 1.58], to: [4.8, 0, 1.95], radius: .03, tip: .02, mirror: false}, {name: "Belly antenna", from: [2.45, 0, -.95], to: [2.5, 0, -1.3], radius: .03, tip: .02, mirror: false},
        ],
        gear: {legs: [
            {name: "outer main gear", mirror: true, top: [5.8, 1.6, -.95], knee: [5.8, 1.6, -1.25], axle: [5.8, 1.77, -1.47], stub: 1.6, radius: .3, width: .2, strut: .06},
            {name: "inner main gear", mirror: true, top: [5.8, 1.6, -.95], knee: [5.8, 1.6, -1.3], axle: [5.8, 1.43, -1.47], stub: 1.6, radius: .3, width: .2, strut: .06},
            {name: "aft gear", mirror: true, top: [12.15, 1.45, -.92], knee: [12.2, 1.45, -1.2], axle: [12.3, 1.62, -1.47], stub: 1.45, radius: .3, width: .2, strut: .065},
        ]},
        lines: [
            {on: "body", paths: [box(2.6, 3.55, -.62, .84), [[2.6, .1], [3.55, .1]], [[1.05, .28], [1.76, .28]], [[4.4, -.95], [4.4, .1]], [[6.5, -1], [6.5, .1]], [[8.95, -1], [8.95, .1]], [[10.7, -1], [10.7, .1]], box(4.15, 4.55, -.7, -.12),
                [[12.4, -.85], [14.6, 0]], [[3.7, 1.42], [10.5, 1.42]], [[13.4, .1], [14.6, .1]]]},
            {on: "body", paths: [[[1.42, 1.5], [1.42, 2.3]], [[1.42, 1.95], [2.6, 1.95], [3.3, 1.7]], loop(circle(3.07, .46, .33)), ...portholes.map(x => loop(circle(x, .46, .33)))]},
            {on: "Aft pylon", paths: [[[11.75, 1.65], [11.75, 3.25]], [[13.1, 1.6], [13.1, 3.6]], [[13.1, 2.35], [14.25, 2.35], [14.25, 3.6]], [[14.7, 1.3], [14.7, 3.55]], [[11.75, 3.0], [13.1, 3.0]], [[13.6, 1.72], [15.38, 1.72]]]},
            {on: "top", paths: [[[5.5, .28], [5.5, 1.0]], [[7.5, .28], [7.5, 1.0]], [[9.5, .28], [9.5, 1.0]]]},
        ],
        markings,
        lights: {wing: [4.3, 1.8, -.35], landing: [1.6, .35, -1.05], tail: [15.68, 0, .86], upper: [8.6, 0, 1.72], lower: [8.5, 0, -1.12], nose: [1.5, 0, -1.05]},
        brand: {on: "Aft pylon", limits: [1.6, 3.4], word: [13.6, 2.6, .16], globe: [12.6, 2.4, .2]},
    };
}

const ink = "#1c1d19", red = "#a8262a", white = "#dfe0da", green = "#2c6b43";
export const CH47F = chinook({name: "CH-47F Chinook", markings: [
    {on: "body", at: [8.0, -.32], size: .2, shapes: [[ink, "text", "UNITED STATES ARMY", .15, .7]]},
    {on: "Aft pylon", at: [14.0, 3.0], size: .16, shapes: [[ink, "text", "13-08436", .15, .7]]},
    {on: "top", at: [.62, 0], sides: [1], shapes: [[ink, "polygon", [-.8, -.2], [.8, -.2], [.62, .13], [-.62, .13]]]},
]});
export const CH47C_IRAN = chinook({name: "CH-47C Chinook · Iranian scheme", screens: false, base: "#cfc3a4", camo: [{color: "#6d6a4e", size: 5.4, seed: 2.2, level: .3}], markings: [
    {on: "body", at: [6.05, .46], size: .3, shapes: [[green, "circle", 1], [white, "circle", .72], [red, "circle", .42]]},
    {on: "Aft pylon", at: [14.1, 2.8], size: .5, hoist: true, shapes: [[green, "rect", -1, .17, 1, .5], [white, "rect", -1, -.17, 1, .17], [red, "rect", -1, -.5, 1, -.17]]},
    {on: "body", at: [8.1, .46], size: .24, shapes: [[ink, "text", "5-9303", .15, .7]]},
]});
