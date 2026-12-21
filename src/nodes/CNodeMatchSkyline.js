import {cameraNode} from "../CameraContext";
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
// src/skyline, and it is loaded with import() the first time a button here is pressed, or the
// first time the tool is on with Show Search Grid on (for the preview below). See
// SkylineMatchTool.js for the flow of a match.
//
//
// ON AND OFF.
//
// The checkbox in the folder title (`enabled`, off by default, as "Enable Fit" of its sibling)
// switches the whole tool. Off: every row of the folder is inert, a running match stops, the
// Skyline Editor goes off, and nothing of the tool is drawn, on the video or in the main view.
// What the tool holds (the skyline, its edit, the last answers, the search grid) is kept, and
// shows again when it is switched on.
//
//
// THIS NODE IS A TOOL, NOT A CONTROLLER.
//
// A match writes the answer into the ordinary camera nodes (fixedCameraPosition, ptzAngles, the
// manual field of view) and then has no part in how the camera is drawn. Nothing is solved
// again on load. The lines over the video are what the last match saw and are not saved.
//
//
// THE SKYLINE EDITOR.
//
// The line that is found can be corrected by hand before a match: pushed to where the terrain
// is, and made inactive where it follows a roof or a tree. Here are the switch, the brush size
// and the drawing. The pointer work is in src/skyline/SkylineEditor.js, and the edit itself in
// src/skyline/SkylineEdit.js. The edit IS saved with the sitch: it is the user's work, and it
// is small (the row of each column that was moved, and the columns that are inactive). The
// switch is saved too, as the mask's Edit Mask is.
//
//
// THE SEARCH GRID.
//
// With Show Search Grid on, a match draws what it searches on the terrain in the main view:
// the first grid, colored by the score of each place, and then the smaller grids of each
// refinement. See src/skyline/SkylineGridDisplay.js. It is a picture of the last search and is
// not saved.
//
// Before a match, and whenever the tool is on, the same place shows a PREVIEW: the circle of
// Search Radius round the camera and the first grid that a match would try, in grey, so that
// the two can be set by eye. It follows the camera, and it is drawn again when finer terrain
// loads. A match draws over it. The picture of the match stays until Search Radius, Grid
// Spacing or Lock Position changes (then the preview is back), or until Clear Search Results.

import {showError} from "../showError";
import {CNodeViewUI} from "./CNodeViewUI";
import {GlobalDateTimeNode, guiMenus, NodeMan, setRenderOne, Units} from "../Globals";
import {BRUSH_MAX_AT_720, maxBrushSizeFor} from "./CNodeMaskOverlay";

/** The extracted skyline and the matched terrain horizon: two hues that read apart on any footage. */
const SKYLINE_COLOR = "#ffe000";
const HORIZON_COLOR = "#00e5ff";
/** The part of the skyline that the search is not to use. */
const INACTIVE_COLOR = "#ff3030";

/** The settings that are saved with the sitch, and their first values. */
const SETTINGS = {
    enabled: false,         // the checkbox in the folder title: the whole tool on or off
    searchRadius: 10000,    // metres round the camera's present position (the menu shows the large unit)
    gridSpacing: 350,       // metres between the places of the first grid, at most (the menu shows the small unit)
    terrainResolution: 0,   // metres between elevation posts over the search area; 0 = the search chooses
    lockPosition: false,
    lockFOV: false,
    lockRoll: false,        // a camera in the hand is seldom level: see the Lock Roll tooltip
    fovSearch: 3,           // the field of view is searched from 1/3 to 3 times its present value
    headingSearch: 180,     // degrees each side of the present heading; 180 is every heading
    maxRange: 100,          // kilometres of terrain modelled round the camera
    lidarCheck: false,      // fit the competing answers again on a 1 m lidar survey, where there is one
    useMask: true,
    showOverlay: true,
    showGrid: true,         // draw the search on the terrain in the main view
    brushSize: 0,           // radius of the Skyline Editor's cursor in video pixels; 0 = not set yet
};

function localTerrainAvailable() {
    return typeof window !== "undefined"
        && ["localhost", "127.0.0.1", "local.metabunk.org"].includes(window.location.hostname);
}

