import {FileManager, GlobalDateTimeNode, Globals, guiMenus, NodeMan, setRenderOne, Sit} from "../Globals";
import {playbackVideoGaps, videoViews} from "../VideoTiming";
import {TimelineMarkers} from "../TimelineMarkers";
import {mediaRow} from "./MediaPlacement";
import {CameraTracks} from "./CameraTracks";
import {isSitchExternal} from "../SitchProvenance";
import {listenForControllerEdit} from "../ControllerUndo";
import {par} from "../par";
import {undoManager} from "../UndoManager";
import {applyAnimatedChange, applyingAnimation, canAnimate} from "./AnimationControls";
import {insertKey, makeTrack, sampleTrack} from "./Tracks";
import {TimelineEditor} from "./TimelineEditor";

const clean = s => String(s ?? "").replace(/^\*+/, "").trim();
const read = c => c._format ? c.save() : c.getValue();
const frame = () => Math.floor(par.frame);
let tracks = [];
let editor;
let pending;
let pendingView;
const listening = new WeakSet();

function describeControl(controller, menu, path) {
    const c = controller;
    if (c._hidden || c.object === Globals.settings || !canAnimate(c, {overlay:true})) return;
    const value = read(c);
    const kind = c._format ? "color" : c._values ? "option" : typeof value;
    if (!["boolean", "string", "number"].includes(typeof value) ||
        (kind === "number" && !Number.isFinite(value))) return;
    if (kind === "option" && !c._values.every(v => ["boolean", "string", "number"].includes(typeof v))) return;
    const min = c._isLog ? 10 ** c._min : c._min;
    const max = c._isLog ? 10 ** c._max : c._max;
    const node = c.object?.id && NodeMan.get(c.object.id, false) === c.object ? c.object.id : undefined;
    return {controller, menu, path, property: c.property, node, kind, value,
        min: Number.isFinite(min) ? Math.min(min, value) : undefined, max: Number.isFinite(max) ? Math.max(max, value) : undefined,
        step: c._isLog ? undefined : c._step, options: c._values?.slice()};
}

// Walk each root once. Use exact paths (never a fuzzy match on a saved
// control) and keep the node id when available across translations/renames.
function controls() {
    const all = [], seen = new Set();
    function walk(folder, menu, prefix) {
        if (seen.has(folder)) return;
        seen.add(folder);
        for (const c of folder.controllers ?? []) {
            const item = describeControl(c, menu, prefix + clean(c._name || c.property));
            if (item) all.push(item);
        }
        for (const child of folder.folders ?? []) walk(child, menu, prefix + clean(child._title) + "/");
    }
    for (const [menu, folder] of Object.entries(guiMenus)) {
        if (folder?._menuId && !["main", "file", "time", "help", "debug", "external"].includes(menu)) walk(folder, menu, "");
    }
    return all;
}

function resolve(spec, all = controls()) {
    let matches = all.filter(t => spec.node ? t.node === spec.node && t.property === (spec.property ?? "value")
        : t.menu === spec.menu && t.path === spec.path && (!spec.property || t.property === spec.property));
    if (spec.node && matches.length > 1) {
        const exact = matches.find(t => t.menu === spec.menu && t.path === spec.path);
        matches = [exact ?? matches[0]]; // two menu rows can share one node property
    }
    if (matches.length !== 1) throw new Error((matches.length ? "Ambiguous" : "Missing") + " control: " + spec.path);
    return matches[0];
}

function write(c, value) {
    if (c.object === Globals.settings || !canAnimate(c, {overlay:true})) throw new Error("Animation unavailable");
    const actual = read(c);
    if (actual === value || (c._isLog && Math.abs(actual - value) < 1e-12 * Math.abs(value))) return;
    const wasDirty = Globals.sitchDirty;
    try {
        applyAnimatedChange(() => {
            c.setValue(c._isLog ? Math.log10(value) : value);
            c._callOnFinishChange?.();
        });
    } finally {
        Globals.sitchDirty = wasDirty;
    }
}

function unbind(t, restore) {
    const c = t.target.controller;
    delete c._timelineChange;
    c.domElement.classList.remove("keyframed");
    if (restore && !t.locked && !t.data.muted && !t.error) write(c, t.data.base);
}

function bind(t) {
    const c = t.target.controller;
    if (t.locked || t.data.muted || t.error) return;
    if (!c._undoBinding && !listening.has(c)) {
        listenForControllerEdit(c, c);
        listening.add(c);
    }
    c.domElement.classList.add("keyframed");
    // Manual edits to a tracked slider write a key at the playhead. A
    // continuous drag is one undo step, independent of playback updates.
    c._timelineChange = finish => {
        if (applyingAnimation || Globals.deserializing || Globals.disposing) return false;
        if (!finish) {
            t.before ??= snapshot();
            t.data.keys = insertKey(t.data.keys, frame(), read(c));
            editor?.draw();
        } else if (t.before) {
            history(t.before);
            delete t.before;
        }
        return true;
    };
}

function snapshot() {
    return tracks.map(t => ({target: t.target, data: structuredClone(t.data), locked: t.locked}));
}

