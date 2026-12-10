// The rules of Help > Diagnose System Issues (src/diagnostics/DiagnosticReport.js): what a
// failed code file means, and the text of the report. The browser probes themselves are
// checked in a real browser; these are the pure parts.
import {chunkFinding, cspBlockedSource, cspFindings, featureNames, finding, formatReport, groupChunkFindings,
    passed, RUNTIME_FILES, serverTextProblem} from "../src/diagnostics/DiagnosticReport";
import {cleanBlockedAddress, cleanTileAddress, failedTiles, recordTileFailure} from "../src/diagnostics/DiagnosticEvents";
import fs from "fs";
import path from "path";
import {chunkNames} from "../scripts/channelBuild";

const origin = "https://example.test";
const probe = (over = {}) => ({id: "7024", file: "7024.239db372cfa6bdfc0916.bundle.js",
    url: `${origin}/sitrec/7024.239db372cfa6bdfc0916.bundle.js`, kind: "js",
    status: 200, type: "text/javascript", redirected: false, finalUrl: `${origin}/sitrec/7024.239db372cfa6bdfc0916.bundle.js`, ...over});
const groups = ["vehicle-browser", "vehicle-editor"];

describe("A code file that the browser asked for", () => {
    test("a JavaScript file with status 200 is good", () => {
        expect(chunkFinding(probe(), {pageOrigin: origin})).toBeNull();
        expect(chunkFinding(probe({kind: "css", type: "text/css; charset=utf-8"}), {pageOrigin: origin})).toBeNull();
    });

    test("404, and the server says the file is not on its disk: an incomplete deployment", () => {
        const f = chunkFinding(probe({status: 404, type: "text/html"}), {onDisk: {exists: false}, groups, pageOrigin: origin});
        expect(f.code).toBe("CHUNK-404");
        expect(f.level).toBe("error");
        expect(f.title).toBe("Code file 7024 not found (HTTP 404)");
        expect(f.summary).toMatch(/NOT on the server/);
        expect(f.summary).toMatch(/Custom Object Designer \(Browse custom objects…\)/);
        expect(f.fix).toMatch(/complete build folder/);
        expect(f.detail.join("\n")).toMatch(/On disk: {2}not in the build folder/);
        expect(f.detail.join("\n")).toMatch(/\[vehicle-browser, vehicle-editor\]/);
    });

    test("404, but the file is on the disk: a web server rule", () => {
        const f = chunkFinding(probe({status: 404, type: "text/html"}), {onDisk: {exists: true, size: 20124, readable: true}, groups, pageOrigin: origin});
        expect(f.code).toBe("CHUNK-404");
        expect(f.summary).toMatch(/IS on the server disk/);
        expect(f.fix).toMatch(/web server or proxy rules/);
        expect(f.detail.join("\n")).toMatch(/present \(20,124 bytes\)/);
    });

    test("403 for a file the server cannot read: file permissions", () => {
        const f = chunkFinding(probe({status: 403, type: "text/html"}), {onDisk: {exists: true, size: 5, readable: false}, pageOrigin: origin});
        expect(f.code).toBe("CHUNK-403");
        expect(f.summary).toMatch(/cannot read it/);
        expect(f.detail.join("\n")).toMatch(/NOT readable by the server/);
    });

    test("a web page in place of the file: a fallback or sign-in page", () => {
        expect(chunkFinding(probe({type: "text/html; charset=UTF-8"}), {pageOrigin: origin}).code).toBe("CHUNK-HTML");
    });

    test("a redirect to another site: a sign-in layer", () => {
        const f = chunkFinding(probe({redirected: true, finalUrl: "https://login.example.org/start", type: "text/html"}), {pageOrigin: origin});
        expect(f.code).toBe("CHUNK-REDIRECT");
        expect(f.summary).toMatch(/login\.example\.org/);
    });

    test("no answer at all: a network filter", () => {
        expect(chunkFinding(probe({status: 0, type: "", error: "Failed to fetch"}), {pageOrigin: origin}).code).toBe("CHUNK-NET");
    });

    test("the wrong type", () => {
        expect(chunkFinding(probe({type: "text/plain"}), {pageOrigin: origin}).code).toBe("CHUNK-TYPE");
    });

    test("a server error", () => {
        expect(chunkFinding(probe({status: 502, type: "text/plain"}), {pageOrigin: origin}).code).toBe("CHUNK-HTTP");
    });

    test("an unnamed group is shown by its module name", () => {
        expect(featureNames(["./src/videoFilters/VideoFilterDialog.js", "skyline-match"])).toEqual(["VideoFilterDialog", "Match Skyline"]);
    });
});

