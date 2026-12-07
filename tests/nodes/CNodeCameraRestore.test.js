import {Group, Vector3} from "three";
import {CNodeCamera} from "../../src/nodes/CNodeCamera";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {Globals, NodeMan, setNodeMan, setSit} from "../../src/Globals";
import {ECEFToLLAVD_radii, LLAToECEF} from "../../src/LLA-ECEF-ENU";
import {updateLockTrack} from "../../src/updateLockTrack";

beforeEach(() => {
    setNodeMan(new CNodeManager());
    setSit({lat: 35, lon: -88, frames: 10, fps: 30});
});

function createNode(id) {
    return new CNodeCamera({id, fov: 30, aspect: 1, near: 1, far: 8e8});
}

function expectSamePose(camera, original) {
    expect(camera.getWorldPosition(new Vector3()).distanceTo(original.position)).toBeLessThan(1e-5);
    for (const axis of [new Vector3(0, 1, 0), new Vector3(0, 0, -1)]) {
        const expected = axis.clone().applyQuaternion(original.quaternion);
        expect(axis.transformDirection(camera.matrixWorld).distanceTo(expected)).toBeLessThan(1e-8);
    }
    expect(camera.up.distanceTo(original.up)).toBeLessThan(1e-10);
}

test.each([[52392202, 177], [200, -48], [0, 180]])(
    "save/open and snapshot/reset retain roll at height %i and roll %i", (height, roll) => {
        const node = createNode("source"), cam = node.camera;
        cam.position.copy(LLAToECEF(39.695, -34.869, height));
        cam.up.copy(cam.position).normalize();
        cam.lookAt(0, 0, 0);
        cam.rotateZ(roll * Math.PI / 180);
        const original = cam.clone();
        let saved = JSON.parse(JSON.stringify(node.modSerialize()));
        const reopened = createNode("restored");
        for (let i = 0; i < 3; i++) {
            reopened.modDeserialize(saved);
            expectSamePose(reopened.camera, original);
            saved = JSON.parse(JSON.stringify(reopened.modSerialize()));
        }
        node.snapshotCamera();
        cam.position.set(1, 2, 3);
        cam.up.set(0, 1, 0);
        cam.rotateZ(1);
        node.resetCamera();
        expectSamePose(cam, original);
    });

test("a legacy save uses its own up reference after a new-format pose", () => {
    const node = createNode("restored"), cam = node.camera;
    node.modDeserialize(node.modSerialize());
    const pos = LLAToECEF(22, 45, 300);
    const target = LLAToECEF(22.1, 45.1, 100);
    const up = pos.clone().normalize();
    const lla = point => ECEFToLLAVD_radii(point).toArray();
    node.modDeserialize({startPosLLA: lla(pos), lookAtLLA: lla(target),
        upLLA: lla(pos.clone().addScaledVector(up, 1000)), fov: 37});
    const expected = cam.clone();
    expected.position.copy(pos);
    expected.up.copy(up);
    expected.lookAt(target);
    expectSamePose(cam, expected);
});

test("a saved world pose restores under a rotated and translated parent", () => {
    const node = createNode("attached"), cam = node.camera;
    const parent = new Group();
    parent.position.copy(LLAToECEF(27, -80, 300));
    parent.rotation.set(0.7, -0.2, 1.1);
    parent.add(cam);
    cam.position.set(4, 6, -10);
    cam.rotation.set(0.3, -0.4, 2.1);
    const saved = node.modSerialize();
    const expected = cam.clone();
    cam.getWorldPosition(expected.position);
    cam.getWorldQuaternion(expected.quaternion);
    cam.position.set(100, 60, 70);
    cam.rotation.set(0, 0, 0);
    node.modDeserialize(saved);
    expectSamePose(cam, expected);
});

test("following resumes from the restored frame without moving the saved camera twice", () => {
    const node = createNode("following");
    const track = {p: f => new Vector3(6378137, f * 100, 0)};
    NodeMan.add("flight", track);
    const view = {camera: node.camera, lockTrackName: "flight"};
    node.getRenderingView = () => view;
    const saved = node.modSerialize();
    updateLockTrack(view, 1);
    node.modDeserialize(saved);
    expect(view.lastLockPos).toBeNull();
    const restored = node.camera.position.clone();
    const previous = Globals.deserializing;
    try {
        Globals.deserializing = true;
        updateLockTrack(view, 0);
        Globals.deserializing = false;
        updateLockTrack(view, 7);
        expect(node.camera.position.distanceTo(restored)).toBeLessThan(1e-8);
        updateLockTrack(view, 8);
        expect(node.camera.position.y - restored.y).toBeCloseTo(100, 6);
    } finally {
        Globals.deserializing = previous;
    }
});
