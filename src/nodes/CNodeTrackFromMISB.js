import {getTrackGroundPoint} from "../TrackGround";
import {misbFrameClock, misbTimeOffsetFrames, videoForMISB} from "../MISBVideoTiming";
import {interpolate} from "../utils";
import {GlobalDateTimeNode, Globals, NodeMan, Sit} from "../Globals";
import {meanSeaLevelOffset} from "../EGM96Geoid";

import {MISB} from "../MISBUtils";
import {saveAs} from "file-saver";
import {CNodeTrack} from "./CNodeTrack";
import {assert} from "../assert";
import {CGeoJSON} from "../geoJSONUtils";
import {isLocal} from "../configUtils"
import stringify from "json-stringify-pretty-compact";
import {Vector3} from "three";
import {LLAToECEF, ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {pointAbove} from "../threeExt";

export class CNodeTrackFromMISB extends CNodeTrack {
    constructor(v) {

        const exportable = v.exportable ?? false;
        v.exportable = false; // we don't want the export button on the array

        super(v);
    //    this.kml = FileManager.get(v.cameraFile)

        this._columns = v.columns || ["SensorLatitude", "SensorLongitude", "SensorTrueAltitude", "AltitudeAGL"]

//        console.log("CNodeTrackFromMISB:constructor(): columns[2] = ",this._columns[2])

        this.input("misb")
        this.optionalInputs(["terrain"])

        this.frameRelativeTime = v.frameRelativeTime ?? false; // if true, the start time is fixed to the first time calculated

        this.cacheValues();


        this.addInput("startTime",GlobalDateTimeNode)
        this.recalculate()

        // Note: no separate elevationChanged listener here. CNodeMISBData (the
        // upstream data node) already listens for that event and triggers a
        // recalculateCascade for AGL tracks — which calls our recalculate(),
        // which calls getPointBelowCached, which auto-detects stale cache
        // entries via elevationTileHasHigherZoom and re-samples them. Adding a
        // listener here would just double every cascade.

        this.exportable = exportable;
        if (this.exportable) {
            NodeMan.addExportButton(this, "exportTrackCSV")
            NodeMan.addExportButton(this, "exportTrackKML")
            NodeMan.addExportButton(this, "exportMISBCompliantCSV")
            if (isLocal) {
                if (Sit.isCustom) {
                    // limited to local custom use, as it triggers "more than one export button" warning
                    NodeMan.addExportButton(this, "exportGEOJSON")
                    NodeMan.addExportButton(this, "exportALLGEO")
                    NodeMan.addExportButton(this, "exportCustom1")
                }
            }
        }
    }


    cacheValues() {
        const misb = this.in.misb;
        misb.selectSourceColumns(this._columns);
        this.latArray = [];
        this.lonArray = [];
        this.rawAltArray = [];
        this.timeArray = [];
        this.validArray = [];
        this.filterRevision = misb.filterRevision;
        this.aglArray = misb.useAGL ? [] : null;

        const len = this.inputs.misb.misb.length;
        for (let i = 0; i < len; i++) {
            this.latArray.push(misb.getLat(i));
            this.lonArray.push(misb.getLon(i));
            const raw = misb.getRawAlt(i);
            // Repairs are absolute MSL heights including the offset. Convert them
            // back to the source datum so adjustAlt applies the offset only once.
            let height = raw;
            if (misb.altitudeFixedSlots?.has(i)) {
                height = (misb.needsGeoidToHAE() ? misb.getAltMSL(i) : misb.getAltHAE(i))
                    - (misb.altitudeOffset ?? 0);
            }
            this.rawAltArray.push(height);
            if (this.aglArray) {
                const agl = Number(misb.misb[i][misb.altCol] ?? 0);
                this.aglArray.push(agl + (height - raw));
            }

            this.timeArray.push(misb.getTime(i));
            this.validArray.push(misb.isValid(i));
        }
    }

    // Pick the terrain node we'll cache against. Optional input wins; otherwise
    // fall back to the global TerrainModel. Returns null if no terrain available
    // — callers must handle that (the recalculate loop falls back to the
    // existing per-vertex elevationAtLL path in that case).
    _resolveTerrainNode() {
        return this.in.terrain ?? NodeMan.get("TerrainModel", false) ?? null;
    }

    // Per-frame AGL offset: altitudeLockAGL takes precedence (display-driven
    // override). Otherwise use the per-frame interpolated raw column value as
    // an AGL height (the useAGL=true case). For useAGL we have to pass the
    // *interpolated* offset in to the cache lookup, so we compute it inline.
    _aglOffsetForFrame(misb, slot, fraction, nextSlot = slot + 1) {
        if (misb.isAGLLockActive()) {
            return misb.altitudeLock;
        }
        if (misb.useAGL) {
            const offset = interpolate(this.aglArray[slot], this.aglArray[nextSlot], fraction);
            return offset + (misb.altitudeOffset ?? 0);
        }
        return 0; // not used for non-AGL paths
    }

    modSerialize() {
        const result = {
            ...super.modSerialize(),
        };
        // Persist the elevation cache so a sitch that's already been viewed at
        // high zoom hands out correct ground altitudes on first reload, with
        // zero dependence on tile-build timing. Sparse-by-construction: only
        // frames that have been queried have entries.
        const elevCache = this.serializeElevationCache();
        if (elevCache) result.elevationCache = elevCache;
        return result;
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        if (v.elevationCache !== undefined) {
            this.deserializeElevationCache(v.elevationCache);
            // No explicit recalculateCascade here. The constructor's recalculate
            // already populated this.array from current terrain; the upstream
            // CNodeMISBData listener will fire a cascade when terrain settles
            // (or has already), and that cascade re-runs our recalculate which
            // hits the now-restored cache entries via getPointBelowCached.
        }
    }


    // export the track as a CSV file (only used for testing Custom1 import functionality
    exportCustom1(inspect = false) {
        let csv = "TIME,MGRS,LAT_DMS,LON_DMS,LAT,LONG,LAT_DDM,LON_DDM,ALTITUDE,AIRCRAFT,CALLSIGN,SPEED_KTS\n"
        const misb = this.in.misb;
        misb.selectSourceColumns(this._columns);
        var points = misb.misb.length
        const id = this.shortName ?? this.id;
        for (let slot = 0; slot < points; slot++) {
            const time = misb.getTime(slot);
            const date = new Date(time)
            // we want one with the seconds, not the milliseconds
            const dateStr = date.toISOString().slice(0,19)+"Z";
            csv += dateStr + ","
                + "," + "," + ","
                + misb.getLat(slot) + "," + misb.getLon(slot) + ","
                + "," + ","
                + misb.getAltMSL(slot) + ","
                + "F-15" + ","+ id + ","
                + 0 + "\n" // speed is currently ignored


        }
        if (inspect) {
            return {
                desc: "Custom1 Export",
                csv: csv,
            }
        }
        else {
            saveAs(new Blob([csv]), "Custom1-" + this.id + ".csv")
        }

    }

    // The time offsets getValue() applies, in frames:
    // - timeOffset: manual fine-tuning slider (seconds)
    // - trackStartTime: absolute start time override (computed to seconds)
    getTimeOffsetFrames() {
        return misbTimeOffsetFrames(this.in.misb, Sit, this.pairingInfo?.mode === "pts");
    }

    ensureRecalculated() {
        // The cascade skips a raw track with no visible display output. An
        // exporter or an angle column may still be the next reader.
        if (this.filterRevision !== this.in.misb.filterRevision) this._needsRecalculate = true;
        super.ensureRecalculated();
    }

    getValue(frameFloat) {
        const frame = frameFloat + this.getTimeOffsetFrames();
        // A position-only blend would retain the earlier frame's angle, LLA
        // and time. Sample the source rows at the actual shifted instant.
        if (this._sampleMISB && (!Number.isInteger(frame) || frame < 0 || frame >= this.frames)) {
            this.ensureRecalculated();
            return this._sampleMISB(frame);
        }
        return super.getValue(frame);
    }

    // dataFrameSpan in sitch frames: moved by the same offsets getValue() applies. Read
    // live, because the offset slider changes the offset without a recalculate. null when
    // there is no valid data; undefined before the first recalculate.
    getDataFrameSpan() {
        const span = this.dataFrameSpan;
        if (!span) return span;
        const offsetFrames = this.getTimeOffsetFrames();
        return {first: span.first - offsetFrames, last: span.last - offsetFrames};
    }


    exportGEOJSON(inspect=false) {
        const geo = new CGeoJSON()

        const json = JSON.stringify(geo.json)

        console.log("CNodeTrackFromMISB:exportGEOJSON(): json = ", json)

        if (inspect) {
            return {
                desc: "GEOJason Export",
                json: json,
            }
        }
        else {
            saveAs(new Blob([json]), "trackFromMISB-" + this.id + ".json")
        }
    }


    addToGeoJSON(geo) {
        const misb = this.in.misb;
        misb.selectSourceColumns(this._columns);
        var points = misb.misb.length
        const id = this.id;
        for (let slot = 0; slot < points; slot++) {
            geo.addPoint(id, misb.getLat(slot), misb.getLon(slot), misb.getAltMSL(slot), misb.getTime(slot))
        }
    }

    // export ALL the misb derived tracks as GEOJSON
    exportALLGEO(inspect=false) {
        if (inspect) {
            return {
                desc: "ALL GEOJason Export",
                json: "{... all the tracks in GeoJSON format ...}",
            }
        }
        const geo = new CGeoJSON();
        let name = "";
        NodeMan.iterate((key, node) => {
            if (node instanceof CNodeTrackFromMISB) {
                name += node.id + "_";
                node.addToGeoJSON(geo);
            }
        })

        const json = stringify(geo.json, {maxLength: 180, indent: 2})
        console.log("CNodeTrackFromMISB:exportGEOJSON(): json = ", json)
        saveAs(new Blob([json]), name+".json")
    }


    exportTrackCSV(inspect=false) {
       this.ensureRecalculated();
       return this.exportArray(inspect);
    }


    patchColumn(misb, column, test, defaultValue)
    {
        // first find the first valid value (if any)
        const points = misb.misb.length;
        let validValue;
        for (let slot = 0; slot < points; slot++) {
            const value = misb.misb[slot][column]
            if (value !== undefined && value !== null) {
                const valueNumber = Number(value)
                // use only valid FOV values
                if (test(valueNumber)) {
                    validValue = value
//                    console.log("CNodeTrackFromMISB:recalculate(): FIRST validValue = " + validValue);
                    break
                }
            }
        }

        if (validValue === undefined) {
            if (defaultValue !== undefined) {
                validValue = defaultValue
            } else {
//                console.log(this.id + " CNodeTrackFromMISB:recalculate(): No valid patch values found, column = " + column);
                return false
            }
        }

        // // now go over all the slots, if invalid, then patch with validValue
        // // if valid, then update validValue
        for (let slot = 0; slot < points; slot++) {
            const value = misb.misb[slot][column]
            if (value !== undefined && value !== null) {
                const valueNumber = Number(value)
                // use only valid values, so if this is valid, we'll use it for subsequent invalid rows
                if (test(valueNumber)) {
                    validValue = value
                } else {
                    console.log("Replacing invalid "+column + " value: " + value + " with validValue = " + validValue)
                    misb.misb[slot][column] = validValue;
                }
            } else {
                misb.misb[slot][column] = validValue;
            }

          //  console.log("CNodeTrackFromMISB:recalculate(): slot = " + slot + " misb.misb[slot][column] = " + misb.misb[slot][column]);
        }
        return (validValue !== undefined)
    }
    

    // the data track is no more, and now we will make this direcly from the MISB data
    // and add gettor function to the MISB data node in CNodeMISBData.js
    // start with the postin and FOV.

    recalculate() {
       // var startTime = this.in.startTime.getStartTimeString()
        let msStart = this.in.startTime.getStartTimeValue()

        if (this.frameRelativeTime) {
            // tracks that have a fixed start time used the first time they were calculated
            // this ensure they don't move around if the start time changes
            if (this.fixedStartTime !== undefined) {
                // if we have a fixed start time, use that instead
                msStart = this.fixedStartTime;
            } else {
                this.fixedStartTime = msStart; // cache it for later use
            }
        }



        const misb = this.in.misb;
        misb.selectSourceColumns(this._columns);

        this.array = [];
        this.frames = Sit.frames;
        this.useSitFrames = true; // flag to say we need recalculate if Sit.frames changes

        // Refresh terrain heights and changes to filtered rows, including disabling the filter.
        if (misb.useAGL || misb.filterRevision !== this.filterRevision) {
            this.cacheValues();
        }

        assert(this.frames === Math.floor(this.frames),`Frames must be an integer, it's ${this.frames}`)

     //   const data = this.in.timedData.data;

        // now find the first time pair that our start time falls in

//        console.log("Start time: "+ startTime+" = "+msStart+" ms")
        var points = misb.misb.length
        assert(points > 0, "Not enough data to make a track for " + this.id)
        // Each frame's sitch time is computed DIRECTLY from its index, and not
        // truncated. It used to be an accumulated `frameTime += simSpeed/fps`
        // passed through Math.floor(frameTime*1000): three hundred additions of
        // 1/30 give 9.999999999999975 s, the floor made that 9999 ms, and the row
        // stamped 10.000 s was not reached until the NEXT frame. The position was
        // only a millisecond out, but the angle columns are keyframed at the frame
        // where the row changes (ExpandMISBKeyframes), so every sightline direction
        // ran a frame behind its position — 0.037° on a sightline sweeping 0.07°
        // per frame. (f * 1000 * simSpeed) / fps is exact whenever the true time
        // is representable, which it is for every row that sits on a frame.
        const msPerFrameNumerator = 1000 * Sit.simSpeed;


        // patch the fov values in the misb column, overwriting any ilegal or missing values

        // EXTRACT as not changing
        let validFOV = this.patchColumn(misb, MISB.SensorVerticalFieldofView,
            (n) => {return !isNaN(n) && n > 0 && n < 180;}
        )

        // 360 is a valid wind direction (a north wind, as soundings report it).
        // It was rejected before, so patchColumn gave it the previous row's
        // direction.
        const validWindDir = (n) => !isNaN(n) && n >= 0 && n <= 360;
        // Tag 36 is metres per second (ST 0601), so 400 is a very loose
        // sanity filter for junk cells, not a physical wind limit.
        const validWindSpd = (n) => !isNaN(n) && n >= 0 && n < 400;
        if (misb.holdDataEnds) {
            // A sounding: its rows are levels, and CNodeAtmosphericProfile
            // builds the profile from these same rows. Filling a gap with the
            // level below would show that level's wind as data at the gap, so
            // clear a bad value and leave the gap: the profile interpolates
            // across it from the levels that have wind.
            for (const row of misb.misb) {
                if (row[MISB.WindDirection] != null && !validWindDir(Number(row[MISB.WindDirection]))) row[MISB.WindDirection] = null;
                if (row[MISB.WindSpeed] != null && !validWindSpd(Number(row[MISB.WindSpeed]))) row[MISB.WindSpeed] = null;
            }
        } else {
            this.patchColumn(misb, MISB.WindDirection, validWindDir);
            this.patchColumn(misb, MISB.WindSpeed, validWindSpd);
        }


        const rSitLat = Sit.lat * Math.PI / 180
        const rSitLon = Sit.lon * Math.PI / 180

        // convert ECEF (ecefX, ecefY, ecefZ) to ENU (east, north, up)
        const cosSitLat = Math.cos(rSitLat)
        const sinSitLat = Math.sin(rSitLat)
        const cosSitLon = Math.cos(rSitLon)
        const sinSitLon = Math.sin(rSitLon)

        const lon1 = rSitLon
        const lat1 = rSitLat




        // Pre-compute ellipsoid constants for per-vertex ECEF conversion
        const eqR = Globals.equatorRadius;
        const polR = Globals.polarRadius;
        const _e2 = (eqR * eqR - polR * polR) / (eqR * eqR);
        const _ratio = (polR * polR) / (eqR * eqR);

        // Resolve a terrain node once if we'll need it. AGL paths route through
        // the inherited per-frame elevation cache (CNodeTrack.getPointBelowCached)
        // for two reasons: (1) lookups are O(1) hash hits after the cache fills,
        // and (2) the cache is serialized in modSerialize, so reloading a sitch
        // gives correct ground altitudes immediately — eliminating the load-order
        // race where elevationAtLL() returned a too-low value because terrain
        // tiles for the track region hadn't built yet at first recalculate.
        const useAGLPath = misb.isTerrainDependent();
        const lockToVisibleGround = useAGLPath && misb.isAGLLockActive();
        const terrainNode = useAGLPath ? this._resolveTerrainNode() : null;

        // If frame count changed (e.g., Sit.frames updated), drop a stale cache
        // rather than risk frame-vs-cache index drift.
        if (this.elevationCache && this.elevationCache.length !== Sit.frames) {
            this.elevationCache = null;
        }

        // PES-PTS-based KLV lookup (MISB ST 0604 synchronous-mode pairing).
        // When the KLV substream came through Sitrec's TS demuxer, every
        // KLV record retains the PES PTS the encoder stamped on it, on the
        // same PCR-locked timeline as the video frame PTS values. Pairing
        // by PES PTS gives the per-frame association the standard intends
        // — eliminates wall-clock vs. encoder-clock divergence entirely,
        // including the gap-stretch issue that affects this kind of file.
        // Falls back to the wall-clock-based lookup when either side lacks
        // PES timing (KLV from a flat .klv file, image-source video, etc.).
        let usePESPTS = false;
        let pesTimeArray = null;
        const videoView = videoForMISB(NodeMan, this.in.misb.misb);
        const videoData = videoView?.videoData;
        // Two conditions for PES PTS pairing to be valid:
        //   1. The video's framePTSus is real (from PES headers) — not synthetic
        //      uniform i × frameDuration. Synthetic stamps lie about dropped-frame
        //      timing, which silently corrupts pairing past the first frame loss.
        //   2. The KLV records have PES PTS too (from a TS-demuxed sync-mode source).
        // Without (1) we'd be matching real KLV PCR timestamps to a fake video
        // timeline; without (2) we have no per-record PCR anchor on the KLV side.
        const ptsAvailable = videoData &&
            typeof videoData.getFrameTimeMs === "function" &&
            videoData.getFrameTimeMs(0) !== null &&
            (typeof videoData.hasRealFramePTS !== "function" || videoData.hasRealFramePTS());
        if (ptsAvailable && this.in.misb.hasRecordPTS && this.in.misb.hasRecordPTS()) {
            // KLV pesPTSus is already shifted to share the video's PCR
            // origin (parseKLVFile subtracts videoFirstPESus when the TS
            // demuxer provides it). So values are "ms since first video
            // frame on the PCR clock," matching the normalized
            // framePTSus axis. Negative values are valid — they indicate
            // KLV records emitted *before* video frame 0, which the
            // binary search handles correctly.
            pesTimeArray = new Array(points);
            for (let i = 0; i < points; i++) {
                const us = this.in.misb.misb.pesPTSus[i];
                pesTimeArray[i] = (typeof us === "number") ? us / 1000 : null;
            }
            // Require monotonically increasing PES PTS values for binary
            // search to work. If any are null/non-monotonic, abandon the
            // PES path and fall back to wall-clock.
            let monotonic = true;
            for (let i = 1; i < points; i++) {
                if (pesTimeArray[i] === null || pesTimeArray[i-1] === null ||
                    pesTimeArray[i] < pesTimeArray[i-1]) {
                    monotonic = false; break;
                }
            }
            if (monotonic) {
                usePESPTS = true;
                const wrappedTag = (videoData && typeof videoData.getPatchStats === "function") ? " [wrapped]" : "";
                console.log(`CNodeTrackFromMISB(${this.id}): using MISB ST 0604 PES PTS pairing${wrappedTag} for ${points} records (klv span ${(pesTimeArray[points-1]/1000).toFixed(3)}s)`);
            } else {
                console.warn(`CNodeTrackFromMISB(${this.id}): PES PTS not monotonic; falling back to wall-clock lookup`);
            }
        }

        // Reference array used by the binary search / interpolation. Either
        // the existing UnixTimeStamp-based timeArray (wall-clock path) or
        // the PES-PTS-derived array (synchronous-mode path).
        const lookupTimes = usePESPTS ? pesTimeArray : this.timeArray;

        // Record the pairing decision so the Timing Analysis report can show
        // which KLV stream this track bound to and which mode resulted (see
        // CNodeDateTime.showTimingReport). "pts" = PES-PTS pairing
        // (synchronous, PCR-locked); "uts" = UnixTimeStamp wall-clock fallback
        // (asynchronous, nominal rate). In-memory diagnostic only; never
        // serialized. misbNode is a live reference used for identity matching
        // against the report's positional Stream list — no ids leak.
        this.pairingInfo = {
            mode: usePESPTS ? "pts" : "uts",
            hasRealVideoPTS: !!ptsAvailable,
            klvHasRecordPTS: !!(this.in.misb && this.in.misb.hasRecordPTS && this.in.misb.hasRecordPTS()),
            wrapped: !!(videoData && typeof videoData.getPatchStats === "function"),
            misbNode: this.in.misb,
            records: points,
        };

        const ptsAt = usePESPTS ? misbFrameClock(videoView, Sit) : null;

        // per-slot FOV conversion cache (see the validFOV block below)
        let fovSlot = -1;
        let fovValue = undefined;

        // The time span the data actually covers, as frame numbers of this array:
        // fractional, inclusive, half a frame wider each side, and NOT limited to the
        // array, as the data can start before frame 0 or end after the last frame.
        // Outside it the positions below, and getValue()'s reads past either end of the
        // array, are extrapolated. getDataFrameSpan() moves it by the time offsets
        // getValue() applies; CNode3DObject's "Hide Outside Track Data" reads that.
        // null when there is no valid data.
        const valid = [];
        let dataFirstMS = Infinity, dataLastMS = -Infinity;
        for (let i = 0; i < points; i++) {
            if (this.validArray[i] && Number.isFinite(lookupTimes[i])) {
                valid.push(i);
                dataFirstMS = Math.min(dataFirstMS, lookupTimes[i]);
                dataLastMS = Math.max(dataLastMS, lookupTimes[i]);
            }
        }
        this.dataFrameSpan = null;
        this._sampleMISB = null;
        if (!valid.length) {
            assert(false, "Track has no valid position samples");
            return;
        }
        // Preserve original row indices for angle and timestamp lookups.
        // Sorting only the index leaves raw files and their other columns intact.
        if (valid.some((i, j) => j && lookupTimes[i] < lookupTimes[valid[j - 1]])) {
            valid.sort((a, b) => lookupTimes[a] - lookupTimes[b]);
        }
        // For equal timestamps the last valid fix wins.
        let count = 0;
        for (const i of valid) {
            if (count && lookupTimes[valid[count - 1]] === lookupTimes[i]) count--;
            valid[count++] = i;
        }
        valid.length = count;

        if (dataFirstMS <= dataLastMS && !usePESPTS) {
            // the exact inverse of the wall-clock msNow below
            const toFrame = ms => (ms - msStart) * Sit.fps / msPerFrameNumerator;
            this.dataFrameSpan = {first: toFrame(dataFirstMS) - 0.5, last: toFrame(dataLastMS) + 0.5};
        }
        const halfFrameMS = 500 * (usePESPTS ? 1 : Sit.simSpeed) / Sit.fps;

        // Sequential baking advances one cursor. Fractional reads can seek
        // anywhere and use a binary search without moving the baking cursor.
        let cursor = 0;
        this._sampleMISB = (f, baking = false) => {
            // For PES-PTS mode, msNow is the video frame's PTS in ms,
            // relative to the first frame — same origin as pesTimeArray.
            // For wall-clock mode, use the sitch clock. A loaded video's PTS
            // cannot be used unless the KLV records also have PES PTS; otherwise
            // independent MISB-shaped tracks (KML/ADSB, CSV, STANAG, SRT, etc.)
            // get incorrectly retimed by whichever video happens to be loaded.
            let msNow = ptsAt ? ptsAt(f) : msStart + (f * msPerFrameNumerator) / Sit.fps;
            // PES-PTS times have no closed-form frame, so record the frames they cover
            if (baking && usePESPTS && msNow >= dataFirstMS - halfFrameMS && msNow <= dataLastMS + halfFrameMS) {
                this.dataFrameSpan ??= {first: f - 0.5, last: f + 0.5};
                this.dataFrameSpan.last = f + 0.5;
            }
            if (usePESPTS || misb.fireballObservedInterval || misb.holdDataEnds) {
                msNow = Math.max(dataFirstMS, Math.min(dataLastMS, msNow));
            }
            let index;
            if (baking) {
                while (cursor + 2 < count && lookupTimes[valid[cursor + 1]] <= msNow) cursor++;
                index = cursor;
            } else {
                let lo = 0, hi = count - 1;
                while (hi - lo > 1) {
                    const mid = (lo + hi) >>> 1;
                    if (lookupTimes[valid[mid]] <= msNow) lo = mid;
                    else hi = mid;
                }
                index = lo;
            }
            const slot = valid[index];
            const nextSlot = valid[index + 1] ?? slot;
            const fraction = slot === nextSlot ? 0 :
                (msNow - lookupTimes[slot]) / (lookupTimes[nextSlot] - lookupTimes[slot]);

            let lat = interpolate(this.latArray[slot], this.latArray[nextSlot], fraction);
            const lon0 = this.lonArray[slot], lon1 = this.lonArray[nextSlot];
            let lon = interpolate(lon0, lon1, fraction);
            if (Math.abs(lon1 - lon0) > 180) {
                const delta = ((lon1 - lon0) % 360 + 540) % 360 - 180;
                lon = ((lon0 + delta * fraction) % 360 + 540) % 360 - 180;
            }

            let pos;
            let alt;
            if (misb.fireballObservedInterval) {
                // Straight, constant-speed segment between measured ECEF positions.
                // This also avoids longitude-wrap artifacts at the antimeridian.
                pos = misb.getPosition(slot).clone().lerp(misb.getPosition(nextSlot), fraction);
                const lla = ECEFToLLAVD_radii(pos);
                lat = lla.x; lon = lla.y; alt = lla.z;
            } else if (useAGLPath && terrainNode) {
                // Cached AGL path. Probe the cache to get the ground point at
                // (lat, lon) plus the per-frame AGL offset. The cache hands out
                // monotonic-upgrade values (always the highest-zoom terrain seen),
                // and is persisted across saves — so this branch is deterministic
                // even on a cold reload before any terrain tile finishes building.
                const aglOffset = this._aglOffsetForFrame(misb, slot, fraction, nextSlot);
                const probe = LLAToECEF(lat, lon, 0);
                pos = baking ? this.getPointBelowCached(terrainNode, probe, aglOffset, f)
                    : terrainNode.getPointBelowWithTileInfo(probe, aglOffset).point;
                // Recover HAE altitude for diagnostics / lla[] export.
                const lla = ECEFToLLAVD_radii(pos);
                alt = lla.z;
            } else {
                // Non-AGL path (or terrain not yet available). Plain MSL column data
                // gets the geoid offset N added to become HAE (h = H + N). When the
                // value is already ellipsoidal -- HAE sources (STANAG cs="WGS_84",
                // MISB tag 75/78, TPHAE), useAGL data (getRawAlt adds terrain HAE via
                // elevationAtLL), or an active altitude lock (HAE by schema) --
                // needsGeoidToHAE() is false and the add is skipped; adding it anyway
                // would shift the track ~N metres (~16-30 m in CONUS).
                // Inlined ECEF math to keep this hot loop tight for KML/aircraft tracks.
                const altBase = misb.adjustAlt(interpolate(this.rawAltArray[slot], this.rawAltArray[nextSlot], fraction), lat, lon);
                alt = misb.needsGeoidToHAE() ? altBase + meanSeaLevelOffset(lat, lon) : altBase;

                const rLat = lat * Math.PI / 180
                const rLon = lon * Math.PI / 180
                const cosLat = Math.cos(rLat)
                const sinLat = Math.sin(rLat)
                const cosLon = Math.cos(rLon)
                const sinLon = Math.sin(rLon)
                const N = eqR / Math.sqrt(1 - _e2 * sinLat * sinLat);

                const ecefX = (N + alt) * cosLat * cosLon;
                const ecefY = (N + alt) * cosLat * sinLon;
                const ecefZ = (_ratio * N + alt) * sinLat;

                pos = new Vector3(ecefX, ecefY, ecefZ);
            }
            // A user-selected ground lock refers to the rendered surface. Keep
            // the elevation-map cache as the fallback while 3D tiles load.
            if (lockToVisibleGround) {
                pos = pointAbove(getTrackGroundPoint(pos, misb), misb.altitudeLock);
                alt = ECEFToLLAVD_radii(pos).z;
            }
            // const posY = pos.y;
            // pos.y = pos.z;
            // pos.z = -posY;
            //const pos = new Vector3(ecef_enu.x, ecef_enu.z, -ecef_enu.y)


            // end expanded LLAToECEF
            ///////////////////////////////////////////////////////////////////////



            // end product, a per-frame array of positions
            // that is a track.

            if (Number.isNaN(pos.x))
                assert(0,"CNodeTrackFromMISB:recalculate(): pos.x NaN " + "lat = " + lat + " lon = " + lon + " alt = " + alt)

            // minumum data that is needed (no clone need as it's done in the expanded LLAToECEF)
            const product = {position: pos, lla:[lat,lon,alt]}

            // // uniterpolated extra fields
            // const extraFields = [
            //     "focal_len",
            //     "heading",
            //     "pitch",
            //     "roll",
            //     "gHeading",
            //     "gPitch",
            //     "gRoll",
            // ]

            // only copy the vFov if it's actually there
            // need this check for drag-and-drop
            // (converted per slot, not per frame — the slot advances every
            // few frames, so caching the Number() conversion is exact)
            if (validFOV) {
                if (slot !== fovSlot) {
                    fovSlot = slot;
                    fovValue = undefined;
                    const misbFOV = misb.misb[slot][MISB.SensorVerticalFieldofView]
                    if (misbFOV !== undefined) {
                        const misbFOVNumber = Number(misbFOV)
                        // use only valid FOV values
                        if (!isNaN(misbFOVNumber) && misbFOVNumber > 0 && misbFOVNumber < 180) {
                            fovValue = misbFOVNumber;
                        } else {
                            assert(0, "CNodeTrackFromMISB:recalculate(): invalid FOV value: " + misbFOV)
                        }
                    }
                }
                if (fovValue !== undefined) {
                    product["vFOV"] = fovValue;
                }
            }

            // (interpolated LLA for exporting is already in the product literal above)

            // we store a reference to the misb row for later use
            // so we can extract other data from it as needed
            product["misbRow"] = misb.misb[slot];
            // The other bracketing row and where this frame sits between the two,
            // so a per-column consumer (ExpandMISBKeyframes) can interpolate a
            // column on the SAME time rule the position above used, instead of
            // quantising the row to the first frame that reached it.
            product["misbNextRow"] = misb.misb[nextSlot];
            product["misbFraction"] = fraction;


            return product;
        };
        for (let f = 0; f < Sit.frames; f++) this.array.push(this._sampleMISB(f, true));


    }

}

