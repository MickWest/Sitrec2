import {createAtmosphere, createRangeLUT, createThermalRayGeometry, foregroundPath, solvePath} from "../tools/thermal/atmosphere";
import {interactiveRangeTable} from "../tools/thermal/interactiveRange";
import {interactiveSeaDepth} from "../tools/thermal/interactiveDepth";
import {PHOTON_SCALE, radianceDerivative} from "../tools/thermal/radiometry";

const band = {minUm:3, maxUm:5};
const geometry = (h,r=6371000) => Object.assign(createThermalRayGeometry({
    sensorAltitudeM:h,earthRadiusM:r,lift:d=>.13*d*d/(2*r),key:[h,r].join(",")
}),{domainKey:"constant curvature"});

test.each([false, true])("foreground paths stay above sea level past a near sea hit with refraction %s", refracted => {
    const sensorAltitudeM = 17, elevationRad = -.12;
    const rayGeometry = refracted ? geometry(sensorAltitudeM) : null;
    const options = {sensorAltitudeM, elevationRad, rayGeometry, extendForegroundRange: true};
    const near = foregroundPath(options, 75);
    expect(near.elevationRad).toBe(rayGeometry?.rangePath(elevationRad, 75).elevationRad ?? elevationRad);
    expect(solvePath(near).targetAltitudeM).toBeGreaterThan(0);
    for (const distance of [240, 16000, 163000]) {
        const path = solvePath(foregroundPath(options, distance));
        expect(path.slantRangeM).toBe(distance);
        expect(path.minimumAltitudeM).toBeCloseTo(0, 5);
        expect(path.occluded).toBe(false);
    }
});

test("moving near-horizon rays preserve the range transfer at every native lookup knot", () => {
    const atmosphere=createAtmosphere();
    for (const [sensorAltitudeM,elevationRad,maxRangeM,extendForegroundRange] of [
        [21,-.0023,30000], [70,.001,50000], [1800,.02,90000], [17,-.015,200000,true],
    ]) {
        const options={sensorAltitudeM,elevationRad,maxRangeM,band,atmosphere,rayGeometry:geometry(sensorAltitudeM),extendForegroundRange};
        const original=createRangeLUT(options), preview=interactiveRangeTable(options);
        let transmission=0, path=0;
        for(let i=0;i<original.size;i++) {
            let sum=0;
            for(let b=0;b<12;b++) {
                const k=12*i+b;
                transmission=Math.max(transmission,Math.abs(original.transmission[k]-preview.transmission[k]));
                sum+=Math.abs(original.pathRadiance[k]-preview.pathRadiance[k]);
            }
            path=Math.max(path,sum*PHOTON_SCALE/radianceDerivative(300,band).photon);
        }
        expect(transmission).toBeLessThan(1e-4);
        expect(path).toBeLessThan(.001);
    }
});

test("moving sea-depth lookup retains the current apparent horizon and centimetre-scale depths", () => {
    const first=geometry(21), initial=interactiveSeaDepth(first,first.horizonRad-.004);
    const moved=geometry(21.00013,6371000.25);
    const sample=interactiveSeaDepth(moved,moved.horizonRad-.0041,initial.domain);
    expect(sample.domain).toBe(initial.domain);
    expect(sample.table.horizonRad).toBe(moved.horizonRad);
    const data=sample.table.data;
    for(let i=4;i<data.length;i+=4) {
        const q=(data[i-4]+data[i])/2;
        const actual=moved.sea(moved.horizonRad-q*q).apparentDistanceM;
        expect(Math.abs(actual-(data[i-3]+data[i+1])/2)).toBeLessThan(.03+4e-6*actual);
    }
    const changed=geometry(23);
    expect(interactiveSeaDepth(changed,changed.horizonRad-.004,initial.domain).domain).not.toBe(initial.domain);
});
