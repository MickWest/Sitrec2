// Pickups and vans. ../styledCar.js explains the curves.
import {across, disc, gap, low, pillar, plan, plate, stretch} from "./parts.js";

const both = {numbered: true}, frontWrap = [[-.1, 0, 0], [.42, 0, 0], [.42, 3, 0], [-.1, 3, 0]];
const lamp = (points, extra = {}) => ({name: "Headlamp", ...both, on: "front", points, material: "white", wrap: frontWrap, ...extra});
const indicator = points => ({name: "Front indicator", ...both, on: "front", points, material: "amber", wrap: frontWrap});
const box = (w0, h0, w1, h1) => [[w0, h0, 0], [w1, h0, 0], [w1, h1, 0], [w0, h1, 0]];
const wipers = (x, h, w, rise) => [[x + .09, w, h + .005, x + .19, .02, h + rise], [x + .05, -.05, h + .01, x + .17, -w - .05, h + rise - .02]];

// -- Pickups ------------------------------------------------------------------
export const pickup = {
    name: "Pickup · crew cab", length: 5.9, width: 2.03, height: 1.93, flare: .025, sharp: [3.72, 5.82],
    top: [[0, .62], [.01, .8], [.03, .98], [.07, 1.08], [.15, 1.13], [.4, 1.175], [.9, 1.215], [1.35, 1.245], [1.48, 1.27], [1.62, 1.35], [1.9, 1.55], [2.15, 1.72], [2.35, 1.82], [2.6, 1.885], [2.9, 1.92], [3.2, 1.93], [3.5, 1.915], [3.6, 1.885], [3.65, 1.75], [3.69, 1.55], [3.72, 1.39], [3.76, 1.355], [4.2, 1.355], [5.0, 1.36], [5.7, 1.365], [5.79, 1.355], [5.805, 1.2], [5.815, .95], [5.825, .8], [5.835, .765], [5.88, .75], [5.9, .66]],
    edge: [[0, .55, .01], [.03, .76, .02], [.15, .83, .035], [.9, .86, .05], [1.45, .86, .07], [1.65, .82, .09], [1.95, .77, .1], [2.2, .735, .09], [2.5, .715, .075], [3.2, .705, .07], [3.56, .70, .07], [3.66, .71, .06], [3.72, .88, .02], [3.8, .945, .012], [5.7, .945, .012], [5.81, .93, .012], [5.84, .91, .012], [5.9, .75, .01]],
    belt: [[0, .66, .02], [.05, .98, .04], [.2, 1.06, .055], [.6, 1.1, .065], [1.4, 1.19, .055], [2.2, 1.22, .045], [3.4, 1.25, .045], [3.7, 1.26, .04], [3.8, 1.3, .035], [5.7, 1.32, .035], [5.82, 1.0, .035], [5.9, .72, .03]],
    plan: plan(5.9, 1.015, [[0, .7], [.3, .8], [.9, .92], [5, .92], [5.9, .75]], .85, 1.35), low: low(5.9, .38, .46, .48),
    wheel: {front: .95, rear: 4.63, radius: .41, arch: .475, style: "five", setback: .03}, roof: [2.35, 3.55], cabin: [1.48, 3.7], bed: {from: 3.84, to: 5.72, half: .82, floor: .82},
    windows: [
        {on: "front", points: [[0, 1.3], [.4, 1.295], [.72, 1.28], [.8, 1.275, 0], [.765, 1.42], [.705, 1.67, 0], [.42, 1.77], [0, 1.8]]}, {on: "rear", points: [[0, 1.82], [.35, 1.815], [.58, 1.79, 0], [.625, 1.62], [.64, 1.47, 0], [.35, 1.46], [0, 1.46]]},
        {on: "side", points: [[1.78, 1.24, 0], [1.98, 1.42], [2.17, 1.6], [2.37, 1.72], [2.62, 1.775, 0], [2.65, 1.26, 0]]}, {on: "side", points: [[2.74, 1.262, 0], [2.71, 1.785, 0], [3.1, 1.795], [3.48, 1.775, 0], [3.54, 1.28, 0]]},
    ],
    details: [
        lamp(box(.66, .89, .9, .97)), indicator(box(.66, .84, .93, .87)), {name: "Lamp housing", on: "front", points: [[.62, 1.02, 0], [.97, 1.0, 0], [.99, .82, 0], [.63, .8, 0]], material: "housing", wrap: frontWrap},
        {name: "Tail lamp", ...both, on: "rear", points: box(.84, .97, .98, 1.27), material: "red", wrap: [[5.68, .5, 0], [6, .5, 0], [6, 1.6, 0], [5.68, 1.6, 0]]},
        {name: "Reversing light", on: "rear", points: box(.84, .9, .98, .965), material: "plate", wrap: [[5.68, .5, 0], [6, .5, 0], [6, 1.6, 0], [5.68, 1.6, 0]]},
        {name: "Panel gap", on: "rear", path: [[.8, 1.32], [.8, .85]], width: .01}, {name: "Tailgate handle", on: "rear", points: box(-.14, 1.17, .14, 1.23), sharp: true, single: true, material: "black"},
        // The corners of the bumper are cut from the side, so that their edges stay straight.
        plate(.62), {name: "Rear bumper", on: "side", sharp: true, points: [[5.42, .56], [6, .56], [6, .8], [5.42, .8]], material: "chrome"}, across("Rear bumper", [[1.02, .8], [1.02, .56]], "chrome", "rear"),
        {name: "Rear bumper trim", on: "side", sharp: true, points: [[5.42, 0], [6, 0], [6, .55], [5.42, .55]], material: "black"}, across("Rear bumper trim", [[1, .55], [.95, .3]], "black", "rear"),
        pillar(2.635, 2.75, 1.25, 1.8), gap([[1.62, .42], [1.6, .7], [1.6, 1.0], [1.66, 1.2]]), gap([[2.69, .4], [2.7, .7], [2.69, 1.26]]), gap([[3.6, .42], [3.6, .8], [3.6, 1.2], [3.585, 1.5]]), {on: "side", sharp: true, path: [[3.775, .36], [3.775, 1.36]], width: .022},
        {on: "side", path: [[.3, 1.02], [1.5, 1.08], [3.6, 1.12]], width: .008}, {name: "Sill trim", on: "side", points: [[1.4, 0], [4.15, 0], [4.15, .43], [1.4, .43]], sharp: true, material: "black"},
    ],
    face: [
        ...[.98, .91, .84].map(h => ({name: "Grille bar", on: "front", single: true, sharp: true, points: [[-.55, h], [.55, h], [.55, h + .028], [-.55, h + .028]], material: "chrome"})),
        across("Grille", [[.56, 1.03], [.57, .8], [.53, .765]], "gloss"), across("Grille frame", [[.61, 1.055], [.62, .79], [.57, .735]], "chrome"),
        across("Lower intake", [[.6, .52], [.56, .43]], "black"), plate(.58, true, .16), {name: "Fog lamp recess", on: "front", points: [[.72, .6], [.88, .62], [.88, .53], [.74, .52]], material: "black"}, across("Bumper", [[1.02, .71], [1.02, .5]], "chrome"),
    ],
    interior: {dash: [1.75, 1.16], floor: .62, seats: [[2.55, .82, [.42, -.42]], [3.35, .82, [.46, -.46], true]]},
    mirror: [1.9, 1.22, 1.35], mirrorMaterial: "black", handles: [[2.55, 1.13], [3.45, 1.15]], exhausts: [[5.75, .62]], exhaustSide: -1, fin: [3.3], wipers: wipers(1.46, 1.285, .65, .12), stripe: [[.4, .72], [5.4, .76], [5.4, .92], [.4, .88]],
    boxes: [{name: "Side step", size: [.14, .05, 2.3], at: [2.7, .95, .4], round: .4}],
};
// One row of seats, two doors and a shorter bed.
const squeeze = x => x <= 2.6 ? x : x <= 3.45 ? 2.6 + (x - 2.6)*.2 : x - .68 + .13*Math.max(0, Math.min(1, (x - 3.9)/.6));
export const pickupSingle = {...stretch(pickup, squeeze), name: "Pickup · regular cab"};
pickupSingle.windows = pickupSingle.windows.slice(0, 3);
pickupSingle.details = pickupSingle.details.filter((item, i) => i !== pickup.details.findIndex(v => v.name === "Pillar cover") && item.path?.[0][0] !== squeeze(3.6));
pickupSingle.interior.seats = [[2.55, .82, [.42, -.42]]];
pickupSingle.handles = [[2.48, 1.13]];
pickupSingle.boxes = [{name: "Side step", size: [.14, .05, 1.2], at: [2.15, .95, .4], round: .4}];
// A longer bed over two pairs of rear wheels.
export const pickupHeavy = {...stretch(pickup, x => x + .75*Math.max(0, Math.min(1, (x - 3.9)/.7))), name: "Pickup · dual rear wheels", flares: [.03, .2]};
pickupHeavy.wheel = {...pickupHeavy.wheel, style: "truck", rim: .62, dual: true, color: "#c2c8cc"};
pickupHeavy.mirror = [1.9, 1.22, 1.5, 1.9];
pickupHeavy.rods = [-.5, -.25, 0, .25, .5].map(w => ({name: "Cab clearance light", from: [2.42, w - .035, 1.862 - .03*Math.abs(w)], to: [2.42, w + .035, 1.862 - .03*Math.abs(w)], radius: .018, material: "amber", single: true}));
export const pickupOffroad = {...pickup, name: "Pickup · off-road", cladding: [.5, .085], flare: .05,
    wheel: {...pickup.wheel, style: "steel", rim: .56, color: "#33373a", arch: .5}, low: low(5.9, .44, .54, .52),
    details: [...pickup.details.map(item => item.name === "Rear bumper" ? {...item, material: "black"} : item)], face: pickup.face.map(item => item.material === "chrome" ? {...item, material: "black"} : item),
    boxes: [{name: "Winch bumper", size: [1.72, .2, .2], at: [-.04, 0, .56], single: true}, {name: "Winch", size: [.5, .15, .16], at: [-.12, 0, .68], single: true, material: "metal"}, {name: "Side step", size: [.1, .07, 2.2], at: [2.75, .98, .42], round: .6}],
    rods: [{name: "Bull bar", from: [-.1, .42, .6], to: [-.02, .42, 1.12], radius: .032}, {name: "Bull bar", from: [-.02, -.42, 1.12], to: [-.02, .42, 1.12], radius: .032, single: true}, {name: "Sport bar", from: [4.02, .84, 1.3], to: [3.98, .72, 1.88], radius: .038}, {name: "Sport bar", from: [3.98, -.72, 1.88], to: [3.98, .72, 1.88], radius: .038, single: true},
        {name: "Sport bar", from: [3.98, .72, 1.88], to: [4.75, .84, 1.36], radius: .032}, {name: "Tow hook", from: [-.12, .55, .5], to: [.05, .55, .5], radius: .022, material: "red"}],
};

