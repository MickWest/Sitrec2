import {commandModifier, wheelPixels, wheelZoomFactor} from "../GestureActions";
import {registerSurfaceInteraction} from "../SurfaceInteraction";
import {CLICK_SLOP_PX} from "../InteractionRouter";
// ScriptTimelineWidget.js — the Scripted Video timeline canvas widget.
//
// Draws the labelled event blocks / view cuts / playhead on the consolidated
// timeline, the script editor or the compact strip during preview/scrub.
// Handles all timeline interaction:
// scrubbing, pointer-centered zoom, panning, and dragging event edges and offsets.
//
// The widget holds a back-reference `sv` to the CScriptedVideoManager, which owns
// the parsed model (events, totalDuration, _currentT) and the shared hover state
// (_hoverSeg/_hoverNum, shared with the editor's number-token hover).

import {clamp} from "./ScriptMath";
import {commandColor, eventLabel} from "./ScriptCommands";
import {durationBlocks, durationRow, replaceNumberSpan} from "./ScriptAuthoring";
import {getControlsContainer} from "../PageStructure";

export class CScriptTimelineWidget {

    // height (px) of the draggable scrollbar strip at the bottom of the timeline
    static get SCROLLBAR_H() { return 6; }

    constructor(sv) {
        this.sv = sv;                 // the CScriptedVideoManager (model + modes)
        this.bottomCanvas = null;     // compact strip in #ControlsBottom during preview
        this._hiddenControls = null;  // saved frame-slider children while replaced
        this.resetForSitch();
    }

    resetForSitch() {
        this.hideBottomStrip();
        this.editorCanvas?._timelineDispose?.();
        this.editorCanvas = null;
        this._gestureMove = this._gestureEnd = this._navigationBefore = null;
        this._playheadHot = false;
        // timeline view (zoom/scroll)
        this.tlZoom = 1;              // 1 = whole timeline visible; >1 = zoomed in
        this.tlOffset = 0;            // left-edge time (seconds) of the visible window
        this._tlDragging = false;     // dragging the playhead
        this._scrollDragging = false;
        this._dragCanvas = null;
        this._editDragging = false;   // dragging a segment edge/body edit
        this._durationDrag = null;
    }

    draw() {
        // A script edit can shrink the range. Repainting must otherwise leave
        // the user's scroll position alone, even when the playhead is offscreen.
        const total = this.sv.totalDuration || 0;
        this.tlOffset = clamp(this.tlOffset, 0, total - total / this.tlZoom);
        this.panel?.draw();
        if (this.editorCanvas && this.editorCanvas.clientWidth > 0) this._drawTimelineTo(this.editorCanvas);
        if (this.bottomCanvas && this.bottomCanvas.clientWidth > 0) this._drawTimelineTo(this.bottomCanvas);
    }

    // Shared timeline geometry so the draw and the hit-test never drift apart.
    _timelineGeom(c) {
        const w = c.clientWidth || 320, h = c.clientHeight || 40;
        const sv = this._durationDrag?.preview ?? this.sv;
        const total = sv.totalDuration || 1;
        // Keep seconds per pixel fixed as the script grows or shrinks.
        const span = this._durationDrag?.span ?? total / this.tlZoom;
        const x = (t) => ((t - this.tlOffset) / span) * w;
        const compact = h < 44;
        const numLanes = sv._numLanes || 1;
        // top "ruler" strip: a dedicated always-scrub zone (~22% of height). Lanes
        // start below it. ~10px on the compact strip, ~13px in the editor.
        const rulerH = Math.min(24, Math.max(9, Math.round(h * 0.22)));
        const padTop = rulerH + (c === this.panel?.canvas && h >= 92 ? 23 : 0);
        const padBot = compact ? 1 : 13;   // room for duration label when not compact
        const gap = compact ? 1 : 2;
        const laneH = Math.max(3, (h - padTop - padBot - gap * (numLanes - 1)) / numLanes);
        return {w, h, total, span, x, compact, numLanes, rulerH, padTop, padBot, gap, laneH};
    }

    // x pixel of the playhead on canvas c (content-box coords)
    _playheadX(c) { return this._timelineGeom(c).x(this.sv._currentT); }

