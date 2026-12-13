import {getTrackGroundPoint, trackGroundCache} from "../TrackGround";
import {constantSpeedPositions} from "../TimedSpline";
import {SplineEditor} from "../SplineEditor";
import {Globals, guiMenus, NodeMan, Sit, TrackManager} from "../Globals";
import {Vector3} from "three";
import {getCameraNode} from "./CNodeCamera";
import {assert} from "../assert";
import {CNodeTrack} from "./CNodeTrack";
import {ECEFToLLAVD_radii, LLAVToECEF} from "../LLA-ECEF-ENU";
import {adjustHeightAboveGround, adjustHeightHAE, pointAbove} from "../threeExt";
import {EventManager} from "../CEventManager";
import {conformControlPointsToAltitudeLock} from "./trackElevationUtils";
import {isAGLLockActive, isAltitudeLockActive} from "../AltitudeLock";
import {makeSplineJSON} from "../SplineInterchange";
import {saveAs} from "file-saver";
import {getLocalUpVector} from "../SphericalMath";

// a node wrapper for varioius spline editors
export class CNodeSplineEditor extends CNodeTrack {
    constructor(v) {
        super(v);
        // CNode maps frames:-1 to Sit.frames AND sets useSitFrames, which is what
        // makes NodeMan.updateSitFramesChanged() re-expand this spline when the
        // sitch duration changes. Don't clobber that with the raw -1.
        if (!this.useSitFrames) {
            this.frames = v.frames ?? Sit.frames
        }
        assert(this.frames >0, "CNodeSplineEditor has frames=0")

        // Default to time-based interpolation (not constant speed)
        this.constantSpeed = false;
        
        // Default to extrapolating beyond first/last control points
        this.extrapolateTrack = true;

        // Raise/lower the whole output track. Non-destructive, like the "Alt offset"
        // on imported data tracks.
        this.altitudeOffset = 0;
        // Smoothers also read the spline's lock mode when placing the displayed track.
        this.altitudeLockAGL = v.altitudeLockAGL ?? true;
        
        // Store the curve type
        this.curveType = v.type ? v.type.toLowerCase() : 'chordal';
        this.smoothingKind = "trackInterpolation";

        // Human-readable name, used for the Export Spline filename and the
        // "name" field in the exported interchange file. TrackManager sets
        // this directly for synthetic tracks; sitch-built splines pass it in.
        if (v.menuText !== undefined) {
            this.menuText = v.menuText;
        }

        assert(v.view !== undefined, "CNodeSplineEditor needs a view");
        const view = NodeMan.get(v.view) // convert id to node, if needed
        const renderer = view.renderer;
        const controls = view.controls;

        const camera = getCameraNode(v.camera).camera;

        // Auto-detect legacy EUS: if initialPoints is provided without initialPointsLLA,
        // assume the points are in old EUS local tangent plane coordinates
        const legacyEUS = v.legacyEUS ?? (v.initialPoints !== undefined && v.initialPointsLLA === undefined);
        this.reprojectOnEarthModelChange =
            v.reprojectOnEarthModelChange ?? (v.initialPointsLLA !== undefined || legacyEUS);
        this._earthModelSignature = this.getEarthModelSignature();
        this._controlPointsLLA = null;

        const handleSplineEditorChange = () => {
            this.elevationCache = null;
            this.recalculateCascade();
            // The objectChange listener that invoked us (PointEditor) has just set
            // splineEditor.dirty via updatePointEditorGraphics(). The cascade above
            // already recalculated everything, so clear the flag — otherwise
            // update() fires a SECOND identical full cascade on the next render
            // frame, doubling the cost of every drag pointermove. Other dirty
            // setters (e.g. addPoint) don't call onChange, so their deferred
            // cascade via update() still runs.
            this.splineEditor.dirty = false;
        };

        if (v.initialPointsLLA === undefined) {
            this.splineEditor = new SplineEditor(v.scene, camera, renderer, controls, handleSplineEditorChange,
                v.initialPoints, false, v.type.toLowerCase(), legacyEUS)
        } else {
            this.splineEditor = new SplineEditor(v.scene, camera, renderer, controls, handleSplineEditorChange,
                v.initialPointsLLA, true, v.type.toLowerCase())
        }
        
        // Store reference to parent node so PointEditor can access extrapolateTrack setting
        this.splineEditor.parentNode = this;

        this.optionalInputs(["snapCamera","snapTarget"])
        if (this.in.snapCamera !== undefined) {
            this.splineEditor.snapCamera  = this.in.snapCamera;
            this.splineEditor.snapTarget  = this.in.snapTarget;
        }

        this.enable = false;

        // Only create GUI in physics menu if skipGUI is not set
        // This allows TrackManager to manage synthetic tracks without duplicate GUIs
        if (!v.skipGUI) {
            this.gui = guiMenus.physics.addFolder("Spline " + this.id).close()
                .tooltip("Controls for a spline track that this sitch defines")
            this.gui.add(this,"enable").onChange( v =>{
               this.splineEditor.setEnable(v)
            }).tooltip("Edit this spline in the main view.\nOn: shows its control points and curve, so that you can move them")
            this.gui.add(this,"exportSplineJSON").name("Export Spline")
                .tooltip("Save the control points of this spline as a .spline.json file.\nDrop that file onto Sitrec to load it as an editable track")
        }

        const refreshGround = () => {
            if (this.disposed) return true;
            if (isAGLLockActive(this)) {
                if (trackGroundCache()?.records.has(this)) return;
                this.syncControlPointsToAltitudeLock();
                this.recalculateCascade();
            }
        };
        EventManager.addEventListener("elevationChanged", refreshGround);
        EventManager.addEventListener("visibleGroundChanged", () => {
            if (this.disposed) return true;
            // The ground can gain or lose the track ground cache that Road Track needs.
            this.updateRoadTrackControls?.();
            if (!trackGroundCache()?.records.has(this)) return refreshGround();
        });

        this.recalculate()
        this.splineEditor.updatePointEditorGraphics()

        // A sitch-built spline IS the track, so it can register its File > Export
        // entries itself - but only after recalculate(), because the CSV probe
        // returns null (and so adds no button) on a still-empty array. A
        // synthetic track's spline is wrapped by TrackManager, which calls this
        // itself once the wrapper node and the display name exist.
        if (!v.skipGUI) {
            this.addTrackExportButtons();
        }
    }

