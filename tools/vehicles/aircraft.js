import {visibleVehicleBounds, tagThermalMesh, thermalPartition, addThermalOutlet, addSeparateFlowThermalOutlet} from "./thermalTags.js";
import * as THREE from "three";
import {normalizeParameters, usesCanopy, usesAirlinerWindscreen} from "./aircraftSchema.js";
import {airlinerTail, sectionAt} from "./aircraftSections.js";
import {buildConcordeDuct, concordeSection, ogivalChord, ogivalSweep} from "./concorde.js";
import {skyhawkCowl, lowWingCowl, diamondCowl, highWingCabin, aftSections, cabinWindow, mainGearStation, propellerLevel, wraparoundPane} from "./lightAircraft.js";
import {addPairedGear, buildWheel, pairedGear} from "./aircraftGear.js";
import {cutGlazing} from "./glazing.js";
import {wingFinish} from "./wingFinish.js";
import {segments} from "./detail.js";
import {AIRLINES, airlineLettering, drawAirlineFin} from "./airlineLiveries.js";

const rad = Math.PI / 180;
const mix = THREE.MathUtils.lerp;

// Match the triangles of a sampled mesh when placing a decal on its skin. Using
// the analytic curve instead can put small parts of the decal beneath the mesh.
function sampledPoint(rows, columns, geometry, u, v) {
    const i = Math.min(rows - 1, Math.floor(u * rows)), j = Math.min(columns - 1, Math.floor(v * columns));
    const a = u * rows - i, b = v * columns - j;
    const p = (i * (columns + 1) + j) * 3, q = p + (columns + 1) * 3, r = p + 3, s = q + 3;
    const position = geometry.attributes.position.array;
    return [0, 1, 2].map(k => a + b <= 1 ? position[p+k] * (1-a-b) + position[q+k] * a + position[r+k] * b :
        position[s+k] * (a+b-1) + position[q+k] * (1-b) + position[r+k] * (1-a));
}

function surface(rows, columns, point, reverse = false) {
    const positions = [], indices = [];
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) positions.push(...point(i / rows, j / columns));
    for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
        const a = i * (columns + 1) + j, b = a + columns + 1;
        if (reverse) indices.push(a, a + 1, b, a + 1, b + 1, b);
        else indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** An isolated, exportable aircraft: metres, +Y up, +Z nose, +X port. */
