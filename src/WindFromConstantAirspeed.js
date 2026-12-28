// Estimate a single constant base wind vector that best explains a camera
// track's ground-velocity variation under the assumption that the camera
// is flying at approximately constant true airspeed.
//
// Geometry: in a horizontal local-ENU frame, ground velocity = air velocity
// + wind velocity. If |air velocity| is constant, the ground-velocity points
// trace a circle of that radius centered on the wind vector. We find the
// wind vector that minimizes the standard deviation of |groundV - windV|
// across all sampled frames.
//
// Two-pass approach:
//   1. Seed: wind FROM = opposite of camera heading at maximum ground speed
//            (tailwind heading flipped 180°), magnitude = (max-min)/2 of the
//            ground-speed range.
//   2. Refine: small genetic algorithm in (fromDeg, knots) space.

import {getLocalEastVector, getLocalNorthVector, getLocalUpVector} from "./SphericalMath";
import {Sit} from "./Globals";
import {degrees, knotsFromMetersPerSecond, radians} from "./utils";
import {mulberry32} from "./DifferentialEvolution";

// Build per-frame ground-velocity samples projected onto a single local-ENU
// frame fixed at the track centroid. For short tracks (a few km, a few
// minutes) the local frame doesn't rotate appreciably, so a single reference
// frame is accurate enough and keeps the inner loops cheap.
function sampleGroundVelocities(track, startFrame, endFrame, frameStep) {
    const fps = (track.fps ?? Sit.fps ?? 30) / (Sit.simSpeed ?? 1);

    let centerPos = track.p(Math.floor((startFrame + endFrame) / 2));
    const up = getLocalUpVector(centerPos);
    const north = getLocalNorthVector(centerPos);
    const east = getLocalEastVector(centerPos);

    const samples = [];
    for (let f = startFrame; f < endFrame; f += frameStep) {
        const p0 = track.p(f);
        const p1 = track.p(f + 1);
        const v = p1.clone().sub(p0).multiplyScalar(fps); // m/s in ECEF
        // Project to horizontal at the reference frame
        v.sub(up.clone().multiplyScalar(v.dot(up)));
        samples.push({
            e: v.dot(east),
            n: v.dot(north),
            speed: Math.hypot(v.dot(east), v.dot(north)),
        });
    }
    return samples;
}

// Equal airspeeds constrain the circle center only along differences of
// ground velocities. If those differences lie on a line, a whole family of
// winds has the same fit. Measure spread along both principal axes in m/s.
function hasVelocitySpread(samples) {
    let east = 0, north = 0;
    for (const {e, n} of samples) {
        east += e;
        north += n;
    }
    east /= samples.length;
    north /= samples.length;
    let ee = 0, en = 0, nn = 0;
    for (const {e, n} of samples) {
        ee += (e - east) ** 2;
        en += (e - east) * (n - north);
        nn += (n - north) ** 2;
    }
    const major = (ee + nn + Math.hypot(ee - nn, 2 * en)) / 2;
    if (!(major > 0)) return false;
    const minor = (ee * nn - en * en) / major;
    // Practical guard against a nearly straight track or tiny jitter.
    // Require 0.05 m/s RMS and 1% of the major-axis spread on the weak
    // axis. This is a geometry check, not an estimate of wind uncertainty.
    return minor >= Math.max(samples.length * 0.05 ** 2, major * 0.01 ** 2);
}

// Standard deviation of |groundV - windV| across all samples — lower is
// flatter (closer to constant airspeed).
function airspeedStdDev(samples, fromDeg, speedMs) {
    // Compass "from" → wind vector in ENU. Wind blows TO bearing (from+180),
    // so the east/north components carry a negative sign relative to the
    // FROM angle. Matches CNodeWind.getValueFrame, which rotates +north by
    // (180-from) around +up under right-hand rule (CCW from above).
    const fromRad = radians(fromDeg);
    const we = -Math.sin(fromRad) * speedMs;
    const wn = -Math.cos(fromRad) * speedMs;

    let sum = 0;
    let sumSq = 0;
    for (const s of samples) {
        const de = s.e - we;
        const dn = s.n - wn;
        const a = Math.hypot(de, dn);
        sum += a;
        sumSq += a * a;
    }
    const n = samples.length;
    const mean = sum / n;
    const variance = Math.max(0, sumSq / n - mean * mean);
    return Math.sqrt(variance);
}

// Take the shorter circular path when blending two compass bearings.
function circularBlend(a, b, t) {
    let diff = b - a;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;
    let r = a + diff * t;
    r = ((r % 360) + 360) % 360;
    return r;
}

