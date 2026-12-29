/** @jest-environment jsdom */
// A Point Track point near the top of the video lies under the view's own chrome: the header
// strip and the top resize handle. A press on the point must grab the point rather than move or
// resize the view, and a press on that chrome away from the point must still reach the chrome.
import {ObjectTracker} from '../src/CObjectTracking';
import {getInteractionRouter} from '../src/InteractionRouter';
import {makeDraggable, makeResizable} from '../src/DragResizeUtils';
import {EventManager} from '../src/CEventManager';
import {registerSurfaceInteraction} from '../src/SurfaceInteraction';
import {par} from '../src/par';

jest.mock('../src/Globals', () => ({
    Globals: {}, Sit: {frames: 20, aFrame: 0, bFrame: 19},
    NodeMan: {get: jest.fn(() => null)}, setRenderOne: jest.fn(),
    unregisterFrameBlocker: jest.fn(), UndoManager: {add: jest.fn()},
}));
jest.mock('../src/openCVLoader', () => ({getCV: () => ({}), loadOpenCV: jest.fn()}));
jest.mock('../src/jsfeatLoader', () => ({getJsfeat: jest.fn(() => null), loadJsfeat: jest.fn()}));
jest.mock('../src/CVideoData', () => ({
    interpolatePosition: (map, f) => map.get(f),
    applyAffine: (m, x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f],
    invertAffine: m => {
        const det = m.a * m.d - m.b * m.c;
        return det ? {a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det,
            e: (m.c * m.f - m.d * m.e) / det, f: (m.b * m.e - m.a * m.f) / det} : null;
    },
    viewStabilizationMatrix: (view, frame, w, h) => view.videoData.stabilizationMatrix?.(frame, w, h) ?? null,
}));
jest.mock('../src/ViewMessage', () => ({showViewMessage: jest.fn()}));
jest.mock('../src/CEventManager', () => ({EventManager: {addEventListener: jest.fn(), dispatchEvent: jest.fn()}}));
jest.mock('../src/KeyBoardHandler', () => ({
    KeyMan: {isKeyHeld: jest.fn(), clearAll: jest.fn()}, isKeyHeld: () => false,
}));
jest.mock('../src/CViewManager', () => ({ViewMan: {iterate() {}}}));
jest.mock('../src/VideoExporter', () => ({}));
jest.mock('../src/utils', () => ({}));
jest.mock('../src/showError', () => ({showError: jest.fn()}));
jest.mock('../src/AttributionOverlay', () => ({}));
jest.mock('../src/configUtils', () => ({isLocal: true}));
jest.mock('../src/i18n', () => ({t: v => v}));
jest.mock('../src/PointTrackFrequencyGraph', () => ({
    addPointTrackFrequencyMenu: jest.fn(),
    getPointTrackFrequencyAperture: jest.fn(() => null),
}));

const rect = {left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300};
let div, bar, tracker, blocker, dragStart, resizeStart;

function pointer(target, type, x, y, init = {}) {
    const e = new MouseEvent(type, {bubbles: true, cancelable: true, clientX: x, clientY: y,
        button: 0, buttons: type === 'pointerup' ? 0 : 1, ...init});
    Object.defineProperty(e, 'pointerId', {value: init.pointerId ?? 1});
    Object.defineProperty(e, 'pointerType', {value: init.pointerType ?? 'mouse'});
    target.dispatchEvent(e);
}

beforeEach(() => {
    div = document.createElement('div');
    div.style.cssText = 'left:0px;top:0px;width:400px;height:300px';
    div.getBoundingClientRect = () => rect;
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => rect;
    bar = document.createElement('div');
    bar.className = 'view-uibar';
    bar.getBoundingClientRect = () => ({...rect, bottom: 26, height: 26});
    div.append(canvas, bar);
    document.body.appendChild(div);

    // Video pixels are canvas pixels here, so the numbers below read directly.
    const view = {div, canvas, zIndex: 1, dWidth: 400, originalVideoWidth: 400,
        videoData: {videoWidth: 400, videoHeight: 300},
        getSourceAndDestCoords() {}, canvasToVideoCoordsOriginal: (x, y) => [x, y],
        mouse: {x: 0, y: 0, newPosition(e) { this.x = e.clientX; this.y = e.clientY; },
            handleMouseMove: jest.fn()},
        addHeaderRevealBlocker: fn => { blocker = fn; return () => {}; }};
    dragStart = jest.fn();
    resizeStart = jest.fn();
    makeDraggable(div, {handle: bar, viewInstance: view, onDragStart: dragStart});
    makeResizable(div, {handles: 'n', viewInstance: view, onResizeStart: resizeStart});
    div._resizeHandles.n.getBoundingClientRect = () => ({...rect, top: -5, bottom: 5, height: 10});

    tracker = new ObjectTracker(view);
    Object.assign(tracker, {enabled: true, trackX: 200, trackY: 12, trackRadius: 30});
    tracker.updateSliderStatus = jest.fn();
    tracker.hookMouseHandler();
});
afterEach(() => { getInteractionRouter(document).dispose(); div.remove(); });

