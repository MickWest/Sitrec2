/** @jest-environment jsdom */
// The start screen shows the sitch templates, and a sitch opened from a template
// does not get the template's name. The server side of the template list is in
// sitchTemplateEndpoints.test.js, and the save guard is in sitchTemplateSave.test.js.
jest.mock('../src/configUtils', () => ({
    isAdmin: jest.fn(() => false),
    SITREC_APP: 'https://example.test/',
    SITREC_SHARE_APP: 'https://example.test/',
    SITREC_SERVER: 'https://example.test/sitrecServer/',
}));
jest.mock('../src/showError', () => ({showConfirm: jest.fn(), showError: jest.fn(), showPrompt: jest.fn()}));
jest.mock('../src/DragDropHandler', () => ({DragDropHandler: {}}));
jest.mock('../src/WarGovUFOUtils', () => ({extractWarGovPRCode: text => text === 'PR050' ? text : null}));

import fs from 'node:fs';
import path from 'node:path';
import {parse} from '@babel/parser';
import {CSitchBrowser} from '../src/CSitchBrowser';
import {forgetBundledTemplateIndex} from '../src/BundledTemplateFiles';
import {Globals} from '../src/Globals';
import {isAdmin} from '../src/configUtils';
import {showError} from '../src/showError';

const USER = 42;
const ADMIN_USER = 1;

// The server's global list. "Video" is another user's sitch. "Flares" is the user's own.
const GLOBAL_TEMPLATES = [
    {name: 'Video', userID: ADMIN_USER, screenshotUrl: 'https://example.test/video.jpg', date: '2026-01-05 00:00:00'},
    {name: 'Flares', userID: USER, screenshotUrl: null, date: '2026-01-03 00:00:00'},
];
const OWN_SITCHES = [
    ['Normal', '2026-01-01 00:00:00', null],
    ['Flares', '2026-01-03 00:00:00', null],
    ['Zulu Local', '2026-01-04 00:00:00', null],
    ['Alpha Local', '2026-01-04 00:00:00', null],
];
const OWN_METADATA = {
    labels: [],
    sitchLabels: {'Zulu Local': ['Local Template'], 'Alpha Local': ['Local Template']},
    screenshotVersions: {},
};

const json = (body, status = 200) => ({ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(body))});

let posts, fileManager, previousUserID, previousFetch;

// Opens the browser with the real show(), and resolves when the overlay is up.
// The default is the open() call of the start (index.js). `fromFileMenu` is
// File > New Sitch from Template instead, and `fromFileOpen` is File > Server > Open.
async function openBrowser({screen = 'templates', fromFileMenu = false, fromFileOpen = false, hideCancelButton = false,
                               globalTemplates = GLOBAL_TEMPLATES, metadata = OWN_METADATA,
                               ownSitches = OWN_SITCHES, postResult = async () => json({success: true}),
                               bundled = {format: 1, sitches: []}} = {}) {
    global.fetch = jest.fn(async (url, options = {}) => {
        if (options.method === 'POST') {
            posts.push(JSON.parse(options.body));
            return postResult();
        }
        if (url.includes('bundled-templates/templates.json')) return json(bundled);
        if (url.includes('getsitches.php')) return json(ownSitches);
        if (url.includes('metadata.php?featured')) return json({sitches: []});
        if (url.includes('metadata.php?templates')) return json({sitches: globalTemplates});
        if (url.includes('metadata.php')) return json(metadata);
        throw new Error(`unexpected fetch ${url}`);
    });
    const browser = new CSitchBrowser(fileManager);
    await new Promise(resolve => {
        const show = browser.show.bind(browser);
        browser.show = () => { show(); resolve(); };
        if (fromFileMenu) browser.openTemplateScreen();
        else if (fromFileOpen) browser.openBrowseScreen();
        else browser.open({screen, browseIfNoTemplates: true, hideCancelButton});
    });
    return browser;
}

const NO_TEMPLATES = {globalTemplates: [], metadata: {labels: [], sitchLabels: {}}};

// The address of the page, without the origin. setAddress changes it with no navigation.
const address = () => window.location.pathname + window.location.search;
const setAddress = (pathAndSearch) => window.history.replaceState(null, '', pathAndSearch);
const SITCH_ADDRESS = '/sitrec/?custom=42/Normal/20260101_000000.js';

const key = (name, userID = USER) => `${userID}:${name}`;
const cardNames = (section) => [...document.querySelectorAll(`[data-template-section="${section}"] [data-template-card]`)]
    .map(card => card.title);
const card = (name) => [...document.querySelectorAll('[data-template-card]')].find(element => element.title === name);
const button = (text) => [...document.querySelectorAll('button')].find(element => element.textContent === text);
const onStartScreen = () => !!document.querySelector('[data-template-screen]');

test('failed library reads keep the available lists, protect featured edits and support retry', async () => {
    const browser = await openBrowser({fromFileOpen: true});
    const normalFetch = global.fetch;
    isAdmin.mockReturnValue(true);
    global.fetch = jest.fn((url, options) =>
        url.includes('getsitches.php') || url.includes('?featured')
            ? Promise.resolve(json({}, 503)) : normalFetch(url, options));
    await browser.fetchFromServer();
    expect(browser.overlay.querySelector('[role=status]').textContent).toContain('saved sitches');
    expect(browser.filtered.some(item => item.name === 'Video')).toBe(true);
    browser._addLabelToSitches([key('Video', ADMIN_USER)], 'Featured');
    expect(posts).toEqual([]);
    expect(showError).toHaveBeenCalled();
    global.fetch = normalFetch;
    const retry = jest.spyOn(browser, 'fetchFromServer');
    button('Retry').click();
    await retry.mock.results[0].value;
    expect(browser.overlay.querySelector('[role=status]')).toBeNull();
    expect(browser.filtered.some(item => item.name === 'Normal')).toBe(true);
    const pending = browser.fetchFromServer();
    browser.close();
    await pending;
    expect(browser.overlay).toBeNull();
});

test('filtering away a selection clears its actions and leaves the scene keyboard alone', async () => {
    const browser = await openBrowser({fromFileOpen: true});
    const row = browser.overlay.querySelector('[data-input-recording-path="Sitch browser/Normal"]');
    row.click();
    expect(browser.selection.has(key('Normal'))).toBe(true);
    const input = browser.overlay.querySelector('input[placeholder]');
    input.value = 'no matching saved scene';
    input.dispatchEvent(new Event('input'));
    expect(browser.filtered).toHaveLength(0);
    expect(browser.selectedKey).toBeNull();
    expect(browser.selection.size).toBe(0);
    const sceneKey = jest.fn();
    document.addEventListener('keydown', sceneKey);
    try {
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        browser.overlay.dispatchEvent(new KeyboardEvent('keydown', {key: 'Delete', bubbles: true}));
        expect(fileManager.loadSavedFile).not.toHaveBeenCalled();
        expect(posts).toEqual([]);
        expect(sceneKey).not.toHaveBeenCalled();
        expect(browser.overlay.isConnected).toBe(true);
    } finally {
        document.removeEventListener('keydown', sceneKey);
        browser.close();
    }
});

