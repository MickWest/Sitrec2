// CScriptedVideo.js
//
// A text-script driven "video" system for Sitrec.
//
// The user writes a JavaScript shot script (with optional flat one-line
// shortcuts like `zoom OE-LNC 6`) in a textarea under the Video > "Scripted
// Video" menu. The commands drive cinematic camera moves (zoom in on an
// object, orbit it, track it, change FOV), cut between views, and overlay
// on-screen text. The whole thing has its own timeline (independent of the sitch frame
// slider) shown as labelled blocks, can be previewed live, and rendered out
// to an MP4 via the existing Mediabunny encoder.
//
// The system is split across src/scriptedVideo/:
//   ScriptCommands.js       command registry — each command's args/prepare/sample
//   ScriptJSRunner.js       JS scheduling kernel (language docs here)
//   ScriptSugar.js          DSL-flavored one-line shortcuts → JS rewriting
//   ScriptJSCallSites.js    event → source-position mapping (wheel edit, errors)
//   ScriptCameraEngine.js   camera pose computation (prepare/computeCamera)
//   ScriptTimelineWidget.js timeline canvas widget (draw, scrub, zoom, wheel-edit)
//   ScriptEditorWindow.js   floating script editor window (+ popout)
//   ScriptRenderer.js       offline MP4 render
//
// This file is the manager: it owns the parsed model (events/beats/duration),
// the preview and scrub modes (entering/leaving "scripted mode" — taking over
// the main camera and views — and restoring everything afterwards), the live
// caption overlay, and the menu.
//
// The sitch's own playhead advances linearly across the whole scripted
// duration, so the world (e.g. an aircraft flying its track) animates while
// the camera moves.

import {par} from "./par";
import {CustomManager, GlobalDateTimeNode, Globals, guiMenus, NodeMan, setRenderOne, Sit} from "./Globals";
import {ViewMan} from "./CViewManager";
import {clamp, smooth, snapFrameEdge} from "./scriptedVideo/ScriptMath";
import {compileTimeMap, uniformTimeMap} from "./scriptedVideo/ScriptTimeMap";
import {VIEW_MAP, layoutForViewEvent, isSettingEvent} from "./scriptedVideo/ScriptCommands";
import {runScriptViaWorker} from "./scriptedVideo/ScriptRunnerClient";
import {sitrecAPI} from "./CSitrecAPI";
import {prepareEvents, computeCamera, applyPoseToCam, poseFromCamNode, targetPos, targetNames}
    from "./scriptedVideo/ScriptCameraEngine";
import {sphereInFrustum, sizeFractionFromAngle, checkScript}
    from "./scriptedVideo/ScriptCinematics";
import {ECEFToLLAVD_radii, LLAToECEF} from "./LLA-ECEF-ENU";
import {getLocalUpVector} from "./SphericalMath";
import {elevationAtLL} from "./threeExt";
import {Box3, Matrix4, Vector3} from "three";
import {CScriptTimelineWidget} from "./scriptedVideo/ScriptTimelineWidget";
import {CScriptEditorWindow, STORAGE_KEY, TABS_KEY, DEFAULT_SCRIPT} from "./scriptedVideo/ScriptEditorWindow";
import {renderScriptedVideo} from "./scriptedVideo/ScriptRenderer";
import {ScriptMapLayers} from "./scriptedVideo/ScriptMapLayers";
import {ScriptPeople} from "./scriptedVideo/ScriptPerson";

class CScriptedVideoManager {
    _resetModel() {
        this._people?.dispose();
        this._people = null;
        this._mapLayers?.dispose();
        this._mapLayers = null;
        this.events = [];          // all parsed events (camera beats + view + text)
        this._parsedScript = null; // source of these events, even while an edit is pending
        this.cameraBeats = [];     // just the time-consuming camera beats, in order
        this.totalDuration = 0;    // seconds
        this.parseErrors = [];
        this.parseWarnings = [];   // author-facing warnings (silent footguns), not hard errors
        this._numLanes = 1;        // timeline display lanes (overlapping events stack)
        this._currentT = 0;
        this._hoverNum = null;
        this._hoverSeg = null;
        this._selectedEventLine = null;
        this._selectedEventType = null;
        this._selectedEventIndex = -1;
        this._selectedFromEditor = false;
    }

    constructor() {
        this._parseSeq = 0;
        this._resetModel();
        this.defaultView = "main";

        this.outW = 1920;
        this.outH = 1080;
        this.outFps = 60;

        // CONTINUOUS-MOTION knobs (applied in applyCameraForTime, so preview AND
        // render match). cameraSmoothing = half-width (seconds) of the temporal
        // average over the camera path — turns the per-beat ease-in/ease-out (which
        // stops at every boundary) into one flowing, drone-like glide; 0 = off.
        // groundClearance = minimum metres the camera is kept above the terrain.
        this.cameraSmoothing = 0.35;
        this.groundClearance = 3;

        // Preview terrain behavior: false (default) = dynamic subdivision stays
        // live during preview, so tiles load wherever the scripted camera goes;
        // true = freeze the tile set at preview start (the old behavior — no
        // LOD flicker, but holes anywhere not already loaded).
        this.freezeTerrainPreview = false;

        // render quality knobs (read by ScriptRenderer.js)
        this.waitForLoading = true;   // true (default) = settle each frame: subdivision
                                      // converges for that frame's camera + tiles finish
                                      // loading before capture (stable, no pop/toggle;
                                      // slower). false = fast/rough, terrain may pop.
        this.terrainDetail = 1;       // terrain LOD detail multiplier; <1 loads fewer
                                      // tiles → much faster render, slightly coarser.
        this.tilesErrorTarget = 80;   // 3D-tiles screen-space-error for the moving (main)
                                      // view during render; higher = coarser but settles
                                      // (stops the photorealistic-tile fade flicker).
        this.motionBlurSamples = 1;   // optional cinematic motion blur (1 = off)
        this.superSample = 1;         // optional render at N x resolution then downscale

        // 3D-tiles (Google buildings) LOD during render. renderTilesError is the
        // screen-space-error the render requests for the MOVING (main) view —
        // LOWER = finer/best LOD (the live preview uses ~20; the old render coarsened
        // to tilesErrorTarget=80, which is why renders looked blobby). The render
        // now uses best LOD and instead handles the cross-fade per frame: a START
        // frame or a CUT settles fully at best LOD with NO fade (crisp keyframe),
        // while CONTINUOUS frames stream tiles and play the LOD cross-fade so they
        // don't pop. cutJumpThreshold (m) is the camera position jump that counts as
        // a cut. renderMaxFrames>0 renders only the first N frames (for fast tests).
        this.renderTilesError = 20;
        this.cutJumpThreshold = 300;   // m; a smoothed-camera jump above this = a cut (fast moves are ~50 m/frame)
        this.renderMaxFrames = 0;

        // live preview state
        this._previewing = false;
        this._previewRAF = null;
        this._previewStart = 0;
        this._restore = null;        // function to undo scripted-mode changes
        this._lastLayoutKey = null;      // JSON of the layout currently on-screen during preview
        this._overlayCanvas = null;  // Live tracks, labels and captions

        // UI components. The timeline widget persists with the manager; the editor is now a
        // CNodeView (sitch-scoped — disposed on sitch reload), so it is (re)created per sitch in
        // setupMenu rather than once here.
        this.timeline = new CScriptTimelineWidget(this);
        this.editor = null;

        // multiple named scripts, one per editor tab. Lazily loaded from
        // localStorage (migrating the legacy single-script key) on first use.
        this.tabs = null;           // [{name, text}]
        this.activeTab = 0;
    }

    // The manager and script tabs outlive a sitch. Its preview, including a
    // paused scrub, holds references to that sitch's controls and camera.
    resetForSitch() {
        this.stopAll();
        this.timeline.resetForSitch();
        this._parseSeq++;
        clearTimeout(this._saveTimer);
        if (this.editor?.textarea && this.activeTabText() !== this.editor.textarea.value) {
            this.syncActiveFromEditor();
            this.saveTabs();
        }
        this.editor = null;
        this._previewPaused = false;
        this._resetModel();
    }

    // -----------------------------------------------------------------------
    // SCRIPT TABS  (the manager owns the model; the editor renders the tab bar)
    // -----------------------------------------------------------------------

    // Ensure this.tabs exists, loading from localStorage and migrating the old
    // single-script key. Safe to call repeatedly.
    _loadTabs() {
        if (this.tabs) return;
        let parsed = null;
        try { const raw = localStorage.getItem(TABS_KEY); if (raw) parsed = JSON.parse(raw); } catch (e) { /* ignore */ }
        if (parsed && Array.isArray(parsed.tabs) && parsed.tabs.length) {
            this.tabs = parsed.tabs.map((t) => ({name: String(t.name || "Script"), text: String(t.text || "")}));
            this.activeTab = clamp(parsed.activeTab | 0, 0, this.tabs.length - 1);
        } else {
            let old = null;
            try { old = localStorage.getItem(STORAGE_KEY); } catch (e) { /* ignore */ }
            this.tabs = [{name: "Script 1", text: old || DEFAULT_SCRIPT}];
            this.activeTab = 0;
        }
    }

    activeTabText() { this._loadTabs(); return this.tabs[this.activeTab]?.text ?? DEFAULT_SCRIPT; }

    // Copy the live textarea back into the active tab's stored text (the textarea
    // is the edit buffer for whichever tab is showing).
    syncActiveFromEditor() {
        this._loadTabs();
        const ta = this.editor && this.editor.textarea;
        if (ta && this.tabs[this.activeTab]) this.tabs[this.activeTab].text = ta.value;
    }

    saveTabs() {
        this._loadTabs();
        try { localStorage.setItem(TABS_KEY, JSON.stringify({tabs: this.tabs, activeTab: this.activeTab})); } catch (e) { /* ignore */ }
    }

    selectTab(i) {
        this._loadTabs();
        if (i < 0 || i >= this.tabs.length || i === this.activeTab) return;
        this.syncActiveFromEditor();
        this.activeTab = i;
        this._loadTabIntoEditor();
    }

    addTab() {
        this._loadTabs();
        this.syncActiveFromEditor();
        const n = this.tabs.length + 1;
        this.tabs.push({name: "Script " + n, text: "// New script\n"});
        this.activeTab = this.tabs.length - 1;
        this._loadTabIntoEditor();
    }

