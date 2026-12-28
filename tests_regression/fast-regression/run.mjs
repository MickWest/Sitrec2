#!/usr/bin/env node
/**
 * Fast Chrome visual regression runner.
 *
 * Goal: run a visual regression pass over every sitch carrying the
 * "Regression" label, MUCH faster than the Playwright test-runner suite, by:
 *
 *   - Using the *real* installed Google Chrome (channel: 'chrome') instead of
 *     Playwright's bundled Chromium. On macOS this means the Metal/ANGLE GPU
 *     path — fast AND deterministic, unlike the SwiftShader CPU rasterizer the
 *     CI suite falls back to (which is the source of its brightness/empty-render
 *     flakes).
 *   - A single *persistent* browser context with a warm on-disk cache. The
 *     first cold run downloads tiles/assets; every subsequent run serves them
 *     from disk, so a complex sitch loads in a couple of seconds — exactly the
 *     "lack of caching" speedup the existing suite never gets (fresh context
 *     per worker).
 *   - One browser, sequential (or lightly concurrent) navigations — no
 *     per-test worker spawn, no 4-way SwiftShader contention.
 *
 * Per sitch it does the actual regression check the user asked for: load,
 * wait for the scene to settle, jump to a fixed frame (locked via the
 * `frame=` URL param), screenshot a fixed-size region with the top menu bar
 * (which contains a live clock!) cropped off, and pixel-compare to a baseline.
 *
 * The set of sitches is enumerated dynamically from the server's label
 * metadata, so coverage grows automatically as sitches are tagged
 * "Regression" in the sitch browser — no hardcoded list to maintain. Labelled
 * sitches are gathered across all --user accounts (default 99999999 then 1).
 * When a sitch has saved versions under more than one account, the FIRST listed
 * user wins — so 99999999 (the curated regression user) is preferred and user 1
 * (the admin account) is only a fallback for sitches it solely owns.
 *
 * Usage:
 *   node tests_regression/fast-regression/run.mjs                # compare vs baselines
 *   node tests_regression/fast-regression/run.mjs --update       # (re)write baselines
 *   node tests_regression/fast-regression/run.mjs --list         # just list the Regression sitches
 *   node tests_regression/fast-regression/run.mjs --filter=wind  # only sitches whose name matches
 *   node tests_regression/fast-regression/run.mjs --user=99999999,1  # test users to enumerate under (first wins)
 *   node tests_regression/fast-regression/run.mjs --concurrency=3
 *   node tests_regression/fast-regression/run.mjs --headless     # new-headless Chrome (no window)
 *
 * Output: a machine-readable report at output/report.json (for agents/CI) plus
 * a human summary on stdout. On a diff, Good/Bad/Diff PNGs land in output/.
 */

// local.metabunk.org is a dev host; Node's fetch would reject its cert.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

import {chromium} from 'playwright';
import pixelmatch from 'pixelmatch';
import {PNG} from 'pngjs';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync, unlinkSync} from 'fs';
import {basename, dirname, join} from 'path';
import {fileURLToPath, pathToFileURL} from 'url';
import {createRequire} from 'module';
import {homedir, platform} from 'os';
import {createHash} from 'crypto';
import {execSync} from 'child_process';
import {openGuardedMacContext} from './macos-headless.cjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

// The harness tests whatever build the CURRENT WORKTREE deploys — there is no
// separate "/regress" deployment. The deploy folder (and thus the served URL
// path) is derived from the git branch by config/config-install.js:
//   main → 'sitrec',  any other branch → the branch name
// served at https://local.metabunk.org/<buildFolder>/. We reuse that same source
// of truth so `/regression` just works in main or any branch worktree without
// needing --base. (--base= and SITREC_REGRESS_BASE still override this.)
export function currentWorktreeBase() {
    let buildFolder;
    try {
        buildFolder = createRequire(import.meta.url)('../../config/config-install').buildFolder;
    } catch {
        // config-install.js is gitignored and may be absent (e.g. fresh clone);
        // derive the same buildFolder directly from the current branch.
        try {
            const branch = execSync('git rev-parse --abbrev-ref HEAD', {encoding: 'utf-8'}).trim();
            buildFolder = (branch === 'main' || branch === 'HEAD') ? 'sitrec' : branch;
        } catch {
            buildFolder = 'sitrec';
        }
    }
    return `https://local.metabunk.org/${buildFolder || 'sitrec'}/`;
}

// ---------------------------------------------------------------------------
// Config + CLI
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, def) => {
    const hit = args.find(a => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : def;
};

export const CONFIG = {
    base: (opt('base', process.env.SITREC_REGRESS_BASE || currentWorktreeBase())).replace(/\/?$/, '/'),
    // Test users to enumerate Regression-labelled sitches under. 99999999 is the
    // shared regression test user (its saved versions are the curated fixtures the
    // baselines are captured against); user 1 is the real admin account, used only
    // as a fallback for sitches that exist solely under it. Order matters: when a
    // sitch has versions under several users, the first listed wins, so 99999999
    // is preferred. Comma-separated, e.g. --user=99999999,1.
    testUserIDs: opt('user', '99999999,1').split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n)),
    label: opt('label', 'Regression'),
    frame: Number(opt('frame', '10')),
    viewport: {width: Number(opt('width', '1920')), height: Number(opt('height', '1080'))},
    cropTop: Number(opt('cropTop', '30')),     // menu bar (with live clock) height + margin
    // Default 3 lanes: ~2x faster (overlaps settle/tile-load across sitches) and
    // proven pixel-identical to serial on a real GPU — contention shifts timing,
    // not pixels. Drop to --concurrency=1 for the most deterministic ordering or
    // on a CPU rasterizer (CI/SwiftShader), where parallel WebGL contexts can
    // lose the GPU context under contention.
    concurrency: Math.max(1, Number(opt('concurrency', '3'))),
    localTerrain: flag('localTerrain'),
    // Headless by DEFAULT. New-headless Chrome uses the *same* ANGLE Metal GPU
    // backend as headed (verified: "ANGLE Metal Renderer" in both) at the same
    // speed, but renders no on-screen window — so repeated runs no longer steal
    // keyboard focus while you work. Pass --headed to watch the run in a real
    // window (e.g. for debugging a single sitch). NOTE: headed and headless ANGLE
    // differ by ~0.1-0.5% in rasterization, so baselines must be regenerated in
    // whichever mode you run in (baselines are local-only — see README).
    headless: !flag('headed'),
    update: flag('update'),
    compareOnly: flag('compare-only'),
    noRetry: flag('no-retry'),          // disable the fresh-context flake-recovery retry pass
    list: flag('list'),
    filter: opt('filter', null),
    sitches: opt('sitches', null),     // explicit comma-separated names (bypass label enumeration)
    perSitchTimeoutMs: Number(opt('timeout', '90000')),
    // pixelmatch sensitivity. threshold = per-pixel color tolerance (0..1).
    // maxDiffRatio = fraction of differing pixels we tolerate before failing.
    matchThreshold: Number(opt('matchThreshold', '0.05')),
    maxDiffRatio: Number(opt('maxDiffRatio', '0.001')),
};

