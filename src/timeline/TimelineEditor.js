import {el, button, drag} from "./TimelineControls";
import {MediaRows} from "./MediaRows";
import {EventRows} from "./EventRows";
import {ScriptPanel} from "./ScriptPanel";
import {KeyframeRegistry} from "../CKeyframeRegistry";
import {GraphEditor} from "./GraphEditor";
import {TrackEditor} from "./TrackEditor";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colors = ["#56c6fa", "#f4bd61", "#95da99", "#c6a4ff", "#f49798"];

export class TimelineEditor extends GraphEditor {
    constructor(model) {
        super(model);
        const root = this.root;
        this.editors = new Map();
        this.openCameras = new Set();
        this.cameras.sync(model.frames());
        if (model.tracks().length) this.open.add(model.tracks()[0].target.controller);
        this.height = Math.min(420, (model.tracks().length ? 310 : 198) + this.cameras.groups.length * 27);
        this.content = document.getElementById("Content");
        this.grip = el(root, "div", "grip");
        this.grip.ondblclick = () => this.hide();
        this.grip.title = "Drag to resize · Double-click to collapse";
        this.grip.onpointerdown = e => {
            // The dock includes extra footer space below the resizable area.
            const height = this.mode === "dock" ? this.lastDockHeight : root.offsetHeight;
            const panel = this.resizeTarget;
            drag(this.grip, e, ev => {
                panel.height = clamp(height + e.clientY - ev.clientY, 135, innerHeight * .75);
                this.layout();
            });
        };
        const bar = el(root, "div", "tools");
        const handle = this.dragHandle(bar, "Timeline");
        this.handle = handle;
        const tools = el(bar, "div", "scene-tools");
        button(tools, "+ Media", "Import video or still image", model.importMedia);
        this.syncMISB = button(tools, "Sync MISB…", "Align recordings by UTC and add matching Look views", model.syncMISB);
        this.syncMISB.hidden = !model.misbCount?.();
        button(tools, "+ Parameter", "Add a menu control (or Alt-click its label)", () => this.picker());
        this.events = new EventRows(this, tools);
        this.navigation(tools);
        this.media = new MediaRows(this, tools);
        this.units = el(tools, "select");
        this.units.title = "Ruler units";
        for (const unit of ["Frames", "Elapsed", "UTC", "Local"]) {
            el(this.units, "option", "", unit === "Local" ? "Selected Zone" : unit).value = unit;
        }
        this.units.onchange = () => this.draw();
        this.script = new ScriptPanel(this, bar, el(bar, "div", "script-tools"));
        bar.insertBefore(this.script.switcher, tools);
        el(bar, "span").style.flex = "1";
        this.dock = button(bar, "Dock", "Dock at bottom", () => this.show("dock"));
        this.float = button(bar, "Float", "Drag by the Timeline title", () => this.show("float"));
        this.pop = button(bar, "↗ Window", "Open a separate window", () => this.show("window"));
        button(bar, "×", "Collapse to the playback bar", () => this.hide());
        this.transport = el(root, "div", "transport");
        this.transport.hidden = true;
        this.rows = el(root, "div", "rows");
        this.media.panel = el(root, "div", "inspector");
        this.resize = new ResizeObserver(() => { this.alignTransport(); this.draw(); });
        this.resize.observe(this.rows);
        this.resize.observe(this.script.body);
        this.contentResize = new ResizeObserver(() => { if (this.mode === "dock") this.layout(); });
        this.contentResize.observe(this.content);
        this.onResize = () => this.layout();
        window.addEventListener("resize", this.onResize);
        this.onExit = () => {
            this.popup?.close();
            for (const panel of this.editors.values()) panel.close();
        };
        window.addEventListener("pagehide", this.onExit);
    }

    showTrack(t, color) {
        const id = t.camera && ["pan", "tilt"].includes(t.axis) ? "panTilt:" + t.camera.index : t.target.controller;
        let panel = this.editors.get(id);
        if (!panel) {
            panel = new TrackEditor(this, id, color);
            this.editors.set(id, panel);
        }
        panel.show(t);
    }

