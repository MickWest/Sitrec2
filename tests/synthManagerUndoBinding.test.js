/** @jest-environment jsdom */
// C3DSynthManager binds undo to the menu controls of a building or a cloud layer when it is
// created AND when it is loaded from a saved sitch. A control's own key (_undoKey, which a
// building's Design controls carry) keeps two same-named controls on one element apart.
import {expect, jest, test} from "@jest/globals";

const elements = {};
jest.mock("../src/ControllerUndo", () => ({bindControllerUndo: jest.fn()}));
jest.mock("../src/nodes/CNodeSynthBuilding", () => ({CNodeSynthBuilding: class {
    static deserialize(data) {return elements[data.id];}
}}));
jest.mock("../src/nodes/CNodeSynthClouds", () => ({CNodeSynthClouds: class {
    static deserialize(data) {return elements[data.id];}
}}));
jest.mock("../src/nodes/CNodeGroundOverlay", () => ({CNodeGroundOverlay: class {}}));
jest.mock("../src/nodes/CNodeGroundRegion", () => ({CNodeGroundRegion: class {}}));
jest.mock("../src/nodes/CNodeGroundGrid", () => ({CNodeGroundGrid: class {}}));
jest.mock("../src/nodes/CNodeSpotlight", () => ({CNodeSpotlight: class {}}));
jest.mock("../src/clouds/SpotlightField", () => ({SpotlightField: class {projectors = new Map();}}));
jest.mock("../src/Globals", () => ({Globals: {}, markSitchDirty: jest.fn(), setRenderOne: jest.fn(), Units: {},
    NodeMan: {get: id => elements[id]}}));
jest.mock("../src/CViewManager", () => ({ViewMan: {}}));
jest.mock("../src/ViewUtils", () => ({}));
jest.mock("../src/threeUtils", () => ({}));
jest.mock("../src/SphericalMath", () => ({}));
jest.mock("../src/LLA-ECEF-ENU", () => ({}));
jest.mock("../src/utils", () => ({}));
jest.mock("../src/raycastGround", () => ({}));

import {bindControllerUndo} from "../src/ControllerUndo";
import {C3DSynthManager} from "../src/C3DSynthManager";

const control = (property, value, _undoKey) => ({property, _undoKey, _name: property,
    getValue: () => value, save: jest.fn(() => value), load: jest.fn()});
function element(id, controls, extra = {}) {
    elements[id] = {id, ...extra, guiFolder: {controllersRecursive: () => controls}};
    return elements[id];
}
const bindingOf = c => bindControllerUndo.mock.calls.find(([bound]) => bound === c);

test("a saved sitch's buildings and cloud layers get their undo bindings on load", () => {
    const roof = control("roofAGL", 4), cover = control("coverage", .5);
    element("synthBuilding_1", [roof], {buildingID: "synthBuilding_1"});
    element("synthClouds_1", [cover], {cloudsID: "synthClouds_1"});
    new C3DSynthManager().deserialize({buildings: [{id: "synthBuilding_1"}], clouds: [{id: "synthClouds_1"}]});
    expect(bindingOf(roof)).toBeDefined();
    expect(bindingOf(cover)).toBeDefined();
});

test("undo restores a control by its own key, not by a property name another control shares", () => {
    // A procedural building's Design folder has a Wall Color of its own beside the hidden box one.
    const box = control("wallColor", "#111111"), design = control("wallColor", "#222222", "design.wallColor");
    const building = element("synthBuilding_2", [box, design], {buildingID: "synthBuilding_2"});
    new C3DSynthManager().bindElementControls(building);
    const [, capture, restore] = bindingOf(design);
    expect(capture()).toBe("#222222");
    restore("#333333");
    expect(design.load).toHaveBeenCalledWith("#333333");
    expect(box.load).not.toHaveBeenCalled();
    const [, , restoreBox] = bindingOf(box);
    restoreBox("#444444");
    expect(box.load).toHaveBeenCalledWith("#444444");
    expect(design.load).toHaveBeenCalledTimes(1);
});

test("undo of a Building Type change puts back the old type, design and roof heights", () => {
    const type = control("buildingType", "ground-warehouse");
    const building = element("synthBuilding_3", [type], {buildingID: "synthBuilding_3",
        roofAGL: 8, rooflineHeightAGL: 2,
        buildingType: "ground-warehouse", buildingParameters: {doorCount: 3}, setBuildingType: jest.fn()});
    new C3DSynthManager().bindElementControls(building);
    const [, capture, restore] = bindingOf(type);
    const before = capture();
    expect(before).toEqual({type: "ground-warehouse", parameters: {doorCount: 3}, heights: {height: 8, roofRise: 2}});
    // The capture is a copy: a later change to the building does not reach it.
    building.buildingParameters.doorCount = 1;
    building.roofAGL = 10.5;
    building.rooflineHeightAGL = 0;
    restore(before);
    expect(building.setBuildingType).toHaveBeenCalledWith("ground-warehouse", {doorCount: 3}, {height: 8, roofRise: 2});
    expect(type.load).not.toHaveBeenCalled();
});