    // is a content-box x within the playhead's fat (±6px) grab zone?
    _nearPlayhead(c, px) { return Math.abs(px - this._playheadX(c)) <= 6; }

    // Snap a scrub time to nearby view-cut / segment edges (within ~5px), unless
    // bypassed (Cmd/Ctrl held for free positioning).
    _snapTime(c, t, bypass) {
        if (bypass) return t;
        const g = this._timelineGeom(c);
        const tol = 5 / (g.w || 1) * g.span;   // 5px in seconds at the current zoom
        let best = t, bestD = tol;
        const consider = (tt) => { const d = Math.abs(tt - t); if (d < bestD) { bestD = d; best = tt; } };
        for (const e of this.sv.events) {
            if (e.type === "view") consider(e.start);
            if (e.dur > 0) { consider(e.start); consider(e.start + e.dur); }
        }
        return best;
    }

    _hitAtTimeline(c, clientX, clientY) {
        if (this.sv.totalDuration <= 0 || !this.sv.events) return null;
        const r = c.getBoundingClientRect();
        const px = clientX - r.left - (c.clientLeft || 0);   // strip the canvas border
        const py = clientY - r.top - (c.clientTop || 0);
        const g = this._timelineGeom(c);
        // the bottom strip is the scrollbar when zoomed — don't treat it as a segment
        const sb = this.tlZoom > 1.001 ? CScriptTimelineWidget.SCROLLBAR_H : 0;
        // the top ruler is the dedicated scrub zone — never a segment
        if (py < g.padTop || py >= g.h - sb) return null;
        let body, edge;
        for (const e of this.sv.events) {
            if (!(e.dur > 0)) continue;
            const y0 = g.padTop + (e._lane || 0) * (g.laneH + g.gap);
            if (py < y0 || py > y0 + g.laneH) continue;
            const x0 = g.x(e.start), bw = Math.max(2, g.x(e.start + e.dur) - x0);
            if (px < x0) continue;
            const dx = px - (x0 + bw);
            if (dx <= 0) body = {seg:e, part:"body", x0, bw};
            // Catch the visible boundary from either side. A narrow block
            // keeps the middle of its body available for clicks and moves.
            if (dx >= -Math.min(7, bw / 3) && dx <= (e.spans?.dur ? 3 : 0)
                && (!edge || Math.abs(dx) < Math.abs(px - (edge.x0 + edge.bw)))) {
                edge = {seg:e, part:"right", x0, bw};
            }
        }
        return edge ?? body ?? null;
    }

    _canMoveEvent(e) {
        if (!e || !e.line || e.includedFrom) return false;
        const line = (this.sv.getScriptText().split("\n")[e.line - 1]) || "";
        return /^\s*&/.test(line);
    }

