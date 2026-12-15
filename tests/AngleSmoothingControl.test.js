import {AngleSmoothingControl} from "../src/AngleSmoothingControl";
import {estimateVideoAngles} from "../src/analysis/EstimateVideoAngles";
import {withUnfilteredAnalysisAngles} from "../src/AnalysisAngleSmoothing";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {NodeMan, setFileManager, setNodeMan, setSit} from "../src/Globals";
import {EventManager} from "../src/CEventManager";

jest.mock("../src/analysis/EstimateVideoAngles", () => ({estimateVideoAngles: jest.fn()}));

class GUI {
    add(object, key) {
        return {
            domElement: {before() {}},
            name() { return this; }, listen() { return this; }, disable() { return this; }, tooltip() { return this; },
            onChange(fn) { this.changed = fn; return this; },
            setValue(value) { object[key] = value; this.changed?.(value); },
            updateDisplay() {},
        };
    }
}

let control, source;
beforeEach(() => {
    jest.useFakeTimers();
    setNodeMan(new CNodeManager());
    setFileManager({removeExportButton() {}});
    setSit({fps: 30, frames: 900, lat: 0, lon: 0});
    source = {chunks: [{}], config: {}, framePTSus: [0]};
    NodeMan.add("video", {fileName: "other.ts_h264_256.h264", videoData: {...source}});
    NodeMan.add("video2", {fileName: "example.ts_h264_256.h264", videoData: source});
    const misb = {sourceFile: "example.ts_klv_257.klv", pesPTSus: Array.from({length: 150}, (_, i) => i * 200000)};
    control = new AngleSmoothingControl({id: "angleWindow", desc: "Angles", end: 1000}, new GUI(),
        {trackDataNode: {misb}});
    control.recalculateCascade = jest.fn();
    estimateVideoAngles.mockReset().mockResolvedValue(90);
});

afterEach(() => {
    control.dispose();
    jest.useRealTimers();
});

test("checks the matching source only, then keeps the saved estimate and legacy manual values", async () => {
    expect(control.value).toBe(120);
    await jest.advanceTimersByTimeAsync(300);
    expect(estimateVideoAngles.mock.calls[0][0]).toBe(source);
    const saved = control.modSerialize();
    expect(saved).toMatchObject({auto: true, value: 90, pending: false});
    control.modDeserialize({value: 120});
    expect(control.modSerialize()).toMatchObject({auto: false, value: 120});
    control.modDeserialize(saved);
    EventManager.dispatchEvent("videoAvailabilityChanged", {});
    await jest.advanceTimersByTimeAsync(300);
    expect(estimateVideoAngles).toHaveBeenCalledTimes(1);
    expect(control.value).toBe(90);
});

test("a failed video check keeps decoder details out of the debug log", async () => {
    estimateVideoAngles.mockRejectedValueOnce(new Error("Decoder failed for personal-recording.ts"));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
        await jest.advanceTimersByTimeAsync(300);
        expect(control.status).toBe("Video check failed");
        expect(warn.mock.calls).toEqual([["Angle smoothing: video check failed."]]);
    } finally {
        warn.mockRestore();
    }
});

test("manual slider edits cancel a pending estimate, including a late reply", async () => {
    let finish;
    estimateVideoAngles.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await jest.advanceTimersByTimeAsync(300);
    const signal = estimateVideoAngles.mock.calls[0][3];
    control.guiEntry.setValue(37);
    expect(signal.aborted).toBe(true);
    finish(120);
    await jest.advanceTimersByTimeAsync(300);
    expect(control.modSerialize()).toMatchObject({auto: false, value: 37});
    control.recalculateEstimate();
    await jest.advanceTimersByTimeAsync(300);
    expect(control.modSerialize()).toMatchObject({auto: true, value: 90});
});

test("playback updates wait for traverse analysis to restore its window", async () => {
    const los = {smoothingKind: "column", degrees: true, in: {smooth: control}};
    await withUnfilteredAnalysisAngles(los, async () => {
        await jest.advanceTimersByTimeAsync(500);
        expect(control.value).toBe(0);
    });
    expect(control.value).toBe(120);
    await jest.advanceTimersByTimeAsync(150);
    expect(control.value).toBe(90);
});
