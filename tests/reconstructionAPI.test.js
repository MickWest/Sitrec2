import {trackToCSV} from "../src/TrackFiles/TrackAPI";
import {parseMISB1CSV} from "../src/MISBUtils";
import {MISB} from "../src/MISBFields";
import {searchDocs, readDoc} from "../src/documentation/ManualAPI";

const point = {time: "2026-01-01T00:00:00Z", lat: 51.5, lon: -.5, alt: 30,
    heading: 90, pitch: 0, roll: -5, azimuth: 20, elevation: -10, sensorRoll: 1, vfov: 12, hfov: 16};
const next = {...point, time: Date.parse(point.time) + 40, lon: -.4999};

test("timed track samples round-trip through the flight data importer", () => {
    const csv = trackToCSV("Camera 1", [point, next]);
    const [a, b] = parseMISB1CSV(csv.split("\n").map(row => row.split(",")));
    expect(a[MISB.SensorLatitude]).toBe(51.5);
    expect(b[MISB.UnixTimeStamp]).toBe(next.time);
    expect(a[MISB.PlatformRollAngle]).toBe(-5);
    expect(a[MISB.SensorRelativeElevationAngle]).toBe(-10);
    expect(b[MISB.SensorVerticalFieldofView]).toBe(12);
    expect(b[MISB.SensorHorizontalFieldofView]).toBe(16);
});
test("reject incomplete, invalid and unordered rows before import", () => {
    for (const change of [{time:point.time}, {time:"2025-01-01"}, {lat:100}, {alt:null}, {roll:undefined}, {fov:20}, {vfov:0}]) {
        expect(() => trackToCSV("Track", [point, {...next, ...change}])).toThrow();
    }
    expect(() => trackToCSV("../data", [point, next])).toThrow();
});

test("the manual is searched and paged from the same build, with indexed paths only", async () => {
    const base = "https://example.org/build/", original = global.fetch;
    const index = {version:1, documents:[{file:"docs/Test", title:"Example"}],
        sections:[{document:0, heading:"Camera", text:"camera settings"}], postings:{camera:[0]}};
    global.fetch = jest.fn(async url => ({ok:true, json:async()=>index, text:async()=>"a".repeat(16001)}));
    try {
        const {results} = await searchDocs(base, {query:"camera"});
        expect(results[0]).toMatchObject({file:"docs/Test",heading:"Camera"});
        await expect(readDoc(base, {file:"../config"})).rejects.toThrow();
        const {nextOffset} = await readDoc(base, results[0]);
        expect(nextOffset).toBe(16000);
        expect(await readDoc(base, {file:"docs/Test",offset:nextOffset})).toMatchObject({markdown:"a",nextOffset:null});
        expect(global.fetch.mock.calls.map(([u])=>u.href)).toEqual(["docs/search-index.json","docs/Test.md","docs/Test.md"].map(s=>base+s));
    } finally { global.fetch = original; }
});