test('switching to the list drops a focused thumbnail-only search action', async () => {
    const browser = await openBrowser({fromFileOpen: true});
    const input = browser.overlay.querySelector('input[placeholder]');
    input.value = 'PR050';
    input.dispatchEvent(new Event('input'));
    browser.overlay.querySelector('[title="Open UAP case PR050"]').click();
    expect(browser.selectedKey).toBeTruthy();
    browser._listLink.click();
    expect(browser.selectedKey).toBeNull();
    expect(browser._firstTileKey()).toBeNull();
    browser.close();
});

beforeEach(() => {
    posts = [];
    fileManager = {loadSavedFile: jest.fn(), loadBundledTemplate: jest.fn(), refreshVersions: jest.fn(), userSaves: []};
    // The main site: saves go to S3, so it shows its own global templates and no bundled ones.
    // The tests of the other deployments ("bundled templates" below) change this.
    process.env.SAVE_TO_S3 = 'true';
    delete process.env.SAVE_TO_SERVER;
    forgetBundledTemplateIndex();
    previousUserID = Globals.userID;
    previousFetch = global.fetch;
    Globals.userID = USER;
    isAdmin.mockReturnValue(false);
    showError.mockReset();
    global.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
    setAddress('/');
    document.body.innerHTML = '';
    delete process.env.SAVE_TO_S3;
    delete process.env.SAVE_TO_SERVER;
    Globals.userID = previousUserID;
    global.fetch = previousFetch;
    jest.restoreAllMocks();
});

test('import on the start and browse screens keeps the overlay available to receive the chosen files', async () => {
    fileManager.importMedia = jest.fn();
    const browser = await openBrowser();
    button('Import Video / Photo').click();
    expect(fileManager.importMedia).toHaveBeenCalledTimes(1);
    expect(onStartScreen()).toBe(true);
    button('Browse Sitches').click();
    button('Import Video / Photo').click();
    expect(fileManager.importMedia).toHaveBeenCalledTimes(2);
    expect(browser.overlay.isConnected).toBe(true);
    browser.close();
});

test.each(['list', 'thumbnails'])('touch actions in %s preserve selection and open without a double tap', async mode => {
    const browser = await openBrowser({fromFileOpen: true});
    if (mode === 'list') browser._listLink.click();
    const row = browser.overlay.querySelector('[data-input-recording-path="Sitch browser/Normal"]');
    const start = Object.assign(new MouseEvent('pointerdown', {bubbles: true}), {pointerType: 'touch'});
    row.dispatchEvent(start);
    document.dispatchEvent(new MouseEvent('pointermove', {clientY: 80}));
    expect(browser._dragGhost).toBeFalsy();
    row.querySelector('[aria-label="Actions for Normal"]').click();
    expect(browser.selection.has(key("Normal"))).toBe(true);
    expect(browser._contextMenu.isConnected).toBe(true);
    expect(fileManager.loadSavedFile).not.toHaveBeenCalled();
    browser._hideContextMenu();
    row.querySelector('[aria-label="Open Normal"]').click();
    expect(fileManager.loadSavedFile.mock.calls.map(args => args[0])).toEqual(['Normal']);
    expect(browser.overlay).toBeNull();
});

describe('returning from login', () => {
    // Run the real file manager methods without loading the renderer or its workers.
    const source = fs.readFileSync(path.join(__dirname, '../src/CFileManager.js'), 'utf8');
    const manager = parse(source, {sourceType: 'module'}).program.body
        .find(node => node.declaration?.id?.name === 'CFileManager').declaration;
    const methods = manager.body.body.filter(node => ['loginServer', 'loginAttempt'].includes(node.key?.name))
        .map(node => source.slice(node.start, node.end)).join('\n');
    let check, popup, channel;
    const nativeChannel = window.BroadcastChannel;
    const focus = () => window.dispatchEvent(new Event('focus'));
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));

    beforeEach(() => {
        Globals.userID = 0;
        popup = {closed: false};
        channel = {close: jest.fn()};
        window.BroadcastChannel = jest.fn(() => channel);
        jest.spyOn(window, 'open').mockReturnValue(popup);
        check = jest.fn().mockResolvedValue(undefined);
        const Login = new Function('Globals', 'asyncCheckLogin', 'getEffectiveUserID', 'SITREC_SHARE_APP', 'showError', 't',
            `return class {${methods}}`)(Globals, check, () => Globals.userID, 'https://example.test/', showError, key => key);
        Object.assign(fileManager, {
            loginServer: Login.prototype.loginServer, loginAttempt: Login.prototype.loginAttempt,
            loginButton: {hide: jest.fn()}, addServerButtons: jest.fn(),
        });
    });
    afterEach(() => {
        fileManager._pendingLogin?.abort();
        if (nativeChannel) window.BroadcastChannel = nativeChannel;
        else delete window.BroadcastChannel;
    });

    async function startLogin(browser) {
        fileManager.sitchBrowser = browser;
        const refresh = jest.spyOn(browser, 'fetchFromServer');
        button('Login').click();
        await settle();
        expect(browser.overlay?.isConnected).toBe(true);
        return refresh;
    }

    test('the default template picker stays open and loads personal templates once', async () => {
        const browser = await openBrowser({hideCancelButton: true});
        const refresh = await startLogin(browser);
        expect(onStartScreen()).toBe(true);
        expect(window.open).toHaveBeenCalledTimes(1);
        Globals.userID = USER;
        focus();
        await settle();
        focus();
        await settle();
        expect(check).toHaveBeenCalledTimes(2);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(fileManager.addServerButtons).toHaveBeenCalledWith({refreshSaves: false});
        expect(fileManager.userSaves).toContain('Normal');
        expect(cardNames('My Templates')).toEqual(['Alpha Local', 'Zulu Local']);
        expect(button('Login')).toBeUndefined();
        expect(button('Cancel')).toBeUndefined();
        expect(address()).toBe('/');
        button('Browse Sitches').click();
        expect(browser.activeLabel).toBeNull();
        expect(browser.filtered.some(item => item.name === 'Normal')).toBe(true);
    });

    test('a background login during a guest check waits for confirmation from the server', async () => {
        const browser = await openBrowser();
        const refresh = await startLogin(browser);
        expect(window.BroadcastChannel).toHaveBeenCalledWith('sitrec-auth');
        let finishGuest;
        check.mockImplementationOnce(() => new Promise(resolve => { finishGuest = resolve; }))
            .mockImplementationOnce(async () => { Globals.userID = USER; });
        focus();
        channel.onmessage({data: 'login'});
        expect(check).toHaveBeenCalledTimes(2);
        expect(refresh).not.toHaveBeenCalled();
        popup.closed = true;
        finishGuest();
        await settle();
        expect(check).toHaveBeenCalledTimes(3);
        expect(channel.close).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(cardNames('My Templates')).toHaveLength(2);
    });

    test('a blocked popup or failed check leaves Login available on the template screen', async () => {
        const browser = await openBrowser();
        window.open.mockReturnValueOnce(null);
        const refresh = await startLogin(browser);
        check.mockRejectedValueOnce(new Error('unavailable'));
        button('Login').click();
        await settle();
        expect(showError).toHaveBeenCalledTimes(1);
        expect(refresh).not.toHaveBeenCalled();
        expect(onStartScreen()).toBe(true);
        expect(button('Login')).toBeDefined();
    });

    test('Browse retains its search, view, label and original scene address', async () => {
        setAddress(SITCH_ADDRESS);
        const browser = await openBrowser({fromFileOpen: true});
        browser._listLink.click();
        const input = browser.overlay.querySelector('input[placeholder]');
        input.value = 'Video';
        input.dispatchEvent(new Event('input'));
        const refresh = await startLogin(browser);
        Globals.userID = USER;
        focus();
        await settle();
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(browser.screen).toBe('browse');
        expect(browser.viewMode).toBe('list');
        expect(browser.activeLabel).toBe('Featured');
        expect(browser.overlay.querySelector('input[placeholder]').value).toBe('Video');
        expect(button('Login')).toBeUndefined();
        expect(address()).toBe('/sitrec/?action=browse');
        button('Cancel').click();
        expect(address()).toBe(SITCH_ADDRESS);
    });

    test('closing the popup leaves the guest picker usable and a retry follows the current screen', async () => {
        const browser = await openBrowser();
        const refresh = await startLogin(browser);
        popup.closed = true;
        focus();
        await settle();
        expect(onStartScreen()).toBe(true);
        expect(refresh).not.toHaveBeenCalled();
        popup.closed = false;
        button('Login').click();
        await settle();
        button('Browse Sitches').click();
        Globals.userID = USER;
        focus();
        await settle();
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(browser.screen).toBe('browse');
        expect(button('Login')).toBeUndefined();
        expect(address()).toBe('/?action=browse');
    });

    test('loading a template during login leaves the chosen scene open', async () => {
        const browser = await openBrowser();
        const refresh = await startLogin(browser);
        card('Video').click();
        Globals.userID = USER;
        focus();
        await settle();
        expect(fileManager.loadSavedFile).toHaveBeenCalledTimes(1);
        expect(browser.overlay).toBeNull();
        expect(refresh).not.toHaveBeenCalled();
        expect(fileManager.addServerButtons).toHaveBeenCalledWith({refreshSaves: true});
    });

    test('login from a scene leaves it alone, even if the session is already active', async () => {
        setAddress(SITCH_ADDRESS);
        Globals.userID = USER;
        await fileManager.loginServer();
        expect(window.open).not.toHaveBeenCalled();
        expect(fileManager.addServerButtons).toHaveBeenCalledWith({refreshSaves: true});
        expect(address()).toBe(SITCH_ADDRESS);
        expect(fileManager.loadSavedFile).not.toHaveBeenCalled();
    });
});

