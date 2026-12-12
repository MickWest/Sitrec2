import {cameraId, cameraNode} from "./CameraContext";
/**
 * Module: custom sitch and mod support.
 *
 * Responsibilities:
 * - Serialize/deserialize custom sitches and mod state.
 * - Coordinate save/share flows with FileManager and rehosting.
 * - Generate share links and keep URL state in sync with saved content.
 * - Provide advanced UI helpers, including GUI mirroring utilities.
 */
// Support functions for the custom sitches and mods
import {notifyVideoResolutionSettingsChanged} from './VideoAnalysisResolution';
// 
// GUI Mirroring Functionality:
// - mirrorGUIFolder(sourceFolderName, menuTitle, x, y): Mirror any GUI menu to a standalone draggable window with dynamic updates
// - mirrorNodeGUI(nodeId, menuTitle, x, y): Mirror a specific node's GUI with dynamic updates
// - createDynamicMirror(sourceType, sourceName, title, x, y): Universal function to create dynamic mirrors
// - setupFlowOrbsMirrorExample(): Example that mirrors Flow Orbs menu (or effects menu as fallback)
// - showMirrorMenuDemo(): Interactive demo accessible from Help menu
//
// Dynamic Mirroring Features:
// - Automatically detects when original menu items are added/removed/changed
// - Uses event-based detection when possible, falls back to polling
// - Handles model/geometry switching and other programmatic GUI changes
// - Provides manual refresh capability via refreshMirror() method
// - Proper cleanup when mirrors are destroyed

import {
    addGUIFolder,
    FileManager,
    getEffectiveUserID,
    GlobalDateTimeNode,
    Globals,
    guiMenus,
    guiShowHideViews,
    infoDiv,
    markSitchDirty,
    NodeFactory,
    NodeMan,
    setNewSitchObject,
    setRenderOne,
    setSitchEstablished,
    Sit,
    Synth3DManager,
    TrackManager,
    UndoManager,
    Units,
    withTestUser
} from "./Globals";
import {isUserMadeObjectId, ownedSubNodeIds} from "./UserObjects";
import {captureNodeMods, restoreNodeMods, captureTrackChoices} from "./SceneEditState";
import {unlistManualObject} from "./TrackSelectors";
import {requestCameraFocusSync} from "./CameraFocusUI";
import {isKeyHeld, toggler} from "./KeyBoardHandler";
import {altModifierName, isAltRequired, shortcutLabel} from "./AltShortcuts";
import {registerMirrorSource, syncMirroredSource} from "./MenuMirror";
import {LayoutMan} from "./CLayoutManager";
import {placeVideoInset} from "./VideoInsetLayout";
import {ECEFToLLAVD_radii, LLAToECEF} from "./LLA-ECEF-ENU";
import {par} from "./par";
import {GlobalScene} from "./LocalFrame";
import {refreshLabelsAfterLoading} from "./nodes/CNodeLabels3D";
import {assert} from "./assert";
import {getShortURL} from "./urlUtils";
import {CNode3DObject, ModelAliases} from "./nodes/CNode3DObject";
import {UpdateHUD} from "./JetStuff";
import {degrees, getDateTimeFilename, screenshotFilename} from "./utils";
import {ViewMan} from "./CViewManager";
import {EventManager} from "./CEventManager";
import {isAdmin, SITREC_APP, SITREC_SERVER} from "./configUtils";
import {addChannelSettings} from './release/ChannelUI';
import {CNodeDisplayTrack} from "./nodes/CNodeDisplayTrack";
import {DebugArrowAB, elevationAtLL, intersectSurface} from "./threeExt";
import {FeatureManager} from "./CFeatureManager";
import {CNodeTrackGUI} from "./nodes/CNodeControllerTrackGUI";
import * as LAYER from "./LayerMasks";
import {CNodeViewUI, forceUpdateUIText} from "./nodes/CNodeViewUI";
import {AddTimeDisplayToUI} from "./UIHelpers";
import {configParams} from "./runtimeConfig";
import {showError, showConfirm, showChoice, showTextEditor} from "./showError";
import {applyEnvOverride, envOverrideAvailable} from "./EnvOverride";
import {
    hasAnyKey as byokHasAnyKey, hasCachedKey, isProviderConfigured, primeKeyCache,
} from "./BYOKKeyStore";
import {showKeyDialog} from "./BYOKKeyDialog";
import {getBYOKModels, getVoiceModels, isBYOKProvider, keyProviderForBYOK} from "./CDirectLLMClient";
import {DEFAULT_VOICE_MODEL, primeModelCatalog, refreshModelCatalog} from "./BYOKModelCatalog";
import {showPostLoadFilterDialog} from "./TrackFilterDialog";
import {textSitchToObject} from "./RegisterSitches";
import {waitForExportFrameSettled} from "./ExportFrameSettler";
import {parseObjectInput as parseObjectInputUtil} from "./utils/parseObjectInput";
import {ENV_OVERRIDE_MAX_LENGTH, initializeSettings, SettingsSaver} from "./SettingsManager";
import {setGlobalTheme} from "./Theme";
import {CNodeCurveEditor2} from "./nodes/CNodeCurveEdit2";
import {CNodeViewDAG} from "./nodes/CNodeViewDAG";
import {CNodeNotes} from "./nodes/CNodeNotes";
import {createCustomModalWithCopy, saveFilePrompted, saveFileToDirectory, saveFileToHandle} from "./FileUtils";
import {deserializeMotionAnalysis, serializeMotionAnalysis} from "./CMotionAnalysisUI";
import {deserializeAutoTracking, serializeAutoTracking} from "./CObjectTracking";
import {getCursorPositionFromTopView} from "./mouseMoveView";
import {addMenuToLeftSidebar, addMenuToRightSidebar, isInLeftSidebar, isInRightSidebar} from "./PageStructure";
import {CNodeControllerCelestial} from "./nodes/CNodeControllerVarious";
import {CNodeAutoTrackLOS} from "./nodes/CNodeAutoTrackLOS";
import {CNodeVideoInfoUI} from "./nodes/CNodeVideoInfoUI";
import {CNodeSimInfoUI} from "./nodes/CNodeSimInfoUI";
import {CNodeWescamMXUI} from "./nodes/CNodeWescamMXUI";
import {CNodeCameraState} from "./nodes/CNodeCameraState";
import {CNodeATFLIRUI} from "./nodes/CNodeATFLIRUI";
import {CNodeMradReticleUI} from "./nodes/CNodeMradReticleUI";
import {CNodeOSDDataSeriesController} from "./nodes/CNodeOSDDataSeriesController";
import {CNodeGUIFlag, CNodeGUIValue} from "./nodes/CNodeGUIValue";
import {CNodeControllerCameraBankRoll} from "./nodes/CNodeControllerCameraBankRoll";
import {CNodeControllerMXRoll} from "./nodes/CNodeControllerMXRoll";
import {CNodeTurnRateBS} from "./nodes/CNodeTurnRateBS";
import {CNodeHorizonAngle} from "./CHorizonExtractor";
import {meanSeaLevelOffset} from "./EGM96Geoid";
import {collectActiveTrackSourceFileIDs, shouldSerializeLoadedFileEntry} from "./trackSourceUtils";
import {encodeShareParam, resolveURLForFetch, toShareableCustomValue} from "./SitrecObjectResolver";
import {getEnvBool} from "./envUtils";
import {CNodeOrbitTrack} from "./nodes/CNodeOrbitTrack";
import {CNodeTrackSwitch} from "./nodes/CNodeTrackSwitch";
import {CNodeSwitch} from "./nodes/CNodeSwitch";
import {getNearbyWeatherBalloons, importSoundingDialog} from "./SondeFetch";
import {WIND_SOURCES, windSourceLabelsToKeys, windSourceByKey} from "./nodes/WindSources";
import {getCurrentLanguage, setLanguage, SUPPORTED_LANGUAGE_OPTIONS, t} from "./i18n";
import {SELECTABLE_UNITS} from "./CUnits";
import {attachLatLonInputs} from "./CoordinateInput";
import {buildingSourceAvailability} from "./nodes/CNodeTerrainUI";
import {CNodeSAPage} from "./nodes/CNodeSAPage";
import {updateFilenameOverlay} from "./AttributionOverlay";
import {
    gimbalStepAirTrack,
    gimbalStepAirTrackDisplay,
    gimbalStepClouds,
    gimbalStepCommonViews,
    gimbalStepCore,
    gimbalStepFleet,
    gimbalStepGraphs,
    gimbalStepSAHAFU,
    gimbalStepTargetModel,
    gimbalStepTrackLOSNodes,
    gimbalStepTraverse,
} from "./GimbalCustomSetup";
import {Color, Vector3} from "three";

// Mixin modules — these files export objects of methods that are merged into
// CCustomManager.prototype at the bottom of this file. Splitting the class
// across multiple files keeps each file under the 2000-line limit while
// preserving `this` semantics for every method.
import {setupMethods} from "./CustomManagerSetup";
import {subSitchMethods} from "./CustomManagerSubSitch";
import {mirrorMethods} from "./CustomManagerMirror";
import {applyPerformancePreset, applyRenderPerformanceSettings, applyStarsInNewSitchMain,
    PERFORMANCE_PRESET_NAMES} from "./PerformancePresets";
import {menuMethods} from "./CustomManagerMenus";
import {serializeMethods} from "./CustomManagerSerialize";

// The preset table and these two functions live in PerformancePresets.js, which the 3D view
// and SettingsManager also import. They stay exported here for existing callers.
export {applyPerformancePreset, applyRenderPerformanceSettings};

export class CCustomManager {
    constructor() {
        // Listen for GUI order change events to refresh mirrors
        document.addEventListener('gui-order-changed', (event) => {
            this.handleGUIOrderChange(event.detail.gui);
        });

        // Settings will be initialized in setup() after login check
        this.settingsInitialized = false;
    }

    /**
     * Wire up per-step buttons inside the Gimbal Analysis Preset folder so
     * the user can build the pipeline piece by piece.  Each button runs its
     * step live AND sets the corresponding flag in Sit.gimbalSetup.pipeline
     * so the state persists across save/reload.
     */
    _setupManualBuildFolder(parentFolder) {
        const gs = Sit.gimbalSetup;
        // Ensure pipeline object exists even for legacy sitches that set
        // gimbalSetup without an explicit pipeline — we don't retro-flag
        // everything, we just give the user a place to track new additions.
        if (!gs.pipeline) gs.pipeline = null;

        const manualFolder = parentFolder.addFolder("Manual Build").close()
            .tooltip("Buttons that add the Gimbal analysis to this sitch one step at a time.\n"
                + "A step runs at once and is saved with the sitch, so it runs again when the sitch loads.\n"
                + "A step that needs an earlier step shows an error and does nothing.");

        const markDone = (key) => {
            if (!Sit.gimbalSetup.pipeline) Sit.gimbalSetup.pipeline = {};
            Sit.gimbalSetup.pipeline[key] = true;
        };

        const step = (label, key, prereq, run, tip) => {
            const state = {run: () => {
                try {
                    const miss = prereq && prereq();
                    if (miss) { showError(miss); return; }
                    run();
                    markDone(key);
                    setRenderOne(true);
                } catch (e) {
                    console.error("Gimbal manual step failed:", e);
                    showError("Step failed: " + (e && e.message ? e.message : e));
                }
            }};
            const button = manualFolder.add(state, "run").name(label);
            if (tip) button.tooltip(tip);
        };

        const need = (ids, msg) => () => {
            for (const id of ids) {
                if (!NodeMan.exists(id)) return msg + " (missing: " + id + ")";
            }
            return null;
        };

        step("Core (az/el/bank/winds/jetTrack/SAPage)", "core",
            need(["jetAltitude", "jetOrigin"], "Core step needs jetOrigin + jetAltitude"),
            () => gimbalStepCore(this._gimbalConfig),
            "Load the Gimbal data and build the core: the az, el, bank and glare angle sources, "
                + "the three winds, the jet track, the SA Page view and the jet's LOS (line of sight).\n"
                + "Run this step first.");

        step("Traverse Nodes", "traverse",
            need(["JetLOS", "jetTrack"], "Traverse needs Core first"),
            () => gimbalStepTraverse(this._gimbalConfig.defaultTraverse ?? "Const Air Spd"),
            "Add the traverse methods that place the target along the jet's LOS, "
                + "and the Traverse > LOS Traverse Method menu.\nNeeds Core.");

        step("Air Track (target airspeed)", "airTrack",
            need(["LOSTraverseSelect", "targetWind"], "Air Track needs Traverse + Core"),
            () => gimbalStepAirTrack(),
            "Add the air track: the path of the target through the air, relative to the target wind.\n"
                + "Needs Core and Traverse Nodes.");

        step("Track LOS Display Nodes", "trackLOS",
            need(["JetLOS", "jetTrack", "LOSTraverseSelect"], "Track LOS needs Core + Traverse"),
            () => gimbalStepTrackLOSNodes(),
            "Draw the jet's LOS, the jet track and the selected traverse path in the 3D view.\n"
                + "Needs Core and Traverse Nodes.");

        step("Clouds", "clouds",
            need(["jetTrack", "cloudAltitude"], "Clouds need Core"),
            () => gimbalStepClouds(),
            "Add the cloud layer, which drifts with the cloud wind, and the track where the LOS "
                + "meets the cloud altitude.\nNeeds Core.");

        step("Fleet (5-ship)", "fleet",
            need(["LOSTraverseSelect"], "Fleet needs Traverse"),
            () => gimbalStepFleet(this._gimbalConfig),
            "Add five aircraft in formation, placed relative to the traverse path, "
                + "with sliders for the formation.\nNeeds Traverse Nodes.");

        step("Jet Views (chart + ATFLIR pod)", "commonViews",
            need(["LOSTraverseSelect"], "Jet Views needs Traverse"),
            () => gimbalStepCommonViews(),
            "Add the jet charts and graphs, the ATFLIR pod display and the HUD.\n"
                + "Needs Traverse Nodes. Run it after Fleet to include the fleet speed graph.");

        step("Fleet HAFUs on SA Page", "saHAFU",
            () => {
                if (!ViewMan.get("SAPage", false)) return "HAFUs need SA Page (enable it under Show/Hide > Views)";
                if (!NodeMan.exists("fleeter01")) return "HAFUs need Fleet step first";
                if (!NodeMan.exists("LOSTraverseSelect")) return "HAFUs need Traverse step first";
                return null;
            },
            () => gimbalStepSAHAFU(),
            "Add the HAFU (hostile, ambiguous, friendly, unknown) symbols for the target and the "
                + "five fleet aircraft to the SA Page.\nUse it when you turn on the SA Page after the Fleet step.");

        step("Gimbal Graphs", "graphs",
            need(["cloudSpeedEditor", "azEditor", "LOSTraverseSelect"], "Graphs need Core + Traverse"),
            () => gimbalStepGraphs(),
            "Add the Gimbal analysis graphs: cloud speed against the sim turn rate, "
                + "the az comparison, and the target acceleration.\nNeeds Core and Traverse Nodes.");

        step("Target Model (FA-18F)", "targetModel",
            need(["LOSTraverseSelect", "airTrack", "targetWind"], "Target Model needs Traverse + Air Track"),
            () => gimbalStepTargetModel(),
            "Add a 3D FA-18F model and a sphere on the traverse path. "
                + "The model banks to match its motion through the air.\nNeeds Traverse Nodes and Air Track.");

        step("Air Track Display", "airTrackDisplay",
            need(["airTrack"], "Air Track Display needs Air Track step"),
            () => gimbalStepAirTrackDisplay(),
            "Draw the air track as a line. It shows only when the WIND button on the SA Page is on.\n"
                + "Needs Air Track.");
    }