test('a press on the point under the top resize handle grabs the point', () => {
    pointer(div._resizeHandles.n, 'pointerdown', 200, 2);
    pointer(document, 'pointermove', 210, 22);
    pointer(document, 'pointerup', 210, 22);
    expect(resizeStart).not.toHaveBeenCalled();
    expect([tracker.trackX, tracker.trackY]).toEqual([210, 32]);
    expect(div.style.height).toBe('300px');
});

test('a press on the point under the header grabs it; elsewhere the header still drags', () => {
    pointer(bar, 'pointerdown', 200, 15);
    pointer(document, 'pointermove', 230, 15);
    pointer(document, 'pointerup', 230, 15);
    expect(dragStart).not.toHaveBeenCalled();
    expect(tracker.trackX).toBe(230);

    pointer(bar, 'pointerdown', 350, 15);
    pointer(document, 'pointerup', 350, 15);
    expect(dragStart).toHaveBeenCalledTimes(1);
});

test('the header stays down over the point, and a disabled tracker claims nothing', () => {
    expect(blocker(200, 15)).toBe(true);
    expect(blocker(350, 15)).toBe(false);

    tracker.enabled = false;
    expect(blocker(200, 15)).toBe(false);
    pointer(bar, 'pointerdown', 200, 15);
    pointer(document, 'pointerup', 200, 15);
    expect(dragStart).toHaveBeenCalledTimes(1);
});

test('a displayed track that is not selected cannot grab the pointer or delete a point', () => {
    tracker.trackId = 'inactive';
    tracker.trackedPositions.set(0, {x: 200, y: 12});
    tracker.manualKeyframes.add(0);
    tracker.videoView.mouse.x = 200;
    tracker.videoView.mouse.y = 12;
    const keydown = EventManager.addEventListener.mock.calls.at(-1)[1];
    keydown({key: 'Delete'});
    expect(tracker.trackedPositions.has(0)).toBe(true);
    expect(blocker(200, 12)).toBe(false);
    pointer(bar, 'pointerdown', 200, 15);
    pointer(document, 'pointerup', 200, 15);
    expect(dragStart).toHaveBeenCalledTimes(1);
    expect(tracker.trackX).toBe(200);
});

test('a shift-click on the picture puts a user point there, and the press drags it on', () => {
    const canvas = div.querySelector('canvas');
    const frame = Math.floor(par.frame);
    // Without Shift, a press away from the cursor is not the tracker's.
    pointer(canvas, 'pointerdown', 100, 150);
    pointer(document, 'pointerup', 100, 150);
    expect(tracker.trackedPositions.has(frame)).toBe(false);

    pointer(canvas, 'pointerdown', 100, 150, {shiftKey: true});
    expect([tracker.trackX, tracker.trackY]).toEqual([100, 150]);
    expect(tracker.trackedPositions.get(frame)).toEqual({x: 100, y: 150});
    expect(tracker.manualKeyframes.has(frame)).toBe(true);
    pointer(document, 'pointermove', 110, 160, {shiftKey: true});
    pointer(document, 'pointerup', 110, 160);
    expect(tracker.trackedPositions.get(frame)).toEqual({x: 110, y: 160});
});

test('a shift-click inside the cursor circle moves the cursor to the click, and does not grab it', () => {
    const canvas = div.querySelector('canvas');
    const frame = Math.floor(par.frame);
    Object.assign(tracker, {trackX: 200, trackY: 150});
    pointer(canvas, 'pointerdown', 210, 160, {shiftKey: true});
    pointer(document, 'pointerup', 210, 160);
    expect([tracker.trackX, tracker.trackY]).toEqual([210, 160]);
    expect(tracker.trackedPositions.get(frame)).toEqual({x: 210, y: 160});
    expect(tracker.manualKeyframes.has(frame)).toBe(true);
});

test('on a stabilized picture the cursor cannot be grabbed, and a shift-click turns stabilization off', () => {
    const {showViewMessage} = require('../src/ViewMessage');
    const canvas = div.querySelector('canvas');
    const frame = Math.floor(par.frame);
    const vd = tracker.videoView.videoData;
    // The picture is drawn 5 px right and 3 px up.
    Object.assign(vd, {stabilizationEnabled: true, stabilizationData: new Map([[frame, {x: 0, y: 0}]]),
        stabilizationReferencePoint: {x: 0, y: 0},
        stabilizationMatrix: () => ({a: 1, b: 0, c: 0, d: 1, e: 5, f: -3}),
        setStabilizationEnabled(on) { this.stabilizationEnabled = on; }});
    Object.assign(tracker, {trackX: 200, trackY: 150});
    expect(tracker.grabAt(200, 150)).toBeNull();
    // The click is on the object as the stabilized picture shows it: the point
    // is where the object is on the frame's own picture.
    pointer(canvas, 'pointerdown', 100, 150, {shiftKey: true});
    pointer(document, 'pointerup', 100, 150);
    expect(vd.stabilizationEnabled).toBe(false);
    expect(showViewMessage).toHaveBeenLastCalledWith(tracker.videoView, 'tracking.stabilizeToggle.offForTracking');
    expect(tracker.trackedPositions.get(frame)).toEqual({x: 95, y: 153});
});

