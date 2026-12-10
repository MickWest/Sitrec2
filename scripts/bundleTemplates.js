'use strict';
/**
 * A copy of the global sitch templates in each build.
 *
 * The global templates are saved sitches in the storage of the main site (S3). An
 * installation that does not save to S3 cannot read them: a serverless or desktop
 * build, or a server that saves to its own disk. So each build has a copy of them in
 * bundled-templates/, beside index.html, and such an installation shows the copy
 * (fetchBundledTemplates in src/SitchTemplates.js). Every build gets the copy, because
 * a Docker image chooses S3 or not when it starts, not when it is built.
 *
 * The build reads the template list from the main site. It sends the ETag of the last
 * list that it read, so an unchanged list costs one request and a 304. A template that
 * the cache has at the same save time is not downloaded again. With no answer (an
 * offline build) the build uses the cache, and with no cache it has no templates. A
 * template never stops the build: the copy is a convenience for those installations.
 *
 * SITREC_TEMPLATE_SOURCE (environment or shared.env) is the sitrecServer/ address of the
 * Sitrec server to copy from. Empty: copy none. The secure build copies none, because
 * its output must not depend on, or refer to, another server.
 *
 * A template can load files from the storage of the main site (`sitrec://` references in
 * its loadedFiles), such as a satellite catalog. The build copies each of those too, up to
 * MAX_FILE_BYTES, and the object resolver of the page gets the file from the copy
 * (src/BundledTemplateFiles.js). The sitch keeps its reference, so a sitch that a user
 * saves from the template is the same as one saved on the main site.
 *
 * Output (bundled-templates/templates.json):
 *   {format, source, fetched, sitches: [{name, userID, date, sortOrder, sitch, screenshot,
 *     version, screenshotSource, sha256: {sitch, screenshot}, files: {<ref>: {file, sha256}}}]}
 * `sitch`, `screenshot` and each `file` are file names in bundled-templates/, from the
 * SHA-256 of the content, so a file never changes under its name. `version`,
 * `screenshotSource` and the `files` keys record where each file came from.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_SOURCE = 'https://www.metabunk.org/sitrec/sitrecServer/';
const ASSET_DIR = 'bundled-templates';
const INDEX_FILE = 'templates.json';
const FORMAT = 1;
const DEFAULT_CACHE_DIR = path.resolve(__dirname, '..', 'build-cache', ASSET_DIR);
const REQUEST_TIMEOUT_MS = 20000;
// After the headers, the time to read the body. Long enough for the largest file
// (MAX_FILE_BYTES) on a slow connection, and a limit to a server that stops sending.
const BODY_TIMEOUT_MS = 120000;
// A pause before each request after the first, so a build never sends a burst.
const PAUSE_MS = 250;
const USER_AGENT = 'Sitrec-build (template copy)';
const SORT_STEP = 100;
// The largest stored file that a template can bring into every build. A larger one (a
// video, say) stays in the storage of the main site, and the build says so.
const MAX_FILE_BYTES = 25 * 1024 * 1024;
// The names of the content files that this script writes, and so may remove.
const CONTENT_FILE = /^[0-9a-f]{16}\.[a-z0-9]{1,8}$/;
const SITREC_REF_PREFIX = 'sitrec://';

function sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

// The same rule as validSortOrder in src/TemplateOptions.js and templateSortOrderValue in
// sitrecServer/metadata.php. (This CommonJS script cannot import the ES module.)
const SORT_LIMIT = 1000000000;
function validSortOrder(value) {
    const number = (typeof value === 'string' && value.trim() !== '') ? Number(value) : value;
    if (typeof number !== 'number' || !Number.isFinite(number) || Math.abs(number) > SORT_LIMIT) return null;
    return Math.round(number);
}

function imageExtension(buffer) {
    if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
    if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    return null;
}

// Write a file under a temporary name, then rename it, so a build that runs at the
// same time never reads half a file.
function writeAtomic(file, content) {
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, content);
    fs.renameSync(temporary, file);
}

// The cache index, or null when there is none or it is from a different site. Every use
// of the cache reads it here, so a change of SITREC_TEMPLATE_SOURCE never puts the
// templates of the previous site in a build.
function readCache(cacheDir, source) {
    try {
        const cache = JSON.parse(fs.readFileSync(path.join(cacheDir, INDEX_FILE), 'utf8'));
        return (cache?.format === FORMAT && cache.source === source && Array.isArray(cache.sitches)) ? cache : null;
    } catch {
        return null;
    }
}

// The content of a cached file, or null when it is missing or its hash is wrong.
function readCachedFile(cacheDir, name, expectedHash) {
    if (typeof name !== 'string' || !CONTENT_FILE.test(name)) return null;
    try {
        const content = fs.readFileSync(path.join(cacheDir, name));
        return sha256(content) === expectedHash ? content : null;
    } catch {
        return null;
    }
}

// The files of a cached entry, as a Map of file name to content, or null when one is
// missing or changed.
function cachedFiles(cacheDir, entry) {
    const wanted = [[entry.sitch, entry.sha256?.sitch]];
    if (entry.screenshot) wanted.push([entry.screenshot, entry.sha256?.screenshot]);
    for (const stored of Object.values(entry.files ?? {})) wanted.push([stored?.file, stored?.sha256]);
    const files = new Map();
    for (const [name, hash] of wanted) {
        const content = readCachedFile(cacheDir, name, hash);
        if (!content) return null;
        files.set(name, content);
    }
    return files;
}

function makeBundle(index, files, summary) {
    const assets = [{path: `${ASSET_DIR}/${INDEX_FILE}`, content: Buffer.from(JSON.stringify(index, null, 2) + '\n')}];
    for (const [name, content] of files) assets.push({path: `${ASSET_DIR}/${name}`, content});
    return {files: assets, count: index.sitches.length, summary: `[bundled templates] ${summary}`};
}

function emptyBundle(summary) {
    return makeBundle({format: FORMAT, sitches: []}, new Map(), summary);
}

// The bundle from the cache, as it is. With no usable cache, no templates.
function bundleFromCache(cache, cacheDir, reason) {
    if (!cache) return emptyBundle(`${reason}; no cached copy, so this build has no templates`);
    const files = new Map();
    const sitches = [];
    for (const entry of cache.sitches) {
        const content = cachedFiles(cacheDir, entry);
        if (!content) continue;
        for (const [name, buffer] of content) files.set(name, buffer);
        sitches.push(entry);
    }
    const {etag, ...index} = cache;
    return makeBundle({...index, sitches}, files,
        `${reason}; using the cached copy from ${cache.fetched}: ${sitches.length} template(s)`);
}

/**
 * Read the global templates of a Sitrec server, and return the files for bundled-templates/.
 * It never throws: a problem gives a warning and the cached copy, or no templates.
 *
 * @param {object} [options]
 * @param {string} [options.source] - the sitrecServer/ address to copy from; empty: copy none
 * @param {?string} [options.skip] - a reason to copy none (the secure build)
 * @param {string} [options.cacheDir]
 * @param {Function} [options.fetchImpl] - fetch(), replaced in tests
 * @param {number} [options.pauseMs]
 * @param {{log: Function, warn: Function}} [options.logger]
 * @param {{headers: number, body: number}} [options.timeoutMs] - the time limits of each request
 * @returns {Promise<{files: Array<{path: string, content: Buffer}>, count: number, summary: string}>}
 */
