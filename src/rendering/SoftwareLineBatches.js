import {BufferAttribute, DataTexture, FloatType, InstancedBufferGeometry, RGBAFormat} from "three";

// A LineSegments2 draw normally runs one tiny instance per segment. SwiftShader
// spends much of the frame setting up those instances. Reuse the original
// indexed quad strips in blocks, fetching the per-segment inputs in the vertex
// shader. The line shader still owns clipping, projection, joins and coverage.
const blockSize = 128;
const lines = new Set();
const batches = new WeakMap();

export function configureLineBatching(renderer, softwareDetected) {
    renderer.sitrecLineBatching = {
        enabled: softwareDetected,
        trackDraws: 0, trackSegments: 0, windDraws: 0, windSegments: 0,
    };
}

// Only the two owners of long, persistent lines opt in. Avoid walking all
// terrain and model subtrees on every camera pass.
export function registerSoftwareLine(object, kind, storage) {
    const source = object.geometry;
    const entry = {object, source, kind, storage};
    function release() {
        lines.delete(entry);
        source.removeEventListener("dispose", release);
        if (entry.batch) {
            const {geometry, texture} = entry.batch;
            const uniform = object.material?.uniforms?.sitrecSegments;
            if (uniform?.value === texture) uniform.value = null;
            geometry.dispose();
            texture.dispose();
        }
    }
    lines.add(entry);
    source.addEventListener("dispose", release);
}

// Keep each of Three's three interleaved arrays contiguous, with its start
// aligned to a vec4. The wind builder writes into these views directly.
export function createLineStorage(count, kind) {
    const extraStart = Math.ceil(count * 6 / 4) * 4;
    const extraLength = count * (kind === "wind" ? 8 : 6);
    const joinStart = extraStart + Math.ceil(extraLength / 4) * 4;
    const texels = (joinStart + count * 8) / 4;
    const width = Math.max(128, 2 ** Math.ceil(Math.log2(texels / 2048)));
    const height = Math.ceil(texels / width);
    const data = new Float32Array(width * height * 4);
    return {
        data, width, height,
        positions: data.subarray(0, count * 6),
        extra: data.subarray(extraStart, extraStart + extraLength),
        joins: data.subarray(joinStart, joinStart + count * 8),
    };
}

// Every stock LineSegmentsGeometry uses the same eight local vertices.
// Share arrays, but let each geometry own its disposable GL attributes.
let template;
function makeTemplate(source) {
    const template = {};
    for (const name of ["position", "uv"]) {
        const attr = source.attributes[name];
        const values = new Float32Array(blockSize * attr.array.length);
        for (let i = 0; i < blockSize; i++) values.set(attr.array, i * attr.array.length);
        template[name] = values;
    }
    const indices = new Uint16Array(blockSize * 18);
    for (let i = 0; i < blockSize; i++) {
        for (let j = 0; j < 18; j++) indices[i * 18 + j] = i * 8 + source.index.array[j];
    }
    template.indices = indices;
    return template;
}

function makeBatch(source, kind, count, storage) {
    template ??= makeTemplate(source);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(template.position, 3));
    geometry.setAttribute("uv", new BufferAttribute(template.uv, 2));
    geometry.setIndex(new BufferAttribute(template.indices, 1));
    geometry.setDrawRange(0, Math.min(count, blockSize) * 18);
    geometry.instanceCount = Math.ceil(count / blockSize);
    const {data, width, height} = storage;
    const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
    const batch = {geometry, texture, kind, count, storage};
    batches.set(geometry, batch);
    return batch;
}

function pair(a, b, size, count) {
    return a?.data && a.data === b?.data && a.itemSize === size && b.itemSize === size &&
        a.offset === 0 && b.offset === size && !a.normalized && !b.normalized &&
        a.data.stride === size * 2 && a.data.meshPerAttribute === 1 && a.data.count >= count;
}

function prepare(entry, maxSize) {
    const {source, object, kind} = entry;
    const m = object.material;
    const a = source.attributes;
    const n = source.instanceCount;
    const wind = kind === "wind";
    const start = wind ? a.instanceWindStart : a.instanceColorStart;
    const end = wind ? a.instanceWindEnd : a.instanceColorEnd;
    if (object.geometry !== source || !m?.isSceneLineMaterial || !m.visible || m.dashed ||
        m.worldUnits || m.wireframe || m.vertexColors === wind || object.castShadow ||
        !Number.isInteger(n) || n < 32 || source.groups.length || source.drawRange.start ||
        source.drawRange.count < 18 || source.index?.count !== 18 ||
        a.position?.count !== 8 || a.uv?.count !== 8 ||
        !pair(a.instanceStart, a.instanceEnd, 3, n) || !pair(start, end, wind ? 4 : 3, n) ||
        !pair(a.instanceLinePrevious, a.instanceLineNext, 4, n)) return null;

    let batch = entry.batch;
    if (!batch || batch.count !== n) {
        const storage = entry.storage?.positions.length === 6 * n ? entry.storage : createLineStorage(n, kind);
        if (storage.width > maxSize || storage.height > maxSize) return null;
        batch?.geometry.dispose();
        batch?.texture.dispose();
        batch = entry.batch = makeBatch(source, kind, n, storage);
    }
    const {storage} = batch;
    if (storage.width > maxSize || storage.height > maxSize) return null;
    const pos = a.instanceStart.data, extra = start.data, joins = a.instanceLinePrevious.data;
    if (batch.pos !== pos || batch.extra !== extra || batch.joins !== joins ||
        batch.pv !== pos.version || batch.ev !== extra.version || batch.jv !== joins.version) {
        if (storage.positions !== pos.array) storage.positions.set(pos.array.subarray(0, n * 6));
        if (storage.extra !== extra.array) storage.extra.set(extra.array.subarray(0, storage.extra.length));
        if (storage.joins !== joins.array) storage.joins.set(joins.array.subarray(0, n * 8));
        Object.assign(batch, {pos, extra, joins, pv: pos.version, ev: extra.version, jv: joins.version});
        batch.texture.needsUpdate = true;
    }
    if (!source.boundingSphere) source.computeBoundingSphere();
    batch.geometry.boundingSphere = source.boundingSphere;
    batch.geometry.boundingBox = source.boundingBox;
    return batch.geometry;
}

