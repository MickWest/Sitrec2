import {drag} from "./TimelineControls";
import {sampleTrack} from "./Tracks";

export function segmentAt(line, event) {
    const {t, x, y} = line;
    if (!line.row.classList.contains("expanded")) return;
    const frame = line.pos(event);
    const keys = t.data.keys;
    const i = keys.findIndex(key => key[0] > frame);
    if (i < 1 || event.offsetX < x(keys[i-1][0])) return;
    if (Math.abs(y(sampleTrack(t.data, frame)) - event.offsetY) <= 4) return keys[i-1];
}

// Keys and segments use a fixed scale for the whole drag. Zooming into a
// curve changes its vertical scale only after the pointer is released.
export function dragCamera(editor, line, event, pos, key, segment) {
    const {t, canvas, toValue} = line;
    const {cameras, m} = editor;
    const before = cameras.capture(t);
    const origin = pos(event);
    const initialValue = toValue(event, key[1]);
    const playhead = m.frame();
    const slide = segment && cameras.segment(t, key[0], m.frames()-1);
    let x = key[0], moved = false, cancelled = false, axis;
    editor.cameraDrag = line;
    editor.seek(segment ? origin : x);
    canvas.onpointercancel = () => { cancelled = true; };
    drag(canvas, event, ev => {
        if (m.locked()) cancelled = true;
        if (cancelled) return;
        const dx = ev.clientX - event.clientX, dy = ev.clientY - event.clientY;
        if (!moved && Math.hypot(dx, dy) < 2) return;
        if (!!t.editor.editorView.defaultSnap !== !!ev.shiftKey) axis ??= Math.abs(dx) > Math.abs(dy) ? "time" : "value";
        else axis = undefined;
        const dt = axis === "value" ? 0 : pos(ev) - origin;
        const dv = axis === "time" || !dy ? 0 : toValue(ev, key[1]) - initialValue;
        if (segment) {
            const offset = slide?.(dt, dv);
            if (offset == null) return;
            x = origin + offset;
        } else {
            let frame = dt ? Math.max(0, Math.min(m.frames()-1, Math.round(key[0]) + dt)) : key[0];
            let value = key[1] + dv;
            if (!axis && editor.media.snap) {
                if (dt && Math.abs(line.x(playhead) - line.x(frame)) < 4) frame = playhead;
                if (dv) {
                    const py = line.y(value);
                    let best = 4;
                    for (const [f, v] of t.data.keys) {
                        if (f === x) continue;
                        const distance = Math.abs(py - line.y(v));
                        if (distance < best) { value = v; best = distance; }
                    }
                }
            }
            if (!cameras.edit(t, x, frame, value, true)) return;
            x = frame;
        }
        moved = true;
        cameras.sync(m.frames());
        editor.seek(x);
    }, () => {
        canvas.onpointercancel = null;
        editor.cameraDrag = null;
        if (!moved) return;
        if (cancelled) cameras.restore(t, before);
        else cameras.finish(t, before);
        editor.refresh();
    });
}
