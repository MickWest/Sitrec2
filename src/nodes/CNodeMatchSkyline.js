// "Match Skyline" - find the camera from the shape of the horizon in the video.
//
// A picture of hills against the sky is a measurement. The line where the sky ends is the
// profile of the terrain as seen from one place, in one direction, through one lens, and an
// elevation model can predict that profile for any place, direction and lens. This tool finds
// the line in the current video frame and searches the terrain round the camera for the pose
// that reproduces it: the camera's position, heading, tilt and field of view.
//
// It is the sibling of "Fit Camera to Points". That tool asks the analyst to name landmarks;
// this one needs no landmark, only a skyline with some shape to it.
//
//
// THIS FILE IS THE SMALL HALF.
//
// Every file in src/nodes is bundled into the main script, so what is here is paid for by every
// visitor: the menu, the saved settings, and the two lines drawn over the video. The work is in
// src/skyline, and it is loaded with import() the first time a button here is pressed. See
// SkylineMatchTool.js for the flow of a match.
//
//
// THIS NODE IS A TOOL, NOT A CONTROLLER.
//
// A match writes the answer into the ordinary camera nodes (fixedCameraPosition, ptzAngles, the
// manual field of view) and then has no part in how the camera is drawn. Nothing is solved
// again on load. The lines over the video are what the last match saw and are not saved.

import {CNodeViewUI} from "./CNodeViewUI";
import {guiMenus, setRenderOne} from "../Globals";

/** The extracted skyline and the matched terrain horizon: two hues that read apart on any footage. */
const SKYLINE_COLOR = "#ffe000";
const HORIZON_COLOR = "#00e5ff";

/** The settings that are saved with the sitch, and their first values. */
const SETTINGS = {
    searchRadius: 1000,     // metres round the camera's present position
    lockPosition: false,
    lockFOV: false,
    lockRoll: true,
    fovSearch: 3,           // the field of view is searched from 1/3 to 3 times its present value
    headingSearch: 180,     // degrees each side of the present heading; 180 is every heading
    maxRange: 100,          // kilometres of terrain modelled round the camera
    useMask: true,
    showOverlay: true,
};

export class CNodeMatchSkyline extends CNodeViewUI {
    constructor(v) {
        super(v);
        this.separateVisibility = true;
        this.visible = false;
        Object.assign(this, SETTINGS);

        this.status = "Ready";
        this.progress = 0;          // percent of the match that is done, for the bar
        this.resultText = "-";
        this.matchText = "-";
        // Curves to draw, as fractions of the video frame: {x: Float32Array, y: Float32Array}.
        this.skylineCurve = null;
        this.horizonCurve = null;
        // The answers of the last match, best first, and the one the camera now has.
        this.matches = [];
        this.matchIndex = -1;
        this.lastSummary = null;
        this.running = null;        // {abort: AbortController, promise} while a match runs

        this._setupGUI();
    }

    modSerialize() {
        const out = {...super.modSerialize()};
        for (const key of Object.keys(SETTINGS)) out[key] = this[key];
        return out;
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        for (const key of Object.keys(SETTINGS)) if (v[key] !== undefined) this[key] = v[key];
        // The overlay shows the result of a match, and no match has run in this session.
        this.visible = false;
    }

    dispose() {
        this.running?.abort.abort();
        super.dispose();
    }

    // ---------- GUI ----------

