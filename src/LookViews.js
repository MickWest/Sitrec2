import {viewMenuKey} from "./ViewUIBarMenus";
import {LOOK_OVERLAYS} from "./LookOverlayControls";
import {updateCameraFOVControls} from "./CameraFOVControls";
import {Globals, GlobalURLParams, guiMenus, markSitchDirty, NodeMan, setRenderOne} from "./Globals";
import {cameraId, cameraNode, videoForCamera} from "./CameraContext";
import {EventManager} from "./CEventManager";
import {videoViews} from "./VideoTiming";
import {refreshTrackingLens} from "./VideoTrackingLens";
import {createLookCamera, watchCameraSources} from "./LookCamera";
import {CNodeView3D} from "./nodes/CNodeView3D";
import {CNodeDisplaySkyOverlay} from "./nodes/CNodeDisplaySkyOverlay";
import {beginViewTerrain, selectPanoramaTerrain} from "./ViewTerrain";

const displayFields = ["effectsEnabled", "modelLightSize", "modelLightGain", "atmosphereEnabled", "atmosphereHaze", "atmosphereVisibilityKm",
    "toneMappingEnabled", "skyGradient", "viewExposure", "opticsBeforeSensor", "shadowsEnabled", "renderMode", "fastPhysicalPreview"];
const copyFields = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]));
const changed = () => { markSitchDirty(); setRenderOne(true); };
const cameraLabel = camera => "Camera " + camera.cameraIndex;

// Re-publishing replaces the previous camera's mirror, including its onChange
// handler. Show > Views and the header always edit the same visibility flag.
export function publishLookOverlays(viewId, index) {
    for (const {slot} of LOOK_OVERLAYS) {
        cameraNode(slot, index)?.showHideController?.shareAs(viewMenuKey(viewId, slot));
    }
}

// Scope only rows created for the camera. Shared commands and the permanent
// Location, Heading, FOV and Tweaks folders stay mounted, keeping their open
// state and all the original lil-gui listeners when switching cameras.
function cameraSections() {
    return [guiMenus.cameraLocation, guiMenus.cameraHeading, guiMenus.cameraFOV, guiMenus.cameraTweaks];
}

function menuRows() {
    return [guiMenus.camera, ...cameraSections()].flatMap(folder => folder.children);
}

class LookPane extends CNodeView3D {
    renderCanvas(frame) {
        const primary = this.lookSystem.primary;
        if (this.linkDisplay) for (const key of displayFields) this[key] = primary[key];
        // Effect nodes own the editor inputs. The draws run sequentially, with
        // per-view targets and uniforms refreshed before each pass.
        this.effectPasses = primary.effectPasses;
        const camera = this.camera;
        const aspect = camera.aspect;
        try {
            super.renderCanvas(frame);
        } finally {
            // A second projection of the same camera must not change the
            // frustum seen by the first view or the analysis graph.
            if (this.lookSystem.views.some(v => v !== this && v.camera === camera)) {
                camera.aspect = aspect;
                camera.updateProjectionMatrix();
            }
        }
    }
}

class LookSystem {
    constructor(setup) {
        this.setup = setup;
        this.primary = NodeMan.get("lookView");
        this.cameras = [NodeMan.get("lookCamera")];
        this.views = [];
        this.selectors = [];
        this.controls = new Map();
        this.transportDefaults = new WeakMap();
        this.selected = "lookCamera";
        const menu = guiMenus.camera;
        NodeMan.get("fixedCameraPosition").cameraIndex = 1;
        this.selector = menu.add(this, "selected", this.choices()).name("Camera").listen()
            .tooltip("Choose the camera to edit. Each Look pane selects the camera it shows in its header menu.")
            .onChange(() => this.showCamera());
        const add = menu.add(this, "addCamera").name("Add Camera");
        const reference = this.referenceControl = menu.add(this, "referenceVideo", this.videoChoices())
            .name("Reference Video").listen().onChange(changed)
            .tooltip("Sets the video used for aspect, lens metadata, camera fitting and editor frame ranges.");
        menu.$children.prepend(this.selector.domElement, add.domElement, reference.domElement);
        this.viewFolder = guiMenus.view.addFolder("Look Views").open();
        guiMenus.view.$children.prepend(this.viewFolder.domElement);
        this.viewFolder.add(this, "addView").name("Add Look View");
        this.viewFolder.add(this, "arrange").name("Tile Main and Looks");
        NodeMan.get("mainView").beginViewTerrain = beginViewTerrain;
        this.register(this.primary, "lookCamera");
        watchCameraSources(this.cameras);
    }

