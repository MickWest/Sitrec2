import {allowAnimationProperties, allowAnimation} from "../timeline/AnimationControls";
import {addRoadTrackControls} from "../RoadTrackGUI";
import {triangulateTrackCap} from "../rendering/TrackCap";
//
import {Globals, guiMenus, NodeMan, setRenderOne, Sit, TrackManager} from "../Globals";
import {dispose, patchMaterialForLinearOutput} from "../threeExt";
import {LineGeometry} from "../SceneLineGeometry";
import {displayPixelScale, SceneLineMaterial} from "../SceneLineMaterial";
import {installTrackWallLines} from "../rendering/TrackWallLines";
import {LineSegments2} from "three/addons/lines/LineSegments2.js";
import {LineSegmentsGeometry} from "three/addons/lines/LineSegmentsGeometry.js";

import {Line2} from "three/addons/lines/Line2.js";
import {CNode3DGroup} from "./CNode3DGroup";
// just import THREE from three
import * as THREE from "three";
import {AlwaysDepth, Color, LessDepth} from "three";
import {CNodeDisplayTargetSphere} from "./CNodeDisplayTargetSphere";
import * as LAYER from "../LayerMasks";
import {assert} from "../assert";
import {convertColorInput} from "../ConvertColorInputs";
import {par} from "../par";
import {hexColor, V3} from "../threeUtils";
import {CNodeGUIValue} from "./CNodeGUIValue";
import {addAltitudeLockControls, lockHeightAt} from "../AltitudeLockGUI";
import {isAltitudeLockActive} from "../AltitudeLock";
import {ECEFToLLAVD_radii, haversineDistanceKM, interpolateGreatCircle, LLAToECEF} from "../LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {t} from "../i18n";
import {CNodeContrail} from "./CNodeContrail";
import {addCameraFocusControl, addCameraFollowControl} from "../CameraFocusUI";
import {addCustomGraphControl} from "../CustomGraphUI";

