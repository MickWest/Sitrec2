// Scoped fragment patches for the scripted renderer. The caller owns material
// variants and supplies scriptConcreteMap on concrete only. It is a detail
// texture, sampled as data (NoColorSpace), with neutral RGB at 0.5.

export function groundKind(material) {
    if (!material?.isShaderMaterial || material.wireframe) return null;
    if (material.userData?.isTerrainDayNight) return null;
    const u = material.uniforms;
    // SURFACE_DETAIL alone also covers cropped and feathered photographs.
    if (material.defines?.SURFACE_DETAIL && u?.surfaceSize && u.imageCorners &&
        Number.isFinite(u.slabSize?.value) && u.slabSize.value > 0) return "concrete";
    return null;
}

// Patch a local string first, so a changed source cannot leave a half-patched
// material. A duplicated anchor is as unsafe as a missing one.
function replaceOnce(source, anchor, replacement) {
    const i = source.indexOf(anchor);
    if (i < 0 || i !== source.lastIndexOf(anchor)) {
        throw new Error("ScriptPhotoGround expected one occurrence of " + anchor);
    }
    return source.slice(0, i) + replacement + source.slice(i + anchor.length);
}

// Each lattice vertex owns a rotated patch of an approximately 12 m photo.
// The three coordinates and weights agree on both sides of an edge, even
// when a pixel crosses between two triangles. Differentiate metres before
// floor(), rotation selection and the near-distance early return.
const concreteGLSL = /* glsl */`
    uniform sampler2D scriptConcreteMap;

    vec3 scriptPatch(vec2 cell, vec2 p, vec2 dx, vec2 dy) {
        vec2 centre = vec2(cell.x + .5 * cell.y, .8660254 * cell.y);
        float angle = 6.2831853 * pavementHash(cell + vec2(17.37, 61.29));
        vec2 cs = vec2(cos(angle), sin(angle));
        mat2 r = mat2(cs, vec2(-cs.y, cs.x)) * .47;
        return textureGrad(scriptConcreteMap, vec2(.5) + r * (p - centre), r * dx, r * dy).rgb;
    }

    vec3 scriptPavement(vec2 pos, vec2 dx, vec2 dy) {
        const float spacing = .47 * 12.;
        vec2 p = pos / spacing;
        vec2 g = vec2(p.x - .57735027 * p.y, 1.15470054 * p.y);
        vec2 a = floor(g), b = fract(g);
        float v = step(1., b.x + b.y);
        vec3 w = vec3(abs(1. - b.x - b.y), abs(b.x - v), abs(b.y - v));
        w = w * w * w;
        w /= dot(w, vec3(1.));
        return w.x * scriptPatch(a + v, p, dx / spacing, dy / spacing)
             + w.y * scriptPatch(a + vec2(1. - v, v), p, dx / spacing, dy / spacing)
             + w.z * scriptPatch(a + vec2(v, 1. - v), p, dx / spacing, dy / spacing);
    }

    #ifdef SITREC_LOCAL_LIGHTS
    // Broad ambient occlusion centered on the actor's actual planted feet.
    // Distances are in view space, preserving sub-metre precision at ECEF scale.
    uniform vec3 scriptFeet[8];
    uniform int scriptFootCount;
    float scriptContact(vec3 p) {
        float occlusion = 0.;
        for (int i = 0; i < 8; i++) {
            if (i >= scriptFootCount) break;
            vec3 offset = p - scriptFeet[i];
            float rr = dot(offset, offset);
            occlusion += .18 * exp(-2.8 * rr) + .29 * exp(-25. * rr);
        }
        return 1. - min(.68, occlusion);
    }

    // Broad dielectric highlights. The native groundDiffuse result stays
    // untouched. finish.x is coverage, finish.y is local polish.
    float scriptLobe(vec3 n, vec3 v, vec3 l, float polish) {
        vec3 sumVL = v + l;
        vec3 h = sumVL * inversesqrt(max(dot(sumVL, sumVL), 1e-7));
        float fresnel = .034 + .32 * pow(1. - clamp(dot(h,v), 0., 1.), 5.);
        float power = mix(24., 88., polish);
        float spec = pow(clamp(dot(n,h), 0., 1.), power) * (power + 8.) * .125;
        return max(dot(n,l), 0.) * min(.75, fresnel * spec) * (.27 + .73 * polish);
    }

    vec3 scriptSheen(vec3 p, vec3 n, vec2 finish) {
        if (finish.x <= 0.) return vec3(0.);
        vec3 v = isOrthographic ? vec3(0., 0., 1.) : normalize(-p);
        vec3 sumLight = vec3(0.);
        IncidentLight lamp;
        #if NUM_POINT_LIGHTS > 0
        for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
            getPointLightInfo(pointLights[i], p, lamp);
            if (lamp.visible) sumLight += lamp.color * RECIPROCAL_PI * scriptLobe(n, v, lamp.direction, finish.y);
        }
        #endif
        #if NUM_SPOT_LIGHTS > 0
        for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
            getSpotLightInfo(spotLights[i], p, lamp);
            if (lamp.visible) sumLight += lamp.color * RECIPROCAL_PI * scriptLobe(n, v, lamp.direction, finish.y);
        }
        #endif
        #if NUM_RECT_AREA_LIGHTS > 0
        for (int i = 0; i < NUM_RECT_AREA_LIGHTS; i++) {
            // Approximate the solid angle of a finite emitter. Match the
            // emitting side used by panelDiffuse and soften nearby panels.
            vec3 d = rectAreaLights[i].position - p;
            float r2 = max(dot(d, d), 1e-6);
            vec3 l = d * inversesqrt(r2);
            vec3 area = 4. * cross(rectAreaLights[i].halfWidth, rectAreaLights[i].halfHeight);
            float projected = max(0., dot(area, l));
            float coverage = projected / (PI * r2 + projected);
            sumLight += rectAreaLights[i].color * coverage * scriptLobe(n, v, l, finish.y * (1. - coverage));
        }
        #endif
        return sumLight * finish.x;
    }
    #endif
`;

