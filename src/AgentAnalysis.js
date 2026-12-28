import {GlobalDateTimeNode, NodeMan, Sit, TrackManager} from "./Globals";
import {selectedCameraIndex, videoForCamera} from "./CameraContext";
import {ECEFToLLAVD_radii} from "./LLA-ECEF-ENU";
import {getAzElFromPositionAndForward} from "./SphericalMath";
import {sanitizeLabelForPrompt} from "./PromptSafety";
import {isServerless} from "./configUtils";

export function frameRange({startFrame = 0, endFrame = Sit.frames - 1, stride = 1}, frames, limit = 100) {
    if (![startFrame, endFrame, stride, frames].every(Number.isSafeInteger)
        || startFrame < 0 || endFrame < startFrame || endFrame >= frames || stride < 1) {
        throw new Error("Use inclusive zero-based frames from 0 to " + (frames - 1) + " and a positive integer stride.");
    }
    const count = Math.floor((endFrame - startFrame) / stride) + 1;
    if (count > limit) throw new Error("At most " + limit + " samples. Narrow the interval or use stride >= "
        + Math.ceil((endFrame - startFrame + 1) / limit) + ".");
    return Array.from({length: count}, (_, i) => startFrame + i * stride);
}

function trackFor(id) {
    const track = typeof id === "string" && id && TrackManager?.get(id, false)?.trackNode;
    if (!track) throw new Error("Choose a current track ID from listTracks.");
    return track;
}

const finiteVector = p => p && [p.x,p.y,p.z].every(Number.isFinite);
const timeAt = frame => GlobalDateTimeNode.frameToDate(frame).toISOString();

// Ignore known extrapolation, even when the view is configured to draw it.
function dataSpan(node) {
    for (let depth = 0; node && depth < 8; depth++) {
        if (node.getDataFrameSpan) return node.getDataFrameSpan();
        node = node.inputs?.[node.choice] ?? node.in?.source ?? node.in?.track;
    }
}

function positionAt(node, frame) {
    if (node.frames > 1 && frame >= node.frames) return null;
    const sample = node.getValue(frame);
    const span = dataSpan(node);
    if (span === null || (span && (frame < span.first || frame > span.last))) return null;
    return !sample?.unobserved && !sample?.hidden && finiteVector(sample?.position) ? sample.position : null;
}

export function sampleTrack(input) {
    const track = trackFor(input.id);
    const other = input.otherId === undefined ? null : trackFor(input.otherId);
    const frames = frameRange(input, Sit.frames);
    let previous, closest = null;
    const skipped = [], rows = [];
    for (const frame of frames) {
        const p = positionAt(track, frame);
        const q = other && positionAt(other, frame);
        if (!p || (other && !q)) {
            skipped.push(frame);
            previous = null;
            continue;
        }
        const {x:latDeg, y:lonDeg, z:heightHAEM} = ECEFToLLAVD_radii(p);
        if (![latDeg,lonDeg,heightHAEM].every(Number.isFinite)) {
            skipped.push(frame);
            previous = null;
            continue;
        }
        const utc = timeAt(frame);
        const row = {frame, utc, latDeg, lonDeg, heightHAEM};
        if (previous) {
            const seconds = (frame - previous.frame) * (Sit.simSpeed ?? 1) / Sit.fps;
            if (seconds > 0) row.intervalSpeedMps = p.distanceTo(previous.p) / seconds;
        }
        previous = {frame, p:p.clone()};
        if (q) {
            row.rangeM = p.distanceTo(q);
            if (row.rangeM > 0) [row.bearingDeg, row.elevationDeg] = getAzElFromPositionAndForward(p, q.clone().sub(p));
            if (!closest || row.rangeM < closest.rangeM) closest = {frame, utc, rangeM:row.rangeM};
        }
        rows.push(row);
    }
    if (!rows.length) throw new Error("No valid positions in this interval. Check track coverage.");
    return {requested:frames.length, valid:rows.length, skipped, rows, ...(other ? {closest} : {}),
        basis:"Scene track values, possibly interpolated or held. Speed and separation use straight ECEF chords. Minimum over sampled frames only."};
}

// Mirror the Traverse Analysis input. Never substitute the live view camera for
// a missing measured or derived sight line.
export function analysisLOS() {
    return NodeMan.get("JetLOS", false) ?? NodeMan.get("LOSTraverseConstantAirSpeed", false)?.in?.LOS;
}

