// The horizons of the first grid, made on the graphics card (WebGPU).
//
// The first grid of a search judges every place with the horizon all round it: hundreds of
// rays from each of thousands of places, each ray independent of all the others. This is the
// same ray march as computeHorizon in SkylineTerrain.js, one ray to one GPU thread, so that
// one call makes the horizons of thousands of places.
//
// It does exactly what computeHorizon does: the same patches, read finest first, the same
// steps along the ray, and the same test that skips a patch whose ground cannot beat what is
// already found. The only difference is the arithmetic, which is 32-bit here and 64-bit there
// (the heights are 32-bit in both). Only the elevation of each bearing comes back: the first
// grid uses nothing else. computeHorizon's inner crests are not made here.
//
// A missing height (NaN in a patch) is a large negative number on the card, and a read that
// touches one is skipped, as a NaN is never a new record on the processor. A ray that crosses
// more patches than MAX_SEGMENTS is marked, and the caller makes that place's horizon on the
// processor.
//
// Pure module: it imports only the WebGPU constants and the terrain model.

import {GPU_BUFFER, GPU_MAP_MODE_READ, GpuComputeError} from "../gpu/WebGPUCompute.js";
import {cameraOnGround, computeHorizon} from "./SkylineTerrain.js";

/** A call to the card is sized to take about this long, so that it never holds the card for long. */
const TARGET_MS = 100;
/** The most rays in one call: their elevations are read back in one piece. */
const MAX_RAYS_PER_CALL = 4 << 20;

/** Patches a ray may cross before the place is handed back to the processor. */
export const MAX_SEGMENTS = 64;
/** A missing height, on the card. Any read that touches a post below MISSING_BELOW is skipped. */
const MISSING = -1e7;
const MISSING_BELOW = -1e6;
/** 4-byte words in one patch record. */
const PATCH_WORDS = 12;
/** Floats in one camera record: position e, n, u, then the east, north and up axes. */
export const CAMERA_FLOATS = 12;

