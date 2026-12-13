// The "before you render" dialog: pick a signal format, tune the analog and
// off-a-screen simulations, set the compression, and see all of it running on a real
// frame before committing to an export that may take minutes.
//
// Lazily imported by VideoExporter, so none of this - nor the filter chain it pulls in
// with it - is in the main bundle.

import {blockViewEvents} from "../DragResizeUtils";
import {Globals} from "../Globals";
import {captureModalKeyboard} from "../ModalKeyboard";
import {DEFAULT_IMAGE_ENCODING, encodeRenderedImage} from "../ImageExporter";
import {padVideoFrame} from "../VideoFrameCanvas";
import {AnalogVideoFilter} from "./AnalogVideoFilter";
import {
    applyScreenPreset,
    applySignalPreset,
    DEFAULT_ENCODING,
    defaultVideoFilterSettings,
    filterOutputSize,
    isVideoFilterActive,
    SCREEN_PRESETS,
    SIGNAL_FORMATS,
} from "./VideoFilterSettings";

const STORAGE_KEY = "sitrec-video-filter-settings";
const PREVIEW_FPS = 30;
// Below this the two columns would each be too narrow to use, so they stack instead.
const TWO_COLUMN_MIN_WIDTH = 800;

// Settings survive across exports and across sessions: nobody wants to dial in a
// third-generation tape look twice.
function loadSavedSettings() {
    const settings = defaultVideoFilterSettings();
    settings.image = {...DEFAULT_IMAGE_ENCODING};
    try {
        const raw = window.localStorage?.getItem(STORAGE_KEY);
        if (!raw) return settings;
        const saved = JSON.parse(raw);

        // Lay the SAVED format's preset down before merging, so a parameter added since
        // the settings were written falls back to that format's value and not to the
        // inert digital one. Getting this wrong is quiet rather than loud: a stored VHS
        // setup that predates the tape-noise level would have come back with no noise at
        // all, and nothing on screen would say why.
        if (SIGNAL_FORMATS[saved.signal?.format]) applySignalPreset(settings, saved.signal.format);
        if (SCREEN_PRESETS[saved.screen?.preset]?.values) applyScreenPreset(settings, saved.screen.preset);

        for (const section of ["signal", "screen", "encoding", "image"]) {
            if (saved[section]) Object.assign(settings[section], saved[section]);
        }
        if (!SCREEN_PRESETS[settings.screen.preset]) settings.screen.preset = "handheld";

        // An export starts UNFILTERED however the last one was set up. Restoring the
        // format would mean a tape look, tried once weeks ago, silently applied to
        // someone's next export - a filter is destructive and easy not to notice until
        // the file is already published. What each stage was tuned TO is still restored,
        // so re-selecting a format or re-ticking the camera brings the settings back;
        // only the choice to apply them has to be made again, deliberately, each time.
        settings.image.format = "png";
        settings.signal.format = "digital";
        settings.screen.enabled = false;
    } catch (e) {
        // Corrupt or unavailable storage: fall back to defaults rather than fail to open.
    }
    return settings;
}

function saveSettings(settings) {
    try {
        window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
        // Private browsing, quota, or storage disabled - not worth interrupting an export for.
    }
}

// ─── Small DOM builders, matching the other Sitrec dialogs ───────────────────

const LABEL_STYLE = "font-size: 13px; color: #ddd; flex: 1; min-width: 0;";

function element(tag, style, parent) {
    const el = document.createElement(tag);
    if (style) el.style.cssText = style;
    if (parent) parent.appendChild(el);
    return el;
}

function section(parent, title, open = false) {
    const details = element("details", `
        margin-bottom: 8px; background: #333; border-radius: 5px; padding: 8px 10px;
    `, parent);
    details.open = open;
    const summary = element("summary", `
        cursor: pointer; font-size: 14px; font-weight: bold; color: #fff;
        user-select: none; outline: none;
    `, details);
    summary.textContent = title;
    return element("div", "padding-top: 8px;", details);
}

function row(parent) {
    return element("div", "display: flex; align-items: center; gap: 8px; margin: 5px 0;", parent);
}

