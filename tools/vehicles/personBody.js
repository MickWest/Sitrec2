// The measured body of the Person: unpacks the shape data once, then makes a body of any height, weight,
// muscle, age and sex. Lengths are in meters, +Y up, +Z forward and +X to the left of the person.
import {unzlibSync} from "three/addons/libs/fflate.module.js";
import {MathUtils} from "three";
import {buildShares, MUSCLE_STEPS, WEIGHT_STEPS} from "./personBuild.js";
import {neighbors} from "./personMesh.js";

const {clamp, lerp, smoothstep} = MathUtils;
let source, body;
/** The data loads with loadShape(). It is too large for the startup bundle. */
export function setPersonBodyData(data) {source = data;}
export const hasPersonBody = () => !!source;

function unpack() {
    const {step, channels, joints, bones, firstSide, bodyMassIndex, parts, data} = source;
    const bytes = unzlibSync(Uint8Array.from(atob(data), c => c.charCodeAt(0)));
    let at = 0;
    const take = n => bytes.subarray(at, at += n);
    // Each number is in two streams: the low bytes, then the high bytes. The lowest bit holds the sign.
    const numbers = n => {
        const low = take(n), high = take(n), out = new Int32Array(n);
        for (let i = 0; i < n; i++) {const v = low[i] + high[i] * 256; out[i] = v & 1 ? -(v + 1) / 2 : v / 2;}
        return out;
    };
    const names = ["base", ...channels];
    const jointShapes = Object.fromEntries(names.map(name => [name, numbers(joints.length * 3)]));
    const sides = bones.length - firstSide, mirrorBone = b => b < firstSide ? b : b < firstSide + sides ? b + sides : b - sides;
    const surfaces = {};
    for (const [name, {vertices, faces}] of Object.entries(parts)) {
        const quads = numbers(faces * 4);
        for (let i = 0, last = 0; i < quads.length; i += 4) {
            last = quads[i] += last;
            quads[i + 1] += quads[i]; quads[i + 2] += quads[i + 1]; quads[i + 3] += quads[i + 2];
        }
        const before = Array.from({length: vertices}, () => new Set());
        for (let i = 0; i < quads.length; i += 4) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++)
            if (quads[i + b] < quads[i + a]) before[quads[i + a]].add(quads[i + b]);
        const near = before.map(set => [...set]);
        const shapes = Object.fromEntries(names.map(channel => {
            const out = new Int16Array(vertices * 3);
            for (let k = 0; k < 3; k++) {
                const change = numbers(vertices);
                for (let i = 0; i < vertices; i++) {
                    let sum = 0;
                    for (const j of near[i]) sum += out[j * 3 + k];
                    out[i * 3 + k] = change[i] + (near[i].length ? Math.round(sum / near[i].length) : 0);
                }
            }
            return [channel, out];
        }));
        const bone = take(vertices * 4), share = take(vertices * 4);
        const open = name === "skin" ? take(vertices) : null, lips = name === "skin" ? take(vertices) : null;
        // The other half: a vertex on the middle line is its own mirror image.
        const twin = new Int32Array(vertices);
        let count = vertices;
        for (let i = 0; i < vertices; i++) twin[i] = shapes.base[i * 3] === 0 ? i : count++;
        const all = new Uint32Array(quads.length * 2), skinIndex = new Uint8Array(count * 4), skinWeight = new Float32Array(count * 4);
        all.set(quads);
        for (let i = 0; i < quads.length; i += 4) for (let k = 0; k < 4; k++) all[quads.length + i + k] = twin[quads[i + 3 - k]];
        const both = values => {
            if (!values) return null;
            const out = new Float32Array(count);
            values.forEach((v, i) => {out[i] = out[twin[i]] = v / 255;});
            return out;
        };
        for (let i = 0; i < vertices; i++) for (let k = 0; k < 4; k++) {
            const b = bone[i + k * vertices], w = share[i + k * vertices] / 255;
            skinIndex[i * 4 + k] = b; skinWeight[i * 4 + k] = w;
            if (twin[i] !== i) {skinIndex[twin[i] * 4 + k] = mirrorBone(b); skinWeight[twin[i] * 4 + k] = w;}
        }
        surfaces[name] = {half: vertices, count, shapes, twin, quads: all, skinIndex, skinWeight, open: both(open), lips: both(lips)};
    }
    return {step, jointNames: joints, jointShapes, bones, firstSide, sides, surfaces, bodyMassIndex};
}
export function personBody() {
    if (!source) throw new Error("The body of the Person is not loaded: call loadShape() first, or import allShapes.js.");
    return body ??= unpack();
}

