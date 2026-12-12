import {cameraNode as cameraSource, videoForCamera} from "../CameraContext";
import {registerSurfaceInteraction} from "../SurfaceInteraction";
import {mouseInViewOnly} from "../ViewUtils";
// The compass UI displays the compass rose and the heading
// base on an input camera node
import {CNodeViewUI} from "./CNodeViewUI";
import {getAzElFromPositionAndForward, getCompassHeading} from "../SphericalMath";
import {MV3} from "../threeUtils";
import {Box3, Raycaster, Vector3} from "three";
import * as LAYER from "../LayerMasks";
import {getPointBelow, intersectSurface} from "../threeExt";
import {ECEFToLLAVD_radii, haversineDistanceKM} from "../LLA-ECEF-ENU";
import {forward as mgrsForward} from "mgrs";
import {degrees} from "../utils";
import {guiMenus, NodeMan, setRenderOne, Sit} from "../Globals";
import {par} from "../par";
import {objectFocusTrack} from "../CameraFocusUI";
import {extractFOV} from "../FOVUtils";
import {MQ9TrackingSimulation} from "../MQ9TrackingSimulation";
import {MQ9_TRACKING_DEFAULTS} from "../MQ9TrackingModel";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {getHUDColor} from "../HUDColor";
import {getHUDImageRect} from "../HUDImageRect";
import {formatDM, formatDMS} from "../CoordinateFormat";
import {drawHUDText, ensureMQ9FontLoaded, MQ9_FONT} from "../HUDFonts";

// Position readouts. Latitude degrees are zero-padded to two digits so the
// column lines up; longitude degrees are not. DM shows minutes to 3 places
// (≈ 0.1 m, matching 0.1" in DMS) — the marine GPS / ICAO flight-plan form,
// and about the same width as DMS so it fits the same grid columns.
const LAT_DMS = {axis: "lat", padDegrees: 2};   // 40°26'46.0"N
const LON_DMS = {axis: "lon"};                  // 118°24'05.0"W
const LAT_DM = {axis: "lat", padDegrees: 2};    // 40°26.767'N
const LON_DM = {axis: "lon"};                   // 118°24.083'W

export class   CNodeMQ9UI extends CNodeViewUI {