function slider(parent, label, object, key, min, max, step, onChange, digits = 2) {
    const container = row(parent);
    const name = element("label", LABEL_STYLE, container);
    name.textContent = label;

    const input = element("input", "width: 130px; flex-shrink: 0;", container);
    input.type = "range";
    input.setAttribute("aria-label", label);
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = object[key];

    const readout = element("span", "font-size: 12px; color: #9c9; width: 46px; text-align: right; flex-shrink: 0;", container);
    readout.textContent = Number(object[key]).toFixed(digits);

    input.oninput = () => {
        object[key] = parseFloat(input.value);
        readout.textContent = object[key].toFixed(digits);
        onChange();
    };
    return {input, readout, refresh: () => {
        input.value = object[key];
        readout.textContent = Number(object[key]).toFixed(digits);
    }};
}

function checkbox(parent, label, object, key, onChange) {
    const container = row(parent);
    const input = element("input", "width: 16px; height: 16px; flex-shrink: 0;", container);
    input.type = "checkbox";
    input.checked = !!object[key];
    const name = element("label", LABEL_STYLE + " cursor: pointer;", container);
    name.textContent = label;
    name.onclick = () => { input.checked = !input.checked; input.onchange(); };
    input.onchange = () => { object[key] = input.checked; onChange(); };
    return {input, refresh: () => { input.checked = !!object[key]; }};
}

function dropdown(parent, label, options, value, onChange) {
    const container = row(parent);
    const name = element("label", LABEL_STYLE, container);
    name.textContent = label;
    const select = element("select", `
        flex: 1.4; min-width: 0; padding: 4px; background: #222; color: #eee;
        border: 1px solid #555; border-radius: 3px; font-size: 13px;
    `, container);
    for (const [key, text] of Object.entries(options)) {
        const option = element("option", null, select);
        option.value = key;
        option.textContent = text;
    }
    select.value = value;
    select.setAttribute("aria-label", label);
    select.onchange = () => onChange(select.value);
    return select;
}

// A quiet button that sits inside a settings section, rather than one of the big
// commit buttons along the bottom of the dialog.
function smallButton(parent, text) {
    const btn = element("button", `
        padding: 5px 12px; border: none; border-radius: 4px; cursor: pointer;
        font-size: 12px; color: #ddd; background: #4a4a4a;
    `, parent);
    btn.textContent = text;
    return btn;
}

