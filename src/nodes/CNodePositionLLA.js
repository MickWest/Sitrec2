import {allowAnimation} from "../timeline/AnimationControls";
import {selectedCameraIndex} from "../CameraContext";
// A node that returns an ECEF vector position based on LLA input
// Can be defined by a lat, lon, and alt
// or a LLA array of three values
// Note that the altitude is in meters in the LLA array
// and in feet in the GUI
//
// Now with optional wind to adjust the position over time
import {ECEFToLLAVD_radii, LLAToECEF} from "../LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {CNode} from "./CNode";
import {CNodeTrack} from "./CNodeTrack";
import {V3} from "../threeUtils";
import {CNodeGUIValue} from "./CNodeGUIValue";
import {altShortcutHeld, isKeyCodeHeld, isKeyHeld} from "../KeyBoardHandler";
import {isAltShortcut} from "../AltShortcuts";
import {adjustHeightAboveGround, elevationAtLL, getTilesPointBelow} from "../threeExt";
import {getLocalUpVector} from "../SphericalMath";
import {isLiveSource} from "../TileGround";
import {assert} from "../assert";
import {getCursorPositionFromTopView} from "../mouseMoveView";
import {disableFreeLookForCameraPosition} from "../FreeLookGuard";
import {EventManager} from "../CEventManager";
import {guiMenus, markSitchDirty, NodeMan, setSitchEstablished, Sit, UndoManager, Units} from "../Globals";
import {getApproximateLocationFromIP} from "../GeoLocation";
import {customAltitudeFunction, customLocationFunction} from "../runtimeConfig";
import {showError} from "../showError";
import {f2m} from "../utils";
import {attachLatLonInputs, moveTerrainTo, resolveLocationString} from "../CoordinateInput";
import {t} from "../i18n";
import {withInitialCameraPlacement} from "../InitialCameraPosition";