    _createSAPage() {
        const jetTrack = NodeMan.get("jetTrack", false) || NodeMan.get("cameraTrackSwitchSmooth", false);
        if (!jetTrack) { showError("SA Page requires a track"); this._showSAPage = false; return; }
        const windLocal = NodeMan.get("localWind", false);
        const windTarget = NodeMan.get("targetWind", false);

        const sa = new CNodeSAPage({
            id: "SAPage",
            jetTrack: jetTrack.id,
            windLocal: windLocal ? windLocal.id : undefined,
            windTarget: windTarget ? windTarget.id : undefined,
            left: 0.0, top: 0.5, width: -1, height: 0.5,
            background: new Color().setRGB(0, 0, 0),
            draggable: true, resizable: true,
        });

        // Auto-add all loaded tracks as HAFU symbols
        for (const id in TrackManager.list) {
            const meta = TrackManager.list[id].data;
            const track = meta && meta.trackNode ? meta.trackNode : meta;
            if (track && typeof track.p === 'function' && track.id !== jetTrack.id) {
                sa.addHAFU(track, "Unknown", "None", 0);
            }
        }
        const targetTrack = NodeMan.get("targetTrackSwitchSmooth", false)
            || NodeMan.get("LOSTraverseSelect", false);
        if (targetTrack && typeof targetTrack.p === 'function') {
            sa.addHAFU(targetTrack, "Hostile", "None", 0);
        }
    }

    // Settings saver with intelligent debouncing (5 second delay)
    settingsSaver = new SettingsSaver(5000);
    editingObjectNodeId = null;
    editingObjectMenu = null;

    async initializeSettings() {
        await initializeSettings();
        // The user's SITREC_ ENV Override goes into force as soon as the settings are
        // loaded, before the sitch builds the menus and sources that read those settings.
        const {ignored} = applyEnvOverride(Globals.settings.envOverride ?? "");
        for (const {key, reason} of ignored) {
            console.warn(`SITREC_ ENV Override: ${key} ignored (${reason})`);
        }
        // The settings are loaded once for the session. Startup calls this before it makes
        // the first sitch (initializeOnce in index.js); the later callers test this flag, so
        // they do not read the settings from the server a second time. For a member that
        // second read was a full server round trip that the first sitch had to wait for.
        this.settingsInitialized = true;
    }

    // Settings > SITREC_ ENV Override: edit the override text, save it as a user setting,
    // and put it into force. See EnvOverride.js for what an override can and cannot do.
    async editEnvOverride() {
        const edited = await showTextEditor(t("custom.settings.envOverride.dialogMessage"), {
            title: t("custom.settings.envOverride.dialogTitle"),
            defaultValue: Globals.settings.envOverride ?? "",
            maxLength: ENV_OVERRIDE_MAX_LENGTH,
            placeholder: t("custom.settings.envOverride.placeholder"),
            buttons: [
                {label: t("custom.settings.envOverride.save"), action: "save"},
                {label: t("custom.settings.envOverride.saveAndReload"), action: "reload"},
            ],
        });
        if (edited === null) return;

        Globals.settings.envOverride = edited.text;
        const {ignored} = applyEnvOverride(edited.text);
        await this.saveGlobalSettings(true);

        if (ignored.length > 0) {
            const lines = ignored.map(({key, reason}) =>
                `${key}: ${t("custom.settings.envOverride.ignoredReasons." + reason)}`);
            await showChoice(t("custom.settings.envOverride.ignoredMessage") + "\n\n" + lines.join("\n"), {
                title: t("custom.settings.envOverride.dialogTitle"),
                options: [{label: t("misc.ok"), value: true, primary: true}],
            });
        }
        if (edited.action === "reload") window.location.reload();
    }

    /**
     * Save settings with intelligent debouncing
     * Delegates to SettingsSaver for all debouncing logic
     * @param {boolean} immediate - Force immediate save, bypassing debounce
     */
    async saveGlobalSettings(immediate = false) {
        notifyVideoResolutionSettingsChanged();
        await this.settingsSaver.save(immediate);
    }

    setEditingObject(nodeOrId, menu = null) {
        const nodeId = typeof nodeOrId === "string" ? nodeOrId : nodeOrId?.id;
        if (!nodeId) {
            return;
        }

        this.editingObjectNodeId = nodeId;
        this.editingObjectMenu = menu ?? null;
        setRenderOne(true);

        if (menu && !menu._clearsEditingObjectOnDestroy) {
            const originalDestroy = menu.destroy.bind(menu);
            menu.destroy = (...args) => {
                if (this.editingObjectMenu === menu) {
                    this.editingObjectMenu = null;
                    if (this.editingObjectNodeId === nodeId) {
                        this.editingObjectNodeId = null;
                    }
                    setRenderOne(true);
                }
                return originalDestroy(...args);
            };
            menu._clearsEditingObjectOnDestroy = true;
        }
    }

    clearEditingObject(nodeOrId = null, menu = null) {
        const nodeId = typeof nodeOrId === "string" ? nodeOrId : nodeOrId?.id;

        if (menu && this.editingObjectMenu !== menu) {
            return;
        }
        if (nodeId && this.editingObjectNodeId !== nodeId) {
            return;
        }

        if (!menu || this.editingObjectMenu === menu) {
            this.editingObjectMenu = null;
        }
        if (!nodeId || this.editingObjectNodeId === nodeId) {
            this.editingObjectNodeId = null;
        }
        setRenderOne(true);
    }

    getEditingObjectNode() {
        if (!this.editingObjectNodeId) {
            return null;
        }

        const node = NodeMan.get(this.editingObjectNodeId, false);
        if (!(node instanceof CNode3DObject) && !node?.groundMoveOnly) {
            this.clearEditingObject();
            return null;
        }

        return node;
    }

    refreshEditingObjectMenu(nodeOrId = null) {
        const nodeId = typeof nodeOrId === "string" ? nodeOrId : nodeOrId?.id;
        if (nodeId && this.editingObjectNodeId && nodeId !== this.editingObjectNodeId) {
            return;
        }

        const menu = this.editingObjectMenu;
        if (!menu?._mirrorSource) {
            return;
        }

        this.rebuildMirror(menu._mirrorSource, menu);
        menu._lastMirrorState = this.createGUISignature(menu._mirrorSource);
    }

    /**
     * Dispose a 3D object and all its controllers
     * Properly cleans up controller resources (like smoothedTracks in ObjectTilt)
     * @param {string|CNode} nodeId - The node ID or node instance to dispose
     */
    disposeObjectWithControllers(nodeId) {
        const node = NodeMan.get(nodeId, false);
        if (!node) return;

        // Dispose all controllers first. Several controller types allocate helper
        // nodes of their own (for example ObjectTilt creates a smoothed helper track),
        // so they must be unlinked and disposed before the object that owns them.
        const controllerIds = [];
        for (const inputId in node.inputs) {
            const input = node.inputs[inputId];
            if (input.isController) {
                controllerIds.push(input.id);
            }
        }

        // Dispose controllers
        for (const controllerId of controllerIds) {
            NodeMan.unlinkDisposeRemove(controllerId);
        }

        // Finally unlink and dispose the object itself. Using unlinkDisposeRemove
        // avoids leaving controller inputs or other graph edges attached.
        NodeMan.unlinkDisposeRemove(nodeId);
    }

    captureObjectForUndo(node) {
        const {id, displayName, fixedObjectPositionID} = node;
        const positionID = fixedObjectPositionID ?? id + "_manualPosition";
        const position = NodeMan.get(positionID);
        const lla = position._LLA.slice();
        const agl = position.agl;
        const track = TrackManager.trackForObject(id);
        const trackID = track?.objectID === id ? track.trackID : null;
        const nameShared = track?.nameShared;
        const mods = captureNodeMods([id, positionID, ...ownedSubNodeIds(id, Object.keys(NodeMan.list))]);
        const restoreChoices = captureTrackChoices(id);
        return () => {
            const object = this.createFixedObject(id, positionID, lla, agl, displayName);
            if (!fixedObjectPositionID) delete object.fixedObjectPositionID;
            const liveTrack = trackID && TrackManager.get(trackID, false);
            if (liveTrack) Object.assign(liveTrack, {objectID: id, nameShared});
            restoreNodeMods(mods);
            restoreChoices();
            NodeMan.recalculateAllRootFirst();
        };
    }

    deleteObjectWithUndo(node) {
        const {id, displayName} = node;
        const restore = this.captureObjectForUndo(node);
        const remove = () => this.deleteObject(NodeMan.get(id));
        remove();
        UndoManager.add({description: "Delete " + displayName, undo: restore, redo: remove});
    }

    /**
     * Delete a 3D object the user made. This is the ONE way to remove such an object: its
     * Delete Object button, Delete Track's "Delete Track and Object", Remove All Tracks, and
     * the undo of each way to add one all come here. Do not remove the nodes of an object
     * anywhere else: an object has more than its nodes, and a second way to delete it will
     * miss some of that.
     *
     * Closes its panel, detaches it from its track (the track stays), takes it out of the
     * track selectors, and removes every node it made: its sub-nodes (`<id>_size`, its
     * controllers, its Location, ...), the object, and a fixed object's position node.
     * @param {CNode3DObject} node
     */
    deleteObject(node) {
        const id = node?.id;
        if (!id || !NodeMan.exists(id)) return;

        for (const menu of [...(Globals.menuBar?.persistentMenus ?? [])]) {
            if (menu._mirrorSource === node.gui) menu.destroy();
        }
        this.clearEditingObject(node);
        node.powerNetworkOwner?.removeSupport(node.id);

        const trackOb = TrackManager.trackForObject(id);
        if (trackOb?.objectID === id) TrackManager.detachObject(trackOb);

        // The Location of the object (addObjectLocation) listens to its Position and to its
        // name. The listeners go first, so that nothing below puts the object back.
        for (const [event, listener] of node.locationListeners ?? []) EventManager.removeEventListener(event, listener);
        node.locationListeners = null;
        // While its Position is Manual, the object is an option in the track selectors. The
        // option must go before the nodes: a node that is removed takes its graph links with
        // it, but not the rows of the menus.
        unlistManualObject(node);

        const positionID = node.fixedObjectPositionID;
        // Sub-nodes first, the object last, so no node is disposed holding a link to a
        // disposed object (the same order as the create-object undo).
        for (const subId of ownedSubNodeIds(id, Object.keys(NodeMan.list))) {
            if (NodeMan.exists(subId)) NodeMan.unlinkDisposeRemove(subId);
        }
        this.disposeObjectWithControllers(id);
        if (positionID && NodeMan.exists(positionID)) NodeMan.unlinkDisposeRemove(positionID);

        requestCameraFocusSync();
        setRenderOne(true);
    }

