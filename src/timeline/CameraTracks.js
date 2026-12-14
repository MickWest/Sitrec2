import {cameraId} from "../CameraContext";

// The camera editors own these keys. The timeline only caches the visible
// coordinates for drawing. Never register camera offsets as menu animations.
const axes = [
    ["fov", "FOV", "#92caff"],
    ["pan", "Pan", "#59d6f7"],
    ["tilt", "Tilt", "#ffbe63"],
    ["roll", "Roll", "#75d6a1"],
];

function makeGroup(index, fov, heading) {
    const group = {index, fov, heading, tracks: []};
    for (const [axis, label, color] of axes) {
        const editor = axis === "fov" ? fov : heading;
        if (!editor?.editorView) continue;
        const path = "Camera " + index + "/" + label;
        group.tracks.push({
            camera: group, axis, editor, color,
            target: {controller: path},
            data: {menu: "Camera", kind: "number", path, interpolation: "linear", keys: [], base: 0},
        });
    }
    return group;
}

function pointsOf(t) {
    const view = t.editor.editorView;
    return t.axis === "fov" ? view.points : view.channels[t.axis]?.points ?? [];
}

function changed(t) {
    const view = t.editor.editorView;
    if (t.axis !== "fov") {
        view.syncEditedChannel(t.axis);
        // Sync can replace the other channel's array.
        view.selectChannel(view.activeChannel);
    }
    view.onChange();
}

// A graph in the original editor can contain fractional frame positions.
// Keep those coordinates until the user moves the key horizontally.
export function cameraKeyAt(t, frame) {
    return t.data.keys.find(([x]) => Math.round(x) === frame);
}

function readTrack(t, frames) {
    const view = t.editor.editorView;
    const muted = !t.editor.useEditor || (t.axis !== "fov" && !view.channels[t.axis]?.enabled);
    const points = pointsOf(t);
    const keys = t.data.keys;
    let count = 0, changed = false;
    for (const p of points) {
        if (p.x >= frames) continue;
        if (keys[count]?.[0] !== p.x || keys[count][1] !== p.y) changed = true;
        count++;
    }
    if (changed || count !== keys.length) {
        t.data.keys = points.filter(p => p.x < frames).map(p => [p.x, p.y]);
    }
    const update = keys !== t.data.keys || muted !== t.data.muted;
    t.data.muted = muted;
    return update;
}

export class CameraTracks {
    constructor(getNode, undoManager) {
        this.get = getNode;
        this.undo = undoManager;
        this.groups = [];
    }

    // Imports, camera fits, Look drags and changes in the separate editors
    // can all replace or mutate points, even while playback is paused.
    sync(frames) {
        const cameras = this.get("lookView")?.lookSystem?.cameras ?? [this.get("lookCamera")];
        const groups = [];
        let changed = false;
        for (let i = 0; i < cameras.length; i++) {
            const index = cameras[i]?.cameraIndex ?? i + 1;
            const fov = this.get(cameraId("fovEditor", index));
            const heading = this.get(cameraId("headingEditor", index));
            if (!fov?.editorView && !heading?.editorView) continue;
            let group = this.groups[groups.length];
            if (!group || group.index !== index || group.fov !== fov || group.heading !== heading) {
                group = makeGroup(index, fov, heading);
                changed = true;
            }
            const video = cameras[i]?.videoIndex ?? index;
            const sync = heading?.editorView?.syncKeyframes;
            if (video !== group.video || sync !== group.sync || heading?.useEditor !== group.useHeading) changed = true;
            Object.assign(group, {video, sync, useHeading: heading?.useEditor});
            for (const t of group.tracks) if (readTrack(t, frames)) changed = true;
            groups.push(group);
        }
        if (groups.length !== this.groups.length) changed = true;
        if (changed) this.groups = groups;
        return changed;
    }

    setUse(editor, enabled) {
        const before = editor.useEditor;
        const apply = value => {
            editor.useEditor = value;
            editor.editorView.onChange();
        };
        apply(enabled);
        this.undo.add({description: "Enable camera offsets", undo: () => apply(before), redo: () => apply(enabled)});
    }

