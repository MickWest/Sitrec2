import {UndoManager} from "../Globals";
import {registerSurfaceInteraction} from "../SurfaceInteraction";
import {wheelPixels, WheelStepAccumulator} from "../GestureActions";
// ScriptEditorWindow.js — the Scripted Video script editor UI.
//
// A left-hand dock above the timeline. It can also float over the scene
// or pop out into a separate browser window.
//
// The editor is a transparent textarea over a styled backdrop: the textarea keeps
// native caret/typing/selection but renders its text transparent; the backdrop
// underneath renders the same text and adds the styling a textarea can't — bold
// the current line, and box a hovered control number. Hovered numbers (durations,
// distances, degrees, fov, &offsets) are scroll-wheel editable.
//
// Holds a back-reference `sv` to the CScriptedVideoManager (model + modes); the
// shared hover state (_hoverSeg/_hoverNum) lives on the manager because the
// timeline widget reads/writes it too.

import {blockViewEvents, clampBelowMenuBar} from "../DragResizeUtils";
import {showConfirm, showPrompt} from "../showError";
import {CNodeView} from "../nodes/CNodeView";
import {CustomManager, guiMenus, markSitchDirty, NodeMan, setRenderOne, TrackManager} from "../Globals";
import {VIEW_MAP} from "./ScriptCommands";
import {scriptAutoComments} from "./ScriptAutoComments";
import {
    buildScriptSnippet,
    deleteLine,
    duplicateLine,
    durationBlocks,
    durationRow,
    ensureAmpOffsetSpan,
    insertLineAfter,
    replaceNumberSpan,
} from "./ScriptAuthoring";

export const STORAGE_KEY = "sitrec_scripted_video_script";   // legacy single-script key (migrated to tabs)
export const TABS_KEY = "sitrec_scripting_tabs";             // {tabs:[{name,text}], activeTab}
const AUTO_COMMENTS_KEY = "sitrec_scripting_auto_comments"; // editor preference shared across scripts
const DOCK_WIDTH_KEY = "sitrec_script_editor_fraction";
const DEFAULT_FRACTION = 1 / 3;
const MIN_FRACTION = .16, MAX_FRACTION = .7;

export const DEFAULT_SCRIPT =
`// Scripted Video demo  (Parse, then Preview or Render)
// The script is JS: await a command to wait for it to finish; un-awaited
// commands run concurrently. Flat lines work too:  zoom OE-LNC 6
view("main");
const z = zoom("OE-LNC", 6);
text("OE-LNC", 4);              // caption starts with the zoom
await z;
const o = orbit("OE-LNC", 9, 110);
await sleep(1);
text("tracking inbound", 4);    // 1 s after the orbit starts
await o;
await track("OE-LNC", 4);
view("look");
await wait(2);`;

// keys that move the text cursor (used to sync the timeline to the cursor's line)
const NAV_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

export class CScriptEditorWindow extends CNodeView {
    constructor(sv) {
        // A tileable view: it registers in ViewMan and joins the seam/layout system, hosting the
        // editor content below the standard CUIBar header. Hidden until opened from the Video menu.
        super({
            id: "scriptEditor",
            menuName: "Scripting",           // CUIBar title
            draggable: true, resizable: true, freeAspect: true, dockable: false,
            visible: false,
            alwaysOnTop: true,               // a tool window — keep it above the other views
            poppable: true,                  // ⧉ pop out into a window (same path as the other views)
            left: 0.04, top: 0.10, width: 0.32, height: 0.62,
            excludeFromViewsMenu: true,
        });
        this.panel = this.div;       // alias — the view div IS the editor panel
        this.sv = sv;                // the CScriptedVideoManager
        this.textarea = null;
        this.backdrop = null;
        this.statusEl = null;
        this.detailEl = null;
        this._content = null;        // movable editor content (view div <-> popup)
        this._palette = null;
        this._charW = null;          // cached character width for hover hit-testing
        this.dockFraction = DEFAULT_FRACTION;
        try {
            const saved = Number(localStorage.getItem(DOCK_WIDTH_KEY));
            if (saved >= MIN_FRACTION && saved <= MAX_FRACTION) this.dockFraction = saved;
        } catch { /* browser storage unavailable */ }
        // A runtime tool window, NOT sitch content — never serialize it. (If it were saved, the
        // node-graph factory would recreate it via new CScriptEditorWindow(nodeDef), with no
        // manager reference.) The manager wires + builds it via ensureEditor() on first use.
        this.modSerialize = undefined;
    }

    // current script text (used by the parser; falls back to the demo script)
    getText() {
        return (this.textarea && this.textarea.value !== undefined)
            ? this.textarea.value : DEFAULT_SCRIPT;
    }

    // is the editor visible anywhere (in-page panel shown, or popped out)?
    isOpen() {
        return !!this.visible || !!this.windowed;   // visible in-page, or popped out into a window
    }

    setStatus(text) {
        if (this.statusEl) this.statusEl.textContent = text;
    }

    // the 1-based script line the text cursor is on (-1 if no editor yet)
    cursorLine1() {
        const ta = this.textarea;
        if (!ta) return -1;
        return ta.value.slice(0, ta.selectionStart).split("\n").length;
    }

    // -----------------------------------------------------------------------
    // WINDOW CONSTRUCTION
    // -----------------------------------------------------------------------

    build() {
        // The view div + CUIBar header (title "Scripted Video", ⛶/pin/✕) were created by the
        // CNodeView base constructor — and the base also wires the header drag-handle, Q-body-
        // drag and edge-resize. Here we just fill the editor content in below the header strip.
        this.div.style.background = 'rgba(20,24,29,0.96)';
        this.div.style.color = '#eef2f6';
        blockViewEvents(this.div);               // don't let editor clicks leak to the 3D view

        const content = this._buildEditorContent();
        this._content = content;
        content.style.position = 'absolute';
        content.style.inset = 'var(--sitrec-header-h, 26px) 0 0 0';   // fill below the header
        content.style.overflow = "auto";
        this.div.appendChild(content);
        this._buildDivider();
        this.syncDock();
    }

    // Reserve space on #Content itself. The preview, its captions, the normal
    // views and their mouse coordinates then share the same reduced viewport.
    // Keep the floating fractions intact so undocking restores the old rect.
    syncDock() {
        if (!this._divider) return;
        this._dockInput.checked = this.sv.dockScriptEditor;
        const docked = this.sv.dockScriptEditor && this.visible && !this.windowed && !this._disposing;
        this.setResizeHandlesVisible(!docked && !this.windowed);
        if (docked === this.fixedLayout) return;
        if (docked && this.doubled) this.undouble();
        const scroller = this._scriptScroller();
        const {scrollLeft, scrollTop} = scroller;
        this.fixedLayout = docked;
        const host = this.floatingParent;
        if (docked) {
            host.parentElement.appendChild(this.div);
            host.style.marginLeft = "var(--script-dock-width)";
            host.style.maxWidth = "calc(var(--workspace-width, 100%) - var(--script-dock-width))";
            this._setFraction(this.dockFraction);
        } else {
            host.style.removeProperty("--script-dock-width");
            host.style.marginLeft = host.style.maxWidth = "";
            if (this.div.parentElement !== host) host.appendChild(this.div);
        }
        this._divider.hidden = !docked;
        this._content.style.right = docked ? "8px" : "0";
        this.uiBar.bar.style.cursor = docked ? "default" : "move";
        const full = this.uiBar.bar.querySelector('[data-uibar-action="fullscreen"]');
        if (full) full.style.display = docked ? "none" : "";
        this.updateWH();
        scroller.scrollLeft = scrollLeft;
        scroller.scrollTop = scrollTop;
        setRenderOne(true);
    }

