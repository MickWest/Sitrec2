// The lens of the look view, as Match Skyline needs it.
//
// The look view draws through one of three projections: the ordinary pinhole camera, the
// Fisheye of Camera > FOV (FisheyeProjection.js), or the Panoramic Camera (PanoramicCamera.js).
// A match must search through the same projection, or the pose it finds draws a different
// picture in the look view than the line it shows over the video. This module reads the
// projection the look view uses now, for the solver (SkylineProjection.js), and writes the
// field of view that a match finds back to the setting that projection takes it from.
//
// The fisheye and the panorama define their framing against the look VIEW, and the skyline is
// measured in the pixels of the VIDEO frame. Like fisheyeStarLens, this takes them to be the
// same framing, which they are whenever the look view is matched to the video.

import {clampFisheyeFov, fisheyeFor, fisheyeStarLens, setFisheyeFov} from "../FisheyeProjection";
import {applyPanoramicState, panoramaFor} from "../PanoramicCamera";
import {fisheyeFocalFromFov, fisheyeFovFromFocal} from "./SkylineProjection.js";

const DEG = Math.PI / 180;
// The Panorama HFOV ° row's range (PanoramicCamera.js).
const PANORAMA_HFOV_MIN = 1, PANORAMA_HFOV_MAX = 360;

/**
 * The look view's projection for a picture `width` x `height` pixels, read once at the start of
 * a search: the answers are found through this lens, and are converted and checked against it
 * (lensFovFromFocal, lensKey), never against the settings as they are later.
 *
 * @returns {{kind: "fisheye"|"panorama", projection: object, focalPx: number, fovDeg: number,
 *            focalLimits: number[], circlePct?: number}|null}
 *          null for the pinhole. `projection` is for makeProjection; `fovDeg` is the value of
 *          the projection's own FOV setting; `focalLimits` [widest, narrowest] are the focal
 *          lengths of the ends of that setting's range, so that the search finds no field of
 *          view that the setting cannot hold.
 */
export function lookViewLens(width, height, index = 1) {
    const panoramic = panoramaFor(index), fisheye = fisheyeFor(index);
    if (!(width > 0 && height > 0)) return null;
    if (panoramic.enabled) {
        // Equal pixels per degree across and down, the full width of the picture for hfov.
        const focalOf = (hfov) => width / (hfov * DEG);
        return {
            kind: "panorama",
            projection: {kind: "equirect", cx: 0, cy: 0},
            focalPx: focalOf(panoramic.hfov),
            fovDeg: panoramic.hfov,
            focalLimits: [focalOf(PANORAMA_HFOV_MAX), focalOf(PANORAMA_HFOV_MIN)],
        };
    }
    if (fisheye.enabled) {
        const lens = fisheyeStarLens([width, height], index);
        if (!lens) return null;
        const curve = {type: lens.type, curveK: lens.curveK};
        const focalOf = (fov) => fisheyeFocalFromFov(curve, fov, fisheye.circlePct, height);
        return {
            kind: "fisheye",
            projection: {
                kind: "radial", lensType: lens.type, curveK: lens.curveK, distortion: lens.distortion,
                cx: lens.principal[0] - width / 2, cy: lens.principal[1] - height / 2,
                roll: fisheye.roll * DEG,
                // Show Image Circle: black past the circle, which is circlePct of the half height.
                maskRadius: fisheye.showCircle ? (fisheye.circlePct / 100) * (height / 2) : 0,
            },
            focalPx: lens.focalPx,
            fovDeg: fisheye.fov,
            // The Fisheye FOV ° row's range for this curve: 10 degrees up to its cap.
            focalLimits: [focalOf(clampFisheyeFov(Infinity, index)), focalOf(clampFisheyeFov(0, index))],
            circlePct: fisheye.circlePct,
        };
    }
    return null;
}

/**
 * What a pose found through `lens` depends on, other than its field of view: a lens with a
 * different key draws the same pose differently. Circle Size % is part of it: for one Fisheye
 * FOV it sets the focal length. Show Image Circle is not: it hides part of the picture, and
 * moves nothing.
 */
export function lensKey(lens) {
    if (!lens) return "pinhole";
    const {maskRadius, ...shape} = lens.projection;
    return `${lens.kind}:${JSON.stringify(shape)}:${lens.circlePct ?? ""}`;
}

/** The value of the FOV setting of `lens` (from lookViewLens) for a focal length, in degrees. */
export function lensFovFromFocal(lens, focalPx, width, height) {
    if (lens?.kind === "panorama") return width / focalPx / DEG;
    if (lens?.kind === "fisheye") {
        const curve = {type: lens.projection.lensType, curveK: lens.projection.curveK};
        return fisheyeFovFromFocal(curve, focalPx, lens.circlePct, height);
    }
    return NaN;
}

/** The FOV setting of a projection now, in degrees. */
export function getLensFov(kind, index = 1) {
    const panoramic = panoramaFor(index), fisheye = fisheyeFor(index);
    return kind === "panorama" ? panoramic.hfov : kind === "fisheye" ? fisheye.fov : NaN;
}

/** Set the FOV setting of a projection, in degrees, as its menu row does. */
export function setLensFov(kind, fovDeg, index = 1) {
    if (!Number.isFinite(fovDeg)) return;
    if (kind === "panorama") {
        panoramaFor(index).hfov = fovDeg;
        applyPanoramicState(index);
    } else if (kind === "fisheye") {
        setFisheyeFov(fovDeg, index);
    }
}

/** What the menu calls the FOV setting of a projection, for the status line. */
export function lensFovName(kind) {
    return kind === "panorama" ? "Panorama HFOV" : kind === "fisheye" ? "Fisheye FOV" : "FOV";
}
