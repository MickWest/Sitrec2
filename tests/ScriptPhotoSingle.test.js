import {jest} from "@jest/globals";
import {BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Texture, TextureLoader} from "three";
import {acquireLivePhoto, ScriptPhotoSingle} from "../src/scriptedVideo/ScriptPhotoSingle";
import {disposeLivePhotoMaterials} from "../src/scriptedVideo/ScriptPhotoView";

jest.mock("../src/Globals", () => ({Globals: {equatorRadius: 6378137, polarRadius: 6378137}}));
jest.mock("../src/configUtils", () => ({SITREC_APP: "/local/"}));
jest.mock("../src/PanoramicCamera", () => ({isPanoramicCamera: camera => !!camera.panoramic}));
jest.mock("../src/SphericalMath", () => ({getLocalUpVector: p => p.clone().normalize()}));
afterEach(() => jest.restoreAllMocks());

function fixture() {
    const scene = new Scene(), camera = new PerspectiveCamera();
    const geometry = new BoxGeometry(), material = new MeshStandardMaterial({name: "Body paint"});
    const object = new Mesh(geometry, material);
    object.userData.parameters = {vehicleType: "car"};
    scene.add(object);
    const direct = jest.fn(), debug = {checkShaderErrors: false, onShaderError: jest.fn()};
    const renderer = {renderBufferDirect: direct, debug, getCurrentViewport: v => v.set(0, 0, 1920, 1080)};
    const draw = jest.fn(() => renderer.renderBufferDirect(camera, scene, geometry, material, object, null));
    const view = {
        camera, renderer, id: "mainView",
        renderCanvas: jest.fn(() => view.scriptPhotoPass ? view.scriptPhotoPass.world(view, scene, draw) : draw()),
    };
    return {view, renderer, direct, scene, camera, geometry, material, object, draw};
}

test("script capture draws once and waits for the compositor to request a warm-up retry", async () => {
    const {view, direct, renderer, draw, material, geometry, object} = fixture();
    const load = jest.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(new Texture());
    const pass = new ScriptPhotoSingle();
    pass.renderView(view, 4);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
    expect(pass.needsTextures).toBe(true);
    expect(direct.mock.calls[0][3]).toBe(material);
    expect(view.scriptPhotoPass).toBeUndefined();
    expect(renderer.renderBufferDirect).toBe(direct);
    await pass.loadMissing();
    expect(pass.needsTextures).toBe(false);
    expect(pass.textures).toEqual(["clearcoat"]);
    for (const i of [4, 5, 6]) pass.renderView(view, i);
    expect(view.renderCanvas.mock.calls).toEqual([[4], [4], [5], [6]]);
    expect(draw).toHaveBeenCalledTimes(4);
    expect(direct).toHaveBeenCalledTimes(4);
    expect(load).toHaveBeenCalledTimes(1);
    expect(pass.styledDraws).toBe(3);
    const variant = direct.mock.calls[1][3];
    expect(variant).not.toBe(material);
    expect(direct.mock.calls[2][3]).toBe(variant);
    expect(direct.mock.calls[2][2]).toBe(geometry);
    expect(direct.mock.calls[2][4]).toBe(object);
    expect(object.material).toBe(material);
    pass.dispose();
});

test.each([{id: "videoView"}, {id: "video"}, {id: "other"}, {camera: null}, {isIR: true},
    {id: "lookView", frameBand: "IR"}, {id: "lookView2", isLookView: true, isIR: true},
    {id: "lookView", effectsEnabled: true, effectPasses: [{effectName: "Thermal", enabled: true}]},
    {camera: {panoramic: true}}, {frameRenderMode: "physicalThermal"}, {isXRPresenting: () => true}])(
    "excluded views draw normally without a texture request, %j", changes => {
        const {view, direct, material} = fixture();
        const pass = new ScriptPhotoSingle();
        Object.assign(view, changes);
        pass.renderView(view, 40);
        expect(view.renderCanvas).toHaveBeenCalledWith(40);
        expect(direct.mock.calls[0][3]).toBe(material);
        expect(pass.needsTextures).toBe(false);
        pass.dispose();
    });

