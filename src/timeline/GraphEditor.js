import {el, button, drag} from "./TimelineControls";
import {timeAxis, elapsedTime} from "./TimeAxis";
import {cameraKeyAt} from "./CameraTracks";
import {graphRangeControls, graphScale} from "./GraphRange";
import {dragCurve, segmentAt} from "./GraphGestures";
import {graphValue} from "./GraphMotion";
import {insertKey, sampleTrack} from "./Tracks";
import {style} from "./TimelineStyle";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// A shared frame axis, track controls, canvas and input handling for both
// the full timeline and dedicated editors. The document may change on detach.
export class GraphEditor {
    constructor(model) {
        this.m = model;
        this.cameras = model.cameras;
        this.open = new Set();
        this.fit();
        const root = this.root = el(document.body, "section", "sit-timeline");
        root.dataset.timelineMenu = "";
        // Only the panel's registered surfaces (script ruler, In/Out handles)
        // may receive routed gestures here, even over a higher-z camera.
        root.dataset.interactionNative = "";
        el(root, "style", "", style);
        root.onkeydown = e => {
            if (this.transport?.contains(e.target)) return;
            if (e.key === " " && e.target === root && this.mode !== "window" && !this.script?.active) return;
            e.stopPropagation();
            if (this.m.graphDrag) {
                if (e.key === "Escape") {
                    e.preventDefault();
                    this.cancelDrag();
                }
                return;
            }
            if (e.key === "Escape") this.search?.remove();
            if (["INPUT", "SELECT"].includes(e.target.tagName)) return;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                e.preventDefault();
                if (e.shiftKey) model.undoManager.redo();
                else model.undoManager.undo();
            } else if (this.script?.active) {
                if (e.key === "Escape") this.script.sv.stopAll();
                if (e.key === " " && e.target.tagName !== "BUTTON") {
                    e.preventDefault();
                    this.script.togglePlay();
                }
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    e.preventDefault();
                    this.script.seek(this.script.sv._currentT + (e.key === "ArrowLeft" ? -1 : 1) / 60);
                }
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
        for (const type of ["mousedown", "mouseup", "click", "wheel", "dblclick", "pointerdown", "contextmenu"])
            root.addEventListener(type, e => {
                // The document router owns In/Out drags on the docked slider
                // (both the range input and its canvas) and script gestures.
                if (type === "pointerdown" && this.transport?.contains(e.target)
                    && this.m.slider()?.sliderDiv?.contains(e.target)) return;
                if (e.target === this.script?.canvas && (type === "pointerdown" || type === "wheel")) return;
                e.stopPropagation();
            });
    }

    dragHandle(bar, text) {
        const {root} = this;
        const handle = el(bar, "strong", "", text);
        handle.onpointerdown = e => {
            if (this.mode !== "float") return;
            const x = e.clientX - root.offsetLeft, y = e.clientY - root.offsetTop;
            drag(handle, e, ev => {
                root.style.left = clamp(ev.clientX - x, 0, innerWidth - root.offsetWidth) + "px";
                root.style.top = clamp(ev.clientY - y, 0, innerHeight - 50) + "px";
            });
        };
        return handle;
    }

    navigation(tools) {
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
    }

    openWindow(name, title, width, height, returnTo) {
        const popup = window.open("", name, "popup,width=" + width + ",height=" + height);
        if (!popup) {
            window.alert("Allow popups to open the editor in a separate window.");
            return false;
        }
        this.popup = popup;
        popup.document.title = "Sitrec — " + title;
        popup.document.body.append(this.root);
        const closed = () => { if (this.popup === popup) returnTo(); };
        popup.addEventListener("pagehide", closed);
        this.poll = setInterval(() => { if (popup.closed) closed(); }, 500);
        return true;
    }

    returnHome() {
        const win = this.popup;
        if (!win) return;
        this.cancelDrag();
        clearInterval(this.poll);
        this.popup = null;
        document.body.append(this.root);
        if (!win.closed) win.close();
    }

