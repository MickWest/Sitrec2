// The Harrier GR9, read from a small three-view line drawing of the AV-8B, which is the same design. ../measuredAirframe.js explains the row layouts.
// The published length starts at the nose: the long test probe of the drawing is left out. h starts at the nose tip.
// The four turning nozzles stand level, as in fast flight. The sensor nose, the paint and the markings come from photographs.
import {box, roundel, text} from "./markings.js";

const ink = "#474f54", raf = roundel(["#4d5d7a", 1], ["#a0555c", .42]);
// A turning nozzle: x = its shaft, h = its axis. It leaves the hull sideways and blows aft.
const nozzle = (x, h, inner, outer, tag) => [
    {name: `${tag} nozzle`, mirror: true, material: tag === "Hot" ? "exhaust" : "metal", shades: [[x - .4, "#777c7d"], [x + .62, "#5f6162"]], sides: 30, rings: [[x - .42, inner, inner + .12, h - .14, h + .14, 1], [x - .3, inner, outer - .1, h - .27, h + .27, .9], [x, inner, outer, h - .31, h + .31, .75], [x + .35, inner + .06, outer + .02, h - .28, h + .26, .5], [x + .62, inner + .1, outer + .02, h - .26, h + .22, .4]]},
    {name: `${tag} nozzle opening`, mirror: true, material: "dark", sides: 26, rings: [[x + .61, inner + .13, outer - .01, h - .23, h + .19, .4], [x + .635, inner + .13, outer - .01, h - .23, h + .19, .4]]},
    ...[-.07, .05].map((d, i) => ({name: `${tag} nozzle vane ${i + 1}`, mirror: true, material: "metal", shades: [[x, "#6c7071"], [x + 1, "#6c7071"]], sides: 10, rings: [[x + .45, inner + .12, outer, h + d - .012, h + d + .012, .6], [x + .65, inner + .12, outer, h + d - .012, h + d + .012, .6]]})),
];

