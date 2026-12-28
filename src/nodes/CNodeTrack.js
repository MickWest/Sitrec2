import {CNodeEmptyArray, exportPositionLLA} from "./CNodeArray";
import {assert} from "../assert";
import {GlobalDateTimeNode, NodeMan, Sit} from "../Globals";
import {ECEFToLLAVD_radii, LLAToECEF} from "../LLA-ECEF-ENU";
import {EventManager} from "../CEventManager";
import {getAzElFromPositionAndForward} from "../SphericalMath";
import {showError} from "../showError";
import {MISB} from "../MISBUtils";
import {saveAs} from "file-saver";
import {extractRoll} from "../CameraRoll";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {clampTerrainElevationHAE, terrainCacheMatchesLocation} from "./trackElevationUtils";
import {raycastGroundElevationFast} from "../raycastGround";
import {ecefDisplacementToENU, headingSpeedFromENU, METERS_PER_FOOT} from "../TrackExportMath";

// Follow the same source-time fraction as the position. Use a finite
// full-range angle when present. A missing endpoint cannot define a slope.
function telemetryField(frame, column, wrap = 0, fullColumn) {
    const read = row => Number.isFinite(row?.[fullColumn]) ? row[fullColumn] : row?.[column];
    const a = read(frame.misbRow);
    const b = read(frame.misbNextRow);
    const t = frame.misbFraction;
    if (!Number.isFinite(t) || t === 0 || !frame.misbNextRow) return a ?? "";
    if (t === 1) return b ?? "";
    if (a == null || a === "" || b == null || b === "") return "";
    let delta = b - a;
    if (wrap && Math.abs(delta) > 180) delta -= Math.sign(delta) * 360;
    const value = Number(a) + t * delta;
    if (!Number.isFinite(value)) return "";
    if (wrap === 360) return ((value % 360) + 360) % 360;
    if (wrap === 180) return ((value % 360) + 540) % 360 - 180;
    return value;
}

export class CNodeTrack extends CNodeEmptyArray {
    constructor(v) {
        super(v);

        // our mjor overhead is recalculating tracks
        // so we don't want to do it if not needed, so there's a check in the recalculateCascade logic
        // that will check the number of display outputs there are in the outputs and descendents of
        // a node with checkDisplayOutputs set to true
        // and skip the recalculation if there are no display outputs
        this.checkDisplayOutputs = true;
        this.elevationCache = null;
        this._needsRecalculate = false;

        // Opt-in: offer this track in the traverse analysis "Truth Track"
        // dropdown even though it is not a TrackManager data track. That
        // dropdown is normally sourced from imported data tracks; sitch-built
        // reference paths (e.g. the hand-authored Lantern/UAP spline solutions
        // in the legacy Aguadilla sitch) have no TrackManager entry, so they
        // declare themselves here. Set to a string to name the menu entry, or
        // just true to use the node's menuText/id.
        if (v.truthTrackCandidate) {
            this.truthTrackCandidate = v.truthTrackCandidate;
        }
    }

    // Ensure deferred recalculation has run. Call this instead of recalculate()
    // when you need the data to be ready (e.g. before reading .array directly,
    // or when eagerly materializing a track from external code).
    // Calling recalculate() directly still works but won't clear the lazy flag,
    // causing a redundant second pass from getValue/getValueFrame.
    ensureRecalculated() {
        if (this._needsRecalculate) {
            this._needsRecalculate = false;
            this.recalculate();
            assert(!this._needsRecalculate,
                this.id + ": recalculate() left _needsRecalculate set");
        }
    }

    // Lazy recalculation: if a subclass deferred its constructor recalculate
    // (by setting _needsRecalculate = true instead of calling this.recalculate()),
    // the first data access triggers the recalculation on demand.
    // This avoids expensive O(frames) computation for track nodes that are never accessed
    // (e.g. traverse modes not selected by the switch).
    // The check is in both getValue and getValueFrame because CNodeSwitch calls
    // getValueFrame directly on its inputs, bypassing getValue.
    getValue(f) {
        this.ensureRecalculated();
        return super.getValue(f);
    }