    _drawTimelineTo(c) {
        const sv = this._durationDrag?.preview ?? this.sv;
        const w = c.clientWidth || 320, h = c.clientHeight || 40;
        if (c.width !== w) c.width = w;
        if (c.height !== h) c.height = h;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#16181d"; ctx.fillRect(0, 0, w, h);

        const g = this._timelineGeom(c);
        const total = g.total, span = g.span, x = g.x, compact = g.compact;
        const padTop = g.padTop, gap = g.gap, laneH = g.laneH;

        // top ruler strip: the always-scrub zone (subtly tinted, with a divider)
        ctx.fillStyle = "#202531"; ctx.fillRect(0, 0, w, g.rulerH);
        ctx.strokeStyle = "rgba(255,255,255,0.10)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, g.rulerH + 0.5); ctx.lineTo(w, g.rulerH + 0.5); ctx.stroke();
        if (g.rulerH >= 17) {
            const target = span * 76 / w;
            const scale = 10 ** Math.floor(Math.log10(target));
            const step = ([1, 2, 5, 10].find(n => n * scale >= target) ?? 10) * scale;
            ctx.font = "11px system-ui";
            ctx.textBaseline = "middle";
            ctx.textAlign = "left";
            ctx.fillStyle = "#c4cddd";
            for (let i = Math.ceil(this.tlOffset / step); i * step < this.tlOffset + span; i++) {
                const t = i * step;
                ctx.fillRect(x(t), g.rulerH - 5, 1, 5);
                ctx.fillText(+t.toFixed(4) + "s", x(t) + 4, g.rulerH / 2);
            }
        }

        // Keep the output-time ruler monotonic even when successive shots
        // jump to another camera, hold a frame, replay or run backwards.
        if (padTop > g.rulerH) {
            for (const seg of sv.timeMap().segments) {
                const left = Math.max(0, x(seg.screenIn)), right = Math.min(w, x(seg.screenOut));
                if (right <= left) continue;
                const from = Math.round(seg.sourceIn), to = Math.round(seg.sourceOut);
                ctx.fillStyle = "#263542";
                ctx.fillRect(left, g.rulerH, right - left - 1, padTop - g.rulerH - 1);
                ctx.fillStyle = from === to ? "#ffcd76" : "#95dbff";
                const label = from === to ? "Hold f" + from : "f" + from + " → f" + to;
                if (ctx.measureText(label).width + 12 < right - left)
                    ctx.fillText(label, left + 6, (g.rulerH + padTop) / 2);
            }
        }

        const selected = sv.selectedEvent();
        const drag = this._durationDrag;
        const focus = drag?.seg ?? sv._hoverSeg ?? selected;
        // A single camera instruction can generate hundreds of sub-pixel
        // beats. Outline its continuous run when navigating from the editor.
        const group = sv._selectedFromEditor && selected && sv.cameraBeats.includes(selected);
        let selectionEnd = selected ? selected.start + selected.dur : 0;
        // Keep the handle visible while the worker catches up with the pointer.
        const bars = drag ? drag.bars : sv.events;
        for (const e of bars) {
            if (!(e.dur > 0)) continue;
            if (group && e.line === selected.line && e.type === selected.type
                && e._lane === selected._lane && Math.abs(e.start - selectionEnd) < 1e-6) {
                selectionEnd = e.start + e.dur;
            }
            const lane = e._lane || 0;
            const y = padTop + lane * (laneH + gap);
            const dur = drag?.blocks.has(e) ? drag.dur : e.dur;
            const x0 = x(e.start), bw = Math.max(2, x(e.start + dur) - x0);
            ctx.fillStyle = e.invalid ? "#7a2a2a" : commandColor(e.type);
            ctx.fillRect(x0, y, bw, laneH);
            ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = 1;
            ctx.strokeRect(x0 + 0.5, y + 0.5, bw - 1, laneH - 1);
            // Each caption has its own preview, even when a helper generated the whole lane.
            const hover = sv._hoverSeg;
            if (!drag && hover && (hover.spans?.dur || hover.type === "text" ? hover === e : e.line === hover.line)) {
                ctx.strokeStyle = "#ffd24a"; ctx.lineWidth = 2;
                ctx.strokeRect(x0 + 1, y + 1, Math.max(1, bw - 2), Math.max(1, laneH - 2));
            }
            if (bw > 24 && laneH >= 11) {
                ctx.fillStyle = "#fff"; ctx.font = laneH >= 30 ? "12px system-ui" : "10px sans-serif";
                ctx.textBaseline = "middle"; ctx.textAlign = "left";
                ctx.save(); ctx.beginPath(); ctx.rect(x0, y, bw, laneH); ctx.clip();
                const label = eventLabel(e) + (laneH >= 30 ? "  ·  " + +dur.toFixed(3) + "s" : "");
                ctx.fillText(label, Math.max(0, x0) + 5, y + laneH / 2);
                ctx.restore();
            }
        }

        // view cuts: full-height line, label sits just BELOW the ruler (out of the
        // scrub zone) so it never competes with the ruler / playhead handle
        for (const e of sv.events) {
            if (e.type !== "view") continue;
            const xx = x(e.start);
            ctx.strokeStyle = e === selected ? "#ffffff" : "#cfd3da";
            ctx.lineWidth = e === selected ? 5 : 1.5;
            ctx.beginPath(); ctx.moveTo(xx, padTop); ctx.lineTo(xx, h); ctx.stroke();
            if (!compact) {
                ctx.fillStyle = "#cfd3da"; ctx.font = "9px sans-serif";
                ctx.textBaseline = "top"; ctx.textAlign = "left";
                ctx.fillText(e.view, xx + 2, padTop + 1);
            }
        }

        // Draw last so neighbouring short blocks can't paint over the outline.
        if (!drag && selected?.dur > 0 && (group || selected !== sv._hoverSeg)) {
            const y = padTop + (selected._lane || 0) * (laneH + gap);
            const left = x(selected.start);
            ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
            ctx.strokeRect(left + 1.5, y + 1.5, Math.max(3, x(selectionEnd) - left - 3), Math.max(1, laneH - 3));
        }

        // playhead (always shown so scrubbing position is visible too); the grab
        // triangle lives in the ruler. Brighter when hovered/dragging.
        const px = x(sv._currentT);
        if (px >= -1 && px <= w + 1) {
            const hot = this._playheadHot || this._tlDragging;
            ctx.fillStyle = hot ? "#ffe680" : "#ffd24a";
            const th2 = Math.min(7, g.rulerH);
            ctx.beginPath(); ctx.moveTo(px - 5, 0); ctx.lineTo(px + 5, 0); ctx.lineTo(px, th2); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = hot ? "#ffe680" : "#ffd24a"; ctx.lineWidth = hot ? 2 : 1.5;
            ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
        }

        if (focus?.spans?.dur) this._drawDurationHandles(ctx, g, focus);

        // scrollbar showing/controlling the visible window when zoomed in
        if (this.tlZoom > 1.001) {
            const sbH = CScriptTimelineWidget.SCROLLBAR_H;
            const {left, width} = this._scrollbarGeom(g);
            ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.fillRect(0, h - sbH, w, sbH);
            ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.fillRect(left, h - sbH, width, sbH);
        }

        // current-time / duration label (only where there's room)
        if (!compact) {
            ctx.fillStyle = "#aab"; ctx.font = "10px sans-serif";
            ctx.textAlign = "right"; ctx.textBaseline = "bottom";
            ctx.fillText(sv._currentT.toFixed(1) + " / " + total.toFixed(1) + "s"
                + (this.tlZoom > 1.001 ? "  ×" + this.tlZoom.toFixed(1) : ""), w - 3, h - 1);
        }
    }