    setupSettingsMenu() {
        // Rebuild each sitch change (non-perm contents get destroyed)
        if (this._settingsMenuAdded) return;
        this._settingsMenuAdded = true;

        // Create Settings folder in the Sitrec menu
        const tooltipText = getEffectiveUserID() > 0
            ? t("custom.settings.tooltipLoggedIn")
            : t("custom.settings.tooltipAnonymous");

        const settingsFolder = guiMenus.main.addFolder(t("custom.settings.title"))
            .tooltip(tooltipText)
            .close();

        addChannelSettings(settingsFolder);

        const displaySettingsFolder = settingsFolder.addFolder(t("custom.settings.displaySettings.title"))
            .tooltip(t("custom.settings.displaySettings.tooltip"))
            .close();

        Globals.settings.language = getCurrentLanguage();

        displaySettingsFolder.add(Globals.settings, "language", SUPPORTED_LANGUAGE_OPTIONS)
            .name(t("custom.settings.language.label"))
            .tooltip(t("custom.settings.language.tooltip"))
            .onChange((value) => {
                const previousLanguage = getCurrentLanguage();
                const normalizedLanguage = setLanguage(value);
                Globals.settings.language = normalizedLanguage;
                this.saveGlobalSettings(true);

                if (normalizedLanguage !== previousLanguage) {
                    window.location.reload();
                }
            })
            .listen();

        // Dark / light theme of the menus, and of every view that has a Dark / Light button.
        // No reload: setGlobalTheme() changes the CSS and sets all the views (Theme.js).
        displaySettingsFolder.add(Globals.settings, "theme", {
            [t("custom.settings.theme.options.classic")]: "",
            [t("custom.settings.theme.options.dark")]: "dark",
            [t("custom.settings.theme.options.light")]: "light",
        })
            .name(t("custom.settings.theme.label"))
            .tooltip(t("custom.settings.theme.tooltip"))
            .onChange((value) => {
                setGlobalTheme(value);
                this.saveGlobalSettings(true);
            })
            .listen();

        // Bulk preset that drives the render-perf knobs in Performance Tweaks
        // below. Selecting Custom is also what every individual onChange does,
        // so the preset just shows "Custom" once any sub-setting is hand-tuned.
        settingsFolder.add(Globals.settings, "performancePreset", PERFORMANCE_PRESET_NAMES)
            .name(t("custom.settings.performancePreset.label"))
            .tooltip(t("custom.settings.performancePreset.tooltip"))
            .onChange((value) => {
                const starsMain = Globals.settings.startupStarsMain;
                applyPerformancePreset(value);
                applyRenderPerformanceSettings();
                // Only a preset that changes Stars in New Sitch Main changes the open sitch's stars.
                if (Globals.settings.startupStarsMain !== starsMain) applyStarsInNewSitchMain();
                this.saveGlobalSettings(true);
            })
            .listen();

        // The five individual knobs the preset controls. Grouped into a
        // closed sub-folder so the preset stays the front-door control and
        // the tweaks only show up when the user opens the folder.
        const tweaksFolder = settingsFolder.addFolder("Performance Tweaks").close()
            .tooltip("The separate settings that Performance Preset sets.\n"
                + "A change to one of them sets Performance Preset to Custom.");

        // Render Scale: scales offscreen render targets + canvas pixel ratio.
        // Squared cost: 0.5 = ~1/4 GPU pixel work. Largest single perf knob.
        tweaksFolder.add(Globals.settings, "renderScale", {
            "100% (Native)": 1,
            "85%": 0.85,
            "70%": 0.7,
            "50% (Half)": 0.5,
            "35% (Quarter)": 0.35,
        })
            .name(t("custom.settings.renderScale.label"))
            .tooltip(t("custom.settings.renderScale.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                applyRenderPerformanceSettings();
                this.saveGlobalSettings(true);
            })
            .listen();

        // MSAA samples on the offscreen render target. 0 = disabled (fastest).
        tweaksFolder.add(Globals.settings, "msaaSamples", {
            "Off (fastest)": 0,
            "2x (default)": 2,
            "4x": 4,
            "8x": 8,
        })
            .name(t("custom.settings.msaaSamples.label"))
            .tooltip(t("custom.settings.msaaSamples.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                applyRenderPerformanceSettings();
                this.saveGlobalSettings(true);
            })
            .listen();

        // Tile Segments — terrain mesh resolution per tile.
        tweaksFolder.add(Globals.settings, "tileSegments", [16, 32, 64, 128])
            .name(t("custom.settings.tileSegments.label"))
            .tooltip(t("custom.settings.tileSegments.tooltip"))
            .onFinishChange(() => {
                Globals.settings.performancePreset = "Custom";
                // When selection is finalized, force immediate save and refresh terrain
                this.saveGlobalSettings(true);

                // Refresh terrain with new mesh resolution
                const terrainUI = NodeMan.get("terrainUI", false);
                if (terrainUI) {
                    terrainUI.doRefresh();
                }
            })
            .listen();

        // Tile Detail — how fine the terrain map tiles are drawn (the texture map's error
        // target). Fewer, coarser tiles mean fewer draw calls, the largest cost with a software
        // renderer. The elevation map keeps its own detail, so elevations do not change.
        tweaksFolder.add(Globals.settings, "tileDetail", {
            "100%": 1,
            "70%": 0.7,
            "50%": 0.5,
            "35%": 0.35,
        })
            .name(t("custom.settings.tileDetail.label"))
            .tooltip(t("custom.settings.tileDetail.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                this.saveGlobalSettings(true);
                NodeMan.get("terrainUI", false)?.requestSubdivisionPass?.();
            })
            .listen();

        // Atmosphere — the look view's sky gradient and distance haze. Off is faster on a slow
        // or software renderer; the sitch's own atmosphere settings do not change.
        tweaksFolder.add(Globals.settings, "atmosphere")
            .name(t("custom.settings.atmosphere.label"))
            .tooltip(t("custom.settings.atmosphere.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                this.saveGlobalSettings(true);
                setRenderOne(true);
            })
            .listen();

        // Stars in New Sitch Main — the main view's Show > Celestial > Stars and Planets, now and
        // in every new sitch (StartupDefaults.newSitchStarsMain). A saved sitch keeps its own.
        tweaksFolder.add(Globals.settings, "startupStarsMain")
            .name(t("custom.settings.startupStarsMain.label"))
            .tooltip(t("custom.settings.startupStarsMain.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                applyStarsInNewSitchMain();
                this.saveGlobalSettings(true);
            })
            .listen();

        // Max Details — terrain detail level cap.
        tweaksFolder.add(Globals.settings, "maxDetails", 5, 30, 1)
            .name(t("custom.settings.maxDetails.label"))
            .tooltip(t("custom.settings.maxDetails.tooltip"))
            .onChange((value) => {
                // Sanitize the value
                const newValue = Math.max(5, Math.min(30, Math.round(value)));
                Globals.settings.maxDetails = newValue;
            })
            .onFinishChange(() => {
                // Flip preset to Custom only on release so dragging the slider
                // doesn't write the preset string on every frame of the gesture.
                Globals.settings.performancePreset = "Custom";
                // When we release the slider, force immediate save and recalculate everything
                this.saveGlobalSettings(true);

                // Recalculate terrain to avoid holes when going from high to low detail
                const terrainNode = NodeMan.get("terrainUI", false);
                if (terrainNode) {
                    console.log("Calling terrainNode.doRefresh()");
                    terrainNode.doRefresh();
                }
            })
            .listen();

        // FPS Limit — caps the requestAnimationFrame loop.
        tweaksFolder.add(Globals.settings, "fpsLimit", [60, 30, 20, 15])
            .name(t("custom.settings.fpsLimit.label"))
            .tooltip(t("custom.settings.fpsLimit.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                this.saveGlobalSettings(true);
            })
            .listen();

        // V5 OBB tile-culling controls. Admin-only — these are debug knobs
        // for graduating modes per-view, not user-facing settings.
        if (isAdmin()) {
            const TBM_OPTIONS = { Legacy: "legacy", Metrics: "metrics", Sphere: "sphere", OBB: "obb" };
            tweaksFolder.add(Globals.tileBoundsMode, "mainView", TBM_OPTIONS)
                .name("Tile Culling (main)")
                .tooltip("Admin debug. How the main view tests each terrain tile against the camera view, to skip tiles that are out of sight.\n"
                    + "Legacy: a sphere at sea level.\n"
                    + "Metrics: as Legacy, and also collects the new bounds and counters.\n"
                    + "Sphere: a sphere measured from the tile.\n"
                    + "OBB: the measured sphere, then an OBB (oriented bounding box) test. The default.")
                .listen();
            tweaksFolder.add(Globals.tileBoundsMode, "lookView", TBM_OPTIONS)
                .name("Tile Culling (look)")
                .tooltip("Admin debug. The same as Tile Culling (main), for the look view.")
                .listen();
            // Reach Cull is a V5 Phase 4 placeholder — Globals.enableReachCull
            // exists for the URL parser and stats counter, but no code in the
            // cull pipeline reads it yet. Hide the GUI control until Phase 4
            // ships so users don't toggle a no-op.
            tweaksFolder.add(Globals, "showTileOBB")
                .name("Show Tile OBB")
                .tooltip("Admin debug. Draw each terrain tile's OBB (oriented bounding box) as lines, for tiles at zoom 3 and above.\n"
                    + "Green: measured from the tile's mesh or elevation data.\n"
                    + "Yellow: inherited from a measured parent tile.\n"
                    + "Red: the global default.")
                .listen();
        }

        // Max Resolution — caps the per-frame video texture size used for
        // motion analysis / tracking. Now preset-controlled, so changes flip
        // performancePreset to Custom like the other tweaks.
        tweaksFolder.add(Globals.settings, "videoMaxSize", ["None", "1080P", "720P", "480P", "360P"])
            .name(t("custom.settings.maxResolution.label"))
            .tooltip(t("custom.settings.maxResolution.tooltip"))
            .onChange(() => {
                Globals.settings.performancePreset = "Custom";
                this.saveGlobalSettings(true);
            })
            .listen();

        // The assistant's settings exist only when there is an assistant. With
        // CHATBOT_ENABLED off (a hardened deployment, or any site without the relay) the
        // chat view is never built, there are no models to list, and a model dropdown
        // reading "Loading..." forever is a false promise. The controllers stay null; every
        // later user of them already checks for that.
        this.availableChatModels = [];
        this.chatModelController = null;
        this.voiceModelController = null;
        if (getEnvBool("CHATBOT_ENABLED", process.env.CHATBOT_ENABLED)) {
            const aiSettingsFolder = settingsFolder.addFolder(t("custom.settings.aiSettings.title"))
                .tooltip(t("custom.settings.aiSettings.tooltip"))
                .close();

            // Add AI Model selector dropdown (bound directly to Globals.settings.chatModel)
            this.chatModelController = aiSettingsFolder.add(Globals.settings, "chatModel", { "Loading...": "" })
                .name(t("custom.settings.aiModel.label"))
                .tooltip(t("custom.settings.aiModel.tooltip"))
                .onChange(() => {
                    this.saveGlobalSettings(true);
                });

            // Registered HERE, next to the control it belongs to, and before Voice Model below.
            // A deferred mirror request is fulfilled the moment its source registers, so the
            // registration order decides the order the twins appear in the Assistant menu —
            // registering Voice Model first put it above AI Model there while Settings had them
            // the other way round.
            //
            // The mirror stays in sync with this dropdown — value, option list, and onChange.
            registerMirrorSource("chatModel", this.chatModelController);

            const focusController = aiSettingsFolder.add(Globals.settings, "byokSitrecFocused")
                .name(t("custom.settings.byokSitrecFocused.label"))
                .tooltip(t("custom.settings.byokSitrecFocused.tooltip"))
                .onChange((focused) => {
                    this.saveGlobalSettings(true);
                    NodeMan.get("chatView", false)?.voiceSession?.refreshTools();
                    if (!focused) {
                        showChoice(t("custom.settings.byokSitrecFocused.costWarning"), {
                            title: t("custom.settings.byokSitrecFocused.costTitle"),
                            options: [{label: t("misc.ok"), value: true, primary: true}],
                        });
                    }
                })
                .listen();
            registerMirrorSource("byokSitrecFocused", focusController);

            // The spoken assistant's model. A separate control from AI Model because it is a
            // separate API: OpenAI's realtime models serve /v1/realtime over WebRTC and cannot
            // be called through chat completions, so the two lists have no overlap at all.
            this.voiceModelController = aiSettingsFolder
                .add(Globals.settings, "voiceModel", {"Loading…": ""})
                .name(t("custom.settings.voiceModel.label"))
                .tooltip(t("custom.settings.voiceModel.tooltip"))
                .onChange(() => {
                    this.saveGlobalSettings(true);
                });
            // Mirrorable into other menus, exactly as AI Model is — the Assistant header is
            // where the microphone lives, so that is where the model it will use belongs.
            registerMirrorSource("voiceModel", this.voiceModelController);
            this.updateVoiceModelSelector();

            // Directly under the dropdown it governs, because that is the only place it makes
            // sense: it is a control over what that list contains, not a separate preference.
            aiSettingsFolder.add(Globals.settings, "enableOldAIModels")
                .name(t("custom.settings.enableOldAIModels.label"))
                .tooltip(t("custom.settings.enableOldAIModels.tooltip"))
                .onChange(() => {
                    this.saveGlobalSettings(true);
                    this.updateChatModelSelector();
                })
                .listen();

            // Own-key models only. Sitrec-provided models keep their server-side settings.
            aiSettingsFolder.add(Globals.settings, "aiEffort", {
                [t("custom.settings.aiEffort.options.low")]: "low",
                [t("custom.settings.aiEffort.options.medium")]: "medium",
                [t("custom.settings.aiEffort.options.high")]: "high",
                [t("custom.settings.aiEffort.options.xhigh")]: "xhigh",
                [t("custom.settings.aiEffort.options.max")]: "max",
            })
                .name(t("custom.settings.aiEffort.label"))
                .tooltip(t("custom.settings.aiEffort.tooltip"))
                .onChange(() => this.saveGlobalSettings(true))
                .listen();

            aiSettingsFolder.add(Globals.settings, "aiRefusalFallback")
                .name(t("custom.settings.aiRefusalFallback.label"))
                .tooltip(t("custom.settings.aiRefusalFallback.tooltip"))
                .onChange(() => this.saveGlobalSettings(true))
                .listen();
        }

        // BYOK (Bring Your Own Key): one dialog for every credential the user supplies —
        // the AI assistant, tile providers, data feeds — plus each one's usage and limits.
        // Deliberately NOT gated on CHATBOT_ENABLED: terrain and data keys matter just as
        // much in a build with no assistant.
        settingsFolder
            .add({apiKeys: () => this.showApiKeyDialog()}, "apiKeys")
            .name(t("custom.settings.apiKeys.label"))
            .tooltip(t("custom.settings.apiKeys.tooltip"));

        // Only when the installation's ALLOW_OVERRIDE lets a user override something.
        if (envOverrideAvailable()) {
            settingsFolder
                .add({envOverride: () => this.editEnvOverride()}, "envOverride")
                .name(t("custom.settings.envOverride.label"))
                .tooltip(t("custom.settings.envOverride.tooltip"));
        }

        // Add Center Sidebar toggle
        displaySettingsFolder.add(Globals.settings, "centerSidebar")
            .name(t("custom.settings.centerSidebar.label"))
            .tooltip(t("custom.settings.centerSidebar.tooltip"))
            .onChange((value) => {
                Globals.settings.centerSidebar = Boolean(value);
                this.saveGlobalSettings(true);
            })
            .listen();

        // Add Show Attribution toggle
        displaySettingsFolder.add(Globals.settings, "showAttribution")
            .name(t("custom.settings.showAttribution.label"))
            .tooltip(t("custom.settings.showAttribution.tooltip"))
            .onChange((value) => {
                Globals.settings.showAttribution = Boolean(value);
                this.saveGlobalSettings(true);
                const terrainUI = NodeMan.get("terrainUI", false);
                if (terrainUI) terrainUI.updateAttribution();
            })
            .listen();

        displaySettingsFolder.add(Globals.settings, "showFilename")
            .name(t("custom.settings.showFilename.label"))
            .tooltip(t("custom.settings.showFilename.tooltip"))
            .onChange((value) => {
                Globals.settings.showFilename = Boolean(value);
                this.saveGlobalSettings(true);
                updateFilenameOverlay();
            })
            .listen();

        // I, O, F, U, E, C, X, ; ' and 1-8 need Alt (Option on a Mac) while this is on. The K
        // overlay is rebuilt every frame from the setting, so it follows at once.
        settingsFolder.add(Globals.settings, "requireAltForShortcuts")
            .name(t("custom.settings.requireAltForShortcuts.label"))
            .tooltip(t("custom.settings.requireAltForShortcuts.tooltip"))
            .onChange((value) => {
                Globals.settings.requireAltForShortcuts = Boolean(value);
                this.saveGlobalSettings(true);
                setRenderOne(true);
            })
            .listen();

        updateFilenameOverlay();

        this.setupStartupSettings(settingsFolder);

        // Fetch available models from server
        this.fetchAvailableChatModels();
        // ...and, in parallel, the models the user's OWN keys reach. Fire-and-forget, like
        // the line above: startup ordering here is timing-sensitive and must not grow an
        // await. The dropdown renders from the cached catalogue immediately and is rebuilt
        // when the network answers.
        this.refreshBYOKModelCatalog();
    }

