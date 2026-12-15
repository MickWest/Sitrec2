import {CVideoData} from "./CVideoData";
import {assert} from "./assert";

// When true, held frames are returned with a 20px red square in the top-right
// corner so dropped-frame bursts are visually obvious during debugging.
// Flip to false (or wire to a Globals flag) once the patch layer is validated.
const DEBUG_HELD_MARKER = true;

// CVideoPatchedData wraps a source CVideoData (typically CVideoH264Data with
// real PES-PTS chunks) and presents a virtualized timeline whose frame index
// advances at the nominal 1/Sit.fps cadence. Slots that fall inside a
// dropped-frame burst on the source resolve to a held copy of the most recent
// real source frame, so the displayed video freezes through the burst while
// the sitch's frame index — and therefore KLV/RTC pairing — keeps advancing
// at honest wall-clock rate.
//
// See docs/dev/misb-timing.md for the full design and the inversion this
// implements (KLV is no longer retimed; the video is instead).
export class CVideoPatchedData extends CVideoData {
    constructor(source, options = {}) {
        const fps = options.fps;
        assert(fps && fps > 0, "CVideoPatchedData: fps required");
        const timestamps = CVideoPatchedData.getSourceTimestamps(source);
        assert(timestamps && timestamps.length >= source.frames && timestamps.length > 0,
            "CVideoPatchedData: source must have complete frame timestamps");

        const frameDuration_us = 1e6 / fps;
        const halfStep = frameDuration_us / 2;
        const T0 = timestamps[0];
        const TN = timestamps[source.frames - 1];
        assert(Number.isFinite(T0) && Number.isFinite(TN) && TN >= T0,
            "CVideoPatchedData: invalid timeline bounds");

        const map = [];
        const virtualPTSus = [];
        let S = 0;
        for (let V = 0; ; V++) {
            const targetPTS = T0 + V * frameDuration_us;
            if (targetPTS > TN + halfStep) break;
            while (S + 1 < source.frames &&
                   timestamps[S + 1] <= targetPTS + halfStep) {
                S++;
            }
            map.push(S);
            virtualPTSus.push(targetPTS);
        }
        const virtualFrames = map.length;
        assert(virtualFrames >= source.frames,
            "CVideoPatchedData: virtual count should be >= source count");

        // Synthetic v for base constructor. videoSpeed=1 because any source-side
        // speed scaling has already been applied to source.frames / framePTSus.
        super({
            id: source.id + "_patched",
            frames: virtualFrames,
            videoSpeed: 1,
            ownsTimeline: source.ownsTimeline,
        });

        this.source = source;
        this.fps = fps;
        this.frameDuration_us = frameDuration_us;
        this.fillMode = options.fillMode || "hold";
        // vfr: a VFR Fix wrap (VFRTimeline.js) of a variable-frame-rate video, rather than
        // a dropped-frame wrap. Its held frames are normal, so they get no debug marker.
        this.vfr = !!options.vfr;
        this.heldMarker = DEBUG_HELD_MARKER && !this.vfr;
        this.map = map;
        this.virtualPTSus = virtualPTSus;
        this.framePTSus = virtualPTSus;
        this.framePTSFromPES = source.framePTSFromPES !== false;

        this.firstVForS = new Array(source.frames);
        for (let V = 0; V < virtualFrames; V++) {
            const s = map[V];
            if (this.firstVForS[s] === undefined) this.firstVForS[s] = V;
        }
        // Defensive backfill — algorithm should leave no holes given monotone
        // PTS, but guard anyway.
        for (let s = 0; s < source.frames; s++) {
            if (this.firstVForS[s] === undefined) {
                this.firstVForS[s] = s > 0 ? this.firstVForS[s - 1] : 0;
            }
        }

        this.videoWidth = source.videoWidth;
        this.videoHeight = source.videoHeight;
        this.originalVideoWidth = source.originalVideoWidth;
        this.originalVideoHeight = source.originalVideoHeight;
        this.metadataRotation = source.metadataRotation || 0;
    }

