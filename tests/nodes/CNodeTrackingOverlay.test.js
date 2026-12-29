import {Vector3} from "three";

jest.mock("../../src/nodes/CNodeViewUI", () => ({
    CNodeViewUI: class {}
}));

jest.mock("../../src/assert", () => ({
    assert: jest.fn()
}));

jest.mock("../../src/Globals", () => ({
    setRenderOne: jest.fn(),
    Globals: {exportTagNumber: 0},
    NodeMan: {},
    Sit: {frames: 0},
    Units: {speed: {toM: 1, abbrev: "m/s"}, big: {toM: 1852}}
}));

jest.mock("../../src/utils", () => ({
    radians: (degrees) => degrees * Math.PI / 180
}));

jest.mock("../../src/nodes/CNodeControllerVarious", () => ({
    extractFOV: (value) => value
}));

// Settable, so a test can produce a real drag delta rather than a zero one. Jest
// permits a mock factory to close over a variable whose name begins with "mock".
let mockMouseCanvas = [0, 0];

jest.mock("../../src/ViewUtils", () => ({
    mouseToCanvas: () => mockMouseCanvas
}));

jest.mock("../../src/nodes/CNodeVideoView", () => ({
    CNodeVideoView: class {}
}));

jest.mock("../../src/CEventManager", () => ({
    EventManager: {
        addEventListener: jest.fn(),
        removeEventListener: jest.fn()
    }
}));

const {NodeMan, Sit, Units} = require("../../src/Globals");
const {CNodeTrackingOverlay, CNodeVideoTrackKeyframeB} = require("../../src/nodes/CNodeTrackingOverlay.js");

test("Point B speed uses scene elapsed time, including changes to the simulation speed", () => {
    Object.assign(Sit, {fps: 30, simSpeed: 30});
    const overlay = Object.assign(Object.create(CNodeTrackingOverlay.prototype), {
        usePointB: true, updateCurve: jest.fn(), formatDistance: String,
        sizeSolution: jest.fn(() => [0, 30].map(frame => ({frame, range: 10, position: new Vector3(frame, 0, 0)}))),
    });
    try {
        overlay.updateSizeSolution();
        expect(overlay.sizeSpeedText).toBe("1.0 m/s");
        Sit.simSpeed = 1;
        overlay.recalculate();
        expect(overlay.sizeSpeedText).toBe("30.0 m/s");
        overlay.recalculate();
        expect(overlay.sizeSolution).toHaveBeenCalledTimes(2);
    } finally {
        delete Sit.fps;
        delete Sit.simSpeed;
    }
});

test("analysis receives only placed B angular measurements, independent of assumed physical size", () => {
    const overlay = {
        usePointB: true,
        keyframes: [{frame: 0, x: 0, y: 0, bPoint: {x: 1, y: 0, edited: true}},
            {frame: 2, x: 0, y: 0, bPoint: {x: 1, y: 0, edited: false}}],
        pointsXY: [[0, 0], [0, 0], [0, 0]],
        ensureOverlayGeometryReady: () => true,
        rayForVideoXY: (_los, _fov, x) => new Vector3(x * .01, 0, 1).normalize(),
        in: {cameraLOSNode: {getValueFrame: () => ({position: new Vector3(), heading: new Vector3(0, 0, 1)})},
            fovNode: {getValueFrame: () => 30}},
    };
    const measured = CNodeTrackingOverlay.prototype.getValueFrame.call(overlay, 0);
    expect(measured.angularSize.minDeg).toBeCloseTo(.9 * Math.atan(.01) * 180 / Math.PI, 8);
    expect(CNodeTrackingOverlay.prototype.getValueFrame.call(overlay, 1).angularSize).toBeNull();
    expect(CNodeTrackingOverlay.prototype.getValueFrame.call(overlay, 2).angularSize).toBeNull();
    overlay.usePointB = false;
    expect(CNodeTrackingOverlay.prototype.getValueFrame.call(overlay, 0).angularSize).toBeNull();
});

