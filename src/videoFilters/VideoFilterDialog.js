// Live export preview. Keep expensive signal processing out of the main bundle.
import {blockViewEvents} from "../DragResizeUtils";
import {Globals} from "../Globals";
import {captureModalKeyboard} from "../ModalKeyboard";
import {DEFAULT_IMAGE_ENCODING, encodeRenderedImage} from "../ImageExporter";
import {padVideoFrame} from "../VideoFrameCanvas";
import {AnalogVideoFilter} from "./AnalogVideoFilter";
import {
    applyScreenPreset, applySignalPreset, BARREL_DISTORTION, DEFAULT_ENCODING,
    filterOutputSize, isVideoFilterActive, loadVideoFilterPreferences, recommendedBitrateMbps, SCREEN_PRESETS, SIGNAL_FORMATS,
} from "./VideoFilterSettings";
import {checkbox, dropdown, element, part, previewTransport, renderControls, section, slider, smallButton} from "./RenderControls";
import {renderPreviewStyle} from "./RenderPreviewStyle";

const STORAGE_KEY = "sitrec-video-filter-settings";

// Settings survive across exports and across sessions: nobody wants to dial in a
// third-generation tape look twice.
function loadSavedSettings() {
    const settings = loadVideoFilterPreferences(STORAGE_KEY);
    // Older preferences stored the former fixed default even if untouched.
    settings.encoding.autoBitrate ??= settings.encoding.bitrateMbps === DEFAULT_ENCODING.bitrateMbps;
    settings.image = {...DEFAULT_IMAGE_ENCODING, ...settings.image, format: "png"};
    // Keep the tuning, but require an explicit choice to apply effects on each export.
    settings.signal.format = "digital";
    settings.screen.enabled = false;
    return settings;
}

function saveSettings(settings) {
    try {
        window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
        // Private browsing, quota, or storage disabled - not worth interrupting an export for.
    }
}

// ─── Preview source ──────────────────────────────────────────────────────────

// SMPTE-style colour bars. A far better test of an analog chain than a photograph:
// the saturated vertical edges are exactly what makes chroma bleed, dot crawl and
// cross-colour visible, and the ramp shows what the exposure curve is doing.
function drawColourBars(ctx, width, height) {
    const bars = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];
    const barHeight = height * 0.67;
    for (let i = 0; i < bars.length; i++) {
        ctx.fillStyle = bars[i];
        ctx.fillRect(Math.round(i * width / bars.length), 0, Math.ceil(width / bars.length), barHeight);
    }
    // Reverse chroma strip.
    const strip = ["#0000c0", "#131313", "#c000c0", "#131313", "#00c0c0", "#131313", "#c0c0c0"];
    for (let i = 0; i < strip.length; i++) {
        ctx.fillStyle = strip[i];
        ctx.fillRect(Math.round(i * width / strip.length), barHeight, Math.ceil(width / strip.length), height * 0.08);
    }
    // Pluge and a luminance ramp along the bottom.
    const bottom = barHeight + height * 0.08;
    const bottomHeight = height - bottom;
    for (let x = 0; x < width; x++) {
        const v = Math.round(255 * x / width);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, bottom, 1, bottomHeight);
    }
    // Fine vertical grating - the frequency that rainbows on a composite decoder.
    ctx.fillStyle = "#ffffff";
    for (let x = Math.round(width * 0.72); x < width * 0.95; x += 4) {
        ctx.fillRect(x, height * 0.05, 2, barHeight * 0.35);
    }
}