export function buildAircraft(input) {
    const p = normalizeParameters(input);
    const root = new THREE.Group();
    root.name = "Procedural aircraft";
    root.userData = {generator: "Sitrec Aircraft Designer", parameters: p, units: "metres", forward: "+Z", up: "+Y"};
    const material = (name, color, options = {}) => new THREE.MeshStandardMaterial({name, color, roughness: p.roughness, metalness: 0.12, ...options});
    const paint = material("Fuselage paint", p.bodyColor);
    const accent = material("Livery accent", p.accentColor, {side: THREE.DoubleSide});
    const referenceRed = p.livery === "british" ? material("Reference red", "#c52135", {side: THREE.DoubleSide}) : null;
    const airline = AIRLINES[p.livery];
    const markings = new Map();
    function marking(color) {
        if (!markings.has(color)) markings.set(color,material(`Airline paint ${color}`,color,{side:THREE.DoubleSide}));
        return markings.get(color);
    }
    const wingPaint = material("Wing upper paint", p.wingColor);
    const lowerPaint = p.wingLowerColor === p.wingColor ? wingPaint : material("Wing underside paint",p.wingLowerColor);
    // Each foil ring starts at the leading edge, goes over the top to the
    // trailing edge, and returns below. Both wings share this convention
    // regardless of winding, dihedral and twist. Keep just two draw calls.
    function wingMaterials(geometry, columns) {
        if (lowerPaint === wingPaint) return wingPaint;
        const source = geometry.index.array, split = source.length/2, stride = columns*3;
        const sorted = new source.constructor(source.length);
        for (let start = 0; start < source.length; start += stride*2) {
            sorted.set(source.subarray(start,start+stride),start/2);
            sorted.set(source.subarray(start+stride,start+2*stride),split+start/2);
        }
        geometry.index.array = sorted;
        geometry.addGroup(0,split,0); geometry.addGroup(split,split,1);
        return [wingPaint,lowerPaint];
    }
    const nacelle = material("Nacelle paint", p.engineColor);
    const glass = material("Opaque blue glazing", "#18384e", {roughness: 0.18, metalness: 0.45, side: THREE.DoubleSide});
    const cabinGlass = material("Cabin glazing", "#14212d", {roughness: 0.48, metalness: 0.05, side: THREE.DoubleSide});
    const dark = material("Intakes and tires", "#18222c", {roughness: 0.85});
    const metal = material("Metal", "#a8b5c2", {metalness: 0.7, roughness: 0.32});
    const propellers = [], thermalAnchors = [];
    const R = p.diameter / 2, H = R * p.bodyHeight, L = p.length;

    function mesh(name, geometry, mat, parent = root) {
        const object = new THREE.Mesh(geometry, mat);
        object.name = name; tagThermalMesh(object, p);
        parent.add(object);
        return object;
    }

    function ellipsoid(name, x, y, z, rx, ry, rz, mat, parent = root) {
        const object = mesh(name, new THREE.SphereGeometry(1, segments(input, 16), segments(input, 10, 2)), mat, parent);
        object.position.set(x, y, z); object.scale.set(rx, ry, rz);
        return object;
    }

    function rod(name, a, b, radius, mat, parent = root) {
        const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), delta = end.clone().sub(start);
        const object = mesh(name, new THREE.CylinderGeometry(radius, radius, delta.length(), 8), mat, parent);
        object.position.copy(start.add(end).multiplyScalar(0.5));
        object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
        return object;
    }

    const pusher = p.bodyStyle === "pusher", pistonNose = p.noseProfile === "piston";
    const cabin = pistonNose || p.noseProfile === "twin";
    const shapedCabin = cabin && p.cabinStyle !== "standard";
    const highWing = shapedCabin && highWingCabin(p);
    const diamond = shapedCabin && p.cabinStyle === "diamond";
    const cherokee = shapedCabin && ["archer","warrior"].includes(p.cabinStyle);
    const tailSections = shapedCabin ? aftSections(p) : null;
    const narrowBody = p.noseProfile === "boeing737";
    const concorde = p.noseProfile === "concorde";
    const ogival = p.wingPlanform === "ogival";
    const airlinerNose = p.noseProfile === "airliner" || (p.noseProfile === "auto" && p.bodyStyle === "transport");
    // Width, half-height and centreline are independent. A lowered radome and
    // rising crown put the windshield on the front of the nose, not on its roof.
    const noseSections = [
        [0, 0.002, 0.004, -0.30], [0.04, 0.18, 0.17, -0.285],
        [0.15, 0.40, 0.37, -0.315], [0.31, 0.61, 0.60, -0.275],
        [0.40, 0.745, 0.75, -0.20], [0.58, 0.85, 0.90, -0.10],
        [0.77, 0.957, 0.98, -0.03], [1, 1, 1, 0],
    ];
    // Stations from the 737 three-views and bundled MAX mesh.
    const narrowNose = [
        [0,.004,.005,-.235],[.018,.155,.14,-.233],[.06,.265,.247,-.235],
        [.15,.39,.36,-.222],[.27,.526,.484,-.204],[.35,.60,.548,-.195],
        [.49,.724,.719,-.136],[.63,.834,.853,-.077],[.81,.937,.964,-.027],[1,1,1,0],
    ];
    const tailSection = airlinerTail(p);
    // Loft the broad raised forebody into the narrower, almost constant-section
    // cabinless fuselage. The last station is the end of the spinner.
    const raisedNose = [
        [0, .002, .002, -.04], [.045, .30, .27, -.04], [.14, .55, .57, -.08],
        [.32, .86, .88, .12], [.48, 1, 1, .26], [.66, .94, .96, .22],
        [.88, .72, .81, .07], [1, .67, .77, .02],
    ];
    const pusherTail = [[0, .67, .77, .02], [.26, .65, .74, .04], [.58, .58, .68, .08],
        [.78, .48, .52, .16], [.88, .28, .31, .17], [1, Math.max(.002, p.tailRadius / 100), .002, .17]];
    const pistonSections = [[0, .002, .002, -.05], [.11, .2, .17, -.05], [.16, .69, .46, -.12],
        [.27, .79, .57, -.19], [.63, .87, .69, -.25], [.73, .95, .82, -.14], [.93, 1, 1, 0], [1, 1, 1, 0]];
    const twinSections = [[0,.002,.002,-.31],[.12,.39,.32,-.29],[.38,.76,.56,-.24],
        [.61,.89,.68,-.21],[.8,.97,.91,-.06],[.94,1,1,0],[1,1,1,0]];
    const cowl = !pistonNose ? twinSections : highWing ? skyhawkCowl : diamond ? diamondCowl : shapedCabin ? lowWingCowl : pistonSections;
    // u is the station along the body: 0 at the nose, 1 at the tail. A part with a fixed size in
    // metres (a door, lettering) or with an offset (an engine, the gear) can ask for a station
    // beyond an end of a short body. Such a station is that end: the curves below have no value there.
    const station = u => THREE.MathUtils.clamp(u, 0, 1);
    function bodySection(u) {
        u = station(u);
        if (concorde) return concordeSection(p,u);
        const nose = p.noseLength / 100, tail = 1 - p.tailLength / 100;
        if (cabin) {
            if (u < nose) return sectionAt(cowl, u / nose);
            if (tailSections) {
                const start = Math.max(nose, tail - (highWing ? .08 : .15));
                return sectionAt(tailSections, (u-start)/(1-start));
            }
            const f = THREE.MathUtils.smoothstep(u, tail - .12, 1);
            const width = mix(1, p.tailRadius / 100, f);
            return {width, height: width, center: .29 * f};
        }
        if (pusher) {
            if (u < nose && p.noseProfile === "auto") return sectionAt(raisedNose, u / nose);
            if (u < nose) {
                const radius = Math.sin(u/nose * Math.PI/2);
                const section = airlinerNose ? sectionAt(noseSections,u/nose) : {width:radius,height:radius,center:0};
                return {width: .67 * section.width, height: .77 * section.height, center: section.center + .02};
            }
            return sectionAt(pusherTail, Math.max(0, (u - tail) / (1 - tail)));
        }
        if (narrowBody && u < nose) return sectionAt(narrowNose,u/nose);
        if ((narrowBody || p.bodyStyle === "transport") && u > tail) return tailSection((u-tail)/(1-tail));
        if (airlinerNose && u < nose) return sectionAt(noseSections, u / nose);
        let factor = 1;
        if (u < nose) factor = Math.pow(Math.sin(u / nose * Math.PI / 2), p.bodyStyle === "jet" ? 1.2 : 0.65);
        if (u > tail) factor = tailSection((u - tail) / (1 - tail)).width;
        if (p.bodyStyle === "glider") factor *= mix(1, 0.38, Math.min(1, Math.max(0, (u - 0.35) * 4)));
        if (p.bodyStyle === "helicopter") factor *= mix(1, 0.13, THREE.MathUtils.smoothstep(u, 0.40, 0.73));
        factor = Math.max(0.002, factor);
        return {width: factor, height: factor, center: u < nose ? -0.15 * (1 - factor) : 0.24 * (1 - factor)};
    }

    function bodyRadius(u) { return bodySection(u).width; }

    function crownRise(u) {
        return p.upperDeckRise * THREE.MathUtils.smoothstep(u, 0.015, 0.10) *
            (1 - THREE.MathUtils.smoothstep(u, p.upperDeckEnd / 100 - 0.10, p.upperDeckEnd / 100));
    }

    const bodyRows = segments(input, concorde ? 256 : 128), bodyColumns = segments(input, 64);
    function bodyCurve(u, angle) {
        const section = bodySection(u);
        // Broader shoulders and a flatter floor through the cabin and cowl.
        const bulge = shapedCabin ? (highWing ? .3 : .19)*(1-THREE.MathUtils.smoothstep(u,.37,.71)) : 0;
        return [R * section.width * Math.cos(angle) * (1+bulge*Math.sin(angle)**2),
            H * section.center + H * section.height * Math.sin(angle) +
            crownRise(u) * Math.max(0, Math.sin(angle)) ** 3, L * (0.5 - u)];
    }
    function bodyPoint(u, angle, lift = 0) {
        u = station(u);
        if (!lift) return bodyCurve(u, angle);
        const theta = ((angle / (Math.PI * 2)) % 1 + 1) % 1;
        const point = sampledPoint(bodyRows, bodyColumns, body, u, theta);
        point[0] += lift * Math.cos(angle); point[1] += lift * Math.sin(angle);
        return point;
    }

    function sidePoint(u, y, side, lift = R * 0.006) {
        const section = bodySection(u), cy = H * section.center, ry = H * section.height;
        let normalizedY = THREE.MathUtils.clamp((y - cy) / ry, -0.995, 0.995);
        const rise = crownRise(u);
        if (rise > 0) for (let i = 0; i < 5; i++) {
            const upper = Math.max(0, normalizedY);
            normalizedY -= (ry * normalizedY + rise * upper ** 3 - (y - cy)) / (ry + 3 * rise * upper ** 2);
        }
        normalizedY = THREE.MathUtils.clamp(normalizedY, -0.995, 0.995);
        const angle = Math.asin(normalizedY);
        return bodyPoint(u, side > 0 ? angle : Math.PI - angle, lift);
    }

    // Attach a component to the sampled skin, not to an assumed body radius.
    // Bury the joint slightly so faceting and slider changes cannot expose a seam.
    function embedInBody(point) {
        const u = THREE.MathUtils.clamp(0.5 - point[2] / L, 0.005, 0.995);
        const section = bodySection(u), cy = H * section.center;
        const angle = Math.atan2((point[1] - cy) / (H * section.height), point[0] / (R * section.width));
        const skin = bodyPoint(u, angle, R * 0.00001);
        const inset = [skin[0] * 0.96, cy + (skin[1] - cy) * 0.96, L * (0.5 - u)];
        const distance = Math.hypot(point[0], point[1] - cy), limit = Math.hypot(inset[0], inset[1] - cy);
        return distance <= limit && Math.abs(point[2] - inset[2]) < 1e-8 ? [...point] : inset;
    }

    function panel(name, corners, point, mat, parent = root, subdivisions = 8) {
        const geometry = surface(subdivisions, subdivisions, (u, v) => {
            const a = corners[0].map((n, i) => mix(n, corners[1][i], u));
            const b = corners[3].map((n, i) => mix(n, corners[2][i], u));
            return point(...a.map((n, i) => mix(n, b[i], v)));
        });
        return mesh(name, geometry, mat, parent);
    }

    const body = surface(bodyRows, bodyColumns, (u, v) => bodyPoint(u, v * Math.PI * 2));
    // Material bands follow the actual skin, so changing the body never detaches the livery.
    const paintIndices = [], accentIndices = [];
    for (let i = 0; i < bodyRows; i++) for (let j = 0; j < bodyColumns; j++) {
        const height = Math.sin((j + 0.5) / bodyColumns * Math.PI * 2);
        const colored = airline?.belly ? height < airline.belly[0] : p.livery === "british" ? height < -0.53 : p.livery === "belly" ? height < -0.25 : !shapedCabin && p.livery === "stripe" && height > -0.15 && height < 0.13;
        const destination = colored ? accentIndices : paintIndices;
        for (let k = 0; k < 6; k++) destination.push(body.index.array[(i * bodyColumns + j) * 6 + k]);
    }
    body.setIndex([...paintIndices, ...accentIndices]);
    body.addGroup(0, paintIndices.length, 0);
    if (accentIndices.length) body.addGroup(paintIndices.length, accentIndices.length, 1);
    mesh("Fuselage", body, [paint, airline?.belly ? marking(airline.belly[1]) : accent]);

    const openings = [];
    const wraparound = diamond && p.cockpit && p.cockpitStyle === "auto" && p.cockpitPanes === 2 &&
        p.windows && p.windowCount && p.windowEnd > p.windowStart;
    if (p.cockpit) {
        const nose = p.noseLength / 100;
        const center = nose * p.cockpitPosition / 100;
        const length = nose * p.cockpitLength / 100;
        const halfWidth = Math.asin(p.cockpitWidth / 100);
        const start = Math.max(0.008, center - length / 2), end = Math.min(0.95, center + length / 2);
        const canopy = usesCanopy(p);
        if (canopy) {
            // The perimeter follows the skin even while sliding along a tapered nose.
            // A raised surface avoids the old ellipsoid's exposed or buried edges.
            const canopyPoint = (u, v) => {
                const point = bodyPoint(mix(start, end, u), Math.PI / 2 + (v * 2 - 1) * halfWidth, R * 0.012);
                point[1] += H * p.canopyHeight * Math.pow(Math.sin(Math.PI * u) * Math.sin(Math.PI * v), 0.8);
                return point;
            };
            mesh("Cockpit canopy", surface(32, 24, canopyPoint), glass);
            const bows = {none: [], front: [0.25], tandem: [0.22, 0.57], cage: [0.20, 0.48, 0.76]}[p.canopyFrame];
            for (const u of bows) for (let j = 0; j < 24; j++)
                rod("Canopy frame", canopyPoint(u, j / 24), canopyPoint(u, (j + 1) / 24), p.cockpitPillar / 200, paint);
        } else if (wraparound) {
            for (const side of [1,-1]) openings.push({name:`Windshield ${side}`, material:glass,
                outline:wraparoundPane(p,side,start,end,halfWidth)});
        } else if (usesAirlinerWindscreen(p)) {
            // One wraparound band, divided at shared edges into three panes per
            // side. Every edge uses the same nose coordinates and deformation,
            // so the front and side panes stay joined when a control changes.
            const angleAtLevel = (u, level) => {
                const section = bodySection(nose * u);
                return Math.asin(THREE.MathUtils.clamp((level - section.center) / section.height, -0.995, 0.995));
            };
            const stations = [
                {bottom: [0.35, Math.PI / 2], top: [0.49, Math.PI / 2], setback: 0},
                {bottom: [0.46, angleAtLevel(0.46, 0.37)], top: [0.56, angleAtLevel(0.56, 0.65)], setback: 0.55},
                {bottom: [0.68, angleAtLevel(0.68, 0.37)], top: [0.715, angleAtLevel(0.715, 0.65)], setback: 0.90},
                {bottom: [0.83, angleAtLevel(0.83, 0.44)], top: [0.835, angleAtLevel(0.835, 0.62)], setback: 1},
            ];
            if (p.cockpitStyle === "airliner4") stations.splice(2, 1);
            if (["transport", "helicopter"].includes(p.cockpitStyle)) {
                // Tall pilot windows and side panes share edges, unlike a row
                // of disconnected passenger windows. Keep the lower edge low.
                const helicopter = p.cockpitStyle === "helicopter";
                const bottom = helicopter ? -0.15 : 0.18, top = helicopter ? 0.80 : 0.76;
                stations.splice(0, stations.length,
                    {bottom: [0.27, Math.PI / 2], top: [0.52, Math.PI / 2], setback: 0},
                    {bottom: [0.46, angleAtLevel(0.46, bottom)], top: [0.69, angleAtLevel(0.69, top)], setback: 0.45},
                    {bottom: [0.95, angleAtLevel(0.95, bottom)], top: [1.01, angleAtLevel(1.01, top)], setback: 1});
                // Subdivide at shared coordinates so the tall flight-deck band
                // stays joined for four-, six- and eight-pane configurations.
                const perSide = Math.max(2, p.cockpitPanes / 2);
                const a = stations[1], b = stations[2];
                for (let i = perSide - 2; i >= 1; i--) {
                    const t = i / (perSide - 1);
                    stations.splice(2, 0, {bottom: a.bottom.map((n, k) => mix(n, b.bottom[k], t)),
                        top: a.top.map((n, k) => mix(n, b.top[k], t)), setback: mix(a.setback, b.setback, t)});
                }
                if (p.cockpitPanes === 2) stations.splice(1, 1);
            }
            const shift = p.cockpitPosition / 100 - 0.60;
            const location = u => THREE.MathUtils.clamp(nose * (0.58 + (u - 0.58) * p.cockpitLength / 30 + shift), 0.008, 0.94);
            const paneMaterial = cabinGlass.clone(); paneMaterial.name = "Airliner windshield"; paneMaterial.roughness = 0.34;
            function bandCoordinate(station, height) {
                const t = 0.5 + (height - 0.5) * p.cockpitHeight;
                const u = mix(station.bottom[0], station.top[0], t) + (p.cockpitSetback - 12) / 100 * station.setback;
                const angle = mix(station.bottom[1], station.top[1], t);
                return [location(u), Math.PI / 2 - (Math.PI / 2 - angle) * p.cockpitWidth / 92];
            }
            const bandPoint = (coordinate, side, lift = R * 0.015) => bodyPoint(coordinate[0], side > 0 ? coordinate[1] : Math.PI - coordinate[1], lift);
            const lastPane = stations.length - 2;
            const mask = p.cockpitMask ? material("Cockpit surround", "#101820", {roughness: 0.65, side: THREE.DoubleSide}) : null;
            for (const side of [1, -1]) for (let pane = 0; pane <= lastPane; pane++) {
                if (p.cockpitEyebrows && pane < 2) mesh(`Upper cockpit pane ${pane} ${side}`, surface(8, 8, (across, height) => {
                    const a = bandCoordinate(stations[pane], mix(1.22, 1.56, height));
                    const b = bandCoordinate(stations[pane + 1], mix(1.22, 1.56, height));
                    return bandPoint(a.map((value, axis) => mix(value, b[axis], mix(0.15, 0.85, across))), side);
                }), paneMaterial);
                if (mask) mesh(`Cockpit mask ${pane} ${side}`, surface(12, 12, (across, height) => {
                    const a = bandCoordinate(stations[pane], mix(-0.13, 1.13, height));
                    const b = bandCoordinate(stations[pane + 1], mix(-0.13, 1.13, height));
                    const t = across * (pane === lastPane ? 1.08 : 1);
                    return bandPoint(a.map((value, axis) => mix(value, b[axis], t)), side, R * 0.010);
                }), mask);
                mesh(`Windshield ${["front", "side", "aft", "rear"][pane]} ${side}`, surface(12, 12, (across, height) => {
                    const a = bandCoordinate(stations[pane], height), b = bandCoordinate(stations[pane + 1], height);
                    const start = bandPoint(a, side), end = bandPoint(b, side);
                    const distance = Math.hypot(...start.map((value, axis) => end[axis] - value));
                    // Trim only along pane joins, by half the requested pillar
                    // width. The top and bottom outline remain continuous.
                    const gap = Math.min(0.2, p.cockpitPillar / 200 / Math.max(0.01, distance));
                    const t = mix(gap, pane === lastPane ? 1 : 1 - gap, across);
                    return bandPoint(a.map((value, axis) => mix(value, b[axis], t)), side);
                }), paneMaterial);
            }
        } else {
            const paneAngle = halfWidth * 2 / p.cockpitPanes;
            const gap = Math.min(paneAngle * 0.35, p.cockpitPillar / 100 / (R * Math.max(0.15, bodyRadius(center))));
            for (let i = 0; i < p.cockpitPanes; i++) {
                const theta = -halfWidth + i * paneAngle + gap / 2;
                const windshield = (u,v) => {
                    const angle = theta + (paneAngle - gap) * v;
                    const side = Math.abs(angle) / halfWidth;
                    const setback = nose * p.cockpitSetback / 100 * side ** 1.5;
                    const offset = (u - 0.5) * (end - start) * mix(1, 0.7, side) * p.cockpitHeight;
                    return [THREE.MathUtils.clamp((start + end) / 2 + offset + setback, .008, .95),
                        (Math.PI / 2 + angle) / (2*Math.PI)];
                };
                const name = `Windshield ${i + 1}`;
                if (cabin) {
                    openings.push({name,material:glass,outline:[windshield(0,0),windshield(1,0),windshield(1,1),windshield(0,1)]});
                } else mesh(name,surface(8,8,(u,v) => {
                    const [x,t] = windshield(u,v);
                    return bodyPoint(x,t*2*Math.PI,R*.012);
                }),glass);
            }
        }
    }
    if (concorde && p.cockpit && !p.gear) for (const side of [1,-1]) {
        // A raised visor fills the area ahead of the flight deck.
        mesh("Visor glazing "+side,surface(16,8,(u,v) =>
            bodyPoint((.255+u*.205)*p.noseLength/100,
                Math.PI/2+side*(.025+v*(.48+.53*u)),R*.017)),glass);
    }
    if (p.cockpit && p.navigatorWindows) for (const side of [1, -1]) {
        const nose = p.noseLength / 100;
        for (let i = 0; i < 3; i++) panel(`Lower nose glazing ${side} ${i}`,
            [[nose * (0.18 + i * 0.16), -0.16], [nose * (0.31 + i * 0.16), -0.16],
                [nose * (0.33 + i * 0.16), -0.55], [nose * (0.23 + i * 0.16), -0.55]],
            (u, level) => sidePoint(u, H * level, side, R * 0.025), glass);
    }
    const singleExit = p.doorLayout === "singleExit";
    const overwing = singleExit || p.doorLayout === "overwing";
    const exitStation = singleExit ? .44 : .47;
    const classic = p.gearStyle === "classicPair";
    if (p.windows) {
        const start = p.windowStart / 100, end = p.windowEnd / 100;
        const spacing = Math.max(0, end - start) / Math.max(1, p.windowCount);
        if (highWing && spacing) {
            const shortCabin = p.cabinStyle === "twoSeat";
            const front = end + (shortCabin ? .015 : -.029), back = Math.min(.995, end+(shortCabin ? .115 : .063));
            openings.push({name:"Rear windscreen",material:cabinGlass,outline:[
                [front,.185],[back-.023,.136],[back,.25],[back-.023,.364],[front,.315]
            ]});
        }
        const width = Math.min(p.windowWidth, spacing * L * 0.8);
        const doorCount = p.doorLayout === "five" ? 5 : 4;
        const exits = singleExit ? [exitStation] : overwing ? [exitStation, .505] :
            Array.from({length: doorCount}, (_, i) => mix(start - 0.025, end + 0.027, i / (doorCount - 1)));
        for (let i = 0; spacing > 0 && i < p.windowCount; i++) {
            if (wraparound && i===0) continue;
            const u = start + spacing * (i + 0.5);
            if (p.doors && exits.some(exit => Math.abs(u - exit) * L < (overwing ? 0.41 : 0.65))) continue;
            for (const side of [1, -1]) {
                if (cabin) {
                    const section = bodySection(u);
                    const angle = sign => Math.asin(THREE.MathUtils.clamp(
                        (p.windowLevel - section.center + sign*p.windowHeight/(2*H))/Math.max(.01,section.height),-.94,.94));
                    const top = angle(1), bottom = angle(-1);
                    if (top <= bottom) continue;
                    const outline = cabinWindow(p,i,side,u,width,bottom,top);
                    openings.push({name:`Cabin window ${side} ${i + 1}`,material:cabinGlass,outline});
                    continue;
                }
                const vertices = [...sidePoint(u, H * p.windowLevel, side, R * 0.02)], indices = [];
                for (let j = 0; j <= 24; j++) {
                    const a = j / 24 * Math.PI * 2, exponent = p.windowShape === "round" ? 1 : p.windowShape === "square" ? 0.2 : 0.6;
                    const round = v => Math.sign(v) * Math.abs(v) ** exponent;
                    vertices.push(...sidePoint(u + width / L * round(Math.cos(a)) / 2,
                        H * p.windowLevel + p.windowHeight * round(Math.sin(a)) / 2, side, R * 0.02));
                    if (j) indices.push(0, j, j + 1);
                }
                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3)); geometry.setIndex(indices); geometry.computeVertexNormals();
                mesh(`Cabin window ${side} ${i + 1}`, geometry, cabinGlass);
            }
        }
    }
    if (openings.length) cutGlazing(body,bodyRows,bodyColumns,openings,Math.min(.012,R*.021),mesh,
        material("Window seals","#30383b",{roughness:.82,side:THREE.DoubleSide}));
    if ((cabin || narrowBody) && p.tailRadius > 0) {
        const tail = bodySection(1);
        const closure = mesh("Tail cone end",new THREE.CircleGeometry(1,bodyColumns),narrowBody ? dark : paint);
        closure.scale.set(tail.width*R,tail.height*H,1);
        closure.position.set(0,tail.center*H,-L/2);
        closure.rotation.y = Math.PI;
    }
    if (p.windows && p.doubleDeck) {
        const start = p.upperWindowStart / 100, end = p.upperWindowEnd / 100;
        const spacing = Math.max(0, end - start) / p.upperWindowCount;
        if (spacing > 0) for (let i = 0; i < p.upperWindowCount; i++) for (const side of [1, -1]) {
            const u = start + spacing * (i + 0.5), y = H * p.upperWindowLevel + crownRise(u) * 0.8;
            const vertices = [...sidePoint(u, y, side, R * 0.02)], indices = [];
            for (let j = 0; j <= 24; j++) {
                const a = j / 24 * Math.PI * 2, round = v => Math.sign(v) * Math.abs(v) ** 0.6;
                vertices.push(...sidePoint(u + Math.min(p.windowWidth, spacing * L * 0.8) / L * round(Math.cos(a)) / 2,
                    y + p.windowHeight * round(Math.sin(a)) / 2, side, R * 0.02));
                if (j) indices.push(0, j, j + 1);
            }
            const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
            geometry.setIndex(indices); geometry.computeVertexNormals(); mesh(`Upper window ${side} ${i + 1}`, geometry, cabinGlass);
        }
    }

    // Thin, surface-following strips export as ordinary mesh geometry. They also
    // keep door outlines and lettering independent of fonts and image textures.
    function skinStrokes(name, paths, width, side, mat) {
        const positions = [], indices = [];
        for (const path of paths) for (let i = 1; i < path.length; i++) {
            const a = path[i - 1], b = path[i];
            const dx = (b[0] - a[0]) * L, dy = b[1] - a[1], length = Math.hypot(dx, dy);
            if (length < 0.00001) continue;
            const du = -dy / length * width / (2 * L), dh = dx / length * width / 2;
            const start = positions.length / 3;
            for (const [u, y] of [[a[0]+du,a[1]+dh],[b[0]+du,b[1]+dh],[b[0]-du,b[1]-dh],[a[0]-du,a[1]-dh]])
                positions.push(...sidePoint(u, y, side, R * 0.018));
            indices.push(start,start+1,start+2,start,start+2,start+3);
        }
        const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices); geometry.computeVertexNormals(); mesh(name, geometry, mat);
    }
    if (shapedCabin) {
        const line = material("Access panels","#707b84",{roughness:.66,side:THREE.DoubleSide});
        for (const side of [1,-1]) {
            if (p.livery === "stripe") {
                for (const [offset, width] of [[0,.112],[-.17,.025]]) {
                    mesh(`Body marking ${side}`, surface(bodyRows,2,(t,v) => {
                        const u = .067+.873*t;
                        const sweep = .37*THREE.MathUtils.smoothstep(u,.5,.82);
                        const curve = -.29+sweep + .25*Math.exp(-((u-.06)**2)/.018);
                        const theta = curve+offset+width*(2*v-1)*Math.sin(t*Math.PI)**.36;
                        return bodyPoint(u,side>0 ? theta : Math.PI-theta,R*.005);
                    }),accent);
                }
            }
            if (!p.windows || !p.windowCount || p.windowEnd<=p.windowStart || (cherokee && side>0)) continue;
            const u = p.windowStart/100, du = (p.windowEnd-p.windowStart)/(100*p.windowCount);
            const trace = (coords) => {
                const path = [];
                for (let i=1;i<coords.length;i++) {
                    const a = coords[i-1], b = coords[i];
                    for (let j=0;j<12;j++) path.push([mix(a[0],b[0],j/12),H*mix(a[1],b[1],j/12)]);
                }
                return path;
            };
            if (wraparound) {
                const sill = u+du*.98;
                skinStrokes(`Canopy outline ${side}`,[trace([[sill,.048],[sill-.014,-.115],[u+.011,-.115]])],.007,side,line);
                continue;
            }
            const edge = highWing ? u-.026 : u+.003;
            const path = trace([[u+.036*du,.71],[edge,-.59],[edge+.004,-.69],
                [u+.84*du,-.69],[u+.92*du,-.61],[u+.98*du,.71]]);
            skinStrokes(`Door outline ${side}`,[path],.007,side,line);
            const handle = sidePoint(u+.79*du,-H*.075,side,.008);
            ellipsoid("Cabin door handle",...handle,.018,.014,Math.min(.071,du*L*.11),metal);
        }
    }
    if (p.doors) {
        const seam = material("Door outlines", "#79858f", {roughness: 0.85, side: THREE.DoubleSide});
        const layouts = [
            ["Forward door", classic ? 4.71/33.4 : p.windowStart / 100 - 0.025, 0.86, classic ? 1.83 : 1.88, H * (classic ? .178 : .05)],
            ["Aft door", classic ? 26.04/33.4 : p.windowEnd / 100 + 0.027, classic ? .76 : .86, classic ? 1.83 : 1.88, H * (classic ? .207 : .05)],
            ["Forward overwing exit", exitStation, singleExit ? .50 : .62, singleExit ? .97 : 1.2, H * 0.24],
            ["Aft overwing exit", 0.505, 0.62, 1.2, H * 0.24],
        ];
        if (singleExit) layouts.pop();
        if (!overwing) {
            const count = p.doorLayout === "five" ? 5 : 4;
            layouts.splice(0, layouts.length, ...Array.from({length: count}, (_, i) => [
                `Passenger door ${i + 1}`, mix(p.windowStart / 100 - 0.025, p.windowEnd / 100 + 0.027, i / (count - 1)),
                0.98, 1.92, H * p.windowLevel - 0.7,
            ]));
        }
        // Classic and detailed wings use the actual cabin window line.
        // Older designs had a fixed door pane height, independent of the band.
        const paneY = H * (narrowBody || singleExit || p.wingPanels ? p.windowLevel : .38);
        for (const side of [1, -1]) for (const [name, u, width, height, level] of layouts) {
            const outline = [];
            for (let i = 0; i <= 48; i++) {
                const a = i / 48 * Math.PI * 2, rounded = v => Math.sign(v) * Math.abs(v) ** 0.26;
                outline.push([u + width / (2 * L) * rounded(Math.cos(a)), level + height / 2 * rounded(Math.sin(a))]);
            }
            skinStrokes(`${name} outline ${side}`, [outline, [[u-0.1/L, level], [u+0.1/L, level]]], 0.018, side, seam);
            panel(`${name} window ${side}`, [[u-0.12/L,paneY-0.17],[u+0.12/L,paneY-0.17],
                [u+0.12/L,paneY+0.17],[u-0.12/L,paneY+0.17]], (u, y) => sidePoint(u,y,side,R*0.013), glass);
        }
    }
    if (airline) for (const side of [1,-1]) {
        const british = p.livery === "british";
        const text = airline.title;
        const height = british ? p.diameter * .125 : Math.min(H * .32, L * .257 / text.length);
        const high = p.livery === "klm" || p.livery === "singapore";
        const level = p.doubleDeck ? H*(p.windowLevel+.12) : high ? H*.58 : H*Math.min(british ? -.08 : -.07,p.windowLevel-.50);
        const paths = airlineLettering(text,.275,level,height,L,side,british ? .94 : 1.04);
        skinStrokes(`Airline wordmark ${side}`,paths,height*(british ? .10 : .135),side,british ? accent : marking(airline.ink));
        // Long stripes are split along the length to follow the nose and tail taper.
        const bands = {
            singapore:[[.175,.23,"#dca047"],[.23,.48,p.accentColor],[.48,.53,"#dca047"]],
            ana:[[.1,.18,"#42b9e7"],[.18,.39,p.accentColor]],
            ryanair:[[-.42,-.355,"#f7bd35"]], southwest:[[-.54,-.5,"#f9c43c"]],
            united:[[-.46,-.412,"#2b8ace"]], klm:[[.04,.079,"#13376e"]],
        };
        for (const [lo,hi,color] of bands[p.livery] ?? []) {
            mesh(`Airline stripe ${side}`,surface(96,3,(u,v) => {
                const wave = p.livery === "united" ? .13 * Math.cos(2*Math.PI*u) : 0;
                return sidePoint(.063 + u*.897,H * (mix(lo,hi,v) + wave),side,R*.009);
            }),marking(color));
        }
        if (p.livery === "delta") {
            const u = .275 - side * (text.length*.53 + .88)*height/L, d = side*height/L;
            panel(`Delta marking ${side}`,[[u-.61*d,level],[u+.61*d,level],[u,level+1.24*height],[u,level+1.24*height]],
                (u,y) => sidePoint(u,y,side,R*.015),marking("#d5203d"));
        }
        if (british) {
            panel(`Forward red ribbon ${side}`, [[0.155,H*0.59],[0.17,H*0.69],[0.225,H*0.60],[0.22,H*0.53]],
                (u,y) => sidePoint(u,y,side,R*0.015), referenceRed);
            panel(`Forward blue ribbon ${side}`, [[0.16,H*0.51],[0.166,H*0.56],[0.205,H*0.46],[0.20,H*0.42]],
                (u,y) => sidePoint(u,y,side,R*0.015), accent);
        }
    }

    // Closed, cambered wing sections with explicit tip caps. No negative scales in exports.
    function chordFactor(s, taper, cranked = false) {
        if (cranked === "ogival") return ogivalChord(s,taper);
        if (cranked === "semi") return mix(1, taper, Math.max(0, 2 * s - 1));
        if (!cranked) return mix(1, taper, s);
        return s < 0.34 ? mix(1, 0.65, s / 0.34) : mix(0.65, taper, (s - 0.34) / 0.66);
    }
    const wingGrids = {};
    function foil(name, span, chord, taper, sweep, dihedral, thickness, twist, origin, mat, vertical = false, side = 1, cranked = false, attachRoot = false) {
        const ogee = cranked === "ogival";
        const rows = ogee ? 48 : 10;
        const point = (s, t) => {
            const theta = t * Math.PI * 2;
            const fraction = (1 - Math.cos(theta)) / 2;
            const c = chord * chordFactor(s, taper, cranked);
            const section = Math.sin(Math.PI * Math.pow(fraction, 0.7));
            const camber = vertical ? 0 : Math.sin(fraction * Math.PI) * c * 0.012;
            const dy = Math.sign(Math.sin(theta)) * section * c * thickness / 2 + camber;
            const dz = (0.25 - fraction) * c;
            const twistAngle = twist * s * rad;
            const y = Math.tan(dihedral * rad) * span * s + dy * Math.cos(twistAngle) - dz * Math.sin(twistAngle);
            const setback = Math.tan(sweep * rad) * span * (ogee ? ogivalSweep(s) : s);
            const dorsal = vertical && concorde ? .47*chord*(1-fraction)*(1-s)**5 : 0;
            const z = -setback + (chord - c) / 4 + dz * Math.cos(twistAngle) + dy * Math.sin(twistAngle) + dorsal;
            if (vertical === "down") return [origin[0] + side * y, origin[1] - span * s, origin[2] + z];
            return vertical ? [origin[0] - side * y, origin[1] + span * s, origin[2] + z]
                : [origin[0] + side * span * s, origin[1] + y, origin[2] + z];
        };
        const mainWing = name === `Wing ${side}`;
        const detailed = mainWing && p.wingPanels;
        const walkway = cherokee && side < 0 && span > R*2.1 ? [R*.92/span,R*1.79/span] : null;
        const finish = detailed ? wingFinish(point,side < 0,cabin || pusher,input.meshQuality,walkway) : null;
        if (finish) wingGrids[side] = {stations:finish.stations, fractions:finish.fractions};
        const geometry = finish?.geometry ?? surface(rows, 40, point, side < 0);
        if (mainWing && (pusher || p.fairings || cabin || ogee)) {
            // Separate the forward lens from the flash unit further aft on
            // the same tip. Follow the actual twist and taper.
            const inset = Math.min(.04,2*Math.max(.035,R*.045)/p.span);
            wingLamps[side] = point(1-inset, .31);
            tipLandings[side] = point(.963,0);
            wingAft[side] = point(1-inset,.474);
            if (side===1) {
                highWingLanding = point(.56,0);
                highWingTaxi = point(.534,0);
            }
        }
        if (attachRoot) {
            const rim = Array.from({length: 41}, (_, i) => point(0, i / 40));
            const anchors = rim.map(embedInBody);
            if (rim.some((v, i) => v.some((n, axis) => Math.abs(n - anchors[i][axis]) > 1e-6))) {
                // Reuse the foil's complete root perimeter. The other end is
                // inside the fuselage, including on tailless twin-fin layouts.
                mesh(`Root fairing · ${name}`, surface(4, 40, (s, t) => {
                    const i = Math.round(t * 40);
                    return anchors[i].map((n, axis) => mix(n, rim[i][axis], s));
                }, side < 0), mat);
            }
        }
        // Close the tip with a fan whose winding matches the skin.
        const tip = [], indices = [];
        const columns = finish?.columns ?? 40;
        const vertices = geometry.attributes.position;
        for (let i = vertices.count - columns - 1; i < vertices.count; i++)
            tip.push(vertices.getX(i), vertices.getY(i), vertices.getZ(i));
        for (let i = 1; i < columns - 1; i++) {
            if (side > 0) indices.push(0, i + 1, i); else indices.push(0, i, i + 1);
        }
        const cap = new THREE.BufferGeometry();
        cap.setAttribute("position", new THREE.Float32BufferAttribute(tip, 3)); cap.setIndex(indices); cap.computeVertexNormals();
        const wing = !vertical && mat === wingPaint;
        if (wing && lowerPaint !== wingPaint) {
            cap.addGroup(0,indices.length/2,0); cap.addGroup(indices.length/2,indices.length/2,1);
        }
        const paints = wing ? wingMaterials(geometry,columns) : mat;
        const vertexPaint = paint => Object.assign(paint.clone(), {vertexColors:true});
        const skin = !finish ? paints : Array.isArray(paints) ? paints.map(vertexPaint) : vertexPaint(paints);
        mesh(name, geometry, skin); mesh(`${name} tip`, cap, paints);
        return finish ? point : (u, v) => sampledPoint(rows, 40, geometry, u, v);
    }

    const wingY = H * p.wingHeight, wingZ = L * (0.5 - p.wingPosition / 100);
    const wingLamps = {}, tipLandings = {}, wingAft = {};
    let highWingLanding, highWingTaxi;
    if (p.wings) for (const side of [1, -1]) {
        if (p.wingPlanform === "flying") {
            const stations = p.flyingWingShape === "lambda" ? [[0,0,1],[0.35,0.27,0.90],[0.58,0.45,0.66],[1,0.78,0.80]] :
                [[0, 0, 1], [0.22, 0.17, 0.79], [0.39, 0.31, 1], [0.57, 0.46, 0.73], [1, 0.82, 0.86]];
            const geometry = surface(40, 40, (s, t) => {
                const i = Math.max(1, stations.findIndex(row => row[0] >= s)), a = stations[i - 1], b = stations[i];
                const f = (s - a[0]) / (b[0] - a[0]), le = mix(a[1], b[1], f), te = mix(a[2], b[2], f);
                const fraction = (1 - Math.cos(t * Math.PI * 2)) / 2, chord = (te - le) * L;
                return [side * s * p.span / 2, wingY + Math.sin(t * Math.PI * 2) * chord * p.thickness / 200,
                    L * (0.5 - mix(le, te, fraction))];
            }, side < 0);
            mesh(`Wing ${side}`, geometry, wingMaterials(geometry,40));
        } else foil(`Wing ${side}`, p.span / 2, p.rootChord, p.taper, p.sweep, p.dihedral, p.thickness / 100, p.twist, [0, wingY, wingZ], wingPaint, false, side,
            ogival ? "ogival" : p.wingPlanform === "semi" ? "semi" : p.wingPlanform === "cranked");
        if (p.fairings && p.wingPlanform !== "flying") {
            // The fairing noses overlap the wing underside. Their tapered ends
            // project behind the trailing edge at three span stations.
            for (const s of [.24, .38, .57]) {
                const x = s * p.span / 2;
                const c = p.rootChord * chordFactor(s, p.taper, p.wingPlanform === "cranked");
                const z = wingZ + p.rootChord / 4 - Math.tan(p.sweep * rad) * x - c;
                const y = wingY + Math.tan(p.dihedral * rad) * x;
                ellipsoid("Flap track fairing", side * x, y - c * .035, z + c * .08, c * .035, c * .051, c * .32, lowerPaint);
            }
        }
        if (p.wingGlove > 0) foil(`Wing root extension ${side}`, p.span * 0.18, p.wingGlove, 0.08, 58, 0, 0.06, 0,
            [0, wingY, wingZ + p.rootChord * 0.27], wingPaint, false, side);
        const tipY = wingY + Math.tan(p.dihedral * rad) * p.span / 2;
        const tipZ = wingZ - Math.tan(p.sweep * rad) * p.span / 2 + p.rootChord * (1 - p.taper) / 4;
        if (p.winglet > 0 && ["blended", "split"].includes(p.wingletStyle)) {
            const chord = p.rootChord * p.taper, width = p.winglet * Math.tan(p.wingletCant * rad);
            const point = (s, t) => {
                const c = chord * mix(1, 0.28, s), fraction = (1 - Math.cos(t * Math.PI * 2)) / 2;
                const thickness = Math.sign(Math.sin(t * Math.PI * 2)) * Math.sin(Math.PI * fraction ** 0.7) * c * 0.035;
                const dx = width * Math.cos(s * Math.PI / 2) * Math.PI / 2, dy = p.winglet * 1.5 * Math.sqrt(s);
                const norm = Math.max(0.0001, Math.hypot(dx, dy));
                return [side * (p.span / 2 + width * Math.sin(s * Math.PI / 2) - dy / norm * thickness),
                    tipY + p.winglet * s ** 1.5 + dx / norm * thickness,
                    tipZ + chord / 4 - c * fraction - p.winglet * 0.48 * s];
            };
            const geometry = surface(24, 32, point, side < 0);
            mesh(`Blended winglet ${side}`, geometry, p.livery === "british" ? paint : accent);
            if (p.livery === "british") {
                for (const [a, b, mat] of [[0.30, 0.43, accent], [0.62, 0.79, referenceRed]]) for (const face of [1, -1])
                    panel(`Winglet ribbon ${side}`, [[a, 0.03], [b, 0.03], [b + 0.08, 0.94], [a + 0.08, 0.94]],
                        (s, chord) => { const t = Math.acos(1 - 2 * chord) / (Math.PI * 2); const v = sampledPoint(24, 32, geometry, s, face > 0 ? t : 1 - t); v[0] -= side * face * 0.02; return v; }, mat, root, 20);
            }
        } else if (p.winglet > 0 && p.wingletStyle === "raked") {
            foil(`Raked tip ${side}`, p.winglet, p.rootChord * p.taper, 0.08, 55, p.dihedral + 3, 0.06, p.twist,
                [side * p.span / 2, tipY, tipZ], wingPaint, false, side);
        } else if (p.winglet > 0) foil(`Winglet ${side}`, p.winglet, p.rootChord * p.taper, 0.3, 24, -p.wingletCant, 0.06, 0,
            [side * p.span / 2, tipY, tipZ], p.livery === "solid" ? wingPaint : accent, true, side);
        if (p.winglet > 0 && ["split", "fence"].includes(p.wingletStyle)) {
            const height = p.winglet * 0.58, chord = p.rootChord * p.taper * 0.8;
            const cant = p.wingletStyle === "split" ? 34 : 0;
            mesh(`Lower winglet ${side}`, surface(10, 24, (s, t) => {
                const fraction = (1 - Math.cos(t * Math.PI * 2)) / 2, c = chord * mix(1, 0.18, s);
                const thickness = Math.sin(t * Math.PI * 2) * c * 0.035;
                return [side * (p.span / 2 + height * s * Math.tan(cant * rad) + thickness),
                    tipY - height * s, tipZ + chord / 4 - c * fraction - height * s * 0.6];
            }, side > 0), accent);
        }
        if (p.biplane) foil(`Upper wing ${side}`, p.span / 2, p.rootChord, p.taper, p.sweep, p.dihedral, p.thickness / 100, p.twist,
            [0, wingY + p.diameter * 1.2, wingZ + p.rootChord * 0.15], wingPaint, false, side);
        if (p.struts) {
            const x = p.span * 0.3, z = wingZ - Math.tan(p.sweep * rad) * x;
            const foot = [side*R*.7,-H*.7,wingZ+p.rootChord*(highWing ? .235 : -.15)];
            const head = [side*x, wingY+Math.tan(p.dihedral*rad)*x,z];
            if (highWing) {
                const brace = rod(`Wing strut ${side}`,foot,head,.022,paint);
                brace.scale.z = 2.9;
                for (const end of [foot,head]) ellipsoid("Strut cuff",...end,.067,.045,.093,paint);
            } else rod(`Wing strut ${side}`,foot,head,R*.035,metal);
            if (p.biplane) rod(`Interplane strut ${side}`, [side * x, wingY, z], [side * x, wingY + p.diameter * 1.2, z], R * 0.04, metal);
        }
        if (p.navLights && p.wingPlanform !== "flying") {
            const lamp = material(side === 1 ? "Port red" : "Starboard green", side === 1 ? "#ff3b30" : "#25ed87", {
                emissive: side === 1 ? "#ff1808" : "#00bb44", emissiveIntensity: 0.8});
            ellipsoid(`Navigation lens ${side}`, side * (p.span / 2 - Math.max(0.035, R * 0.045)), tipY + p.rootChord * p.taper * 0.015, tipZ,
                Math.max(0.035, R * 0.045), Math.max(0.025, R * 0.035), Math.max(0.06, R * 0.09), lamp);
        }
    }

    const yTail = p.tailStyle === "y";
    const tailZ = L * (0.5 - p.tailPosition / 100), tailY = H * (concorde ? .723 : yTail ? .14 : diamond ? -.16 : .38);
    const tailPaint = (shapedCabin && p.livery === "stripe") || ["solid","british","airFrance","emirates","jal","klm"].includes(p.livery) ? paint : accent;
    const finPaint = p.livery === "klm" ? marking("#f6f7f8") : tailPaint;
    if ((p.fairings || shapedCabin) && p.tailStyle === "conventional") {
        const frontZ = tailZ + (shapedCabin ? .68 : .78) * p.finChord;
        const top = bodyPoint(.5 - frontZ / L, Math.PI / 2)[1];
        const joinZ = tailZ + p.finChord * .16 - .29 * p.finHeight * Math.tan(p.finSweep * rad);
        mesh("Dorsal fillet", surface(16, 16, (u, v) => {
            const z = mix(frontZ, joinZ, u);
            const y = mix(top * .93, tailY + p.finHeight * .29, u ** 1.6);
            return [Math.sin(v * Math.PI * 2) * R * .14 * u, y * (.45 + .55 * Math.cos(v * Math.PI * 2)), z];
        }, true), tailPaint);
    }
    let tailLight, finBeacon;
    if (yTail) {
        const keel = foil("Ventral fin", p.finHeight, p.finChord, .55, p.finSweep, 0, .09, 0,
            [0, 0, tailZ], tailPaint, "down", 1, false, true);
        tailLight = keel(.92, .49);
    } else if (!["v", "invertedv", "tailless"].includes(p.tailStyle) && !(p.rotorLayout === "single" && p.tailRotorStyle === "ducted")) {
        const fins = p.tailStyle === "quad" ? [1, -1, 0.38, -0.38] : ["twin", "twinnone", "boom"].includes(p.tailStyle) ? [1, -1] : [1];
        for (const side of fins) {
            const fin = foil(`Vertical fin ${side}`, p.finHeight, p.finChord, diamond ? .79 : shapedCabin ? .482 : narrowBody ? .26 : 0.3, p.finSweep,
                fins.length > 1 ? -p.finCant : 0, 0.09, 0, [fins.length > 1 ? side * p.tailSpan * 0.38 : 0, tailY, tailZ], finPaint, true, Math.sign(side), false, true);
            if (shapedCabin && fins.length === 1) {
                tailLight = fin(highWing ? .62 : .07,.498);
                finBeacon = fin(.99,.399);
                if (p.livery==="stripe") for (const face of [1,-1]) {
                    for (const [level,width] of [[.78,.106],[.705,.024]]) {
                        mesh(`Tail marking ${face}`,surface(18,3,(u,v) => {
                            const t = .01+u*.48;
                            const point = fin(level+v*width-.064*u,face>0 ? t : 1-t);
                            point[0] -= face*.003*p.finChord;
                            return point;
                        }),accent);
                    }
                }
            }
            if (airline && p.livery !== "british") for (const face of [1,-1]) {
                drawAirlineFin(p.livery, (color, coords, layer, steps = 12) => {
                    const geometry = surface(steps,steps,(u,v) => {
                        const [x,y] = coords(u,v);
                        const t = Math.acos(1 - 2 * THREE.MathUtils.clamp(x,.002,.998)) / (Math.PI * 2);
                        const point = fin(THREE.MathUtils.clamp(y,.004,.998), face > 0 ? t : 1-t);
                        point[0] -= Math.sign(side) * face * p.finChord * (.0025 + .0015*layer);
                        return point;
                    });
                    mesh(`Tail marking ${face}`,geometry,marking(color));
                },p.accentColor);
            }
            if (p.livery === "british") for (const face of [1, -1]) {
                for (const [a, b, mat] of [[0.10, 0.20, referenceRed], [0.30, 0.44, accent], [0.58, 0.82, referenceRed]]) {
                    panel(`Tail ribbon ${face}`, [[a, 0.01], [b, 0.01], [b - 0.09, 0.99], [a - 0.08, 0.99]], (s, chord) => {
                        const t = Math.acos(1 - 2 * chord) / (Math.PI * 2);
                        const v = fin(s + 0.035 * Math.sin(chord * Math.PI * 2), face > 0 ? t : 1 - t); v[0] -= side * face * 0.035; return v;
                    }, mat, root, 24);
                }
            }
        }
    }
    if (!["none", "twinnone", "tailless"].includes(p.tailStyle)) for (const side of [1, -1]) {
        const y = p.tailStyle === "t" ? tailY + p.finHeight : tailY;
        const z = p.tailStyle === "t" ? tailZ - Math.tan(p.finSweep * rad) * p.finHeight : tailZ;
        foil(`Tailplane ${side}`, p.tailSpan / 2, p.tailChord, p.tailTaper, p.tailSweep, p.tailStyle === "v" ? (cabin ? p.tailDihedral : 38) : p.tailStyle === "invertedv" ? -38 : p.tailDihedral,
            0.08, 0, [0, y, z], wingPaint, false, side, false, yTail || (shapedCabin && p.tailStyle !== "t"));
        if (p.tailStyle === "boom") {
            const x = side * p.tailSpan * 0.38;
            rod(`Tail boom ${side}`, [x, wingY, wingZ], [x, tailY, tailZ], R * 0.14, paint);
        }
    }
    if (p.canards) for (const side of [1, -1]) foil(`Canard ${side}`, p.canardSpan / 2, p.rootChord * 0.24, 0.35,
        22, 2, 0.07, 0, [0, H * 0.12, L * 0.21], wingPaint, false, side);

    function engine(x, y, z, index) {
        const group = new THREE.Group(); group.name = `Engine ${index + 1}`; group.position.set(x, y, z); root.add(group);
        if (p.engineMount === "ducts" && p.engineType === "jet") {
            thermalAnchors.push(buildConcordeDuct(p,group,index,{mesh,surface,nacelle,metal,dark}));
            return group;
        }
        const r = p.engineDiameter / 2, length = p.engineLength;
        const cross = (radius, angle, z) => [Math.cos(angle) * radius, Math.max(Math.sin(angle), -1 + p.engineFlatness) * radius, z];
        // A continuous lip with a dark recessed inlet and a visible fan.
        const nacelleMesh = mesh("Nacelle", surface(20, 32, (u, v) => {
            const radius = r * (0.82 + 0.18 * Math.sin(Math.PI * u)) * (u > 0.75 ? mix(1, 0.7, (u - 0.75) * 4) : 1);
            return cross(radius, v * Math.PI * 2, length * (0.5 - u));
        }), nacelle, group);
        mesh("Intake rim", surface(10, 40, (u, v) => cross(r * (0.78 + 0.07 * Math.cos(u * Math.PI * 2)),
            v * Math.PI * 2, length / 2 + r * 0.07 * Math.sin(u * Math.PI * 2)), true), metal, group);
        mesh("Intake", surface(1, 40, (u, v) => cross(r * 0.745 * u, v * Math.PI * 2, length / 2 - r * 0.15)), dark, group);
        const nozzle = mesh("Exhaust", new THREE.CircleGeometry(r * 0.56, 24), dark, group); nozzle.position.z = -length / 2; nozzle.rotation.y = Math.PI;
        if (p.engineType === "jet") {
            thermalPartition(nacelleMesh, point => point.z < -length * .25, "hot_outlet");
            if (p.bodyStyle !== "jet" && (!p.rotorLayout || p.rotorLayout === "none")) {
                // The visible exhaust disk stays in the normal model; the separate
                // fan/core surfaces replace it only during the thermal draw.
                nozzle.userData.thermalHidden = true;
                thermalAnchors.push(addSeparateFlowThermalOutlet(group, {position: nozzle.position.toArray(), nacelleDiameter: p.engineDiameter, engineIndex: index}));
            } else thermalAnchors.push(addThermalOutlet(group, {position: nozzle.position.toArray(), radius: r * .56, engineIndex: index, cavity: nozzle}));
            ellipsoid("Fan hub", 0, 0, length / 2, r * 0.22, r * 0.22, r * 0.25, metal, group);
            for (let i = 0; i < 24; i++) {
                const blade = mesh("Fan blade", new THREE.BoxGeometry(r * 0.035, r * 0.52, r * 0.025), metal, group);
                const a = i / 24 * Math.PI * 2;
                blade.position.set(Math.sin(a) * r * 0.46, Math.cos(a) * r * 0.46, length / 2 - r * 0.12);
                blade.rotation.z = -a + 0.24;
            }
        } else {
            // The artistic rear disc is not a combustion outlet on a propeller engine.
            nozzle.userData.thermalHidden = true;
            thermalAnchors.push(addThermalOutlet(group, {position: [r * .9, -r * .55, -length * .25], radius: r * .12,
                axis: [.7, -.7, 0], engineIndex: index, zone: p.engineType === "prop" ? "piston_stack" : "jet_nozzle",
                cavityZone: p.engineType === "prop" ? "piston_stack" : "jet_cavity"}));
            const prop = new THREE.Group(); prop.name = "Propeller"; prop.position.z = length / 2 + r * 0.22; group.add(prop); propellers.push(prop);
            ellipsoid("Spinner", 0, 0, 0, r * 0.43, r * 0.43, r * 0.7, paint, prop);
            for (let i = 0; i < p.propBlades; i++) {
                const a = i / p.propBlades * Math.PI * 2;
                const blade = ellipsoid("Propeller blade", -Math.sin(a) * p.propDiameter * 0.25, Math.cos(a) * p.propDiameter * 0.25, 0,
                    p.propDiameter * 0.035, p.propDiameter * 0.25, p.propDiameter * 0.014, dark, prop);
                blade.rotation.z = a;
            }
            if (p.contraProps) {
                const aft = prop.clone(true); aft.name = "Contra propeller"; aft.position.z -= r * 0.45;
                aft.rotation.z = Math.PI / p.propBlades; aft.userData.spinDirection = -1; group.add(aft); propellers.push(aft);
            }
        }
        return group;
    }

    // Thin, pitched blades on a common animated hub. Chord and twist taper
    // continuously toward each rounded tip. Local +Z points out of the spinner.
    function propeller(parent, center, radius, depth, reverse) {
        const prop = new THREE.Group();
        prop.name = "Propeller";
        prop.position.set(...center);
        if (reverse) prop.rotation.y = Math.PI;
        parent.add(prop); propellers.push(prop);
        mesh("Spinner", surface(12, segments(input, 32), (u, v) => {
            const r = radius * Math.sqrt(u) * (1.45 - .45 * u);
            return [r * Math.cos(v * Math.PI * 2), r * Math.sin(v * Math.PI * 2), depth * (1 - 1.15 * u)];
        }), nacelle, prop);
        const span = p.propDiameter / 2;
        for (let i = 0; i < p.propBlades; i++) {
            const blade = mesh("Propeller blade", surface(segments(input, 16), segments(input, 12), (u, v) => {
                const a = Math.PI * 2 * v, twist = mix(.68, .18, u);
                const halfChord = span * (.024 + .047 * Math.sin(Math.PI * u ** .75)) *
                    Math.sqrt(Math.min(1, (1 - u) * 9));
                const x = Math.cos(a) * halfChord, z = Math.sin(a) * halfChord * .18;
                return [x * Math.cos(twist) + z * Math.sin(twist) + span * .026 * u ** 3,
                    u * span, z * Math.cos(twist) - x * Math.sin(twist)];
            }), dark, prop);
            blade.rotation.z = i / p.propBlades * Math.PI * 2;
        }
        if (p.contraProps) {
            const aft = prop.clone(true); aft.name = "Contra propeller"; aft.position.z += (reverse ? 1 : -1) * depth * .45;
            aft.rotation.z = Math.PI / p.propBlades; aft.userData.spinDirection = -1; parent.add(aft); propellers.push(aft);
        }
    }

    if (pusher && p.engineMount === "pusher" && ["turboprop", "prop"].includes(p.engineType)) {
        const group = new THREE.Group(); group.name = "Engine 1"; root.add(group);
        const r = p.engineDiameter / 2, depth = Math.min(.058 * L, 1.8 * r);
        group.position.set(0, H * .17, -L / 2 + depth);
        const cowlZ = p.engineLength * .57;
        ellipsoid("Engine fairing", 0, r * .66, cowlZ, r * .82, r, p.engineLength * .56, nacelle, group);
        ellipsoid("Dorsal inlet", 0, r * 1.12, cowlZ + p.engineLength * .46, r * .56, r * .37, r * .14, dark, group);
        propeller(group, [0, 0, 0], r * .67, depth, true);
        thermalAnchors.push(addThermalOutlet(group, {position: [0, r * 1.36, cowlZ * .37], radius: r * .22,
            axis: [0, .5, -1], engineIndex: 0, zone: p.engineType === "prop" ? "piston_stack" : "jet_nozzle",
            cavityZone: p.engineType === "prop" ? "piston_stack" : "jet_cavity"}));
    } else if (pistonNose && p.engineMount === "nose" && p.engineType === "prop" && p.engineCount === 1) {
        const group = new THREE.Group(); group.name = "Engine 1"; root.add(group);
        const depth = Math.min(p.engineLength * .4, .043 * L);
        group.position.set(0, H * propellerLevel(p), L / 2 - depth);
        propeller(group, [0, 0, 0], p.engineDiameter * .21, depth, false);
        // Park one blade down on the T-tail trainer, clear of the chin fairing.
        if (diamond && p.propBlades === 3) group.getObjectByName("Propeller").rotation.z = Math.PI/3;
        for (const side of [-1, 1]) {
            ellipsoid("Cooling inlet", side * R * .43, 0, -.015 * R, .236 * R, .142 * H, .12 * R, dark, group);
        }
        const cowlEnd = Math.min(p.engineLength + depth, L * .22);
        thermalPartition(root.getObjectByName("Fuselage"), point => point.z > L / 2 - cowlEnd, "piston_cowl");
        thermalAnchors.push(addThermalOutlet(root, {position: bodyPoint(cowlEnd / L, -Math.PI / 2, R * .01),
            axis: [0, -1, -.5], radius: R * .064, engineIndex: 0, zone: "piston_stack", cavityZone: "piston_stack"}));
    } else if (p.engineMount === "ducts" && p.engineType === "jet") {
        // All four ducts terminate at a common station just ahead of the
        // trailing edge. Lateral spacing must not stagger them along the sweep.
        const z = wingZ - .75*p.rootChord + p.engineOffset + p.engineLength/2;
        const y = wingY - p.engineDrop*p.engineDiameter;
        const count = Math.floor(p.engineCount/2);
        for (let pair=0; pair<count; pair++) {
            const x = p.span*p.engineSpacing/200 + (pair-(count-1)/2)*p.engineDiameter;
            engine(x,y,z,2*pair);
            engine(-x,y,z,2*pair+1);
        }
        if (p.engineCount%2) engine(0,y,z,count*2);
    } else if (p.engineMount === "inline" && ["prop","turboprop"].includes(p.engineType)) {
        const r = p.engineDiameter/2, piston = p.engineType === "prop";
        for (let i=0; i<p.engineCount; i++) {
            const side = i%2 ? -1 : 1;
            const x = i === p.engineCount-1 && i%2===0 ? 0 : side * p.span/200 * (p.engineSpacing + Math.floor(i/2)*p.engineStep);
            const axis = wingY + Math.tan(p.dihedral*rad)*Math.abs(x) + r*(.64-p.engineDrop);
            const z = wingZ - Math.tan(p.sweep*rad)*Math.abs(x) + p.engineOffset;
            const group = new THREE.Group(); group.name = `Engine ${i+1}`; root.add(group);
            group.position.set(x,axis,z);
            const nacelleShape = [[0,.36,.39,0],[.025,.82,.83,-.03],[.13,.99,1,-.1],[.37,1,.99,-.14],
                [.63,.88,.75,-.15],[.88,.62,.44,-.09],[1,.01,.01,0]];
            const fairing = mesh("Nacelle",surface(segments(input,36),segments(input,24),(u,v) => {
                const s = sectionAt(nacelleShape,u), angle = 2*Math.PI*v;
                return [Math.cos(angle)*s.width*r,(Math.sin(angle)*s.height+s.center)*r,p.engineLength*(.5-u)];
            }),nacelle,group);
            fairing.userData.thermalEngineIndex = i;
            propeller(group,[0,0,p.engineLength*.5+r*.06],r*.4,r*.85,false);
            for (const sign of [-1,1]) {
                if (piston) ellipsoid("Cooling inlet",sign*r*.49,0,p.engineLength*.49,r*.25,r*.16,r*.13,dark,group);
                else rod("Exhaust stack",[sign*r*.75,.22*r,p.engineLength*.25],[sign*r*1.24,.20*r,p.engineLength*.12],r*.16,metal,group);
            }
            const zone = piston ? "piston_stack" : "hot_outlet";
            thermalAnchors.push(addThermalOutlet(group,{position:piston ? [0,-1.09*r,p.engineLength*.23] : [side*1.24*r,.2*r,p.engineLength*.12],
                axis:piston ? [0,-1,-.4] : [side*.32,0,-1],radius:r*(piston?.10:.16),engineIndex:i,zone,cavityZone:zone}));
        }
    } else if (p.engineType !== "none" && p.engineMount === "vectored") {
        for (const side of [1,-1]) for (const [i,z] of [L*0.035,-L*0.09].entries()) {
            const group = new THREE.Group();group.name=`Vectoring nozzle ${side} ${i}`;group.position.set(side*R*0.88,-H*0.30,z);group.rotation.x=-p.nozzleTilt*rad;root.add(group);
            const r=p.engineDiameter*0.22;
            ellipsoid("Nozzle shoulder",side*r*0.25,0,0,r,r,r*1.2,paint,group);
            const nozzle=mesh("Vectoring exhaust",new THREE.CylinderGeometry(r*0.9,r,r*1.5,20,1,true),metal,group);nozzle.rotation.x=Math.PI/2;nozzle.position.set(side*r*0.45,0,-r*0.65);
            const opening=mesh("Vectoring exhaust opening",new THREE.CircleGeometry(r*0.99,20),dark,group);opening.rotation.y=Math.PI;opening.position.set(side*r*0.45,0,-r*1.39);
            // Front vectoring ports carry bypass flow; only the rear pair is hot.
            group.traverse(part => {if (part.isMesh) {part.userData.thermalEngineIndex = side > 0 ? 0 : 1;
                if (i === 0) part.userData.thermal = {zone: "painted_skin"};}});
        }
    } else if (p.engineType !== "none" && p.engineMount === "integrated") {
        for (let i = 0; i < p.engineCount; i++) {
            const x = (i - (p.engineCount - 1) / 2) * p.engineDiameter * 1.08, r = p.engineDiameter / 2;
            const y = -H * 0.1, nozzleLength = Math.min(p.engineLength * 0.3, L * 0.18);
            const joinZ = -L / 2 + nozzleLength, frontZ = L * 0.02;
            const ring = (angle, radius, z) => [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z];
            mesh(`Integrated exhaust ${i + 1}`, surface(6, 32, (u, v) =>
                ring(v * Math.PI * 2, r * mix(1, 0.85, u), joinZ - nozzleLength * u)), metal);
            mesh(`Engine fairing ${i + 1}`, surface(24, 32, (u, v) => {
                const angle = v * Math.PI * 2, anchor = embedInBody(ring(angle, r, frontZ));
                const point = ring(angle, r * (1 + 0.06 * Math.sin(Math.PI * u)), mix(frontZ, joinZ, u));
                const blend = THREE.MathUtils.smoothstep(u, 0, 0.4);
                return [mix(anchor[0], point[0], blend), mix(anchor[1], point[1], blend), point[2]];
            }), paint);
            const outlet = mesh(`Exhaust opening ${i + 1}`, new THREE.CircleGeometry(r * 0.84, 24), dark);
            outlet.position.set(x, -H * 0.1, -L / 2 + 0.005); outlet.rotation.y = Math.PI;
            outlet.userData.thermalEngineIndex = i;
            thermalAnchors.push({parent: root, position: outlet.position.toArray(), axis: [0, 0, -1], radius: r * .84, engineIndex: i, cavity: outlet});
            mesh(`Exhaust rim ${i + 1}`, surface(1, 32, (u, v) =>
                ring(v * Math.PI * 2, r * mix(0.85, 0.83, u), -L / 2 + u * 0.006), true), metal);
        }
    } else if (p.engineType !== "none" && p.engineMount === "pusher") {
        const group = engine(0, 0, -L / 2 + p.engineLength / 2 + p.engineDiameter * 0.46, 0); group.rotation.y = Math.PI;
    } else if (p.engineType !== "none" && p.engineMount === "top") {
        for (let i = 0; i < p.engineCount; i++) engine((i - (p.engineCount - 1) / 2) * p.engineDiameter * 1.1,
            H + p.engineDiameter * 0.25, -L * 0.02 + p.engineOffset, i);
    } else if (p.engineType !== "none") {
        const count = p.engineCount, pairs = Math.floor(count / 2);
        let index = 0;
        for (let pair = 0; pair < pairs; pair++) for (const side of [1, -1]) {
            let x, y, z, attach;
            if (["wing", "paired"].includes(p.engineMount)) {
                x = p.engineMount === "paired" ? p.span / 2 * Math.min(0.85, p.engineSpacing / 100 + Math.floor(pair / 2) * 0.31) + (pair % 2 - 0.5) * p.engineDiameter * 1.04 :
                    p.span / 2 * Math.min(0.9, (p.engineSpacing + pair * p.engineStep) / 100);
                const chord = p.rootChord * chordFactor(x / (p.span / 2), p.taper, p.wingPlanform === "cranked");
                attach = [side * x, wingY + Math.tan(p.dihedral * rad) * x, wingZ - Math.tan(p.sweep * rad) * x + (p.rootChord - chord) / 4];
                y = attach[1] - p.engineDiameter * p.engineDrop;
                z = attach[2] + p.engineOffset;
            } else if (p.engineMount === "shoulder") {
                x=R+p.engineDiameter*0.32;y=wingY;z=wingZ+p.engineOffset;
                attach=[side*R*0.75,y,z];
            } else {
                x = R * (p.engineMount === "rear" ? 0.9 : 0.65) + p.engineDiameter * (0.58 + pair * 1.1);
                y = H * 0.05; z = p.engineMount === "rear" ? -L * 0.28 + p.engineOffset : L * 0.27 + p.engineOffset;
                attach = [side * R * bodyRadius(0.5 - z / L) * 0.8, y, z];
            }
            if (["wing", "paired"].includes(p.engineMount)) {
                const shape = [[attach[1], attach[2] + p.engineLength * 0.2], [y + p.engineDiameter * 0.3, z + p.engineLength * 0.3],
                    [y + p.engineDiameter * 0.3, z - p.engineLength * 0.3], [attach[1], attach[2] - p.engineLength * 0.3]];
                const thickness = p.engineDiameter * 0.065, vertices = [];
                for (const dx of [-thickness, thickness]) for (const [py, pz] of shape) vertices.push(side * x + dx, py, pz);
                const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
                geometry.setIndex([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]);
                geometry.computeVertexNormals(); mesh(`Engine pylon ${index + 1}`, geometry, wingPaint);
            } else rod(`Engine pylon ${index + 1}`, attach, [side * x, y, z], Math.min(p.engineDiameter * 0.13, p.rootChord * 0.06), wingPaint);
            engine(side * x, y, z, index++);
        }
        if (count % 2) {
            const nose = p.engineMount === "nose";
            engine(0, nose ? -H * 0.08 : (count === 3 ? H * 0.85 : -H * 0.2),
                nose ? L / 2 - p.engineLength / 2 - p.engineDiameter * (p.engineType === "jet" ? 0.04 : 0.46) : -L * 0.4, index);
        }
    }

    if (p.engineType !== "none" && p.intakeStyle !== "none") {
        const sides = p.intakeStyle === "side" ? [1, -1] : [0];
        for (const side of sides) {
            const width = p.engineDiameter * 0.9, height = p.engineDiameter * 0.8;
            const x = side * R * 0.9, y = p.intakeStyle === "chin" ? -H * 0.8 : p.intakeStyle === "top" ? H * 0.8 : -H * 0.12;
            const z = p.intakeStyle === "nose" ? L * 0.493 : L * 0.16;
            const depth = Math.min(p.engineDiameter * 2, L * 0.35);
            const ring = (angle, scale, atZ) => [x + Math.cos(angle) * width * 0.70 * scale,
                y + Math.sin(angle) * height * 0.75 * scale, atZ];
            const inset = Math.min(p.engineDiameter * 0.08, depth * 0.2);
            const inlet = mesh(`Integrated intake ${side}`, new THREE.CircleGeometry(1, 32), dark);
            inlet.position.set(x, y, z - inset); inlet.scale.set(width * 0.70 * 0.93, height * 0.75 * 0.93, 1);
            mesh(`Intake lip ${side}`, surface(2, 32, (u, v) => ring(v * Math.PI * 2, mix(1, 0.92, u), z - inset * u)), paint);
            mesh(`Intake fairing ${side}`, surface(16, 32, (u, v) => {
                const angle = v * Math.PI * 2, scale = mix(1, 0.7, u);
                const point = ring(angle, scale, z - u * depth), anchor = embedInBody(point);
                const blend = THREE.MathUtils.smoothstep(u, 0.25, 1);
                return point.map((n, axis) => mix(n, anchor[axis], blend));
            }), paint);
        }
    }

    if (p.rotorLayout !== "none") {
        const rotorZ = L * (0.5 - p.rotorPosition / 100), mastY = H + p.rotorHeight;
        function rotor(name, x, y, z, diameter, blades, direction = 1, parent = root) {
            const hub = new THREE.Group(); hub.name = name; hub.position.set(x, y, z); parent.add(hub);
            hub.userData.spinAxis = "y"; hub.userData.spinDirection = direction; propellers.push(hub);
            ellipsoid("Rotor hub", 0, 0, 0, diameter * 0.025, diameter * 0.013, diameter * 0.025, metal, hub);
            for (let i = 0; i < blades; i++) {
                const blade = mesh("Rotor blade", new THREE.BoxGeometry(diameter * 0.46, diameter * 0.003, diameter * 0.027), dark, hub);
                const angle = i * Math.PI * 2 / blades;
                blade.position.set(Math.cos(angle) * diameter * 0.27, 0, -Math.sin(angle) * diameter * 0.27); blade.rotation.y = angle;
            }
            return hub;
        }
        if (p.rotorLayout === "tiltrotor") for (const side of [1, -1]) {
            const nac = new THREE.Group(); nac.name = `Tilt nacelle ${side}`;
            nac.position.set(side * p.span / 2, wingY + Math.tan(p.dihedral * rad) * p.span / 2, wingZ);
            nac.rotation.x = p.rotorTilt * rad; root.add(nac);
            ellipsoid("Rotor nacelle", 0, 0, 0, p.engineDiameter / 2, p.engineLength / 2, p.engineDiameter / 2, nacelle, nac);
            thermalAnchors.push(addThermalOutlet(nac, {position: [0, -p.engineLength / 2, 0], axis: [0, -1, 0], radius: p.engineDiameter * .16, engineIndex: side > 0 ? 0 : 1}));
            rotor("Tilt rotor", 0, p.engineLength / 2, 0, p.rotorDiameter, p.rotorBlades, side, nac);
        } else {
            const locations = p.rotorLayout === "tandem" ? [[L * 0.31, 0], [-L * 0.33, p.rotorHeight * 0.65]] : [[rotorZ, 0]];
            for (const [z, rise] of locations) {
                ellipsoid("Transmission housing", 0, H * 0.9 + rise, z, R * 0.65, p.rotorHeight * 0.7, R * 1.2, paint);
                rod("Rotor mast", [0, H + rise, z], [0, mastY + rise, z], Math.max(0.06, R * 0.10), metal);
                rotor("Main rotor", 0, mastY + rise, z, p.rotorDiameter, p.rotorBlades, p.rotorLayout === "tandem" && z < 0 ? -1 : 1);
            }
            if (p.rotorLayout === "coaxial") {
                rod("Upper rotor mast", [0, mastY, rotorZ], [0, mastY + p.rotorHeight, rotorZ], R * 0.09, metal);
                const upper = rotor("Upper coaxial rotor", 0, mastY + p.rotorHeight, rotorZ, p.rotorDiameter, p.rotorBlades, -1);
                upper.rotation.y = Math.PI / p.rotorBlades;
            }
            if (p.rotorLayout === "single") {
                const mount = new THREE.Group(); mount.name = "Tail rotor mount";
                const ducted=p.tailRotorStyle==="ducted", diameter=p.rotorDiameter*p.tailRotorRatio/100;
                const y=H*0.4+p.finHeight*0.65,z=-L*0.43,r=diameter/2;
                mount.position.set(ducted?0:R*0.25,y,z);mount.rotation.z=-Math.PI/2;root.add(mount);
                rotor("Tail rotor",0,0,0,diameter,ducted?10:4,-1,mount);
                if(ducted) {
                    const shroud=mesh("Tail rotor shroud",new THREE.TorusGeometry(r*1.09,r*0.12,8,40),paint);shroud.rotation.y=Math.PI/2;shroud.position.set(0,y,z);
                    const shape=new THREE.Shape();shape.moveTo(z+r*1.35,tailY);shape.lineTo(z-r*1.3,tailY);shape.lineTo(z-r*1.3,y+r*1.35);shape.lineTo(z+r*0.75,y+r*1.6);shape.lineTo(z+r*1.35,y+r*0.55);shape.closePath();
                    const hole=new THREE.Path();hole.absarc(z,y,r*1.03,0,Math.PI*2,true);shape.holes.push(hole);
                    const fin=new THREE.ExtrudeGeometry(shape,{depth:R*0.12,bevelEnabled:false,curveSegments:32});fin.translate(0,0,-R*0.06);fin.rotateY(-Math.PI/2);mesh("Ducted tail fin",fin,paint);
                    rod("Ducted tail support",[0,tailY,tailZ],[0,tailY,z],R*0.13,paint);
                }
            }
        }
    }
    if (p.rotorLayout !== "none" && p.rotorLayout !== "tiltrotor") {
        const fuselage = root.getObjectByName("Fuselage");
        const sections = thermalPartition(fuselage, point => point.y > H * .55 && point.z < L * .10 && point.z > -L * .10, "helicopter_engine_bay");
        if (sections.length) thermalPartition(sections[1], point => point.y > H * .12 && point.z < -L * .10 && point.z > -L * .28, "exhaust_heated_boom");
        if (!thermalAnchors.length) for (let engineIndex = 0; engineIndex < p.engineCount; engineIndex++) {
            const side = p.engineCount === 1 ? 1 : engineIndex % 2 ? -1 : 1;
            thermalAnchors.push(addThermalOutlet(root, {position: [side * R * .85, H * .6, -L * .10 - Math.floor(engineIndex / 2) * p.engineDiameter],
                axis: [side * .6, .2, -1], radius: Math.min(p.engineDiameter * .14, R * .2), engineIndex}));
        }
    }
    if (p.radarStyle !== "none") {
        const z = -L * 0.08, y = H + R * 0.8;
        for (const x of [-R * 0.35, R * 0.35]) rod("Radar support", [x, H * 0.85, z], [x, y, z], R * 0.13, paint);
        ellipsoid("Radar fairing", 0, y, z, p.radarStyle === "disc" ? p.radarSize / 2 : R * 0.22,
            p.radarSize * 0.065, p.radarStyle === "disc" ? p.radarSize / 2 : p.radarSize / 2, paint);
    }
    if (p.sensorTurret && pusher) {
        const u = p.noseLength * .005, [, belly, z] = bodyPoint(u, -Math.PI / 2);
        ellipsoid("Camera fairing", 0, belly, z, R * .55, R * .25, R * .62, nacelle);
        ellipsoid("Camera housing", 0, belly - R * .24, z, R * .43, R * .43, R * .43, paint);
        ellipsoid("Camera lens", 0, belly - R * .34, z + R * .35, R * .21, R * .2, R * .1, glass);
    } else if (p.sensorTurret) {
        ellipsoid("Sensor turret", 0, -H * 0.75, L * 0.27, R * 0.42, R * 0.42, R * 0.42, paint);
        ellipsoid("Sensor glazing", 0, -H * 0.83, L * 0.27 + R * 0.32, R * 0.24, R * 0.24, R * 0.14, glass);
    }
    if (p.refuelBoom) rod("Refuelling boom", [0, -H * 0.4, -L * 0.24], [0, -H * 1.1, -L * 0.49], R * 0.06, paint);

    const pair = pairedGear[p.gearStyle];
    const mainStation = pair && p.gearWheelbase ? (pair.offset + p.gearWheelbase)/L : mainGearStation(p);
    const mainZ = p.gearStyle === "taildragger" ? wingZ + p.rootChord*.18 :
        mainStation !== null ? L*(.5-mainStation) : wingZ - p.rootChord*(pistonNose ? .52 : .4);
    const noseGearZ = p.gearWheelbase ? Math.min(L*.47, mainZ+p.gearWheelbase) : L*.31;
    if (p.gear && p.gearStyle === "skids") {
        for (const side of [1, -1]) {
            const x = side * R * 1.2, y = -H - p.gearHeight;
            rod("Landing skid", [x, y, -L * 0.12], [x, y, L * 0.30], R * 0.065, metal);
            for (const z of [-L * 0.03, L * 0.21]) rod("Skid support", [side * R * 0.5, -H * 0.7, z], [x, y, z], R * 0.045, metal);
        }
    } else if (p.gear && pair) {
        addPairedGear(p, mesh, rod, metal, paint, dark, mainZ, noseGearZ);
    } else if (p.gear) {
        const wheelR = Math.max(0.12, Math.min(R * 0.28, p.gearHeight * 0.32));
        const bottom = -H - p.gearHeight;
        function gear(name, x, z, small = false) {
            const radius = wheelR * (small ? (shapedCabin ? .83 : .65) : 1);
            const anchor = [x * 0.7, -H * bodyRadius(0.5 - z / L) * 0.75, z];
            if (pusher || cabin) {
                anchor[0] = Math.sign(x) * R * .48;
                if (small && pusher) anchor[2] -= L * .07;
            }
            if (shapedCabin) {
                if (small) anchor[2] -= highWing ? .012*L : diamond ? .046*L : p.cabinStyle==="cirrus" ? .084*L : .017*L;
                else anchor[2] += highWing ? .021*L : .012*L;
            }
            if (!small && p.gearTrack && (p.engineMount === "inline" || cherokee || p.cabinStyle === "beech")) {
                anchor[0] = x; anchor[1] = wingY + Math.tan(p.dihedral*rad)*Math.abs(x);
            }
            const tailwheel = p.gearStyle === "taildragger" && small && cabin;
            if (tailwheel) {anchor[1] = H*.17; anchor[2] += .025*L;}
            const axleY = tailwheel ? anchor[1]-wheelR : bottom - wheelR + radius;
            const fork = small && diamond;
            const axle = [x,axleY,z];
            // A trailing nose-wheel fork is distinct from the straight
            // telescoping leg on the high-wing trainers.
            const knee = fork ? [x, mix(anchor[1],axleY,.35),anchor[2]] : axle;
            if (fork) {
                const joint = [x,axleY+1.03*radius,z+.85*radius];
                rod("Nose gear brace",knee,joint,radius*.21,metal);
                for (const sign of [-1,1]) {
                    const xx=sign*.37*radius;
                    rod("Nose fork",[xx,joint[1],joint[2]],[xx,axleY,z],radius*.115,metal);
                }
            }
            const leg = rod(`${name} leg`,anchor,knee,radius*(pistonNose ? .23 : .15),shapedCabin && !small ? paint : metal);
            if (shapedCabin && !small) leg.scale.z = highWing ? 2.25 : 1.75;
            if (shapedCabin && small) {
                const lower = anchor.map((v,i)=>mix(v,knee[i],.66));
                rod("Nose strut sleeve",anchor,lower,radius*.341,paint);
            }
            if (pusher) rod(`${name} brace`, [anchor[0], anchor[1], anchor[2] - R * .66],
                anchor.map((n, i) => mix(n, [x, axleY, z][i], .55)), radius * .085, metal);
            if (p.wheelFairings && !tailwheel) {
                // Wheel spats bulge near the tyre, taper to a raised trailing
                // point and leave the lower tread clear of the fairing.
                const fairing = mesh(`${name} wheel fairing`,surface(segments(input,24),segments(input,16),(u,v) => {
                    const t = v*Math.PI*2, r = radius*Math.sqrt(Math.max(0,1-(2*u-1)**2))*(1.36-.8*u);
                    return [r*.63*Math.cos(t),radius*(.37+.17*u)+r*(Math.sin(t)<0 ? .64 : .78)*Math.sin(t),radius*(1.36-3.59*u)];
                }),paint);
                fairing.position.set(x,axleY,z);
            }
            buildWheel(input, mesh, name, x, axleY, z, radius, radius * .65, dark, metal);
        }
        const track = p.gearTrack ? p.gearTrack/2 : Math.max(R * 1.15, p.span * 0.085);
        gear("Port main gear", track, mainZ);
        gear("Starboard main gear", -track, mainZ);
        gear(p.gearStyle === "taildragger" ? "Tail gear" : "Nose gear", 0, p.gearStyle === "taildragger" ? -L * 0.4 : noseGearZ, true);
    }

    root.updateMatrixWorld(true);
    const bounds = visibleVehicleBounds(root);
    const size = bounds.getSize(new THREE.Vector3());
    const wingBounds = new THREE.Box3();
    for (const object of root.children) {
        if (/^(Wing |Winglet |Blended winglet |Lower winglet |Raked tip )/.test(object.name)) wingBounds.expandByObject(object);
    }
    const wingspan = wingBounds.getSize(new THREE.Vector3()).x;
    let triangles = 0;
    root.traverse(object => { if (object.isMesh && !object.userData.thermalOnly) triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3; });
    // Scale the published gross reference area for the ogival planform.
    const area = !p.wings ? 0 : ogival ? p.span*p.rootChord*(358.25/(25.56*27.66)+(p.taper-.06)/2) :
        p.wingPlanform === "flying" ? p.span * L * 0.48 : (p.biplane ? 2 : 1) * p.span * p.rootChord / 2 *
        (p.wingPlanform === "cranked" ? 1.65 * 0.34 + (0.65 + p.taper) * 0.66 : p.wingPlanform === "semi" ? 1.5 + p.taper / 2 : 1 + p.taper);
    const wingLight = side => {
        const lens = root.getObjectByName(`Navigation lens ${side}`);
        if (lens) return lens.position.toArray();
        const wing = root.getObjectByName(`Wing ${side}`);
        if (!wing) return null;
        const box = new THREE.Box3().setFromObject(wing), x = side > 0 ? box.max.x : box.min.x;
        const points = wing.geometry.attributes.position, center = new THREE.Vector3(); let count = 0;
        for (let i = 0; i < points.count; i++) if (Math.abs(points.getX(i)-x)<0.001) {center.add(new THREE.Vector3().fromBufferAttribute(points,i));count++;}
        return center.divideScalar(Math.max(1,count)).toArray();
    };
    const landing = side => {
        const x = Math.min(p.span * 0.3, Math.max(R * 1.15, p.span * 0.07));
        const sweepX = ogival ? p.span/2*ogivalSweep(x*2/p.span) : x;
        return [side*x, wingY+Math.tan(p.dihedral*rad)*x, wingZ+p.rootChord/4-Math.tan(p.sweep*rad)*sweepX];
    };
    const lightAnchors = {leftWing: wingLight(1),rightWing: wingLight(-1), wingLamps, tipLandings, wingAft, highWingLanding, highWingTaxi,
        cabinLeft: sidePoint(0.24,H*0.1,1,R*0.025),cabinRight: sidePoint(0.24,H*0.1,-1,R*0.025),
        tail: tailLight ?? bodyPoint(0.993,Math.PI/2,R*0.01),upper:finBeacon ?? bodyPoint(0.44,Math.PI/2,R*0.025),lower:bodyPoint(0.50,-Math.PI/2,R*0.025),
        nose:bodyPoint(p.cabinStyle==="cirrus" ? .059 : .08,-Math.PI/2,R*0.025),gear:[0,-H-p.gearHeight*0.65,noseGearZ],leftLanding:landing(1),rightLanding:landing(-1)};
    return {root, propellers, bounds, thermalAnchors, lightAnchors, wingGrids, brandSurface:(u,level,side)=>sidePoint(THREE.MathUtils.clamp(u,0.02,0.98),H*level,side,R*0.012), stats: {triangles, size, wingspan, area, aspectRatio: area ? p.span ** 2 / area : 0}};
}

export function disposeAircraft(root) {
    const geometries = new Set(), materials = new Set();
    root.traverse(object => {
        if (object.isSkinnedMesh) object.skeleton.dispose();
        if (object.geometry) geometries.add(object.geometry);
        for (const mat of Array.isArray(object.material) ? object.material : [object.material]) if (mat) materials.add(mat);
    });
    for (const geometry of geometries) geometry.dispose();
    const textures=new Set();
    materials.forEach(material => {for(const value of Object.values(material))if(value?.isTexture)textures.add(value);material.dispose();});
    for (const texture of textures) texture.dispose();
    root.removeFromParent();
}
