// Shared pieces for the car tables: the lines that all bodies have in common, lamps, grilles and tails.
// The front and rear pieces are drawn for a sedan .91 m wide from the centerline, and "fit" moves them to another car.

// The widest line seen from above. The nose and tail are round, and "square" and "rear" make them flatter.
const nose = [[0, .31], [.01, .45], [.03, .6], [.07, .725], [.13, .825], [.22, .893], [.36, .944], [.55, .974], [.9, .992], [1.5, .998]];
const tail = [[1.1, .995], [.75, .98], [.45, .947], [.25, .9], [.13, .832], [.06, .735], [.02, .585], [0, .41]];
export function plan(length, half, waist, square = 0, rear = square) {
    const flat = (share, x) => half*(1 - (1 - share)*(1 - (x > length/2 ? rear : square)*.6)), h = x => {
        const i = Math.max(1, waist.findIndex(row => row[0] >= x)), [a, b] = [waist[i - 1], waist[i] ?? waist.at(-1)];
        return a[1] + (b[1] - a[1])*Math.max(0, Math.min(1, (x - a[0])/((b[0] - a[0]) || 1)));
    };
    return [...nose, [length*.55, 1], ...tail.map(([d, share]) => [length - d, share])].map(([x, share]) => [x, flat(share, x), h(x)]);
}
// The lower edge: lips of the bumpers at both ends, and the sill between them.
export const low = (length, sill, front, rear, tuck = .055) => [[0, front, .02], [.01, front - .06, .03], [.03, Math.max(sill + .03, front - .13), .04], [.07, Math.max(sill + .025, front - .185), .05], [.15, sill + .02, tuck], [.4, sill + .01, tuck], [.8, sill, tuck],
    [length*.5, sill, tuck], [length - .85, sill + .005, tuck], [length - .4, sill + .035, tuck], [length - .2, sill + (rear - sill)*.3, tuck], [length - .08, sill + (rear - sill)*.55, .05], [length - .02, rear - .06, .03], [length, rear, .02]];

const both = {numbered: true};
export const fit = (items, {width = .91, rise = 0, scale = 1, base = .5, length = 4.75}) => {
    const k = width/.91, h = v => base + rise + (v - base)*scale, dx = length - 4.75;
    const move = item => ([a, b, ...rest]) => item.on === "side" ? [a + (item.rear ? dx : 0), h(b), ...rest] : [a*k, h(b), ...rest];
    return items.map(item => ({...item, ...item.points && {points: item.points.map(move(item))}, ...item.path && {path: item.path.map(move(item))},
        ...item.wrap && {wrap: item.wrap.map(([x, v, ...rest]) => [x + (item.on === "rear" ? dx : 0), h(v), ...rest])}}));
};
export const disc = (w, h, r, n = 12) => Array.from({length: n}, (_, i) => [w + r*Math.cos(i/n*2*Math.PI), h + r*Math.sin(i/n*2*Math.PI)]);
const lamp = (points, wrap, extra = {}) => ({name: "Headlamp", ...both, on: "front", points, material: "white", wrap, ...extra});
const round = (w, h, r) => lamp(disc(w, h, r), [[-.1, 0], [.6, 0], [.6, 2], [-.1, 2]], {sharp: true});
const indicator = points => ({name: "Front indicator", ...both, on: "front", points, material: "amber"});
const housing = (points, wrap) => ({name: "Lamp housing", on: "front", points, material: "housing", wrap});
const wrapFront = [[-.1, .6], [.3, .66], [.5, .765], [-.1, .8]], wrapHousing = [[-.1, .5], [.32, .63], [.56, .78], [-.1, .85]];
export const plate = (h, front, half = .26) => ({name: front ? "Front number plate" : "Number plate", on: front ? "front" : "rear", single: true, sharp: true, points: [[-half, h], [half, h], [half, h + .1], [-half, h + .1]], material: "plate"});
const bar = (w, h, thick = .014, material = "chrome") => ({name: "Grille bar", on: "front", single: true, sharp: true, points: [[-w, h], [w, h], [w, h + thick], [-w, h + thick]], material});
export const across = (name, points, material, on = "front") => ({name, on, single: true, points: [...points.map(([w, h]) => [-w, h, 0]), ...points.slice().reverse().map(([w, h]) => [w, h, 0])], material});

