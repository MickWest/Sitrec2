// The rules of Help > Diagnose System Issues: what each probe result means, and the text of
// the report. Pure functions with no imports, so the developer-side unit tests can load them
// (tests/DiagnosticReport.test.js). SystemDiagnostics.js runs the probes in the browser.
//
// The report is read on screen, copied, or written down by hand on a system that allows
// neither a download nor a script. So each problem has a short code that is easy to write
// ("E1 CHUNK-404"), a title of one line, and one or two lines of cause and fix. The longer
// facts are in a DETAIL section after all the problems.

export const LEVELS = ["error", "warn", "info", "ok"];
const PREFIX = {error: "E", warn: "W", info: "I"};

// A finding: {code, level, area, title, summary, fix, detail: [lines]}.
// `area` groups the passed checks into one line each at the end of the summary.
export function finding(code, level, area, title, {summary = "", fix = "", detail = []} = {}) {
    return {code, level, area, title, summary, fix, detail: detail.filter(line => line !== null && line !== undefined && line !== "")};
}

export function passed(area, title) {
    return finding("OK", "ok", area, title);
}

// The user-facing names of the code that each named chunk group holds. The build writes the
// group names of each chunk into app-chunks.json (scripts/channelBuild.js, `groups`). A
// group with no name here is shown by its own name, which is still useful to a developer.
const FEATURES = {
    "vehicle-browser": "Custom Object Designer (Browse custom objects…)",
    "vehicle-editor": "Custom Object Designer (Edit design…)",
    "vehicle-generator": "custom objects (vehicles, balloons, kites, birds, towers)",
    "vehicle-exporter": "Freeze as GLB",
    "vehicle-kite-default": "Add Kite",
    "vehicle-thermal": "thermal state of custom objects",
    "skyline-match": "Match Skyline",
    "refraction-tool": "Refraction tool",
    "physical-thermal": "Physical thermal rendering",
    "geotiff": "GeoTIFF loading",
    "proj4": "map projections of imported files",
    "parquet-writer": "Parquet export",
    "satellite-parquet": "satellite history files",
    "tz-lookup": "time zone lookup",
    "livefeeds": "live data feeds",
    "adsb-live": "live aircraft traffic",
    "voice": "voice control",
    "doppler-geolocation": "Doppler Geolocation",
    "doppler-archive": "Doppler Geolocation",
    "doppler-diagnostics": "Doppler Geolocation",
    "doppler-report": "Doppler Geolocation",
    "doppler-scene": "Doppler Geolocation",
    "index": "Sitrec itself",
    "bootstrap": "Sitrec startup",
};

// "./src/videoFilters/VideoFilterDialog.js" -> "VideoFilterDialog"
function moduleName(request) {
    const m = /([^/\\]+?)(?:\.[cm]?[jt]s)?$/.exec(String(request || ""));
    return m ? m[1] : String(request || "");
}

export function featureNames(groups = []) {
    const names = [];
    for (const group of groups) {
        const name = FEATURES[group] ?? moduleName(group);
        if (name && !names.includes(name)) names.push(name);
    }
    return names;
}

