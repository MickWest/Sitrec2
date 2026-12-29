import {createRequire} from 'node:module';
import {statSync} from 'node:fs';
import * as playwright from 'playwright';
import {PNG} from 'pngjs';

const require = createRequire(import.meta.url);
// Terrarium encodes zero metres as (128,0,0). No remote tile or key needed.
function tile(rgb) {
    const image = new PNG({width: 256, height: 256});
    image.data.fill(Buffer.from([...rgb, 255]));
    return PNG.sync.write(image);
}
const tiles = {height: tile([128,0,0]), map: tile([91,111,83])};
export function localBase(input) {
    if (!input) input = 'https://local.metabunk.org/' + require('../../../config/config-install').buildFolder + '/';
    const u = new URL(input);
    const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname);
    if (!(loopback && ['http:', 'https:'].includes(u.protocol) || u.origin === 'https://local.metabunk.org') ||
        u.username || u.password || u.search || u.hash) throw Error('Menu tests require a local preview URL');
    return u.href.replace(/\/?$/, '/');
}

export async function launch() {
    const args = ['--mute-audio', '--hide-scrollbars'];
    if (process.platform === 'darwin') {
        const guard = require('../../../private/probes/SafeHeadlessBrowser.cjs');
        return guard.launchHeadless(playwright, {args: [...args, '--enable-gpu', '--use-angle=metal']});
    }
    return playwright.chromium.launch({headless: true, args});
}

// webpack.common.js offers the download only when the source ZIP exists.
// A clean checkout normally omits it. Check the served artifact separately
// from the UI, using the preview's normal browser certificate store.
export async function bridgePackaged(page, base, sourceExists) {
    const url = new URL('tools/SitrecBridge/dist/SitrecBridge.zip', base).href;
    const {status, type, length} = await page.evaluate(async address => {
        const response = await fetch(address, {
            method: 'HEAD', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000)
        });
        return {status: response.status, type: response.headers.get('content-type'), length: response.headers.get('content-length')};
    }, url);
    if (status !== 200 && status !== 404) throw Error('Bridge ZIP check returned HTTP ' + status);
    const present = status === 200;
    if (present && (/^text\/html/i.test(type) || length === '0')) throw Error('Invalid Bridge ZIP response');
    if (sourceExists !== undefined && sourceExists !== present) {
        throw Error('Served Bridge ZIP differs from the checkout. Rebuild the local preview.');
    }
    return present;
}

// Restrict requests at the context boundary, including popups, workers and navigations.
// The isolated test account is read only. Preference writes stay in this context.
export function routeKind(base, address, method, navigation) {
    const url = new URL(address);
    if (method === 'GET' && !navigation) {
        if (url.hostname === 's3.amazonaws.com' && url.pathname.startsWith('/elevation-tiles-prod/terrarium/')) return 'height';
        if (url.hostname === 'services.arcgisonline.com') return 'map';
        if (url.hostname === 'openrouter.ai' && url.pathname.endsWith('/models')) return 'models';
    }
    if (url.origin !== new URL(base).origin || !url.href.startsWith(base)) return 'blocked';
    if (navigation && url.href !== base + '?action=new') return 'blocked';
    const file = url.pathname.split('/').pop();
    if (file === 'settings.php') return 'settings';
    if (['uilog.php','inputlog.php','record_visit.php','tile_usage.php'].includes(file)) return 'telemetry';
    if (method !== 'GET' && method !== 'HEAD') return 'blocked';
    if (file === 'config_paths.php' && url.search === '?FETCH_CONFIG') return 'allow';
    if (file === 'rehost.php' && url.searchParams.get('getuser') === '1' &&
        [...url.searchParams.keys()].every(k => ['getuser', 'testUserID'].includes(k))) return 'allow';
    if (file === 'getsitches.php' && !url.search) return 'allow';
    if (file === 'chatbot.php' && url.searchParams.has('fetchModels')) return 'models';
    if (file === 'getsitches.php' || file === 'metadata.php') return 'empty';
    if (/\.php/i.test(decodeURIComponent(url.pathname))) return 'blocked';
    return 'allow';
}

