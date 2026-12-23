// The T-6A Texan II, read from the manufacturer's three-view at 10.16 m of length. ../measuredAirframe.js explains the row layouts.
// The drawing is small: one pixel is 4.5 cm. Its front view gives the published 10.19 m of span and its wheelbase agrees with a
// side-on photograph. Its plan view is 3.6% too wide, so the widths have their own scale. The photograph gave the canopy, the
// seats and the exhaust stacks. On its wheels the real aircraft stands 4 degrees nose up. Here it is level, as in the drawing. Paint and markings are those of US Air Force training aircraft.
const box = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const text = (value, hex, weight = .15, squeeze = .62) => [[hex, "text", value, weight, squeeze]];
const navy = "#16243f", white = "#e8e8e3", red = "#a92a30", ink = "#22262b";
const insignia = [[navy, "rect", -1, -.27, -.45, .27], [white, "rect", -.96, -.2, -.5, .2], [red, "rect", -.94, -.06, -.52, .06], [navy, "rect", .45, -.27, 1, .27], [white, "rect", .5, -.2, .96, .2], [red, "rect", .52, -.06, .94, .06],
    [navy, "circle", .5], [white, "star", .47]];
// The red line between the white and the navy paint.
const stripe = [[.66, -.02], [1.47, 0], [2.14, .036], [3.26, .09], [4.38, .143], [5.49, .2], [6.61, .255], [7.73, .31], [8.84, .36], [9.62, .41]];
// Paint colors mix between the points of the skin. A navy band below the red line covers that soft edge.
const below = drop => stripe.map(([x, h]) => [x, h - drop]);
// A painted area of the wing, as [x, w] corners: one decal for each side and face.
const area = (hex, points, faces = [1, -1]) => [1, -1].flatMap(s => faces.map(face => ({on: "Wing", at: [0, 0], size: 1, sides: [s], faces: [face], shapes: [[hex, "polygon", ...points.map(([x, w]) => [-face*s*w, -x])]]})));

