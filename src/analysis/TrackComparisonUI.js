import {Vector3} from "three";
import {Globals, GlobalDateTimeNode, NodeMan, Sit, TrackManager} from "../Globals";
import {par} from "../par";
import {EventManager} from "../CEventManager";
import {blockViewEvents, makeDraggable, removeDraggable} from "../DragResizeUtils";
import {getLocalUpVector} from "../SphericalMath";
import {compareTracks, comparisonCSV} from "./TrackComparison";
import {comparisonCamera, highlightTracks} from "./TrackComparisonView";
import css from "./TrackComparison.css?raw";

const template = `
<style>${css}</style>
<header><strong>Compare Tracks</strong><button data-id="swap" title="Swap A and B" aria-label="Swap tracks">⇄</button><button data-id="refresh" title="Recalculate after editing tracks or timing">Refresh</button><button data-id="close" aria-label="Close">×</button></header>
<div data-id="choices"></div>
<div class="row">
  <select data-id="metric" aria-label="Separation">
    <option value="distance">3D distance</option><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option>
  </select>
  <label title="Draw temporary paths and current positions in the main view"><input type="checkbox" data-id="highlight" checked> Highlight</label>
  <button data-id="csv">CSV</button>
</div>
<div data-id="status" role="status"></div>
<button data-id="pauseLive" hidden>Pause live mode and compare</button>
<div data-id="results" hidden>
  <div class="stats">
    <div>RMS<strong data-id="rms"></strong></div><div>Maximum<strong data-id="max"></strong></div><div>Paired frames<strong data-id="count"></strong></div>
  </div>
  <div class="plot">
    <canvas width="960" height="164" data-id="graph"></canvas>
    <i data-id="cursor"></i>
    <input type="range" aria-label="Inspect frame" min="0" data-id="seek">
  </div>
  <div class="scale"><span data-id="begin"></span><span>UTC</span><span data-id="end"></span></div>
  <div data-id="readout"></div>
  <div class="row">
    <button data-id="overview">Overview</button><button data-id="peak">Largest</button>
    <button data-id="closest">Closest</button><button data-id="next">Next interval</button>
  </div>
</div>
<div class="row"><label><input type="checkbox" data-id="zoom" checked> Zoom on selection</label><button data-id="restore" disabled>Restore view</button></div>`;

const meters = m => m >= 1000 ? (m / 1000).toFixed(3) + " km" : m.toFixed(3) + " m";
const time = f => GlobalDateTimeNode.frameToDate(f).toISOString();
const clock = f => time(f).slice(11, 23);
const upAt = (x, y, z) => getLocalUpVector(new Vector3(x, y, z));

function availableTracks() {
    const options = new Map();
    function add(node, label) {
        if (node?.id && !options.has(node.id)) options.set(node.id, {node, label: label || node.id});
    }
    TrackManager.iterate((id, track) => add(track.trackNode, track.menuText ?? id));
    NodeMan.iterate((id, n) => {
        if (n.truthTrackCandidate) add(n, typeof n.truthTrackCandidate === "string" ? n.truthTrackCandidate : n.menuText);
    });
    for (const id of ["targetTrackSwitch", "cameraTrackSwitch"]) {
        for (const [label, n] of Object.entries(NodeMan.get(id, false)?.inputs ?? {})) add(n, label);
    }
    return options;
}

function drawGraph(canvas, result, metric) {
    const ctx = canvas.getContext("2d");
    const {width, height} = canvas;
    const columns = Math.min(width, result.frames);
    const step = width / columns;
    const scale = (height - 6) / (metric.values[metric.max] || 1);
    ctx.clearRect(0, 0, width, height);
    // Draw once per column and preserve even a one-frame peak.
    ctx.fillStyle = "#00d9ee";
    let frame = 0;
    for (let x = 0; x < columns; x++) {
        const end = Math.ceil((x + 1) * result.frames / columns);
        let peak = -1;
        for (; frame < end; frame++) {
            if (metric.values[frame] > peak) peak = metric.values[frame];
        }
        if (peak >= 0) ctx.fillRect(x * step, height, step, -Math.max(2, peak * scale));
    }
    ctx.fillStyle = "#ffad45";
    ctx.fillRect(Math.min(width - 3, Math.floor(metric.max * width / result.frames)), 0, 3, height);
}

let active;
let lastSelection;

// A caller can supply the track node IDs for each side as [aIds, bIds].
export function openTrackComparison(selection) {
    if (active && active.generation !== Globals.loadGeneration) active.close();
    if (!active) active = new ComparisonPanel(selection);
    else if (selection) active.refresh(selection);
    active.focus();
}

