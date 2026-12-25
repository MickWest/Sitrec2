// The Su-24M with its wings forward, read from a small three-view line drawing. ../measuredAirframe.js explains the row layouts.
// The rows are in drawing units: the published length without the nose probe and the published span set the two scales, which differ by 12%.
// x starts at the radome tip. The side-by-side cockpit, the exhausts and the paint come from photographs.
import {box, iranFlag, iranRoundel, redStar, text} from "./markings.js";

function fencer({name, base, camo, belly, markings, seamColor = "#6a7376"}) {
    return {
        name, length: 23.78, span: 21.14, area: 58, base, camo, belly, seamColor, glassColor: "#4c5a5e", glassOpacity: .42,
        body: {
            open: true,
            rings: [
                [0, .03, -.05, -.01, .03, 1, 1], [.1, .1, -.11, .0, .1, 1, 1], [.45, .26, -.22, .03, .28, 1, 1], [1, .52, -.36, .08, .54, 1, 1], [1.8, .79, -.49, .16, .82, 1, 1], [2.6, .95, -.57, .23, 1.0, .95, 1], [3.5, 1.02, -.61, .3, 1.12, .85, 1], [4.3, 1.04, -.62, .38, 1.18, .75, 1], [5.2, 1.05, -.625, .45, 1.24, .65, .97], [6.4, 1.06, -.63, .5, 1.34, .55, .95],
                [6.62, 1.07, -.63, .5, 1.78, .55, 1.1], [7.5, 1.1, -.63, .5, 1.74, .5, 1.15], [9, 1.15, -.63, .5, 1.66, .5, 1.25], [11, 1.2, -.63, .5, 1.57, .5, 1.35], [13.5, 1.2, -.63, .5, 1.53, .5, 1.4], [16.6, 1.2, -.62, .5, 1.53, .5, 1.4], [18.5, 1.25, -.55, .45, 1.45, .55, 1.3], [20.2, 1.35, -.42, .4, 1.3, .65, 1.15], [21.4, 1.36, -.33, .35, 1.1, .75, 1], [22.1, 1.32, -.28, .33, .95, .85, .95]],
            splits: [{at: 3.45, before: ["Radome", "radome"]}, {at: 20.35, name: "Engine section", material: "metal", shades: [[20.35, "#8c9091"], [22.1, "#66645f"]]}], frames: [[3.45], [7.4, 0, 60], [16.7, -90, 90], [18.2, -90, 90], [20.35]],
        },
        canopy: {
            rings: [[4.2, .4, 1.1, 1.17, .8], [4.4, .64, 1.09, 1.3, .75], [4.75, .78, 1.09, 1.48, .72], [5.1, .84, 1.09, 1.63, .7], [5.4, .86, 1.09, 1.72, .7], [5.75, .87, 1.1, 1.78, .72], [6.15, .86, 1.12, 1.8, .75], [6.55, .82, 1.16, 1.785, .8]],
            floor: .1, railWidth: .07, beams: [[90, .09], [50, .05]], bows: [{base: 5.55, top: 5.25, width: .12}, {base: 6.5, top: 6.48, width: .08}], seats: [[5.85, .62]],
            coaming: [[4.5, .5, .6, 1.16, .8], [4.8, .66, .6, 1.24, .7], [5.2, .7, .6, 1.26, .7]], deck: [[6.15, .7, .6, 1.4, .6], [6.5, .7, .6, 1.45, .6]],
        },
        lofts: [
            {name: "Intake trunk", mirror: true, painted: true, sides: 48, rake: .1, fade: 1, mouth: {depth: 1.4, lip: .035}, rings: [
                [8.05, 1.14, 1.74, -.58, 1.2, .3], [8.6, 1.1, 1.745, -.61, 1.24, .28], [9.5, .9, 1.75, -.62, 1.26, .28], [12, .7, 1.75, -.62, 1.26, .3], [15, .6, 1.75, -.62, 1.24, .32], [17, .5, 1.74, -.6, 1.2, .38], [19, .45, 1.72, -.52, 1.1, .5], [20.6, .4, 1.62, -.4, .98, .7], [21.6, .4, 1.48, -.3, .88, .85]]},
            {name: "Intake splitter", mirror: true, sides: 14, rings: [[7.7, 1.09, 1.11, -.45, 1.08, .3], [7.9, 1.09, 1.135, -.52, 1.14, .3], [8.6, 1.08, 1.14, -.55, 1.16, .3]]},
            {name: "Fin root fairing", painted: true, sides: 24, rings: [[14.5, -.06, .06, 1.35, 1.56, 1], [16.5, -.15, .15, 1.3, 1.66, .9], [19, -.19, .19, 1.1, 1.75, .85], [21.5, -.18, .18, .8, 1.7, .9], [22.6, -.13, .13, 1.0, 1.58, 1], [22.95, -.05, .05, 1.2, 1.42, 1]]},
            {name: "Glove actuator fairing", mirror: true, painted: true, sides: 24, rings: [[11.6, 1.6, 2.1, .85, 1.25, 1], [13.0, 1.6, 2.7, .75, 1.38, .8], [14.6, 1.6, 3.05, .72, 1.4, .75], [16.0, 1.6, 2.7, .78, 1.33, .85], [17.0, 1.6, 2.1, .9, 1.2, 1]]},
            {name: "Weapon pylon", mirror: true, sides: 16, rings: [[12.4, 3.0, 3.05, .3, .5, 1], [12.7, 2.93, 3.12, .2, 1.0, .6], [15, 2.93, 3.12, .2, 1.0, .6], [15.6, 3.0, 3.05, .4, .9, .8]]},
            {name: "Sensor window", material: "window", sides: 20, rings: [[2.95, -.16, .16, -.68, -.54, .8], [3.1, -.24, .24, -.76, -.5, .7], [3.7, -.24, .24, -.78, -.55, .7], [3.85, -.16, .16, -.7, -.58, .8]]},
        ],
        probes: [{name: "Nose probe", from: [.12, 0, .0], to: [-.75, 0, .02], radius: .035, tip: .012, mirror: false}, {name: "Side antenna", from: [4.5, 1.0, 1.0], to: [4.5, 1.15, 1.02], radius: .04, tip: .02}, {name: "Spine antenna", from: [9.6, 0, 1.63], to: [9.75, 0, 2.05], radius: .07, tip: .03, mirror: false}, {name: "Ventral antenna", from: [7, 0, -.6], to: [7.12, 0, -.95], radius: .06, tip: .03, mirror: false}],
        panels: [
            {name: "Wing glove", mirror: true, rows: [[1.4, 9.4, 16.5, 1.1, .5], [1.75, 10.05, 16.5, 1.1, .46], [3.13, 13.2, 16.45, 1.08, .38], [3.3, 13.45, 16.4, 1.08, .3]]},
            {name: "Wing", mirror: true, rows: [[2.9, 13.33, 16.5, 1.09, .3], [9.9, 15.2, 16.46, .97, .11], [10.4, 15.42, 16.45, .965, .08], [10.57, 15.75, 16.4, .96, .03]]},
            {name: "Tailplane", mirror: true, rows: [[1.3, 17.3, 22.2, .78, .24], [1.74, 17.95, 22.25, .77, .22], [4.2, 21.18, 22.68, .7, .09], [4.84, 22.0, 22.4, .68, .03]]},
            {name: "Vertical fin", plane: "side", rows: [[1.2, 16.1, 22.3, 0, .24], [1.55, 16.7, 22.4, 0, .23], [4.0, 21.05, 23.33, 0, .12], [4.4, 21.8, 23.5, 0, .1], [4.5, 22.05, 23.3, 0, .06], [4.53, 22.2, 22.7, 0, .03]]},
            {name: "Ventral fin", mirror: true, plane: "side", sharp: true, rows: [[-1.05, 18.7, 20.0, 1.75, .02], [-.35, 17.6, 20.4, 1.3, .05], [.0, 17.4, 20.5, 1.1, .06]]},
        ],
        nozzles: [{w: .69, h: .3, petals: 14, mirror: true, rings: [[21.95, .6], [22.1, .6], [22.5, .53]], inner: [[22.5, .5], [22.2, .45], [21.9, .42], [21.75, .42]]}],
        gear: {legs: [
            ...[-.22, .22].map((d, i) => ({name: i ? "rear main wheel" : "front main wheel", mirror: true, top: [12.6, 1.4, -.55], knee: [12.9, 1.8, -1.1], axle: [12.95, 2.0 + d, -1.53], stub: 2.0, radius: .5, width: .3, strut: .1, braces: [[[11.8, 1.2, -.6], [12.85, 1.7, -1.0]]], doors: i ? [] : [[[12, 1.75, -.6], [13.8, 1.75, -.6], [13.7, 2.0, -1.0], [12.1, 2.0, -1.0]]]})),
            {name: "Nose gear", mirror: true, top: [4.6, 0, -.6], knee: [4.4, 0, -1.2], axle: [4.25, .22, -1.68], stub: 0, radius: .34, width: .2, strut: .08, braces: [[[5.4, 0, -.6], [4.45, 0, -1.1]]]},
        ]},
        lines: [
            {on: "body", width: .012, paths: [[[4.2, .9], [6.4, 1.0], [7.0, 1.2]], [[5.6, -.55], [5.6, .9]], box(4.0, 5.2, -.35, .2), box(8.9, 9.9, .0, .5), [[10.6, -.55], [10.6, 1.0]], [[12.6, -.55], [12.6, .8]], [[14.6, -.55], [14.6, .8]], box(10.9, 12.2, -.2, .3), [[19.3, -.4], [19.3, .9]]]},
            {on: "top", width: .012, paths: [[[8.5, .3], [16.6, .3]], [[10, .3], [10, 1.6]], [[13.2, .3], [13.2, 1.6]], box(17.0, 18.0, .4, 1.4), box(18.5, 20.1, .4, 1.3)]},
            {on: "Wing", width: .018, paths: [[[14.1, 3.5], [15.72, 9.9]], [[15.55, 3.4], [16.05, 10.1]], [[15.7, 6.6], [16.45, 6.6]]]}, {on: "Tailplane", width: .014, paths: [[[18.9, 1.8], [21.9, 4.3]]]}, {on: "Vertical fin", width: .016, paths: [[[22.35, 1.75], [20.8, 1.75], [22.3, 4.0], [23.3, 4.02]]]},
        ],
        markings, lights: {wing: [15.7, 10.55, .96], landing: [4.9, .3, -.7], tail: [23.4, 0, 4.2], upper: [11, 0, 1.6], lower: [10, 0, -.65], nose: [4.6, 0, -.8]},
        brand: {on: "Wing", limits: [3.6, 10], word: [15.8, 6.6, .3], globe: [15.0, 4.6, .4]},
    };
}

