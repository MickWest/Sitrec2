import fs from "node:fs";
import path from "node:path";
import {parseFR24CSV} from "../src/ParseCustom1CSV";
import {MISB} from "../src/MISBFields";
import {setGlobalDateTimeNode, setNodeMan, setSit} from "../src/Globals";
import {CNodeArray} from "../src/nodes/CNodeArray";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {CNodeSmoothedPositionTrack} from "../src/nodes/CNodeSmoothedPositionTrack";
import {LLAToECEF} from "../src/LLA-ECEF-ENU";
import {getLocalUpVector} from "../src/SphericalMath";
import csvParser from "../src/utils/CSVParser";

test("FR24 speeds are ground speeds in m/s. Missing and invalid speeds remain unknown", () => {
    const speeds = ["120", "0", "", " ", "-4", "unknown", undefined];
    const rows = parseFR24CSV([[], ...speeds.map((v,i) => [i,"","flight","40,-100",12000,v])]);
    expect(rows[0][MISB.PlatformGroundSpeed]).toBeCloseTo(120 * 1852 / 3600,3);
    expect(rows[0][MISB.PlatformTrueAirspeed]).toBeNull();
    expect(rows[1][MISB.PlatformGroundSpeed]).toBe(0);
    for (const row of rows.slice(2)) expect(row[MISB.PlatformGroundSpeed]).toBeNull();
});

// This part of WN276 changes from two-second to thirteen-second reporting
// and back during a turn. Integer-second timestamps exaggerate speed changes.
test.each([1,2])("the recorded turn is smooth and retains its speed at simulation speed %s", simSpeed => {
    const csv = fs.readFileSync(path.join(__dirname,"../data/test/FR24 CSV WN276_3d7b69c5.csv"),"utf8");
    const rows = csvParser.toArrays(csv);
    const fixes = parseFR24CSV([rows[0], ...rows.filter(row => row[0] >= 1765579932 && row[0] <= 1765580101)]);
    expect(fixes).toHaveLength(38);
    const t0 = fixes[0][MISB.UnixTimeStamp];
    const rate = 12, frames = rate * 169 + 1;
    setNodeMan(new CNodeManager());
    setSit({frames, fps:rate * simSpeed, simSpeed});
    setGlobalDateTimeNode({getStartTimeValue: () => t0});
    const array = fixes.map(r => ({position:LLAToECEF(r[MISB.SensorLatitude],r[MISB.SensorLongitude],r[MISB.SensorTrueAltitude])}));
    const data = new CNodeArray({id:"recording",array});
    Object.assign(data,{misb:fixes,latCol:MISB.SensorLatitude,lonCol:MISB.SensorLongitude,
        isTerrainDependent:()=>false, getTime:i=>fixes[i][MISB.UnixTimeStamp]});
    const source = new CNodeArray({id:"source",array,frames});
    const track = new CNodeSmoothedPositionTrack({id:"flight",dataTrack:data,source,method:"timed"});
    function measure() {
        track.recalculate();
        const errors = [], shifts = [];
        for (let i=0; i<fixes.length; i++) {
            const f = (data.getTime(i) - t0) * rate / 1000;
            const start = Math.max(0,f-1), end = Math.min(frames-1,f+1);
            const displacement = track.p(end).sub(track.p(start)).projectOnPlane(getLocalUpVector(track.p(f)));
            const speed = displacement.length() * rate / (end - start);
            errors.push(Math.abs(speed - fixes[i][MISB.PlatformGroundSpeed]));
            shifts.push(track.p(f).distanceTo(array[i].position));
        }
        expect(shifts[0]).toBeLessThan(1e-6);
        expect(shifts.at(-1)).toBeLessThan(1e-6);
        return {error:Math.max(...errors), maxShift:Math.max(...shifts)};
    }
    const exact = measure();
    expect(exact.maxShift).toBeLessThan(1e-6);
    track.jitterSeconds = 16;
    const guided = measure();
    expect(guided.error).toBeLessThan(5);
    expect(guided.maxShift).toBeLessThan(140);
    expect(parseFloat(track.jitterShift)).toBeCloseTo(guided.maxShift,2);
    track.useGroundSpeed = false;
    const saved = JSON.parse(JSON.stringify(track.modSerialize()));
    const unaided = measure();
    expect(unaided.error).toBeGreaterThan(guided.error*5);
    expect(unaided.maxShift).toBeLessThan(guided.maxShift);
    track.useGroundSpeed = true;
    data.latCol = MISB.FrameCenterLatitude;
    expect(measure()).toEqual(unaided);
    data.latCol = MISB.SensorLatitude;
    track.modDeserialize(saved);
    expect(track.useGroundSpeed).toBe(false);
    expect(measure()).toEqual(unaided);
});
