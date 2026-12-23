// The cabs of heavy trucks. ../truckBody.js adds the chassis and everything on it, so the length of a table is the
// length of the cab. ../styledCar.js explains the curves.
import {across, gap, plate, stretch} from "./parts.js";

const both = {numbered: true}, wrap = [[-.1, 0, 0], [.4, 0, 0], [.4, 4, 0], [-.1, 4, 0]];
const box = (w0, h0, w1, h1) => [[w0, h0, 0], [w1, h0, 0], [w1, h1, 0], [w0, h1, 0]];
const lamp = (points, extra = {}) => ({name: "Headlamp", ...both, on: "front", points, material: "white", wrap, ...extra});
const indicator = points => ({name: "Front indicator", ...both, on: "front", points, material: "amber", wrap});
const bars = (heights, w, thick, material) => heights.map(h => ({name: "Grille bar", on: "front", single: true, sharp: true, points: [[-w, h], [w, h], [w, h + thick], [-w, h + thick]], material}));
const wheel = {front: 1.38, radius: .5, arch: .575, style: "truck", rim: .58, setback: .035, color: "#b9bfc3"};

export const cabover = {
    name: "Cab-over truck", length: 2.1, width: 2.5, height: 2.95, chassis: {}, tumble: .012,
    top: [[0, .62], [.008, .95], [.02, 1.3], [.04, 1.6], [.07, 1.78], [.11, 1.95], [.2, 2.3], [.28, 2.56], [.36, 2.71], [.5, 2.83], [.75, 2.915], [1.2, 2.95], [1.8, 2.94], [2.0, 2.92], [2.06, 2.87], [2.1, 2.75]],
    edge: [[0, .98, .01], [.02, 1.08, .015], [.07, 1.12, .02], [.2, 1.13, .06], [.36, 1.12, .08], [.6, 1.1, .09], [1.2, 1.095, .08], [1.95, 1.095, .08], [2.1, 1.06, .05]],
    belt: [[0, .66, .01], [.02, 1.2, .012], [.07, 1.62, .015], [.3, 1.7, .015], [1, 1.72, .015], [2.1, 1.72, .015]],
    plan: [[0, 1.02, .64], [.01, 1.075, .7], [.03, 1.115, .8], [.08, 1.165, .9], [.16, 1.205, 1], [.3, 1.235, 1.12], [.5, 1.25, 1.2], [2.0, 1.25, 1.2], [2.1, 1.225, 1.2]],
    low: [[0, .44, .02], [.02, .35, .03], [.08, .3, .04], [.6, .3, .05], [.8, .32, .05], [1.0, .5, .04], [1.4, .9, .03], [1.8, 1.02, .02], [2.1, 1.05, .02]],
    wheel, roof: [.7, 1.7], cabin: [.08, 2.2],
    windows: [
        {on: "front", points: [[0, 1.74], [.6, 1.73], [1.0, 1.71], [1.1, 1.7, 0], [1.09, 2.0], [1.05, 2.48, 0], [.6, 2.56], [0, 2.575]]},
        {on: "side", points: [[.44, 1.58, 0], [.5, 2.0], [.56, 2.4], [.66, 2.53], [.9, 2.56], [1.42, 2.56, 0], [1.44, 1.72, 0], [.9, 1.7]]},
    ],
    details: [
        lamp(box(.86, .72, 1.12, .8)), lamp(box(.72, .7, .84, .8)), indicator(box(.72, .82, 1.13, .845)), {name: "Lamp housing", on: "front", points: [[.68, .87, 0], [1.24, .87, 0], [1.24, .67, 0], [.7, .67, 0]], material: "housing", wrap},
        // The steps in front of the wheel, and the door above it.
        ...[.5, .78].map(h => ({name: "Cab step", on: "side", sharp: true, points: [[.3, h], [.7, h], [.7, h + .05], [.3, h + .05]], material: "alloy"})),
        {name: "Step recess", on: "side", points: [[.26, .44, 0], [.76, .44, 0], [.74, 1.02, 0], [.28, 1.02, 0]], material: "black"},
        gap([[.38, 1.06], [.37, 1.4], [.4, 1.7], [.5, 2.3], [.58, 2.6]]), gap([[1.5, 1.2], [1.51, 1.9], [1.5, 2.62]]), {on: "side", sharp: true, path: [[.58, 2.62], [1.5, 2.63]], width: .007},
        {name: "Wheel arch trim", on: "side", points: [[.76, .44, 0], [.72, .9], [.95, 1.12], [1.38, 1.18], [1.8, 1.13], [2.1, .98, 0], [2.1, .3, 0]], material: "black"},
    ],
    face: [...bars([1.42, 1.29, 1.16, 1.03], .74, .035, "paint"), across("Grille", [[.8, 1.52], [.82, 1.3], [.78, .97]], "black"), across("Lower intake", [[.6, .6], [.56, .44]], "black"), plate(.62, true)],
    interior: {dash: [.45, 1.62], floor: 1.12, driver: .58, wheelTilt: -1.0, seats: [[1.25, 1.42, [.58, -.58]]]},
    mirror: [.36, 2.02, 1.75, 2.3], mirrorMaterial: "black", handles: [[1.36, 1.42]], handleMaterial: "black",
    wipers: [[.085, .9, 1.76, .13, .2, 2.02], [.08, .1, 1.76, .13, -.6, 2.02]], stripe: [[.3, 1.22], [1.4, 1.22], [1.4, 1.4], [.3, 1.4]],
    boxes: [{name: "Sun visor", size: [2.05, .17, .025], at: [.17, 0, 2.63], material: "smokeGlass", single: true, turn: [-.5, 0, 0]}, {name: "Cab air intake", size: [.12, 1.6, .22], at: [2.13, .92, 2.0]}],
};

