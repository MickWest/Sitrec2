/** @jest-environment jsdom */
jest.mock("../src/Globals", () => ({
    Globals: {loadGeneration: 1}, Sit: {fps: 24},
    NodeMan: {iterate: visit => visit("track", {misb: [{}], hasRecordPTS() {}})},
}));
jest.mock("../src/MISBUtils", () => ({
    computeMisbSpans: () => ({pesSpanS: 1, utsSpanS: 1}),
    computeFpsAnalysis: () => ({valid: true, sitFpsDelta: 0.2, realFps: 30, pcrFps: 24}),
}));
jest.mock("../src/UpdateSitFrames", () => ({updateSitFrames: jest.fn()}));

import {EventManager} from "../src/CEventManager";
import {Globals, Sit} from "../src/Globals";
import {setupFpsMismatchDialog} from "../src/FpsMismatchDialog";

function openChoice() {
    EventManager.dispatchEvent("videoLoaded", {videoData: {frames: 30, framePTSus: [0, 1000000]}});
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.contains(document.activeElement)).toBe(true);
    return dialog.querySelector("button");
}

test("a replacement file and a changed scene invalidate the previous FPS choice", async () => {
    const old = openChoice();
    EventManager.dispatchEvent("fileDropped");
    expect(old.isConnected).toBe(false);
    old.click();
    const oldScene = openChoice();
    EventManager.removeAll();
    setupFpsMismatchDialog();
    expect(oldScene.isConnected).toBe(false);
    openChoice().click();
    Globals.loadGeneration++;
    await Promise.resolve();
    expect(Sit.fps).toBe(24);
    openChoice().click();
    await Promise.resolve();
    expect(Sit.fps).toBe(30);
});
