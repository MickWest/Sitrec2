// Decode one independently seekable image at a time while a physical IR timeline is being dragged.
// The normal decoder keeps its exact-frame cache and resumes at the released playhead.
export class VideoScrubPreview {
    constructor(onReady) {
        this.onReady = onReady;
        this.images = new Map();
    }
    get(source, frame) {
        const cached = source.getCachedStabilizedImage(frame);
        const index = Math.floor(frame / source.videoSpeed);
        if (cached) { this.lastShownFrame=index; return cached; }
        const group = source.getDecodeGroup(index);
        const chunk = group && source.chunks[group.frame];
        const displayFrame = source.timestampToChunkIndex?.get(chunk?.timestamp) ?? group?.frame;
        if (chunk?.type === "key" && !this.images.has(displayFrame) && !this.busy && !this.failed) {
            this.decode(source, displayFrame, chunk);
        }
        // Slow movements within a single GOP can afford its exact images. A fast
        // sweep leaves the group before this point and never queues those deltas.
        if (group !== this.group) {
            // Drop the queued playback lookahead for the old location. An in-flight
            // group can finish and the normal decoder remains available on release.
            source.nextRequest=null;
            this.group=group;
            this.since=performance.now();
            this.requested=false;
        } else if (group && !this.requested && performance.now()-this.since>450) {
            this.requested=true;
            source.requestGroup(group);
        }
        let nearest = null, nearestIndex, distance = Infinity;
        for (const [key, image] of this.images) {
            if (Math.abs(key-index) < distance) {
                nearest = image;
                nearestIndex = key;
                distance = Math.abs(key-index);
            }
        }
        this.lastShownFrame=nearestIndex ?? source.lastGoodFrameIndex;
        return nearest ? source.getStabilizedImage(index,nearest,nearestIndex) : source.lastGoodFrame || source.createBlankFrame();
    }
    async decode(source, key, chunk) {
        this.busy = true;
        let frame;
        try {
            if (!this.decoder) {
                this.decoder = new VideoDecoder({
                    output: next => { this.output?.close(); this.output=next; },
                    error: () => { this.failed=true; }
                });
                this.decoder.configure(source.config);
            }
            this.decoder.decode(chunk);
            await this.decoder.flush();
            frame = this.output;
            this.output = null;
            if (!frame || this.disposed) return;
            const width=source.videoWidth || frame.displayWidth, height=source.videoHeight || frame.displayHeight;
            const image = await createImageBitmap(frame,{resizeWidth:width,resizeHeight:height,resizeQuality:"low"});
            if (this.disposed) { image.close(); return; }
            this.images.set(key,image);
            if (this.images.size > 8) {
                const oldest=this.images.keys().next().value;
                this.images.get(oldest).close();
                this.images.delete(oldest);
            }
            this.onReady();
        } catch {
            if (!this.disposed) this.failed=true;
        } finally {
            frame?.close();
            this.busy=false;
        }
    }
    dispose() {
        this.disposed=true;
        if (this.decoder && this.decoder.state!=="closed") this.decoder.close();
        this.output?.close(); this.output=null;
        for (const image of this.images.values()) image.close();
        this.images.clear();
    }
}
