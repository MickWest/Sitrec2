import {detectorOpticalPlan, phaseProjectionWeights, farOutputWindow, phasePeakError} from "../tools/thermal/detectorOptics.js";

test("Omaha's full field and finite near-scatter tail fit four 512 × 512 overlap-add tiles", () => {
    const fine={fftWidth:2048,fftHeight:2048,reach:{low:[384,384],high:[384,384]}};
    const p=detectorOpticalPlan(fine,640,480,4);
    expect([p.fftWidth,p.fftHeight,p.tileWidth,p.tileHeight]).toEqual([512,512,320,240]);
    expect(p.reach).toEqual({low:[96,96],high:[96,96]});
    expect(detectorOpticalPlan(fine,641,480,4)).toBeNull();
});

test.each([2,4,8])("source projection retains signed total intensity and subpixel centroid at %ix", factor => {
    const weights=phaseProjectionWeights(factor);
    for(let fraction=0;fraction<factor/2;fraction++) {
        const taps=weights.slice(8*fraction,8*(fraction+1));
        expect(taps.reduce((a,w)=>a+w,0)).toBeCloseTo(1,6);
        expect(taps.reduce((a,w,i)=>a+w*(i-3),0)).toBeCloseTo(2*fraction/factor,6);
    }
});

const mul=([a,b],[c,d])=>[a*c-b*d,a*d+b*c];
const plus=([a,b],[c,d])=>[a+c,b+d];
const exp = t => [Math.cos(t),Math.sin(t)];
const dft=(samples,k)=>samples.reduce((acc,v,j)=>plus(acc,mul(v,exp(-2*Math.PI*k*j/samples.length))),[0,0]);

test.each([2,4,8])("folding the fine OTF includes all aliases, shifts and active detector area at %ix", factor => {
    // Signed asymmetric PSF with tails on both sides of its origin catches an incorrect shift or Fourier sign.
    const width=16, n=factor*width;
    const kernel=Array.from({length:n},(_,j)=>[j===0?.45:j===1?.23:j===n-2?.17:j===4?.13:j===n-4?.02:0,0]);
    const response=kernel.map((_,k)=>dft(kernel,k));
    for(const fill of [.52,.9,1]) for(const phase of [0,1]) {
        const q=Math.floor((factor/2-1)/2)+phase*(factor/2), side=factor*Math.sqrt(fill);
        const pixelWeights=Array.from({length:factor},(_,a)=>Math.max(0,
            Math.min(a+1,(factor+side)/2)-Math.max(a,(factor-side)/2))/side);
        const direct=Array.from({length:width},(_,m)=>[factor*pixelWeights.reduce((sum,w,a)=>
            sum+w*kernel[(factor*m+a-q+n)%n][0],0),0]);
        for(let k=0;k<width;k++) {
            let folded=[0,0];
            for(let j=0;j<factor;j++) {
                const u=k+j*width;
                const aperture=pixelWeights.reduce((sum,w,a)=>
                    plus(sum,mul([w,0],exp(2*Math.PI*u*(a-q)/n))),[0,0]);
                folded=plus(folded,mul(response[u],aperture));
            }
            const reference=dft(direct,k);
            expect(folded[0]).toBeCloseTo(reference[0],8);
            expect(folded[1]).toBeCloseTo(reference[1],8);
        }
    }
});

test("the whole coarsened Omaha image and the four bilinear edge halos retain exact far-scatter values", () => {
    expect(farOutputWindow(160,120,1024,1024)).toEqual({width:160,height:120,fftWidth:512,fftHeight:256});
    for(const w of [12,23,48]) {
        const full=256, small=farOutputWindow(w,1,full,4).fftWidth;
        const psf=Array.from({length:full},(_,i)=>.002+.00013*Math.sin(i/8)+.00001*(i%9));
        const field=Array.from({length:w},(_,i)=>Math.sin(i/3)+(i==2?4:0));
        const compact=new Float64Array(small);
        for(let lag=-w;lag<=w;lag++) compact[(lag+small)%small]=psf[(lag+full)%full];
        for(let x=-1;x<=w;x++) {
            const fullExpected=field.reduce((total,value,i)=>total+value*psf[(x-i+full)%full],0);
            const windowed=field.reduce((total,value,i)=>total+value*compact[(x-i+small)%small],0);
            expect(windowed).toBeCloseTo(fullExpected,12);
        }
    }
});

test("the phase accuracy check keeps an undersampled sharp sensor on the original FFT", () => {
    const sharp={width:1,height:1,data:new Float32Array([1])};
    expect(phasePeakError(sharp,4,1)).toBeGreaterThan(.03);
    expect(phasePeakError(sharp,2,1)).toBe(0);
    const width=33;
    const broad={width,height:width,data:Float32Array.from({length:width*width},(_,i)=>
        Math.exp(-((i%width-16)**2+(Math.floor(i/width)-16)**2)/32))};
    expect(phasePeakError(broad,4,.9)).toBeLessThan(.005);
});

test.each([[4,16],[2,4],[8,32]])("far scatter at every %i× detector subsample uses four shared corners on a %i× coarse grid", (fine,coarse)=>{
    const surface=(x,y)=>Math.sin(x*.87+y*.25)+.2*Math.cos(x*y*.24);
    const bilinear=(x,y,ix,iy)=>{
        const a=x-ix,b=y-iy;
        return (1-b)*((1-a)*surface(ix,iy)+a*surface(ix+1,iy))+
            b*((1-a)*surface(ix,iy+1)+a*surface(ix+1,iy+1));
    };
    for(let p=-3;p<13;p++) for(let q=0;q<13;q++) {
        const ix=Math.floor((p*fine+.5)/coarse-.5),iy=Math.floor((q*fine+.5)/coarse-.5);
        for(let i=0;i<fine;i++)for(let j=0;j<fine;j++){
            const x=(p*fine+i+.5)/coarse-.5,y=(q*fine+j+.5)/coarse-.5;
            expect(bilinear(x,y,ix,iy)).toBeCloseTo(bilinear(x,y,Math.floor(x),Math.floor(y)),12);
        }
    }
});
