// Pauses for long jobs (searches, analyses, video decoding and export) that must keep
// going when the user looks at another tab.
//
// A browser holds back timers in a hidden tab. Chrome runs a setTimeout there at most once a
// second, and after the tab has been hidden for five minutes at most once a minute. A long
// job that pauses between steps with setTimeout(0) therefore crawls, then nearly stops, as
// soon as its tab is not in front: a Match Skyline search that takes 16 s in front took
// 753 s behind another tab. A message on a MessageChannel is not a timer, so a hidden tab
// does not hold it back.
//
// This file imports nothing: it is also copied unbundled to tools/src/ (for the tools that
// use MediabunnyExporter.js), so keep it that way.

/**
 * Let the browser run its other work (input, drawing, decoder and network callbacks), then
 * go on. It is a whole task, not a microtask, and a hidden tab does not slow it.
 *
 * It does not use scheduler.yield(): that gives the job's own next step a higher priority
 * than other waiting tasks, so a job that pauses while it waits for an encoder or a decoder
 * could keep their callbacks waiting. A message waits its turn behind them.
 * @returns {Promise<void>}
 */
export function yieldToBrowser() {
    // Node: setImmediate is the same boundary. A MessageChannel kept between calls is an
    // open handle that keeps a test runner from closing.
    if (globalThis.process?.versions?.node && typeof globalThis.setImmediate === "function") {
        return new Promise((resolve) => globalThis.setImmediate(resolve));
    }
    if (typeof MessageChannel === "undefined") {
        return new Promise((resolve) => setTimeout(resolve, 0));
    }
    return new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
            channel.port1.close();
            channel.port2.close();
            resolve();
        };
        channel.port2.postMessage(0);
    });
}

/**
 * Wait about `ms` milliseconds between two checks of something that another part of the
 * browser is doing (a decoder, a download). In a tab in front this is an ordinary timer. In
 * a hidden tab, where that timer could be held back for up to a minute, it lets the browser
 * work in short turns until the time has passed. That keeps the page busy while it waits,
 * so use it only for short waits inside a job that is already working, not for a long idle
 * wait.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export async function pauseFor(ms) {
    if (globalThis.document?.visibilityState !== "hidden") {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
    const end = performance.now() + ms;
    do {
        await yieldToBrowser();
    } while (performance.now() < end);
}
