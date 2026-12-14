import {FileManager, Sit} from "./Globals";
import {assert} from "./assert";
import {loadImage} from "./utils";
import {CVideoWebCodecBase} from "./CVideoWebCodecBase";
import {H264Decoder} from "./H264Decoder";
import {setSitFpsFromVideo, updateSitFrames} from "./UpdateSitFrames";
import {EventManager} from "./CEventManager";
import {showError} from "./showError";

/**
 * Video data handler for raw H.264 elementary streams with frame caching
 * These are typically extracted from TS files and lack MP4 container structure
 * Now implements on-demand frame decoding similar to CVideoMp4Data
 * 
 * Key responsibilities:
 * - Parses raw H.264 NAL units from elementary streams
 * - Extracts SPS/PPS for decoder configuration
 * - Creates EncodedVideoChunks from NAL units
 * - Handles orphaned delta frames before first keyframe
 * - Implements fallback strategies for incompatible streams
 * - Attempts VUI timing info extraction for FPS detection
 * 
 * H.264 stream requirements:
 * - Must contain SPS (Sequence Parameter Set) and PPS (Picture Parameter Set)
 * - Should start with keyframe (IDR) for proper decoding
 * - Orphaned delta frames before first keyframe are skipped
 * 
 * Decoder configuration strategy:
 * 1. Try exact codec string from SPS profile/level
 * 2. Fallback to common profiles (Main@3.1, Baseline@3.0)
 * 3. Attempt Annex-B format if AVCC fails
 * 4. Show informative error if all strategies fail
 * 
 * Constructor options:
 * - fps: Frame rate (optional, defaults to 30 if not detected from stream)
 * - dropFile: File object for dropped files
 * - buffer: ArrayBuffer containing H.264 data
 */
export class CVideoH264Data extends CVideoWebCodecBase {

    constructor(v, loadedCallback, errorCallback) {
        super(v, loadedCallback, errorCallback);
        this.format = "h264";

        if (this.incompatible) {
            return;
        }

        // Initialize frame caching system
        this.initializeCaching(v, loadedCallback, errorCallback);
    }





    getProfileName(profileIdc) {
        const profiles = {
            0x42: 'Baseline',
            0x4D: 'Main',
            0x58: 'Extended',
            0x64: 'High'
        };
        return profiles[profileIdc] || `Unknown (0x${profileIdc.toString(16)})`;
    }

    getLevelName(levelIdc) {
        const levels = {
            0x1E: '3.0',
            0x1F: '3.1',
            0x20: '3.2',
            0x28: '4.0',
            0x29: '4.1'
        };
        return levels[levelIdc] || `Unknown (0x${levelIdc.toString(16)})`;
    }



    /**
     * Override decoder callbacks for H.264-specific logic
     */
    createDecoderCallbacks() {
        return {
            output: videoFrame => {
                try {
                    this.format = videoFrame.format;
                    this.lastDecodeInfo = "last frame.timestamp = " + videoFrame.timestamp + "<br>";

                    const frameNumber = this.timestampToChunkIndex?.get(videoFrame.timestamp);
                    if (frameNumber === undefined) {
                        videoFrame.close();
                        return;
                    }

                    const group = this.getGroup(frameNumber);
                    if (!group) {
                        videoFrame.close();
                        return;
                    }

                    group.decodePending++;
                    this.processDecodedFrame(frameNumber, videoFrame, group);
                    
                } catch (error) {
                    showError("Error in decoder output callback:", error);
                    videoFrame.close();
                }
            },
            error: e => {
                this.handleDecoderError(e);
            }
        };
    }

    /**
     * Override processDecodedFrame to add H.264-specific first decode success logging
     */
    processDecodedFrame(frameNumber, videoFrame, group) {
        // If this is our first successful decode, mark success
        if (!this.firstDecodeSuccess) {
            this.firstDecodeSuccess = true;
            console.log(`H.264 decoder working - first frame decoded successfully (${videoFrame.codedWidth}x${videoFrame.codedHeight})`);
        }

        // Call base class implementation
        super.processDecodedFrame(frameNumber, videoFrame, group);
    }