    // The render loop reads back each movable view's CSS rect. This dock is
    // outside the scene, so its rect must never overwrite the floating one.
    setFromDiv(div) {
        if (!this.fixedLayout) super.setFromDiv(div);
    }

    doubleClick() {
        if (!this.fixedLayout) super.doubleClick();
    }

    updateDockedWH() {
        if (!this.fixedLayout) return super.updateDockedWH();
        const host = this.floatingParent;
        const left = parseFloat(host.style.left) || 0;
        const top = this.containerTop() + (parseFloat(host.style.top) || 0);
        const width = host.offsetLeft - left;
        const height = this.containerHeight();
        const resized = this.widthPx !== width || this.heightPx !== height;
        // Keep view coordinates relative to #Content, even though the dock
        // itself is now its sibling and uses page coordinates.
        if (!resized && this.leftPx === -width && this.topPx === this.containerTop()
            && this.div.style.left === left + "px" && this.div.style.top === top + "px") return true;
        this.leftPx = -width;
        this.topPx = this.containerTop();
        this.widthPx = width;
        this.heightPx = height;
        Object.assign(this.div.style, {left:left+"px", top:top+"px", width:width+"px", height:height+"px"});
        if (resized) this.changedSize();
        return true;
    }

    _setFraction(value) {
        this.dockFraction = Math.min(MAX_FRACTION, Math.max(MIN_FRACTION, value));
        this.floatingParent.style.setProperty("--script-dock-width",
            `calc(var(--workspace-width, 100%) * ${this.dockFraction})`);
        this._divider.setAttribute("aria-valuenow", Math.round(this.dockFraction * 100));
        setRenderOne(true);
    }