export class CNodeDisplayTrack extends CNode3DGroup {
    constructor(v) {
        v.layers ??= LAYER.MASK_HELPERS;
        super(v);
        allowAnimationProperties(this, "visible", "extendToGround", "trackDisplayStep", "lineColor",
            "polyColor", "colorMode", "showInLook", "contrail", "contrailDuration", "contrailWidth",
            "contrailInitialWidth", "contrailRampDistance", "contrailSpread");

        // convert any color inputs to Color objects
        convertColorInput(v,"color",this.id)
        convertColorInput(v,"badColor",this.id)
        convertColorInput(v,"secondColor",this.id)
        convertColorInput(v,"dropColor",this.id)

        // newer method - allow input nod to be declared outside the inputs object
        // and automatically convert constant inputs to CConstantNodes
        this.input("track") // track contains position, and optionally color
        this.input("dataTrackDisplay", true); // optional data track for reference
        this.optionalInputs(["dataTrack"]) // trackData contains altitudeOffset. It's th

        this.input("color") // or color can be supplied in a separate node
        this.optionalInputs(["badColor", "secondColor"]) // to be used if a segment is flagged as "bad"
        this.input("width") // Width currently only working as a constant (v0 is used)

        this.optionalInputs(["dropColor"])


        // TRACK POINT SPACING
        // we don't need to draw the track every frame, so we can set up a step
        // to draw every N frames, or (for extend to ground) every N meters
        // for custom sitch, this is set by the TrackManager.js
        // It should be 1 for sparse tracks, like KML tracks,
        this.trackDisplayStep = v.trackDisplayStep ?? 10; // step for displaying the track, default is 10 (every 10 frames)

        // minWallStep is the minimum distance between points to draw a wall polygon (and outline)
        // set to 0 to draw a wall at every point (for KML polygons and lines)
        // or set custom values as needed
        // here we set it to 50m as the default for legacy sitches that often have per-frame data
        // and would have a lot of wall polygons if we drew them all
        if (v.minWallStep === undefined) {
            this.minWallStep = 50;
        } else {
            this.minWallStep = v.minWallStep;
        }

        // Minimum distance in display pixels between the wall's vertical lines.
        // When set, the lines are spaced on screen (see TrackWallLines.js) and not
        // one per wall point. For per-frame tracks, where a line per point is a
        // solid sheet. 0 keeps a line per wall point.
        this.wallLineSpacing = v.wallLineSpacing ?? 0;

        this.ignoreAB = v.ignoreAB ?? false;

    //    assert(this.in.track.p(0) !== undefined, "CNodeDisplayTrackPosition needs input with position")

        this.frames = v.frames ?? this.in.track.frames;
        this.useSitFrames = this.in.track.useSitFrames;
        
        // Initialize time offset on the input track
        this.in.track.timeOffset ??= 0;

        this.lineOpacity = v.lineOpacity ?? 0.5;
        this.polyOpacity = v.polyOpacity ?? 0.1;

        this.trackGeometry = null
        this.trackLine = null

        this.extendToGround = v.extendToGround ?? false;
        this.showCap = v.showCap ?? false;

        this.depthFunc = v.depthFunc ?? LessDepth;
        this.depthWrite = v.depthWrite ?? false;

        // functions are strings in new sitches
        if (this.depthFunc === "AlwaysDepth") this.depthFunc = AlwaysDepth;
        if (this.depthFunc === "LessDepth") this.depthFunc = LessDepth;

        if (v.autoSphere) {
            new CNodeDisplayTargetSphere({
                id: this.id+"_autoSphere",
                inputs: {
                    track: this.in.track,
//                    size: new CNodeScale(this.id+"_sizeScaledAuto", scaleF2M,
//                        new CNodeGUIValue({value:Sit.targetSize,start:1,end:2000, step:0.1, desc:"Target size ft"},gui)
//                    )
                },
                size: v.autoSphere,
                color: this.in.color.v0,
                layers: LAYER.MASK_HELPERS,
            })
        }


        this.lineColor = this.in.color.v0
        this.polyColor = this.in.dropColor?.v0 ?? new Color(this.in.color.v0.r * 0.75, this.in.color.v0.g * 0.75, this.in.color.v0.b * 0.75)
        this.visible = true
        this.contrail = false;
        this.contrailDuration = 100;
        this.contrailSpread = 0;
        this.contrailWidth = 50;
        this.contrailInitialWidth = 15;
        this.contrailRampDistance = 500;
        this.contrailNode = null;

        if (!v.skipGUI) {
            this.gui = v.gui ?? "contents";

            const menu = guiMenus.contents;

            // The track manager (TrackManager.js) creates a GUI folder for each track
            // but not for the algorithmic track like camera, target, and satellite tracks
            // so if it does not exist, we create it here
            this.guiFolder = menu.getFolder(this.in.track.id);
            if (!this.guiFolder) {
                this.guiFolder = guiMenus[this.gui].addFolder(this.id).close()
                    .tooltip(t("displayTrack.folder.tooltip"));
                // The folder is this node's own: the track is not one that TrackManager has
                // (the camera track, the traverse track, a satellite). TrackObjectLinks.js
                // finds such a track by this flag. Found by id whatever the title says.
                this.ownsGuiFolder = true;
                this.guiFolder._lookupId = this.id;
            }
            assert(this.guiFolder !== undefined, "CNodeDisplayTrack: guiFolder is undefined for track "+this.id);

            this.guiFolder.close();

            this.minGUIColor = 0.6;

            // set the color of the folder (and its content) to the track color
            // but we have a minimum value to ensure it's visible
            this.guiFolder.setLabelColor(this.guiLabelColor(), this.minGUIColor);

            this.savedLineColor = null;

            // add mouseover/mouseout handlers to highlight track on folder hover
            this.guiFolder.$title.addEventListener("mouseover", () => {
                this.savedLineColor = new Color(this.lineColor);
                this.lineColor = new Color(1, 1, 1);
                this.in.color.value = this.lineColor;
                this.recalculate();
                if (this.in.dataTrackDisplay !== undefined) {
                    this.in.dataTrackDisplay.lineColor = this.lineColor;
                    this.in.dataTrackDisplay.in.color.value = this.lineColor;
                    this.in.dataTrackDisplay.recalculate();
                }
                setRenderOne(true);
            });

            this.guiFolder.$title.addEventListener("mouseout", () => {
                if (this.savedLineColor !== null) {
                    this.lineColor = this.savedLineColor;
                    this.in.color.value = this.lineColor;
                    this.recalculate();
                    if (this.in.dataTrackDisplay !== undefined) {
                        this.in.dataTrackDisplay.lineColor = this.lineColor;
                        this.in.dataTrackDisplay.in.color.value = this.lineColor;
                        this.in.dataTrackDisplay.recalculate();
                    }
                    setRenderOne(true);
                }
            });

            // toggle for visibility with optional linked data track. It is the folder's title
            // checkbox. A partial switch: off fades only the rows that draw the line (marked
            // fadeWhenFolderOff), as the track's data and actions still work without its line.
            this.guiFolder.add(this, "visible").name(t("displayTrack.visible.label")).tooltip(t("displayTrack.visible.tooltip")).listen().onChange(() => {
                // The data track is the same track drawn from the unsmoothed data, so this one
                // checkbox is its checkbox too.
                if (this.in.dataTrackDisplay !== undefined) {
                    this.in.dataTrackDisplay.visible = this.visible
                }
                // Not show() — what is DRAWN is this flag and the global gate together.
                this.applyVisibility()
            }).asFolderToggle({fadeOnlyMarked: true})

            // // toggle for visibility of the mesh (vertical semi-transparent polygons
            this.guiFolder.add(this, "extendToGround").name(t("displayTrack.extendToGround.label")).tooltip(t("displayTrack.extendToGround.tooltip")).listen().onChange(() => {
                // just rebuild it, which will remove the mest based on the flag
                console.log("extendToGround changed to "+this.extendToGround)
                if (this.in.dataTrackDisplay !== undefined) {
                    this.in.dataTrackDisplay.extendToGround = this.extendToGround
                    this.in.dataTrackDisplay.recalculate()
                }
                // any track can have walls.
                this.recalculate()
            }).fadeWhenFolderOff()

            this.guiFolder.add(this, "trackDisplayStep", 1, 100, 1).name(t("displayTrack.displayStep.label")).tooltip(t("displayTrack.displayStep.tooltip")).listen().onChange(() => {
                this.recalculate()
                setRenderOne(true)
            }).fadeWhenFolderOff()

            // color picker for the line color, with optional linked data track
            this.guiLineColor = this.guiFolder.addColor(this, "lineColor").name(t("displayTrack.lineColor.label")).tooltip(t("displayTrack.lineColor.tooltip")).onChange(() => {

                // Picking a colour on a gradient (sonde) track takes it off the
                // gradient — otherwise the node ignores the value we set here.
                this.setFlatColorOnGradientNode(this.in.color, this.lineColor)
                this.in.color.value = this.lineColor
                this.recalculate()
                if (this.in.dataTrackDisplay !== undefined) {
                    this.in.dataTrackDisplay.lineColor = this.lineColor
                    this.setFlatColorOnGradientNode(this.in.dataTrackDisplay.in.color, this.lineColor)
                    this.in.dataTrackDisplay.in.color.value = this.lineColor
                    this.in.dataTrackDisplay.recalculate()
                }
                if (this.guiColorMode !== undefined) {
                    this.colorMode = "none"
                    this.guiColorMode.updateDisplay()
                }
                // AFTER the value is written, so the label matches the new colour
                // rather than lagging one edit behind.
                this.guiFolder.setLabelColor(this.guiLabelColor(), this.minGUIColor);
                this.syncTruthColor();
                setRenderOne(true)
            })

            // Gradient colour modes, only for tracks whose colour node supports
            // them (CNodeSondeColor on radiosonde tracks). "Flat" hands control
            // back to the Line Color picker above.
            if (this.in.color.colorMode !== undefined) {
                this.colorMode = this.in.color.colorMode;
                this.guiColorMode = this.guiFolder.add(this, "colorMode", {
                    "Flat (Line Color)": "none",
                    "Temperature": "temperature",
                    "Altitude": "altitude",
                    "Pressure": "pressure",
                })
                    .name(t("displayTrack.colorMode.label", {defaultValue: "Color Mode"}))
                    .tooltip(t("displayTrack.colorMode.tooltip", {
                        defaultValue: "Color the track by a gradient over the sonde's measured data, or Flat to use the Line Color."
                    }))
                    .onChange(() => {
                        const apply = (node, color) => {
                            if (!node || node.colorMode === undefined) return;
                            node.colorMode = this.colorMode;
                            if (this.colorMode === "none") node.fallbackColor = new Color(color);
                        };
                        apply(this.in.color, this.lineColor);
                        this.recalculate();
                        if (this.in.dataTrackDisplay !== undefined) {
                            apply(this.in.dataTrackDisplay.in.color, this.in.dataTrackDisplay.lineColor);
                            this.in.dataTrackDisplay.recalculate();
                        }
                        this.guiFolder.setLabelColor(this.guiLabelColor(), this.minGUIColor);
                        setRenderOne(true);
                    })
            }

            // Line width in pixels. Drives `this.in.width.value` (a
            // CNodeConstant's actual stored field — `v0` is a getter-only
            // shortcut for `v(0)` and can't be slider-bound). Rebuilds the
            // line material via recalculate() when changed.
            if (this.in.width !== undefined && this.in.width.value !== undefined) {
                this.guiLineWidth = allowAnimation(this.guiFolder.add(this.in.width, "value", 0.5, 10, 0.1))
                    .name(t("displayTrack.lineWidth.label", {defaultValue: "Line Width"}))
                    .tooltip(t("displayTrack.lineWidth.tooltip", {defaultValue: "Track line width in pixels"}))
                    .listen()
                    .onChange(() => {
                        this.recalculate()
                        if (this.in.dataTrackDisplay !== undefined) {
                            this.in.dataTrackDisplay.recalculate()
                        }
                        setRenderOne(true)
                    });
            }

            // Contrail controls collapsed into a sub-folder so the main track
            // folder isn't cluttered by 6 contrail-only sliders.
            const contrailFolder = this.guiFolder.addFolder(t("displayTrack.contrail.label")).close()
                .tooltip(t("displayTrack.contrail.folderTooltip"));
            contrailFolder.add(this, "contrail").name(t("displayTrack.contrail.label")).tooltip(t("displayTrack.contrail.tooltip")).listen().onChange(() => {
                this.updateContrail();
                setRenderOne(true);
            }).asFolderToggle()
            this.guiContrailDuration = contrailFolder.add(this, "contrailDuration", 2, 5000, 1)
                .name(t("displayTrack.contrailSecs.label")).tooltip(t("displayTrack.contrailSecs.tooltip")).listen().onChange(() => {
                    if (this.contrailNode) {
                        this.contrailNode.duration = this.contrailDuration;
                    }
                    setRenderOne(true);
                })
            contrailFolder.add(this, "contrailWidth", 10, 200, 1)
                .name(t("displayTrack.contrailWidth.label")).tooltip(t("displayTrack.contrailWidth.tooltip")).listen().onChange(() => {
                    if (this.contrailNode) {
                        this.contrailNode.ribbonWidth = this.contrailWidth;
                    }
                    setRenderOne(true);
                })
            contrailFolder.add(this, "contrailInitialWidth", 0, 100, 1)
                .name(t("displayTrack.contrailInitialWidth.label")).tooltip(t("displayTrack.contrailInitialWidth.tooltip")).listen().onChange(() => {
                    if (this.contrailNode) {
                        this.contrailNode.initialWidth = this.contrailInitialWidth;
                    }
                    setRenderOne(true);
                })
            contrailFolder.add(this, "contrailRampDistance", 0, 2000, 10)
                .name(t("displayTrack.contrailRamp.label")).tooltip(t("displayTrack.contrailRamp.tooltip")).listen().onChange(() => {
                    if (this.contrailNode) {
                        this.contrailNode.rampDistance = this.contrailRampDistance;
                    }
                    setRenderOne(true);
                })
            contrailFolder.add(this, "contrailSpread", 0, 20, 0.01)
                .name(t("displayTrack.contrailSpread.label")).tooltip(t("displayTrack.contrailSpread.tooltip")).listen().onChange(() => {
                    if (this.contrailNode) {
                        this.contrailNode.spread = this.contrailSpread;
                    }
                    setRenderOne(true);
                })

            // color picker for the polygon/drop color
            this.guiPolyColor = this.guiFolder.addColor(this, "polyColor").name(t("displayTrack.polyColor.label")).tooltip(t("displayTrack.polyColor.tooltip")).onChange(() => {
                if (this.in.dropColor !== undefined) {
                    this.in.dropColor.value = this.polyColor
                }
                if (this.in.dataTrackDisplay !== undefined) {
                    this.in.dataTrackDisplay.polyColor = this.polyColor
                    if (this.in.dataTrackDisplay.in.dropColor !== undefined) {
                        this.in.dataTrackDisplay.in.dropColor.value = this.polyColor
                    }
                    this.in.dataTrackDisplay.recalculate()
                }
                // After the data track: limited to In/Out, this track's wall uses its color.
                this.recalculate()
            })

            // More rows that draw the line or its wall, faded while the line is off. The
            // contrail is drawn without the line, so its rows stay live.
            for (const row of [this.guiLineColor, this.guiColorMode, this.guiLineWidth, this.guiPolyColor]) {
                row?.fadeWhenFolderOff();
            }


            const track = this.in.dataTrack;
            if (track !== undefined) {
                track.altitudeOffset = 0;

                new CNodeGUIValue({
                    id: this.id + "altitudeOffset",
                    value: 0,
                    start: -1000,
                    end: 1000,
                    step: 1,
                    desc: "Alt offset",
                    unitType: "small",
                    tooltip: "Raise (positive) or lower (negative) the whole track by this height.\nNo effect while Lock Altitude is on.",
                    onChange: (v) => {
                        track.altitudeOffset = v;
                        track.recalculateCascade()
                    },
                    pruneIfUnused: true
                }, this.guiFolder)

                track.altitudeOffset = 0;

                // The lock height (-1 = off). Lock Altitude (AltitudeLockGUI) switches it, and
                // hides it while the lock is off. The id is unchanged, so saved sitches load.
                let altLockControls = null;
                track.altitudeLock = -1;
                const altLockNode = new CNodeGUIValue({
                    id: this.id + "altitudeLock",
                    value: -1,
                    start: -1,
                    end: 1000,
                    step: 1,
                    desc: "Lock Height",
                    unitType: "small",
                    tooltip: "Height at which Lock Altitude holds the whole track, measured as Height From says.\nShown only while Lock Altitude is on.",
                    onChange: (v) => {
                        track.altitudeLock = v;
                        track.recalculateCascade()
                        altLockControls?.update();
                    },
                    elastic: true,
                    elasticMin: 1000,
                    elasticMax: 100000,
                    pruneIfUnused: true
                }, this.guiFolder)

                track.altitudeLockAGL = true;
                altLockControls = addAltitudeLockControls(this.guiFolder, {
                    heightNode: altLockNode,
                    isOn: () => isAltitudeLockActive(track),
                    // Where the track is now, so switching the lock on holds it there.
                    currentHeight: () => {
                        const position = this.in.track.p(par.frame);
                        return position ? lockHeightAt(position, track.altitudeLockAGL) : 0;
                    },
                    getAGL: () => track.altitudeLockAGL,
                    setAGL: (value) => {
                        track.altitudeLockAGL = value;
                        track.recalculateCascade();
                        altLockControls?.update();
                    },
                    // Fireball tracks always defaulted to -1, so their saved 0 is a lock.
                    legacyZeroIsOff: !track.fireballObservedInterval,
                });
                const roadControls = addRoadTrackControls(this.guiFolder, track, this.in.track);
                const updateLock = altLockControls.update;
                altLockControls.update = () => { updateLock(); roadControls.update(); };
                this.updateAltitudeLockControls = () => altLockControls.update();

                track.timeOffset = 0;

                new CNodeGUIValue({
                    id: this.id + "timeOffset",
                    value: 0,
                    start: -600,
                    end: 600,
                    step: 0.001,
                    desc: "Time offset (sec)",
                    unitType: "none",
                    tooltip: "Shift this track in time, in seconds, to line it up with the sitch.\nA positive value shows each data point that many seconds earlier.",
                    onChange: (v) => {
                        track.timeOffset = v;
                        track.recalculateCascade()
                    },
                    pruneIfUnused: true
                }, this.guiFolder)


            }

            // Hook up g-force filter GUI if the data track supports it
            if (track !== undefined) {
                track.setupFilterGUI?.(this.guiFolder);
            }

            this.guiFolder.add(this, "gotoTrack").name(t("displayTrack.gotoTrack.label")).tooltip(t("displayTrack.gotoTrack.tooltip"));
            addCameraFocusControl(this, this.guiFolder, () => this.in.track);
            addCameraFollowControl(this, this.guiFolder, () => this.in.track);
            addCustomGraphControl(this.guiFolder, () => ({
                entityId: this.in.track.id,
                title: TrackManager?.get(this.in.track.id, false)?.displayName ?? this.in.track.shortName ?? this.in.track.id,
            }));

        }

        this.simpleSerials.push("extendToGround")
        this.simpleSerials.push("trackDisplayStep")
        this.simpleSerials.push("contrail")
        this.simpleSerials.push("contrailDuration")
        this.simpleSerials.push("contrailSpread")
        this.simpleSerials.push("contrailWidth")
        this.simpleSerials.push("contrailInitialWidth")
        this.simpleSerials.push("contrailRampDistance")

        this.recalculate()
        // A track built while the global gate is OFF must not appear just because it is new.
        this.applyVisibility()
    }

