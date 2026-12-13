import {Vector3} from "three";

// Smooth the recorded fixes on their own clock before interpolating them.
// Fit the smallest position adjustments that reduce changes in acceleration.
// A straight line or a quadratic in time has zero penalty, even for uneven
// recording intervals. The ends of each run and explicit holds stay fixed.
//
// The penalty is the integral of squared jerk, scaled by (period/2π)^6.
// On a densely sampled sinusoid the response is 1/(1+(frequency*period)^6).
// "period" is an approximate half-amplitude period, not a frame count.
// Optional ground speeds must use metres per unit of "times". Fit position
// first. The second pass uses the smoothed direction, so noise in a short
// chord or a rounded course does not turn speed corrections into bank spikes.
export function filterTrackJitter(points, times, period, groundSpeeds, upAt) {
    if (!(period > 0) || !Number.isFinite(period) || points.length < 4) return points;
    const result = points.slice();
    for (let start = 0, end = 1; end <= points.length; end++) {
        const gap = times[end] - times[end - 1];
        if (end < points.length && gap > 0 && gap <= period && !points[end].equals(points[end - 1])) continue;
        if (end - start >= 4) {
            fitRun(points, times, period, start, end, result);
            if (groundSpeeds) fitRun(result, times, period, start, end, result, groundSpeeds, upAt);
        }
        start = end;
    }
    return result;
}

function fitRun(points, times, period, start, end, result, groundSpeeds, upAt) {
    // Solve for the correction in local metres. Only the interior fixes
    // are unknown. Weight each by the time it represents.
    const first = start + 1, n = end - start - 2;
    const upper = new Float64Array(4 * n);
    const rhs = Array.from({length:n}, (_,i) => {
        upper[4*i] = Math.sqrt((times[first+i+1] - times[first+i-1])/2);
        return new Vector3();
    });
    const row = new Float64Array(4);
    const strength = period / (2 * Math.PI);
    const error = new Vector3(), delta = new Vector3(), temp = new Vector3();
    for (let k = start; k + 1 < end; k++) {
        if (groundSpeeds) {
            const a = groundSpeeds[k], b = groundSpeeds[k+1];
            if (a > 0 && b > 0 && Number.isFinite(a+b)) {
                const dt = times[k+1] - times[k];
                const distance = (a+b) * dt / 2;
                const up = upAt(temp.lerpVectors(points[k], points[k+1], .5));
                error.subVectors(points[k+1], points[k]).projectOnPlane(up);
                const length = error.length();
                // Ignore stops, grossly inconsistent speeds and long turns
                // where a straight chord poorly represents distance travelled.
                if (length > 0 && Math.abs(distance - length) < length * .5) {
                    // Compare the velocity residual accumulated over one
                    // smoothing period to position errors, weighted by dt.
                    const scale = period / Math.sqrt(dt);
                    error.multiplyScalar(scale * (distance - length) / length);
                    row[0] = -scale;
                    row[1] = scale;
                    row[2] = row[3] = 0;
                    addRow(k);
                }
            }
        }
        if (k + 3 >= end) continue;
        // Four successive fixes define a third divided difference.
        const weight = Math.sqrt((times[k+3] - times[k])/3);
        error.set(0,0,0);
        for (let i = 0; i < 4; i++) {
            let coefficient = 6 * weight;
            for (let j = 0; j < 4; j++) {
                if (i !== j) coefficient *= strength / (times[k+i] - times[k+j]);
            }
            row[i] = coefficient;
            // The first fit already minimizes the original quadratic cost.
            // Its gradient is zero there. Only penalize the *change* in jerk
            // on the second pass, or it would smooth the path twice.
            if (!groundSpeeds) error.addScaledVector(delta.subVectors(points[k], points[k+i]), coefficient);
        }
        addRow(k);
    }

    function addRow(k) {
        // Insert the penalty row into the triangular system using Givens
        // rotations. Work stays linear in the number of fixes. Forming the
        // normal equations here loses precision on high-rate tracks.
        const lo = Math.max(0, first-k), hi = Math.min(4, first+n-k);
        for (let i = lo; i < hi; i++) {
            const index = k + i - first;
            const diag = upper[4*index], norm = Math.hypot(diag, row[i]);
            const c = diag/norm, s = row[i]/norm;
            upper[4*index] = norm;
            for (let j = i+1; j < hi; j++) {
                const slot = 4*index + j-i, original = upper[slot];
                upper[slot] = c*original + s*row[j];
                row[j] = c*row[j] - s*original;
            }
            temp.copy(rhs[index]);
            rhs[index].multiplyScalar(c).addScaledVector(error,s);
            error.multiplyScalar(c).addScaledVector(temp,-s);
        }
    }

    for (let i = n-1; i >= 0; i--) {
        for (let j = 1; j <= 3 && i+j < n; j++) {
            rhs[i].addScaledVector(rhs[i+j], -upper[4*i+j]);
        }
        rhs[i].divideScalar(upper[4*i]);
        if (!Number.isFinite(rhs[i].lengthSq())) return;
    }
    for (let i = 0; i < n; i++) result[first+i] = rhs[i].add(points[first+i]);
}
