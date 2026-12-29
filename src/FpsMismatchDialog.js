// Frame-rate-mismatch dialog — fires once per session when a loaded
// TS / video file has a labeled frame rate (from PES PTS spacing or
// container metadata) that disagrees with the real-time frame rate
// (derived from KLV UnixTimeStamp span). Lets the user pick which
// fps Sitrec should use, with a recommended default plus rationale.
//
// Why this exists: tactical / live-feed encoders sometimes write PES
// PTS values at a different cadence than the camera's actual capture
// rate (e.g. ffmpeg `-r N` without an `fps=N` filter). The result is
// three different "frame rate" values in a single file:
//   1. TS metadata header fps (often a default like 12)
//   2. PES-PTS-derived fps (the encoder's *configured* output rate)
//   3. KLV-UTS-derived fps (the *actual* real-world capture rate)
// Sitrec uses Sit.fps to convert frame indices to real-time, so the
// right value to pick is #3 — frames per real second of wall-clock —
// because that's the rate the video actually plays at and the rate
// MISB tracks are sampled at. Picking #2 makes the platform marker
// stop partway through the video; picking #1 makes it stop at
// ~40 % (the symptom that prompted this dialog).
//
// The dialog is the same visual pattern as showImageChoiceDialog in
// DragDropHandler.js — buttons stacked vertically, dark theme, modal
// overlay — so users see a consistent style.

import { EventManager } from "./CEventManager";
import {captureModalKeyboard} from "./ModalKeyboard";
import { Globals, Sit, NodeMan } from "./Globals";
import { updateSitFrames } from "./UpdateSitFrames";
import { computeMisbSpans, computeFpsAnalysis } from "./MISBUtils";
import { snapFps } from "./FrameRates";

let dismissChoice;
let _videoReady = false;
let _videoData = null;
let _shownForCurrentFile = false;

// Reset when a new file is dropped so the dialog can fire on the
// next mismatched file in the same session.
function resetState() {
    dismissChoice?.();
    _videoReady = false;
    _videoData = null;
    _shownForCurrentFile = false;
}

function onVideoLoaded(data) {
    if (_videoData !== data?.videoData) resetState();
    _videoReady = true;
    _videoData = data?.videoData;
    tryShow();
}

// EventManager drops its listeners during scene teardown. A pending choice
// belongs to the previous video, even if the next file has the same name.
export function setupFpsMismatchDialog() {
    resetState();
    EventManager.addEventListener("fileDropped", resetState);
    EventManager.addEventListener("videoLoaded", onVideoLoaded);
    EventManager.addEventListener("filesParsed", tryShow);
}

setupFpsMismatchDialog();

// Find any node that quacks like a CNodeMISBDataTrack. We can't
// import the class without risking a circular dependency, so duck-
// type on hasRecordPTS + a misb array.
function findMISBNode() {
    let found = null;
    if (!NodeMan || typeof NodeMan.iterate !== "function") return null;
    NodeMan.iterate((id, node) => {
        if (found) return;
        if (typeof node.hasRecordPTS === "function" && Array.isArray(node.misb) && node.misb.length > 0) {
            found = node;
        }
    });
    return found;
}

// computeMisbSpans + computeFpsAnalysis live in MISBUtils.js so the
// timing-analysis report and this dialog share a single implementation.

function tryShow() {
    if (_shownForCurrentFile) return;
    if (!_videoReady || !_videoData) return;

    const frames = _videoData.frames || _videoData.videoFrames;
    if (!frames || frames < 2) return;

    const misbNode = findMISBNode();
    if (!misbNode) return; // KLV not parsed yet, retry on next event

    const klvSpans = computeMisbSpans(misbNode.misb);
    if (klvSpans == null || !(klvSpans.pesSpanS > 0)) return;

    if (!_videoData.framePTSus || _videoData.framePTSus.length < 2) return;
    const ptsArr = _videoData.framePTSus;
    const videoPesSpan = (ptsArr[ptsArr.length - 1] - ptsArr[0]) / 1e6;

    const fpsAnalysis = computeFpsAnalysis({
        videoFrameCount: frames,
        videoPesSpanS: videoPesSpan,
        klvUtsSpanS: klvSpans.utsSpanS,
        klvPesSpanS: klvSpans.pesSpanS,
        currentSitFps: Sit.fps,
    });
    if (!fpsAnalysis.valid) return;

    // Compare to *current* Sit.fps, not pcrFps — what matters is
    // whether Sitrec is using the right fps, not whether two
    // measurements agree.
    if (fpsAnalysis.sitFpsDelta < 0.01) return;

    _shownForCurrentFile = true;
    const video = _videoData;
    const generation = Globals.loadGeneration;
    const labeledFps = Sit.fps;
    showFpsChoiceDialog({
        frames,
        klvUtsSpan: klvSpans.utsSpanS,
        realFps: fpsAnalysis.realFps,
        labeledFps,
        pcrFps: fpsAnalysis.pcrFps,
    })
        .then((chosen) => {
            if (video !== _videoData || generation !== Globals.loadGeneration) return;
            if (chosen != null && chosen > 0 && chosen !== Sit.fps) {
                console.log(`[FpsMismatchDialog] User chose Sit.fps = ${chosen} (was ${Sit.fps})`);
                Sit.fps = chosen;
                Sit.fpsOverride = chosen;
                updateSitFrames();
            }
        })
        .catch(() => { /* dialog dismissed without a choice */ });
}

