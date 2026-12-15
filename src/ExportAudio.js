import {timedAudio, videoViews} from "./VideoTiming";

// A render starts silent. Bind each choice to this recording, not the slot
// number, so loading a replacement cannot inherit a check mark.
export function audioChoices(nodes) {
    return videoViews(nodes).flatMap((view, index) => {
        const handler = view?.videoData?.audioHandler;
        if (!handler) return [];
        const name = String(view.fileName || "").split(/[?#]/)[0].split(/[\\/]/).pop();
        const state = [view.visible === false && "hidden", handler.isMuted && "muted"].filter(Boolean);
        const label = ["V" + (index + 1), name, ...state].filter(Boolean).join(" · ");
        return [{handler, label, selected: false, primary: index === 0}];
    });
}

export function selectedAudio(choices, target) {
    return new WeakSet(choices.filter(c => c.selected && (target !== "source" || c.primary))
        .map(c => c.handler));
}

// A source-video export has already converted project frames to clip frames.
// Other targets use the project clock, including trims and compressed gaps.
export function exportAudioOptions(nodes, sit, plan, startFrame, selected, sourceOnly = false) {
    if (!selected || plan.playbackSpeed !== 1 || plan.pingPong || plan.loops !== 1 || plan.skippedDuplicateFrames) return {};
    const views = sourceOnly ? [nodes.get("video", false)] : videoViews(nodes);
    const chosen = views.filter(view => {
        const handler = view?.videoData?.audioHandler;
        return handler?.decodingComplete && selected.has(handler);
    });
    if (!chosen.length) return {};
    const audioDuration = plan.totalFrames / plan.fps;
    if (!sourceOnly) {
        const mix = timedAudio(chosen, sit, startFrame, audioDuration, plan.gaps);
        if (mix) return {audioChunks: mix.chunks};
    }
    const handler = chosen[0].videoData.audioHandler;
    const originalFps = handler.originalFps || plan.fps;
    return {audioBuffer: handler.getAudioBufferForExport(), originalFps,
        audioStartTime: startFrame / originalFps, audioDuration};
}
