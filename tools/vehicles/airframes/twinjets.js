// Military versions of twin-engine airliners: E-7, P-8A, KC-46A and A330 MRTT. ../measuredAirframe.js explains the row layouts.
// One hull outline, in units of the cabin radius, serves all of them. Lengths, spans and cabin sizes are published. The other shapes are estimates from photographs.
import {cabin, pylon, turbofan} from "./engines.js";
import {pane, roundel, round, text, usStar} from "./markings.js";

const loop = points => [...points, points[0]], ink = "#4c565b", gray = usStar("#5d676c", "#a9b1b4");
const nose = [[0, .02, -.4, -.36, -.32], [.06, .16, -.54, -.36, -.18], [.2, .3, -.67, -.35, -.02], [.5, .5, -.82, -.31, .2], [.95, .67, -.93, -.26, .42], [1.35, .77, -.98, -.21, .56], [1.75, .84, -1.0, -.15, .82], [2.3, .92, -1.02, -.08, .95], [3.2, .985, -1.03, -.02, .995], [4.2, 1, -1.03, 0, 1]];
const rear = [[0, 1, -1.03, 0, 1], [.2, .97, -.84, .04, 1], [.42, .84, -.44, .16, .99], [.64, .62, .02, .34, .96], [.82, .4, .36, .5, .91], [.94, .22, .56, .62, .84], [1, .05, .68, .71, .76]];