export const T6A = {
    name: "T-6A Texan II", length: 10.16, span: 10.19, area: 16.28,
    base: white, belly: {color: navy, line: [[0, -.1], ...below(.07), [9.72, .43], [10.2, .47]], soft: .01, wings: false},
    seamColor: "#6b7075", glassColor: "#8fa3a8", glassOpacity: .22, bladeColor: "#2c2e30",
    body: {
        rings: [
            [.64, .215, -.21, .005, .225, 1, 1], [.7, .25, -.232, .01, .25, .95, .95], [.8, .3, -.25, .01, .272, .9, .92], [1.03, .37, -.31, 0, .31, .85, .88], [1.34, .43, -.43, -.02, .345, .78, .84], [1.7, .46, -.575, -.04, .4, .72, .82], [2.14, .48, -.618, -.04, .47, .68, .8],
            [2.6, .485, -.622, -.03, .54, .68, .78], [3.3, .487, -.622, 0, .6, .68, .75], [4.2, .488, -.622, .03, .66, .68, .75], [5, .487, -.595, .07, .73, .7, .78], [5.5, .485, -.555, .1, .78, .74, .82], [5.86, .475, -.505, .13, .8, .78, .86], [6.4, .44, -.415, .16, .79, .85, .9],
            [6.83, .395, -.355, .18, .712, .9, .95], [7.5, .33, -.28, .2, .625, .95, 1], [8, .275, -.222, .22, .585, 1, 1], [8.6, .195, -.158, .24, .5, 1, 1], [9.07, .14, -.1, .26, .465, 1, 1], [9.5, .085, .02, .27, .45, 1, 1], [9.8, .04, .11, .26, .38, 1, 1], [9.915, .012, .18, .2, .24, 1, 1],
        ],
        frames: [[1.41, -20, 90], [1.94, -90, 90], [2.62, -90, 60], [6.62, -90, 90], [8.02, -90, 90]],
    },
    canopy: {
        rings: [[2.64, .04, .545, .562, 1], [2.7, .16, .548, .6, 1], [2.81, .255, .55, .7, 1], [3.04, .345, .555, .85, 1], [3.26, .39, .56, .974, .97], [3.48, .41, .57, 1.036, .95], [3.71, .42, .58, 1.108, .95], [3.93, .427, .59, 1.17, .95], [4.15, .43, .605, 1.224, .95],
            [4.38, .43, .62, 1.264, .95], [4.6, .43, .635, 1.282, .95], [4.82, .43, .65, 1.286, .95], [5.27, .425, .685, 1.268, .95], [5.49, .415, .7, 1.237, .95], [5.72, .4, .725, 1.16, .95], [5.86, .388, .74, 1.1, .95]],
        floor: -.1, railWidth: .05, bows: [{base: 3.38, top: 3.27, width: .1}, {base: 4.35, top: 4.5, width: .085}, {base: 5.83, top: 5.79, width: .09}], seats: [[3.86, .12], [5.32, .22]],
        coaming: [[2.8, .18, .3, .6, 1], [2.95, .28, .3, .67, .95], [3.15, .34, .3, .72, .9], [3.32, .35, .3, .74, .9], [3.37, .35, .3, .72, .9]],
        deck: [[5.52, .37, .3, .78, .8], [5.68, .37, .3, .87, .8], [5.84, .35, .3, .93, .8]],
    },
    lofts: [
        {name: "Turtledeck", painted: true, sides: 32, rings: [[5.84, -.388, .388, .5, 1.103, .95], [6.16, -.375, .375, .5, .97, .95], [6.39, -.35, .35, .45, .87, .95], [6.61, -.32, .32, .4, .79, .95], [6.83, -.27, .27, .4, .722, 1], [7.1, -.18, .18, .4, .655, 1]]},
        {name: "Chin intake", painted: true, sides: 40, rake: -.055, fade: .5, mouth: {depth: .5, lip: .018, wall: navy}, rings: [
            [.795, -.2, .2, -.455, -.25, .75], [.87, -.255, .255, -.485, -.22, .72], [1.03, -.325, .325, -.512, -.15, .7], [1.34, -.4, .4, -.545, -.05, .7], [1.7, -.44, .44, -.59, 0, .7], [2.05, -.44, .44, -.61, 0, .72]]},
        // The stacks leave the cowl sideways and turn aft.
        {name: "Exhaust stack", mirror: true, material: "exhaust", sides: 24, rings: [[.84, .2, .3, -.02, .06, 1], [.92, .26, .46, -.05, .1, 1], [1.02, .34, .62, -.062, .115, .95], [1.14, .42, .65, -.065, .115, .9], [1.36, .45, .61, -.06, .1, .9]]},
        {name: "Exhaust opening", mirror: true, material: "dark", sides: 24, rings: [[1.33, .466, .594, -.044, .084, .9], [1.365, .466, .594, -.044, .084, .9]]},
        {name: "Rear instrument panel", material: "dark", sides: 20, rings: [[4.4, -.32, .32, .2, .8, .8], [4.52, -.34, .34, .2, .87, .8], [4.72, -.34, .34, .2, .88, .8], [4.76, -.33, .33, .2, .85, .8]]},
        {name: "Wing center fairing", painted: true, sides: 32, rings: [[2.95, -.3, .3, -.62, -.4, .7], [3.35, -.5, .5, -.66, -.25, .6], [4, -.56, .56, -.685, -.2, .6], [4.7, -.55, .55, -.67, -.2, .6], [5.3, -.45, .45, -.585, -.2, .7], [5.8, -.3, .3, -.51, -.2, .8]]},
    ],
    probes: [
        {name: "Radio antenna", from: [6.14, 0, .97], to: [6.36, 0, 1.2], radius: .035, tip: .015, mirror: false},
        {name: "Pitot tube", from: [3.75, 4.2, -.09], to: [3.3, 4.2, -.13], radius: .014, tip: .01},
    ],
    panels: [
        // A flat center section, then 8 degrees of dihedral.
        {name: "Wing", mirror: true, rows: [[.3, 3.3, 5.18, -.53, .29], [1.28, 3.305, 5.18, -.53, .285], [4.95, 3.585, 4.775, 0, .15]]},
        {name: "Wingtip", mirror: true, material: "radome", rows: [[4.95, 3.585, 4.775, 0, .15], [5.05, 3.6, 4.76, .015, .12], [5.095, 3.68, 4.7, .022, .05]]},
        {name: "Tailplane", mirror: true, material: "radome", rows: [[0, 8.95, 10.16, .31, .11], [.46, 8.95, 10.075, .31, .1], [1.7, 9.215, 9.92, .31, .06], [1.745, 9.28, 9.88, .31, .03]]},
        {name: "Tailplane root strake", mirror: true, material: "radome", sharp: true, rows: [[.15, 7.6, 9.5, .31, .04], [.27, 8.04, 9.5, .31, .04], [.46, 8.95, 9.5, .31, .03]]},
        {name: "Dorsal fin", plane: "side", sharp: true, rows: [[.5, 6.68, 8.6, 0, .1], [.78, 6.7, 8.6, 0, .06], [.97, 8.26, 8.6, 0, .05]]},
        {name: "Vertical fin", plane: "side", rows: [[.36, 8.16, 9.67, 0, .16], [2.054, 8.5, 9.222, 0, .085], [2.11, 8.51, 9.1, 0, .07], [2.144, 8.53, 8.98, 0, .03]]},
        {name: "Ventral fin", plane: "side", sharp: true, rows: [[-.56, 8.04, 8.07, 0, .02], [-.38, 7.96, 8.89, 0, .035], [-.24, 7.9, 9.0, 0, .04], [-.1, 7.85, 9.08, 0, .04]]},
        {name: "Belly antenna", plane: "side", sharp: true, rows: [[-.58, 6.74, 6.84, 0, .015], [-.36, 6.56, 6.74, 0, .03]]},
    ],
    propellers: [{name: "Propeller", at: [.52, 0, 0], direction: -1, blades: 4, turn: 45, diameter: 2.46, hub: {radius: .15, height: .16, cuff: .1}, nosePaint: "strut",
        spinner: [[-.12, .225], [0, .214], [.12, .2], [.26, .172], [.39, .125], [.47, .07], [.52, .004]],
        rows: [[.17, .05, -.05], [.3, .085, -.085], [.5, .1, -.105], [.75, .095, -.105], [.93, .07, -.09], [1, .02, -.05]]}],
    outlets: [{at: [1.38, .53, .02], axis: [1, .25, 0], radius: .075, mirror: true}],
    windows: [
        // The black panel ahead of the windshield.
        {on: "top", material: "dark", points: [[.67, 0], [.67, .15], [1, .24], [1.7, .315], [2.5, .37], [2.78, .375], [2.8, .29], [2.69, .17], [2.63, 0]]},
    ],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [4.4, 1.22, -.6], knee: [4.42, 1.22, -.85], axle: [4.42, 1.28, -1.153], stub: 1.21, radius: .254, width: .12, strut: .045, braces: [[[4.4, .85, -.6], [4.42, 1.2, -.85]]], doors: [[[4.25, 1.31, -.6], [4.58, 1.31, -.6], [4.55, 1.36, -1.0], [4.28, 1.36, -1.0]]]},
        {name: "Nose gear", top: [2.3, 0, -.55], knee: [2.17, 0, -.92], axle: [2.1, 0, -1.204], radius: .203, width: .11, strut: .04, braces: [[[2.75, 0, -.6], [2.2, 0, -.85]]], doors: [[[2.05, .16, -.6], [3.4, .16, -.6], [3.4, .24, -.74], [2.05, .24, -.74]], [[2.05, -.16, -.6], [3.4, -.16, -.6], [3.4, -.24, -.74], [2.05, -.24, -.74]]]},
    ]},
    lines: [
        {on: "body", color: navy, width: .1, paths: [below(.071)]}, {on: "body", color: red, width: .045, paths: [stripe]},
        {on: "body", paths: [[[2.95, .3], [3.3, .31], [3.42, .44], [4.2, .5], [5.4, .6], [5.95, .62]], [[3.42, .44], [3.4, .55]], [[4.36, .5], [4.36, .6]], box(5.67, 6.2, .22, .42), box(6.32, 6.78, .28, .44)]},
        {on: "body", paths: [box(2.3, 2.62, -.42, -.14), box(5.1, 5.6, -.4, .05), [[1.94, -.3], [2.62, -.3]], [[6.62, -.05], [8.02, .1]]]},
        {on: "Wing", width: .014, paths: [[[4.86, 1.32], [4.69, 2.72], [5.02, 2.75]], [[4.65, 2.75], [4.49, 4.88], [4.79, 4.88]]]},
        {on: "Wing", paths: [[[3.93, 1.28], [3.93, 4.9]], [[3.31, 1.28], [5.17, 1.28]], [[3.43, 1.3], [3.7, 4.9]], [[4.95, 2.75], [4.83, 3.9]]]},
        {on: "Tailplane", width: .014, paths: [[[9.61, .15], [9.63, 1.42], [9.49, 1.42], [9.49, 1.72]]]}, {on: "Tailplane", paths: [[[9.05, .5], [9.3, 1.7]]]},
        {on: "Vertical fin", width: .014, paths: [[[8.955, .5], [8.955, 1.93], [8.49, 1.93]]]}, {on: "Vertical fin", paths: [[[8.3, .62], [8.56, 1.9]], [[9.28, .95], [9.28, 1.55], [9.33, 1.55]]]},
    ],
    stencils: [
        // Navy wingtips with a slanted edge, and the dark steps next to the cabin.
        ...area(navy, [[3.61, 4.27], [4.52, 4.95], [3.66, 4.95]]), ...area("#4a4e52", [[3.36, .58], [5.1, .58], [5.1, 1.15], [3.36, 1.15]], [1]),
        ...[[3.95, .29], [5.38, .45]].map(at => ({on: "body", at, size: .085, shapes: [[red, "polygon", [-.6, .55], [.6, .55], [0, -.55]]]})),
    ],
    markings: [
        {on: "body", at: [7.32, .29], size: .33, shapes: insignia}, {on: "body", at: [2.95, -.16], size: .21, shapes: text("US AIR FORCE", white)},
        {on: "Vertical fin", at: [8.72, 1.38], size: .32, shapes: text("RA", ink, .17)}, {on: "Vertical fin", at: [8.7, 1.06], size: .12, shapes: text("95003", ink, .15)},
        {on: "Wing", at: [4.12, 3.75], size: .5, sides: [1], shapes: insignia}, {on: "Wing", at: [4.12, 3.6], size: .5, sides: [-1], shapes: text("USAF", navy)},
    ],
    lights: {wing: [3.72, 5.07, .02], landing: [3.4, 2.2, -.4], tail: [9.93, 0, .2], upper: [6.9, 0, .74], lower: [5.4, 0, -.6], nose: [2.12, 0, -.8]},
    brand: {on: "Wing", limits: [1.4, 4.7], word: [4.4, 3.2, .22], globe: [3.85, 2.2, .3]},
};
