import {trackClips} from "../src/analysis/PointingBalloon";
import {AutoPointTracker} from "../src/PointTrackAuto";

jest.mock("../src/CObjectTracking", () => ({
    ObjectTracker: class {
        trackedPositions = new Map();
        predictPosition() { return null; }
    },
}));

const makeClip = (id, indices) => ({
    id, step: 40000,
    video: {
        decode: jest.fn(async i => new Map([[i, {width: 100, height: 50}]])),
        nextKeyFrame: () => 3,
    },
    samples: indices.map((i, index) => ({frame: {i}, t: 40000 * index})),
});

beforeEach(() => {
    jest.spyOn(AutoPointTracker.prototype, "measure").mockReturnValue({x: 49.5, y: 24.5});
});
afterEach(() => jest.restoreAllMocks());

test("a damaged group is skipped without losing other cameras or confirming on a held frame", async () => {
    const first = makeClip(1, [0, 0, 1, 2, 3]);
    const second = makeClip(2, [0]);
    first.video.decode.mockResolvedValueOnce(new Map([[0, {width: 100, height: 50}]]))
        .mockRejectedValueOnce(new Error("Invalid video"));
    const warnings = await trackClips([first, second], new AbortController().signal, jest.fn());
    expect(warnings).toEqual(["Camera 1 · skipped 2 frames · Invalid video"]);
    expect(first.video.decode.mock.calls.map(args => args[0])).toEqual([0, 1, 3]);
    const buffers = first.video.decode.mock.calls[0][2];
    expect(Array.isArray(buffers)).toBe(true);
    expect(first.video.decode.mock.calls[2][2]).toBe(buffers);
    expect(second.video.decode.mock.calls[0][2]).toBe(buffers);
    expect(first.samples.map(s => !!s.balloon)).toEqual([true, false, false, false, true]);
    expect(second.samples[0].balloon).toMatchObject({x: 0, y: 0});
    expect(AutoPointTracker.prototype.measure).toHaveBeenCalledTimes(3);
});

test("cancelling during decode preserves all measurements from the previous run", async () => {
    const first = makeClip(1, [0]);
    const second = makeClip(2, [0]);
    first.samples[0].balloon = {x: 0.1};
    const control = new AbortController();
    second.video.decode.mockImplementation(async () => {
        control.abort();
        control.signal.throwIfAborted();
    });
    await expect(trackClips([first, second], control.signal, jest.fn())).rejects.toHaveProperty("name", "AbortError");
    expect(first.samples[0].balloon).toEqual({x: 0.1});
});
