// Camera + Point Track: every frame of the point track with no point is not an
// observation (CNodeAutoTrackLOS.unobservedSpans). That is a hidden frame, a gap
// between points, a frame beside a hidden section, and a frame past either end.
// The traverse fits leave those frames out: their position is a guess.
import {TrackPositionMap} from '../src/PointTrackSmoothing';

let mockTracker = null;
jest.mock('../src/Globals', () => ({NodeMan: {get: jest.fn(() => null)}, Sit: {frames: 16}}));
jest.mock('../src/CObjectTracking', () => ({getObjectTracker: () => mockTracker}));
jest.mock('../src/nodes/CNodeControllerVarious', () => ({extractFOV: v => v}));
jest.mock('../src/VideoPixelRay', () => ({videoPixelRay: () => null}));

const {CNodeAutoTrackLOS} = require('../src/nodes/CNodeAutoTrackLOS');

// The node's own method, on a stand-in with a video view of known size.
function node(frames = 16) {
    return {frames, getVideoView: () => ({}), hasVideoGeometry: () => true,
        unobservedSpans: CNodeAutoTrackLOS.prototype.unobservedSpans};
}

test('every run of frames with no point is unobserved, hidden sections included', () => {
    const positions = new TrackPositionMap([2, 3, 4, 8, 9, 13, 14].map(f => [f, {x: f, y: 0}]));
    positions.setHiddenSpans([[10, 12]]);
    mockTracker = {trackedPositions: positions};
    const los = node();
    const spans = los.unobservedSpans();
    expect(spans).toEqual([{start: 0, end: 1}, {start: 5, end: 7}, {start: 10, end: 12}, {start: 15, end: 15}]);
    // Cached until the track changes.
    expect(los.unobservedSpans()).toBe(spans);
    positions.set(6, {x: 6, y: 0});
    expect(los.unobservedSpans()).toEqual([{start: 0, end: 1}, {start: 5, end: 5}, {start: 7, end: 7},
        {start: 10, end: 12}, {start: 15, end: 15}]);
});

test('with no points, or no tracker, the LOS is the camera LOS and nothing is unobserved', () => {
    mockTracker = {trackedPositions: new TrackPositionMap()};
    expect(node().unobservedSpans()).toEqual([]);
    mockTracker = null;
    expect(node().unobservedSpans()).toEqual([]);
});
