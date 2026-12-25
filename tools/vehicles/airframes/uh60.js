// UH-60M Black Hawk and MH-60R Seahawk, read from a three-view drawing and checked against
// photographs. ../measuredAirframe.js explains the row layouts. The drawing has no published
// scale: it is set from the tailplane span and the wheelbase, and it agrees with the body width.
// The rotor head, the engine cooling ducts and the Seahawk equipment positions are estimates.
const ink = "#1b1e1a", gray = "#5d6467";
const text = (value, hex, weight = .15, squeeze = .7) => [[hex, "text", value, weight, squeeze]];

// A window pane with rounded corners.
function pane(x0, x1, h0, h1, r = .07) {
    const corner = (x, h, from) => [0, 1, 2, 3].map(i => {
        const a = (from + i * 30) * Math.PI / 180;
        return [x + r * Math.cos(a), h + r * Math.sin(a)];
    });
    return [...corner(x1 - r, h1 - r, 0), ...corner(x0 + r, h1 - r, 90), ...corner(x0 + r, h0 + r, 180), ...corner(x1 - r, h0 + r, 270)];
}
const outline = points => [...points, points[0]];

const glazing = [
    // Windshield, eyebrow and chin panes, from the front and side views.
    {on: "front", single: 1, points: [[-.21, .6], [.21, .6], [.21, 1.06], [-.21, 1.06]]},
    {on: "front", points: [[.3, .6], [.98, .46], [.96, .74], [.88, 1.04], [.3, 1.06]]},
    {on: "front", points: [[.34, 1.14], [.84, 1.13], [.78, 1.235], [.68, 1.29], [.34, 1.3]]},
    {points: [[.47, .1], [.52, .27], [.65, .39], [.85, .43], [1.13, .37], [1.12, -.3], [1.05, -.32], [.8, -.23], [.58, -.09]]},
    // Cockpit doors.
    {points: [[1.27, .5], [1.3, .6], [1.75, 1.07], [2.12, 1.07], [2.12, .5]]},
];
const doors = [
    outline([[1.21, -.03], [1.21, .57], [1.71, 1.12], [2.19, 1.13], [2.19, -.03]]),
    outline([[3.7, -.38], [3.7, 1.17], [5.38, 1.17], [5.38, -.38]]), [[5.4, 1.12], [6.5, 1.12]],
];

