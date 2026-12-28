import {debugLog} from "../src/DebugLog";
import {stripLogCoordinates} from "../src/DebugLogCoordinates";
import {parseSTANAGPositionString} from "../src/TrackFiles/CTrackFileSTANAGBase";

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
    '{"waypoints":[[34,-118],[35,-119,100]]}',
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

test("keeps API toggles and ordinary dimensions in the log", () => {
    const line = 'Handling API call: {"fn":"setMenuValue","args":{"path":"Visible","value":true}}';
    expect(stripLogCoordinates(line)).toBe(line);
    const overlay = 'Handling API call: {"fn":"createSynthOverlay","args":{"width":1920,"depth":1080}}';
    expect(stripLogCoordinates(overlay)).toBe(overlay);
    expect(stripLogCoordinates("Handling API call: invalid lat=34.125")).not.toContain("34.125");
});

test.each(["North", "South", "East", "West", "Properties/North", "Oeste", "Nor", "Width"])(
    "protects API control values independently of the logged path %s", path => {
        const entry = (fn, args) => "Handling API call: " + JSON.stringify({fn, args:{path, ...args}});
        const single = stripLogCoordinates(entry("setMenuValue", {value:41.12345}));
        const track = stripLogCoordinates(entry("setParameterTrack", {keys:[[200,41.12345]]}));
        for (const filtered of [single, track]) {
            expect(filtered).toContain(path);
            expect(filtered).not.toContain("41.12345");
        }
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
        const logCall = (fn, args) => debugLog.capture("LOG", ["Handling API call:", {fn, args}]);
        logCall("createSynthOverlay", {north:36.4513, south:35.5612, west:-122.6781, east:-121.5241, width:900});
        logCall("updateSynthElement", {type:"groundOverlay", patch:{east:-120.1123}});
        logCall("createWalker", {waypoints:[[37,-118],[38,-119]]});
        logCall("createWalker", {waypoints:[[39,-117,null],[40,-116,100]]});
        logCall("setMenuValue", {menu:"camera", value:35.17123, path:"Manual Cam Lat"});
        logCall("setMenuValue", {menu:"camera", path:"Manual Cam Lon", value:"-118.139"});
        logCall("setMenuValue", {path:"Properties/West", value:-119.4432});
        logCall("setParameterTrack", {path:"North", keys:[[200,36.3281]]});
        logCall("setParameterTrack", {path:"Camera/Manual Cam Lat", keys:[[0,34.1234],[10,34.2345]]});
        debugLog.capture("WARN", ["Target set to:", 34.125, -118.75]);
        const warn = jest.spyOn(console, "warn").mockImplementation((...args) => debugLog.capture("WARN", args));
        expect(parseSTANAGPositionString("36.418347 BAD_LON 460", "posHigh at track point 7")).toBeNull();
        warn.mockRestore();
        // Exercise both the restored file name and the resolved URL, even in old messages.
        const video = "https://viewer:ProbePassword@example.org/clip.mp4?access_token=ProbeQuery#ProbeFragment";
        debugLog.capture("LOG", ['[VideoLoad] loadVideoFromEntry[0]: "' + video + '", isImage=false']);
        debugLog.capture("LOG", ["[VideoLoad] Loading video[0] from URL: " + video.substring(0, 80) + "..."]);
        debugLog.capture("WARN", [{fileName: "/recording.mov?X-Amz-Signature=ProbeSigned"}]);
        debugLog.capture("LOG", ["[VideoLoad] Loading video[1] from URL: https://viewer:ProbeTruncated..."]);
        debugLog.capture("LOG", ["https://example.org:8080/asset.mp4"]);
        const failure = new Error("Could not load " + video);
        failure.stack = "at restore (https://example.org/frame#access_token=ProbeStack)";
        debugLog.capture("ERROR", [failure]);
        const raw = debugLog.buffer.join("\n");
        expect(raw).toContain("ProbeQuery");

        debugLog.export();
        debugLog.export({stripCoordinates:false});
        debugLog.export({stripCoordinates:true});
        debugLog.export();
        const [filtered, full, explicit, again] = await Promise.all(create.mock.calls.map(([blob]) => blob.text()));
        expect(filtered).not.toMatch(/34\.125|-118\.75/);
        expect(filtered).toContain("California");
        expect(filtered).toContain('"alt":1200');
        expect(filtered).toContain('"width":900');
        expect(filtered).toContain("Manual Cam Lat");
        for (const value of ["36.4513", "35.5612", "-122.6781", "-121.5241", "-120.1123",
            "[37,-118]", "[38,-119]", "-117", "-116", "35.17123", "-118.139", "-119.4432", "36.3281",
            "34.1234", "34.2345"]) {
            expect(filtered).not.toContain(value);
            expect(full).toContain(value);
        }
        expect(filtered).toContain("WARN: Target set to:");
        expect(filtered).toContain("posHigh at track point 7");
        expect(filtered).not.toMatch(/36\.418347|BAD_LON/);
        expect(full).not.toMatch(/36\.418347|BAD_LON/);
        expect(filtered).toEqual(explicit);
        expect(again).toEqual(filtered);
        for (const download of [filtered, full]) {
            expect(download).not.toMatch(/Probe|viewer:/);
            expect(download).toContain("example.org/clip.mp4");
            expect(download).toContain("recording.mov");
            expect(download).toContain("https://example.org:8080/asset.mp4");
        }
        expect(full).toContain("34.125");
        expect(full).toContain("-118.75");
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