// -- Vans ---------------------------------------------------------------------
const vanLamps = [
    lamp([[.62, .93], [.74, .95], [.86, 1.02], [.9, 1.12], [.86, 1.13], [.76, 1.06], [.63, 1.02]]), indicator([[.87, .93], [.93, .97], [.945, 1.1], [.91, 1.06]]),
    {name: "Lamp housing", on: "front", points: [[.58, .9], [.76, .9], [.92, .95], [.97, 1.1], [.95, 1.2], [.88, 1.18], [.74, 1.08], [.58, 1.04]], material: "housing", wrap: [[-.1, .8], [.4, .88], [.62, 1.22], [-.1, 1.3]]},
];
const vanTail = [
    {name: "Tail lamp", ...both, on: "rear", points: box(.9, 1.12, .99, 1.5), material: "red", wrap: [[5.86, .5, 0], [6, .5, 0], [6, 2.6, 0], [5.86, 2.6, 0]]}, {name: "Rear indicator", on: "rear", points: box(.9, .99, .99, 1.11), material: "amber", wrap: [[5.86, .5, 0], [6, .5, 0], [6, 2.6, 0], [5.86, 2.6, 0]]},
    {on: "rear", single: true, sharp: true, path: [[0, .6], [0, 2.5]], width: .014}, {on: "rear", path: [[.86, .6], [.86, 1.6], [.8, 2.4], [.7, 2.5], [0, 2.52]], width: .012}, {name: "Rear door handle", on: "rear", single: true, sharp: true, points: [[.05, 1.25], [.12, 1.25], [.12, 1.45], [.05, 1.45]], material: "black"},
    {...plate(.98), points: [[-.62, .98], [-.12, .98], [-.12, 1.09], [-.62, 1.09]]}, {name: "Rear bumper trim", on: "side", sharp: true, points: [[5.5, 0], [6, 0], [6, .56], [5.5, .56]], material: "black"}, across("Rear bumper trim", [[1.02, .56], [1.02, .2]], "black", "rear"),
];
const van = {
    length: 5.95, width: 2.04, height: 2.65, tumble: .014, sharp: [5.9],
    top: [[0, .62], [.01, .74], [.04, .92], [.1, 1.04], [.25, 1.14], [.5, 1.23], [.72, 1.3], [.82, 1.35], [1.0, 1.51], [1.3, 1.86], [1.55, 2.15], [1.7, 2.31], [1.85, 2.43], [2.1, 2.55], [2.5, 2.62], [3.2, 2.65], [4.5, 2.65], [5.5, 2.635], [5.78, 2.61], [5.86, 2.53], [5.89, 2.3], [5.91, 1.7], [5.925, 1.1], [5.935, .75], [5.945, .62], [5.95, .5]],
    edge: [[0, .4, .005], [.05, .66, .015], [.2, .78, .03], [.5, .85, .05], [.8, .9, .08], [1.0, .9, .12], [1.4, .865, .14], [1.75, .835, .14], [2.1, .82, .12], [3, .825, .1], [5.6, .825, .1], [5.85, .825, .08], [5.92, .84, .05], [5.95, .6, .01]],
    belt: [[0, .64, .02], [.05, .85, .05], [.3, 1.05, .08], [.8, 1.22, .05], [1.4, 1.3, .025], [2.5, 1.35, .025], [5.7, 1.35, .025], [5.9, 1.3, .03], [5.95, .55, .02]],
    plan: plan(5.95, 1.02, [[0, .6], [.4, .75], [1.2, .95], [5.5, 1.0], [5.95, .8]], .55, 1.4), low: low(5.95, .22, .36, .36),
    wheel: {front: 1.0, rear: 4.66, radius: .35, arch: .405, style: "steel", color: "#9aa1a6", setback: .035}, roof: [2.0, 5.6], cabin: [.82, 2.9],
    windows: [
        {on: "front", points: [[0, 1.37], [.45, 1.36], [.8, 1.335], [.885, 1.325, 0], [.855, 1.5], [.785, 2.06, 0], [.45, 2.2], [0, 2.24]]},
        {on: "side", points: [[1.17, 1.34, 0], [1.36, 1.54], [1.58, 1.8], [1.78, 1.98], [2.0, 2.06], [2.33, 2.085, 0], [2.36, 1.36, 0]]},
    ],
    details: [...vanLamps, ...vanTail,
        gap([[1.36, .5], [1.32, .8], [1.3, 1.1], [1.22, 1.3]]), gap([[2.42, .3], [2.44, .8], [2.43, 1.4], [2.39, 2.12]]), {on: "side", path: [[1.34, 1.72], [1.7, 2.06], [2.0, 2.14], [2.39, 2.15]], width: .008}, {name: "Bumper trim", on: "front", points: [[-1.03, .3, 0], [1.03, .3, 0], [1.03, .5, 0], [-1.03, .5, 0]], single: true, material: "black", wrap: [[-.1, 0, 0], [.55, 0, 0], [.55, 1, 0], [-.1, 1, 0]]},
        {name: "Side rub strip", on: "side", sharp: true, points: [[1.46, .5], [4.2, .5], [4.2, .6], [1.46, .6]], material: "black"}, {name: "Side rub strip", on: "side", sharp: true, points: [[5.12, .5], [5.5, .5], [5.5, .6], [5.12, .6]], material: "black"}],
    face: [...[.86, .79, .72].map(h => ({name: "Grille bar", on: "front", single: true, sharp: true, points: [[-.42, h], [.42, h], [.42, h + .018], [-.42, h + .018]], material: "chrome"})), across("Grille", [[.46, .93], [.5, .84], [.42, .68]], "gloss"), {...plate(.54, true)}],
    interior: {dash: [1.5, 1.24], floor: .62, driver: .45, wheelTilt: -.75, seats: [[2.28, .86, [.5, -.5]]]},
    mirror: [1.55, 1.4, 1.35, 1.8], mirrorMaterial: "black", handles: [[2.28, 1.2]], handleMaterial: "black", exhausts: [[5.8, .7]], exhaustSide: 1, wipers: wipers(.78, 1.375, .7, .22), stripe: [[.5, .95], [5.5, .95], [5.5, 1.12], [.5, 1.12]],
};
const slide = [gap([[3.68, .3], [3.7, .8], [3.7, 1.5], [3.66, 2.25]]), {on: "side", sharp: true, path: [[2.45, 2.24], [3.66, 2.25]], width: .008}, {name: "Door rail", on: "side", sharp: true, points: [[3.75, 1.29], [5.55, 1.29], [5.55, 1.32], [3.75, 1.32]], material: "seam"}];
export const panelVan = {...van, name: "Panel van", details: [...van.details, ...slide,
    // The pressed panels in the sides.
    ...[[2.6, 3.56], [3.84, 4.62], [4.74, 5.7]].map(([a, b]) => ({on: "side", path: [[a, 1.5], [a, 2.1], [a + .06, 2.18], [b - .06, 2.18], [b, 2.1], [b, 1.5], [b - .06, 1.42], [a + .06, 1.42], [a, 1.5]], width: .01}))]};
