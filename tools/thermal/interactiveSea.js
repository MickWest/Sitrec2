// At the water the emitted and reflected spectrum depends on direction,
// wind, water and incident sky. Only the outgoing path depends on the camera
// position. Cache the former on a fixed angular grid for a moving camera.
// A Gaussian slope distribution has half-turn symmetry, even with swell.
const COSINE_STEPS = 64, AZIMUTH_STEPS = 32;

// Estimated operating range of the interpolation grid. A nearly flat slope
// direction can produce a sharp grazing reflection between angular samples.
// Use the direct quadrature for those seas and for unusually steep swell.
export function smoothSeaSpectrum({xx, xy, yy}) {
    const spread = Math.hypot(xx - yy, 2 * xy);
    return (xx + yy - spread) / 2 >= .002 && (xx + yy + spread) / 2 <= .06;
}

function cubic(x) {
    return [-(x-1)*(x-2)*(x-3)/6, x*(x-2)*(x-3)/2, -x*(x-1)*(x-3)/2, x*(x-1)*(x-2)/6];
}

export function playbackSeaSource(at) {
    // One bounded, lazily populated grid per statistical sea. Its owner is
    // replaced on a change of sky profile, band, wind, swell or temperature.
    let grid;
    return (cosine, azimuth) => {
        grid ??= new Array((COSINE_STEPS + 1) * AZIMUTH_STEPS);
        const x = cosine * COSINE_STEPS, y = azimuth * AZIMUTH_STEPS / Math.PI;
        const left = Math.max(0, Math.min(COSINE_STEPS - 3, Math.floor(x) - 1));
        const bottom = Math.floor(y) - 1;
        const wx = cubic(x - left), wy = cubic(y - bottom);
        let channels, firstReflectance = 0, effectiveReflectance = 0;
        for (let j = 0; j < 4; j++) {
            const row = ((bottom + j) % AZIMUTH_STEPS + AZIMUTH_STEPS) % AZIMUTH_STEPS;
            for (let i = 0; i < 4; i++) {
                const index = row * (COSINE_STEPS + 1) + left + i;
                const source = grid[index] ??= at((left + i) / COSINE_STEPS, row * Math.PI / AZIMUTH_STEPS);
                const weight = wx[i] * wy[j];
                channels ??= new Float64Array(source.channels.length);
                for (let k = 0; k < channels.length; k++) channels[k] += weight * source.channels[k];
                firstReflectance += weight * source.firstReflectance;
                effectiveReflectance += weight * source.effectiveReflectance;
            }
        }
        for (let i = 0; i < channels.length; i++) channels[i] = Math.max(0, channels[i]);
        return {channels, firstReflectance: Math.max(0, Math.min(1, firstReflectance)),
            effectiveReflectance: Math.max(0, Math.min(1, effectiveReflectance))};
    };
}
