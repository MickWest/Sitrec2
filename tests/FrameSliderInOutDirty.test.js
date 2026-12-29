/** @jest-environment jsdom */
// The In and Out frames are saved with the sitch, so changing them on the frame slider (dragging
// a limit, or double-clicking outside the range to reset one) marks the sitch as changed, as
// does undoing or redoing a drag.
import {jest} from '@jest/globals';
import {par, resetPar, acquirePlaybackControl} from '../src/par';
import {CNodeFrameSlider} from '../src/nodes/CNodeFrameSlider';
import {GraphEditor} from '../src/timeline/GraphEditor';
import {markSitchDirty, NodeMan, setRenderOne, Sit} from '../src/Globals';
import {registerSurfaceInteraction} from '../src/SurfaceInteraction';

jest.mock('../src/Globals', () => ({
    Globals: {}, GlobalDateTimeNode: {liveMode: false},
    Sit: {frames: 100, fps: 30, aFrame: 0, bFrame: 99},
    NodeMan: {get: jest.fn(), exists: () => false}, setRenderOne: jest.fn(), markSitchDirty: jest.fn(),
    requiresSingleFrameMode: () => false, isFrameAdvanceBlocked: () => false,
}));
jest.mock('../src/nodes/CNode', () => ({CNode: class { constructor(v) {this.id = v.id;} }}));
jest.mock('../src/PageStructure', () => ({getControlsContainer: () => globalThis.document.body}));
jest.mock('../src/SurfaceInteraction', () => ({registerSurfaceInteraction: jest.fn(() => jest.fn())}));
jest.mock('../src/HandleStyle', () => ({pointerHitRadius: () => 10}));
jest.mock('../src/CEventManager', () => ({EventManager: {dispatchEvent: jest.fn()}}));
jest.mock('../src/showError', () => ({}));

let slider, limits;

test("cache and analysis tools can publish and clear their own coverage independently", () => {
    const measured = [1, 2, 3];
    slider.setStatusOverlay(measured, 2, "Point Track");
    slider.setStatusOverlay([0, 1], 4, "Motion Analysis");
    NodeMan.get.mockReturnValueOnce({visible:false, in:{showCache:{value:true}}, startOffsetSeconds:2,
        videoData:{frames:1, imageCache:[{width:4}]}});
    slider.syncVideoCoverage("video2", "V2 cache");
    expect([...slider.coverage.keys()]).toEqual(["Point Track", "Motion Analysis", "V2 cache"]);
    expect(slider.coverage.get("V2 cache").runs[0].start).toBe(60);
    slider.setStatusOverlay([0, 0], 4, "Motion Analysis");
    slider.syncVideoCoverage("video2", "V2 cache");
    expect(slider.statusOverlay).toBe(measured);
    expect([...slider.coverage.keys()]).toEqual(["Point Track"]);
    slider.clearStatusOverlay("Point Track");
    expect(slider.coverage.size).toBe(0);
    expect(slider.statusOverlay).toBeNull();
});

// Canvas x of a frame: the center of the 16 px thumb moves 990 px over the 99 frames after
// the first, in a 1006 px range input, so 10 px per frame.
const x = frame => 8 + frame * 10;
const at = frame => ({clientX: x(frame), clientY: 20});

beforeEach(() => {
    resetPar();
    document.body.innerHTML = '';
    window.matchMedia = () => ({matches: false});
    globalThis.ResizeObserver = class {observe() {} disconnect() {}};
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
    registerSurfaceInteraction.mockClear();
    slider = new CNodeFrameSlider({id: 'FrameSlider'});
    Object.defineProperty(slider.sliderInput, 'offsetWidth', {value: 1006});
    limits = registerSurfaceInteraction.mock.calls.map(call => call[1]).find(options => options.profile === 'limits');
    Object.assign(Sit, {aFrame: 40, bFrame: 60});
    markSitchDirty.mockClear();
});
afterEach(() => { jest.restoreAllMocks(); });

test('docked In and Out handles receive drags through the timeline and release outside it', () => {
    const editor = new GraphEditor({frames: () => Sit.frames, slider: () => slider});
    editor.transport = document.createElement('div');
    editor.root.append(editor.transport);
    editor.transport.append(slider.sliderContainer);
    slider.sliderDiv.getBoundingClientRect = () => ({width:1006, height:20});
    // Exercise the real document-level gesture router, including the panel's
    // event boundary. Hover puts the canvas on top, touch starts on the input.
    const unregister = jest.requireActual('../src/SurfaceInteraction')
        .registerSurfaceInteraction(slider.sliderDiv, limits);
    const send = (el, type, frame) => el.dispatchEvent(new MouseEvent(type, {
        clientX:x(frame), clientY:4, button:0, buttons:type === 'pointerup' ? 0 : 1,
        bubbles:true, cancelable:true
    }));
    try {
        send(slider.canvas, 'pointerdown', 40);
        expect(slider.draggingALimit).toBe(true);
        send(document.body, 'pointermove', 15);
        send(document.body, 'pointerup', 15);
        expect(slider.draggingALimit).toBe(false);
        expect(Sit.aFrame).toBe(15);
        send(slider.sliderInput, 'pointerdown', 60);
        expect(slider.draggingBLimit).toBe(true);
        send(slider.sliderInput, 'pointermove', 85);
        send(slider.sliderInput, 'pointerup', 85);
        expect(slider.draggingBLimit).toBe(false);
        expect(Sit.bFrame).toBe(85);
    } finally {
        unregister();
        editor.root.remove();
    }
});