    updateVoiceModelSelector() {
        if (!this.voiceModelController) return;
        const models = getVoiceModels();
        // Empty value = "the built-in default", which is what an untouched setting holds.
        // Naming the model it resolves to keeps the option honest rather than mysterious.
        const options = {[`Default (${DEFAULT_VOICE_MODEL})`]: ""};
        for (const m of models) options[m.label] = m.model;
        this.voiceModelController.options(options);

        // A saved id can outlive the key that listed it. Fall back to the default rather
        // than leaving the dropdown showing a model the session would then fail to reach.
        const saved = Globals.settings.voiceModel;
        if (saved && !models.some(m => m.model === saved)) {
            Globals.settings.voiceModel = "";
            this.saveGlobalSettings(true);
        }
        this.voiceModelController.updateDisplay();

        // The options() call above reaches the twins through MenuMirror's patch, but the
        // value assignment on the stale-id path bypasses onChange, so any mirror would keep
        // showing the model that is no longer on offer. Re-align them all.
        syncMirroredSource("voiceModel");
    }

    // Ask each AI provider what its key can reach, then rebuild the dropdown.
    //
    // `force` on a key change, because the answer depends on the key that just changed;
    // the passive startup call honours the catalogue's own 24h freshness window instead of
    // making a network round trip every load.
    async refreshBYOKModelCatalog(force = false) {
        try {
            await primeModelCatalog();
            this.updateChatModelSelector();     // paint the cached lists at once
            this.updateVoiceModelSelector();
            await refreshModelCatalog({force});
        } catch (e) {
            console.warn('Could not refresh the BYOK model catalogue:', e);
        }
        this.updateChatModelSelector();
        this.updateVoiceModelSelector();
    }

    /**
     * "New Sitch Startup" — the handful of settings that describe how a sitch you
     * START should begin, rather than how the app behaves. Nothing here touches the
     * sitch already on screen; they are read by applyStartupDefaults() (and by the
     * CSituation constructor, for units) the next time a sitch is started.
     *
     * @param {object} settingsFolder - the parent Settings folder
     */
    setupStartupSettings(settingsFolder) {
        const startupFolder = settingsFolder.addFolder(t("custom.settings.startup.title"))
            .tooltip(t("custom.settings.startup.tooltip"))
            .close();

        startupFolder.add(Globals.settings, "startupUnits", SELECTABLE_UNITS)
            .name(t("custom.settings.startupUnits.label"))
            .tooltip(t("custom.settings.startupUnits.tooltip"))
            .onChange(() => this.saveGlobalSettings(true))
            .listen();

        startupFolder.add(Globals.settings, "startupLocation")
            .name(t("custom.settings.startupLocation.label"))
            .tooltip(t("custom.settings.startupLocation.tooltip"))
            .onChange((value) => {
                Globals.settings.startupLocation = Boolean(value);
                this.saveGlobalSettings(true);
            })
            .listen();

        // Typed/pasted, never dragged, so no slider — and snap off (the last add()
        // argument) so the step does not round a coordinate you paste in. Same
        // treatment the Lat/Lon boxes in the Camera menu get.
        // The number fields save DEBOUNCED on change and immediately on commit: a
        // lil-gui number box fires onChange on every keystroke, so an immediate save
        // there would be one server round trip per character typed. onChange still has
        // to save at all, because a pasted lat/lon pair arrives via setValue() and
        // never reaches onFinishChange.
        const saveNumber = () => this.saveGlobalSettings();
        const saveNumberNow = () => this.saveGlobalSettings(true);

        const latController = startupFolder.add(Globals.settings, "startupLat", -90, 90, 0.0001, false)
            .noSlider()
            .name(t("custom.settings.startupLat.label"))
            .tooltip(t("custom.settings.startupLat.tooltip"))
            .onChange(saveNumber)
            .onFinishChange(saveNumberNow)
            .listen();

        const lonController = startupFolder.add(Globals.settings, "startupLon", -180, 180, 0.0001, false)
            .noSlider()
            .name(t("custom.settings.startupLon.label"))
            .tooltip(t("custom.settings.startupLon.tooltip"))
            .onChange(saveNumber)
            .onFinishChange(saveNumberNow)
            .listen();

        // So these boxes take the same formats as every other coordinate box in
        // Sitrec — D M S, hemisphere letters, MGRS, or a whole "lat, lon" pair
        // pasted into the latitude field.
        attachLatLonInputs(latController, lonController);

        startupFolder.add(Globals.settings, "startupAlt", 0, 100000, 1, false)
            .noSlider()
            .name(t("custom.settings.startupAlt.label"))
            .tooltip(t("custom.settings.startupAlt.tooltip"))
            .onChange(saveNumber)
            .onFinishChange(saveNumberNow)
            .listen();

        // Only offered to users whose Terrain menu would show the buildings toggle
        // at all — i.e. with the permission and a usable provider key. For anyone
        // else this would be a switch wired to nothing.
        const buildings = buildingSourceAvailability();
        if (buildings.hasCesium || buildings.hasGoogle) {
            startupFolder.add(Globals.settings, "startupBuildings")
                .name(t("custom.settings.startupBuildings.label"))
                .tooltip(t("custom.settings.startupBuildings.tooltip"))
                .onChange((value) => {
                    Globals.settings.startupBuildings = Boolean(value);
                    this.saveGlobalSettings(true);
                })
                .listen();
        }
    }

    async fetchAvailableChatModels() {
        // With the assistant off, the server has no chat endpoint to ask (a hardened
        // deployment omits the file altogether), so the request would only produce a
        // 404 and a parse error in the console. Same empty result, no request.
        if (!getEnvBool("CHATBOT_ENABLED", process.env.CHATBOT_ENABLED)) {
            this.availableChatModels = [];
            this.updateChatModelSelector();
            return;
        }
        try {
            const res = await fetch(withTestUser(SITREC_SERVER + 'chatbot.php?fetchModels=1'));
            const data = await res.json();
            this.availableChatModels = data.models || [];
            this.updateChatModelSelector();
        } catch (e) {
            console.error('Failed to fetch chat models:', e);
            this.availableChatModels = [];
            this.updateChatModelSelector();
        }
    }

    updateChatModelSelector() {
        if (!this.chatModelController) return;

        // The server's per-tier models, plus the user's own-key models when a BYOK key is
        // stored. Both kinds live in one dropdown; the "(your key)" labels and the distinct
        // provider-specific BYOK tokens keep them apart, so picking one never silently
        // changes who is paying.
        const selectable = [...this.availableChatModels];
        if (Globals.hasByokKeys) {
            // Whatever each stored, enabled key actually reaches — the provider's own
            // /v1/models, not a shortlist Sitrec would have to keep up to date. Trimmed to
            // each vendor's newest generation unless the user asked for the rest; the
            // model currently selected is kept either way, so turning the option off
            // cannot silently move them to a different model.
            const selected = (Globals.settings.chatModel || "").split(":").slice(1).join(":");
            selectable.push(...getBYOKModels({
                includeOlder: !!Globals.settings.enableOldAIModels,
                keep: selected || null,
            // isProviderConfigured, not hasCachedKey: a custom endpoint is configured by
            // its address and normally carries no key at all.
            }).filter(model => isProviderConfigured(model.keyProvider)));
        }

        // Build options object: {label: "provider:model", ...}
        const options = {};
        for (const model of selectable) {
            options[model.label] = `${model.provider}:${model.model}`;
        }

        if (Object.keys(options).length === 0) {
            options["No models available"] = "";
        }

        // Update the controller with new options
        this.chatModelController.options(options);

        // Validate saved setting and select appropriate model
        const savedModel = Globals.settings.chatModel;
        const validValues = Object.values(options);

        if (savedModel && validValues.includes(savedModel)) {
            // Saved model is valid, use it - just refresh the display
            this.chatModelController.updateDisplay();
        } else if (selectable.length > 0) {
            // Saved model invalid or empty, use first available
            const firstModel = selectable[0];
            Globals.settings.chatModel = `${firstModel.provider}:${firstModel.model}`;
            this.chatModelController.updateDisplay();
            this.saveGlobalSettings(true);
        }

        // The value changes above bypass the controller's onChange, so any mirror of this
        // dropdown (e.g. the Assistant header "AI Model") would keep showing the old value.
        // Re-align all mirrors to the now-current chatModel.
        syncMirroredSource("chatModel");
    }

    // Open the shared credential manager, then re-sync anything that depends on which
    // keys exist: the synchronous cache terrain reads at construction time, and the AI
    // model dropdown, which only offers "(your key)" entries when a key is stored.
    async showApiKeyDialog() {
        // Passed as the dialog's per-change callback AND run again once it closes. Per
        // change matters because the dialog can sit open while the rest of the app holds
        // stale state — clearing a key otherwise left hasByokKeys true and the model
        // dropdown still offering "(your key)" entries backed by nothing.
        const resync = async () => {
            await primeKeyCache();
            try {
                Globals.hasByokKeys = await byokHasAnyKey();
            } catch (e) {
                Globals.hasByokKeys = false;
            }
            // A selection can outlive the key that made it valid. Drop back to a server
            // model rather than leaving the assistant pointed at a provider we have no
            // credential for; updateChatModelSelector then picks the first available.
            const selectedProvider = (Globals.settings.chatModel || "").split(":", 1)[0];
            if (isBYOKProvider(selectedProvider)
                && !isProviderConfigured(keyProviderForBYOK(selectedProvider))) {
                    Globals.settings.chatModel = "";
                    this.saveGlobalSettings(true);
                }
            this.updateChatModelSelector();
            // The key that just changed decides which models are on offer, so re-ask
            // rather than trusting the cached catalogue.
            await this.refreshBYOKModelCatalog(true);
        };
        await showKeyDialog(resync);
        await resync();
    }

    // Upgrade legacy camera smoothing tracks to dynamic smoothing controls.
    // This keeps older custom sitches compatible without requiring data/custom/SitCustom.js edits.
    upgradeCameraSmoothingControls(index = 1) {
        const smoothTrack = cameraNode("cameraTrackSwitchSmooth", index);
        if (!smoothTrack) return;
        if (typeof smoothTrack._setupDynamicSmoothingGUI !== "function") return;

        const cameraFolder = guiMenus.camera ?? guiMenus.physics;
        let smoothingFolder = index === 1 && cameraFolder.getFolder?.("Smoothing");
        if (!smoothingFolder) {
            smoothingFolder = cameraFolder.addFolder("Smoothing");
        }
        smoothingFolder.close();
        smoothingFolder.tooltip("Smoothing of the camera position track (Camera > Location > Position). "
            + "The look camera, the displayed camera track and the camera LOS use the smoothed track.");

        const migrateInputToSmoothingFolder = (inputName, nodeId, defaultValue, start, end, step, desc, tooltip = undefined) => {
            nodeId = cameraId(nodeId, index);
            const existingInput = smoothTrack.in[inputName];
            let value = defaultValue;

            if (existingInput?.value !== undefined) {
                value = existingInput.value;
            } else if (existingInput?.v0 !== undefined) {
                value = existingInput.v0;
            }

            if (existingInput && existingInput.gui === smoothingFolder) {
                if (tooltip) existingInput.guiEntry?.tooltip(tooltip);
                return existingInput;
            }

            if (existingInput) {
                smoothTrack.removeInput(inputName);
                if (existingInput.outputs.length === 0) {
                    NodeMan.unlinkDisposeRemove(existingInput.id);
                }
            }

            let inputNode = NodeMan.get(nodeId, false);
            if (inputNode && inputNode.gui !== smoothingFolder && inputNode.outputs.length === 0) {
                NodeMan.unlinkDisposeRemove(inputNode.id);
                inputNode = null;
            }

            if (!inputNode) {
                inputNode = new CNodeGUIValue({
                    id: nodeId,
                    value,
                    start,
                    end,
                    step,
                    desc,
                    tooltip,
                }, smoothingFolder);
            }

            if (smoothTrack.in[inputName] !== inputNode) {
                smoothTrack.addMoreInputs({[inputName]: inputNode});
            }
            if (tooltip) inputNode.guiEntry?.tooltip(tooltip);

            return inputNode;
        };

        migrateInputToSmoothingFolder("window", "cameraTrackSwitchSmooth_windowValue", 20, 0, 1000, 1, "Camera Smooth Window",
            "Number of frames in the smoothing window for the camera position track. 0 = no smoothing.\n"
            + "The Spline method uses it for the Savitzky-Golay pass before it fits the spline.");
        migrateInputToSmoothingFolder("tension", "cameraTrackSwitchSmooth_tensionValue", 0.5, 0, 1, 0.01, "Camera Catmull Tension",
            "Tension for the legacy catmull method. It shows only when an old save selects that method. "
            + "The chordal spline that the method draws does not use this value.");
        migrateInputToSmoothingFolder("intervals", "cameraTrackSwitchSmooth_intervalsValue", 20, 2, 200, 1, "Camera Catmull Intervals",
            "Number of spline sections along the whole camera track for the Spline method. "
            + "A control point goes every (frames / this value) frames. More sections follow the data more closely.");
        migrateInputToSmoothingFolder("polyOrder", "cameraTrackSwitchSmooth_polyOrderValue", 3, 1, 5, 1, "Camera SavGol Poly Order",
            "Order of the polynomial that the Savitzky-Golay (SavGol) filter fits in each window. "
            + "A higher order keeps sharper curves but smooths less. Used by the savgol and Spline methods.");
        migrateInputToSmoothingFolder("edgeOrder", "cameraTrackSwitchSmooth_edgeOrderValue", 2, 1, 5, 1, "Camera Edge Fit Order",
            "Order of the polynomial fitted to each end of the track to extend it before smoothing, so the ends do not lag. "
            + "Used by the movingPolyEdge, savgol and Spline methods.");
        migrateInputToSmoothingFolder("fitWindow", "cameraTrackSwitchSmooth_fitWindowValue", 100, 3, 1000, 1, "Camera Edge Fit Window",
            "Number of frames at each end of the track that Camera Edge Fit Order fits its polynomial to.");

        if (smoothTrack.smoothingMethodController && smoothTrack.smoothingMethodController.parent !== smoothingFolder) {
            smoothTrack.smoothingMethodController.destroy();
            smoothTrack.smoothingMethodController = null;
        }

        smoothTrack.isDynamicSmoothing = true;
        smoothTrack.guiFolder = smoothingFolder;

        if (smoothTrack.method === "catmull") {
            smoothTrack.method = "spline";
        }
        const validMethods = new Set(["none", "moving", "movingPolyEdge", "sliding", "savgol", "spline"]);
        const methodWasNotExplicitlyModified = Sit.mods?.[smoothTrack.id]?.method === undefined;
        if (methodWasNotExplicitlyModified && (smoothTrack.method === undefined || smoothTrack.method === "moving" || smoothTrack.method === "movingPolyEdge")) {
            smoothTrack.method = "savgol";
        }
        if (!validMethods.has(smoothTrack.method)) {
            smoothTrack.method = "savgol";
        }

        smoothTrack._setupDynamicSmoothingGUI();
        smoothTrack._updateParameterVisibility?.();
        smoothTrack.recalculateCascade();
    }

