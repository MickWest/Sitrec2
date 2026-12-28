import {jest} from "@jest/globals";
import {
    AdditiveBlending, AmbientLight, BoxGeometry, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, FloatType, Group, Line, Mesh,
    MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
    NearestFilter, NoColorSpace, RepeatWrapping, ShaderLib, ShaderMaterial, Texture, TextureLoader,
} from "three";
import {ScriptPhotoTextures, surfaceMapName, surfaceMaps, surfaceWeight} from "../src/scriptedVideo/ScriptPhotoTextures";
import {PerspectiveCamera, MirroredRepeatWrapping} from "three";
import {modelKind, shadeModel} from "../src/scriptedVideo/ScriptPhotoModels";
import {photoVariant, ScriptPhotoMaterials} from "../src/scriptedVideo/ScriptPhotoMaterials";
import {Globals} from "../src/Globals";

jest.mock("../src/configUtils", () => ({SITREC_APP: "/local/"}));
jest.mock("../src/SphericalMath", () => ({getLocalUpVector: point => point.clone().normalize()}));
afterEach(() => jest.restoreAllMocks());

const template = (type = "standard") => ({...ShaderLib[type], uniforms: {}});
const materials = () => {
    const cache = new ScriptPhotoMaterials();
    for (const name of Object.keys(surfaceMaps)) cache.textures.maps.set(name, new Texture());
    return cache;
};
const draw = (cache, mesh, material = mesh.material) => {
    const selection = cache.select(material, mesh, mesh.geometry, new PerspectiveCamera(), 1080);
    return cache.forDraw(material, mesh, mesh.geometry, selection);
};

// Compare only the added lines. Three's own templates naturally contain
// position, UV, alpha and depth writes. Their order must be preserved.
function additions(original, patched) {
    const lines = original.split("\n");
    let at = 0;
    const extra = patched.split("\n").filter(line => {
        if (line.trim() !== lines[at]?.trim()) return true;
        at++;
        return false;
    });
    expect(at).toBe(lines.length);
    return extra.join("\n");
}

test.each([
    ["standard", ["skin","hair","cloth","denim","leather","soft","paint","trim","rubber","glass","metal","airframe","solid"]],
    ["physical", ["paint","solid"]],
    ["basic", ["cladding","windows"]],
    ["lambert", ["roof","masonry"]],
    ["phong", ["brick","glass"]],
])("preserve the %s template's projection, coverage and depth", (type, kinds) => {
    for (const kind of kinds) {
        const shader = template(type);
        expect(shadeModel(shader, kind)).toBe(true);
        const vertex = additions(ShaderLib[type].vertexShader, shader.vertexShader);
        const fragment = additions(ShaderLib[type].fragmentShader, shader.fragmentShader);
        expect(vertex).not.toMatch(/\bgl_Position\b|\b(position|normal|transformed|objectNormal|uv|vUv)\b(?:\.\w+)?\s*[+*/-]?=/);
        expect(fragment).not.toMatch(/\b(discard|gl_FragDepth(?:EXT)?|gl_FragColor|opacity)\b|diffuseColor\.a\b/);
        expect(fragment).toContain("outgoingLight");
        expect(fragment).not.toContain("undefined");
        expect(vertex.includes("texelFetch(scriptRestMap")).toBe(["skin","hair","cloth","denim","leather"].includes(kind));
    }
});

