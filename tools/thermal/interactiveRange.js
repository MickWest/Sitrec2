import {BANDS, cloudMinimumElevation, createRangeLUT, EARTH_RADIUS_M, evaluatePhotonPath, foregroundPath,
    RADIUS_REUSE_M, RANGE_PATH_TOLERANCE_K, RANGE_TRANSMISSION_TOLERANCE} from "./atmosphere.js";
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

function supportedTable(poses, options, playback) {
    const e = options.elevationRad, h = options.sensorAltitudeM, r = options.rayGeometry?.earthRadiusM ?? 0;
    // For upward views without a sea intersection, try nearby heights and
    // a wider range of elevations. The eight checks on the current ray
    // below still decide whether to accept the result.
    const upward = playback && e >= 0 && !options.extendForegroundRange && !options.surfaceLimited;
    const dh = upward ? Math.max(.005, Math.min(.8, .005*h)) : .005;
    const de = upward ? .004 : .00035;
    const p = poses.filter(v => Math.abs(v.h-h)<dh && Math.abs(v.r-r)<10 && Math.abs(v.e-e)<de && (!upward || v.e>=0))
        .sort((a,b)=>Math.abs(a.e-e)-Math.abs(b.e-e)).slice(0,3).sort((a,b)=>a.e-b.e);
    if(p.length<3) return null;
    const span=p[2].e-p[0].e;
    const margin = upward ? span : span/2;
    if(e<p[0].e-margin || e>p[2].e+margin || Math.min(p[1].e-p[0].e,p[2].e-p[1].e)<span/16) return null;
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
    const {size=128, maxRangeM, atmosphere, band, elevationRad}=options;
    if (size !== 128 || Math.abs(elevationRad) > .02) return null;
    const knots=[], samples=[];
    for(let i=0;i<size;i++) {
        const stride = i<24 ? 1 : i<48 ? 2 : i<80 ? 4 : 6;
        if(i%stride && i!==size-1) continue;
        const slantRangeM=maxRangeM*(i/(size-1))**2;
        const segments=slantRangeM<16000 ? 12 : slantRangeM<52000 ? 24 : slantRangeM<90000 ? 48 : 72;
        const ray=foregroundPath(options,slantRangeM);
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

// Beyond the center ray's first sea hit, the extended foreground path already
// follows the lowest visible chord. That chord is independent of camera tilt.
// Check a short height interval at its midpoint, with the same factor of two
// as the worker. Retain only the two endpoint spectra, never the path objects.
function surfacePair(domain, distance, options, scale) {
    const {band, atmosphere, segments = 96} = options;
    const at = sensorAltitudeM => {
        const elevationRad = cloudMinimumElevation(sensorAltitudeM, distance, domain.radius);
        const {transmission, pathRadiance} = evaluatePhotonPath({sensorAltitudeM, slantRangeM: distance,
            earthRadiusM: domain.radius, elevationRad}, atmosphere, {band, segments});
        return {transmission, pathRadiance};
    };
    const a = at(domain.h - domain.span), b = at(domain.h + domain.span), mid = at(domain.h);
    let error = 0, pathK = 0;
    for (let j = 0; j < BANDS.length; j++) {
        error = Math.max(error, Math.abs(2 * mid.transmission[j] - a.transmission[j] - b.transmission[j]));
        pathK += Math.abs(2 * mid.pathRadiance[j] - a.pathRadiance[j] - b.pathRadiance[j]) / scale;
    }
    if (error > RANGE_TRANSMISSION_TOLERANCE || pathK > RANGE_PATH_TOLERANCE_K) return null;
    domain.transmissionError = Math.max(domain.transmissionError, error);
    domain.pathErrorK = Math.max(domain.pathErrorK, pathK);
    return {a, b};
}

function extendedPlaybackTable(options, history) {
    const {band, atmosphere, size = 128, segments = 96, sensorAltitudeM: h, maxRangeM} = options;
    const radius = options.rayGeometry?.earthRadiusM ?? EARTH_RADIUS_M;
    const limited = path => path.elevationRad === cloudMinimumElevation(h, path.slantRangeM, radius);
    // Only build when at least the outer half of the quadratic lookup benefits.
    if (!options.extendForegroundRange || !h || !Number.isFinite(radius) ||
        !limited(foregroundPath(options, maxRangeM / 4))) return null;
    let domain = history.surface;
    if (!domain || Math.abs(h - domain.h) > domain.span || Math.abs(radius - domain.radius) > RADIUS_REUSE_M) {
        domain = history.surface = {h, radius, span: Math.min(4, h * .02), samples: [],
            transmissionError: 0, pathErrorK: 0};
    }
    const scale = radianceDerivative(300, band).photon, n = BANDS.length;
    const transmission = new Float32Array(size * n), pathRadiance = new Float32Array(size * n);
    const t = .5 + .5 * (h - domain.h) / domain.span;
    let budget = 12, reused = 0; // Spread the extra integrations over several frames.
    for (let i = 0; i < size; i++) {
        const distance = maxRangeM * (i / (size - 1)) ** 2, ray = foregroundPath(options, distance);
        let pair;
        if (distance > domain.h + domain.span && limited(ray)) {
            if (domain.samples[i] === undefined && budget > 0) {
                domain.samples[i] = surfacePair(domain, distance, options, scale);
                budget--;
            }
            pair = domain.samples[i];
        }
        // The boundary moves through the range nodes as the camera pans.
        // Integrate each unrestricted ray at the current angle and height.
        const direct = pair ? null : evaluatePhotonPath(ray, atmosphere, {band, segments});
        if (pair) reused++;
        for (let j = 0; j < n; j++) {
            transmission[i*n+j] = pair ? (1-t)*pair.a.transmission[j] + t*pair.b.transmission[j] : direct.transmission[j];
            pathRadiance[i*n+j] = (pair ? (1-t)*pair.a.pathRadiance[j] + t*pair.b.pathRadiance[j] :
                direct.pathRadiance[j]) / PHOTON_SCALE;
        }
    }
    return {size, maxRangeM, transmission, pathRadiance, validation: {status: "validated", surfaceSamples: reused,
        validation: "surface-limited ranges only, altitude midpoint with factor-two margin",
        transmissionError: domain.transmissionError, pathErrorK: domain.pathErrorK}};
}

// The validated atmosphere worker can still be building after a seek. Choose
// an interim solution on the current physical ray and check it against the
// 96-interval integral at eight ranges. Accepted interpolants never seed later
// interpolation. A changing atmospheric profile drops the entire working set.
export function interactiveRangeTable(options, history = {}, playback = false) {
    const {band,atmosphere,elevationRad,size=128,maxRangeM,rayGeometry,sensorAltitudeM}=options;
    if(options.workerAtmosphere?.sounding || atmosphere.options.profile) return createRangeLUT(options);
    const id=JSON.stringify([band,size,maxRangeM,rayGeometry?.domainKey??rayGeometry?.key,options.extendForegroundRange,options.segments]);
    if(history.id!==id || history.atmosphere!==atmosphere) Object.assign(history,{id,atmosphere,poses:[],surface:null});
    if (playback) {
        const extended = extendedPlaybackTable(options, history);
        if (extended) return extended;
    }
    const checks=[];
    for(let j=1;j<=8;j++) {
        const i=Math.round(j*(size-1)/8),slantRangeM=maxRangeM*(i/(size-1))**2;
        const ray=foregroundPath(options,slantRangeM);
        checks.push([i,evaluatePhotonPath(ray,atmosphere,{band,segments:96})]);
    }
    const scale=radianceDerivative(300,band).photon;
    const interpolated=supportedTable(history.poses,options,playback);
    if(interpolated && checkTable(interpolated,checks,scale)) return interpolated;
    // A short quadrature is often sufficient on a smooth, shallow path.
    const candidate=gradedRangeTable(options);
    const table=candidate && checkTable(candidate,checks,scale) ? candidate : createRangeLUT(options);
    const e=elevationRad, h=sensorAltitudeM, r=rayGeometry?.earthRadiusM??0;
    history.poses= [{table,e,h,r}, ...history.poses.filter(v=>Math.abs(v.e-e)>1e-7)].slice(0,12);
    return table;
}