describe('the start screen', () => {
    test('shows the global templates in the order of the server, then the local templates by name', async () => {
        await openBrowser();

        expect(onStartScreen()).toBe(true);
        expect(cardNames('Global Templates')).toEqual(['Video', 'Flares']);
        expect(cardNames('My Templates')).toEqual(['Alpha Local', 'Zulu Local']);
    });

    test('a click on a template of a different user opens it as a template from that user', async () => {
        const browser = await openBrowser();

        card('Video').click();

        expect(fileManager.loadSavedFile).toHaveBeenCalledWith('Video', ADMIN_USER, {asTemplate: true});
        expect(browser.overlay).toBeNull();
    });

    // Two users can each have a global template with the same name. An example is a template
    // made in a local build (user 99999999) and made again on the main site (user 1).
    describe('global templates with the same name', () => {
        const LOCAL_BUILD_USER = 99999999;
        const SAME_NAME = [
            {name: 'Star Tracker', userID: LOCAL_BUILD_USER, screenshotUrl: null, date: '2026-01-06 00:00:00'},
            {name: 'Star Tracker', userID: ADMIN_USER, screenshotUrl: null, date: '2026-01-07 00:00:00'},
            {name: 'Default', userID: LOCAL_BUILD_USER, screenshotUrl: null, date: '2026-01-09 00:00:00'},
            {name: 'Default', userID: ADMIN_USER, screenshotUrl: null, date: '2026-01-08 00:00:00'},
            {name: 'Flares', userID: USER, screenshotUrl: null, date: '2026-01-03 00:00:00'},
        ];

        test('shows one card for each name', async () => {
            await openBrowser({globalTemplates: SAME_NAME});

            expect(cardNames('Global Templates')).toEqual(['Star Tracker', 'Default', 'Flares']);
        });

        test('the card opens the template with the most recent save, from each owner', async () => {
            await openBrowser({globalTemplates: SAME_NAME});
            card('Star Tracker').click();
            expect(fileManager.loadSavedFile).toHaveBeenLastCalledWith('Star Tracker', ADMIN_USER, {asTemplate: true});

            document.body.innerHTML = '';
            await openBrowser({globalTemplates: SAME_NAME});
            card('Default').click();
            expect(fileManager.loadSavedFile).toHaveBeenLastCalledWith('Default', LOCAL_BUILD_USER, {asTemplate: true});
        });

        test('the sitch browser still has each entry, so an administrator can remove one', async () => {
            const browser = await openBrowser({globalTemplates: SAME_NAME});

            expect(browser._templatesWithLabel('Global Template').map(sitch => sitch.ownerUserID))
                .toEqual([LOCAL_BUILD_USER, ADMIN_USER, LOCAL_BUILD_USER, ADMIN_USER, USER]);
        });

        test('with the same save time, or with no date, the first entry of the list stays', () => {
            const {latestTemplateOfEachName} = require('../src/SitchTemplates');
            const sameTime = [{name: 'Video', userID: 7, date: '2026-01-05 00:00:00'}, {name: 'Video', userID: 8, date: '2026-01-05 00:00:00'}];
            const noDate = [{name: 'Video', userID: 7}, {name: 'Video', userID: 8}];
            const oneDate = [{name: 'Video', userID: 7}, {name: 'Video', userID: 8, date: '2026-01-05 00:00:00'}];

            expect(latestTemplateOfEachName(sameTime)).toEqual([sameTime[0]]);
            expect(latestTemplateOfEachName(noDate)).toEqual([noDate[0]]);
            expect(latestTemplateOfEachName(oneDate)).toEqual([oneDate[1]]);
        });
    });

    test('a click on one of the user\'s own templates opens it as a template', async () => {
        await openBrowser();

        card('Zulu Local').click();

        expect(fileManager.loadSavedFile).toHaveBeenCalledWith('Zulu Local', null, {asTemplate: true});
    });

    test('a user with no login sees the global templates only, and can log in', async () => {
        Globals.userID = 0;
        fileManager.loginServer = jest.fn();
        await openBrowser();

        expect(cardNames('Global Templates')).toEqual(['Video', 'Flares']);
        expect(document.querySelector('[data-template-section="My Templates"]')).toBeNull();
        button('Login').click();
        expect(fileManager.loginServer).toHaveBeenCalledTimes(1);
    });

    test('a deleted template does not show', async () => {
        await openBrowser({metadata: {...OWN_METADATA, sitchLabels: {'Zulu Local': ['Local Template', 'Deleted'], 'Alpha Local': ['Local Template'], Flares: ['Deleted']}}});

        expect(cardNames('Global Templates')).toEqual(['Video']);
        expect(cardNames('My Templates')).toEqual(['Alpha Local']);
    });

    test('a sitch with the two template labels shows one time', async () => {
        await openBrowser({metadata: {...OWN_METADATA, sitchLabels: {Flares: ['Local Template']}}});

        expect(cardNames('Global Templates')).toEqual(['Video', 'Flares']);
        expect(document.querySelector('[data-template-section="My Templates"]')).toBeNull();
    });

    test('with no template, the sitch browser is the start screen', async () => {
        const browser = await openBrowser(NO_TEMPLATES);

        expect(onStartScreen()).toBe(false);
        expect(browser.screen).toBe('browse');
        expect(button('New Sitch')).toBeTruthy();
        expect(button('Templates')).toBeUndefined();
    });

    test('"Browse Sitches" shows the sitch browser, and its "Templates" button comes back', async () => {
        await openBrowser();
        const fetchCount = global.fetch.mock.calls.length;

        button('Browse Sitches').click();
        expect(onStartScreen()).toBe(false);
        expect(document.querySelectorAll('[data-sitch-card]').length).toBe(5);  // 4 own sitches + "Video"

        button('Templates').click();
        expect(onStartScreen()).toBe(true);
        // The two screens use the same data: no second request to the server.
        expect(global.fetch.mock.calls.length).toBe(fetchCount);
    });

    test('File > Open shows the sitch browser, not the start screen', async () => {
        await openBrowser({fromFileOpen: true});

        expect(onStartScreen()).toBe(false);
    });
});

