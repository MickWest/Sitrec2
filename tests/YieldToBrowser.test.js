import {MessageChannel as NodeMessageChannel} from "node:worker_threads";
import {pauseFor, yieldToBrowser} from "../src/YieldToBrowser";

const immediateBefore = globalThis.setImmediate;
const channelBefore = globalThis.MessageChannel;
const documentBefore = globalThis.document;
afterEach(() => {
    globalThis.setImmediate = immediateBefore;
    globalThis.MessageChannel = channelBefore;
    globalThis.document = documentBefore;
    jest.useRealTimers();
    jest.restoreAllMocks();
});

/** Resolves in order: a yield must come after the microtasks queued with it. */
async function order(start) {
    const seen = [];
    const task = start().then(() => seen.push("task"));
    await Promise.resolve().then(() => seen.push("microtask"));
    expect(seen).toEqual(["microtask"]);
    await task;
    expect(seen).toEqual(["microtask", "task"]);
}

test("in Node it is a whole task (setImmediate), not a microtask, and makes no timer", async () => {
    const timer = jest.spyOn(globalThis, "setTimeout");
    await order(yieldToBrowser);
    expect(timer).not.toHaveBeenCalled();
});

test("in a browser it is a message, not a timer, and it closes both ports", async () => {
    // As in a page: no setImmediate.
    globalThis.setImmediate = undefined;
    const channels = [];
    globalThis.MessageChannel = class {
        constructor() {
            const channel = new NodeMessageChannel();
            jest.spyOn(channel.port1, "close");
            jest.spyOn(channel.port2, "close");
            channels.push(channel);
            return channel;
        }
    };
    const timer = jest.spyOn(globalThis, "setTimeout");
    await order(yieldToBrowser);
    // Two at once each get their own answer.
    await Promise.all([yieldToBrowser(), yieldToBrowser()]);
    expect(timer).not.toHaveBeenCalled();
    expect(channels.length).toBe(3);
    for (const channel of channels) {
        expect(channel.port1.close).toHaveBeenCalledTimes(1);
        expect(channel.port2.close).toHaveBeenCalledTimes(1);
    }
});

test("with neither, it falls back to a timer", async () => {
    jest.useFakeTimers();
    globalThis.setImmediate = undefined;
    globalThis.MessageChannel = undefined;
    let done = false;
    const task = yieldToBrowser().then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(jest.getTimerCount()).toBe(1);
    jest.runOnlyPendingTimers();
    await task;
    expect(done).toBe(true);
});

test("pauseFor in a tab in front is an ordinary timer", async () => {
    globalThis.document = {visibilityState: "visible"};
    jest.useFakeTimers();
    let done = false;
    const task = pauseFor(30).then(() => { done = true; });
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(29);
    await Promise.resolve();
    expect(done).toBe(false);
    jest.advanceTimersByTime(1);
    await task;
    expect(done).toBe(true);
});

test("pauseFor in a hidden tab waits the time without a timer", async () => {
    globalThis.document = {visibilityState: "hidden"};
    const timer = jest.spyOn(globalThis, "setTimeout");
    const started = performance.now();
    await pauseFor(25);
    expect(performance.now() - started).toBeGreaterThanOrEqual(25);
    expect(timer).not.toHaveBeenCalled();
});
