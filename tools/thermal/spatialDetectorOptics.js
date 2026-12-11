import {coarseFarSampler} from "./detectorOptics.js";
// A compact native-pixel spatial core plus two successively coarser halo images.
// All four detector phase kernels are measured from the physical optical transfer function.
// The three nonnegative masks sum to one at every original PSF lag. Each coarse kernel
// uses linear mass deposition, retaining its total weight and first moment.
export const packKernel = `
    uniform sampler2D t0,t1,t2,t3;
    uniform ivec2 center;
    out vec4 result;
    void main(){
        ivec2 size=textureSize(t0,0), lag=ivec2(gl_FragCoord.xy)-center;
        ivec2 p=(lag+size)%size;
        result=vec4(texelFetch(t0,p,0).r,texelFetch(t1,p,0).r,texelFetch(t2,p,0).r,texelFetch(t3,p,0).r);
    }
`;
export const buildRing = `
    uniform sampler2D tInput;
    uniform ivec2 center;
    uniform int level, scale, radius;
    out vec4 result;
    float ringWeight(ivec2 d) {
        float r=float(max(abs(d.x),abs(d.y)));
        float core=1.0-smoothstep(2.0,4.0,r);
        float wide=smoothstep(10.0,16.0,r);
        return level==0 ? core : level==1 ? 1.0-core-wide : wide;
    }
    void main() {
        ivec2 coarseLag=ivec2(gl_FragCoord.xy)-ivec2(radius);
        vec4 total=vec4(0); ivec2 fullSize=textureSize(tInput,0);
        for(int y=1-scale;y<scale;y++) for(int x=1-scale;x<scale;x++){
            ivec2 offset=ivec2(x,y),d=coarseLag*scale+offset,p=d+center;
            if(any(lessThan(p,ivec2(0))) || any(greaterThanEqual(p,fullSize))) continue;
            vec2 w=vec2(1)-abs(vec2(offset))/float(scale);
            total+=w.x*w.y*ringWeight(d)*texelFetch(tInput,p,0);
        }
        result=total;
    }
`;
export const reducePhases = `
    uniform sampler2D tInput;
    out vec4 result;
    void main(){
        ivec2 origin=2*ivec2(gl_FragCoord.xy), size=textureSize(tInput,0);
        vec4 total=vec4(0);
        // Centered linear deposition preserves the centroid of a small source in
        // the halo levels as well as its energy. A 2 × 2 block mean can shift it.
        const float weights[4]=float[4](.125,.375,.375,.125);
        for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++){
            ivec2 p=origin+ivec2(x,y);
            if(all(greaterThanEqual(p,ivec2(0))) && all(lessThan(p,size)))
                total+=weights[y+1]*weights[x+1]*texelFetch(tInput,p,0);
        }
        result=total;
    }
`;
export const nonzeroTiles = `
    uniform sampler2D tInput;
    out vec4 result;
    void main() {
        ivec2 p=8*ivec2(gl_FragCoord.xy), size=textureSize(tInput,0);
        vec4 sum=vec4(0);
        for(int y=0;y<8;y++) for(int x=0;x<8;x++){
            ivec2 q=p+ivec2(x,y);
            if(all(lessThan(q,size))) sum=max(sum,abs(texelFetch(tInput,q,0)));
        }
        result=vec4(max(max(sum.x,sum.y),max(sum.z,sum.w)),0,0,1);
    }
`;
export const spatialFilter = `
    uniform sampler2D tInput,tKernel,tActivity;
    uniform int radius,guard;
    uniform bool testActivity;
    out vec4 result;
    void main(){
        ivec2 p=ivec2(gl_FragCoord.xy)-guard, size=textureSize(tInput,0);
        if(testActivity) {
            ivec2 t0=clamp(p-radius,ivec2(0),size-1)/8, t1=clamp(p+radius,ivec2(0),size-1)/8;
            bool occupied=false;
            for(int j=t0.y;j<=t1.y;j++) for(int i=t0.x;i<=t1.x;i++)
                occupied = occupied || texelFetch(tActivity,ivec2(i,j),0).r!=0.0;
            if(!occupied){result=vec4(0);return;}
        }
        float value=0.0;
        for(int y=-radius;y<=radius;y++) for(int x=-radius;x<=radius;x++){
            ivec2 lag=ivec2(x,y),q=p-lag;
            if(all(greaterThanEqual(q,ivec2(0))) && all(lessThan(q,size)))
                value+=dot(texelFetch(tInput,q,0),texelFetch(tKernel,lag+radius,0));
        }
        result=vec4(value,0,0,1);
    }
`;
export const sampleSpatial = `
    uniform sampler2D tCore,tMiddle,tOuter,tBackground,tFar;
    uniform bool hasFar;
    uniform int factor;
    uniform float fillFactor;
    ${coarseFarSampler}
    out vec4 result;
    float halo(sampler2D tex,vec2 source,int scale) {
        vec2 p=(source+.5)/float(scale)+.5; // includes a one-texel guard
        ivec2 at=ivec2(floor(p));vec2 a=fract(p);
        return mix(mix(texelFetch(tex,at,0).r,texelFetch(tex,at+ivec2(1,0),0).r,a.x),
            mix(texelFetch(tex,at+ivec2(0,1),0).r,texelFetch(tex,at+ivec2(1,1),0).r,a.x),a.y);
    }
    void main() {
        ivec2 p=ivec2(gl_FragCoord.xy);
        prepareFar(p*factor);
        float nearValue=texelFetch(tCore,p,0).r+halo(tMiddle,vec2(p),4)+halo(tOuter,vec2(p),16);
        float halfSide=.5*sqrt(fillFactor)*float(factor),lo=.5*float(factor)-halfSide,hi=lo+2.0*halfSide;
        float total=0.0;
        for(int y=0;y<factor;y++)for(int x=0;x<factor;x++){
            vec2 a=vec2(x,y),w=max(vec2(0),min(a+1.0,vec2(hi))-max(a,vec2(lo)));
            ivec2 q=p*factor+ivec2(x,y);
            float v=nearValue+texelFetch(tBackground,q,0).r;
            if(hasFar)v+=detectorFarAt(q);
            total+=w.x*w.y*max(0.0,v);
        }
        result=vec4(total/(float(factor*factor)*fillFactor),0,0,1);
    }
`;
