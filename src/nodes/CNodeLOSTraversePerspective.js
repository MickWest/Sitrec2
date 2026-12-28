import {CNodeTrack} from "./CNodeTrack";
import {bridgeUnobservedFrames} from "../LOSUnobserved";

// Anchor A by its slant range. Constant world velocity puts B at (1-u)A + uC,
// with C on its measured ray. Project perpendicular to B's ray to eliminate
// B's unknown range and solve for C's. Using world rays keeps the two image
// axes, the full camera motion and changes in focal length in the solve.
function solvePerspective(losNode, startDist) {
    const [a, b, c] = losNode.keyframes;
    if (!(startDist > 0 && a.frame < b.frame && b.frame < c.frame)) return null;

    // Evaluate the placed marks themselves, including fractional keyframes.
    const sample = k => losNode.getValueFrame ? losNode.getValueFrame(k.frame) : losNode.v(k.frame);
    const A = sample(a), B = sample(b), C = sample(c);
    if (A.unobserved || B.unobserved || C.unobserved) return null;

    const u = (b.frame - a.frame) / (c.frame - a.frame);
    const pointA = A.position.clone().addScaledVector(A.heading, startDist);
    const offset = pointA.clone().sub(B.position).multiplyScalar(1 - u)
        .addScaledVector(C.position.clone().sub(B.position), u);
    const perp = C.heading.clone().cross(B.heading);
    if (perp.lengthSq() < 1e-14) return null; // B and C parallel, range undetermined

    const rangeC = -offset.clone().cross(B.heading).dot(perp) / (u * perp.lengthSq());
    const toB = offset.addScaledVector(C.heading, u * rangeC);
    const rangeB = toB.dot(B.heading);
    if (!(rangeC > 0 && rangeB > 0 && Number.isFinite(rangeC) && Number.isFinite(rangeB))) return null;
    const pointC = C.position.clone().addScaledVector(C.heading, rangeC);
    const miss = toB.addScaledVector(B.heading, -rangeB).length();
    return {pointA, pointC, missRadians: Math.atan2(miss, rangeB)};
}

export class CNodeLOSTraversePerspective extends CNodeTrack {
    constructor(v) {
        super(v);
        this.requireInputs(["LOS", "startDist"])
        this.array = []
        this.frames = this.in.LOS.frames;
        this._needsRecalculate = true;
    }

    recalculate() {
        this.array = [];
        this.frames = this.in.LOS.frames;
        const losNode = this.in.LOS.getObject?.() ?? this.in.LOS;
        const keys = losNode.keyframes;
        const startDist = this.in.startDist.v(0);
        const ready = losNode.curveType === "Perspective" && keys?.length >= 3;
        const solution = ready ? solvePerspective(losNode, startDist) : null;
        this.perspectiveMissRadians = solution?.missRadians ?? null;

        // Keep a finite constant-range preview while placing marks. Flag
        // singular/behind-camera solutions and any middle-ray residual beyond
        // numerical noise. No exact constant-velocity track fits those marks.
        const bad = ready && (!solution || solution.missRadians > 1e-8);
        for (let f = 0; f < this.frames; f++) {
            let position;
            if (solution) {
                const t = (f - keys[0].frame) / (keys[2].frame - keys[0].frame);
                position = solution.pointA.clone().lerp(solution.pointC, t);
            } else {
                const los = this.in.LOS.v(f);
                position = los.position.clone().addScaledVector(los.heading, startDist);
            }
            this.array.push({position, bad});
        }
        bridgeUnobservedFrames(this.array, this.in.LOS);
    }
}
