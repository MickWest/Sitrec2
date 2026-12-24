import {FileManager, guiMenus, NodeMan, Sit} from "../Globals";
import {getDateTimeFilename} from "../utils";
import {SITREC_SHARE_APP} from "../configUtils";
import {encodeShareParam, toShareableCustomValue} from "../SitrecObjectResolver";
import {showError} from "../showError";

export function populateGimbalAnalysisMenu(manager) {
    // ── Gimbal Preset — full pipeline, creates a new sitch ──
    // Folder shell created once in initializeOnce; rebuild contents here.
    const gimbalFolder = guiMenus.gimbalAnalysis;

    const owner = Sit;
    gimbalFolder.add({
        async openLab() {
            try {
                const {openLab} = await import(/* webpackChunkName: "gimbal-lab" */ "./GimbalLab");
                if (Sit === owner) await openLab();
            } catch (error) {
                showError("Could not open Gimbal Lab. ", null, error.message);
            }
        },
    }, "openLab").name("Open Gimbal Lab")
        .tooltip("Compare the recording with 3D clouds. Try flight paths, camera aim, winds and refraction. Loads the clip and cloud model on demand.");


    manager._gimbalConfig = {
        showGlare: true, showATFLIR: true,
        cloudWindFrom: 240,  cloudWindKnots: 17,
        startDistance: 32,   targetSpeed: 340,
        defaultTraverse: "Const Air Spd",
        fleetTurnStart: 0,  fleetTurnRate: 8,
        fleetAcceleration: 2, fleetSpacing: 0.7,
        fleetX: 20, fleetY: -5.27,
    };
    if (Sit.gimbalSetup) Object.assign(manager._gimbalConfig, Sit.gimbalSetup);
    const gc = manager._gimbalConfig;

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
            gimbalSetup: {...manager._gimbalConfig, ...liveSeed, ...(pipeline ? {pipeline} : {})},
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
        manager._enableGimbalAnalysis = async () => {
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
                            console.warn("Gimbal preset: rehosted video is unavailable or too small, ignoring");
                        }
                    } catch {
                        console.warn("Gimbal preset: could not verify rehosted video");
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
        gimbalFolder.add(manager, "_enableGimbalAnalysis").name(">> Create Gimbal Sitch")
            .tooltip("Make a new Gimbal analysis sitch from the settings above, and load it.\n" +
                "A video and files that you dropped are carried over.\n" +
                "The new sitch is uploaded to the server, and the page then opens it.");

        // Variant: same base sitch, but with an EMPTY pipeline so nothing
        // auto-runs on load — user then clicks manual-build buttons.
        manager._enableGimbalManualBase = async () => {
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
        gimbalFolder.add(manager, "_enableGimbalManualBase").name(">> Create Gimbal Base (manual build)")
            .tooltip("Make the same Gimbal sitch as Create Gimbal Sitch, but with no analysis steps run.\n" +
                "You then run each step yourself from the Manual Build folder of the new sitch.\n" +
                "The new sitch is uploaded to the server, and the page then opens it. Dropped videos and files are not carried over.");
    } else {
        manager._updateGimbalConfig = () => {
            // preserve pipeline flags, just update config knobs
            const pipeline = Sit.gimbalSetup.pipeline;
            Sit.gimbalSetup = {...manager._gimbalConfig, ...(pipeline ? {pipeline} : {})};
            Sit.showGlare = gc.showGlare;
            manager.serialize("Custom", getDateTimeFilename()).then(() => { window.location.reload(); });
        };
        gimbalFolder.add(manager, "_updateGimbalConfig").name("Apply Parameter Changes")
            .tooltip("Save the settings above into this sitch, save the sitch to the server, and reload the page.");

        manager._setupManualBuildFolder(gimbalFolder);
    }
    gimbalFolder.close();
    // ── end Gimbal Preset ───────────────────────────────────
}
