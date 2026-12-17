import {AdditiveBlending, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderLib, ShaderMaterial, UniformsUtils, Vector3, Vector4} from "three";
import {atmosphereProjectionUniforms, setAtmosphereProjection} from "../src/atmosphere/AtmosphereProjection";
import {
    atmosphereSpaceMix, installMaterialAtmosphere, materialAtmosphereUniforms,
    setAtmosphereEllipsoid, setAtmosphereScattering, withMaterialAtmosphere,
} from "../src/atmosphere/MaterialAtmosphere";
import {llaToECEF, WGS84_A, WGS84_B} from "../src/clouds/CloudMath";
import {patchFisheyeVertexShader} from "../src/FisheyeProjection";

test("atmosphere captures the displayed projection including asymmetric compression", () => {
    const camera = new PerspectiveCamera(48, 1.7, 0.1, 6e9);
    camera.projectionMatrix.elements[8] = .17;
    camera.projectionMatrix.elements[9] = -.08;
    camera.projectionMatrix.elements[5] /= 1.4;
    const u = atmosphereProjectionUniforms();
    setAtmosphereProjection(u, camera);
    const point = new Vector4(1200, 400, -10000, 1);
    const restored = point.clone().applyMatrix4(camera.projectionMatrix).applyMatrix4(u.atmoInverseProjection.value);
    expect(restored.x / restored.w).toBeCloseTo(point.x, 5);
    expect(restored.y / restored.w).toBeCloseTo(point.y, 5);
    camera.projectionMatrix.makeOrthographic(-100, 100, 100, -100, .1, 8000);
    setAtmosphereProjection(u, camera);
    expect(u.atmoOrthographic.value).toBe(true);
    expect(camera.isPerspectiveCamera).toBe(true);
});

test.each([WGS84_B, WGS84_A])("an orbital haze camera places sea level on both continents (polar radius %f)", polarRadius => {
    const camera = new PerspectiveCamera();
    camera.position.set(21696738, -25059105, 20815108);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const u = UniformsUtils.clone(materialAtmosphereUniforms);
    setAtmosphereEllipsoid(u, camera, WGS84_A, polarRadius);
    const {x: a, y: b} = u.atmoRadii.value;
    for (const [lat, lon] of [[-3.12, -60.02], [49, -84], [90, 0]]) {
        const ground = new Vector3(...llaToECEF(lat, lon, 0, WGS84_A, polarRadius));
        const radial = camera.worldToLocal(ground).sub(u.atmoEarthCenter.value);
        const polar = radial.dot(u.atmoPole.value);
        const equatorialSq = radial.lengthSq() - polar * polar;
        expect(equatorialSq / (a * a) + polar * polar / (b * b)).toBeCloseTo(1, 12);
    }
});

test("the sky transitions smoothly and stays resolved through the top of the atmosphere", () => {
    expect(atmosphereSpaceMix(0)).toBe(0);
    expect(atmosphereSpaceMix(8000)).toBe(0);
    expect(atmosphereSpaceMix(19000)).toBeCloseTo(0.5);
    for (const height of [30000, 99999, 100001, 1500000, 36000000]) {
        expect(atmosphereSpaceMix(height)).toBe(1);
    }
});

test("an orbital observer in darkness can see a sunlit limb", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(WGS84_A + 1500000, 0, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const u = UniformsUtils.clone(materialAtmosphereUniforms);
    const sun = {
        atmosphere: true,
        calculateSunAt: () => ({sunPos: new Vector3(-30000, 40000, 0), sunAngle: -36.87}),
        calculateSkyBrightness: () => 0,
        calculateEclipseSkyFactor: () => 0.75,
    };
    setAtmosphereScattering(u, camera, sun, 1500000, 250);
    expect(u.atmoSpaceMix.value).toBe(1);
    expect(u.atmoSolarFlux.value).toBe(0.75);
    const worldSun = u.atmoSolarDirection.value.clone().transformDirection(camera.matrixWorld);
    expect(worldSun.distanceTo(new Vector3(-0.6, 0.8, 0))).toBeLessThan(1e-12);
    expect(Math.exp(-u.atmoBeta.value * 250000)).toBeCloseTo(0.02);
    sun.atmosphere = false;
    setAtmosphereScattering(u, camera, sun, 1500000, 250);
    expect(u.atmoSpaceMix.value).toBe(0);
});

test("nested camera draws and exceptions restore every atmosphere uniform", () => {
    const original = Object.fromEntries(Object.entries(materialAtmosphereUniforms).map(([k, u]) => [k, u.value]));
    const first = UniformsUtils.clone(materialAtmosphereUniforms);
    const second = UniformsUtils.clone(materialAtmosphereUniforms);
    first.atmoEnabled.value = second.atmoEnabled.value = true;
    first.atmoEarthCenter.value.y = -6378149;
    second.atmoEarthCenter.value.y = -6383137;
    const scene = new Scene();
    expect(() => withMaterialAtmosphere(scene, first, () => {
        expect(materialAtmosphereUniforms.atmoEarthCenter.value).toBe(first.atmoEarthCenter.value);
        withMaterialAtmosphere(scene, second, () => expect(materialAtmosphereUniforms.atmoEarthCenter.value).toBe(second.atmoEarthCenter.value));
        withMaterialAtmosphere(scene, null, () => expect(materialAtmosphereUniforms.atmoEnabled.value).toBe(false));
        expect(materialAtmosphereUniforms.atmoEnabled.value).toBe(true);
        expect(materialAtmosphereUniforms.atmoEarthCenter.value).toBe(first.atmoEarthCenter.value);
        throw new Error("draw failed");
    })).toThrow("draw failed");
    for (const [key, value] of Object.entries(original)) expect(materialAtmosphereUniforms[key].value).toBe(value);
});