// Per-sitch frame overrides. Most sitches are captured at CONFIG.frame (10), but
// a few only show their regression-relevant state at a specific frame. Keyed by
// the exact sitch name (as labelled in the sitch browser). A sitch absent from
// this map uses CONFIG.frame. Override via --frame-overrides="Name=62,Other=120".
//   - "Mosul Orb": 62 — the orb is mid-scene at frame 62 (the old Playwright
//     suite captured Mosul at 62 for exactly this reason); at frame 10 it isn't
//     yet in a representative position.
const FRAME_OVERRIDES = {
    'Mosul Orb': 62,
    ...Object.fromEntries(
        (opt('frame-overrides', '') || '')
            .split(',').map(s => s.trim()).filter(Boolean)
            .map(pair => {
                const i = pair.lastIndexOf('=');
                return [pair.slice(0, i).trim(), Number(pair.slice(i + 1))];
            })
            .filter(([name, f]) => name && Number.isFinite(f))
    ),
};

const frameFor = (sitch) => FRAME_OVERRIDES[sitch.name] ?? CONFIG.frame;

// Hoisted out of main() so the scenario runner can launch an identical persistent
// context (same channel/GPU/profile = same warm cache). Behavior-neutral: main()
// now calls this instead of an inline literal.
export function buildLaunchOpts(config = CONFIG) {
    return {
        channel: 'chrome',
        headless: config.headless,
        viewport: config.viewport,
        deviceScaleFactor: 1,
        ignoreHTTPSErrors: true,
        args: ['--hide-scrollbars', '--mute-audio'],
    };
}

export const baselineDir = join(__dirname, 'baseline');
export const outputDir = process.env.SITREC_REGRESS_OUTPUT_DIR || join(__dirname, 'output');
// The Chrome profile deliberately stays warm between runs (that is the whole
// speedup - see the header), so nothing ever prunes it. It reaches ~2.4 GB of
// HTTP/tile/IndexedDB cache across ~45k files. It therefore lives in the OS
// cache directory, NOT in the repo: inside the repo it is 45k changed files per
// run for Dropbox to sync, and it makes tests_regression/ look like 2.5 GB of
// test data in Finder. Being gitignored does not help - git is not the only
// thing that walks this directory. Deleting it is always safe; the next run
// recreates it and re-warms the cache.
const cacheRoot = platform() === 'darwin'
    ? join(homedir(), 'Library', 'Caches')
    : (process.env.XDG_CACHE_HOME || join(homedir(), '.cache'));

// ...but it MUST stay per-checkout. Every agent worktree runs its own suite, and
// two runs sharing one profile directory collide on Chromium's ProcessSingleton
// lock - the second launchPersistentContext fails outright. A shared profile
// would also serve one branch's cached bundle to another. So the path is keyed
// by the checkout root: its folder name for legibility, plus a hash of the full
// path so two checkouts with the same folder name never collide.
const checkoutRoot = join(__dirname, '..', '..');
const checkoutKey = basename(checkoutRoot) + '-' +
    createHash('sha1').update(checkoutRoot).digest('hex').slice(0, 8);

export const profileDir = join(cacheRoot, 'sitrec-fast-regression', checkoutKey, 'chrome-profile');
if (!CONFIG.compareOnly) mkdirSync(baselineDir, {recursive: true});
for (const d of [outputDir, profileDir]) mkdirSync(d, {recursive: true});

export const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// ---------------------------------------------------------------------------
// Enumeration: which sitches carry the label, and their latest version URL.
// Done from Node (no browser, no CORS) against the same endpoints the sitch
// browser uses.
// ---------------------------------------------------------------------------
// Retry transient fetch failures. Enumeration fires ~70 sequential requests at
// the dev server before the browser even launches; a single network blip (reset
// keep-alive, transient 5xx) used to silently drop a sitch from the whole run —
// and in --update mode that means a baseline silently goes un-refreshed. A
// genuinely-absent sitch returns an empty array (not a throw), so retrying only
// re-attempts real failures and never masks a real absence.
export async function fetchJson(url, {retries = 3, backoffMs = 300} = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const r = await fetch(url, {headers: {'Accept': 'application/json'}});
            if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
            return await r.json();
        } catch (e) {
            lastErr = e;
            if (attempt < retries) await new Promise(res => setTimeout(res, backoffMs * (attempt + 1)));
        }
    }
    throw lastErr;
}