    getValueFrame(f) {
        this.ensureRecalculated();
        // lazy assert message — this is the hottest read path in a recalc
        // cascade; the eager concat ran on every call in dev builds
        if (this.array.length === 0) assert(0,
            this.constructor.name + " " + this.id + ": array empty after ensureRecalculated");
        return super.getValueFrame(f);
    }

    getPointBelowCached(terrainNode, pos, agl, frame) {
        if (!this.elevationCache) {
            this.elevationCache = new Array(this.frames).fill(null);
        }

        const LLA = ECEFToLLAVD_radii(pos);
        const cached = this.elevationCache[frame];
        if (cached) {
            if (terrainCacheMatchesLocation(cached, LLA.x, LLA.y)
                && cached.tileZ >= 0
                && !terrainNode.elevationTileHasHigherZoom(cached.tileZ, cached.tileX, cached.tileY)) {
                return this._pointFromElevation(cached.lat, cached.lon, cached.elevation, agl);
            }
        }

        const info = terrainNode.getPointBelowWithTileInfo(pos, agl);
        this.elevationCache[frame] = {
            lat: LLA.x,
            lon: LLA.y,
            elevation: info.elevation,
            tileZ: info.tileZ,
            tileX: info.tileX,
            tileY: info.tileY,
        };
        return info.point;
    }

    refreshElevationCache(terrainNode, agl) {
        if (!this.elevationCache) return false;
        let changed = false;
        for (let f = 0; f < this.elevationCache.length; f++) {
            const entry = this.elevationCache[f];
            if (!entry) continue;
            let needsRefresh = false;
            if (entry.tileZ < 0) {
                needsRefresh = true;
            } else if (terrainNode.elevationTileHasHigherZoom(entry.tileZ, entry.tileX, entry.tileY)) {
                needsRefresh = true;
            }
            if (needsRefresh) {
                const pos = LLAToECEF(entry.lat, entry.lon, 0);
                const info = terrainNode.getPointBelowWithTileInfo(pos, agl);
                if (info.tileZ !== entry.tileZ || info.tileX !== entry.tileX || info.tileY !== entry.tileY) {
                    entry.elevation = info.elevation;
                    entry.tileZ = info.tileZ;
                    entry.tileX = info.tileX;
                    entry.tileY = info.tileY;
                    if (this.array && this.array[f]) {
                        this.array[f].position = info.point;
                    }
                    changed = true;
                }
            }
        }
        return changed;
    }

    _pointFromElevation(lat, lon, elevation, agl) {
        return LLAToECEF(lat, lon, clampTerrainElevationHAE(lat, lon, elevation) + agl);
    }

    // VFR Fix (VFRTimeline.js): cached ground elevations stay with their images.
    // refreshElevationCache writes an entry's point back into array[f], so an entry left
    // at its old frame number would move the track there.
    remapFrames(remap) {
        if (!this.elevationCache) return;
        const moved = [];
        this.elevationCache.forEach((entry, frame) => {
            if (entry) moved[remap(frame)] ??= entry;
        });
        this.elevationCache = moved;
    }

    serializeElevationCache() {
        if (!this.elevationCache) return null;
        const out = [];
        for (let f = 0; f < this.elevationCache.length; f++) {
            const e = this.elevationCache[f];
            if (e) {
                out.push([f, e.lat, e.lon, e.elevation, e.tileZ, e.tileX, e.tileY]);
            }
        }
        return out.length > 0 ? out : null;
    }

    deserializeElevationCache(data) {
        if (!data) return;
        this.elevationCache = new Array(this.frames).fill(null);
        for (const entry of data) {
            if (entry.length === 7) {
                const [f, lat, lon, elevation, tileZ, tileX, tileY] = entry;
                if (f < this.frames) {
                    this.elevationCache[f] = {lat, lon, elevation, tileZ, tileX, tileY};
                }
            } else if (entry.length === 6) {
                const [f, lat, lon, tileZ, tileX, tileY] = entry;
                if (f < this.frames) {
                    // Legacy cache entries did not store elevation, so force a fresh terrain lookup
                    // instead of reconstructing an incorrect HAE=0 ground point.
                    this.elevationCache[f] = {lat, lon, elevation: meanSeaLevelOffset(lat, lon), tileZ: -1, tileX, tileY};
                }
            }
        }
    }