describe('the address of the sitch browser (?action=browse)', () => {
    test('"Browse Sitches" sets the address, and "Templates" puts the address back', async () => {
        setAddress('/sitrec/');
        await openBrowser();
        expect(address()).toBe('/sitrec/');
        const historyLength = window.history.length;

        button('Browse Sitches').click();
        expect(onStartScreen()).toBe(false);
        expect(address()).toBe('/sitrec/?action=browse');

        button('Templates').click();
        expect(onStartScreen()).toBe(true);
        expect(address()).toBe('/sitrec/');
        // The address changed in place: no new entry for the Back button.
        expect(window.history.length).toBe(historyLength);
    });

    test('File > Open sets the address, and Cancel puts the address of the open sitch back', async () => {
        setAddress(SITCH_ADDRESS);
        const browser = await openBrowser({fromFileOpen: true});
        expect(address()).toBe('/sitrec/?action=browse');

        button('Cancel').click();

        expect(browser.overlay).toBeNull();
        expect(address()).toBe(SITCH_ADDRESS);
    });

    test('File > Open with the template screen open changes the screen and the address', async () => {
        setAddress('/sitrec/');
        const browser = await openBrowser();
        const fetchCount = global.fetch.mock.calls.length;

        browser.openBrowseScreen();

        expect(onStartScreen()).toBe(false);
        expect(address()).toBe('/sitrec/?action=browse');
        expect(global.fetch.mock.calls.length).toBe(fetchCount);
    });

    test('File > New Sitch from Template with the sitch browser open puts the address back', async () => {
        setAddress(SITCH_ADDRESS);
        const browser = await openBrowser({fromFileOpen: true});

        browser.openTemplateScreen();

        expect(onStartScreen()).toBe(true);
        expect(address()).toBe(SITCH_ADDRESS);
    });

    test('a start at ?action=browse shows the sitch browser, and "Templates" goes to the address with no action', async () => {
        setAddress('/sitrec/?action=browse');
        await openBrowser({screen: 'browse'});  // index.js: startScreenForAction("browse")

        expect(onStartScreen()).toBe(false);
        expect(address()).toBe('/sitrec/?action=browse');

        button('Templates').click();
        expect(onStartScreen()).toBe(true);
        expect(address()).toBe('/sitrec/');
    });

    test('a sitch opened from the sitch browser does not keep the browse address', async () => {
        setAddress('/sitrec/');
        await openBrowser();
        button('Browse Sitches').click();

        document.querySelector('[data-sitch-card]').dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));

        // The load sets the address of the sitch later. Until then it is the address from before.
        expect(fileManager.loadSavedFile).toHaveBeenCalledTimes(1);
        expect(address()).toBe('/sitrec/');
    });

    test('a start with no template shows the sitch browser and does not change the address', async () => {
        setAddress('/sitrec/');
        await openBrowser(NO_TEMPLATES);

        expect(onStartScreen()).toBe(false);
        expect(address()).toBe('/sitrec/');
    });

    test('an address that a save set while the sitch browser was open stays after Cancel', async () => {
        setAddress(SITCH_ADDRESS);
        const browser = await openBrowser({fromFileOpen: true});
        const savedAddress = '/sitrec/?custom=42/Normal/20260202_000000.js';
        window.history.pushState({}, null, savedAddress);  // as a save does

        browser.close();

        expect(address()).toBe(savedAddress);
    });
});

describe('sort order, and the bundled templates of an installation with no S3', () => {
    const BUNDLED = {format: 1, sitches: [
        {name: 'Star Tracker', userID: 99999999, date: '2026-01-02 00:00:00', sortOrder: 150,
            sitch: 'aaaaaaaaaaaaaaaa.json', screenshot: 'cccccccccccccccc.jpg'},
        {name: 'Video', userID: 99999999, date: '2026-01-02 00:00:00', sortOrder: 10,
            sitch: 'bbbbbbbbbbbbbbbb.json', screenshot: null},
    ]};
    const urls = () => global.fetch.mock.calls.map(([url]) => url);

    test('the start screen shows the global templates in sort order, not in the order of the list', async () => {
        await openBrowser({globalTemplates: [{...GLOBAL_TEMPLATES[0], sortOrder: 300}, {...GLOBAL_TEMPLATES[1], sortOrder: 100}]});
        expect(cardNames('Global Templates')).toEqual(['Flares', 'Video']);
        expect(urls().some(url => url.includes('bundled-templates'))).toBe(false);
    });

    test("a server that saves to its own disk also shows the bundled ones; its own template of a name comes first", async () => {
        process.env.SAVE_TO_S3 = 'false';
        process.env.SAVE_TO_SERVER = 'true';
        const browser = await openBrowser({bundled: BUNDLED});

        // The server's Video (100) and Flares (200), and the bundled Star Tracker (150).
        // The bundled Video does not show: the server has a template of that name.
        expect(cardNames('Global Templates')).toEqual(['Video', 'Star Tracker', 'Flares']);
        expect(button('Browse Sitches')).toBeDefined();
        expect(card('Star Tracker').querySelector('img').getAttribute('src'))
            .toBe('https://example.test/bundled-templates/cccccccccccccccc.jpg');

        card('Star Tracker').click();
        expect(fileManager.loadBundledTemplate).toHaveBeenCalledWith(expect.objectContaining(
            {name: 'Star Tracker', userID: 99999999, sitchUrl: 'https://example.test/bundled-templates/aaaaaaaaaaaaaaaa.json'}));
        expect(fileManager.loadSavedFile).not.toHaveBeenCalled();
        expect(browser.overlay).toBeNull();
    });

    test('with no server saves: only the bundled templates, no server request, and no way to log in or browse', async () => {
        delete process.env.SAVE_TO_S3;
        Globals.userID = 0;
        fileManager.loginServer = jest.fn();
        await openBrowser({bundled: BUNDLED});

        expect(cardNames('Global Templates')).toEqual(['Video', 'Star Tracker']);
        expect(urls()).toEqual(['https://example.test/bundled-templates/templates.json']);
        expect(button('Browse Sitches')).toBeUndefined();
        expect(button('Login')).toBeUndefined();
        expect(button('New Sitch')).toBeDefined();
    });

    test('with no server saves and no template, the start is a new sitch', async () => {
        delete process.env.SAVE_TO_S3;
        global.fetch = jest.fn(async () => json({format: 1, sitches: []}));
        const browser = new CSitchBrowser(fileManager);
        const newSitch = jest.spyOn(browser, '_newSitch').mockImplementation(() => {});
        const fetched = jest.spyOn(browser, 'fetchFromServer');
        browser.open({screen: 'templates', browseIfNoTemplates: true});
        await fetched.mock.results[0].value;

        expect(newSitch).toHaveBeenCalledTimes(1);
        expect(browser.overlay).toBeNull();
    });

    test('with no server saves, File > New Sitch from Template with no template says so', async () => {
        delete process.env.SAVE_TO_S3;
        await openBrowser({fromFileMenu: true});
        expect(document.querySelector('[data-template-empty]')).not.toBeNull();
    });
});