export const minibus = {...van, name: "Minibus", cabin: [.82, 5.88], windows: [...van.windows,
    ...[[2.52, 3.58], [3.78, 4.66], [4.76, 5.68]].map(([a, b]) => ({on: "side", points: [[a, 1.37, 0], [a, 2.13, 0], [b, 2.13, 0], [b, 1.37, 0]]})), {on: "rear", points: [[.05, 2.28], [.4, 2.27], [.74, 2.22, 0], [.8, 1.8], [.82, 1.42, 0], [.4, 1.4], [.05, 1.4]]}],
details: [...van.details, ...slide], interior: {...van.interior, rows: {from: 3.1, to: 5.6, step: .82, at: [.62, .14, -.62], floor: .62}}};
// The front of the van, for a chassis with a separate body.
const cutaway = rows => rows.filter(([x]) => x < 2.44);
export const vanCab = {...van, name: "Van cab & chassis", chassis: {deflector: false}, split: .75, height: 2.6, sharp: [],
    top: [...cutaway(van.top), [2.46, 2.6]], edge: [...cutaway(van.edge), [2.46, .822, .11]], belt: [...cutaway(van.belt), [2.46, 1.35, .025]], plan: [...cutaway(van.plan), [2.46, 1.015, .96]],
    low: [[0, .36, .02], [.01, .3, .03], [.03, .25, .04], [.07, .24, .05], [.4, .23, .055], [1.5, .22, .055], [2.46, .24, .055]], cabin: [.82, 2.5], roof: [1.95, 2.4],
    details: [...vanLamps, ...van.details.slice(vanLamps.length + vanTail.length).filter(item => item.name !== "Side rub strip")], exhausts: undefined, stripe: [[.3, .95], [2.4, .95], [2.4, 1.12], [.3, 1.12]]};
