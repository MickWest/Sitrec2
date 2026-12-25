// Two flying wings without a pilot: the nEUROn and the S-70 Okhotnik. ../measuredAirframe.js explains the row layouts.
// Their outlines are estimates from photographs at the published length and span. One panel from the centerline to the tip makes the wing.
import {redStar, roundel, text} from "./markings.js";

const flyer = ({name, length, span, area, body, lofts, wing, seam, gear, markings, lines, outlets, brand, wingLight, ...own}) => ({
    name, length, span, area, seamColor: seam, body: {rings: body}, lofts, panels: [{name: "Flying wing", mirror: true, columns: 22, step: .35, rows: wing}], gear, markings, outlets,
    lines: [{on: "Flying wing", width: length * .0014, faces: [1, -1], paths: lines}],
    lights: {wing: wingLight, landing: [length * .2, .1, -.5], tail: [length * .97, 0, 0], upper: [length * .55, 0, body[6][4] + .02], lower: [length * .5, 0, body[6][2] - .02], nose: [length * .24, 0, body[5][2] - .02]}, brand, ...own,
});

export const NEURON = flyer({
    name: "nEUROn", length: 10, span: 12.5, area: 32, seam: "#4b5357",
    body: [[.25, .06, -.02, .02, .05, 1, 1], [.7, .3, -.14, .02, .16, 1, 1], [1.4, .62, -.3, .03, .36, 1, 1.05], [2.2, .95, -.44, .04, .6, 1, 1.15], [3.2, 1.3, -.54, .05, .85, 1, 1.3], [4.4, 1.6, -.58, .06, .96, 1, 1.4], [5.8, 1.7, -.55, .06, .93, 1, 1.45], [7.2, 1.55, -.42, .05, .7, 1, 1.35], [8.4, 1.2, -.24, .03, .38, 1, 1.2], [9.3, .7, -.1, .01, .14, 1, 1], [9.8, .2, -.02, .0, .03, 1, 1]],
    lofts: [
        {name: "Upper intake", painted: true, sides: 40, rake: .32, fade: 1.3, mouth: {depth: 1.0, lip: .03, wall: "#23272a"}, rings: [[2.25, -.62, .62, .42, .92, .62], [2.8, -.72, .72, .4, 1.06, .7], [3.8, -.8, .8, .4, 1.12, .85], [5.4, -.75, .75, .4, 1.02, 1], [7.2, -.55, .55, .3, .72, 1]]},
        {name: "Exhaust slot", material: "dark", sides: 28, rings: [[8.6, -.5, .5, .16, .33, .6], [9.0, -.5, .5, .1, .24, .6], [9.25, -.46, .46, .06, .17, .7]]},
    ],
    wing: [[0, .0, 10, .0, .75], [.5, .56, 9.62, .0, .74], [1.2, 1.35, 9.05, .0, .68], [2.0, 2.24, 8.35, .0, .55], [2.55, 2.86, 7.88, .0, .46], [3.2, 3.58, 8.1, .0, .36], [4.6, 5.15, 8.72, .0, .24], [5.7, 6.38, 9.2, .0, .14], [6.0, 6.72, 9.05, .0, .1], [6.25, 7.0, 7.9, .0, .03]],
    lines: [[[7.35, 2.7], [8.25, 5.6]], [[7.35, 2.7], [7.9, 2.62]], [[7.9, 4.3], [8.55, 4.2]], [[3.6, 1.5], [6.4, 1.5], [6.9, 2.4]]], markings: [{on: "Flying wing", at: [7.0, 3.6], size: .32, faces: [1], shapes: roundel(["#7d4643", 1], ["#8f948b", .68], ["#3f4d63", .36])}, {on: "Flying wing", at: [5.3, 2.3], size: .3, faces: [1], sides: [-1], shapes: text("NEURON", "#aab2b5", .14, .72)}],
    outlets: [{at: [9.3, 0, .15], axis: [1, 0, .1], radius: .35}], wingLight: [7.6, 6.2, 0],
    gear: {legs: [{name: "main gear", mirror: true, top: [5.8, .95, -.35], knee: [5.9, 1.0, -.95], axle: [5.95, 1.12, -1.2], stub: 1.0, radius: .27, width: .17, strut: .06, doors: [[[5.2, 1.25, -.4], [6.7, 1.25, -.35], [6.5, 1.35, -.85], [5.3, 1.35, -.85]]]}, {name: "Nose gear", top: [2.2, 0, -.35], knee: [2.15, 0, -1.0], axle: [2.1, 0, -1.27], radius: .2, width: .14, strut: .05}]},
    brand: {on: "Flying wing", limits: [2.0, 5.6], word: [7.0, 3.4, .13], globe: [5.6, 2.8, .2]},
});
export const S70 = flyer({
    name: "S-70 Okhotnik", length: 14, span: 19, area: 72, seam: "#5b666b",
    body: [[.35, .08, -.03, .03, .08, 1, 1], [1.0, .45, -.24, .03, .28, 1, 1], [1.9, .92, -.52, .04, .62, 1, 1.05], [2.9, 1.35, -.76, .05, 1.0, 1, 1.12], [4.1, 1.8, -.92, .06, 1.32, 1, 1.25], [5.8, 2.2, -.98, .06, 1.46, 1, 1.35], [7.8, 2.3, -.94, .06, 1.4, 1, 1.38], [9.8, 2.05, -.74, .05, 1.1, 1, 1.3], [11.4, 1.5, -.48, .04, .72, 1, 1.15], [12.6, .85, -.25, .02, .36, 1, 1], [13.5, .25, -.05, .0, .08, 1, 1]],
    lofts: [
        {name: "Upper intake", painted: true, sides: 44, rake: .5, fade: 2.0, mouth: {depth: 1.4, lip: .04, wall: "#2c3135"}, rings: [[3.2, -.85, .85, .72, 1.5, .6], [4.0, -.98, .98, .66, 1.72, .7], [5.6, -1.05, 1.05, .6, 1.78, .85], [8.0, -.95, .95, .55, 1.6, 1], [10.5, -.75, .75, .4, 1.2, 1]]},
        {name: "Engine shroud", material: "metal", sides: 42, shades: [[10.6, "#7d8283"], [13.2, "#5b5852"]], rings: [[10.6, -.72, .72, -.32, 1.02, 1], [12.0, -.64, .64, -.28, .94, 1], [13.1, -.52, .52, -.18, .82, 1]]}, {name: "Exhaust opening", material: "dark", sides: 36, rings: [[13.09, -.46, .46, -.12, .76, 1], [13.13, -.46, .46, -.12, .76, 1]]},
    ],
    wing: [[0, .0, 14, .0, 1.15], [.8, .84, 13.3, .0, 1.1], [1.9, 2.0, 12.3, .0, .98], [3.2, 3.4, 11.1, .0, .72], [3.9, 4.12, 10.45, .0, .6], [5.0, 5.3, 10.95, .0, .44], [7.2, 7.62, 11.95, .0, .3], [8.7, 9.2, 12.63, .0, .19], [9.15, 9.7, 12.4, .0, .13], [9.5, 10.1, 11.2, .0, .04]],
    lines: [[[9.8, 4.0], [11.4, 8.6]], [[9.8, 4.0], [10.45, 3.92]], [[10.5, 6.2], [11.4, 6.05]], [[5.4, 2.3], [9.2, 2.3], [9.9, 3.5]]], markings: [{on: "Flying wing", at: [9.4, 5.6], size: .7, faces: [1, -1], shapes: redStar}, {on: "Flying wing", at: [7.2, 3.4], size: .5, faces: [1], shapes: text("071", "#b0282c", .18, .66)}],
    outlets: [{at: [13.2, 0, .32], axis: [1, 0, 0], radius: .44}], wingLight: [10.7, 9.45, 0],
    gear: {legs: [{name: "main gear", mirror: true, top: [8.4, 1.55, -.6], knee: [8.6, 1.65, -1.5], axle: [8.7, 1.9, -2.0], stub: 1.68, radius: .46, width: .3, strut: .1, doors: [[[7.4, 2.1, -.62], [9.7, 2.1, -.5], [9.5, 2.25, -1.4], [7.6, 2.25, -1.4]]]}, {name: "Nose gear", mirror: true, top: [3.2, 0, -.65], knee: [3.1, 0, -1.6], axle: [3.0, .18, -2.14], stub: 0, radius: .32, width: .18, strut: .09}]},
    brand: {on: "Flying wing", limits: [3.0, 8.6], word: [9.9, 5.4, .2], globe: [8.0, 4.4, .3]},
});