test("the native phone, markings, signals, helpers and effects bypass the material pass", () => {
    const cache = materials(), geometry = new BoxGeometry();
    const excluded = [
        new Line(geometry, new MeshStandardMaterial()),
        ...["Registration", "Lit windows", "Headlamp lens", "Camera housing", "Number plate", "Display"]
            .map(name => new Mesh(geometry, new MeshStandardMaterial({name}))),
        ...[{emissive: 0x00ff00}, {blending: AdditiveBlending}, {wireframe: true}, {depthTest: false},
            {transparent: true}, {map: Object.assign(new Texture(), {isVideoTexture: true})}]
            .map(options => new Mesh(geometry, new MeshStandardMaterial(options))),
    ];
    for (const flag of ["vehicleLightLens", "aperture", "thermalOnly", "handleRole"]) {
        const mesh = new Mesh(geometry, new MeshStandardMaterial());
        mesh.userData[flag] = true;
        excluded.push(mesh);
    }
    const phone = new Group(), bezel = new Mesh(geometry, new MeshStandardMaterial());
    phone.name = "Phone";
    bezel.name = "Bezel";
    phone.add(bezel);
    for (const mesh of [...excluded, bezel]) expect(draw(cache, mesh)).toBe(mesh.material);
    cache.dispose();
});

test("multimaterial buildings select the drawn slot and preserve the mesh and transforms", () => {
    const cache = materials();
    const slots = [new MeshBasicMaterial({name: "Wall cladding"}), new MeshLambertMaterial({name: "Roof"}),
        new MeshPhongMaterial({name: "Brick plinth"}), new MeshPhysicalMaterial({name: "Lit windows"})];
    const geometry = new BoxGeometry(), mesh = new Mesh(geometry, slots);
    mesh.position.set(121, 33, 18);
    mesh.rotation.set(.4, .2, .1);
    mesh.updateMatrixWorld();
    const world = mesh.matrixWorld.clone(), vertices = geometry.attributes.position.array.slice();
    const variants = slots.map(m => draw(cache, mesh, m));
    expect(slots.map(m => modelKind(m, mesh))).toEqual(["cladding", "roof", "brick", null]);
    expect(variants[3]).toBe(slots[3]);
    const shader = template("basic");
    variants[0].onBeforeCompile(shader, {});
    expect(shader.uniforms.scriptCladdingMap.value).toBe(cache.textures.maps.get("cladding"));
    cache.dispose();
    expect(mesh.material).toBe(slots);
    expect(mesh.geometry).toBe(geometry);
    expect(geometry.attributes.position.array).toEqual(vertices);
    expect(mesh.matrixWorld).toEqual(world);
});

test("a variant keeps live render state, chains the source patch and owns only its listeners", () => {
    const source = new MeshStandardMaterial({name: "Cabin glazing", transparent: true, opacity: .6, depthWrite: false});
    const patch = jest.fn(function(shader) {
        expect(this).toBe(source);
        shader.uniforms.original = {value: 17};
        shader.vertexShader = "// existing projection\n" + shader.vertexShader;
    });
    source.onBeforeCompile = patch;
    let key = "first";
    source.customProgramCacheKey = () => key;
    const release = jest.fn();
    source.addEventListener("dispose", release);
    const cache = materials(), a = new Mesh(new BoxGeometry(), source), b = new Mesh(a.geometry, source);
    a.position.x = 6000000;
    b.position.z = 6000000;
    a.updateMatrixWorld();
    b.updateMatrixWorld();
    const variant = draw(cache, a), other = draw(cache, b);
    expect(variant).toBe(draw(cache, a));
    expect(variant).not.toBe(other);
    expect(variant.id).not.toBe(source.id);
    expect(variant.uuid).not.toBe(source.uuid);
    expect(variant.customProgramCacheKey()).toContain("first");
    key = "updated";
    expect(variant.customProgramCacheKey()).toContain("updated");
    source.opacity = .45;
    source.map = new Texture();
    expect(variant.map).toBe(source.map);
    expect(variant.opacity).toBe(.45);
    expect(variant.depthWrite).toBe(false);
    const shared = {tile: {value: 1}};
    const one = {...template(), uniforms: shared}, two = template();
    variant.onBeforeCompile(one, {});
    other.onBeforeCompile(two, {});
    expect(one.vertexShader).toContain("// existing projection");
    expect(one.uniforms.original.value).toBe(17);
    expect(one.uniforms.tile).toBe(shared.tile);
    expect(Object.keys(shared)).toEqual(["tile"]);
    expect(one.uniforms.scriptPhotoUp.value.toArray()).toEqual([1,0,0]);
    expect(two.uniforms.scriptPhotoUp.value.toArray()).toEqual([0,0,1]);
    const disposed = jest.fn();
    variant.addEventListener("dispose", disposed);
    cache.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
    expect(source.onBeforeCompile).toBe(patch);
    source.dispose();
    expect(release).toHaveBeenCalledTimes(1);
});