    /**
     * Override decoder error handling for H.264-specific error recovery
     */
    handleDecoderError(e) {
        // If we're in alternative decoding mode, don't recreate - just log and continue
        if (this.alternativeDecoding) {
            return;
        }
        
        // Only mark as unusable for fatal errors, not decode errors
        if (e.name === 'NotSupportedError' || e.name === 'InvalidStateError') {
            this.decoderError = true;
            showError("Fatal H.264 decoder error: " + e.message, e);
        } else if (e.name === 'EncodingError') {
            // Prevent infinite recreation loops
            if (!this.recreationAttempts) this.recreationAttempts = 0;
            if (this.recreationAttempts < 1) {
                this.recreationAttempts++;
                console.log("H.264 decode error, attempting to recreate decoder...");
                this.recreateDecoder();
            } else {
                console.log("H.264 decoder recreation failed, trying alternative format...");
                this.decoderError = true;
                this.alternativeDecoding = true;
                this.tryAlternativeDecoding().catch(error => {
                    console.warn("H.264 alternative decoding failed:", error.message);
                });
            }
        } else {
            console.warn("H.264 decoder error (non-fatal):", e.message);
        }
    }

    /**
     * Override group completion handling for H.264-specific nextRequest logic
     */
    handleGroupComplete() {
        if (this.groupsPending === 0 && this.nextRequest != null) {
            const group = this.nextRequest;
            this.nextRequest = null;
            this.requestGroup(group);
        }
    }

    /**
     * Override busy decoder handling for H.264-specific nextRequest logic
     */
    handleBusyDecoder(group) {
        this.nextRequest = group;
    }

    /**
     * Override to show H.264-specific additional debug information
     */
    getAdditionalDebugInfo() {
        let info = "";
        if (this.decoderError) {
            info += "⚠️ Decoder Error State: " + this.decoderError;
        }
        if (this.alternativeDecoding) {
            info += " | Alternative Decoding Mode";
        }
        if (this.recreationAttempts > 0) {
            info += " | Recreation Attempts: " + this.recreationAttempts;
        }
        return info;
    }

