import {AdditiveBlending, Color, Material, MathUtils, Vector2, Vector3, Vector4} from "three";
import {atmosphereProjectionUniforms, ATMOSPHERE_PROJECTION_GLSL} from "./AtmosphereProjection";
import {installShaderFeatureVariants} from "../ShaderFeatureVariants";

export const atmosphereHazeUniforms = {
    atmoEnabled: {value: false},
    atmoSpaceMix: {value: 0},
    atmoSolarDirection: {value: new Vector3()},
    atmoSolarFlux: {value: 0},
    atmoBeta: {value: 0},
    atmoRadii: {value: new Vector2(6378137, 6378137)},
    atmoEarthCenter: {value: new Vector3(0, -6378137, 0)},
    atmoPole: {value: new Vector3(0, 0, 1)},
    atmoUp: {value: new Vector3(0, 1, 0)},
    atmoSun: {value: new Vector3(1, 0, 0)},
    atmoCool: {value: new Color()},
    atmoWarm: {value: new Color()},
    atmoWarmStrength: {value: 0},
    atmoStartPlane: {value: new Vector4()},
};

export const materialAtmosphereUniforms = {...atmosphereProjectionUniforms(), ...atmosphereHazeUniforms};

// All haze rays are in view space, including those from a reflection camera.
// The ECEF origin and +Z axis locate the active ellipsoid in that same space.
export function setAtmosphereEllipsoid(uniforms, camera, equatorRadius, polarRadius) {
    uniforms.atmoRadii.value.set(equatorRadius, polarRadius);
    uniforms.atmoEarthCenter.value.setFromMatrixPosition(camera.matrixWorldInverse);
    uniforms.atmoPole.value.set(0, 0, 1).transformDirection(camera.matrixWorldInverse);
}

// The haze uniforms, without the two projection flags (atmoOrthographic,
// atmoFishOn) that ATMOSPHERE_PROJECTION_GLSL also declares. A shader that
// includes the projection GLSL (the volumetric clouds) uses this block.
export const MATERIAL_ATMOSPHERE_UNIFORMS_GLSL = /* glsl */`
    uniform bool atmoEnabled;
    uniform float atmoSpaceMix;
    uniform vec3 atmoSolarDirection;
    uniform float atmoSolarFlux;
    uniform float atmoBeta;
    uniform vec2 atmoRadii;
    uniform vec3 atmoEarthCenter;
    uniform vec3 atmoPole;
    uniform vec3 atmoUp;
    uniform vec3 atmoSun;
    uniform vec3 atmoCool;
    uniform vec3 atmoWarm;
    uniform float atmoWarmStrength;
    uniform vec4 atmoStartPlane;
`;

// Fade from the familiar low-altitude gradient to resolved scattering as
// the camera climbs above most of the molecular column.
export function atmosphereSpaceMix(altitudeM) {
    return MathUtils.smoothstep(altitudeM, 8000, 30000);
}

export function setAtmosphereScattering(u, camera, sun, altitudeM, visibilityKm) {
    u.atmoSpaceMix.value = sun?.atmosphere ? atmosphereSpaceMix(altitudeM) : 0;
    // Visibility is the range at which a black target retains 2% contrast.
    u.atmoBeta.value = -Math.log(0.02) / Math.max(1000, visibilityKm * 1000);
    if (u.atmoSpaceMix.value > 0) {
        // calculateSunAt returns a direction scaled for the scene light.
        u.atmoSolarDirection.value.copy(sun.calculateSunAt(camera.position).sunPos)
            .transformDirection(camera.matrixWorldInverse);
        u.atmoSolarFlux.value = sun.calculateEclipseSkyFactor(camera.position);
    }
}

