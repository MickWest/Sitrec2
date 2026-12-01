// "Match Skyline": the working half of the tool, loaded the first time it is used.
//
// CNodeMatchSkyline is the small part that is always there: the menu, the saved settings and the
// lines drawn over the video. Everything that costs anything is here and in the modules this
// imports, in a chunk of its own, so a sitch that never matches a skyline never downloads it.
//
// The flow of one match:
//
//   the video frame  ->  extractSkyline  ->  the row where the sky ends, in each column
//   the camera as it is now               ->  where to search, and the first guess
//   the app's elevation source            ->  SkylineTerrainPlan, which fetches only useful tiles
//   solveSkyline                          ->  place, heading, tilt, roll and field of view
//   the answer                            ->  written to the ordinary camera nodes, with undo
//
// Like "Fit Camera to Points", this is a tool and not a controller. It writes the answer into
// fixedCameraPosition, ptzAngles and the manual field of view, and then has no further part in
// how the camera is drawn.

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
import {solveSkyline} from "./SkylineSolve.js";
import {appTileStore} from "./SkylineAppTerrain.js";
import {createGridRunner} from "./SkylinePool.js";

const wrap180 = (a) => ((a + 180) % 360 + 360) % 360 - 180;

/**
 * The frame on the video view as pixels, and the parts of it to leave out.
 * @returns {{data, width, height, exclude}|{error: string}}
 */
function grabFrame(node) {
    const view = node.overlayView;
    const videoData = view?.videoData;
    if (!videoData) return {error: "No video or image is loaded"};
    const frame = view.lockToInFrame ? Math.max(0, Math.round(par.frame) - (Sit.aFrame ?? 0)) : Math.round(par.frame);
    const image = videoData.getImage(frame);
    if (!image || !image.width) return {error: "This video frame is not decoded yet; try again in a moment"};
    // With the Video Adjustments applied: the picture the user is looking at. Raising the
    // contrast of a hazy ridge there is a legitimate way to help the tool see it.
    const px = view.getFramePixels(image, frame, true);
    if (!px) return {error: "Could not read the video frame"};

    let exclude = null;
    if (node.useMask) {
        const mask = NodeMan.get("videoMask", false);
        if (mask && mask.maskEnabled !== false && mask.maskCanvas) {
            mask.updateMaskImageData();
            exclude = detectionMaskFromAlpha(mask.maskImageData, px.W, px.H);
        }
    }
    return {data: px.data, width: px.W, height: px.H, exclude};
}

/** A curve in picture pixels as fractions of the picture, which is how the node draws it. */
function asFractions(xs, ys, width, height) {
    const x = new Float32Array(xs.length), y = new Float32Array(xs.length);
    for (let i = 0; i < xs.length; i++) { x[i] = xs[i] / width; y[i] = ys[i] / height; }
    return {x, y};
}

/**
 * Find the skyline in the current frame and hand it to the node to draw. Nothing else changes.
 * @returns {{ok, skyline}|{ok: false, reason}}
 */
export function previewSkyline(node) {
    const frame = grabFrame(node);
    if (frame.error) return {ok: false, reason: frame.error};
    const skyline = extractSkyline(frame.data, frame.width, frame.height, {exclude: frame.exclude});
    node.skylineCurve = asFractions(skyline.x, skyline.y, frame.width, frame.height);
    setRenderOne(true);
    if (skyline.validColumns < 12) {
        return {
            ok: false,
            reason: frame.exclude
                ? "No skyline found. The video mask may cover it; try with Use Video Mask off"
                : "No skyline found in this frame",
        };
    }
    return {ok: true, skyline};
}

/**
 * The camera as it stands: where it is, its height over the ground, and its pose.
 * Read through the fit tool's node, which already owns the careful version of this.
 */