    dispose() {
        const trackOb = TrackManager.get(this.id, false);
        
        if (trackOb && trackOb.objectID) {
            const objectNode = NodeMan.get(trackOb.objectID, false);
            if (objectNode) {
                // dispose the node and it's input (controller) nodes
                NodeMan.disposeRemove(objectNode, true);
            }
        }
        super.dispose();
    }

    modSerialize() {


        assert(this.splineEditor.frameNumbers !== undefined, "CNodeSplineEditor has no frameNumbers")
        // check same length
        assert(this.splineEditor.frameNumbers.length === this.splineEditor.positions.length, "CNodeSplineEditor frameNumbers and positions length mismatch")


        let positions = [];
        for (let i=0;i<this.splineEditor.positions.length;i++) {
            const p = this.splineEditor.positions[i];
            // Convert ECEF coordinates to LLA (lat, lon, alt) for storage
            const lla = ECEFToLLAVD_radii(p);
            positions.push([this.splineEditor.frameNumbers[i], lla.x, lla.y, lla.z])
        }
        const result = {
            ...super.modSerialize(),
            positions: positions,
            constantSpeed: this.constantSpeed,
            extrapolateTrack: this.extrapolateTrack,
            altitudeLock: this.altitudeLock,
            altitudeLockEnabled: this.altitudeLockEnabled,
            altitudeLockAGL: this.altitudeLockAGL,
            altitudeOffset: this.altitudeOffset,
            curveType: this.curveType,
        };
        const elevCache = this.serializeElevationCache();
        if (elevCache) result.elevationCache = elevCache;
        return result;
    }