    constructor(v) {
        super(v);
        this.fontReady = ensureMQ9FontLoaded();
        this.input("camera");  // a camera node, this is the camera track

        // optional camera track for reticle display
        this.addInput("cameraTrack", cameraSource("cameraTrackSwitchSmooth", this.in.camera.cameraIndex), true);

        this.cx = 50;
        this.cy = 50;
        this.doubleClickFullScreen = false;

        this.gridCols = 60;
        this.gridRows = 30;
        this.gridTexts = [];

        // Display mode indices for cycling
        // 0 = MGRS
        // 1 = Lat/Long decimal degrees
        // 2 = Lat/Long DMS (DD°MM'SS.S")
        // 3 = Lat/Long DM (DD°MM.MMM') — degrees & decimal minutes
        this.acftPosMode = v.acftPosMode ?? 0;
        this.targetPosMode = v.targetPosMode ?? 0;
        // Altitude mode (0 = MSL ft, 1 = HAT ft, 2 = MSL m, 3 = HAT m)
        // Feet stay at 0/1 so previously saved sitches keep the units they were saved with
        this.acftAltMode = v.acftAltMode ?? 0;
        this.targetAltMode = v.targetAltMode ?? 0;
        // Distance mode (0 = M, 1 = KM, 2 = NM)
        this.slrMode = v.slrMode ?? 0;
        this.grnMode = v.grnMode ?? 0;
        // IR mode (0 = IR WHT, 1 = IR BLK, 2 = WHT, 3 = BLK, 4 = EO)
        this.irMode = v.irMode ?? 0;
        // Target mode (0 = TARGET, 1 = GROUND)
        this.targetMode = v.targetMode ?? 0;

        this.addSimpleSerial("acftPosMode");
        this.addSimpleSerial("targetPosMode");
        this.addSimpleSerial("acftAltMode");
        this.addSimpleSerial("targetAltMode");
        this.addSimpleSerial("slrMode");
        this.addSimpleSerial("grnMode");
        this.addSimpleSerial("irMode");
        this.addSimpleSerial("targetMode");

        this.trackingEnabled = v.trackingEnabled ?? false;
        this.trackingObject = v.trackingObject ?? "targetObject";
        this.trackingSettings = {...MQ9_TRACKING_DEFAULTS, ...v.trackingSettings};
        this.trackingProgram = v.trackingProgram ?? null;
        this.trackingStatus = "Off";
        this.trackingLowConfidence = false;
        for (const key of ["trackingEnabled", "trackingObject", "trackingSettings", "trackingProgram"]) this.addSimpleSerial(key);
        this.setupTrackingMenu();

        const grey = '#888888';

        // Left side text (dummy - grey, left aligned)
        this.addGridText(1, 1, "JAREA", grey, 'left');
        this.addGridText(1, 2, "NAR", grey, 'left');
        // IR mode - clickable to cycle IR WHT/IR BLK/WHT/BLK/EO
        this.irModeText = this.addGridText(1, 3, "IR WHT", '#FFFFFF', 'left', 'irMode');
        this.addGridText(1, 4, "P1", grey, 'left');
        this.addGridText(1, 5, "92/131", grey, 'left');
        this.addGridText(1, 6, "1173", grey, 'left');
        this.addGridText(1, 7, "23C", grey, 'left');

        // Right side top - ACFT position (dynamic, right aligned)
        this.addGridText(60, 5, "ACFT", '#FFFFFF', 'right');
        // ACFT position rows - clickable to cycle MGRS/LatLon/DMS
        this.acftZone = this.addGridText(60, 6, "38S KC", '#FFFFFF', 'right', 'acftPos');
        this.acftEasting = this.addGridText(60, 7, "00000 00000", '#FFFFFF', 'right', 'acftPos');
        // ACFT altitude - clickable to cycle MSL/HAT in feet then meters
        this.acftAlt = this.addGridText(60, 8, "00000FT MSL", '#FFFFFF', 'right', 'acftAlt');

        // Right side middle (dummy - grey, right aligned)
        this.addGridText(60, 12, "LST", grey, 'right');
        this.addGridText(60, 13, "IDLE", grey, 'right');
        this.addGridText(60, 14, "1111", grey, 'right');

        // Right side bottom - target position (dynamic, right aligned)
        // Target mode - clickable to toggle TARGET/GROUND
        this.targetModeText = this.addGridText(60, 20, "TARGET", '#FFFFFF', 'right', 'targetMode');
        // Target position rows - clickable to cycle MGRS/LatLon/DMS
        this.targetZone = this.addGridText(60, 21, "38S KC", '#FFFFFF', 'right', 'targetPos');
        this.targetEasting = this.addGridText(60, 22, "00000 00000", '#FFFFFF', 'right', 'targetPos');
        // BRG - label left-aligned, value right-aligned
        this.addGridText(47, 23, "BRG", '#FFFFFF', 'left');
        this.targetBRGVal = this.addGridText(60, 23, "000", '#FFFFFF', 'right');
        // SLR - label left-aligned, value right-aligned, clickable to cycle M/KM/NM
        this.addGridText(47, 24, "SLR", '#FFFFFF', 'left');
        this.targetSLRVal = this.addGridText(60, 24, "0000M", '#FFFFFF', 'right', 'slr');
        // GRN - label left-aligned, value right-aligned, clickable to cycle M/KM/NM
        this.addGridText(47, 25, "GRN", '#FFFFFF', 'left');
        this.targetGRNVal = this.addGridText(60, 25, "0000M", '#FFFFFF', 'right', 'grn');
        this.addGridText(47, 26, "TWD", grey, 'left');
        this.addGridText(60, 26, "103M", grey, 'right');
        this.addGridText(47, 27, "ELV", grey, 'left');
        this.addGridText(60, 27, "489FT", grey, 'right');

        // Bottom (dummy - grey)
        // Faint provenance mark for rendered footage, sitting above SEL in the
        // otherwise empty left column. Same font/color as the other disabled text
        this.addGridText(1, 27, "SITREC", grey, 'left');
        this.addGridText(1, 28, "SEL", grey, 'left');
        this.addGridText(1, 29, "00:03:59", grey, 'left');
        this.addGridText(30, 28, "ELRF", grey, 'center');

        this.canvas.style.pointerEvents = 'none';
        this.unregisterButtonInteraction = registerSurfaceInteraction(this.canvas, {
            model: this, view: this, profile: "buttons", intent: {kind: "click", priority: 85},
            contains: e => (e.target === this.div || e.target?.tagName === "CANVAS") && mouseInViewOnly(this, e.clientX, e.clientY),
            hitTest: e => {
                const r = this.canvas.getBoundingClientRect();
                return this.getClickedTextElement(e.clientX - r.left, e.clientY - r.top) ? {} : null;
            },
            click: e => this.handleMouseDown(e),
            cursor: "pointer",
        });

        // Prevent double-click from propagating through to 3D view
        this.boundHandleDblClick = (e) => this.handleDblClick(e);
        this.canvas.addEventListener('dblclick', this.boundHandleDblClick);
        this.unregisterTrackingInteraction = registerSurfaceInteraction(this.canvas, {
            model: this, view: this, profile: "mq9Tracking", intent: {kind: "drag", priority: 80},
            enabled: () => this.trackingEnabled && this.visible,
            contains: e => mouseInViewOnly(this, e.clientX, e.clientY),
            hitTest: e => {
                const rect = this.canvas.getBoundingClientRect();
                return this.getClickedTextElement(e.clientX - rect.left, e.clientY - rect.top) ? null : {};
            },
            move: (e, dx, dy) => {
                const rect = this.hudRect ?? this.getHUDRect();
                this.trackingCommand("slew", {pixels: [dx * 480 / rect.height, dy * 480 / rect.height]});
            }, cursor: "crosshair",
        });
    }