export async function openPage(browser, base, locale, result) {
    const context = await browser.newContext({viewport: {width: 1920, height: 1080}, acceptDownloads: false,
        locale: 'en-US', serviceWorkers: 'block'});
    const page = await context.newPage();
    await context.addInitScript(({lang, origin}) => {
        if (window.top === window && location.origin === origin) localStorage.setItem('sitrec-language', lang);
    }, {lang: locale, origin: new URL(base).origin});
    const error = message => {
        message = String(message).replace(/https?:\/\/[^\s)]+/g, '[url]').slice(0, 300);
        if (!result.errors.includes(message) && result.errors.length < 20) result.errors.push(message);
    };
    page.on('pageerror', e => error(e.message));
    page.on('crash', () => error('Page crashed'));
    page.on('dialog', async d => { error('Unexpected ' + d.type()); await d.dismiss(); });
    page.on('download', d => { error('Unexpected download'); d.cancel().catch(() => {}); });
    context.on('page', p => { error('Unexpected popup'); p.close().catch(() => {}); });
    page.on('console', m => {
        if (m.text().includes('ASSERT:')) error(m.text());
        else if (m.type() === 'error' && !m.text().includes('Failed to load resource')) {
            if (result.console.length < 12) result.console.push(m.text().replace(/https?:\/\/\S+/g, '[url]').slice(0, 220));
        }
    });
    await context.routeWebSocket('**/*', socket => socket.close());
    let settings = {};
    await context.route('**/*', route => {
        const req = route.request(), url = new URL(req.url());
        const action = routeKind(base, req.url(), req.method(), req.isNavigationRequest());
        if (action === 'allow') return route.continue();
        if (action === 'models') return route.fulfill({json: {models: [], data: []}});
        if (Object.hasOwn(tiles, action)) return route.fulfill({contentType: 'image/png', body: tiles[action]});
        if (action === 'settings') {
            if (req.method() === 'POST') {
                settings = req.postDataJSON()?.settings || {};
                // Match settings.php's rejection of the client's unknown-field sentinel.
                delete settings.stripthis;
            }
            return route.fulfill({json: {success: true, settings}});
        }
        if (action === 'telemetry' || action === 'empty') return route.fulfill({json: []});
        const key = req.method() + ' ' + url.hostname + '/' + url.pathname.split('/').pop();
        result.blocked[key] = (result.blocked[key] || 0) + 1;
        if (!['GET','HEAD'].includes(req.method()) || req.isNavigationRequest()) error('Blocked ' + key);
        return route.abort();
    });
    await page.goto(base + '?action=new', {waitUntil: 'load', timeout: 30000});
    await page.waitForFunction(() => window.SITREC_OBJECTS_READY?.allReady && !Globals.deserializing &&
        !Globals.parsing && !Globals.pendingActions && window.ViewMan?.list?.mainView?.data?.renderer?.info.render.frame > 0 &&
        window.guiMenus?.view?.controllers.some(c => c.property === 'fov') &&
        window.guiMenus?.showhide?.controllersRecursive().some(c => c.object?.id === 'lookView' && c.property === 'visible'),
    undefined, {timeout: 20000});
    result.language = await page.evaluate(() => ({browser: navigator.language, app: Globals.settings.language}));
    if (result.language.browser !== 'en-US' || result.language.app !== locale) throw Error('Wrong language in fixture');
    result.build = await page.evaluate(async () => {
        const manifest = await (await fetch('app-entry.json')).json();
        if (!manifest.build?.id || !manifest.scripts?.every(s =>
            [...document.scripts].some(el => el.src.endsWith('/' + s)) ||
            performance.getEntriesByType('resource').some(e => e.name.endsWith('/' + s)))) {
            throw Error('Loaded scripts differ from the current build manifest');
        }
        return manifest.build.id;
    });
    if (result.fixture === 'controls' || result.fixture === 'core') {
        const here = await page.evaluate(() => window.__sitrecBuildDir) === process.cwd();
        const source = new URL('../../../tools/SitrecBridge/dist/SitrecBridge.zip', import.meta.url);
        const exists = here ? !!statSync(source, {throwIfNoEntry: false})?.isFile() : undefined;
        result.bridgePackaged = await bridgePackaged(page, base, exists);
    }
    return page;
}