    exportTrackCSV(inspect=false) {
        return this.exportArray(inspect);
    }

    // exportTrackKML now lives on CNodeArray — every node with per-frame
    // {position} or {lla} can emit a gx:Track, not just CNodeTrack subclasses.

    // The track of the simulated target the camera is aimed at — the ground
    // truth for the truth_* CSV columns. Prefer the custom sitch's raw Target
    // Track switch (the 3D object itself follows the raw selection, not the
    // smoothed variant); fall back to the camera's TrackToTrack controller
    // target for sitch families that use different node ids.
    resolveTruthTargetTrack() {
        let node = NodeMan.get("targetTrackSwitch", false);
        if (!node) {
            const ctrl = NodeMan.get("CameraLOSController", false);
            const t2t = ctrl && ctrl.inputs && ctrl.inputs["To Target"];
            node = (t2t && t2t.in && t2t.in.targetTrack) || null;
        }
        if (!node) return null;
        try {
            const p0 = node.p(0);
            if (p0 && Number.isFinite(p0.x) && Number.isFinite(p0.y) && Number.isFinite(p0.z)) {
                return node;
            }
        } catch (e) {
            // selection has no positional value — no truth track
        }
        return null;
    }

    // Ground intersection of one LOS (frame center): sphere-traced against the
    // terrain elevation map (the same data the terrain mesh is triangulated
    // from), falling back to the EGM96 geoid where no data is loaded. A mesh
    // raycast here matches the render slightly better but costs ~1 ms per ray
    // (no BVH on terrain tiles) — that was 25 of the 25.5 seconds of a
    // 20,000-frame MISB export. Returns an ECEF Vector3 or null when the ray
    // never meets the ground (e.g. camera looking up).
    frameCenterGroundPoint(frameData) {
        return raycastGroundElevationFast(frameData.position, frameData.heading);
    }