describe("CNodeTrackingOverlay no-video guards", () => {
    test("getValueFrame falls back to camera LOS when video geometry is unavailable", () => {
        const baseLOS = {
            position: new Vector3(1, 2, 3),
            heading: new Vector3(0, 0, -1),
            up: new Vector3(0, 1, 0),
            right: new Vector3(1, 0, 0)
        };

        const overlay = {
            in: {
                cameraLOSNode: {
                    getValueFrame: jest.fn(() => baseLOS)
                },
                fovNode: {
                    getValueFrame: jest.fn(() => 30)
                }
            },
            overlayView: {
                videoWidth: 0,
                videoHeight: 0,
                originalVideoWidth: 0,
                originalVideoHeight: 0
            },
            hasVideoGeometry: CNodeTrackingOverlay.prototype.hasVideoGeometry,
            ensureOverlayGeometryReady: CNodeTrackingOverlay.prototype.ensureOverlayGeometryReady
        };

        const result = CNodeTrackingOverlay.prototype.getValueFrame.call(overlay, 0);

        expect(result).toBe(baseLOS);
        expect(overlay.in.cameraLOSNode.getValueFrame).toHaveBeenCalledWith(0);
        expect(result.heading.equals(baseLOS.heading)).toBe(true);
    });

    test("updateCurve keeps placeholder points finite before a video is loaded", () => {
        const originalFrames = Sit.frames;
        Sit.frames = 3;

        const overlay = {
            keyframes: [],
            overlayView: {
                widthPx: 640,
                heightPx: 480,
                videoWidth: 0,
                videoHeight: 0,
                originalVideoWidth: 0,
                originalVideoHeight: 0
            },
            hasVideoGeometry: CNodeTrackingOverlay.prototype.hasVideoGeometry,
            getFallbackTrackPoint: CNodeTrackingOverlay.prototype.getFallbackTrackPoint
        };

        try {
            CNodeTrackingOverlay.prototype.updateCurve.call(overlay);

            expect(overlay.pointsXY).toEqual([
                [320, 240],
                [320, 240],
                [320, 240]
            ]);

            for (const [x, y] of overlay.pointsXY) {
                expect(Number.isFinite(x)).toBe(true);
                expect(Number.isFinite(y)).toBe(true);
            }
        } finally {
            Sit.frames = originalFrames;
        }
    });
});

describe("Point B counts as a measurement only once it has moved", () => {
    // A B handle starts at DEFAULT_B_OFFSET_PIXELS from its A keyframe. That default
    // offset is not a measurement, and must never reach the range, speed or start
    // distance paths. Only the drag bookkeeping is under test, so the view and
    // partner plumbing is stubbed.
    function makeB(x, y) {
        const b = Object.create(CNodeVideoTrackKeyframeB.prototype);
        b.x = x;
        b.y = y;
        b.isB = true;
        b.edited = false;
        b.dragging = false;
        b.partner = {frame: 0};
        return b;
    }

    test("a click that does not move the handle leaves it unmeasured", () => {
        const b = makeB(100, 50);

        b.startDrag(0, 0);
        b.noteDragged();

        expect(b.edited).toBe(false);
    });

    test("a drag that moves the handle promotes it to a measurement", () => {
        const b = makeB(100, 50);

        b.startDrag(0, 0);
        b.x = 118;                  // onMouseDrag writes straight to x and y
        b.noteDragged();

        expect(b.edited).toBe(true);
    });

    test("a B carried along by its A keyframe does not become a measurement", () => {
        const video = {
            videoToCanvasCoordsOriginal: (x, y) => [x, y],
            canvasToVideoCoordsOriginal: (x, y) => [x, y]
        };

        const b = makeB(120, 50);
        b.video = video;

        const a = {
            video,
            x: 100,
            y: 50,
            isB: false,
            dragging: true,
            bPoint: b,
            get cX() { return this.x; },
            get cY() { return this.y; }
        };

        const overlay = {
            draggable: [a, b],
            lastMouseX: 0,
            lastMouseY: 0,
            recalculateCascade: jest.fn()
        };

        mockMouseCanvas = [10, 0];
        try {
            CNodeTrackingOverlay.prototype.onMouseDrag.call(overlay, {}, 0, 0);
        } finally {
            mockMouseCanvas = [0, 0];
        }

        // A moved, and carried B with it, so the AB span is unchanged...
        expect(a.x).toBe(110);
        expect(b.x).toBe(130);
        // ...but the user never touched B, so it is still not a measurement.
        expect(b.edited).toBe(false);
    });
});