class ComparisonPanel {
    constructor(selection) {
        const panel = this.panel = document.createElement("section");
        panel.id = "track-comparison";
        panel.tabIndex = -1;
        panel.setAttribute("aria-label", "Compare Tracks");
        panel.innerHTML = template;
        document.body.append(panel);
        this.ui = Object.fromEntries([...panel.querySelectorAll("[data-id]")].map(el => [el.dataset.id, el]));
        const ui = this.ui;
        this.generation = Globals.loadGeneration;
        const main = NodeMan.get("mainView", false)?.canvas?.getBoundingClientRect();
        if (main && innerWidth - main.right >= panel.offsetWidth + 12) {
            panel.style.left = (innerWidth - panel.offsetWidth - 12) + "px";
        }
        blockViewEvents(panel);
        makeDraggable(panel, {handle: panel.querySelector("strong"), closeOnDragOffTop: () => this.close()});
        panel.onkeydown = e => {
            e.stopPropagation();
            if (e.key === "Escape") this.close();
        };
        panel.onkeyup = e => e.stopPropagation();
        ui.close.onclick = () => this.close();
        ui.swap.onclick = () => {
            this.selection.reverse();
            this.choices();
            this.calculate();
        };
        ui.refresh.onclick = () => this.refresh();
        ui.pauseLive.onclick = () => {
            GlobalDateTimeNode.pauseTimeEditing();
            this.refresh();
        };
        ui.metric.onchange = () => this.render();
        ui.highlight.onchange = () => this.highlight();
        ui.csv.onclick = () => {
            const a = document.createElement("a");
            a.download = "track-comparison.csv";
            a.href = URL.createObjectURL(new Blob([comparisonCSV(this.result, time)], {type: "text/csv"}));
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        };
        ui.seek.oninput = () => this.select(+ui.seek.value);
        const atPointer = e => {
            const rect = ui.seek.getBoundingClientRect();
            const fraction = (e.clientX - rect.left) / rect.width;
            return Math.round(Math.max(0, Math.min(1, fraction)) * +ui.seek.max);
        };
        ui.seek.onpointerdown = e => {
            e.preventDefault();
            ui.seek.focus();
            ui.seek.setPointerCapture(e.pointerId);
            this.select(atPointer(e));
        };
        ui.seek.onpointermove = e => {
            if (ui.seek.hasPointerCapture(e.pointerId)) return this.select(atPointer(e));
            this.hover = atPointer(e);
            this.readout();
        };
        ui.seek.onpointerleave = () => { this.hover = null; this.readout(); };
        ui.overview.onclick = () => this.focusCamera();
        ui.peak.onclick = () => this.select(this.metric.max);
        ui.closest.onclick = () => this.select(this.metric.min);
        ui.next.onclick = () => {
            const {runs} = this.result;
            this.select((runs.find(r => r.start > par.frame) ?? runs[0]).start);
        };
        ui.restore.onclick = () => {
            this.camera?.restore();
            this.camera = null;
            ui.restore.disabled = true;
        };
        this.tracksChanged = () => {
            clearTimeout(this.pending);
            this.pending = setTimeout(() => this.refresh(), 50);
        };
        EventManager.addEventListener("tracksChanged", this.tracksChanged);
        this.timer = setInterval(() => {
            if (this.generation !== Globals.loadGeneration || !panel.isConnected) return this.close();
            if (this.timeline !== this.timelineKey()) this.refresh();
            if (this.frame !== Math.round(par.frame)) this.readout();
        }, 100);
        this.refresh(selection ?? (lastSelection?.generation === this.generation ? lastSelection.ids : null));
    }

    focus() { this.panel.focus({preventScroll: true}); }

    timelineKey() {
        // Live mode moves dateStart every tick. Wait for a stable timeline.
        if (GlobalDateTimeNode.liveMode) return "live";
        return [Sit.frames, Sit.fps, Sit.simSpeed, GlobalDateTimeNode.dateStart.valueOf()].join("/");
    }

    close() {
        lastSelection = {generation: this.generation, ids: this.selection};
        clearInterval(this.timer);
        clearTimeout(this.pending);
        EventManager.removeEventListener("tracksChanged", this.tracksChanged);
        this.job?.abort();
        this.removeHighlight?.();
        removeDraggable(this.panel);
        this.panel.remove();
        active = null;
    }

    refresh(selection = this.selection) {
        if (this.generation !== Globals.loadGeneration) return this.close();
        clearTimeout(this.pending);
        this.timeline = this.timelineKey();
        this.options = availableTracks();
        // Defaults apply only when first opening. A deleted interval must
        // never turn into a comparison against a different track.
        const [a, b] = this.options.keys();
        this.selection = (selection ?? [[a], [b]]).map(group =>
            group.length ? group.map(id => this.options.has(id) ? id : "") : [""]);
        this.choices();
        this.calculate();
    }

