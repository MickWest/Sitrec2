// Session for one camera and its reference video. Nothing in a match job is
// serialized with a sitch. A saved scene must never trigger a worker request.
import {getTerrainComputeBridge} from "../LocalComputeBridge";
import {openTerrainMatchPanel} from "./TerrainMatchPanel";

let serial = 0;
const searchFields = new Set(["options", "observations", "sites", "landmarks", "waterGeoJSON", "waterLevelM", "altM"]);

export function defaultTerrainOptions({lat, lon}) {
    return {
        lat, lon, radiusM: 250, spacingM: 75, nearM: 0, rangeKm: 35, aglM: 1.7,
        heading: [0, 360], pitch: [-30, 20], roll: [-12, 12], hfov: [35, 80],
        refine: 1, water: "auto", offline: false,
    };
}

export class TerrainMatchSession {
    constructor(camera) {
        this.camera = camera;
        this.job = null;
        this.panel = null;
    }

    dispose() {
        this.disposed = true;
        this.job?.controller.abort();
        this.panel?.close();
        this.job = null;
    }

    status() {
        const j = this.job;
        if (!j) return {running: false, state: "idle"};
        const {jobId, state, progress, error, frame, appliedRank} = j;
        const summary = {jobId, state, running: state === "running", progress, error,
            frame: frame.number, width: frame.width, height: frame.height, appliedRank,
            stale: !this.camera.current(frame)};
        // Keep images, HTML, map geometry and marks local. Agent clients only
        // need a bounded list and the evidence for each candidate.
        if (j.result) {
            const {ranked, sitesRanked, sitesTested, warnings, skylineOnly} = j.result;
            Object.assign(summary, {ranked, sitesRanked, sitesTested, warnings, skylineOnly});
        }
        return summary;
    }

    start(frame, input, onProgress, signal) {
        if (this.job?.state === "running") throw new Error("Terrain search already running");
        if (!this.camera.current(frame)) throw new Error("Photo or frame changed. Reopen Match Terrain.");
        if (!input || typeof input !== "object" || Array.isArray(input)
            || Object.keys(input).some(key => !searchFields.has(key))
            || (input.options !== undefined && (!input.options || typeof input.options !== "object" || Array.isArray(input.options)))) {
            throw new Error("Use a terrain search object with camera limits in options");
        }
        const {options, observations, sites, landmarks, waterGeoJSON, waterLevelM, altM} = input;
        const params = {options: {...frame.defaults, ...options}, observations,
            sites, landmarks, waterGeoJSON, waterLevelM, altM};
        const controller = new AbortController();
        const abort = () => controller.abort();
        if (signal?.aborted) abort();
        signal?.addEventListener("abort", abort, {once: true});
        const job = this.job = {
            jobId: "terrain-" + ++serial, state: "running", controller, frame, params,
            progress: {message: "Connecting to local terrain worker", percent: 0},
        };
        const update = progress => {
            if (job !== this.job || controller.signal.aborted) return;
            job.progress = progress;
            onProgress?.(progress);
        };
        const run = async () => {
            try {
                update(job.progress);
                const result = await getTerrainComputeBridge().request("terrain_match",
                    {...params, image: frame.imageUrl.split(",")[1]}, update, controller.signal);
                if (controller.signal.aborted) throw new DOMException("Cancelled", "AbortError");
                if (!result?.ranked?.length) throw new Error("No terrain candidates found");
                job.result = result;
                job.state = "complete";
                update({message: "Search complete", percent: 100});
                return result;
            } catch (error) {
                job.state = controller.signal.aborted ? "cancelled" : "failed";
                job.error = controller.signal.aborted ? "Cancelled" : error.message;
                throw error;
            } finally {
                signal?.removeEventListener("abort", abort);
            }
        };
        return run();
    }

    apply(jobId, rank) {
        const j = this.job;
        if (!j || j.jobId !== jobId || j.state !== "complete") {
            throw new Error("Choose a completed terrain search for this camera");
        }
        const row = j.result.ranked[rank - 1];
        if (!Number.isInteger(rank) || !row) throw new Error("Choose a valid rank starting at 1");
        if (!this.camera.current(j.frame)) throw new Error("Return to the searched photo or frame before applying");
        this.camera.apply(row, j.frame);
        j.appliedRank = rank;
        return {jobId, appliedRank: rank};
    }

    open() {
        if (this.panel) return this.status();
        if (this.job?.state === "running") throw new Error("Wait for the current terrain search or stop it");
        const frame = this.camera.capture();
        const last = this.job;
        const same = last?.result && this.camera.current(last.frame) && last.frame.imageUrl === frame.imageUrl;
        let jobId = same ? last.jobId : null;
        this.panel = openTerrainMatchPanel({
            imageUrl: frame.imageUrl, width: frame.width, height: frame.height,
            defaults: same ? last.params.options : frame.defaults,
            initialParams: same ? last.params : undefined,
            initialResult: same ? last.result : undefined,
            detect: (progress, signal) => getTerrainComputeBridge().request("terrain_match",
                {mode: "detect", image: frame.imageUrl.split(",")[1]}, progress, signal),
            search: async (args, progress, signal) => {
                const result = await this.start(frame, args, progress, signal);
                jobId = this.job.jobId;
                return result;
            },
            apply: async rank => this.apply(jobId, rank),
            onClose: () => { this.panel = null; },
        });
        return this.status();
    }

    command(action, args = {}) {
        if (this.disposed) throw new Error("Camera closed");
        if (action === "status") return this.status();
        if (action === "open") return this.open();
        if (action === "stop") {
            if (!this.job || args.jobId !== this.job.jobId) throw new Error("No matching terrain job");
            if (this.job.state === "running") this.job.controller.abort();
            return this.status();
        }
        if (this.panel) throw new Error("Finish reviewing or close the open Match Terrain panel first");
        if (action === "apply") return this.apply(args.jobId, args.rank);
        if (action === "run") {
            // Return immediately for bridge clients. status() reports worker errors.
            this.start(this.camera.capture(), args).catch(() => {});
            return this.status();
        }
        throw new Error("Unknown terrain action");
    }
}
