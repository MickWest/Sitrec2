import {commandModifier, wheelSteps} from "../GestureActions";
// CameraControls

import {Matrix4, Plane, Raycaster, Sphere, Vector2, Vector3} from "three";
import {degrees, f2m, radians, vdump} from "../utils";
import {ARROW_HEAD_DOT, clampAboveGround, DebugArrowAB, DebugSphere, getTilesPointBelow, intersectSurface, pointAbove, removeDebugArrow} from "../threeExt";
import {isUnplacedMeasurePoint, measureEndsTouching, separatedMeasurePoint} from "../MeasurementGeometry";
import {par} from "../par";
import {ECEFToLLAVD_radii} from "../LLA-ECEF-ENU";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {
	altitudeAboveSphere,
	altitudeHAE,
	earthCenterECEF,
	getAzElFromPositionAndForward,
	getLocalDownVector,
	getLocalEastVector,
	getLocalNorthVector,
	getLocalUpVector,
	pointOnSphereBelow,
} from "../SphericalMath";
import {Globals, NodeFactory, NodeMan, setRenderOne, Sit, UndoManager} from "../Globals";
import {cameraNode, selectedCameraIndex} from "../CameraContext";
import {CNodeControllerPTZUI} from "../nodes/CNodeControllerPTZUI";
import {requestCameraInputUpdate} from "../CameraInputUpdates";
import {intersectSphere2, V3} from "../threeUtils";
import {getCursorPositionFromTopView, getTopViewWithCursor, onDocumentMouseMove} from "../mouseMoveView";
import {isKeyHeld} from "../KeyBoardHandler";
import {isLocal} from "../configUtils"
import {getInteractionRouter, INTERACTION} from "../InteractionRouter";
import {isViewDisplayed, mouseToNDC, mouseToView, mouseInRenderedView, setRaycasterFromCamera, setRaycasterFromView, viewToNDC, withDisplayedCamera} from "../ViewUtils";
import {raycastLocalGround} from "../raycastGround";
import {CNodeMeasureAB, refreshVBMeasureVisibility} from "../nodes/CNodeLabels3D";
import {CNodePositionXYZ} from "../nodes/CNodePositionLLA";
import * as LAYER from "../LayerMasks";
import {isViewDragging} from "../DragResizeUtils";
import {fitViewSyncActive, fitViewSyncPan, fitViewSyncWheel} from "../FitViewSync";
import {fisheyeFor, fisheyeEquivalentFOVDeg, isFisheyeCamera, setFisheyeFov} from "../FisheyeProjection";
import {getPanoramaFrame, isPanoramicCamera, zoomPanorama} from "../PanoramicCamera";

// Recovery height when a WASD step goes below the loaded ground surface.
const WASD_EYE_HEIGHT = f2m(5);

const globalMeasureState = {
	startPoint: null,
	endPoint: null,
	vKeyWasHeld: false,
	bKeyWasHeld: false,
	undoStart: null,
	undoEnd: null,
	measureStart: null,
	measureEnd: null,
	measureArrow: null,
	displayStart: null,
	displayEnd: null,
};

// Undo snapshots hold BOTH ends: the press that places a measurement moves both, so its
// undo has to take both away again.
function measurePointsSnapshot(g) {
	return {start: g.startPoint.clone(), end: g.endPoint.clone()};
}

function restoreMeasurePoints(g, snapshot) {
	g.startPoint.copy(snapshot.start);
	g.endPoint.copy(snapshot.end);
}

const STATE = {
	NONE: -1,
	ROTATE: 0,				     // MIDDLE button - rotate the camera around the target
	DOLLY: 1,
	PAN: 2,						 // RIGHT button - pan the world around (also CMD + LEFT button)
	TOUCH_ROTATE: 3,
	TOUCH_PAN: 4,
	TOUCH_DOLLY_PAN: 5,
	TOUCH_DOLLY_ROTATE: 6,
	DRAG: 7,                     // LEFT button - drag the world around
	TOUCH_PINCH_ZOOM: 8,         // Two-finger pinch zoom gesture
	TOUCH_TWO_FINGER_ROTATE: 9,  // Two-finger rotation (one fixed, one moving)
	TOUCH_TILT: 10,              // Two-finger vertical drag for tilt/pitch
	SINGLE_TAP: 11,              // Single-finger tap (potential double-tap)
	DOUBLE_TAP_DRAG_ZOOM: 12,    // Double-tap-and-drag one-hand zoom
};

// A drag in a PTZ-driven view (the look view) changes the controller's angles.
// The camera refresh is queued for the next draw; what needs the controller's
// recalculateCascade is everything computed from the camera over the WHOLE sitch:
// lines of sight, ground tracks, angle graphs. In a long sitch that is far slower
// than a frame (23 minutes, 41,400 frames: about 200 ms, nearly all of it the LOS
// display), and doing it on every mouse move made the drag lag behind the mouse.
// So the drag defers it until the camera has not moved for this long.
const CASCADE_PAUSE_MS = 500;

const MIN_CAMERA_ELEVATION_DEGREES = -89;
const MAX_CAMERA_ELEVATION_DEGREES = 89;