    // VFR Fix (VFRTimeline.js): the control points stay on the same images. restoreState
    // is the undo path: it moves them, redraws the editor and recalculates the track.
    remapFrames(remap, context) {
        super.remapFrames(remap, context);
        const editor = this.splineEditor;
        if (!editor?.frameNumbers?.length) return;
        const state = editor.captureState();
        state.frameNumbers = state.frameNumbers.map(remap);
        editor.restoreState(state);
        this.recalculateCascade();
    }

    modDeserialize(v) {
        super.modDeserialize(v);
        if (v.positions !== undefined) {
            // Convert LLA coordinates back to ECEF before loading into spline editor
            let ecefPositions = [];
            for (let i = 0; i < v.positions.length; i++) {
                const posData = v.positions[i];
                const frameNumber = posData[0];
                const lla = new Vector3(posData[1], posData[2], posData[3]);
                const ecef = LLAVToECEF(lla);
                ecefPositions.push([frameNumber, ecef.x, ecef.y, ecef.z]);
            }
            this.splineEditor.load(ecefPositions)
        }
        if (v.constantSpeed !== undefined) {
            this.constantSpeed = v.constantSpeed
        }
        if (v.extrapolateTrack !== undefined) {
            this.extrapolateTrack = v.extrapolateTrack
        }
        if (v.altitudeLock !== undefined) {
            this.altitudeLock = v.altitudeLock
            this.altitudeLockEnabled = v.altitudeLockEnabled ?? (v.altitudeLock >= 0);
            this.altitudeLockAGL = v.altitudeLockAGL ?? true
            this.updateAltitudeLock()
        }
        if (v.altitudeOffset !== undefined) {
            this.altitudeOffset = v.altitudeOffset
        }
        if (v.curveType !== undefined) {
            this.setCurveType(v.curveType)
        }
        if (v.elevationCache !== undefined) {
            this.deserializeElevationCache(v.elevationCache);
        }
        if (this.reprojectOnEarthModelChange) {
            this._earthModelSignature = this.getEarthModelSignature();
            this._controlPointsLLA = this.captureControlPointsLLA();
        }
    }

    getEarthModelSignature() {
        return `${Globals.equatorRadius}:${Globals.polarRadius}:${Sit.lat}:${Sit.lon}`;
    }

    captureControlPointsLLA() {
        const frameNumbers = this.splineEditor?.frameNumbers ?? [];
        const positions = this.splineEditor?.positions ?? [];
        const points = [];
        for (let i = 0; i < positions.length; i++) {
            const lla = ECEFToLLAVD_radii(positions[i]);
            points.push([frameNumbers[i], lla.x, lla.y, lla.z]);
        }
        return points;
    }

    reprojectControlPointsFromLLA() {
        if (!this._controlPointsLLA || this._controlPointsLLA.length === 0) return;

        const ecefPositions = [];
        for (let i = 0; i < this._controlPointsLLA.length; i++) {
            const [frameNumber, lat, lon, alt] = this._controlPointsLLA[i];
            const ecef = LLAVToECEF(new Vector3(lat, lon, alt));
            ecefPositions.push([frameNumber, ecef.x, ecef.y, ecef.z]);
        }
        this.splineEditor.load(ecefPositions);
        this.splineEditor.updatePointEditorGraphics();
    }

    reprojectControlPointsIfNeeded() {
        if (!this.reprojectOnEarthModelChange) return;

        const signature = this.getEarthModelSignature();
        if (signature === this._earthModelSignature) return;

        if (!this._controlPointsLLA || this._controlPointsLLA.length === 0) {
            this._controlPointsLLA = this.captureControlPointsLLA();
        }

        this.reprojectControlPointsFromLLA();
        this._earthModelSignature = signature;
    }
    
