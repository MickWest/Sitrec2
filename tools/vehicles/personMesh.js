// Small mesh tools for the Person: subdivide, smooth, cut along a line, and make a mesh that the rig can pose.
// A surface is {position, index, skinIndex, skinWeight, ...values}, with one number per vertex in each extra value.
import {BufferAttribute, BufferGeometry, Mesh} from "three";

/** One step of Catmull-Clark: the new quads, and for each new vertex the old ones it is made from. */
function refine(quads, count) {
    const faces = quads.length / 4, edges = new Map(), sources = [];
    const edgeKey = (a, b) => a < b ? a * 1048576 + b : b * 1048576 + a;
    for (let f = 0; f < faces; f++) for (let k = 0; k < 4; k++) {
        const a = quads[f * 4 + k], b = quads[f * 4 + (k + 1) % 4], key = edgeKey(a, b);
        if (!edges.has(key)) edges.set(key, {a, b, faces: []});
        edges.get(key).faces.push(f);
    }
    const around = Array.from({length: count}, () => ({faces: [], edges: []}));
    for (let i = 0; i < quads.length; i++) around[quads[i]].faces.push(i >> 2);
    for (const edge of edges.values()) {around[edge.a].edges.push(edge); around[edge.b].edges.push(edge);}
    const corner = f => [0, 1, 2, 3].map(k => quads[f * 4 + k]);
    for (let v = 0; v < count; v++) {
        const {faces: near, edges: spokes} = around[v], border = spokes.filter(e => e.faces.length === 1), terms = new Map();
        const add = (i, w) => terms.set(i, (terms.get(i) ?? 0) + w), n = near.length;
        if (!n) add(v, 1);
        else if (border.length) {add(v, .75); for (const e of border) add(e.a === v ? e.b : e.a, .25 / border.length);}
        else {
            add(v, (n - 3) / n);
            for (const f of near) for (const c of corner(f)) add(c, 1 / (4 * n * n));
            for (const e of spokes) {add(e.a, 1 / (n * n)); add(e.b, 1 / (n * n));}
        }
        sources.push(terms);
    }
    let next = count;
    for (const edge of edges.values()) {
        const terms = new Map([[edge.a, .5], [edge.b, .5]]);
        if (edge.faces.length === 2) {
            terms.set(edge.a, .25); terms.set(edge.b, .25);
            for (const f of edge.faces) for (const c of corner(f)) terms.set(c, (terms.get(c) ?? 0) + .0625);
        }
        sources.push(terms); edge.vertex = next++;
    }
    const out = new Uint32Array(faces * 16);
    for (let f = 0; f < faces; f++) {
        const c = corner(f), e = c.map((a, k) => edges.get(edgeKey(a, c[(k + 1) % 4])).vertex), middle = next++;
        sources.push(new Map(c.map(v => [v, .25])));
        for (let k = 0; k < 4; k++) out.set([c[k], e[k], middle, e[(k + 3) % 4]], f * 16 + k * 4);
    }
    return {quads: out, count: next, sources};
}

