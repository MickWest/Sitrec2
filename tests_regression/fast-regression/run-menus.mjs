#!/usr/bin/env node
// The interaction sibling of run-scenarios.mjs. Never pin a frame or set regression=1.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {launch, localBase, openPage} from './menus/browser.mjs';
import {install} from './menus/driver.mjs';
import {checkCases, summarize} from './menus/report.mjs';

const suites = {
    core: ['core','behavior','editors','files'],
    scene: ['scene'],
    video: ['roundtrips','video'],
    spanish: ['video'],
    controls: ['roundtrips','controls']
};
const args = process.argv.slice(2);
// Keep development and signed-build results independent of the initial ship check.
const early = args.includes('--early');
const arg = name => args.find(a => a.startsWith('--' + name + '='))?.split('=').slice(1).join('=');
const base = localBase(arg('base') || process.env.SITREC_REGRESS_BASE);
const selection = arg('only')?.split(',') ?? Object.keys(suites);
if ((early && arg('only')) || args.some(a => a !== '--early' && !/^--(only|base)=.+/.test(a)) || selection.some(k => !Object.hasOwn(suites,k)) ||
    new Set(selection).size !== selection.length) throw Error('Use --only=' + Object.keys(suites).join(',') + ' or --base=<local preview>');
const output = new URL('./output/', import.meta.url);
const required = JSON.parse(readFileSync(new URL('./menus/required.json', import.meta.url)));
if (Object.keys(required).join() !== Object.keys(suites).join()) throw Error('Menu fixture list changed');
const start = performance.now();
const report = {at: new Date().toISOString(), selection, fixtures: []};
const elapsed = since => Math.round(performance.now() - since);

async function run(browser, fixture) {
    const modules = await Promise.all(suites[fixture].map(async name => {
        const fn = (await import('./menus/' + name + '.mjs'))[name];
        if (typeof fn !== 'function') throw Error('Missing suite ' + name);
        return fn;
    }));
    const result = {fixture, cases: [], errors: [], console: [], blocked: {}};
    report.fixtures.push(result);
    const load = performance.now();
    let timer;
    try {
        const locale = fixture === 'spanish' ? 'es' : 'en';
        const page = await openPage(browser, base, locale, result);
        result.loadMs = elapsed(load);
        const warm = performance.now();
        const execute = async () => {
            const plan = ['controls', 'video'].includes(fixture) ?
                JSON.parse(readFileSync(new URL('./menus/inventory.json', import.meta.url), 'utf8')) : null;
            if (plan) plan.bridgePackaged = result.bridgePackaged;
            const driver = await page.evaluateHandle(install, {locale, fixture, plan});
            for (const fn of modules) await page.evaluate(fn, driver);
            await page.evaluate(h => h.frames(3), driver);
            result.warmMs = elapsed(warm);
            Object.assign(result, await page.evaluate(h => ({cases: h.cases, snapshots: h.snapshots}), driver));
            checkCases(result, required[fixture], plan);
        };
        await Promise.race([execute(), new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('Fixture exceeded 60 seconds')), 60000);
        })]);
        if (!result.cases.length) throw Error('No cases ran');
    } catch (error) {
        result.errors.push(error.message.slice(0, 600));
    } finally {
        clearTimeout(timer);
        await Promise.all(browser.contexts().map(c => c.close()));
    }
    const failures = result.cases.filter(row => row.error);
    console.log(fixture, result.loadMs, 'ms load,', result.warmMs, 'ms in app,', result.cases.length, 'cases,', failures.length, 'failed');
    for (const item of failures) console.error('  FAIL', fixture, item.id, item.error);
    for (const err of result.errors) console.error('  ERROR', fixture, err);
    for (const err of result.console) console.error('  CONSOLE', fixture, err);
    if (Object.keys(result.blocked).length) console.log('  blocked',Object.entries(result.blocked).slice(0, 5));
    if (failures.length || result.errors.length || result.console.length) process.exitCode = 1;
}
const browser = await launch();
report.launchMs = elapsed(start);
try {
    for (const id of selection) await run(browser, id);
    if (new Set(report.fixtures.map(f => f.build).filter(Boolean)).size > 1) throw Error('Build changed during the run');
} catch (error) {
    report.error = error.message;
    throw error;
} finally {
    await browser.close();
    report.totalMs = elapsed(start);
    const s = report.summary = summarize(report.fixtures);
    report.passed = !report.error && !s.errors && !s.failed && report.fixtures.length === selection.length;
    if (!report.passed) process.exitCode = 1;
    console.log(report.passed ? 'PASS' : 'FAIL', s.cases, 'cases,', s.assertions, 'successful assertions,',
        s.inAppMs, 'ms in app,', s.loadMs, 'ms loading');
    if (s.controls) console.log('Distinct controls in passing cases:', s.controls.inPassingCases,
        'of', s.controls.registered, 'in', Object.keys(s.menus).length, 'menus');
    mkdirSync(output, {recursive: true});
    const file = new URL(early ? 'early-menus.json' : 'menus.json',output);
    writeFileSync(file,JSON.stringify(report,null,2));
    console.log('Elapsed',report.totalMs,'ms. Report:',fileURLToPath(file));
}