    setAltitudeLock(value, enabled = value >= 0) {
        this.altitudeLock = value;
        this.altitudeLockEnabled = enabled;
        if (!isAGLLockActive(this)) this.elevationCache = null;
        this.updateAltitudeLock();
        this.recalculateCascade();
    }

    setAltitudeLockAGL(value) {
        this.altitudeLockAGL = value;
        this.updateAltitudeLock();
        this.recalculateCascade();
    }
    
    updateAltitudeLock() {
        if (this.splineEditor && this.splineEditor.transformControl) {
            this.splineEditor.transformControl.setAltitudeLocked(isAltitudeLockActive(this), this.altitudeLock);
        }
        this.syncControlPointsToAltitudeLock();
    }

    // Set the lock height, in meters, from a DRAG rather than from the Alt Lock slider: an
    // up/down drag on a control point, or on an object riding this track. Every control
    // point moves to the new height, so the whole track rises and falls as one.
    //
    // A ground-relative lock stops at zero. An ellipsoid height can be negative. The slider is updated
    // quietly, in the display units it holds, because the caller is mid-drag and does
    // the one recalculation itself.
    setAltitudeLockFromDrag(meters) {
        this.altitudeLock = this.altitudeLockAGL ? Math.max(0, meters) : meters;
        this.altitudeLockEnabled = true;
        const trackID = this.id.replace(/_unsmoothed$/, "");
        const trackOb = TrackManager.get(trackID, false);
        if (trackOb) trackOb.altitudeLock = this.altitudeLock;
        NodeMan.get(trackID + "_altitudeLock", false)
            ?.setValueWithUnits(this.altitudeLock, "metric", "small", true);
        this.updateAltitudeLock();
    }

    // Called by the spline editor on each move of a control-point drag, before it
    // recalculates. While the altitude is locked, the lock owns the height of every
    // control point: an up/down drag moves the lock itself, and a sideways drag puts the
    // point back at the lock height (the widget's own clamp knows only the AGL form).
    conformDraggedControlPoint(widget, lockAtDragStart) {
        if (!isAltitudeLockActive(this)) return;
        if (widget.activeDragMode === "vertical") {
            const rise = widget.object.position.clone().sub(widget.dragStartWorld)
                .dot(getLocalUpVector(widget.dragStartWorld));
            this.setAltitudeLockFromDrag(lockAtDragStart + rise);
        } else {
            this.syncControlPointsToAltitudeLock();
        }
        // The dragged point may have moved to the lock height; keep the handles on it.
        widget.group.position.copy(widget.object.position);
    }

    setAltitudeOffset(value) {
        this.altitudeOffset = value;
        this.recalculateCascade();
    }

    // Altitude adjustments for the OUTPUT track, in the same order the imported
    // data tracks use (CNodeMISBDataTrack.adjustAlt): an active altitude lock pins
    // the altitude and the offset does not stack on top of it; otherwise the offset
    // shifts the whole track.
    //
    // Deliberately separate from applyAltitudeLock, which is also used to conform
    // the CONTROL POINTS to the lock — the offset must not get baked into those,
    // so that returning the slider to zero restores the original altitudes exactly.
    applyAltitudeAdjustments(position, frame) {
        if (isAltitudeLockActive(this)) {
            return this.applyAltitudeLock(position, frame);
        }
        if (this.altitudeOffset) {
            return pointAbove(position, this.altitudeOffset);
        }
        return position;
    }

