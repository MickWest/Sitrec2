// The Su-27 family: Su-27, Su-30, Su-33, Su-35, J-11, J-15 and J-16.
// ../measuredAirframe.js explains the row layouts. Body, wing, intakes, tail and wheels come from a
// three-view line drawing of the Su-30, and the single-seat canopy and spine from one of the Su-27.
// The rows are in drawing units, about 2% smaller than meters: length and span set the scale.
// x starts at the radome tip, so the nose probe is not in the length, as in the published figure.
// Canard, IRST and taller-fin sizes are estimates from photographs.
// The Su-34 has the same wing, engines and tail behind a wider hull with a side-by-side cockpit,
// read from a small three-view line drawing. Its wheels and paint come from photographs.
const star = [["#d8dcd8", "star", .5], ["#b0282c", "star", .43]];
const chinese = [["#b0282c", "rect", -1, -.17, 1, .17], ["#c9a94a", "rect", -1, -.05, 1, .05], ["#b0282c", "star", .5], ["#c9a94a", "star", .4]];
const dimStar = tone => [[tone, "star", .5]];
const number = (value, hex) => [[hex, "text", value, .16, .72]];
const box = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

// The two canopies, and the spine behind each of them.
const twoSeats = {
    top: [[3.3, 1.12], [4, 1.17], [4.6, 1.25], [5.35, 1.41], [6, 1.56], [6.8, 1.75], [7.4, 1.87], [8.17, 1.98], [8.76, 1.83], [9.6, 1.59], [11, 1.34], [12.45, 1.12], [13.5, .95]],
    rings: [[3.32, .06, 1.1, 1.14, 1], [3.4, .2, 1.1, 1.2, 1], [3.6, .32, 1.1, 1.33, .97], [3.9, .4, 1.1, 1.5, .95], [4.35, .44, 1.13, 1.73, .93], [5, .45, 1.25, 2.0, .92], [5.5, .45, 1.38, 2.13, .92], [6, .45, 1.5, 2.2, .92],
        [6.5, .45, 1.62, 2.245, .92], [7, .44, 1.74, 2.255, .92], [7.4, .405, 1.83, 2.2, .92]],
    spine: [[7.4, -.405, .405, 1.2, 2.19, .92], [7.7, -.37, .37, 1.2, 2.135, .92], [8.17, -.32, .32, 1.1, 2.01, .95], [8.76, -.28, .28, 1.0, 1.855, .95], [9.6, -.26, .26, .9, 1.62, .9], [11, -.25, .25, .7, 1.37, .9],
        [12.45, -.22, .22, .6, 1.15, .95], [13.5, -.12, .12, .6, .97, 1]],
    bows: [{base: 4.6, top: 4.35, width: .07}, {base: 6.1, top: 5.92, width: .06}, {base: 7.32, top: 7.36, width: .06}],
    seats: [[5.35, .98], [6.72, 1.28]], hud: [4.6, 1.42],
    coaming: [[3.55, .2, .8, 1.13, 1], [3.8, .3, .8, 1.22, 1], [4.2, .35, .8, 1.36, .95], [4.55, .36, .8, 1.4, .9], [4.66, .36, .8, 1.38, .9]],
    deck: [[6.98, .37, 1.1, 1.86, .8], [7.2, .37, 1.1, 1.93, .8], [7.4, .36, 1.1, 1.95, .8]],
    sill: [[3.55, 1.1], [4.6, 1.18], [7.2, 1.79], [8.0, 1.96]],
};
const oneSeat = {
    top: [[3.3, 1.06], [4, 1.1], [4.6, 1.13], [5.35, 1.19], [6, 1.27], [6.8, 1.42], [7.4, 1.6], [8.17, 1.6], [8.76, 1.53], [9.6, 1.4], [11, 1.2], [12.45, 1.03], [13.5, .92]],
    rings: [[3.92, .06, 1.02, 1.09, 1], [4.0, .2, 1.03, 1.15, 1], [4.2, .32, 1.04, 1.3, .97], [4.5, .4, 1.06, 1.5, .95], [4.9, .44, 1.09, 1.72, .93], [5.4, .45, 1.15, 1.89, .92], [6.0, .45, 1.23, 1.965, .92], [6.4, .44, 1.3, 1.955, .92],
        [6.8, .41, 1.38, 1.9, .92], [7.15, .37, 1.46, 1.83, .92]],
    spine: [[7.15, -.37, .37, .9, 1.82, .92], [7.6, -.33, .33, .9, 1.72, .92], [8.17, -.3, .3, .9, 1.63, .95], [8.76, -.27, .27, .8, 1.55, .95], [9.6, -.25, .25, .7, 1.42, .9], [11, -.23, .23, .6, 1.22, .9],
        [12.45, -.2, .2, .6, 1.05, .95], [13.5, -.12, .12, .6, .94, 1]],
    bows: [{base: 5.0, top: 4.72, width: .07}, {base: 7.05, top: 7.1, width: .07}],
    seats: [[5.95, .83]], hud: [5.0, 1.36],
    coaming: [[4.12, .2, .8, 1.07, 1], [4.35, .3, .8, 1.17, 1], [4.7, .35, .8, 1.3, .95], [5.05, .36, .8, 1.33, .9], [5.15, .36, .8, 1.31, .9]],
    deck: [[6.3, .36, .9, 1.42, .8], [6.7, .36, .9, 1.52, .8], [7.13, .34, .9, 1.58, .8]],
    sill: [[4.1, 1.03], [5.0, 1.09], [7.05, 1.43], [7.4, 1.52]],
};

