/**
 * Mouse / pointer interaction and selection methods for CNodeView3D.
 *
 * Split out of CNodeView3D.js to keep the view node focused on rendering and
 * lifecycle. Covers:
 * - Mouse up/down/move drag modes and camera/orbit scrubbing hand-offs.
 * - Track segment hit-testing (checkTrackSegments, findClosestTrack).
 * - Celestial body hit-testing and menu (showCelestialObjectMenu,
 *   findClosestCelestialObject).
 * - Context menu + per-track menu dispatch (onContextMenu, showTrackMenu).
 *
 * Installed on CNodeView3D.prototype via Object.assign (see CNodeView3D.js).
 */

import {
    CustomManager,
    GlobalDateTimeNode,
    Globals,
    NodeMan,
    setRenderOne,
    Sit,
    Synth3DManager,
    TrackManager,
} from "../Globals";
import {Vector3} from "three";
import {par} from "../par";
import {DRAG, getMousePosition, screenToNDC} from "../mouseMoveView";
import {mouseInViewOnly, mouseInRenderedView, ndcToView, setRaycasterFromView, viewToClient, withDisplayedCamera} from "../ViewUtils";
import {DebugArrowAB, rayIntersectsEllipsoid} from "../threeExt";
import {intersectContextObjects} from "../ContextObjectPicking";
import {FeatureManager} from "../CFeatureManager";
import {V3} from "../threeUtils";
import {GlobalScene, LocalFrame} from "../LocalFrame";
import {ViewMan} from "../CViewManager";
import {earthCenterECEF, XYZ2EA, XYZJ2PR} from "../SphericalMath";
import {isKeyCodeHeld, isKeyHeld} from "../KeyBoardHandler";
import {glareSphere, targetSphere} from "../JetStuffVars";
import {jetPitchFromFrame} from "../JetUtils";
import {t} from "../i18n";
import {importADSBTraceByHex} from "../ADSBTraceFetch";
import {applyAnnualAberration, raDec2Celestial} from "../CelestialMath";
import {applyRefractionECI, refractionUniforms, refractionOptsFromUniforms} from "../atmosphere/refraction";
import {findRootTrack} from "../FindRootTrack";
import {bestSat, elementSetErrorKm, isBeforeLaunch, satRecToDate} from "../TLEUtils";
import {standardMagnitude} from "../SatelliteBrightness";
import {raycastLocalGround} from "../raycastGround";
import {isPointOccludedByGlobe, isSatelliteHiddenFromOverlay} from "../GlobeOcclusion";
import {exitTrackEditMode} from "../TrackEditMode";
import {idForConsole} from "../UserObjects";
// NOTE: ChangedPR / UIChangedAz intentionally NOT imported. They are used only
// inside the legacy "GIMBAL SPECIFIC, NOT USED" dragMode>0 code path below.
// Importing from ../JetStuff creates a circular dependency
// (JetStuff -> CNodeView3D -> CNodeView3DMouse -> JetStuff) that webpack flags
// as an error. If that code path is ever revived, either move ChangedPR /
// UIChangedAz to a non-cyclic module or use a lazy require at call site.

/**
 * Offer a context menu to every enabled control-point editor.
 *
 * Iterates NodeMan rather than reading Globals.editingTrack, for the same reason
 * updateTrackPositionIndicator does: sitch-defined splines (agua's lantern editor) are
 * enabled directly and never pass through TrackManager's editingTrack.
 *
 * @returns {boolean} true if a control point owns the menu
 */
function showControlPointMenuAtEvent(event) {
    let handled = false;
    NodeMan.iterate((id, node) => {
        if (handled) return;
        const editor = node.splineEditor;
        if (editor?.enable && editor.showPointMenuAtEvent?.(event)) {
            handled = true;
        }
    });
    return handled;
}

/**
 * Extra rows for a satellite's info menu, as [i18n key under view3d.celestial,
 * text]. Catalog fields appear only when the loaded set carries them (a
 * Space-Track OMM CSV). The element-set age is for the set in use at the
 * current time, signed so the user can tell an old set from a later one, with
 * a rough position error (see elementSetErrorKm) and that error as an angle
 * from the look camera, which is what decides whether a match is plausible.
 */
function satelliteInfoRows(satData) {
    const rows = [];
    if (!satData) return rows;
    if (satData.objectId) rows.push(["objectId", satData.objectId]);
    if (satData.objectType) rows.push(["objectType", satData.objectType]);
    if (satData.rcsSize) rows.push(["rcsSize", satData.rcsSize]);
    if (satData.launchDate !== undefined) {
        rows.push(["launchDate", new Date(satData.launchDate).toISOString().slice(0, 10)]);
    }
    // From GCAT (SatelliteSizes.js), when the catalog has the object.
    if (satData.sizeM) rows.push(["size", t("view3d.celestial.sizeValue", satData.sizeM)]);
    if (satData.starlinkDesign) {
        // i18n keys cannot hold a dot, so "v1.5" is looked up as "v15".
        rows.push(["starlinkDesign", t("view3d.celestial.starlinkDesigns." + satData.starlinkDesign.replace(".", ""),
            {defaultValue: satData.starlinkDesign})]);
    }
    const settings = NodeMan.get("NightSkyNode", false)?.satellites?.brightnessSettings();
    const standard = settings ? standardMagnitude(satData, settings) : Infinity;
    if (Number.isFinite(standard)) {
        rows.push(["standardMagnitude", t("view3d.celestial.standardMagnitudeValue", {mag: standard.toFixed(1)})]);
    }
    if (!satData.satrecs?.length) return rows;

    const date = GlobalDateTimeNode.dateNow;
    if (isBeforeLaunch(satData, date.getTime())) {
        rows.push(["elementAge", t("view3d.celestial.notLaunched")]);
        return rows;
    }
    const epochMS = satRecToDate(bestSat(satData.satrecs, date)).getTime();
    const ageDays = (epochMS - date.getTime()) / 86400000;
    const absDays = Math.abs(ageDays);
    const age = absDays < 2 ? `${(absDays * 24).toFixed(1)} h` : `${absDays.toFixed(1)} d`;
    rows.push(["elementAge", t("view3d.celestial.elementAgeValue", {
        age, relation: t(ageDays > 0 ? "view3d.celestial.elementAgeAfter" : "view3d.celestial.elementAgeBefore"),
    })]);

    const [low, high] = elementSetErrorKm(ageDays);
    const cameraPos = NodeMan.get("lookCamera", false)?.camera?.position;
    const rangeKm = cameraPos && satData.ecef ? satData.ecef.distanceTo(cameraPos) / 1000 : 0;
    // Two significant figures: the rule is rough, and a fixed number of
    // decimals reads "1–1 km" for a fresh set.
    const sig = x => String(Number(x.toPrecision(2)));
    const values = {low: sig(low), high: sig(high)};
    if (rangeKm > 0) {
        const deg = km => sig(Math.atan(km / rangeKm) * 180 / Math.PI);
        rows.push(["positionError", t("view3d.celestial.positionErrorValue",
            {...values, lowDeg: deg(low), highDeg: deg(high)})]);
    } else {
        rows.push(["positionError", t("view3d.celestial.positionErrorNoRange", values)]);
    }
    return rows;
}

