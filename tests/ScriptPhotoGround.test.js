/** @jest-environment jsdom */
import {MeshBasicMaterial, Vector3} from "three";
import {Globals} from "../src/Globals";
import {CNodeGroundOverlay} from "../src/nodes/CNodeGroundOverlay";
import {createTerrainDayNightMaterial, cloneTerrainDayNightMaterialForView} from "../src/js/map33/material/TerrainDayNightMaterial";
import {groundKind, shadeGround} from "../src/scriptedVideo/ScriptPhotoGround";

function overlayMaterial(concrete = true) {
    const overlay = Object.assign(Object.create(CNodeGroundOverlay.prototype), {
        concrete, edgeFeather: .1, opacity: .8, slabSize: 3.25, wireframe: false,
    });
    overlay.createMaterial();
    const material = overlay.overlayMaterial;
    material.defines.SURFACE_DETAIL = 1;
    return material;
}

function patch(material) {
    const shader = {
        fragmentShader: material.fragmentShader,
        vertexShader: material.vertexShader,
        uniforms: Object.freeze({...material.uniforms}),
    };
    const before = {...shader};
    shadeGround(shader, groundKind(material));
    expect(shader.vertexShader).toBe(before.vertexShader);
    expect(shader.uniforms).toBe(before.uniforms);
    expect(material.fragmentShader).toBe(before.fragmentShader);
    expect(shader.fragmentShader).not.toBe(before.fragmentShader);
    return shader.fragmentShader;
}

test("feathered photographs, wireframes and ordinary materials are ineligible", () => {
    const material = overlayMaterial();
    expect(groundKind(material)).toBe("concrete");
    material.wireframe = true;
    expect(groundKind(material)).toBeNull();
    material.wireframe = false;
    delete material.defines.SURFACE_DETAIL;
    expect(groundKind(material)).toBeNull();
    expect(groundKind(overlayMaterial(false))).toBeNull();
    expect(groundKind(new MeshBasicMaterial())).toBeNull();
    expect(groundKind(null)).toBeNull();
});

test("concrete preserves source sampling, joint positions, light diffuse, coverage and depth", () => {
    const material = overlayMaterial();
    const source = patch(material);
    expect(source).toContain("textureGrad(scriptConcreteMap");
    expect(source).toContain("scriptSheen(vLocalLightPosition, normalVS, scriptFinish)");
    expect(source).toContain("texColor.rgb *= 1.0 + groundDiffuse(vLocalLightPosition,normalVS);");
    expect(source).toContain("vec4 photo = texture2D(map,sampleUV);");
    expect(source).toContain("fract(pos/slabSize+.5)");
    expect(source.indexOf("dFdx(pos)")).toBeLessThan(source.indexOf("if (nearMix<=0.)"));
    const output = "gl_FragColor = vec4(texColor.rgb, texColor.a * opacity);";
    expect(source.slice(source.indexOf(output))).toBe(material.fragmentShader.slice(material.fragmentShader.indexOf(output)));
});

test("both native terrain and per-view clones bypass material effects", () => {
    const savedSun = Globals.sunLight;
    try {
        Globals.sunLight = {position: new Vector3(1, 0, 0)};
        const material = createTerrainDayNightMaterial(null);
        for (const tile of [material, cloneTerrainDayNightMaterialForView(material)]) {
            expect(groundKind(tile)).toBeNull();
            const shader = {fragmentShader: tile.fragmentShader};
            expect(() => shadeGround(shader, "terrain")).toThrow();
            expect(shader.fragmentShader).toBe(tile.fragmentShader);
        }
    } finally {
        Globals.sunLight = savedSun;
    }
});

test("missing or duplicated anchors, repeated patches and invalid kinds fail atomically", () => {
    const original = overlayMaterial().fragmentShader;
    const anchor = "texColor.rgb *= 1.0 + groundDiffuse(vLocalLightPosition,normalVS);";
    for (const fragmentShader of [original.replace(anchor, ""), original + anchor]) {
        const shader = {fragmentShader};
        expect(() => shadeGround(shader, "concrete")).toThrow();
        expect(shader.fragmentShader).toBe(fragmentShader);
    }
    const shader = {fragmentShader: original};
    expect(() => shadeGround(shader, "other")).toThrow();
    shadeGround(shader, "concrete");
    const once = shader.fragmentShader;
    expect(() => shadeGround(shader, "concrete")).toThrow();
    expect(shader.fragmentShader).toBe(once);
});