const shareOf = (steps, value) => {
    let i = 0;
    while (i < steps.length - 2 && value > steps[i + 1]) i++;
    return [i, (value - steps[i]) / (steps[i + 1] - steps[i])];
};
function massIndex(table, muscle, weight) {
    const [i, s] = shareOf(MUSCLE_STEPS, muscle), [j, t] = shareOf(WEIGHT_STEPS, weight);
    return lerp(lerp(table[i][j], table[i][j + 1], t), lerp(table[i + 1][j], table[i + 1][j + 1], t), s);
}
/** The place on the weight scale of the shapes where the body has this mass. Fat replaces muscle in a body that is too heavy for it. */
export function solveBuild({sex, age, height, weight, muscle}) {
    const {bodyMassIndex} = personBody(), old = clamp((age - 25) / 65, 0, 1), [young, aged] = bodyMassIndex[sex];
    const wanted = weight / height ** 2, index = (m, w) => lerp(massIndex(young, m, w), massIndex(aged, m, w), old);
    let m = muscle;
    while (m > 0 && index(m, 1.1) < wanted) m = Math.max(0, m - .02);
    let low = 0, high = 1.25;
    for (let i = 0; i < 24; i++) {const w = (low + high) / 2; if (index(m, w) < wanted) low = w; else high = w;}
    return {muscle: m, weight: (low + high) / 2, old, massIndex: wanted};
}

// A face from a number. Face 1 is the average of all the source faces.
const FACE = {headRound: .5, headSquare: .4, headWide: .3, brow: .35, noseWide: .4, noseLong: .4, noseDeep: .35, noseHump: .45, noseUp: .4,
    chinForward: .45, chinWide: .45, chinLong: .35, mouthWide: .3, mouthUp: .15, lipsFull: .35, cheekBones: .45, cheeksFull: .4, browLow: .35, earsOut: .4, eyesLarge: .2};
// The mouth of the source face turns down a little.
const CALM = .45;
function faceShares(face) {
    if (face <= 1) return {mouthUp: CALM};
    let state = face * 7919 + 13;
    const random = () => {state = Math.imul(state ^ state >>> 15, 1 | state) + 0x6d2b79f5 | 0; const t = state ^ state >>> 13; return ((t ^ t >>> 16) >>> 0) / 4294967296;};
    for (let i = 0; i < 4; i++) random();
    const cut = [random(), random()].sort((a, b) => a - b), [a, b, c] = [cut[0], cut[1] - cut[0], 1 - cut[1]];
    const shares = {faceA: a - c, faceB: b - c};
    for (const [name, size] of Object.entries(FACE)) shares[name] = size * (random() + random() + random() - 1.5) / .75;
    shares.mouthUp += CALM;
    return shares;
}

