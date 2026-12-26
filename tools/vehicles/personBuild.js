// Muscle and weight as shares of four measured builds: thin, fat, lean and strong.
// scripts/generatePersonBody.mjs tabulates the body mass index at these steps, so it uses the same function.
export const MUSCLE_STEPS = [0, .25, .5, .75, 1];
export const WEIGHT_STEPS = [0, .25, .5, .75, 1, 1.25];

/** Muscle and weight go from 0 to 1. The middle of both is the average build, which has no change at all. */
export function buildShares(muscle, weight) {
    const middle = 4 * muscle * (1 - muscle) * Math.max(0, weight * (1 - weight));
    return {thin: (1 - muscle) * (1 - weight) - middle, fat: (1 - muscle) * weight - middle,
        lean: muscle * (1 - weight) - middle, strong: muscle * weight - middle};
}
