import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localBase, routeKind} from './browser.mjs';
import {install} from './driver.mjs';
import {checkCases, summarize} from './report.mjs';

const base = 'https://local.metabunk.org/sitrec/';
const caseRow = (id, kind = 'behavior') => ({id, kind, assertions: 1});
test('a partial fixture cannot pass by returning early or duplicating a case', () => {
    const required = JSON.parse(readFileSync(new URL('required.json',import.meta.url)));
    for (const ids of Object.values(required)) assert.ok(ids.length && ids.length === new Set(ids).size);
    const result = {fixture: 'spanish', cases: [caseRow('video-import-es')]};
    assert.throws(() => checkCases(result, required.spanish), /video-popup-es/);
    result.cases.push(caseRow('video-popup-es'));
    checkCases(result, required.spanish);
    result.cases[1].assertions = 0;
    assert.throws(() => checkCases(result, required.spanish), /No assertions/);
    result.cases[1] = result.cases[0];
    assert.throws(() => checkCases(result, required.spanish), /duplicate/);
});

test('only an explicitly absent Bridge archive exempts the download link', () => {
    const result = {fixture: 'core', cases: [caseRow('main-fov')]};
    const required = ['main-fov', 'help-link-bridge'];
    assert.throws(() => checkCases(result, required), /help-link-bridge/);
    checkCases({...result, bridgePackaged: false}, required);
    assert.throws(() => checkCases({...result, bridgePackaged: true}, required), /help-link-bridge/);
});

test('required edit and media cases must exercise the corresponding controls', () => {
    const plan = {folders: {view: [['A', '', '', 'edit'], ['B', '', '', 'media'], ['C', '', '', 'conditional']]}};
    for (const [fixture, label] of [['controls', 'A'], ['video', 'B']]) {
        const id = 'edit view › ' + label;
        const result = {fixture, cases: [caseRow(id)]};
        assert.throws(() => checkCases(result, [], plan), new RegExp(id));
        result.cases[0].kind = 'roundtrip';
        checkCases(result, [], plan);
    }
});
test('only the chosen local app may open', () => {
    assert.equal(localBase(base.slice(0, -1)), base);
    assert.equal(localBase('http://localhost:3000'), 'http://localhost:3000/');
    for (const address of ['https://example.org/', 'https://local.metabunk.org.example.org/',
        'https://user@localhost/', base + '?sitch=custom', 'file:///tmp/']) {
        assert.throws(() => localBase(address));
    }
    assert.equal(routeKind(base, base + '?action=new', 'GET', true), 'allow');
    assert.equal(routeKind(base, base + '?action=other', 'GET', true), 'blocked');
    assert.equal(routeKind(base, base + '../other/app.js', 'GET', false), 'blocked');
});

test('writes, service calls and external assets cannot reach the network', () => {
    const check = (path, method = 'GET') => routeKind(base, new URL(path,base).href, method, false);
    assert.equal(check('main.js'), 'allow');
    assert.equal(check('sitrecServer/getsitches.php'), 'allow');
    assert.equal(check('sitrecServer/getsitches.php?get=myfiles'), 'empty');
    for (const path of ['main.js','sitrecServer/getsitches.php','sitrecServer/metadata.php',
        'sitrecServer/rehost.php?getuser=1','https://example.org/upload']) {
        for (const method of ['POST','PUT','DELETE']) assert.notEqual(check(path,method), 'allow');
    }
    assert.equal(check('sitrecServer/settings.php','POST'), 'settings');
    assert.equal(check('sitrecServer/rehost.php?delete=1'), 'blocked');
    assert.equal(check('sitrecServer/inputlog.php','POST'), 'telemetry');
    assert.equal(check('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/1/0/0.png'), 'height');
    assert.equal(check('https://example.org/asset.png'), 'blocked');
});

test('editable entries have a unique path, a reversible widget and reviewed choices', () => {
    const plan = JSON.parse(readFileSync(new URL('inventory.json',import.meta.url)));
    const keys = new Set();
    for (const [folder, specs] of Object.entries(plan.folders)) {
        for (const [label, type, property, policy, options] of specs) {
            const key = folder + ' › ' + label;
            assert.ok(!keys.has(key) && label && property, key);
            keys.add(key);
            assert.ok([undefined,'behavior','conditional','edit','media'].includes(policy),key);
            if (!policy || policy === 'behavior') continue;
            assert.ok(['check','color','number','select'].includes(type), key);
            if (type === 'select') assert.ok(options?.length > 1,key);
        }
    }
    assert.ok(keys.size > 0);
});

test('silent no-ops and swallowed errors cannot count as passes', async () => {
    const h = install({});
    await h.test('empty', () => {});
    await h.test('broken', () => h.assert(false, 'stale projection'));
    await h.test('ok', () => h.assert(true));
    assert.deepEqual(h.cases.map(c => c.error), ['No assertions', 'stale projection', undefined]);
    await assert.rejects(h.test('ok', () => {}), /duplicate/);
});

test('failed edits, other fixtures and duplicate touches do not inflate coverage', () => {
    const result = summarize([{fixture:'controls', errors:[], console:[], snapshots:{expanded:[
        {id:'x', menu:'view'}, {id:'y',menu:'view'}, {id:'z',menu:'view',skip:'disabled'},
    ]}, cases:[
        {kind:'roundtrip', controls:['x','x','extra'], assertions:3},
        {kind:'behavior', controls:['x'], assertions:1},
        {kind:'behavior', controls:['y'], assertions:1, error:'failed'},
    ]}]);
    assert.deepEqual(result.controls,{registered:3, attempted:2, inPassingCases:1, inPassingBehaviors:1});
    assert.deepEqual(result.untouched,[{id:'z',reason:'disabled'}]);
    assert.equal(result.failed, 1);
});
