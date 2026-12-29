import {ObjectTracker} from "../CObjectTracking";
import {AutoPointTracker} from "../PointTrackAuto";
import {FileManager, GlobalDateTimeNode, Globals, markSitchDirty, Sit, TrackManager} from "../Globals";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {ECEFToLLAVD} from "../LLA-ECEF-ENU";
import {overlapGroups, reconstruct} from "./PointingTriangulation";
export {compareReconstruction} from "./PointingTriangulation";

// Keep the measurements private to this pass until all decodes finish.
// A cancelled run must leave the previous review intact.
export async function trackClips(clips, signal, report, dark = false) {
    const observations = new Map();
    const warnings = [];
    const canvases = [];
    for (const clip of clips) {
        if (!clip.video) continue;
        const tracker = new ObjectTracker(null);
        tracker.useMask = false;
        const auto = new AutoPointTracker({centerSearch: true, dark});
        let frames, previous, failure;
        let resume = 0, skipped = 0;
        const seen = new Set();
        for (const [index, s] of clip.samples.entries()) {
            if (!s.frame || seen.has(s.frame.i)) continue;
            const i = s.frame.i;
            // Multiple metadata records may point at one decoded picture.
            // A held picture cannot confirm a reacquisition.
            seen.add(i);
            if (i < resume) {
                skipped++;
                continue;
            }
            if (!frames?.has(i)) {
                report(clip, index);
                try {
                    frames = await clip.video.decode(i, signal, canvases);
                } catch (error) {
                    signal.throwIfAborted();
                    frames = null;
                    // Delta frames depend on the same damaged group. Resume
                    // with an independent picture, even if other clips worked.
                    failure ??= error.message;
                    resume = clip.video.nextKeyFrame(i);
                    skipped++;
                    auto.reset();
                    tracker.trackedPositions.clear();
                    continue;
                }
            }
            signal.throwIfAborted();
            const image = frames.get(i);
            const {width, height} = image;
            if (previous && s.t - previous.t > 3 * clip.step) {
                auto.reset();
                tracker.trackedPositions.clear();
            }
            previous = s;
            const point = auto.measure(tracker, index, image, tracker.predictPosition(index));
            if (point) observations.set(s, {width, height, x: (point.x + 0.5) / width - 0.5,
                y: (point.y + 0.5) / height - 0.5});
        }
        if (skipped) warnings.push("Camera " + clip.id + " · skipped " + skipped + " frames · " + failure);
    }
    signal.throwIfAborted();
    for (const clip of clips) for (const s of clip.samples) s.balloon = observations.get(s);
    return warnings;
}

export function solve(clips) {
    const groups = overlapGroups(clips);
    const segments = reconstruct(groups, meanSeaLevelOffset);
    const count = segments.reduce((n, run) => n + run.length, 0);
    const measured = clips.reduce((n, c) => n + c.observations.automatic + c.observations.marks, 0);
    const summary = measured + " observations · " + (groups.length
        ? count + "/" + groups.length + " UTC positions · " + segments.length + " tracks"
        : "3D needs overlapping UTC, video PTS, pointing and FOV");
    return {segments, count, summary};
}

export function currentImport(previous) {
    if (!previous || previous.generation !== Globals.loadGeneration) return null;
    const ids = new Set();
    TrackManager.iterate((key, track) => ids.add(track.trackNode?.id));
    const [tracks, reference] = previous.selection;
    if (!tracks.every(id => ids.has(id))) return null;
    return {generation: previous.generation, selection: [tracks, reference.filter(id => ids.has(id))]};
}

export async function addTracks(segments, referenceSamples, previous) {
    const generation = Globals.loadGeneration;
    const existing = currentImport(previous);
    if (existing && (!referenceSamples || existing.selection[1].length)) return existing;
    const fresh = !Globals.sitchEstablished && TrackManager.size() === 0;
    const files = new Set();
    const before = TrackManager.captureImportSettings();
    try {
        // If the user revealed a reference after adding the reconstruction, add
        // only the reference. Undo then leaves the earlier tracks in place.
        const selection = await importRuns(existing ? [] : segments, generation, fresh, files, referenceSamples);
        if (existing) selection[0] = existing.selection[0];
        return {generation, selection};
    } finally {
        // Record the complete timeline and all intervals in one undo step.
        // Omit any unrelated tracks that may have arrived during parsing.
        if (generation === Globals.loadGeneration && !Globals.disposing) {
            const prior = new Map();
            TrackManager.iterate((id, track) => {
                if (!files.has(track.trackFileName)) prior.set(id, track);
            });
            TrackManager.recordTrackImport(prior, [], before);
        }
    }
}

async function importRuns(segments, generation, fresh, files, referenceSamples) {
    const selection = [[], []];
    const recorded = referenceSamples?.map(({t, reference}) => {
        const {x: lat, y: lon, z} = ECEFToLLAVD(reference);
        return {t, lat, lon, alt: z - meanSeaLevelOffset(lat, lon)};
    });
    let trackNumber = 0;
    for (const run of recorded ? [...segments, recorded] : segments) {
        if (generation !== Globals.loadGeneration) throw new Error("Sitch changed");
        const label = run === recorded ? "Recorded " + referenceSamples[0].kind.toLowerCase() + " " : "Balloon 3D ";
        let file, id = run === recorded ? 0 : trackNumber;
        do file = label + (++id) + ".csv"; while (FileManager.exists(file));
        trackNumber = id;
        files.add(file);
        const csv = ["Timestamp,Latitude,Longitude,Altitude", ...run.map(p =>
            [p.t, p.lat, p.lon, p.alt].join(","))].join("\n");
        // A new offline session can lack a startup location. Use the
        // first fix as the initial origin before creating display objects.
        if (fresh && run === segments[0] && (Sit.lat == null || Sit.lon == null)) {
            Sit.lat = run[0].lat;
            Sit.lon = run[0].lon;
        }
        const result = await FileManager.parseResult(file, new TextEncoder().encode(csv).buffer, null, {
            returnMeta: true, canApply: () => generation === Globals.loadGeneration,
            trackOptions: {recordUndo: false, showDialog: false,
                syncTime: fresh && run === segments[0], setTimeZone: false},
        });
        if (result?.changesSerializedState) markSitchDirty();
        let added;
        TrackManager.iterate((key, track) => { if (track.trackFileName === file) added = track; });
        if (!added?.trackNode) throw new Error("Could not import " + file);
        selection[run === recorded ? 1 : 0].push(added.trackNode.id);
        // Each interval is measured independently. Hide the extra marker
        // and prevent the normal display line from continuing past its data.
        if (added.displayTargetSphere) added.displayTargetSphere.hideOutsideTrackData = true;
        added.trackDataNode.holdDataEnds = true;
        added.trackDataNode.recalculateCascade();
        // Fit the entire span on a new timeline, including the gaps.
        if (fresh && run === segments[0]) {
            const span = (segments.at(-1).at(-1).t - run[0].t) / 1e6;
            const frames = Math.round(span * Sit.fps / Sit.simSpeed) + 1;
            if (frames > 1 && frames <= 24 * 3600 * Sit.fps) {
                Sit.frames = frames;
                GlobalDateTimeNode.changedFrames();
            }
        }
    }
    return selection;
}
