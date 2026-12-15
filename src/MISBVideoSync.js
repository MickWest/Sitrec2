import {EventManager} from "./CEventManager";
import {GlobalDateTimeNode, Globals, guiMenus, markSitchDirty, NodeMan, setRenderOne, Sit, TrackManager} from "./Globals";
import {transportName} from "./MISBVideoTiming";
import {par} from "./par";
import {showChoice, showError} from "./showError";
import {updateSitFrames} from "./UpdateSitFrames";
import {clipDuration, clipRange, MAX_CLIP_FRAMES, videoViews} from "./VideoTiming";

// Work from the finished imports. This handles a batch, successive drops,
// and a saved selector of videos without demuxing or decoding them again.
export function misbVideoPlan(views, tracks) {
    const sources = new Map();
    tracks?.iterate((id, track) => {
        const data = track.trackDataNode;
        if (track.trackIndex !== 0 || !data?.misb?.sourceFile || !track.anglesController) return;
        const name = transportName(data.misb.sourceFile);
        const first = data.getTrackStartTime();
        const offset = data.getRecordPTSms?.(0) ?? 0;
        if (!Number.isFinite(first) || !Number.isFinite(offset)) return;
        // Never guess which camera to use for a multi-camera transport.
        sources.set(name, sources.has(name) ? null : {track, start: first - offset});
    });
    const clips = [];
    let empty = false;
    for (const view of views) {
        if (!view) { empty = true; continue; }
        if (view.pendingVideoRestore || view.videoLoadPending) return;
        // Don't shift a saved camera into a slot left empty on purpose.
        if (!view.videos?.length) { empty = true; continue; }
        if (empty) return;
        for (const entry of view.videos ?? []) {
            const name = transportName(entry.fileName);
            const source = sources.get(name);
            if (!source || !entry.videoData?.frames || entry.videoData.loaded === false ||
                entry.videoData.error || entry.isImage) return;
            clips.push({...source, name, view, entry});
        }
    }
    if (!clips.length || new Set(clips.map(c => c.name)).size !== clips.length) return;
    // Completion order of parallel file reads is arbitrary. Number a new
    // batch by name. Preserve the slots of a previously arranged comparison.
    if (clips.every(c => c.view === views[0])) {
        clips.sort((a, b) => a.name.localeCompare(b.name, "en", {numeric: true}));
    } else {
        clips.sort((a, b) => Number(b.view.getCurrentVideoEntry() === b.entry) -
            Number(a.view.getCurrentVideoEntry() === a.entry));
    }
    const start = Math.min(...clips.map(c => c.start));
    if (!Number.isFinite(new Date(start).valueOf())) return;
    for (const clip of clips) clip.offset = (clip.start - start) / 1000;
    return {clips, start};
}

function assignClip(view, entry) {
    if (view.videos.length === 1 && view.videos[0] === entry) return;
    // Transfer the existing decoder and its save URL. selectVideo also
    // clears the previous framing and refreshes the per-view menu.
    view.videos = [entry];
    view.currentVideoIndex = -1;
    entry.videoData.ownsTimeline = view.ownsTimeline;
    if (entry.videoData.source) entry.videoData.source.ownsTimeline = view.ownsTimeline;
    view.selectVideo(0);
    view.ensureVideoSelectorUpdated();
    view.dispatchVideoAvailabilityChanged();
}

function place(view, left, top, width, height) {
    Object.assign(view, {left, top, width, height});
    view.setVisible(true);
    view.updateWH();
}

export function tileMISBViews(main, videos, looks) {
    // Keep Main on the left. Each pair stays adjacent, sharing a row and
    // exactly the same dimensions. Four sources make a 2 by 2 grid of pairs.
    const count = videos.length;
    const columns = Math.ceil(Math.sqrt(count / (looks ? 2 : 1)));
    const rows = Math.ceil(count / columns);
    const split = main?.visible ? 0.28 : 0;
    if (split) place(main, 0, 0, split, 1);
    const width = (1 - split) / columns / (looks ? 2 : 1);
    videos.forEach((view, i) => {
        const x = split + (i % columns) * width * (looks ? 2 : 1);
        const y = Math.floor(i / columns) / rows;
        place(view, x, y, width, 1 / rows);
        view.defaultPosition();
        if (looks) place(looks[i], x + width, y, width, 1 / rows);
    });
}

// The count can only increase at a clip start. On ties show the first
// overlap, so a comparison doesn't open on a wall of empty panes.
export function comparisonFrame(videos, sit) {
    const ranges = videos.map(view => clipRange(view, sit)).filter(Boolean);
    let best = 0, count = 0;
    for (const {start} of ranges) {
        const active = ranges.filter(r => r.start <= start && start < r.end).length;
        if (active > count || (active === count && start < best)) {
            best = start;
            count = active;
        }
    }
    return best;
}

