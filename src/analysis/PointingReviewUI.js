import css from "./PointingReview.css?raw";
import {readPointingFile, reviewCSV} from "./PointingFiles";
import {bestOverlap, nearestIndex, reviewEvents, updateObservations, sampleAt, summarize} from "./PointingReview";
import {drawPicture, drawTimeline} from "./PointingPlots";

const template = `
<style>${css}</style>
<header>
  <h2>MISB Pointing Review</h2>
  <input type="file" data-id="files" multiple accept=".ts,.mts,.m2ts,.klv" hidden>
  <input type="file" data-id="folder" webkitdirectory multiple hidden>
  <button data-id="add" class="primary">Add files</button><button data-id="browse">Add folder</button>
  <button data-id="cancel" hidden>Stop scan</button>
  <button data-id="save" disabled>Export CSV</button><button data-id="clear" disabled>Clear</button>
  <button data-id="close">Close</button>
</header>
<div class="bar" hidden>
  <select data-id="polarity" aria-label="Object brightness">
    <option value="bright">Auto Bright Spot</option><option value="dark">Auto Dark Spot</option>
  </select>
  <button class="primary" data-id="track">Track balloon</button>
  <button data-id="import" disabled>Add to sitch</button>
  <button data-id="compare" hidden title="Compare reconstructed intervals with the recorded reference. Reopen MISB Pointing Review to return here."></button>
  <label data-id="manualLabel" hidden><input type="checkbox" data-id="manual" checked>Use manual marks</label>
  <span data-id="fit" role="status"></span>
</div>
<div data-id="errors"></div>
<div data-id="empty">
  <h3>Compare the same moment across cameras</h3>
  <p>Drop recorded TS or KLV files here. Line up the clips by UTC, inspect where the camera was pointing and check your own observations against recorded coordinates.</p>
  <p>Files stay on this device. The current scene stays open.</p>
</div>
<div class="controls" hidden>
  <select data-id="sync" aria-label="Synchronize"><option value="utc">UTC sync</option><option value="elapsed">Align starts</option></select>
  <select data-id="mode" aria-label="Pointing source"><option value="auto">Angles first</option><option value="angles">Angles only</option><option value="center">Frame center only</option></select>
  <select data-id="layout" aria-label="Layout"><option value="wall">Compare</option><option value="single">Focus</option></select>
  <label><input type="checkbox" data-id="video" checked>Video</label>
  <label><input type="checkbox" data-id="overlay" checked>Overlays</label>
  <label><input type="checkbox" data-id="reveal">Show reference</label>
  <button data-id="overlap" hidden>Best overlap</button>
  <select data-id="follow" aria-label="Magnifier" title="Keep each view centered on the selected position when available">
    <option value="free">Free zoom</option><option value="ref">Follow reference</option><option value="observation">Follow marks</option>
  </select>
  <button data-id="reset">Reset zoom</button>
</div>
<main hidden><div class="wall"></div><aside>
  <div class="row" title="Join manual observations across at most this many seconds">
    <label>Join marks <select data-id="join"><option value="0">Off</option><option value="1">≤ 1 s</option><option value="2">≤ 2 s</option><option value="5">≤ 5 s</option></select></label>
  </div>
  <section></section></aside></main>
<div class="bar" hidden>
  <button data-id="prev" title="Previous record (left arrow)">◀</button>
  <button data-id="play">Play</button>
  <button data-id="next" title="Step forward (right arrow)">▶</button>
  <select data-id="stride" aria-label="Step size" title="Arrow key step size">
    <option value="0">1 record</option><option value="0.25">¼ s</option><option value="1">1 s</option><option value="5">5 s</option>
  </select>
  <select data-id="speed" aria-label="Speed"><option value=".1">0.1×</option><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
  <output data-id="clock"></output><input type="range" data-id="seek" min="0" step="1" aria-label="Review time">
  <select data-id="metric" aria-label="Timeline metric">
    <option value="offset">Reference offset °</option><option value="disagreement">Axes difference °</option>
    <option value="observedOffset">Marked offset °</option><option value="error">Observation error px</option>
    <option value="rate">Pointing rate °/s</option><option value="v">Vertical FOV °</option>
  </select>
  <label title="Scale all timelines to the same maximum"><input type="checkbox" data-id="common">Shared scale</label>
</div>
<div class="tracks" hidden></div>
<footer><span data-id="status">Local review · TS, MTS, M2TS, KLV</span><span data-id="legend"></span></footer>`;

