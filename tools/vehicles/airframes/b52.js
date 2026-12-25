// The B-52H Stratofortress, read from a three-view line drawing at 48.5 m of length. ../measuredAirframe.js explains the row layouts.
// h starts at the nose tip. The widths of the drawing have their own scale, 5% from that of its length. Sensors and paint come from photographs.
import {pane, round, text} from "./markings.js";

const ink = "#24282b";
// Two turbofans in one pod: x = the front of the pod, w and h = its middle.
const pod = (x, w, h, tag) => [-1, 1].flatMap(s => [
    {name: `${tag} fan cowl ${s > 0 ? "outer" : "inner"}`, mirror: true, sides: 32, mouth: {depth: .7, lip: .07}, rings: round([[x, .56], [x + .1, .64], [x + .45, .7], [x + 1.3, .7], [x + 1.55, .64]], w + s * .68, h)},
    {name: `${tag} core cowl ${s > 0 ? "outer" : "inner"}`, mirror: true, sides: 30, rings: round([[x + 1.35, .62], [x + 1.9, .57], [x + 3.2, .53], [x + 4.1, .4], [x + 4.5, .33]], w + s * .62, h + .02)},
    {name: `${tag} exhaust ${s > 0 ? "outer" : "inner"}`, mirror: true, material: "dark", sides: 24, rings: round([[x + 4.45, .29], [x + 4.53, .29]], w + s * .62, h + .02)},
]).concat([{name: `${tag} pod body`, mirror: true, sides: 32, rings: [[x + .9, w - .3, w + .3, h + .1, h + .5, 1], [x + 1.6, w - .62, w + .62, h - .15, h + .62, .8], [x + 3.2, w - .55, w + .55, h - .1, h + .55, .8], [x + 4.2, w - .3, w + .3, h, h + .42, 1]]}]);