    async initializeCaching(v, loadedCallback, errorCallback) {
        try {
            console.log("Initializing H.264 frame caching system...");

            let h264Buffer;

            // Get the H.264 data from drop file, in-memory buffer, or URL.
            // The URL path is used by sitch reload (loadVideoFromEntry) when
            // videoFile points at a `.h264` substream — the unified TS
            // persistence model. Without it, loadVideoFromEntry routes to
            // CVideoMp4Data which fails on raw H.264 (no MP4 container).
            if (v.dropFile) {
                const arrayBuffer = await this.readFileAsArrayBuffer(v.dropFile);
                h264Buffer = arrayBuffer;
            } else if (v.buffer) {
                h264Buffer = v.buffer;
            } else if (v.file !== undefined) {
                console.log(`[CVideoH264Data] Loading video file via URL: ${v.file}`);
                this._markStatus?.("fetching remote file");
                let result;
                // Concurrent pane restores must not share a temporary cache key.
                const assetID = v.id + "_asset";
                try {
                    result = await FileManager.loadAsset(v.file, assetID);
                } catch (fetchErr) {
                    // Legacy sitches reference a substream URL that isn't on
                    // the server (only the parent .ts is persisted). The
                    // loadedFiles dispatch re-demuxes that .ts and uploads
                    // the substream via uploadFile; this URL pre-fetch is
                    // optional. Bail silently — no error dialog — and let
                    // the upload path complete the load.
                    console.warn(`[CVideoH264Data] URL fetch failed for ${v.file}; deferring to loadedFiles dispatch:`, fetchErr?.message || fetchErr);
                    if (errorCallback) errorCallback(fetchErr, /* isDeferral= */ true);
                    return;
                }
                // loadAsset may return either {filename, parsed} (URL-fetch
                // path) or an array of those (parseResult multi-substream).
                // Working-folder reads of single substreams now unwrap to
                // single, but be defensive about both shapes.
                if (Array.isArray(result) && result.length === 1) {
                    result = result[0];
                }
                if (!result || !result.parsed) {
                    console.warn(`[CVideoH264Data] URL fetch returned empty for ${v.file}; deferring to loadedFiles dispatch`);
                    if (errorCallback) errorCallback(new Error(`Empty result for ${v.file}`), /* isDeferral= */ true);
                    return;
                }
                h264Buffer = result.parsed;
                this.videoDroppedData = h264Buffer;
                FileManager.disposeRemove(assetID);
            } else {
                throw new Error("No H.264 data available");
            }

            console.log(`H.264 data size: ${h264Buffer.byteLength} bytes`);

            // Store h264 data for potential alternative decoding
            this.h264Data = h264Buffer;

            // Reset caching variables for this initialization
            this.frames = 0;
            this.chunks = [];
            this.groups = [];
            this.groupsPending = 0;
            this.nextRequest = null;
            this.decoderError = false; // Reset decoder error flag
            this.recreationAttempts = 0; // Reset recreation attempts

            // Analyze H.264 stream
            console.log("Analyzing H.264 stream...");
            const analysis = H264Decoder.analyzeH264Stream(h264Buffer);
            console.log("H.264 Stream Analysis:", analysis);

            if (!analysis.hasSPS || !analysis.hasPPS) {
                const isTSExtract = this.filename && /\.(ts|m2ts|mts)/i.test(this.filename);
                throw new Error(
                    `H.264 stream missing required parameters: ` +
                    `${analysis.hasSPS ? 'has' : 'MISSING'} SPS, ` +
                    `${analysis.hasPPS ? 'has' : 'MISSING'} PPS. ` +
                    (isTSExtract
                        ? `This .TS file may have been split from a larger recording — the first part ` +
                          `typically contains SPS/PPS headers. Try combining the parts with ffmpeg ` +
                          `(e.g., "ffmpeg -i input.ts -c copy output.mp4") or use the original unsplit file.`
                        : `The H.264 stream lacks decoder configuration data.`)
                );
            }

            if (!analysis.hasIDR) {
                console.warn(`⚠️ H.264 stream has SPS/PPS but NO IDR keyframe found!`);
                console.warn(`   This typically happens when a .TS file was split mid-stream.`);
                console.warn(`   Decoding will be attempted but may fail or produce no output.`);
            }

            // Set video dimensions from SPS if available
            if (analysis.width && analysis.height) {
                this.videoWidth = analysis.width;
                this.videoHeight = analysis.height;
                // Store original dimensions (never changed, used for tracking/analysis)
                this.originalVideoWidth = analysis.width;
                this.originalVideoHeight = analysis.height;
                console.log(`✓ Video dimensions from SPS: ${this.videoWidth}x${this.videoHeight}`);
            } else {
                console.warn("⚠️ Could not parse dimensions from SPS, will use default 100x100 until first frame is decoded");
            }

            // Validate SPS/PPS data
            if (!analysis.spsData || analysis.spsData.length < 4) {
                throw new Error(`Invalid SPS data: ${analysis.spsData ? analysis.spsData.length : 'null'} bytes`);
            }
            if (!analysis.ppsData || analysis.ppsData.length < 1) {
                throw new Error(`Invalid PPS data: ${analysis.ppsData ? analysis.ppsData.length : 'null'} bytes`);
            }

            console.log(`SPS data: ${analysis.spsData.length} bytes, PPS data: ${analysis.ppsData.length} bytes`);

            // Extract NAL units and create chunks
            const nalUnits = H264Decoder.extractNALUnits(new Uint8Array(h264Buffer));

            // Try to determine FPS from H.264 stream
            let fps = v.fps || 30; // Use provided FPS or default to 30
            
            // Log what timing info we have available
            console.log("H.264 Analysis timing info:", {
                hasVUI: !!analysis.vui,
                timingInfoPresent: analysis.vui?.timing_info_present,
                calculatedFPS: analysis.vui?.calculated_fps,
                providedFPS: v.fps,
                usingFPS: fps
            });
            
            if (v.fps) {
                console.log(`✓ Using provided FPS: ${fps}`);
            } else if (analysis.vui && analysis.vui.timing_info_present && analysis.vui.calculated_fps) {
                const calculatedFps = analysis.vui.calculated_fps;
                if (calculatedFps > 0 && calculatedFps <= 240) {
                    fps = Math.round(calculatedFps * 100) / 100; // Round to 2 decimal places
                    console.log(`✓ Detected FPS from VUI timing info: ${fps}`);
                } else {
                    console.warn(`⚠️ Invalid FPS calculated from VUI: ${calculatedFps}, using default ${fps}`);
                }
            } else {
                console.warn(`⚠️ No VUI timing info available in H.264 stream, using default ${fps} FPS`);
                console.log("💡 You can specify FPS in the constructor: new CVideoH264Data({..., fps: 25})");
                console.log("📺 Common frame rates: 24 (cinema), 25 (PAL), 29.97/30 (NTSC), 50/60 (high frame rate)");
            }

            // Yield once before reading pesEntries so any pending late-attach
            // microtask (CFileManager.loadAsset's dedup-branch .then() that
            // attaches PES timing supplied by a subsequent caller) has a
            // chance to run. Without this yield, an entry with no pesEntries
            // at the moment we're called can be populated 1 tick later — and
            // we'd already have built chunks with synthetic timestamps that
            // can't be retroactively fixed.
            await Promise.resolve();

            // Retrieve per-frame PES PTS captured by TSParser, if this h264 substream
            // came from a TS demux. Without this, every chunk gets a synthetic uniform
            // i × frameDuration timestamp — which is wrong whenever the source had
            // dropped frames, since the decoder treats N missing frames as a single
            // frame transition. With real PTS, KLV-to-video pairing stays drift-free
            // through video-side frame loss.
            //
            // Three places these can come from, tried in priority order:
            //   1. FileManager entry already has pesEntries (live demux of a fresh
            //      .ts/.mpg drop, or another loader supplied metadataOverride).
            //   2. loadedFilesMetadata advertises a sidecar URL — restoreVideo path
            //      bypasses the deserialize's loadedFiles loop, so the sitch-side
            //      sidecar fetch never ran. Fetch it now ourselves.
            //   3. None — fall back to synthetic uniform timestamps (legitimate for
            //      image-source video, raw .h264 with no TS context, etc.).
            let videoPesPtsUs = null;
            const fileKey = v.file || this.filename;
            const fileEntry = (fileKey && FileManager.list) ? FileManager.list[fileKey] : null;
            if (fileEntry && Array.isArray(fileEntry.pesEntries) && fileEntry.pesEntries.length > 0) {
                videoPesPtsUs = fileEntry.pesEntries.map(e => e.ptsUs);
                console.log(`[CVideoH264Data] using ${videoPesPtsUs.length} per-frame PES PTS values from FileManager entry ${fileKey}`);
            } else {
                // Self-fetch the sidecar when the videos[]/restoreVideo path
                // delivered us — no deserialize loop ran for this asset, so
                // metadataOverride was never supplied on its way in.
                const lfm = (typeof FileManager !== "undefined" && FileManager.loadedFilesMetadata)
                    ? FileManager.loadedFilesMetadata : null;
                const sidecarMeta = lfm && fileKey ? lfm[fileKey] : null;
                const sidecarURL = sidecarMeta?.pesSidecarURL;
                if (sidecarURL) {
                    try {
                        let text;
                        if (sidecarURL.startsWith("http://") || sidecarURL.startsWith("https://")) {
                            const resp = await fetch(sidecarURL);
                            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                            text = await resp.text();
                        } else {
                            // Working-folder relative path
                            const buf = await FileManager.readWorkingFolderFile(sidecarURL);
                            text = new TextDecoder().decode(buf);
                        }
                        const sidecar = JSON.parse(text);
                        if (sidecar && Array.isArray(sidecar.pesEntries) && sidecar.pesEntries.length > 0) {
                            videoPesPtsUs = sidecar.pesEntries.map(e => e.ptsUs);
                            // Stash on the FileManager entry too so subsequent
                            // re-saves emit a sidecar without re-demuxing.
                            if (fileEntry) {
                                fileEntry.pesEntries = sidecar.pesEntries;
                                if (typeof sidecar.videoFirstPESus === "number") {
                                    fileEntry.videoFirstPESus = sidecar.videoFirstPESus;
                                }
                            }
                            console.log(`[CVideoH264Data] self-fetched sidecar for ${fileKey} (${videoPesPtsUs.length} entries)`);
                        }
                    } catch (e) {
                        console.warn(`[CVideoH264Data] sidecar self-fetch failed for ${fileKey} (${sidecarURL}): ${e.message}`);
                    }
                }
                if (videoPesPtsUs === null) {
                    // Not having pesEntries can be legitimate (image-source video,
                    // raw .h264 with no TS context) or a bug (race lost, sidecar
                    // failed). Log enough to tell the difference next time.
                    const sidecarHint = (typeof FileManager !== "undefined" && FileManager.pesSidecarFailures && FileManager.pesSidecarFailures[fileKey])
                        ? ` (sidecar fetch FAILED earlier — see [PES sidecar] error)` : "";
                    console.warn(`[CVideoH264Data] no per-frame PES PTS available for ${fileKey}; chunks will use synthetic uniform timestamps${sidecarHint}`);
                }
            }

            const encodedChunks = H264Decoder.createEncodedVideoChunks(nalUnits, fps, videoPesPtsUs);
            this.framePTSFromPES = (videoPesPtsUs !== null && encodedChunks.length === videoPesPtsUs.length);
            console.log(`Created ${encodedChunks.length} video chunks (framePTSFromPES=${this.framePTSFromPES})`);

            // Diagnostic: Check for orphaned frames before first keyframe
            this.diagnosticCheckFrameStructure(encodedChunks);

            // Process chunks to create groups (similar to MP4 demuxer)
            this.processChunksIntoGroups(encodedChunks);

            // Guard: If no groups were created, we have no keyframes to decode from
            if (this.groups.length === 0) {
                const totalChunks = encodedChunks.length;
                const errMsg = totalChunks > 0
                    ? `H.264 stream has ${totalChunks} frames but ZERO keyframes (IDR). ` +
                      `All frames are delta frames that cannot be decoded without a preceding keyframe. ` +
                      `This typically happens when a .TS file was chopped mid-stream — the keyframe is in the earlier part. ` +
                      `Try combining the parts with ffmpeg (e.g., "ffmpeg -i input.ts -c copy output.mp4") or use the original unsplit file.`
                    : `H.264 stream contains no decodable frames.`;
                throw new Error(errMsg);
            }

            let spsData = analysis.spsData;
            let ppsData = analysis.ppsData;

            // Keep SPS bytes unmodified; do not twiddle constraint flags.

            const description = H264Decoder.createAVCDecoderConfig(spsData, ppsData);

            // Create codec string from SPS data with compatibility fallbacks
            // SPS structure: [NAL_header, profile_idc, constraint_flags, level_idc, ...]
            const profile = spsData[1];        // profile_idc
            const compatibility = spsData[2];  // constraint_set_flags
            const level = spsData[3];          // level_idc

            // CRITICAL: Codec string MUST exactly match the SPS profile/level data
            // Using mismatched codec strings causes "Decoder error" in WebCodecs
            const actualCodec = `avc1.${profile.toString(16).padStart(2, '0')}${compatibility.toString(16).padStart(2, '0')}${level.toString(16).padStart(2, '0')}`;

            const codecConfigs = [
                {
                    codec: actualCodec,
                    description: description,
                    name: `Actual SPS (${this.getProfileName(profile)}@${this.getLevelName(level)})`
                },
                {
                    codec: 'avc1.4d401f',
                    description: description,
                    name: 'Fallback Main@3.1'
                },
                {
                    codec: 'avc1.42001e',
                    description: description,
                    name: 'Fallback Baseline@3.0'
                }
            ];

            let config = null;

            // Try each configuration until one works
            for (const testConfig of codecConfigs) {
                try {
                    console.log(`Testing codec configuration: ${testConfig.name} (${testConfig.codec})`);
                    const isSupported = await VideoDecoder.isConfigSupported(testConfig);
                    console.log(`Codec support result:`, isSupported);

                    if (isSupported.supported) {
                        config = testConfig;
                        console.log(`✅ Using compatible codec: ${testConfig.name}`);
                        break;
                    } else {
                        console.log(`❌ Codec not supported: ${testConfig.name}`);
                    }
                } catch (supportError) {
                    console.warn(`Could not check support for ${testConfig.name}:`, supportError);
                    // If we can't check support, try it anyway (fallback for older browsers)
                    if (!config) {
                        config = testConfig;
                        console.log(`🔄 Fallback to: ${testConfig.name}`);
                    }
                }
            }

            if (!config) {
                // Ultimate fallback - use original config
                config = codecConfigs[0];
                console.warn('⚠️ No supported codec found, using original configuration');
            }

            console.log(`Decoder config: codec=${config.codec}, description=${config.description.byteLength} bytes`);
            console.log(`Profile: 0x${profile.toString(16)}, Compatibility: 0x${compatibility.toString(16)}, Level: 0x${level.toString(16)}`);

            // Debug: Validate AVCC configuration
            const avccData = new Uint8Array(config.description);
            console.log("🔍 AVCC Config validation:");
            console.log(`   Version: ${avccData[0]} (should be 1)`);
            console.log(`   Profile: 0x${avccData[1].toString(16)} (should match SPS)`);
            console.log(`   Compatibility: 0x${avccData[2].toString(16)}`);
            console.log(`   Level: 0x${avccData[3].toString(16)} (should match SPS)`);
            console.log(`   Length size: ${(avccData[4] & 0x03) + 1} bytes (should be 4)`);
            console.log(`   SPS count: ${avccData[5] & 0x1F} (should be 1)`);

            if (avccData[0] !== 1) {
                showError("   ❌ Invalid AVCC version");
            }
            if (avccData[1] !== profile) {
                showError(`   ❌ AVCC profile mismatch: config=0x${avccData[1].toString(16)}, SPS=0x${profile.toString(16)}`);
            }
            if (avccData[3] !== level) {
                showError(`   ❌ AVCC level mismatch: config=0x${avccData[3].toString(16)}, SPS=0x${level.toString(16)}`);
            }

            this.config = config;
            this.recreationAttempts = 0;

            this.configureWorker(config);

            console.log(`H.264 initialization complete: ${this.frames} frames`);
            console.log(`📊 Using decode order as frame sequence - frames will be numbered 0, 1, 2, 3... as decoded`);
            console.log(`🎯 This ensures consistent frame ordering regardless of H.264 internal timestamps`);

            this.detectedFps = fps; // Store for debugging

            // Set global video properties — only the timeline-owning (primary)
            // video defines the sitch timeline; a secondary "video2" must not
            // (see C1, 2.70.0 review).
            if (this.ownsTimeline) {
                Sit.videoFrames = this.frames * this.videoSpeed;
                setSitFpsFromVideo(fps, this);

                updateSitFrames();
            }

            this.loaded = true;

            // Only call the callback if it hasn't been cleared (disposed)
            // Pass this so the callback knows which videoData loaded
            // (important when multiple videos are loading concurrently)
            if (this.loadedCallback) {
                this.loadedCallback(this);
            }

            EventManager.dispatchEvent("videoLoaded", {
                videoData: this,
                width: this.videoWidth,
                height: this.videoHeight
            });

        } catch (error) {
            showError("Failed to initialize H.264 caching:", error);
            console.warn("Falling back to error state");

            this.errorImage = null;
            loadImage('./data/images/errorImage.png').then(result => {
                this.errorImage = result;
                if (errorCallback) errorCallback(`H.264 initialization failed: ${error.message}`);
            });
        }
    }

