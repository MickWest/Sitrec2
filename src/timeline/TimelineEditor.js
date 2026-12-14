import {insertKey, sampleTrack} from "./Tracks";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colors = ["#56c6fa", "#f4bd61", "#95da99", "#c6a4ff", "#f49798"];
const style = `
.sit-timeline{position:fixed;display:flex;flex-direction:column;color:#e2e6ee;background:#171a20;
  font:12px system-ui,sans-serif;z-index:1100;box-sizing:border-box;border:1px solid #424853;
  --label:clamp(266px,24vw,360px);user-select:none;overflow:hidden;min-height:125px}
.sit-timeline *{box-sizing:border-box}
.sit-timeline :is(button,input,select){font:inherit;color:inherit;background:#303641;border:1px solid transparent;
  padding:3px 6px;border-radius:4px;min-height:23px}
.sit-timeline button{cursor:pointer;white-space:nowrap}
.sit-timeline button:hover,.sit-timeline button:focus-visible{background:#455364;color:white}
.sit-timeline :is(input,select){min-width:0;background:#14171c;border-color:#414855}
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
`;

function el(parent, tag, cls, text) {
    const item = parent.ownerDocument.createElement(tag);
    if (cls) item.className = cls;
    if (text !== undefined) item.textContent = text;
    parent.append(item);
    return item;
}

function button(parent, text, title, click) {
    const b = el(parent, "button", "", text);
    b.title = title;
    b.onclick = click;
    return b;
}

function drag(element, event, move, end = () => {}) {
    element.setPointerCapture(event.pointerId);
    element.onpointermove = move;
    element.onlostpointercapture = () => {
        element.onpointermove = element.onlostpointercapture = null;
        end();
    };
}

