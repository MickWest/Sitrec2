// Run a callback on the next animation frame, or after a timeout, whichever comes first.
//
// Chrome runs no requestAnimationFrame callbacks for a page that it does not draw: a hidden
// tab, or a window that is minimized, on another Space, or fully covered. A wait that checks
// only on animation frames then stops until the page is drawn again. The timer keeps such a
// wait going. While the page is drawn, the frame normally comes first, so the timing is the
// same as a plain requestAnimationFrame; the timer fires first only when one frame takes
// longer than timeoutMs. Chrome runs the timers of a hidden page at most once a second.

/**
 * Call `callback` once: on the next animation frame or after `timeoutMs`, whichever is first.
 * @param {function(): void} callback
 * @param {number} timeoutMs - time to wait for a frame before the timer calls `callback`
 * @returns {function(): void} cancel - stops the call if it has not happened yet
 */
export function requestFrameOrTimeout(callback, timeoutMs) {
    let done = false;
    let frameID = null;
    let timerID = null;

    const stop = () => {
        if (done) return false;
        done = true;
        if (timerID !== null) clearTimeout(timerID);
        if (frameID !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameID);
        return true;
    };
    const run = () => {
        if (stop()) callback();
    };

    timerID = setTimeout(run, timeoutMs);
    if (typeof requestAnimationFrame === "function") frameID = requestAnimationFrame(run);
    return () => { stop(); };
}
