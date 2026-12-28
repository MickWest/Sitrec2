// Constant velocity places B at (1-u)A + uC. Project perpendicular to
// B's ray to eliminate its unknown depth and solve for C's depth. Both
// depths are affine functions of the start range, even with camera motion.
export function perspectiveModel(losNode) {
    const [a, b, c] = losNode.keyframes ?? [];
    if (losNode.curveType !== "Perspective" || !c || !(a.frame < b.frame && b.frame < c.frame)) return null;

    // Evaluate the placed marks themselves, including fractional keyframes.
    const sample = k => losNode.getValueFrame ? losNode.getValueFrame(k.frame) : losNode.v(k.frame);
    const A = sample(a), B = sample(b), C = sample(c);
    if (A.unobserved || B.unobserved || C.unobserved) return null;
    const perp = C.heading.clone().cross(B.heading);
    if (perp.lengthSq() < 1e-14) return null; // Parallel rays leave C undetermined.

    const u = (b.frame - a.frame) / (c.frame - a.frame);
    const base = A.position.clone().sub(B.position).multiplyScalar(1 - u)
        .addScaledVector(C.position.clone().sub(B.position), u);
    const slope = A.heading.clone().multiplyScalar(1 - u);
    const depthC = v => -v.clone().cross(B.heading).dot(perp) / (u * perp.lengthSq());
    const c0 = depthC(base), dc = depthC(slope);
    const toB0 = base.addScaledVector(C.heading, u * c0);
    const toBRate = slope.addScaledVector(C.heading, u * dc);
    const b0 = toB0.dot(B.heading), db = toBRate.dot(B.heading);

    // Intersect the three strict positive-depth constraints. A moving
    // observer can give either a lower or an upper bound on the start range.
    let min = 0, max = Infinity;
    for (const [offset, rate] of [[b0, db], [c0, dc]]) {
        if (!Number.isFinite(offset) || !Number.isFinite(rate)) return null;
        if (rate > 0) min = Math.max(min, -offset / rate);
        else if (rate < 0) max = Math.min(max, -offset / rate);
        else if (offset <= 0) return null;
    }
    if (min >= max) return null;

    // Compute travel in camera-relative coordinates. Subtracting two ECEF
    // endpoints can round a small nonzero motion to zero and create a false
    // minimum at a submillimetre start range for a fixed camera.
    const travelBase = C.position.clone().sub(A.position).addScaledVector(C.heading, c0);
    const travelRate = C.heading.clone().multiplyScalar(dc).sub(A.heading);
    function solve(startDist) {
        if (!(startDist > min && startDist < max)) return null;
        const rangeB = b0 + db * startDist, rangeC = c0 + dc * startDist;
        if (!(rangeC > 0 && rangeB > 0 && Number.isFinite(rangeC) && Number.isFinite(rangeB))) return null;
        const pointA = A.position.clone().addScaledVector(A.heading, startDist);
        const pointC = C.position.clone().addScaledVector(C.heading, rangeC);
        const travel = travelBase.clone().addScaledVector(travelRate, startDist);
        const miss = toB0.clone().addScaledVector(toBRate, startDist).addScaledVector(B.heading, -rangeB).length();
        return {pointA, pointC, travel, missRadians: Math.atan2(miss, rangeB)};
    }

    function startRangeForMeasurement({frame, range, cameraPosition}) {
        if (frame === c.frame) {
            const start = (range - c0) / dc;
            return solve(start) ? start : null;
        }

        // A middle or later mark may miss its ray. Match the actual slant
        // range by intersecting the line of possible positions with a sphere
        // centred on the camera at the exact measurement time.
        const t = (frame - a.frame) / (c.frame - a.frame);
        const offset = A.position.clone().sub(cameraPosition).multiplyScalar(1 - t)
            .addScaledVector(C.position.clone().sub(cameraPosition), t).addScaledVector(C.heading, t * c0);
        const rate = A.heading.clone().multiplyScalar(1 - t).addScaledVector(C.heading, t * dc);
        const rateSq = rate.lengthSq();
        if (!(rateSq > 0)) return null;
        const closest = -offset.dot(rate) / rateSq;
        const missSq = offset.addScaledVector(rate, closest).lengthSq();
        if (missSq > range * range) return null;
        const halfChord = Math.sqrt((range * range - missSq) / rateSq);
        const roots = halfChord === 0 ? [closest] : [closest - halfChord, closest + halfChord];
        const possible = roots.filter(solve);
        return possible.length === 1 ? possible[0] : null;
    }

    return {min, max, solve, startRangeForMeasurement};
}