async function bundleTemplates({
    source = DEFAULT_SOURCE, skip = null, cacheDir = DEFAULT_CACHE_DIR,
    fetchImpl = globalThis.fetch, pauseMs = PAUSE_MS, logger = console,
    timeoutMs = {headers: REQUEST_TIMEOUT_MS, body: BODY_TIMEOUT_MS},
} = {}) {
    if (skip) return emptyBundle(skip);
    if (!source) return emptyBundle('SITREC_TEMPLATE_SOURCE is empty, so this build has no templates');
    if (!source.endsWith('/')) source += '/';
    try {
        return await copyTemplates({source, cacheDir, fetchImpl, pauseMs, logger, timeoutMs});
    } catch (error) {
        // A fault in this script must not stop a build either.
        logger.warn(`[bundled templates] ${error.stack || error}`);
        return bundleFromCache(readCache(cacheDir, source), cacheDir, `copy failed (${describeError(error)})`);
    }
}

async function copyTemplates({source, cacheDir, fetchImpl, pauseMs, logger, timeoutMs}) {
    let requests = 0;
    // A time limit for the headers, then one for the body: a server that sends its headers
    // and then stops must not hang the build. The abort also stops a body read. The timers
    // are unref'd, so a response that is not read does not keep Node running.
    const request = async (url, headers = {}) => {
        if (requests > 0 && pauseMs > 0) await new Promise(resolve => setTimeout(resolve, pauseMs));
        requests++;
        const controller = new AbortController();
        const limit = ms => {
            const timer = setTimeout(() => controller.abort(new Error(`no answer in ${ms} ms`)), ms);
            timer.unref?.();
            return timer;
        };
        let timer = limit(timeoutMs.headers);
        let response;
        try {
            response = await fetchImpl(url, {headers: {'User-Agent': USER_AGENT, ...headers}, signal: controller.signal});
        } finally {
            clearTimeout(timer);
        }
        timer = limit(timeoutMs.body);
        // A body read ends with the abort, also when the fetch does not stop it itself.
        const aborted = new Promise((resolve, reject) => {
            controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {once: true});
        });
        aborted.catch(() => {});
        const read = promise => Promise.race([promise, aborted]).finally(() => clearTimeout(timer));
        return {
            ok: response.ok, status: response.status, headers: response.headers,
            json: () => read(response.json()),
            arrayBuffer: () => read(response.arrayBuffer()),
            body: {cancel: async () => { clearTimeout(timer); await response.body?.cancel?.(); }},
        };
    };

    // A cached entry is usable only when its files are there and unchanged.
    const cache = readCache(cacheDir, source);
    const cacheComplete = !!cache && cache.sitches.every(entry => cachedFiles(cacheDir, entry));

    let listResponse;
    try {
        listResponse = await request(source + 'metadata.php?templates=1',
            cacheComplete && cache.etag ? {'If-None-Match': cache.etag} : {});
    } catch (error) {
        return bundleFromCache(cacheComplete ? cache : null, cacheDir, `could not read the template list from ${source} (${describeError(error)})`);
    }
    if (listResponse.status === 304 && cacheComplete) {
        return bundleFromCache(cache, cacheDir, `list unchanged at ${source} (1 request)`);
    }
    if (!listResponse.ok) {
        return bundleFromCache(cacheComplete ? cache : null, cacheDir, `the template list from ${source} returned ${listResponse.status}`);
    }
    const list = await listResponse.json();
    if (!Array.isArray(list?.sitches)) {
        return bundleFromCache(cacheComplete ? cache : null, cacheDir, `the template list from ${source} is not valid`);
    }

    fs.mkdirSync(cacheDir, {recursive: true});
    const files = new Map();
    const sitches = [];
    // Stored files already copied in this run, by reference: two templates can load the same file.
    const copiedObjects = new Map();
    let downloaded = 0;
    for (const [position, item] of list.sitches.entries()) {
        const name = typeof item?.name === 'string' ? item.name : null;
        const userID = Number(item?.userID);
        if (!name || !(userID > 0)) continue;
        const date = item.date ? String(item.date) : '';
        const screenshotSource = typeof item.screenshotUrl === 'string' ? item.screenshotUrl : null;
        // A server older than sort orders sends none: the place in the list gives it.
        const sortOrder = validSortOrder(item.sortOrder) ?? (position + 1) * SORT_STEP;
        const same = cache?.sitches.find(entry => entry.name === name && entry.userID === userID
            && entry.date === date && entry.screenshotSource === screenshotSource);
        let entry = null;
        let content = same && cachedFiles(cacheDir, same);
        if (content) {
            entry = {...same, sortOrder};
        } else {
            try {
                ({entry, content} = await downloadTemplate({source, request, name, userID, date, sortOrder,
                    screenshotSource, copiedObjects, logger}));
                downloaded++;
            } catch (error) {
                // An older copy of this template is better than none.
                const older = cache?.sitches.find(cached => cached.name === name && cached.userID === userID);
                content = older && cachedFiles(cacheDir, older);
                logger.warn(`[bundled templates] could not copy "${name}" (${describeError(error)})`
                    + (content ? `; using the copy from ${older.date}` : '; it is not in this build'));
                if (content) entry = {...older, sortOrder};
            }
        }
        if (!entry) continue;
        for (const [fileName, buffer] of content) {
            files.set(fileName, buffer);
            if (!fs.existsSync(path.join(cacheDir, fileName))) writeAtomic(path.join(cacheDir, fileName), buffer);
        }
        sitches.push(entry);
    }

    const index = {format: FORMAT, source, fetched: new Date().toISOString(), sitches};
    writeAtomic(path.join(cacheDir, INDEX_FILE), JSON.stringify({...index, etag: listResponse.headers.get('etag') || null}, null, 2) + '\n');
    // Remove the content files that no template uses now. Only names that this script writes.
    for (const file of fs.readdirSync(cacheDir)) {
        if (CONTENT_FILE.test(file) && !files.has(file)) fs.rmSync(path.join(cacheDir, file), {force: true});
    }
    return makeBundle(index, files, `${sitches.length} template(s) from ${source}, `
        + `${downloaded} downloaded, ${requests} request(s)`);
}

