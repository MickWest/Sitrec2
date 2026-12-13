import {beginTrackGroundPass, getTrackGroundPoint} from "../TrackGround";
// given an array of "positions" smooth the x,y,and z tracks by moving average
// or other techniques
// optionally copy any other data (like color, fov, etc) to the new array
import {GlobalDateTimeNode, guiMenus, markSitchDirty, NodeMan, setRenderOne, Sit} from "../Globals";
import {RollingAveragePolyEdge, SavitzkyGolay, SlidingAverage} from "../smoothing";
import {CatmullRomCurve3} from "three";
import {TimedSpline} from "../TimedSpline";
import {filterTrackJitter} from "../TrackJitterFilter";
import {MISB} from "../MISBFields";
import {getLocalUpVector} from "../SphericalMath";
import {bindControllerUndo} from "../ControllerUndo";
import {CCachedCurveSampler} from "../CachedCurveSampler";
import {V3} from "../threeUtils";
import {assert} from "../assert";
import {CNodeTrack} from "./CNodeTrack";
import {t} from "../i18n";
import {saveAs} from "file-saver";
import {getTrackAltitudeLock} from "../AltitudeLock";
import {adjustHeightHAE, pointAbove} from "../threeExt";

export class CNodeSmoothedPositionTrack extends CNodeTrack {
    constructor(v) {
        super(v)
        this.method = v.method || "moving"
        this.addSimpleSerial("method");
        this.smoothingKind = "position";
        // Orientation helpers estimate motion from the already ground-locked
        // samples. Projecting their output back onto the terrain erases its grade estimate.
        this.inheritAltitudeLock = v.inheritAltitudeLock ?? true;
        this.isDynamicSmoothing = v.isDynamicSmoothing ?? false
        this.input("source") // source array node

        if (this.isDynamicSmoothing) {
            // Dynamic mode: register all inputs upfront so we can switch methods at runtime
            this.input("window")
            this.input("tension")
            this.input("intervals")
            this.optionalInputs(["iterations", "dataTrack", "polyOrder", "edgeOrder", "fitWindow"])
            this.guiFolder = v.guiFolder
            if (typeof this.guiFolder === "string") {
                this.guiFolder = guiMenus[this.guiFolder.toLowerCase()]
            }
            if (!this.guiFolder) {
                this.guiFolder = guiMenus.physics
            }
        } else {
            // Static mode: only register inputs needed for the current method
            if (this.method === "moving" || this.method === "movingPolyEdge" || this.method === "sliding" || this.method === "savgol") {
                this.input("window")
                this.optionalInputs(["iterations", "polyOrder", "edgeOrder", "fitWindow"])
            }
            if (this.method === "timed" || this.method === "spline") {
                this.optionalInputs(["window", "intervals", "iterations", "dataTrack", "polyOrder", "edgeOrder", "fitWindow"]);
            }
            if (this.method === "catmull") {
                this.input("tension")
                this.input("intervals")
            }
        }

        if (this.in.dataTrack) {
            this.jitterSeconds = v.jitterSeconds ?? 0;
            this.addSimpleSerial("jitterSeconds");
            this.useGroundSpeed = v.useGroundSpeed ?? true;
            this.addSimpleSerial("useGroundSpeed");
        }
        this.frames = this.in.source.frames;
        this.useSitFrames = this.in.source.useSitFrames;

        this.copyData = v.copyData ?? false;

        this._needsRecalculate = true;

        if (this.isDynamicSmoothing) {
            this._setupDynamicSmoothingGUI()
        }

        this.exportable = v.exportable ?? false;
        if (this.exportable) {
            NodeMan.addExportButton(this, "exportTrackCSV")
            NodeMan.addExportButton(this, "exportTrackKML")
        }
    }

