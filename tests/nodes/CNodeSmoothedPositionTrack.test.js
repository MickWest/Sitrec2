import {Vector3} from "three";
import {setGlobalDateTimeNode, setNodeMan, setSit} from "../../src/Globals";
import {CNodeManager} from "../../src/nodes/CNodeManager";
import {CNodeArray} from "../../src/nodes/CNodeArray";
import {CNodeSwitch} from "../../src/nodes/CNodeSwitch";
import {CNodeSmoothedPositionTrack} from "../../src/nodes/CNodeSmoothedPositionTrack";
import {CNodeLOSFitAnalysisResult} from "../../src/nodes/CNodeLOSFitAnalysisResult";
import {connectTraverseOutput} from "../../src/TraverseOutput";

let nodeMan;
beforeEach(() => {
    nodeMan = new CNodeManager();
    setNodeMan(nodeMan);
    setSit({frames: 101, fps: 30, simSpeed: 1});
});
function source(id = "source") {
    return new CNodeArray({id, array: Array.from({length: 101}, (_, f) => ({position: new Vector3(f, 50 * Math.sin(f / 5), 100)}))});
}

function sparseClockFixture(mode = "pts", matchingSource = true, baked = true) {
    const epoch = Date.UTC(2026, 0, 1);
    setGlobalDateTimeNode({getStartTimeValue: () => epoch});
    const raw = source();
    const data = new CNodeArray({id: "sparseData", array: [0, 10, 20].map(x => ({position: new Vector3(x, 0, 0)}))});
    data.misb = [[], [], []];
    data.getTime = i => epoch + 1000 + i * 100;
    data.getRecordPTSms = i => i * 100;
    data.isTerrainDependent = () => !baked;
    data.isValid = () => true;
    data.getPosition = i => data.array[i].position.clone();
    raw.pairingInfo = {mode, misbNode: matchingSource ? data : {}};
    const video = new CNodeArray({id: "video", array: [0]});
    // A dropped frame at frame 2; absolute transport origin is deliberately nonzero.
    video.videoData = {framePTSus: [120000000, 120050000, 120150000, 120200000]};
    const smooth = new CNodeSmoothedPositionTrack({id: "smooth", source: raw, method: "spline", dataTrack:data});
    return {smooth, data};
}

test.each([true, false])("sparse spline follows source PES timing with uneven video intervals (baked=%s)", baked => {
    const {smooth} = sparseClockFixture("pts", true, baked);
    expect([0, 1, 2, 3].map(f => smooth.p(f).x)).toEqual([0, 5, 15, 20]);
});

test("sparse PES spline applies fractional manual and track start offsets on the video clock", () => {
    const {smooth, data} = sparseClockFixture();
    setSit({frames: 101, fps: 30, simSpeed: 2});
    data.timeOffset = 1 / 30;
    data.getTrackStartTimeOffsetSeconds = () => 0.5 / 30;
    expect(smooth.p(0).x).toBeCloseTo(10, 9);
    expect(smooth.p(1).x).toBeCloseTo(17.5, 9);
});

test.each([["uts", true], ["pts", false]])("sparse spline retains UTC timing for mode=%s matchingSource=%s", (mode, matching) => {
    const {smooth, data} = sparseClockFixture(mode, matching);
    data.timeOffset = 0.1;
    expect(smooth.p(0).x).toBe(0);
    expect(smooth.p(30).x).toBeCloseTo(10, 9);
});

test.each(["none", "moving", "savgol", "sliding"])("restores %s over a previously materialized default", method => {
    const raw = source();
    const first = new CNodeSmoothedPositionTrack({id: "first", source: raw, method: "savgol", window: 20});
    first.method = method;
    const saved = JSON.parse(JSON.stringify(first.modSerialize()));
    const restored = new CNodeSmoothedPositionTrack({id: "restored", source: raw, method: "savgol", window: 20});
    restored.p(30);
    restored.modDeserialize(saved);
    expect(restored.method).toBe(method);
    expect(restored.p(30).distanceTo(first.p(30))).toBeLessThan(1e-9);
});

test("old saves without a method retain their configured default", () => {
    const node = new CNodeSmoothedPositionTrack({id: "smooth", source: source(), method: "moving", window: 20});
    node.modDeserialize({visible: true});
    expect(node.method).toBe("moving");
});