    setupTrackingMenu() {
        if (!guiMenus.camera) return;
        const menu = this.trackingMenu = guiMenus.camera.addFolder("MQ9 Tracking").close()
            .tooltip("Simulate the tracker of the MQ9 overlay: acquire a scene object and follow it, or hold a point on the ground.\n" +
                "The simulation aims the look camera. Each command is recorded at the current frame and replays when you scrub.\n" +
                "Turn it on with the checkbox in the folder title.");
        menu.add(this, "trackingEnabled").name("Simulate Tracking").listen().onChange(enabled => {
            if (enabled) this.startTrackingSimulation(); else this.stopTrackingSimulation();
            setRenderOne(true);
        }).tooltip("Track a projected scene object. With the MQ9 overlay shown, drag in the look view to slew;\n" +
            "while locked, slew is relative to the tracked object.\n" +
            "While this is on, Camera Tweaks > Free Look Camera is on. Turning this off sets Free Look back as it was.")
            .asFolderToggle();
        this.trackingObjectController = menu.add(this, "trackingObject", {"Target object": "targetObject"})
            .name("Scene Object").onChange(() => {
                this.trackingProgram = null; this.stopTrackingSimulation(); this.trackingEnabled = true; setRenderOne(true);
            })
            .tooltip("The scene object that the tracker can detect: the target object or any 3D object in the sitch.\n" +
                "Changing it clears the recorded commands and starts the simulation again from the current frame.");
        menu.add(this, "trackingStatus").name("State").listen().disable()
            .tooltip("Tracker state now: manual, ground, acquiring, refining, tracking, or coasting\n" +
                "(target lost, box flashing). Off when the simulation is not running.");
        const actions = {acquire: () => this.trackingCommand("acquire"), manual: () => this.trackingCommand("manual"),
            center: () => this.trackingCommand("center"),
            ground: () => this.trackingCommand("ground"), reset: () => {
                this.trackingProgram = null; this.stopTrackingSimulation(); this.startTrackingSimulation(); setRenderOne(true);
            }};
        menu.add(actions, "acquire").name("Acquire / Box Target")
            .tooltip("Start an acquisition: a box grows at the image center. If the scene object is in the box,\n" +
                "the tracker locks on, refines, then tracks it. If not, the box flashes and the tracker\n" +
                "falls back to Ground Track. Starts the simulation if it is not running.");
        menu.add(actions, "center").name("Center Tracked Object").tooltip("Move the tracked object to the image center over one second, then hold it there.");
        menu.add(actions, "manual").name("Manual Tracking")
            .tooltip("Drop the target and hold the camera where it points now. A slew then turns the camera directly.");
        menu.add(actions, "ground").name("Ground Track")
            .tooltip("Drop the target and lock the camera on the ground point at the image center.\n" +
                "The camera stays aimed there as the platform moves. A slew moves the locked point.");
        menu.add(actions, "reset").name("Reset Simulation")
            .tooltip("Clear the recorded commands and start the simulation again from the current frame.");
        menu.add(this, "trackingLowConfidence").name("Simulate Low Confidence").listen().onChange(() => {
            // Invalidate from the edited frame while preserving accepted history.
            this.trackingCommand("confidence", {value: this.trackingLowConfidence ? 0 : 1});
        }).tooltip("From the current frame, make the scene object undetectable, as if it were hard to see.\n" +
            "A locked tracker then coasts and falls back to Ground Track. Turn it off to restore full confidence.");
        menu.add(this.trackingSettings, "refineSeconds", .25, 5, .05).name("Refinement (seconds)").onChange(() => {
            if (this.trackingSimulation) { this.stopTrackingSimulation(); this.startTrackingSimulation(); }
        }).tooltip("Time the tracker needs a confident lock to go from refining to tracking.\n" +
            "The box shrinks onto the object over this time. A change replays the recorded commands.");
        menu.add(this.trackingSettings, "boxPixels", 20, 300, 1).name("Acquisition Box (pixels)").onChange(() => {
            if (this.trackingSimulation) { this.stopTrackingSimulation(); this.startTrackingSimulation(); }
        }).tooltip("Full size of the acquisition box, in pixels of a 640 x 480 image. The object must be in the box to be acquired.\n" +
            "A change replays the recorded commands.");
    }

    startTrackingSimulation(options) {
        if (this.trackingSimulation) return this.trackingSimulation;
        this.trackingEnabled = true;
        const cameraNode = this.in.camera, camera = cameraNode.camera;
        this.trackingSavedFreeLook = this.trackingNeedsRestore && this.trackingProgram
            ? this.trackingProgram.restoreFreeLook ?? false : cameraNode.freeLook;
        this.trackingNeedsRestore = false;
        cameraNode.freeLook = true;
        const program = this.trackingProgram;
        if (!options && program?.initial) {
            camera.position.fromArray(program.initial.position); camera.quaternion.fromArray(program.initial.quaternion);
            camera.fov = program.initial.fov;
        }
        const simulation = this.trackingSimulation = new MQ9TrackingSimulation(options ?? {
            camera, fps: Sit.fps, startFrame: program?.startFrame ?? par.frame,
            commands: program?.commands ?? [], options: this.trackingSettings,
            sensorAt: f => this.in.cameraTrack?.p(f)?.toArray() ?? camera.position.toArray(),
            lensAt: f => extractFOV(cameraSource("fovSwitch", cameraNode.cameraIndex)?.v(f) ?? camera.fov),
            observationAt: f => {
                const object = NodeMan.get(this.trackingObject, false);
                if (!object?.group) return null;
                const track = objectFocusTrack(object);
                const position = track !== object ? track.p(f) : object.group.getWorldPosition(new Vector3());
                const size = new Box3().setFromObject(object.group).getSize(new Vector3());
                if (!Number.isFinite(size.lengthSq()) || size.lengthSq() === 0) return null;
                return {id: object.id, position: position.toArray(), diameterM: Math.max(size.x, size.y, size.z),
                    confidence: 1, visible: object.group.visible && object.visible !== false};
            },
        });
        cameraNode.mq9Tracking = simulation;
        this.trackingProgram = {startFrame: simulation.startFrame, initial: simulation.initial, commands: simulation.commands,
            restoreFreeLook: this.trackingSavedFreeLook};
        return simulation;
    }