    /**
     * Diagnostic function to check H.264 stream structure validity
     * Identifies orphaned frames and validates keyframe placement
     * @param {Array} encodedChunks - Array of EncodedVideoChunk objects
     */
    diagnosticCheckFrameStructure(encodedChunks) {
        if (encodedChunks.length === 0) {
            console.warn("⚠️ No encoded chunks found!");
            return;
        }

        // Check if frame 0 is a keyframe
        const frame0Type = encodedChunks[0].type;
        if (frame0Type !== 'key') {
            console.warn(`⚠️ H.264 STREAM: Frame 0 is type '${frame0Type}', not a keyframe`);
            console.warn("   H.264 streams should start with a keyframe (IDR/type='key')");
            console.warn("   This file was likely extracted from a .TS container — orphaned frames will be skipped.");
        } else {
            console.log(`✓ Frame 0 is correctly a keyframe`);
        }

        // Find first keyframe
        let firstKeyframeIndex = -1;
        for (let i = 0; i < encodedChunks.length; i++) {
            if (encodedChunks[i].type === 'key') {
                firstKeyframeIndex = i;
                break;
            }
        }

        if (firstKeyframeIndex === -1) {
            console.warn("⚠️ CRITICAL: No keyframe found in entire stream!");
            return;
        }

        if (firstKeyframeIndex > 0) {
            console.warn(`⚠️ ORPHANED FRAMES: Frames 0-${firstKeyframeIndex - 1} are delta frames before first keyframe`);
            console.warn(`   These ${firstKeyframeIndex} frames cannot be decoded and will be skipped`);

            // Show frame type sequence
            let frameSequence = [];
            for (let i = 0; i < Math.min(20, encodedChunks.length); i++) {
                frameSequence.push(encodedChunks[i].type === 'key' ? 'K' : 'D');
            }
            console.warn(`   Frame sequence (first 20): ${frameSequence.join('')}${encodedChunks.length > 20 ? '...' : ''}`);

            // Count total orphaned vs usable
            let orphanedCount = firstKeyframeIndex;
            let usableCount = encodedChunks.length - orphanedCount;
            console.warn(`   Total: ${orphanedCount} orphaned + ${usableCount} usable = ${encodedChunks.length} frames`);
            console.warn(`   Usable video duration: ~${(usableCount / 30).toFixed(2)}s (at 30fps)`);
        }

        // General frame breakdown
        let keyframeCount = 0;
        let deltaCount = 0;
        for (const chunk of encodedChunks) {
            if (chunk.type === 'key') keyframeCount++;
            else deltaCount++;
        }
        console.log(`📊 Frame breakdown: ${keyframeCount} keyframes, ${deltaCount} delta frames (${((keyframeCount/encodedChunks.length)*100).toFixed(1)}% key)`);
    }