function rays(input, limit) {
    const node = analysisLOS();
    if (!node?.frames) throw new Error("Select a line of sight in Traverse Analysis first.");
    const frames = frameRange(input, Math.min(node.frames, Sit.frames), limit);
    const samples = frames.map(frame => {
        const ray = node.v(frame);
        if (ray?.unobserved || !finiteVector(ray?.position) || !finiteVector(ray.heading)
            || !ray.heading.lengthSq()) return null;
        return {frame, utc:timeAt(frame), position:ray.position.clone(), heading:ray.heading.clone().normalize()};
    });
    const valid = samples.filter(Boolean);
    if (!valid.length) throw new Error("No observed rays. Check point track gaps and frame range.");
    return {valid, coverage:{source:sanitizeLabelForPrompt(node.id), choice:sanitizeLabelForPrompt(node.choice ?? ""),
        requested:frames.length, observed:valid.length, firstUTC:valid[0].utc, lastUTC:valid.at(-1).utc,
        caution:"Verify time, camera and LOS source. A target-derived line cannot independently validate that target."}};
}

export function sampleSightLines(input) {
    const {valid, coverage} = rays(input, 100);
    return {...coverage, rows:valid.map(({frame, utc, position, heading}) => {
        const [azimuthDeg,elevationDeg] = getAzElFromPositionAndForward(position, heading);
        return {frame, utc, azimuthDeg, elevationDeg, originECEFM:position.toArray(), directionECEF:heading.toArray()};
    })};
}

export async function compareSightLines(input) {
    const {fitFixedDirection, fitFixedPoint} = await import("./TraverseAnalysis");
    const {valid, coverage} = rays(input, 4096);
    if (valid.length < 3) throw new Error("Use at least three observed frames.");
    // Both least-squares fits use positions and unit vectors only. A rotation
    // from ECEF to ENU would leave their angular errors unchanged.
    const data = {n:valid.length, S:valid.flatMap(r => r.position.toArray()), D:valid.flatMap(r => r.heading.toArray())};
    const direction = fitFixedDirection(data);
    const fixed = fitFixedPoint(data);
    const baselineM = Math.max(...valid.map(r => r.position.distanceTo(valid[0].position)));
    const measurable = baselineM > 0.01 && direction.errDeg > 0.0001 && Number.isFinite(fixed.distance);
    return {...coverage, baselineM, directionMeanErrorDeg:direction.errDeg,
        stationaryMeanErrorDeg:measurable ? fixed.errDeg : null, meanRangeM:measurable ? fixed.distance : null,
        interpretation:measurable ? "Compare angular residuals. Weak parallax can make the range unreliable."
            : "Insufficient baseline or angular change to estimate range."};
}

export async function compareSatellite(input) {
    if (isServerless) throw new Error("The dated LEO catalog requires the server.");
    const {valid, coverage} = rays(input, 100);
    const {findBestSatellite, loadLEOSatrecsForDate, satelliteECEF, satelliteSunlit} = await import("./SatelliteSearch");
    if (valid.length < 3) throw new Error("Use at least three observed frames.");
    const date = new Date(valid[0].utc);
    const sats = await loadLEOSatrecsForDate(date);
    const best = findBestSatellite(sats, {frames:valid.length, v:i => valid[i]}, i => new Date(valid[i].utc), 12);
    if (!best) throw new Error("No propagatable LEO candidate in the dated catalog.");
    return {...coverage, catalogDate:date.toISOString().slice(0,10), catalogSize:sats.length,
        comparedFrames:Math.min(12,valid.length), name:sanitizeLabelForPrompt(best.name), norad:best.satnum,
        epochJulian:best.satrec.jdsatepoch, meanAngularErrorDeg:best.errDeg,
        sunlitAtStart:satelliteSunlit(satelliteECEF(best.satrec,date),date),
        interpretation:"Nearest LEO candidate only. Even a poor match ranks first. Check residual against measurement uncertainty."};
}

export async function inspectVideoTiming() {
    const {analyzeTimelineValues} = await import("./analysis/MisbTimingStats");
    const camera = selectedCameraIndex();
    const video = videoForCamera(camera)?.videoData;
    const source = video?.source?.framePTSus ? video.source : video;
    const pts = source?.framePTSus;
    if (!pts?.length || source.framePTSFromPES === false) throw new Error("Select a video with recorded presentation timestamps.");
    const {intervals, gaps, ...summary} = analyzeTimelineValues(pts, {unitScale:1e6, label:"Source video PTS (microseconds)"});
    return {camera, ...summary, firstGaps:gaps.slice(0,10)};
}

export async function samplePointTrack(input) {
    const {pointTracks} = await import("./PointTrackRegistry");
    const {TRACK_FRAME} = await import("./PointTrackCoverage");
    if (!input.id) return {tracks:pointTracks.slice(0,100).map(t => ({
        id:sanitizeLabelForPrompt(t.trackId), name:sanitizeLabelForPrompt(t.trackName), points:t.trackedPositions.size,
    })), total:pointTracks.length};
    const t = pointTracks.find(t => t.trackId === input.id);
    if (!t) throw new Error("Call samplePointTrack with no arguments for current point track IDs.");
    const labels = Object.fromEntries(Object.entries(TRACK_FRAME).map(([k,v]) => [v,k]));
    const rows = frameRange(input,Sit.frames).map(frame => {
        const status = labels[t.frameStatus(frame)];
        const point = status !== "none" && status !== "hidden" && t.getRawInterpolatedPosition(frame);
        return {frame,status,...(point ? {x:point.x,y:point.y} : {})};
    });
    return {basis:"Original video pixels before smoothing",rows};
}