    _setupGUI() {
        const parent = guiMenus.camera;
        if (!parent) return;
        this.gui = parent.addFolder("Match Skyline").close()
            .tooltip("Find the look camera's position, heading, tilt and field of view from the shape of\n" +
                "the horizon in the video. The line where the sky ends is found in the current frame, and\n" +
                "the terrain round the camera is searched for the place and pose that give the same line.\n" +
                "Needs an elevation source, and a skyline of hills or mountains with some shape to it.");

        this.gui.add(this, "matchNow").name("Match Now")
            .tooltip("Find the skyline in the current video frame and search for the camera that matches it. " +
                "The search starts from the camera as it is now: put the camera roughly where the " +
                "picture was taken, and set a field of view of about the right size. The camera is " +
                "kept on the ground: at every place tried it has the height above the ground that " +
                "it has now, so set that first (Location > Above Ground Level). The best match is " +
                "applied to the camera. Undo takes it back.");

        this.gui.add(this, "stop").name("Stop")
            .tooltip("Stop a match that is running. The camera is not changed.");

        this.gui.add(this, "previewSkyline").name("Preview Skyline")
            .tooltip("Find the skyline in the current video frame and draw it, without searching. " +
                "Use this to see what the match will work from. Where the line follows a roof or a " +
                "tree and not the hills, the match allows for that; if it misses the hills " +
                "altogether, paint the video mask over what misleads it.");

        this.gui.add(this, "searchRadius", 0, 100000, 10).name("Search Radius (m)").listen()
            .tooltip("How far from its present position the camera may be, up to 100 km. The " +
                "places tried are never more than 350 m apart, so the time goes up with the " +
                "square of the radius: seconds for a few kilometres, minutes for 50 km or more. " +
                "A distant skyline changes little as the camera moves, so it fixes the heading " +
                "and field of view well and the position poorly; nearer hills fix the position.");

        this.gui.add(this, "lockPosition").name("Lock Position").listen()
            .tooltip("Keep the camera where it is and find only the heading, tilt and field of view. " +
                "Use this when the position is known.");

        this.gui.add(this, "lockFOV").name("Lock FOV").listen()
            .tooltip("Keep the present field of view. Use this when the lens is known: it makes the " +
                "match faster and removes the trade between field of view and distance.");

        this.gui.add(this, "lockRoll").name("Lock Roll").listen()
            .tooltip("Keep the present roll. Leave this on unless the camera was visibly tilted " +
                "sideways.");

        this.gui.add(this, "fovSearch", 1.1, 6, 0.1).name("FOV Search (x)").listen()
            .tooltip("With Lock FOV off: how far from its present value the field of view may be. " +
                "3 searches from one third of the present field of view to three times it. " +
                "A wider search takes longer and can find more false matches.");

        this.gui.add(this, "headingSearch", 5, 180, 5).name("Heading Search (+/- deg)").listen()
            .tooltip("How far each side of the present heading to search. 180 searches every " +
                "heading. A smaller value is faster and fetches less terrain.");

        this.gui.add(this, "maxRange", 20, 300, 10).name("Max Terrain Range (km)").listen()
            .tooltip("How far from the camera terrain is considered. Raise it when the skyline is " +
                "a distant mountain range. Only the terrain that can form the skyline is fetched " +
                "in detail, so a large range costs little in a valley.");

        this.gui.add(this, "useMask").name("Use Video Mask").listen()
            .tooltip("Leave out the parts of the frame covered by the video mask (Video > Mask). " +
                "Paint the mask over buildings, trees and captions that stand in front of the " +
                "skyline. Turn this off if the mask covers the ground for another tool.");

        this.gui.add(this, "showOverlay").name("Show Skyline").listen()
            .onChange(() => this.syncVisible())
            .tooltip("Draw two lines on the video: in yellow the skyline found in the picture, and " +
                "in cyan the horizon of the terrain as the matched camera sees it. Where the " +
                "two lie together the match explains the picture.");

        this.gui.add(this, "nextMatch").name("Next Match")
            .tooltip("A skyline with little shape can match in more than one place. This applies " +
                "the next candidate of the last match to the camera, so that each can be judged " +
                "against the video in the look view. After the last it returns to the first.");

        this.gui.add(this, "progress", 0, 100, 1).name("Progress (%)").listen().disable()
            .tooltip("How much of the match is done. The same bar shows along the bottom of the " +
                "video, where the cyan line is the best match found so far.");

        const readout = (prop, name, tip) => this.gui.add(this, prop).name(name).listen().disable().tooltip(tip);
        readout("status", "Status", "What the match is doing now, or how the last one ended.");
        readout("resultText", "Result",
            "How much of the skyline the matched camera explains, and how closely, in video pixels. " +
            "Parts of the line that follow buildings or trees are not explained, and are not meant to be.");
        readout("matchText", "Match", "Which candidate of the last match the camera now has.");
    }