    arrange() {
        const panes = [NodeMan.get("mainView"), ...this.views].filter(v => v.visible);
        const columns = Math.ceil(Math.sqrt(panes.length));
        const rows = Math.ceil(panes.length / columns);
        panes.forEach((v, i) => {
            const row = Math.floor(i / columns);
            const count = Math.min(columns, panes.length - row * columns);
            Object.assign(v, {left: (i % columns) / count, top: row / rows, width: 1 / count, height: 1 / rows});
            v.updateWH();
        });
        changed();
    }

    choices() {
        return Object.fromEntries(this.cameras.map(node => [cameraLabel(node), node.id]));
    }

    videoChoices() {
        return Object.fromEntries(videoViews(NodeMan).map((_, i) => ["Video " + (i + 1), i + 1]));
    }

    get activeCamera() {
        return this.cameras.find(camera => camera.id === this.selected) ?? this.cameras[0];
    }

    get referenceVideo() { return this.activeCamera.videoIndex ?? 1; }

    set referenceVideo(index) {
        this.setReferenceVideo(this.activeCamera, index);
    }

    setReferenceVideo(camera, index) {
        const previous = camera.videoIndex ?? camera.cameraIndex ?? 1;
        camera.videoIndex = index;
        const video = videoForCamera(camera.cameraIndex);
        if (video) {
            for (const name of ["fitCameraPoints", "matchSkyline"]) {
                const overlay = cameraNode(name, camera.cameraIndex);
                if (!overlay || overlay.overlayView === video) continue;
                overlay.setOverlayView(video);
            }
            cameraNode("ptzAngles", camera.cameraIndex)?.followVideoAspect();
            NodeMan.get(camera.id + "_Frustum", false)?.recalculate();
        }
        // Relinking can remove or restore calibration for the tracked clip,
        // even when both videos have identical dimensions.
        if (previous !== index) refreshTrackingLens(camera.cameraIndex ?? 1);
    }

    // An import is initially in one video pane. UTC sync can later move that
    // same entry to a different camera. Apply the default once per pairing,
    // so re-syncing or opening a save respects the user's overlay choice.
    transportImported(viewId, entry) {
        this.transportDefaults.set(entry, new Set());
        for (const camera of this.cameras) {
            if (viewId === cameraId("video", camera.videoIndex ?? camera.cameraIndex)) {
                this.applyTransportDefault(camera, entry);
            }
        }
    }

    applyTransportDefault(camera, entry) {
        const applied = this.transportDefaults.get(entry);
        if (!applied || applied.has(camera)) return;
        applied.add(camera);
        cameraNode("MQ9UI", camera.cameraIndex)?.setVisible(true);
    }

    // One camera and one Look per recording. Reuse numbered panes on a
    // second sync rather than accumulating cameras or sharing controllers.
    matchRecordings(clips) {
        const selected = this.selected;
        const panes = clips.map(({track, entry}, i) => {
            const index = i + 1;
            const camera = this.cameras[i] ?? this.addCamera({videoIndex: index});
            this.setReferenceVideo(camera, index);
            const view = this.views[i] ?? this.addView({cameraID: camera.id});
            this.bind(view, camera.id);
            this.applyTransportDefault(camera, entry);
            for (const [name, choice] of [
                ["cameraTrackSwitch", track.shortName],
                ["CameraLOSController", track.anglesController.id],
                ["fovSwitch", track.trackID],
            ]) {
                const control = cameraNode(name, camera.cameraIndex);
                if (control?.inputs[choice]) control.selectOptionQuietly(choice);
            }
            const frustum = NodeMan.get(camera.id + "_Frustum", false);
            if (frustum) {
                frustum.matchVideoAspect = true;
                frustum.rebuild();
            }
            return view;
        });
        this.selected = selected;
        this.showCamera();
        return panes;
    }

