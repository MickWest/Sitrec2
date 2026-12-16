/** @jest-environment jsdom */
import {acquirePlaybackControl, par, resetPar} from '../src/par';
import {initKeyboard, KeyMan} from '../src/KeyBoardHandler';
import {CNodeFrameSlider} from '../src/nodes/CNodeFrameSlider';
import {updateFrame} from '../src/updateFrame';
import {Globals, isFrameAdvanceBlocked, NodeMan, requiresSingleFrameMode, Sit} from '../src/Globals';

jest.mock('../src/Globals', () => ({
    Globals: {}, GlobalDateTimeNode: {liveMode: false},
    Sit: {frames: 100, fps: 30, aFrame: 0, bFrame: 99},
    NodeMan: {get: jest.fn(), exists: () => false}, setRenderOne: jest.fn(),
    requiresSingleFrameMode: jest.fn(() => false), isFrameAdvanceBlocked: jest.fn(() => false),
}));
jest.mock('../src/nodes/CNode', () => ({CNode: class { constructor(v) {this.id = v.id;} }}));
jest.mock('../src/PageStructure', () => ({getControlsContainer: () => globalThis.document.body}));
jest.mock('../src/SurfaceInteraction', () => ({registerSurfaceInteraction: jest.fn(() => jest.fn())}));
jest.mock('../src/HandleStyle', () => ({pointerHitRadius: () => 10}));
jest.mock('../src/CEventManager', () => ({EventManager: {dispatchEvent: jest.fn()}}));
jest.mock('../src/TrackEditMode', () => ({}));
jest.mock('../src/JetStuff', () => ({}));
jest.mock('../src/JetUtils', () => ({}));
jest.mock('../src/GoTo', () => ({}));
jest.mock('../src/showError', () => ({}));
jest.mock('../src/utils', () => ({}));

let slider;
beforeEach(() => {
    resetPar();
    KeyMan.clearAll();
    document.body.innerHTML = '';
    window.matchMedia = () => ({matches: false});
    globalThis.ResizeObserver = class {observe() {} disconnect() {}};
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
    slider = new CNodeFrameSlider({id: 'FrameSlider'});
    slider.sliderInput.max = '99';
    NodeMan.get.mockImplementation(id => id === 'FrameSlider' ? slider : null);
    Globals.orbitPreviewApply = jest.fn();
    initKeyboard();
});
afterEach(() => { jest.restoreAllMocks(); });

function press(key, code, repeat = false) {
    document.dispatchEvent(new KeyboardEvent('keydown', {key, code, repeat, bubbles: true, cancelable: true}));
    if (!repeat) document.dispatchEvent(new KeyboardEvent('keyup', {key, code, bubbles: true}));
}

describe('Skip Video Gaps', () => {
    beforeEach(() => {
        Globals.orbitPreviewApply = null;
        slider.sliderInput.style.opacity = '1';
        const nodes = {
            FrameSlider: slider,
            video: {videoData: {frames: 10}},
            video2: {startOffsetSeconds: 3, videoData: {frames: 10}},
        };
        NodeMan.get.mockImplementation(id => nodes[id]);
        par.frame = 10;
        par.paused = false;
    });

    test('keeps original frame coordinates and lets the user pause, scrub and step through the gap', () => {
        updateFrame(1000);
        expect(par.frame).toBe(40);
        par.frame = 10;
        par.skipVideoGaps = true;
        updateFrame(1000);
        expect(par.frame).toBe(50);
        expect(par.time).toBe(50 / 30);
        expect(slider.sliderInput.value).toBe('50');
        expect(slider.gapNotice.textContent).toBe('Skipping 3 Seconds');
        slider.sliderInput.value = '29';
        slider.sliderInput.dispatchEvent(new Event('input', {bubbles: true}));
        updateFrame(500);
        expect(slider.gapNotice).toBeFalsy();
        expect(par.frame).toBe(29);
        slider.frameAdvanceButton.click();
        expect(par.frame).toBe(30);
        slider.playPauseButton.click();
        updateFrame(1500);
        expect(par.frame).toBe(90);
        expect(slider.gapNotice).toBeFalsy();
        expect(slider.sliderInput.max).toBe('99');
    });

    test('the compressed thumb, pointer, step buttons and markers use the same scene frames', () => {
        Object.defineProperty(slider.canvas, 'offsetWidth', {value: 900});
        Object.defineProperty(slider.sliderInput, 'offsetWidth', {value: 900});
        slider.drawTimeline = jest.fn();
        slider.canvas.getContext.mockReturnValue({fillRect: jest.fn()});
        par.skipVideoGaps = true;
        par.collapseVideoGaps = true;
        par.frame = 9;
        slider.update();
        expect(slider.frameToCanvasX(10)).toBeGreaterThan(300);
        for (const f of [0, 9, 10, 25, 89, 90, 99]) {
            slider.setSliderFrame(f);
            slider.sliderInput.dispatchEvent(new Event('input', {bubbles:true}));
            expect(par.frame).toBe(f);
            expect(slider.canvasXToFrame(slider.frameToCanvasX(f))).toBe(f);
        }
        slider.setFrame(89);
        slider.frameAdvanceButton.click();
        expect(par.frame).toBe(90);
        par.collapseVideoGaps = false;
        slider.update();
        expect(slider.sliderInput.value).toBe('90');
        expect(slider.frameToCanvasX(10)).toBeLessThan(120);
        expect(par.skipVideoGaps).toBe(true);
    });

    test('respects stream blockers and the one-frame requirement of active analysis', () => {
        par.skipVideoGaps = true;
        isFrameAdvanceBlocked.mockReturnValueOnce(true);
        updateFrame(2000);
        expect(isFrameAdvanceBlocked).toHaveBeenLastCalledWith(10, 11, 90);
        expect(par.frame).toBe(10);
        requiresSingleFrameMode.mockReturnValueOnce(true);
        updateFrame(1000);
        expect(par.frame).toBe(11);
        expect(slider.gapNotice).toBeFalsy();
    });

    test('shows a single recording and wraps over the trailing gap at the original Out point', () => {
        NodeMan.get('video2').videoData = null;
        expect(slider.videoRanges()).toEqual([]);
        par.skipVideoGaps = true;
        expect(slider.videoRanges()).toEqual([{start: 0, end: 10}, undefined]);
        updateFrame(1000);
        expect(par.frame).toBe(55);
        updateFrame(1000);
        expect(par.frame).toBe(0);
        expect(slider.gapNotice).toBeFalsy();
    });

    test('the timeline mute button follows both recordings across a gap', () => {
        const audio = () => ({
            isInitialized: true, muted: true,
            setMuted(value) { this.muted = value; },
            getMuted() { return this.muted; },
        });
        const first = NodeMan.get('video').videoData.audioHandler = audio();
        const second = NodeMan.get('video2').videoData.audioHandler = audio();
        par.skipVideoGaps = true;
        slider.audioButton.click();
        expect([first.muted, second.muted]).toEqual([false, false]);
        updateFrame(2000);
        expect(par.frame).toBe(90);
        slider.audioButton.click();
        expect([first.muted, second.muted]).toEqual([true, true]);
        expect(slider.audioButton.title).toBe('Unmute Audio');
        NodeMan.get('video2').startOffsetSeconds = 0;
        slider.audioButton.click();
        expect([first.muted, second.muted]).toEqual([false, true]);
    });

    test('keeps ping-pong playback and turning the option off in place', () => {
        par.skipVideoGaps = true;
        par.pingPong = true;
        updateFrame(2400);
        expect(par.frame).toBe(99);
        expect(par.direction).toBe(-1);
        updateFrame(1300);
        expect(par.frame).toBe(50);
        par.skipVideoGaps = false;
        updateFrame(500);
        expect(par.frame).toBe(35);
        expect(slider.gapNotice).toBeFalsy();
    });
});

