import {Vector3} from "three";
import {
    captureObjectDesign, changeDesignSource, createObjectGeometry, geometryNames, geometrySource, installObjectDesign,
    materialNames, migrateObjectLengths, readObjectDesign,
} from "../src/ObjectDesign";
import {objectDesignControl} from "../src/ObjectDesignAPI";
import {dimensionKeys} from "../src/ObjectDesignControls";
import {gTypes, materialTypes} from "../src/nodes/CNode3DObjectGeometry";

jest.mock("../src/Globals", () => ({}));
jest.mock("../src/i18n", () => ({t: (key, options) => options?.defaultValue ?? key}));

const roundTrip = value => JSON.parse(JSON.stringify(value));
const recipe = {format:"sitrec-procedural-vehicle",version:1,name:"Own design",parameters:{vehicleType:"bird",wingSpan:2}};
function object(data, scale = 1) {
    const node = {
        getObjectDesign() {return captureObjectDesign(this);},
        applyObjectDesign(design) {installObjectDesign(this, readObjectDesign({objectDesign:design}), name => name);},
        captureVehicleOverrides() {return this.vehicleLightOverrides;},
        modelLengthHint: () => 0,
        objectModels: {"PA-28-181": {file:"data/models/PA28.glb"}},
    };
    installObjectDesign(node, readObjectDesign(data, scale), name => name === "models/PA28.glb" ? "PA-28-181" : name);
    return node;
}

test.each(geometryNames)("legacy %s restores registry argument order, creates a mesh and round trips", shape => {
    const original = geometrySource(shape);
    const parameters = Object.fromEntries(Object.entries(original.parameters).reverse());
    const node = object({modelOrGeometry:"geometry",model:"stale.glb",proceduralModel:{mode:"procedural",recipe},
        common:{geometry:shape,material:"phong",rotateX:-10,rotateY:14,rotateZ:90},geometryParams:parameters});
    const design = node.getObjectDesign();
    expect(design.source).toEqual(original);
    expect(design.transform).toMatchObject({rotateX:-10,rotateY:14,rotateZ:90});
    expect(node.proceduralModel).toBeNull();
    expect(node.selectModel).toBeUndefined();
    expect(Object.keys(node.geometryParams)).toEqual(Object.keys(gTypes[shape].params));
    const mesh = createObjectGeometry(design.source);
    mesh.computeBoundingBox();
    const size = mesh.boundingBox.getSize(new Vector3());
    expect(size.toArray().every(Number.isFinite)).toBe(true);
    if (shape === "capsule") expect(size.z).toBeCloseTo(parameters.totalLength);
    mesh.dispose();
    expect(object({objectDesign:roundTrip(design)}).getObjectDesign()).toEqual(design);
});

test.each(materialNames)("legacy %s preserves all shading parameters and common flags", type => {
    const old = {modelOrGeometry:"model",model:"models/PA28.glb",common:{applyMaterial:true,material:type,transparent:true,
        opacity:.45,depthTest:false,modelDisplayMode:"lambert"},materialParams:{color:"#ab89cd",roughness:.17,reverse:true}};
    const design = object(old).getObjectDesign();
    expect(design.source).toEqual({kind:"model",name:"PA-28-181"});
    expect(design.material).toMatchObject({type,transparent:true,depthTest:false,opacity:.45,applyMaterial:true});
    expect(Object.keys(design.material.parameters)).toEqual(Object.keys(materialTypes[type.toLowerCase()].params));
    expect(design.displayMode).toBe("lambert");
    if (type === "physical") expect(design.material.parameters.roughness).toBe(.17);
    if (type === "gradient") expect(design.material.parameters.reverse).toBe(true);
    expect(object({objectDesign:roundTrip(design)}).getObjectDesign()).toEqual(design);
});