    _buildDivider() {
        const grip = this._divider = document.createElement("div");
        grip.tabIndex = 0;
        grip.setAttribute("role", "separator");
        grip.setAttribute("aria-label", "Script editor width");
        grip.setAttribute("aria-orientation", "vertical");
        grip.setAttribute("aria-valuemin", MIN_FRACTION * 100);
        grip.setAttribute("aria-valuemax", MAX_FRACTION * 100);
        grip.title = "Drag to resize the script editor · Double-click to reset";
        grip.style.cssText = "position:absolute; right:0; top:0; bottom:0; width:8px; cursor:col-resize;"
            + "background:#343c4a; z-index:100; outline-offset:-2px;";
        const handle = document.createElement("div");
        handle.style.cssText = "width:2px; height:36px; background:#9aa9bc; border-radius:2px; margin:0 auto; position:relative; top:calc(50% - 18px);";
        grip.appendChild(handle);
        this.div.appendChild(grip);
        const save = () => {
            try { localStorage.setItem(DOCK_WIDTH_KEY, String(this.dockFraction)); } catch { /* session only */ }
        };
        const reset = () => { this._setFraction(DEFAULT_FRACTION); save(); };
        grip.ondblclick = e => { e.stopPropagation(); reset(); };
        grip.onkeydown = e => {
            if (!["ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Enter") return reset();
            this._setFraction(this.dockFraction + (e.key === "ArrowLeft" ? -.01 : .01));
            save();
        };
        let start, width, fraction;
        registerSurfaceInteraction(grip, {
            view:this, model:this, profile:"layout", content:false,
            intent:{priority:120}, cursor:"col-resize",
            begin: e => {
                start = e.clientX;
                width = this.widthPx + this.containerWidth();
                fraction = this.dockFraction;
                grip.style.background = "#3379a5";
            },
            move: e => this._setFraction(fraction + (e.clientX - start) / width),
            snapshot: () => this.dockFraction,
            restore: value => this._setFraction(value),
            end: () => { grip.style.background = "#343c4a"; save(); },
        });
    }

    dispose() {
        this._disposing = true;
        this.syncDock();
        super.dispose();
    }

    // Re-fit the timeline canvas whenever the view resizes (base fires changedSize on any resize).
    changedSize() {
        super.changedSize();
        this.sv?.timeline?.draw();
    }

    // The editor content (toolbar + textarea + status + timeline) as a single div so it
    // can be moved between the in-page panel and a popped-out browser window.
    _buildEditorContent() {
        const sv = this.sv;
        const content = document.createElement("div");
        content.style.cssText = "display:flex; flex-direction:column; flex:1 1 auto; min-height:0;";

        // --- tab bar: one tab per script, "+" to add a new one ---
        const tabBar = document.createElement("div");
        tabBar.style.cssText = "display:flex; gap:3px; padding:4px 6px 0; flex-wrap:wrap; flex:0 0 auto;";
        this.tabBar = tabBar;
        content.appendChild(tabBar);

        const toolbar = document.createElement("div");
        toolbar.style.cssText = "display:flex; gap:6px; padding:6px 8px; flex-wrap:wrap; border-bottom:1px solid rgba(255,255,255,0.06); flex:0 0 auto;";
        toolbar.appendChild(this._winButton("Parse", () => sv.doParse()));
        if (sv.openTimeline) toolbar.appendChild(this._winButton("Timeline", sv.openTimeline));
        toolbar.appendChild(this._winButton("Preview", () => sv.startPreview()));
        toolbar.appendChild(this._winButton("Stop", () => sv.stopAll()));
        toolbar.appendChild(this._winButton("Render", () => sv.openRenderPreview()));
        toolbar.appendChild(this._winButton("Insert", () => this.openInsertPalette()));
        // author by flying: capture the live main-view camera as a `moveto` line
        const capBtn = this._winButton("Capture", () => {
            const line = sv.captureCurrentView();
            if (line) this._insertSnippet(line); else sv.setStatus("No main camera to capture");
        });
        capBtn.title = "Fly the main view, then click to insert a 'moveto' line that reproduces this exact camera";
        toolbar.appendChild(capBtn);
        // (Pop-out is the ⧉ icon in the CUIBar header — same as the other poppable views.)

        // --- editor: a transparent textarea over a styled backdrop ---
        const editWrap = document.createElement("div");
        editWrap.style.cssText = "position:relative; flex:1 1 auto; min-height:80px; margin:8px;";
        // identical text-layout box for both layers so they line up exactly
        const EDIT_CSS = "position:absolute; inset:0; box-sizing:border-box; margin:0;" +
            " font:12px/1.4 monospace; padding:6px; border:1px solid; border-radius:4px;" +
            " white-space:pre; overflow:auto; letter-spacing:0; tab-size:4;";
        const backdrop = document.createElement("div");
        backdrop.style.cssText = EDIT_CSS + " color:#ddd; background:#111; border-color:#333; pointer-events:none; z-index:0;";
        this.backdrop = backdrop;

        const ta = document.createElement("textarea");
        ta.spellcheck = false;
        // Grammarly overlays interfere with the editor's syntax and number highlights.
        ta.setAttribute("data-gramm", "false");
        ta.setAttribute("data-gramm_editor", "false");
        ta.setAttribute("data-enable-grammarly", "false");
        ta.wrap = "off";   // match the backdrop's white-space:pre so rows line up
        ta.style.cssText = EDIT_CSS + " color:transparent; background:transparent; caret-color:#fff;" +
            " border-color:transparent; resize:none; z-index:1;";
        sv._loadTabs();                         // ensure the tabs model exists (migrates legacy key)
        ta.value = sv.activeTabText();
        for (const ev of ["keydown", "keyup", "keypress"]) ta.addEventListener(ev, (e) => e.stopPropagation());
        // script edits count as unsaved work (arms the leave-page warning)
        ta.addEventListener("input", () => { markSitchDirty(); sv.doParse(); this._renderBackdrop(); });
        ta.addEventListener("click", () => {
            // a completed number-drag must not re-scrub to the (unmoved) caret
            if (this._suppressClick) { this._suppressClick = false; return; }
            sv._scrubToCursorLine(); this._renderBackdrop();
        });
        ta.addEventListener("keyup", (e) => { if (NAV_KEYS.has(e.key)) sv._scrubToCursorLine(); this._renderBackdrop(); });
        ta.addEventListener("scroll", () => { backdrop.scrollTop = ta.scrollTop; backdrop.scrollLeft = ta.scrollLeft; });
        ta.addEventListener("mousemove", (e) => this._onEditorHover(e));
        ta.addEventListener("mouseleave", () => { if (sv._hoverNum || sv._hoverSeg) { sv._hoverNum = null; sv._hoverSeg = null; ta.style.cursor = ""; this._renderBackdrop(); sv.timeline.draw(); } });
        this.textarea = ta;
        this._numberWheel = new WheelStepAccumulator();
        this.unregisterNumberInteraction = registerSurfaceInteraction(ta, {
            model: this, view: this, content: false, nativeControl: true, touchAction: "auto",
            hitTest: e => { const number = this._numberAtPointer(e); return number ? {number} : null; },
            hitSurface: e => wheelPixels(e) !== 0 && !!this._numberAtPointer(e),
            begin: (e, hit) => {
                sv._hoverNum = hit.number;
                sv._hoverSeg = this._eventForNumber(hit.number);
                sv.timeline.draw();
                this._onEditorMouseDown(e);
            },
            move: e => this._numberMove?.(e),
            end: (e, reason) => { this._numberEnd?.(reason); this._numberMove = this._numberEnd = null; },
            snapshot: () => this.captureEdit(), restore: state => this.restoreEdit(state),
            undo: "Edit script number", wheel: e => this._onEditorWheel(e),
        });

        editWrap.appendChild(backdrop);
        editWrap.appendChild(ta);
        // Restoring Auto comments needs both layers in their scroll container.
        const options = document.createElement("div");
        options.style.cssText = "display:flex; flex-wrap:wrap; gap:6px;";
        toolbar.appendChild(options);
        this._addAutoCommentsToggle(options);
        const dock = this._dockInput = this._checkbox(options, "Dock Script Editor",
            "Keep the editor to the left of the preview. Drag the divider to adjust its width.");
        dock.checked = sv.dockScriptEditor;
        dock.onchange = () => sv.setEditorDocked(dock.checked);

        const st = document.createElement("div");
        st.style.cssText = "font:11px sans-serif; color:#9aa; padding:0 10px 4px; flex:0 0 auto;";
        st.textContent = "Press Parse";
        this.statusEl = st;

        const detail = document.createElement("div");
        detail.style.cssText = "display:none; align-items:center; gap:6px; padding:3px 8px 5px; flex:0 0 auto; border-top:1px solid rgba(255,255,255,0.04); font:11px sans-serif; color:#cbd3df;";
        this.detailEl = detail;

        const tl = document.createElement("canvas");
        tl.style.cssText = "display:block; width:calc(100% - 16px); height:60px; margin:0 8px 10px; border:1px solid #333; border-radius:4px; flex:0 0 auto;";
        sv.timeline.attach(tl, this);
        sv.timeline.editorCanvas = tl;

        content.appendChild(toolbar);
        content.appendChild(editWrap);
        content.appendChild(st);
        content.appendChild(detail);
        content.appendChild(tl);
        this._refreshTabs();
        setTimeout(() => this._renderBackdrop(), 0);
        return content;
    }

    // (Re)build the tab bar from the manager's tabs model. Click selects, the ×
    // closes (kept when only one remains), double-click renames, "+" adds.
    _refreshTabs() {
        const bar = this.tabBar, sv = this.sv;
        if (!bar) return;
        bar.replaceChildren();
        sv._loadTabs();
        sv.tabs.forEach((t, i) => {
            const active = i === sv.activeTab;
            const tab = document.createElement("div");
            tab.style.cssText = `display:flex; align-items:center; gap:4px; padding:2px 6px; border-radius:6px 6px 0 0;
                cursor:pointer; font:11px sans-serif; user-select:none;
                background:${active ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.06)"};
                color:${active ? "#fff" : "#aeb6c2"};`;
            const label = document.createElement("span");
            label.textContent = t.name;
            label.addEventListener("click", () => sv.selectTab(i));
            label.addEventListener("dblclick", async () => {
                // showPrompt, matching the showConfirm on the close button just below:
                // non-blocking, styled, and null under Globals.validationMode.
                const n = await showPrompt("Rename script:", {
                    title: "Rename Script",
                    defaultValue: t.name,
                });
                if (n && n.trim()) sv.renameTab(i, n.trim());
            });
            tab.appendChild(label);
            if (sv.tabs.length > 1) {
                const close = document.createElement("span");
                close.textContent = "×";
                close.title = "Close this script";
                close.style.cssText = "opacity:0.6; padding:0 1px;";
                close.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    if (await showConfirm(`Close script "${t.name}"?`, {title: "Close Script"})) sv.removeTab(i);
                });
                tab.appendChild(close);
            }
            bar.appendChild(tab);
        });
        const add = document.createElement("div");
        add.textContent = "+";
        add.title = "New script";
        add.style.cssText = `padding:2px 8px; border-radius:6px 6px 0 0; cursor:pointer; font:12px sans-serif;
            background:rgba(255,255,255,0.06); color:#9aa;`;
        add.addEventListener("click", () => sv.addTab());
        bar.appendChild(add);
    }

    _checkbox(toolbar, name, title) {
        const doc = toolbar.ownerDocument;
        const label = doc.createElement("label");
        label.style.cssText = "display:inline-flex; align-items:center; gap:5px; padding:0 4px; color:#dae2eb; font:12px sans-serif; cursor:pointer;";
        label.title = title;
        const input = doc.createElement("input");
        input.type = "checkbox";
        input.style.cssText = "margin:0; cursor:pointer; accent-color:#6cc4ff;";
        label.append(input, name);
        toolbar.appendChild(label);
        return input;
    }

    _addAutoCommentsToggle(toolbar) {
        const input = this._checkbox(toolbar, "Auto comments",
            "Show read-only explanations after script lines. They are never copied or saved with the script.");
        try { input.checked = localStorage.getItem(AUTO_COMMENTS_KEY) === "true"; } catch { /* storage unavailable */ }
        if (input.checked) this._setAutoComments(true);
        input.addEventListener("change", () => {
            this._setAutoComments(input.checked);
            try { localStorage.setItem(AUTO_COMMENTS_KEY, String(input.checked)); } catch { /* storage unavailable */ }
        });
    }

    _setAutoComments(enabled) {
        const ta = this.textarea, bd = this.backdrop, wrap = ta.parentElement;
        const {scrollTop, scrollLeft} = this._scriptScroller();
        this._autoComments = enabled;
        this._commentCache = null;
        // A comment can be wider than the longest source line. Let the
        // backdrop size a shared grid cell so both layers scroll together,
        // including when only the annotations need a horizontal scrollbar.
        wrap.style.display = enabled ? "grid" : "";
        wrap.style.overflow = enabled ? "auto" : "";
        bd.style.gridArea = ta.style.gridArea = enabled ? "1 / 1" : "";
        bd.style.position = enabled ? "static" : "absolute";
        bd.style.overflow = enabled ? "visible" : "auto";
        ta.style.position = enabled ? "relative" : "absolute";
        ta.style.overflow = enabled ? "hidden" : "auto";
        ta.style.placeSelf = enabled ? "stretch" : "";
        ta.style.minWidth = ta.style.minHeight = enabled ? "0" : "";
        this._renderBackdrop();
        const scroller = this._scriptScroller();
        scroller.scrollTop = scrollTop;
        scroller.scrollLeft = scrollLeft;
        bd.scrollTop = ta.scrollTop;
        bd.scrollLeft = ta.scrollLeft;
    }

    _scriptScroller() {
        return this._autoComments ? this.textarea.parentElement : this.textarea;
    }

    _winButton(label, onClick) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = label;
        b.style.cssText = `border:0; border-radius:6px; padding:4px 10px; background:rgba(255,255,255,0.10);
            color:#eef2f6; cursor:pointer; font:12px sans-serif;`;
        b.addEventListener("mouseenter", () => b.style.background = "rgba(255,255,255,0.18)");
        b.addEventListener("mouseleave", () => b.style.background = "rgba(255,255,255,0.10)");
        b.addEventListener("click", onClick);
        return b;
    }

    _miniButton(label, onClick, title = "") {
        const b = this._winButton(label, onClick);
        b.style.padding = "2px 7px";
        b.style.font = "11px sans-serif";
        if (title) b.title = title;
        return b;
    }

    captureEdit() {
        return {tab: this.sv.tabs[this.sv.activeTab], text: this.sv.getScriptText()};
    }

    restoreEdit(state) {
        const index = this.sv.tabs.indexOf(state.tab);
        if (index === -1) return Promise.resolve();
        this.sv.selectTab(index);
        return this._setText(state.text);
    }

    _setText(nextText, caretRow = null, caretCol = null) {
        const ta = this.textarea;
        if (!ta) return Promise.resolve();
        ta.value = nextText;
        if (caretRow != null) {
            const lines = ta.value.split("\n");
            const row = Math.max(0, Math.min(lines.length - 1, caretRow));
            const col = Math.max(0, Math.min(lines[row].length, caretCol == null ? lines[row].length : caretCol));
            let idx = 0;
            for (let r = 0; r < row; r++) idx += lines[r].length + 1;
            try { ta.setSelectionRange(idx + col, idx + col); } catch (e) {}
        }
        markSitchDirty();
        this._parsePromise = this.sv.doParse();
        this._renderBackdrop();
        return this._parsePromise;
    }

    _insertSnippet(snippet) {
        const ta = this.textarea;
        if (!ta || !snippet) return;
        const sel = this.sv.selectedEvent();
        const row = sel && sel.line ? sel.line - 1 : Math.max(0, this._cursorLine());
        const next = insertLineAfter(ta.value, row, snippet);
        this.sv.selectEvent(null);
        this._setText(next, row + 1, snippet.length).then(() => {
            const inserted = this.sv._anyEventOnLine(row + 2);
            if (inserted) this.sv.selectEvent(inserted);
            if (this.sv._previewing) this.sv._scrubTo(inserted ? inserted.start : this.sv._currentT);
        });
    }

    selectLine(line1) {
        const ta = this.textarea;
        if (!ta || line1 < 1) return;
        if (!this.isOpen()) this.show();
        const lines = ta.value.split("\n");
        const row = Math.max(0, Math.min(lines.length - 1, line1 - 1));
        let idx = 0;
        for (let r = 0; r < row; r++) idx += lines[r].length + 1;
        ta.focus({preventScroll:true});
        try { ta.setSelectionRange(idx, idx + lines[row].length); } catch (e) {}
        // setSelectionRange alone can leave the selection off screen. Center
        // it in the textarea only, without scrolling the timeline or page.
        const style = ta.ownerDocument.defaultView.getComputedStyle(ta);
        const y = parseFloat(style.paddingTop) + (row + .5) * parseFloat(style.lineHeight);
        const scroller = this._scriptScroller();
        scroller.scrollTop = Math.max(0, y - scroller.clientHeight / 2);
        scroller.scrollLeft = 0;
        this._renderBackdrop();
    }

    deleteLine(row) {
        const ta = this.textarea;
        if (!ta) return;
        const next = deleteLine(ta.value, row);
        this.sv.selectEvent(null);
        this._setText(next, Math.max(0, Math.min(row, next.split("\n").length - 1)));
    }

    duplicateLine(row) {
        const ta = this.textarea;
        if (!ta) return;
        const next = duplicateLine(ta.value, row);
        this._setText(next, row + 1).then(() => {
            const dupe = this.sv._anyEventOnLine(row + 2);
            if (dupe) this.sv.selectEvent(dupe);
        });
    }

    setNumberToken(row, span, value, minVal = 0) {
        const ta = this.textarea;
        if (!ta || !span) return null;
        const res = replaceNumberSpan(ta.value, row, span, value, {min: minVal});
        if (!res) return null;
        this._setText(res.text);
        return res.span;
    }

    ensureOffsetToken(row) {
        const ta = this.textarea;
        if (!ta) return null;
        const res = ensureAmpOffsetSpan(ta.value, row);
        if (!res) return null;
        if (res.text !== ta.value) {
            ta.value = res.text;
            markSitchDirty();
        }
        return res.span;
    }

    updateSelectionDetails() {
        const detail = this.detailEl;
        if (!detail) return;
        const e = this.sv.selectedEvent();
        detail.replaceChildren();
        if (!e) {
            detail.style.display = "none";
            return;
        }
        detail.style.display = "flex";
        const label = document.createElement("span");
        label.style.cssText = "flex:1 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;";
        const bits = [`line ${e.line}`, e.type, `${(e.start || 0).toFixed(1)}s`];
        if (e.dur > 0) bits.push(`${e.dur.toFixed(1)}s`);
        if (e.target) bits.push(String(e.target));
        if (e.view || e.preset) bits.push(String(e.view || e.preset));
        if (e.text) bits.push(`"${e.text}"`);
        label.textContent = bits.join("  ");
        detail.appendChild(label);
        detail.appendChild(this._miniButton("Line", () => this.selectLine(e.line), "Select the script line"));
        detail.appendChild(this._miniButton("Copy", () => this.duplicateLine(e.line - 1), "Duplicate this script line"));
        detail.appendChild(this._miniButton("Delete", () => this.deleteLine(e.line - 1), "Delete this script line"));
    }

    _targetOptions() {
        const seen = new Set();
        const out = [];
        const add = (label, value = label) => {
            if (!value || seen.has(value)) return;
            seen.add(value);
            out.push({label: String(label || value), value: String(value)});
        };
        try {
            TrackManager?.iterate?.((id, trackOb) => {
                const shortName = trackOb?.shortName || trackOb?.menuText || trackOb?.trackNode?.shortName;
                add(shortName || id, shortName || id);
                if (id !== shortName) add(id, id);
                if (trackOb?.trackDataNode?.id) add(trackOb.trackDataNode.id, trackOb.trackDataNode.id);
            });
        } catch (e) {}
        try {
            NodeMan?.iterate?.((id, node) => {
                if (id.startsWith("Track_")) add(id.slice(6), id.slice(6));
                if (id.endsWith("_ob")) add(id.slice(0, -3), id.slice(0, -3));
                if (typeof node?.p === "function" || typeof node?.getValueFrame === "function") add(id, id);
            });
        } catch (e) {}
        return out.sort((a, b) => a.label.localeCompare(b.label)).slice(0, 200);
    }

    _viewOptions() {
        const out = [];
        const seen = new Set();
        const add = (label, value = label) => {
            if (!value || seen.has(value)) return;
            seen.add(value);
            out.push({label: String(label), value: String(value)});
        };
        for (const k of Object.keys(VIEW_MAP)) add(k, k);
        add("VideoOverlay", "VideoOverlay");
        add("photo", "photo");          // witness photo letterboxed over the 3D main view
        try {
            for (const k of Object.keys(CustomManager?.viewPresets || {})) add(k, k);
        } catch (e) {}
        return out;
    }

    _settingOptions() {
        const out = [];
        const seen = new Set();
        const walk = (menuId, gui, prefix = []) => {
            if (!gui) return;
            for (const c of gui.controllers || []) {
                const name = c._name || c.property;
                if (!name) continue;
                const path = [...prefix, name].join("/");
                const key = `${menuId}:${path}`;
                if (seen.has(key)) continue;
                seen.add(key);
                let value = null;
                try { value = c.getValue?.(); } catch (e) {}
                out.push({label: `${path}`, value: path, menuId, currentValue: value, values: c._values || null});
            }
            for (const child of gui.children || []) {
                if (child && child.controllers) walk(menuId, child, [...prefix, child._title || child._name || "Folder"]);
            }
        };
        try {
            for (const [menuId, gui] of Object.entries(guiMenus || {})) walk(menuId, gui);
        } catch (e) {}
        return out.sort((a, b) => a.label.localeCompare(b.label)).slice(0, 500);
    }

    _parsePaletteValue(raw) {
        const s = String(raw ?? "").trim();
        if (s === "true") return true;
        if (s === "false") return false;
        if (s !== "" && isFinite(+s)) return +s;
        return s;
    }

    openInsertPalette() {
        this.closeInsertPalette();
        const doc = this._content?.ownerDocument || document;
        const overlay = doc.createElement("div");
        overlay.style.cssText = "position:fixed; inset:0; z-index:2147483600; display:flex; align-items:center; justify-content:center; background:rgba(0,0,0,0.45);";
        const box = doc.createElement("div");
        box.style.cssText = "width:min(520px, calc(100vw - 30px)); max-height:calc(100vh - 40px); overflow:auto; background:#181d24; color:#edf2f7; border:1px solid rgba(255,255,255,0.18); border-radius:8px; box-shadow:0 18px 50px rgba(0,0,0,0.55); font:12px sans-serif;";
        overlay.appendChild(box);
        this._palette = overlay;

        const header = doc.createElement("div");
        header.style.cssText = "display:flex; align-items:center; gap:8px; padding:8px 10px; border-bottom:1px solid rgba(255,255,255,0.08); font-weight:600;";
        const title = doc.createElement("div");
        title.textContent = "Insert Script Step";
        title.style.flex = "1 1 auto";
        header.appendChild(title);
        header.appendChild(this._miniButton("Close", () => this.closeInsertPalette()));
        box.appendChild(header);

        const form = doc.createElement("div");
        form.style.cssText = "display:grid; grid-template-columns:110px 1fr; gap:8px 10px; padding:10px;";
        box.appendChild(form);

        const addLabel = (text) => {
            const l = doc.createElement("label");
            l.textContent = text;
            l.style.cssText = "align-self:center; color:#b8c0cc;";
            form.appendChild(l);
            return l;
        };
        const addInput = (el) => {
            el.style.cssText = "box-sizing:border-box; width:100%; padding:5px 7px; border:1px solid #3a414d; border-radius:5px; background:#0f1217; color:#edf2f7; font:12px sans-serif;";
            form.appendChild(el);
            return el;
        };
        const makeRow = (label, el) => ({label: addLabel(label), input: addInput(el)});

        const command = doc.createElement("select");
        [
            ["text", "Caption"],
            ["image", "Image"],
            ["wait", "Wait"],
            ["view", "View Cut"],
            ["zoom", "Zoom To Target"],
            ["orbit", "Orbit Target"],
            ["track", "Track Target"],
            ["rise", "Rise From Target"],
            ["flyto", "Fly To Look Camera"],
            ["fade", "Fade View"],
            ["show", "Show Setting"],
            ["hide", "Hide Setting"],
            ["set", "Set Setting"],
        ].forEach(([value, label]) => {
            const o = doc.createElement("option");
            o.value = value; o.textContent = label;
            command.appendChild(o);
        });
        const commandRow = makeRow("Command", command);

        const caption = makeRow("Caption", doc.createElement("input"));
        caption.input.value = "Caption";

        const images = this.sv.images;
        const image = makeRow("Image", doc.createElement("select"));
        for (const name of [...images.assets.keys(), ""]) {
            const option = doc.createElement("option");
            option.value = name;
            option.textContent = name || "Import a file…";
            image.input.appendChild(option);
        }
        const file = makeRow("File", doc.createElement("input"));
        file.input.type = "file";
        file.input.accept = "image/png,image/jpeg,image/webp";
        const imageNotice = doc.createElement("div");
        imageNotice.style.cssText = "grid-column:1/-1; color:#ffda92; line-height:1.4";
        imageNotice.textContent = "Sharing this sitch shares every image in the library, including unused originals, image names and embedded metadata. Deleting a script line keeps the image.";
        form.appendChild(imageNotice);
        const removeImage = this._winButton("Remove Image", () => {
            const name = image.input.value;
            if (!name || images !== this.sv.images || this._palette !== overlay) return;
            if (pendingRemoval !== name) {
                pendingRemoval = name;
                removeImage.textContent = "Confirm Removal";
                message.textContent = "Remove this image from all tabs? Any script lines that use it will report a missing image.";
                insert.disabled = true;
                return;
            }
            images.assets.delete(name);
            image.input.selectedOptions[0].remove();
            image.input.value = "";
            refreshImages();
            markSitchDirty();
            this.sv.stopAll();
            this._parsePromise = this.sv.doParse();
        });
        removeImage.style.cssText += "grid-column:2; justify-self:start; color:#ffb5a7;";
        form.appendChild(removeImage);

        const targets = this._targetOptions();
        const targetListId = "script-targets-" + Math.random().toString(36).slice(2);
        const targetList = doc.createElement("datalist");
        targetList.id = targetListId;
        targets.forEach((t) => {
            const o = doc.createElement("option");
            o.value = t.value; o.label = t.label;
            targetList.appendChild(o);
        });
        box.appendChild(targetList);
        const target = makeRow("Target", doc.createElement("input"));
        target.input.setAttribute("list", targetListId);
        target.input.value = targets[0]?.value || "target";

        const view = makeRow("View", doc.createElement("select"));
        this._viewOptions().forEach((v) => {
            const o = doc.createElement("option");
            o.value = v.value; o.textContent = v.label;
            view.input.appendChild(o);
        });

        const duration = makeRow("Seconds", doc.createElement("input"));
        duration.input.type = "number"; duration.input.min = "0"; duration.input.step = "0.1"; duration.input.value = "3";

        const extra = makeRow("Extra", doc.createElement("input"));
        extra.input.type = "number"; extra.input.step = "1"; extra.input.value = "90";

        const settings = this._settingOptions();
        const setting = makeRow("Setting", doc.createElement("select"));
        settings.forEach((s) => {
            const o = doc.createElement("option");
            o.value = s.value; o.textContent = s.label;
            setting.input.appendChild(o);
        });

        const value = makeRow("Value", doc.createElement("input"));
        value.input.value = "true";

        const concurrent = doc.createElement("input");
        concurrent.type = "checkbox";
        const concurrentWrap = doc.createElement("label");
        concurrentWrap.style.cssText = "display:flex; align-items:center; gap:6px; color:#cbd3df;";
        concurrentWrap.appendChild(concurrent);
        concurrentWrap.appendChild(doc.createTextNode("start with previous line"));
        addLabel("");
        form.appendChild(concurrentWrap);

        const footer = doc.createElement("div");
        footer.style.cssText = "display:flex; justify-content:flex-end; gap:8px; padding:0 10px 10px;";
        const message = doc.createElement("div");
        message.style.cssText = "align-self:center; color:#ffb5a7;";
        message.setAttribute("role", "alert");
        footer.appendChild(message);
        const insert = this._winButton("Insert", async () => {
            const kind = command.value;
            const opt = {
                caption: caption.input.value,
                target: target.input.value,
                view: view.input.value,
                duration: Number(duration.input.value),
                control: setting.input.value,
                value: this._parsePaletteValue(value.input.value),
            };
            if (kind === "image") {
                if (!(opt.duration > 0)) {
                    message.textContent = "Enter a positive duration";
                    return;
                }
                opt.name = image.input.value;
                if (!opt.name) {
                    const selected = file.input.files[0];
                    if (!selected) {
                        message.textContent = "Choose an image file";
                        return;
                    }
                    insert.disabled = true;
                    try {
                        opt.name = await images.importFile(selected);
                    } catch (error) {
                        message.textContent = error.message;
                        return;
                    } finally {
                        insert.disabled = false;
                    }
                    if (images !== this.sv.images || this._palette !== overlay) {
                        images.assets.delete(opt.name);
                        return;
                    }
                }
            }
            if (kind === "orbit") opt.degrees = Number(extra.input.value);
            if (kind === "rise") opt.meters = Number(extra.input.value);
            if (kind === "zoom" && extra.input.value !== "") opt.distance = Number(extra.input.value);
            if (kind === "fade") opt.to = this._parsePaletteValue(extra.input.value);
            let line = buildScriptSnippet(kind, opt);
            if (concurrent.checked) line = "& " + line;
            this._insertSnippet(line);
            this.closeInsertPalette();
        });
        footer.appendChild(insert);
        box.appendChild(footer);

        const setRow = (row, show) => {
            row.label.style.display = show ? "" : "none";
            row.input.style.display = show ? "" : "none";
        };
        let pendingRemoval = null;
        const refreshImages = () => {
            const show = command.value === "image";
            if (pendingRemoval !== null) insert.disabled = false;
            pendingRemoval = null;
            removeImage.textContent = "Remove Image";
            removeImage.hidden = !show || !image.input.value;
            imageNotice.hidden = !show;
            message.textContent = "";
            setRow(image, show);
            setRow(file, show && !image.input.value);
        };
        const refresh = () => {
            const k = command.value;
            refreshImages();
            const needsTarget = ["zoom", "orbit", "track", "rise"].includes(k);
            const needsView = ["view", "fade"].includes(k);
            const needsCaption = k === "text";
            const needsSetting = ["show", "hide", "set"].includes(k);
            const needsValue = k === "set";
            setRow(caption, needsCaption);
            setRow(target, needsTarget);
            setRow(view, needsView);
            setRow(duration, !["show", "hide", "set"].includes(k));
            setRow(setting, needsSetting);
            setRow(value, needsValue);
            setRow(extra, ["zoom", "orbit", "rise", "fade"].includes(k));
            extra.label.textContent = k === "orbit" ? "Degrees" : k === "rise" ? "Meters" : k === "fade" ? "Opacity" : "Distance";
            extra.input.value = k === "orbit" ? "90" : k === "rise" ? "800" : k === "fade" ? "0" : "";
            duration.input.value = k === "view" ? "0" : k === "wait" ? "1" : k === "flyto" ? "0" : "3";
            const current = settings.find((s) => s.value === setting.input.value)?.currentValue;
            if (k === "set" && current !== null && current !== undefined) value.input.value = typeof current === "boolean" ? String(!current) : String(current);
            commandRow.input.focus();
        };
        command.addEventListener("change", refresh);
        image.input.addEventListener("change", refreshImages);
        setting.input.addEventListener("change", refresh);
        overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) this.closeInsertPalette(); });
        overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") this.closeInsertPalette(); }, true);
        doc.body.appendChild(overlay);
        refresh();
    }

    closeInsertPalette() {
        if (this._palette && this._palette.parentNode) this._palette.parentNode.removeChild(this._palette);
        this._palette = null;
    }

    // -----------------------------------------------------------------------
    // SHOW / HIDE / POPOUT
    // -----------------------------------------------------------------------

    // Single visibility hook — the base show()/hide() both route through setVisible(). Opening
    // parses + draws the timeline; closing leaves preview mode.
    setVisible(visible) {
        if (!visible && this.visible) {
            this.sv?._exitAllModes?.();      // closing the editor leaves preview mode
        }
        super.setVisible(visible);
        this.syncDock();
        if (visible) {
            if (!this.fixedLayout) clampBelowMenuBar(this.div);
            // Revealing a timeline selection must keep the prepared preview
            // events, including the camera poses that a fresh parse would lose.
            if (this.sv?._previewing) {
                this.sv.timeline.draw();
                this._renderBackdrop();
                return;
            }
            // Draw the timeline + error squiggles AFTER the parse resolves. parse()
            // now runs the script in a Worker (a macrotask); a setTimeout(0) would
            // race the reply and paint a stale/empty timeline on every open.
            Promise.resolve(this.sv?.parse?.()).then(() => {
                this.sv?.timeline?.draw?.();
                this._renderBackdrop();
            });
        }
    }

    hide() {
        if (this.windowed) this.dockWindow();   // pull the content back from the popup first
        super.hide();                           // → setVisible(false)
    }

    toggle() { this.setVisible(!this.visible); }

    // Pop-out / dock reuse the generic CNodeView path (the ⧉ header icon — same as the other
    // poppable views, e.g. Notes / the AI chat). We only add the editor-specific extras: the
    // timeline canvas needs its key-zoom + resize re-wired to the popup window, and the hover
    // hit-testing's cached character width must be re-measured (popup DPI/zoom may differ).
    popOut() {
        super.popOut();
        this.syncDock();
        const win = this._poppedWindow;
        if (win && !win.closed) {
            this._charW = null;
            this.sv.timeline.attachKeyZoom(win);
            win.addEventListener("resize", () => this.sv.timeline.draw());
            setTimeout(() => this.sv.timeline.draw(), 60);
        }
    }

    dockWindow() {
        super.dockWindow();
        this.syncDock();
        this._charW = null;                      // remeasure back in the main document
        setTimeout(() => this.sv?.timeline?.draw?.(), 60);
    }

    // -----------------------------------------------------------------------
    // BACKDROP  (bold current line + box the hovered number)
    // -----------------------------------------------------------------------

    _cursorLine() {
        const ta = this.textarea;
        if (!ta) return -1;
        return ta.value.slice(0, ta.selectionStart).split("\n").length - 1;
    }

    _escHtml(s) {
        return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    // 0-based line indices mentioned in a list of "line N: …" messages
    _linesFrom(msgs) {
        const s = new Set();
        for (const m of (msgs || [])) {
            const mm = /line (\d+)/.exec(m);
            if (mm) s.add(parseInt(mm[1], 10) - 1);
        }
        return s;
    }

    _renderBackdrop() {
        const ta = this.textarea, bd = this.backdrop;
        if (!ta || !bd) return;
        const lines = ta.value.split("\n");
        const cur = this._cursorLine();
        const hov = this.sv._hoverNum;
        const selectedLine = this.sv._selectedEventLine;
        // Never describe an edit using the previous worker result. Reuse the
        // explanations across hovers, selections and preview ticks.
        let comments;
        if (this._autoComments && this.sv._parsedScript === ta.value) {
            const {events, outFps} = this.sv;
            if (this._commentCache?.events !== events || this._commentCache?.outFps !== outFps) {
                this._commentCache = {events, outFps, lines:scriptAutoComments(lines, events, outFps)};
            }
            comments = this._commentCache.lines;
        }
        // during preview, tint the lines active at the current time yellow
        const active = this.sv._previewing ? this.sv._activeLineSet(this.sv._currentT) : null;
        // wavy-underline lines the parser flagged: red for errors, amber for warnings
        const errLines = this._linesFrom(this.sv.parseErrors);
        const warnLines = this._linesFrom(this.sv.parseWarnings);
        const count = hov?.field === "dur" ? durationBlocks(this.sv.events, this.sv._hoverSeg).size : 0;
        const box = count > 1
            ? '<span style="outline:1.5px solid #65f5ff;border-radius:2px;background:rgba(101,245,255,0.18)">'
            : '<span style="outline:1.5px solid #ffd24a;border-radius:2px;background:rgba(255,210,74,0.18)">';
        let html = "";
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            let h;
            if (hov && hov.line === i) {
                h = this._escHtml(line.slice(0, hov.start)) + box + this._escHtml(line.slice(hov.start, hov.end))
                    + "</span>" + this._escHtml(line.slice(hov.end));
            } else {
                h = this._escHtml(line);
            }
            if (errLines.has(i)) h = '<span style="text-decoration:underline wavy #ff5a5a;text-decoration-skip-ink:none">' + h + "</span>";
            else if (warnLines.has(i)) h = '<span style="text-decoration:underline wavy #ffb84a;text-decoration-skip-ink:none">' + h + "</span>";
            if (active && active.has(i + 1)) h = '<span style="color:#ffd24a">' + h + "</span>";
            if (selectedLine === i + 1) h = '<span style="background:rgba(120,170,255,0.18)">' + h + "</span>";
            if (i === cur) h = "<b>" + h + "</b>";
            if (comments?.[i]) {
                h += '<span class="script-auto-comment" aria-hidden="true" style="color:#8fc9a6;user-select:none">  # '
                    + this._escHtml(comments[i]) + "</span>";
            }
            html += h + (i < lines.length - 1 ? "\n" : "");
        }
        // A textarea gives a final newline its own editable row. A preformatted
        // div needs content there or its scroll range stops one line early.
        // Keep the zero-width placeholder out of the script and its selection.
        bd.innerHTML = html + (ta.value.endsWith("\n") ? "\u200b" : "");
        bd.scrollTop = ta.scrollTop; bd.scrollLeft = ta.scrollLeft;
    }

    // -----------------------------------------------------------------------
    // NUMBER-TOKEN HOVER + WHEEL EDITING
    // -----------------------------------------------------------------------

    _charMetrics() {
        const ta = this.textarea;
        const cs = getComputedStyle(ta);
        const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.4);
        if (!this._charW) {
            const probe = document.createElement("span");
            probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:" + cs.font;
            probe.textContent = "0000000000";
            (ta.ownerDocument.body || document.body).appendChild(probe);
            this._charW = probe.getBoundingClientRect().width / 10;
            probe.remove();
        }
        return {cw: this._charW || 7.2, lh, padL: parseFloat(cs.paddingLeft), padT: parseFloat(cs.paddingTop)};
    }

    // The editable control-number under (row,col): ONLY a parser-recognised number
    // (duration / distance / degrees / fov / &offset) — never a digit inside a quoted
    // caption or a lat,lon,alt coordinate, which control nothing on the timeline.
    // Accepts the mouse up to `pad` chars to either side; nearest wins. Returns
    // {line,start,end,text,field} or null.
    _editableNumberAt(row, col, pad = 0) {
        if (this.sv._parsedScript != null && this.sv._parsedScript !== this.textarea.value) return null;
        const lt = (this.textarea.value.split("\n")[row]) || "";
        if (this._autoComments && col >= lt.length) return null;
        const cands = [];
        // A helper may emit an untimed view before its editable blocks.
        // Separate calls on one line may also have distinct duration tokens.
        for (const ev of this.sv.events) {
            if (ev.spans?.dur && durationRow(ev) === row) cands.push({s:ev.spans.dur, field:"dur"});
            if (ev.line !== row + 1) continue;
            for (const f of ["dist", "deg", "fov"]) if (ev.spans?.[f]) cands.push({s:ev.spans[f], field:f});
            if (ev.offSpan) cands.push({s:ev.offSpan, field:"off"});
        }
        let best = null, bestDist = Infinity;
        for (const {s, field} of cands) {
            let dist = 0;
            if (col < s.start) dist = s.start - col;            // chars to the left
            else if (col >= s.end) dist = col - (s.end - 1);    // chars to the right
            if (dist <= pad && dist < bestDist) {
                best = {line: row, start: s.start, end: s.end, text: lt.slice(s.start, s.end), field};
                bestDist = dist;
            }
        }
        return best;
    }

    _eventForNumber(h) {
        if (!h) return null;
        if (h.field !== "dur") return this.sv._eventOnLine(h.line + 1);
        return this.sv.events.find(e => e.spans?.dur?.start === h.start && durationRow(e) === h.line);
    }

    _numberAtPointer(e) {
        const ta = this.textarea;
        const {cw, lh, padL, padT} = this._charMetrics();
        const rect = ta.getBoundingClientRect();
        const x = e.clientX - rect.left - padL + ta.scrollLeft;
        const y = e.clientY - rect.top - padT + ta.scrollTop;
        const row = Math.floor(y / lh);
        const col = Math.floor(x / cw);
        // accept the mouse up to 2 chars on either side of a control number
        return (y < 0) ? null : this._editableNumberAt(row, col, 2);
    }

    _onEditorHover(e) {
        if (this._numDragging) return;
        const sv = this.sv, ta = this.textarea;
        const found = this._numberAtPointer(e);
        const a = sv._hoverNum;
        const same = (!a && !found) || (a && found && a.line === found.line && a.start === found.start && a.end === found.end);
        ta.style.cursor = found ? "ns-resize" : "";
        if (!same) {
            sv._hoverNum = found;
            sv._hoverSeg = this._eventForNumber(found);
            this._renderBackdrop();
            sv.timeline.draw();   // highlight (or clear) the linked timeline segment
        }
    }

    // per-field floor: a duration must stay > 0 (else its bar vanishes); fov ≥ 1;
    // distance / degrees / offset may legitimately be 0
    _minValForField(field) {
        if (field === "dist" || field === "deg" || field === "off") return 0;
        if (field === "fov") return 1;
        return 0.1;   // dur (and anything unlabelled)
    }

    // Click-drag up/down on a control number adjusts it (the wheel still works).
    // mousedown over a number prevents the textarea's native text selection, so
    // a drag-less click places the caret manually — click-to-edit still works.
    _onEditorMouseDown(e) {
        const sv = this.sv;
        if (e.button !== 0 || !sv._hoverNum) return;
        e.preventDefault();
        const PX_PER_STEP = 7;            // vertical pixels per value step
        const startX = e.clientX, startY = e.clientY;
        let lastY = e.clientY, accum = 0, dragged = false;
        this._numDragging = true;
        const move = (ev) => {
            const dy = lastY - ev.clientY;
            lastY = ev.clientY;
            if (!dragged && Math.abs(ev.clientY - startY) < 3 && Math.abs(ev.clientX - startX) < 3) return;
            dragged = true;
            accum += dy;
            let changed = false;
            while (Math.abs(accum) >= PX_PER_STEP) {
                // dragging up (accum > 0) increments — synthesize the matching
                // deltaY for adjustNumberToken (positive deltaY = increment)
                const deltaY = accum > 0 ? 1 : -1;
                accum -= accum > 0 ? PX_PER_STEP : -PX_PER_STEP;
                const h = sv._hoverNum;
                if (!h) break;
                const res = this.adjustNumberToken(h.line, {start: h.start, end: h.end},
                    deltaY, ev.shiftKey, this._minValForField(h.field));
                if (!res) break;
                h.start = res.start; h.end = res.end; h.text = res.text;
                changed = true;
            }
            if (changed) {
                (this._parsePromise || Promise.resolve()).then(() => {
                    const h = sv._hoverNum;
                    sv._hoverSeg = this._eventForNumber(h);
                    this._renderBackdrop();
                    sv.timeline.draw();
                    if (sv._previewing) sv._scrubTo(sv._currentT);
                });
            }
        };
        this._numberMove = move;
        this._numberEnd = reason => {
            this._numDragging = false;
            if (dragged || reason !== "released") this._suppressClick = true;
            else this._placeCaretAt(e);
        };
    }

    // place the caret at the character under a mouse event (used because the
    // number-drag mousedown suppressed the textarea's own caret placement)
    _placeCaretAt(e) {
        const ta = this.textarea;
        const {cw, lh, padL, padT} = this._charMetrics();
        const rect = ta.getBoundingClientRect();
        const x = e.clientX - rect.left - padL + ta.scrollLeft;
        const y = e.clientY - rect.top - padT + ta.scrollTop;
        const lines = ta.value.split("\n");
        const row = Math.max(0, Math.min(lines.length - 1, Math.floor(y / lh)));
        const col = Math.max(0, Math.min(lines[row].length, Math.round(x / cw)));
        let idx = 0;
        for (let r = 0; r < row; r++) idx += lines[r].length + 1;
        ta.focus();
        try { ta.setSelectionRange(idx + col, idx + col); } catch (e2) {}
    }

    _onEditorWheel(e) {
        const sv = this.sv;
        const h = this._numberAtPointer(e);
        if (!h) return;
        sv._hoverNum = h;
        e.preventDefault();
        const res = this.adjustNumberTokenWheel(h.line, {start: h.start, end: h.end}, e, this._minValForField(h.field));
        if (!res) return;
        h.start = res.start; h.end = res.end; h.text = res.text;
        // the re-parse is async (JS scheduling run) — re-resolve against the new model
        (this._parsePromise || Promise.resolve()).then(() => {
            sv._hoverSeg = this._eventForNumber(h);
            if (!sv._hoverSeg) sv._hoverNum = null;   // keep both highlight surfaces consistent
            this._renderBackdrop();
            sv.timeline.draw();
            if (sv._previewing) sv._scrubTo(sv._currentT);
        });
    }

    adjustNumberTokenWheel(row, span, event, minVal = 0) {
        this._numberWheel ??= new WheelStepAccumulator();
        const steps = this._numberWheel.take(event, `${row}:${span.start}:${!!event.shiftKey}`);
        if (!steps) return null;
        const before = this.captureEdit();
        let result = null;
        for (let i = 0; i < Math.abs(steps); i++) {
            result = this.adjustNumberToken(row, span, -Math.sign(steps), event.shiftKey, minVal);
            if (!result) break;
            span = result;
        }
        const after = this.captureEdit();
        if (before.text !== after.text) UndoManager.add({description: "Adjust script number",
            undo: () => this.restoreEdit(before), redo: () => this.restoreEdit(after)});
        return result;
    }

    // Increment/decrement the number token at lines[row][span.start..span.end] by a
    // mouse-wheel step (1 for ints, 0.1 for decimals, ×10 with Shift), never below
    // minVal. Rewrites the textarea, keeps the caret aligned across width changes,
    // re-parses, and returns the new {start,end,text} span (null if not a clean
    // number). Shared by the editor's number drag and wheel gestures.
    adjustNumberToken(row, span, deltaY, shiftKey, minVal = 0) {
        const ta = this.textarea;
        if (!ta || !span) return null;
        const lines = ta.value.split("\n");
        const line = lines[row];
        if (line === undefined) return null;
        const cur = line.slice(span.start, span.end);
        if (!/^\d*\.?\d+$/.test(cur)) return null;     // only adjust a clean numeric token
        const hasDot = cur.includes(".");
        let step = hasDot ? 0.1 : 1;
        if (shiftKey) step *= 10;
        if (!deltaY) return null;
        const dir = deltaY > 0 ? 1 : -1;
        let val = parseFloat(cur) + dir * step;
        if (!isFinite(val)) return null;
        if (val < minVal) val = minVal;
        // Keep a decimal token decimal (so the 0.1 step survives the whole-number
        // boundary, e.g. 0.9→1.0→1.1) and floor AFTER rounding so an integer step
        // can't collapse the value back below minVal (Math.round(0.1)=0 would).
        let out;
        if (hasDot) {
            out = (Math.round(val * 10) / 10).toFixed(1);
            if (parseFloat(out) < minVal) out = minVal.toFixed(1);
        } else {
            out = String(Math.round(val));
            if (parseFloat(out) < minVal) out = String(Math.ceil(minVal));
        }
        // adjust the caret for any change in the token's character width
        const delta = out.length - (span.end - span.start);
        let lineStart = 0;
        for (let r = 0; r < row; r++) lineStart += lines[r].length + 1;
        const absStart = lineStart + span.start, absEnd = lineStart + span.end;
        let caret = ta.selectionStart;
        if (caret >= absEnd) caret += delta;
        else if (caret > absStart) caret = absStart + out.length;
        lines[row] = line.slice(0, span.start) + out + line.slice(span.end);
        ta.value = lines.join("\n");
        try { ta.selectionStart = ta.selectionEnd = caret; } catch (e2) {}
        markSitchDirty();   // wheel/drag number edits are unsaved work too
        this._parsePromise = this.sv.doParse();   // async; callers chain on it to see the new model
        return {start: span.start, end: span.start + out.length, text: out};
    }
}
