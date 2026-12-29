import {routeNativeKeys} from "../NativeKeyRouting";
import {registerSurfaceInteraction} from "../SurfaceInteraction";
import {pointerHitRadius} from "../HandleStyle";
import {par} from "../par";
import {GlobalDateTimeNode, markSitchDirty, NodeMan, setRenderOne, Sit} from "../Globals";
import {CNode} from "./CNode";
import {getControlsContainer} from "../PageStructure";
import {EventManager} from "../CEventManager";
import {KeyframeRegistry} from "../CKeyframeRegistry";
import {timeAxis} from "../timeline/TimeAxis";
import {drawCoverage, statusRuns, videoCoverage} from "../timeline/Coverage";
import {clipRange, clipStart, playbackVideoGaps, videoColor, videoViews} from "../VideoTiming";
import {lastSitFrame} from "../UpdateSitFrames";
import {CValueBox} from "../CValueBox";
import {TimelineMarkers} from "../TimelineMarkers";
import {markerDisplayName, resetInOut, showTimelineMenu} from "../TimelineMenu";

// The thumb of the range input is the playhead. The browser draws it and has no
// API for its size; 16 px is the Chrome default. Its center moves from half a
// thumb inside the left edge of the input to half a thumb inside the right edge.
const THUMB_WIDTH = 16;
// The playhead also takes a press this near to the side of its thumb.
const THUMB_GUARD = 3;
// The In and Out handles and the marker flags are in this band at the top of the
// bar, and they take a press there. Below the band, the playhead takes a press
// on its thumb, so a mark that the thumb covers can only be reached in the band.
const HANDLE_BAND_HEIGHT = 7;

export class CNodeFrameSlider extends CNode {
    constructor(v) {
        super(v);
        this.sliderContainer = null;
        this.sliderDiv = null;
        this.sliderInput = null;
        this.playPauseButton = null;
        this.startButton = null;
        this.endButton = null;
        this.frameAdvanceButton = null;
        this.frameBackButton = null;
        this.fastForwardButton = null;
        this.fastRewindButton = null;
        this.pinButton = null;
        this.audioButton = null;
        this.frameDisplayBox = null;

        this.pinned = false;
        this.advanceHeld = false;
        this.backHeld = false;
        this.advanceHoldFrames = 0;
        this.backHoldFrames = 0;
        this.holdThreshold = 10; // Number of frames the button needs to be held before starting repeated actions
        this.fadeOutTimer = null;

        // Dragging state for A and B limits
        this.draggingALimit = false;
        this.draggingBLimit = false;
        this.hoveringALimit = false;
        this.hoveringBLimit = false;
        this.dragThreshold = 10; // Pixels within which we can grab a limit line

        // Hover state for continuous frame display updates
        this.isHoveringSlider = false;
        this.lastDisplayedFrame = null;

        // Track state for canvas redraw optimization
        this.lastCanvasWidth = 0;
        this.lastCanvasHeight = 0;
        this.lastAFrame = -1;
        this.lastBFrame = -1;
        this.lastHoveringALimit = false;
        this.lastHoveringBLimit = false;
        this.lastDraggingALimit = false;
        this.lastDraggingBLimit = false;
        this.needsCanvasRedraw = true;

        this.statusOverlay = null;
        this.statusOverlayOffset = 2;
        this.coverage = new Map();

        // Keyframe-marker state. Yellow diamonds are drawn at frames
        // published by the KeyframeRegistry, and hovering or clicking one
        // navigates to that frame. Hover state is tracked so the cursor
        // changes and the canvas can capture the click (otherwise the
        // range input below would consume it and snap to a nearby pixel).
        this.keyframeFrames = [];
        this.lastKeyframeSignature = "";
        this.hoveringKeyframe = null;
        this.lastHoveringKeyframe = null;
        // One-shot frame to snap to on the first 'input' tick after a
        // mousedown that landed near a keyframe diamond or a marker flag.
        // Null otherwise.
        this.pendingKeyframeSnap = null;

        // Timeline markers (TimelineMarkers): cyan flags along the top of the
        // strip. Clicking a flag jumps to it; the right-click menu edits them.
        this.markerFrames = [];
        this.lastMarkerVersion = -1;
        this.hoveringMarker = null;
        this.lastHoveringMarker = null;

        this.setupFrameSlider();
    }

    // Mouse/touch position relative to the canvas. Shared by every
    // pointer handler in this class so canvas-relative coords are
    // computed in exactly one place.
    getMousePos(event) {
        const rect = this.canvas.getBoundingClientRect();
        const clientX = event.clientX !== undefined ? event.clientX : (event.touches && event.touches[0] ? event.touches[0].clientX : 0);
        const clientY = event.clientY !== undefined ? event.clientY : (event.touches && event.touches[0] ? event.touches[0].clientY : 0);
        return {x: clientX - rect.left, y: clientY - rect.top};
    }

    // No-op-guarded write so we only schedule a redraw when the hovered
    // keyframe actually changed. Called from both mousemove paths.
    setHoveredKeyframe(nearKF) {
        if (this.hoveringKeyframe === nearKF) return;
        this.hoveringKeyframe = nearKF;
        this.needsCanvasRedraw = true;
    }

    setHoveredMarker(frame) {
        if (this.hoveringMarker === frame) return;
        this.hoveringMarker = frame;
        this.needsCanvasRedraw = true;
    }

    // A function that gives the canvas x of a frame: the x of the center of the
    // playhead thumb when the playhead is on that frame. All the marks on the bar
    // are drawn and hit-tested with this mapping, so a mark is at the center of the
    // thumb when the playhead is on its frame. The canvas and the range input have
    // the same parent, so the offsets of the input are canvas coordinates.
    // Make one mapper for a loop over many frames: it reads the layout once.
    frameMapper() {
        const {start, travel, lastFrame} = this.thumbTravel();
        const axis = this.axis;
        return axis ? frame => start + travel * axis.display(frame) / axis.length
            : frame => start + travel * frame / lastFrame;
    }

    // Canvas x of the thumb center at frame 0, how far it moves to the last frame,
    // and the number of that frame (at least 1, so a sitch of one frame can divide by it).
    thumbTravel() {
        return {
            start: this.sliderInput.offsetLeft + THUMB_WIDTH / 2,
            travel: this.sliderInput.offsetWidth - THUMB_WIDTH,
            lastFrame: Math.max(1, lastSitFrame()),
        };
    }

    // Canvas x of a frame, and the frame at a canvas x.
    frameToCanvasX(frame) {
        return this.frameMapper()(frame);
    }

    canvasXToFrame(x) {
        const {start, travel, lastFrame} = this.thumbTravel();
        const t = (x - start) / Math.max(1, travel);
        return Math.max(0, Math.min(lastSitFrame(), Math.round(this.axis ? this.axis.frame(t * this.axis.length) : t * lastFrame)));
    }

    // True when the pointer is over the playhead thumb, or within `guard` pixels of its side.
    overThumb(mouseX, guard = 0) {
        return Math.abs(mouseX - this.frameToCanvasX(par.frame)) <= THUMB_WIDTH / 2 + guard;
    }

    // 'A' or 'B' when the pointer is on the In or Out limit line or its handle, else null.
    getNearLimit(mouseX, mouseY, threshold = this.dragThreshold) {
        // A marker flag wins in its band at the top of the bar, so a marker on the
        // In or Out frame stays clickable; the limit line can still be dragged lower down.
        if (this.getNearMarker(mouseX, mouseY) !== null) return null;
        // Below the handle band, the playhead wins on its thumb and near the side of it.
        if (mouseY >= HANDLE_BAND_HEIGHT && this.overThumb(mouseX, THUMB_GUARD)) return null;

        const aPixel = this.frameToCanvasX(Sit.aFrame);
        const bPixel = this.frameToCanvasX(Sit.bFrame);
        const nearA = Math.abs(mouseX - aPixel) <= threshold;
        const nearB = Math.abs(mouseX - bPixel) <= threshold;
        // In reach of the two lines: the nearer one. Where they are on the same
        // pixel, a press on the left takes In and a press on the right takes Out.
        if (nearA && nearB) return mouseX < (aPixel + bPixel) / 2 ? 'A' : 'B';
        return nearA ? 'A' : nearB ? 'B' : null;
    }

    // The frame in `frames` whose mark is nearest the pointer, within 6 px, or null.
    // overThumb: the pointer is on the playhead thumb, which then wins over a mark it covers.
    nearestMarkFrame(frames, mouseX, overThumb) {
        const xOf = this.frameMapper();
        const thumbX = xOf(par.frame);
        const xTolerance = 6;
        let bestFrame = null;
        let bestDist = xTolerance + 1;
        for (const frame of frames) {
            const x = xOf(frame);
            const dx = Math.abs(mouseX - x);
            if (dx <= xTolerance && dx < bestDist) {
                if (overThumb && Math.abs(x - thumbX) <= THUMB_WIDTH / 2) continue;
                bestDist = dx;
                bestFrame = frame;
            }
        }
        return bestFrame;
    }

