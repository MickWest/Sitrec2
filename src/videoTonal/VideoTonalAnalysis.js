import {TONAL_FIELDS} from './TonalStatistics';
import {sourceVideoOf} from '../videoQP/VideoQPAnalysis';
import {FREQUENCY_FIELDS, frequencyDecodeRange} from '../pointFrequency/PointFrequencyStatistics';
import {readBuildFile} from '../release/assetURL';
import {cleanBuild} from '../release/channelModel';
import {classifyServerBuild} from '../StaleBuildModel';

// A browser can deliver a plain Event with no message or script location when
// the worker fails to load. Check the build only if the script never answered.
async function describeFailure(error, context, result, config) {
    const {stage, pointFrequency} = context;
    const build = cleanBuild(process.env.SITREC_BUILD_INFO);
    let buildCheck;
    if (stage === 'starting worker' && typeof window !== 'undefined') {
        const {status, value} = await readBuildFile('build-info.json', 2500);
        const server = cleanBuild(value);
        buildCheck = {status, serverID: server?.id, state: classifyServerBuild(build?.id, {status, build: server})};
    }
    // Keep only script names and line numbers from URLs in browser errors.
    const clean = text => text?.replace(/(?:blob:)?(?:https?|file):\/\/[^\s"')]+/gi, url =>
        url.split(/[?#]/)[0].match(/[^/]+\.js(:\d+){0,2}$/i)?.[0] || '[URL]');
    const message = clean(error.message) || error.name || 'The browser gave no error details';
    // DebugLog captures console.error in production. Never serialize the
    // decoder config, video chunks, mask or tracking data.
    console.error('[VideoTonalWorker]', {
        analysis: pointFrequency ? 'Frequency Analysis' : 'Tonal Range Graph',
        ...context, build: build?.id, version: build?.version, buildCheck,
        online: globalThis.navigator?.onLine, browser: globalThis.navigator?.userAgent,
        codec: config?.codec, width: config?.codedWidth, height: config?.codedHeight,
        first: result.first, last: result.last, done: result.done, frames: result.frames,
        name: error.name, message, stack: clean(error.stack || error.error?.stack), file: clean(error.filename),
        line: error.lineno, column: error.colno,
    });
    const detail = message.length > 160 ? message.slice(0, 160) + '…' : message.replace(/\.$/, '');
    const stageText = {
        'creating worker': 'The browser could not create the worker',
        'starting worker': 'The worker did not start',
        'initializing decoder': `The decoder could not start (${config?.codec || 'unknown codec'})`,
        'processing frames': `Processing stopped after ${result.done} of ${result.frames} frames`,
    };
    let reason = `${stageText[stage]}. ${detail}.`;
    if (buildCheck?.state === 'gone' || buildCheck?.state === 'replaced') {
        reason += buildCheck.state === 'gone'
            ? ` This build is unavailable (HTTP ${buildCheck.status}).` : ' The server has a different build.';
        return reason + ' Use Help → Export Debug Log, then save your work and reload Sitrec.';
    }
    if (stage === 'starting worker') {
        if (buildCheck?.status === 0) reason += ' The build check could not reach the server.';
        else if (buildCheck?.status >= 400) reason += ` Build check returned HTTP ${buildCheck.status}.`;
        return reason + ' Try Recalculate or Help → Diagnose System Issues.';
    }
    return reason + ' See Help → Export Debug Log.';
}

// A separate sequential decoder leaves the playback decoder, playhead and image cache alone.
export function startTonalAnalysis(videoData, options, onUpdate) {
    const source = sourceVideoOf(videoData);
    const chunks = source.chunks;
    const frames = chunks.length;
    const pointFrequency = !!options.pointFrequency;
    const fields = pointFrequency ? FREQUENCY_FIELDS : TONAL_FIELDS;
    const first = pointFrequency ? options.first : 0, last = pointFrequency ? options.last : frames - 1;
    const decode = pointFrequency ? frequencyDecodeRange(source, first, last) : {start: 0, end: frames};
    const result = {frames: last - first + 1, first, last, done: 0, complete: false, error: null, version: 0,
        masked: !!options.mask, hasTargets: !!options.targets,
    };
    if (!pointFrequency) Object.assign(result, {counts: new Uint32Array(frames), targetCounts: new Uint32Array(frames),
        localCounts: new Uint32Array(frames), histograms: new Uint32Array(frames * 256)});
    for (const field of fields) result[field] = (pointFrequency ? new Float64Array(frames) : new Float32Array(frames)).fill(NaN);
    const context = {pointFrequency, stage: 'creating worker'};
    const measured = new Uint8Array(frames);
    let worker, cancelled = false, waiting = null;
    const notify = () => { result.version++; onUpdate?.(result); };
    const request = message => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No reply after 60 seconds')), 60000);
        waiting = {
            resolve: value => { clearTimeout(timer); resolve(value); },
            reject: error => { clearTimeout(timer); reject(error); },
        };
        try {
            worker.postMessage(message, message.items?.map(item => item.data) ?? []);
        } catch (error) { waiting.reject(error); }
    });
    const job = {
        result,
        cancel() {
            cancelled = true;
            waiting?.reject(new Error('Cancelled'));
            worker?.terminate();
        },
    };
    job.promise = (async () => {
        const started = performance.now();
        try {
            worker = new Worker(new URL('../workers/VideoTonalWorker.js', import.meta.url));
            context.stage = 'starting worker';
            worker.onmessage = ({data}) => {
                if (data.type === 'started') context.stage = 'initializing decoder';
                else if (data.type === 'error') waiting?.reject(data);
                else waiting?.resolve(data);
            };
            worker.onerror = event => waiting?.reject(event);
            worker.onmessageerror = () => waiting?.reject(new Error('Cannot read the worker reply'));
            const ready = await request({type: 'init', config: source.config, ...options});
            context.hardwareAcceleration = ready.hardwareAcceleration;
            context.stage = 'processing frames';
            for (let next = decode.start; next < decode.end;) {
                if (cancelled) return;
                if (source.disposed || source.chunks !== chunks || chunks.length !== frames) {
                    throw new Error('The video changed during analysis');
                }
                const items = [];
                context.firstChunk = next;
                let bytes = 0;
                while (next < decode.end && items.length < 64 && bytes < 4 * 1024 * 1024) {
                    const chunk = chunks[next];
                    const data = new ArrayBuffer(chunk.byteLength);
                    chunk.copyTo(data);
                    items.push({data, type: chunk.type, timestamp: chunk.timestamp,
                        duration: chunk.duration ?? undefined,
                        index: source.timestampToChunkIndex?.get(chunk.timestamp) ?? next});
                    next++;
                    bytes += data.byteLength;
                }
                context.lastChunk = next - 1;
                const reply = await request({type: 'chunks', items, last: next === decode.end});
                if (cancelled) return;
                Object.assign(result, {mode: reply.mode, bits: reply.bits, width: reply.width, height: reply.height});
                for (const item of reply.items) {
                    if (item.index < 0 || item.index >= frames) throw new Error('Invalid decoded frame index');
                    if (measured[item.index]) throw new Error('Duplicate decoded frame index');
                    measured[item.index] = 1;
                    for (const field of fields) result[field][item.index] = item[field];
                    if (!pointFrequency) {
                        result.counts[item.index] = item.count;
                        result.targetCounts[item.index] = item.targetCount;
                        result.localCounts[item.index] = item.localCount;
                        result.histograms.set(item.histogram, item.index * 256);
                    }
                    result.done++;
                }
                notify();
            }
            if (result.done !== result.frames) throw new Error(`Decoded ${result.done} of ${result.frames} frames`);
        } catch (error) {
            if (!cancelled) {
                context.elapsedMs = Math.round(performance.now() - started);
                result.error = await describeFailure(error, context, result, source.config);
            }
        } finally {
            worker?.terminate();
            waiting = null;
            if (!cancelled) {
                result.complete = true;
                result.elapsedMs = performance.now() - started;
                notify();
            }
        }
        return result;
    })();
    return job;
}
