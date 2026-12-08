// Match a skyline from a picture to the terrain: find where the camera stood, which way it
// pointed and its field of view.
//
// THE QUESTION. The picture gives a curve: in each column, the row where sky meets ground. The
// terrain gives, for any place a camera could stand, the elevation angle of the horizon along
// every bearing. A camera pose (a place, a heading, a tilt, a roll and a focal length) turns
// each point of the picture's curve into a bearing and an elevation. The pose is right when
// those land on the terrain's horizon.
//
// THE SCORE. For one pose, each skyline point has a miss: its elevation less the terrain's
// horizon elevation on its bearing, in picture pixels. The score adds a penalty for each miss
// that grows with the miss at first and then levels off, so that a point which is simply wrong
// (a roof, a tree, a mast) costs a fixed amount and no more. That is what lets half the skyline
// be buildings and the other half still decide the answer.
//
// The two directions of a miss are not alike. A picture skyline ABOVE the terrain horizon is
// ordinary: something stands in front of the hills. A picture skyline BELOW it means sky showing
// where the terrain says there is ground, which no object in front can cause. So that side is
// charged more (`belowPenalty`).
//
// THE SEARCH, coarse to fine:
//
//   1. A grid of places over the search area. At each one, every heading and field of view is
//      tried cheaply (scanOrientation) and the few best are scored properly and tidied up.
//   2. The best places are searched again on a finer grid around them, and again, with a
//      tighter tolerance each time.
//   3. Nelder-Mead finishes the best few: an outer search over the place, and for each place
//      it tries an inner search over heading, tilt, roll and focal length. The inner search is
//      cheap because the horizon does not change while the place is fixed.
//   4. Where a finer survey of the ground is offered (spec.fineTerrain: lidar), the answers
//      that compete with the best are fitted again on it, and ranked again. Two valleys of
//      the same shape can score alike on elevation tiles that are good to a few metres; the
//      small crags that only a survey of a metre shows can tell them apart.
//
// THE LENS. The camera is a pinhole unless spec.projection says otherwise: a fisheye curve or a
// panorama, as the look view can draw (SkylineProjection.js). The search is the same for every
// lens; only the way a point of the picture becomes a direction, and back, is the lens's.
//
// Pure module: typed arrays and plain objects, no imports from the app.

import {cameraOnGround, computeHorizon, groundRise, highestPoint} from "./SkylineTerrain.js";
import {createRingSource} from "./SkylineGpuHorizon.js";
import {nelderMead} from "./NelderMead.js";
import {fromCameraPlane, halfSpanDeg, latitudeScale, makeProjection, pictureBorder, planeToRay, rayToPlane, toCameraPlane} from "./SkylineProjection.js";

const DEG = Math.PI / 180;

export const SOLVE_DEFAULTS = {
    /** A miss on the wrong side (terrain above the picture's sky edge) costs this many times more. */
    belowPenalty: 2,
    /**
     * The tolerance of the first grid is this part of the skyline's own relief (how far it
     * rises and falls within one unbroken stretch). It has to be well under the relief: at a
     * tolerance near the relief, a straight line matches as well as the right terrain does.
     */
    reliefTolerance: 0.4,
    /** ...but never more than this part of the picture height. */
    coarseTolerance: 0.03,
    /** Tolerance of the final fit: this many times the precision of the extracted skyline,
     *  or this part of the picture height when that is larger. */
    finePrecision: 1.5,
    fineTolerance: 0.0015,
    /**
     * In the final fit, each point of the skyline gets a tolerance from the range of the
     * ground that makes it: the angle that this many metres of error in the elevation data
     * makes at that range. It is never less than the tolerance above, and never more than
     * `fitRangeCap` times it. 0 gives every point the same tolerance.
     *
     * A camera that moves sideways by d changes the angle to a ridge at range R by about
     * d / R, and an error of e in the height of the ridge changes it by e / R. So for the
     * position a near ridge tells as much as a far one, but its errors are larger in pixels.
     * With one tolerance for every point, a correct match on ridges 1 km away scored no better
     * than a wrong valley: each miss of more than about 4 px counted as a full miss, a 5 px
     * miss and a 30 px miss alike. The cap stops a hill close in front of a wrong place from
     * matching anything.
     *
     * The answers are put in order by a second cost (`rankCost`). In it, a hit on a point with
     * a tolerance larger than tau counts for only tau / tolerance: a point that may be off by
     * four times as much proves a quarter as much. Without that, each answer is judged with
     * its own tolerance, and an answer whose skyline is close to the camera, or seen through a
     * long lens, gets a looser one. On a photo of Scafell Pike from Great Gable, a camera 1 km
     * in front of the ridge missed by 5 px everywhere and still cost less than the right
     * place. The fit itself keeps the plain cost: with the second one the cost of a right
     * answer is never near 0, and the rules that compare costs by ratio (the walk along the
     * line of sight, the lidar check) stop working.
     */
    fitRangeHeight: 4,
    fitRangeCap: 4,
    /**
     * A second term of rankCost: the cost of the answer's pose at a looser tolerance
     * (rankLooseFactor times the fine tolerance, the same for every point), times
     * rankLooseWeight. At the fine tolerance a miss of 3 px and a miss of 20 px each count as a
     * full miss, so a horizon that misses the shape of the skyline can rank level with the true
     * one. A Great Gable photo searched over 60 miles (2026-12-07): a nearly level horizon in
     * Galloway, on half of the skyline and 20 px under its highest peak, ranked 0.713 against
     * 0.715 for the true place, with 48% of the true skyline within 1.5 px (the summits are low
     * in the terrain). At the looser tolerance a near miss (a summit 10 to 15 px low) costs
     * little and a gross miss still costs nearly in full. The margin of the right answer over
     * the nearest wrong one, each pose fitted at its own place (benchExplain.mjs):
     *
     *   factor x weight    Gable vs Galloway   valley vs other valley   Gable vs Hindscarth
     *   no term            -0.004 (wrong)      0.012                    0.397
     *   3 x 1              -0.001 (wrong)      0.179                    0.499
     *   4 x 1               0.018              0.185                    0.463
     *   6 x 1               0.049              0.187                    0.418
     *   8 x 1               0.062              0.184                    0.394
     *   4 x 2               0.041              0.320                    0.554
     *
     * (The last column is an older edit of the Gable skyline: the best of four good poses against
     * a false answer on Hindscarth.) 8 x 1 has the largest margin in the one column that was
     * wrong without the term.
     *
     * The near-ground false answers of rankCost's first term (a camera 1 km in front of the ridge,
     * a 107 degree lens on ground 100 m away) stay far behind at 8. 0 turns the term off.
     */
    rankLooseFactor: 8,
    rankLooseWeight: 1,
    /**
     * With the roll free: how far the roll may be from the present roll, degrees each side.
     * A camera held by hand is seldom level to better than a degree or two, and on a ridge
     * with little relief one degree is several times the tolerance. See scanOrientation.
     */
    rollSearch: 5,
    /** Skyline points used while scanning headings, and in the final fit. */
    scanSamples: 48,
    fineSamples: 200,
    /** Places across the search area on the first grid. */
    gridAcross: 15,
    /** How many of the best places go on to each finer grid, and how many grids. */
    keep: 10,
    refineLevels: 4,
    /** How many candidates get the final Nelder-Mead fit. */
    finalists: 3,
    /** Hypotheses per place that get a proper score, and that get tidied by Nelder-Mead. */
    verify: 40,
    polish: 5,
    /**
     * Ignore terrain nearer to the camera than this, metres. An elevation model has a post
     * every 10 to 30 m, so a "horizon" made by ground a few posts away is the interpolation
     * between them and not a shape that is really there. Left in, it gives the search a way
     * to explain any picture by standing next to a bump.
     */
    minDist: 100,
    /**
     * A finer elevation level is fetched only if it is expected to change the ground by more
     * than this many metres: loosely for the search over the whole area, and to about the
     * accuracy of a survey for the final fit, which looks at one sector only.
     *
     * The fit's value is set by a measurement. Round Cusco the source's zoom 14 is zoom 13
     * drawn larger, and the enlarging alone leaves up to about 3.2 m of ripple at the
     * roughest crests, where real zoom 13 adds 4 to 9 m over zoom 12. At 3 the fit fetched 39
     * tiles of that ripple; at 4 it fetches the real level and not the false one.
     */
    searchHeightAccuracy: 8,
    fitHeightAccuracy: 4,
    /** At most this many tiles are fetched for the search over the whole area. */
    searchMaxTiles: 80,
    /**
     * How much the ridges in front of the horizon count beside the skyline itself. Small: it
     * is there to choose among places that the skyline cannot tell apart, and must never
     * outweigh the skyline. See interiorSupport.
     */
    interiorWeight: 0.15,
    /** A ridge counts as found when an edge of the picture is within this many working rows. */
    interiorReach: 2,
    /**
     * How much it counts against a pose that the ground near the camera would hide the view
     * just below its skyline (obscuredShare: 0 to 1, all of it hidden). The skyline ignores
     * ground nearer than minDist, so a camera just behind the crest or the dome of its own
     * hill sees the same distant skyline as one on the crest, and costs the same; but the crest
     * hides the slopes below the skyline that the picture shows. This term makes the walk along
     * the line of sight and the final fit take the place with the open view, among places that
     * the skyline cannot tell apart, and it is part of rankCost. Small, as interiorWeight is: a
     * view hidden to the skyline costs as much as a tenth of the skyline explained.
     *
     * A photo of Scafell Pike from Great Gable matched 70 m behind the summit of Great Gable:
     * from there the summit rises above the skyline. 25 m on, its top is 3.4 degrees under the
     * skyline, 50 m on 7 degrees, and the skyline costs the same from 25 m to 200 m on.
     */
    obscuredWeight: 0.1,
    /** The ground that counts as near the camera for obscuredShare, metres from it. */
    obscuredFrom: 10,
    obscuredTo: 300,
    /**
     * The depth of the band below the skyline that obscuredShare looks at, as a part of the
     * picture's height (5 degrees for a 34-degree picture). A camera 30 m above level ground
     * has that ground 9 to 14 degrees under a skyline of hills a few kilometres off: it is in
     * the picture, but not in front of the hills.
     */
    obscuredBand: 0.15,
    /**
     * This much of obscuredShare costs nothing: a rough foreground, or a few metres of error in
     * the elevation model, put a little near ground into the band of an ordinary view. Without
     * it the term tilts the fit of every place a little, and moved one test camera 17 m.
     */
    obscuredFree: 0.05,
    /**
     * How much it counts against a pose that the ground near the camera (obscuredFrom to
     * obscuredTo) rises above its skyline: the share of the skyline samples where the top of
     * that ground is higher in the picture than the sample by more than the fine tolerance.
     * There the pose cannot be right, because the picture would show that near ground as its
     * skyline. At 1, each of those samples costs as much as one that the terrain does not
     * explain at all. A ridge near the camera that IS the skyline of the picture is at the
     * sample, not above it, so it costs nothing.
     *
     * obscuredWeight alone did not make this so. 70 m behind Great Gable's summit the photo
     * matched at cost 0.49, against 0.67 on the open side: in some columns its "skyline" was
     * the summit itself, just past minDist, where the tolerance for near ground is loose. The
     * obscured term adds at most 0.095 to that.
     */
    nearAboveWeight: 1,
    /** The walk along the line of sight before the final fit goes this far each way, metres. */
    walkReach: 3000,
    /**
     * The places of the first grid are never further apart than this, metres. An answer
     * shows only from near the place: with skylines 2 to 12 km away, a grid of 290 to 360 m
     * found it and coarser ones did not. So this, and not the radius, sets the number of
     * places in a wide search: about 64,000 for 50 km and 256,000 for 100 km.
     *
     * 350 m is right for hills a few kilometres away. A camera in a narrow valley, with the
     * near ridges about 1 km away, needs a closer grid: there a place 160 m from the camera
     * scored worse than 115 other places in a 10 km search, and at 100 m the search found
     * the camera 74 m from where it was (a Lake District photo, 2026-12-03). The menu's
     * Grid Spacing sets this.
     */
    maxGridSpacing: 350,
    /**
     * The first grid never has more places than this. A spacing that would give more is made
     * wider, and the result says so (stats.gridSpacing). A million places take a few minutes
     * on twelve workers, and their arrays about 50 MB.
     */
    maxGridPlaces: 1000000,
    /**
     * The post spacing, metres, that the terrain of the search area must have, or 0 to let
     * the search choose (the finest level that wideMaxTiles cover, for a wide search). With a
     * value, the circle of the search and searchDetailPad beyond it are covered with the
     * finest zoom level whose posts are this close, up to searchDetailMaxTiles tiles. The
     * menu's Terrain Resolution sets this.
     */
    searchTerrainMetres: 0,
    /** ...this far beyond the edge of the search, metres: the near ridges of a place on the edge. */
    searchDetailPad: 3000,
    /** ...with at most this many tiles. A coarser level is used if it needs more. */
    searchDetailMaxTiles: 2000,
    /** Past this radius the search is "wide": see the terrain of the first grid. Metres. */
    wideRadius: 5000,
    /** A wide search covers this far beyond its edge at the level of the search area, metres. */
    widePad: 25000,
    /** ...with at most this many tiles at that level. */
    wideMaxTiles: 220,
    /** With this many places or more, the first grid goes to the workers, if there are any. */
    poolThreshold: 400,
    /**
     * A wide grid is judged in two passes. The second pass judges the places next to this
     * part of the first pass, taken from its best end.
     */
    secondPassShare: 0.15,
    /**
     * ...but only if the first pass found a place with a cost not above this (half of the
     * skyline explained). If it did not, the second pass judges every place.
     */
    secondPassLead: 0.5,
    /**
     * A first grid with places further apart than this, metres, is COARSE, and is searched in
     * three stages instead of the usual leaders:
     *
     * 1. Every place is judged (no two passes), and twice: at its centre, and in the open view
     *    of its cell, from the highest ground of the cell with the ground of the cell itself left
     *    out (nearer than half the spacing). A cell with no ground cellRise above its centre
     *    keeps the first only.
     * 2. The best recheckCells cells are judged again more closely, on the same terrain: at the
     *    centre, the highest ground and recheckSteps x recheckSteps points across the cell, each
     *    in both ways, in full.
     * 3. Fine ground round the best detailCells of those (heightAccuracy detailHeightAccuracy, so
     *    that a summit is not left at the coarse level), and they are judged again at the same
     *    points. The finer grids go on from there.
     *
     * The reasons, from a photo taken on the summit of Great Gable, searched over 60 miles with a
     * 3,000 ft grid (2026-12-07). The terrain of a search that wide is zoom 10, and it has the
     * summit more than 100 m low: a camera at the true place stands on that low dome and sees the
     * wrong view (heading 281 for 177). Judged at their centres, the true cell ranked 25,085 of
     * 35,125; with the open view as well, 26; after stage 2, 16 (zoom 10 has the far peaks low
     * too, so the true view cannot win on it); after stage 3, first, 13 m from the truth. The two
     * passes had left the true cell out: neighbours 1.8 km apart in mountains tell nothing of each
     * other. The open view alone is wrong for a camera in a valley (a valley photo's true cell
     * went from 189 to 3,491), so stage 1 takes the better of the two.
     */
    coarseSpacing: 350,
    /**
     * All three stages of coarseSpacing for every WIDE search too, whatever its spacing, in
     * place of the two passes and the ten leaders that a wide search otherwise has. Two photos
     * of the Lake District, each wrong without them (2026-12-07, bench):
     *
     * - From a valley, 30 km at 350 m: the true cell was 189th of 23,125 on the first grid, so
     *   the ten leaders never saw it, and the answer was a different valley 14 km away. With the
     *   stages, 36 m from the camera. Stages 1b and 1c did this (the open view alone made the
     *   true cell rank 285th, not better).
     * - From the summit of Great Gable, 6.8 km at 350 m: the first pass judged one place in four,
     *   and the second did not go near the summit, where the centre of each cell is on a slope
     *   that the summit dome hides the view from. The answer was 4.8 km away, and still 6.2 km
     *   away with 1b and 1c on the two passes. With the stages, first, 20 m from the camera: the
     *   open view from the highest ground of the cell ranked the true cell first on the grid.
     *
     * Each stage fixed one of the two, so a wide search takes all of them. It costs time: the
     * first grid judges every place, twice, and 1b judges 300 cells at 11 points. In the app
     * (12 workers, graphics card on), 10 km took 28 s for 5 to 7 s without, and 50 km 98 s for
     * 16 s. Mick chose the right answer over the time (2026-12-07).
     */
    wideCells: true,
    cellSteps: 5,
    cellRise: 10,
    recheckCells: 300,
    recheckSteps: 3,
    recheckHighSteps: 7,
    detailCells: 30,
    detailHeightAccuracy: 1,
    detailMaxTiles: 300,
    /**
     * The check on a finer survey (spec.fineTerrain). The answers with a cost up to this many
     * times the best are fitted again on it: the others do not compete.
     */
    fineCostRatio: 1.5,
    /**
     * Ground further from the camera than this keeps the elevation tiles, metres. One metre
     * of survey matters where the skyline is close: at 8 km a pixel of a normal lens is
     * several metres of ground.
     */
    fineMaxRange: 8000,
    /** The finest and the coarsest zoom level asked of the survey (17 is 0.7 m in England). */
    fineMaxZoom: 17,
    fineMinZoom: 14,
    /**
     * How far the camera may move along its line of sight in the fit on the survey, each way,
     * metres. The survey covers this much round each answer; past it the tiles answer.
     */
    fineWalkReach: 400,
    /** At most this many tiles of the survey in one check (each is about a quarter of a MB). */
    fineMaxTiles: 400,
    /**
     * An answer is fitted again only when the survey gave at least this part of the tiles it
     * needs, of the ground under the camera and of its crests alike. With less, part of its
     * skyline would be judged on the survey and part on the tiles: a score of neither kind.
     */
    fineMinCover: 0.95,
};