export const HORIZON_WGSL = /* wgsl */ `
struct Params {
    count: u32, places: u32, patchCount: u32, pad0: u32,
    azStartDeg: f32, azStepDeg: f32, minDist: f32, reach: f32,
    stepFactor: f32, rangeStep: f32, k2R: f32, refractionSlack: f32,
};
struct Patch {
    e0: f32, n0: f32, eMax: f32, nMax: f32,
    cell: f32, inv: f32, maxUp: f32, nx: u32,
    ny: u32, offset: u32, pad0: u32, pad1: u32,
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> patches: array<Patch>;
@group(0) @binding(2) var<storage, read> posts: array<f32>;
@group(0) @binding(3) var<storage, read> cams: array<f32>;
@group(0) @binding(4) var<storage, read_write> outEl: array<f32>;
@group(0) @binding(5) var<storage, read_write> overflow: array<atomic<u32>>;

const MAX_SEG: u32 = ${MAX_SEGMENTS}u;
const DEG: f32 = 0.017453292519943295;
const NONE: f32 = -1e30;
const FAR: f32 = 3e38;
const MISSING_BELOW: f32 = ${MISSING_BELOW.toExponential()};

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let k = gid.x;
    let place = gid.y;
    if (k >= P.count || place >= P.places) { return; }
    let c = place * ${CAMERA_FLOATS}u;
    let pe = cams[c]; let pn = cams[c + 1u]; let pu = cams[c + 2u];
    let ee = cams[c + 3u]; let en = cams[c + 4u]; let eu = cams[c + 5u];
    let ne = cams[c + 6u]; let nn = cams[c + 7u]; let nu = cams[c + 8u];
    let ue = cams[c + 9u]; let un = cams[c + 10u]; let uu = cams[c + 11u];

    let az = (P.azStartDeg + f32(k) * P.azStepDeg) * DEG;
    let sa = sin(az);
    let ca = cos(az);
    // The level direction of this bearing, as a vector in the patches' frame.
    let he = sa * ee + ca * ne;
    let hn = sa * en + ca * nn;
    let hu = sa * eu + ca * nu;
    let hh = he * he + hn * hn;
    let hDotUp = he * ue + hn * un;
    let slack = 2.0 * abs(hu) + 1e-5 + P.refractionSlack;

    // Where the ray is inside each patch, finest patch first (clipRay).
    var segIn: array<f32, MAX_SEG>;
    var segOut: array<f32, MAX_SEG>;
    var segPatch: array<u32, MAX_SEG>;
    var m: u32 = 0u;
    for (var q: u32 = 0u; q < P.patchCount; q = q + 1u) {
        let p = patches[q];
        var t0 = P.minDist;
        var t1 = P.reach;
        if (he > 1e-12 || he < -1e-12) {
            let a = (p.e0 - pe) / he;
            let b = (p.eMax - pe) / he;
            if (a < b) { t0 = max(t0, a); t1 = min(t1, b); } else { t0 = max(t0, b); t1 = min(t1, a); }
        } else if (pe < p.e0 || pe > p.eMax) { continue; }
        if (hn > 1e-12 || hn < -1e-12) {
            let a = (p.n0 - pn) / hn;
            let b = (p.nMax - pn) / hn;
            if (a < b) { t0 = max(t0, a); t1 = min(t1, b); } else { t0 = max(t0, b); t1 = min(t1, a); }
        } else if (pn < p.n0 || pn > p.nMax) { continue; }
        if (t1 <= t0) { continue; }
        if (m == MAX_SEG) {
            atomicOr(&overflow[place], 1u);
            return;
        }
        segIn[m] = t0;
        segOut[m] = t1;
        segPatch[m] = q;
        m = m + 1u;
    }

    var best = NONE;
    var t = P.minDist;
    loop {
        if (t >= P.reach) { break; }
        // The finest patch that contains the ray at t.
        var cur: i32 = -1;
        for (var q: u32 = 0u; q < m; q = q + 1u) {
            if (segIn[q] <= t && t < segOut[q]) { cur = i32(q); break; }
        }
        if (cur < 0) {
            // A gap. Jump to where the next patch begins, if any does.
            var next = FAR;
            for (var q: u32 = 0u; q < m; q = q + 1u) {
                if (segIn[q] > t && segIn[q] < next) { next = segIn[q]; }
            }
            if (next == FAR) { break; }
            t = next;
            continue;
        }
        // Stay in it until it ends or a finer patch begins.
        var tEnd = segOut[cur];
        for (var q: i32 = 0; q < cur; q = q + 1) {
            if (segIn[q] > t && segIn[q] < tEnd) { tEnd = segIn[q]; }
        }
        let p = patches[segPatch[cur]];
        // Skip the whole stretch when no ground in this patch can beat what is already found.
        let maxRise = p.maxUp - pu;
        var skip = false;
        if (maxRise > 0.0) { skip = (best - slack) * t > maxRise; } else { skip = best > slack; }
        if (skip) { t = tEnd; continue; }

        let cellStep = p.cell * P.stepFactor;
        let ixMax = i32(p.nx) - 2;
        let iyMax = i32(p.ny) - 2;
        loop {
            if (t >= tEnd) { break; }
            let fx = (pe + t * he - p.e0) * p.inv;
            let fy = (pn + t * hn - p.n0) * p.inv;
            var ix = min(i32(fx), ixMax);
            var iy = min(i32(fy), iyMax);
            if (ix >= 0 && iy >= 0) {
                let ax = fx - f32(ix);
                let ay = fy - f32(iy);
                let i0 = p.offset + u32(iy) * p.nx + u32(ix);
                let a0 = posts[i0];
                let a1 = posts[i0 + 1u];
                let b0 = posts[i0 + p.nx];
                let b1 = posts[i0 + p.nx + 1u];
                if (min(min(a0, a1), min(b0, b1)) > MISSING_BELOW) {
                    let ground = (a0 + (a1 - a0) * ax) * (1.0 - ay) + (b0 + (b1 - b0) * ax) * ay;
                    let dU = ground - pu;
                    let run = t * hh + dU * hu;
                    let slope = (t * hDotUp + dU * uu) / run + P.k2R * run;
                    if (slope > best) { best = slope; }
                }
            }
            t = t + max(t * P.rangeStep, cellStep);
        }
    }
    outEl[place * P.count + k] = atan(best);
}
`;

/**
 * The patches of a terrain as the card reads them: one table of records and one array of
 * all the posts. Pure, so that it can be tested where there is no GPU.
 *
 * @returns {{table: ArrayBuffer, posts: Float32Array, patchCount: number}}
 */
