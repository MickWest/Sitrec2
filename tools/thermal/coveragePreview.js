// Native detector cells. Mixed high-contrast cells retain all 128×128 quadrature samples.
const CELL = 2;
const DENSE = 128;
const COARSE = 32;
const clamp = (v,l,h) => Math.max(l,Math.min(h,v));

// All possible received opaque radiances between the two conservative range limits. The thermal shader
// linearly interpolates range rows and normal-dependent environment rows; direct-sun cosine is in [0,1].
export function surfaceRadianceInterval(material, lowRange, highRange) {
    if (Array.isArray(material)) {
        const parts = material.map(m => surfaceRadianceInterval(m,lowRange,highRange));
        return parts.every(Boolean) ? [Math.min(...parts.map(p=>p[0])),Math.max(...parts.map(p=>p[1]))] : null;
    }
    const u=material?.uniforms, image=u?.rangeTexture?.value?.image;
    if (!image?.data || !u.sunViewDirection || !u.upView || !u.diffuser ||
        !(u.transmittance?.value >= 0 && u.transmittance.value < 1) || u.glowSource?.value?.w > 0) return null;
    const data=image.data, size=image.width, max=u.rangeMaxM.value, env=u.environmentRow.value;
    if (size<2 || env && image.height < env+5) return null;
    const knot=r=>max>0 ? Math.sqrt(clamp(r/max,0,1))*(size-1) : 0;
    const lo=Math.floor(knot(lowRange)), hi=Math.ceil(knot(highRange));
    let low=Infinity,high=-Infinity,envLo=env?Infinity:0,envHi=env?-Infinity:0;
    for (let i=lo;i<=hi;i++) {
        low=Math.min(low,data[4*i]);
        high=Math.max(high,data[4*i]+Math.max(0,data[4*i+1]));
        for(let j=env;env && j<env+5;j++) {
            const v=data[4*(j*size+i)]; envLo=Math.min(envLo,v);envHi=Math.max(envHi,v);
        }
    }
    const t=u.transmittance.value;
    let backLo=Infinity,backHi=-Infinity;
    if (u.innerRow.value) for(let i=lo;i<=hi;i++) {
        const index=4*(u.innerRow.value*size+i);
        backLo=Math.min(backLo,data[index]);backHi=Math.max(backHi,data[index]+Math.max(0,data[index+1]));
    }
    // A thin layer blends (1-t)*(source/(1-t)) + t*behind. Any number/order of such
    // layers stays in the convex hull of their effective sources and opaque background.
    const out=[Math.min(low+envLo,backLo)/(1-t),Math.max(high+envHi,backHi)/(1-t)];
    return out.every(Number.isFinite) ? out : null;
}

function skyInterval(pipeline, camera, settings, x,y,w,h) {
    if (!pipeline.skyGradient) {
        const value=pipeline.background?.scaledPhotonRadiance;
        return Number.isFinite(value) ? [value,value] : null;
    }
    const table=pipeline.skyTable, view=pipeline.skyView;
    if (!table || !view?.up) return null;
    const m=camera.projectionMatrixInverse.elements, W=settings.detectorWidth, H=settings.detectorHeight;
    const ray=(i,j)=>{
        if (camera.isOrthographicCamera) return [0,0,-1];
        const a=i*2/W-1, b=j*2/H-1;
        const v=[m[0]*a+m[4]*b+m[12],m[1]*a+m[5]*b+m[13],m[2]*a+m[6]*b+m[14]];
        const length=Math.hypot(...v); return v.map(c=>c/length);
    };
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], center=ray(x+w/2,y+h/2);
    const elevation=Math.asin(clamp(dot(center,view.up),-1,1));
    let radius=0;
    for (const i of [x,x+w]) for (const j of [y,y+h])
        radius=Math.max(radius,Math.acos(clamp(dot(center,ray(i,j)),-1,1)));
    if (radius>=Math.PI/2) return null;
    const offset=(pipeline.rayGeometry?.horizonRad ?? -Math.acos(6371000/(6371000+settings.sensorAltitudeM)))-table.horizonRad;
    const min=elevation-radius-offset-1e-7,max=elevation+radius-offset+1e-7;
    let low=Infinity, high=-Infinity;
    for(const row of (pipeline.roughSky ? table.rows : [table])) {
        const E=row.elevations,L=row.photonRadiances,n=E?.length;
        if (!n || n !== L?.length) return null;
        // Include both interpolation endpoints, including duplicate one-sided horizon knots.
        let a=0,b=n;
        while(a<b) {const k=(a+b)>>1;if(E[k]<min)a=k+1;else b=k;}
        let i=Math.max(0,a-1);
        for(;i<n;i++) {
            low=Math.min(low,L[i]);high=Math.max(high,L[i]);
            if(E[i]>max) break;
        }
    }
    // The 4-row uniform cubic Lagrange interpolation has Lebesgue constant below 2 over
    // its stencil. +/- half the complete row range encloses its largest overshoot.
    const pad=pipeline.roughSky && table.azimuthOrder===3 ? (high-low)/2 : 0;
    return [Math.max(0,(low-pad)/1e20),(high+pad)/1e20];
}