    choices() {
        const parent = this.ui.choices;
        parent.replaceChildren();
        const used = this.selection.flat();
        this.selection.forEach((group, side) => group.forEach((id, index) => {
            const row = document.createElement("div");
            row.className = "row";
            const label = document.createElement("b");
            label.textContent = side ? "B" : "A";
            label.style.color = side ? "#ffab36" : "#00eaff";
            const select = document.createElement("select");
            select.setAttribute("aria-label", "Track " + label.textContent + " interval " + (index + 1));
            if (!id) select.add(new Option("Choose a track", ""));
            for (const [key, option] of this.options) {
                const item = new Option(option.label, key);
                item.disabled = key !== id && used.includes(key);
                select.add(item);
            }
            select.value = id;
            const button = document.createElement("button");
            const removable = index > 0 || (!id && group.length > 1);
            button.textContent = removable ? "−" : "+";
            button.title = removable ? "Remove interval" : "Add a separate interval to " + label.textContent;
            button.disabled = !removable && (used.includes("") || used.length >= this.options.size);
            button.onclick = () => {
                if (removable) group.splice(index, 1);
                else group.push("");
                this.choices();
                this.calculate();
            };
            select.onchange = () => {
                group[index] = select.value;
                this.choices();
                this.calculate();
            };
            row.append(label, select, button);
            parent.append(row);
        }));
    }

    async calculate() {
        this.job?.abort();
        const {signal} = this.job = new AbortController();
        const ui = this.ui;
        this.result = null;
        this.highlight();
        ui.results.hidden = true;
        ui.csv.disabled = true;
        this.hover = null;
        ui.pauseLive.hidden = !GlobalDateTimeNode.liveMode;
        if (GlobalDateTimeNode.liveMode) {
            ui.status.textContent = "Live mode moves the timeline. Pause it to compare tracks at fixed times.";
            return;
        }
        if (this.selection.flat().includes("")) {
            ui.status.textContent = "Choose two different tracks or complete the added interval.";
            return;
        }
        const [left, right] = this.selection.map(group => group.map(id => this.options.get(id).node));
        ui.status.textContent = "Comparing…";
        try {
            const result = await compareTracks(left, right, Sit.frames, upAt, signal, fraction => {
                ui.status.textContent = "Comparing… " + Math.round(fraction * 100) + "%";
            });
            if (signal.aborted || this.timeline !== this.timelineKey()) return;
            this.result = result;
            const warnings = [];
            if (result.ambiguous) warnings.push(result.ambiguous + " frames excluded where intervals on one side overlap.");
            if (!result.count) warnings.push("No common positions on the current sitch timeline.");
            ui.status.textContent = warnings.join(" ");
            if (result.count) {
                ui.csv.disabled = false;
                ui.results.hidden = false;
                this.render();
                this.highlight();
            }
        } catch (error) {
            if (!signal.aborted) ui.status.textContent = error.message;
        }
    }

    highlight() {
        this.removeHighlight?.();
        this.removeHighlight = null;
        if (this.result?.count && this.ui.highlight.checked) this.removeHighlight = highlightTracks(this.result);
    }

    get metric() { return this.result.metrics[this.ui.metric.value]; }

    render() {
        if (!this.result?.count) return;
        const {ui, metric, result} = this;
        ui.next.title = result.runs.length + " paired intervals";
        ui.rms.textContent = meters(metric.rms);
        ui.max.textContent = meters(metric.values[metric.max]);
        ui.count.textContent = result.count.toLocaleString();
        ui.next.disabled = result.runs.length < 2;
        ui.seek.max = result.frames - 1;
        ui.begin.title = time(0);
        ui.end.title = time(result.frames - 1);
        ui.begin.textContent = clock(0);
        ui.end.textContent = clock(result.frames - 1);
        drawGraph(ui.graph, result, metric);
        this.readout();
    }

    readout() {
        if (!this.result?.count) return;
        const ui = this.ui;
        this.frame = Math.round(par.frame);
        const f = this.hover ?? this.frame;
        const value = this.metric.values[f];
        ui.cursor.style.left = 100 * f / Math.max(1, this.result.frames - 1) + "%";
        ui.seek.value = this.frame;
        ui.readout.textContent = "Frame " + f + " · " + clock(f) + " · " +
            (Number.isFinite(value) ? meters(value) : "No pair");
    }

    focusCamera(frame) {
        this.camera ??= comparisonCamera();
        if (!this.camera) {
            this.ui.status.textContent = "A perspective main view is required to zoom.";
            return;
        }
        this.camera.focus(this.result, frame);
        this.ui.restore.disabled = false;
    }

    select(frame) {
        par.paused = true;
        par.frame = frame;
        this.hover = null;
        this.readout();
        if (this.ui.zoom.checked && Number.isFinite(this.metric.values[frame])) this.focusCamera(frame);
    }
}
