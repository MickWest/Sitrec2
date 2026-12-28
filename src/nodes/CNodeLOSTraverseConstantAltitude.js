// given a LOS node and a radius
// we either have an "altitude" node for constant altitude
// or "startDist" to start at a particular distance along the first line
import {Color} from "three";
import {CNodeTrack} from "./CNodeTrack";
import {rayEllipsoidRoots} from "../RaySphere";
import {assert} from "../assert";
import {showError} from "../showError";
import {Globals, Sit} from "../Globals";
import {ECEFToLLA_radii} from "../LLA-ECEF-ENU";
import {bridgeUnobservedFrames} from "../LOSUnobserved";

export class CNodeLOSTraverseConstantAltitude extends CNodeTrack {
    constructor(v) {
        super(v);
        this.checkInputs(["LOS"])
        this.optionalInputs(["radius", "verticalSpeed"])
        this.checkExclusiveInputs(["altitude", "startDist"])
        this.array = []
        this.frames = this.in.LOS.frames;
        this._needsRecalculate = true;
    }

    recalculate() {
        this.array = [];
        this.frames = this.in.LOS.frames
        const isEllipsoid = Globals.equatorRadius !== Globals.polarRadius;
        var earthRadius = Globals.equatorRadius;
        if (this.in.radius !== undefined) {
            showError("Radius deprecated, generally we assume fixed wgs84 radius")
            earthRadius = (this.in.radius.v0)
        }
        var startRadius = earthRadius;
        var targetAltitude; // geodetic altitude for ellipsoid mode

        // Sequential traverses anchor on the clip's FIRST ray (TraverseMethods.md):
        // Sit.aFrame/bFrame are playback In/Out loop markers (shipped GoFast sets
        // aFrame:375 purely to skip the pre-lock segment), so they must never
        // alter traverse geometry. Analysis-parity for a fitted A-window result
        // is provided by the "Use exact" Analysis Snapshot, not by this node.
        const anchorFrame = 0;
        let anchorPosition = null;

        if (this.in.altitude !== undefined) {
            targetAltitude = this.in.altitude.v0;
            startRadius = earthRadius + targetAltitude;
        } else if (this.in.startDist !== undefined) {
            const los = this.in.LOS.v(anchorFrame);
            anchorPosition = los.position.clone()
                .add(los.heading.clone().multiplyScalar(this.in.startDist.v(0)));
            if (isEllipsoid) {
                const lla = ECEFToLLA_radii(anchorPosition.x, anchorPosition.y, anchorPosition.z);
                targetAltitude = lla[2];
            } else {
                startRadius = anchorPosition.length();
            }
        }

        // Per-frame altitude offset from verticalSpeed, accumulated from frame 0.
        const altOff = new Float64Array(this.frames);
        if (this.in.verticalSpeed !== undefined) {
            for (let f = 1; f < this.frames; f++) {
                altOff[f] = altOff[f - 1]
                    + this.in.verticalSpeed.v(f) * (Sit.simSpeed ?? 1) / this.fps;
            }
        }

        const roots = {};
        var position = this.in.LOS.v0.position.clone(); // fallback if nothing intersects

        for (var f = 0; f < this.frames; f++) {

            const los = this.in.LOS.v(f)

            var result = {}
            if (f === anchorFrame && anchorPosition !== null) {
                // exactly the analyzed anchor point (startDist along ray A)
                position = anchorPosition.clone();
            } else {
                // Approximate the geodetic altitude shell by adding h to both axes.
                const a = (isEllipsoid ? Globals.equatorRadius + targetAltitude : startRadius) + altOff[f];
                const b = isEllipsoid ? Globals.polarRadius + targetAltitude + altOff[f] : a;
                if (rayEllipsoidRoots(los.position, los.heading, a, b, roots) && roots.far > 0) {
                    // An explicit range can select the far side of the shell.
                    // Keep the solution closest to the preceding track point.
                    // A prescribed altitude alone still takes the nearest hit.
                    let t = roots.near > 0 ? roots.near : roots.far;
                    if (anchorPosition && roots.count === 2) {
                        const previousT = position.clone().sub(los.position).dot(los.heading) / los.heading.lengthSq();
                        if (previousT > (roots.near + roots.far) / 2) t = roots.far;
                    }
                    position = los.position.clone().addScaledVector(los.heading, t);
                } else {
                    // no intersection, so we use the same distance as the previous point
                    let oldDistance = los.position.distanceTo(position)
                    position = los.position.clone();
                    let heading = los.heading.clone();
                    heading.multiplyScalar(oldDistance)
                    position.add(heading)

                    // override color to red for segments that can't hold altitude.
                    result.bad = true;
                    result.color = new Color(1, 0, 0)
                }

            }
            assert(!isNaN(position.x) && !isNaN(position.y) && !isNaN(position.z), "CNodeLOSTraverseConstantAltitude: NaN position at frame " + f);
            result.position = position


            this.array.push(result)
        }

        bridgeUnobservedFrames(this.array, this.in.LOS);
    }

}