test("posed cloth reads the original XYZ across texture rows and frees the map at the end", () => {
    const cache = materials(), root = new Group(), geometry = new BufferGeometry();
    const position = Float32Array.from({length: 1026 * 3}, (_, i) => i * .25);
    geometry.setAttribute("position", new Float32BufferAttribute(position.slice(), 3));
    const mesh = new Mesh(geometry, new MeshStandardMaterial());
    mesh.name = "Top";
    root.name = "Scripted person";
    root.add(mesh);
    const actors = [{root, rig: {skins: [{geometry, position}]}}];
    root.visible = false;
    cache.prepare(actors);
    const first = draw(cache, mesh), replaced = jest.fn();
    first.addEventListener("dispose", replaced);
    root.visible = true;
    cache.prepare(actors);
    const variant = draw(cache, mesh), shader = template();
    expect(replaced).toHaveBeenCalledTimes(1);
    variant.onBeforeCompile(shader, {});
    const texture = shader.uniforms.scriptRestMap.value, released = jest.fn();
    texture.addEventListener("dispose", released);
    expect(texture.type).toBe(FloatType);
    expect(texture.minFilter).toBe(NearestFilter);
    expect(texture.flipY).toBe(false);
    expect(texture.image.width * texture.image.height).toBeGreaterThanOrEqual(1026);
    geometry.attributes.position.setXYZ(1024, -1, -2, -3);
    cache.prepare(actors);
    expect(draw(cache, mesh)).toBe(variant);
    expect(texture.image.data.slice(4096,4099)).toEqual(position.slice(3072,3075));
    expect(Object.keys(geometry.attributes)).toEqual(["position"]);
    expect(geometry.attributes.position.getX(1024)).toBe(-1);
    const next = position.slice();
    next[0] = 17;
    actors[0].rig.skins[0].position = next;
    cache.prepare(actors);
    const updated = draw(cache, mesh), changed = template();
    expect(updated).not.toBe(variant);
    updated.onBeforeCompile(changed, {});
    expect(changed.uniforms.scriptRestMap.value.image.data[0]).toBe(17);
    cache.dispose();
    expect(released).toHaveBeenCalledTimes(1);
});

test("ambient cavities use nearby rest samples in front of the surface and leave the pose alone", () => {
    const cache = materials(), root = new Group(), geometry = new BufferGeometry();
    const position = new Float32Array([0,0,0, .02,0,0, 0,0,.018, .2,0,0]);
    const normal = new Float32Array([0,0,1, 0,0,-1, 0,0,1, 0,0,1]);
    geometry.setAttribute("position", new Float32BufferAttribute(position.slice(), 3));
    const mesh = new Mesh(geometry, new MeshStandardMaterial());
    mesh.name = "Top";
    root.name = "Scripted person";
    root.add(mesh);
    const actors = [{root, rig: {skins: [{geometry, position, normal}]}}];
    cache.prepare(actors);
    const variant = draw(cache, mesh), shader = template();
    variant.onBeforeCompile(shader, {});
    const {data} = shader.uniforms.scriptRestMap.value.image;
    expect(data[3]).toBeGreaterThan(0);
    expect(data[3]).toBeLessThanOrEqual(1);
    expect([data[7], data[11], data[15]]).toEqual([0,0,0]);
    expect(shader.vertexShader).toContain("vScriptCavity = sampleRest.w");
    expect(shader.fragmentShader).toContain("getAmbientLightIrradiance(ambientLightColor)");
    expect(shader.fragmentShader).toContain("reflectedLight.directDiffuse");
    const baked = data.slice();
    geometry.attributes.position.setXYZ(2, 1, 2, 3);
    cache.prepare(actors);
    expect(draw(cache, mesh)).toBe(variant);
    expect(data).toEqual(baked);
    expect(geometry.attributes.position.getX(2)).toBe(1);
    expect(position[6]).toBe(0);
    cache.dispose();
});