    // The original dropped/streamed bytes live on the wrapped source, not the
    // wrapper. Save-time rehosting (CFileManagerSave.rehostDynamicLinks /
    // rehostVideoNodeLocal / findHeldBytesForSource), object tracking, and the
    // export-detection in CFileManagerParse all read videoDroppedData /
    // videoDroppedURL straight off the live videoData — which becomes this
    // wrapper once a dropped-frame video is patched. Without delegation the
    // bytes look absent, the rehost is skipped, and the saved sitch references
    // a bare local filename that cannot be restored on reload. Delegate so the
    // wrapper is transparent to every consumer of these properties.
    get videoDroppedData() { return this.source ? this.source.videoDroppedData : undefined; }
    set videoDroppedData(v) { if (this.source) this.source.videoDroppedData = v; }
    get videoDroppedURL() { return this.source ? this.source.videoDroppedURL : undefined; }
    set videoDroppedURL(v) { if (this.source) this.source.videoDroppedURL = v; }
    get videoWidth() { return this.source?.videoWidth ?? this._videoWidth; }
    set videoWidth(v) { this._videoWidth = v; }
    get videoHeight() { return this.source?.videoHeight ?? this._videoHeight; }
    set videoHeight(v) { this._videoHeight = v; }
    // Echo asks the decoder to keep the frames behind the current one. The decoder
    // is the source, so the request must reach it — kept on the wrapper, the source
    // purged them anyway. N virtual frames never span more than N source frames.
    get echoFramesNeeded() { return this.source?.echoFramesNeeded; }
    set echoFramesNeeded(v) { if (this.source) this.source.echoFramesNeeded = v; }

    // Preserve the streaming lifecycle through the virtual timeline. The byte
    // transport is separate from `source`, which is the wrapped video here.
    get streamByteSource() { return this.source?.streamByteSource; }
    get downloadFinished() { return this.source?.downloadFinished; }
    get streamError() { return this.source?.streamError; }
    get loaded() { return this.source?.loaded; }
    get filename() { return this.source?.filename; }
    get sourceRef() { return this.source?.sourceRef; }
    get audioHandler() { return this.source?.audioHandler; }
    get bufferedFrames() {
        const count = this.source?.bufferedFrames;
        if (count === undefined || count >= this.source.frames) return this.frames;
        // Include held slots backed by the last available source frame.
        return this.firstVForS?.[count] ?? 0;
    }

    isStreamFrameReady(frame) {
        if (!this.source?.isStreamFrameReady) return true;
        return this.source.isStreamFrameReady(this.virtualToSource(frame), this.audioTiming(frame, this.fps).frame);
    }

    // The audio belongs to the source, and converts a frame to time with the source's
    // own rate (frame / originalFps). A virtual frame V is at time V / this.fps, so
    // scale both the frame and the playback rate into the source's units.
    audioTiming(frame, fps) {
        const scale = (this.source?.originalFps || this.fps) / this.fps;
        return {frame: frame * scale, fps: fps * scale};
    }

    retryDownload() { this.source?.retryDownload(); }

    // Source <-> virtual frame translation. Persisted frame numbers (saved
    // keyframes, URL ?frame=, MCP set_frame) are source-indexed; runtime
    // playback indices are virtual. These two methods are the boundary.

    sourceToVirtual(S) {
        if (S <= 0) return 0;
        if (S >= this.firstVForS.length) return this.frames - 1;
        return this.firstVForS[S];
    }

    virtualToSource(V) {
        // Scripted cameras and tracks advance between pictures. Decoder
        // requests and readiness checks must use the same slot as getImage.
        V = Math.floor(V);
        if (V <= 0) return 0;
        if (V >= this.map.length) return this.source.frames - 1;
        return this.map[V];
    }

    // True when V's underlying source frame is the same as V-1's, i.e. a
    // synthesized hold slot. UI uses this to forbid placing manual-tracking
    // keyframes on held frames (option a in the design discussion).
    isHeldFrame(V) {
        V = Math.floor(V);
        if (V <= 0) return false;
        if (V >= this.map.length) return false;
        return this.map[V] === this.map[V - 1];
    }

    getSourceFrame(V) {
        return this.virtualToSource(V);
    }

    // --- frame-data delegation ---

    getImage(frame) {
        this.syncSourceCache();
        const V = Math.floor(frame);
        const S = this.virtualToSource(V);
        let img = this.source.getImage(S);
        this.videoWidth = this.source.videoWidth;
        this.videoHeight = this.source.videoHeight;
        // Point Track, Motion Analysis and Stabilize on Stars set their stabilization on the
        // video that the view shows, which is this wrapper, in its own frame numbers. The
        // source has none of it, so it is drawn here. Not when the source has its own, as
        // the picture from the source is then already moved.
        if (img && this.ownsStabilization()) img = this.getStabilizedImage(V, img);
        if (this.heldMarker && img && this.isHeldFrame(V)) {
            return this._withHeldMarker(S, img);
        }
        return img;
    }

