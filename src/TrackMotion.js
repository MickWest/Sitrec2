import {Vector3} from "three";

const stillSq = 1e-10;
const kernels = new Map();

// Find the frame on the moving side of a hold, even on a long stopped tail.
// Using the first nonzero chord in an expanding search would progressively
// change the heading as that chord reaches farther back through a turn.
function movingNeighbor(track, f, position, direction) {
    const limit = direction < 0 ? f : track.frames - 1 - f;
    let lo = 0;
    for (let hi = Math.min(1,limit); hi > 0; hi = Math.min(limit,hi*2)) {
        const sample = span => track.p(f + direction*span);
        let p = sample(hi);
        if (p.distanceToSquared(position) > stillSq) {
            while (hi - lo > 1) {
                const mid = Math.floor((hi+lo)/2);
                const candidate = sample(mid);
                if (candidate.distanceToSquared(position) <= stillSq) lo = mid;
                else {hi = mid; p = candidate;}
            }
            return p.sub(position).multiplyScalar(direction);
        }
        if (hi >= limit) break;
        lo = hi;
    }
}

// Keep the arriving direction while parked. A hold at the very beginning
// instead looks along the first moving segment. No playback state is needed.
export function trackTangent(track, frame) {
    const last = track.frames - 1;
    const f = Math.max(0, Math.min(last, frame));
    const position = track.p(f);
    const before = track.p(Math.max(0, f-1)), after = track.p(Math.min(last, f+1));
    if (before.distanceToSquared(position) > stillSq && after.distanceToSquared(position) > stillSq &&
        after.distanceToSquared(before) > stillSq) return after.sub(before);
    return movingNeighbor(track, f, position, -1) ?? movingNeighbor(track, f, position, 1) ?? new Vector3();
}

// Center the quadratic so the constant, linear and quadratic terms are
// orthogonal. Taper the ends to avoid a roll step as noisy samples enter
// or leave the fit. Cache only coefficients, never playback state.
function motionKernel(count) {
    if (kernels.has(count)) return kernels.get(count);
    const mid = (count - 1) / 2;
    let sum = 0, sum2 = 0, sum4 = 0;
    const weights = Array.from({length:count}, (_,i) => {
        const t = i - mid;
        const w = (1 - (t / (mid + 1)) ** 2) ** 3;
        sum += w;
        sum2 += w * t * t;
        sum4 += w * t ** 4;
        return w;
    });
    const mean2 = sum2 / sum;
    const spread = sum4 - sum2 * mean2;
    const kernel = {
        first: weights.map((w,i) => w * (i - mid) / sum2),
        second: weights.map((w,i) => 2 * w * ((i - mid) ** 2 - mean2) / spread),
    };
    kernels.set(count, kernel);
    return kernel;
}

// Evaluate both derivatives at the requested time, including a one-sided
// fit at the ends. Keep the actual path and eye position unchanged. Output
// is in metres per frame and metres per frame squared.
export function trackMotion(track, frame, position, fps) {
    const last = (track?.frames ?? 0)-1;
    if (last < 2) {
        const velocity = last===1 ? track.p(1).sub(track.p(0)) : new Vector3();
        return {velocity,acceleration:new Vector3(),stopped:velocity.lengthSq()<=stillSq};
    }
    const radius = Math.max(2, Math.min(90, Math.round(fps || 30)));
    const count = Math.min(last + 1, 2 * radius + 1);
    const f = Math.max(0, Math.min(frame, last));
    const before = track.p(Math.max(f-1,0)), after = track.p(Math.min(f+1,last));
    if ((f > 0 && before.distanceToSquared(position) <= stillSq) ||
        (f < last && after.distanceToSquared(position) <= stillSq)) {
        return {velocity:new Vector3(), acceleration:new Vector3(), stopped:true};
    }
    const center = (count - 1) / 2;
    // Playback can land between frames. Rounding the window centre used to
    // jump the acceleration (and hence the bank) at every half frame. Blend
    // the two neighbouring fits at f, sampling each source position just once.
    const origin = Math.max(0, Math.min(last - count + 1, f - center));
    const start = Math.floor(origin), fraction = origin - start;
    const offset = f - start - center;
    const {first, second} = motionKernel(count);
    const velocity = new Vector3(), acceleration = new Vector3();
    const samples = fraction ? count + 1 : count;
    for (let i = 0; i < samples; i++) {
        const delta = track.p(start + i).sub(position);
        const a = i < count ? 1 - fraction : 0;
        const b = i > 0 ? fraction : 0;
        const v = a * (first[i] ?? 0) + b * (first[i-1] ?? 0);
        const left = a * (second[i] ?? 0), right = b * (second[i-1] ?? 0);
        velocity.addScaledVector(delta, v + offset * left + (offset-1) * right);
        acceleration.addScaledVector(delta, left + right);
    }
    // A hold at an endpoint can make a one-sided extrapolated derivative
    // point backwards. Never use that to flip the model through 180°.
    const step = after.sub(before);
    const stopped = step.lengthSq() <= stillSq;
    if (stopped || step.dot(velocity) < 0) velocity.copy(step);
    return {velocity,acceleration,stopped};
}