    // Draw after adjacent blocks and the playhead. The same source number
    // can control several overlapping layers or repeated shots.
    _drawDurationHandles(ctx, g, focus) {
        const drag = this._durationDrag;
        const blocks = drag?.blocks ?? durationBlocks(this.sv.events, focus);
        const linked = blocks.size > 1;
        const color = linked ? "#65f5ff" : "#fff";
        const dur = drag?.dur ?? focus.dur;
        for (const e of blocks) {
            const y = g.padTop + (e._lane || 0) * (g.laneH + g.gap);
            const left = g.x(e.start), right = Math.max(left + 2, g.x(e.start + dur));
            if (linked || drag) {
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.strokeRect(left + 1, y + 1, Math.max(1, right - left - 2), Math.max(1, g.laneH - 2));
            }
            const h = Math.min(18, g.laneH * .65), top = y + (g.laneH - h) / 2;
            ctx.fillStyle = "#14202d";
            ctx.fillRect(right - 5, top - 1, 5, h + 2);
            ctx.fillStyle = color;
            ctx.fillRect(right - 4, top, 3, h);
        }
        if (!linked && !drag) return;
        const text = +dur.toFixed(3) + "s" + (linked ? " · " + blocks.size + " linked blocks" : "");
        ctx.font = "bold 11px system-ui";
        ctx.textAlign = "left"; ctx.textBaseline = "middle";
        const w = ctx.measureText(text).width + 12;
        const x = clamp(g.x(focus.start + dur) - w / 2, 0, Math.max(0, g.w - w));
        ctx.fillStyle = color;
        ctx.fillRect(x, 0, w, 16);
        ctx.fillStyle = "#14202d";
        ctx.fillText(text, x + 6, 8);
    }

    // time at a pixel x on a timeline canvas (accounts for zoom/scroll). Strips the
    // canvas border and divides by the content-box width so it lands exactly on the
    // drawn bars/playhead (same convention as _hitAtTimeline / _drawTimelineTo).
    _timeAtX(c, clientX) {
        const r = c.getBoundingClientRect();
        const px = clientX - r.left - (c.clientLeft || 0);
        const frac = clamp(px / (c.clientWidth || r.width), 0, 1);
        const span = this.sv.totalDuration / this.tlZoom;
        return clamp(this.tlOffset + frac * span, 0, this.sv.totalDuration);
    }

