import {BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, SphereGeometry, TorusGeometry, Vector3} from "three";

const glass = "#334b59";
const steel = "#677175";
const rubber = "#282d30";

function horizontalDrum(parts, name, color, x, y, z, radius, width) {
    const drum = new CylinderGeometry(radius, radius, width, 16).rotateZ(Math.PI / 2);
    parts.detail(name, drum.translate(x, y, z), color);
}

function signalMast(parts, p, z, base, height) {
    const y = p.freeboard * (1 + base), rise = p.freeboard * height;
    const radius = Math.min(.012 * p.beam, .015 * p.length);
    const post = new CylinderGeometry(radius * .42, radius, rise, 8);
    parts.detail("Signal mast", post.translate(0, y + rise / 2, z * p.length), p.houseColor);
    for (const [level, width] of [[.66, .22], [.83, .13]]) {
        parts.box("Signal yards", p.houseColor, 0, y + level * rise, z * p.length,
            width * p.beam, radius, radius);
    }
}

// Windows occupy the straight parts of a deckhouse. The underlying house is
// visible through the spaces between panes, including the corner pillars.
function sideWindows(parts, {x, y, from, to, count, height, width, thickness}) {
    const pitch = (to - from) / count;
    for (const side of [-1, 1]) {
        for (let i = 0; i < count; i++) {
            const z = from + (i + .5) * pitch;
            parts.box("Side glazing", glass, side * x, y, z, thickness, height, width * pitch);
        }
    }
}

function wheelhouse(parts, p, z, base, width, depth, height) {
    const {beam, length, freeboard} = p;
    const sill = height * .25, window = height * .52;
    parts.house("Wheelhouse sill", 0, z, width, depth, base, sill, 1);
    parts.house("Wheelhouse glazing", 0, z, width, depth, base + sill, window, 1, glass);
    parts.house("Wheelhouse roof", 0, z, width * 1.04, depth * 1.04, base + sill + window, height * .23, .98);
    const y = freeboard * (1 + base + sill + window / 2);
    for (const side of [-1, 1]) {
        for (const step of [-.28, -.1, .1, .28]) {
            parts.box("Bridge mullions", p.houseColor, step * width * beam, y,
                (z + side * depth / 2) * length, .007 * beam, window * freeboard, .004 * length);
            parts.box("Bridge mullions", p.houseColor, side * width * beam / 2, y,
                (z + step * depth) * length, .006 * beam, window * freeboard, .003 * length);
        }
    }
}