export const UH60M = {
    name: "UH-60M Black Hawk",
    length: 15.07,
    seamColor: "#34392f",
    body: {
        rings: [
            [0, .02, -.02, -.01, 0, 1, 1], [.006, .13, -.07, -.01, .05, 1, 1], [.022, .28, -.12, -.01, .1, 1, 1], [.05, .4, -.165, -.01, .14, .97, 1], [.15, .62, -.24, -.02, .22, .9, 1], [.3, .79, -.30, -.02, .31, .85, 1],
            [.55, .94, -.365, -.02, .44, .75, 1], [.8, 1.03, -.41, -.02, .565, .65, .92], [.95, 1.06, -.435, -.02, .64, .6, .85], [1.2, 1.09, -.465, -.02, .87, .5, .72],
            [1.45, 1.11, -.49, -.02, 1.11, .45, .62], [1.62, 1.125, -.505, -.02, 1.27, .4, .56], [1.85, 1.14, -.525, -.02, 1.345, .36, .5], [2.1, 1.15, -.54, -.02, 1.37, .35, .47],
            [2.6, 1.17, -.55, -.02, 1.35, .35, .45], [3.5, 1.185, -.52, -.02, 1.33, .35, .45], [5.6, 1.185, -.51, -.02, 1.33, .35, .45], [6.4, 1.13, -.50, 0, 1.33, .4, .5],
            [7.0, .96, -.485, .05, 1.32, .5, .6], [7.5, .71, -.445, .15, 1.3, .65, .75], [7.95, .5, -.39, .3, 1.24, .8, .85], [8.5, .385, -.385, .36, 1.15, .85, .85],
            [10, .31, -.335, .3, .93, .85, .85], [11.1, .265, -.26, .25, .76, .85, .85], [12, .22, -.21, .2, .63, .9, .9], [12.9, .17, -.075, .25, .6, .9, .9],
            [13.4, .12, .01, .2, .35, .95, .95], [13.82, .05, .06, .09, .12, 1, 1],
        ],
        frames: [[7.95], [11.05]],
    },
    lofts: [
        {name: "Transmission fairing", painted: true, sides: 40, rings: [
            [2.15, -.3, .3, 1.2, 1.42, 1], [2.3, -.5, .5, 1.2, 1.52, .9], [2.7, -.68, .68, 1.2, 1.68, .75], [3.5, -.8, .8, 1.2, 1.83, .6], [4.2, -.78, .78, 1.2, 1.9, .5],
            [5.2, -.72, .72, 1.2, 1.93, .5], [6.4, -.68, .68, 1.2, 1.9, .55], [7.1, -.66, .66, 1.15, 1.72, .6], [7.8, -.5, .5, 1, 1.36, .8], [8.6, -.15, .15, 1, 1.17, 1]]},
        {name: "Engine nacelle", mirror: true, painted: true, sides: 36, fade: .5, mouth: {depth: .5, lip: .05}, rings: [
            [3.86, .69, 1.19, 1.32, 1.84, 1], [4.1, .68, 1.23, 1.25, 1.89, .75], [5, .66, 1.25, 1.22, 1.92, .6], [6.1, .66, 1.22, 1.22, 1.91, .6],
            [6.45, .68, 1.18, 1.21, 1.86, .7], [6.85, .72, 1.13, 1.18, 1.72, .9]]},
        {name: "Exhaust duct", mirror: true, material: "exhaust", sides: 28, rings: [
            [6.5, .74, 1.16, 1.22, 1.72, .9], [6.95, .74, 1.17, 1.18, 1.68, .9], [7.2, .76, 1.18, 1.17, 1.63, .9]]},
        {name: "Exhaust opening", mirror: true, material: "dark", sides: 28, rings: [[7.18, .8, 1.14, 1.21, 1.59, .9], [7.206, .8, 1.14, 1.21, 1.59, .9]]},
        {name: "Main gear fairing", mirror: true, painted: true, rings: [
            [1.8, 1.06, 1.16, -.36, -.26, 1], [1.95, 1.0, 1.24, -.45, -.2, 1], [2.25, 1.0, 1.27, -.5, -.2, 1], [2.5, 1.02, 1.2, -.48, -.27, 1], [2.62, 1.06, 1.14, -.42, -.34, 1]]},
        {name: "Tail gearbox fairing", rings: [
            [13.9, -.22, -.02, 2.42, 2.56, 1], [14.0, -.33, .08, 2.28, 2.68, 1], [14.27, -.38, .1, 2.23, 2.73, 1], [14.55, -.33, .07, 2.33, 2.7, 1], [14.72, -.2, 0, 2.45, 2.6, 1]]},
    ],
    windows: [...glazing,
        {points: pane(2.72, 2.97, .33, 1.03)}, {points: pane(3.04, 3.29, .33, 1.03)},
        {points: pane(3.78, 4.44, .33, 1.03)}, {points: pane(4.55, 5.21, .33, 1.03)}],
    panels: [
        {name: "Vertical fin", plane: "side", rows: [
            [.3, 11.9, 13.6, 0, .3], [.62, 12.28, 14.14, 0, .28], [1.17, 12.8, 14.48, 0, .26], [1.2, 12.83, 13.95, 0, .24], [2.4, 13.92, 14.76, 0, .2], [2.7, 14.25, 15.05, 0, .13], [2.74, 14.4, 15.07, 0, .04]]},
        {name: "Stabilator", mirror: true, rows: [[.03, 13.28, 14.28, .5, .14], [.3, 13.3, 14.27, .5, .13], [2.1, 13.5, 14.16, .5, .09], [2.2, 13.6, 14.1, .5, .03]]},
    ],
    rotors: [
        {name: "Main rotor", at: [4.5, 0, 2.46], axis: [-.052, 0, 1], diameter: 16.36, blades: 4, turn: 33, cone: .035, hub: {radius: .3, height: .26, cuff: .17, weights: .62}, mast: {length: .62, radius: .12},
            rows: [[.12, .09, -.09], [.16, .14, -.18], [.2, .16, -.38], [.94, .16, -.38], [.95, .1, -.44], [1, -.12, -.56]]},
        {name: "Tail rotor", at: [14.27, -.47, 2.47], axis: [0, -.944, .33], diameter: 3.35, blades: 4, turn: 30, pitch: 6, twist: -6, hub: {radius: .11, height: .16, cuff: .1},
            rows: [[.16, .05, -.05], [.26, .08, -.17], [1, .08, -.17]]},
    ],
    outlets: [{at: [7.22, .97, 1.4], axis: [1, .25, 0], radius: .17, mirror: true}],
    probes: [
        {name: "Air data probe", from: [1.75, .3, 1.36], to: [1.62, .3, 1.5], radius: .02, tip: .015}, {name: "Air data tube", from: [1.7, .3, 1.5], to: [1.45, .3, 1.5], radius: .014},
        {name: "Wire cutter", from: [3.6, 0, 1.83], to: [3.42, 0, 2.08], radius: .02, tip: .01, mirror: false}, {name: "Step", from: [2.45, 1.1, -.42], to: [2.75, 1.3, -.42], radius: .02},
        {name: "Handhold rail", from: [7.96, .1, 1.3], to: [11.7, .06, .72], radius: .02}, {name: "Radio antenna", from: [14.85, 0, 2.7], to: [14.88, 0, 2.86], radius: .025, mirror: false},
    ],
    gear: {legs: [
        {name: "main gear", mirror: true, top: [3.52, 1.02, -.04], knee: [3.5, 1.2, -.42], axle: [3.47, 1.37, -.73], stub: 1.24, radius: .27, width: .24, strut: .07, braces: [[[2.42, 1.12, -.36], [3.46, 1.22, -.72]]]},
        {name: "Tail gear", top: [11.4, 0, -.24], knee: [11.8, 0, -.62], axle: [12.09, 0, -.81], radius: .19, width: .14, strut: .05, braces: [[[11.95, 0, -.18], [11.86, 0, -.62]]]},
    ]},
    lines: [
        {on: "body", paths: [...doors, [[2.33, 1.16], [3.4, 1.16]], [[2.33, .25], [3.4, .25]], outline([[2.64, .25], [2.64, 1.16], [3.38, 1.16], [3.38, .25]]),
            [[8.0, 1.02], [11.85, .45]], [[4.1, 1.27], [4.1, 1.85]], [[5.4, 1.24], [5.4, 1.9]], [[3.56, 1.36], [3.56, 1.78]], [[2.3, 1.37], [4.1, 1.33]]]},
        {on: "front", single: true, paths: [outline([[-.76, -.12], [.76, -.12], [.78, .38], [0, .46], [-.78, .38]])]},
        {on: "top", paths: [[[3.4, 0], [3.4, .75]], [[5.9, 0], [5.9, .65]]]},
        {on: "Vertical fin", paths: [[[12.55, .6], [14.1, 2.25]]]},
        {on: "Stabilator", paths: [[[13.36, 1.1], [14.2, 1.1]]]},
    ],
    markings: [
        {on: "body", at: [9.55, .28], size: .27, shapes: text("UNITED STATES ARMY", ink)},
        {on: "Vertical fin", at: [13.75, 1.75], size: .17, shapes: text("20546", ink)},
        {on: "body", at: [5.9, .7], size: .2, shapes: text("546", ink)},
    ],
    lights: {wing: [2.25, 1.27, -.34], landing: [1.7, .25, -.52], tail: [15.0, 0, 2.66], upper: [6.9, 0, 1.78], lower: [6.6, 0, -.5], nose: [1.9, 0, -.54]},
    brand: {on: "Stabilator", limits: [.25, 2.05], word: [13.95, 1.2, .13], globe: [13.72, .6, .14]},
};