// What the browser got when it asked for one code file (a chunk or a style sheet).
//   probe: {id, file, url, kind: "js"|"css", status, type, redirected, finalUrl, error}
//   onDisk: the server's answer for this file, {exists, size, readable}, or undefined
//   groups: the chunk group names of this chunk
// Returns null when the file is good.
export function chunkFinding(probe, {onDisk, groups = [], pageOrigin = ""} = {}) {
    const {id, url, kind = "js", status = 0, type = "", redirected = false, finalUrl = "", error = ""} = probe;
    const wantType = kind === "css" ? /text\/css/i : /javascript|ecmascript/i;
    const isHtml = /text\/html/i.test(type);
    const ok = status >= 200 && status < 300 && wantType.test(type) && !isHtml && !redirectedAway(finalUrl, pageOrigin);
    if (ok) return null;

    const what = kind === "css" ? "Style file" : "Code file";
    const features = featureNames(groups);
    const uses = features.length ? features.join(", ") : "a part of Sitrec that loads when it is first used";
    const usedBy = `${features.length ? features.join("; ") : "unknown part"}${groups.length ? ` [${groups.join(", ")}]` : ""}`;
    const disk = diskLine(onDisk);
    const common = [
        `File:     ${url}`,
        `Answer:   ${status ? `HTTP ${status}` : "no answer"}${type ? `, ${type}` : ""}${redirected ? `, redirected to ${finalUrl}` : ""}${error ? `, ${error}` : ""}`,
        disk ? `On disk:  ${disk}` : null,
        `Used by:  ${usedBy}`,
    ];

    const onDiskYes = onDisk?.exists === true, onDiskNo = onDisk?.exists === false;
    let code, title, summary, fix, means;
    if (!status) {
        code = "CHUNK-NET";
        title = `${what} ${id} cannot be fetched`;
        summary = `No answer: a proxy, firewall, filter or browser extension stopped the request.`;
        fix = "Allow this site's .js and .css files through the proxy or filter.";
        means = "The request did not reach the server, or its answer did not reach the browser. Network filters that scan script files are a common cause.";
    } else if (redirectedAway(finalUrl, pageOrigin) || (redirected && isHtml)) {
        code = "CHUNK-REDIRECT";
        title = `${what} ${id} was redirected`;
        summary = `The request went to ${hostOf(finalUrl) || "another page"}, often a sign-in page that a session timeout sends.`;
        fix = "Sign in again and reload. If it persists, exempt the app's static files from the sign-in redirect.";
        means = "An authentication layer in front of Sitrec answers some requests with a redirect. The page loaded earlier, so the redirect is new or applies only to some paths.";
    } else if (status === 404 || status === 410) {
        code = "CHUNK-404";
        title = `${what} ${id} not found (HTTP ${status})`;
        if (onDiskYes) {
            summary = `The file IS on the server disk, but the web server does not serve it.`;
            fix = "Check the web server or proxy rules for this folder (a location or rewrite rule).";
        } else if (onDiskNo) {
            summary = `The file is NOT on the server: the deployment is incomplete.`;
            fix = "Copy the complete build folder to the server again, all files.";
        } else {
            summary = `The server has no such file. ${uses} cannot load.`;
            fix = "Copy the complete build folder to the server again, all files.";
        }
        means = "A deployment that copies only some files, or a cleanup that removed files of the running build, gives this. So does a web server rule that does not serve files with this name.";
    } else if (status === 401 || status === 403) {
        code = "CHUNK-403";
        title = `${what} ${id} refused (HTTP ${status})`;
        summary = onDiskYes && onDisk.readable === false
            ? "The file is on the server, but the web server cannot read it (file permissions)."
            : "The web server or a proxy refuses this file.";
        fix = onDiskYes && onDisk.readable === false
            ? "Make every file of the build folder readable by the web server."
            : "Check file permissions and any access rule or filter for this folder.";
        means = "A permission problem on the file, or an access rule (a web application firewall, a proxy filter, a sign-in requirement) that matches this file.";
    } else if (status >= 200 && status < 300 && isHtml) {
        code = "CHUNK-HTML";
        title = `${what} ${id} answered with a web page`;
        summary = "The server sent an HTML page in place of the file: a fallback, error or sign-in page.";
        fix = onDiskNo ? "Copy the complete build folder to the server again." : "Check the web server's fallback rule (try_files, rewrite) for this folder.";
        means = "A rule that answers every unknown path with index.html, or a proxy error page, hides a missing or blocked file. The browser then reports the chunk as 'missing'.";
    } else if (status >= 200 && status < 300) {
        code = "CHUNK-TYPE";
        title = `${what} ${id} has the wrong type`;
        summary = `The server labels it "${type || "no type"}", so the browser may refuse to run it.`;
        fix = `Serve .${kind} files as ${kind === "css" ? "text/css" : "text/javascript"}.`;
        means = "With the header X-Content-Type-Options: nosniff, a browser does not run a script whose type is not a JavaScript type.";
    } else {
        code = "CHUNK-HTTP";
        title = `${what} ${id} failed (HTTP ${status})`;
        summary = status >= 500 ? "The server or a proxy failed while sending the file." : "The server refused the request.";
        fix = "Check the web server and proxy logs for this file.";
        means = "An error that is not a missing or refused file.";
    }
    return finding(code, "error", "Build files", title, {
        summary: `${summary}${code !== "CHUNK-404" || onDiskYes || onDiskNo ? ` Affects: ${uses}.` : ""}`,
        fix, detail: [...common, `Means:    ${means}`]});
}

function diskLine(onDisk) {
    if (!onDisk) return "";
    if (onDisk.exists === false) return "not in the build folder on the server";
    if (onDisk.exists === true) {
        const size = Number.isFinite(onDisk.size) ? `${onDisk.size.toLocaleString("en-US")} bytes` : "size unknown";
        return `present (${size})${onDisk.readable === false ? ", NOT readable by the server" : ""}`;
    }
    return "";
}

