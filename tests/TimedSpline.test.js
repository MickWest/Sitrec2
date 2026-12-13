import {Vector3} from "three";
import {TimedSpline, constantSpeedPositions} from "../src/TimedSpline";
import {SplineEditor} from "../src/SplineEditor";

function editor(times, positions) {
    const e = Object.assign(Object.create(SplineEditor.prototype), {
        curveType: "timed", frameNumbers: times, positions, numPoints: positions.length,
        localPositions: [], splineLocalOrigin: new Vector3(), parentNode: {extrapolateTrack: true},
    });
    e.syncLocalPositions();
    return e;
}

test("uneven frame spacings preserve a constant acceleration in Earth coordinates", () => {
    const pos = t => new Vector3(-2500210 + .2*t*t, 4460200 - 2*t, 3610000 - .4*t + .015*t*t);
    const times = [0, 1, 17, 20, 50, 100];
    const e = editor(times, times.map(pos));
    for (let f = 0; f <= 100; f += .5) {
        expect(e.getPointFrame(f).distanceTo(pos(f))).toBeLessThan(1e-8);
    }
    times.forEach((f, i) => {
        const v = e.getControlPointDirection(i, new Vector3());
        expect(v.distanceTo(new Vector3(.4*f, -2, -.4 + .03*f))).toBeLessThan(1e-8);
    });
    expect(e.getPointFrame(-2).distanceTo(pos(0).add(new Vector3(0,4,.8)))).toBeLessThan(1e-8);
    expect(e.getPointFrame(101).distanceTo(pos(100).add(new Vector3(40,-2,2.6)))).toBeLessThan(1e-8);
    e.parentNode.extrapolateTrack = false;
    expect(e.getPointFrame(101).distanceTo(pos(100))).toBeLessThan(1e-8);
});

test("a steady turn stays steady from the first to the last waypoint", () => {
    const rate = .45 * Math.PI/180 / 30;
    const pos = f => new Vector3(14260*Math.cos(f*rate), 14260*Math.sin(f*rate), f*.07);
    const times = Array.from({length:9},(_,i)=> Math.round(899*i/8));
    const e = editor(times,times.map(pos));
    let last = e.getPointFrame(1).sub(e.getPointFrame(0)), maxError = 0;
    for (let frame=2; frame<=899; frame++) {
        const delta = e.getPointFrame(frame).sub(e.getPointFrame(frame-1));
        maxError = Math.max(maxError, Math.abs(30*180/Math.PI*last.angleTo(delta)-.45));
        last=delta;
    }
    expect(maxError).toBeLessThan(.001);
});

test("holds stay still, with zero velocity at entry and exit", () => {
    const times=[0,10,15,20,30,45,60];
    const e=editor(times,[1,2,2,2,7,7,9].map(x=>new Vector3(x,0,0)));
    for (const [i,j] of [[1,3],[4,5]]) {
        for (let f=times[i];f<=times[j];f++) expect(e.getPointFrame(f).x).toBeCloseTo(e.positions[i].x,10);
        for (const k of [i,j]) expect(e.timedSpline.velocityAt(k).length()).toBeLessThan(1e-8);
    }
    expect(e.getPointFrame(25).x).toBeCloseTo(4.5);
});

test("one and two points, and duplicate timestamps are safe", () => {
    const pts=[0,10,30].map(x=>new Vector3(x,0,0));
    expect(editor([3],pts.slice(0,1)).getPointFrame(81).x).toBe(0);
    expect(editor([3,13],pts.slice(0,2)).getPointFrame(9).x).toBeCloseTo(6);
    const duplicate=new TimedSpline(pts,[0,0,2]);
    expect(duplicate.valid).toBe(false);
    expect(duplicate.getPoint(.75).x).toBe(20);
});

test("constant speed handles a stationary track, repeated positions and a one-frame sitch", () => {
    const e = editor([0,10,20,30],[2,2,2,2].map(x=>new Vector3(x,0,0)));
    expect(constantSpeedPositions(e,1)).toEqual([new Vector3(2,0,0)]);
    expect(constantSpeedPositions(e,14).every(p=>p.x===2)).toBe(true);
    e.positions[3].x=12;
    e.syncLocalPositions();
    constantSpeedPositions(e,11).forEach((p,i)=>expect(p.x).toBeCloseTo(i+2,4));
});

test("duplicate end keys never divide by zero, even during extrapolation", () => {
    const points = [0, 10, 30].map(x => new Vector3(x, 0, 0));
    const first = editor([0, 0, 2], points);
    expect(first.getPointFrame(-1).x).toBe(0);
    expect(first.getPointFrame(0).x).toBe(0);
    expect(first.getPointFrame(1).x).toBeCloseTo(20);
    const last = editor([0, 2, 2], points);
    expect(last.getPointFrame(3).x).toBe(30);
    expect(last.getPointFrame(2).x).toBe(10);
});

test.each([
    [[0,1,100,101], [0,100,110,210]],
    [[0,1,2,120,121,122], [0,30,60,65,95,125]],
    [[0,1,5,6], [0,5,80,85]],
])("sparse fixes across a long gap do not make a plane double back (%j)", (times,x) => {
    const direction = new Vector3(1,-.3,.2);
    const e = editor(times,x.map(value => direction.clone().multiplyScalar(value)));
    let previous = -Infinity;
    for (let i=0; i<=500; i++) {
        const value = e.getPointFrame(i/500*times.at(-1)).x;
        expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
        previous=value;
    }
    for (let i=1; i<times.length-1; i++) {
        const dt=1e-6;
        const p=e.getPointFrame(times[i]);
        const before=p.clone().sub(e.getPointFrame(times[i]-dt)).divideScalar(dt);
        const after=e.getPointFrame(times[i]+dt).sub(p).divideScalar(dt);
        expect(before.distanceTo(after)).toBeLessThan(.001);
        expect(e.timedSpline.velocityAt(i).distanceTo(before)).toBeLessThan(.001);
    }
});