    stopTrackingSimulation() {
        // The camera input can already be GONE here, and on the teardown path it always is:
        // CNodeManager.unlinkDisposeRemove() empties node.inputs before calling dispose(),
        // and dispose() calls this. Since `get in()` returns `this.inputs` directly, that
        // leaves this.in.camera undefined, and dereferencing it threw right in the middle of
        // disposeAll() - aborting the sitch transition and leaving the app half torn down.
        //
        // There is nothing to restore on a camera we can no longer reach, and it is being
        // disposed in the same pass anyway, so the state we own is simply cleared. The normal
        // path - a user stopping the simulation, or modDeserialize - still has the input and
        // still does the full restore.
        const camera = this.in.camera;
        if (camera) {
            if (camera.mq9Tracking === this.trackingSimulation) delete camera.mq9Tracking;
            if (this.trackingSimulation) camera.freeLook = this.trackingSavedFreeLook;
            else if (this.trackingNeedsRestore && this.trackingProgram) camera.freeLook = this.trackingProgram.restoreFreeLook ?? false;
        }
        this.trackingNeedsRestore = false;
        this.trackingSimulation = null; this.trackingEnabled = false; this.trackingStatus = "Off";
    }

    modDeserialize(v) {
        if (this.trackingSimulation) this.stopTrackingSimulation();
        const settings = this.trackingSettings;
        super.modDeserialize(v);
        // Keep GUI controllers bound to the same settings object.
        if (settings && this.trackingSettings) {
            Object.assign(settings, this.trackingSettings); this.trackingSettings = settings;
        }
        this.trackingNeedsRestore = this.trackingEnabled;
    }

    trackingCommand(action, extra = {}) {
        const simulation = this.startTrackingSimulation();
        const rect = this.getHUDRect();
        simulation.imageAspect = rect.width / rect.height;
        simulation.command(action, par.frame, extra);
        setRenderOne(true);
    }

    updateTracking(frame, view) {
        if (view.cameraNode !== this.in.camera) return;
        if (!this.trackingEnabled) { if (this.trackingSimulation) this.stopTrackingSimulation(); return; }
        const simulation = this.startTrackingSimulation();
        const rect = this.getHUDRect();
        simulation.imageAspect = rect.width / rect.height;
        simulation.applyFrame(frame);
        this.trackingStatus = simulation.current?.state ?? "manual";
        this.trackingLowConfidence = simulation.confidence < simulation.model.options.confidenceThreshold;
        const objects = {"Target object": "targetObject"};
        for (const {data: node} of Object.values(NodeMan.list)) {
            if (node.constructor.name === "CNode3DObject") objects[node.id] = node.id;
        }
        const signature = JSON.stringify(objects);
        if (signature !== this.trackingObjectSignature) {
            this.trackingObjectSignature = signature; this.trackingObjectController?.options(objects);
        }
    }

    drawTrackingBox() {
        const simulation = this.trackingSimulation, display = simulation?.current;
        const box = display?.box;
        if (!this.trackingEnabled || !box?.visible) return;
        const c = this.ctx, rect = this.hudRect;
        const sx = rect.width / 640, sy = rect.height / 480;
        const x = rect.x + rect.width / 2 + (box.x - 320) * sy, y = rect.y + box.y * sy;
        const w = box.width * sy, h = box.height * sy;
        c.save(); c.strokeStyle = getHUDColor(); c.fillStyle = getHUDColor(); c.lineWidth = Math.max(.6, sy);
        if (box.style === "square") {
            const gap = Math.min(9 * sy, h / 2);
            c.beginPath(); c.moveTo(x + w/2, y - gap); c.lineTo(x + w/2, y - h/2);
            c.lineTo(x - w/2, y - h/2); c.lineTo(x - w/2, y + h/2);
            c.lineTo(x + w/2, y + h/2); c.lineTo(x + w/2, y + gap); c.stroke();
            if (display.boxWidthM !== null) {
                c.font = `${12 * sy}px ${MQ9_FONT}`; c.textAlign = "left"; c.textBaseline = "middle";
                drawHUDText(c, `${Math.round(display.boxWidthM)}M`, x + w/2 + 3*sx, y, 12*sy);
            }
        } else {
            const length = Math.min(w, h) * .23;
            c.beginPath();
            for (const a of [-1, 1]) for (const b of [-1, 1]) {
                c.moveTo(x + a*(w/2 - length), y + b*h/2); c.lineTo(x + a*w/2, y + b*h/2);
                c.lineTo(x + a*w/2, y + b*(h/2 - length));
            }
            c.stroke();
        }
        c.restore();
    }

    addGridText(col, row, text, color = '#FFFFFF', align = 'left', clickGroup = null, alpha = 1) {
        const entry = { col, row, text, color, align, clickGroup, alpha, bbox: null };
        this.gridTexts.push(entry);
        return entry;
    }

    // Check if coordinates (relative to canvas) are over a clickable text element
    getClickedTextElement(x, y) {
        for (const t of this.gridTexts) {
            if (t.clickGroup && t.bbox) {
                if (x >= t.bbox.x && x <= t.bbox.x + t.bbox.w &&
                    y >= t.bbox.y && y <= t.bbox.y + t.bbox.h) {
                    return t;
                }
            }
        }
        return null;
    }

    handleMouseDown(e) {
        // This only fires when pointer-events is 'auto' (i.e., when over text)
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const clickedText = this.getClickedTextElement(x, y);

        if (clickedText) {
            // Clicked on a text element - handle it
            this.cycleDisplayMode(clickedText.clickGroup);
            e.stopPropagation();
            e.preventDefault();
        }
    }

    handleDblClick(e) {
        // Prevent double-click from propagating through to the 3D view
        e.stopPropagation();
        e.preventDefault();
    }

