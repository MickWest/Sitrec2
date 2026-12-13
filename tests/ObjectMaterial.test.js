import {BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture} from "three";
import {materialNames, readObjectDesign} from "../src/ObjectDesign";
import {createObjectMaterial, objectMaterialMethods} from "../src/ObjectMaterial";

jest.mock("../src/Globals", () => ({}));

test.each(materialNames)("the preview and scene create a %s material without changing the saved parameters", type => {
    const {material} = readObjectDesign({material:type, color:"#2f6abc", roughness:.42});
    const before = JSON.stringify(material);
    const make = uniforms => createObjectMaterial(type.toLowerCase(), material.parameters, material, uniforms);
    const preview = make(), scene = make({nearPlane:{value:.1}, farPlane:{value:1e6}});
    expect(preview.type).toBe(scene.type);
    expect(JSON.stringify(material)).toBe(before);
    if (type === "gradient") {
        expect(preview.defines.OBJECT_PREVIEW).toBe(1);
        expect(scene.defines.OBJECT_PREVIEW).toBeUndefined();
        expect(scene.uniforms.farPlane.value).toBe(1e6);
    }
    const texture = preview.uniforms?.gradientMap?.value ?? preview.map;
    const dispose = jest.fn();
    texture?.addEventListener("dispose", dispose);
    preview.dispose();
    scene.dispose();
    if (type === "gradient" || type === "checkerboard") expect(dispose).toHaveBeenCalledTimes(1);
});

test("changing display modes releases the temporary maps and restores the original model paints", () => {
    const map = new Texture();
    const paints = [new MeshStandardMaterial({map}), new MeshStandardMaterial({color:0xff0000})];
    const model = new Group(), mesh = new Mesh(new BoxGeometry(), paints);
    model.add(mesh);
    const preview = {...objectMaterialMethods, model, common:{modelDisplayMode:"rawTexture"}};
    const originalDisposed = jest.fn(), copyDisposed = jest.fn();
    map.addEventListener("dispose",originalDisposed);
    preview.applyMaterialToModel();
    expect(mesh.material[0].map).not.toBe(map);
    mesh.material[0].map.addEventListener("dispose",copyDisposed);
    preview.common.modelDisplayMode = "lambert";
    preview.applyMaterialToModel();
    expect(copyDisposed).toHaveBeenCalledTimes(1);
    expect(mesh.material[0].map).toBe(map);
    preview.common = {modelDisplayMode:"normal",applyMaterial:true};
    preview.material = createObjectMaterial("basic",{color:"#123456"},{opacity:1,transparent:false,depthTest:true});
    preview.applyMaterialToModel();
    expect(mesh.material[1].color.getHexString()).toBe("123456");
    preview.restoreModelSourceMaterials();
    expect(mesh.material).toBe(paints);
    expect(originalDisposed).not.toHaveBeenCalled();
    preview.material.dispose();
    for (const paint of paints) paint.dispose();
    map.dispose();
    mesh.geometry.dispose();
});
