import {allowAnimationProperties} from "./timeline/AnimationControls";
import {setupThermalMenu} from "./rendering/ThermalLoader";
import {showInteractionHelp} from "./InteractionHelp";
import {getOffsetFromDateTimeString} from "./DateTimeUtils";
/**
 * CCustomManager.setup() — main sitch setup pipeline.
 *
 * Extracted from CustomSupport.js as a mixin. Methods are merged into
 * CCustomManager.prototype so `this` references the CCustomManager instance.
 */
import {
    FileManager,
    GlobalDateTimeNode,
    Globals,
    guiMenus,
    guiShowHideViews,
    infoDiv,
    NodeFactory,
    NodeMan,
    setRenderOne,
    setSitchEstablished,
    Sit,
    TrackManager,
    Units
} from "./Globals";
import {toggler} from "./KeyBoardHandler";
import {ALT_SHORTCUTS, altModifierOK, isAltRequired, isAltShortcut} from "./AltShortcuts";
import {setupHorizonExtractorMenu} from "./CHorizonExtractor";
import {importADSBTraceDialog} from "./ADSBTraceFetch";
import {LIVE_FEEDS} from "./livefeeds/LiveFeedRegistry";
import {CNodeEffect} from "./nodes/CNodeEffect";
import {setupCameraMotionMenu} from "./CameraMotionFromVideo";
import {setupHeadingEditor} from "./CameraHeadingEditor";
import {setupCameraEditorMenu} from "./CameraEditorMenu";
import {autoAnalyzeStarImage, makeStarTrackCameraController, setupStarTrackerMenu} from "./starTrack/StarTrackerUI";
import {noteTemplateLocationChange} from "./TemplateOptions";
import {setupTemplateOptionsMenu} from "./TemplateOptionsMenu";
import {noteCameraPositionChange} from "./InitialCameraPosition";
import {ScenarioManager} from "./CScenarioManager";
import {setupFisheye} from "./FisheyeProjection";
import {setupPanoramicCamera} from "./PanoramicCamera";
import {setupStreetViewPanoMenu} from "./StreetViewPanoUI";
import {CustomGraphManager} from "./CCustomGraphManager";
import {MeasurementManager} from "./CMeasurementManager";
import {ECEFToLLAVD_radii} from "./LLA-ECEF-ENU";
import {par} from "./par";
import {GlobalScene} from "./LocalFrame";
import {CNode3DObject} from "./nodes/CNode3DObject";
import {getDateTimeFilename} from "./utils";
import {ViewMan} from "./CViewManager";
import {EventManager} from "./CEventManager";
import {DISPLAY_NAME_CHANGED} from "./DisplayName";
import {isAdmin, isSecureBuild, isServerless, SITREC_SHARE_APP} from "./configUtils";
import {DebugArrow, DebugArrowAB} from "./threeExt";
import {configParams} from "./runtimeConfig";
import {showError} from "./showError";
import {CNodeCurveEditor2} from "./nodes/CNodeCurveEdit2";
import {CNodeViewDAG} from "./nodes/CNodeViewDAG";
import {CNodeNotes} from "./nodes/CNodeNotes";
import {CNodeCameraMenu} from "./nodes/CNodeCameraMenu";
import {applyViewingMenuLayout} from "./ViewingMenuLayout";
import {CNodeViewThermalReadout} from "./nodes/CNodeViewThermalReadout";
import {CNodeControllerCelestial, CNodeControllerHorizonFlareRegion} from "./nodes/CNodeControllerVarious";
import {CNodeControllerTrackingWobble} from "./nodes/CNodeControllerTrackingWobble";
import {CNodeAutoTrackLOS} from "./nodes/CNodeAutoTrackLOS";
import {CNodeGroundTrack} from "./nodes/CNodeGroundTrack";
import {CNodeGroundTrackLOS} from "./nodes/CNodeGroundTrackLOS";
import {CNodeKiteAnchorFinder} from "./nodes/CNodeKiteAnchorFinder";
import {CNodeBalloonLaunchFinder} from "./nodes/CNodeBalloonLaunchFinder";
import {CNodeAnnotateOverlay} from "./nodes/CNodeAnnotateOverlay";
import {CNodeMaskOverlay} from "./nodes/CNodeMaskOverlay";
import {CNodeFitCameraPoints} from "./nodes/CNodeFitCameraPoints";
import {CNodeMatchSkyline} from "./nodes/CNodeMatchSkyline";
import {CNodeLensGhost} from "./nodes/CNodeLensGhost";
import {CNodeCloudLayers} from "./nodes/CNodeCloudLayers";
import {installLookViews, publishLookOverlays} from "./LookViews";
import {makeBespoke3DView} from "./BespokeView";
import {getCelestialDirection} from "./CelestialMath";
import * as LAYER from "./LayerMasks";
import {CNodeGUIFlag, CNodeGUIValue} from "./nodes/CNodeGUIValue";
import {extractFOV} from "./FOVUtils";
import {encodeShareParam, toShareableCustomValue} from "./SitrecObjectResolver";
import {getEnvBool} from "./envUtils";
import {CNodeOrbitTrack} from "./nodes/CNodeOrbitTrack";
import {CNodeTrackSwitch} from "./nodes/CNodeTrackSwitch";
import {getNearbyWeatherBalloons, haversineKm, importSoundingDialog, loadStationList} from "./SondeFetch";
import {
    altitudeProfileForSourceKey,
    isTrackSourceKey,
    trackDataIdFromSourceKey,
    trackSourceKey,
    windSourceByKey,
    windSourceLabelsToKeysWithTracks,
    windSourceShortLabel,
} from "./nodes/WindSources";
import {estimateWindFromConstantAirspeed} from "./WindFromConstantAirspeed";
import {dataTimeText, greatCircleDistanceDeg, heightText, windSpeedText} from "./nodes/WindHelpers";
import {showViewMessage} from "./ViewMessage";
import {t} from "./i18n";
import {installTrackObjectLinks, scheduleTrackObjectLinksRefresh} from "./TrackObjectLinks";
import {BUILT_IN_OBJECT_IDS} from "./UserObjects";
import {sharedMenuKey, viewMenuKey} from "./ViewUIBarMenus";
import {Vector3} from "three";

import {cameraId, cameraNode} from "./CameraContext";
import {connectTraverseOutput} from "./TraverseOutput";