    /**
     * Give this node's OWN folder a name, in place of the node id that it is titled with:
     * "Camera Track" for cameraDisplayTrack. Display only. The folder is still found by the id
     * (_lookupId, set where the folder is made), and a sitch that was saved with the id as the
     * title still gets its open or closed state (GUI menu bar, _applyFolderStates).
     * Nothing happens for a track that TrackManager has: its folder has the track's name.
     * @param {string} title
     * @param {string} [tooltip]
     */
    setMenuTitle(title, tooltip) {
        if (!this.ownsGuiFolder || !this.guiFolder) return;
        this.menuTitle = title;
        this.guiFolder.title(title);
        if (tooltip !== undefined) this.guiFolder.tooltip(tooltip);
    }

    // Whether this track is drawn, from this track's own `visible` checkbox and "Limit Tracks
    // In/Out". The result is written to the Three.js group ONLY, never back into `visible`.
    //
    // The Show Tracks gates are NOT applied here. There is one per view (Main and Look), and the
    // group's visibility is shared by every view, so CCustomManager.preRenderUpdate hides the
    // tracks for one view's render only. "Show in look view" is a LAYER bit rather than a
    // visibility flag: it says which VIEWS draw the track, so it is independent of this too.
    applyVisibility() {
        const on = !!this.visible;
        // Raw data is not indexed by sitch frames, so it has no In/Out portion to draw.
        const hideRawData = !!Globals.limitTracksInOut;
        this.group.visible = on && !(hideRawData && this.isRawDataDisplay());
        this.noteShadowCasterState?.("visibility");
        const data = this.in.dataTrackDisplay;
        if (data !== undefined) {
            data.group.visible = on && !hideRawData;
            data.noteShadowCasterState?.("visibility");
        }
        // The centre helpers drawn along the line. NOT the object riding the track — see
        // CMetaTrack.show, which is careful about exactly that.
        this.metaTrack?.show(on);
    }

