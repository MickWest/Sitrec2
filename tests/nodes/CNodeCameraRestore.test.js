import {Group, Vector3} from "three";
import {CNodeCamera} from "../../src/nodes/CNodeCamera";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import * as terrain from "../../src/threeExt";
import {Globals, NodeMan, setNodeMan, setSit, setTrackManager, TrackManager} from "../../src/Globals";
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

test("follow turns with a southbound aircraft across the heading wrap, including reverse seeks", () => {
    const center=LLAToECEF(0,0,1000);
    // Here +Y is east and +Z is north. The turn crosses south at frame 4.
    const track={frames:10,p:f=>center.clone().add(new Vector3(0,-.1*(f-4)**2,-3*f))};
    NodeMan.add("turn",track);
    const camera=createNode("followTurn").camera;
    const view={camera,lockTrackName:"turn"};
    camera.position.copy(track.p(3)).add(new Vector3(8,0,60));
    camera.up.set(1,0,0);
    camera.lookAt(track.p(3));camera.updateMatrixWorld();
    const original=camera.clone();
    updateLockTrack(view,3);
    expect(view.lastLockHeading).toBeCloseTo(176.19,1);
    updateLockTrack(view,5);
    expect(view.lastLockHeading).toBeCloseTo(-176.19,1);
    const offset=camera.position.clone().sub(track.p(5));
    expect(offset.y).toBeCloseTo(7.965,2);
    expect(camera.getWorldDirection(new Vector3()).angleTo(offset.negate())).toBeLessThan(1e-7);
    updateLockTrack(view,3);
    expectSamePose(camera,original);
});

test("a long follow has the same local pose after playback, a direct seek or a loop", () => {
    const track = {frames: 361, p: f => LLAToECEF(56 + 3 * Math.sin(f * Math.PI / 300), 168 + f * .07, 10300)};
    NodeMan.add("flight", track);
    const camera = createNode("overTheOcean").camera;
    const view = {camera, lockTrackName:"flight"};
    camera.position.copy(track.p(0)).add(new Vector3(40, 90, 105));
    camera.up.copy(track.p(0)).normalize();
    camera.lookAt(track.p(0));
    camera.rotateZ(.1);
    camera.updateMatrixWorld();
    const initial = camera.clone();
    updateLockTrack(view, 0);
    updateLockTrack(view, 360);
    const direct = camera.clone();
    updateLockTrack(view, 70);
    updateLockTrack(view, 0);
    expectSamePose(camera, initial);
    for (let f = 1; f <= 360; f++) updateLockTrack(view, f);
    expectSamePose(camera, direct);
    const up = track.p(360).normalize();
    expect(camera.up.angleTo(up)).toBeLessThan(.0004);
    const back = track.p(360).sub(camera.position).normalize();
    expect(camera.getWorldDirection(new Vector3()).angleTo(back)).toBeLessThan(1e-7);
});

test("an onboard camera shares the runway lift of its aircraft before applying cabin offsets", () => {
    const node = createNode("source");
    node.aircraftView = {mode: "cockpit"};
    node.positionOffsetX = 0;
    node.positionOffsetY = 0.8;
    node.positionOffsetZ = 11;
    const raw = LLAToECEF(35, -88, 200);
    const lifted = LLAToECEF(35, -88, 203.1);
    const path = {frames: 1, p: () => raw};
    const aircraft = {modelOrGeometry: "model", currentModel: {file: "data/models/B737Max8.glb"},
        inputs: {position: {inputs: {sourceTrack: path}}}, cachedCenterToLowestPoint: 3.1};
    const previous = TrackManager;
    const clamp = jest.spyOn(terrain, "clampAboveGround").mockReturnValue(lifted);
    try {
        setTrackManager({iterate: fn => fn("flight", {trackNode: path}), objectForTrack: () => aircraft});
        const center = () => {
            const p = node.offsetPosition(raw, path, 0);
            return p.addScaledVector(node._aircraftBasis.up, -0.8).addScaledVector(node._aircraftBasis.forward, -11);
        };
        expect(center().distanceTo(lifted)).toBeLessThan(1e-7);
        expect(clamp).toHaveBeenCalledWith(raw, 3.1, true);
        node.forceAboveSurface = false;
        expect(center().distanceTo(raw)).toBeLessThan(1e-7);
        node.forceAboveSurface = true;
        aircraft.forceAboveSurface = false;
        expect(center().distanceTo(raw)).toBeLessThan(1e-7);
        aircraft.forceAboveSurface = true;
        aircraft.forceAboveSurfaceAlongLOS = true;
        expect(center().distanceTo(raw)).toBeLessThan(1e-7);
        aircraft.forceAboveSurfaceAlongLOS = false;
        aircraft.modelOrGeometry = "geometry";
        expect(center().distanceTo(raw)).toBeLessThan(1e-7);
        expect(clamp).toHaveBeenCalledTimes(1);
    } finally {
        clamp.mockRestore();
        setTrackManager(previous);
    }
});

test("a turn followed by a long pause does not keep orbiting the parked aircraft", () => {
    const track = {frames:2000, p:f => {
        const t = Math.min(0,f-250);
        return new Vector3(6378137,t,t*t*.01);
    }};
    NodeMan.add("parking", track);
    const camera = createNode("followParked").camera;
    camera.position.set(6378137+5,10,100);
    camera.lookAt(track.p(250));
    camera.updateMatrixWorld();
    const original = camera.clone();
    const view = {camera, lockTrackName:"parking"};
    for (const frame of [250,251,380,749,1999,250]) {
        updateLockTrack(view, frame);
        expect(view.lastLockHeading).toBeCloseTo(90.573,3);
        expectSamePose(camera,original);
    }
});

test("designer aim uses the selected seat, keeps saved PTZ edits and restores the outside projection", async () => {
    const node=createNode("lookCamera");
    const ptz={id:"ptzAngles",az:16,el:-21,fov:30,roll:3,relative:false,satellite:false,nearPlane:2};
    NodeMan.add(ptz.id,ptz);
    const outside={...ptz};
    node.positionOffsetX=2.75;
    node.orthographic=true;
    node.camera.updateProjectionMatrix();
    expect(node.camera.__sitrecOrthoMatrixActive).toBe(true);
    const lock={type:"named",object:"Moon"};
    node.celestialLock=lock;
    await node.setAircraftView({mode:"passenger",presetId:"737-300",seat:"12A",cleanliness:82,
        aim:{pan:-75,tilt:-5,fov:49}});
    expect(ptz).toMatchObject({az:-75,el:-5,fov:49,nearPlane:.008,relative:true,roll:0});
    expect(node.positionOffsetX).toBeCloseTo(-1.434,3);
    expect(node.orthographic).toBe(false);
    expect(node.camera.__sitrecOrthoMatrixActive).toBe(false);
    expect(node.celestialLock).toBeNull();
    const saved=JSON.parse(JSON.stringify(node.modSerialize()));
    ptz.az=-66;
    node.modDeserialize(saved);
    await node._aircraftReady;
    expect(node.aircraft.seatView.eye.seat).toBe("12A");
    expect(ptz.az).toBe(-66);
    await node.setAircraftView({mode:"cockpit",presetId:"737-300",seat:"Left"});
    expect(ptz.az).toBe(0);
    await node.setAircraftView(null);
    expect(node.positionOffsetX).toBe(2.75);
    expect(ptz).toMatchObject(outside);
    expect(node.orthographic).toBe(true);
    expect(node.camera.__sitrecOrthoMatrixActive).toBe(true);
    expect(node.celestialLock).toEqual(lock);
});
