import {t} from "../i18n";

export function element(tag, style, parent) {
    const el = document.createElement(tag);
    if (style) el.style.cssText = style;
    if (parent) parent.appendChild(el);
    return el;
}

export function part(parent, name, text, tag = "div") {
    const el = element(tag, null, parent);
    el.className = "rp-" + name;
    if (text) el.textContent = text;
    return el;
}

export function section(parent, title, open = false) {
    const details = element("details", null, parent);
    details.open = open;
    part(details, "summary", title, "summary");
    return part(details, "fields");
}

function row(parent) {
    return part(parent, "row");
}

export function slider(parent, label, object, key, min, max, step, onChange, digits = 2) {
    const container = row(parent);
    part(container, "name", label, "label");
    const input = element("input", null, container);
    input.type = "range";
    const readout = part(container, "number", null, "input");
    readout.type = "number";
    for (const el of [input, readout]) {
        el.setAttribute("aria-label", label);
        Object.assign(el, {min, max, step});
    }
    const refresh = () => {
        input.value = object[key];
        readout.value = Number(object[key]).toFixed(digits);
    };
    input.oninput = () => {
        object[key] = input.valueAsNumber;
        refresh();
        onChange();
    };
    readout.onchange = () => {
        if (!Number.isFinite(readout.valueAsNumber)) return refresh();
        // The range control clamps and rounds to its native step.
        input.value = readout.value;
        input.oninput();
    };
    refresh();
    return {input, readout, refresh};
}

export function checkbox(parent, label, object, key, onChange) {
    const container = part(parent, "check", null, "label");
    const input = element("input", null, container);
    input.type = "checkbox";
    input.setAttribute("aria-label", label);
    input.checked = !!object[key];
    part(container, "name", label, "span");
    input.onchange = () => { object[key] = input.checked; onChange(); };
    return {input, refresh: () => { input.checked = !!object[key]; }};
}

