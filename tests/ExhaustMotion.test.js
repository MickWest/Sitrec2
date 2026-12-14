import {BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3} from "three";
import {createExhaustMotion} from "../src/procedural/ExhaustMotion";

function layer(name, radius = 1) {
    const xyz = [];
    for (const outlet of [-5, 5]) {
        for (const d of [0, 4, 8, 12, 15.52, 19.04, 22.56]) {
            for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
                xyz.push(outlet + radius * x, radius * y, -17 - d);
            }
        }
    }
    const mesh = new Mesh(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(xyz, 3)));
    mesh.name = name;
    mesh.userData.thermal = {volume: true};
    return mesh;
}

test("billows travel aft across nested gas layers, with stationary outlets and repeatable seeks", () => {
    const inner = layer("JetExhaustLayer0"), outer = layer("JetExhaustLayer1", 2);
    const pose = createExhaustMotion(new Group().add(inner, outer));
    const position = inner.geometry.attributes.position;
    const original = position.array.slice();
    const centreX = (mesh, row) => mesh.geometry.attributes.position.getX(row * 4 + 1);
    pose(10);
    const first = position.array.slice();
    const x = centreX(inner, 3);
    expect(x).not.toBe(-5);
    expect(centreX(outer, 3)).toBeCloseTo(x);
    const version = position.version;
    pose(10);
    expect(position.version).toBe(version);
    pose(10 + 1 / 25);
    expect(centreX(inner, 4)).toBeCloseTo(x);
    expect(position.array).not.toEqual(first);
    for (const i of [0, 7 * 12]) {
        expect(position.array.slice(i, i + 12)).toEqual(original.slice(i, i + 12));
    }
    pose(10);
    expect(position.array).toEqual(first);
});

test("a long wake levels out near the runway and optionally shortens in the climb", () => {
    const mesh = layer("Engine0ExhaustLayer0");
    const position = mesh.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) position.setZ(i, -100 * (Math.floor(i / 4) % 7));
    Object.assign(mesh.userData, {thermalOnly:true, thermalEngineIndex:0, exhaust:{turbulence:0, runway:true}});
    const model = new Group().add(mesh);
    model.rotation.x = -.07;
    model.position.y = 10;
    const pose = createExhaustMotion(model, () => ({point:new Vector3(), up:new Vector3(0, 1, 0)}));
    pose(0);
    const tip = () => mesh.localToWorld(new Vector3().fromBufferAttribute(position, 24));
    expect(tip().y).toBeCloseTo(1);
    expect(position.getZ(24)).toBe(-600);
    const ground = position.array.slice();
    model.position.y = 100;
    pose(0);
    expect(position.getZ(24)).toBeCloseTo(-95.833, 2);
    expect(tip().y).toBeGreaterThan(90);
    model.position.y = 10;
    pose(0);
    expect(position.array).toEqual(ground);
});

test("other volumes, solid exhaust parts and incompatible mesh layouts stay untouched", () => {
    const flame = layer("Flame"), metal = layer("ExhaustLayer1"), malformed = layer("ExhaustLayer2");
    metal.userData.thermal.volume = false;
    malformed.geometry.attributes.position.setZ(0, 1);
    expect(createExhaustMotion(new Group().add(flame, metal, malformed))).toBeUndefined();
});
