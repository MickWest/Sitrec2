/** @jest-environment jsdom */
import {canAnimate} from "../src/timeline/AnimationControls";
import {Group, Vector3} from "three";
import GUI, {Controller} from "../src/js/lil-gui.esm";
import {NodeMan, markSitchDirty} from "../src/Globals";
import {CNode3DLight} from "../src/nodes/CNode3DLight";
import {proceduralObjectMethods} from "../src/nodes/CNode3DObjectProcedural";
import {addFixtureControls} from "../src/procedural/FixtureControls";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateDisplayVehicle} from "../tools/vehicles/generator.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";

jest.mock("../src/Globals", () => ({NodeMan:{get:jest.fn(),disposeRemove:jest.fn()},
    Globals:{},Sit:{fps:30},markSitchDirty:jest.fn(),setRenderOne:jest.fn()}));
jest.mock("../src/nodes/CNode3D", () => ({CNode3D:class {
    constructor(v) {this.id = v.id;}
    addSimpleSerial() {}
    update() {}
    dispose() {}
}}));
jest.mock("../src/nodes/CNodeGUIValue", () => ({}));
jest.mock("../src/nodes/CNodeGUIColor", () => ({}));
jest.mock("../src/threeExt", () => ({}));
jest.mock("../src/ModelLoader", () => ({}));
jest.mock("../src/atmosphere/terrestrialRefraction", () => ({installTerrestrialRefractionOnShaderMaterial() {}}));
jest.mock("../src/showError", () => ({}));

let gui;
beforeEach(() => {
    window.matchMedia = () => ({matches:false});
    Controller.prototype.tooltip = GUI.prototype.tooltip = function() {return this;};
    gui = new GUI({autoPlace:false,injectStyles:false});
    jest.clearAllMocks();
});
afterEach(() => gui.destroy());

test("the designer swaps type-specific controls without retaining duplicate sliders", () => {
    const params = {lightType:"point"};
    const change = jest.fn();
    addFixtureControls(gui,params,{change,canChangeType:true});
    const names = () => gui.controllers.map(c => c.property);
    const type = () => gui.controllers.find(c => c.property === "lightType");
    expect(names()).not.toContain("lightTilt");
    type().setValue("spot");
    expect(names()).toEqual(expect.arrayContaining(["lightPan","lightTilt","softness","coneAngle","lightRange"]));
    type().setValue("area");
    expect(names()).not.toContain("coneAngle");
    expect(names()).not.toContain("lightRange");
    expect(names()).toEqual(expect.arrayContaining(["sourceWidth","sourceHeight","wallOffset","panelRoll"]));
    expect(names().filter(key => key==="intensity")).toHaveLength(1);
    expect(change).toHaveBeenLastCalledWith("lightType","area");
});

test("the live folder writes through to its recipe, glow and light without replacing any of them", () => {
    const recipe = createVehicleRecipe({craftStyle:"light",lightType:"area",intensity:48,sourceWidth:1,sourceHeight:.5});
    const model = generateDisplayVehicle(recipe);
    const scene = new Group();
    scene.add(model.root);
    const lamp = model.root.getObjectByName("Lamp");
    const node = new CNode3DLight({id:"Fixture_Lamp",scene,light:lamp});
    const browse = gui.add({browse() {}},"browse");
    const remove = gui.add({remove() {}},"remove");
    const folder = gui.addFolder("Lights");
    const request = {};
    const object = {...proceduralObjectMethods,id:"Fixture",lights:[node],model:model.scene,
        proceduralModel:{mode:"procedural",recipe},currentModel:request,installedModel:request,
        updateVehicleControls:jest.fn(),cacheModelBounds:jest.fn(),rebuildBoundingBox:jest.fn(),
        lightsFolder:folder,vehicleControls:{browse}};
    NodeMan.get.mockImplementation(id => id==="Fixture" ? object : undefined);
    object.configureVehicleModel(model);
    const control = key => folder.controllers.find(c => c.property===key);
    expect(folder.domElement.previousElementSibling).toBe(browse.domElement);
    expect(folder.domElement.nextElementSibling).toBe(remove.domElement);
    expect(control("lightType")).toBeUndefined();
    const brightness = control("intensity");
    for (const key of ["lampColor", "intensity", "illuminates", "showSource", "sourceWidth", "sourceHeight",
        "lightTilt", "lightPan", "panelRoll", "wallOffset"]) expect([key, canAnimate(control(key))]).toEqual([key,true]);
    expect(brightness._undoBinding.capture()).toBe(48);
    brightness.setValue(32);
    expect(lamp.intensity).toBe(32);
    expect(node.peakCandela).toBeCloseTo(16);
    expect(node.candelaToward(0,new Vector3(0,4,0),new Vector3())).toBe(0);
    expect(node.candelaToward(0,new Vector3(0,-4,0),new Vector3())).toBeCloseTo(16);
    expect(object.cacheModelBounds).not.toHaveBeenCalled();
    control("sourceWidth").setValue(2);
    expect(object.cacheModelBounds).toHaveBeenCalledTimes(1);
    expect(lamp.width).toBe(2);
    expect(node.peakCandela).toBeCloseTo(32);
    control("illuminates").setValue(false);
    expect(lamp.visible).toBe(false);
    expect(node._object.visible).toBe(true);
    control("showSource").setValue(false);
    control("illuminates").setValue(true);
    expect(node._object.visible).toBe(false);
    expect(model.fixtureLens.visible).toBe(false);
    expect(lamp.visible).toBe(true);
    expect(node.candelaToward(0,new Vector3(0,-4,0),new Vector3())).toBe(0);
    expect(JSON.parse(request.vehicleKey).recipe.parameters).toMatchObject({intensity:32,showSource:false,sourceWidth:2});
    expect(object.captureVehicleOverrides()).toEqual({});
    expect(model.scene.userData.sitrecVehicleRecipe.parameters).toEqual(recipe.parameters);
    brightness._undoBinding.restore(48);
    expect(brightness.getValue()).toBe(48);
    expect(lamp.intensity).toBe(48);
    expect(control("intensity")).toBe(brightness);
    expect(markSitchDirty).toHaveBeenCalled();
    node.dispose();
    disposeVehicle(model.root);
});
