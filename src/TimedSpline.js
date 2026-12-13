import {Vector3} from "three";

// Interpolate positions at their measured times. Matching first and second
// derivatives in seconds (or frames) keeps speed and turn rate continuous even
// when adjacent time intervals differ. Like CatmullRomCurve3, t runs 0..1
// across equal *segments* so the editor can keep its existing frame mapping.
export class TimedSpline {
    constructor(points, times) {
        this.points = points;
        this.times = times;
        this.acceleration = points.map(() => new Vector3());
        this.valid = times.length === points.length && times.every((time, i) =>
            Number.isFinite(time) && (!i || time > times[i - 1]));
        if (!this.valid) return;

        // Equal consecutive samples are an explicit hold. Solve each moving
        // run separately with zero endpoint velocity against the hold.
        for (let start = 0; start < points.length - 1;) {
            let end = start;
            while (end + 1 < points.length && !points[end].equals(points[end + 1])) end++;
            if (end > start) this.solve(start, end);
            start = end + 1;
        }
        this.limitOvershoot();
    }

    // A long recording gap between two nearby fixes can send the fitted
    // curve far beyond both, then backwards. Bound the two cubic Bezier
    // handles to one chord each and prevent them pointing backwards. Apply
    // the same velocity change on BOTH sides of a knot so the join keeps
    // continuous velocity. Ordinary turns keep the original C2 solution.
    limitOvershoot() {
        const {points, times} = this;
        const chord = new Vector3(), velocity = new Vector3();
        for (let i = 0; i < points.length; i++) {
            this.velocityAt(i, velocity);
            const speed = velocity.length();
            if (!speed) continue;
            let scale = 1;
            for (let j = Math.max(0, i - 1); j <= Math.min(i, points.length - 2); j++) {
                chord.subVectors(points[j + 1], points[j]);
                const length = chord.length();
                if (velocity.dot(chord) < -1e-10 * length * speed) scale = 0;
                scale = Math.min(scale, 3 * length / ((times[j + 1] - times[j]) * speed));
            }
            if (scale < 1) {
                this.corrections ??= new Map();
                this.corrections.set(i, velocity.clone().multiplyScalar(scale - 1));
            }
        }
    }

    solve(first, last) {
        const {points, times, acceleration} = this;
        if (first === 0 && last === 1 && points.length === 2) return;
        // Tridiagonal cubic spline system, solved in place. Use equal
        // acceleration at the outer two knots (parabolic ends) to avoid
        // forcing the aircraft to fly straight at either end of a turn.
        const upper = new Float64Array(last - first + 1);
        const velocity = new Vector3();
        const prev = new Vector3();
        for (let i = first; i <= last; i++) {
            const h0 = i > first ? times[i] - times[i - 1] : 0;
            const h1 = i < last ? times[i + 1] - times[i] : 0;
            const row = acceleration[i];
            let a = h0, b = 2 * (h0 + h1), c = h1;
            if (i === 0) {
                b = 1;
                c = -1;
            } else if (i === points.length - 1) {
                a = -1;
                b = 1;
            } else {
                if (h1) row.copy(velocity.subVectors(points[i + 1], points[i])).multiplyScalar(6 / h1);
                if (h0) row.addScaledVector(prev.subVectors(points[i], points[i - 1]), -6 / h0);
            }
            if (i > first) {
                b -= a * upper[i - first - 1];
                row.addScaledVector(acceleration[i - 1], -a);
            }
            upper[i - first] = c / b;
            row.multiplyScalar(1 / b);
        }
        for (let i = last - 1; i >= first; i--) {
            acceleration[i].addScaledVector(acceleration[i + 1], -upper[i - first]);
        }
    }

    getPoint(t, out = new Vector3()) {
        const {points, times, acceleration} = this;
        const last = points.length - 1;
        if (last < 0) return out.set(0, 0, 0);
        if (t <= 0 || !last) return out.copy(points[0]);
        if (t >= 1) return out.copy(points[last]);
        const i = Math.floor(t * last);
        const u = t * last - i;
        if (!u || points[i].equals(points[i + 1])) return out.copy(points[i]);
        out.lerpVectors(points[i], points[i + 1], u);
        if (!this.valid) return out;
        const h = times[i + 1] - times[i];
        const k = -u * (1 - u) * h * h / 6;
        out.addScaledVector(acceleration[i], k * (2 - u))
            .addScaledVector(acceleration[i + 1], k * (1 + u));
        // Hermite velocity terms vanish at both fixes.
        if (this.corrections) {
            const a = this.corrections.get(i), b = this.corrections.get(i + 1);
            if (a) out.addScaledVector(a, h * u * (1 - u) ** 2);
            if (b) out.addScaledVector(b, -h * u * u * (1 - u));
        }
        return out;
    }

    // Endpoint velocity in position units per time unit, also used for the
    // editor handles and for straight extrapolation beyond the input range.
    velocityAt(index, out = new Vector3()) {
        const {points, times, acceleration} = this;
        if (!this.valid || points.length < 2) return out.set(0, 0, 0);
        const i = Math.min(index, points.length - 2);
        if (points[i].equals(points[i + 1])) return out.set(0, 0, 0);
        const h = times[i + 1] - times[i];
        const end = index > i;
        out.subVectors(points[i + 1], points[i]).multiplyScalar(1 / h)
            .addScaledVector(acceleration[i], (end ? 1 : -2) * h / 6)
            .addScaledVector(acceleration[i + 1], (end ? 2 : -1) * h / 6);
        const correction = this.corrections?.get(index);
        return correction ? out.add(correction) : out;
    }
}

// Build one monotonic distance map per edit. Place a sample exactly on every
// knot, including sharp corners and the two ends of any stationary interval.
export function constantSpeedPositions(editor, frames) {
    const segments = Math.max(1, editor.frameNumbers.length - 1);
    const steps = segments * Math.max(8, Math.ceil(1000 / segments));
    const lengths = new Float64Array(steps + 1);
    const previous = new Vector3(), current = new Vector3();
    editor.getPoint(0, previous);
    for (let i = 1; i <= steps; i++) {
        editor.getPoint(i / steps, current);
        lengths[i] = lengths[i - 1] + previous.distanceTo(current);
        previous.copy(current);
    }
    let i = 1;
    return Array.from({length: frames}, (_, frame) => {
        const distance = frame / Math.max(1, frames - 1) * lengths[steps];
        while (i < steps && lengths[i] < distance) i++;
        const span = lengths[i] - lengths[i - 1];
        const u = span > 0 ? (distance - lengths[i - 1]) / span : 0;
        const t = frame === 0 ? 0 : frame === frames - 1 ? 1 : (i - 1 + u) / steps;
        const point = new Vector3();
        editor.getPoint(t, point);
        return point;
    });
}
