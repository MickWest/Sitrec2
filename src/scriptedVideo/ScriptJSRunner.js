// ScriptJSRunner.js — the Scripted Video scheduling kernel.
//
// The script language IS JavaScript, but the script never runs during playback:
// it is executed once, instantly, against a record-only API to produce the
// {events, cameraBeats, totalDuration, errors, numLanes} model that playback,
// the timeline widget, the camera engine and the renderer consume. A virtual
// clock stands in for time:
//
//   zoom("A", 6)          records an event at the current clock, returns a handle
//   await handle          advances the clock to that event's end (never backward)
//   sleep(n)              advances the clock by n, records nothing (await optional)
//   await all(a, b, ...)  advances to the latest end of several handles
//   at(off, fn)           runs fn() with the clock temporarily off seconds ahead
//   atStart(h, off, fn)   the same, relative to handle h's START (sugar &N lines)
//   wait(n)               is a COMMAND (visible camera-hold bar); sleep is invisible
//
// So the presence or absence of `await` is the concurrency syntax: un-awaited
// commands run concurrently, awaited ones are sequential. DSL-flavored lines
// (`zoom OE-LNC 6`, `& text "cap" 4`, `# comment`) are rewritten into JS by
// ScriptSugar.js before compilation, which keeps old saved scripts working.
//
// Each recorded event carries its source call site ({line, col}, captured via
// ScriptJSCallSites.js) so the timeline and wheel-editing can map back to the
// text; a literal inside a loop maps to all the events it produced.
//
// Guards: an API-call cap and a wall-clock cap abort runaway loops that call
// the API. A while(true){} that never calls the API can't be stopped from
// inside — so this pass runs in a sandboxed Worker (ScriptRunnerWorker.js, via
// ScriptRunnerClient.js), where the main thread enforces a hard timeout by
// terminating the worker. runScriptJS itself stays pure and is also used
// directly in-process as the no-Worker/crash fallback and by unit tests.

import {COMMANDS, COMMAND_ALIASES, buildEvent} from "./ScriptCommands";
import {desugarScript} from "./ScriptSugar";
import {makeDurationResolver} from "./ScriptDurationSpans";
import {AsyncFunction, PRELUDE, makeCallSiteRecorder} from "./ScriptJSCallSites";

const MAX_CALLS = 5000;     // API calls per run (events can't exceed this)
const MAX_RUN_MS = 2000;    // wall-clock budget for the scheduling run

class CScriptAbort extends Error {}

// Assign each timed event to a horizontal "lane" so overlapping events stack on
// separate rows in the timeline display. Returns the lane count.
export function assignLanes(events) {
    // Keep the original command order for ties. The line used to navigate
    // to a helper invocation can be far away from its command.
    const timed = events.filter((e) => e.dur > 0).sort((a, b) =>
        a.start - b.start || (a.callSite?.line ?? a.line) - (b.callSite?.line ?? b.line));
    // Long map layers end at different times. Reusing their rows for
    // the next camera move or caption would make both jump between lanes.
    const layer = e => e.type === "trackPath" || e.type === "mapOverlay" || e.type === "person";
    const groups = timed.some(layer) ? [
        timed.filter(e => !layer(e) && e.type !== "text" && e.type !== "view"),
        timed.filter(e => e.type === "text"),
        timed.filter(e => e.type === "mapOverlay" || e.type === "person" || e.type === "view"),
        timed.filter(e => e.type === "trackPath"),
    ] : [timed];
    let count = 0;
    for (const group of groups) {
        const ends = [];
        for (const e of group) {
            const free = ends.findIndex(end => e.start >= end - 1e-6);
            const lane = free < 0 ? ends.length : free;
            e._lane = count + lane;
            ends[lane] = e.start + e.dur;
        }
        count += ends.length;
    }
    return Math.max(1, count);
}

// which friendly view name is active at time t (last "view" cut at or before t)
export function activeViewAt(events, defaultView, t) {
    let v = defaultView;
    for (const e of events) {
        if (e.type === "view" && e.start <= t + 1e-6) v = e.view;
    }
    return v;
}