export class CNodeMatchSkyline extends CNodeViewUI {
    constructor(v) {
        super(v);
        this.cameraIndex = v.cameraIndex ?? 1;
        this.separateVisibility = true;
        this.visible = false;
        Object.assign(this, SETTINGS);

        this.status = this.enabled ? "Ready" : "Off";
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

        this.tool = null;           // the working half, once it is loaded
        this.skyline = null;        // the skyline that was found last, as the working half made it
        this.edit = null;           // the changes made to it by hand (SkylineEdit.js)
        this.savedEdit = null;      // changes loaded with the sitch, until a skyline is found for them
        // Make the first grid's horizons on the graphics card where there is one. Not saved with
        // the sitch: it is a property of the machine, not of the sitch. The API can turn it off.
        this.useGpu = true;
        this.editing = false;       // the Skyline Editor switch
        this.editor = null;         // the pointer half of the editor, once it is made
        this.restoring = null;      // a timer, while a saved "editor on" waits for the video
        this.gridDisplay = null;    // the search drawn in the main view (SkylineGridDisplay.js)
        // The preview of the search (see THE SEARCH GRID above).
        this.previewWanted = true;  // false while the picture of a match is shown
        this.previewSettings = null;    // searchKey() when the preview or the match was drawn
        this.previewTimer = null;
        this.previewAt = null;      // the look camera's position at the last preview
        this.previewEpoch = -1;     // the elevation map's tile epoch at the last preview
        this.previewTime = 0;

        this._setupGUI();
    }

    modSerialize() {
        const out = {...super.modSerialize()};
        for (const key of Object.keys(SETTINGS)) out[key] = this[key];
        // (An edit can exist only after the working half was loaded.)
        const edit = this.edit ? this.tool.encodeEdit(this.edit) : this.savedEdit;
        if (edit) out.skylineEdit = edit;
        out.editing = this.editing || !!this.restoring;
        return out;
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        for (const key of Object.keys(SETTINGS)) if (v[key] !== undefined) this[key] = v[key];
        // A save from before the switch existed: on, if the tool was in use in it.
        if (v.enabled === undefined) this.enabled = !!(v.editing || v.skylineEdit);
        this.status = this.enabled ? "Ready" : "Off";
        this.setEditing(false);
        this.skyline = null;
        this.edit = null;
        this.skylineCurve = null;
        this.savedEdit = v.skylineEdit ?? null;
        // The overlay shows the result of a match, and no match has run in this session.
        this.visible = false;
        this.syncGrid();
        if (v.editing && this.enabled) this.restoreEditing();
    }

    /**
     * The Skyline Editor was on when the sitch was saved. It needs the video frame, which is
     * not there yet while a sitch loads: try now, and again each half second until the frame
     * can be read (or for 30 seconds, or until the user uses the switch).
     */
    restoreEditing() {
        this.stopRestoring();
        let tries = 60;
        const attempt = async () => {
            this.restoring = null;
            await this.setEditing(true, true);
            if (!this.editing && --tries > 0) this.restoring = setTimeout(attempt, 500);
        };
        this.restoring = setTimeout(attempt, 0);
    }

    stopRestoring() {
        if (this.restoring) clearTimeout(this.restoring);
        this.restoring = null;
    }

    dispose() {
        this.terrainDisposed = true;
        this.terrainSession?.dispose();
        this.running?.abort.abort();
        this.stopRestoring();
        if (this.previewTimer) clearTimeout(this.previewTimer);
        this.editor?.stop();
        this.gridDisplay?.dispose();
        super.dispose();
    }

    /** The radius of the editor's cursor in video pixels. Until one is set: 4% of the frame height. */
    get brush() {
        return this.brushSize || Math.max(5, Math.round(0.04 * (this.overlayView?.videoHeight || 720)));
    }

    // ---------- GUI ----------

