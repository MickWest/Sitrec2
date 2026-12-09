/** @jest-environment jsdom */
// The startup reads that the bootstrap makes before the application script has loaded
// (src/release/startupPrefetch.js). The read of settings.php must follow the same rule as
// the application (SettingsManager.js): only with SETTINGS_SERVER_ENABLED on, and only for
// a member. With the flag off, the browser must send no settings request at all.
import {prefetchedText, startStartupPrefetch} from "../src/release/startupPrefetch";

const APP_BASE = "https://example.test/sitrec/";
const SETTINGS_URL = new URL("sitrecServer/settings.php", APP_BASE).href;
const LOGIN_URL = new URL("sitrecServer/rehost.php?getuser=1", APP_BASE).href;
const SAVED_BUILD_VALUE = process.env.SETTINGS_SERVER_ENABLED;

// A server that answers every read; the login answer names the user.
function serve(userID) {
    global.fetch = jest.fn(url => Promise.resolve({
        ok: true,
        text: () => Promise.resolve(url === LOGIN_URL ? JSON.stringify({userID}) : '{"settings":{}}'),
    }));
}

// Start the reads and wait until the login answer and everything after it are done.
async function start({runtime, buildTime, userID = 7, query = ""} = {}) {
    if (runtime === undefined) delete window.__SITREC_ENV__;
    else window.__SITREC_ENV__ = {SETTINGS_SERVER_ENABLED: runtime};
    if (buildTime === undefined) delete process.env.SETTINGS_SERVER_ENABLED;
    else process.env.SETTINGS_SERVER_ENABLED = buildTime;
    serve(userID);
    startStartupPrefetch(APP_BASE, new URLSearchParams(query));
    const settings = window.__SITREC_PREFETCH__[SETTINGS_URL];
    await window.__SITREC_PREFETCH__[LOGIN_URL];
    if (settings) await settings;
    return fetch.mock.calls.map(([url]) => url);
}

afterEach(() => {
    delete window.__SITREC_ENV__;
    delete window.__SITREC_PREFETCH__;
    if (SAVED_BUILD_VALUE === undefined) delete process.env.SETTINGS_SERVER_ENABLED;
    else process.env.SETTINGS_SERVER_ENABLED = SAVED_BUILD_VALUE;
    delete global.fetch;
});

describe("startup prefetch of the server settings", () => {
    test("reads settings.php for a member when the runtime flag is on", async () => {
        const requested = await start({runtime: "true"});
        expect(requested).toContain(SETTINGS_URL);
        await expect(prefetchedText(SETTINGS_URL)).resolves.toBe('{"settings":{}}');
    });

    test("sends no settings request when the runtime flag is off, also if the build had it on", async () => {
        const requested = await start({runtime: "false", buildTime: "true"});
        expect(requested).not.toContain(SETTINGS_URL);
        expect(window.__SITREC_PREFETCH__[SETTINGS_URL]).toBeUndefined();
        // The other startup reads still happen.
        expect(requested).toContain(LOGIN_URL);
    });

    test("uses the build-time value when the page has no runtime value", async () => {
        expect(await start({buildTime: "true"})).toContain(SETTINGS_URL);
        expect(await start({buildTime: "false"})).not.toContain(SETTINGS_URL);
        expect(await start({})).not.toContain(SETTINGS_URL);
    });

    test("reads the flag as the application does (getEnvBool)", async () => {
        expect(await start({runtime: "TRUE\r"})).toContain(SETTINGS_URL);
        expect(await start({runtime: true})).toContain(SETTINGS_URL);
        expect(await start({runtime: "", buildTime: "true"})).not.toContain(SETTINGS_URL);
        expect(await start({runtime: "1"})).not.toContain(SETTINGS_URL);
    });

    test("sends no settings request for a visitor who is not signed in", async () => {
        const requested = await start({runtime: "true", userID: 0});
        expect(requested).not.toContain(SETTINGS_URL);
        await expect(prefetchedText(SETTINGS_URL)).resolves.toBeNull();
    });

    test("sends no settings request in a regression run", async () => {
        const requested = await start({runtime: "true", query: "regression=1"});
        expect(requested).not.toContain(SETTINGS_URL);
    });
});