export function showVideoFilterDialog({title, preview, formatOptions, formatId}) {
    const settings = loadSavedSettings();
    if (formatId && Object.values(formatOptions).includes(formatId)) settings.encoding.formatId = formatId;
    if (Globals.validationMode) return Promise.resolve(settings);

    return new Promise(resolve => {
        const overlay = element("div");
        overlay.dataset.renderDialog = "true";
        blockViewEvents(overlay);
        element("style", null, overlay).textContent = renderPreviewStyle;
        const dialog = part(overlay, "dialog");
        dialog.setAttribute("aria-label", title);
        const sidebar = part(dialog, "sidebar");
        const header = part(sidebar, "header");
        part(header, "heading", title, "h2");
        const scroll = part(sidebar, "scroll");
        const actions = part(sidebar, "actions");
        const cancelButton = part(actions, "cancel", "Cancel", "button");
        cancelButton.title = "Cancel (Esc)";
        const renderButton = part(actions, "render", "Render Video", "button");
        const viewer = part(dialog, "viewer");
        const info = part(viewer, "info");
        const previewNote = part(info, "note");
        const barsInput = checkbox(info, "Test pattern", {bars: false}, "bars", () => changed()).input;
        barsInput.parentElement.title = "Preview only. The test pattern is never exported.";
        const stage = part(viewer, "stage");
        const previewCanvas = element("canvas", null, stage);
        previewCanvas.dataset.renderPreview = "true";
        const status = part(stage, "status", "Preparing preview…");
        status.setAttribute("role", "status");
        const transport = previewTransport(viewer, preview, () => requestDraw());
        // After a pointer selection, Space should play the new preview. Keep
        // keyboard focus on the choice for users navigating with Tab and Space.
        sidebar.addEventListener("click", event => {
            if (event.detail && event.target.closest(".rp-choice")) transport.scrub.focus({preventScroll: true});
        });
        const canEncode = Object.keys(formatOptions).length > 0;
        const sync = renderControls({header, scroll, preview, canEncode, update: () => updateTarget()});
        const effectNote = part(scroll, "hint");
        effectNote.textContent = "Scene Video Format Effects are included. Signal settings add further effects.";
        effectNote.hidden = true;

        const controls = [];
        const refreshAll = () => controls.forEach(c => c.refresh());
        // Setting changes reset the filter. Continuous playback keeps its
        // exposure, noise sequence and previous-field history between samples.
        let revision = 0, dirty = true, resetFilter = true, timer = null;
        function requestDraw() {
            revision++;
            dirty = true;
            schedule();
        }
        function changed() {
            resetFilter = true;
            requestDraw();
        }

        // ── Signal format ──
        const signalBody = section(scroll, "Signal Format");
        const formatNames = Object.fromEntries(
            Object.entries(SIGNAL_FORMATS).map(([key, format]) => [key, format.name])
        );
        const formatDescription = element("div", "font-size: 11px; color: #999; margin: 2px 0 8px 0; min-height: 28px;", signalBody);

        const signalParams = element("div", null, signalBody);

        const updateFormatDescription = () => {
            formatDescription.textContent = SIGNAL_FORMATS[settings.signal.format]?.description ?? "";
            const native = SIGNAL_FORMATS[settings.signal.format]?.native;
            resolutionSelect.parentElement.hidden = !native;
            if (native) {
                resolutionSelect.options[1].textContent =
                    `Format native (${native.width}x${native.height})`;
            }
            signalParams.hidden = settings.signal.format === "digital";
        };

        dropdown(signalBody, "Format", formatNames, settings.signal.format, (value) => {
            applySignalPreset(settings, value);
            updateFormatDescription();
            refreshAll();
            changed();
        });

        const resolutionSelect = dropdown(signalBody, "Output resolution", {
            viewport: "As rendered",
            native: "Format native",
        }, settings.signal.resolution, (value) => {
            settings.signal.resolution = value;
            changed();
        });

        // Detailed signal parameters, hidden behind their own fold - the presets are
        // right for almost everyone, and there are a lot of them.
        const detail = section(signalParams, "Signal detail", false);
        const sig = settings.signal;
        controls.push(slider(detail, "Luma bandwidth (MHz)", sig, "lumaMHz", 0.5, 6, 0.05, changed));
        controls.push(slider(detail, "Chroma bandwidth (MHz)", sig, "chromaMHz", 0.1, 2, 0.02, changed));
        controls.push(slider(detail, "Chroma timing error (px)", sig, "chromaDelayPx", -8, 8, 0.1, changed, 1));
        controls.push(slider(detail, "Edge pre-emphasis", sig, "sharpen", 0, 1.5, 0.01, changed));
        controls.push(slider(detail, "Comb filter", sig, "comb", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Y/C separation", sig, "ycSeparation", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Chroma gain", sig, "chromaGain", 0, 2, 0.01, changed));
        controls.push(slider(detail, "Hue error", sig, "hueError", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Time-base error", sig, "jitter", 0, 1.5, 0.01, changed));
        controls.push(slider(detail, "Head switching", sig, "headSwitch", 0, 1.5, 0.01, changed));
        controls.push(slider(detail, "Tape noise", sig, "noiseLevel", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Dropouts", sig, "dropouts", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Interlace combing", sig, "interlace", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Ghosting", sig, "ghosting", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Scan lines", sig, "scanlines", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Vertical chroma smear", sig, "chromaVBlur", 0, 1, 0.01, changed));
        controls.push(slider(detail, "Tape generations", sig, "generations", 1, 4, 1, changed, 0));

        // ── Recorded off a screen ──
        const screenBody = section(scroll, "Recorded off a screen", false);
        const screenNote = element("div", "font-size: 11px; color: #999; margin-bottom: 6px;", screenBody);
        screenNote.textContent = "Simulates filming the video playing on a screen with a phone.";

        // The enable toggle is built before the controls it gates, so it sits above them.
        let screenControls;
        const updateScreenEnabled = () => {
            screenControls.style.opacity = settings.screen.enabled ? "1" : "0.4";
            screenControls.inert = !settings.screen.enabled;
        };
        controls.push(checkbox(screenBody, "Recorded off a screen", settings.screen, "enabled", () => {
            updateScreenEnabled();
            changed();
        }));
        screenControls = element("div", null, screenBody);

        const screenPresetNames = Object.fromEntries(
            Object.entries(SCREEN_PRESETS).filter(([, p]) => p.values).map(([key, p]) => [key, p.name])
        );
        dropdown(screenControls, "Camera", screenPresetNames, settings.screen.preset, (value) => {
            applyScreenPreset(settings, value);
            refreshAll();
            changed();
        });

        const scr = settings.screen;

        // The physical setup: these decide how much of the frame the screen fills, so
        // stepping back really does let the dark room into shot around it.
        const cameraBody = section(screenControls, "Camera and screen", true);
        controls.push(slider(cameraBody, "Camera HFOV (deg)", scr, "hfov", 10, 140, 1, changed, 0));
        controls.push(slider(cameraBody, "Aspect ratio", scr, "cameraAspect", 0.5, 3, 0.01, changed));
        controls.push(slider(cameraBody, "Screen width (m)", scr, "screenWidthM", 0.1, 5, 0.01, changed));
        controls.push(slider(cameraBody, "Distance (m)", scr, "screenDistanceM", 0.1, 10, 0.01, changed));
        controls.push(slider(cameraBody, "Extra crop", scr, "zoom", 0.5, 2, 0.01, changed));

        const handheldBody = section(screenControls, "Handheld", true);
        controls.push(slider(handheldBody, "Wobble", scr, "handheld", 0, 2, 0.01, changed));
        controls.push(slider(handheldBody, "Wobble speed", scr, "handheldSpeed", 0.1, 3, 0.05, changed));
        controls.push(slider(handheldBody, "Wobble variation", scr, "handheldVariation", 0, 1, 0.01, changed));
        controls.push(slider(handheldBody, "Slow drift", scr, "handheldDrift", 0, 2, 0.01, changed));
        controls.push(slider(handheldBody, "Rotation", scr, "handheldRotation", 0, 2, 0.01, changed));

        const exposureBody = section(screenControls, "Exposure", true);
        controls.push(checkbox(exposureBody, "Auto exposure", scr, "autoExposure", changed));
        controls.push(slider(exposureBody, "Exposure bias", scr, "exposureBias", -0.5, 1.5, 0.01, changed));
        controls.push(slider(exposureBody, "Adaptation speed", scr, "exposureSpeed", 0, 1, 0.01, changed));
        controls.push(slider(exposureBody, "Highlight knee", scr, "knee", 0.1, 1, 0.01, changed));
        controls.push(slider(exposureBody, "Highlight clipping", scr, "clip", 0, 1, 0.01, changed));
        controls.push(slider(exposureBody, "Black crush", scr, "blackCrush", 0, 0.4, 0.005, changed, 3));
        controls.push(slider(exposureBody, "Black lift", scr, "blackLift", 0, 0.15, 0.002, changed, 3));
        controls.push(slider(exposureBody, "Bloom", scr, "bloom", 0, 2, 0.01, changed));

        const lensBody = section(screenControls, "Lens and screen", false);
        controls.push(slider(lensBody, "Keystone", scr, "keystone", -0.4, 0.4, 0.005, changed, 3));
        const {label, min, max, step, tooltip} = BARREL_DISTORTION;
        const distortion = slider(lensBody, label, scr, "barrel", min, max, step, changed, 3);
        distortion.input.parentElement.title = tooltip;
        controls.push(distortion);
        controls.push(slider(lensBody, "Chromatic aberration", scr, "aberration", 0, 0.01, 0.0002, changed, 4));
        controls.push(slider(lensBody, "Edge softness", scr, "edgeSoftness", 0, 4, 0.05, changed));
        controls.push(slider(lensBody, "Screen grid / moire", scr, "gridDepth", 0, 0.6, 0.005, changed, 3));
        controls.push(slider(lensBody, "Grid pitch", scr, "gridPitch", 0.15, 0.7, 0.005, changed, 3));
        controls.push(slider(lensBody, "Refresh beat", scr, "beat", 0, 0.4, 0.005, changed, 3));
        controls.push(slider(lensBody, "Beat bars", scr, "beatBars", 0.5, 5, 0.1, changed, 1));
        controls.push(slider(lensBody, "Beat speed", scr, "beatSpeed", 0, 0.5, 0.005, changed, 3));
        controls.push(slider(lensBody, "Glass reflection", scr, "glare", 0, 0.5, 0.005, changed, 3));
        controls.push(slider(lensBody, "Bezel width", scr, "bezelWidth", 0, 0.15, 0.002, changed, 3));
        controls.push(slider(lensBody, "Bezel brightness", scr, "bezelLevel", 0, 0.5, 0.005, changed, 3));
        controls.push(slider(lensBody, "Vignette", scr, "vignette", 0, 1, 0.01, changed));
        controls.push(slider(lensBody, "Sensor noise", scr, "noise", 0, 0.15, 0.002, changed, 3));

        // ── Compression ──
        const encodingBody = section(scroll, "Video Compression", true);
        let codecSelect = null;
        let encodableFormatIds = null;
        if (formatOptions && Object.keys(formatOptions).length > 0) {
            const inverted = Object.fromEntries(Object.entries(formatOptions).map(([name, id]) => [id, name]));
            encodableFormatIds = Object.values(formatOptions);
            // A remembered container the browser cannot encode has to be corrected even
            // when there is no dropdown to correct it with - a Firefox profile carries a
            // stored "mp4-h264" that Chrome wrote, and vice versa.
            if (!inverted[settings.encoding.formatId]) {
                settings.encoding.formatId = encodableFormatIds[0];
            }
            if (encodableFormatIds.length > 1) {
                codecSelect = dropdown(encodingBody, "Container / codec", inverted, settings.encoding.formatId, (value) => {
                    settings.encoding.formatId = value;
                });
            }
        }
        const auto = checkbox(encodingBody, "Automatic bitrate", settings.encoding, "autoBitrate", () => refreshBitrate());
        auto.input.parentElement.title = "Scale the bitrate with output size and frame rate. Adjust the value to set a fixed bitrate.";
        const bitrateControl = slider(encodingBody, "Bitrate (Mbit/s)", settings.encoding, "bitrateMbps", 0.5, 120, 0.5, () => {
            settings.encoding.autoBitrate = false;
            auto.refresh();
        }, 1);
        function refreshBitrate() {
            if (!settings.encoding.autoBitrate || barsInput.checked) return;
            settings.encoding.bitrateMbps = recommendedBitrateMbps(previewCanvas.width, previewCanvas.height, preview.plan.fps);
            bitrateControl.refresh();
        }
        const keyframeControl = slider(encodingBody, "Keyframe interval (frames)", settings.encoding, "keyFrameInterval", 1, 120, 1, () => {}, 0);
        controls.push(bitrateControl, keyframeControl);

        const encodingDefaultsRow = element("div", "display: flex; justify-content: flex-end; margin-top: 8px;", encodingBody);
        smallButton(encodingDefaultsRow, "Defaults").onclick = () => {
            Object.assign(settings.encoding, DEFAULT_ENCODING, {autoBitrate: true});
            auto.refresh();
            refreshBitrate();
            // The default container is MP4, which not every browser can encode. Restoring
            // it blindly would hand the export a codec this one has no encoder for.
            if (encodableFormatIds && !encodableFormatIds.includes(settings.encoding.formatId)) {
                settings.encoding.formatId = encodableFormatIds[0];
            }
            if (codecSelect) codecSelect.value = settings.encoding.formatId;
            bitrateControl.refresh();
            keyframeControl.refresh();
        };

        const imageBody = section(scroll, "Image Compression", true);
        const imageFormat = dropdown(imageBody, "Format", {png: "None (PNG)", jpeg: "JPEG (.jpg)"}, settings.image.format, value => {
            settings.image.format = value;
            quality.input.parentElement.hidden = value !== "jpeg";
            changed();
        });
        imageFormat.dataset.imageFormat = "true";
        const quality = slider(imageBody, "JPEG quality", settings.image, "quality", 0.1, 1, 0.01, changed, 2);
        quality.input.parentElement.hidden = settings.image.format !== "jpeg";
        controls.push(quality);
        scroll.insertBefore(encodingBody.parentElement, signalBody.parentElement);
        scroll.insertBefore(imageBody.parentElement, signalBody.parentElement);

        let filter = null, filterKey, pattern, imageBlob;
        let pending = null, closed = false, accepting = false;
        const ctx = previewCanvas.getContext("2d");
        function updateTarget() {
            transport.pause();
            transport.refresh();
            sync();
            const still = preview.output === "image";
            const panorama = preview.target === "panorama";
            renderButton.textContent = panorama ? "Export Look Panorama" : still ? "Render Single Image" : "Render Video";
            renderButton.disabled = true;
            imageBody.parentElement.hidden = !still || panorama;
            encodingBody.parentElement.hidden = still;
            signalBody.parentElement.hidden = screenBody.parentElement.hidden = panorama || preview.photorealistic;
            barsInput.parentElement.hidden = panorama;
            if (panorama) barsInput.checked = false;
            changed();
        }

        function filteredCanvas(source) {
            const active = preview.target !== "panorama" && !preview.photorealistic && isVideoFilterActive(settings);
            const {fps} = preview.plan;
            if (!active) {
                filter?.dispose();
                filter = null;
                return source;
            }
            const out = filterOutputSize(settings, source.width, source.height);
            const width = Math.ceil(out.width / 2) * 2;
            const height = Math.ceil(out.height / 2) * 2;
            const key = [width, height, fps].join("/");
            if (resetFilter || filterKey !== key) {
                filter?.dispose();
                filter = null;
                resetFilter = false;
            }
            if (!filter) {
                filter = new AnalogVideoFilter({width, height, settings, fps});
                filterKey = key;
            }
            // A held-frame fade advances on the output timeline, whereas a
            // tile refresh or saving a paused still keeps the same index.
            return filter.filterFrame(source, preview.index);
        }

        async function redraw(settle = false) {
            const current = revision;
            const test = barsInput.checked;
            if (test && !pattern) {
                pattern = document.createElement("canvas");
                pattern.width = 640;
                pattern.height = 480;
                drawColourBars(pattern.getContext("2d"), pattern.width, pattern.height);
            }
            const source = test ? pattern : await preview.render({settle});
            if (closed || current !== revision) return;
            const rendered = filteredCanvas(source);
            const image = preview.output === "image" && preview.target !== "panorama";
            // A PNG round trip would encode and decode every playback frame
            // without changing a pixel. Only a lossy still needs that preview.
            const encode = image && (settle || (!transport.playing && settings.image.format === "jpeg"));
            const blob = encode ? await encodeRenderedImage(rendered, settings.image) : null;
            if (closed || current !== revision) return;
            const bitmap = blob?.type === "image/jpeg" ? await createImageBitmap(blob) : null;
            try {
                if (closed || current !== revision) return;
                const display = bitmap ?? (image ? rendered : padVideoFrame(rendered));
                const {width, height} = display;
                if (previewCanvas.width !== width) previewCanvas.width = width;
                if (previewCanvas.height !== height) previewCanvas.height = height;
                ctx.drawImage(display, 0, 0);
                if (preview.output === "video") refreshBitrate();
                if (preview.target === "script") transport.refresh();
                imageBlob = blob;
                const fps = Number(preview.plan.fps.toFixed(2));
                const details = preview.output === "video" ? " · " + fps + " fps · before compression" : "";
                previewNote.textContent = (test ? "Test pattern · " : "") + width + " × " + height + details;
                if (!test && preview.photorealistic && preview.noStyledSurfaces) {
                    previewNote.textContent += " · No eligible Main or Look surfaces in this frame";
                }
                effectNote.hidden = !preview.sceneEffectsIncluded || test || preview.target === "panorama";
                status.hidden = true;
                if (!accepting) renderButton.disabled = !!preview.unavailable(preview.target)
                    || (preview.output === "video" && !canEncode);
            } finally {
                bitmap?.close();
            }
        }

        function failed(error) {
            if (closed) return;
            transport.pause();
            status.hidden = false;
            status.textContent = error.message;
            renderButton.disabled = true;
            console.warn("Render preview failed");
        }

        function schedule(delay = 0) {
            if (timer === null && !closed && !accepting && !pending && (dirty || transport.playing)) {
                timer = setTimeout(tick, delay);
            }
        }
        function tick() {
            clearTimeout(timer);
            timer = null;
            if (closed || accepting || pending) return;
            if (transport.advance()) dirty = true;
            if (!dirty) return schedule(8);
            dirty = false;
            const start = performance.now();
            pending = redraw().catch(failed).finally(() => {
                pending = null;
                schedule(Math.max(0, 16 - (performance.now() - start)));
            });
        }

        function cleanup(result) {
            if (closed) return;
            closed = true;
            preview.closed = true;
            clearTimeout(timer);
            clearInterval(refresh);
            window.removeEventListener("resize", changed);
            releaseKeyboard();
            overlay.remove();
            // Wait for any decoder or image work to release its capture before
            // restoring the project playhead. The dialog closes immediately.
            const finish = () => {
                filter?.dispose();
                resolve(result);
            };
            Promise.resolve(pending).then(finish, finish);
        }

        async function accept() {
            if (closed || accepting || renderButton.disabled) return;
            accepting = true;
            transport.pause();
            renderButton.disabled = true;
            header.inert = scroll.inert = viewer.inert = true;
            try {
                if (pending) await pending;
                if (closed) return;
                const outputKind = preview.output;
                if (outputKind === "image" && preview.target !== "panorama") {
                    barsInput.checked = false;
                    status.textContent = "Preparing image…";
                    status.hidden = false;
                    imageBlob = null;
                    pending = redraw(true).finally(() => { pending = null; });
                    await pending;
                    if (closed) return;
                    if (!imageBlob) throw new Error("The image could not be rendered.");
                }
                saveSettings(settings);
                // Preserve filter tuning for other targets while leaving
                // the scripted comparison panes free of screen effects.
                const selected = preview.photorealistic ? {encoding: settings.encoding} : settings;
                cleanup({...selected, outputKind, frame: preview.frame, ...(imageBlob ? {imageBlob} : {})});
            } catch (error) {
                if (closed) return;
                accepting = false;
                header.inert = scroll.inert = viewer.inert = false;
                status.hidden = false;
                status.textContent = "Render failed. " + error.message;
                renderButton.disabled = false;
            }
        }

        renderButton.onclick = accept;
        cancelButton.onclick = () => cleanup(null);
        previewCanvas.onclick = () => {
            transport.toggle();
            transport.scrub.focus({preventScroll: true});
        };
        previewCanvas.title = "Click to play or pause";
        updateFormatDescription();
        updateScreenEnabled();
        updateTarget();
        document.body.appendChild(overlay);
        const releaseKeyboard = captureModalKeyboard(dialog, {
            initialFocus: transport.scrub, onCancel: () => cleanup(null),
            onKeyDown: (event, focused) => !accepting && transport.onKeyDown(event, focused),
        });
        window.addEventListener("resize", changed);
        const refresh = setInterval(() => {
            if (!overlay.isConnected) return cleanup(null);
            if (accepting || pending || dirty || transport.playing || barsInput.checked) return;
            if (preview.poll()) {
                transport.refresh();
                dirty = true;
                tick();
            }
        }, 750);
        tick();
    });
}