    /**
     * Process encoded chunks into frame groups for efficient decoding
     * Groups start at keyframes and include following delta frames
     * Handles orphaned delta frames that appear before first keyframe
     * @param {Array} encodedChunks - Array of EncodedVideoChunk objects
     */
    processChunksIntoGroups(encodedChunks) {
        // Process chunks similar to how MP4Demuxer does it
        let orphanedDeltaFrames = 0;
        
        for (let i = 0; i < encodedChunks.length; i++) {
            const chunk = encodedChunks[i];
            chunk.frameNumber = this.frames++;
            this.chunks.push(chunk);
            // No rawChunkData retention — bytes are extracted on demand at
            // decode time via chunk.copyTo() in CVideoWebCodecBase._requestGroupViaWorker.

            if (chunk.type === "key") {
                // Log first keyframe for diagnostic purposes
                if (this.groups.length === 0 && i > 0) {
                    console.log(`📍 First keyframe found at chunk index ${i} (frame ${i} in input, group frame ${this.chunks.length - 1} in output)`);
                    if (orphanedDeltaFrames > 0) {
                        console.warn(`   → This created Group 0 starting at frame ${this.chunks.length - 1}, skipping ${orphanedDeltaFrames} delta frames`);
                    }
                }
                
                this.groups.push({
                    frame: this.chunks.length - 1,  // first frame of this group
                    length: 1,                      // for now, increase with each delta
                    pending: 0,                     // how many frames requested and pending
                    loaded: false,                  // set when all the frames in the group are loaded
                    timestamp: chunk.timestamp,
                });
            } else {
                const lastGroup = this.groups[this.groups.length - 1];
                if (lastGroup) {
                    assert(chunk.timestamp >= lastGroup.timestamp, "out of group chunk timestamp");
                    lastGroup.length++;
                } else {
                    // Delta frame before any keyframe - this is orphaned
                    orphanedDeltaFrames++;
                    if (orphanedDeltaFrames <= 5) {
                        console.debug(`   Skipping orphaned delta frame ${i}`);
                    } else if (orphanedDeltaFrames === 6) {
                        console.debug(`   ... (skipping more orphaned frames)`);
                    }
                }
            }
        }
        
        // Log group structure for diagnostics
        console.log(`📋 Created ${this.groups.length} groups from ${encodedChunks.length} chunks`);
        for (let g = 0; g < this.groups.length; g++) {
            const group = this.groups[g];
            const endFrame = group.frame + group.length - 1;
            if (g<5) console.log(`   Group ${g}: frames ${group.frame}-${endFrame} (${group.length} frames total)`);
        }
        if (orphanedDeltaFrames > 0) {
            console.error(`   ⚠️ WARNING: ${orphanedDeltaFrames} frames were orphaned and not added to any group`);
        }

        this.buildTimestampMap();
    }







