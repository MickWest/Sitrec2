import {InstancedInterleavedBuffer, InterleavedBufferAttribute, PerspectiveCamera, Scene} from "three";
import {Line2} from "three/addons/lines/Line2.js";
import {LineSegments2} from "three/addons/lines/LineSegments2.js";
import {LineSegmentsGeometry} from "three/addons/lines/LineSegmentsGeometry.js";
import {LineGeometry, updateLineJoins} from "../src/SceneLineGeometry";
import {SceneLineMaterial} from "../src/SceneLineMaterial";
import {installTerrestrialRefractionOnMaterial} from "../src/atmosphere/terrestrialRefraction";
import {
    configureLineBatching, createLineStorage, registerSoftwareLine, renderWithLineBatches,
} from "../src/rendering/SoftwareLineBatches";

const lines = [];
afterEach(() => {
    for (const line of lines.splice(0)) {
        line.removeFromParent();
        line.geometry.dispose();
        line.material.dispose();
    }
});

function fixture(kind = "track", count = 257, software = true) {
    const scene = new Scene(), camera = new PerspectiveCamera();
    const points = Float32Array.from({length: (count + 1) * 3}, (_, i) => i / 7);
    const track = kind === "track";
    const material = new SceneLineMaterial({vertexColors: track, depthTest: track});
    const source = track ? new LineGeometry() : new LineSegmentsGeometry();
    const storage = createLineStorage(count, kind);
    if (track) {
        source.setTrack(points, points.map(x => x / count), storage);
    } else {
        storage.positions.set(Float32Array.from({length: count * 6}, (_, i) => points[3 * Math.floor(i / 6) + i % 6]));
        storage.extra.set(Float32Array.from({length: count * 8}, (_, i) => i / 11));
        source.setPositions(storage.positions);
        const wind = new InstancedInterleavedBuffer(storage.extra, 8, 1);
        source.setAttribute("instanceWindStart", new InterleavedBufferAttribute(wind, 4, 0));
        source.setAttribute("instanceWindEnd", new InterleavedBufferAttribute(wind, 4, 4));
        updateLineJoins(source, storage.joins);
        material.vertexShader = material.vertexShader.replace("void main() {",
            "attribute vec4 instanceWindStart;\nattribute vec4 instanceWindEnd;\nvoid main() {")
            .replace("// scene line attributes", "vec4 wind = mix(instanceWindStart, instanceWindEnd, lineVertexFraction);");
        installTerrestrialRefractionOnMaterial(material);
    }
    const line = track ? new Line2(source, material) : new LineSegments2(source, material);
    registerSoftwareLine(line, kind, storage);
    scene.add(line);
    lines.push(line);
    let observed;
    const renderer = {
        capabilities: {maxTextureSize: 4096},
        getCurrentViewport: out => out.set(0, 0, 800, 400),
        getSize: out => out.set(800, 400),
        render() {
            const geometry = line.geometry;
            material.onBeforeRender(this, scene, camera, geometry, line, null);
            const shader = {uniforms: material.uniforms, vertexShader: material.vertexShader, fragmentShader: material.fragmentShader};
            material.onBeforeCompile(shader, this);
            observed = {geometry, vertex: shader.vertexShader, texture: shader.uniforms.sitrecSegments?.value};
        },
    };
    configureLineBatching(renderer, software);
    const draw = () => {
        renderWithLineBatches(renderer, scene, camera);
        expect(line.geometry).toBe(source);
        return observed;
    };
    return {line, source, material, renderer, draw};
}

test.each(["track", "wind"])("%s preserves bounds, segment data and joins across batch boundaries", kind => {
    const {renderer, source, draw} = fixture(kind);
    const {geometry, texture, vertex} = draw();
    expect(geometry.instanceCount).toBe(3);
    expect(geometry.boundingSphere.equals(source.boundingSphere)).toBe(true);
    expect(geometry.boundingBox.equals(source.boundingBox)).toBe(true);
    expect(vertex).toContain("texelFetch");
    expect(vertex).toContain("clipLineToViewport(clipStart, clipEnd, lineClipInterval)");
    expect(vertex).toContain(kind === "wind" ? "mix(instanceWindStart, instanceWindEnd" : "mix(instanceColorStart, instanceColorEnd");
    expect(renderer.sitrecLineBatching[kind + "Draws"]).toBe(1);
    expect(renderer.sitrecLineBatching[kind + "Segments"]).toBe(257);

    const a = source.attributes;
    const detail = kind === "track" ? a.instanceColorStart.data : a.instanceWindStart.data;
    const data = texture.image.data;
    const extraBase = Math.ceil(257 * 1.5);
    const joinBase = extraBase + (kind === "track" ? extraBase : 257 * 2);
    for (const attr of [a.instanceStart, a.instanceLinePrevious, kind === "track" ? a.instanceColorStart : a.instanceWindStart]) {
        expect(attr.data.array.buffer).toBe(data.buffer);
    }
    for (const i of [0, 1, 85, 127, 128, 256]) {
        const row = buffer => buffer.array.slice(i * buffer.stride, (i + 1) * buffer.stride);
        expect(data.slice(i * 6, i * 6 + 6)).toEqual(row(a.instanceStart.data));
        const offset = extraBase * 4 + i * detail.stride;
        expect(data.slice(offset, offset + detail.stride)).toEqual(row(detail));
        expect(data.slice(joinBase * 4 + 8 * i, joinBase * 4 + 8 * i + 8)).toEqual(row(a.instanceLinePrevious.data));
    }
});

