// Engines that several large aircraft share. Sizes are in the units of the table that asks for them.
import {round} from "./markings.js";

// A turbofan in a pod: x = its intake, w and h = its axis, r = the largest cowl radius, fan = the cowl length.
// With core = 0 the cowl is one long duct and the exhaust is inside its end. Otherwise a hot core stands out by that much.
export function turbofan(tag, {x, w, h, r, fan, core = 0, wall = "#83898c", tip = .9, metal = ["#7b7f80", "#5b5852"], mirror = true}) {
    const at = (rows, name, options) => ({name: `${tag} ${name}`, mirror, sides: 40, rings: round(rows, w, h), ...options});
    const rear = x + fan;
    return [
        at([[x, r * .84], [x + r * .09, r * .92], [x + r * .37, r * .98], [x + fan * .35, r], [x + fan * .65, r * .965], [x + fan * .9, r * (core ? .85 : tip * .92)], [rear, r * (core ? .79 : tip * .82)]], "cowl", {mouth: {depth: r * .66, lip: r * .075, wall}}),
        at([[x + r * .37, .02], [x + r * .46, r * .12], [x + r * .63, r * .235], [x + r * .74, r * .26]], "fan spinner", {material: "hub", sides: 26}),
        ...core ? [
            at([[rear - r * .2, r * .7], [rear + core * .3, r * .59], [rear + core * .7, r * .44], [rear + core, r * .365]], "core cowl", {material: "metal", sides: 34, shades: [[rear - r * .2, metal[0]], [rear + core, metal[1]]]}),
            at([[rear + core * .9, r * .25], [rear + core * 1.12, r * .21], [rear + core * 1.4, r * .06], [rear + core * 1.44, .02]], "core plug", {material: "exhaust", sides: 26}),
        ] : [
            at([[rear - r * .1, r * tip * .8], [rear + r * .16, r * tip * .755], [rear + r * .3, r * tip * .73]], "exhaust nozzle", {material: "metal", sides: 34, shades: [[rear - r * .1, metal[0]], [rear + r * .3, metal[1]]]}),
            at([[rear + r * .29, r * tip * .68], [rear + r * .315, r * tip * .68]], "exhaust opening", {material: "dark", sides: 30}),
            at([[rear + r * .1, r * .24], [rear + r * .4, r * .18], [rear + r * .62, r * .04]], "exhaust cone", {material: "exhaust", sides: 22}),
        ],
    ];
}
// Its pylon: x runs from the front of the pylon at the cowl to its end under the wing. bottom and top are heights.
export const pylon = (tag, {w, x, chord, bottom, top, sweep = 1.6, thickness = .3}) =>
    ({name: `${tag} pylon`, mirror: true, plane: "side", rows: [[bottom, x, x + chord, w, thickness * .8], [(bottom + top) / 2, x + sweep / 2, x + chord + sweep * .6, w, thickness], [top, x + sweep, x + chord + sweep, w, thickness]]});
// A row of cabin windows, seen from the side.
export const cabin = (from, to, pitch, h0, h1, width, skip = []) => {
    const list = [];
    for (let x = from; x <= to; x += pitch) if (!skip.some(([a, b]) => x > a && x < b)) list.push({points: [[x + .03, h0], [x + width - .03, h0], [x + width, h0 + .05], [x + width, h1 - .05], [x + width - .03, h1], [x + .03, h1], [x, h1 - .05], [x, h0 + .05]]});
    return list;
};