function history(before) {
    const after = snapshot();
    undoManager.add({description: "Edit timeline", undo: () => restore(before), redo: () => restore(after)});
}

function restore(state) {
    const ranges = new Map(tracks.map(t => [t.target.controller, t.graphRange]));
    for (const t of tracks) {
        unbind(t, !state.some(x => x.target.controller === t.target.controller && !x.data.muted && !x.locked));
    }
    tracks = state.map(t => ({...t, data: structuredClone(t.data), graphRange: ranges.get(t.target.controller)}));
    tracks.forEach(bind);
    changed();
}

function changed() {
    applyTimeline();
    editor?.refresh();
    setRenderOne(true);
}

function trackFor(target) {
    return tracks.find(t => t.target.controller === target.controller ||
        (target.node && target.node === t.data.node && target.property === t.data.property));
}

function put(target, spec, locked = false) {
    const old = trackFor(target);
    const data = makeTrack(target, {...spec, base: old?.data.base ?? spec.base}, Sit.frames);
    if (old) unbind(old, data.muted);
    const t = old ?? {};
    Object.assign(t, {target, data, locked, error: undefined});
    if (!old) tracks.push(t);
    bind(t);
    return t;
}

function edit(fn) {
    const before = snapshot();
    const result = fn();
    history(before);
    changed();
    return result;
}

function remove(t) {
    edit(() => {
        unbind(t, true);
        tracks.splice(tracks.indexOf(t), 1);
    });
}

export function animationTarget(controller) {
    return controls().find(t => t.controller === controller);
}

export function addAnimationTrack(target) {
    // Recheck an open picker's selection after a scene or control change.
    target = animationTarget(target.controller);
    if (!target) return;
    target.value = read(target.controller);
    const old = trackFor(target);
    const t = old ?? edit(() => put(target, {keys: [[frame(), target.value]]}));
    if (!editor?.mode) timeline.show();
    editor.select(t, true);
}

function media() {
    return videoViews(NodeMan).map(view => mediaRow(view, Sit)).filter(Boolean);
}

function showMedia({view, tag}, visible) {
    if (par.playbackLocked || view.visible === visible) return;
    const before = view.visible;
    const apply = value => {
        view.setVisible(value);
        if (value) view.recalculate();
        view.showHideController?.updateDisplay();
        editor?.refresh();
        setRenderOne(true);
    };
    apply(visible);
    undoManager.recordState((visible ? "Show " : "Hide ") + tag, before, visible, apply);
}

function changePlacement(row, proposal) {
    if (!proposal || par.playbackLocked) return;
    const view = row.view;
    const before = {startOffsetSeconds: view.startOffsetSeconds, timelineClip: view.timelineClip};
    const locking = !!view.timelineClip?.locked !== !!proposal.patch.timelineClip?.locked;
    const apply = patch => {
        Object.assign(view, patch);
        if (!locking) view.refreshClipTiming();
        else setRenderOne(true);
        editor?.refresh();
    };
    apply(proposal.patch);
    undoManager.add({description: "Edit " + row.name, undo: () => apply(before), redo: () => apply(proposal.patch)});
}

function gapOption(key, value) {
    const before = par[key];
    const apply = v => {
        par[key] = v;
        editor?.refresh();
        setRenderOne(true);
    };
    apply(value);
    if (before !== value) undoManager.add({description: "Change video gap display", undo: () => apply(before), redo: () => apply(value)});
}