const finishGLSL = /* glsl */`
        // Modulate the existing substrate and bevels. Do not move a joint,
        // change the image registration, or add a light to an unlit area.
        vec3 detail = scriptPavement(pos, scriptDx, scriptDy) - vec3(.5);
        float value = dot(detail, vec3(.2126, .7152, .0722));
        float wear = pavementNoise(pos * 2.1);
        float grime = pavementNoise(pos * .65 + vec2(.38 * wear, .2 * grain));
        float age = pavementNoise(pos * .09);
        float stain = smoothstep(.15, .43, grime + .46 * wear + .26 * grain - .42 * value);
        float spall = smoothstep(.07, .5, grain + .42 * pits + .45 * wear);
        float joint = max(seam.x, seam.y);
        float rim = max(lip.x, lip.y) - joint;
        float toneScale = .78 + .27 * age + .23 * grime + .105 * wear;
        base *= clamp(vec3(1.) + 1.60 * detail, vec3(.42), vec3(1.65));
        base *= toneScale * (1. + (.15 - .29 * spall) * rim);
        base *= vec3(1.) - stain * vec3(.34, .30, .26);
        float polish = clamp(.46 + .94 * grime + .82 * wear + .48 * grain + .33 * pits + .9 * value, 0., 1.);
        scriptFinish = vec2(nearMix * (1. - joint), polish);
`;

function concrete(source) {
    const surface = "vec4 surfaceColor(vec2 uv) {";
    const early = "if (nearMix<=0.) return photo;";
    const blend = "photo.rgb = mix(photo.rgb,base,nearMix);";
    const light = "texColor.rgb *= 1.0 + groundDiffuse(vLocalLightPosition,normalVS);";
    source = replaceOnce(source, surface, concreteGLSL + `
    vec4 surfaceColor(vec2 uv, out vec2 scriptFinish) {
        scriptFinish = vec2(0.);`);
    source = replaceOnce(source, early, `
        vec2 scriptDx = dFdx(pos), scriptDy = dFdy(pos);
        ` + early);
    source = replaceOnce(source, blend, finishGLSL + blend);
    source = replaceOnce(source, "vec4 texColor = surfaceColor(vUv);", `
                    vec2 scriptFinish;
                    vec4 texColor = surfaceColor(vUv, scriptFinish);`);
    return replaceOnce(source, light, light + `
                        #ifdef SURFACE_DETAIL
                        texColor.rgb *= scriptContact(vLocalLightPosition);
                        texColor.rgb += scriptSheen(vLocalLightPosition, normalVS, scriptFinish);
                        #endif`);
}

export function shadeGround(shader, kind) {
    if (typeof shader?.fragmentShader !== "string") throw new TypeError("Expected a fragment shader");
    if (kind !== "concrete") throw new TypeError("Unknown ground kind");
    const source = shader.fragmentShader;
    if (source.includes("scriptConcreteMap")) {
        throw new Error("ScriptPhotoGround already applied");
    }
    shader.fragmentShader = concrete(source);
}