    removeTab(i) {
        this._loadTabs();
        if (this.tabs.length <= 1 || i < 0 || i >= this.tabs.length) return;
        this.syncActiveFromEditor();
        this.tabs.splice(i, 1);
        if (i < this.activeTab) this.activeTab--;
        else if (this.activeTab >= this.tabs.length) this.activeTab = this.tabs.length - 1;
        this._loadTabIntoEditor();
    }

    renameTab(i, name) {
        this._loadTabs();
        if (i < 0 || i >= this.tabs.length) return;
        this.tabs[i].name = name;
        this.saveTabs();
        this.editor?._refreshTabs();
    }

    // Load the active tab's text into the textarea and re-parse + redraw.
    _loadTabIntoEditor() {
        const ed = this.ensureEditor();
        if (ed.textarea) ed.textarea.value = this.tabs[this.activeTab].text;
        this.saveTabs();
        ed._refreshTabs();
        this.doParse();
    }

    // -----------------------------------------------------------------------
    // SCRIPT MODEL  (parse + queries — the language lives in scriptedVideo/)
    // -----------------------------------------------------------------------

    getScriptText() { return this.ensureEditor().getText(); }

    // A worker result can arrive after another edit or a sitch change.
    // Return null when superseded so callers can skip work on stale views.
    async parse() {
        const seq = ++this._parseSeq;
        // VideoOverlay is a dynamic pseudo-preset (look view sized to the witness
        // video's aspect, video stacked on top) resolved in _resolveLayout
        // runs the script in a sandboxed Worker (falls back in-process where no
        // Worker is available); resolves as a macrotask, so callers must not read
        // this.events/totalDuration until parse()'s promise settles.
        // other tabs by name, for the include command — the ACTIVE tab is
        // excluded (its live text is the script being parsed), so a
        // self-include reads as an unknown tab rather than recursing.
        // Tab names are user-editable with no uniqueness guard: a duplicated
        // name is poisoned to null so include() errors on the ambiguity
        // instead of silently running whichever duplicate came last.
        const tabsMap = {};
        (this.tabs || []).forEach((t, i) => {
            if (i === this.activeTab) return;
            tabsMap[t.name] = Object.prototype.hasOwnProperty.call(tabsMap, t.name) ? null : t.text;
        });
        const source = this.getScriptText();
        const r = await runScriptViaWorker(source,
            {viewPresets: {...((CustomManager && CustomManager.viewPresets) || {}), VideoOverlay: {}, photo: {}}, tabs: tabsMap});
        if (seq !== this._parseSeq) return null;
        // A half-typed JS line is a syntax error on every keystroke: keep showing
        // the last good timeline, just surface the error (and still save the text).
        if (!r.events.length && this.events.length && r.errors.some((m) => m.startsWith("syntax error"))) {
            this.parseErrors = r.errors;
            this._saveScript();
            return r.errors;
        }
        this.events = r.events;
        this._parsedScript = source;
        this.cameraBeats = r.cameraBeats;
        this.totalDuration = snapFrameEdge(r.totalDuration, this.outFps);
        this._timeMapRev = (this._timeMapRev || 0) + 1;   // recompile the time map
        this.parseErrors = r.errors;
        this._numLanes = r.numLanes;
        // validate set/show/hide targets against the live menus (the runner is
        // pure and can't) — bad paths get a line-tagged error and are skipped
        for (const e of this.events) {
            // Camera beats share these event objects. Make them, the time
            // map and the captions agree at a cut on an output frame.
            e.start = snapFrameEdge(e.start, this.outFps);
            if (!isSettingEvent(e) || e.invalid) continue;
            const res = sitrecAPI._resolveAnimatedControl(e.menu, e.path);
            if (!res.success) {
                e.invalid = true;
                this.parseErrors.push(`line ${e.line}: ${res.error}`);
            }
        }
        this._saveScript();
        return r.errors;
    }