    /**
     * Handle GUI order change events by refreshing any mirrors that depend on the changed GUI
     * @param {GUI} changedGui - The GUI that had its order changed
     */
    handleGUIOrderChange(changedGui) {
        // Find all standalone menus that mirror this GUI or any of its ancestors
        const allContainers = Array.from(document.querySelectorAll('[id^="menuBarDiv_"]'));

        allContainers.forEach((container) => {
            const gui = container._gui;
            if (gui && gui._standaloneContainer && gui._mirrorSource) {
                // Check if this mirror depends on the changed GUI
                if (this.isGUIRelated(gui._mirrorSource, changedGui)) {
                    // Force an immediate update of this mirror
                    setTimeout(() => this.updateMirror(gui), 0);
                }
            }
        });
    }

    /**
     * Check if a source GUI is related to (contains or is contained by) a changed GUI
     * @param {GUI} sourceGui - The source GUI of a mirror
     * @param {GUI} changedGui - The GUI that was changed
     * @returns {boolean} True if they are related
     */
    isGUIRelated(sourceGui, changedGui) {
        // Check if they are the same GUI
        if (sourceGui === changedGui) {
            return true;
        }

        // Check if changedGui is a child of sourceGui
        let current = changedGui.parent;
        while (current) {
            if (current === sourceGui) {
                return true;
            }
            current = current.parent;
        }

        // Check if sourceGui is a child of changedGui
        current = sourceGui.parent;
        while (current) {
            if (current === changedGui) {
                return true;
            }
            current = current.parent;
        }

        return false;
    }

    // CustomManager.setup() is called whenever we are setting up a new sitch
    // It's called from setupFunctions() in index.js AFTER the non-deferred run of SituationSetupFromData
    // So at this point the sitch noded will be set up, and youcan add more

    setupVideoInfoMenu() {
        if (!NodeMan.exists("videoInfo") && NodeMan.exists("video")) {
            new CNodeVideoInfoUI({
                id: "videoInfo",
                relativeTo: "video",
                visible: true,
                passThrough: true,
            });
        }

        const videoInfo = NodeMan.get("videoInfo", false);
        if (!videoInfo) return;

        videoInfo.setupMenu(guiMenus.video);
    }

    // Look View Readout: a date/time overlay on the look view, added under the
    // "Show" menu. Independent of the Video Readout (separate node + flags).
    // Attached via overlayView (not relativeTo) so it shares the look view's div
    // and behaves as a plain percent-of-canvas overlay (see CNodeSimInfoUI).
    setupSimInfoMenu() {
        if (!NodeMan.exists("lookView")) return;

        if (!NodeMan.exists("simInfo")) {
            new CNodeSimInfoUI({
                id: "simInfo",
                overlayView: "lookView",
                visible: true,
            });
        }

        const simInfo = NodeMan.get("simInfo", false);
        if (!simInfo) return;

        simInfo.setupMenu(guiMenus.showhide);
    }

    // Show > Time Display in Main: the look view's date/time readout (UTC, then the selected time
    // zone), also on the main view, at the same place (bottom right). Off by default; a saved
    // sitch keeps its own value (showTimeDisplayMain in CustomManagerSerialize.js). Its own 2D
    // overlay, so hiding it hides nothing else, and the main view's header menu gets the
    // "timeDisplay" slot (a clock button) only now that the view has one.
    setupMainTimeDisplay() {
        if (NodeMan.exists("mainTimeDisplay")) return;
        const mainView = NodeMan.get("mainView", false);
        if (!mainView) return;
        const overlay = new CNodeViewUI({id: "mainTimeDisplay", overlayView: mainView});
        AddTimeDisplayToUI(overlay, 99.5, 93, -16, "hud", "right", {flag: "showTimeDisplayMain", defaultOn: false});
        overlay.setVisible(true);
    }

    // Wescam MX gimbal OSD overlay on the look view. Created here rather than
    // in the SitCustom definition so sitches saved before it existed get it too.
    // relativeTo (not overlayView) keeps it in the Views menu, matching MQ9UI.
    //
    // Note this runs for every canMod sitch, not just Custom, and it runs BEFORE
    // Sit.setup() — so sitches that build their tracks there (SitAguadilla's
    // jetTrack) have none yet. The node therefore resolves its camera track
    // lazily on first render rather than being gated on one here.
    setupWescamMXUI() {
        if (NodeMan.exists("WescamMXUI")) return;
        if (!NodeMan.exists("lookView") || !NodeMan.exists("lookCamera")) return;

        new CNodeWescamMXUI({
            id: "WescamMXUI",
            camera: "lookCamera",
            relativeTo: "lookView",
            visible: false,
            passThrough: true,
        });
    }

    // Per-frame camera state (mode, focal length, digital zoom, polarity) from a
    // dropped camera data CSV, read by the MX overlay and the look view. Made
    // empty here, for every canMod sitch like the overlay above, so it exists
    // before a save's mods are applied; an empty node saves nothing.
    setupCameraState() {
        if (NodeMan.exists("cameraState")) return;
        if (!NodeMan.exists("lookView") || !NodeMan.exists("lookCamera")) return;

        new CNodeCameraState({id: "cameraState"});
    }

    // Register here so older saved custom sitches also get the optional view.
    setupATFLIRUI() {
        if (NodeMan.exists("ATFLIRUI")) return;
        if (!NodeMan.exists("lookView") || !NodeMan.exists("lookCamera")) return;

        new CNodeATFLIRUI({
            id: "ATFLIRUI",
            camera: "lookCamera",
            relativeTo: "lookView",
            visible: false,
            passThrough: true,
            defaultFontSize: 3.5,
            defaultFontColor: "hud",
        });
    }

    // Milliradian reticle and clock of a handheld thermal imager. Registered here,
    // like the ATFLIR display, so older saved custom sitches also get the view.
    setupMradReticleUI() {
        if (NodeMan.exists("MradReticleUI")) return;
        if (!NodeMan.exists("lookView") || !NodeMan.exists("lookCamera")) return;

        new CNodeMradReticleUI({
            id: "MradReticleUI",
            menuName: t("mradReticle.menuName"),
            camera: "lookCamera",
            relativeTo: "lookView",
            visible: false,
            passThrough: true,
        });
    }

    setupOSDDataSeriesController() {
        if (!NodeMan.exists("osdDataSeriesController")) {
            new CNodeOSDDataSeriesController({
                id: "osdDataSeriesController",
            });
        }
    }

    // Per-sitch wiring for the Simple Flight Sim folder. Creates the
    // racetrack-pattern controls (legLength, transitionTime) and the
    // optional bank-roll flag for the look camera, then wires them into
    // the existing flight-sim JetTrack and lookCamera. Idempotent — safe
    // to re-run on every sitch load (NodeMan.exists guards).
    setupCameraMXRoll(index = 1) {
        if (!NodeMan.exists(cameraId("lookCameraMXRoll", index))) {
            new CNodeGUIFlag({
                id: cameraId("lookCameraMXRoll", index),
                value: false,
                desc: "Roll From MX-Style Camera",
                tooltip: "Roll the look camera as an azimuth-elevation ball turret (WESCAM MX style) would, "
                    + "combining the jet's bank and pitch with the turret's azimuth and elevation.\n\n"
                    + "Unlike an ATFLIR roll-nod pod, an az-el turret adds NO roll in level flight — "
                    + "all of it comes from the aircraft's attitude tilting the turret's vertical axis.",
            }, guiMenus.cameraHeading);
        }

        if (!NodeMan.exists(cameraId("lookCameraMXRollScale", index))) {
            new CNodeGUIValue({
                id: cameraId("lookCameraMXRollScale", index),
                value: 1, start: 0, end: 1, step: 0.01,
                desc: "MX Roll Amount",
                tooltip: "Multiplier on the roll that Roll From MX-Style Camera computes.\n"
                    + "1 = an unstabilized two-axis turret (the full geometric roll).\n"
                    + "0 = a perfectly roll-stabilized turret (level horizon, no roll).\n"
                    + "A real MX-10 is four-axis stabilized, so the truth may lie in between — "
                    + "set this by matching the horizon tilt in the actual video.",
            }, guiMenus.cameraHeading);
        }

        // No target track input: the roll depends on where the camera is ALREADY
        // aimed, which it reads off the camera itself. That keeps it compatible with
        // every heading mode (To Target, Manual, Celestial, Custom Az/El) instead of
        // overriding them.
        if (NodeMan.exists(cameraId("lookCamera", index))
            && NodeMan.exists(cameraId("cameraTrackSwitchSmooth", index))
            && !NodeMan.exists(cameraId("mxRollController", index))) {
            const mxCtrl = new CNodeControllerMXRoll({
                id: cameraId("mxRollController", index),
                cameraIndex: index,
                track: cameraId("cameraTrackSwitchSmooth", index),
                enabled: cameraId("lookCameraMXRoll", index),
                scale: cameraId("lookCameraMXRollScale", index),
            });
            // Added last so it runs AFTER TrackToTrack's lookAt(), which leaves the
            // horizon level for this controller to then tilt.
            NodeMan.get(cameraId("lookCamera", index)).addControllerNode(mxCtrl);
        }

        // Wobble must remain the final pose modifier, including after roll
        // controllers added here. PTZ sync then reads its clean input pose,
        // retaining the computed roll without feeding tracking noise back in.
        NodeMan.get(cameraId("lookCamera", index), false)?.moveControllerToEnd(cameraId("trackingWobbleController", index));

        // Consolidated "Turn Rate Source" dropdown. Selects which signal
        // drives the JetTrack's turn rate input:
        //   Manual Turn Rate   → the user's Turn Rate slider directly
        //   Manual Bank        → g·tan(bank)/V using a manual Bank slider
        //   Horizon Extractor  → g·tan(bank)/V using the horizon-extractor angle
        // Conditional future options (Turn Rate File <name>, Bank File <name>)
        // will plug into the same switch when the data-file infrastructure
        // lands. The switch is the only thing JetTrack reads — swapping
        // options swaps sources without touching downstream consumers.
    }

    setupSimpleFlightSim() {
        if (!guiMenus.simpleFlightSim) return;
        const folder = guiMenus.simpleFlightSim;
        folder.tooltip("A simple flight simulator that makes a jet track for the camera. "
            + "It starts at the Manual camera position, flies at TAS and drifts with the local wind.\n"
            + "Used when Camera > Location > Position is Flight Sim.");

        if (!NodeMan.exists("legLength")) {
            new CNodeGUIValue({
                id: "legLength",
                value: 0,
                start: 0,
                end: 600,
                step: 0.1,
                desc: "Leg Length",
                tooltip: "Seconds of straight flight between 180° turns (0 disables the racetrack pattern)",
            }, folder);
        }
        if (!NodeMan.exists("transitionTime")) {
            new CNodeGUIValue({
                id: "transitionTime",
                value: 3,
                start: 0,
                end: 10,
                step: 0.1,
                desc: "Transition Time",
                tooltip: "Seconds to ramp the turn rate from 0 to the full Turn Rate at the start and end of each 180° turn",
            }, folder);
        }
        if (!NodeMan.exists("climbRate")) {
            new CNodeGUIValue({
                id: "climbRate",
                value: 0,
                start: -1000,
                end: 1000,
                step: 1,
                desc: "Climb Rate",
                tooltip: "Vertical speed in feet per minute; positive climbs, negative descends. "
                    + "Applied along local up, so it changes altitude rather than pitching the "
                    + "flight path. Has no effect in terrain-following (AGL) mode.",
            }, folder);
        }

        // Wire racetrack + climb inputs into the JetTrack. JetTrack was constructed
        // before these nodes existed (sitch object processed first), so
        // optionalInputs left them undefined — patch them in now.
        if (NodeMan.exists("flightSimCameraPosition")) {
            const jt = NodeMan.get("flightSimCameraPosition");
            const legLengthNode = NodeMan.get("legLength");
            const transitionNode = NodeMan.get("transitionTime");
            const climbRateNode = NodeMan.get("climbRate");
            const wiredNew = jt.in.legLength !== legLengthNode
                || jt.in.transitionTime !== transitionNode
                || jt.in.climbRate !== climbRateNode;
            if (jt.in.legLength !== legLengthNode) {
                jt.addMoreInputs({legLength: legLengthNode});
            }
            if (jt.in.transitionTime !== transitionNode) {
                jt.addMoreInputs({transitionTime: transitionNode});
            }
            if (jt.in.climbRate !== climbRateNode) {
                jt.addMoreInputs({climbRate: climbRateNode});
            }
            // Re-run recalc so the new inputs take effect immediately.
            if (wiredNew) jt.recalculate();
        }

        // Optional bank-roll for the look camera so the rendered horizon
        // tilts with the simulated aircraft's bank.
        if (!NodeMan.exists("lookCameraBankRoll")) {
            new CNodeGUIFlag({
                id: "lookCameraBankRoll",
                value: false,
                desc: "Roll View with Bank",
                tooltip: "When using the flight-sim camera, roll the look camera by the bank angle so the horizon tilts as if you were the pilot",
            }, folder);
        }

        if (NodeMan.exists("lookCamera")
            && NodeMan.exists("cameraTrackSwitchSmooth")
            && !NodeMan.exists("cameraBankRollController")) {
            const ctrl = new CNodeControllerCameraBankRoll({
                id: "cameraBankRollController",
                track: "cameraTrackSwitchSmooth",
                enabled: "lookCameraBankRoll",
            });
            NodeMan.get("lookCamera").addControllerNode(ctrl);
        }

        // Roll the look camera the way a WESCAM MX-style AZIMUTH-ELEVATION ball
        // turret would, rather than by the aircraft's bank alone. The turret is
        // bolted to the aircraft, so its azimuth axis is the jet's (tilted) vertical
        // and the rotations compound: the visible image roll is the combined result
        // of jet bank/pitch and turret azimuth/elevation. See src/TurretRoll.js.
        this.setupCameraMXRoll();

        if (!NodeMan.exists("horizonAngle")) {
            new CNodeHorizonAngle({id: "horizonAngle"});
        }
        if (!NodeMan.exists("jetBank")) {
            new CNodeGUIValue({
                id: "jetBank",
                value: 0, start: -60, end: 60, step: 0.1,
                desc: "Manual Bank",
                tooltip: "Manual bank angle in degrees (positive = right wing down). Used by the Manual Bank source via g·tan(bank)/V.",
            }, folder);
        }
        if (!NodeMan.exists("turnRateFromBank")
            && NodeMan.exists("jetTAS") && NodeMan.exists("horizonAngle")) {
            new CNodeTurnRateBS({
                id: "turnRateFromBank",
                inputs: {speed: "jetTAS", bank: "horizonAngle"},
            });
        }
        if (!NodeMan.exists("turnRateFromManualBank")
            && NodeMan.exists("jetTAS") && NodeMan.exists("jetBank")) {
            new CNodeTurnRateBS({
                id: "turnRateFromManualBank",
                inputs: {speed: "jetTAS", bank: "jetBank"},
            });
        }
        if (!NodeMan.exists("turnRateSource")
            && NodeMan.exists("turnRate")
            && NodeMan.exists("turnRateFromBank")
            && NodeMan.exists("turnRateFromManualBank")) {
            new CNodeSwitch({
                id: "turnRateSource",
                inputs: {
                    "Manual Turn Rate": "turnRate",
                    "Manual Bank": "turnRateFromManualBank",
                    "Horizon Extractor": "turnRateFromBank",
                },
                default: "Manual Turn Rate",
                desc: "Turn Rate Source",
                tooltip: "Selects what sets the turn rate of the flight-sim jet. Used when Heading Source is manual.\n"
                    + "Manual Turn Rate: the Turn Rate slider. Leg Length and Transition Time show only with this source.\n"
                    + "Manual Bank: the rate of a coordinated turn at the Manual Bank angle and TAS (g·tan(bank)/V).\n"
                    + "Horizon Extractor: the same formula, with the bank angle from the Video > Horizon Extractor keyframes. 0 where there are none.",
            }, folder);
        }

        // Rewire the JetTrack's turnRate input to read from the switch.
        // addInput asserts the input doesn't already exist, so we have to
        // removeInput first. Idempotent: if already pointing at the switch,
        // we do nothing.
        if (NodeMan.exists("flightSimCameraPosition") && NodeMan.exists("turnRateSource")) {
            const jt = NodeMan.get("flightSimCameraPosition");
            const src = NodeMan.get("turnRateSource");
            if (jt.in.turnRate !== src) {
                jt.removeInput("turnRate");
                jt.addInput("turnRate", src);
                jt.recalculate();
            }
        }

        // Racetrack-pattern controls (Leg Length, Transition Time) only make
        // sense for the constant Manual Turn Rate source — every other source
        // already encodes a real per-frame turn rate. Hide them when the
        // user picks anything else, and recalculate the JetTrack so the
        // straight legacy "use turnRate directly" path kicks in immediately.
        // Drive visibility through the node's `.visible` field rather than
        // calling `.guiEntry.hide()` directly: CNodeGUIValue.update() syncs
        // the gui's _hidden flag back to `this.visible` every frame, so a
        // bare guiEntry.hide() gets reverted on the very next render tick.
        const applyRacetrackVisibility = () => {
            const trs = NodeMan.get("turnRateSource", false);
            const legNode = NodeMan.get("legLength", false);
            const transNode = NodeMan.get("transitionTime", false);
            if (!trs || !legNode || !transNode) return;
            const showRacetrack = (trs.choice === "Manual Turn Rate");
            if (showRacetrack) {
                legNode.show();
                transNode.show();
            } else {
                legNode.hide();
                transNode.hide();
            }
        };
        applyRacetrackVisibility();
        const trsNode = NodeMan.get("turnRateSource", false);
        // Guard against re-wrapping on a second setupSimpleFlightSim() call
        // for the same switch — each call would otherwise chain another
        // layer of onChange wrappers around the previous one.
        if (trsNode && !trsNode._racetrackVisibilityWired) {
            trsNode._racetrackVisibilityWired = true;
            // CNodeSwitch fires Switch.choiceChanged.<id> on every choice
            // change, including the quiet ones from modDeserialize. That's
            // the only signal that catches the post-deserialize state
            // change — onChangeCallback alone only covers interactive picks.
            EventManager.addEventListener("Switch.choiceChanged.turnRateSource", () => {
                applyRacetrackVisibility();
                const jt = NodeMan.get("flightSimCameraPosition", false);
                if (jt) jt.recalculate();
            });
        }

        // The pre-existing jetHeading switch is labelled "Turn Rate Control"
        // in SitCustom.js, which is genuinely confusing because it actually
        // controls the *heading* source (manual angle or a per-frame file).
        // Rename its slider label so it reads as what it does. The "*"
        // prefix CNodeSwitch adds on local builds is preserved.
        const jh = NodeMan.get("jetHeading", false);
        if (jh?.controller) {
            const star = jh.controller._name?.startsWith("*") ? "*" : "";
            jh.controller.name(star + "Heading Source");
        }
    }


