/**
 * @jest-environment jsdom
 */
// Chrome runs no animation frames for a page that it does not draw (a hidden tab, a minimized
// or covered window). The load of a saved sitch waits for its video with
// waitForPendingActions(), and that wait checked only on animation frames, so the load stopped
// there: Globals.deserializing stayed true and the camera and object settings were not applied.

const fs = require('fs');
const vm = require('vm');
const babel = require('@babel/core');
const {requestFrameOrTimeout} = require('../src/frameOrTimeout');

// Animation frames that run only when the test says so: a page that Chrome does not draw.
let heldFrames;
beforeEach(() => {
    jest.useFakeTimers();
    heldFrames = new Map();
    let nextID = 1;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
        heldFrames.set(nextID, cb);
        return nextID++;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => heldFrames.delete(id));
});
afterEach(() => {
    jest.restoreAllMocks(); // first, so that the real timers then put back the real frame calls
    jest.useRealTimers();
});
function drawFrame() {
    const callbacks = [...heldFrames.values()];
    heldFrames.clear();
    callbacks.forEach(cb => cb());
}

describe('requestFrameOrTimeout', () => {
    test('calls back after the timeout when no frame comes', () => {
        const callback = jest.fn();
        requestFrameOrTimeout(callback, 500);
        jest.advanceTimersByTime(499);
        expect(callback).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(callback).toHaveBeenCalledTimes(1);
        expect(heldFrames.size).toBe(0); // the frame request is cancelled
    });

    test('calls back once, on the frame, when the frame comes first', () => {
        const callback = jest.fn();
        requestFrameOrTimeout(callback, 500);
        drawFrame();
        expect(callback).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(1000);
        expect(callback).toHaveBeenCalledTimes(1);
    });

    test('cancel stops the call', () => {
        const callback = jest.fn();
        const cancel = requestFrameOrTimeout(callback, 500);
        cancel();
        drawFrame();
        jest.advanceTimersByTime(1000);
        expect(callback).not.toHaveBeenCalled();
    });
});

describe('waitForPendingActions', () => {
    // The real method, run with its imports removed, as in viewMessageWrappedNotices.test.js.
    // Importing the module itself would pull in three/addons, which Jest cannot load.
    function harness(pendingActions) {
        const source = fs.readFileSync(require.resolve('../src/CustomManagerSerialize.js'), 'utf8');
        const code = babel.transformSync(source, {configFile: false, plugins: [() => ({visitor: {
            ImportDeclaration(p) { p.remove(); },
            ExportNamedDeclaration(p) { p.replaceWith(p.node.declaration); },
        }})]}).code;
        const Globals = {pendingActions};
        const context = {Globals, requestFrameOrTimeout, console};
        vm.createContext(context);
        vm.runInContext(code + ';globalThis.methods = serializeMethods;', context);
        return {wait: () => context.methods.waitForPendingActions(), Globals};
    }

    test('finishes when no frames are drawn', async () => {
        const {wait, Globals} = harness(1);
        let finished = false;
        wait().then(() => { finished = true; });

        await jest.advanceTimersByTimeAsync(2000);
        expect(finished).toBe(false);

        Globals.pendingActions = 0; // the video has loaded
        await jest.advanceTimersByTimeAsync(500);
        expect(finished).toBe(true);
    });

    test('finishes when the counter goes below zero', async () => {
        const {wait, Globals} = harness(1);
        let finished = false;
        wait().then(() => { finished = true; });
        Globals.pendingActions = -1; // an unmatched decrement
        await jest.advanceTimersByTimeAsync(500);
        expect(finished).toBe(true);
    });
});