// A tall cab with a bed behind the seats, for long distances.
export const sleeper = {...stretch(cabover, x => x + .2*Math.max(0, Math.min(1, (x - 1.5)/.4))), name: "Cab-over tractor, high roof", height: 3.75};
sleeper.top = [...cabover.top.filter(([x]) => x < .4), [.44, 2.9], [.56, 3.15], [.74, 3.4], [1.0, 3.58], [1.35, 3.69], [1.8, 3.745], [2.1, 3.75], [2.24, 3.7], [2.3, 3.55]];
sleeper.edge = [[0, .98, .01], [.02, 1.08, .015], [.07, 1.12, .02], [.2, 1.13, .06], [.36, 1.12, .09], [.56, 1.07, .13], [.9, 1.0, .15], [1.4, .97, .14], [2.15, .97, .12], [2.3, .95, .08]];
sleeper.boxes = [{name: "Sun visor", size: [2.05, .17, .025], at: [.17, 0, 2.63], material: "smokeGlass", single: true, turn: [-.5, 0, 0]}, {name: "Roof lamp bar", size: [1.5, .05, .06], at: [.62, 0, 3.27], single: true}];
sleeper.details = [...sleeper.details, {name: "Roof lamp", on: "front", points: box(.3, 3.05, .52, 3.13), material: "white", wrap: [[-.1, 0, 0], [1.2, 0, 0], [1.2, 4, 0], [-.1, 4, 0]]}, gap([[1.62, 1.12], [2.26, 1.12]]), gap([[1.66, 1.2], [1.66, 1.62], [2.2, 1.62], [2.2, 1.2], [1.66, 1.2]])];