describe('File > New Sitch from Template', () => {
    test('shows the templates, and Cancel goes back to the open sitch', async () => {
        const browser = await openBrowser({fromFileMenu: true});

        expect(onStartScreen()).toBe(true);
        expect(cardNames('Global Templates')).toEqual(['Video', 'Flares']);
        expect(cardNames('My Templates')).toEqual(['Alpha Local', 'Zulu Local']);

        button('Cancel').click();
        expect(browser.overlay).toBeNull();
        expect(fileManager.loadSavedFile).not.toHaveBeenCalled();
    });

    test('with no template, it shows the template screen and says so', async () => {
        const browser = await openBrowser({fromFileMenu: true, ...NO_TEMPLATES});

        // The user asked for the templates, so the sitch browser must not show in their place.
        expect(onStartScreen()).toBe(true);
        expect(browser.screen).toBe('templates');
        expect(document.querySelector('[data-template-empty]').textContent).toBe('There are no templates.');
        expect(document.querySelectorAll('[data-template-card]').length).toBe(0);
        expect(button('New Sitch')).toBeTruthy();
        expect(button('Browse Sitches')).toBeTruthy();
    });

    test('a screen with templates has no "no templates" line', async () => {
        await openBrowser({fromFileMenu: true});

        expect(document.querySelector('[data-template-empty]')).toBeNull();
    });

    test('with the sitch browser open, it changes the screen with no new request', async () => {
        const browser = await openBrowser({screen: 'browse'});
        const fetchCount = global.fetch.mock.calls.length;

        browser.openTemplateScreen();

        expect(onStartScreen()).toBe(true);
        expect(cardNames('Global Templates')).toEqual(['Video', 'Flares']);
        expect(global.fetch.mock.calls.length).toBe(fetchCount);
    });

    test('after a start that showed the sitch browser for no templates, it shows the template screen', async () => {
        const browser = await openBrowser(NO_TEMPLATES);
        expect(onStartScreen()).toBe(false);

        browser.openTemplateScreen();

        expect(onStartScreen()).toBe(true);
        expect(document.querySelector('[data-template-empty]')).toBeTruthy();
    });
});

describe('templates in the sitch browser', () => {
    test('a template opens as a template, and a normal sitch does not', async () => {
        const browser = await openBrowser({screen: 'browse'});

        browser._loadSitch(key('Normal'));
        browser._loadSitch(key('Flares'));
        browser._loadSitch(key('Alpha Local'));

        expect(fileManager.loadSavedFile.mock.calls).toEqual([
            ['Normal', null, {asTemplate: false}],
            ['Flares', null, {asTemplate: true}],
            ['Alpha Local', null, {asTemplate: true}],
        ]);
    });

    test('a template is not "Unlabeled"', async () => {
        const browser = await openBrowser({screen: 'browse'});

        browser.activeLabel = 'Unlabeled';
        browser.applyFilterAndSort();

        expect(browser.filtered.map(sitch => sitch.name)).toEqual(['Normal']);
    });

    test('the two template labels filter the list', async () => {
        const browser = await openBrowser({screen: 'browse'});

        browser.activeLabel = 'Global Template';
        browser.applyFilterAndSort();
        expect(browser.filtered.map(sitch => sitch.name).sort()).toEqual(['Flares', 'Video']);

        browser.activeLabel = 'Local Template';
        browser.applyFilterAndSort();
        expect(browser.filtered.map(sitch => sitch.name).sort()).toEqual(['Alpha Local', 'Zulu Local']);
    });

    test('an administrator adds and removes a global template with a change, not a new list', async () => {
        isAdmin.mockReturnValue(true);
        const browser = await openBrowser({screen: 'browse'});

        browser._addLabelToSitches([key('Normal')], 'Global Template');
        // It goes last on the start screen: after the two templates at 100 and 200.
        expect(posts).toEqual([{updateTemplates: true, add: [{name: 'Normal', userID: USER, sortOrder: 300}], remove: []}]);
        expect(browser._sitchHasLabel(key('Normal'), 'Global Template')).toBe(true);

        browser._removeLabelFromSitches([key('Video', ADMIN_USER)], 'Global Template');
        // The changes go one at a time: the second waits for the first.
        await browser._globalTemplateQueue;
        expect(posts[1]).toEqual({updateTemplates: true, add: [], remove: [{name: 'Video', userID: ADMIN_USER}]});
        // "Video" was in the list only as a global template, so it goes out of the list.
        expect(browser._getSitch(key('Video', ADMIN_USER))).toBeNull();
    });

    // The number after the labels of each card or row of a sitch, and whether it is the
    // last item. null when there is no number. Every place that shows the sitch must agree.
    const sortOrderShown = (browser, sitchKey) => {
        const shown = [...browser.overlay.querySelectorAll('[data-label-chips]')]
            .filter(chips => chips.dataset.labelChips === sitchKey)
            .map(chips => {
                const order = chips.querySelector('[data-template-sort-order]');
                return order ? [order.textContent, chips.lastElementChild === order] : null;
            });
        expect(shown.length).toBeGreaterThan(0);
        expect(new Set(shown.map(value => JSON.stringify(value))).size).toBe(1);
        return shown[0];
    };

    test('an administrator sees the sort order of a global template after its labels', async () => {
        isAdmin.mockReturnValue(true);
        const browser = await openBrowser({screen: 'browse'});
        browser.activeLabel = null;  // All
        browser._refreshSharedState();

        // The server's list has no stored values, so they come from the place in the list.
        expect(sortOrderShown(browser, key('Flares'))).toEqual(['200', true]);
        expect(sortOrderShown(browser, key('Normal'))).toBeNull();
        // A local template shows its place among the user's local templates: with none
        // stored, they are 100, 200... in name order.
        expect(sortOrderShown(browser, key('Alpha Local'))).toEqual(['100', true]);
        expect(sortOrderShown(browser, key('Zulu Local'))).toEqual(['200', true]);

        // A new global template shows its number at once.
        browser._addLabelToSitches([key('Normal')], 'Global Template');
        expect(sortOrderShown(browser, key('Normal'))).toEqual(['300', true]);

        browser.activeLabel = 'Global Template';
        browser._refreshSharedState();
        expect(sortOrderShown(browser, key('Video', ADMIN_USER))).toEqual(['100', true]);
    });

    test('a user who is not an administrator sees no sort order', async () => {
        const browser = await openBrowser({screen: 'browse'});
        browser.activeLabel = 'Global Template';
        browser._refreshSharedState();

        expect(sortOrderShown(browser, key('Flares'))).toBeNull();
        expect(sortOrderShown(browser, key('Video', ADMIN_USER))).toBeNull();
        expect(browser.overlay.querySelector('[data-template-sort-order]')).toBeNull();
    });

    test('a user who is not an administrator cannot change the global templates', async () => {
        const browser = await openBrowser({screen: 'browse'});

        browser._addLabelToSitches([key('Normal')], 'Global Template');
        browser._removeLabelFromSitches([key('Flares')], 'Global Template');

        expect(posts).toEqual([]);
        expect(browser._sitchHasLabel(key('Flares'), 'Global Template')).toBe(true);
    });

    test('a change that the server refuses is taken back', async () => {
        isAdmin.mockReturnValue(true);
        const browser = await openBrowser({screen: 'browse', postResult: async () => json({error: 'Admin access required'}, 403)});

        browser._addLabelToSitches([key('Normal')], 'Global Template');
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(showError).toHaveBeenCalledTimes(1);
        expect(browser._sitchHasLabel(key('Normal'), 'Global Template')).toBe(false);
    });

    test('"Local Template" is a normal label in the user\'s own label file', async () => {
        const browser = await openBrowser({screen: 'browse'});

        browser._addLabelToSitches([key('Normal')], 'Local Template');

        expect(posts.length).toBe(1);
        expect(posts[0].sitchLabels.Normal).toEqual(['Local Template']);
        expect(posts[0].updateSitches).toEqual(['Normal']);
        expect(posts[0].updateTemplates).toBeUndefined();
    });
});