    async tryAlternativeDecoding() {
        console.log("Trying alternative H.264 decoding approach...");

        try {
            // Get the original NAL units and analysis
            const nalUnits = H264Decoder.extractNALUnits(new Uint8Array(this.h264Data));
            const analysis = H264Decoder.analyzeH264Stream(this.h264Data);
            const frames = H264Decoder.groupNALUnitsIntoFrames(nalUnits);
            
            // Recreate chunks with SPS/PPS included in keyframes (Annex-B format)
            const fps = 30;
            const frameDuration = 1000000 / fps;
            let timestamp = 0;
            
            this.chunks = [];
            for (const frame of frames) {
                if (frame.nalUnits.length === 0) continue;

                let frameNalUnits = [...frame.nalUnits];
                
                // For keyframes, prepend SPS and PPS
                if (frame.type === 'key') {
                    const spsNal = { data: analysis.spsData };
                    const ppsNal = { data: analysis.ppsData };
                    frameNalUnits = [spsNal, ppsNal, ...frameNalUnits];
                }

                // Create Annex-B format with start codes
                const frameData = H264Decoder.createAnnexBFrame(frameNalUnits);
                
                this.chunks.push(new EncodedVideoChunk({
                    type: frame.type,
                    timestamp: timestamp,
                    duration: frameDuration,
                    data: frameData
                }));
                timestamp += frameDuration;
            }
            
            console.log(`Recreated ${this.chunks.length} chunks in Annex-B format`);
            
            // Try Annex-B decoder configuration (no description needed)
            const annexBConfig = { codec: this.config.codec };
            
            // Close existing decoder
            if (this.decoder && this.decoder.state !== 'closed') {
                try {
                    this.decoder.close();
                } catch (e) {
                    console.warn("Error closing decoder:", e);
                }
            }
            
            // Create new decoder
            this.decoder = new VideoDecoder(this.decoderCallbacks);
            await this.decoder.configure(annexBConfig);
            
            // Try decoding the first keyframe
            this.recreationAttempts = 0;
            
            // Find first keyframe and try to decode it
            for (let i = 0; i < Math.min(5, this.chunks.length); i++) {
                if (this.chunks[i].type === 'key') {
                    try {
                        this.decoder.decode(this.chunks[i]);
                        
                        // Wait briefly to see if decode succeeds
                        await new Promise(resolve => setTimeout(resolve, 100));
                        
                        if (this.decoder.state === 'configured') {
                            console.log("Alternative H.264 format working");
                        } else {
                            console.log("Alternative H.264 format failed, showing error");
                            this.showDecoderError();
                            return;
                        }
                        
                        break;
                    } catch (error) {
                        console.log(`Keyframe ${i} decode failed:`, error.message);
                    }
                }
            }
            
        } catch (error) {
            console.log("Alternative H.264 decoding failed:", error.message);
            this.showDecoderError();
        }
    }
    