    // A canvas has one owner for scrub, event editing and scrollbar movement.
    attach(c, view) {
        c._timelineDispose?.();
        c.tabIndex = 0;
        c.setAttribute("aria-label", "Script timeline");
        const releaseZoom = this.attachKeyZoom(c);
        c.style.cursor = "ew-resize";
        c.title = "Wheel to zoom • Shift-wheel to pan • Drag a right edge to change duration • Drag the ruler to scrub";
        const leave = () => this._onTimelineLeave(c);
        c.addEventListener("pointerleave", leave);
        let pressed;
        const unregister = registerSurfaceInteraction(c, {
            profile: "timeline",
            model: this, view, id: `timeline:${c === this.bottomCanvas ? "bottom" : c === this.panel?.canvas ? "panel" : "editor"}`,
            enabled: () => c !== this.panel?.canvas || !this.panel.editor.m.locked(),
            begin: e => {
                c.focus({preventScroll: true});
                this._gestureMove = this._gestureEnd = null;
                this._navigationBefore = {time: this.sv._currentT, offset: this.tlOffset};
                const hit = this._hitAtTimeline(c, e.clientX, e.clientY);
                pressed = hit?.seg;
                this._onTimelineMouseDown(c, e, hit);
            },
            click: () => this._openTimelineEvent(pressed),
            move: e => this._gestureMove?.(e),
            end: (e, reason) => {
                this._gestureEnd?.(e, reason);
                this._gestureMove = this._gestureEnd = null;
                if (reason === "rollback") {
                    this.tlOffset = this._navigationBefore.offset;
                    this.sv._scrubTo(this._navigationBefore.time);
                }
            },
            hover: e => { if (e) this._updateTimelineHover(c, e.clientX, e.clientY); else leave(); },
            wheel: e => this._onTimelineWheel(c, e),
            snapshot: () => this.sv.editor.captureEdit(),
            restore: state => { this.sv.editor.restoreEdit(state).then(() => this.draw()); },
            undo: "Edit timeline event",
        });
        c._timelineDispose = () => { releaseZoom(); unregister(); c.removeEventListener("pointerleave", leave); };
    }

    // Hovering a timeline segment highlights it and its duration number in the editor.
    _updateTimelineHover(c, clientX, clientY) {
        if (this._tlDragging || this._editDragging) return;
        const sv = this.sv;
        const r = c.getBoundingClientRect();
        const px = clientX - r.left - (c.clientLeft || 0);
        // playhead grab zone highlight (redraw only when it changes)
        const wasHot = !!this._playheadHot;
        this._playheadHot = this._nearPlayhead(c, px);
        if (this._playheadHot !== wasHot) this.draw();
        const hit = this._hitAtTimeline(c, clientX, clientY);
        const seg = hit ? hit.seg : null;
        if (!hit || this._playheadHot || (hit.part === "right" && seg.spans?.dur)) c.style.cursor = "ew-resize";
        else if (hit.part === "body" && this._canMoveEvent(seg)) c.style.cursor = "grab";
        else c.style.cursor = "pointer";
        // Follow individual captions, but avoid rebuilding the editor for every
        // frame of a camera move generated by one script line.
        const prev = sv._hoverSeg;
        const individual = prev?.spans?.dur || seg?.spans?.dur || prev?.type === "text" || seg?.type === "text";
        if (individual ? prev !== seg : prev?.line !== seg?.line) {
            sv._hoverSeg = seg;
            sv._hoverNum = seg ? sv._durTokenForEvent(seg) : null;
            sv.editor._renderBackdrop();
            this.draw();
        }
    }

    _onTimelineLeave(c) {
        if (this._tlDragging || this._durationDrag) return;
        const sv = this.sv;
        c.style.cursor = "ew-resize";
        if (this._playheadHot) { this._playheadHot = false; this.draw(); }
        if (sv._hoverSeg || sv._hoverNum) {
            sv._hoverSeg = null; sv._hoverNum = null;
            sv.editor._renderBackdrop(); this.draw();
        }
    }

    _openTimelineEvent(seg) {
        if (!seg) return;
        this.sv.selectEvent(seg);
        if (seg.line) this.sv.editor.selectLine(seg.line);
        this.sv._scrubTo(seg.start);
    }