    syncControlPointsToAltitudeLock() {
        if (!this.splineEditor || !isAltitudeLockActive(this)) {
            return false;
        }

        // Any change in altitude lock should recompute terrain samples from the current
        // control-point lat/lon, not reuse possibly stale per-frame cache entries.
        this.elevationCache = null;

        const changed = conformControlPointsToAltitudeLock(
            this.splineEditor.positions,
            this.splineEditor.frameNumbers,
            (position, frame) => this.applyAltitudeLock(position, frame)
        );

        if (changed) {
            this.splineEditor.updatePointEditorGraphics();
            if (this.reprojectOnEarthModelChange) {
                this._controlPointsLLA = this.captureControlPointsLLA();
                this._earthModelSignature = this.getEarthModelSignature();
            }
        }

        return changed;
    }
    
    applyAltitudeLock(position, frame) {
        if (isAltitudeLockActive(this)) {
            if (this.altitudeLockAGL === false) {
                return adjustHeightHAE(position, this.altitudeLock);
            }
            if (NodeMan.get("TerrainModel", false)?.group?.visible === false) {
                return pointAbove(getTrackGroundPoint(position, this), this.altitudeLock);
            }
            if (frame !== undefined) {
                const terrainNode = NodeMan.get("TerrainModel", false);
                if (terrainNode) {
                    const ground = this.getPointBelowCached(terrainNode, position, 0, frame);
                    return pointAbove(ground, this.altitudeLock);
                }
            }
            return adjustHeightAboveGround(position, this.altitudeLock);
        }
        return position;
    }

    setCurveType(type) {
        this.curveType = type;
        if (this.splineEditor && typeof this.splineEditor.setCurveType === 'function') {
            this.splineEditor.setCurveType(type);
            this.recalculateCascade();
        }
    }

    // Display name for this spline. Synthetic tracks get menuText/shortName
    // from TrackManager; sitch-built splines fall back to the node id.
    splineName() {
        return this.menuText || this.shortName || this.id;
    }

    // Colour, when this spline is the data node of a synthetic track. Sitch-built
    // splines keep their colour on a separate CNodeDisplayTrack, so they export
    // without one and the importer picks a palette colour.
    splineColorHex() {
        const trackOb = TrackManager.get(this.id.replace(/_unsmoothed$/, ""), false);
        const c = trackOb?.trackColor;
        if (!c) return undefined;
        const hex = (Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255);
        return "#" + hex.toString(16).padStart(6, "0");
    }

    // File > Export entries for this spline: the control points as a droppable
    // .spline.json, plus the per-frame track the spline generates, in the same
    // three formats every other track offers. Both the Export subfolder title
    // and the downloaded filenames use the spline's display name rather than the
    // node id, which for a synthetic track is a generated timestamp.
    //
    // Called from the constructor for sitch-built splines, and from
    // TrackManager.addSyntheticTrack once a synthetic track's wrapper node and
    // menuText exist.
    addTrackExportButtons() {
        this.exportFolderName = this.splineName();
        this.exportName = this.splineName();
        // The wrapper is what actually writes the per-frame files, so it needs
        // the display name too - otherwise they come out as
        // "MISB-syntheticTrack_1785271794788.csv".
        const smoothed = this.smoothedTrackNode();
        if (smoothed) smoothed.exportName = this.exportName;
        NodeMan.addExportButton(this, "exportSplineJSON");
        NodeMan.addExportButton(this, "exportTrackCSV");
        NodeMan.addExportButton(this, "exportMISBCompliantCSV");
        NodeMan.addExportButton(this, "exportTrackKML");
    }

    // The node holding the per-frame track this spline generates. For a
    // synthetic track TrackManager wraps the spline in a
    // CNodeSmoothedPositionTrack, and THAT is trackOb.trackNode - what the
    // displayed line draws and what the Smoothing window control acts on - so
    // the exported CSV/KML must come from it, not from the raw spline. A
    // sitch-built spline has no wrapper and exports itself (null here).
    smoothedTrackNode() {
        const trackOb = TrackManager.get(this.id.replace(/_unsmoothed$/, ""), false);
        const node = trackOb?.trackNode;
        return (node && node !== this) ? node : null;
    }

