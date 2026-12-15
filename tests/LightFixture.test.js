import {Color, Group, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial, ShaderChunk, Vector3} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {FIXTURE_PRESETS, fixtureFields} from "../tools/vehicles/fixtureParameters.js";
import {generateDisplayVehicle} from "../tools/vehicles/generator.js";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe.js";
import {exportVehicleGLB} from "../tools/vehicles/exportGLB.js";
import {restoreFrozenFixture} from "../src/procedural/FrozenFixture";
import {addAreaLightSupport} from "../src/rendering/LocalLighting";
import {captureVehicleLightOverrides} from "../src/procedural/VehicleLightState";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";

const recipe = (id, edits = {}) => {
    const preset = FIXTURE_PRESETS.find(p => p.id === id);
    return createVehicleRecipe({...preset.parameters, ...edits},preset.name,id);
};
const objects = (root, predicate) => {
    const list = [];
    root.traverse(part => {if (predicate(part)) list.push(part);});
    return list;
};
function emitter(root) {
    const lights = objects(root,part => part.isLight);
    expect(lights).toHaveLength(1);
    return lights[0];
}
function direction(light) {
    light.updateWorldMatrix(true,false);
    return new Vector3(0,0,-1).transformDirection(light.matrixWorld);
}

test.each([
    ["light-point","PointLight"], ["light-spot","SpotLight"],
    ["light-area","RectAreaLight"], ["light-strip","RectAreaLight"],
])("%s has a visible emitter and illuminates by default", (id,type) => {
    const design = recipe(id), model = generateDisplayVehicle(design);
    const lamp = emitter(model.root);
    expect(readVehicleRecipe(JSON.parse(JSON.stringify(design)))).toEqual(design);
    expect(lamp.type).toBe(type);
    expect(lamp.intensity).toBeGreaterThan(0);
    expect(lamp.visible).toBe(true);
    expect(model.fixtureLens.visible).toBe(true);
    expect(model.stats.size.length()).toBeGreaterThan(0);
    expect(lamp.userData).toMatchObject({illuminates:true,designerLight:true,showSource:true});
    const controls = fixtureFields(design.parameters.lightType);
    for (const field of controls) expect(design.parameters).toHaveProperty(field.key);
    expect(controls.find(x => x.key === "intensity").label.endsWith("cd/m²")).toBe(type==="RectAreaLight");
    disposeVehicle(model.root);
});

test("a marker from an older sitch keeps its point source without opting into surface lighting", () => {
    const marker = createVehicleRecipe({craftStyle:"light",lampColor:"#f0ffff", intensity:510},"Marker","legacy-light");
    const model = generateDisplayVehicle(marker);
    expect(marker.parameters.lightType).toBeUndefined();
    expect(model.updateFixture).toBeUndefined();
    expect(emitter(model.root).userData.designerLight).toBeUndefined();
    expect(emitter(model.root).intensity).toBe(510);
    disposeVehicle(model.root);
});

test("downward panels pivot and extend from a fixed anchor, including on a rotated parent", () => {
    const model = generateDisplayVehicle(recipe("light-area",{lightPan:-90,wallOffset:.7,panelRoll:57}));
    const parent = new Group();
    parent.add(model.root);
    const light = emitter(model.root);
    expect(ShaderChunk.lights_physical_pars_fragment).not.toContain("T1 = normalize( V - N * dot( V, N ) );");
    expect(direction(light).distanceTo(new Vector3(0,-1,0))).toBeLessThan(1e-10);
    expect(light.getWorldPosition(new Vector3()).distanceTo(new Vector3(.7,0,0))).toBeLessThan(1e-10);
    parent.rotation.z = Math.PI/2;
    parent.position.set(4000000,305000,4970000);
    expect(direction(light).distanceTo(new Vector3(1,0,0))).toBeLessThan(1e-10);
    expect(model.root.position.length()).toBe(0);
    expect(model.root.getObjectByName("Mounting arm").visible).toBe(true);
    disposeVehicle(model.root);
});

test("spot uses full beam angle and aims along its local axis", () => {
    const model = generateDisplayVehicle(recipe("light-spot",{lightPan:90,lightTilt:0,coneAngle:32,softness:55,lightRange:17}));
    const light = emitter(model.root);
    expect(light.angle).toBeCloseTo(16*Math.PI/180);
    expect(light.penumbra).toBeCloseTo(.55);
    expect(light.distance).toBe(17);
    const beam = light.target.getWorldPosition(new Vector3()).sub(light.getWorldPosition(new Vector3())).normalize();
    expect(beam.distanceTo(new Vector3(-1,0,0))).toBeLessThan(1e-10);
    expect(direction(light).distanceTo(beam)).toBeLessThan(1e-10);
    disposeVehicle(model.root);
});

