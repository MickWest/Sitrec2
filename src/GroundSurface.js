// Optional image sub-region and a close-range material for a draped
// surface. A quad in source UVs can select a rotated patch while keeping
// the original image embedded intact. UV order is TL, TR, BR, BL.
import {Vector2} from "three";

export function imageRegion(value) {
    return Array.isArray(value) && value.length === 4 && value.every(p =>
        Array.isArray(p) && p.length === 2 && p.every(x => Number.isFinite(x) && x>=0 && x<=1))
        ? value.map(p=>[...p]) : null;
}

export function surfaceUniforms(node) {
    const region = node.imageRegion ?? [[0,0],[1,0],[1,1],[0,1]];
    return {
        imageCorners:{value:region.map(([x,y])=>new Vector2(x,y))},
        surfaceSize:{value:new Vector2(1,1)},
        edgeFeather:{value:node.edgeFeather},
        slabSize:{value:node.concrete ? node.slabSize : 0},
    };
}

// The joints, beveled edges, aggregate and slight slab-to-slab tone
// differences are a scale illustration. Fade them out at aerial distances.
// Screen derivatives prevent thin seams and grit from shimmering in motion.
export const surfaceShader = `
    uniform vec2 imageCorners[4];
    uniform vec2 surfaceSize;
    uniform float edgeFeather;
    uniform float slabSize;

    float pavementHash(vec2 p) {
        vec3 a = fract(p.xyx * vec3(.1031,.1030,.0973));
        a += dot(a,a.yzx + 33.33);
        return fract((a.x+a.y)*a.z);
    }
    float pavementNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(pavementHash(i), pavementHash(i+vec2(1,0)),f.x),
                   mix(pavementHash(i+vec2(0,1)),pavementHash(i+vec2(1,1)),f.x),f.y)-.5;
    }
    vec4 surfaceColor(vec2 uv) {
        vec2 sampleUV = mix(mix(imageCorners[0],imageCorners[1],uv.x),
                            mix(imageCorners[3],imageCorners[2],uv.x),uv.y);
        vec4 photo = texture2D(map,sampleUV);
        vec2 edge = min(uv,1.-uv);
        if (edgeFeather>0.) photo.a *= smoothstep(0.,edgeFeather,min(edge.x,edge.y));
        if (slabSize<=0.) return photo;

        vec2 pos = uv*surfaceSize;
        vec2 pixel = max(fwidth(pos),vec2(.0001));
        float footprint = max(pixel.x,pixel.y);
        float nearMix = 1.-smoothstep(.04,.24,footprint);
        if (nearMix<=0.) return photo;
        float grit = pavementNoise(pos*210.)*(1.-smoothstep(.002,.009,footprint));
        float pits = pavementNoise(pos*65.)*(1.-smoothstep(.008,.028,footprint));
        float grain = pavementNoise(pos*16.)*(1.-smoothstep(.03,.09,footprint));
        float mottling = .045*pavementNoise(pos*2.4)+.026*grain+.065*pits+.07*grit;
        float tone = .255 + .083*(pavementHash(floor(pos/slabSize))-.5) + mottling;
        vec3 base = mix(vec3(1.03,1.,.92)*tone,photo.rgb,.19);
        // Analytic coverage with a narrow light lip around the dark joint.
        vec2 gap = abs(fract(pos/slabSize+.5)-.5)*slabSize;
        float width = .012 + .005*grain + .004*pits;
        vec2 seam = clamp((vec2(width)-gap)/pixel+.5,0.,1.) * min(vec2(1.),2.*width/pixel);
        vec2 lip = clamp((vec2(width+.019)-gap)/pixel+.5,0.,1.) * min(vec2(1.),.06/pixel);
        vec2 dirt = exp(-gap*9.);
        base *= 1. + .12*max(lip.x,lip.y) - .81*max(seam.x,seam.y) - .14*max(dirt.x,dirt.y);
        photo.rgb = mix(photo.rgb,base,nearMix);
        return photo;
    }
`;
