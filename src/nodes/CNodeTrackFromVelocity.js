import {CNodeTrack} from "./CNodeTrack";
import {NodeMan, Sit} from "../Globals";
import {getLocalEastVector, getLocalNorthVector, getLocalUpVector, setAltitudeHAE} from "../SphericalMath";
import {radians} from "../utils";
import {EventManager} from "../CEventManager";

export class CNodeTrackFromVelocity extends CNodeTrack {
    constructor(v) {
        if (v.frames === undefined) {
            v.frames = Sit.frames;
            super(v);
            this.useSitFrames = true;
        } else {
            super(v);
        }

        this.input("origin");
        this.input("velocity");
        this.optionalInputs(["terrain"]);

        this.agl = v.agl ?? 1;

        EventManager.addEventListener("elevationChanged", () => this.onElevationChanged());
        this.recalculate();
    }

    onElevationChanged() {
        const terrainNode = this.in.terrain ?? NodeMan.get("TerrainModel", false);
        if (terrainNode && this.refreshElevationCache(terrainNode, this.agl)) {
            this.recalculateCascade();
        }
    }

    recalculate() {
        this.array = [];
        this.elevationCache = null; // flush cache for fresh terrain queries

        const pos = this.in.origin.p(0).clone();

        for (let f = 0; f < this.frames; f++) {
            const groundPos = this.getGroundPoint(pos, f);

            this.array.push({
                position: groundPos.clone(),
            });

            // Advance from f to f+1. Ordinary velocities are sampled at f,
            // while optical flow labels each displacement by its end frame.
            if (f + 1 === this.frames) break;
            const vel = this.in.velocity.v(this.in.velocity.velocityAtIntervalEnd ? f + 1 : f);
            if (vel && (vel.speed !== undefined || vel.dx !== undefined)) {
                const north = getLocalNorthVector(pos);
                if (vel.speed !== undefined && vel.heading !== undefined) {
                    const fwd = north.applyAxisAngle(getLocalUpVector(pos), radians(-vel.heading));
                    pos.addScaledVector(fwd, vel.speed / Sit.fps);
                } else if (vel.dx !== undefined && vel.dy !== undefined) {
                    const east = getLocalEastVector(pos);
                    pos.addScaledVector(north, vel.dy / Sit.fps).addScaledVector(east, vel.dx / Sit.fps);
                }
            }
        }
    }

    getGroundPoint(pos, frame) {
        const terrainNode = this.in.terrain ?? NodeMan.get("TerrainModel", false);
        if (terrainNode) {
            return this.getPointBelowCached(terrainNode, pos, this.agl, frame);
        }
        return setAltitudeHAE(pos, this.agl);
    }
}