    _setupDynamicSmoothingGUI() {
        if (this.smoothingMethodController) {
            this._updateParameterVisibility();
            return;
        }

        // Prefer an explicit guiFolder when provided, otherwise fall back to the window control's folder.
        const parameterFolder = this.guiFolder ?? this.in.window?.gui ?? guiMenus.physics;
        this.guiFolder = parameterFolder;

        const methods = ["none", "moving", "movingPolyEdge", "sliding", "savgol", "spline", "timed"];
        this.smoothingMethodController = this.guiFolder.add(this, "method", methods)
            .name(t("misc.smoothingMethod.label"))
            .tooltip(t("misc.smoothingMethod.tooltip"))
            .onChange(() => this._onMethodChanged());
        if (this.in.dataTrack) {
            this.jitterControl = this.guiFolder.add(this, "jitterSeconds", 0, 60, .5)
                .name(t("misc.trackJitter.label"))
                .tooltip(t("misc.trackJitter.tooltip"))
                .listen().onChange(() => this._onMethodChanged());
            const id = this.id;
            bindControllerUndo(this.jitterControl, () => this.jitterSeconds,
                value => NodeMan.get(id).jitterControl.setValue(value));
            this.speedControl = this.guiFolder.add(this, "useGroundSpeed")
                .name(t("misc.trackJitter.speed")).tooltip(t("misc.trackJitter.speedTooltip"))
                .listen().onChange(() => this._onMethodChanged());
            bindControllerUndo(this.speedControl, () => this.useGroundSpeed,
                value => NodeMan.get(id).speedControl.setValue(value));
            this.jitterShift = "";
            this.shiftControl = this.guiFolder.add(this, "jitterShift")
                .name(t("misc.trackJitter.shift")).tooltip(t("misc.trackJitter.shiftTooltip")).listen().disable();
        }
        // Set initial visibility, and defer a second pass to ensure the GUI is fully settled
        this._updateParameterVisibility();
        setTimeout(() => this._updateParameterVisibility(), 0);

        // Refresh visibility when the folder is opened
        this.guiFolder.onOpenClose((gui) => {
            if (!gui._closed) {
                this._updateParameterVisibility();
            }
        });
    }

    _onMethodChanged() {
        this._updateParameterVisibility();
        this.recalculateCascade();
        markSitchDirty();
        setRenderOne(true);
    }

    modDeserialize(v) {
        const previousMethod = this.method;
        super.modDeserialize(v);
        if (!["none", "moving", "movingPolyEdge", "sliding", "savgol", "spline", "timed", "catmull"].includes(this.method)) {
            this.method = previousMethod;
        }
        if (this.in.dataTrack) {
            this.jitterSeconds = Number.isFinite(this.jitterSeconds) ? Math.min(60, Math.max(0, this.jitterSeconds)) : 0;
        }
        this.smoothingMethodController?.updateDisplay();
        this._updateParameterVisibility();
        // Other input controls may be restored later in the same mods pass.
        this._needsRecalculate = true;
    }

    get hasGroundSpeed() {
        // The reported speed belongs to the aircraft, never a frame centre
        // or another target recorded in the same rows.
        const data = this.in.dataTrack;
        return data?.latCol === MISB.SensorLatitude && data.lonCol === MISB.SensorLongitude &&
            data.misb.some(row => Number.isFinite(row?.[MISB.PlatformGroundSpeed]) && row[MISB.PlatformGroundSpeed] > 0);
    }

    _updateParameterVisibility() {
        const isCatmull = this.method === "catmull";
        const isSpline = this.method === "spline" || this.method === "timed";
        const isDataTrackSpline = isSpline && !!this.in.dataTrack;
        const isNone = this.method === "none";
        const usesWindow = !isCatmull && !isDataTrackSpline && !isNone;
        const usesPoly = this.method === "savgol" || (isSpline && !isDataTrackSpline);
        const usesEdgeFit = this.method === "savgol" || this.method === "movingPolyEdge" || (isSpline && !isDataTrackSpline);
        const usesIntervals = isCatmull || (isSpline && !isDataTrackSpline);
        this.jitterControl?.show(this.method === "timed");
        this.speedControl?.show(this.method === "timed" && this.jitterSeconds > 0 && this.hasGroundSpeed);
        this.shiftControl?.show(this.method === "timed" && this.jitterSeconds > 0);

        if (this.in.window?.show) this.in.window.show(usesWindow);
        if (this.in.tension?.show) this.in.tension.show(isCatmull);
        if (this.in.intervals?.show) this.in.intervals.show(usesIntervals);

        if (this.in.polyOrder?.show) this.in.polyOrder.show(usesPoly);
        if (this.in.edgeOrder?.show) this.in.edgeOrder.show(usesEdgeFit);
        if (this.in.fitWindow?.show) this.in.fitWindow.show(usesEdgeFit);
    }


