// The P-3 Orion, measured on a side photograph. ../measuredAirframe.js explains the row layouts. The published length includes the tail boom.
// The widths and the wing plan are estimates from photographs at other angles and published sizes.
import {iranFlag, iranRoundel, pane, round, text, usStar} from "./markings.js";

const ink = "#33393c", loop = points => [...points, points[0]];
// The long nacelle rides over the wing, with its intake under the propeller and its exhaust at the rear.
const nacelle = (tag, w, h, x) => [
    {name: `${tag} nacelle`, mirror: true, sides: 42, rings: [[x + .3, w - .4, w + .4, h - .42, h + .4, 1], [x + .45, w - .5, w + .5, h - .72, h + .5, .85], [x + 1.3, w - .55, w + .55, h - .95, h + .58, .72], [x + 3, w - .55, w + .55, h - .95, h + .6, .72], [x + 4.8, w - .5, w + .5, h - .8, h + .52, .78], [x + 6.6, w - .38, w + .38, h - .5, h + .32, .9], [x + 8, w - .16, w + .16, h - .16, h + .16, 1]]},
    {name: `${tag} intake`, mirror: true, material: "dark", sides: 24, rings: [[x + .4, w - .33, w + .33, h - .64, h - .38, .7], [x + .47, w - .33, w + .33, h - .68, h - .36, .7]]},
    {name: `${tag} exhaust`, mirror: true, material: "exhaust", sides: 24, rings: round([[x + 7.2, .22], [x + 8.35, .24]], w, h + .02)}, {name: `${tag} exhaust opening`, mirror: true, material: "dark", sides: 20, rings: round([[x + 8.34, .2], [x + 8.38, .2]], w, h + .02)},
];

