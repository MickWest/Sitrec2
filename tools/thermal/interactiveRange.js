import {createRangeLUT, evaluatePhotonPath, RANGE_PATH_TOLERANCE_K, RANGE_TRANSMISSION_TOLERANCE} from "./atmosphere.js";
import {PHOTON_SCALE, radianceDerivative} from "./radiometry.js";

const fields = ["transmission","pathRadiance"];

function checkTable(table, checks, scale) {
    return checks.every(([i,exact]) => {
        let pathError = 0;
        for (let b = 0; b < exact.transmission.length; b++) {
            const index = i * exact.transmission.length + b;
            if (Math.abs(exact.transmission[b] - table.transmission[index]) > RANGE_TRANSMISSION_TOLERANCE/2) return false;
            pathError += Math.abs(exact.pathRadiance[b] - table.pathRadiance[index]*PHOTON_SCALE);
        }
        return pathError <= scale*RANGE_PATH_TOLERANCE_K/2;
    });
}

function supportedTable(poses,options) {
    const e = options.elevationRad, h = options.sensorAltitudeM, r = options.rayGeometry?.earthRadiusM ?? 0;
    const p = poses.filter(v => Math.abs(v.h-h)<.005 && Math.abs(v.r-r)<10 && Math.abs(v.e-e)<.00035)
        .sort((a,b)=>Math.abs(a.e-e)-Math.abs(b.e-e)).slice(0,3).sort((a,b)=>a.e-b.e);
    if(p.length<3) return null;
    const span=p[2].e-p[0].e;
    if(e<p[0].e-span/2 || e>p[2].e+span/2 || Math.min(p[1].e-p[0].e,p[2].e-p[1].e)<span/16) return null;
    const weights=p.map((v,i)=>p.reduce((k,u,j)=>i===j ? k : k*(e-u.e)/(v.e-u.e),1));
    const table={...p[0].table};
    for(const field of fields) {
        const cols=p.map(v=>v.table[field]);
        const out=new Float32Array(cols[0].length), max=field==="transmission" ? 1 : Infinity;
        for(let i=0;i<out.length;i++) out[i]=Math.max(0,Math.min(max,cols[0][i]*weights[0]+cols[1][i]*weights[1]+cols[2][i]*weights[2]));
        table[field]=out;
    }
    return table;
}

// Transmittance changes fastest near the observer. Resolve the close range
// samples individually, then interpolate the smoother far field on the same
// quadratic range coordinate as the shader. Check the result on the live ray.
function gradedRangeTable(options) {
    const {size=128, maxRangeM, atmosphere, band, sensorAltitudeM, elevationRad, rayGeometry}=options;
    if (size !== 128 || Math.abs(elevationRad) > .02) return null;
    const knots=[], samples=[];
    for(let i=0;i<size;i++) {
        const stride = i<24 ? 1 : i<48 ? 2 : i<80 ? 4 : 6;
        if(i%stride && i!==size-1) continue;
        const slantRangeM=maxRangeM*(i/(size-1))**2;
        const segments=slantRangeM<16000 ? 12 : slantRangeM<52000 ? 24 : slantRangeM<90000 ? 48 : 72;
        const ray=rayGeometry?.rangePath(elevationRad,slantRangeM) ?? {slantRangeM,elevationRad,sensorAltitudeM};
        knots.push(i);
        samples.push(evaluatePhotonPath(ray,atmosphere,{band,segments}));
    }
    const bands=samples[0].transmission.length;
    const table={size,maxRangeM,transmission:new Float32Array(size*bands),pathRadiance:new Float32Array(size*bands)};
    let upper=0;
    for(let i=0;i<size;i++) {
        while(knots[upper]<i) upper++;
        const start=Math.max(0,Math.min(knots.length-4,upper-2));
        const positions=knots.slice(start,start+4);
        const weights=positions.map((p,j)=>positions.reduce((w,q,k)=>k===j ? w : w*(i-q)/(p-q),1));
        for(let b=0;b<bands;b++) {
            let transmission=0,radiance=0;
            for(let j=0;j<4;j++) {
                transmission+=weights[j]*samples[start+j].transmission[b];
                radiance+=weights[j]*samples[start+j].pathRadiance[b];
            }
            table.transmission[i*bands+b]=Math.max(0,Math.min(1,transmission));
            table.pathRadiance[i*bands+b]=Math.max(0,radiance/PHOTON_SCALE);
        }
    }
    return table;
}

// The validated atmosphere worker can still be building after a seek. Choose
// an interim solution on the current physical ray and check it against the
// 96-interval integral at eight ranges. Accepted interpolants never seed later
// interpolation. A changing atmospheric profile drops the entire working set.
export function interactiveRangeTable(options, history = {}) {
    const {band,atmosphere,elevationRad,size=128,maxRangeM,rayGeometry,sensorAltitudeM}=options;
    if(options.workerAtmosphere?.sounding || atmosphere.options.profile) return createRangeLUT(options);
    const id=JSON.stringify([band,size,maxRangeM,rayGeometry?.domainKey??rayGeometry?.key]);
    if(history.id!==id || history.atmosphere!==atmosphere) Object.assign(history,{id,atmosphere,poses:[]});
    const checks=[];
    for(let j=1;j<=8;j++) {
        const i=Math.round(j*(size-1)/8),slantRangeM=maxRangeM*(i/(size-1))**2;
        const ray=rayGeometry?.rangePath(elevationRad,slantRangeM) ?? {sensorAltitudeM,elevationRad,slantRangeM};
        checks.push([i,evaluatePhotonPath(ray,atmosphere,{band,segments:96})]);
    }
    const scale=radianceDerivative(300,band).photon;
    const interpolated=supportedTable(history.poses,options);
    if(interpolated && checkTable(interpolated,checks,scale)) return interpolated;
    // A short quadrature is often sufficient on a smooth, shallow path.
    const candidate=gradedRangeTable(options);
    const table=candidate && checkTable(candidate,checks,scale) ? candidate : createRangeLUT(options);
    const e=elevationRad, h=sensorAltitudeM, r=rayGeometry?.earthRadiusM??0;
    history.poses= [{table,e,h,r}, ...history.poses.filter(v=>Math.abs(v.e-e)>1e-7)].slice(0,12);
    return table;
}