function flanker({name, seats = 1, canards = false, tallFins = false, probe = true, refuel = false, sensor = -.27, base, camo, belly, radome = 2.72, markings, wingMark, tail = 21.48}) {
    const cockpit = seats === 2 ? twoSeats : oneSeat;
    const topAt = x => {
        const rows = cockpit.top, i = Math.max(1, rows.findIndex(r => r[0] >= x)), [a, b] = [rows[i - 1], rows[i]];
        return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    };
    const fin = tallFins
        ? [[.4, 14.05, 17.7, 2.12, .16], [.82, 14.25, 17.72, 2.12, .15], [4.15, 17.05, 17.97, 2.12, .07], [4.6, 17.35, 18.0, 2.12, .05], [4.64, 17.42, 17.98, 2.12, .03]]
        : [[.4, 14.05, 17.7, 2.12, .16], [.82, 14.25, 17.72, 2.12, .15], [4.02, 16.95, 17.96, 2.12, .07], [4.18, 17.05, 17.5, 2.12, .055], [4.29, 17.13, 17.2, 2.12, .03]];
    return {
        name, length: tail, span: 14.36, area: 59.2,
        base, camo, belly: {color: belly, line: [[0, .02], [2.7, .12], [6, .3], [8.6, .34], [9.4, .2], [12, .06], [17, .02], [18.5, .1], [21.5, .3]], soft: .07},
        seamColor: "#4a5a66", glassColor: "#26343a", glassOpacity: .5,
        body: {
            rings: [
                [0, .012, -.012, 0, .012, 1, 1], [.1, .08, -.055, .01, .1, 1, 1], [.36, .18, -.125, .045, .26, 1, 1], [.74, .3, -.185, .095, .43, 1, 1], [1.02, .385, -.225, .14, .54, 1, 1], [1.5, .5, -.265, .21, .7, 1, 1],
                [2.15, .58, -.278, .31, .875, 1, 1], [2.7, .62, -.235, .38, seats === 2 ? 1.0 : .97, 1, 1], [3.3, .64, -.18, .43, topAt(3.3), 1, .97], [4, .67, -.12, .47, topAt(4), 1, .9], [4.6, .7, -.07, .5, topAt(4.6), 1, .86],
                [5.35, .74, .0, .54, topAt(5.35), 1, .85], [6, .79, .06, .57, topAt(6), 1, .87], [6.8, .88, .12, .59, topAt(6.8), 1, .95], [7.4, .97, .17, .6, topAt(7.4), 1, 1.25], [8.17, 1.1, .22, .6, topAt(8.17), 1, 1.55],
                [8.76, 1.22, .24, .6, topAt(8.76), 1, 1.7], [9.6, 1.38, .25, .6, topAt(9.6), 1, 1.75], [11, 1.5, .18, .56, topAt(11), 1, 1.7], [12.45, 1.52, .1, .52, topAt(12.45), 1, 1.65], [13.5, 1.42, .05, .48, topAt(13.5), 1, 1.5],
                [14.4, 1.15, .05, .45, .84, 1, 1.3], [15.4, .85, .06, .43, .8, .9, 1.1], [16.5, .62, .08, .42, .82, .75, 1], [17.8, .55, .12, .43, .86, .7, .95], [18.56, .52, .16, .44, .81, .7, .9], [19.55, .46, .15, .46, .79, .75, .95],
                [20.2, .4, .17, .46, .74, .85, 1], [tail - .61, .27, .24, .44, .62, .95, 1], [tail - .28, .14, .32, .43, .53, 1, 1], [tail, .012, .42, .43, .44, 1, 1],
            ],
            splits: [{at: radome, before: ["Radome", "radome"]}],
            frames: [[radome], [2.95], [5.35, -80, 60], [8.76, 0, 60], [12.05, 20, 90], [14.9, 60, 90]],
        },
        canopy: {rings: cockpit.rings, floor: .35, railWidth: .05, bows: cockpit.bows, seats: cockpit.seats, coaming: cockpit.coaming, deck: cockpit.deck, hud: cockpit.hud},
        lofts: [
            {name: "Dorsal spine", painted: true, rings: cockpit.spine},
            // The intake is a box that leans in at the bottom, traced from the front view. Its upper lip is 1.5 m ahead.
            {name: "Intake fairing", mirror: true, painted: true, sides: 56, rake: -.75, fade: 2.6, mouth: {depth: 1.8, lip: .035},
                profile: [[1, .22], [.97, .34], [.85, .75], [.79, .97], [.77, 1], [.6, .985], [.3, .945], [.03, .91], [0, .88], [.03, .7], [.1, .2], [.125, .04], [.18, 0], [.4, .03], [.7, .08], [.94, .125], [.985, .16]],
                rings: [
                    [9.35, .56, 1.6, -.775, .27, .4, 1], [9.8, .56, 1.6, -.77, .3, .4, 1], [10.6, .55, 1.6, -.755, .36, .4, 1], [11.6, .55, 1.62, -.735, .42, .4, 1], [12.5, .55, 1.66, -.69, .5, .45, .75], [13.5, .55, 1.72, -.6, .6, .5, .4],
                    [14.5, .56, 1.78, -.56, .7, .6, .15], [15.5, .57, 1.8, -.53, .78, .7, 0], [16.8, .58, 1.8, -.5, .82, .85, 0], [17.35, .58, 1.785, -.485, .83, .95, 0], [17.7, .58, 1.77, -.465, .83, 1, 0]]},
            {name: "Engine bay skin", mirror: true, material: "metal", sides: 40, shades: [[17.3, "#8b8f8e"], [17.8, "#767876"], [18.2, "#5e5d59"], [18.45, "#4a4744"]], rings: [
                [17.3, .57, 1.795, -.49, .838, .95], [17.7, .573, 1.782, -.47, .836, 1], [18.1, .575, 1.77, -.435, .825, 1], [18.45, .575, 1.76, -.4, .805, 1]]},
            {name: "Boundary layer diverter", mirror: true, material: "dark", rings: [[8.9, .75, 1.1, .2, .36, .8], [9.6, .65, 1.4, .2, .4, .8], [10.6, .6, 1.45, .2, .42, .8]]},
            {name: "Tail shelf", mirror: true, painted: true, sides: 20, rings: [
                [13.4, 1.5, 2.06, .42, .62, .6], [14.2, 1.5, 2.17, .3, .7, .6], [15.4, 1.5, 2.21, .14, .67, .6], [16.6, 1.5, 2.2, .04, .64, .6], [17.6, 1.5, 2.17, .02, .6, .6], [18.2, 1.5, 2.13, .03, .42, .6], [18.9, 1.55, 2.08, .05, .24, .7], [19.45, 1.7, 2.02, .08, .16, .9]]},
            {name: "Wingtip rail", mirror: true, sides: 12, rings: [[13.35, 7.08, 7.13, .5, .56, 1], [13.6, 7.03, 7.17, .46, .6, .7], [15.0, 7.03, 7.18, .45, .61, .6], [16.7, 7.03, 7.18, .45, .61, .6], [16.86, 7.05, 7.16, .47, .59, .7]]},
            // On the centerline of the first version, and to starboard of it on the later ones.
            {name: "Infrared search sensor housing", rings: [[3.2, .09, 1.0, 1.12], [3.28, .16, .96, 1.27], [3.45, .18, .96, 1.33], [3.7, .15, .96, 1.31], [3.95, .06, 1.0, 1.2]]
                .map(([x, r, low, high]) => [x, sensor - r, sensor + r, low, high - (seats === 2 ? 0 : .06), 1])},
            {name: "Gun fairing", rings: [[4.3, -.78, -.6, .78, .9, 1], [4.6, -.82, -.55, .72, .98, 1], [5.6, -.9, -.55, .72, .98, 1], [6.2, -.92, -.65, .78, .92, 1]]},
        ],
        probes: [
            ...probe ? [{name: "Nose probe", from: [.05, 0, 0], to: [-.86, 0, -.03], radius: .035, tip: .012, mirror: false}] : [],
            {name: "Air data probe", from: [3.05, .6, .3], to: [2.9, .78, .3], radius: .02, tip: .012}, {name: "Air data tube", from: [2.95, .78, .3], to: [2.6, .78, .3], radius: .014},
            {name: "Radio antenna", from: [8.6, 0, 1.85 - (seats === 2 ? 0 : .3)], to: [8.88, 0, 2.15 - (seats === 2 ? 0 : .3)], radius: .025, mirror: false},
            ...refuel ? [{name: "Refueling probe fairing", from: [3.4, .42, 1.08], to: [4.6, .5, 1.12], radius: .07, tip: .06, mirror: false}] : [],
        ],
        panels: [
            {name: "Wing", mirror: true, under: belly, rows: [[.9, 9.35, 15.2, .58, .3], [1.97, 10.33, 15.5, .58, .27], [2.23, 10.57, 15.56, .58, .26], [7.05, 14.9, 16.85, .53, .09], [7.1, 14.95, 16.86, .53, .08]]},
            {name: "Root extension", mirror: true, material: "body", under: belly, sharp: true, step: .25, rows: [
                [.5, 3.4, 12, .38, .04], [.67, 3.85, 12, .4, .07], [.76, 4.5, 12, .42, .09], [.87, 5.35, 12, .44, .11], [1.0, 6.2, 12, .46, .14], [1.11, 6.94, 12, .48, .17], [1.24, 7.7, 12, .5, .2], [1.53, 8.8, 12, .53, .24], [1.82, 9.58, 12, .56, .24], [1.97, 10.0, 11.8, .57, .2]]},
            {name: "Tailplane", mirror: true, under: belly, rows: [[1.7, 15.85, 19.4, .1, .13], [2.19, 16.31, 19.56, .08, .12], [4.22, 18.35, 19.83, .0, .05], [4.6, 18.73, 19.38, -.01, .03], [4.78, 18.9, 18.98, -.02, .015]]},
            {name: "Vertical fin", mirror: true, plane: "side", rows: fin},
            {name: "Ventral strake", mirror: true, plane: "side", sharp: true, rows: [[-.9, 16.27, 16.36, 2.15, .015], [-.64, 16.06, 17.46, 2.14, .03], [.15, 15.45, 17.46, 2.1, .06]]},
            ...canards ? [{name: "Canard", mirror: true, under: belly, rows: [[1.0, 8.1, 9.9, .54, .1], [1.35, 8.4, 9.95, .54, .1], [3.0, 9.75, 10.3, .54, .04], [3.08, 9.86, 10.28, .54, .02]]}] : [],
        ],
        nozzles: [{w: 1.17, h: .18, petals: 16, mirror: true, rings: [[18.4, .59], [18.6, .6], [18.95, .575], [19.55, .54]], inner: [[19.55, .52], [19.2, .45], [18.9, .37], [18.5, .32]]}],
        gear: {legs: [
            {name: "main gear", mirror: true, top: [13.2, 1.85, -.1], knee: [13.35, 1.98, -.75], axle: [13.49, 2.06, -1.41], stub: 1.98, radius: .5, width: .34, strut: .09, braces: [[[12.3, 1.75, -.1], [13.35, 1.97, -.9]]], doors: [[[12.4, 1.72, -.3], [14.0, 1.72, -.25], [13.9, 1.8, -.8], [12.5, 1.8, -.85]]]},
            {name: "Nose gear", top: [7.45, 0, .2], knee: [7.6, 0, -.7], axle: [7.74, 0, -1.58], radius: .335, width: .25, strut: .07, braces: [[[6.4, 0, .15], [7.58, 0, -.6]]], doors: [[[5.8, .25, .05], [7.3, .25, .12], [7.2, .4, -.45], [5.9, .4, -.45]]]},
        ]},
        lines: [
            {on: "body", paths: [cockpit.sill, box(2.98, 3.2, .32, .57), [[3.4, .52], [5.6, .52], [6.0, .66], [8.4, .8]], [[5.35, .95], [6.9, .95]], [[5.6, 1.35], [5.35, .55]], [[7.2, seats === 2 ? 1.75 : 1.4], [6.93, .95], [6.93, .65]], [[6.6, .62], [6.6, .78], [8.5, .95]], [[8.5, .55], [8.5, .95], [8.8, 1.0]],
                box(12.05, 12.35, -.66, -.45), [[12.35, -.45], [16.0, -.45]], [[11.95, -.7], [11.95, .1]], [[14.4, -.45], [14.4, .02]], [[15.5, -.45], [15.5, .0]], [[16.55, -.2], [17.3, -.2]]]},
            {on: "top", paths: [[[9.2, .4], [9.62, .4], [9.62, .52], [10.9, .5], [12.35, .3]], [[8.8, .85], [11.0, .92]], [[12.05, .3], [12.05, 1.5]], [[13.1, .3], [13.1, 1.5]], box(10.97, 12.05, .9, 1.5), [[15.27, .68], [15.27, 1.72]], [[16.8, .62], [16.8, 1.76]]]},
            // Leading-edge flap, flaperon and fixed tip.
            {on: "Wing", width: .018, paths: [[[10.92, 1.98], [15.15, 7.02]], [[14.6, 2.25], [15.74, 5.15], [16.34, 5.15]], [[15.63, 5.17], [16.54, 7.02]]]},
            {on: "Wing", paths: [[[13.2, 2.4], [15.8, 7.0]], [[11.9, 2.25], [14.55, 2.25]], [[13.05, 5.07], [13.3, 4.88]], [[14.35, 6.45], [14.6, 6.45]], [[12.0, 2.3], [12.0, 2.7], [11.75, 2.88]]]},
            {on: "Tailplane", paths: [[[18.25, 2.2], [19.38, 4.5]], [[16.45, 2.25], [19.0, 4.72]], [[19.0, 4.72], [19.8, 4.25]]]},
            {on: "Vertical fin", width: .016, paths: [[[16.74, .85], [16.74, 1.3], [17.38, 3.35], [17.92, 3.35]], [[16.9, 1.28], [16.9, .93], [17.7, .93]]]},
            {on: "Vertical fin", paths: [[[14.85, 1.48], [15.35, 1.17], [16.74, 1.22]], [[15.35, .7], [15.35, 1.17], [16.6, 3.55]], [[16.55, 3.55], [17.9, 3.55]]]},
        ],
        markings: [...wingMark, ...markings],
        lights: {wing: [14.9, 7.2, .53], landing: [7.6, .2, -.6], tail: [17.98, 2.12, 3.9], upper: [10, 0, seats === 2 ? 1.6 : 1.42], lower: [10.5, 0, .15], nose: [7.5, 0, -.5]},
        brand: {on: "Wing", limits: [2.2, 7.0], word: [15.0, 4.3, .4], globe: [12.9, 3.3, .48]},
    };
}

