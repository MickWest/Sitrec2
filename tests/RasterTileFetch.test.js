import {fetchRasterTile} from "../src/RasterTileFetch";
import {TileUsageTracker} from "../src/TileUsageTracker";
import {ServiceAvailability} from "../src/ServiceAvailability";
import {isLikelyEsriPlaceholderTile} from "../src/TileContentChecks";

jest.mock("../src/TileUsageTracker", () => ({
    TileUsageTracker: {identifyService: jest.fn(() => "esri"), isBlocked: jest.fn(() => false), trackTile: jest.fn()},
}));
jest.mock("../src/ServiceAvailability", () => ({
    ServiceAvailability: {recordFailureByUrl: jest.fn(), recordSuccessByUrl: jest.fn()},
}));
jest.mock("../src/tileFetchOptions", () => ({tileFetchOptions: () => ({})}));
jest.mock("../src/TileContentChecks", () => ({
    isLikelyEsriPlaceholderTile: jest.fn(async () => false),
    isOsmBlockedTile: jest.fn(async () => false),
}));

const reply = (status, type = "image/png") => ({
    status, ok: status >= 200 && status < 300, statusText: "",
    blob: async () => new Blob(["x"], {type}),
});

beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn(async () => reply(200));
});

test("an elevation tile is left to the elevation tree: no usage, no outage record", async () => {
    await fetchRasterTile("https://elevation.example/1/2/3.png", {}, {isElevation: true});
    global.fetch.mockResolvedValueOnce(reply(503));
    await fetchRasterTile("https://elevation.example/1/2/4.png", {}, {isElevation: true});
    expect(TileUsageTracker.trackTile).not.toHaveBeenCalled();
    expect(ServiceAvailability.recordSuccessByUrl).not.toHaveBeenCalled();
    expect(ServiceAvailability.recordFailureByUrl).not.toHaveBeenCalled();
});

test("an imagery tile counts once when it is usable, and a server error counts against the service", async () => {
    const response = await fetchRasterTile("https://imagery.example/tile/3/2/1", {});
    expect(response.ok).toBe(true);
    expect(TileUsageTracker.trackTile).toHaveBeenCalledTimes(1);
    expect(ServiceAvailability.recordSuccessByUrl).toHaveBeenCalledTimes(1);
    global.fetch.mockResolvedValueOnce(reply(500));
    await fetchRasterTile("https://imagery.example/tile/3/2/2", {});
    expect(ServiceAvailability.recordFailureByUrl).toHaveBeenCalledTimes(1);
    expect(TileUsageTracker.trackTile).toHaveBeenCalledTimes(1);
});

test("an error page sent with status 200 is not a tile and is not counted", async () => {
    global.fetch.mockResolvedValueOnce(reply(200, "text/html"));
    global.createImageBitmap = jest.fn(async () => { throw Error("not an image"); });
    await expect(fetchRasterTile("https://imagery.example/tile/3/2/1", {})).rejects.toThrow("NotAnImage");
    expect(TileUsageTracker.trackTile).not.toHaveBeenCalled();
    expect(ServiceAvailability.recordSuccessByUrl).not.toHaveBeenCalled();
});

test("a placeholder uses its parent from the cache and downloads nothing more", async () => {
    isLikelyEsriPlaceholderTile.mockResolvedValueOnce(true);
    const parent = new Blob(["parent"], {type: "image/jpeg"});
    const cached = jest.fn(() => parent);
    const image = {width: 256, height: 256, close: jest.fn()};
    global.createImageBitmap = jest.fn(async () => image);
    const drawImage = jest.fn();
    global.OffscreenCanvas = class {
        getContext() { return {drawImage}; }
        async convertToBlob() { return new Blob(["crop"], {type: "image/jpeg"}); }
    };
    const response = await fetchRasterTile("https://x.example/arcgis/tile/5/9/7", {}, {cached});
    expect(response.ok).toBe(true);
    expect(cached).toHaveBeenCalledWith("https://x.example/arcgis/tile/4/4/3");
    expect(global.createImageBitmap).toHaveBeenCalledWith(parent);
    // Child (x 7, y 9) is the right half and the bottom half of its parent.
    expect(drawImage).toHaveBeenCalledWith(image, 128, 128, 128, 128, 0, 0, 256, 256);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(TileUsageTracker.trackTile).not.toHaveBeenCalled();
});

test("a parent that failed for a moment passes its status on and is tried again", async () => {
    global.createImageBitmap = jest.fn(async () => ({width: 256, height: 256, close() {}}));
    global.OffscreenCanvas = class {
        getContext() { return {drawImage() {}}; }
        async convertToBlob() { return new Blob(["crop"], {type: "image/jpeg"}); }
    };
    const child = "https://x.example/arcgis/tile/6/9/7";
    // Child placeholder, then its parent answers 503.
    isLikelyEsriPlaceholderTile.mockResolvedValueOnce(true);
    global.fetch.mockResolvedValueOnce(reply(200)).mockResolvedValueOnce(reply(503));
    expect((await fetchRasterTile(child, {})).status).toBe(503);
    // The service is back: the same child gets its parent this time.
    isLikelyEsriPlaceholderTile.mockResolvedValueOnce(true);
    expect((await fetchRasterTile(child, {})).ok).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(4);
});
