// Traverse the LOS at constant ground speed or airspeed.
import {Vector3} from "three";
import {angleDifferenceDeg, degrees, radians} from "../utils";
import {DebugArrowAB} from "../threeExt";
import {GlobalScene} from "../LocalFrame";
import {CNodeTrack} from "./CNodeTrack";
import {getCompassHeading, getLocalNorthVector, getLocalUpVector} from "../SphericalMath";
import {raySphereRoots} from "../RaySphere";
import {Sit} from "../Globals";
import {bridgeUnobservedRun} from "../LOSUnobserved";

export class CNodeLOSTraverseConstantSpeed extends CNodeTrack {
    constructor(v) {
        super(v);
        this.checkInputs(["LOS", "startDist", "speed", "wind"])
        this.optionalInputs(["keyframeSource", "preferredDirection", "slack"])
        this.array = []
        this.useKeyFrames = true;
        this.airSpeed = v.airSpeed ?? false;
        this.frames = this.in.LOS.frames;
        this._needsRecalculate = true;
    }

    recalculate() {
        this.array = [];
        this.frames = this.in.LOS.frames;
        const dt = (Sit.simSpeed ?? 1) / this.fps;
        const roots = {};
        const drift = this.airSpeed ? new Vector3() : null;
        let anchor = -1;

        for (let f = 0; f < this.frames; f++) {
            const {position: origin, heading, unobserved} = this.in.LOS.v(f);
            if (unobserved) {
                // Keep a finite placeholder until both ends of the gap are known.
                this.array.push({position: origin.clone()});
                continue;
            }
            const direction = heading.clone().normalize();
            if (anchor < 0) {
                const position = origin.clone().addScaledVector(direction, this.in.startDist.v(f));
                this.array.push({position});
                if (f > 0) bridgeUnobservedRun(this.array, 0, f - 1);
                anchor = f;
                if (this.in.preferredDirection) {
                    const bearing = radians(this.in.preferredDirection.v(f));
                    const fwd = getLocalNorthVector(position).applyAxisAngle(getLocalUpVector(position), -bearing);
                    DebugArrowAB("Preferred Heading", position, position.clone().addScaledVector(fwd, 500),
                        0xffffff, true, GlobalScene);
                }
                continue;
            }

            // Solve one straight step from the last measurement. Each wind
            // sample is already a displacement. Advect its sampling position
            // through the gap without ever aiming at a placeholder bearing.
            const previous = this.array[anchor].position;
            const center = previous.clone().sub(origin);
            drift?.set(0, 0, 0);
            let step = 0;
            for (let g = anchor + 1; g <= f; g++) {
                step += this.in.speed.v(g) * dt;
                if (!drift) continue;
                const wind = this.in.wind;
                const at = g === anchor + 1 ? previous : previous.clone().add(drift);
                if (wind.windVectorAt) {
                    drift.add(wind.windVectorAt(g, at));
                } else {
                    wind.setPosition(at);
                    drift.add(wind.v(g));
                }
            }
            if (drift) center.add(drift);
            const radius = Math.abs(step);
            // A zero airspeed is a point on the advected track. Allow a few
            // nanometres for roundoff when subtracting two ECEF positions.
            const hit = raySphereRoots(center.x, center.y, center.z, direction.x, direction.y, direction.z,
                radius, roots, 1e-8);
            let t = step > 0 ? roots.far : roots.near;
            if (roots.count === 2 && this.in.preferredDirection) {
                const preferred = this.in.preferredDirection.v(f);
                const error = range => {
                    const motion = origin.clone().sub(previous).addScaledVector(direction, range);
                    return angleDifferenceDeg(degrees(getCompassHeading(previous, motion)), preferred);
                };
                t = error(roots.near) < error(roots.far) ? roots.near : roots.far;
            }

            // On a miss, keep the closest point on the forward ray and flag it.
            const position = origin.clone().addScaledVector(direction, t);
            const motion = center.subVectors(position, previous);
            if (drift) motion.sub(drift);
            const result = {position};
            if (!hit || !(Math.abs(motion.length() - radius) <= 1e-7 + radius * 1e-12)) result.bad = true;
            this.array.push(result);
            if (f > anchor + 1) bridgeUnobservedRun(this.array, anchor + 1, f - 1);
            anchor = f;
        }

        if (anchor + 1 < this.frames) bridgeUnobservedRun(this.array, anchor + 1, this.frames - 1);
    }
}
