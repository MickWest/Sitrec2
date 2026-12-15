import {buildAssetURL} from "../release/assetURL";
import {frequencyDecodeRange} from "../pointFrequency/PointFrequencyStatistics";
import {angleSamples, chooseAngleWindow, sampleColumns, scoreAngleSample} from "./AngleSmoothingEstimate";

// Decode each short sample from its preceding keyframe. EncodedVideoChunks
// are structured-cloned, leaving playback's buffers, decoder and cache alone.
async function measure(worker, source, sample, signal) {
    const {first, last} = sample;
    const {start, end} = frequencyDecodeRange(source, first, last);
    if (end - start > 1200 || source.chunks[start].type !== "key") return;
    const frames = source.chunks.slice(start, end).map((chunk, i) => ({
        chunk, index: (source.timestampToChunkIndex?.get(chunk.timestamp) ?? start + i) - first,
    }));
    let timer, abort;
    try {
        return await new Promise((resolve, reject) => {
            abort = () => reject(signal.reason);
            signal.addEventListener("abort", abort);
            timer = setTimeout(() => reject(Error("Motion analysis timed out")), 30000);
            worker.onerror = e => reject(Error(e.message || "Motion worker failed"));
            worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data);
            worker.postMessage({config: source.config, frames, count: last - first + 1,
                opencv: new URL(buildAssetURL("./libs/opencv.js"), document.baseURI).href});
        });
    } finally {
        signal.removeEventListener("abort", abort);
        clearTimeout(timer);
    }
}

export async function estimateVideoAngles(source, track, fps, signal, progress) {
    const {framePTSus: pts, chunks} = source;
    const rows = track.trackDataNode.misb;
    const rate = (pts.length - 1) * 1e6 / (pts.at(-1) - pts[0]);
    if (!(rate >= 4 && rate <= 120) || source.hasRealFramePTS?.() === false ||
        pts.length !== chunks.length || rows.length < 2 || rows.pesPTSus.length !== rows.length ||
        pts.some((t, i) => !Number.isFinite(t) || (i && t < pts[i-1])) ||
        rows.pesPTSus.some((t, i, p) => !Number.isFinite(t) || (i && t < p[i-1]))) return null;
    const samples = angleSamples(chunks.length, rate, fps);
    if (!samples.length) return null;
    const errors = new Map(samples[0].windows.map(w => [w, []]));
    const position = track.trackNode.p(0);
    const worker = new Worker(new URL("../workers/AngleMotionWorker.js", import.meta.url));
    try {
        for (const [i, sample] of samples.entries()) {
            signal.throwIfAborted();
            if (source.disposed || source.chunks !== chunks) return null;
            progress(i + 1, samples.length);
            const result = await measure(worker, source, sample, signal);
            signal.throwIfAborted();
            if (!result?.aspect) continue;
            const columns = sampleColumns(rows, pts, sample, track.anglesNode);
            scoreAngleSample(sample, columns, position, result.flow, result.aspect, errors);
        }
        return chooseAngleWindow(errors, rate, fps);
    } finally {
        worker.terminate();
    }
}