export function packTerrain(terrain) {
    const list = terrain.patches;
    const table = new ArrayBuffer(Math.max(1, list.length) * PATCH_WORDS * 4);
    const f = new Float32Array(table), u = new Uint32Array(table);
    let total = 0;
    for (const p of list) total += p.nx * p.ny;
    const posts = new Float32Array(Math.max(1, total));
    let offset = 0;
    list.forEach((p, q) => {
        const w = q * PATCH_WORDS;
        const eMax = p.eMax ?? p.e0 + (p.nx - 1) * p.cell;
        const nMax = p.nMax ?? p.n0 + (p.ny - 1) * p.cell;
        f[w] = p.e0; f[w + 1] = p.n0; f[w + 2] = eMax; f[w + 3] = nMax;
        f[w + 4] = p.cell; f[w + 5] = 1 / p.cell;
        f[w + 6] = Number.isFinite(p.maxUp) ? p.maxUp : -1e30;
        u[w + 7] = p.nx; u[w + 8] = p.ny; u[w + 9] = offset;
        const n = p.nx * p.ny;
        for (let i = 0; i < n; i++) {
            const v = p.up[i];
            posts[offset + i] = v === v ? v : MISSING;
        }
        offset += n;
    });
    return {table, posts, patchCount: list.length};
}

/**
 * Write the camera of one place into a camera record.
 * @param {Float32Array} into
 * @param {number} k   the place's index in the batch
 * @param {object|null} cam  from cameraOnGround; null where there is no terrain (the record
 *        is then a camera at the centre, whose horizon nobody reads)
 */
export function writeCamera(into, k, cam) {
    const c = k * CAMERA_FLOATS;
    if (!cam) {
        into.fill(0, c, c + CAMERA_FLOATS);
        into[c + 3] = 1; into[c + 7] = 1; into[c + 11] = 1;
        return;
    }
    into[c] = cam.e; into[c + 1] = cam.n; into[c + 2] = cam.u;
    into[c + 3] = cam.east[0]; into[c + 4] = cam.east[1]; into[c + 5] = cam.east[2];
    into[c + 6] = cam.north[0]; into[c + 7] = cam.north[1]; into[c + 8] = cam.north[2];
    into[c + 9] = cam.up[0]; into[c + 10] = cam.up[1]; into[c + 11] = cam.up[2];
}

/**
 * The card's copy of one terrain, and the pipeline that marches rays over it.
 *
 * @param {GPUDevice} device
 * @param {object} terrain  from createTerrain
 * @returns {Promise<{rings: function, destroy: function, bytes: number}>}
 * @throws {GpuComputeError} when the terrain does not fit or the card refuses the shader
 */