function scaleFor(t) {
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
        if (model.tracks().length) this.open.add(model.tracks()[0].target.controller);
        this.height = 310;
        this.fit();
        this.content = document.getElementById("Content");
        const root = this.root = el(document.body, "section", "sit-timeline");
        root.dataset.timelineMenu = "";
        el(root, "style", "", style);
        this.grip = el(root, "div", "grip");
        this.grip.onpointerdown = e => {
            const height = root.offsetHeight;
            drag(this.grip, e, ev => {
                this.height = clamp(height + e.clientY - ev.clientY, 130, innerHeight * .75);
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
        el(tools, "span").style.flex = "1";
        this.dock = button(tools, "Dock", "Dock at bottom", () => this.show("dock"));
        this.float = button(tools, "Float", "Drag by the Timeline title", () => this.show("float"));
        this.pop = button(tools, "↗ Window", "Open a separate window", () => this.show("window"));
        button(tools, "×", "Close editor, keep animation running", () => this.hide());
        this.rows = el(root, "div", "rows");
        this.resize = new ResizeObserver(() => this.draw());
        this.resize.observe(this.rows);
        this.contentResize = new ResizeObserver(() => { if (this.mode === "dock") this.layout(); });
        this.contentResize.observe(this.content);
        this.onResize = () => this.layout();
        window.addEventListener("resize", this.onResize);
        this.onExit = () => this.popup?.close();
        window.addEventListener("pagehide", this.onExit);
        root.onkeydown = e => {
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
        if (mode === "window" && !this.popup) {
            const popup = window.open("", "sitrec_parameter_timeline", "popup,width=1040,height=360");
            if (!popup) { this.show("float"); window.alert("Allow popups to open the timeline in a separate window."); return; }
            this.popup = popup;
            popup.document.title = "Sitrec — Animation Timeline";
            popup.document.body.append(this.root);
            popup.addEventListener("pagehide", () => { if (this.popup === popup) this.show("dock"); });
            this.poll = setInterval(() => { if (popup.closed) this.show("dock"); }, 500);
        } else if (mode !== "window") this.returnHome();
        this.mode = mode;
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
            Object.assign(this.root.style, {left:r.left+"px", width:r.width+"px", top:r.bottom+"px", height:h+"px"});
        } else if (this.mode === "float") this.root.style.height = h + "px";
        else if (this.mode === "window") Object.assign(this.root.style, {inset:"0"});
        if (this.lastDockHeight !== (docked ? h : 0)) {
            this.lastDockHeight = docked ? h : 0;
            window.dispatchEvent(new Event("resize"));
        }
    }

    hide() {
        this.returnHome();
        this.search?.remove();
        this.mode = undefined;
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

    fit() { this.start = 0; this.span = Math.max(1, this.m.frames() - 1); }
    zoom(factor, pivot = this.m.frame()) {
        const max = Math.max(1, this.m.frames()-1);
        const span = clamp(this.span * factor, Math.min(8,max), max);
        this.start = clamp(pivot - (pivot-this.start)*span/this.span, 0, max-span);
        this.span = span;
        this.draw();
    }
    seek(f) { this.m.seek(clamp(Math.round(f), 0, this.m.frames()-1)); }
    jump(dir) {
        const keys = this.selected?.data.keys;
        if (!keys) return;
        const k = (dir > 0 ? keys : keys.slice().reverse()).find(([f]) => (f-this.m.frame())*dir > 0);
        if (k) { this.start = clamp(k[0]-this.span/2, 0, this.m.frames()-1-this.span); this.seek(k[0]); }
    }

    select(t, expand = false) {
        this.selected = t;
        if (expand) this.open.add(t.target.controller);
        this.refresh();
        this.lines.find(l => l.t === t)?.row.scrollIntoView({block:"nearest"});
    }

    deleteKey(t, f) {
        if (!t || t.locked || t.data.keys.length === 1) return;
        const keys = t.data.keys.filter(([x]) => x !== f);
        if (keys.length !== t.data.keys.length) this.m.update(t, {keys});
    }

    refresh() {
        const tracks = this.m.tracks();
        if (!tracks.includes(this.selected)) this.selected = tracks[0];
        const scroll = this.rows.scrollTop;
        this.rows.replaceChildren();
        this.lines = [];
        const line = (t, state, color) => {
            const row = el(this.rows, "div", "row " + state);
            const label = el(row, "div", "label");
            const canvas = el(row, "canvas");
            const l = {row, label, canvas, t, color};
            this.lines.push(l);
            this.interactions(l);
            return l;
        };
        const ruler = line(null, "ruler");
        el(ruler.label, "span", "enable-column", "Enable");
        el(ruler.label, "span", "name", "Parameter  /  Value");
        if (!tracks.length) el(this.rows, "div", "hint", "Right-click a slider or checkbox to add a parameter. Double-click a graph to add a key. Drag to edit, right-click to delete.");
        tracks.forEach((t,i) => {
            const c = t.target.controller;
            const expanded = this.open.has(c);
            const l = line(t, expanded ? "expanded" : "collapsed", colors[i%colors.length]);
            const {label} = l;
            const toggle = el(label, "label", "enable-column");
            const enabled = el(toggle, "input", "track-enable");
            enabled.type = "checkbox";
            enabled.checked = !t.data.muted && !t.locked && !t.error;
            enabled.disabled = !!t.error;
            enabled.setAttribute("aria-label", "Enable " + t.data.path);
            toggle.title = t.error ?? (t.locked ? "Allow this saved track to change the menu" :
                enabled.checked ? "Disable animation and restore the original value" : "Enable animation at the current frame");
            enabled.onchange = () => this.m.update(t, {muted: !enabled.checked, unlock: enabled.checked});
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
            if (expanded) el(name, "div", "path", t.error ?? (parts.join(" / ") || t.data.menu));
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
            field.disabled = t.locked || !!t.error;
            field.title = "Set a key at the playhead";
            const key = value => this.m.update(t, {keys:insertKey(t.data.keys, this.m.frame(), value)});
            field.onchange = () => {
                if (field.type === "number" && (!Number.isFinite(field.valueAsNumber) || field.validity.rangeOverflow || field.validity.rangeUnderflow)) {
                    this.refresh(); return;
                }
                key(t.data.kind === "option" ? t.target.options[field.selectedIndex] :
                    field.type === "checkbox" ? field.checked : field.type === "number" ? +field.value : field.value);
            };
            l.key = button(label, "◇", "Add or delete key at playhead", () => {
                const f = this.m.frame();
                if (t.data.keys.some(k => k[0] === f)) this.deleteKey(t, f);
                else key(sampleTrack(t.data, f));
            });
            l.key.disabled = field.disabled;
            if (expanded) {
                const small = el(label, "div", "small");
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
        this.draw();
    }

    interactions(l) {
        const {canvas, t} = l;
        const pos = e => clamp(Math.round(this.start + (e.offsetX-8)*this.span/(canvas.clientWidth-16)), 0, this.m.frames()-1);
        const hit = e => t?.data.keys.find(([f,v]) => Math.abs(l.x(f)-e.offsetX)<7 && Math.abs(l.y(v)-e.offsetY)<8);
        canvas.title = t ? "Double-click to add • Drag key to move • Right-click to delete • Wheel to zoom • Shift-wheel to pan" : "Drag to scrub";
        canvas.onwheel = e => {
            e.preventDefault();
            if (e.shiftKey || Math.abs(e.deltaX)>Math.abs(e.deltaY)) {
                this.start = clamp(this.start+(e.deltaX||e.deltaY)*this.span/canvas.clientWidth,0,this.m.frames()-1-this.span);
                this.draw();
            } else this.zoom(e.deltaY>0 ? 1.2 : 1/1.2, pos(e));
        };
        canvas.oncontextmenu = e => {
            e.preventDefault();
            const k = hit(e);
            if (k) this.deleteKey(t, k[0]);
        };
        canvas.ondblclick = e => {
            if (!t || hit(e) || t.locked || t.error) return;
            const f = pos(e);
            this.seek(f);
            this.m.update(t, {keys:insertKey(t.data.keys, f, l.toValue(e, sampleTrack(t.data, f)))});
        };
        canvas.onpointerdown = e => {
            if (e.button !== 0) return;
            this.root.focus({preventScroll:true});
            if (t) this.selected = t;
            const key = hit(e);
            if (!key || t.locked || t.error) {
                this.seek(pos(e));
                drag(canvas, e, ev => this.seek(pos(ev)));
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
        if (this.m.frame() !== this.lastFrame) this.draw();
    }

    draw() {
        if (!this.mode || !this.lines) return;
        const frame = this.lastFrame = this.m.frame();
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
            const x = l.x = f => 8+(f-this.start)*(w-16)/this.span;
            const raw = this.span*70/w;
            const unit = 10**Math.floor(Math.log10(raw));
            const step = Math.max(1,([1,2,5,10].find(n => n*unit >= raw) ?? 10)*unit);
            const end = this.start+this.span;
            for (let f = Math.ceil(this.start/step)*step; f<=end; f+=step) {
                g.fillStyle = "#303640";
                g.fillRect(Math.round(x(f)),0,1,h);
                if (!t) { g.fillStyle = "#abb7c6"; g.fillText(f, x(f)+3,17); }
            }
            if (t) {
                const {data, target} = t;
                const flag = data.kind === "boolean";
                const graph = this.open.has(target.controller) && (data.kind === "number" || flag);
                const [low, high] = graph && !flag ? scaleFor(t) : [0,1];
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
                    else l.value.value = typeof value === "number" ? +value.toPrecision(6) : value;
                }
                const keyed = data.keys.some(k => k[0] === frame);
                l.key.textContent = keyed ? "◆" : "◇";
                l.key.classList.toggle("on", keyed);
                g.globalAlpha = data.muted || t.locked || t.error ? .4 : 1;
                if (graph) {
                    g.fillStyle = "#a4afbe";
                    g.fillText(flag ? "On" : high, 3,10);
                    g.fillText(flag ? "Off" : low, 3,h-3);
                }
                g.beginPath();
                g.strokeStyle = color;
                g.lineWidth = 1.5;
                g.moveTo(0, y(sampleTrack(data, this.start)));
                for (let i=0; i<data.keys.length; i++) {
                    const [f,v] = data.keys[i];
                    if (f < this.start) continue;
                    if (graph && i && data.interpolation === "hold") g.lineTo(x(f),y(data.keys[i-1][1]));
                    if (graph && i && data.interpolation === "smooth") {
                        const [a,b] = data.keys[i-1];
                        const dx = (x(f)-x(a))/3;
                        if (a < this.start) g.moveTo(x(a),y(b));
                        g.bezierCurveTo(x(a)+dx,y(b),x(f)-dx,y(v),x(f),y(v));
                    } else g.lineTo(x(f), y(v));
                    if (f > end) break;
                }
                g.lineTo(w, y(sampleTrack(data, end)));
                g.stroke();
                for (const [f,v] of data.keys) {
                    if (f < this.start || f > end) continue;
                    g.save();
                    g.translate(x(f),y(v));
                    g.rotate(Math.PI/4);
                    g.fillStyle = f === frame ? "#fff" : data.kind === "color" ? v : color;
                    g.fillRect(-3.6,-3.6,7.2,7.2);
                    g.restore();
                }
                g.globalAlpha = 1;
            }
            g.fillStyle = "#ff725f";
            g.fillRect(Math.round(x(frame)),0,1,h);
            if (!t) {
                g.beginPath();
                g.moveTo(x(frame)-5,0); g.lineTo(x(frame)+5,0); g.lineTo(x(frame),9);
                g.fill();
            }
        }
    }
}