// ---------------------------------------------------------------------------------------
// The camera.
//
// A pinhole with square pixels and its axis through the middle of the picture, unless a
// projection (SkylineProjection.js) is given. Directions are in the camera's own level frame:
// [east, north, up]. Heading (az) is clockwise from north, tilt (el) is up from level, roll
// turns the picture about the view axis. This is the same construction as basisFromAzElRoll in
// CameraPointFit.js (tests/SkylineSolve.test.js holds the two together), so a pose solved here
// is the pose the app's camera makes, whatever the lens: the lens maps directions in the
// camera's frame to the picture, and the camera's frame is the same.
// ---------------------------------------------------------------------------------------

/** Focal length in pixels for a vertical field of view over a picture height. */
export const focalFromVFOV = (vfovDeg, height) => (height / 2) / Math.tan(vfovDeg * DEG / 2);
export const vfovFromFocal = (f, height) => 2 * Math.atan(height / (2 * f)) / DEG;

/** {right, down, fwd}: where the picture's +x, +y and the view axis point, in [east, north, up]. */
export function cameraBasis(azDeg, elDeg, rollDeg) {
    const az = azDeg * DEG, el = elDeg * DEG;
    const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(el), ce = Math.cos(el);
    const fwd = [sa * ce, ca * ce, se];
    const right0 = [ca, -sa, 0];
    const down0 = [se * sa, se * ca, -ce];
    if (!rollDeg) return {right: right0, down: down0, fwd};
    const c = Math.cos(rollDeg * DEG), s = Math.sin(rollDeg * DEG);
    return {
        right: [right0[0] * c - down0[0] * s, right0[1] * c - down0[1] * s, right0[2] * c - down0[2] * s],
        down: [right0[0] * s + down0[0] * c, right0[1] * s + down0[1] * c, right0[2] * s + down0[2] * c],
        fwd,
    };
}

/** The focal length of a pose, in pixels: `focalPx` when it has one, else from its pinhole field of view. */
const focalOf = (pose, height) => pose.focalPx ?? focalFromVFOV(pose.vfovDeg, height);

/**
 * Bearing (degrees) and elevation (radians) of the ray through a pixel.
 * @param {object} [projection]  from makeProjection; none for the pinhole. With one, the focal
 *                               length is pose.focalPx when the pose has it.
 */
export function pixelToAzEl(pose, width, height, x, y, out = [0, 0], projection = null) {
    const b = cameraBasis(pose.azDeg, pose.elDeg, pose.rollDeg);
    const f = projection ? focalOf(pose, height) : focalFromVFOV(pose.vfovDeg, height);
    let xc = x - width / 2, yc = y - height / 2, zc = f;
    if (projection) {
        const plane = toCameraPlane(projection, xc, yc), ray = [0, 0, 0];
        planeToRay(projection, f, plane[0], plane[1], ray);
        [xc, yc, zc] = ray;
    }
    const e = xc * b.right[0] + yc * b.down[0] + zc * b.fwd[0];
    const n = xc * b.right[1] + yc * b.down[1] + zc * b.fwd[1];
    const u = xc * b.right[2] + yc * b.down[2] + zc * b.fwd[2];
    out[0] = Math.atan2(e, n) / DEG;
    out[1] = Math.atan2(u, Math.hypot(e, n));
    return out;
}

/**
 * Where the terrain's horizon falls in the picture for a pose: one point per profile sample
 * that is in front of the camera. Used to draw the match, and by tests.
 * @param {object} [projection]  from makeProjection; none for the pinhole
 * @returns {{x: number[], y: number[]}} in picture pixels; points off the picture are kept
 */
export function projectHorizon(profile, pose, width, height, projection = null) {
    const b = cameraBasis(pose.azDeg, pose.elDeg, pose.rollDeg);
    const f = projection ? focalOf(pose, height) : focalFromVFOV(pose.vfovDeg, height);
    const xs = [], ys = [];
    const plane = [0, 0], at = [0, 0];
    let lastX = NaN;
    for (let k = 0; k < profile.count; k++) {
        const az = (profile.azStartDeg + k * profile.azStepDeg) * DEG;
        const el = profile.el[k];
        if (el !== el) continue;
        const ce = Math.cos(el);
        const d = [Math.sin(az) * ce, Math.cos(az) * ce, Math.sin(el)];
        const z = d[0] * b.fwd[0] + d[1] * b.fwd[1] + d[2] * b.fwd[2];
        const r = d[0] * b.right[0] + d[1] * b.right[1] + d[2] * b.right[2];
        const dn = d[0] * b.down[0] + d[1] * b.down[1] + d[2] * b.down[2];
        let x, y;
        if (projection) {
            // A direction the lens does not image is a gap in the line.
            if (!rayToPlane(projection, f, r, dn, z, plane)) { lastX = NaN; xs.push(NaN); ys.push(NaN); continue; }
            fromCameraPlane(projection, plane[0], plane[1], at);
            x = at[0] + width / 2;
            y = at[1] + height / 2;
            // A panorama wider than the picture is cut at the back of the camera: the line
            // jumps from one side of the picture to the other there.
            if (Math.abs(x - lastX) > width / 2) { xs.push(NaN); ys.push(NaN); }
            lastX = x;
        } else {
            if (z <= 0.05) continue;
            x = r / z * f + width / 2;
            y = dn / z * f + height / 2;
        }
        // Break the line where it leaves the picture by a wide margin, or wraps behind.
        if (x < -width || x > 2 * width) { xs.push(NaN); ys.push(NaN); continue; }
        xs.push(x); ys.push(y);
    }
    return {x: xs, y: ys};
}

// ---------------------------------------------------------------------------------------
// Skyline samples.
// ---------------------------------------------------------------------------------------

/**
 * Pick up to `count` points of an extracted skyline, evenly along the picture, as offsets
 * from the picture centre. `link[i]` is 1 when sample i and sample i + 1 are neighbours on
 * one unbroken stretch of skyline, with no jump between them: only such pairs say anything
 * about the SHAPE of the skyline.
 *
 * With a projection (makeProjection), each sample also has its offset on the camera plane
 * (`u`, `v`: from the optical axis, with the image rotation taken out), and the samples carry
 * the projection (`proj`) to every function that judges them. Without one, `proj` is null.
 */
export function pickSamples(skyline, count, projection = null) {
    const valid = [];
    for (let i = 0; i < skyline.x.length; i++) {
        if (skyline.y[i] === skyline.y[i] && skyline.weight[i] > 0) valid.push(i);
    }
    const n = Math.min(count, valid.length);
    const xc = new Float64Array(n), yc = new Float64Array(n), w = new Float64Array(n);
    const link = new Uint8Array(n), column = new Int32Array(n);
    const columnStep = skyline.x.length > 1 ? skyline.x[1] - skyline.x[0] : 1;
    for (let k = 0; k < n; k++) {
        const i = valid[Math.min(valid.length - 1, Math.floor((k + 0.5) * valid.length / n))];
        column[k] = i;
        xc[k] = skyline.x[i] - skyline.width / 2;
        yc[k] = skyline.y[i] - skyline.height / 2;
        w[k] = skyline.weight[i];
    }
    // A pair is linked when every column between the two has a skyline and none of them
    // steps by more than a roof edge would.
    const jump = Math.max(3 * columnStep, 0.02 * skyline.height);
    for (let k = 0; k + 1 < n; k++) {
        let ok = true;
        for (let i = column[k]; i < column[k + 1] && ok; i++) {
            const a = skyline.y[i], b = skyline.y[i + 1];
            if (!(a === a) || !(b === b) || Math.abs(b - a) > jump) ok = false;
        }
        link[k] = ok ? 1 : 0;
    }

    // RUNS: the unbroken stretches, as [first, last + 1) pairs of sample indices. Each has a
    // relief: the spread of its heights about their mean. A stretch of three samples or fewer
    // says nothing about shape and is not a run.
    const runs = [];
    for (let k = 0; k < n;) {
        let end = k + 1;
        while (end < n && link[end - 1]) end++;
        if (end - k >= 4) {
            let mean = 0;
            for (let i = k; i < end; i++) mean += yc[i];
            mean /= end - k;
            let ss = 0;
            for (let i = k; i < end; i++) ss += (yc[i] - mean) * (yc[i] - mean);
            runs.push({start: k, end, relief: Math.sqrt(ss / (end - k))});
        }
        k = end;
    }
    // The relief and the slope that are typical of the skyline, each as the middle value over
    // the samples (so that the longest stretch decides, and one steep roof does not).
    const weightedMiddle = (pairs) => {
        pairs.sort((a, b) => a[0] - b[0]);
        let total = 0;
        for (const p of pairs) total += p[1];
        let seen = 0;
        for (const p of pairs) { seen += p[1]; if (seen >= total / 2) return p[0]; }
        return pairs.length ? pairs[pairs.length - 1][0] : 0;
    };
    const relief = weightedMiddle(runs.map((r) => [r.relief, r.end - r.start]));
    const slopes = [];
    for (let k = 0; k + 1 < n; k++) {
        if (link[k] && xc[k + 1] > xc[k]) slopes.push([Math.abs((yc[k + 1] - yc[k]) / (xc[k + 1] - xc[k])), 1]);
    }
    const slope = weightedMiddle(slopes);
    const S = {n, xc, yc, w, link, runs, relief, slope, width: skyline.width, height: skyline.height, proj: projection};
    if (projection) {
        S.u = new Float64Array(n);
        S.v = new Float64Array(n);
        const plane = [0, 0];
        for (let k = 0; k < n; k++) {
            toCameraPlane(projection, xc[k], yc[k], plane);
            S.u[k] = plane[0];
            S.v[k] = plane[1];
        }
    }
    return S;
}

// The directions of the samples for one focal length, through a projection: they depend on
// nothing else, so each set is made once. Kept apart from the samples, which go to the workers.
const raysBySamples = new WeakMap();
const RAY_SETS_KEPT = 64;

/**
 * Where each sample points, in the camera frame [right, down, fwd], for a lens of focal length
 * f, and how many pixels it moves for each radian it rises (`scale`: 0 where the lens does not
 * image the sample). Only for samples with a projection.
 * @returns {{x: Float64Array, y: Float64Array, z: Float64Array, scale: Float64Array}}
 */
export function sampleRays(S, f) {
    let sets = raysBySamples.get(S);
    if (!sets) raysBySamples.set(S, sets = new Map());
    let rays = sets.get(f);
    if (rays) return rays;
    // The focal lengths that come again are the candidates of the scan and a locked lens;
    // a free lens in Nelder-Mead gives a new one each time.
    if (sets.size >= RAY_SETS_KEPT) sets.clear();
    const n = S.n, p = S.proj, ray = [0, 0, 0];
    rays = {x: new Float64Array(n), y: new Float64Array(n), z: new Float64Array(n), scale: new Float64Array(n)};
    for (let i = 0; i < n; i++) {
        const ok = planeToRay(p, f, S.u[i], S.v[i], ray);
        rays.x[i] = ray[0]; rays.y[i] = ray[1]; rays.z[i] = ray[2];
        rays.scale[i] = ok ? latitudeScale(p, f, ray[0], ray[1], ray[2]) : 0;
    }
    sets.set(f, rays);
    return rays;
}

// ---------------------------------------------------------------------------------------
// The score of one pose against one horizon profile.
// ---------------------------------------------------------------------------------------

const scratchStats = {cost: 0, inliers: 0, rms: 0};

/**
 * @param {object} S        samples from pickSamples
 * @param {object} P        horizon profile from computeHorizon
 * @param {number} f        focal length, pixels
 * @param {number} tau      tolerance, pixels: a miss of this size costs about 0.4 of a full miss
 * @param {number} below    belowPenalty
 * @param {object} [stats]  filled with {cost, inliers, rms} when given; inliers is the weighted
 *                          part of the skyline within 2 x its tolerance, and rms is their
 *                          spread in pixels
 * @param {object} [range]  {metres, maxPx, credit}: the tolerance of each point is the angle that
 *                          this many metres of height makes at the range of its horizon point, in
 *                          pixels, from tau to maxPx. Needs P.dist. Without it, every point has tau.
 *                          With credit, a hit on a point counts for only tau / its tolerance
 *                          (see rankCost in SOLVE_DEFAULTS).
 * @returns {number} cost: 0 is a perfect match, 1 is "explains nothing"
 */
export function scorePose(S, P, azDeg, elDeg, rollDeg, f, tau, below, stats = null, range = null) {
    const az = azDeg * DEG, el = elDeg * DEG;
    const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(el), ce = Math.cos(el);
    const cr = Math.cos(rollDeg * DEG), sr = Math.sin(rollDeg * DEG);
    // right = right0 * cr - down0 * sr, down = right0 * sr + down0 * cr, with
    // right0 = [ca, -sa, 0] and down0 = [se * sa, se * ca, -ce].
    const rE = ca * cr - se * sa * sr, rN = -sa * cr - se * ca * sr, rU = ce * sr;
    const dE = ca * sr + se * sa * cr, dN = -sa * sr + se * ca * cr, dU = -ce * cr;
    const fE = sa * ce, fN = ca * ce, fU = se;

    const count = P.count, start = P.azStartDeg, invStep = 1 / P.azStepDeg, pel = P.el;
    const wraps = Math.abs(count * P.azStepDeg - 360) < 1e-6;
    const inv2 = 0.5 / (tau * tau);
    const dist = P.dist;
    const rangeMetres = range && range.metres > 0 && dist ? range.metres : 0;
    const maxPx = rangeMetres ? Math.max(tau, range.maxPx) : tau;
    const credited = rangeMetres > 0 && !!range.credit;
    // Through a lens other than the pinhole: the direction of each sample, and its pixels per
    // radian, from the projection.
    const rays = S.proj ? sampleRays(S, f) : null;
    let cost = 0, wsum = 0, inW = 0, inSS = 0;
    for (let i = 0; i < S.n; i++) {
        const w = S.w[i];
        let xc, yc, zc;
        if (rays) {
            // A point the lens cannot image with this focal length explains nothing.
            if (!(rays.scale[i] > 0)) { cost += w; wsum += w; continue; }
            xc = rays.x[i]; yc = rays.y[i]; zc = rays.z[i];
        } else {
            xc = S.xc[i]; yc = S.yc[i]; zc = f;
        }
        const e = xc * rE + yc * dE + zc * fE;
        const n = xc * rN + yc * dN + zc * fN;
        const u = xc * rU + yc * dU + zc * fU;
        const hor = Math.sqrt(e * e + n * n);
        let idx = (Math.atan2(e, n) / DEG - start) * invStep;
        let horizon, nearest;
        if (wraps) {
            idx %= count;
            if (idx < 0) idx += count;
            const i0 = idx | 0, i1 = i0 + 1 === count ? 0 : i0 + 1;
            horizon = pel[i0] + (pel[i1] - pel[i0]) * (idx - i0);
            nearest = idx - i0 < 0.5 ? i0 : i1;
        } else {
            // A profile of part of the circle starts wherever the caller chose.
            if (idx < 0) idx += 360 * invStep; else if (idx > count - 1) idx -= 360 * invStep;
            if (idx < 0 || idx > count - 1) { cost += w * below; wsum += w; continue; }
            const i0 = Math.min(count - 2, idx | 0);
            horizon = pel[i0] + (pel[i0 + 1] - pel[i0]) * (idx - i0);
            nearest = idx - i0 < 0.5 ? i0 : i0 + 1;
        }
        // Pixels per radian of elevation at this place in the picture.
        let scale;
        if (rays) {
            scale = rays.scale[i];
        } else {
            const xf = xc * xc + f * f;
            scale = (xf + yc * yc) / Math.sqrt(xf);
        }
        const miss = (Math.atan2(u, hor) - horizon) * scale;
        if (!(miss === miss)) { cost += w * below; wsum += w; continue; }
        let tol = tau, inv = inv2, credit = 1;
        if (rangeMetres && dist[nearest] > 0) {
            // The angle of the height error at the range of this horizon point, in pixels.
            tol = Math.min(maxPx, Math.max(tau, scale * rangeMetres / dist[nearest]));
            inv = 0.5 / (tol * tol);
            if (credited) credit = tau / tol;
        }
        const rho = 1 - credit * Math.exp(-miss * miss * inv);
        cost += w * (miss < 0 ? below * rho : rho);
        wsum += w;
        if (stats && Math.abs(miss) < 2 * tol) { inW += w; inSS += w * miss * miss; }
    }
    const value = wsum > 0 ? cost / wsum : Infinity;
    if (stats) {
        stats.cost = value;
        stats.inliers = wsum > 0 ? inW / wsum : 0;
        stats.rms = inW > 0 ? Math.sqrt(inSS / inW) : Infinity;
    }
    return value;
}

