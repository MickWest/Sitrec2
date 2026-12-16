import {startTonalAnalysis} from '../src/videoTonal/VideoTonalAnalysis';
import {debugLog} from '../src/DebugLog';
import {drawAnalysisError} from '../src/videoTonal/AnalysisMessage';

let workers;
beforeEach(() => {
    workers = [];
    global.Worker = class {
        constructor() { this.messages = []; this.terminate = jest.fn(); workers.push(this); }
        postMessage(message) {
            this.messages.push(message);
            if (message.type === 'init') this.options = message;
            queueMicrotask(() => {
                if (message.type === 'init') {
                    this.onmessage({data: {type: 'started'}});
                    this.onmessage({data: {type: 'ready', hardwareAcceleration: 'prefer-hardware'}});
                    return;
                }
                const items = (message.items ?? []).filter(item => !this.options.pointFrequency
                    || (item.index >= this.options.first && item.index <= this.options.last)).map(item => ({
                    index: item.index, flux: 100 + item.index, background: 50, area: 12, clippedFraction: 0,
                    count: 4, targetCount: 1, localCount: 3, mean: 25, histogram: new Uint32Array(256),
                }));
                this.onmessage({data: {type: 'result', items, mode: 'luma', bits: 8, width: 40, height: 40}});
            });
        }
    };
});
afterEach(() => { delete global.Worker; });

function video() {
    const order = [0, 3, 1, 2, 4, 7, 5, 6, 8];
    const chunks = order.map((index, n) => ({timestamp: index * 33333, type: n % 4 === 0 ? 'key' : 'delta',
        byteLength: 1, copyTo(data) { new Uint8Array(data)[0] = index; }}));
    return {chunks, config: {codec: 'avc1'}, timestampToChunkIndex: new Map(chunks.map((c, i) => [c.timestamp, order[i]]))};
}

test('point analysis sends the selected decode span and counts only requested presentation frames', async () => {
    const source = video();
    const job = startTonalAnalysis(source, {pointFrequency: true, first: 1, last: 2, targets: {}}, jest.fn());
    const result = await job.promise;
    expect(result).toMatchObject({frames: 2, done: 2, complete: true, error: null});
    expect(Array.from(result.flux)).toEqual([NaN, 101, 102, NaN, NaN, NaN, NaN, NaN, NaN]);
    expect(result.histograms).toBeUndefined();
    const batches = workers[0].messages.filter(message => message.type === 'chunks');
    expect(batches.flatMap(batch => batch.items.map(item => item.index))).toEqual([0, 3, 1, 2]);
    expect(batches.at(-1).last).toBe(true);
    expect(workers[0].terminate).toHaveBeenCalled();
});

test('the existing tonal analysis still measures the entire video and retains histograms', async () => {
    const source = video();
    const result = await startTonalAnalysis(source, {}, jest.fn()).promise;
    expect(result).toMatchObject({frames: 9, done: 9, complete: true, error: null});
    expect(result.histograms).toHaveLength(9 * 256);
    expect(Array.from(result.mean)).toEqual(new Array(9).fill(25));
});

test('closing a graph cancels the worker without publishing a completed analysis', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const onUpdate = jest.fn();
    const job = startTonalAnalysis(video(), {pointFrequency: true, first: 1, last: 2}, onUpdate);
    job.cancel();
    await job.promise;
    expect(job.result.complete).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(workers[0].terminate).toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
});

describe('video analysis diagnostics', () => {
    let log;
    beforeEach(() => {
        log = jest.spyOn(console, 'error').mockImplementation((...args) => debugLog.capture('ERROR', args));
    });
    afterEach(() => {
        log.mockRestore();
        debugLog.clear();
    });

    test('a silent startup error checks for a missing build and explains recovery', async () => {
        const previousWindow = global.window, previousFetch = global.fetch;
        global.window = {location: {href: 'https://example.org/sitrec/?custom=private'}};
        global.fetch = jest.fn().mockResolvedValue({ok: false, status: 404});
        try {
            Worker.prototype.postMessage = function () { this.onerror({type: 'error'}); };
            const result = await startTonalAnalysis(video(), {pointFrequency: true, first: 1, last: 2}).promise;
            expect(result.error).toMatch(/worker did not start.*HTTP 404.*save your work and reload/i);
            expect(global.fetch.mock.calls[0][0]).toMatch(/^https:\/\/example.org\/sitrec\/build-info.json\?t=\d+$/);
            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][1]).toMatchObject({analysis: 'Frequency Analysis', first: 1, last: 2,
                stage: 'starting worker', buildCheck: {status: 404, state: 'gone'}});
            expect(debugLog.buffer[0]).toContain('[VideoTonalWorker]');
            expect(debugLog.buffer[0]).not.toContain('private');
        } finally {
            if (previousWindow === undefined) delete global.window;
            else global.window = previousWindow;
            global.fetch = previousFetch;
        }
    });

    test('a constructor exception remains visible as a completed failure', async () => {
        global.Worker = class { constructor() { throw new Error('Blocked by policy'); } };
        const result = await startTonalAnalysis(video(), {}).promise;
        expect(result.complete).toBe(true);
        expect(result.error).toMatch(/create the worker.*Blocked by policy/);
        expect(log).toHaveBeenCalledTimes(1);
    });

    test('starting the script does not signal decoder readiness', async () => {
        Worker.prototype.postMessage = function () {
            this.onmessage({data: {type: 'started'}});
            this.onmessage({data: {type: 'error', name: 'NotSupportedError', message: 'Unsupported codec'}});
        };
        const result = await startTonalAnalysis(video(), {}).promise;
        expect(result.error).toMatch(/decoder.*avc1.*Unsupported codec/);
        expect(log.mock.calls[0][1]).toMatchObject({stage: 'initializing decoder', name: 'NotSupportedError'});
    });

    test('a runtime failure logs the batch and script location without the URL query or video data', async () => {
        const original = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message) {
            if (message.type === 'init') return original.call(this, message);
            this.onerror({message: 'Failure', filename: 'https://example.org/worker.js?key=private', lineno: 7, colno: 9});
        };
        const source = video();
        Object.assign(source.config, {codedWidth: 640, codedHeight: 480, description: 'private'});
        const result = await startTonalAnalysis(source, {targets: {0: 'private'}}).promise;
        expect(result.error).toMatch(/0 of 9 frames.*Failure/);
        expect(log.mock.calls[0][1]).toMatchObject({analysis: 'Tonal Range Graph', stage: 'processing frames',
            firstChunk: 0, lastChunk: 8, file: 'worker.js', line: 7, column: 9, hardwareAcceleration: 'prefer-hardware'});
        expect(debugLog.buffer[0]).toContain('"width":640');
        expect(debugLog.buffer[0]).not.toContain('private');
    });

    test('long messages wrap below the title and stay inside a small graph', () => {
        const ctx = {measureText: s => ({width: s.length * 6}), fillText: jest.fn()};
        drawAnalysisError(ctx, ['The worker did not start. '.repeat(20)], 180, 180);
        const calls = ctx.fillText.mock.calls;
        expect(calls.length).toBeGreaterThan(1);
        expect(calls[0][2]).toBeGreaterThan(24);
        expect(calls.at(-1)[2]).toBeLessThan(180);
        expect(calls.at(-1)[0]).toMatch(/…$/);
    });
});