    exportTrackCSV(inspect=false) {
        return this.exportArray(inspect);

    }

    recalculate() {

        assert(this.in.source !== undefined, "CNodeSmoothedPositionTrack: source input is undefined, id=" + this.id)

        // Passthrough: if the source resolves (through a switch) to a lazily-
        // interpolated track that stores no per-frame array (the synthetic app
        // flight), don't bake. Delegate getValue/getValueFrame to the source so
        // the camera gets on-demand smooth values. Re-evaluated every cascade, so
        // switching camera tracks turns this on/off dynamically.
        const resolved = (typeof this.in.source.getObject === 'function')
            ? this.in.source.getObject() : this.in.source;
        // A reviewed analysis snapshot is already the final sampled trajectory.
        // Preserve it through output smoothers, including on saved-sitch reload.
        this.preservesAnalysisSnapshot = resolved?.isAnalysisSnapshot === true
            || resolved?.preservesAnalysisSnapshot === true;
        if (resolved?.lazyInterpolated === true || this.preservesAnalysisSnapshot) {
            this._passthrough = true;
            // Propagate the lazy flag so a smoother-of-this-smoother (e.g. the
            // ObjectTilt orientation smoothers chained off cameraTrackSwitchSmooth)
            // also takes the passthrough path instead of baking 414k entries.
            this.lazyInterpolated = true;
            this._constant = false;
            this.frames = this.in.source.frames;
            this.array = undefined;
            return;
        }

        // Constant-source fast path. When the resolved source returns the SAME position
        // for every frame (a fixed-camera CNodePositionLLA with no wind), the baked array
        // would be N identical entries — provably equal to serving that one value for every
        // frame, just without the O(frames) allocation that dominated camera-drag recalcs
        // on hours-long fromApp sitches. Re-evaluated every cascade (so toggling the camera
        // track on/off flips it). Gated to copyData===false (the camera/target/orient
        // smoothers; a copyData smoother would lose per-frame misbRow/color/vFOV). We set
        // lazyInterpolated=true so a smoother-of-this-smoother takes the existing passthrough
        // above and also skips baking — reusing the regression-tested propagation.
        if (!this.copyData && !this.in.dataTrack && resolved?.isConstantOverFrames === true) {
            this._passthrough = false;
            this._constant = true;
            this.lazyInterpolated = true;
            this._constantValue = this.in.source.p(0).clone();
            this.frames = this.in.source.frames;
            this.array = undefined;
            return;
        }

        this._passthrough = false;
        this._constant = false;
        this.lazyInterpolated = false;   // clear when the source is no longer lazy

        assert(!this.in.source._needsRecalculate,
            "CNodeSmoothedPositionTrack(" + this.id + "): direct lazy source " + this.in.source.id + " not supported; use a switch or materialize first");
        // A MISB array is baked on its original clock. Manual and start-time
        // offsets are applied at lookup, including fractional frames. Keep the
        // copied row and all filters on the same clock as the displayed track.
        const source = this.in.source;
        this.sourceArray = source.getTimeOffsetFrames?.() ? undefined : source.array;
        if (!this.sourceArray) {
            this.sourceArray = Array.from({length: source.frames}, (_, i) => {
                if (!this.copyData) return {position: source.p(i)};
                const original = source.v(i);
                return {...original, position: original.position?.clone() ?? source.p(i)};
            });
        }

        this.frames = this.in.source.frames;
        const isSpline = this.method === "spline" || this.method === "timed";
        if (isSpline && this.in.dataTrack) {
            // Sample on the source clock, including uneven record spacing.
            const dataTrack = this.in.dataTrack;
            const numPoints = dataTrack.misb.length;

            const startMS = resolved?.fixedStartTime ?? GlobalDateTimeNode.getStartTimeValue();
            const msPerFrame = (Sit.simSpeed ?? 1) * 1000 / Sit.fps;

            // Account for time offsets that CNodeTrackFromMISB applies
            const manualOffset = dataTrack.timeOffset ?? 0;
            const startTimeOffset = (typeof dataTrack.getTrackStartTimeOffsetSeconds === 'function')
                ? dataTrack.getTrackStartTimeOffsetSeconds() : 0;
            const totalOffsetFrames = (manualOffset + startTimeOffset) * Sit.fps;

            // Follow the source track's clock selection. Sync KLV positions and
            // angles must both use PES timing; UTC can drift relative to video.
            // Identity matching keeps an unrelated video from retiming a UTC track.
            const videoPTS = NodeMan.get("video", false)?.videoData?.framePTSus;
            const usePES = resolved?.pairingInfo?.mode === "pts"
                && resolved.pairingInfo.misbNode === dataTrack && videoPTS?.length >= 2;
            const sparseTime = i => usePES ? dataTrack.getRecordPTSms(i)
                : (dataTrack.getTime(i) - startMS) / msPerFrame - totalOffsetFrames;
            const frameTime = f => {
                if (!usePES) return f;
                const shiftedFrame = f + totalOffsetFrames;
                const i = Math.max(0, Math.min(videoPTS.length - 2, Math.floor(shiftedFrame)));
                // Fractional offsets use the real frame intervals, including gaps.
                return (videoPTS[i] - videoPTS[0]
                    + (shiftedFrame - i) * (videoPTS[i + 1] - videoPTS[i])) / 1000;
            };

            // Collect valid sparse data point positions and their time coordinates.
            //
            // Fast path: the dataTrack's own recalculate (which the cascade
            // guarantees ran before us — it's an input) already baked
            // LLAToECEF(getLat, getLon, getAltHAE) for every valid slot into
            // dataTrack.array — the byte-identical expression getPosition(i)
            // would recompute, per point, per smoother, per tick (each with a
            // geoid interpolation and a geodetic conversion), plus a second
            // full isValid() pass re-deriving getAltMSL. A baked entry has
            // .position exactly when isValid(i) held at bake time.
            // NOT valid when the track is terrain dependent (AGL altitudes or
            // an active AGL lock): a terrain tile streaming in between the
            // bake and a smoother-only recalc would make a fresh getPosition
            // differ from the baked value — so those fall back to recomputing.
            const canUseBaked = !dataTrack.isTerrainDependent()
                && Array.isArray(dataTrack.array)
                && dataTrack.array.length === numPoints;

            const sparsePositions = [];
            const sparseTimes = [];
            const unitsPerSecond = usePES ? 1000 : 1000 / msPerFrame;
            const speeds = this.method === "timed" && this.jitterSeconds > 0 && this.useGroundSpeed &&
                this.hasGroundSpeed ? [] : undefined;
            for (let i = 0; i < numPoints; i++) {
                // Baked positions belong to the source. Keep parallel speed
                // samples aligned even when dropping an invalid position.
                const pos = canUseBaked ? dataTrack.array[i]?.position?.clone() :
                    dataTrack.isValid(i) ? dataTrack.getPosition(i) : undefined;
                if (!pos) continue;
                sparsePositions.push(pos);
                sparseTimes.push(sparseTime(i));
                if (speeds) {
                    const speed = dataTrack.misb[i]?.[MISB.PlatformGroundSpeed];
                    speeds.push(Number.isFinite(speed) ? speed / unitsPerSecond : undefined);
                }
            }

            this.bakeSpline(sparsePositions, sparseTimes, frameTime, unitsPerSecond, speeds);
            this.frames = this.array.length;

        } else if (this.method === "none") {
            this.array = []
            for (let i = 0; i < this.sourceArray.length; i++) {
                this.array.push({position: this.in.source.p(i)})
            }
            this.frames = this.array.length;
        } else if (isSpline) {
            // Build a spline from SavGol-smoothed samples, then resample per-frame.
            const [x, y, z] = this._extractSourceXYZ();

            var window = this.in.window ? this.in.window.v0 : 0
            var iterations = 1
            if (this.in.iterations)
                iterations = this.in.iterations.v0

            if (window > this.sourceArray.length - 3) {
                console.warn("Reducing the smoothing window to fit the available frames.")
                window = this.sourceArray.length - 3;
            }

            const isConstant = x.every(v => v === x[0]) && y.every(v => v === y[0]) && z.every(v => v === z[0]);

            let sx = x
            let sy = y
            let sz = z
            if (window > 0 && !isConstant) {
                const polyOrder = this.in.polyOrder ? this.in.polyOrder.v0 : 3;
                const edgeOrder = this.in.edgeOrder ? this.in.edgeOrder.v0 : polyOrder;
                const fitWindow = this.in.fitWindow ? this.in.fitWindow.v0 : window;
                sx = SavitzkyGolay(x, window, polyOrder, iterations, edgeOrder, fitWindow)
                sy = SavitzkyGolay(y, window, polyOrder, iterations, edgeOrder, fitWindow)
                sz = SavitzkyGolay(z, window, polyOrder, iterations, edgeOrder, fitWindow)
            }

            this.resampleControls(20, i => V3(sx[i], sy[i], sz[i]));
        } else if (this.method === "moving" || this.method === "movingPolyEdge" || this.method === "sliding" || this.method === "savgol") {

            const [x, y, z] = this._extractSourceXYZ();

            var window = this.in.window ? this.in.window.v0 : 0
            var iterations = 1
            if (this.in.iterations)
                iterations = this.in.iterations.v0

            var xs, ys, zs;

            if (window > this.sourceArray.length-3) {
                console.warn("Reducing the smoothing window to fit the available frames.")
                window = this.sourceArray.length - 3;
            }

            const isConstant = x.every(v => v === x[0]) && y.every(v => v === y[0]) && z.every(v => v === z[0]);

            if (window <= 0 || isConstant) {
                xs = x
                ys = y
                zs = z
            } else {
                if (this.method === "moving") {
                    xs = RollingAveragePolyEdge(x, window, iterations, 2, window)
                    ys = RollingAveragePolyEdge(y, window, iterations, 2, window)
                    zs = RollingAveragePolyEdge(z, window, iterations, 2, window)
                } else if (this.method === "movingPolyEdge") {
                    const edgeOrder = this.in.edgeOrder ? this.in.edgeOrder.v0 : 2;
                    const fitWindow = this.in.fitWindow ? this.in.fitWindow.v0 : window;
                    xs = RollingAveragePolyEdge(x, window, iterations, edgeOrder, fitWindow)
                    ys = RollingAveragePolyEdge(y, window, iterations, edgeOrder, fitWindow)
                    zs = RollingAveragePolyEdge(z, window, iterations, edgeOrder, fitWindow)
                } else if (this.method === "savgol") {
                    const polyOrder = this.in.polyOrder ? this.in.polyOrder.v0 : 2;
                    const edgeOrder = this.in.edgeOrder ? this.in.edgeOrder.v0 : polyOrder;
                    const fitWindow = this.in.fitWindow ? this.in.fitWindow.v0 : window;
                    xs = SavitzkyGolay(x, window, polyOrder, iterations, edgeOrder, fitWindow)
                    ys = SavitzkyGolay(y, window, polyOrder, iterations, edgeOrder, fitWindow)
                    zs = SavitzkyGolay(z, window, polyOrder, iterations, edgeOrder, fitWindow)
                } else {
                    xs = SlidingAverage(x, window, iterations)
                    ys = SlidingAverage(y, window, iterations)
                    zs = SlidingAverage(z, window, iterations)
                }
            }

            this.array = []
            for (var i = 0; i < x.length; i++) {
                this.array.push({position: V3(xs[i], ys[i], zs[i])})
            }
            this.frames = this.array.length;
        } else {
            // Keep legacy chordal geometry, including the last partial interval.
            this.resampleControls(10, i => this.in.source.p(i));
        }

        // Smoothing changes horizontal position as well as height. Sample the
        // surface at the FINAL position, including through camera/target smoothers,
        // so filtering cannot lift a locked road track or cut through a hill.
        const lock = getTrackAltitudeLock(this);
        if (lock) {
            // This pass replaces the ground columns that the last one used.
            if (lock.altitudeLockAGL) beginTrackGroundPass(lock, this);
            for (const entry of this.array) {
                entry.position = lock.altitudeLockAGL
                    ? pointAbove(getTrackGroundPoint(entry.position, lock, this), lock.altitudeLock)
                    : adjustHeightHAE(entry.position, lock.altitudeLock);
            }
        }

        // // if the source array has misbRows, then we need to copy them to the new array
        // // so that we can use them in the output
        // // this will be done in getValueFrame
        // assert(this.array !== undefined, "CNodeSmoothedPositionTrack: array is undefined, id=" + this.id)
        // for (let i = 0; i < this.sourceArray.length; i++) {
        //     if (this.sourceArray[i].misbRow !== undefined) {
        //         assert(this.array[i] !== undefined, "CNodeSmoothedPositionTrack: array[i] is undefined, i=" + i)
        //         this.array[i].misbRow = this.sourceArray[i].misbRow
        //     }
        // }

    }

