// Image pixels represent cell centers. The expanded GeoTIFF requests place
// samples on the tile edges. Untagged grids retain the original i/N convention.
export function elevationGridScale(size, registration) {
    return registration === "posts" ? size - 1 : size;
}

export function elevationGridFraction(index, size, registration) {
    const scale = elevationGridScale(size, registration);
    return scale ? (index + (registration === "area" ? 0.5 : 0)) / scale : 0;
}

function gridIndex(fraction, size, registration) {
    const index = fraction * elevationGridScale(size, registration) - (registration === "area" ? 0.5 : 0);
    // Hold the outer sample through the half pixel beyond a PNG's first/last center.
    return Math.max(0, Math.min(size - 1, index));
}

// The same bilinear surface used by terrain queries and height-grid simulations.
// x/y are fractional tile coordinates (0..1), not pixel coordinates.
export function sampleElevationTile(tile, x, y, rejectNoData = false) {
    if (!tile?.elevation || tile.elevationLoadFailed) return null;
    const width = tile.shape?.[0] ?? Math.sqrt(tile.elevation.length);
    const height = tile.shape?.[1] ?? width;
    const px = gridIndex(x, width, tile.elevationRegistration);
    const py = gridIndex(y, height, tile.elevationRegistration);
    const x0 = Math.floor(px), y0 = Math.floor(py);
    const x1 = Math.ceil(px), y1 = Math.ceil(py);
    const a = y0 * width + x0, b = y0 * width + x1;
    const c = y1 * width + x0, d = y1 * width + x1;
    if (rejectNoData && tile.elevationNoData &&
        (tile.elevationNoData[a] || tile.elevationNoData[b] || tile.elevationNoData[c] || tile.elevationNoData[d])) return null;
    const values = tile.elevation;
    const top = values[a] + (values[b] - values[a]) * (px - x0);
    const bottom = values[c] + (values[d] - values[c]) * (px - x0);
    const result = top + (bottom - top) * (py - y0);
    return rejectNoData && !Number.isFinite(result) ? null : result;
}