// ---------------------------------------------------------------------------------------
// Ridges in front of the horizon.
//
// A far skyline fixes the heading and the lens, and says little about where along the view
// the camera stands: walk forward and widen the lens a little, and the skyline is the same.
// A ridge that stands IN FRONT of the horizon does not behave that way. It is nearer, so it
// slides against the skyline as the camera moves. If the picture shows such ridges, they say
// where along the view the camera is.
//
// The terrain side comes from the ray march (computeHorizon with `crests`). The picture side is
// the edge map of the extraction, below the skyline. A pose is supported when the crests it
// predicts fall on edges of the picture.
//
// It is a weak witness and is weighted as one. A street photograph has edges everywhere below
// the skyline, none of them terrain, and the elevation model is least accurate for the nearest
// ground. So the support is measured against what a random row would score, and it is added to
// the skyline cost with a small weight.
// ---------------------------------------------------------------------------------------

/** What a row chosen at random below the skyline scores: the level that means "no support". */
function interiorBaseline(skyline, reach) {
    const work = skyline.work;
    const edge = work.edge, W = work.width, H = work.height;
    let sum = 0, n = 0;
    for (let i = 0; i < W; i += 3) {
        for (let row = Math.ceil(work.boundary[i]) + 4; row < H - 1; row += 3) {
            let best = 0;
            for (let d = -reach; d <= reach; d++) {
                const r = row + d;
                if (r < 1 || r >= H) continue;
                const v = edge[r * W + i] * (1 - Math.abs(d) / (reach + 1));
                if (v > best) best = v;
            }
            sum += best; n++;
        }
    }
    return n ? sum / n : 0;
}

/**
 * How well the picture's edges below the skyline agree with the inner crests of a profile,
 * seen through a pose: positive when the crests fall on edges more than chance would have
 * them, zero when there is nothing to judge by.
 *
 * @param {object} P        a profile from computeHorizon with crests
 * @param {number} baseline from interiorBaseline
 * @param {object} [projection]  from makeProjection; none for the pinhole
 */
export function interiorSupport(skyline, P, azDeg, elDeg, rollDeg, f, baseline, reach, projection = null) {
    const work = skyline.work, crests = P.crests;
    if (!work?.edge || !crests || crests.n < 8) return 0;
    const edge = work.edge, W = work.width, H = work.height;
    const xScale = skyline.width / W, yScale = skyline.height / H;
    const b = cameraBasis(azDeg, elDeg, rollDeg);
    const plane = [0, 0], at = [0, 0];
    let sum = 0, n = 0;
    for (let j = 0; j < crests.n; j++) {
        const az = (P.azStartDeg + crests.ray[j] * P.azStepDeg) * DEG;
        const t = crests.tan[j], c = 1 / Math.sqrt(1 + t * t);
        const dE = Math.sin(az) * c, dN = Math.cos(az) * c, dU = t * c;
        const z = dE * b.fwd[0] + dN * b.fwd[1] + dU * b.fwd[2];
        const right = dE * b.right[0] + dN * b.right[1] + dU * b.right[2];
        const down = dE * b.down[0] + dN * b.down[1] + dU * b.down[2];
        let x, y;
        if (projection) {
            if (!rayToPlane(projection, f, right, down, z, plane)) continue;
            fromCameraPlane(projection, plane[0], plane[1], at);
            x = at[0] + skyline.width / 2;
            y = at[1] + skyline.height / 2;
        } else {
            if (z <= 0.05) continue;
            x = right / z * f + skyline.width / 2;
            y = down / z * f + skyline.height / 2;
        }
        const i = Math.floor(x / xScale), row = Math.round(y / yScale);
        if (i < 0 || i >= W || row >= H - 1) continue;
        // Only below the picture's own skyline: a crest above it is in the sky of the picture.
        if (!(row > work.boundary[i] + 3)) continue;
        let best = 0;
        for (let d = -reach; d <= reach; d++) {
            const r = row + d;
            if (r < 1 || r >= H) continue;
            const v = edge[r * W + i] * (1 - Math.abs(d) / (reach + 1));
            if (v > best) best = v;
        }
        sum += best; n++;
    }
    // A handful of crests in view is not evidence either way.
    return n >= 8 ? sum / n - baseline : 0;
}

/**
 * How much of the view just below its skyline the ground near the camera hides, seen through
 * a pose. For each skyline sample, the band of its column from the sample down by `band` of
 * the picture's height (or to the bottom of the picture, if that is nearer): the part of the
 * band that lies below the top of the near ground. 0 when the near ground stays below every
 * band, 1 when it covers every band (or rises above the skyline). Weighted as the samples are.
 *
 * Only the band just below the skyline counts, not the whole picture below it: a picture
 * often shows the ground in front of the camera at its bottom, and that ground is real. What
 * the picture cannot show, if it shows the far skyline as it does, is near ground that rises
 * to just under that skyline.
 *
 * @param {object} S     samples from pickSamples
 * @param {object} near  a profile from computeHorizon of the near ground only (obscuredFrom to
 *                       obscuredTo), over bearings that cover the samples
 * @param {number} band  the depth of the band, as a part of the picture's height
 * @param {object} [projection]  from makeProjection; none for the pinhole
 * @param {object} [out]  when given, `out.above` is set to the share of the samples (weighted
 *                        as they are) where the top of the near ground is higher in the picture
 *                        than the sample by more than `out.abovePx` pixels
 * @returns {number} 0 to 1
 */
export function obscuredShare(S, near, azDeg, elDeg, rollDeg, f, height, band, projection = null, out = null) {
    const b = cameraBasis(azDeg, elDeg, rollDeg);
    const rays = S.proj ? sampleRays(S, f) : null;
    const count = near.count, start = near.azStartDeg, invStep = 1 / near.azStepDeg, nel = near.el;
    const wraps = Math.abs(count * near.azStepDeg - 360) < 1e-6;
    const plane = [0, 0], at = [0, 0];
    const abovePx = out ? out.abovePx : 0;
    let sum = 0, wsum = 0, above = 0;
    for (let i = 0; i < S.n; i++) {
        const w = S.w[i], y = S.yc[i] + height / 2;
        if (!(w > 0) || !(y < height)) continue;
        let xc, yc, zc;
        if (rays) {
            if (!(rays.scale[i] > 0)) continue;
            xc = rays.x[i]; yc = rays.y[i]; zc = rays.z[i];
        } else {
            xc = S.xc[i]; yc = S.yc[i]; zc = f;
        }
        const e = xc * b.right[0] + yc * b.down[0] + zc * b.fwd[0];
        const n = xc * b.right[1] + yc * b.down[1] + zc * b.fwd[1];
        const az = Math.atan2(e, n);
        let idx = (az / DEG - start) * invStep;
        if (wraps) {
            idx %= count;
            if (idx < 0) idx += count;
        } else {
            if (idx < 0) idx += 360 * invStep; else if (idx > count - 1) idx -= 360 * invStep;
            if (idx < 0 || idx > count - 1) continue;
        }
        let k = Math.round(idx);
        if (k === count) k = wraps ? 0 : count - 1;
        const el = nel[k];
        wsum += w;
        // No ground near the camera on this bearing (a ray that finds none is -90 degrees).
        if (!(el > -1.5)) continue;
        // The top of the near ground, in the picture.
        const ce = Math.cos(el);
        const d0 = Math.sin(az) * ce, d1 = Math.cos(az) * ce, d2 = Math.sin(el);
        const z = d0 * b.fwd[0] + d1 * b.fwd[1] + d2 * b.fwd[2];
        const down = d0 * b.down[0] + d1 * b.down[1] + d2 * b.down[2];
        let top;
        if (projection) {
            const right = d0 * b.right[0] + d1 * b.right[1] + d2 * b.right[2];
            if (!rayToPlane(projection, f, right, down, z, plane)) continue;
            fromCameraPlane(projection, plane[0], plane[1], at);
            top = at[1] + height / 2;
        } else {
            if (z <= 0.05) continue;
            top = down / z * f + height / 2;
        }
        const depth = Math.min(height - y, band * height);
        sum += w * Math.min(1, Math.max(0, (y + depth - top) / depth));
        if (out && top < y - abovePx) above += w;
    }
    if (out) out.above = wsum > 0 ? above / wsum : 0;
    return wsum > 0 ? sum / wsum : 0;
}

// ---------------------------------------------------------------------------------------
// Every heading and field of view at one place, cheaply.
// ---------------------------------------------------------------------------------------

/**
 * The focal lengths to try, in pixels, between two fields of view. The spacing is in ratio,
 * and close enough that the true focal length is never further from a candidate than moves
 * the edge of the picture sideways by about half of `slidePx`.
 */
export function focalCandidates(vfovMinDeg, vfovMaxDeg, width, height, slidePx) {
    const fLo = focalFromVFOV(Math.max(vfovMinDeg, vfovMaxDeg), height);
    const fHi = focalFromVFOV(Math.min(vfovMinDeg, vfovMaxDeg), height);
    return focalsBetween(fLo, fHi, width, slidePx);
}

/** The same, between two focal lengths in pixels: for a lens whose field is not a pinhole's. */
export function focalsBetween(fLo, fHi, width, slidePx) {
    if (fHi / fLo < 1.002) return [Math.sqrt(fLo * fHi)];
    const ratio = 1 + Math.max(0.01, slidePx / (width / 2));
    const steps = Math.max(1, Math.ceil(Math.log(fHi / fLo) / Math.log(ratio)));
    return Array.from({length: steps + 1}, (_, k) => fLo * (fHi / fLo) ** (k / steps));
}

/**
 * Where each skyline sample points for a camera of one focal length and one tilt, heading
 * north: its bearing as a whole number of ring steps and the fraction left over, and its
 * elevation in radians. These depend only on the picture, so one set of tables serves every
 * place of the search. They are built when first asked for.
 */
function createScanTables(S, focals, rollDeg, ringStep, n) {
    const cr = Math.cos(rollDeg * DEG), sr = Math.sin(rollDeg * DEG);
    const N = S.n;
    const cache = new Map();
    return (focalIndex, tiltDeg) => {
        const key = focalIndex * 512 + (tiltDeg + 128);
        let table = cache.get(key);
        if (table) return table;
        const f = focals[focalIndex];
        const st = Math.sin(tiltDeg * DEG), ct = Math.cos(tiltDeg * DEG);
        table = {
            whole: new Int32Array(N), part: new Float32Array(N), elevation: new Float32Array(N),
            // How much the elevation of each sample changes for each radian more of roll. A
            // little more roll moves a sample up or down in proportion to how far it is to the
            // side of the picture: this is what lets the scan solve the roll (see runFit).
            lean: new Float32Array(N), leanStats: null,
        };
        // Through a lens other than the pinhole, each sample's direction in the camera frame
        // takes the place of (picture offset, f). A roll turns it about the view axis, as it
        // turns a pinhole's picture, so the rest is the same.
        const rays = S.proj ? sampleRays(S, f) : null;
        for (let i = 0; i < N; i++) {
            // The picture offsets with the roll taken out, then the ray in [east, north, up].
            const sx = rays ? rays.x[i] : S.xc[i], sy = rays ? rays.y[i] : S.yc[i], sz = rays ? rays.z[i] : f;
            const x = sx * cr + sy * sr, y = -sx * sr + sy * cr;
            const e = x, north = sz * ct + y * st, u = sz * st - y * ct;
            const steps = Math.atan2(e, north) / DEG / ringStep + n;
            table.whole[i] = Math.floor(steps);
            table.part[i] = steps - table.whole[i];
            const flat = Math.hypot(e, north);
            table.elevation[i] = Math.atan2(u, flat);
            // d(elevation)/d(roll), from dx = y, dy = -x for a small turn of the picture.
            const dFlat = (e * y + north * (-x * st)) / flat;
            table.lean[i] = (flat * (x * ct) - u * dFlat) / (flat * flat + u * u);
        }
        cache.set(key, table);
        return table;
    };
}

const MIN_TILT = -45, MAX_TILT = 60;

/**
 * Try every heading for every focal length at one place and return the most promising.
 *
 * WHAT IS COMPARED. Each unbroken stretch of skyline (a "run") is compared with the terrain's
 * horizon over the bearings it covers. The tilt of the camera is not known, and it matters in
 * two ways. It moves the whole curve up or down, and it changes how much a level ridge BOWS in
 * the picture: a ridge at a constant elevation h is at the row f * tan(h) / cos(a) for a level
 * camera, where a is the bearing from the heading, so it sags toward the edges, and the sag
 * depends on the tilt. At a tolerance of a pixel or two that sag is many times the tolerance.
 *
 * So a run is compared twice. The first pass assumes a level camera; the mean difference
 * between the terrain and the run is then the tilt that would put the run on the horizon. The
 * second pass uses the table for that tilt, and what is left after its own mean is taken out is
 * the true error in SHAPE. A run that is a roof simply fails to match and adds nothing; it
 * cannot spoil the runs that are terrain.
 *
 * TWO TOLERANCES. `tauPx` is how far a point may miss UP OR DOWN and still count. `slidePx` is
 * how far the curve may be slid SIDEWAYS before a typical point misses by that much, which on
 * a gentle skyline is many times further. The heading is stepped by the second one, and that
 * is why a tight tolerance does not make the scan slow.
 *
 * @param {object} S          samples from pickSamples
 * @param {Float32Array} ring the horizon elevation (radians) at `ringStep` degrees all round,
 *                            written three times over so that no index has to wrap
 * @param {number} n          entries in one turn of the ring
 * @param {number} ringStep   degrees
 * THE ROLL. A camera that is not level turns the whole picture, so a run of skyline leans: one
 * end is too high and the other too low, by an amount in proportion to the distance across the
 * picture. On a ridge with little relief, one degree of roll is several times the tolerance,
 * and with the roll left out the right place scores as badly as a wrong one. So when the roll
 * is free (`rollHalf` > 0) each run is fitted with a lean as well as a mean: the roll is the
 * slope of (terrain - run) against the table's `lean`, by least squares, and is kept within
 * `rollHalf` of the roll that the tables were made for. It costs two more sums for each run.
 *
 * @param {object} o          {focals, tables, tauPx, slidePx, headingCentre, headingHalf, verify,
 *                            rollHalf}; rollHalf in RADIANS, 0 for a roll that is known
 * @returns {{azDeg, elDeg, rollOffsetDeg, f, score}[]} best first; at most o.verify of them.
 *          rollOffsetDeg is from the roll of the tables (0 when the roll is known).
 */
