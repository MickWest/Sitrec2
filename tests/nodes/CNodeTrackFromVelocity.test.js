import {Vector3} from "three";
import {setNodeMan, setSit} from "../../src/Globals";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {CNodeArray} from "../../src/nodes/CNodeArray";
import {CNodeVelocityFromMotion} from "../../src/nodes/CNodeVelocityFromMotion";
import {CNodeTrackFromVelocity} from "../../src/nodes/CNodeTrackFromVelocity";

test("optical flow measures the incoming interval, ordinary velocity the outgoing one", () => {
    setNodeMan(new CNodeManager());
    setSit({lat: 0, lon: 0, frames: 3, fps: 30, simSpeed: 1});
    // At the equator and longitude zero, ECEF +Y is east.
    new CNodeArray({id: "origin", array: [{position: new Vector3(6378137, 0, 0)}]});
    // Gap fill duplicated the first observed displacement into row zero.
    new CNodeVelocityFromMotion({id: "flow", motionData: [1, 1, 10].map(dx => ({dx, dy: 0}))});
    new CNodeArray({id: "regular", array: [1, 10, 20].map(dx => ({dx: dx * 30, dy: 0}))});
    for (const velocity of ["flow", "regular"]) {
        const track = new CNodeTrackFromVelocity({id: velocity + "Track", origin: "origin", velocity, agl: 0});
        expect(track.p(0).y).toBe(0);
        expect(track.p(1).y).toBeCloseTo(1, 7);
        expect(track.p(2).y).toBeCloseTo(11, 7);
    }
});