export const HARRIER = {
    name: "Harrier GR9", length: 14.12, span: 9.25, area: 22.6, seamColor: "#59656b", glassColor: "#5a6a70", glassOpacity: .38,
    body: {
        open: true,
        rings: [
            [0, .1, -.12, -.02, .08, .8, .8], [.04, .16, -.17, -.02, .14, .8, .85], [.15, .22, -.22, -.01, .22, .85, .9], [.4, .3, -.27, .02, .31, .9, .95], [.8, .385, -.31, .06, .45, .9, .97], [1.2, .44, -.335, .1, .57, .85, .97], [1.6, .46, -.345, .13, .62, .8, .95], [2.4, .47, -.36, .16, .65, .72, .92],
            [3.0, .48, -.365, .2, .82, .66, .98], [3.5, .5, -.37, .24, 1.03, .62, 1.05], [3.95, .55, -.37, .28, 1.27, .6, 1.2], [4.5, .72, -.37, .32, 1.29, .58, 1.25], [5.5, .92, -.365, .36, 1.315, .56, 1.15], [6.5, .97, -.34, .4, 1.33, .58, 1.05], [7.5, .93, -.3, .44, 1.33, .62, 1.0], [8.5, .8, -.21, .5, 1.31, .68, .97],
            [9.5, .67, -.08, .58, 1.3, .74, .96], [10.5, .54, .06, .66, 1.29, .8, .96], [11.5, .41, .22, .74, 1.29, .86, .97], [12.3, .29, .37, .82, 1.29, .92, 1], [13, .2, .55, .93, 1.3, .98, 1], [13.4, .165, .86, 1.1, 1.32, 1, 1], [13.85, .15, .96, 1.13, 1.3, 1, 1], [14.05, .1, 1.04, 1.14, 1.24, 1, 1], [14.12, .03, 1.1, 1.14, 1.18, 1, 1]],
        frames: [[1.2], [4.28, 40, 90], [7.6, 60, 90], [11.7, -90, 90]],
    },
    canopy: {
        rings: [[1.36, .09, .6, .635, 1], [1.6, .23, .605, .8, .97], [2.0, .34, .61, 1.07, .95], [2.37, .4, .62, 1.3, .93], [2.75, .425, .65, 1.455, .92], [3.14, .425, .76, 1.525, .92], [3.5, .4, .93, 1.5, .93], [3.8, .32, 1.1, 1.42, .96], [4.02, .15, 1.25, 1.34, 1]],
        floor: -.1, railWidth: .055, bows: [{base: 2.58, top: 2.4, width: .08}], seats: [[3.02, .5]], hud: [2.1, .84],
        coaming: [[1.55, .18, .3, .7, .8], [1.9, .3, .3, .8, .7], [2.2, .34, .3, .81, .7]], deck: [[3.4, .34, .5, 1.02, .8], [3.75, .28, .6, 1.12, .8], [3.95, .16, .8, 1.18, .9]],
    },
    lofts: [
        {name: "Intake", mirror: true, painted: true, sides: 60, rake: -.02, fade: .6, mouth: {depth: .75, lip: .075}, rings: [
            [3.38, .36, 1.03, -.37, .87, .92], [3.5, .33, 1.12, -.44, .93, .9], [3.9, .3, 1.19, -.49, .98, .86], [4.6, .25, 1.21, -.48, 1.0, .82], [5.4, .2, 1.17, -.45, 1.0, .82], [6.2, .15, 1.06, -.4, .98, .86], [7.0, .1, .92, -.33, .95, .92]]},
        {name: "Fan", mirror: true, material: "hub", sides: 32, rings: [[4.02, .45, 1.08, -.3, .8, .9], [4.06, .45, 1.08, -.3, .8, .9]]},
        {name: "Wing center fairing", painted: true, sides: 44, rings: [[4.4, -.4, .4, 1.0, 1.3, 1], [5.2, -.72, .72, .95, 1.33, .8], [6.4, -.85, .85, .9, 1.36, .7], [7.8, -.75, .75, .9, 1.35, .75], [9.0, -.5, .5, .95, 1.31, .9]]},
        ...nozzle(4.95, .36, 1.0, 1.52, "Cold"), ...nozzle(7.05, .3, .85, 1.36, "Hot"),
        {name: "Heat shield", mirror: true, painted: true, sides: 22, rings: [[7.3, .7, .95, -.02, .62, .7], [8.4, .65, .85, .1, .62, .7], [9.0, .6, .7, .25, .55, .9]]},
        {name: "Belly strake", mirror: true, sides: 22, rings: [[4.85, .42, .54, -.52, -.36, .7], [5.0, .42, .6, -.72, -.34, .5], [5.9, .44, .64, -.86, -.32, .4], [7.9, .44, .62, -.8, -.26, .4], [8.15, .42, .52, -.55, -.24, .6]]},
        {name: "Outrigger pod", mirror: true, sides: 24, rings: [[7.0, 2.62, 2.7, .42, .5, 1], [7.3, 2.52, 2.8, .26, .62, 1], [8.2, 2.5, 2.82, .16, .66, .9], [9.2, 2.52, 2.8, .18, .55, .9], [9.95, 2.62, 2.7, .3, .42, 1]]},
        ...[[1.93, 5.95, .72], [3.34, 6.5, .37], [4.0, 7.0, .22]].map(([w, x, h], i) => ({name: `Weapon pylon ${i + 1}`, mirror: true, sides: 14, rings: [[x, w - .02, w + .02, h - .42, h - .34, 1], [x + .2, w - .06, w + .06, h - .56, h - .2, .7], [x + 1.6, w - .06, w + .06, h - .55, h, .6], [x + 2.0, w - .02, w + .02, h - .36, h - .1, 1]]})),
        {name: "Wingtip jet pod", mirror: true, sides: 20, rings: [[8.1, 4.5, 4.54, .1, .14, 1], [8.3, 4.42, 4.6, .03, .21, 1], [9.1, 4.42, 4.6, .03, .19, 1], [9.25, 4.48, 4.55, .07, .14, 1]]},
        {name: "Sensor fairing", painted: true, sides: 24, rings: [[.12, -.1, .1, .16, .27, 1], [.25, -.14, .14, .16, .36, .7], [.7, -.14, .14, .3, .5, .7], [1.15, -.08, .08, .45, .58, 1]]}, {name: "Sensor window", material: "window", sides: 20, rings: [[.105, -.07, .07, .19, .27, .8], [.24, -.115, .115, .2, .345, .6]]},
        {name: "Fin root intake", painted: true, sides: 22, rings: [[10.45, -.09, .09, 1.24, 1.46, .8], [10.6, -.1, .1, 1.2, 1.48, .7], [11.4, -.12, .12, 1.15, 1.56, .8]]},
    ],
    probes: [{name: "Nose probe", from: [.35, .12, -.24], to: [-.35, .12, -.3], radius: .022, tip: .01, mirror: false}, {name: "Yaw vane", from: [1.15, 0, .56], to: [1.15, 0, .78], radius: .012, mirror: false}, {name: "Spine antenna", from: [7.4, 0, 1.34], to: [7.42, 0, 1.4], radius: .1, tip: .08, mirror: false}, {name: "Rear spine antenna", from: [9.85, 0, 1.29], to: [9.9, 0, 1.4], radius: .04, tip: .02, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.35, 5.0, 8.95, 1.02, .42], [1.2, 5.78, 8.98, .84, .38], [2.6, 6.8, 9.05, .52, .28], [4.0, 7.83, 9.22, .22, .17], [4.45, 8.15, 9.28, .12, .13]]},
        {name: "Tailplane", mirror: true, rows: [[.1, 11.55, 13.13, 1.13, .16], [.37, 11.76, 13.18, 1.05, .14], [2.0, 12.95, 13.48, .57, .07], [2.12, 13.12, 13.5, .54, .04]]},
        {name: "Vertical fin", plane: "side", rows: [[1.2, 11.0, 13.35, 0, .22], [1.57, 11.35, 13.37, 0, .2], [2.76, 12.62, 13.5, 0, .11], [3.0, 12.88, 13.53, 0, .09], [3.15, 13.2, 13.55, 0, .05]]},
        {name: "Ventral fin", plane: "side", sharp: true, rows: [[-.03, 10.7, 12.95, 0, .05], [.35, 11.0, 13.1, 0, .09]]},
    ],
    outlets: [{at: [7.7, 1.15, .28], axis: [1, .1, 0], radius: .3, mirror: true}],
    gear: {legs: [
        {name: "Main gear", mirror: true, top: [7.5, 0, -.25], knee: [7.45, 0, -.8], axle: [7.42, .19, -1.12], stub: 0, radius: .33, width: .22, strut: .085},
        {name: "Nose gear", top: [3.6, 0, -.35], knee: [3.75, 0, -.8], axle: [3.9, 0, -1.15], radius: .3, width: .2, strut: .07, braces: [[[4.4, 0, -.36], [3.8, 0, -.8]]]},
        {name: "outrigger", mirror: true, top: [8.6, 2.66, .2], knee: [8.75, 2.66, -.6], axle: [8.95, 2.66, -1.28], radius: .17, width: .1, strut: .045},
    ]},
    lines: [
        {on: "body", paths: [[[1.2, .0], [1.55, .0]], [[3.45, -.3], [3.35, .8]], [[4.2, -.4], [4.25, .4], [4.12, 1.15]], [[4.1, 1.2], [5.8, 1.0]], [[7.7, .85], [9.1, 1.0], [10.2, .95]], box(9.2, 9.35, .45, .9), [[11.7, .25], [11.7, 1.25]], [[10.2, .2], [11.7, .5]], box(12.75, 13.0, .95, 1.15)]},
        {on: "Wing", width: .015, paths: [[[8.2, 1.2], [8.35, 2.7], [8.9, 4.4]], [[8.36, 2.72], [9.05, 2.72]]]}, {on: "Wing", paths: [[[6.2, 1.25], [8.25, 4.3]], [[7.0, 1.3], [7.3, 2.5]], [[7.3, 2.0], [8.25, 2.0]], [[7.9, 3.4], [8.6, 3.4]]]},
        {on: "Tailplane", paths: [[[12.35, .45], [13.05, 1.9]]]}, {on: "Vertical fin", width: .014, paths: [[[12.85, 1.4], [13.12, 2.78], [13.5, 2.78]]]}, {on: "Vertical fin", paths: [[[11.6, 1.4], [12.75, 2.72], [13.1, 2.72]]]},
    ],
    markings: [{on: "Wing", at: [8.1, 3.55], size: .33, faces: [1, -1], shapes: raf}, {on: "body", at: [4.65, .0], size: .26, shapes: raf}, {on: "Vertical fin", at: [12.75, 2.1], size: .3, shapes: text("35", ink, .16, .66)}, {on: "body", at: [10.8, .85], size: .22, shapes: text("ZG 477", ink, .15, .66)}],
    lights: {wing: [8.4, 4.62, .12], landing: [3.9, .1, -.38], tail: [14.12, 0, 1.14], upper: [6.8, 0, 1.38], lower: [6.4, 0, -.36], nose: [3.0, 0, -.38]},
    brand: {on: "Wing", limits: [1.3, 4.3], word: [8.5, 2.5, .2], globe: [7.3, 1.9, .28]},
};