test("material patches preserve callbacks and remain installable on clones", () => {
    const material = new MeshBasicMaterial();
    material.onBeforeCompile = shader => shader.vertexShader = "// existing patch\n" + shader.vertexShader;
    expect(installMaterialAtmosphere(material)).toBe(true);
    expect(installMaterialAtmosphere(material)).toBe(false);
    const shader = {...ShaderLib.basic, uniforms: {}};
    material.onBeforeCompile(shader, {});
    expect(shader.vertexShader).toContain("// existing patch");
    // Later projection installers need to put their declarations before main.
    const fish = patchFisheyeVertexShader(shader.vertexShader).vertexShader;
    expect(fish.indexOf("uniform float uFishOn;")).toBeLessThan(fish.indexOf("void main()"));
    const clone = material.clone();
    expect(installMaterialAtmosphere(clone)).toBe(true);
    const additive = new MeshBasicMaterial({transparent: true, blending: AdditiveBlending});
    installMaterialAtmosphere(additive);
    expect(additive.customProgramCacheKey()).not.toBe(clone.customProgramCacheKey());
});

test("helper opt-outs do not turn into atmospheric surfaces", () => {
    const scene = new Scene();
    const helper = new MeshBasicMaterial({depthTest: false});
    const explicit = new MeshBasicMaterial();
    explicit.userData.atmosphere = false;
    scene.add(new Mesh(undefined, helper), new Mesh(undefined, explicit));
    const u = UniformsUtils.clone(materialAtmosphereUniforms);
    u.atmoEnabled.value = true;
    const helperVersion = helper.version, explicitVersion = explicit.version;
    withMaterialAtmosphere(scene, u, () => {});
    expect(helper.version).toBe(helperVersion);
    expect(explicit.version).toBe(explicitVersion);
});

test("custom shader early exits retain conditional control flow", () => {
    const material = new ShaderMaterial();
    installMaterialAtmosphere(material);
    materialAtmosphereUniforms.atmoEnabled.value = true;
    material.onBeforeRender();
    const shader = {uniforms: {},
        vertexShader: "void main(void) { /* } */ if (position.x < 0.0) { gl_Position = vec4(0.0); return; } gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "void main() { gl_FragColor = vec4(1.0); if (gl_FragCoord.x < 1.0) return; gl_FragColor.r = 2.0; }"};
    material.onBeforeCompile(shader, {});
    materialAtmosphereUniforms.atmoEnabled.value = false;
    expect(shader.fragmentShader).toContain("if (gl_FragCoord.x < 1.0) { gl_FragColor.rgb = applyMaterialAtmosphere(gl_FragColor.rgb); return; }");
    expect(shader.vertexShader).toContain("void main(void)");
});

test("draw-time installation skips hidden and shadow materials and restores nested render hooks", () => {
    const scene = new Scene();
    const hidden = new MeshBasicMaterial();
    scene.add(new Mesh(undefined, hidden));
    const visible = new MeshBasicMaterial(), depth = new MeshBasicMaterial();
    const replacement = new MeshBasicMaterial();
    const u = UniformsUtils.clone(materialAtmosphereUniforms);
    u.atmoEnabled.value = true;
    const draw = jest.fn();
    const renderer = {renderBufferDirect: draw};
    const traverse = jest.spyOn(scene, "traverse");
    expect(() => withMaterialAtmosphere(scene, u, () => {
        const outerDraw = renderer.renderBufferDirect;
        renderer.renderBufferDirect(null, null, null, depth);
        renderer.renderBufferDirect(null, scene, null, visible);
        const version = visible.version;
        renderer.renderBufferDirect(null, scene, null, visible);
        expect(visible.version).toBe(version);
        withMaterialAtmosphere(scene, null, () => {
            renderer.renderBufferDirect(null, scene, null, replacement);
            expect(replacement.version).toBe(0);
        }, renderer);
        expect(renderer.renderBufferDirect).toBe(outerDraw);
        renderer.renderBufferDirect(null, scene, null, replacement);
        expect(replacement.version).toBe(1);
        throw new Error("nested draw failed");
    }, renderer)).toThrow("nested draw failed");
    expect(renderer.renderBufferDirect).toBe(draw);
    expect(traverse).not.toHaveBeenCalled();
    expect(hidden.version).toBe(0);
    expect(depth.version).toBe(0);
    expect(visible.version).toBe(1);
});