const orion = ({...own}) => ({
    length: 35.61, span: 30.37, area: 120.8, seamColor: "#737e83",
    body: {
        rings: [
            [0, .05, -.1, -.02, .06, 1, 1], [.08, .3, -.3, -.02, .32, 1, 1], [.34, .6, -.52, -.01, .62, 1, 1], [.9, .94, -.72, .04, .82, 1, 1], [1.5, 1.18, -.86, .1, .98, 1, 1], [1.95, 1.32, -.95, .16, 1.34, 1, .98], [2.8, 1.52, -1.07, .3, 2.06, 1, .97], [3.8, 1.66, -1.17, .42, 2.28, 1, 1], [5.2, 1.73, -1.22, .52, 2.36, 1, 1], [7, 1.75, -1.25, .55, 2.4, 1, 1],
            [18, 1.75, -1.1, .62, 2.46, 1, 1], [20.4, 1.74, -.93, .72, 2.5, 1, 1], [24, 1.58, -.4, .98, 2.5, 1, 1], [27.5, 1.24, .37, 1.4, 2.48, 1, 1], [30, .86, 1.12, 1.76, 2.42, 1, 1], [32.2, .48, 1.8, 2.08, 2.36, 1, 1], [32.8, .24, 1.96, 2.15, 2.34, 1, 1]],
        splits: [{at: 1.35, before: ["Radome", "radome"]}], frames: [[1.35], [4.3], [10.6, -40, 90], [19.6], [26.6]],
    },
    lofts: [
        {name: "Magnetic sensor boom", material: "radome", sides: 24, rings: round([[32.4, .28], [34.0, .23], [35.2, .2], [35.5, .13], [35.61, .03]], 0, 2.15)},
        ...nacelle("Inner engine", 3.95, .95, 8.9), ...nacelle("Outer engine", 8.1, 1.32, 9.4),
        {name: "Wing root fairing", painted: true, sides: 44, rings: [[10.4, -.5, .5, -1.28, -.95, 1], [11.6, -1.7, 1.7, -1.4, -.45, .8], [14, -2.05, 2.05, -1.42, -.3, .7], [17, -1.8, 1.8, -1.35, -.4, .75], [19.5, -.6, .6, -1.12, -.8, 1]]},
        {name: "Upper antenna dome", painted: true, sides: 30, rings: [[8.2, -.2, .2, 2.25, 2.42, 1], [8.7, -.62, .62, 2.2, 2.68, 1], [9.6, -.62, .62, 2.2, 2.68, 1], [10.1, -.2, .2, 2.25, 2.42, 1]]},
        {name: "Weapon pylon", mirror: true, sides: 14, rings: [[12.8, 11.0, 11.06, .2, .3, 1], [13.0, 10.93, 11.13, .0, .5, .7], [14.4, 10.93, 11.13, .0, .52, .6], [14.7, 11.0, 11.06, .2, .4, 1]]},
    ],
    turrets: [{name: "Sensor turret", at: [2.6, 0, -1.05], radius: .27}],
    windows: [
        {on: "front", points: [[.04, 1.12], [.04, 1.62], [.5, 1.58], [.56, 1.08]]}, {on: "front", points: [[.62, 1.06], [.56, 1.56], [.96, 1.42], [1.08, .94]]}, {points: [[1.95, .96], [2.35, 1.5], [2.72, 1.5], [2.6, .96]]}, {points: [[2.68, .96], [2.8, 1.5], [3.45, 1.5], [3.45, .96]]}, {on: "top", points: [[2.75, .15], [2.75, .55], [3.05, .55], [3.05, .15]]},
        {points: pane(6.05, 6.55, .75, 1.25, .24)}, {points: pane(20.05, 20.55, .95, 1.45, .24)}, {points: pane(22.15, 22.5, 1.12, 1.47, .17)}, {points: pane(23.1, 23.45, 1.12, 1.47, .17)},
    ],
    probes: [{name: "Air data probe", from: [1.6, 1.1, -.3], to: [1.3, 1.25, -.3], radius: .025}, {name: "Spine antenna", from: [19.2, 0, 2.46], to: [19.28, 0, 2.86], radius: .07, tip: .05, mirror: false}, ...[14.6, 20.8, 23.0, 25.4].map((x, i) => ({name: `Belly antenna ${i + 1}`, from: [x, 0, [-1.2, -.88, -.55, -.1][i]], to: [x + .1, 0, [-1.55, -1.25, -.9, -.45][i]], radius: .06, tip: .04, mirror: false})), {name: "Antenna wire", from: [27.2, 0, 7.0], to: [16.0, 0, 2.5], radius: .012, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.9, 11.0, 17.1, -.88, .85], [1.75, 11.1, 17.0, -.8, .8], [3.95, 11.4, 16.7, -.56, .7], [8.1, 11.95, 16.05, -.1, .5], [14.6, 12.8, 15.1, .62, .27], [15.0, 12.95, 15.05, .665, .17], [15.185, 13.4, 14.9, .685, .06]]},
        {name: "Tailplane", mirror: true, rows: [[.2, 26.4, 30.2, 1.85, .4], [1.0, 26.6, 30.15, 1.95, .36], [6.2, 28.0, 29.95, 2.72, .16], [6.45, 28.2, 29.9, 2.76, .1], [6.53, 28.6, 29.8, 2.77, .04]]},
        {name: "Vertical fin", plane: "side", rows: [[2.2, 20.4, 30.1, 0, .3], [2.55, 21.2, 29.85, 0, .34], [2.95, 22.9, 29.7, 0, .36], [3.5, 24.45, 29.55, 0, .38], [4.4, 25.95, 29.3, 0, .36], [6.9, 27.0, 28.72, 0, .22], [7.4, 27.35, 28.55, 0, .14], [7.58, 27.7, 28.3, 0, .06]]},
    ],
    propellers: [["Inner propeller", 8.95, 3.95, .95, 10], ["Outer propeller", 9.45, 8.1, 1.32, 40]].map(([name, x, w, h, turn]) => ({name, mirror: true, at: [x, w, h], diameter: 4.11, blades: 4, turn, hub: {radius: .22, height: .34, cuff: .17}, spinner: [[-.3, .42], [-.05, .41], [.2, .33], [.45, .2], [.62, .08], [.66, .01]], rows: [[.13, .12, -.12], [.22, .2, -.22], [.5, .22, -.26], [.9, .22, -.26], [1, .2, -.24]]})),
    outlets: [[17.35, 3.95, .97], [17.85, 8.1, 1.34]].map(([x, w, h]) => ({at: [x, w, h], axis: [1, 0, 0], radius: .19, mirror: true})),
    gear: {legs: [
        ...[3.55, 4.3].map((w, i) => ({name: i ? "outer main wheel" : "inner main wheel", mirror: true, top: [13.0, 3.92, -.1], knee: [13.2, 3.92, -1.4], axle: [13.3, w, -2.2], stub: 3.92, radius: .52, width: .34, strut: .13, doors: i ? [[[12.0, 4.5, -.05], [14.6, 4.5, -.1], [14.5, 4.62, -.75], [12.1, 4.62, -.75]]] : []})),
        {name: "Nose gear", mirror: true, top: [4.2, 0, -1.1], knee: [4.15, 0, -1.8], axle: [4.15, .22, -2.36], stub: 0, radius: .36, width: .2, strut: .1, doors: [[[2.1, .35, -.98], [4.2, .35, -1.18], [4.1, .46, -1.6], [2.2, .46, -1.45]]]},
    ]},
    lines: [
        {on: "body", paths: [loop(pane(17.9, 18.8, -.3, 1.4, .15)), loop([[4.6, -1.1], [6.6, -1.15], [6.6, -.6], [4.6, -.6]]), [[4.3, .3], [10.6, .35]], loop([[11.6, 1.0], [12.2, 1.0], [12.2, 1.6], [11.6, 1.6]]), [[26.6, 1.0], [31.8, 2.05]]]},
        {on: "Wing", width: .025, paths: [[[15.4, 1.9], [15.0, 7.9]], [[14.8, 8.6], [14.3, 14.6]], [[14.8, 8.5], [15.95, 8.5]]]}, {on: "Wing", paths: [[[12.4, 1.9], [13.4, 14.6]], [[13.0, 6.0], [15.1, 6.0]]]},
        {on: "Tailplane", width: .022, paths: [[[28.8, .9], [29.2, 6.2]]]}, {on: "Vertical fin", width: .022, paths: [[[28.4, 2.8], [27.95, 7.0]]]},
    ],
    lights: {wing: [14.0, 15.17, .685], landing: [4.0, .5, -1.2], tail: [35.6, 0, 2.15], upper: [15.4, 0, 2.47], lower: [16.6, 0, -1.2], nose: [7.2, 0, -1.27]},
    brand: {on: "Wing", limits: [2.4, 14.4], word: [14.9, 6.2, .42], globe: [12.7, 6.2, .5]},
    ...own,
});