// R and tall: half the width and half the height of the cabin. aft: where the tail begins. end: the tip of the tail cone.
function twinjet({name, length, span, area, R, tall, aft, end, wing, wingtip, engine, tailplane, fin, dorsal, gear, lofts = [], panels = [], probes = [], turrets = [], windows = [], lines = [], markings, lights = {}, brand, ...own}) {
    const ring = ([x, w, bottom, mid, top], at) => [+(at + x).toFixed(3), +(w * R).toFixed(3), +(bottom * tall).toFixed(3), +(mid * tall).toFixed(3), +(top * tall).toFixed(3), 1, 1];
    const root = wing[0], k = R / 1.88;
    return {
        name, length, span, area, seamColor: "#6f7a7f",
        body: {rings: [...nose.map(([x, ...r]) => ring([x * R, ...r], 0)), ...rear.map(([x, ...r]) => ring([x * (end - aft), ...r], aft))], splits: [{at: .5 * R, before: ["Radome", "radome"]}], frames: [[.5 * R], [3.4 * R], [root[1] + .4], [aft - .4]]},
        lofts: [
            {name: "Wing root fairing", painted: true, sides: 50, rings: [[root[1] - 2.2 * k, -.3 * R, .3 * R, -1.08 * tall, -.9 * tall, 1], [root[1] - .4 * k, -.85 * R, .85 * R, -1.16 * tall, -.6 * tall, .8], [root[1] + 3 * k, -1.08 * R, 1.08 * R, -1.2 * tall, -.45 * tall, .7], [root[2] - k, -1.02 * R, 1.02 * R, -1.18 * tall, -.5 * tall, .72], [root[2] + 1.6 * k, -.7 * R, .7 * R, -1.1 * tall, -.7 * tall, .85], [root[2] + 3.4 * k, -.25 * R, .25 * R, -1.04 * tall, -.92 * tall, 1]]},
            ...turbofan("Engine", engine),
            ...[.26, .47, .68].map((share, i) => {
                const w = share * span / 2, a = wing.findIndex(r => r[0] > w), p = wing[a - 1], q = wing[a], t = (w - p[0]) / (q[0] - p[0]), x = p[2] + (q[2] - p[2]) * t, h = p[3] + (q[3] - p[3]) * t, r = k * (.16 - i * .02);
                return {name: `Flap track fairing ${i + 1}`, mirror: true, sides: 16, rings: [[x - 2.4 * k, w - .3 * r, w + .3 * r, h - .32 * k, h - .2 * k, 1], [x - 1.4 * k, w - r, w + r, h - .5 * k, h - .12 * k, .9], [x + .2 * k, w - r, w + r, h - .46 * k, h - .08 * k, .9], [x + 1.1 * k, w - .2 * r, w + .2 * r, h - .24 * k, h - .14 * k, 1]]};
            }), ...lofts],
        windows: [
            {on: "front", points: [[.03 * R, .62 * tall], [.03 * R, .85 * tall], [.38 * R, .81 * tall], [.42 * R, .58 * tall]]}, {on: "front", points: [[.46 * R, .56 * tall], [.42 * R, .79 * tall], [.6 * R, .68 * tall], [.69 * R, .44 * tall]]},
            {points: [[1.42 * R, .44 * tall], [1.62 * R, .68 * tall], [1.8 * R, .71 * tall], [1.76 * R, .43 * tall]]}, {points: [[1.82 * R, .43 * tall], [1.87 * R, .71 * tall], [2.12 * R, .68 * tall], [2.12 * R, .47 * tall]]}, ...windows],
        probes: [{name: "Air data probe", from: [1.1 * R, .72 * R, -.05 * tall], to: [.92 * R, .8 * R, -.05 * tall], radius: .025}, ...[5.2, 9.5].map((x, i) => ({name: `Spine antenna ${i + 1}`, from: [x * R, 0, .98 * tall], to: [x * R + .2, 0, tall + .4 * k], radius: .07 * k, tip: .035 * k, mirror: false})), {name: "Belly antenna", from: [4.6 * R, 0, -1.01 * tall], to: [4.6 * R + .15, 0, -tall - .4 * k], radius: .06 * k, tip: .03 * k, mirror: false}, ...probes],
        turrets,
        panels: [
            {name: "Wing", mirror: true, rows: wing}, ...wingtip ? [wingtip] : [], pylon("Engine", {w: engine.w, x: engine.x + engine.fan * .3, chord: engine.fan * 1.35, bottom: engine.h + engine.r * .72, top: engine.h + engine.r * 1.5, sweep: engine.fan * .75, thickness: .3 * k}),
            {name: "Tailplane", mirror: true, rows: tailplane}, {name: "Vertical fin", plane: "side", rows: fin}, ...dorsal ? [{name: "Dorsal fillet", plane: "side", sharp: true, rows: dorsal}] : [], ...panels],
        outlets: [{at: [engine.x + engine.fan + (engine.core || .4), engine.w, engine.h], axis: [1, 0, 0], radius: engine.r * .4, mirror: true}], gear,
        lines: [{on: "body", paths: [loop(pane(2.75 * R, 3.25 * R, -.42 * tall, .62 * tall, .12)), loop(pane(aft - .9 * R, aft - .4 * R, -.4 * tall, .62 * tall, .12)), [[3.4 * R, .06 * tall], [root[1], .06 * tall]], [[aft, .2 * tall], [end - R, .62 * tall]]]},
            {on: "Wing", width: .022 * k, paths: [wing.slice(1, -2).map(([w, a, b]) => [a + (b - a) * .72, w]), wing.slice(1, -2).map(([w, a, b]) => [a + (b - a) * .14, w])]},
            {on: "Tailplane", width: .02 * k, paths: [tailplane.slice(0, -1).map(([w, a, b]) => [a + (b - a) * .72, w + .02])]}, {on: "Vertical fin", width: .02 * k, paths: [fin.slice(1, -1).map(([h, a, b]) => [a + (b - a) * .7, h])]}, ...lines],
        markings, brand,
        lights: {wing: [wing.at(-1)[2] - .4, wing.at(-1)[0] - .02, wing.at(-1)[3]], landing: [3.2 * R, .2 * R, -1.03 * tall], tail: [end, 0, .72 * tall], upper: [root[1] + 2, 0, 1.01 * tall], lower: [root[1] - 1, 0, -1.05 * tall], nose: [4 * R, 0, -1.04 * tall], ...lights}, ...own,
    };
}
const wheels = (x, w, h, r, axles, noseX) => ({legs: [
    ...axles.flatMap((d, i) => [w - r * .75, w + r * .75].map((v, j) => ({name: `main wheel ${i * 2 + j + 1}`, mirror: true, top: [x - .3, w * 1.03, h + r * 5], knee: [x, w, h + r * 1.4], axle: [x + d, v, h], stub: w, radius: r, width: r * .72, strut: r * .26}))),
    {name: "Nose gear", mirror: true, top: [noseX + .2, 0, h + r * 4.4], knee: [noseX + .05, 0, h + r * 1.1], axle: [noseX, r * .5, h - r * .22], stub: 0, radius: r * .78, width: r * .4, strut: r * .22}]});
