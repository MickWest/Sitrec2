/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {Group, PerspectiveCamera, Vector3} from "three";
import {NodeMan} from "../src/Globals";
import {GlobalScene} from "../src/LocalFrame";
import {runScriptJS} from "../src/scriptedVideo/ScriptJSRunner";
import {computeCamera, prepareEvents} from "../src/scriptedVideo/ScriptCameraEngine";
import {phoneFrame} from "../src/scriptedVideo/ScriptPhoneFrame";
import {ScriptPeople} from "../src/scriptedVideo/ScriptPerson";

jest.mock("../src/Globals", () => ({NodeMan:{get:jest.fn()}, Sit:{frames:360, fps:30}}));
jest.mock("../src/LocalFrame", () => ({GlobalScene:new (jest.requireActual("three").Scene)()}));
jest.mock("../src/threeExt", () => ({getVisiblePointBelow:p => p.clone().setY(.075*p.x)}));
jest.mock("../src/LLA-ECEF-ENU", () => ({}));
jest.mock("../src/SphericalMath", () => ({
    getLocalUpVector:() => new (jest.requireActual("three").Vector3)(0,1,0),
    getLocalNorthVector:() => new (jest.requireActual("three").Vector3)(0,0,-1),
    getLocalEastVector:() => new (jest.requireActual("three").Vector3)(1,0,0),
}));

let look, marker;
const vec = () => new Vector3();
const at = t => 30*t;
beforeEach(() => {
    look = new PerspectiveCamera(46, 9/16, .1, 1000);
    look.position.set(0,1.65,3);
    look.rotation.set(.57,-1.1,-.24,"YXZ");
    marker = new Group();
    const nodes = {
        lookCamera:{camera:look}, cameraObject:{group:marker},
        mainView:{camera:new PerspectiveCamera(36,16/9)},
    };
    NodeMan.get.mockImplementation(id => nodes[id]);
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
        createRadialGradient:() => ({addColorStop:jest.fn()}), fillRect:jest.fn()
    });
});
afterEach(() => {
    jest.restoreAllMocks();
    GlobalScene.clear();
});

test.each(["portrait", "landscape"])("the %s phone lens, feet and camera agree when seeking", async orientation => {
    const s = await runScriptJS([
        'person("look", 7, {orientation:"'+orientation+'", height:1.83, raise:[1,2]});',
        'await phoneCamera("look", 3, {back:1.4, right:-.68, aim:-.6, fov:42});',
        'await phoneCamera("look", 4, {enter:true});',
    ].join("\n"));
    expect(s.errors).toEqual([]);
    expect(s.totalDuration).toBe(7);
    prepareEvents(s.events,"main",at);
    const actors = new ScriptPeople(s.events);
    expect(actors.warnings).toEqual([]);
    await actors.ready;
    const a = actors.actors[0];
    const start = look.quaternion.clone();
    try {
        const poseAt = t => computeCamera(s.cameraBeats,t,at).pose;
        let first;
        for (const [t,angle] of [[5,0],[.5,.4],[6.999999,-1.1],[5,0]]) {
            look.quaternion.copy(start);
            look.rotateY(angle);
            actors.update(t, at(t));
            expect(marker.visible).toBe(false);
            const frame = phoneFrame(look,a.event.options,t);
            expect(a.rig.aperture.getWorldPosition(vec()).distanceTo(look.position)).toBeLessThan(1e-8);
            for (const {shoe} of a.rig.limbs) {
                const sole = shoe.getWorldPosition(vec());
                expect(sole.y).toBeCloseTo(.075*sole.x,8);
            }
            if (t>=2) {
                expect(a.rig.phone.getWorldDirection(vec()).dot(frame.forward)).toBeCloseTo(1,8);
                expect(a.rig.screen.getWorldPosition(vec()).distanceTo(frame.display)).toBeLessThan(1e-7);
            }
            const pose = poseAt(t);
            if (t===5) {
                const sample = [pose.position, pose.up, ...a.rig.limbs.map(l => l.shoe.getWorldPosition(vec()))];
                if (first) expect(sample).toEqual(first);
                first = sample;
            }
            if (t>6.99) {
                expect(pose.phoneView.cover).toBeCloseTo(1);
                expect(pose.position.distanceTo(look.position)).toBeLessThan(1e-7);
                expect(pose.lookTarget.sub(pose.position).normalize().dot(frame.forward)).toBeCloseTo(1,8);
                expect(pose.up.dot(frame.cameraUp)).toBeCloseTo(1,8);
                expect(pose.fov).toBeCloseTo(look.getEffectiveFOV(),8);
            }
        }
        actors.update(7,210);
        expect(marker.visible).toBe(true);
        expect(a.root.visible).toBe(false);
        actors.update(4,120);
        expect(a.root.visible).toBe(true);
    } finally {
        actors.dispose();
    }
    expect(GlobalScene.children).toHaveLength(0);
    expect(marker.visible).toBe(true);
});

test.each([
    ['person("look",4,{orientation:"diagonal"})',"orientation"],
    ['person("look",4,{height:7})',"height"],
    ['person("look",4,{raise:[3,5]})',"raising"],
    ['phoneCamera("main",2)',"witness"],
    ['phoneCamera("look",2,{enter:true,fov:45})',"lens"],
])("reject invalid phone shot %s", async (line,reason) => {
    const s = await runScriptJS("await "+line+";");
    expect(s.errors.join(" ")).toContain(reason);
});

test("a vertical shot still has a finite horizontal heading", () => {
    for (const pitch of [Math.PI/2,-Math.PI/2]) {
        look.rotation.set(pitch,-1.2,.3,"YXZ");
        const {heading,up,left} = phoneFrame(look);
        expect(heading.dot(up)).toBeCloseTo(0,9);
        expect(left.length()).toBeCloseTo(1,9);
    }
});