class CameraMapControls {
	constructor(camera, canvas, view) {
		this.camera = camera;
		this.canvas = canvas;
		this.view = view;
		this.enableZoom = true;
		this.zoomSpeed = 1;
		this.rotateSpeed = 0.5;
		// The pivot for orbit and zoom: the point under the pointer at the last press or
		// wheel that found the ground, or one set by code (a focus track, an imported photo).
		// It starts at the ECEF origin, which is the center of the Earth and means "no pivot
		// yet" - see hasPivot().
		this.target = new Vector3()
		this.targetIsTerrain = false;

		// ===== GESTURE FEATURE FLAGS (Maps/Earth API compatibility) =====
		this.scrollGestures = true;       // Single-finger pan/drag
		this.zoomGestures = true;         // Pinch zoom, double-tap, two-finger tap, double-tap-drag
		this.rotateGestures = true;       // Two-finger rotation
		this.tiltGestures = true;         // Two-finger vertical drag for pitch/tilt

		// ===== ZOOM LIMITS =====
		this.minZoom = 0.01;
		this.maxZoom = 120;

		// ===== TILT LIMITS =====
		this.minTilt = 0;   // Nadir (looking straight down)
		this.maxTilt = 85;  // Maximum tilt angle in degrees

		// ===== DOUBLE-TAP TRACKING =====
		this.lastTapTime = 0;
		this.lastTapPos = new Vector2();
		this.tapThreshold = 300; // milliseconds for double-tap
		this.tapDistanceThreshold = 15; // pixels: max distance for second tap to count as double-tap

		// ===== TWO-FINGER GESTURE TRACKING =====
		this.touch1Start = new Vector2();
		this.touch2Start = new Vector2();
		this.touch1Prev = new Vector2();
		this.touch2Prev = new Vector2();
		this.gestureStartDistance = 0;    // distance between fingers at gesture start
		this.gestureStartAngle = 0;       // angle between fingers at gesture start
		this.gestureStartCentroid = new Vector2(); // center point between fingers

		// Active gesture flags (multiple can be true simultaneously)
		this.pinchActive = false;
		this.rotateActive = false;
		this.tiltActive = false;

		// Gesture discrimination thresholds
		this.scaleChangeThreshold = 10;   // pixels: if pinch motion > this, activate pinch
		this.rotationThreshold = 5;       // degrees: if rotation motion > this, activate rotation
		this.tiltThreshold = 15;          // pixels: if tilt motion > this, activate tilt

		this.pinchDistance = 0;
		this.lastPinchDistance = 0;

        const surface = e => mouseInRenderedView(this.view, e.clientX, e.clientY)
            ? {kind: INTERACTION.DRAG, zIndex: this.view.zIndex ?? 0} : null;
        this.unregisterInteraction = getInteractionRouter(this.canvas.ownerDocument).register({
            id: `camera:${this.view.id}`, model: this.view, profile: "camera", navigation: true, priority: 0,
            enabled: () => !isViewDragging && isViewDisplayed(this.view),
            valid: () => isViewDisplayed(this.view), hitTest: surface, hitSurface: surface,
            capture: () => this.canvas,
            begin: e => {
                if (e.resumed) this.lastTapTime = 0;
                this.view.onMouseDown?.(e, e.clientX, e.clientY);
                this.handleMouseDown(e);
            },
            move: e => this.handleMouseMove(e),
            end: (e, gesture) => {
                this.handleMouseUp(e, gesture.click);
                if (gesture.click) this.view.onMouseUp?.(e, e.clientX, e.clientY);
                else this.view.onMouseCancel?.(e);
            },
            cancel: e => { this.handlePointerCancel(e); this.view.onMouseCancel?.(e); },
            beginTouches: e => this.handleTouchStart(e),
            moveTouches: e => this.handleTouchMove(e),
            endTouches: e => this.handleTouchEnd(e),
            wheel: e => this.handleMouseWheel(e),
            shiftContextMenu: e => this.view.tryGroundContextMenu(e.clientX, e.clientY),
            contextMenu: e => this.view.onContextMenu?.(e, e.clientX, e.clientY),
            hover: e => {
                if (!e) return this.view.clearContextHint?.();
                this.view.onMouseMove?.(e, e.clientX, e.clientY);
                this.handleMouseMove(e);
            },
        });
        this.canvas.style.touchAction = "none";

		// Prevent iOS long-press selection menu
		this.canvas.addEventListener('selectstart', e => e.preventDefault(), { passive: false });
		this.canvas.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });

		this.mouseStart = new Vector2();
		this.mouseEnd = new Vector2();
		this.mouseDelta = new Vector2();

		this.button = 0

		this.state = STATE.NONE
		this.enabled = true;


		this.lastStartHitSphere = true;
		this.lastEndHitSphere = true;

		if (globalMeasureState.startPoint === null) {
			globalMeasureState.startPoint = V3();
			globalMeasureState.endPoint = V3();
		}
		if (NodeMan.exists("globalMeasureA")) {
			globalMeasureState.measureStart = NodeMan.get("globalMeasureA");
			globalMeasureState.measureEnd = NodeMan.get("globalMeasureB");
			globalMeasureState.measureArrow = NodeMan.get("globalMeasureArrow");
		} else {
			globalMeasureState.startPoint.set(0, 0, 0);
			globalMeasureState.endPoint.set(0, 0, 0);
			globalMeasureState.displayStart = null;
			globalMeasureState.displayEnd = null;
			globalMeasureState.measureStart = new CNodePositionXYZ({ id: "globalMeasureA", x: 0, y: 0, z: 0 });
			globalMeasureState.measureEnd = new CNodePositionXYZ({ id: "globalMeasureB", x: 0, y: 0, z: 0 });
			globalMeasureState.measureArrow = new CNodeMeasureAB(
				{
					id: "globalMeasureArrow",
					groupNode: "VBMeasureGroupNode",
					A: "globalMeasureA",
					B: "globalMeasureB",
					color: "#ffFFFF",
					text: "AB",
					showHeading: true,
					showCircle: true,
					alwaysVisible: true,
					unitType: "flexible",
					isVBMeasure: true,
					startHead: ARROW_HEAD_DOT,   // a dot at V, an arrowhead at B
					startHeadSize: 4,            // the dot's diameter on screen, in pixels
				}
			);
			// Not placed yet: nothing is drawn until an end is placed (setMeasureArrowShown).
			globalMeasureState.measureArrow.visible = false;
			globalMeasureState.measureArrow.group.visible = false;
		}


		this.justRotate = false; // set to make all three buttons rotate around the target

	}

	update() {

		// Tru just keeping the camera up vector to local up
		// this.fixUp(true);
		// maintained for backwards compatibility with other Three.js controls


		// The keyboard navigation below obeys `enabled` for the same reason the mouse
		// handlers do: everything that clears it (image-set export, feature editing,
		// point dragging, flood sim, ground overlays, synth clouds, and the look view's
		// own Free Look wiring) means "the user is not driving this camera right now".
		// The measure arrow is display upkeep, not navigation, so it always runs.
		if (this.enabled) {

			// zooming with the keyboard + and - keys
			const zoomSpeed = 0.03

			if (isKeyHeld("-")) {
				this.zoomBy(zoomSpeed)
			}
			// + key is actually the = key (shifted to +) on main keyboard
			// but the + key on the numeric keypad
			if (isKeyHeld("=") || isKeyHeld("+")) {
				this.zoomBy(-zoomSpeed)
			}

			// WASD walking controls with below-ground correction
			// Only active for Look views
			if (this.walksWithKeys()) {
				this.updateWASDWalking();
			}

			// Free Look: publish whatever the gestures have done to the camera back into
			// its position source. Here, rather than in each handler, because every
			// gesture — drag, orbit, pan, wheel, WASD, touch — lands here once per
			// rendered frame. No-op unless Free Look is on.
			this.view?.cameraNode?.syncFreeLookPosition?.();
		}

		this.updateMeasureArrow();

	}


	handleMouseWheel(event) {

		if (window.document.hasFocus() === false) {
			onDocumentMouseMove(event);
		}

		if (this.enabled === false || this.enableZoom === false || this.state !== STATE.NONE) return;
		if (!mouseInRenderedView(this.view, event.clientX, event.clientY)) return;

		event.preventDefault();

        // Shift-wheel may arrive on the horizontal axis. Ordinary horizontal
        // trackpad movement never becomes camera zoom.
		const wheelDelta = wheelSteps(event, {shiftHorizontal: true});
        if (wheelDelta === 0) return;

		// Ahead of the PTZ path: while a camera fit is being edited the wheel zooms the VIDEO, and
		// the look view follows because it is already synced to it. Zooming the camera instead
		// would change the very thing the fit is solving for.
		if (fitViewSyncActive(this.view)) {
			fitViewSyncWheel(this.view, event);
			return;
		}

		// Fisheye look view: the wheel zooms the fisheye FOV (zoomBy below), whatever
		// controller drives the camera. The pinhole fov is ignored by that render, and
		// the dolly/sphere-rotate paths below would move the camera instead of the field.
		if (isFisheyeCamera(this.camera) || isPanoramicCamera(this.camera)) {
			this.zoomBy(wheelDelta);
			setRenderOne(true);
			return;
		}

		// SHIFT+wheel is a FIELD OF VIEW change in every view, and the plain wheel is
		// that too wherever a PTZ controller is driving the camera. Under a PTZ controller
		// Shift therefore changes nothing; what it is for is the views whose plain wheel
		// MOVES the camera - the main view, and the look view while Free Look has
		// suspended the PTZ controller (getInteractivePTZController) - where it is the
		// only way to reach the field of view from the mouse.
		if (event.shiftKey || getInteractivePTZController(this.view.cameraNode) !== undefined) {
			this.zoomFovBy(wheelDelta);
			setRenderOne(true);
			return;
		}

		// Refresh this.target (and cursorSprite) from the current mouse position
		// so the zoom-toward-cursor anchor sphere below is sized to where the
		// mouse actually is, not to the last clicked point. onMouseMove no
		// longer keeps controls.target warm on hover.
		let pickedPivot = false;
		if (this.view && this.view._refreshCursorFromMouse) {
			pickedPivot = this.view._refreshCursorFromMouse(mouseToNDC(this.view, event.clientX, event.clientY),
				{mouseX: event.clientX, mouseY: event.clientY, wheel: true});
		}

		// Flat Earth rendering: zoomBy dollies straight toward the RENDERED
		// position of the point under the cursor, and moving along the cursor
		// ray keeps that point under the cursor by itself — the globe
		// sphere-rotate correction below assumes a spherical ground and would
		// apply a bogus rotation.
		// A picked point also stays fixed under a direct dolly, even off the globe.
		if (pickedPivot || Globals.flatEarthWarpPoint) {
			this.zoomBy(wheelDelta, !!pickedPivot?.track);
			setRenderOne(true);
			return;
		}

		const raycaster = new Raycaster();
		setRaycasterFromView(raycaster, this.view, event.clientX, event.clientY);

		const earthCenter = earthCenterECEF();
		const groundSphere = new Sphere(earthCenter.clone(), earthCenter.distanceTo(this.target));
		const hitBefore = new Vector3();
		const hasHit = intersectSphere2(raycaster.ray, groundSphere, hitBefore);

		this.zoomBy(wheelDelta);

		if (hasHit) {
			setRaycasterFromView(raycaster, this.view, event.clientX, event.clientY);
			const hitAfter = new Vector3();
			if (intersectSphere2(raycaster.ray, groundSphere, hitAfter)) {
				const originToBefore = hitBefore.clone().sub(earthCenter);
				const originToAfter = hitAfter.clone().sub(earthCenter);
				const rotationAxis = new Vector3().crossVectors(originToAfter, originToBefore).normalize();
				const cosAngle = originToAfter.dot(originToBefore) / (originToAfter.length() * originToBefore.length());
				const angle = Math.acos(Math.min(1, Math.max(-1, cosAngle)));

				if (!isNaN(angle) && angle > 0) {
					this.camera.position.sub(earthCenter);
					this.camera.rotateOnWorldAxis(rotationAxis, angle);
					this.camera.position.applyAxisAngle(rotationAxis, angle);
					this.camera.position.add(earthCenter);
					this.target.sub(earthCenter);
					this.target.applyAxisAngle(rotationAxis, angle);
					this.target.add(earthCenter);
					this.camera.updateMatrix();
					this.camera.updateMatrixWorld();
					const localUp = getLocalUpVector(this.camera.position);
					this.camera.up.copy(localUp);
				}
			}
		}

		setRenderOne(true);
	}

	// ===== HELPER METHODS FOR GESTURE CALCULATION =====

	calculateDistance(p1, p2) {
		const dx = p1.x - p2.x;
		const dy = p1.y - p2.y;
		return Math.sqrt(dx * dx + dy * dy);
	}

	calculateAngle(p1, p2) {
		const dx = p2.x - p1.x;
		const dy = p2.y - p1.y;
		return Math.atan2(dy, dx) * 180 / Math.PI;
	}

	calculateCentroid(p1, p2) {
		return new Vector2().addVectors(p1, p2).multiplyScalar(0.5);
	}

	calculateAngleDelta(angle1, angle2) {
		let delta = angle2 - angle1;
		// Normalize to [-180, 180]
		while (delta > 180) delta -= 360;
		while (delta < -180) delta += 360;
		return delta;
	}

	// ===== DIRECTIONAL MOTION ANALYSIS =====

	/**
	 * Analyzes two-finger motions along and perpendicular to the line between them.
	 * Returns an object with:
	 *   - pinchDelta: relative motion along the line (positive = fingers apart, negative = together)
	 *   - rotateDelta: opposing motions perpendicular to line (positive = CCW rotation)
	 *   - tiltDelta: matching motions perpendicular to line (positive = upward tilt)
	 */
	analyzeDirectionalMotion(touch1Curr, touch2Curr, touch1Prev, touch2Prev) {
		// Get line between fingers (from touch1 to touch2)
		const lineVector = touch2Curr.clone().sub(touch1Curr);
		const lineDir = lineVector.clone().normalize();

		// Perpendicular direction (rotated 90° counterclockwise)
		const perpDir = new Vector2(-lineDir.y, lineDir.x);

		// Current motions of each finger
		const motion1 = touch1Curr.clone().sub(touch1Prev);
		const motion2 = touch2Curr.clone().sub(touch2Prev);

		// Project motions onto line and perpendicular directions
		const motion1_parallel = lineDir.dot(motion1);  // Positive = moving away from touch2
		const motion2_parallel = lineDir.dot(motion2);  // Positive = moving toward touch1
		const motion1_perp = perpDir.dot(motion1);      // Perpendicular component
		const motion2_perp = perpDir.dot(motion2);      // Perpendicular component

		// PINCH ZOOM: relative motion along the line
		// Positive when fingers move apart, negative when moving together
		const pinchDelta = (motion1_parallel - motion2_parallel) * 0.5;

		// ROTATION: opposing motions perpendicular to the line
		// Positive for CCW rotation (touch1 moving CCW, touch2 moving CW relative to line)
		const rotateDelta = (motion1_perp - motion2_perp) * 0.5;

		// TILT: matching motions perpendicular to the line
		// Positive when both fingers move in the same perpendicular direction
		const tiltDelta = (motion1_perp + motion2_perp) * 0.5;

		return { pinchDelta, rotateDelta, tiltDelta };
	}

	// True when (clientX,clientY) is inside the owning view's header strip (UIBar). Used to
	// suppress double-tap-to-zoom when the user double-clicks the header — that toggles
	// fullscreen instead. Reads the bar's live rect, which is present even when the header is
	// hidden (opacity:0/pointerEvents:none), so it works in both pinned and hover-reveal states.
	pointInHeaderStrip(clientX, clientY) {
		const bar = this.view?.uiBar?.bar;
		if (!bar) return false;
		const r = bar.getBoundingClientRect();
		return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
	}

	// ===== SINGLE-FINGER TAP DETECTION =====

	handleSingleTap(event) {
		const currentTime = Date.now();
		const [x, y] = mouseToView(this.view, event.clientX, event.clientY);
		const currentPos = new Vector2(x, y);

		// Check if this could be a double-tap
		if (currentTime - this.lastTapTime < this.tapThreshold &&
			this.calculateDistance(currentPos, this.lastTapPos) < this.tapDistanceThreshold) {
			// It's a DOUBLE-TAP → zoom in
			if (this.zoomGestures && this.enableZoom) {
				this.zoomInAtPoint(event.clientX, event.clientY);
			}
		} else {
			// It's the first tap of a potential double-tap
			this.lastTapTime = currentTime;
			this.lastTapPos.copy(currentPos);
		}
	}

	zoomInAtPoint(clientX, clientY) {
		// Zoom in one level at the tap location (like Maps)
		const zoomFactor = 1.2;
		this.zoomBy(-0.4); // More conservative zoom in
		setRenderOne(true);
	}

	// ===== TWO-FINGER GESTURE HANDLING =====

	handleTouchStart(event) {
		if (!this.enabled) return;

		// Single finger - check for tap
		if (event.touches.length === 1) {
			const [x, y] = mouseToView(this.view, event.clientX, event.clientY);
			this.lastTapPos.set(x, y);
			return;
		}

		// Two-finger gesture start
		if (event.touches.length === 2) {
			event.preventDefault();

			const touch1 = new Vector2(event.touches[0].clientX, event.touches[0].clientY);
			const touch2 = new Vector2(event.touches[1].clientX, event.touches[1].clientY);

			this.touch1Start.copy(touch1);
			this.touch2Start.copy(touch2);
			this.touch1Prev.copy(touch1);
			this.touch2Prev.copy(touch2);

			// Store initial gesture parameters
			this.gestureStartDistance = this.calculateDistance(touch1, touch2);
			this.gestureStartAngle = this.calculateAngle(touch1, touch2);
			this.gestureStartCentroid = this.calculateCentroid(touch1, touch2);

			// Reset all gesture flags - will be set as thresholds are crossed in handleTouchMove
			this.pinchActive = false;
			this.rotateActive = false;
			this.tiltActive = false;
			this.state = STATE.NONE;

			setRenderOne(true);
		}
	}

	handleTouchMove(event) {
		if (!this.enabled || event.touches.length !== 2) return;

		event.preventDefault();

		const touch1Curr = new Vector2(event.touches[0].clientX, event.touches[0].clientY);
		const touch2Curr = new Vector2(event.touches[1].clientX, event.touches[1].clientY);

		// Analyze incremental motions from previous frame
		const incrementalMotion = this.analyzeDirectionalMotion(
			touch1Curr, touch2Curr, this.touch1Prev, this.touch2Prev
		);

		// DISCRIMINATE gestures using cumulative motion from START (one-time activation)
		// Once a gesture component exceeds its threshold, that gesture becomes active
		const totalMotion = this.analyzeDirectionalMotion(
			touch1Curr, touch2Curr, this.touch1Start, this.touch2Start
		);

		// Activate gestures as their thresholds are crossed
		if (!this.pinchActive && Math.abs(totalMotion.pinchDelta) > this.scaleChangeThreshold && this.zoomGestures) {
			this.pinchActive = true;
			this.state = STATE.TOUCH_PINCH_ZOOM;
			// Update zoom target to the point between the fingers
			this.updateTargetFromScreenPosition(this.gestureStartCentroid.x, this.gestureStartCentroid.y);
		}
		if (!this.rotateActive && Math.abs(totalMotion.rotateDelta) > this.rotationThreshold && this.rotateGestures) {
			this.rotateActive = true;
			this.state = STATE.TOUCH_TWO_FINGER_ROTATE;
			// Update rotation target to the point between the fingers
			this.updateTargetFromScreenPosition(this.gestureStartCentroid.x, this.gestureStartCentroid.y);
		}
		if (!this.tiltActive && Math.abs(totalMotion.tiltDelta) > this.tiltThreshold && this.tiltGestures) {
			this.tiltActive = true;
			this.state = STATE.TOUCH_TILT;
		}

		// APPLY all active gestures using incremental directional deltas from PREVIOUS frame
		if (this.pinchActive) {
			// PINCH ZOOM - relative motion along the finger line
			// Positive pinchDelta = fingers apart (zoom out), negative = together (zoom in)
			const zoomDelta = incrementalMotion.pinchDelta * 0.04;
			this.zoomBy(zoomDelta);
		}

		if (this.rotateActive) {
			// TWO-FINGER ROTATION - opposing perpendicular motions
			// Positive = CCW rotation of fingers
			const rotateAmount = incrementalMotion.rotateDelta * 0.5;
			this.rotateAroundPoint(this.gestureStartCentroid, rotateAmount);
		}

		if (this.tiltActive) {
			// TWO-FINGER VERTICAL DRAG for TILT/PITCH - matching perpendicular motions
			// Positive = both fingers moving upward (or same direction perpendicular to line)
			const tiltDelta = incrementalMotion.tiltDelta * 0.5;
			this.adjustTilt(tiltDelta);
		}

		// Update previous touch positions for next frame
		this.touch1Prev.copy(touch1Curr);
		this.touch2Prev.copy(touch2Curr);

		setRenderOne(true);
	}

	handleTouchEnd(event) {
		if (event.touches.length < 2) {
			// Reset all gesture flags
			this.pinchActive = false;
			this.rotateActive = false;
			this.tiltActive = false;
			this.state = STATE.NONE;
			this.gestureStartDistance = 0;
			this.gestureStartAngle = 0;
		}
	}

	// ===== GESTURE OPERATIONS =====

	/**
	 * Update this.target from screen coordinates by raycasting
	 * @param {number} clientX - Screen X coordinate
	 * @param {number} clientY - Screen Y coordinate
	 */
	updateTargetFromScreenPosition(clientX, clientY) {
		if (!this.view || !this.view.raycaster) {
			return; // Can't update target without view/raycaster
		}

		// Touch centroids use the same displayed projection and canvas bounds as
		// mouse picking, including sidebars, letterboxing and camera adjustments.
		if (!setRaycasterFromView(this.view.raycaster, this.view, clientX, clientY)) return;

		// Pass the camera so raycastLocalGround also considers Google 3D-tile
		// buildings (touch pivot lands on rooftops, matching the mouse path).
		const hit = withDisplayedCamera(this.view, camera => raycastLocalGround(this.view.raycaster, camera));
		if (hit) {
			this.target = hit.point;
			this.targetIsTerrain = hit.isTerrain;
		}
	}

	rotateAroundPoint(screenPoint, angle) {
		if (!this.rotateGestures) return;

		// For now, use the existing rotateLeft which rotates around the target
		// In a full implementation, would rotate around the focal point (ray from camera through screenPoint)
		this.rotateLeft(angle * Math.PI / 180);
	}

	adjustTilt(delta) {
		if (!this.tiltGestures) return;

		// This would adjust camera pitch/tilt
		// For now, simulate with rotateUp
		const tiltAmount = delta * 0.01;
		this.rotateUp(tiltAmount);
	}


	zoomScale(n, delta, speed, fraction) {
		const scale = Math.pow(fraction, speed * Math.abs(delta));
		if (delta < 0) {
			n *= scale;
		} else if (delta > 0) {
			n /= scale;
		}
		return n;
	}

	// Scale the camera's FIELD OF VIEW by one zoom step, leaving the camera where it is.
	// This is what the wheel does in the look view whenever a PTZ controller is driving
	// it, and what SHIFT+wheel does in any view.
	//
	// Written through the PTZ controller when the camera has one - INCLUDING one that
	// Free Look has suspended, which is why this uses getPTZController rather than
	// getInteractivePTZController. That controller owns fovUI, and the camera's
	// fovController re-reads fovUI every frame (Free Look suspends the pose sources, not
	// the FOV one - see CNodeCamera.applyControllers), so a write straight to camera.fov
	// would be undone on the next update.
	zoomFovBy(delta) {
		if (!this.zoomGestures || !this.enableZoom) return;

		const ptzControls = getPTZController(this.view.cameraNode);

		if (ptzControls !== undefined) {

			ptzControls.fov = this.zoomScale(ptzControls.fov, delta, 1.5, 0.95)

			// Apply zoom limits
			if (ptzControls.fov < this.minZoom) ptzControls.fov = this.minZoom;
			if (ptzControls.fov > this.maxZoom) ptzControls.fov = this.maxZoom;

			// the FOV UI node is also updated, It's a hidden UI element that remains for backwards compatibility.
			ptzControls.writeFOV?.();
			requestCameraInputUpdate(this.view.cameraNode);

		} else if (!this.view.cameraNode?.hasFOVController?.()) {

			// No PTZ controller, and nothing else writes this camera's fov per frame - the
			// main camera. So it is set straight on the camera; CNodeCamera.modSerialize
			// saves it from there.
			//
			// The guard is the whole point: a camera whose fov IS written every frame, by an
			// FOV controller reading a track or focal-length data, would overwrite this on the
			// next update. Such a field of view is a measurement, so the gesture is dropped
			// rather than fought - see CNodeCamera.hasFOVController.
			const camera = this.camera;
			let fov = this.zoomScale(camera.fov, delta, 1.5, 0.95)
			if (fov < this.minZoom) fov = this.minZoom;
			if (fov > this.maxZoom) fov = this.maxZoom;
			camera.fov = fov;
			camera.updateProjectionMatrix();
		}
	}

	zoomBy(delta, trackPivot = false) {
		if (!this.zoomGestures || !this.enableZoom) return;
		if (isPanoramicCamera(this.camera)) {
			zoomPanorama(this.zoomScale(1, delta, 1.5, 0.95), this.camera);
			return;
		}

		// While the fisheye is on, every zoom gesture on the look view (wheel, pinch,
		// keyboard) scales the fisheye FOV. Same per-step ratio as the PTZ fov zoom;
		// clamped to the projection's range by setFisheyeFov, slider follows via listen().
		if (isFisheyeCamera(this.camera)) {
			setFisheyeFov(this.zoomScale(fisheyeFor(this.camera).fov, delta, 1.5, 0.95), this.view.cameraNode?.cameraIndex);
			return;
		}

		const ptzControls = getInteractivePTZController(this.view.cameraNode);

		if (ptzControls !== undefined) {

			this.zoomFovBy(delta);

		} else {

			// The dolly moves the camera along the line to the pivot. With no pivot yet
			// (see hasPivot) that line goes to the center of the Earth, and one wheel step
			// on the sky moved the camera more than 1,000 km along it. So the zoom does
			// nothing until there is a pivot.
			if (!this.hasPivot()) return;

			// Flat Earth rendering note: this.target is the globe-space
			// (physics) point under the cursor, and dollying toward it in
			// globe space is still correct — the render-time camera warp
			// (FlatEarthScenario) maps the physical camera path C→target to
			// the on-screen path warp(C)→warp(target), and warp(target) is
			// exactly the pixel under the cursor. No flat-space anchor
			// conversion is needed here.
			var target2Camera = this.camera.position.clone().sub(this.target)
			var length = target2Camera.length()

			const next = this.zoomScale(length, delta, this.zoomSpeed, 0.95);
			// Keep the selected segment in front of the near plane, including
			// at the edge of the viewport. Never reverse an inward wheel step.
			if (trackPivot && next < length) {
				const forward = this.camera.getWorldDirection(new Vector3());
				const depth = -target2Camera.dot(forward);
				length = Math.max(next, length * Math.min(1, 1.1 * this.camera.near / Math.max(depth, 1e-9)));
			} else {
				length = next;
			}

			target2Camera.normalize().multiplyScalar(length)
			this.camera.position.copy(this.target).add(target2Camera)


			var toCamera = this.camera.position.clone().sub(this.target)


			// A bit patchy
			// the max distance to the target assumes the target is in a good position on the ground
			// then it's different for globe vs. terrain
			// globe we assume a large far distance, so we can see it all
			// and we use 2.5 earth radii, so we can see satellites on the other side
			// terrain Sitches just use the far distance, so they still clip out. Could be imporved.

			var maxDistance;
			if (Sit.useGlobe) {
				maxDistance = this.camera.far - 2.5 * Globals.equatorRadius;
			} else {
				maxDistance = this.camera.far / 2;
			}
			if (maxDistance > 0 && toCamera.length() > maxDistance) {
				toCamera.normalize().multiplyScalar(maxDistance).add(this.target)
				this.camera.position.copy(toCamera)
			}


			//this.fixUp() // fixup after zooming
		}
	}



	updateStateFromEvent(event) {
		switch (this.button) {
			case 0:
				// left button  = drag the world around
				this.state = STATE.DRAG;
				break;
			case 1:
				// center button = rotate camera about a point on the ground
				this.state = STATE.ROTATE;
				break;
			case 2:
				// right button = rotate camera without moving it
				this.state = STATE.PAN;
				break;
		}

		if (event.shiftKey) this.state = STATE.ROTATE;

		if (commandModifier(event)) this.state = STATE.PAN;

		// might also be forced to just rotate, like when focusing on a track
		if (this.justRotate) this.state = STATE.ROTATE;

		// if we have a PTZ UI controller, then all buttons just pan
		if (getInteractivePTZController(this.view.cameraNode) !== undefined) this.state = STATE.PAN;


	}

	handleMouseDown(event) {
		if (!this.enabled) {
			this.state = STATE.NONE
			return;
		}
		if (isViewDragging) return;
		if (!mouseInRenderedView(this.view, event.clientX, event.clientY)) return;
		//		console.log ("CameraMapControls Mouse DOWN, button = "+event.button)
		this.button = event.button;

		this.updateStateFromEvent(event)
		this.lastStartHitSphere = true;
		this.headingEdit = getInteractiveHeadingEditor(this.view.cameraNode);
		this.headingEdit?.beginViewDrag();
		this.lastEndHitSphere = true;
		const [x, y] = mouseToView(this.view, event.clientX, event.clientY)
		this.mouseStart.set(x, y);
		setRenderOne(true);
		if (this.view.showCursor) {
			this.view.cursorSprite.visible = true;
		}
		const cursorPos = this.view.cursorSprite.position.clone();
		const LLA = ECEFToLLAVD_radii(cursorPos);
		//		console.log("Cursor LLA: "+vdump(LLA));
		if (NodeMan.exists("cursorLLA")) {
			NodeMan.get("cursorLLA").changeLLA(LLA.x, LLA.y, LLA.z)
		} else {
			if (this.view.showCursor) {
				NodeFactory.create("LLALabel", {
					id: "cursorLLA", text: "Cursor LLA",
					lat: LLA.x, lon: LLA.y, alt: LLA.z, size: 12, offsetX: 20, offsetY: 25, centerX: 0, centerY: 0
				})
			}
		}



	}



	handleMouseUp(event, allowTap = true) {
		this.headingEdit?.endViewDrag();
		this.headingEdit = null;


		// if not paused, then removed the cursor's LLA label
		if (!par.paused) {
			NodeMan.disposeRemove("cursorLLA");
		}
		this.view.cursorSprite.visible = false;


		// Check for tap gesture (left button, minimal movement) before handling context menu
		if (allowTap && event.button === 0 && this.state === STATE.NONE) {
			// It was a tap gesture - check for double-tap zoom, UNLESS the tap landed on the
			// view's header strip (the UIBar). Double-clicking the header toggles fullscreen
			// (handled at the document level, onDocumentDoubleClick) and must NOT zoom/recenter
			// the camera. The strip is a thin absolute overlay that is a CHILD of the view div,
			// so its pointerups bubble (revealed) or pass through (hidden) to here either way.
			if (!this.pointInHeaderStrip(event.clientX, event.clientY)) {
				this.handleSingleTap(event);
			}
		}

		this.state = STATE.NONE
		if (!this.enabled) return;

		// dump a camera location to the console
		var p = this.camera.position.clone()
		const v = new Vector3();
		v.setFromMatrixColumn(this.camera.matrixWorld, 2);
		v.multiplyScalar(-1000)
		v.add(p)

		// console.log( "startCameraPosition:"+ vdump(this.camera.position,2,'[',']')+","
		// + "\nstartCameraTarget:"+vdump(v,2,'[',']'))
		//
		// const posLLA = ECEFToLLAVD_radii(this.camera.position)
		// const atLLA = ECEFToLLAVD_radii(v)
		//
		// console.log( "startCameraPositionLLA:"+ vdump(posLLA,6,'[',']')+","
		// 	+ "\nstartCameraTargetLLA:"+vdump(atLLA,6,'[',']')+",")



	}

    dispose() {
        this.unregisterInteraction?.();
        clearTimeout(this.cascadeTimer);
        this.cascadeTimer = null;
        this.cascadeNode = null;
    }

	// Recalculate `node`'s cascade once the drag pauses (see CASCADE_PAUSE_MS).
	deferCascade(node) {
		requestCameraInputUpdate(this.view.cameraNode);
		this.cascadeNode = node;
		clearTimeout(this.cascadeTimer);
		this.cascadeTimer = setTimeout(() => this.flushCascade(), CASCADE_PAUSE_MS);
	}

	flushCascade() {
		clearTimeout(this.cascadeTimer);
		this.cascadeTimer = null;
		const node = this.cascadeNode;
		this.cascadeNode = null;
		// not if the sitch changed meanwhile and the node went with it
		if (node && NodeMan.exists(node.id) && NodeMan.get(node.id) === node) {
			node.recalculateCascade();
			setRenderOne(true);
		}
	}

	handlePointerCancel(event) {
		this.headingEdit?.endViewDrag(true);
		this.headingEdit = null;
		// Handle pointer interruptions (e.g., browser gestures, context menus)
        if (this.view.cursorSprite) this.view.cursorSprite.visible = false;
		this.state = STATE.NONE;
	}

	// Freeze the picked altitude for the gesture, even if the object moves.
	pickedDragPlane() {
		return new Plane().setFromNormalAndCoplanarPoint(getLocalUpVector(this.target), this.target);
	}

	dragOnPickedPlane(plane) {
		const raycaster = new Raycaster();
		withDisplayedCamera(this.view, camera => {
			const rayAt = pointer => {
				setRaycasterFromCamera(raycaster, viewToNDC(this.view, pointer.x, pointer.y), camera);
				return raycaster.ray;
			};
			const from = rayAt(this.mouseStart).clone();
			const to = rayAt(this.mouseEnd);
			// Near the horizon a pixel can send a horizontal intersection
			// kilometres away. Check BOTH rays on each move. Below ten degrees
			// or on crossing, slide at the picked depth for the rest of the drag.
			const a = plane.normal.dot(from.direction), b = plane.normal.dot(to.direction);
			if (a * b <= 0 || Math.min(Math.abs(a), Math.abs(b)) < Math.sin(Math.PI / 18)) {
				plane.setFromNormalAndCoplanarPoint(from.direction, this.target);
			}
			const start = from.intersectPlane(plane, new Vector3());
			const end = to.intersectPlane(plane, new Vector3());
			if (!start || !end) return;
			this.camera.position.add(start.sub(end));
			this.camera.updateMatrixWorld();
		});
	}

	handleMouseMove(event) {
		if (!this.enabled) {
			this.state = STATE.NONE
			return;
		}
		if (isViewDragging) return;

		// Skip mouse move handling if we're in a touch gesture
		// Touch events trigger pointer events which we need to ignore during touch gestures
		if (this.state === STATE.TOUCH_PINCH_ZOOM ||
			this.state === STATE.TOUCH_TWO_FINGER_ROTATE ||
			this.state === STATE.TOUCH_TILT) {
			return;
		}

		// Check if mouse button is no longer pressed (e.g., released outside canvas)
		// event.buttons is a bitmask: 0 = no buttons, 1 = left, 2 = right, 4 = middle
		if (this.state !== STATE.NONE && event.buttons === 0) {
			this.state = STATE.NONE;
			return;
		}

		this.updateMeasureArrow();


		// debug trail of droppings if 'p' key is held
		// cursorSprite is calculated from a colliusion with the terrain model
		if (isKeyHeld('p') && isLocal) {
			const cursorPos = this.view.cursorSprite.position.clone();

			// Green sphere is the cursor position, which comes from a mouse ray intersection with the terrain
			DebugSphere("Mouse" + event.clientX * 1000 + event.clientY, cursorPos, 5, 0x00FF00)

			// check intersection with the terrain
			// red sphere should be 2.5m above the green sphere
			const groundPoint = pointAbove(cursorPos, 5)


			if (groundPoint !== null) {
				// Red sphere is simply 5 meters above the cursorpos
				DebugSphere("Mouse2" + event.clientX * 1000 + event.clientY, groundPoint, 5, 0xFF0000)

				// sample get the elevation at that point
				// and do a blue sphere based on that.

				const terrainNode = NodeMan.get("TerrainModel", false);
				if (terrainNode !== undefined) {
					const terrainHit = terrainNode.getPointBelow(cursorPos)
					// Blue sphere is the collision with the terrainmodel
					// allowing you so see differences between the model mesh (blue)
					// and the elevation map (red)
					DebugSphere("Mouse3" + event.clientX * 1000 + event.clientY, terrainHit, 5, 0x0000FF)
				}
			}


			setRenderOne(true);


		}

		if (this.state === STATE.NONE) return;
		//	console.log ("CameraMapControls Mouse MOVE, with non-zero state, enabled = "+this.enabled)
		this.updateStateFromEvent(event)

		setRenderOne(true);

		const [x, y] = mouseToView(this.view, event.clientX, event.clientY)
		this.mouseEnd.set(x, y);

		if (this.mouseStart.equals(this.mouseEnd)) {
			console.warn("mouse motion with no actual motion. Retina issues? ")
			return;
		}

		// Left drag during a camera fit pans the VIDEO, and the look view follows. Keyed off the
		// button rather than this.state, because updateStateFromEvent forces every button to
		// STATE.PAN whenever a PTZ controller is driving the camera — which, during a fit, it
		// always is. Middle and right keep their normal meaning, so the camera is still reachable.
		// Heading Editor authors the camera's pointing at this frame. It owns the
		// drag even when the camera-fit tool's video-framing sync is still on.
		if (this.button === 0 && !getInteractiveHeadingEditor(this.view.cameraNode) && fitViewSyncActive(this.view)) {
			fitViewSyncPan(this.view, this.mouseEnd.x - this.mouseStart.x, this.mouseEnd.y - this.mouseStart.y);
			// Consumed here, so the shared copy at the end of this handler is never reached.
			this.mouseStart.copy(this.mouseEnd);
			return;
		}

		if (this.state === STATE.DRAG && this.view._pickedDragPlane) {
			this.dragOnPickedPlane(this.view._pickedDragPlane);
			this.mouseStart.copy(this.mouseEnd);
			return;
		}

		//	this.mouseEnd.set( event.clientX, event.clientY );
		this.mouseDelta.subVectors(this.mouseEnd, this.mouseStart).multiplyScalar(this.rotateSpeed);

		//		console.log(x+","+y+","+vdump(this.mouseDelta))

		const ptzControls = getInteractivePTZController(this.view.cameraNode);


		var xAxis = new Vector3()
		var yAxis = new Vector3()
		var zAxis = new Vector3()

		var oldMatrix = this.camera.matrix.clone()
		var oldPosition = this.camera.position.clone()
		this.camera.matrix.extractBasis(xAxis, yAxis, zAxis)

		const oldUp = yAxis

		switch (this.state) {

			case STATE.PAN: // Rotate the camera about itself

				const dragHeight = isPanoramicCamera(this.camera) ? getPanoramaFrame(this.view).height : this.view.heightPx;
				const xRotate = 2 * Math.PI * this.mouseDelta.x / dragHeight / 4;
				const yRotate = 2 * Math.PI * this.mouseDelta.y / dragHeight / 4

				//				console.log("PAN: "+xRotate+","+yRotate)


				// if we have ptzControls in this view, then update them
				const headingEditor = getInteractiveHeadingEditor(this.view.cameraNode);
				if (headingEditor) {
					const dragFov = isPanoramicCamera(this.camera) ? getPanoramaFrame(this.view).vfov
						: (fisheyeEquivalentFOVDeg(this.camera) ?? this.camera.fov);
					headingEditor.dragView(-degrees(xRotate) * dragFov / 45, degrees(yRotate) * dragFov / 45);
					this.deferCascade(headingEditor);
				} else if (ptzControls !== undefined) {

					// Drag rate follows the field on screen: under the fisheye that is the
					// equivalent pinhole FOV (same degrees-per-pixel at the image centre),
					// not the ignored pinhole fov.
					const dragFov = isPanoramicCamera(this.camera) ? getPanoramaFrame(this.view).vfov : (fisheyeEquivalentFOVDeg(this.camera) ?? ptzControls.fov);

					if (ptzControls.satellite) {
						// Satellite mode: camera-local rotations via quaternion
						ptzControls.applySatelliteMouseDelta(xRotate, yRotate, dragFov, false);
					} else {
						// No wrap needed on az: its setter folds the angle back into
						// -180..180 (CNodeControllerAzElZoom), which is also what keeps
						// a 0-360 Pan slider reading 359.9 instead of -0.1.
						ptzControls.az -= degrees(xRotate) * dragFov / 45
						ptzControls.el += degrees(yRotate) * dragFov / 45

						if (ptzControls.el <= -89) ptzControls.el = -89
						if (ptzControls.el >= 89) ptzControls.el = 89
					}
					this.deferCascade(ptzControls);

				} else {

					this.camera.rotateY(xRotate);
					this.camera.rotateX(yRotate);

				}
				break;

			case STATE.ROTATE: // Rotate the camera about a point on the ground,

				// The classic rate (full view height of drag = 360°) was tuned for the
				// default 30° main-view FOV. On a telephoto view (e.g. a saved zoomed-in
				// main camera, or after leaving orthographic mode) a few pixels of drag
				// would sweep the entire visible field, so scale the rate down with FOV.
				// Wider-than-default views keep the classic rate (capped at 1).
				const orbitFovScale = Math.min(1, (this.camera.fov ?? 30) / 30);

				// use this.canvas.heightPx for both to keep it square
				this.rotateLeft(2 * Math.PI * this.mouseDelta.x / this.view.heightPx * orbitFovScale);

				//				console.log("Rotating up by "+(2 * Math.PI * this.mouseDelta.y / this.view.heightPx))
				this.rotateUp(2 * Math.PI * this.mouseDelta.y / this.view.heightPx * orbitFovScale);


				this.camera.updateMatrix()
				this.camera.updateMatrixWorld(true)
				this.camera.matrix.extractBasis(xAxis, yAxis, zAxis)

				// Prevent camera from tilting past horizontal
				// Check if camera's up basis still has a positive component along local up
				const localUpForTilt = getLocalUpVector(this.camera.position);
				if (!Sit.useGlobe && yAxis.dot(localUpForTilt) <= 0.01) {
					this.camera.position.copy(oldPosition)
					this.camera.quaternion.setFromRotationMatrix(oldMatrix);
					this.camera.updateMatrix()
					this.camera.updateMatrixWorld()
				}



				this.camera.matrix.extractBasis(xAxis, yAxis, zAxis)
				var pointInFront = this.camera.position.clone().sub(zAxis)


				// This lookAt was an attempt to fix the up vector after rotating,
				// but it causes other issues, so commented out for now. Needs more thought.
			//	this.camera.lookAt(pointInFront, oldUp)



				break;



			case STATE.DRAG: // LEFT BUTTON - DRAG THE WORLD AROUND
				// Dragging is done either on a local plane, or on the full globe
				// based on the value of useGlobe
				// if !useGlobe, then use the plane as before
				// if useGlobe then us the sphere, of this radius


				// make a plane at the target, perpendicular to local up
				// This is used for terrain dragging when not in globe mode
				const localUpAtTarget = getLocalUpVector(this.target);
				const dragPlaneDist = localUpAtTarget.dot(this.target);
				const dragPlane = new Plane(localUpAtTarget.clone().negate(), dragPlaneDist)

				const dragOrigin = earthCenterECEF();

				var dragSphere;
				//	if (this.useGlobe) {
				dragSphere = new Sphere(dragOrigin.clone(), dragOrigin.distanceTo(this.target))
				//	}


				// find intersection for start and end mouse positions
				const raycaster = new Raycaster();
				raycaster.layers.mask |= LAYER.MASK_MAIN | LAYER.MASK_LOOK;


				const startPointer = viewToNDC(this.view, this.mouseStart.x, this.mouseStart.y);
				const endPointer = viewToNDC(this.view, this.mouseEnd.x, this.mouseEnd.y);

				//				console.log(par.frame + ": STATE.DRAG: Start: "+vdump(startPointer)+" End: "+vdump(endPointer))

				if (startPointer.x === endPointer.x && startPointer.y === endPointer.y)
					console.log("Drag with no motion")

				// find the intersection of the start and end rays with the plane
				// then see how much they have moved
				// the positions returned will be relative to the camera

				var start3D = new Vector3();
				var end3D = new Vector3();

				withDisplayedCamera(this.view, camera => setRaycasterFromCamera(raycaster, startPointer, camera));
				let startHitSphere = false;
				if (this.targetIsTerrain && !this.useGlobe) {
					if (!raycaster.ray.intersectPlane(dragPlane, start3D)) break;
				} else {
					startHitSphere = intersectSphere2(raycaster.ray, dragSphere, start3D);
					if (!startHitSphere) {
						const toCamera = this.camera.position.clone().sub(dragOrigin).normalize();
						const tangentPlane = new Plane().setFromNormalAndCoplanarPoint(toCamera, dragSphere.center.clone().add(toCamera.multiplyScalar(dragSphere.radius)));
						if (!raycaster.ray.intersectPlane(tangentPlane, start3D)) break;
					}
				}
				withDisplayedCamera(this.view, camera => setRaycasterFromCamera(raycaster, endPointer, camera));
				let endHitSphere = false;
				if (this.targetIsTerrain && !this.useGlobe) {
					if (!raycaster.ray.intersectPlane(dragPlane, end3D)) break;
				} else {
					endHitSphere = intersectSphere2(raycaster.ray, dragSphere, end3D);
					if (!endHitSphere) {
						const toCamera = this.camera.position.clone().sub(dragOrigin).normalize();
						const tangentPlane = new Plane().setFromNormalAndCoplanarPoint(toCamera, dragSphere.center.clone().add(toCamera.multiplyScalar(dragSphere.radius)));
						if (!raycaster.ray.intersectPlane(tangentPlane, end3D)) break;
					}
				}

				//	DebugArrowAB("mouseMovePan",start3D,end3D,0x00ffff,true,GlobalScene)

				if (startHitSphere !== this.lastStartHitSphere || endHitSphere !== this.lastEndHitSphere) {
					this.lastStartHitSphere = startHitSphere;
					this.lastEndHitSphere = endHitSphere;
					this.mouseStart.copy(this.mouseEnd);
					break;
				}

				// Panning is like dragging the ground in one direction, which means we move the camera in the other direction
				// hence the .sub here

				//var delta3D = end3D.clone().sub(start3D)
				//this.camera.position.sub(delta3D)

				const origin = dragOrigin;
				const originToStart = start3D.clone().sub(origin)
				const originToEnd = end3D.clone().sub(origin)

				// we now have three points that define the plane of rotation
				// the origin, and the start and end point

				// calculate a vector perpendicular to the three
				const rotationCross = new Vector3().crossVectors(originToStart, originToEnd);
				const rotationCrossLength = rotationCross.length();
				if (rotationCrossLength === 0) break; // identical rays — nothing to rotate
				const rotationAxis = rotationCross.multiplyScalar(1 / rotationCrossLength);
				// find the angle we need to rotate:
				// atan2(|a×b|, a·b) rather than acos(a·b/(|a||b|)): these vectors are
				// ~6.4e6 m long and one drag step in a close-up view separates their
				// tips by centimetres, putting cos(angle) within double-precision
				// epsilon of 1.0 — acos then collapses to exactly 0 on many steps, the
				// rotation for those steps is lost, and a street-level view "barely
				// drags". The cross-product form resolves such tiny angles smoothly.
				const odot = originToStart.dot(originToEnd)
				const angle = -Math.atan2(rotationCrossLength, odot);

				// const rotationAxis = V3(0,1,0)
				// const angle = radians(1)


				// DebugArrow("rotationAxis", rotationAxis, origin,7000000, "#00FFFF")
				// DebugArrowAB("Start", origin, start3D,"#FF0000", true,GlobalScene)
				// DebugArrowAB("End", origin, end3D,"#00FF00", true,GlobalScene)


				this.camera.position.sub(origin) 						// make position relative to the globe orgin

				//				console.log("rotationAxis: "+vdump(rotationAxis)+" angle = "+angle)
				this.camera.rotateOnWorldAxis(rotationAxis, angle) 		// rotate the orientation only
				this.camera.position.applyAxisAngle(rotationAxis, angle) // rotate the position
				//				console.log("Camera position "+ vdump(this.camera.position))

				this.camera.position.add(origin) 						// position back to ECEF
				this.camera.updateMatrix();
				this.camera.updateMatrixWorld();

				// force up vector to be local up for camera
				//this.fixUp(true); // fixup after dragging

				const localUp = getLocalUpVector(this.camera.position)
				this.camera.up.copy(localUp) // force the up vector to be local up


				break;


		}

		// PTZ (and satellite mode) writes a clean camera orientation every frame,
		// including roll. fixUp's lookAt(pointInFront) would clobber that roll on
		// every mousemove, causing the view to alternate between rolled (RAF) and
		// un-rolled (mousemove) frames during a pan. Only fix up for non-PTZ cameras.
		if (getInteractivePTZController(this.view.cameraNode) === undefined) {
			this.fixUp() // fixup on any mouse move
		}

		this.mouseStart.copy(this.mouseEnd);

	}


	// The V/B measurement is drawn only while it is placed, and only in the views its own
	// toggles name (the ruler icon). node.visible carries "placed".
	setMeasureArrowShown(shown) {
		const arrow = globalMeasureState.measureArrow;
		if (!arrow || arrow.visible === shown) return;
		arrow.visible = shown;
		refreshVBMeasureVisibility();
		setRenderOne(true);
	}

	// An end dropped onto the other is held a foot from it; releasing the key there removes
	// the measurement. Returns true when it did.
	removeMeasureIfTouching() {
		const g = globalMeasureState;
		if (isUnplacedMeasurePoint(g.startPoint) || isUnplacedMeasurePoint(g.endPoint)) return false;
		if (!measureEndsTouching(g.startPoint, g.endPoint)) return false;
		g.startPoint.set(0, 0, 0);
		g.endPoint.set(0, 0, 0);
		return true;
	}

	refreshMeasureArrowVisuals() {
		const g = globalMeasureState;
		if (!NodeMan.exists("globalMeasureA")) return;

		const A = g.startPoint;
		const B = g.endPoint;

		// Not placed, or undone back to that: park both ends at the origin, as in a new sitch,
		// and draw no drop lines. The origin must not reach altitudeHAE (it returns NaN there),
		// and one NaN end makes alt_max NaN, which makes BOTH projected ends NaN.
		if (isUnplacedMeasurePoint(A) || isUnplacedMeasurePoint(B)) {
			A.set(0, 0, 0);
			B.set(0, 0, 0);
			g.measureStart.setXYZ(0, 0, 0);
			g.measureEnd.setXYZ(0, 0, 0);
			g.displayStart = V3(0, 0, 0);
			g.displayEnd = V3(0, 0, 0);
			removeDebugArrow("globalMeasureDownA");
			removeDebugArrow("globalMeasureDownB");
			this.setMeasureArrowShown(false);
			return;
		}
		this.setMeasureArrowShown(true);

		const alt_A = altitudeHAE(A);
		const alt_B = altitudeHAE(B);
		const alt_max = Math.max(alt_A, alt_B);

		const A2 = pointOnSphereBelow(A.clone(), alt_max);
		const B2 = pointOnSphereBelow(B.clone(), alt_max);

		g.measureStart.setXYZ(A2.x, A2.y, A2.z)
		g.measureEnd.setXYZ(B2.x, B2.y, B2.z)
		g.displayStart = A2.clone();
		g.displayEnd = B2.clone();

		const {group, layerMask} = g.measureArrow;
		DebugArrowAB("globalMeasureDownA", A2, A, 0x00FF00, true, group, 20, layerMask);
		DebugArrowAB("globalMeasureDownB", B2, B, 0xFF0000, true, group, 20, layerMask);

		// The measurement node read the position nodes in this frame's node update, before
		// this ran, so its label, arrows and circle are one frame behind. Ask for the next
		// frame: it also processes a key release at once, so the undo entry is in place
		// before the user can press Cmd+Z, instead of in whatever frame comes next.
		setRenderOne(true);
	}

	updateMeasureArrow() {
		if (!NodeMan.exists("globalMeasureA")) return;
		const g = globalMeasureState;

		// Saved sitches and chapters restore the position nodes directly. Pick up those
		// endpoints before moving either one, so the other end does not jump to stale state.
		// Ahead of the cursor test, so a loaded measurement shows before the mouse enters a view.
		const savedStart = g.measureStart.p(par.frame);
		const savedEnd = g.measureEnd.p(par.frame);
		if (!g.displayStart?.equals(savedStart)) {
			g.startPoint.copy(savedStart);
			g.displayStart = savedStart.clone();
		}
		if (!g.displayEnd?.equals(savedEnd)) {
			g.endPoint.copy(savedEnd);
			g.displayEnd = savedEnd.clone();
		}
		// A restored end that is NaN or null (a sitch saved while an end was NaN) parks the
		// measurement once, instead of showing "NaN" until a key is pressed.
		const startUnplaced = isUnplacedMeasurePoint(g.startPoint);
		const endUnplaced = isUnplacedMeasurePoint(g.endPoint);
		if ((startUnplaced || endUnplaced) && !(g.startPoint.lengthSq() === 0 && g.endPoint.lengthSq() === 0)) {
			this.refreshMeasureArrowVisuals();
		}
		this.setMeasureArrowShown(!startUnplaced && !endUnplaced);

		const topView = getTopViewWithCursor();
		if (topView !== this.view) {
			return;
		}

		const cursorPos = getCursorPositionFromTopView();
		const vHeld = isKeyHeld('v');
		const bHeld = isKeyHeld('b');

		let update = false;

		// Undo snapshots are taken on the first frame of a press, before anything moves.
		const placing = startUnplaced || endUnplaced;
		if (vHeld && !g.vKeyWasHeld) {
			g.undoStart = measurePointsSnapshot(g);
			g.undoStart.placing = placing;
			g.undoStart.description = placing ? "Place measurement" : "Move measure start point";
		}
		if (bHeld && !g.bKeyWasHeld) {
			g.undoEnd = measurePointsSnapshot(g);
			g.undoEnd.placing = placing;
			g.undoEnd.description = placing ? "Place measurement" : "Move measure end point";
		}

		if (cursorPos && (vHeld || bHeld)) {
			if (placing) {
				// With no measurement yet, the first press puts the held key's end under the
				// mouse and the other end a foot east of it, so a measurement with a length, a
				// heading and a circle appears at once. The held key then drags its own end.
				const other = separatedMeasurePoint(cursorPos, cursorPos);
				if (vHeld) {
					g.startPoint.copy(cursorPos);
					g.endPoint.copy(other);
				} else {
					g.endPoint.copy(cursorPos);
					g.startPoint.copy(other);
				}
			}
			// V moves the start and B the end. The ends never meet: a dragged end stops a
			// foot short of the other, horizontally, so the heading and the circle stay
			// defined after both ends are drawn at the higher end's altitude.
			if (vHeld) g.startPoint.copy(separatedMeasurePoint(cursorPos, g.endPoint));
			if (bHeld) g.endPoint.copy(separatedMeasurePoint(cursorPos, g.startPoint));
			update = true;
		}

		const self = this;
		const addUndo = (before) => {
			const after = measurePointsSnapshot(g);
			if (after.start.equals(before.start) && after.end.equals(before.end)) return;
			UndoManager.add({
				description: before.description,
				undo: () => { restoreMeasurePoints(g, before); self.refreshMeasureArrowVisuals(); },
				redo: () => { restoreMeasurePoints(g, after); self.refreshMeasureArrowVisuals(); }
			});
		};
		// Dropping an end of an EXISTING measurement onto the other end removes it. The press
		// that placed the measurement is exempt: a tap of V leaves a one-foot measurement at the
		// cursor, so a tap of B somewhere else then completes it.
		const release = (snapshot) => {
			if (!snapshot) return;
			if (!snapshot.placing && this.removeMeasureIfTouching()) {
				snapshot.description = "Remove measurement";
				update = true;
			}
			if (UndoManager) addUndo(snapshot);
		};
		if (!vHeld && g.vKeyWasHeld) {
			release(g.undoStart);
			g.undoStart = null;
		}
		if (!bHeld && g.bKeyWasHeld) {
			release(g.undoEnd);
			g.undoEnd = null;
		}
		g.vKeyWasHeld = vHeld;
		g.bKeyWasHeld = bHeld;

		if (update) {
			this.refreshMeasureArrowVisuals();
		}
	}

	// The position node of the camera this Look view shows.
	// Keys are global, and each shown Look pane runs these controls. Walk only the
	// selected camera, from the first shown pane that shows it, so that one key press
	// moves one camera once.
	walksWithKeys() {
		if (!this.view?.isLookView) return false;
		const panes = this.view.lookSystem?.views;
		if (!panes) return true;
		const selected = selectedCameraIndex();
		return panes.find(pane => pane.visible && pane._effectivelyVisible !== false
			&& (pane.cameraNode?.cameraIndex ?? 1) === selected) === this.view;
	}

	walkedPosition() {
		return cameraNode("fixedCameraPosition", this.view.cameraNode?.cameraIndex ?? 1);
	}

	updateWASDWalking() {
		// WASD moves horizontally; Page Up/Down changes altitude at the same speed.

		let moveForward = 0;
		let moveRight = 0;
		let moveUp = 0;

		// Check WASD keys
		if (isKeyHeld('w')) moveForward += 1;
		if (isKeyHeld('s')) moveForward -= 1;
		if (isKeyHeld('d')) moveRight += 1;
		if (isKeyHeld('a')) moveRight -= 1;
		if (isKeyHeld('PageUp')) moveUp += 1;
		if (isKeyHeld('PageDown')) moveUp -= 1;

		// If no movement, return early
		if (moveForward === 0 && moveRight === 0 && moveUp === 0) return;

		// Determine speed based on Shift key
		const normalSpeed = 10.0;  // meters per second
		const fastSpeed = 50.0;   // meters per second with Shift
		const isShiftHeld = isKeyHeld('Shift');
		const speed = isShiftHeld ? fastSpeed : normalSpeed;

		// Frame time (assuming 60fps as default, or use actual delta time if available)
		const deltaTime = 1 / 60;
		const moveDistance = speed * deltaTime;

		// Get current camera position
		const currentPos = this.camera.position.clone();
		const localUp = getLocalUpVector(currentPos);

		// Get camera forward and right vectors
		// Forward is the camera's looking direction projected onto the horizontal plane
		const cameraForward = new Vector3();
		this.camera.getWorldDirection(cameraForward);

		// Project forward vector onto horizontal plane (perpendicular to local up)
		const forwardHorizontal = cameraForward.clone().sub(
			localUp.clone().multiplyScalar(cameraForward.dot(localUp))
		);

		// When looking almost straight up or down the horizontal projection is
		// near-zero; normalizing it would produce NaN and fling the camera off the
		// planet. Skip horizontal movement, but still allow altitude adjustments.
		if (forwardHorizontal.lengthSq() < 1e-6) {
			if (moveUp === 0) return;
			moveForward = moveRight = 0;
		}
		forwardHorizontal.normalize();

		// Right vector is perpendicular to both up and forward
		const rightHorizontal = new Vector3().crossVectors(localUp, forwardHorizontal).normalize().negate();

		// Calculate movement in the camera's local horizontal plane and vertical.
		const movement = new Vector3();
		movement.add(forwardHorizontal.multiplyScalar(moveForward * moveDistance));
		movement.add(rightHorizontal.multiplyScalar(moveRight * moveDistance));
		movement.addScaledVector(localUp, moveUp * moveDistance);

		// The target after this step.
		const newPos = currentPos.add(movement);

		if (moveUp !== 0) {
			// Explicit altitude changes must bypass the walker's ground snap. Free Look
			// also needs the camera moved directly because its controllers are suspended.
			if (this.view.cameraNode?.freeLook) {
				this.camera.position.copy(newPos);
				this.camera.updateMatrix();
				this.camera.updateMatrixWorld();
			}
			const fixedCamera = this.walkedPosition();
			if (fixedCamera) {
				const lla = ECEFToLLAVD_radii(newPos);
				const altitude = fixedCamera.agl
					? fixedCamera.getAltitude() + moveUp * moveDistance
					: lla.z - meanSeaLevelOffset(lla.x, lla.y);
				fixedCamera.setLLA(lla.x, lla.y, altitude);
			}
			setRenderOne(true);
			return;
		}

		// Keep the chosen altitude unless the step goes beneath the loaded surface.
		// Use the rendered tiles, not the elevation map, which can disagree with them.
		const tileGround = getTilesPointBelow(newPos);
		const upAtGround = tileGround !== null ? getLocalUpVector(tileGround) : null;
		const belowGround = tileGround !== null
			&& newPos.clone().sub(tileGround).dot(upAtGround) < 0;

		// Free Look walks the CAMERA. Normally WASD writes the step into the position
		// node and the position controller carries it to the camera on the next update,
		// but Free Look suspends that controller (see CNodeCamera.applyControllers), so
		// a write there would move nothing. The direction of travel is simply reversed:
		// step the camera here, and syncFreeLookPosition() — called right after this, in
		// update() — publishes the result back to the position node.
		if (this.view.cameraNode?.freeLook) {
			if (belowGround) {
				this.camera.position.copy(tileGround.add(upAtGround.multiplyScalar(WASD_EYE_HEIGHT)));
			} else {
				this.camera.position.copy(newPos);
			}
			this.camera.updateMatrix();
			this.camera.updateMatrixWorld();
			setRenderOne(true);
			return;
		}

		// Only the custom sitch and the model inspector have a fixedCameraPosition node. In the
		// other sitches this walker has nothing to move. (The old Night Sky sitch has its own WASD
		// handler, CNodeControllerManualPosition.)
		const fixedCamera = this.walkedPosition();
		if (!fixedCamera) return;

		if (fixedCamera.agl) {
			// AGL camera: just move horizontally and let recalculate() hold it the
			// user's AGL height above the ground — which, via _aglGroundPoint, is now
			// the same 3D-tile surface the absolute-altitude branch snaps to.
			fixedCamera.setFromECEF(newPos);
		} else if (belowGround) {
			// Recover to 5 ft above the tile surface only after going below it.
			// getTilesPointBelow returns the tile hit nearest the elevation-map ground,
			// so the walker follows the street rather than climbing onto a roof/tree
			// canopy or dropping through to a sub-building floor.
			const eye = tileGround.add(upAtGround.multiplyScalar(WASD_EYE_HEIGHT));
			const lla = ECEFToLLAVD_radii(eye);
			// setLLA wants MSL altitude; ECEFToLLAVD_radii returns HAE (h = H + N).
			const altMSL = lla.z - meanSeaLevelOffset(lla.x, lla.y);
			fixedCamera.setLLA(lla.x, lla.y, altMSL);
		} else {
			// Already above ground, or no loaded tile below: keep the current MSL altitude. We
			// deliberately do NOT fall back to the elevation map here — and never
			// re-anchor via getPointBelow(), which returns a bogus point on an
			// unloaded tile and once flung the camera into the ocean.
			fixedCamera.setFromECEF(newPos);
		}

		// Trigger re-render
		setRenderOne(true);
	}

	fixUp(force = false) {
		// if we are close to the ground, and not looking up more than 45 degrees
		// then we want to keep the camera up vector to local up
		var xAxis = new Vector3()
		var yAxis = new Vector3()
		var zAxis = new Vector3()
		this.camera.updateMatrix();
		this.camera.matrix.extractBasis(xAxis, yAxis, zAxis)
		const up = getLocalUpVector(this.camera.position)
		const alt = altitudeAboveSphere(this.camera.position);
		if (alt < 100000 || force) {
			const upAngle = degrees(up.angleTo(xAxis))
			if (upAngle > 45) {

				if (force) {
					//			console.log("Forcing up vector to local up")
					this.camera.up.copy(up)
				} else {
					//			console.log("Lerping towards local up")
					this.camera.up.lerp(up, 0.05);
				}
				var pointInFront = this.camera.position.clone().sub(zAxis)
				this.camera.lookAt(pointInFront);
				this.camera.updateMatrix();
				this.camera.updateMatrixWorld();
			}
		}

	}


	// fix the heading of the camera to the given heading
	fixHeading(heading) {

		// from the camera's matrix, calculate pan, tilt, and roll
		// then set the pan to the heading
		// and recalculate the matrix

		// calculate tilt from the camera's matrix
		// FIXED: Use camera.getWorldDirection() which correctly negates Z for cameras
		const camFwdForAzEl = new Vector3();
		this.camera.getWorldDirection(camFwdForAzEl);
		const [az, el] = getAzElFromPositionAndForward(this.camera.position, camFwdForAzEl)


		// decide what tyoe of rotation to do
		// if the camera's forward vector instersect the ground, then we can just rotate the camera
		// about that point

		const camPos = this.camera.position.clone()
		const camFwd = new Vector3();
		this.camera.getWorldDirection(camFwd);

		const ground = intersectSurface(camPos, camFwd);


		if (ground) {

			// console.log("Rotate about ground to " + heading + " from az,el = " + az + "," + el)

			// get the up vector at the ground point
			const groundUp = getLocalUpVector(ground)

			// find angle needed to rotate the camera to the heading
			const angle = radians(heading - az);

			// rotate the camera about the ground up vector
			this.camera.position.sub(ground)
			this.camera.position.applyAxisAngle(groundUp, - angle)
			this.camera.position.add(ground)
			this.camera.up.copy(groundUp)
			this.camera.lookAt(ground);

			this.camera.updateMatrix();

		} else {


			// just set pan/az to the heading, roll to zero, and recalculate the matrix

			console.log("Fixing heading to " + heading + " from az,el = " + az + "," + el)


			let fwd = getLocalNorthVector(this.camera.position);
			let right = getLocalEastVector(this.camera.position);
			let up = getLocalUpVector(this.camera.position);
			fwd.applyAxisAngle(right, radians(el))
			fwd.applyAxisAngle(up, -radians(heading))

			fwd.add(this.camera.position);
			this.camera.up = up;
			this.camera.lookAt(fwd)
		}

	}


	// False until something sets this.target.
	//
	// A press or a wheel step refreshes this.target only when its ray finds the ground, so
	// one on the sky keeps the earlier pivot. Until the first that finds the ground, the
	// pivot is still the ECEF origin, which is the center of the Earth. That point is never
	// a pivot that the user chose, so the orbit and the zoom must not use it.
	hasPivot() {
		return this.target.lengthSq() !== 0;
	}

	// The point that rotateLeft and rotateUp turn the camera about.
	//
	// An orbit about the center of the Earth moved the camera hundreds of kilometers for a
	// short vertical drag. The horizontal part of the drag did nothing, because the local
	// up vector of the origin has no length. With no pivot yet, the camera turns in place.
	orbitPivot() {
		return this.hasPivot() ? this.target : this.camera.position.clone();
	}

	// rotate the camera around the target, so we rotate
	rotateLeft(angle) {
		const pivot = this.orbitPivot();
		this.camera.position.sub(pivot) // make relative to the pivot
		//const up = new Vector3(0,1,0)
		const up = getLocalUpVector(pivot)
		this.camera.position.applyAxisAngle(up, -angle) // rotate around origin (around pivot)
		this.camera.position.add(pivot) // back into world space
		this.camera.rotateOnWorldAxis(up, -angle) // rotate the camere as well, so target stays in same spot

	}

	// given the camera position and forward vector, how far is is from vertically down
	getVerticalAngleDegrees() {
		const down = getLocalDownVector(this.camera.position)
		const lookVector = new Vector3();
		this.camera.getWorldDirection(lookVector);
		return degrees(down.angleTo(lookVector))
	}

	// rotate the camera around the target, so we rotate
	rotateUp(angle) {

		const downAngleStart = this.getVerticalAngleDegrees();
		const targetElevation = downAngleStart - degrees(angle) - 90;
		const clampedElevation = Math.max(MIN_CAMERA_ELEVATION_DEGREES, Math.min(MAX_CAMERA_ELEVATION_DEGREES, targetElevation));
		angle = radians(downAngleStart - (clampedElevation + 90));
		if (Math.abs(angle) < 0.000001) return;

		if (Math.abs(angle) > 0.0001) {
//			console.log("rotateUp: angle=" + degrees(angle).toFixed(2) + " downAngleStart=" + downAngleStart.toFixed(2) + " maxTilt=" + this.maxTilt);
		}

		const pivot = this.orbitPivot();
		this.camera.position.sub(pivot) // make relative to the pivot
		// need to get the local right vector
		var rotationMatrix = new Matrix4().extractRotation(this.camera.matrixWorld);
		var right = new Vector3(1, 0, 0).applyMatrix4(rotationMatrix).normalize();

		this.camera.position.applyAxisAngle(right, -angle) // rotate around origin (around pivot)
		this.camera.position.add(pivot) // back into world space

		this.camera.rotateOnWorldAxis(right, -angle) // rotate the camere as well, so target stays in same spot

		// just don't let it go underground — against the VISIBLE ground, so orbiting
		// near street level under Google 3D tiles neither sinks the camera through the
		// rendered surface nor floats it above one. Once per mouse move, so the tile
		// query it can cost is not on any bulk path.
		this.camera.position.copy(clampAboveGround(this.camera.position, 1, true));


	}



}

