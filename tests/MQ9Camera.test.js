import {readFileSync} from "fs";
import {BufferGeometry, Float32BufferAttribute, Mesh, Vector3} from "three";
import {mq9CameraGimbal} from "../src/procedural/MQ9Camera";

// Read just the indexed fuselage from the uncompressed GLB, without a
// browser image decoder or a renderer.
test("the bundled MQ-9 keeps its original geometry until the camera turns", () => {
    const data = readFileSync("data/models/MQ9.glb");
    const end = 20 + data.readUInt32LE(12);
    const {bufferViews} = JSON.parse(data.subarray(20, end));
    const view = (n, Type) => {
        const {byteOffset = 0, byteLength} = bufferViews[n];
        return new Type(data.buffer, data.byteOffset + end + 8 + byteOffset, byteLength / Type.BYTES_PER_ELEMENT);
    };
    const geometry = new BufferGeometry();
    const positions = new Float32BufferAttribute(view(0, Float32Array), 3);
    const indices = Array.from(view(3, Uint16Array));
    geometry.setAttribute("position", positions);
    geometry.setIndex(indices);
    const plane = new Mesh(geometry);
    plane.name = "MQ9";
    const pivot = mq9CameraGimbal(plane);
    const head = pivot.children[0];
    expect(head.material).toBe(plane.material);
    const vertices = head.geometry.attributes.position;
    expect(vertices.count).toEqual(516 * 3);
    expect(geometry.index.count + vertices.count).toEqual(indices.length);
    plane.updateMatrixWorld(true);
    let error = 0;
    for (let i = 0; i < vertices.count; i++) {
        const p = new Vector3().fromBufferAttribute(vertices, i).applyMatrix4(head.matrixWorld);
        const q = new Vector3().fromBufferAttribute(positions, indices[460 * 3 + i]);
        error = Math.max(error, p.distanceTo(q));
    }
    expect(error).toBeLessThan(1e-6);
    const fixed = plane.matrixWorld.clone(), before = head.matrixWorld.clone();
    pivot.rotation.y = .8;
    plane.updateMatrixWorld(true);
    expect(plane.matrixWorld.equals(fixed)).toBe(true);
    expect(head.matrixWorld.equals(before)).toBe(false);
});