export const ATMOSPHERE_SCATTERING_GLSL = /* glsl */`
    // Stretch the polar axis so sea level is a sphere. Work in metres
    // along the unscaled ray, even for a camera far outside the shell.
    bool atmosphereSegment(vec3 origin, vec3 direction, float limitM,
                           out float startM, out float endM, out float closestM) {
        vec3 radialOrigin = origin - atmoEarthCenter;
        float radius = atmoRadii.x;
        float stretch = radius / atmoRadii.y - 1.0;
        vec3 p = radialOrigin + atmoPole * (stretch * dot(atmoPole, radialOrigin));
        vec3 d = direction + atmoPole * (stretch * dot(atmoPole, direction));
        float scale = length(d);
        d /= scale;
        closestM = -dot(p, d) / scale;
        float miss = length(cross(p, d));
        float outerRadius = radius + 100000.0;
        if (miss >= outerRadius) return false;
        float chord = sqrt((outerRadius - miss) * (outerRadius + miss)) / scale;
        startM = max(0.0, closestM - chord);
        endM = min(limitM, closestM + chord);
        // Stop at the near surface, never sample through the planet.
        if (atmoSpaceMix > 0.0 && miss < radius && closestM > 0.0) {
            endM = min(endM, closestM - sqrt((radius - miss) * (radius + miss)) / scale);
        }
        // Mirror captures shade only the water-to-object leg.
        float planeSlope = dot(atmoStartPlane.xyz, direction);
        if (abs(planeSlope) > 1e-8) {
            startM = max(startM, -(dot(atmoStartPlane.xyz, origin) + atmoStartPlane.w) / planeSlope);
        }
        return endM > startM;
    }

    // Approximate the slant column of an exponential atmosphere. Below
    // horizontal, subtract the outward column from the full tangent chord.
    float solarColumn(float height, float mu, float radius, float H, float density) {
        float outward = H * density / (0.5 * (abs(mu) + sqrt(mu * mu + 2.54648 * H / radius)));
        if (mu >= 0.0) return outward;
        float tangent = (radius + height) * sqrt(max(0.0, 1.0 - mu * mu)) - radius;
        if (tangent < 0.0) return 1e10;
        return sqrt(6.2831853 * radius * H) * exp(-tangent / H) - outward;
    }

    // Single scattering, accumulated front to back in linear light. The
    // local solar elevation changes along a ray crossing the terminator.
    vec3 atmosphereScatter(vec3 radialOrigin, vec3 direction, float startM, float endM,
                           float closestM, out vec3 transmission) {
        vec3 rayleigh = vec3(5.8, 13.5, 33.1) * 1e-6;
        float aerosol = max(0.0, atmoBeta - rayleigh.g);
        float cosine = dot(direction, atmoSolarDirection);
        // Rayleigh phase 3/(16*pi), relative to a white Lambertian
        // surface whose radiance is incident irradiance divided by pi.
        float phase = 0.1875 * (1.0 + cosine * cosine);
        float ratio = atmoRadii.x / atmoRadii.y;
        float eccentricity = ratio * ratio - 1.0;
        vec3 light = vec3(0.0);
        transmission = vec3(1.0);
        // Cluster samples near a ground endpoint. A full limb chord has
        // its densest air in the middle and uses uniform spacing instead.
        float previous = startM;
        for (int i = 1; i <= 16; ++i) {
            float q = float(i) / 16.0;
            if (closestM >= endM) q *= 2.0 - q;
            else if (closestM <= startM) q *= q;
            float nextM = mix(startM, endM, q);
            vec3 p = radialOrigin + direction * (0.5 * (previous + nextM));
            float z = dot(p, atmoPole);
            vec3 normal = normalize(p + atmoPole * (eccentricity * z));
            float h = max(0.0, sqrt(dot(p, p) + eccentricity * z * z) - atmoRadii.x);
            float mu = dot(normal, atmoSolarDirection);
            float air = exp(-h / 8000.0);
            float dust = exp(-h / 1500.0);
            vec3 sunDepth = rayleigh * solarColumn(h, mu, atmoRadii.x, 8000.0, air)
                          + aerosol * solarColumn(h, mu, atmoRadii.x, 1500.0, dust);
            vec3 stepT = exp(-(rayleigh * air + aerosol * dust) * (nextM - previous));
            light += transmission * (1.0 - stepT) * exp(-sunDepth);
            transmission *= stepT;
            previous = nextM;
        }
        return light * phase * atmoSolarFlux;
    }
`;