export class CNodePositionLLA extends CNodeTrack {
    constructor(v) {
        v.frames = v.frames ?? Sit.frames;
        super(v);

        this.input("wind", true)
        this.useSitFrames = true; // use sit frames for the LLA

        this.agl = (v.agl !== undefined) ? v.agl : false; // above ground level, default to false
        this.addSimpleSerial("agl");

        // `gui` is the key of a menu in guiMenus, or a folder (an object's own Location folder).
        this.tipName = v.tipName || (typeof v.gui === "string" ? v.gui : null) || "Position";

        if (v.LLA !== undefined) {
            // copy the array in v.LLA to this._LLA
            this._LLA = v.LLA.slice()
            // The position the sitch defines, before any edit or restore (isAtDefinedLLA).
            this.definedLLA = v.LLA.slice()
            // if there's a gui specified, the add GUI inputs
            if (v.gui) {
                // Keep the stored ids independent of the picker labels. Numbered
                // cameras and objects supply a unique prefix for their controls.
                const shortcut = v.key ? " [" + v.key + "]" : "";
                const id = v.guiIDPrefix ?? ((v.desc ?? "Camera") + shortcut);
                const camera = v.gui === "cameraLocation" || v.gui === "footballCamLoc";
                const name = (camera ? t("positionLLA.manualCamera") : (v.desc ?? "Cam")) + shortcut;
               this.guiLat = new CNodeGUIValue({
                   id: id + " Lat",
                   desc: (name + " Lat").trim(),
                   tooltip: this.tipName + " latitude in degrees. Paste a full 'lat, lon' (any format, or ECEF x,y,z in meters) to set both.",
                   value: this._LLA[0],
                   start: -90, end: 90, step: 0.01,
                   stepExplicit: false, // prevent snapping
                   noSlider: true,
                   onChange: (v) => {
                       this._LLA[0] = parseFloat(v);
                       EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id})
                       this.recalculateCascade()
                   }
               }, v.gui)

               this.guiLon = new CNodeGUIValue({
                   id: id + " Lon",
                   desc: (name + " Lon").trim(),
                   tooltip: this.tipName + " longitude in degrees. Paste a full 'lat, lon' here to set both.",
                   value: this._LLA[1],
                   start: -180, end: 180, step: 0.01,
                   stepExplicit: false, // prevent snapping
                   noSlider: true,
                   onChange: (v) => {
                       this._LLA[1] = v;
                       this.recalculateCascade()
                       EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id})
                   }
                }, v.gui)

               // Both boxes accept any coordinate format (decimal, D M, D M S,
               // hemisphere letters, degree symbols, MGRS, ECEF x,y,z); a
               // complete pair dropped into either one fills in both.
               attachLatLonInputs(this.guiLat.guiEntry, this.guiLon.guiEntry, (lat, lon, alt) => {
                   // Only the formats that carry an altitude (ECEF) set this;
                   // a plain lat/lon leaves the altitude box alone.
                   if (alt === undefined) return;
                   this._LLA[2] = alt;
                   this.guiAlt.setValueWithUnits(alt, "metric", "small", true);
                   this.recalculateCascade();
                   EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id});
               })

               // The elastic range here will be increased to the default sitch altitude
                // (currently 1000 feet?)
                // but the eleasticShrink will be set to true, so it will shrink to the final range
               this.guiAlt = new CNodeGUIValue({
                   id: id + " Alt (ft)",  // including the (ft) for historical reasons, so we have the same id as older saves
                   desc: (name + " Alt").trim(),
                   tooltip: this.tipName + " altitude: above mean sea level, or above the ground when Above Ground Level is on.",
                   value: 0, // don't set the altitude, as we want to set it with units
                   unitType: "small",
                   start: 0, end: 1000, step: 1,
               //    stepExplicit: false, // prevent snapping

                   elastic: true,
                   elasticMin: 1,
                   elasticMax: 100000000,
                   elasticShrink: true,

                   onChange: (v) => {
                       this._LLA[2] = v;
                       this.recalculateCascade()
                       EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id})

                     //  this.updateAltituide();

                   }
                }, v.gui)
                for (const axis of [this.guiLat, this.guiLon, this.guiAlt]) allowAnimation(axis.guiEntry);
                this.guiAlt.setValueWithUnits(this._LLA[2], "metric", "small")

                const gui = typeof v.gui === "string" ? guiMenus[v.gui] : v.gui;

                this.aglController = gui.add(this, "agl").name(t("positionLLA.aboveGroundLevel.label")).tooltip(t("positionLLA.aboveGroundLevel.tooltip")).onChange((v) => {
                    this.keepPositionOnAGLToggle(v);
                    this.recalculateCascade()
                    markSitchDirty();
                }).listen();

                // Allow Small Altitudes (added 2026-11-03), off by default. The Alt
                // slider is elastic: a drag past its left end halves its range. Off,
                // the range stops at 100 ft, in steps of 1 ft. On, it goes down to
                // 1 ft, in steps of 1/500 of the range (0.002 ft at the bottom), as
                // every Alt slider did before. A value typed in is never rounded.
                // A property, so a sitch restore (simpleDeserialize) applies it too.
                this._allowSmallAltitudes = v.allowSmallAltitudes ?? false;
                Object.defineProperty(this, "allowSmallAltitudes", {
                    configurable: true,
                    enumerable: true,
                    get: () => this._allowSmallAltitudes,
                    set: (value) => {
                        this._allowSmallAltitudes = !!value;
                        this._applyAltitudeRange();
                    },
                });
                this.addSimpleSerial("allowSmallAltitudes");
                this._applyAltitudeRange();
                this.smallAltitudesController = gui.add(this, "allowSmallAltitudes")
                    .name(t("positionLLA.allowSmallAltitudes.label"))
                    .tooltip(t("positionLLA.allowSmallAltitudes.tooltip"))
                    .onChange(() => markSitchDirty())
                    .listen();



                this.lookupString = "";

                // Optional location tools (Lookup / Geolocate / Go To). On by
                // default — the Camera/Target location menus want them — but
                // simple embedded positions (e.g. the football broadcast
                // camera) pass locationTools:false for a compact folder.
                const locationTools = v.locationTools ?? true;

                if (locationTools && customLocationFunction !== undefined) {
                    this.lookupController = gui.add(this, "lookupString").name(t("positionLLA.lookup.label")).tooltip(t("positionLLA.lookup.tooltip")).onFinishChange(async () => {
                        if (this.lookupString.length > 0) {
                            try {
                                // Coordinates in any supported format resolve here,
                                // without a geocoder round trip; only a genuine place
                                // name is looked up.
                                const location = await resolveLocationString(this.lookupString);
                                if (!location) {
                                    showError("No results found for " + this.lookupString);
                                    return;
                                }
                                const {lat, lon, alt} = location;

                                this.guiLat.value = lat;
                                this.guiLon.value = lon;
                                this._LLA[0] = lat;
                                this._LLA[1] = lon;
                                this._LLA[2] = alt ?? 0;
                                this.guiAlt.setValueWithUnits(this._LLA[2], "metric", "small", true);
                                this.recalculateCascade();
                                EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id});

                                // Only look up the ground when the text didn't say
                                // how high: an ECEF or "lat, lon, alt" entry is a
                                // point in the air, and dropping it to the terrain
                                // would throw away what the user pasted.
                                if (alt === undefined) {
                                    const altitude = await customAltitudeFunction(lat, lon);
                                    if (altitude > 0) {
                                        this._LLA[2] = altitude;
                                        this.guiAlt.setValueWithUnits(this._LLA[2], "metric", "small", true);
                                        this.recalculateCascade();
                                    }
                                }

                                this.goTo();
                                markSitchDirty();
                                EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id});

                                moveTerrainTo(this._LLA[0], this._LLA[1]);
                            } catch (error) {
                                showError("Error during lookup: " + error.message, error);
                            }
                        }
                    });
                }

                if (locationTools) {
                    // geolocate from browser
                    this.geolocateController = gui.add(this, "geolocate").name(t("positionLLA.geolocate.label")).tooltip(t("positionLLA.geolocate.tooltip"))

                    // Add a "Go To" button to the GUI (stays enabled regardless of source —
                    // it's a viewport-navigation action, not a manual-value editor)
                    this.goToController = gui.add(this, "goTo").name(t("positionLLA.goTo.label")).tooltip(t("positionLLA.goTo.tooltip"))
                }




            }

            this.key = v.key;
            this.posKeyWasHeld = false;
            this.undoLLA = null;

        } else {
            // more customizable, so you can add your own sources or controls
            this.input("lat")
            this.input("lon")
            this.input("alt")
        }

        EventManager.addEventListener("elevationChanged", () => {
            if (this.agl) {
                this.onElevationChanged();
            }
        })

        this.recalculate()

        this.exportable = v.exportable ?? false;
        if (this.exportable) {
            NodeMan.addExportButton(this, "exportTrackCSV")
            NodeMan.addExportButton(this, "exportTrackKML")
            NodeMan.addExportButton(this, "exportMISBCompliantCSV")
        }
    }

    getAltitude() {
        return this._LLA[2];
    }

    // True while nobody has moved the position from the one the sitch defines: a placeholder
    // such as the default target of a custom sitch.
    isAtDefinedLLA() {
        const lla = this._LLA, defined = this.definedLLA;
        return !!(lla && defined)
            && Math.abs(lla[0] - defined[0]) < 1e-9
            && Math.abs(lla[1] - defined[1]) < 1e-9
            && Math.abs(lla[2] - defined[2]) < 1e-3;
    }

    // Restore the position and its controls without treating it as a user edit
    // (which selects Manual even if a track or orbit currently owns the camera).
    setLLAQuietly(lat, lon, alt) {
        this._LLA = [lat, lon, alt];
        if (this.guiLat) {
            this.guiLat.value = lat;
            this.guiLon.value = lon;
            this.guiAlt.setValueWithUnits(alt, "metric", "small", true);
        }
        this.recalculateCascade();
    }

    setLLA(lat, lon, alt) {
        this.setLLAQuietly(lat, lon, alt);
        markSitchDirty();
        EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id})

    }

    /**
     * Mirror an ECEF position into these Lat/Lon/Alt fields as a DERIVED value rather
     * than a user edit.
     *
     * setLLA announces itself with PositionLLA.onChange, and CCustomManager listens for
     * that on fixedCameraPosition to pull the camera's Location source back to "Manual".
     * That is right for a hand edit and exactly wrong for a mirror: the caller here is
     * copying whatever source is CURRENTLY driving the camera, so announcing it would
     * yank the Location off that source the instant the source claimed it.
     *
     * The altitude is stored absolutely (MSL). AGL is a different KIND of answer — "N
     * metres above the ground", which moves as finer terrain streams in — so storing a
     * measured height there would not preserve the position at all. AGL is switched off,
     * visibly: its checkbox is listened.
     *
     * @returns {boolean} true if anything actually changed (sub-mm moves are float noise)
     */
    mirrorECEF(pos) {
        if (this._LLA === undefined) return false;
        const lla = ECEFToLLAVD_radii(pos);
        // ECEFToLLAVD_radii returns ellipsoid height (HAE); _LLA[2] is MSL (h = H + N).
        const altMSL = lla.z - meanSeaLevelOffset(lla.x, lla.y);

        if (!this.agl
            && Math.abs(lla.x - this._LLA[0]) < 1e-9
            && Math.abs(lla.y - this._LLA[1]) < 1e-9
            && Math.abs(altMSL - this._LLA[2]) < 1e-3) {
            return false;
        }

        if (this.agl) {
            this.agl = false;
            this.aglController?.updateDisplay?.();
        }

        this.setLLAQuietly(lla.x, lla.y, altMSL);
        return true;
    }

    /**
     * The "Above Ground Level" checkbox changes what the Altitude number MEANS (height
     * above the ground, or above sea level). Left alone, the same number put the camera
     * somewhere else — by the whole ground height, often underground under 3D tiles,
     * which made it hard to place a camera on a building. So the toggle keeps the
     * position and rewrites the number in the new reference instead.
     *
     * `agl` is the NEW state; this.ecef is still the position from the old one. The
     * result does not depend on the old state, so a redundant set (setMenuValue can
     * send one) leaves the number as it is.
     *
     * Only the checkbox calls this. Loading a saved sitch sets `agl` directly
     * (simpleDeserialize), so a saved altitude and AGL flag load unchanged.
     */
    // The floor of the elastic Alt slider (Allow Small Altitudes): off, a range
    // of 100 ft at the least, in steps of 1 ft; on, 1 ft, with no smallest step.
    // In the slider's own unit (Units: feet, or metres for Metric).
    _applyAltitudeRange() {
        const entry = this.guiAlt?.guiEntry;
        if (!entry || typeof entry.elasticFloor !== "function") return;
        const feetToUnit = 0.3048 / (Units?.small?.toM ?? 0.3048);
        if (this._allowSmallAltitudes) entry.elasticFloor(1 * feetToUnit, 0);
        else entry.elasticFloor(100 * feetToUnit, 1 * feetToUnit);
    }

    keepPositionOnAGLToggle(agl) {
        const lla = ECEFToLLAVD_radii(this.ecef);   // HAE
        let alt;
        if (agl) {
            // The same ground recalculate() will measure from: the 3D-tile surface if
            // one is accepted, else the elevation map.
            const terrainNode = NodeMan.get("TerrainModel", false);
            if (!terrainNode) return;
            const queryPos = LLAToECEF(this._LLA[0], this._LLA[1], 100000);
            const ground = this._aglGroundPoint(terrainNode, queryPos, 0, 0);
            // tileZ -1: no elevation tile is loaded here yet, so the terrain only
            // answered sea level. The ground is not known; keep the old behaviour.
            if (!(this.elevationCache?.[0]?.tileZ >= 0)) return;
            // Same lat/lon, so the HAE difference is the MSL difference.
            alt = lla.z - ECEFToLLAVD_radii(ground).z;
        } else {
            alt = lla.z - meanSeaLevelOffset(lla.x, lla.y);
        }
        this._LLA[2] = alt;
        this.guiAlt.setValueWithUnits(alt, "metric", "small", true);
    }