    setupFrameSlider() {
        this.sliderContainer = document.createElement('div');

        // Set up the slider container - now positioned relative within ControlsBottom
        this.sliderContainer.style.position = 'relative';
        this.sliderContainer.style.height = '100%';
        this.sliderContainer.style.width = '100%';
        this.sliderContainer.style.zIndex = '1001'; // Needed to get mouse events when over other windows
        this.sliderContainer.style.display = 'flex';
        this.sliderContainer.style.alignItems = 'center';
        this.sliderContainer.style.touchAction = 'none'; // Prevent browser default touch behaviors

        // Block transport input while an analysis owns the playhead, including
        // touch and A/B-limit dragging. Pin and audio remain available.
        for (const type of ['pointerdown', 'pointermove', 'mousedown', 'mousemove',
            'touchstart', 'touchmove', 'touchend', 'click', 'dblclick', 'input', 'keydown', 'contextmenu']) {
            this.sliderContainer.addEventListener(type, event => {
                if (!par.playbackLocked || this.pinButton?.contains(event.target) ||
                    this.audioButton?.contains(event.target) || this.timelineButton?.contains(event.target)) return;
                // Let Space reach the global handler so it can stop tracking.
                if (type === 'keydown' && event.code === 'Space') return;
                event.preventDefault();
                event.stopImmediatePropagation();
            }, {capture: true, passive: false});
        }

        // Prevent double click behavior on the slider container
        this.sliderContainer.addEventListener('dblclick', (event) => {
            event.preventDefault();
            event.stopPropagation();
        });

        // Create control buttons container
        this.controlContainer = document.createElement('div');
        this.controlContainer.style.display = 'flex';
        this.controlContainer.style.marginRight = '5px';
        this.controlContainer.style.marginTop = '2px'; // Move buttons down 2px
        // Responsive width: larger on mobile for bigger buttons
        const isMobile = window.innerWidth <= 768 || window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        const containerWidth = isMobile ? '396px' : '315px'; // 9 buttons * 44px + gaps for mobile, 315px for desktop
        this.controlContainer.style.width = containerWidth;

        this.scrubListeners = new AbortController();
        // Create Buttons
        this.pinButton = this.createButton(
            this.controlContainer,
            spriteLocations.pin.row,
            spriteLocations.pin.col,
            this.togglePin.bind(this),
            'Pin/Unpin'
        );

        this.togglePin();

        this.playPauseButton = this.createButton(
            this.controlContainer,
            spriteLocations.play.row,
            spriteLocations.play.col,
            this.togglePlayPause.bind(this),
            'Play/Pause'
        );
        this.updatePlayPauseButton();

        this.frameBackButton = this.createButton(
            this.controlContainer,
            spriteLocations.frameBack.row,
            spriteLocations.frameBack.col,
            this.backOneFrame.bind(this),
            'Step Back',
            () => {
                this.backHeld = true;
                this.backHoldFrames = 0; // Reset the hold count on mouse down
            },
            () => {
                this.backHeld = false;
                this.backHoldFrames = 0; // Clear the hold count on mouse up
            }
        );

        this.frameAdvanceButton = this.createButton(
            this.controlContainer,
            spriteLocations.frameAdvance.row,
            spriteLocations.frameAdvance.col,
            this.advanceOneFrame.bind(this),
            'Step Forward',
            () => {
                this.advanceHeld = true;
                this.advanceHoldFrames = 0; // Reset the hold count on mouse down
            },
            () => {
                this.advanceHeld = false;
                this.advanceHoldFrames = 0; // Clear the hold count on mouse up
            }
        );

        this.fastRewindButton = this.createButton(
            this.controlContainer,
            spriteLocations.fastRewind.row,
            spriteLocations.fastRewind.col,
            event => { if (event.detail === 0) this.jumpFrames(-10); },
            'Fast Rewind',
            () => {
                this.fastRewindButton.held = true;
                par.paused = true;
                this.updatePlayPauseButton();
            },
            () => {
                this.fastRewindButton.held = false;
            }
        );

        this.fastForwardButton = this.createButton(
            this.controlContainer,
            spriteLocations.fastForward.row,
            spriteLocations.fastForward.col,
            event => { if (event.detail === 0) this.jumpFrames(10); },
            'Fast Forward',
            () => {
                this.fastForwardButton.held = true;
                par.paused = true;
                this.updatePlayPauseButton();
            },
            () => {
                this.fastForwardButton.held = false;
            }
        );

        this.startButton = this.createButton(
            this.controlContainer,
            spriteLocations.start.row,
            spriteLocations.start.col,
            () => this.setFrame(0),
            'Jump to Start'
        );

        this.endButton = this.createButton(
            this.controlContainer,
            spriteLocations.end.row,
            spriteLocations.end.col,
            () => this.setFrame(parseInt(this.sliderInput.max, 10)),
            'Jump to End'
        );

        this.audioButton = this.createButton(
            this.controlContainer,
            spriteLocations.audio.row,
            spriteLocations.audio.col,
            this.toggleAudioMute.bind(this),
            'Audio/Mute'
        );
        this.audioButton.style.display = 'none';

        this.controlContainer.style.opacity = "0"; // Initially hidden
        this.sliderContainer.appendChild(this.controlContainer);

        // Create the slider input element
        this.sliderInput = document.createElement('input');
        this.sliderInput.type = "range";
        this.sliderInput.className = "flat-slider";
        this.sliderInput.style.position = 'absolute';
        this.sliderInput.style.top = '0';
        this.sliderInput.style.left = '0';
        this.sliderInput.style.width = '100%';
        this.sliderInput.style.height = '100%';
        this.sliderInput.style.outlineOffset = '-2px';
        this.sliderInput.style.touchAction = 'none'; // Critical for proper touch dragging
        this.sliderInput.setAttribute("aria-label", "Current frame");
        this.sliderContainer.addEventListener("focusin", () => {
            clearTimeout(this.fadeOutTimer);
            for (const el of [this.sliderDiv, this.sliderInput, this.controlContainer]) el.style.opacity = "1";
        });
        this.sliderContainer.addEventListener("focusout", event => {
            if (!this.sliderContainer.contains(event.relatedTarget) && !this.sliderContainer.matches(":hover")) {
                clearTimeout(this.fadeOutTimer);
                this.fadeOutTimer = setTimeout(() => this.startFadeOut(), 2000);
            }
        });
        // Preserve scene shortcuts after pointer scrubbing and native keys after Tab.
        routeNativeKeys(this.sliderContainer);
        this.sliderInput.min = "0";
        this.sliderInput.max = "100"; // Initial max, can be updated later
        this.sliderInput.value = "0";

        let sliderDragging = false;
        let sliderFade = false;
        let lastMouseX = 0;
        let isTouchDragging = false; // Track touch dragging separately

        const newFrame = (frame) => {
            if (this.draggingALimit || this.draggingBLimit) return;
            par.frame = frame;
            GlobalDateTimeNode.liveMode = false;
            setRenderOne(true);
        };

        // create a div to hold the slider
        this.sliderDiv = document.createElement('div');
        this.sliderDiv.style.width = '100%';
        this.sliderDiv.style.height = '100%'; // Fill the container height (28px)
        this.sliderDiv.style.display = 'flex';
        this.sliderDiv.style.alignItems = 'center';
        this.sliderDiv.style.justifyContent = 'center';
        this.sliderDiv.style.position = 'relative';
        this.sliderDiv.style.zIndex = '1002';
        this.sliderDiv.style.opacity = "0"; // Initially hidden
        this.sliderDiv.style.transition = "opacity 0.2s";
        this.sliderDiv.style.marginRight = '5px'; // Reduced spacing
        this.sliderDiv.style.backgroundColor = '#000000'; // Black background


        this.sliderDiv.appendChild(this.sliderInput);
        this.sliderContainer.appendChild(this.sliderDiv);
        
        // Append to the ControlsBottom container instead of document.body
        const controlsContainer = getControlsContainer();
        if (controlsContainer) {
            controlsContainer.appendChild(this.sliderContainer);
        } else {
            // Fallback to document.body if ControlsBottom doesn't exist (shouldn't happen)
            console.warn("ControlsBottom container not found, appending to body");
            document.body.appendChild(this.sliderContainer);
        }

        // add a canvas to the slider div
        this.canvas = document.createElement('canvas');
        this.canvas.style.position = 'absolute';
        this.canvas.style.top = '0';
        this.canvas.style.left = '0';
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        this.canvas.style.zIndex = '1003'; // Ensure it overlays the input
        this.canvas.style.pointerEvents = 'none'; // Initially allow events to pass through
        this.sliderDiv.appendChild(this.canvas);

        // Add ResizeObserver to redraw canvas when it's resized
        this.resizeObserver = new ResizeObserver(() => {
            // Mark for redraw on resize
            this.needsCanvasRedraw = true;
        });
        this.resizeObserver.observe(this.canvas);

        // Create frame display box - the shared read-out that floats above a slider
        // cursor. The big slider popup uses the same box with its own text.
        this.frameDisplayBox = new CValueBox({bottom: '45px', zIndex: 1110});

        // Add mouse event handlers for dragging A and B limits
        this.setupLimitDragging();

        // Add mouse move listener to the slider container to manage pointer events
        this.sliderContainer.addEventListener('mousemove', (event) => {
            if (!this.draggingALimit && !this.draggingBLimit) {
                const {x: mouseX, y: mouseY} = this.getMousePos(event);
                const nearLimit = this.getNearLimit(mouseX, mouseY);
                const nearKF = this.getNearKeyframe(mouseX, mouseY);
                const nearMarker = (nearLimit || nearKF !== null || sliderDragging) ? null : this.getNearMarker(mouseX, mouseY);

                // Keyframe and marker clicks flow through to the native range
                // input so its own drag state machine owns the interaction;
                // only the A/B limits steal pointer events.
                this.canvas.style.pointerEvents = nearLimit ? 'auto' : 'none';

                // Hover detection lives here because the canvas is
                // pointer-events:none over keyframes and markers.
                this.setHoveredKeyframe(nearKF);
                this.setHoveredMarker(nearMarker);
                // Name the marker under the pointer in the read-out. The range
                // input's own mousemove (which runs first) shows the current
                // frame otherwise.
                if (nearMarker !== null) this.showMarkerDisplay(nearMarker);
            }
        });


        // Keep ordinary seeks, keyboard stepping, playback and capture on their normal
        // paths. Browsers may release a captured pointer outside the slider or cancel it.
        this.sliderInput.addEventListener('pointerdown', event => {
            if (event.button === 0 && !par.playbackLocked) this.scrubbing = true;
        });
        this.endScrub = () => {
            if (!this.scrubbing) return;
            this.scrubbing = false;
            // Retain the release frame through asynchronous sensor redraws,
            // including a first IR draw that loads after pointerup.
            this.scrubReleaseFrame = par.frame;
            setRenderOne(true); // replace the proxy even when the selected frame is unchanged
        };
        for (const type of ['pointerup','pointercancel','blur']) {
            window.addEventListener(type,this.endScrub,{capture:true, signal:this.scrubListeners.signal});
        }
        this.sliderInput.addEventListener('lostpointercapture',this.endScrub);
        // Event listeners for slider interactions
        this.sliderInput.addEventListener('mousedown', (event) => {
            const frame = this.sliderFrame();
            lastMouseX = event.clientX;
            this.showFrameDisplay(frame, event.clientX);

            // Arm a one-shot snap to the keyframe under the cursor; the
            // first 'input' event will apply it before the native drag
            // proceeds, so the rest of the drag is byte-identical to a
            // click on bare track.
            const {x, y} = this.getMousePos(event);
            const nearKF = this.getNearKeyframe(x, y);
            this.pendingKeyframeSnap = nearKF !== null ? nearKF : this.getNearMarker(x, y);
        });

        this.sliderInput.addEventListener('input', () => {
            if (this.pendingKeyframeSnap !== null) {
                this.setSliderFrame(this.pendingKeyframeSnap);
                this.pendingKeyframeSnap = null;
            }
            const frame = this.sliderFrame();
            newFrame(frame);
            sliderDragging = true;
            par.paused = true;
            this.updateFrameDisplay(frame, lastMouseX);
        });

        this.sliderInput.addEventListener('change', () => {
            this.endScrub();
            if (sliderFade) {
                this.sliderInput.style.opacity = "1";
                setTimeout(() => { this.sliderInput.style.opacity = "0"; }, 200); // fade out
                sliderFade = false;
            }
            sliderDragging = false;
            this.hideFrameDisplay();
        });

        this.sliderInput.addEventListener('mouseup', () => {
            this.hideFrameDisplay();
        });

        this.sliderInput.addEventListener('mouseenter', () => {
            this.isHoveringSlider = true;
        });

        this.sliderInput.addEventListener('mouseleave', () => {
            this.isHoveringSlider = false;
            this.lastDisplayedFrame = null;
            this.hideFrameDisplay();
        });

        // Touch event support for mobile devices (improved for better responsiveness)
        this.sliderInput.addEventListener('touchstart', (event) => {
            if (this.draggingALimit || this.draggingBLimit) return;
            isTouchDragging = true;
            this.scrubbing = true;
            const touch = event.touches[0];
            lastMouseX = touch.clientX;
            
            // Calculate frame from touch position
            const rect = this.sliderInput.getBoundingClientRect();
            const x = touch.clientX - rect.left;
            const frame = this.canvasXToFrame(x + this.sliderInput.offsetLeft);
            
            this.setSliderFrame(frame);
            newFrame(frame);
            sliderDragging = true;
            par.paused = true;
            this.showFrameDisplay(frame, touch.clientX);
            
            event.preventDefault();
        }, {passive: false});

        this.sliderInput.addEventListener('touchmove', (event) => {
            if (isTouchDragging) {
                const touch = event.touches[0];
                lastMouseX = touch.clientX;
                
                // Calculate frame from touch position
                const rect = this.sliderInput.getBoundingClientRect();
                const x = touch.clientX - rect.left;
                const frame = this.canvasXToFrame(x + this.sliderInput.offsetLeft);
                
                this.setSliderFrame(frame);
                newFrame(frame);
                this.updateFrameDisplay(frame, touch.clientX);
                
                event.preventDefault();
            }
        }, {passive: false});

        const endTouch = (event) => {
            this.endScrub();
            isTouchDragging = false;
            sliderDragging = false;
            this.hideFrameDisplay();
            event.preventDefault();
        };
        this.sliderInput.addEventListener('touchend', endTouch, {passive:false});
        this.sliderInput.addEventListener('touchcancel', endTouch, {passive:false});

        // Track mouse movement for frame display positioning
        this.sliderInput.addEventListener('mousemove', (event) => {
            lastMouseX = event.clientX;
            if (sliderDragging) {
                const frame = this.sliderFrame();
                this.updateFrameDisplay(frame, event.clientX);
            } else {
                // Show frame info for current frame when hovering (not dragging)
                const currentFrame = this.sliderFrame();
                this.showFrameDisplay(currentFrame, event.clientX);
            }
        });

        this.sliderInput.style.opacity = "0"; // Initially hidden

        this.sliderContainer.addEventListener('mouseenter', () => {
            console.log("Hover Start");
            if (!sliderDragging) {
                setTimeout(() => { this.sliderDiv.style.opacity = "1"; }, 200); // fade in
                setTimeout(() => { this.sliderInput.style.opacity = "1"; }, 200); // fade in
                setTimeout(() => { this.controlContainer.style.opacity = "1"; }, 200); // fade in
                this.sliderFadeOutCounter = undefined; // Reset fade counter on mouse enter
            }
            sliderFade = false;
            // Clear any existing fade out timer
            if (this.fadeOutTimer) {
                clearTimeout(this.fadeOutTimer);
                this.fadeOutTimer = null;
            }
        });

        this.sliderContainer.addEventListener('mouseleave', () => {
            if (sliderDragging) {
                sliderFade = true;
            } else {
                // Start fade out timer (2 seconds delay, then 0.5 second fade)
                this.fadeOutTimer = setTimeout(() => {
                    this.startFadeOut();
                }, 2000);
            }
        });
        
        // Initial draw of the canvas to ensure A/B limits are visible immediately
        // Use requestAnimationFrame to ensure the canvas has proper dimensions
        requestAnimationFrame(() => {
            this.update(par.frame);
        });
    }