    _onTimelineMouseDown(c, ev, hit) {
        const r = c.getBoundingClientRect();
        const y = ev.clientY - r.top - (c.clientTop || 0);
        // bottom strip drags the scrollbar (only meaningful when zoomed in)
        if (this.tlZoom > 1.001 && y >= (c.clientHeight || r.height) - CScriptTimelineWidget.SCROLLBAR_H) {
            this._beginScrollDrag(c, ev);
            return;
        }
        // A cut often leaves the playhead exactly on the handle. The ruler
        // remains available to scrub there, even when the handle wins below.
        const px = ev.clientX - r.left - (c.clientLeft || 0);
        const duration = hit?.part === "right" && hit.seg.spans?.dur;
        if (!hit || (!duration && this._nearPlayhead(c, px))) { this._beginTimelineDrag(c, ev); return; }
        // A click on a movable block or its edge should navigate without
        // inserting an offset or rewriting the duration. Wait for a real drag.
        if (!duration && !(hit.part === "body" && this._canMoveEvent(hit.seg))) return;
        this._gestureMove = move => {
            if (Math.hypot(move.clientX - ev.clientX, move.clientY - ev.clientY) <= CLICK_SLOP_PX) return;
            this._gestureMove = null;
            this.sv.selectEvent(hit.seg);
            if (duration) this._beginDurationDrag(c, ev, hit.seg);
            else this._beginOffsetDrag(c, ev, hit.seg);
            this._gestureMove?.(move);
        };
    }

    _setDurationBars(drag, events, seg) {
        drag.seg = seg;
        drag.blocks = durationBlocks(events, seg);
        drag.bars = [...events.filter(e => !drag.blocks.has(e)), ...drag.blocks];
    }

    // Awaited commands move the script clock, parallel captions and absolute
    // cues may not. Let the script decide. Keep just one request in flight
    // and pick up the latest pointer position when it returns.
    async _reflowDuration(drag) {
        const sv = this.sv, original = drag.original;
        const row = durationRow(original);
        while (this._durationDrag === drag && drag.previewDur !== drag.dur) {
            const dur = drag.dur;
            const edit = replaceNumberSpan(drag.source, row, original.spans.dur, dur);
            if (!edit) return;
            const model = await sv.previewTimeline(edit.text);
            if (this._durationDrag !== drag || sv.events !== drag.events) return;
            drag.previewDur = dur;
            // Find the same occurrence even if the new number has more digits.
            const seg = model.events[drag.index];
            if (!seg?.spans?.dur || durationRow(seg) !== row || seg.spans.dur.start !== edit.span.start) continue;
            drag.preview = model;
            this._setDurationBars(drag, model.events, seg);
            this.draw();
        }
    }

    _beginDurationDrag(c, ev, seg) {
        ev.preventDefault();
        const sv = this.sv;
        const {span, w} = this._timelineGeom(c);
        const drag = this._durationDrag = {original:seg, events:sv.events, index:sv.events.indexOf(seg),
            source:sv._parsedScript, span, dur:seg.dur, previewDur:seg.dur};
        this._setDurationBars(drag, sv.events, seg);
        this._editDragging = true;
        c.style.cursor = "ew-resize";
        this._gestureMove = e => {
            const dx = e.clientX - ev.clientX;
            drag.dur = dx === 0 ? seg.dur : Math.max(.1, Math.round((seg.dur + dx * span / w) * 10) / 10);
            if (!drag.pending && drag.dur !== drag.previewDur && drag.source != null && drag.source === sv.getScriptText()) {
                drag.pending = this._reflowDuration(drag).finally(() => { drag.pending = null; });
            }
            this.draw();
        };
        this._gestureEnd = (e, reason) => {
            this._durationDrag = null;
            this._editDragging = false;
            if (reason === "released" && drag.dur !== seg.dur && sv.events.includes(seg)
                && (sv._parsedScript == null || sv._parsedScript === sv.getScriptText())) {
                sv.editor.setNumberToken(durationRow(seg), seg.spans.dur, drag.dur, .1);
                sv.editor._parsePromise?.then(() => {
                    if (sv._previewing) sv._scrubTo(sv._currentT);
                });
            }
            this.draw();
            if (e) this._updateTimelineHover(c, e.clientX, e.clientY);
        };
    }

