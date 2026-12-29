import {parsePesStart, parseTsHeader} from "./TSMetadataScanner";
import {nearestIndex} from "./PointingReview";

// Local H.264 stills and short runs. Support one Annex B access unit per
// timestamped PES. Never substitute the previous picture for a failed seek.
function accessUnit(bytes, stride, pid) {
    const data = new Uint8Array(bytes.length);
    let size = 0;
    for (let i = 0; i + 188 <= bytes.length; i += stride) {
        const packet = bytes.subarray(i, i + 188);
        const header = parseTsHeader(packet);
        if (header?.pid !== pid || !header.hasPayload) continue;
        let start = header.payloadStart;
        if (header.payloadUnitStartIndicator) {
            if (size) throw new Error("Multiple PES packets per timestamp");
            start += parsePesStart(packet, start).pesHeaderSkip;
        }
        const payload = packet.subarray(start);
        data.set(payload, size);
        size += payload.length;
    }
    return data.subarray(0, size);
}

function codecFromSps(bytes) {
    for (let i = 2; i + 4 < bytes.length; i++) {
        if (!bytes[i - 2] && !bytes[i - 1] && bytes[i] === 1 && (bytes[i + 1] & 31) === 7) {
            return "avc1." + Array.from(bytes.slice(i + 2, i + 5), n => n.toString(16).padStart(2, "0")).join("");
        }
    }
    throw new Error("No H.264 parameters at seek point");
}

export function videoIndex(file, scan, stream) {
    if (!stream || stream.codec_name !== "h264" || !globalThis.VideoDecoder) return null;
    const entries = stream.pesEntries;
    const {packetStride} = scan.layout;
    const sorted = entries.map((e, i) => ({i, t: e.ptsUs - scan.videoFirstPESus})).sort((a, b) => a.t - b.t);
    const steps = sorted.slice(1).map((e, i) => e.t - sorted[i].t).sort((a, b) => a - b);
    const tolerance = (steps[Math.floor(steps.length / 2)] || 33333) * 0.55;
    return {
        match(t) {
            const frame = sorted[nearestIndex(sorted, t)];
            return Math.abs(t - frame.t) <= tolerance ? frame : null;
        },
        nextKeyFrame(i) {
            let next = i + 1;
            while (next < entries.length && !entries[next].randomAccess) next++;
            return next;
        },
        // A sequential consumer can reuse canvases once it has finished
        // reading the previous group. Independent seeks get private buffers.
        async decode(i, signal, canvases = []) {
            // Decode at most one small group, with an explicit memory limit
            // even for a broken file with no random access indicators.
            let first = i;
            while (first && !entries[first].randomAccess && i - first < 240) first--;
            if (first && !entries[first].randomAccess) throw new Error("No nearby key frame");
            let end = i + 1;
            while (end < entries.length && end - i < 18 && !entries[end].randomAccess) end++;
            const start = entries[first].fileOffset;
            const stop = entries[end]?.fileOffset ?? file.size;
            if (stop - start > 32 * 1024 * 1024) throw new Error("Seek range too large");
            const bytes = new Uint8Array(await file.slice(start, stop).arrayBuffer());
            signal.throwIfAborted();
            const frames = new Map();
            let memory = 0;
            let error;
            const decoder = new VideoDecoder({
                error: e => { error = e; },
                output(frame) {
                    try {
                        if (signal.aborted || frame.timestamp < i || memory > 24 * 1024 * 1024) return;
                        const canvas = canvases[frames.size] ??= document.createElement("canvas");
                        if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth;
                        if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight;
                        canvas.getContext("2d").drawImage(frame, 0, 0);
                        memory += canvas.width * canvas.height * 4;
                        frames.set(frame.timestamp, canvas);
                    } finally {
                        frame.close();
                    }
                },
            });
            try {
                for (let j = first; j < end; j++) {
                    const data = accessUnit(bytes.subarray(entries[j].fileOffset - start,
                        (entries[j + 1]?.fileOffset ?? stop) - start), packetStride, stream.pid);
                    if (j === first) decoder.configure({codec: codecFromSps(data), hardwareAcceleration: "prefer-software"});
                    decoder.decode(new EncodedVideoChunk({type: j === first ? "key" : "delta", timestamp: j, data}));
                }
                await decoder.flush();
                if (error) throw error;
                if (!frames.has(i)) throw new Error("Frame unavailable");
                return frames;
            } finally {
                if (decoder.state !== "closed") decoder.close();
            }
        },
    };
}