test('dragging a limit to another frame marks the sitch changed', () => {
    limits.begin(at(40), {limit: 'A'});
    limits.move(at(40));
    limits.end(at(40));
    expect(markSitchDirty).not.toHaveBeenCalled();   // released where it started

    limits.begin(at(40), {limit: 'A'});
    limits.move(at(20));
    limits.end(at(20));
    expect(Sit.aFrame).toBe(20);
    expect(markSitchDirty).toHaveBeenCalled();

    markSitchDirty.mockClear();
    limits.begin(at(60), {limit: 'B'});
    limits.move(at(80));
    limits.end(at(80));
    expect(Sit.bFrame).toBe(80);
    expect(markSitchDirty).toHaveBeenCalled();
});

test('undoing or redoing a drag marks the sitch changed', () => {
    limits.restore({a: 40, b: 60});
    expect(markSitchDirty).toHaveBeenCalledTimes(1);
});

test('double-clicking outside the range resets that limit and marks the sitch changed', () => {
    const doubleClick = frame => slider.sliderDiv.dispatchEvent(new MouseEvent('dblclick', {...at(frame), bubbles: true}));
    doubleClick(50);   // inside the range: nothing to reset
    expect(markSitchDirty).not.toHaveBeenCalled();
    doubleClick(10);
    expect(Sit.aFrame).toBe(0);
    expect(markSitchDirty).toHaveBeenCalledTimes(1);
    doubleClick(90);
    expect(Sit.bFrame).toBe(99);
    expect(markSitchDirty).toHaveBeenCalledTimes(2);
});

test('a released or cancelled playhead drag requests the selected frame at normal quality', () => {
    const down = () => slider.sliderInput.dispatchEvent(new MouseEvent('pointerdown', {button:0, bubbles:true}));
    par.frame = 55;
    for (const end of ['pointerup', 'pointercancel', 'blur']) {
        down();
        expect(slider.scrubbing).toBe(true);
        setRenderOne.mockClear();
        window.dispatchEvent(new Event(end));
        expect(slider.scrubbing).toBe(false);
        expect(slider.scrubReleaseFrame).toBe(55);
        expect(setRenderOne).toHaveBeenCalledTimes(1);
    }
    // A programmatic seek or keyboard adjustment does not enter the drag path.
    slider.sliderInput.dispatchEvent(new Event('input'));
    expect(slider.scrubbing).toBe(false);
});

test.each(["pointerup", "pointercancel", "lostpointercapture", "blur"])("transport releases on %s", type => {
    const button = slider.frameAdvanceButton;
    button.setPointerCapture = jest.fn();
    const pointer = name => Object.assign(new MouseEvent(name, {bubbles: true}), {pointerId: 8});
    button.dispatchEvent(pointer("pointerdown"));
    expect(button.setPointerCapture).toHaveBeenCalledWith(8);
    expect(slider.advanceHeld).toBe(true);
    if (type === "blur") window.dispatchEvent(new Event(type));
    else button.dispatchEvent(pointer(type));
    expect(slider.advanceHeld).toBe(false);
});

test("transport buttons and frame slider are keyboard accessible", () => {
    expect(slider.sliderInput.tabIndex).toBe(0);
    expect(slider.fastForwardButton.tagName).toBe("BUTTON");
    slider.setFrame(20);
    slider.fastForwardButton.click();
    expect(par.frame).toBe(30);
    acquirePlaybackControl(() => {});
    slider.updatePlaybackControls();
    expect(slider.fastForwardButton.disabled).toBe(true);
    expect(slider.pinButton.disabled).toBe(false);
});

test("keyboard focus keeps frame arrows, pointer scrubbing gives Space back to the scene", () => {
    const range = slider.sliderInput;
    const scene = jest.fn();
    const send = (key, target) => target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true}));
    send("Tab", document);
    document.addEventListener("keydown", scene);
    try {
        range.focus();
        expect(send("ArrowRight", range)).toBe(true);
        expect(scene).not.toHaveBeenCalled();
        range.dispatchEvent(new MouseEvent("pointerdown", {bubbles:true}));
        send(" ", range);
        expect(scene).toHaveBeenCalledTimes(1);
    } finally {
        document.removeEventListener("keydown", scene);
    }
});
