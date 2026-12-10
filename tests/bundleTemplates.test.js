// The copy of the global templates in each build (scripts/bundleTemplates.js): what it
// downloads, what it keeps in its cache, and how a build continues with no answer.
// The page side of the copy is in sitchTemplateOrder.test.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const {bundleTemplates} = require('../scripts/bundleTemplates');

const SOURCE = 'https://main.test/sitrec/sitrecServer/';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const CATALOG = Buffer.from('a satellite catalog');
const CATALOG_REF = 'sitrec://99/satellites_ALL-d928cb3f665e.parquet';
const hash = buffer => crypto.createHash('sha256').update(buffer).digest('hex');

// The main site: a list of two templates. "Flares" loads a stored catalog.
function mainSite({list, sitches = {}, etag = '"list-1"'} = {}) {
    const files = {
        'https://s3.test/99/Video/v2.js': JSON.stringify({isASitchFile: true, loadedFiles: {}}),
        'https://s3.test/99/Flares/v1.js': JSON.stringify({isASitchFile: true, loadedFiles: {cat: CATALOG_REF,
            stars: 'https://local.metabunk.org/sitrec/data/nightsky/IAU-CSN.txt'}}),
        'https://s3.test/99/Video/shot.jpg': JPEG,
        'https://s3.test/99/catalog.parquet': CATALOG,
        ...sitches,
    };
    const templates = list ?? {sitches: [
        {name: 'Video', userID: 99, date: '2026-11-12 07:14:29', screenshotUrl: 'https://s3.test/99/Video/shot.jpg'},
        {name: 'Flares', userID: 99, date: '2026-11-16 01:46:12', screenshotUrl: null, sortOrder: 50},
    ]};
    const requests = [];
    const respond = (status, body, headers = {}) => {
        const buffer = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body ?? ''));
        return {ok: status >= 200 && status < 300, status,
            headers: {get: name => headers[name.toLowerCase()] ?? (name.toLowerCase() === 'content-length' ? String(buffer.length) : null)},
            json: async () => JSON.parse(buffer.toString()), arrayBuffer: async () => buffer, body: {cancel: async () => {}}};
    };
    const fetchImpl = jest.fn(async (url, options = {}) => {
        requests.push(url);
        if (url === SOURCE + 'metadata.php?templates=1') {
            if (options.headers?.['If-None-Match'] === etag) return respond(304, '');
            return respond(200, templates, {etag});
        }
        const versions = /getsitches\.php\?get=versions&name=([^&]+)&userid=99$/.exec(url);
        if (versions) {
            const name = decodeURIComponent(versions[1]);
            return respond(200, name === 'Video'
                ? [{version: 'v1.js', url: 'https://s3.test/99/Video/v1.js'}, {version: 'v2.js', url: 'https://s3.test/99/Video/v2.js'}]
                : [{version: 'v1.js', url: `https://s3.test/99/${name}/v1.js`}]);
        }
        if (url === SOURCE + 'object.php?ref=' + encodeURIComponent(CATALOG_REF)) {
            return respond(200, {ref: CATALOG_REF, url: 'https://s3.test/99/catalog.parquet'});
        }
        if (url in files) return respond(200, files[url]);
        return respond(404, 'Not Found');
    });
    return {fetchImpl, requests};
}

let cacheDir;
const logger = {log: jest.fn(), warn: jest.fn()};
const run = (site, options = {}) => bundleTemplates({source: SOURCE, cacheDir, fetchImpl: site.fetchImpl, pauseMs: 0, logger, ...options});
const indexOf = bundle => JSON.parse(bundle.files.find(file => file.path === 'bundled-templates/templates.json').content);
const fileNames = bundle => bundle.files.map(file => file.path).sort();

beforeEach(() => {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitrec-bundled-templates-'));
    logger.warn.mockReset();
});
afterEach(() => fs.rmSync(cacheDir, {recursive: true, force: true}));

test('copies each template, its newest version, its picture and its stored files, with names from their content', async () => {
    const site = mainSite();
    const bundle = await run(site);
    const index = indexOf(bundle);

    expect(index.source).toBe(SOURCE);
    expect(index).not.toHaveProperty('etag');
    const [video, flares] = index.sitches;
    // A list with no sort order gets one from its place; a sort order in the list stays.
    expect([video.name, video.sortOrder, video.version]).toEqual(['Video', 100, 'v2.js']);
    expect([flares.name, flares.sortOrder, flares.screenshot]).toEqual(['Flares', 50, null]);
    expect(video.screenshot).toBe(hash(JPEG).slice(0, 16) + '.jpg');
    expect(video.sha256.screenshot).toBe(hash(JPEG));
    // The stored catalog is in the copy, by its reference. The built-in star file is not: every build has it.
    expect(flares.files).toEqual({[CATALOG_REF]: {file: hash(CATALOG).slice(0, 16) + '.parquet', sha256: hash(CATALOG)}});
    const catalogFile = bundle.files.find(file => file.path === `bundled-templates/${flares.files[CATALOG_REF].file}`);
    expect(catalogFile.content.equals(CATALOG)).toBe(true);
    expect(fileNames(bundle)).toHaveLength(5);
    expect(logger.warn).not.toHaveBeenCalled();
});

