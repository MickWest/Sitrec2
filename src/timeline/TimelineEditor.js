import {el, button, drag} from "./TimelineControls";
import {timeAxis, elapsedTime} from "./TimeAxis";
import {MediaRows} from "./MediaRows";
import {cameraKeyAt} from "./CameraTracks";
import {dragCamera, segmentAt} from "./CameraGestures";
import {KeyframeRegistry} from "../CKeyframeRegistry";
import {insertKey, sampleTrack} from "./Tracks";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colors = ["#56c6fa", "#f4bd61", "#95da99", "#c6a4ff", "#f49798"];
const style = `
.sit-timeline{position:fixed;display:flex;flex-direction:column;color:#e2e6ee;background:#171a20;
  font:12px system-ui,sans-serif;z-index:1100;box-sizing:border-box;border:1px solid #424853;
  --label:clamp(266px,24vw,360px);user-select:none;overflow:hidden;min-height:125px}
.sit-timeline *{box-sizing:border-box}
.sit-timeline :is(button,input,select):where(:not(.flat-slider)){font:inherit;color:inherit;background:#303641;border:1px solid transparent;
  padding:3px 6px;border-radius:4px;min-height:23px}
.sit-timeline button{cursor:pointer;white-space:nowrap}
.sit-timeline button:hover,.sit-timeline button:focus-visible{background:#455364;color:white}
.sit-timeline :is(input,select):where(:not(.flat-slider)){min-width:0;background:#14171c;border-color:#414855}
.sit-timeline input[type=number]{width:74px;font-variant-numeric:tabular-nums}
.sit-timeline button.on{color:#68d2ff;background:#20435a}
.sit-timeline .tools,.sit-timeline .label{display:flex;align-items:center;gap:4px;padding:4px 6px}
.sit-timeline .tools{background:#262b33;overflow:auto;min-height:36px}
.sit-timeline strong{white-space:nowrap;padding:0 8px;letter-spacing:.2px}
.sit-timeline .grip{cursor:ns-resize;min-height:4px;background:#47505e;touch-action:none}
.sit-timeline .grip:hover{background:#55c6fa}
.sit-timeline .rows{overflow:auto;scrollbar-gutter:stable;flex:1}
.sit-timeline .row{display:grid;grid-template-columns:var(--label) 1fr;grid-template-rows:minmax(0,1fr);border-bottom:1px solid #343a44}
.sit-timeline .label{background:#242931;flex-wrap:wrap;align-content:center;overflow:hidden}
.sit-timeline .expanded{height:115px}
.sit-timeline .collapsed{height:26px}
.sit-timeline .collapsed .label{flex-wrap:nowrap;padding-block:0}
.sit-timeline .collapsed label.enable-column{height:100%}
.sit-timeline .collapsed .label>:is(button,.value){min-height:0;height:21px;padding-block:1px;margin-block:0}
.sit-timeline .enable-column{flex:0 0 40px;display:grid;place-items:center}
.sit-timeline label.enable-column{height:28px;cursor:pointer}
.sit-timeline .track-enable{width:15px;height:15px;min-height:0;padding:0;margin:0;accent-color:#56c6fa;cursor:pointer}
.sit-timeline .track-enable:disabled{cursor:default}
.sit-timeline .ruler .name{padding-left:26px}
.sit-timeline .row.selected .label{background:#2a3949}
.sit-timeline .name{flex:1;overflow:hidden;min-width:45px}
.sit-timeline .name div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sit-timeline .path{font-size:10px;color:#abb4c2;direction:rtl;text-align:left}
.sit-timeline canvas{display:block;width:100%;height:100%;min-width:0;min-height:0;touch-action:none;cursor:crosshair}
.sit-timeline .ruler{position:sticky;top:0;background:#20252d;z-index:1;height:28px}
.sit-timeline .picker{position:absolute;top:41px;left:6px;width:min(540px,96%);max-height:calc(100% - 46px);
  overflow:auto;background:#252a32;border:1px solid #586372;padding:4px;z-index:3}
.sit-timeline .picker input{width:100%;position:sticky;top:0;padding:6px}
.sit-timeline .picker button{display:block;width:100%;text-align:left;margin-top:2px;white-space:normal}
.sit-timeline .hint{padding:14px;color:#b3bfce}
.sit-timeline .value{max-width:76px}
.sit-timeline .small{font-size:11px;display:flex;gap:3px;align-items:center;width:100%}
.sit-timeline .small select{flex:1}
.sit-timeline .small button{padding:2px 5px}
.sit-timeline [hidden]{display:none!important}
.sit-timeline .tools,.sit-timeline .inspector{flex-shrink:0;white-space:nowrap;scrollbar-width:thin}
.sit-timeline .media-options,.sit-timeline .inspector,.sit-timeline .check,.sit-timeline .inspector label{display:flex;align-items:center;gap:6px}
.sit-timeline .media-options{margin:0 8px;gap:12px}
.sit-timeline .transport{height:30px;flex:none;padding:4px 0 6px;background:#000}
.sit-timeline .transport canvas{cursor:default}
.sit-timeline .transport .flat-slider{margin:0}
.sit-timeline .check{cursor:pointer}
.sit-timeline .check input{margin:0;min-height:14px;accent-color:#63d1fe}
.sit-timeline .media{height:38px}
.sit-timeline .media .label{flex-wrap:nowrap}
.sit-timeline .media .label button{padding-inline:5px}
.sit-timeline .media .media-tag{color:var(--clip-color);font-weight:600}
.sit-timeline .media .media-name{background:transparent;min-width:0;flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis}
.sit-timeline .media-length,.sit-timeline .clip-info,.sit-timeline .clock{font:11px system-ui;color:#bbc6d5;font-variant-numeric:tabular-nums}
.sit-timeline .camera{height:27px;background:#1c2027}
.sit-timeline .camera .label{flex-wrap:nowrap;white-space:nowrap;padding-block:0;gap:5px}
.sit-timeline .camera .label button,.sit-timeline .camera .label input{min-height:0;height:21px;padding-block:0}
.sit-timeline .camera .group-title{background:none;padding-left:2px}
.sit-timeline .camera .axis-links{display:flex;gap:2px;margin-right:auto}
.sit-timeline .camera .label .axis-links button{font-size:11px;padding-inline:4px}
.sit-timeline .camera .key-count{font-size:11px;color:#b5c3d4;margin-right:auto}
.sit-timeline .camera .check{font-size:11px;gap:3px}
.sit-timeline .camera-axis input.value{width:98px;max-width:98px;font-variant-numeric:tabular-nums}
.sit-timeline .camera-axis .path{direction:ltr}
.sit-timeline .camera-axis .small button{padding-inline:5px}
.sit-timeline .camera-axis .small{align-items:center;color:#b5c3d4;gap:5px}
.sit-timeline .camera-axis .small span{margin-right:auto}
.sit-timeline .clock{min-width:66px;margin:0 6px}
.sit-timeline .inspector{padding:5px 6px;overflow:auto;background:#242931;border-top:1px solid #3c444f}
.sit-timeline .inspector input[type=number]{width:88px}
.sit-timeline .inspector input[type=datetime-local]{width:232px;color-scheme:dark}
.sit-timeline .clip-info{margin-left:auto;padding-inline:10px;white-space:pre}
.sit-timeline :disabled{opacity:.55}
@media(max-width:700px){.sit-timeline{--label:226px}.sit-timeline .media-length{display:none}}
@media(max-width:1400px){.sit-timeline .camera .key-count{display:none}.sit-timeline .camera .label{gap:2px}.sit-timeline .camera .label button{padding-inline:3px}}
@media(max-width:700px){.sit-timeline .camera .label .axis-links button{padding-inline:1px}}
`;