describe('the order of the templates in the sitch browser', () => {
    // On the server's list "Video" is first, but its sort order puts it after "Flares".
    const REORDERED_LIST = [
        {...GLOBAL_TEMPLATES[0], sortOrder: 300},
        {...GLOBAL_TEMPLATES[1], sortOrder: 100},
    ];
    // The user put "Zulu Local" first.
    const LOCAL_ORDER = {...OWN_METADATA, localTemplateSortOrders: {'Zulu Local': 100, 'Alpha Local': 200}};

    const shownNames = (browser) => browser.filtered.map(sitch => sitch.name);
    const showLabel = (browser, labelName) => {
        browser.activeLabel = labelName;
        browser._refreshSharedState();
    };
    const lastPost = () => posts[posts.length - 1];
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));

    // The positions that a real browser would give: jsdom has no layout. Cards side by side
    // in a grid, or rows one under the other.
    const layOut = (browser, {rows = false} = {}) => {
        const scroller = rows ? browser._listScrollContainer : browser._thumbScrollContainer;
        scroller.getBoundingClientRect = () => ({left: 0, top: 0, right: 1000, bottom: 1000, width: 1000, height: 1000});
        [...browser.overlay.querySelectorAll('[data-sitch-key]')].forEach((element, index) => {
            const rect = rows
                ? {left: 0, right: 900, top: index * 40, bottom: index * 40 + 36}
                : {left: index * 216, right: index * 216 + 200, top: 0, bottom: 150};
            element.getBoundingClientRect = () => ({...rect, width: rect.right - rect.left, height: rect.bottom - rect.top});
        });
    };
    // A drag selects the sitch, and a redraw scrolls the selected sitch into view. jsdom has no layout.
    beforeEach(() => { Element.prototype.scrollIntoView = () => {}; });
    afterEach(() => { delete Element.prototype.scrollIntoView; });

    const element = (browser, sitchKey) =>
        [...browser.overlay.querySelectorAll('[data-sitch-key]')].find(item => item.dataset.sitchKey === sitchKey);
    const pointer = (target, type, x, y) =>
        target.dispatchEvent(new MouseEvent(type, {bubbles: true, button: 0, clientX: x, clientY: y}));

    test('the two template views are in sort order, and not in the order of the sort control', async () => {
        const browser = await openBrowser({screen: 'browse', globalTemplates: REORDERED_LIST, metadata: LOCAL_ORDER});
        browser.sortColumn = 'date';
        browser.sortAsc = false;

        showLabel(browser, 'Global Template');
        expect(shownNames(browser)).toEqual(['Flares', 'Video']);
        // The sort control is not there: this user cannot change the order.
        expect(browser.overlay.querySelector('[data-template-order-note]').textContent).toBe('Sort Order');
        expect(browser.overlay.querySelector('select')).toBeNull();

        showLabel(browser, 'Local Template');
        expect(shownNames(browser)).toEqual(['Zulu Local', 'Alpha Local']);
        expect(browser.overlay.querySelector('[data-template-order-note]').textContent)
            .toBe('Sort Order: drag a sitch to move it');

        // Other views keep the sort control.
        showLabel(browser, null);
        expect(browser.overlay.querySelector('[data-template-order-note]')).toBeNull();
        expect(browser.overlay.querySelector('select')).not.toBeNull();
    });

    test('the start screen shows the local templates in their sort order', async () => {
        await openBrowser({metadata: LOCAL_ORDER});
        expect(cardNames('My Templates')).toEqual(['Zulu Local', 'Alpha Local']);
    });

    test('an administrator drags a global template before another, and the list is numbered again', async () => {
        isAdmin.mockReturnValue(true);
        const browser = await openBrowser({screen: 'browse'});
        showLabel(browser, 'Global Template');
        expect(shownNames(browser)).toEqual(['Video', 'Flares']);
        layOut(browser);

        // Drag "Flares" (the second card) to the left half of "Video" (the first card).
        pointer(element(browser, key('Flares')), 'pointerdown', 316, 75);
        pointer(document, 'pointermove', 60, 75);
        // A line in the middle of the gap before "Video" shows where it goes.
        const marker = document.querySelector('[data-reorder-marker]');
        expect(marker.style.left).toBe('-9.5px');
        expect(marker.style.height).toBe('150px');
        pointer(document, 'pointerup', 60, 75);

        expect(document.querySelector('[data-reorder-marker]')).toBeNull();
        // Only a new order: it cannot add back a template that someone removed meanwhile.
        expect(lastPost()).toEqual({updateTemplates: true, add: [], remove: [], order: [
            {name: 'Flares', userID: USER, sortOrder: 100},
            {name: 'Video', userID: ADMIN_USER, sortOrder: 200},
        ]});
        expect(shownNames(browser)).toEqual(['Flares', 'Video']);
        expect(cardNamesInBrowser(browser)).toEqual(['Flares', 'Video']);
    });

    test('a drop in the same place sends nothing', async () => {
        isAdmin.mockReturnValue(true);
        const browser = await openBrowser({screen: 'browse'});
        showLabel(browser, 'Global Template');

        browser._reorderTemplates([key('Video', ADMIN_USER)], {key: key('Flares'), after: false});
        browser._reorderTemplates([key('Flares')], {key: key('Flares'), after: true});

        expect(posts).toEqual([]);
    });

    test('a user who is not an administrator cannot change the order of the global templates', async () => {
        const browser = await openBrowser({screen: 'browse'});
        showLabel(browser, 'Global Template');
        layOut(browser);

        pointer(element(browser, key('Flares')), 'pointerdown', 316, 75);
        pointer(document, 'pointermove', 60, 75);
        expect(document.querySelector('[data-reorder-marker]')).toBeNull();
        pointer(document, 'pointerup', 60, 75);
        browser._reorderTemplates([key('Flares')], {key: key('Video', ADMIN_USER), after: false});

        expect(posts).toEqual([]);
        expect(shownNames(browser)).toEqual(['Video', 'Flares']);
    });

    test('when the server refuses a new order, the browser shows the order that the server has', async () => {
        isAdmin.mockReturnValue(true);
        const browser = await openBrowser({screen: 'browse', postResult: async () => json({error: 'Admin access required'}, 403)});
        showLabel(browser, 'Global Template');

        browser._reorderTemplates([key('Flares')], {key: key('Video', ADMIN_USER), after: false});
        expect(shownNames(browser)).toEqual(['Flares', 'Video']);
        await flush();

        expect(showError).toHaveBeenCalledTimes(1);
        expect(shownNames(browser)).toEqual(['Video', 'Flares']);
    });

    // A fake server that answers each POST only when the test says so.
    const heldServer = () => {
        const answers = [];
        return {answers, postResult: () => new Promise(resolve => answers.push(resolve))};
    };

    test('two quick drags of global templates reach the server one at a time, each with the whole order', async () => {
        isAdmin.mockReturnValue(true);
        const server = heldServer();
        const browser = await openBrowser({screen: 'browse', postResult: server.postResult});
        showLabel(browser, 'Global Template');

        browser._reorderTemplates([key('Flares')], {key: key('Video', ADMIN_USER), after: false});
        browser._reorderTemplates([key('Video', ADMIN_USER)], {key: key('Flares'), after: false});
        // The second waits for the first, so it cannot arrive first.
        expect(posts.map(body => body.order)).toEqual([[
            {name: 'Flares', userID: USER, sortOrder: 100},
            {name: 'Video', userID: ADMIN_USER, sortOrder: 200},
        ]]);

        server.answers[0](json({error: 'Storage unavailable'}, 500));
        await flush();
        expect(posts[1].order).toEqual([
            {name: 'Video', userID: ADMIN_USER, sortOrder: 100},
            {name: 'Flares', userID: USER, sortOrder: 200},
        ]);
        server.answers[1](json({success: true}));
        await browser._globalTemplateQueue;

        expect(showError).toHaveBeenCalledTimes(1);
        expect(shownNames(browser)).toEqual(['Video', 'Flares']);
    });

    test('when the save of a new local order fails, the browser says so and shows the saved order', async () => {
        const browser = await openBrowser({screen: 'browse', metadata: LOCAL_ORDER,
            postResult: async () => json({error: 'Metadata storage unavailable'}, 500)});
        showLabel(browser, 'Local Template');
        expect(shownNames(browser)).toEqual(['Zulu Local', 'Alpha Local']);

        browser._reorderTemplates([key('Alpha Local')], {key: key('Zulu Local'), after: false});
        expect(shownNames(browser)).toEqual(['Alpha Local', 'Zulu Local']);
        await browser._metadataSaveQueue;

        expect(showError).toHaveBeenCalledTimes(1);
        expect(showError.mock.calls[0][0]).toBe('The order of your personal templates could not be saved.');
        expect(shownNames(browser)).toEqual(['Zulu Local', 'Alpha Local']);
        expect(browser.localTemplateSortOrders).toEqual(LOCAL_ORDER.localTemplateSortOrders);
    });

    test('a failed local save that a later save replaces changes nothing on the screen', async () => {
        const server = heldServer();
        const browser = await openBrowser({screen: 'browse', metadata: LOCAL_ORDER, postResult: server.postResult});
        showLabel(browser, 'Local Template');

        browser._reorderTemplates([key('Alpha Local')], {key: key('Zulu Local'), after: false});
        browser._reorderTemplates([key('Zulu Local')], {key: key('Alpha Local'), after: false});
        expect(posts).toHaveLength(1);

        server.answers[0](json({error: 'Metadata storage unavailable'}, 500));
        await flush();
        // The second save has the newest order, so the first failure needs no message.
        expect(posts[1].localTemplateSortOrders).toEqual({'Zulu Local': 100, 'Alpha Local': 200});
        server.answers[1](json({success: true}));
        await browser._metadataSaveQueue;

        expect(showError).not.toHaveBeenCalled();
        expect(shownNames(browser)).toEqual(['Zulu Local', 'Alpha Local']);
    });

    test("a user drags a local template in the list view, and the order goes in the user's own file", async () => {
        const browser = await openBrowser({screen: 'browse'});
        browser.viewMode = 'list';
        showLabel(browser, 'Local Template');
        expect(shownNames(browser)).toEqual(['Alpha Local', 'Zulu Local']);
        layOut(browser, {rows: true});

        // Drag "Zulu Local" (the second row) to the top half of "Alpha Local" (the first row).
        pointer(element(browser, key('Zulu Local')), 'pointerdown', 100, 58);
        pointer(document, 'pointermove', 100, 10);
        expect(document.querySelector('[data-reorder-marker]').style.top).toBe('-1.5px');
        pointer(document, 'pointerup', 100, 10);

        expect(lastPost().localTemplateSortOrders).toEqual({'Zulu Local': 100, 'Alpha Local': 200});
        expect(lastPost().sitchLabels).toEqual(OWN_METADATA.sitchLabels);
        expect(lastPost().updateTemplates).toBeUndefined();
        expect(shownNames(browser)).toEqual(['Zulu Local', 'Alpha Local']);
    });

    test('a local template that loses its label loses its place, and a new local template goes last', async () => {
        const browser = await openBrowser({screen: 'browse', metadata: LOCAL_ORDER});

        browser._removeLabelFromSitches([key('Zulu Local')], 'Local Template');
        expect(lastPost().localTemplateSortOrders).toEqual({'Alpha Local': 200});

        browser._addLabelToSitches([key('Normal')], 'Local Template');
        showLabel(browser, 'Local Template');
        expect(shownNames(browser)).toEqual(['Alpha Local', 'Normal']);
        expect(browser._localTemplateOrder().map(entry => entry.sortOrder)).toEqual([200, 300]);
    });
});