    async setupVideoExport() {
        guiMenus.video.add(par, "skipVideoGaps").name("Skip Video Gaps").listen()
            .tooltip("Replay each gap with no video in two seconds. Scrubbing and stepping still use the full timeline.")
            .onChange(() => {
                markSitchDirty();
                setRenderOne(true);
            });
        const { VideoExportManager } = await import("./VideoExporter");
        this.videoExportManager = new VideoExportManager();
        await this.videoExportManager.setupMenu(guiMenus.video);
    }

    setupStandaloneMenuExample() {
        // Create a standalone pop-up menu at position (300, 150)
        const standaloneMenu = Globals.menuBar.createStandaloneMenu("Example Popup", 300, 150);

        // Add some example controls to the menu
        const exampleObject = {
            message: "Hello World!",
            value: 42,
            enabled: true,
            color: "#ff0000",
            showMenu: () => {
                console.log("Standalone menu button clicked!");
                alert("This is a standalone pop-up menu!\n\nYou can:\n- Drag it around by the title bar\n- Click anywhere on it to bring it to front\n- Add any lil-gui controls to it");
            },
            closeMenu: () => {
                standaloneMenu.destroy();
            }
        };

        // Add various controls to demonstrate functionality
        standaloneMenu.add(exampleObject, "message").name("Text Message");
        standaloneMenu.add(exampleObject, "value", 0, 100).name("Numeric Value");
        standaloneMenu.add(exampleObject, "enabled").name("Toggle Option");
        standaloneMenu.addColor(exampleObject, "color").name("Color Picker");

        // Add a folder to show nested structure works
        const subFolder = standaloneMenu.addFolder("Sub Menu");
        subFolder.add(exampleObject, "showMenu").name("Show Info");
        subFolder.add(exampleObject, "closeMenu").name("Close This Menu");

        // Open the menu by default to show it
        standaloneMenu.open();
        subFolder.open();

        // Store reference for potential cleanup
        this.exampleStandaloneMenu = standaloneMenu;
    }


    updateViewFromPreset() {
        const preset = this.viewPresets[this.currentViewPreset];
        if (preset) {
            // A split-tree tiling would otherwise override the preset's positions every frame
            // (applyLayoutRect), so clear it first; the preset is applied to free-floating views,
            // then re-tiled below if it forms a snapped grid.
            LayoutMan.clearLayout();

            // Clear any fullscreen state before applying preset
            ViewMan.setFullscreenView(null);
            ViewMan.iterate((id, v) => {
                if (v.doubled) {
                    v.doubled = false;
                    v.left = v.preDoubledLeft;
                    v.top = v.preDoubledTop;
                    if (v.width > 0) v.width = v.preDoubledWidth;
                    if (v.height > 0) v.height = v.preDoubledHeight;
                    v.updateWH();
                }
            });

            for (const viewName in preset) {
                if (NodeMan.exists(viewName)) {
                    ViewMan.updateViewFromPreset(viewName, preset[viewName]);
                }
            }

            // Only the two-video preset places the secondary video view. Every other preset
            // shows it as an inset over the main (or look) view while it holds media, so it
            // stays in sight through the presets, and hides it when empty, so an empty video2
            // box doesn't linger over another view.
            if (NodeMan.exists("video2") && preset.video2 === undefined) {
                const video2 = NodeMan.get("video2");
                if (video2.videoData) {
                    placeVideoInset(video2, ViewMan);
                } else {
                    video2.setVisible(false);
                }
            }

            forceUpdateUIText();

            // If the preset's views form a complete snapped grid, re-couple their shared edges
            // (matches the auto-tile-on-load behaviour). No-op for free-floating / aspect-locked
            // presets. Skipped in regression mode for deterministic baselines.
            if (!Globals.regression) {
                LayoutMan.autoTileIfSnapped();
            }
        } else {
            console.warn("No view preset found for " + this.currentViewPreset);
        }
    }


    removeAllTracks(record = false) {
        // First the objects that the user made: they go too, on a track or not. Each is
        // removed as its own Delete Object button removes it.
        const objects = [];
        NodeMan.iterate((id, node) => {
            if (isUserMadeObjectId(id) && node instanceof CNode3DObject) objects.push(node);
        });
        const remove = () => {
            for (const node of objects) {
                if (record) this.deleteObjectWithUndo(node);
                else this.deleteObject(node);
            }
            TrackManager.iterate((id, track) => {
                if (!record) TrackManager.disposeRemove(id);
                else if (track.isSynthetic) TrackManager.deleteSyntheticTrackWithUndo(track, false);
                else if (track.isBalloon || track.isKite) TrackManager.deleteGeneratedTrackWithUndo(track, track.isKite ? "kite" : "balloon");
                else TrackManager.deleteImportedTrackWithUndo(track);
            });
        };
        if (record) UndoManager.group("Remove all tracks", remove);
        else remove();
        setRenderOne(true);

    }

    async filterTracks() {
        await showPostLoadFilterDialog();
    }

    removeAllBuildings() {
        Synth3DManager.removeAllBuildings(true);
        setRenderOne(true);
    }

    addTrackFromCameraLOS() {
        const cameraNode = NodeMan.get("lookCamera", false) || NodeMan.get("mainCamera", false);
        if (!cameraNode || !cameraNode.camera) {
            console.warn("addTrackFromCameraLOS: no camera node found");
            return;
        }

        const camera = cameraNode.camera;
        camera.updateMatrixWorld();

        const start = camera.position.clone();
        const forward = new Vector3();
        camera.getWorldDirection(forward);

        // 300 statute miles in meters
        const FAR_DISTANCE = 300 * 1609.344;
        const surfaceHit = intersectSurface(start, forward);
        const end = surfaceHit ?? start.clone().add(forward.clone().multiplyScalar(FAR_DISTANCE));

        const lastFrame = Math.max(0, (Sit.frames ?? 1) - 1);
        TrackManager.addSyntheticTrack({
            recordUndo: true,
            name: "Camera LOS",
            curveType: "linear",
            editMode: false,
            color: 0xff00ff,
            initialPoints: [
                [0,         start.x, start.y, start.z],
                [lastFrame, end.x,   end.y,   end.z],
            ],
        });
        setRenderOne(true);
    }

    calculateBestPairs() {
        // given the camera position for lookCamera at point A and B
        // calculate the LOS for each object from the camerea, at A and B
        // then interate over the objects and find the best pairs

        const targetAngle = 0.6;

        const A = Sit.aFrame;
        const B = Sit.bFrame;

        const lookCamera = NodeMan.get("lookCamera");
        const lookA = lookCamera.p(A);
        const lookB = lookCamera.p(B);
        // TODO - A and B above don't work, we need to use a track like CNodeLOSFromCamera, or simulate the camera (which is what CNodeLOSFromCamera does)
        // but for fixed camera for now, it's okay.

        const trackList = [];

        // Now iterate over the objects tracks
        TrackManager.iterate((id, track) => {

            const node = track.trackNode;

            // get the object position at times A and B
            const posA = node.p(A);
            const posB = node.p(B);

            // get the two vectors from look A and B to the object

            const losA = posA.clone().sub(lookA).normalize();
            const losB = posB.clone().sub(lookB).normalize();

            trackList.push({
                id: id,
                node: node,
                posA: posA,
                posB: posB,
                losA: losA,
                losB: losB,

            });

            console.log("Track " + id + " A: " + posA.toArray() + " B: " + posB.toArray() + " LOSA: " + losA.toArray() + " LOSB: " + losB.toArray());

        })

        // Now iterate over the track list and find the best pairs
        // for now add two absolute deffrences between the target angle
        // and the angle between the two LOS vectors


        let bestPair = [null, null];
        let bestDiff = 1000000;

        this.bestPairs = []

        // outer loop, iterate over the track list
        for (let i = 0; i < trackList.length - 1; i++) {
            const obj1 = trackList[i];

            // inner loop, iterate over the object list
            for (let j = i + 1; j < trackList.length; j++) {
                const obj2 = trackList[j];

                // get the angle between the two LOS vectors at A and B
                const angleA = degrees(Math.acos(obj1.losA.dot(obj2.losA)));
                const angleB = degrees(Math.acos(obj1.losB.dot(obj2.losB)));

                // get the absolute difference from the target angle
                const diffA = Math.abs(angleA - targetAngle);
                const diffB = Math.abs(angleB - targetAngle);

                console.log("Pair " + obj1.id + " " + obj2.id + " A: " + angleA.toFixed(2) + " B: " + angleB.toFixed(2) + " Diff A: " + diffA.toFixed(2) + " Diff B: " + diffB.toFixed(2));

                const metric = diffA + diffB;

                // store all pairs as object in bestPairs
                this.bestPairs.push({
                    obj1: obj1,
                    obj2: obj2,
                    angleA: angleA,
                    angleB: angleB,
                    diffA: diffA,
                    diffB: diffB,
                    metric: metric,
                });


                // if the diff is less than the best diff, then store it
                if (metric < bestDiff) {
                    bestDiff = diffA + diffB;
                    bestPair = [obj1, obj2];
                }


            }
        }

        // sort the best pairs by metric
        this.bestPairs.sort((a, b) => {
            return a.metric - b.metric;
        });




        console.log("Best pair: " + bestPair[0].id + " " + bestPair[1].id + " Diff: " + bestDiff.toFixed(10));
        console.log("Best angles: " + bestPair[0].losA.angleTo(bestPair[1].losA).toFixed(10) + " " + bestPair[0].losB.angleTo(bestPair[1].losB).toFixed(10));

        // // for the best pair draw debug arrows from lookA and lookB to the objects
        //
        // // red fro the first one
        // DebugArrowAB("Best 0A", lookA, bestPair[0].posA, "#FF0000", true, GlobalScene)
        // DebugArrowAB("Best 0B", lookB, bestPair[0].posB, "#FF8080", true, GlobalScene)
        //
        // // green for the second one
        // DebugArrowAB("Best 1A", lookA, bestPair[1].posA, "#00ff00", true, GlobalScene)
        // DebugArrowAB("Best 1B", lookB, bestPair[1].posB, "#80ff80", true, GlobalScene)


        // do debug arrows for the top 10
        for (let i = 0; i < Math.min(10, this.bestPairs.length); i++) {
            const obj1 = this.bestPairs[i].obj1;
            const obj2 = this.bestPairs[i].obj2;

            DebugArrowAB("Best " + i + "A", lookA, obj1.posA, "#FF0000", true, GlobalScene)
            DebugArrowAB("Best " + i + "B", lookB, obj1.posB, "#FF8080", true, GlobalScene)

            DebugArrowAB("Best " + i + "A", lookA, obj2.posA, "#00ff00", true, GlobalScene)
            DebugArrowAB("Best " + i + "B", lookB, obj2.posB, "#80ff80", true, GlobalScene)

            // and a white arrow between them
            DebugArrowAB("Best " + i + "AB", obj1.posA, obj2.posA, "#FFFFFF", true, GlobalScene)

        }

    }


