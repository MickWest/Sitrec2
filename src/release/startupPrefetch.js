// Server reads that every startup makes, started early so that they run while the
// application script downloads.
//
// The application script is large, and before this module its first request to the server
// waited until that script had downloaded and run. Then the requests went out one at a
// time: configuration, login, settings. The bootstrap is small and runs first, so it starts
// them (startStartupPrefetch), and the answers are usually there when the application asks.
//
// The application asks by address at the place where it made the request before
// (prefetchedText, prefetchedJSON). It gets null when the bootstrap did not make that
// request or the request failed, and then makes the request itself. So an old bootstrap
// with a new application, or the reverse, still starts: nothing depends on the prefetch.
//
// Each answer is given out once. A later read of the same address (a new login check, a
// settings reload) goes to the server, as it must.
//
// Shared by the bootstrap and the application. Keep it free of application imports. The
// one import, envUtils.js (which imports only secureFlags.js), lets this module read a
// setting by the same rule as the application.

import {getEnvBool} from '../envUtils';

const STORE = '__SITREC_PREFETCH__';

// The text of a successful answer, or null. Never rejects. fetch rejects only on a network
// failure, so an HTTP error is tested here: an error page must not reach a JSON parser.
function read(url) {
    return fetch(url)
        .then(response => (response.ok ? response.text() : null))
        .catch(() => null);
}

/**
 * Start the startup reads. Call this once, from the bootstrap, in a build that has a server.
 * @param {string} appBase - address of the application folder, with the last slash
 * @param {URLSearchParams} params - the parameters of the page address
 */
export function startStartupPrefetch(appBase, params) {
    const store = window[STORE] = {};
    const start = path => {
        const url = new URL(path, appBase).href;
        store[url] = read(url);
        return store[url];
    };

    start('sitrecServer/config_paths.php?FETCH_CONFIG');
    start('sitrecServer/getsitches.php');
    const login = start('sitrecServer/rehost.php?getuser=1');

    // The application reads the server settings only when SETTINGS_SERVER_ENABLED is on and
    // only for a member, so this read has the same flag test as SettingsManager.js and waits
    // for the login answer. With the flag off, the browser sends no settings request at all.
    // The runtime settings script (sitrec-runtime-env.js) is the first deferred script of the
    // page, so its value is in place when the bootstrap runs. A regression run sets its
    // settings itself and never reads them.
    if (params.get('regression') !== '1'
        && getEnvBool('SETTINGS_SERVER_ENABLED', process.env.SETTINGS_SERVER_ENABLED)) {
        const settings = new URL('sitrecServer/settings.php', appBase).href;
        store[settings] = login.then(answer => {
            let userID = 0;
            try { userID = JSON.parse(answer).userID; } catch { /* no answer: not a member */ }
            return userID > 0 ? read(settings) : null;
        });
    }
}

/**
 * The text that the bootstrap read from this address, or null if there is none.
 * @param {string} url - the address the caller is about to request
 * @returns {Promise<string|null>}
 */
export async function prefetchedText(url) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return null;
    const store = window[STORE];
    if (!store) return null;
    let key;
    try { key = new URL(url, document.baseURI).href; } catch { return null; }
    const pending = store[key];
    if (!pending) return null;
    delete store[key];
    return pending;
}

/**
 * The same as prefetchedText, parsed as JSON. Null also when the text is not JSON.
 * @param {string} url - the address the caller is about to request
 * @returns {Promise<*>}
 */
export async function prefetchedJSON(url) {
    const text = await prefetchedText(url);
    if (text === null) return null;
    try { return JSON.parse(text); } catch { return null; }
}
