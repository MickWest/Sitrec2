import {GlobalDateTimeNode, Globals, incrementMainLoopCount, NodeMan, setRenderOne, Sit} from "./Globals";
import {GlobalScene, LocalFrame} from "./LocalFrame";
import {par} from "./par";
import {applyTimeline} from "./timeline/MenuTimeline";
import {waitForClipFrame} from "./VideoTiming";

// Only rendered exports own the scene. Recording the window still relies
// on the live animation loop. Always release in finally, including Abort.
export function beginVideoCapture({includeFrameSkipIndicator = false} = {}) {
    if (Globals.capturingVideo || Globals.scriptedVideoRendering || par.playbackLocked) {
        throw new Error("Another render or analysis is controlling playback.");
    }
    const {frame, time, paused} = par;
    const previousIndicator = Globals.showFrameSkipIndicator;
    Globals.showFrameSkipIndicator = includeFrameSkipIndicator;
    Globals.capturingVideo = true;
    par.paused = true;
    return () => {
        Globals.showFrameSkipIndicator = previousIndicator;
        Globals.capturingVideo = false;
        // A render-only tick may be the first live tick. Its cached frame
        // predates the export, and the nodes still hold the last output pose.
        Globals.lastNodeUpdateFrame = undefined;
        par.frame = frame;
        par.time = time;
        par.paused = paused;
        if (!Globals.scriptedVideoRendering) applyTimeline();
        setRenderOne(true);
    };
}

// Advance once for all views. Settle passes may intentionally repeat a
// source frame. The source frame can also move backwards or skip forward.
export async function prepareCaptureFrame(frame, settler = null, viewIds = null) {
    await updateCaptureScene(frame);
    if (settler && await settler.prepareTiles(frame, viewIds)) {
        // Refresh ground-dependent objects after tile arrivals. No view
        // needs drawing until all cameras are ready for this output frame.
        await updateCaptureScene(frame);
    }
}

async function updateCaptureScene(frame) {
    incrementMainLoopCount();
    par.frame = frame;
    par.time = frame / Sit.fps;
    GlobalDateTimeNode.update(frame);
    if (Sit.azSlider) {
        const {Frame2Az, Frame2El} = await import("./JetUtils");
        const {UpdatePRFromEA} = await import("./JetStuff");
        par.az = Frame2Az(frame);
        par.el = Frame2El(frame);
        UpdatePRFromEA();
    }
    // Match renderMain's order: advance the playhead, apply animation, then
    // update nodes. ScriptRenderer already samples before its camera overrides.
    if (!Globals.scriptedVideoRendering) applyTimeline();
    for (const {data: node} of Object.values(NodeMan.list)) {
        if (node.isController && !node.allowUpdate) continue;
        node.update?.(frame);
        if (node.videoData) await waitForClipFrame(node, frame);
    }
    GlobalScene.updateMatrixWorld(true);
    LocalFrame?.updateMatrixWorld(true);
}

export function drawCaptureView(view, frame, {viewportVideo = false, mayRepeat = false} = {}) {
    if (view.prepareCameraForFrame) {
        view.prepareCameraForFrame(frame);
        NodeMan.preRenderAll(view);
    }
    // The viewport movie and its preview follow each pane's playback quality.
    // Scope it to this draw so nested captures and other views stay separate.
    const previous = Globals.viewportVideoDraw;
    Globals.viewportVideoDraw = viewportVideo ? {view, mayRepeat} : null;
    try {
        view.renderCanvas(frame);
    } finally {
        Globals.viewportVideoDraw = previous;
    }
    for (const node of NodeMan.getPostRenderNodes()) node.postRender(view);
}