    showDecoderError() {
        console.log("H.264 stream incompatible with WebCodecs, showing error image");
        
        // Mark as decoder error
        this.decoderError = true;
        this.fallbackMode = true;
        
        // Create informative error image
        this.createInformativeErrorImage();
        
        // Set up basic video properties if we have them
        if (this.chunks && this.chunks.length > 0) {
            this.frames = this.chunks.length;
        }
        
        // Call loaded callback to indicate we're "ready" (even if in fallback mode)
        // Pass this so the callback knows which videoData loaded
        if (this.loadedCallback) {
            this.loadedCallback(this);
        }
    }
    
    createInformativeErrorImage() {
        // Create a more informative error image with details about the issue
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        
        // Black background
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // White text
        ctx.fillStyle = 'white';
        ctx.font = '24px Arial';
        ctx.textAlign = 'center';
        
        const centerX = canvas.width / 2;
        let y = 100;
        
        ctx.fillText('H.264 Video Decoding Failed', centerX, y);
        y += 40;
        
        ctx.font = '16px Arial';
        ctx.fillText('This H.264 stream is not compatible with WebCodecs', centerX, y);
        y += 30;
        ctx.fillText('The video format may be too old or use unsupported features', centerX, y);
        y += 40;
        
        ctx.fillText('Technical Details:', centerX, y);
        y += 25;
        ctx.font = '14px Arial';
        ctx.fillText(`• Profile: ${this.getProfileName(0x4D)} Level: ${this.getLevelName(0x29)}`, centerX, y);
        y += 20;
        ctx.fillText(`• Frames: ${this.chunks ? this.chunks.length : 'Unknown'}`, centerX, y);
        y += 20;
        ctx.fillText(`• Format: Raw H.264 Elementary Stream`, centerX, y);
        y += 40;
        
        ctx.fillText('Possible solutions:', centerX, y);
        y += 25;
        ctx.fillText('• Re-encode video with modern H.264 settings', centerX, y);
        y += 20;
        ctx.fillText('• Use MP4 container format instead of raw H.264', centerX, y);
        y += 20;
        ctx.fillText('• Try a different browser (Chrome/Edge/Safari)', centerX, y);
        
        this.errorImage = canvas;
    }