// The shapes that the 737 versions share: shift moves the wing, and tail moves the tail.
const b737 = ({shift, tail, tip, ...own}) => twinjet({
    R: 1.88, tall: 2.0, area: 124.6, engine: {x: 12.2 + shift, w: 4.83, h: -2.32, r: 1.06, fan: 3.2, core: 1.25},
    wing: [[1.0, 12.9 + shift, 21.6 + shift, -1.35, 1.05], [1.88, 14.0 + shift, 21.5 + shift, -1.26, .95], [5.8, 17.2 + shift, 21.55 + shift, -.86, .55], [11, 20.0 + shift, 23.1 + shift, -.35, .34], ...tip.map(([w, a, b, h, t]) => [w, a + shift, b + shift, h, t])],
    tailplane: [[.35, 32.6 + tail, 36.9 + tail, .95, .42], [.8, 33.1 + tail, 37.1 + tail, 1.0, .38], [6.9, 37.55 + tail, 39.2 + tail, 1.72, .16], [7.1, 37.95 + tail, 39.47 + tail, 1.74, .06]],
    fin: [[1.55, 29.2 + tail, 36.6 + tail, 0, .5], [1.95, 30.3 + tail, 36.75 + tail, 0, .48], [2.7, 31.4 + tail, 37.0 + tail, 0, .44], [8.75, 36.35 + tail, 38.85 + tail, 0, .2], [9.05, 36.75 + tail, 38.9 + tail, 0, .1], [9.1, 37.2 + tail, 38.8 + tail, 0, .04]],
    dorsal: [[1.85, 26.0 + tail, 32 + tail, 0, .16], [2.12, 27.4 + tail, 32 + tail, 0, .14], [2.95, 31.2 + tail, 32 + tail, 0, .1]], gear: wheels(19.6 + shift, 2.86, -3.4, .56, [0], 4.0), aft: 24.6 + (shift + tail) / 2, end: 38.0 + tail, ...own,
});

