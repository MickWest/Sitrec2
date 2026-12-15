import {el, button, drag} from "./TimelineControls";
import {placeMedia, snapMedia} from "./MediaPlacement";
import {elapsedTime} from "./TimeAxis";

function check(parent, text, title, change) {
    const label = el(parent, "label", "check");
    label.title = title;
    const input = el(label, "input");
    input.type = "checkbox";
    input.onchange = () => change(input.checked);
    label.append(text);
    return input;
}

export class MediaRows {
    constructor(editor, tools) {
        this.editor = editor;
        this.m = editor.m;
        this.unit = "seconds";
        this.snap = true;
        this.controls = el(tools, "div", "media-options");
        this.skip = check(this.controls, "Skip gaps", "Replay long gaps in two seconds",
            enabled => this.m.gapOption("skipVideoGaps", enabled));
        this.collapse = check(this.controls, "Collapse", "Compress skipped time on the ruler without moving any frames",
            enabled => this.m.gapOption("collapseVideoGaps", enabled));
        this.magnet = check(this.controls, "Snap", "Snap to clips, In/Out, markers and playhead. Hold Shift to bypass.",
            enabled => { this.snap = enabled; this.editor.draw(); });
    }

    signature(rows) {
        return [this.m.frames(), this.m.fps(), this.m.skip(), this.m.collapse(), this.m.locked(),
            this.m.markerVersion(), ...this.m.limits(), ...this.m.gaps().map(g => g.start + ":" + g.end),
            ...rows.map(r => [r.tag, r.name, r.start, r.end, r.locked, r.view.lockToInFrame, r.view.visible].join(":"))].join("|");
    }

    changed() {
        return !this.dragging && this.last !== this.signature(this.m.media());
    }

    build(line) {
        const rows = this.rows = this.m.media();
        this.last = this.signature(rows);
        this.controls.hidden = !rows.length;
        this.skip.checked = this.m.skip();
        this.collapse.parentElement.hidden = !this.m.skip();
        this.collapse.checked = this.m.collapse();
        this.magnet.checked = this.snap;
        this.skip.disabled = this.collapse.disabled = this.m.locked();
        if (!rows.some(r => r.view === this.selected)) {
            const f = this.m.frame();
            this.selected = (rows.find(r => r.start <= f && f < r.end) ?? rows[0])?.view;
        }
        for (const row of rows) {
            const l = line(null, "media", row.color);
            l.media = row;
            const {label, canvas} = l;
            const choose = () => {
                this.select(row);
                this.editor.focusMediaCamera(row);
            };
            label.style.setProperty("--clip-color", row.color);
            const toggle = el(label, "label", "enable-column");
            toggle.title = "Show or hide the " + row.tag + " pane";
            const show = el(toggle, "input", "track-enable media-show");
            show.type = "checkbox";
            show.checked = row.view.visible !== false;
            show.disabled = this.m.locked();
            show.setAttribute("aria-label", "Show " + row.tag + " · " + row.name);
            show.onchange = () => this.m.showMedia(row, show.checked);
            button(label, row.tag, "Go to the start of " + row.name, () => {
                choose();
                this.editor.reveal(row.start);
            }).className = "media-tag";
            const name = button(label, row.name, row.name + " · Select clip and show its camera", choose);
            name.className = "media-name";
            const duration = elapsedTime((row.end - row.start) / this.m.fps(), 2);
            el(label, "span", "media-length", duration).title = "Visible duration";
            button(label, "Fit", "Zoom to clip", () => this.fit(row));
            const lock = button(label, row.locked ? "Unlock" : "Lock", "Lock or unlock placement", () => {
                this.select(row);
                this.commit(row, "lock");
            });
            lock.disabled = this.m.locked();
            lock.classList.toggle("on", row.locked);
            canvas.title = "Drag to move · Drag an edge to trim · Double-click to fit · Shift bypasses snapping";
            const scrub = canvas.onpointerdown;
            canvas.onpointerdown = e => {
                if (e.button !== 0 || this.m.locked()) return;
                const action = this.hit(l, e.offsetX);
                if (!action) return scrub(e);
                this.select(row);
                if (row.locked) return scrub(e);
                this.startDrag(l, e, action);
            };
            canvas.onclick = e => {
                if (!this.m.locked() && !l.dragged && this.hit(l, e.offsetX)) this.editor.focusMediaCamera(row);
            };
            canvas.onpointermove = e => this.cursor(l, e.offsetX);
            canvas.ondblclick = () => this.fit(row);
        }
        this.inspector();
    }

    select(row) {
        this.selected = row.view;
        this.inspector();
        this.editor.draw();
    }

    fit(row, group) {
        this.select(row);
        this.editor.focusMediaCamera?.(row, group);
        this.editor.fitRange(row.start, row.end);
    }

    commit(row, action, frame = 0) {
        const result = placeMedia(row.view, this.m.scene(), action, frame);
        if (result) this.m.changePlacement(row, result);
        else this.inspector();
    }