    // Removing a captured canvas from a window can drop lostpointercapture.
    // Finish the cancellation while its track is still bound.
    cancelDrag() {
        const canvas = this.m.graphDrag?.canvas;
        if (!canvas || !this.root.contains(canvas)) return;
        canvas.onpointercancel?.();
        canvas.onlostpointercapture?.();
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

    deleteKey(t, f) {
        if (!t || t.error || t.locked || t.data.keys.length === 1 || this.m.locked()) return;
        if (t.camera) {
            const key = t.data.keys.find(k => k[0] === f) ?? cameraKeyAt(t, Math.round(f));
            if (key && this.cameras.edit(t, key[0], null)) this.refresh();
            return;
        }
        const keys = t.data.keys.filter(([x]) => x !== f);
        if (keys.length !== t.data.keys.length) this.m.update(t, {keys});
    }

    setKey(t, f, value) {
        if (this.m.locked() || t.error || t.locked) return;
        if (t.camera) {
            const old = cameraKeyAt(t, f)?.[0];
            this.cameras.edit(t, old, old ?? f, value);
            this.refresh();
        } else this.m.update(t, {keys:insertKey(t.data.keys, f, value)});
    }

    line(t, state, color) {
        const row = el(this.rows, "div", "row " + state);
        const label = el(row, "div", "label");
        const canvas = el(row, "canvas");
        const l = {row, label, canvas, t, color};
        this.lines.push(l);
        this.interactions(l);
        return l;
    }

    trackControls(l) {
        const {label, t} = l;
        const c = t.target.controller;
        const expanded = this.open.has(c);
        label.onpointerdown = () => { this.selected = t; this.draw(); };
        const toggle = el(label, "label", "enable-column");
        const enabled = el(toggle, "input", "track-enable");
        enabled.type = "checkbox";
        enabled.checked = !t.data.muted && !t.locked && !t.error;
        enabled.disabled = !!t.error || this.m.locked();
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
            if (this.dedicated) return;
            if (expanded) this.open.delete(c);
            this.select(t, !expanded);
        };
        if (!this.dedicated) button(label, expanded ? "▾" : "▸", "Toggle graph", expand).setAttribute("aria-expanded", String(expanded));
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
        field.disabled = t.locked || !!t.error || this.m.locked();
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
        const small = expanded ? el(label, "div", "small") : label;
        if (expanded && t.camera) el(small, "span", "key-count", t.data.keys.length + " keys · Linear");
        if (!this.dedicated) {
            const edit = button(small, "Editor", "Open dedicated graph editor", () => this.showTrack(t, l.color));
            edit.className = "open-editor";
            edit.setAttribute("aria-label", "Editor for " + t.data.path);
        }
        if (!expanded) return;
        if (t.camera) {
            const paired = t.camera.sync && ["pan","tilt"].includes(t.axis);
            button(small, paired ? "Clear pair" : "Clear", paired ? "Clear Pan and Tilt keys" : "Clear offsets on this axis", () => {
                this.cameras.clear(t);
                this.refresh();
            }).disabled = field.disabled || !t.data.keys.length;
        } else {
            if (["number","color"].includes(t.data.kind)) {
                const mode = el(small, "select");
                for (const s of ["linear","smooth","hold"]) el(mode, "option", "", s);
                mode.value = t.data.interpolation;
                mode.disabled = field.disabled;
                mode.onchange = () => this.m.update(t, {interpolation:mode.value});
            }
            button(small, "Remove", "Remove track and restore original value", () => this.m.remove(t)).disabled = this.m.locked();
        }
        for (const dir of [-1, 1]) {
            button(small, dir < 0 ? "◀" : "▶", dir < 0 ? "Previous key" : "Next key", () => {
                this.selected = t;
                this.jump(dir);
            });
        }
        if (t.data.kind === "number") l.updateRange = graphRangeControls(this, l);
    }

