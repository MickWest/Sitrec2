// Three shades rectangular lights on Standard/Physical materials. Lambert,
// Phong and the map shaders also need the diffuse contribution. Integrate
// over the four edges of the emitter projected onto the unit sphere. This
// is the diffuse (identity transform) case of Three's LTC area shading.
export const areaDiffuseGLSL = `
#if NUM_RECT_AREA_LIGHTS > 0
vec3 panelEdge(vec3 a, vec3 b) {
    vec3 axis = cross(a,b);
    float sine = max(length(axis), 1e-7);
    return axis * (atan(sine, dot(a,b)) / sine);
}

vec3 panelDiffuse(vec3 positionVS, vec3 normalVS) {
    vec3 result = vec3(0.0);
    for (int i=0; i<NUM_RECT_AREA_LIGHTS; i++) {
        vec3 toLight = rectAreaLights[i].position - positionVS;
        vec3 u = rectAreaLights[i].halfWidth, v = rectAreaLights[i].halfHeight;
        // Local -Z emits. A surface behind the panel gets no direct light.
        if (dot(toLight, cross(u,v)) <= 0.0) continue;
        vec3 a = normalize(toLight + u - v), b = normalize(toLight + u + v);
        vec3 c = normalize(toLight - u + v), d = normalize(toLight - u - v);
        vec3 f = (panelEdge(a,b) + panelEdge(b,c) + panelEdge(c,d) + panelEdge(d,a)) * (0.5 * RECIPROCAL_PI);
        // Same horizon clipping approximation as MeshStandardMaterial.
        float solid = length(f);
        float diffuse = max(0.0, (solid*solid + dot(f,normalVS)) / (1.0 + solid));
        result += rectAreaLights[i].color * diffuse;
    }
    return result;
}
#endif
`;

const areaMaterials = new WeakSet();
export function addAreaLightSupport(material) {
    if (!material.isMeshLambertMaterial && !material.isMeshPhongMaterial) return material;
    if (areaMaterials.has(material)) return material;
    areaMaterials.add(material);
    const previous = material.onBeforeCompile;
    material.onBeforeCompile = function(shader, renderer) {
        previous.call(this, shader, renderer);
        shader.fragmentShader = shader.fragmentShader
            .replace("#include <lights_pars_begin>", "#include <lights_pars_begin>\n" + areaDiffuseGLSL)
            .replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>
                #if NUM_RECT_AREA_LIGHTS > 0
                    reflectedLight.directDiffuse += material.diffuseColor * panelDiffuse(geometryPosition,geometryNormal);
                #endif`);
    };
    return material;
}

// View-space offsets retain precision close to the camera at globe scale.
// Omit both the varying and the lighting work in scenes without local lights.
export const localPositionGLSL = `
#if NUM_RECT_AREA_LIGHTS > 0 || NUM_POINT_LIGHTS > 0 || NUM_SPOT_LIGHTS > 0
    #define SITREC_LOCAL_LIGHTS
    varying vec3 vLocalLightPosition;
#endif
`;

export const groundLightsGLSL = localPositionGLSL + areaDiffuseGLSL + `
#ifdef SITREC_LOCAL_LIGHTS
vec3 groundDiffuse(vec3 positionVS, vec3 normalVS) {
    vec3 diffuse = vec3(0.0);
    IncidentLight lamp;
    #if NUM_POINT_LIGHTS > 0
        for (int i=0; i<NUM_POINT_LIGHTS; i++) {
            getPointLightInfo(pointLights[i],positionVS,lamp);
            diffuse += lamp.color * max(0.0, dot(normalVS,lamp.direction)) * RECIPROCAL_PI;
        }
    #endif
    #if NUM_SPOT_LIGHTS > 0
        for (int i=0; i<NUM_SPOT_LIGHTS; i++) {
            getSpotLightInfo(spotLights[i],positionVS,lamp);
            diffuse += lamp.color * max(0.0, dot(normalVS,lamp.direction)) * RECIPROCAL_PI;
        }
    #endif
    #if NUM_RECT_AREA_LIGHTS > 0
        diffuse += panelDiffuse(positionVS,normalVS);
    #endif
    return diffuse;
}
#endif
`;