test("a live edit preserves the fixture and independently controls source and illumination", () => {
    const model = generateDisplayVehicle(recipe("light-area"));
    const lamp = emitter(model.root), lens = model.fixtureLens;
    const p = {...model.recipe.parameters, intensity:34.5, lampColor:"#bbddff", sourceWidth:1.35,showSource:false};
    model.updateFixture(p);
    expect(emitter(model.root)).toBe(lamp);
    expect(lamp.width).toBe(1.35);
    expect(lens.scale.x).toBe(1.35);
    expect(lamp.color).toEqual(new Color("#bbddff"));
    expect(lamp.visible).toBe(true);
    expect(objects(model.root,part => part.isMesh && part.visible)).toHaveLength(0);
    expect(model.root.userData.sitrecVehicleRecipe.parameters).toEqual(p);
    expect(captureVehicleLightOverrides([{light:lamp}],{Lamp:{intensity:5}})).toEqual({});
    model.updateFixture({...p,illuminates:false,showSource:true});
    expect(lamp.visible).toBe(false);
    expect(lens.visible).toBe(true);
    model.updateFixture({...p,intensity:0,showSource:true});
    expect(lamp.visible).toBe(false);
    expect(lens.material.color.getHex()).toBe(0);
    disposeVehicle(model.root);
});

test("invalid emitter types fail and geometry, range and pitch stay in bounds", () => {
    expect(() => recipe("light-area",{lightType:"invalid"})).toThrow("Unknown light type");
    expect(recipe("light-area",{lightTilt:-95,sourceWidth:-2,sourceHeight:Infinity}).parameters)
        .toMatchObject({lightTilt:-90,sourceWidth:.02,sourceHeight:.24});
    expect(recipe("light-spot",{lightRange:-2,coneAngle:300,softness:250}).parameters)
        .toMatchObject({lightRange:0,coneAngle:175,softness:100});
});

test.each([MeshPhongMaterial,MeshLambertMaterial])("%p retains other shader customizations and gets panel irradiance", Type => {
    const mat = new Type();
    const previous = mat.onBeforeCompile = jest.fn();
    const shader = {fragmentShader:"#include <lights_pars_begin>\n#include <lights_fragment_begin>"};
    addAreaLightSupport(addAreaLightSupport(mat)).onBeforeCompile(shader);
    expect(shader.fragmentShader.match(/vec3 panelDiffuse/g)).toHaveLength(1);
    expect(previous).toHaveBeenCalledTimes(1);
    expect(shader.fragmentShader).toContain("vec3 panelDiffuse");
    expect(shader.fragmentShader).toContain("material.diffuseColor * panelDiffuse");
    const standard = new MeshStandardMaterial(), original = standard.onBeforeCompile;
    expect(addAreaLightSupport(standard).onBeforeCompile).toBe(original);
});

describe("frozen fixtures", () => {
    const fileReader = global.FileReader;
    beforeAll(() => {global.FileReader = class {
        readAsArrayBuffer(blob) {blob.arrayBuffer().then(result => {this.result = result; this.onloadend?.();});}
    };});
    afterAll(() => {global.FileReader = fileReader;});

    test.each([
        ["light-area",true,true],["light-strip",false,false],
        ["light-point",false,true],["light-spot",true,false],
    ])("%s survives a GLB round trip with independent visibility flags", async (id,showSource,illuminates) => {
        const design = recipe(id,{intensity:40,wallOffset:.5,showSource,illuminates});
        const {bytes} = await exportVehicleGLB(design);
        const {scene} = await new GLTFLoader().parseAsync(bytes,"");
        const root = scene.children.find(part => part.userData.sitrecVehicleRecipe);
        const faces = objects(root,part => part.userData.fixtureLens);
        const portable = emitter(root), p = design.parameters;
        expect(portable.type).toBe(id==="light-point" ? "PointLight" : "SpotLight");
        const peak = p.lightType==="area" ? 40*p.sourceWidth*p.sourceHeight : 40;
        expect(portable.intensity).toBeCloseTo(illuminates ? peak : 0);
        const asset = restoreFrozenFixture({scene,format:"glb"},root);
        expect(asset.recipe).toEqual(design);
        const light = emitter(scene);
        if (showSource) expect(asset.fixtureLens).toBe(faces[0]);
        expect(light.isRectAreaLight === true).toBe(p.lightType === "area");
        expect(light.intensity).toBe(40);
        expect(light.visible).toBe(illuminates);
        expect(asset.fixtureLens.visible).toBe(showSource);
        asset.updateFixture({...p,showSource:true,illuminates:true,intensity:17});
        expect(light.visible).toBe(true);
        expect(light.intensity).toBe(17);
        expect(asset.fixtureLens.visible).toBe(true);
        if (light.isRectAreaLight) expect(direction(light).y).toBeCloseTo(-1);
        disposeVehicle(scene);
    });
});
