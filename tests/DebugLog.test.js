import {debugLog} from "../src/DebugLog";
import {stripLogCoordinates} from "../src/DebugLogCoordinates";

test.each([
    "Sit.lat=34.125, Sit.lon=-118.75",
    "LATITUDE: +34.125, longitude -118.75",
    "GPSLatitude 34.125",
    "Lat (degrees): 34.125",
    "N34.125W118.75",
    '{"observerLat":34.125,"userLng":-118.75}',
    '{"platformLatitude":34.125,"platformLongitude":-118.75}',
    '{"latitudes":[34.125],"longitudes":[-118.75]}',
    JSON.stringify({payload: JSON.stringify({latitude: 34.125, longitude: -118.75})}),
    "https://example.org/map?ll=34,-118",
    "originLat = 34.125",
    "lng=-1.1875e2",
    "Camera set to ground: 34.125, -118.75, 1200m MSL",
    "Resetting Origin to 34, -118, 1200",
    "Track time zone from its start position (34.125, -118.75): America/Los_Angeles",
    "powerSupport:layer:34.125,-118.75",
    "Invalid lat/lon 34.125 -118.75",
    "Camera lat/lon: 34.125 / -118.75",
    "LL Tile12,5 = (Lat,Lon)34,-118",
    "gotoLLA(34,-118,1200)",
    "34.125s, 118.75w",
    "N34 W118",
    "34.125° N, 118.75° W",
    "N34° 7′ 30″ W118° 45′ 0″",
    '34°07\'30" N 118°45\'00" W',
    "https://example.org/map?lat=34.125&lon=-118.75",
    "https://example.org/map/@34.125,-118.75,15z",
    "https://example.org/#map=12/34.125/-118.75",
    "https://example.org/?q=34.125%2C-118.75",
    "https://example.org/?q=34.125%2C+-118.75",
    "https://example.org/?q=34%252E125%252C-118%252E75",
    "https://example.org/map/!3d34.125!4d-118.75",
    '{"latitude":"34.125","longitude":-118.75,"alt":1200}',
    '{"coordinates":[[[-118.75,34.125],[-118,34]]]}',
    '{"origin":[34,-118],"name":"California"}',
    '{"cameraLLA":{"x":34.125,"y":-118.75,"z":1200}}',
    '{"sites":[[34,-118,1200]],"landmarks":[[250,780,34,-118]]}',
])("strips coordinates from %s", entry => {
    const result = stripLogCoordinates(entry);
    expect(result).toContain("[coordinates removed]");
    expect(result).not.toMatch(/34|118|1\.1875|30″|45′|07'|45'/);
});

test("retains rough places, file names, ordinary counts, times, angles and dimensions", () => {
    const line = '[2026-12-26T18:53:32.720Z] LOG: Southern California, MQ-9, Sikorsky S-76, clip%20one.mov, ' +
        'S3 N12345.kml N123AB 32 objects, 8 columns, frame 10, 3.4 ms, 1920,1080 1280.5, 720.5 heading=35.125° ' +
        '{"file":"movie.mp4","resolution":[8,16],"zoom":4,"flat":true}';
    expect(stripLogCoordinates(line)).toBe(line);
});

test("default and explicit downloads filter previously captured entries, including error stacks", async () => {
    const originalDocument = global.document;
    const link = {click: jest.fn()};
    global.document = {createElement: () => link};
    const create = jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    const revoke = jest.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    try {
        const error = new Error("lat=34.125");
        error.stack = "at fetch (https://example.org/map?lng=-118.75)";
        debugLog.capture("ERROR", [error]);
        debugLog.capture("LOG", ["Handling API call:", {fn:"gotoLLA", args:{lat:34.125, lon:-118.75, name:"California", alt:1200}}]);
        debugLog.capture("WARN", ["Target set to:", 34.125, -118.75]);
        const raw = debugLog.buffer.join("\n");

        debugLog.export();
        debugLog.export({stripCoordinates:false});
        debugLog.export({stripCoordinates:true});
        debugLog.export();
        const [filtered, full, explicit, again] = await Promise.all(create.mock.calls.map(([blob]) => blob.text()));
        expect(filtered).not.toMatch(/34\.125|-118\.75/);
        expect(filtered).toContain("California");
        expect(filtered).toContain('"alt":1200');
        expect(filtered).toContain("WARN: Target set to:");
        expect(filtered).toEqual(explicit);
        expect(again).toEqual(filtered);
        expect(full).toEqual(raw);
        expect(full).toContain("34.125");
        expect(debugLog.buffer.join("\n")).toEqual(raw);
        expect(link.click).toHaveBeenCalledTimes(4);
        expect(revoke).toHaveBeenCalledTimes(4);
    } finally {
        debugLog.clear();
        jest.restoreAllMocks();
        if (originalDocument === undefined) delete global.document;
        else global.document = originalDocument;
    }
});