/** The body at rest, with the arms away from the sides: joints, surfaces and bones. `sole` is the thickness under the foot. */
export function shapeBody(p, sole = 0) {
    const {step, jointNames, jointShapes, bones, firstSide, sides, surfaces} = personBody(), build = solveBuild(p);
    const shares = {...faceShares(p.face), female: p.sex === "female" ? 1 : 0, [`${p.sex}Old`]: build.old};
    for (const [name, share] of Object.entries(buildShares(build.muscle, build.weight))) shares[`${p.sex}_${name}`] = share;
    const blend = (shapes, list) => {
        const out = Float32Array.from(shapes.base);
        for (const [name, share] of Object.entries(list)) if (share) {const s = shapes[name]; for (let i = 0; i < out.length; i++) out[i] += share * s[i];}
        return out;
    };
    // From the ground under the foot to the top of the skull. Short and tall people have different proportions,
    // so use the measured short and tall bodies first, and scale only the part that is left.
    const tall = p.height - sole, reach = list => {
        const foot = blend(surfaces.suit.shapes, list), skin = blend(surfaces.skin.shapes, list);
        let low = Infinity, high = -Infinity;
        for (let i = 1; i < foot.length; i += 3) low = Math.min(low, foot[i]);
        for (let i = 1; i < skin.length; i += 3) high = Math.max(high, skin[i]);
        return {low, size: (high - low) * step};
    };
    const plain = reach(shares).size, way = tall > plain ? "Tall" : "Short", end = reach({...shares, [p.sex + way]: 1}).size;
    shares[p.sex + way] = clamp((tall - plain) / (end - plain), 0, 1);
    const {low, size} = reach(shares), scale = step * tall / size;
    const place = (out, x, y, z, i) => {out[i * 3] = x * scale; out[i * 3 + 1] = (y - low) * scale + sole; out[i * 3 + 2] = z * scale;};
    const joints = {}, points = blend(jointShapes, shares);
    jointNames.forEach((name, i) => {joints[name] = [points[i * 3] * scale, (points[i * 3 + 1] - low) * scale + sole, points[i * 3 + 2] * scale];});
    const parts = {};
    for (const [name, surface] of Object.entries(surfaces)) {
        const halfway = blend(surface.shapes, shares), out = new Float32Array(surface.count * 3);
        for (let i = 0; i < surface.half; i++) {
            const x = halfway[i * 3], y = halfway[i * 3 + 1], z = halfway[i * 3 + 2], twin = surface.twin[i];
            place(out, twin === i ? 0 : x, y, z, i);
            if (twin !== i) place(out, -x, y, z, twin);
        }
        parts[name] = {...surface, position: out};
    }
    if (p.sex === "male") shapeChest(parts.suit, joints, p.height, build);
    return {...build, scale: scale / step, joints, parts, bones, firstSide, sides};
}

// The source gives a man round, low fullness on the chest. Stretch a flat sheet across it from the parts around it, then
// lay two broad plates of muscle on that: fullest high up, flat in front, with a short soft step at the lower edge.
function shapeChest(suit, joints, height, build) {
    const P = suit.position, {start, list} = suit.near ??= neighbors(suit.quads, suit.count), s = height / 1.83, fold = .728 * height, share = new Float32Array(suit.count);
    for (let i = 0; i < suit.count; i++) {
        const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2];
        if (z < joints.chest[2]) continue;
        share[i] = smoothstep(y, fold - .105 * s, fold - .050 * s) * (1 - smoothstep(y, fold + .025 * s, fold + .085 * s)) * (1 - smoothstep(x, .125 * s, .170 * s));
    }
    for (let round = 0; round < 36; round++) for (let i = 0; i < suit.count; i++) {
        if (!share[i]) continue;
        let sum = 0;
        for (let t = start[i]; t < start[i + 1]; t++) sum += P[list[t] * 3 + 2];
        P[i * 3 + 2] += share[i] * (sum / (start[i + 1] - start[i]) - P[i * 3 + 2]);
    }
    const deep = (.013 + .015 * build.muscle) * s;
    for (let i = 0; i < suit.count; i++) {
        if (P[i * 3 + 2] < joints.chest[2]) continue;
        const x = Math.abs(P[i * 3]) / s, y = (P[i * 3 + 1] - fold) / s;
        // The lower edge rises toward the armpit.
        const low = y - .10 * Math.max(0, x - .07), plate = smoothstep(low, -.040, .022) * (1 - smoothstep(low, .030, .110)) * smoothstep(x, -.010, .040) * (1 - smoothstep(x, .095, .160));
        P[i * 3 + 2] += deep * plate;
    }
}