    _setupGUI() {
        const parent = guiMenus.camera;
        if (!parent) return;
        this.gui = parent.addFolder("Match Skyline").close()
            .tooltip("Find the look camera's position, heading, tilt and field of view from the shape of\n" +
                "the horizon in the video. The line where the sky ends is found in the current frame, and\n" +
                "the terrain round the camera is searched for the place and pose that give the same line.\n" +
                "Needs an elevation source, and a skyline of hills or mountains with some shape to it.\n" +
                "Turn it on with the checkbox in the folder title.");

        if (localTerrainAvailable()) {
            parent.add(this, "openTerrainMatch").name("Match Terrain…")
                .tooltip("Search for the camera using the current picture, inner ridges, shores and ground slopes. "
                    + "Requires the local terrain worker in SitrecBridge.");
        }

        this.gui.add(this, "enabled").name("Enable Match Skyline").listen()
            .onChange((on) => this.setEnabled(on))
            .tooltip("Turn the tool on or off. When off, the rows of this folder do nothing, a " +
                "match that is running stops, the Skyline Editor goes off, and the lines on the " +
                "video and the search grid in the main view are hidden. The skyline, your " +
                "changes to it and the last results are kept, and show again when it is on.")
            .asFolderToggle();

        // The rows go down the folder in the order of the work: find the line, correct it,
        // then search with it.

        this.gui.add(this, "detectSkyline").name("Detect Skyline")
            .tooltip("Find the skyline in the current video frame and draw it on the video in " +
                "yellow, with no search. Look at the line before you match: where it follows a " +
                "roof or a tree and not the hills, correct it with the Skyline Editor, or paint " +
                "the video mask over what misleads it and detect again.\n" +
                "This removes the changes made with the Skyline Editor. Undo brings them back.");

        this.gui.add(this, "flattenSkyline").name("Flatten Skyline")
            .tooltip("Replace the line with a level line across the middle of the frame, all of " +
                "it active. Use it when Detect Skyline cannot find the skyline: turn on the " +
                "Skyline Editor and push the line up and down onto the terrain, and make " +
                "inactive the parts that you do not shape.\n" +
                "Shape it with care, with the video zoomed in. An error of more than about a " +
                "fifth of the rise and fall of the skyline can give a wrong match. Undo takes " +
                "it back.");

        this.gui.add(this, "editing").name("Skyline Editor").listen()
            .onChange((on) => this.setEditing(on))
            .tooltip("Correct the skyline by hand on the video, with a round cursor.\n" +
                "Drag with the left button to push the line UP: in the columns under the " +
                "circle, every part of the line that is in the circle or below it moves to the " +
                "top edge of the circle. Hold Shift to push DOWN: every part in the circle or " +
                "above it moves to the bottom edge.\n" +
                "Drag with the right button to place the line: all of the line in the columns " +
                "under the circle, above or below it, moves to the center line of the circle. " +
                "Hold Shift with the right button over the columns that are not terrain, such " +
                "as a roof or a tree: the line there moves to the center line and becomes " +
                "inactive. It shows in red, and the search does not use it. A push, or a right " +
                "drag with no Shift, makes a red part active again.\n" +
                "[ and ] change Brush Size. Undo takes back a stroke. Match Skyline uses the " +
                "line as you left it.");

        const brush = {};
        Object.defineProperty(brush, "size", {
            get: () => this.brush,
            set: (value) => { this.brushSize = value; setRenderOne(true); },
        });
        this.brushController = this.gui.add(brush, "size", 5, BRUSH_MAX_AT_720, 1).name("Brush Size").listen()
            .tooltip("The radius of the Skyline Editor's cursor, in video pixels. The maximum " +
                "increases with the resolution of the video, as for the mask brush. [ and ] " +
                "change it while you edit.");

        this.gui.add(this, "matchSkyline").asAction("start").name("Match Skyline")
            .tooltip("Search for the camera that sees the yellow line as it is on the video, with " +
                "the changes made in the Skyline Editor. If there is no line, it is detected " +
                "first. The search starts from the camera as it is now: put the camera roughly " +
                "where the picture was taken, and set a field of view of about the right size. " +
                "The camera is kept on the ground: at every place tried it has the height above " +
                "the ground that it has now, so set that first (Location > Above Ground Level). " +
                "The search uses the lens of the look view: the camera, or the Fisheye or the " +
                "Panoramic Camera when one of them is on (Camera > FOV (Zoom)). Set its lens type and " +
                "center first; the field of view found goes to its own FOV setting. " +
                "The best match is applied to the camera. Undo takes it back.");

        // On only while a match runs (matchSkyline below).
        this.stopController = this.gui.add(this, "stop").name("Stop").asAction("stop").disable()
            .tooltip("Stop a match that is running. The camera is not changed.");

        this.gui.add(this, "clearResults").asAction("reset").name("Clear Search Results")
            .tooltip("Remove the results of the last match: the search grid in the main view, the " +
                "cyan horizon line on the video, and the Result and Match rows. The camera stays " +
                "where the match put it (Undo takes it back), and the yellow skyline and your " +
                "changes to it stay.");

        // The radius is kept in metres. The menu shows it in the large unit of the sitch
        // (km, miles or nautical miles), so the saved value and the API do not change when
        // the units change. changeUnits() gives the row its name, range and step.
        const shown = {};
        Object.defineProperty(shown, "searchRadius", {
            get: () => this.searchRadius / Units.big.toM,
            set: value => { this.searchRadius = value * Units.big.toM; },
        });
        this.radiusController = this.gui.add(shown, "searchRadius", 1, 100, 0.1).listen()
            .tooltip("How far from its present position the camera may be: 1 to 100 km, shown in " +
                "the distance unit of the sitch. The places tried are never more than Grid " +
                "Spacing apart, so the time goes up with the square of the radius: with the " +
                "default 350 m, seconds for 10 km and a minute for 100 km. A distant skyline " +
                "changes little as the camera moves, so it fixes the heading and field of view " +
                "well and the position poorly; nearer hills fix the position.");

        // The two resolutions of the search, in the small unit of the sitch (metres or feet).
        Object.defineProperty(shown, "gridSpacing", {
            get: () => this.gridSpacing / Units.small.toM,
            set: value => { this.gridSpacing = value * Units.small.toM; },
        });
        this.gridSpacingController = this.gui.add(shown, "gridSpacing", 10, 1000, 5).listen()
            .tooltip("The largest distance between two places of the first search grid. The " +
                "answer shows only near the place where the picture was taken, and how near " +
                "depends on how far away the hills are. The default of 350 m is right for " +
                "hills a few kilometres away. For a camera in a narrow valley, with the near " +
                "ridges about a kilometre away, use 100 m or less: with 350 m the right place " +
                "can be missed. Half the spacing is four times the places and about four times " +
                "the time. A grid of more than a million places is made wider to keep it at a " +
                "million; the result gives the spacing that was used.");

        Object.defineProperty(shown, "terrainResolution", {
            get: () => this.terrainResolution / Units.small.toM,
            set: value => { this.terrainResolution = value * Units.small.toM; },
        });
        this.terrainResolutionController = this.gui.add(shown, "terrainResolution", 0, 100, 1).listen()
            .tooltip("The largest distance between elevation posts over the whole search area, " +
                "and 3 km beyond its edge. 0 lets the search choose: for a large Search Radius " +
                "that is the finest level that about 220 tiles cover, which is 20 to 80 m. A " +
                "smaller value gives sharper ridges to the first grid, which helps when the " +
                "near hills are close. Each halving of the spacing fetches about four times " +
                "the tiles and uses four times the memory; past 2,000 tiles a coarser level is " +
                "used, and the result says so. The final fit always fetches the detail it " +
                "needs round the answer, whatever this is. Elevation sources have a limit of " +
                "their own: a level finer than the survey behind it is the coarser level " +
                "drawn larger, and adds nothing.");
        this.changeUnits();

        this.gui.add(this, "lockPosition").name("Lock Position").listen()
            .tooltip("Keep the camera where it is and find only the heading, tilt and field of view. " +
                "Use this when the position is known.");

        this.gui.add(this, "lockFOV").name("Lock FOV").listen()
            .tooltip("Keep the present field of view. Use this when the lens is known: it makes the " +
                "match faster and removes the trade between field of view and distance.");

        this.gui.add(this, "lockRoll").name("Lock Roll").listen()
            .tooltip("Keep the present roll. Leave this off for a photo or a video from a camera " +
                "in the hand: such a camera is seldom level, and on a ridge with little rise " +
                "and fall one degree of roll is enough to give a wrong match. With this off, " +
                "the roll is found within 5 degrees of the present roll. Tick it for a picture " +
                "that is known to be level.");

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

        this.gui.add(this, "lidarCheck").name("Lidar Check").listen()
            .tooltip("After the search, fit the best answers again on a lidar survey of the " +
                "ground, with a height every metre, where one covers them (England only for " +
                "now: the Environment Agency's 2022 survey). Elevation tiles smooth away the " +
                "small crags of a near ridge, so two valleys of the same shape can score alike " +
                "on them; on the survey the right one fits and the wrong one does not. The " +
                "survey is fetched from the Environment Agency's server for the ground round " +
                "each answer, and its server limits how fast it is asked, so this can add a " +
                "minute to a match. An answer the survey does not cover keeps its score from " +
                "the tiles.");

        this.gui.add(this, "useMask").name("Use Video Mask").listen()
            .tooltip("Leave out the parts of the frame covered by the video mask (Video > Mask). " +
                "Paint the mask over buildings, trees and captions that stand in front of the " +
                "skyline. Turn this off if the mask covers the ground for another tool.");

        this.gui.add(this, "showOverlay").name("Show Skyline").listen()
            .onChange(() => this.syncVisible())
            .tooltip("Draw two lines on the video: in yellow the skyline found in the picture, and " +
                "in cyan the horizon of the terrain as the matched camera sees it. Where the " +
                "two lie together the match explains the picture.");

        this.gui.add(this, "showGrid").name("Show Search Grid").listen()
            .onChange(() => this.syncGrid())
            .tooltip("Draw the search on the terrain in the main view, as it goes. Before a " +
                "search, and whenever the tool is on, it shows a preview in gray: the circle of " +
                "Search Radius round the camera and the first grid that a search would try, " +
                "so that you can set Search Radius and Grid Spacing by eye. The first " +
                "grid is a net of lines through the places that are tried: grey before a place " +
                "is judged, then dark blue for a place that explains nothing, through red and " +
                "yellow, to white for the best place so far. Each refinement is a small grid " +
                "in a color of its own (orange, pink, cyan, green) round the best places, at " +
                "half the spacing of the grid before. The white circle is Search Radius, and " +
                "the green ring is the answer. The picture stays until the next match, or until " +
                "Clear Search Results.");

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

    /** Give the Search Radius row the large unit of the sitch: always 1 to 100 km of ground. */
    changeUnits() {
        const main = this.radiusController;
        if (!main) return;
        const unit = Units.big;
        const perKm = 1000 / unit.toM;
        // Steps of a tenth of a kilometre, mile or nautical mile. "Feet only" has no large
        // unit, and there the steps are 100 ft.
        const tenths = unit.toM >= 1000;
        for (const control of [main, ...(main._mirrorControllers ?? [])]) {
            control.name(`Search Radius (${unit.abbrev})`)
                .min(perKm).max(100 * perKm).step(tenths ? 0.1 : 100).decimals(tenths ? 1 : 0);
        }
        // Grid Spacing: 10 to 1000 m. Terrain Resolution: 0 (automatic) to 100 m.
        const small = Units.small;
        const perM = 1 / small.toM;
        const rows = [
            [this.gridSpacingController, "Grid Spacing", 10, 1000],
            [this.terrainResolutionController, "Terrain Resolution", 0, 100],
        ];
        for (const [row, name, lo, hi] of rows) {
            if (!row) continue;
            for (const control of [row, ...(row._mirrorControllers ?? [])]) {
                control.name(`${name} (${small.abbrev})`).min(lo * perM).max(hi * perM).step(1).decimals(0);
            }
        }
    }

    // A load sets the units with updateDesc, not with changeUnits.
    updateDesc() { this.changeUnits(); }

    updateStatus(text) {
        this.status = text;
    }

    syncVisible() {
        // The editor shows the line also when Show Skyline is off: it is what is edited.
        this.visible = this.enabled
            && (this.editing || (this.showOverlay && !!(this.skylineCurve || this.horizonCurve || this.running)));
        setRenderOne(true);
    }

    /** The search grid in the main view: shown when the tool is on and Show Search Grid is on. */
    syncGrid() {
        this.gridDisplay?.setVisible(this.enabled && this.showGrid);
        this.checkPreview();
    }

    /** The settings that decide where a match searches, and how finely. */
    searchKey() {
        return `${this.searchRadius}|${this.gridSpacing}|${this.lockPosition}`;
    }

    update() {
        this.checkPreview();
    }

    /**
     * Draw the preview of the search again when it no longer shows what a match would do: Search
     * Radius, Grid Spacing or Lock Position changed (from the menu, the API or a load), the
     * camera moved, or finer terrain loaded. See THE SEARCH GRID at the top of this file.
     */
    checkPreview() {
        if (!this.enabled || !this.showGrid || this.running) return;
        const key = this.searchKey();
        if (key !== this.previewSettings) {
            // The picture of the last match shows another search now.
            this.previewSettings = key;
            this.previewWanted = true;
            this.schedulePreview();
            return;
        }
        if (!this.previewWanted) return;
        if (!this.gridDisplay?.isPreview) {
            this.schedulePreview();
            return;
        }
        const camera = cameraNode("lookCamera", this.cameraIndex)?.camera;
        if (camera && this.previewAt && camera.position.distanceTo(this.previewAt) > 1) {
            this.schedulePreview();
            return;
        }
        const epoch = NodeMan.get("terrainUI", false)?.terrainNode?.elevationMap?._tileEpoch ?? 0;
        if (epoch !== this.previewEpoch && performance.now() - this.previewTime > 1500) this.schedulePreview();
    }

    /** Draw the preview soon: one at a time, and not more often than the timer allows. */
    schedulePreview() {
        if (this.previewTimer) return;
        this.previewTimer = setTimeout(async () => {
            this.previewTimer = null;
            if (!this.previewWanted || !this.enabled || !this.showGrid || this.running) return;
            const tool = this.tool ?? await this.loadTool();
            // A match may have begun while the working half loaded.
            if (!this.previewWanted || this.running) return;
            const camera = cameraNode("lookCamera", this.cameraIndex)?.camera;
            this.previewAt = camera ? camera.position.clone() : null;
            this.previewEpoch = NodeMan.get("terrainUI", false)?.terrainNode?.elevationMap?._tileEpoch ?? 0;
            this.previewTime = performance.now();
            tool.previewSearch(this);
            this.previewSettings = this.searchKey();
        }, 150);
    }

    /** The checkbox in the folder title. See "ON AND OFF" at the top of this file. */
    setEnabled(on) {
        this.enabled = !!on;
        if (!this.enabled) {
            // Its Stop button is now inert with the rest of the folder.
            this.running?.abort.abort();
            this.stopRestoring();
            this.setEditing(false);
        }
        this.updateStatus(this.enabled ? "Ready" : "Off");
        this.syncGrid();
        this.syncVisible();
    }

    // ---------- actions ----------

    /** The working half of the tool. Loaded on first use; the same module every time after. */
    async loadTool() {
        this.tool = await import(/* webpackChunkName: "skyline-match" */ "../skyline/SkylineMatchTool");
        return this.tool;
    }

    // The local matcher shares this camera's video binding, but has its own
    // lifecycle. Opening it never enables or edits Match Skyline.
    async terrainCommand(action, args = {}) {
        if (!localTerrainAvailable()) throw new Error("Match Terrain needs a local Sitrec page and SitrecBridge");
        if (!this.terrainSession) {
            const {createTerrainSession} = await import(/* webpackChunkName: "match-terrain" */ "../skyline/TerrainMatchTool");
            if (this.terrainDisposed) throw new Error("Camera closed");
            this.terrainSession ??= createTerrainSession(this);
        }
        return this.terrainSession.command(action, args);
    }

    openTerrainMatch() {
        return this.terrainCommand("open").catch(error => showError(error.message));
    }

    // ---------- the Skyline Editor ----------

    /**
     * Turn the Skyline Editor on or off. On needs the working half, and a skyline to edit.
     * @param {boolean} restoring  true for the attempts after a load (see restoreEditing): a
     *        failure then says nothing, and another attempt follows
     */
    async setEditing(on, restoring = false) {
        if (!restoring) this.stopRestoring();
        if (on && !this.enabled) {
            this.editing = false;
            this.syncVisible();
            return;
        }
        if (!on) {
            this.editing = false;
            this.editor?.stop();
            this.syncVisible();
            return;
        }
        this.editing = true;
        let problem = this.running ? "A match is running" : null;
        try {
            const tool = await this.loadTool();
            if (!this.editing) return;          // switched off while the working half loaded
            if (!problem) {
                // The line that is on the video. If there is none, the line of this frame.
                const line = tool.ensureSkyline(this);
                if (!line.ok) problem = line.reason;
                this.editor ??= tool.createSkylineEditor(this);
            }
        } catch (error) {
            console.error("Skyline Editor failed", error);
            problem = `Failed: ${error.message}`;
        }
        if (problem) {
            this.editing = false;
            if (!restoring) this.updateStatus(problem);
            this.syncVisible();
            return;
        }
        // One brush on the video at a time: the mask brush uses the same button and keys.
        NodeMan.get(this.overlayView.id + "Mask", false)?.setEditing(false);
        this.brushController?.max(maxBrushSizeFor(this.overlayView?.videoHeight)).updateDisplay();
        this.editor.start();
        this.updateStatus("Editing: drag pushes up, Shift-drag down, right drag places, Shift-right drag makes inactive");
        this.syncVisible();
    }

    /** A level line across the middle of the frame, to shape by hand. */
    flattenSkyline() {
        return this.editSkyline({flatten: true});
    }

    /**
     * Change the skyline as the Skyline Editor does, as one undo step. For the menu and the API.
     * @param {object} v  see editSkyline in SkylineMatchTool.js
     * @returns {Promise<{ok: true, moved, inactive}|{ok: false, reason}>}
     */
    async editSkyline(v) {
        if (this.running) return {ok: false, reason: "A match is running"};
        let result;
        try {
            const tool = await this.loadTool();
            result = tool.editSkyline(this, v);
        } catch (error) {
            console.error("Skyline edit failed", error);
            result = {ok: false, reason: `Failed: ${error.message}`};
        }
        this.updateStatus(result.ok
            ? `Skyline: ${result.moved} columns moved, ${result.inactive} inactive`
            : result.reason);
        this.syncVisible();
        return result;
    }

    // The pointer, while the editor is on. ViewInteraction asks for the intent of a press, and
    // then sends the press, the drag and the release here.

    isInteractionEnabled() { return this.editing && !!this.editor; }

    getInteractionIntent(e) {
        // Left and right buttons. Above the mask brush (90), under an annotation tool (100).
        return this.editing && this.editor && (e.button === 0 || e.button === 2)
            ? {kind: "drag", priority: 95} : null;
    }

    onMouseDown(e, mouseX, mouseY) { return this.editor?.down(e, mouseX, mouseY) ?? false; }
    onMouseDrag(e, mouseX, mouseY) { this.editor?.drag(e, mouseX, mouseY); }
    onMouseUp() { this.editor?.up(); }
    onMouseMove(e, mouseX, mouseY) { if (this.editing) this.editor?.hover(e, mouseX, mouseY); }
    onMouseRollback() { this.editor?.rollback(); }

    /**
     * Search with the line that is on the video, and apply the best answer.
     * @returns {Promise<object>} {ok: true, ...} or {ok: false, reason}
     */
    matchSkyline() {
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
            let noon = null;
            try {
                // If no one set a time (no time control, API call, photo or video with a
                // creation time, track or save), use noon at the camera, so that the look
                // view shows the matched terrain in daylight.
                noon = await GlobalDateTimeNode?.setDefaultTimeToLocalNoon?.() ?? null;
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
            this.stopController?.disable(true);
            if (noon) result.timeSetToNoon = noon;
            this.lastSummary = result;
            this.progress = result.ok ? 100 : 0;
            if (result.ok) this.describeMatch(this.matchedLead(result));
            else {
                // A line that was only "best so far" is not an answer.
                this.horizonCurve = null;
                this.updateStatus(result.reason);
            }
            this.syncVisible();
            return result;
        })();
        this.running = {abort, promise};
        this.stopController?.disable(false);
        this.syncVisible();
        return promise;
    }