export async function projectVideoPixel({frame,x,y}) {
    const {videoPixelRay} = await import("./VideoPixelRay");
    const {extractFOV} = await import("./FOVUtils");
    const view = NodeMan.get("video",false);
    const width = view?.originalVideoWidth, height = view?.originalVideoHeight;
    if (!(x >= 0 && x < width && y >= 0 && y < height && frame >= 0 && frame < Sit.frames)) {
        throw new Error("Check frame and original pixel coordinates against the primary video.");
    }
    const los = NodeMan.get("JetLOSCameraCenter",false)?.getValueFrame(frame);
    const fov = NodeMan.get("fovSwitch",false);
    if (!los?.right || !los.up || !fov) throw new Error("Primary camera axes and field of view required.");
    const vfovDeg = extractFOV(fov.getValueFrame(frame));
    if (!(vfovDeg > 0 && vfovDeg < 180)) throw new Error("Need a rectilinear vertical FOV between 0 and 180 degrees.");
    const rotation = view.videoData?.effectiveRotation ?? 0;
    const ray = videoPixelRay(los,vfovDeg,x,y,width,height,rotation);
    const [azimuthDeg,elevationDeg] = getAzElFromPositionAndForward(los.position,ray);
    return {frame,utc:timeAt(frame),width,height,rotation,vfovDeg,azimuthDeg,elevationDeg,
        originECEFM:los.position.toArray(),directionECEF:ray.toArray(),projection:"Primary camera, rectilinear"};
}

export async function estimateTrackWind(input) {
    const {estimateWindFromConstantAirspeed} = await import("./WindFromConstantAirspeed");
    const frames = frameRange(input,Sit.frames,4096);
    const track = trackFor(input.id);
    const span = dataSpan(track);
    if (span === null || (span && (frames[0] < span.first || frames.at(-1) > span.last))) {
        throw new Error("Select an interval inside the recorded track.");
    }
    const fit = estimateWindFromConstantAirspeed(track,
        {startFrame:frames[0],endFrame:frames.at(-1),frameStep:input.stride ?? 1});
    if (!fit) throw new Error("Select at least four velocity samples across a turn to constrain both wind components.");
    return {...fit,assumption:"Constant true airspeed. Wind from degrees clockwise from north. Little heading variation makes the estimate unreliable. finalCostKnots measures airspeed scatter. Wind uncertainty is not estimated."};
}

export async function starFitStatus() {
    const {starAnalysisSummary} = await import("./starTrack/StarTrackerUI");
    return starAnalysisSummary();
}

export async function sampleMotion(input) {
    const {motionSamples} = await import("./CMotionAnalysisUI");
    return motionSamples(frameRange(input,Sit.frames));
}

// Use the graphs' own frame mappings, masks and decoded source. Opening the
// graphs is a separate action so a read cannot trigger a full video decode.
export async function sampleVideoStatistics(input) {
    const frames = frameRange(input,Sit.frames);
    const tonal = NodeMan.get("videoTonalGraph",false);
    const qp = NodeMan.get("videoQPGraph",false)?.qpResult();
    const noise = NodeMan.get("videoNoisePattern",false)?.job?.result;
    if (!tonal?.result && !qp && !noise) {
        throw new Error("Open Tonal Range, QP Graph or Noise Pattern Detection under Video first.");
    }
    const {displayIndexForFrame} = await import("./videoQP/VideoQPAnalysis");
    const {TONAL_FIELDS} = await import("./videoTonal/TonalStatistics");
    const video = NodeMan.get("video",false)?.videoData;
    const rows = frames.map(frame => {
        const index = displayIndexForFrame(video, frame);
        const row = {frame,displayIndex:index};
        if (tonal?.result?.counts?.[index]) {
            for (const field of TONAL_FIELDS) {
                const value = tonal.value(field,frame);
                if (Number.isFinite(value)) row[field] = value;
            }
        }
        if (Number.isFinite(qp?.mean[index])) {
            Object.assign(row,{meanQP:qp.mean[index],minQP:qp.min[index],maxQP:qp.max[index],picture:qp.pictureType[index]});
        }
        return row;
    });
    const progress = r => r && ({complete:r.complete,done:r.done,frames:r.frames,failed:!!r.error});
    return {tonal:progress(tonal?.result), quantization:progress(qp), rows,
        noise:noise && {status:noise.status,kind:noise.verdict?.kind,matched:noise.precise?.matched,tested:noise.precise?.tested},
        basis:"Primary video. Tonal values are recorded codes, not temperatures. Missing fields are unavailable."};
}