export const P8A = b737({
    name: "P-8A Poseidon", length: 39.47, span: 37.64, shift: .6, tail: 0, tip: [[16.6, 23.0, 24.7, .2, .2], [17.4, 23.7, 25.05, .28, .14], [18.4, 25.0, 25.75, .4, .07], [18.82, 25.85, 26.05, .45, .02]],
    windows: [{points: pane(5.7, 6.35, .35, 1.0, .3)}, {points: pane(26.2, 26.85, .35, 1.0, .3)}], turrets: [{name: "Sensor turret", at: [6.4, 0, -2.2], radius: .34}],
    lofts: [{name: "Upper antenna dome", painted: true, sides: 30, rings: [[23.0, -.2, .2, 1.9, 2.05, 1], [23.5, -.6, .6, 1.85, 2.38, .95], [25.2, -.6, .6, 1.85, 2.38, .95], [26, -.2, .2, 1.9, 2.05, 1]]}, {name: "Weapon bay fairing", painted: true, sides: 34, rings: [[24.2, -.4, .4, -2.12, -1.8, .8], [24.8, -1.0, 1.0, -2.2, -1.7, .6], [28.6, -.95, .95, -1.6, -1.0, .6], [29.4, -.4, .4, -1.2, -.8, .8]]}, ...[[7.6, .02], [9.4, .2]].map(([w, h], i) => ({name: `Weapon pylon ${i + 1}`, mirror: true, sides: 14, rings: [[19.3 + i, w - .03, w + .03, h - 1.05, h - .9, 1], [19.6 + i, w - .09, w + .09, h - 1.25, h - .75, .7], [21.6 + i, w - .09, w + .09, h - 1.25, h - .75, .6], [22.0 + i, w - .03, w + .03, h - 1.05, h - .9, 1]]}))],
    markings: [{on: "body", at: [28.4, .55], size: .85, shapes: gray}, {on: "body", at: [16.0, .85], size: .75, shapes: text("NAVY", ink, .15, .74)}, {on: "Vertical fin", at: [36.0, 5.6], size: .8, shapes: text("JA", ink, .17, .66)}, {on: "Wing", at: [21.6, 12.6], size: .8, faces: [1], shapes: gray}], brand: {on: "Wing", limits: [2.4, 16], word: [21.4, 7.6, .5], globe: [18.9, 5.6, .8]},
});
export const E7A = b737({
    name: "E-7A Wedgetail", length: 33.6, span: 35.8, shift: -2.7, tail: -5.87, tip: [[16.9, 23.2, 24.9, .22, .2], [17.45, 23.55, 25.0, .27, .13]],
    lofts: [
        // The radar stands on the rear of the hull: a tall narrow base under a wide flat cap.
        {name: "Radar base", painted: true, sides: 32, rings: [[16.8, -.08, .08, 1.8, 2.2, 1], [18.2, -.26, .26, 1.7, 4.3, .5], [19, -.3, .3, 1.7, 4.55, .4], [27.4, -.3, .3, 1.6, 4.55, .4], [28.4, -.14, .14, 1.6, 4.3, .5]]}, {name: "Radar cap", sides: 48, rings: [[17.9, -.3, .3, 4.38, 4.6, 1], [18.4, -1.1, 1.1, 4.32, 4.78, .7], [19.6, -1.6, 1.6, 4.3, 4.88, .5], [27.2, -1.6, 1.6, 4.3, 4.88, .5], [28.3, -1.1, 1.1, 4.32, 4.78, .7], [28.7, -.3, .3, 4.38, 4.6, 1]]},
        {name: "Wingtip pod", mirror: true, sides: 26, rings: round([[19.9, .04], [20.1, .16], [20.6, .23], [22.2, .22], [22.8, .1], [22.95, .03]], 17.66, .28)}, {name: "Nose antenna fairing", painted: true, sides: 26, rings: [[1.3, -.15, .15, -2.0, -1.7, 1], [1.8, -.5, .5, -2.22, -1.6, .8], [3.2, -.5, .5, -2.3, -1.7, .8], [3.8, -.15, .15, -2.1, -1.9, 1]]}],
    panels: [{name: "Ventral fin", mirror: true, plane: "side", rows: [[-1.55, 27.4, 28.6, 1.35, .05], [-1.35, 26.9, 29.0, 1.25, .09], [.0, 25.6, 29.2, .7, .14]]}], windows: [{points: pane(5.9, 6.2, .35, .78, .1)}], lights: {wing: [21.4, 17.89, .28]},
    markings: [{on: "body", at: [14.6, .85], size: .7, shapes: text("UNITED STATES AIR FORCE", ink, .14, .68)}, {on: "body", at: [24.0, .55], size: .8, shapes: gray}, {on: "Vertical fin", at: [30.2, 5.6], size: .62, shapes: text("OK", ink, .17, .7)}, {on: "Wing", at: [18.4, 12.6], size: .8, faces: [1], shapes: gray}], brand: {on: "Wing", limits: [2.4, 16.4], word: [18.1, 7.6, .5], globe: [15.6, 5.6, .8]},
});
const boom = ({x, h, reach, k}) => ({
    lofts: [{name: "Refueling boom fairing", painted: true, sides: 28, rings: [[x - 3.4 * k, -.15 * k, .15 * k, h - .6 * k, h - .35 * k, 1], [x - 2.4 * k, -.45 * k, .45 * k, h - .75 * k, h, .9], [x - .4 * k, -.42 * k, .42 * k, h - .4 * k, h + .5 * k, .9], [x + 1.4 * k, -.18 * k, .18 * k, h + .15 * k, h + .65 * k, 1]]}],
    probes: [{name: "Refueling boom", from: [x - 1.6 * k, 0, h - .5 * k], to: [x + reach, 0, h - .5 * k + reach * .19], radius: .16 * k, tip: .12 * k, mirror: false}, {name: "Boom wing", from: [x + reach * .62, .1, h - .5 * k + reach * .13], to: [x + reach * .68, 1.15 * k, h + reach * .13], radius: .2 * k, tip: .12 * k}]});
