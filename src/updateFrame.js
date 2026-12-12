import {par} from "./par";
import {GlobalDateTimeNode, Globals, isFrameAdvanceBlocked, NodeMan, requiresSingleFrameMode, setRenderOne, Sit} from "./Globals";
import {advanceVideoPlayback, playbackVideoGaps, videoGapLabel} from "./VideoTiming";
import {isKeyHeld, keyHeldTime, KeyMan} from "./KeyBoardHandler";
import {updateFrameSlider} from "./nodes/CNodeFrameSlider";
import {UpdatePRFromEA} from "./JetStuff";
import {Frame2Az, Frame2El} from "./JetUtils";
import {clampSitFrameRange} from "./UpdateSitFrames";
import {showGoToDialog} from "./GoToDialog";


let hookedKeys = false;

// given the elapsed time since this was last called,
// update the frame number and time based on the current state of the controls
export function updateFrame(elapsed) {

    if (par.playbackLocked) {
        updateFrameSlider();
        par.time = par.frame / Sit.fps;
        return;
    }

    if (!hookedKeys) {
        if (KeyMan) {
            KeyMan.key('arrowright').onDown(() => {
                par.frame  = Math.floor(par.frame) + 1;
                if (par.frame > Sit.frames - 1) par.frame = Sit.frames - 1;

            });

            KeyMan.key('arrowleft').onDown(() => {
                par.frame = Math.floor(par.frame) - 1;
                if (par.frame < 0) par.frame = 0;

            });

            // "G" = Go To: one prompt that takes a frame number, a two-line
            // element set, a date and/or time, a coordinate in any supported
            // format, or a place name — tried in that order.
            // The initKeyboard() dispatch bails on text-input focus, so this only
            // fires outside input fields (and the prompt's own field is isolated).
            KeyMan.key('g').onDown((e) => {
                // showPrompt focuses its input synchronously, so without this the
                // browser's default action types the "g" that opened the dialog
                // straight into it.
                e?.preventDefault();
                showGoToDialog();
            });

            hookedKeys = true;
        }
    }


    const dt = elapsed;

    clampSitFrameRange();
    const A = Sit.aFrame;
    const B = Sit.bFrame;
    // Analysis that needs every source frame keeps its one-frame stepping.
    const singleFrameMode = !par.paused && requiresSingleFrameMode();
    const gaps = !par.paused && !singleFrameMode && par._frameOverride === undefined && !Globals.orbitPreviewApply
        ? playbackVideoGaps(NodeMan, Sit, par) : [];

    // dt is in milliseconds, so divide by 1000 to get seconds
    // then multiply by the frames per second to get the number of frames
    // to advance
    let frameStep = dt / 1000 * Sit.fps;

    if (isKeyHeld('arrowup')) {
        par.frame -= 10 * frameStep;
        par.paused = true;
        GlobalDateTimeNode.liveMode = false;
    } else if (isKeyHeld('arrowdown')) {
        par.frame += 10 * frameStep;
        par.paused = true;
        GlobalDateTimeNode.liveMode = false;
    } else if (keyHeldTime('arrowleft')>100) {
        par.frame -= frameStep
        par.paused = true;
        GlobalDateTimeNode.liveMode = false;
    } else if (keyHeldTime('arrowright')>100) {
        par.frame += frameStep
        par.paused = true;
        GlobalDateTimeNode.liveMode = false;
    } else if (!par.paused && !par.noLogic) {
        // Frame advance with no controls (i.e. just playing)
        // time is advanced based on frames in the video
        // Sit.simSpeed is how much the is speeded up from reality
        // so 1.0 is real time, 0.5 is half speed, 2.0 is double speed
        // par.frame is the frame number in the video
        // (par.frame * Sit.simSpeed) is the time (based on frame number) in reality

        // Playback speed scales the clock outside compressed gaps.
        const speed = par.playbackSpeed ?? 1;
        let nextFrame = Math.floor(par.frame) + (par.direction > 0 ? 1 : -1);
        
        // Handle wrapping for nextFrame calculation (so blockers see the correct target)
        if (nextFrame > B) {
            nextFrame = par.pingPong ? B : A;
        } else if (nextFrame < A) {
            nextFrame = par.pingPong ? A : B;
        }
        
        // Streaming also checks the actual target, which can be several frames
        // away at high playback speed or after a slow render.
        const target = gaps.length
            ? advanceVideoPlayback(par.frame, dt / 1000 * par.direction, Sit.fps * speed, gaps)
            : par.frame + frameStep * par.direction * speed;
        let playbackTarget = singleFrameMode ? nextFrame : target;
        if (playbackTarget > B) playbackTarget = par.pingPong ? B : A;
        if (playbackTarget < A) playbackTarget = par.pingPong ? A : B;
        if (isFrameAdvanceBlocked(Math.floor(par.frame), nextFrame, Math.floor(playbackTarget))) {
            // Stay on current frame, request another render to check again
            setRenderOne(true);
        } else {
            if (singleFrameMode) {
                par.frame = nextFrame;
                // Handle ping-pong direction change
                if (par.pingPong) {
                    if (nextFrame >= B) par.direction = -1;
                    else if (nextFrame <= A) par.direction = 1;
                }
            } else {
                par.frame = target;
                // A-B wrapping for non-single-frame mode
                if (par.frame > B) {
                    if (par.pingPong) {
                        par.frame = B;
                        par.direction = -par.direction;
                    } else {
                        par.frame = A;
                    }
                }
            }
        }
    }

    if (par.frame > B) {
        par.frame = B;
        if (par.pingPong) par.direction = -par.direction
    }
    if (par.frame < A) {
        par.frame = A;
        if (par.pingPong) par.direction = -par.direction
    }

    const beforeSliderFrame = par.frame;

    updateFrameSlider(par.paused ? "" : videoGapLabel(gaps, par.frame, Sit.fps));

    // Orbit preview: par.frame is the orbit shot index. Apply the camera pose
    // and time for that shot before the node update cascade reads par.frame.
    if (Globals.orbitPreviewApply) {
        Globals.orbitPreviewApply();
    }

    // if the the frame was changed by the slider, turn off live mode
    if (par.frame !== beforeSliderFrame) {
        GlobalDateTimeNode.liveMode = false;
    }

    // par time no longer controls things, but we update it for the UI display
    par.time = par.frame / Sit.fps

    // legacy code for gimbal, etc. Most sitches should NOT have an azSlider.
    if (Sit.azSlider) {
        const oldAz = par.az;
        const oldEl = par.el;
        par.az = Frame2Az(par.frame)
        par.el = Frame2El(par.frame)
        if (par.az !== oldAz || par.el !== oldEl || par.needsGimbalBallPatch) {
            UpdatePRFromEA()
        }

    }
}
