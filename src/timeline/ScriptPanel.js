import {button, el} from "./TimelineControls";
import {elapsedTime} from "./TimeAxis";
import {durationBlocks, durationRow} from "../scriptedVideo/ScriptAuthoring";

// A second ruler in the same panel. Its units are output seconds. Only
// the scripted-video manager can map these to the scene (cuts, holds,
// reverse shots and replays make the inverse mapping ambiguous).
export class ScriptPanel {
    constructor(editor, bar, controls) {
        this.editor = editor;
        this.height = 240;
        const switcher = this.switcher = el(bar, "div", "clock-switch");
        this.scene = button(switcher, "Scene", "Edit scene frames", () => this.close());
        this.script = button(switcher, "Script", "Edit scripted video in output seconds", () => this.open());
        this.scene.classList.add("on");
        this.tabs = el(controls, "select", "script-tabs");
        this.tabs.title = "Active script";
        this.tabs.onchange = () => {
            this.sv.stopAll();
            this.sv.selectTab(this.tabs.selectedIndex);
        };
        button(controls, "Editor", "Open the script text", () => this.sv.showWindow());
        this.play = button(controls, "Play", "Play or pause the script", () => this.togglePlay());
        this.stop = button(controls, "Stop", "Stop preview and restore the views", () => this.sv.stopAll());
        this.time = el(controls, "input", "script-position");
        this.time.type = "number";
        this.time.min = "0";
        this.time.step = "0.01";
        this.time.title = "Script time in seconds";
        this.time.onchange = () => this.seek(this.time.valueAsNumber);
        this.time.onblur = () => this.draw();
        this.clock = el(controls, "span", "clock");
        button(controls, "−", "Zoom out on script", () => this.widget._zoomTimeline(.5));
        button(controls, "+", "Zoom in on script", () => this.widget._zoomTimeline(2));
        button(controls, "Fit", "Show the entire script", () => {
            this.widget.tlZoom = 1;
            this.widget.tlOffset = 0;
            this.widget.draw();
        });
        const body = this.body = el(editor.root, "div", "script-panel");
        this.canvas = el(body, "canvas");
        this.canvas.tabIndex = 0;
        this.canvas.setAttribute("aria-label", "Script events in output seconds");
        const detail = el(body, "div", "script-detail");
        this.detail = el(detail, "span");
        this.caption = el(detail, "span", "script-caption");
        this.linked = el(detail, "span", "script-linked");
        const label = el(detail, "label", "", "Duration (s) ");
        this.duration = el(label, "input");
        this.duration.type = "number";
        this.duration.min = "0.1";
        this.duration.step = "0.1";
        this.duration.onchange = () => this.setDuration();
        this.duration.onblur = () => this.draw();
        this.line = button(detail, "Line", "Select this command in the script editor", () => {
            const event = this.sv.selectedEvent();
            if (!event) return;
            this.sv.editor.selectLine(event.line);
        });
    }

    connect() {
        this.sv = this.editor.m.script?.();
        this.widget = this.sv?.timeline;
        this.switcher.hidden = !this.widget;
        if (!this.widget) return;
        this.widget.panel = this;
        if (this.editor.mode === "dock") this.widget.hideBottomStrip();
        if (this.active || this.sv._previewing) this.open();
        if (this.sv._previewing && this.editor.mode !== "dock") this.widget.showBottomStrip();
    }

    open() {
        if (!this.widget || this.editor.m.locked()) return;
        if (!this.active) {
            this.sv.ensureEditor();
            this.active = true;
            this.editor.search?.remove();
            this.editor.root.classList.add("script-mode");
            this.scene.classList.remove("on");
            this.script.classList.add("on");
            this.editor.layout();
            if (!this.sv._previewing) this.sv.doParse();
        }
        if (this.widget.editorCanvas) this.widget.editorCanvas.style.display = "none";
        // A detached timeline uses a different document's interaction router.
        if (this.doc !== this.canvas.ownerDocument) {
            this.doc = this.canvas.ownerDocument;
            this.widget.attach(this.canvas);
            if (this.doc !== document) this.widget.attachKeyZoom(this.doc.defaultView);
        }
        this.draw();
    }