function describeError(error) {
    // Node's fetch() says only "fetch failed"; the reason is in the cause.
    const cause = error?.cause?.code || error?.cause?.message;
    return cause ? `${error.message}: ${cause}` : String(error?.message ?? error);
}

// The extension of a stored file, from its reference, for the name of the copy.
function fileExtension(ref) {
    const match = /\.([a-z0-9]{1,8})$/i.exec(ref);
    return match ? match[1].toLowerCase() : 'bin';
}

// Read a response whole, but stop at MAX_FILE_BYTES.
async function readLimited(response) {
    const declared = Number(response.headers.get('content-length'));
    if (declared > MAX_FILE_BYTES) {
        await response.body?.cancel();
        throw new Error(`it is ${declared} bytes, more than the limit of ${MAX_FILE_BYTES}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_FILE_BYTES) throw new Error(`it is ${buffer.length} bytes, more than the limit of ${MAX_FILE_BYTES}`);
    return buffer;
}

async function downloadTemplate({source, request, name, userID, date, sortOrder, screenshotSource, copiedObjects, logger}) {
    const versionsResponse = await request(source + 'getsitches.php?get=versions&name='
        + encodeURIComponent(name) + '&userid=' + userID);
    if (!versionsResponse.ok) throw new Error(`version list returned ${versionsResponse.status}`);
    const versions = await versionsResponse.json();
    // The last version is the newest, as in CFileManager.loadSavedFile.
    const latest = Array.isArray(versions) ? versions[versions.length - 1] : null;
    if (!latest?.url) throw new Error('no version with an address');
    const sitchResponse = await request(new URL(latest.url, source).href);
    if (!sitchResponse.ok) throw new Error(`sitch file returned ${sitchResponse.status}`);
    const sitch = Buffer.from(await sitchResponse.arrayBuffer());
    // A template is saved as JSON. Anything else is an error page, not a sitch.
    const parsed = JSON.parse(sitch.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('sitch file is not a sitch');
    const sitchHash = sha256(sitch);
    const entry = {name, userID, date, sortOrder, sitch: `${sitchHash.slice(0, 16)}.json`, screenshot: null,
        version: String(latest.version ?? ''), screenshotSource, sha256: {sitch: sitchHash, screenshot: null}, files: {}};
    const content = new Map([[entry.sitch, sitch]]);

    if (screenshotSource) {
        // A template with no picture still works: the start screen shows "No preview".
        try {
            const screenshotResponse = await request(new URL(screenshotSource, source).href);
            if (!screenshotResponse.ok) throw new Error(`returned ${screenshotResponse.status}`);
            const buffer = await readLimited(screenshotResponse);
            const extension = imageExtension(buffer);
            if (!extension) throw new Error('not a JPEG or PNG image');
            const hash = sha256(buffer);
            entry.screenshot = `${hash.slice(0, 16)}.${extension}`;
            entry.sha256.screenshot = hash;
            content.set(entry.screenshot, buffer);
        } catch (error) {
            logger.warn(`[bundled templates] no picture for "${name}" (${describeError(error)})`);
        }
    }

    // The stored files that the template loads. One that is not copied stays a reference
    // to the main site, and opening the template there cannot load it.
    const refs = new Set(Object.values(parsed.loadedFiles ?? {})
        .filter(value => typeof value === 'string' && value.startsWith(SITREC_REF_PREFIX)));
    for (const ref of refs) {
        try {
            let copied = copiedObjects.get(ref);
            if (!copied) {
                const resolved = await request(source + 'object.php?ref=' + encodeURIComponent(ref));
                if (!resolved.ok) throw new Error(`object.php returned ${resolved.status}`);
                const {url} = await resolved.json();
                if (typeof url !== 'string') throw new Error('object.php gave no address');
                const response = await request(new URL(url, source).href);
                if (!response.ok) throw new Error(`returned ${response.status}`);
                const buffer = await readLimited(response);
                const hash = sha256(buffer);
                copied = {file: `${hash.slice(0, 16)}.${fileExtension(ref)}`, sha256: hash, buffer};
                copiedObjects.set(ref, copied);
            }
            entry.files[ref] = {file: copied.file, sha256: copied.sha256};
            content.set(copied.file, copied.buffer);
        } catch (error) {
            logger.warn(`[bundled templates] "${name}" loads ${ref}, which is not in this build (${describeError(error)})`);
        }
    }
    return {entry, content};
}

/**
 * Puts the copy in every build: it reads the templates once per webpack process, before
 * the first compilation, and adds the files to each compilation.
 */
class BundledTemplatesPlugin {
    constructor(options = {}) {
        this.options = options;
        this.bundle = null;
        this.pending = null;
    }

    apply(compiler) {
        const name = 'BundledTemplatesPlugin';
        const prepare = () => {
            this.pending ??= bundleTemplates(this.options).then(bundle => {
                this.bundle = bundle;
                console.log(bundle.summary);
            });
            return this.pending;
        };
        compiler.hooks.beforeRun.tapPromise(name, prepare);
        compiler.hooks.watchRun.tapPromise(name, prepare);
        compiler.hooks.thisCompilation.tap(name, compilation => {
            compilation.hooks.processAssets.tap({name,
                stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL}, () => {
                for (const file of this.bundle?.files ?? []) {
                    compilation.emitAsset(file.path, new compiler.webpack.sources.RawSource(file.content));
                }
            });
        });
    }
}

if (require.main === module) {
    // node scripts/bundleTemplates.js [outputDir]: refresh the cache, and write the copy there.
    bundleTemplates({source: process.env.SITREC_TEMPLATE_SOURCE ?? DEFAULT_SOURCE}).then(bundle => {
        const outputDir = process.argv[2];
        if (outputDir) {
            for (const file of bundle.files) {
                const target = path.join(outputDir, file.path);
                fs.mkdirSync(path.dirname(target), {recursive: true});
                fs.writeFileSync(target, file.content);
            }
        }
        console.log(bundle.summary);
    });
}

module.exports = {bundleTemplates, BundledTemplatesPlugin, DEFAULT_SOURCE, ASSET_DIR, INDEX_FILE};