export function dropdown(parent, label, options, value, onChange) {
    const container = row(parent);
    part(container, "name", label, "label");
    const select = element("select", null, container);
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

export function smallButton(parent, text) {
    return part(parent, "small", text, "button");
}

function choices(parent, label, options, onChange) {
    const group = part(parent, "choices");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    for (const [value, text] of Object.entries(options)) {
        const btn = part(group, "choice", text, "button");
        btn.value = value;
        btn.onclick = () => onChange(value);
    }
    return group;
}

function selectChoice(group, value) {
    for (const btn of group.children) btn.setAttribute("aria-pressed", String(btn.value === value));
}

const targets = {
    viewport: ["Viewport", "renderViewport"],
    single: ["Single View", "renderSingleVideo"],
    script: ["Script", null],
    fullscreen: ["Fullscreen", "renderFullscreen"],
    browser: ["Browser", "recordWindow"],
    source: ["Source Video", "renderSource"],
    fade: ["Render Fade", "fade.folder"],
    frame: [t("videoExport.exportFrame.label"), "exportFrame"],
    panorama: ["Look Panorama", null],
};

const descriptions = {
    viewport: "All visible views, including insets and overlays.",
    single: "One view, with its labels and overlays.",
    script: "The active script with its camera moves, layouts and captions.",
    fullscreen: "Viewport sample. At export, Sitrec hides the menus and enters fullscreen before drawing the views.",
    browser: "Viewport sample. When you render, choose the tab or window to record, including its menus.",
    source: "Original video size with adjustments, stabilization and annotations.",
    frame: "Displayed video frame with adjustments and annotations.",
    panorama: "Look view sample. Export stitches the In/Out range into one panorama PNG.",
    fade: "Crossfade between a view and its video overlay.",
};

export function renderControls({header, scroll, preview, canEncode, update}) {
    const {options, fixed} = preview;
    const label = key => t("videoExport." + key + ".label");
    const tip = key => t("videoExport." + key + ".tooltip");
    const output = choices(header, "Output", {video: "Video", image: "Single Image"}, kind => {
        if (kind === preview.output) return;
        preview.setOutput(kind);
        update();
    });
    output.hidden = fixed;
    if (!canEncode && !fixed) preview.setOutput("image");
    output.children[0].disabled = !canEncode;
    if (!canEncode) output.children[0].title = t("videoExport.notAvailable");

    const source = part(scroll, "source");
    source.hidden = fixed;
    const group = choices(source, "Render target",
        Object.fromEntries(Object.entries(targets).map(([key, [name]]) => [key, name])), value => {
            if (preview.target === value) return;
            preview.setTarget(value);
            update();
        });
    for (const btn of group.children) {
        const key = targets[btn.value][1];
        const reason = preview.unavailable(btn.value);
        btn.disabled = !!reason;
        btn.title = reason || (key ? tip(key) : btn.value === "script" ? descriptions.script : t("panoramaExport.exportLookPanorama.tooltip"));
        btn.dataset.renderTarget = btn.value;
    }
    const viewNames = Object.fromEntries(preview.views.map(view =>
        [view.id, view.uiBar?.titleMenu?._title || view.id]));
    const views = dropdown(source, label("renderView"), viewNames, preview.viewId, value => {
        preview.viewId = value;
        preview.viewChanged = true;
        update();
    });
    views.title = tip("renderView");
    const desc = part(source, "hint");

    const fade = section(scroll, t("videoExport.fade.folder.title"), true);
    const replan = () => { preview.replan(); update(); };
    dropdown(fade, label("fade.startView"), {
        look: t("videoExport.fade.startOptions.look"), video: t("videoExport.fade.startOptions.video"),
    }, options.fadeStartView, value => { options.fadeStartView = value; replan(); }).title = tip("fade.startView");

    function flag(parent, key, field, change) {
        const {input} = checkbox(parent, label(key), options, field, change);
        input.parentElement.title = tip(key);
        return input;
    }
    function range(parent, key, field, min, max, step, digits, change) {
        const {input} = slider(parent, label(key), options, field, min, max, step, change, digits);
        input.parentElement.title = tip(key);
        return input.parentElement;
    }
    range(fade, "fade.initialDelay", "fadeInitialDelay", 0, 30, 0.1, 1, replan);
    range(fade, "fade.fadeTime", "fadeTime", 0, 30, 0.1, 1, replan);
    range(fade, "fade.holdTime", "fadeHoldTime", 0, 30, 0.1, 1, replan);
    range(fade, "fade.fades", "fadeCount", 1, 20, 1, 0, replan);
    flag(fade, "fade.holdFrame", "fadeHoldFrame", replan);
    flag(fade, "fade.viewport", "fadeViewport", update);

    const general = section(scroll, "Render Options", true);
    const wait = dropdown(general, label("waitForLoading"),
        Object.fromEntries(["off", "balanced", "full"].map(mode => [mode, t("videoExport.waitForLoading." + mode)])),
        options.backgroundLoadingMode, value => { options.backgroundLoadingMode = value; });
    wait.title = tip("waitForLoading");
    const scriptFields = part(general, "script");
    if (preview.script) {
        const draft = preview.scriptOptions;
        const updateScript = () => {
            preview.scriptTime = preview.index / preview.plan.fps;
            replan();
        };
        dropdown(scriptFields, "Resolution", {1080: "1080p · 1920 × 1080", 2160: "4K · 3840 × 2160"},
            draft.outH, value => {
                draft.outH = Number(value);
                draft.outW = Math.round(draft.outH * 16 / 9);
                updateScript();
            });
        checkbox(scriptFields, "Photorealistic", draft, "photorealistic", updateScript).input.parentElement.title =
            "Add surface detail in Main and Look. Map tiles and the original video stay unchanged.";
        slider(scriptFields, "Terrain detail", draft, "terrainDetail", 0.25, 1, 0.05, updateScript).input.title =
            "1 uses normal detail. Lower values load fewer terrain tiles.";
        slider(scriptFields, "Motion blur", draft, "motionBlurSamples", 1, 16, 1, updateScript, 0).input.title =
            "Samples per output frame. 1 turns motion blur off.";
        slider(scriptFields, "Supersampling", draft, "superSample", 1, 3, 1, updateScript, 0).input.title =
            "Render each dimension at this multiple before downsampling. Higher values take longer.";
    }
    const retina = flag(general, "retinaExport", "retinaExport", update);
    const indicator = flag(general, "includeFrameSkipIndicator", "includeFrameSkipIndicator", update);
    const loops = range(general, "loops", "videoExportLoops", 1, 20, 1, 0, replan);
    const audio = part(general, "audio");
    audio.setAttribute("role", "group");
    audio.setAttribute("aria-label", label("includeAudio"));
    part(audio, "name", label("includeAudio"));
    const audioHint = part(audio, "hint");
    const recordings = (preview.audioSources ?? []).map(choice => {
        const {input} = checkbox(audio, choice.label, choice, "selected", () => {});
        return {input, choice};
    });
    const unique = flag(general, "uniqueFramesOnly", "uniqueFramesOnly", () => sync());
    const threshold = range(general, "uniqueFrameThreshold", "uniqueFrameMeanAbsDiffThreshold", 0, 5, 0.05, 2, () => {});
    const note = part(general, "hint");

    function sync() {
        const {target, output: kind, viewId} = preview;
        const still = kind === "image";
        const fading = target === "fade";
        const scripted = target === "script";
        const ordinaryVideo = !still && !fading && !scripted && !fixed;
        selectChoice(output, kind);
        for (const btn of group.children) {
            btn.hidden = btn.value === "script" ? still || !preview.script
                : !["viewport", "single"].includes(btn.value) && still !== ["frame", "panorama"].includes(btn.value);
        }
        selectChoice(group, target);
        views.parentElement.hidden = target !== "single" && !fading;
        for (const option of views.options) {
            option.disabled = fading && !preview.fadeViews.some(v => v.id === option.value);
        }
        views.value = viewId;
        desc.textContent = preview.unavailable(target) || descriptions[target];
        if (scripted && preview.script?.tabs) {
            desc.textContent = "Active script · " + preview.script.tabs[preview.script.activeTab].name;
        }
        scriptFields.hidden = !scripted;
        fade.parentElement.hidden = !fading;
        const scene = !["source", "frame", "panorama"].includes(target);
        wait.parentElement.hidden = !scene;
        retina.parentElement.hidden = scripted || !scene || target === "browser" || (!preview.wholeViewport && !!preview.view?.exportVideo);
        indicator.parentElement.hidden = still;
        general.parentElement.hidden = !scene && !ordinaryVideo;
        loops.hidden = unique.parentElement.hidden = !ordinaryVideo;
        threshold.hidden = !ordinaryVideo || !options.uniqueFramesOnly;
        const audioDisabled = options.videoExportLoops > 1 || preview.plan.pingPong || preview.plan.playbackSpeed !== 1;
        const sourceOnly = target === "source";
        audio.hidden = !ordinaryVideo || !recordings.some(({choice}) => !sourceOnly || choice.primary);
        audioHint.textContent = audioDisabled ? "Audio needs one forward pass at 1× speed."
            : sourceOnly ? "Select the source to include its audio."
            : "Only checked recordings are mixed, even if muted or hidden during playback.";
        for (const {input, choice} of recordings) {
            input.parentElement.hidden = sourceOnly && !choice.primary;
            input.disabled = audioDisabled || input.parentElement.hidden;
        }
        note.textContent = preview.photorealistic
            ? "Signal and screen effects are off while photorealistic materials are enabled."
            : ordinaryVideo && options.uniqueFramesOnly
            ? "Duplicate frames are removed during export. Preview includes every frame."
            : "";
        note.hidden = !note.textContent;
    }
    return sync;
}

// The slider indexes output frames, so a held-frame fade, a repeat or a
// compressed gap can be scrubbed even when project frame numbers repeat.
export function previewTransport(parent, preview, requestDraw) {
    const bar = part(parent, "transport");
    const track = part(bar, "track");
    const start = part(track, "time");
    const scrub = part(track, "scrub", null, "input");
    scrub.type = "range";
    scrub.min = 0;
    scrub.step = 1;
    scrub.setAttribute("aria-label", "Preview timeline");
    const end = part(track, "time");
    const line = part(bar, "transport-row");
    const frame = part(line, "frame");
    const group = part(line, "buttons");
    const hint = part(line, "keys", "Space  Play / Pause    ← →  Step");
    hint.title = "Shift + arrows for 10 frames. Home and End jump to the first and last frames. Esc cancels.";
    let playing = false, startTime = 0, startIndex = 0;
    const clock = elapsed => {
        const seconds = Math.floor(elapsed);
        return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
            + "." + String(Math.floor(elapsed * 100) % 100).padStart(2, "0");
    };
    function button(label, path, action) {
        const el = part(group, "step", null, "button");
        el.title = label;
        el.setAttribute("aria-label", label);
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 20 20");
        svg.setAttribute("aria-hidden", "true");
        const shape = document.createElementNS(svg.namespaceURI, "path");
        shape.setAttribute("d", path);
        svg.append(shape);
        el.append(svg);
        el.onclick = () => {
            action();
            scrub.focus({preventScroll: true});
        };
        return el;
    }
    const playIcon = "M5 3L17 10L5 17Z";
    button("First frame (Home)", "M3 3H5V17H3Z M16 3L6 10L16 17Z", () => seek(0));
    button("Previous frame (←)", "M14 3L4 10L14 17Z", () => seek(preview.index - 1));
    const play = button("Play (Space)", playIcon, toggle);
    play.classList.add("rp-play");
    button("Next frame (→)", "M6 3L16 10L6 17Z", () => seek(preview.index + 1));
    button("Last frame (End)", "M15 3H17V17H15Z M4 3L14 10L4 17Z", () => seek(preview.plan.totalFrames - 1));
    function refresh() {
        const {index, plan} = preview;
        scrub.max = Math.max(0, plan.totalFrames - 1);
        scrub.value = index;
        scrub.style.setProperty("--progress", (100 * index / Math.max(1, plan.totalFrames - 1)) + "%");
        frame.textContent = "Frame " + preview.frame;
        scrub.setAttribute("aria-valuetext", frame.textContent + " · " + clock(index / plan.fps));
        start.textContent = clock(index / plan.fps);
        end.textContent = clock(plan.totalFrames / plan.fps);
    }
    function seek(index) {
        pause();
        preview.seek(index);
        refresh();
        requestDraw();
    }
    function setPlaying(value) {
        playing = value;
        play.title = value ? "Pause (Space)" : "Play (Space)";
        play.setAttribute("aria-label", play.title);
        play.querySelector("path").setAttribute("d", value ? "M4 3H8V17H4Z M12 3H16V17H12Z" : playIcon);
        requestDraw();
    }
    function pause() {
        if (playing) setPlaying(false);
    }
    function toggle() {
        if (playing) return pause();
        if (preview.index >= preview.plan.totalFrames - 1) seek(0);
        startIndex = preview.index;
        startTime = performance.now();
        setPlaying(true);
    }
    // Run on the shared preview tick. Skip intermediate samples if a draw
    // takes longer than a frame instead of queuing hundreds of stale seeks.
    function advance() {
        if (!playing) return false;
        const {plan} = preview;
        const index = startIndex + Math.floor((performance.now() - startTime) * plan.fps / 1000);
        if (index >= plan.totalFrames - 1) pause();
        if (index === preview.index) return false;
        preview.seek(index);
        refresh();
        return true;
    }
    function onKeyDown(event, focused) {
        if (event.metaKey || event.ctrlKey || event.altKey) return false;
        if (focused !== scrub && focused?.matches("input, textarea, select")) return false;
        const step = event.shiftKey ? 10 : 1;
        switch (event.key) {
            case " ":
                if (focused?.matches("button, summary")) return false;
                if (!event.repeat) toggle();
                break;
            case "ArrowLeft": case ",": seek(preview.index - step); break;
            case "ArrowRight": case ".": seek(preview.index + step); break;
            case "Home": seek(0); break;
            case "End": seek(preview.plan.totalFrames - 1); break;
            default: return false;
        }
        return true;
    }
    scrub.oninput = () => seek(scrub.valueAsNumber);
    scrub.onpointerdown = pause;
    refresh();
    return {scrub, bar, refresh, advance, pause, toggle, onKeyDown, get playing() { return playing; }};
}