test.each([{id: "lookView"}, {id: "lookView2", isLookView: true},
    {id: "lookView", renderMode: "physicalThermal", frameBand: "EO", frameRenderMode: "visible"}])(
    "Look-only scripts use the same single-pass materials, %j", options => {
        const {view, material, direct, renderer} = fixture();
        Object.assign(view, options);
        const pass = new ScriptPhotoSingle();
        pass.materials.textures.maps.set("clearcoat", new Texture());
        pass.renderView(view, 20);
        expect(direct).toHaveBeenCalledTimes(1);
        expect(direct.mock.calls[0][3]).not.toBe(material);
        expect(pass.styledDraws).toBe(1);
        expect(view.scriptPhotoPass).toBeUndefined();
        expect(renderer.renderBufferDirect).toBe(direct);
        pass.dispose();
    });

test("non-mesh, landscape and building tile submissions bypass viewport lookup and classification", () => {
    const {view, material, direct, renderer, object, draw, scene} = fixture();
    const pass = new ScriptPhotoSingle();
    const select = jest.spyOn(pass.materials, "select");
    const viewport = jest.spyOn(renderer, "getCurrentViewport");
    for (const [target, key] of [[object, "isSitrecTile"], [material, "_dayNightUniforms"],
        [material.userData, "isTerrainDayNight"], [object, "isMesh"]]) {
        const previous = target[key];
        target[key] = key !== "isMesh";
        pass.world(view, scene, draw);
        target[key] = previous;
    }
    expect(direct).toHaveBeenCalledTimes(4);
    expect(direct.mock.calls.every(call => call[3] === material)).toBe(true);
    expect(viewport).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(pass.needsTextures).toBe(false);
    pass.dispose();
});

test("scripted studio lighting is suppressed throughout an enhanced draw and restored on error", () => {
    const {view, scene} = fixture(), pass = new ScriptPhotoSingle();
    const a = {studioLight: {value: true}}, b = {studioLight: {value: false}};
    expect(() => pass.world(view, scene, () => {
        expect(a.studioLight.value).toBe(false);
        expect(b.studioLight.value).toBe(false);
        throw new Error("interrupted");
    }, [a,b])).toThrow("interrupted");
    expect(a.studioLight.value).toBe(true);
    expect(b.studioLight.value).toBe(false);
    pass.dispose();
});

test("live views share a pending load and release the texture after the final view closes", async () => {
    const main = fixture(), look = fixture(), pending = [], redraw = jest.fn();
    look.view.id = "lookView";
    const load = jest.spyOn(TextureLoader.prototype, "loadAsync").mockImplementation(() =>
        new Promise(resolve => pending.push(resolve)));
    const a = acquireLivePhoto(main.scene, redraw);
    const b = acquireLivePhoto(main.scene, redraw);
    expect(a.pass).toBe(b.pass);
    a.pass.world(main.view, main.scene, main.draw);
    b.pass.world(look.view, look.scene, look.draw);
    expect(load).toHaveBeenCalledTimes(1);
    a.release();
    a.release();
    const texture = new Texture(), dispose = jest.spyOn(texture, "dispose");
    pending[0](texture);
    await new Promise(setImmediate);
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();
    b.pass.world(look.view, look.scene, look.draw);
    expect(look.direct.mock.calls[1][3]).not.toBe(look.material);
    disposeLivePhotoMaterials({iterate(fn) {fn("lookView", {disposePhotoMaterials: b.release});}});
    expect(dispose).toHaveBeenCalledTimes(1);
    const next = acquireLivePhoto(main.scene, redraw);
    expect(next.pass).not.toBe(a.pass);
    next.release();
});