const starred = [{on: "Wing", at: [14.35, 5.2], size: .75, faces: [1, -1], shapes: star}];
const finStar = {on: "Vertical fin", at: [16.6, 2.6], size: .62, shapes: star};
const blues = [{color: "#54788f", size: 6.2, seed: 1.3, level: .25}, {color: "#8d9da3", size: 5.1, seed: 4.4, level: .8}];
// Su-34: move the shared rear half forward by half a meter. Its nose axis is higher than that of the
// Flanker drawing, and the two drawings differ by a small tilt.
const ahead = -.55, drop = x => -.2 - .03*(x - 9.1);
const moved = item => ({...item, rings: item.rings.map(([x, inner, outer, bottom, top, ...rest]) => [x + ahead, inner, outer, bottom + drop(x + ahead), top + drop(x + ahead), ...rest]),
    ...item.shades ? {shades: item.shades.map(([x, hex]) => [x + ahead, hex])} : {}});
const movedPanel = item => {
    const upright = item.plane === "side", rise = drop(upright ? 16.5 : (item.rows[0][1] + item.rows[0][2])/2);
    return {...item, rows: item.rows.map(([station, front, rear, offset, thick]) =>
        [station + (upright ? rise : 0), front + ahead, rear + ahead, offset + (upright ? 0 : rise), thick])};
};
const teal = "#4c9fb0", rear = flanker({base: teal, belly: "#8fc0cb", markings: [], wingMark: []});
const pick = (list, ...names) => names.map(name => list.find(item => item.name === name));
export const SU34 = {
    ...rear, name: "Su-34", length: 21.77, span: 14.36,
    camo: [{color: "#357f8f", size: 5.2, seed: 2.4, level: .35}, {color: "#76bcc6", size: 6.4, seed: 5.1, level: .9}],
    belly: {color: "#8fc0cb", line: [[0, .05], [4, .08], [8.3, .12], [9.1, -.1], [12, -.35], [14, -.56], [19, -.62], [20, 0], [21.8, .1]], soft: .06},
    canopy: undefined,
    body: {
        rings: [
            [0, .012, -.015, 0, .012, 1, 1], [.1, .07, -.06, 0, .07, 1, 1], [.3, .16, -.12, .02, .13, 1, 1], [.6, .31, -.155, .06, .24, 1.05, 1.05], [1, .47, -.175, .1, .38, 1.1, 1.1], [1.4, .6, -.19, .13, .5, 1.1, 1.1],
            [2, .78, -.2, .17, .68, 1.1, 1.1], [2.7, .91, -.175, .2, .85, 1.1, 1.1], [3, .945, -.16, .2, .94, 1.1, 1.1], [3.5, .985, -.13, .2, 1.16, 1.1, 1.08], [4, 1.0, -.09, .2, 1.36, 1.1, 1.06], [4.5, 1.0, -.06, .2, 1.57, 1.1, 1.04],
            [5, 1.0, -.05, .2, 1.76, 1.1, 1.02], [5.4, 1.01, -.05, .2, 1.87, 1.1, 1.02], [6, 1.04, -.04, .2, 1.95, 1.05, 1.05], [6.8, 1.1, -.02, .2, 1.93, 1, 1.15], [7.4, 1.18, .01, .2, 1.84, 1, 1.3], [8, 1.28, .04, .22, 1.7, 1, 1.5],
            [8.6, 1.36, .05, .3, 1.55, 1, 1.65], [9.1, 1.4, .05, .38, 1.43, 1, 1.75], [10.5, 1.5, -.06, .32, 1.1, 1, 1.75], [11.95, 1.52, -.18, .24, .82, 1, 1.65], [13, 1.42, -.26, .17, .66, 1, 1.5], [13.9, 1.15, -.28, .12, .6, 1, 1.3],
            [14.9, .85, -.3, .08, .6, .9, 1.1], [16, .6, -.28, .1, .61, .75, 1], [17.3, .45, -.2, .17, .62, .8, .95], [18.1, .38, -.1, .24, .62, .9, .95], [19.2, .36, -.04, .28, .62, 1, 1], [20.2, .4, -.05, .28, .6, 1, 1],
            [20.9, .38, -.06, .27, .55, 1, 1], [21.3, .28, 0, .27, .47, 1, 1], [21.6, .15, .13, .26, .37, 1, 1], [21.77, .012, .24, .25, .26, 1, 1],
        ],
        splits: [{at: 2.68, before: ["Radome", "radome"]}, {at: 21.2, name: "Tail radome", material: "radome"}],
        frames: [[1.42], [2.68], [7.2, 0, 90], [8.6, 30, 90], [17.0, 0, 90], [21.2]],
    },
    lofts: [
        {name: "Dorsal spine", painted: true, sides: 32, rings: [[6.6, -.72, .72, .4, 1.78, .95], [7.2, -.7, .7, .4, 1.86, .9], [8, -.62, .62, .4, 1.74, .88], [8.7, -.56, .56, .4, 1.6, .85], [10, -.48, .48, .3, 1.31, .85], [11.5, -.4, .4, .2, .98, .85], [12.6, -.36, .36, .2, .78, .9], [13.8, -.3, .3, .1, .64, 1]]},
        ...pick(rear.lofts, "Intake fairing", "Engine bay skin", "Boundary layer diverter", "Tail shelf", "Wingtip rail").map(moved),
        {name: "Nose gear housing", painted: true, sides: 24, rings: [[5.5, -.4, .4, -.06, .1, .6], [5.72, -.46, .46, -.32, .1, .5], [6.6, -.48, .48, -.34, .1, .45], [8.0, -.48, .48, -.34, .1, .45], [8.4, -.42, .42, -.3, .2, .5], [9.0, -.36, .36, -.05, .2, .7]]},
        {name: "Refueling probe fairing", rings: [[2.95, .5, .62, .6, .72, 1], [3.1, .5, .72, .58, .78, 1], [4.2, .62, .84, .74, .94, 1], [4.5, .7, .82, .82, .92, 1]]},
    ],
    windows: [
        // The windscreen and the side windows, from the plan view.
        {on: "top", points: [[3.02, .07], [3.02, .3], [3.1, .5], [3.25, .63], [3.5, .71], [3.8, .74], [4.24, .74], [4.3, .4], [4.32, .07]]},
        {on: "top", points: [[4.48, .13], [4.44, .4], [4.42, .74], [5.08, .74], [5.02, .4], [5.0, .13]]},
    ],
    probes: [
        {name: "Nose probe", from: [.05, 0, 0], to: [-1.05, 0, 0], radius: .035, tip: .01, mirror: false},
        {name: "Air data probe", from: [3.3, .92, .45], to: [3.15, 1.1, .45], radius: .02, tip: .012}, {name: "Air data tube", from: [3.2, 1.1, .45], to: [2.85, 1.1, .45], radius: .014},
        {name: "Radio antenna", from: [5.9, 0, 1.92], to: [6.0, 0, 2.13], radius: .03, tip: .015, mirror: false}, {name: "Satellite antenna", from: [6.8, 0, 1.9], to: [6.86, 0, 2.05], radius: .03, tip: .02, mirror: false},
    ],
    panels: [
        ...pick(rear.panels, "Wing", "Tailplane").map(movedPanel),
        {name: "Vertical fin", mirror: true, plane: "side", rows: [[-.02, 13.5, 17.15, 2.12, .16], [.4, 13.7, 17.17, 2.12, .15], [3.13, 16.0, 17.37, 2.12, .082]]},
        {name: "Fin cap", mirror: true, plane: "side", material: "radome", rows: [[3.13, 16.0, 17.37, 2.12, .082], [3.6, 16.4, 17.41, 2.12, .07], [3.76, 16.5, 16.95, 2.12, .055], [3.87, 16.58, 16.65, 2.12, .03]]},
        // The chine runs from the radome to the wing.
        {name: "Root extension", mirror: true, material: "body", under: "#8fc0cb", sharp: true, step: .12, rows: [
            [.55, 1.35, 11.4, .13, .03], [.7, 1.68, 11.4, .15, .03], [.83, 2.03, 11.4, .17, .04], [.94, 2.5, 11.4, .2, .05], [1.0, 3.0, 11.4, .2, .05], [1.05, 3.9, 11.4, .2, .06], [1.1, 5.9, 11.4, .21, .06], [1.2, 6.85, 11.4, .22, .08],
            [1.35, 7.5, 11.4, .24, .11], [1.6, 8.12, 11.4, .28, .16], [1.8, 8.5, 11.4, .31, .2], [1.95, 9.3, 11.3, .32, .2]]},
        {name: "Canard", mirror: true, under: "#8fc0cb", rows: [[1.0, 7.05, 9.3, .27, .1], [1.5, 7.5, 9.35, .27, .1], [1.8, 7.95, 9.42, .27, .1], [2.95, 9.22, 9.78, .27, .04], [3.06, 9.38, 9.84, .27, .02]]},
    ],
    nozzles: rear.nozzles.map(item => ({...item, h: item.h + drop(18.5), rings: item.rings.map(([x, r]) => [x + ahead, r]), inner: item.inner.map(([x, r]) => [x + ahead, r])})),
    gear: {legs: [
        // Two wheels in line on each main leg.
        {name: "main gear", mirror: true, top: [12.75, 1.85, -.35], knee: [12.85, 1.98, -1.1], axle: [12.35, 2.06, -1.6], stub: 1.98, radius: .42, width: .32, strut: .09, braces: [[[12.35, 1.98, -1.6], [13.45, 1.98, -1.6]], [[11.8, 1.75, -.35], [12.8, 1.97, -1.0]]],
            doors: [[[11.9, 1.72, -.5], [13.5, 1.72, -.5], [13.4, 1.82, -1.05], [12, 1.82, -1.05]]]},
        {name: "aft main gear", mirror: true, top: [12.85, 1.98, -1.1], knee: [13.1, 1.98, -1.4], axle: [13.45, 2.06, -1.6], stub: 1.98, radius: .42, width: .32, strut: .07},
        {name: "Nose gear", mirror: true, top: [6.0, 0, -.1], knee: [6.1, 0, -1.0], axle: [6.38, .2, -1.66], stub: 0, radius: .34, width: .22, strut: .08, braces: [[[7.2, 0, -.2], [6.15, 0, -1.0]]], doors: [[[5.8, .42, -.3], [7.6, .42, -.3], [7.5, .55, -.75], [5.9, .55, -.75]]]},
    ]},
    lines: [
        {on: "body", paths: [[[2.7, .72], [3.25, .73], [3.4, .87], [4.42, .98]], [[4.42, -.03], [4.42, .98]], [[5.8, 1.72], [5.52, 1.05], [5.7, 0]], [[5.52, 1.05], [7.1, 1.05]], [[5.8, 1.68], [7.1, 1.6]], box(6.12, 6.24, .22, 1.02), [[7.1, 1.85], [7.1, .3]],
            [[7.12, .8], [9.6, .68]], [[8.35, 1.6], [8.35, 1.3], [9.6, 1.05]], [[2.68, .1], [9, .22]]]},
        {on: "body", paths: [[[11.4, -1.05], [11.4, -.4]], [[13.85, -.95], [13.85, -.45]], [[15, -.95], [15, -.45]], [[11.8, -.85], [15.4, -.92]]]},
        {on: "top", paths: [[[8.35, 0], [8.35, 1.6]], [[8.74, 0], [8.74, 1.75]], box(10.6, 11.5, .95, 1.5), [[11.6, .3], [11.6, 1.5]], [[12.7, .3], [12.7, 1.5]], [[13.75, .3], [13.75, 1.75]], [[15.05, .55], [15.05, 1.72]], [[16.1, .55], [16.1, 1.76]]]},
        {on: "Wing", width: .018, paths: [[[10.37, 1.98], [14.6, 7.02]], [[14.05, 2.25], [15.19, 5.15], [15.79, 5.15]], [[15.08, 5.17], [15.99, 7.02]]]},
        {on: "Wing", paths: [[[12.65, 2.4], [15.25, 7.0]], [[11.35, 2.25], [14.0, 2.25]]]},
        {on: "Tailplane", paths: [[[17.7, 2.2], [18.83, 4.5]], [[15.9, 2.25], [18.45, 4.72]]]},
        {on: "Vertical fin", width: .016, paths: [[[16.19, .45], [16.19, .9], [16.83, 2.93], [17.37, 2.93]]]},
        {on: "Vertical fin", paths: [[[14.3, 1.05], [14.8, .75], [16.19, .8]]]},
    ],
    markings: [{on: "Wing", at: [13.8, 5.2], size: .75, faces: [1, -1], shapes: star}, {on: "Vertical fin", at: [16.05, 2.2], size: .6, shapes: star}, {on: "body", at: [6.05, .62], size: .42, shapes: number("02", "#b03034")}],
    lights: {wing: [14.35, 7.2, .2], landing: [6.0, .2, -.7], tail: [17.43, 2.12, 3.5], upper: [9.2, 0, 1.6], lower: [9.6, 0, -.1], nose: [6.0, 0, -.6]},
    brand: {on: "Wing", limits: [2.2, 7.0], word: [14.45, 4.3, .4], globe: [12.35, 3.3, .48]},
};