    cycleDisplayMode(group) {
        switch (group) {
            case 'acftPos':
                // Cycle: 0=MGRS, 1=Decimal, 2=DMS, 3=DM
                this.acftPosMode = (this.acftPosMode + 1) % 4;
                break;
            case 'targetPos':
                this.targetPosMode = (this.targetPosMode + 1) % 4;
                break;
            case 'acftAlt':
                // Cycle: 0=MSL ft, 1=HAT ft, 2=MSL m, 3=HAT m
                this.acftAltMode = (this.acftAltMode + 1) % 4;
                break;
            case 'slr':
                // Cycle: 0=M, 1=KM, 2=NM
                this.slrMode = (this.slrMode + 1) % 3;
                break;
            case 'grn':
                this.grnMode = (this.grnMode + 1) % 3;
                break;
            case 'irMode':
                // Cycle: 0=IR WHT, 1=IR BLK, 2=WHT, 3=BLK, 4=EO
                this.irMode = (this.irMode + 1) % 5;
                break;
            case 'targetMode':
                // Cycle: 0=TARGET, 1=GROUND
                this.targetMode = (this.targetMode + 1) % 2;
                break;
        }
    }

    // Format distance based on mode (0=M, 1=KM, 2=NM)
    // Meters: 0 decimal places, KM/NM: 2 decimal places
    formatDistance(meters, mode) {
        switch (mode) {
            case 0: // Meters - integer
                return `${Math.round(meters)}M`;
            case 1: // Kilometers (1 km = 1000 m) - 2 decimal places
                return `${(meters / 1000).toFixed(2)}KM`;
            case 2: // Nautical miles (1 NM = 1852 m) - 2 decimal places
                return `${(meters / 1852).toFixed(2)}NM`;
            default:
                return `${Math.round(meters)}M`;
        }
    }

    // Format altitude based on mode (0=MSL ft, 1=HAT ft, 2=MSL m, 3=HAT m)
    // Datum: lla.z is HAE (height above the WGS84 ellipsoid). MSL subtracts the geoid
    // undulation, as CNodeWescamMXUI, CNodeLabels3D and CNode3DObject all do. HAT subtracts
    // the terrain elevation, which getTerrainElevation reports in that same HAE datum, so
    // the ellipsoid cancels out and HAT needs no geoid term of its own.
    // Units: rounded to the nearest foot or meter, with thousands separators
    formatAltitude(lla, mode) {
        const isHAT = (mode === 1 || mode === 3);
        const inMeters = (mode === 2 || mode === 3);
        let alt = lla.z;
        if (isHAT) {
            alt -= this.getTerrainElevation(lla);
        } else {
            alt -= meanSeaLevelOffset(lla.x, lla.y);
        }
        // 1 meter = 3.28084 feet
        const value = Math.round(inMeters ? alt : alt * 3.28084);
        return `${value.toLocaleString()}${inMeters ? "M" : "FT"} ${isHAT ? "HAT" : "MSL"}`;
    }

    // Get terrain elevation at a lat/lon position (returns meters)
    getTerrainElevation(lla) {
        const terrainNode = NodeMan.get("TerrainModel", false);
        if (terrainNode && terrainNode.maps && terrainNode.UI) {
            const map = terrainNode.maps[terrainNode.UI.mapType]?.map;
            if (map) {
                let elevation = map.getElevationInterpolated(lla.x, lla.y);
                const seaLevel = meanSeaLevelOffset(lla.x, lla.y);
                if (elevation < seaLevel) elevation = seaLevel;
                return elevation;
            }
        }
        return meanSeaLevelOffset(lla.x, lla.y);
    }


    getHUDRect(videoView = videoForCamera(this.in.camera.cameraIndex, true)) {
        return getHUDImageRect(this.widthPx, this.heightPx, videoView);
    }

    px(x) {
        return this.hudRect ? this.hudRect.x + this.hudRect.width * x / 100 : super.px(x);
    }

    px_square(x) {
        return this.hudRect ? this.hudRect.x + this.hudRect.width / 2 + this.hudRect.height * (x - 50) / 100 : super.px_square(x);
    }

    py(y) {
        return this.hudRect ? this.hudRect.y + this.hudRect.height * y / 100 : super.py(y);
    }

    sx(x) {
        return this.hudRect ? this.hudRect.width * x / 100 : super.sx(x);
    }

