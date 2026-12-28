const {spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const path = require('node:path');

test('regional counts include passing drift and preserve full-image comparison semantics', () => {
    const runner = pathToFileURL(path.resolve(__dirname, '../tests_regression/fast-regression/run.mjs')).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import pixelmatch from 'pixelmatch';
        import {PNG} from 'pngjs';
        const {comparePixels, CONFIG} = await import(${JSON.stringify(runner)});
        const a = new PNG({width:200,height:200}), b = new PNG({width:200,height:200});
        a.data.fill(255);
        b.data.fill(255);
        assert.equal(comparePixels(a,b).diffPixels, 0);
        for (const [x,y] of [[99,99],[100,99],[100,100],[8,149],[8,150],[8,199]]) {
            const offset = (y*200+x)*4;
            b.data.fill(0,offset,offset+3);
        }
        const {regions, diffPixels} = comparePixels(a,b);
        assert.equal(diffPixels,pixelmatch(a.data,b.data,null,200,200,{threshold:CONFIG.matchThreshold}));
        assert(diffPixels/40000 < CONFIG.maxDiffRatio);
        assert.deepEqual(regions,{top:2,middle:2,bottom:2,cells:{
            '0,50':1,'100,50':1,'100,100':1,'0,100':1,'0,150':2
        }});
        assert.throws(()=>comparePixels(a,new PNG({width:400,height:100})), /dimensions/);
    `], {encoding:'utf8'});
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
});

test('compare-only checks coverage and uses the preview to resolve saved references', () => {
    const runner = pathToFileURL(path.resolve(__dirname, '../tests_regression/fast-regression/run.mjs')).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import {existsSync} from 'node:fs';
        import {join} from 'node:path';
        const base = 'http://localhost:45000/sitrec/';
        const name = 'MissingFixture' + process.pid;
        process.argv = [process.execPath, 'fixture', '--compare-only', '--list', '--base=' + base, '--sitches=' + name];
        const {main, CONFIG, baselineDir, buildLoadUrl, slug} = await import(${JSON.stringify(runner)});
        const saved = {version:'1', ref:'sitrec://saved/test', url:'https://storage.invalid/test'};
        const page = new URL(buildLoadUrl(saved));
        assert.equal(page.origin + page.pathname, base);
        assert.equal(page.searchParams.get('custom'), saved.ref);
        assert.equal(new URL(buildLoadUrl({url:saved.url})).searchParams.get('custom'), saved.url);
        globalThis.fetch = async () => Response.json([saved]);
        assert.equal(await main(), 2);
        assert.equal(existsSync(join(baselineDir, slug(name) + '.png')), false);
        globalThis.fetch = async () => Response.json([]);
        await assert.rejects(main(), /no versions found/);
        CONFIG.update = true;
        assert.equal(await main(), 2);
    `], {encoding:'utf8'});
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/Missing baselines/);
    expect(result.stderr).toMatch(/cannot be combined with --update/);
});

test('a missing Local elevation mirror cannot produce a Flat regression baseline', () => {
    const runner = pathToFileURL(path.resolve(__dirname, '../tests_regression/fast-regression/run.mjs')).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        const {CONFIG, settleStateFn, processSitch} = await import(${JSON.stringify(runner)});
        const terrain = {elevationType: 'Local', elevationSources: {Flat: {}, Local: {}}};
        globalThis.document = {getElementById: () => null};
        globalThis.window = {
            Sit: {TerrainModel: {elevationType: 'Local'}}, Globals: {}, par: {frame: 10},
            NodeMan: {list: {}, exists: id => id === 'terrainUI', get: () => terrain},
        };
        assert.equal(settleStateFn().terrainError, undefined);
        delete terrain.elevationSources.Local;
        terrain.elevationType = 'Flat';
        const fallback = settleStateFn();
        assert.match(fallback.terrainError, /Local elevation fell back to Flat/);
        window.Sit.TerrainModel.elevationType = 'Flat';
        assert.equal(settleStateFn().terrainError, undefined);

        let now = 0;
        Date.now = () => now;
        const page = {
            on() {}, async goto() {}, async close() {},
            evaluate: async fn => fn === settleStateFn ? fallback : undefined,
            waitForTimeout: async ms => { now += ms; },
        };
        for (const update of [false, true]) {
            CONFIG.update = update;
            const result = await processSitch({newPage: async () => page},
                {name:'missing local terrain', slug:'missing-local-terrain', url:'test'});
            assert.equal(result.status, 'error');
            assert.equal(result.cause, fallback.terrainError);
            assert.equal(result.actualPath, null);
        }
    `], {encoding:'utf8'});
    expect({status:result.status, stderr:result.stderr}).toEqual({status:0, stderr:''});
});

test('regression grace renders and restarts when loading resumes, within the timeout', () => {
    const runner = pathToFileURL(path.resolve(__dirname, '../tests_regression/fast-regression/run.mjs')).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        const {waitForSettle, settleStateFn, renderOneFrame} = await import(${JSON.stringify(runner)});
        let now = 0, renders = 0;
        const originalNow = Date.now;
        Date.now = () => now;
        const state = pending => ({ready:true, pendingActions:pending, frame:10,
            textureNeedsHighRes:0, activeVisibleTextureTiles:1, visibleTileHash:1});
        const page = {
            evaluate: async fn => fn === settleStateFn
                ? state(now >= 200 && now < 600 ? 1 : 0) : void renders++,
            waitForTimeout: async ms => {now += ms;},
        };
        try {
            const result = await waitForSettle(page, {minWaitMs:0, stableChecks:2,
                postSettleMs:1000, maxWaitMs:3000, wantFrame:10});
            assert.equal(result.timedOut, false);
            assert(now >= 1600, 'late loading must restart the grace period');
            assert(renders > 2, 'the grace period must advance rendering');
            now = 0;
            page.evaluate = async fn => fn === settleStateFn ? state(1) : undefined;
            const timeout = await waitForSettle(page, {minWaitMs:0, stableChecks:2,
                postSettleMs:1000, maxWaitMs:300, wantFrame:10});
            assert.equal(timeout.timedOut, true);
            assert(now < 400, 'the grace period must respect the loading deadline');
        } finally {Date.now = originalNow;}
        let wakes = 0;
        globalThis.window = {par:{renderOne:false}, __sitrecWakeRenderLoop:()=>wakes++};
        globalThis.requestAnimationFrame = callback => callback();
        await renderOneFrame({evaluate:fn=>fn()});
        assert.equal(window.par.renderOne, true);
        assert.equal(wakes, 1, 'production captures must wake the render loop');
        globalThis.window = {};
        await assert.rejects(renderOneFrame({evaluate:fn=>fn()}), /cannot request a render/);
    `], {encoding:'utf8'});
    expect({status:result.status, error:result.error?.message,
        stderr:result.status ? result.stderr : ''}).toEqual({status:0, error:undefined, stderr:''});
});