function scanOrientation(S, ring, n, ringStep, o) {
    const {focals, tables, tauPx, slidePx, headingCentre, headingHalf} = o;
    const rollHalf = o.rollHalf ?? 0;
    const N = S.n;
    const diff = new Float64Array(N);
    // Only a run with more relief than the tolerance can tell one horizon from another.
    const runs = S.runs.filter((r) => r.relief > tauPx);
    const found = [];
    if (!runs.length) return found;

    /** Mean of (terrain - run) over a run for a table; the differences are left in `diff`. */
    const compare = (table, a, first, last) => {
        const whole = table.whole, part = table.part, elevation = table.elevation;
        let mean = 0;
        for (let i = first; i < last; i++) {
            const k = a + whole[i];
            const d = ring[k] + (ring[k + 1] - ring[k]) * part[i] - elevation[i];
            diff[i] = d;
            mean += d;
        }
        return mean / (last - first);
    };

    /** For each run of a table: the mean of `lean`, and the sum of squares about that mean. */
    const leanStats = (table) => {
        if (table.leanStats) return table.leanStats;
        const stats = new Float64Array(2 * S.runs.length);
        for (let r = 0; r < S.runs.length; r++) {
            const first = S.runs[r].start, last = S.runs[r].end;
            let mean = 0, ss = 0;
            for (let i = first; i < last; i++) mean += table.lean[i];
            mean /= last - first;
            for (let i = first; i < last; i++) ss += (table.lean[i] - mean) * (table.lean[i] - mean);
            stats[2 * r] = mean; stats[2 * r + 1] = ss;
        }
        return (table.leanStats = stats);
    };
    /** Where each of `runs` is in S.runs, which is how leanStats is laid out. */
    const slot = runs.map((run) => S.runs.indexOf(run));
    /**
     * The roll that takes the lean out of run r of `runs`, in radians from the roll of the
     * table, after compare() left the differences of that run in `diff`. More roll lowers
     * (terrain - run) by roll x lean, so the roll that puts the run on the terrain is the
     * slope of the differences against the lean (least squares).
     */
    const rollOf = (table, r, mean) => {
        const stats = leanStats(table);
        const leanMean = stats[2 * slot[r]], ss = stats[2 * slot[r] + 1];
        if (!(ss > 1e-9)) return 0;
        const lean = table.lean;
        let sum = 0;
        for (let i = runs[r].start; i < runs[r].end; i++) sum += (diff[i] - mean) * (lean[i] - leanMean);
        const roll = sum / ss;
        return roll > rollHalf ? rollHalf : roll < -rollHalf ? -rollHalf : roll;
    };

    for (let fi = 0; fi < focals.length; fi++) {
        const f = focals[fi];
        const stride = Math.max(1, Math.floor(Math.atan(slidePx / f) / DEG / ringStep));
        const level = tables(fi, 0);
        const tolerance = Math.atan(tauPx / f);
        const invTol2 = 1 / (tolerance * tolerance);
        // How much a level ridge bows across this lens, for each radian of tilt. Through a
        // long lens it does not bow enough to matter, and the second comparison is skipped.
        // (Through a fisheye or a panorama it always bows: the tilted table is always used.)
        const bowPerRadian = S.proj ? Infinity : 1 / Math.cos(Math.atan(S.width / (2 * f))) - 1;

        let a0 = 0, a1 = n;
        if (headingHalf < 180) {
            a0 = Math.floor((headingCentre - headingHalf) / ringStep);
            a1 = Math.ceil((headingCentre + headingHalf) / ringStep) + 1;
        }
        let bestA = -1, bestScore = 0, secondA = -1, secondScore = 0;
        for (let step = a0; step < a1; step += stride) {
            const a = ((step % n) + n) % n;
            let score = 0;
            for (let r = 0; r < runs.length; r++) {
                const first = runs[r].start, last = runs[r].end;
                let mean = compare(level, a, first, last);
                const tilt = Math.round(mean / DEG);
                if (tilt < MIN_TILT || tilt > MAX_TILT) continue;
                let table = level;
                if (tilt !== 0 && Math.abs(mean) * bowPerRadian > 0.5 * tolerance) {
                    table = tables(fi, tilt);
                    mean = compare(table, a, first, last);
                }
                if (rollHalf > 0) {
                    // With the lean taken out as well as the mean.
                    const roll = rollOf(table, r, mean);
                    const lean = table.lean, leanMean = leanStats(table)[2 * slot[r]];
                    for (let i = first; i < last; i++) {
                        const miss = diff[i] - mean - roll * (lean[i] - leanMean);
                        const q = miss * miss * invTol2;
                        if (q < 1) score += S.w[i] * (1 - q);
                    }
                    continue;
                }
                for (let i = first; i < last; i++) {
                    const q = (diff[i] - mean) * (diff[i] - mean) * invTol2;
                    if (q < 1) score += S.w[i] * (1 - q);
                }
            }
            if (score > bestScore) {
                // Keep the runner-up only if it is a different heading, not the next step.
                if (bestA >= 0 && Math.abs(a - bestA) > 4 * stride) { secondA = bestA; secondScore = bestScore; }
                bestA = a; bestScore = score;
            } else if (score > secondScore && Math.abs(a - bestA) > 4 * stride) {
                secondA = a; secondScore = score;
            }
        }
        if (bestA >= 0) found.push({a: bestA, fi, score: bestScore});
        if (secondA >= 0) found.push({a: secondA, fi, score: secondScore});
    }

    found.sort((p, q) => q.score - p.score);
    const out = [];
    const proposal = new Float64Array(N);
    for (const h of found.slice(0, o.verify)) {
        // The tilt of the whole camera. Every sample proposes the tilt that would put it on
        // the horizon. Samples on the terrain agree; samples on roofs each propose something
        // else. Take the value the most samples agree on, then do it once more with the table
        // for that tilt, because the first proposals assumed a level camera.
        const f = focals[h.fi];
        const tolerance = Math.atan(tauPx / f);
        let tilt = 0, elevation = 0, roll = 0;
        for (let pass = 0; pass < 2; pass++) {
            const table = tables(h.fi, tilt);
            // The roll first, when it is free. Each run proposes the roll that takes out its
            // own lean; a run on a roof proposes something else. The proposal that the most
            // samples then agree on the tilt for is taken, with "no roll" among the proposals.
            const rolls = [0];
            if (rollHalf > 0) {
                for (let r = 0; r < runs.length; r++) {
                    const mean = compare(table, h.a, runs[r].start, runs[r].end);
                    rolls.push(rollOf(table, r, mean));
                }
            }
            let best = 0, bestVotes = -1;
            for (const candidate of rolls) {
                for (let i = 0; i < N; i++) {
                    const k = h.a + table.whole[i];
                    proposal[i] = ring[k] + (ring[k + 1] - ring[k]) * table.part[i] - table.elevation[i]
                        - candidate * table.lean[i];
                }
                for (let i = 0; i < N; i++) {
                    let votes = 0;
                    for (let j = 0; j < N; j++) {
                        const q = (proposal[j] - proposal[i]) / tolerance;
                        if (q > -1 && q < 1) votes += S.w[j] * (1 - q * q);
                    }
                    if (votes > bestVotes) { bestVotes = votes; best = proposal[i]; roll = candidate; }
                }
            }
            elevation = tilt + best / DEG;
            const next = Math.max(MIN_TILT, Math.min(MAX_TILT, Math.round(elevation)));
            if (next === tilt) break;
            tilt = next;
        }
        out.push({azDeg: h.a * ringStep, elDeg: elevation, rollOffsetDeg: roll / DEG, f, score: h.score});
    }
    return out;
}

// ---------------------------------------------------------------------------------------
// Tidy one pose at a fixed place with Nelder-Mead.
// ---------------------------------------------------------------------------------------

/**
 * @param {object} pose  {azDeg, elDeg, rollDeg, f}
 * @param {object} o     {tauPx, slidePx, below, freeRoll, rollCentre, rollHalf, freeFocal, fMin, fMax,
 *                       maxEvaluations, range}; a free roll stays within rollHalf degrees of
 *                       rollCentre; range is scorePose's tolerance from the range, or none
 * @returns {object} the improved pose, with its cost
 */
function refineOrientation(S, P, pose, o) {
    const tauDeg = Math.atan(o.tauPx / pose.f) / DEG;
    // The heading starts as far out as the scan's step could have left it; the tilt was
    // voted on, so it starts close.
    const azStep = Math.max(2 * tauDeg, Math.atan((o.slidePx ?? 0) / pose.f) / DEG / 2);
    const start = [pose.azDeg, pose.elDeg, pose.rollDeg, Math.log(pose.f)];
    // The roll that moves the edge of the picture by about two tolerances.
    const rollStep = Math.max(0.1, Math.min(1, 4 * Math.atan(o.tauPx / S.width) / DEG));
    const step = [azStep, 2 * tauDeg, o.freeRoll ? rollStep : 0, o.freeFocal ? 0.03 : 0];
    const lnMin = Math.log(o.fMin), lnMax = Math.log(o.fMax);
    const rollCentre = o.rollCentre ?? pose.rollDeg, rollHalf = o.rollHalf ?? 25;
    const result = nelderMead((p) => {
        if (p[3] < lnMin || p[3] > lnMax || Math.abs(p[1]) > 80 || Math.abs(p[2] - rollCentre) > rollHalf) return 1e9;
        return scorePose(S, P, p[0], p[1], p[2], Math.exp(p[3]), o.tauPx, o.below, null, o.range);
    }, start, step, {maxEvaluations: o.maxEvaluations ?? 160, tolerance: 0.02});
    return {azDeg: result.x[0], elDeg: result.x[1], rollDeg: result.x[2], f: Math.exp(result.x[3]), cost: result.value};
}

/**
 * How far round from the heading a pose looks, degrees, through a lens other than the pinhole:
 * the furthest bearing of the camera-plane points (u, v) from the heading. Give it the samples
 * for the horizon that a score needs, or the border of the picture for the horizon to draw.
 * (For a pinhole the callers use half the field of view across, as they always have.)
 */
function poseHalfSpanDeg(projection, f, pose, u, v) {
    const b = cameraBasis(pose.azDeg, pose.elDeg, pose.rollDeg);
    const ray = [0, 0, 0];
    let max = 0;
    for (let k = 0; k < u.length; k++) {
        planeToRay(projection, f, u[k], v[k], ray);
        const e = ray[0] * b.right[0] + ray[1] * b.down[0] + ray[2] * b.fwd[0];
        const n = ray[0] * b.right[1] + ray[1] * b.down[1] + ray[2] * b.fwd[1];
        // A direction near the zenith or the nadir has every bearing.
        if (Math.hypot(e, n) < 0.02) return 180;
        const d = Math.abs(wrap180(Math.atan2(e, n) / DEG - pose.azDeg));
        if (d > max) max = d;
    }
    return max;
}

// ---------------------------------------------------------------------------------------
// One place.
// ---------------------------------------------------------------------------------------

/**
 * The judge of a place: given a position, the best camera poses there and what they cost.
 *
 * It is made from a plain `setup` (typed arrays and numbers, plus the terrain), so that the
 * same judge can be built on the page and in a worker. The first grid of a wide search is a
 * quarter of a million places, each independent of the rest, and that is the work that is
 * shared out. See SkylinePool.js.
 *
 * @param {object} setup  {terrain, samples, focals, ringStep, rollDeg, freeRoll, rollHalfDeg,
 *        tauCoarse, slidePx, headingCentre, headingHalf, heightAboveGround, refractionK, minDist,
 *        maxDist, belowPenalty, verify, polish, freeFocal, fMin, fMax}
 */