// Four doors and two rows of seats, for a fire engine.
export const crewCab = {...stretch(cabover, x => x + 1.35*Math.max(0, Math.min(1, (x - 1.7)/.35))), name: "Fire engine crew cab", chassis: {deflector: false}};
crewCab.windows = [...cabover.windows, {on: "side", points: [[1.98, 1.72, 0], [1.98, 2.56, 0], [2.72, 2.56, 0], [2.72, 1.72, 0]]}, {on: "side", points: [[2.86, 1.72, 0], [2.86, 2.56, 0], [3.28, 2.56, 0], [3.28, 1.72, 0]]}];
crewCab.low = [[0, .44, .02], [.02, .35, .03], [.08, .3, .04], [.6, .3, .05], [.8, .32, .05], [1.9, .36, .05], [2.1, .4, .05], [3.45, .42, .05]];
crewCab.details = [...cabover.details.filter(item => item.name !== "Wheel arch trim"), gap([[1.92, .5], [1.92, 1.6], [1.92, 2.62]]), gap([[2.79, .5], [2.79, 1.6], [2.79, 2.62]]), {on: "side", sharp: true, path: [[1.92, 2.63], [2.79, 2.63]], width: .007},
    ...[.46, .74].map(h => ({name: "Cab step", on: "side", sharp: true, points: [[2.06, h], [2.66, h], [2.66, h + .05], [2.06, h + .05]], material: "alloy"})), {name: "Step recess", on: "side", points: [[2.02, .44, 0], [2.7, .44, 0], [2.7, .98, 0], [2.02, .98, 0]], material: "black"}];
crewCab.cladding = undefined; crewCab.handles = [[1.36, 1.42], [2.68, 1.42]]; crewCab.boxes = cabover.boxes.slice(0, 1);
crewCab.interior = {...cabover.interior, floor: .95, seats: [[1.25, 1.42, [.58, -.58]], [2.9, 1.3, [.78, .26, -.26, -.78], true]]};