describe("Many failures of the same kind", () => {
    test("become one finding with every file in the detail", () => {
        const many = Array.from({length: 9}, (_, i) =>
            chunkFinding(probe({id: String(i), status: 404, type: "text/html"}), {onDisk: {exists: false}, pageOrigin: origin}));
        const out = groupChunkFindings(many);
        expect(out).toHaveLength(1);
        expect(out[0].title).toBe("9 code files fail the same way (CHUNK-404)");
        expect(out[0].detail.filter(line => /^Code file/.test(line))).toHaveLength(9);
    });

    test("a few stay separate", () => {
        const few = [chunkFinding(probe({status: 404, type: "text/html"}), {pageOrigin: origin})];
        expect(groupChunkFindings(few)).toEqual(few);
    });
});

describe("Server answers and security policy blocks", () => {
    test("PHP source, an HTML page and JSON are told apart", () => {
        expect(serverTextProblem("<?php\nrequire 'x';", "text/plain")).toBe("php-source");
        expect(serverTextProblem("<!DOCTYPE html><html>", "text/html")).toBe("html");
        expect(serverTextProblem('{"a":1}', "application/json")).toBe("");
        expect(serverTextProblem("Fatal error", "text/plain")).toBe("not-json");
    });

    test("a blocked address is reduced to a source a policy can name", () => {
        expect(cspBlockedSource("blob:https://example.test/1234")).toBe("blob");
        expect(cspBlockedSource("data:image/png;base64,AAAA")).toBe("data");
        expect(cspBlockedSource("wasm-eval")).toBe("wasm-eval");
        expect(cspBlockedSource("https://tiles.example.org/1/2/3.png", origin)).toBe("https://tiles.example.org");
        expect(cspBlockedSource("https://example.test/x.js", origin)).toBe("self");
    });

    test("a block says what it breaks and what to add", () => {
        const [f] = cspFindings([{directive: "worker-src", blocked: "blob", count: 3, sample: "blob: address"}]);
        expect(f.code).toBe("CSP-BLOCK");
        expect(f.summary).toMatch(/video decoding/);
        expect(f.fix).toBe("Add blob: to worker-src in the policy that the server or load balancer sends.");
        const [w] = cspFindings([{directive: "script-src", blocked: "wasm-eval", count: 1}]);
        expect(w.fix).toMatch(/'wasm-unsafe-eval' to script-src/);
    });
});

describe("A tile address in the report", () => {
    test("has no query (a key) and no tile numbers (a place)", () => {
        expect(cleanTileAddress("https://tiles.example.org/v1/12/654/1583.png?access_token=SECRET"))
            .toBe("https://tiles.example.org/v#/#/#/#.png");
        expect(cleanTileAddress("https://example.test/sitrec-terrain/elevation/9/88/201.png"))
            .toBe("https://example.test/sitrec-terrain/elevation/#/#/#.png");
        expect(cleanTileAddress("https://example.test/tiles/z12_x654_y1583.jpg")).toBe("https://example.test/tiles/z#_x#_y#.jpg");
        expect(cleanTileAddress("https://example.test/wms/-118.25,34.05,-118.20,34.10/img.png")).toBe("https://example.test/wms/#,#,#,#/img.png");
    });

    test("an address in the error message is cleaned too", () => {
        recordTileFailure("map", "Test source", "https://tiles.example.org/12/654/1583.png?key=SECRET",
            new Error("HTTP 404 for https://tiles.example.org/12/654/1583.png?key=SECRET"));
        const [record] = failedTiles();
        expect(record.url).toBe("https://tiles.example.org/#/#/#.png");
        expect(record.message).toBe("HTTP 404 for https://tiles.example.org/#/#/#.png");
        expect(record.failure).toBe("404");
        expect(JSON.stringify(record)).not.toMatch(/SECRET|654|1583/);
    });
});

describe("An address that the security policy blocked", () => {
    test("keeps no key, no position and no file name: only the origin", () => {
        expect(cleanBlockedAddress("https://api.mapbox.com/v4/mapbox.satellite/12/654/1583@2x.jpg90?access_token=pk.SECRET"))
            .toBe("https://api.mapbox.com");
        expect(cleanBlockedAddress("https://bucket.example.test/uploads/1a2b3c/My Flight.kml"))
            .toBe("https://bucket.example.test");
        expect(cleanBlockedAddress("blob:https://example.test/0b1c")).toBe("blob: address");
        expect(cleanBlockedAddress("data:image/png;base64,AAAA")).toBe("data: address");
        expect(cleanBlockedAddress("eval")).toBe("eval");
        expect(cleanBlockedAddress("wasm-eval")).toBe("wasm-eval");
        expect(cleanBlockedAddress("")).toBe("(address)");
    });
});

