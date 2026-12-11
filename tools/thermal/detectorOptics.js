// Four native-pixel source phases. Polynomial redistribution from the fine raster preserves
// signed flux and its first moment. At factor two the redistribution is the identity.
// Fold the full optical transfer function into the four exact detector-aperture
// responses. This retains both kernel tails and has no circular wrap between tiles.
export function detectorOpticalPlan(finePlan, width, height, factor) {
    if (![2, 4, 8].includes(factor)) return null;
    const fftWidth = finePlan.fftWidth / factor, fftHeight = finePlan.fftHeight / factor;
    const tileWidth = Math.ceil(width / 2), tileHeight = Math.ceil(height / 2);
    const scaleReach = values => values.map(x => Math.ceil(x / factor));
    const reach = {low: scaleReach(finePlan.reach.low), high: scaleReach(finePlan.reach.high)};
    if (fftWidth < Math.max(2, tileWidth + reach.low[0] + reach.high[0]) ||
        fftHeight < Math.max(2, tileHeight + reach.low[1] + reach.high[1])) return null;
    return {packed: true, pool: "detectorPhaseFft", tilesX: 2, tilesY: 2, tileWidth, tileHeight,
        sourceSize: [width, height], sourceOrigin: [0, 0], fftWidth, fftHeight, reach};
}

// Eight cardinal Lagrange taps reproduce a translated smooth PSF through degree seven.
// Tables depend only on the sub-sample phase, so there is no polynomial evaluation per pixel.
export function phaseProjectionWeights(factor) {
    const table=new Float32Array(32);
    const step=factor/2;
    for(let fraction=0; fraction<step; fraction++) {
        for(let tap=0; tap<8; tap++) {
            let coefficient=1;
            for(let j=0; j<8; j++) if(j!==tap)
                coefficient *= (fraction/step+3-j)/(tap-j);
            table[fraction*8+tap]=coefficient;
        }
    }
    return table;
}
const phaseWeights = `
    uniform float phaseWeights[32];
    float weight(int fine, int dest, int count, int factor) {
        int stepSize = factor / 2;
        int shifted = fine - (stepSize-1)/2;
        float x = float(shifted) / float(stepSize);
        int base=int(floor(x));
        if (base < 3 || base+4 >= count) {
            // One-sided linear interpolation at the physical crop preserves the
            // source's full flux and centroid, including an outer partial cell.
            int low=clamp(base,0,count-2);
            float fraction=x-float(low);
            return dest==low ? 1.0-fraction : dest==low+1 ? fraction : 0.0;
        }
        int tap=dest-base+3;
        if(tap<0 || tap>7) return 0.0;
        return phaseWeights[8*(shifted-base*stepSize)+tap];
    }
`;
export const phaseRows = `
    uniform sampler2D tInput;
    uniform int factor;
    out vec4 result;
    ${phaseWeights}
    void main(){
        ivec2 p=ivec2(gl_FragCoord.xy), size=textureSize(tInput,0);
        int stepSize=factor/2;
        int center=p.x*stepSize+(stepSize-1)/2;
        float value=0.0;
        for(int i=-4*stepSize;i<=4*stepSize;i++){
            int x=center+i;
            if(x>=0 && x<size.x) value += weight(x,p.x,size.x/stepSize,factor)*texelFetch(tInput,ivec2(x,p.y),0).r;
        }
        result=vec4(value/float(factor),0,0,1);
    }
`;
export const phaseColumns = `
    uniform sampler2D tInput;
    uniform int factor;
    out vec4 result;
    ${phaseWeights}
    void main(){
        ivec2 p=ivec2(gl_FragCoord.xy), size=textureSize(tInput,0);
        int stepSize=factor/2;
        int first=p.y*factor+(stepSize-1)/2;
        vec4 value=vec4(0);
        for(int i=-4*stepSize;i<=5*stepSize;i++){
            int y=first+i;
            if(y<0||y>=size.y) continue;
            vec2 v=vec2(texelFetch(tInput,ivec2(2*p.x,y),0).r,texelFetch(tInput,ivec2(2*p.x+1,y),0).r);
            value+=vec4(v*weight(y,2*p.y,size.y/stepSize,factor),v*weight(y,2*p.y+1,size.y/stepSize,factor));
        }
        result=value/float(factor);
    }
`;

export const foldDetectorSpectrum = `
    uniform sampler2D tKernel;
    uniform ivec2 fftSize;
    uniform int factor, phase;
    uniform float fillFactor;
    out vec4 result;
    vec2 multiply(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
    vec2 aperture(float w,int offset) {
        float halfSide=.5*sqrt(fillFactor)*float(factor);
        float low=float(factor)/2.0-halfSide, high=float(factor)/2.0+halfSide;
        vec2 sum=vec2(0);
        for(int a=0;a<factor;a++) {
            float overlap=max(0.0,min(float(a+1),high)-max(float(a),low));
            float angle=w*float(a-offset);
            sum+=overlap*vec2(cos(angle),sin(angle));
        }
        return sum/(2.0*halfSide);
    }
    void main() {
        ivec2 k=ivec2(gl_FragCoord.xy), fineSize=textureSize(tKernel,0);
        ivec2 offset=ivec2((factor/2-1)/2)+ivec2(phase%2,phase/2)*(factor/2);
        vec2 weightsX[8], weightsY[8];
        for(int i=0;i<factor;i++) {
            ivec2 index=k+i*fftSize;
            weightsX[i]=aperture(6.28318530718*float(index.x)/float(fineSize.x),offset.x);
            weightsY[i]=aperture(6.28318530718*float(index.y)/float(fineSize.y),offset.y);
        }
        vec2 sum=vec2(0);
        for(int j=0;j<factor;j++) {
            int y=k.y+j*fftSize.y;
            for(int i=0;i<factor;i++) {
                int x=k.x+i*fftSize.x;
                sum+=multiply(multiply(weightsX[i],weightsY[j]),texelFetch(tKernel,ivec2(x,y),0).rg);
            }
        }
        result=vec4(sum,0,1);
    }
`;