    showCamera() {
        const active = this.activeCamera;
        if (this.cameras.length > 1) {
            const folders = cameraSections();
            for (const [id, rows] of this.controls) {
                for (const row of rows) {
                    row.domElement.classList.toggle("other-camera-control", id !== active.id);
                    if (id === active.id && row.$title) folders.push(row);
                }
            }
            for (const folder of folders) {
                // Keep the title text intact as the key in saved menu layouts.
                folder.$title.dataset.cameraLabel = cameraLabel(active);
                Globals.menuBar.activateFolder(folder);
            }
        }
        NodeMan.get("cameraMenu", false)?.setCamera(active.cameraIndex);
        EventManager.dispatchEvent("lookCameraSelected", active.cameraIndex);
        updateCameraFOVControls();
        setRenderOne(true);
    }

    addCamera(saved) {
        const index = this.cameras.length + 1;
        const before = new Set(menuRows());
        const node = createLookCamera(index, this.activeCamera, this.setup, saved);
        const rows = menuRows().filter(row => !before.has(row));
        this.controls.set(node.id, rows);
        // Keep the same order relative to shared controls (e.g. Main Near Plane).
        const originals = this.controls.get("lookCamera") ?? [...before];
        const paired = [];
        for (const row of rows) {
            // Unit changes and editor state can rename a row after setup. Use
            // its property first, and its label to disambiguate repeated keys.
            const matches = originals.filter(c => c.parent === row.parent && c.property === row.property
                && c._title === row._title && !paired.includes(c));
            const original = matches.find(c => c._name === row._name)
                ?? (matches.length === 1 && row.property ? matches[0] : undefined);
            if (original) {
                Globals.menuBar.shareRowPosition(original, row);
                paired.push(original);
            }
        }
        if (index === 2) this.controls.set("lookCamera", paired);
        this.cameras.push(node);
        if (index === 2) this.setup.refreshWindCameraLabels?.();
        this.syncCameraPanels();
        this.selected = node.id;
        const choices = this.choices();
        for (const control of [this.selector, ...this.selectors]) control.options(choices);
        this.showCamera();
        if (!saved) changed();
        return node;
    }

    bind(view, id) {
        const node = this.cameras.find(c => c.id === id) ?? this.cameras[0];
        view.cameraID = node.id;
        view.cameraNode = node;
        view.controls.camera = node.camera;
        // The same camera may be shown in several panes, in any order.
        node.freeLookController?.shareAs(viewMenuKey(view.id, "freeLook"));
        node.yCompressController?.shareAs(viewMenuKey(view.id, "yCompress"));
        NodeMan.get(node.id + "_Frustum", false)?.groundVideoController?.shareAs(viewMenuKey(view.id, "groundVideo"));
        this.syncCameraPanels();
        publishLookOverlays(view.id, node.cameraIndex);
        const buildings = NodeMan.get("TerrainModel", false)?.UI?.buildingsNode;
        if (buildings) buildings.updateWhilePaused = true;
        setRenderOne(true);
    }

    syncCameraPanels() {
        for (const camera of this.cameras) {
            const index = this.views.findIndex(v => v.cameraNode === camera);
            const host = this.views[index];
            const tip = host
                ? `Show the overlay for ${cameraLabel(camera)} in Look ${index + 1}. It follows the camera.`
                : `Select ${cameraLabel(camera)} in a Look pane to see its overlay.`;
            for (const {slot} of LOOK_OVERLAYS) {
                const hud = cameraNode(slot, camera.cameraIndex);
                if (!hud) continue;
                // Keep the checkbox state when the camera temporarily has no pane.
                hud.waitingForHost = !host;
                hud.showHideController?.tooltip(tip);
                if (!host || hud.in.relativeTo === host) continue;
                hud.removeInput("relativeTo");
                hud.addInput("relativeTo", host);
                hud.updateWH();
            }
        }
    }