export async function enumerateSitches({onlySlug} = {}) {
    const server = CONFIG.base + 'sitrecServer/';
    // Append a testUserID to a URL (the param the sitch browser / endpoints use).
    const tu = (u, uid) => u + (u.includes('?') ? '&' : '?') + 'testUserID=' + uid;

    let names;
    if (CONFIG.sitches) {
        // Explicit list of saved-sitch names (vetting candidates without needing
        // the label yet). Comma-separated; whitespace trimmed.
        names = CONFIG.sitches.split(',').map(s => s.trim()).filter(Boolean);
    } else {
        // The label map (metadata.php sitchLabels) is global — the same regardless
        // of testUserID — so it tells us a sitch IS labelled, but not which user
        // owns its saved versions. Take the UNION of labelled names across users
        // (a query per user, in case any user ever sees a different map), then
        // resolve the owning user per-sitch in the version fetch below.
        const nameSet = new Set();
        for (const uid of CONFIG.testUserIDs) {
            let meta;
            try {
                meta = await fetchJson(tu(server + 'metadata.php', uid));
            } catch (e) {
                if (CONFIG.compareOnly) throw e;
                console.warn(`  ! metadata fetch failed for user ${uid}: ${e.message}`);
                continue;
            }
            const sitchLabels = Array.isArray(meta.sitchLabels) ? {} : (meta.sitchLabels || {});
            for (const [n, labs] of Object.entries(sitchLabels)) {
                if (!Array.isArray(labs) || !labs.includes(CONFIG.label)) continue;
                // Skip sitches that were soft-deleted in the sitch browser — the
                // "Deleted" permanent label wins over Regression, matching how the
                // app itself hides them (CFileManager / CustomSupport / CSitchBrowser).
                if (labs.includes('Deleted')) continue;
                nameSet.add(n);
            }
        }
        names = [...nameSet].sort((a, b) => a.localeCompare(b));
    }

    if (CONFIG.filter) names = names.filter(n => n.toLowerCase().includes(CONFIG.filter.toLowerCase()));
    if (onlySlug) names = names.filter(n => slug(n) === onlySlug);

    const sitches = [];
    for (const name of names) {
        // A labelled sitch's versions live under exactly one user; we don't know
        // which from the (global) label map, so try every test user and use the
        // first that actually has saved versions.
        let versions, usedUid;
        for (const uid of CONFIG.testUserIDs) {
            const vurl = server + 'getsitches.php?get=versions&name=' + encodeURIComponent(name) +
                '&userid=' + uid;
            try {
                const v = await fetchJson(tu(vurl, uid));
                if (Array.isArray(v) && v.length > 0) { versions = v; usedUid = uid; break; }
            } catch (e) {
                // try the next user
            }
        }
        if (!versions) {
            const message = `no versions found for "${name}" (users tried: ${CONFIG.testUserIDs.join(', ')})`;
            if (CONFIG.compareOnly) throw new Error(message);
            console.warn('  ! ' + message);
            continue;
        }
        const latest = versions[versions.length - 1];
        sitches.push({name, slug: slug(name), version: latest.version, url: latest.url, ref: latest.ref, userid: usedUid});
    }
    return sitches;
}

export function buildLoadUrl(sitch) {
    // Let the tested installation resolve saved sitches when comparing. A
    // preview's port may not be allowed to read the storage URL directly.
    const saved = (CONFIG.compareOnly && sitch.ref) || sitch.url;
    const loadParam = sitch.builtin
        ? 'sitch=' + encodeURIComponent(sitch.sitch ?? sitch.name)
        : 'custom=' + encodeURIComponent(saved);
    const params = [
        loadParam,
        'regression=1',
        // A scenario may pin its own frame; otherwise fall back to the per-sitch override / default.
        'frame=' + (sitch.frame ?? frameFor(sitch)),
        'ignoreunload=1',
    ];
    if (CONFIG.localTerrain || sitch.localTerrain) params.push('regressionLocalTerrain=1');
    const query = sitch.query || sitch.queryParams || {};
    for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === false) continue;
        const values = Array.isArray(value) ? value : [value];
        for (const v of values) params.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
    }
    if (Array.isArray(sitch.extraParams)) params.push(...sitch.extraParams);
    return CONFIG.base + '?' + params.join('&');
}

// ---------------------------------------------------------------------------
// Scene-settle detection (ported from tests_regression/regression.test.js).
// Reads sitrec's load/parse/tile/elevation bookkeeping plus a hash of the set
// of visible tiles, and waits for it to go quiet AND stable. This is the
// battle-tested heuristic the existing suite uses, tuned here for speed.
// ---------------------------------------------------------------------------
export function settleStateFn() {
    const globals = window.Globals;
    const nodeMan = window.NodeMan;
    const loadingDiv = document.getElementById('loadingIndicator');
    const terrainUI = (nodeMan?.exists && nodeMan.exists('terrainUI')) ? nodeMan.get('terrainUI') : null;

    const state = {
        ready: !!globals && !!nodeMan && !!nodeMan.list,
        pendingActions: 0, deserializing: false, parsing: 0, loadingVisible: false, loadingTerrain: false,
        texturePendingLoads: 0, textureLoading: 0, textureRecalc: 0, texturePendingAncestor: 0,
        textureNeedsHighRes: 0,
        elevationLoading: 0, elevationRecalc: 0, elevationPendingAncestor: 0,
        pending3DTiles: 0, activeVisibleTextureTiles: 0, visibleTileHash: 0,
        videoPending: false,
        mapType: terrainUI?.mapType || '', elevationType: terrainUI?.elevationType || '',
        sitName: window.Sit?.name || '', frame: (typeof window.par !== 'undefined') ? window.par.frame : null,
    };
    if (!state.ready) return state;

    // When a local tile is missing, the UI removes Local and rebuilds a
    // perfectly stable Flat scene. It cannot stand in for the requested terrain.
    if (state.elevationType === 'Flat' && !terrainUI.elevationSources?.Local &&
        (window.Sit?.TerrainModel?.elevationType ?? terrainUI.props?.elevationType) === 'Local') {
        state.terrainError = 'Local elevation fell back to Flat. Check the sitrec-terrain/elevation mirror on this preview.';
    }

    state.pendingActions = globals.pendingActions ?? 0;
    state.deserializing = !!globals.deserializing;
    state.parsing = globals.parsing ?? 0;
    // CNodeTerrain sets Globals.loadingTerrain true from map creation until its
    // loadedCallback fires. Under heavy concurrent load this is the window the gate
    // otherwise misses: setup is done (deserializing/parsing false) and the terrain's
    // tiles aren't visible yet (so the tile counts below read 0 = "not pending"), and
    // the gate would settle on the minWait floor and screenshot an EARTHLESS scene
    // (satellite-mode-test 40% flake). Treating terrain-loading as pending closes it.
    state.loadingTerrain = !!globals.loadingTerrain;
    state.loadingVisible = !!loadingDiv && loadingDiv.style.display !== 'none' &&
        (loadingDiv.textContent || '').includes('Loading');
    if (typeof window.areVideoFramesPendingForFixedFrame === 'function') {
        try { state.videoPending = !!window.areVideoFramesPendingForFixedFrame(); } catch { /* ignore */ }
    }

    const hashString = (input) => {
        let hash = 2166136261;
        for (let i = 0; i < input.length; i++) {
            hash ^= input.charCodeAt(i);
            hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
        }
        return hash >>> 0;
    };

    for (const entry of Object.values(nodeMan.list)) {
        const node = entry?.data;
        if (!node) continue;

        if (node.elevationMap && node.elevationMap.forEachTile) {
            node.elevationMap.forEachTile((tile) => {
                if ((tile.tileLayers ?? 0) === 0) return;
                if (tile.isLoadingElevation) state.elevationLoading++;
                if (tile.isRecalculatingCurve) state.elevationRecalc++;
                if (tile.pendingAncestorLoad) state.elevationPendingAncestor++;
            });
        }

        if (node.maps) {
            for (const mapID in node.maps) {
                const map = node.maps[mapID]?.map;
                if (!map || !map.forEachTile) continue;
                if (map.pendingTileLoads && typeof map.pendingTileLoads.size === 'number') {
                    state.texturePendingLoads += map.pendingTileLoads.size;
                }
                map.forEachTile((tile) => {
                    const active = (tile.tileLayers ?? 0) !== 0;
                    const visible = !!tile.mesh?.visible;
                    if (!active || !visible) return;
                    state.activeVisibleTextureTiles++;
                    if (tile.isLoading) state.textureLoading++;
                    if (tile.isRecalculatingCurve) state.textureRecalc++;
                    if (tile.pendingAncestorLoad) state.texturePendingAncestor++;
                    // A visible tile still showing resampled parent (low-res) data that
                    // is awaiting its high-res upgrade. waitForSettle waits for this count
                    // to reach 0 (or plateau) before capturing, which closes the LOD race
                    // that let the gate accept a low-res foreground in some runs and
                    // high-res in others (the cheytest lookView bistable ~19.6% flip). NOT
                    // a hard pending flag: some tiles stay set permanently when the server
                    // has no higher-res tile (WPAFB 0375), so the gate keys off PROGRESS
                    // (count changing) rather than the raw value — see waitForSettle.
                    if (tile.needsHighResLoad) state.textureNeedsHighRes++;
                    const sig = `${mapID}:${tile.z}/${tile.x}/${tile.y}:${tile.usingParentData ? 1 : 0}:${tile.needsHighResLoad ? 1 : 0}`;
                    state.visibleTileHash = (state.visibleTileHash ^ hashString(sig)) >>> 0;
                });
            }
        }

        if (typeof node.getPendingLoadState === 'function') {
            const pending = node.getPendingLoadState();
            if (pending?.hasPending) state.pending3DTiles++;
        }
    }
    return state;
}