function hostOf(url) {
    try { return new URL(url).host; } catch { return ""; }
}

function redirectedAway(finalUrl, pageOrigin) {
    if (!finalUrl || !pageOrigin) return false;
    try { return new URL(finalUrl).origin !== pageOrigin; } catch { return false; }
}

// Many files that fail for the same reason make one finding, not a hundred.
export function groupChunkFindings(findings, max = 4) {
    const byCode = new Map();
    for (const f of findings) {
        if (!byCode.has(f.code)) byCode.set(f.code, []);
        byCode.get(f.code).push(f);
    }
    const out = [];
    for (const [code, list] of byCode) {
        if (list.length <= max) { out.push(...list); continue; }
        const first = list[0];
        out.push(finding(code, first.level, first.area, `${list.length} code files fail the same way (${code})`, {
            summary: `${first.summary.replace(/ Affects: .*$/, "")} Most features that load on first use will fail.`,
            fix: first.fix,
            detail: list.flatMap(f => [f.title, ...f.detail.map(line => "  " + line)]),
        }));
    }
    return out;
}

// How a server answer for a JSON endpoint went wrong, or "" when it looks right.
export function serverTextProblem(text, type = "") {
    const start = String(text || "").trimStart().slice(0, 200);
    if (/^<\?php/i.test(start)) return "php-source";
    if (/^</.test(start) || /text\/html/i.test(type)) return "html";
    if (!/^[[{]/.test(start)) return "not-json";
    return "";
}

// Content-Security-Policy violations recorded since the page loaded, grouped by what was
// blocked. Each record: {directive, blocked, count, sample}.
const CSP_EFFECT = [
    [/^worker-src|^child-src/, (b) => b === "blob" ? "video decoding and other background work (blob: workers)" : "background workers (terrain, analysis, scripted moves)"],
    [/^img-src/, (b) => b === "blob" ? "map imagery (tiles are shown from blob: URLs)" : b === "data" ? "generated textures" : "images from this host"],
    [/^connect-src/, (b) => b === "blob" ? "3D models with embedded textures" : "requests to this host (map, elevation, data or saves)"],
    [/^script-src/, (b) => b === "eval" ? "code that compiles at run time (OpenCV, some image decoders)" : b === "wasm-eval" ? "WebAssembly (OpenCV, image and catalog decoders)" : "scripts from this source"],
    [/^style-src/, () => "page styling"],
    [/^font-src/, () => "fonts of the control panel"],
    [/^media-src/, () => "video and audio"],
];

export function cspFindings(violations = []) {
    return violations.map(v => {
        const rule = CSP_EFFECT.find(([re]) => re.test(v.directive));
        const effect = rule ? rule[1](v.blocked) : "the blocked resource";
        const blocked = v.blocked === "eval" ? "code compiled at run time" : v.blocked === "wasm-eval" ? "WebAssembly"
            : v.blocked === "blob" || v.blocked === "data" ? `${v.blocked}: addresses` : v.blocked === "self" ? "this site's own files"
            : v.blocked === "inline" ? "inline code or style" : v.blocked;
        return finding("CSP-BLOCK", "error", "Security policy", `Policy blocks ${blocked} (${v.directive})`, {
            summary: `The Content-Security-Policy stopped ${v.count} request${v.count === 1 ? "" : "s"}. Affects: ${effect}.`,
            fix: `Add ${cspSource(v.blocked)} to ${v.directive.split(" ")[0]} in the policy that the server or load balancer sends.`,
            detail: [`Directive: ${v.directive}`, `Blocked:   ${v.blocked}`, v.sample ? `Example:   ${v.sample}` : null,
                `Times:     ${v.count} since the page loaded`,
                "See docs/dev/SecurityHeaders.md for the policy Sitrec needs."],
        });
    });
}

function cspSource(blocked) {
    if (blocked === "eval") return "'unsafe-eval'";
    if (blocked === "wasm-eval") return "'wasm-unsafe-eval'";
    if (blocked === "blob" || blocked === "data") return `${blocked}:`;
    if (blocked === "inline") return "'unsafe-inline'";
    return blocked;
}

// Reduce a CSP "blocked URI" to a source a policy can name: "blob", "data", "eval",
// "wasm-eval", "inline", an origin, or "self".
export function cspBlockedSource(blockedURI, pageOrigin = "") {
    const value = String(blockedURI || "");
    if (value === "eval" || value === "wasm-eval" || value === "inline") return value;
    if (/^blob:/.test(value) || value === "blob") return "blob";
    if (/^data:/.test(value) || value === "data") return "data";
    try {
        const origin = new URL(value).origin;
        return origin === pageOrigin ? "self" : origin;
    } catch { return value || "inline"; }
}

// The report text.
//   header: {version, buildId, page, folderState, browser, time}
export function formatReport(header, findings) {
    const problems = findings.filter(f => f.level === "error");
    const warnings = findings.filter(f => f.level === "warn");
    const notes = findings.filter(f => f.level === "info");
    const oks = findings.filter(f => f.level === "ok");
    const numbered = [];
    const lines = [
        "SITREC SYSTEM CHECK",
        `Version  ${header.version || "unknown"}${header.buildId ? `  (${header.buildId})` : ""}`,
        `Page     ${header.page || ""}`,
        `Browser  ${header.browser || ""}`,
        `Time     ${header.time || ""}`,
        `Result   ${count(problems.length, "problem")}, ${count(warnings.length, "warning")}, ${oks.length} passed`,
    ];
    const section = (title, list, level) => {
        if (!list.length) return;
        lines.push("", title);
        list.forEach((f, i) => {
            const tag = `${PREFIX[level]}${i + 1}`;
            numbered.push([tag, f]);
            lines.push(`${tag} ${f.code}  ${f.title}`);
            if (f.summary) lines.push(...wrap(f.summary, 3));
            if (f.fix) lines.push(...wrap(`Fix: ${f.fix}`, 3));
        });
    };
    // "No problems found." comes first, so that notes read as notes and not as the result.
    if (!problems.length && !warnings.length) lines.push("", "No problems found.");
    section("PROBLEMS", problems, "error");
    section("WARNINGS", warnings, "warn");
    section("NOTES", notes, "info");
    if (oks.length) {
        lines.push("", "PASSED");
        const areas = new Map();
        for (const f of oks) {
            if (!areas.has(f.area)) areas.set(f.area, []);
            areas.get(f.area).push(f.title);
        }
        for (const [area, titles] of areas) lines.push(...wrap(`${area}: ${titles.join(", ")}`, 0, 3));
    }
    const detailed = numbered.filter(([, f]) => f.detail.length);
    if (detailed.length) {
        lines.push("", "DETAIL");
        for (const [tag, f] of detailed) {
            lines.push(`${tag} ${f.code}  ${f.title}`);
            for (const line of f.detail) lines.push(`   ${line}`);
        }
    }
    return lines.join("\n") + "\n";
}

function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// Wrap text at 92 columns: short enough to read in the dialog and to paste into a ticket.
function wrap(text, indent, hanging = indent) {
    const width = 92, out = [];
    let line = " ".repeat(indent);
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
        if (line.trim() && line.length + 1 + word.length > width) {
            out.push(line);
            line = " ".repeat(hanging);
        }
        line += (line.trim() ? " " : "") + word;
    }
    if (line.trim()) out.push(line);
    return out;
}

// Other files that parts of Sitrec load from the build folder on first use: [path, kind, use].
// The server answers for these paths only, so this list must equal $diagnoseDataFiles in
// sitrecServer/config_paths.php (tests/DiagnosticReport.test.js checks it). The plot library,
// whose file name has its version, is added by SystemDiagnostics.js.
export const RUNTIME_FILES = [
    ["libs/opencv.js", "js", "Motion Analysis and video tracking (OpenCV)"],
    ["libs/jsfeat.js", "js", "Optical Flow tracking"],
    ["libs/draco/draco_wasm_wrapper.js", "js", "compressed 3D models (Draco)"],
    ["libs/draco/draco_decoder.wasm", "wasm", "compressed 3D models (Draco)"],
    ["libs/openjpeg/openjpegwasm_decode.js", "js", "JPEG 2000 images in NITF files"],
    ["libs/openjpeg/openjpegwasm_decode.wasm", "wasm", "JPEG 2000 images in NITF files"],
    ["data/egm96/egm96-15.bin", "data", "altitude above sea level (geoid)"],
    ["data/fonts/SitrecOSD.ttf", "data", "the on-screen display font"],
    ["data/nightsky/sitrec_bsc_lite.bin", "data", "stars of the night sky"],
    ["data/nightsky/gcat-sizes.csv.gz", "data", "satellite sizes"],
    ["data/timezones/timezone-borders.bin.gz", "data", "time zone lookup"],
    ["data/images/2_no_clouds_4k.jpg", "data", "the globe image"],
];
