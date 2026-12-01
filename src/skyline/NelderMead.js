// Nelder-Mead: a minimiser that needs only the VALUE of a function, never its slope.
//
// It keeps a "simplex": n + 1 points for n unknowns (a triangle for two unknowns, a tetrahedron
// for three). Each step it takes the worst point and tries to move it through the middle of the
// others, where the function is lower. If that works well it goes further (expand); if it does
// not it comes back (contract); if nothing helps it pulls every point toward the best one
// (shrink). The simplex creeps downhill and closes round a minimum.
//
// It suits the skyline match because that cost is not smooth. A ridge appears from behind a
// nearer one as the camera moves, and the robust loss switches samples off and on, so a slope
// computed by small differences is noise. Nelder-Mead does not ask for one.
//
// It finds a LOCAL minimum, the bottom of the hollow it starts in. The caller is responsible for
// a start in the right hollow, which is what the coarse search is for.
//
// Pure module.

/**
 * @param {function} f       (Float64Array x) => number. Must not keep x.
 * @param {number[]} start   starting point
 * @param {number[]} step    first size of the simplex along each unknown; also the scale that
 *                           the stopping test is judged in. A zero step fixes that unknown.
 * @param {object}   [options]
 * @param {number}   [options.maxEvaluations]
 * @param {number}   [options.tolerance]  stop when the simplex is smaller than this, in `step` units
 * @param {number}   [options.valueTolerance] and the values at its points differ by less than this
 * @returns {{x: number[], value: number, evaluations: number, converged: boolean}}
 */
export function nelderMead(f, start, step, options = {}) {
    const maxEvaluations = options.maxEvaluations ?? 400;
    const tolerance = options.tolerance ?? 1e-3;
    const valueTolerance = options.valueTolerance ?? 1e-9;

    // Only the unknowns with a non-zero step are searched.
    const free = [];
    for (let i = 0; i < start.length; i++) if (step[i] !== 0) free.push(i);
    const n = free.length;
    const full = Float64Array.from(start);
    let evaluations = 0;
    const evaluate = (p) => {
        for (let k = 0; k < n; k++) full[free[k]] = p[k];
        evaluations++;
        const v = f(full);
        return v === v ? v : Infinity;      // NaN counts as the worst possible
    };
    if (n === 0) return {x: [...start], value: evaluate([]), evaluations, converged: true};

    const points = [], values = [];
    const origin = free.map((i) => start[i]);
    points.push(origin); values.push(evaluate(origin));
    for (let k = 0; k < n; k++) {
        const p = origin.slice();
        p[k] += step[free[k]];
        points.push(p); values.push(evaluate(p));
    }

    const order = Array.from({length: n + 1}, (_, i) => i);
    const centroid = new Array(n), reflected = new Array(n), other = new Array(n);
    let converged = false;

    while (evaluations < maxEvaluations) {
        order.sort((a, b) => values[a] - values[b]);
        const best = order[0], worst = order[n], second = order[n - 1];

        // Stop when the simplex is small and flat.
        let size = 0;
        for (let k = 0; k < n; k++) {
            let lo = Infinity, hi = -Infinity;
            for (let j = 0; j <= n; j++) {
                if (points[j][k] < lo) lo = points[j][k];
                if (points[j][k] > hi) hi = points[j][k];
            }
            size = Math.max(size, (hi - lo) / Math.abs(step[free[k]]));
        }
        if (size < tolerance && Math.abs(values[worst] - values[best]) < valueTolerance + 1e-6 * Math.abs(values[best])) {
            converged = true;
            break;
        }

        // The middle of every point but the worst.
        centroid.fill(0);
        for (let j = 0; j <= n; j++) {
            if (j === worst) continue;
            for (let k = 0; k < n; k++) centroid[k] += points[j][k] / n;
        }

        // Reflect the worst point through that middle.
        for (let k = 0; k < n; k++) reflected[k] = 2 * centroid[k] - points[worst][k];
        const fr = evaluate(reflected);

        if (fr < values[best]) {
            // Better than anything so far: try going twice as far.
            for (let k = 0; k < n; k++) other[k] = 3 * centroid[k] - 2 * points[worst][k];
            const fe = evaluate(other);
            if (fe < fr) { points[worst] = other.slice(); values[worst] = fe; }
            else { points[worst] = reflected.slice(); values[worst] = fr; }
        } else if (fr < values[second]) {
            points[worst] = reflected.slice(); values[worst] = fr;
        } else {
            // No real gain. Come half way back, on whichever side is better.
            const outside = fr < values[worst];
            for (let k = 0; k < n; k++) {
                other[k] = outside
                    ? 0.5 * (centroid[k] + reflected[k])
                    : 0.5 * (centroid[k] + points[worst][k]);
            }
            const fc = evaluate(other);
            if (fc < (outside ? fr : values[worst])) {
                points[worst] = other.slice(); values[worst] = fc;
            } else {
                // Nothing helped: pull every point half way to the best one.
                for (let j = 0; j <= n; j++) {
                    if (j === best) continue;
                    for (let k = 0; k < n; k++) points[j][k] = 0.5 * (points[j][k] + points[best][k]);
                    values[j] = evaluate(points[j]);
                }
            }
        }
    }

    let best = 0;
    for (let j = 1; j <= n; j++) if (values[j] < values[best]) best = j;
    const x = [...start];
    for (let k = 0; k < n; k++) x[free[k]] = points[best][k];
    return {x, value: values[best], evaluations, converged};
}