// Run a script. Resolves in microtasks (no real timers are ever awaited) with
// {events, cameraBeats, totalDuration, errors, errorDetails, numLanes}.
// errors are display strings ("line N: msg"); errorDetails are machine-readable
// {line, col, message} for agents and future editor squiggles.
// opts.viewPresets = the app's CustomManager.viewPresets, so view("ThreeWide")
// can validate preset names at parse time (pure callers just omit it).
export async function runScriptJS(text, opts = {}) {
    const ctx = {viewPresets: opts.viewPresets || {}};
    // other script tabs, {name: text} — the include command inlines these.
    // The caller excludes the active tab, so a self-include reads as unknown.
    const tabs = opts.tabs || {};
    const includeStack = [];
    let includeLine = 0;
    const MAX_INCLUDE_DEPTH = 8;
    const {code, lineInfo} = desugarScript(text);
    const durationSpan = makeDurationResolver(code);
    const events = [], cameraBeats = [], errors = [], errorDetails = [];
    let clock = 0, maxEnd = 0, aborted = false, calls = 0;
    const rec = makeCallSiteRecorder();
    const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    const t0 = now();

    const pushError = (site, msg) => {
        errors.push(site ? `line ${site.line}: ${msg}` : msg);
        errorDetails.push({line: site?.line ?? null, col: site?.col ?? null, message: msg});
    };

    // desugar-time diagnostics (e.g. a DSL-shaped line with an unknown command)
    lineInfo.forEach((info, i) => { if (info?.error) pushError({line: i + 1, col: 1}, info.error); });

    const guard = () => {
        if (aborted) throw new CScriptAbort("script aborted");
        aborted = (++calls > MAX_CALLS) || (now() - t0 > MAX_RUN_MS);
        if (aborted) throw new CScriptAbort(calls > MAX_CALLS
            ? `script made over ${MAX_CALLS} calls — runaway loop?`
            : "script ran too long — infinite loop?");
    };

    // a thenable command handle: awaiting it jumps the clock to its end
    const makeHandle = (start, end) => ({
        isScriptHandle: true, start, end,
        then(resolve) { clock = Math.max(clock, end); resolve(undefined); },
    });

    const apiNames = [], apiFns = [];
    const define = (name, fn) => { apiNames.push(name); apiFns.push(fn); };

    // one record-only API function per registry command
    let lastTarget;   // "assume last target": zoom OE-LNC 5 → orbit 6 180 reuses OE-LNC
    for (const type of Object.keys(COMMANDS)) {
        const def = COMMANDS[type];
        // include: not a recorded event — compile the named tab's text and run
        // it against this same API, so its events land on this timeline and the
        // shared clock advances through it. Awaiting the returned promise (the
        // sugar spine does) makes inclusion sequential.
        if (def.runnerSpecial === "include") {
            define(type, async (tabName) => {
                guard();
                const {callSite, chain} = rec.capture();
                const fail = (msg) => { pushError(callSite, msg); };
                if (typeof tabName !== "string" || !tabName) return fail(`include("tab name") — needs a script tab name`);
                if (!(tabName in tabs)) return fail(`include: no script tab named "${tabName}"`);
                // a null entry marks a duplicated tab name (the caller poisons
                // collisions) — refuse rather than silently run either copy
                if (tabs[tabName] === null) return fail(`include: multiple tabs are named "${tabName}" — rename one`);
                if (includeStack.includes(tabName)) return fail(`include: circular include of "${tabName}"`);
                if (includeStack.length >= MAX_INCLUDE_DEPTH) return fail(`include: nesting deeper than ${MAX_INCLUDE_DEPTH} tabs`);
                const {code: childCode, lineInfo: childInfo} = desugarScript(String(tabs[tabName]));
                childInfo.forEach((info, i) => { if (info?.error) pushError(callSite, `[${tabName}] line ${i + 1}: ${info.error}`); });
                let childFn;
                try {
                    childFn = new AsyncFunction("__probe__", ...apiNames, "__sp", PRELUDE + "\n" + childCode);
                } catch (e) {
                    return fail(`[${tabName}] syntax error: ${e.message}`);
                }
                if (!includeStack.length) includeLine = chain.at(-1)?.line ?? 0;
                includeStack.push(tabName);
                try {
                    await childFn(rec.probe, ...apiFns, undefined);
                } catch (e) {
                    if (e instanceof CScriptAbort) throw e;   // guard caps abort the whole run
                    pushError(callSite, `[${tabName}] ` + ((e && e.message) || String(e)));
                } finally {
                    includeStack.pop();
                }
            });
            continue;
        }
        define(type, (...argv) => {
            guard();
            const {callSite, chain} = rec.capture();
            let failed = false;
            const error = (msg) => { failed = true; pushError(callSite, msg); return null; };
            // a number where the target belongs (or no args at all) means the
            // target was omitted — shift and substitute the most recent one
            const a0 = def.args[0];
            const omittedTarget = typeof argv[0] === "number" &&
                (a0?.assumeLast || (a0?.type === "string" && a0.default !== undefined));
            if (a0 && a0.assumeLast && (argv.length === 0 || typeof argv[0] === "number")) {
                argv = [lastTarget, ...argv];
            }
            const partial = buildEvent(type, def, argv, error, ctx);
            if (failed || !partial) return makeHandle(clock, clock);
            // Navigate to the call in the active script. A helper can produce
            // many blocks from one command. Keep its literal site for editing.
            const line = includeStack.length ? includeLine : (chain.at(-1)?.line ?? 0);
            const e = {type, start: clock, line, callSite, chain, ...partial};
            if (e.dur == null) e.dur = 0;
            if (e.dur < 0) { pushError(callSite, `negative duration ${e.dur}s`); return makeHandle(clock, clock); }
            if (includeStack.length) {
                // event from an included tab: its callSite line/col index into
                // the INCLUDED tab's text, not the master's — blank the spans so
                // the wheel editor can never rewrite the wrong master characters,
                // and tag the origin for display/debugging
                e.spans = {};
                e.offSpan = null;
                e.includedFrom = includeStack[includeStack.length - 1];
            } else {
                const info = callSite ? lineInfo[callSite.line - 1] : null;
                if (info) e.line = callSite.line; // token spans belong to the original command
                e.spans = info?.spans ?? {};
                if (!info && e.dur > 0) {
                    const index = def.args.findIndex(a => a.role === "dur");
                    const span = durationSpan(e, omittedTarget ? index - 1 : index);
                    if (span) e.spans.dur = span;
                }
                e.offSpan = info?.offSpan ?? null;
            }
            events.push(e);
            if (def.cameraBeat) cameraBeats.push(e);
            if (a0 && a0.assumeLast && e.target) lastTarget = e.target;
            maxEnd = Math.max(maxEnd, e.start + e.dur);
            return makeHandle(e.start, e.start + e.dur);
        });
    }
    // aliases (title→text, on→show, off→hide) share the canonical command's fn
    for (const [alias, target] of Object.entries(COMMAND_ALIASES)) {
        define(alias, apiFns[apiNames.indexOf(target)]);
    }

    define("sleep", (secs) => {
        guard();
        if (typeof secs !== "number" || !isFinite(secs)) pushError(rec.capture().callSite, "sleep(secs) needs a number");
        else clock += Math.max(0, secs);
    });
    // true while running inside an include — lets a scene tab pad itself for
    // correct standalone preview (the script stretches over the whole sitch)
    // without the padding leaking into the master timeline:
    //   if (!included()) sleep(90);   // Scene 2's world time starts at 90 s
    define("included", () => { guard(); return includeStack.length > 0; });
    define("all", (...hs) => {
        guard();
        const valid = hs.filter((h) => h && h.isScriptHandle);
        return makeHandle(
            valid.length ? Math.min(...valid.map((h) => h.start)) : clock,
            valid.length ? Math.max(...valid.map((h) => h.end)) : clock);
    });
    // run fn() with the clock temporarily moved; fn must be synchronous
    const runAt = (t, fn) => { const saved = clock; clock = t; try { return fn(); } finally { clock = saved; } };
    define("at", (off, fn) => { guard(); return runAt(clock + (Number(off) || 0), fn); });
    define("atStart", (h, off, fn) => { guard(); return runAt((h?.start ?? 0) + (Number(off) || 0), fn); });

    let fn;
    try {
        // __sp is the sugar spine variable (assignable parameter, initially undefined)
        fn = new AsyncFunction("__probe__", ...apiNames, "__sp", PRELUDE + "\n" + code);
    } catch (e) {
        const msg = "syntax error: " + e.message;
        return {events, cameraBeats, totalDuration: 0, errors: [msg],
            errorDetails: [{line: null, col: null, message: msg}], numLanes: 1};
    }
    try {
        await fn(rec.probe, ...apiFns, undefined);
    } catch (e) {
        if (e instanceof CScriptAbort) pushError(null, e.message);
        else pushError(rec.siteFromError(e), (e && e.message) || String(e));
    }

    // camera beats sorted by start (for latest-start-wins resolution)
    cameraBeats.sort((a, b) => a.start - b.start);
    return {events, cameraBeats, totalDuration: maxEnd, errors, errorDetails, numLanes: assignLanes(events)};
}