// The names on the cards of the sitch browser, from left to right.
function cardNamesInBrowser(browser) {
    return [...browser.overlay.querySelectorAll('[data-sitch-card]')]
        .map(card => card.dataset.inputRecordingPath.replace('Sitch browser/', ''));
}

describe('the right-click menu of the sitch browser', () => {
    const {InteractionRouter, INTERACTION} = require('../src/InteractionRouter');
    const press = (target) => {
        const event = new MouseEvent('pointerdown', {bubbles: true, cancelable: true, button: 0});
        target.dispatchEvent(event);
        return event;
    };
    const menuItem = (text) => [...document.querySelectorAll('body > div > div')].find(item => item.textContent === text);
    const rightClick = (name) => {
        const sitchCard = [...document.querySelectorAll('[data-sitch-card]')].find(element => element.textContent.includes(name));
        sitchCard.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true, button: 2}));
    };

    test('"Delete" gives the sitch the Deleted label and takes it out of the list', async () => {
        const browser = await openBrowser({screen: 'browse'});

        rightClick('Normal');
        menuItem('Delete').click();

        expect(posts.length).toBe(1);
        expect(posts[0].sitchLabels.Normal).toEqual(['Deleted']);
        expect(posts[0].updateSitches).toEqual(['Normal']);
        expect(browser.filtered.map(sitch => sitch.name)).not.toContain('Normal');
        expect(menuItem('Delete')).toBeUndefined();  // the menu closed
    });

    test('a press on a menu item is not taken for the 3D view behind the browser', async () => {
        // A view of a loaded sitch claims every press that is not on a native control.
        const router = new InteractionRouter(document);
        const begin = jest.fn();
        router.register({id: 'view', hitTest: () => ({kind: INTERACTION.DRAG}), begin});
        try {
            await openBrowser({screen: 'browse'});
            rightClick('Normal');

            const onMenu = press(menuItem('Delete'));
            expect(onMenu.defaultPrevented).toBe(false);
            expect(begin).not.toHaveBeenCalled();

            // The same press on a plain element of the page does go to the view.
            const plain = document.body.appendChild(document.createElement('div'));
            expect(press(plain).defaultPrevented).toBe(true);
            expect(begin).toHaveBeenCalledTimes(1);
        } finally {
            router.dispose();
        }
    });
});