function button(parent, text, background) {
    const btn = element("button", `
        flex: 1; padding: 10px 16px; border: none; border-radius: 4px; cursor: pointer;
        font-size: 14px; color: white; background: ${background};
    `, parent);
    btn.textContent = text;
    return btn;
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

// Snapshot whatever the caller offers as a preview source, once, into our own canvas.
function buildSourceCanvas(getPreviewCanvas, useBars) {
    const canvas = document.createElement("canvas");
    const source = useBars ? null : (getPreviewCanvas ? getPreviewCanvas() : null);
    if (source && source.width > 0 && source.height > 0) {
        canvas.width = source.width;
        canvas.height = source.height;
        canvas.getContext("2d").drawImage(source, 0, 0);
    } else {
        canvas.width = 640;
        canvas.height = 480;
        drawColourBars(canvas.getContext("2d"), canvas.width, canvas.height);
    }
    return canvas;
}

// ─── The dialog ──────────────────────────────────────────────────────────────

/**
 * Show the export settings dialog.
 *
 * @param {object} options
 * @param {string} [options.title]              heading, naming the export about to run
 * @param {function} [options.getPreviewCanvas] returns a canvas holding a representative
 *                                              frame, for the live preview
 * @param {function} [options.refreshPreview]   refreshes that canvas and returns its
 *                                              frame number, or undefined if unchanged
 * @param {object} [options.formatOptions]      {displayName: formatId} of usable containers
 * @returns {Promise<object|null>} the settings, or null if the export was cancelled
 */
export function showVideoFilterDialog({title = "Render Video", getPreviewCanvas = null, refreshPreview = null, formatOptions = null, formatId = null,
    sceneEffectsIncluded = false, allowImage = false, frame = 0, fps = PREVIEW_FPS} = {}) {
    const settings = loadSavedSettings();
    if (formatId && (!formatOptions || Object.values(formatOptions).includes(formatId))) {
        settings.encoding.formatId = formatId;
    }

    // No user to answer in a validation or regression run: take the saved settings and
    // let the export proceed unattended, the way the other Sitrec dialogs do.
    if (Globals.validationMode) {
        console.log("showVideoFilterDialog (suppressed dialog): using saved settings");
        return Promise.resolve(settings);
    }

    return new Promise((resolve) => {
        const overlay = element("div", `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.7); z-index: 10000;
            display: flex; align-items: center; justify-content: center;
        `);
        blockViewEvents(overlay);

        // Side by side, and as tall as the window allows: the settings list is long, and
        // reading it through a short scrolling window means never seeing the section you
        // are not currently in. The preview sits beside it rather than above it so it
        // stays visible while you work down the parameters.
        const twoColumn = window.innerWidth >= TWO_COLUMN_MIN_WIDTH;
        const dialog = element("div", `
            background: #2a2a2a; padding: 12px; box-sizing: border-box;
            width: 100vw; height: 100dvh;
            display: flex; flex-direction: column;
            box-shadow: 0 4px 20px rgba(0,0,0,0.5);
            font-family: Arial, sans-serif; color: white;
        `, overlay);

        overlay.dataset.renderDialog = "true";
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-label", title);
        const heading = element("h3", "margin: 0 0 10px 0; font-size: 18px; flex-shrink: 0;", dialog);
        heading.textContent = title;
        if (sceneEffectsIncluded) {
            const note = element("div", "margin-bottom: 10px; font-size: 12px; color: #bbb;", dialog);
            note.textContent = "The scene's Video Format Effects are included. Settings below add further effects.";
        }

        const body = element("div", `
            display: grid; grid-template-columns: ${twoColumn ? "380px minmax(0, 1fr)" : "minmax(0, 1fr)"};
            grid-template-rows: ${twoColumn ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)"};
            gap: 14px; flex: 1; min-height: 0;
        `, dialog);

        // ── Settings, filling the full height of the dialog ──
        const scroll = element("div", `
            overflow-y: auto; flex: 1 1 auto; min-height: 0; min-width: 0; padding-right: 6px;
        `, body);

        // The preview gets every pixel left after the settings column and footer.
        const previewWrap = element("div", "display: flex; flex-direction: column; min-width: 0; min-height: 0;", body);
        const previewStage = element("div", "flex: 1; min-height: 0; background: #000;", previewWrap);
        const previewCanvas = element("canvas", "width: 100%; height: 100%; object-fit: contain; display: block;", previewStage);
        previewCanvas.dataset.renderPreview = "true";
        const resize = () => {
            const wide = window.innerWidth >= TWO_COLUMN_MIN_WIDTH;
            body.style.gridTemplateColumns = wide ? "380px minmax(0, 1fr)" : "minmax(0, 1fr)";
            body.style.gridTemplateRows = wide ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)";
            previewWrap.style.order = wide ? "0" : "-1";
        };
        window.addEventListener("resize", resize);
        resize();
        const previewBar = element("div", "display: flex; align-items: center; gap: 10px; margin-top: 5px;", previewWrap);
        const previewNote = element("span", "font-size: 11px; color: #999; flex: 1;", previewBar);
        const barsToggle = element("label", "font-size: 11px; color: #bbb; cursor: pointer; user-select: none; white-space: nowrap;", previewBar);
        const barsInput = element("input", "vertical-align: middle; margin-right: 4px;", barsToggle);
        barsInput.type = "checkbox";
        barsToggle.appendChild(document.createTextNode("Test pattern (preview only)"));

        const controls = [];
        const refreshAll = () => controls.forEach(c => c.refresh && c.refresh());

        let previewDirty = true;
        const changed = () => { previewDirty = true; };

        // ── Signal format ──
        const signalBody = section(scroll, "Signal Format", true);
        const formatNames = Object.fromEntries(
            Object.entries(SIGNAL_FORMATS).map(([key, format]) => [key, format.name])
        );
        const formatDescription = element("div", "font-size: 11px; color: #999; margin: 2px 0 8px 0; min-height: 28px;", signalBody);

        const signalParams = element("div", null, signalBody);

        const updateFormatDescription = () => {
            formatDescription.textContent = SIGNAL_FORMATS[settings.signal.format]?.description ?? "";
            const native = SIGNAL_FORMATS[settings.signal.format]?.native;
            resolutionSelect.parentElement.style.display = native ? "" : "none";
            if (native) {
                resolutionSelect.options[1].textContent =
                    `Format native (${native.width}x${native.height})`;
            }
            signalParams.style.display = settings.signal.format === "digital" ? "none" : "";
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
            screenControls.style.pointerEvents = settings.screen.enabled ? "" : "none";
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
        controls.push(slider(lensBody, "Barrel distortion", scr, "barrel", 0, 0.3, 0.005, changed, 3));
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
        const bitrateControl = slider(encodingBody, "Bitrate (Mbit/s)", settings.encoding, "bitrateMbps", 0.5, 60, 0.5, () => {}, 1);
        const keyframeControl = slider(encodingBody, "Keyframe interval (frames)", settings.encoding, "keyFrameInterval", 1, 120, 1, () => {}, 0);
        controls.push(bitrateControl, keyframeControl);

        const encodingDefaultsRow = element("div", "display: flex; justify-content: flex-end; margin-top: 8px;", encodingBody);
        smallButton(encodingDefaultsRow, "Defaults").onclick = () => {
            Object.assign(settings.encoding, DEFAULT_ENCODING);
            // The default container is MP4, which not every browser can encode. Restoring
            // it blindly would hand the export a codec this one has no encoder for.
            if (encodableFormatIds && !encodableFormatIds.includes(settings.encoding.formatId)) {
                settings.encoding.formatId = encodableFormatIds[0];
            }
            if (codecSelect) codecSelect.value = settings.encoding.formatId;
            bitrateControl.refresh();
            keyframeControl.refresh();
        };

        let previewOutput = "video";
        let outputSelect;
        if (allowImage) {
            const imageBody = section(scroll, "Image Compression", true);
            const imageFormat = dropdown(imageBody, "Format", {png: "None (PNG)", jpeg: "JPEG (.jpg)"}, settings.image.format, value => {
                settings.image.format = value;
                quality.input.parentElement.style.display = value === "jpeg" ? "" : "none";
                previewOutput = "image";
                outputSelect.value = "image";
                changed();
            });
            imageFormat.dataset.imageFormat = "true";
            const quality = slider(imageBody, "JPEG quality", settings.image, "quality", 0.1, 1, 0.01, changed, 2);
            quality.input.parentElement.style.display = settings.image.format === "jpeg" ? "" : "none";
            controls.push(quality);
            outputSelect = dropdown(previewBar, "Preview", {video: "Video frame", image: "Single image"}, previewOutput, value => {
                previewOutput = value;
                changed();
            });
        }

        const buttonRow = element("div", "display: flex; gap: 8px; margin-top: 12px; flex-shrink: 0;", dialog);
        const renderButton = button(buttonRow, "Render Video", "#1976d2");
        const imageButton = allowImage ? button(buttonRow, "Render Single Image", "#1976d2") : null;
        const cancelButton = button(buttonRow, "Cancel", "#757575");
        if (formatOptions && !Object.keys(formatOptions).length) {
            renderButton.disabled = true;
            renderButton.title = "This browser cannot encode video. You can still render an image.";
        }

        // Render at the export raster. CSS alone scales it to the available space.
        // A fixed frame needs a redraw only for a setting change or new scenery.
        let filter = null;
        let sourceCanvas = buildSourceCanvas(getPreviewCanvas, false);
        let renderedCanvas = null;
        let imageBlob = null;
        let timer = null;
        let pending = null;
        let closed = false;
        const previewCtx = previewCanvas.getContext("2d");
        const redraw = async () => {
            if (filter) { filter.dispose(); filter = null; }
            const active = isVideoFilterActive(settings);
            const out = active ? filterOutputSize(settings, sourceCanvas.width, sourceCanvas.height) : sourceCanvas;
            const width = active ? Math.ceil(out.width / 2) * 2 : out.width;
            const height = active ? Math.ceil(out.height / 2) * 2 : out.height;
            const rendered = document.createElement("canvas");
            rendered.width = width;
            rendered.height = height;
            if (active) filter = new AnalogVideoFilter({width, height, settings, fps});
            rendered.getContext("2d").drawImage(filter ? filter.filterFrame(sourceCanvas) : sourceCanvas, 0, 0);
            renderedCanvas = rendered;
            imageBlob = null;
            let bitmap = null;
            if (previewOutput === "image") {
                imageBlob = await encodeRenderedImage(rendered, settings.image);
                bitmap = await createImageBitmap(imageBlob);
            }
            if (!closed) {
                const display = bitmap ?? padVideoFrame(rendered);
                previewCanvas.width = display.width;
                previewCanvas.height = display.height;
                previewCtx.drawImage(display, 0, 0);
                previewNote.textContent = `${barsInput.checked ? "Test pattern" : "Frame " + frame} · ${display.width} × ${display.height} · scaled to fit`
                    + (previewOutput === "video" ? " · before video compression" : "");
            }
            bitmap?.close();
        };
        let nextRefresh = performance.now() + 750;
        const tick = () => {
            if (closed || pending) return pending;
            if (refreshPreview && !barsInput.checked && performance.now() >= nextRefresh) {
                nextRefresh = performance.now() + 750;
                try {
                    const current = refreshPreview();
                    if (current !== undefined) {
                        frame = current;
                        sourceCanvas = buildSourceCanvas(getPreviewCanvas, false);
                        changed();
                    }
                } catch (error) {
                    // Keep the last valid sample and the dialog controls.
                    refreshPreview = null;
                    console.warn("Could not update video preview", error);
                }
            }
            if (!previewDirty) return;
            previewDirty = false;
            pending = redraw().catch(error => {
                renderedCanvas = null;
                previewNote.textContent = `Preview failed: ${error.message}`;
                console.error("Render preview failed:", error);
            }).finally(() => { pending = null; });
            return pending;
        };
        barsInput.onchange = () => {
            sourceCanvas = buildSourceCanvas(getPreviewCanvas, barsInput.checked);
            changed();
        };

        const cleanup = (result) => {
            if (closed) return;
            closed = true;
            if (timer) clearInterval(timer);
            window.removeEventListener("resize", resize);
            releaseKeyboard();
            if (filter) filter.dispose();
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            resolve(result);
        };

        const accept = async (outputKind = "video") => {
            if (outputKind === "video" && renderButton.disabled) return;
            renderButton.disabled = true;
            if (imageButton) imageButton.disabled = true;
            try {
                if (previewOutput !== outputKind) {
                    previewOutput = outputKind;
                    if (outputSelect) outputSelect.value = outputKind;
                    changed();
                }
                // The optional test pattern is never exported in place of the view.
                if (barsInput.checked) {
                    barsInput.checked = false;
                    sourceCanvas = buildSourceCanvas(getPreviewCanvas, false);
                    changed();
                }
                if (pending) await pending;
                if (previewDirty) await tick();
                if (!renderedCanvas) throw new Error("The preview must render before export.");
                const blob = outputKind === "image" ? imageBlob ?? await encodeRenderedImage(renderedCanvas, settings.image) : null;
                if (closed) return;
                saveSettings(settings);
                cleanup({...settings, outputKind, frame, ...(blob ? {imageBlob: blob} : {})});
            } catch (error) {
                previewNote.textContent = `Render failed: ${error.message}`;
                renderButton.disabled = !!formatOptions && !Object.keys(formatOptions).length;
                if (imageButton) imageButton.disabled = false;
            }
        };

        renderButton.onclick = () => accept("video");
        if (imageButton) imageButton.onclick = () => accept("image");
        cancelButton.onclick = () => cleanup(null);
        overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) cleanup(null); });

        updateFormatDescription();
        updateScreenEnabled();
        document.body.appendChild(overlay);
        const releaseKeyboard = captureModalKeyboard(dialog, {
            initialFocus: renderButton, onCancel: () => cleanup(null),
        });
        tick();
        timer = setInterval(tick, 50);
    });
}