    exportMISBCompliantCSV(inspect=false) {
        // A track whose frames carry a heading VECTOR is a sensor LOS export
        // (e.g. the "Lines of Sight" JetLOSCameraCenter node). Only those get
        // the boresight-derived FrameCenter ground track and the simulated
        // target's truth_* columns; plain position tracks keep the original
        // column set unchanged. The isVector3 check matters: CNodeJetTrack
        // frames carry a NUMERIC heading (degrees), which must not be
        // mistaken for a boresight direction.
        const frame0 = this.frames > 0 ? this.v(0) : null;
        const isLOSExport = !!(frame0 && frame0.position && frame0.heading?.isVector3);
        const truthTrack = isLOSExport ? this.resolveTruthTargetTrack() : null;

        const headers = [
            "UnixTimeStamp",
            "SensorLatitude",
            "SensorLongitude",
            "SensorTrueAltitude",
            "SensorHorizontalFieldofView",
            "SensorVerticalFieldofView",
            "PlatformHeadingAngle",
            "PlatformPitchAngle",
            "PlatformRollAngle",
            "SensorRelativeAzimuthAngle",
            "SensorRelativeElevationAngle",
            "SensorRelativeRollAngle",
        ];
        if (isLOSExport) {
            // MISB tag 23/24/25 — where the camera boresight meets the ground.
            headers.push("FrameCenterLatitude", "FrameCenterLongitude", "FrameCenterElevation");
        }
        if (truthTrack) {
            // Client-convention truth columns (parseMISB1CSV re-imports these
            // as a "Truth" track): alt in feet MSL, heading deg true, speed kt.
            headers.push("truth_lat", "truth_long", "truth_alt", "truth_heading", "truth_speed");
        }
        let csv = headers.join(",") + "\n";

        const lookCamera = NodeMan.get("lookCamera", false);

        // ~0.5 s central-difference window for truth heading/speed, matching
        // the smoothing horizon used by the traverse-analysis truth metrics.
        const truthWindow = Math.max(1, Math.round(Sit.fps / 4));

        // Inspect mode only feeds the makeExportButton tooltip (header + one
        // example row) — bound the loop to a single row. Computing every frame
        // here ran the per-frame ground raycast at node CREATION time: ~10 s of
        // frozen UI loading a 20,000-frame sitch. Loop bound only — the truth
        // window clamp below stays on this.frames so the example row is
        // byte-identical to row 1 of a real export.
        const frameCount = inspect ? Math.min(1, this.frames) : this.frames;

        for (let f = 0; f < frameCount; f++) {
            const frameData = this.v(f);
            const timeMS = GlobalDateTimeNode.frameToMS(f);

            const lla = exportPositionLLA(frameData, true) ?? ["", "", ""];
            const vf = telemetryField(frameData, MISB.SensorVerticalFieldofView);
            let vFOV = frameData.misbNextRow && vf !== "" ? vf : frameData.vFOV ?? vf;
            let hFOV = telemetryField(frameData, MISB.SensorHorizontalFieldofView);

            if (vFOV === "" && lookCamera && lookCamera.camera) {
                vFOV = lookCamera.camera.fov;
                const aspect = lookCamera.camera.aspect;
                const vFovRad = vFOV * Math.PI / 180;
                const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
                hFOV = hFovRad * 180 / Math.PI;
            }

            let platformHeading = telemetryField(frameData, MISB.PlatformHeadingAngle, 360);
            let platformPitch = telemetryField(frameData, MISB.PlatformPitchAngle, 0, MISB.PlatformPitchAngleFull);
            let platformRoll = telemetryField(frameData, MISB.PlatformRollAngle, 180, MISB.PlatformRollAngleFull);

            let sensorAz = telemetryField(frameData, MISB.SensorRelativeAzimuthAngle, 360);
            let sensorEl = telemetryField(frameData, MISB.SensorRelativeElevationAngle);
            let sensorRoll = telemetryField(frameData, MISB.SensorRelativeRollAngle, 360);

            // heading must be a boresight VECTOR here (CNodeJetTrack frames
            // carry a numeric heading in degrees — not usable as a forward)
            if (frameData.heading?.isVector3 && frameData.position) {
                const [az, el] = getAzElFromPositionAndForward(frameData.position, frameData.heading);
                sensorAz = az;
                sensorEl = el;
                sensorRoll = 0; // default to 0 if the frame has no up vector (i.e. no orientation)

                if (frameData.up && frameData.right) {
                    sensorRoll = extractRoll(frameData.position, frameData.heading, frameData.up);

                    // clamp to 0 if very close
                    sensorRoll = Math.abs(sensorRoll) < 1e-6 ? 0 : sensorRoll;
                }


                platformHeading = 0;
                platformPitch = 0;
                platformRoll = 0;
            }

            const row = [
                timeMS,
                lla[0],
                lla[1],
                lla[2],
                hFOV,
                vFOV,
                platformHeading,
                platformPitch,
                platformRoll,
                sensorAz,
                sensorEl,
                sensorRoll,
            ];

            if (isLOSExport) {
                // Frame center: where this frame's boresight meets the ground.
                // With Tracking Wobble enabled this wobbles with the camera —
                // that is the point: the center ground track reflects what the
                // sensor actually recorded, while truth_* stays clean. It is
                // computed per frame (no step-and-interpolate shortcut à la
                // CNodeLOSTraverseTerrain, which would smear the wobble).
                let centerCells = ["", "", ""];
                if (frameData.position && frameData.heading?.isVector3) {
                    const hit = this.frameCenterGroundPoint(frameData);
                    if (hit) {
                        const hitLLA = ECEFToLLAVD_radii(hit);
                        // FrameCenterElevation (tag 25) is MSL: H = h - N
                        const elevMSL = hitLLA.z - meanSeaLevelOffset(hitLLA.x, hitLLA.y);
                        centerCells = [hitLLA.x, hitLLA.y, elevMSL];
                    }
                }
                row.push(...centerCells);
            }

            if (truthTrack) {
                let truthCells = ["", "", "", "", ""];
                try {
                    const tp = truthTrack.p(f);
                    if (tp && Number.isFinite(tp.x)) {
                        const tLLA = ECEFToLLAVD_radii(tp);
                        const tAltMSL = tLLA.z - meanSeaLevelOffset(tLLA.x, tLLA.y);
                        // heading/speed from a central difference around f,
                        // clamped at the clip ends
                        const f0 = Math.max(0, f - truthWindow);
                        const f1 = Math.min(this.frames - 1, f + truthWindow);
                        let headingCell = "";
                        let speedCell = "";
                        if (f1 > f0) {
                            const pA = truthTrack.p(f0);
                            const pB = truthTrack.p(f1);
                            const dtSec = (GlobalDateTimeNode.frameToMS(f1)
                                - GlobalDateTimeNode.frameToMS(f0)) / 1000;
                            if (pA && pB && Number.isFinite(pA.x) && Number.isFinite(pB.x)) {
                                const enu = ecefDisplacementToENU(pA, pB, tLLA.x, tLLA.y);
                                const hs = headingSpeedFromENU(enu.east, enu.north, dtSec);
                                if (hs) {
                                    headingCell = hs.headingDeg ?? "";
                                    speedCell = hs.speedKnots;
                                }
                            }
                        }
                        truthCells = [tLLA.x, tLLA.y, tAltMSL / METERS_PER_FOOT, headingCell, speedCell];
                    }
                } catch (e) {
                    // frame without a truth position — leave the cells empty
                }
                row.push(...truthCells);
            }

            csv += row.join(",") + "\n";
        }

        if (inspect) {
            return {
                desc: "MISB Compliant CSV",
                csv: csv,
            }
        } else {
            saveAs(new Blob([csv]), "MISB-" + this.exportFileStem() + ".csv")
        }
    }

