// Help > Diagnose System Issues: find what does not work on this installation, and why.
//
// It is in the main bundle on purpose. Its first job is to say why a lazily loaded part of
// Sitrec (a "chunk", such as the 7024 of "Loading chunk 7024 failed") does not load, so it
// must not be a lazily loaded part itself.
//
// Every check here runs in the browser, against this site only, except the map and elevation
// sources that this installation uses (requests that the map makes anyway). It sends no user
// data and no position. One optional server call, config_paths.php?DIAGNOSE, says whether code
// files are on the server's disk; it is absent from a serverless build.
//
// The rules that turn results into messages are in DiagnosticReport.js (pure, unit-tested).

import {chunkFinding, cspFindings, finding, formatReport, groupChunkFindings, passed, RUNTIME_FILES as LISTED_FILES,
    serverTextProblem} from "./DiagnosticReport";
import {cspViolations, failedChunkLoads, failedTiles, withoutRecording} from "./DiagnosticEvents";
import {describeTileFailure} from "../errorHints";
import {buildAssetURL} from "../release/assetURL";
import {cleanBuild} from "../release/channelModel";
import {isLocal, isSecureBuild, isServerless, SITREC_APP, SITREC_SERVER, SITREC_SHARE_APP} from "../configUtils";
import {isSoftwareRenderer, readRendererIdentity} from "../RendererGPUInfo";
import {softwareRendererDowngrade} from "../PerformancePresets";
import {Globals, NodeMan} from "../Globals";
import {getEnv, getEnvBool} from "../envUtils";
import {PLOTLY_SCRIPT} from "../analysis/charts/PlotlyLoader";

const running = cleanBuild(process.env.SITREC_BUILD_INFO);
const TIMEOUT = 15000;

function withTimeout(ms) {
    return typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

function noCache(url) {
    const u = new URL(url, location.href);
    u.searchParams.set("diag", String(Date.now()));
    return u.href;
}

// A server endpoint gets no cache-busting query: some (getsitches.php) answer differently
// when the query has a name they do not expect. cache: "no-store" is enough for those.
async function readJSON(url, {endpoint = false} = {}) {
    try {
        const r = await fetch(endpoint ? url : noCache(url), {cache: "no-store", credentials: "same-origin", signal: withTimeout(TIMEOUT)});
        const text = await r.text();
        let value = null;
        try { value = JSON.parse(text); } catch { /* reported by the caller */ }
        return {status: r.status, type: r.headers.get("content-type") || "", text, value, date: r.headers.get("date")};
    } catch (e) {
        return {status: 0, type: "", text: "", value: null, error: e?.message || String(e)};
    }
}

// Ask for one file the way a server answers a script request, without downloading it.
async function probeFile(url) {
    const tryOnce = async method => {
        const r = await fetch(noCache(url), {method, cache: "no-store", credentials: "same-origin", signal: withTimeout(TIMEOUT)});
        if (method === "GET") r.body?.cancel().catch(() => {});
        return {status: r.status, type: r.headers.get("content-type") || "", redirected: r.redirected, finalUrl: r.url};
    };
    try {
        const head = await tryOnce("HEAD");
        // Some proxies refuse HEAD; ask again the normal way.
        if (head.status === 405 || head.status === 501) return await tryOnce("GET");
        return head;
    } catch (e) {
        return {status: 0, type: "", error: e?.message || String(e)};
    }
}

async function inBatches(items, size, fn) {
    const out = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]);
        }
    };
    await Promise.all(Array.from({length: Math.min(size, items.length)}, worker));
    return out;
}

// ---------------------------------------------------------------------------------------
// Build files: the page's build against the build folder, and every code file of the build.