describe("The server answers for a fixed list of library and data files", () => {
    test("the list in config_paths.php equals RUNTIME_FILES", () => {
        const php = fs.readFileSync(path.join(__dirname, "../sitrecServer/config_paths.php"), "utf8");
        const block = /\$diagnoseDataFiles = \[([\s\S]*?)\];/.exec(php);
        expect(block).not.toBeNull();
        const serverList = [...block[1].matchAll(/'([^']+)'/g)].map(m => m[1]).sort();
        expect(serverList).toEqual(RUNTIME_FILES.map(([file]) => file).sort());
        // Any other path under data/ can be a server cache, so it must not be answered.
        expect(php).not.toMatch(/#\^\(libs\|data\)\//);
    });
});

describe("The report text", () => {
    const header = {version: "2.214.1", buildId: "shipped-1", page: "https://example.test/sitrec/", browser: "Test", time: "now"};

    test("lists problems first, each with a code to write down, then the detail", () => {
        const findings = [
            passed("Build files", "page matches server build"),
            finding("WORKER-BLOB", "error", "Security policy", "Workers from blob: addresses are blocked", {summary: "Videos will not load.", fix: "Add blob: to worker-src."}),
            chunkFinding(probe({status: 404, type: "text/html"}), {onDisk: {exists: false}, groups, pageOrigin: origin}),
            finding("CLOCK", "warn", "Server", "Clocks differ by 9 minutes", {summary: "Clocks disagree.", fix: "Set the clock."}),
            passed("Browser", "WebGL 2"),
        ];
        const text = formatReport(header, findings);
        expect(text).toMatch(/^SITREC SYSTEM CHECK\n/);
        expect(text).toMatch(/Result {3}2 problems, 1 warning, 2 passed/);
        expect(text).toMatch(/\nPROBLEMS\nE1 WORKER-BLOB {2}Workers from blob: addresses are blocked\n {3}Videos will not load\.\n {3}Fix: Add blob: to worker-src\.\nE2 CHUNK-404 {2}Code file 7024 not found \(HTTP 404\)/);
        expect(text).toMatch(/\nWARNINGS\nW1 CLOCK {2}Clocks differ by 9 minutes/);
        expect(text).toMatch(/\nPASSED\nBuild files: page matches server build\nBrowser: WebGL 2\n/);
        expect(text).toMatch(/\nDETAIL\nE2 CHUNK-404 {2}Code file 7024 not found \(HTTP 404\)\n {3}File: {5}https:\/\/example\.test/);
        expect(text.indexOf("PROBLEMS")).toBeLessThan(text.indexOf("WARNINGS"));
        expect(text.indexOf("PASSED")).toBeLessThan(text.indexOf("DETAIL"));
        for (const line of text.split("\n").filter(l => !/^ {3}(File|Used by|Means|On disk|Answer):/.test(l))) {
            expect(line.length).toBeLessThanOrEqual(220);
        }
    });

    test("says so when nothing is wrong, before any notes", () => {
        expect(formatReport(header, [passed("Browser", "WebGL 2")])).toMatch(/No problems found\./);
        const withNote = formatReport(header, [finding("GPU-HIDDEN", "info", "Browser", "GPU not identified", {summary: "Cannot tell."})]);
        expect(withNote).toMatch(/\n\nNo problems found\.\n\nNOTES\nI1 GPU-HIDDEN {2}GPU not identified\n/);
    });
});

describe("The chunk list that the build writes", () => {
    test("names the groups that load each chunk", () => {
        const group = (name, request) => ({name, origins: request ? [{request}] : []});
        const compilation = {
            outputOptions: {chunkLoadingGlobal: "webpackChunksitrec_x"},
            chunks: new Set([
                {id: 7024, files: new Set(["7024.aaaa.bundle.js"]), groupsIterable: [group("vehicle-browser"), group("vehicle-editor")]},
                {id: 811, files: new Set(["811.bbbb.bundle.js"]), groupsIterable: [group(undefined, "./workers/MurmurationWorker.js")]},
                {id: 99, files: new Set(["99.cccc.bundle.js"])},
            ]),
        };
        const written = JSON.parse(JSON.stringify(chunkNames(compilation, {id: "x"})));
        expect(written.groups).toEqual({7024: ["vehicle-browser", "vehicle-editor"], 811: ["./workers/MurmurationWorker.js"]});
    });
});