test("named dimensions, obsolete colors and partial mods use the old values and the missing defaults", () => {
    const node = object({common:{geometry:"box",material:"phong",debugTextureOnly:true},geometryParams:{depth:7,width:12,unused:60},
        materialParams:{color:[1,0,0],specularcolor:"#ab0000"}});
    expect(node.geometryParams).toEqual({width:12,height:1,depth:7});
    expect(node.materialParams).toMatchObject({color:"#ff0000",specular:"#ab0000"});
    expect(node.common.modelDisplayMode).toBe("rawTexture");
    expect(object({material:"physical",specularcolor:"red"}).materialParams.specularColor).toBe("#ff0000");
    expect(object({modelOrGeometry:"sphere",radius:.24}).geometryParams.radius).toBe(.24);
    expect(object({model:"my file.ply"}).getObjectDesign().source).toEqual({kind:"model",name:"my file.ply"});
});

test.each(["longestSide","targetLength","length","modelLength"])("%s was in display units and SI takes precedence", key => {
    const old = {modelOrGeometry:"model",model:"example.glb",common:{[key]:10}};
    const design = object(old,.3048).getObjectDesign();
    expect(design.transform.lengthM).toBeCloseTo(3.048);
    expect(object({objectDesign:design},1).modelLengthM).toBeCloseTo(3.048);
    old.common.modelLengthSI = 0;
    expect(object(old,.3048).modelLengthM).toBe(0);
});

test.each(["frozen","procedural"])("%s recipes, light, thermal and solar changes in a draft cannot mutate the scene", mode => {
    const old = {modelOrGeometry:"model",model:"unused",proceduralModel:{mode,recipe,file:"baked.glb"},vehicleAnimation:false,
        vehicleLightOverrides:{lamp:{intensity:12}},thermal:{mode:"uniform",temperatureK:410,zones:{paint:{emissivity:.4}}},
        solarSurface:{enabled:true,internalHeatFluxWm2:120}};
    const node = object(old);
    const draft = node.getObjectDesign();
    const saved = roundTrip(draft);
    expect(saved.source).toMatchObject({mode,kind:"procedural",animation:false});
    expect(saved.source.file).toBe(mode === "frozen" ? "baked.glb" : undefined);
    expect(saved.source.name).toBeUndefined();
    draft.source.recipe.parameters.wingSpan = 45;
    draft.source.lightOverrides.lamp.intensity = 90;
    draft.thermal.zones.paint.emissivity = .9;
    draft.solarSurface.enabled = false;
    expect(node.getObjectDesign()).toEqual(saved);
    expect(object({objectDesign:saved}).getObjectDesign()).toEqual(saved);
    const thermal = node.thermal;
    node.applyObjectDesign(changeDesignSource(draft,geometrySource("cylinder")));
    expect(node.thermal).toBe(thermal);
    expect(node.thermal.zones).toEqual({});
    expect(node.proceduralModel).toBeNull();
    expect(node.solarSurface.enabled).toBe(false);
});

test("script paths edit designs without any menu controllers or inactive recipes", () => {
    const node = object({proceduralModel:{mode:"procedural",recipe},modelLength:18,applyMaterial:true});
    const control = path => objectDesignControl(node, path, .3048);
    control("Geometry").setValue("sphere");
    control("Radius (m)").setValue(280);
    control("Mesh Detail/widthSegments").setValue(18);
    control("Material/Material Type").setValue("physical");
    control("Material/roughness").setValue(.87);
    control("Thermal surface/temperatureK").setValue(306);
    control("Rotate Y").setValue(52);
    expect(node.geometryParams).toMatchObject({radius:280,widthSegments:18});
    expect(node.materialParams.roughness).toBe(.87);
    expect(node.thermal.temperatureK).toBe(306);
    control("Thermal/Transmittance").setValue(.75);
    control("Thermal/Reflectance").setValue(.05);
    expect(control("Thermal/Emissivity").getValue()).toBeCloseTo(.2);
    expect(control("Thermal/Transmittance").getValue()).toBe(.75);
    expect(control("Thermal/Reflectance").getValue()).toBeCloseTo(.05);
    expect(node.common.rotateY).toBe(52);
    expect(node.modelLengthM).toBe(0);
    control("Model").setValue("PA-28-181");
    control("Solar surface heating (estimated)/airTemperatureK").setValue(288);
    expect(node.solarSurface.airTemperatureK).toBe(288);
    control("Model length (m)").setValue(20);
    expect(node.modelLengthM).toBe(20);
    control("Model Length (ft)").setValue(10);
    expect(node.modelLengthM).toBeCloseTo(3.048);
    expect(node.selectModel).toBe("PA-28-181");
    expect(node.proceduralModel).toBeNull();
    expect(node.common.applyMaterial).toBe(false);
    expect(control("Radius")).toBeUndefined();
    expect(control("__proto__")).toBeUndefined();
});