const chinaWing = [{on: "Wing", at: [14.3, 5.0], size: .42, faces: [1, -1], shapes: chinese}];
const finBar = tone => ({on: "Vertical fin", at: [16.55, 2.4], size: .32, shapes: tone ? [[tone, "rect", -1, -.17, 1, .17], [tone, "star", .5]] : chinese});

export const SU27 = flanker({name: "Su-27S Flanker", sensor: 0, base: "#86aabd", camo: blues, belly: "#a9c0ca", wingMark: starred, markings: [finStar, {on: "body", at: [5.0, .7], size: .34, shapes: number("27", "#a32b2f")}]});
export const SU30SM = flanker({name: "Su-30SM", seats: 2, canards: true, refuel: true, base: "#7fa3b6", camo: blues, belly: "#a5bdc8", wingMark: starred, markings: [finStar, {on: "body", at: [5.0, .7], size: .34, shapes: number("30", "#a32b2f")}]});
export const SU33 = flanker({name: "Su-33", canards: true, refuel: true, tail: 21.2, base: "#79a5bd", camo: [{color: "#3f6f92", size: 5.6, seed: 2.1, level: .1}], belly: "#a9c0ca", wingMark: starred, markings: [finStar, {on: "body", at: [5.0, .7], size: .34, shapes: number("66", "#a32b2f")}]});
export const SU35 = flanker({name: "Su-35S", probe: false, base: "#55646f", camo: [{color: "#46535d", size: 6.5, seed: 3.2, level: .6}], belly: "#9db4c0", wingMark: starred, markings: [finStar, {on: "body", at: [5.0, .7], size: .34, shapes: number("35", "#b03034")}]});
export const J11B = flanker({name: "J-11B", sensor: 0, base: "#747d82", belly: "#8f979b", wingMark: chinaWing, markings: [finBar(), {on: "body", at: [4.5, .7], size: .3, shapes: number("61170", "#c3a13e")}]});
export const J15 = flanker({name: "J-15", canards: true, refuel: true, tail: 21.2, base: "#8b9396", belly: "#a4abad", wingMark: chinaWing, markings: [finBar(), {on: "body", at: [5.0, .68], size: .32, shapes: number("108", "#a8262a")}]});
export const J16 = flanker({name: "J-16", seats: 2, tallFins: true, refuel: true, probe: false, base: "#565f64", belly: "#6a7276", wingMark: [{on: "Wing", at: [14.35, 5.0], size: .6, faces: [1, -1], shapes: dimStar("#444c51")}], markings: [finBar("#444c51"), {on: "body", at: [5.0, .68], size: .27, shapes: number("78231", "#444c51")}]});