export const SU24M = fencer({name: "Su-24M", base: "#9aa6ab", belly: {color: "#c9cfd0", line: [[0, -.05], [4, -.2], [8, -.25], [24, -.1]], soft: .05, wings: false}, markings: [
    {on: "Wing", at: [15.4, 7.2], size: .75, faces: [1, -1], shapes: redStar}, {on: "Vertical fin", at: [20.9, 2.85], size: .75, shapes: redStar}, {on: "body", at: [7.35, .55], size: .5, shapes: text("42", "#f0efe8", .16, .66)}, {on: "body", at: [7.38, .53], size: .5, shapes: text("42", "#b0282c", .1, .66)}]});
export const SU24_IRAN = fencer({name: "Su-24MK · Iranian scheme", base: "#c2a87c", seamColor: "#6d5d45", camo: [{color: "#7d6545", size: 6.2, seed: 1.7, level: .3, soft: .08}, {color: "#66724f", size: 6.8, seed: 4.4, level: 1.0, soft: .08}], belly: {color: "#a9bcc4", line: [[0, -.15], [4, -.3], [8, -.35], [24, -.25]], soft: .05, wings: false}, markings: [
    {on: "Wing", at: [15.4, 7.2], size: .5, faces: [1, -1], shapes: iranRoundel}, {on: "Vertical fin", at: [21.8, 3.4], size: .5, hoist: true, shapes: iranFlag}, {on: "Vertical fin", at: [21.3, 2.6], size: .32, shapes: text("3-6811", "#26221c", .15, .62)}, {on: "body", at: [7.4, .3], size: .34, shapes: text("IRIAF", "#26221c", .15, .68)}]});
