// The An-12 and its Chinese descendants: Y-8, Y-9, and the radar aircraft KJ-200 and KJ-500. ../measuredAirframe.js explains the row layouts.
// The hull, fin, nacelles and fairings are measured on a side photograph of the An-12, and the changes of each version on photographs of it.
// The widths and the wing plan are estimates from photographs at other angles and the published span.
import {chinaStar, pane, redStar, round, text} from "./markings.js";

const ink = "#33424d", loop = points => [...points, points[0]];
const nacelle = (tag, w, h, x) => [
    {name: `${tag} nacelle`, mirror: true, sides: 40, rings: [[x + .55, w - .42, w + .42, h - .42, h + .42, 1], [x + .7, w - .55, w + .55, h - .62, h + .55, .95], [x + 1.6, w - .6, w + .6, h - .78, h + .6, .85], [x + 3, w - .58, w + .58, h - .74, h + .58, .85], [x + 4.4, w - .46, w + .46, h - .5, h + .42, .9], [x + 5.6, w - .22, w + .22, h - .2, h + .22, 1]]},
    {name: `${tag} intake`, mirror: true, material: "dark", sides: 24, rings: [[x + .66, w - .3, w + .3, h - .57, h - .36, .7], [x + .715, w - .3, w + .3, h - .6, h - .34, .7]]},
    {name: `${tag} exhaust`, mirror: true, material: "exhaust", sides: 22, rings: round([[x + 4.9, .2], [x + 5.75, .17]], w, h + .08)},
];
const leaf = [[.12, .1, -.12], [.22, .16, -.22], [.5, .15, -.26], [.85, .12, -.24], [.96, .08, -.2], [1, .02, -.12]], paddle = [[.12, .1, -.12], [.22, .16, -.22], [.5, .12, -.28], [.8, .02, -.3], [.94, -.08, -.32], [1, -.18, -.32]];