jest.mock("../../src/nodes/CNodeTrack", () => ({CNodeTrack: class {}}));
const {CNodeLOSTraversePerspective} = require("../../src/nodes/CNodeLOSTraversePerspective");

describe("Perspective traverse from three measured rays", () => {
    const origin = new Vector3(6378137, 0, 0);
    // The start distance is a slant range, including for an off-axis mark.
    function solve(point, sensor = () => origin, times = [0, 1, 2]) {
        const LOS = {
            frames: 5,
            keyframes: times.map(frame => ({frame})),
            curveType: "Perspective",
            v: f => ({position: sensor(f), heading: point(f).clone().sub(sensor(f)).normalize()}),
        };
        const node = {in: {LOS, startDist: {v: () => point(times[0]).distanceTo(sensor(times[0]))}}};
        CNodeLOSTraversePerspective.prototype.recalculate.call(node);
        return node;
    }

    test("constant depth preserves 0, 400, 800 px at focal length 1000", () => {
        const point = f => origin.clone().add(new Vector3(400 * f, 0, 1000));
        const result = solve(point);
        expect(result.perspectiveMissRadians).toBeCloseTo(0, 10);
        result.array.forEach(({position, bad}, f) => {
            const p = position.clone().sub(origin);
            expect(bad).toBe(false);
            expect(1000 * p.x / p.z).toBeCloseTo(f * 400, 7);
            expect(p.z).toBeCloseTo(1000, 7);
        });
    });

    test("pure vertical motion preserves the nonlinear image curve and linear world track", () => {
        const frames = Sit.frames;
        Sit.frames = 5;
        const point = f => origin.clone().add(new Vector3(0, 225 * f, 1000 + 250 * f));
        const overlay = {
            curveType: "Perspective",
            keyframes: [0, 2, 4].map(frame => ({frame, x: 20, y: 225 * frame / (1 + .25 * frame)})),
        };
        try {
            CNodeTrackingOverlay.prototype.updateCurve.call(overlay);
            const result = solve(point, () => origin, [0, 2, 4]);
            result.array.forEach(({position}, f) => {
                expect(position.distanceTo(point(f))).toBeLessThan(1e-7);
                expect(overlay.pointsXY[f][1]).toBeCloseTo(225 * f / (1 + .25 * f), 8);
            });
        } finally {
            Sit.frames = frames;
        }
    });

    test("moving sensor, off-axis start, unequal and fractional sample times", () => {
        const point = f => origin.clone().add(new Vector3(500 + 40 * f, 24 * f, 1800 - 5 * f));
        const sensor = f => origin.clone().add(new Vector3(f * f, -7 * f, 8 * f));
        const result = solve(point, sensor, [.125, 1.25, 3.875]);
        result.array.forEach(({position, bad}, f) => {
            expect(bad).toBe(false);
            expect(position.distanceTo(point(f))).toBeLessThan(1e-6);
        });
    });

    test("parallel or reversing rays do not provide a positive range solution", () => {
        for (const x of [[0, 0, 0], [0, 10, -10]]) {
            const result = solve(f => origin.clone().add(new Vector3(x[f] ?? 0, 0, 1000)));
            expect(result.perspectiveMissRadians).toBeNull();
            expect(result.array.every(p => p.bad && Number.isFinite(p.position.length()))).toBe(true);
        }
    });

    test("non-collinear picks report the middle-ray miss", () => {
        const result = solve(f => origin.clone().add(new Vector3(100 * f, f === 1 ? 25 : 0, 1000)));
        expect(result.perspectiveMissRadians).toBeGreaterThan(.01);
        expect(result.array[1].bad).toBe(true);
    });
});

