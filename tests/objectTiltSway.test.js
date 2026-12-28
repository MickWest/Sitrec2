import {Object3D, Vector3} from "three";
import {CNodeControllerObjectTilt} from "../src/nodes/CNodeControllerObjectTilt";
import {LLAToECEF} from "../src/LLA-ECEF-ENU";
import {getLocalEastVector, getLocalUpVector} from "../src/SphericalMath";
import {setSit} from "../src/Globals";
import {horizontalTurnBank} from "../src/trackUtils";

beforeAll(() => setSit({fps: 30, simSpeed: 1}));

test.each([.5, 1, 2])("axial tilt resolves one g of lateral acceleration at %sx scene speed", simSpeed => {
    const frames = 6, fps = 30;
    setSit({frames, fps, simSpeed});
    try {
        const origin = new Vector3(6379137, 0, 0);
        const track = {frames, p(f) {
            const t = (Math.min(f, frames - 1) - 2) * simSpeed / fps;
            return origin.clone().add(new Vector3(0, .5 * 9.81 * t * t, 100 * t));
        }};
        for (const [mode, sign] of [["axialPush", 1], ["axialPull", -1]]) {
            for (const zeroG of [false, true]) {
                const object = new Object3D();
                object.position.copy(origin);
                const controller = Object.assign(Object.create(CNodeControllerObjectTilt.prototype), {
                    frames, fps, inputs: {track}, smoothedTrack: track, tiltType: mode + (zeroG ? "ZeroG" : ""),
                });
                controller.applyBanking(2, {_object: object, getUpVector: getLocalUpVector});
                const axis = new Vector3(0, 1, 0).applyQuaternion(object.quaternion);
                expect(axis.y).toBeCloseTo(sign * (zeroG ? 1 : Math.SQRT1_2), 7);
                expect(axis.x).toBeCloseTo(zeroG ? 0 : Math.SQRT1_2, 7);
            }
        }
    } finally { setSit({fps: 30, simSpeed: 1}); }
});

test("cresting a straight hill gives zero bank, and turns on the hill retain their sign and magnitude", () => {
    const pos = LLAToECEF(34, -118, 100), up = getLocalUpVector(pos);
    const east = getLocalEastVector(pos), north = up.clone().cross(east);
    const dt = 1 / 30;
    const velocity = (heading, climb) => north.clone().multiplyScalar(15 * Math.cos(heading))
        .addScaledVector(east, 15 * Math.sin(heading)).addScaledVector(up, climb).multiplyScalar(dt);
    for (const turn of [0, 0.2, -0.2]) {
        const bank = horizontalTurnBank(velocity(0, 4), velocity(turn, -4), velocity(turn / 2, 0), up, 1, dt);
        expect(bank).toBeCloseTo(Math.atan(15 * turn / 9.77468), 10);
    }
});

function controller(values) {
    // Only the tilt-and-sway step is under test; the banking modes leave the orientation alone here.
    const node = Object.assign(Object.create(CNodeControllerObjectTilt.prototype),
        {tiltAngle: 0, tiltDirection: 0, swayAmplitude: 0, swayPeriod: 2, _swayRotation: null}, values);
    node.applyBanking = () => {};
    return node;
}

// The banking modes leave the model's +Y along local up; start from that orientation.
function objectAt(lat, lon) {
    const object = new Object3D();
    object.position.copy(LLAToECEF(lat, lon, 300));
    object.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), getLocalUpVector(object.position));
    return object;
}

test("a fixed tilt leans the object's up axis toward the tilt direction by the tilt angle", () => {
    const object = objectAt(18.5, -67.1), node = controller({tiltAngle: 30, tiltDirection: 90});
    node.apply(0, {_object: object});
    const axis = new Vector3(0, 1, 0).applyQuaternion(object.quaternion);
    const up = getLocalUpVector(object.position), east = getLocalEastVector(object.position);
    expect(axis.dot(up)).toBeCloseTo(Math.cos(Math.PI / 6), 9);
    expect(axis.dot(east)).toBeCloseTo(Math.sin(Math.PI / 6), 9);
});

test("the lean is replaced each frame, not accumulated, and zero leaves the orientation unchanged", () => {
    const object = objectAt(18.5, -67.1), node = controller({tiltAngle: 10, tiltDirection: 0});
    const base = object.quaternion.clone();
    for (let frame = 0; frame < 5; frame++) node.apply(frame, {_object: object});
    const axis = new Vector3(0, 1, 0).applyQuaternion(object.quaternion);
    expect(axis.angleTo(getLocalUpVector(object.position))).toBeCloseTo(Math.PI / 18, 9);
    node.tiltAngle = 0;
    node.apply(5, {_object: object});
    expect(object.quaternion.angleTo(base)).toBeCloseTo(0, 6);
});

test("the sway swings sinusoidally about the fixed tilt with the given period", () => {
    const node = controller({tiltAngle: 5, swayAmplitude: 8, swayPeriod: 2});
    expect(node.leanAt(0)).toBeCloseTo(5, 12);
    expect(node.leanAt(15)).toBeCloseTo(13, 12);   // a quarter period
    expect(node.leanAt(45)).toBeCloseTo(-3, 12);   // three quarters
    expect(node.leanAt(60)).toBeCloseTo(5, 9);     // one period
    // At simSpeed 5 each frame is five times as much scene time, so a quarter period is 3 frames.
    setSit({fps: 30, simSpeed: 5});
    try {
        expect(node.leanAt(3)).toBeCloseTo(13, 12);
    } finally {setSit({fps: 30, simSpeed: 1});}
});

test("object banking, heading and lean controls share one collapsed folder", () => {
    const node = controller({tiltType: "banking"});
    const controls = {};
    const folder = {
        close: jest.fn().mockReturnThis(), destroy: jest.fn(),
        add: (_, key) => controls[key] = {
            name() {return this;}, tooltip() {return this;}, onChange() {return this;},
            listen() {return this;}, hide: jest.fn(), show: jest.fn(),
        },
    };
    const parent = {addFolder: jest.fn(() => folder)};
    node._createTiltGui(parent, {});
    expect(parent.addFolder).toHaveBeenCalledTimes(1);
    expect(folder.close).toHaveBeenCalled();
    expect(Object.keys(controls)).toEqual(["tiltType", "fixedHeading", "tiltAngle", "tiltDirection", "swayAmplitude", "swayPeriod"]);
    expect(controls.fixedHeading.hide).toHaveBeenCalled();
    node.tiltType = "fixedHeading";
    node._updateFixedHeadingGui();
    expect(controls.fixedHeading.show).toHaveBeenCalled();
    node._destroyTiltGui();
    expect(folder.destroy).toHaveBeenCalledTimes(1);
});
