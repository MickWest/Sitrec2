// Makes tools/vehicles/personBodyData.js, the measured body of the Person in the Object Designer.
//
//   node scripts/generatePersonBody.mjs <folder>            use the files in the folder
//   node scripts/generatePersonBody.mjs <folder> --fetch    download the missing ones first
//
// The source is the base mesh, the skeleton and the shape targets of MakeHuman (makehumancommunity.org),
// at the commit below. Their license is CC0 1.0 (section C of LICENSE.md in that repository).
// This script is Sitrec's own reader of those data files. It has no MakeHuman code.
//
// The mesh and all these targets are symmetric, so the file keeps one half. It keeps only what an outfit
// can show: head, neck, arms, hands and legs, and the close-fitting suit from which garments are made.
import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {deflateSync} from "node:zlib";
import path from "node:path";
import {buildShares, MUSCLE_STEPS, WEIGHT_STEPS} from "../tools/vehicles/personBuild.js";

const COMMIT = "a8bc2d54ff0ac92e78ff71431b1023eda42bf482";
const folder = process.argv[2];
if (!folder) throw new Error("Give the folder for the MakeHuman data files.");

const SEXES = ["male", "female"], FACES = ["caucasian", "african", "asian"];
// The four extreme builds. The average of the source files is the zero of every channel.
const BUILDS = {thin: "minmuscle-minweight", fat: "minmuscle-maxweight", lean: "maxmuscle-minweight", strong: "maxmuscle-maxweight"};
const local = {
    headRound: "head/head-round", headSquare: "head/head-square", headWide: "head/head-scale-horiz-incr",
    brow: "forehead/forehead-nubian-incr", noseWide: "nose/nose-scale-horiz-incr", noseLong: "nose/nose-scale-vert-incr",
    noseDeep: "nose/nose-scale-depth-incr", noseHump: "nose/nose-hump-incr", noseUp: "nose/nose-point-up",
    chinForward: "chin/chin-prominent-incr", chinWide: "chin/chin-width-incr", chinLong: "chin/chin-height-incr",
    mouthWide: "mouth/mouth-scale-horiz-incr", mouthUp: "mouth/mouth-angles-up", lipsFull: ["mouth/mouth-upperlip-volume-incr", "mouth/mouth-lowerlip-volume-incr"],
    cheekBones: ["cheek/l-cheek-bones-incr", "cheek/r-cheek-bones-incr"], cheeksFull: ["cheek/l-cheek-volume-incr", "cheek/r-cheek-volume-incr"],
    browLow: "eyebrows/eyebrows-trans-down", earsOut: ["ears/l-ear-wing-incr", "ears/r-ear-wing-incr"],
    eyesLarge: ["eyes/l-eye-scale-incr", "eyes/r-eye-scale-incr"],
};
const targetFiles = [
    ...SEXES.flatMap(sex => ["young", "old"].flatMap(age => FACES.map(face => `macrodetails/${face}-${sex}-${age}`))),
    ...SEXES.flatMap(sex => Object.values(BUILDS).map(build => `macrodetails/universal-${sex}-young-${build}`)),
    ...SEXES.flatMap(sex => ["min", "max"].map(size => `macrodetails/height/${sex}-young-averagemuscle-averageweight-${size}height`)),
    ...Object.values(local).flat(),
];

if (process.argv.includes("--fetch")) {
    const base = `https://raw.githubusercontent.com/makehumancommunity/makehuman/${COMMIT}/makehuman/data/`;
    for (const file of ["3dobjs/base.obj", "rigs/default.mhskel", "rigs/default_weights.mhw", ...targetFiles.map(t => `targets/${t}.target`)]) {
        const to = path.join(folder, file);
        if (existsSync(to)) continue;
        const answer = await fetch(base + file);
        if (!answer.ok) throw new Error(`${file}: HTTP ${answer.status}`);
        mkdirSync(path.dirname(to), {recursive: true});
        writeFileSync(to, Buffer.from(await answer.arrayBuffer()));
        await new Promise(done => setTimeout(done, 150));
    }
}
const read = file => readFileSync(path.join(folder, file), "utf8");

