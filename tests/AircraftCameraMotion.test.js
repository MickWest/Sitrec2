import {Vector3} from "three";
import {aircraftBasis, aircraftCarrier} from "../src/AircraftCameraMotion";
import {getLocalUpVector, getLocalEastVector, getLocalNorthVector} from "../src/SphericalMath";
import {LLAToECEF} from "../src/LLA-ECEF-ENU";
import {setSit} from "../src/Globals";

beforeEach(() => setSit({lat:34,lon:-118,frames:180,fps:30}));

test("a cabin follows its carrier's position, independent of camera smoothing, until detached", () => {
    const raw = {}, smooth = {}, camera = {inputs:{source:{choice:"flight", inputs:{flight:raw}}}};
    const entry = {splineEditorNode:raw, trackNode:smooth, smoothedTrackNode:smooth};
    const position = {getObject:()=>smooth};
    const tilt = {tiltType:"banking"};
    const obj = {inputs:{motion:{inputs:{sourceTrack:position}}, tilt},vehicleAnimation:true};
    const manager = {iterate:fn=>fn("flight",entry),objectForTrack:()=>obj};
    expect(aircraftCarrier(camera,manager)).toEqual({source:smooth,tilt,animation:true});
    position.getObject = ()=>({});
    expect(aircraftCarrier(camera,manager).source).toBe(camera);
    manager.objectForTrack=()=>undefined;
    expect(aircraftCarrier(camera,manager).source).toBe(camera);
});

test("the local fit retains a turn's bank without any first or last frame jump", () => {
    const center = LLAToECEF(34,-118,1800);
    const north = getLocalNorthVector(center), east = getLocalEastVector(center);
    const track={frames:180, p:f=>center.clone().addScaledVector(east,(f/30)**2/2).addScaledVector(north,100*f/30)};
    for (const frame of [179,0,156,35,179]) {
        const pos=track.p(frame);
        const {right,up,forward}=aircraftBasis(track,frame,pos,30,{tiltType:"banking"});
        const expected = north.clone().multiplyScalar(100).addScaledVector(east,frame/30).normalize();
        expect(forward.distanceTo(expected)).toBeLessThan(1e-8);
        expect(right.dot(forward)).toBeCloseTo(0,10);
        expect(right.length()).toBeCloseTo(1,10);
        expect(up.angleTo(getLocalUpVector(pos))).toBeCloseTo(Math.atan(1/9.77468),3);
        expect(right.dot(getLocalUpVector(pos))).toBeLessThan(0);
        expect(aircraftBasis(track,frame,pos,30,{tiltType:"none"}).right.dot(getLocalUpVector(pos))).toBeCloseTo(0,10);
    }
});

test("a stationary tail holds its heading across scrubs", () => {
    const track={frames:45, p:f=>new Vector3(6378137,Math.min(f,35),0)};
    for (const frame of [44,32,36,41,44]) {
        const basis=aircraftBasis(track,frame,track.p(frame),30,{tiltType:"banking"});
        expect(basis.forward.y).toBeCloseTo(1,10);
    }
    const fixed=aircraftBasis(track,44,track.p(44),30,{tiltType:"fixedHeading",fixedHeading:90});
    expect(fixed.forward.dot(getLocalEastVector(track.p(44)))).toBeCloseTo(1,10);
});

test.each([24, 30, 60])("two centimetres of frame jitter do not rock the cabin at %i fps", fps => {
    const center = LLAToECEF(34,-118,1800);
    const north = getLocalNorthVector(center), east = getLocalEastVector(center);
    const track = {frames: fps * 4, p:f => center.clone()
        .addScaledVector(east, .02 * Math.cos(2 * Math.PI * f / 7))
        .addScaledVector(north, 100 * f / fps)};
    const roll = Array.from({length: track.frames}, (_,f) => {
        const pos = track.p(f);
        const {right} = aircraftBasis(track,f,pos,fps,{tiltType:"banking"});
        return Math.asin(right.dot(getLocalUpVector(pos))) * 180/Math.PI;
    });
    expect(Math.max(...roll.map(Math.abs))).toBeLessThan(.01);
    expect(Math.max(...roll.slice(1).map((b,i) => Math.abs(b-roll[i])))).toBeLessThan(.005);
});

test.each(["start","end","middle"])("an aircraft does not yaw while stopped at the %s of a curved path", hold => {
    const first = hold === "start" ? 0 : 70, last = hold === "end" ? 499 : 310;
    const track = {frames:500, p:f => {
        const t = f < first ? f-first : Math.max(0, f-last);
        // Approach along a turn. Depart in a different direction.
        return t <= 0 ? new Vector3(6378137,t,.02*t*t) : new Vector3(6378137,.04*t*t,t);
    }};
    const expected = hold === "start" ? new Vector3(0,.04,1) : new Vector3(0,1,-.02);
    for (const f of [last,first,first+1,last-1,first+68,first+149,last]) {
        const basis = aircraftBasis(track,f,track.p(f),30,{tiltType:"banking"});
        expect(basis.forward.distanceTo(expected.normalize())).toBeLessThan(1e-9);
        expect(basis.up.x).toBeCloseTo(1,9);
    }
});

test("bank varies continuously across fractional frames during a changing turn", () => {
    const track={frames:300,p:f=>new Vector3(6378137,4*f,.000007*f**3)};
    const basis = f => aircraftBasis(track, f, track.p(f), 30, {tiltType:"banking"});
    for (const f of [0.5, 29.5, 30, 62.5, 149.5, 269, 298.5]) {
        const a=basis(f-.0001), b=basis(f+.0001);
        expect(a.up.distanceTo(b.up)).toBeLessThan(1e-6);
        expect(a.forward.distanceTo(b.forward)).toBeLessThan(1e-6);
    }
    expect(basis(80).up.distanceTo(basis(135).up)).toBeGreaterThan(.08);
});