function corrugatedSide(parts, color, side, x, base, z, width, height, length) {
    const vertices = [];
    const folds = 18, dz = length * .97 / (folds * 4);
    const foldDepth = .017 * width;
    const edge = x + side * (width / 2 + foldDepth * .12);
    const lo = base + height * .07, hi = base + height * .93;
    const zStart = z - dz * folds * 2;
    const profile = [0, foldDepth, foldDepth, 0];
    for (let i = 0; i < folds * 4; i++) {
        const a = edge + side * profile[i % 4], b = edge + side * profile[(i + 1) % 4];
        const z0 = zStart + i * dz, z1 = z0 + dz;
        if (side > 0) {
            vertices.push(a, lo, z0, a, hi, z0, b, hi, z1, a, lo, z0, b, hi, z1, b, lo, z1);
        } else {
            vertices.push(a, lo, z0, b, hi, z1, a, hi, z0, a, lo, z0, b, lo, z1, b, hi, z1);
        }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geo.computeVertexNormals();
    parts.detail("Outer container corrugation", geo, color);
}

function containerShip(p, parts) {
    const {beam, length, freeboard, houseColor, deckColor} = p;
    // 40 ft standard boxes at the representative preset dimensions. On very
    // small customized hulls, scale boxes uniformly to fit the deck envelope.
    const scale = Math.min(1, length / 100, beam / 11, freeboard / 3);
    const width = 2.438 * scale, depth = 12.192 * scale, high = 2.591 * scale;
    const bayPitch = depth * 1.07, rowPitch = width * 1.035;
    const zMin = -.248 * length, zMax = .358 * length;
    const bays = Math.max(1, Math.min(18, Math.floor((zMax - zMin) / bayPitch)));
    const zFirst = (zMin + zMax - (bays - 1) * bayPitch) / 2;
    const palette = ["#914e3e", "#425c69", "#90794d", "#536c64", "#a7664a", "#657886"];
    for (let bay = 0; bay < bays; bay++) {
        const z = zFirst + bay * bayPitch;
        const forward = Math.max(0, (z / length - .19) / .20);
        const rows = Math.max(1, Math.min(15, Math.floor(beam * (.89 - .23 * forward) / rowPitch)));
        const top = Array.from({length:rows}, (_, row) => {
            const edge = Math.min(row, rows - 1 - row);
            return Math.max(2, 4 + (bay % 4 === 1 ? 1 : 0) - (edge === 0 ? 1 : 0) - (forward > .5 ? 1 : 0));
        });
        const deckY = freeboard * (1.015 + .23 * (Math.max(0, z / length - .15) / .35) ** 2);
        parts.box("Cargo hatch covers", deckColor, 0, deckY, z, rows * rowPitch + .15 * width, .09 * high, depth * 1.01);
        for (let row = 0; row < rows; row++) {
            const x = (row - (rows - 1) / 2) * rowPitch;
            for (let tier = 0; tier < top[row]; tier++) {
                const bottom = deckY + .045 * high + tier * high * 1.011;
                const color = palette[(bay * 7 + row * 5 + tier * (bay % 3 + 1)) % palette.length];
                parts.box("Freight containers", color, x, bottom + high / 2, z, width, high, depth);
                for (const side of [-1, 1]) {
                    if ((top[row + side] ?? 0) <= tier)
                        corrugatedSide(parts, color, side, x, bottom, z, width, high, depth);
                }
                if (bay === 0 || bay === bays - 1) {
                    const end = z + (bay === 0 ? -1 : 1) * (depth / 2 + .004 * width);
                    for (const offset of [-.28, .28])
                        parts.box("Container door locking bars", "#8b8e84", x + offset * width, bottom + high / 2,
                            end, .021 * width, .84 * high, .018 * width);
                }
            }
        }
    }
    parts.house("Accommodation block", 0, -.322, .66, .114, 0, 2.10, 1);
    for (let level = 0; level < 5; level++) {
        sideWindows(parts, {x: .3305 * beam, y: freeboard * (1.28 + .38 * level),
            from: -.365 * length, to: -.279 * length, count: 8, width:.56, height:.15 * freeboard, thickness:.003 * beam});
    }
    wheelhouse(parts, p, -.303, 2.1, .84, .071, .44);
    parts.stack(.17, -.408, .22, .049, 0, 2.42);
    signalMast(parts, p, -.323, 2.54, .93);
    for (const side of [-1, 1]) {
        parts.box("Bridge wings", houseColor, side * .403 * beam, 3.10 * freeboard, -.302 * length,
            .115 * beam, .07 * freeboard, .065 * length);
        const boat = new SphereGeometry(1, 12, 8).scale(.043 * beam, .14 * freeboard, .023 * length);
        parts.detail("Enclosed lifeboats", boat.translate(side * .365 * beam, 1.53 * freeboard, -.344 * length), "#c9683b");
    }
}

function ferry(p, parts) {
    const {beam, length, freeboard, deckColor} = p;
    parts.house("Vehicle deck enclosure", 0, -.041, .87, .62, 0, 1.04, 1);
    parts.box("Stern vehicle opening", "#343b3c", 0, 1.45 * freeboard, -.352 * length,
        .61 * beam, .89 * freeboard, .003 * length);
    for (const side of [-1, 1])
        parts.box("Vehicle lane edges", "#d5bf78", side * .23 * beam, 1.012 * freeboard, -.393 * length,
            .009 * beam, .012 * freeboard, .079 * length);

    // Two folded leaves, in the closed position, stay within the stern outline.
    const rampWidth = .60 * beam, hingeZ = -.453 * length;
    const leafLength = Math.min(1.1 * freeboard, .06 * length);
    const rampAngle = .20;
    const hingeY = freeboard + .045 * freeboard;
    const leafTopY = hingeY + leafLength * Math.cos(rampAngle);
    const leafTopZ = hingeZ + leafLength * Math.sin(rampAngle);
    const girder = Math.min(.04 * freeboard, .005 * length);
    function rampLeaf(y, z, tilt, width, run) {
        const panel = new BoxGeometry(width, run, 2 * girder).rotateX(tilt);
        parts.detail("Hinged stern ramp", panel.translate(0, y, z), "#737d78");
        for (const x of [-.42, -.21, 0, .21, .42]) {
            const stiffener = new BoxGeometry(.023 * width, run, 2 * girder).rotateX(tilt);
            parts.detail("Ramp girders", stiffener.translate(x * width, y, z - 1.7 * girder), "#556366");
        }
    }
    rampLeaf((hingeY + leafTopY) / 2, (hingeZ + leafTopZ) / 2, rampAngle, rampWidth, leafLength);
    rampLeaf(leafTopY - .36 * leafLength, leafTopZ + 4 * girder, -.05, rampWidth * .93, .72 * leafLength);
    horizontalDrum(parts, "Ramp hinges", steel, 0, hingeY, hingeZ, girder * 1.6, rampWidth);
    horizontalDrum(parts, "Ramp hinges", steel, 0, leafTopY, leafTopZ, girder * 1.6, rampWidth * .96);

    for (const [level, width, z, depth] of [[0, .83, -.015, .642], [1, .76, .012, .534]]) {
        const base = 1.04 + .75 * level;
        parts.house("Promenade deck edge", 0, z, width + .045, depth + .01, base, .08, 1, deckColor);
        parts.house("Passenger saloon", 0, z, width, depth, base + .08, .67, 1);
        sideWindows(parts, {x: (width / 2 + .0008) * beam, y: (1 + base + .421) * freeboard,
            from: (z - depth * .432) * length, to: (z + depth * .432) * length, count: 18 - level * 3,
            width: .74, height: .34 * freeboard, thickness: .003 * beam});
    }
    parts.house("Boat deck", 0, .012, .79, .546, 2.54, .075, 1, deckColor);
    wheelhouse(parts, p, .211, 2.615, .73, .083, .55);
    parts.house("Funnel casing", 0, -.104, .30, .078, 2.615, .79, .83, "#9a4f41");
    parts.house("Funnel crown", 0, -.104, .254, .066, 3.405, .18, .90, "#414749");
    parts.outlets(0, -.104, .18, .048, 3.585);
    signalMast(parts, p, .168, 2.615, 1.04);
    for (const side of [-1, 1]) {
        for (const z of [-.18, -.06]) {
            const boat = new SphereGeometry(1, 16, 8).scale(.055 * beam, .15 * freeboard, .038 * length);
            parts.detail("Enclosed rescue boats", boat.translate(side * .327 * beam, 3.802 * freeboard, z * length), "#cf6b36");
        }
        parts.rail([[side * .356 * beam, 3.62 * freeboard, .052 * length],
            [side * .356 * beam, 3.62 * freeboard, .156 * length]]);
    }
    for (const side of [-1, 1]) {
        for (const z of [-.284, -.242, -.20, .12, .16, .20])
            parts.box("Vehicle deck vents", "#576369", side * .436 * beam, 1.71 * freeboard, z * length,
                .002 * beam, .21 * freeboard, .019 * length);
    }
}

function harborTug(p, parts) {
    const {beam, length, freeboard} = p;
    parts.house("Raised forecastle", 0, .108, .70, .42, 0, .17, .98, p.deckColor);
    parts.house("Deckhouse", 0, .065, .64, .35, .17, 1.16, .91);
    parts.house("Bridge walkway", 0, .083, .72, .31, 1.33, .12, .99);
    wheelhouse(parts, p, .089, 1.45, .63, .248, .77);
    for (const side of [-1, 1]) {
        parts.stack(side * .234, -.104, .105, .069, .17, 1.83);
        parts.rail([[side * .343 * beam, 2.46 * freeboard, -.047 * length],
            [side * .343 * beam, 2.46 * freeboard, .185 * length]]);
    }
    signalMast(parts, p, .035, 2.22, 1.39);

    const drumRadius = Math.min(.084 * beam, .44 * freeboard, .055 * length);
    const drumWidth = .32 * beam, drumZ = -.219 * length, drumY = freeboard + drumRadius * 1.37;
    parts.box("Winch bed", steel, 0, freeboard + drumRadius * .16, drumZ,
        drumWidth * 1.42, drumRadius * .32, drumRadius * 2.7);
    for (const side of [-1, 1])
        parts.box("Winch pedestals", steel, side * drumWidth * .60, freeboard + drumRadius * .73, drumZ,
            drumWidth * .10, drumRadius * 1.3, drumRadius * 1.14);
    horizontalDrum(parts, "Tow winch drum", "#615e53", 0, drumY, drumZ, drumRadius * .77, drumWidth);
    for (const side of [-1, 1])
        horizontalDrum(parts, "Winch flanges", steel, side * drumWidth * .50, drumY, drumZ,
            drumRadius, drumWidth * .065);
    for (let coil = 0; coil < 11; coil++)
        horizontalDrum(parts, "Wound towline", "#87816c", (coil - 5) * drumWidth / 12, drumY, drumZ,
            drumRadius * .82, drumWidth * .065);
    for (const z of [-.344, .317]) {
        for (const side of [-1, 1]) {
            const radius = Math.min(.042 * beam, .037 * length);
            const post = new CylinderGeometry(.84 * radius, radius, .46 * freeboard, 10);
            parts.detail("Towing bitts", post.translate(side * .215 * beam, 1.23 * freeboard, z * length), "#515554");
            const cap = new CylinderGeometry(1.18 * radius, 1.18 * radius, .052 * freeboard, 10);
            parts.detail("Bitt caps", cap.translate(side * .215 * beam, 1.46 * freeboard, z * length), "#555b5a");
        }
    }
    const towGuide = new Vector3(0, 1.14 * freeboard, -.412 * length);
    parts.rod("Towline", "#9b967f", new Vector3(0, drumY + .69 * drumRadius, drumZ), towGuide,
        Math.min(.012 * beam, .028 * freeboard, .007 * length));
    horizontalDrum(parts, "Stern roller", steel, 0, towGuide.y, towGuide.z, Math.min(.092 * freeboard, .035 * length), .26 * beam);

    // Follow the hull's taper, inset by the radius to retain the preset beam.
    const radius = Math.min(beam * .043, freeboard * .19, length * .018);
    const bow = [[.25,.95], [.36,.79], [.45,.52], [.483,.24], [.492,0]];
    for (const side of [-1, 1]) {
        const path = bow.map(([z, width]) => new Vector3(side * Math.max(0, beam * width * .50 - radius * .34),
            freeboard * (1.00 + .16 * (z - .25) / .25), z * (length - 2 * radius)));
        for (let j = 1; j < path.length; j++)
            parts.rod("Bow push fender", rubber, path[j - 1], path[j], radius);
        const tireRadius = Math.min(.071 * beam, .34 * freeboard, .033 * length);
        for (const [z, halfSpan] of [[-.39, .48], [-.28, .50], [-.16, .50], [-.04, .50], [.09, .50], [.21,.48]]) {
            const tire = new TorusGeometry(tireRadius, tireRadius * .33, 6, 16).rotateY(Math.PI / 2);
            const x = side * (halfSpan * beam - tireRadius * .34);
            parts.detail("Side tire fenders", tire.translate(x, .76 * freeboard, z * length), rubber);
        }
    }
    parts.box("Stern fender", rubber, 0, .84 * freeboard, -.487 * length, .62 * beam, .31 * freeboard, .018 * length);
}

export function buildCivilShip(p, parts) {
    if (p.shipStyle === "container") containerShip(p, parts);
    if (p.shipStyle === "ferry") ferry(p, parts);
    if (p.shipStyle === "tug") harborTug(p, parts);
}