export function isPending(s) {
    if (!s.ready) return true;
    return s.pendingActions > 0 || s.deserializing || s.parsing > 0 || s.loadingVisible || s.loadingTerrain ||
        s.texturePendingLoads > 0 || s.textureLoading > 0 || s.textureRecalc > 0 ||
        s.texturePendingAncestor > 0 || s.elevationLoading > 0 || s.elevationRecalc > 0 ||
        s.elevationPendingAncestor > 0 || s.pending3DTiles > 0 || s.videoPending;
}

// minWaitMs is an UNCONDITIONAL floor: we never trust a "quiet" reading before
// this much wall-clock has elapsed, regardless of whether we have already seen
// load activity. This matters because a sitch's heavy async work often starts
// LATE — especially on a cold cache, the sitch definition can still be parsing
// (so Globals.fixedFrame isn't set yet → par.frame is still 0) and the satellite
// image / late-instantiated view tiles haven't registered their loads. Startup
// parsing trips isPending almost immediately, so an "observedBusy lets us skip
// the floor" fast-path (what this code used to do) would return during the brief
// quiet gap BEFORE that late work begins — capturing a half-loaded, frame-0
// scene on cold but a fully-settled scene on warm (the cold/warm baseline
// divergence). Applying the floor unconditionally gives late loads time to
// register; once they do, isPending re-arms the wait until they finish.
//
// wantFrame, when given, is also required to be the actually-rendered frame
// before we accept a settle — see the frameReady check below.
//
// hiResStallChecks: how many consecutive polls the high-res-upgrade count may sit
// UNCHANGED before we stop waiting for it. Visible tiles showing low-res parent
// data normally upgrade within a second or two (the count ticks down as each fires
// and loads); waiting for that closes the cheytest LOD race. But some sitches have
// tiles the server has no higher-res for (WPAFB 0375), whose flag never clears — so
// once the count has plateaued (made no progress) for this many polls (~3s) we treat
// the remaining tiles as permanently stuck and proceed, rather than hanging to the
// maxWait timeout. Their stuck state is identical run-to-run, so capture stays
// deterministic.
export async function waitForSettle(page, {maxWaitMs = 60000, stableChecks = 20, minWaitMs = 3000, postSettleMs = 1000, wantFrame = null, hiResStallChecks = 75} = {}) {
    const start = Date.now();
    let stable = 0, lastSig = '', hiResStall = 0, lastHiRes = -1, settledAt = null;
    while (Date.now() - start < maxWaitMs) {
        const s = await page.evaluate(settleStateFn);
        const sig = `${s.activeVisibleTextureTiles}:${s.visibleTileHash}`;
        // High-res-upgrade gate: hold the settle open while visible tiles are still
        // upgrading from parent (low-res) data to their own high-res texture. Key off
        // PROGRESS, not the raw count: reset the stall counter whenever the count
        // changes (an upgrade fired), and consider the upgrades "done" once the count
        // hits 0 OR has stalled (no change) for hiResStallChecks polls (stuck tiles).
        if (s.textureNeedsHighRes === lastHiRes) hiResStall++; else { hiResStall = 0; lastHiRes = s.textureNeedsHighRes; }
        const hiResReady = s.textureNeedsHighRes === 0 || hiResStall >= hiResStallChecks;
        // The requested fixed frame must actually be the rendered frame. On a cold
        // cache Globals.fixedFrame (set from the frame= URL param while the sitch
        // definition parses) can land AFTER an early quiet gap, leaving par.frame at
        // 0; treat "not yet on the target frame" as not-settled so we never snapshot
        // the wrong frame.
        const frameReady = (wantFrame == null) || (s.frame === wantFrame);
        if (isPending(s) || !frameReady || !hiResReady) {
            stable = 0; lastSig = ''; settledAt = null;
        } else {
            if (sig === lastSig) stable++; else { stable = 1; lastSig = sig; settledAt = null; }
            const elapsed = Date.now() - start;
            if (elapsed >= minWaitMs && stable >= stableChecks) {
                // Let late per-render updates finish after loading becomes quiet.
                // Keep checking readiness during this grace period: a new load or
                // visible-tile change starts the wait again. An idle sleep alone
                // cannot advance a scene that renders only on demand.
                settledAt ??= Date.now();
                if (Date.now() - settledAt >= postSettleMs) return {timedOut: false, state: s};
                await renderOneFrame(page);
            }
        }
        await page.waitForTimeout(40);
    }
    return {timedOut: true, state: await page.evaluate(settleStateFn)};
}