export function createPlaceEvaluator(setup) {
    const S = setup.samples;
    const {focals, ringStep, heightAboveGround, belowPenalty, slidePx, freeFocal, fMin, fMax} = setup;
    // The roll, for every tidy-up of a pose at a place.
    const freeRoll = !!setup.freeRoll;
    const roll = {freeRoll, rollCentre: setup.rollDeg, rollHalf: setup.rollHalfDeg ?? 0};
    const refractionK = setup.refractionK ?? 0, maxDist = setup.maxDist ?? Infinity, minDist = setup.minDist;
    let terrain = setup.terrain;
    const ringCount = Math.round(360 / ringStep);
    const ring = new Float32Array(ringCount * 3 + 1);
    const scanOptions = {
        focals, tables: createScanTables(S, focals, setup.rollDeg, ringStep, ringCount),
        tauPx: setup.tauCoarse, slidePx, verify: setup.verify,
        headingCentre: setup.headingCentre, headingHalf: setup.headingHalf,
        rollHalf: freeRoll ? (setup.rollHalfDeg ?? 0) * DEG : 0,
    };
    const hfovOf = (f) => 2 * Math.atan(S.width / (2 * f)) / DEG;
    // The bearings either side of the heading that a pose needs: for the score (the samples),
    // and for a drawing across the whole picture (its border).
    const border = S.proj ? pictureBorder(S.proj, S.width, S.height) : null;
    const scoreSpan = (pose) => S.proj ? poseHalfSpanDeg(S.proj, pose.f, pose, S.u, S.v) : hfovOf(pose.f) / 2;
    const drawSpan = (pose) => S.proj ? poseHalfSpanDeg(S.proj, pose.f, pose, border.u, border.v) : hfovOf(pose.f) / 2;
    let ringProfile = null, sectorProfile = null, sectorFor = null;
    let evaluated = 0;
    /** The horizon all round a place, as scan makes it: coarser where the grid is quick. */
    const ringOptions = (quick) => ({
        azStartDeg: 0, azStepDeg: ringStep, count: ringCount, minDist, maxDist, refractionK,
        stepFactor: quick ? 2 : 1.5, rangeStep: quick ? 0.012 : 0.008,
    });
    /** A horizon that was made elsewhere, in the form scan reads. */
    const given = {azStartDeg: 0, azStepDeg: ringStep, count: ringCount, el: null, dist: null};

    /**
     * Every heading and every focal length at a place.
     *
     * The horizon all round is the cost here, so it is made as cheaply as the tolerance of
     * the first grid allows: long steps along each ray, and the bearings no closer together
     * than the picture can tell apart.
     *
     * `quick` is for a grid of thousands of places, nearly all of them hopeless. The poses
     * the scan proposes are scored as they are, and only a place where one of them already
     * explains part of the skyline has its best two tidied, briefly. The places that come
     * out on top are judged again in full afterwards.
     *
     * `near`: leave out the ground nearer than this, metres (the open view of a cell of a coarse
     * grid: see SOLVE_DEFAULTS.coarseSpacing). A given ring must have been made with it.
     * @returns {{east, north, cost, poses}|null} null where there is no terrain
     */
    function scan(east, north, tauPx, quick = false, ringEl = null, near = minDist) {
        const cam = cameraOnGround(terrain, east, north, heightAboveGround);
        if (!cam) return null;
        evaluated++;
        // The horizon all round: made here, or given (made on the graphics card for many
        // places at once, with the same options: see ringOptions).
        let P;
        if (ringEl) {
            given.el = ringEl;
            P = given;
        } else {
            const options = ringOptions(quick);
            if (near > minDist) options.minDist = near;
            P = ringProfile = computeHorizon(terrain, cam, options, ringProfile);
        }
        ring.set(P.el, 0);
        ring.set(P.el, ringCount);
        ring.set(P.el, 2 * ringCount);
        ring[3 * ringCount] = P.el[0];
        scanOptions.verify = quick ? Math.min(setup.verify, 12) : setup.verify;
        let starts = scanOrientation(S, ring, ringCount, ringStep, scanOptions);
        for (const s of starts) {
            s.rollDeg = setup.rollDeg + (s.rollOffsetDeg ?? 0);
            s.cost = scorePose(S, P, s.azDeg, s.elDeg, s.rollDeg, s.f, tauPx, belowPenalty);
        }
        starts.sort((a, b) => a.cost - b.cost);
        let poses;
        if (quick) {
            // A cost of 1 explains nothing. Under 0.9, part of the skyline is on the terrain.
            starts = starts.slice(0, 2);
            poses = starts.length && starts[0].cost < 0.9
                ? starts.map((s) => refineOrientation(S, P, s, {
                    tauPx, slidePx, below: belowPenalty, ...roll, freeFocal, fMin, fMax, maxEvaluations: 50,
                }))
                : starts.map((s) => ({azDeg: s.azDeg, elDeg: s.elDeg, rollDeg: s.rollDeg, f: s.f, cost: s.cost}));
        } else {
            starts = starts.slice(0, setup.polish);
            poses = starts.map((s) => refineOrientation(S, P, s, {
                tauPx, slidePx, below: belowPenalty, ...roll, freeFocal, fMin, fMax, maxEvaluations: freeRoll ? 160 : 120,
            }));
        }
        poses.sort((a, b) => a.cost - b.cost);
        return {east, north, cost: poses.length ? poses[0].cost : Infinity, poses};
    }

    /**
     * A place of a coarse first grid: as scan at (east, north), and, when (highE, highN) is
     * given, also in the open view of the cell from there, with the ground nearer than `near`
     * left out. The better of the two. `openRingEl` is the open view's horizon, when it was made
     * elsewhere.
     */
    function scanBoth(east, north, tauPx, quick, ringEl, highE, highN, near, openRingEl = null) {
        const centre = scan(east, north, tauPx, quick, ringEl);
        if (!(highE === highE)) return centre;
        const open = scan(highE, highN, tauPx, quick, openRingEl, near);
        return !open ? centre : !centre || open.cost < centre.cost ? open : centre;
    }

    /**
     * A cell of a coarse first grid, judged again more closely: at its centre, at its highest
     * ground (of highSteps x highSteps points), at steps x steps points across it and at the
     * `extra` points ([[east, north], ...]), each with all its ground and, when `near` is more
     * than minDist, in the open view too. Every one in full. The best place, or null where there
     * is no terrain.
     */
    function scanCell(east, north, size, tauPx, {near = minDist, steps = 3, highSteps = 7, extra = null} = {}) {
        const points = [[east, north], ...(extra ?? [])];
        const high = highestPoint(terrain, east, north, size, highSteps);
        if (high) points.push([high[0], high[1]]);
        for (let j = 0; j < steps; j++) {
            for (let i = 0; i < steps; i++) {
                points.push([east + ((i + 0.5) / steps - 0.5) * size, north + ((j + 0.5) / steps - 0.5) * size]);
            }
        }
        const views = near > minDist ? [minDist, near] : [minDist];
        let best = null;
        for (const [e, n] of points) {
            for (const view of views) {
                const place = scan(e, n, tauPx, false, null, view);
                if (place && (!best || place.cost < best.cost)) best = place;
            }
        }
        return best;
    }

    /** The horizon over the bearings one pose can see, stepped for a tolerance. */
    function sector(cam, pose, tauPx, options = {}) {
        const half = Math.min(180, scoreSpan(pose) + 8);
        const step = Math.max(0.02, Math.min(0.25, Math.atan(tauPx / pose.f) / DEG / 2));
        const full = half >= 180;
        const count = full ? Math.round(360 / step) : Math.round(2 * half / step) + 1;
        sectorProfile = computeHorizon(terrain, cam, {
            azStartDeg: full ? 0 : pose.azDeg - half, azStepDeg: full ? 360 / count : step, count,
            minDist, maxDist, refractionK, rangeStep: 0.004, ...options,
        }, sectorProfile);
        sectorFor = {azDeg: pose.azDeg, half, f: pose.f, tauPx, full};
        return sectorProfile;
    }

    /**
     * The best poses at a place, starting from poses found at a place next to it. No scan:
     * each start is tidied on the horizon of the bearings it looks at.
     */
    function follow(east, north, tauPx, seeds) {
        const cam = cameraOnGround(terrain, east, north, heightAboveGround);
        if (!cam) return null;
        evaluated++;
        sectorFor = null;
        const poses = [];
        for (const seed of seeds) {
            // The horizon made for the seed before serves this one too when both look the same way.
            const covered = sectorFor && (sectorFor.full || (Math.abs(wrap180(seed.azDeg - sectorFor.azDeg)) < 4
                && Math.abs(Math.log(seed.f / sectorFor.f)) < 0.15)) && sectorFor.tauPx === tauPx;
            const P = covered ? sectorProfile : sector(cam, seed, tauPx);
            poses.push(refineOrientation(S, P, seed, {
                tauPx, slidePx: 0, below: belowPenalty, ...roll, freeFocal, fMin, fMax, maxEvaluations: freeRoll ? 80 : 60,
            }));
        }
        poses.sort((a, b) => a.cost - b.cost);
        return {east, north, cost: poses.length ? poses[0].cost : Infinity, poses};
    }

    /** The terrain horizon of a pose at a place, in picture pixels, for drawing. */
    function draw(east, north, pose, count) {
        const cam = cameraOnGround(terrain, east, north, heightAboveGround);
        if (!cam) return null;
        const half = Math.min(180, drawSpan(pose) + 3);
        const profile = computeHorizon(terrain, cam, {
            azStartDeg: pose.azDeg - half, azStepDeg: 2 * half / (count - 1), count, minDist, maxDist, refractionK,
        });
        const curve = projectHorizon(profile, {
            azDeg: pose.azDeg, elDeg: pose.elDeg, rollDeg: pose.rollDeg, vfovDeg: vfovFromFocal(pose.f, S.height), focalPx: pose.f,
        }, S.width, S.height, S.proj);
        let near = Infinity, far = 0;
        for (let k = 0; k < profile.count; k++) {
            if (profile.dist[k] < near) near = profile.dist[k];
            if (profile.dist[k] > far) far = profile.dist[k];
        }
        return {x: curve.x, y: curve.y, range: {min: near, max: far}};
    }

    return {
        scan, scanBoth, scanCell, follow, draw, ringOptions,
        setTerrain(next) { terrain = next; },
        get evaluated() { return evaluated; },
    };
}

// ---------------------------------------------------------------------------------------
// The whole search.
// ---------------------------------------------------------------------------------------

/**
 * A list with some of its places filled again: `slots` are indices into `list`, and the
 * entries of `ordered` go into them in order, lowest index first. A slot left over (when
 * `ordered` is shorter, two answers having become one) is dropped. Stage 4 uses it to put the
 * answers that were fitted on a survey in order among themselves only.
 */
export function placeInSlots(list, slots, ordered) {
    const sorted = [...slots].sort((a, b) => a - b);
    const out = [];
    let k = 0;
    for (let i = 0; i < list.length; i++) {
        if (!sorted.includes(i)) out.push(list[i]);
        else if (k < ordered.length) out.push(ordered[k++]);
    }
    return out;
}

const wrap360 = (a) => ((a % 360) + 360) % 360;
function wrap180(a) { return ((a + 180) % 360 + 360) % 360 - 180; }

/**
 * The spacing of the first grid of a search of `radius` metres: `gridAcross` places across
 * the circle, but never more than `maxGridSpacing` apart, and never so close that the circle
 * holds more than `maxGridPlaces`. The preview of the search (SkylineGridDisplay) uses it too,
 * so that it shows the grid that a run would try.
 * @param {number} radius  metres; 0 for a search at one place
 * @param {object} [options]  as SOLVE_DEFAULTS
 * @returns {number} metres, 0 when the radius is 0
 */
export function firstGridSpacing(radius, options = {}) {
    if (!(radius > 0)) return 0;
    const o = {...SOLVE_DEFAULTS, ...options};
    const spacing = Math.min((2 * radius) / Math.max(2, o.gridAcross - 1), o.maxGridSpacing);
    // A circle of radius r holds about pi r^2 / s^2 places at spacing s.
    return Math.max(spacing, radius * Math.sqrt(Math.PI / o.maxGridPlaces));
}

/**
 * The places of the first grid: the corners of a square lattice at `spacing` that are inside
 * the circle of `radius`, round 0, 0 (metres east and north). With radius 0, the centre only.
 * @returns {{coords: Float64Array, cells: number[], half: number, indexAt: Int32Array}}
 *   coords: east, north of each place; cells: its lattice column and row (i, j), from -half to
 *   half; indexAt: lattice cell ((j + half) * (2 half + 1) + i + half) to the index of its
 *   place, -1 outside the circle
 */
export function firstGridPlaces(radius, spacing) {
    const list = [], cells = [];
    const half = radius > 0 ? Math.floor(radius / spacing) : 0;
    const side = 2 * half + 1;
    const indexAt = new Int32Array(side * side).fill(-1);
    if (radius > 0) {
        for (let j = -half; j <= half; j++) {
            for (let i = -half; i <= half; i++) {
                if (Math.hypot(i, j) * spacing > radius * 1.001) continue;
                indexAt[(j + half) * side + i + half] = cells.length / 2;
                cells.push(i, j);
                list.push(i * spacing, j * spacing);
            }
        }
    } else {
        indexAt[0] = 0;
        cells.push(0, 0);
        list.push(0, 0);
    }
    return {coords: Float64Array.from(list), cells, half, indexAt};
}

/**
 * @param {object}   spec
 * @param {object}   spec.skyline     from extractSkyline
 * @param {object}   spec.plan        from createTerrainPlan, centred on the middle of the search
 * @param {number}   spec.radius      search radius round the centre, metres (0 with free.position off)
 * @param {number}   spec.heightAboveGround  the camera's height over the terrain, metres
 * @param {object}   spec.prior       {azDeg, elDeg, rollDeg, vfovDeg}: the camera as it is now.
 *        With a projection, also focalPx: its focal length in pixels (see SkylineProjection.js),
 *        which then takes the place of vfovDeg.
 * @param {object}   [spec.projection] the lens, as makeProjection takes it: a fisheye curve
 *        ({kind: "radial", ...}) or a panorama ({kind: "equirect", ...}). None: a pinhole.
 * @param {object}   [spec.free]      {position, fov, roll}: what the search may change
 * @param {number}   [spec.fovRange]  with free.fov, search from prior.vfov / range to x range
 *        (with a projection: the focal length, from prior.focalPx / range to x range)
 * @param {number[]} [spec.focalLimits]  with a projection, [fMin, fMax] in pixels: the focal
 *        lengths that the lens's own FOV setting can hold. The range above is cut to them.
 * @param {number}   [spec.headingHalfDeg]  search headings this far each side of the prior (180 = all)
 * @param {number}   [spec.refractionK]
 * @param {number}   [spec.maxRange]  terrain further from the camera than this is not looked at, metres
 * @param {number}   [spec.maxZoom]   finest elevation zoom level to ask for
 * @param {AbortSignal} [spec.signal]
 * @param {function} [spec.progress]  async (text, fraction 0-1) - awaited, so it can let the page draw
 * @param {function} [spec.onBest]    ({east, north, cost, azDeg, vfovDeg, horizon: {x, y}}) each time
 *        the search finds a better place: the terrain horizon of the best answer so far
 * @param {function} [spec.gridRunner] async ({coords, tauPx, setup, terrain, signal, onBatch,
 *        rings, ringCount}) that judges the places of the first grid somewhere else (a pool of
 *        workers), calling onBatch(offset, results) as they come. Without it they are judged
 *        here, one by one. `rings`, when not null, is async (offset, n) => the horizons of those
 *        places from the graphics card (ringCount values each), or null to make them there.
 * @param {function} [spec.gpuHorizon] async (terrain) => the first grid's horizons on the
 *        graphics card (createGpuHorizon in SkylineGpuHorizon.js), or null for none. Called
 *        once, when a grid is large enough; a failure is reported in stats.gpu, and the
 *        processors make the horizons.
 * @param {function} [spec.onGrid]    told what the search does, for a picture of it on the map:
 *        {stage: "first", radius, spacing, coords, cost, cells, half, indexAt} when the first grid
 *        is laid out (`coords` and `cost` are the solver's own arrays: the costs fill in as the
 *        places are judged); {stage: "progress"} as they do; {stage: "refine", level, spacing,
 *        parents: [[east, north], ...]} for each finer grid; {stage: "done", east, north, spread}
 * @param {object}   [spec.fineTerrain] a finer survey of the ground, for stage 4:
 *        {name, covers(lat, lon), async load({groups, signal, progress}), release()}. `groups`
 *        has one entry for each answer checked: {tiles: [{z, x, y}]}, the ground under the
 *        camera first, then the crests of its skyline nearest first. `load` puts what it can
 *        of those tiles in the plan's store and resolves to {tiles: [{z, x, y}], groups:
 *        [{tiles: count}], stats, reason}; `reason` says why it stopped short, or is null.
 *        `release` takes them out of the store again once the stage is over.
 * @param {object}   [spec.options]   overrides of SOLVE_DEFAULTS
 * @returns {Promise<object>} {ok, reason} or the result described at the end
 */