    exportTrackCSV(inspect = false) {
        const node = this.smoothedTrackNode();
        return node ? node.exportTrackCSV(inspect) : super.exportTrackCSV(inspect);
    }

    exportMISBCompliantCSV(inspect = false) {
        const node = this.smoothedTrackNode();
        return node ? node.exportMISBCompliantCSV(inspect) : super.exportMISBCompliantCSV(inspect);
    }

    exportTrackKML(inspect = false) {
        const node = this.smoothedTrackNode();
        return node ? node.exportTrackKML(inspect) : super.exportTrackKML(inspect);
    }

    // Write the control points out as a .spline.json interchange file — the
    // droppable equivalent of the hard-coded initialPoints arrays in the older
    // sitches. See src/SplineInterchange.js for the format.
    exportSplineJSON(inspect = false) {
        const json = makeSplineJSON({
            name: this.splineName(),
            positions: this.splineEditor.positions,
            frameNumbers: this.splineEditor.frameNumbers,
            frames: this.frames,
            curveType: this.curveType,
            constantSpeed: this.constantSpeed,
            extrapolateTrack: this.extrapolateTrack,
            altitudeLock: this.altitudeLock,
            altitudeLockEnabled: this.altitudeLockEnabled,
            altitudeLockAGL: this.altitudeLockAGL,
            altitudeOffset: this.altitudeOffset,
            color: this.splineColorHex(),
        });

        if (inspect) {
            return {desc: "Spline Control Points (JSON)", json};
        }

        saveAs(new Blob([JSON.stringify(json, null, 2)], {type: "application/json"}),
            json.name + ".spline.json");
    }

    update(f) {
        if (this.splineEditor.dirty) {
            this.splineEditor.dirty = false;
            this.recalculateCascade(f)
        }
    }

    // a spline is parametric and we step along it as a function of t
    recalculate() {
        this.reprojectControlPointsIfNeeded();
        this.splineEditor.updateSnapping();

        // A single line uses its keyframes and the track's extrapolation setting.
        const positions = this.constantSpeed && this.splineEditor.frameNumbers.length > 2
            ? constantSpeedPositions(this.splineEditor, this.frames)
            : null;
        this.array = [];
        for (let f = 0; f < this.frames; f++) {
            const point = positions ? positions[f] : this.splineEditor.getPointFrame(f);
            this.array.push({position: this.applyAltitudeAdjustments(point, f)});
        }

        if (this.reprojectOnEarthModelChange) {
            this._controlPointsLLA = this.captureControlPointsLLA();
            this._earthModelSignature = this.getEarthModelSignature();
        }
    }

    insertPoint(frame, point) {
        this.splineEditor.insertPoint(frame, point)
        this.elevationCache = null;
        this.recalculateCascade()
    }



//     // heirachical search for the closest point
// NOT TESTED
//     findClosestPointToRay(ray) {
//
//         var A = 0;
//         var B = 1;
//         var steps = 10;
//         var accuracyDistance = 0.001 // to 1 mm
//
//         var point;
//         while (Math.abs(A-B)<0.000000001) {
//
//             // Find the segment that has the closest center point to the ray
//             // and then repeat with that until accurate enough
//             var bestSegment = A;
//             var bestSegmentDistance = 10000000000
//             var stepSize = (A-B)/steps
//             for (var t=A; t<=B; t+=stepSize) {
//                 var mid = t+stepSize / 2
//                 point = this.v(mid)
//                 var distance = ray.distanceToPoint(point)
//                 if (distance < accuracyDistance) {
//                     return point
//                 }
//                 if (distance < bestSegmentDistance) {
//                     bestSegmentDistance = distance;
//                     bestSegment = t
//                 }
//             }
//
//             A = bestSegment;
//             B = bestSegment+stepSize;
//
//         }
//
//         // This will be the B point, but essentially the same as A
//         return point;
//     }

    adjustUp(height, cameraTrack) {
        this.splineEditor.adjustUp(height,cameraTrack)

    }

 }