    updateStatus(text) {
        this.status = text;
    }

    syncVisible() {
        this.visible = this.showOverlay && !!(this.skylineCurve || this.horizonCurve || this.running);
        setRenderOne(true);
    }

    // ---------- actions ----------

    /** The working half of the tool. Loaded on first use; the same module every time after. */
    loadTool() {
        return import(/* webpackChunkName: "skyline-match" */ "../skyline/SkylineMatchTool");
    }

    /**
     * Run a match and apply the best answer.
     * @returns {Promise<object>} {ok: true, ...} or {ok: false, reason}
     */
    matchNow() {
        if (this.running) return this.running.promise;
        const abort = new AbortController();
        const promise = (async () => {
            this.updateStatus("Loading");
            this.progress = 0;
            this.resultText = "-";
            this.matchText = "-";
            this.matches = [];
            this.matchIndex = -1;
            this.horizonCurve = null;
            let result;
            try {
                const tool = await this.loadTool();
                result = await tool.matchSkyline(this, {
                    signal: abort.signal,
                    progress: (text, fraction) => {
                        this.updateStatus(text);
                        if (fraction !== undefined) this.progress = Math.round(100 * Math.min(1, Math.max(0, fraction)));
                        setRenderOne(true);         // the bar on the video
                    },
                });
            } catch (error) {
                console.error("Match Skyline failed", error);
                result = {ok: false, reason: `Failed: ${error.message}`};
            }
            this.running = null;
            this.lastSummary = result;
            this.progress = result.ok ? 100 : 0;
            if (result.ok) this.describeMatch(`Matched in ${result.seconds.toFixed(1)} s`);
            else {
                // A line that was only "best so far" is not an answer.
                this.horizonCurve = null;
                this.updateStatus(result.reason);
            }
            this.syncVisible();
            return result;
        })();
        this.running = {abort, promise};
        this.syncVisible();
        return promise;
    }

    stop() {
        if (!this.running) return;
        this.running.abort.abort();
        this.updateStatus("Stopping");
    }

    /** Find and draw the skyline of the current frame without searching. */
    async previewSkyline() {
        if (this.running) return {ok: false, reason: "A match is running"};
        let result;
        try {
            const tool = await this.loadTool();
            this.horizonCurve = null;
            result = tool.previewSkyline(this);
        } catch (error) {
            console.error("Preview Skyline failed", error);
            result = {ok: false, reason: `Failed: ${error.message}`};
        }
        this.updateStatus(result.ok
            ? `Skyline found in ${Math.round(result.skyline.coverage * 100)}% of the columns`
            : result.reason);
        this.syncVisible();
        return {ok: result.ok, reason: result.reason, coverage: result.skyline?.coverage};
    }

    /** Apply the next candidate of the last match. */
    async nextMatch() {
        if (this.running) return {ok: false, reason: "A match is running"};
        if (this.matches.length < 2) {
            this.updateStatus(this.matches.length ? "The last match found one candidate only" : "Run a match first");
            return {ok: false, reason: this.status};
        }
        return this.selectMatch((this.matchIndex + 1) % this.matches.length);
    }

    /** Apply one candidate of the last match by its index, best first from 0. */
    async selectMatch(index) {
        if (this.running) return {ok: false, reason: "A match is running"};
        if (!(index >= 0 && index < this.matches.length)) return {ok: false, reason: `No candidate ${index}`};
        const tool = await this.loadTool();
        if (!tool.applyMatch(this, index)) return {ok: false, reason: "Could not write to the camera"};
        this.describeMatch("Applied");
        this.syncVisible();
        return {ok: true, index};
    }