const intersects=(a,x,y,w,h)=>!a || a.length && a[0]<x+w && a[2]>x && a[1]<y+h && a[3]>y;

// Pure matrix-projection hosts can tighten the one-detector-pixel broad-phase pad. Bound float32
// rounding of both modelView * position and projection * view, with 32 unit roundoffs across
// the two four-term products. For a custom optical lift the host must supply its screen error
// bound; otherwise retain the original broader coverageBounds used by the live renderer.
export function boxProjectionGuard(box, viewMatrix, camera, nearDepth, W,H, nx,ny) {
    const world=viewMatrix.elements,p=camera.projectionMatrix.elements;
    const local=[Math.max(Math.abs(box.min.x),Math.abs(box.max.x)),Math.max(Math.abs(box.min.y),Math.abs(box.max.y)),
        Math.max(Math.abs(box.min.z),Math.abs(box.max.z)),1];
    const absView=[0,1,2,3].map(row=>local.reduce((sum,v,k)=>sum+v*Math.abs(world[4*k+row]),0));
    const error=row=>32*2**-23*absView.reduce((sum,v,k)=>sum+v*Math.abs(p[4*k+row]),0);
    const w=camera.isPerspectiveCamera?nearDepth:1, ew=camera.isPerspectiveCamera?error(3):0;
    return w>ew ? 1/128+Math.max(W*(error(0)+nx*ew),H*(error(1)+ny*ew))/(2*(w-ew)) : Infinity;
}