    /** Remove the results of the last match. The camera and the yellow skyline stay as they are. */
    clearResults() {
        if (this.running) {
            this.updateStatus("A match is running: Stop it first");
            return {ok: false, reason: "A match is running"};
        }
        this.gridDisplay?.clear();
        this.previewWanted = true;
        this.checkPreview();
        this.horizonCurve = null;
        this.matches = [];
        this.matchIndex = -1;
        this.lastSummary = null;
        this.progress = 0;
        this.resultText = "-";
        this.matchText = "-";
        this.updateStatus("Search results cleared");
        this.syncVisible();
        return {ok: true};
    }

    stop() {
        if (!this.running) return;
        this.running.abort.abort();
        this.updateStatus("Stopping");
    }

    /** Find and draw the skyline of the current frame. The changes made by hand go (with undo). */
    async detectSkyline() {
        if (this.running) return {ok: false, reason: "A match is running"};
        let result;
        try {
            const tool = await this.loadTool();
            this.horizonCurve = null;
            result = tool.detectSkyline(this, {fresh: true});
        } catch (error) {
            console.error("Detect Skyline failed", error);
            result = {ok: false, reason: `Failed: ${error.message}`};
        }
        this.updateStatus(result.ok
            ? `Skyline found in ${Math.round(result.coverage * 100)}% of the columns`
            : result.reason);
        this.syncVisible();
        return result;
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
        const applied = tool.applyMatch(this, index);
        if (!applied.ok) {
            this.updateStatus(applied.reason);
            return applied;
        }
        this.describeMatch("Applied");
        this.syncVisible();
        return {ok: true, index};
    }

