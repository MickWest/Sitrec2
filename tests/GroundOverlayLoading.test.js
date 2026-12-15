/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {TextureLoader} from "three";
import {LoadingManager} from "../src/CLoadingManager";
import {CNodeGroundOverlay} from "../src/nodes/CNodeGroundOverlay";
import {resolveURLForFetch} from "../src/SitrecObjectResolver";

jest.mock("../src/SitrecObjectResolver", () => ({resolveURLForFetch: jest.fn()}));

afterEach(() => jest.restoreAllMocks());

test("overlay load failures leave the URL and error details out of Export Debug Log", async () => {
    const imageURL = "https://example.invalid/private-overlay-sentinel.jpeg";
    const issue = new Error("private-resolution-sentinel");
    resolveURLForFetch.mockRejectedValueOnce(issue);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(LoadingManager, "updateUI").mockImplementation(() => {});
    const count = LoadingManager.getLoadingCount();
    const load = jest.spyOn(TextureLoader.prototype, "load").mockImplementation((url, loaded, progress, failed) => {
        expect(url).toBe(imageURL);
        expect(LoadingManager.getLoadingCount()).toBe(count + 1);
        failed(new Error("private-image-sentinel"));
    });
    await CNodeGroundOverlay.prototype.loadTexture.call({overlayID: "test", imageURL});
    expect(load).toHaveBeenCalledTimes(1);
    expect(LoadingManager.getLoadingCount()).toBe(count);
    expect([...warn.mock.calls, ...error.mock.calls]).toEqual([
        ["Ground overlay: could not resolve the image URL."],
        ["Ground overlay: could not load the image."],
    ]);
});