// Integrate only the part of the ray inside the atmosphere. Quadratic sample
// spacing resolves the dense air near a ground endpoint without spending
// samples on the vacuum between an orbital observer and the atmosphere.
// viewPosition is the displayed surface position in view space.
export const ATMOSPHERE_HAZE_GLSL = ATMOSPHERE_SCATTERING_GLSL + /* glsl */`
    vec3 atmosphereHaze(vec3 viewPosition, vec3 radiance) {
        if (!atmoEnabled) return radiance;
        vec3 origin = atmoOrthographic && !atmoFishOn ? vec3(viewPosition.xy, 0.0) : vec3(0.0);
        vec3 path = viewPosition - origin;
        float distanceM = length(path);
        if (distanceM < 0.001) return radiance;
        vec3 direction = path / distanceM;
        vec3 radialOrigin = origin - atmoEarthCenter;
        float startM, endM, closestM;
        if (!atmosphereSegment(origin, direction, distanceM, startM, endM, closestM)) return radiance;
        vec3 resolved = radiance;
        if (atmoSpaceMix > 0.0) {
            vec3 transmission;
            vec3 scatter = atmosphereScatter(radialOrigin, direction, startM, endM, closestM, transmission);
            resolved *= transmission;
            #ifndef ATMOSPHERE_ADDITIVE
                #ifdef ATMOSPHERE_AIRLIGHT_SCALE
                    scatter *= ATMOSPHERE_AIRLIGHT_SCALE;
                #endif
                resolved += scatter;
            #endif
            if (atmoSpaceMix >= 1.0) return resolved;
        }
        bool descending = 0.5 * (startM + endM) < closestM;
        float axisRatio = atmoRadii.x / atmoRadii.y;
        float eccentricityTerm = axisRatio * axisRatio - 1.0;
        float opticalMeters = 0.0;
        for (int i = 0; i < 12; i++) {
            float q0 = float(i) / 12.0;
            float q1 = float(i + 1) / 12.0;
            float t0 = descending ? 1.0 - (1.0 - q0) * (1.0 - q0) : q0 * q0;
            float t1 = descending ? 1.0 - (1.0 - q1) * (1.0 - q1) : q1 * q1;
            float s = mix(startM, endM, 0.5 * (t0 + t1));
            // Same radial surface radius as ellipsoidRadiusUnder. This gives
            // zero height on the ellipsoid at every latitude, from any camera.
            vec3 p = radialOrigin + direction * s;
            float r = length(p);
            float sinLat = dot(p, atmoPole) / max(r, 1.0);
            float surfaceRadius = atmoRadii.x * inversesqrt(1.0 + eccentricityTerm * sinLat * sinLat);
            float h = max(0.0, r - surfaceRadius);
            float density = mix(exp(-h / 8000.0), exp(-h / 1500.0), 0.45);
            density *= 1.0 - smoothstep(75000.0, 100000.0, h);
            opticalMeters += density * (endM - startM) * (t1 - t0);
        }
        float transmittance = exp(-min(atmoBeta * opticalMeters, 20.0));
        #ifdef ATMOSPHERE_ADDITIVE
            return mix(radiance * transmittance, resolved, atmoSpaceMix);
        #else
            vec3 horizontal = direction - atmoUp * dot(direction, atmoUp);
            float alignment = max(0.0, dot(horizontal / max(length(horizontal), 1e-5), atmoSun));
            vec3 airlight = mix(atmoCool, atmoWarm, alignment * atmoWarmStrength);
            #ifdef ATMOSPHERE_AIRLIGHT_SCALE
                // A shader that is lit differently from the terrain at night (the
                // volumetric clouds) scales the airlight; nothing else defines this.
                airlight *= ATMOSPHERE_AIRLIGHT_SCALE;
            #endif
            // HDR highlights are attenuated, never clamped to display white.
            return mix(radiance * transmittance + airlight * (1.0 - transmittance), resolved, atmoSpaceMix);
        #endif
    }
`;

// The per-material form: the haze at the position the vertex shader passed on.
export const MATERIAL_ATMOSPHERE_GLSL = /* glsl */`
    uniform bool atmoOrthographic;
    uniform bool atmoFishOn;
` + MATERIAL_ATMOSPHERE_UNIFORMS_GLSL + /* glsl */`
    varying vec3 vAtmospherePosition;
` + ATMOSPHERE_HAZE_GLSL + /* glsl */`
    vec3 applyMaterialAtmosphere(vec3 radiance) {
        return atmosphereHaze(vAtmospherePosition, radiance);
    }
`;

const installed = new WeakSet();
const defaultCacheKey = Material.prototype.customProgramCacheKey;

function finishMain(source, statement) {
    const main = /void\s+main\s*\(\s*(?:void\s*)?\)\s*\{/.exec(source);
    if (!main) throw new Error("Atmosphere shader has no main function");
    const start = main.index + main[0].length;
    let depth = 1;
    // Ignore braces in comments while locating this function's closing brace.
    const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}]|\breturn\s*;/g;
    tokens.lastIndex = start;
    const insertions = [];
    let token;
    while ((token = tokens.exec(source))) {
        if (token[0] === "{") depth++;
        if (token[0] === "}" && --depth === 0) {
            insertions.push({index: token.index, length: 0, text: statement + "\n"});
            break;
        }
        if (token[0].startsWith("return")) {
            insertions.push({index: token.index, length: token[0].length, text: `{ ${statement} return; }`});
        }
    }
    for (const {index, length, text} of insertions.reverse()) source = source.slice(0, index) + text + source.slice(index + length);
    return source;
}

