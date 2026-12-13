/** @jest-environment jsdom */
// A synthetic building that draws a Custom Object Designer building (CNodeSynthBuildingProcedural.js):
// the building's Material Type and flags apply to the design's materials, and the controls that
// shape only the plain box (Wall Color, Roof Color, Ridgeline Inset, Roof Eaves) hide while a
// design is in use.
import {afterAll, beforeAll, expect, jest, test} from "@jest/globals";
import {Box3, Color, ColorManagement, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, Vector3} from "three";
import {CNodeSynthBuilding} from "../src/nodes/CNodeSynthBuilding";
import {BOX_BUILDING, BUILDING_PRESETS, loadGenerator, presetDesign} from "../src/nodes/CNodeSynthBuildingProcedural";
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

// Sitrec runs with color management off (index.js), so a hex color is held as its sRGB values and
// patchMaterialForLinearOutput decodes it once in the shader. Jest's default is on.
let colorManagement;
beforeAll(() => {colorManagement = ColorManagement.enabled; ColorManagement.enabled = false;});
afterAll(() => {ColorManagement.enabled = colorManagement;});
const near = (a, b) => ["r", "g", "b"].every(c => Math.abs(a[c] - b[c]) < 1e-4);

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
            // The wall color's own sRGB values, as a plain box holds them: not decoded to linear,
            // which the shader patch would then decode a second time.
            expect(materials.some(m => near(m.color, new Color(wallColor)))).toBe(true);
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

test("a preset's design has the size of its kind unless the preset gives its own", () => {
    // Add -> Building Type sizes the new building from the design, so every preset needs a size.
    for (const preset of BUILDING_PRESETS) {
        const design = presetDesign(preset);
        for (const key of ["width", "length", "height", "roofRise"]) expect(Number.isFinite(design[key])).toBe(true);
        expect(design.groundKind).toBe(preset.parameters.groundKind);
    }
    // The arched hangar preset holds no size of its own: it takes the arched hangar's defaults.
    const hangar = presetDesign(BUILDING_PRESETS.find(p => p.id === "ground-arched-hangar"));
    expect([hangar.width, hangar.length, hangar.height, hangar.roofRise, hangar.bays]).toEqual([120, 60, 7, 9, 4]);
    // A preset's own values win over the defaults.
    const single = presetDesign(BUILDING_PRESETS.find(p => p.id === "ground-arched-hangar-single"));
    expect([single.width, single.length, single.height, single.roofRise, single.bays]).toEqual([40, 50, 4, 12, 1]);
});

test("the roof edge is level above the highest ground corner now, not where a drag last left it", async () => {
    await loadGenerator();
    // Ground rises 2 m from the edge 0-3 to the edge 1-2. A drag updates highPoint only after
    // buildMesh, so here it is still the low corner.
    const building = makeBuilding(OFFICE);
    building.vertices = [[-15, 0, -6], [15, 2, -6], [15, 2, 6], [-15, 0, 6]].map(p => ({position: new Vector3(...p)}));
    building.highPoint = building.vertices[0].position.clone();
    const {geometry, materials} = building.buildProceduralGeometry();
    try {
        const top = new Box3().setFromBufferAttribute(geometry.attributes.position).max.y;
        expect(top).toBeCloseTo(2 + building.roofAGL, 3);
    } finally {
        geometry.dispose();
        materials.forEach(m => m.dispose());
    }
});

test("setBuildingType sets the type and its changes, and does nothing when both are the same", () => {
    const building = Object.assign(makeBuilding(OFFICE), {buildMesh: jest.fn(),
        buildingTypeController: {updateDisplay: jest.fn()}, buildingParameters: {storeys: 5}});
    building.setBuildingType(OFFICE, {storeys: 5});
    expect(building.buildMesh).not.toHaveBeenCalled();
    building.setBuildingType("ground-warehouse", {doorCount: 3, width: 99});
    expect(building.buildingType).toBe("ground-warehouse");
    // The handles set the size, so a size in the changes is dropped.
    expect(building.buildingParameters).toEqual({doorCount: 3});
    expect(building.buildingTypeController.updateDisplay).toHaveBeenCalledTimes(1);
    expect(building.buildMesh).toHaveBeenCalledTimes(1);
    building.setBuildingType(BOX_BUILDING);
    expect([building.buildingType, building.buildingParameters, building.isProceduralBuilding()]).toEqual([BOX_BUILDING, {}, false]);
});
