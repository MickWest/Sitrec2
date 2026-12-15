import {KeyframeRegistry} from "../CKeyframeRegistry";
import {TimelineMarkers, nextStop, prevStop, timelineStops} from "../TimelineMarkers";
import {editTimelineMarkers, markerDisplayName} from "../TimelineMenu";
import {button, drag, el} from "./TimelineControls";
import {drawCoverage, pointStates} from "./Coverage";

function near(line, px) {
    let hit, best = 7;
    for (const frame of line.event.frames) {
        const distance = Math.abs(line.x(frame) - px);
        if (distance < best) { best = distance; hit = frame; }
    }
    return hit;
}

function coverageLabel(row, frame) {
    const run = row.runs.find(r => r.start <= frame && frame < r.end);
    const group = row.groups?.find(g => g.start <= frame && frame < g.end);
    if (row.groups) return (run ? "Cached" : "Uncached") + (group ? " · Group " + group.status : "");
    if (row.name === "Point Track") return pointStates[run?.value ?? 0];
    if (row.name === "OSD data") return run ? "Keyframe" : "No key";
    return run ? "Complete" : "No data";
}

// References the existing stores. Tool-produced keys are stops, not a
// second editable copy of the data owned by the tool.
export class EventRows {
    constructor(editor, tools) {
        this.editor = editor;
        this.m = editor.m;
        this.coverageRows = new WeakMap();
        this.add = button(tools, "+ Marker", "Mark the current frame or edit its label", () => this.mark(this.m.frame()));
    }

    mark(frame) {
        if (this.m.locked()) return;
        this.editor.reveal(frame);
        if (!TimelineMarkers.get(frame)) {
            editTimelineMarkers("Add marker", () => TimelineMarkers.add(frame));
            this.editor.refresh();
        }
        this.field?.scrollIntoView({block: "nearest"});
        this.field?.focus({preventScroll:true});
        this.field?.select();
    }

    sources() {
        const rows = [];
        const last = this.m.frames() - 1;
        const frames = timelineStops([this.m.markers()], last);
        if (frames.length) rows.push({id: "marks", name: "Markers", frames, marker: true});
        for (const src of KeyframeRegistry.sources("timeline:camera")) {
            const keys = timelineStops([src.frames], last);
            if (keys.length) rows.push({id: "tool:" + src.id, name: src.name, frames: keys});
        }
        for (const row of this.m.slider()?.coverage?.values() ?? []) {
            // Coverage snapshots are immutable. Do not enumerate a long
            // analysis again on every frame of a scrub.
            if (!this.coverageRows.has(row)) this.coverageRows.set(row, {
                ...row, id: "status:" + row.name, frames: row.runs.map(r => r.start)
            });
            rows.push(this.coverageRows.get(row));
        }
        return rows;
    }

    // Replace a canvas only when a row appears or disappears. Updating
    // progress must not interrupt a drag or discard a focused label input.
    sync() {
        const rows = this.sources();
        if (rows.length !== this.lines.length || rows.some((r, i) => r.id !== this.lines[i].event.id)) return "layout";
        let changed = false;
        rows.forEach((row, i) => {
            const line = this.lines[i], old = line.event;
            if (old === row || (!row.runs && old.name === row.name && old.frames.length === row.frames.length &&
                row.frames.every((f, index) => f === old.frames[index]))) return;
            line.event = row;
            changed = true;
        });
        return changed;
    }

    build(line) {
        this.lines = [];
        this.field = null;
        this.add.disabled = this.m.locked();
        for (const row of this.sources()) {
            const l = line(null, "events " + (row.marker ? "markers" : row.runs ? "coverage" : "tool-keys"));
            this.lines.push(l);
            l.event = row;
            const {label, canvas} = l;
            l.name = el(label, "span", "event-name", row.name);
            if (row.marker) this.markerControls(l);
            else l.info = el(label, "span", "event-info");
            l.prev = button(label, "◀", "Previous " + row.name + (row.runs ? " run" : ""), () => this.jump(l, -1));
            l.next = button(label, "▶", "Next " + row.name + (row.runs ? " run" : ""), () => this.jump(l, 1));
            const scrub = canvas.onpointerdown;
            canvas.onpointerdown = e => {
                if (e.button || this.m.locked()) return;
                const f = row.runs ? undefined : near(l, e.offsetX);
                if (f === undefined) return scrub(e);
                this.editor.seek(f);
                if (row.marker) this.moveMarker(l, f, e);
            };
            canvas.addEventListener("pointermove", e => {
                if (canvas.hasPointerCapture(e.pointerId)) return;
                const f = row.runs ? l.pos(e) : near(l, e.offsetX);
                canvas.style.cursor = f === undefined || row.runs ? "crosshair" : row.marker ? "grab" : "pointer";
                if (f === undefined) canvas.title = row.marker ? "Double-click to add a marker" : "Click a diamond to jump";
                else {
                    const text = row.marker ? markerDisplayName(TimelineMarkers.get(f) ?? {frame:f}) :
                        row.runs ? coverageLabel(l.event, f) : l.event.name;
                    canvas.title = text + " · f" + f;
                }
            });
            if (row.marker) {
                canvas.ondblclick = e => this.mark(near(l, e.offsetX) ?? Math.max(0, Math.min(this.m.frames() - 1, l.pos(e))));
                canvas.oncontextmenu = e => {
                    e.preventDefault();
                    const f = near(l, e.offsetX) ?? l.pos(e);
                    this.m.slider()?.timelineMenu(e, Math.max(0, Math.min(this.m.frames() - 1, f)));
                };
            }
        }
    }