function transport({name, length = 33.1, glass = true, turret = true, blades = 4, dome, beam, ends, pods, number, star, chinese, ...own}) {
    const props = {blades, diameter: blades === 4 ? 4.5 : 4.2, hub: {radius: .24, height: .34, cuff: .16}, spinner: [[-.3, .44], [-.05, .43], [.2, .36], [.45, .25], [.68, .1], [.75, .01]], rows: blades === 4 ? leaf : paddle};
    return {
        name, length, span: 38, area: 121.7, seamColor: "#6b767b",
        body: {
            rings: [
                ...glass ? [[0, .16, -.3, -.05, .22, .9, .9], [.1, .4, -.56, -.08, .4, .85, .9], [.4, .72, -.82, -.1, .56, .85, .95], [1.0, 1.06, -1.05, -.08, .72, .9, 1]] : [[0, .08, -.42, -.3, -.18, 1, 1], [.1, .36, -.72, -.3, .08, 1, 1], [.4, .74, -1.05, -.28, .4, 1, 1], [1.0, 1.1, -1.28, -.22, .68, 1, 1]],
                [1.7, 1.35, -1.25, -.02, .83, .95, 1], [2.4, 1.54, -1.38, .04, .95, .95, 1], [3.1, 1.7, -1.48, .1, 1.46, .95, .98], [4.1, 1.86, -1.62, .16, 1.8, .92, .96], [5.2, 1.96, -1.74, .2, 2.04, .9, .96], [6.8, 2.03, -1.82, .23, 2.22, .88, .96], [9.7, 2.05, -1.84, .25, 2.32, .86, .96],
                [17, 2.05, -1.78, .27, 2.38, .86, .96], [19.8, 2.05, -1.62, .34, 2.42, .85, .96], [21.4, 2.02, -1.28, .5, 2.45, .82, .96], [24, 1.86, -.42, .98, 2.5, .8, .97], [26.5, 1.58, .44, 1.5, 2.58, .82, .98], [29, 1.18, 1.24, 1.98, 2.7, .88, 1], [31.2, .78, 1.86, 2.4, 2.92, .95, 1], [32.3, .55, 2.1, 2.55, 3.02, 1, 1], [32.6, .2, 2.4, 2.6, 2.82, 1, 1]],
            splits: glass ? undefined : [{at: 1.35, before: ["Radome", "radome"]}], frames: [[1.55], [4.6], [10.4, -90, 60], [19.6, -90, 90], [27.4, 0, 90]],
        },
        lofts: [
            ...glass ? [{name: "Chin radome", sides: 34, rings: [[.45, -.2, .2, -1.0, -.7, 1], [.65, -.62, .62, -1.5, -.6, .95], [1.4, -.85, .85, -1.75, -.6, .9], [2.2, -.75, .75, -1.7, -.8, .95], [2.75, -.2, .2, -1.45, -1.2, 1]]}] : [],
            {name: "Wing fairing", painted: true, sides: 44, rings: [[10.4, -.5, .5, 2.0, 2.34, 1], [11.6, -1.5, 1.5, 1.9, 2.58, .8], [14, -1.9, 1.9, 1.8, 2.72, .7], [17, -1.6, 1.6, 1.9, 2.6, .8], [19, -.5, .5, 2.1, 2.44, 1]]},
            {name: "Main gear fairing", mirror: true, painted: true, sides: 36, rings: [[11.3, 1.7, 2.05, -1.0, -.6, 1], [12.0, 1.4, 2.6, -1.35, -.25, .85], [13.8, 1.3, 2.85, -1.5, -.12, .75], [16, 1.3, 2.75, -1.45, -.15, .8], [17.6, 1.5, 2.4, -1.2, -.35, .9], [18.4, 1.75, 2.05, -.95, -.6, 1]]},
            ...nacelle("Inner engine", 4.95, 2.25, 10.0), ...nacelle("Outer engine", 9.95, 1.98, 10.45),
            {name: "Dorsal fin", painted: true, sides: 24, rings: [[20.6, -.05, .05, 2.25, 2.48, 1], [23.5, -.16, .16, 2.3, 3.38, .8], [26, -.22, .22, 2.4, 4.18, .8], [28.2, -.26, .26, 2.4, 4.85, .8], [30, -.24, .24, 2.5, 4.6, .8]]},
            ...turret ? [{name: "Tail turret", sides: 34, rings: [[31.6, -.6, .6, 2.05, 4.0, .8], [32.4, -.62, .62, 2.05, 4.05, .7], [32.9, -.52, .52, 2.12, 3.95, .75], [33.1, -.2, .2, 2.5, 3.5, 1]]}, {name: "Tail turret window", material: "window", sides: 26, rings: [[32.3, -.52, .52, 3.35, 4.07, .7], [32.93, -.44, .44, 3.3, 3.88, .8]]}] : [{name: "Tail cone", painted: true, sides: 28, rings: [[31.4, -.55, .55, 2.0, 3.0, 1], [32.4, -.42, .42, 2.25, 3.0, 1], [33.0, -.16, .16, 2.5, 2.82, 1], [33.1, -.05, .05, 2.6, 2.72, 1]]}],
            ...dome ? [{name: "Radar dome", sides: 72, rings: [[10.8, -.5, .5, 5.95, 6.15, 1], [11.2, -1.8, 1.8, 5.75, 6.38, 1], [12.4, -3.2, 3.2, 5.48, 6.65, 1], [14.7, -4.05, 4.05, 5.36, 6.78, 1], [17.0, -3.2, 3.2, 5.48, 6.65, 1], [18.2, -1.8, 1.8, 5.75, 6.38, 1], [18.6, -.5, .5, 5.95, 6.15, 1]]}, {name: "Radar dome cap", sides: 36, rings: [[13.9, -.4, .4, 6.6, 6.84, 1], [14.2, -.7, .7, 6.6, 6.96, .8], [15.2, -.7, .7, 6.6, 6.96, .8], [15.5, -.4, .4, 6.6, 6.84, 1]]},
                {name: "Radar dome pylon", painted: true, sides: 34, rings: [[13.0, -.12, .12, 2.2, 5.5, .9], [13.3, -.4, .4, 2.2, 5.62, .7], [15.6, -.42, .42, 2.2, 5.62, .7], [16.4, -.12, .12, 2.2, 5.5, .9]]}] : [],
            ...beam ? [{name: "Radar beam", sides: 36, rings: [[10.6, -.3, .3, 4.15, 4.55, 1], [10.9, -.5, .5, 3.9, 4.85, .7], [18.6, -.5, .5, 3.9, 4.85, .7], [19.0, -.3, .3, 4.15, 4.55, 1]]}, ...[12.0, 14.6, 17.2].map((x, i) => ({name: `Radar beam strut ${i + 1}`, sides: 16, painted: true, rings: [[x - .25, -.05, .05, 2.3, 4.0, .9], [x, -.14, .14, 2.3, 4.0, .7], [x + .5, -.05, .05, 2.3, 4.0, .9]]}))] : [],
            ...pods ? [{name: "Side antenna pod", mirror: true, sides: 28, rings: [[23.1, 1.55, 1.85, .75, 1.05, 1], [23.3, 1.4, 2.2, .52, 1.3, .7], [25.2, 1.2, 2.1, .55, 1.32, .7], [25.45, 1.3, 1.7, .78, 1.08, 1]]}, {name: "Belly antenna fairing", painted: true, sides: 28, rings: [[7.2, -.2, .2, -1.95, -1.7, 1], [7.7, -.5, .5, -2.1, -1.6, .7], [9.4, -.5, .5, -2.1, -1.6, .7], [9.9, -.2, .2, -1.95, -1.7, 1]]}, {name: "Fin tip antenna", sides: 22, rings: [[30.4, -.05, .05, 8.45, 8.6, 1], [30.6, -.2, .2, 8.32, 8.74, 1], [31.9, -.2, .2, 8.32, 8.74, 1], [32.2, -.05, .05, 8.45, 8.6, 1]]}] : [],
        ],
        windows: [
            ...glass ? [{on: "front", points: [[.04, -.35], [.04, .12], [.3, .1], [.33, -.35]]}, {on: "front", points: [[.38, -.34], [.35, .1], [.58, .04], [.64, -.32]]}, {points: [[.42, -.5], [.42, .28], [.92, .42], [.92, -.5]]}, {points: [[.28, -.4], [.28, .16], [.38, .24], [.38, -.45]]}] : [],
            {on: "front", points: [[.05, 1.02], [.05, 1.42], [.56, 1.38], [.62, .98]]}, {on: "front", points: [[.68, .96], [.62, 1.36], [1.04, 1.24], [1.14, .86]]}, {points: [[2.72, .98], [3.02, 1.34], [3.24, 1.38], [3.2, .98]]}, {points: [[3.27, .98], [3.31, 1.4], [3.65, 1.42], [3.65, .98]]}, {points: [[3.72, .98], [3.72, 1.42], [4.08, 1.42], [4.08, .98]]},
            ...(ends ? [6.2, 7.2, 8.2] : [5.4, 6.4, 7.7, 8.6, 11.9, 15.6, 16.6, 17.6, 18.5, 19.6]).map(x => ({points: pane(x - .19, x + .19, .59, .97, .18)})),
        ],
        probes: [
            {name: "Air data probe", from: [2.6, 1.6, .2], to: [2.2, 1.8, .2], radius: .03}, {name: "Spine antenna", from: [6.0, 0, 2.12], to: [6.1, 0, 2.6], radius: .07, tip: .03, mirror: false}, {name: "Belly antenna", from: [10.4, 0, -1.8], to: [10.5, 0, -2.15], radius: .06, tip: .03, mirror: false},
            ...dome || beam ? [5.2, 6.6, 7.4, 8.2, 9.0].map((x, i) => ({name: `Roof antenna ${i + 1}`, from: [x, 0, 1.98 + Math.min(.3, (x - 5) * .1)], to: [x + .05, 0, 2.62 + (i > 0 ? .1 : 0)], radius: .06, tip: .05, mirror: false})) : [],
        ],
        panels: [
            {name: "Wing", mirror: true, rows: [[1.2, 11.1, 17.2, 2.42, 1.0], [2.05, 11.2, 17.05, 2.4, .95], [4.95, 11.5, 16.75, 2.32, .82], [9.95, 12.05, 16.25, 2.1, .6], [15, 12.68, 15.75, 1.78, .4], [18.4, 13.1, 15.4, 1.52, .26], [18.85, 13.3, 15.35, 1.49, .16], [19, 13.8, 15.15, 1.48, .06]]},
            {name: "Tailplane", mirror: true, rows: [[.05, 28.9, 32.35, 2.9, .42], [.3, 29.0, 32.4, 2.95, .42], [1.0, 29.2, 32.35, 2.98, .38], [5.8, 30.3, 32.1, 3.2, .18], [6.05, 30.5, 32.05, 3.21, .1], [6.12, 30.9, 31.9, 3.21, .04]]},
            ...ends ? [{name: "Tail end plate", mirror: true, plane: "side", rows: [[1.9, 31.0, 31.7, 6.12, .04], [2.3, 30.8, 32.0, 6.12, .08], [3.9, 30.8, 32.0, 6.12, .08], [4.7, 31.1, 31.6, 6.12, .04]]}] : [],
            {name: "Vertical fin", plane: "side", rows: [[2.6, 26.4, 32.5, 0, .55], [4.7, 27.9, 32.25, 0, .5], [8.2, 29.4, 31.4, 0, .26], [8.45, 29.6, 31.25, 0, .16], [8.52, 29.9, 31.1, 0, .06]]},
            {name: "Ventral fin", plane: "side", sharp: true, rows: [[.75, 29.6, 31.0, 0, .05], [1.2, 28.8, 31.6, 0, .09], [1.8, 28.2, 31.9, 0, .13]]},
        ],
        propellers: [{name: "Inner propeller", mirror: true, at: [10.28, 4.95, 2.25], turn: 20, ...props}, {name: "Outer propeller", mirror: true, at: [10.73, 9.95, 1.98], turn: 55, ...props}],
        outlets: [[15.8, 4.95, 2.33], [16.25, 9.95, 2.06]].map(([x, w, h]) => ({at: [x, w, h], axis: [1, 0, 0], radius: .16, mirror: true})),
        gear: {legs: [
            ...[-.62, .62].flatMap((d, i) => [1.95, 2.65].map((w, j) => ({name: `main wheel ${i * 2 + j + 1}`, mirror: true, top: [14.7, 2.2, -1.1], knee: [14.7, 2.3, -1.9], axle: [14.7 + d, w, -2.55], stub: 2.3, radius: .52, width: .4, strut: .14}))),
            {name: "Nose gear", mirror: true, top: [4.9, 0, -1.6], knee: [5.0, 0, -2.1], axle: [5.1, .28, -2.62], stub: 0, radius: .45, width: .28, strut: .12, doors: [[[4.4, .45, -1.68], [6.0, .45, -1.78], [5.9, .56, -2.2], [4.5, .56, -2.2]]]},
        ]},
        lines: [
            {on: "body", paths: [loop(pane(11.45, 12.4, -.1, 1.4, .2)), loop(pane(7.35, 8.05, .45, 1.1, .1)), loop(pane(18.15, 18.85, .45, 1.1, .1)), [[19.8, -1.45], [21.2, -.6], [30.4, 2.0]], [[10.4, 1.5], [19.6, 1.55]], [[2.4, .4], [4.6, .5]]]},
            {on: "Wing", width: .025, paths: [[[15.4, 2.3], [15.1, 9.95], [15.25, 10.0]], [[14.9, 10.2], [14.7, 18.6]], [[15.0, 10.1], [16.1, 10.1]]]}, {on: "Wing", paths: [[[12.6, 2.2], [13.3, 9.9], [13.9, 18.6]], [[13.4, 12.4], [14.9, 12.4]]]},
            {on: "Tailplane", width: .022, paths: [[[31.3, .9], [31.5, 5.9]]]}, {on: "Vertical fin", width: .022, paths: [[[30.7, 3.2], [30.5, 8.2]]]},
        ],
        markings: [{on: "Vertical fin", at: [29.9, 5.7], size: chinese ? .55 : 1.2, shapes: chinese ? text(number, "#b0353a", .15, .66) : redStar}, {on: "Wing", at: [14.4, 15.2], size: 1.2, faces: [1, -1], shapes: star}, {on: "body", at: [21.6, 1.35], size: chinese ? 1.1 : .6, shapes: chinese ? chinaStar : text(number, ink, .15, .68)}],
        lights: {wing: [14.2, 18.98, 1.48], landing: [4.6, .7, -1.68], tail: [33.1, 0, turret ? 3 : 2.67], upper: [9.4, 0, 2.33], lower: [11, 0, -1.86], nose: [6.4, 0, -1.82]},
        brand: {on: "Wing", limits: [2.4, 18], word: [14.9, 7.4, .5], globe: [12.7, 7.4, .6]},
        ...own,
    };
}
const water = {base: "#8fa9ac", belly: {color: "#c9d0cd", line: [[0, -1.0], [6, -.95], [14, -.9], [20, -.75], [27, .9], [33, 2.3]], soft: .06, wings: false}};

export const AN12 = transport({name: "An-12BK", number: "RF-12565", star: redStar});
export const Y8 = transport({name: "Y-8", number: "20246", star: chinaStar, chinese: true});
export const Y9 = transport({name: "Y-9", glass: false, turret: false, blades: 6, number: "10255", star: chinaStar, chinese: true});
export const KJ200 = transport({name: "KJ-200", glass: false, turret: false, blades: 6, beam: true, ends: true, number: "30171", star: chinaStar, chinese: true, ...water});
export const KJ500 = transport({name: "KJ-500", glass: false, turret: false, blades: 6, dome: true, ends: true, pods: true, number: "30472", star: chinaStar, chinese: true, ...water});