test('shift-click leaves Shift to the header and to tools above it', () => {
    pointer(bar, 'pointerdown', 350, 15, {shiftKey: true});
    pointer(document, 'pointerup', 350, 15);
    expect(dragStart).toHaveBeenCalledTimes(1);
    expect(tracker.trackX).toBe(200);

    // A tool with a Shift press of its own, on the same layer as the video and at the priority
    // of the manual tracking handles.
    const begin = jest.fn();
    const dispose = registerSurfaceInteraction(div, {view: {zIndex: 1}, intent: {priority: 70},
        hitTest: () => ({}), begin});
    pointer(div.querySelector('canvas'), 'pointerdown', 100, 150, {shiftKey: true});
    pointer(document, 'pointerup', 100, 150);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(tracker.trackX).toBe(200);
    dispose();
});


const touch = {pointerType: 'touch'};

test('touch places a point on release, never during a pan, pinch or cancelled gesture', () => {
    const {canvas} = tracker.videoView;
    const pan = jest.fn(), pinch = jest.fn();
    registerSurfaceInteraction(canvas, {
        view: tracker.videoView, navigation: true, intent: {priority: 0}, move: pan,
    }).adapter.beginTouches = pinch;
    const frame = Math.floor(par.frame);
    pointer(canvas, 'pointerdown', 100, 150, touch);
    pointer(document, 'pointermove', 120, 160, touch);
    pointer(document, 'pointerup', 120, 160, touch);
    expect(pan).toHaveBeenCalled();
    pointer(canvas, 'pointerdown', 100, 150, touch);
    pointer(canvas, 'pointerdown', 200, 150, {...touch, pointerId: 2});
    pointer(document, 'pointerup', 200, 150, {...touch, pointerId: 2});
    pointer(document, 'pointerup', 100, 150, touch);
    expect(pinch).toHaveBeenCalled();
    pointer(canvas, 'pointerdown', 100, 150, touch);
    pointer(document, 'pointercancel', 100, 150, touch);
    pointer(canvas, 'pointerdown', 100, 150, touch);
    expect(tracker.trackedPositions.has(frame)).toBe(false);
    pointer(document, 'pointerup', 100, 150, touch);
    expect(tracker.trackedPositions.get(frame)).toEqual({x: 100, y: 150});
    expect(tracker.manualKeyframes.has(frame)).toBe(true);
});

test('touch holds open video adjustments without placing a point', () => {
    jest.useFakeTimers();
    try {
        const {canvas, mouse} = tracker.videoView;
        mouse.handleContextMenu = jest.fn();
        pointer(canvas, 'pointerdown', 100, 150, touch);
        jest.advanceTimersByTime(550);
        pointer(document, 'pointerup', 100, 150, touch);
        expect(mouse.handleContextMenu).toHaveBeenCalledTimes(1);
        expect(tracker.trackedPositions.size).toBe(0);
    } finally {
        jest.useRealTimers();
    }
});

test('touch picks the nearest keyframe with finger padding while a mouse misses', () => {
    for (const [frame, x] of [[1, 100], [2, 130]]) {
        tracker.trackedPositions.set(frame, {x, y: 150});
        tracker.manualKeyframes.add(frame);
    }
    expect(tracker.grabAt(120, 150)).toBeNull();
    expect(tracker.grabAt(120, 150, touch)?.keyframe).toBe(2);
    expect(tracker.grabAt(155, 150, touch)).toBeNull();
    tracker.editHeadOnly = true;
    expect(tracker.grabAt(120, 150, touch)).toBeNull();
});

test('a finger can drag a small cursor without snapping to the finger', () => {
    const {canvas} = tracker.videoView;
    Object.assign(tracker, {trackX: 200, trackY: 150, trackRadius: 3});
    pointer(canvas, 'pointerdown', 220, 150, touch);
    pointer(document, 'pointermove', 230, 170, touch);
    pointer(document, 'pointerup', 230, 170, touch);
    expect([tracker.trackX, tracker.trackY]).toEqual([210, 170]);
});

test('a stationary tap near the cursor places a point even inside its padding', () => {
    const {canvas} = tracker.videoView;
    Object.assign(tracker, {trackX: 200, trackY: 150, trackRadius: 3});
    pointer(canvas, 'pointerdown', 215, 150, touch);
    pointer(document, 'pointerup', 215, 150, touch);
    expect(tracker.trackedPositions.get(Math.floor(par.frame))).toEqual({x: 215, y: 150});
});