test('script frame steps and key repeats stay out of the scene playback controls', () => {
    const step = jest.fn(() => true);
    Globals.scriptedVideo = {_previewing:true, handleStepKey:step};
    try {
        par.paused = true;
        par.frame = 4.5;
        updateFrame(0);
        press('ArrowLeft', 'ArrowLeft');
        press('ArrowRight', 'ArrowRight', true);
        expect(step.mock.calls.map(([e]) => e.code)).toEqual(['ArrowLeft', 'ArrowRight']);
        expect(KeyMan.isKeyHeld('arrowright')).toBe(false);
        expect(par.frame).toBe(4.5);
        const input = document.body.appendChild(document.createElement('textarea'));
        input.focus();
        press('ArrowRight', 'ArrowRight');
        expect(step).toHaveBeenCalledTimes(2);
        input.blur();
        Globals.scriptedVideo._previewing = false;
        press('ArrowRight', 'ArrowRight');
        expect(par.frame).toBe(5);
    } finally {
        delete Globals.scriptedVideo;
    }
});

test('Space stops the analysis once; another Space resumes only normal playback', () => {
    const stop = jest.fn(() => control.release());
    const control = acquirePlaybackControl(stop);
    control.setFrame(12);
    press(' ', 'Space');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(par.frame).toBe(12);
    expect(par.paused).toBe(true);
    press(' ', 'Space', true);
    expect(par.paused).toBe(true);
    press(' ', 'Space');
    expect(par.paused).toBe(false);
    expect(stop).toHaveBeenCalledTimes(1);
    updateFrame(100);
    expect(par.frame).toBe(15);
});

test('transport clicks, scrubbing, stepping and the normal clock cannot take the playhead', () => {
    // Simulate a fast-forward button held before Start Point Track.
    slider.fastForwardButton.held = true;
    slider.advanceHeld = true;
    const control = acquirePlaybackControl(jest.fn());
    control.setFrame(10);
    slider.updatePlaybackControls();
    expect(slider.sliderInput.disabled).toBe(true);
    expect(slider.playPauseButton.getAttribute('aria-disabled')).toBe('true');
    expect(slider.fastForwardButton.held).toBe(false);
    expect(slider.advanceHeld).toBe(false);

    for (const button of [slider.playPauseButton, slider.startButton, slider.endButton,
        slider.frameBackButton, slider.frameAdvanceButton, slider.fastForwardButton, slider.fastRewindButton]) {
        button.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true}));
        button.click();
        button.dispatchEvent(new Event('touchend', {bubbles: true, cancelable: true}));
    }
    slider.sliderInput.value = '80';
    slider.sliderInput.dispatchEvent(new Event('input', {bubbles: true}));
    press('.', 'Period'); press(',', 'Comma'); press('ArrowRight', 'ArrowRight');
    press('i', 'KeyI'); press('o', 'KeyO');
    updateFrame(1000);
    expect(par.frame).toBe(10);
    expect(par.paused).toBe(true);
    expect(Sit.aFrame).toBe(0);
    expect(Sit.bFrame).toBe(99);
    expect(Globals.orbitPreviewApply).not.toHaveBeenCalled();

    control.release();
    slider.updatePlaybackControls();
    expect(slider.sliderInput.disabled).toBe(false);
    expect(slider.playPauseButton.getAttribute('aria-disabled')).toBe('false');
    slider.setFrame(20);
    slider.frameAdvanceButton.click();
    expect(par.frame).toBe(21);
    slider.playPauseButton.click();
    expect(par.paused).toBe(false);
});
