/** @jest-environment jsdom */
import {browserVideoSize, drawBrowserVideoFrame} from "../src/BrowserVideoCapture";

describe("recording a browser window", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test("the encoder follows the playing tab after the sharing bar has reduced its height", async () => {
        const track = {readyState: "live", getSettings: () => ({width: 1920, height: 1080})};
        const video = {videoWidth: 1920, videoHeight: 1080};
        const size = browserVideoSize(video, track);
        setTimeout(() => { video.videoHeight = 1050; }, 170);
        setTimeout(() => { video.videoHeight = 1013; }, 390);
        await jest.advanceTimersByTimeAsync(800);
        await expect(size).resolves.toEqual({width: 1920, height: 1014});
    });

    test("an ended share stops the startup wait", async () => {
        const track = {readyState: "live"};
        const result = expect(browserVideoSize({videoWidth: 0, videoHeight: 0}, track)).rejects.toThrow(/sharing ended/);
        track.readyState = "ended";
        await jest.advanceTimersByTimeAsync(50);
        await result;
    });

    test.each([
        [1600, 900, 0, 0, 1600, 900],
        [1600, 840, 0, 30, 1600, 840],
        [1200, 900, 200, 0, 1200, 900],
        [2400, 1200, 0, 50, 1600, 800],
        [800, 600, 200, 0, 1200, 900],
    ])("fits a later %i × %i frame without cropping or stretching", (videoWidth, videoHeight, x, y, w, h) => {
        const ctx = {canvas: {width: 1600, height: 900}, drawImage: jest.fn(), fillRect: jest.fn()};
        const video = {videoWidth, videoHeight};
        drawBrowserVideoFrame(ctx, video);
        expect(ctx.drawImage).toHaveBeenCalledWith(video, x, y, w, h);
        if (x || y) expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1600, 900);
    });
});