export function installMaterialAtmosphere(material) {
    if (!material || installed.has(material) || material.isRawShaderMaterial
        || material.isSceneLineMaterial || material.depthTest === false
        || material.userData?.atmosphere === false) return false;

    const previous = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey !== defaultCacheKey
        ? material.customProgramCacheKey : null;
    const defaultKey = String(previous);
    material.onBeforeCompile = function(shader, renderer) {
        previous?.call(this, shader, renderer);
        Object.assign(shader.uniforms, materialAtmosphereUniforms);
        // Three retains the last compiled variant's JS uniform table when
        // selecting a cached program. Keep bindings for the enabled variant;
        // the disabled GPU program has no corresponding active uniforms.
        if (!this.defines?.SITREC_MATERIAL_ATMOSPHERE) return;
        // Preserve the complete original vertex shader: morphs, skinning,
        // instancing, displacement, billboards, and projection patches all run
        // first. No guessed replacement geometry or separate depth pass.
        shader.vertexShader = ATMOSPHERE_PROJECTION_GLSL + "\nuniform bool atmoEnabled;\nvarying vec3 vAtmospherePosition;\n"
            + finishMain(shader.vertexShader, "vAtmospherePosition = atmoEnabled ? atmosphereViewPosition(gl_Position) : vec3(0.0);");

        const apply = "gl_FragColor.rgb = applyMaterialAtmosphere(gl_FragColor.rgb);";
        const output = /#include <(?:tonemapping_fragment|colorspace_fragment)>/;
        const prefix = (this.blending === AdditiveBlending ? "#define ATMOSPHERE_ADDITIVE\n" : "")
            + MATERIAL_ATMOSPHERE_GLSL;
        if (output.test(shader.fragmentShader)) {
            shader.fragmentShader = prefix + shader.fragmentShader.replace(output, match => `${apply}\n${match}`);
        } else {
            // Custom shaders in the world scene already output linear color.
            // Handle explicitly premultiplied material output before blending.
            shader.fragmentShader = prefix + finishMain(shader.fragmentShader,
                this.premultipliedAlpha ? "if (gl_FragColor.a > 0.0) { gl_FragColor.rgb = applyMaterialAtmosphere(gl_FragColor.rgb / gl_FragColor.a) * gl_FragColor.a; }" : apply);
        }
    };
    material.customProgramCacheKey = function() {
        return `${previousKey ? previousKey.call(this) : defaultKey}.materialAtmosphere.v1.${this.blending === AdditiveBlending}.${this.premultipliedAlpha}`;
    };
    installed.add(material);
    const version = material.version;
    // Only the look view draws haze. A material that the main view also draws
    // keeps the variant, and atmoEnabled switches it off for that draw.
    installShaderFeatureVariants(material, {
        SITREC_MATERIAL_ATMOSPHERE: {scoped: () => materialAtmosphereUniforms.atmoEnabled.value},
    });
    if (material.version === version) material.needsUpdate = true;
    return true;
}

export function installSceneAtmosphere(scene) {
    scene.traverse(object => {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            installMaterialAtmosphere(material);
        }
    });
}

// Shared material programs serve several views and reflection cameras. Scope
// their uniform values to the draw, including error paths and nested renders.
export function withMaterialAtmosphere(scene, uniforms, render, renderer) {
    if (!uniforms && !materialAtmosphereUniforms.atmoEnabled.value) return render();
    // Patch only the materials actually drawn, just before WebGLRenderer looks
    // up/compiles their programs. Streamed tiles and replaced materials work on
    // their first draw, without walking every hidden object for every camera.
    // Shadow/depth draws pass a different scene and retain their own shaders.
    const previousDraw = renderer?.renderBufferDirect;
    if (uniforms?.atmoEnabled.value) {
        if (previousDraw) {
            renderer.renderBufferDirect = function(camera, drawScene, geometry, material, object, group) {
                if (drawScene === scene && materialAtmosphereUniforms.atmoEnabled.value) installMaterialAtmosphere(material);
                return previousDraw.call(this, camera, drawScene, geometry, material, object, group);
            };
        } else {
            installSceneAtmosphere(scene);
        }
    }
    const previous = Object.fromEntries(Object.entries(materialAtmosphereUniforms).map(([key, uniform]) => [key, uniform.value]));
    for (const [key, uniform] of Object.entries(materialAtmosphereUniforms)) {
        if (uniforms) uniform.value = uniforms[key].value;
    }
    if (!uniforms) materialAtmosphereUniforms.atmoEnabled.value = false;
    try {
        return render();
    } finally {
        if (previousDraw) renderer.renderBufferDirect = previousDraw;
        for (const [key, value] of Object.entries(previous)) materialAtmosphereUniforms[key].value = value;
    }
}
