import {BufferGeometry, Group, Mesh, Vector3} from "three";

// The two bundled MQ-9 GLBs each store the ball and optical windows as one
// contiguous island in the fuselage mesh. The clean model is scaled and its
// compressed mesh uses a different triangle order. The mounting plate stays put.
export function mq9CameraGimbal(scene) {
    const body = scene.getObjectByName("MQ9");
    const geometry = body?.geometry;
    if (geometry?.index?.count !== 3344 * 3) return;
    const positions = geometry.attributes.position;
    const clean = positions.count === 3221;
    if (!clean && positions.count !== 2966) return;
    const pivot = clean ? new Vector3(0, -.41245, 2.765708) : new Vector3(0, -.412654, 2.472192);
    const start = (clean ? 2307 : 460) * 3, end = start + 516 * 3;
    const indices = Array.from(geometry.index.array);
    const turret = indices.splice(start, end - start);
    // Leave a replacement asset untouched if the faces no longer fit the ball.
    const point = new Vector3();
    if (turret.some(i => point.fromBufferAttribute(positions, i).distanceToSquared(pivot) > .23 ** 2)) return;

    const subset = new BufferGeometry();
    subset.attributes = geometry.attributes;
    subset.setIndex(turret);
    const head = new Mesh(subset.toNonIndexed(), body.material);
    head.name = "Camera housing";
    head.castShadow = body.castShadow;
    head.receiveShadow = body.receiveShadow;
    geometry.setIndex(indices);

    // The original windows face ten degrees down. Give the gimbal a +Z
    // optical axis and move that initial tilt into its rest rotation.
    const gimbal = new Group();
    gimbal.name = "Camera gimbal";
    gimbal.position.copy(pivot);
    gimbal.rotation.x = Math.PI / 18;
    head.geometry.translate(-pivot.x, -pivot.y, -pivot.z).rotateX(-gimbal.rotation.x);
    gimbal.add(head);
    body.add(gimbal);
    return gimbal;
}
