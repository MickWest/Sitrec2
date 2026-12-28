/**
 * Forward ray parameters for |t d - m| = radius, where m = center - origin.
 * Translate before multiplying so centimetre steps survive ECEF coordinates.
 * Direction need not be normalized. Both parameters are set even for a single
 * forward hit. On a miss both describe the closest point on the forward ray.
 */
export function raySphereRoots(mx, my, mz, dx, dy, dz, radius, out, tolerance = 0) {
    out.count = 0;
    out.near = out.far = 0;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (!(d2 > 0) || !(radius >= 0)) return false;
    const t = (mx * dx + my * dy + mz * dz) / d2;
    if (!Number.isFinite(t)) return false;
    out.near = out.far = Math.max(0, t);
    const x = mx - t * dx, y = my - t * dy, z = mz - t * dz;
    const perp2 = x * x + y * y + z * z;
    // Allow for roundoff in the projection, including a zero-radius sphere.
    const eps = tolerance + 8 * Number.EPSILON * (Math.abs(mx) + Math.abs(my) + Math.abs(mz) + radius);
    if (perp2 > (radius + eps) ** 2) return false;
    const halfChord = Math.sqrt(Math.max(0, radius * radius - perp2) / d2);
    const near = t - halfChord, far = t + halfChord;
    if (far < 0 || !Number.isFinite(far)) return false;
    out.far = far;
    out.near = near < 0 ? far : near;
    out.count = out.near === far ? 1 : 2;
    return true;
}

// Centered ellipsoid with semi-axes (a, a, b). Scale both vectors so the
// resulting sphere intersection parameters apply directly to the original ray.
export function rayEllipsoidRoots(origin, direction, a, b, out) {
    const scale = a / b;
    return raySphereRoots(-origin.x, -origin.y, -origin.z * scale,
        direction.x, direction.y, direction.z * scale, a, out);
}