// Force one render frame to actually complete (flag + double rAF), then flush
// every WebGL context so the GPU has truly caught up before we screenshot.
// Without the flush, drivers that batch command submission can leave sub-pixel
// rasterization in flight, producing spurious 1-3px diffs.
export async function renderOneFrame(page) {
    await page.evaluate(() => new Promise((resolve) => {
        if (typeof window.setRenderOne === 'function') {
            window.setRenderOne(true);
        } else if (window.par && typeof window.__sitrecWakeRenderLoop === 'function') {
            // Production exposes the loop wake hook, not the module-local
            // setRenderOne function. Request the frame and wake the sleeping loop.
            window.par.renderOne = true;
            window.__sitrecWakeRenderLoop();
        } else {
            throw new Error('Regression capture cannot request a render frame');
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
            try {
                const vm = window.ViewMan;
                if (vm && vm.list) {
                    for (const e of Object.values(vm.list)) {
                        const r = e?.data?.renderer;
                        if (r && typeof r.getContext === 'function') {
                            try { const gl = r.getContext(); if (gl && gl.flush) gl.flush(); } catch { /* ignore */ }
                        }
                    }
                }
            } catch { /* ignore */ }
            resolve();
        }));
    }));
}

// ~95% one-color => blank/failed render.
export function isBlank(pngBuffer) {
    try {
        const png = PNG.sync.read(pngBuffer);
        const {data, width, height} = png;
        const n = width * height;
        const step = Math.max(1, Math.floor(n / 5000));
        const counts = {};
        let samples = 0;
        for (let i = 0; i < n; i += step) {
            const o = i * 4;
            const key = ((data[o] & 0xF8) << 16) | ((data[o + 1] & 0xF8) << 8) | (data[o + 2] & 0xF8);
            counts[key] = (counts[key] || 0) + 1;
            samples++;
        }
        return Math.max(...Object.values(counts)) / samples > 0.95;
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------------------
// Per-sitch processing
// ---------------------------------------------------------------------------
// Read the last Main draw on the failing page. Do not recompute bounds or
// render another frame: either could remove the very condition being measured.
export function satelliteDrawState() {
    const points = window.NodeMan?.list?.SatelliteLightCloud?.data?.mainViewPoints;
    const renderer = window.ViewMan?.list?.mainView?.data?.renderer;
    if (!points || !renderer?.renderLists || !window.GlobalScene) return null;
    const entries = renderer.renderLists.get(window.GlobalScene, 0).transparent;
    const index = entries.findIndex(item => item.object === points);
    if (index < 0) return null;
    const isLine = item => item.material?.isSceneLineMaterial;
    return {index, depth: entries[index].z, lines: entries.filter(isLine).length,
        linesBefore: entries.slice(0, index).filter(isLine).length,
        center: points.geometry.boundingSphere?.center.toArray() ?? null};
}

// Keep a unique local copy before any solo retry can replace or unlink the PNGs.
export function preserveFailure(result, renderer, version, directory = outputDir) {
    const folder = mkdtempSync(join(directory, 'failure-'));
    const files = {};
    for (const [key, file] of Object.entries({baseline: result.baselinePath,
            actual: result.actualPath, diff: result.diffPath})) {
        if (!file) continue;
        const bytes = readFileSync(file);
        writeFileSync(join(folder, key + '.png'), bytes, {flag: 'wx', mode: 0o600});
        files[key] = createHash('sha256').update(bytes).digest('hex');
    }
    const {slug, diffPixels, renderedFrame, drawState, loadMs, settleMs} = result;
    const info = {slug, version, diffPixels, regions:result.regions, renderedFrame, renderer, drawState, files, loadMs, settleMs};
    writeFileSync(join(folder, 'capture.json'), JSON.stringify(info, null, 2), {flag: 'wx', mode: 0o600});
    return basename(folder);
}

// Use the same full-frame comparison for the gate and its diagnostics. Dividing
// the inputs before comparison would change anti-alias detection at tile edges.
export function comparePixels(baseline, actual) {
    const {width, height} = actual;
    if (baseline.width !== width || baseline.height !== height) throw Error('Capture dimensions differ');
    const diff = new PNG({width, height});
    const diffPixels = pixelmatch(baseline.data, actual.data, diff.data, width, height,
        {threshold: CONFIG.matchThreshold, diffColor: [255, 0, 0]});
    // Pixelmatch paints counted pixels red, excluded edges yellow and unchanged
    // pixels gray. Store only nonempty cells in cropped screenshot coordinates.
    const regions = {top:0, middle:0, bottom:0, cells:{}};
    if (diffPixels) {
        const data = diff.data;
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] !== 255 || data[i+1] || data[i+2]) continue;
            const x = (i / 4) % width, y = Math.floor(i / 4 / width);
            const key = (x - x % 100) + ',' + (y - y % 50);
            regions.cells[key] = (regions.cells[key] ?? 0) + 1;
            if (y >= height - 50) regions.bottom++;
            else if (y < 100) regions.top++;
            else regions.middle++;
        }
        if (regions.top + regions.middle + regions.bottom !== diffPixels) throw Error('Unexpected diff palette');
    }
    return {diff, diffPixels, regions};
}

export function comparisonSummary({status, renderedFrame, diffPixels, regions, baselineSha256, version}) {
    return {status, renderedFrame, diffPixels, regions, baselineSha256, version};
}

