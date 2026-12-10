// Hidden sections of a point track (Point Track > Hidden From Here / Visible From
// Here): frames where the object is off screen or cannot be seen. They hold no
// point, nothing is interpolated across them, the Point Track LOS marks them
// unobserved, and the traverse fits and methods leave them out.
import {Vector3} from 'three';
import {
    countHiddenFrames, hiddenBetween, hiddenRunAt, hideFromFrame, isHiddenFrame, normalizeHiddenSpans,
    serializeHiddenSpans, showFromFrame,
} from '../src/PointTrackHidden';
import {smoothPointTrack, TrackPositionMap} from '../src/PointTrackSmoothing';
import {interpolatePosition} from '../src/CVideoData';
import {lostBetween, nextUntrackedFrame, TRACK_FRAME, trackFrameStatus} from '../src/PointTrackCoverage';
import {bridgeUnobservedFrames, unobservedSpans} from '../src/LOSUnobserved';
import {
    bridgeHiddenFrames, excludedFrames, fitFixedPoint, meanAngularError, observedMask,
} from '../src/TraverseAnalysis';

const spans = (...pairs) => pairs.map(([start, end]) => ({start, end}));

test('sections are sorted and overlaps merged; sections that only touch stay apart', () => {
    expect(normalizeHiddenSpans([[20, 30], [5, 9.4], [8, 12], [40, 39], {start: 31, end: 33}]))
        .toEqual(spans([5, 12], [20, 30], [31, 33]));
    expect(serializeHiddenSpans(spans([5, 12]))).toEqual([[5, 12]]);
    expect(normalizeHiddenSpans(null)).toEqual([]);
});

test('Hidden From Here runs to the next section or the last frame; Visible From Here ends or removes it', () => {
    let s = hideFromFrame([], 10, 99);
    expect(s).toEqual(spans([10, 99]));
    s = showFromFrame(s, 20);
    expect(s).toEqual(spans([10, 19]));
    s = hideFromFrame(s, 5, 99);
    expect(s).toEqual(spans([5, 9], [10, 19]));
    // A run is every section that touches, as one.
    expect(hiddenRunAt(s, 7)).toEqual({start: 5, end: 19});
    expect(hideFromFrame(s, 12, 99)).toBeNull();
    expect(showFromFrame(s, 30)).toBeNull();
    // At the first frame of a section the whole section goes.
    expect(showFromFrame(s, 10)).toEqual(spans([5, 9]));
    expect(countHiddenFrames(s, 0, 15)).toBe(11);
    expect(isHiddenFrame(s, 4)).toBe(false);
    expect(hiddenBetween(s, 4, 20)).toBe(true);
    expect(hiddenBetween(s, 19, 21)).toBe(false);
});

test('a hidden frame stores no point and blocks interpolation', () => {
    const points = new TrackPositionMap([[0, {x: 0, y: 0}], [10, {x: 10, y: 0}], [20, {x: 20, y: 0}]]);
    points.setHiddenSpans([[12, 15]]);
    points.set(13, {x: 13, y: 0});
    expect(points.has(13)).toBe(false);
    // Points inside a new section are removed.
    points.set(30, {x: 30, y: 0});
    points.setHiddenSpans([[12, 15], [28, 31]]);
    expect(points.has(30)).toBe(false);

    expect(interpolatePosition(points, 5)).toEqual({x: 5, y: 0});
    expect(interpolatePosition(points, 13)).toBeNull();
    // A section is an end of the track: a frame beside it takes the line through
    // the two points on its own side, or the one point there.
    expect(interpolatePosition(points, 11)).toEqual({x: 11, y: 0});
    expect(interpolatePosition(points, 17)).toEqual({x: 20, y: 0});
    points.set(24, {x: 22, y: 0});
    expect(interpolatePosition(points, 17)).toEqual({x: 18.5, y: 0});
    points.delete(24);
    const smoothed = smoothPointTrack(points, new Set(), 3);
    expect(smoothed.hiddenSpans).toEqual(points.hiddenSpans);
    expect(interpolatePosition(smoothed, 14)).toBeNull();
});

test('the timeline shows hidden frames, and Go to Next Untracked skips them', () => {
    const points = new TrackPositionMap([[0, {x: 0, y: 0}], [1, {x: 1, y: 0}], [6, {x: 6, y: 0}]]);
    points.setHiddenSpans([[2, 4]]);
    expect(lostBetween(points, 1, 6)).toBe(true);
    const status = trackFrameStatus(points, null, 8);
    expect(status).toEqual([TRACK_FRAME.measured, TRACK_FRAME.measured, TRACK_FRAME.hidden, TRACK_FRAME.hidden,
        TRACK_FRAME.hidden, TRACK_FRAME.none, TRACK_FRAME.measured, TRACK_FRAME.none]);
    // Frame 5 starts the only untracked run; the hidden frames 2-4 are not untracked.
    expect(nextUntrackedFrame(status, 0, 0, 7)).toBe(5);
    expect(nextUntrackedFrame(status, 5, 0, 5)).toBe(5);
});