    // calculate min and max LLA extents of the track
    // from the ECEF positions
    getLLAExtents() {
        // A track gives {position}. A fixed position (CNodePositionLLA, which is also what an
        // object on a manual position gives a track selector) gives the point itself.
        const pointAt = (f) => {
            const value = this.v(f);
            return value?.isVector3 ? value : value?.position;
        };
        if (pointAt(0) === undefined) {
            showError("No position data to find extents of track");
            return
        }
        let minLat = 90
        let maxLat = -90
        let minLon = 180
        let maxLon = -180
        let minAlt = 1000000
        let maxAlt = -1000000
        for (let f=0;f<this.frames;f++) {
            const LLA = ECEFToLLAVD_radii(pointAt(f))
            minLat = Math.min(minLat, LLA.x)
            maxLat = Math.max(maxLat, LLA.x)
            minLon = Math.min(minLon, LLA.y)
            maxLon = Math.max(maxLon, LLA.y)
            minAlt = Math.min(minAlt, LLA.z)
            maxAlt = Math.max(maxAlt, LLA.z)
        }
        return {minLat, maxLat, minLon, maxLon, minAlt, maxAlt}
    }


}



export function trackLength(node) {
    const frames= node.frames;
    var len = 0
    var A = node.p(0)
    for (var i=1;i<frames;i++) {
        var B = node.p(i)
        len += B.clone().sub(A).length()
        A = B;
    }
    return len;
}