    inspector() {
        const panel = this.panel;
        panel.replaceChildren();
        const row = this.rows.find(r => r.view === this.selected);
        panel.hidden = !row;
        if (!row) return;
        const disabled = row.locked || this.m.locked();
        el(panel, "strong", "", row.tag).style.color = row.color;
        const label = el(panel, "label", "", "Start");
        const start = el(label, "input", "clip-start");
        start.disabled = disabled;
        const units = el(panel, "select");
        units.setAttribute("aria-label", "Start units");
        for (const name of ["seconds", "frames", "UTC"]) el(units, "option", "", name);
        units.value = this.unit;
        units.onchange = () => { this.unit = units.value; this.inspector(); };
        const fps = this.m.fps();
        if (this.unit === "UTC") {
            start.type = "datetime-local";
            start.step = "0.001";
            start.value = this.m.date(row.start)?.toISOString().slice(0, -1) ?? "";
        } else {
            start.type = "number";
            start.step = this.unit === "seconds" ? "0.001" : "1";
            start.value = this.unit === "seconds" ? (row.start / fps).toFixed(3) : row.start;
        }
        start.onchange = () => this.commit(row, "move", this.unit === "UTC" ? this.m.frameAt(new Date(start.value + "Z"))
            : start.valueAsNumber * (this.unit === "seconds" ? fps : 1));
        for (const step of [-1, 1]) {
            button(panel, step < 0 ? "−1f" : "+1f", "Nudge one scene frame", () => this.commit(row, "move", row.start + step)).disabled = disabled;
        }
        button(panel, "At playhead", "Move clip start to current frame", () => this.commit(row, "move", this.m.frame())).disabled = disabled;
        const hold = el(el(panel, "label", "", row.image ? "Hold (s)" : "Duration (s)"), "input", "clip-length");
        hold.type = "number";
        hold.step = "0.001";
        hold.disabled = disabled;
        hold.value = ((row.end - row.start) / fps).toFixed(3);
        hold.onchange = () => this.commit(row, "right", row.start + hold.valueAsNumber * fps);
        button(panel, row.image ? "Full scene" : "Reset trim", "Restore full source duration", () => this.commit(row, "reset")).disabled = disabled;
        this.info = el(panel, "span", "clip-info");
        this.info.textContent = this.rangeText(row);
    }

    rangeText(row) {
        return "f" + row.start + " – " + (row.end - 1) + "  ·  " + elapsedTime(row.start / this.m.fps()) +
            " – " + elapsedTime(row.end / this.m.fps()) + (row.view?.lockToInFrame ? "  ·  Relative to In" : "");
    }

    hit(l, px) {
        const left = l.x(l.media.start), right = l.x(l.media.end);
        const radius = Math.min(8, Math.max(3, (right - left) / 4));
        if (Math.abs(px - left) <= radius) return "left";
        if (Math.abs(px - right) <= radius) return "right";
        if (px > left && px < right) return "move";
    }

    cursor(l, px) {
        const action = this.hit(l, px);
        l.canvas.style.cursor = l.media.locked || !action ? "crosshair" : action === "move" ? "grab" : "ew-resize";
    }

    startDrag(l, event, action) {
        const {canvas, media: row} = l;
        const start = l.pos(event);
        const stops = [0, this.m.frames(), this.m.frame(), ...this.m.limits(), ...this.m.markers()];
        for (const other of this.rows) if (other !== row) stops.push(other.start, other.end);
        const edges = action === "move" ? [0, row.end - row.start] : [0];
        const base = action === "right" ? row.end : row.start;
        const position = l.pos;
        let cancelled = false;
        canvas.onpointercancel = () => { cancelled = true; };
        this.dragging = true;
        l.dragged = false;
        drag(canvas, event, e => {
            if (Math.abs(event.clientX - e.clientX) < 2 && !l.preview) return;
            l.dragged = true;
            let f = base + position(e) - start;
            if (this.snap && !e.shiftKey) f = snapMedia(f, edges, stops, l.x);
            l.preview = placeMedia(row.view, this.m.scene(), action, f);
            this.info.textContent = this.rangeText(l.preview ?? row);
            this.editor.draw();
        }, () => {
            this.dragging = false;
            canvas.onpointercancel = null;
            canvas.onpointermove = e => this.cursor(l, e.offsetX);
            const proposal = l.preview;
            l.preview = null;
            if (!cancelled && !this.m.locked() && proposal) {
                this.m.changePlacement(row, proposal);
            } else {
                // Keep the same canvas for the second click of a double-click.
                this.info.textContent = this.rangeText(row);
                this.editor.draw();
            }
        });
    }

    draw(l, g, w, h) {
        const row = l.media, clip = l.preview ?? row;
        l.row.classList.toggle("selected", row.view === this.selected);
        const left = Math.max(0, l.x(clip.start)), right = Math.min(w, l.x(clip.end));
        if (left >= right) return;
        g.save();
        g.fillStyle = row.color;
        g.globalAlpha = l.preview ? .5 : row.view === this.selected ? .3 : .17;
        g.fillRect(left, 2, right - left, h - 4);
        g.globalAlpha = 1;
        g.fillRect(left, 2, right - left, 2);
        for (const edge of [l.x(clip.start), l.x(clip.end) - 3]) g.fillRect(edge, 3, 3, h - 5);
        const text = elapsedTime(clip.start / this.m.fps()) + "   " + row.name;
        g.font = "12px system-ui";
        if (right - left > 35) {
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.fillText(g.measureText(text).width < right - left - 15 ? text : row.tag, (left + right) / 2, h / 2 + 1);
        }
        g.restore();
    }
}