// The Seahawk has the same body and dynamic parts. It has a sensor nose, a search radar
// under the cockpit, one cabin door, weapon pylons and its tail wheel moved forward.
const starboard = -1, port = 1;
export const MH60R = {
    ...UH60M,
    name: "MH-60R Seahawk",
    seamColor: "#6d7477",
    lofts: [...UH60M.lofts,
        {name: "Search radar fairing", sides: 36, rings: [
            [1.45, -.12, .12, -.6, -.45, 1], [1.5, -.42, .42, -.76, -.42, .6], [1.75, -.72, .72, -.8, -.4, .55], [2.2, -.84, .84, -.8, -.4, .55],
            [2.65, -.72, .72, -.8, -.4, .55], [2.9, -.42, .42, -.76, -.42, .6], [2.95, -.12, .12, -.6, -.45, 1]]},
        {name: "Nose shelf", rings: [[-.32, -.5, .5, -.3, -.2, .6], [-.28, -.78, .78, -.33, -.19, .5], [.1, -.95, .95, -.34, -.18, .5], [.6, -.95, .95, -.34, -.18, .5]]},
        {name: "Nose antenna fairing", mirror: true, rings: [[-.06, .6, .98, -.46, -.08, .5], [0, .55, 1.03, -.5, -.05, .4], [.4, .6, 1.05, -.5, -.05, .4], [.6, .7, 1.03, -.46, -.09, .5]]},
        {name: "Sensor turret mount", rings: [[-.16, -.12, .12, -.24, .0, .8], [-.1, -.15, .15, -.24, .05, .8], [.3, -.16, .16, -.24, .22, .8]]},
        {name: "Side antenna fairing", mirror: true, rings: [[6.0, .9, 1.22, .42, .8, .6], [6.1, .8, 1.38, .4, .84, .5], [6.35, .8, 1.36, .4, .84, .5], [6.8, .6, 1.0, .46, .78, .7]]},
        {name: "Dispenser housing", mirror: true, rings: [[7.75, .3, .5, .14, .46, .6], [7.95, .3, .72, .1, .5, .4], [8.3, .3, .74, .1, .5, .4], [8.36, .3, .7, .12, .48, .4]]},
        {name: "Weapon pylon", mirror: true, rings: [[3.45, 1.1, 1.2, -.32, -.22, 1], [3.75, 1.12, 1.36, -.26, -.04, 1], [4, 1.14, 1.4, -.22, .02, 1], [6, 1.12, 1.38, -.16, .06, 1], [6.35, 1.1, 1.36, -.14, .06, 1], [6.42, 1.16, 1.3, -.1, .02, 1]]},
        {name: "Antenna fairing under the tail", rings: [[9.0, -.1, .1, -.5, -.3, 1], [9.08, -.17, .17, -.58, -.3, 1], [9.4, -.17, .17, -.58, -.3, 1], [9.5, -.1, .1, -.5, -.3, 1]]},
    ],
    turrets: [{name: "Sensor turret", at: [-.2, 0, .02], radius: .2}],
    windows: [...glazing, {single: port, points: pane(3.86, 4.6, .28, .98, .08)}, {single: starboard, points: pane(4.55, 5.2, .3, .95, .08)}],
    gear: {legs: [UH60M.gear.legs[0],
        {name: "Tail gear", top: [8.1, 0, -.35], knee: [8.18, 0, -.55], axle: [8.25, .12, -.79], stub: 0, mirror: true, radius: .21, width: .13, strut: .06}]},
    lines: [
        {on: "body", paths: [doors[0], [[8.0, 1.02], [11.85, .45]], [[4.1, 1.27], [4.1, 1.85]], [[5.4, 1.24], [5.4, 1.9]], [[3.56, 1.36], [3.56, 1.78]], [[2.3, 1.37], [4.1, 1.33]]]},
        ...UH60M.lines.slice(1),
    ],
    stencils: [
        // The cabin door slides on the starboard side only. The port side has closed panels.
        {on: "body", at: [4.5, .4], size: 1, sides: [starboard], shapes: [["#6d7477", "line", .014, [[-.8, -.72], [-.8, .74], [.8, .74], [.8, -.72], [-.8, -.72]]]]},
        {on: "body", at: [4.5, .4], size: 1, sides: [port], shapes: [["#6d7477", "line", .014, [[.24, -.4], [.24, .66], [1.24, .66], [1.24, -.4], [.24, -.4]]],
            ["#6d7477", "line", .014, [[-1.5, -.4], [-1.5, .66], [-.8, .66], [-.8, -.4], [-1.5, -.4]]]]},
    ],
    markings: [
        {on: "body", at: [9.9, .28], size: .34, shapes: text("NAVY", gray, .16)},
        {on: "Vertical fin", at: [13.75, 1.75], size: .3, shapes: text("TA", gray)},
        {on: "body", at: [7.2, .55], size: .2, shapes: [["#b4babc", "rect", -1, -.24, -.47, .24], ["#b4babc", "rect", .47, -.24, 1, .24], ["#b4babc", "circle", .5], [gray, "star", .47]]},
    ],
};