test("all traverse output consumers agree, and a saved exact snapshot bypasses filtering", () => {
    const raw = source();
    const los = new CNodeArray({id: "los", array: Array.from({length: 101}, () => ({
        position: new Vector3(6378137, 0, 0), heading: new Vector3(0, 1, 0),
    }))});
    const snapshot = new CNodeLOSFitAnalysisResult({id: "snapshot", LOS: los});
    const track = new Float64Array(61 * 3);
    for (let f = 0; f < 61; f++) {
        track[3 * f] = 1000 + f;
        track[3 * f + 1] = 100 * Math.sin(f / 10);
        track[3 * f + 2] = 100;
    }
    snapshot.setAnalysisTrack(track, 0, 0, 20, "Selected result");
    const restored = new CNodeLOSFitAnalysisResult({id: "restored", LOS: los});
    restored.modDeserialize(JSON.parse(JSON.stringify(snapshot.modSerialize())));
    const selector = new CNodeSwitch({id: "LOSTraverseSelectTrack", inputs: {raw, exact: restored}, default: "raw"});
    const output = new CNodeSmoothedPositionTrack({id: "traverseSmoothedTrack", source: selector, method: "moving", window: 20});
    const display = new CNodeSmoothedPositionTrack({id: "traverseDisplayTrack", source: raw, method: "none"});
    display.addInput("track", selector);
    display.recalculateCascade = jest.fn();
    const graph = new CNodeSmoothedPositionTrack({id: "targetDistanceGraph_GenericJetGraph_Munge", source: raw, method: "none"});
    graph.addInput("targetTrack", selector);
    graph.recalculateCascade = jest.fn();
    connectTraverseOutput(nodeMan);
    expect(display.in.track).toBe(output);
    expect(graph.in.targetTrack).toBe(output);
    output.exportTrackCSV = jest.fn(() => "same output");
    expect(selector.exportTrackCSV(true)).toBe("same output");
    expect(output.p(30).distanceTo(raw.p(30))).toBeGreaterThan(1);
    selector.choice = "exact";
    output.recalculate();
    for (const f of [0, 19, 20, 21, 30, 79, 80, 81, 100]) {
        expect(output.p(f).distanceTo(restored.p(f))).toBeLessThan(1e-9);
    }
    // The user's nonzero window still applies after leaving the exact result.
    selector.choice = "raw";
    output.recalculate();
    expect(output.p(30).distanceTo(raw.p(30))).toBeGreaterThan(1);
});

test.each(["catmull","spline","timed"])("%s playback and export reach the final sample even with a partial last interval", method => {
    const raw = new CNodeArray({id:"original", array: Array.from({length:100}, (_, f) => ({
        position: new Vector3(6000000+f*2, f*3, -f), time: f,
    }))});
    const smooth = new CNodeSmoothedPositionTrack({id:"smooth", source:raw, method, window:0,
        intervals:10, tension:.5, copyData:true});
    for (const f of [0,1,10,17,40,80,90,98,99]) {
        expect(smooth.p(f).distanceTo(raw.p(f))).toBeLessThan(1e-7);
        expect(smooth.array[f].position).toEqual(smooth.p(f));
        expect(smooth.v(f).time).toBe(f);
    }
});

test("timed interpolation reproduces acceleration at uneven record times with dropped video frames", () => {
    const {smooth, data} = sparseClockFixture();
    smooth.method = "timed";
    data.getRecordPTSms = i => [0,50,200][i];
    data.array[1].position.x = 1;
    data.array[2].position.x = 16;
    [0,1,9,16].forEach((x,f) => expect(smooth.p(f).x).toBeCloseTo(x,10));
});

test("the timed smoother follows a frame-relative track's fixed start on a clock change", () => {
    const {smooth, data}=sparseClockFixture("uts");
    smooth.method="timed";
    smooth.in.source.fixedStartTime=data.getTime(0);
    // 50 ms is one frame at 1.5x and halfway between the first two fixes.
    data.timeOffset=.05;
    setSit({frames:101, fps:30, simSpeed:1.5});
    expect(smooth.p(0).x).toBeCloseTo(5,9);
    setGlobalDateTimeNode({getStartTimeValue:()=>data.getTime(1)+5000});
    smooth.recalculate();
    expect(smooth.p(0).x).toBeCloseTo(5,9);
    expect(smooth.p(1).x).toBeCloseTo(10,9);
});