export async function createGpuHorizon(device, terrain) {
    const {table, posts, patchCount} = packTerrain(terrain);
    const limit = device.limits.maxStorageBufferBindingSize;
    if (posts.byteLength > limit || posts.byteLength > device.limits.maxBufferSize) {
        throw new GpuComputeError(`terrain of ${(posts.byteLength / 1e6).toFixed(0)} MB is more than the card allows in one buffer (${(limit / 1e6).toFixed(0)} MB)`);
    }
    const created = [];
    const make = (size, usage) => {
        const b = device.createBuffer({size: Math.max(16, Math.ceil(size / 4) * 4), usage});
        created.push(b);
        return b;
    };
    const destroy = () => { for (const b of created.splice(0)) b.destroy(); };

    device.pushErrorScope("out-of-memory");
    device.pushErrorScope("validation");
    const module = device.createShaderModule({code: HORIZON_WGSL});
    const pipeline = await device.createComputePipelineAsync({layout: "auto", compute: {module, entryPoint: "main"}});
    const params = make(48, GPU_BUFFER.UNIFORM | GPU_BUFFER.COPY_DST);
    const patchBuffer = make(table.byteLength, GPU_BUFFER.STORAGE | GPU_BUFFER.COPY_DST);
    const postBuffer = make(posts.byteLength, GPU_BUFFER.STORAGE | GPU_BUFFER.COPY_DST);
    device.queue.writeBuffer(patchBuffer, 0, table);
    device.queue.writeBuffer(postBuffer, 0, posts);
    const setupErrors = await Promise.all([device.popErrorScope(), device.popErrorScope()]);
    const setupError = setupErrors.find(Boolean);
    if (setupError) {
        destroy();
        throw new GpuComputeError(`horizon shader: ${setupError.message}`);
    }

    // Buffers for one call, made again only when a call needs more room. `room` is in rays
    // and a multiple of 64, so that the flags after the rays in the read buffer start on the
    // 8-byte boundary that mapping needs.
    let room = 0, placeRoom = 0, camBuffer = null, outBuffer = null, flagBuffer = null, readBuffer = null;
    const ensure = (places, count) => {
        if (places * count <= room && places <= placeRoom) return;
        for (const b of [camBuffer, outBuffer, flagBuffer, readBuffer]) {
            if (!b) continue;
            created.splice(created.indexOf(b), 1);
            b.destroy();
        }
        room = Math.ceil(Math.max(places * count, room * 1.5) / 64) * 64;
        placeRoom = Math.max(places, Math.ceil(placeRoom * 1.5));
        camBuffer = make(placeRoom * CAMERA_FLOATS * 4, GPU_BUFFER.STORAGE | GPU_BUFFER.COPY_DST);
        outBuffer = make(room * 4, GPU_BUFFER.STORAGE | GPU_BUFFER.COPY_SRC);
        flagBuffer = make(placeRoom * 4, GPU_BUFFER.STORAGE | GPU_BUFFER.COPY_DST | GPU_BUFFER.COPY_SRC);
        readBuffer = make(room * 4 + placeRoom * 4, GPU_BUFFER.MAP_READ | GPU_BUFFER.COPY_DST);
    };

    // One call at a time: the buffers are shared.
    let queue = Promise.resolve();

    /**
     * The horizon all round each of `places` cameras.
     *
     * @param {Float32Array} cams  CAMERA_FLOATS for each place (writeCamera)
     * @param {number} places
     * @param {object} o  the computeHorizon options: {azStartDeg, azStepDeg, count, minDist,
     *        maxDist, stepFactor, rangeStep, refractionK}
     * (A fourth argument, the cameras as objects, is for a stand-in on the processor: the card
     * does not use it.)
     * @returns {Promise<{el: Float32Array, overflow: Uint32Array, ms: number}>}  el: count values
     *          for each place, radians. A place whose overflow is not 0 has no horizon here.
     *          ms: how long the card took, from the start of this call to the read back.
     */
    function rings(cams, places, o) {
        const run = queue.then(async () => {
            const t0 = clock();
            const count = o.count;
            const reach = Math.min(o.maxDist ?? Infinity, terrain.reach * 2);
            const k2R = (o.refractionK ?? 0) / (2 * terrain.radius);
            ensure(places, count);
            const pb = new ArrayBuffer(48);
            const pu = new Uint32Array(pb), pf = new Float32Array(pb);
            pu[0] = count; pu[1] = places; pu[2] = patchCount; pu[3] = 0;
            pf[4] = o.azStartDeg ?? 0; pf[5] = o.azStepDeg; pf[6] = o.minDist ?? 20; pf[7] = reach;
            pf[8] = o.stepFactor ?? 1; pf[9] = o.rangeStep ?? 0.002; pf[10] = k2R; pf[11] = k2R * reach;

            device.pushErrorScope("validation");
            device.queue.writeBuffer(params, 0, pb);
            device.queue.writeBuffer(camBuffer, 0, cams.buffer, cams.byteOffset, places * CAMERA_FLOATS * 4);
            const bind = device.createBindGroup({
                layout: pipeline.getBindGroupLayout(0),
                entries: [
                    {binding: 0, resource: {buffer: params}},
                    {binding: 1, resource: {buffer: patchBuffer}},
                    {binding: 2, resource: {buffer: postBuffer}},
                    {binding: 3, resource: {buffer: camBuffer}},
                    {binding: 4, resource: {buffer: outBuffer}},
                    {binding: 5, resource: {buffer: flagBuffer}},
                ],
            });
            const encoder = device.createCommandEncoder();
            encoder.clearBuffer(flagBuffer, 0, places * 4);
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, bind);
            pass.dispatchWorkgroups(Math.ceil(count / 64), places);
            pass.end();
            const elBytes = places * count * 4;
            const flagAt = room * 4;
            encoder.copyBufferToBuffer(outBuffer, 0, readBuffer, 0, elBytes);
            encoder.copyBufferToBuffer(flagBuffer, 0, readBuffer, flagAt, places * 4);
            device.queue.submit([encoder.finish()]);
            const error = await device.popErrorScope();
            if (error) throw new GpuComputeError(`horizon dispatch: ${error.message}`);

            await readBuffer.mapAsync(GPU_MAP_MODE_READ, 0, flagAt + places * 4);
            try {
                const el = new Float32Array(readBuffer.getMappedRange(0, elBytes).slice(0));
                const overflow = new Uint32Array(readBuffer.getMappedRange(flagAt, places * 4).slice(0));
                return {el, overflow, ms: clock() - t0};
            } finally {
                readBuffer.unmap();
            }
        });
        // A failed call must not stop the next one from running.
        queue = run.catch(() => {});
        return run;
    }

    return {rings, destroy, bytes: posts.byteLength + table.byteLength};
}