// Each front has lamps, which stay, and a face that the "Front grille" control removes.
export const fronts = {
    sedan: {lamps: [
        lamp([[.5, .672], [.66, .668], [.8, .69], [.862, .728], [.855, .742], [.79, .712], [.65, .69], [.5, .692]], wrapFront), round(.6, .65, .024), round(.715, .664, .022), indicator([[.79, .66], [.85, .69], [.845, .706], [.79, .682]]),
        housing([[.47, .655], [.52, .615], [.68, .612], [.82, .645], [.875, .715], [.866, .757], [.79, .735], [.64, .712], [.49, .705]], wrapHousing)],
    face: [bar(.4, .585), bar(.41, .535), across("Grille", [[.46, .64], [.475, .6], [.38, .49], [.32, .475]], "gloss"), across("Lower intake", [[.52, .385], [.62, .335], [.54, .265]], "black"),
        {name: "Fog lamp recess", on: "front", points: [[.66, .42], [.77, .45], [.78, .36], [.7, .31], [.65, .35]], material: "black"}, plate(.4, true)]},
    // A tall lamp with a light strip under it, a thin upper grille and a wide lower one.
    compact: {lamps: [
        lamp([[.5, .628], [.6, .598], [.74, .605], [.84, .65], [.835, .666], [.73, .622], [.6, .616], [.515, .642]], wrapFront), round(.625, .672, .034), round(.745, .69, .028), indicator([[.8, .695], [.85, .715], [.845, .735], [.8, .725]]),
        housing([[.45, .65], [.54, .592], [.72, .59], [.86, .645], [.878, .735], [.82, .765], [.64, .752], [.48, .715]], [[-.1, .5], [.36, .6], [.6, .79], [-.1, .86]])],
    face: [across("Grille", [[.46, .69], [.46, .635], [.42, .625]], "gloss"), across("Lower intake", [[.5, .45], [.58, .4], [.52, .275]], "black"), {name: "Fog lamp recess", on: "front", points: [[.64, .43], [.76, .47], [.77, .38], [.66, .34]], material: "black"}, plate(.48, true)]},
    // Slim lamps next to a wide six-sided grille with bars.
    suv: {lamps: [
        lamp([[.49, .7], [.68, .705], [.84, .73], [.835, .748], [.67, .724], [.49, .72]], wrapFront), round(.6, .665, .026), round(.72, .675, .026), indicator([[.8, .68], [.85, .695], [.846, .712], [.8, .698]]),
        housing([[.47, .69], [.53, .63], [.7, .632], [.855, .672], [.876, .73], [.862, .765], [.68, .742], [.48, .735]], wrapHousing)],
    face: [...[.66, .6, .54].map(h => bar(.4, h, .02)), across("Grille", [[.45, .73], [.46, .67], [.38, .47], [.33, .455]], "gloss"), across("Lower intake", [[.5, .35], [.62, .33], [.56, .25]], "black"), across("Skid plate", [[.5, .245], [.46, .17]], "alloy"),
        {name: "Fog lamp recess", on: "front", points: [[.6, .5], [.8, .54], [.81, .42], [.68, .38], [.58, .41]], material: "black"}, plate(.35, true)]},
    // Narrow slanted lamps, no upper grille, and large openings low in the bumper.
    sport: {lamps: [
        lamp([[.52, .592], [.66, .61], [.79, .655], [.84, .69], [.83, .702], [.76, .668], [.65, .628], [.52, .608]], wrapFront), round(.655, .592, .02), round(.75, .622, .02), indicator([[.8, .642], [.84, .666], [.835, .68], [.8, .66]]),
        housing([[.5, .605], [.54, .565], [.68, .562], [.81, .615], [.865, .685], [.85, .715], [.74, .69], [.58, .645]], wrapHousing)],
    face: [bar(.44, .38, .012, "black"), across("Grille", [[.47, .48], [.54, .44], [.46, .3], [.4, .285]], "gloss"), {name: "Side intake", on: "front", points: [[.6, .45, 0], [.8, .49, 0], [.79, .33, 0], [.64, .3, 0]], material: "black"}, across("Splitter", [[.74, .245], [.7, .16]], "gloss"), plate(.42, true)]},
    // Two bent light strips and two very large intakes.
    super: {lamps: [
        lamp([[.6, .535], [.7, .56], [.83, .6], [.87, .635], [.86, .648], [.8, .612], [.69, .582], [.6, .556]], [[-.1, .4], [.4, .5], [.75, .72], [-.1, .75]]), lamp([[.72, .505], [.745, .505], [.79, .565], [.765, .562]], [[-.1, .4], [.4, .45], [.75, .72], [-.1, .75]]), indicator([[.8, .56], [.84, .585], [.835, .6], [.8, .582]]),
        housing([[.57, .53], [.64, .49], [.78, .505], [.87, .59], [.888, .66], [.84, .645], [.7, .598], [.58, .565]], [[-.1, .3], [.45, .42], [.85, .76], [-.1, .8]])],
    face: [{name: "Side intake", on: "front", points: [[.4, .42, 0], [.56, .445, 0], [.82, .455, 0], [.8, .3, 0], [.5, .265, 0]], material: "black"}, across("Center intake", [[.33, .36], [.38, .275]], "black"), across("Splitter", [[.78, .235], [.72, .15]], "gloss")]},
    // One dark band across the whole face with four round lamps in it.
    muscle: {lamps: [round(.52, .655, .05), round(.7, .655, .05), indicator([[.56, .5], [.7, .5], [.7, .53], [.56, .53]])],
    face: [bar(.42, .625, .012), bar(.42, .67, .012), across("Grille", [[.77, .715], [.79, .66], [.76, .59]], "gloss"), across("Lower intake", [[.5, .42], [.58, .37], [.5, .29]], "black"), across("Splitter", [[.72, .245], [.68, .17]], "gloss"), plate(.46, true)]},
    // A closed nose. Only the bumper has an opening.
    electric: {lamps: [
        lamp([[.52, .66], [.68, .668], [.81, .7], [.855, .735], [.845, .748], [.78, .718], [.66, .688], [.52, .678]], wrapFront), round(.64, .645, .024), round(.75, .662, .024), indicator([[.81, .668], [.85, .69], [.846, .705], [.81, .688]]),
        housing([[.5, .665], [.56, .62], [.7, .615], [.83, .65], [.876, .725], [.86, .76], [.76, .73], [.6, .692]], wrapHousing)],
    face: [across("Lower intake", [[.56, .36], [.64, .33], [.58, .265]], "black"), {name: "Fog lamp recess", on: "front", points: [[.7, .44, 0], [.79, .47, 0], [.79, .33, 0], [.72, .32, 0]], material: "black"}, plate(.42, true)]},
    // An upright grille in a bright frame.
    premium: {lamps: [
        lamp([[.48, .7], [.62, .7], [.79, .715], [.85, .745], [.84, .757], [.78, .735], [.61, .72], [.48, .718]], wrapFront), round(.56, .655, .03), round(.68, .662, .03), indicator([[.79, .67], [.85, .69], [.845, .708], [.79, .69]]),
        housing([[.44, .7], [.46, .625], [.66, .61], [.82, .64], [.876, .71], [.866, .765], [.76, .75], [.6, .735], [.45, .73]], wrapHousing)],
    face: [...[.67, .625, .58, .535, .49].map(h => bar(.36, h, .01)), across("Grille", [[.38, .735], [.39, .7], [.33, .46]], "gloss"), across("Grille frame", [[.4, .75], [.415, .7], [.345, .445]], "chrome"), across("Lower intake", [[.6, .37], [.66, .34], [.58, .265]], "black"), bar(.66, .4, .012), plate(.33, true)]},
    // Round lamps in a flat panel with wide slats.
    offroad: {lamps: [round(.66, .66, .085), indicator(disc(.8, .555, .03)), {name: "Lamp housing", on: "front", points: disc(.66, .66, .105, 24), sharp: true, material: "black"}],
    face: [...[.72, .665, .61, .555].map(h => bar(.44, h, .022, "black")), across("Grille", [[.47, .765], [.47, .53]], "gloss"), across("Bumper", [[.86, .42], [.86, .25]], "black")]},
};

