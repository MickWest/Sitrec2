import {uniformSkySampling, compactSkySampling} from "../tools/thermal/skySampling.js";

function upload(curves, packed) {
    const width = Math.max(...curves.map(points => points.length)) * (packed ? 2 : 1);
    const data = new Float32Array(width * curves.length * 4);
    const rows = [];
    curves.forEach((points, row) => {
        rows[row] = points.map(([angle, ...radiance], i) => {
            const offset = 4 * (row * width + i * (packed ? 2 : 1));
            data[offset] = angle;
            data.set(radiance, offset + (packed ? 4 : 1));
            return [Math.fround(angle), ...radiance.map(Math.fround)];
        });
        data[4 * row * width + 2] = points.length;
    });
    return {data, width, rows};
}

function reference(points, e, channel) {
    let i = points.findIndex(point => point[0] > e);
    if (i === -1) return points.at(-1)[channel+1];
    if (i === 0) return points[0][channel+1];
    const [a,b] = [points[i-1], points[i]];
    const t=(e-a[0])/(b[0]-a[0]);
    return (1-t)*a[channel+1] + t*b[channel+1];
}

function verify(curves, packed, directional, horizon, tolerance, bins) {
    const {data,width,rows}=upload(curves,packed);
    const g=uniformSkySampling(data,width,rows.length,packed,directional,rows[0].length,horizon,tolerance,bins);
    const step=(g.hi-g.lo)/g.bins;
    let worst=0;
    for(let row=0;row<rows.length;row++) {
        for(let b=0;b<g.bins;b++) {
            const a=g.lo+step*b;
            if(horizon>=a-step && horizon<=a+2*step)expect(g.enabled[4*(row*g.bins+b)]).toBe(0);
            if(!g.enabled[4*(row*g.bins+b)])continue;
            for(let s=0;s<=30;s++) for(let c=0;c<(packed?4:1);c++) {
                const t=s/30,i=4*(row*(g.bins+1)+b)+c;
                const actual=(1-t)*g.values[i]+t*g.values[i+4];
                worst=Math.max(worst,Math.abs(actual-reference(rows[row],a+t*step,c)));
            }
        }
    }
    expect(worst).toBeLessThanOrEqual(tolerance+1e-10);
    expect(worst).toBeLessThanOrEqual(g.maxError+1e-10);
    expect(g.directCells).toBeGreaterThan(0);
    return g;
}

test("clear-sky table keeps its physical horizon and steep cells on the original lookup",()=>{
    const points=[[-1,5],[-.03,5.1],[0,5.15],[0,1],[.01,1.5],[.017,2],[.12,2.5],[1,3]];
    const g=verify([points],false,false,0,1e-4,128);
    expect(g.directCells).toBeGreaterThan(115);
    expect(g.directCells).toBeLessThan(127);
});

test("all four packed source curves meet the tolerance on each accepted azimuth row",()=>{
    const curves=Array.from({length:3},(_,r)=>Array.from({length:68},(_,i)=>{
        const x=-.25+i*.5/67;
        return [x,...Array.from({length:4},(_,c)=>2+.3*Math.sin(x*19+(r+c)*.3)+.04*c*x)];
    }));
    const g=verify(curves,true,true,-.002,.0005,256);
    expect(g.directCells).toBeGreaterThan(g.totalCells*.8);
});

test("unpacked rows may cover different angular domains and have a second discontinuity",()=>{
    const a=[[-1,2],[-.5,2.5],[.125,2.75],[.125,3],[.8,4.5],[1,6]];
    const b=[[-.6,3],[-.14,3.1],[.18,3.15],[.5,3.17]];
    const g=verify([a,b],false,true,0,.001,256);
    const i=(.125-g.lo)*g.bins/(g.hi-g.lo);
    for(const j of [i-1,i,i+1])expect(g.enabled[4*j]).toBe(0);
});

test("zero tolerance accounts for float texture rounding even when a bin has no input knots",()=>{
    const g=uniformSkySampling(Float32Array.from([0,1,0,0,1,1.1,0,0]),2,1,false,false,2,NaN,0,7);
    expect(g.directCells).toBe(0);
});

test.each([false,true])("compact table preserves eligible edge samples and identifies azimuth-independent cells (packed %s)",packed=>{
    const curve=(r)=>[-1,-.5,0,.5,1].map(x=>[x,...Array.from({length:packed?4:1},(_,c)=>x<=0?5+x+(r+c)*(-x):5+2*x)]);
    const input=upload([curve(0),curve(1),curve(2)],packed);
    const grid=uniformSkySampling(input.data,input.width,3,packed,true,5,0,.0001,128);
    const {data,width,invariantBins}=compactSkySampling(grid,packed);
    expect(invariantBins[0]).toBeGreaterThan(63);
    expect(invariantBins[1]).toBe(128);
    for(let row=0;row<3;row++)for(let b=0;b<128;b++){
        const target=4*(row*width+b*(packed?2:1)),src=4*(row*129+b);
        if(!grid.enabled[4*(row*128+b)]){
            expect(packed?data[target]:data[target+2]).toBe(packed?-1:0);
            continue;
        }
        if(packed)expect(Array.from(data.subarray(target,target+8))).toEqual(Array.from(grid.values.subarray(src,src+8)));
        else expect(Array.from(data.subarray(target,target+3))).toEqual([grid.values[src],grid.values[src+4],1]);
    }
});