export function renderWithLineBatches(renderer, scene, camera) {
    if (!renderer.sitrecLineBatching?.enabled || !lines.size || scene.overrideMaterial) {
        return renderer.render(scene, camera);
    }
    // Three uploads attributes while building the render list. Swap before
    // traversal, then immediately restore for raycasts, edits and other views.
    const swapped = [];
    try {
        for (const entry of lines) {
            const line = entry.object;
            if (!line.layers.test(camera.layers)) continue;
            let parent = line;
            while (parent && parent !== scene && parent.visible) parent = parent.parent;
            if (parent !== scene) continue;
            const geometry = prepare(entry, renderer.capabilities.maxTextureSize);
            if (geometry) {
                swapped.push(entry);
                line.geometry = geometry;
            }
        }
        return renderer.render(scene, camera);
    } finally {
        for (const {object, source} of swapped) object.geometry = source;
    }
}

function batchShader(source, wind) {
    const extra = wind ? `
        vec4 instanceWindStart = lineTexel(extraBase + segment * 2);
        vec4 instanceWindEnd = lineTexel(extraBase + segment * 2 + 1);
        vec3 instanceColorStart = vec3(1.0), instanceColorEnd = vec3(1.0);` : `
        vec3 instanceColorStart, instanceColorEnd;
        linePair(extraBase, segment, instanceColorStart, instanceColorEnd);`;
    return source.replace(/attribute\s+vec[34]\s+instance(?:Start|End|ColorStart|ColorEnd|WindStart|WindEnd|LinePrevious|LineNext)\s*;/g, "")
        .replace("void main() {", `
    uniform highp sampler2D sitrecSegments;
    uniform int sitrecSegmentCount;
    vec4 lineTexel(int i) {
        int width = textureSize(sitrecSegments, 0).x;
        return texelFetch(sitrecSegments, ivec2(i % width, i / width), 0);
    }
    // Two vec3 pairs span three RGBA texels. Odd pairs start at .z.
    void linePair(int base, int i, out vec3 a, out vec3 b) {
        int offset = base + (i * 3) / 2;
        vec4 p = lineTexel(offset), q = lineTexel(offset + 1);
        bool evenPair = (i & 1) == 0;
        a = evenPair ? p.xyz : vec3(p.zw, q.x);
        b = evenPair ? vec3(p.w, q.xy) : q.yzw;
    }
    void main() {
        int segment = gl_InstanceID * ${blockSize} + (gl_VertexID >> 3);
        if (segment >= sitrecSegmentCount) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            return;
        }
        int extraBase = (sitrecSegmentCount * 3 + 1) / 2;
        int joinBase = extraBase + ${wind ? "sitrecSegmentCount * 2" : "extraBase"};
        vec3 instanceStart, instanceEnd;
        linePair(0, segment, instanceStart, instanceEnd);
        ${extra}
        vec4 instanceLinePrevious = lineTexel(joinBase + segment * 2);
        vec4 instanceLineNext = lineTexel(joinBase + segment * 2 + 1);
    `);
}

// Called by SceneLineMaterial after culling. Keep the original material and
// all its projection hooks. Three keys programs by shader source, so only
// changing the vertex input layout needs a program lookup.
export function selectLineBatch(material, renderer, geometry) {
    const batch = batches.get(geometry);
    if (!batch) {
        if (material._unbatchedVertex) {
            material.vertexShader = material._unbatchedVertex;
            material._unbatchedVertex = null;
            material.uniforms.sitrecSegments.value = null;
            material.needsUpdate = true;
        }
        return;
    }
    const wind = batch.kind === "wind";
    if (!material._unbatchedVertex) {
        material._unbatchedVertex = material.vertexShader;
        material.vertexShader = batchShader(material.vertexShader, wind);
        material.uniforms.sitrecSegments ??= {value: null};
        material.uniforms.sitrecSegmentCount ??= {value: 0};
        material.needsUpdate = true;
    }
    material.uniforms.sitrecSegments.value = batch.texture;
    material.uniforms.sitrecSegmentCount.value = batch.count;
    const stats = renderer.sitrecLineBatching;
    if (wind) {
        stats.windDraws++;
        stats.windSegments += batch.count;
    } else {
        stats.trackDraws++;
        stats.trackSegments += batch.count;
    }
}