// Partition the existing reference footprint at two native pixels. Every compact source cell keeps the
// reference lattice. An extended form can use 32 only when *every* possible opaque/sky radiance in the cell
// lies inside the stated relative error envelope. Any means of numbers in [lo,hi] differ by <= hi-lo.
export function sparseCoverage(pipeline,camera,settings,oldTiles,footprints,objects) {
    const W=settings.detectorWidth,H=settings.detectorHeight, cols=Math.ceil(W/CELL), cells=new Map();
    const hasClouds=pipeline.cloudPass?.sheets?.some(sheet=>sheet.table);
    const exclusions=footprints.filter(f=>f.compact).map(f=>f.bounds);
    const maxRelative=pipeline.coverageMeanTolerance ?? .02;
    const glows=new Set((pipeline.transmissiveLayers ?? []).filter(layer=>layer.glow).map(layer=>layer.mesh));
    const globalRange=[];
    for (const [mesh,extent] of objects) {
        const bounds=pipeline.coverageBounds.get(mesh);
        if (bounds && !bounds.length) continue;
        globalRange.push({bounds,tight:extent.tight ?? bounds,
            range:glows.has(mesh) ? null : surfaceRadianceInterval(mesh.material,...extent)});
    }
    const fine=settings.supersample ?? 4;
    let dense=0,coarse=0,maxCertified=0;
    for(const [x,y,w,h] of oldTiles) {
        const candidates=globalRange.filter(entry=>intersects(entry.bounds,x,y,w,h));
        const protectedObjects=exclusions.filter(a=>intersects(a,x,y,w,h));
        const fullSky=hasClouds ? null : skyInterval(pipeline,camera,settings,x,y,w,h);
        const tightSky=fullSky && fullSky[0]>0 && (fullSky[1]-fullSky[0])/fullSky[0]<maxRelative*.1;
        for(let j=y;j<y+h;j+=CELL) for(let i=x;i<x+w;i+=CELL) {
        const width=Math.min(CELL,W-i), height=Math.min(CELL,H-j);
        let side=DENSE;
        if(!hasClouds && !protectedObjects.some(a=>intersects(a,i,j,width,height))) {
            const interval=tightSky ? fullSky : skyInterval(pipeline,camera,settings,i,j,width,height);
            if(interval) {
                let [lo,hi]=interval,lowSum=0,highSum=0;
                for(const entry of candidates) if (intersects(entry.bounds,i,j,width,height)) {
                    const bounds=entry.tight;
                    if (!intersects(bounds,i,j,width,height)) continue;
                    if(!entry.range) {lo=0;hi=Infinity;lowSum=highSum=Infinity;break;}
                    lo=Math.min(lo,entry.range[0]);hi=Math.max(hi,entry.range[1]);
                    let fraction=1;
                    if(bounds) {
                        // Sampling positions lie on a uniform n grid; at most floor(n * span)+1
                        // can lie inside any closed interval. Use the larger possible coverage fraction
                        // under either lattice in any individual optical (not native) output pixel.
                        const xspan=Math.min(bounds[2],i+width)-Math.max(bounds[0],i);
                        const yspan=Math.min(bounds[3],j+height)-Math.max(bounds[1],j);
                        const bound=n=>Math.min(1,(Math.floor(xspan*n)+1)*fine/n)*
                            Math.min(1,(Math.floor(yspan*n)+1)*fine/n);
                        fraction=Math.max(bound(COARSE),bound(DENSE));
                    }
                    lowSum+=fraction*Math.max(0,interval[0]-entry.range[0]);
                    highSum+=fraction*Math.max(0,entry.range[1]-interval[1]);
                }
                lo=Math.max(lo,interval[0]-lowSum);hi=Math.min(hi,interval[1]+highSum);
                if(lo>0 && (hi-lo)/lo <= maxRelative) {side=COARSE;maxCertified=Math.max(maxCertified,(hi-lo)/lo);}
            }
        }
        if(side===DENSE)dense++;else coarse++;
        cells.set(j/CELL*cols+i/CELL,side);
        }
    }
    // Prefer square groups for isolated objects and long strips for extended edges. Only completely occupied
    // rectangles of one density are merged. Power-of-two slots avoid changing framebuffer allocation per patch.
    const list=[], maxTex=pipeline.renderer.capabilities.maxTextureSize;
    for(const id of [...cells.keys()].sort((a,b)=>a-b)) {
        const side=cells.get(id);if(!side) continue;
        const x=id%cols,y=Math.floor(id/cols),maxAxis=Math.min(32,2**Math.floor(Math.log2(maxTex/(CELL*side))));
        const maxCells=Math.min(256,Math.floor(1024**2/(CELL*side)**2));
        let bestX=1,bestY=1;
        for(let sx=1;sx<=maxAxis && sx<=cols-x;sx*=2) {
            for(let sy=1;sy<=maxAxis && sx*sy<=maxCells;sy*=2) {
                if(sx*sy<bestX*bestY || sx*sy===bestX*bestY && Math.abs(sx-sy)>=Math.abs(bestX-bestY))continue;
                let works=true;
                for(let dy=0;works && dy<sy;dy++)for(let dx=0;dx<sx;dx++)
                    if(cells.get(id+dy*cols+dx)!==side){works=false;break;}
                if(!works)break;
                bestX=sx;bestY=sy;
            }
        }
        for(let dy=0;dy<bestY;dy++)for(let dx=0;dx<bestX;dx++) cells.delete(id+dy*cols+dx);
        list.push([x*CELL,y*CELL,Math.min(W-x*CELL,bestX*CELL),Math.min(H-y*CELL,bestY*CELL),side]);
    }
    pipeline.coverageReport.denseCells=dense; pipeline.coverageReport.coarseCells=coarse;
    pipeline.coverageReport.maxCertifiedRelative=maxCertified;
    return list;
}