    // A "Show in look view" row, for a display track that has no track GUI to hold one (the
    // two satellite tracks). Imported and drawn tracks get theirs from CNodeTrackGUI. Saved with
    // the sitch; whether the track is drawn in the look view is applyLookLayer().
    addLookViewToggle() {
        if (this.lookViewController || !this.guiFolder) return;
        this.showInLook ??= false;
        this.lookViewController = this.guiFolder.add(this, "showInLook").name(t("misc.showInLookView.label"))
            .tooltip(t("misc.showInLookView.tooltip"))
            .listen().onChange(() => this.applyLookLayer())
            .fadeWhenFolderOff();
        this.addSimpleSerial("showInLook");
    }

    // Draw in the look view when this track's own "Show in look view" is on. The look view's
    // Show Tracks gate still applies at render time.
    applyLookLayer() {
        this.setLayerBit(LAYER.LOOK, !!this.showInLook);
        setRenderOne(true);
    }

    // True when this display draws the imported data as it is (a point per data sample),
    // rather than a per-frame track. Its index is the sample, not the sitch frame.
    isRawDataDisplay() {
        return !!(this.framesInvariant || this.in.track?.framesInvariant);
    }

    // The frames this display draws, inclusive. That is every frame, unless "Limit Tracks
    // In/Out" (Globals.limitTracksInOut) is on and this is a per-frame track: then it is
    // In..Out, clamped to the track.
    drawnFrameRange(frames = this.in.track.frames) {
        const last = frames - 1;
        if (!Globals.limitTracksInOut || this.isRawDataDisplay()) {
            return {start: 0, end: last, limited: false};
        }
        const start = Math.max(0, Math.min(Number.isFinite(Sit.aFrame) ? Sit.aFrame : 0, last));
        const end = Math.max(start, Math.min(Number.isFinite(Sit.bFrame) ? Sit.bFrame : last, last));
        return {start, end, limited: true};
    }