    /**
     * The start of the Status line after a match. It says when the search could not use the
     * resolution that was asked for: a grid made wider to stay at a million places, or
     * terrain made coarser to stay within the tile limit.
     */
    matchedLead(result) {
        const notes = [`Matched in ${result.seconds.toFixed(1)} s`];
        const small = (m) => `${Math.round(m / Units.small.toM)} ${Units.small.abbrev}`;
        if (result.gridSpacing > this.gridSpacing + 0.5) notes.push(`grid widened to ${small(result.gridSpacing)}`);
        if (result.searchTerrain?.limited) notes.push(`terrain limited to ${small(result.searchTerrain.metres)}`);
        // The lidar check: how many answers it fitted again, or that it could not.
        const lidar = result.lidar;
        if (lidar?.refitted) notes.push(`${lidar.refitted} checked on lidar`);
        else if (lidar) notes.push("lidar not used");
        if (result.timeSetToNoon) notes.push(`time set to 12:00 ${result.timeSetToNoon.zone}`);
        return notes.join(", ");
    }

    /** Fill the readouts for the candidate the camera now has. */
    describeMatch(lead) {
        const m = this.matches[this.matchIndex];
        if (!m) return;
        const distance = m.moved >= 1000 ? `${(m.moved / 1000).toFixed(2)} km` : `${m.moved.toFixed(0)} m`;
        const notes = [lead];
        // (m.free: what the search of this answer was free to change, not the checkboxes now.)
        if (m.free.position) notes.push(`moved ${distance}`);
        // The field of view as the look view's lens takes it: the camera's, or the setting of
        // the Fisheye or the Panoramic Camera.
        notes.push(`heading ${m.azDeg.toFixed(1)}`, `${m.fovName ?? "FOV"} ${(m.fovDeg ?? m.vfovDeg).toFixed(1)}`);
        this.updateStatus(notes.join(", "));
        this.resultText = `${Math.round(m.inliers * 100)}% of the skyline to ${m.rmsPx.toFixed(1)} px`;
        if (m.fineCheck) this.resultText += " on lidar";
        // A far skyline fixes the heading and the lens and says little about where along the
        // view the camera stands. Say how loose the position is, so that it is not taken for
        // more than it is.
        if (m.free.position && m.positionSpread >= 20) {
            this.resultText += `, position within about ${Math.round(m.positionSpread / 10) * 10} m`;
        }
        // Ground near the camera in front of the view: the search prefers an open view, but
        // says so when the answer has none.
        if (m.obscured >= 0.05) this.resultText += `, near ground hides ${Math.round(m.obscured * 100)}% of the view under the skyline`;
        this.matchText = `${this.matchIndex + 1} of ${this.matches.length}`;
        // Every candidate is a different answer: another heading or another lens. One that
        // explains nearly as much of the skyline is the thing to tell the user about.
        const other = this.matches[this.matchIndex === 0 ? 1 : 0];
        if (other && this.matchIndex === 0 && other.rankCost < m.rankCost * 1.08) {
            this.matchText += " (another is nearly as good)";
        }
    }