test("finger contact follows the phone and clears on a hidden phone with the same material", () => {
    const cache = materials(), root = new Group(), geometry = new BoxGeometry();
    const hands = new Mesh(geometry, new MeshStandardMaterial());
    hands.name = "Hands";
    root.name = "Scripted person";
    const phone = new Group(), body = new Mesh(new BoxGeometry(.076,.154,.010));
    body.name = "Case";
    phone.add(body);
    root.add(hands, phone);
    const actors = [{root, rig: {phone, skins: [{geometry, position: geometry.attributes.position.array}]}}];
    const render = () => {
        root.updateMatrixWorld(true);
        cache.prepare(actors);
        return draw(cache, hands);
    };
    const variant = render(), shader = template();
    variant.onBeforeCompile(shader, {});
    const {scriptPhonePose, scriptPhoneBounds} = shader.uniforms;
    expect(scriptPhoneBounds.value.toArray()).toEqual([.038,.077,.005]);
    phone.rotation.x = .28;
    phone.position.set(.3, 1.5, .4);
    expect(render()).toBe(variant);
    expect(scriptPhonePose.value).toEqual(phone.matrix.clone().invert());
    phone.visible = false;
    expect(render()).toBe(variant);
    expect(scriptPhoneBounds.value.lengthSq()).toBe(0);
    expect(draw(cache, body)).toBe(body.material);
    cache.dispose();
});

test("tiles bypass classification and variant creation for the entire lifetime of a view", () => {
    const cache = materials(), source = new ShaderMaterial();
    source.userData.isTerrainDayNight = true;
    const tile = new Mesh(new BoxGeometry(), source);
    for (let i = 0; i < 65; i++) {
        cache.prepare([]);
        expect(draw(cache, tile)).toBe(source);
    }
    expect(cache.variants.size + cache.shared.size).toBe(0);
    cache.dispose();
});

test("cached finishes follow the view's sky and ambient light without changing the source or recompiling", () => {
    const cache = materials(), camera = new PerspectiveCamera();
    const sunLight = new DirectionalLight(), ambientLight = new AmbientLight(0xffffff, Math.PI * .25);
    const view = {camera}, lights = {sunLight, ambientLight};
    const sky = new Color(.45, .7, .85);
    const material = new MeshStandardMaterial({name: "Body paint"});
    const mesh = new Mesh(new BoxGeometry(), material);
    const glass = new Mesh(mesh.geometry, new MeshStandardMaterial({name: "Glass", transparent: true}));
    const shared = draw(cache, mesh), privateGlass = draw(cache, glass);
    const shader = template(), second = template();
    shared.onBeforeCompile(shader, {});
    privateGlass.onBeforeCompile(second, {});
    const {scriptPhotoSky: color, scriptSunDirection: direction} = shader.uniforms;
    expect(second.uniforms.scriptPhotoSky).toBe(color);
    expect(second.uniforms.scriptSunDirection).toBe(direction);
    expect(color.value.getHex()).toBe(0);
    sunLight.position.set(0, 0, 60000);
    sunLight.visible = false; // shadow mode uses an anchored viewSun
    ambientLight.color.setRGB(1, .8, .5);
    cache.updateEnvironment(view, sky, lights);
    const expected = sky.clone().convertSRGBToLinear().multiply(ambientLight.color).multiplyScalar(.25);
    expect(color.value).toEqual(expected);
    expect(direction.value.toArray()).toEqual([0, 0, 1]);
    expect(sky.toArray()).toEqual([.45, .7, .85]);
    sunLight.position.set(-60000, 0, 0);
    ambientLight.intensity = Math.PI * .5;
    cache.updateEnvironment(view, sky, lights);
    expect(color.value).toEqual(expected.multiplyScalar(2));
    expect(direction.value.toArray()).toEqual([-1, 0, 0]);
    ambientLight.layers.disableAll();
    cache.updateEnvironment(view, sky, lights);
    expect(color.value.getHex()).toBe(0);
    ambientLight.layers.enableAll();
    cache.updateEnvironment(view, sky, lights);
    cache.updateEnvironment(view, new Color(0), lights);
    expect(color.value.getHex()).toBe(0);
    cache.updateEnvironment(view, sky, lights);
    cache.prepare(); // sky skipped or disabled for the next pane
    expect(color.value.getHex()).toBe(0);
    expect(direction.value.lengthSq()).toBe(0);
    expect(draw(cache, mesh)).toBe(shared);
    expect(draw(cache, glass)).toBe(privateGlass);
    expect(material.roughness).toBe(1);
    cache.dispose();
});