export class CNodeTrackFromLLAArray extends CNodeTrack {
    constructor(v) {
        super(v);
        this.altitudeMode = v.altitudeMode ?? "absolute";
        this.showCap = v.showCap ?? false;
        // altitudeReference: "HAE" (default) or "MSL"
        // Note KML "absolute" altitudes are MSL (EGM96) per OGC KML 2.2/2.3 — the KML
        // feature import passes altitudeReference:"MSL" explicitly (CTrackFileKML).
        this.altitudeReference = v.altitudeReference ?? "HAE";


        // using events to recalculate the track when the terrain is loaded
        // which is more lightweight than recalculating all nodes
        // we just do this for nodes that are relative to the ground .0
        if (this.altitudeMode === "relativeToGround") {
            // Currently there's no facility for removing event listeners
            // they are just added and never removed
            // but are all cleared when a new sitch is loaded
            // possibly should have object responsible for removing their own listeners
            EventManager.addEventListener("elevationChanged", () => this.recalculateCascade());
        }
        this.recalculate();
    }


    setArray(array) {
        this.array = array;
        this.frames = this.array.length;
        if (this.showCap && this.altitudeMode === "relativeToGround") this.recalculate();
    }

    recalculate() {
        super.recalculate();
        // assume the elevation might have changed
        // so we recalculate the elevation of the center of the track
        // which we might need for Google Earth-style KML polygons with "Extend sides to Ground"

        this.centerElevation = 0; // default elevation in case we can't find the ground

        if (this.altitudeMode === "relativeToGround" && this.showCap && this.frames > 0) {
            // need the altitude to be relative to the ground
            // get the terrain
            const terrainNode = NodeMan.get("TerrainModel", false);
            if (terrainNode !== undefined) {
                // Closed rings repeat their first vertex. Average the unique
                // corners, wrapping longitudes across the antimeridian.
                const first = this.array[0], last = this.array[this.frames - 1];
                const closed = this.frames > 1 && first[0] === last[0] && first[1] === last[1];
                const count = this.frames - (closed ? 1 : 0);
                let lat = 0, sinLon = 0, cosLon = 0;
                for (let f = 0; f < count; f++) {
                    const [latitude, longitude] = this.array[f];
                    lat += latitude;
                    sinLon += Math.sin(longitude * Math.PI / 180);
                    cosLon += Math.cos(longitude * Math.PI / 180);
                }
                const lon = Math.atan2(sinLon, cosLon) * 180 / Math.PI;
                const center = LLAToECEF(lat / count, lon, 0);

                // Use elevation map lookup (not raycast) because terrain mesh geometry
                // updates asynchronously via recalculateCurve(), so raycast can hit
                // stale mesh positions when elevationChanged fires.
                this.centerGroundPoint = terrainNode.getPointBelow(center, 0, false);

                // Signed HAE keeps below-ellipsoid terrain below the surface.
                this.centerElevation = ECEFToLLAVD_radii(this.centerGroundPoint).z;
            }
        }

    }

    getValueFrame(frame) {
        const v = this.array[Math.floor(frame)];
        const lat = v[0]
        const lon = v[1];
        let alt = v[2];
        // Convert MSL altitude to HAE if needed (h = H + N)
        if (this.altitudeMode === "absolute" && this.altitudeReference === "MSL") {
            alt += meanSeaLevelOffset(lat, lon);
        }
        let pos = LLAToECEF(lat, lon, alt);

        // while this is sub optimal, it should not be done constantly.
        // it mostly for KML polygons and paths, which have no inputs, so are essentially static
        if (this.altitudeMode === "relativeToGround") {
            // need the altitude to be relative to the ground
            // get the terrain

            if (this.showCap) {
                // use the center elevation for ground level, plus the point's altitude
                pos = LLAToECEF(lat, lon, this.centerElevation + alt);


            } else {

                const terrainNode = NodeMan.get("TerrainModel", false);
                if (terrainNode !== undefined) {
                    // Use elevation map lookup (not raycast) to avoid async
                    // mesh update race condition
                    pos = terrainNode.getPointBelow(pos, alt, false)
                }

            }

        }

        return {position: pos}
    }

    // p(frame) {
    //     const v = this.array[frame];
    //     const lat = v[0]
    //     const lon = v[1];
    //     const alt = v[2];
    //     const eus = LLAToECEF(lat, lon, alt);
    //     return {position: eus}
    // }
}