/** Subdivision that is worked out once, and then applied to any position of the same vertices. */
export function subdivision(quads, count, skinIndex, skinWeight, levels) {
    let sources = null, now = {quads, count};
    for (let level = 0; level < levels; level++) {
        now = refine(now.quads, now.count);
        sources = !sources ? now.sources : now.sources.map(terms => {
            const out = new Map();
            for (const [i, w] of terms) for (const [j, u] of sources[i]) out.set(j, (out.get(j) ?? 0) + w * u);
            return out;
        });
    }
    const start = new Uint32Array(now.count + 1), from = [], share = [];
    sources.forEach((terms, i) => {for (const [j, w] of terms) {from.push(j); share.push(w);} start[i + 1] = from.length;});
    const parts = Uint32Array.from(from), shares = Float32Array.from(share);
    const bones = {skinIndex: new Uint8Array(now.count * 4), skinWeight: new Float32Array(now.count * 4)};
    sources.forEach((terms, i) => setBones(bones, i, [...terms].flatMap(([j, w]) => [0, 1, 2, 3].map(k => [skinIndex[j * 4 + k], skinWeight[j * 4 + k] * w]))));
    return {...bones, count: now.count, index: triangles(now.quads), near: neighbors(now.quads, now.count),
        apply(values) {
            const out = new Float32Array(now.count * 3);
            for (let i = 0; i < now.count; i++) {
                let x = 0, y = 0, z = 0;
                for (let t = start[i]; t < start[i + 1]; t++) {const j = parts[t] * 3, w = shares[t]; x += values[j] * w; y += values[j + 1] * w; z += values[j + 2] * w;}
                out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
            }
            return out;
        }};
}
function setBones({skinIndex, skinWeight}, i, pairs) {
    const sum = new Map();
    for (const [bone, w] of pairs) if (w) sum.set(bone, (sum.get(bone) ?? 0) + w);
    const four = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), total = four.reduce((n, [, w]) => n + w, 0) || 1;
    for (let k = 0; k < 4; k++) {skinIndex[i * 4 + k] = four[k]?.[0] ?? 0; skinWeight[i * 4 + k] = (four[k]?.[1] ?? 0) / total;}
}
export function triangles(quads) {
    const out = new Uint32Array(quads.length * 1.5);
    for (let i = 0, t = 0; i < quads.length; i += 4) for (const k of [0, 1, 2, 0, 2, 3]) out[t++] = quads[i + k];
    return out;
}
export function neighbors(quads, count) {
    const sets = Array.from({length: count}, () => new Set());
    for (let i = 0; i < quads.length; i += 4) for (let k = 0; k < 4; k++) {
        sets[quads[i + k]].add(quads[i + (k + 1) % 4]); sets[quads[i + (k + 1) % 4]].add(quads[i + k]);
    }
    // One flat list, with the place where the neighbors of each vertex start.
    const start = new Uint32Array(count + 1), list = [];
    sets.forEach((set, i) => {list.push(...set); start[i + 1] = list.length;});
    return {start, list: Uint32Array.from(list)};
}

/** Move each vertex toward the middle of its neighbors, by a share of the way. */
export function relax(values, {start, list}, rounds, share = .5) {
    let now = values;
    for (let round = 0; round < rounds; round++) {
        const out = Float32Array.from(now);
        for (let i = 0; i < start.length - 1; i++) {
            const from = start[i], to = start[i + 1], v = i * 3;
            if (from === to) continue;
            let x = 0, y = 0, z = 0;
            for (let t = from; t < to; t++) {const j = list[t] * 3; x += now[j]; y += now[j + 1]; z += now[j + 2];}
            const n = share / (to - from);
            out[v] += x * n - now[v] * share; out[v + 1] += y * n - now[v + 1] * share; out[v + 2] += z * n - now[v + 2] * share;
        }
        now = out;
    }
    return now;
}

export function normalsOf(position, index) {
    const out = new Float32Array(position.length);
    for (let t = 0; t < index.length; t += 3) {
        const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
        const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
        const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        out[a] += x; out[a + 1] += y; out[a + 2] += z; out[b] += x; out[b + 1] += y; out[b + 2] += z; out[c] += x; out[c + 1] += y; out[c + 2] += z;
    }
    for (let i = 0; i < out.length; i += 3) {const n = Math.sqrt(out[i] ** 2 + out[i + 1] ** 2 + out[i + 2] ** 2) || 1; out[i] /= n; out[i + 1] /= n; out[i + 2] /= n;}
    return out;
}

/** The part of a surface where a value is above zero, with a clean edge. Everything that a vertex carries is cut with it. */
export function cut(surface, value) {
    const {index, skinIndex, skinWeight} = surface, count = surface.position.length / 3, height = new Float32Array(count);
    for (let i = 0; i < count; i++) height[i] = value(i);
    // The old vertices that stay, then a new one for each edge that crosses zero.
    const number = new Int32Array(count).fill(-1), first = [], second = [], share = [], crossed = new Map(), out = [];
    const kept = i => {if (number[i] < 0) {number[i] = first.length; first.push(i); second.push(i); share.push(0);} return number[i];};
    const between = (a, b) => {
        if (a > b) [a, b] = [b, a];
        const key = a * 1048576 + b;
        let n = crossed.get(key);
        if (n === undefined) {n = first.length; crossed.set(key, n); first.push(a); second.push(b); share.push(height[a] / (height[a] - height[b]));}
        return n;
    };
    for (let i = 0; i < index.length; i += 3) {
        const a = index[i], b = index[i + 1], c = index[i + 2], p = height[a] > 0, q = height[b] > 0, r = height[c] > 0;
        if (p && q && r) out.push(kept(a), kept(b), kept(c));
        else if (p || q || r) {
            // Turn the face so that one corner is alone on its side of the line.
            const [x, y, z] = p === q ? [c, a, b] : q === r ? [a, b, c] : [b, c, a], xy = between(x, y), xz = between(x, z);
            if (height[x] > 0) out.push(kept(x), xy, xz);
            else {const m = kept(y), n = kept(z); out.push(xy, m, n, xy, n, xz);}
        }
    }
    const total = first.length, result = {index: Uint32Array.from(out), skinIndex: new Uint8Array(total * 4), skinWeight: new Float32Array(total * 4)};
    for (const [key, from] of Object.entries(surface)) {
        if (key === "index" || key === "skinIndex" || key === "skinWeight" || !from?.length) continue;
        const size = from.length / count, to = new Float32Array(total * size);
        for (let i = 0, at = 0; i < total; i++) {
            const a = first[i] * size, b = second[i] * size, t = share[i];
            for (let k = 0; k < size; k++) to[at++] = from[a + k] + (from[b + k] - from[a + k]) * t;
        }
        result[key] = to;
    }
    for (let i = 0; i < total; i++) {
        const a = first[i] * 4, b = second[i] * 4, t = share[i];
        if (a === b) for (let k = 0; k < 4; k++) {result.skinIndex[i * 4 + k] = skinIndex[a + k]; result.skinWeight[i * 4 + k] = skinWeight[a + k];}
        else setBones(result, i, [0, 1, 2, 3].flatMap(k => [[skinIndex[a + k], skinWeight[a + k] * (1 - t)], [skinIndex[b + k], skinWeight[b + k] * t]]));
    }
    return result;
}