    setupLimitDragging() {
        let isDragging = false;

        // Local alias so existing call sites stay terse.
        const getMousePos = (event) => this.getMousePos(event);

        const beginLimit = (event, hit) => {
            this.draggingALimit = hit.limit === "A";
            this.draggingBLimit = hit.limit === "B";
            isDragging = true;
            this.canvas.style.cursor = "ew-resize";
            this.showFrameDisplay(this.draggingALimit ? Sit.aFrame : Sit.bFrame, event.clientX);
        };

        // Mouse move event on canvas (for hover detection when not dragging)
        this.canvas.addEventListener('mousemove', (event) => {
            if (!isDragging) {
                const mousePos = getMousePos(event);
                // Update cursor and hover state based on proximity to limits
                const nearLimit = this.getNearLimit(mousePos.x, mousePos.y);
                const nearKF = (nearLimit) ? null : this.getNearKeyframe(mousePos.x, mousePos.y);
                const nearMarker = (nearLimit || nearKF !== null) ? null : this.getNearMarker(mousePos.x, mousePos.y);
                const newHoveringA = (nearLimit === 'A');
                const newHoveringB = (nearLimit === 'B');

                // A/B colours brighten on hover; redraw on any change.
                if (newHoveringA !== this.hoveringALimit || newHoveringB !== this.hoveringBLimit) {
                    this.needsCanvasRedraw = true;
                }
                this.hoveringALimit = newHoveringA;
                this.hoveringBLimit = newHoveringB;
                this.setHoveredKeyframe(nearKF);
                this.setHoveredMarker(nearMarker);

                if (nearLimit) {
                    this.canvas.style.cursor = 'ew-resize';
                } else if (nearKF !== null || nearMarker !== null) {
                    this.canvas.style.cursor = 'pointer';
                } else {
                    this.canvas.style.cursor = 'default';
                }
            }
        });

        // Global mouse move event for dragging (allows vertical movement outside canvas)
        const globalMouseMove = (event) => {
            if (isDragging) {
                const mousePos = getMousePos(event);
                const newFrameValue = this.canvasXToFrame(mousePos.x);

                // In and Out are saved with the sitch.
                if (this.draggingALimit) {
                    const clampedFrame = Math.min(newFrameValue, Sit.bFrame - 1);
                    if (clampedFrame !== Sit.aFrame) markSitchDirty();
                    Sit.aFrame = clampedFrame;
                    par._frameOverride = clampedFrame;
                    GlobalDateTimeNode.liveMode = false;
                    this.needsCanvasRedraw = true;
                    setRenderOne(true);
                    this.updateFrameDisplay(clampedFrame, event.clientX);
                } else if (this.draggingBLimit) {
                    const clampedFrame = Math.max(newFrameValue, Sit.aFrame + 1);
                    if (clampedFrame !== Sit.bFrame) markSitchDirty();
                    Sit.bFrame = clampedFrame;
                    par._frameOverride = clampedFrame;
                    GlobalDateTimeNode.liveMode = false;
                    this.needsCanvasRedraw = true;
                    setRenderOne(true);
                    this.updateFrameDisplay(clampedFrame, event.clientX);
                }
            }
        };

        // Global mouse up event for dragging
        const globalMouseUp = (event) => {
            if (isDragging) {
                const wasAOrB = this.draggingALimit || this.draggingBLimit;
                this.draggingALimit = false;
                this.draggingBLimit = false;
                isDragging = false;
                this.canvas.style.cursor = 'default';
                // Reset pointer events to allow normal slider interaction
                this.canvas.style.pointerEvents = 'none';

                // Clear the frame override so rendering resumes at par._frame
                par._frameOverride = undefined;
                setRenderOne(true);

                // Hide frame display when dragging ends
                this.hideFrameDisplay();

                if (wasAOrB) {
                    EventManager.dispatchEvent("abFrameChanged");
                }

                // Remove global event listeners
            }
        };

        // Mouse leave event (only reset hover states, don't stop dragging)
        this.canvas.addEventListener('mouseleave', (event) => {
            if (this.hoveringALimit || this.hoveringBLimit || this.hoveringKeyframe !== null || this.hoveringMarker !== null) {
                this.needsCanvasRedraw = true;
            }
            this.hoveringALimit = false;
            this.hoveringBLimit = false;
            this.hoveringKeyframe = null;
            this.hoveringMarker = null;
            // Don't stop dragging on mouse leave - let global mouse up handle it
        });

        this.unregisterLimitInteraction = registerSurfaceInteraction(this.sliderDiv, {
            profile: "limits",
            enabled: () => !par.playbackLocked,
            model: this, nativeControl: true, intent: {priority: 80, zIndex: 1002},
            hitTest: e => {
                const p = getMousePos(e), limit = this.getNearLimit(p.x, p.y, pointerHitRadius(e, this.dragThreshold));
                return limit ? {limit} : null;
            },
            begin: beginLimit, move: globalMouseMove, end: globalMouseUp,
            snapshot: () => ({a: Sit.aFrame, b: Sit.bFrame}),
            restore: state => {
                Sit.aFrame = state.a; Sit.bFrame = state.b;
                markSitchDirty();
                this.needsCanvasRedraw = true; setRenderOne(true);
                EventManager.dispatchEvent("abFrameChanged");
            },
            undo: "Change playback limits",
        });

        // Double-click on the bar outside the A-B range resets that limit:
        // left of A puts A back to 0, right of B puts B at the last frame.
        // Attached to sliderDiv (not sliderContainer) so double-clicks on the
        // transport buttons to the left of the bar can never trigger it; both
        // the range input and the canvas bubble up to sliderDiv.
        this.sliderDiv.addEventListener('dblclick', (event) => {
            if (this.draggingALimit || this.draggingBLimit) return;
            const mousePos = getMousePos(event);
            // The zone within grab distance of a limit line/handle belongs to
            // dragging, not resetting — ignore double-clicks there.
            if (this.getNearLimit(mousePos.x, mousePos.y)) return;
            const clickFrame = this.canvasXToFrame(mousePos.x);
            if (clickFrame < Sit.aFrame) {
                resetInOut(0, Sit.bFrame);
            } else if (clickFrame > Sit.bFrame) {
                resetInOut(Sit.aFrame, Sit.frames - 1);
            } else {
                return; // inside the A-B range: nothing to reset
            }
            this.needsCanvasRedraw = true;
        });

        // Right-click: the timeline menu (markers, Reset In/Out) instead of the
        // browser's own menu. index.js lets this event through to here. While
        // an analysis owns the playhead, the capture blocker in
        // setupFrameSlider stops it first, so no menu opens.
        this.sliderDiv.dataset.timelineMenu = "true";
        this.sliderDiv.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (this.draggingALimit || this.draggingBLimit || !Sit.frames) return;
            const {x} = getMousePos(event);
            const markerFrame = this.getNearMarker(x, null);
            this.hideFrameDisplay();
            showTimelineMenu(event, this.canvasXToFrame(x), markerFrame !== null ? TimelineMarkers.get(markerFrame) : null);
        });
    }

    dispose() {
        this.scrubListeners?.abort();
        this.endScrub?.();
        this.unregisterLimitInteraction?.();
        this.gapNotice?.remove();
        super.dispose()
        // Disconnect the ResizeObserver
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = null;
        }
        // Remove the entire slider container (which contains sliderDiv, controlContainer, etc.)
        if (this.sliderContainer) {
            this.sliderContainer.remove();
            this.sliderContainer = null;
        }
        // Remove the frame display box
        if (this.frameDisplayBox) {
            this.frameDisplayBox.dispose();
            this.frameDisplayBox = null;
        }
        this.timeEditDisplayBox?.dispose();
        this.timeEditDisplayBox = null;
        this.timeEditPreview = null;
        // Clear any pending fade out timer
        if (this.fadeOutTimer) {
            clearTimeout(this.fadeOutTimer);
            this.fadeOutTimer = null;
        }
    }

    startFadeOut() {
        if (this.pinned || this.timeEditPreview || this.sliderContainer?.querySelector(":focus-visible")) return;
        
        // Use CSS transition for smooth fade out
        this.sliderDiv.style.transition = "opacity 0.5s";
        this.sliderInput.style.transition = "opacity 0.5s";
        this.controlContainer.style.transition = "opacity 0.5s";
        
        this.sliderDiv.style.opacity = "0";
        this.sliderInput.style.opacity = "0";
        this.controlContainer.style.opacity = "0";
        
        this.fadeOutTimer = null;
    }

    createButton(container, row, column, clickHandler, title, mouseDownHandler = null, mouseUpHandler = null) {
        const buttonContainer = this.createButtonContainer();
        const button = this.createSpriteDiv(row, column, clickHandler);
        button.title = title;
        button.setAttribute("aria-label", title);
        button.addEventListener("click", event => { if (event.detail > 0) button.blur(); });
        buttonContainer.appendChild(button);
        container.appendChild(buttonContainer);

        if (mouseDownHandler) {
            let pointer;
            const release = event => {
                if (pointer === undefined || (event.pointerId != null && event.pointerId !== pointer)) return;
                pointer = undefined;
                window.removeEventListener("blur", release);
                mouseUpHandler(event);
            };
            button.addEventListener("pointerdown", event => {
                if (event.button !== 0 || pointer !== undefined) return;
                button.setPointerCapture(event.pointerId);
                pointer = event.pointerId;
                window.addEventListener("blur", release);
                mouseDownHandler(event);
            });
            for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
                button.addEventListener(type, release);
            }
            this.scrubListeners.signal.addEventListener("abort", release, {once: true});
        }

        return button;
    }

    update(frame) {
        if (!par.paused || frame !== this.scrubReleaseFrame) this.scrubReleaseFrame = undefined;
        this.updatePlaybackControls();
        // Update audio button visibility and state
        this.updateAudioButton();

        // If pinned, ensure the bar stays visible
        if (this.pinned || this.timeEditPreview) {
            this.sliderDiv.style.opacity = "1";
            this.sliderInput.style.opacity = "1";
            this.controlContainer.style.opacity = "1";
            // Clear any pending fade out timer when pinned
            if (this.fadeOutTimer) {
                clearTimeout(this.fadeOutTimer);
                this.fadeOutTimer = null;
            }
        }

        this.updateTimeEditPreview();

        // Continuously update frame display when hovering over slider
        if (this.isHoveringSlider && this.frameDisplayBox && this.frameDisplayBox.visible) {
            const currentFrame = this.sliderFrame();
            // Only update if the frame has changed to avoid unnecessary DOM updates
            if (currentFrame !== this.lastDisplayedFrame) {
                this.lastDisplayedFrame = currentFrame;
                this.updateFrameDisplay(currentFrame);
            }
        }

        if (this.advanceHeld) {
            this.advanceHoldFrames++;
            if (this.advanceHoldFrames > this.holdThreshold) {
                this.advanceOneFrame();
            }
        }

        if (this.backHeld) {
            this.backHoldFrames++;
            if (this.backHoldFrames > this.holdThreshold) {
                this.backOneFrame();
            }
        }

        if (this.fastForwardButton && this.fastForwardButton.held) {
            par.frame = Math.min(parseInt(par.frame, 10) + 10, parseInt(this.sliderInput.max, 10));
            GlobalDateTimeNode.liveMode = false;

        }

        if (this.fastRewindButton && this.fastRewindButton.held) {
            par.frame = Math.max(parseInt(par.frame, 10) - 10, 0);
            GlobalDateTimeNode.liveMode = false;

        }

        // Check if canvas needs to be redrawn
        const currentWidth = this.canvas.offsetWidth;
        const currentHeight = this.canvas.offsetHeight;
        const sizeChanged = (currentWidth !== this.lastCanvasWidth || currentHeight !== this.lastCanvasHeight);
        const aFrameChanged = (Sit.aFrame !== this.lastAFrame);
        const bFrameChanged = (Sit.bFrame !== this.lastBFrame);
        const hoverStateChanged = (
            this.hoveringALimit !== this.lastHoveringALimit ||
            this.hoveringBLimit !== this.lastHoveringBLimit ||
            this.hoveringKeyframe !== this.lastHoveringKeyframe ||
            this.hoveringMarker !== this.lastHoveringMarker
        );
        const dragStateChanged = (
            this.draggingALimit !== this.lastDraggingALimit ||
            this.draggingBLimit !== this.lastDraggingBLimit
        );

        // Poll the registry once per redraw check and only invalidate when
        // the keyframe set actually changed, including moved interior keys.
        // This keeps the slider responsive without redrawing on every tick.
        const kfSig = KeyframeRegistry.signature();
        const keyframesChanged = (kfSig !== this.lastKeyframeSignature);
        if (keyframesChanged) {
            this.keyframeFrames = KeyframeRegistry.getAllFrames();
            this.lastKeyframeSignature = kfSig;
        }
        const markersChanged = (TimelineMarkers.version !== this.lastMarkerVersion);
        if (markersChanged) {
            this.markerFrames = TimelineMarkers.frames();
            this.lastMarkerVersion = TimelineMarkers.version;
        }

        // Both decoders can be active even when V2 shares V1's pane.
        // Poll independently of visibility, clip gaps and the order of view renders.
        videoViews(NodeMan).forEach((v, i) => {
            if (v) this.syncVideoCoverage(v.id, "V" + (i + 1) + " cache");
        });
        const ranges = this.videoRanges();
        const gaps = par.skipVideoGaps && par.collapseVideoGaps ? playbackVideoGaps(NodeMan, Sit, par) : [];
        const intervals = list => list.map(r => r ? r.start + ":" + r.end : "").join("|");
        const signature = [Sit.frames, currentWidth, intervals(ranges), intervals(gaps)].join("/");
        if (signature !== this.lastVideoRanges && !this.draggingALimit && !this.draggingBLimit) {
            this.lastVideoRanges = signature;
            const scale = timeAxis(lastSitFrame(), gaps, currentWidth);
            this.axis = scale.folds.length ? scale : null;
            this.sliderInput.step = this.axis ? "any" : "1";
            this.updateFrameSlider();
            this.needsCanvasRedraw = true;
        }

        // Only redraw if something changed or explicitly marked for redraw
        if (!this.needsCanvasRedraw && !sizeChanged && !aFrameChanged && !bFrameChanged &&
            !hoverStateChanged && !dragStateChanged && !keyframesChanged && !markersChanged) {
            return; // Skip expensive canvas operations
        }

        // Update tracked state
        this.lastCanvasWidth = currentWidth;
        this.lastCanvasHeight = currentHeight;
        this.lastAFrame = Sit.aFrame;
        this.lastBFrame = Sit.bFrame;
        this.lastHoveringALimit = this.hoveringALimit;
        this.lastHoveringBLimit = this.hoveringBLimit;
        this.lastHoveringKeyframe = this.hoveringKeyframe;
        this.lastHoveringMarker = this.hoveringMarker;
        this.lastDraggingALimit = this.draggingALimit;
        this.lastDraggingBLimit = this.draggingBLimit;
        this.needsCanvasRedraw = false;

        // resize the canvas to the actualy pixels of the div
        const ctx = this.canvas.getContext('2d');
        this.canvas.width = currentWidth;
        this.canvas.height = currentHeight;
        this.drawTimeline(ctx, currentHeight);
        if (this.axis) {
            const x = this.frameMapper();
            ctx.fillStyle = "#7f8a99";
            for (const gap of this.axis.folds) {
                const left = x(gap.start), right = x(gap.end);
                for (let j = left + 2; j < right; j += 6) {
                    ctx.fillRect(j, 1, 2, 4);
                    ctx.fillRect(j, currentHeight - 5, 2, 4);
                }
            }
        }
    }

    videoRanges() {
        const views = videoViews(NodeMan);
        const first = views[0];
        const primary = clipRange(first, Sit);
        const trailingGap = par.skipVideoGaps && primary?.end < Sit.frames;
        if (!views.slice(1).some(v => v?.videoData) && !first?.startOffsetSeconds && !first?.timelineClip && !trailingGap) return [];
        return views.map(v => clipRange(v, Sit));
    }

    // Everything the slider draws on top of its range input: the status lines,
    // the In and Out limits, the timeline markers and the keyframe diamonds.
    // update() draws it on the slider's own canvas. A video export draws it on
    // its frame (drawForExport), and passes limitsActive so that the In and Out
    // limits have the bright colors that they have during a drag.
    // xOf gives the x of a frame. The slider's own canvas follows the thumb of
    // the range input; a video export passes the mapping of the thumb it draws.
    drawTimeline(ctx, height, {limitsActive = false, xOf = this.frameMapper()} = {}) {

        // Put recording intervals above and below the playhead rail. The gap
        // between recordings represents elapsed scene time, including during export.
        const ranges = this.videoRanges();
        const band = 8 / Math.ceil(ranges.length / 2);
        ranges.forEach((range, i) => {
            if (!range || range.end <= 0 || range.start >= Sit.frames) return;
            const left = xOf(Math.max(0, range.start));
            const right = xOf(Math.min(Sit.frames, range.end) - 1);
            const y = (i % 2 ? height - 9 : 1) + Math.floor(i / 2) * band;
            ctx.fillStyle = videoColor(i + 1);
            ctx.fillRect(left, y, Math.max(2, right - left), band);
            if (band >= 8 && right - left > 26) {
                ctx.save();
                ctx.fillStyle = "#101821";
                ctx.font = "bold 9px sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText("V" + (i + 1), (left + right) / 2, y + 4);
                ctx.restore();
            }
        });

        // Keep the compact bar and exports readable. The expanded timeline
        // shows each analysis and cache separately, even when both are on.
        const caches = [...this.coverage.values()].filter(row => row.groups);
        if (caches.length) {
            for (const cache of caches) drawCoverage(ctx, xOf, cache, this.statusOverlayOffset);
        } else if (this.analysis) {
            drawCoverage(ctx, xOf, this.analysis, this.statusOverlayOffset);
        }

        // Draw A limit line (green)
        const aPixel = xOf(Sit.aFrame);
        let aColor = '#008000'; // Default green
        let aLineWidth = 1.5;
        let aHandleRadius = 3;
        
        if (this.draggingALimit || limitsActive) {
            aColor = '#00ff00'; // Bright green when dragging
            aLineWidth = 2;
            aHandleRadius = 3.5;
        } else if (this.hoveringALimit) {
            aColor = '#00cc00'; // Medium green when hovering
            aLineWidth = 1.75;
            aHandleRadius = 3.25;
        }
        
        ctx.strokeStyle = aColor;
        ctx.lineWidth = aLineWidth;
        ctx.beginPath();
        ctx.moveTo(aPixel, 0);
        ctx.lineTo(aPixel, height);
        ctx.stroke();

        // Draw A limit handle (small circle at top)
        ctx.fillStyle = aColor;
        ctx.beginPath();
        ctx.arc(aPixel, 6, aHandleRadius, 0, 2 * Math.PI);
        ctx.fill();

        // Draw B limit line (red)
        const bPixel = xOf(Sit.bFrame);
        let bColor = '#800000'; // Default red
        let bLineWidth = 1.5;
        let bHandleRadius = 3;
        
        if (this.draggingBLimit || limitsActive) {
            bColor = '#ff0000'; // Bright red when dragging
            bLineWidth = 2;
            bHandleRadius = 3.5;
        } else if (this.hoveringBLimit) {
            bColor = '#cc0000'; // Medium red when hovering
            bLineWidth = 1.75;
            bHandleRadius = 3.25;
        }
        
        ctx.strokeStyle = bColor;
        ctx.lineWidth = bLineWidth;
        ctx.beginPath();
        ctx.moveTo(bPixel, 0);
        ctx.lineTo(bPixel, height);
        ctx.stroke();

        // Draw B limit handle (small circle at top)
        ctx.fillStyle = bColor;
        ctx.beginPath();
        ctx.arc(bPixel, 6, bHandleRadius, 0, 2 * Math.PI);
        ctx.fill();

        // Timeline markers: a faint full-height line and a flag hanging from
        // the top edge (keyframe diamonds use the bottom edge, A/B handles sit
        // at y = 6). The one under the cursor is brightened.
        if (this.markerFrames.length > 0 && Sit.frames > 0) {
            for (const f of this.markerFrames) {
                if (f < 0 || f > Sit.frames) continue;
                const x = xOf(f);
                const hovered = (this.hoveringMarker === f);
                ctx.strokeStyle = hovered ? 'rgba(160, 232, 255, 0.9)' : 'rgba(64, 200, 255, 0.45)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, height);
                ctx.stroke();
                const half = hovered ? 5 : 4;
                ctx.beginPath();
                ctx.moveTo(x - half, 0);
                ctx.lineTo(x + half, 0);
                ctx.lineTo(x, half * 1.6);
                ctx.closePath();
                ctx.fillStyle = hovered ? '#a0e8ff' : '#40c8ff';
                ctx.fill();
                ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
                ctx.stroke();
            }
        }

        // Draw keyframe diamonds last so they sit on top of A/B lines. They
        // live at the bottom of the slider strip (clear of the white range-
        // input thumb in the middle and the A/B handles at the top), and the
        // one under the cursor is brightened. A dark stroke gives definition
        // against the bright fill on light or busy backgrounds.
        if (this.keyframeFrames && this.keyframeFrames.length > 0 && Sit.frames > 0) {
            const yKF = height - 5;
            for (const f of this.keyframeFrames) {
                if (f < 0 || f > Sit.frames) continue;
                const x = xOf(f);
                const hovered = (this.hoveringKeyframe === f);
                this.drawDiamond(ctx, x, yKF, hovered ? 5 : 4,
                    hovered ? '#ffff66' : '#ffcc00',
                    'rgba(0, 0, 0, 0.85)');
            }
        }
    }

    // The timeline as one strip of a video frame, `width` CSS pixels wide with
    // the origin at its top left corner. With `numbers` ({height, font, inColor,
    // outColor}) the strip starts with a row of that height, which shows the In
    // and Out frame numbers above their markers. Then comes the timeline,
    // `height` pixels high. The range input is a browser control and cannot be
    // copied to a canvas, so its groove and thumb are drawn here in the look of
    // that control, with the thumb at `frame`.
    drawForExport(ctx, width, height, frame, numbers = null) {
        const padding = 5, top = numbers?.height ?? 0, middle = top + height / 2;
        const xOf = f => padding + (width - 2 * padding) * f / Sit.frames;
        const x = xOf(frame);
        ctx.save();
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, top + height);
        ctx.lineCap = 'round';
        ctx.lineWidth = 4;
        for (const [color, from, to] of [['#b8b8b8', x, width - padding], ['#0075ff', padding, x]]) {
            ctx.strokeStyle = color;
            ctx.beginPath();
            ctx.moveTo(from, middle);
            ctx.lineTo(to, middle);
            ctx.stroke();
        }
        ctx.fillStyle = '#0075ff';
        ctx.beginPath();
        ctx.arc(x, middle, Math.min(7, height / 2 - 1), 0, 2 * Math.PI);
        ctx.fill();
        if (numbers) {
            ctx.font = numbers.font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            const [inLabel, outLabel] = [[Sit.aFrame, numbers.inColor], [Sit.bFrame, numbers.outColor]].map(([f, color]) =>
                ({text: String(f), x: xOf(f), half: ctx.measureText(String(f)).width / 2, color}));
            // Numbers that would touch move apart by the same amount. Then each
            // stays inside the strip, and pushes the other one if it must.
            const gap = 8, apart = inLabel.half + gap + outLabel.half;
            const overlap = apart - (outLabel.x - inLabel.x);
            if (overlap > 0) { inLabel.x -= overlap / 2; outLabel.x += overlap / 2; }
            inLabel.x = Math.max(inLabel.half, inLabel.x);
            outLabel.x = Math.min(width - outLabel.half, Math.max(outLabel.x, inLabel.x + apart));
            inLabel.x = Math.min(inLabel.x, outLabel.x - apart);
            for (const label of [inLabel, outLabel]) {
                ctx.fillStyle = label.color;
                ctx.fillText(label.text, label.x, top - 1);
            }
        }
        ctx.restore();
        ctx.save();
        ctx.translate(0, top);
        this.drawTimeline(ctx, height, {limitsActive: true, xOf});
        ctx.restore();
    }

    // Draw a yellow keyframe diamond. Used for slider markers; centralised
    // so any future caller (mini-map, scrub bar, etc.) draws consistently.
    drawDiamond(ctx, x, y, halfSize, fill, stroke) {
        ctx.beginPath();
        ctx.moveTo(x, y - halfSize);
        ctx.lineTo(x + halfSize, y);
        ctx.lineTo(x, y + halfSize);
        ctx.lineTo(x - halfSize, y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = stroke;
        ctx.stroke();
    }

    // Returns the frame number of the nearest keyframe diamond to the given
    // canvas-space mouse coordinates, or null if no diamond is within reach.
    // We look at horizontal distance only (diamonds are short), with a
    // moderate vertical band that lets the user click slightly above the
    // diamond without missing — a pure square hit-box is hard to land on.
    getNearKeyframe(mouseX, mouseY) {
        if (!this.keyframeFrames || this.keyframeFrames.length === 0) return null;
        if (!Sit.frames) return null;

        // Keyframe diamonds occupy the lower half of the slider strip.
        // Keep the y-band tight so we don't shadow A/B handle clicks above.
        const yKF = this.canvas.height - 5;
        const vBand = 9;
        if (Math.abs(mouseY - yKF) > vBand) return null;

        // Don't intercept clicks that land on the slider thumb area —
        // dragging the playhead remains the primary action there.
        return this.nearestMarkFrame(this.keyframeFrames, mouseX, this.overThumb(mouseX));
    }

    // The frame of the marker flag nearest the pointer, or null. mouseY null
    // means any height (the right-click menu); otherwise only the top band
    // where the flags hang, so a click lower down still scrubs normally.
    getNearMarker(mouseX, mouseY) {
        const frames = TimelineMarkers.frames();
        if (frames.length === 0 || !Sit.frames) return null;
        if (mouseY !== null && mouseY > 12) return null;
        // As for keyframes, the playhead thumb wins where it covers a flag.
        const overThumb = mouseY !== null && mouseY >= HANDLE_BAND_HEIGHT && this.overThumb(mouseX);
        return this.nearestMarkFrame(frames, mouseX, overThumb);
    }

    // Read-out for a hovered marker: its name, then its frame and video time.
    showMarkerDisplay(frame) {
        const marker = TimelineMarkers.get(frame);
        if (!marker || !this.frameDisplayBox) return;
        const frameLine = this.getFrameDisplayText(frame).split('\n')[0];
        this.frameDisplayBox.show(markerDisplayName(marker) + '\n' + frameLine, this.frameDisplayX(frame));
    }

    // The range input's native thumb follows display distance, while every
    // transport operation (including single stepping) consumes real frames.
    sliderFrame() {
        const value = this.sliderInput.valueAsNumber;
        return Math.round(this.axis ? this.axis.frame(value / this.axis.last * this.axis.length) : value);
    }

    setSliderFrame(frame) {
        this.sliderInput.value = this.axis ? this.axis.display(frame) / this.axis.length * this.axis.last : frame;
    }

    timelineMenu(event, frame, tolerance = 0) {
        if (par.playbackLocked) return;
        const marker = TimelineMarkers.list().find(m => Math.abs(m.frame - frame) <= tolerance);
        showTimelineMenu(event, frame, marker);
    }

    updateFrameSlider() {
        this.updatePlaybackControls();
        if (this.sliderInput.style.opacity === "1") {
            // Use par._frame directly so the slider thumb stays at the real frame
            // position even when _frameOverride is active (during A/B limit dragging)
            const max = parseInt(this.sliderInput.max, 10);
            const lastFrame = lastSitFrame();
            if (max !== lastFrame) {
                this.sliderInput.max = lastFrame;
            }
            if (this.sliderFrame() !== par._frame || this.axis) this.setSliderFrame(par._frame);
        }
    }

    // A native button keeps the sprite keyboard accessible.
    createSpriteDiv(row, column, onClickHandler) {
        const div = document.createElement("button");
        div.type = "button";
        div.style.cssText = "display:block;padding:0;border:0;background:transparent;outline-offset:-2px";
        // Responsive sprite size
        const isMobile = window.innerWidth <= 768 || window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        const buttonSize = isMobile ? 44 : 28; // 44px for mobile, 28px for desktop
        const spriteSize = 40; // Original sprite size
        const scaleFactor = buttonSize / spriteSize;
        
        div.style.width = buttonSize + 'px';
        div.style.height = buttonSize + 'px';
        div.style.backgroundImage = 'url(./data/images/video-sprites-40px-5x3-dark.png?v=2)';
        div.style.backgroundSize = `${200 * scaleFactor}px ${120 * scaleFactor}px`; // Scale sprite sheet
        div.style.backgroundPosition = `-${column * spriteSize * scaleFactor}px -${row * spriteSize * scaleFactor}px`;
        div.style.backgroundRepeat = 'no-repeat';
        div.style.cursor = 'pointer';
        div.style.userSelect = 'none'; // Prevent text selection on long press
        div.style.WebkitUserSelect = 'none';  // iOS compatibility
        div.addEventListener('click', onClickHandler);
        return div;
    }

    // Utility function to create a button container
    createButtonContainer() {
        const container = document.createElement('div');
        // Responsive button size: larger on mobile, smaller on desktop
        const isMobile = window.innerWidth <= 768 || window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        const buttonSize = isMobile ? 44 : 28; // 44px for mobile touch targets, 28px for desktop
        container.style.width = buttonSize + 'px';
        container.style.height = buttonSize + 'px';
        container.style.display = 'flex';
        container.style.alignItems = 'center';
        container.style.justifyContent = 'center';
        container.style.padding = isMobile ? '4px' : '0px'; // Add padding for easier touch
        return container;
    }

    updatePlaybackControls() {
        const locked = !!par.playbackLocked;
        if (locked === this.lastPlaybackLocked) return;
        this.lastPlaybackLocked = locked;
        for (const button of [this.playPauseButton, this.frameBackButton, this.frameAdvanceButton,
            this.fastRewindButton, this.fastForwardButton, this.startButton, this.endButton]) {
            if (!button) continue;
            button.disabled = locked;
            button.setAttribute('aria-disabled', String(locked));
            button.style.opacity = locked ? '0.35' : '';
            button.style.cursor = locked ? 'not-allowed' : 'pointer';
        }
        if (this.sliderInput) this.sliderInput.disabled = locked;
        if (locked) {
            this.endScrub?.();
            this.advanceHeld = this.backHeld = false;
            this.advanceHoldFrames = this.backHoldFrames = 0;
            if (this.fastForwardButton) this.fastForwardButton.held = false;
            if (this.fastRewindButton) this.fastRewindButton.held = false;
            this.draggingALimit = this.draggingBLimit = false;
            this.pendingKeyframeSnap = null;
        }
    }

    // Keep the notice visible when the transport fades away. Leave the timeline,
    // the views and their pointer events available throughout the replay.
    updateGapNotice(label) {
        if (!label) {
            if (!this.gapNotice) return;
            this.gapNotice.remove();
            this.gapNotice = null;
            return;
        }
        if (!this.gapNotice) {
            const notice = document.createElement("div");
            notice.setAttribute("role", "status");
            Object.assign(notice.style, {
                position: "fixed", left: "50%", top: "max(44px, 10%)", transform: "translateX(-50%)",
                zIndex: "9002", pointerEvents: "none", whiteSpace: "nowrap",
                font: "600 clamp(16px, 2.5vh, 32px) sans-serif", color: "white",
                background: "rgba(12, 20, 31, 0.9)", borderRadius: "0.4em", padding: "0.45em 0.8em",
            });
            document.body.appendChild(notice);
            this.gapNotice = notice;
        }
        if (this.gapNotice.textContent !== label) this.gapNotice.textContent = label;
    }

    // Function to update the play/pause button based on the state of par.paused
    updatePlayPauseButton() {
        // only do it if state changes, as it's surprisingly expensive
        if (par.paused !== this.lastParPaused) {
            this.lastParPaused = par.paused;
            this.playPauseButton.setAttribute("aria-label", par.paused ? "Play" : "Pause");
            const isMobile = window.innerWidth <= 768 || window.matchMedia('(hover: none) and (pointer: coarse)').matches;
            const buttonSize = isMobile ? 44 : 28; // 44px for mobile, 28px for desktop
            const spriteSize = 40;
            const scaleFactor = buttonSize / spriteSize;
            if (par.paused) {
                this.playPauseButton.style.backgroundPosition = `-${spriteLocations.play.col * spriteSize * scaleFactor}px -${spriteLocations.play.row * spriteSize * scaleFactor}px`;
            } else {
                this.playPauseButton.style.backgroundPosition = `-${spriteLocations.pause.col * spriteSize * scaleFactor}px -${spriteLocations.pause.row * spriteSize * scaleFactor}px`;
            }
        }
    }

    // Play/Pause toggle function
    togglePlayPause() {
        if (par.playbackLocked) return;
        par.paused = !par.paused;
        this.updatePlayPauseButton();
    }

    // Pin/Unpin toggle function
    togglePin() {
        this.pinned = !this.pinned;
        this.pinButton.setAttribute("aria-pressed", String(this.pinned));
        const isMobile = window.innerWidth <= 768 || window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        const buttonSize = isMobile ? 44 : 28; // 44px for mobile, 28px for desktop
        const spriteSize = 40;
        const scaleFactor = buttonSize / spriteSize;
        this.pinButton.style.backgroundPosition = this.pinned ? 
            `-${spriteLocations.unpin.col * spriteSize * scaleFactor}px -${spriteLocations.unpin.row * spriteSize * scaleFactor}px` : 
            `-${spriteLocations.pin.col * spriteSize * scaleFactor}px -${spriteLocations.pin.row * spriteSize * scaleFactor}px`;
    }

    // A single mute button follows both offset recordings across a gap. Keep
    // the primary audio for side-by-side comparisons that start together.
    timelineAudioHandlers() {
        const [first, ...others] = videoViews(NodeMan);
        const primary = first?.videoData?.audioHandler;
        const handlers = primary?.isInitialized ? [primary] : [];
        for (const view of others) {
            const secondary = view?.videoData?.audioHandler;
            if (secondary?.isInitialized && (!handlers.length || !first || clipStart(first, Sit) !== clipStart(view, Sit)
                || !secondary.getMuted())) handlers.push(secondary);
        }
        return handlers;
    }

    toggleAudioMute() {
        const handlers = this.timelineAudioHandlers();
        const mute = handlers.some(handler => !handler.getMuted());
        for (const handler of handlers) handler.setMuted(mute);
        this.updateAudioButton();
    }

    updateAudioButton() {
        const handlers = this.timelineAudioHandlers();
        if (!handlers.length) {
            this.audioButton.style.display = 'none';
            return;
        }

        this.audioButton.style.display = '';

        const isMobile = window.innerWidth <= 768 || window.matchMedia('(hover: none) and (pointer: coarse)').matches;
        const buttonSize = isMobile ? 44 : 28;
        const spriteSize = 40;
        const scaleFactor = buttonSize / spriteSize;

        const isMuted = handlers.every(handler => handler.getMuted());
        const location = isMuted ? spriteLocations.muted : spriteLocations.audio;
        this.audioButton.style.backgroundPosition = 
            `-${location.col * spriteSize * scaleFactor}px -${location.row * spriteSize * scaleFactor}px`;
        this.audioButton.title = isMuted ? 'Unmute Audio' : 'Mute Audio';
        this.audioButton.setAttribute("aria-label", this.audioButton.title);
    }

    jumpFrames(delta) {
        if (par.playbackLocked) return;
        par.paused = true;
        GlobalDateTimeNode.liveMode = false;
        this.setFrame(Math.max(0, Math.min(Number(this.sliderInput.max), this.sliderFrame() + delta)));
        this.updatePlayPauseButton();
        setRenderOne(true);
    }

    // Advance a single frame function
    advanceOneFrame() {
        if (par.playbackLocked) return;
        par.paused = true;
        this.updatePlayPauseButton()
        let currentFrame = this.sliderFrame();
        if (currentFrame < parseInt(this.sliderInput.max, 10)) {
            this.setFrame(currentFrame + 1);
        }
    }

    // Back a single frame function
    backOneFrame() {
        if (par.playbackLocked) return;
        par.paused = true;
        this.updatePlayPauseButton()
        let currentFrame = this.sliderFrame();
        if (currentFrame > 0) {
            this.setFrame(currentFrame - 1);
        }
    }

    // Set frame helper function
    setFrame(frame) {
        if (par.playbackLocked) return;
        this.setSliderFrame(frame);
        par.frame = frame;
    }

    setStatusOverlay(statusArray, verticalOffset = 2, name = "Analysis") {
        if (!statusArray) return this.clearStatusOverlay(name);
        const runs = statusRuns(statusArray);
        if (!runs.length) return this.clearStatusOverlay(name);
        this.analysis = {name, runs, statusArray, verticalOffset};
        this.coverage.set(name, this.analysis);
        this.statusOverlay = statusArray;
        this.statusOverlayOffset = verticalOffset;
        this.needsCanvasRedraw = true;
    }

    clearStatusOverlay(name = "Analysis") {
        if (!this.coverage.delete(name)) return;
        if (this.analysis?.name === name) {
            this.analysis = [...this.coverage.values()].findLast(r => r.statusArray);
            this.statusOverlay = this.analysis?.statusArray ?? null;
            this.statusOverlayOffset = this.analysis?.verticalOffset ?? 2;
        }
        this.needsCanvasRedraw = true;
    }

    syncVideoCoverage(id, name) {
        const view = NodeMan?.get?.(id, false);
        const next = view?.in?.showCache?.value && videoCoverage(view, Sit);
        if (next) {
            const signature = JSON.stringify(next);
            if (this.coverage.get(name)?.signature === signature) return;
            this.coverage.set(name, {name, ...next, signature});
        } else if (!this.coverage.delete(name)) return;
        this.needsCanvasRedraw = true;
        setRenderOne(true);
    }

    // Helper function to format time in timezone (HH:MM:SS.xx)
    formatTimeInTimeZone(date, offsetHours) {
        // Convert the offset to milliseconds
        const offsetMilliseconds = offsetHours * 60 * 60 * 1000;
        
        // Apply the offset
        const localTime = date.getTime();
        const localOffset = date.getTimezoneOffset() * 60000; // getTimezoneOffset returns in minutes
        const utc = localTime + localOffset;
        const targetTime = new Date(utc + offsetMilliseconds);
        
        // Format the time as HH:MM:SS.xx
        const pad = num => num.toString().padStart(2, '0');
        const hours = pad(targetTime.getHours());
        const minutes = pad(targetTime.getMinutes());
        const seconds = pad(targetTime.getSeconds());
        const centiseconds = Math.floor(targetTime.getMilliseconds() / 10).toString().padStart(2, '0');
        
        return `${hours}:${minutes}:${seconds}.${centiseconds}`;
    }

    // Get frame display text with frame number, video time, and timezone time
    getFrameDisplayText(frame) {
        // Line 1: Frame number and video time
        const videoTime = (frame / Sit.fps).toFixed(2);
        const line1 = `${frame} ${videoTime}s`;
        
        // Line 2: Time in designated timezone
        let line2 = '';
        if (GlobalDateTimeNode && GlobalDateTimeNode.dateNow) {
            const nowDate = GlobalDateTimeNode.dateNow;
            const timeInTZ = this.formatTimeInTimeZone(nowDate, GlobalDateTimeNode.getTimeZoneOffset());
            const tzName = GlobalDateTimeNode.getTimeZoneName();
            line2 = `${timeInTZ}`;
        }
        
        return line1 + '\n' + line2;
    }

    // Where the box sits for a given frame: over the slider thumb, not the mouse
    frameDisplayX(frame) {
        return this.canvas.getBoundingClientRect().left + this.frameToCanvasX(frame);
    }

    // Each editor owns its request, so closing a second, inactive editor cannot
    // clear the label for the one the user is working in.
    setTimeEditPreview(source, preview) {
        if (!preview) {
            if (this.timeEditPreview?.source !== source) return;
            this.timeEditPreview = null;
            this.timeEditDisplayBox?.hide();
            if (!this.sliderContainer.matches(':hover')) this.startFadeOut();
            return;
        }
        this.timeEditPreview = {...preview, source};
        if (!this.timeEditDisplayBox) {
            this.timeEditDisplayBox = new CValueBox({fontSize: '18px'});
            this.timeEditDisplayBox.el.style.textAlign = 'center';
            this.timeEditDisplayBox.el.style.lineHeight = '1.35';
        }
        // Paused scenes may not render another frame just because a field is hovered.
        this.sliderDiv.style.opacity = '1';
        this.sliderInput.style.opacity = '1';
        this.controlContainer.style.opacity = '1';
        this.updateFrameSlider();
        this.updateTimeEditPreview();
    }

    updateTimeEditPreview() {
        if (!this.timeEditPreview || !this.timeEditDisplayBox) return;
        const {target, text} = this.timeEditPreview;
        const frame = target === 'start' ? 0 : par._frame;
        const rect = this.sliderDiv.getBoundingClientRect();
        this.timeEditDisplayBox.el.style.bottom = `${window.innerHeight - rect.top + 8}px`;
        this.timeEditDisplayBox.show(text, this.frameDisplayX(frame));
    }

    // Show frame display box
    showFrameDisplay(frame, mouseX) {
        if (this.frameDisplayBox) {
            this.frameDisplayBox.show(this.getFrameDisplayText(frame), this.frameDisplayX(frame));
        }
    }

    // Hide frame display box
    hideFrameDisplay() {
        if (this.frameDisplayBox) {
            this.frameDisplayBox.hide();
        }
    }

    // Update frame display position and content
    updateFrameDisplay(frame, mouseX) {
        if (this.frameDisplayBox) {
            this.frameDisplayBox.update(this.getFrameDisplayText(frame), this.frameDisplayX(frame));
        }
    }

}