    // Every CNodeDisplayTrack in the sitch, which is what "all tracks" means here.
    displayTracks() {
        const tracks = [];
        NodeMan.iterate((id, node) => {
            if (node instanceof CNodeDisplayTrack) tracks.push(node);
        });
        return tracks;
    }

    // Whether tracks are drawn at all, PER VIEW: "Show Tracks in Main" (Globals.showTracks, the
    // name kept for older saves) and "Show Tracks in Look" (Globals.showTracksLook). Each is a
    // flag in its own right rather than a write over every track's own checkbox. Four flags
    // decide whether you see a track in a view: that view's gate, the track's own `visible`,
    // its "Show in look view" (which views draw it), and "Limit Tracks In/Out" for a raw data
    // track.
    //
    // Being a separate flag is what makes it cheap to use: flicking it off and back on leaves
    // each track exactly as its owner had it, with nothing to remember and nothing to restore.
    // It used to write all the per-track flags and keep a map of what they were, which meant a
    // press could not be undone by another press once anything else had changed in between.
    //
    // The gates are applied at render time (preRenderUpdate), because a track's group
    // visibility is shared by every view.
    get showTracks() {
        return Globals.showTracks !== false;
    }

    set showTracks(on) {
        Globals.showTracks = !!on;
        setRenderOne(true);
    }

    // The look view's control is NOT the bare gate, because there the gate alone says nothing
    // useful. A track is drawn in the main view by default, but in the look view only when its
    // own "Show in look view" is on, which is off by default. A gate that started on would light
    // the button over a look view with no tracks in it. So the control READS on only while the
    // look view actually draws a track, and turning it on when it would still draw none also
    // turns on "Show in look view" for every showing track. Turning it off is the gate alone,
    // so off and on again still brings back exactly the tracks there were.
    //
    // The tracks are found by what is drawn (the layer test the right-click picker uses), not
    // by the per-track flags, because some tracks are put in the look view by their sitch
    // (the Nimitz trails) and have no such flag.
    get showTracksLook() {
        if (Globals.showTracksLook === false) return false;
        const camera = NodeMan.get("lookView", false)?.camera;
        if (!camera) return false;
        return this._getDisplayTracks().some(track => track.group?.visible
            && (track.group.layers.mask & camera.layers.mask) !== 0);
    }

    set showTracksLook(on) {
        Globals.showTracksLook = !!on;
        if (on && !this.showTracksLook) this.syncTracksInLook(true);
        setRenderOne(true);
    }

    // The Show Tracks gate for one view. Only the main and look views have a Show Tracks
    // button, so every other 3D view always draws its tracks. The GATE, not the look view's
    // control above: that one asks this view what it draws.
    showTracksIn(view) {
        if (view.isLookView || view.id === "lookView") return Globals.showTracksLook !== false;
        if (view.id === "mainView") return this.showTracks;
        return true;
    }

    // Tell every track to work out what it draws (CNodeDisplayTrack.applyVisibility). This is
    // the call a sitch load makes once the saved per-track flags are back in place.
    applyTrackGate() {
        for (const track of this.displayTracks()) track.applyVisibility();
        setRenderOne(true);
    }

    // "Limit Tracks In/Out" changed, or In/Out changed while it is on: rebuild the per-frame
    // tracks over the new range, and hide or show the raw data tracks.
    applyTrackLimit() {
        for (const track of this.displayTracks()) {
            if (!track.isRawDataDisplay()) track.recalculate();
            track.applyVisibility();
        }
        setRenderOne(true);
    }

    // The blunt version, for the DOUBLE click on the main view's Show Tracks button: show the
    // tracks, and put every track's own checkbox back on as well. The gate alone cannot reveal
    // a track somebody hid one at a time — that is the whole point of it being a separate flag
    // — so "no, really, all of them" has to be a press that says so.
    showEveryTrack() {
        Globals.showTracks = true;
        this.applyTrackVisibility(() => true);
    }

    applyTrackVisibility(valueFor) {
        for (const track of this.displayTracks()) {
            // Written even where it already holds that value, because the GATE may be what
            // changed: the flag can be right while the track is still hidden.
            track.visible = !!valueFor(track);
            // The data track is the same track drawn from the unsmoothed data, and the track's
            // own checkbox treats the two as one.
            if (track.in.dataTrackDisplay !== undefined) {
                track.in.dataTrackDisplay.visible = track.visible;
            }
            track.applyVisibility();
        }
        setRenderOne(true);
    }

    // The satellite tracks (Satellites → Satellite to Track and Track 2) are display tracks that
    // TrackManager does not hold, so the look-view track controls reach them through this list.
    satelliteDisplayTracks() {
        return ["satelliteDisplayTrack", "satelliteDisplayTrack2"]
            .map(id => NodeMan.get(id, false)).filter(Boolean);
    }

    // "Show in look view" over every track that is SHOWING, set to match "Show Tracks in Look"
    // (Contents → Match Look View to Show Tracks), or to `on` when the caller says which. A track hidden by its own checkbox is left alone: it is not drawn in any
    // view, so there is nothing to say yet about which views it would be drawn in, and saying it
    // anyway would quietly rewrite a setting the user cannot even see at the time.
    //
    // As a menu action, lil-gui calls this with no argument, so `on` takes its default.
    syncTracksInLook(on = this.showTracksLook) {
        for (const display of this.satelliteDisplayTracks()) {
            if (!display.visible) continue;
            display.showInLook = on;
            display.applyLookLayer();
        }
        TrackManager.iterate((id, trackOb) => {
            const display = trackOb.trackDisplayNode ?? trackOb.displayTrack;
            if (!display?.visible) return;
            // Two flavours, from two eras of this code: an IMPORTED track keeps the flag on its
            // GUI node, while a synthetic or balloon track keeps it on the track object itself.
            // Both mean the same thing and both end in the same layer bit.
            if (trackOb.gui instanceof CNodeTrackGUI) {
                trackOb.gui.showTrackInLook = on;
                trackOb.gui.setTrackVisibility(on);
            } else if (trackOb.showInLook !== undefined) {
                trackOb.showInLook = on;
                display.setLayerBit?.(LAYER.LOOK, on);
            }
        });
        setRenderOne(true);
    }

    // "Extend to Ground" over EVERY track, as one switch.
    //
    // READING it asks a question about the tracks rather than remembering an answer, so it is
    // right whoever last changed them — a single track's own checkbox, a sitch load, the [E]
    // toggle below.
    get allTracksExtendToGround() {
        const tracks = this.displayTracks();
        return tracks.length > 0 && tracks.every(track => track.extendToGround);
    }

    // WRITING true extends them all and remembers what each one was; writing false puts that
    // mixture back rather than clearing everything. That is what makes it a switch you can flick
    // and un-flick over a sitch you did not build — most sitches have a few tracks deliberately
    // extended and the rest not, and losing which were which is not undoable.
    set allTracksExtendToGround(on) {
        if (on) {
            this.extendToGroundWas = new Map(
                this.displayTracks().map(track => [track.id, !!track.extendToGround]));
            this.applyExtendToGround(() => true);
        } else {
            const was = this.extendToGroundWas;
            this.applyExtendToGround(track => was?.get(track.id) ?? false);
        }
    }

    // The blunt version, for when the remembered mixture is not what you want back.
    clearAllExtendToGround() {
        this.extendToGroundWas = null;          // nothing left to go back to
        this.applyExtendToGround(() => false);
    }

    applyExtendToGround(valueFor) {
        for (const track of this.displayTracks()) {
            const value = !!valueFor(track);
            if (track.extendToGround === value) continue;
            track.extendToGround = value;
            track.recalculate();
        }
        setRenderOne(true);
    }

    toggleExtendToGround() {
        console.log("Toggle Extend to Ground");
        let anyExtended = false;
        NodeMan.iterate((id, node) => {
            if (node instanceof CNodeDisplayTrack) {
                anyExtended ||= node.extendToGround;
            }
        })

        NodeMan.iterate((id, node) => {
            if (node instanceof CNodeDisplayTrack) {
                node.extendToGround = !anyExtended;
                node.recalculate();
            }
        })
        setRenderOne(true);

    }

    loginAttempt() {
        FileManager.loginAttempt(this.serialize, this.serializeButton, this.buttonText, this.buttonColor);
    };

    openAdminDashboard() {
        window.open(SITREC_SERVER + 'admin_dashboard.php', '_blank');
    }

    toggleFeatureSitch() {
        const sitchName = Sit.sitchName;
        if (!sitchName) {
            alert("No saved sitch is currently loaded.");
            return;
        }
        const browser = FileManager.sitchBrowser;
        if (!browser) {
            alert("Sitch browser is not available.");
            return;
        }

        if (browser._isFeatured(sitchName)) {
            browser._removeLabelFromSitches([sitchName], "Featured");
        } else {
            browser._addLabelToSitches([sitchName], "Featured");
        }
        this.updateFeatureButton();
    }

    updateFeatureButton() {
        if (!this._featureButton) return;
        const sitchName = Sit.sitchName;
        const browser = FileManager.sitchBrowser;
        const isFeatured = sitchName && browser && browser._isFeatured(sitchName);
        this._featureButton.name(isFeatured ? "Unfeature" : "Feature");
    }

    validateSitchNames() {
        alert("Validate Sitch Names is disabled.");
    }

    async validateAllSitches() {
        if (!FileManager.userSaves || FileManager.userSaves.length === 0) {
            alert("No saved sitches found. Make sure you are logged in and have saved sitches.");
            return;
        }

        const sitchesToValidate = FileManager.userSaves.filter(name => name !== "-");
        if (sitchesToValidate.length === 0) {
            alert("No sitches to validate.");
            return;
        }

        const results = {
            total: sitchesToValidate.length,
            passed: [],
            failed: []
        };

        console.log(`Starting validation of ${sitchesToValidate.length} sitches...`);

        Globals.validationMode = true;
        Globals.validationErrors = [];

        const originalConsoleError = console.error;
        const originalConsoleWarn = console.warn;

        for (let i = 0; i < sitchesToValidate.length; i++) {
            const sitchName = sitchesToValidate[i];
            console.log(`\n[${i + 1}/${sitchesToValidate.length}] Validating: ${sitchName}`);

            Globals.validationErrors = [];
            let sitchErrors = [];

            console.error = (...args) => {
                const errorMsg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
                sitchErrors.push({ type: 'console.error', message: errorMsg });
                originalConsoleError.apply(console, args);
            };

            try {
                const versions = await FileManager.getVersions(sitchName);
                const latestVersion = versions[versions.length - 1].url;
                const response = await fetch(latestVersion);
                const data = await response.arrayBuffer();
                const decoder = new TextDecoder('utf-8');
                const decodedString = decoder.decode(data);

                let sitchObject = textSitchToObject(decodedString);

                if (sitchObject.terrainUI) {
                    sitchObject.terrainUI.mapType = "Local";
                    sitchObject.terrainUI.elevationType = "Local";
                } else if (sitchObject.terrain) {
                    sitchObject.terrain.mapType = "Local";
                    sitchObject.terrain.elevationType = "Local";
                }

                await new Promise((resolve, reject) => {
                    const errorHandler = (event) => {
                        sitchErrors.push({ type: 'uncaught', message: event.message || String(event) });
                    };
                    const rejectionHandler = (event) => {
                        sitchErrors.push({ type: 'unhandledRejection', message: event.reason?.message || String(event.reason) });
                    };

                    window.addEventListener('error', errorHandler);
                    window.addEventListener('unhandledrejection', rejectionHandler);

                    setNewSitchObject(sitchObject);

                    setTimeout(() => {
                        window.removeEventListener('error', errorHandler);
                        window.removeEventListener('unhandledrejection', rejectionHandler);
                        resolve();
                    }, 3000);
                });

                if (sitchErrors.length > 0) {
                    results.failed.push({ name: sitchName, errors: sitchErrors });
                    console.log(`  FAILED: ${sitchName} - ${sitchErrors.length} error(s)`);
                } else {
                    results.passed.push(sitchName);
                    console.log(`  PASSED: ${sitchName}`);
                }

            } catch (error) {
                sitchErrors.push({ type: 'exception', message: error.message || String(error) });
                results.failed.push({ name: sitchName, errors: sitchErrors });
                console.log(`  FAILED: ${sitchName} - ${error.message}`);
            }
        }

        console.error = originalConsoleError;
        console.warn = originalConsoleWarn;
        Globals.validationMode = false;

        let report = `\n${"=".repeat(60)}\nSITCH VALIDATION REPORT\n${"=".repeat(60)}\n`;
        report += `Total: ${results.total} | Passed: ${results.passed.length} | Failed: ${results.failed.length}\n`;
        report += `${"=".repeat(60)}\n`;

        if (results.failed.length > 0) {
            report += `\nFAILED SITCHES:\n${"-".repeat(40)}\n`;
            for (const failed of results.failed) {
                report += `\n${failed.name}:\n`;
                for (const error of failed.errors) {
                    report += `  [${error.type}] ${error.message}\n`;
                }
            }
        }

        if (results.passed.length > 0) {
            report += `\nPASSED SITCHES:\n${"-".repeat(40)}\n`;
            for (const passed of results.passed) {
                report += `  ${passed}\n`;
            }
        }

        console.log(report);
        alert(`Validation complete!\n\nPassed: ${results.passed.length}\nFailed: ${results.failed.length}\n\nSee console for detailed report.`);
    }