    gotoTrack() {

        console.log("Going to track "+this.id)

        // get current location from the track
        const trackPoint = this.in.track.v(par.frame).position;
        NodeMan.get("mainCamera").goToPoint(trackPoint);


    }




    updateContrail() {
        if (this.contrail && !this.contrailNode) {
            const inputs = {track: this.in.track};
            // Prefer the windField (altitude-aware, source-driven). The
            // legacy targetWind stays wired as a fallback so a saved sitch
            // without an active windField still renders drift+spread.
            if (NodeMan.exists("windField")) {
                inputs.windField = NodeMan.get("windField");
            }
            if (NodeMan.exists("targetWind")) {
                inputs.wind = NodeMan.get("targetWind");
            }
            if (this.in.dataTrack) {
                inputs.dataTrack = this.in.dataTrack;
            }
            this.contrailNode = new CNodeContrail({
                id: this.id + "_contrail",
                ...inputs,
                duration: this.contrailDuration,
                spread: this.contrailSpread,
                ribbonWidth: this.contrailWidth,
                initialWidth: this.contrailInitialWidth,
                rampDistance: this.contrailRampDistance,
                container: this.container,
            });
        } else if (!this.contrail && this.contrailNode) {
            this.contrailNode.dispose();
            NodeMan.remove(this.contrailNode);
            this.contrailNode = null;
        }
    }

    update(f) {
    }

    dispose() {
        this.group.remove(this.trackLine)
        this.trackLine?.material.dispose();
        dispose(this.trackGeometry)
        this.removeTrackWall();
        if (this.contrailNode) {
            this.contrailNode.dispose();
            NodeMan.remove(this.contrailNode);
            this.contrailNode = null;
        }
        super.dispose();
    }

    modSerialize() {

        const result = {
            ...super.modSerialize(),
            lineColor: hexColor(this.lineColor),
            polyColor: hexColor(this.polyColor),
            visible: this.visible,
            timeOffset: this.in.track.timeOffset,
        };
        // Only present on gradient (sonde) colour nodes — see setFlatColorOnGradientNode.
        if (this.in.color.colorMode !== undefined) {
            result.colorMode = this.in.color.colorMode;
        }
        if (this.in.dataTrack !== undefined) {
            result.altitudeLockAGL = this.in.dataTrack.altitudeLockAGL;
        }
        return result;
    }

    // Only persistent edits and restores come through here. Hover highlighting
    // temporarily turns the line white and must not repaint the marker.
    syncTruthColor() {
        if (!this.metaTrack?.isTruth) return;
        this.metaTrack.paletteColored = false;
        TrackManager.setTrackColor(this.metaTrack, this.lineColor);
    }

    modDeserialize(v) {
        super.modDeserialize(v);


        // before 2.5.5 we did not save colors correct, so initially we will just let the KML file dictate the colors
        if (Globals.exportTagNumber < 2005005) {
            console.log("Old displayColor detected, ignoring")
        } else {

            // Handle backward compatibility with old displayColor
            if (v.displayColor && !v.lineColor) {
                this.lineColor = new Color(v.displayColor);
                this.polyColor = new Color(v.displayColor).multiplyScalar(0.75);
            } else {
                this.lineColor = new Color(v.lineColor);
                this.polyColor = new Color(v.polyColor);
            }

            // Restore the gradient/flat mode of a sonde colour node. Saves made
            // before this field existed have no colorMode, so those keep the
            // node's constructed default (the gradient) — only an explicitly
            // flattened track comes back flat.
            if (this.in.color.colorMode !== undefined && v.colorMode !== undefined) {
                this.in.color.colorMode = v.colorMode;
                if (v.colorMode === "none") {
                    this.in.color.fallbackColor = new Color(this.lineColor);
                }
                this.colorMode = v.colorMode;
                if (this.guiColorMode !== undefined) this.guiColorMode.updateDisplay();
            }

            this.in.color.value = this.lineColor;
            this.syncTruthColor();
            if (this.in.dropColor !== undefined) {
                this.in.dropColor.value = this.polyColor;
            }

            if (this.guiFolder !== undefined) {
                this.guiFolder.setLabelColor(this.guiLabelColor(), this.minGUIColor);
            }

            if (this.guiLineColor !== undefined) {
                // also set the color in the GUI Picker by updating the display from the value
                this.guiLineColor.updateDisplay();
            }

            if (this.guiPolyColor !== undefined) {
                this.guiPolyColor.updateDisplay();
            }
            // console.log("Loaded colors:" + this.lineColor + ", " + this.polyColor)
        }


        this.visible = v.visible;
        this.applyVisibility();
        
        // Restore time offset if it was saved
        if (v.timeOffset !== undefined) {
            this.in.track.timeOffset = v.timeOffset;
        }

        if (v.altitudeLockAGL !== undefined && this.in.dataTrack !== undefined) {
            this.in.dataTrack.altitudeLockAGL = v.altitudeLockAGL;
        }

        // Restore contrail state
        if (v.contrail !== undefined) {
            this.contrail = v.contrail;
            this.contrailDuration = v.contrailDuration ?? 100;
            this.contrailSpread = v.contrailSpread ?? 0;
            this.contrailWidth = v.contrailWidth ?? 50;
            this.contrailInitialWidth = v.contrailInitialWidth ?? 0;
            this.contrailRampDistance = v.contrailRampDistance ?? 1000;
            this.updateContrail();
        }
    }


    // A gradient colour node (CNodeSondeColor) computes a colour per frame from
    // the track's own atmospheric data and IGNORES the CNodeConstant `value`
    // that the colour pickers write — so on a sonde track the Line Color picker
    // used to change the menu label and nothing else. Switching such a node to
    // colorMode "none" makes it return a flat `fallbackColor`, which is exactly
    // what the picker can set. Picking a colour therefore takes the track off
    // the gradient; the "Color Mode" dropdown puts it back.
    // Returns true if the node was a gradient node (and was flattened).
    setFlatColorOnGradientNode(colorNode, color) {
        if (!colorNode || colorNode.colorMode === undefined) return false;
        colorNode.colorMode = "none";
        colorNode.fallbackColor = new Color(color);
        return true;
    }

    // Colour used for the folder's label in the Contents menu.
    //
    // For a flat colour node this is just the colour. For a gradient node,
    // frame 0 is the WORST sample to use: a sonde launches from warm ground, so
    // every sonde folder came out the same orange while the track in the world
    // was mostly the cold blue/cyan of altitude. Sampling the middle of the
    // track gives a label that actually resembles what's on screen.
    guiLabelColor() {
        const colorNode = this.in.color;
        if (colorNode.colorMode !== undefined && colorNode.colorMode !== "none") {
            const frames = this.in.track?.frames ?? 0;
            if (frames > 1) return colorNode.v(Math.floor(frames / 2));
        }
        return colorNode.v0;
    }