test("paint and glass change roughness before native light and shadow evaluation", () => {
    for (const kind of ["paint", "glass", "metal", "airframe"]) {
        const shader = template();
        shadeModel(shader, kind);
        const fragment = shader.fragmentShader;
        const index = fragment.indexOf("roughnessFactor *=");
        expect(index).toBeGreaterThan(fragment.indexOf("#include <roughnessmap_fragment>"));
        expect(index).toBeLessThan(fragment.indexOf("#include <lights_fragment_begin>"));
        expect(fragment).toContain("spSky(reflect(-eye,n),up)");
        expect(fragment).toContain("dot(up,scriptSunDirection)");
        expect(fragment).not.toMatch(/keyDir|rimDir|bronze|stripe/);
    }
});

test("a changed shader template fails without changing the source", () => {
    const source = new MeshStandardMaterial(), original = source.onBeforeCompile;
    const variant = photoVariant(source, "paint", {});
    expect(() => variant.onBeforeCompile({...template(), fragmentShader: "void main() {}"}, {})).toThrow(/unsupported/i);
    expect(source.onBeforeCompile).toBe(original);
    variant.dispose();
});

test("compatible parts share one variant, with local up computed from each object's matrix", () => {
    const cache = materials(), source = new MeshStandardMaterial();
    const a = new Mesh(new BoxGeometry(), source), b = new Mesh(new BoxGeometry(), source);
    a.position.x = 6000000;
    b.position.z = 6000000;
    a.updateMatrixWorld();
    b.updateMatrixWorld();
    cache.prepare();
    const shared = draw(cache, a);
    expect(draw(cache, b)).toBe(shared);
    expect(shared).not.toBe(source);
    expect(shared.customProgramCacheKey()).toMatch(/solid\.shared$/);
    const shader = template();
    shared.onBeforeCompile(shader, {});
    expect(shader.uniforms.scriptPhotoUp).toBeUndefined();
    expect(shader.uniforms.scriptPolarScale.value).toBeCloseTo((Globals.equatorRadius / Globals.polarRadius) ** 2);
    expect(shader.vertexShader).toContain("modelMatrix[3].xyz");
    expect(additions(ShaderLib.standard.vertexShader, shader.vertexShader)).not.toMatch(/gl_Position|\btransformed\s*=/);
    expect(shader.fragmentShader).toContain("flat varying vec3 scriptPhotoUp");
    source.name = "Intake metal";
    const painted = draw(cache, a);
    expect(painted).not.toBe(shared);
    expect(draw(cache, b)).toBe(painted);
    expect(painted.customProgramCacheKey()).toMatch(/metal\.shared$/);
    source.name = "Headlamp lens";
    expect(draw(cache, a)).toBe(source);
    const release = jest.spyOn(shared, "dispose");
    const activeRelease = jest.spyOn(painted, "dispose");
    source.name = "Intake metal";
    for (let i = 0; i < 65; i++) {
        cache.prepare();
        expect(draw(cache, b)).toBe(painted);
    }
    expect(release).toHaveBeenCalledTimes(1);
    expect(activeRelease).not.toHaveBeenCalled();
    cache.dispose();
    expect(activeRelease).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
});