function showFpsChoiceDialog({ frames, klvUtsSpan, realFps, labeledFps, pcrFps }) {
    return new Promise((resolve) => {
        const overlay = document.createElement("div");
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0, 0, 0, 0.5); z-index: 10000;
            display: flex; align-items: center; justify-content: center;
        `;

        const modal = document.createElement("div");
        modal.style.cssText = `
            background: #2a2a2a; border-radius: 8px; padding: 20px;
            box-sizing: border-box; min-width: min(520px, 96vw); max-width: min(680px, 96vw);
            max-height: 94vh; overflow: auto; overflow-wrap: anywhere;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
            font-family: Arial, sans-serif; color: white;
        `;

        const title = document.createElement("h3");
        title.textContent = "Frame Rate Mismatch Detected";
        title.style.cssText = "margin: 0 0 10px 0; font-size: 18px; color: #fff;";

        const recReal = snapFps(realFps);
        const recLabeled = snapFps(labeledFps);
        const recPcr = pcrFps ? snapFps(pcrFps) : null;

        const explanation = document.createElement("div");
        explanation.style.cssText = "margin: 0 0 16px 0; font-size: 13px; color: #ccc; line-height: 1.5;";
        explanation.innerHTML = `
            This file's video and KLV metadata report different frame rates:
            <ul style="margin: 8px 0; padding-left: 20px;">
                <li><b>${recReal}</b> fps from KLV UnixTimeStamp (real-time wall-clock anchor)</li>
                ${recPcr && Math.abs(recPcr - recReal) / recReal > 0.01
                    ? `<li><b>${recPcr}</b> fps from PES PTS spacing (encoder's labeled output rate)</li>` : ""}
                <li><b>${recLabeled}</b> fps current Sit.fps (auto-detected from container/decoder)</li>
            </ul>
            Encoder PTS-cadence misconfigurations (e.g. <code>ffmpeg -r N</code> without
            <code>fps=N</code>) write timestamps at one rate while the camera captures at another.
            The <b>${recReal} fps</b> value derived from KLV UTS is the real-time rate the source
            actually captured at — that's what aligns the platform track to the full video timeline.
            <br><br>
            You can change this later in the <b>Time / FPS</b> menu.
        `;

        const buttonStyle = `
            padding: 10px 16px; border: none; border-radius: 4px; cursor: pointer;
            font-size: 14px; margin: 4px 0; width: 100%; text-align: left;
        `;

        const makeButton = (label, sub, fps, recommended) => {
            const btn = document.createElement("button");
            btn.style.cssText = buttonStyle + (recommended
                ? "background: #1976d2; color: white;"
                : "background: #555; color: white;");
            btn.innerHTML = `<b>${recommended ? "★ " : ""}${label}</b><br><span style="font-size: 12px; opacity: 0.85;">${sub}</span>`;
            btn.onclick = () => finish(fps);
            return btn;
        };

        modal.appendChild(title);
        modal.appendChild(explanation);

        // Recommended first.
        modal.appendChild(makeButton(
            `Use ${recReal} fps (recommended)`,
            `Real-time fps from KLV UnixTimeStamp — aligns platform track to the full video.`,
            recReal,
            true
        ));

        if (recPcr && Math.abs(recPcr - recReal) / recReal > 0.01) {
            modal.appendChild(makeButton(
                `Use ${recPcr} fps`,
                `PES-PTS-derived fps — what the encoder labeled, not real time.`,
                recPcr,
                false
            ));
        }

        if (Math.abs(recLabeled - recReal) / recReal > 0.01 &&
            (!recPcr || Math.abs(recLabeled - recPcr) / recPcr > 0.01)) {
            modal.appendChild(makeButton(
                `Keep ${recLabeled} fps (current)`,
                `Auto-detected from container or decoder — may be a default.`,
                recLabeled,
                false
            ));
        }

        // Cancel = leave Sit.fps unchanged.
        const cancelButton = document.createElement("button");
        cancelButton.textContent = "Decide later";
        cancelButton.style.cssText = buttonStyle + "background: #757575; color: white; text-align: center;";
        const finish = value => {
            if (dismissChoice !== cancel) return;
            dismissChoice = undefined;
            releaseKeys();
            overlay.remove();
            resolve(value);
        };
        const cancel = () => finish(null);
        cancelButton.onclick = cancel;
        modal.appendChild(cancelButton);

        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        modal.setAttribute("aria-label", title.textContent);
        dismissChoice = cancel;
        const releaseKeys = captureModalKeyboard(modal, {onCancel: cancel});
    });
}
