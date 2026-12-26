// One smooth skin around a set of limbs. Each limb is a chain of points with an oval section at each point, and
// neighbors blend where they meet, so an animal has no seams at its neck, shoulders and hips.

/** A chain: points [x, y, z, half height, half width]. The half height lies in the plane of the body, across the chain. `blend` is how softly it joins. */
export const chain = (name, points, blend) => ({name, points, blend});

function segments(chains) {
    return chains.flatMap(({name, points, blend}, part) => points.slice(1).map((to, i) => {
        const from = points[i], [ax, ay, az] = from, dx = to[0] - ax, dy = to[1] - ay, dz = to[2] - az;
        return {part, name, blend, ax, ay, az, dx, dy, dz, ra: from[3], sa: to[3] - from[3], rb: from[4], sb: to[4] - from[4],
            over: 1 / (dx * dx + dy * dy + dz * dz || 1), at: i, of: points.length - 1};
    }));
}
// The distance to one segment, near enough: exact for a round section, and along the line to the axis for an oval one.
function distance(s, x, y, z) {
    const px = x - s.ax, py = y - s.ay, pz = z - s.az, t = Math.min(1, Math.max(0, (px * s.dx + py * s.dy + pz * s.dz) * s.over));
    const ox = px - s.dx * t, oy = py - s.dy * t, oz = pz - s.dz * t, a = s.ra + s.sa * t, b = s.rb + s.sb * t, side = oy * oy + oz * oz, far = Math.sqrt(ox * ox + side);
    s.t = t;
    if (far < 1e-6) return -Math.min(a, b);
    return far * (1 - 1 / Math.sqrt(ox * ox / (b * b) + side / (a * a)));
}

/** The surface as {position, index}, with the limb and the place along it (0 to 1) for each vertex. */
export function implicitSurface(chains, cell) {
    const all = segments(chains), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], order = chains.map((_, i) => i);
    for (const {points} of chains) for (const [x, y, z, a, b] of points) [x, y, z].forEach((v, k) => {const r = Math.max(a, b) * 1.15 + cell * 3; low[k] = Math.min(low[k], v - r); high[k] = Math.max(high[k], v + r);});
    const block = 4, size = low.map((v, k) => Math.ceil((high[k] - v) / cell / block) * block + 1), [nx, ny, nz] = size;
    const value = new Float32Array(nx * ny * nz).fill(1e3), known = new Uint8Array(value.length), radius = block * cell * .8661, place = (i, j, k) => (k * ny + j) * nx + i;
    const near = new Float32Array(chains.length);
    const field = (list, x, y, z) => {
        near.fill(1e3);
        for (const s of list) {const d = distance(s, x, y, z); if (d < near[s.part]) near[s.part] = d;}
        let sum = 1e3;
        for (const part of order) {
            const d = near[part], k = chains[part].blend, h = Math.max(0, k - Math.abs(sum - d)) / k;
            sum = Math.min(sum, d) - h * h * k * .25;
        }
        return sum;
    };
    // Only the blocks that the surface can reach are worth the work, and only the limbs that can reach each block.
    const blocks = [];
    for (let k = 0; k < nz - 1; k += block) for (let j = 0; j < ny - 1; j += block) for (let i = 0; i < nx - 1; i += block) {
        const x = low[0] + (i + block / 2) * cell, y = low[1] + (j + block / 2) * cell, z = low[2] + (k + block / 2) * cell;
        const reach = all.map(s => [s, distance(s, x, y, z)]), least = Math.min(...reach.map(r => r[1]));
        if (least > radius * 1.5 + .02) continue;
        const list = reach.filter(([s, d]) => d < least + 2.6 * radius + s.blend).map(r => r[0]);
        if (least < -radius * 2.2) continue;
        blocks.push([i, j, k]);
        for (let c = 0; c <= block; c++) for (let b = 0; b <= block; b++) for (let a = 0; a <= block; a++) {
            const at = place(i + a, j + b, k + c);
            if (known[at]) continue;
            known[at] = 1; value[at] = field(list, low[0] + (i + a) * cell, low[1] + (j + b) * cell, low[2] + (k + c) * cell);
        }
    }
    // Surface nets: one vertex in each cell that the surface crosses, and one face across each grid line that it crosses.
    const number = new Int32Array(value.length).fill(-1), position = [], index = [], steps = [1, nx, nx * ny];
    const corners = Array.from({length: 8}, (_, n) => [n & 1, n >> 1 & 1, n >> 2]), offset = corners.map(([a, b, c]) => a + b * nx + c * nx * ny);
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], cells = [];
    for (const [i0, j0, k0] of blocks) for (let k = k0; k < k0 + block; k++) for (let j = j0; j < j0 + block; j++) for (let i = i0; i < i0 + block; i++) {
        const at = place(i, j, k);
        let inside = 0;
        for (let n = 0; n < 8; n++) if (value[at + offset[n]] < 0) inside++;
        if (!inside || inside === 8) continue;
        let x = 0, y = 0, z = 0, count = 0;
        for (const [a, b] of edges) {
            const u = value[at + offset[a]], v = value[at + offset[b]];
            if (u < 0 === v < 0) continue;
            const t = u / (u - v), p = corners[a], q = corners[b];
            x += p[0] + (q[0] - p[0]) * t; y += p[1] + (q[1] - p[1]) * t; z += p[2] + (q[2] - p[2]) * t; count++;
        }
        number[at] = position.length / 3;
        position.push(low[0] + (i + x / count) * cell, low[1] + (j + y / count) * cell, low[2] + (k + z / count) * cell);
        cells.push([at, i, j, k]);
    }
    for (const [at, i, j, k] of cells) for (let axis = 0; axis < 3; axis++) {
        const [u, v] = [(axis + 1) % 3, (axis + 2) % 3], spot = [i, j, k];
        if (!spot[u] || !spot[v] || value[at] < 0 === value[at + steps[axis]] < 0) continue;
        const four = [number[at], number[at - steps[u]], number[at - steps[u] - steps[v]], number[at - steps[v]]];
        if (four.includes(-1)) continue;
        const [a, b, c, d] = value[at] < 0 ? four : [...four].reverse();
        index.push(a, b, c, a, c, d);
    }
    const count = position.length / 3, part = new Uint8Array(count), along = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        let least = Infinity;
        for (const s of all) {const d = distance(s, position[i * 3], position[i * 3 + 1], position[i * 3 + 2]); if (d < least) {least = d; part[i] = s.part; along[i] = (s.at + s.t) / s.of;}}
    }
    return {position: Float32Array.from(position), index: Uint32Array.from(index), part, along};
}