    show(mode = this.mode ?? "dock") {
        if (!["dock", "float", "window"].includes(mode)) throw new Error("Use dock, float or window");
        if (mode !== "dock") this.parkTransport();
        if (mode === "window" && !this.popup) {
            const height = clamp(this.rows.scrollHeight + 96, 360, 850);
            if (!this.openWindow("sitrec_parameter_timeline", "Animation Timeline", 1040, height, () => this.show("dock")))
                return this.show("float");
        } else if (mode !== "window") this.returnHome();
        this.mode = mode;
        this.script.connect();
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

    get resizeTarget() {
        // Both tabs reserve the same space below the scene when docked.
        return this.mode === "float" && this.script.active ? this.script : this;
    }

    layout() {
        const docked = this.mode === "dock";
        // Leave enough of the scene to see the effect of edits on short screens.
        const compact = docked && window.matchMedia?.("(pointer: coarse)").matches;
        const h = Math.min(this.resizeTarget.height, compact
            ? Math.max(135, innerHeight - 200) : innerHeight * .75);
        this.content.style.setProperty("--timeline-height", docked ? h + "px" : "0px");
        if (docked) {
            const r = this.content.getBoundingClientRect();
            // The script editor reserves a left margin above the timeline only.
            const inset = Math.round(parseFloat(getComputedStyle(this.content).marginLeft)) || 0;
            // Preserve the filename and attribution line below the inspector.
            const extra = Math.max(0, (this.footer?.offsetHeight ?? 0) - 8);
            Object.assign(this.root.style, {left:(r.left-inset)+"px", width:(r.width+inset)+"px", top:r.bottom+"px", height:(h + extra)+"px"});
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
                slider.frameDisplayBox.el.style.bottom = "calc(var(--playback-height, 20px) + 25px)";
                slider.needsCanvasRedraw = true;
            }
            this.transport.hidden = true;
        }
    }

    alignTransport() {
        if (this.transport.hidden || this.script.active) return;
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
        this.cancelDrag();
        KeyframeRegistry.unregister("timeline:camera");
        this.parkTransport();
        this.script.disconnect();
        this.returnHome();
        this.search?.remove();
        this.mode = undefined;
        this.syncTransport();
        this.root.style.display = "none";
        this.layout();
    }

    dispose() {
        for (const panel of this.editors.values()) panel.close();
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

    select(t, expand = false) {
        this.script.close();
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

    refresh(keepMedia = false) {
        this.cameras.sync(this.m.frames());
        const parameters = this.m.tracks();
        const groups = this.cameras.groups;
        for (const panel of this.editors.values()) panel.rebuild(parameters, groups);
        const tracks = groups.flatMap(g => this.openCameras.has(g.index) ? [g, ...g.tracks] : [g]).concat(parameters);
        if (!tracks.includes(this.selected)) this.selected =
            parameters.find(t => t.target.controller === this.selected?.target?.controller) ?? parameters[0];
        const scroll = this.rows.scrollTop;
        // Leave the ruler and clip canvases attached when selecting a
        // recording, so pointer capture and double-click still work.
        if (keepMedia) {
            for (const l of this.lines) if (l.t || l.group || l.event) l.row.remove();
            this.lines = this.lines.filter(l => l.media || l.ruler);
        } else {
            this.rows.replaceChildren();
            this.lines = [];
        }
        const line = this.line.bind(this);
        const ruler = keepMedia ? this.lines[0] : line(null, "ruler");
        ruler.ruler = true;
        if (keepMedia) ruler.label.replaceChildren();
        else this.media.build(line);
        this.events.build(line);
        if (parameters.length || this.openCameras.size) el(ruler.label, "span", "enable-column", "Enable");
        else if (this.media.rows.length) el(ruler.label, "span", "enable-column", "Show");
        el(ruler.label, "span", "name", [this.media.rows.length && "Media", groups.length && "Camera", parameters.length && "Parameter"].filter(Boolean).join("  /  "));
        if (!tracks.length && !this.media.rows.length && !this.events.lines.length) el(this.rows, "div", "hint", "Right-click a slider or checkbox to add a parameter. Double-click a graph to add a key. Drag to edit, right-click to delete.");
        tracks.forEach((t,i) => {
            if (t.tracks) {
                this.cameraHeader(t, line);
                return;
            }
            const c = t.target.controller;
            const expanded = this.open.has(c);
            const l = line(t, expanded ? "expanded" : "collapsed", t.color ?? colors[i%colors.length]);
            if (t.camera) l.row.classList.add("camera-axis");
            this.trackControls(l);
        });
        this.rows.scrollTop = scroll;
        this.alignTransport();
        this.draw();
    }

    tick() {
        if ((!this.mode && !this.editors.size) || this.m.graphDrag || this.media.dragging) return;
        const active = this.mode && !this.script.active;
        this.syncMISB.hidden = !this.m.misbCount?.();
        const changed = active && this.events.sync();
        if (changed === "layout" || (active && this.media.changed()) || this.cameras.sync(this.m.frames())) this.refresh();
        else if (changed || this.m.frame() !== this.lastFrame) this.draw();
    }

    draw() {
        this.lastFrame = this.m.frame();
        for (const panel of this.editors.values()) panel.draw();
        if (!this.mode) return;
        if (this.script.active) return this.script.draw();
        super.draw();
    }

    drawOther(l, g, w, h, frame) {
        const {x} = l;
        const begin = this.axis.frame(this.start), end = this.axis.frame(this.start + this.span);
        if (l.event) this.events.draw(l, g, w, h, frame);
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
    }
}