test("shadow and per-object callbacks keep separate uniforms even after sharing", () => {
    const cache = materials(), source = new MeshStandardMaterial();
    const a = new Mesh(new BoxGeometry(), source), b = new Mesh(a.geometry, source);
    const shared = draw(cache, a);
    expect(draw(cache, b)).toBe(shared);
    a.receiveShadow = true;
    const privateA = draw(cache, a);
    expect(privateA).not.toBe(shared);
    expect(privateA.customProgramCacheKey()).not.toBe(shared.customProgramCacheKey());
    b.onBeforeRender = () => {};
    expect(draw(cache, b)).not.toBe(shared);
    expect(draw(cache, b)).not.toBe(privateA);
    delete b.onBeforeRender;
    source.userData.stableShadowReceiverInstalled = true;
    expect(draw(cache, b)).not.toBe(shared);
    source.userData.stableShadowReceiverInstalled = false;
    expect(draw(cache, b)).toBe(shared);
    cache.dispose();
});

test("alternating distant and close views keep independent detail and reuse both variants", () => {
    const cache = materials();
    const source = new MeshStandardMaterial({name: "Cabin glazing", transparent: true, opacity: .5});
    const a = new Mesh(new BoxGeometry(), source), b = new Mesh(a.geometry, source);
    const vehicle = new Group();
    vehicle.userData.parameters = {vehicleType: "car"};
    vehicle.add(a, b);
    const at = z => {
        a.modelViewMatrix.makeTranslation(0, 0, z);
        return draw(cache, a);
    };
    const near = at(-15), far = at(-50000);
    expect(near).not.toBe(far);
    expect(near).not.toBe(draw(cache, b));
    for (let i = 0; i < 65; i++) {
        cache.prepare();
        expect(at(-15)).toBe(near);
        cache.prepare();
        expect(at(-50000)).toBe(far);
    }
    const first = template(), second = template();
    near.onBeforeCompile(first, {});
    far.onBeforeCompile(second, {});
    expect(first.uniforms.scriptDetailMap.value).toBe(cache.textures.maps.get("glass"));
    expect(second.uniforms.scriptDetailMap).toBeUndefined();
    expect(first.uniforms.scriptDetailParams.value.w).toBe(1);
    const newGlass = new Texture();
    cache.textures.maps.set("glass", newGlass);
    expect(at(-15)).not.toBe(near);
    cache.dispose();
});

test("the first visible draw only requests its own files and a partial load is released", async () => {
    const loader = jest.spyOn(TextureLoader.prototype, "loadAsync");
    const maps = [new Texture(), new Texture(), new Texture()];
    const disposals = maps.map(map => jest.spyOn(map, "dispose"));
    loader.mockResolvedValueOnce(maps[0]).mockResolvedValueOnce(maps[1])
        .mockRejectedValueOnce(new Error("load failed")).mockResolvedValueOnce(maps[2]);
    const cache = new ScriptPhotoTextures();
    expect(loader).not.toHaveBeenCalled();
    cache.request("concrete");
    cache.request("concrete");
    expect(loader).not.toHaveBeenCalled();
    await Promise.all([cache.loadMissing(), cache.loadMissing()]);
    cache.request("concrete");
    expect(cache.missing.size).toBe(0);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith("/local/data/images/ScriptMaterials/concrete-v1.webp");
    expect(maps[0].colorSpace).toBe(NoColorSpace);
    expect(maps[0].wrapS).toBe(RepeatWrapping);
    cache.request("denim");
    await cache.loadMissing();
    expect(maps[1].wrapT).toBe(MirroredRepeatWrapping);
    cache.request("skin");
    cache.request("knit");
    await expect(cache.loadMissing()).rejects.toThrow(/skin surface texture/);
    expect(disposals[2]).toHaveBeenCalledTimes(1);
    expect(cache.maps.has("knit")).toBe(false);
    cache.dispose();
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
});