test('a second build with the list unchanged sends one request, and has the same files', async () => {
    const first = await run(mainSite());
    const site = mainSite();
    const second = await run(site);
    expect(site.requests).toEqual([SOURCE + 'metadata.php?templates=1']);
    expect(fileNames(second)).toEqual(fileNames(first));
    expect(second.summary).toContain('unchanged');
});

test('a changed list downloads only the template that changed', async () => {
    await run(mainSite());
    const site = mainSite({etag: '"list-2"', list: {sitches: [
        {name: 'Video', userID: 99, date: '2026-11-12 07:14:29', screenshotUrl: 'https://s3.test/99/Video/shot.jpg', sortOrder: 700},
        {name: 'Flares', userID: 99, date: '2026-12-01 00:00:00', screenshotUrl: null, sortOrder: 50},
    ]}});
    const bundle = await run(site);
    expect(site.requests.filter(url => url.includes('Video'))).toEqual([]);
    expect(site.requests.filter(url => url.includes('Flares'))).toHaveLength(2);
    // The new sort order of the template that did not change is used.
    expect(indexOf(bundle).sitches.map(entry => [entry.name, entry.sortOrder, entry.date]))
        .toEqual([['Video', 700, '2026-11-12 07:14:29'], ['Flares', 50, '2026-12-01 00:00:00']]);
});

test('with no answer, a build uses the cached copy; with no cache, it has no templates; it never fails', async () => {
    const offline = {fetchImpl: jest.fn(async () => { throw new TypeError('fetch failed'); })};
    const empty = await run(offline);
    expect(indexOf(empty).sitches).toEqual([]);
    expect(empty.summary).toContain('no cached copy');

    const online = await run(mainSite());
    const cached = await run(offline);
    expect(fileNames(cached)).toEqual(fileNames(online));
    expect(cached.summary).toContain('cached copy');
    expect(offline.fetchImpl).toHaveBeenCalledTimes(2);
});

test('a template that does not copy is not in the build, unless the cache has an older copy of it', async () => {
    const broken = {'https://s3.test/99/Flares/v1.js': '<Error>AccessDenied</Error>'};
    const first = await run(mainSite({sitches: broken}));
    expect(indexOf(first).sitches.map(entry => entry.name)).toEqual(['Video']);
    expect(logger.warn.mock.calls[0][0]).toContain('could not copy "Flares"');

    fs.rmSync(cacheDir, {recursive: true, force: true});
    await run(mainSite());
    const site = mainSite({etag: '"list-2"', sitches: broken, list: {sitches: [
        {name: 'Flares', userID: 99, date: '2026-12-01 00:00:00', screenshotUrl: null}]}});
    const second = await run(site);
    expect(indexOf(second).sitches.map(entry => [entry.name, entry.date])).toEqual([['Flares', '2026-11-16 01:46:12']]);
});

test('a stored file over the size limit stays on the main site, and the template is still copied', async () => {
    const site = mainSite();
    const fetchImpl = site.fetchImpl;
    site.fetchImpl = jest.fn(async (url, options) => {
        const response = await fetchImpl(url, options);
        if (url.endsWith('catalog.parquet')) response.headers = {get: name => name === 'content-length' ? String(100 * 1024 * 1024) : null};
        return response;
    });
    const bundle = await run(site);
    const flares = indexOf(bundle).sitches.find(entry => entry.name === 'Flares');
    expect(flares.files).toEqual({});
    expect(logger.warn.mock.calls.map(call => call[0]).join('\n')).toMatch(/loads sitrec:\/\/.*not in this build.*limit/);
});

test('the secure build, and an empty source, copy nothing and send no request', async () => {
    const site = mainSite();
    expect(indexOf(await run(site, {skip: 'the secure build has no templates'}))).toEqual({format: 1, sitches: []});
    expect(indexOf(await run(site, {source: ''})).sitches).toEqual([]);
    expect(site.fetchImpl).not.toHaveBeenCalled();
});