// The retained far image is only one low-resolution field plus its one-texel interpolation halo.
// All differences output-minus-source lie in [-w,w] × [-h,h]. Larger kernel lags cannot
// reach those outputs, even for a source on the boundary. Keep the combined PSF unchanged
// at every reachable lag, then transform on a grid that maps these signed lags one-to-one.
export function farOutputWindow(width,height,fullWidth,fullHeight) {
    const power=value=>2**Math.ceil(Math.log2(value));
    const fftWidth=power(2*width+1), fftHeight=power(2*height+1);
    if (fftWidth>fullWidth || fftHeight>fullHeight ||
        fftWidth*fftHeight*2>fullWidth*fullHeight) return null;
    return {width,height,fftWidth,fftHeight};
}
export const farKernelWindow = `
    uniform sampler2D tKernel;
    uniform ivec2 halfSize;
    out vec4 result;
    void main() {
        ivec2 fullSize=textureSize(tKernel,0);
        ivec2 lag=ivec2(gl_FragCoord.xy)-halfSize;
        result=vec4(texelFetch(tKernel,(lag+fullSize)%fullSize,0).r,0,0,1);
    }
`;

// Test this particular PSF before approximating the unavailable fine source phases. For a
// point source, measure how much the projected phase lattice changes the brightest region
// (a 5 × 5 native-pixel box, every fine phase). Use the actual pixel aperture. Normalizing
// errors separately by each phase's own peak catches borderline undersampled presets.
// This diagnostic bounds only these sampled optical-core responses, not every possible scene.
export function phasePeakError(core, factor, fillFactor) {
    if (factor === 2) return 0;
    const step = factor/2, offset = Math.floor((step-1)/2), weights = phaseProjectionWeights(factor);
    const first=-2*factor, last=3*factor-1, min=first-4*step, max=last+4*step;
    const side=max-min+1, table=new Float32Array(side*side);
    const width=core.width,height=core.height,cx=Math.floor(width/2),cy=Math.floor(height/2);
    const half=factor*Math.sqrt(fillFactor)/2;
    const aperture=Array.from({length:factor},(_,a)=>
        Math.max(0, Math.min(a+1,factor/2+half)-Math.max(a,factor/2-half))/(2*half));
    for(let y=min; y<=max; y++) for(let x=min;x<=max;x++){
        let total=0;
        for(let j=0;j<factor;j++) {
            const ky=cy+j-y;
            if(ky<0||ky>=height) continue;
            for(let i=0;i<factor;i++) {
                const kx=cx+i-x;
                if(kx>=0 && kx<width) total+=core.data[ky*width+kx]*aperture[i]*aperture[j];
            }
        }
        table[(y-min)*side+(x-min)]=total;
    }
    const peaks=new Float64Array(factor*factor), errors=new Float64Array(peaks.length);
    for(let y=first; y<=last; y++) for(let x=first; x<=last; x++){
        const x0=Math.floor((x-offset)/step)*step+offset, y0=Math.floor((y-offset)/step)*step+offset;
        let projected=0;
        for(let j=0;j<8;j++){
            const wy=weights[8*(y-y0)+j];
            if(wy===0) continue;
            const row=(y0+(j-3)*step-min)*side;
            for(let i=0;i<8;i++)
                projected+=wy*weights[8*(x-x0)+i]*table[row+x0+(i-3)*step-min];
        }
        const exact=table[(y-min)*side+x-min], phase=((x-first)%factor)+factor*((y-first)%factor);
        peaks[phase]=Math.max(peaks[phase],Math.abs(exact));
        errors[phase]=Math.max(errors[phase],Math.abs(exact-projected));
    }
    return Math.max(...errors.map((error,i)=>peaks[i]>0 ? error/peaks[i] : Infinity));
}

// A native detector cell lies within one bilinear coarse-scatter cell when the
// coarse spacing is an even multiple of the fine samples per detector pixel.
// Fetch the four coarse corners once, then evaluate the identical interpolation
// at each fine sample (before zero clipping). No full-frame upsampling target.
export const coarseFarSampler = `
    uniform int farScale;
    uniform bool farHalo;
    vec4 farCorners;
    vec2 farFraction;
    ivec2 farOrigin;
    float coarseFarAt(ivec2 p) {
        ivec2 size=textureSize(tFar,0);
        return texelFetch(tFar,farHalo?p+ivec2(1):(p+size)%size,0).r;
    }
    void prepareFar(ivec2 origin){
        if(farScale==0) return;
        farOrigin=origin;
        vec2 q=(vec2(origin)+.5)/float(farScale)-.5;
        ivec2 corner=ivec2(floor(q)); farFraction=fract(q);
        farCorners=vec4(coarseFarAt(corner),coarseFarAt(corner+ivec2(1,0)),
            coarseFarAt(corner+ivec2(0,1)),coarseFarAt(corner+ivec2(1,1)));
    }
    float detectorFarAt(ivec2 p) {
        if(farScale==0) return texelFetch(tFar,p,0).r;
        vec2 f=farFraction+vec2(p-farOrigin)/float(farScale);
        return mix(mix(farCorners.x,farCorners.y,f.x),mix(farCorners.z,farCorners.w,f.x),f.y);
    }
`;