/** The open edges of a surface, as closed loops of vertices. The surface is on the left of each loop. */
export function edgeLoops({index, position}) {
    // Round a vertex inside the surface, each edge that leaves it also comes back. So the vertices that follow it
    // and those that come before it have the same sum. At an open edge they do not.
    let count = 0;
    if (position) count = position.length / 3; else for (const v of index) count = Math.max(count, v + 1);
    const balance = new Float64Array(count), next = new Map(), edges = new Set(), rim = [];
    for (let i = 0; i < index.length; i += 3) {
        const a = index[i], b = index[i + 1], c = index[i + 2];
        balance[a] += b - c; balance[b] += c - a; balance[c] += a - b;
    }
    for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
        const a = index[i + k], b = index[i + (k + 1) % 3];
        if (balance[a] && balance[b]) {edges.add(a * 1048576 + b); rim.push(a, b);}
    }
    for (let i = 0; i < rim.length; i += 2) if (!edges.has(rim[i + 1] * 1048576 + rim[i])) next.set(rim[i], rim[i + 1]);
    const loops = [];
    while (next.size) {
        const loop = [], start = next.keys().next().value;
        for (let v = start; next.has(v);) {loop.push(v); const to = next.get(v); next.delete(v); v = to;}
        if (loop.length > 2) loops.push(loop);
    }
    return loops;
}

/** Several surfaces as one. */
export function join(surfaces) {
    const list = surfaces.filter(s => s?.index.length), keys = ["position", "normal", "color", "skinIndex", "skinWeight"].filter(key => list.every(s => s[key]));
    const out = {}, starts = [];
    let count = 0;
    for (const s of list) {starts.push(count); count += s.position.length / 3;}
    for (const key of keys) {
        const type = key === "skinIndex" ? Uint8Array : Float32Array, total = list.reduce((n, s) => n + s[key].length, 0);
        out[key] = new type(total);
        let at = 0;
        for (const s of list) {out[key].set(s[key], at); at += s[key].length;}
    }
    out.index = new Uint32Array(list.reduce((n, s) => n + s.index.length, 0));
    let to = 0;
    list.forEach((s, i) => {for (const v of s.index) out.index[to++] = v + starts[i];});
    return out;
}

/** A mesh that the rig poses on each call of posePerson(). */
export function poseMesh(rig, parent, name, material, surface) {
    const normal = surface.normal ?? normalsOf(surface.position, surface.index), geometry = new BufferGeometry();
    const count = surface.position.length / 3, Index = count > 65535 ? Uint32Array : Uint16Array;
    geometry.setAttribute("position", new BufferAttribute(Float32Array.from(surface.position), 3));
    geometry.setAttribute("normal", new BufferAttribute(Float32Array.from(normal), 3));
    if (surface.color) geometry.setAttribute("color", new BufferAttribute(surface.color, 3));
    geometry.setIndex(new BufferAttribute(Index.from(surface.index), 1));
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
    rig.skins.push({geometry, position: surface.position, normal, skinIndex: surface.skinIndex, skinWeight: surface.skinWeight});
    return mesh;
}