// The PTZ controller that MOUSE AND TOUCH GESTURES should drive, if any.
//
// Free Look suspends every computed controller on the camera (see
// CNodeCamera.applyControllers), so while it is on the gestures must fall through
// to the plain main-camera set - left drag moves the world, middle orbits, right
// looks around, the wheel dollies - rather than the PTZ pan/zoom ones, which would
// write az/el/fov into a controller that is no longer being applied.
//
// Kept separate from getPTZController() rather than folded into it, because that
// function's other callers want the controller object itself whether or not it is
// currently driving anything: SitNightSky's URL save/restore reads and writes its
// az/el/fov and asserts it is present.
function getInteractivePTZController(cameraNode) {
	if (NodeMan.get(cameraNode).freeLook) return undefined;
	return getPTZController(cameraNode);
}

function getInteractiveHeadingEditor(cameraNode) {
	const node = NodeMan.get(cameraNode);
	if (node.freeLook) return undefined;
	const editor = node.headingEditor ?? (node.id === "lookCamera" ? NodeMan.get("headingEditor", false) : undefined);
	return editor?.isActive() ? editor : undefined;
}

export function getPTZController(cameraNode) {

	cameraNode = NodeMan.get(cameraNode);

	// given the camera node, find the PTZ controller in the inputs
	// by inspecting the type of the input
	// then return the controller
	// if not found, return undefined
	//
	for (const key in cameraNode.inputs) {
		const input = cameraNode.inputs[key];
		// is it a CNodeControllerPTZ
		if (input instanceof CNodeControllerPTZUI) {
			return input;
		}
	}
	return undefined;

}



export { CameraMapControls };