//     updateAltituide() {
//         const altitude = altitudeAtLL(this._LLA[0], this._LLA[1]);
//
//         // so we need to atually calculate the AGL, based on the terrain
//         // also need to adjust it when terrain elevations
//
// //        this.guiAGL.setValueWithUnits(altitude, "metric", "small")
//
//     }

    goTo() {
        NodeMan.get("mainCamera").goToPoint(this.ecef,100000,100);
    }


    // alt is metres above ground level, or above sea level when agl is false
    gotoLLA(lat, lon, alt=2, agl=true) {

        this._LLA = [lat, lon, alt];
        this.guiLat.value = lat
        this.guiLon.value = lon
        this.guiAlt.setValueWithUnits(alt, "metric", "small", true);

        this.agl = agl;

        this.recalculateCascade();
        markSitchDirty();
        NodeMan.get("mainCamera").goToPoint(this.ecef,2300000,100000);

        moveTerrainTo(this._LLA[0], this._LLA[1]);

        EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id})
    }


    geolocate() {
        getApproximateLocationFromIP().then( (result) => {

            if(!result) {
                showError("Geolocation failed or was cancelled.");
                return;
            }

            withInitialCameraPlacement(this, () => this.gotoLLA(result.lat, result.lon, 3));




        })
    }


    updateGroundLevel() {
        // given the current lat/lon, find this.groundLevel
        if (this._LLA !== undefined) {
            this.groundLevel = elevationAtLL(this._LLA[0], this._LLA[1], true); // in meters
        }
    }

    onElevationChanged() {
        const terrainNode = NodeMan.get("TerrainModel", false);
        if (terrainNode) {
            const aglHeight = this.guiAlt ? this.guiAlt.getValue() : this._LLA[2];
            if (this.refreshElevationCache(terrainNode, aglHeight)) {
                this.recalculateCascade();
            }
        } else {
            this.recalculateCascade();
        }
    }

    // An AGL camera is first positioned at sitch-load, before the 3D building tiles
    // have streamed in, so it initially sits on the smooth elevation map. The tiles
    // then stream coarse→fine; we re-anchor onto the tile surface whenever the tile
    // ground directly below changes by more than a few cm, CONVERGING onto the final
    // settled tile rather than latching onto the first (possibly coarse) one — a
    // one-shot refine made the witness flaky (it locked onto whatever LOD happened to
    // be loaded first). The fully-settled tile geometry is deterministic, so once the
    // tiles stop refining the height stops changing and this stops firing. Per-node
    // recalc only — never the global elevationChanged broadcast (which re-runs every
    // AGL track/label/MISB node and, fired on the hundreds of mid-stream tile events,
    // would starve the tile loader).
    _refineAGLToTiles() {
        if (!this.agl || this.ecef === undefined || !NodeMan.exists("buildings3DTiles")) return;
        const tg = getTilesPointBelow(this.ecef);
        if (tg === null) return;
        const h = tg.dot(getLocalUpVector(this.ecef));
        if (this._lastTileGroundH === undefined || Math.abs(h - this._lastTileGroundH) > 0.05) {
            this._lastTileGroundH = h;
            this.recalculateCascade();
        }
    }

    // With 3D tiles on, an AGL position stands on the tile surface. Ask the tiles for
    // full detail in the column under this position, so that the surface is the most
    // detailed one, loads first, and does not change with the zoom of a view.
    //
    // Who asks: a position with a placement key (the Camera and Target positions),
    // and only while something that is shown reads it. Each request costs a column of
    // tiles in each view's renderer. A sitch can hold many placed objects, and the
    // Manual camera position is still there when the camera follows a loaded track;
    // neither must load tiles for a height that nobody sees. Another AGL position
    // stands on the most detailed tile that a view shows.
    //
    // The 3D tiles node is made again when the tile source changes, so this runs on
    // each frame; the call costs nothing when the point did not move.
    _syncGroundAnchor() {
        if (!NodeMan.exists("buildings3DTiles")) return;
        const tiles = NodeMan.get("buildings3DTiles");
        if (this.agl && this.key && this._groundAnchorPoint && isLiveSource(this)) {
            tiles.setGroundAnchor(this.id, this._groundAnchorPoint);
        } else {
            tiles.clearGroundAnchor(this.id);
        }
    }

    dispose() {
        if (NodeMan.exists("buildings3DTiles")) NodeMan.get("buildings3DTiles").clearGroundAnchor(this.id);
        super.dispose();
    }

    update() {
        this._syncGroundAnchor();
        this._refineAGLToTiles();
        if (this.key) {
            // C and X are Alt shortcuts (AltShortcuts.js). Read the physical key: on a Mac,
            // Option+C gives "ç", so isKeyHeld('c') would never see it.
            const code = "Key" + this.key.toUpperCase();
            const selected = !this.cameraIndex || this.cameraIndex === selectedCameraIndex();
            const posHeld = selected && (isAltShortcut(code)
                ? isKeyCodeHeld(code) && altShortcutHeld()
                : isKeyHeld(this.key.toLowerCase()));
            if (posHeld) {
                const cursorPos = getCursorPositionFromTopView();
                if (cursorPos) {
                    // Once per PRESS, on the first frame that actually moves something — which
                    // is not the same as the first frame the key is down. Holding the key with
                    // the pointer somewhere that has no cursor to read (a menu, a 2D view, a
                    // graph) does nothing at all, and the move begins when the pointer arrives
                    // over a 3D view several frames later. `undoLLA` is exactly "a move is in
                    // progress"; posKeyWasHeld is only "the key was down last frame", and gating
                    // on that let a move that began that way skip both of these.
                    if (!this.undoLLA) {
                        // A hand on the position key is a manual camera move, so the look camera
                        // comes off Free Look first — while that is on the pose is suspended and
                        // the key would silently do nothing. Ahead of the undo snapshot on
                        // purpose: switching it off publishes where the camera was flown to, and
                        // THAT is the place undoing this move should come back to.
                        disableFreeLookForCameraPosition(this);
                        this.undoLLA = this._LLA.slice();
                    }
                    setSitchEstablished(true);
                    this.setFromECEF(cursorPos, true);
                }
            }
            // The release edge, which is where a whole press becomes one undo step. The snapshot
            // is dropped whether or not it got that far, so a press that never found a cursor —
            // or one made with no UndoManager — cannot leave a stale one to be picked up by the
            // next press and reported as its starting point.
            if (!posHeld && this.posKeyWasHeld) {
                if (this.undoLLA && UndoManager) {
                    const oldLLA = this.undoLLA.slice();
                    const newLLA = this._LLA.slice();
                    const id = this.id;
                    UndoManager.recordState("Move position " + id, oldLLA, newLLA,
                        lla => NodeMan.get(id).setLLA(...lla));
                }
                this.undoLLA = null;
            }
            this.posKeyWasHeld = posHeld;
        }
        this.positionReadout?.update();
    }

    setFromECEF(cursorPos, changeAlt=false) {

        // convert to LLA
        const LLA = ECEFToLLAVD_radii(cursorPos);

        // we set the values in the UI nodes
        this.guiLat.value = LLA.x
        this.guiLon.value = LLA.y
        this._LLA[0] = LLA.x
        this._LLA[1] = LLA.y
        markSitchDirty();

        if (changeAlt) {

            if (this.agl) {
                // AGL, so leave altitude alone, or
                // (if shift held) set it to ground level
                if (isKeyHeld('Shift')) {
                    const groundAlt = f2m(7);  // 7 feet
                    this._LLA[2] = groundAlt;
                    this.guiAlt.setValueWithUnits(groundAlt, "metric", "small", true);
                }

            } else {
                // altitude is absolute, so we either leave it alone, or
                // (if shift held) set it to eye level above ground
                if (isKeyHeld('Shift')) {
                    const eyeLevel = f2m(7); // ~2.13m
                    // Get the point at eye level above local ground.
                    // ECEFToLLAVD_radii returns ellipsoid height (HAE), but _LLA[2] stores MSL.
                    //
                    // useVisibleGround because cursorPos came from the user pointing at a
                    // pixel: under Google 3D tiles the elevation map is not the surface they
                    // clicked, so measuring eye level from it put the position ~12 m out.
                    // raycast stays on as the fallback for when no tile ground is acceptable.
                    const groundPoint = adjustHeightAboveGround(cursorPos, eyeLevel,
                        {useVisibleGround: true, raycast: true});
                    const groundPointLLA = ECEFToLLAVD_radii(groundPoint);
                    const geoidOffset = meanSeaLevelOffset(groundPointLLA.x, groundPointLLA.y);
                    const groundAltMSL = groundPointLLA.z - geoidOffset;
                    this._LLA[2] = groundAltMSL;
                    this.guiAlt.setValueWithUnits(groundAltMSL, "metric", "small", true);
                }
            }

        }




        this.recalculateCascade();
        EventManager.dispatchEvent("PositionLLA.onChange", {id: this.id})
    }


    // True when this position is identical for every frame: a fixed LLA with no wind.
    // (agl is fine — the per-frame value is still constant; only this.ecef changes between
    // recalculates as terrain refines.) getValueFrame already serves the value on demand,
    // so CNodeSmoothedPositionTrack reads this to skip baking a per-frame array of clones.
    get isConstantOverFrames() {
        return this._LLA !== undefined && !this.in.wind;
    }

    // Ground point for AGL mode: `agl` metres above the ground directly below `pos`.
    // Prefers the actual 3D building/photogrammetry tiles (the rendered surface that
    // WASD walking snaps to) when they are loaded directly below, and falls back to
    // the cached elevation-map lookup otherwise. This makes AGL altitudes ride the
    // same 3D-tile surface as WASD instead of the smooth elevation map, which ignores
    // buildings and often disagrees with the tiles.
    _aglGroundPoint(terrainNode, pos, agl, frame) {
        // The elevation-map ground directly below pos — a NEAR-SURFACE point. We
        // raycast the 3D tiles from HERE, not from pos: callers pass pos at 100 km
        // altitude (the elevation-map column query is lever-arm-immune), but a tile
        // raycast from that height has a local-up that differs from the surface
        // normal by ~5e-5 rad, which over the 100 km lever arm becomes a fixed ~5 m
        // horizontal miss — that swamped the WASD step and walked the camera off in
        // one direction regardless of the key pressed. Querying from the near-surface
        // ground keeps the tile column directly below the camera.
        const elevGround = this.getPointBelowCached(terrainNode, pos, 0, frame);
        // Ride the 3D-tile surface when a believable tile is loaded directly below
        // (groundBelow() rejects coarse-streaming garbage — NOT roofs: the tiles are a
        // single draped mesh with no street under a building, so over a footprint the
        // roof is the only hit and anything under 40 m is accepted. Riding the roof is
        // correct here, since that surface is the only occupiable one). Otherwise fall
        // back to the smooth elevation map. update() re-anchors as finer tiles stream
        // in (see _refineAGLToTiles) so we converge onto the final settled tile.
        const tilesGround = getTilesPointBelow(elevGround);
        const ground = (tilesGround !== null) ? tilesGround : elevGround;
        return ground.clone().add(getLocalUpVector(ground).multiplyScalar(agl));
    }

    // The drift (ECEF metres) from the wind by each frame, from the start point:
    // the sum of the wind's per-frame displacement, read where the drifting
    // point is on each frame. A Target Wind that reads a source changes with
    // place, height and time, so one vector times the time is not enough.
    // Before 2026-11-03 the drift was v0 × frame × Sim Speed: one wind for the
    // whole clip, and Sim Speed counted twice (v0 already includes it).
    _bakeWindDrift() {
        const n = Math.max(2, this.frames || Sit.frames || 2);
        const drift = new Array(n);
        drift[0] = V3(0, 0, 0);
        const at = V3(0, 0, 0);
        for (let f = 1; f < n; f++) {
            at.copy(this.ecef).add(drift[f - 1]);
            drift[f] = drift[f - 1].clone().add(this.in.wind.getValueFrame(f - 1, at));
        }
        this._windDrift = drift;
    }

    // The drift at frame f, interpolated between frames and extrapolated past
    // the ends with the nearest frame's wind.
    _windDriftAt(f) {
        const drift = this._windDrift;
        if (!drift || drift.length < 2 || !Number.isFinite(f)) return V3(0, 0, 0);
        const last = drift.length - 1;
        const i = Math.max(0, Math.min(last - 1, Math.floor(f)));
        const t = f - i;
        return drift[i].clone().lerp(drift[i + 1], t);
    }

    recalculate() {
        this.array = [];
        this.elevationCache = null; // flush cache for fresh terrain queries
        this._groundAnchorPoint = null;

        if (this._LLA !== undefined) {
            // guiAlt only exists when the node was given a `gui` to build controls in.
            // A position node created without one — an object placed in the world, whose
            // position track is deliberately headless — has none, and this threw on
            // construction. The same expression is already guarded this way at the AGL
            // refinement below; this one was the oversight.
            const aglHeight = this.guiAlt ? this.guiAlt.getValue() : this._LLA[2];
            const terrainNode = this.agl ? (NodeMan.get("TerrainModel", false) ?? null) : null;

            if (this.agl && terrainNode) {
                // Use cached terrain query for ground level
                const queryPos = LLAToECEF(this._LLA[0], this._LLA[1], 100000);
                this.ecef = this._aglGroundPoint(terrainNode, queryPos, aglHeight, 0);
                // The ground point that the 3D tiles must show at full detail (see
                // _syncGroundAnchor). Not with wind: the point then moves on each frame.
                if (!this.in.wind) this._groundAnchorPoint = this.getPointBelowCached(terrainNode, queryPos, 0, 0);
            } else if (this.agl) {
                // No terrain node, use sphere-based ground level
                this.updateGroundLevel();
                this.ecef = LLAToECEF(this._LLA[0], this._LLA[1], aglHeight + this.groundLevel);
            } else {
                // aglHeight is MSL; convert to HAE for LLAToECEF (h = H + N)
                this.ecef = LLAToECEF(this._LLA[0], this._LLA[1], aglHeight + meanSeaLevelOffset(this._LLA[0], this._LLA[1]));
            }

            // No wind => the position is identical for every frame, and getValueFrame()
            // returns this.ecef.clone() on demand (the per-frame loop below only differs
            // when wind drifts it). So skip baking an array of identical entries — on an
            // hours-long fromApp sitch that was ~88k-414k wasted clones rebuilt on every
            // elevation cascade while dragging the camera. Leave this.array undefined;
            // getValueFrame serves the value, and refreshElevationCache already guards
            // `this.array && this.array[f]`, so an undefined array is safe there.
            if (!this.in.wind) {
                this.array = undefined;
                this._windDrift = undefined;
                return;
            }

            this._bakeWindDrift();
            for (let f = 0; f < this.frames; f++) {
                let pos = this.ecef.clone();
                if (this.in.wind) {
                    pos.add(this._windDriftAt(f));
                    if (this.agl) {
                        if (terrainNode) {
                            pos = this._aglGroundPoint(terrainNode, pos, aglHeight, f);
                        } else {
                            pos = adjustHeightAboveGround(pos, this._LLA[2]);
                        }
                    }
                }
                const lla = ECEFToLLAVD_radii(pos);
                const altMSL = lla.z - meanSeaLevelOffset(lla.x, lla.y);
                this.array.push({
                    position: pos,
                    lla: [lla.x, lla.y, altMSL],
                    altReference: "MSL",
                });
            }
        }
    }

    // return vector3 ECEF for the specified LLA (animateabel)
    getValueFrame(f) {

        if (this._LLA !== undefined) {
            // The assert that stood here ("no guiAlt defined") guarded the commented-out
            // return on the next line, which is the only code in this branch that ever read
            // guiAlt. Everything live below works from this.ecef, so the assert protected
            // nothing — and it fired once per frame for a position node created without a
            // `gui`, which is exactly what a headless one is.
       //     return LLAToECEF(this._LLA[0], this._LLA[1], this.guiAlt.getValueFrame(f))
             let pos = this.ecef.clone();
            if (this.in.wind) {
                pos.add(this._windDriftAt(f));

                if (this.agl) {
                    const terrainNode = NodeMan.get("TerrainModel", false);
                    if (terrainNode) {
                        pos = this._aglGroundPoint(terrainNode, pos, this._LLA[2], Math.floor(f));
                    } else {
                        pos = adjustHeightAboveGround(pos, this._LLA[2]);
                    }
                }
            }

            return pos
        }
        const lat = this.in.lat.v(f)
        const lon = this.in.lon.v(f)
        let alt = this.in.alt.v(f)
        // alt is MSL in meters; convert to HAE for LLAToECEF (h = H + N)

        return LLAToECEF(lat, lon, alt + meanSeaLevelOffset(lat, lon))
    }


}

