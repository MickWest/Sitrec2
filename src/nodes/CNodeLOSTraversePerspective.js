import {CNodeTrack} from "./CNodeTrack";
import {bridgeUnobservedFrames} from "../LOSUnobserved";
import {perspectiveModel} from "../PerspectiveTraverse";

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
        const solution = ready ? perspectiveModel(losNode)?.solve(startDist) : null;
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