    enable(t, enabled) {
        if (t.axis === "fov") return this.setUse(t.editor, enabled);
        const view = t.editor.editorView;
        const before = this.capture(t);
        if (enabled) t.editor.useEditor = true;
        view.channels[t.axis] ??= {points: [], range: 10};
        view.channels[t.axis].enabled = enabled;
        view.channelControls[t.axis].checkbox.checked = enabled;
        if (enabled) view.selectChannel(t.axis);
        else if (view.activeChannel === t.axis) {
            const next = Object.keys(view.channels).find(k => view.channels[k].enabled);
            if (next) view.selectChannel(next);
        }
        view.onChange();
        this.finish(t, before);
    }

    capture(t) {
        return {useEditor: t.editor.useEditor, state: t.editor.editorView.captureState()};
    }

    restore(t, snapshot) {
        t.editor.useEditor = snapshot.useEditor;
        t.editor.editorView.restoreState(snapshot.state);
    }

    finish(t, before) {
        this.undo.recordState("Edit " + t.data.path, before, this.capture(t), snapshot => this.restore(t, snapshot));
    }

    clear(t) {
        const before = this.capture(t);
        pointsOf(t).length = 0;
        changed(t);
        this.finish(t, before);
    }

    // Move both ends together. If a flat segment is part of a longer hold,
    // leave a key at each shared edge so the neighboring hold stays flat.
    segment(t, frame, lastFrame) {
        const points = pointsOf(t);
        const i = points.findIndex(p => p.x === frame);
        const a = points[i], b = points[i+1];
        if (!a || !b) return;
        const left = points[i-1], right = points[i+2];
        const flat = a.y === b.y;
        const insetA = flat && left?.y === a.y ? 1 : 0;
        const insetB = flat && right?.y === b.y ? 1 : 0;
        const room = b.x - a.x > insetA + insetB;
        const start = room && insetA ? {x:a.x + 1, y:a.y} : a;
        const end = room && insetB ? {x:b.x - 1, y:b.y} : b;
        const x1 = start.x, y1 = start.y, x2 = end.x, y2 = end.y;
        const low = start !== a ? a.x + 1 : left ? left.x + 1 : 0;
        const high = end !== b ? b.x - 1 : right ? right.x - 1 : lastFrame;
        let inserted = false;
        return (dx, dy) => {
            const offset = Math.max(Math.min(0, Math.ceil(low-x1)), Math.min(Math.max(0, Math.floor(high-x2)), dx));
            if (!inserted) {
                if (!offset && !dy) return;
                points.splice(i, 2, ...(start === a ? [] : [a]), start, end, ...(end === b ? [] : [b]));
                inserted = true;
            }
            Object.assign(start, {x:x1 + offset, y:y1 + dy});
            Object.assign(end, {x:x2 + offset, y:y2 + dy});
            changed(t);
            return offset;
        };
    }

    // Edit the existing point in place. The heading editor identifies a
    // synced Pan/Tilt partner by object identity, including during a drag.
    edit(t, oldX, x, y, preview = false) {
        const view = t.editor.editorView;
        const points = pointsOf(t);
        const i = oldX == null ? -1 : points.findIndex(p => p.x === oldX);
        if (oldX != null && i < 0) return false;
        if (x == null) {
            if (i < 0 || points.length <= 1) return false;
        } else {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
            if (i >= 0 && (points[i-1]?.x >= x || points[i+1]?.x <= x)) return false;
            if (x !== oldX && points.some((p, j) => i !== j && Math.round(p.x) === Math.round(x))) return false;
        }
        const before = !preview && this.capture(t);
        if (t.axis !== "fov" && !view.channels[t.axis]) {
            view.channels[t.axis] = {enabled: false, range: 10, points};
        }
        if (x == null) points.splice(i, 1);
        else if (i >= 0) Object.assign(points[i], {x, y});
        else {
            points.push({x, y});
            points.sort((a, b) => a.x - b.x);
        }
        changed(t);
        if (!preview) this.finish(t, before);
        return true;
    }
}