function applyPlan(plan, system, withLooks) {
    const {clips, start} = plan;
    const primary = clips[0].view;
    const data = clips[0].entry.videoData;
    const fps = Sit.fpsOverride ?? data.originalFps ?? data.fps ?? data.detectedFps ?? Sit.fps;
    if (!clips.every((c, i) => Math.round(c.offset * fps) +
        clipDuration({videoData: c.entry.videoData, ownsTimeline: i === 0}, {fps}) <= MAX_CLIP_FRAMES)) {
        throw new Error("These recordings are too far apart for one timeline. Check their UTC dates.");
    }
    if (clips.some(c => c.view.timelineClip?.locked)) throw new Error("Unlock the clips before syncing.");
    const videos = clips.map((_, i) => primary.ensureVideoView(i + 1));
    const main = NodeMan.get("mainView", false);
    par.paused = true;
    par.shareVideoView = false;
    videos.forEach((view, i) => {
        const clip = clips[i];
        assignClip(view, clip.entry);
        view.lockToInFrame = false;
        view.startOffsetSeconds = clip.offset;
        // Treat simultaneous starts as a union too, including the longest clip.
        view.timelineClip = {...view.timelineClip, floor: Sit.frames};
    });
    Sit.framesFromVideo = true;
    Sit.fps = fps;
    Sit.videoFrames = data.frames * (data.videoSpeed ?? 1);
    GlobalDateTimeNode.setStartDateTime(new Date(start));
    updateSitFrames();
    Sit.aFrame = 0;
    Sit.bFrame = Sit.frames - 1;
    par.frame = comparisonFrame(videos, Sit);
    system.referenceControl.options(system.videoChoices());
    const looks = withLooks ? system.matchRecordings(clips) : null;
    if (!withLooks) for (const view of system.views) view.setVisible(false);
    tileMISBViews(main, videos, looks);
    NodeMan.recalculateAllRootFirst();
    markSitchDirty();
    setRenderOne(true);
}

export function installMISBVideoSync(primary, showTimeline) {
    const current = () => NodeMan.get("video", false) === primary && !Globals.deserializing;
    const planNow = () => current() && misbVideoPlan(videoViews(NodeMan), TrackManager);
    let choosing = false;
    const sync = async () => {
        const system = NodeMan.get("lookView", false)?.lookSystem;
        const plan = planNow();
        if (choosing || !system || !plan || par.playbackLocked) return;
        choosing = true;
        try {
            const rows = plan.clips.map((c, i) => "V" + (i + 1) + "   " +
                new Date(c.start).toISOString().slice(0, 23).replace("T", " ") + "   " + c.name);
            const choice = await showChoice(rows.join("\n") +
                "\n\nUse the earliest recording as frame zero and reset In/Out. Open at the first point with the most videos playing. Existing animation keys stay at their frame numbers.", {
                title: "Sync MISB videos by UTC",
                options: [
                    {label: "Sync and add matching Look views", value: "looks", primary: true,
                        description: "Pair each video with its recorded camera position, angles and field of view."},
                    {label: "Sync videos only", value: "videos",
                        description: "Show one timeline row and video pane per recording. Hide Look views."},
                    {label: "Keep current layout", value: null, cancel: true},
                ],
            });
            if (!choice || !current() || par.playbackLocked) return;
            const ready = planNow();
            if (!ready || ready.clips.length !== plan.clips.length ||
                ready.clips.some((c, i) => c.entry !== plan.clips[i].entry || c.track !== plan.clips[i].track)) {
                showError("The recordings changed. Choose Sync MISB again to review them.");
                return;
            }
            applyPlan(ready, system, choice === "looks");
            showTimeline();
        } catch (error) {
            showError("Could not sync MISB videos. " + error.message, error);
        } finally {
            choosing = false;
        }
    };
    primary.syncMISB = sync;
    const button = guiMenus.video.add({sync}, "sync").name("Sync MISB videos…")
        .tooltip("Align loaded recordings on the timeline by UTC and optionally create matching Look views.").hide();
    let timer;
    let lastOffer;
    let importing = false;
    EventManager.addEventListener("videoImportStarted", () => {
        if (current()) importing = true;
    });
    const check = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (NodeMan?.get("video", false) !== primary) return;
            if (Globals.deserializing) { importing = false; check(); return; }
            // Video slots can become known after their tracks, or change when
            // a batch is split into panes. Leave explicit line colours alone.
            TrackManager?.reassignTrackColors({truthOnly: true});
            const plan = planNow();
            primary.misbCount = plan?.clips.length ?? 0;
            button.show(!!plan);
            if (plan && primary.videos.length > 1 && importing) {
                if (choosing) { check(); return; }
                importing = false;
                const key = JSON.stringify(plan.clips.map(c => c.name));
                if (key === lastOffer) return;
                lastOffer = key;
                void sync();
            }
        }, 350);
    };
    for (const event of ["videoTimelineReady", "tracksChanged", "videoAvailabilityChanged"]) {
        EventManager.addEventListener(event, check);
    }
    check();
}