export const timeline = {
    targets(query = "") {
        return controls().filter(t => (t.menu + "/" + t.path + " " + (t.node ?? "")).toLowerCase()
            .includes(query.toLowerCase())).map(({controller, ...t}) => t);
    },
    get() {
        return tracks.map(t => ({...structuredClone(t.data), locked: t.locked, error: t.error}));
    },
    set(spec) {
        const target = resolve(spec);
        const t = edit(() => put(target, {...spec, base: target.value}));
        return structuredClone(t.data);
    },
    key(spec, at, value) {
        const target = resolve(spec);
        const old = trackFor(target)?.data;
        const keys = insertKey(old?.keys ?? [], at, value);
        return structuredClone(edit(() => put(target, {...old, keys})).data);
    },
    remove(spec) {
        const matches = tracks.filter(t => spec.node ? t.data.node === spec.node && t.data.property === (spec.property ?? "value")
            : t.data.menu === spec.menu && t.data.path === spec.path);
        if (matches.length > 1) throw new Error("Ambiguous track: " + spec.path);
        const t = matches[0];
        if (t) remove(t);
        return !!t;
    },
    toggle() {
        if (editor?.mode) timeline.hide();
        else timeline.show("dock");
    },
    showScript() {
        if (!editor?.mode) timeline.show("dock");
        editor.script.open();
    },
    showRecordings() {
        if (!editor?.mode) timeline.show("dock");
        editor.script.close();
        editor.units.value = "UTC";
        editor.cameras.sync(Sit.frames);
        editor.fit();
        editor.refresh();
        editor.fitDockRows(.5);
        editor.rows.scrollTop = 0;
    },
    show(mode) {
        editor ??= new TimelineEditor({
            controls, add: addAnimationTrack, remove, tracks: () => tracks, frame, frames: () => Sit.frames,
            importMedia: () => FileManager.importFile(),
            misbCount: () => NodeMan?.get?.("video", false)?.misbCount ?? 0,
            syncMISB: () => NodeMan?.get?.("video", false)?.syncMISB?.(),
            cameras: new CameraTracks(id => NodeMan?.get?.(id, false), undoManager),
            slider: () => NodeMan?.get?.("FrameSlider", false),
            script: () => Globals.scriptedVideo,
            media, showMedia, changePlacement, gapOption, scene: () => Sit, fps: () => Sit.fps || 30,
            date: f => GlobalDateTimeNode?.frameToDate?.(f),
            zoneOffset: () => GlobalDateTimeNode?.getTimeZoneOffset?.() ?? 0,
            frameAt: date => GlobalDateTimeNode?.msToFrame?.(date.valueOf()),
            limits: () => [Sit.aFrame ?? 0, Sit.bFrame ?? Sit.frames - 1],
            markers: () => TimelineMarkers.frames(),
            markerVersion: () => TimelineMarkers.version,
            locked: () => par.playbackLocked,
            skip: () => par.skipVideoGaps,
            collapse: () => par.collapseVideoGaps,
            gaps: () => NodeMan ? playbackVideoGaps(NodeMan, Sit, par) : [],
            seek(f) {
                if (par.playbackLocked) return;
                par.paused = true;
                par.frame = f;
                if (GlobalDateTimeNode) GlobalDateTimeNode.liveMode = false;
                setRenderOne(true);
                editor.draw();
            },
            update: (t, patch) => edit(() => put(t.target, {...t.data, ...patch}, t.locked && !patch.unlock)),
            preview(t, keys) { t.data.keys = keys; applyTimeline(); setRenderOne(true); },
            snapshot, history, undoManager
        });
        editor.show(mode);
    },
    hide() { editor?.hide(); }
};

export function applyTimeline() {
    if (Globals.deserializing || Globals.disposing || applyingAnimation) return;
    if (pending) {
        const all = controls();
        for (const data of pending) {
            try {
                const target = resolve(data, all);
                // A shared file must never automatically run arbitrary menu callbacks.
                // Only the known rendering inputs may start without local activation.
                const c = target.controller;
                const safe = target.menu === "effects" && (
                    (c.property === "value" && ["focus", "TV Gamma", "TV In Black", "TV In White",
                        "Tv Out Black", "Tv Out White", "Noise Amount", "JPEG Artifacts"].includes(target.node)) ||
                    (target.node === "lookView" && ["modelLightSize", "modelLightGain", "effectsEnabled"].includes(c.property)));
                put(target, data, isSitchExternal() && !safe);
            } catch {
                // Saved paths and errors can contain user labels. Warnings go into Export Debug Log.
                console.warn("Timeline: could not restore a track.");
            }
        }
        pending = undefined;
        if (pendingView) timeline.show(pendingView);
        pendingView = undefined;
        editor?.refresh();
    }
    for (const t of tracks) {
        if (t.data.muted || t.locked || t.error || t.before) continue;
        try {
            const c = t.target.controller;
            if (!c.parent.controllers.includes(c)) throw new Error("Control was removed");
            write(c, sampleTrack(t.data, frame()));
        } catch (e) {
            t.error = e.message;
            unbind(t, false);
            editor?.refresh();
            console.warn("Timeline: could not update a control.");
        }
    }
    // The encoder needs the control values, but never draws the editor.
    if (!Globals.capturingVideo) editor?.tick();
}

export function serializeTimeline() {
    // Older Sitrec loaders interpret any nested "kind" as a node definition.
    // Recover the value type from the actual control when loading.
    return pending?.length ? pending : (tracks.length ? tracks.map(({data: {kind, ...data}}) => structuredClone(data)) : undefined);
}

export function timelineView() {
    if (editor?.mode) return editor.mode === "float" ? "float" : "dock";
    return pendingView;
}

export function loadTimeline(data, mode) {
    disposeTimeline();
    if (mode === "dock" || mode === "float") pendingView = mode;
    if (Array.isArray(data) || pendingView) pending = Array.isArray(data) ? data : [];
}

export function disposeTimeline() {
    for (const t of tracks) unbind(t, false);
    tracks = [];
    pending = undefined;
    pendingView = undefined;
    editor?.dispose();
    editor = undefined;
}

export function setupTimeline() {
    guiMenus.view.add({timeline: () => timeline.show()}, "timeline").name("Animation Timeline").perm()
        .tooltip("Right-click an animatable scene control to add it to the timeline. Alt-click a label for a shortcut.");
    document.addEventListener("pointerdown", e => {
        if (!e.altKey || e.button !== 0 || !e.target.closest?.(".controller")) return;
        const target = controls().find(t => t.controller.$name?.contains(e.target));
        if (!target) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        addAnimationTrack(target);
    }, true);
}