    async addMissingScreenshots() {
        // Fetch the full sitch list with screenshot info
        let sitchList;
        try {
            const response = await fetch(withTestUser(SITREC_SERVER + "getsitches.php?get=myfiles"), {mode: 'cors'});
            if (response.status !== 200) throw new Error(`Server returned ${response.status}`);
            sitchList = await response.json();
        } catch (err) {
            alert("Failed to fetch sitch list: " + err.message);
            return;
        }

        // Fetch label metadata so we can skip Deleted sitches
        let deletedNames = new Set();
        try {
            const metaResp = await fetch(withTestUser(SITREC_SERVER + "metadata.php"), {mode: 'cors'});
            if (metaResp.ok) {
                const metaData = await metaResp.json();
                const sitchLabels = metaData.sitchLabels || {};
                for (const [name, labels] of Object.entries(sitchLabels)) {
                    if (Array.isArray(labels) && labels.includes("Deleted")) {
                        deletedNames.add(name);
                    }
                }
            }
        } catch (e) {
            console.warn("Could not fetch label metadata, proceeding without filter:", e);
        }

        // Filter to sitches without screenshots, excluding Deleted: entry is [name, date, screenshotUrl|null]
        // Sort newest first
        const missing = sitchList.filter(entry => !entry[2] && !deletedNames.has(String(entry[0])));
        missing.sort((a, b) => new Date(b[1]) - new Date(a[1]));
        if (missing.length === 0) {
            showError("All sitches already have screenshots!");
            return;
        }

        const total = missing.length;
        if (!await showConfirm(`Found ${total} sitch(es) without screenshots.\n\nThis will load each one, wait for it to render, then upload a screenshot.\n\nContinue?`, {title: "Add Screenshots"})) {
            return;
        }

        console.log(`Adding screenshots to ${total} sitches...`);

        Globals.screenshotting = true;
        const results = {added: [], failed: []};

        // Intercept console.error so any error (including asserts) stops the process
        const originalConsoleError = console.error;
        let capturedError = null;
        console.error = function (...args) {
            originalConsoleError.apply(console, args);
            if (!capturedError) {
                capturedError = args.join(' ');
            }
        };

        for (let i = 0; i < missing.length; i++) {
            const sitchName = String(missing[i][0]);
            let latestVersion = "(unknown)";
            capturedError = null;
            console.log(`\n[${i + 1}/${total}] Loading: ${sitchName}`);

            try {
                // Get the latest version URL
                const versions = await FileManager.getVersions(sitchName);
                if (!versions || versions.length === 0) {
                    throw new Error("No versions found");
                }
                latestVersion = versions[versions.length - 1].url;

                // Fetch and parse the sitch
                const response = await fetch(latestVersion);
                const data = await response.arrayBuffer();
                const decoder = new TextDecoder('utf-8');
                const decodedString = decoder.decode(data);
                let sitchObject = textSitchToObject(decodedString);

                // Force local terrain to avoid network delays
                if (sitchObject.terrainUI) {
                    sitchObject.terrainUI.mapType = "Local";
                    sitchObject.terrainUI.elevationType = "Local";
                } else if (sitchObject.terrain) {
                    sitchObject.terrain.mapType = "Local";
                    sitchObject.terrain.elevationType = "Local";
                }

                // Load the sitch and wait for it to fully render
                setNewSitchObject(sitchObject);

                // Wait for the sitch object to be picked up by the animation loop
                await new Promise(resolve => {
                    const check = () => {
                        if (Globals.newSitchObject === undefined) resolve();
                        else setTimeout(check, 100);
                    };
                    check();
                });

                const targetFrame = Math.floor(par.frame);
                const savedPaused = par.paused;
                const renderAtTargetFrame = async () => {
                    par.frame = targetFrame;

                    // Keep requesting the exact target frame so video decode/cache converges
                    // even when playback is paused during screenshot generation.
                    for (const entry of Object.values(NodeMan.list)) {
                        const node = entry.data;
                        if (node.videoData && typeof node.videoData.getImage === "function") {
                            node.videoData.getImage(targetFrame);
                        }
                    }

                    setRenderOne(true);
                    await new Promise(resolve => requestAnimationFrame(resolve));
                };

                par.paused = true;
                par.frame = targetFrame;
                setRenderOne(true);

                try {
                    // Wait for all pending async operations (terrain tiles, 3D tiles, video, etc.)
                    await waitForExportFrameSettled({
                        frame: targetFrame,
                        maxWaitMs: 60000,
                        renderFrame: renderAtTargetFrame,
                        logPrefix: "Screenshot add",
                    });

                    // Check if any console.error occurred during loading
                    if (capturedError) {
                        throw new Error(`console.error during load: ${capturedError}`);
                    }

                    // Capture and upload the screenshot
                    const blob = await FileManager.captureViewportScreenshot();
                    if (!blob) {
                        throw new Error("Screenshot capture returned null");
                    }
                    const buffer = await blob.arrayBuffer();
                    const url = await FileManager.rehoster.rehostFile(sitchName, buffer, screenshotFilename(), {skipHash: true});
                    await FileManager.bumpScreenshotVersion(sitchName);
                    console.log(`  Screenshot saved: ${url}`);
                    results.added.push(sitchName);
                } finally {
                    par.paused = savedPaused;
                    setRenderOne(true);
                }

            } catch (error) {
                console.error = originalConsoleError;
                console.error(`  FAILED: ${sitchName} - ${error.message}`);
                results.failed.push({name: sitchName, error: error.message});
                Globals.screenshotting = false;
                let report = `\nScreenshot generation STOPPED on error.\nAdded: ${results.added.length} | Failed: 1\n`;
                report += `  ${sitchName}: ${error.message}\n`;
                console.log(report);
                alert(`Screenshot generation stopped on error!\n\nAdded: ${results.added.length}\nFailed: ${sitchName}\nFile: ${latestVersion}\n\n${error.message}\n\nSee console for details.`);
                return;
            }
        }

        console.error = originalConsoleError;
        Globals.screenshotting = false;
        let report = `\nScreenshot generation complete.\nAdded: ${results.added.length}\n`;
        console.log(report);
        alert(`Screenshot generation complete!\n\nAdded: ${results.added.length}\n\nSee console for details.`);
    }

    // Put each track's "Show in look view" into its LOOK layer bit, for every track that keeps
    // the flag on a node: the imported tracks (CNodeTrackGUI) and the two satellite tracks.
    refreshLookViewTracks() {
        NodeMan.iterate((id, node) => {
            if (node instanceof CNodeTrackGUI) node.setTrackVisibility(node.showTrackInLook);
        });
        for (const display of this.satelliteDisplayTracks()) display.applyLookLayer();
        setRenderOne(true)
    }


    // Cached list of CNode3DObjects, rebuilt only when the node set changes.
    // pre/postRenderUpdate run once PER VISIBLE 3D VIEW PER FRAME and previously
    // re-scanned the whole ~300+ node graph (Object.values + instanceof) each
    // call; gate that on NodeMan.listVersion (bumped on add/remove) so the scan
    // happens only when nodes actually come or go. Insertion order is preserved,
    // so iteration order is unchanged.
    _getCNode3DObjects() {
        if (this._c3dObjectsVersion !== NodeMan.listVersion) {
            this._c3dObjects = [];
            for (const entry of Object.values(NodeMan.list)) {
                if (entry.data instanceof CNode3DObject) this._c3dObjects.push(entry.data);
            }
            this._c3dObjectsVersion = NodeMan.listVersion;
        }
        return this._c3dObjects;
    }

    // Cached list of CNodeDisplayTracks, rebuilt only when the node set changes (as above).
    _getDisplayTracks() {
        if (this._displayTracksVersion !== NodeMan.listVersion) {
            this._displayTracks = this.displayTracks();
            this._displayTracksVersion = NodeMan.listVersion;
        }
        return this._displayTracks;
    }

    // Hide every drawn track for this view's render when its Show Tracks gate is off.
    // postRenderUpdate puts them back. A render that threw before postRenderUpdate leaves
    // some hidden, so they are put back here first.
    hideTracksForRender(view) {
        this.restoreTracksAfterRender();
        if (this.showTracksIn(view)) return;
        for (const track of this._getDisplayTracks()) {
            if (track.group?.visible) {
                track.group.visible = false;
                this._tracksHiddenForRender.push(track.group);
            }
        }
    }

    restoreTracksAfterRender() {
        if (!this._tracksHiddenForRender) this._tracksHiddenForRender = [];
        for (const group of this._tracksHiddenForRender) group.visible = true;
        this._tracksHiddenForRender.length = 0;
    }

    preRenderUpdate(view) {
        if (!Sit.isCustom) return;

        this.hideTracksForRender(view);

        // Track which CNode3DObjects we hide for this view's render so the
        // right-click picker can ignore them even after postRenderUpdate
        // restores .visible.
        view._renderHiddenNodeIDs = new Set();

        //
        // infoDiv.style.display = 'block';
        // infoDiv.innerHTML = "Look Camera<br>"
        // let camera = NodeMan.get("lookCamera").camera
        // infoDiv.innerHTML += "Position: " + camera.position.x.toFixed(2) + ", " + camera.position.y.toFixed(2) + ", " + camera.position.z.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "Rotation: " + camera.rotation.x.toFixed(2) + ", " + camera.rotation.y.toFixed(2) + ", " + camera.rotation.z.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "FOV: " + camera.fov.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "Aspect: " + camera.aspect.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "Near: " + camera.near.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "Far: " + camera.far.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "Zoom: " + camera.zoom.toFixed(2) + "<br>"
        //
        //
        // infoDiv.innerHTML += "<br><br>Main Camera<br>"
        // camera = NodeMan.get("mainCamera").camera
        // infoDiv.innerHTML += "Position: " + camera.position.x.toFixed(2) + ", " + camera.position.y.toFixed(2) + ", " + camera.position.z.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "Rotation: " + camera.rotation.x.toFixed(2) + ", " + camera.rotation.y.toFixed(2) + ", " + camera.rotation.z.toFixed(2) + "<br>"
        // infoDiv.innerHTML += "FOV: " + camera.fov.toFixed(2) + "<br>"
        //
        // infoDiv.innerHTML += "<br>Sit.lat: " + Sit.lat.toFixed(2) + " Sit.lon " + Sit.lon.toFixed(2) + "<br>"
        //


        // special logic for custom model visibility
        // if the custom model is following the same track as this one, then turn it off

        let targetObject = NodeMan.get("targetObject", false);
        if (targetObject === undefined) {
            targetObject = NodeMan.get("traverseObject", false);
        }

        // patch for legacy sitches with different configuation of target Object (e.g. Gimbal)
        if(!targetObject) return;

        const tob = targetObject._object;

        // root track are calculate and cached for all CNode3DObjects in their recalculate()
        const targetRoot = targetObject.rootTrack;

        // iterate over the NodeMan objects
        // if the object has a displayTargetSphere, then check if it's following the same track
        // as the camera track, and if so, turn it off
        for (const node of this._getCNode3DObjects()) {
            {
                const ob = node._object;
                if (disableIfNearCameraTrack(node, ob, view.camera)) {
                    view._renderHiddenNodeIDs.add(node.id);
                }

                // This is for when we set the target object to follow one of the other object tracks, like a KML track
                // we don't want two objects in the same spot.
                if (ob !== tob) {
                    if (tob.customOldVisible === undefined) {

                        // removed this assert as it was sometimes triggering on the first frame
                        // due to async issues
                        // assert (findRootTrack(node) === node.rootTrack, "findRootTrack(node) is not equal to node.rootTrack")

                        // check if they share the same root track
                        if (targetRoot && node.rootTrack === targetRoot) {

                            tob.customOldVisible = tob.visible;
                            tob.visible = false;
                            view._renderHiddenNodeIDs.add(targetObject.id);
                        }
                    }
                }
            }
        }
    }

    postRenderUpdate(view) {
        if (!Sit.isCustom) return;
        this.restoreTracksAfterRender();
        for (const node of this._getCNode3DObjects()) {
            restoreIfDisabled(node._object, view.camera)
        }
    }


    // per-frame update code for custom sitches
    update(f) {


        // shortcutLabel() writes "Opt+C" / "Alt+C" while Settings > Require Alt for Shortcuts is
        // on, else just "C" (AltShortcuts.js). This runs every frame, so the K overlay follows
        // the setting at once. While Alt is required it cannot also be the x1000 Start Time
        // multiplier (CNodeDateTime.update), so that line changes too.
        const k = shortcutLabel;
        UpdateHUD(""
            + "=/- - Zoom in/out<br>"
            + k("C") + " - Move Camera<br>"
            + k("X") + " - Move Target<br>"
            + "WASD - Walk in look View<br>"
            + "PageUp/PageDown - Raise/lower Camera<br>"
            + k("Shift-C") + " - Ground Camera<br>"
            + k("Shift-X") + " - Ground Target<br>"
            + k(";") + " - Decrease Start Time<br>"
            + k("'") + " - Increase Start Time<br>"
            + (isAltRequired()
                ? "&nbsp;&nbsp;with Shift - 10x faster<br>"
                : `&nbsp;&nbsp;with Shift / ${altModifierName(Globals.onMac, {short: true})} - 10x / 1000x faster<br>`)
            + k("1-8") + " - View Presets<br>"
            + k("E") + " - Extend Tracks to Ground<br>"
            + "N - Notes (Shift-N docks)<br>"
            + "Tab - AI Assistant<br>"
        )


        // handle hold down the t key to move the terrain square around
        if (NodeMan.exists("terrainUI")) {
            const terrainUI = NodeMan.get("terrainUI")

            // only relevant if we are NOT using dynamic subdivision
            // which we most are now
            if (!Globals.dynamicSubdivision && isKeyHeld('t')) {
                const cursorPos = getCursorPositionFromTopView();
                if (cursorPos) {
                    setSitchEstablished(true);
                    const LLA = ECEFToLLAVD_radii(cursorPos);

                    if (terrainUI.lat !== LLA.x || terrainUI.lon !== LLA.y) {
                        terrainUI.lat = LLA.x
                        terrainUI.lon = LLA.y
                        terrainUI.flagForRecalculation();
                        terrainUI.tHeld = true;
                        terrainUI.startLoading = false;
                    }
                }
            } else {
                if (terrainUI.tHeld) {
                    terrainUI.tHeld = false;
                    terrainUI.startLoading = true;
                }
            }
        }
    }
}

// Merge mixin method objects into the CCustomManager prototype. Order matters
// only if two modules defined the same method name — they don't.
Object.assign(
    CCustomManager.prototype,
    setupMethods,
    subSitchMethods,
    mirrorMethods,
    menuMethods,
    serializeMethods,
);


function disableIfNearCameraTrack(node, ob, camera) {
    // Check if the camera is inside the object's bounding sphere
    let shouldHide = false;

    // Use the cached bounding sphere if available (computed when model/geometry was loaded)
    if (node.cachedBoundingSphere) {
        // Clone the cached bounding sphere (in local coordinates)
        const boundingSphere = node.cachedBoundingSphere.clone();

        // Transform to world space using the object's world matrix
        boundingSphere.applyMatrix4(ob.matrixWorld);

        // Check if camera is inside the bounding sphere
        const distToCenter = camera.position.distanceTo(boundingSphere.center);
        shouldHide = distToCenter < boundingSphere.radius;
    } else {
        // Fallback: use simple distance check if no cached bounding sphere
        const dist = ob.position.distanceTo(camera.position);
        shouldHide = dist < 1;
    }

    if (shouldHide) {
        ob.customOldVisible = ob.visible;
        ob.visible = false;
    } else {
        ob.customOldVisible = undefined;
    }
    return shouldHide;
}

function restoreIfDisabled(ob) {
    if (ob.customOldVisible !== undefined) {
        ob.visible = ob.customOldVisible;
        ob.customOldVisible = undefined;
    }
}
