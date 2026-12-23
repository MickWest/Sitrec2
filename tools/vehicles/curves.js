// Curves through rows of measurements, for the measured aircraft and the styled road vehicles.
import {MathUtils} from "three";

const {clamp, lerp} = MathUtils;

// A cubic through measured rows that never leaves the range of two neighbors.
// A common spline swells between close stations, which shows as bumps in paint.
export function curve(rows) {
    const last = rows.length-1;
    const slopes = rows[0].map((_,k) => {
        const gap = rows.slice(1).map((r,i) => r[0]-rows[i][0]);
        const rise = gap.map((d,i) => (rows[i+1][k]-rows[i][k])/d);
        return rows.map((_,i) => {
            if (i === 0 || i === last) return rise[i && last-1];
            const before = rise[i-1], after = rise[i];
            if (before*after <= 0) return 0;
            const a = 2*gap[i]+gap[i-1], b = gap[i]+2*gap[i-1];
            return (a+b)/(a/before+b/after);
        });
    });
    return x => {
        let i = 0;
        while (i < last-1 && x > rows[i+1][0]) i++;
        const a = rows[i], b = rows[i+1], d = b[0]-a[0], t = clamp((x-a[0])/d,0,1);
        const u = 1-t, t2 = t*t, u2 = u*u;
        return a.map((v,k) => v*u2*(1+2*t) + b[k]*t2*(3-2*t) + d*(slopes[k][i]*t*u2 - slopes[k][i+1]*t2*u));
    };
}

// Straight edges stay straight on wings and fins.
export function polyline(rows) {
    return x => {
        let i = 0;
        while (i < rows.length-2 && x > rows[i+1][0]) i++;
        const a = rows[i], b = rows[i+1], t = clamp((x-a[0])/(b[0]-a[0]),0,1);
        return a.map((v,k) => lerp(v,b[k],t));
    };
}

// All measured stations, with even steps between them.
export function spread(values, step) {
    const out = [];
    for (let i=0; i<values.length-1; i++) {
        const n = Math.max(1,Math.ceil((values[i+1]-values[i])/step-1e-6));
        for (let j=0; j<n; j++) out.push(lerp(values[i],values[i+1],j/n));
    }
    return [...out,values.at(-1)];
}
