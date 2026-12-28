// Global least-squares constant-acceleration fit to LOS rays.
// Model: P(t) = P0 + V*t + 0.5*A*t^2 (9 unknowns)

import {CNodeTrack} from "./CNodeTrack";
import {fitConstantAcceleration, buildLOSDataset, unpackFitPositions, assessLinearFitConditioning} from "../LOSFitting";
import {updateFitDiagnosticsGUI, disposeFitDiagnosticsGUI} from "./LOSFitDiagnostics";
import {abFrameRange} from "../TraverseAnalysisData";

export class CNodeLOSFitCA extends CNodeTrack {
    constructor(v) {
        super(v);
        this.requireInputs(["LOS"]);
        this.array = [];
        this._dirty = true;
    }

    recalculate() {
        if (!this.visible) {
            // Invalidated while hidden: the cached assessment describes a
            // LOS that no longer exists — it must not be resurrectable.
            this._dirty = true;
            this._fitDiagAssessment = null;
            this._fitDiagTitle = null;
            disposeFitDiagnosticsGUI(this);
            return;
        }
        this._doCompute();
    }

    _doCompute() {
        this._dirty = false;
        this.array = [];
        // Clear diagnostics up front: every early return below (too few
        // frames, fit failure) must not leave the previous compute's rows
        // showing as if they described the current state.
        disposeFitDiagnosticsGUI(this);
        this._fitDiagAssessment = null;
        this.frames = this.in.LOS.frames;
        if (this.frames < 1) return;

        // Fit the In/Out (A-B) window — the same range the traverse-analysis
        // gallery fits — and hold the endpoint positions outside it.
        const {frame0, frame1} = abFrameRange(this.frames);
        const {dataset, originLat, originLon} = buildLOSDataset(this.in.LOS, frame0, frame1);
        const result = fitConstantAcceleration(dataset, dataset.excluded);
        this._fitDiagAssessment = assessLinearFitConditioning(dataset, {
            model: "CA", design: result?.conditioning, positions: result?.positions,
        });
        if (result) {
            this.array = unpackFitPositions(result.positions, dataset.count, originLat, originLon, frame0, this.frames);
        } else {
            // The display track and graphs require a point for each frame.
            // As in Wind Tracer, label the nominal LOS display explicitly.
            // It is never returned by the solver or used as a gallery fit.
            const nominal = 5000;
            this._fitDiagAssessment.displayRangeM = nominal;
            for (let f = 0; f < this.frames; f++) {
                const los = this.in.LOS.v(Math.max(frame0, Math.min(frame1, f)));
                this.array.push({position: los.position.clone().addScaledVector(los.heading, nominal), bad: true});
            }
        }
        this._fitDiagTitle = "Constant Acceleration Fit Diagnostics";
        if (this.visible) updateFitDiagnosticsGUI(this, this._fitDiagTitle, this._fitDiagAssessment);
    }

    update(f) {
        super.update(f);
        // Reconcile diagnostics with visibility every frame: switching
        // methods does not recalculate the DESELECTED input (folder must
        // be removed), and selecting a node the gallery already computed
        // while hidden only flips visibility (cached assessment must
        // surface without a recompute).
        if (!this.visible) {
            disposeFitDiagnosticsGUI(this);
        } else if (!this._fitDiagFolder && this._fitDiagAssessment && !this._dirty) {
            updateFitDiagnosticsGUI(this, this._fitDiagTitle, this._fitDiagAssessment);
        }
    }

    dispose() {
        disposeFitDiagnosticsGUI(this);
        super.dispose();
    }

    getValueFrame(f) {
        if (this._dirty) this._doCompute();
        return this.array[Math.floor(f)];
    }
}