    /** Fill the readouts for the candidate the camera now has. */
    describeMatch(lead) {
        const m = this.matches[this.matchIndex];
        if (!m) return;
        const distance = m.moved >= 1000 ? `${(m.moved / 1000).toFixed(2)} km` : `${m.moved.toFixed(0)} m`;
        const notes = [lead];
        // (m.free: what the search of this answer was free to change, not the checkboxes now.)
        if (m.free.position) notes.push(`moved ${distance}`);
        notes.push(`heading ${m.azDeg.toFixed(1)}`, `FOV ${m.vfovDeg.toFixed(1)}`);
        this.updateStatus(notes.join(", "));
        this.resultText = `${Math.round(m.inliers * 100)}% of the skyline to ${m.rmsPx.toFixed(1)} px`;
        // A far skyline fixes the heading and the lens and says little about where along the
        // view the camera stands. Say how loose the position is, so that it is not taken for
        // more than it is.
        if (m.free.position && m.positionSpread >= 20) {
            this.resultText += `, position within about ${Math.round(m.positionSpread / 10) * 10} m`;
        }
        this.matchText = `${this.matchIndex + 1} of ${this.matches.length}`;
        // Every candidate is a different answer: another heading or another lens. One that
        // explains nearly as much of the skyline is the thing to tell the user about.
        const other = this.matches[this.matchIndex === 0 ? 1 : 0];
        if (other && this.matchIndex === 0 && other.cost < m.cost * 1.08) {
            this.matchText += " (another is nearly as good)";
        }
    }

    /** The settings, the state and the answers, for the API. Curves are left out. */
    summary() {
        const settings = {};
        for (const key of Object.keys(SETTINGS)) settings[key] = this[key];
        return {
            ...settings,
            running: !!this.running,
            progress: this.progress,
            status: this.status,
            result: this.resultText,
            matchIndex: this.matchIndex,
            matches: this.matches.map(({curve, ...rest}) => rest),
            last: this.lastSummary,
        };
    }

    // ---------- drawing ----------

    renderCanvas(frame) {
        super.renderCanvas(frame);
        if (!this.visible || !this.showOverlay) return;
        const view = this.overlayView;
        const W = view?.originalVideoWidth, H = view?.originalVideoHeight;
        if (!(W > 0 && H > 0) || !(view.videoWidth > 0)) return;
        this.drawCurve(this.skylineCurve, SKYLINE_COLOR, W, H);
        this.drawCurve(this.horizonCurve, HORIZON_COLOR, W, H);
        if (this.running) this.drawProgress(W, H);
    }

    /** While a match runs: a bar along the bottom of the video frame, and what is being done. */
    drawProgress(W, H) {
        const ctx = this.ctx, view = this.overlayView;
        const [x0, y1] = view.videoToCanvasCoordsOriginal(0, H);
        const [x1] = view.videoToCanvasCoordsOriginal(W, H);
        const width = x1 - x0, height = 5;
        if (!(width > 10)) return;
        ctx.save();
        ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
        ctx.fillRect(x0, y1 - height, width, height);
        ctx.fillStyle = HORIZON_COLOR;
        ctx.fillRect(x0, y1 - height, width * this.progress / 100, height);
        ctx.font = "12px sans-serif";
        ctx.textBaseline = "bottom";
        const label = `${this.status}  ${this.progress}%`;
        ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
        ctx.fillRect(x0, y1 - height - 18, ctx.measureText(label).width + 12, 18);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, x0 + 6, y1 - height - 3);
        ctx.restore();
    }

    drawCurve(curve, color, W, H) {
        if (!curve) return;
        const ctx = this.ctx, view = this.overlayView;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = "round";
        ctx.beginPath();
        let open = false;
        for (let i = 0; i < curve.x.length; i++) {
            const fx = curve.x[i], fy = curve.y[i];
            // A gap in the curve: a column with no skyline, or a horizon point behind the camera.
            if (!(fx === fx) || !(fy === fy)) { open = false; continue; }
            const [cx, cy] = view.videoToCanvasCoordsOriginal(fx * W, fy * H);
            if (open) ctx.lineTo(cx, cy); else ctx.moveTo(cx, cy);
            open = true;
        }
        ctx.stroke();
        ctx.restore();
    }
}
