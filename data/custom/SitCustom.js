// SitCustom.js is a sitch that lets the user drop in
// a track file and a video file, and then displays the track
// the initial location and time are extracted from the track file
// a track file can be any of the following:
// - a CSV file with columns for time, lat, lon, alt, heading
// - a KLV file with the same columns
// existing sitches that resemble this are:
// - SitFolsom.js (DJI drone track)
// - SitPorterville.js (DJI Drone track)
// - SitMISB.js (MISB track)
// - SitJellyfish (simple user spline track) (MAYBE)
// test

sitch = {
    name: "custom",
    menuName: "Custom (Drag and Drop)",
    isCustom: true,
    canMod: false, // this is a custom sitch, so does not use the "modding" system, instead exports all of this
    isRoot: true,
    tooltip: "Custom sitch - lets you add tracks and a video file, and load satellites.",

    useEllipsoid: true,
    centerOnLoadedTracks: true, // likely unique to SitCustom. When true, the camera will center on the loaded track(s) when they are loaded.

    // compatibility flags
    allowDashInFlightNumber: true, // if true, the flight number can have a dash in it


    initialDropZoneAnimation: true,

    startDistance: 1,
    startDistanceMin: 0.01,

    startTime: "2025-09-19T20:50:26.970Z",
    // The start time above is a placeholder, not a time that anyone chose. While the sitch
    // still has it, Match Skyline sets the time to noon at the camera (CNodeDateTime.isDefaultTime).
    placeholderStartTime: "2025-09-19T20:50:26.970Z",
    // default terrain covers some of the local area
    TerrainModel: {kind: "Terrain", lat: 34, lon: -118.3, zoom: 7, nTiles: 3, fullUI: true, dynamic: true},
    // terrainUI: {kind: "TerrainUI", terrain: "TerrainModel"},

    // default to 30 seconds. Loading a video will change this (also can set in the Time menu)
    frames: 900,
    bFrame: 899,
    fps: 30,

    ambientLight: 0.0,
    noCityLights: true, // no city lights by default, as this is a custom sitch

    // if we are loading a video, then we want to extract frames from it
    framesFromVideo: true,

    lat: 32, lon: -118,

    targetSize: 100,

    // extended far plane to include geostationary satellites
    // which ar 35,000 km away
    lookCamera: {
        fov: 5,  near: 1, far:  800000000},   // 80,000 km is the upper end of earth shadow slider
    mainCamera: {
        fov: 30, near: 1, far: 6000000000,
        startCameraPositionLLA: [28.732768, -117.711797, 242274.849513],
        startCameraTargetLLA: [28.740680, -117.712652, 241879.049676],
    },

    // Note "videoView" creates a node called "video" for legacy purposes
    videoView: {left: 0.5, top: 0, width: -1.7927, height: 0.5, autoClear: false, visible: false},
    mainView: {left: 0.0, top: 0, width: 0.5, height: 1, background: '#408080'},


    focus: {
        kind: "GUIValue",
        value: 0.00,
        start: 0.0,
        end: 5.0,
        step: 0.01,
        desc: "Defocus",
        gui: "effects",
        tip: "Blurs the look view image, like an out-of-focus lens. 0 = sharp.\nThe value is the blur step in pixels; the blur reaches about 4 times this far."
    },

    canvasResolution: {
        kind: "GUIValue",
        value: 1600,
        start: 10,
        end: 4608,
        step: 1,
        desc: "Resolution",
        gui: "effects",
        tip: "Look View long edge in pixels before performance scaling. Higher values resolve finer detail but can slow playback."
    },

    //canvasHeight: {kind: "Math", math: "$canvasResolution/1.7927"},

    canvasHeight: {
        kind: "Scale",
        in: "canvasResolution",
        scale: 0.57813
    },

    lookView: {
        colorPipelineVersion: 1,
        opticsBeforeSensor: true,
        atmosphere: {desktopDefault: true, haze: true, skyGradient: true, visibilityKm: 250, hdr: true},
//        left: 0.5, top: 0.5, width: -1.7927, height: 0.5,
        left: 0.5, top: 0, width: 0.5, height: 1,

        draggable: true,
        resizable: true, freeAspect: true,

        canvasWidth: "canvasResolution", canvasHeight: "canvasHeight",

        effects: {
            //Copy:{},


            // initial blurs are for focus
            hBlur: {
                inputs: {
                    h: "focus",
                }
            },
            vBlur: {
                inputs: {
                    v: "focus",
                }
            },
            // Noise comes AFTER focus, becuase it's on the sensor
            StaticNoise: {
                inputs: {
                    amount: {
                        kind: "GUIValue",
                        value: 0,
                        start: 0.0,
                        end: 1.0,
                        step: 0.01,
                        desc: "Noise Amount",
                        gui: "effects",
                        tip: "Strength of the random static added to the look view image. Each pixel gets brighter by a random amount, up to this value (0-1 scale). 0 = off."
                    },
                }
            },
            Greyscale: {id: "Custom_GreyScale", enabled: false},
            FLIRShader: {id: "Custom_FLIRShader", enabled: false},
            Invert: {id: "Custom_Invert", enabled: false},

            Custom_Levels: {
                kind: "Levels",
                inputs: {
                    inputBlack: {
                        kind: "GUIValue",
                        value: 0.00,
                        start: 0.0,
                        end: 1.0,
                        step: 0.01,
                        desc: "TV In Black",
                        gui: "effects",
                        tip: "Input level below which is black"
                    },
                    inputWhite: {
                        kind: "GUIValue",
                        value: 1.00,
                        start: 0.0,
                        end: 1.0,
                        step: 0.01,
                        desc: "TV In White",
                        gui: "effects",
                        tip: "Input level above which is white"
                    },
                    gamma: {
                        kind: "GUIValue",
                        value: 1.00,
                        start: 0.0,
                        end: 4.0,
                        step: 0.01,
                        desc: "TV Gamma",
                        gui: "effects",
                        tip: "Gamma applied to the mid-tones. 1 = no change; above 1 darkens them; below 1 brightens them."
                    },
                    outputBlack: {
                        kind: "GUIValue",
                        value: 0.00,
                        start: 0.0,
                        end: 1.0,
                        step: 0.01,
                        desc: "Tv Out Black",
                        gui: "effects",
                        tip: "Minimum output level"
                    },
                    outputWhite: {
                        kind: "GUIValue",
                        value: 1.00,
                        start: 0.0,
                        end: 1.0,
                        step: 0.01,
                        desc: "Tv Out White",
                        gui: "effects",
                        tip: "Maximum output level"
                    },

                },
                enabled: true,
            },


            // digitalZoom: {inputs:{
            //         magnifyFactor: {id: "digitalZoomGUI", kind:"Constant", value: 100},
            //     }},

            // these blurs are for the video conversion


            JPEGArtifacts: {
                filter: "Linear",
                inputs: {
                    size: 8,
                    amount: {
                        kind: "GUIValue",
                        value: 0.00,
                        start: 0.0,
                        end: 1.0,
                        step: 0.01,
                        desc: "JPEG Artifacts",
                        gui: "effects",
                        tip: "Amount of simulated JPEG compression artifacts"
                    },
                }
            },

            // 2x2 pixelation is for the video being later resized to 242 size from 484


            // final zoom to match the video zoom (scaling up pixels)
            // this has no "gui" as it is controlled by the Video Zoom node
            pixelZoom: {
                id: "pixelZoomNode",
                enabled: false,
                inputs: {
                    magnifyFactor: {
                        id: "pixelZoom",
                        kind: "GUIValue",
                        value: 100,
                        start: 10,
                        end: 2000,
                        step: 0.01,
                        desc: "Pixel Zoom %",
                        gui: "effects",
                        hidden: true,
                        tip: "How much the Pixel Zoom effect enlarges the look view pixels, in percent (100 = none). Set automatically from View > Video Zoom %.",
                    },
                }
            },
        },

        // NOTE: Don't use camera shake effect, as there's an issue with the useRecorded that
        // needs to be resolved first. (Switching from "To Target" to "Manual" causes the LOS to be incorrect)

        syncPixelZoomWithVideo: true,
    },

    dragDropHandler: true,
    useGlobe: true,
    useDayNightGlobe: true,
    globeScale: 1.0,        // it was defaulting to this before, but now it's explicit (in case the default changes)

    nightSky: {
        showOtherSatellites: true,
        showEquatorialGrid: false,
        showConstellations: false,
        useDayNight: true,
    },


    // target wind is the wind at the target location, which isn't always known
    targetWind: {
        from: 277,
        knots: 0,
        name: "Target",
        arrowColor: "cyan",
        originTrack: "targetTrackSwitch",
        gui: "wind",
        force: true,
    },

    // Camera Wind uses the primary camera track.
    localWind: {
        kind: "Wind",
        from: 285,
        knots: 70,
        name: "Camera",
        arrowColor: "cyan",
        lock: "targetWind",
        gui: "wind",
        originTrack: "cameraTrackSwitch",
        force: true,
    },

    // we can lock them so they are the same, defaults to not locked
    lockWind: {kind: "GUIFlag", value: false, desc: "Link Target Wind to Camera", gui: "wind"},


    ////////////////////////////////////////////////////////////////////////////////////////////////////////
    // CAMERA TRACKS AND DISPLAY

    // this is the fixed camera position that you can move around while holding C, or edit in the camera GUI
    // this is a track, so it can be used for the camera, or for a target, or for a traverse like any other track
    fixedCameraPosition: {
        kind: "PositionLLA",
        LLA: [31.980814, -118.428486, 10000],
        desc: "Cam",
        gui: "cameraLocation",
        tipName: "Camera",
        key: "C"
    },

    // Parameters for the JetTrack node, which is a simple flight simulator creating a jet track, as used in Gimbal, FLIR1, and GoFast

    // true airspeed in knots, note this is NOT ground speed
    // so the absolute ground speed will vary with the wind
    jetTAS: {
        // note, no units. This is a legacy value that is in knots
        kind: "GUIValue", value: 500, start: 0, end: 1000, step: 1, desc: "TAS", gui: "simpleFlightSim", // unitType: "speed",
        elastic: true, elasticMin: 5, elasticMax: 1000,
        tooltip: "True airspeed of the flight-sim jet, in knots. Sitrec adds Camera Wind (Physics > Wind), so the ground speed is different.\nThe Manual Bank and Horizon Extractor turn rates also use it.\nUsed when Camera > Location > Position is Flight Sim.",
    },

    // turnRate should really be derived from the bank angle, but we'll use it for now
    turnRate: {
        kind: "GUIValue", value: 0, start: -10, end: 10, step: 0.001,
        desc: "Turn Rate", gui: "simpleFlightSim",
        tooltip: "Turn rate of the flight-sim jet, in degrees per second. Positive turns right (clockwise seen from above). Negative turns left.\nUsed when Turn Rate Source is Manual Turn Rate.",
        quietLink: "totalTurn", linkMath: "duration = ($frames - 1) * $simSpeed / $fps; duration > 0 ? $turnRate * duration : 0"
    },

    totalTurn: {
        kind: "GUIValue", value: 0, start: -360, end: 360, step: 0.1,
        desc: "Total Turn", gui: "simpleFlightSim", tooltip: "Total heading change, in degrees, over the whole sitch at a constant Turn Rate.\nA change here sets Turn Rate to this value divided by the sitch duration.",
        link: "turnRate", linkMath: "duration = ($frames - 1) * $simSpeed / $fps; duration > 0 ? $totalTurn / duration : 0",
        inheritVisibility: "turnRate"
    },

    // legLength, transitionTime (racetrack pattern controls) and the
    // bank-roll flag are created and wired by CCustomManager.setupSimpleFlightSim()
    // in CustomSupport.js — keeping new utility/tool nodes out of SitCustom
    // per the project convention.










    // we want a clean way of linking two GUI values A and B
    // A is the primary value, which affects other nodes
    // B is the secondary value, which is a function of A
    // When A changes, B is updated, but there's no propagation
    // When B changes, A is updated, and the propagation (from A)


    jetHeadingManual: {kind: "GUIValue", value: 0, start: 0, end: 360, step: 0.1, desc: "Jet Heading", gui: "simpleFlightSim",
        tooltip: "Start heading of the flight-sim jet, in degrees true (0 = north, 90 = east).\nUsed when Heading Source is manual, and by custom until a heading file is loaded."},

    customHeadingSmooth: {
        kind: "GUIValue",
        desc: "Heading Smooth",
        value: 20,
        start: 0,
        end: 200,
        step: 1,
        tip: "Number of frames in the moving average applied to a loaded heading file (a CSV file with a Heading column). 0 = no smoothing.\nUsed when Simple Flight Sim > Heading Source is custom.",
        gui: "physics",
    },

    customHeadingController: {
        kind: "CustomHeading",
        fallback: "jetHeadingManual",
        headingSmooth: "customHeadingSmooth"
    },

    // jetHeading is the START heading, not the per-frame
    jetHeading: {
        kind: "Switch",
        inputs: {
            manual: "jetHeadingManual",
            custom: "customHeadingController",
        },
        desc: "Turn Rate Control",
        gui: "simpleFlightSim",
        // Shown as "Heading Source": CustomSupport.setupSimpleFlightSim() renames the label.
        tooltip: "Selects where the flight-sim heading comes from.\nmanual: start at Jet Heading, then turn at the rate from Turn Rate Source.\ncustom: follow the heading in a loaded CSV file with a Heading column, smoothed by Physics > Heading Smooth. Turn Rate is not used. Until a file is loaded, the jet flies straight at Jet Heading."
    },



    // Track of a jet with some simple physics. legLength + transitionTime
    // (racetrack pattern) are wired in by CCustomManager.setupSimpleFlightSim()
    // after the JetTrack is constructed.
    flightSimCameraPosition: {
        kind: "JetTrack",
        speed: "jetTAS",
        turnRate: "turnRate",
        wind: "localWind",
        heading: "jetHeading",
        origin: "fixedCameraPosition",
        useSitFrames: true,
    },

    // Track for satellites
    satelliteTrack: {
        kind: "SatelliteTrack",
        satellite: 25544, // NORAD 25544, ISS (International Space Station) default
        name: "Satellite to Track",
        trackName: "Satellite",
        force: true,
    },

    satelliteTrack2: {
        kind: "SatelliteTrack",
        satellite: 25544, // NORAD 25544, ISS (International Space Station) default
        name: "Satellite to Track 2",
        trackName: "Satellite 2",
        force: true,
    },



    // Switch between the posible camera tracks
    // as more tracks are added by the user, this switch will be updated
    cameraTrackSwitch: {kind: "Switch",
        inputs: {
            "fixedCamera": "fixedCameraPosition",
            "flightSimCamera": "flightSimCameraPosition",
      //      "satelliteTrack": "satelliteTrack",
        },
        // Display-only labels (stored choice keys are unchanged). "orbitCamera"
        // is added at runtime in CustomManagerSetup and labeled "Orbit" there.
        labels: {
            "fixedCamera": "Manual",
            "flightSimCamera": "Flight Sim",
        },
        desc: "Position",
        gui: "cameraLocation",
        // One string: this file is read by parseJavascriptObject, which cannot join strings with +.
        tooltip: "Choose what sets the look camera's position.\nManual: Cam [C] Lat, Lon and Alt below. Hold C over a 3D view to move it to the cursor.\nFlight Sim: the path from Physics > Simple Flight Sim.\nOrbit: a circle around Camera Tweaks > Orbit Target.\nA loaded track adds its own option.",
    },

    // Smoothed version of the camera track
    // just takes the ouput of the cameraTrackSwitch and smooths it

    cameraTrackSwitchSmooth: {
        kind: "SmoothedPositionTrack",
        method: "savgol",
        source: "cameraTrackSwitch",
        window: {kind: "GUIValue", value: 20, start:0, end:1000, step:1, desc:"Camera Smooth Window", gui:"cameraLocation"},
        // iterations: {kind: "GUIValue", value: 6, start:1, end:100, step:1, desc:"Target Smooth Iterations", gui:"traverse"}
    },


    // display the camera track
    cameraDisplayTrack: {
        kind: "DisplayTrack",
        track: "cameraTrackSwitchSmooth",
        color: "#FFFFFF",
        width: 1,
    },

    satelliteDisplayTrack: {
        kind: "DisplayTrack",
        track: "satelliteTrack",
        color: "#FFFFFF",
        width: 1,
        minWallStep: 20000,          // min distance in meters between wall segments
        trackDisplayStep: 300,      // number of frames between track points
    },

    satelliteDisplayTrack2: {
        kind: "DisplayTrack",
        track: "satelliteTrack2",
        color: "#FFFF00",
        width: 1,
        minWallStep: 20000,          // min distance in meters between wall segments
        trackDisplayStep: 300,      // number of frames between track points
        force: true,
    },

    ///////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // TARGET TRACKS AND DISPLAY
    // Similar to the camera tracks, but for the target


    // this is the fixed target position that you can move around while holding X, or edit in the target GUI
    fixedTargetPositionWind: {kind: "PositionLLA", LLA: [32.5,-118.428486,5000],
        desc: "Target", gui: "target", tipName: "Target", key:"X", wind: "targetWind"},

    fixedTargetPosition: {kind: "SpecificFrame", frame: 0, node: "fixedTargetPositionWind"},

    // Target switch, for switching between different target tracks
    // initially just the fixed target, but can be updated by the user (adding KML or MISB tracks)
    targetTrackSwitch: {
        kind: "Switch",
        inputs: {
            "fixedTarget": "fixedTargetPosition",
            "fixedTarget + Wind": "fixedTargetPositionWind",
        },
        desc: "Target Track",
        gui: "target",
        tooltip: "Selects the track that the target follows.\nfixedTarget: stays at the Target position (the Target [X] Lat/Lon/Alt values, or hold X with the pointer over a 3D view).\nfixedTarget + Wind: starts at the Target position and drifts with the target wind (Physics > Wind).\nTracks that you load are added to this list.\nThe camera's To Target heading and the Target Object traverse use it, after Traverse > Target Smooth Window.",
    },

    targetTrackSwitchSmooth: {
        kind: "SmoothedPositionTrack",
        //method: "moving",
        method: "moving",
        source: "targetTrackSwitch",
        window: {kind: "GUIValue", value: 20, start:0, end:1000, step:1, desc:"Target Smooth Window", gui:"traverse",
            tooltip:"Number of frames in the moving average that smooths the target track (Target > Target Track). 0 = no smoothing.\nThe camera's To Target heading and the Target Object traverse use the smoothed track.\nUse it only with noisy data, not with generated tracks." },
        // iterations: {kind: "GUIValue", value: 6, start:1, end:100, step:1, desc:"Target Smooth Iterations", gui:"traverse"}
    },

    swapTargetAndCameraTracks: {}, // NOT IMPLEMENTED

    // This isn't really used, but we need it for backwards compatibility
    // note, it's only used in the Custom sitch, and is hard linked in the code
    // to any instance of the CNodeControllerPTZUI
//    fovUI: {kind: "GUIValue", value: 30, start: 0.00001, end: 40, step: 0.001, elastic: true, elasticMin: 5, elasticMax: 170, desc: "vFOVx",gui:"camera", hidden: true},
    fovUI: {kind: "GUIValue", value: 30, start: 0.00000, end: 180, step: 0.001, desc: "vFOV",gui:"cameraFOV", hidden: true,
        tooltip: "Stored vertical field of view, in degrees, for the Manual Camera FOV source. Set it with VFOV (deg)."},

    fovSwitch: {
        kind: "FOVSwitch",
        inputs: {
            "userFOV": "fovUI",
        },
        // Display-only: show the manual "userFOV" option as "Manual" in the dropdown.
        // The stored choice value stays "userFOV" (no migration of saved choices).
        // Dropped per-track FOV sources add their own named options alongside it.
        labels: {
            "userFOV": "Manual",
        },
        desc: "Camera FOV",
        gui: "cameraFOV",
        tooltip: "Choose what sets the look camera's vertical field of view.\nManual: VFOV (deg) below.\nLoaded tracks with FOV data, and Fit Camera to Points, add their own options.\nThe optional FOV Editor adds an animated offset to this source.",
    },

    fovController: {
        kind: "fovController",
        object: "lookCamera",
        source: "fovSwitch",
    },

    // Note: the legacy single-option "Local Wind Source" Switch
    // (windSwitch) was replaced by the par-based dropdown built in
    // CustomManagerSetup. The replacement supports the same dynamic
    // option set as Target Wind Source, including per-MISB-track entries.


    // A controller for the camera position, TrackPosition just follows the track, updating the position and not
    // the orientation of the camera. It auto-attaches to lookCamera (SituationSetup's default controller path),
    // so it directly drives the camera position — no wrapping Switch is involved.
    trackPositionController: {kind: "TrackPosition", sourceTrack: "cameraTrackSwitchSmooth"},

    // we orient the camera to the track by default
    // either the PTZ controller or the trackToTrack controller will override this
    // execpt when PTZ is set to relative, then it's relative to whatever comes out of this
    orientCameraController: {kind: "ObjectTilt", track: "cameraTrackSwitchSmooth", gui:"cameraHeading"},

    // put pTZ after fov controller, so it will override it if both are enabled
    ptzAngles: {kind: "PTZUI", az: 0, el: 0, roll: 0, fov: 30, showGUI: true, gui: "cameraHeading"},

    // this order is not important, as ptzAngles and trackToTrackController cannot be
    // active at the same time
    trackToTrackController: {
        kind: "TrackToTrack",
        sourceTrack: "cameraTrackSwitchSmooth",
        targetTrack: "targetTrackSwitchSmooth",
        roll: "ptzAngles",
    },



    customAzSmooth: {
        kind: "GUIValue",
        desc: "Az Smooth",
        value: 20,
        start: 0,
        end: 200,
        step: 1,
        tip: "Number of frames in the moving average applied to the azimuth from a loaded file (a CSV file with an Az column). 0 = no smoothing.\nUsed when Camera > Heading > Camera Heading is Custom Az/El.",
        gui: "gimbalAnalysis",
    },

    customElSmooth: {
        kind: "GUIValue",
        desc: "El Smooth",
        value: 20,
        start: 0,
        end: 200,
        step: 1,
        tip: "Number of frames in the moving average applied to the elevation from a loaded file (a CSV file with an El column). 0 = no smoothing.\nUsed when Camera > Heading > Camera Heading is Custom Az/El.",
        gui: "gimbalAnalysis",
    },



    // az and el optionally from a file
    // fallback to the ptz angles controller if we don't have those files
    // (fallback is on a per-element basis, so you can have az from a file, and el from the ptz angles)
    customAzElController: {kind: "CustomAzEl",
        fallback: "ptzAngles",
        azSmooth: "customAzSmooth",
        elSmooth: "customElSmooth",},

    // The unified "Camera Heading" switch. It used to be two nested switches —
    // "Camera Heading" (To Target / Use Angles) wrapping an "Angles Source"
    // switch (Manual PTZ / Custom Az/El / per-track angles) — but every option
    // is just one of lookCamera's controllers, gated on/off by the switch, so
    // the two levels collapse into one flat list with no behaviour change.
    //
    //   "Manual"   = the old "Use Angles" + "Angles Source: Manual PTZ" (ptzAngles)
    //   "To Target"= the old "Camera Heading: To Target" (trackToTrackController)
    //
    // Other entries are added at runtime in CustomManagerSetup.setup():
    //   "Celestial Lock", "Horizon Flare Region", "Custom Az/El"
    // and per-track angle sources ("Angles_<shortName>") are added on drop via
    // dropTargets.angles (below) — same deferred-choice mechanism as before.
    // Old saves embedding the nested anglesSwitch are flattened on load by
    // migrateCameraHeadingReorg() in RegisterSitches.js.
    CameraLOSController: {kind: "Switch",
        inputs: {
            "Manual": "ptzAngles",
            "To Target": "trackToTrackController",
        },
        default: "Manual",
        desc: "Camera Heading",
        gui: "cameraHeading",
        tooltip: "Choose what sets the direction the look camera points.\nManual: Pan, Tilt and Roll below.\nTo Target: aim at Target > Target Track.\nCelestial Lock: follow the body or star named in Celestial Object.\nHorizon Flare Region: aim at the Sun's azimuth, 9° above the horizon.\nLoaded files with angle data add their own options.",
    },

    // Since we are controlling the camera with the LOS controller, we can extract the LOS
    // for other uses, such as a target track generated for LOS traversal
   // recordLos: {kind: "RecordLOS"},

    JetLOSCameraCenter: {kind: "LOSFromCamera", cameraNode: "lookCamera", useRecorded: false, exportable: true, force: true},
   // JetLOS: {kind: "LOSFromCamera", cameraNode: "lookCamera", useRecorded: true},


    // a tracking overlay allows the user to track an object in the video
    // using a simple spline editor
    // the tracking overlay will then modify the LOS LOSFromCamera node
    //
    trackingOverlay: {kind: "TrackingOverlay",
        overlayView: "video",
        cameraLOSNode: "JetLOSCameraCenter",
        fovNode: "fovSwitch",
        visible: "false",

    },


    // // // the actual LOS source can be the camera's centerline or the tracking overlay
    // // // (or maybe others later)
    // NOTE: "Camera + Point Track" is added dynamically by CustomSupport.setup() so it works
    // for saved sitches that predate the autoTrackLOS node.
    JetLOS: {kind: "Switch", inputs: {
            "Camera Center": "JetLOSCameraCenter",
            "Camera + Object Track": "trackingOverlay",
        },
        desc: "LOS Source",
        gui: "traverse",
        tooltip: "Selects the LOS (lines of sight) that the traverse methods use.\nCamera Center: the center line of the look camera.\nCamera + Object Track: the camera LOS, moved to follow the object you mark in Traverse > Manual Tracking. Offered when a video is loaded.\nCamera + Point Track: the camera LOS, moved to follow the object that Video > Point Track tracks.\nCamera + Ground Track: lines from the camera to the points placed in Traverse > Ground Track.",
    },


    // camera changes after this point will not be recorded for LOS generation


    LOSTraverseCloseToTarget: {
        kind: "LOSTraverseCloseToTarget",
        LOS: "JetLOSCameraCenter",
        target: "targetTrackSwitchSmooth",
    },


    // The "Track" traverse node uses the ground track
    LOSTraverseSelectTrack: {
        kind: "traverseNodes",
        // idExtra: "Track",
        los: "JetLOS",
        menu: {
            // NOTE removing one of these will currentl make it always be calculated,
            // as the Switch node can't set it invisible
            // TODO: maybe start it out invisible
            // ALSO, neither way will turn off traverse nodes that feed ohter traverse nodes
            // we have
            // LOSTraverseStraightConstantAir needed for gimbal
            "Target Object": "targetTrackSwitchSmooth",
            "Close to Target": "LOSTraverseCloseToTarget",
            "Constant Ground Speed - ": "LOSTraverseConstantSpeed",
            "Constant Air Speed": "LOSTraverseConstantAirSpeed",
            "Constant Altitude": "LOSTraverseConstantAltitude",
            "Starting Altitude": "LOSTraverseStartingAltitude",
            "Constant Distance": "LOSTraverseConstantDistance",
            "Straight Line": "LOSTraverseStraightLine",
            "Const Air AB": "LOSTraverseStraightConstantAir",
//            "Straight Line Fixed -": "LOSTraverseStraightLineFixed",
            "Windblown Object (on first LOS)": "LOSTraverseWind",

            // use the depth veloicty of the LOS to derive the 3D traverse from 3 points
            "Perspective": "LOSTraversePerspective"

            // the "Windblown Target" traverse has been replaced by the fixedTargetPositionWind track
            // with traverse set to "Target Object"
            //"Windblown Target": "LOSTraverseWindTarget",
        },
        default: "Target Object",
        exportable: true,
        gui:"traverse",
    },


    // traverseColor: {
    //     kind: "GUIColor",
    //     value: "#FF0000",
    //     desc: "Traverse",
    //     gui: "color"
    // },

    // Setup connects this to the final traverseSmoothedTrack once it exists,
    // including when restoring an older saved graph.
    traverseDisplayTrack: {
        kind: "DisplayTrack",
        track: "LOSTraverseSelectTrack",
        color: "#FFFF00",
        width: 1,
    },

  //  traverseGUI: {kind: "TrackGUI", track: "traverseDisplayTrack"},

    traverseSmoothedTrack: {
        kind: "SmoothedPositionTrack",
        source: "LOSTraverseSelectTrack",
        method: "moving",
        window: {
            kind: "GUIValue",
            value: 0,               // We don't actually want to smooth the traverse track if it's ging over the LOS
            start: 0,
            end: 1000,
            step: 1,
            desc: "Traverse Smooth Window",
            tooltip: "Number of frames in the moving average applied to the traverse positions used by its line, object, measurements, and export. 0 disables filtering. Exact analysis snapshots always bypass this filter.",
            gui: "traverse"
        },
    },


    // traverseSmoothedDisplayTrack: {
    //     kind: "DisplayTrack",
    //     track: "traverseSmoothedTrack",
    //     color: [0,1,0],
    //     width: 1,
    // },



    traverseObject: { kind: "3DObject",
        geometry: "box",
        layers: "TARGETRENDER",
        size: 1,
        radius: 10,

        width: 10,
        height: 10,
        depth: 10,

        material: "lambert",
        color: "#FFFF00",
        emissive: '#404040',
        widthSegments:20,
        heightSegments:20,
    },
    moveTargetAlongPath: {kind: "TrackPosition", object: "traverseObject", sourceTrack: "traverseSmoothedTrack"},
    orientTarget: {
        kind: "ObjectTilt", object: "traverseObject", track: "traverseSmoothedTrack", tiltType: "frontPointing"
    }, // bank

    cameraObject: {kind: "3DObject",
        geometry: "sphere",
        layers: "LOOKRENDER",
        size: 1,
        radius: 0.1,

        width: 10,
        height: 10,
        depth: 10,

        material: "lambert",
        color: "#FFFF00",
        emissive: '#404040',
        widthSegments:20,
        heightSegments:20,
    },

     moveCameraObjectAlongPath: {kind: "TrackPosition", object: "cameraObject", sourceTrack: "cameraTrackSwitchSmooth"},
     orientCameraObjectTarget: {
         kind: "ObjectTilt", object: "cameraObject", track: "cameraTrackSwitchSmooth",
         tiltType: "none", wind: "localWind"
     },

    // // // // Homing missile track (parameters are created internally by the node)
    // homingMissileTrack: {
    //     kind: "HomingMissileTrack",
    //     source: "cameraTrackSwitchSmooth",
    //     target: "traverseSmoothedTrack",
    //     force: true,
    // },
    //
    // // // // Missile object (sphere)
    // missileObject: {
    //     kind: "3DObject",
    //     geometry: "sphere",
    //     layers: "LOOKRENDER",
    //     size: 1,
    //     radius: 2,
    //     material: "lambert",
    //     color: "#FF0000",
    //     emissive: '#FF4040',
    //     widthSegments: 16,
    //     heightSegments: 16,
    //     force: true,
    // },
    //
    // moveMissileAlongPath: {kind: "TrackPosition", object: "missileObject", sourceTrack: "homingMissileTrack",
    //     force: true,
    //     enabled: false,
    // },
    // //
    // // Display the missile track
    // displayMissileTrack: {
    //     kind: "DisplayTrack",
    //     track: "homingMissileTrack",
    //     color: "#FF0000",
    //     width: 2,
    //     force: true,
    // },
    //
    // speedGraphForMissile: { kind: "speedGraph",
    //     visible: false,
    //     label: "Missile Speed",
    //     track: "homingMissileTrack",
    //     min:0, max:1000,
    //     left: 0.25, top:0, width: .15, height:-1,
    //     dynamicY: true,
    //     force: true,
    //     enabled: false,
    // },

    displayLOS: {kind: "DisplayLOS", LOS: "JetLOS", color: "red", width: 0.5, spacing : 30, maxLines: 500},


    // display an arrow in the direction of the movement of the camera, based on the last position
  //  displayGroundMovement: {kind: "DisplayGroundMovement"},

    focusTracks:{
        "Ground (no track)": "default",
        "Sensor (camera) track": "cameraTrackSwitchSmooth",
        "Traverse Path (UFO)": "LOSTraverseSelectTrack"
    },


    // for each type of files that is dropped (e.g. KLV, CSV, video)
    // specify what switch nodes will be updated with this new option
    // and what kind of data will be extracted from the file
    dropTargets: {
        "track": ["cameraTrackSwitch-1", "targetTrackSwitch-2", "zoomToTrack"],
//        "track": ["cameraTrackSwitch", "targetTrackSwitch"],
        "fov": ["fovSwitch"],
        "wind": ["windSwitch"],
        // Per-track angle sources now drop straight onto the unified Camera
        // Heading switch (formerly the nested "Angles Source" / anglesSwitch).
        "angles": ["CameraLOSController"],
    },


// Standard useful things, eventually have them more configurable

    // autoClear/autoFill are left to CNodeVideoView's overlay defaults (clear, do not fill).
    // The explicit `autoClear: false` that used to be here was harmless only while the overlay
    // also filled itself black every frame; with the fill gone it would leave the previous,
    // larger frame smeared around a zoomed-out video.
    mirrorVideo: { transparency: 0.0},

    frustumColor: {
        kind: "GUIColor",
        value: "#00FFFF",
        desc: "Frustum",
        gui: "contents",
        tip: "Color of the look camera's view frustum (the lines that show what the camera sees) in the main view."
    },

    DisplayCameraFrustum: {radius: 500000, lineWeight: 1.0, color: "frustumColor"},

    // The camera altitude, traverse altitude and camera-to-traverse distance measurements are
    // made by CMeasurementManager (Show > Measurements), not defined here. Old saves that still
    // carry them as node definitions are converted by migrateLegacyMeasurements.



    // shakeLookCamera: {kind: "CameraShake", object: "lookCamera",
    //     frequency: {kind: "GUIValue", value: 0.0, start: 0.0, end: 1, step: 0.001, desc: "Shake Freq", gui:"effects"},
    //     decay: {kind: "GUIValue",     value: 0.708, start: 0.0, end: 1, step: 0.001, desc: "Shake Decay", gui:"effects"},
    //     multiply: {kind: "GUIValue",  value: 10, start: 1, end: 100, step: 1, desc: "Shake Multiply", gui:"effects"},
    //     xScale: {kind: "GUIValue",    value: 0.35, start: 0.0, end: 10, step: 0.01, desc: "Shake X Scale", gui:"effects"},
    //     yScale: {kind: "GUIValue",    value: 0.652, start: 0.0, end: 10, step: 0.01, desc: "Shake Y Scale", gui:"effects"},
    //     spring: {kind: "GUIValue",    value: 0.719, start: 0.0, end: 1, step: 0.001, desc: "Shake Spring", gui:"effects"},
    // },


    targetDistanceGraph: {
        visible: false,
        targetTrack: "LOSTraverseSelectTrack",
        cameraTrack: "cameraTrackSwitchSmooth",
        left: 0.0, top: 0.0, width: .25, height: .25,
        maxY: 30,
    },


    altitudeGraphForTarget: { kind: "altitudeGraph",
        visible: false,
        track: "traverseSmoothedTrack",
        min: 0, max: 60000,
        left:0.40, top:0, width:.15, height:-1, xStep: 500, yStep:5000,
        dynamicY: true,
    },

    speedGraphForTarget: { kind: "speedGraph",
        visible: false,
        label: "Traverse Speed",
        track: "traverseSmoothedTrack",
        min:0, max:1000,
        left: 0.25, top:0, width: .15, height:-1,
        dynamicY: true,
        invariants: ["label"],  // override older value of label from old saves.
    },

    azFromLOS: {kind: "AzFromLOS", LOS: "JetLOSCameraCenter", useRecorded: false, checkDisplayOutputs: true},

    azValueGraph: { kind: "valueGraph",
        visible: false,
        label: "Camera Az",
        source: "azFromLOS",
        title: "Camera Azimuth",
        min:0, max:360,
        yStep: 10,
        left: 0.25, top:0, width: .15, height:-1,
    },

    elFromLOS: {kind: "ElFromLOS", LOS: "JetLOSCameraCenter", useRecorded: false, checkDisplayOutputs: true},

    elValueGraph: { kind: "valueGraph",
        visible: false,
        label: "Camera El",
        source: "elFromLOS",
        title: "Camera Elevation",
        min:-90, max:90,
        yStep: 10,
        left: 0.25, top:.20, width: .15, height:-1,
    },

    speedGraphForCamera: { kind: "speedGraph",
        visible: false,
        label: "Camera Speed",
        track: "cameraTrackSwitchSmooth",
        min:0, max:1000,
        left: 0.25, top:0, width: .15, height:-1,
        dynamicY: true,
        // need to specify wind here


        wind: "localWind",
        force: true

    },

    include_Compasses: true,

    // note differnt way of doing an overlay, for more flexibility
    MQ9UI: {kind: "MQ9UI", camera: "lookCamera", relativeTo: "lookView",
      //  left: 0.0, top: 0.0, width: 1, height: 1,
        visible: false, passThrough: true},

    // labelView defaults to adding an overlay to lookView, and adds the time and date
    // this is patched in SituationSetuo.js in the "labelView" case
    labelView: {dateTimeY:93},

    // a marker for checking the map is rendered in the right position. This is the
    // intersection of beach and the MDR marina. Which, coincidentally, is where I got married.
    // mark1: {kind:"LineMarker", lat:  33.963052, lon: -118.457019, height: 10000, color: "#FF00FF" }

    sprites: {kind: "FlowOrbs", nSprites:1000, wind: "targetWind",
        colorMethod: "Hue From Altitude",
        hueAltitudeMax: 1400,
        camera: "lookCamera", visible: false},


    // AI chatbot view
    chatView: {kind: "ViewChat", left: 0.25, top: 0.10, width: 0.25, height: 0.85, background:"#000000",
        draggable: true, resizable: true, freeAspect: true, visible: false, force: true},


    debugView: {kind: "ViewDebug", left: 0.05, top: 0.10, width: 0.50, height: 0.80, background:"#000000",
        draggable: true, resizable: true, freeAspect: true, visible:false},

    backgroundFlow: {kind: "BackgroundFlowIndicator", visible:false, color:"#FFFFFF", force:true},






//     verticalSpeedEditor: {
//         kind: "CurveEditor",
// //        left:0, top:0.5, width:-1,height:0.5,
//         left: 0.0, top: 0.4, width: -1, height: 0.5,
//         draggable: true, resizable: true, shiftDrag: true, freeAspect: true,
//         editorConfig: {
//             minX: 0, maxX: "Sit.frames", minY: -1000, maxY: 1000,
//             xLabel: "Frame", xStep: 1, yLabel: "Target Fall Speed", yStep: 0.02,
// //            points: [0, -0.155, 181.334, -0.132, 433.866, -0.091, 354.555, -0.102, 718.438, -0.055, 632.133, -0.069, 1030, -0.013, 897.667, -0.023],
//             points: [0, 0, 100,0, 500, 0, 450,0 ],
//         },
//         frames: "Sit.frames",
//         visible: true,
//         force: true,
//     },
//
//
//     verticalSpeedController: {
//         kind: "VerticalSpeed",
//         verticalSpeed: "verticalSpeedEditor",
// //        object: "fixedTargetPosition",
//         object: "lookCamera",
//         visible: true,
//         force: true,
//     },


}
