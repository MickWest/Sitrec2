// Runs inside a fresh custom scene. A still goes through the app's video import,
// decoding, menu creation, display and pixel processing without a codec or a URL.
export async function video(h) {
    const {NodeMan, Globals, DragDropHandler, par, Sit} = window;
    const view = NodeMan.get("video");
    const control = id => h.find("video", c => c.object?.id === id && c.property === "value");
    const clip = property => h.find("video", c => c.object === view && c.property === property);
    const name = "MenuColorBars.png";
    const locale = h.locale === "es" ? "es" : "en";
    const width = 320, height = 180;

    // Observe both the displayed canvas (after a real redraw) and the unscaled
    // frame used by the analysis tools (exact, single-pixel edges).
    const displayedGray = () => {
        const {canvas, dx, dy, dWidth, dHeight} = view;
        if (!dWidth || !dHeight) return;
        return canvas.getContext("2d").getImageData(dx + 0.3 * dWidth, dy + 0.5 * dHeight, 1, 1).data[0];
    };
    const expectGray = async expected => {
        await h.until(() => Math.abs(displayedGray() - expected) <= 2, "Video canvas should show gray " + expected);
    };
    const read = (x, y = 90, adjusted = true) => {
        const image = view.videoData.getImage(par.frame);
        const {data, W} = view.getFramePixels(image, par.frame, adjusted);
        const i = (y * W + x) * 4;
        return Array.from(data.subarray(i, i + 3));
    };
    const red = x => read(x)[0];
    let loaded = false;
    await h.test("video-import-" + locale, async () => {
        h.assert(!view.hasMedia(), "Video fixture needs an empty Video 1 pane");
        const chart = document.createElement("canvas");
        chart.width = width;
        chart.height = height;
        const ctx = chart.getContext("2d");
        ["#181818", "#606060", "#a0a0a0", "#e8e8e8", "#d02030"].forEach((color, i) => {
            ctx.fillStyle = color;
            ctx.fillRect(64 * i, 0, 64, height);
        });
        const png = await new Promise(resolve => chart.toBlob(resolve, "image/png"));
        const image = new File([png], name, {type: "image/png"});
        if (locale === 'en') {
            // Replace only the operating system dialog. The real File menu, change
            // listener, batch importer and frame decoder handle the selection.
            let picker;
            const capture = e => {
                if (e.target.matches('input[type=file]')) {
                    e.preventDefault();
                    picker = e.target;
                }
            };
            document.addEventListener('click', capture, true);
            try { h.click(h.get('file', 'Import File')); }
            finally { document.removeEventListener('click', capture, true); }
            h.assert(picker?.multiple && picker.accept.includes('image/*'), 'Import picker rejected images');
            const data = new DataTransfer();
            data.items.add(image);
            picker.files = data.files;
            picker.dispatchEvent(new Event('change', {bubbles: true}));
            h.assert(!picker.isConnected, 'Picker still attached');
        } else await DragDropHandler.importDroppedFile(image);
        await h.until(() => view.visible && view.videoWidth === width && view.videoHeight === height
            && view.canvas.getBoundingClientRect().width > 0, "The imported PNG should appear in Video 1");
        h.assert(view.videoData.isStill && view.imageFileID === name, "Wrong selected video");
        await expectGray(96);
        loaded = true;
    });
    if (!loaded) return;

    await h.test("video-popup-" + locale, async () => {
        const source = control("videoBrightness");
        const folder = source.parent;
        const title = locale === "es" ? "Ajustes de vídeo" : "Video Adjustments";
        h.assert(folder._title === title, "Expected the " + title + " folder, got " + folder._title);
        const panels = Globals.menuBar.persistentMenus;
        const before = new Set(panels);
        // The document router hit-tests the pane by coordinates. The visible
        // surface may be a div or an overlay canvas. Avoid the histogram area.
        await h.frames();
        const r = view.canvas.getBoundingClientRect();
        const pos = {clientX: r.left + r.width * 0.43, clientY: r.top + r.height * 0.52};
        const hit = document.elementFromPoint(pos.clientX, pos.clientY);
        const target = hit?.tagName + "." + hit?.className;
        h.assert(hit && !hit.closest("input, button, select, dialog, .lil-gui, .view-uibar, [data-interaction-native]"),
            "Video right-click point is obstructed by " + target);
        try {
            let consumed = 0;
            for (const type of ["pointerdown", "pointerup"]) {
                const event = new PointerEvent(type, {
                    ...pos, view: window, button: 2, buttons: type === "pointerdown" ? 2 : 0,
                    pointerId: 1, pointerType: "mouse", isPrimary: true, bubbles: true, cancelable: true,
                });
                hit.dispatchEvent(event);
                if (event.defaultPrevented) consumed++;
            }
            h.assert(consumed === 2, "Video gesture did not reach the router at " + target);
            await h.frames();
            const opened = [...panels].filter(panel => !before.has(panel));
            h.assert(opened.length === 1 && opened[0]._mirrorSource === folder,
                "Right-click should open one " + title + " panel, got " + opened.length);
            const popup = opened[0];
            h.assert(popup.$title.textContent === title, "Incorrect popup title");
            h.assert(view.isVideoAdjustmentsOpen(), "Popup not recognized by video helpers");
            const mirrored = popup.controllers.filter(c => c.object === source.object && c.property === source.property);
            h.assert(mirrored.length === 1, "Popup must have one brightness control");
            const brightness = mirrored[0];
            h.set(brightness, 0.5);
            await expectGray(48);
            h.assert(source.getValue() === 0.5, "Popup and menu brightness should agree");
            h.set(brightness, 1);
            await expectGray(96);
        } finally {
            for (const panel of [...panels]) if (!before.has(panel)) panel.destroy();
            if (source.getValue() !== 1) h.set(source, 1);
        }
    });
    if (locale === "es") return;

    // Change one variable at a time. The encoded source must remain intact.
    const effects = [
        ["Brightness", 0.5, () => red(96) === 48],
        ["Contrast", 0, () => Math.abs(red(32) - 128) <= 1 && red(32) === red(224)],
        // The endpoint fade weights these two gray bars by about 0.29 and 0.28.
        // 80% toward white or black gives 78 and 180, leaving the other bar intact.
        ["Shadows", 80, () => Math.abs(red(32) - 78) <= 1 && red(224) === 232],
        ["Highlights", -80, () => Math.abs(red(224) - 180) <= 1 && red(32) === 24],
        ["Dehaze", 100, () => red(96) < 20 && red(224) > 232],
        ["Blur", 3, () => red(63) > 30 && red(64) < 90 && Math.abs(red(96) - 96) <= 2],
        ["Hue", 180, () => read(288)[0] < 40 && read(288)[1] > 100],
        ["Invert", true, () => read(288).join() === "47,223,207"],
        ["Saturate", 0, () => Math.max(...read(288)) - Math.min(...read(288)) <= 1],
    ];
    for (const [key, value, effect] of effects) {
        await h.test("video-" + key.toLowerCase(), async () => {
            const c = control("video" + key);
            const original = c.getValue();
            try {
                h.set(c, value);
                h.assert(effect(), key + " did not produce the expected pixel change");
                h.assert(read(288, 90, false).join() === "208,32,48", key + " changed the decoded source");
            } finally {
                h.set(c, original);
            }
            h.assert(red(96) === 96 && read(288).join() === "208,32,48", key + " did not restore the chart");
        });
    }

    await h.test("video-master-reset", async () => {
        const master = control("videoEnableEffects");
        const reset = h.find("video", c => c.property === "resetFilters");
        try {
            h.set(control("videoBrightness"), 0.5);
            await expectGray(48);
            h.set(master, false);
            await expectGray(96);
            h.assert(control("videoBrightness").getValue() === 0.5, "Bypass lost brightness");
            h.set(master, true);
            await expectGray(48);
            h.set(master, false);
        } finally {
            h.click(reset);
        }
        h.assert(master.getValue() && control("videoBrightness").getValue() === 1, "Reset failed to restore effects");
        await expectGray(96);
    });

    await h.test("video-convolution", async () => {
        const mode = control("videoConvolutionFilter");
        const sharpen = control("videoSharpenAmount");
        const edge = control("videoEdgeDetectThreshold");
        const emboss = control("videoEmbossDepth");
        try {
            h.set(mode, "sharpen");
            h.assert(!sharpen._hidden && edge._hidden && emboss._hidden, "Expected Sharpen Amount only");
            h.set(sharpen, 0.5);
            h.assert(red(64) === 132 && red(96) === 96, "Half sharpening should add half the 72-level step");
            h.set(mode, "edgeDetect");
            h.assert(!edge._hidden && sharpen._hidden && emboss._hidden, "Expected Edge Threshold only");
            h.assert(red(64) === 255 && red(96) === 0, "Edge detection missed the bright edge");
            h.set(edge, 240);
            h.assert(red(64) === 0, "Threshold should suppress a 216-level edge");
            h.set(mode, "emboss");
            h.assert(!emboss._hidden && sharpen._hidden && edge._hidden, "Expected Emboss Depth only");
            h.set(emboss, 0);
            h.assert(red(64) === 128 && red(96) === 128, "Zero emboss depth should be neutral gray");
            h.set(mode, "none");
            h.assert(red(64) === 96 && sharpen._hidden && edge._hidden && emboss._hidden, "Filter did not clear");
        } finally {
            h.click(h.find("video", c => c.property === "resetFilters"));
        }
    });

    await h.test("video-editors", async () => {
        const levels = control("videoLevels"), curves = control("videoCurves");
        const show = control("videoShowCurves"), histogram = control("videoShowHistogram");
        try {
            h.set(levels, true);
            h.assert(view.levelsView.visible, "Levels editor should open");
            h.set(histogram, false);
            h.assert(!view.histogramView.visible, "Histogram did not hide");
            h.set(histogram, true);
            h.assert(view.histogramView.visible, "Histogram did not return");
            h.set(curves, true);
            h.assert(view.curvesView.visible && !show._hidden, "Curves did not reveal its editor and toggle");
            h.set(show, false);
            h.assert(!view.curvesView.visible && view.levelsView.visible, "Show Curves should hide only its editor");
        } finally {
            if (curves.getValue()) {
                h.set(show, true);
                h.set(curves, false);
            }
            h.set(levels, false);
            h.set(histogram, true);
        }
        h.assert(!view.levelsView.visible && !view.curvesView.visible && show._hidden, "Editors stayed open");
    });

    await h.test("video-metadata", async () => {
        const toggle = clip("toggleEXIFInfoPanel");
        const {panel} = view.exifInfoPanel;
        h.click(toggle);
        try {
            h.assert(panel.offsetWidth && panel.textContent.includes(name) && panel.textContent.includes("320 x 180"),
                "Metadata panel should identify the image and dimensions");
        } finally {
            h.click(toggle);
        }
        h.assert(!panel.offsetWidth, "Metadata panel should close");
    });

    await h.test("video-grid", async () => {
        const grid = NodeMan.get("videoGridOverlay");
        const row = key => h.find("video", c => c.object === grid && c.property === key);
        const edits = [["gridSize", 80], ["gridSubdivisions", 2], ["gridXOffset", 10],
            ["gridYOffset", 20], ["gridColor", "#ff0000"]];
        const saved = edits.map(([key]) => [key, row(key).getValue()]);
        // Look for red lines in a small patch around an expected source coordinate.
        // The patch allows for a line falling at a fractional screen pixel.
        const line = (x, y) => {
            const cx = view.dx + (x - view.sx) * view.dWidth / view.sWidth;
            const cy = view.dy + (y - view.sy) * view.dHeight / view.sHeight;
            const rgba = grid.ctx.getImageData(cx - 2, cy - 2, 5, 5).data;
            for (let i = 0; i < rgba.length; i += 4) {
                if (rgba[i] > 220 && rgba[i + 1] < 20 && rgba[i + 3] > 20) return true;
            }
            return false;
        };
        h.set(row("gridShow"), true);
        try {
            for (const [key, value] of edits) h.set(row(key), value);
            await h.until(() => grid.visible && line(90, 80), "Missing red major grid line");
            h.assert(line(130, 80) && line(110, 100), "Missing subdivision or horizontal line");
            h.assert(!line(110, 80), "Grid should leave the middle of the cell clear");
        } finally {
            for (const [key, value] of saved) h.set(row(key), value);
            h.set(row("gridShow"), false);
        }
        h.assert(!grid.visible, "Grid should close");
    });

    await h.test("video-rotation", async () => {
        const rotation = clip("currentRotation");
        try {
            for (const [angle, x, y] of [[90, 89, 32], [180, 287, 89], [270, 90, 287], [0, 32, 90]]) {
                h.set(rotation, angle);
                const image = view.videoData.getImage(par.frame);
                h.assert(image.width === (angle % 180 ? height : width) && image.height === (angle % 180 ? width : height),
                    "Wrong dimensions after rotation " + angle);
                h.assert(read(x, y)[0] === 24, "Dark stripe moved in the wrong direction at " + angle);
            }
        } finally {
            if (rotation.getValue() !== 0) h.set(rotation, 0);
        }
    });

    await h.test("video-start-offset", async () => {
        const offset = clip("startOffsetSeconds"), jump = clip("goToClipStart"), lock = clip("lockToInFrame");
        const start = h.find("time", c => c.property === "aFrame" && c.object === Sit);
        const previous = Sit.aFrame;
        const delta = Math.round(Sit.fps * 0.5);
        h.assert(Sit.bFrame > 5 + delta, "Fixture needs room for the offset");
        try {
            h.set(start, 5);
            h.set(offset, 0.5);
            h.click(jump);
            h.assert(par.paused && par.frame === delta, "Go to start should use the scene clock");
            h.set(lock, true);
            h.click(jump);
            h.assert(par.paused && par.frame === delta + 5, "Locked clip must follow In");
        } finally {
            h.set(lock, false);
            h.set(offset, 0);
            h.set(start, previous);
            h.click(jump);
        }
    });

    await h.test("video-point-track", async () => {
        const row = label => h.get("video", "Point Track", label);
        const toggle = row("Enable Point Track");
        h.click(toggle);
        const tracker = window._objectTracker;
        try {
            h.assert(tracker?.enabled && tracker.videoView === view && tracker.overlay?.offsetWidth,
                "Enabling Point Track should show its cursor overlay on Video 1");
            const method = row("Tracking Method");
            const previous = method.getValue(), previousMode = tracker.trackingMethod;
            try {
                for (const [choice, mode] of [["Auto Bright Spot", "autoPoint"], ["Auto Dark Spot", "autoDarkPoint"]]) {
                    h.set(method, choice);
                    h.assert(tracker.trackingMethod === mode, choice + " did not reach the active tracker");
                }
            } finally {
                h.set(method, previous);
            }
            h.assert(tracker.trackingMethod === previousMode, "Tracking method did not restore");
            // Restore the field before the next paint. Drawing the motion field
            // would load OpenCV and require multiple frames.
            for (const [label, key, value] of [["Show Motion Field", "showMotionField", true],
                ["Edit Head Only", "editHeadOnly", true], ["Show N Keyframes", "showMaxKeyframes", 4]]) {
                const c = row(label), original = tracker[key];
                h.assert(original !== value, "Expected a different initial value for " + label);
                try {
                    h.set(c, value);
                    h.assert(tracker[key] === value, label + " did not reach the active tracker");
                } finally {
                    h.set(c, original);
                }
                h.assert(tracker[key] === original, label + " did not restore");
            }
        } finally {
            h.click(toggle);
        }
        h.assert(!tracker.enabled && !tracker.overlay.offsetWidth, "Disabling Point Track should hide the overlay");
    });

    await h.test("video-text-region", async () => {
        const row = label => h.get("video", "[BETA] Text Extraction", label);
        const toggle = row("Enable Text Extraction"), add = row("Add Region");
        const remove = row("Remove Selected Region"), count = row("Num Characters");
        const fixed = row("Fixed Width Font"), templates = row("Use Templates");
        const before = new Set(view.div.querySelectorAll("canvas"));
        h.click(toggle);
        const overlay = [...view.div.querySelectorAll("canvas")].find(c => !before.has(c));
        const prior = [fixed.getValue(), templates.getValue(), count.getValue()];
        try {
            h.assert(overlay?.offsetWidth, "Text extraction overlay did not open");
            h.set(fixed, !prior[0]);
            h.set(templates, !prior[1]);
            h.assert(fixed.getValue() === !prior[0] && templates.getValue() === !prior[1],
                "Text settings did not reach the extractor");

            // Num Characters belongs to the selected region. Draw one through
            // the normal gesture router without starting OCR or learning templates.
            h.click(add);
            for (const [, g] of h.roots()) if (!g._closed) g.close();
            await h.frames();
            const rect = view.canvas.getBoundingClientRect();
            const [x1, y1] = view.videoToCanvasCoordsOriginal(80, 62);
            const [x2, y2] = view.videoToCanvasCoordsOriginal(240, 118);
            const hit = document.elementFromPoint(rect.left + x1, rect.top + y1);
            for (const [type, x, y, buttons] of [["pointerdown", x1, y1, 1], ["pointermove", x2, y2, 1],
                ["pointerup", x2, y2, 0]]) {
                hit.dispatchEvent(new PointerEvent(type, {clientX: rect.left + x, clientY: rect.top + y,
                    view: window, button: 0, buttons, pointerId: 1, pointerType: "mouse", isPrimary: true,
                    bubbles: true, cancelable: true}));
            }
            h.assert(add._name === "Add Region", "Video drag did not complete a region");
            h.set(count, 4);
            h.assert(count.getValue() === 4, "Num Characters did not reach the selected region");
            // The middle scan line should cross two borders and three dividers.
            const crossings = () => {
                const rgba = overlay.getContext("2d").getImageData(0, (y1 + y2) / 2, overlay.width, 1).data;
                let n = 0;
                for (let i = 3; i < rgba.length; i += 4) if (rgba[i] && !rgba[i - 4]) n++;
                return n;
            };
            await h.until(() => crossings() === 5, "Expected four visible character cells");
            h.set(count, prior[2]);
            await h.until(() => crossings() === prior[2] + 1, "Restoring the original cell count");
            h.click(remove);
            await h.until(() => crossings() === 0, "Remove Selected Region should clear the overlay");
        } finally {
            h.set(fixed, prior[0]);
            h.set(templates, prior[1]);
            h.click(toggle);
        }
        h.assert(!overlay.offsetWidth && fixed.getValue() === prior[0] && templates.getValue() === prior[1],
            "Text extraction should be disabled with the original settings");
    });

    await h.exerciseGroup("video", "Masking");
}
