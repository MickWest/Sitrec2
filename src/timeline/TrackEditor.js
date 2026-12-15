import {GraphEditor} from "./GraphEditor";
import {button, el} from "./TimelineControls";

let nextWindow = 0;
let front = 1101;

// A detail view on existing tracks, never a second set of keys. The time
// viewport is local, so editing one curve needn't zoom the whole scene.
export class TrackEditor extends GraphEditor {
    constructor(owner, id, color) {
        super(owner.m);
        this.owner = owner;
        this.id = id;
        this.color = color;
        this.dedicated = true;
        this.media = owner.media;
        this.mode = "float";
        this.windowName = "sitrec_curve_" + ++nextWindow;
        this.overlay = true;
        const root = this.root;
        root.classList.add("track-editor");
        root.setAttribute("role", "dialog");
        const offset = owner.editors.size % 6 * 24;
        Object.assign(root.style, {
            width:"min(980px,92vw)", height:"330px", resize:"both",
            left:Math.min(innerWidth * .05 + offset, innerWidth * .08) + "px",
            top:Math.min(54 + offset, Math.max(0, innerHeight - 330)) + "px"
        });
        root.addEventListener("pointerdown", () => this.raise(), true);
        root.addEventListener("keydown", e => {
            if (e.key === "Escape" && !e.defaultPrevented && !this.m.graphDrag && e.target.tagName !== "INPUT") this.close();
        });
        const bar = el(root, "div", "tools");
        this.title = this.dragHandle(bar, "");
        this.navigation(bar);
        this.units = owner.units;
        const actions = el(bar, "div", "panel-actions");
        this.pop = button(actions, "↗ Window", "Open this graph in a separate window", () => this.detach());
        this.back = button(actions, "Float", "Return this graph to the main window", () => this.float());
        this.back.hidden = true;
        button(actions, "×", "Close graph editor", () => this.close());
        this.rows = el(root, "div", "rows");
        this.resize = new ResizeObserver(() => this.draw());
        this.resize.observe(this.rows);
    }

    raise() {
        this.root.style.zIndex = String(++front);
    }

    show(track) {
        this.selected = track;
        if (!this.lines) {
            this.start = this.owner.start;
            this.span = this.owner.span;
            this.axis = this.owner.axis;
        }
        this.rebuild(this.m.tracks(), this.cameras.groups);
        this.draw();
        this.raise();
        this.popup?.focus();
        this.root.focus({preventScroll:true});
    }

    detach() {
        if (!this.openWindow(this.windowName, this.title.textContent, 980, 360, () => this.float())) return;
        this.savedStyle = this.root.style.cssText;
        this.root.style.cssText = "inset:0;width:100%;height:100%";
        this.mode = "window";
        this.pop.hidden = true;
        this.back.hidden = false;
        this.draw();
    }

    float() {
        this.returnHome();
        this.mode = "float";
        this.root.style.cssText = this.savedStyle;
        this.pop.hidden = false;
        this.back.hidden = true;
        this.raise();
        this.draw();
    }

    close() {
        this.owner.editors.delete(this.id);
        this.cancelDrag();
        this.resize.disconnect();
        this.mode = undefined;
        this.returnHome();
        this.root.remove();
    }

    refresh() {
        this.owner.refresh();
    }

    rebuild(parameters, groups) {
        // Undo and camera rebuilds can replace track objects.
        const old = this.selected;
        const group = old.camera && groups.find(g => g.index === old.camera.index);
        const t = this.selected = (old.camera ? group?.tracks : parameters)?.find(
            track => track.target.controller === old.target.controller);
        if (!t) return this.close();
        const pair = group && ["pan","tilt"].includes(t.axis);
        const name = pair ? "Camera " + group.index + " · Pan / Tilt" : t.data.path.split("/").join(" · ");
        this.title.title = this.title.textContent = name;
        this.root.setAttribute("aria-label", name);
        this.rows.replaceChildren();
        this.lines = [];
        this.open.clear();
        const ruler = this.line(null, "ruler");
        ruler.ruler = true;
        this.pickers = new Map();
        if (pair) {
            for (const axis of group.tracks.filter(a => a.axis === "pan" || a.axis === "tilt")) {
                const pick = button(ruler.label, axis.axis === "pan" ? "Pan" : "Tilt", "Select this axis for adding keys", () => this.show(axis));
                pick.style.color = axis.color;
                this.pickers.set(axis, pick);
            }
            const overlay = button(ruler.label, "Both", "Overlay the two axes", () => {
                this.overlay = !this.overlay;
                this.show(this.selected);
            });
            overlay.classList.toggle("on", this.overlay);
            const sync = button(ruler.label, "Sync", "Pair Pan and Tilt key times", () => {
                group.heading.editorView.toggleSyncKeyframes();
                this.refresh();
            });
            sync.disabled = this.m.locked();
            sync.classList.toggle("on", group.sync);
        } else el(ruler.label, "span", "", t.data.keys.length + " keys");
        const snap = el(ruler.label, "label", "check");
        this.snap = el(snap, "input");
        this.snap.type = "checkbox";
        this.snap.checked = this.media.snap;
        this.snap.onchange = () => {
            this.media.magnet.checked = this.media.snap = this.snap.checked;
            this.owner.draw();
        };
        snap.append("Snap");

        const axes = pair && this.overlay ? group.tracks.filter(a => ["pan","tilt"].includes(a.axis)) : [t];
        const first = axes[0];
        const line = this.line(first, "expanded" + (axes.length > 1 ? " dual" : ""), first.color ?? this.color);
        if (t.camera) line.row.classList.add("camera-axis");
        const stack = line.label;
        stack.className = "axis-stack";
        line.axes = axes.map((track, i) => {
            const a = i ? {row:line.row, canvas:line.canvas, pos:line.pos, frameAt:line.frameAt, t:track, color:track.color} : line;
            a.label = el(stack, "div", "label");
            a.label.style.setProperty("--axis-color", a.color);
            this.open.add(track.target.controller);
            this.trackControls(a);
            return a;
        });
    }

    draw() {
        if (this.snap) this.snap.checked = this.media.snap;
        for (const [track, button] of this.pickers ?? []) button.classList.toggle("on", this.selected === track);
        super.draw();
    }
}