const kc46 = boom({x: 40.2, h: -.6, reach: 8.6, k: 1.25}), mrtt = boom({x: 46.4, h: -.35, reach: 10, k: 1.35});
export const KC46A = twinjet({
    name: "KC-46A Pegasus", length: 50.5, span: 47.57, area: 283.3, R: 2.52, tall: 2.72, aft: 32.6, end: 48.6, engine: {x: 15.9, w: 7.92, h: -2.95, r: 1.42, fan: 4.5, core: 1.7},
    wing: [[1.3, 15.6, 28.3, -1.85, 1.7], [2.52, 17.2, 28.0, -1.7, 1.5], [7.9, 22.0, 28.3, -1.05, .8], [14, 26.2, 30.7, -.3, .5], [22.6, 32.2, 34.6, .75, .28], [23.6, 33.0, 35.0, .87, .18], [23.785, 33.8, 35.0, .89, .06]],
    tailplane: [[.6, 40.6, 46.9, 1.2, .6], [1.3, 41.4, 47.1, 1.28, .55], [9.0, 47.55, 49.95, 2.3, .22], [9.3, 48.1, 50.5, 2.34, .08]], fin: [[2.1, 36.6, 46.6, 0, .7], [2.7, 38.2, 46.9, 0, .66], [3.5, 39.2, 47.2, 0, .6], [11.4, 45.5, 49.3, 0, .3], [11.9, 46.1, 49.4, 0, .16], [12.0, 46.8, 49.2, 0, .06]], gear: wheels(26.0, 4.65, -5.0, .58, [-.72, .72], 5.4),
    lofts: [...kc46.lofts, {name: "Refueling pod", mirror: true, sides: 28, rings: round([[27.0, .05], [27.3, .26], [28, .4], [30.6, .4], [31.6, .28], [31.9, .18]], 16.6, -.85)}, {name: "Refueling pod pylon", mirror: true, sides: 14, rings: [[27.6, 16.55, 16.65, -.55, -.25, .8], [28, 16.47, 16.73, -.55, .0, .6], [30, 16.47, 16.73, -.55, .1, .6], [30.8, 16.55, 16.65, -.55, -.1, .8]]}],
    probes: kc46.probes, windows: [{points: pane(8.9, 9.25, .5, .95, .12)}, {points: pane(29.6, 29.95, .5, .95, .12)}],
    markings: [{on: "body", at: [18.6, 1.25], size: .95, shapes: text("UNITED STATES AIR FORCE", ink, .14, .68)}, {on: "body", at: [34.2, .8], size: 1.0, shapes: gray}, {on: "Vertical fin", at: [45.1, 7.4], size: .85, shapes: text("76028", ink, .15, .66)}, {on: "Wing", at: [28.6, 16.8], size: 1.0, faces: [1], shapes: gray}], brand: {on: "Wing", limits: [3.4, 22], word: [27.9, 11.2, .7], globe: [24.4, 8.2, 1.1]},
});
export const A330MRTT = twinjet({
    name: "A330 MRTT", length: 58.82, span: 60.3, area: 361.6, R: 2.82, tall: 2.82, aft: 38.4, end: 57.6, engine: {x: 18.7, w: 9.37, h: -3.05, r: 1.6, fan: 5.6, tip: .86},
    wing: [[1.5, 17.6, 33.2, -1.95, 1.9], [2.82, 19.0, 33.0, -1.78, 1.7], [9.4, 24.0, 33.2, -.95, .95], [17, 29.4, 35.6, .0, .58], [28, 37.0, 39.9, 1.4, .3], [29.0, 37.9, 40.3, 1.52, .2]], wingtip: {name: "Winglet", mirror: true, plane: "side", rows: [[1.5, 37.9, 40.3, 28.98, .2], [2.0, 38.6, 40.7, 29.2, .16], [4.2, 40.6, 41.8, 30.12, .06]]},
    tailplane: [[.6, 47.8, 55.0, 1.3, .65], [1.3, 48.7, 55.2, 1.4, .6], [9.3, 54.9, 57.9, 2.3, .24], [9.7, 55.6, 58.1, 2.34, .08]], fin: [[2.2, 43.2, 54.4, 0, .75], [2.85, 45.4, 54.8, 0, .72], [3.7, 46.6, 55.3, 0, .66], [11.0, 53.6, 58.4, 0, .32], [11.4, 54.3, 58.7, 0, .18], [11.5, 55.2, 58.82, 0, .06]], gear: wheels(30.4, 5.3, -5.25, .68, [-.95, .95], 6.7),
    lofts: [...mrtt.lofts, {name: "Refueling pod", mirror: true, sides: 28, rings: round([[33.4, .05], [33.7, .28], [34.5, .42], [37.2, .42], [38.2, .3], [38.5, .2]], 21.2, -.35)}, {name: "Refueling pod pylon", mirror: true, sides: 14, rings: [[34.0, 21.15, 21.25, -.05, .3, .8], [34.4, 21.06, 21.34, -.05, .55, .6], [36.4, 21.06, 21.34, -.05, .6, .6], [37.2, 21.15, 21.25, -.05, .4, .8]]}],
    probes: mrtt.probes, windows: cabin(10.2, 44.6, .54, .38, .74, .25, [[15.2, 16.6], [30.2, 31.4]]),
    markings: [{on: "body", at: [17.6, 1.35], size: .85, shapes: text("ROYAL AUSTRALIAN AIR FORCE", ink, .14, .7)}, {on: "body", at: [41.5, -.55], size: .62, shapes: roundel(["#5d676c", 1], ["#a9b1b4", .72], ["#5d676c", .3])}, {on: "Vertical fin", at: [53.4, 7.2], size: .9, shapes: text("A39-001", ink, .15, .62)}], brand: {on: "Wing", limits: [4, 27], word: [32.0, 13.6, .85], globe: [28.0, 10.0, 1.3]},
});