test("duplicate video timestamps use the last valid fix without changing source rows", () => {
    const {smooth,data}=sparseClockFixture();
    smooth.method="timed";
    data.getRecordPTSms=i=>[0,0,200][i];
    expect(smooth.p(0).x).toBe(10);
    expect(smooth.p(2).x).toBeCloseTo(17.5,9);
    expect(data.array[1].position.x).toBe(10);
});

test.each(["none", "moving", "movingPolyEdge", "savgol", "timed", "spline"])(
    "%s reads both position and frame data at the adjusted track time", method => {
        const raw = source();
        raw.array.forEach(({position}, f) => {
            position.set(6000000 + 12 * f, 3 * f, -f);
            raw.array[f].time = f;
        });
        const sample = raw.getValue.bind(raw);
        let shift = 2.5;
        raw.getTimeOffsetFrames = () => shift;
        raw.getValue = f => sample(f + raw.getTimeOffsetFrames());
        const smooth = new CNodeSmoothedPositionTrack({id:"smooth", source:raw, method,
            window:9, intervals:10, copyData:true});
        for (shift of [2.5, -2, 0]) {
            smooth.recalculate();
            for (const f of [24, 40, 67]) {
                expect(smooth.p(f).distanceTo(raw.p(f))).toBeLessThan(1e-6);
                expect(smooth.v(f).time).toBe(raw.v(f).time);
            }
        }
    });

test.each(["pts", "uts"])("optional jitter reduction uses seconds on the %s clock and survives restoration", mode => {
    const {smooth, data} = sparseClockFixture(mode);
    data.array = [0,13,17,33,40].map(x=>({position:new Vector3(x,0,0)}));
    data.misb = data.array.map(()=>[]);
    data.getTime = i => Date.UTC(2026,0,1) + i*100;
    nodeMan.get("video").videoData.framePTSus = Array.from({length:13},(_,i)=>75000000+100000*i/3);
    smooth.method = "timed";
    expect(smooth.p(3).x).toBeCloseTo(13);
    smooth.jitterSeconds = 1;
    smooth.recalculate();
    const filtered = smooth.p(3).x, saved = JSON.parse(JSON.stringify(smooth.modSerialize()));
    // Quadratic motion is preserved, so the asymmetric noise can leave
    // a small curvature. Require the first error to fall by at least 80%.
    expect(Math.abs(filtered - 10)).toBeLessThan(.6);
    expect(parseFloat(smooth.jitterShift)).toBeGreaterThan(2);
    expect(smooth.p(0).x).toBe(0);
    expect(smooth.p(12).x).toBeCloseTo(40);
    smooth.jitterSeconds = 0;
    smooth.recalculate();
    expect(smooth.p(3).x).toBeCloseTo(13);
    smooth.modDeserialize(saved);
    expect(smooth.jitterSeconds).toBe(1);
    expect(smooth.p(3).x).toBeCloseTo(filtered,9);
    expect(data.array[1].position.x).toBe(13);
});

test.each([false, true])("invalid traverse flags survive the switch and smoothing, copyData=%s", copyData => {
    const raw = source();
    raw.array[45].bad = true;
    const selector = new CNodeSwitch({id: "selected", inputs: {raw}, default: "raw"});
    const output = new CNodeSmoothedPositionTrack({id: "traverse", source: selector, method: "moving", window: 4, copyData});
    expect(output.v(45).bad).toBe(true);
    expect(output.v(46).bad).toBeFalsy();
    expect(output.p(45).isVector3).toBe(true);
});

test("one-frame sliding smoothing preserves every position including the final interval", () => {
    const raw = new CNodeArray({id: "quadratic", array: Array.from({length: 10},
        (_, f) => ({position: new Vector3(f ** 2, 0, 0)}))});
    const smoothed = new CNodeSmoothedPositionTrack({id: "smooth", source: raw, method: "sliding", window: 1});
    expect(smoothed.p(9).x).toBe(81);
    for (let f = 0; f < 10; f++) expect(smoothed.p(f).x).toBe(f ** 2);
});