    async recreateDecoder() {
        try {
            // Close existing decoder if it exists
            if (this.decoder && this.decoder.state !== 'closed') {
                try {
                    this.decoder.close();
                } catch (e) {
                    // Ignore close errors
                }
            }

            // Create new decoder using base class method
            this.decoder = this.createDecoder();

            // Reconfigure with stored config
            if (this.config) {
                await this.decoder.configure(this.config);
            } else {
                throw new Error("No decoder configuration available");
            }

        } catch (error) {
            console.log("Failed to recreate H.264 decoder:", error.message);
            this.decoderError = true;
        }
    }

    readFileAsArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsArrayBuffer(file);
        });
    }

    /**
     * Update FPS after loading (useful for manual correction)
     * @param {number} newFps - New frame rate
     */
    updateFPS(newFps) {
        if (newFps > 0 && newFps <= 240) {
            console.log(`Updating H.264 FPS from ${Sit.fps} to ${newFps}`);
            this.detectedFps = newFps;

            // Only the timeline-owning (primary) video drives Sit.fps / Sit.frames
            // (see C1, 2.70.0 review).
            if (this.ownsTimeline) {
                Sit.fps = newFps;
                Sit.fpsOverride = newFps;

                // Update frame timing if needed
                updateSitFrames();
            }

            console.log(`✓ FPS updated to ${newFps}`);
        } else {
            showError(`Invalid FPS value: ${newFps}. Must be between 0 and 240.`);
        }
    }

    /**
     * Get debug info including FPS detection details
     */
    getDebugFPSInfo() {
        return {
            detectedFps: this.detectedFps,
            currentFps: Sit.fps,
            wasProvided: !!this.v?.fps,
            providedFps: this.v?.fps
        };
    }
    
    dispose() {
        // Clear callbacks to prevent them from firing after disposal
        this.loadedCallback = null;
        this.errorCallback = null;
        
        // Call parent dispose
        super.dispose();
    }
}