export async function processSitch(context, sitch, onCompared) {
    const result = {
        name: sitch.name, slug: sitch.slug, version: sitch.version, status: 'error',
        loadMs: 0, settleMs: 0, settleTimedOut: false, diffPixels: 0, diffRatio: 0,
        dims: null, renderedFrame: null, consoleErrors: [], note: '', cause: '',
        baselinePath: join(baselineDir, sitch.slug + '.png'),
        actualPath: null, diffPath: null,
    };
    const t0 = Date.now();
    const page = await context.newPage();
    const consoleErrors = [];
    let assertSeen = null;

    page.on('console', (msg) => {
        const text = msg.text();
        if (text.includes('ASSERT:')) { assertSeen = text; consoleErrors.push(text); return; }
        if (msg.type() === 'error') {
            const u = msg.location()?.url || '';
            if (text.includes('Failed to load resource') && (u.endsWith('/favicon.ico'))) return;
            consoleErrors.push(text);
        }
    });
    page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + err.message));

    try {
        const url = buildLoadUrl(sitch);
        await page.goto(url, {waitUntil: 'load', timeout: 30000});

        const wantFrame = frameFor(sitch);
        const settleStart = Date.now();
        const settle = await waitForSettle(page, {maxWaitMs: CONFIG.perSitchTimeoutMs, wantFrame});
        result.settleMs = Date.now() - settleStart;
        result.settleTimedOut = settle.timedOut;
        result.note = `map=${settle.state.mapType || '?'} elev=${settle.state.elevationType || '?'} frame=${settle.state.frame}`;
        result.activeVisibleTextureTiles = settle.state.activeVisibleTextureTiles;
        result.visibleTileHash = settle.state.visibleTileHash;

        if (assertSeen) {
            result.status = 'fail';
            result.note = 'ASSERT: ' + assertSeen.slice(0, 200);
            result.cause = 'assertion failure during load';
            result.consoleErrors = consoleErrors.slice(0, 20);
            return result;
        }

        if (settle.state.terrainError) {
            result.cause = settle.state.terrainError;
            result.consoleErrors = consoleErrors.slice(0, 20);
            return result;
        }

        await renderOneFrame(page);

        // Confirm the frame lock actually took (regression mode renders on
        // demand, so par.frame only snaps to fixedFrame once a frame renders).
        const renderedFrame = await page.evaluate(() => (typeof window.par !== 'undefined') ? window.par.frame : null);
        result.renderedFrame = renderedFrame;
        if (renderedFrame !== wantFrame) {
            result.note += ` frameMismatch(want ${wantFrame},got ${renderedFrame})`;
            // The settle gate requires the target frame, so a mismatch here means the
            // load timed out before ever reaching it. Capturing now would write/compare
            // a wrong-frame image (the old cold-cache frame-0 baseline bug) — fail hard
            // instead, and never overwrite a baseline from such a capture.
            result.status = 'error';
            result.cause = `never reached frame ${wantFrame} (stuck at ${renderedFrame}) before ${CONFIG.perSitchTimeoutMs}ms timeout`;
            result.consoleErrors = consoleErrors.slice(0, 20);
            return result;
        }

        const clip = {x: 0, y: CONFIG.cropTop, width: CONFIG.viewport.width, height: CONFIG.viewport.height - CONFIG.cropTop};
        let buf = await page.screenshot({clip, timeout: 30000});
        if (isBlank(buf)) {
            await renderOneFrame(page);
            await page.waitForTimeout(300);
            await renderOneFrame(page);
            buf = await page.screenshot({clip, timeout: 30000});
            if (isBlank(buf)) {
                result.status = 'error';
                result.note = 'blank render';
                result.cause = 'blank/empty render (no scene)';
                result.consoleErrors = consoleErrors.slice(0, 20);
                return result;
            }
        }

        // Pixel-stability gate. The logical settle above reads bookkeeping, and
        // two real capture races slipped through it into baselines:
        //   - the hi-res-upgrade stall valve (meant for tiles the server has no
        //     higher-res for) also opens when cross-lane load STARVES the upgrade
        //     queue for ~3s, capturing low-res ocean imagery that every later run
        //     renders sharp (the annotations-test / rocket-launch bad baselines);
        //   - progressive visuals no counter tracks — the wind field's streamline
        //     build and its regression-mode dash-phase pinning both happen in
        //     per-render updates that "under load may not run before the
        //     screenshot" (CNodeDisplayWindField's own words).
        // The arbiter that catches every such class is the pixels themselves:
        // force a render, recapture, and require consecutive byte-identical
        // captures before the capture counts. Each probe forces a render (the
        // app renders on demand — unforced screenshots would trivially match),
        // which is also exactly what gives late per-render work (dash pinning,
        // streamline build, texture upload) its chance to land. Permanently
        // stuck tiles render identically every frame, so they still pass.
        const PIXEL_STABLE_MATCHES = 2;      // consecutive identical recaptures required
        const PIXEL_PROBE_INTERVAL_MS = 250;
        const PIXEL_STABILITY_BUDGET_MS = 15000;
        let pixelMatches = 0, pixelProbes = 0;
        const pixelStart = Date.now();
        while (pixelMatches < PIXEL_STABLE_MATCHES && Date.now() - pixelStart < PIXEL_STABILITY_BUDGET_MS) {
            await page.waitForTimeout(PIXEL_PROBE_INTERVAL_MS);
            await renderOneFrame(page);
            const probe = await page.screenshot({clip, timeout: 30000});
            pixelProbes++;
            if (probe.equals(buf)) {
                pixelMatches++;
            } else {
                pixelMatches = 0;
                buf = probe;
            }
        }
        const pixelStable = pixelMatches >= PIXEL_STABLE_MATCHES;
        if (!pixelStable) {
            result.note += ` pixelUnstable(${pixelProbes} probes)`;
            // A still-changing scene must never become a baseline — that is the
            // exact mechanism that produced the bad captures (same philosophy as
            // the frame-mismatch hard fail above). A compare against an existing
            // baseline may proceed: it will fail loudly with diff artifacts.
            if (CONFIG.update || !existsSync(join(baselineDir, sitch.slug + '.png'))) {
                result.status = 'error';
                result.cause = `pixels still changing after ${PIXEL_STABILITY_BUDGET_MS}ms — refusing to write a baseline from an unsettled scene`;
                result.consoleErrors = consoleErrors.slice(0, 20);
                return result;
            }
        }

        const actual = PNG.sync.read(buf);
        result.dims = `${actual.width}x${actual.height}`;
        const baselinePath = join(baselineDir, sitch.slug + '.png');

        const hadBaseline = existsSync(baselinePath);
        if (CONFIG.compareOnly && !hadBaseline) {
            result.cause = 'baseline missing during comparison';
            return result;
        }
        if (!CONFIG.compareOnly && (CONFIG.update || !hadBaseline)) {
            writeFileSync(baselinePath, buf);
            result.status = hadBaseline ? 'updated' : 'baseline';
            // Clean any stale diff artifacts for this sitch.
            for (const suf of ['_Bad', '_Diff']) {
                const p = join(outputDir, sitch.slug + suf + '.png');
                if (existsSync(p)) unlinkSync(p);
            }
            return result;
        }

        const baselineBytes = readFileSync(baselinePath);
        result.baselineSha256 = createHash('sha256').update(baselineBytes).digest('hex');
        const baseline = PNG.sync.read(baselineBytes);
        if (baseline.width !== actual.width || baseline.height !== actual.height) {
            result.status = 'fail';
            result.note = `size mismatch baseline ${baseline.width}x${baseline.height} vs ${actual.width}x${actual.height}`;
            result.cause = `dimension mismatch ${baseline.width}x${baseline.height} -> ${actual.width}x${actual.height}`;
            result.actualPath = join(outputDir, sitch.slug + '_Bad.png');
            writeFileSync(result.actualPath, buf);
            return result;
        }

        const {diff, diffPixels, regions} = comparePixels(baseline, actual);
        result.regions = regions;
        if (onCompared) await onCompared(buf, page);
        const total = actual.width * actual.height;
        result.diffPixels = diffPixels;
        result.diffRatio = diffPixels / total;

        if (result.diffRatio > CONFIG.maxDiffRatio) {
            result.status = 'fail';
            result.cause = `${result.diffPixels}px differ (${(result.diffRatio * 100).toFixed(3)}% > ${(CONFIG.maxDiffRatio * 100).toFixed(3)}% tolerance)`;
            result.actualPath = join(outputDir, sitch.slug + '_Bad.png');
            result.diffPath = join(outputDir, sitch.slug + '_Diff.png');
            writeFileSync(result.actualPath, buf);
            writeFileSync(result.diffPath, PNG.sync.write(diff));
            result.drawState = await page.evaluate(satelliteDrawState).catch(() => null);
        } else {
            result.status = 'pass';
            for (const suf of ['_Bad', '_Diff']) {
                const p = join(outputDir, sitch.slug + suf + '.png');
                if (existsSync(p)) unlinkSync(p);
            }
        }
        result.consoleErrors = consoleErrors.slice(0, 20);
        return result;
    } catch (e) {
        result.status = 'error';
        result.note = (result.note ? result.note + ' | ' : '') + e.message;
        result.consoleErrors = consoleErrors.slice(0, 20);
        return result;
    } finally {
        result.loadMs = Date.now() - t0;
        if (!result.cause) {
            result.cause = {
                pass: 'matches baseline within tolerance',
                baseline: 'baseline created',
                updated: 'baseline updated',
            }[result.status] || result.note || result.status;
        }
        await page.close().catch(() => {});
    }
}