// The North American layout: the engine in front of the cab, and a tall sleeper behind it.
export const longHood = {
    name: "Long-hood tractor", length: 4.75, width: 2.5, height: 3.7, chassis: {fairing: true, stacks: true}, split: .6, tumble: .012, sharp: [.13],
    top: [[0, .62], [.02, .72], [.05, .79], [.1, .83], [.125, 1.0], [.16, 1.3], [.21, 1.52], [.32, 1.64], [.7, 1.76], [1.2, 1.88], [1.65, 1.99], [1.8, 2.05], [1.95, 2.22], [2.15, 2.5], [2.33, 2.74], [2.5, 2.92], [2.75, 3.14], [3.05, 3.36], [3.45, 3.56], [3.9, 3.67], [4.4, 3.7], [4.66, 3.68], [4.72, 3.62], [4.75, 3.45]],
    edge: [[0, .95, .01], [.05, 1.0, .02], [.115, .95, .02], [.14, .6, .04], [.3, .62, .07], [.7, .68, .08], [1.2, .78, .09], [1.65, .9, .1], [1.85, .97, .12], [2.15, .965, .14], [2.45, .95, .14], [2.9, .93, .14], [3.5, .92, .13], [4.6, .94, .11], [4.75, .92, .06]],
    belt: [[0, .66, .02], [.05, .76, .03], [.12, .82, .06], [.2, 1.12, .32], [.6, 1.3, .425], [1.1, 1.36, .405], [1.6, 1.36, .29], [1.85, 1.6, .1], [2.2, 1.95, .05], [2.8, 2.0, .04], [4.75, 2.0, .04]],
    plan: [[0, 1.0, .64], [.02, 1.06, .68], [.08, 1.13, .72], [.2, 1.2, .8], [.6, 1.245, .95], [1.6, 1.245, 1.0], [1.95, 1.16, 1.1], [2.3, 1.18, 1.2], [4.6, 1.2, 1.2], [4.75, 1.17, 1.2]],
    low: [[0, .45, .02], [.02, .37, .03], [.08, .33, .05], [.5, .34, .06], [1.7, .5, .06], [2.0, .42, .05], [4.5, .42, .05], [4.75, .46, .05]],
    wheel: {...wheel, front: 1.12, radius: .51, arch: .6}, roof: [3.4, 4.5], cabin: [1.85, 4.8],
    windows: [
        {on: "front", points: [[0, 2.13], [.5, 2.12], [.86, 2.08], [.95, 2.07, 0], [.935, 2.3], [.9, 2.66, 0], [.5, 2.76], [0, 2.785]]},
        {on: "side", points: [[2.0, 1.86, 0], [2.14, 2.2], [2.32, 2.45], [2.5, 2.58], [2.92, 2.62, 0], [2.94, 1.9, 0]]}, {on: "side", points: [[3.5, 2.1, 0], [3.49, 2.5, 0], [3.86, 2.5, 0], [3.86, 2.1, 0]]},
    ],
    details: [
        lamp([[.72, 1.02], [.92, 1.0], [1.06, 1.06], [1.08, 1.2], [.98, 1.24], [.78, 1.18]], {wrap: [[-.1, 0, 0], [.55, 0, 0], [.55, 4, 0], [-.1, 4, 0]]}), indicator(box(.9, .87, 1.1, .92)), {name: "Lamp housing", on: "front", points: [[.68, .98], [.94, .95], [1.1, 1.02], [1.13, 1.22], [1.0, 1.29], [.74, 1.23]], material: "chrome", wrap: [[-.1, 0, 0], [.6, 0, 0], [.6, 4, 0], [-.1, 4, 0]]},
        gap([[1.86, .6], [1.86, 1.2], [1.9, 1.8], [2.1, 2.24]]), gap([[3.02, .62], [3.03, 1.5], [3.02, 2.7]]), {on: "side", sharp: true, path: [[2.46, 2.68], [3.02, 2.7]], width: .007}, gap([[3.42, .9], [3.42, 1.45], [4.35, 1.45], [4.35, .9], [3.42, .9]]),
        {on: "side", sharp: true, path: [[1.98, .86], [4.75, .86]], width: .012}, {on: "side", sharp: true, path: [[3.12, .86], [3.13, 2.9]], width: .01},
        ...[.6, .76].map(h => ({name: "Cab step", on: "side", sharp: true, points: [[2.1, h], [2.95, h], [2.95, h + .06], [2.1, h + .06]], material: "alloy"})),
    ],
    face: [...Array.from({length: 11}, (_, i) => ({name: "Grille bar", on: "front", single: true, sharp: true, points: [[-.46, .92 + i*.056], [.46, .92 + i*.056], [.46, .938 + i*.056], [-.46, .938 + i*.056]], material: "chrome"})), across("Grille", [[.46, 1.53], [.5, 1.2], [.47, .89]], "black"), across("Grille frame", [[.51, 1.58], [.55, 1.2], [.52, .86]], "chrome"),
        plate(.56, true, .16), across("Lower intake", [[.5, .54], [.46, .42]], "black"), across("Bumper", [[1.3, .8], [1.3, .3]], "chrome")],
    interior: {dash: [2.2, 1.95], floor: 1.2, driver: .5, wheelTilt: -.8, seats: [[2.95, 1.62, [.5, -.5]]]},
    mirror: [2.08, 1.98, 1.7, 2.4], mirrorMaterial: "chrome", handles: [[2.9, 1.7]], handleMaterial: "chrome", wipers: [[1.84, .75, 2.12, 1.98, .1, 2.3], [1.82, .02, 2.13, 1.98, -.66, 2.28]], stripe: [[.4, 1.5], [4.7, 1.5], [4.7, 1.66], [.4, 1.66]],
    rods: [...[-.5, -.25, 0, .25, .5].map(w => ({name: "Cab clearance light", from: [2.72, w - .04, 3.115 - .11*w*w], to: [2.72, w + .04, 3.115 - .11*w*w], radius: .024, material: "amber", single: true})), {name: "Hood mirror arm", from: [.75, .98, 1.32], to: [.7, 1.06, 1.68], radius: .014, material: "chrome"}],
    boxes: [{name: "Hood mirror", size: [.2, .2, .05], at: [.7, 1.06, 1.74], material: "chrome", round: .6}],
};