describe("Perspective range controls with a moving observer", () => {
    const cameras = [new Vector3(-100, 0, 0), new Vector3(0, 200, 0), new Vector3(-100, 400, 0)];
    const target = new Vector3(0, 1000, 0);
    const trueStart = target.distanceTo(cameras[0]);

    function controls({wind = new Vector3(), times = [0, 1, 2]} = {}) {
        const getValueFrame = frame => {
            const t = frame - times[0];
            const position = new Vector3(-100 * (t - 1) ** 2, 200 * t, 0);
            const point = target.clone().addScaledVector(wind, t);
            return {position, heading: point.sub(position).normalize()};
        };
        const overlay = Object.assign(Object.create(CNodeTrackingOverlay.prototype), {
            keyframes: times.map(frame => ({frame})), curveType: "Perspective",
            getValueFrame, updateSizeSolution: jest.fn(),
        });
        const LOS = {frames: 3, getObject: () => overlay, v: getValueFrame};
        const startDistance = {value: 3, guiEntry: {updateDisplay: jest.fn()},
            setValue(value) { this.value = value; }, v() { return this.value * Units.big.toM; }};
        const traverse = {in: {LOS, startDist: startDistance}};
        const nodes = {startDistance, LOSTraversePerspective: traverse, targetWind: {getValueFrame: () => wind}};
        NodeMan.get = key => nodes[key];
        NodeMan.recalculateAllRootFirst = jest.fn(() => CNodeLOSTraversePerspective.prototype.recalculate.call(traverse));
        return {overlay, startDistance, traverse};
    }

    afterEach(() => {
        delete NodeMan.get;
        delete NodeMan.recalculateAllRootFirst;
    });

    test.each([false, true])("finds a finite speed minimum below the first search trials, air=%s", useAir => {
        const wind = useAir ? new Vector3(5, 0, 0) : new Vector3();
        const {overlay, startDistance, traverse} = controls({wind});
        CNodeLOSTraversePerspective.prototype.recalculate.call(traverse);
        expect(traverse.perspectiveMissRadians).toBeNull(); // Even 3 NM puts C behind its camera.
        overlay.minimizeTraverseSpeed(useAir);
        expect(startDistance.v()).toBeCloseTo(trueStart, 6);
        expect(NodeMan.recalculateAllRootFirst).toHaveBeenCalledTimes(1);
        traverse.array.forEach(({position, bad}, i) => {
            expect(bad).toBe(false);
            expect(position.distanceTo(target.clone().addScaledVector(wind, i))).toBeLessThan(1e-6);
        });
    });

    test.each([0, 1, 2])("a size measurement at mark %i recovers the start range", i => {
        const times = [.125, 1.125, 2.125];
        const {overlay, startDistance} = controls({times});
        overlay._sizeSolution = [{frame: times[i], range: target.distanceTo(cameras[i]), cameraPosition: cameras[i]}];
        overlay.setStartDistanceFromSize();
        expect(startDistance.v()).toBeCloseTo(trueStart, 6);
        expect(NodeMan.recalculateAllRootFirst).toHaveBeenCalledTimes(1);
    });

    test("no scale change when the only ground-speed minimum is at the camera", () => {
        const {overlay, startDistance} = controls();
        overlay.getValueFrame = frame => ({
            position: new Vector3(4461900, 2256100, 3936030),
            heading: new Vector3(frame * .1, 1000, 100).normalize(),
        });
        overlay.minimizeTraverseSpeed(false);
        expect(startDistance.value).toBe(3);
        expect(NodeMan.recalculateAllRootFirst).not.toHaveBeenCalled();
    });

    test.each([
        ["a negative start range at C", {frame: 2, range: 5000, cameraPosition: cameras[2]}],
        ["two possible starts at a later mark", {frame: 3, range: 30, cameraPosition: target}],
    ])("leaves the setting alone for %s", (_reason, measurement) => {
        const {overlay, startDistance} = controls();
        if (measurement.frame > 2) overlay.keyframes.push({frame: measurement.frame});
        overlay._sizeSolution = [measurement];
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        try {
            overlay.setStartDistanceFromSize();
            expect(warn).toHaveBeenCalledWith(expect.stringContaining("no unique positive start distance"));
            expect(startDistance.value).toBe(3);
            expect(NodeMan.recalculateAllRootFirst).not.toHaveBeenCalled();
        } finally {
            warn.mockRestore();
        }
    });
});

