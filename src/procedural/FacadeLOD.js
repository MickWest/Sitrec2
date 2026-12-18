import {MathUtils, Vector2} from "three";
import {towerLevels} from "../../tools/vehicles/towerLevels";

// The projected bays become subpixel well before the mechanical floors do.
// Approximate the repeating pattern by its mean and first harmonic on the
// recessed panels, attenuating each axis independently as its period shrinks.
// Only the fine relief fades out. Entrances, corners and crowns stay geometric.
function filterBacking(material, metal, p, amount, scale, up, isGlass) {
    // Other Sitrec patches wrap onBeforeCompile too. Keep this program
    // distinct from an ordinary wall with the same lighting and atmosphere.
    material.defines = {...material.defines, SITREC_RIBBED_FACADE: 1};
    const opening = new Vector2(p.openingFraction, isGlass ? p.windowHeight : 1);
    const clear = opening.clone();
    if (isGlass) {
        // One continuous backing serves the whole face. Inset the clear
        // area in bay/story coordinates instead of adding thousands of quads.
        clear.x -= Math.min(.8*opening.x, 2*p.windowFrame/p.ribSpacing);
        clear.y -= Math.min(.8*opening.y, 2*p.windowFrame/towerLevels(p).pitch);
        if (p.glassReflection > 0 && up) material.defines.SITREC_REFLECTIVE_GLASS = 1;
    }
    const previous = material.onBeforeCompile;
    material.onBeforeCompile = function(shader, renderer) {
        previous.call(this, shader, renderer);
        Object.assign(shader.uniforms, {
            facadeMetal: {value:metal}, facadeOpening: {value:opening},
            facadeClear: {value:clear}, facadeUp: {value:up}, facadeReflection: {value:p.glassReflection},
            facadeAmount: amount, facadeScale: scale,
        });
        const varyings = `
            varying vec2 vFacade;
            #ifdef SITREC_REFLECTIVE_GLASS
                varying vec3 vFacadeEye, vFacadeNormal;
            #endif
        `;
        shader.vertexShader = "attribute vec2 facadeUV;\n" + varyings +
            shader.vertexShader.replace("#include <begin_vertex>", `
                #include <begin_vertex>
                vFacade = facadeUV;
                #ifdef SITREC_REFLECTIVE_GLASS
                    vFacadeEye = projectionMatrix[3][3] == 1.0 ? vec3(0.,0.,1.)
                        : -(modelViewMatrix * vec4(position,1.)).xyz;
                    vFacadeNormal = normalMatrix * normal;
                #endif
            `);
        shader.fragmentShader = varyings + `
            uniform vec3 facadeMetal, facadeUp;
            uniform vec2 facadeOpening, facadeClear;
            uniform float facadeReflection, facadeAmount, facadeScale;
        ` + shader.fragmentShader.replace("#include <color_fragment>", `
            #include <color_fragment>
            vec2 dx = dFdx(vFacade), dy = dFdy(vFacade);
            vec2 frequency = sqrt(dx*dx + dy*dy) * facadeScale;
            // Keep the fundamental of the narrow ribs until about three
            // samples per bay. Both axes reach zero at the Nyquist limit.
            vec2 contrast = 1.0 - smoothstep(vec2(0.34, 0.26), vec2(0.5), frequency);
            // Stories are often still resolved when the ribs merge. Temper
            // the recessed rows without erasing their real vertical spacing.
            contrast.y *= mix(0.36, 1.0, contrast.x);
            #ifdef SITREC_REFLECTIVE_GLASS
                // A smooth environment tint modulated by the normal lighting.
                // Reflect in view space, using local vertical on the globe.
                vec3 eye = normalize(vFacadeEye), surface = normalize(vFacadeNormal);
                float elevation = dot(reflect(-eye,surface), mat3(viewMatrix)*facadeUp);
                vec3 horizon = vec3(.78,.80,.81);
                vec3 environment = mix(vec3(.47,.45,.42),horizon,smoothstep(-.68,0.,elevation));
                environment = mix(environment,vec3(.37,.55,.72),smoothstep(0.,.65,elevation));
                float grazing = pow(1.0-clamp(abs(dot(surface,eye)),0.,1.),5.);
                float reflection = mix(facadeReflection,1.,grazing);
                diffuseColor.rgb = mix(diffuseColor.rgb,environment,reflection);
            #endif
            vec2 center = vec2(1.-.5*facadeOpening.x,.5*facadeOpening.y);
            vec2 phase = vFacade-center;
            vec2 soft = facadeClear + min(facadeClear,1.-facadeClear)
                * contrast * cos(6.2831853*phase);
            // Average the narrow glass border over the pixel footprint.
            // At full detail the geometry itself clips the unframed areas.
            vec2 distanceToEdge = .5*facadeClear-abs(fract(phase+.5)-.5);
            vec2 footprint = max((abs(dx)+abs(dy))*facadeScale,vec2(.00001));
            vec2 sharp = clamp(distanceToEdge/footprint+.5,0.,1.);
            if (facadeClear.x == facadeOpening.x) sharp = vec2(1.);
            float coverage = mix(sharp.x*sharp.y,soft.x*soft.y,facadeAmount);
            diffuseColor.rgb = mix(facadeMetal, diffuseColor.rgb, coverage);
        `);
    };
}