async function checkBuildFiles(results, progress) {
    const area = "Build files";
    const info = await readJSON(buildAssetURL("build-info.json"));
    const folderBuild = cleanBuild(info.value);
    if (info.status === 404 || info.status === 410) {
        results.push(finding("BUILD-GONE", "error", area, "This page's build is no longer on the server", {
            summary: "The files of the build this page runs were removed or replaced by another build in another folder.",
            fix: "Reload the page.",
            detail: [`build-info.json: HTTP ${info.status} at ${new URL(buildAssetURL("build-info.json"), location.href).href}`,
                `Page build: ${running?.id || "unknown"}`]}));
        return;
    }
    if (!folderBuild) {
        results.push(finding("BUILD-INFO", "warn", area, "build-info.json cannot be read", {
            summary: "Sitrec cannot tell if this page is older than the server's build, so it cannot offer a reload when a part fails to load.",
            fix: "Make sure build-info.json of the build folder is served as JSON.",
            detail: [`Answer: ${info.status ? `HTTP ${info.status}, ${info.type}` : `no answer${info.error ? `, ${info.error}` : ""}`}`]}));
    } else if (running && folderBuild.id !== running.id) {
        results.push(finding("BUILD-STALE", "error", area, "This page is older than the server's build", {
            summary: "The server was updated after this page opened. Parts that load on first use will fail.",
            fix: "Save your work, then reload the page.",
            detail: [`Page build:   ${running.version} ${running.id}`, `Server build: ${folderBuild.version} ${folderBuild.id}`]}));
        return;     // every chunk name of this page differs from the folder's; the list below would mislead
    } else {
        results.push(passed(area, "page matches server build"));
    }

    const list = await readJSON(buildAssetURL("app-chunks.json"));
    const chunks = list.value?.chunks, styles = list.value?.styles || {}, groups = list.value?.groups || {};
    if (!chunks || typeof chunks !== "object") {
        results.push(finding("CHUNK-LIST", "warn", area, "The list of code files cannot be read", {
            summary: "app-chunks.json is missing or not JSON, so the code files cannot be checked one by one.",
            fix: "Copy the complete build folder to the server again, including the .json files.",
            detail: [`Answer: ${list.status ? `HTTP ${list.status}, ${list.type}` : `no answer${list.error ? `, ${list.error}` : ""}`}`,
                serverTextProblem(list.text, list.type) === "html" ? "The server sent an HTML page in place of the file." : null]}));
        return;
    }

    const files = [
        ...Object.entries(chunks).map(([id, file]) => ({id, file, kind: "js"})),
        ...Object.entries(styles).map(([id, file]) => ({id, file, kind: "css"})),
    ].filter(f => typeof f.file === "string" && /^[A-Za-z0-9_][A-Za-z0-9._~@+-]*\.(?:js|css)$/.test(f.file));
    let done = 0;
    const probes = await inBatches(files, 6, async f => {
        const url = new URL(buildAssetURL(f.file), location.href).href;
        const probe = {...f, url, ...(await probeFile(url))};
        progress(`Checking code files: ${++done} of ${files.length}`);
        return probe;
    });

    const failing = probes.filter(p => chunkFinding(p, {pageOrigin: location.origin}));
    const onDisk = failing.length ? await serverFileState(failing.map(p => p.file)) : null;
    const chunkResults = failing.map(p => chunkFinding(p, {onDisk: onDisk?.files?.[p.file], groups: groups[p.id] || [], pageOrigin: location.origin}));
    results.push(...groupChunkFindings(chunkResults));
    const jsCount = files.filter(f => f.kind === "js").length, cssCount = files.length - jsCount;
    if (!failing.length) results.push(passed(area, `${jsCount} code files, ${cssCount} style files`));

    // Loads that failed earlier in this session. If the file is good now, the cause was
    // passing (a network drop, a deploy during the session, a sign-in that has expired since).
    const goodNow = new Set(probes.filter(p => !failing.includes(p)).map(p => p.id));
    for (const f of failedChunkLoads()) {
        if (failing.some(p => p.id === f.chunkId)) continue;   // already reported, with its cause
        results.push(finding("CHUNK-EARLIER", "warn", area, `Code file ${f.chunkId} failed to load earlier`, {
            summary: goodNow.has(f.chunkId)
                ? "It loads now, so the cause has passed (a network drop, an update during the session, an expired sign-in)."
                : "It is not in this build's list now.",
            fix: goodNow.has(f.chunkId) ? "Try the action again. If it fails again, run this check right after the failure." : "Reload the page.",
            detail: [`When:  ${f.time.toISOString()}`, `Error: ${f.message}`,
                groups[f.chunkId] ? `Used by: ${groups[f.chunkId].join(", ")}` : null]}));
    }
}