test("unchanged frames reuse the upload and shader while buffer edits refresh the packed data", () => {
    const {source, material, draw} = fixture();
    const {texture, geometry} = draw();
    const upload = texture.version, program = material.version;
    expect(draw().geometry).toBe(geometry);
    expect(texture.version).toBe(upload);
    expect(material.version).toBe(program);
    const colors = source.attributes.instanceColorStart.data;
    colors.array[0] = 0.875;
    colors.needsUpdate = true;
    expect(draw().texture.image.data[colors.array.byteOffset / 4]).toBe(0.875);
    expect(texture.version).toBeGreaterThan(upload);
    const releaseTexture = jest.fn(), releaseGeometry = jest.fn();
    texture.addEventListener("dispose", releaseTexture);
    geometry.addEventListener("dispose", releaseGeometry);
    source.dispose();
    source.dispose();
    expect(releaseTexture).toHaveBeenCalledTimes(1);
    expect(releaseGeometry).toHaveBeenCalledTimes(1);
});

test("disabling batching restores ordinary inputs and the next batched draw reuses the texture", () => {
    const {renderer, source, draw} = fixture();
    const batch = draw();
    renderer.sitrecLineBatching.enabled = false;
    const normal = draw();
    expect(normal.geometry).toBe(source);
    expect(normal.vertex).toMatch(/attribute\s+vec3\s+instanceStart/);
    expect(normal.vertex).not.toContain("texelFetch");
    renderer.sitrecLineBatching.enabled = true;
    expect(draw().texture).toBe(batch.texture);
    expect(renderer.sitrecLineBatching.trackDraws).toBe(2);
});

test("hardware rendering, short tracks, dashed lines and partial draws retain native geometry", () => {
    const hardware = fixture("track", 257, false);
    expect(hardware.draw().geometry).toBe(hardware.source);
    const short = fixture("track", 31);
    expect(short.draw().geometry).toBe(short.source);
    const {source, material, draw} = fixture();
    material.dashed = true;
    expect(draw().geometry).toBe(source);
    material.dashed = false;
    source.setDrawRange(0, 12);
    expect(draw().geometry).toBe(source);
});

test("a failed render restores the original geometry for picking", () => {
    const {renderer, line, source, draw} = fixture();
    renderer.render = () => {
        expect(line.geometry).not.toBe(source);
        throw new Error("failed draw");
    };
    expect(draw).toThrow("failed draw");
    expect(line.geometry).toBe(source);
});

test.each([32, 127, 128, 129, 4001])("track with %i segments matches Three's native strip expansion", count => {
    const points = Float32Array.from({length: 3 * (count + 1)}, (_, i) => 6371000 * Math.cos(i / 351));
    const colors = points.map((_, i) => Math.sin(i / 13) ** 2);
    const original = new LineGeometry().setPositions(points).setColors(colors);
    const storage = createLineStorage(count, "track");
    const shared = new LineGeometry().setTrack(points, colors, storage);
    for (const key of ["instanceStart", "instanceColorStart", "instanceLinePrevious"]) {
        const actual = shared.attributes[key].data.array;
        const expected = original.attributes[key].data.array;
        expect(Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength)
            .equals(Buffer.from(expected.buffer, expected.byteOffset, expected.byteLength))).toBe(true);
    }
    expect(shared.boundingSphere.equals(original.boundingSphere)).toBe(true);
    expect(shared.boundingBox.equals(original.boundingBox)).toBe(true);
});

test("a smaller restored texture limit or a hidden ancestor leaves the source intact", () => {
    const {source, line, renderer, draw} = fixture("wind", 4100);
    const batch = draw();
    renderer.capabilities.maxTextureSize = 128;
    expect(draw().geometry).toBe(source);
    renderer.capabilities.maxTextureSize = 4096;
    line.visible = false;
    expect(draw().geometry).toBe(source);
    line.visible = true;
    expect(draw().geometry).toBe(batch.geometry);
});

test("a scene override material always gets the original geometry", () => {
    const {source, line, renderer, draw} = fixture();
    const batch = draw();
    line.parent.overrideMaterial = {};
    expect(draw().geometry).toBe(source);
    line.parent.overrideMaterial = null;
    expect(draw().geometry).toBe(batch.geometry);
});