const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * The horizons of the places of a grid, made on the card in large calls, for callers that ask
 * for them a few places at a time and in order (the pool of workers asks for one batch for
 * each worker; the solver alone asks for one place at a time).
 *
 * One call is made ahead of what was asked, so the card works while the processors scan.
 * Not more than that: the horizons of a whole grid would not fit in memory.
 *
 * @param {object} spec
 * @param {object} spec.gpu        from createGpuHorizon (or a stand-in with the same `rings`)
 * @param {object} spec.terrain
 * @param {Float64Array} spec.coords  east, north of each place
 * @param {number} spec.heightAboveGround
 * @param {object} spec.options    the computeHorizon options of the grid (count is the ring size)
 * @param {AbortSignal} [spec.signal]
 * @returns {{take: function(number, number): Promise<Float32Array|null>, stats: object}}
 *          take(offset, n): the horizons of places offset to offset + n - 1, `count` values for
 *          each, in a new array; null once the card has failed (the caller makes them itself).
 */
export function createRingSource({gpu, terrain, coords, heightAboveGround, options, signal}) {
    const total = coords.length / 2, count = options.count;
    const stats = {calls: 0, places: 0, ms: 0, overflow: 0, failed: null};
    const most = Math.max(1, Math.floor(MAX_RAYS_PER_CALL / count));
    // Places in the next call: a small first call, then sized from how long the last one took.
    let size = Math.min(256, most);
    const chunks = [];          // {start, end, el, served, ready}: called for, not yet all taken
    let launched = 0;

    const launch = () => {
        const start = launched, n = Math.min(size, total - start);
        launched += n;
        const cams = new Float32Array(n * CAMERA_FLOATS);
        const cameras = new Array(n);
        for (let k = 0; k < n; k++) {
            const cam = cameraOnGround(terrain, coords[2 * (start + k)], coords[2 * (start + k) + 1], heightAboveGround);
            cameras[k] = cam;
            writeCamera(cams, k, cam);
        }
        const chunk = {start, end: start + n, el: null, served: 0, ready: null};
        chunk.ready = gpu.rings(cams, n, options, cameras).then(({el, overflow, ms}) => {
            stats.calls++; stats.places += n; stats.ms += ms;
            size = Math.max(64, Math.min(most, Math.round(n * TARGET_MS / Math.max(1, ms))));
            // A place whose rays crossed too many patches: its horizon is made here.
            for (let k = 0; k < n; k++) {
                if (!overflow[k] || !cameras[k]) continue;
                stats.overflow++;
                el.set(computeHorizon(terrain, cameras[k], options).el, k * count);
            }
            chunk.el = el;
            if (chunks.length < 2) ahead();
        });
        chunk.ready.catch(() => {});        // taken (and reported) by take()
        chunks.push(chunk);
        return chunk;
    };
    const ahead = () => { if (launched < total && !signal?.aborted && !stats.failed) launch(); };

    async function take(offset, n) {
        if (stats.failed) return null;
        const out = new Float32Array(n * count);
        for (let k = offset; k < offset + n;) {
            while (launched <= k) launch();
            const chunk = chunks.find((c) => c.start <= k && k < c.end);
            try {
                await chunk.ready;
            } catch (error) {
                stats.failed = String(error?.message ?? error);
                chunks.length = 0;
                return null;
            }
            const to = Math.min(chunk.end, offset + n);
            out.set(chunk.el.subarray((k - chunk.start) * count, (to - chunk.start) * count), (k - offset) * count);
            chunk.served += to - k;
            if (chunk.served >= chunk.end - chunk.start) {
                chunks.splice(chunks.indexOf(chunk), 1);
                if (chunks.length < 2) ahead();
            }
            k = to;
        }
        return out;
    }

    return {take, stats};
}