const number = (v, digits = 3) => Number.isFinite(v) ? v.toFixed(digits) : "—";
const clock = t => new Date(t / 1000).toISOString().slice(11, 23);
const full = () => ({factor: 1, x: 0, y: 0});
const label = c => "#" + c.id + "  " + c.name + (c.pid == null ? "" : "  ·  PID " + c.pid);
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

function button(text, fn) {
    const b = document.createElement("button");
    b.className = "item";
    b.textContent = text;
    b.onclick = fn;
    return b;
}

function point(event, zoom) {
    const box = event.currentTarget.getBoundingClientRect();
    return {x: zoom.x + ((event.clientX - box.left) / box.width - 0.5) / zoom.factor,
        y: zoom.y + ((event.clientY - box.top) / box.height - 0.5) / zoom.factor};
}

class Review {
    constructor() {
        const dialog = this.dialog = document.createElement("dialog");
        dialog.id = "pointing-review";
        dialog.setAttribute("aria-label", "MISB Pointing Review");
        dialog.innerHTML = template;
        document.body.append(dialog);
        const ui = this.ui = Object.fromEntries([...dialog.querySelectorAll("[data-id]")].map(el => [el.dataset.id, el]));
        this.clips = [];
        this.cards = [];
        this.tracks = [];
        this.time = 0;
        this.panel = dialog.querySelector("aside section");
        this.wall = dialog.querySelector(".wall");
        ui.add.onclick = () => ui.files.click();
        ui.browse.onclick = () => ui.folder.click();
        for (const input of [ui.files, ui.folder]) input.onchange = () => {
            this.load([...input.files]);
            input.value = "";
        };
        for (const name of ["dragover", "drop"]) dialog.addEventListener(name, e => {
            e.preventDefault();
            e.stopPropagation();
            if (name === "drop") this.load([...e.dataTransfer.files]);
        });
        ui.cancel.onclick = () => (this.job ?? this.scan)?.abort();
        ui.polarity.onchange = () => {
            this.solver = null;
            this.invalidateFit();
            ui.errors.textContent = "";
            for (const c of this.clips) for (const s of c.samples) delete s.balloon;
            this.refresh();
        };
        for (const action of ["track", "import", "compare"]) ui[action].onclick = () => this.process(action);
        ui.close.onclick = () => this.clear(true);
        ui.clear.onclick = () => this.clear(false);
        dialog.oncancel = e => { e.preventDefault(); this.clear(true); };
        ui.save.onclick = () => {
            const a = document.createElement("a");
            a.download = "pointing-review.csv";
            a.href = URL.createObjectURL(new Blob([reviewCSV(this.clips, ui.reveal.checked)], {type: "text/csv"}));
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        };
        ui.mode.onchange = () => {
            this.invalidateFit();
            for (const clip of this.clips) clip.stats = summarize(clip, ui.mode.value);
            this.refresh();
        };
        ui.manual.onchange = () => {
            this.invalidateFit();
            for (const clip of this.clips) clip.ignoreMarks = !ui.manual.checked;
            this.refresh();
        };
        ui.join.onchange = () => {
            for (const c of this.clips) updateObservations(c, +ui.join.value);
            this.details();
            this.plots();
            this.draw();
        };
        ui.sync.onchange = () => {
            const current = this.local(this.active);
            this.refresh(Math.max(0, current - (ui.sync.value === "utc" ? this.start : this.active.start)));
        };
        ui.overlap.onclick = () => {
            const t = Math.round((this.overlap.start + this.overlap.end) / 2);
            this.active = this.clips.find(c => sampleAt(c, t)) ?? this.active;
            this.refresh(t - this.start);
        };
        for (const el of [ui.reveal, ui.layout, ui.video]) el.onchange = () => this.refresh();
        for (const el of [ui.metric, ui.common]) el.onchange = () => this.plots();
        ui.overlay.onchange = () => this.draw();
        ui.follow.onchange = () => {
            for (const card of this.cards) card.zoom = full();
            this.draw();
        };
        ui.reset.onclick = () => {
            ui.follow.value = "free";
            ui.follow.onchange();
        };
        ui.seek.oninput = () => this.seek(+ui.seek.value);
        ui.prev.onclick = () => this.step(-1);
        ui.next.onclick = () => this.step(1);
        ui.play.onclick = () => this.play();
        dialog.onkeyup = e => e.stopPropagation();
        dialog.onkeydown = e => {
            e.stopPropagation();
            if (this.job || !this.active || e.target.tagName === "SELECT") return;
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                this.step(e.key === "ArrowLeft" ? -1 : 1);
            }
        };
        dialog.showModal();
        this.resize = new ResizeObserver(() => { this.plots(); this.draw(); });
        this.resize.observe(this.wall);
    }

    invalidateFit() {
        this.draft = null;
        this.imported = null;
    }

    fit(changed = false) {
        if (changed) this.invalidateFit();
        const ui = this.ui;
        ui.manualLabel.hidden = !this.solver || !this.clips.some(c => c.samples.some(s => s.mark));
        ui.track.disabled = !!this.scan || !this.clips.some(c => c.video);
        // Display changes, including revealing a reference, reuse the exact
        // positions calculated before validation.
        const draft = this.draft ??= this.solver?.solve(this.clips);
        this.segments = draft?.segments;
        const validation = ui.reveal.checked && draft &&
            (draft.validation ??= this.solver.compareReconstruction(draft.segments, this.clips));
        ui.compare.hidden = !validation?.samples;
        const label = validation?.label === "Truth" ? "truth" : "target";
        ui.compare.textContent = !this.imported ? "Add & compare " + label
            : this.imported.selection[1].length ? "Compare tracks" : "Add " + label + " & compare";
        ui.compare.disabled = !!this.scan || !validation?.samples;
        ui.import.disabled = !!this.scan || !!this.imported || !this.segments?.length;
        ui.fit.textContent = draft ? (this.imported ? "Added · " : "") + draft.summary
            : "Use clips of the same object. 3D requires two or more views at the same UTC.";
        if (validation) ui.fit.textContent += " · " + validation.label + " RMS " + number(validation.rms, 2)
            + " m (" + validation.n + "/" + draft.count + ")";
    }

    async process(action) {
        if (this.job || this.scan) return;
        const adding = action !== "track";
        const compare = action === "compare";
        this.pause();
        const ui = this.ui;
        const signal = (this.job = new AbortController()).signal;
        for (const el of this.dialog.children) if (el.tagName !== "HEADER") el.inert = true;
        for (const b of [ui.add, ui.browse, ui.clear, ui.save, ui.close]) b.disabled = true;
        ui.cancel.hidden = adding;
        ui.cancel.textContent = "Stop tracking";
        ui.fit.textContent = adding ? "Adding tracks…" : "Loading tracker…";
        let error, comparison;
        try {
            const solver = await import("./PointingBalloon");
            signal.throwIfAborted();
            if (adding) {
                if (compare) comparison = await import("./TrackComparisonUI");
                this.imported = await solver.addTracks(this.segments,
                    compare ? this.draft.validation.samples : null, this.imported);
                if (compare) {
                    this.dialog.close();
                    comparison.openTrackComparison(this.imported.selection);
                }
            } else {
                const warnings = await solver.trackClips(this.clips, signal, (clip, index) => {
                    ui.fit.textContent = "Camera " + clip.id + " · " + clip.name + " · "
                        + Math.floor(100 * index / clip.samples.length) + "%";
                }, ui.polarity.value === "dark");
                ui.errors.textContent = warnings.join("\n");
                this.solver = solver;
                ui.metric.value = "observedOffset";
                this.invalidateFit();
                ui.overlay.checked = true;
            }
        } catch (err) {
            error = signal.aborted ? "Tracking stopped" : err.message;
            if (!this.dialog.open) this.dialog.showModal();
        } finally {
            this.job = null;
            for (const el of this.dialog.children) el.inert = false;
            for (const b of [ui.add, ui.browse, ui.clear, ui.save, ui.close]) b.disabled = false;
            ui.cancel.hidden = true;
            ui.cancel.textContent = "Stop scan";
            if (comparison && !error) {
                // Leave the review available from the menu, including any
                // unexported corrections. Release the decoded frame caches.
                this.resize.disconnect();
                this.releaseCards();
            } else {
                this.refresh();
                if (error) ui.fit.textContent = error;
            }
        }
    }

    clear(close) {
        if (this.job) return;

        if (this.clips.some(c => c.samples.some(s => s.mark)) &&
            !confirm("Discard all observation marks? Export CSV first to keep a copy.")) return;
        this.scan?.abort("clear");
        this.solver = null;
        this.invalidateFit();
        this.pause();
        this.clips = [];
        this.active = null;
        this.ui.manual.checked = true;
        this.ui.errors.textContent = "";
        this.refresh(0);
        this.overlap = null;
        if (close) {
            this.resize.disconnect();
            this.dialog.remove();
            review = null;
        }
    }

    async load(files) {
        if (this.scan || this.job) return;
        const ui = this.ui;
        files = files.filter(f => /\.(ts|mts|m2ts|klv)$/i.test(f.name));
        if (!files.length) {
            ui.errors.textContent = "Choose TS, MTS, M2TS or KLV files. Use Add folder for a directory.";
            return;
        }
        this.pause();
        const signal = (this.scan = new AbortController()).signal;
        ui.track.disabled = ui.import.disabled = ui.compare.disabled = true;
        const added = [];
        ui.cancel.hidden = false;
        ui.browse.disabled = ui.add.disabled = true;
        ui.errors.textContent = "";
        for (const [i, file] of files.entries()) {
            if (signal.aborted) break;
            try {
                const report = ({phase, loaded, total}) => {
                    signal.throwIfAborted();
                    ui.status.textContent = (i + 1) + "/" + files.length + " · " + file.name + " · " + phase + " " + Math.round(100 * loaded / total) + "%";
                };
                report({phase: "read", loaded: 0, total: 1});
                const clips = await readPointingFile(file, report);
                if (signal.aborted) break;
                for (const c of clips) {
                    c.id = this.clips.length + added.length + 1;
                    c.stats = summarize(c, ui.mode.value);
                    added.push(c);
                }
            } catch (err) {
                if (!signal.aborted) ui.errors.textContent += file.name + " · " + err.message + "\n";
            }
        }
        this.scan = null;
        ui.cancel.hidden = true;
        ui.browse.disabled = ui.add.disabled = false;
        if (!this.dialog.isConnected) return;
        if (signal.reason !== "clear" && added.length) {
            for (const clip of added) clip.ignoreMarks = !ui.manual.checked;
            this.clips.push(...added);
            this.invalidateFit();
        }
        this.overlap = bestOverlap(this.clips);
        const t = this.overlap && ui.sync.value === "utc" ? Math.round((this.overlap.start + this.overlap.end) / 2)
            : Math.min(...this.clips.map(c => c.start));
        this.active = this.clips.find(c => sampleAt(c, t)) ?? this.clips[0];
        this.refresh(this.active && ui.sync.value === "utc" ? t - Math.min(...this.clips.map(c => c.start)) : 0);
    }

    local(clip, t = this.time) { return clip.origin + t; }

    releaseCards() {
        this.cards.forEach(card => card.abort.abort());
        this.cards = [];
        this.wall.replaceChildren();
    }

    refresh(time = this.time) {
        this.pause();
        const ui = this.ui;
        this.releaseCards();
        this.tracks = [];
        this.panel.replaceChildren();
        const tracks = this.dialog.querySelector(".tracks");
        const scroll = tracks.scrollTop;
        tracks.replaceChildren();
        const empty = !this.clips.length;
        for (const el of this.dialog.querySelectorAll("main,.controls,.tracks,.bar")) el.hidden = empty;
        ui.empty.hidden = !empty;
        ui.clear.disabled = ui.save.disabled = empty;
        ui.legend.textContent = empty ? "" : "White + axis   ·   Amber □ ground center   ·   Green □ mark" +
            (ui.reveal.checked ? "   ·   Cyan ○ reference   ·   Orange band outside frame" : "   ·   Reference hidden");
        ui.status.textContent = empty ? "Local review · TS, MTS, M2TS, KLV" : this.clips.length + " streams · Click video to mark · Wheel to zoom · Red band = no pointing";
        if (empty) return;
        this.utc = ui.sync.value === "utc";
        ui.overlap.hidden = !this.utc || !this.overlap;
        if (this.overlap) ui.overlap.textContent = this.overlap.count + "-way overlap";
        for (const c of this.clips) updateObservations(c, +ui.join.value);
        this.fit();
        this.start = Math.min(...this.clips.map(c => c.start));
        for (const c of this.clips) c.origin = this.utc ? this.start : c.start;
        this.duration = Math.max(1, ...this.clips.map(c => c.end - c.origin));
        ui.seek.max = this.duration;
        ui.follow.options[1].disabled = !ui.reveal.checked;
        if (!ui.reveal.checked && ui.follow.value === "ref") ui.follow.value = "free";
        ui.metric.options[0].disabled = !ui.reveal.checked || !this.clips.some(c => c.stats.offset.n);
        ui.metric.querySelector('[value="error"]').disabled = !ui.reveal.checked;
        if (ui.metric.selectedOptions[0].disabled) ui.metric.value = "rate";
        const start = Math.floor((this.active.id - 1) / 4) * 4;
        const visible = ui.layout.value === "single" ? [this.active] : this.clips.slice(start, start + 4);
        this.wall.classList.toggle("single", visible.length === 1);
        visible.forEach(c => this.addCard(c));
        for (const clip of this.clips) {
            const row = document.createElement("div");
            row.className = "track";
            const select = button(label(clip), () => this.select(clip));
            select.className = "ellipsis";
            select.title = label(clip);
            const plot = document.createElement("div");
            plot.className = "plot";
            plot.innerHTML = "<canvas></canvas><i></i>";
            const scrub = e => {
                const box = plot.getBoundingClientRect();
                this.seek(Math.round((e.clientX - box.left) / box.width * this.duration));
            };
            plot.onpointerdown = e => {
                plot.setPointerCapture(e.pointerId);
                scrub(e);
                this.select(clip, false);
            };
            plot.onpointermove = e => { if (plot.hasPointerCapture(e.pointerId)) scrub(e); };
            row.append(select, plot);
            tracks.append(row);
            this.tracks.push({clip, row, plot, cursor: plot.lastChild});
        }
        tracks.scrollTop = scroll;
        this.details();
        this.plots();
        this.seek(time);
    }

    select(clip, jump = true) {
        this.active = clip;
        const t = jump && !sampleAt(clip, this.local(clip)) ? clip.start - clip.origin : this.time;
        if (!this.cards.some(card => card.clip === clip)) return this.refresh(t);
        this.details();
        this.seek(t);
    }

    plots() {
        if (!this.tracks.length) return;
        const field = this.ui.metric.value;
        const max = Math.max(...this.clips.map(c => c.stats[field].peak?.[field] ?? 0));
        for (const {clip, plot} of this.tracks) {
            const scale = this.ui.common.checked ? max : clip.stats[field].peak?.[field];
            drawTimeline(plot.firstChild, clip, t => (t - clip.origin) / this.duration, field, this.ui.reveal.checked, scale);
            plot.title = label(clip) + " · " + this.ui.metric.selectedOptions[0].text + " · 0 to " + number(scale, 5);
        }
    }

    addCard(clip) {
        const node = document.createElement("article");
        node.innerHTML = '<div class="row"><b class="ellipsis"></b><small></small></div><div class="image"><canvas></canvas><small></small></div><div class="row num"><span class="ellipsis"></span></div>';
        this.wall.append(node);
        const canvas = node.querySelector("canvas");
        const card = {clip, node, canvas, zoom: full(), abort: new AbortController(),
            title: node.querySelector("b"), time: node.querySelector("small"),
            badge: node.querySelector(".image small"), info: node.querySelector("span")};
        this.cards.push(card);
        card.title.title = card.title.textContent = label(clip);
        for (const row of node.querySelectorAll(".row")) row.onclick = () => this.select(clip);
        canvas.onwheel = e => {
            e.preventDefault();
            const p = point(e, card.view);
            const factor = clamp(card.view.factor * (e.deltaY < 0 ? 2 : 0.5), 1, 16);
            const edge = 0.5 - 0.5 / factor;
            card.zoom = {factor, manual: true, x: clamp(p.x, -edge, edge), y: clamp(p.y, -edge, edge)};
            this.paint(card);
        };
        canvas.onclick = e => {
            this.select(clip, false);
            if (!card.image || !card.sample) return;
            if (clip.ignoreMarks) {
                this.ui.manual.checked = true;
                for (const c of this.clips) {
                    c.ignoreMarks = false;
                    updateObservations(c, +this.ui.join.value);
                }
            }
            card.sample.mark = {...point(e, card.view), width: card.image.width, height: card.image.height};
            updateObservations(clip, +this.ui.join.value);
            this.fit(true);
            this.ui.overlay.checked = true;
            this.details();
            this.plots();
            this.draw();
        };
    }

    paint(card) {
        const {canvas, image, sample, clip} = card;
        const focus = sample?.[this.ui.follow.value];
        const following = Number.isFinite(focus?.x) && focus.inside !== false;
        const zoom = card.view = this.ui.follow.value === "free" ? card.zoom : following
            ? {factor: card.zoom.manual ? card.zoom.factor : 4, x: focus.x, y: focus.y} : full();
        drawPicture(canvas, clip, sample, image, this.ui.reveal.checked, this.ui.overlay.checked, zoom);
        const parent = canvas.parentElement;
        const scale = Math.min(parent.clientWidth / canvas.width, parent.clientHeight / canvas.height);
        canvas.style.width = canvas.width * scale + "px";
        canvas.style.height = canvas.height * scale + "px";
        card.badge.textContent = !sample ? "" : image
            ? (clip.hasPTS ? "PTS" : "Approx. start sync") + " · " + zoom.factor + "×" + (following ? " · following" : "")
            : "Diagram" + (card.message ? " · " + card.message : "");
        const ref = this.ui.reveal.checked && sample?.ref;
        const error = ref && sample.error;
        card.info.textContent = !sample ? "—" : [
            sample.source === "missing" ? "No pointing" : sample.source,
            ref && sample.kind + " " + number(ref.offset, 4) + "°" + (ref.inside === false ? " OUT" : ""),
            Number.isFinite(error) && "Δ " + number(error, 1) + " px",
            sample.gap && "Axes " + number(sample.disagreement, 5) + "°",
        ].filter(Boolean).join(" · ");
        card.info.title = card.info.textContent;
    }

    async decode(card, i) {
        card.busy = true;
        const signal = card.abort.signal;
        try {
            const frames = await card.clip.video.decode(i, signal);
            if (signal.aborted) return;
            if (card.prefetch) card.nextFrames = frames;
            else card.frames = frames;
        } catch (err) {
            card.failure = {i, message: err.message};
        } finally {
            const prefetch = card.prefetch;
            card.busy = card.prefetch = false;
            if (!signal.aborted && (!prefetch || !card.image)) this.picture(card);
        }
    }

    picture(card) {
        const {clip, sample} = card;
        const i = this.ui.video.checked ? sample?.frame?.i : undefined;
        if (card.nextFrames?.has(i)) {
            card.frames = card.nextFrames;
            card.nextFrames = null;
        }
        card.image = i == null ? null : card.frames?.get(i);
        // Start the next group before the current one is exhausted. On a
        // seek we blank the old picture until its replacement is ready.
        if (this.animation && card.image && !card.busy && !card.nextFrames) {
            const current = nearestIndex(clip.samples, sample.t);
            for (let j = current + 1; j <= current + 5; j++) {
                const next = clip.samples[j]?.frame?.i;
                if (next == null || card.failure?.i === next) break;
                if (!card.frames.has(next)) {
                    card.prefetch = true;
                    this.decode(card, next);
                    break;
                }
            }
        }
        card.message = "";
        if (i != null && !card.image) {
            if (card.failure?.i === i) card.message = card.failure.message;
            else {
                card.message = "Decoding…";
                if (!card.busy) {
                    card.nextFrames = null;
                    this.decode(card, i);
                }
            }
        } else if (sample && this.ui.video.checked && !card.image) {
            card.message = clip.video ? "No matching video time" : "No supported H.264 stream";
        }
        this.paint(card);
    }

    details() {
        const clip = this.active;
        const stats = clip.stats;
        const reveal = this.ui.reveal.checked;
        const panel = this.panel;
        const heading = text => {
            const h = document.createElement("div");
            h.className = "section";
            h.textContent = text;
            panel.append(h);
        };
        const note = text => {
            const el = document.createElement("div");
            el.className = "muted";
            el.textContent = text;
            panel.append(el);
            return el;
        };
        panel.innerHTML = "<h3></h3>";
        panel.firstChild.textContent = label(clip);
        note(new Date(clip.start / 1000).toISOString() + " · " + clip.samples.length + " records");
        if (clip.video && !clip.hasPTS) note("Approximate synchronization from clip start. Verify timing before measuring.");
        if (!stats.angles && !stats.center) note("No complete pointing in this mode. Check position, altitude and attitude tags.");
        if (clip.reversed || clip.skipped) note(clip.reversed + " non-increasing times · " + clip.skipped + " skipped");
        const grid = document.createElement("div");
        grid.className = "metrics";
        panel.append(grid);
        const tile = (title, value) => {
            const el = document.createElement("div");
            el.innerHTML = "<small></small><strong></strong>";
            el.firstChild.textContent = title;
            el.lastChild.textContent = value;
            grid.append(el);
        };
        tile("Angle records", stats.angles);
        tile("Center records", stats.center);
        if (reveal && stats.offset.n) {
            tile("In frame", stats.tested ? number(100 * stats.inside / stats.tested, 1) + "%" : "—");
            tile("Median offset", number(stats.offset.median, 4) + "°");
            note(stats.tested + " tested for frame coverage · " + stats.offset.n + " reference offsets");
            if (clip.samples.some(s => s.ref && s.kind === "Target")) note("Target coordinates are estimates unless independently verified.");
        }
        if (stats.assumptions) note(stats.assumptions + " records assume level imagery for center pointing or zero missing sensor roll.");
        heading("Selected record");
        this.readout = note("");
        this.readout.style.whiteSpace = "pre-line";
        this.readout.className = "num";
        this.erase = button("Remove observation", () => {
            const s = sampleAt(clip, this.local(clip));
            if (s) delete s.mark;
            updateObservations(clip, +this.ui.join.value);
            this.fit(true);
            this.details();
            this.plots();
            this.draw();
        });
        panel.append(this.erase);
        const obs = clip.observations;
        if (obs.marks || obs.automatic) {
            note(obs.automatic + " automatic · " + obs.marks + " manual · " + obs.interpolated + " interpolated");
            if (reveal && obs.compared) {
                note("RMS error " + number(obs.rms, 2) + " px over " + obs.compared + " comparisons");
                panel.append(button("Worst error · " + number(obs.worst.error, 2) + " px",
                    () => this.seek(obs.worst.t - clip.origin)));
            }
        }
        heading("Jump to peak");
        for (const [field, name, unit] of [["offset", "Reference offset", "°"], ["disagreement", "Axes difference", "°"], ["rate", "Pointing rate", "°/s"]]) {
            const {peak, p95, n} = stats[field];
            if (!peak || (!reveal && field === "offset")) continue;
            const b = button(name, () => this.seek(peak.t - clip.origin));
            const value = document.createElement("span");
            value.textContent = number(peak[field], 5) + unit;
            value.className = "accent";
            b.append(value);
            b.title = "95th percentile " + number(p95, 5) + unit + " over " + n + " samples";
            panel.append(b);
        }
        if (this.segments?.length) {
            heading("3D intervals · UTC");
            for (const run of this.segments) {
                const start = run[0].t;
                const b = button(clock(start) + " – " + clock(run.at(-1).t), () => {
                    this.ui.sync.value = "utc";
                    this.active = this.clips.find(c => sampleAt(c, start)) ?? this.active;
                    this.refresh(start - this.start);
                });
                const miss = run.reduce((max, p) => Math.max(max, p.miss), 0);
                b.title = run.length + " positions · Largest distance to a ray " + number(miss, 2) + " m";
                panel.append(b);
            }
        }
        const events = reviewEvents(clip, reveal);
        heading("Review events · " + events.length);
        if (!events.length) note("Click an object on a decoded frame to record its position.");
        for (const {type, first, last} of events) {
            const text = type + " · " + clock(first.t) + (last === first ? "" : " – " + clock(last.t));
            const b = button(text, () => this.seek(first.t - clip.origin));
            panel.append(b);
        }
    }

    draw() {
        if (!this.active) return;
        const ui = this.ui;
        ui.seek.value = this.time;
        ui.clock.textContent = this.utc ? clock(this.start + this.time) + " UTC" : number(this.time / 1e6) + " s";
        for (const {clip, row, cursor} of this.tracks) {
            cursor.style.left = 100 * this.time / this.duration + "%";
            row.classList.toggle("active", clip === this.active);
        }
        for (const card of this.cards) {
            card.node.classList.toggle("active", card.clip === this.active);
            const s = card.sample = sampleAt(card.clip, this.local(card.clip));
            card.time.textContent = s ? clock(s.t) : "—";
            this.picture(card);
        }
        const s = sampleAt(this.active, this.local(this.active));
        this.erase.hidden = !s?.mark;
        const ref = ui.reveal.checked && s?.ref;
        this.readout.textContent = !s ? "No sample" : [
            "#" + (s.index + 1) + " · " + s.source + " · " + clock(s.t),
            "FOV " + number(s.h) + " × " + number(s.v) + "°",
            "Rate " + number(s.rate, 4) + "°/s",
            ref && Number.isFinite(ref.x) && s.kind + " " + number(ref.x * 100, 2) + "% X  " + number(ref.y * 100, 2) + "% Y",
            s.axis && "Axis Az " + number(s.axis.az) + "° El " + number(s.axis.el) + "°",
            s.observation && (s.mark && !this.active.ignoreMarks ? "Mark " : s.balloon ? "Auto " : "Joined ") + number(s.observation.x * 100, 2) + "% X  " + number(s.observation.y * 100, 2) + "% Y",
            s.observedBearing && "Seen Az " + number(s.observedBearing.az) + "° El " + number(s.observedBearing.el) + "°",
            ref && Number.isFinite(s.error) && "Error " + number(s.error, 2) + " px",
        ].filter(Boolean).join("\n");
    }

    step(delta) {
        const clip = this.active;
        const t = this.local(clip);
        const stride = +this.ui.stride.value;
        if (stride) {
            const i = nearestIndex(clip.samples, t + delta * stride * 1e6);
            return this.seek(clip.samples[i].t - clip.origin);
        }
        const i = nearestIndex(clip.samples, t);
        const index = (clip.samples[i].t - t) * delta > 0 ? i : i + delta;
        this.seek(clip.samples[clamp(index, 0, clip.samples.length - 1)].t - clip.origin);
    }

    seek(t) {
        this.pause();
        this.time = clamp(t, 0, this.duration);
        this.draw();
    }

    pause() {
        cancelAnimationFrame(this.animation);
        this.animation = null;
        this.ui.play.textContent = "Play";
    }

    play() {
        if (this.animation) return this.pause();
        if (this.time >= this.duration) this.time = 0;
        let last = performance.now();
        this.ui.play.textContent = "Pause";
        const tick = now => {
            if (this.cards.some(card => card.busy && !card.image)) last = now;
            if (now - last >= 30) {
                this.time = Math.min(this.duration, this.time + Math.round((now - last) * 1000 * +this.ui.speed.value));
                last = now;
                this.draw();
            }
            if (this.time >= this.duration) return this.pause();
            this.animation = requestAnimationFrame(tick);
        };
        this.animation = requestAnimationFrame(tick);
    }
}

let review;
export function openPointingReview() {
    if (!review?.dialog.isConnected) review = new Review();
    else if (!review.dialog.open) {
        review.imported = review.solver.currentImport(review.imported);
        review.dialog.showModal();
        review.resize.observe(review.wall);
        review.refresh();
    }
}