    resampleControls(defaultIntervals, positionAt) {
        const intervalCount = Math.max(1, this.in.intervals?.v0 || defaultIntervals);
        const step = Math.max(1, Math.floor(this.frames / intervalCount));
        const times = [];
        for (let f = 0; f < this.frames; f += step) times.push(f);
        if (this.frames && times[times.length - 1] !== this.frames - 1) times.push(this.frames - 1);
        this.bakeSpline(times.map(positionAt), times);
    }

    bakeSpline(points, times, frameTime = f => f, timeUnitsPerSecond = 0, speeds) {
        this.jitterShift = "0 m";
        // Missing, duplicated or backwards timestamps do not define a moving
        // interval. Compact the local arrays without changing the input track.
        let n = 0;
        for (let i = 0; i < times.length; i++) {
            if (!Number.isFinite(times[i]) || (n && times[i] <= times[n - 1])) continue;
            points[n] = points[i];
            if (speeds) speeds[n] = speeds[i];
            times[n++] = times[i];
        }
        points.length = times.length = n;
        if (n < 2) {
            this.spline = undefined;
            this.array = Array.from({length: this.frames}, (_, f) => ({position: this.in.source.p(f)}));
            return;
        }
        const timed = this.method === "timed";
        if (timed && this.jitterSeconds > 0 && timeUnitsPerSecond > 0) {
            const adjusted = filterTrackJitter(points, times, this.jitterSeconds * timeUnitsPerSecond,
                speeds, getLocalUpVector);
            let max = 0;
            for (let i = 0; i < n; i++) max = Math.max(max, points[i].distanceTo(adjusted[i]));
            this.jitterShift = max.toFixed(2) + " m";
            points = adjusted;
        }
        this.spline = timed ? new TimedSpline(points, times) : new CatmullRomCurve3(points, false, "chordal");
        const sampler = timed ? this.spline : new CCachedCurveSampler(this.spline);
        this.array = [];
        // Monotonic bracket search, O(frames + points) even during time scrubs.
        let idx = 0;
        for (let f = 0; f < this.frames; f++) {
            const time = frameTime(f);
            while (idx < n - 2 && times[idx + 1] < time) idx++;
            const alpha = Math.max(0, Math.min(1, (time - times[idx]) / (times[idx + 1] - times[idx])));
            const position = V3();
            sampler.getPoint((idx + alpha) / (n - 1), position);
            this.array.push({position});
        }
    }