export async function solveSkyline(spec) {
    const o = {...SOLVE_DEFAULTS, ...(spec.options ?? {})};
    const {skyline, plan, heightAboveGround, prior, signal} = spec;
    const free = {position: true, fov: true, roll: false, ...(spec.free ?? {})};
    const radius = free.position ? Math.max(0, spec.radius ?? 0) : 0;
    const refractionK = spec.refractionK ?? 0;
    const maxDist = spec.maxRange ?? Infinity;
    const report = spec.progress ?? (async () => {});
    // A check on a finer survey (stage 4) takes the last tenth of the bar, because it waits on
    // a server; the stages before it share the rest.
    const fineShare = spec.fineTerrain ? 0.1 : 0;
    const progress = fineShare
        ? (text, fraction) => report(text, fraction === undefined ? undefined : fraction * (1 - fineShare)) : report;
    const W = skyline.width, H = skyline.height;
    const started = Date.now();
    const timing = {};
    let mark = started;
    const lap = (name) => { const now = Date.now(); timing[name] = (timing[name] ?? 0) + now - mark; mark = now; };

    if (skyline.validColumns < 12) return {ok: false, reason: "No skyline was found in the picture"};

    // The lens. None is the pinhole, and every step below is then as it always was.
    const projection = makeProjection(spec.projection ?? null);
    if (projection && !(prior.focalPx > 0)) return {ok: false, reason: "The focal length of the lens is not known"};
    const scanS = pickSamples(skyline, o.scanSamples, projection);
    const fineS = pickSamples(skyline, o.fineSamples, projection);
    let links = 0;
    for (let i = 0; i < scanS.n; i++) links += scanS.link[i];
    if (links < 4) return {ok: false, reason: "The skyline in the picture is too broken to match"};

    // The fields of view to search: as focal lengths, fMin (the widest) to fMax.
    const fovRange = free.fov ? Math.max(1, spec.fovRange ?? 3) : 1;
    let fMin, fMax, priorF, vfovMin = 0, vfovMax = 0;
    if (projection) {
        // A lens whose field is not a pinhole's: the range is in focal length. A panorama is
        // never wider than all round.
        priorF = prior.focalPx;
        fMin = priorF / fovRange;
        fMax = priorF * fovRange;
        if (projection.kind === "equirect") fMin = Math.max(fMin, (W / 2 + Math.abs(projection.cx)) / Math.PI);
        // An answer the FOV setting cannot hold would be clamped when it is written, and the
        // look view would then draw a different picture from the line on the video.
        const [limitMin, limitMax] = spec.focalLimits ?? [0, Infinity];
        fMin = Math.min(priorF, Math.max(fMin, limitMin));
        fMax = Math.max(priorF, Math.min(fMax, limitMax));
    } else {
        vfovMin = Math.max(0.2, prior.vfovDeg / fovRange);
        vfovMax = Math.min(150, prior.vfovDeg * fovRange);
        fMin = focalFromVFOV(vfovMax, H);
        fMax = focalFromVFOV(vfovMin, H);
        priorF = focalFromVFOV(prior.vfovDeg, H);
    }
    // Half the field across, degrees: the width of horizon to fetch and to compute.
    const hfovOf = (f) => 2 * Math.atan(W / (2 * f)) / DEG;
    const halfSpan = (f) => projection ? halfSpanDeg(projection, f, W, H) : hfovOf(f) / 2;
    // The same for one pose: what its samples see (for a score), or its whole picture (to draw).
    const borderUV = projection ? pictureBorder(projection, W, H) : null;
    const poseSpan = (pose, S) => projection ? poseHalfSpanDeg(projection, pose.f, pose, S.u, S.v) : hfovOf(pose.f) / 2;
    const drawSpan = (pose) => projection ? poseHalfSpanDeg(projection, pose.f, pose, borderUV.u, borderUV.v) : hfovOf(pose.f) / 2;
    // The tolerances, in picture pixels. See SOLVE_DEFAULTS.
    const tauFine = Math.max(o.finePrecision * (skyline.precision ?? skyline.work.scale), o.fineTolerance * H);
    const tauCoarse = Math.max(tauFine, Math.min(o.coarseTolerance * H, o.reliefTolerance * scanS.relief));
    // How far the curve can slide sideways before a typical point misses by the tolerance.
    const slidePx = Math.max(tauCoarse, Math.min(0.06 * W, tauCoarse / Math.max(0.02, scanS.slope)));
    // A skyline with no stretch that rises and falls by more than the tolerance is a straight
    // line as far as a match can tell, and a straight line fits any level horizon.
    if (!scanS.runs.some((r) => r.relief > tauCoarse)) {
        return {ok: false, reason: "The skyline in the picture has too little shape to match"};
    }
    const focals = projection ? focalsBetween(fMin, fMax, W, slidePx) : focalCandidates(vfovMin, vfovMax, W, H, slidePx);
    const headingHalf = Math.min(180, spec.headingHalfDeg ?? 180);
    // The bearings of the horizon all round: close enough for the narrowest field of view in
    // the search to have about fifty of them across the picture, and no closer than a tenth
    // of a degree, which is finer than terrain a few kilometres away can show.
    const ringStep = Math.max(0.1, Math.min(0.5, 2 * halfSpan(fMax) / 48));

    // --- Terrain for the first grid. -----------------------------------------------------
    // The angle of the tolerance at a focal length between the present one and the longest
    // in the search. The longest alone would ask for the detail a telephoto needs over the
    // whole circle, for every search.
    const searchAngle = Math.atan(tauCoarse / Math.sqrt(priorF * fMax)) / 2;
    const searchStage = {
        heightAboveGround, anglePerPixel: searchAngle,
        maxZoom: Math.min(spec.maxZoom ?? 14, 13),
        // This stage finds the right neighbourhood; the last stage fetches the detail, and
        // only where the answer looks.
        heightAccuracy: o.searchHeightAccuracy, maxTiles: o.searchMaxTiles,
        refractionK, signal,
    };
    // A WIDE search cannot judge the terrain from a few places: every part of the area is
    // near ground for some place in it. It takes one level of tiles over the whole area, the
    // finest that a set number of tiles can cover, and sharpens the terrain later, round the
    // places that come out best.
    const wide = radius > o.wideRadius;
    // A post spacing that the user asked for: one level over the search area and a little
    // beyond, the finest that is that close. It is loaded in either kind of search, in
    // addition to what the search would take for itself.
    const detail = o.searchTerrainMetres > 0
        ? {radius, pad: Math.min(maxDist, o.searchDetailPad), metres: o.searchTerrainMetres, maxTiles: o.searchDetailMaxTiles}
        : null;
    await progress("Loading terrain", 0);
    if (wide) {
        await plan.prepare({
            ...searchStage, cameras: [],
            cover: {radius, pad: Math.min(maxDist, o.widePad), maxTiles: o.wideMaxTiles},
            detail,
            progress: (text) => progress(text, 0.02),
        });
    } else {
        // Judged from the centre and from a ring of places on the edge of the search area.
        const judges = [{east: 0, north: 0}];
        if (radius > 0) {
            for (let k = 0; k < 6; k++) {
                judges.push({east: radius * Math.sin(k * Math.PI / 3), north: radius * Math.cos(k * Math.PI / 3)});
            }
        }
        await plan.prepare({
            ...searchStage, cameras: judges,
            nearRadius: Math.max(150, radius / 3),
            sector: headingHalf < 180
                ? {azDeg: prior.azDeg, halfDeg: Math.min(180, headingHalf + halfSpan(fMin) + 5)} : null,
            detail,
            progress: (text) => progress(text, 0.02),
        });
    }
    const searchDetail = plan.detailCover ?? null;
    if (signal?.aborted) return {ok: false, reason: "Stopped"};
    let terrain = plan.terrain;
    if (!cameraOnGround(terrain, 0, 0, heightAboveGround)) {
        return {ok: false, reason: "No elevation data at the camera position"};
    }
    lap("terrain");

    // --- The judge of a place. ------------------------------------------------------------
    // Everything in `setup` but the terrain is plain data, so a pool of workers can be given
    // the same judge.
    const setup = {
        samples: scanS, focals, ringStep, rollDeg: prior.rollDeg, tauCoarse, slidePx,
        freeRoll: free.roll, rollHalfDeg: o.rollSearch,
        headingCentre: prior.azDeg, headingHalf, heightAboveGround, refractionK,
        minDist: o.minDist, maxDist, belowPenalty: o.belowPenalty, verify: o.verify, polish: o.polish,
        freeFocal: free.fov, fMin, fMax,
    };
    const judge = createPlaceEvaluator({...setup, terrain});

    // The best answer so far, drawn as it is found.
    let leader = null, lastDrawn = 0;
    const showLeader = (place, force = false) => {
        if (!place || !place.poses.length || !spec.onBest) return;
        if (leader && place.cost >= leader.cost && !force) return;
        leader = place;
        const now = Date.now();
        if (!force && now - lastDrawn < 250) return;
        lastDrawn = now;
        const pose = place.poses[0];
        const curve = judge.draw(place.east, place.north, pose, Math.min(1200, Math.max(200, skyline.x.length)));
        if (!curve) return;
        spec.onBest({
            east: place.east, north: place.north, cost: place.cost,
            azDeg: wrap360(pose.azDeg), vfovDeg: vfovFromFocal(pose.f, H), focalPx: pose.f, horizon: {x: curve.x, y: curve.y},
        });
    };

    // --- 1. The first grid. ---------------------------------------------------------------
    // Its spacing is set by the skyline, not by the size of the search: an answer shows only
    // from within a few hundred metres of the place, however far the search reaches. So the
    // number of places grows with the square of the radius.
    let spacing = firstGridSpacing(radius, o);
    const {coords, cells, half, indexAt} = firstGridPlaces(radius, spacing);
    // A COARSE grid, and every wide search: each place is judged at its centre and in the open
    // view of its cell, and the best cells are judged again in stages 1b and 1c below
    // (SOLVE_DEFAULTS.coarseSpacing, wideCells).
    const coarse = spacing > o.coarseSpacing;
    const asCells = coarse || (wide && o.wideCells);
    /** In the open view of a cell, the ground nearer than this is left out: the cell's own. */
    const cellNear = Math.max(o.minDist, spacing / 2);
    /** The share of the grid's part of the bar that the first grid takes. */
    const gridScale = asCells ? 0.8 : 1;
    const side = 2 * half + 1;
    const count = coords.length / 2;
    const gridCost = new Float32Array(count).fill(NaN);
    // Only the best places are kept whole: a quarter of a million of them, each with its
    // poses, would not fit.
    const topLimit = Math.max(60, o.keep * 6);
    let top = [];
    let judged = 0, toJudge = count, anyTerrain = false;
    /** Take in the results for the places `which[offset...]` (indices into the grid). */
    const take = (which, offset, results) => {
        for (let i = 0; i < results.length; i++) {
            const r = results[i];
            judged++;
            if (!r) continue;
            anyTerrain = true;
            gridCost[which[offset + i]] = r.cost;
            if (!r.poses.length) continue;
            top.push(r);
            showLeader(r);
        }
        if (top.length > 2 * topLimit) {
            top.sort((a, b) => a.cost - b.cost);
            top.length = topLimit;
        }
    };
    spec.onGrid?.({stage: "first", radius, spacing, coords, cost: gridCost, cells, half, indexAt});
    const gridShare = wide ? 0.8 : 0.5;
    // Progress through the grid. A grid in two passes does not know how many places the
    // second will have until the first is done, so each pass has half of the bar: the bar
    // must never go back.
    let passBase = 0, passSpan = 1, passStart = 0, passCount = count;
    const tell = () => {
        spec.onGrid?.({stage: "progress"});
        return progress(`Searching ${judged}/${toJudge} places`,
            0.05 + gridShare * gridScale * (passBase + passSpan * Math.min(1, (judged - passStart) / Math.max(1, passCount))));
    };

    let lastYield = Date.now();
    const firstSpacing = spacing;
    // A large grid is judged quickly; its best places are judged in full below.
    const quick = count >= o.poolThreshold;
    let pooled = false, workers = 0, firstPassBest = null;

    // The horizons of a large grid on the graphics card, when the caller offers one: made in
    // large calls, then given to the judge of each place (here or on the workers), which then
    // only has to try the headings and lenses against them. If the card cannot take the
    // terrain, or fails, the places are judged as before.
    let gpu = null, gpuTried = false;
    const gpuStats = {used: false, calls: 0, places: 0, ms: 0, overflow: 0, failed: null, megabytes: 0};
    const gpuSources = [];
    const ringSource = async (part, options = judge.ringOptions(quick)) => {
        if (!spec.gpuHorizon || gpuStats.failed || gpuSources.some((s) => s.stats.failed)) return null;
        if (!gpuTried) {
            gpuTried = true;
            try {
                gpu = await spec.gpuHorizon(terrain);
            } catch (error) {
                gpuStats.failed = String(error?.message ?? error);
            }
            if (gpu) gpuStats.megabytes = (gpu.bytes ?? 0) / 1e6;
            else gpuStats.failed ??= "no WebGPU device";
        }
        if (!gpu) return null;
        const source = createRingSource({gpu, terrain, coords: part, heightAboveGround, options, signal});
        gpuStats.used = true;
        gpuSources.push(source);
        return source;
    };

    /**
     * The highest point of the cell of each place `part` (east, north pairs), of cellSteps x
     * cellSteps points: pairs, NaN where the cell has no ground cellRise above its centre (its
     * open view would be the view from the centre again).
     */
    const cellHighPoints = async (part) => {
        const n = part.length / 2, high = new Float64Array(2 * n).fill(NaN), point = [0, 0, 0];
        for (let k = 0; k < n; k++) {
            const east = part[2 * k], north = part[2 * k + 1];
            const top = highestPoint(terrain, east, north, firstSpacing, o.cellSteps, point);
            if (top && !(groundRise(terrain, east, north) >= top[2] - o.cellRise)) {
                high[2 * k] = top[0];
                high[2 * k + 1] = top[1];
            }
            if (Date.now() - lastYield > 40) {
                await tell();
                lastYield = Date.now();
            }
        }
        return high;
    };

    /**
     * Judge the places `which` (indices into the grid): on the workers if there are any and
     * the places are many, and here otherwise. If the workers fail part of the way, the same
     * places are judged here from the start.
     */
    const judgePlaces = async (which) => {
        const part = new Float64Array(2 * which.length);
        for (let k = 0; k < which.length; k++) { part[2 * k] = coords[2 * which[k]]; part[2 * k + 1] = coords[2 * which[k] + 1]; }
        const many = which.length >= o.poolThreshold;
        // Places as cells: the highest point of each place's cell, and the horizons of the open
        // views from there on the graphics card (made at the centre where there is no high point).
        const high = asCells ? await cellHighPoints(part) : null;
        const openSource = async () => {
            if (!high) return null;
            const at = part.slice();
            for (let k = 0; k < at.length; k++) if (high[k] === high[k]) at[k] = high[k];
            return ringSource(at, {...judge.ringOptions(quick), minDist: cellNear});
        };
        if (spec.gridRunner && many) {
            const before = {top: top.slice(), judged};
            const rings = await ringSource(part);
            const open = await openSource();
            let ran = false;
            try {
                ran = await spec.gridRunner({
                    coords: part, tauPx: tauCoarse, quick, setup, terrain, signal,
                    rings: rings ? rings.take : null, ringCount: judge.ringOptions(quick).count,
                    cell: high ? {high, near: cellNear, open: open ? open.take : null} : null,
                    onBatch: async (offset, results) => { take(which, offset, results); await tell(); },
                });
            } catch {
                ran = false;
            }
            if (ran) { pooled = true; workers = ran.workers ?? 0; return; }
            top = before.top; judged = before.judged;
            for (const k of which) gridCost[k] = NaN;
        }
        // A new source: the workers may have taken part of the last one.
        const rings = many ? await ringSource(part) : null;
        const open = many ? await openSource() : null;
        for (let k = 0; k < which.length && !signal?.aborted; k++) {
            const ringEl = rings ? await rings.take(k, 1) : null;
            const east = part[2 * k], north = part[2 * k + 1];
            if (high) {
                const openEl = open ? await open.take(k, 1) : null;
                take(which, k, [judge.scanBoth(east, north, tauCoarse, quick, ringEl, high[2 * k], high[2 * k + 1], cellNear, openEl)]);
            } else {
                take(which, k, [judge.scan(east, north, tauCoarse, quick, ringEl)]);
            }
            if (Date.now() - lastYield > 40) {
                await tell();
                lastYield = Date.now();
            }
        }
    };

    if (wide && quick && !asCells) {
        // TWO PASSES over a wide grid. First every second place each way: a quarter of them.
        // The cost of a place tells about the places next to it, because an answer shows
        // from a few hundred metres round: so only the places next to the best of the first
        // pass are judged in the second. Most of the area is ruled out at a quarter of the
        // cost.
        const first = [], rest = [];
        for (let k = 0; k < count; k++) {
            if (cells[2 * k] % 2 === 0 && cells[2 * k + 1] % 2 === 0) first.push(k); else rest.push(k);
        }
        toJudge = first.length;
        passSpan = 0.5; passCount = first.length;
        await judgePlaces(first);
        if (!signal?.aborted) {
            const costs = [];
            for (const k of first) if (gridCost[k] === gridCost[k]) costs.push(gridCost[k]);
            costs.sort((a, b) => a - b);
            firstPassBest = costs.length ? costs[0] : Infinity;
            // The short second pass is safe only with a strong lead. A skyline with little
            // relief shows its answer from a few tens of metres round, not a few hundred:
            // the first pass can go by it and see nothing. With no place that explains half
            // of the skyline, every place is judged.
            const strongLead = firstPassBest <= o.secondPassLead;
            const cut = strongLead ? costs[Math.min(costs.length - 1, Math.floor(costs.length * o.secondPassShare))] : 0;
            const second = strongLead ? [] : rest;
            for (const k of strongLead ? rest : []) {
                const i = cells[2 * k], j = cells[2 * k + 1];
                // Its neighbours on the first lattice: two or four of them.
                let near = false;
                for (let dj = -1; dj <= 1 && !near; dj++) {
                    for (let di = -1; di <= 1 && !near; di++) {
                        const ii = i + di, jj = j + dj;
                        if (ii % 2 !== 0 || jj % 2 !== 0 || Math.abs(ii) > half || Math.abs(jj) > half) continue;
                        const n = indexAt[(jj + half) * side + ii + half];
                        if (n >= 0 && gridCost[n] <= cut) near = true;
                    }
                }
                if (near) second.push(k);
            }
            toJudge = first.length + second.length;
            passBase = 0.5; passStart = judged; passCount = second.length;
            await judgePlaces(second);
        }
    } else {
        const all = new Array(count);
        for (let k = 0; k < count; k++) all[k] = k;
        await judgePlaces(all);
    }
    // The card's copy of the terrain is not needed after the first grid.
    gpu?.destroy();
    if (signal?.aborted) return {ok: false, reason: "Stopped"};
    if (!anyTerrain) return {ok: false, reason: "No elevation data in the search area"};
    for (const s of gpuSources) {
        gpuStats.calls += s.stats.calls; gpuStats.places += s.stats.places; gpuStats.ms += s.stats.ms;
        gpuStats.overflow += s.stats.overflow; gpuStats.failed ??= s.stats.failed;
    }
    top.sort((a, b) => a.cost - b.cost);
    top.length = Math.min(top.length, topLimit);
    let places = top;
    const grid = {east: new Float32Array(count), north: new Float32Array(count), cost: gridCost};
    for (let k = 0; k < count; k++) { grid.east[k] = coords[2 * k]; grid.north[k] = coords[2 * k + 1]; }
    spec.onGrid?.({stage: "progress"});
    lap("grid");

    const pickBest = (from, howMany, apart) => {
        const sorted = [...from].sort((a, b) => a.cost - b.cost);
        const out = [];
        for (const p of sorted) {
            if (out.length >= howMany) break;
            if (out.every((q) => Math.hypot(q.east - p.east, q.north - p.north) >= apart)) out.push(p);
        }
        return out;
    };

    /**
     * Judge the cells round `centres` (east, north pairs) again, as judge.scanCell with
     * `cellOptions`: on the workers when there are any, here otherwise. One result for each
     * cell, null where there is no terrain. Progress goes from `from` to `from + span`.
     */
    const judgeCells = async (centres, cellOptions, from, span) => {
        const n = centres.length / 2, out = new Array(n).fill(null);
        let done = 0;
        const report = () => progress(`Checking the best ${n} cells: ${done}/${n}`, from + span * done / Math.max(1, n));
        if (spec.gridRunner && n >= 24) {
            let ran = false;
            try {
                ran = await spec.gridRunner({
                    coords: centres, tauPx: tauCoarse, quick: false, setup, terrain, signal,
                    cells: {size: firstSpacing, ...cellOptions},
                    onBatch: async (offset, results) => {
                        for (let i = 0; i < results.length; i++) out[offset + i] = results[i];
                        done += results.length;
                        await report();
                    },
                });
            } catch {
                ran = false;
            }
            if (ran) return out;
            out.fill(null);
            done = 0;
        }
        for (let k = 0; k < n && !signal?.aborted; k++) {
            out[k] = judge.scanCell(centres[2 * k], centres[2 * k + 1], firstSpacing, tauCoarse, cellOptions);
            done++;
            if (Date.now() - lastYield > 40) {
                await report();
                lastYield = Date.now();
            }
        }
        return out;
    };

    // A COARSE grid or a WIDE search (SOLVE_DEFAULTS.coarseSpacing, wideCells). 1b: the best
    // cells are judged again more closely, on the same terrain, in both views. 1c: fine near
    // ground round the best of those, and they are judged once more on it with all the ground.
    // The finer grids go on from the best places of 1c.
    let recheckStats = null;
    if (asCells && places.length) {
        const order = [];
        for (let k = 0; k < count; k++) if (gridCost[k] === gridCost[k]) order.push(k);
        order.sort((a, b) => gridCost[a] - gridCost[b]);
        const chosen = order.slice(0, o.recheckCells);
        const centres = new Float64Array(2 * chosen.length);
        chosen.forEach((k, i) => { centres[2 * i] = coords[2 * k]; centres[2 * i + 1] = coords[2 * k + 1]; });
        const from = 0.05 + gridShare * gridScale;
        const checked = await judgeCells(centres, {near: cellNear, steps: o.recheckSteps, highSteps: o.recheckHighSteps},
            from, gridShare * (0.95 - gridScale));
        if (signal?.aborted) return {ok: false, reason: "Stopped"};
        lap("cells");
        const ranked = [];
        for (let i = 0; i < checked.length; i++) if (checked[i]?.poses.length) ranked.push({i, place: checked[i]});
        ranked.sort((a, b) => a.place.cost - b.place.cost);
        leader = null;
        showLeader(ranked[0]?.place, true);

        const best = ranked.slice(0, o.detailCells);
        await progress("Loading terrain detail", 0.05 + gridShare * 0.95);
        await plan.prepare({
            ...searchStage, cameras: best.map(({i}) => ({east: centres[2 * i], north: centres[2 * i + 1]})),
            nearRadius: Math.max(150, firstSpacing),
            heightAccuracy: o.detailHeightAccuracy, maxTiles: o.detailMaxTiles,
            progress: (text) => progress(text, 0.05 + gridShare * 0.95),
        });
        if (signal?.aborted) return {ok: false, reason: "Stopped"};
        terrain = plan.terrain;
        judge.setTerrain(terrain);
        lap("cellDetail");
        // All the ground now: the near ground is fine enough to be trusted. The best point of
        // 1b is tried again, as well as the points of 1b.
        const finals = [];
        for (const [done, {i, place}] of best.entries()) {
            const again = judge.scanCell(centres[2 * i], centres[2 * i + 1], firstSpacing, tauCoarse, {
                steps: o.recheckSteps, highSteps: o.recheckHighSteps, extra: [[place.east, place.north]],
            });
            if (again?.poses.length) finals.push(again);
            if (Date.now() - lastYield > 40) {
                await progress(`Checking the best ${best.length} cells on finer terrain`, 0.05 + gridShare * (0.95 + 0.05 * done / best.length));
                if (signal?.aborted) return {ok: false, reason: "Stopped"};
                lastYield = Date.now();
            }
        }
        places = finals.length ? finals : best.map(({place}) => place);
        leader = null;
        showLeader(pickBest(places, 1, 0)[0], true);
        recheckStats = {
            coarse, cellsChecked: chosen.length, cellsOnDetail: best.length, cellNear,
            bestAfterCheck: ranked[0]?.place.cost ?? null,
        };
        lap("cellFinal");
    } else if ((wide || quick) && places.length) {
        // A wide search judged every place on one coarse level of terrain. Now that the places
        // worth a closer look are known, the terrain round THEM is brought to the detail that a
        // small search has from the start, and they are judged again on it.
        // (More leaders than the finer grids will take: the quick judgement ranks roughly.)
        const leaders = pickBest(places, o.keep * 2, spacing * 0.9);
        if (wide) {
            await progress("Loading terrain detail", 0.05 + gridShare);
            await plan.prepare({
                ...searchStage, cameras: leaders.slice(0, o.keep).map((p) => ({east: p.east, north: p.north})),
                nearRadius: Math.max(150, spacing),
                progress: (text) => progress(text, 0.05 + gridShare),
            });
            if (signal?.aborted) return {ok: false, reason: "Stopped"};
            terrain = plan.terrain;
            judge.setTerrain(terrain);
        }
        for (const p of leaders) {
            const again = judge.scan(p.east, p.north, tauCoarse);
            if (again) { p.cost = again.cost; p.poses = again.poses; }
        }
        places = leaders;
        lap("leaders");
    }

    // --- 2. Finer grids round the best places. --------------------------------------------
    const refineFrom = 0.05 + gridShare + (wide ? 0.02 : 0);
    const refineShare = wide ? 0.05 : 0.2;
    let tau = tauCoarse;
    for (let level = 0; level < o.refineLevels && spacing > 1.5; level++) {
        const parents = pickBest(places, o.keep, spacing * 0.9);
        spacing /= 2;
        tau = Math.max(tauFine, tau * 0.7);
        spec.onGrid?.({stage: "refine", level, spacing, parents: parents.map((q) => [q.east, q.north])});
        const next = [...parents];
        for (const parent of parents) {
            for (const [di, dj] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
                const east = parent.east + di * spacing, north = parent.north + dj * spacing;
                if (Math.hypot(east, north) > radius + spacing) continue;
                if (next.some((q) => Math.abs(q.east - east) < 0.01 && Math.abs(q.north - north) < 0.01)) continue;
                const place = judge.follow(east, north, tau, parent.poses.slice(0, 3));
                if (place) next.push(place);
            }
            if (Date.now() - lastYield > 40) {
                await progress(`Refining, ${spacing.toFixed(0)} m grid`, refineFrom + refineShare * (level + 1) / o.refineLevels);
                if (signal?.aborted) return {ok: false, reason: "Stopped"};
                lastYield = Date.now();
            }
        }
        // The parents were scored at the looser tolerance; score them again to compare fairly.
        for (const parent of parents) {
            const again = judge.follow(parent.east, parent.north, tau, parent.poses.slice(0, 3));
            if (again) { parent.cost = again.cost; parent.poses = again.poses; }
        }
        places = next;
        // The leader is whoever is best at THIS tolerance: scores at two tolerances do not compare.
        leader = null;
        showLeader(pickBest(places, 1, 0)[0], true);
    }
    lap("refine");

    // --- 3. Finer terrain where the finalists look, then Nelder-Mead. ---------------------
    // The finalists are the best place of each DIFFERENT answer: a place whose best pose has
    // the heading and lens of a finalist already chosen is the same answer again.
    const samePose = (p, q) => Math.abs(wrap180(p.azDeg - q.azDeg)) < 3 && Math.abs(Math.log(p.f / q.f)) < 0.08;
    const finalists = [];
    for (const p of [...places].sort((a, b) => a.cost - b.cost)) {
        if (finalists.length >= o.finalists) break;
        if (!p.poses.length) continue;
        if (finalists.every((q) => !samePose(q.poses[0], p.poses[0]))) finalists.push(p);
    }
    if (!finalists.length) return {ok: false, reason: "No camera in the search area matches the skyline"};
    const candidates = pickBest(places, 8, Math.max(spacing * 2, radius / 20)).map((p) => ({
        east: p.east, north: p.north, cost: p.cost,
        azDeg: wrap360(p.poses[0].azDeg), elDeg: p.poses[0].elDeg, vfovDeg: vfovFromFocal(p.poses[0].f, H), focalPx: p.poses[0].f,
    }));
    const best0 = finalists[0].poses[0];
    const fitFrom = refineFrom + refineShare;
    const fitShare = 1 - fitFrom;
    await progress("Loading terrain detail", fitFrom);
    await plan.prepare({
        cameras: finalists.map((p) => ({east: p.east, north: p.north})),
        heightAboveGround,
        // What the skyline is known to, at the focal length found.
        anglePerPixel: Math.atan((skyline.precision ?? skyline.work.scale) / best0.f),
        maxZoom: spec.maxZoom ?? 14,
        nearRadius: Math.max(100, spacing * 2),
        sector: finalists.length === 1 || finalists.every((p) => Math.abs(wrap180(p.poses[0].azDeg - best0.azDeg)) < 20)
            ? {azDeg: best0.azDeg, halfDeg: Math.min(180, drawSpan(best0) + 12)} : null,
        marginDeg: 0.75, heightAccuracy: o.fitHeightAccuracy, refractionK, signal,
        progress: (text) => progress(text, fitFrom + 0.1 * fitShare),
    });
    if (signal?.aborted) return {ok: false, reason: "Stopped"};
    terrain = plan.terrain;
    judge.setTerrain(terrain);
    lap("detail");

    const solved = [];
    const walk = [];        // the first finalist's walk along its line of sight, for diagnosis
    let fineProfile = null;
    // Ridges in front of the horizon are used only when the picture came with its edge map
    // and the position is being searched for.
    const useInterior = radius > 0 && o.interiorWeight > 0 && !!skyline.work?.edge;
    const baseline = useInterior ? interiorBaseline(skyline, o.interiorReach) : 0;
    // The tolerance of each point from the range of its ridge: see fitRangeHeight.
    const fitRange = o.fitRangeHeight > 0 ? {metres: o.fitRangeHeight, maxPx: o.fitRangeCap * tauFine} : null;
    // The same tolerances, for the cost that puts the answers in order.
    const rankRange = fitRange && {...fitRange, credit: true};
    const fineOptions = {
        tauPx: tauFine, below: o.belowPenalty, freeRoll: free.roll, rollCentre: prior.rollDeg, rollHalf: o.rollSearch,
        freeFocal: free.fov, fMin, fMax, maxEvaluations: 220, range: fitRange,
    };
    // The ground near the camera, which the skyline ignores (minDist), for what it would hide
    // of the view just below the skyline: see obscuredWeight.
    const useObscured = o.obscuredWeight > 0 || o.nearAboveWeight > 0;
    const nearCost = (fit) => o.obscuredWeight * Math.max(0, fit.obscured - o.obscuredFree) + o.nearAboveWeight * fit.nearAbove;
    // The second term of rankCost: the same pose at a looser tolerance (see rankLooseFactor).
    const looseCost = (fit) => o.rankLooseWeight > 0
        ? o.rankLooseWeight * scorePose(fineS, fineProfile, fit.azDeg, fit.elDeg, fit.rollDeg, fit.f, o.rankLooseFactor * tauFine, o.belowPenalty)
        : 0;
    let nearProfile = null;
    // The horizon for a place: only the bearings the picture can see, finely stepped.
    const horizonFor = (east, north, around) => {
        const cam = cameraOnGround(terrain, east, north, heightAboveGround);
        if (!cam) return null;
        const half = Math.min(180, poseSpan(around, fineS) + 8);
        const step = Math.max(0.01, Math.min(0.25, Math.atan(tauFine / around.f) / DEG / 2));
        const full = half >= 180;
        const count = full ? Math.round(360 / step) : Math.round(2 * half / step) + 1;
        const ring = {azStartDeg: full ? 0 : around.azDeg - half, azStepDeg: full ? 360 / count : step, count};
        fineProfile = computeHorizon(terrain, cam, {...ring, minDist: o.minDist, maxDist, refractionK, crests: useInterior}, fineProfile);
        if (useObscured) {
            nearProfile = computeHorizon(terrain, cam, {
                ...ring, minDist: o.obscuredFrom, maxDist: Math.min(maxDist, o.obscuredTo), refractionK,
            }, nearProfile);
        }
        return fineProfile;
    };
    // The best pose at a place, with what it costs: the skyline cost, less a little for
    // each ridge in front of the horizon that falls on an edge of the picture, and more for
    // the part of the view that the ground near the camera would hide, and much more where
    // that ground rises above the skyline (see nearAboveWeight).
    const fitAt = (east, north, from, tauPx) => {
        const P = horizonFor(east, north, from);
        if (!P) return null;
        const fit = refineOrientation(fineS, P, from, {...fineOptions, tauPx});
        fit.interior = useInterior
            ? interiorSupport(skyline, P, fit.azDeg, fit.elDeg, fit.rollDeg, fit.f, baseline, o.interiorReach, projection) : 0;
        const near = {abovePx: tauFine, above: 0};
        fit.obscured = useObscured
            ? obscuredShare(fineS, nearProfile, fit.azDeg, fit.elDeg, fit.rollDeg, fit.f, H, o.obscuredBand, projection, near) : 0;
        fit.nearAbove = near.above;
        fit.total = fit.cost - o.interiorWeight * fit.interior + nearCost(fit);
        return fit;
    };

    /**
     * The final fit from one place: the best pose there, then the walk along the line of
     * sight (where the ridges in front can choose a place on it), then Nelder-Mead over the
     * place. Stage 3 runs it on each finalist, and stage 4 again on each answer it checks.
     *
     * @param {object}   place     {east, north, poses: [pose]}
     * @param {object}   how
     * @param {number}   how.startTau  tolerance of the first fit at the place, pixels
     * @param {number}   how.reach     how far the walk goes each way, metres
     * @param {boolean}  how.lead      the leading finalist: its walk is kept, and it is drawn
     * @param {function} how.report    async (part of this place's work done, 0 to 1)
     * @returns {Promise<object|null|string>} the answer, null when no camera fits, or STOPPED
     */
    const STOPPED = "stopped";
    const fitPlace = async (place, {startTau, reach, lead, report}) => {
        let pose = {...place.poses[0]};
        let east = place.east, north = place.north;
        let walkSpread = null;
        // Loosen, then tighten: the grid pose was fitted at a looser tolerance.
        const first = fitAt(east, north, pose, startTau);
        if (first) pose = first;
        if (useInterior) {
            // The skyline leaves the camera free to slide along its own line of sight, so
            // that line is walked from end to end of the search area before the fine search
            // starts, and the fine search starts from the best place on it.
            // (A few kilometres of it at most: the slide is a local matter, however wide
            // the search was.)
            const sa = Math.sin(pose.azDeg * DEG), ca = Math.cos(pose.azDeg * DEG);
            const stride = Math.max(spacing * 2, reach / 40);
            let bestTotal = Infinity, bestAt = null, from = pose;
            const steps = [];
            for (let along = -reach; along <= reach; along += stride) {
                const e = place.east + along * sa, n = place.north + along * ca;
                if (Math.hypot(e, n) > radius) continue;
                const fit = fitAt(e, n, pose, tauFine);
                if (!fit) continue;
                steps.push({along, cost: fit.cost});
                if (lead) walk.push({along, cost: fit.cost, interior: fit.interior, vfovDeg: vfovFromFocal(fit.f, H)});
                if (fit.total < bestTotal) { bestTotal = fit.total; bestAt = [e, n]; from = fit; }
            }
            if (bestAt) { east = bestAt[0]; north = bestAt[1]; pose = from; }
            // How loose the position is: how far along the line the skyline cost stays
            // within a quarter of its least. The same walk is made whatever the radius of
            // the search, so this figure does not depend on it.
            let least = 0;
            for (let i = 1; i < steps.length; i++) if (steps[i].cost < steps[least].cost) least = i;
            if (steps.length) {
                const limit = steps[least].cost * 1.25 + 0.005;
                let lo = least, hi = least;
                while (lo > 0 && steps[lo - 1].cost <= limit) lo--;
                while (hi < steps.length - 1 && steps[hi + 1].cost <= limit) hi++;
                walkSpread = Math.max(steps[least].along - steps[lo].along, steps[hi].along - steps[least].along) + stride / 2;
            }
            if (lead) showLeader({east, north, cost: -1, poses: [pose]}, true);
            await report(0.5);
            if (signal?.aborted) return STOPPED;
        }
        if (radius > 0) {
            // Outer search over the place; the inner search runs afresh at each place tried.
            const outer = nelderMead((p) => {
                if (Math.hypot(p[0], p[1]) > radius + spacing) return 1e9;
                const fit = fitAt(p[0], p[1], pose, tauFine);
                return fit ? fit.total : 1e9;
            }, [east, north], [Math.max(1, spacing), Math.max(1, spacing)],
            {maxEvaluations: 70, tolerance: Math.min(0.2, 1 / Math.max(1, spacing))});
            east = outer.x[0]; north = outer.x[1];
        }
        const last = fitAt(east, north, pose, tauFine);
        if (!last) return null;
        const stats = {cost: 0, inliers: 0, rms: 0};
        scorePose(fineS, fineProfile, last.azDeg, last.elDeg, last.rollDeg, last.f, tauFine, o.belowPenalty, stats, fitRange);
        // The cost that puts this answer in order among the others (see rankCost), with the
        // part of the picture that the ground near the camera hides or rises above (see
        // obscuredWeight and nearAboveWeight).
        const rankCost = scorePose(fineS, fineProfile, last.azDeg, last.elDeg, last.rollDeg, last.f, tauFine, o.belowPenalty, null, rankRange)
            + nearCost(last) + looseCost(last);
        return {east, north, ...last, inliers: stats.inliers, rms: stats.rms, rankCost, walkSpread};
    };

    for (let k = 0; k < finalists.length; k++) {
        const report = (part) => progress(`Fitting ${k + 1}/${finalists.length}`,
            fitFrom + fitShare * (0.1 + 0.9 * (k + part) / finalists.length));
        const fit = await fitPlace(finalists[k], {
            startTau: Math.max(tauFine, tau), reach: Math.min(2 * radius, o.walkReach), lead: k === 0, report,
        });
        if (fit === STOPPED) return {ok: false, reason: "Stopped"};
        if (!fit) continue;
        solved.push(fit);
        await report(1);
        if (signal?.aborted) return {ok: false, reason: "Stopped"};
    }
    if (!solved.length) return {ok: false, reason: "The fit did not find a camera"};

    // Ranked on the skyline alone: the ridges choose a place for an answer, not the answer.
    // The order is by rankCost, which does not let an answer gain from its own looser
    // tolerance (see SOLVE_DEFAULTS).
    //
    // Two finalists with the same heading and focal length are ONE answer found from two
    // starts, a little apart: a far skyline says little about where along the view the
    // camera stands. They are merged, and how far apart they ended is reported as the
    // uncertainty of the position. Only an answer that looks another way, or through
    // another lens, is offered as an alternative.
    const sameAnswer = (p, q) => Math.abs(wrap180(p.azDeg - q.azDeg)) < 3 && Math.abs(Math.log(p.f / q.f)) < 0.08;
    const rank = (list) => {
        const distinct = [];
        for (const s of [...list].sort((a, b) => a.rankCost - b.rankCost)) {
            const twin = distinct.find((d) => sameAnswer(d, s));
            if (!twin) { distinct.push({...s, spread: 0}); continue; }
            twin.spread = Math.max(twin.spread, Math.hypot(s.east - twin.east, s.north - twin.north));
        }
        // Where the line of sight was walked, the walk says how loose the position is. Where it
        // was not, the grid does: every place that scored nearly as well as the best with the
        // same heading and lens.
        for (const d of distinct) {
            if (d.walkSpread !== null && d.walkSpread !== undefined) { d.spread = Math.max(d.spread, d.walkSpread); continue; }
            const twins = places.filter((p) => p.poses.length && sameAnswer(p.poses[0], d));
            if (!twins.length) continue;
            const floor = Math.min(...twins.map((p) => p.cost));
            for (const p of twins) {
                if (p.cost <= floor * 1.05) d.spread = Math.max(d.spread, Math.hypot(p.east - d.east, p.north - d.north));
            }
        }
        return distinct;
    };
    let ranked = rank(solved);
    lap("fit");

    // --- 4. A finer survey where the answers look, and the fit again. -----------------------
    let fine = null;
    // The terrain of the tiles alone. Stage 4 does not change it (see the plan's useTiles), so
    // an answer that was not fitted on the survey is described and drawn on the ground that it
    // was scored on.
    const tileTerrain = terrain;
    if (spec.fineTerrain) {
        try {
            const result = await checkOnSurvey();
            if (result === STOPPED) return {ok: false, reason: "Stopped"};
        } finally {
            spec.fineTerrain.release?.();
        }
    }

    /**
     * Stage 4. The answers that compete with the best, where the survey covers them, are
     * fitted again on the survey, with the camera free to move a little; then all the answers
     * are ranked again. An answer the survey does not cover keeps its cost from the tiles, and
     * says so (fineCheck null): a cost on the survey and a cost on the tiles are not alike.
     */
    async function checkOnSurvey() {
        const source = spec.fineTerrain;
        const fineFrom = 1 - fineShare;
        // The least plain cost, which need not be the first answer's (that is ranked on rankCost).
        const lead = Math.min(...ranked.map((s) => s.cost));
        const checked = ranked.filter((s) => {
            if (s.cost > lead * o.fineCostRatio) return false;
            const cam = cameraOnGround(terrain, s.east, s.north, heightAboveGround);
            return !!cam && source.covers(cam.lat, cam.lon);
        });
        fine = {source: source.name, answers: ranked.length, checked: checked.length, refitted: 0, partial: 0, far: 0, tiles: 0, reason: null};
        if (!checked.length) {
            fine.reason = "no answer that competes with the best is where the survey is";
            return null;
        }
        // The tiles each answer needs, until the limit: the ground the camera can move over,
        // then the ground that makes its skyline, nearest first.
        const needs = checked.map((s) => surveyTilesFor(s));
        let room = o.fineMaxTiles;
        const groups = needs.map((need) => {
            const tiles = [...need.camera, ...need.crests].slice(0, Math.max(0, room));
            room -= tiles.length;
            return {tiles};
        });
        await report(`Loading ${source.name}`, fineFrom);
        const got = await source.load({
            groups, signal,
            progress: (text, part) => report(text, fineFrom + 0.5 * fineShare * Math.min(1, Math.max(0, part))),
        });
        if (signal?.aborted) return STOPPED;
        Object.assign(fine, got.stats ?? {}, {tiles: got.tiles.length, reason: got.reason ?? null});
        lap("survey");
        // Why an answer was not fitted again, in `reason` when the source gave none.
        const explain = () => {
            if (fine.reason) return;
            const parts = [];
            if (fine.partial) parts.push(`${fine.partial} got less than ${Math.round(o.fineMinCover * 100)}% of the survey they need`);
            if (fine.far) parts.push(`${fine.far} have no skyline within ${o.fineMaxRange / 1000} km`);
            if (parts.length) fine.reason = `${parts.join("; ")}: these keep their scores from the tiles`;
        };
        if (!got.tiles.length) {
            fine.partial = checked.length;
            explain();
            return null;
        }
        plan.useTiles(got.tiles);
        terrain = plan.terrain;
        judge.setTerrain(terrain);

        // Only an answer whose camera ground and crests the survey covers is fitted again.
        // (A server that stopped answering, a limit on the requests, or the edge of the survey
        // can leave part of what an answer needs on the tiles.)
        const keyOf = (id) => `${id.z}/${id.x}/${id.y}`;
        const loaded = new Set(got.tiles.map(keyOf));
        const cover = (ids) => ids.filter((id) => loaded.has(keyOf(id))).length / Math.max(1, ids.length);
        const refits = [];
        for (let i = 0; i < checked.length; i++) {
            const need = needs[i];
            // All of its skyline is past the survey's reach: a fit on the survey would move
            // only the camera's height, and give a score of neither kind.
            if (!need.crests.length) { fine.far++; continue; }
            // Less than nearly all of it, none included (the limit on the tiles, or requests
            // that failed).
            if (Math.min(cover(need.camera), cover(need.crests)) < o.fineMinCover) { fine.partial++; continue; }
            const s = checked[i];
            const share = (part) => report(`Fitting on ${source.name} ${i + 1}/${checked.length}`,
                fineFrom + fineShare * (0.5 + 0.5 * (i + part) / checked.length));
            const fit = await fitPlace({east: s.east, north: s.north, poses: [s]}, {
                startTau: tauFine, reach: Math.min(2 * radius, o.fineWalkReach), lead: false, report: share,
            });
            if (fit === STOPPED) return STOPPED;
            if (!fit) continue;
            fit.fineCheck = {costBefore: s.cost, inliersBefore: s.inliers, tiles: got.groups[i].tiles};
            refits.push({from: s, fit});
            fine.refitted++;
            await share(1);
            if (signal?.aborted) return STOPPED;
        }
        explain();
        // A cost on the survey is compared only with another cost on the survey. The answers
        // fitted again are put in order among themselves, in the places that they had; every
        // other answer keeps its place.
        if (refits.length) {
            const slots = refits.map((r) => ranked.indexOf(r.from));
            ranked = placeInSlots(ranked, slots, rank(refits.map((r) => r.fit)));
        }
        lap("surveyFit");
        return null;
    }

    /**
     * The survey tiles that one answer needs, as {camera, crests}, each [{z, x, y}]: the ground
     * under the camera as far as the fit can move it, at one level below the finest; and the
     * crests that make its skyline out to fineMaxRange, each at the level its range needs (the
     * plan's rule 1: a post about one picture pixel apart there), nearest first.
     */
    function surveyTilesFor(s) {
        const camera = plan.tilesNear(s.east, s.north, o.fineWalkReach + 100, o.fineMaxZoom - 1);
        const ids = new Map();
        const put = (list) => { for (const id of list) ids.set(`${id.z}/${id.x}/${id.y}`, id); };
        const cam = cameraOnGround(terrain, s.east, s.north, heightAboveGround);
        if (!cam) return {camera, crests: []};
        const half = Math.min(180, poseSpan(s, fineS) + 4);
        const count = 401;
        const P = computeHorizon(terrain, cam, {
            azStartDeg: s.azDeg - half, azStepDeg: 2 * half / (count - 1), count, minDist: o.minDist, maxDist, refractionK,
        });
        const angle = Math.atan((skyline.precision ?? skyline.work.scale) / s.f);
        const crests = [];
        for (let k = 0; k < P.count; k++) {
            const d = P.dist[k];
            if (d > 0 && d <= o.fineMaxRange) crests.push([d, (P.azStartDeg + k * P.azStepDeg) * DEG]);
        }
        crests.sort((a, b) => a[0] - b[0]);
        const seen = new Set();
        for (const [d, az] of crests) {
            const z = Math.max(o.fineMinZoom, Math.min(o.fineMaxZoom, Math.floor(Math.log2(plan.pixelSize(0) / (d * angle)))));
            const east = s.east + d * Math.sin(az), north = s.north + d * Math.cos(az);
            // Many crests fall in the same place: a quarter of a tile tells tiles apart.
            const q = plan.pixelSize(z) * 64;
            const key = `${z}:${Math.round(east / q)}:${Math.round(north / q)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            // A little round the crest, as the camera moves: the crest moves along the ridge.
            put(plan.tilesNear(east, north, Math.max(80, 0.04 * d), z));
        }
        return {camera, crests: [...ids.values()]};
    }

    // Each answer on the ground it was scored on: the survey's, or the tiles'.
    const groundOf = (s) => (s.fineCheck ? terrain : tileTerrain);
    const describe = (s) => {
        const cam = cameraOnGround(groundOf(s), s.east, s.north, heightAboveGround);
        const lla = plan.frame.toLLA(s.east, s.north, cam.groundUp);
        return {
            lat: cam.lat, lon: cam.lon,
            groundHeight: lla[2], height: cam.height, heightAboveGround,
            east: s.east, north: s.north,
            azDeg: wrap360(s.azDeg), elDeg: s.elDeg, rollDeg: s.rollDeg, vfovDeg: vfovFromFocal(s.f, H),
            // The focal length in pixels: with a projection, the lens's own (vfovDeg is then
            // only the pinhole of the same focal length).
            focalPx: s.f,
            cost: s.cost, inliers: s.inliers, rmsPx: s.rms,
            // The cost that put the answers in order (see rankCost in SOLVE_DEFAULTS).
            rankCost: s.rankCost,
            // How far the ridges in front of the horizon fall on edges of the picture, above
            // what chance gives: 0 is no support (or none to judge by), up to about 0.5.
            interior: s.interior ?? 0,
            // The part of the view just below the skyline that the ground near the camera would
            // hide, 0 to 1 (see obscuredShare).
            obscured: s.obscured ?? 0,
            // The share of the skyline under the top of the ground near the camera: where the
            // picture would show that ground as its skyline (see nearAboveWeight).
            nearAbove: s.nearAbove ?? 0,
            // How far away a place scores about as well: the looseness of the position, metres.
            positionSpread: s.spread ?? 0,
            // Stage 4: {costBefore, inliersBefore, tiles} when the answer was fitted again on a
            // finer survey, null when it was not.
            fineCheck: s.fineCheck ?? null,
        };
    };
    // The horizon as each answer sees it, in picture pixels, for drawing over the picture.
    const drawHorizon = (s, into) => {
        const ground = groundOf(s);
        const cam = cameraOnGround(ground, s.east, s.north, heightAboveGround);
        const half = Math.min(180, drawSpan(s) + 3);
        const count = Math.min(4000, Math.max(200, Math.round(2 * W / skyline.work.scale)));
        const drawn = computeHorizon(ground, cam, {
            azStartDeg: s.azDeg - half, azStepDeg: 2 * half / (count - 1), count, minDist: o.minDist, maxDist, refractionK,
        });
        const curve = projectHorizon(drawn, into, W, H, projection);
        let near = Infinity, far = 0;
        for (let k = 0; k < drawn.count; k++) {
            if (drawn.dist[k] < near) near = drawn.dist[k];
            if (drawn.dist[k] > far) far = drawn.dist[k];
        }
        into.horizon = {x: curve.x, y: curve.y};
        into.horizonRange = {min: near, max: far};
        return into;
    };
    const answers = ranked.map((s) => drawHorizon(s, describe(s)));
    const best = answers[0];
    spec.onGrid?.({stage: "done", east: best.east, north: best.north, spread: best.positionSpread});

    return {
        ok: true,
        /** The camera found: lat, lon, heights in metres above the ellipsoid, and the pose. */
        ...best,
        /** How far the answer is from the centre of the search, metres. */
        moved: Math.hypot(best.east, best.north),
        /** The other finalists, best first, each in the same form as the answer. A second
         *  answer nearly as good as the first is a warning that the skyline is ambiguous. */
        others: answers.slice(1),
        /** Every place of the first grid and its score, for a picture of the search:
         *  {east, north, cost} as arrays. The cost is NaN where there was no terrain. */
        grid,
        /** The best places after the finer grids, before the final fit. */
        candidates,
        /** The best answer's walk along its line of sight: [{along, cost, interior, vfovDeg}]. */
        walk,
        stats: {
            places: judge.evaluated + (pooled ? judged : 0), firstGrid: count, firstGridJudged: judged, firstPassBest, gridSpacing: firstSpacing, workers,
            // Stages 1b and 1c, for a coarse grid or a wide search: {coarse (the grid was coarse:
            // open views), cellsChecked, cellsOnDetail, cellNear (null without open views),
            // bestAfterCheck}, or null.
            recheck: recheckStats,
            wide, milliseconds: Date.now() - started, timing: (lap("fit"), timing),
            // The first grid's horizons on the graphics card: {used, calls, places, ms,
            // overflow (places made on the processor instead), failed, megabytes}, or null
            // when no card was offered.
            gpu: spec.gpuHorizon ? gpuStats : null,
            // Stage 4: {source, answers, checked, refitted, partial, far, tiles, reason, ...the
            // source's own figures}, or null when no survey was offered.
            fine,
            focalCandidates: focals.length, ringStepDeg: ringStep, tiles: plan.tileCounts(),
            // The level that searchTerrainMetres asked for: {zoom, metres, tiles, limited}.
            searchDetail,
            // fineMax: the most that the tolerance from the range gives a near ridge.
            tolerancePx: {coarse: tauCoarse, fine: tauFine, fineMax: fitRange ? fitRange.maxPx : tauFine, slide: slidePx},
            skyline: {relief: scanS.relief, slope: scanS.slope, runs: scanS.runs.length},
        },
    };
}
