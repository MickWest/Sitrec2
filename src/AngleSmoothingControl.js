import {Globals, markSitchDirty, NodeMan, setRenderOne, Sit} from "./Globals";
import {EventManager} from "./CEventManager";
import {CNodeGUIValue} from "./nodes/CNodeGUIValue";
import {videoForMISB, transportName} from "./MISBVideoTiming";
import {sourceVideoOf} from "./videoQP/VideoQPAnalysis";
import {initialAngleWindow} from "./analysis/AngleSmoothingEstimate";
import {readingUnfilteredAngles} from "./AnalysisAngleSmoothing";

// One decoder at a time, including when several TS files are dropped together.
let queue = Promise.resolve();

function pairedSource(track) {
    const rows = track.trackDataNode.misb;
    const view = videoForMISB(NodeMan, rows);
    const file = view?.getCurrentVideoEntry?.()?.fileName ?? view?.fileName;
    if (!file || transportName(file) !== transportName(rows.sourceFile)) return;
    const source = sourceVideoOf(view.videoData);
    if (source?.chunks?.length && source.config && source.framePTSus?.length && !source.disposed) return source;
}

export class AngleSmoothingControl extends CNodeGUIValue {
    constructor(options, gui, track) {
        super({...options, value: initialAngleWindow(track.trackDataNode.misb.pesPTSus, Sit.fps)}, gui);
        this.track = track;
        this.auto = true;
        this.status = "Metadata estimate";
        this.onChange = () => this.manual();
        const toggle = gui.add(this, "auto").name("Auto Angle Smoothing").listen().onChange(enabled => {
            if (enabled) this.recalculateEstimate();
            else this.manual();
            markSitchDirty();
        }).tooltip("Match camera motion to the video background. Editing the window selects manual mode.");
        this.guiEntry.domElement.before(toggle.domElement);
        gui.add(this, "status").name("Estimate").listen().disable();
        gui.add(this, "recalculateEstimate").name("Recalculate")
            .tooltip("Enable Auto and resample this track’s video without moving the playhead.");
        this.mediaChanged = () => {
            if (!this.auto || this.settled) return;
            if (this.source && this.source !== pairedSource(track)) this.cancel();
            this.schedule();
        };
        EventManager.addEventListener("videoAvailabilityChanged", this.mediaChanged);
        this.schedule();
    }

    cancel() {
        clearTimeout(this.timer);
        this.job?.abort();
        this.job = this.source = null;
    }

    manual() {
        this.cancel();
        this.auto = false;
        this.status = "Manual";
    }

    recalculateEstimate() {
        this.cancel();
        this.auto = true;
        this.settled = false;
        this.status = "Queued";
        this.schedule();
        markSitchDirty();
    }

    schedule() {
        if (this.job) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            if (!this.auto || this.settled || NodeMan.get(this.id, false) !== this) return;
            if (Globals.deserializing) return this.schedule();
            const source = pairedSource(this.track);
            if (!source) {
                this.status = "Waiting for video";
                return;
            }
            const job = this.job = new AbortController();
            this.source = source;
            this.status = "Queued";
            queue = queue.then(() => this.estimate(source, job.signal)).catch(() => {
                if (job.signal.aborted) return;
                this.status = "Video check failed";
                console.warn("Angle smoothing: video check failed.");
            }).finally(() => {
                if (this.job === job) this.job = this.source = null;
            });
        }, 250);
    }

    async estimate(source, signal) {
        signal.throwIfAborted();
        const {estimateVideoAngles} = await import("./analysis/EstimateVideoAngles");
        signal.throwIfAborted();
        const fps = Sit.fps;
        const window = await estimateVideoAngles(source, this.track, fps, signal,
            (i, n) => { this.status = `Checking ${i} of ${n}`; });
        while (!signal.aborted && readingUnfilteredAngles(this)) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (signal.aborted || !this.auto || NodeMan.get(this.id, false) !== this) return;
        if (pairedSource(this.track) !== source || Sit.fps !== fps) {
            this.cancel();
            this.schedule();
            return;
        }
        this.settled = true;
        if (window === null) {
            this.status = "Insufficient motion";
            return;
        }
        this.status = "Video motion";
        if (this.value === window) return;
        this.value = window;
        this.guiEntry.updateDisplay();
        this.recalculateCascade();
        setRenderOne(true);
        markSitchDirty();
    }

    modSerialize() {
        return {...super.modSerialize(), auto: this.auto, pending: this.auto && !this.settled};
    }

    modDeserialize(v) {
        this.cancel();
        super.modDeserialize(v);
        // A pre-Auto save contains just a slider value. Keep it verbatim.
        this.auto = v.auto === true;
        this.settled = !v.pending;
        this.status = this.auto ? "Saved estimate" : "Manual";
        if (this.auto && !this.settled) this.schedule();
    }

    dispose() {
        this.cancel();
        EventManager.removeEventListener("videoAvailabilityChanged", this.mediaChanged);
        super.dispose();
    }
}