    // Extract per-frame x/y/z arrays for the smoothing functions, reading
    // positions straight out of this.sourceArray. By the time this is called,
    // recalculate() has guaranteed sourceArray exists — either the source's own
    // baked array, or one just built via source.p(i) — so going through
    // this.in.source.p(i) again (full getValue dispatch + a wrapper allocation
    // + a Vector3 clone per frame) is redundant work in a hot path that runs
    // for every smoother on every start-time scrub tick. Entries are usually
    // {position: Vector3} but may be a raw Vector3 (CNodeArray of positions).
    _extractSourceXYZ() {
        const len = this.sourceArray.length;
        const x = new Array(len);
        const y = new Array(len);
        const z = new Array(len);
        for (let i = 0; i < len; i++) {
            const entry = this.sourceArray[i];
            const pos = entry.position !== undefined ? entry.position : entry;
            x[i] = pos.x;
            y[i] = pos.y;
            z[i] = pos.z;
        }
        return [x, y, z];
    }

    getValueFrame(frame) {
        if (this._needsRecalculate) {
            this._needsRecalculate = false;
            this.recalculate();
        } else if (this.array && this.array.length < this.in.source.frames) {
            // The source track grew (e.g. MISB frame data finished loading
            // after this smoothed track was first recalculated) and the
            // recalculate cascade did not mark us dirty. Self-heal by
            // rebuilding now that we've been asked for a frame past the end.
            this.recalculate();
        }
        if (this._constant) {
            // Same value every frame; matches the {position} shape the baked array returns.
            return {position: this._constantValue};
        }
        if (this._passthrough) {
            return this.in.source.getValueFrame(frame);
        }
        // The baked positions include timing, altitude locks and endpoint handling.
        // Read the same values in playback, export and downstream analysis.
        if (this.array[frame] === undefined) assert(0, "CNodeSmoothedPositionTrack: array[frame] is undefined, frame=" + frame + " id=" + this.id)
        const pos = this.array[frame].position;

        if (this.copyData) {
            return {
                ...this.sourceArray[frame], // might have other data, if copyData was set
                ...{position: pos}
            }
        } else {
            // just a bit quicker to not copy the data if we don't have to
            return {position: pos}
        }

    }

