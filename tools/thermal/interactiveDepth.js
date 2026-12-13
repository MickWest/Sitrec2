import {createThermalDepthTable} from "./atmosphere.js";

// Sea depth is tabulated in q = sqrt(dip below the current apparent horizon).
// Re-evaluate the shape on the current ray before accepting a scaled table.
export function interactiveSeaDepth(geometry, minimum, previous) {
    const {horizonRad, horizonDistanceM, sensorAltitudeM, earthRadiusM, domainKey} = geometry;
    const span = Math.max(0, horizonRad - minimum);
    const q = Math.sqrt(span);
    if (q > 0 && previous && domainKey != null && domainKey === previous.domainKey &&
        Math.abs(sensorAltitudeM - previous.height) <= .01 && Math.abs(earthRadiusM - previous.radius) <= 10) {
        const table = previous.table, last = table.sampleCount - 1;
        const scale = horizonDistanceM / previous.horizonDistanceM;
        const angleScale = Math.sqrt(Math.abs(horizonRad / table.horizonRad));
        const supported = table.data[4 * last] * angleScale >= q;
        if (supported && Number.isFinite(scale) && Number.isFinite(angleScale)) {
            let valid = true;
            for (let j = 0; j <= 16 && valid; j++) {
                const i = 4 * Math.round(last * j / 16);
                const coordinate = table.data[i] * angleScale;
                const actual = geometry.sea(horizonRad - coordinate * coordinate).apparentDistanceM;
                valid = Math.abs(actual - scale * table.data[i + 1]) <= .015 + 1.5e-6 * actual;
            }
            if (valid) {
                const data = table.data.slice();
                for (let i = 0; i < data.length; i += 4) {
                    data[i] *= angleScale;
                    data[i + 1] *= scale;
                }
                return {table:{...table, data, horizonRad}, domain:previous};
            }
        }
    }
    // A wider angular domain lets the camera pan without rebuilding at each edge.
    const padded = span > 0 ? Math.min(Math.PI / 2 + horizonRad, span * 1.3 + .0003) : 0;
    const table = createThermalDepthTable(geometry, horizonRad - padded);
    return {table, domain:{table, domainKey, radius:earthRadiusM, height:sensorAltitudeM, horizonDistanceM}};
}