    _beginOffsetDrag(c, ev, seg) {
        ev.preventDefault();
        this._editDragging = true;
        c.style.cursor = "grabbing";
        const row = seg.line - 1;
        let span = seg.offSpan ? {...seg.offSpan} : this.sv.editor.ensureOffsetToken(row);
        if (!span) { this._editDragging = false; return; }
        const line = (this.sv.getScriptText().split("\n")[row]) || "";
        const startOffset = parseFloat(line.slice(span.start, span.end)) || 0;
        const grabDt = this._timeAtX(c, ev.clientX) - seg.start;
        const apply = (e) => {
            const newStart = this._timeAtX(c, e.clientX) - grabDt;
            const newOffset = Math.max(0, startOffset + (newStart - seg.start));
            const nextSpan = this.sv.editor.setNumberToken(row, span, newOffset, 0);
            if (nextSpan) span = nextSpan;
            this.draw();
            if (this.sv._previewing) this.sv._scrubTo(this.sv._currentT);
        };
        const up = (e) => {
            this._editDragging = false;
            if (e) this._updateTimelineHover(c, e.clientX, e.clientY);
        };
        this._gestureMove = apply; this._gestureEnd = up;
    }

    // The surface adapter routes scrub movement through its document session.
    _beginTimelineDrag(c, ev) {
        ev.preventDefault();
        const sv = this.sv;
        if (sv.totalDuration <= 0) { sv.parse(); sv.prepare(); }
        if (sv.totalDuration <= 0) return;
        this._tlDragging = true;
        this._dragCanvas = c;
        const scrubAt = (e) => {
            const cc = this._dragCanvas; if (!cc) return;
            sv._scrubTo(this._snapTime(cc, this._timeAtX(cc, e.clientX), commandModifier(e)));
        };
        scrubAt(ev);
        const move = (e) => scrubAt(e);
        const up = (e) => {
            this._tlDragging = false; this._dragCanvas = null;
            // re-evaluate hover at the release point (clears a stale highlight if the
            // drag ended off a bar / off the canvas)
            if (e) this._updateTimelineHover(c, e.clientX, e.clientY);
        };
        this._gestureMove = move; this._gestureEnd = up;
    }

    // At high zoom the minimum thumb width changes the available travel.
    // Use the same scale for painting and dragging so both ends stay reachable.
    _scrollbarGeom({w, span, total}) {
        const width = Math.min(w, Math.max(10, w * span / total));
        const travel = w - width;
        const maxOffset = total - span;
        const left = maxOffset > 0 ? travel * this.tlOffset / maxOffset : 0;
        return {left, width, travel, maxOffset};
    }

    _beginScrollDrag(c, ev) {
        ev.preventDefault();
        if (this.sv.totalDuration <= 0) return;
        const {left, width, travel, maxOffset} = this._scrollbarGeom(this._timelineGeom(c));
        if (travel <= 0) return;
        const x = ev.clientX - c.getBoundingClientRect().left - (c.clientLeft || 0);
        const onThumb = x >= left && x <= left + width;
        // A track click centres the thumb. A thumb press keeps the grab point.
        const start = onThumb ? left : x - width / 2;
        this._scrollDragging = true;
        this._gestureMove = e => {
            const position = start + (e.clientX - ev.clientX);
            this.tlOffset = clamp(position / travel, 0, 1) * maxOffset;
            this.draw();
        };
        this._gestureEnd = () => { this._scrollDragging = false; };
        if (!onThumb) this._gestureMove(ev);
    }

    // Only the focused canvas owns zoom, including in a detached editor.
    attachKeyZoom(canvas) {
        const handler = (e) => {
            if (!(commandModifier(e))) return;
            const k = e.key, code = e.code;
            if (k === "=" || k === "+" || code === "Equal" || code === "NumpadAdd") {
                e.preventDefault(); e.stopPropagation(); this._zoomTimeline(1.5);
            } else if (k === "-" || k === "_" || code === "Minus" || code === "NumpadSubtract") {
                e.preventDefault(); e.stopPropagation(); this._zoomTimeline(1 / 1.5);
            } else if (k === "0" || code === "Digit0") {
                e.preventDefault(); e.stopPropagation(); this.tlZoom = 1; this.tlOffset = 0; this.draw();
            }
        };
        canvas.addEventListener("keydown", handler);
        return () => canvas.removeEventListener("keydown", handler);
    }