function tournament(pop, rng) {
    const a = pop[(rng() * pop.length) | 0];
    const b = pop[(rng() * pop.length) | 0];
    return a.cost <= b.cost ? a : b;
}

// Refine (fromDeg, speedMs) by GA. Seeds half the population around the
// physical seed and half uniformly in the plausible range. Linearly cooling
// mutation lets early generations explore widely and late ones polish.
function refineGA(samples, seedFromDeg, seedSpeedMs, maxGroundMs, rng) {
    const popSize = 40;
    const generations = 60;
    const elites = 4;
    const speedCap = Math.max(maxGroundMs, seedSpeedMs * 2, 5);

    let pop = [];
    for (let i = 0; i < popSize; i++) {
        let fromDeg;
        let speedMs;
        if (i < popSize / 2) {
            fromDeg = seedFromDeg + (rng() - 0.5) * 60;
            speedMs = seedSpeedMs + (rng() - 0.5) * Math.max(2, seedSpeedMs);
        } else {
            fromDeg = rng() * 360;
            speedMs = rng() * speedCap;
        }
        fromDeg = ((fromDeg % 360) + 360) % 360;
        speedMs = Math.max(0, speedMs);
        pop.push({fromDeg, speedMs, cost: airspeedStdDev(samples, fromDeg, speedMs)});
    }
    pop.sort((a, b) => a.cost - b.cost);

    for (let g = 0; g < generations; g++) {
        const next = pop.slice(0, elites).map(e => ({...e}));
        const mutScale = Math.max(0.05, 1 - g / generations);

        while (next.length < popSize) {
            const a = tournament(pop, rng);
            const b = tournament(pop, rng);
            const t = rng();
            let fromDeg = circularBlend(a.fromDeg, b.fromDeg, t);
            let speedMs = a.speedMs * (1 - t) + b.speedMs * t;
            fromDeg += (rng() - 0.5) * 40 * mutScale;
            speedMs += (rng() - 0.5) * 4 * mutScale;
            fromDeg = ((fromDeg % 360) + 360) % 360;
            speedMs = Math.max(0, Math.min(speedCap, speedMs));
            next.push({fromDeg, speedMs, cost: airspeedStdDev(samples, fromDeg, speedMs)});
        }
        next.sort((a, b) => a.cost - b.cost);
        pop = next;
    }
    return pop[0];
}

export function estimateWindFromConstantAirspeed(track, options = {}) {
    const startFrame = Math.max(0, options.startFrame ?? 0);
    const endFrame = Math.min(Sit.frames - 1, options.endFrame ?? (Sit.frames - 1));
    const frameStep = Math.max(1, options.frameStep ?? 1);
    if (endFrame - startFrame < 4) return null;

    const samples = sampleGroundVelocities(track, startFrame, endFrame, frameStep);
    if (samples.length < 4 || !hasVelocitySpread(samples)) return null;

    let maxSpeed = -Infinity;
    let minSpeed = Infinity;
    let eAtMax = 0;
    let nAtMax = 0;
    for (const s of samples) {
        if (s.speed > maxSpeed) {
            maxSpeed = s.speed;
            eAtMax = s.e;
            nAtMax = s.n;
        }
        if (s.speed < minSpeed) minSpeed = s.speed;
    }
    // Compass heading of travel at peak ground speed (0 = north, 90 = east).
    const travelDeg = (degrees(Math.atan2(eAtMax, nAtMax)) + 360) % 360;
    // Wind blows TO that heading, so it comes FROM the opposite.
    const seedFromDeg = (travelDeg + 180) % 360;
    const seedSpeedMs = Math.max(0, (maxSpeed - minSpeed) / 2);

    // Fixed/input-overridable seed: this assumption feeds downstream traverse
    // results, so identical tracks must not acquire different winds per click.
    const rng = mulberry32(options.seed ?? 0x57494E44); // "WIND"
    const best = refineGA(samples, seedFromDeg, seedSpeedMs, maxSpeed, rng);

    return {
        from: best.fromDeg,
        knots: knotsFromMetersPerSecond(best.speedMs),
        seedFrom: seedFromDeg,
        seedKnots: knotsFromMetersPerSecond(seedSpeedMs),
        finalCost: best.cost,
        finalCostKnots: knotsFromMetersPerSecond(best.cost),
        sampleCount: samples.length,
        seed: options.seed ?? 0x57494E44,
        groundSpeedRangeKnots: knotsFromMetersPerSecond(maxSpeed - minSpeed),
    };
}