test("closing a preview during a load releases the late texture and cannot restart drawing", async () => {
    const texture = new Texture(), dispose = jest.spyOn(texture, "dispose");
    jest.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValueOnce(texture);
    const cache = new ScriptPhotoTextures();
    cache.request("airliner");
    const promise = cache.loadMissing();
    cache.dispose();
    await expect(promise).rejects.toThrow("closed");
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(cache.maps.size).toBe(0);
});

test.each([
    ["Body paint", {parameters:{vehicleType:"car"}}, "clearcoat"],
    ["Cargo paint", {sitrecVehicleRecipe:{parameters:{vehicleType:"truck"}}}, "clearcoat"],
    ["Tire rubber", {parameters:{vehicleType:"car"}}, "rubber"],
    ["Wheel alloy", {parameters:{vehicleType:"car"}}, "alloy"],
    ["Midnight navy", {md900Preset: true}, "helicopter"],
    ["Fuselage paint", {parameters:{vehicleType:"aircraft",rotorLayout:"single"}}, "helicopter"],
    ["Nacelle paint", {airlinerPreset: true}, "airliner"],
    ["Fuselage paint", {parameters:{vehicleType:"aircraft",rotorLayout:"none"}}, "airliner"],
    ["Tinted glass", {md900Preset: true}, "glass"],
    ["Body paint", {}, null],
    ["Registration", {airlinerPreset: true}, null],
    ["Livery accent", {airlinerPreset: true}, null],
    ["Rotor blade paint", {md900Preset: true}, null],
])("map %s only on its matching vehicle", (name, data, key) => {
    const root = new Group();
    root.userData = data;
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial({name}));
    root.add(mesh);
    expect(surfaceMapName(modelKind(mesh.material, mesh), mesh.material, mesh)).toBe(key);
});

test("a distant model requests nothing, and resolving its surface scales the detail in", () => {
    const cache = new ScriptPhotoMaterials();
    const g = new BoxGeometry(4, 2, 2);
    g.computeBoundingSphere();
    const mesh = new Mesh(g, new MeshStandardMaterial({name:"Body paint"}));
    mesh.userData.parameters = {vehicleType:"car"};
    const camera = new PerspectiveCamera(90);
    mesh.modelViewMatrix.makeTranslation(0,0,-10000);
    expect(cache.select(mesh.material, mesh, g, camera, 1080).map).toBeNull();
    expect(cache.textures.missing.size).toBe(0);
    mesh.modelViewMatrix.makeTranslation(0,0,-120);
    expect(surfaceWeight("clearcoat",mesh,g,camera,1080)).toBeCloseTo(.5);
    mesh.modelViewMatrix.makeTranslation(0,0,-10);
    expect(cache.select(mesh.material, mesh, g, camera, 1080).weight).toBe(1);
    expect([...cache.textures.missing]).toEqual(["clearcoat"]);
    cache.dispose();
});

test.each(["skin","hair","cloth","denim","leather","glass","rubber","paint","airframe","metal"])(
    "%s texture affects radiance only, even without UVs", kind => {
        const shader = template();
        expect(shadeModel(shader,kind,true)).toBe(true);
        const vertex = additions(ShaderLib.standard.vertexShader, shader.vertexShader);
        const fragment = additions(ShaderLib.standard.fragmentShader, shader.fragmentShader);
        expect(vertex).not.toMatch(/\bgl_Position\b|\b(position|normal|transformed|objectNormal|uv|vUv)\b(?:\.\w+)?\s*[+*/-]?=/);
        expect(fragment).not.toMatch(/\b(discard|gl_FragDepth(?:EXT)?|gl_FragColor|opacity)\b|diffuseColor\.a\b/);
        expect(fragment).toContain("spMaterial(vScriptModel)");
        expect(fragment).toContain("texture2D(scriptDetailMap");
        expect(fragment).not.toContain("undefined");
    });