    _onTimelineWheel(c, ev) {
        if (this.sv.totalDuration <= 0) return;
        ev.preventDefault();
        // Match the graph editor's horizontal pan gesture across the whole canvas.
        if (!commandModifier(ev) && (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY))) {
            const {span, w, total} = this._timelineGeom(c);
            this.tlOffset = clamp(this.tlOffset + wheelPixels(ev, {dominant:true}) * span / w, 0, total - span);
            this.draw();
        } else {
            const factor = wheelZoomFactor(ev, "timeline");
            if (factor !== 1) this._zoomTimelineAt(factor, this._timeAtX(c, ev.clientX));
        }
        this._updateTimelineHover(c, ev.clientX, ev.clientY);
    }

    // zoom the timeline about the playhead (or visible centre if it's off-screen)
    _zoomTimeline(factor) {
        const span = (this.sv.totalDuration || 1) / this.tlZoom;
        let centerT = this.sv._currentT;
        if (centerT < this.tlOffset || centerT > this.tlOffset + span) centerT = this.tlOffset + span / 2;
        this._zoomTimelineAt(factor, centerT);
    }

    // zoom keeping the given time anchored under its current pixel (zoom-at-cursor)
    _zoomTimelineAt(factor, centerT) {
        const total = this.sv.totalDuration || 1;
        const span = total / this.tlZoom;
        const frac = span > 0 ? clamp((centerT - this.tlOffset) / span, 0, 1) : 0.5;
        const maxZoom = Math.max(1, total / 0.5);
        this.tlZoom = clamp(this.tlZoom * factor, 1, maxZoom);
        const newSpan = total / this.tlZoom;
        this.tlOffset = clamp(centerT - frac * newSpan, 0, Math.max(0, total - newSpan));
        this.draw();
    }

    // Explicit seeks and Play reveal the playhead. During continuous playback
    // follow it across an edge only if it was visible before the tick.
    revealPlayhead(previousTime) {
        if (this.tlZoom <= 1.001 || this._scrollDragging) return;
        const span = this.sv.totalDuration / this.tlZoom;
        const visible = t => t >= this.tlOffset && t < this.tlOffset + span;
        if (previousTime !== undefined && !visible(previousTime)) return;
        if (!visible(this.sv._currentT)) {
            this.tlOffset = clamp(this.sv._currentT - span / 2, 0, Math.max(0, this.sv.totalDuration - span));
        }
    }

    // Replace the normal bottom frame slider with the scripted timeline during preview.
    showBottomStrip() {
        this.panel?.open();
        if (this.panel?.editor.mode === "dock") return;
        const cc = getControlsContainer();
        if (!cc || this.bottomCanvas) return;
        this._hiddenControls = [];
        for (const child of Array.from(cc.children)) {
            this._hiddenControls.push([child, child.style.display]);
            child.style.display = "none";
        }
        const strip = this.strip = document.createElement("div");
        strip.dataset.interactionNative = "";
        strip.style.cssText = "display:flex;width:100%;height:100%;z-index:1002;position:relative;";
        const control = (label, action) => {
            const b = document.createElement("button");
            b.textContent = label;
            b.style.cssText = "background:#303641;color:#e2e6ee;border:0;margin-right:2px;cursor:pointer";
            b.onclick = action;
            strip.append(b);
        };
        if (this.sv.openTimeline) control("▴ Script", this.sv.openTimeline);
        control("Stop", () => this.sv.stopAll());
        const c = this.bottomCanvas = document.createElement("canvas");
        c.style.cssText = "display:block;flex:1;min-width:0;height:100%";
        this.attach(c);
        strip.append(c);
        cc.appendChild(strip);
    }

    hideBottomStrip() {
        this.bottomCanvas?._timelineDispose?.();
        this.strip?.remove();
        this.strip = null;
        this.bottomCanvas = null;
        if (this._hiddenControls) {
            for (const [el, d] of this._hiddenControls) el.style.display = d;
            this._hiddenControls = null;
        }
    }
}
