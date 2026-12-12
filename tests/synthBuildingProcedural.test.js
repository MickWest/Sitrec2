/** @jest-environment jsdom */
// A synthetic building that draws a Custom Object Designer building (CNodeSynthBuildingProcedural.js):
// the building's Material Type and flags apply to the design's materials, and the controls that
// shape only the plain box (Wall Color, Roof Color, Ridgeline Inset, Roof Eaves) hide while a
// design is in use.
import {expect, jest, test} from "@jest/globals";
import {Color, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, Vector3} from "three";
import {CNodeSynthBuilding} from "../src/nodes/CNodeSynthBuilding";
import {BOX_BUILDING, BUILDING_PRESETS, loadGenerator} from "../src/nodes/CNodeSynthBuildingProcedural";
import {groundShapeGroup} from "../tools/vehicles/groundParameters";

jest.mock("../src/nodes/CNode3DGroup", () => ({CNode3DGroup: class {}}));
jest.mock("../src/showError", () => ({}));
jest.mock("../src/SphericalMath", () => ({getLocalUpVector: () => new (require("three").Vector3)(0, 1, 0)}));
jest.mock("../src/LLA-ECEF-ENU", () => ({LLAToECEF: (lat, lon, alt) => new (require("three").Vector3)(lon, alt, lat)}));
jest.mock("../src/Globals", () => ({Globals: {settings: {}}, NodeMan: {get: jest.fn()},
    CustomManager: {saveGlobalSettings: jest.fn()}, setRenderOne: jest.fn()}));
jest.mock("../src/threeExt", () => ({getVisiblePointBelow: p => p.clone().setY(0), patchMaterialForLinearOutput: m => m}));
jest.mock("../src/CEventManager", () => ({EventManager: {addEventListener: jest.fn()}}));
jest.mock("../src/PageStructure", () => ({}));
jest.mock("../src/i18n", () => ({}));
jest.mock("../src/CViewManager", () => ({ViewMan: {get: jest.fn(), iterate: jest.fn(), iterateVisibleIncludingOverlays: jest.fn()}}));

const OFFICE = "ground-office-block";

function makeBuilding(buildingType, materialType = "lambert") {
    return Object.assign(Object.create(CNodeSynthBuilding.prototype), {
        buildingType, buildingParameters: {}, materialType,
        materialTransparent: false, materialOpacity: 1, materialDepthTest: true, materialWireframe: false,
        meshLocalOrigin: new Vector3(), roofAGL: 10.5, rooflineHeightAGL: 0,
        // A 30 m by 12 m footprint: corner 0 to 1 is the width, corner 0 to 3 the length.
        vertices: [[-15, 0, -6], [15, 0, -6], [15, 0, 6], [-15, 0, 6]].map(p => ({position: new Vector3(...p)})),
    });
}

test("the design's materials follow the building's Material Type and keep the design's colors", async () => {
    await loadGenerator();
    const preset = BUILDING_PRESETS.find(p => p.id === OFFICE);
    // A preset holds only its changes from the defaults of its kind.
    const wallColor = preset.parameters.wallColor ??
        groundShapeGroup(preset.parameters).fields.find(f => f.key === "wallColor").value;
    for (const [type, kind] of [["basic", MeshBasicMaterial], ["lambert", MeshLambertMaterial], ["phong", MeshPhongMaterial]]) {
        const {geometry, materials} = makeBuilding(OFFICE, type).buildProceduralGeometry();
        try {
            expect(materials.length).toBeGreaterThan(1);
            expect(materials.every(m => m.constructor === kind)).toBe(true);
            expect(materials.some(m => m.color.equals(new Color(wallColor)))).toBe(true);
            // Lit windows keep their glow in a material that can glow.
            if (type !== "basic") expect(materials.some(m => m.emissive.getHex() !== 0)).toBe(true);
        } finally {
            geometry.dispose();
            materials.forEach(m => m.dispose());
        }
    }
});

test("the opacity and flags of the building apply to the design's materials", async () => {
    await loadGenerator();
    const building = Object.assign(makeBuilding(OFFICE), {materialTransparent: true, materialOpacity: .4, materialWireframe: true});
    const {geometry, materials} = building.buildProceduralGeometry();
    expect(materials.every(m => m.transparent && m.opacity === .4 && m.wireframe)).toBe(true);
    geometry.dispose();
    materials.forEach(m => m.dispose());
});

test("the box-only controls show for the plain box and hide for a design", () => {
    const control = () => ({show: jest.fn(), hide: jest.fn()});
    for (const [type, shown] of [[BOX_BUILDING, true], [OFFICE, false]]) {
        const controls = {wallColorController: control(), roofColorController: control(),
            ridgelineInsetController: control(), roofEavesController: control()};
        Object.assign(makeBuilding(type), controls).updateBoxOnlyControls();
        for (const c of Object.values(controls)) {
            expect(c.show).toHaveBeenCalledTimes(shown ? 1 : 0);
            expect(c.hide).toHaveBeenCalledTimes(shown ? 0 : 1);
        }
    }
});