    interactions(l) {
        const {canvas, t} = l;
        l.frameAt = e => this.axis.frame(this.start + (e.offsetX-8)*this.span/(canvas.clientWidth-16));
        l.pos = e => Math.round(l.frameAt(e));
        const pos = e => clamp(l.pos(e), 0, this.m.frames()-1);
        // In a two-axis view both paths can be edited directly. Keys take
        // priority over lines, then prefer the selected axis for ties.
        const pick = (e, segments = true) => {
            if (!t) return {};
            const axes = l.axes ?? [l];
            const active = axes.find(a => a.t === this.selected) ?? l;
            let hit, distance = 8;
            for (const a of axes) {
                for (const k of a.t.data.keys) {
                    const dx = a.x(k[0]) - e.offsetX;
                    if (Math.abs(dx) > distance) continue;
                    const d = Math.hypot(dx, a.y(k[1]) - e.offsetY);
                    if (d < distance || (d === distance && a === active)) {
                        hit = {line:a, key:k};
                        distance = d;
                    }
                }
            }
            if (hit) return hit;
            if (segments) {
                for (const a of axes) {
                    const point = segmentAt(a, e);
                    if (!point) continue;
                    const d = Math.abs(a.y(sampleTrack(a.t.data, l.frameAt(e))) - e.offsetY);
                    if (d < distance || (d === distance && a === active)) {
                        hit = {line:a, segment:point};
                        distance = d;
                    }
                }
            }
            return hit ?? {line:active};
        };
        canvas.title = t ? "Double-click or Ctrl/Cmd-click to add • Drag a key or segment • Shift locks one axis • Right-click a key to delete • Wheel to zoom • Shift-wheel to pan" : "Drag to scrub";
        if (t) canvas.addEventListener("pointermove", e => {
            if (e.buttons) return;
            const {key, segment, line} = pick(e);
            canvas.style.cursor = (key || segment) && !this.m.locked() && !line.t.locked && !line.t.error ? "grab" : "crosshair";
        });
        canvas.onwheel = e => {
            e.preventDefault();
            if (this.m.graphDrag) return;
            if (e.shiftKey || Math.abs(e.deltaX)>Math.abs(e.deltaY)) {
                this.start = clamp(this.start+(e.deltaX||e.deltaY)*this.span/canvas.clientWidth,0,this.axis.length-this.span);
                this.draw();
            } else this.zoom(e.deltaY>0 ? 1.2 : 1/1.2, pos(e));
        };
        canvas.oncontextmenu = e => {
            e.preventDefault();
            const {key, line} = pick(e, false);
            if (key) this.deleteKey(line.t, key[0]);
            else if (!t) {
                const marker = this.m.markers().find(f => Math.abs(l.x(f) - e.offsetX) <= 4);
                this.m.slider()?.timelineMenu(e, marker ?? pos(e));
            }
        };
        canvas.ondblclick = e => {
            if (!t || this.m.locked()) return;
            const {line, key} = pick(e);
            if (key || line.t.locked || line.t.error) return;
            const f = pos(e);
            this.selected = line.t;
            this.seek(f);
            this.setKey(line.t, f, line.toValue(e, sampleTrack(line.t.data, f)));
        };
        canvas.onpointerdown = e => {
            if (e.button !== 0 || this.m.locked() || this.m.graphDrag) return;
            this.root.focus({preventScroll:true});
            const {line, key, segment} = pick(e);
            if (t) {
                this.selected = line.t;
                if (!key && (e.ctrlKey || e.metaKey)) return canvas.ondblclick(e);
                if ((key || segment) && !line.t.locked && !line.t.error)
                    return dragCurve(this, line, e, pos, key ?? segment, !key);
            }
            const slider = this.m.slider();
            if (slider) slider.scrubbing = true;
            const mark = this.m.markers().find(f => Math.abs(l.x(f)-e.offsetX) <= 5);
            this.seek(mark ?? pos(e));
            drag(canvas, e, ev => this.seek(pos(ev)), () => slider?.endScrub?.());
        };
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
            const {canvas, t} = l;
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (w <= 16 || !h) continue;
            const cw = Math.round(w*dpr), ch = Math.round(h*dpr);
            if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
            const g = canvas.getContext("2d");
            g.setTransform(dpr,0,0,dpr,0,0);
            g.clearRect(0,0,w,h);
            const x = l.x = f => 8+(this.axis.display(f)-this.start)*(w-16)/this.span;
            this.drawGrid(l, g, w, h, begin, end);
            if (!t) this.drawOther?.(l, g, w, h, frame);
            else {
                const axes = l.axes ?? [l];
                for (const [i, a] of axes.entries()) {
                    a.x = x;
                    this.drawCurve(a, g, w, h, frame, begin, end, i === 1, axes.length > 1);
                }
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

    drawCurve(l, g, w, h, frame, begin, end, right, dual) {
        const {t, x, color} = l;
        const doc = l.canvas.ownerDocument;
        const {data, target} = t;
        const flag = data.kind === "boolean";
        const graph = this.open.has(target.controller) && (data.kind === "number" || flag);
        if (this.m.graphDrag !== l) l.scale = graph && !flag ? graphScale(t, begin, end) : [0,1];
        const [low, high] = l.scale;
        const y = l.y = v => graph ? 10+(high-v)/(high-low)*(h-20) : h/2;
        l.toValue = (e, fallback) => {
            if (!graph) return fallback;
            if (flag) return e.offsetY < h/2;
            const v = clamp(high - (e.offsetY-10)/(h-20)*(high-low), low, high);
            return graphValue(t, v);
        };
        l.label.classList.toggle("active-axis", t === this.selected);
        if (!dual) l.row.classList.toggle("selected", t === this.selected);
        const value = sampleTrack(data, frame);
        l.updateRange?.(low, high, value);
        if (doc.activeElement !== l.value) {
            if (data.kind === "boolean") l.value.checked = value;
            else if (data.kind === "option") l.value.selectedIndex = target.options.indexOf(value);
            else l.value.value = typeof value === "number" ? +value.toPrecision(t.camera ? 8 : 6) : value;
        }
        const keyed = data.keys.some(k => Math.round(k[0]) === frame);
        l.key.textContent = keyed ? "◆" : "◇";
        l.key.classList.toggle("on", keyed);
        if (graph) {
            g.save();
            g.textAlign = right ? "right" : "left";
            const left = right ? w - 4 : 4;
            const ink = dual ? color : "#a4afbe";
            if (t.graphRange) {
                g.fillStyle = "#455364";
                g.fillRect(0, Math.floor(h / 2), w, 1);
                g.fillStyle = ink;
                g.fillText(+t.graphRange.center.toPrecision(8) + (t.camera ? "°" : ""), left, h / 2 - 3);
            }
            const digits = t.graphRange ? 8 : 5;
            g.fillStyle = ink;
            g.fillText(flag ? "On" : +high.toPrecision(digits), left, 10);
            g.fillText(flag ? "Off" : +low.toPrecision(digits), left, h-3);
            g.restore();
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
        const dense = data.keys.filter(([f]) => f >= begin && f <= end).length * 10 > w;
        for (const [i, [f,v]] of data.keys.entries()) {
            if (f < begin || f > end) continue;
            const current = Math.round(f) === frame;
            if (dense && !current) {
                g.fillStyle = color;
                g.fillRect(Math.round(x(f))-1, Math.round(y(v))-2, 2, 4);
                continue;
            }
            if (!graph && this.open.has(target.controller)) {
                // Labels are the value axis for text, choices and colors.
                const space = Math.min(w, x(data.keys[i+1]?.[0] ?? end)) - x(f) - 8;
                if (space > 22) {
                    g.fillStyle = current ? "#fff" : color;
                    g.fillText(String(v).slice(0, 80), x(f), y(v) - 10, space);
                }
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
}
