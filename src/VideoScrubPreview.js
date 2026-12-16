import {VideoDecodeWorkerManager} from "./CVideoDecodeWorker";
import {getVideoDecodeResolution} from "./VideoAnalysisResolution";

// The playback worker fills whole groups. During a drag keep its cache intact
// and use a separate decoder for the most recent missing frame only.
const MAX_IMAGES = 24;
const MAX_BYTES = 64 * 1024 * 1024;
const IDLE_MS = 5000;

function capacity(width, height) {
    return Math.max(1, Math.min(MAX_IMAGES, Math.floor(MAX_BYTES / (width * height * 4))));
}

export class VideoScrubPreview {
    constructor(onReady) {
        this.onReady = onReady;
        this.images = new Map();
    }

    get(source, frame) {
        // A cached seek also supersedes the playback worker's old lookahead.
        source.nextRequest = null;
        const index = Math.floor(frame / source.videoSpeed);
        const cached = source.getCachedStabilizedImage(frame);
        this.wanted = cached ? null : index;
        if (cached) {
            source.setLastGoodFrame(source.imageCache[index], index);
            this.lastShownFrame = index;
            return cached;
        }

        this.request(source);
        let best = source.lastGoodFrameIndex;
        let image = source.lastGoodFrame;
        for (const [key, candidate] of this.images) {
            if (!image || Math.abs(key - index) < Math.abs(best - index)) {
                image = candidate;
                best = key;
            }
        }
        this.lastShownFrame = image ? best : undefined;
        return image ? source.getStabilizedImage(index, image, best) : source.createBlankFrame();
    }

    remember(frame, bitmap) {
        if (!bitmap) return;
        this.images.get(frame)?.close();
        this.images.delete(frame);
        this.images.set(frame, bitmap);
        const limit = capacity(bitmap.width, bitmap.height);
        while (this.images.size > limit) {
            const oldest = this.images.keys().next().value;
            this.images.get(oldest).close();
            this.images.delete(oldest);
        }
    }

    fail() {
        this.failed = true;
        this.dispose();
        this.onReady(); // Let the playback decoder take over.
    }

    start(source) {
        const fail = () => this.fail();
        this.worker = new VideoDecodeWorkerManager(
            (_, frame, bitmap) => this.remember(frame, bitmap),
            target => {
                if (!this.images.has(target)) return this.fail();
                // Skip all intermediate pointer events, even when the worker
                // finishes between two redraws.
                this.request(source);
                this.onReady();
            },
            fail,
        );
        this.worker.onConfigureError = fail;
        this.worker.onConfigured = () => this.request(source);
        try {
            this.worker.init();
            this.worker.configure(source.config, source.effectiveRotation, getVideoDecodeResolution(source),
                source._workerHardwareAcceleration);
        } catch {
            this.fail();
        }
    }

    request(source) {
        if (this.failed || this.worker?.busy || (this.worker && !this.worker.configured)) return;
        clearTimeout(this.idle);
        this.idle = setTimeout(() => {
            if (this.worker?.busy || !this.worker?.configured) this.fail();
            else this.dispose();
        }, IDLE_MS);
        const index = this.wanted;
        if (index === null || this.images.has(index)) return;
        const group = source.getDecodeGroup(index);
        if (!group || group._permanentlyFailed || source.chunks[group.frame]?.type !== "key") return this.fail();
        if (!this.worker) return this.start(source);

        // Chunks are in decode order. Select by presentation time, including
        // leading B frames that depend on the previous group's keyframe.
        // The worker closes all unmapped outputs before bitmap conversion.
        const [first, end] = source.getGroupDisplayRange(group);
        const extra = group.openGopExtra || 0;
        const stop = Math.min(source.chunks.length, group.frame + group.length + (extra ? extra + 1 : 0));
        const radius = capacity(source.videoWidth, source.videoHeight) >= 5 ? 2 : 0;
        const timestampMap = [];
        let last = group.frame;
        for (let i = group.frame; i < stop; i++) {
            const {timestamp} = source.chunks[i];
            const frameNumber = source.timestampToChunkIndex.get(timestamp);
            if (frameNumber >= first && frameNumber < end && Math.abs(frameNumber - index) <= radius) {
                timestampMap.push({timestamp, frameNumber});
                last = i;
            }
        }
        if (!timestampMap.some(entry => entry.frameNumber === index)) return this.fail();
        this.worker.decodeGroup(index, source.chunks.slice(group.frame, last + 1), timestampMap);
    }

    dispose() {
        clearTimeout(this.idle);
        this.worker?.dispose();
        this.worker = null;
        for (const image of this.images.values()) image.close();
        this.images.clear();
    }
}