    // Persist the scripts to localStorage, debounced — parse() runs on every
    // keystroke and there's no need to write the whole set each time. Keeps the
    // active tab's stored text in sync with the live textarea.
    _saveScript() {
        clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
            this.syncActiveFromEditor();
            this.saveTabs();
        }, 400);
    }

    // Map a scripted-time t (seconds) to a fractional sitch frame.
    //
    // This used to BE the mapping — one global straight line from the start of the script
    // to the end of the sitch. It is now a lookup into a compiled ScriptTimeMap, so a
    // script can hold, slow, freeze or replay a moment, and re-timing one shot no longer
    // re-times the others. Until shots declare explicit source windows the compiled map
    // is a single uniform segment, which is identical to the old line except that it now
    // honours Sit.aFrame/bFrame (the old one always spanned the whole sitch).
    //
    // The map rebuilds itself whenever its inputs change, so callers need do nothing.
    sitFrameAt(t) {
        return this.timeMap().frameAt(t);
    }

    // Source frames per screen second at t: 0 while frozen, negative if reversed.
    // Commands wanting PLAYBACK velocity (rather than the world tangent at a frame) must
    // scale the per-source-frame tangent by this, so a frozen shot has zero velocity and
    // a reversed one points backwards along the track (the follow/ride lead, for example).
    sitFrameRateAt(t) {
        return this.timeMap().rateAt(t);
    }

    // The compiled map, rebuilt on demand when the script or the sitch's length/in-out
    // points have changed since it was last built.
    timeMap() {
        const frames = (Sit && Sit.frames) ? Sit.frames : 1;
        const aFrame = Sit ? Sit.aFrame : undefined;
        const bFrame = Sit ? Sit.bFrame : undefined;
        const k = this._timeMapKey;
        if (!this._timeMap || !k
            || k.frames !== frames || k.dur !== this.totalDuration
            || k.a !== aFrame || k.b !== bFrame || k.rev !== this._timeMapRev) {
            this._timeMap = this._buildTimeMap(frames, aFrame, bFrame);
            this._timeMapKey = {frames, dur: this.totalDuration, a: aFrame, b: bFrame,
                rev: this._timeMapRev};
        }
        return this._timeMap;
    }

    // Compile the shots' declared world windows into the map.
    //
    // Every shot that occupies screen time must declare one (`& world a..b`). There is
    // deliberately no implicit default: deriving an omitted window from neighbouring
    // shots is exactly the hidden cursor that made editing non-local in the first place.
    // Zero-duration beats are snaps — they consume no screen time, so they need nothing.
    //
    // Missing or bad windows become parse errors and we fall back to the uniform map, so
    // the editor still previews something while it tells you what to fix.
    _buildTimeMap(frames, aFrame, bFrame) {
        const beats = (this.cameraBeats || []).filter(b => b.dur > 0);
        const uniform = () => uniformTimeMap(this.totalDuration, frames, aFrame, bFrame);
        if (beats.length === 0) return uniform();

        // a `world` marker belongs to the shot it starts with
        const windows = (this.events || []).filter(e => e.type === "world" && !e.invalid);
        if (windows.length === 0) return uniform();     // no windows declared at all yet

        const withWindows = beats.map(b => {
            const w = windows.find(e => Math.abs(e.start - b.start) < 1e-6);
            return {
                start: b.start, dur: b.dur, id: b.camId,
                label: `${b.type} at ${b.start}s`,
                source: w ? {from: w.from, to: w.to} : undefined,
            };
        });

        const {map, errors} = compileTimeMap(withWindows, {
            frames, fps: (Sit && Sit.fps) ? Sit.fps : 30,
            startTimeMS: Date.parse(Sit && Sit.startTime ? Sit.startTime : 0) || 0,
            tzOffsetMinutes: (GlobalDateTimeNode?.timeZoneOffset ?? 0) * 60,
        });

        if (!map) {
            this.parseErrors = (this.parseErrors || []).concat(errors);
            return uniform();
        }
        return map;
    }

    // the view event active at time t (last view cut at or before t), or null
    _activeViewEventAt(t) {
        let ev = null;
        for (const e of this.events) {
            if (e.type === "view" && e.start <= t + 1e-6) ev = e;
        }
        return ev;
    }

    // The witness video's aspect, fit ("contain") inside the output frame —
    // look view sized to the video aspect with the video stacked on top of it
    // (insertion order = draw order, so video composites over the look view).
    _videoOverlayLayout() {
        const vd = NodeMan.get("video", false)?.videoData;
        const frameAR = this.outW / this.outH;
        const ar = (vd && vd.videoWidth && vd.videoHeight) ? vd.videoWidth / vd.videoHeight : frameAR;
        let left = 0, top = 0, width = 1, height = 1;
        if (ar < frameAR) { width = ar / frameAR; left = (1 - width) / 2; }
        else if (ar > frameAR) { height = frameAR / ar; top = (1 - height) / 2; }
        return {
            lookView: {left, top, width, height},
            video: {left, top, width, height},
        };
    }

    // The witness photo (video) letterboxed to its own aspect, stacked on top of
    // the full-frame main (3D) view — the `view photo` shortcut. Draw order =
    // insertion order, so the photo composites over the 3D; fade the video in/out
    // to dissolve to/from the real photo.
    _photoOverlayLayout() {
        const vd = NodeMan.get("video", false)?.videoData;
        const frameAR = this.outW / this.outH;
        const ar = (vd && vd.videoWidth && vd.videoHeight) ? vd.videoWidth / vd.videoHeight : frameAR;
        let left = 0, top = 0, width = 1, height = 1;
        if (ar < frameAR) { width = ar / frameAR; left = (1 - width) / 2; }
        else if (ar > frameAR) { height = frameAR / ar; top = (1 - height) / 2; }
        return {
            mainView: {left: 0, top: 0, width: 1, height: 1},   // 3D, full frame, underneath
            video: {left, top, width, height},                  // witness photo on top
        };
    }

    // resolve one view event to a layout (dynamic pseudo-presets first)
    _resolveLayout(e) {
        if (e && e.preset === "VideoOverlay") return this._videoOverlayLayout();
        if (e && e.preset === "photo") return this._photoOverlayLayout();
        const layout = layoutForViewEvent(e, CustomManager && CustomManager.viewPresets);
        return layout && Object.keys(layout).length ? layout
            : {[VIEW_MAP[this.defaultView].viewId]: {left: 0, top: 0, width: 1, height: 1}};
    }

    // The concrete layout at time t: {viewId: {left,top,width,height}} with rects
    // as fractions of the output frame. Resolves single views, named presets
    // (CustomManager.viewPresets, looked up live), explicit layout objects, and
    // dynamic pseudo-presets; falls back to the default view full-frame. A view
    // event with a duration is an animated transition: rects tween from the
    // previous layout, views being left behind hold their rect (drawn on top)
    // until the transition completes.
    activeLayoutAt(t) {
        const evs = [];
        for (const e of this.events) {
            if (e.type === "view" && e.start <= t + 1e-6) evs.push(e);
        }
        const cur = evs[evs.length - 1] || null;
        const L1 = this._resolveLayout(cur);
        if (cur && cur.dur > 0 && t < cur.start + cur.dur) {
            const L0 = this._resolveLayout(evs[evs.length - 2] || null);
            const f = smooth(clamp((t - cur.start) / cur.dur, 0, 1));
            const out = {};
            for (const id of Object.keys(L1)) {
                const a = L0[id] || L1[id];   // not in the old layout → appears in place
                const b = L1[id];
                out[id] = {
                    left: a.left + (b.left - a.left) * f,
                    top: a.top + (b.top - a.top) * f,
                    width: a.width + (b.width - a.width) * f,
                    height: a.height + (b.height - a.height) * f,
                };
            }
            for (const id of Object.keys(L0)) {
                if (!out[id]) out[id] = {...L0[id]};   // leaving views hold (drawn on top)
            }
            return out;
        }
        return L1;
    }

    // scripted opacity of a view at time t — fade events chain; 1 if untouched
    viewOpacityAt(viewId, t) {
        const fades = this.events.filter((e) => e.type === "fade" && e.viewId === viewId)
            .sort((a, b) => a.start - b.start);
        let val = 1;
        for (const e of fades) {
            if (t >= e.start + e.dur - 1e-6) { val = e.to; continue; }
            if (t >= e.start - 1e-6) {
                const f = smooth(clamp((t - e.start) / Math.max(e.dur, 1e-6), 0, 1));
                return val + (e.to - val) * f;
            }
            break;
        }
        return val;
    }

    // the current timed event on a (1-based) script line, or null
    _eventOnLine(line1) {
        if (!this.events) return null;
        return this.events.find((e) => e.line === line1 && e.dur > 0) || null;
    }

    // any event on a (1-based) script line (incl. zero-duration view lines), or null
    _anyEventOnLine(line1) {
        if (!this.events) return null;
        return this.events.find((e) => e.line === line1) || null;
    }

    selectEvent(e, {fromEditor = false} = {}) {
        this._selectedEventLine = e && e.line ? e.line : null;
        this._selectedEventType = e && e.type ? e.type : null;
        this._selectedEventIndex = e ? this.events.indexOf(e) : -1;
        this._selectedFromEditor = !!e && fromEditor;
        this.editor?.updateSelectionDetails();
        this.editor?._renderBackdrop();
        this.timeline?.draw();
    }

    selectedEvent() {
        if (!this._selectedEventLine || !this.events) return null;
        // Loops can emit a whole sequence on the same line. Keep the clicked
        // block across a reparse if it still belongs to that command.
        const selected = this.events[this._selectedEventIndex];
        if (selected?.line === this._selectedEventLine && selected.type === this._selectedEventType) return selected;
        return this.events.find((e) => e.line === this._selectedEventLine
            && (!this._selectedEventType || e.type === this._selectedEventType))
            || this.events.find((e) => e.line === this._selectedEventLine)
            || null;
    }

    // the duration number token of an event, as an editor hover descriptor
    _durTokenForEvent(e) {
        const s = e && e.spans && e.spans.dur;
        if (!s) return null;
        const lt = (this.getScriptText().split("\n")[e.line - 1]) || "";
        return {line: e.line - 1, start: s.start, end: s.end, text: lt.slice(s.start, s.end)};
    }

    // -----------------------------------------------------------------------
    // CAMERA  (computation lives in ScriptCameraEngine.js)
    // -----------------------------------------------------------------------

    // Capture per-beat params and start/end poses. Must be called after parse and
    // before preview/render so the cameras' "current" pose is the start point.
    prepare() {
        this._people?.dispose();
        this._people = this.events.some(e => e.type === "person") ? new ScriptPeople(this.events) : null;
        this._mapLayers?.dispose();
        this._mapLayers = this.events.some(e => e.type === "mapOverlay" || e.type === "trackPath")
            ? new ScriptMapLayers(this.events) : null;
        if (this._previewing) this._syncScriptSettings(this.events);
        prepareEvents(this.events, this.defaultView, (t) => this.sitFrameAt(t));
    }

    // Compute {camId, pose} at scripted time t. Returns null if no camera beats.
    computeCamera(t) { return computeCamera(this.cameraBeats, t, (tt) => this.sitFrameAt(tt)); }

    // Capture the main view's CURRENT (free-fly) camera as a `moveto` line that
    // reproduces it exactly — so you author by flying the real camera, then click
    // Capture, instead of typing and guessing bearing/distance/elevation. Returns
    // the line string, or null if the camera isn't available.
    captureCurrentView() {
        const pose = poseFromCamNode("mainCamera");
        if (!pose) return null;
        const fmt = (ecef) => {
            const lla = ECEFToLLAVD_radii(ecef);
            return `${lla.x.toFixed(6)},${lla.y.toFixed(6)},${lla.z.toFixed(1)}`;
        };
        return `moveto ${fmt(pose.position)} 3 ${fmt(pose.lookTarget)}`;
    }

    // Measure every shot against the cinematic rules (ScriptCinematics.js) and return the
    // findings. Pure measurement — nothing here moves a camera. Intended both for the
    // author (a "check my edit" button) and for an agent, which can otherwise only judge
    // framing by taking screenshots and eyeballing them.
    checkCinematics(samplesPerShot = 12) {
        const beats = (this.cameraBeats || []).filter(b => b.dur > 0);
        const shots = [];
        const lights = this._lightBillboards();
        let prevWasSnap = true;             // the first shot is a cut from nothing

        for (const b of beats) {
            const target = b.lookAt || b.target;
            const box = this._targetBox(target);
            const fallbackRadius = box ? 0 : this._targetRadius(target);
            const samples = [];
            // Sample over [start, end) with the LAST sample just inside the end, not a
            // whole interval short of it. A shot still moving when it ends — a push-in is
            // usually closing fastest at its last frame — otherwise reports the framing it
            // had an interval earlier, which for the zoom that opens the Coyne script read
            // 4.7% of frame where the shot actually lands on 11%. Sampling AT the end is
            // wrong the other way: there computeCamera already belongs to the next shot.
            const eps = Math.min(1e-3, b.dur * 1e-3);
            const n = Math.max(2, samplesPerShot);
            for (let i = 0; i < n; i++) {
                const t = b.start + ((b.dur - eps) * i) / (n - 1);
                const cam = this._smoothedCamera(t);
                const sf = this.sitFrameAt(t);
                const tp = target ? targetPos(target, sf) : null;
                if (!cam || !tp) continue;

                const toTarget = tp.clone().sub(cam.pose.position);
                const dist = toTarget.length();
                const aim = cam.pose.lookTarget.clone().sub(cam.pose.position);
                const fov = cam.pose.fov || 30;
                // What the viewer sees is the LARGER of the hull's silhouette and any glow
                // attached to it: Sitrec floors a light billboard's angular size, so a lit
                // subject stays readable at any range and measuring only the hull would
                // report a speck where the frame shows a lamp.
                const hullAng = box
                    ? this._angularRadius(box, tp, cam.pose.position)
                    : Math.asin(Math.min(1, fallbackRadius / dist));
                const lightR = this._lightRadiusAt(lights, tp, sf, dist, fov);
                const angRadius = Math.max(hullAng, Math.asin(Math.min(1, lightR / dist)));
                samples.push({
                    t, fov,
                    sizeFrac: sizeFractionFromAngle(angRadius, fov),
                    // The subject's CENTRE must be in frame, not merely some part of it.
                    // Passing its radius here asks "does any of it clip the frustum",
                    // which passes a shot with the subject half off the bottom edge — and
                    // that is exactly what a 12-degree follow shot rendered. Whether the
                    // subject is too big for the frame is the OVER_FRAMED rule's job.
                    inFrame: sphereInFrustum(aim, cam.pose.up, toTarget, 0, fov,
                        this._frameAspectAt(t, b.viewId)),
                    aim: {x: aim.x, y: aim.y, z: aim.z},
                });
            }
            shots.push({
                shot: {label: `${b.type} ${target ?? ""} @${b.start}s`.trim(), kind: b.type,
                    intent: this._declaredIntentFor(b),
                    screenIn: b.start, screenOut: b.start + b.dur},
                samples, isCut: prevWasSnap,
            });
            prevWasSnap = false;
        }

        // a zero-duration beat between shots is a snap, i.e. a cut into the next shot
        for (const b of (this.cameraBeats || [])) {
            if (b.dur > 0) continue;
            const next = shots.find(s => Math.abs(s.shot.screenIn - b.start) < 1e-6);
            if (next) next.isCut = true;
        }

        return checkScript(shots);
    }

    // The ORIENTED box of a script target: three half-extent vectors in world space, so a
    // subject can be measured as the shape it is rather than as the sphere that contains
    // it. Returns null when the target has no 3D object (a "lat,lon,alt" literal, say).
    //
    // A sphere is the length of the longest thing in the object whichever way you look at
    // it, and craft are long: 155 m directly behind a 12 m helicopter, the sphere claims
    // 39% of frame height where the render shows 14%, because what faces the camera is the
    // 3 m cross-section. Nor is the object's LENGTH axis knowable by convention — the Huey
    // model runs along local Z and the object's procedural capsule along local X, which is
    // also across its own flight path, so a heading taken from the motion foreshortens a
    // subject the render shows broadside.
    //
    // The half-extents come from the object's own bounds in its own space, and the axes
    // from its live world matrix, so the measurement follows the rotation the scene is
    // actually drawing. Two consequences worth knowing: run the check on a SETTLED scene
    // (before a GLB resolves every object reports the same placeholder bounds), and the
    // orientation is the one currently rendered rather than one sampled per frame — which
    // is right for a subject holding an attitude and approximate for one rolling through
    // the shot.
    _targetBox(target) {
        for (const id of this._targetIds(target)) {
            const n = NodeMan.get(id, false);
            const obj = n && n._object;
            if (!obj || !obj.matrixWorld) continue;
            obj.updateWorldMatrix(true, true);
            const toLocal = obj.matrixWorld.clone().invert();
            const local = new Box3();
            obj.traverse((c) => {
                if (!c.isMesh || !c.geometry) return;
                if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
                if (!c.geometry.boundingBox) return;
                const b = c.geometry.boundingBox.clone();
                b.applyMatrix4(new Matrix4().multiplyMatrices(toLocal, c.matrixWorld));
                local.union(b);
            });
            if (local.isEmpty()) continue;
            const h = local.getSize(new Vector3()).multiplyScalar(0.5);
            const m = obj.matrixWorld.elements;
            return [
                new Vector3(m[0], m[1], m[2]).multiplyScalar(h.x),
                new Vector3(m[4], m[5], m[6]).multiplyScalar(h.y),
                new Vector3(m[8], m[9], m[10]).multiplyScalar(h.z),
            ];
        }
        return null;
    }

    // The node ids a target may stand for, in the order its 3D object is most likely
    // found. Resolved through the same alias table as targetPos, so `zoom object` measures
    // traverseObject — the node the camera is actually pointed at — instead of falling
    // through to the nominal radius because no node is literally called "object".
    _targetIds(target) {
        if (!target) return [];
        return targetNames(target).flatMap(n => [n + "_ob", n, "Track_" + n]);
    }

    // Angular RADIUS of that box seen from `camPos` with its centre at `centre`: the
    // largest angle any corner subtends off the line of sight. This is the silhouette the
    // frame has to hold, and it needs no assumption about which way the model is built.
    _angularRadius(box, centre, camPos) {
        const axis = centre.clone().sub(camPos);
        const dist = axis.length();
        if (!(dist > 0)) return 0;
        axis.multiplyScalar(1 / dist);
        let worst = 0;
        for (let i = 0; i < 8; i++) {
            const c = centre.clone()
                .addScaledVector(box[0], (i & 1) ? 1 : -1)
                .addScaledVector(box[1], (i & 2) ? 1 : -1)
                .addScaledVector(box[2], (i & 4) ? 1 : -1)
                .sub(camPos);
            const along = c.dot(axis);
            const across = Math.sqrt(Math.max(0, c.lengthSq() - along * along));
            const ang = Math.atan2(across, along);
            if (ang > worst) worst = ang;
        }
        return worst;
    }

    // Fallback radius when a target has no 3D object to measure.
    _targetRadius(target) {
        for (const id of this._targetIds(target)) {
            const n = NodeMan.get(id, false);
            const r = n && n.cachedBoundingSphere && n.cachedBoundingSphere.radius;
            if (r > 0) return r;
        }
        return 10;    // a nominal aircraft-sized 10 m — better to measure something
    }

    // Every visible light billboard in the scene, gathered ONCE per check.
    // `size` is the billboard plane's world size before the distance boost; it comes from
    // the geometry rather than the node's live scale, which holds whatever the last
    // rendered camera happened to need.
    //
    // `owner` is what the light is attached to, since a light node has no position of its
    // own to sample. Ids come in two shapes — "Craft_ob_SomeLight" and "Craft_PointLight" —
    // and a light whose owner cannot be named is dropped rather than guessed at: asking
    // for the position of the light's own id walks back into the light node, whose p() is
    // not implemented and asserts.
    _lightBillboards() {
        const out = [];
        NodeMan.iterate((id, n) => {
            if (!n || !n.light || n.lightVisible === false) return;
            const owner = id.replace(/_ob_.*$/, "").replace(/_[A-Za-z]*Light$/, "");
            if (!owner || owner === id) return;
            const g = n._object && n._object.geometry;
            const size = (g && g.parameters && g.parameters.width > 0)
                ? g.parameters.width : (n.light.intensity || 0) / 100;
            if (size > 0) out.push({owner, size});
        });
        return out;
    }

    // World radius of the largest light billboard belonging to whatever is at `pos`, as
    // it would be drawn from `distance` through a `fovDeg` lens — 0 if there is none.
    //
    // This mirrors CNode3DLight.preRender's boostScale, which grows the billboard with
    // distance so that its angular radius is atan(1.25/D) + 0.005·fov: a floor of half a
    // percent of the frame, whatever the range. Reproducing it here means a lit subject is
    // MEASURED rather than exempted — a beacon 13 km away is correctly a readable point of
    // light, while a close-up that lands on a dim hull is still called under-framed.
    //
    // A light counts as belonging to the subject when it is close enough to share its part
    // of the frame, not within a fixed radius: a craft's lights are often separate tracked
    // objects with their own ids, and the distance at which one reads as "on" the subject
    // scales with how far away the whole thing is.
    _lightRadiusAt(lights, pos, sf, distance, fovDeg) {
        if (!lights.length || !pos || !(distance > 0) || !(fovDeg > 0)) return 0;
        const fovRad = fovDeg * Math.PI / 180;
        const withinM = Math.max(2 * distance * Math.tan(fovRad / 2) * 0.05, 5);
        let best = 0;
        for (const L of lights) {
            const p = targetPos(L.owner, sf);
            if (!p || p.distanceTo(pos) > withinM) continue;
            // The whole billboard, not just the shader's hard core: the falloff around it
            // is the glow, and the glow is what the viewer sees. At 22.7 km the Coyne
            // object's bow light comes to about 2% of frame height, which is the ~20-pixel
            // blob the render actually shows, against 0.38% for the hull it is bolted to.
            const boosted = (2 * distance / 5)
                * Math.tan(Math.atan(1.25 / distance) + 0.005 * fovRad);
            best = Math.max(best, boosted * L.size / 2);
        }
        return best;
    }

    // Aspect ratio of the pane this beat's camera is drawn into at time t. The frustum is
    // a rectangle, not a cone, and a 16:9 pane is nearly twice as wide as it is tall — so
    // measuring "in frame" against the vertical fov alone rejects most of the picture.
    _frameAspectAt(t, viewId) {
        const frameAR = (this.outW > 0 && this.outH > 0) ? this.outW / this.outH : 16 / 9;
        const rect = viewId && this.activeLayoutAt(t)[viewId];
        if (!rect || !(rect.width > 0) || !(rect.height > 0)) return frameAR;
        return frameAR * (rect.width / rect.height);
    }

    // The `& intent feature|establish` attached to this shot, or undefined to let the
    // rules infer it. Matched by start time, the same way `world` windows attach.
    _declaredIntentFor(beat) {
        let found;
        for (const e of (this.events || [])) {
            if (e.type === "intent" && !e.invalid && Math.abs(e.start - beat.start) < 1e-6) {
                found = e.intent;
            }
        }
        return found;
    }

    // Apply the menu settings in effect at scripted time t: for each touched
    // control, the latest set/show/hide at or before t — or its pre-preview
    // snapshot if none has fired yet (so scrubbing backwards un-does them).
    // Only actually calls the API when a value changes (onChange can be costly).
    applySettingsForTime(t) {
        if (!this._settingEvents || this._settingEvents.length === 0) return;
        const want = new Map(this._settingSnapshots);
        for (const e of this._settingEvents) {
            if (!e.invalid && e.start <= t + 1e-6) {
                want.set(e._key, {menu: e.menu, path: e.path, value: e.value});
            }
        }
        for (const [key, s] of want) {
            if (this._appliedSettings.get(key) !== s.value) {
                this._appliedSettings.set(key, s.value);
                sitrecAPI._setAnimatedMenuValue(s.menu, s.path, s.value);
            }
        }
    }

    // The camera at time t, temporally SMOOTHED so the path is continuous and
    // drone-like (no stop-at-every-beat, no follow jitter). Weighted-average the
    // raw poses over [t-W, t+W]; the model is deterministic so sampling ahead is
    // free. Falls back to the raw pose when smoothing is off or degenerate.
    _smoothedCamera(t) {
        const base = this.computeCamera(t);
        const W = this.cameraSmoothing || 0;
        // Map moves interpolate their own bearing, scale and focal point.
        // Preserve their horizontal up vector at the nadir and projection.
        if (!base || W <= 0 || base.pose.mapView || base.pose.phoneView) return base;
        const N = 4;
        // Never average ACROSS a cut. Sampling both sides of a snap blends two unrelated
        // poses, which turns a hard cut into a whip: measured at 561°/s across a cut whose
        // shots either side are both calm 4°/s moves. Clamping the window to the current
        // continuous run leaves gliding motion untouched (the clamp only binds within W of
        // a cut) while letting a cut actually be a cut.
        const [runStart, runEnd] = this._continuousRunAt(t);
        const pos = new Vector3(), look = new Vector3();
        let centeredTarget = base.centeredTarget;
        let fov = 0, wsum = 0;
        for (let i = -N; i <= N; i++) {
            // half-open at the top: AT the cut time computeCamera already returns the
            // NEXT shot's pose, so including it samples across the very cut we segmented
            const tt = clamp(t + (i / N) * W, runStart, runEnd - 1e-4);
            const r = this.computeCamera(tt);
            if (!r || r.camId !== base.camId) continue;
            if (r.centeredTarget !== centeredTarget) centeredTarget = null;
            const x = i / N, wt = Math.exp(-2 * x * x);   // gaussian-ish weights
            pos.addScaledVector(r.pose.position, wt);
            look.addScaledVector(r.pose.lookTarget, wt);
            fov += r.pose.fov * wt; wsum += wt;
        }
        if (wsum <= 0) return base;
        pos.multiplyScalar(1 / wsum); look.multiplyScalar(1 / wsum);
        if (centeredTarget) {
            // Smooth the camera offset around the subject. Averaging its
            // world position makes it drift through the frame near cuts.
            pos.sub(look).add(base.pose.lookTarget);
            look.copy(base.pose.lookTarget);
        }
        const clamped = this._clampAboveGround(pos);
        return {camId: base.camId, pose: {position: clamped, up: getLocalUpVector(clamped), lookTarget: look, fov: fov / wsum}};
    }

    // Screen times at which the camera CUTS. A zero-duration camera beat (`from X 0 …`)
    // is a snap to a new pose, so it bounds the continuous runs either side of it.
    _cutTimes() {
        if (this._cutTimesCache && this._cutTimesRev === this._timeMapRev) return this._cutTimesCache;
        const cuts = new Set([0, this.totalDuration]);
        for (const b of (this.cameraBeats || [])) if (!(b.dur > 0)) cuts.add(b.start);
        this._cutTimesCache = Array.from(cuts).sort((a, b) => a - b);
        this._cutTimesRev = this._timeMapRev;
        return this._cutTimesCache;
    }

    // The continuous run [start, end] containing t — the span the camera glides through
    // without cutting.
    // The boundary must be the one computeCamera uses, with NO tolerance: at exactly the
    // cut time the next shot's beat is already the active one, and just before it the
    // previous shot still is. A tolerance here puts a timestamp a microsecond before a cut
    // into the run AFTER it, so the smoothing window is clamped to the wrong side and
    // averages across the very cut it exists to preserve.
    _continuousRunAt(t) {
        let lo = 0, hi = this.totalDuration;
        for (const c of this._cutTimes()) {
            if (c <= t) lo = c;
            else { hi = c; break; }
        }
        return [lo, hi];
    }

    // Keep an ECEF camera position at least groundClearance metres above the
    // terrain (so a low/underground move never clips through the ground).
    _clampAboveGround(pos) {
        if (!(this.groundClearance > 0)) return pos;
        try {
            const lla = ECEFToLLAVD_radii(pos);
            const minAlt = elevationAtLL(lla.x, lla.y) + this.groundClearance;
            if (lla.z < minAlt) return LLAToECEF(lla.x, lla.y, minAlt);
        } catch (e) { /* terrain not ready — leave as-is */ }
        return pos;
    }

    // Classify an output render frame for 3D-tiles LOD handling:
    //   "warmup"     = first frame OR a cut (view change / camera snap / big jump):
    //                  the renderer settles fully at best LOD with NO fade (a crisp
    //                  keyframe — no half-faded tiles popping in at the cut).
    //   "continuous" = inside a continuous move: stream tiles + play the LOD
    //                  cross-fade so LOD swaps don't pop.
    classifyRenderFrame(i, t, dt) {
        if (i <= 0) return "warmup";
        const tp = Math.max(0, t - dt);
        // a view cut: the active view event changed identity...
        if (this._activeViewEventAt(t) !== this._activeViewEventAt(tp)) return "warmup";
        // ...or a view became newly visible (e.g. main re-appears after a look segment)
        const now = this.activeLayoutAt(t), prev = this.activeLayoutAt(tp);
        for (const id in now) if (!(id in prev)) return "warmup";
        // a zero-duration camera beat (a flyto/from/moveto secs 0 SNAP) starts this frame
        for (const b of this.cameraBeats) {
            if (b.dur === 0 && b.start > tp + 1e-6 && b.start <= t + 1e-6) return "warmup";
        }
        // catch-all: a large camera position jump (overlapping-beat handoff / any snap)
        const a = this._smoothedCamera(t), c = this._smoothedCamera(tp);
        if (a && c && a.pose.position.distanceTo(c.pose.position) > this.cutJumpThreshold) return "warmup";
        return "continuous";
    }

    // apply the scripted camera for time t. We only drive mainCamera; lookCamera is
    // left to its own controllers so the look view stays matched to the witness video.
    applyCameraForTime(t) {
        this._mapLayers?.update(t);
        this._people?.update(t, this.sitFrameAt(t));
        const r = this._smoothedCamera(t);
        if (!r || r.camId !== "mainCamera") return;
        const camNode = NodeMan.get(r.camId, false);
        if (camNode?.camera) {
            this._phoneView = r.pose.phoneView;
            if (this._phoneView) {
                // A normal 1 m near plane would cut the phone away.
                this._savedPhoneNear ??= camNode.camera.near;
                camNode.camera.near = Math.min(this._savedPhoneNear, .003);
            } else if (this._savedPhoneNear !== undefined) {
                camNode.camera.near = this._savedPhoneNear;
                this._savedPhoneNear = undefined;
            }
            if (r.pose.mapView || this._phoneView) camNode.scriptProjection = r.pose.mapView ?? this._phoneView;
            else if (camNode.scriptProjection) delete camNode.scriptProjection;
            applyPoseToCam(camNode, r.pose);
        }
    }

    // -----------------------------------------------------------------------
    // TEXT OVERLAY (drawn directly to a 2D context, same for live & render)
    // -----------------------------------------------------------------------

    // Clicking a caption seeks to the first frame of its fade. While paused,
    // show it at full opacity there. The caret can stay on that line when
    // scrubbing elsewhere, so every caption still has to be active at t.
    _drawTexts(ctx, w, h, t, forceLine = -1) {
        if (this._mapLayers) this._mapLayers.draw(ctx, w, h, t, this.activeLayoutAt(t).mainView);
        if (this._people) this._people.draw(ctx, w, h, t, this.activeLayoutAt(t).mainView, this._phoneView);
        // collect captions active at t (stack multiple concurrent ones upward)
        const active = [];
        for (const e of this.events) {
            if (e.type !== "text" || !e.text) continue;
            if (t < e.start || t >= e.start + e.dur) continue;
            const forced = e.line === forceLine;
            const fade = 0.5;
            const upRamp = Math.min(1, (t - e.start) / fade);
            const dnRamp = Math.min(1, (e.start + e.dur - t) / fade);
            const alpha = forced ? 1 : clamp(Math.min(upRamp, dnRamp), 0, 1);
            if (alpha > 0) active.push({e, alpha});
        }
        // Long captions never clip: word-wrap to at most 3 lines at the base
        // size, then shrink the font until the wrapped block fits the width.
        const basePx = Math.round(h * 0.055);
        const maxWidth = w * 0.92;
        const laid = active.map(({e, alpha}) => {
            const {lines, px} = this._layoutCaption(ctx, e.text, basePx, maxWidth);
            return {lines, px, alpha, lineH: px * 1.3};
        });
        // stack upward from the bottom anchor — the LAST active caption's last
        // line sits at 0.85h (same anchor as the old single-line behavior)
        let anchor = h * 0.85;
        for (let i = laid.length - 1; i >= 0; i--) {
            const L = laid[i];
            ctx.save();
            ctx.globalAlpha = L.alpha;
            ctx.font = `bold ${L.px}px sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = Math.max(2, L.px * 0.14);
            ctx.strokeStyle = "rgba(0,0,0,0.85)";
            ctx.lineJoin = "round";
            ctx.fillStyle = "#ffffff";
            for (let j = L.lines.length - 1; j >= 0; j--) {
                const y = anchor - (L.lines.length - 1 - j) * L.lineH;
                ctx.strokeText(L.lines[j], w * 0.5, y);
                ctx.fillText(L.lines[j], w * 0.5, y);
            }
            ctx.restore();
            anchor -= L.lines.length * L.lineH;
        }
    }

    // Word-wrap `text` to fit maxWidth at basePx; if it needs more than 3 lines
    // (or is too wide), step the size down until it fits, floored at half the
    // base size. A single token wider than maxWidth (a long URL) is hard-broken
    // at character level, so no line can overflow; a caption that still needs
    // more than 3 lines at the floor keeps them all — captions may shrink or
    // stack higher, but never clip at the frame edge or drop words.
    _layoutCaption(ctx, text, basePx, maxWidth) {
        // measured character chunks for a token no word-wrap can fit
        const breakWord = (word) => {
            const chunks = [];
            let cur = "";
            for (const ch of word) {
                if (cur && ctx.measureText(cur + ch).width > maxWidth) { chunks.push(cur); cur = ch; }
                else cur += ch;
            }
            if (cur) chunks.push(cur);
            return chunks;
        };
        const wrapAt = (px) => {
            ctx.font = `bold ${px}px sans-serif`;
            const words = String(text).split(/\s+/).filter(Boolean)
                .flatMap((w) => ctx.measureText(w).width > maxWidth ? breakWord(w) : [w]);
            const lines = [];
            let cur = "";
            for (const word of words) {
                const tryLine = cur ? cur + " " + word : word;
                if (!cur || ctx.measureText(tryLine).width <= maxWidth) cur = tryLine;
                else { lines.push(cur); cur = word; }
            }
            if (cur) lines.push(cur);
            const widest = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
            return {lines, widest};
        };
        let px = basePx;
        let fit = wrapAt(px);
        while ((fit.lines.length > 3 || fit.widest > maxWidth) && px > basePx * 0.5) {
            px = Math.max(basePx * 0.5, px * 0.92);
            fit = wrapAt(px);
        }
        return {lines: fit.lines, px};
    }

    // -----------------------------------------------------------------------
    // LIVE PREVIEW
    // -----------------------------------------------------------------------

    _createOverlayCanvas() {
        // Share the panes' origin and stacking order, including when a sidebar
        // moves the entire scene. ViewMan keeps floating tools above this layer.
        const c = document.createElement("canvas");
        c.style.position = "absolute";
        c.style.pointerEvents = "none";
        ViewMan.container.appendChild(c);
        ViewMan.sceneOverlay = c;
        this._overlayCanvas = c;
    }

    _layoutOverlayCanvas() {
        const c = this._overlayCanvas;
        if (!c) return;
        const box = this._previewBox;
        const w = box?.bw ?? ViewMan.widthPx, h = box?.bh ?? ViewMan.heightPx;
        c.style.left = (box?.left ?? 0) + "px";
        c.style.top = (box ? box.menuHeight + box.top : ViewMan.topPx) + "px";
        c.style.width = w + "px"; c.style.height = h + "px";
        if (c.width !== Math.round(w)) c.width = Math.round(w);
        if (c.height !== Math.round(h)) c.height = Math.round(h);
    }

    // Use the same available area as CNodeView.updateWH. #Content includes
    // the menu bar, but ViewMan has already subtracted it and the dock.
    _computePreviewBox() {
        const {widthPx: W, heightPx: H, topPx: menuHeight, screenOffsetX} = ViewMan;
        const ar = this.outW / this.outH;
        let bw, bh;
        if (W / H > ar) { bh = H; bw = Math.round(H * ar); } else { bw = W; bh = Math.round(W / ar); }
        return {W, H, menuHeight, screenOffsetX, bw, bh, left: Math.round((W - bw) / 2), top: Math.round((H - bh) / 2)};
    }

    // A script can intentionally zoom by extending a view beyond the output
    // frame. Crop that excess without changing the camera's aspect or zoom.
    _clipPreviewView(v, box) {
        if (!v.div) return;
        const x = box.left - v.leftPx, y = box.menuHeight + box.top - v.topPx;
        const left = Math.max(0, x), top = Math.max(0, y);
        const right = Math.max(0, v.widthPx - x - box.bw);
        const bottom = Math.max(0, v.heightPx - y - box.bh);
        const saved = v.scriptClip?.saved ?? v.div.style.clipPath;
        v.scriptClip = {left, top, right, bottom, saved};
        v.div.style.clipPath = left || top || right || bottom
            ? `inset(${top}px ${right}px ${bottom}px ${left}px)` : saved;
    }

    // Apply a scripted layout ({viewId: rect}, rects as fractions of the output
    // frame) inside the 16:9 preview box — single views fill it, presets and
    // custom layouts subdivide it, everything else is hidden (matches the render).
    _applyPreviewLayout(layout) {
        const box = this._computePreviewBox();
        if (!(box.W > 0 && box.H > 0)) return;
        this._previewBox = box;
        // hide every root view not in the layout. Overlay children follow parents.
        this._previewHidden = this._previewHidden || [];
        ViewMan.iterate((vid, v) => {
            if (vid === "scriptEditor") return;   // the editor window stays open (and on top) during preview
            if (layout[vid]) return;
            if (v.overlayView && !v.separateVisibility) return;
            if (v.visible && typeof v.setVisible === "function") {
                // mainView/lookView restore via _savedViewRects; track the rest
                if (vid !== "mainView" && vid !== "lookView" && !this._previewHidden.includes(v)) {
                    this._previewHidden.push(v);
                }
                v.setVisible(false);
            }
        });
        for (const [vid, r] of Object.entries(layout)) {
            const v = NodeMan.get(vid, false);
            if (!v) continue;
            // first touch of a view outside the startPreview snapshot (e.g. the
            // video view): save its rect + visibility so stopPreview restores it
            if (this._savedViewRects && !this._savedViewRects.some((s) => s.v === v)) {
                this._savedViewRects.push({v, left: v.left, top: v.top, width: v.width, height: v.height,
                    visible: v.visible, z: v.div ? v.div.style.zIndex : undefined});
            }
            v.setVisible(true);
            v.left = (box.left + r.left * box.bw) / box.W;
            v.top = (box.top + r.top * box.bh) / box.H;
            v.width = (r.width * box.bw) / box.W;
            v.height = (r.height * box.bh) / box.H;
            v.updateWH();
            this._clipPreviewView(v, box);
        }
        // layout order = stacking order (e.g. VideoOverlay draws video over the
        // look view): scriptZ is a sort key ViewMan.updateZOrder respects
        let zi = 1;
        for (const vid of Object.keys(layout)) {
            const v = NodeMan.get(vid, false);
            if (v) v.scriptZ = zi++;
        }
        ViewMan.fullscreenView = null;
        ViewMan.computeEffectiveVisibility();
        ViewMan.updateDOMVisibility();
        ViewMan.updateZOrder();
        this._layoutOverlayCanvas();
    }

    // drive scripted view opacity (the fade command) on the previewed views
    _applyViewOpacities(layout, t) {
        if (!this._fadeTouched) this._fadeTouched = new Set();
        for (const vid of Object.keys(layout)) {
            const v = NodeMan.get(vid, false);
            if (!v || !v.div) continue;
            const o = this.viewOpacityAt(vid, t);
            if (o < 1 || this._fadeTouched.has(vid)) {
                this._fadeTouched.add(vid);
                v.div.style.opacity = o >= 1 ? "" : String(o);
            }
        }
    }

    // A preview can outlive the script it started with. Keep the original
    // values for shared controls and release any the new script no longer uses.
    _syncScriptSettings(events) {
        this._settingEvents = events
            .filter((e) => isSettingEvent(e) && !e.invalid)
            .sort((a, b) => a.start - b.start);
        const used = new Set();
        for (const e of this._settingEvents) {
            e._key = (e.menu || "") + "\u0000" + e.path;
            used.add(e._key);
        }
        // A new path can resolve to the same control as an old one.
        // Restore removed settings before taking any new snapshots.
        for (const [key, s] of this._settingSnapshots) {
            if (used.has(key)) continue;
            sitrecAPI._setAnimatedMenuValue(s.menu, s.path, s.value);
            this._settingSnapshots.delete(key);
            this._appliedSettings.delete(key);
        }
        for (const e of this._settingEvents) {
            if (this._settingSnapshots.has(e._key)) continue;
            const r = sitrecAPI._getAnimatedMenuValue(e.menu, e.path);
            if (r.success) this._settingSnapshots.set(e._key, {menu: e.menu, path: e.path, value: r.value});
            else e.invalid = true;
        }
    }

    // Only take over mainCamera. The look view keeps its witness camera controllers.
    _enterScriptedMode() {
        this._settingSnapshots = new Map();
        this._appliedSettings = new Map();
        this._syncScriptSettings(this.events);

        const disabledControllers = [];
        const savedVisible = {};
        const savedPreRender = {};
        const savedPostRender = {};
        const camIds = ["mainCamera"];
        for (const camId of camIds) {
            const camNode = NodeMan.get(camId, false);
            if (!camNode) continue;
            camNode.unlockCelestial?.();
            if (camNode.inputs) {
                for (const k in camNode.inputs) {
                    const inp = camNode.inputs[k];
                    if (inp && inp.isController && inp.enabled) { disabledControllers.push(inp); inp.enabled = false; }
                }
            }
        }
        // Disable 3D-tiles cross-fade. Its dithered LOD transition (fadeDuration)
        // is designed to be smoothed out by per-frame settling; during a continuous
        // scripted camera move (where we don't fully settle every frame for speed)
        // it is perpetually mid-fade, which shows as a flickering stipple in the
        // background. fadeDuration 0 makes LOD swaps instant (clean) instead.
        const fadeRestores = [];
        for (const entry of Object.values(NodeMan.list)) {
            const n = entry.data;
            if (n && n.fadePlugin && typeof n.fadePlugin.fadeDuration === "number") {
                fadeRestores.push([n.fadePlugin, n.fadePlugin.fadeDuration]);
                n.fadePlugin.fadeDuration = 0;
            }
        }

        // Only mainView is camera-scripted; lookView renders natively (witness match).
        const viewIds = ["mainView"];
        const savedControls = [];
        for (const viewId of viewIds) {
            const view = NodeMan.get(viewId, false);
            if (!view) continue;
            savedVisible[viewId] = view.visible;
            savedPreRender[viewId] = view.preRenderFunction;
            savedPostRender[viewId] = view.postRenderFunction;
            // re-apply our scripted camera right before this view renders
            view.preRenderFunction = () => this.applyCameraForTime(this._currentT);
            if (this._previewing) {
                // Editing or switching scripts can add paths or people without
                // restarting preview. Keep the hook for the whole preview and
                // check the current layers when the main frame is ready.
                view.postRenderFunction = () => {
                    savedPostRender[viewId]?.call(view);
                    if (this._previewing && (this._people?.activeAt(this._currentT) || this._mapLayers?.hasPathsAt(this._currentT))) {
                        this._drawPreviewOverlay(this._currentT, this._lastForceLine);
                    }
                };
            }
            if (view.controls) { savedControls.push([view, view.controls.enabled]); view.controls.enabled = false; }
        }
        // we still toggle visibility of both views, save lookView's
        const lookV = NodeMan.get("lookView", false);
        if (lookV) savedVisible["lookView"] = lookV.visible;
        const savedFullscreen = ViewMan.fullscreenView;

        return () => {
            this._people?.dispose();
            this._people = null;
            this._mapLayers?.dispose();
            this._mapLayers = null;
            const main = NodeMan.get("mainCamera", false);
            if (this._savedPhoneNear !== undefined && main?.camera) main.camera.near = this._savedPhoneNear;
            this._savedPhoneNear = undefined;
            this._phoneView = null;
            if (main?.scriptProjection) {
                delete main.scriptProjection;
                main.camera.updateProjectionMatrix();
            }
            for (const inp of disabledControllers) inp.enabled = true;
            for (const viewId of viewIds) {
                const view = NodeMan.get(viewId, false);
                if (!view) continue;
                // restore verbatim — CNodeView3D always has a preRenderFunction, and
                // substituting our own empty fn would change the view's default behaviour
                view.preRenderFunction = savedPreRender[viewId];
                view.postRenderFunction = savedPostRender[viewId];
                if (savedVisible[viewId] !== undefined) view.setVisible(savedVisible[viewId]);
            }
            if (lookV && savedVisible["lookView"] !== undefined) lookV.setVisible(savedVisible["lookView"]);
            for (const [view, en] of savedControls) if (view.controls) view.controls.enabled = en;
            for (const [fp, d] of fadeRestores) fp.fadeDuration = d;
            this._syncScriptSettings([]);
            ViewMan.fullscreenView = savedFullscreen;
            ViewMan.computeEffectiveVisibility();
            ViewMan.updateDOMVisibility();
        };
    }

    // Fully exit preview mode. Preview and render each save/restore overlapping
    // state (controllers, views, paused, subdivision, bottom timeline), so
    // entering one while another is active would stack restore closures out of
    // order — always reconcile through here before entering a mode.
    _exitAllModes() {
        this._previewRequest = null;
        if (this._previewing) this.stopPreview();
    }

    // Start the preview at startAt seconds; startPaused = true enters it holding
    // (the scrub path: whenever the scripted timeline is visible we ARE in
    // preview mode, just possibly paused).
    async startPreview(startAt = 0, startPaused = false) {
        this._exitAllModes();
        const request = this._previewRequest = {};
        await this.parse();
        // A later scrub or a return to the scene can supersede an async parse.
        if (this._previewRequest !== request) return;
        this._previewRequest = null;
        this.prepare();
        if (this.totalDuration <= 0) { this.setStatus("Nothing to preview (no timed commands)."); return; }

        this._previewing = true;
        this._previewPaused = !!startPaused;
        this._lastActiveLineKey = null;
        this._savedPaused = par.paused;
        par.paused = true;
        this._restore = this._enterScriptedMode();
        // Terrain LOD during preview: subdivision stays LIVE by default so
        // tiles stream in wherever the scripted camera goes — an
        // unconditionally frozen set leaves holes ("missing tiles") anywhere
        // the camera hadn't already looked before the preview started (e.g. a
        // freshly relocated scenario site). The old freeze — flicker-free
        // over already-loaded ground, at the cost of those holes — is still
        // available via the "Freeze Terrain (Preview)" quality knob.
        const tu = NodeMan.get("terrainUI", false);
        this._previewSavedSubdiv = tu ? tu.disableDynamicSubdivision : undefined;
        if (tu && this.freezeTerrainPreview) tu.disableDynamicSubdivision = true;
        this._createOverlayCanvas();
        this.timeline.showBottomStrip();   // scripted timeline replaces the normal frame slider
        this._lastLayoutKey = null;      // first tick always applies the layout
        this._fadeTouched = new Set();   // views whose DOM opacity we've scripted
        this._previewBox = null;
        // remember the views' on-screen rects + visibility so we can restore them
        this._savedViewRects = ["mainView", "lookView"].map(vid => {
            const v = NodeMan.get(vid, false);
            if (!v) return null;
            return {v, left: v.left, top: v.top, width: v.width, height: v.height,
                visible: v.visible, z: v.div ? v.div.style.zIndex : undefined};
        }).filter(Boolean);

        this._currentT = clamp(startAt, 0, Math.max(0, this.totalDuration - 1e-3));
        this._previewStart = performance.now() - this._currentT * 1000;
        this._lastTickT = null;
        const tick = () => {
            if (!this._previewing) return;
            // while dragging the playhead (or paused via space), hold the clock —
            // but still run one full update pass for the held time (so the right
            // view shows even if we paused before the first tick, and dragging
            // while paused updates the picture), then idle until t changes.
            const held = this.timeline._tlDragging || this._previewPaused;
            // Resizing the dock, window or sidebar can move the frame without
            // changing the script time or the current shot.
            const box = this._previewBox;
            const resized = !box || box.W !== ViewMan.widthPx || box.H !== ViewMan.heightPx
                || box.menuHeight !== ViewMan.topPx || box.screenOffsetX !== ViewMan.screenOffsetX;
            // While paused, skip the fade for an active caption under the caret.
            const forceLine = this._previewPaused ? this.editor.cursorLine1() : -1;
            let t;
            if (held) {
                this._previewStart = performance.now() - this._currentT * 1000;
                t = this._currentT;
                if (!resized && t === this._lastTickT && forceLine === this._lastForceLine) {
                    this._previewRAF = requestAnimationFrame(tick);
                    return;
                }
            } else {
                t = (performance.now() - this._previewStart) / 1000;
                if (t >= this.totalDuration) t = this.totalDuration;
                this._currentT = t;
            }
            this._lastTickT = t;
            this._lastForceLine = forceLine;

            // advance the world
            const sf = this.sitFrameAt(t);
            par.frame = sf;
            GlobalDateTimeNode?.update(sf);
            this.applySettingsForTime(t);

            // apply the on-screen layout whenever it changes (cuts AND animated
            // transitions, which produce a new blended layout every frame)
            const layout = this.activeLayoutAt(t);
            const lkey = JSON.stringify(layout);
            if (resized || lkey !== this._lastLayoutKey) {
                this._lastLayoutKey = lkey;
                this._applyPreviewLayout(layout);
            }
            this._applyViewOpacities(layout, t);

            // position the camera now (preRenderFunction will also re-apply)
            this.applyCameraForTime(t);

            // When drawing world-space paths, the main view's post-render
            // callback updates this canvas in step with the actual picture.
            if (!layout.mainView || !(this._people?.activeAt(t) || this._mapLayers?.hasPathsAt(t)) || !NodeMan.get("mainView", false)?.visible) {
                this._drawPreviewOverlay(t, forceLine);
            }

            this.timeline.draw();
            setRenderOne(true);

            // refresh the editor's yellow current-time line highlight when it changes
            const lk = this._activeLineKey(t);
            if (lk !== this._lastActiveLineKey) {
                this._lastActiveLineKey = lk;
                this.editor._renderBackdrop();
            }

            if (!held && t >= this.totalDuration) { this.stopPreview(); return; }
            this._previewRAF = requestAnimationFrame(tick);
        };
        this._previewRAF = requestAnimationFrame(tick);
        this.setStatus(startPaused
            ? `Preview paused at ${this._currentT.toFixed(1)}s (space to play)`
            : `Previewing… ${this.totalDuration.toFixed(1)}s`);
    }

    _drawPreviewOverlay(t, forceLine) {
        this._layoutOverlayCanvas();
        const oc = this._overlayCanvas;
        const ctx = oc.getContext("2d");
        ctx.clearRect(0, 0, oc.width, oc.height);
        this._drawTexts(ctx, oc.width, oc.height, t, forceLine);
    }

    // Space bar during preview (routed here by KeyBoardHandler): pause/resume.
    // The sim's own pause state is untouched — the script owns the clock.
    togglePreviewPause() {
        if (!this._previewing) return;
        this._previewPaused = !this._previewPaused;
        this.timeline.draw();
        this.setStatus(this._previewPaused
            ? `Preview paused at ${this._currentT.toFixed(1)}s (space to play)`
            : `Previewing… ${this.totalDuration.toFixed(1)}s`);
    }

    stopPreview() {
        if (!this._previewing) return;
        this._previewing = false;
        if (this._previewRAF) cancelAnimationFrame(this._previewRAF);
        this._previewRAF = null;
        if (ViewMan.sceneOverlay === this._overlayCanvas) ViewMan.sceneOverlay = null;
        this._overlayCanvas?.remove();
        this._overlayCanvas = null;
        const tu = NodeMan.get("terrainUI", false);
        if (tu) tu.disableDynamicSubdivision = this._previewSavedSubdiv;
        // restore the views' original rects + visibility (we resized/hid them for the 16:9 box)
        const rectRestored = new Set((this._savedViewRects || []).map((r) => r.v));
        if (this._savedViewRects) {
            for (const r of this._savedViewRects) {
                r.v.left = r.left; r.v.top = r.top; r.v.width = r.width; r.v.height = r.height;
                r.v.setVisible(r.visible);
                if (r.z !== undefined && r.v.div) r.v.div.style.zIndex = r.z;
                if (r.v.scriptClip) {
                    if (r.v.div) r.v.div.style.clipPath = r.v.scriptClip.saved;
                    delete r.v.scriptClip;
                }
                r.v.updateWH();
            }
            this._savedViewRects = null;
        }
        // clear any scripted view opacities (fade command)
        if (this._fadeTouched) {
            for (const vid of this._fadeTouched) {
                const v = NodeMan.get(vid, false);
                if (v && v.div) v.div.style.opacity = "";
            }
            this._fadeTouched = null;
        }
        // drop the scripted stacking order
        ViewMan.iterate((id, v) => { if (v.scriptZ) v.scriptZ = 0; });
        ViewMan.updateZOrder();
        // re-show the other root views (e.g. witness video) we hid for the preview;
        // a rect snapshot is authoritative, so skip views it already restored
        if (this._previewHidden) {
            for (const v of this._previewHidden) if (!rectRestored.has(v)) v.setVisible(true);
            this._previewHidden = null;
        }
        this._previewBox = null;
        ViewMan.computeEffectiveVisibility();
        ViewMan.updateDOMVisibility();
        this.timeline.hideBottomStrip();   // restore the normal frame slider
        if (this._restore) { this._restore(); this._restore = null; }
        if (this._savedPaused !== undefined) par.paused = this._savedPaused;
        this._hoverSeg = null; this._hoverNum = null;   // drop any hover from the bottom strip
        this._lastActiveLineKey = null;
        this.editor._renderBackdrop();                  // clear the current-time line highlight
        setRenderOne(true);
        this.timeline.draw();
        this.setStatus(`Ready — ${this.totalDuration.toFixed(1)}s, ${this.cameraBeats.length} beats`);
    }

    // -----------------------------------------------------------------------
    // OFFLINE RENDER (lives in ScriptRenderer.js)
    // -----------------------------------------------------------------------

    async renderVideo() { return renderScriptedVideo(this); }

    // -----------------------------------------------------------------------
    // UI plumbing
    // -----------------------------------------------------------------------

    drawTimeline() { this.timeline.draw(); }
    setStatus(text) { this.editor?.setStatus(text); }
    showWindow() { this.ensureEditor().show(); }
    hideWindow() { this.editor?.hide(); }
    toggleWindow() { this.ensureEditor().toggle(); }

    // The editor is a CNodeView, so it's disposed when the sitch reloads. Recreate it lazily
    // (registering a fresh 'scriptEditor' view, content built in its constructor) whenever it's
    // missing or has been disposed — the persistent manager outlives any single sitch.
    ensureEditor() {
        // The editor is a sitch-scoped CNodeView (disposed on reload). Reuse the registered view
        // if present (never double-register the id), (re)wire this manager into it, and build its
        // content lazily on first use.
        let ed = ViewMan.get("scriptEditor", false);
        if (!ed) ed = new CScriptEditorWindow(this);
        ed.sv = this;
        if (!ed._content) ed.build();
        this.editor = ed;
        return ed;
    }
    stopAll() { this._exitAllModes(); }

    // Author-facing WARNINGS (not hard errors) for the two silent footguns:
    // overlapping camera beats (they fight for the camera — only the latest-
    // starting one is seen) and targets that didn't resolve at prepare time (the
    // beat silently holds its start pose). Call after parse() + prepare().
    _computeWarnings() {
        const w = [...(this._mapLayers?.warnings ?? []), ...(this._people?.warnings ?? [])];
        for (const e of this.cameraBeats) {
            if (!e.invalid) continue;
            // a command can pin the blame precisely (e.g. ride's bad lookAt);
            // otherwise the generic "target didn't resolve" message applies
            if (e.invalidReason) w.push(`line ${e.line}: ${e.invalidReason} — beat holds still`);
            else if (e.target) w.push(`line ${e.line}: target "${e.target}" did not resolve — beat holds still`);
        }
        const timed = this.cameraBeats.filter((b) => b.dur > 0).slice().sort((a, b) => a.start - b.start);
        // Sorted by start, so the next beat suffices for one warning per overlap.
        for (let i = 1; i < timed.length; i++) {
            const a = timed[i - 1], b = timed[i];
            if (b.start >= a.start + a.dur - 1e-3) continue;
            w.push(`line ${a.line}: ${a.type} overlaps line ${b.line}'s ${b.type} — camera beats can't run together`);
        }
        return w;
    }

    async doParse() {
        const errs = await this.parse();
        if (errs === null) return;
        this.prepare();
        this.parseWarnings = this._computeWarnings();
        this._lastTickT = null;   // model changed → a paused preview tick must re-draw
        this.timeline.draw();
        this.editor._renderBackdrop();
        this.editor.updateSelectionDetails();
        if (errs.length) this.setStatus("⚠ " + errs[0] + (errs.length > 1 ? ` (+${errs.length - 1} more)` : ""));
        else if (this.parseWarnings.length) this.setStatus("⚠ " + this.parseWarnings[0] + (this.parseWarnings.length > 1 ? ` (+${this.parseWarnings.length - 1} more)` : ""));
        else this.setStatus(`Ready — ${this.totalDuration.toFixed(1)}s, ${this.cameraBeats.length} beats`);
    }

    // -----------------------------------------------------------------------
    // MENU
    // -----------------------------------------------------------------------

    setupMenu() {
        if (!guiMenus.video) return;
        // The editor is a CNodeView (disposed on sitch reload), created lazily on first use via
        // ensureEditor() — nothing to build here.
        this.timeline.attachKeyZoom(window);

        const folder = guiMenus.video.addFolder("Scripting").close().perm()
            .tooltip("Write a script of camera moves: zoom, orbit and track objects, change the FOV, cut between views and add captions.\n"
                + "Preview it in Sitrec, then render it as a video.");
        folder.add({ open: () => this.toggleWindow() }, "open").name("Scripting Window…").perm()
            .tooltip("Open or close the Scripting editor. Write camera scripts in JavaScript or as one-line shortcut commands, on several tabs.\n"
                + "The ⧉ icon in its header moves it to a separate window.");
        folder.add({ render: () => this.renderVideo() }, "render").asAction("start").name("Render Video").perm()
            .tooltip("Render the script frame by frame at 60 frames per second, and download it. "
                + "The file is MP4, or WebM when the browser cannot encode MP4.\n"
                + "Uses the Render Quality settings. Slow.");

        // --- quality knobs ---
        const q = folder.addFolder("Render Quality").close().perm()
            .tooltip("Speed and quality settings for Render Video, and how terrain loads during the live preview.");
        q.add(this, "outH", {"1080p60 (1920 × 1080)":1080, "4K60 (3840 × 2160)":2160})
            .name("Resolution").perm().onChange(h => { this.outW = Math.round(h * 16 / 9); });
        q.add(this, "waitForLoading").name("Wait For Terrain").perm()
            .tooltip("ON (default) = settle each frame so terrain is stable & correct (no pop or edge-tile toggling), slower. OFF = fast/rough render, terrain may pop.");
        q.add(this, "terrainDetail", 0.25, 1, 0.05).name("Terrain Detail").perm()
            .tooltip("Terrain level of detail during Render Video, as a multiple of the normal detail. 1 = full detail.\n"
                + "Lower values load far fewer tiles: a much faster render, with slightly coarser terrain.");
        q.add(this, "freezeTerrainPreview").name("Freeze Terrain (Preview)").perm()
            .tooltip("OFF (default) = terrain tiles keep loading during the live preview as the camera moves. "
                + "ON = freeze the tile set at preview start — no LOD flicker, but any area the camera "
                + "hadn't already looked at will have missing tiles.");
        q.add(this, "motionBlurSamples", 1, 16, 1).name("Motion Blur").perm()
            .tooltip("Optional cinematic motion blur: sub-frames averaged per output frame. 1 = off.");
        q.add(this, "superSample", 1, 3, 1).name("Super-sample").perm()
            .tooltip("Render at NxN resolution then downscale (extra anti-aliasing). Higher = crisper, much slower.");

        // initial parse so the timeline shows immediately (no prepare() here:
        // the scene/Sit may not exist yet at menu-build time — prepare() runs
        // on Parse/Preview/Render, once a sitch is loaded)
        // Draw AFTER the parse resolves. parse() is now a Worker round-trip
        // (a macrotask), so a setTimeout(0) would race it and draw an empty timeline.
        this.parse().then(result => {
            if (result === null) return;
            this.timeline.draw();
            // Restored auto comments need the first worker result too.
            this.editor?._renderBackdrop();
        });
    }

    // -----------------------------------------------------------------------
    // SCRUB  (cursor-line / timeline-click → position the preview at that time)
    // -----------------------------------------------------------------------

    // Map the script editor's cursor line to its event time and scrub there.
    async _scrubToCursorLine() {
        const lineNo = this.editor.cursorLine1();
        if (lineNo < 0) return;
        // An active preview already has the prepared events. Navigation
        // should not rerun a script or change the shot it generated.
        if (!this._previewing || this._parsedScript !== this.editor.getText()) {
            if (await this.parse() === null) return;
            // A syntax error leaves the last good preview in place, but its
            // line numbers may no longer match the edited source.
            if (this._parsedScript !== this.editor.getText()) return this.selectEvent(null);
            this.prepare();
        }
        if (this.totalDuration <= 0) return this.selectEvent(null);
        // A helper can emit instantaneous setup commands before its visible
        // block. Select the block without moving the caret or selecting text.
        const event = this._eventOnLine(lineNo)
            || this.events.find(e => e.line === lineNo && e.type === "view")
            || this._anyEventOnLine(lineNo);
        this.selectEvent(event, {fromEditor:true});
        let target = event;
        if (!target) {
            // Comments and blank lines keep the previous seek behaviour, but
            // have no block of their own to outline.
            for (const e of this.events) {
                if (e.line > 0 && e.line < lineNo && (!target || e.line > target.line)) target = e;
            }
        }
        await this._scrubTo(target?.start ?? 0);
    }

    // Scrub the timeline + viewport to scripted time t. The scripted timeline
    // being visible means we are ALWAYS in preview mode: if no preview is
    // running, enter one paused at t — so view layouts (e.g. full-screen video)
    // apply exactly as they do during playback. While previewing, this just
    // re-anchors the clock; the tick applies world/camera/layout/captions for
    // the new time (the held branch runs a full pass whenever t changes).
    async _scrubTo(t) {
        if (!this._previewing) {
            await this.startPreview(t, true);
            return;
        }
        if (this.totalDuration <= 0) return;
        // reconcile against the (possibly just-shrunk) total so a wheel-edit of a late
        // beat during playback can't push the clock past the end and auto-stop preview
        t = clamp(t, 0, this.totalDuration);
        if (t >= this.totalDuration) t = Math.max(0, this.totalDuration - 1e-3);
        this._previewStart = performance.now() - t * 1000;  // re-anchor running clock
        this._currentT = t;
        if (this._previewPaused) this.setStatus(`Preview paused at ${t.toFixed(1)}s (space to play)`);
        this.timeline.draw();
        setRenderOne(true);
    }

    // 1-based script lines "active" at time t — timed events spanning t, plus
    // the view cut in effect — for the editor's yellow current-time highlight.
    _activeLineSet(t) {
        const s = new Set();
        const ve = this._activeViewEventAt(t);
        if (ve && ve.line) s.add(ve.line);
        for (const e of this.events) {
            if (e.dur > 0 && e.line && t >= e.start - 1e-6 && t <= e.start + e.dur + 1e-6) s.add(e.line);
        }
        return s;
    }

    _activeLineKey(t) {
        return [...this._activeLineSet(t)].sort((a, b) => a - b).join(",");
    }
}

// module-scope singleton
let scriptedVideo = null;

export function addScriptedVideoMenu(openTimeline) {
    if (scriptedVideo) return scriptedVideo;
    try {
        scriptedVideo = new CScriptedVideoManager();
        scriptedVideo.openTimeline = openTimeline;
        scriptedVideo.setupMenu();
        Globals.scriptedVideo = scriptedVideo;
    } catch (e) {
        console.error("addScriptedVideoMenu failed:", e);
        Globals.scriptedVideoError = (e && e.stack) ? e.stack : String(e);
    }
    return scriptedVideo;
}

// --- custom-sitch serialization (called from CustomManagerSerialize.js) ---
// The script travels with the saved sitch, so a shared/reloaded sitch carries
// its scripted video. Returns null when there's nothing worth saving (no manager,
// or the editor still holds the unmodified demo script).
export function serializeScriptedVideo() {
    if (!scriptedVideo) return null;
    scriptedVideo.syncActiveFromEditor();
    scriptedVideo._loadTabs();
    const tabs = scriptedVideo.tabs;
    // nothing worth saving: a single tab still holding the unmodified demo script
    if (tabs.length === 1 && (!tabs[0].text || tabs[0].text === DEFAULT_SCRIPT)) return null;
    return {tabs: tabs.map((t) => ({name: t.name, text: t.text})), activeTab: scriptedVideo.activeTab,
        groundClearance: scriptedVideo.groundClearance};
}

export function deserializeScriptedVideo(data) {
    if (!scriptedVideo || !data) return;
    // camera ground-clearance travels with the scripts (a driver-POV sitch
    // needs its low clearance back on load, not the 3 m default). The manager
    // is a singleton, so a save WITHOUT the field must reset to the default
    // rather than inherit whatever the previous sitch set.
    scriptedVideo.groundClearance =
        (typeof data.groundClearance === "number" && isFinite(data.groundClearance))
            ? data.groundClearance : 3;
    // The editor is now lazily created (this.editor starts null — see ensureEditor()), so we must
    // route through ensureEditor() rather than touching scriptedVideo.editor directly. Reaching
    // into the null editor here threw during finishDeserialization, and because that call is not
    // awaited the throw became an unhandled rejection that aborted the rest of deserialization
    // (skipping the camera-controller gating recalc and other post-load finalization).
    const ed = scriptedVideo.ensureEditor();
    if (!ed.textarea) return;
    scriptedVideo._loadTabs();
    if (Array.isArray(data.tabs) && data.tabs.length) {
        scriptedVideo.tabs = data.tabs.map((t) => ({name: String(t.name || "Script"), text: String(t.text || "")}));
        scriptedVideo.activeTab = Math.max(0, Math.min(data.activeTab | 0, scriptedVideo.tabs.length - 1));
    } else if (typeof data.script === "string") {
        scriptedVideo.tabs = [{name: "Script 1", text: data.script}];   // legacy single-script payload
        scriptedVideo.activeTab = 0;
    } else return;
    ed.textarea.value = scriptedVideo.activeTabText();
    scriptedVideo.saveTabs();
    ed._refreshTabs();
    scriptedVideo.doParse();
}