test("live Main submits each object once and requests a redraw only after load", async () => {
    const {view, renderer, direct, material, scene, camera, geometry, object, draw} = fixture();
    let resolve;
    const pending = new Promise(done => { resolve = done; });
    const load = jest.spyOn(TextureLoader.prototype, "loadAsync").mockReturnValue(pending);
    const requestRender = jest.fn(), onError = jest.fn();
    const pass = new ScriptPhotoSingle({live: true, requestRender, onError});
    for (let i = 0; i < 2; i++) pass.world(view, scene, draw);
    expect(load).toHaveBeenCalledTimes(1);
    expect(requestRender).not.toHaveBeenCalled();
    expect(direct.mock.calls.map(call => call[3])).toEqual([material, material]);
    const texture = new Texture();
    const release = jest.spyOn(texture, "dispose");
    resolve(texture);
    await new Promise(setImmediate);
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    pass.world(view, scene, () => {
        draw();
        renderer.renderBufferDirect(camera.clone(), scene, geometry, material, object, null);
        renderer.renderBufferDirect(camera, new Scene(), geometry, material, object, null);
    });
    expect(direct.mock.calls[2][3]).not.toBe(material);
    expect(direct.mock.calls[3][3]).toBe(material);
    expect(direct.mock.calls[4][3]).toBe(material);
    expect(draw).toHaveBeenCalledTimes(3);
    expect(renderer.renderBufferDirect).toBe(direct);
    pass.dispose();
    expect(release).toHaveBeenCalledTimes(1);
});

test("toggling off during a live fetch releases late assets without waking the view", async () => {
    const {view, scene, draw} = fixture();
    const texture = new Texture();
    const release = jest.spyOn(texture, "dispose");
    jest.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(texture);
    const requestRender = jest.fn(), onError = jest.fn();
    const pass = new ScriptPhotoSingle({live: true, requestRender, onError});
    pass.world(view, scene, draw);
    pass.dispose();
    await new Promise(setImmediate);
    expect(release).toHaveBeenCalledTimes(1);
    expect(requestRender).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
});

test("a failed live load keeps Main usable without retrying every frame", async () => {
    const {view, scene, draw, direct, material} = fixture();
    const load = jest.spyOn(TextureLoader.prototype, "loadAsync").mockRejectedValue(new Error("unavailable"));
    const requestRender = jest.fn(), onError = jest.fn();
    const pass = new ScriptPhotoSingle({live: true, requestRender, onError});
    pass.world(view, scene, draw);
    await new Promise(setImmediate);
    pass.world(view, scene, draw);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(direct.mock.calls[1][3]).toBe(material);
    pass.dispose();
});

test("a shader failure stops capture after restoring its temporary hooks", () => {
    const {view, renderer, direct} = fixture();
    const pass = new ScriptPhotoSingle();
    const previous = {...renderer.debug};
    direct.mockImplementationOnce(() => renderer.debug.onShaderError());
    expect(() => pass.renderView(view, 1)).toThrow(/shader failed/);
    expect(renderer.debug).toEqual(previous);
    expect(renderer.renderBufferDirect).toBe(direct);
    expect(view.scriptPhotoPass).toBeUndefined();
    pass.dispose();
});

test("rest textures of a finished script expire from the live cache", async () => {
    const {view, geometry, object} = fixture();
    const pass = new ScriptPhotoSingle();
    jest.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(new Texture());
    const root = new Group();
    object.name = "Top";
    root.add(object);
    const actors = [{root, rig: {skins: [{geometry, position: geometry.attributes.position.array}]}}];
    pass.renderView(view, 0, actors);
    await pass.loadMissing();
    pass.renderView(view, 0, actors);
    const rest = pass.materials.rest.get(actors[0].rig.skins[0].position);
    const release = jest.spyOn(rest, "dispose");
    for (let i = 0; i < 65; i++) pass.materials.prepare([]);
    expect(pass.materials.rest.size).toBe(0);
    expect(release).toHaveBeenCalledTimes(1);
    pass.dispose();
});