// The server's view of failing files (config_paths.php?DIAGNOSE). Null when there is no
// server, or it is an older server without this call.
let serverDiag = null;
async function serverFileState(fileNames = [], dataFiles = []) {
    if (isServerless || !SITREC_SERVER) return null;
    const app = SITREC_SHARE_APP || "", assets = SITREC_APP || "";
    const folder = assets.startsWith(app) ? assets.slice(app.length) : "";
    try {
        const r = await fetch(SITREC_SERVER + "config_paths.php?DIAGNOSE", {
            method: "POST", cache: "no-store", credentials: "same-origin", signal: withTimeout(TIMEOUT),
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, files: fileNames.slice(0, 500), data: dataFiles.slice(0, 50)})});
        const text = await r.text();
        if (!r.ok || serverTextProblem(text, r.headers.get("content-type") || "")) return null;
        serverDiag = JSON.parse(text);
        serverDiag.receivedAt = Date.now();
        return serverDiag;
    } catch {
        return null;
    }
}

// ---------------------------------------------------------------------------------------
// Other files that parts of Sitrec load from the build folder on first use. A deployment that
// copies only some folders (no libs/, no data/) breaks these the same way as a missing chunk.

const RUNTIME_FILES = [...LISTED_FILES, [PLOTLY_SCRIPT.replace(/^\.\//, ""), "js", "charts"]];

async function checkRuntimeFiles(results) {
    const area = "Library and data files";
    const probes = await inBatches(RUNTIME_FILES, 6, async ([file, kind, use]) => {
        const url = new URL(buildAssetURL(file), location.href).href;
        return {file, kind, use, url, ...(await probeFile(url))};
    });
    const bad = [];
    for (const p of probes) {
        const good = p.status >= 200 && p.status < 300 && !/text\/html/i.test(p.type);
        if (!good) bad.push(p);
        // A .wasm file with another type still works, more slowly (no streaming compile).
        else if (p.kind === "wasm" && !/application\/wasm/i.test(p.type)) results.push(finding("WASM-TYPE", "warn", area,
            `${p.file} has type "${p.type || "none"}"`, {
                summary: `Browsers compile WebAssembly faster when it is served as application/wasm. Affects: ${p.use}.`,
                fix: "Serve .wasm files with the type application/wasm.", detail: [`File: ${p.url}`]}));
    }
    const onDisk = bad.length ? await serverFileState([], bad.map(p => p.file)) : null;
    for (const p of bad) {
        const disk = onDisk?.data?.[p.file];
        const html = p.status >= 200 && p.status < 300;
        results.push(finding(html ? "FILE-HTML" : p.status ? "FILE-404" : "FILE-NET", "error", area,
            `${p.file} ${html ? "answered with a web page" : p.status ? `failed (HTTP ${p.status})` : "cannot be fetched"}`, {
                summary: `${disk?.exists === true ? "The file IS on the server disk, but it is not served." : disk?.exists === false ? "The file is NOT on the server." : ""} Affects: ${p.use}.`.trim(),
                fix: disk?.exists === true ? "Check the web server rules for this folder." : `Copy the build's ${p.file.split("/")[0]}/ folder to the server.`,
                detail: [`File:   ${p.url}`, `Answer: ${p.status ? `HTTP ${p.status}, ${p.type}` : `no answer${p.error ? `, ${p.error}` : ""}`}`]}));
    }
    if (!bad.length) results.push(passed(area, `${RUNTIME_FILES.length} library and data files`));
}

// ---------------------------------------------------------------------------------------
// The server: the PHP endpoints that enabled features use. Only requests that read.

async function checkServer(results) {
    const area = "Server";
    if (isServerless) {
        results.push(finding("SERVERLESS", "info", area, "Serverless build: no server checks", {summary: "This build saves in the browser and has no server."}));
        return;
    }

    const config = await readJSON(SITREC_SERVER + "config_paths.php?FETCH_CONFIG", {endpoint: true});
    const problem = config.status ? serverTextProblem(config.text, config.type) : "no answer";
    if (problem === "php-source") {
        results.push(finding("PHP-OFF", "error", area, "The server sends PHP code instead of running it", {
            summary: "PHP is not running for sitrecServer/, so saving, the sitch list and sign-in do not work.",
            fix: "Turn on PHP (php-fpm or the PHP module) for the sitrecServer/ folder.",
            detail: [`Address: ${SITREC_SERVER}config_paths.php`]}));
        return;
    }
    if (problem || config.status !== 200) {
        results.push(finding("SERVER-CONFIG", "error", area, "The server configuration cannot be read", {
            summary: "config_paths.php does not answer with JSON. Sitrec may not start again after a reload.",
            fix: "Check that sitrecServer/ is served with PHP, and read the PHP error log.",
            detail: [`Address: ${SITREC_SERVER}config_paths.php?FETCH_CONFIG`,
                `Answer:  ${config.status ? `HTTP ${config.status}, ${config.type}, ${problem || "not the configuration"}` : `no answer${config.error ? `, ${config.error}` : ""}`}`]}));
    } else results.push(passed(area, "configuration"));

    const diag = serverDiag ?? await serverFileState([]);
    if (!diag) {
        results.push(finding("SERVER-DIAG", "info", area, "The server does not answer the diagnostic request", {
            summary: "An older server, or a rule that blocks POST to config_paths.php. The folder and PHP checks are skipped."}));
    } else {
        results.push(passed(area, "PHP"));
        // The server's clock against this computer's clock, when the answer arrived.
        const skew = Number.isFinite(diag.time) ? Math.round(diag.receivedAt / 1000 - diag.time) : 0;
        if (Math.abs(skew) > 300) results.push(finding("CLOCK", "warn", area, `Clocks differ by ${Math.round(Math.abs(skew) / 60)} minutes`, {
            summary: "This computer's clock and the server's clock do not agree. Signed upload addresses and the current time in Sitrec can be wrong.",
            fix: "Set the clock of this computer, or of the server, from a time server.",
            detail: [`This computer minus server: ${skew} seconds`]}));
        else results.push(passed(area, "clock"));

        const saveToServer = getEnvBool("SAVE_TO_SERVER", process.env.SAVE_TO_SERVER);
        const saveToS3 = getEnvBool("SAVE_TO_S3", process.env.SAVE_TO_S3);
        const upload = diag.folders?.upload;
        if (saveToServer && !saveToS3 && upload && !upload.writable) results.push(finding("UPLOAD-DIR", "error", area,
            upload.exists ? "The server cannot write to its upload folder" : "The server's upload folder does not exist", {
                summary: "Saving a sitch and uploading files will fail.",
                fix: upload.exists ? "Give the PHP user write permission on sitrec-upload/." : "Create sitrec-upload/ beside the app folder, writable by PHP."}));
        else if (saveToServer && !saveToS3) results.push(passed(area, "upload folder"));

        // Server fetches that keep a copy write it to sitrec-cache/. proxy.php answers 500 when it
        // cannot write its copy, so the current satellite catalogs fail.
        const cache = diag.folders?.cache;
        if (cache && !cache.writable) results.push(finding("CACHE-DIR", "error", area,
            cache.exists ? "The server cannot write to its cache folder" : "The server's cache folder does not exist", {
                summary: `Server fetches that keep a copy fail. Affects: ${isSecureBuild
                    ? "current satellite catalogs" : "current satellite catalogs, ADS-B tracks, weather soundings, live feeds, Street View"}.`,
                fix: cache.exists ? "Give the PHP user write permission on sitrec-cache/." : "Create sitrec-cache/ beside the app folder, writable by PHP."}));
        else if (cache) results.push(passed(area, "cache folder"));

        // A local install makes no short links (urlUtils.js), so its folder does not matter.
        const shortener = diag.folders?.shortener;
        if (!isLocal && shortener && !shortener.writable) results.push(finding("SHORT-DIR", "warn", area, "Short links cannot be made", {
            summary: "The server's folder for short links (u/) is missing or not writable, so sharing gives long addresses.",
            fix: "Create the u/ folder beside the app folder, writable by PHP."}));

        const ext = diag.extensions || {};
        const needCurl = [
            getEnv("CURRENT_STARLINK", process.env.CURRENT_STARLINK) || getEnv("CURRENT_ACTIVE", process.env.CURRENT_ACTIVE) ? "current satellite catalogs" : "",
            getEnvBool("CHATBOT_ENABLED", process.env.CHATBOT_ENABLED) ? "the AI assistant" : "",
            getEnvBool("S3_READS_VIA_SERVER", process.env.S3_READS_VIA_SERVER) ? "reading saved files through the server" : "",
        ].filter(Boolean);
        if (ext.curl === false && needCurl.length) results.push(finding("PHP-CURL", "error", area, "PHP has no curl extension", {
            summary: `The server cannot fetch for the browser. Affects: ${needCurl.join(", ")}.`,
            fix: "Install and enable the PHP curl extension, then restart PHP."}));
        if (ext.simplexml === false && saveToS3) results.push(finding("PHP-XML", "error", area, "PHP has no SimpleXML extension", {
            summary: "The object storage library needs it, so saving to object storage fails.",
            fix: "Install and enable the PHP xml (SimpleXML) extension, then restart PHP."}));
        if (ext.zlib === false) results.push(finding("PHP-ZLIB", "warn", area, "PHP has no zlib extension", {
            summary: "Satellite catalogs that the server compresses or decompresses will fail.",
            fix: "Install and enable the PHP zlib extension, then restart PHP."}));
    }

    // The sign-in check. A failure at startup leaves the page with a stand-in user.
    const user = await readJSON(SITREC_SERVER + "rehost.php?getuser=1", {endpoint: true});
    if (user.status === 200 && user.value && typeof user.value === "object" && "userID" in user.value) {
        results.push(passed(area, "sign-in check"));
        if (Globals.userData?.noLogin && user.value.userID) results.push(finding("LOGIN-EARLIER", "warn", area, "The sign-in check failed when the page opened", {
            summary: "It works now. This page still uses a stand-in user, so saving and your files may not work.",
            fix: "Reload the page."}));
    } else {
        const p = user.status ? serverTextProblem(user.text, user.type) : "no answer";
        results.push(finding("LOGIN", "error", area, "The sign-in check does not work", {
            summary: "rehost.php?getuser does not answer with a user. Saving, your files and per-user features fail.",
            fix: p === "html" ? "A sign-in page or proxy answers for rehost.php: let the app's PHP requests through." : "Read the PHP error log for rehost.php.",
            detail: [`Answer: ${user.status ? `HTTP ${user.status}, ${user.type}${p ? `, ${p}` : ""}` : `no answer${user.error ? `, ${user.error}` : ""}`}`]}));
    }

    // The sitch list: the sitch browser and the built-in sitches.
    const sitches = await readJSON(SITREC_SERVER + "getsitches.php", {endpoint: true});
    if (sitches.status === 200 && sitches.value && typeof sitches.value === "object") results.push(passed(area, "sitch list"));
    else results.push(finding("SITCH-LIST", "error", area, "The sitch list cannot be read", {
        summary: "getsitches.php does not answer with JSON, so the sitch browser and built-in sitches fail.",
        fix: "Check that data/ is beside sitrecServer/, and read the PHP error log.",
        detail: [`Answer: ${sitches.status ? `HTTP ${sitches.status}, ${sitches.type}` : `no answer${sitches.error ? `, ${sitches.error}` : ""}`}`]}));

    // The AI assistant: does the server offer any model to this user?
    if (getEnvBool("CHATBOT_ENABLED", process.env.CHATBOT_ENABLED)) {
        const chat = await readJSON(SITREC_SERVER + "chatbot.php?fetchModels=1", {endpoint: true});
        const models = Array.isArray(chat.value?.models) ? chat.value.models : null;
        if (!models) results.push(finding("AI", "error", area, "The AI assistant's server does not answer", {
            summary: "chatbot.php?fetchModels does not answer with a model list, so the assistant does not work.",
            fix: "Read the PHP error log for chatbot.php.",
            detail: [`Answer: ${chat.status ? `HTTP ${chat.status}, ${chat.type}` : `no answer${chat.error ? `, ${chat.error}` : ""}`}`]}));
        else if (!models.length) results.push(finding("AI-MODELS", "warn", area, "The AI assistant has no model for this user", {
            summary: "The server has no AI provider key, or this user's group may use no model.",
            fix: "Set a provider key in the server's shared.env, or sign in with a user that may use the assistant."}));
        else results.push(passed(area, "AI assistant"));
    }
}

// ---------------------------------------------------------------------------------------
// Map and elevation: the tiles that failed since the page loaded. It asks for no tile itself,
// so it gives no false alarm for a source that has tiles only for some places and zooms.

function checkMapSources(results) {
    const area = "Map and elevation";
    const ui = NodeMan?.get?.("terrainUI", false);
    const mapName = ui?.mapSources?.[ui?.mapType]?.name ?? ui?.mapType;
    const elevationName = ui?.elevationSources?.[ui?.elevationType]?.name ?? ui?.elevationType;
    const tiles = failedTiles();
    for (const t of tiles) {
        const hint = describeTileFailure({sourceName: t.sourceName, url: t.url, errorMessage: t.message});
        const blocking = !/^\d+$/.test(t.failure) || t.failure === "401" || t.failure === "403";
        const fix = t.failure === "404" ? "Check the source's address template and maximum zoom, or that its tile files are in place."
            : t.failure === "401" || t.failure === "403" ? "Check the source's key or token, and that the provider allows this site."
            : t.failure === "unavailable" ? "Fix the first failure of this source (see DETAIL), then reload."
            : /decode|image/i.test(t.message) ? "The tile arrived but could not be shown: check that img-src of the security policy allows blob:, and that the source sends images."
            : /^\d+$/.test(t.failure) ? "Read the tile server's log." : `Check that this network can reach ${hostName(t.url) || "the tile host"}, or use a mirror.`;
        results.push(finding(t.kind === "map" ? "MAP-TILES" : "ELEV-TILES", blocking ? "error" : "warn", area,
            `${t.count} ${t.kind} tile${t.count === 1 ? "" : "s"} from "${t.sourceName || "unknown source"}" failed (${/^\d+$/.test(t.failure) ? `HTTP ${t.failure}` : t.failure})`, {
                summary: firstSentence(hint) || "The tiles of this source do not load.",
                fix, detail: [`Address: ${t.url}`, `Error:   ${t.message}`, hint ? `Hint:    ${hint}` : null]}));
    }
    if (!tiles.length) results.push(passed(area, mapName ? `no failed tiles (map: ${mapName}; elevation: ${elevationName || "none"})` : "no failed tiles"));
}

function hostName(url) {
    try { return new URL(url).host; } catch { return ""; }
}

function firstSentence(text) {
    const m = /^(.*?[.;])(\s|$)/.exec(String(text || ""));
    return m ? m[1].replace(/;$/, ".") : String(text || "");
}

// ---------------------------------------------------------------------------------------
// Security policy and browser features: test each thing that a feature needs, the way the
// feature does it. A policy that blocks one of them blocks the feature.

const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function loadImage(src) {
    return new Promise(resolve => {
        const img = new Image();
        const timer = setTimeout(() => resolve(false), 5000);
        img.onload = () => { clearTimeout(timer); resolve(true); };
        img.onerror = () => { clearTimeout(timer); resolve(false); };
        img.src = src;
    });
}

function pngBlob() {
    const bytes = Uint8Array.from(atob(PNG_1x1), c => c.charCodeAt(0));
    return new Blob([bytes], {type: "image/png"});
}

function startWorker(make, message = "ping") {
    return new Promise(resolve => {
        let worker;
        const finish = result => { clearTimeout(timer); try { worker?.terminate(); } catch { /* gone */ } resolve(result); };
        const timer = setTimeout(() => finish({ok: false, reason: "no answer in 5 seconds"}), 5000);
        try {
            worker = make();
            worker.onmessage = e => finish({ok: true, data: e.data});
            worker.onerror = e => { e.preventDefault?.(); finish({ok: false, reason: e.message || "the worker did not start"}); };
            worker.postMessage(message);
        } catch (e) {
            finish({ok: false, reason: e?.message || String(e)});
        }
    });
}

async function checkPolicyAndBrowser(results) {
    const policy = "Security policy", browser = "Browser";

    // Same-origin worker file, made the way Sitrec makes its workers.
    const own = await startWorker(() => new Worker(new URL("./DiagnosticWorker.js", import.meta.url)));
    if (own.ok) results.push(passed(policy, "workers"));
    else results.push(finding("WORKER", "error", policy, "Background workers do not start", {
        summary: "Terrain processing, video analysis, flocks and scripted camera moves need workers.",
        fix: "Allow 'self' in worker-src (or child-src) of the Content-Security-Policy, and serve the worker files.",
        detail: [`Reason: ${own.reason}`]}));

    if (own.ok && own.data?.evalWorks === false) results.push(finding("WORKER-EVAL", "warn", policy, "Scripted Camera Moves cannot run", {
        summary: "The policy sent with worker files forbids compiling code, which each camera script needs.",
        fix: "Add 'unsafe-eval' to script-src, or send the policy with HTML responses only.",
        detail: ["See docs/dev/SecurityHeaders.md, Content-Security-Policy."]}));
    else if (own.ok) results.push(passed(policy, "scripts in workers"));

    // blob: workers: video decoding and several analysis tools start workers this way.
    const blobURL = URL.createObjectURL(new Blob(["onmessage=()=>postMessage(1)"], {type: "text/javascript"}));
    const blobWorker = await startWorker(() => new Worker(blobURL));
    URL.revokeObjectURL(blobURL);
    if (blobWorker.ok) results.push(passed(policy, "blob: workers"));
    else results.push(finding("WORKER-BLOB", "error", policy, "Workers from blob: addresses are blocked", {
        summary: "Video decoding and several analysis tools start their workers this way, so videos will not load.",
        fix: "Add blob: to worker-src of the Content-Security-Policy.",
        detail: [`Reason: ${blobWorker.reason}`]}));

    // WebAssembly: OpenCV, the image decoders and the satellite catalog decoder.
    if (typeof WebAssembly !== "object") {
        results.push(finding("WASM", "error", browser, "This browser has no WebAssembly", {
            summary: "Video tracking (OpenCV), some image formats and satellite catalogs will not load.",
            fix: "Use a current version of Chrome, Edge, Firefox or Safari."}));
    } else {
        try {
            await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
            results.push(passed(policy, "WebAssembly"));
        } catch (e) {
            results.push(finding("WASM", "error", policy, "WebAssembly is blocked", {
                summary: "Video tracking (OpenCV), some image formats and satellite catalogs will not load.",
                fix: "Add 'wasm-unsafe-eval' to script-src of the Content-Security-Policy.",
                detail: [`Reason: ${e?.message || e}`]}));
        }
    }

    // Code compiled from a string in the page: OpenCV's start-up, and one image decoder.
    let pageEval = false;
    try { pageEval = new Function("return 1")() === 1; } catch { pageEval = false; }
    if (pageEval) results.push(passed(policy, "scripts compiled in the page"));
    else results.push(finding("PAGE-EVAL", "warn", policy, "Code compiled at run time is blocked", {
        summary: "Motion Analysis, and the Motion (Background) and Template Match tracking methods, will not start (OpenCV).",
        fix: "Add 'unsafe-eval' to script-src if these features are needed.",
        detail: ["See docs/dev/SecurityHeaders.md, Content-Security-Policy."]}));

    // blob: and data: images: map tiles are shown from blob: addresses.
    const blobImageURL = URL.createObjectURL(pngBlob());
    const blobImage = await loadImage(blobImageURL);
    let blobFetch = false;
    try { blobFetch = (await fetch(blobImageURL)).ok; } catch { blobFetch = false; }
    URL.revokeObjectURL(blobImageURL);
    if (blobImage) results.push(passed(policy, "blob: images"));
    else results.push(finding("IMG-BLOB", "error", policy, "Images from blob: addresses are blocked", {
        summary: "The map shows no imagery: tiles are shown from blob: addresses.",
        fix: "Add blob: to img-src of the Content-Security-Policy."}));
    if (blobFetch) results.push(passed(policy, "blob: reads"));
    else results.push(finding("FETCH-BLOB", "warn", policy, "Reading blob: addresses is blocked", {
        summary: "3D models with embedded textures will not load.",
        fix: "Add blob: to connect-src of the Content-Security-Policy."}));
    if (await loadImage(`data:image/png;base64,${PNG_1x1}`)) results.push(passed(policy, "data: images"));
    else results.push(finding("IMG-DATA", "warn", policy, "Images from data: addresses are blocked", {
        summary: "Some generated textures and icons will be missing.",
        fix: "Add data: to img-src of the Content-Security-Policy."}));

    // WebGL 2 of the main view, read from the context that the view already has.
    try {
        const gl = NodeMan?.get?.("mainView", false)?.renderer?.getContext?.();
        if (!gl) {
            results.push(finding("WEBGL", "info", browser, "No 3D view to check", {summary: "Load a sitch, then run this check again."}));
        } else if (gl.isContextLost?.()) {
            results.push(finding("WEBGL-LOST", "error", browser, "The 3D view lost its graphics context", {
                summary: "The GPU driver reset or ran out of memory. The views stay blank.",
                fix: "Reload the page. Close other tabs that use 3D graphics."}));
        } else {
            const {rendererName: name, vendorName: vendor, identity} = readRendererIdentity(gl);
            const lowered = softwareRendererDowngrade();
            if (isSoftwareRenderer(name, vendor)) results.push(finding("GPU-SOFTWARE", "warn", browser, "3D graphics run without a GPU", {
                summary: "The browser draws with a software renderer, so Sitrec is very slow."
                    + (lowered ? " This page uses the Software performance preset; saved settings do not change." : ""),
                fix: "Turn on hardware acceleration in the browser settings, or update the graphics driver.",
                detail: [`Renderer: ${name}`, `Vendor:   ${vendor}`,
                    lowered ? `Lowered:  ${lowered.changes.map(c => `${c.key} ${c.from} -> ${c.to}`).join(", ")}` : null]}));
            else {
                results.push(passed(browser, "WebGL 2"));
                // A name that is not a software renderer proves a GPU only when it is the real
                // name. A hidden name proves nothing, so it is a note, not a pass.
                if (identity === "unmasked") results.push(passed(browser, "hardware graphics"));
                else results.push(finding("GPU-HIDDEN", "info", browser, "GPU not identified: the browser hides its name", {
                    summary: "This check cannot tell whether 3D graphics run on a GPU or in software.",
                    fix: "If Sitrec is very slow, turn on hardware acceleration in the browser settings.",
                    detail: [`Renderer: ${name ?? "none"} (${identity})`, `Vendor:   ${vendor ?? "none"}`,
                        "Means:    Privacy settings or browser hardening can hide the GPU name (the WEBGL_debug_renderer_info extension)."]}));
            }
        }
    } catch { /* a 3D view that cannot be read is not a finding of its own */ }

    if (typeof VideoDecoder !== "function") results.push(finding("VIDEO-DECODER", "warn", browser, "This browser cannot decode video for Sitrec", {
        summary: window.isSecureContext ? "VideoDecoder (WebCodecs) is missing, so MP4 videos will not load." : "The page is not on HTTPS, so the browser hides VideoDecoder. MP4 videos will not load.",
        fix: window.isSecureContext ? "Use a current version of Chrome, Edge, Firefox or Safari." : "Serve Sitrec over HTTPS."}));
    else results.push(passed(browser, "video decoding"));

    if (!window.isSecureContext) results.push(finding("NOT-HTTPS", "warn", browser, "The page is not on HTTPS", {
        summary: "Browsers turn off features on plain HTTP: video decoding, copy to clipboard, some storage.",
        fix: "Serve Sitrec over HTTPS."}));

    results.push(await checkStorage());
}

async function checkStorage() {
    const area = "Browser";
    try {
        const ok = await new Promise(resolve => {
            const name = "sitrec-diagnostic-check";
            const request = indexedDB.open(name);
            const timer = setTimeout(() => resolve(false), 5000);
            request.onsuccess = () => { clearTimeout(timer); request.result.close(); indexedDB.deleteDatabase(name); resolve(true); };
            request.onerror = () => { clearTimeout(timer); resolve(false); };
            request.onblocked = () => { clearTimeout(timer); resolve(false); };
        });
        if (ok) return passed(area, "browser storage");
    } catch { /* falls through */ }
    return finding("STORAGE", "warn", area, "Browser storage is not available", {
        summary: "Settings, local saves and the recovery of a sitch after a reload will not work.",
        fix: "Allow site data for this site (cookies and site data), and do not use a private window."});
}

// ---------------------------------------------------------------------------------------

export async function runSystemDiagnostics({progress = () => {}} = {}) {
    const results = [];
    // Each run asks the server again, so Run Again shows a repair.
    serverDiag = null;
    // Policy blocks recorded since the page loaded, before the probes below add their own.
    const earlierBlocks = cspViolations();
    progress("Checking build files");
    await checkBuildFiles(results, progress);
    progress("Checking library and data files");
    await checkRuntimeFiles(results);
    progress("Checking the server");
    await checkServer(results);
    checkMapSources(results);
    progress("Checking the security policy and the browser");
    await withoutRecording(() => checkPolicyAndBrowser(results));
    results.push(...cspFindings(earlierBlocks).map(f => ({...f, title: `${f.title} (earlier)`})));
    if (!earlierBlocks.length) results.push(passed("Security policy", "no blocks recorded"));

    const header = {
        version: running?.version || "",
        buildId: running?.id || "",
        page: `${location.origin}${location.pathname}${isSecureBuild ? "  (secure build)" : isServerless ? "  (serverless build)" : ""}`,
        browser: navigator.userAgent,
        time: new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC",
    };
    return {findings: results, text: formatReport(header, results)};
}