export const setupMethods = {
    async setup() {

        // default to paused, as there's nothing to animate yet
        par.paused = true;

        // Initialize settings first (after login check)
        // this will only be done once per session
        if (!this.settingsInitialized) {
            await this.initializeSettings();
            this.settingsInitialized = true;
        }

        // Add Settings folder to Sitrec menu
        this.setupSettingsMenu();

        // Backfill newer camera smoothing controls for legacy custom sitches.
        this.upgradeCameraSmoothingControls();
        connectTraverseOutput(NodeMan);

        this.setupCameraHeading();

        // Create the "Camera + Point Track" LOS adapter node and wire it into the JetLOS switch.
        // Added here (rather than in SitCustom.js) so that sitches saved before this node was
        // introduced still get it on reload. The option is always present once setup completes;
        // CNodeAutoTrackLOS.getValueFrame() falls back safely to the plain camera LOS when the
        // point tracker isn't active or video geometry isn't ready.
        // Legacy saves recorded this option under the name "Camera + Auto Track"; the
        // serialize-time migration in CustomManagerSerialize rewrites that key to the new
        // name before modDeserialize sees it.
        if (Sit.isCustom && NodeMan.exists("JetLOSCameraCenter") && NodeMan.exists("fovSwitch")
            && NodeMan.exists("video") && NodeMan.exists("JetLOS")) {
            if (!NodeMan.exists("autoTrackLOS")) {
                new CNodeAutoTrackLOS({
                    id: "autoTrackLOS",
                    videoView: "video",
                    cameraLOSNode: "JetLOSCameraCenter",
                    fovNode: "fovSwitch",
                });
            }
            const jetLOS = NodeMan.get("JetLOS");
            const autoTrackLOS = NodeMan.get("autoTrackLOS");
            const autoTrackOptionName = "Camera + Point Track";
            if (jetLOS.inputs[autoTrackOptionName] === undefined) {
                jetLOS.addOption(autoTrackOptionName, autoTrackLOS);
                jetLOS.controller?.updateDisplay();
            }
        }

        // "Camera + Ground Track": points placed ON THE GROUND behind the object, in the look
        // or main view, rather than on the video. Created here for the same two reasons the
        // point-track adapter above is — a sitch saved before this existed still gets one on
        // reload, and the keyframes ride in the node's own mod, which never reaches a node that
        // does not exist when the mods are applied. Inert until the user places a point:
        // CNodeGroundTrackLOS falls back to the plain camera LOS while the track is empty.
        //
        // Unlike the point-track adapter it needs no video and no FOV — a ground point is a
        // place, so the line of sight is just camera-to-place. It is offered wherever there is
        // a camera LOS to start from, video or not.
        if (Sit.isCustom && NodeMan.exists("JetLOSCameraCenter") && NodeMan.exists("JetLOS")) {
            if (!NodeMan.exists("groundTrack")) {
                new CNodeGroundTrack({id: "groundTrack", cameraLOSNode: "JetLOSCameraCenter"});
            }
            if (!NodeMan.exists("groundTrackLOS")) {
                new CNodeGroundTrackLOS({
                    id: "groundTrackLOS",
                    cameraLOSNode: "JetLOSCameraCenter",
                    groundTrack: "groundTrack",
                });
            }
            const jetLOS = NodeMan.get("JetLOS");
            const groundTrackOptionName = "Camera + Ground Track";
            if (jetLOS.inputs[groundTrackOptionName] === undefined) {
                jetLOS.addOption(groundTrackOptionName, NodeMan.get("groundTrackLOS"));
                jetLOS.controller?.updateDisplay();
            }
        }

        // The Kite Anchor Finder (Traverse menu): for a kite on the line of sight, it draws
        // where on the ground the line can be held. Created here for the same reasons as the
        // ground track above: an older save gets one on reload, and its settings are in the
        // node's own mod. It does no work until its title checkbox is on.
        if (Sit.isCustom && NodeMan.exists("JetLOSCameraCenter") && NodeMan.exists("JetLOS")
            && !NodeMan.exists("kiteAnchorFinder")) {
            new CNodeKiteAnchorFinder({id: "kiteAnchorFinder"});
        }

        // The Reverse Balloon Launch Finder (Traverse menu), on the same terms: for a balloon on
        // the line of sight, or at the position of a track, it draws where the balloon can have
        // left the ground. It does no work until its title checkbox is on.
        if (Sit.isCustom && NodeMan.exists("JetLOSCameraCenter") && NodeMan.exists("JetLOS")
            && !NodeMan.exists("balloonLaunchFinder")) {
            new CNodeBalloonLaunchFinder({id: "balloonLaunchFinder"});
        }

        // Create the Annotate overlay on the video view. It's hidden / no-op until the
        // user enables it from the View > Annotate menu, so creating it unconditionally
        // for any custom sitch with a video is harmless. Added here (not in SitCustom.js)
        // so older saves get it on reload — strokes are restored via modDeserialize.
        if (Sit.isCustom && NodeMan.exists("video") && !NodeMan.exists("annotateOverlay")) {
            new CNodeAnnotateOverlay({
                id: "annotateOverlay",
                overlayView: "video",
            });
        }

        // The video exclusion mask, on the same terms as the annotate overlay above: created
        // unconditionally, hidden until used, so an older save gets one on reload and its
        // painted pixels restore through modDeserialize.
        //
        // Created HERE rather than lazily by whoever wants a mask, for two reasons. A node that
        // does not exist when the mods are applied never receives its saved state at all, so a
        // lazily-built mask cannot reliably reload. And the mask is shared - motion analysis,
        // the pano exporters and the star tracker all read it - so no one system should own its
        // lifetime. It began owned by Motion Analysis, which is why using a mask anywhere else
        // meant instantiating a whole analyser to hold one.
        if (Sit.isCustom && NodeMan.exists("video") && !NodeMan.exists("videoMask")) {
            new CNodeMaskOverlay({
                id: "videoMask",
                overlayView: "video",
            });
        }

        // "Fit Camera to Points": recover an unknown platform position and FOV from landmarks.
        // Created unconditionally for the same reason the two overlays above are — the control
        // points are saved in the node's own mod, and a node that does not exist when the mods
        // are applied never receives its saved state. It is inert until "Enable Fit" is ticked,
        // so an older save gets one for free and a sitch that never uses it pays nothing.
        if (Sit.isCustom && NodeMan.exists("video") && !NodeMan.exists("fitCameraPoints")) {
            new CNodeFitCameraPoints({
                id: "fitCameraPoints",
                overlayView: "video",
            });
        }

        // "Match Skyline": find the camera from the shape of the horizon in the video. Made
        // here, straight after the fit tool, for two reasons: its folder then follows "Fit
        // Camera to Points" in the Camera menu, and its settings are in its own mod, which a
        // node that does not exist when the mods are applied never receives. It is the small
        // half only (a menu and two lines over the video); the search itself is loaded when a
        // button is first pressed, so a sitch that never uses it pays for nothing more.
        if (Sit.isCustom && NodeMan.exists("video") && guiMenus.camera && !NodeMan.exists("matchSkyline")) {
            new CNodeMatchSkyline({
                id: "matchSkyline",
                overlayView: "video",
            });
        }

        // The Star Tracker's camera controller, for exactly the first of those reasons: it
        // carries the baked per-frame camera track in its own mod, and a node built lazily by
        // Sync Camera would not exist when the mods are applied, so a saved track could never
        // come back. Created empty and inert - with no baked track its apply() returns
        // immediately, and it only appears in the camera dropdowns once it has one.
        if (Sit.isCustom && NodeMan.exists("lookCamera") && !NodeMan.exists("starTrackCameraController")) {
            makeStarTrackCameraController("starTrackCameraController");
        }

        // Volumetric cloud layers (Lighting > Clouds). Created here rather than in
        // SitCustom.js so every custom sitch, old saves included, gets the folder.
        // With no layers it draws nothing, allocates nothing on the GPU and saves
        // nothing, so a sitch without clouds is unchanged.
        if (Sit.isCustom && guiMenus.lighting && !NodeMan.exists("cloudLayers")) {
            new CNodeCloudLayers({id: "cloudLayers"});
        }

        // Lens-ghost (sun-reflection) simulator overlay on the video. Hidden until the
        // user enables it from the Video > Lens Ghost menu, so creating it unconditionally
        // for any custom sitch with a camera LOS + FOV + video is harmless. Models the
        // internal reflection of the Sun in a mirror telescope (e.g. MQ-9 MTS); see
        // CNodeLensGhost. Created here (not SitCustom.js) so older saves get it on reload.
        if (Sit.isCustom && isAdmin() && NodeMan.exists("video") && NodeMan.exists("JetLOSCameraCenter")
            && NodeMan.exists("fovSwitch") && !NodeMan.exists("lensGhost")) {
            new CNodeLensGhost({
                id: "lensGhost",
                overlayView: "video",
                cameraLOSNode: "JetLOSCameraCenter",
                fovNode: "fovSwitch",
                trackNode: "trackingOverlay",
            });
        }

        // Bespoke 3D view: an MQ-9 close-up showing the sun light path at the MTS turret.
        // Generic factory (BespokeView.js) frames the camera platform; the perFrame hook
        // draws the boresight (where the MTS looks) and the incoming sun ray, so the
        // ~60deg angle between them (the off-axis flare condition) is visible in 3D.
        // Hidden until enabled from the Views menu ("MQ-9 Light Path").
        if (Sit.isCustom && isAdmin() && NodeMan.exists("JetLOSCameraCenter") && !NodeMan.exists("mtsLightPathView")) {
            const losNode = NodeMan.get("JetLOSCameraCenter");
            const ARROW = 60;   // metres
            let upgraded = false;   // one-shot guard for the MQ-9 model upgrade

            makeBespoke3DView({
                id: "mtsLightPathView",
                menuName: "[BETA] MQ-9 Light Path",
                left: 0.5, top: 0.5, width: 0.25, height: 0.5,
                distance: 90,
                // View from the SIDE of the Sun so we don't look into the low-sun glare,
                // and the angle between the boresight and the sun ray reads clearly.
                azDeg: 150, elDeg: 18,
                background: "#0a0a12",
                target: (f) => losNode.getValueFrame(f).position,
                perFrame: (view, f) => {
                    // Show the camera platform as an MQ-9 (it carries the MTS). Done here,
                    // ONCE, after load — doing it at setup time gets reverted by the sitch's
                    // saved cameraObject mods. Only upgrade the default placeholder geometry.
                    if (!upgraded) {
                        upgraded = true;
                        const camObj = NodeMan.get("cameraObject", false);
                        if (camObj && camObj.modelOrGeometry === "geometry") {
                            camObj.useFileModel("MQ-9 (clean)", {lengthM: 25 * Units.small2M, record: false});
                        }
                    }

                    const los = losNode.getValueFrame(f);
                    if (!los || !los.position) return;
                    const pos = los.position;
                    // Boresight: the MTS line of sight (where the camera looks).
                    if (los.heading) {
                        DebugArrow("mtsBoresight", los.heading, pos, ARROW, "#33ddff",
                            true, undefined, ARROW * 0.12, LAYER.MASK_HELPERS);
                    }
                    // Incoming sun ray: sunlight arriving at the turret (arrowhead at the turret).
                    const sun = getCelestialDirection("Sun", GlobalDateTimeNode.dateNow, pos);
                    if (sun) {
                        const sunStart = pos.clone().add(sun.clone().normalize().multiplyScalar(ARROW * 1.7));
                        DebugArrowAB("mtsSunRay", sunStart, pos, "#ffd000",
                            true, undefined, ARROW * 0.12, LAYER.MASK_HELPERS);
                    }
                },
            });
        }

        this.setupCameraSourceSync();

        // "Render Camera Use Traverse Track": display-only tracking of the
        // traverse solution (the yellow cube) in the look view. The LOS — and
        // hence every traverse method's solution — still comes from the selected
        // Camera Heading, exactly as if this were off: the aim is applied and
        // restored inside CNodeView3D's render/LOD/pick windows only
        // (applyDisplayLookAt), never persists on lookCamera, and creates no
        // graph edges (the provider below is a plain function reading via the
        // NodeMan side-channel, so no cascade can flow through it).
        if (Sit.isCustom && NodeMan.exists("lookView") && NodeMan.exists("lookCamera")
            && (NodeMan.exists("LOSTraverseSelectTrack") || NodeMan.exists("LOSTraverseSelect"))) {

            // Create-if-absent (lookCameraBankRoll precedent above): pre-feature
            // saves get the node on load with default false (= stock behavior);
            // post-feature saves round-trip the flag via CNodeGUIFlag
            // modSerialize/modDeserialize automatically.
            if (!NodeMan.exists("renderCameraTrackTraverse")) {
                new CNodeGUIFlag({
                    id: "renderCameraTrackTraverse",
                    value: false,
                    desc: "Render Camera Use Traverse Track",
                    gui: "cameraHeading",
                    tooltip: "Aim the look view at the traverse solution (the yellow cube). " +
                        "This changes only what the look view shows.\n" +
                        "The LOS (line of sight) and every traverse solution still come from the " +
                        "selected Camera Heading, as when this is off.",
                });
            }

            const _aim = new Vector3();
            NodeMan.get("lookView").displayLookAtProvider = function (frame) {
                // No Globals.deserializing guard here: the apply/restore render
                // window is safe mid-load (display-only, restored in finally),
                // and the flag only reads true once mods have applied it anyway.
                const flag = cameraNode("renderCameraTrackTraverse", this.cameraNode?.cameraIndex);
                if (!flag?.v0) return null;
                // Primary target: the cube's rendered world position — already
                // final after the node-update sweep (moveTargetAlongPath), and
                // includes the clampAboveGround offset, so the view centers on
                // exactly what is drawn. Zero node evaluation on this path.
                const cube = NodeMan.get("traverseObject", false);
                if (cube && cube._object) {
                    return cube._object.getWorldPosition(_aim);
                }
                // Fallback if the cube node is absent: read the track directly.
                const track = NodeMan.get("traverseSmoothedTrack", false)
                    ?? NodeMan.get("LOSTraverseSelectTrack", false)
                    ?? NodeMan.get("LOSTraverseSelect", false);
                return track ? _aim.copy(track.p(frame)) : null;
            };
        }

        // if (Sit.canMod) {
        //     // we have "SAVE MOD", but "SAVE CUSTOM" is no more, replaced by standard "Save", "Save As", etc.
        //     this.buttonText = "SAVE MOD"
        //
        //     // add a lil-gui button linked ot the serialize function
        //     //FileManager.guiFolder.add(this, "serialize").name("Export Custom Sitch")
        //
        //     const theGUI = guiMenus.file;
        //
        //     this.buttonColor = "#80ff80"
        //
        //     if (getEffectiveUserID() > 0)
        //         this.serializeButton = theGUI.add(this, "serializeMod").name(this.buttonText).setLabelColor(this.buttonColor)
        //     else
        //         this.serializeButton = theGUI.add(this, "loginAttempt").name("Export Disabled (click to log in)").setLabelColor("#FF8080");
        //
        //     this.serializeButton.moveToFirst();
        // }

        // Sounding-loader state — folded into the Wind Data folder below.
        // `balloonCount` name kept for backward compat with saved par state.
        // Default 3 so 3-nearest IDW has enough samples to be meaningful.
        par.balloonCount = 3;
        // Wrap the dialog so a successful import switches the wind source
        // to "Manual Soundings" — that source pulls from any loaded
        // CNodeAtmosphericProfile regardless of origin, so the just-
        // imported station immediately participates in the IDW field.
        // (Cancel / failure paths return false from the dialog and leave
        // the current source alone.)
        this._importSounding = async () => {
            const ok = await importSoundingDialog();
            if (ok) this.useLoadedSoundingsAsWindSource();
        };

        // Make an imported track's own "Track: <name>" entry the wind source.
        // TrackManager calls this when the user imports a custom XML wind profile.
        // The entry is in the menu by now: notifyTracksChanged() ran just before,
        // and its listener rebuilt the options.
        this.useTrackAsWindSource = (trackDataId) => {
            if (!this._windNode || !this._windSourceCtrl) return;
            const sourceKey = trackSourceKey(trackDataId);
            if (!Object.values(this._windSourceOptions).includes(sourceKey)) return;
            // setValue fires onTargetSourceChange, which mirrors to local in
            // shared mode and runs the load pipeline.
            this._windSourceCtrl.setValue(sourceKey);
            this._reportProfileImport(sourceKey);
        };

        // Say what an XML profile import did, in the main view (plan phase 3
        // item 5). Until 2026-11-03 the import changed Wind Source, Target Wind
        // and Camera Wind with no message. A profile far from the target, or far
        // from the sitch time, is a warning: its wind may not be the wind there.
        const PROFILE_FAR_KM = 200;
        const PROFILE_FAR_HOURS = 3;
        this._reportProfileImport = async (sourceKey) => {
            const profile = altitudeProfileForSourceKey(sourceKey);
            const wn = this._windNode;
            if (!profile || !wn) return;
            // The load that setValue started: Target and Camera Wind read it.
            try {
                await (this._windLoadInFlight ?? Promise.resolve());
            } catch {
                // the Status row has the reason
            }
            const name = windSourceShortLabel(sourceKey);
            const fileName = name.replace(/^Track: /, "");
            const unit = wn.windSpeedUnit();
            const heightUnit = wn.windHeightUnit();
            // "3.2 h", or "12 days" for two days or more.
            const timeGap = (hours) => hours < 48 ? `${hours.toFixed(1)} h`
                : `${Math.round(hours / 24).toLocaleString()} days`;
            const sentences = [];
            const warnings = [];
            const levels = profile.windLevels?.length ?? 0;
            const bottom = profile.bottomWindAlt();
            const top = profile.topWindAlt;
            sentences.push(`Wind profile ${fileName}: ${levels} wind levels`
                + (bottom != null && top != null
                    ? `, ${heightText(bottom, heightUnit)} to ${heightText(top, heightUnit)}.` : "."));
            const target = wn._anchorLatLon("target");
            if (target && profile.stationLat != null && profile.stationLon != null) {
                const km = greatCircleDistanceDeg(target.lat, target.lon,
                    profile.stationLat, profile.stationLon) * 111.195;
                sentences.push(`It is ${Math.round(km).toLocaleString()} km from the target.`);
                if (km > PROFILE_FAR_KM) warnings.push(`${Math.round(km).toLocaleString()} km from the target`);
            }
            const launch = profile.launchTimeMs();
            if (profile.timeFromFile === false) {
                sentences.push("The file has no time, so it uses the sitch start.");
            } else if (launch != null) {
                const now = GlobalDateTimeNode?.dateNow?.valueOf();
                const hours = Number.isFinite(now) ? Math.abs(now - launch) / 3600000 : null;
                sentences.push(`Data time ${dataTimeText(launch)}`
                    + (hours != null ? `, ${timeGap(hours)} from the sitch time.` : "."));
                if (hours != null && hours > PROFILE_FAR_HOURS) warnings.push(`${timeGap(hours)} from the sitch time`);
            }
            sentences.push(`Wind Source is now ${name}.`);
            for (const [id, word] of [["targetWind", "Target Wind"], ["localWind", "Camera Wind"]]) {
                const node = NodeMan.get(id, false);
                if (typeof node?.windStateAt !== "function") continue;
                const pos = node._anchorPosition?.(par.frame) ?? node.position;
                const state = node.windStateAt(par.frame, pos);
                if (Number.isFinite(state.from) && Number.isFinite(state.knots)) {
                    sentences.push(`${word}: from ${Math.round(state.from)}° at ${windSpeedText(state.knots, unit)}.`);
                }
            }
            const text = (warnings.length > 0 ? `Warning: the profile is ${warnings.join(" and ")}. ` : "")
                + sentences.join(" ");
            console.log(text);
            const mainView = ViewMan.get("mainView", false);
            if (mainView) showViewMessage(mainView, text, {hold: warnings.length > 0 ? 15000 : 9000, wrap: true});
        };

        // Make the loaded soundings the wind source.
        this.useLoadedSoundingsAsWindSource = () => {
            if (!this._windNode) return;
            if (this._windNode.source !== "manual-soundings") {
                // setValue("manual-soundings") on the source dropdown
                // fires onTargetSourceChange (which mirrors to local in
                // shared mode and runs the load pipeline).
                if (this._windSourceCtrl) {
                    this._windSourceCtrl.setValue("manual-soundings");
                } else {
                    this._windNode.source = "manual-soundings";
                }
            } else {
                // Already on Manual Soundings — rebuild the IDW grid so
                // the new profile is included.
                this._windNode.fetchWindForAltitude(this._windNode.windAltFt);
            }
        };

        // ── Wind Visualization subfolder under Physics ──────────────
        this._windNode = null;

        // Source labels ↔ internal source keys — single source of truth in
        // src/nodes/WindSources.js. UWYO/IGRA2 auto-fetch nearby soundings
        // if none of that source are loaded; Manual Soundings uses whatever
        // the user has dropped in. Track-bearing-wind MISB tracks add a
        // "Track: <shortName>" entry to this map, refreshed on every
        // tracksChanged event from TrackManager.
        this._windSourceOptions = windSourceLabelsToKeysWithTracks();

        // par now holds only state that doesn't belong to the wind node:
        //   windStatus  — a VIEW of the node's statusText (defined below)
        //   balloonCount — sounding-loader knob (consumed by
        //                  getNearbyWeatherBalloons, not the wind node)
        // Everything wind-related (source, sourceLocal, sourceSeparate,
        // windAltFt, lineOpacity, seedSpacing, maxWindSpeed, nearbyOnly,
        // nearbyRadiusKm, showArrows, inspect, lockAltitudeTo, inspectPoints)
        // now lives on this._windNode and the GUI binds straight to those
        // fields. The dropdowns use lil-gui's options-object form so the
        // node stores the internal key while the GUI shows labels.

        // Track which sources we've already auto-shown wind for, so the
        // "first switch to GFS/sounding turns on Show Wind" rule fires once
        // per source per session — and never again if the user later toggles
        // wind off explicitly.
        this._autoShownWindSources = new Set();

        // Eagerly create the wind node so the GUI can bind directly to its
        // fields. Constructor is cheap (one ShaderMaterial; no network),
        // and visibility / streamlines are off by default so this is
        // invisible to the user until a non-Manual source is picked.
        // modDeserialize will restore the saved state on reload.
        if (NodeMan.exists("windField")) {
            this._windNode = NodeMan.get("windField");
        } else {
            // Default source = "manual" — no fetch, no streamlines until
            // the user picks something else from the dropdown.
            this._windNode = NodeFactory.create("DisplayWindField", {
                id: "windField",
                source: "manual",
                sourceLocal: "manual",
            });
            // Streamline mesh starts off; group stays visible so the
            // arrow grid + inspect arrows can render independently when
            // the user enables them. The Show/Hide menu's "Wind Field"
            // entry remains the master toggle for the whole group.
            this._windNode.linesVisible = false;
        }
        // Local alias so the rest of the wind setup can read wn.* without
        // repeating this._windNode. Declared up here so source dropdowns
        // (which reference it directly) and slider onChange handlers
        // (which close over it) all see it without a TDZ.
        const wn = this._windNode;

        // par.windShow drives the Wind folder's "Show Wind Lines" checkbox
        // and binds the streamline-mesh visibility only — NOT the whole
        // group. Hiding the lines must leave the screen-grid arrow overlay
        // and Show Wind at readouts intact. The Show/Hide menu's master
        // "Wind Field" entry binds to wn.visible, which is independent.
        // The Status row shows the wind node's own status. It was a separate
        // par string that only some handlers copied into, so a load that ended
        // later (a saved sitch's reload, a GFS cycle change, a Lock Altitude
        // step) left the row on an old message such as "Reloading 0/1 wind
        // levels…". A write here (e.g. a fit result) goes to the node.
        Object.defineProperty(par, "windStatus", {
            configurable: true,
            enumerable: true,
            get: () => this._windNode?.statusText || "Not loaded",
            // A message replaces the provenance line until the next load.
            set: (v) => { this._windNode?.setStatusMessage(v); },
        });

        Object.defineProperty(par, "windShow", {
            configurable: true,
            enumerable: true,
            get: () => !!this._windNode.linesVisible,
            set: (v) => {
                const wn = this._windNode;
                wn.linesVisible = !!v;
                if (wn.linesMesh) wn.linesMesh.visible = !!v;
                // Bring the master back if the user is turning lines on
                // from a fully-hidden state — otherwise the toggle would
                // appear to do nothing.
                if (v && !wn.visible) {
                    wn.show(true);
                }
                setRenderOne(true);
            },
        });

        // The folder shell is created once at app init (in index.js
        // initializeOnce); only its non-permanent contents get rebuilt here
        // each sitch load.
        const windFolder = guiMenus.wind;

        // Auto-load nearby soundings when a source declares autoLoad and no
        // matching profiles exist yet. Returns true on success, false on
        // fatal failure (caller surfaces the real reason instead of a
        // misleading "No profiles loaded" later).
        this._ensureSoundingsForWind = async (sourceKey) => {
            const src = windSourceByKey(sourceKey);
            const autoKey = src?.autoLoad;
            if (!autoKey) return true;
            // If a refresh-driven relocation is mid-flight (profiles temp-
            // disposed before the new fetch lands), don't probe `have` —
            // we'd see false and kick off our own getNearbyWeatherBalloons,
            // racing the relocate's. Wait for relocation to settle, then
            // re-probe; the new profiles will satisfy `have` and we skip
            // the redundant fetch.
            if (this._relocatingSoundings) {
                try { await this._relocatingSoundings; } catch { /* swallow */ }
            }
            let have = false;
            NodeMan.iterate((id, n) => {
                if (n && n.constructor?.name === "CNodeAtmosphericProfile"
                    && n.source === autoKey) have = true;
            });
            if (have) return true;
            par.windStatus = `Loading ${src.short} soundings...`;
            try {
                const results = await getNearbyWeatherBalloons(par.balloonCount, autoKey);
                const ok = Array.isArray(results) && results.some(r => r && r.success);
                if (!ok) {
                    const firstErr = Array.isArray(results)
                        ? (results.find(r => r && r.error)?.error ?? "no soundings returned")
                        : "no soundings returned";
                    par.windStatus = `${src.short} fetch failed: ${firstErr}`;
                    return false;
                }
                return true;
            } catch (e) {
                console.error(`${autoKey} auto-fetch threw:`, e);
                par.windStatus = `${src.short} fetch failed: ${e.message}`;
                return false;
            }
        };

        // Lazily create the wind node and load data for the current source.
        // Source changes and the first Show Wind toggle both go through here.
        //
        // Concurrent callers (e.g. rapid Show / Show Arrows / Inspect toggles
        // before the first fetch finishes) all await the same in-flight
        // promise — without this, each one would overwrite par.windStatus
        // and re-fire _ensureSoundingsForWind, producing flicker and
        // redundant work.
        //
        // Source change mid-flight: the node's source field is assigned
        // unconditionally, and a fetchWindForAltitude call is forwarded so
        // the wind node's _pendingSource coalescer notices the change and
        // re-runs after the in-flight settles. The original in-flight
        // promise's `await fetchWindForAltitude(...)` chains through the
        // re-run, so our promise still resolves only after the new source
        // has actually loaded.
        this._loadWindForCurrentSource = () => {
            // wn.source is the live internal key — set by the dropdown
            // bind directly. The inner coalescer in fetchWindForAltitude
            // re-reads this.source if it changes mid-flight, so we just
            // hand it the current value.
            const sourceKey = this._windNode.source;

            if (this._windLoadInFlight) {
                // Forward to fetchWindForAltitude so its _pendingSource /
                // _pendingAltFt coalescer picks up any change since the
                // current flight started.
                //
                // Two cases the forwarded promise covers:
                //   1. The in-flight is mid-fetch (fetching=true): the
                //      forwarded call sets _pendingAltFt/_pendingSource
                //      and returns immediately. The in-flight's tail
                //      handles the recursion to load the new source.
                //   2. The in-flight failed before reaching its fetch
                //      (e.g. _ensureSoundingsForWind returned false):
                //      fetching=false, so the forwarded call kicks off
                //      a real fetch for the new source.
                //
                // We allSettled both so par.windStatus syncs to the wind
                // node's current statusText after everything finishes —
                // otherwise case 2 leaves par.windStatus pinned to the
                // failure reason for the OLD source.
                const fwd = this._windNode.fetchWindForAltitude(this._windNode.windAltFt);
                return Promise.allSettled([this._windLoadInFlight, fwd])
                    .then(() => {
                        if (this._windNode) par.windStatus = this._windNode.statusText;
                    });
            }

            this._windLoadInFlight = (async () => {
                par.windStatus = "Loading...";
                const ok = await this._ensureSoundingsForWind(sourceKey);
                if (!ok) return; // status already set with the real failure reason
                await this._windNode.fetchWindForAltitude(this._windNode.windAltFt);
                par.windStatus = this._windNode.statusText;
            })().finally(() => {
                this._windLoadInFlight = null;
            });
            return this._windLoadInFlight;
        };

        // ── Show Wind at ──────────────────────────────────────────────
        // A wind readout (an arrow, plus speed and FROM direction) at each
        // place switched on here. The title checkbox is the master switch
        // (wn.inspect, which was the Inspect Wind toggle); the rows pick the
        // places: Camera, Target, Traverse, Mouse Cursor, then each 3D object. The rows
        // are list checkboxes (asListCheckbox), lined up with the title
        // checkbox, like the entries of the Objects and Effects menus.
        const showAtFolder = windFolder.addFolder("Show Wind at").close();
        showAtFolder.tooltip(t("custom.wind.showAt.tooltip"));
        showAtFolder.add(wn, "inspect").name("Show Wind at")
            .tooltip(t("custom.wind.showAt.tooltip"))
            .onChange(async (v) => {
                if (v && !wn.windU) {
                    await this._loadWindForCurrentSource();
                }
                wn.setInspect(!!v);
                setRenderOne(true);
            })
            .asFolderToggle();
        const cameraReadout = showAtFolder.add(wn, "inspectCamera").name(wn.cameraReadoutLabel())
            .tooltip(t("custom.wind.showAtCamera.tooltip")).listen().asListCheckbox()
            .onChange(() => setRenderOne(true));
        showAtFolder.add(wn, "inspectTarget").name("Target")
            .tooltip(t("custom.wind.showAtTarget.tooltip")).listen().asListCheckbox()
            .onChange(() => setRenderOne(true));
        showAtFolder.add(wn, "inspectTraverse").name("Traverse")
            .tooltip(t("custom.wind.showAtTraverse.tooltip")).listen().asListCheckbox()
            .onChange(() => setRenderOne(true));
        showAtFolder.add(wn, "inspectCursor").name("Mouse Cursor")
            .tooltip(t("custom.wind.showAtCursor.tooltip")).listen().asListCheckbox()
            .onChange(v => wn.setInspectCursor(v));

        // One row for each 3D object, in Objects menu order. A camera, target
        // or traverse object is left out when the Camera, Target or Traverse
        // row already shows that place. traverseObject and cameraObject are
        // the custom sitch's: traverseObject rides the traverse path, which
        // is not the target track there. targetObject is the target object
        // of the older sitches (SituationSetup has a case). The Model
        // Inspector's targetObject is at a fixed position with no target
        // track, so the Target row shows nothing there and the object keeps
        // its own row.
        // The rows are rebuilt when an object is made, deleted or renamed.
        // An object's choice is kept by its id, which a rename does not change.
        const SHOW_AT_TARGET_OBJECTS = new Set(["targetObject"]);
        const SHOW_AT_TRAVERSE_OBJECTS = new Set(["traverseObject"]);
        const SHOW_AT_CAMERA_OBJECTS = new Set(["cameraObject"]);
        const coveredByAnchorRow = id =>
            (SHOW_AT_TARGET_OBJECTS.has(id) && wn.hasAnchorTrack("target"))
            || (SHOW_AT_TRAVERSE_OBJECTS.has(id) && wn.hasAnchorTrack("traverse"))
            || (SHOW_AT_CAMERA_OBJECTS.has(id) && wn.hasAnchorTrack("camera"));
        let showAtObjectRows = [];      // [{id, name, ctrl}]
        const showAtObjectList = () => guiMenus.objects.folders
            .map(folder => NodeMan.get(folder._lookupId, false))
            .filter(node => node?.group?.userData?.is3DObject
                && !coveredByAnchorRow(node.id))
            .map(node => ({id: node.id, name: node.menuName ?? node.id}));
        const rebuildShowAtObjects = () => {
            // A sitch change destroys the folder before the next setup
            // replaces this listener; a destroyed folder leaves its parent.
            if (!windFolder.folders.includes(showAtFolder)) return;
            const wanted = showAtObjectList();
            const same = wanted.length === showAtObjectRows.length
                && wanted.every((entry, i) => entry.id === showAtObjectRows[i].id);
            if (same) {
                // Only names can differ: rename the rows in place.
                wanted.forEach((entry, i) => {
                    if (showAtObjectRows[i].name !== entry.name) {
                        showAtObjectRows[i].name = entry.name;
                        showAtObjectRows[i].ctrl.name(entry.name);
                    }
                });
                return;
            }
            for (const row of showAtObjectRows) row.ctrl.destroy();
            showAtObjectRows = wanted.map(({id, name}) => {
                const choice = {};
                Object.defineProperty(choice, "on", {
                    get: () => !!wn.inspectObjects[id],
                    set: (v) => {
                        if (v) wn.inspectObjects[id] = true;
                        else delete wn.inspectObjects[id];
                    },
                });
                const ctrl = showAtFolder.add(choice, "on").name(name)
                    .tooltip(t("custom.wind.showAtObject.tooltip")).listen().asListCheckbox()
                    .onChange(() => setRenderOne(true));
                return {id, name, ctrl};
            });
        };
        // Objects can be made several at a time (a sitch load), so one
        // rebuild runs after the current task, not one per event.
        let showAtRebuildQueued = false;
        const queueShowAtRebuild = () => {
            if (showAtRebuildQueued) return;
            showAtRebuildQueued = true;
            queueMicrotask(() => {
                showAtRebuildQueued = false;
                rebuildShowAtObjects();
            });
        };
        rebuildShowAtObjects();
        // Setup runs once per sitch load; remove the previous bindings first.
        if (this._showAtObjectsListener) {
            EventManager.removeEventListener?.("objectsChanged", this._showAtObjectsListener);
            EventManager.removeEventListener?.(DISPLAY_NAME_CHANGED, this._showAtObjectsListener);
        }
        this._showAtObjectsListener = queueShowAtRebuild;
        EventManager.addEventListener("objectsChanged", queueShowAtRebuild);
        EventManager.addEventListener(DISPLAY_NAME_CHANGED, queueShowAtRebuild);

        // ── Source selectors ──────────────────────────────────────────
        //
        // Default mode (this._windNode.sourceSeparate === false): a single
        // "Wind Source" dropdown drives both target and local wind.
        // Separate mode (this._windNode.sourceSeparate === true): two dropdowns
        // — "Target Wind Source" + "Camera Wind Source" — operate
        // independently. Toggling separate→shared snaps the local
        // selection back to the target's value.
        //
        // The "Link Target Wind to Camera" toggle is a different concept
        // entirely: the target uses the camera settings at the target position.
        //
        // Both dropdowns share the same option set, which is rebuilt
        // whenever TrackManager fires tracksChanged so MISB tracks with
        // wind columns can come and go as the user imports / removes
        // them. .listen() keeps the dropdowns synced when restored from
        // a save.

        // Resolve a track-derived sourceKey to its TrackData id, or
        // null for non-track sources.
        //
        // Also null for the Track entry of a sounding track. That entry is read
        // by altitude through the wind field, like a sounding source, so the
        // wind nodes must NOT take the track's row for the current time (which
        // is what a trackSource makes them do).
        const resolveTrackSource = (sourceKey) =>
            isTrackSourceKey(sourceKey) && !altitudeProfileForSourceKey(sourceKey)
                ? trackDataIdFromSourceKey(sourceKey)
                : null;

        // Apply a sourceKey to the localWind node's trackSource override.
        // For non-track sources, trackSource is null (the windField grid
        // sample becomes the source).
        const applyLocalSource = (sourceKey) => {
            const localWind = NodeMan.exists("localWind")
                ? NodeMan.get("localWind") : null;
            if (!localWind) return;
            localWind.trackSource = resolveTrackSource(sourceKey);
        };

        // Target source onChange. Drives targetWind's trackSource override
        // (for track sources) or the windField fetch pipeline (for
        // atmospheric / manual). In shared mode, mirrors the selection
        // onto wn.sourceLocal + localWind synchronously up-front so a
        // toggled-Separate mid-fetch can't expose a stale local value.
        const onTargetSourceChange = async () => {
            const sourceKey = wn.source;
            // a balloon's or kite's Wind Source row, and the "Wind source" use of a track
            scheduleTrackObjectLinksRefresh();
            const targetWind = NodeMan.exists("targetWind")
                ? NodeMan.get("targetWind") : null;

            // Synchronous local mirror first.
            if (!wn.sourceSeparate) {
                wn.sourceLocal = sourceKey;
                applyLocalSource(sourceKey);
                if (this._windSourceLocalCtrl) this._windSourceLocalCtrl.updateDisplay();
            }

            const tdId = resolveTrackSource(sourceKey);
            const isProfileTrack = !!altitudeProfileForSourceKey(sourceKey);
            if (tdId) {
                // Track-driven: targetWind reads its from/knots from the
                // track per frame. The wind field also fetches so the
                // global grid reflects this single source — picking a
                // sonde track means "show me what this station reports,"
                // not "leave the previous field intact." Falls through
                // to the fetch pipeline below.
                if (targetWind) targetWind.trackSource = tdId;
            } else {
                if (targetWind) targetWind.trackSource = null;
            }
            // atmospheric / manual / track: auto-show + fetch pipeline.
            const autoShowSources = ["gfs", "uwyo", "igra2", "manual-soundings"];
            const isTrack = !!tdId || isProfileTrack;
            if ((autoShowSources.includes(sourceKey) || isTrack)
                && !this._autoShownWindSources.has(sourceKey)
                && !par.windShow) {
                par.windShow = true;
            }
            if (autoShowSources.includes(sourceKey) || isTrack) {
                this._autoShownWindSources.add(sourceKey);
            }
            await this._loadWindForCurrentSource();
        };

        // Local source onChange. Only meaningful in separate mode; in
        // shared mode the local source mirrors the target by way of
        // onTargetSourceChange and the local dropdown is hidden anyway.
        //
        // The displayed lines show the target's source only. Camera Wind reads
        // its own source through the wind field's windAt (which loads GFS
        // levels and Open-Meteo columns when it needs them); soundings are
        // loaded here, as for the target source.
        const onLocalSourceChange = async () => {
            if (!wn.sourceSeparate) return;
            scheduleTrackObjectLinksRefresh();
            applyLocalSource(wn.sourceLocal);
            const ok = await this._ensureSoundingsForWind(wn.sourceLocal);
            if (ok && this._windNode) await this._windNode.propagateToWindNodes();
            if (this._windNode) par.windStatus = this._windNode.statusText;
        };

        // Toggle Separate Wind Sources: change the target dropdown's
        // label, show/hide the local dropdown, and on
        // shared→separate→shared cycles snap the local source back to
        // the target so the two pipelines don't drift out of sync
        // silently.
        // Source dropdown tooltip: an intro line, then one line for each
        // source the dropdown lists NOW. Built from the live options, so a
        // build without open-meteo, or with an installation's own source,
        // describes its own menu, and Track entries appear only when a
        // loaded track carries wind.
        const windSourceTooltip = (introKey) => {
            const lines = [t(introKey)];
            let hasTrack = false;
            for (const [label, key] of Object.entries(this._windSourceOptions)) {
                if (isTrackSourceKey(key)) {
                    hasTrack = true;
                    continue;
                }
                lines.push(`${label}: ${t("custom.wind.sources." + key)}`);
            }
            if (hasTrack) lines.push(t("custom.wind.sources.track"));
            return lines.join("\n");
        };
        // The source menu: the built-in sources, then the Track entries in two
        // groups, Profiles (read by height) and Telemetry tracks (read by time).
        // The tracks arrive in load order; here the profiles come first, so each
        // group is one run of options.
        const orderedSourceOptions = (options) => {
            const builtIn = {}, profiles = {}, telemetry = {};
            for (const [label, key] of Object.entries(options)) {
                if (!isTrackSourceKey(key)) builtIn[label] = key;
                else if (altitudeProfileForSourceKey(key)) profiles[label] = key;
                else telemetry[label] = key;
            }
            return {...builtIn, ...profiles, ...telemetry};
        };
        // Put each run of Track options in an <optgroup> with its heading. The
        // options keep their order, so lil-gui's selectedIndex still matches
        // its list of values.
        const groupSourceOptions = (ctrl) => {
            const select = ctrl?.$select;
            if (!select || select.options.length !== ctrl._values.length) return ctrl;
            let group = null, groupKind = null;
            [...select.options].forEach((option, i) => {
                const key = ctrl._values[i];
                const kind = !isTrackSourceKey(key) ? null
                    : altitudeProfileForSourceKey(key) ? "profiles" : "telemetry";
                if (!kind) {
                    groupKind = null;
                    return;
                }
                if (kind !== groupKind) {
                    group = document.createElement("optgroup");
                    group.label = t(`custom.wind.sourceGroups.${kind}`);
                    select.insertBefore(group, option);
                    groupKind = kind;
                }
                group.appendChild(option);
            });
            return ctrl;
        };

        // The target dropdown is "Wind Source" in shared mode and "Target
        // Wind Source" in separate mode; its tooltip follows the label.
        const targetSourceTooltip = () => windSourceTooltip(wn.sourceSeparate
            ? "custom.wind.targetSource.tooltip" : "custom.wind.source.tooltip");
        const localSourceTooltip = () => windSourceTooltip("custom.wind.localSource.tooltip");

        const onSeparateChange = () => {
            if (wn.sourceSeparate) {
                if (this._windSourceCtrl) this._windSourceCtrl.name(t("custom.wind.targetSourceLabel")).tooltip(targetSourceTooltip());
                if (this._windSourceLocalCtrl) this._windSourceLocalCtrl.show();
            } else {
                if (this._windSourceCtrl) this._windSourceCtrl.name("Wind Source").tooltip(targetSourceTooltip());
                if (this._windSourceLocalCtrl) this._windSourceLocalCtrl.hide();
                wn.sourceLocal = wn.source;
                applyLocalSource(wn.source);
                if (this._windSourceLocalCtrl) this._windSourceLocalCtrl.updateDisplay();
            }
        };

        // Both dropdowns bind directly to wind-node fields (wn.source /
        // wn.sourceLocal). lil-gui's options-object form makes the GUI
        // show LABELS while writing the internal KEY into the bound
        // field — so the node holds the key, no par-side display proxy
        // is needed. .listen() syncs the dropdown when the node is
        // restored from save.
        this._windSourceCtrl = windFolder.add(wn, "source", this._windSourceOptions)
            .name(wn.sourceSeparate ? t("custom.wind.targetSourceLabel") : "Wind Source")
            .tooltip(targetSourceTooltip())
            .listen()
            .onChange(onTargetSourceChange);

        // Separate toggle, placed right under the target dropdown so
        // its scope is visually obvious.
        windFolder.add(wn, "sourceSeparate")
            .name("Separate Wind Sources")
            .tooltip(t("custom.wind.sourceSeparate.tooltip"))
            .listen()
            .onChange(onSeparateChange);

        this._windSourceLocalCtrl = windFolder.add(wn, "sourceLocal", this._windSourceOptions)
            .name(t("custom.wind.cameraSourceLabel"))
            .tooltip(localSourceTooltip())
            .listen()
            .onChange(onLocalSourceChange);
        if (!wn.sourceSeparate) this._windSourceLocalCtrl.hide();

        // Status: where the wind comes from (the source, the data time, the
        // distance to the data, the heights it covers; provenanceText), or a
        // load message. Beside the source rows, and on as many lines as it
        // needs: a text field cut the line off. The text can be selected.
        this._windStatusCtrl = windFolder.add(par, "windStatus").name("Status")
            .tooltip(t("custom.wind.status.tooltip")).listen();
        {
            const ctrl = this._windStatusCtrl;
            const text = document.createElement("div");
            text.className = "wind-status-text";
            text.style.cssText = "white-space:pre-line;line-height:1.3;font-size:11px;"
                + "padding:3px 0;user-select:text;-webkit-user-select:text;cursor:text;";
            ctrl.$input.style.display = "none";
            ctrl.$widget.appendChild(text);
            ctrl.updateDisplay = function () {
                const value = String(this.getValue() ?? "");
                if (value !== this._shownText) {
                    this._shownText = value;
                    text.textContent = value;
                }
                return this;
            };
            ctrl.updateDisplay();
        }

        // Wind in Knots: every wind speed on this panel in knots, not in the
        // speed unit of Units (decision D4, 2026-11-02).
        windFolder.add(wn, "windInKnots").name("Wind in Knots")
            .tooltip(t("custom.wind.windInKnots.tooltip")).listen()
            .onChange(() => wn.refreshWindSpeedRows());

        // tracksChanged listener — rebuilds both dropdowns in place
        // when the imported-track set changes. lil-gui's controller.options
        // destroys + creates a new controller, so name/listen/onChange and
        // any visibility (hidden in shared mode) must be re-applied.
        const refreshSourceCtrls = () => {
            const tracks = (TrackManager && typeof TrackManager.tracksWithWind === "function")
                ? TrackManager.tracksWithWind() : [];
            this._windSourceOptions = orderedSourceOptions(windSourceLabelsToKeysWithTracks(tracks));
            const validKeys = Object.values(this._windSourceOptions);
            const reattach = (ctrlField, prop, label, handler, tooltip) => {
                const old = this[ctrlField];
                if (!old) return;
                // If the previously-selected key is no longer valid (e.g.
                // its track was removed), fall back to the manual key.
                if (!validKeys.includes(wn[prop])) wn[prop] = "manual";
                // The tooltip lists the sources, so set it again from the
                // new options: a Track entry can come or go.
                this[ctrlField] = groupSourceOptions(old.options(this._windSourceOptions))
                    .name(label)
                    .tooltip(tooltip)
                    .listen()
                    .onChange(handler);
                // setValueQuietly: don't fire onChange. This refresh fires
                // when tracksChanged dispatches (e.g. mid-sitch-load when
                // imported tracks finish loading). A regular .setValue here
                // would invoke onTargetSourceChange → fetchWindForAltitude
                // → _fillFromManual against targetWind's *constructor*
                // defaults rather than its modDeserialize-restored values,
                // baking a stale wind grid into the field. Trackbacks via
                // _reconcileWindTrackSources in finishDeserialization push
                // through any actual source change once everything's
                // settled.
                this[ctrlField].setValueQuietly(wn[prop]);
            };
            reattach("_windSourceCtrl", "source",
                wn.sourceSeparate ? t("custom.wind.targetSourceLabel") : "Wind Source",
                onTargetSourceChange, targetSourceTooltip());
            reattach("_windSourceLocalCtrl", "sourceLocal",
                t("custom.wind.cameraSourceLabel"),
                onLocalSourceChange, localSourceTooltip());
            if (!wn.sourceSeparate && this._windSourceLocalCtrl) {
                this._windSourceLocalCtrl.hide();
            }
            // Reattach's setValue on the local controller fires
            // onLocalSourceChange, which early-returns in shared mode —
            // so localWind.trackSource doesn't get cleared when the
            // track behind the previous local selection is removed.
            // Force-sync here.
            applyLocalSource(wn.sourceLocal);
            // A saved sitch can name a profile track as its source before that
            // track has loaded, and the target wind then takes it as an ordinary
            // track source. Now that the track set has changed, put that right.
            if (altitudeProfileForSourceKey(wn.source) && NodeMan.exists("targetWind")) {
                NodeMan.get("targetWind").trackSource = null;
            }
        };
        // Setup runs once per sitch load; remove the previous binding
        // before re-registering so reloads don't accumulate listeners.
        if (this._tracksChangedListener) {
            EventManager.removeEventListener?.("tracksChanged", this._tracksChangedListener);
        }
        this._tracksChangedListener = refreshSourceCtrls;
        EventManager.addEventListener("tracksChanged", refreshSourceCtrls);

        // Save-restore reconciliation. modDeserialize writes wn.source /
        // wn.sourceLocal as plain field assignments — .listen() refreshes the
        // dropdown DISPLAY but does NOT fire the onChange handler that
        // normally pushes through to targetWind.trackSource / localWind.
        // trackSource. finishDeserialization invokes this hook AFTER both
        // SituationSetup (which creates the *Wind nodes) and modDeserialize
        // have run, so the restored source keys actually take effect.
        this._reconcileWindTrackSources = () => {
            const targetWind = NodeMan.exists("targetWind")
                ? NodeMan.get("targetWind") : null;
            const effectiveLocalKey = wn.sourceSeparate ? wn.sourceLocal : wn.source;
            if (targetWind) targetWind.trackSource = resolveTrackSource(wn.source);
            applyLocalSource(effectiveLocalKey);
        };

        // Display altitude in feet. Target/local winds use their own track
        // altitudes, independent of this.
        // .listen() so the slider tracks this._windNode.windAltFt when restored from save.
        // Two handlers:
        //  - onChange: live re-blend + streamline rebuild while dragging IF
        //    Nearby Wind Only is on AND the needed levels are already cached.
        //    Cuts perceived latency on altitude scrubbing to one frame.
        //  - onFinishChange: full fetch (handles uncached levels via network)
        //    when the user commits the value.
        // (wn alias for this._windNode is declared above, after node creation.)

        // Display altitude. The node keeps feet (wn.windAltFt, which saves and
        // the GFS level table use); the row shows the height unit of Units:
        // "Altitude (ft)", or "Altitude (m)" for Metric (until 2026-11-03 it
        // was always feet). The range is 0 to 60,000 ft, in steps of 10 ft or
        // 5 m. .listen() picks up modDeserialize-restored values and the Lock
        // Altitude steps without a sync step.
        const ALTITUDE_MAX_FT = 60000;
        const altitudeRow = {};
        Object.defineProperty(altitudeRow, "value", {
            get: () => wn.windAltFt * 0.3048 / wn.windHeightUnit().toM,
            set: (v) => { wn.windAltFt = v * wn.windHeightUnit().toM / 0.3048; },
        });
        const altitudeCtrl = windFolder.add(altitudeRow, "value", 0, ALTITUDE_MAX_FT, 10)
            .tooltip(t("custom.wind.altitude.tooltip")).listen().decimals(0);
        wn.onWindHeightUnitChanged = () => {
            if (!altitudeCtrl.domElement) return;   // destroyed with the sitch
            const unit = wn.windHeightUnit();
            const inFeet = unit.abbrev === "ft";
            altitudeCtrl.name(`Altitude (${unit.abbrev})`)
                .min(0)
                .max(Math.round(ALTITUDE_MAX_FT * 0.3048 / unit.toM))
                .step(inFeet ? 10 : 5)
                .updateDisplay();
        };
        wn.onWindHeightUnitChanged();
        altitudeCtrl
            .onChange(() => {
                // Lock-altitude wins: the wind node's update() will
                // overwrite windAltFt next frame from the locked track.
                // Skip the fetch we'd otherwise queue on slider input —
                // it'd just be immediately undone, wasting a network
                // round-trip on uncached GFS brackets.
                if (wn.lockAltitudeTo !== "none") return;
                if (!wn.nearbyOnly) return;
                // Allow live updates only when the source's hot path is
                // local (no network on the drag tick).
                const localSources = ["uwyo", "igra2", "manual-soundings", "manual"];
                const isLocal = localSources.includes(wn.source)
                    || !!altitudeProfileForSourceKey(wn.source)
                    || (wn.source === "gfs" && wn.hasGFSBracketCached(wn.windAltFt));
                if (!isLocal) return;
                wn.fetchWindForAltitude(wn.windAltFt);
            })
            .onFinishChange(async () => {
                if (wn.lockAltitudeTo !== "none") return;
                par.windStatus = "Loading...";
                await wn.fetchWindForAltitude(wn.windAltFt);
                par.windStatus = wn.statusText;
            });

        // Lock Altitude: drive windAltFt from the camera, target or traverse
        // track every frame. The options-as-object form keeps the GUI labels
        // capitalized while the node holds the lowercase internal value.
        windFolder.add(wn, "lockAltitudeTo",
            { None: "none", Camera: "camera", Target: "target", Traverse: "traverse" })
            .name("Lock Altitude to").tooltip(t("custom.wind.lockAltitude.tooltip")).listen();

        // Nearby Wind Only: clip streamline seeding to a radius around
        // the sitch origin. With this on, altitude scrubbing is near-
        // instant.
        windFolder.add(wn, "nearbyOnly").name("Nearby Wind Only")
            .tooltip(t("custom.wind.nearbyOnly.tooltip")).listen()
            .onChange(() => { wn.rebuildStreamlines(); setRenderOne(true); });

        windFolder.add(wn, "nearbyRadiusKm", 5, 500, 5)
            .name("Nearby Radius (km)").tooltip(t("custom.wind.nearbyRadius.tooltip")).listen()
            .onChange(() => {
                if (wn.nearbyOnly) {
                    wn.rebuildStreamlines();
                    setRenderOne(true);
                }
            });

        // Show Wind Lines checkbox. The par.windShow setter already flips
        // wn.linesVisible + wn.linesMesh.visible — onChange just kicks off
        // the data load when streamlines are turned on for the first time
        // (no windU yet). A previous failed load (windU still null) gets
        // retried automatically here instead of showing nothing forever.
        // Same retry path also covers the case where windU exists but the
        // last rebuildStreamlines produced empty geometry (e.g. it ran on
        // 0-knot stale wind values), so linesMesh is null — the setter
        // would otherwise no-op forever.
        windFolder.add(par, "windShow").name("Show Wind Lines")
            .tooltip(t("custom.wind.showLines.tooltip")).listen().onChange(async (v) => {
            if (v && (!wn.windU || !wn.linesMesh)) {
                await this._loadWindForCurrentSource();
                setRenderOne(true);
            }
        });

        // Show Wind Arrows: render a 200 px screen-space grid of wind arrows
        // in the main view, ray-cast onto the ellipsoid at the current wind
        // altitude. Independent of the streamline mesh — either or both can
        // be on.
        windFolder.add(wn, "showArrows").name("Show Wind Arrows")
            .tooltip(t("custom.wind.showArrows.tooltip")).listen()
            .onChange(async (v) => {
                if (v && !wn.windU) {
                    await this._loadWindForCurrentSource();
                }
                setRenderOne(true);
            });

        // The look of the wind lines, in a sub-folder: rows that are set once
        // and then left alone.
        const lineStyleFolder = windFolder.addFolder("Wind Line Style").close();
        lineStyleFolder.tooltip(t("custom.wind.lineStyle.tooltip"));
        lineStyleFolder.add(wn, "lineOpacity", 0, 1, 0.01).name("Opacity")
            .tooltip(t("custom.wind.opacity.tooltip"))
            .onChange(() => {
                wn.material.uniforms.uOpacity.value = wn.lineOpacity;
                setRenderOne(true);
            });

        lineStyleFolder.add(wn, "seedSpacing", 1.5, 10, 0.5).name("Spacing (\u00b0)")
            .tooltip(t("custom.wind.spacing.tooltip"))
            .onChange(() => { wn.rebuildStreamlines(); setRenderOne(true); });

        // Max Speed: the node keeps m/s (a shader uniform); the row shows the
        // Wind panel's speed unit, as every other wind speed here (it was m/s
        // until 2026-11-03).
        const MPS_PER_KNOT = 1852 / 3600;
        const MAX_SPEED_RANGE_MPS = [5, 80];
        const maxSpeedRow = {};
        Object.defineProperty(maxSpeedRow, "value", {
            get: () => wn.maxWindSpeed / MPS_PER_KNOT * wn.windSpeedUnit().fromKnots,
            set: (v) => { wn.maxWindSpeed = v / wn.windSpeedUnit().fromKnots * MPS_PER_KNOT; },
        });
        const maxSpeedCtrl = lineStyleFolder.add(maxSpeedRow, "value", 1, 200, 1)
            .tooltip(t("custom.wind.maxSpeed.tooltip"))
            .onChange(() => {
                wn.material.uniforms.uMaxSpeed.value = wn.maxWindSpeed;
                setRenderOne(true);
            });
        wn.onWindSpeedUnitChanged = () => {
            if (!maxSpeedCtrl.domElement) return;   // destroyed with the sitch
            const unit = wn.windSpeedUnit();
            const toUnit = unit.fromKnots / MPS_PER_KNOT;
            maxSpeedCtrl.name(`Max Speed (${unit.abbrev})`)
                .min(Math.round(MAX_SPEED_RANGE_MPS[0] * toUnit))
                .max(Math.round(MAX_SPEED_RANGE_MPS[1] * toUnit))
                .updateDisplay();
        };
        wn.onWindSpeedUnitChanged();

        // For sounding sources (uwyo/igra2): if the camera has moved
        // since soundings were originally loaded, the once-nearest stations
        // may no longer be a good IDW basis. Detect drift and swap in the
        // new nearest stations so refresh actually freshens what the user
        // sees, not just re-runs the IDW build over stale far-away data.
        //
        // Returns true if soundings were relocated. The single-flight guard
        // (_relocatingSoundings) keeps a double-clicked refresh from
        // disposing the same tracks twice and double-fetching from UWYO.
        this._maybeRelocateSoundings = async (source) => {
            if (source !== "uwyo" && source !== "igra2") return false;
            if (this._relocatingSoundings) return this._relocatingSoundings;

            this._relocatingSoundings = (async () => {
                // Camera position — same fallback chain as getNearbyWeatherBalloons
                // so the "current" position matches what the auto-load uses.
                let camLat, camLon;
                try {
                    const lookCamera = NodeMan.get("lookCamera").camera;
                    const lla = ECEFToLLAVD_radii(lookCamera.position);
                    camLat = lla.x;
                    camLon = lla.y;
                } catch {
                    return false;
                }

                // Loaded profiles for this source that have a station coord.
                // Profiles missing coords can't participate in the proximity
                // comparison, but we still want to nuke their tracks if
                // relocation runs (they're stale by the same logic).
                const loaded = [];
                NodeMan.iterate((id, node) => {
                    if (node?.constructor?.name === "CNodeAtmosphericProfile"
                        && node.source === source
                        && node.stationLat != null && node.stationLon != null) {
                        loaded.push(node);
                    }
                });
                if (loaded.length === 0) return false;

                const wantedN = Math.max(1, Math.min(par.balloonCount ?? 3, 10));

                // Sort all stations by current proximity. Filter to
                // currently-active stations using the sitch year (matches
                // the same year gate getNearbyWeatherBalloons applies —
                // keeps decommissioned stations out of the "nearest" pool).
                let stations;
                try {
                    stations = await loadStationList();
                } catch {
                    return false;
                }
                if (!Array.isArray(stations) || stations.length === 0) return false;
                let targetYear;
                try {
                    targetYear = GlobalDateTimeNode.frameToDate(0).getUTCFullYear();
                } catch {
                    targetYear = new Date().getUTCFullYear();
                }
                const sorted = stations
                    .filter(s => s.wmo && s.lastYear >= targetYear)
                    .map(s => ({...s, dist: haversineKm(camLat, camLon, s.lat, s.lon)}))
                    .sort((a, b) => a.dist - b.dist);
                if (sorted.length === 0) return false;

                const optimalMaxDist = sorted[Math.min(wantedN, sorted.length) - 1].dist;
                const loadedDists = loaded.map(p =>
                    haversineKm(camLat, camLon, p.stationLat, p.stationLon));
                const maxLoadedDist = Math.max(...loadedDists);

                // Reload triggers when:
                //   - Loaded count differs from the requested count (user
                //     changed balloonCount in either direction, or some
                //     loads previously failed), OR
                //   - The farthest loaded station is significantly farther
                //     than the farthest of the current N nearest. The 1.5× +
                //     50 km clause keeps small jitters from triggering reloads
                //     on slow-moving tracks; the 100 km absolute-difference
                //     clause catches sitch-origin changes that cross
                //     continents but happen to keep the same proportional ratio.
                const drifted = maxLoadedDist > optimalMaxDist * 1.5 + 50
                    || (maxLoadedDist - optimalMaxDist) > 100;
                if (loaded.length === wantedN && !drifted) return false;

                par.windStatus = `Soundings: relocating to ${wantedN} nearest…`;

                // TrackManager.disposeRemove cascades through CMetaTrack.dispose
                // which now cleans up the full sonde cluster (atmosphericProfile,
                // _windArrows, colorData_*, colorTrack_*) — no hand-cleanup
                // needed here.
                const profileSet = new Set(loaded);
                const trackIdsToRemove = [];
                TrackManager.iterate((trackID, trackOb) => {
                    if (trackOb?.atmosphericProfile
                        && profileSet.has(trackOb.atmosphericProfile)) {
                        trackIdsToRemove.push(trackID);
                    }
                });
                for (const trackID of trackIdsToRemove) {
                    TrackManager.disposeRemove(trackID);
                }

                try {
                    await getNearbyWeatherBalloons(wantedN, source);
                } catch (e) {
                    console.warn("Sounding relocation fetch failed:", e?.message ?? e);
                }
                return true;
            })().finally(() => {
                this._relocatingSoundings = null;
            });
            return this._relocatingSoundings;
        };

        const refresh = async () => {
            if (!this._windNode) return;
            // Drop every per-source cache the wind node owns so the next
            // fetch actually hits the network (or the IDW pipeline) again.
            //   GFS:        FileManager entries + _levelCache (via _evictAllWindGrids)
            //   open-meteo: the loaded columns
            //   uwyo/igra2: relocate to current N nearest if drifted; the
            //               IDW rebuild inside fetchWindForAltitude does the rest.
            this._windNode._evictAllWindGrids();
            this._windNode._clearOpenMeteoColumns();
            par.windStatus = "Loading...";
            await this._maybeRelocateSoundings(this._windNode.source);
            await this._windNode.fetchWindForAltitude(this._windNode.windAltFt);
            par.windStatus = this._windNode.statusText;
        };
        windFolder.add({refresh}, "refresh").name("Refresh Wind Data")
            .tooltip(t("custom.wind.refresh.tooltip"));

        // Fit local wind from a constant-airspeed camera assumption. Solves
        // for the single horizontal wind vector that minimizes airspeed
        // standard deviation across the track, then writes it into
        // localWind.from/knots with Override on, so the fit is the Camera Wind
        // and the Wind Source (and any independent Target Wind) stay as they are. (Until
        // 2026-11-03 this switched the source to Manual.)
        const fitLocalFromConstantCamera = () => {
            const localWind = NodeMan.exists("localWind") ? NodeMan.get("localWind") : null;
            if (!localWind) {
                par.windStatus = "Fit failed: Camera Wind is unavailable";
                return;
            }
            // Order: prefer the smoothed switch in the custom sitch (noise
            // suppression sharpens the fit), then the raw switch, then the
            // legacy single-purpose ids used by SitGimbal / SitAguadilla.
            let track = null;
            for (const id of ["cameraTrackSwitchSmooth", "cameraTrackSwitch", "jetTrack", "cameraTrack"]) {
                if (NodeMan.exists(id)) {
                    const cand = NodeMan.get(id);
                    if (cand && typeof cand.p === "function") {
                        track = cand;
                        break;
                    }
                }
            }
            if (!track) {
                par.windStatus = "Fit failed: no camera track";
                return;
            }

            par.windStatus = "Fitting wind…";
            const result = estimateWindFromConstantAirspeed(track);
            if (!result) {
                par.windStatus = "Fit failed: not enough samples";
                return;
            }

            // The fit is a value the user chose to apply: Override keeps it
            // under any source. Under Manual the sliders are the wind anyway.
            localWind.override = true;
            if (localWind.guiOverride) localWind.guiOverride.updateDisplay();

            localWind.from = Math.round(result.from);
            localWind.knots = Math.round(result.knots);
            if (localWind.guiFrom) localWind.guiFrom.updateDisplay();
            if (localWind.guiKnots) localWind.guiKnots.updateDisplay();
            localWind.recalculateCascade();

            // Rebuild the wind grid from the new manual values, matching the
            // behavior of CNodeWind's onManualWindEdit closure.
            if (NodeMan.exists("windField")) {
                const wf = NodeMan.get("windField");
                if (wf.source === "manual" && wf.windU) {
                    wf.fetchWindForAltitude(wf.windAltFt);
                }
            }

            const unit = this._windNode?.windSpeedUnit?.() ?? {abbrev: "kt", fromKnots: 1};
            par.windStatus = `Camera wind: ${localWind.from}° / ${windSpeedText(localWind.knots, unit)}`
                + ` (σ=${(result.finalCostKnots * unit.fromKnots).toFixed(1)} ${unit.abbrev})`;
        };
        const estimateWind = windFolder.add({fitLocalFromConstantCamera}, "fitLocalFromConstantCamera")
            .name(t("custom.wind.estimateLabel"));

        this.refreshWindCameraLabels = () => {
            cameraReadout.name(wn.cameraReadoutLabel());
            estimateWind.tooltip(t("custom.wind.localFromConstantCamera.tooltip")
                + (NodeMan.exists("lookCamera2") ? "\n" + t("custom.wind.primaryCamera") : ""));
        };
        this.refreshWindCameraLabels();

        // ── Sounding-loader controls (used by UWYO/IGRA2 sources) ──
        // `balloonCount` drives how many nearby soundings auto-load. Manual
        // Soundings ignores this; GFS/open-meteo/Manual don't use soundings.
        windFolder.add(par, "balloonCount", 1, 10, 1).name("Sounding Count")
            .tooltip(t("custom.balloons.count.tooltip"));
        windFolder.add(this, "_importSounding").name(t("custom.balloons.importSounding.label"))
            .tooltip(t("custom.balloons.importSounding.tooltip"));

        // "Link Target Wind to Camera" is the lockWind GUIFlag from the sitch
        // data, made by SituationSetup before this runs. A saved sitch keeps
        // its own copy of that definition (GUIFlag is not merged by
        // updateNewCustomFields), so a tooltip added in SitCustom.js would
        // not reach older saves. Set it on the live control instead.
        NodeMan.get("lockWind", false)?.guiEntry?.tooltip(t("custom.wind.lockWind.tooltip"));
        // ── end Wind ────────────────────────────────────────────────

        // ── SA Page — checkbox under Show/Hide > Views ─────────
        // If showSAPage was saved, create the SA page now (after tracks are loaded)
        if (Sit.showSAPage && !NodeMan.exists("SAPage")) {
            this._createSAPage();
        }
        // Backing field + reactive getter so the checkbox reflects the live SAPage
        // visibility even when the SAPage is created later (e.g. by handleGimbalSetup
        // which runs after CustomManager.setup).
        //
        // The setter MUST also push to the live view's visibility.  lil-gui's
        // setValue() writes the property, then fires onChange with getValue().
        // If the setter only updates the backing field, the getter still
        // returns the stale sa.visible, so onChange receives the old value
        // and every toggle is a no-op.
        this.__showSAPage = NodeMan.exists("SAPage");
        Object.defineProperty(this, "_showSAPage", {
            configurable: true,
            get: () => {
                const sa = ViewMan.get("SAPage", false);
                if (sa) return !!sa.visible;
                return this.__showSAPage;
            },
            set: (v) => {
                this.__showSAPage = v;
                const sa = ViewMan.get("SAPage", false);
                if (sa) sa.setVisible(v);
            },
        });
        guiShowHideViews.add(this, "_showSAPage").name("SA Page")
            .tooltip("Show or hide the SA (situational awareness) page, a simulated jet cockpit display.\n" +
                "It shows the loaded tracks as symbols around the camera track, seen from above.")
            .onChange((value) => {
            if (value && !NodeMan.exists("SAPage")) {
                this._createSAPage();
                const sa = ViewMan.get("SAPage", false);
                if (sa) sa.setVisible(true);
            }
            Sit.showSAPage = value; // persist for serialization
            setRenderOne(true);
        }).listen();
        // ── end SA Page ─────────────────────────────────────────

        // ── ATFLIR Pod — requires reload ────────────────────────
        if (!Sit.showATFLIR && !Sit.jetStuff) {
            this._addATFLIR = () => {
                Sit.showATFLIR = true;
                Sit.jetStuff = true;
                if (!Sit.files) Sit.files = {};
                if (!Sit.files.ATFLIRModel) Sit.files.ATFLIRModel = 'models/ATFLIR.glb';
                if (!Sit.files.FA18Model)   Sit.files.FA18Model   = 'models/FA-18F.glb';
                if (!Sit.lookCamera) Sit.lookCamera = {fov: 0.35};
                if (!Sit.lookView) Sit.lookView = {
                    left: 0.6656, top: 1 - 0.3333, width: -1, height: 0.333,
                    draggable: true, resizable: true, freeAspect: false, noOrbitControls: true,
                };
                this.serialize("Custom", getDateTimeFilename()).then(() => {
                    window.location.reload();
                });
            };
            guiMenus.gimbalAnalysis.add(this, "_addATFLIR").name("Add ATFLIR Pod (reload)")
                .tooltip("Add the ATFLIR pod and the F/A-18 jet models to this sitch.\n" +
                    "This saves the sitch to the server, then reloads the page.");
        }
        // ── end ATFLIR Pod ──────────────────────────────────────

        // The Gimbal Analysis menu now lives under Physics → Scenarios →
        // Gimbal Analysis and is populated lazily by the ScenarioManager
        // (populateGimbalAnalysisMenu below) when Scenarios is first opened.

        guiMenus.help.add({showInteractionHelp}, "showInteractionHelp").name("Mouse, touch and pen controls")
            .tooltip("Open a window that lists what each mouse, touch and pen gesture does, in the 3D views, the video and each editing tool.");

        toggler('k', guiMenus.help.add(par, 'showKeyboardShortcuts').listen().name(t("custom.showHide.keyboardShortcuts.label")).onChange(value => {
            if (value) {
                infoDiv.style.display = 'block';
            } else {
                infoDiv.style.display = 'none';
            }
        }).tooltip(t("custom.showHide.keyboardShortcuts.tooltip"))
        )

        toggler('e', guiMenus.contents.add(this, "toggleExtendToGround")
            .name(t("custom.showHide.toggleExtendToGround.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.toggleExtendToGround.tooltip"))
        )

        // The same idea as a switch rather than a nudge, so it can be a header-bar button: on
        // extends every track, off restores the mixture it found (CustomSupport, above). Shared
        // rather than per-view — there is one flag per track, and both 3D views draw it — so one
        // control stands behind the row in each view's header menu and the icon on each bar.
        allowAnimationProperties(this, "allTracksExtendToGround", "showTracks", "showTracksLook");
        allowAnimationProperties(Globals, "showLabelsMain", "showLabelsLook", "showFeaturesMain", "showFeaturesLook",
            "showLatLonGridMain", "showLatLonGridLook", "showTimeDisplay", "showTimeDisplayMain", "showCompassElevation",
            "limitTracksInOut", "showMeasurements", "showMeasurementsLook", "showVBMeasureMain", "showVBMeasureLook",
            "showVBCircleMain", "showVBCircleLook", "objectScale", "objectScaleMain");
        guiMenus.contents.add(this, "allTracksExtendToGround")
            .name(t("custom.showHide.allTracksExtendToGround.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.allTracksExtendToGround.tooltip"))
            .listen()
            .shareAs(sharedMenuKey("extendToGround"));

        // The Show Tracks gates, one PER VIEW: each is mirrored onto its own view's header bar,
        // so the button on the main view hides tracks in the main view only, and the one on the
        // look view in the look view only. The main view's button also offers Show Every Track
        // on a double click — see ICON_OVERRIDES in src/ViewUIBarMenus.js. The look one reads on
        // only while the look view draws a track (CCustomManager.showTracksLook).
        //
        // Created Look first; the second controller joins it in the shared M/L row.
        if (Globals.showTracksLook === undefined) Globals.showTracksLook = true;
        guiMenus.contents.add(this, "showTracksLook")
            .name(t("custom.showHide.showTracksLook.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.showTracksLook.tooltip"))
            .listen()
            .shareAs(viewMenuKey("lookView", "showTracks"))
            .asViewCheckbox("lookView", t("viewMenus.showTracks"));

        // The i18n key keeps its old name (the property was showAllTracks) so the nine
        // translations of the label stay attached to it.
        if (Globals.showTracks === undefined) Globals.showTracks = true;
        guiMenus.contents.add(this, "showTracks")
            .name(t("custom.showHide.showAllTracks.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.showAllTracks.tooltip"))
            .listen()
            .shareAs(viewMenuKey("mainView", "showTracks"))
            .asViewCheckbox("mainView", t("viewMenus.showTracks"));

        // The two blunter things: Show Every Track, which the main view's button reaches for on a
        // double click (a real row, because a gesture that exists only on a button is one nobody
        // can find), and Match Look View to Show Tracks, which is a menu row only.
        guiMenus.contents.add(this, "showEveryTrack")
            .name(t("custom.showHide.showEveryTrack.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.showEveryTrack.tooltip"))
            .shareAs(sharedMenuKey("showEveryTrack"));

        guiMenus.contents.add(this, "syncTracksInLook")
            .name(t("custom.showHide.syncTracksInLook.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.syncTracksInLook.tooltip"));

        guiMenus.contents.add(this, "clearAllExtendToGround")
            .name(t("custom.showHide.clearAllExtendToGround.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.clearAllExtendToGround.tooltip"))
            .shareAs(sharedMenuKey("clearExtendToGround"));

        // The satellite tracks have no track GUI, so give each its own "Show in look view" row.
        // Added before a save is applied, so the saved value restores into it.
        for (const display of this.satelliteDisplayTracks()) display.addLookViewToggle();
        this.refreshLookViewTracks();

        // Per-frame tracks are drawn over In..Out only, and the raw data tracks are hidden.
        // Saved with the sitch, and reset for each new sitch (index.js).
        if (Globals.limitTracksInOut === undefined)
            Globals.limitTracksInOut = false;
        guiMenus.showhide.add(Globals, "limitTracksInOut").name(t("custom.showHide.limitTracksInOut.label"))
            .tooltip(t("custom.showHide.limitTracksInOut.tooltip"))
            .onChange(() => this.applyTrackLimit())
            .listen();

        // Every path that changes In/Out dispatches abFrameChanged (see MakeTraverseNodesMenu.js).
        EventManager.addEventListener("abFrameChanged", () => {
            if (Globals.limitTracksInOut) this.applyTrackLimit();
        });

        if (GlobalScene.showCompassElevation === undefined) {
            Globals.showCompassElevation = false;
            guiMenus.showhide.add(Globals, "showCompassElevation").name(t("custom.showHide.showCompassElevation.label"))
                .tooltip(t("custom.showHide.showCompassElevation.tooltip"))
                .onChange(() => {
                    // iterate over all nodes, find any CNodeCompassUI, and force update their text by changing lastHeading to null
                    NodeMan.iterate((id, node) => {
                        if (node.constructor.name === "CNodeCompassUI") {
                            node.lastHeading = null;
                        }
                    })

                })
                .listen();
        }

        guiMenus.contents.add(this, "filterTracks")
            .name(t("custom.showHide.filterTracks.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.filterTracks.tooltip"))

        guiMenus.contents.add(this, "addTrackFromCameraLOS")
            .name(t("custom.showHide.addTrackFromCameraLOS.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.addTrackFromCameraLOS.tooltip"))

        guiMenus.contents.add({removeAllTracks: () => this.removeAllTracks(true)}, "removeAllTracks")
            .name(t("custom.showHide.removeAllTracks.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.removeAllTracks.tooltip"))

        // Fetch an aircraft's recent ADS-B trace from adsb.lol by ICAO hex
        // and add it as a track (see src/ADSBTraceFetch.js).
        this._importADSBTrace = async () => {
            await importADSBTraceDialog();
        };
        guiMenus.contents.add(this, "_importADSBTrace")
            .name(t("custom.showHide.importADSBTrace.label"))
            .moveToFirst()
            .tooltip(t("custom.showHide.importADSBTrace.tooltip"))

        // ── Live ADS-B traffic ──────────────────────────────────────────
        // Every aircraft adsb.lol currently sees around the sitch origin, as one
        // lightweight instanced layer (src/traffic/CNodeADSBLiveTraffic.js).
        //
        // The implementation is loaded on FIRST ENABLE and never before: the
        // layer, its geometry and the feed client are their own webpack chunk,
        // so a user who never switches it on never downloads it. The file lives
        // outside src/nodes/ precisely so that split is possible — RegisterNodes'
        // require.context would otherwise pull it into the main bundle.
        this.liveTraffic = false;
        this._liveTrafficNode = null;
        this.liveTrafficRadiusNM = 50;
        this.liveTrafficStatus = "off";

        this._setLiveTraffic = async (on) => {
            if (!on) {
                this._liveTrafficNode?.stop();
                this.liveTrafficStatus = "off";
                return;
            }
            // No PHP server means no proxy, and api.adsb.lol cannot be read from
            // a browser directly, so say so rather than polling into a wall.
            if (isServerless) {
                showError("Live ADS-B traffic needs the Sitrec server, so it is not available in this build.");
                this.liveTraffic = false;
                return;
            }

            // The feed is the present, so the scene has to be the present too:
            // with the clock left in 2004 the sun, the sky and the shadows would
            // all disagree with the traffic drawn under them. liveMode keeps the
            // clock tracking real time rather than freezing at the moment the
            // layer was switched on, and pauses playback — scrubbing the
            // playhead has no meaning for a live overlay.
            GlobalDateTimeNode.liveMode = true;
            GlobalDateTimeNode.resetNowTimeToCurrent();
            par.paused = true;

            try {
                const {CNodeADSBLiveTraffic} = await import(
                    /* webpackChunkName: "adsb-live" */ "./traffic/CNodeADSBLiveTraffic");
                if (!this.liveTraffic) return;   // switched off during the import

                if (!this._liveTrafficNode) {
                    this._liveTrafficNode = new CNodeADSBLiveTraffic({
                        id: "ADSBLiveTraffic",
                        radiusNM: this.liveTrafficRadiusNM,
                    });
                }
                this._liveTrafficNode.radiusNM = this.liveTrafficRadiusNM;
                this._liveTrafficNode.start();
            } catch (e) {
                showError("Could not start live ADS-B traffic: " + (e?.message || e));
                this.liveTraffic = false;
            }
        };

        // Civil ADS-B belongs WITH the other live feeds, not beside them. It is
        // the same kind of thing — a live overlay with an on/off switch and a
        // count — and having it outside the folder while military aircraft sat
        // inside made the grouping look arbitrary.
        //
        // moveToFirst: a folder added here otherwise lands below the per-track
        // folders (cameraDisplayTrack, the satellite tracks, the traverse), each
        // of which expands to a dozen controls — several screens of scrolling
        // before the user ever sees any of this exists.
        //
        // close: first, but not unfolded. These are optional overlays that each
        // open a network connection, so the folder is a heading the user opens
        // deliberately rather than a wall of switches every Contents visit
        // starts with. A saved sitch that had it open still restores open.
        const feedsFolder = guiMenus.contents.addFolder(t("custom.showHide.liveFeeds.label"))
            .tooltip(t("custom.showHide.liveFeeds.tooltip"))
            .moveToFirst()
            .close();

        feedsFolder.add(this, "liveTraffic")
            .name(t("custom.showHide.liveTraffic.label"))
            .tooltip(t("custom.showHide.liveTraffic.tooltip"))
            .onChange(v => this._setLiveTraffic(v));

        feedsFolder.add(this, "liveTrafficRadiusNM", 5, 250, 5)
            .name(t("custom.showHide.liveTrafficRadius.label"))
            .tooltip(t("custom.showHide.liveTrafficRadius.tooltip"))
            .onChange(v => {
                // Takes effect on the next poll rather than forcing one: the
                // slider fires continuously while dragged, and a fetch per step
                // would spend the whole rate limit crossing the range once.
                if (this._liveTrafficNode) this._liveTrafficNode.radiusNM = v;
            });

        // A readout, not decoration: "on" and "no aircraft in range" and
        // "error: ..." are three very different states that otherwise look
        // identical, because all three draw an empty sky.
        this._liveTrafficStatusControl = feedsFolder
            .add(this, "liveTrafficStatus")
            .name(t("custom.showHide.liveTrafficStatus.label"))
            .tooltip(t("custom.showHide.liveTrafficStatus.tooltip"))
            .listen()
            .disable();
        setInterval(() => {
            this.liveTrafficStatus = this._liveTrafficNode
                ? this._liveTrafficNode.status() : "off";
        }, 1000);

        // ── The other live feeds ────────────────────────────────────────
        // Military aircraft, marine AIS, webcams, weather balloons, rocket
        // launches, earthquakes. Each is a row in LiveFeedRegistry and shares one
        // proxy and one marker layer, so the menu below is a loop rather than six
        // hand-written blocks.
        //
        // LIVE_FEEDS is imported statically while the LAYER is lazy: the registry
        // is a few hundred lines of table and parsers, but the layer pulls in
        // three.js geometry and instancing. Splitting the table out too would buy
        // nothing measurable and would risk the menu and the registry drifting
        // apart, which is the failure this table exists to prevent.
        this._liveFeedNodes = {};

        for (const feed of LIVE_FEEDS) {
            const flagKey = `liveFeed_${feed.id}`;
            const statusKey = `liveFeedStatus_${feed.id}`;
            this[flagKey] = false;
            this[statusKey] = "off";

            const setFeed = async (on) => {
                if (!on) {
                    this._liveFeedNodes[feed.id]?.stop();
                    this[statusKey] = "off";
                    return;
                }
                // Only the KEYLESS feeds need the server: those go through the
                // proxy, which is PHP. A keyed feed talks to its provider
                // directly from the browser (its key must never reach Sitrec's
                // server), so it works in serverless and desktop builds too.
                if (isServerless && !feed.keyProvider) {
                    showError(`The ${feed.label} feed needs the Sitrec server, so it is not available in this build.`);
                    this[flagKey] = false;
                    return;
                }
                try {
                    const {CNodeLiveFeedLayer} = await import(
                        /* webpackChunkName: "livefeeds" */ "./livefeeds/CNodeLiveFeedLayer");
                    if (!this[flagKey]) return;   // switched off during the import
                    if (!this._liveFeedNodes[feed.id]) {
                        this._liveFeedNodes[feed.id] = new CNodeLiveFeedLayer({
                            id: `LiveFeed_${feed.id}`,
                            feed,
                        });
                    }
                    this._liveFeedNodes[feed.id].start();
                } catch (e) {
                    showError(`Could not start the ${feed.label} feed: ` + (e?.message || e));
                    this[flagKey] = false;
                }
            };

            feedsFolder.add(this, flagKey)
                .name(feed.label)
                // Coverage is in the tooltip because several of these are regional
                // — a user in California switching on "Marine Traffic" and seeing
                // an empty sea needs to know it is Baltic-only, not broken.
                .tooltip(`${feed.tooltip}\nCoverage: ${feed.coverage}`)
                .onChange(v => setFeed(v));

            feedsFolder.add(this, statusKey)
                .name(`  ↳ ${feed.label}`)
                .tooltip(t("custom.showHide.liveFeedStatus.tooltip", {name: feed.label}))
                .listen()
                .disable();
        }

        setInterval(() => {
            for (const feed of LIVE_FEEDS) {
                const node = this._liveFeedNodes[feed.id];
                this[`liveFeedStatus_${feed.id}`] = node ? node.status() : "off";
            }
        }, 1000);

        // ── Sensor-look effects: Thermal + NightVision ──────────────────
        // Created HERE, never in SitCustom.js: SitCustom is a serialized
        // sitch definition, so nodes added there are frozen out of old saves
        // (whose embedded effects block predates them). setup() runs on
        // every custom load — fresh and saved — so these exist everywhere
        // with no migration. Their GUI lives in the permanent
        // Effects > Thermal/NV folder (registered in index.js).
        // Gated to the CUSTOM sitch: setup() also runs for legacy sitches
        // (agua, gimbal, ...) and must not graft new effects onto their
        // hand-tuned chains.
        if (Sit.isCustom && NodeMan.exists("lookView")) {
            const lookView = NodeMan.get("lookView");
            if (!NodeMan.exists("thermalReadoutView")) {
                new CNodeViewThermalReadout({
                    id: "thermalReadoutView",
                    visible: false,
                    left: 0.50,
                    top: 0.70,
                    width: 0.48,
                    height: 0.25,
                    draggable: true,
                    resizable: true,
                    freeAspect: true,
                });
            }
            setupThermalMenu(lookView, guiMenus.effects, NodeMan.get("thermalReadoutView"));
            if (Array.isArray(lookView.effectPasses)) {

                // The legacy FLIRShader flag joins the same folder. Its def
                // lives in the sitch — possibly an old save — so it cannot
                // carry enabledGUI itself; relocate the toggle instead.
                if (NodeMan.exists("Custom_FLIRShader")) {
                    NodeMan.get("Custom_FLIRShader").setEnabledGUI("thermalNV");
                }

                // One slider node per effect parameter; returns the node id
                // for the effect's inputs map. Guarded for interim saves that
                // embedded these nodes in their definition.
                const sensorSlider = (desc, value, start, end, step, tip) => {
                    if (!NodeMan.exists(desc)) {
                        new CNodeGUIValue({id: desc, value, start, end, step, desc, gui: "thermalNV", tip});
                    }
                    return desc;
                };

                // Insert an effect into the lookView chain right AFTER the
                // named anchor pass — the render loop iterates effectPasses
                // in array order, so position IS chain order, and the sensor
                // stage sits after FLIRShader, before Invert/Levels/JPEG.
                const insertSensorEffect = (effectName, id, anchorName, inputs) => {
                    if (NodeMan.exists(id)) {
                        // Interim save already embedded it — so the node was built
                        // from THAT save's input list and predates any parameter
                        // added since. The sliders above are created either way, so
                        // without this they would show in the GUI driving nothing.
                        const existing = NodeMan.get(id);
                        for (const [key, source] of Object.entries(inputs)) {
                            if (existing.in[key] === undefined) {
                                existing.addInput(key, source);
                            }
                        }
                        return;
                    }
                    const node = new CNodeEffect({
                        id, effectName, enabled: false, enabledGUI: "thermalNV", inputs,
                    });
                    const passes = lookView.effectPasses;
                    const at = passes.findIndex(e => e.effectName === anchorName);
                    passes.splice((at < 0 ? passes.length - 1 : at) + 1, 0, node);
                };

                insertSensorEffect("Thermal", "Custom_Thermal", "FLIRShader", {
                    intensity: sensorSlider("Thermal Intensity", 1.0, 0.0, 1.0, 0.01,
                        "Crossfade between the unstyled image and the thermal look"),
                    sensitivity: sensorSlider("Thermal Sensitivity", 0.75, 0.0, 1.0, 0.01,
                        "Width of the brightness range, centered on mid-gray, that fills the thermal scale. Lower values give more contrast; 1 uses the full range.\nThis look is made from image brightness, not from a temperature model."),
                    bloom: sensorSlider("Thermal Bloom", 0.65, 0.0, 1.0, 0.01,
                        "Hot-spot bloom/bleed around bright (hot) areas"),
                    mode: sensorSlider("Thermal Black Hot", 0, 0, 1, 1,
                        "0 = white hot, 1 = black hot"),
                    palette: sensorSlider("Thermal Ironbow", 0.0, 0.0, 1.0, 0.01,
                        "Blend from monochrome to the Ironbow color palette"),
                    pixelation: sensorSlider("Thermal Pixelation", 1.5, 1.0, 6.0, 0.1,
                        "Simulated sensor resolution (grid size in pixels)"),
                    vignette: sensorSlider("Thermal Vignette", 0.0, 0.0, 1.0, 0.01,
                        "Circular lens mask (0 = full frame sensor)"),
                });

                insertSensorEffect("NightVision", "Custom_NightVision", "Thermal", {
                    intensity: sensorSlider("NVG Intensity", 1.0, 0.0, 1.0, 0.01,
                        "Crossfade between the unstyled image and the NVG (night-vision goggles) look"),
                    gain: sensorSlider("NVG Gain", 0.55, 0.0, 1.0, 0.01,
                        "Intensifier gain. Higher values make the image brighter, with more grain noise and more bloom."),
                    bloom: sensorSlider("NVG Bloom", 0.30, 0.0, 1.0, 0.01,
                        "Halo intensity around bright sources"),
                    pixelation: sensorSlider("NVG Pixelation", 2.5, 1.0, 6.0, 0.1,
                        "Simulated intensifier resolution (grid size in pixels)"),
                    distortion: sensorSlider("NVG Distortion", 0.5, 0.0, 1.0, 0.01,
                        "Barrel distortion of the NVG lens"),
                    vignette: sensorSlider("NVG Tube Mask", 1.0, 0.0, 1.0, 0.01,
                        "Circular tube mask (0 = full frame)"),
                    // Not a shader uniform: satellites are scene geometry, drawn
                    // long before this post-process pass. CNodeEffect.updateUniforms
                    // ignores an input with no matching uniform, so the slider rides
                    // along here purely so it lives and serializes with the effect —
                    // CNodeDisplayNightSky.updateSatelliteScales reads it.
                    satBoost: sensorSlider("NVG Sat Boost", 4, 1, 50, 0.1,
                        "Multiplier on satellite brightness while NVG is on (an intensifier shows satellites the eye cannot)"),
                });

                // The camera owns the PSF controls. New color pipelines run glare
                // with the optical passes before sensor clipping; saved scenes can
                // retain this historical insertion order. Skips without a PSF.
                insertSensorEffect("DiffractionGlare", "Custom_DiffractionGlare", "NightVision", {});
            }
        }


        // guiMenus.physics.add(this, "calculateBestPairs").name("Calculate Best Pairs");


        guiMenus.objects.add(this, "removeAllBuildings")
            .name(t("custom.objects.removeAllBuildings.label"))
            .tooltip(t("custom.objects.removeAllBuildings.tooltip"))

        if (Globals.objectScale === undefined)
            Globals.objectScale = 1.0;
        guiMenus.objects.add(Globals, "objectScale", 1, 50, 0.01)
            .name(t("custom.objects.globalScale.label"))
            .tooltip(t("custom.objects.globalScale.tooltip"))
            .listen()
            .onChange((value) => {
                // iterate over all node, any CNode3DObject, and set the scale to this.objectScale
                NodeMan.iterate((id, node) => {
                    if (node instanceof CNode3DObject) {
                        node.recalculate();
                    }
                });
            });

        // The same idea, but only for the main view — which is the view you are usually zoomed
        // out in, looking for a 3-metre object somewhere over a county. Multiplies ON TOP of
        // Global Scale, so the look view keeps showing the object at the size the camera would
        // actually see. Applied per render pass rather than baked into the object (see
        // CNode3DObject.preRender), because both views draw the same scene.
        if (Globals.objectScaleMain === undefined)
            Globals.objectScaleMain = 1.0;
        guiMenus.objects.add(Globals, "objectScaleMain", 1, 50, 0.01)
            .name(t("custom.objects.mainViewScale.label"))
            .tooltip(t("custom.objects.mainViewScale.tooltip"))
            .listen()
            .onChange(() => setRenderOne(true))
            .shareAs(viewMenuKey("mainView", "mainViewScale"));

        // configParmas.extraHelpFunctions has and object keyed on function name
        // The secure build offers none of them: they open external sites with the viewed
        // position and time in the address (see docs/dev/Secure-Build.md).
        if (configParams?.extraHelpFunctions && !isSecureBuild) {
            // iterate over k, value of configParmas.extraHelpFunctions
            for (const funcName in configParams.extraHelpFunctions) {
                const funcVars = configParams.extraHelpFunctions[funcName];
                // create a new function in CCustomManager with the function name
                this[funcName] = () => {
                    funcVars[0]();
                }

                guiMenus["help"].add(this, funcName)
                    .name(t("helpFunctions." + funcName + ".label", {defaultValue: funcVars[1]}))
                    .listen()
                    .tooltip(t("helpFunctions." + funcName + ".tooltip", {defaultValue: funcVars[2]}));
            }
        }

        // Add GUI mirroring functionality to help menu
        // guiMenus.help.add(this, "showMirrorMenuDemo").name("Mirror Menu Demo").tooltip("Demonstrates how to mirror any GUI menu to create a standalone floating menu");

        if (isAdmin()) {
            const adminFolder = guiMenus.help.addFolder("Admin")
                .tooltip(t("custom.admin.folder.tooltip"));
            adminFolder.add(this, "openAdminDashboard").name(t("custom.admin.dashboard.label")).tooltip(t("custom.admin.dashboard.tooltip"));
            adminFolder.add(this, "validateAllSitches").name(t("custom.admin.validateAllSitches.label")).tooltip(t("custom.admin.validateAllSitches.tooltip"));
            adminFolder.add(Globals, "testUserID", 0, 99999999, 1).noSlider().name(t("custom.admin.testUserID.label")).tooltip(t("custom.admin.testUserID.tooltip"))
                .onFinishChange(() => { FileManager.refreshUserSaves(); });
            if (getEnvBool("SAVE_TO_S3", process.env.SAVE_TO_S3)) {
                adminFolder.add(this, "addMissingScreenshots").name(t("custom.admin.addMissingScreenshots.label")).tooltip(t("custom.admin.addMissingScreenshots.tooltip"));
            }
            this._featureButton = adminFolder.add(this, "toggleFeatureSitch").name(t("custom.admin.feature.label"))
                .tooltip(t("custom.admin.feature.tooltip"));
            const browser = FileManager.sitchBrowser;
            // Only fetch featured state when a saved sitch is already loaded.
            // Browser-first startup will load featured data when the browser opens.
            if (browser && Sit.sitchName && !browser.pendingOpen) {
                browser._reloadFeaturedFromServer().then(() => this.updateFeatureButton());
            } else {
                this.updateFeatureButton();
            }
        }

        // TODO - Multiple events passed to EventManager.addEventListener

        const syncTrackingOverlayLOSSourceOption = () => {
            if (!Sit.isCustom || !NodeMan.exists("JetLOS") || !NodeMan.exists("trackingOverlay")) {
                return;
            }

            const jetLOS = NodeMan.get("JetLOS");
            const trackingOverlay = NodeMan.get("trackingOverlay");
            const optionName = "Camera + Object Track";
            const shouldExposeOption = trackingOverlay.hasVideoGeometry?.() ?? false;
            const hasOption = jetLOS.inputs[optionName] !== undefined;

            // Hide the object-track LOS mode until the tracking overlay has a real video pixel space.
            if (shouldExposeOption && !hasOption) {
                jetLOS.addOption(optionName, trackingOverlay);
                jetLOS.controller?.updateDisplay();
            } else if (!shouldExposeOption && hasOption) {
                jetLOS.removeOption(optionName);
                jetLOS.controller?.updateDisplay();
            }
        };

        syncTrackingOverlayLOSSourceOption();

        // Listen for events that mean we've changed the camera track
        // and hence established a sitch we don't want subsequent tracks to mess up.
        // changing camera to a fixed camera, which might be something the user does even beforer
        // they add any tracks
        EventManager.addEventListener("Switch.onChange.cameraTrackSwitch", (choice) => {
            noteCameraPositionChange(NodeMan.get("fixedCameraPosition", false), true);
            console.log("EVENT Camera track switch changed to " + choice)
            noteTemplateLocationChange(Sit);
            setSitchEstablished(true)
        });

        // Changing the LOS traversal method would indicate a sitch has been established
        // this might be done after the first track
        EventManager.addEventListener("Switch.onChange.LOSTraverseSelectTrack", (choice) => {
            console.log("EVENT Camera track switch changed to " + choice)
            setSitchEstablished(true)
        });

        // Changing the CameraLOSController method would indicate a sitch has been established
        // this might be done after the first track
        // I'm not doing this, as the LOS controller is changed programatically by loading the first track
        // coudl possibly patch around it, but I'm not sure if it's needed.
        // EventManager.addEventListener("Switch.onChange.CameraLOSController", (choice) => {
        //     setSitchEstablished(true)
        // });

        EventManager.addEventListener("GUIValue.onChange.Camera [C] Lat", (value) => {
            setSitchEstablished(true)
        });

        EventManager.addEventListener("GUIValue.onChange.Camera [C] Lon", (value) => {
            setSitchEstablished(true)
        });

        EventManager.addEventListener("PositionLLA.onChange", (data) => {
            const position = NodeMan.get(data.id, false);
            if (data.id === "fixedCameraPosition") {
                noteCameraPositionChange(position);
                noteTemplateLocationChange(Sit);
                setSitchEstablished(true);
            } else if (!position?.cameraIndex) return;

            // Placing a camera by hand leaves its imported track, but moving
            // the origin of a flight or an orbit keeps that mode active.
            const source = cameraNode("cameraTrackSwitch", position?.cameraIndex);
            if (source && !["fixedCamera", "flightSimCamera", "orbitCamera"].includes(source.choice)) {
                source.selectOption("fixedCamera");
            }
        });

        EventManager.addEventListener("videoTimelineReady", autoAnalyzeStarImage);

        EventManager.addEventListener("videoLoaded", (data) => {
            let width, height;

            if (!Sit.isCustom) {
                console.warn("videoLoaded event received for non-custom sitch: " + Sit.name);
                return;
            }

            syncTrackingOverlayLOSSourceOption();

            if (data.width !== undefined && data.height !== undefined) {
                // this is a video loaded from a file, so we can use the width and height directly
                width = data.width;
                height = data.height;
            } else if (data.videoData && data.videoData.config) {
                // this is a video loaded from a CVideoMp4Data, so we can use the config
                // codedWidth and codedHeight are the original video dimensions
                width = data.videoData.config.codedWidth;
                height = data.videoData.config.codedHeight;
            }

            if (NodeMan.exists("video")) {
                const videoView = NodeMan.get("video");
                // if it's NOT visible, then we can decide what preset to use
                // if it IS visible, then we assume the user has set it up how they want
                if (!videoView.visible) {
                    // decide what preset is needed
                    if (width === undefined || width > height) {
                        this.currentViewPreset = "Default"; // wide video
                    } else {
                        this.currentViewPreset = "ThreeWide"; // tall video
                    }
                    this.updateViewFromPreset();
                }
            }

            if (Sit.metadata && !Globals.sitchEstablished) {
                const meta = Sit.metadata;
                if (meta.latitude !== null && meta.longitude !== null) {
                    const camera = NodeMan.get("fixedCameraPosition");
                    // The file's altitude is above sea level. Android writes none, and a writer
                    // with no height (ffmpeg's 'loci') puts a bare 0, so then stand the camera on
                    // the ground — the same rule as a dropped photo.
                    if (meta.altitude) {
                        // A recorded altitude is absolute, so, as for a photo, do not let the
                        // look camera's clamp lift it onto the terrain/3D-tile surface
                        // (see applyImportedImageCameraPositionInternal in EXIFUtils.js).
                        const lookCamera = NodeMan.get("lookCamera", false) ?? NodeMan.get("mainCamera", false);
                        if (lookCamera) lookCamera.forceAboveSurface = false;
                        camera.gotoLLA(meta.latitude, meta.longitude, meta.altitude, false);
                    } else {
                        camera.gotoLLA(meta.latitude, meta.longitude);
                    }
                    setSitchEstablished(true);
                }

                // creationDate is the start of the recording; see ExtractMetadata.js
                if (meta.creationDate) {
                    GlobalDateTimeNode.setStartDateTime(meta.creationDate);
                    // dropped video's embedded date establishes the slider reset target
                    GlobalDateTimeNode.establishDateTimeDefaults();
                    // and set sitchEstablished to true
                    setSitchEstablished(true);
                }

                // A video with a position was recorded in the time zone of that position.
                // A date with its own offset (QuickTime creationdate, Samsung) set the zone
                // above. A date from mvhd is UTC ("...Z"): the instant is right, but the
                // zone came out as GMT, so show times in the zone of the position instead.
                const dateHasLocalOffset = typeof meta.creationDate === "string"
                    && !meta.creationDate.endsWith("Z")
                    && getOffsetFromDateTimeString(meta.creationDate) !== null;
                if (meta.latitude !== null && meta.longitude !== null && !dateHasLocalOffset) {
                    GlobalDateTimeNode.setTimeZoneFromLocation(meta.latitude, meta.longitude)
                        .then(zone => console.log(`Video time zone from its position: ${zone} (${GlobalDateTimeNode.timeZoneName})`))
                        .catch(error => console.warn("Video time zone lookup failed:", error));
                }

                // regardless, we clear the live mode on GlobalDateTimeNode, as loading a video should always put us in control of the time
                GlobalDateTimeNode.liveMode = false;

            }

            NodeMan.recalculateAllRootFirst();



        });

        EventManager.addEventListener("videoAvailabilityChanged", () => {
            syncTrackingOverlayLOSSourceOption();
        });


        this.viewPresets = {
            Default: {
                keypress: "1",
                // video: {visible: true, left: 0.5, top: 0, width: -1.7927, height: 0.5},
                // mainView: {visible: true, left: 0.0, top: 0, width: 0.5, height: 1},
                // lookView: {visible: true, left: 0.5, top: 0.5, width: -1.7927, height: 0.5},
                mainView: { visible: true, left: 0.0, top: 0, width: 0.5, height: 1 },
                video: { visible: true, left: 0.5, top: 0, width: 0.5, height: 0.5 },
                lookView: { visible: true, left: 0.5, top: 0.5, width: 0.5, height: 0.5 },
                chatView: { left: 0.25, top: 0.10, width: 0.25, height: 0.85, }, // does not work
            },

            SideBySide: {
                keypress: "2",
                mainView: { visible: true, left: 0.0, top: 0, width: 0.5, height: 1 },
                video: { visible: false },
                lookView: { visible: true, left: 0.5, top: 0, width: 0.5, height: 1 },
            },

            TopandBottom: {
                keypress: "3",
                mainView: { visible: true, left: 0.0, top: 0, width: 1, height: 0.5 },
                video: { visible: false },
                lookView: { visible: true, left: 0.0, top: 0.5, width: 1, height: 0.5 },
            },

            ThreeWide: {
                keypress: "4",
                mainView: { visible: true, left: 0.0, top: 0, width: 0.333, height: 1 },
                video: { visible: true, left: 0.333, top: 0, width: 0.333, height: 1 },
                lookView: { visible: true, left: 0.666, top: 0, width: 0.333, height: 1 },
            },

            TallVideo: {
                keypress: "5",
                mainView: { visible: true, left: 0.0, top: 0, width: 0.50, height: 1 },
                video: { visible: true, left: 0.5, top: 0, width: 0.25, height: 1 },
                lookView: { visible: true, left: 0.75, top: 0, width: 0.25, height: 1 },

            },

            VideoLookHorizontal: {
                keypress: "6",
                mainView: { visible: false },
                video: { visible: true, left: 0.0, top: 0, width: 1, height: 0.5 },
                lookView: { visible: true, left: 0.0, top: 0.5, width: 1, height: 0.5 },
            },

            VideoLookVertical: {
                keypress: "7",
                mainView: { visible: false },
                video: { visible: true, left: 0.0, top: 0, width: 0.5, height: 1 },
                lookView: { visible: true, left: 0.5, top: 0, width: 0.5, height: 1 },

            },

            // The two video views side by side, filling the screen, for
            // comparing/syncing two clips. mainView and lookView are hidden.
            TwoVideos: {
                keypress: "8",
                mainView: { visible: false },
                video: { visible: true, left: 0.0, top: 0, width: 0.5, height: 1 },
                video2: { visible: true, left: 0.5, top: 0, width: 0.5, height: 1 },
                lookView: { visible: false },
            },
        }

        this.currentViewPreset = "Default";
        // add a key handler to switch between the view presets

        this.presetGUI = guiMenus.view.add(this, "currentViewPreset", Object.keys(this.viewPresets))
            .name(t("custom.viewPreset.label"))
            .listen()
            .tooltip(t("custom.viewPreset.tooltip"))
            .onChange((value) => {
                this.updateViewFromPreset();
            })

        EventManager.addEventListener("keydown", (data) => {
            // While "Require Alt for Shortcuts" is on, only Alt+1 to Alt+8 on the number row
            // switch presets (AltShortcuts.js). Read the physical key: on a Mac Option+1 gives
            // "¡". With the setting off, any digit works, as before.
            let keypress;
            if (isAltRequired()) {
                if (!isAltShortcut(data.keyCode) || !altModifierOK(data.event)) return;
                keypress = ALT_SHORTCUTS[data.keyCode].key;
            } else {
                keypress = data.key.toLowerCase();
            }
            // if it's a number key, then switch to the corresponding view preset
            // in this.viewPreset
            if (keypress >= '0' && keypress <= '9') {

                // find the preset with the key: in the object
                const presetKey = Object.keys(this.viewPresets).find(
                    key => this.viewPresets[key].keypress === keypress
                );
                if (presetKey) {
                    this.currentViewPreset = presetKey;
                    console.log("Switching to view preset " + keypress);
                    this.updateViewFromPreset();
                }
            }
        })

        this.setupVideoExport();

        // Test the debug view after a short delay to ensure it's initialized
        setTimeout(() => {
            if (NodeMan.exists("debugView")) {
                const debugView = NodeMan.get("debugView");
                debugView.log("CCustomManager setup complete!");
                debugView.info("Debug view is working correctly.");
                debugView.warn("This is a warning message.");
                debugView.error("This is an error message.");
                debugView.debug("This is a debug message.");
            }
        }, 1000);

        // Example of creating a standalone pop-up menu
        // This creates a draggable menu that behaves like the individual menus from the menu bar
        // but is not attached to the menu bar itself
        // this.setupStandaloneMenuExample();
        //
        // // Example of mirroring the Flow Orbs menu (or effects menu if no Flow Orbs exist)
        // this.setupFlowOrbsMirrorExample();

        if (!NodeMan.exists("dagView") && isAdmin()) {
            new CNodeViewDAG({
                id: "dagView",
                visible: false,
                left: 0.8,
                top: 0,
                width: 0.2,
                height: 0.2,
                // draggable/poppable default true in CNodeViewDAG (drag + pop-out like Notes).
            });
        }

        if (!NodeMan.exists("notesView")) {
            new CNodeNotes({
                id: "notesView",
                visible: false,
                left: 0.60,
                top: 0.10,
                width: 0.35,
                height: 0.50,
                draggable: true,
                resizable: true,
                freeAspect: true,
            });
        }

        this.setupFOVEditor();

        this.setupVideoInfoMenu();

        this.setupSimInfoMenu();

        this.setupMainTimeDisplay();

        this.setupCameraState();
        this.setupLookOverlays();
        publishLookOverlays("lookView", 1);

        this.setupOSDDataSeriesController();

        setupHorizonExtractorMenu();

        setupCameraMotionMenu();

        setupStarTrackerMenu();
        setupTemplateOptionsMenu();

        // Street View pano needs the PHP stitcher endpoint (sitrecServer/streetview.php), which is
        // absent in serverless/desktop (no-PHP) builds — gate the menu so it isn't a dead UI there.
        if (!isServerless) setupStreetViewPanoMenu();

        // Custom graphs: populate the data-series registry, add the "Add Custom
        // Graph" button, and rebuild any graphs the sitch will deserialize.
        CustomGraphManager.setup();

        // Show > Measurements: the user's altitude and distance measurements. Made here, before
        // the save's mods are applied, from Sit.measurements (or the defaults for a new sitch).
        MeasurementManager.setup();

        this.setupSimpleFlightSim();

        // Scenarios (Physics → Scenarios → Football / Nimitz / Gimbal
        // Analysis / Flood Sim). This only re-arms the lazy menu population —
        // an un-activated scenario is a 100% no-op (no nodes, no menu
        // entries, no per-frame cost). See CScenarioManager.
        ScenarioManager.setup();

        // Fisheye (allsky) projection for the look view: the Camera →
        // FOV (Zoom) → Fisheye sub-menu and its serialization node. Created
        // here (never in SitCustom.js) for the same reason as the sensor
        // effects above — setup() runs for fresh AND saved custom sitches,
        // and the node must exist before the save's mods apply. Gated to the
        // custom sitch: legacy sitches keep their hand-tuned camera UI.
        if (Sit.isCustom && NodeMan.exists("lookCamera")) {
            setupFisheye();
            setupPanoramicCamera();
        }

        this.setupCameraOrbit();

        // The target's own fixed positions show as "Manual", as the camera's does ("Manual" in
        // Camera Track), not as their node ids. Display only: the stored choice keys stay the
        // same, so saved sitches still select them. Labelled here rather than in SitCustom.js,
        // because a saved custom sitch can override the definition there.
        const targetTrackSwitch = NodeMan.get("targetTrackSwitch", false);
        targetTrackSwitch?.setOptionLabel?.("fixedTarget", "Manual");
        targetTrackSwitch?.setOptionLabel?.("fixedTarget + Wind", "Manual + Wind");

        // The tracks and objects that the sitch defines have names in the menus, where they
        // were titled with their node ids ("cameraDisplayTrack"). Display only: each folder is
        // still found by the id, and a script target is the id. Here and not in SitCustom.js,
        // for the reason above. setup() also runs for the other sitches, which can have some
        // of these nodes or none.
        const builtInTracks = {
            cameraDisplayTrack: "cameraTrack",
            traverseDisplayTrack: "traverseTrack",
            satelliteDisplayTrack: "satelliteTrack",
            satelliteDisplayTrack2: "satelliteTrack2",
        };
        for (const [id, key] of Object.entries(builtInTracks)) {
            NodeMan.get(id, false)?.setMenuTitle?.(t(`links.builtIn.${key}.title`), t(`links.builtIn.${key}.tooltip`, {id}));
        }
        // A satellite track has no satellite until satellite data is loaded and it finds its
        // satellite in the data. Its node hides its Contents folder then, but it asks when it
        // is made, and the folder is made after it. So it asks again here, where the folder
        // exists. A sitch that is loaded from a save already had the two folders hidden.
        for (const id of ["satelliteTrack", "satelliteTrack2"]) NodeMan.get(id, false)?.updateUI?.();
        for (const id of BUILT_IN_OBJECT_IDS) {
            const object = NodeMan.get(id, false);
            // Only while it has the name it was made with. A sitch can define its own name,
            // and the user's name comes back with the mods (see savedObjectName).
            if (typeof object?.setDisplayName !== "function" || object.displayName !== id) continue;
            object.folderDescription = t(`links.builtIn.${id}.tooltip`, {id});
            object.setDisplayName(t(`links.builtIn.${id}.title`), {linked: false});
        }

        // The rows and title notes that say which object is on which track, and what each
        // track is used for. After every node above, and on each load: the event manager is
        // cleared when the sitch changes.
        installTrackObjectLinks();

        // FloodSim is now a Scenario (Physics → Scenarios → Flood Sim) and is
        // only created when the user enables it — see scenarios/FloodSimScenario.

        // Create after the source controllers, in new and saved custom scenes.
        const cameraMenuSources = ["lookView", "mainView", "fixedCameraPosition", "cameraTrackSwitch", "ptzAngles", "CameraLOSController"];
        if (Sit.isCustom && cameraMenuSources.every(id => NodeMan.exists(id))) {
            const cameraMenu = new CNodeCameraMenu({id: "cameraMenu"});
            installLookViews(this);
            if (!Sit.mods) {
                if (Sit.startSkyLayout) cameraMenu.setViewLayout(false);
                applyViewingMenuLayout(Sit, guiMenus, Globals.menuBar);
            }
        }

        this.setupSubSitches();

    }, // end of setup()

    setupCameraHeading(index = 1) {
        const id = name => cameraId(name, index);
        // Add the runtime "Camera Heading" options to the CameraLOSController switch.
        // The switch's static def (SitCustom.js) only carries the two always-built
        // options ("Manual" = ptzAngles, "To Target" = trackToTrackController). These
        // three are added here — not in the def — because their controllers need the
        // lookCamera reference and (for Celestial/Flare) bespoke construction. The
        // switch enables only the selected controller; the rest stay disabled.
        //
        // Each addOption is guarded: addInput() asserts on a duplicate key, and a
        // re-loaded save (or a half-migrated old save) could already carry one of
        // these in its embedded inputs.
        const cameraLOSController = cameraNode("CameraLOSController", index);
        if (cameraLOSController) {
            const lookCamera = cameraNode("lookCamera", index);

            if (cameraLOSController.inputs["Celestial Lock"] === undefined) {
                const celestialController = new CNodeControllerCelestial({
                        id: id("celestialController"),
                        celestialObject: "Moon",
                        camera: id("lookCamera"),
                        gui: "cameraHeading",   // the "Celestial Object" box lives with Heading
                    });
                lookCamera.addControllerNode(celestialController);
                cameraLOSController.addOption("Celestial Lock", celestialController);
            }

            // "Horizon Flare Region": points at the Sun's azimuth but just above the
            // horizon (10% up), where Starlink horizon flares appear — and follows the
            // Sun along the horizon over time. Used by the "Open in Sitrec" handoff.
            if (cameraLOSController.inputs["Horizon Flare Region"] === undefined) {
                const horizonFlareController = new CNodeControllerHorizonFlareRegion({
                    id: id("horizonFlareController"),
                    el: 9,
                    camera: id("lookCamera"),
                });
                lookCamera.addControllerNode(horizonFlareController);
                cameraLOSController.addOption("Horizon Flare Region", horizonFlareController);
            }

            // NOTE: "Custom Az/El" is NOT added here. An empty customAzElController just
            // passes through to the manual PTZ angle (its per-element fallback), so the
            // option does nothing until a file with Az/El columns is dropped. It is added
            // to this switch on demand, when CFileManagerParse feeds the controller real
            // az/el data (see setAzFile/setElFile). For a saved sitch that used it, the
            // file re-parses on load and re-adds the option, resolving the pending choice.
            //
            // CRITICAL: customAzElController is a DIRECT lookCamera controller, and the
            // ONLY thing that gates its `enabled` flag is this switch's enableController
            // (which runs over the switch's inputs). While it is NOT a switch option it is
            // ungated, so it would stay enabled and apply its ptzAngles-fallback az/el on
            // top of the real selected heading — silently clobbering To-Target / track-angle
            // cameras. Disable it here until it becomes a real (gated) option. Once a file
            // adds it and it is selected, the switch's recalculate re-enables it; when any
            // other option is selected the switch disables it again.
            const azElController = cameraNode("customAzElController", index);
            if (azElController && cameraLOSController.inputs["Custom Az/El"] === undefined) {
                azElController.enableController(false);
            }

            setupHeadingEditor(index);

            // "Tracking Wobble": simulated manual-tracking drift/recenter noise,
            // layered on the final pointing. Attached DIRECTLY to lookCamera
            // (deliberately after the pose controllers, so insertion order puts
            // its apply last) and NOT added to the switch — it composes with
            // whatever heading source is selected. It self-gates on its own
            // wobbleEnabled flag (default off), so unlike customAzElController
            // it is safe ungated. Params live in Camera menu → Tracking Wobble
            // and serialize with the node (id is stable for the mods pass).
            if (lookCamera && !NodeMan.exists(id("trackingWobbleController"))) {
                const trackingWobbleController = new CNodeControllerTrackingWobble({
                    id: id("trackingWobbleController"),
                });
                lookCamera.addControllerNode(trackingWobbleController);
            }
        }

        // ── Grey-out manual camera controls when a computed source drives them ──
        // Each Camera sub-folder (Location / Heading / FOV) leads with a Source
        // selector; its manual sliders only do anything when the source is the
        // "Manual" option. Disable (grey out) the rest rather than hide them, so the
        // panel layout stays stable and the controls remain discoverable. (Genuinely
        // absent options — Custom Az/El with no file, Rotation outside Satellite Mode —
        // are hidden elsewhere; this is purely enable/disable.)
        const syncCameraControlGreyout = () => {
            const set = (c, on) => { if (c && c.enable && c.disable) { on ? c.enable() : c.disable(); } };

            // Location: Lat/Lon/Alt/AGL/Lookup/Geolocate are editable only for the
            // Manual (fixed) position. "Go To" is a viewport action — always enabled.
            const posSwitch = cameraNode("cameraTrackSwitch", index);
            const pos = cameraNode("fixedCameraPosition", index);
            if (posSwitch && pos) {
                const manual = posSwitch.choice === "fixedCamera";
                set(pos.guiLat?.guiEntry, manual);
                set(pos.guiLon?.guiEntry, manual);
                set(pos.guiAlt?.guiEntry, manual);
                set(pos.aglController, manual);
                set(pos.smallAltitudesController, manual);
                set(pos.lookupController, manual);
                set(pos.geolocateController, manual);
                set(pos.goToController, true);
            }

            // Heading: Pan/Tilt/Relative/Satellite/Rotation are Manual-only. Roll stays
            // enabled for any source that actually consumes ptzAngles.roll (Manual and
            // "To Target"); greyed for sources that fully define orientation.
            const headSwitch = cameraNode("CameraLOSController", index);
            const ptz = cameraNode("ptzAngles", index);
            if (headSwitch && ptz) {
                const heading = headSwitch.choice;
                const manual = heading === "Manual";
                const consumesRoll = manual || heading === "To Target";
                set(ptz.azController, manual);
                set(ptz.pan360Controller, manual);
                set(ptz.elController, manual);
                set(ptz.relativeController, manual);
                set(ptz.satelliteController, manual);
                set(ptz.rotationController, manual);
                set(ptz.rollController, consumesRoll);
                ptz.setHeadingManual?.(manual);   // Lock Forward Vector: Manual, not Relative
            }

            // FOV: the Zoom slider is editable only for the Manual (userFOV) source. HFOV and the
            // 35mm equivalent are the same stored angle seen through an aspect ratio, and write
            // back through it, so a computed source overwrites an edit to any of the three on the
            // next apply() - they grey out together.
            const fovSwitch = cameraNode("fovSwitch", index);
            if (fovSwitch && ptz) {
                const userFOV = fovSwitch.choice === "userFOV";
                set(ptz.fovController, userFOV);
                set(ptz.hfovController, userFOV);
                set(ptz.focal35Controller, userFOV);
            }
        };
        EventManager.addEventListener("Switch.choiceChanged." + id("cameraTrackSwitch"), syncCameraControlGreyout);
        EventManager.addEventListener("Switch.choiceChanged." + id("CameraLOSController"), syncCameraControlGreyout);
        EventManager.addEventListener("Switch.choiceChanged." + id("fovSwitch"), syncCameraControlGreyout);
        // Apply the initial state once all controllers + deserialized choices exist.
        setTimeout(syncCameraControlGreyout, 0);
    },

    setupCameraSourceSync(index = 1) {
        const id = name => cameraId(name, index);
        // When the PTZ controller is disabled (i.e. another angles source like a track
        // is driving the camera), sync the PTZ az/el/roll from the resulting camera orientation.
        // This way switching back to Manual PTZ preserves the current view.
        const ptzController = cameraNode("ptzAngles", index);
        const lookCamera = cameraNode("lookCamera", index);
        if (lookCamera && ptzController) {
            lookCamera.postApplyControllers = () => {
                // The slider shows the composed FOV even when a non-PTZ heading
                // owns the camera, so a later heading-only edit cannot feed a stale
                // displayed FOV back into the Manual source.
                ptzController.fov = lookCamera.camera.fov;
                if (!ptzController.enabled && !Globals.deserializing) {
                    // When "Roll View with Bank" is on, CameraBankRollController
                    // is actively writing ptz.roll = -bankAngle each frame so
                    // trackToTrackController can pick it up on the next pass.
                    // syncFromCamera would extract whatever roll the camera
                    // currently has (set by *last* frame's ptz.roll) and write
                    // it back over our value — silently undoing the bank write
                    // every frame and pinning the slider at a stale value.
                    // Skip the sync while bank-roll is on so our write persists.
                    const bankRollOn = cameraNode("lookCameraBankRoll", index)?.value;
                    if (bankRollOn) return;
                    const source = cameraNode("CameraLOSController", index)?.choice;
                    const editor = cameraNode("headingEditor", index);
                    const targetRoll = source === "To Target";
                    ptzController.syncFromCamera(lookCamera.camera, targetRoll, editor?.getBaseQuaternion(lookCamera.camera));
                }
            };

            // Camera Heading: switching to "Manual" should preserve the current
            // camera orientation, mirroring how syncModeTransition preserves
            // orientation when toggling PTZ Satellite mode. ("Manual" is the
            // flattened equivalent of the old "Use Angles" + "Manual PTZ", i.e.
            // ptzAngles driving the camera.) The per-frame sync in
            // postApplyControllers above keeps ptz angles warm while another
            // source (e.g. "To Target") drives the camera, but that's not enough
            // on its own: between the last driven frame and the first "Manual"
            // frame the camera *position* can shift (any moving track), which
            // makes the previous-frame's az/el slightly wrong against the new
            // local frame. Capture orientation at the moment of switch so the
            // transition is exact in both normal and satellite (near-vertical)
            // cases — syncFromCamera handles both. Use choiceChanged (not
            // onChange) so the same fix-up also fires for programmatic switches
            // (e.g. TrackManager auto-selecting).
            EventManager.addEventListener("Switch.choiceChanged." + id("CameraLOSController"), (choice) => {
                if (choice !== "Manual") return;
                if (Globals.deserializing) return;
                lookCamera.camera.updateMatrixWorld();
                ptzController.syncFromCamera(lookCamera.camera, false,
                    cameraNode("headingEditor", index)?.getBaseQuaternion(lookCamera.camera));
                ptzController.fov = lookCamera.camera.fov;
                ptzController.refresh();
                setRenderOne(true);
            });
        }

        // ── Keep the Manual Location / FOV values on the camera it actually has ──
        //
        // The Heading folder already does this (the two blocks above): while a computed
        // source drives the camera, the manual Pan/Tilt/Roll are kept on the live
        // orientation, so the greyed-out sliders read the truth and selecting "Manual"
        // is a no-op rather than a jump.
        //
        // Location and FOV had no equivalent, and they are the two a dropped file
        // usually claims. An NTF image nominates its own camera track (TrackManager's
        // autoSelectAsCamera) and its own FOV, so both switches move off "Manual" on
        // import — leaving Cam Lat/Lon/Alt showing the sitch's default 31.98°, -118.43°
        // 10000 ft, and fovUI on 30°, while the camera is a satellite over England at
        // 8.8°. Picking "Manual" back then teleports the camera half a world away, and
        // the Location boxes never described where the camera was in the first place.
        //
        // Two directions, two different right answers for what the manual value is:
        //
        //   arriving at a computed source — the value that source has at THIS frame.
        //     Read from the switch, which has already changed by the time choiceChanged
        //     fires, so this is the incoming source.
        //
        //   going back to Manual — what the camera has RIGHT NOW. The pose is applied in
        //     the render loop, not in the cascade, so at this moment the camera is still
        //     as the outgoing source left it; capturing it here is what makes the switch
        //     exact at any frame, for a moving track as well as a fixed one. (Same
        //     moment-of-switch capture, and same reasoning, as the Heading block above.)
        //
        // choiceChanged rather than onChange so programmatic selections (TrackManager
        // claiming the switches on import — the whole case this exists for) are covered
        // too. It fires twice for one selectOption(); both writes are no-ops after the
        // first, since each store skips a write it already holds.
        const fixedCameraPosition = cameraNode("fixedCameraPosition", index);
        const cameraTrackSwitch = cameraNode("cameraTrackSwitch", index);
        if (lookCamera && fixedCameraPosition && cameraTrackSwitch) {
            // "flightSimCamera" and "orbitCamera" are not alternatives to the manual
            // position, they are BUILT ON it — the jet takes off from it and the orbit
            // circles it. Mirroring a camera into fixedCameraPosition while one of those
            // is selected would move the origin the source is being generated from, so
            // the whole simulated track would slide along behind the camera. The same
            // three-way "manual family" already appears in the PositionLLA.onChange
            // handler below, which promotes to "fixedCamera" from a track but leaves
            // these two alone for the same reason.
            const manualFamily = (c) =>
                c === "fixedCamera" || c === "flightSimCamera" || c === "orbitCamera";
            let previousChoice = cameraTrackSwitch.choice;

            EventManager.addEventListener("Switch.choiceChanged." + id("cameraTrackSwitch"), (choice) => {
                // Tracked before the guards, not after: a load restores the choice with
                // the guards active, and leaving previousChoice on the pre-load value
                // would make the next real change look like it came from somewhere else.
                const from = previousChoice;
                previousChoice = choice;
                if (Globals.deserializing || Globals.disposing) return;
                if (choice === from) return;

                let position = null;
                if (!manualFamily(choice)) {
                    // A track has taken the Location. Mirror what it says at this frame,
                    // so the greyed-out Lat/Lon/Alt describe the camera you can see.
                    // p(), not getValueFrame(): a track's per-frame value may be a row
                    // object rather than a bare Vector3, and p() is what unwraps it.
                    position = cameraTrackSwitch.p(par.frame);
                } else if (choice === "fixedCamera" && !manualFamily(from)) {
                    // Coming back from a track. Capture the pose it left the camera in.
                    lookCamera.camera.updateMatrixWorld();
                    position = lookCamera.camera.position;
                }

                if (position && fixedCameraPosition.mirrorECEF(position)) {
                    setRenderOne(true);
                }
            });
        }

        const fovUI = cameraNode("fovUI", index);
        const fovSwitchNode = cameraNode("fovSwitch", index);
        if (lookCamera && fovUI && fovSwitchNode) {
            EventManager.addEventListener("Switch.choiceChanged." + id("fovSwitch"), (choice) => {
                if (Globals.deserializing || Globals.disposing) return;

                // camera.fov, not ptzAngles.fov: the PTZ controller only refreshes its
                // own fov inside apply(), and apply() does not run while some other
                // heading source owns the camera — which is exactly the state a dropped
                // angles track leaves it in. The camera's own fov is written every frame
                // by fovController from whichever source is selected, so it is the one
                // reading that is always live.
                const fov = (choice === "userFOV")
                    ? lookCamera.camera.fov - (fovSwitchNode.getEditorOffset?.(par.frame) ?? 0)
                    : extractFOV(fovSwitchNode.getBaseValue?.(par.frame) ?? fovSwitchNode.getValue(par.frame));
                if (!(fov > 0)) return;

                if (Math.abs(fovUI.value - fov) > 1e-9) fovUI.setValue(fov);
                // The Zoom slider is bound to ptzAngles.fov (listened), so it shows a
                // stale number until this lands even though fovUI is now correct.
                if (ptzController) ptzController.fov = fov + (fovSwitchNode.getEditorOffset?.(par.frame) ?? 0);
                setRenderOne(true);
            });
        }
    },

    setupFOVEditor(index = 1) {
        const id = name => cameraId(name, index);
        // The FOV editor is an optional offset over the selected source.
        if (!NodeMan.exists(id("fovEditor"))) {

            // only currently makes sense if we have a fovSwitch
            // although we could hook it up to bespoke sitches, we probably won't
            const fovSwitch = cameraNode("fovSwitch", index);
            if (fovSwitch) {

                const fovEditor = new CNodeCurveEditor2(
                    {
                        id: id("fovEditor"),
                        menuName: index > 1 ? `FOV Editor (Camera ${index})` : "FOV Editor",
                        cameraIndex: index,
                        visible: false,
                        left: 0.51, top: 0.5, width: 0.47, height: 0.45,
                        draggable: true, resizable: true, freeAspect: true, shiftDrag: false,
                        editorConfig: {
                            useRegression: true,
                            minX: 0, maxX: "Sit.frames", minY: -40, maxY: 40, symmetricY: true,
                            xLabel: "Frame", xStep: 1, yLabel: "FOV Offset (deg)", yStep: 5,
                            points: [0, 0],
                            // The line of help above the graph. Ctrl+click adds a point on every
                            // platform, including macOS (commandModifier also accepts Cmd).
                            hint: () => t("misc.fovEditorHint"),
                            // The editor can be open while another source sets the FOV. Then
                            // edits change nothing, so say why in place of the help.
                            hintWarning: () => !fovEditor.useEditor
                                ? "Not in use: enable Use FOV Editor in Camera → FOV" : null,
                        },
                        frames: -1, // -1 will inherit from Sit.frames
                    },
                )


                fovSwitch.editor = fovEditor;
                fovEditor.useEditor = false;
                fovEditor.simpleSerials.push("useEditor");
                // The effective switch reads this curve without adding it to the source
                // selector. Propagate edits to all FOV consumers, including LOS tracks.
                fovEditor.editorView.onChange = () => {
                    fovEditor.onPointsChanged();
                    fovSwitch.recalculateCascade();
                };
                setupCameraEditorMenu(guiMenus.cameraFOV, fovEditor, "FOV", () => fovSwitch.recalculateCascade());
            }
        }
    },

    setupCameraOrbit(index = 1) {
        const id = name => cameraId(name, index);
        // Orbit camera - orbits around a selected target track at a given radius and period
        if (!NodeMan.exists(id("orbitCameraPosition")) && NodeMan.exists(id("fixedCameraPosition"))) {
            new CNodeTrackSwitch({
                id: id("orbitTargetSwitch"),
                inputs: {
                    "fixedCamera": NodeMan.get(id("fixedCameraPosition")),
                },
                // Display-only; the stored choice key is unchanged.
                labels: {"fixedCamera": "Manual Camera"},
                desc: "Orbit Target",
                gui: "cameraTweaks",
                tooltip: "Track or position that the orbit camera circles.\n" +
                    "Used only when Camera > Location > Position is Orbit.",
            });

            new CNodeGUIValue({
                id: id("orbitRadius"),
                value: 5000, start: 1, end: 100000, step: 1,
                desc: "Orbit Radius (m)", gui: "cameraTweaks",
                tooltip: "Horizontal distance from the Orbit Target to the camera, in meters.\n" +
                    "Used only when Camera > Location > Position is Orbit.",
            });

            // Dedicated orbit altitude (HAE, meters). Replaces using the manual
            // camera altitude ("Cam [C] Alt" / fixedCameraPosition), which is
            // disabled/greyed-out while the camera follows a track — leaving the
            // orbit at a stale altitude. This slider is always live.
            new CNodeGUIValue({
                id: id("orbitAltitude"),
                value: 1000, start: 1, end: 20000, step: 1,
                desc: "Orbit Altitude (m)", gui: "cameraTweaks",
                tooltip: "Camera altitude for the whole orbit, in meters HAE (height above the ellipsoid).\n" +
                    "Used only when Camera > Location > Position is Orbit.",
            });

            // Compass azimuth (degrees, clockwise from north) of the orbit's
            // starting point at frame 0. 0 = due north (the historical default),
            // 90 = east, 180 = south, 270 = west. Applied as a phase offset to
            // the orbit angle in CNodeOrbitTrack.
            new CNodeGUIValue({
                id: id("orbitStartAngle"),
                value: 0, start: 0, end: 360, step: 0.1,
                desc: "Start Angle (°)", gui: "cameraTweaks",
                tooltip: "Compass direction from the Orbit Target to the camera at frame 0, in degrees (0 = north, 90 = east).\n" +
                    "The camera then moves clockwise, seen from above.",
            });

            new CNodeGUIValue({
                id: id("orbitPeriod"),
                value: 120, start: 60, end: 300, step: 1,
                desc: "Orbit Period (s)", gui: "cameraTweaks",
                tooltip: "Time for the camera to go once around the Orbit Target, in seconds.",
            });

            new CNodeOrbitTrack({
                id: id("orbitCameraPosition"),
                target: id("orbitTargetSwitch"),
                radius: id("orbitRadius"),
                period: id("orbitPeriod"),
                altitude: id("orbitAltitude"),
                startAngle: id("orbitStartAngle"),
            });

            // Backward-compat: before the Orbit Altitude control existed, the orbit
            // took its altitude from the fixed camera. Preserve that framing for
            // older saves — when this load is a save (has mods) with no stored
            // orbitAltitude, seed it from the fixed camera's current HAE, the exact
            // value the old orbit used (ECEFToLLAVD_radii(p).z). New saves carry an
            // orbitAltitude mod (left untouched); fresh sitches keep the default.
            // Runs before CustomManager.deserialize(), so a real saved value still
            // wins. fixedCameraPosition's LLA is authoritative here (custom saves
            // re-emit it in the def; its mods carry only visible/agl, default false).
            if (Sit.mods && Sit.mods[id("orbitAltitude")] === undefined) {
                const fixedCam = cameraNode("fixedCameraPosition", index);
                const orbitAlt = cameraNode("orbitAltitude", index);
                if (fixedCam && orbitAlt) {
                    const altHAE = ECEFToLLAVD_radii(fixedCam.p(0)).z;
                    orbitAlt.value = altHAE;
                    orbitAlt.guiEntry?.setValueQuietly?.(altHAE);
                }
            }

            const cameraTrackSwitch = cameraNode("cameraTrackSwitch", index);
            if (cameraTrackSwitch) {
                cameraTrackSwitch.addOption("orbitCamera", NodeMan.get(id("orbitCameraPosition")), "Orbit");
            }
        }
    },

    // ── Gimbal Preset menu (Physics → Scenarios → Gimbal Analysis) ──
    // Built lazily by the ScenarioManager when the Scenarios menu is first
    // opened (per sitch load). Buttons/knobs only — the pipeline itself runs
    // from handleGimbalSetup() (index.js) when Sit.gimbalSetup is present,
    // which is the Gimbal scenario's own activation mechanism.
    populateGimbalAnalysisMenu() {
        // ── Gimbal Preset — full pipeline, creates a new sitch ──
        // Folder shell created once in initializeOnce; rebuild contents here.
        const gimbalFolder = guiMenus.gimbalAnalysis;

        this._gimbalConfig = {
            showGlare: true, showATFLIR: true,
            cloudWindFrom: 240,  cloudWindKnots: 17,
            startDistance: 32,   targetSpeed: 340,
            defaultTraverse: "Const Air Spd",
            fleetTurnStart: 0,  fleetTurnRate: 8,
            fleetAcceleration: 2, fleetSpacing: 0.7,
            fleetX: 20, fleetY: -5.27,
        };
        if (Sit.gimbalSetup) Object.assign(this._gimbalConfig, Sit.gimbalSetup);
        const gc = this._gimbalConfig;

        if (Sit.gimbalSetup) {
            gimbalFolder.add({status: "Active"}, "status").name("Status")
                .tooltip("Shows that this sitch was made by Create Gimbal Sitch, so the Gimbal analysis is set up.")
                .disable();
        }

        gimbalFolder.add(gc, "cloudWindFrom", 0, 360, 1).name("Cloud Wind From")
            .tooltip("Direction that the wind at the cloud layer comes FROM, in degrees true (0 = north, 90 = east).\n" +
                "The Gimbal cloud speed graph uses it.\n" +
                "A change takes effect when you click Create Gimbal Sitch or Apply Parameter Changes.");
        gimbalFolder.add(gc, "cloudWindKnots", 0, 100, 1).name("Cloud Wind Knots")
            .tooltip("Speed of the wind at the cloud layer, in knots.\n" +
                "The Gimbal cloud speed graph uses it.\n" +
                "A change takes effect when you click Create Gimbal Sitch or Apply Parameter Changes.");
        gimbalFolder.add(gc, "showGlare").name("Show Glare")
            .tooltip("Add the glare sprite to the Gimbal sitch. The sprite turns with the pod derotation.\n" +
                "A change takes effect when you click Create Gimbal Sitch or Apply Parameter Changes.");
        gimbalFolder.add(gc, "showATFLIR").name("Show ATFLIR Pod")
            .tooltip("Add the 3D model of the ATFLIR pod to the Gimbal sitch.\n" +
                "A change takes effect when you click Create Gimbal Sitch or Apply Parameter Changes.");

        const makeBaseGimbalSitch = (pipeline) => {
            // An empty `pipeline` object means "nothing auto-runs" — the
            // manual-build variant.  In that mode we have to strip sitch
            // options that resolve references at setup-time (azSlider,
            // include_JetLabels, sprites/FlowOrbs) because their target
            // nodes (azSources, jetTrack, targetWind) won't exist yet.
            const isManual = pipeline && Object.keys(pipeline).length === 0;

            // Seed the generated sitch from the live nodes of the current
            // (base custom) sitch so the user sees only one set of controls:
            // target/local wind live at the top of Physics, and start
            // distance / target speed / traverse mode live in the Traverse
            // menu. The preset folder no longer duplicates these.
            const liveSeed = {};
            if (NodeMan.exists("targetWind")) {
                const tw = NodeMan.get("targetWind");
                liveSeed.targetWindFrom = tw.from;
                liveSeed.targetWindKnots = tw.knots;
            }
            if (NodeMan.exists("localWind")) {
                const lw = NodeMan.get("localWind");
                liveSeed.localWindFrom = lw.from;
                liveSeed.localWindKnots = lw.knots;
            }
            if (NodeMan.exists("startDistance")) {
                liveSeed.startDistance = NodeMan.get("startDistance").value;
            }
            if (NodeMan.exists("speedScaled")) {
                liveSeed.targetSpeed = NodeMan.get("speedScaled").value;
            }
            if (NodeMan.exists("LOSTraverseSelect")) {
                liveSeed.defaultTraverse = NodeMan.get("LOSTraverseSelect").choice;
            }

            const s = {
                name: "custom", isCustom: true, canMod: false, isTextable: false,
                jetStuff: true,
                fps: 29.97, frames: 1031, aFrame: 0, bFrame: 1030,
                lat: 28.5, lon: -79.5,
                jetLat: {kind: "Constant", value: 28.5},
                jetLon: {kind: "Constant", value: -79.5},
                jetAltitude: {kind: "inputFeet", value: 25000, desc: "Altitude", start: 24500, end: 25500, step: 1},
                jetOrigin: {kind: "TrackFromLLA", lat: "jetLat", lon: "jetLon", alt: "jetAltitude"},
                TerrainModel: {kind: "Terrain", lat: 34, lon: -118.3, zoom: 7, nTiles: 3, fullUI: true, dynamic: true},
                files: {
                    GimbalCSV: 'gimbal/GimbalData.csv', GimbalCSV2: 'gimbal/GimbalRotKeyframes.csv',
                    GimbalCSV_Pip: 'gimbal/GimbalPIPKeyframes.csv',
                    ATFLIRModel: 'models/ATFLIR.glb', FA18Model: 'models/FA-18F.glb',
                    TargetObjectFile: 'models/FA-18F.glb',
                },
                mainCamera: {
                    startCameraPositionLLA: [28.470586, -79.100902, 26132.346324],
                    startCameraTargetLLA: [28.470824, -79.110720, 25870.046771],
                },
                mainView: {left: 0, top: 0, width: 1, height: 1, fov: 10, background: '#000000'},
                videoView: {left: 0.8250, top: 0.6666, width: -1, height: 0.3333, background: [1, 0, 0, 0]},
                syncVideoZoom: true,
                lookCamera: {fov: 0.35},
                lookView: {left: 0.6656, top: 0.6667, width: -1, height: 0.333,
                    draggable: true, resizable: true, shiftDrag: true, freeAspect: false, noOrbitControls: true},
                mirrorVideo: {transparency: 0.15, autoClear: true, autoFill: false},
                lighting: {kind: "Lighting", ambientIntensity: 0.35, IRAmbientIntensity: 1.0,
                    sunIntensity: 0.7, sunScattering: 0.6, ambientOnly: false},
                focusTracks: {"Default": "default", "Jet track": "jetTrack", "Traverse Path (UFO)": "LOSTraverseSelect"},
                include_Compasses: true,
                gimbalSetup: {...this._gimbalConfig, ...liveSeed, ...(pipeline ? {pipeline} : {})},
            };
            if (!isManual) {
                s.azSlider = {defer: true};
                s.include_JetLabels = true;
                s.sprites = {kind: "FlowOrbs", nSprites: 1000, wind: "targetWind",
                    colorMethod: "Hue From Altitude", hueAltitudeMax: 1400,
                    camera: "lookCamera", visible: false, defer: true};
            }
            return s;
        };

        if (!Sit.gimbalSetup) {
            this._enableGimbalAnalysis = async () => {
                const gimbalSitch = makeBaseGimbalSitch(null);

                // Rehost any dropped video + supporting files so the user can drag a
                // Gimbal .mp4 onto the base custom sitch and still have it carried over
                // into the new Gimbal sitch when they click "Create Gimbal Sitch".
                await FileManager.rehostDynamicLinks(true);

                const videoNode = NodeMan.exists("video") ? NodeMan.get("video") : null;
                if (videoNode) {
                    const videoURL = videoNode.videos?.[videoNode.currentVideoIndex]?.staticURL
                        || videoNode.staticURL;
                    const droppedSize = videoNode.videos?.[videoNode.currentVideoIndex]?.videoData?.videoDroppedData?.byteLength ?? 0;
                    // Only carry over when the URL looks real AND the rehosted file is
                    // at least plausibly the size of what we dropped. Rehost can silently
                    // fail when PHP's post_max_size is exceeded — the returned URL points
                    // at a tiny error HTML file that would break the sitch on reload.
                    let accept = false;
                    if (videoURL && /^(https?:|sitrec:|\/)/.test(videoURL)) {
                        try {
                            const head = await fetch(videoURL, {method: "HEAD"});
                            const len = parseInt(head.headers.get("Content-Length") || "0", 10);
                            if (head.ok && (len >= droppedSize / 2 || len >= 100000)) {
                                accept = true;
                            } else {
                                console.warn("Gimbal preset: rehosted video is too small (" + len + " B for " + droppedSize + " B source), ignoring");
                            }
                        } catch (e) {
                            console.warn("Gimbal preset: couldn't verify rehosted video:", e.message);
                        }
                    }
                    if (accept) gimbalSitch.videoFile = videoURL;
                }
                if (Sit.loadedFiles && Object.keys(Sit.loadedFiles).length > 0) {
                    gimbalSitch.loadedFiles = {...Sit.loadedFiles};
                }
                if (FileManager.loadedFilesMetadata
                    && Object.keys(FileManager.loadedFilesMetadata).length > 0) {
                    gimbalSitch.loadedFilesMetadata = {...FileManager.loadedFilesMetadata};
                }

                const sitchStr = JSON.stringify({stringified: true, isASitchFile: true, ...gimbalSitch}, null, 2);
                FileManager.rehoster.rehostFile("GimbalAnalysis", new TextEncoder().encode(sitchStr), getDateTimeFilename() + ".js").then((staticRef) => {
                    FileManager.loadURL = staticRef;
                    window.location.href = SITREC_SHARE_APP + "?custom=" + encodeShareParam(toShareableCustomValue(staticRef));
                });
            };
            gimbalFolder.add(this, "_enableGimbalAnalysis").name(">> Create Gimbal Sitch")
                .tooltip("Make a new Gimbal analysis sitch from the settings above, and load it.\n" +
                    "A video and files that you dropped are carried over.\n" +
                    "The new sitch is uploaded to the server, and the page then opens it.");

            // Variant: same base sitch, but with an EMPTY pipeline so nothing
            // auto-runs on load — user then clicks manual-build buttons.
            this._enableGimbalManualBase = async () => {
                const gimbalSitch = makeBaseGimbalSitch({});  // empty pipeline = run no steps
                await FileManager.rehostDynamicLinks(true);
                const sitchStr = JSON.stringify({stringified: true, isASitchFile: true, ...gimbalSitch}, null, 2);
                FileManager.rehoster.rehostFile("GimbalManualBase",
                    new TextEncoder().encode(sitchStr),
                    getDateTimeFilename() + ".js"
                ).then((staticRef) => {
                    FileManager.loadURL = staticRef;
                    window.location.href = SITREC_SHARE_APP + "?custom=" + encodeShareParam(toShareableCustomValue(staticRef));
                });
            };
            gimbalFolder.add(this, "_enableGimbalManualBase").name(">> Create Gimbal Base (manual build)")
                .tooltip("Make the same Gimbal sitch as Create Gimbal Sitch, but with no analysis steps run.\n" +
                    "You then run each step yourself from the Manual Build folder of the new sitch.\n" +
                    "The new sitch is uploaded to the server, and the page then opens it. Dropped videos and files are not carried over.");
        } else {
            this._updateGimbalConfig = () => {
                // preserve pipeline flags, just update config knobs
                const pipeline = Sit.gimbalSetup.pipeline;
                Sit.gimbalSetup = {...this._gimbalConfig, ...(pipeline ? {pipeline} : {})};
                Sit.showGlare = gc.showGlare;
                this.serialize("Custom", getDateTimeFilename()).then(() => { window.location.reload(); });
            };
            gimbalFolder.add(this, "_updateGimbalConfig").name("Apply Parameter Changes")
                .tooltip("Save the settings above into this sitch, save the sitch to the server, and reload the page.");

            this._setupManualBuildFolder(gimbalFolder);
        }
        gimbalFolder.close();
        // ── end Gimbal Preset ───────────────────────────────────
    },
};
