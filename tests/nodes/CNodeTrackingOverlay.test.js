import {Vector3} from "three";

jest.mock("../../src/nodes/CNodeViewUI", () => ({
    CNodeViewUI: class {}
}));

jest.mock("../../src/assert", () => ({
    assert: jest.fn()
}));

jest.mock("../../src/Globals", () => ({
    Globals: {exportTagNumber: 0},
    NodeMan: {},
    Sit: {frames: 0},
    Units: {speed: {toM: 1, abbrev: "m/s"}}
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

const {Sit} = require("../../src/Globals");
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