    markerControls(l) {
        const field = this.field = l.field = el(l.label, "input", "marker-name");
        field.placeholder = "Marker label";
        l.at = this.m.frame();
        field.onfocus = () => { l.at = this.m.frame(); };
        field.setAttribute("aria-label", "Marker label");
        field.onchange = () => {
            if (!this.m.locked() && TimelineMarkers.get(l.at)) {
                editTimelineMarkers("Rename marker", () => TimelineMarkers.rename(l.at, field.value));
            }
        };
        field.onkeydown = e => {
            if (e.key === "Escape") field.value = TimelineMarkers.get(l.at)?.label ?? "";
            if (e.key === "Escape" || e.key === "Enter") field.blur();
        };
        l.remove = button(l.label, "×", "Delete marker at playhead", () => {
            if (!this.m.locked()) editTimelineMarkers("Delete marker", () => TimelineMarkers.remove(this.m.frame()));
        });
    }

    moveMarker(l, frame, e) {
        const canvas = l.canvas;
        const start = e.clientX;
        let to = frame, cancelled = false;
        canvas.onpointercancel = () => { cancelled = true; };
        drag(canvas, e, ev => {
            const target = Math.max(0, Math.min(this.m.frames() - 1, l.pos(ev)));
            to = Math.abs(ev.clientX - start) < 3 || TimelineMarkers.get(target) ? frame : target;
            l.ghost = {frame, to};
            this.editor.draw();
        }, () => {
            canvas.onpointercancel = null;
            l.ghost = null;
            const marker = TimelineMarkers.get(frame);
            if (marker && !cancelled && !this.m.locked() && !TimelineMarkers.get(to)) {
                editTimelineMarkers("Move marker", () => {
                    TimelineMarkers.remove(frame);
                    TimelineMarkers.add(to, marker.label);
                });
                this.editor.seek(to);
            }
            this.editor.draw();
        });
    }

    jump(l, direction) {
        const f = (direction < 0 ? prevStop : nextStop)(l.event.frames, this.m.frame());
        if (f !== undefined) this.editor.reveal(f);
    }

    draw(l, g, w, h, frame) {
        const row = l.event, keys = row.frames;
        l.prev.disabled = this.m.locked() || !(keys[0] < frame);
        l.next.disabled = this.m.locked() || !(keys.at(-1) > frame);
        if (l.name.textContent !== row.name) l.name.textContent = row.name;
        if (row.marker) {
            const here = TimelineMarkers.get(frame);
            if (l.field.ownerDocument.activeElement !== l.field) {
                l.at = frame;
                l.field.value = here?.label ?? "";
                l.field.placeholder = here ? "Marker label" : keys.length + " markers";
            }
            l.remove.disabled = l.field.disabled = !here || this.m.locked();
            const markers = TimelineMarkers.list();
            g.fillStyle = "#5fdefc";
            for (let i = 0; i < markers.length; i++) {
                const m = markers[i], moving = m.frame === l.ghost?.frame;
                const px = Math.round(l.x(moving ? l.ghost.to : m.frame));
                if (px < 0 || px > w) continue;
                g.fillStyle = moving || m.frame === frame ? "#fff" : "#5fdefc";
                g.fillRect(px, 4, 1, h-7);
                g.fillRect(px, 4, 7, 6);
                const room = (markers[i+1] ? l.x(markers[i+1].frame) : w) - px - 13;
                if (room > 22) {
                    g.save();
                    g.beginPath(); g.rect(px+9, 0, room, h); g.clip();
                    g.fillText(markerDisplayName(m), px+9, h-8);
                    g.restore();
                }
            }
        } else if (row.runs) {
            l.info.textContent = coverageLabel(row, frame);
            drawCoverage(g, l.x, row, row.groups ? 9 : h/2, 7);
        } else {
            l.info.textContent = keys.length.toLocaleString() + " keys";
            g.save();
            g.translate(0, h/2);
            let last = -Infinity;
            for (const f of keys) {
                const px = Math.round(l.x(f));
                if (px < 0 || px > w || px === last) continue;
                last = px;
                g.fillStyle = f === frame ? "#fff" : "#ffcf62";
                g.save(); g.translate(px, 0); g.rotate(Math.PI/4); g.fillRect(-3,-3,6,6); g.restore();
            }
            g.restore();
        }
    }
}