// ---- The source files. MakeHuman uses decimeters, with +Y up, +Z forward and +X to the left of the person.
const V = [], groups = {};
for (const line of read("3dobjs/base.obj").split("\n")) {
    const [kind, ...rest] = line.trim().split(/\s+/);
    if (kind === "v") V.push(rest.slice(0, 3).map(Number));
    else if (kind === "g") groups.current = groups[rest[0]] ??= [];
    else if (kind === "f") groups.current.push(rest.map(corner => parseInt(corner) - 1));
}
// The source is symmetric to its last decimal place. Points this close to the middle belong exactly on it.
const onMiddle = v => Math.abs(V[v][0]) < .002;
const zeros = () => new Float64Array(V.length * 3);
function target(name) {
    const out = zeros();
    for (const line of read(`targets/${name}.target`).split("\n")) {
        const words = line.trim().split(/\s+/);
        if (words.length === 4 && words[0] !== "#") for (let k = 0; k < 3; k++) out[+words[0] * 3 + k] = k === 0 && onMiddle(+words[0]) ? 0 : +words[k + 1];
    }
    return out;
}
const mix = (...terms) => {
    const out = zeros();
    for (const [values, share] of terms) for (let i = 0; i < out.length; i++) out[i] += values[i] * share;
    return out;
};
const base = Float64Array.from(V.flat());
V.forEach((_, v) => {if (onMiddle(v)) base[v * 3] = 0;});

// ---- The channels: each one is a change of every vertex, in proportion to a weight.
const faceMean = (sex, age) => mix(...FACES.map(face => [target(`macrodetails/${face}-${sex}-${age}`), 1 / 3]));
const young = Object.fromEntries(SEXES.map(sex => [sex, faceMean(sex, "young")]));
const zero = mix([base, 1], [young.male, 1]);
const channels = {female: mix([young.female, 1], [young.male, -1])};
for (const sex of SEXES) {
    channels[`${sex}Old`] = mix([faceMean(sex, "old"), 1], [young[sex], -1]);
    for (const [name, build] of Object.entries(BUILDS)) channels[`${sex}_${name}`] = target(`macrodetails/universal-${sex}-young-${build}`);
    for (const [name, size] of [["Short", "min"], ["Tall", "max"]])
        channels[sex + name] = target(`macrodetails/height/${sex}-young-averagemuscle-averageweight-${size}height`);
}
for (const face of FACES.slice(1)) channels[face === "african" ? "faceA" : "faceB"] =
    mix(...SEXES.flatMap(sex => [[target(`macrodetails/${face}-${sex}-young`), .5], [young[sex], -.5]]));
for (const [name, files] of Object.entries(local)) channels[name] = mix(...[files].flat().map(file => [target(file), 1]));

// ---- The body mass index of the closed mesh, at a density of 1 kg per liter, for the weight control.
// Rows: muscle 0 to 1 in quarters. Columns: the weight coordinate of buildShares().
const body = groups.body, bodyVertices = [...new Set(body.flat())];
function massIndex(P) {
    let volume = 0, low = Infinity, high = -Infinity;
    for (const [a, b, c, d] of body) for (const [i, j, k] of [[a, b, c], [a, c, d]]) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = [i, j, k].flatMap(v => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
        volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }
    for (const v of bodyVertices) {low = Math.min(low, P[v * 3 + 1]); high = Math.max(high, P[v * 3 + 1]);}
    return volume / ((high - low) / 10) ** 2;
}
const bodyMassIndex = Object.fromEntries(SEXES.map(sex => [sex, [0, 1].map(old => MUSCLE_STEPS.map(muscle => WEIGHT_STEPS.map(weight =>
    +massIndex(mix([zero, 1], [channels.female, sex === "female" ? 1 : 0], [channels[`${sex}Old`], old],
        ...Object.entries(buildShares(muscle, weight)).map(([name, share]) => [channels[`${sex}_${name}`], share]))).toFixed(2))))]));