// an XYZ position node that can be defined by x, y, and z
// or a XYZ array of three values
// in ECEF space
// mostly for debugging
export class CNodePositionXYZ extends CNode {
    constructor(v) {
        super(v);

        if (v.XYZ !== undefined) {
            this.XYZ = v.XYZ.slice()
        } else {

            this.input("x")
            this.input("y")
            this.input("z")
        }
        this.recalculate()
    }

    recalculate() {
    }

    setXYZ(x,y,z) {
        this.XYZ = [x,y,z]
    }

    modSerialize() {
        return {
            ...super.modSerialize(),
            ...(this.XYZ !== undefined ? { XYZ: this.XYZ.slice() } : {})
        }
    }

    modDeserialize(v) {
        super.modDeserialize(v)
        if (v.XYZ !== undefined) {
            this.XYZ = v.XYZ.slice()
        }
    }

    getValueFrame(f) {
        if (this.XYZ !== undefined) {
            return V3(this.XYZ[0], this.XYZ[1], this.XYZ[2])
        }
        const x = this.in.x.v(f)
        const y = this.in.y.v(f)
        const z = this.in.z.v(f)
        return V3(x, y, z)
    }


}


export function makePositionLLA(id, lat, lon, alt) {
    return new CNodePositionLLA({
        id: id,
        lat: lat, lon: lon, alt: alt
    })
}