const tailLamp = (points, wrap) => ({name: "Tail lamp", ...both, on: "rear", points, material: "red", wrap}), cover = (points, wrap) => ({name: "Tail lamp cover", on: "rear", points, material: "smoke", wrap});
const wrapRear = [[4.9, .7], [4.52, .86], [4.36, .985], [4.9, 1.05]], wrapCover = [[4.9, .65], [4.5, .84], [4.3, 1.0], [4.9, 1.1]], tallWrap = [[4.9, .5, 0], [4.52, .5, 0], [4.42, 1.6, 0], [4.9, 1.6, 0]];
const diffuser = across("Rear bumper trim", [[.62, .4], [.7, .33], [.6, .2]], "black", "rear");
export const rears = {
    sedan: [tailLamp([[.42, .94], [.7, .955], [.862, .972], [.868, .9], [.8, .86], [.62, .85], [.45, .87]], wrapRear), cover([[.4, .955], [.7, .972], [.875, .99], [.88, .885], [.8, .84], [.6, .832], [.42, .852]], wrapCover), plate(.67), diffuser],
    hatch: [tailLamp([[.58, .98], [.74, .995], [.85, .98], [.868, .87], [.82, .8], [.72, .83], [.62, .9]], wrapRear), cover([[.55, 1.0], [.74, 1.015], [.87, 1.0], [.885, .86], [.83, .775], [.7, .81], [.59, .885]], wrapCover), plate(.62), diffuser],
    // One lamp across the whole tail.
    band: [tailLamp([[.0, .9, 0], [.5, .905], [.8, .92], [.868, .94], [.868, .9], [.78, .872], [.5, .866], [0, .866, 0]], wrapRear), cover([[-.01, .92, 0], [.5, .925], [.8, .945], [.88, .965], [.885, .88], [.78, .85], [.5, .845], [-.01, .845, 0]], wrapCover), plate(.6), diffuser],
    // Upright lamps beside the tailgate.
    tall: [tailLamp([[.74, 1.1], [.86, 1.1], [.875, .8], [.8, .76], [.755, .86]], tallWrap), cover([[.725, 1.13], [.875, 1.13], [.89, .77], [.8, .735], [.74, .85]], tallWrap), plate(.62), diffuser],
    muscle: [tailLamp([[.3, .87, 0], [.8, .88, 0], [.8, .79, 0], [.3, .78, 0]], wrapRear), across("Tail panel", [[.85, .91], [.86, .76]], "gloss", "rear"), plate(.55), diffuser],
    super: [tailLamp([[.45, .77], [.7, .785], [.86, .8], [.865, .775], [.7, .752], [.45, .738]], wrapRear), across("Tail panel", [[.88, .82], [.86, .62], [.7, .56]], "gloss", "rear"), across("Rear bumper trim", [[.74, .42], [.78, .3], [.6, .18]], "black", "rear"), plate(.44)],
    square: [tailLamp([[.74, 1.0, 0], [.85, 1.0, 0], [.85, .78, 0], [.74, .78, 0]], tallWrap), {name: "Tail lamp cover", on: "rear", points: [[.72, 1.02, 0], [.87, 1.02, 0], [.87, .76, 0], [.72, .76, 0]], material: "black", wrap: tallWrap}, plate(.6), across("Bumper", [[.88, .46], [.88, .25]], "black", "rear")],
};
export const gap = path => ({on: "side", path});
export const pillar = (x0, x1, h0, h1, lean = -.02) => ({name: "Pillar cover", on: "side", points: [[x0, h0], [x1, h0], [x1 + lean, h1], [x0 + lean, h1]], sharp: true, material: "gloss"});
// A longer or shorter version of a car: it moves every station.
export function stretch(table, move) {
    const first = rows => rows.map(([x, ...rest]) => [move(x), ...rest]), side = item => item.on === "side" ? {...item, ...item.points && {points: first(item.points)}, ...item.path && {path: first(item.path)}} : {...item, ...item.wrap && {wrap: first(item.wrap)}};
    return {...table, ...Object.fromEntries(["top", "edge", "belt", "plan", "low"].map(key => [key, first(table[key])])), length: move(table.length),
        wheel: {...table.wheel, front: move(table.wheel.front), rear: move(table.wheel.rear)}, windows: table.windows.map(side), details: table.details.map(side), roof: table.roof.map(move), cabin: table.cabin.map(move), ...table.bed && {bed: {...table.bed, from: move(table.bed.from), to: move(table.bed.to)}}, ...table.sharp && {sharp: table.sharp.map(move)},
        interior: {...table.interior, dash: [move(table.interior.dash[0]), table.interior.dash[1]], seats: first(table.interior.seats), ...table.interior.shelf && {shelf: [move(table.interior.shelf[0]), move(table.interior.shelf[1]), table.interior.shelf[2]]}},
        mirror: [move(table.mirror[0]), ...table.mirror.slice(1)], handles: first(table.handles), exhausts: table.exhausts && first(table.exhausts), fin: table.fin && table.fin.map(move), stripe: first(table.stripe), spoiler: table.spoiler && [move(table.spoiler[0]), ...table.spoiler.slice(1)]};
}
