import {jest} from "@jest/globals";
import {
    AdditiveBlending, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, ShaderMaterial, Texture,
} from "three";
import {ScriptPhotoClassification} from "../src/scriptedVideo/ScriptPhotoClassification";
import {modelKind} from "../src/scriptedVideo/ScriptPhotoModels";

jest.mock("../src/configUtils", () => ({SITREC_APP: "/local/"}));

function vehicle(name = "Body paint") {
    const source = new MeshStandardMaterial({name});
    const mesh = new Mesh(undefined, source);
    const root = new Group(), body = new Group();
    root.add(body);
    body.add(mesh);
    root.userData.parameters = {vehicleType: "car"};
    const cache = new ScriptPhotoClassification();
    return {root, body, mesh, source, cache, get: () => cache.get(mesh.material, mesh)};
}

test("static classifications survive animation and update on in-place name and material edits", () => {
    const {get, mesh, source} = vehicle();
    const hit = get();
    expect(hit).toEqual({kind: "paint", map: "clearcoat"});
    mesh.position.set(1, 2, 3);
    source.color.setHex(0xabcdef);
    expect(get()).toBe(hit);
    const version = source.version;
    source.name = "Registration";
    expect(get()).toBeNull();
    source.name = "Wheel alloy";
    expect(get()).toEqual({kind: "metal", map: "alloy"});
    mesh.name = "Light";
    expect(get()).toBeNull();
    mesh.name = "Hub";
    expect(get().kind).toBe("metal");
    expect(source.version).toBe(version);
    mesh.material = new MeshBasicMaterial({name: "Wheel alloy"});
    expect(get()).toBeNull();
});

test.each([
    m => { m.transparent = true; },
    m => { m.opacity = .5; },
    m => { m.depthWrite = false; },
    m => { m.wireframe = true; },
    m => { m.alphaMap = new Texture(); },
    m => { m.alphaTest = .5; },
    m => { m.emissive.g = 1; },
    m => { m.map = {isVideoTexture: true}; },
    m => { m.userData.thermalOnly = true; },
    m => { m.blending = AdditiveBlending; },
    m => { m.defines.SITREC_RIBBED_FACADE = 0; },
])("a previously eligible material can become excluded (%#)", edit => {
    const {get, source} = vehicle();
    expect(get().map).toBe("clearcoat");
    edit(source);
    expect(get()).toBeNull();
});

test("reparenting, helper names, exclusion flags and nested vehicle edits invalidate both directions", () => {
    const {get, root, body, mesh} = vehicle("Fuselage paint");
    expect(get().map).toBeNull();
    root.userData.parameters.vehicleType = "aircraft";
    expect(get().map).toBe("airliner");
    root.userData.parameters.rotorLayout = "single";
    expect(get().map).toBe("helicopter");
    body.userData.thermalOnly = true;
    expect(get()).toBeNull();
    body.userData.thermalOnly = false;
    expect(get().map).toBe("helicopter");
    root.name = "CameraHelper";
    expect(get()).toBeNull();
    const other = new Group();
    other.add(body);
    expect(get().map).toBeNull();
    other.userData.sitrecVehicleRecipe = {parameters: {vehicleType: "aircraft"}};
    expect(get().map).toBe("airliner");
    body.userData.md900Preset = true;
    expect(get().map).toBe("helicopter");
    body.userData.md900Preset = false;
    mesh.userData.ignoreContextMenu = true;
    expect(get()).toBeNull();
    mesh.userData.ignoreContextMenu = false;
    expect(get().map).toBe("airliner");
});

test("shared sources, actor pose eligibility and rig changes remain independent", () => {
    const {root, mesh, source, cache} = vehicle("");
    const other = new Mesh(mesh.geometry, source);
    mesh.name = "Top";
    root.name = "Person rig";
    expect(cache.get(source, mesh)).toEqual({kind: "soft", map: null});
    expect(cache.get(source, other).kind).toBe("solid");
    expect(cache.get(source, mesh, true)).toEqual({kind: "cloth", map: "knit"});
    expect(cache.get(source, mesh, false).kind).toBe("soft");
    root.name = "";
    expect(cache.get(source, mesh).kind).toBe("solid");
});

test("unlabelled landmark boxes keep their flat colours while named building parts can be styled", () => {
    const {root, mesh, cache} = vehicle("");
    root.userData.nodeId = "synthBuilding_test";
    mesh.material = Array.from({length: 3}, () => new MeshLambertMaterial({flatShading: true}));
    for (const slot of mesh.material) expect(cache.get(slot, mesh)).toBeNull();
    const roof = mesh.material[1];
    roof.name = "Roof";
    expect(cache.get(roof, mesh)).toEqual({kind: "roof", map: "cladding"});
    roof.name = "";
    expect(cache.get(roof, mesh)).toBeNull();
});

test("synthesized buildings can reassign unnamed roles inside the same array", () => {
    const {root, mesh, source, cache} = vehicle("");
    const slots = [source, new MeshStandardMaterial(), new MeshStandardMaterial()];
    mesh.material = slots;
    const get = () => cache.get(source, mesh);
    expect(get().kind).toBe("solid");
    root.userData.nodeId = "synthBuilding_test";
    expect(get().kind).toBe("masonry");
    slots.unshift(slots.pop());
    expect(get()).toEqual({kind: "roof", map: "cladding"});
    slots.push(new MeshStandardMaterial());
    expect(get()).toBeNull();
    mesh.material = source;
    expect(get().kind).toBe("solid");
});

test("tile and terrain flags exclude cached models without disabling other users of the material", () => {
    const {get, mesh, source, cache} = vehicle();
    const other = new Mesh(mesh.geometry, source);
    const hit = get();
    expect(hit.kind).toBe("paint");
    mesh.isSitrecTile = true;
    expect(get()).toBeNull();
    expect(modelKind(source, mesh)).toBeNull();
    expect(cache.get(source, other).kind).toBe("paint");
    mesh.isSitrecTile = false;
    expect(get()).toBe(hit);
    source.userData.isTerrainDayNight = true;
    expect(get()).toBeNull();
    expect(cache.get(source, other)).toBeNull();
    source.userData.isTerrainDayNight = false;
    expect(get()).toBe(hit);
});

test("only concrete overlays respond to the slab uniforms, never terrain or 3D tiles", () => {
    const {get, mesh} = vehicle();
    const source = mesh.material = new ShaderMaterial({
        defines: {SURFACE_DETAIL: 1},
        uniforms: {surfaceSize: {}, imageCorners: {}, slabSize: {value: 0}},
    });
    expect(get()).toBeNull();
    source.uniforms.slabSize.value = 2;
    expect(get()).toEqual({kind: "concrete", map: "concrete"});
    source.userData.isTerrainDayNight = true;
    expect(get()).toBeNull();
    source.userData.isTerrainDayNight = false;
    mesh.isSitrecTile = true;
    expect(get()).toBeNull();
    mesh.isSitrecTile = false;
    expect(get().kind).toBe("concrete");
    source.wireframe = true;
    expect(get()).toBeNull();
});
