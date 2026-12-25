// The Yasin, measured on a side photograph of an early aircraft. ../measuredAirframe.js explains the row layouts. x starts at the tip of the nose probe,
// which the published length includes. The widths and the wing plan are estimates from photographs at other angles and the published span.
import {box, iranFlag, iranRoundel, round, text} from "./markings.js";

export const YASIN = {
    name: "Yasin", length: 12.3, span: 10.4, area: 24, base: "#55735a", camo: [{color: "#86905a", size: 4.4, seed: 3.1, level: .95, soft: .07}], seamColor: "#2f4a33", glassColor: "#5a6a70", glassOpacity: .32,
    body: {
        open: true,
        rings: [
            [.52, .02, -.03, .01, .05, 1, 1], [.6, .06, -.06, .01, .08, 1, 1], [.9, .15, -.13, .02, .17, 1, 1], [1.17, .22, -.17, .03, .23, 1, 1], [1.7, .34, -.27, .05, .37, .95, 1], [2.1, .4, -.33, .07, .48, .88, .98], [2.55, .45, -.385, .09, .55, .8, .95], [3.4, .49, -.46, .12, .56, .72, .9], [4.4, .52, -.54, .14, .6, .66, .9],
            [5.3, .55, -.6, .14, .72, .62, .95], [5.92, .57, -.65, .14, 1.13, .62, 1.15], [6.55, .56, -.7, .12, .84, .64, 1.0], [7.7, .53, -.79, .06, .71, .68, .95], [8.8, .47, -.88, -.05, .6, .72, .95], [9.7, .4, -.88, -.12, .5, .76, .95], [10.6, .31, -.85, -.18, .4, .82, 1], [11.4, .2, -.81, -.22, .3, .9, 1], [11.75, .1, -.78, -.24, .24, .95, 1]],
        splits: [{at: 1.12, before: ["Radome", "radome"]}], frames: [[1.12], [2.45], [4.62, -90, 40], [6.9, 20, 90], [9.3]],
    },
    canopy: {
        rings: [[2.5, .1, .5, .55, 1], [2.75, .28, .5, .72, .97], [3.15, .38, .51, .93, .95], [3.6, .43, .53, 1.12, .93], [4.2, .45, .57, 1.28, .92], [4.8, .45, .64, 1.33, .92], [5.3, .43, .72, 1.3, .93], [5.7, .36, .83, 1.21, .96], [5.9, .26, .95, 1.15, 1]],
        floor: -.05, railWidth: .055, bows: [{base: 3.35, top: 3.15, width: .07}, {base: 4.6, top: 4.6, width: .1}], seats: [[3.85, .15], [5.0, .24]], hud: [3.05, .66],
        coaming: [[2.7, .22, .2, .58, .8], [3.0, .32, .2, .64, .7], [3.3, .36, .2, .65, .7]], deck: [[4.2, .37, .2, .66, .7], [4.55, .37, .2, .74, .7], [5.35, .33, .4, .92, .8], [5.75, .25, .6, 1.02, .9]],
    },
    lofts: [
        {name: "Engine nacelle", mirror: true, painted: true, sides: 48, fade: .4, mouth: {depth: .8, lip: .045}, rings: [[4.68, .52, 1.08, -.42, .4, .95], [4.85, .46, 1.2, -.58, .56, .92], [5.4, .4, 1.3, -.68, .64, .9], [6.6, .38, 1.3, -.74, .62, .9], [7.8, .38, 1.2, -.78, .48, .92], [8.8, .4, 1.05, -.78, .26, .95], [9.25, .42, .96, -.72, .1, .98]]},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 32, rings: round([[9.15, .32], [9.75, .24]], .7, -.36)}, {name: "Exhaust opening", mirror: true, material: "dark", sides: 28, rings: round([[9.74, .205], [9.765, .205]], .69, -.36)},
    ],
    probes: [{name: "Nose probe", from: [.6, 0, .01], to: [.001, 0, .01], radius: .022, tip: .01, mirror: false}, {name: "Nose antenna", from: [1.35, 0, .27], to: [1.35, 0, .36], radius: .02, mirror: false}, {name: "Nose sensor", from: [1.25, 0, -.16], to: [1.3, 0, -.33], radius: .05, mirror: false}, {name: "Spine antenna", from: [7.65, 0, .7], to: [7.65, 0, .84], radius: .07, mirror: false}],
    panels: [
        {name: "Wing", mirror: true, rows: [[.5, 4.95, 7.85, .3, .34], [1.15, 5.15, 7.82, .27, .32], [3.0, 5.72, 7.72, .19, .22], [4.95, 6.35, 7.62, .1, .12], [5.12, 6.5, 7.6, .095, .09], [5.2, 6.85, 7.52, .09, .04]]},
        {name: "Tailplane", mirror: true, rows: [[.03, 9.8, 11.3, .3, .13], [.2, 9.87, 11.35, .37, .13], [.4, 10.0, 11.35, .37, .12], [2.1, 10.75, 11.45, .32, .07], [2.2, 10.9, 11.44, .32, .03]]},
        {name: "Vertical fin", plane: "side", rows: [[-.8, 10.6, 11.9, 0, .16], [.2, 9.4, 12.02, 0, .18], [.5, 9.7, 12.06, 0, .17], [1.95, 11.2, 12.25, 0, .09], [2.12, 11.4, 12.28, 0, .06], [2.15, 11.55, 12.3, 0, .03]]},
    ],
    outlets: [{at: [9.8, .69, -.36], axis: [1, 0, 0], radius: .19, mirror: true}],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [6.4, 1.0, -.65], knee: [6.55, 1.15, -1.1], axle: [6.62, 1.32, -1.5], stub: 1.2, radius: .27, width: .17, strut: .05, braces: [[[7.3, .9, -.7], [6.62, 1.1, -1.05]]]},
        {name: "Nose gear", top: [2.6, 0, -.36], knee: [2.5, 0, -1.0], axle: [2.44, 0, -1.56], radius: .21, width: .14, strut: .045, braces: [[[3.2, 0, -.42], [2.54, 0, -.95]]]},
    ]},
    lines: [
        {on: "body", paths: [box(1.25, 2.4, -.18, .3), [[2.45, -.05], [4.6, -.1]], [[6.9, .2], [6.9, .75]], [[7.7, .4], [9.6, .3]], box(9.35, 11.3, -.75, .05)]},
        {on: "Wing", width: .014, paths: [[[7.05, 1.3], [7.05, 3.1], [7.7, 3.12]], [[7.05, 3.15], [7.15, 4.95]]]}, {on: "Wing", paths: [[[5.9, 1.3], [6.7, 4.95]], [[5.75, 2.9], [7.05, 2.9]]]},
        {on: "Tailplane", paths: [[[10.9, .45], [11.15, 2.05]]]}, {on: "Vertical fin", width: .014, paths: [[[11.35, -.7], [11.75, 1.55], [12.2, 1.55]]]},
    ],
    markings: [{on: "body", at: [5.55, .3], size: .17, shapes: iranRoundel}, {on: "Wing", at: [6.75, 3.7], size: .3, faces: [1, -1], shapes: iranRoundel}, {on: "Vertical fin", at: [11.45, 1.75], size: .2, shapes: iranFlag}, {on: "Vertical fin", at: [11.05, .95], size: .2, shapes: text("A98", "#dfe2dc", .16, .66)}],
    lights: {wing: [7.0, 5.21, .09], landing: [2.4, .1, -.42], tail: [12.2, 0, 1.0], upper: [6.9, 0, .8], lower: [5.4, 0, -.63], nose: [2.0, 0, -.35]},
    brand: {on: "Wing", limits: [1.4, 4.9], word: [7.4, 2.3, .15], globe: [6.4, 1.8, .22]},
};