// Simple concurrency pool.
export async function runPool(items, n, worker) {
    const results = new Array(items.length);
    let next = 0;
    async function loop() {
        while (true) {
            const i = next++;
            if (i >= items.length) return;
            results[i] = await worker(items[i], i);
        }
    }
    await Promise.all(Array.from({length: Math.min(n, items.length)}, loop));
    return results;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
export async function main() {
    if (CONFIG.compareOnly && CONFIG.update) {
        console.error('--compare-only cannot be combined with --update.');
        return 2;
    }
    const guardPath = join(__dirname, '../../private/probes/SafeHeadlessBrowser.cjs');
    const localGuard = platform() === 'darwin' && CONFIG.headless && existsSync(guardPath)
        ? createRequire(import.meta.url)(guardPath) : null;
    if (flag('preflight')) {
        if (!localGuard) throw new Error('No local headless preflight is configured for this checkout.');
        const host = localGuard.inspectHeadlessHost();
        console.log(JSON.stringify(host, null, 2));
        return host.state === 'available' ? 0 : 2;
    }
    if (localGuard && !CONFIG.list) localGuard.assertHeadlessHost();
    const runStart = Date.now();
    console.log(`Enumerating "${CONFIG.label}" sitches from ${CONFIG.base} ...`);
    const sitches = await enumerateSitches();
    console.log(`Found ${sitches.length} "${CONFIG.label}" sitch(es):`);
    for (const s of sitches) console.log(`  - ${s.name}  [${s.version}]`);

    if (CONFIG.compareOnly) {
        const missing = sitches.filter(s => !existsSync(join(baselineDir, s.slug + '.png')));
        console.log(`Baselines: ${sitches.length - missing.length}/${sitches.length} in ${baselineDir} (compare only)`);
        if (!sitches.length || missing.length) {
            console.error(sitches.length ? 'Missing baselines: ' + missing.map(s => s.slug).join(', ') : 'No sitches to compare.');
            return 2;
        }
    }
    if (CONFIG.list) {
        writeFileSync(join(outputDir, 'sitches.json'), JSON.stringify(sitches, null, 2));
        return 0;
    }
    if (sitches.length === 0) {
        console.error('No sitches to test.');
        return 1;
    }

    const launchOpts = buildLaunchOpts(CONFIG);
    const openContext = () => localGuard
        ? openGuardedMacContext(localGuard, {chromium}, launchOpts)
        : chromium.launchPersistentContext(profileDir, launchOpts);
    const logResult = (r) => {
        const tag = {pass: '✓ PASS', baseline: '＋ BASE', updated: '↻ UPDT', fail: '✗ FAIL', error: '‼ ERR '}[r.status] || r.status;
        const extra = r.status === 'pass' || r.status === 'fail'
            ? ` diff=${r.diffPixels}px (${(r.diffRatio * 100).toFixed(3)}%)` : '';
        const bands = r.regions && r.diffPixels ? ` top/middle/bottom=${r.regions.top}/${r.regions.middle}/${r.regions.bottom}` : '';
        console.log(`${tag}  ${r.name.padEnd(34)} ${(r.loadMs / 1000).toFixed(1)}s  settle=${(r.settleMs / 1000).toFixed(1)}s${r.settleTimedOut ? '*' : ''}${extra}${bands}${r.note ? '  [' + r.note + ']' : ''}`);
    };

    const context = await openContext();

    let results;
    try {
        console.log(`\nRunning (concurrency=${CONFIG.concurrency}, ${CONFIG.headless ? 'headless' : 'headed'} Chrome)...\n`);
        results = await runPool(sitches, CONFIG.concurrency, async (sitch) => {
            const r = await processSitch(context, sitch);
            if (r.status === 'fail' && r.actualPath) {
                r.firstFailure = preserveFailure(r, context.renderer, sitch.version);
                console.log('First failure saved:', r.slug, join(outputDir, r.firstFailure));
            }
            logResult(r);
            return r;
        });
    } finally {
        await context.close().catch(() => {});
    }

    // ---- Flake recovery: re-run failures solo in a FRESH context ------------
    // Visual-regression failures here are dominated by ENVIRONMENT flakes, not real
    // regressions: (a) settle/tile-load contention under concurrency, and (b)
    // cumulative IN-PROCESS browser state after many heavy sitches (GPU/memory
    // pressure that can, e.g., leak a motion overlay onto a later sitch). Both clear
    // in a fresh browser process. So we re-run each failure once, serially, each in
    // its OWN fresh context (new process = clean in-process state, no contention): a
    // REAL regression fails again; a flake passes. This automates the manual
    // "re-run it solo" triage so the gate is trustworthy without masking genuine
    // stable diffs. Skipped in --update mode and with --no-retry.
    const recovered = [];
    if (!CONFIG.update && !CONFIG.noRetry) {
        const toRetry = results.filter(r => r.status === 'fail' || r.status === 'error');
        if (toRetry.length) {
            console.log(`\n${toRetry.length} sitch(es) failed the main run — retrying each solo in a fresh browser context (flake vs. real regression)...\n`);

            // "Solo" has to mean solo. The main run finishes with concurrency browser
            // contexts tearing down and their tile requests still draining, so a retry
            // started immediately is not running on a quiet machine — it is running on
            // the busiest moment of the whole suite. On 2026-09-04 that mislabelled
            // `4326 Test` STABLE at 11.219%, when the same sitch invoked on its own a
            // few minutes later differed by ZERO pixels. Its map source, NRL_WMTS, is
            // slower than the ESRI most sitches use, so under contention it renders a
            // coarser LOD and the screenshot catches terrain that has not resolved.
            //
            // Two changes, both paid only when something already failed. Settle first,
            // and give a failing retry a second attempt after a longer pause before
            // calling it STABLE — a label that has to mean "failed alone, twice", or a
            // reader learns to distrust it, which is the failure mode that matters:
            // a real regression waved through because STABLE cries wolf.
            const RETRY_SETTLE_MS = 3000;
            const RETRY_BACKOFF_MS = 8000;
            const RETRY_ATTEMPTS = 2;
            await new Promise(res => setTimeout(res, RETRY_SETTLE_MS));

            for (const r of toRetry) {
                const sitch = sitches.find(s => s.slug === r.slug);
                if (!sitch) continue;
                const idx = results.findIndex(x => x.slug === r.slug);

                let rr, attempt = 0;
                const attempts = [comparisonSummary(r)];
                while (attempt < RETRY_ATTEMPTS) {
                    attempt++;
                    if (attempt > 1) await new Promise(res => setTimeout(res, RETRY_BACKOFF_MS));
                    const rc = await openContext();
                    try { rr = await processSitch(rc, sitch); } finally { await rc.close().catch(() => {}); }
                    attempts.push(comparisonSummary(rr));
                    if (rr.status === 'pass') break;
                }

                rr.attempts = attempts;
                if (r.firstFailure) rr.firstFailure = r.firstFailure;
                if (rr.status === 'pass') {
                    rr.recoveredFromFlake = true;
                    rr.firstRunCause = r.cause;
                    rr.recoveredOnAttempt = attempt;
                    results[idx] = rr;
                    recovered.push(r.name);
                    const which = attempt > 1 ? ` (attempt ${attempt} of ${RETRY_ATTEMPTS})` : '';
                    console.log(`  ↻ FLAKE   ${r.name.padEnd(34)} first run: ${r.cause}  →  passed solo retry${which} (diff ${rr.diffPixels}px)`);
                } else {
                    rr.stableFail = true;
                    rr.soloAttempts = attempt;
                    results[idx] = rr;
                    console.log(`  ✗ STABLE  ${r.name.padEnd(34)} ${rr.cause}  (failed ${attempt} solo attempts)`);
                }
            }
        }
    }

    const totalMs = Date.now() - runStart;
    const counts = results.reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {});
    const report = {
        timestamp: new Date(runStart).toISOString(),
        base: CONFIG.base, label: CONFIG.label, frame: CONFIG.frame,
        viewport: CONFIG.viewport, cropTop: CONFIG.cropTop,
        matchThreshold: CONFIG.matchThreshold, maxDiffRatio: CONFIG.maxDiffRatio,
        concurrency: CONFIG.concurrency, headless: CONFIG.headless,
        ...(context.renderer ? {renderer: context.renderer} : {}),
        totalMs, counts, recovered, results,
    };
    writeFileSync(join(outputDir, 'report.json'), JSON.stringify(report, null, 2));

    console.log('\n' + '─'.repeat(60));
    console.log(`Done in ${(totalMs / 1000).toFixed(1)}s — ` +
        Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', '));
    if (recovered.length) {
        console.log(`↻ ${recovered.length} comparison(s) recovered on solo retry: ${recovered.join(', ')}`);
    }
    // Show a one-line cause for anything that didn't pass, so an agent (or a
    // human skimming) sees *why* without opening report.json.
    for (const r of results) {
        if (r.status === 'fail' || r.status === 'error') {
            console.log(`   ${r.status === 'error' ? '‼' : '✗'} ${r.name}: ${r.cause}` +
                (r.diffPath ? `\n       diff:   ${r.diffPath}\n       actual: ${r.actualPath}\n       base:   ${r.baselinePath}` : ''));
        }
    }
    console.log(`Report: ${join(outputDir, 'report.json')}`);

    // Exit codes for programmatic callers: 0 = all good, 1 = visual diffs
    // only, 2 = at least one hard error (load/assert/blank). Errors dominate.
    if (counts.error > 0) return 2;
    if (counts.fail > 0) return 1;
    return 0;
}

// Only auto-run the pixel suite when invoked directly as a script. When this module
// is IMPORTED (by run-scenarios.mjs, to reuse settle/launch/enumerate), the guard is
// false so importing has no side effect.
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
    main().then((code) => process.exit(code)).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