    renderCanvas(frame) {
        if (this.overlayView && !this.overlayView.visible) return;


        // get the three.js camera from the camera node
        const camera = this.in.camera.camera;

        camera.updateMatrixWorld();

        // get the camera's forward vector, the negative z basis from its matrix
        const forward = MV3(camera.matrixWorld.elements.slice(8,11));
        forward.negate();

        // get the heading of the camera, in radians
        // also used by CNodeCompassUI
        const heading = getCompassHeading(camera.position, forward, camera);

        // Update IR mode text based on current mode
        const irModeLabels = ['IR WHT', 'IR BLK', 'WHT', 'BLK', 'EO'];
        this.irModeText.text = irModeLabels[this.irMode];

        // Update ACFT position from camera
        // lla.x = latitude, lla.y = longitude, lla.z = altitude (meters)
        const lla = ECEFToLLAVD_radii(camera.position);

        // Format ACFT position based on display mode
        if (this.acftPosMode === 0) {
            // MGRS format: Zone (3 chars) + Grid Square (2 chars) on line 1, Easting + Northing on line 2
            const mgrs = mgrsForward([lla.y, lla.x], 5);
            const zone = mgrs.substring(0, 5);
            const easting = mgrs.substring(5, 10);
            const northing = mgrs.substring(10, 15);
            this.acftZone.text = zone;
            this.acftEasting.text = `${easting} ${northing}`;
        } else if (this.acftPosMode === 1) {
            // Decimal degrees: lat on line 1, lon on line 2
            this.acftZone.text = `${lla.x.toFixed(5)}`;
            this.acftEasting.text = `${lla.y.toFixed(5)}`;
        } else if (this.acftPosMode === 2) {
            // DMS format: DD°MM'SS.S"N/S for lat, DDD°MM'SS.S"E/W for lon
            this.acftZone.text = formatDMS(lla.x, LAT_DMS);
            this.acftEasting.text = formatDMS(lla.y, LON_DMS);
        } else {
            // DM format: DD°MM.MMM'N/S for lat, DDD°MM.MMM'E/W for lon
            this.acftZone.text = formatDM(lla.x, LAT_DM);
            this.acftEasting.text = formatDM(lla.y, LON_DM);
        }

        // Format ACFT altitude based on display mode (MSL/HAT datum, feet/meters units)
        this.acftAlt.text = this.formatAltitude(lla, this.acftAltMode);

        // Update target mode text
        const tracking = this.trackingEnabled && this.trackingSimulation?.current;
        if (tracking) this.targetMode = ["object", "coast"].includes(tracking.cameraMode) ? 0 : 1;
        const targetModeLabels = ['TARGET', 'GROUND'];
        this.targetModeText.text = targetModeLabels[this.targetMode];

        // Get target position based on mode
        let targetPos = null;
        if (tracking?.estimatedPosition && this.targetMode === 0) {
            targetPos = new Vector3(...tracking.estimatedPosition);
        } else if (this.targetMode === 0) {
            // TARGET mode - use target track
            if (!this.in.target) {
                if (NodeMan.exists("targetTrackSwitchSmooth")) {
                    this.addInput("target", "targetTrackSwitchSmooth");
                }
            }
            if (this.in.target) {
                targetPos = this.in.target.p(frame);
            }
        } else {
            // GROUND mode - ray through center of camera, try terrain first
            const terrainNode = NodeMan.get("TerrainModel", false);
            if (terrainNode) {
                const ray = new Raycaster(camera.position, forward.clone().normalize());
                ray.layers.mask |= LAYER.MASK_MAIN | LAYER.MASK_LOOK;
                const intersection = terrainNode.getClosestIntersect(ray);
                if (intersection) {
                    targetPos = intersection.point.clone();
                }
            }
            // Fall back to reference surface if no terrain hit
            if (!targetPos) {
                targetPos = intersectSurface(camera.position, forward);
            }
        }

        if (targetPos) {
            const targetLLA = ECEFToLLAVD_radii(targetPos);

            // Format target position based on display mode
            if (this.targetPosMode === 0) {
                // MGRS format
                const targetMgrs = mgrsForward([targetLLA.y, targetLLA.x], 5);
                const targetZoneStr = targetMgrs.substring(0, 3) + " " + targetMgrs.substring(3, 5) + " " + targetMgrs.substring(5, 10);
                const targetNorthingStr = targetMgrs.substring(10, 15);
                this.targetZone.text = targetZoneStr;
                this.targetEasting.text = targetNorthingStr;
            } else if (this.targetPosMode === 1) {
                // Decimal degrees
                this.targetZone.text = `${targetLLA.x.toFixed(5)}`;
                this.targetEasting.text = `${targetLLA.y.toFixed(5)}`;
            } else if (this.targetPosMode === 2) {
                // DMS format
                this.targetZone.text = formatDMS(targetLLA.x, LAT_DMS);
                this.targetEasting.text = formatDMS(targetLLA.y, LON_DMS);
            } else {
                // DM format (degrees + decimal minutes)
                this.targetZone.text = formatDM(targetLLA.x, LAT_DM);
                this.targetEasting.text = formatDM(targetLLA.y, LON_DM);
            }

            // Bearing from camera to target
            // Calculate true bearing (clockwise from north) using horizontal vector from camera to target
            const toTarget = targetPos.clone().sub(camera.position);
            const bearingRad = getCompassHeading(camera.position, toTarget.normalize(), null);
            // Convert radians to degrees, normalize to 0-360 range
            const bearingDeg = ((degrees(bearingRad) % 360) + 360) % 360;
            this.targetBRGVal.text = `${Math.round(bearingDeg)} T`;

            // SLR: Slant Range - direct 3D distance from camera to target (line-of-sight distance)
            const slantRange = camera.position.distanceTo(targetPos);
            this.targetSLRVal.text = this.formatDistance(slantRange, this.slrMode);

            // GRN: Ground Range - distance along ground surface between projected points
            // Project camera and target positions onto terrain/sphere surface using getPointBelow
            const camGroundPos = getPointBelow(camera.position);
            const targetGroundPos = getPointBelow(targetPos);
            // Convert ground positions to lat/lon and use Haversine formula for great-circle distance
            const camGroundLLA = ECEFToLLAVD_radii(camGroundPos);
            const targetGroundLLA = ECEFToLLAVD_radii(targetGroundPos);
            // haversineDistanceKM returns distance in km, convert to meters
            const groundRangeKM = haversineDistanceKM(camGroundLLA.x, camGroundLLA.y, targetGroundLLA.x, targetGroundLLA.y);
            const groundRange = groundRangeKM * 1000;
            this.targetGRNVal.text = this.formatDistance(groundRange, this.grnMode);
        } else {
            // No target (GROUND mode misses earth)
            this.targetZone.text = "-";
            this.targetEasting.text = "-";
            this.targetSLRVal.text = "-";
            this.targetGRNVal.text = "-";
        }

        // after updating any text (none yet), render the text
        super.renderCanvas(frame)

        const c = this.ctx;

        // Use one image coordinate system for text, scales and crosshair.
        this.hudRect = this.getHUDRect();
        let {x: gridX, y: gridY, width: gridW, height: gridH} = this.hudRect;

        // Render grid-based text (inset by one character on left and right)
        const hudColor = getHUDColor();
        const dimHUDColor = getHUDColor(0.55);
        const charWidth = gridW / (this.gridCols + 2);
        const charHeight = gridH / this.gridRows;
        gridX += charWidth;
        gridW -= charWidth * 2;
        // The reference OSD leaves space around its glyphs within each grid cell.
        // Use 12px type at 640x480; fractional sizes preserve image zoom scaling.
        const fontSize = charHeight * 0.75;
        c.font = `${fontSize}px ${MQ9_FONT}`;
        c.textBaseline = 'top';
        for (const t of this.gridTexts) {
            c.fillStyle = t.alpha < 1 ? getHUDColor(t.alpha)
                : t.color === '#888888' ? dimHUDColor : hudColor;
            c.textAlign = t.align;
            let x;
            if (t.align === 'right') {
                x = gridX + t.col * charWidth;
            } else if (t.align === 'center') {
                x = gridX + (t.col - 0.5) * charWidth;
            } else {
                x = gridX + (t.col - 1) * charWidth;
            }
            const y = gridY + (t.row - 1) * charHeight;
            // drawHUDText outlines each glyph in opaque black, which at a low
            // fill alpha would swamp the fill and read as dark text. A
            // translucent entry is therefore filled plain.
            if (t.alpha < 1) c.fillText(t.text, x, y);
            else drawHUDText(c, t.text, x, y, fontSize);

            // Store bounding box for click detection on clickable elements
            if (t.clickGroup) {
                const textWidth = c.measureText(t.text).width;
                let bboxX;
                if (t.align === 'right') {
                    bboxX = x - textWidth;
                } else if (t.align === 'center') {
                    bboxX = x - textWidth / 2;
                } else {
                    bboxX = x;
                }
                t.bbox = { x: bboxX, y: y, w: textWidth, h: charHeight };
            }
        }


        // draw the letter N in the center
        c.fillStyle = hudColor;
        const northFontSize = fontSize * 0.7;
        c.font = `${northFontSize}px ${MQ9_FONT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';

        const x = this.rx_square(this.cx,this.cy+27,heading+Math.PI);
        const y = this.ry(this.cx,this.cy+27,heading+Math.PI);

        drawHUDText(c, 'N', x, y, northFontSize);


        const crosshairWidth = 1
        const crosshairColor = hudColor
        const crosshairGap = 2
        const crosshairLength = 6

        // draw four lines to make a crosshair with a gap in the    middle
        c.strokeStyle = crosshairColor;
        c.lineWidth = crosshairWidth;
        c.beginPath();
        c.moveTo(this.px_square(this.cx), this.py(this.cy - crosshairLength));
        c.lineTo(this.px_square(this.cx), this.py(this.cy - crosshairGap));
        c.moveTo(this.px_square(this.cx), this.py(this.cy + crosshairGap));
        c.lineTo(this.px_square(this.cx), this.py(this.cy + crosshairLength));
        c.moveTo(this.px_square(this.cx - crosshairLength), this.py(this.cy));
        c.lineTo(this.px_square(this.cx - crosshairGap), this.py(this.cy));
        c.moveTo(this.px_square(this.cx + crosshairGap), this.py(this.cy));
        c.lineTo(this.px_square(this.cx + crosshairLength), this.py(this.cy));
        c.stroke();

        // Heading graticule at top of display
        this.drawTrackingBox();
        // Get airframe heading from camera track velocity corrected for wind
        // Airframe heading = direction the aircraft is pointing (into the wind relative to ground track)
        // Air velocity = Ground velocity - Wind velocity
        let airframeHeadingDeg = 0;
        if (this.in.cameraTrack) {
            const trackPos = this.in.cameraTrack.p(frame);
            const nextFrame = frame + 1;
            const nextPos = this.in.cameraTrack.p(nextFrame);
            // Ground velocity (meters per frame)
            const groundVelocity = nextPos.clone().sub(trackPos);

            // Get wind and calculate air velocity
            const localWind = NodeMan.get("localWind", false);
            let airVelocity = groundVelocity.clone();
            if (localWind) {
                // Wind vector is in meters per frame, same as velocity
                const windVector = localWind.getValueFrame(frame, trackPos);
                // Air velocity = Ground velocity - Wind velocity
                airVelocity.sub(windVector);
            }

            if (airVelocity.lengthSq() > 0.001) {
                const airframeHeadingRad = getCompassHeading(trackPos, airVelocity.normalize(), null);
                airframeHeadingDeg = ((degrees(airframeHeadingRad) % 360) + 360) % 360;
            }
        }

        // Camera azimuth relative to airframe heading
        const cameraHeadingDeg = ((degrees(heading) % 360) + 360) % 360;
        let relativeAzimuth = cameraHeadingDeg - airframeHeadingDeg;
        if (relativeAzimuth > 180) relativeAzimuth -= 360;
        if (relativeAzimuth < -180) relativeAzimuth += 360;

        // Graticule dimensions - use same fontSize as grid text
        const gratCenterX = gridX + gridW / 2;
        const gratWidth = gridW * 0.25;
        const boxPadding = charWidth * 0.05;
        const boxWidth = charWidth * 3 + boxPadding * 2;
        const boxHeight = charHeight * 1.1;
        const tickHeight = charHeight * 0.6;
        const triSize = charHeight * 0.4;
        const gratY = gridY + charHeight * 0.2;
        const scaleY = gratY + boxHeight + triSize + tickHeight;

        c.strokeStyle = hudColor;
        c.fillStyle = hudColor;
        c.lineWidth = 1;

        // Draw the scale line
        c.beginPath();
        c.moveTo(gratCenterX - gratWidth / 2, scaleY);
        c.lineTo(gratCenterX + gratWidth / 2, scaleY);
        c.stroke();

        // Draw ticks above the line
        const tickAngles = [-180, -150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150, 180];
        const majorTicks = [-180, -90, 0, 90, 180];
        for (const angle of tickAngles) {
            const tickX = gratCenterX + (angle / 180) * (gratWidth / 2);
            const isMajor = majorTicks.includes(angle);
            const th = isMajor ? tickHeight : tickHeight * 0.5;
            c.beginPath();
            c.moveTo(tickX, scaleY);
            c.lineTo(tickX, scaleY - th);
            c.stroke();
        }

        // Draw heading box with airframe heading value (T outside box)
        c.strokeRect(gratCenterX - boxWidth / 2, gratY, boxWidth, boxHeight);
        c.font = `${fontSize}px ${MQ9_FONT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        drawHUDText(c, `${Math.round(airframeHeadingDeg)}`, gratCenterX, gratY + boxHeight / 2, fontSize);
        // T outside the box to the right
        c.textAlign = 'left';
        drawHUDText(c, 'T', gratCenterX + boxWidth / 2 + 2, gratY + boxHeight / 2, fontSize);

        // Draw solid triangle below the box pointing down
        c.beginPath();
        c.moveTo(gratCenterX - triSize / 2, gratY + boxHeight);
        c.lineTo(gratCenterX + triSize / 2, gratY + boxHeight);
        c.lineTo(gratCenterX, gratY + boxHeight + triSize);
        c.closePath();
        c.fill();

        // Draw inverted V (caret) for camera azimuth with number below
        const caretX = gratCenterX + (relativeAzimuth / 180) * (gratWidth / 2);
        const caretY = scaleY + charHeight * 0.15;
        const caretSize = charHeight * 0.4;
        c.beginPath();
        c.moveTo(caretX - caretSize / 2, caretY + caretSize);
        c.lineTo(caretX, caretY);
        c.lineTo(caretX + caretSize / 2, caretY + caretSize);
        c.stroke();

        // Draw relative azimuth number below the caret
        c.font = `${fontSize}px ${MQ9_FONT}`;
        c.textAlign = 'center';
        drawHUDText(c, `${Math.round(relativeAzimuth)}`, caretX, caretY + caretSize + charHeight * 0.6, fontSize);

        // Elevation scale on the left side
        // Get camera elevation angle
        const azel = getAzElFromPositionAndForward(camera.position, forward);
        const elevation = azel[1];

        // Scale dimensions
        const elevScaleX = gridX + charWidth * 4;
        const elevScaleTop = gridY + gridH * 0.4;
        const elevScaleBottom = gridY + gridH * 0.6;
        const elevScaleHeight = elevScaleBottom - elevScaleTop;
        const elevTickLength = charWidth * 0.8;
        const elevMinorTickLength = charWidth * 0.4;

        // Scale range: -120 to 60 degrees
        const elevMin = -120;
        const elevMax = 60;
        const elevRange = elevMax - elevMin;

        // Draw the vertical scale line
        c.strokeStyle = hudColor;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(elevScaleX, elevScaleTop);
        c.lineTo(elevScaleX, elevScaleBottom);
        c.stroke();

        // Draw ticks and labels
        const majorElevTicks = [60, 0, -60, -120];
        const minorElevTicks = [30, -30, -90];

        c.font = `${fontSize}px ${MQ9_FONT}`;
        c.fillStyle = hudColor;
        c.textAlign = 'right';
        c.textBaseline = 'middle';

        for (const deg of majorElevTicks) {
            const y = elevScaleTop + ((elevMax - deg) / elevRange) * elevScaleHeight;
            c.beginPath();
            c.moveTo(elevScaleX, y);
            c.lineTo(elevScaleX - elevTickLength, y);
            c.stroke();
            drawHUDText(c, `${deg}`, elevScaleX - elevTickLength - charWidth * 0.3, y, fontSize);
        }

        for (const deg of minorElevTicks) {
            const y = elevScaleTop + ((elevMax - deg) / elevRange) * elevScaleHeight;
            c.beginPath();
            c.moveTo(elevScaleX, y);
            c.lineTo(elevScaleX - elevMinorTickLength, y);
            c.stroke();
        }

        // Draw elevation indicator (arrow with value)
        const clampedElev = Math.max(elevMin, Math.min(elevMax, elevation));
        const elevIndicatorY = elevScaleTop + ((elevMax - clampedElev) / elevRange) * elevScaleHeight;
        const arrowSize = charHeight * 0.4;

        // Draw arrow pointing left
        c.beginPath();
        c.moveTo(elevScaleX + arrowSize, elevIndicatorY - arrowSize / 2);
        c.lineTo(elevScaleX, elevIndicatorY);
        c.lineTo(elevScaleX + arrowSize, elevIndicatorY + arrowSize / 2);
        c.stroke();

        // Draw elevation value to the right of arrow
        c.textAlign = 'left';
        drawHUDText(c, `${Math.round(elevation)}`, elevScaleX + arrowSize + charWidth * 0.3, elevIndicatorY, fontSize);

    }

    dispose() {
        this.stopTrackingSimulation();
        this.trackingMenu?.destroy();
        this.unregisterTrackingInteraction?.();
        // Clean up event listeners
        this.unregisterButtonInteraction?.();
        if (this.canvas && this.boundHandleDblClick) {
            this.canvas.removeEventListener('dblclick', this.boundHandleDblClick);
        }
        super.dispose();
    }

}
