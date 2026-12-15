import {drag} from "./TimelineControls";
import {sampleTrack} from "./Tracks";
import {graphValue, keyTime, segmentMotion} from "./GraphMotion";

// Classify the extension in screen coordinates, before rounding a fractional
// frame. The endpoint may be outside the visible interval.
function heldKey({t, x}, px) {
    const keys = t.data.keys;
    if (!keys.length) return;
    if (px < x(keys[0][0])) return keys[0];
    if (px > x(keys.at(-1)[0])) return keys.at(-1);
}

export function segmentAt(line, event) {
    const {t, x, y} = line;
    if (!line.row.classList.contains("expanded")) return;
    const hold = heldKey(line, event.offsetX);
    if (hold) {
        if (!["number", "boolean"].includes(t.data.kind)) return;
        return Math.abs(y(hold[1]) - event.offsetY) <= 4 ? hold : undefined;
    }
    const frame = (line.frameAt ?? line.pos)(event);
    const keys = t.data.keys;
    const i = keys.findIndex(key => key[0] > frame);
    if (i < 1 || event.offsetX < x(keys[i-1][0])) return;
    if (Math.abs(y(sampleTrack(t.data, frame)) - event.offsetY) <= 4) return keys[i-1];
}

// Adapt a menu track to the native camera editing operations. Work from
// the original keys on every move. Only the completed drag enters history.
function menuEdits(model, track) {
    const original = track.data.keys;
    const points = original.map(([x,y]) => ({x,y}));
    const publish = () => model.preview(track, points.map(p => [p.x, p.y]));
    return {
        capture: () => model.snapshot(),
        segment: (t, frame, last) => segmentMotion(t, points, frame, last, publish),
        edit(t, old, x, y) {
            const point = points.find(p => p.x === old);
            if (!point || (point.x === x && point.y === y)) return false;
            Object.assign(point, {x, y});
            publish();
            return true;
        },
        restore: () => model.preview(track, original),
        finish(t, before) {
            if (original.length !== points.length || points.some((p,i) =>
                p.x !== original[i][0] || p.y !== original[i][1])) model.history(before);
        }
    };
}

export function dragCurve(editor, line, event, pos, key, segment) {
    const {t, canvas, toValue} = line;
    const {m} = editor;
    if (t.locked || t.error || m.locked() || m.graphDrag) return;
    const edits = t.camera ? editor.cameras : menuEdits(m, t);
    const before = edits.capture(t);
    const origin = pos(event), playhead = m.frame();
    const initialValue = toValue(event, key[1]);
    const hold = segment && heldKey(line, event.offsetX);
    const slide = segment && !hold && edits.segment(t, key[0], m.frames()-1);
    const keys = t.data.keys, index = keys.indexOf(key);
    const numeric = t.data.kind === "number", flag = t.data.kind === "boolean";
    let x = key[0], moved = false, cancelled = false, axis;
    m.graphDrag = line;
    editor.seek(segment ? origin : x);
    canvas.onpointercancel = () => { cancelled = true; };
    drag(canvas, event, ev => {
        if (m.locked() || t.locked || t.error) cancelled = true;
        if (cancelled) return;
        const dx = ev.clientX - event.clientX, dy = ev.clientY - event.clientY;
        if (!moved && (hold ? Math.abs(dy) : Math.hypot(dx, dy)) < 2) return;
        if (hold) axis = "value";
        else if (!numeric && !flag) axis = "time";
        else if (!!t.editor?.editorView.defaultSnap !== !!ev.shiftKey) axis ??= Math.abs(dx) > Math.abs(dy) ? "time" : "value";
        else axis = undefined;
        const dt = axis === "value" ? 0 : pos(ev) - origin;
        const vertical = axis !== "time" && dy;
        const dv = numeric && vertical ? toValue(ev, key[1]) - initialValue : 0;
        const value = flag && vertical ? toValue(ev, key[1]) : key[1];
        if (segment && !hold) {
            const offset = slide?.(dt, flag ? value : dv);
            if (offset == null) return;
            x = origin + offset;
        } else {
            let frame = keyTime(keys, index, dt, m.frames()-1);
            let next = dv ? graphValue(t, key[1] + dv) : value;
            if (!axis && editor.media.snap) {
                if (dt && Math.abs(line.x(playhead) - line.x(frame)) < 4)
                    frame = keyTime(keys, index, playhead - Math.round(key[0]), m.frames()-1);
                if (dv) {
                    const py = line.y(next);
                    let best = 4;
                    for (const [f, v] of t.data.keys) {
                        if (f === x) continue;
                        const distance = Math.abs(py - line.y(v));
                        if (distance < best) { next = v; best = distance; }
                    }
                }
            }
            if (!edits.edit(t, x, frame, next, true)) return;
            x = frame;
        }
        moved = true;
        edits.sync?.(m.frames());
        editor.seek(hold ? origin : x);
    }, () => {
        canvas.onpointercancel = null;
        m.graphDrag = null;
        if (!moved) return;
        if (cancelled) edits.restore(t, before);
        else edits.finish(t, before);
        editor.refresh();
    });
}
