import {cameraNode} from "../CameraContext";
// "Match Skyline": the working half of the tool, loaded the first time it is used.
//
// CNodeMatchSkyline is the small part that is always there: the menu, the saved settings and the
// lines drawn over the video. Everything that costs anything is here and in the modules this
// imports, in a chunk of its own, so a sitch that never matches a skyline never downloads it.
//
// Two steps, each with its own button:
//
//   DETECT  the video frame  ->  extractSkyline  ->  the row where the sky ends, in each column
//           (and then the user can correct that line by hand: the Skyline Editor)
//   MATCH   the line as it is on the video, with those corrections
//   the camera as it is now               ->  where to search, and the first guess
//   the app's elevation source            ->  SkylineTerrainPlan, which fetches only useful tiles
//   solveSkyline                          ->  place, heading, tilt, roll and field of view
//   the answer                            ->  written to the ordinary camera nodes, with undo
//
// Like "Fit Camera to Points", this is a tool and not a controller. It writes the answer into
// fixedCameraPosition, ptzAngles and the manual field of view, and then has no further part in
// how the camera is drawn.
//
// THE LENS is the look view's: a pinhole, the Fisheye, or the Panoramic Camera (see
// SkylineLookLens.js). The search uses that projection, so the pose it finds draws in the look
// view the horizon that it draws over the video. With the fisheye or the panorama, the field of
// view found is written to that projection's own FOV setting, not to the camera's.