describe("touch manual tracking", () => {
    const {par} = require("../../src/par");
    const {undoManager} = require("../../src/UndoManager");
    const finger = {button: 0, pointerType: "touch"};
    let overlay;

    beforeEach(() => {
        jest.spyOn(undoManager, "add").mockImplementation(() => {});
        overlay = Object.assign(Object.create(CNodeTrackingOverlay.prototype), {
            tapToPlace: true, showTracking: true, keyframes: [], draggable: [],
            updateSizeSolution: jest.fn(), recalculateCascade: jest.fn(),
            overlayView: {videoWidth: 100, videoHeight: 100, originalVideoWidth: 200, originalVideoHeight: 200,
                canvasToVideoCoordsOriginal: (x, y) => [2 * x, 2 * y]},
        });
        mockMouseCanvas = [20, 30];
    });
    afterEach(() => {
        jest.restoreAllMocks();
        mockMouseCanvas = [0, 0];
    });

    test("arming a fresh video reveals and sizes the hidden editor", () => {
        overlay.showTracking = false;
        overlay.setVisible = jest.fn();
        overlay.updateWH = jest.fn();
        overlay.revealTrackingOverlay();
        expect(overlay.showTracking).toBe(true);
        expect(overlay.setVisible).toHaveBeenCalledWith(true);
        expect(overlay.updateWH).toHaveBeenCalled();
    });

    test("only a released tap places a keyframe and disarms the tool", () => {
        expect(overlay.getInteractionIntent(finger, 20, 30).kind).toBe("pending");
        overlay.onMouseDown(finger, 20, 30);
        overlay.onMouseCancel(finger, 20, 30);
        expect(overlay.keyframes).toHaveLength(0);
        expect(overlay.tapToPlace).toBe(true);
        expect(undoManager.add).not.toHaveBeenCalled();
        overlay.onMouseDown(finger, 20, 30);
        overlay.onMouseUp(finger, 20, 30);
        expect(overlay.keyframes[0]).toMatchObject({x: 40, y: 60, frame: par.frame});
        expect(overlay.tapToPlace).toBe(false);
        expect(undoManager.add).toHaveBeenCalledTimes(1);
    });

    test("a tap repositions the paired point and a finger can pick the nearer B handle", () => {
        const b = {x: 20, y: 20, cX: 10, cY: 10, frame: par.frame, isB: true, isWithin: () => true};
        const a = {x: 10, y: 10, cX: 5, cY: 5, frame: par.frame, bPoint: b, isWithin: () => true};
        overlay.draggable.push(a, b);
        overlay.keyframes.push(a);
        expect(overlay.pickDraggable(9, 9, finger)).toBe(b);
        expect(overlay.pickDraggable(9, 9, {pointerType: "mouse"})).toBe(a);
        overlay.onMouseDown(finger, 20, 30);
        overlay.onMouseUp(finger, 20, 30);
        expect(a).toMatchObject({x: 40, y: 60});
        expect(b).toMatchObject({x: 50, y: 70});
    });
});