describe('the template list from the server', () => {
    test('an answer with no list is an error, not "no templates"', async () => {
        const {fetchGlobalTemplates} = require('../src/SitchTemplates');
        global.fetch = jest.fn(async () => json({}));

        await expect(fetchGlobalTemplates()).rejects.toThrow('template list is not valid');
    });

    test('a template check with a bad list answer has no result', async () => {
        const {ownTemplateLabels} = require('../src/SitchTemplates');
        global.fetch = jest.fn(async (url) => url.includes('?templates') ? json({error: 'x'}) : json(OWN_METADATA));

        await expect(ownTemplateLabels('Flares')).rejects.toThrow();
    });

    test('a template check gives the labels of the user\'s own sitch', async () => {
        const {ownTemplateLabels} = require('../src/SitchTemplates');
        global.fetch = jest.fn(async (url) => url.includes('?templates') ? json({sitches: GLOBAL_TEMPLATES}) : json(OWN_METADATA));

        expect(await ownTemplateLabels('Flares')).toEqual(['Global Template']);
        expect(await ownTemplateLabels('Zulu Local')).toEqual(['Local Template']);
        expect(await ownTemplateLabels('Normal')).toEqual([]);
        // "Video" is a global template of a different user, so it is not one of this user's templates.
        expect(await ownTemplateLabels('Video')).toEqual([]);
    });
});

describe('a template by its name (?template=<name>)', () => {
    const {findTemplateByName, templateAddress} = require('../src/SitchTemplates');
    const serve = (metadata = OWN_METADATA, globalTemplates = GLOBAL_TEMPLATES) => {
        global.fetch = jest.fn(async (url) => url.includes('?templates') ? json({sitches: globalTemplates}) : json(metadata));
    };

    test('the address has the name only, with no owner and no version', () => {
        expect(templateAddress('https://example.test/sitrec/', {name: 'Star Tracker', userID: 7}))
            .toBe('https://example.test/sitrec/?template=Star%20Tracker');
        expect(templateAddress('https://example.test/sitrec/', {name: 'A&B = 50% #1', userID: 7}))
            .toBe('https://example.test/sitrec/?template=A%26B%20%3D%2050%25%20%231');
    });

    test('with more than one global template of the name, opens the most recent save', async () => {
        // The older entry is first in the server's list.
        serve(OWN_METADATA, [
            {name: 'Star Tracker', userID: 99999999, date: '2026-01-06 00:00:00'},
            {name: 'Star Tracker', userID: ADMIN_USER, date: '2026-01-07 00:00:00'},
            {name: 'Default', userID: 99999999, date: '2026-01-09 00:00:00'},
            {name: 'Default', userID: ADMIN_USER, date: '2026-01-08 00:00:00'},
        ]);

        expect(await findTemplateByName('Star Tracker')).toEqual({name: 'Star Tracker', userID: ADMIN_USER});
        expect(await findTemplateByName('Default')).toEqual({name: 'Default', userID: 99999999});
    });

    test('finds a global template, with its owner', async () => {
        serve();

        expect(await findTemplateByName('Video')).toEqual({name: 'Video', userID: ADMIN_USER});
        expect(await findTemplateByName('Flares')).toEqual({name: 'Flares', userID: USER});
    });

    test('finds one of the user\'s own local templates', async () => {
        serve();

        expect(await findTemplateByName('Zulu Local')).toEqual({name: 'Zulu Local', userID: USER});
    });

    test('a global template comes before a local template of the same name', async () => {
        serve({labels: [], sitchLabels: {Video: ['Local Template']}});

        expect(await findTemplateByName('Video')).toEqual({name: 'Video', userID: ADMIN_USER});
    });

    test('does not find a normal sitch, a deleted local template, or a name that is not there', async () => {
        serve({labels: [], sitchLabels: {'Zulu Local': ['Local Template', 'Deleted'], Normal: ['Starlink']}});

        expect(await findTemplateByName('Normal')).toBeNull();
        expect(await findTemplateByName('Zulu Local')).toBeNull();
        expect(await findTemplateByName('No Such')).toBeNull();
        expect(await findTemplateByName('')).toBeNull();
    });

    test('the name must be exact', async () => {
        serve();

        expect(await findTemplateByName('video')).toBeNull();
    });

    test('a user with no login finds the global templates only, with no request for labels', async () => {
        Globals.userID = 0;
        serve();

        expect(await findTemplateByName('Video')).toEqual({name: 'Video', userID: ADMIN_USER});
        expect(await findTemplateByName('Zulu Local')).toBeNull();
        expect(global.fetch.mock.calls.every(([url]) => url.includes('?templates'))).toBe(true);
    });

    test('has no result when the server does not answer', async () => {
        global.fetch = jest.fn(async () => json({error: 'x'}, 503));

        await expect(findTemplateByName('Video')).rejects.toThrow();
    });
});

test('failed Delete restores the confirmed list and reports the error', async () => {
    const browser = await openBrowser({screen: 'browse', postResult: async () => json({}, 503)});
    browser._addLabelToSitches([key('Normal')], 'Deleted');
    expect(await browser._metadataSaveQueue).toBe(false);
    expect(browser.sitchLabels.Normal).toBeUndefined();
    expect(browser.filtered.map(s => s.name)).toContain('Normal');
    expect(showError).toHaveBeenCalledWith(expect.stringContaining('could not be saved'));
});

test('queued label saves include records from an earlier failed write', async () => {
    const browser = await openBrowser({screen: 'browse', postResult: async () =>
        posts.length === 1 ? json({}, 503) : json({success: true})});
    browser._addLabelToSitches([key('Normal')], 'Private');
    browser._addLabelToSitches([key('Flares')], 'Deleted');
    expect(await browser._metadataSaveQueue).toBe(true);
    expect(posts[1].updateSitches).toEqual(['Normal', 'Flares']);
});

test('Featured replacements wait for the previous request', async () => {
    let finish;
    const browser = await openBrowser({screen: 'browse', postResult: async () => {
        if (posts.length === 1) await new Promise(resolve => { finish = resolve; });
        return json({success: true});
    }});
    isAdmin.mockReturnValue(true);
    browser._addLabelToSitches([key('Normal')], 'Featured');
    browser._addLabelToSitches([key('Flares')], 'Featured');
    expect(posts).toHaveLength(1);
    finish();
    await browser._featuredSaveQueue;
    expect(posts.map(post => post.sitches.map(s => s.name))).toEqual([['Normal'], ['Normal', 'Flares']]);
});
