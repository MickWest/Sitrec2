/** @jest-environment jsdom */
jest.mock("../src/Globals", () => ({Globals: {validationMode: false}}));
jest.mock("../src/par", () => ({par: {paused: false}}));

import {debugLog} from "../src/DebugLog";
import {exportDebugLog} from "../src/ExportDebugLog";

const press = key => document.activeElement.dispatchEvent(
    new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
const buttons = () => [...document.querySelectorAll('[role="dialog"] button')];

beforeEach(() => {
    debugLog.clear();
    debugLog.capture("LOG", ["Sikorsky, California", {lat: 34.125, lng: -118.75}]);
    jest.spyOn(debugLog, "export").mockImplementation(() => {});
});

afterEach(() => {
    if (buttons().length) press("Escape");
    debugLog.clear();
    jest.restoreAllMocks();
});

test("including coordinates applies only to the current download", async () => {
    const optedIn = exportDebugLog();
    expect(buttons().map(b => b.textContent)).toEqual([
        "Remove coordinates and download", "Include coordinates this time", "Cancel",
    ]);
    expect(document.activeElement).toBe(buttons()[0]);
    press("ArrowDown");
    press("Enter");
    await optedIn;

    const next = exportDebugLog();
    expect(document.activeElement).toBe(buttons()[0]);
    press("Enter");
    await next;
    expect(debugLog.export.mock.calls).toEqual([[{stripCoordinates: false}], [{stripCoordinates: true}]]);
});

test("Cancel and Escape download nothing", async () => {
    const cancel = exportDebugLog();
    buttons()[2].click();
    await cancel;
    const dismiss = exportDebugLog();
    press("Escape");
    await dismiss;
    expect(buttons()).toHaveLength(0);
    expect(debugLog.export).not.toHaveBeenCalled();
});

test("an empty buffer goes directly to the existing empty or disabled notice", async () => {
    debugLog.clear();
    await exportDebugLog();
    expect(buttons()).toHaveLength(0);
    expect(debugLog.export).toHaveBeenCalledWith();
});