test('the cache keeps only the files that the templates use now', async () => {
    await run(mainSite());
    const before = fs.readdirSync(cacheDir);
    await run(mainSite({etag: '"list-2"', list: {sitches: [
        {name: 'Video', userID: 99, date: '2026-11-12 07:14:29', screenshotUrl: 'https://s3.test/99/Video/shot.jpg'}]}}));
    const after = fs.readdirSync(cacheDir);
    // Two sitch files, one picture, one catalog, and the index.
    expect(before).toHaveLength(5);
    expect(after.sort()).toEqual([hash(JPEG).slice(0, 16) + '.jpg',
        hash(Buffer.from(JSON.stringify({isASitchFile: true, loadedFiles: {}}))).slice(0, 16) + '.json', 'templates.json'].sort());
});

test('a cache from a different site is not used: not for a fallback, and not for a template of the same name', async () => {
    await run(mainSite());
    const OTHER = 'https://other.test/sitrec/sitrecServer/';
    const offline = {fetchImpl: jest.fn(async () => { throw new TypeError('fetch failed'); })};
    const fallback = await run(offline, {source: OTHER});
    expect(indexOf(fallback).sitches).toEqual([]);
    expect(fallback.summary).toContain('no cached copy');

    // The other site has a template with the same name, owner and date, and its files do not load.
    const list = {sitches: [{name: 'Video', userID: 99, date: '2026-11-12 07:14:29', screenshotUrl: null}]};
    const other = {fetchImpl: jest.fn(async url => url === OTHER + 'metadata.php?templates=1'
        ? {ok: true, status: 200, headers: {get: () => null}, json: async () => list}
        : {ok: false, status: 404, headers: {get: () => null}, json: async () => ({})})};
    const bundle = await run(other, {source: OTHER});
    expect(indexOf(bundle).sitches).toEqual([]);
    expect(logger.warn.mock.calls.map(call => call[0]).join('\n')).toContain('could not copy "Video"');
    // The index now has the other site; the first site's cache is not used for it again.
    expect(indexOf(await run(offline)).sitches).toEqual([]);
});

describe('a server that sends its headers and then stops', () => {
    const LIMITS = {headers: 1000, body: 50};
    const stall = () => new Promise(() => {});

    test('a stalled list ends at the time limit, and the build uses the cached copy', async () => {
        const first = await run(mainSite());
        const site = mainSite({etag: '"list-2"'});
        const fetchImpl = site.fetchImpl;
        site.fetchImpl = jest.fn(async (url, options) => {
            const response = await fetchImpl(url, options);
            return url.endsWith('templates=1') ? {...response, json: stall} : response;
        });
        const bundle = await run(site, {timeoutMs: LIMITS});
        expect(bundle.summary).toMatch(/copy failed \(no answer in 50 ms\); using the cached copy/);
        expect(fileNames(bundle)).toEqual(fileNames(first));
    });

    test('a stalled sitch file ends at the time limit; the template uses its older copy, and the build continues', async () => {
        await run(mainSite());
        const site = mainSite({etag: '"list-2"', list: {sitches: [
            {name: 'Video', userID: 99, date: '2026-11-12 07:14:29', screenshotUrl: 'https://s3.test/99/Video/shot.jpg'},
            {name: 'Flares', userID: 99, date: '2026-12-01 00:00:00', screenshotUrl: null}]}});
        const fetchImpl = site.fetchImpl;
        site.fetchImpl = jest.fn(async (url, options) => {
            const response = await fetchImpl(url, options);
            return url.endsWith('Flares/v1.js') ? {...response, arrayBuffer: stall} : response;
        });
        const bundle = await run(site, {timeoutMs: LIMITS});
        expect(indexOf(bundle).sitches.map(entry => [entry.name, entry.date]))
            .toEqual([['Video', '2026-11-12 07:14:29'], ['Flares', '2026-11-16 01:46:12']]);
        expect(logger.warn.mock.calls[0][0]).toMatch(/could not copy "Flares" \(no answer in 50 ms\); using the copy from/);
    });
});

test('a sort order past the limit of the server is not used: the place in the list gives it', async () => {
    const site = mainSite({list: {sitches: [
        {name: 'Video', userID: 99, date: '2026-11-12 07:14:29', screenshotUrl: null, sortOrder: 2e9},
        {name: 'Flares', userID: 99, date: '2026-11-16 01:46:12', screenshotUrl: null, sortOrder: -1e9}]}});
    expect(indexOf(await run(site)).sitches.map(entry => entry.sortOrder)).toEqual([100, -1e9]);
});