    recalculate() {
        this.group.remove(this.trackLine)
        this.trackLine?.material.dispose();
        dispose(this.trackGeometry);
        this.trackLine = null;
        this.trackGeometry = null;
        this.removeTrackWall();
        const line_points = [];
        const line_colors = [];
        assert(this.inputs.track !== undefined, "CNodeDisplayTrack: track input is undefined, id="+this.id)


        // should have the same number of frames as the data track we are displaying
        this.frames = this.in.track.frames;

        if (this.frames === 0) {
            console.warn("CNodeDisplayTrack: no frames in track "+this.id)
            return;
        }

        // if the track is disabled, then don't render anything
        // note this is explicity checking for false
        // undefined is legacy for enabled
        if (this.in.track.enabled === false) {
            console.warn("CNodeDisplayTrack: track is disabled, id="+this.id)
            return;
        }



        // Line2 has performance issues with large numbers of points that are coincident
        // Because normalize(0,0) produces NaNs/inf. Those NaNs propagate into
        // gl_Position, so each degenerate quad is treated by the GPU as a
        // full‑screen triangle with undefined coordinates
        // So we need to skip over points that are too close to the previous point
        // we use EPS to define the minimum distance between points
        const EPS = 1e-4;           // epsilon for comparing floats
        let  lastPos;               // track the previous accepted point
        let  lastLLA;               // track the previous accepted point in LLA


        // we need to adjust the step based on the simulation speed
        // as a single frame an represent a long time in the simulation
        // when the simulation speed is high (e.g. 10x, 100x)
        let step = this.trackDisplayStep / Sit.simSpeed

        // Cap the number of sampled points for very long (hours-long) sitches. Each sample
        // pays for a track interpolation + ECEF->LLA + haversine, so on a 400k-frame sitch
        // the default step still meant tens of thousands of iterations on every recalc
        // (e.g. an elevation-tile load while dragging the camera). Beyond a few thousand
        // line points the on-screen detail is imperceptible, so widen the step to keep the
        // count bounded. Normal-length tracks stay well under the cap and are unaffected.
        const MAX_DISPLAY_POINTS = 4000
        if (this.frames / step > MAX_DISPLAY_POINTS) {
            step = this.frames / MAX_DISPLAY_POINTS
        }

        // The frames to sample. Limited to In/Out, the Out frame itself is added, so the line
        // ends exactly at Out and not up to one step before it.
        const {start, end, limited} = this.drawnFrameRange(this.frames);
        const sampleFrames = [];
        for (let s = start; s < (limited ? end : this.frames); s += step) sampleFrames.push(s);
        if (limited) sampleFrames.push(end);

        for (var f of sampleFrames) {
            let trackPoint = this.in.track.v(f)

            // the track must have a valid first frame. If we have a situation
            // where it all null, then we abort
            // example scenario - satellite track is ISS,
            // but the TLE data does not have ISS, or the date is far out of range
            if ((trackPoint === undefined || trackPoint.position === null) && f === 0) {
//                console.warn("CNodeDisplayTrack: trackPoint is undefined, id="+this.id+" frame="+f+" SKIPPING")
                return;
            }

            assert(trackPoint !== undefined, "CNodeDisplayTrack: trackPoint is undefined, id="+this.id+" frame="+f)

            // if it's a vector3 (e.g. from a fixed position), then fake the trackPoint structure
            if (trackPoint.x !== undefined) {
                trackPoint = {position: trackPoint}
            }

            // we skip over undefined points, so we can display tracks that
            // don't fully have all the data
            // like if we got a track from ADSBX, but stopped it in the middle of the video segments
            // instead of playing it past the end.
            // also skips over invalid points, which will return trackPoint = {},
            // so we use .? to check both trackPoint being valid, and trackPoint.position being valid
            if (trackPoint?.position !== undefined) {

                var A = trackPoint.position
                assert(A, "CNodeDisplayTrack: trackPoint.position is undefined or null, id=" + this.id + " frame=" + f);
                assert(!isNaN(A.x) && !isNaN(A.y) && !isNaN(A.z), "CNodeDisplayTrack: trackPoint has NaNs in position, id=" + this.id + " frame=" + f);

                var color = trackPoint.color
                if (color === undefined) {
                        color = this.in.color.v(f)
                    if (trackPoint.bad)
                        if (this.in.badColor !== undefined)
                            color = this.in.badColor.v(f)
                        else
                            // Must be a real Color, not a plain {r,g,b} object.
                            // Three's Color.set() only understands a Color, a
                            // number, or a string — a plain object matches no
                            // branch and silently leaves the Color at its
                            // default WHITE, so these fallbacks used to render
                            // white instead of red/grey. See the `new Color(color)`
                            // normalisation just below.
                            color = new Color(1, 0, 0);
                }
                if (!this.ignoreAB && (f < Sit.aFrame || f > Sit.bFrame)) {
                    if (this.in.secondColor !== undefined)
                        color = this.in.secondColor.v(f)
                    else
                        color = new Color(0.25, 0.25, 0.25)
                }
                color = new Color(color)

                if (!lastPos || lastPos.distanceToSquared(A) <= EPS*EPS) {
                    if (!lastPos) {
                        line_points.push(A.x, A.y, A.z);
                        line_colors.push(color.r, color.g, color.b);
                        lastPos = A.clone();
                        lastLLA = ECEFToLLAVD_radii(A);
                    }
                    continue;
                }

                const currentLLA = ECEFToLLAVD_radii(A);
                const distKM = haversineDistanceKM(lastLLA.x, lastLLA.y, currentLLA.x, currentLLA.y);
                const MAX_SEGMENT_KM = 10;
                
                if (distKM > MAX_SEGMENT_KM) {
                    const numSegments = Math.ceil(distKM / MAX_SEGMENT_KM);
                    for (let seg = 1; seg < numSegments; seg++) {
                        const t = seg / numSegments;
                        const interpLL = interpolateGreatCircle(lastLLA.x, lastLLA.y, currentLLA.x, currentLLA.y, t);
                        const interpAlt = lastLLA.z + t * (currentLLA.z - lastLLA.z);
                        const interpECEF = LLAToECEF(interpLL.lat, interpLL.lon, interpAlt);
                        line_points.push(interpECEF.x, interpECEF.y, interpECEF.z);
                        line_colors.push(color.r, color.g, color.b);
                    }
                }
                
                line_points.push(A.x, A.y, A.z);
                line_colors.push(color.r, color.g, color.b);
                lastPos = A.clone();
                lastLLA = currentLLA;

                let dropColor;
                if (this.in.dropColor === undefined) {
                    dropColor = {r: color.r * 0.75, g: color.g * 0.75, b: color.b * 0.75}
                } else {
                    dropColor = this.in.dropColor.v(f)
                }
            }
        }
        dispose(this.trackGeometry)
        this.trackGeometry = null;

        // An In/Out range with no valid point, or with only one (In = Out), has no line to draw.
        if (limited && line_points.length < 6) return;

        this.trackGeometry = new LineGeometry();

        assert(line_points.length > 0, "CNodeDisplayTrack: no points in track "+this.id)

        // find the mid point of line_points, and make the track relative to that
        var mid = {x: 0, y: 0, z: 0}
        for (var i = 0; i < line_points.length; i += 3) {
            mid.x += line_points[i]
            mid.y += line_points[i + 1]
            mid.z += line_points[i + 2]
        }
        mid.x /= line_points.length / 3
        mid.y /= line_points.length / 3
        mid.z /= line_points.length / 3

        for (var i = 0; i < line_points.length; i += 3) {
            line_points[i] -= mid.x
            line_points[i + 1] -= mid.y
            line_points[i + 2] -= mid.z
        }


        this.trackGeometry.setPositions(line_points);
        this.trackGeometry.setColors(line_colors);

//        var material1 = this.in.color.v(0)

        const matLineTrack = new SceneLineMaterial({
            color: 0xffffff,
            linewidth: this.in.width?.v0 ?? 1,
            vertexColors: true,
            depthFunc: this.depthFunc,
        });

        this.trackLine = new Line2(this.trackGeometry, matLineTrack);

        this.trackLine.computeLineDistances();
        this.trackLine.scale.set(1, 1, 1);

        // position this object at the mid point of the track, the track vertices are relative to this point
        // for precision
        this.trackLine.position.set(mid.x, mid.y, mid.z)

        this.group.add(this.trackLine);

        this.propagateLayerMask()

        // check if this.in.track is a CNodeMISBDataTrack
        // if so, then we need to update the track mesh


        let dropColor;
        if (this.in.dropColor === undefined) {
            // if no color give, then use the main color * 0.75
            dropColor = new Color(color.r * 0.75, color.g * 0.75, color.b * 0.75);
        } else {
            dropColor = this.in.dropColor.v(f)
        }

        // we don't display track walls for track that have a data track,
        // as the data track will have the walls (spaced per track frame, like a KML track, so wide)
        // When limited to In/Out the data track is hidden, so this track draws its own wall,
        // in the data track's poly color.
        if (this.in.dataTrackDisplay === undefined || limited) {
            const wallColor = limited ? this.in.dataTrackDisplay?.in.dropColor?.v(f) ?? dropColor : dropColor;
            this.makeTrackWall(color, wallColor, this.lineOpacity, this.polyOpacity)
        }
    }