// Convert the displayed pitch to the lower of render and display resolution.
function sampleScale(view) {
    const display = globalThis.devicePixelRatio || 1;
    const render = view.canvas?.height / view.heightPx || 1;
    return {samples: Math.min(display, render), reduction: Math.max(1, render / display)};
}

function ribbedFacadeLOD(materials, p, up) {
    const ribs = materials.find(m => m.name === "Facade ribs");
    if (!ribs) return;
    const {opacity, transparent, forceSinglePass} = ribs;
    const amount = {value:0}, scale = {value:1};
    for (const m of materials) {
        if (m.name === "Windows" || m.name === "Facade bands")
            filterBacking(m, ribs.color, p, amount, scale, up, m.name === "Windows");
    }
    function setDetail(detail) {
        amount.value = 1 - detail;
        ribs.visible = detail > 0;
        ribs.opacity = opacity * detail;
        ribs.transparent = transparent || detail < 1;
        ribs.forceSinglePass = forceSinglePass || detail < 1;
    }
    return {
        update(view, center) {
            // Account for supersampling. Do not let high render resolution
            // reintroduce interference when the browser reduces the canvas.
            const pixels = view.metersToPixels(center, p.ribSpacing);
            const density = sampleScale(view);
            scale.value = density.reduction;
            // Bring the rib side walls back once
            // several samples span the face, even after canvas reduction.
            const samples = pixels * density.samples;
            setDetail(samples > 0 ? MathUtils.smoothstep(samples, 5, 9) : 1);
        },
        restore() {setDetail(1);},
    };
}

// Window quads and narrow spandrels can beat against the pixel grid too.
// Reduce contrast towards the average finish as a bay becomes unresolved.
// Keep roof, soffit and column colours independent. Lit panes need separate
// emissive filtering and retain the original rendering.
function officeFacadeLOD(materials, p, firstWidth) {
    const wall = materials.find(m => m.name === "Walls");
    const glass = materials.find(m => m.name === "Windows");
    if (!wall || !glass || materials.some(m => m.name === "Lit windows")) return;
    const band = materials.find(m => m.name === "Facade bands");
    const windows = p.windowWidth * p.windowHeight;
    const bands = band ? (1 - p.windowHeight) * .55 : 0;
    const mean = wall.color.clone().multiplyScalar(1 - windows - bands)
        .add(glass.color.clone().multiplyScalar(windows));
    if (band) mean.add(band.color.clone().multiplyScalar(bands));
    const surfaces = [wall, glass, band].filter(Boolean).map(m => ({material:m, original:m.color.clone(), mean}));
    // A ribbon reads as continuous glazing long before individual frames
    // resolve. Keep the broader horizontal bands until the story itself
    // becomes too small, leaving the contrasting end surrounds intact.
    const panes = materials.find(m => m.name === "Ribbon windows");
    const frames = materials.find(m => m.name === "Ribbon frames");
    const stone = materials.find(m => m.name === "Ribbon spandrels");
    let ribbonPitch, story;
    if (panes && frames && stone) {
        const base = Math.min(p.clearance, p.height*.9);
        const parapet = p.roofRise > .05 ? 0 : Math.min(p.parapet, (p.height-base)*.3);
        story = (p.height-base-parapet)/p.storeys;
        const height = Math.min(p.ribbonHeight, story*.95);
        const bays = p.ribbonCount+2*(p.ribbonEnds+2);
        const spacing = p.width / bays;
        ribbonPitch = firstWidth / bays;
        const frame = Math.min(p.ribbonFrame, spacing*.4, height*.4);
        const glassFraction = (1-frame/spacing)*(1-2*frame/height);
        const strip = frames.color.clone().lerp(panes.color,glassFraction);
        const average = stone.color.clone().lerp(strip,height/story);
        for (const material of [panes, frames, stone])
            surfaces.push({material, original:material.color.clone(), mean:average,
                strip:material === stone ? material.color.clone() : strip});
    }
    const pitch = Math.min(p.windowSpacing, p.storeyHeight);
    return {
        update(view, center) {
            const density = sampleScale(view).samples;
            const samples = view.metersToPixels(center, pitch) * density;
            if (!(samples > 0)) return;
            // Sills, gaps and frames occupy only a fraction of a bay.
            const contrast = MathUtils.smoothstep(samples, 0, 10);
            const storyContrast = story && MathUtils.smoothstep(view.metersToPixels(center,story)*density, 5, 15);
            const frameContrast = ribbonPitch && MathUtils.smoothstep(view.metersToPixels(center,ribbonPitch)*density, 3, 12);
            for (const {material, original, mean, strip} of surfaces) {
                if (strip) {
                    material.color.lerpColors(mean, strip, storyContrast).lerp(original, frameContrast*storyContrast);
                } else material.color.lerpColors(mean, original, contrast);
            }
        },
        restore() {
            for (const {material, original} of surfaces) material.color.copy(original);
        },
    };
}

export function facadeLOD(materials, parameters, firstWidth = parameters.width, up) {
    if (parameters.groundKind === "ribbedTower") return ribbedFacadeLOD(materials, parameters, up);
    if (parameters.groundKind === "officeBlock") return officeFacadeLOD(materials, parameters, firstWidth);
}
