// ExportObjectKMZ.js — the track half of the Object menu's "Export to KMZ with Track".
//
// CNode3DObject writes the object itself as a <Model> Placemark with a COLLADA file,
// as it always did. These helpers add the track the object rides: one sample per
// second of sitch time, written as a time-stamped <gx:Track>, so Google Earth draws
// the path, plays it on its time slider, and Sitrec reads the file back as a track.
// They take the track and the clock as arguments and touch no globals, so they can
// be tested without a sitch.

import {ECEFToLLAVD_radii} from "./LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "./EGM96Geoid";
import {escapeXML} from "./utils";

// toFixed, with "-0.000" written as "0.000".
const fixed = (v, d) => {
    const s = Number(v).toFixed(d);
    return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;
};

/**
 * Select the nearest real pose to each UTC second after the first pose.
 * Keep its actual timestamp. Below one pose per second export every pose
 * once, without inventing positions across gaps. A failed step between two
 * sampled poses still breaks the track even if it missed all whole seconds.
 */
export function sampleTrackAtOneHertz(track, {frames, fps, frameToMS}) {
    const samples = [];
    if (!(fps > 0) || !(frames > 0)) return samples;
    const start = frameToMS(0);
    const end = frameToMS(frames - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return samples;
    const sparse = end - start > (frames - 1) * 1000;
    let target = start;
    let interrupted = false;
    let time = start;
    for (let frame = 0; frame < frames; frame++) {
        const next = frame + 1 < frames ? frameToMS(frame + 1) : Infinity;
        const value = track.v(frame);
        const position = value?.position ?? value;
        const valid = !value?.bad && Number.isFinite(position?.x)
            && Number.isFinite(position?.y) && Number.isFinite(position?.z);
        // A tie belongs to the later frame, like Math.round(k * fps).
        if (sparse || (target <= end && target - time < next - target)) {
            const point = valid ? sampleFrame(position, frame, time) : null;
            if (point && sparse) point.sparse = true;
            if (point && interrupted && samples.at(-1)) point.breakBefore = true;
            samples.push(point);
            interrupted = false;
            target += 1000;
        } else if (!valid) {
            interrupted = true;
        }
        time = next;
        if (!sparse && target > end) break;
    }
    return samples;
}

function sampleFrame(position, frame, timeMS) {
    const lla = ECEFToLLAVD_radii(position);
    // KML "absolute" altitude is MSL (the EGM96 geoid); the track is HAE.
    const altMSL = lla.z - meanSeaLevelOffset(lla.x, lla.y);
    if (!Number.isFinite(altMSL) || !Number.isFinite(timeMS)) return null;
    return {frame, timeMS, lat: lla.x, lon: lla.y, altMSL};
}

// An XML NCName made from any string: letters, digits, "-" and "." kept, every other
// run of characters (underscores included, so "(Truth)_ob" does not double up) replaced
// by one "_", and a leading character that may not start a name prefixed with "_".
// Used for the ids inside an exported COLLADA file.
export function colladaSafeId(text) {
    const safe = String(text ?? "").replace(/[^A-Za-z0-9.-]+/g, "_");
    return /^[A-Za-z_]/.test(safe) ? safe : `_${safe}`;
}

/** KML colors are aabbggrr, so a CSS "#rrggbb" becomes alpha + bb + gg + rr. */
export function kmlColorFromHex(hex, alpha = "ff") {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex ?? ""));
    return m ? `${alpha}${m[3]}${m[2]}${m[1]}`.toLowerCase() : `${alpha}ffffff`;
}

// Consecutive valid samples; a null ends the run.
function splitRuns(samples) {
    const runs = [];
    let run = [];
    for (const sample of samples) {
        if ((!sample || sample.breakBefore) && run.length) {
            runs.push(run);
            run = [];
        }
        if (sample) run.push(sample);
    }
    if (run.length) runs.push(run);
    return runs;
}

// Child order is the order the KML schema requires: altitudeMode, when, gx:coord.
function gxTrackXML(run, indent, perFrame) {
    const whens = run.map(sample => `${indent}\t<when>${new Date(sample.timeMS).toISOString()}</when>`);
    // Per-frame KML preserves its original precision and drop lines.
    const coords = run.map(({lon, lat, altMSL}) => {
        const text = perFrame ? `${lon} ${lat} ${altMSL}` : `${fixed(lon, 8)} ${fixed(lat, 8)} ${fixed(altMSL, 3)}`;
        return `${indent}\t<gx:coord>${text}</gx:coord>`;
    });
    const extrude = perFrame ? `\n${indent}\t<extrude>1</extrude>` : "";
    return `${indent}<gx:Track>${extrude}
${indent}\t<altitudeMode>absolute</altitudeMode>
${whens.join("\n")}
${coords.join("\n")}
${indent}</gx:Track>`;
}

export function trackGeometryXML(samples, {perFrame = false} = {}) {
    const runs = splitRuns(samples);
    if (runs.length === 0) return "";
    return runs.length === 1
        ? gxTrackXML(runs[0], "\t\t", perFrame)
        : `\t\t<gx:MultiTrack>
\t\t\t<gx:interpolate>0</gx:interpolate>
${runs.map(run => gxTrackXML(run, "\t\t\t", perFrame)).join("\n")}
\t\t</gx:MultiTrack>`;
}

/**
 * A Placemark carrying the samples as a time-stamped <gx:Track>, or "" when no sample
 * has a position. A gap (a null sample) ends one <gx:Track> and starts the next, inside
 * a <gx:MultiTrack> with interpolation off, so Google Earth does not draw a line across
 * the seconds where the track had no position. `color` is a KML aabbggrr string.
 */
export function trackPlacemarkXML(samples, {name, color = "ff00ffff"}) {
    const geometry = trackGeometryXML(samples);
    if (!geometry) return "";
    return `\t<Placemark>
\t\t<name>${escapeXML(name)}</name>
\t\t<Style>
\t\t\t<LineStyle>
\t\t\t\t<color>${color}</color>
\t\t\t\t<width>3</width>
\t\t\t</LineStyle>
\t\t</Style>
${geometry}
\t</Placemark>
`;
}

/**
 * One line for the balloon and the console: the points written, the seconds they span,
 * and the samples that had no position; a sentence when none had one; "" for no samples.
 */
export function describeTrackSamples(samples) {
    if (!samples.length) return "";
    const valid = samples.filter(Boolean);
    if (!valid.length) return "The track had no position on any sampled frame, so none was written.";
    const span = (valid[valid.length - 1].timeMS - valid[0].timeMS) / 1000;
    const gaps = samples.length - valid.length;
    const sparse = valid[0].sparse;
    const cadence = sparse ? "at source cadence" : "at 1 Hz";
    const unit = sparse ? "pose" : "sample";
    const breaks = valid.filter(sample => sample.breakBefore).length;
    return `${valid.length} point${valid.length === 1 ? "" : "s"} ${cadence} over ${fixed(span, 1)} s`
        + (gaps ? `, ${gaps} ${unit}${gaps === 1 ? "" : "s"} with no position` : "")
        + (breaks ? `, ${breaks} gap${breaks === 1 ? "" : "s"} between samples` : "");
}
