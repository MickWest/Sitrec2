// The raster plugin consumes XYZ Web Mercator imagery and Terrarium heights.
// Other projections and procedural maps keep their own loading path.
function xyz(source) {
    if (typeof source?.mapURL !== "function" || source.mapping && source.mapping !== 3857
        || source.mapURL.length > 3 || source.minZoom > 0 || source.zOffset) return;
    let url;
    try {
        url = source.xyzTemplate ?? source.mapURL("{z}", "{x}", "{y}");
    } catch {
        // Some providers require a projection or a numeric tile index.
        return;
    }
    if (typeof url === "string" && ["{z}", "{x}", "{y}"].every(key => url.includes(key))) return url;
}

export function rasterSources(ui, id) {
    const terrarium = ["AWS_Terrarium", "Local"].includes(ui.elevationType)
        || ui.elevationType?.startsWith("CustomElevation_");
    if (!ui.dynamic || !terrarium) return;
    const imagery = ui.mapSources[id], elevation = ui.elevationSources[ui.elevationType];
    const imageURL = xyz(imagery), heightURL = xyz(elevation);
    if (imageURL && heightURL && !heightURL.includes(".pngraw")) {
        return {imageURL, heightURL, imagery, elevation};
    }
}

// Preserve close-up sampling while giving distant relief a finer target.
export function rasterErrorScale(distance) {
    return 1 + Math.min(1, Math.max(0, (distance - 10000) / 15000));
}

export function sampleHeight({data, width, height}, u, v) {
    const x = Math.max(0, Math.min(width - 1, u * width - 0.5));
    const y = Math.max(0, Math.min(height - 1, v * height - 0.5));
    const i = Math.floor(x), j = Math.floor(y);
    const k = Math.min(i + 1, width - 1), l = Math.min(j + 1, height - 1);
    const fx = x - i, fy = y - j;
    return (1 - fy) * ((1 - fx) * data[j * width + i] + fx * data[j * width + k])
        + fy * ((1 - fx) * data[l * width + i] + fx * data[l * width + k]);
}

// In ellipsoid-scaled space Earth is a unit sphere. Its shadow from the eye
// is the intersection of a tangent cone and the half-space beyond the horizon
// plane. Both are convex, so testing every corner bounds the entire tile.
// Leave room for unmeasured peaks in finer children and shader displacement.
export function rasterHorizon(eye, radii, paddingMeters) {
    const a = radii.x, b = radii.z;
    const x = eye.x / a, y = eye.y / a, z = eye.z / b;
    const d2 = x * x + y * y + z * z;
    const h = d2 - 1;
    if (h <= 0 || !Number.isFinite(paddingMeters)) return null;
    // d2 also bounds the plane normal length sqrt(d2) outside the globe.
    const margin = d2 * paddingMeters / Math.min(a, b);
    return points => {
        if (!points?.length) return false;
        for (const p of points) {
            const dx = x - p.x / a, dy = y - p.y / a, dz = z - p.z / b;
            const dot = dx * x + dy * y + dz * z;
            if (dot <= h + margin) return false;
            const crossSq = d2 * (dx * dx + dy * dy + dz * dz) - dot * dot;
            // Signed distance inside the cone = (dot - sqrt(h) * |cross|) / d2.
            if ((dot - margin) ** 2 <= h * crossSq) return false;
        }
        return true;
    };
}
