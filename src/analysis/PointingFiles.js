import {ensureGeoidLoaded, meanSeaLevelOffset} from "../EGM96Geoid";
import {MISB} from "../MISBFields";
import {MISB_TRUTH_MISSION} from "../MISBEncoder";
import {parseKLVFile} from "../MISBUtils";
import {scanTransportStreamForMetadata} from "./TSMetadataScanner";
import {reviewRecords} from "./PointingReview";
import {videoIndex} from "./PointingVideo";

export async function readPointingFile(file, onProgress) {
    await ensureGeoidLoaded();
    const scan = /\.klv$/i.test(file.name)
        ? {metadataStreams: [{data: await file.arrayBuffer()}], videoStreams: []}
        : await scanTransportStreamForMetadata(file, {indexVideo: true, onProgress});
    const streams = [];
    for (const {data, pid, pesEntries, program_number} of scan.metadataStreams) {
        const rows = parseKLVFile(data, pesEntries, scan.videoFirstPESus, {silent: true});
        if (rows?.length) streams.push({pid, rows, program_number,
            truth: rows[0][MISB.MissionID] === MISB_TRUTH_MISSION});
    }
    const clips = [];
    for (const stream of streams.filter(s => !s.truth)) {
        const keys = streams.filter(s => s.truth && s.program_number === stream.program_number);
        const videos = scan.videoStreams.filter(s => s.program_number === stream.program_number && s.pesEntries.length);
        const video = videos.length === 1 ? videoIndex(file, scan, videos[0]) : null;
        const review = reviewRecords(stream.rows, meanSeaLevelOffset, keys.length === 1 ? keys[0].rows : []);
        const hasPTS = stream.rows.pesPTSus?.some(Number.isFinite);
        for (const s of review.samples) {
            const time = hasPTS ? s.pts : s.t - review.start;
            if (video && Number.isFinite(time)) s.frame = video.match(time);
        }
        clips.push({...review, name: file.webkitRelativePath || file.name, pid: stream.pid, video, hasPTS});
    }
    if (!clips.length) throw new Error("No camera metadata found");
    return clips;
}

export function reviewCSV(clips, reveal) {
    const lines = ["clip,pid,record,utc_us,video_pts_us,source,roll_assumption,hfov_deg,vfov_deg,rate_deg_s,axes_delta_deg," +
        "reference,offset_deg,x_from_center,y_from_center,in_frame,width,height,observation_x_from_center,observation_y_from_center," +
        "error_px,observation_type,axis_az_deg,axis_el_deg,observed_az_deg,observed_el_deg,observed_offset_deg,video_sync," +
        "manual_width,manual_height,manual_x_from_center,manual_y_from_center," +
        "automatic_width,automatic_height,automatic_x_from_center,automatic_y_from_center"];
    // Numeric clip identifiers keep file paths and arbitrary metadata out of exports.
    for (const clip of clips) {
        for (const s of clip.samples) {
            const ref = reveal && s.ref ? s.ref : null;
            lines.push([clip.id, clip.pid, s.index + 1, s.t, s.frame?.t, s.source,
                s.source === "center" ? "level" : s.source === "angles" && s.assumedRoll ? "zero_sensor" : "",
                s.h, s.v, s.rate, s.disagreement, ref ? s.kind : "", ref?.offset, ref?.x, ref?.y, ref?.inside,
                s.observation?.width, s.observation?.height, s.observation?.x, s.observation?.y, reveal ? s.error : null,
                s.mark && !clip.ignoreMarks ? "manual" : s.balloon ? "automatic" : s.observation ? "interpolated" : "", s.axis?.az, s.axis?.el,
                s.observedBearing?.az, s.observedBearing?.el, s.observedOffset, s.frame ? clip.hasPTS ? "pts" : "approximate" : "",
                // Preserve both original measurements regardless of which one the review is using.
                s.mark?.width, s.mark?.height, s.mark?.x, s.mark?.y,
                s.balloon?.width, s.balloon?.height, s.balloon?.x, s.balloon?.y].join(","));
        }
    }
    return lines.join("\r\n") + "\r\n";
}