test("saved zero is native scale even when the original filename supplies a length", () => {
    const hint = () => 45;
    const objectDesign = readObjectDesign({model:"imported.glb"}, .3048, hint);
    expect(objectDesign.transform.lengthM).toBe(45);
    objectDesign.transform.lengthM = 0;
    expect(readObjectDesign({objectDesign}, .3048, hint).transform.lengthM).toBe(0);
    expect(readObjectDesign({model:"imported.glb", common:{modelLengthSI:0}}, .3048, hint).transform.lengthM).toBe(0);
    expect(readObjectDesign({geometry:"superegg",length:8}).transform.lengthM).toBe(0);
});

test("the menu mirrors each shape's principal dimensions and keeps mesh settings in the designer", () => {
    const keys = Object.fromEntries(geometryNames.map(shape => [shape,dimensionKeys(shape)]));
    expect(keys).toEqual({
        sphere:["radius"], ellipsoid:["radius","aspect"], box:["width","height","depth"],
        capsule:["radius","totalLength"], circle:["radius"], cone:["radius","height"],
        cylinder:["radiusTop","radiusBottom","height"], dodecahedron:["radius"],
        icosahedron:["radius"], octahedron:["radius"], ring:["innerRadius","outerRadius"],
        tetrahedron:["radius"], torus:["radius","tube"], torusknot:["radius","tube"],
        superegg:["radius","length","sharpness"], tictac:["radius","totalLength"],
    });
    const node = object({geometry:"sphere",radius:4});
    const live = node.geometryParams;
    const draft = node.getObjectDesign();
    draft.source.parameters.radius = 8;
    expect(live.radius).toBe(4);
    node.applyObjectDesign(draft);
    expect(node.geometryParams).toBe(live);
    expect(live.radius).toBe(8);
    live.radius = 11;
    expect(node.getObjectDesign().source.parameters.radius).toBe(11);
    expect(draft.source.parameters.radius).toBe(8);
    node.applyObjectDesign(changeDesignSource(draft,geometrySource("box")));
    expect(node.geometryParams).not.toBe(live);
    expect(node.geometryParams.radius).toBeUndefined();
});

test("old slider mods fill missing lengths once without overwriting SI, aliases, or unrelated nodes", () => {
    const names = ["only", "partial", "saved", "alias", "current", "other"];
    const owners = Object.fromEntries(names.map(id => [id,object({model:"file.glb"})]));
    const nodes = {exists:id => id === "other_modelLength", get:id => owners[id]};
    const mods = {
        only_modelLength:{value:10}, partial_modelLength:{value:20}, partial:{common:{}},
        saved_modelLength:{value:30}, saved:{common:{modelLengthSI:0}},
        alias_modelLength:{value:40}, alias:{common:{longestSide:16}},
        current_modelLength:{value:50}, current:{objectDesign:owners.current.getObjectDesign()},
        other_modelLength:{value:60}, unknown_modelLength:{value:70},
    };
    migrateObjectLengths(mods, nodes, .3048);
    expect(owners.only.modelLengthM).toBeCloseTo(3.048);
    expect(mods.partial.common).toEqual({modelLength:20});
    expect(mods.saved.common).toEqual({modelLengthSI:0});
    expect(mods.alias.common).toEqual({longestSide:16});
    expect(mods.current.objectDesign.transform.lengthM).toBe(0);
    expect(Object.keys(mods).filter(k => k.endsWith("_modelLength"))).toEqual(["other_modelLength", "unknown_modelLength"]);
});
