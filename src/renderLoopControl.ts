type NodeLike = {
    isController?: boolean;
    update?: unknown;
    updateWhilePaused?: boolean;
};

type NodeListEntry = {
    data?: NodeLike;
};

type NodeList = Record<string, NodeListEntry> | undefined | null;

type SleepAnimationLoopArgs = {
    hidden: boolean;
    paused: boolean;
    renderOne: boolean | number | undefined;
    nodeList: NodeList;
    forceRender?: boolean;
};

// rAF timestamps can land a fraction of a millisecond before a 60/30 Hz
// deadline. Accept that small rounding/jitter window without moving the clock
// to the callback: advancing whole periods keeps long playback in phase.
export const DISPLAY_FRAME_TOLERANCE_MS = 0.5;

export function frameClockStep(now: number, origin: number, interval: number, tolerance = 0): {
    due: boolean; time: number; elapsed: number; delay: number;
} {
    const periods = Math.max(0, Math.floor((now - origin + tolerance) / interval));
    return {due: periods > 0, time: origin + periods * interval, elapsed: periods * interval,
        delay: Math.max(0, origin + interval - now)};
}

export function renderCadence({renderFps, sourceFps, adaptiveFps, playing, logicTime, renderTime, scrubbing}: {
    renderFps: number; sourceFps: number; adaptiveFps: number; playing: boolean;
    logicTime: number; renderTime: number; scrubbing?: boolean;
}): {interval: number; origin: number} {
    // The pointer supplies the playhead. Draw between source ticks without
    // changing the playback clock or the user's saved frame rate limit.
    if (scrubbing) return {interval: 1000 / Math.max(60, renderFps), origin: renderTime};
    // A 30 Hz cap includes 29.97 Hz video. Sharing the logic clock prevents
    // a draw just before the next source frame, followed by a skipped frame.
    // Higher display rates still render between source frames as before.
    const sourceClock = playing && renderFps <= sourceFps * 1.01;
    return {interval: 1000 / (sourceClock ? Math.min(renderFps, sourceFps, adaptiveFps) : renderFps),
        origin: sourceClock ? logicTime : renderTime};
}

export function hasPausedBackgroundWork(nodeList: NodeList): boolean {
    if (!nodeList) {
        return false;
    }

    for (const entry of Object.values(nodeList)) {
        const node = entry.data;
        if (!node?.isController && node.update !== undefined && node.updateWhilePaused) {
            return true;
        }
    }

    return false;
}

export function shouldSleepAnimationLoop({hidden, paused, renderOne, nodeList, forceRender}: SleepAnimationLoopArgs): boolean {
    // Debug/MCP override: never sleep, even when the tab is hidden, so the render
    // loop keeps running and terrain LOD subdivision / tile loading / etc. proceed
    // while the scene is inspected via the bridge in a backgrounded tab.
    if (forceRender) {
        return false;
    }

    // A hidden tab (background tab / minimised window) can't be seen, so sleep — the
    // visibilitychange handler re-arms + wakes the loop when it becomes visible again.
    if (hidden) {
        return true;
    }

    // An explicitly-requested render (renderOne) must ALWAYS run — the user changed something
    // (toggled a layer, FOV, fullscreen, …) and expects to see it.
    if (renderOne) {
        return false;
    }

    // A VISIBLE tab does its work regardless of OS window focus: stay awake while paused if any
    // node still needs background updates (terrain LOD subdivision, video decode). Those producers
    // self-disable updateWhilePaused once they settle (see CNodeTerrainUI / CNodeBuildings3DTiles),
    // so an idle paused tab still sleeps. NOTE: this relies on hasPausedBackgroundWork() eventually
    // returning false — a node that sets updateWhilePaused permanently would keep a visible tab
    // awake forever. (We do NOT gate on window focus: doing so froze finite terrain-tile loading on
    // a visible-but-unfocused window, leaving tiles missing until the user interacted.)
    return paused && !hasPausedBackgroundWork(nodeList);
}