    // The decoder's cache queries. Callers ask in virtual frames, as for getImage,
    // but the cache is the source's, indexed by source frame. CVideoData has none of
    // these, so without them echo threw on getCachedImage (a black video view), and
    // render and export waits never saw a frame as still decoding.
    getCachedImage(frame) {
        return this.source.getCachedImage(this.virtualToSource(frame));
    }

    // These match getImage(): the wrapper's own stabilization when it has one, else the
    // source's picture and key as they are.
    ownsStabilization() {
        return this.stabilizationEnabled && !this.source.stabilizationEnabled;
    }

    getCachedStabilizedImage(frame) {
        const V = Math.floor(frame);
        if (!this.ownsStabilization()) {
            return this.source.getCachedStabilizedImage(this.virtualToSource(V));
        }
        const image = this.source.getCachedImage(this.virtualToSource(V));
        return image ? this.getStabilizedImage(V, image) : null;
    }

    getStabilizationKey() {
        return this.ownsStabilization() ? super.getStabilizationKey() : this.source.getStabilizationKey();
    }

    getImageNoPurge(frame) {
        return this.source.getImageNoPurge(this.virtualToSource(frame));
    }

    isFrameCached(frame) {
        return this.source.isFrameCached(this.virtualToSource(frame));
    }

    requestFrame(frame) {
        this.source.requestFrame(this.virtualToSource(frame));
    }