// ---- The skeleton, reduced to the joints that the Person rig moves.
const skeleton = JSON.parse(read("rigs/default.mhskel")), weights = JSON.parse(read("rigs/default_weights.mhw")).weights;
const middle = name => skeleton.joints[name];
const head = bone => middle(skeleton.bones[bone].head), tail = bone => middle(skeleton.bones[bone].tail);
const fingers = [1, 2, 3, 4, 5].flatMap(finger => [1, 2, 3].map(link => `finger${finger}-${link}`));
const JOINTS = {
    hips: tail("root"), waist: head("spine04"), chest: head("spine02"), neck: head("neck01"), head: head("head"), crown: tail("head"),
    clavicle: head("clavicle.L"), shoulder: head("upperarm01.L"), upperArm: head("upperarm02.L"), elbow: head("lowerarm01.L"),
    foreArm: head("lowerarm02.L"), wrist: head("wrist.L"),
    ...Object.fromEntries(fingers.map(name => [name, head(name + ".L")])),
    ...Object.fromEntries([1, 2, 3, 4, 5].map(finger => [`finger${finger}-4`, tail(`finger${finger}-3.L`)])),
    hip: head("upperleg01.L"), knee: head("lowerleg01.L"), ankle: head("foot.L"), ball: head("toe1-1.L"),
    eye: [...new Set(groups["helper-l-eye"].flat())],
};
const BONES = ["hips", "waist", "chest", "neck", "head", "clavicle", "shoulder", "upperArm", "elbow", "foreArm", "wrist", ...fingers, "hip", "knee", "ankle"];
function boneOf(name) {
    const plain = name.replace(/\.[LR]$/, "");
    if (/^(root|pelvis|spine05)/.test(plain)) return "hips";
    if (/^spine0[34]/.test(plain)) return "waist";
    if (/^(spine0[12]|breast)/.test(plain)) return "chest";
    if (/^neck/.test(plain)) return "neck";
    return {clavicle: "clavicle", shoulder01: "clavicle", upperarm01: "shoulder", upperarm02: "upperArm", lowerarm01: "elbow", lowerarm02: "foreArm",
        wrist: "wrist", upperleg01: "hip", upperleg02: "hip", lowerleg01: "knee", lowerleg02: "knee"}[plain] ??
        (/^metacarpal/.test(plain) ? "wrist" : /^finger/.test(plain) ? plain : /^(foot|toe)/.test(plain) ? "ankle" : "head");
}
const FIRST_SIDE = BONES.indexOf("clavicle"), SIDE_COUNT = BONES.length - FIRST_SIDE;
const influences = V.map(() => new Map());
for (const [name, list] of Object.entries(weights)) {
    let bone = BONES.indexOf(boneOf(name));
    // The bones of the right side follow those of the left side.
    if (bone >= FIRST_SIDE && name.endsWith(".R")) bone += SIDE_COUNT;
    for (const [v, w] of list) influences[v].set(bone, (influences[v].get(bone) ?? 0) + w);
}
const strongest = v => [...influences[v]].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

