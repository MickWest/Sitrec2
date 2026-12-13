import {pauseFor} from "./YieldToBrowser";

// The initial track settings can describe the tab before Chrome makes room
// for its sharing bar. Use the intrinsic size of the frames we actually draw.
// Wait through the first resize animation, with a bound for a moving window.
export async function browserVideoSize(video, track) {
    const started = performance.now();
    let last, changedAt;
    for (;;) {
        if (track.readyState === "ended") throw new Error("Window sharing ended before recording started.");
        const {videoWidth: width, videoHeight: height} = video;
        const now = performance.now();
        const size = [width, height, window.innerWidth, window.innerHeight].join("x");
        if (last !== size) {
            last = size;
            changedAt = now;
        }
        const timedOut = now - started >= 3000;
        if (timedOut || (now - started >= 500 && now - changedAt >= 250)) {
            if (width && height) return {width: Math.ceil(width / 2) * 2, height: Math.ceil(height / 2) * 2};
            if (timedOut) throw new Error("The shared window did not supply a video frame.");
        }
        await pauseFor(32);
    }
}

// The encoder raster stays fixed. If the user resizes the window or the
// sharing bar changes again, fit the entire frame without stretching it.
export function drawBrowserVideoFrame(ctx, video) {
    const {width, height} = ctx.canvas;
    const {videoWidth, videoHeight} = video;
    if (!videoWidth || !videoHeight) throw new Error("The shared window has no video frame.");
    const scale = Math.min(width / videoWidth, height / videoHeight);
    const w = Math.round(videoWidth * scale), h = Math.round(videoHeight * scale);
    if (w !== width || h !== height) {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(video, Math.floor((width - w) / 2), Math.floor((height - h) / 2), w, h);
}
