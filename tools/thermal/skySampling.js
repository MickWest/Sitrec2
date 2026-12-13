// A bounded accelerator for the piecewise-linear elevation curves the shader already consumes.
// Build on the exact uploaded Float32 knots. The difference of two linear interpolants is
// linear between consecutive knots, so its largest absolute error in a bin occurs at a knot
// or bin endpoint. Cells within one uniform step of the horizon keep the original lookup.
export function uniformSkySampling(data, width, height, packed, directional, count, horizon, tolerance, bins=512) {
    const stride=packed ? 2 : 1, axes=[];
    for(let row=0;row<height;row++){
        const start=row*width*4;
        const n=directional ? Math.round(data[start+2]) : count;
        if(n<2 || n*stride>width)return null;
        const knots=Array.from({length:n},(_,i)=>data[start+4*i*stride]);
        if(!knots.every((v,i)=>Number.isFinite(v)&&(!i||v>=knots[i-1])))return null;
        axes.push({start,knots});
    }
    const lo=Math.min(...axes.map(a=>a.knots[0])),hi=Math.max(...axes.map(a=>a.knots.at(-1)));
    if(!(hi>lo))return null;
    const step=(hi-lo)/bins,channels=packed?4:1;
    const values=new Float32Array((bins+1)*height*4), enabled=new Float32Array(bins*height*4);
    let directCells=0, maxError=0;
    axes.forEach(({start,knots},row)=>{
        let left=0;
        const end=knots.length-1;
        const endpointErrors=new Float64Array(bins+1);
        const discontinuities=knots.filter((e,k)=>k>0 && e===knots[k-1]);
        const value=(k,c)=>data[start+k*stride*4+(packed?4+c:1)];
        for(let b=0;b<=bins;b++) {
            const e=lo+b*step;
            while(left+1<end && knots[left+1]<=e) left++;
            const low=knots[left],high=knots[left+1];
            const t=high>low ? Math.max(0,Math.min(1,(e-low)/(high-low))) : 1;
            const out=4*(row*(bins+1)+b);
            for(let c=0;c<channels;c++) {
                const sample=value(left,c)+(value(left+1,c)-value(left,c))*t;
                values[out+c]=sample;
                endpointErrors[b]=Math.max(endpointErrors[b],Math.abs(values[out+c]-sample));
            }
        }
        left=0;
        for(let b=0;b<bins;b++){
            const a=lo+b*step,z=lo+(b+1)*step,out=4*(row*(bins+1)+b);
            let error=Math.max(endpointErrors[b],endpointErrors[b+1]);
            while(left<end && knots[left]<a) left++;
            for(let k=left;k<=end && knots[k]<=z;k++){
                const t=(knots[k]-a)/step;
                if((k>0 && knots[k]===knots[k-1]) || (k<end && knots[k]===knots[k+1])){
                    error=Infinity;break;
                }
                for(let c=0;c<channels;c++)
                    error=Math.max(error,Math.abs(value(k,c)-(values[out+c]+(values[out+4+c]-values[out+c])*t)));
            }
            // Guard adjacent bins as well, including a horizon on a bin boundary.
            if(Number.isFinite(horizon) && horizon>=a-step && horizon<=z+step)continue;
            if(discontinuities.some(e=>e>=a-step && e<=z+step))continue;
            if(error<=tolerance){
                enabled[4*(row*bins+b)]=1;directCells++;maxError=Math.max(maxError,error);
            }
        }
    });
    return {values,enabled,lo,hi,bins,height,directCells,totalCells:height*bins,maxError,tolerance};
}

// Scalar cells can store both radiances and their eligibility in one RGBA texel.
// A packed cell uses two texels, with a negative left endpoint marking a fallback.
export function compactSkySampling(grid, packed) {
    const {bins, height, enabled, values} = grid;
    const width = packed ? 2*bins : bins;
    const data = new Float32Array(4*width*height);
    const invariant = new Uint8Array(bins).fill(1);
    for (let row=0; row<height; row++) {
        for (let bin=0; bin<bins; bin++) {
            const input = 4*(row*(bins+1)+bin);
            const output = 4*row*width + (packed ? 8 : 4)*bin;
            const valid = enabled[4*(row*bins+bin)] !== 0;
            if (packed) {
                data.set(values.subarray(input,input+8),output);
                if (!valid) data[output] = -1;
            } else {
                data[output] = values[input];
                data[output+1] = values[input+4];
                data[output+2] = valid ? 1 : 0;
            }
            if (invariant[bin]) {
                for (let c=0;c<(packed?4:1);c++) {
                    if (!valid || values[input+c] !== values[4*bin] || values[input+4+c] !== values[4*bin+4]) {
                        invariant[bin]=0;
                        break;
                    }
                }
            }
        }
    }
    // The longest run of certified azimuth-independent cells can skip azimuth
    // evaluation entirely. Invalid cells (including the true horizon) break a run.
    let bestStart=0,bestEnd=0,start=0;
    for (let b=0;b<=bins;b++) {
        if (b<bins && invariant[b]) continue;
        if (b-start>bestEnd-bestStart) {bestStart=start;bestEnd=b;}
        start=b+1;
    }
    return {data,width,height,invariantBins:[bestStart,bestEnd]};
}

export const skyFastLookup = `
    uniform bool useUniformSky;
    uniform sampler2D tUniformSky;
    uniform vec2 uniformSkyRange;
    uniform ivec2 invariantSkyBins;
    uniform int skyBins;
    vec2 skyGridCoordinate(float elevation) {
        float p=clamp((elevation-uniformSkyRange.x)/(uniformSkyRange.y-uniformSkyRange.x),0.0,1.0)*float(skyBins);
        int b=min(int(floor(p)),skyBins-1);
        return vec2(float(b),p-float(b));
    }
    bool directSky(vec2 grid,int row,out vec4 value) {
        if(!useUniformSky)return false;
        int b=int(grid.x);
        if(packedSeaAzimuth) {
            vec4 a=texelFetch(tUniformSky,ivec2(2*b,row),0);
            if(a.r<0.0)return false;
            vec4 z=texelFetch(tUniformSky,ivec2(2*b+1,row),0);
            value=mix(a,z,grid.y);
        } else {
            vec4 pair=texelFetch(tUniformSky,ivec2(b,row),0);
            if(pair.b<.5)return false;
            value=vec4(mix(pair.r,pair.g,grid.y));
        }
        return true;
    }
`;