export const B52H = {
    name: "B-52H Stratofortress", length: 48.0, span: 59.2, area: 412, seamColor: "#42484c",
    body: {
        rings: [
            [0, .03, -.05, 0, .05, 1, 1], [.06, .28, -.26, .0, .24, 1, 1], [.25, .6, -.5, .0, .5, .95, 1], [.6, .88, -.8, .02, .82, .85, 1], [1.1, 1.08, -1.08, .06, 1.2, .75, 1], [1.8, 1.27, -1.36, .16, 1.68, .65, 1], [2.4, 1.38, -1.55, .28, 2.1, .58, 1], [2.75, 1.43, -1.64, .36, 2.24, .55, 1], [3.6, 1.5, -1.82, .45, 2.25, .5, 1], [5, 1.54, -2.0, .5, 2.25, .45, 1], [7, 1.55, -2.08, .5, 2.25, .42, 1],
            [30, 1.55, -2.1, .5, 2.25, .42, 1], [33, 1.5, -1.86, .5, 2.25, .45, 1], [36, 1.42, -1.46, .52, 2.24, .5, 1], [38, 1.3, -1.2, .55, 2.22, .55, 1], [41, 1.06, -.84, .6, 2.18, .62, 1], [44, .86, -.45, .75, 2.15, .7, .95], [46.5, .82, .0, .95, 2.18, .75, .85], [47.5, .72, .28, 1.05, 2.15, .8, .85], [47.95, .5, .6, 1.12, 1.95, .9, .9], [48, .3, .8, 1.15, 1.7, 1, 1]],
        frames: [[3.35], [10.6, -90, 90], [20.6, -90, 90], [33.5], [38.6, -90, 60]],
    },
    lofts: [
        ...pod(12.9, 10.9, -.35, "Inner"), ...pod(17.75, 18.2, -.7, "Outer"),
        {name: "Wing root fairing", mirror: true, painted: true, sides: 28, rings: [[10.4, 1.3, 1.6, 1.2, 1.9, 1], [12, 1.1, 1.8, .9, 2.1, .9], [18, 1.1, 1.8, .7, 2.05, .9], [21.5, 1.3, 1.62, .9, 1.7, 1]]},
        {name: "External tank", mirror: true, sides: 28, rings: round([[27.6, .02], [27.8, .2], [28.6, .42], [30.2, .5], [32.2, .44], [33.6, .2], [33.95, .02]], 24.0, -.2)},
        {name: "Chin sensor housing", mirror: true, painted: true, sides: 28, rings: [[1.2, .3, .55, -1.3, -1.05, 1], [1.35, .18, .78, -1.6, -.95, .9], [1.8, .16, .88, -1.82, -.95, .85], [2.6, .2, .82, -1.8, -1.1, .9], [3.2, .35, .65, -1.75, -1.4, 1]]},
        {name: "Side antenna fairing", mirror: true, painted: true, sides: 20, rings: [[3.9, 1.3, 1.46, .05, .3, 1], [4.3, 1.2, 1.62, -.1, .42, .9], [5.4, 1.2, 1.62, -.1, .42, .9], [5.9, 1.3, 1.5, .05, .3, 1]]},
        {name: "Tail antenna housing", mirror: true, sides: 18, rings: [[47.5, .3, .62, 1.0, 1.5, .8], [48.0, .34, .58, 1.05, 1.45, .9]]},
    ],
    turrets: [{name: "Left sensor", at: [1.42, .48, -1.32], radius: .25}, {name: "Right sensor", at: [1.42, -.48, -1.32], radius: .25}],
    windows: [
        {on: "front", points: [[.04, 1.15], [.04, 1.66], [.42, 1.63], [.42, 1.13]]}, {on: "front", points: [[.5, 1.12], [.5, 1.62], [.88, 1.52], [1.0, 1.08]]},
        ...[[2.05, 2.42], [2.5, 2.95], [3.03, 3.45]].map(([a, b]) => ({points: [[a - .14, 1.12], [a + .1, 1.62], [b, 1.62], [b - .06, 1.12]]})), {points: pane(3.53, 3.9, 1.15, 1.6, .12)}, {points: pane(5.78, 6.48, 1.3, 1.7, .12)}, {points: pane(7.4, 7.9, .7, 1.2, .245)},
    ],
    probes: [{name: "Air data probe", from: [2.0, 1.25, .3], to: [1.7, 1.5, .3], radius: .03}, {name: "Roof antenna", from: [4.75, 0, 2.24], to: [4.75, 0, 2.62], radius: .12, tip: .09, mirror: false, material: "body"}, {name: "Rear roof antenna", from: [7.6, 0, 2.24], to: [7.7, 0, 2.6], radius: .1, tip: .05, mirror: false}, {name: "Satellite antenna", from: [23.5, 0, 2.2], to: [23.5, 0, 2.36], radius: .5, tip: .4, mirror: false, material: "body"}],
    panels: [
        {name: "Wing", mirror: true, rows: [[1.0, 10.35, 20.35, 1.4, 1.35], [1.5, 10.7, 20.5, 1.4, 1.35], [2.5, 11.45, 21.0, 1.36, 1.25], [10.9, 17.7, 25.55, .98, .92], [18.2, 23.1, 29.5, .7, .6], [28.0, 30.4, 34.85, .3, .2], [29.2, 31.4, 35.2, .26, .12], [29.58, 32.2, 35.1, .25, .04]]},
        ...[[10.9, 13.6, 19.3, .2, 1.0], [18.2, 18.5, 24.6, -.2, .7]].map(([w, a, b, low, high], i) => ({name: i ? "Outer pylon" : "Inner pylon", mirror: true, plane: "side", rows: [[low, a + .4, a + 4.4, w, .24], [low + .45, a + 1.6, b - .4, w, .26], [high, a + 4.2, b + 1.2, w, .26]]})),
        {name: "Tank pylon", mirror: true, plane: "side", rows: [[.1, 28.4, 31.8, 24.0, .12], [.5, 28.8, 32.0, 24.0, .14]]},
        {name: "Tailplane", mirror: true, rows: [[.4, 37.6, 46.1, .85, .7], [.9, 38.05, 46.15, .85, .66], [8.1, 44.65, 46.6, .85, .16], [8.26, 44.95, 46.58, .85, .06]]},
        {name: "Vertical fin", plane: "side", rows: [[1.8, 37.4, 45.4, 0, .75], [2.25, 37.75, 45.45, 0, .74], [11.8, 45.75, 47.5, 0, .22], [12.15, 46.05, 47.58, 0, .15], [12.24, 46.3, 47.5, 0, .05]]},
    ],
    outlets: [{at: [17.5, 10.9, -.33], axis: [1, 0, 0], radius: .5, mirror: true}, {at: [22.3, 18.2, -.68], axis: [1, 0, 0], radius: .5, mirror: true}],
    gear: {legs: [
        ...[[11.8, .86], [11.8, 1.55], [24.5, .86], [24.5, 1.55]].map(([x, w], i) => ({name: `main gear ${i + 1}`, mirror: true, top: [x + .4, .9, -1.9], knee: [x + .1, 1.1, -2.6], axle: [x, w, -3.1], stub: 1.2, radius: .72, width: .4, strut: .14})),
        {name: "Outrigger wheel", mirror: true, top: [29.2, 23.2, .3], knee: [29.4, 23.3, -1.6], axle: [29.4, 23.5, -3.4], stub: 23.4, radius: .42, width: .28, strut: .09},
    ]},
    lines: [
        {on: "body", width: .02, paths: [[[1.0, .0], [1.0, .9]], [[3.35, -.55], [.4, -.55]], [[4.0, 1.0], [10.5, 1.1]], [[14, -1.7], [14, .7]], [[27, -1.8], [27, 1.9]], [[20.7, 1.7], [38, 1.7]]]},
        {on: "Wing", width: .03, paths: [[[18.7, 2.4], [18.7, 3.6], [23.5, 12.0], [25.3, 11.1]], [[20.1, 2.4], [25.2, 11.2], [30.0, 21.5]], [[24.9, 14.2], [26.6, 13.3]], [[24.9, 14.2], [29.8, 23.3], [31.2, 22.6]], [[12.4, 2.0], [30.6, 26.6]]]},
        {on: "Tailplane", width: .025, paths: [[[45.05, 1.2], [46.15, 8.0]]]}, {on: "Vertical fin", width: .025, paths: [[[44.5, 2.5], [46.9, 11.7], [47.5, 11.75]]]},
    ],
    markings: [{on: "body", at: [16.4, -.6], size: .7, shapes: text("USAF", ink, .15, .7)}, {on: "Vertical fin", at: [43.8, 7.0], size: 1.1, shapes: text("MT", ink, .15, .64)}, {on: "Vertical fin", at: [43.2, 5.7], size: .45, shapes: text("AF 60 007", ink, .15, .6)}, {on: "body", at: [30.5, .2], size: .7, shapes: [[ink, "rect", -1, -.24, -.47, .24], [ink, "rect", .47, -.24, 1, .24], [ink, "circle", .5], ["#5b6165", "star", .47]]}],
    lights: {wing: [33.5, 29.58, .25], landing: [11.8, 1.2, -2.2], tail: [47.98, 0, 1.5], upper: [20, 0, 2.27], lower: [18, 0, -2.12], nose: [11, 0, -2.2]},
    brand: {on: "Wing", limits: [4, 28], word: [24.6, 15.0, .8], globe: [18.5, 7.6, 1.1]},
};
