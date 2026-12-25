// Parts that more than one family of civil helicopters uses. ../measuredAirframe.js explains the row layouts.
import {round} from "./markings.js";

export const loop = points => [...points, points[0]];
// Landing skids: the runners from x0 to x1 at w, h, and cross tubes at each leg that bow out from the hull at foot [w, h]. With bow: 0 the legs are straight.
export const skids = (x0, x1, w, h, legs, foot, {radius = .045, curl = .32, rise = .17, material = "hub", bow = .9} = {}) => ({legs: [], tubes: [
    {name: "Landing skid", radius, material, points: [[x0 - curl, w, h + rise], [x0 - curl * .45, w, h + rise * .35], [x0, w, h], [x1, w, h]]},
    ...legs.map((x, i) => {
        const [near, far] = Array.isArray(x) ? x : [x, x], out = w - foot[0];
        if (!bow) return {name: `Skid leg ${i + 1}`, radius: radius * 1.1, material, points: [[near, foot[0] - .1, foot[1] + .05], [far, w, h]]};
        return {name: `Skid leg ${i + 1}`, radius: radius * 1.1, material, points: [[near, foot[0] - .12, foot[1] + .04], [near, foot[0] + out * .5, foot[1] - .05 * bow], [near + (far - near) * .6, foot[0] + out * bow, foot[1] - (foot[1] - h) * .5], [far, w, h]]};
    })]});
// Rotor heads of the light and medium types. rows give the blade chord: see "Blade rows" in ../measuredAirframe.js.
export const mainRotor = (at, diameter, blades, chord, more = {}) => ({name: "Main rotor", at, axis: [-.05, 0, 1], diameter, blades, turn: 24, cone: .025, hub: {radius: .15, height: .16, cuff: .13}, mast: {length: .5, radius: .06},
    rows: [[.08, chord * .22, -chord * .22], [.17, chord * .28, -chord * .45], [.21, chord * .3, -chord * .7], [.97, chord * .3, -chord * .7], [1, chord * .1, -chord * .7]], ...more});
export const tailRotor = (at, side, diameter, blades, chord, more = {}) => ({name: "Tail rotor", at, axis: [0, side, 0], diameter, blades, turn: 32, pitch: 7, twist: -4, hub: {radius: .07, height: .1, cuff: .05}, rows: [[.16, chord * .25, -chord * .25], [.26, chord * .35, -chord * .65], [1, chord * .35, -chord * .65]], ...more});
export const fan = (at, diameter, blades = 10, chord = .1) => ({name: "Tail rotor", at, axis: [0, 1, 0], diameter, blades, turn: 5, pitch: 20, twist: -9, hub: {radius: diameter * .14, height: .14, cuff: .04}, rows: [[.28, chord * .3, -chord * .3], [.4, chord * .4, -chord * .6], [1, chord * .4, -chord * .6]]});
export const cap = (x, h, radius, height = .1) => ({name: "Rotor head cover", from: [x, 0, h], to: [x, 0, h + height], radius, tip: radius * .55, material: "hub", mirror: false});
// A jet pipe with a dark opening. The rows run along x.
export const pipe = (x0, x1, r, w, h, mirror = true) => [
    {name: "Exhaust duct", mirror, material: "exhaust", sides: 24, rings: round([[x0, r * .9], [x1 - .05, r], [x1, r * .97]], w, h)},
    {name: "Exhaust opening", mirror, material: "dark", sides: 24, rings: round([[x1 - .02, r * .86], [x1 + .008, r * .86]], w, h)}];
// A band of the accent color between a lower and an upper line, both from front to rear.
export const band = (lower, upper) => ({points: [...lower, ...[...upper].reverse()], material: "radome", lift: .006});
export const wheels = (nose, main, r = [.2, .24]) => ({legs: [
    {name: "main gear", mirror: true, top: [main[0] - .1, main[1] - .25, main[2] + .55], knee: [main[0], main[1] - .12, main[2] + .22], axle: main, stub: main[1] - .12, radius: r[1], width: .16, strut: .05},
    {name: "Nose gear", mirror: true, top: [nose[0], 0, nose[2] + .5], knee: [nose[0], 0, nose[2] + .2], axle: [nose[0], .13, nose[2]], stub: 0, radius: r[0], width: .12, strut: .045}]});