    register(view, id) {
        this.views.push(view);

        view.lookSystem = this;
        view.displayLookAtProvider = this.primary.displayLookAtProvider;
        view.beginViewTerrain = beginViewTerrain;
        view.selectPanoramaTerrain = selectPanoramaTerrain;
        view.tileError = 3;
        this.bind(view, id);
        const title = "Look " + this.views.length;
        const addSelector = (menu, label) => {
            const row = menu.add(view, "cameraID", this.choices()).name(label).listen()
                .tooltip("Choose the camera this pane shows. Select the camera to edit at the top of the Camera menu.")
                .onChange(value => { this.bind(view, value); changed(); });
            this.selectors.push(row);
            return row;
        };
        addSelector(this.viewFolder, title);
        const menu = view.uiBar?.titleMenu;
        if (menu) {
            const row = addSelector(menu, "Camera");
            menu.$children.prepend(row.domElement);
            if (view !== this.primary) {
                menu.add(view, "linkDisplay").name("Use Look 1 display settings").listen().onChange(changed);
                for (const [key, label] of [["effectsEnabled", "Effects"], ["atmosphereEnabled", "Atmosphere"],
                    ["atmosphereHaze", "Haze"], ["toneMappingEnabled", "Tone mapping"]]) {
                    menu.add(view, key).name(label).listen().onChange(() => { view.linkDisplay = false; changed(); });
                }
            }
            menu.add(view, "tileError", 1, 12, 0.25).name("Tile error (px)").listen().onChange(changed);
        }
    }

    addView(saved) {
        const index = this.views.length + 1;
        const previousAspect = this.cameras.map(c => c.camera.aspect);
        const id = saved?.cameraID ?? this.selected;
        const view = new LookPane({
            id: "lookView" + index, camera: this.cameras.find(c => c.id === id)?.id ?? "lookCamera",
            menuName: "Look " + index, isLookView: true, syncVideoZoom: this.primary.syncVideoZoom,
            syncPixelZoomWithVideo: this.primary.syncPixelZoomWithVideo,
            left: 0.04 + (index % 3) * 0.035, top: index % 2 ? 0.05 : 0.51, width: 0.4, height: 0.43,
            draggable: true, resizable: true, freeAspect: true, shiftDrag: true,
            background: this.primary.background, colorPipelineVersion: 1, opticsBeforeSensor: true,
        });
        view.addOrbitControls();
        this.cameras.forEach((c, i) => {
            c.camera.aspect = previousAspect[i];
            c.camera.updateProjectionMatrix();
        });
        Object.assign(view, copyFields(this.primary, displayFields));
        view.linkDisplay = saved?.linkDisplay ?? true;
        this.register(view, id);
        // addNightSky only visits views that existed during scene setup.
        const nightSky = NodeMan.get("NightSkyNode", false);
        if (nightSky && view.canDisplayNightSky) {
            new CNodeDisplaySkyOverlay({
                id: view.id + "_NightSkyOverlay", overlayView: view,
                camera: view.camera, nightSky, gui: nightSky.labelsGUI,
            });
        }
        if (!saved) changed();
        return view;
    }

    serialize() {
        if (this.cameras.length === 1 && this.views.length === 1 && this.primary.tileError === 3 && this.referenceVideo === 1) return;
        return {selected: this.selected, primaryVideo: this.cameras[0].videoIndex,
            cameras: this.cameras.slice(1).map(c => ({id: c.id, aim: c.aimTarget, videoIndex: c.videoIndex})),
            views: this.views.map(v => copyFields(v, ["cameraID", "linkDisplay", "tileError"]))};
    }

    restore(state) {
        if (!Array.isArray(state.cameras) || !Array.isArray(state.views)) return;
        this.referenceControl.options(this.videoChoices());
        if (state.primaryVideo) this.referenceVideo = state.primaryVideo;
        for (const camera of state.cameras) this.addCamera(camera);
        state.views.forEach((settings, i) => {
            const view = this.views[i] ?? this.addView(settings);
            this.bind(view, settings.cameraID);
            view.tileError = settings.tileError ?? 3;
        });
        this.selected = this.cameras.find(c => c.id === state.selected)?.id ?? "lookCamera";
        this.showCamera();
    }
}

export function installLookViews(setup) {
    const system = new LookSystem(setup);
    EventManager.addEventListener("videoTimelineReady", ({viewId, transportEntry}) => {
        if (transportEntry) system.transportImported(viewId, transportEntry);
    });
    if (GlobalURLParams?.get("look2") === "1") system.addView();
}
