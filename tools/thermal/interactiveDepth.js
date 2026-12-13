import {createThermalDepthTable} from "./atmosphere.js";

// The apparent sea is already available as a function of horizontal distance.
// Build the inverse lookup by walking that curve from the limb towards us.
// Only the near endpoint needs a root solve. Subdivision checks the same
// quantity the shader interpolates, slant distance against sqrt(angular dip).
export function projectedSeaDepth(geometry, minimum) {
    const {horizonRad, horizonDistanceM, apparentSurface} = geometry;
    if (!apparentSurface || minimum >= horizonRad || !(geometry.sensorAltitudeM > 0))
        return createThermalDepthTable(geometry, minimum);
    const at = d => {
        const [, z] = apparentSurface(d);
        return {d, q: Math.sqrt(Math.max(0, horizonRad - Math.atan2(z, d))), distance: Math.hypot(d, z)};
    };
    const first = at(horizonDistanceM), last = at(geometry.sea(minimum).physical[0]);
    const values = [0, first.distance, 0, 0];
    let maxErrorM = 0;
    function interval(a, b, mid, depth) {
        if (!(b.q > a.q) || depth > 30 || values.length >= 4096 * 4) return false;
        const left = at((a.d + mid.d) / 2), right = at((mid.d + b.d) / 2);
        const slope = (b.distance - a.distance) / (b.q - a.q);
        const residual = point => Math.abs(point.distance - (a.distance + (point.q - a.q) * slope));
        const error = Math.max(residual(left), residual(mid), residual(right));
        if (error > .008 + 1.6e-6 * Math.min(a.distance, b.distance))
            return interval(a, mid, left, depth + 1) && interval(mid, b, right, depth + 1);
        maxErrorM = Math.max(maxErrorM, error);
        values.push(b.q, b.distance, 0, 0);
        return true;
    }
    if (!interval(first, last, at((first.d + last.d) / 2), 0))
        return createThermalDepthTable(geometry, minimum);
    return {data: new Float32Array(values), sampleCount: values.length / 4, horizonRad, maxErrorM};
}

// Sea depth is tabulated in q = sqrt(dip below the current apparent horizon).
// Re-evaluate the shape on the current ray before accepting a scaled table.
export function interactiveSeaDepth(geometry, minimum, previous) {
    const {horizonRad, horizonDistanceM, sensorAltitudeM, earthRadiusM, domainKey} = geometry;
    const span = Math.max(0, horizonRad - minimum);
    const q = Math.sqrt(span);
    if (q > 0 && previous && !previous.table.depthSteps && domainKey != null && domainKey === previous.domainKey &&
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