function scaleFor(t, begin, end) {
    if (t.camera) {
        let low = sampleTrack(t.data, begin), high = low;
        const include = v => { low = Math.min(v, low); high = Math.max(v, high); };
        include(sampleTrack(t.data, end));
        for (const [x, y] of t.data.keys) if (x >= begin && x <= end) include(y);
        const pad = high === low ? 1 : Math.max(.00001, (high - low) * .12);
        return [low - pad, high + pad];
    }
    const values = t.data.keys.map(k => k[1]);
    let low = t.target.min ?? values.reduce((a,b) => Math.min(a,b)) - 1;
    let high = t.target.max ?? values.reduce((a,b) => Math.max(a,b)) + 1;
    if (high <= low) high = low + 1;
    return [low, high];
}

export class TimelineEditor {
    constructor(model) {
        this.m = model;
        this.open = new Set();
        this.openCameras = new Set();
        this.cameras = model.cameras;
        this.cameras.sync(model.frames());
        if (model.tracks().length) this.open.add(model.tracks()[0].target.controller);
        this.height = Math.min(420, (model.tracks().length ? 310 : 198) + this.cameras.groups.length * 27);
        this.fit();
        this.content = document.getElementById("Content");
        const root = this.root = el(document.body, "section", "sit-timeline");
        root.dataset.timelineMenu = "";
        el(root, "style", "", style);
        this.grip = el(root, "div", "grip");
        this.grip.ondblclick = () => this.hide();
        this.grip.title = "Drag to resize · Double-click to collapse";
        this.grip.onpointerdown = e => {
            const height = root.offsetHeight;
            drag(this.grip, e, ev => {
                this.height = clamp(height + e.clientY - ev.clientY, 135, innerHeight * .75);
                this.layout();
            });
        };
        const tools = el(root, "div", "tools");
        const handle = el(tools, "strong", "", "Timeline");
        handle.onpointerdown = e => {
            if (this.mode !== "float") return;
            const x = e.clientX - root.offsetLeft, y = e.clientY - root.offsetTop;
            drag(handle, e, ev => {
                root.style.left = clamp(ev.clientX - x, 0, innerWidth - root.offsetWidth) + "px";
                root.style.top = clamp(ev.clientY - y, 0, innerHeight - 50) + "px";
            });
        };
        this.handle = handle;
        button(tools, "+ Media", "Import video or still image", model.importMedia);
        this.syncMISB = button(tools, "Sync MISB…", "Align recordings by UTC and add matching Look views", model.syncMISB);
        this.syncMISB.hidden = !model.misbCount?.();
        button(tools, "+ Parameter", "Add a menu control (or Alt-click its label)", () => this.picker());
        button(tools, "◀", "Previous key on selected track", () => this.jump(-1));
        this.position = el(tools, "input");
        this.position.type = "number";
        this.position.title = "Current frame";
        this.position.onchange = () => this.seek(+this.position.value);
        button(tools, "▶", "Next key on selected track", () => this.jump(1));
        button(tools, "−", "Zoom out", () => this.zoom(2));
        button(tools, "+", "Zoom in at playhead", () => this.zoom(.5));
        button(tools, "Fit", "Show every frame", () => { this.fit(); this.draw(); });
        this.clock = el(tools, "span", "clock");
        this.media = new MediaRows(this, tools);
        this.units = el(tools, "select");
        this.units.title = "Ruler units";
        for (const unit of ["Frames", "Elapsed", "UTC", "Local"]) el(this.units, "option", "", unit);
        this.units.onchange = () => this.draw();
        el(tools, "span").style.flex = "1";
        this.dock = button(tools, "Dock", "Dock at bottom", () => this.show("dock"));
        this.float = button(tools, "Float", "Drag by the Timeline title", () => this.show("float"));
        this.pop = button(tools, "↗ Window", "Open a separate window", () => this.show("window"));
        button(tools, "×", "Collapse to the playback bar", () => this.hide());
        this.transport = el(root, "div", "transport");
        this.transport.hidden = true;
        this.rows = el(root, "div", "rows");
        this.media.panel = el(root, "div", "inspector");
        this.resize = new ResizeObserver(() => { this.alignTransport(); this.draw(); });
        this.resize.observe(this.rows);
        this.contentResize = new ResizeObserver(() => { if (this.mode === "dock") this.layout(); });
        this.contentResize.observe(this.content);
        this.onResize = () => this.layout();
        window.addEventListener("resize", this.onResize);
        this.onExit = () => this.popup?.close();
        window.addEventListener("pagehide", this.onExit);
        root.onkeydown = e => {
            if (this.transport.contains(e.target)) return;
            if (e.key === " " && e.target === root && this.mode !== "window") return;
            e.stopPropagation();
            if (e.key === "Escape") this.search?.remove();
            if (e.target.tagName === "INPUT") return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                e.preventDefault();
                if (e.shiftKey) model.undoManager.redo();
                else model.undoManager.undo();
            } else if (e.key === "Delete" || e.key === "Backspace") this.deleteKey(this.selected, model.frame());
            else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                this.seek(model.frame() + (e.key === "ArrowLeft" ? -1 : 1));
            }
        };
        root.tabIndex = -1;
        root.addEventListener("pointerdown", e => {
            if (!this.search?.contains(e.target)) this.search?.remove();
        });
        for (const type of ["mousedown", "wheel", "dblclick", "pointerdown", "contextmenu"])
            root.addEventListener(type, e => e.stopPropagation());
    }

    show(mode = this.mode ?? "dock") {
        if (!["dock", "float", "window"].includes(mode)) throw new Error("Use dock, float or window");
        if (mode !== "dock") this.parkTransport();
        if (mode === "window" && !this.popup) {
            const height = clamp(this.rows.scrollHeight + 96, 360, 850);
            const popup = window.open("", "sitrec_parameter_timeline", "popup,width=1040,height=" + height);
            if (!popup) { this.show("float"); window.alert("Allow popups to open the timeline in a separate window."); return; }
            this.popup = popup;
            popup.document.title = "Sitrec — Animation Timeline";
            popup.document.body.append(this.root);
            popup.addEventListener("pagehide", () => { if (this.popup === popup) this.show("dock"); });
            this.poll = setInterval(() => { if (popup.closed) this.show("dock"); }, 500);
        } else if (mode !== "window") this.returnHome();
        this.mode = mode;
        KeyframeRegistry.register("timeline:camera", {getFrames: () =>
            this.selected?.camera ? this.selected.data.keys.map(k => Math.round(k[0])) : []});
        this.syncTransport();
        this.root.style.cssText = "";
        this.handle.style.cursor = mode === "float" ? "move" : "";
        this.dock.hidden = mode === "dock";
        this.float.hidden = mode === "float";
        this.pop.hidden = this.grip.hidden = mode === "window";
        if (mode === "float") Object.assign(this.root.style, {top:"15%", left:"8%", width:"78%", resize:"both"});
        this.layout();
        this.refresh();
    }

    returnHome() {
        const win = this.popup;
        if (!win) return;
        clearInterval(this.poll);
        this.popup = null;
        document.body.append(this.root);
        if (!win.closed) win.close();
    }

    layout() {
        const docked = this.mode === "dock";
        const h = Math.min(this.height, innerHeight * .75);
        this.content.style.setProperty("--timeline-height", docked ? h + "px" : "0px");
        if (docked) {
            const r = this.content.getBoundingClientRect();
            // Preserve the filename and attribution line below the inspector.
            const extra = Math.max(0, (this.footer?.offsetHeight ?? 0) - 8);
            Object.assign(this.root.style, {left:r.left+"px", width:r.width+"px", top:r.bottom+"px", height:(h + extra)+"px"});
            this.alignTransport();
        } else if (this.mode === "float") this.root.style.height = h + "px";
        else if (this.mode === "window") Object.assign(this.root.style, {inset:"0"});
        if (this.lastDockHeight !== (docked ? h : 0)) {
            this.lastDockHeight = docked ? h : 0;
            window.dispatchEvent(new Event("resize"));
        }
    }

    // There is just one transport. Keep its range input, A/B handles,
    // event listeners, overlays and keyboard behavior alive across docking.
    parkTransport() {
        if (!this.transport.hidden) {
            const slider = this.m.slider();
            if (slider?.sliderContainer?.parentElement === this.transport) {
                this.footer.append(slider.sliderContainer);
                slider.controlContainer.style.flex = "";
                slider.sliderDiv.style.marginRight = "5px";
                slider.frameDisplayBox.el.style.bottom = "45px";
                slider.needsCanvasRedraw = true;
            }
            this.transport.hidden = true;
        }
    }

    alignTransport() {
        if (this.transport.hidden) return;
        const slider = this.m.slider();
        const canvas = this.lines?.[0]?.canvas;
        if (!slider || !canvas) return;
        const width = canvas.getBoundingClientRect().left - this.transport.getBoundingClientRect().left;
        slider.controlContainer.style.flex = "0 0 " + Math.max(0, width - 5) + "px";
        slider.sliderDiv.style.marginRight = Math.max(0, this.transport.clientWidth - width - canvas.clientWidth) + "px";
        slider.frameDisplayBox.el.style.bottom = (innerHeight - this.transport.getBoundingClientRect().top + 4) + "px";
        slider.needsCanvasRedraw = true;
    }

    syncTransport() {
        const slider = this.m.slider();
        if (!slider?.timelineButton) return;
        if (this.mode === "dock" && this.transport.hidden && slider.sliderContainer?.parentElement) {
            this.footer = slider.sliderContainer.parentElement;
            this.transport.hidden = false;
            this.transport.append(slider.sliderContainer);
        }
        slider.timelineButton.textContent = this.mode ? "▾" : "▴";
        slider.timelineButton.title = this.mode ? "Collapse Animation Timeline" : "Expand Animation Timeline";
        slider.timelineButton.setAttribute("aria-expanded", String(!!this.mode));
        slider.needsCanvasRedraw = true;
    }

    hide() {
        KeyframeRegistry.unregister("timeline:camera");
        this.parkTransport();
        this.returnHome();
        this.search?.remove();
        this.mode = undefined;
        this.syncTransport();
        this.root.style.display = "none";
        this.layout();
    }

    dispose() {
        this.hide();
        this.resize.disconnect();
        this.contentResize.disconnect();
        window.removeEventListener("resize", this.onResize);
        window.removeEventListener("pagehide", this.onExit);
        this.root.remove();
    }

    picker() {
        this.search?.remove();
        const list = this.m.controls();
        const panel = this.search = el(this.root, "div", "picker");
        const input = el(panel, "input");
        input.placeholder = "Search menus or node IDs";
        const results = el(panel, "div");
        const filter = () => {
            input.setCustomValidity("");
            results.replaceChildren();
            const terms = input.value.toLowerCase().split(/\s+/);
            for (const t of list) {
                const label = t.menu + "  ›  " + t.path.split("/").join("  ›  ");
                if (!terms.every(s => (label + " " + (t.node ?? "")).toLowerCase().includes(s))) continue;
                button(results, label, t.node ?? t.path, () => {
                    try { this.m.add(t); panel.remove(); }
                    catch (error) { input.setCustomValidity(error.message); input.reportValidity(); }
                });
            }
            if (!results.childElementCount) el(results, "div", "hint", "No matching controls");
        };
        input.oninput = filter;
        input.onkeydown = e => { if (e.key === "Enter") results.firstElementChild?.click(); };
        filter();
        input.focus();
    }

    updateAxis(width) {
        const last = Math.max(1, this.m.frames() - 1);
        const gaps = this.m.collapse() ? this.m.gaps() : [];
        const signature = [last, width, ...gaps.flatMap(g => [g.start,g.end])].join(":");
        if (signature === this.axisSignature) return;
        const previous = this.axis;
        this.axis = timeAxis(last, gaps, width);
        this.axisSignature = signature;
        if (!previous || this.span >= previous.length - 1e-6) this.fit();
        else {
            const left = this.axis.display(previous.frame(this.start));
            const right = this.axis.display(previous.frame(this.start + this.span));
            this.span = Math.min(this.axis.length, right - left);
            this.start = clamp(left, 0, this.axis.length - this.span);
        }
    }

    fit() {
        this.start = 0;
        this.span = this.axis?.length ?? Math.max(1, this.m.frames() - 1);
    }

    fitRange(start, end) {
        const left = this.axis.display(Math.max(0, start));
        const right = this.axis.display(Math.min(this.axis.last, end));
        this.span = Math.min(this.axis.length, Math.max(8, (right - left) * 1.06));
        this.start = clamp((left + right - this.span) / 2, 0, this.axis.length - this.span);
        this.draw();
    }

    reveal(f) {
        const pos = this.axis.display(f);
        if (pos < this.start || pos > this.start + this.span)
            this.start = clamp(pos - this.span / 2, 0, this.axis.length - this.span);
        this.seek(f);
    }
    zoom(factor, pivot = this.m.frame()) {
        const max = this.axis.length;
        pivot = clamp(this.axis.display(pivot), this.start, this.start + this.span);
        const span = clamp(this.span * factor, Math.min(8,max), max);
        this.start = clamp(pivot - (pivot-this.start)*span/this.span, 0, max-span);
        this.span = span;
        this.draw();
    }
    seek(f) { this.m.seek(clamp(Math.round(f), 0, this.m.frames()-1)); }
    jump(dir) {
        const keys = this.selected?.data.keys;
        if (!keys) return;
        const k = (dir > 0 ? keys : keys.slice().reverse()).find(([f]) => (Math.round(f)-this.m.frame())*dir > 0);
        if (k) this.reveal(k[0]);
    }

    select(t, expand = false) {
        this.selected = t;
        if (t.camera) {
            const media = this.cameraMedia(t.camera);
            if (media) this.media.selected = media.view;
        }
        const height = t.camera ? 450 : 310;
        if (expand && this.height < height) { this.height = height; this.layout(); }
        if (expand) this.open.add(t.target.controller);
        this.refresh();
        if (expand && t.camera) this.fitCameraRows();
        this.lines.find(l => l.t === t)?.row.scrollIntoView({block:"nearest"});
    }

    fitCameraRows() {
        if (this.openCameras.size === 1) this.fitDockRows(.7);
    }

    fitDockRows(fraction) {
        if (this.mode !== "dock" || !this.rows.clientHeight) return;
        const overflow = this.rows.scrollHeight - this.rows.clientHeight;
        if (overflow > 0 && this.height < innerHeight * fraction) {
            this.height = Math.min(innerHeight * fraction, this.height + overflow);
            this.layout();
        }
    }

    deleteKey(t, f) {
        if (!t || t.locked || t.data.keys.length === 1 || this.m.locked()) return;
        if (t.camera) {
            const key = t.data.keys.find(k => k[0] === f) ?? cameraKeyAt(t, Math.round(f));
            if (key && this.cameras.edit(t, key[0], null)) this.refresh();
            return;
        }
        const keys = t.data.keys.filter(([x]) => x !== f);
        if (keys.length !== t.data.keys.length) this.m.update(t, {keys});
    }

    cameraMedia(group) {
        return this.media.rows.find(r => r.view.id === (group.video === 1 ? "video" : "video" + group.video));
    }

    // A single open camera follows explicit clip selection. Preserve a
    // comparison when the user has opened several cameras by hand.
    focusMediaCamera(media, preferred) {
        const groups = this.cameras.groups;
        const matches = groups.filter(g => this.cameraMedia(g) === media);
        const group = preferred ?? matches.find(g => g === this.selected?.camera) ??
            matches.find(g => this.openCameras.has(g.index)) ?? matches[0];
        if (!group || !group.tracks.length) return;
        const previous = groups.filter(g => this.openCameras.has(g.index));
        const source = this.selected?.camera ?? previous[0];
        if (!this.openCameras.has(group.index)) {
            if (previous.length === 1) this.openCameras.delete(previous[0].index);
            if (source && !group.tracks.some(t => this.open.has(t.target.controller))) {
                for (const t of group.tracks) {
                    const from = source.tracks.find(other => other.axis === t.axis);
                    if (from && this.open.has(from.target.controller)) this.open.add(t.target.controller);
                }
            }
            this.openCameras.add(group.index);
            if (!previous.length && this.height < 360) { this.height = 360; this.layout(); }
        }
        const track = group.tracks.find(t => t.axis === this.selected?.axis) ?? group.tracks[0];
        this.selected = track;
        this.refresh(true);
        this.fitCameraRows();
        if (this.axis.display(media.start) >= this.start + this.span || this.axis.display(media.end) <= this.start) {
            this.fitRange(media.start, media.end);
        }
        this.lines.find(l => l.t === track)?.row.scrollIntoView({block:"nearest"});
    }

    cameraHeader(group, line) {
        const {index, tracks, heading} = group;
        const media = this.cameraMedia(group);
        const count = tracks.reduce((n, t) => n + t.data.keys.length, 0);
        const row = line(null, "camera", media?.color ?? "#adcaff");
        row.group = group;
        const {label, canvas} = row;
        const open = this.openCameras.has(index);
        const title = "Camera " + index;
        const toggle = button(label, (open ? "▾  " : "▸  ") + title, "Show or hide camera offset tracks", () => {
            if (open) this.openCameras.delete(index);
            else {
                this.openCameras.add(index);
                this.selected = tracks[0];
                if (media) this.media.selected = media.view;
                this.height = Math.max(this.height, 360);
                this.layout();
            }
            this.refresh();
            if (!open) {
                this.fitCameraRows();
                this.lines.find(l => l.t === tracks.at(-1))?.row.scrollIntoView({block:"nearest"});
            }
        });
        toggle.className = "group-title";
        toggle.style.color = row.color;
        toggle.setAttribute("aria-expanded", String(open));
        el(label, "span", "key-count", count.toLocaleString() + " keys");
        if (!open) {
            const links = el(label, "div", "axis-links");
            for (const track of tracks) {
                const name = track.data.path.split("/").pop();
                const show = button(links, name, title + " · " + name + " · " + track.data.keys.length + " keys", () => {
                    this.openCameras.add(index);
                    this.select(track, true);
                });
                show.style.color = track.color;
                show.setAttribute("aria-label", "Show " + title + " " + name);
            }
        }
        if (open && heading) {
            const master = el(label, "label", "check");
            master.title = "Use Heading Editor for " + title + ". Keeps the individual axis settings.";
            const check = el(master, "input");
            check.type = "checkbox";
            check.checked = group.useHeading;
            check.disabled = this.m.locked();
            check.onchange = () => { this.cameras.setUse(heading, check.checked); this.refresh(); };
            master.append("Heading");
            const sync = button(label, "Sync", "Pair Pan and Tilt keyframes in time", () => {
                heading.editorView.toggleSyncKeyframes();
                this.refresh();
            });
            sync.disabled = this.m.locked();
            sync.classList.toggle("on", group.sync);
            sync.setAttribute("aria-pressed", String(group.sync));
        }
        if (media) {
            const fit = () => this.media.fit(media, group);
            button(label, "Fit " + media.tag, "Zoom to " + media.name, fit);
            canvas.ondblclick = fit;
        }
        canvas.title = title + " · " + count + " keys · Drag to scrub";
    }

    setKey(t, f, value) {
        if (this.m.locked()) return;
        if (t.camera) {
            const old = cameraKeyAt(t, f)?.[0];
            this.cameras.edit(t, old, old ?? f, value);
            this.refresh();
        } else this.m.update(t, {keys:insertKey(t.data.keys, f, value)});
    }

    refresh(keepMedia = false) {
        this.cameras.sync(this.m.frames());
        const parameters = this.m.tracks();
        const groups = this.cameras.groups;
        const tracks = groups.flatMap(g => this.openCameras.has(g.index) ? [g, ...g.tracks] : [g]).concat(parameters);
        if (!tracks.includes(this.selected)) this.selected = parameters[0];
        const scroll = this.rows.scrollTop;
        // Leave the ruler and clip canvases attached when selecting a
        // recording, so pointer capture and double-click still work.
        if (keepMedia) {
            for (const l of this.lines) if (l.t || l.group) l.row.remove();
            this.lines = this.lines.filter(l => l.media || l.ruler);
        } else {
            this.rows.replaceChildren();
            this.lines = [];
        }
        const line = (t, state, color) => {
            const row = el(this.rows, "div", "row " + state);
            const label = el(row, "div", "label");
            const canvas = el(row, "canvas");
            const l = {row, label, canvas, t, color};
            this.lines.push(l);
            this.interactions(l);
            return l;
        };
        const ruler = keepMedia ? this.lines[0] : line(null, "ruler");
        ruler.ruler = true;
        if (keepMedia) ruler.label.replaceChildren();
        else this.media.build(line);
        if (parameters.length || this.openCameras.size) el(ruler.label, "span", "enable-column", "Enable");
        el(ruler.label, "span", "name", [this.media.rows.length && "Media", groups.length && "Camera", parameters.length && "Parameter"].filter(Boolean).join("  /  "));
        if (!tracks.length && !this.media.rows.length) el(this.rows, "div", "hint", "Right-click a slider or checkbox to add a parameter. Double-click a graph to add a key. Drag to edit, right-click to delete.");
        tracks.forEach((t,i) => {
            if (t.tracks) {
                this.cameraHeader(t, line);
                return;
            }
            const c = t.target.controller;
            const expanded = this.open.has(c);
            const l = line(t, expanded ? "expanded" : "collapsed", t.color ?? colors[i%colors.length]);
            if (t.camera) l.row.classList.add("camera-axis");
            const {label} = l;
            label.onpointerdown = () => { this.selected = t; this.draw(); };
            const toggle = el(label, "label", "enable-column");
            const enabled = el(toggle, "input", "track-enable");
            enabled.type = "checkbox";
            enabled.checked = !t.data.muted && !t.locked && !t.error;
            enabled.disabled = !!t.error || (t.camera && this.m.locked());
            enabled.setAttribute("aria-label", "Enable " + t.data.path);
            toggle.title = t.error ?? (t.locked ? "Allow this saved track to change the menu" :
                enabled.checked ? "Disable animation and restore the original value" : "Enable animation at the current frame");
            if (t.camera) toggle.title = !t.editor.useEditor && t.axis !== "fov"
                ? "Enable this axis and the Heading Editor for this camera" : "Apply this offset to the camera";
            enabled.onchange = () => {
                if (t.camera) {
                    this.cameras.enable(t, enabled.checked);
                    this.refresh();
                } else this.m.update(t, {muted: !enabled.checked, unlock: enabled.checked});
            };
            const expand = () => {
                if (expanded) this.open.delete(c);
                this.select(t, !expanded);
            };
            button(label, expanded ? "▾" : "▸", "Toggle graph", expand).setAttribute("aria-expanded", String(expanded));
            const name = el(label, "div", "name");
            name.title = t.error ?? t.data.menu + "/" + t.data.path;
            name.style.cursor = "pointer";
            name.onclick = expand;
            const parts = t.data.path.split("/");
            el(name, "div", "", (t.error && !expanded ? "⚠ " : "") + parts.pop()).style.color = l.color;
            if (expanded) el(name, "div", "path", t.camera ? parts[0] + " · Offset (°)" : t.error ?? (parts.join(" / ") || t.data.menu));
            const field = l.value = el(label, t.data.kind === "option" ? "select" : "input", "value");
            if (t.data.kind === "option") {
                for (const v of t.target.options) el(field, "option", "", String(v));
            } else {
                field.type = ({boolean:"checkbox", color:"color", number:"number"})[t.data.kind] ?? "text";
                if (field.type === "number") {
                    field.step = t.target.step || "any";
                    if (t.target.min != null) field.min = t.target.min;
                    if (t.target.max != null) field.max = t.target.max;
                }
            }
            field.disabled = t.locked || !!t.error || (t.camera && this.m.locked());
            field.title = t.camera ? "Camera offset in degrees at the playhead" : "Set a key at the playhead";
            const key = value => this.setKey(t, this.m.frame(), value);
            field.onchange = () => {
                if (field.type === "number" && (!Number.isFinite(field.valueAsNumber) || field.validity.rangeOverflow || field.validity.rangeUnderflow)) {
                    this.refresh(); return;
                }
                key(t.data.kind === "option" ? t.target.options[field.selectedIndex] :
                    field.type === "checkbox" ? field.checked : field.type === "number" ? +field.value : field.value);
            };
            l.key = button(label, "◇", "Add or delete key at playhead", () => {
                const f = this.m.frame();
                if (t.data.keys.some(k => Math.round(k[0]) === f)) this.deleteKey(t, f);
                else key(sampleTrack(t.data, f));
            });
            l.key.disabled = field.disabled;
            if (expanded) {
                const small = el(label, "div", "small");
                if (t.camera) {
                    el(small, "span", "", t.data.keys.length + " keys · Linear");
                    const view = t.editor.editorView;
                    button(small, "Editor", "Show or hide the separate camera editor", () => {
                        if (t.axis !== "fov" && view.channels[t.axis]) view.selectChannel(t.axis);
                        view.setVisible(!view.visible);
                    });
                    const paired = t.camera.sync && ["pan","tilt"].includes(t.axis);
                    button(small, paired ? "Clear pair" : "Clear", paired ? "Clear Pan and Tilt keys" : "Clear offsets on this axis", () => {
                        this.cameras.clear(t);
                        this.refresh();
                    }).disabled = field.disabled || !t.data.keys.length;
                    for (const dir of [-1, 1]) {
                        button(small, dir < 0 ? "◀" : "▶", dir < 0 ? "Previous key" : "Next key", () => {
                            this.selected = t;
                            this.jump(dir);
                        });
                    }
                    return;
                }
                if (["number","color"].includes(t.data.kind)) {
                    const mode = el(small, "select");
                    for (const s of ["linear","smooth","hold"]) el(mode, "option", "", s);
                    mode.value = t.data.interpolation;
                    mode.disabled = field.disabled;
                    mode.onchange = () => this.m.update(t, {interpolation:mode.value});
                }
                button(small, "Remove", "Remove track and restore original value", () => this.m.remove(t));
            }
        });
        this.rows.scrollTop = scroll;
        this.alignTransport();
        this.draw();
    }

    interactions(l) {
        const {canvas, t} = l;
        l.pos = e => Math.round(this.axis.frame(this.start + (e.offsetX-8)*this.span/(canvas.clientWidth-16)));
        const pos = e => clamp(l.pos(e), 0, this.m.frames()-1);
        const hit = e => {
            if (!t) return;
            let nearest, distance = 8;
            for (const k of t.data.keys) {
                const dx = l.x(k[0]) - e.offsetX;
                if (Math.abs(dx) >= distance) continue;
                const d = Math.hypot(dx, l.y(k[1]) - e.offsetY);
                if (d < distance) { nearest = k; distance = d; }
            }
            return nearest;
        };
        canvas.title = t ? "Double-click to add • Drag key to move • Right-click to delete • Wheel to zoom • Shift-wheel to pan" : "Drag to scrub";
        if (t?.camera) {
            canvas.title += " • Ctrl/Cmd-click to add • Drag a segment to move both ends • Shift switches axis lock";
            canvas.addEventListener("pointermove", e => {
                if (!e.buttons && !this.m.locked()) canvas.style.cursor = hit(e) || segmentAt(l, e) ? "grab" : "crosshair";
            });
        }
        canvas.onwheel = e => {
            e.preventDefault();
            if (e.shiftKey || Math.abs(e.deltaX)>Math.abs(e.deltaY)) {
                this.start = clamp(this.start+(e.deltaX||e.deltaY)*this.span/canvas.clientWidth,0,this.axis.length-this.span);
                this.draw();
            } else this.zoom(e.deltaY>0 ? 1.2 : 1/1.2, pos(e));
        };
        canvas.oncontextmenu = e => {
            e.preventDefault();
            const k = hit(e);
            if (k) this.deleteKey(t, k[0]);
            else if (!t) this.m.slider()?.timelineMenu(e, pos(e), 3 * this.span / canvas.clientWidth);
        };
        canvas.ondblclick = e => {
            if (!t || hit(e) || t.locked || t.error) return;
            const f = pos(e);
            this.seek(f);
            this.setKey(t, f, l.toValue(e, sampleTrack(t.data, f)));
        };
        canvas.onpointerdown = e => {
            if (e.button !== 0 || this.m.locked()) return;
            this.root.focus({preventScroll:true});
            if (t) this.selected = t;
            const key = hit(e);
            if (t?.camera && !key && (e.ctrlKey || e.metaKey)) {
                canvas.ondblclick(e);
                return;
            }
            if (t?.camera) {
                const point = key ?? segmentAt(l, e);
                if (point) return dragCamera(this, l, e, pos, point, !key);
            }
            if (!key || t.locked || t.error) {
                const slider = this.m.slider();
                if (slider) slider.scrubbing = true;
                const mark = this.m.markers().find(f => Math.abs(l.x(f)-e.offsetX) <= 5);
                this.seek(mark ?? pos(e));
                drag(canvas, e, ev => this.seek(pos(ev)), () => slider?.endScrub?.());
                return;
            }
            const before = this.m.snapshot();
            const other = t.data.keys.filter(k => k !== key);
            const valueAt = l.toValue;
            this.seek(key[0]);
            let moved = false;
            drag(canvas, e, ev => {
                const f = pos(ev);
                if (!moved && Math.hypot(ev.clientX-e.clientX, ev.clientY-e.clientY)<2) return;
                if (other.some(k => k[0] === f)) return;
                moved = true;
                this.m.preview(t, insertKey(other, f, valueAt(ev, key[1])));
                this.seek(f);
            }, () => { if (moved) this.m.history(before); });
        };
    }

    tick() {
        if (!this.mode) return;
        if (this.cameraDrag) return;
        this.syncMISB.hidden = !this.m.misbCount?.();
        if (this.media.changed() || this.cameras.sync(this.m.frames())) this.refresh();
        else if (this.m.frame() !== this.lastFrame) this.draw();
    }

    rulerLabel(frame) {
        if (this.units.value === "Frames") return String(frame);
        if (this.units.value === "Elapsed") return elapsedTime(frame / this.m.fps(), 2);
        const date = this.m.date(frame);
        if (!date) return String(frame);
        if (this.units.value === "Local") date.setTime(date.valueOf() + this.m.zoneOffset() * 3600000);
        return date.toISOString().slice(11, 23);
    }

    drawGrid(l, g, w, h, begin, end) {
        const x = l.x;
        const raw = this.span * (this.units.value === "Frames" ? 64 : 100) / w;
        const unit = 10 ** Math.floor(Math.log10(raw));
        const step = Math.max(1, Math.round(([1,2,5,10].find(n => n*unit >= raw) ?? 10)*unit));
        const folds = this.axis.folds.filter(gap => gap.start < end && gap.end > begin);
        g.font = "11px system-ui";
        const ticks = (left, right) => {
            for (let f = Math.ceil(left/step)*step; f <= right; f += step) {
                const px = Math.round(x(f));
                g.fillStyle = "#303640";
                g.fillRect(px, 0, 1, h);
                if (l.ruler) {
                    const text = this.rulerLabel(f);
                    if (px + g.measureText(text).width + 4 < Math.min(w, x(right))) {
                        g.fillStyle = "#b6c3d2";
                        g.fillText(text, px+3, 18);
                    }
                }
            }
        };
        let cursor = begin;
        for (const gap of folds) {
            ticks(cursor, gap.start);
            const left = Math.max(0, x(gap.start)), right = Math.min(w, x(gap.end));
            g.save();
            g.beginPath();
            g.rect(left, 0, right - left, h);
            g.clip();
            g.fillStyle = "#33363f";
            g.fillRect(left, 0, right-left, h);
            g.strokeStyle = "#464956";
            g.beginPath();
            for (let i=left-h; i<right; i+=8) { g.moveTo(i,h); g.lineTo(i+h,0); }
            g.stroke();
            if (l.ruler && right-left > 35) {
                const text = elapsedTime((gap.end-gap.start)/this.m.fps(), 0) + " gap";
                g.fillStyle = "#1e222b";
                g.fillRect(left,0,right-left,h);
                g.fillStyle = "#ffce8a";
                g.textAlign = "center";
                g.fillText(text, (left+right)/2,18, right-left-3);
            }
            g.restore();
            cursor = gap.end;
        }
        ticks(cursor, end);
        for (const [i,f] of this.m.limits().entries()) {
            g.fillStyle = i ? "#ee605b" : "#55ca87";
            g.fillRect(Math.round(x(f)),0,1,h);
        }
        for (const f of this.m.markers()) {
            g.fillStyle = "#5fdefc";
            g.fillRect(Math.round(x(f)),0,1,h);
            if (l.ruler) g.fillRect(Math.round(x(f)),0,7,6);
        }
    }

    draw() {
        if (!this.mode || !this.lines) return;
        this.updateAxis(this.lines[0]?.canvas.clientWidth || 1000);
        const frame = this.lastFrame = this.m.frame();
        this.clock.textContent = elapsedTime(frame / this.m.fps());
        this.clock.title = this.m.date(frame)?.toISOString() ?? "";
        const begin = this.axis.frame(this.start), end = this.axis.frame(this.start + this.span);
        const doc = this.root.ownerDocument;
        if (doc.activeElement !== this.position) this.position.value = frame;
        const dpr = doc.defaultView?.devicePixelRatio || 1;
        for (const l of this.lines) {
            const {canvas, t, color} = l;
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (w <= 16 || !h) continue;
            const cw = Math.round(w*dpr), ch = Math.round(h*dpr);
            if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
            const g = canvas.getContext("2d");
            g.setTransform(dpr,0,0,dpr,0,0);
            g.clearRect(0,0,w,h);
            const x = l.x = f => 8+(this.axis.display(f)-this.start)*(w-16)/this.span;
            this.drawGrid(l, g, w, h, begin, end);
            if (l.media) this.media.draw(l, g, w, h);
            if (l.group) {
                g.fillStyle = l.color;
                for (const track of l.group.tracks) {
                    g.globalAlpha = track.data.muted ? .2 : .75;
                    for (const [f] of track.data.keys) {
                        if (f >= begin && f <= end) g.fillRect(Math.round(x(f)), 7, 1, h - 14);
                    }
                }
                g.globalAlpha = 1;
            }
            if (t) {
                const {data, target} = t;
                const flag = data.kind === "boolean";
                const graph = this.open.has(target.controller) && (data.kind === "number" || flag);
                if (this.cameraDrag !== l) l.scale = graph && !flag ? scaleFor(t, begin, end) : [0,1];
                const [low, high] = l.scale;
                const y = l.y = v => graph ? 10+(high-v)/(high-low)*(h-20) : h/2;
                l.toValue = (e, fallback) => {
                    if (!graph) return fallback;
                    if (flag) return e.offsetY < h/2;
                    let v = high - (e.offsetY-10)/(h-20)*(high-low);
                    if (target.step) v = +(Math.round(v/target.step)*target.step).toPrecision(12);
                    return clamp(v, low, high);
                };
                l.row.classList.toggle("selected", t === this.selected);
                const value = sampleTrack(data, frame);
                if (doc.activeElement !== l.value) {
                    if (data.kind === "boolean") l.value.checked = value;
                    else if (data.kind === "option") l.value.selectedIndex = target.options.indexOf(value);
                    else l.value.value = typeof value === "number" ? +value.toPrecision(t.camera ? 8 : 6) : value;
                }
                const keyed = data.keys.some(k => Math.round(k[0]) === frame);
                l.key.textContent = keyed ? "◆" : "◇";
                l.key.classList.toggle("on", keyed);
                g.globalAlpha = data.muted || t.locked || t.error ? .4 : 1;
                if (graph) {
                    g.fillStyle = "#a4afbe";
                    g.fillText(flag ? "On" : +high.toPrecision(5), 3,10);
                    g.fillText(flag ? "Off" : +low.toPrecision(5), 3,h-3);
                }
                g.beginPath();
                g.strokeStyle = color;
                g.lineWidth = 1.5;
                g.moveTo(0, y(sampleTrack(data, begin)));
                if (graph && this.axis.folds.length) {
                    // Preserve the actual interpolation on both sides of a compressed interval.
                    for (let px = 8; px <= w-8; px++) {
                        const f = this.axis.frame(this.start + (px-8)*this.span/(w-16));
                        g.lineTo(px, y(sampleTrack(data, f)));
                    }
                } else for (let i=0; i<data.keys.length; i++) {
                    const [f,v] = data.keys[i];
                    if (f < begin) continue;
                    if (graph && i && data.interpolation === "hold") g.lineTo(x(f),y(data.keys[i-1][1]));
                    if (graph && i && data.interpolation === "smooth") {
                        const [a,b] = data.keys[i-1];
                        const dx = (x(f)-x(a))/3;
                        if (a < begin) g.moveTo(x(a),y(b));
                        g.bezierCurveTo(x(a)+dx,y(b),x(f)-dx,y(v),x(f),y(v));
                    } else g.lineTo(x(f), y(v));
                    if (f > end) break;
                }
                g.lineTo(w, y(sampleTrack(data, end)));
                g.stroke();
                const dense = t.camera && data.keys.filter(([f]) => f >= begin && f <= end).length * 10 > w;
                for (const [f,v] of data.keys) {
                    if (f < begin || f > end) continue;
                    const current = Math.round(f) === frame;
                    if (dense && !current) {
                        g.fillStyle = color;
                        g.fillRect(Math.round(x(f))-1, Math.round(y(v))-2, 2, 4);
                        continue;
                    }
                    g.save();
                    g.translate(x(f),y(v));
                    g.rotate(Math.PI/4);
                    g.fillStyle = current ? "#fff" : data.kind === "color" ? v : color;
                    g.fillRect(-3.6,-3.6,7.2,7.2);
                    g.restore();
                }
                g.globalAlpha = 1;
            }
            g.fillStyle = "#ff725f";
            g.fillRect(Math.round(x(frame)),0,1,h);
            if (l.ruler) {
                g.beginPath();
                g.moveTo(x(frame)-5,0); g.lineTo(x(frame)+5,0); g.lineTo(x(frame),9);
                g.fill();
            }
        }
    }
}