function cameraNow(terrainNode) {
    const fit = NodeMan.get("fitCameraPoints", false);
    const state = fit?.currentCameraState(Math.round(par.frame));
    if (!state) return null;
    const lla = ECEFToLLAVD_radii(new Vector3(state.position[0], state.position[1], state.position[2]));
    // Height over the ground the app draws. In Above Ground Level mode that is the number in
    // the menu; otherwise it is the difference from the elevation under the camera.
    const fixed = NodeMan.get("fixedCameraPosition", false);
    const manual = NodeMan.get("cameraTrackSwitch", false)?.choice === "fixedCamera";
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
 * Write one answer to the camera, as one undoable step.
 *
 * The write goes through the fit tool's restoreCameraState, which holds the order the camera
 * nodes need: position before the position source, the heading source before the angles.
 */
export function applyMatch(node, index) {
    const match = node.matches[index];
    const fit = NodeMan.get("fitCameraPoints", false);
    if (!match || !fit) return false;
    const before = fit.captureCameraState();
    if (!before) return false;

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
    if (free.fov) {
        after.fov = match.vfovDeg;
        after.choices.fovSwitch = "userFOV";
    }
    if (free.position) {
        // Keep whichever meaning the altitude field has: metres over the ground, or metres
        // over mean sea level.
        const altitude = before.agl
            ? match.heightAboveGround
            : match.height - meanSeaLevelOffset(match.lat, match.lon);
        after.lla = [match.lat, match.lon, altitude];
        after.choices.cameraTrackSwitch = "fixedCamera";
    }
    fit.restoreCameraState(after);
    UndoManager?.add({
        undo: () => { fit.restoreCameraState(before); setRenderOne(true); },
        redo: () => { fit.restoreCameraState(after); setRenderOne(true); },
        description: "Match Skyline",
    });
    node.matchIndex = index;
    node.horizonCurve = match.curve;
    setRenderOne(true);
    return true;
}

/**
 * Run a whole match and apply the best answer.
 *
 * @param {object} node  CNodeMatchSkyline
 * @param {object} run   {signal, progress(text)}
 * @returns {Promise<{ok: true, ...}|{ok: false, reason}>}
 */
export async function matchSkyline(node, {signal, progress}) {
    const terrainNode = NodeMan.get("terrainUI", false)?.terrainNode;
    const store = appTileStore(terrainNode);
    if (!store) return {ok: false, reason: "Match Skyline needs an elevation source (Terrain menu); it is set to Flat"};
    if (NodeMan.get("lookCamera", false)?.freeLook) {
        return {ok: false, reason: "Free Look is on, so the match could not move the camera; switch it off first"};
    }
    const camera = cameraNow(terrainNode);
    if (!camera) return {ok: false, reason: "No look camera"};

    const preview = previewSkyline(node);
    if (!preview.ok) return preview;
    const skyline = preview.skyline;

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
    // thousands of times, a pause costs four or five milliseconds, and the search would wait
    // on its own progress bar.
    let lastPause = 0;
    const report = async (text, fraction) => {
        progress?.(text, fraction);
        const now = performance.now();
        if (now - lastPause < 50) return;
        lastPause = now;
        await new Promise((resolve) => setTimeout(resolve, 0));
    };

    const result = await solveSkyline({
        skyline, plan, radius,
        heightAboveGround: camera.heightAboveGround,
        prior: {azDeg: camera.azDeg, elDeg: camera.elDeg, rollDeg: camera.rollDeg, vfovDeg: camera.vfovDeg},
        free,
        fovRange: node.fovSearch,
        headingHalfDeg: node.headingSearch,
        refractionK: refractionFor(camera.height),
        maxRange: node.maxRange * 1000,
        signal, progress: report,
        // The first grid of a wide search goes to a pool of workers.
        gridRunner: createGridRunner(plan),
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
        cost: m.cost, inliers: m.inliers, rmsPx: m.rmsPx,
        moved: Math.hypot(m.east, m.north),
        positionSpread: m.positionSpread,
        horizonRange: m.horizonRange,
        curve: asFractions(m.horizon.x, m.horizon.y, skyline.width, skyline.height),
        free,
    }));
    applyMatch(node, 0);

    return {
        ok: true,
        matches: node.matches.length,
        seconds: result.stats.milliseconds / 1000,
        placesTried: result.stats.places,
        gridSpacing: result.stats.gridSpacing,
        workers: result.stats.workers,
        timing: result.stats.timing,
        tiles: result.stats.tiles,
        tilesLoaded: store.loads - loadsBefore,
        terrainDetail: plan.detailByZoom(),
        skyline: {columns: skyline.validColumns, coverage: skyline.coverage, ...result.stats.skyline},
        tolerancePx: result.stats.tolerancePx,
    };
}
