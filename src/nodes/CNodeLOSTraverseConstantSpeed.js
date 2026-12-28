// Traverse the LOS at constant ground speed or airspeed.
import {angleDifferenceDeg, degrees, radians} from "../utils";
import {DebugArrowAB} from "../threeExt";
import {GlobalScene} from "../LocalFrame";
import {CNodeTrack} from "./CNodeTrack";
import {getCompassHeading, getLocalNorthVector, getLocalUpVector} from "../SphericalMath";
import {raySphereRoots} from "../RaySphere";
import {Sit} from "../Globals";
import {bridgeUnobservedFrames} from "../LOSUnobserved";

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

        for (let f = 0; f < this.frames; f++) {
            const {position: origin, heading} = this.in.LOS.v(f);
            const direction = heading.clone().normalize();
            if (f === 0) {
                const position = origin.clone().addScaledVector(direction, this.in.startDist.v(0));
                this.array.push({position});
                if (this.in.preferredDirection) {
                    const bearing = radians(this.in.preferredDirection.v(0));
                    const fwd = getLocalNorthVector(position).applyAxisAngle(getLocalUpVector(position), -bearing);
                    DebugArrowAB("Preferred Heading", position, position.clone().addScaledVector(fwd, 500),
                        0xffffff, true, GlobalScene);
                }
                continue;
            }

            // The wind node already returns a displacement over one frame.
            // Translate before adding it to preserve small steps in ECEF.
            const previous = this.array[f - 1].position;
            const center = previous.clone().sub(origin);
            let drift;
            if (this.airSpeed) {
                const wind = this.in.wind;
                if (wind.windVectorAt) {
                    drift = wind.windVectorAt(f, previous);
                } else {
                    wind.setPosition(previous);
                    drift = wind.v(f);
                }
                center.add(drift);
            }
            const step = this.in.speed.v(f) * dt;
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
        }

        bridgeUnobservedFrames(this.array, this.in.LOS);
    }
}