export const mouseMethods = {
    // Raycast the terrain (with a globe-sphere fallback) and snap
    // cursorSprite.position + controls.target to the hit point. Honours focus
    // tracks the same way the old per-mousemove path did. Used by onMouseMove
    // (only when something needs continuous updates) and onMouseDown (so every
    // click sees a fresh cursor position).
    // Wrapper: hold the camera in the projection the view is actually RENDERED with for the
    // duration of the pick, then restore.
    //
    // This used to apply only the display-only lookAt (Render Camera Use Traverse Track), which
    // is one of the EIGHT things prepareCameraForLOD applies to turn the stored camera into the
    // displayed one. The others are camera.zoom from the videoZoom node, aspect from the pane,
    // the look view's fovCoverage widening, Match Video Aspect's fov/aspect rewrite, the video
    // pan's off-centre frustum, y-compression, and the camera-tweak offsets. The video ones bite
    // exactly when the user zooms or pans the video, and the pan and y-compress terms are why a
    // rebuild cannot substitute: they are written straight into projectionMatrix.elements[8]/[9]
    // and [5], which updateProjectionMatrix() will never reproduce. With any of them active the
    // ray was cast through a projection the user was never shown, so the cursor — and everything
    // reading it: the V/B measure arrow, C/X position snapping, the orbit pivot, focus-track
    // snapping — landed away from the pointer.
    //
    // withDisplayedCamera is prepareCameraForLOD/restoreCameraAfterLOD, which applies all eight.
    // It is re-entrant, and it subsumes the lookAt this used to do on its own.
    _refreshCursorFromMouse(mouseRay, options = {}) {
        return withDisplayedCamera(this, () => this._refreshCursorFromMouseInner(mouseRay, options));
    },

    _refreshCursorFromMouseInner(mouseRay, options = {}) {
        this.raycaster.setFromCamera(mouseRay, this.camera);

        const {mouseX, mouseY} = options;
        if (mouseX !== undefined && this.contextHintsEnabled() && this.canOrbitPick()
            && (this.suspendObjectFocus || this.focusTrackName === "default" || !NodeMan.exists(this.focusTrackName))) {
            const lock = options.wheel && this._wheelTrack;
            const sameTrack = lock && lock.frame === par.frame
                && Math.hypot(lock.x - mouseX, lock.y - mouseY) <= 1
                && lock.pick.track.display?.trackLine === lock.line && lock.line?.visible
                && lock.pick.track.display.visible && CustomManager.showTracksIn(this);
            const pick = sameTrack ? lock.pick : this.pickContextTarget(mouseX, mouseY);
            if (options.wheel && !sameTrack) {
                if (par.paused && pick?.track) this.showContextHint(mouseX, mouseY, pick);
                else if (lock) this.clearContextHint();
            }
            if (pick?.point && !pick.ground) {
                const pivot = pick.point.clone();
                this.cursorSprite.position.copy(pivot);
                if (this.controls) {
                    this.controls.target = pivot;
                    this.controls.targetIsTerrain = false;
                }
                setRenderOne(true);
                return pick;
            }
            this.raycaster.setFromCamera(mouseRay, this.camera);
        }
        // Include 3D tiles so the fallback pivot can land on a rooftop.
        const hit = raycastLocalGround(this.raycaster, this.camera);
        let target = hit?.point;
        let targetIsTerrain = hit?.isTerrain ?? false;

        const focusTrackActive = options.focusTrackActive
            ?? (!this.suspendObjectFocus && this.focusTrackName !== "default" && NodeMan.exists(this.focusTrackName));
        let scrubbedFocusTrack = false;

        if (focusTrackActive) {
            const focusTrackNode = NodeMan.get(this.focusTrackName);
            const closestFrame = focusTrackNode.closestFrameToRay(this.raycaster.ray);
            target = focusTrackNode.p(closestFrame);
            targetIsTerrain = false;

            // Holding command/windows scrubs along the track.
            if (isKeyHeld("meta")) {
                par.frame = closestFrame;
                scrubbedFocusTrack = true;
                setRenderOne(true);
            }
        }

        if (target === undefined) return;

        this.cursorSprite.position.copy(target);

        if (this.controls && (!focusTrackActive || scrubbedFocusTrack)) {
            this.controls.target = target;
            this.controls.targetIsTerrain = targetIsTerrain;
        }

        if (this.showLOSArrow) {
            DebugArrowAB("LOS from Mouse", this.camera.position, target, 0xffff00, true, GlobalScene, 0);
        }

        setRenderOne(true);
    },

    contextHintsEnabled() {
        return Sit.isCustom && (this.id === "mainView" || this.isLookView)
            && !Globals.editingTrack?.splineEditor?.enable;
    },

    canOrbitPick() {
        return this.id === "mainView" || !!(this.isLookView && this.cameraNode?.freeLook);
    },

    clearContextHint() {
        this._wheelTrack = null;
        this._hintPending = false;
        clearTimeout(this._hintTimeout);
        this._hintAbort?.abort();
        this._hintAbort = null;
        this._hintCanvas?.remove();
        this._hintCanvas = null;
    },

    showContextHint(x, y, picked) {
        if (!this.canvas?.isConnected || this.mouseDown || Globals.editingTrack?.splineEditor?.enable
            || !mouseInRenderedView(this, x, y)) return this.clearContextHint();
        const pick = picked ?? withDisplayedCamera(this, () => this.pickContextTarget(x, y));
        if (!pick || pick.ground) return this.clearContextHint();

        // A dolly toward the picked point preserves its screen position.
        // Keep the same segment through wheel ticks until the pointer moves.
        this._wheelTrack = pick.track && par.paused ? {
            x, y, pick, frame: par.frame, line: pick.track.display?.trackLine,
        } : null;

        // A small transparent patch avoids a scene redraw on every pointer move.
        if (!this._hintCanvas) {
            const canvas = this._hintCanvas = document.createElement("canvas");
            canvas.style.cssText = "position:fixed;pointer-events:none;z-index:10000;width:320px;height:120px";
            canvas.width = 640;
            canvas.height = 240;
            document.body.appendChild(canvas);
            this._hintAbort = new AbortController();
            const opts = {capture: true, signal: this._hintAbort.signal};
            const clear = event => {
                if (event.type === "wheel" && this._wheelTrack && this.canOrbitPick() && !event.shiftKey
                    && Math.hypot(this._wheelTrack.x - event.clientX, this._wheelTrack.y - event.clientY) <= 1) return;
                if (event.key !== "Shift") this.clearContextHint();
            };
            for (const type of ["pointerdown", "wheel", "blur", "resize", "contextmenu", "keydown"]) {
                window.addEventListener(type, clear, opts);
            }
            document.addEventListener("pointerleave", clear, opts);
            this.div.addEventListener("pointerleave", clear, opts);
        }
        clearTimeout(this._hintTimeout);
        if (!par.paused) this._hintTimeout = setTimeout(() => this.clearContextHint(), 130);
        const canvas = this._hintCanvas;
        canvas.style.left = (x - 160) + "px";
        canvas.style.top = (y - 60) + "px";
        const ctx = canvas.getContext("2d");
        ctx.setTransform(2, 0, 0, 2, 320, 120);
        ctx.clearRect(-160, -60, 320, 120);
        const {track, sky, feature, kind} = pick;
        const color = "#66f6ff";
        ctx.save();
        ctx.beginPath();
        if (track && (track.dx || track.dy)) {
            ctx.translate(track.x - x, track.y - y);
            ctx.rotate(Math.atan2(track.dy, track.dx));
            for (const offset of [-5, 5]) {
                ctx.moveTo(-30, offset);
                ctx.lineTo(30, offset);
            }
            ctx.moveTo(3, 0);
            ctx.arc(0, 0, 3, 0, 2 * Math.PI);
        } else {
            const pin = feature && FeatureManager.featureScreenPoints(feature, this)
                .sort((a,b) => Math.hypot(a.x-x,a.y-y) - Math.hypot(b.x-x,b.y-y))[0];
            const cx = (pick.ring?.x ?? pin?.x ?? sky?.screenX ?? track?.x ?? x) - x;
            const cy = (pick.ring?.y ?? pin?.y ?? sky?.screenY ?? track?.y ?? y) - y;
            ctx.arc(cx, cy, pick.ring?.radius ?? 15, 0, 2 * Math.PI);
        }
        ctx.strokeStyle = "#061421cc";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        const label = String(track?.trackOb?.displayName ?? track?.trackID ?? pick.supportId ?? pick.label ?? pick.objectID ?? kind);
        ctx.font = "600 12px system-ui";
        const width = Math.min(128, Math.ceil(ctx.measureText(label).width)) + 12;
        const rect = this.div.getBoundingClientRect();
        const left = x + width + 16 > rect.right ? -width - 16 : 16;
        const top = y < rect.top + 44 ? 19 : -40;
        ctx.fillStyle = "#081724df";
        ctx.beginPath();
        ctx.roundRect(left, top, width, 20, 5);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.fillText(label, left + 6, top + 14, width - 12);

        // Reuse the current pick. A pause over a target teaches the gesture
        // without a second hit test or extra text while scanning the scene.
        if (par.paused && pick.point && this.canOrbitPick()) {
            this._hintTimeout = setTimeout(() => {
                if (!par.paused) return this.clearContextHint();
                const hintLeft = x + 142 > rect.right ? -142 : 16;
                const hintTop = top < 0 ? top - 19 : top + 21;
                ctx.fillStyle = "#081724df";
                ctx.beginPath();
                ctx.roundRect(hintLeft, hintTop, 126, 18, 5);
                ctx.fill();
                ctx.font = "11px system-ui";
                ctx.fillStyle = "white";
                ctx.fillText("Shift-drag to orbit", hintLeft + 6, hintTop + 13);
            }, 850);
        }
    },

    // Only pointer motion arms this callback. Do no picking from the render loop.
    _scheduleDeferredCursorRefresh() {
        if (this._cursorRefreshRafId !== undefined) return;
        this._cursorRefreshRafId = requestAnimationFrame(() => {
            this._cursorRefreshRafId = undefined;
            if (!this.visible || !this.camera || !this.mouseEnabled) return;
            const focusTrackActive =
                !this.suspendObjectFocus && this.focusTrackName !== "default" && NodeMan.exists(this.focusTrackName);
            // C and X by their physical key: Option+C on a Mac gives "ç" (AltShortcuts.js).
            const positionKeyHeld =
                isKeyCodeHeld('KeyC') || isKeyCodeHeld('KeyX')
                || isKeyHeld('v') || isKeyHeld('b');
            const {x, y} = getMousePosition();
            if (this._hintPending && this.contextHintsEnabled() && !this.mouseDown) this.showContextHint(x, y);
            this._hintPending = false;
            if (!this.showLOSArrow && !focusTrackActive && !positionKeyHeld) return;
            if (!mouseInViewOnly(this, x, y)) return;
            this._refreshCursorFromMouse(screenToNDC(this, x, y), { focusTrackActive });
        });
    },

    onMouseUp(event, mouseX, mouseY) {
        if (!this.mouseEnabled) return;
        // A click that started on a live-traffic aircraft and never turned into a
        // drag promotes that aircraft to a real track. Resolved on mouse UP, not
        // down, precisely so the press that begins a camera orbit is not stolen.
        const trafficClick = this._trafficClick;
        this._completeTrafficClick(mouseX, mouseY);
        this.dragMode = DRAG.NONE;
        this.mouseDown = false;
        this._pickedDragPlane = null;

        // The router only sends clicks here. A pan or cancelled drag goes to
        // onMouseCancel instead. Leave modifiers and live traffic to their tools.
        if (!trafficClick && this.isLookView && !this.canOrbitPick() && this.contextHintsEnabled()
            && event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
            && mouseInRenderedView(this, mouseX, mouseY)) {
            withDisplayedCamera(this, () => {
                const pick = this.pickContextTarget(mouseX, mouseY);
                if (pick && !pick.ground) this.openPickedMenu(pick, event, mouseX, mouseY);
            });
        }
    },

    onMouseCancel() {
        // Losing capture is not a click on a live-feed item.
        this._trafficClick = null;
        this.dragMode = DRAG.NONE;
        this.mouseDown = false;
        this._pickedDragPlane = null;
    },

    // ── Live ADS-B traffic: click an aircraft to promote it to a track ───────
    //
    // The traffic layer is reached through NodeMan rather than an import, and
    // that is deliberate: it is lazy-loaded as its own webpack chunk, so a static
    // import here would pull it back into the main bundle for every user whether
    // or not they ever switch the layer on. Absent layer, absent node, no cost.

    _trafficLayer() {
        return NodeMan.exists("ADSBLiveTraffic") ? NodeMan.get("ADSBLiveTraffic") : null;
    },

    /**
     * Remember an aircraft under the press, if there is one.
     *
     * Nothing is consumed here and the click is not claimed — a press on an
     * aircraft must still be able to become a camera orbit, because the aircraft
     * are scattered across the whole view and demanding the user find empty sky
     * to rotate from would make the layer hostile to use.
     */
    /**
     * Whatever live-feed thing is under a screen point, in one normalised shape.
     *
     * Shared by hover and click so the two can never disagree about what is
     * under the cursor — a tooltip describing one aircraft while the click
     * promotes another would be worse than having no tooltip.
     *
     * Everything is reached through NodeMan rather than by importing the layers,
     * because both are lazy chunks and a static import here would pull them into
     * the main bundle for every user whether or not they ever switch one on.
     */
    _liveFeedHitAt(mouseX, mouseY) {
        // The ADS-B layer first: an aircraft promotes to a full track, which is a
        // more useful outcome than an info line, so it wins a tie.
        const traffic = this._trafficLayer();
        if (traffic?.polling) {
            const hit = traffic.findAircraftAtScreen(this, mouseX, mouseY);
            if (hit) {
                const a = hit.aircraft;
                const already = traffic.isPromoted?.(hit.hex);
                return {
                    kind: 'aircraft',
                    hex: hit.hex,
                    aircraft: a,
                    layer: traffic,
                    label: a.callsign || a.registration || hit.hex.toUpperCase(),
                    detail: [
                        a.typeCode, a.registration,
                        a.altitudeM !== null ? `${Math.round(a.altitudeM / 0.3048).toLocaleString()} ft` : null,
                        a.groundSpeedKt !== null ? `${Math.round(a.groundSpeedKt)} kt` : null,
                        a.trackDeg !== null ? `hdg ${Math.round(a.trackDeg)}\u00b0` : null,
                    ].filter(Boolean).join('  \u00b7  '),
                    hint: already ? 'Track already imported' : 'Click to import its full track',
                    color: 0xffffff,
                };
            }
        }

        let best = null;
        NodeMan.iterate((id, node) => {
            if (!id.startsWith("LiveFeed_")) return;
            if (typeof node.findMarkerAtScreen !== "function") return;
            const hit = node.findMarkerAtScreen(this, mouseX, mouseY);
            if (hit && (!best || hit.distancePx < best.distancePx)) best = hit;
        });
        if (!best) return null;

        const m = best.marker;
        const isMil = best.feed.id === 'mil';
        const already = isMil && this._trafficLayer()?.isPromoted?.(m.hex);
        return {
            kind: 'marker',
            marker: m,
            feed: best.feed,
            layer: null,
            label: m.label,
            detail: m.detail,
            hint: m.imageURL ? 'Click to open the live image'
                : (isMil ? (already ? 'Track already imported' : 'Click to import its full track')
                    : (m.url ? 'Click to open the source page' : null)),
            color: best.feed.color,
        };
    },

    _beginTrafficClick(mouseX, mouseY) {
        this._trafficClick = null;
        const hit = this._liveFeedHitAt(mouseX, mouseY);
        if (hit) this._trafficClick = {...hit, x: mouseX, y: mouseY};
    },

    /**
     * Show a hover box for whatever is under the cursor.
     *
     * Skipped entirely while a button is down: during a camera drag the cursor
     * sweeps across the whole scene, and a tooltip flickering through a hundred
     * aircraft is both useless and expensive.
     */
    _updateLiveFeedHover(mouseX, mouseY) {
        if (this.mouseDown) return;
        // Any live layer will do — they all share the one overlay singleton, and
        // reaching it through a layer keeps this file free of the lazy chunk.
        let anyLayer = this._trafficLayer();
        if (!anyLayer?.polling) {
            NodeMan.iterate((id, node) => {
                if (!anyLayer?.polling && id.startsWith("LiveFeed_") && node.polling) anyLayer = node;
            });
        }
        if (!anyLayer?.setHoverTarget) return;
        if (!mouseInViewOnly(this, mouseX, mouseY)) {
            anyLayer.setHoverTarget(null);
            return;
        }
        anyLayer.setHoverTarget(this._liveFeedHitAt(mouseX, mouseY), mouseX, mouseY);
    },

    /**
     * Promote the armed aircraft, unless the press turned into a drag.
     *
     * The drag test lives HERE, comparing the release position against the press
     * position, rather than in onMouseMove. onMouseMove is not a reliable place
     * for it: onDocumentMouseMove routes a drag to onMouseDrag when the view
     * defines one, pointer capture can deliver moves somewhere other than the
     * document, and a fast drag can produce a release with no intervening move
     * event at all. One comparison at release depends on none of that — and
     * onDocumentMouseUp hands us the current pointer position for exactly this.
     *
     * The threshold is 4 px rather than exact equality because a mouse almost
     * always creeps a pixel or two between press and release, and requiring zero
     * movement would mean the click essentially never fired.
     */
    _completeTrafficClick(mouseX, mouseY) {
        const click = this._trafficClick;
        this._trafficClick = null;
        if (!click) return;

        if (mouseX !== undefined && mouseY !== undefined
            && Math.hypot(mouseX - click.x, mouseY - click.y) > 4) {
            return;     // that was a camera drag, not a click on an aircraft
        }

        if (click.kind === 'marker') {
            this._openFeedMarker(click.marker, click.feed);
            return;
        }

        const traffic = click.layer || this._trafficLayer();
        const label = click.label || click.hex;

        // Already imported: do nothing rather than fetch and parse the same
        // 24-hour trace again. A second import produces a duplicate track sitting
        // exactly on top of the first, which is invisible until the user tries to
        // select one — and clicking an aircraft twice is easy, because the marker
        // does not change appearance after the first click.
        if (traffic?.isPromoted?.(click.hex)) {
            console.log(`Live traffic: ${label} (${click.hex}) is already imported`);
            traffic.flashAlreadyImported?.(label);
            return;
        }
        // Shown in the Traffic readout while the fetch runs. A click with no
        // visible effect for a second or two reads as a click that missed, and
        // the user clicks again — queuing a second identical import.
        traffic?.setPromoting(label);
        console.log(`Live traffic: importing full trace for ${label} (${click.hex})`);

        importADSBTraceByHex(click.hex)
            .finally(() => traffic?.setPromoting(null));
    },

    /**
     * What clicking a live-feed marker does, which depends on what it is.
     *
     * A military aircraft promotes to a real track, exactly like a civil one —
     * it is the same data from the same provider, and the only difference is
     * which endpoint listed it. A webcam opens its current image, because a
     * webcam you cannot look through is not worth marking. Anything with a
     * source URL opens it. Everything else reports what it is, since for a
     * launch or a quake the marker plus its details IS the answer.
     */
    _openFeedMarker(marker, feed) {
        if (feed.id === 'mil' && marker.hex) {
            const traffic = this._trafficLayer();
            if (traffic?.isPromoted?.(marker.hex)) {
                console.log(`Live feed: ${marker.label} (${marker.hex}) is already imported`);
                traffic.flashAlreadyImported?.(marker.label);
                return;
            }
            console.log(`Live feed: importing full trace for ${marker.label} (${marker.hex})`);
            importADSBTraceByHex(marker.hex);
            return;
        }
        const href = marker.imageURL || marker.url;
        if (href) {
            // noopener: the opened page must not get a handle on Sitrec's window.
            window.open(href, "_blank", "noopener,noreferrer");
            return;
        }
        // No link to follow — a ship or a radiosonde. The details go into that
        // feed's own readout rather than a modal: an error dialog is the wrong
        // shape for "here is what you clicked", and a dialog per click would make
        // browsing a busy layer unbearable.
        const layer = NodeMan.exists(`LiveFeed_${feed.id}`) ? NodeMan.get(`LiveFeed_${feed.id}`) : null;
        layer?.setSelected(marker);
        console.log(`Live feed ${feed.id}: ${marker.label}${marker.detail ? " — " + marker.detail : ""}`);
    },

    // Wrapper: pick with the displayed camera orientation (see _refreshCursorFromMouse).
    onMouseDown(event, mouseX, mouseY) {
        if (!mouseInRenderedView(this, mouseX, mouseY)) return false;
        return withDisplayedCamera(this, () => this.onMouseDownInner(event, mouseX, mouseY));
    },

    onMouseDownInner(event, mouseX, mouseY) {
        this.clearContextHint();
        if (!this.mouseEnabled) return;

        // Convert screen coordinates to NDC for raycasting
        const mouseRay = screenToNDC(this, mouseX, mouseY);

        // Refresh cursorSprite.position / controls.target from the current mouse
        // ray before any downstream code reads them. onMouseMove no longer does
        // this every move, so click-time consumers (middle-click spline insert
        // below, CameraControls.handleMouseDown's cursorLLA label, and the
        // orbit pivot for the drag that's about to start) need a fresh hit here.
        if (this.camera && mouseInViewOnly(this, mouseX, mouseY)) {
            const picked = this._refreshCursorFromMouse(mouseRay, event.button === 0 ? {mouseX, mouseY} : {});
            this._pickedDragPlane = picked ? this.controls?.pickedDragPlane?.() : null;
        }

        // Left button only: middle inserts spline points below, and right opens
        // the context menu, so neither should arm a promotion.
        if (event.button === 0 && mouseInViewOnly(this, mouseX, mouseY)) {
            this._beginTrafficClick(mouseX, mouseY);
        }

        if (event.button === 1 && this.camera) {
            console.log("Center Click")

            if (NodeMan.exists("groundSplineEditor")) {
                const groundSpline = NodeMan.get("groundSplineEditor")
                if (groundSpline.enable) {
                    groundSpline.insertPoint(par.frame, this.cursorSprite.position)
                }
            }

            if (NodeMan.exists("ufoSplineEditor")) {
                this.raycaster.setFromCamera(mouseRay, this.camera);
                const ufoSpline = NodeMan.get("ufoSplineEditor")
                console.log(ufoSpline.enable)
                if (ufoSpline.enable) {
                    // it's both a track, and an editor
                    // so we first use it to pick a close point
                    var closest = ufoSpline.closestPointToRay(this.raycaster.ray).position

                    ufoSpline.insertPoint(par.frame, closest)
                }
            }
        }


        this.mouseDown = true;
//        console.log(this.id+"Mouse Down = "+this.mouseDown+ " Drag mode = "+this.dragMode)

        if (this.dragMode === 0 && this.controls && mouseInViewOnly(this, mouseX, mouseY)) {
//            console.log ("Click re-Enabled "+this.id)
            // debugger
            // console.log(mouseInViewOnly(this, mouseX, mouseY))
            //          this.controls.enabled = true;
        }
    },

    onMouseMove(event, mouseX, mouseY) {
        if (!this.mouseEnabled) return;

        this._updateLiveFeedHover(mouseX, mouseY);

//        console.log(this.id+" Mouse Move = "+this.mouseDown+ " Drag mode = "+this.dragMode)

        //     return;

        // Convert screen coordinates to NDC for raycasting
        const mouseRay = screenToNDC(this, mouseX, mouseY);

        // For testing mouse position, just set dragMode to 1
        //  this.dragMode = DRAG.MOVEHANDLE;


// LOADS OF EXTERNAL STUFF


        if (this.mouseDown) {

            if (this.dragMode > 0) {
                // Dragging green or white (GIMBAL SPECIFIC, NOT USED
                this.raycaster.setFromCamera(mouseRay, this.camera);
                var intersects = this.raycaster.intersectObjects(this.scene.children, true);

                console.log(`Mouse Move Dragging (${mouseX},${mouseY})`)

                //  debugText = ""
                var closestPoint = V3()
                var distance = 10000000000;
                var found = false;
                var spherePointWorldPosition = V3();
                if (this.dragMode == 1)
                    glareSphere.getWorldPosition(spherePointWorldPosition)
                else
                    targetSphere.getWorldPosition(spherePointWorldPosition)

                for (var i = 0; i < intersects.length; i++) {
                    if (intersects[i].object.name == "dragMesh") {
                        var sphereDistance = spherePointWorldPosition.distanceTo(intersects[i].point)
                        if (sphereDistance < distance) {
                            distance = sphereDistance;
                            closestPoint.copy(intersects[i].point);
                            found = true;
                        }
                    }
                }
                if (found) {
                    const closestPointLocal = LocalFrame.worldToLocal(closestPoint.clone())
                    if (this.dragMode == 1) {
                        // dragging green
                        var pitch, roll;
                        [pitch, roll] = XYZJ2PR(closestPointLocal, jetPitchFromFrame())
                        par.podPitchPhysical = pitch;
                        par.globalRoll = roll
                        par.podRollPhysical = par.globalRoll - NodeMan.get("bank").v(par.frame)
                        // biome-ignore lint/correctness/noUndeclaredVariables: JetStuff circular-dep; see imports block
                        ChangedPR()
                    } else if (this.dragMode == 2) {
                        // dragging white
                        var el, az;
                        [el, az] = XYZ2EA(closestPointLocal)
                        // we want to keep it on the track, so are only changing Az, not El
                        // this is then converted to a frame number
                        par.az = az;
                        // biome-ignore lint/correctness/noUndeclaredVariables: JetStuff circular-dep; see imports block
                        UIChangedAz();
                    }
                }
            }
        } else if (this.visible && this.camera && mouseInViewOnly(this, mouseX, mouseY)) {

            this._hintPending = !event.buttons && this.contextHintsEnabled();
            if (!this._hintPending) {
                if (this._hintCanvas) this.clearContextHint();
                if (!this.showLOSArrow && this.focusTrackName === "default"
                    && !isKeyCodeHeld("KeyC") && !isKeyCodeHeld("KeyX") && !isKeyHeld("v") && !isKeyHeld("b")) return;
            }
            this._scheduleDeferredCursorRefresh();

            // here we are just mouseing over the globe viewport
            // but the mouse it up
            // we want to allow rotation so it gets the first click.
            //           console.log("ENABLED controls "+this.id)
            //       this.controls.enabled = true;
        } else {
            //              console.log("DISABLED controls not just in "+this.id)
            //       if (this.controls) this.controls.enabled = false;
        }

    },

    /**
     * Helper function to check distance from mouse to line segments of a track
     * @param {Object} trackNode - The track node with position data
     * @param {number} dataPointCount - Number of data points in the track
     * @param {Function} getPositionFunc - Function to get position at index i
     * @param {number} mouseX - Screen X coordinate
     * @param {number} mouseY - Screen Y coordinate
     * @param {number} [firstIndex=0] - First point to check (for a track drawn over In..Out only)
     * @returns {Object|null} Closest projected point and segment direction within the pick radius
     */
    checkTrackSegments(trackNode, dataPointCount, getPositionFunc, mouseX, mouseY, firstIndex = 0, threshold = 10) {
        // Resolve the pane transform once, including letterboxing and CSS scale.
        const [left, top] = viewToClient(this, ...ndcToView(this, {x: -1, y: 1}));
        const [right, bottom] = viewToClient(this, ...ndcToView(this, {x: 1, y: -1}));
        const project = (p, out) => {
            out.copy(p).applyMatrix4(this.camera.matrixWorldInverse);
            const depth = -out.z;
            out.applyMatrix4(this.camera.projectionMatrix);
            out.x = left + (out.x + 1) * (right - left) / 2;
            out.y = top + (1 - out.y) * (bottom - top) / 2;
            return depth;
        };
        let best = null;
        const a = new Vector3(), b = new Vector3();
        const start = new Vector3();
        let depthA;
        for (let i = firstIndex; i < dataPointCount; i++) {
            const end = (!trackNode?.validPoint || trackNode.validPoint(i)) && getPositionFunc(i);
            if (!end) {
                depthA = undefined;
                continue;
            }
            const depthB = project(end, b);
            const near = this.camera.near;
            if (depthA !== undefined && Math.max(depthA, depthB) >= near) {
                // Clip a segment crossing the near plane before projecting
                // the clipped endpoint. Its visible part can span the pane.
                let from = start, to = end, screenA = a, screenB = b;
                if (depthA < near) {
                    from = start.clone().lerp(end, (near - depthA) / (depthB - depthA));
                    screenA = new Vector3();
                    project(from, screenA);
                } else if (depthB < near) {
                    to = start.clone().lerp(end, (near - depthA) / (depthB - depthA));
                    screenB = new Vector3();
                    project(to, screenB);
                }
                const limit = best?.distance ?? threshold;
                if (!(screenA.z > 1 && screenB.z > 1)
                    && mouseX >= Math.min(screenA.x, screenB.x) - limit && mouseX <= Math.max(screenA.x, screenB.x) + limit
                    && mouseY >= Math.min(screenA.y, screenB.y) - limit && mouseY <= Math.max(screenA.y, screenB.y) + limit) {
                    const dx = screenB.x - screenA.x, dy = screenB.y - screenA.y;
                    const len2 = dx * dx + dy * dy;
                    const dot = (mouseX - screenA.x) * dx + (mouseY - screenA.y) * dy;
                    const t = len2 ? Math.max(0, Math.min(1, dot / len2)) : 0;
                    const x = screenA.x + t * dx, y = screenA.y + t * dy;
                    const distance = Math.hypot(mouseX - x, mouseY - y);
                    if (distance < limit) {
                        const da = Math.max(depthA, near), db = Math.max(depthB, near);
                        const u = this.camera.isPerspectiveCamera ? t * da / ((1 - t) * db + t * da) : t;
                        best = {distance, x, y, dx, dy, point: from.clone().lerp(to, u)};
                    }
                }
            }
            a.copy(b);
            start.copy(end);
            depthA = depthB;
        }
        return best;
    },

    /**
     * Find the closest track to the mouse position in screen space
     * @param {number} mouseX - Screen X coordinate
     * @param {number} mouseY - Screen Y coordinate
     * @param {number} threshold - Maximum distance in pixels to consider (default: 10)
     * @returns {Object|null} Object with {trackID, nodeId, guiFolder} or null if no track is close enough
     */
    findClosestTrack(mouseX, mouseY, threshold = 10) {
        if (!this.camera) return null;
        
        let closestTrack = null;
        let closestDistance = threshold;

        // Only tracks this view draws. With its Show Tracks gate off it draws none. Otherwise a
        // track is drawn when its group is visible and its layers include this camera's, so a
        // track with "Show in look view" off is not drawn in the look view.
        if (Sit.isCustom && !CustomManager.showTracksIn(this)) return null;
        const drawnHere = (display) => display.group?.visible !== false
            && (display.group?.layers.mask & this.camera.layers.mask) !== 0;

        // Pick the very same segments sent to the renderer. Raw samples,
        // per-frame positions and the sampled line can diverge at high zoom.
        const checked = new Set();
        const consider = (display, trackOb, trackID) => {
            if (!display?.visible || !drawnHere(display) || checked.has(display)) return;
            checked.add(display);
            const line = display.trackLine;
            if (!line?.visible) return;
            const {instanceStart, instanceEnd} = line.geometry.attributes;
            if (!instanceStart?.count || !instanceEnd) return;
            line.updateWorldMatrix(true, false);
            const point = new Vector3();
            const position = i => (i === 0 ? point.fromBufferAttribute(instanceStart, 0)
                : point.fromBufferAttribute(instanceEnd, i - 1)).applyMatrix4(line.matrixWorld);
            const hit = this.checkTrackSegments(null, instanceStart.count + 1, position,
                mouseX, mouseY, 0, closestDistance);
            if (!hit) return;
            closestDistance = hit.distance;
            closestTrack = {...hit, display, trackID, nodeId: display.id,
                guiFolder: trackOb.guiFolder ?? display.guiFolder, trackOb};
        };
        TrackManager.iterate((trackID, trackOb) => {
            consider(trackOb.trackDisplayDataNode, trackOb, trackID);
            consider(trackOb.trackDisplayNode ?? trackOb.displayTrack, trackOb, trackID);
        });
        NodeMan.iterate((nodeId, node) => {
            if (node.constructor.name !== "CNodeDisplayTrack" || !node.guiFolder || checked.has(node)) return;
            const trackOb = TrackManager.get(node.in.track.id, false);
            if (trackOb) consider(node, trackOb, nodeId);
        });

        return closestTrack;
    },

    // Display a context menu for a celestial object
    showCelestialObjectMenu(celestialObject, clientX, clientY) {
        console.log(`Found celestial object: ${celestialObject.type} - ${celestialObject.name}`);
        
        // Create an info menu for the celestial object
        let menuTitle = '';
        if (celestialObject.type === 'planet') {
            menuTitle = `Planet: ${celestialObject.name}`;
        } else if (celestialObject.type === 'satellite') {
            menuTitle = `Satellite: ${celestialObject.name}`;
        } else if (celestialObject.type === 'star') {
            menuTitle = `Star: ${celestialObject.name}`;
        }
        
        const standaloneMenu = Globals.menuBar.createStandaloneMenu(menuTitle, clientX, clientY, true);
        
        // If menu creation was blocked (persistent menu is open), return early
        if (!standaloneMenu) {
            return;
        }
        
        // Add information about the celestial object
        if (celestialObject.type === 'planet') {
            const data = celestialObject.data;
            if (data.ra !== undefined) {
                standaloneMenu.add({raHours: (data.ra * 12 / Math.PI).toFixed(3)}, 'raHours').name(t("view3d.celestial.raHours")).listen().disable()
                    .tooltip(t("view3d.celestial.tips.raHours"));
            }
            if (data.dec !== undefined) {
                standaloneMenu.add({decDegrees: (data.dec * 180 / Math.PI).toFixed(3)}, 'decDegrees').name(t("view3d.celestial.decDegrees")).listen().disable()
                    .tooltip(t("view3d.celestial.tips.decDegrees"));
            }
            if (data.mag !== undefined) {
                standaloneMenu.add({magnitude: data.mag.toFixed(2)}, 'magnitude').name(t("view3d.celestial.magnitude")).listen().disable()
                    .tooltip(t("view3d.celestial.tips.magnitude"));
            }
        } else if (celestialObject.type === 'satellite') {
            standaloneMenu.add({noradNum: String(celestialObject.number)}, 'noradNum').name(celestialObject.data.simulated ? "Simulation ID" : t("view3d.celestial.noradNumber")).listen().disable()
                .tooltip(celestialObject.data.simulated ? "Identifier for this simulated point, not a real NORAD catalog number." : t("view3d.celestial.tips.noradNumber"));
            standaloneMenu.add({name: celestialObject.name}, 'name').name(t("view3d.celestial.name")).listen().disable()
                .tooltip(t("view3d.celestial.tips.name"));
            for (const [key, value] of satelliteInfoRows(celestialObject.data)) {
                standaloneMenu.add({[key]: value}, key).name(t("view3d.celestial." + key)).listen().disable()
                    .tooltip(t("view3d.celestial.tips." + key));
            }
        } else if (celestialObject.type === 'star') {
            if (celestialObject.ra !== undefined) {
                standaloneMenu.add({raHours: (celestialObject.ra * 12 / Math.PI).toFixed(3)}, 'raHours').name(t("view3d.celestial.raHours")).listen().disable()
                    .tooltip(t("view3d.celestial.tips.raHours"));
            }
            if (celestialObject.dec !== undefined) {
                standaloneMenu.add({decDegrees: (celestialObject.dec * 180 / Math.PI).toFixed(3)}, 'decDegrees').name(t("view3d.celestial.decDegrees")).listen().disable()
                    .tooltip(t("view3d.celestial.tips.decDegrees"));
            }
            if (celestialObject.magnitude !== undefined && celestialObject.magnitude !== 'Unknown') {
                standaloneMenu.add({magnitude: celestialObject.magnitude.toFixed(2)}, 'magnitude').name(t("view3d.celestial.magnitude")).listen().disable()
                    .tooltip(t("view3d.celestial.tips.magnitude"));
            }
        }
        
        // For satellites, offer to point one of the two "Satellite to Track" fields in
        // the Satellites menu at this satellite. setSatelliteText() is the same code
        // path as typing it in by hand, so the track, the camera/target track switches
        // and the Contents folder all update.
        // We pass the NORAD number rather than the name: names are not unique in the
        // TLE data (e.g. two satellites called SAPPHIRE) and a name lookup returns the
        // first match, which could be a different satellite than the one clicked.
        // setSatelliteText() resolves the number and then puts the name in the field.
        if (celestialObject.type === 'satellite' && !celestialObject.data.simulated) {
            const satTrackActions = {};
            const satTrackSlots = [
                ["satelliteTrack", "satTrack1", "view3d.celestial.satTrack1", "Sat Track 1"],
                ["satelliteTrack2", "satTrack2", "view3d.celestial.satTrack2", "Sat Track 2"],
            ];
            for (const [nodeID, key, labelKey, defaultLabel] of satTrackSlots) {
                // the satellite track nodes only exist in sitches that define them (e.g. custom)
                const trackNode = NodeMan.get(nodeID, false);
                if (!trackNode) continue;
                satTrackActions[key] = () => {
                    standaloneMenu.destroy();
                    trackNode.setSatelliteText(celestialObject.number);
                    console.log(`Set ${nodeID} to track satellite: ${celestialObject.name} (${celestialObject.number})`);
                };
                standaloneMenu.add(satTrackActions, key).name(t(labelKey, {defaultValue: defaultLabel}))
                    .tooltip(t("view3d.celestial.tips." + key));
            }
        }

        // Make disabled controller values selectable and copyable
        // Override lil-gui's user-select:none and pointer-events:none on disabled controllers
        const style = document.createElement('style');
        style.textContent = `
            .lil-gui.celestial-info { user-select: text; -webkit-user-select: text; }
            .lil-gui.celestial-info .controller.disabled,
            .lil-gui.celestial-info .controller.disabled * { pointer-events: auto !important; }
            .lil-gui.celestial-info .controller.disabled input { cursor: text; }
        `;
        standaloneMenu.domElement.prepend(style);
        standaloneMenu.domElement.classList.add('celestial-info');

        // Open the menu
        standaloneMenu.open();
    },

    // Find the closest celestial object (star, planet, or satellite) to a ray.
    //
    // This picks by projecting each candidate FORWARD and comparing screen pixels, so
    // unlike a raycast it needs the projection the view is actually displayed with —
    // the same one CNodeDisplaySkyOverlay draws the labels through. Without it, a click
    // and the label it is aimed at disagree by the letterbox stretch.
    findClosestCelestialObject(mouseRay, mouseX, mouseY, maxAngleDegrees = 5) {
        return withDisplayedCamera(this,
            () => this.findClosestCelestialObjectInner(mouseRay, mouseX, mouseY, maxAngleDegrees));
    },

    findClosestCelestialObjectInner(mouseRay, mouseX, mouseY, maxAngleDegrees = 5) {
        const nightSkyNode = NodeMan.get("NightSkyNode", false);
        if (!nightSkyNode) {
            return null;
        }

        let closestObject = null;

        // NDC -> screen pixels through the rectangle the 3D actually fills, which is
        // NOT the whole pane: with Match Video Aspect the canvas is letterboxed inside
        // its div, so mapping across the div puts every hit target radially out from
        // the pane centre and the click lands on the wrong object. This is the forward
        // twin of screenToNDC(), which already takes the mouse the other way.
        const toScreen = ndc => viewToClient(this, ...ndcToView(this, ndc));

        // Save the camera's actual position and temporarily move it to origin
        const savedCameraPos = this.camera.position.clone();
        this.camera.position.set(0, 0, 0);
        this.camera.updateMatrixWorld();
        
        // Check planets (using pixel-based distance from edge)
        const maxEdgeDistance = 20;
        let closestEdgeDistance = maxEdgeDistance;

        if (nightSkyNode.planets.planetSprites) {
            for (const [planetName, planetData] of Object.entries(nightSkyNode.planets.planetSprites)) {
                if (!planetData.sprite || !planetData.sprite.visible) continue;

                // Use the stored apparent equatorial position rather than
                // sprite.getWorldPosition(): for Sun/Moon, mesh.position is
                // the geometric center while the rendered disk is lifted by
                // the per-vertex refraction shader. planetData.equatorial
                // holds the apparent center so the picker hits the visible
                // disk. Falls back to getWorldPosition() if not yet stored.
                const planetWorldPos = new Vector3();
                if (planetData.equatorial) {
                    planetWorldPos.copy(planetData.equatorial)
                        .applyMatrix4(nightSkyNode.celestialSphere.matrix);
                } else {
                    planetData.sprite.getWorldPosition(planetWorldPos);
                }

                // Skip planets occluded by the Earth
                if (rayIntersectsEllipsoid(savedCameraPos, planetWorldPos.clone().normalize())) continue;

                // Project center to NDC
                const pos = planetWorldPos.clone().project(this.camera);
                
                // Check if in front of camera and within view
                if (pos.z > -1 && pos.z < 1 && pos.x >= -1 && pos.x <= 1 && pos.y >= -1 && pos.y <= 1) {
                    const [screenX, screenY] = toScreen(pos);

                    // Calculate screen radius by projecting an edge point
                    const spriteScale = planetData.sprite.scale.x;
                    const edgeWorldPos = planetWorldPos.clone();
                    const right = new Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
                    edgeWorldPos.addScaledVector(right, spriteScale);
                    const edgePos = edgeWorldPos.project(this.camera);
                    const [edgeScreenX, edgeScreenY] = toScreen(edgePos);
                    const screenRadius = Math.sqrt((edgeScreenX - screenX) ** 2 + (edgeScreenY - screenY) ** 2);
                    
                    const dx = screenX - mouseX;
                    const dy = screenY - mouseY;
                    const pixelDistanceFromCenter = Math.sqrt(dx * dx + dy * dy);
                    const edgeDistance = pixelDistanceFromCenter - screenRadius;
                    

                    if (edgeDistance < closestEdgeDistance) {
                        closestEdgeDistance = edgeDistance;
                        closestObject = {
                            type: 'planet', screenX, screenY,
                            name: planetName,
                            data: planetData,
                            pixelDistance: edgeDistance,
                            angle: edgeDistance
                        };
                    }
                }
            }
        }

        // Check satellites
        // IMPORTANT: Unlike stars/planets which are in GlobalNightSkyScene (rendered with camera at origin),
        // satellites are in GlobalScene (rendered with camera at its actual position).
        // So we must use the actual camera position for satellite direction calculation.
        if (nightSkyNode.satellites.renderTLEData && nightSkyNode.satellites.renderTLEData.satData) {
            // Restore camera position temporarily for satellite picking
            this.camera.position.copy(savedCameraPos);
            this.camera.updateMatrixWorld();

            const maxSatPixelDistance = 15;
            let closestSatDistance = maxSatPixelDistance;

            for (const satData of nightSkyNode.satellites.renderTLEData.satData) {
                if (!satData.visible || !satData.ecef || satData.invalidPosition || satData.tleFrameHidden) continue;

                // Project the rendered (apparent) position so the picker
                // hits the dot the user sees. ecefApparent equals ecef when
                // refraction is disabled.
                const satPos = (satData.ecefApparent || satData.ecef).clone();

                // Project satellite position to screen
                const projected = satPos.clone().project(this.camera);

                // Skip satellites behind the camera (outside NDC range)
                if (projected.z < -1 || projected.z > 1) continue;

                const [screenX, screenY] = toScreen(projected);

                const dx = screenX - mouseX;
                const dy = screenY - mouseY;
                const pixelDistance = Math.sqrt(dx * dx + dy * dy);

                if (pixelDistance >= closestSatDistance) continue;

                if (isSatelliteHiddenFromOverlay(savedCameraPos, satPos)) continue;

                closestSatDistance = pixelDistance;
                closestObject = {
                    type: 'satellite', screenX, screenY, point: satPos,
                    name: satData.name,
                    number: satData.number,
                    data: satData,
                    pixelDistance: pixelDistance,
                    angle: pixelDistance
                };
            }

            // Move camera back to origin for remaining celestial object checks (stars)
            this.camera.position.set(0, 0, 0);
            this.camera.updateMatrixWorld();
        }

        // Check stars (using pixel-based distance)
        if (nightSkyNode.starField && nightSkyNode.starField.commonNames) {
            const date = GlobalDateTimeNode.dateNow;
            const maxPixelDistance = 15;
            let closestStarDistance = maxPixelDistance;
            const refractApplies = refractionUniforms.uRefractionEnabled.value > 0.5;
            const refractOpts = refractApplies ? refractionOptsFromUniforms() : null;


            for (const HR in nightSkyNode.starField.commonNames) {
                const n = HR - 1;
                const starName = nightSkyNode.starField.commonNames[HR];
                
                const ra = nightSkyNode.starField.getStarRA(n);
                const dec = nightSkyNode.starField.getStarDEC(n);
                const mag = nightSkyNode.starField.getStarMagnitude(n);
                
                const pos = applyAnnualAberration(raDec2Celestial(ra, dec, 100), date);
                if (refractApplies) {
                    applyRefractionECI(pos, refractionUniforms.uZenithECI.value, refractOpts);
                }
                pos.applyMatrix4(nightSkyNode.celestialSphere.matrix);

                // Skip stars occluded by the Earth
                if (rayIntersectsEllipsoid(savedCameraPos, pos.clone().normalize())) continue;

                pos.project(this.camera);
                
                if (pos.z > -1 && pos.z < 1 && pos.x >= -1 && pos.x <= 1 && pos.y >= -1 && pos.y <= 1) {
                    const [screenX, screenY] = toScreen(pos);

                    const dx = screenX - mouseX;
                    const dy = screenY - mouseY;
                    const pixelDistance = Math.sqrt(dx * dx + dy * dy);
                    
                    if (pixelDistance < closestStarDistance) {
                        closestStarDistance = pixelDistance;
                        closestObject = {
                            type: 'star', screenX, screenY,
                            name: starName,
                            ra: ra,
                            dec: dec,
                            magnitude: mag,
                            pixelDistance: pixelDistance,
                            angle: pixelDistance
                        };
                    }
                }
            }
        }
        
        // Restore the camera's actual position
        this.camera.position.copy(savedCameraPos);
        this.camera.updateMatrixWorld();

        return closestObject;
    },

    // Mirror the track's GUI folder from the Contents menu at the click
    showTrackMenu(closestTrack, event) {
        console.log(`Found track near mouse: ${closestTrack.trackID}`);
        CustomManager.showTrackMenu(closestTrack, event.clientX, event.clientY);
    },

    tryGroundContextMenu(mouseX, mouseY) {
        if (!Sit.isCustom || !this.mouseEnabled || !this.camera || !mouseInRenderedView(this, mouseX, mouseY)) return false;
        if (!setRaycasterFromView(this.raycaster, this, mouseX, mouseY)) return false;
        // Omit the camera so roofs and walls in 3D tiles cannot replace the terrain hit.
        const hit = raycastLocalGround(this.raycaster);
        if (!hit) return false;
        CustomManager.showGroundContextMenu(mouseX, mouseY, hit.point, this.id, {throughObjects: true});
        return true;
    },

    // Wrapper: pick with the displayed camera orientation (see _refreshCursorFromMouse),
    // so right-clicking hits what is on screen — including the traverse object
    // when the render camera is tracking it.
    onContextMenu(event, mouseX, mouseY) {
        if (!mouseInRenderedView(this, mouseX, mouseY)) return;
        return withDisplayedCamera(this, () => this.onContextMenuInner(event, mouseX, mouseY));
    },

    onContextMenuInner(event, mouseX, mouseY) {
        // Prevent the default browser context menu
        event.preventDefault();
        event.stopPropagation();
        
        if (!this.mouseEnabled) return;

        // A control point gets its own menu before the track or ground behind it.
        // Deletion only happens when the user chooses Delete Point in that menu.
        if (showControlPointMenuAtEvent(event)) {
            return;
        }

        if (!this.camera || !mouseInViewOnly(this, mouseX, mouseY)) return;
        const pick = this.pickContextTarget(mouseX, mouseY);
        if (pick?.ground && this.dismissSceneEditors()) return;

        // Control points still own their menus. Over a line or the sky, retain
        // the track editing actions, including insertion at the current frame.
        if (Globals.editingTrack?.splineEditor?.enable) {
            this.raycaster.setFromCamera(screenToNDC(this, mouseX, mouseY), this.camera);
            const groundPoint = raycastLocalGround(this.raycaster, this.camera)?.point ?? null;
            if (!pick && groundPoint && this.dismissSceneEditors()) return;
            CustomManager.showTrackEditingMenu(mouseX, mouseY, groundPoint);
            return;
        }

        if (pick) this.openPickedMenu(pick, event, mouseX, mouseY);
    },

    openPickedMenu(pick, event, mouseX, mouseY) {
        if (pick.feature) return FeatureManager.showFeatureEditMenu(pick.feature, mouseX, mouseY, false, this);
        if (pick.track) return this.showTrackMenu(pick.track, event);
        if (pick.sky) return this.showCelestialObjectMenu(pick.sky, mouseX, mouseY);
        const groundPoint = pick.point;
        if (!pick.objectID) return CustomManager.showGroundContextMenu(mouseX, mouseY, groundPoint, this.id);

        const objectID = pick.supportId
            ? NodeMan.get(pick.objectID, false)?.editSupport?.(pick.supportId)?.id
            : pick.objectID;
        if (!objectID) return;
        console.log(`Found object: ${idForConsole(objectID)}`);
        // Check if this is a synthetic 3D building - if so, enter edit mode
        if (objectID.startsWith('synthBuilding_')) {
            const building = Synth3DManager.getBuilding(objectID);
            if (building) {
                console.log(`Right-clicked on synthetic building: ${objectID}, entering edit mode`);

                // First, exit edit mode on the currently edited building (if any)
                if (Globals.editingBuilding && Globals.editingBuilding !== building) {
                    console.log(`  Exiting edit mode on previous building: ${Globals.editingBuilding.buildingID}`);
                    Globals.editingBuilding.setEditMode(false);
                }

                // Enter edit mode (this will create handles and set up state)
                building.setEditMode(true);

                // Show the building edit menu at the mouse position (better UX than default position)
                // This will close the default-positioned menu created by setEditMode and show it at the cursor
                CustomManager.showBuildingEditingMenu(event.clientX, event.clientY, groundPoint);

                return; // Edit mode entered, we're done
            }
        }

        // Check if this is a synthetic cloud layer - if so, enter edit mode
        if (objectID.startsWith('synthClouds_')) {
            const clouds = Synth3DManager.getClouds(objectID);
            if (clouds) {
                console.log(`Right-clicked on synthetic clouds: ${objectID}, entering edit mode`);

                // First, exit edit mode on the currently edited clouds (if any)
                if (Globals.editingClouds && Globals.editingClouds !== clouds) {
                    console.log(`  Exiting edit mode on previous clouds: ${Globals.editingClouds.cloudsID}`);
                    Globals.editingClouds.setEditMode(false);
                }

                // Enter edit mode (this will create handles and set up state)
                clouds.setEditMode(true);

                // Show the clouds edit menu at the mouse position
                CustomManager.showCloudsEditingMenu(event.clientX, event.clientY, groundPoint);

                return; // Edit mode entered, we're done
            }
        }

        // Mirroring, edit-mode registration and placement all live in
        // showNodeEditMenu, so a menu opened from here and one opened when
        // an object is created from the ground menu are the same window in
        // the same place.
        CustomManager.showNodeEditMenu(
            NodeMan.get(objectID), event.clientX, event.clientY);
    },

    // A bare-ground click dismisses scene editing before offering Ground on
    // the next click. Use each panel's destroy hook to detach its widgets.
    dismissSceneEditors() {
        const bar = Globals.menuBar;
        const panels = [...(bar?.persistentMenus ?? [])].filter(menu =>
            menu._panelSlot === "track" || menu._panelSlot === "object" || menu === FeatureManager.editMenu);
        const editors = [Globals.editingBuilding, Globals.editingClouds, Globals.editingOverlay].filter(Boolean);
        if (!panels.length && !editors.length && !Globals.editingTrack && !CustomManager.editingObjectNodeId) return false;
        bar?.activeContextMenu?.destroy();
        if (Globals.editingTrack) exitTrackEditMode();
        for (const editor of editors) editor.setEditMode(false);
        for (const panel of panels) panel.destroy();
        if (CustomManager.editingObjectNodeId) CustomManager.clearEditingObject();
        setRenderOne(true);
        return true;
    },

    // Called with the displayed camera. Keep all editor and menu side effects on click.
    pickContextTarget(mouseX, mouseY) {
        const feature = FeatureManager.pickFeature(mouseX, mouseY, this);
        if (feature) return {kind: "Pin", feature, point: feature.featurePosition};
        // Helper to check if object or any parent has ignoreContextMenu
        const shouldIgnoreContextMenu = (obj) => {
            let current = obj;
            while (current) {
                if (current.userData?.ignoreContextMenu) return true;
                current = current.parent;
            }
            return false;
        };

        // Skip CNode3D objects whose position is driven from the same root
        // track as this view's camera — the camera is effectively coincident
        // with them so they shouldn't be pickable from inside.
        const cameraRootTrack = this.cameraNode ? findRootTrack(this.cameraNode) : null;
        const sharesCameraRootTrack = (obj) => {
            if (!cameraRootTrack) return false;
            const objectID = this.findObjectID(obj);
            if (!objectID) return false;
            const node = NodeMan.get(objectID, false);
            if (!node) return false;
            return findRootTrack(node) === cameraRootTrack;
        };

        // Skip objects the renderer would not have drawn last frame:
        // any ancestor with visible===false blocks rendering (mirrors
        // WebGLRenderer.projectObject), and Three.js's raycaster ignores
        // .visible entirely so we have to walk this ourselves.
        // Also consult the per-view _renderHiddenNodeIDs populated by
        // CustomSupport.preRenderUpdate — those nodes are hidden for the
        // render but their .visible is restored by postRenderUpdate
        // before the user's right-click event reaches us.
        const renderHiddenNodeIDs = this._renderHiddenNodeIDs;
        const wasRendered = (obj) => {
            let cur = obj;
            while (cur) {
                if (cur.visible === false) return false;
                cur = cur.parent;
            }
            if (renderHiddenNodeIDs && renderHiddenNodeIDs.size > 0) {
                const objectID = this.findObjectID(obj);
                if (objectID && renderHiddenNodeIDs.has(objectID)) return false;
            }
            return true;
        };

        // Filter out objects marked to ignore context menu (overlays, clouds, sprites),
        // objects locked to the camera's own position track, and anything not actually
        // rendered in this view.
        const intersects = intersectContextObjects(this, mouseX, mouseY, NodeMan, intersect =>
            !shouldIgnoreContextMenu(intersect.object)
            && !sharesCameraRootTrack(intersect.object)
            && wasRendered(intersect.object)
            && !isPointOccludedByGlobe(this.camera.position, intersect.point)
        );

        for (const {object, point, instanceId, ring} of intersects) {
            const objectID = this.findObjectID(object);
            if (!objectID) continue;
            const supportId = object.userData.supportIds?.[instanceId];
            const kind = objectID.startsWith("synthBuilding_") ? "Building" : "Object";
            const label = NodeMan.get(objectID, false)?.displayName;
            return {kind, objectID, point, supportId, label, ring};
        }
        const track = this.findClosestTrack(mouseX, mouseY);
        if (track) return {kind: "Track", track, point: track.point};
        const sky = this.findClosestCelestialObject(screenToNDC(this, mouseX, mouseY), mouseX, mouseY);
        if (sky) return {kind: sky.name, sky, point: sky.point};
        if (!Sit.isCustom || !intersects.length) return null;
        return {ground: true, point: intersects[0].point};
    },
};
