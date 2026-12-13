import {Vector3} from "three";
import {filterTrackJitter} from "../src/TrackJitterFilter";
import {trackMotion} from "../src/TrackMotion";
import {TimedSpline} from "../src/TimedSpline";

test("uneven, exact fixes with constant acceleration keep their position", () => {
    const times = [0, .25, 1, 2, 4.25, 10, 12, 13, 14.5, 20];
    const points = times.map(t => new Vector3(5100000 + 48*t, 2*t*t, -3500000 - 4*t + t*t*.125));
    const original = points.map(p=>p.clone());
    expect(filterTrackJitter(points,times,0)).toBe(points);
    const adjusted = filterTrackJitter(points,times,16);
    adjusted.forEach((p,i) => expect(p.distanceTo(points[i])).toBeLessThan(1e-7));
    expect(points).toEqual(original);
});

test("jitter reduction preserves explicit stops, boundaries and both ends of a long recording gap", () => {
    const times = [0,1,2,3,5,6,7,8,40,41,42,43];
    const points = [0,7,8,15,15,22,26,30,35,41,47,50].map(x => new Vector3(x,0,0));
    const adjusted = filterTrackJitter(points,times,16);
    for (const i of [0,3,4,7,8,11]) expect(adjusted[i]).toEqual(points[i]);
    expect(adjusted[1].distanceTo(points[1])).toBeGreaterThan(.5);
    expect(adjusted[6].distanceTo(points[6])).toBeGreaterThan(.01);
    expect(adjusted[10].distanceTo(points[10])).toBeGreaterThan(.1);
});

test("a noisy turn loses the rocking without erasing its bank", () => {
    const fps = 30;
    const times = [0,2,5,7,9,12,15,17,20,23,25,27,30,33,36,38,41,44];
    const points = times.map((t,i) => {
        const recorded = t + (i===0 || i===times.length-1 ? 0 : .18*(-1)**i);
        return new Vector3(5e6 + 120*recorded, recorded**2 + Math.sin(i*2.5), -2e6 + 4*t);
    });
    function measure(filtered) {
        const spline = new TimedSpline(filtered,times);
        const frames = fps*times.at(-1)+1;
        const path = {frames, p: f => {
            const t = f/fps;
            let i = 0;
            while (t > times[i+1]) i++;
            return spline.getPoint((i+(t-times[i])/(times[i+1]-times[i]))/(times.length-1));
        }};
        const banks = [];
        for (let f=0; f<frames; f++) {
            const {velocity,acceleration} = trackMotion(path,f,path.p(f),fps);
            const v = velocity.setZ(0).normalize();
            banks.push(Math.atan2((acceleration.y*v.x-acceleration.x*v.y)*fps*fps,9.77468));
        }
        const peak = Math.max(...banks.slice(1).map((v,i) => Math.abs(v-banks[i])*fps));
        return {peak,mean:banks.reduce((a,b)=>a+b)/frames};
    }
    const raw = measure(points);
    const fitted = measure(filterTrackJitter(points,times,16));
    expect(fitted.peak).toBeLessThan(raw.peak*.25);
    expect(fitted.mean).toBeGreaterThan(.15);
    expect(fitted.mean).toBeLessThan(.22);
});

test("dense samples stay stable when the requested period is many samples long", () => {
    const times = Array.from({length:900},(_,i) => i/60);
    const points = times.map((t,i) => new Vector3(6000000 + t*100, i===0 || i===899 ? 0 : .2*(-1)**i, t*3));
    const result = filterTrackJitter(points,times,60);
    result.forEach((p,i) => {
        expect(Math.abs(p.y)).toBeLessThan(.01);
        expect(Math.abs(p.x - points[i].x)).toBeLessThan(.001);
    });
});
