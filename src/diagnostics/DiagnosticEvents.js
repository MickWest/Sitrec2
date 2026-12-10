// What Help > Diagnose System Issues needs to know about failures that happened BEFORE it was
// opened: Content-Security-Policy violations, and code files (chunks) that did not load.
// installDiagnosticEvents() runs once at startup from the main bundle. It adds one event
// listener and keeps a few small records; it sends nothing anywhere.

import {cspBlockedSource} from "./DiagnosticReport";
import {tileFailureKind} from "../errorHints";

const MAX_SAMPLES = 50;
const csp = new Map();          // "directive|source" -> {directive, blocked, count, sample}
const chunkFailures = [];       // {chunkId, message, time}
const tileFailures = new Map(); // "kind|source|failure" -> {kind, sourceName, failure, message, url, count}

// A tile address without its query (which can hold a key) and with the numbers of its path
// replaced (which say where the user looked): https://host/tiles/#/#/#.png
export function cleanTileAddress(url) {
    try {
        const u = new URL(url, typeof location !== "undefined" ? location.href : undefined);
        // Every number goes: a tile's zoom, column and row give a place, in any naming scheme.
        return `${u.origin}${u.pathname.replace(/-?\d+(\.\d+)?/g, "#")}`;
    } catch {
        return "";
    }
}

// What a policy block names, for the report. An address keeps only its origin: its query can
// hold a key, the numbers of its path a position, and its path the name of a file that the user
// uploaded. A blob: or data: address has no meaning outside this page, so only its kind is kept.
// A keyword such as "eval" or "inline" stays as it is.
export function cleanBlockedAddress(text) {
    const value = String(text || "");
    if (/^(blob|data):/i.test(value)) return `${value.split(":")[0].toLowerCase()}: address`;
    if (/^[a-z][a-z-]*$/i.test(value)) return value;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
        try {
            return new URL(value).origin;
        } catch {
            return "(address)";
        }
    }
    return "(address)";
}

// A map ("map") or elevation ("elevation") tile that did not load.
export function recordTileFailure(kind, sourceName, url, error) {
    const message = String(error?.message || error || "");
    if (/^(Aborted|PlaceholderTile|KnownBadUrl)$/.test(message) || error?.name === "AbortError") return;
    const failure = tileFailureKind(message);
    const key = `${kind}|${sourceName}|${failure}`;
    const record = tileFailures.get(key);
    if (record) { record.count++; return; }
    if (tileFailures.size >= MAX_SAMPLES) return;
    // A loader can put the tile's address (with its key and position) in the message.
    const clean = message.replace(/\b(https?|blob):\/\/[^\s"')]+/g, m => cleanTileAddress(m.replace(/^blob:/, "")) || "(address)");
    tileFailures.set(key, {kind, sourceName: sourceName || "", failure, message: clean.slice(0, 200), url: cleanTileAddress(url), count: 1});
}

export function failedTiles() {
    return [...tileFailures.values()];
}

// The diagnostic's own probes break the policy on purpose; their blocks are not recorded.
let ignoring = 0;
export async function withoutRecording(work) {
    ignoring++;
    try {
        return await work();
    } finally {
        // The browser reports a block a moment after it happens.
        await new Promise(resolve => setTimeout(resolve, 300));
        ignoring--;
    }
}

export function installDiagnosticEvents() {
    if (typeof document === "undefined") return;
    document.addEventListener("securitypolicyviolation", e => {
        // A report-only policy blocks nothing, so it is not a cause of a failure.
        if (e.disposition === "report" || ignoring) return;
        const directive = e.effectiveDirective || e.violatedDirective || "unknown";
        const blocked = cspBlockedSource(e.blockedURI, location.origin);
        const key = `${directive}|${blocked}`;
        const record = csp.get(key);
        if (record) record.count++;
        else if (csp.size < MAX_SAMPLES) {
            csp.set(key, {directive, blocked, count: 1, sample: cleanBlockedAddress(e.blockedURI || e.sourceFile || "")});
        }
    });
}

export function recordChunkFailure(chunkId, error) {
    if (chunkFailures.length >= MAX_SAMPLES) return;
    chunkFailures.push({chunkId: String(chunkId), message: String(error?.message || error).slice(0, 300), time: new Date()});
}

export function cspViolations() {
    return [...csp.values()];
}

export function failedChunkLoads() {
    return chunkFailures.slice();
}