    getValue(frame) {
        if (this._needsRecalculate) {
            this._needsRecalculate = false;
            this.recalculate();
        }
        if (this._constant) {
            return {position: this._constantValue};
        }
        if (this._passthrough) {
            return this.in.source.getValue(frame);
        }
        return super.getValue(frame);
    }

    exportArray(inspect = false) {
        // The _passthrough/_constant flags are only set in recalculate(); an export button
        // can fire before a cascade has run, so make them current first (mirrors the guard
        // in getValue/getValueFrame).
        if (this._needsRecalculate) {
            this._needsRecalculate = false;
            this.recalculate();
        }
        if (this._passthrough) {
            // No per-frame array to export; defer to the source if it can.
            if (typeof this.in.source.exportArray === 'function') {
                return this.in.source.exportArray(inspect);
            }
            return inspect ? null : undefined;
        }
        if (this._constant) {
            // Materialize transiently just for this (rare, user-initiated) export, so the
            // base CSV writer has a per-frame array; then drop it again. try/finally so a
            // throw in the base writer can't leave the big array materialized.
            this.array = new Array(this.frames);
            for (let f = 0; f < this.frames; f++) this.array[f] = {position: this._constantValue};
            try {
                return super.exportArray(inspect);
            } finally {
                this.array = undefined;
            }
        }
        return super.exportArray(inspect);
    }


    dump() {

        if (this.spline !== undefined) {
            var out = ""

            out += "frame,t,x,y,z,v\n"
            var lastPos = V3()
            this.spline.getPoint(0, lastPos)
            for (var f = 1; f < this.frames; f++) {
                var pos = V3()
                var t = f / (this.frames - 1)
                pos.copy(this.array[f].position)

                var v = pos.clone().sub(lastPos).length()

                out += f + ",";
                out += t + ",";
                out += pos.x + ",";
                out += pos.y + ",";
                out += pos.z + ",";
                out += v + "\n";

                lastPos = pos


                // last line no comma, lf
                //out += data[8][f] + "\n"
            }

            saveAs(new Blob([out]), "gimbalSpline.csv")
        }
    }


}