// A sightline node in the shape of CNodeAutoTrackLOS behind a CNodeSwitch.
function losSwitch(hidden) {
    const source = {unobservedSpans: () => normalizeHiddenSpans(hidden)};
    return {choice: 'Camera + Point Track', inputs: {'Camera + Point Track': source}};
}

test('LOS Traverse methods bridge hidden frames with a straight line, with new vectors', () => {
    const shared = new Vector3(99, 99, 99);
    const array = [0, 1, 2, 3, 4, 5].map(f => ({position: f === 2 || f === 3 ? shared : new Vector3(f * 10, 0, 0), tag: f}));
    bridgeUnobservedFrames(array, losSwitch([[2, 3]]));
    expect(array.map(e => e.position.x)).toEqual([0, 10, 20, 30, 40, 50]);
    expect(array[2].position).not.toBe(array[3].position);
    expect(shared.x).toBe(99);
    expect(array[3].tag).toBe(3);

    // Hidden at the ends: hold the nearest observed frame.
    const ends = [0, 1, 2, 3].map(f => ({position: new Vector3(f, 0, 0)}));
    bridgeUnobservedFrames(ends, losSwitch([[0, 0], [3, 3]]));
    expect(ends.map(e => e.position.x)).toEqual([1, 1, 2, 2]);

    // No hidden frames, or a LOS that cannot have them: nothing changes.
    const plain = [{position: new Vector3(1, 2, 3)}];
    const before = plain[0];
    bridgeUnobservedFrames(plain, losSwitch([]));
    bridgeUnobservedFrames(plain, {choice: 'Camera Center', inputs: {'Camera Center': {}}});
    expect(plain[0]).toBe(before);
    expect(unobservedSpans(null)).toEqual([]);
});

// Sightlines from a sensor that moves along x to a fixed point.
function dataset(point, n = 12) {
    const S = new Float64Array(n * 3), D = new Float64Array(n * 3);
    for (let f = 0; f < n; f++) {
        const s = [f * 100 - 600, -2000, 50 * Math.sin(f)];
        const d = [point[0] - s[0], point[1] - s[1], point[2] - s[2]];
        const l = Math.hypot(...d);
        S.set(s, 3 * f);
        D.set(d.map(v => v / l), 3 * f);
    }
    return {n, S, D};
}

test('the fits and the LOS error leave out unobserved frames', () => {
    const point = [300, 1500, 800];
    const ds = dataset(point);
    // Two placeholder sightlines that point well away from the object.
    for (const f of [4, 5]) D_set(ds, f, [1, 0, 0]);
    const blind = fitFixedPoint(ds);
    ds.unobserved = Uint8Array.from({length: ds.n}, (_, f) => f === 4 || f === 5 ? 1 : 0);
    const fit = fitFixedPoint(ds);
    fit.point.forEach((v, k) => expect(v).toBeCloseTo(point[k], 6));
    expect(fit.errDeg).toBeLessThan(1e-6);
    expect(Math.hypot(...blind.point.map((v, k) => v - point[k]))).toBeGreaterThan(1);

    expect([...excludedFrames(ds)]).toEqual([4, 5]);
    expect([...observedMask(ds)]).toEqual([1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1]);
    // By default the LOS error skips the unobserved frames (acos near 1 resolves only to ~1e-8).
    expect(meanAngularError(ds, fit.track)).toBeLessThan(1e-7);
    expect(meanAngularError(ds, fit.track, null)).toBeGreaterThan(0.05);
    expect(excludedFrames({n: 3}).size).toBe(0);
    expect(observedMask({n: 3})).toBeNull();
});

function D_set(ds, f, d) {
    ds.D.set(d, 3 * f);
}

test('bridgeHiddenFrames fills a flat track in a straight line, holding at the ends', () => {
    const track = new Float64Array([0, 0, 0, 9, 9, 9, 9, 9, 9, 30, 3, 0, 9, 9, 9]);
    bridgeHiddenFrames(track, Uint8Array.from([0, 1, 1, 0, 1]));
    expect([...track]).toEqual([0, 0, 0, 10, 1, 0, 20, 2, 0, 30, 3, 0, 30, 3, 0]);
});