    close() {
        if (!this.active) return;
        this.sv.stopAll();
        this.active = false;
        this.editor.root.classList.remove("script-mode");
        this.scene.classList.add("on");
        this.script.classList.remove("on");
        if (this.widget.editorCanvas) this.widget.editorCanvas.style.display = "block";
        this.widget.draw();
        this.editor.layout();
        this.editor.refresh();
    }

    disconnect() {
        if (!this.widget) return;
        this.canvas._timelineDispose?.();
        this.canvas._timelineDispose = null;
        this.doc = null;
        this.widget.panel = null;
        if (this.widget.editorCanvas) this.widget.editorCanvas.style.display = "block";
        if (this.sv._previewing) this.widget.showBottomStrip();
        this.widget.draw();
    }

    togglePlay() {
        if (this.editor.m.locked()) return;
        if (this.sv._previewing) this.sv.togglePreviewPause();
        else this.sv.startPreview(this.sv._currentT >= this.sv.totalDuration ? 0 : this.sv._currentT);
        this.draw();
    }

    seek(t) {
        if (Number.isFinite(t) && !this.editor.m.locked()) this.sv._scrubTo(t);
    }

    setDuration() {
        const sv = this.sv, event = sv.selectedEvent();
        const value = this.duration.valueAsNumber;
        if (!event?.spans?.dur || !Number.isFinite(value) || this.editor.m.locked()
            || (sv._parsedScript != null && sv._parsedScript !== sv.getScriptText())) return;
        const before = sv.editor.captureEdit();
        sv.editor.setNumberToken(durationRow(event), event.spans.dur, value, .1);
        const after = sv.editor.captureEdit();
        if (before.text !== after.text) this.editor.m.undoManager.add({
            description: "Change script duration",
            undo: () => sv.editor.restoreEdit(before), redo: () => sv.editor.restoreEdit(after)
        });
    }

    draw() {
        if (!this.active || !this.editor.mode || !this.doc) return;
        const sv = this.widget._durationDrag?.preview ?? this.sv;
        const names = sv.tabs.map(tab => tab.name);
        const key = JSON.stringify(names);
        if (this.lastTabs !== key) {
            this.tabs.replaceChildren();
            for (const name of names) el(this.tabs, "option", "", name);
            this.lastTabs = key;
        }
        this.tabs.selectedIndex = sv.activeTab;
        const time = Math.min(sv._currentT, sv.totalDuration);
        const running = sv._previewing && !sv._previewPaused;
        this.play.textContent = running ? "Pause" : "Play";
        this.stop.disabled = !sv._previewing;
        this.play.disabled = this.time.disabled = !sv.totalDuration || this.editor.m.locked();
        this.time.max = String(sv.totalDuration);
        if (this.doc.activeElement !== this.time) this.time.value = time.toFixed(3);
        this.clock.textContent = "s / " + elapsedTime(sv.totalDuration) + "  ·  Scene f" + Math.round(sv.sitFrameAt(time));
        const event = sv.selectedEvent();
        this.line.hidden = !event?.line;
        this.duration.parentElement.hidden = !event?.spans?.dur;
        if (this.lastSelection !== event) {
            this.lastSelection = event;
            const count = durationBlocks(sv.events ?? [], event).size;
            this.linked.hidden = count < 2;
            this.linked.textContent = count > 1 ? count + " linked blocks" : "";
        }
        if (event && this.doc.activeElement !== this.duration) {
            this.duration.value = this.widget._durationDrag?.dur ?? event.dur;
        }
        this.detail.textContent = sv.parseErrors?.[0] || sv.parseWarnings?.[0] || (event
            ? "Line " + event.line + "  ·  " + event.type + "  ·  " + elapsedTime(event.start)
            : "Drag the ruler to scrub. Drag a block’s right edge to change its duration.");
        this.detail.title = this.detail.textContent;
        const caption = sv._hoverSeg?.type === "text" ? sv._hoverSeg.text : "";
        if (this.caption.textContent !== caption) this.caption.textContent = caption;
        if (this.canvas.clientWidth) this.widget._drawTimelineTo(this.canvas);
    }
}