export const P3C = orion({name: "P-3C Orion", markings: [{on: "body", at: [21.4, .65], size: .85, shapes: usStar("#5d676c", "#a9b1b4")}, {on: "body", at: [16.2, 1.55], size: .55, shapes: text("NAVY", ink, .15, .72)}, {on: "Vertical fin", at: [27.7, 4.9], size: .7, shapes: text("LN", ink, .17, .66)}, {on: "Wing", at: [13.9, 11.6], size: .8, faces: [1], shapes: usStar("#5d676c", "#a9b1b4")}]});
export const P3F_IRAN = orion({name: "P-3F Orion · Iranian scheme", base: "#a3adb0", belly: {color: "#d5d9d7", line: [[0, .2], [3, .3], [20, .4], [28, 1.3], [35.6, 2.1]], soft: .05, wings: false}, markings: [{on: "body", at: [21.4, .75], size: .5, shapes: iranRoundel}, {on: "body", at: [15.4, 1.6], size: .5, shapes: text("IRIAF", ink, .15, .72)}, {on: "Vertical fin", at: [27.8, 5.6], size: .55, shapes: iranFlag}, {on: "Vertical fin", at: [27.6, 4.6], size: .42, shapes: text("5-8704", ink, .15, .62)}, {on: "Wing", at: [13.9, 11.6], size: .6, faces: [1, -1], shapes: iranRoundel}]});