// ---- How open to the sky each point of the skin is, from rays to the default body. Shades ears, nostrils and eyelids,
// and finds the inside of the mouth, which never shows.
const triangles = body.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);
const point = v => [zero[v * 3], zero[v * 3 + 1], zero[v * 3 + 2]];
function tree(list) {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const t of list) for (const v of t) point(v).forEach((n, k) => {low[k] = Math.min(low[k], n); high[k] = Math.max(high[k], n);});
    if (list.length <= 6) return {low, high, list};
    const axis = [0, 1, 2].sort((a, b) => high[b] - low[b] - high[a] + low[a])[0];
    const sorted = [...list].sort((s, t) => s.reduce((n, v) => n + zero[v * 3 + axis], 0) - t.reduce((n, v) => n + zero[v * 3 + axis], 0));
    return {low, high, a: tree(sorted.slice(0, sorted.length >> 1)), b: tree(sorted.slice(sorted.length >> 1))};
}
const bounds = tree(triangles);
const sub = (a, b) => a.map((n, k) => n - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => {const n = Math.hypot(...a) || 1; return a.map(x => x / n);};
function blocked(node, from, way, reach) {
    let near = 0, far = reach;
    for (let k = 0; k < 3; k++) {
        const s = (node.low[k] - from[k]) / way[k], t = (node.high[k] - from[k]) / way[k];
        near = Math.max(near, Math.min(s, t)); far = Math.min(far, Math.max(s, t));
    }
    if (near > far) return false;
    if (!node.list) return blocked(node.a, from, way, reach) || blocked(node.b, from, way, reach);
    return node.list.some(t => {
        const [A, B, C] = t.map(point), e = sub(B, A), f = sub(C, A), p = cross(way, f), det = dot(e, p);
        if (Math.abs(det) < 1e-12) return false;
        const s = sub(from, A), u = dot(s, p) / det, q = cross(s, e), v = dot(way, q) / det, d = dot(f, q) / det;
        return u >= 0 && v >= 0 && u + v <= 1 && d > 1e-4 && d < reach;
    });
}
const normals = zeros();
for (const [a, b, c] of triangles) cross(sub(point(b), point(a)), sub(point(c), point(a))).forEach((n, k) => {for (const v of [a, b, c]) normals[v * 3 + k] += n;});
const RAYS = Array.from({length: 96}, (_, i) => {
    const y = 1 - (2 * i + 1) / 96, r = Math.sqrt(1 - y * y), angle = i * 2.399963;
    return [r * Math.cos(angle), y, r * Math.sin(angle)];
});
function openness(v) {
    const n = unit([...normals.slice(v * 3, v * 3 + 3)]), from = point(v).map((x, k) => x + n[k] * .012);
    let open = 0, all = 0;
    for (const way of RAYS) {
        const share = dot(way, n);
        if (share < .05) continue;
        all += share;
        if (!blocked(bounds, from, way, 3)) open += share;
    }
    return open / all;
}

// ---- The source suit floats about 6 mm outside the skin, which adds 4 cm to every girth. Put it on the skin: each of its
// points becomes a fixed mix of the three corners of the nearest face, so it stays there in every shape. The feet keep the smooth suit.
const suitVertices = [...new Set(groups["helper-tights"].flat())], onSkin = [];
function nearest(p) {
    let best = {far: Infinity};
    const visit = node => {
        const gap = Math.hypot(...[0, 1, 2].map(k => Math.max(node.low[k] - p[k], 0, p[k] - node.high[k])));
        if (gap >= best.far) return;
        if (!node.list) {visit(node.a); visit(node.b); return;}
        for (const t of node.list) {
            // The nearest point of a face, from the usual test of its corners, edges and inside.
            const [A, B, C] = t.map(point), ab = sub(B, A), ac = sub(C, A), ap = sub(p, A), d1 = dot(ab, ap), d2 = dot(ac, ap);
            const bp = sub(p, B), d3 = dot(ab, bp), d4 = dot(ac, bp), cp = sub(p, C), d5 = dot(ab, cp), d6 = dot(ac, cp);
            const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;
            let w;
            if (d1 <= 0 && d2 <= 0) w = [1, 0, 0];
            else if (d3 >= 0 && d4 <= d3) w = [0, 1, 0];
            else if (d6 >= 0 && d5 <= d6) w = [0, 0, 1];
            else if (vc <= 0 && d1 >= 0 && d3 <= 0) {const u = d1 / (d1 - d3); w = [1 - u, u, 0];}
            else if (vb <= 0 && d2 >= 0 && d6 <= 0) {const u = d2 / (d2 - d6); w = [1 - u, 0, u];}
            else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {const u = (d4 - d3) / (d4 - d3 + d5 - d6); w = [0, 1 - u, u];}
            else {const n = va + vb + vc; w = [va / n, vb / n, vc / n];}
            const far = Math.hypot(...[0, 1, 2].map(k => A[k] * w[0] + B[k] * w[1] + C[k] * w[2] - p[k]));
            if (far < best.far) best = {far, t, w};
        }
    };
    visit(bounds);
    return best;
}
for (const v of suitVertices) {
    const foot = influences[v].get(BONES.indexOf("ankle")) ?? influences[v].get(BONES.indexOf("ankle") + SIDE_COUNT) ?? 0, share = .9 * Math.max(0, 1 - 2 * foot);
    if (share) onSkin.push([v, nearest(point(v)), share]);
}
for (const values of [zero, ...Object.values(channels)]) {
    const moved = onSkin.map(([v, {t, w}, share]) => [0, 1, 2].map(k => values[v * 3 + k] * (1 - share) + share * t.reduce((sum, u, j) => sum + values[u * 3 + k] * w[j], 0)));
    onSkin.forEach(([v], i) => {for (let k = 0; k < 3; k++) values[v * 3 + k] = k === 0 && onMiddle(v) ? 0 : moved[i][k];});
}

// ---- Choose the parts to keep.
const HEAD = BONES.indexOf("head"), NECK = BONES.indexOf("neck"), HIP = BONES.indexOf("hip"), KNEE = BONES.indexOf("knee"), ANKLE = BONES.indexOf("ankle"), WRIST = BONES.indexOf("wrist");
const half = v => onMiddle(v) || V[v][0] > 0;
const open = new Map();
function wantsSkin(v) {
    const bone = strongest(v), y = V[v][1];
    if (bone === HEAD || bone === NECK) {
        if (!open.has(v)) open.set(v, openness(v));
        return open.get(v) > .012;
    }
    if (bone === ANKLE) return y > -7.75;
    if (bone === HIP) return y < -.4;
    if (bone === KNEE || (bone >= FIRST_SIDE && bone < HIP)) return true;
    return y > 4.2 && bone < FIRST_SIDE;
}
const lashes = [...groups["helper-l-eyelashes-1"], ...groups["helper-l-eyelashes-2"]];
const parts = {
    skin: body.filter(face => face.every(v => half(v) && wantsSkin(v))),
    suit: groups["helper-tights"].filter(face => face.every(half)),
    lash: lashes,
};

// ---- Pack. Neighbors move together, so each value is stored as its difference from the neighbors before it.
const STEP = .001;                       // decimeters: a tenth of a millimeter
const streams = [];
const zigzag = n => n < 0 ? -2 * n - 1 : 2 * n;
function pack(values) {
    const low = new Uint8Array(values.length), high = new Uint8Array(values.length);
    values.forEach((value, i) => {
        const n = zigzag(value);
        if (n > 65535) throw new Error("A packed value is too large.");
        low[i] = n & 255; high[i] = n >> 8;
    });
    streams.push(low, high);
}
const header = {step: STEP / 10, channels: Object.keys(channels), joints: Object.keys(JOINTS), bones: BONES, firstSide: FIRST_SIDE, bodyMassIndex, parts: {}};

const jointPoint = (values, list) => [0, 1, 2].map(k => list.reduce((sum, v) => sum + values[v * 3 + k], 0) / list.length);
for (const values of [zero, ...Object.values(channels)]) pack(Object.values(JOINTS).flatMap(list => jointPoint(values, list).map(n => Math.round(n / STEP))));

for (const [name, faces] of Object.entries(parts)) {
    // Number the vertices in the order that a walk over the surface reaches them.
    const around = new Map();
    for (const face of faces) for (const v of face) {
        if (!around.has(v)) around.set(v, new Set());
        for (const u of face) if (u !== v) around.get(v).add(u);
    }
    const order = [], seen = new Set();
    for (const start of around.keys()) {
        if (seen.has(start)) continue;
        seen.add(start); order.push(start);
        for (let i = order.length - 1; i < order.length; i++) for (const u of around.get(order[i])) if (!seen.has(u)) {seen.add(u); order.push(u);}
    }
    const number = new Map(order.map((v, i) => [v, i]));
    const list = faces.map(face => face.map(v => number.get(v))).sort((a, b) => Math.min(...a) - Math.min(...b));
    header.parts[name] = {vertices: order.length, faces: list.length};
    let last = 0;
    pack(list.flatMap(face => {const start = last; last = face[0]; return [face[0] - start, face[1] - face[0], face[2] - face[1], face[3] - face[2]];}));
    const before = order.map(() => new Set());
    for (const face of list) for (const a of face) for (const b of face) if (b < a) before[a].add(b);
    for (const values of [zero, ...Object.values(channels)]) {
        const steps = order.map(v => [0, 1, 2].map(k => Math.round(values[v * 3 + k] / STEP)));
        for (let k = 0; k < 3; k++) pack(steps.map((step, i) => {
            const near = [...before[i]];
            return step[k] - (near.length ? Math.round(near.reduce((sum, j) => sum + steps[j][k], 0) / near.length) : 0);
        }));
    }
    // Up to four bones for each vertex. The lashes and the head move as one.
    const bone = new Uint8Array(order.length * 4), share = new Uint8Array(order.length * 4);
    order.forEach((v, i) => {
        const four = [...influences[v]].sort((a, b) => b[1] - a[1]).slice(0, 4).filter(([, w]) => w > .004);
        if (!four.length || name === "lash") four.splice(0, 4, [HEAD, 1]);
        const total = four.reduce((sum, [, w]) => sum + w, 0);
        four.forEach(([b, w], k) => {bone[i + k * order.length] = b; share[i + k * order.length] = Math.round(255 * w / total);});
    });
    streams.push(bone, share);
    if (name === "skin") {
        const lips = channels.lipsFull;
        const size = v => Math.hypot(lips[v * 3], lips[v * 3 + 1], lips[v * 3 + 2]), most = Math.max(...order.map(size));
        streams.push(Uint8Array.from(order, v => Math.round(255 * (open.get(v) ?? openness(v)))), Uint8Array.from(order, v => Math.round(255 * size(v) / most)));
    }
}
const plain = Buffer.concat(streams.map(stream => Buffer.from(stream)));
const data = deflateSync(plain, {level: 9}).toString("base64");
const file = path.join("tools", "vehicles", "personBodyData.js");
writeFileSync(file, `// Generated by scripts/generatePersonBody.mjs. Do not edit.
// Body shapes from MakeHuman (makehumancommunity.org), CC0 1.0. personBody.js reads them.
export const personBodyData = ${JSON.stringify(header).replace(/"(\w+)":/g, "$1:")};
personBodyData.data = "${data}";
`);
console.log(file, header.parts, Object.keys(channels).length, "channels", plain.length, "bytes plain,", data.length, "characters packed");
console.log(JSON.stringify(bodyMassIndex));