import {Vector3} from "three";
import {Globals, NodeMan, setRenderOne, Sit, UndoManager} from "../Globals";
import {par} from "../par";
import {ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {detectionMaskFromAlpha} from "../starTrack/StarMask";
import {atmosphericDensityFactor, terrestrialOptsFrom} from "../atmosphere/terrestrialRefraction";
import {createGeodesy} from "./SkylineGeodesy.js";
import {createTerrainPlan} from "./SkylineTerrainPlan.js";
import {extractSkyline} from "./SkylineExtract.js";
import {firstGridSpacing, solveSkyline} from "./SkylineSolve.js";
import {appTileStore} from "./SkylineAppTerrain.js";
import {createEnglandLidar} from "./SkylineLidar.js";
import {createGridRunner} from "./SkylinePool.js";
import {createGpuHorizon} from "./SkylineGpuHorizon.js";
import {getComputeDevice} from "../gpu/WebGPUCompute.js";
import {
    applyEdit, createEdit, decodeEdit, editCounts, editFits, flattenEdit, setEditActive, setEditRows,
} from "./SkylineEdit.js";
import {setEdit, undoableEdit} from "./SkylineEditor.js";
import {appGround, SkylineGridDisplay} from "./SkylineGridDisplay.js";
import {getLensFov, lensFovFromFocal, lensFovName, lensKey, lookViewLens, setLensFov} from "./SkylineLookLens.js";
import {yieldToBrowser} from "../YieldToBrowser";

// What the menu node needs of the editor, through this one module.
export {encodeEdit, editCounts} from "./SkylineEdit.js";
export {createSkylineEditor} from "./SkylineEditor.js";

const wrap180 = (a) => ((a + 180) % 360 + 360) % 360 - 180;

const NO_FRAME_NOW = "The video has no frame at this time";

/**
 * The frame that the video view shows now: its number in the video, and its picture.
 * @returns {{view, frame, image}|{error: string}}
 */
export function currentFrame(node) {
    const view = node.overlayView;
    const videoData = view?.videoData;
    if (!videoData) return {error: "No video or image is loaded"};
    if (view.outsideClip(Math.round(par.frame))) return {error: NO_FRAME_NOW};
    const frame = view.streamFrame(Math.round(par.frame));
    const image = videoData.getImage(frame);
    if (!image || !image.width) return {error: "This video frame is not decoded yet; try again in a moment"};
    return {view, frame, image};
}

/**
 * The frame on the video view as pixels, and the parts of it to leave out.
 * @returns {{data, width, height, exclude, frame}|{error: string}}
 */
function grabFrame(node) {
    const now = currentFrame(node);
    if (now.error) return now;
    const {view, frame, image} = now;
    // With the Video Adjustments applied: the picture the user is looking at. Raising the
    // contrast of a hazy ridge there is a legitimate way to help the tool see it.
    const px = view.getFramePixels(image, frame, true);
    if (!px) return {error: "Could not read the video frame"};

    let exclude = null;
    if (node.useMask) {
        const mask = NodeMan.get(node.overlayView.id + "Mask", false);
        if (mask && mask.maskEnabled !== false && mask.maskCanvas) {
            mask.updateMaskImageData();
            exclude = detectionMaskFromAlpha(mask.maskImageData, px.W, px.H);
        }
    }
    return {data: px.data, width: px.W, height: px.H, exclude, frame};
}

/** A curve in picture pixels as fractions of the picture, which is how the node draws it. */
function asFractions(xs, ys, width, height) {
    const x = new Float32Array(xs.length), y = new Float32Array(xs.length);
    for (let i = 0; i < xs.length; i++) { x[i] = xs[i] / width; y[i] = ys[i] / height; }
    return {x, y};
}

/**
 * DETECT: find the skyline in the current frame, and hand it to the node to draw.
 *
 * The changes made by hand (the Skyline Editor) are kept apart from the line that is found,
 * as an overlay on it. What becomes of them here depends on who asks:
 *
 *   fresh   The Detect Skyline button. The user wants the line of the picture again, so the
 *           changes go (as one undo step).
 *   not     The line is wanted back as it was: after a load, or when a match or an edit needs
 *           a line and there is none. The changes stay on it.
 *
 * @returns {{ok: true, coverage, columns}|{ok: false, reason}}  node.skyline is set also when
 *          too little skyline was found (ok false): a level line can still be shaped by hand.
 */
export function detectSkyline(node, {fresh = false} = {}) {
    const frame = grabFrame(node);
    if (frame.error) return {ok: false, reason: frame.error};
    const found = extractSkyline(frame.data, frame.width, frame.height, {exclude: frame.exclude});
    // An edit that was loaded with the sitch waits for the first skyline that it fits.
    const had = node.edit ?? decodeEdit(node.savedEdit);
    const before = editFits(had, found) ? had : null;
    node.skyline = found;
    node.skylineFrame = frame.frame;
    node.savedEdit = null;
    if (fresh) {
        const after = createEdit(found);
        setEdit(node, after);
        const lost = before ? editCounts(before) : null;
        if (lost && (lost.moved || lost.inactive)) {
            UndoManager?.add({
                undo: () => setEdit(node, before),
                redo: () => setEdit(node, after),
                description: "Detect skyline",
            });
        }
    } else {
        setEdit(node, before ?? createEdit(found));
    }
    if (found.validColumns < 12) {
        return {
            ok: false,
            reason: frame.exclude
                ? "No skyline found. The video mask may cover it; try with Use Video Mask off"
                : "No skyline found in this frame. Flatten Skyline gives a line to shape by hand",
        };
    }
    return {ok: true, coverage: found.coverage, columns: found.validColumns};
}

/** A line to work on: the one the node has, or the one of this frame if it has none. */
export function ensureSkyline(node) {
    if (node.skyline && editFits(node.edit, node.skyline)) return {ok: true};
    const detected = detectSkyline(node);
    return node.skyline ? {ok: true} : detected;
}

/** The line for the solver: the one that was detected, with the changes made by hand in it. */
export function skylineToMatch(node) {
    const edited = editCounts(node.edit);
    return {skyline: edited.moved || edited.inactive ? applyEdit(node.skyline, node.edit) : node.skyline, edited};
}

/**
 * Must the line be found again before a match? The match uses the line that is on the video,
 * so: only if there is none, or it is of another picture size (another video), or the frame
 * changed and nothing was changed by hand. In that last case the line of another frame is of
 * no use, and nothing of the user's is lost.
 */
function lineIsStale(node) {
    if (!node.skyline || !editFits(node.edit, node.skyline)) return true;
    const now = currentFrame(node);
    if (now.error) return false;
    if (now.image.width !== node.skyline.width || now.image.height !== node.skyline.height) return true;
    const edited = editCounts(node.edit);
    return now.frame !== node.skylineFrame && !edited.moved && !edited.inactive;
}

/**
 * Change the skyline as the Skyline Editor does, as one undo step: for the menu's Flatten
 * Skyline button and for scripts.
 *
 * @param {object} v  {clear: bool, flatten: bool, points: [[x, y], ...],
 *                    deactivate: [[x0, x1], ...], activate: [[x0, x1], ...]},
 *                    x and y in the pixels of the video frame
 * @returns {{ok: true, moved, inactive}|{ok: false, reason}}
 */
export function editSkyline(node, v) {
    const line = ensureSkyline(node);
    if (!line.ok) return line;
    const description = v.flatten ? "Flatten skyline" : v.clear ? "Clear skyline edits" : "Edit skyline";
    undoableEdit(node, description, (edit) => {
        if (v.clear) { edit.moved.fill(0); edit.inactive.fill(0); }
        if (v.flatten) flattenEdit(node.skyline, edit);
        if (v.points) setEditRows(node.skyline, edit, v.points);
        if (v.deactivate) setEditActive(node.skyline, edit, v.deactivate, true);
        if (v.activate) setEditActive(node.skyline, edit, v.activate, false);
    });
    return {ok: true, ...editCounts(node.edit)};
}

/**
 * The camera as it stands: where it is, its height over the ground, and its pose.
 * Read through the fit tool's node, which already owns the careful version of this.
 */
function cameraNow(terrainNode, node) {
    const fit = cameraNode("fitCameraPoints", node.cameraIndex);
    const state = fit?.currentCameraState(Math.round(par.frame));
    if (!state) return null;
    const lla = ECEFToLLAVD_radii(new Vector3(state.position[0], state.position[1], state.position[2]));
    // Height over the ground the app draws. In Above Ground Level mode that is the number in
    // the menu; otherwise it is the difference from the elevation under the camera.
    const fixed = cameraNode("fixedCameraPosition", node.cameraIndex);
    const manual = cameraNode("cameraTrackSwitch", node.cameraIndex)?.choice === "fixedCamera";
    let heightAboveGround;
    if (fixed?.agl && manual) {
        heightAboveGround = fixed._LLA[2];
    } else {
        heightAboveGround = lla.z - terrainNode.elevationMap.getElevationInterpolated(lla.x, lla.y);
    }
    return {
        lat: lla.x, lon: lla.y, height: lla.z,
        heightAboveGround: Math.max(0.5, Math.min(5000, heightAboveGround)),
        azDeg: state.azDeg, elDeg: state.elDeg, rollDeg: state.rollDeg, vfovDeg: state.vfovDeg,
    };
}

/** The refraction coefficient the look view is drawn with, for a camera at a height. */
function refractionFor(heightHAE) {
    if (Sit.refraction === false || Sit.refractionTerrain === false) return 0;
    const opts = terrestrialOptsFrom(Sit, Globals);
    if (!opts.enabled) return 0;
    // The renderer thins the bend with the air along the sight line. For a camera on the
    // ground looking at ground of about its own height, that is the density at that height.
    return opts.k * atmosphericDensityFactor(heightHAE);
}

/**
 * Why an answer cannot be written now, or null. An answer is a pose for the lens that the
 * search looked through: if the look view's lens is different now (another lens, or the same
 * lens with another curve, center or roll; or another FOV when the FOV was locked), the pose
 * would draw a different picture from the line on the video.
 */
function lensChangedSince(match, node) {
    const now = lookViewLens(match.picture[0], match.picture[1], node.cameraIndex);
    if (lensKey(now) !== match.lensKey) {
        return "The look view's lens changed after the search; click Match Skyline again";
    }
    if (!match.free.fov) {
        // The camera's own VFOV is read at the frame of the search, as the search read it: a
        // FOV from a track can differ from frame to frame, and that is not a change.
        const fovNow = now ? now.fovDeg
            : cameraNode("fitCameraPoints", node.cameraIndex)?.currentCameraState(match.searchFrame)?.vfovDeg;
        if (Number.isFinite(fovNow) && Math.abs(fovNow - match.lensFovAtSearch) > 1e-6) {
            return `${lensFovName(now?.kind)} changed after the search, and Lock FOV was on; click Match Skyline again`;
        }
    }
    return null;
}

/**
 * Write one answer to the camera, as one undoable step.
 *
 * The write goes through the fit tool's restoreCameraState, which holds the order the camera
 * nodes need: position before the position source, the heading source before the angles.
 *
 * @returns {{ok: true}|{ok: false, reason: string}}
 */
export function applyMatch(node, index) {
    const match = node.matches[index];
    const result = writeCameraMatch(node, match);
    if (result.ok) {
        node.matchIndex = index;
        node.horizonCurve = match.curve;
        setRenderOne(true);
    }
    return result;
}

// Both matchers share switch ordering, lens checks and the same single undo step.
// A terrain match can supply an orthometric height directly in metres.
export function writeCameraMatch(node, match, description = "Match Skyline") {
    const fit = cameraNode("fitCameraPoints", node.cameraIndex);
    if (!match || !fit) return {ok: false, reason: "Could not write to the camera"};
    const changed = lensChangedSince(match, node);
    if (changed) return {ok: false, reason: changed};
    const before = fit.captureCameraState();
    if (!before) return {ok: false, reason: "Could not write to the camera"};

    const after = {
        ...before,
        az: wrap180(match.azDeg), el: match.elDeg,
        choices: {...before.choices, CameraLOSController: "Manual"},
        satellite: false,
    };
    // What the SEARCH was free to change, not what the checkboxes say now. A lock ticked
    // during a long search, or before Next Match, must not write part of an answer: a
    // heading that was found for one lens is wrong with a different lens.
    const free = match.free;
    if (free.roll) after.roll = match.rollDeg;
    // Through the fisheye or the panorama, the field of view is that projection's own
    // setting; the camera's pinhole field of view does not change what the look view draws.
    const lens = free.fov ? match.lens : null;
    const lensBefore = lens ? getLensFov(lens, node.cameraIndex) : NaN;
    if (free.fov && !lens) {
        after.fov = match.vfovDeg;
        after.choices.fovSwitch = "userFOV";
    }
    if (free.position) {
        // Match Skyline uses the current altitude mode. A terrain worker supplies
        // an absolute height from its own elevation model.
        if (match.mslMetres != null) after.agl = false;
        const altitude = after.agl
            ? match.heightAboveGround
            : match.mslMetres ?? (match.height - meanSeaLevelOffset(match.lat, match.lon));
        after.lla = [match.lat, match.lon, altitude];
        after.choices.cameraTrackSwitch = "fixedCamera";
    }
    const write = (state, lensFov) => {
        fit.restoreCameraState(state);
        if (lens) setLensFov(lens, lensFov, node.cameraIndex);
        setRenderOne(true);
    };
    write(after, match.fovDeg);
    UndoManager?.add({
        undo: () => write(before, lensBefore),
        redo: () => write(after, match.fovDeg),
        description,
    });
    return {ok: true};
}

/**
 * MATCH: search for the camera that sees the line on the video, and apply the best answer.
 *
 * @param {object} node  CNodeMatchSkyline
 * @param {object} run   {signal, progress(text)}
 * @returns {Promise<{ok: true, ...}|{ok: false, reason}>}
 */
/**
 * The preview of the search in the main view: the circle of Search Radius round the camera, and
 * the first grid that a run would try there (see SkylineGridDisplay.preview). Nothing with Lock
 * Position, where a run tries the camera's own place only.
 * @returns {object|null} the camera position (ECEF) that the preview is round, or null
 */
export function previewSearch(node) {
    const terrainNode = NodeMan.get("terrainUI", false)?.terrainNode;
    const fit = cameraNode("fitCameraPoints", node.cameraIndex);
    const state = fit?.currentCameraState(Math.round(par.frame));
    if (!state || !terrainNode?.elevationMap) {
        node.gridDisplay?.clear();
        return null;
    }
    const lla = ECEFToLLAVD_radii(new Vector3(state.position[0], state.position[1], state.position[2]));
    const radius = node.lockPosition ? 0 : node.searchRadius;
    const frame = createGeodesy(Globals.equatorRadius, Globals.polarRadius).createFrame(lla.x, lla.y, 0);
    node.gridDisplay ??= new SkylineGridDisplay();
    node.gridDisplay.preview({
        ground: appGround(frame, terrainNode.elevationMap),
        radius,
        spacing: firstGridSpacing(radius, {maxGridSpacing: node.gridSpacing}),
    });
    node.gridDisplay.setVisible(node.enabled && node.showGrid);
    return state.position;
}

export async function matchSkyline(node, {signal, progress}) {
    const terrainNode = NodeMan.get("terrainUI", false)?.terrainNode;
    const store = appTileStore(terrainNode);
    if (!store) return {ok: false, reason: "Match Skyline needs an elevation source (Terrain menu); it is set to Flat"};
    if (cameraNode("lookCamera", node.cameraIndex)?.freeLook) {
        return {ok: false, reason: "Free Look is on, so the match could not move the camera; switch it off first"};
    }
    // The frame cameraNow reads, kept for applyMatch's check of the FOV.
    const searchFrame = Math.round(par.frame);
    // A line kept from another frame does not belong to a time the video does not show.
    if (node.overlayView?.videoData && node.overlayView.outsideClip(searchFrame)) return {ok: false, reason: NO_FRAME_NOW};
    const camera = cameraNow(terrainNode, node);
    if (!camera) return {ok: false, reason: "No look camera"};

    // MATCH uses the line that is on the video, with the changes made by hand in it.
    if (lineIsStale(node)) {
        const detected = detectSkyline(node);
        if (!node.skyline) return detected;
    }
    const {skyline, edited} = skylineToMatch(node);
    if (skyline.validColumns < 12) {
        return {
            ok: false,
            reason: edited.inactive
                ? "Too little of the skyline is active: make more of it active in the Skyline Editor"
                : "No skyline to match: click Detect Skyline, or Flatten Skyline and shape the line by hand",
        };
    }

    // The lens the look view draws through, in the pixels of the picture the line is in.
    const lens = lookViewLens(skyline.width, skyline.height, node.cameraIndex);
    // A parallel projection has no horizon that changes with the camera's place or lens. The
    // fisheye and the panorama draw through their own projections, so only the camera's own
    // lens can be orthographic.
    if (!lens && cameraNode("lookCamera", node.cameraIndex)?.orthographic) {
        return {ok: false, reason: "The look camera is orthographic, which has no skyline to match; clear Look View Orthographic first"};
    }

    // The search drawn on the terrain in the main view, as it goes. It takes the place of the
    // preview, and the picture of the search stays until the next one, until Search Radius or
    // Grid Spacing changes, or until Clear Search Results.
    node.gridDisplay?.clear();
    node.previewWanted = false;
    node.previewSettings = node.searchKey?.() ?? null;
    if (node.showGrid) node.gridDisplay ??= new SkylineGridDisplay();

    const loadsBefore = store.loads;
    // The locks are read once, here. The answers keep them (see applyMatch).
    const free = {position: !node.lockPosition, fov: !node.lockFOV, roll: !node.lockRoll};
    const radius = free.position ? node.searchRadius : 0;
    const plan = createTerrainPlan({
        store,
        geodesy: createGeodesy(Globals.equatorRadius, Globals.polarRadius),
        lat: camera.lat, lon: camera.lon,
        extent: radius + node.maxRange * 1000,
    });
    // Let the page draw between pieces of work: a status line that never changes during a
    // ten-second search reads as a hang. But not after every piece: a wide search reports
    // thousands of times. The pause is a message, not a timer, so that the search keeps going
    // in a hidden tab (see YieldToBrowser.js).
    let lastPause = 0;
    const report = async (text, fraction) => {
        progress?.(text, fraction);
        const now = performance.now();
        if (now - lastPause < 50) return;
        lastPause = now;
        await yieldToBrowser();
    };

    const result = await solveSkyline({
        skyline, plan, radius,
        heightAboveGround: camera.heightAboveGround,
        prior: {
            azDeg: camera.azDeg, elDeg: camera.elDeg, rollDeg: camera.rollDeg, vfovDeg: camera.vfovDeg,
            focalPx: lens?.focalPx,
        },
        projection: lens?.projection ?? null,
        focalLimits: lens?.focalLimits,
        free,
        fovRange: node.fovSearch,
        headingHalfDeg: node.headingSearch,
        refractionK: refractionFor(camera.height),
        maxRange: node.maxRange * 1000,
        // The two resolutions of the search that the menu sets: the first grid, and the
        // terrain it is judged on (0: the search chooses).
        options: {maxGridSpacing: node.gridSpacing, searchTerrainMetres: node.terrainResolution},
        signal, progress: report,
        // Lidar Check: the best answers fitted again on a 1 m survey, where one covers them.
        fineTerrain: node.lidarCheck
            ? createEnglandLidar({store, zScale: terrainNode.elevationMap.options.zScale ?? 1}) : undefined,
        // The first grid of a wide search goes to a pool of workers.
        gridRunner: createGridRunner(plan),
        // Its horizons are made on the graphics card, where there is one (WebGPU).
        gpuHorizon: node.useGpu ? gpuHorizon : undefined,
        onGrid: node.showGrid ? (event) => node.gridDisplay.handle(event, plan.terrain) : undefined,
        // The best answer so far, drawn over the video as the search goes: the cyan line
        // settles onto the ridge as better places are found.
        onBest: (best) => {
            node.horizonCurve = asFractions(best.horizon.x, best.horizon.y, skyline.width, skyline.height);
            node.syncVisible();
        },
    });
    if (!result.ok) return result;

    // The answer first, then the other finalists, each with its horizon ready to draw.
    const all = [result, ...result.others];
    node.matches = all.map((m) => ({
        lat: m.lat, lon: m.lon, height: m.height, groundHeight: m.groundHeight,
        heightAboveGround: m.heightAboveGround,
        azDeg: m.azDeg, elDeg: m.elDeg, rollDeg: m.rollDeg, vfovDeg: m.vfovDeg,
        // The lens it was found through ("fisheye", "panorama", or null for the camera's own
        // pinhole), and the field of view in that lens's own setting. lensKey, lensFovAtSearch
        // and picture are for applyMatch to see that the lens is still the same.
        lens: lens?.kind ?? null,
        focalPx: m.focalPx,
        fovDeg: lens ? lensFovFromFocal(lens, m.focalPx, skyline.width, skyline.height) : m.vfovDeg,
        fovName: lensFovName(lens?.kind),
        lensKey: lensKey(lens),
        lensFovAtSearch: lens ? lens.fovDeg : camera.vfovDeg,
        searchFrame,
        picture: [skyline.width, skyline.height],
        cost: m.cost, rankCost: m.rankCost, inliers: m.inliers, rmsPx: m.rmsPx,
        moved: Math.hypot(m.east, m.north),
        positionSpread: m.positionSpread,
        horizonRange: m.horizonRange,
        // The part of the view just below the skyline that the ground near the camera hides.
        obscured: m.obscured,
        nearAbove: m.nearAbove,
        fineCheck: m.fineCheck,
        curve: asFractions(m.horizon.x, m.horizon.y, skyline.width, skyline.height),
        free,
    }));
    // The lens can change while the search runs (it reads the lens once, at the start).
    const applied = applyMatch(node, 0);
    if (!applied.ok) return applied;

    return {
        ok: true,
        matches: node.matches.length,
        seconds: result.stats.milliseconds / 1000,
        placesTried: result.stats.places,
        gridSpacing: result.stats.gridSpacing,
        workers: result.stats.workers,
        timing: result.stats.timing,
        tiles: result.stats.tiles,
        // The level Terrain Resolution asked for: {zoom, metres, tiles, limited}, or null.
        searchTerrain: result.stats.searchDetail,
        tilesLoaded: store.loads - loadsBefore,
        terrainDetail: plan.detailByZoom(),
        skyline: {
            columns: skyline.validColumns, coverage: skyline.coverage,
            movedColumns: edited.moved, inactiveColumns: edited.inactive,
            ...result.stats.skyline,
        },
        tolerancePx: result.stats.tolerancePx,
        // The look view's lens that the search used: "pinhole", "fisheye" or "panorama".
        lens: lens?.kind ?? "pinhole",
        // Lidar Check: {source, answers, checked, refitted, tiles, reason, requests, pieces,
        // megabytes, waitedSeconds, seconds}, or null when it was off.
        lidar: result.stats.fine,
        // The first grid's horizons on the graphics card: {used, calls, places, ms, overflow,
        // failed, megabytes}, or null when it was not asked for.
        gpu: result.stats.gpu,
        // A wide search or a Grid Spacing over 350 m: the best cells judged again, {coarse,
        // cellsChecked, cellsOnDetail, cellNear, bestAfterCheck}; null otherwise.
        recheck: result.stats.recheck,
    };
}

/**
 * The first grid's horizons on the graphics card, for solveSkyline's gpuHorizon: null where
 * the browser has no WebGPU or no adapter. A failure is the solver's to report.
 */
async function gpuHorizon(terrain) {
    const device = await getComputeDevice();
    return device ? createGpuHorizon(device, terrain) : null;
}