    // Single-slot cache: held bursts run consecutively over the same source
    // frame, so a 1-entry cache eliminates redraw cost during the burst.
    // Scrubbing across bursts recomputes once per landing, which is fine.
    _withHeldMarker(sourceFrame, img) {
        const w = img.width || img.videoWidth;
        const h = img.height || img.videoHeight;
        if (!w || !h) return img;  // image not yet decoded
        // The picture under the marker can be stabilized, so a stabilization change is a new picture.
        const stab = this.getStabilizationKey();
        if (this._heldMarkerCache &&
            this._heldMarkerCache.sourceFrame === sourceFrame && this._heldMarkerCache.stab === stab &&
            this._heldMarkerCache.w === w && this._heldMarkerCache.h === h) {
            return this._heldMarkerCache.canvas;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const size = 60;
        const margin = 4;
        ctx.fillStyle = 'red';
        ctx.fillRect(w - size - margin, margin, size, size);
        this._heldMarkerCache = {sourceFrame, stab, w, h, canvas};
        return canvas;
    }

    getFrameTimeMs(frame) {
        const V = Math.floor(frame);
        if (V < 0 || V >= this.virtualPTSus.length) return null;
        return (this.virtualPTSus[V] - this.virtualPTSus[0]) / 1000;
    }

    hasRealFramePTS() {
        return this.source.hasRealFramePTS();
    }

    // Codec/bitrate facts belong to the wrapped source, but the frame count and fps are this
    // wrapper's whole point — it presents a uniform-cadence virtual timeline over a VFR file —
    // so those come from here.
    getMediaInfo() {
        return {
            ...this.source.getMediaInfo(),
            frames: this.frames,
            fps: this.fps,
            vfrFix: this.vfr,
        };
    }

    isFrameLoaded(frame) {
        return this.source.isFrameLoaded(this.virtualToSource(frame));
    }

    get frameCacheGeneration() { return this.source?.frameCacheGeneration; }

    syncSourceCache() {
        if (this._sourceCacheGeneration !== this.source?.frameCacheGeneration) {
            this.flushEntireCache();
            this._sourceCacheGeneration = this.source?.frameCacheGeneration;
        }
        this.videoWidth = this.source.videoWidth;
        this.videoHeight = this.source.videoHeight;
    }

    async waitForFrame(frame, timeout = 5000) {
        return this.source.waitForFrame(this.virtualToSource(frame), timeout);
    }

    update() {
        if (this.source && this.source.update) this.source.update();
    }

    // Stabilization. We canonicalize the lookup key to the first virtual slot
    // for the underlying source frame so a held run reuses one shift instead
    // of interpolating between adjacent non-existent positions (which would
    // produce visible jitter on identical pixels — see review item 4.1).
    setStabilizationData(trackingData, referencePoint, directOffset = false) {
        const canonical = new Map();
        for (const [frame, val] of trackingData) {
            const V = this.sourceToVirtual(this.virtualToSource(Math.floor(frame)));
            canonical.set(V, val);
        }
        super.setStabilizationData(canonical, referencePoint, directOffset);
    }

    getStabilizedImage(frame, originalImage, sourceFrame = undefined) {
        this.syncSourceCache();
        const V = Math.floor(frame);
        const canonical = this.sourceToVirtual(this.virtualToSource(V));
        const sf = sourceFrame !== undefined ? Math.floor(sourceFrame) : canonical;
        return super.getStabilizedImage(frame, originalImage, sf);
    }

    // --- lifecycle ---

    flushEntireCache() {
        // Don't preallocate per-virtual-frame Image() objects — caching lives
        // on source. (Base does this in its constructor before our `source`
        // is assigned, so handle source=undefined.)
        this.imageCache = [];
        this.imageDataCache = [];
        this.frameCache = [];
        this.stabilizedImageCache = [];
        this._heldMarkerCache = null;
        // Source flushing is intentionally NOT propagated here — multiple
        // wrappers could in principle share a source, and source flushing is
        // the caller's responsibility (e.g. via stopStreaming/dispose).
    }

    stopStreaming() {
        this.flushEntireCache();
        if (this.source && this.source.stopStreaming) this.source.stopStreaming();
    }

    dispose() {
        if (this.source && this.source.dispose) this.source.dispose();
        this.source = null;
        this.map = null;
        this.virtualPTSus = null;
        this.framePTSus = null;
        this.firstVForS = null;
        this._heldMarkerCache = null;
        super.dispose();
    }

    // --- diagnostics ---

    getPatchStats() {
        const sourceFrames = this.source ? this.source.frames : 0;
        const heldFrames = this.frames - sourceFrames;
        // Identify each contiguous held run as a "patch": a span of virtual
        // frames [vStart..vEnd] whose underlying source frame is
        // sourceFrame, sandwiched by canonical frames at vStart-1 and
        // vEnd+1. patches[].sourceGap describes the dropped source slots
        // the patch fills (between source frames sourceFrame and
        // sourceFrame+1).
        const patches = [];
        let currentRun = 0;
        for (let V = 1; V < this.map.length; V++) {
            if (this.map[V] === this.map[V - 1]) {
                currentRun++;
            } else {
                if (currentRun > 0) {
                    patches.push({
                        sourceFrame: this.map[V - 1],
                        vStart: V - currentRun,
                        vEnd: V - 1,
                        length: currentRun,
                    });
                }
                currentRun = 0;
            }
        }
        if (currentRun > 0) {
            patches.push({
                sourceFrame: this.map[this.map.length - 1],
                vStart: this.map.length - currentRun,
                vEnd: this.map.length - 1,
                length: currentRun,
            });
        }
        const longestRun = patches.reduce((m, p) => Math.max(m, p.length), 0);
        return {
            sourceFrames,
            virtualFrames: this.frames,
            heldFrames,
            longestHoldFrames: longestRun,
            longestHoldMs: longestRun * 1000 / this.fps,
            fps: this.fps,
            fillMode: this.fillMode,
            patches,
        };
    }

    // Predicate for the wrap decision in CFileManagerParse. Wrap iff the
    // source has real per-frame PTS AND there's at least one interval ≥ 1.9 ×
    // nominal frame duration (a genuine dropped-frame burst — diagnostic
    // 1.5× threshold is too tight for an action gate, see review item 5.1).
    static getSourceTimestamps(source) {
        if (source?.completeFramePTSus && source.completeFramePTSus.length === source.frames) return source.completeFramePTSus;
        // An unfinished GOP can appear to have gaps. Only an explicit complete
        // metadata table is safe to use before all media bytes have arrived.
        if (source?.downloadFinished === false) return null;
        return source?.framePTSus;
    }

    static shouldWrap(source, fps) {
        if (!source || !source.hasRealFramePTS || !source.hasRealFramePTS()) return false;
        const timestamps = CVideoPatchedData.getSourceTimestamps(source);
        if (!timestamps || timestamps.length < 2) return false;
        const frameDuration_us = 1e6 / fps;
        const threshold = 1.9 * frameDuration_us;
        for (let i = 1; i < timestamps.length; i++) {
            const d = timestamps[i] - timestamps[i - 1];
            if (d >= threshold) return true;
        }
        return false;
    }
}
