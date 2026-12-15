import {Globals, NodeMan, Sit} from "./Globals";
import {par} from "./par";

// One outstanding job per page. No scene objects or file handles leave the page.
// Cancellation stays attached to the job that started the work.
export class AnalysisJobs {
    constructor() {
        this.current = null;
        this.serial = 0;
    }

    start(kind, source) {
        const video = NodeMan.get("video",false)?.videoData;
        if (!video) throw new Error("Load a primary video or image first.");
        if (this.current?.pending) throw new Error("An analysis is already running. Check analysisJobStatus.");
        const generation = Globals.loadGeneration;
        const owner = new WeakRef(video);
        const frame = par.frame;
        const controller = new AbortController();
        const job = this.current = {
            id:String(++this.serial), source, controller, pending:true,
            state:{kind, status:"running", frame, startFrame:Sit.aFrame ?? 0, endFrame:Sit.bFrame ?? Sit.frames-1},
            fresh:() => Globals.loadGeneration === generation && owner.deref() !== undefined && NodeMan.get("video",false)?.videoData === owner.deref(),
        };
        this.run(job);
        return this.status(job.id,source);
    }

    async run(job) {
        const {state,controller} = job;
        const {signal} = controller;
        const check = () => {
            if (!job.fresh() || signal.aborted) throw new Error("Analysis cancelled or video changed.");
        };
        try {
            if (state.kind === "stars") {
                const stars = await import("./starTrack/StarTrackerUI");
                check();
                if (par.frame !== state.frame) throw new Error("Frame changed. Retry on the intended frame.");
                state.result = await stars.solveStarFrame(signal);
            } else {
                const motion = await import("./CMotionAnalysisUI");
                check();
                if ((Sit.aFrame ?? 0) !== state.startFrame || (Sit.bFrame ?? Sit.frames-1) !== state.endFrame) {
                    throw new Error("The In/Out interval changed. Retry.");
                }
                await motion.analyzeMotionInterval(signal, progress => { state.progress = progress; });
                state.result = {next:"Use sampleMotion over this In/Out interval to inspect estimates."};
            }
            check();
            state.status = "complete";
        } catch (error) {
            delete state.result;
            state.status = signal.aborted || !job.fresh() ? "cancelled" : "failed";
            state.error = error.message;
        } finally {
            job.pending = false;
        }
    }

    status(id,source,cancel = false) {
        const job = this.current;
        if (!job || job.source !== source || (id !== undefined && job.id !== id) || !job.fresh()) {
            throw new Error("No matching analysis in the current scene.");
        }
        if (cancel && job.pending) {
            job.state.status = "stopping";
            job.controller.abort();
        }
        return {jobId:job.id, ...job.state};
    }
}