    /** The settings, the state and the answers, for the API. Curves are left out. */
    summary() {
        const settings = {};
        for (const key of Object.keys(SETTINGS)) settings[key] = this[key];
        const counts = this.edit ? this.tool.editCounts(this.edit) : null;
        return {
            ...settings,
            useGpu: this.useGpu,
            running: !!this.running,
            editing: this.editing,
            // What the Skyline Editor changed, once a skyline was found in this session.
            skylineEdit: counts && {movedColumns: counts.moved, inactiveColumns: counts.inactive},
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
        // One brush on the video at a time: if the mask brush comes on, this editor goes off.
        if (this.editing && NodeMan.get(this.overlayView.id + "Mask", false)?.editing) this.setEditing(false);
        if (!this.visible || !(this.showOverlay || this.editing)) return;
        const view = this.overlayView;
        const W = view?.originalVideoWidth, H = view?.originalVideoHeight;
        if (!(W > 0 && H > 0) || !(view.videoWidth > 0)) return;
        this.drawCurve(this.skylineCurve, SKYLINE_COLOR, W, H, INACTIVE_COLOR);
        this.drawCurve(this.horizonCurve, HORIZON_COLOR, W, H);
        if (this.running) this.drawProgress(W, H);
        if (this.editing && this.editor) {
            this.editor.keys();
            this.editor.drawCursor(this.ctx);
        }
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

    /** A curve in one color. With `offColor`, the pieces that curve.off marks are in that color. */
    drawCurve(curve, color, W, H, offColor = null) {
        if (!curve) return;
        const off = offColor ? curve.off : null;
        this.strokeCurve(curve, color, W, H, off, 0);
        if (off) this.strokeCurve(curve, offColor, W, H, off, 1);
    }

    /** The pieces of a curve whose mark is `want` (all the pieces when there are no marks). */
    strokeCurve(curve, color, W, H, off, want) {
        const ctx = this.ctx, view = this.overlayView;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = "round";
        ctx.beginPath();
        let last = null, open = false;
        for (let i = 0; i < curve.x.length; i++) {
            const fx = curve.x[i], fy = curve.y[i];
            // A gap in the curve: a column with no skyline, or a horizon point behind the camera.
            if (!(fx === fx) || !(fy === fy)) { last = null; open = false; continue; }
            const point = view.videoToCanvasCoordsOriginal(fx * W, fy * H);
            // A piece is of one kind when the points at both of its ends are. A piece from an
            // active point to an inactive one is not drawn: the inactive point is parked at
            // the middle of the frame, and the piece would be a long line across the picture.
            const draw = !!last && (!off || (off[i - 1] === want && off[i] === want));
            if (draw) {
                if (!open) ctx.moveTo(last[0], last[1]);
                ctx.lineTo(point[0], point[1]);
            }
            open = draw;
            last = point;
        }
        ctx.stroke();
        ctx.restore();
    }
}
