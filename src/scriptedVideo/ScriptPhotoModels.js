// Material-only presentation for Main and Look. Leave the public
// shader chunks in place so the next decorator can chain normally.
import {NoBlending, NormalBlending} from "three";

const garments = new Map([
    ["skin","skin"], ["hands","skin"], ["hair","hair"], ["brows and lashes","hair"],
    ["top","cloth"], ["bottoms","denim"], ["hat","cloth"], ["socks","cloth"],
    ["shoes","leather"], ["soles","rubber"], ["buckles","metal"], ["glasses","glass"],
]);

// CNodeSynthBuildingProcedural batches all the parts, retaining the
// designer's part names on the materials of the resulting mesh.
const architecture = new Map([
    ["wall cladding","cladding"], ["hangar doors","cladding"], ["doors","cladding"],
    ["brick plinth","brick"], ["roof","roof"], ["walls","masonry"], ["plinth","masonry"],
    ["columns","masonry"], ["ribbon spandrels","masonry"],
    ["windows","windows"], ["ribbon windows","windows"],
]);

const excluded = /\b(?:phone|smartphone|aperture|lens|lenses|camera|signal|beacon|indicator|lamp|headlamp|headlight|taillight|strobe|light|lights|led|lit|emissive|glow|flare|display|screen|monitor|video|photo|picture|image|sign|billboard|text|label|lettering|markings?|logo|insignia|registration|number plate|flag|decal|overlay|helper|gizmo|handle|marker|guide|shadow|grid|arrow|path|trail|contrail|plume|smoke|clouds?|sky|stars?|moon|sun|water|ocean|terrain|thermal)\b/;
const words = s => (s ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase().trim();

// These properties can change without a Three.js material version bump.
// Keep the cheap gates shared between cached and direct classification.
export function modelCandidate(m, object) {
    if (!m || !object?.isMesh || object.isSitrecTile || object.isInstancedMesh || object.isBatchedMesh ||
        !m.depthTest || m.wireframe || m.opacity <= 0 || m.blending !== NormalBlending && m.blending !== NoBlending ||
        m.isShaderMaterial || m._dayNightUniforms || m.isSceneLineMaterial || m.defines?.SITREC_RIBBED_FACADE !== undefined ||
        m.userData?.isTerrainDayNight || m.userData?.vehicleLightLens || m.userData?.thermalOnly ||
        m.emissiveMap || m.map?.isVideoTexture || m.map?.isCanvasTexture ||
        m.emissive && (m.emissive.r || m.emissive.g || m.emissive.b)) return false;
    return m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshBasicMaterial;
}

export function modelCutout(m) {
    return !!(m.transparent || !m.depthWrite || m.opacity < 1 || m.alphaMap || m.alphaTest > 0);
}

export function excludedPart(u) {
    return !!(u?.vehicleLightLens || u?.vehicleLight || u?.aperture || u?.thermalOnly ||
        u?.handleRole || u?.isRotationHandle || u?.sitrecGaussianSplat);
}

// Return a bounded shader variant key, never a model name or a material ID.
export function modelKind(m, object, hasRest = false) {
    if (!modelCandidate(m, object)) return null;
    const standard = m.isMeshStandardMaterial;
    const name = words(m.name), part = words(object.name);
    if (excluded.test(name) || excluded.test(part)) return null;
    // Merged flag and livery patches can carry just a colour as both
    // part and material names. A reflection there obscures the marking.
    if (name === part && /^(black|yellow|red|blue|white|green)$/.test(name)) return null;
    if (name === "door outlines") return null;

    let person = false, building = false;
    for (let parent = object; parent && !parent.isScene; parent = parent.parent) {
        const u = parent.userData;
        if (excludedPart(u)) return null;
        if (parent.name === "Person rig" || parent.name === "Scripted person") person = true;
        if (/^synthBuilding_/i.test(u?.nodeId ?? parent.name)) building = true;
        if (/^(?:phone|cameraObject|cameraHelper|transformControls|.*Helper)$/i.test(parent.name)) return null;
    }
    if (person || hasRest) {
        if (!standard) return null;
        const kind = garments.get(part);
        if (!kind) return null;
        // Without rest positions, omit the weave and pores on a CPU-posed
        // body. Sampling the current pose makes the material swim on turns.
        if (!hasRest && ["cloth","denim","skin","hair","leather"].includes(kind)) return "soft";
        return kind;
    }
    if (object.userData?.ignoreContextMenu) return null;
    if (Array.isArray(object.material)) {
        const kind = architecture.get(name);
        if (kind) return kind;
        // A plain synthetic volume can also be a colour-coded landmark.
        // Infer a finish from slot order only on physical materials.
        if (building && standard && !name && object.material.length === 3) {
            if (m === object.material[0]) return "masonry";
            if (m === object.material[1]) return "roof";
        }
        if (building) return null;
    }
    if (m.isMeshBasicMaterial) return null;

    // Glazing on styled cars can be transparent. Keep the real opacity,
    // ordering and depth policy. Avoid other translucent and cutout effects.
    if (/\b(glass|glazing|windshield|windscreen|visor|canopy)\b/.test(name)) return "glass";
    if (modelCutout(m)) return null;
    if (/\b(rubber|tire|tyre|intakes|panel seals|panel gap|underbody)\b/.test(name)) return "rubber";
    if (/\b(metal|aluminium|aluminum|alloy|chrome|steel|bright trim|window surrounds)\b/.test(name)) return "metal";
    if (/\b(fuselage|airframe|wing|nacelle) paint\b/.test(name)) return "airframe";
    if (/\b(paint|midnight navy|livery accent|gloss black|enamel|lacquer)\b/.test(name)) return "paint";
    if (/\b(rotors?|skids|trim|plastic)\b/.test(name)) return "trim";
    // Retain source PBR maps, normal maps, shading and vertex colours on
    // unclassified opaque models. Keep the fallback deliberately restrained.
    return standard ? "solid" : null;
}

const surfaceFunctions = /* glsl */ `
    float spHash(vec2 cell) {
        vec3 p = fract(cell.xyx * vec3(.1031,.1030,.0973));
        p += dot(p, p.yzx+33.33);
        return fract((p.x+p.y)*p.z)-.5;
    }
    float spNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(spHash(i),spHash(i+vec2(1.,0.)),f.x),
                   mix(spHash(i+vec2(0.,1.)),spHash(i+vec2(1.)),f.x),f.y);
    }
    // Fade detail by its actual pixel footprint, including oblique views.
    float spDetail(float cellsPerPixel) {
        return 1.-smoothstep(.19,.54,cellsPerPixel);
    }
    float spJoint(float x,float pitch,float width,float pixel) {
        float d = abs(fract(x/pitch+.5)-.5)*pitch;
        return clamp((.5*width-d)/pixel+.5,0.,1.)*min(1.,width/pixel)*spDetail(pixel/pitch);
    }
`;

const facadeFinish = {
    cladding: /* glsl */ `
        float panel = texture2D(scriptCladdingMap,vec2(st.x,-st.y)/6.).g;
        float wash = spNoise(st*vec2(1.4,.20));
        float streak = spNoise(st*vec2(11.,.65))*spDetail(px.x*11.);
        float sheet = spHash(vec2(floor(st.x/1.03),2.))*spDetail(px.x);
        float seam = spJoint(st.x,1.03,.018,px.x);
        float edge = spJoint(st.x+.014,1.03,.012,px.x);
        float ribs = clamp(1.+2.4*(panel-.69),.40,1.52);
        outgoingLight *= ribs*(1.+.24*wash+.16*streak+.14*sheet-.42*seam+.19*edge);
    `,
    roof: /* glsl */ `
        float steel = texture2D(scriptCladdingMap,st/6.).g;
        float runoff = spNoise(st*vec2(1.32,.17))*spDetail(px.x);
        float joint = max(spJoint(st.x,1.65,.027,px.x),spJoint(st.y,6.,.03,px.y));
        float lip = spJoint(st.x+.024,1.65,.015,px.x);
        outgoingLight *= clamp(1.+1.60*(steel-.69)+.17*runoff-.41*joint+.21*lip,.34,1.57);
    `,
    brick: /* glsl */ `
        vec2 pitch = vec2(.218,.073);
        vec2 row = st;
        row.x += .5*pitch.x*mod(floor(st.y/pitch.y),2.);
        vec2 cell = floor(row/pitch);
        float mortar = max(spJoint(row.x,pitch.x,.010,px.x),spJoint(row.y,pitch.y,.010,px.y));
        float relief = spJoint(row.y+.007,pitch.y,.008,px.y);
        float grit = spNoise(st*55.)*spDetail(max(px.x,px.y)*55.);
        vec3 clay = outgoingLight*(1.+.48*spHash(cell)+.26*grit-.29*relief);
        clay *= 1.+vec3(.16,-.04,-.02)*spHash(cell+31.);
        float value = dot(outgoingLight,vec3(.31,.55,.14));
        vec3 joint = vec3(1.54,1.48,1.38)*value;
        float detail = spDetail(max(px.x/pitch.x,px.y/pitch.y));
        outgoingLight = mix(outgoingLight,mix(clay,joint,mortar),detail);
    `,
    masonry: /* glsl */ `
        float grain = spNoise(st*39.)*spDetail(max(px.x,px.y)*39.);
        float patches = spNoise(st*vec2(1.7,.83))*spDetail(max(px.x,px.y));
        outgoingLight *= 1.+.18*grain+.16*patches;
    `,
    windows: /* glsl */ `
        float edge = pow(1.-clamp(abs(dot(n,eye)),0.,1.),5.);
        outgoingLight += spSky(reflect(-eye,n),up)*(.08+.88*edge);
    `,
};

// Building vertices in a synthetic footprint are metre offsets from its
// local origin. Project them in a local horizontal frame rather than using
// absolute Earth coordinates or assuming that the model's Y axis is up.
function facade(kind) {
    const coords = kind === "roof"
        ? "vec2 st = vec2(dot(local,east),dot(local,north));"
        : `vec3 along = cross(up,n);
           along = dot(along,along) > .0001 ? normalize(along) : east;
           vec2 st = vec2(dot(local,along),dot(local,up));`;
    return /* glsl */ `
        vec3 local = vScriptModel;
        vec3 n = spUnit(vScriptWallNormal,up);
        vec3 eye = spUnit(vScriptWallEye,n);
        ${coords}
        vec2 px = max(fwidth(st),vec2(.0001));
        ${facadeFinish[kind]}
        float weather = spNoise(st*vec2(.37,.18))*spDetail(max(px.x,px.y)*.37);
        float broad = spNoise(st*vec2(.061,.037));
        outgoingLight *= 1.+.18*weather+.25*broad;
    `;
}

// Let Three compute highlights from Sitrec's own lights, normals and
// shadow maps. Keep texture-driven variations in the original roughness.
// These multipliers describe finishes, independent of light direction.
const roughnessScale = {
    paint: .74, airframe: .82, glass: .65, windows: .70,
    metal: .80, trim: .94, leather: .88, hair: .78, skin: .86, cloth: .9, denim: .94,
};

const lighting = /* glsl */ `
    vec3 n = spUnit(transpose(mat3(viewMatrix))*normal,up);
    vec3 eye = spUnit(transpose(mat3(viewMatrix))*geometryViewDir,n);
    float edge = 1.-clamp(dot(n,eye),0.,1.);
    float fresnel = pow(edge,5.);
    vec3 env = spSky(reflect(-eye,n),up);
`;

const vehicleFinish = {
    paint:     "outgoingLight += env*(.055+.61*fresnel);",
    airframe:  "outgoingLight += env*(.045+.46*fresnel);",
    glass:     "outgoingLight += env*(.08+.88*fresnel);",
    metal:     "outgoingLight += env*(.28+.47*fresnel);",
    rubber:    "outgoingLight += env*(.006+.034*fresnel);",
    trim:      "outgoingLight += env*(.033+.19*fresnel);",
    solid: /* glsl */ `
        float gloss = 1.-clamp(roughnessFactor,0.,1.);
        outgoingLight += env*(.04+.17*fresnel)*(.27+.73*gloss);
    `,
    soft:      "outgoingLight += env*.024*fresnel;",
};

// Use the rig's undeformed surface positions. Interpolating them on the
// posed triangles keeps fibres and skin variation attached during motion.
function figure(kind) {
    let response;
    if (kind === "skin") {
        response = /* glsl */ `
            outgoingLight *= 1.+.062*grain+.061*fine;
            outgoingLight += env*(.014+.09*fresnel);
        `;
    } else if (kind === "hair") {
        response = /* glsl */ `
            vec2 locks = vec2(st.x+.007*spNoise(st*52.),st.y);
            float strands = spNoise(locks*vec2(640.,26.))*spDetail(pixel*420.);
            float loft = spNoise(st*vec2(123.,29.))*spDetail(pixel*95.);
            outgoingLight *= 1.+.51*strands+.41*loft+.14*grain;
            outgoingLight += env*(.014+.12*fresnel)*(1.+loft);
        `;
    } else {
        response = /* glsl */ `
            float weave = sin((st.x+.45*st.y)*1885.)*sin((st.y-.45*st.x)*1885.);
            float fibre = weave*spDetail(pixel*330.);
            float dye = spNoise(st*24.)*spDetail(pixel*24.);
            float nap = spNoise(st*vec2(99.,44.))*spDetail(pixel*87.);
            outgoingLight *= 1.+.23*dye+.20*nap+.17*grain+.12*fibre;
            outgoingLight += env*.028*fresnel;
            ${kind === "denim" ? "outgoingLight *= .85+.095*grain;" : ""}
            ${kind === "leather" ? "outgoingLight += env*(.043+.14*fresnel);" : ""}
        `;
    }
    return /* glsl */ `
        vec2 st = vScriptModel.xy+vec2(.73,-.34)*vScriptModel.z;
        float pixel = max(length(dFdx(vScriptModel)),length(dFdy(vScriptModel)));
        float grain = spNoise(st*268.)*spDetail(pixel*228.);
        float fine = spNoise(st*1050.)*spDetail(pixel*810.);
        ${response}
    `;
}

const functions = /* glsl */ `
    uniform vec3 scriptPhotoUp;
    uniform vec3 scriptPhotoSky;
    uniform vec3 scriptSunDirection;
    vec3 spUnit(vec3 v,vec3 fallback) {
        float size2 = dot(v,v);
        return size2 > 1.e-12 ? v*inversesqrt(size2) : fallback;
    }
    vec3 spSky(vec3 reflected, vec3 up) {
        #ifdef USE_ENVMAP
            // The source already has a reflection map.
            return vec3(0.);
        #else
            // The observer's sky already fades through twilight. Cap it
            // locally for a model across the terminator in a wide shot.
            // sin(-18 degrees) matches CNodeSunlight's end of twilight.
            float limit = smoothstep(-.309017,0.,dot(up,scriptSunDirection));
            float sky = smoothstep(-.08,.12,dot(reflected,up));
            return min(scriptPhotoSky,vec3(limit))*sky;
        #endif
    }
`;

// Blend three metric projections of the same surface, including on models
// with absent or partial UVs. Derivatives of *rest* coordinates keep the
// projection weights attached to the actor during skinning. Each map's mean
// is removed so a material sample cannot replace a user's paint or skin tone.
const textureFunctions = /* glsl */ `
    uniform sampler2D scriptDetailMap;
    uniform vec4 scriptDetailParams;
    vec3 spSample(vec3 p, vec3 w) {
        return texture2D(scriptDetailMap, p.zy).rgb * w.x
             + texture2D(scriptDetailMap, p.zx).rgb * w.y
             + texture2D(scriptDetailMap, p.xy).rgb * w.z;
    }
    vec3 spMaterial(vec3 p) {
        vec3 a = dFdx(p), b = dFdy(p);
        vec3 w = abs(cross(a,b));
        w /= max(max(w.x, w.y), max(w.z, 1.e-20));
        w *= w;
        w *= w;
        w /= max(dot(w, vec3(1.)), 1.e-8);
        vec3 uvw = p / scriptDetailParams.x;
        // Broad wear survives at medium distance, while mipmaps suppress
        // subpixel weave, pores and metal flakes. No time-dependent noise.
        return mix(spSample(uvw,w), spSample(uvw*.317 + vec3(.37,.81,.22),w), .33);
    }
`;

function textureFinish(kind) {
    let response;
    if (kind === "skin") {
        response = `
            float flush = clamp((sampleRGB.r-sampleRGB.g-.2585)*3.2,-.11,.11);
            outgoingLight *= vec3(1.+flush,1.-.20*flush,1.-.41*flush)*(1.+detail);
            outgoingLight += env*.018*max(0.,detail);`;
    } else if (["cloth", "hair", "denim", "leather", "rubber"].includes(kind)) {
        response = `outgoingLight *= 1.+detail;`;
    } else {
        response = `
            // Clearcoat and glazing show wear in the reflected component.
            vec3 worn = outgoingLight*(1.+detail);
            outgoingLight = max(vec3(0.),worn + env*detail*(.065+.095*fresnel));`;
    }
    return /* glsl */ `
        {
            vec3 sampleRGB = spMaterial(vScriptModel);
            float luma = dot(sampleRGB,vec3(.2126,.7152,.0722));
            float detail = clamp((luma-scriptDetailParams.y)*scriptDetailParams.z,-.36,.36);
            vec3 baseFinish = outgoingLight;
            ${response}
            outgoingLight = mix(baseFinish,outgoingLight,scriptDetailParams.w);
        }`;
}

// Call after the source material's own onBeforeCompile. Nothing here
// modifies position, normal, UVs, depth, alpha, clipping or the camera.
export function shadeModel(shader, kind, mapped = false, shared = false) {
    const begin = "#include <begin_vertex>", opaque = "#include <opaque_fragment>";
    if (!kind || !shader.fragmentShader.includes(opaque) || !shader.vertexShader.includes(begin)) return false;
    const wall = Object.hasOwn(facadeFinish,kind);
    const rest = ["cloth","denim","leather","skin","hair"].includes(kind);
    if (!wall && !rest && !Object.hasOwn(vehicleFinish,kind)) return false;

    const scale = roughnessScale[kind];
    if (scale) {
        const roughness = "#include <roughnessmap_fragment>";
        shader.fragmentShader = shader.fragmentShader.replace(roughness,
            roughness + "\n    roughnessFactor *= " + (rest && mapped ? `mix(1.,${scale},scriptDetailParams.w)` : scale) + ";");
    }

    // The scene's ambient light is uniform. The ground blocks part of
    // the lower hemisphere. Leave lamps, sunlight and probes untouched.
    if (rest || kind === "soft") {
        // A soft grazing sheen follows light that actually reached the
        // fibres, including the colour and coverage of local area lights.
        if (["cloth","denim","hair"].includes(kind)) {
            const endLights = "#include <lights_fragment_end>";
            shader.fragmentShader = shader.fragmentShader.replace(endLights, endLights + /* glsl */ `
                {
                    float grazing = 1. - clamp(dot(geometryNormal,geometryViewDir),0.,1.);
                    float fuzz = grazing*grazing${mapped ? " * scriptDetailParams.w" : ""};
                    reflectedLight.directSpecular += fuzz * (.44*reflectedLight.directDiffuse + .40*reflectedLight.directSpecular);
                }
            `);
        }
        const beginLights = "#include <lights_fragment_begin>";
        shader.fragmentShader = shader.fragmentShader.replace(beginLights, beginLights + /* glsl */ `
            #if defined( RE_IndirectDiffuse )
            {
                vec3 localUp = mat3(viewMatrix) * spUnit(scriptPhotoUp,vec3(0.,1.,0.));
                float openSky = .5 + .5 * clamp(dot(geometryNormal,localUp),-1.,1.);
                float visibility = mix(.16,1.,openSky);
                ${rest ? `visibility *= 1. - .76 * vScriptCavity${mapped ? " * scriptDetailParams.w" : ""};` : ""}
                irradiance -= getAmbientLightIrradiance(ambientLightColor) * (1. - visibility);
            }
            #endif
        `);
    }

    let declarations = functions;
    if (shared) {
        // Three updates modelMatrix on every draw, even for consecutive
        // objects using one material. Unlike custom uniforms, this cannot
        // reuse the previous object's local up. Same normal as getLocalUpVector
        // (divide out the common 1/a²). No vertex positions are modified.
        declarations = declarations.replace("uniform vec3 scriptPhotoUp;", "flat varying vec3 scriptPhotoUp;");
        shader.vertexShader = "uniform float scriptPolarScale;\nflat varying vec3 scriptPhotoUp;\n" +
            shader.vertexShader.replace(begin, begin + `
            vec3 spOrigin = modelMatrix[3].xyz;
            scriptPhotoUp = dot(spOrigin,spOrigin) > 1.
                ? vec3(spOrigin.xy, spOrigin.z * scriptPolarScale) : vec3(0.,1.,0.);
        `);
    }
    if (wall || rest || mapped) {
        let varying = "varying vec3 vScriptModel;\n";
        if (rest) varying += "varying float vScriptCavity;\n";
        const phone = kind === "skin" ? "uniform mat4 scriptPhonePose;\nuniform vec3 scriptPhoneBounds;\n" : "";
        if (wall) varying += "varying vec3 vScriptWallNormal, vScriptWallEye;\n";
        const read = wall ? /* glsl */ `
            vScriptModel = mat3(modelMatrix)*position;
            vScriptWallNormal = transpose(mat3(viewMatrix))*normalMatrix*normal;
            vScriptWallEye = transpose(mat3(viewMatrix))*(-(modelViewMatrix*vec4(position,1.)).xyz);
        ` : !rest ? "vScriptModel = position;" : /* glsl */ `
            int spWidth = textureSize(scriptRestMap,0).x;
            vec4 sampleRest = texelFetch(scriptRestMap,ivec2(gl_VertexID%spWidth,gl_VertexID/spWidth),0);
            vScriptModel = sampleRest.xyz;
            vScriptCavity = sampleRest.w;
            ${kind === "skin" ? `
                if (scriptPhoneBounds.x > 0.) {
                    vec3 phonePoint = (scriptPhonePose * vec4(position,1.)).xyz;
                    float gap = length(max(abs(phonePoint) - scriptPhoneBounds, vec3(0.)));
                    float contact = 1. - smoothstep(.001,.027,gap);
                    vScriptCavity = mix(vScriptCavity, 1., contact * .88);
                }
            ` : ""}
        `;
        const sampler = rest ? "uniform highp sampler2D scriptRestMap;\n" : "";
        shader.vertexShader = varying + sampler + phone + shader.vertexShader.replace(begin,begin+"\n"+read);
        declarations += varying + surfaceFunctions;
        if (kind === "cladding" || kind === "roof") declarations += "uniform sampler2D scriptCladdingMap;\n";
    }
    let response = wall ? facade(kind) : lighting + (rest ? figure(kind) : vehicleFinish[kind]);
    if (mapped && !wall) {
        declarations += textureFunctions;
        response += textureFinish(kind);
    }
    shader.fragmentShader = declarations + shader.fragmentShader.replace(opaque, /* glsl */ `
        {
            vec3 up = spUnit(scriptPhotoUp,vec3(0.,1.,0.));
            vec3 east = spUnit(vec3(-up.y,up.x,0.),vec3(1.,0.,0.));
            vec3 north = cross(up,east);
            ${response}
        }
        ${opaque}`);
    return true;
}