// The Z-20, estimated on the Black Hawk table from photographs: a five-blade rotor, a taller rotor pylon with a rounded rear, a straight tail fin
// joint with a squared root, and its own antenna fairings. The published fuselage length sets the scale.
export const Z20 = {
    ...UH60M, name: "Z-20", seamColor: "#2a302a",
    lofts: [
        {name: "Transmission fairing", painted: true, sides: 44, rings: [
            [2.1, -.3, .3, 1.2, 1.42, 1], [2.3, -.55, .55, 1.2, 1.6, .85], [2.8, -.76, .76, 1.2, 1.84, .7], [3.6, -.86, .86, 1.2, 2.02, .58], [4.6, -.84, .84, 1.2, 2.1, .52], [5.6, -.78, .78, 1.2, 2.08, .55], [6.6, -.68, .68, 1.2, 1.95, .62], [7.4, -.55, .55, 1.1, 1.66, .75], [8.2, -.32, .32, 1.0, 1.32, .9], [8.8, -.12, .12, 1.0, 1.14, 1]]},
        ...UH60M.lofts.slice(1),
        {name: "Satellite antenna", sides: 30, rings: [[8.55, -.2, .2, .95, 1.4, .8], [8.65, -.27, .27, .95, 1.52, .5], [9.05, -.27, .27, .92, 1.52, .5], [9.15, -.2, .2, .9, 1.4, .8]]},
        {name: "Tail root fairing", painted: true, sides: 28, rings: [[10.6, -.2, .2, .5, .84, .8], [11.4, -.24, .24, .4, .9, .6], [12.3, -.2, .2, .4, .95, .7], [12.9, -.12, .12, .5, .9, .9]]},
    ],
    rotors: [{...UH60M.rotors[0], at: [4.5, 0, 2.62], blades: 5, turn: 16, hub: {radius: .32, height: .24, cuff: .17}}, UH60M.rotors[1]],
    markings: [{on: "body", at: [6.6, .7], size: .42, shapes: [["#b0282c", "rect", -1, -.17, 1, .17], ["#c9a94a", "rect", -1, -.05, 1, .05], ["#b0282c", "star", .5], ["#c9a94a", "star", .4]]}, {on: "body", at: [9.3, .45], size: .32, shapes: text("LH962201", "#c9cbc2")}],
};