    removeTrackWall() {
        if (this.trackWall) {
            // note the track wall includes the cap on KML polygons
            this.group.remove(this.trackWall);
            dispose(this.trackWall.geometry);
            this.trackWall.material.dispose();
            this.trackWall.geometry = null;
            this.trackWall = null;
        }

        // If we also had lines from a prior call, remove/dispose of them
        if (this.trackLines) {
            this.group.remove(this.trackLines);
            dispose(this.trackLines.geometry);
            this.trackLines.material.dispose();
            this.trackLines.geometry = null;
            this.trackLines = null;
        }
    }

    makeTrackWall(lineColor, polyColor, lineOpacity = 1, polyOpacity = 1) {
        // Remove any previous mesh
        this.removeTrackWall();

        if (this.extendToGround === false) {
            return;
        }

        // Gather the track points just as in recalculate(), but also gather their corresponding
        // bottom points on the sphere. We'll build a mesh that spans each top segment down.
        const linePoints = [];
        const groundPoints = [];
        // Distance along the wall top to each point, for the screen-spaced lines.
        const lineDistances = [];
        assert(this.inputs.track !== undefined, "CNodeDisplayTrack: track input is undefined, id=" + this.id);

        // get the number of frames
        const frames = this.in.track.frames;
        const {start, end, limited} = this.drawnFrameRange(frames);

        // A per-frame track limited to In/Out draws the wall its data track usually draws.
        // A line per wall point would be a solid sheet here, so space the lines on screen.
        const wallLineSpacing = this.wallLineSpacing || (limited && this.in.dataTrackDisplay !== undefined ? 20 : 0);
        const screenSpacedLines = wallLineSpacing > 0 && !this.showCap;

        // just some point far away to start with
        // as we are using this to measure distance
        let lastPoint = V3(0,-10000,0)


        for (let f = start; f <= end; f++) {
            let trackPoint = this.in.track.v(f);

            if (trackPoint && trackPoint.x !== undefined) {
                // If it's a Vector3, wrap it.
                trackPoint = { position: trackPoint };
            }

            if (trackPoint?.position === undefined) {
                continue;
            }

            // find distance from last point
            const dist = trackPoint.position.distanceTo(lastPoint);

            // if the distance is less than the minimum wall step
            // and this is not the last frame, then skip this point
            if (dist < this.minWallStep && f < end) continue;

            lineDistances.push(linePoints.length === 0 ? 0 : lineDistances.at(-1) + dist);
            lastPoint = trackPoint.position.clone();

            const A = trackPoint.position;
            assert(!isNaN(A.x) && !isNaN(A.y) && !isNaN(A.z), "CNodeDisplayTrack: trackPoint has NaNs, id=" + this.id + " frame=" + f);

            // The top point
            linePoints.push(A);
            // Ground point: for relativeToGround polygons, use terrain elevation
            // so the wall extends to the actual ground surface, not sea level.
            // This prevents buildings from appearing too tall when the terrain
            // mesh doesn't fully hide the below-ground wall portion.
            const lla = ECEFToLLAVD_radii(A);
            let bottom;
            if (this.showCap && this.in.track.altitudeMode === "relativeToGround"
                && this.in.track.centerElevation !== undefined) {
                bottom = LLAToECEF(lla.x, lla.y, this.in.track.centerElevation);
            } else {
                // Default: project down to MSL=0 using EGM96 geoid undulation (HAE = N).
                bottom = LLAToECEF(lla.x, lla.y, meanSeaLevelOffset(lla.x, lla.y));
            }
            groundPoints.push(bottom);
        }

        // A short In/Out range can leave a single point, which has no wall.
        if (limited && linePoints.length < 2) return;
        assert(linePoints.length > 1, "CNodeDisplayTrack: not enough points for mesh in track " + this.id);

        // Find the midpoint as in recalculate()
        const mid = { x: 0, y: 0, z: 0 };
        for (let i = 0; i < linePoints.length; i++) {
            mid.x += linePoints[i].x;
            mid.y += linePoints[i].y;
            mid.z += linePoints[i].z;
        }
        mid.x /= linePoints.length;
        mid.y /= linePoints.length;
        mid.z /= linePoints.length;

        // Build a single BufferGeometry that forms a strip of quads from top to bottom.
        // Each consecutive pair of top points (p1, p2) plus bottom points (g1, g2)
        // forms a pair of triangles.
        const vertices = [];
        const normals = [];
        const uvs = [];
        const wallUs = [];

        // u1..u3 are the [along-track, along-quad] distances of the three corners
        // (see TrackWallLines.js). The cap has none.
        function addTriangle(p1, p2, p3, u1 = [0, 0], u2 = [0, 0], u3 = [0, 0]) {
            wallUs.push(...u1, ...u2, ...u3);
            // Vector edges for cross product
            const v1 = { x: p2.x - p1.x, y: p2.y - p1.y, z: p2.z - p1.z };
            const v2 = { x: p3.x - p1.x, y: p3.y - p1.y, z: p3.z - p1.z };
            // Cross
            const nx = v1.y * v2.z - v1.z * v2.y;
            const ny = v1.z * v2.x - v1.x * v2.z;
            const nz = v1.x * v2.y - v1.y * v2.x;
            // Normalize
            const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            const invLen = 1.0 / len;
            const Nx = nx * invLen;
            const Ny = ny * invLen;
            const Nz = nz * invLen;

            // Push positions
            [p1, p2, p3].forEach((pt) => {
                const rx = pt.x - mid.x;
                const ry = pt.y - mid.y;
                const rz = pt.z - mid.z;
                vertices.push(rx, ry, rz);
                normals.push(Nx, Ny, Nz);
                // Simple placeholder for UV
                uvs.push(0, 0);
            });
        }

        for (let i = 0; i < linePoints.length - 1; i++) {
            const p1 = linePoints[i];
            const p2 = linePoints[i + 1];
            const g1 = groundPoints[i];
            const g2 = groundPoints[i + 1];

            // Two triangles form one quad
            const u1 = [lineDistances[i], 0];
            const u2 = [lineDistances[i + 1], lineDistances[i + 1] - lineDistances[i]];
            addTriangle(p1, p2, g2, u1, u2, u2);
            addTriangle(p1, g2, g1, u1, u2, u1);
        }

        if (this.showCap) {
            for (const [a, b, c] of triangulateTrackCap(linePoints, V3(mid.x, mid.y, mid.z))) {
                addTriangle(linePoints[a], linePoints[b], linePoints[c]);
            }
        }


        // Build the side mesh geometry
        const geometry = new THREE.BufferGeometry();
        const vFloat = new Float32Array(vertices);
        const nFloat = new Float32Array(normals);
        const uvFloat = new Float32Array(uvs);
        geometry.setAttribute("position", new THREE.BufferAttribute(vFloat, 3));
        geometry.setAttribute("normal", new THREE.BufferAttribute(nFloat, 3));
        geometry.setAttribute("uv", new THREE.BufferAttribute(uvFloat, 2));
        if (screenSpacedLines) {
            geometry.setAttribute("wallU", new THREE.BufferAttribute(new Float32Array(wallUs), 2));
        }

        geometry.computeBoundingSphere();

        // Make a material for the semi-transparent fill
        const FillMaterial = this.showCap ? THREE.MeshPhongMaterial : THREE.MeshBasicMaterial;
        const mat = new FillMaterial({
            color: polyColor,
            transparent: true,
            opacity: polyOpacity,  // TODO - make this a parameter
            side: THREE.DoubleSide,
            depthFunc: this.depthFunc,
            // don't write to depth buffer
            depthWrite: this.depthWrite,
            forceSinglePass: !this.showCap,
        });
        if (screenSpacedLines) {
            installTrackWallLines(mat, {
                color: new Color(lineColor),
                opacity: lineOpacity,
                spacing: wallLineSpacing,
                length: lineDistances.at(-1),
                pixelScale: displayPixelScale,
            });
        }
        patchMaterialForLinearOutput(mat);

        this.trackWall = new THREE.Mesh(geometry, mat);
        // Shift by midpoint
        this.trackWall.position.set(mid.x, mid.y, mid.z);
        this.group.add(this.trackWall);

        // The wall material draws its own lines.
        if (screenSpacedLines) {
            this.propagateLayerMask();
            return;
        }

        //
        // Now create the vertical edges (the non-opaque vertical lines).
        // Each quad has "sides" from p1->g1 and p2->g2. We gather all those in one geometry.
        //
        const sideLineVertices = [];

        // For each pair (p1,g1), (p2,g2) forming the quad sides
        // We'll cover i to linePoints.length-1 to draw the full vertical lines at each top-bottom pair.
        for (let i = 0; i < linePoints.length; i++) {
            const top = linePoints[i];
            const bottom = groundPoints[i];
            // Shift them by the midpoint, just as we do for the mesh
            const rx1 = top.x - mid.x;
            const ry1 = top.y - mid.y;
            const rz1 = top.z - mid.z;

            const rx2 = bottom.x - mid.x;
            const ry2 = bottom.y - mid.y;
            const rz2 = bottom.z - mid.z;

            // Push two consecutive points per line segment
            sideLineVertices.push(rx1, ry1, rz1, rx2, ry2, rz2);
        }

        const sideLineGeom = new LineSegmentsGeometry().setPositions(sideLineVertices);
        const lineMat = new SceneLineMaterial({
            color: lineColor,
            linewidth: 1,
            opacity: lineOpacity,
            depthFunc: this.depthFunc,
        });
        this.trackLines = new LineSegments2(sideLineGeom, lineMat);
        // Same shift by midpoint
        this.trackLines.position.set(mid.x, mid.y, mid.z);
        this.group.add(this.trackLines);

        this.propagateLayerMask();
    }
}
