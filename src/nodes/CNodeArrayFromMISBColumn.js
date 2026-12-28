import {CNodeEmptyArray} from "./CNodeArray";
import {MISB} from "../MISBUtils";
import {ExpandMISBKeyframes} from "../utils";
import {RollingAverage, RollingAverageDegrees} from "../smoothing";
import {CNode} from "./CNode";
import {assert} from "../assert";
import {showError} from "../showError";

// These nodes replace the manually created CNodeArrays
// in makeArrayNodeFromMISBColumn in CNodeArray.js
// makeArrayNodeFromMISBColumn is deprecated

export class CNodeArrayFromMISBColumn extends CNodeEmptyArray {
    constructor(v) {
        super(v);
        this.input("misb");
        let columnIndex = v.columnIndex;
        if (typeof columnIndex === "string") {
            // strip off the initial "MISB." if it exists
            if (columnIndex.startsWith("MISB.")) {
                columnIndex = columnIndex.slice(5);
            }
            columnIndex = MISB[columnIndex];
        }
        this.columnIndex = columnIndex;
        this.smoothingKind = "column";
        this.smooth = typeof v.smooth === "number" ? v.smooth : 0;
        // A shared GUI node lets all six attitude columns change together.
        if (v.smooth !== undefined && typeof v.smooth !== "number") this.input("smooth");
        this.degrees = v.degrees;
        this.recalculate();
    }

    recalculate() {

        // A smoother already applied the offset to sourceArray. Direct
        // tracks store unshifted frames and apply the offset only on read.
        const source = this.in.misb;
        source.ensureRecalculated?.();
        const inputArray = source.sourceArray ?? (source.getTimeOffsetFrames?.()
            ? Array.from({length: source.frames}, (_, f) => source.v(f))
            : source.array);
        this.frames = inputArray.length;

        // this.degrees has to reach the INTERPOLATION, not just the smoothing below.
        // Every angle column is created with degrees=true (see
        // makeLOSNodeFromTrackAngles), but the flag used to stop here, so a heading
        // or azimuth crossing north between two sparse keyframes was interpolated
        // the long way round — 359 degrees of sweep in place of a fraction of one.
        this.array = ExpandMISBKeyframes(inputArray, this.columnIndex, this.degrees);

        const smooth = this.in.smooth ? this.in.smooth.v0 : this.smooth;
        if (smooth > 0) {
            if (this.degrees)
                this.array = RollingAverageDegrees(this.array, smooth);
            else
                this.array = RollingAverage(this.array, smooth);
        }
    }
}

export function makeArrayNodeFromMISBColumn(id, misbTrack, columnIndex, smooth = 0, degrees = false) {

    // asset that the misbTrack is derived from CNode
    assert(misbTrack instanceof CNode, "makeArrayNodeFromMISBColumn: misbTrack is not a CNode");

    try {
        const node = new CNodeArrayFromMISBColumn({
            id: id,
            misb: misbTrack,
            columnIndex: columnIndex,
            smooth: smooth,
            degrees: degrees
        });
        return node;
    } catch (e) {
        showError(e);
        return null;
}

}