// Define the sprite locations by button name
const spriteLocations = {
    play: { row: 0, col: 0 }, // Play button
    pause: { row: 0, col: 1 }, // Pause button
    frameBack: { row: 1, col: 3 }, // Step one frame back
    frameAdvance: { row: 1, col: 2 }, // Step one frame forward
    start: { row: 1, col: 1 }, // Jump to start
    end: { row: 1, col: 0 }, // Jump to end
    fastRewind: { row: 2, col: 1 }, // Fast rewind
    fastForward: { row: 2, col: 0 }, // Fast forward
    pin: { row: 2, col: 2 }, // Pin button
    unpin: { row: 2, col: 3 }, // Unpin button
    audio: { row: 0, col: 4 }, // Audio button
    muted: { row: 1, col: 4 }, // Muted button
};

// Exported function to create an instance of CNodeFrameSlider
export function SetupFrameSlider(toggle) {
    const slider = new CNodeFrameSlider({ id: "FrameSlider" });
    if (toggle) {
        const button = slider.timelineButton = document.createElement("button");
        button.type = "button";
        button.title = "Expand Animation Timeline";
        button.setAttribute("aria-label", "Animation Timeline");
        button.setAttribute("aria-expanded", "false");
        button.textContent = "▴";
        button.style.cssText = "background:#233746;color:#7cdbff;border:0;border-radius:4px;min-width:24px;height:19px;margin:auto 3px;cursor:pointer;font:16px/16px system-ui";
        button.onclick = () => { button.blur(); toggle(); };
        slider.controlContainer.append(button);
    }
    return slider;
}

// Updated function to update the frame slider UI
// it does NOT change par.frame, it just updates the slider to match par.frame, and updates the play/pause button
export function updateFrameSlider(gapLabel) {
    const slider = NodeMan.get("FrameSlider");
    slider.updateFrameSlider();
    slider.updatePlayPauseButton();
    if (gapLabel !== undefined || par.paused) slider.updateGapNotice?.(gapLabel);
}
