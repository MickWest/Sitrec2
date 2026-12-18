/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {MultiplyBlending, NormalBlending, TextureLoader} from "three";
import {LoadingManager} from "../src/CLoadingManager";
import {CNodeGroundOverlay} from "../src/nodes/CNodeGroundOverlay";
import {resolveURLForFetch} from "../src/SitrecObjectResolver";

jest.mock("../src/SitrecObjectResolver", () => ({resolveURLForFetch: jest.fn()}));

afterEach(() => jest.restoreAllMocks());

test("only opted-in draped maps multiply the ground, including partial alpha", () => {
    const overlay = Object.assign(Object.create(CNodeGroundOverlay.prototype), {
        altitude:0, opacity:.78, multiply:false, lockPoints:[], slabSize:4.5, wireframe:false
    });
    overlay.createMaterial();
    const mat = overlay.overlayMaterial;
    overlay.updateSurface();
    expect(mat.blending).toBe(NormalBlending);
    expect(overlay.serialize()).not.toHaveProperty("multiply");
    overlay.multiply = true;
    overlay.updateSurface();
    expect(overlay.serialize().multiply).toBe(true);
    expect(mat.blending).toBe(MultiplyBlending);
    expect(mat.premultipliedAlpha).toBe(true);
    expect(mat.fragmentShader).toContain("#include <premultiplied_alpha_fragment>");
    overlay.altitude = 10;
    overlay.updateSurface();
    expect(mat.blending).toBe(NormalBlending);
    expect(mat.premultipliedAlpha).toBe(false);
    mat.dispose();
});

test("draped overlays reconcile when static imagery finishes after elevation", () => {
    const overlay = Object.assign(Object.create(CNodeGroundOverlay.prototype), {
        altitude: 0, visible: true, syncOverlayTiles: jest.fn(),
    });
    overlay.terrainLoadedCallback();
    expect(overlay.syncOverlayTiles).toHaveBeenCalledTimes(1);
    overlay.altitude = 20;
    overlay.terrainLoadedCallback();
    overlay.altitude = 0;
    overlay.visible = false;
    overlay.terrainLoadedCallback();
    expect(overlay.syncOverlayTiles).toHaveBeenCalledTimes(1);
    expect(overlay._overlayDirty).toBe(true);
});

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
