// check if logged in
// The URL https://www.metabunk.org/sitrec/sitrecServer/rehost.php?getuser=1
// will return a string of the user ID (0 if not logged in)
// if we are not logged in, then we can't rehost files
// so we don't show the rehost button

import {Globals, NodeMan, withTestUser} from "./Globals";
import {configParams} from "./runtimeConfig";
import {isServerless, SITREC_SERVER} from "./configUtils";
import {prefetchedJSON} from "./release/startupPrefetch";
import {showViewMessage} from "./ViewMessage";
import {t} from "./i18n";

// How often, and how many times, the failed-check notice looks for the main view (one minute).
const NOTICE_RETRY_MS = 500;
const NOTICE_TRIES = 120;

function notifyLoginChanged() {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('sitrec-login-change'));
}

export async function checkLogin()  {
    try {
        await asyncCheckLogin();
    } catch (err) {
        // Startup awaits this, so a failed check (network error, or an HTML error page
        // from rehost.php) must not stop the app loading. Carry on logged out, which
        // only turns off the login-gated features.
        console.warn("Login check failed, continuing as logged out", err);
        Globals.userID = 0;
        Globals.userData = { userID: 0, userGroups: [] };
        notifyLoginChanged();
        // Without this, a member finds saving switched off and is not told why.
        showLoginCheckFailedNotice();
    }
}

// Startup checks the login before it makes any view, so this waits for the main view to
// say it over. Not a dialog: nothing waits on it, and it goes away by itself.
function showLoginCheckFailedNotice(triesLeft = NOTICE_TRIES) {
    const mainView = NodeMan?.get("mainView", false);
    if (mainView?.div) {
        showViewMessage(mainView, t("file.loginCheckFailed"), {hold: 8000, wrap: true});
    } else if (triesLeft > 1) {
        setTimeout(() => showLoginCheckFailedNotice(triesLeft - 1), NOTICE_RETRY_MS);
    }
}

export function asyncCheckLogin() {
    // In serverless mode, we don't have access to rehost.php, so just use a default ID
    if (isServerless) {
        console.log("Serverless mode: using default user ID")
        Globals.userID = 88888888;
        // noLogin: this user ID is not a login (hasServerLogin in Globals.js).
        Globals.userData = { userID: 88888888, noLogin: true };
        return Promise.resolve();
    }

    const url = withTestUser(SITREC_SERVER + "rehost.php?getuser=1")
    console.log("Checking login at " + url)
    // The first check of a session normally finds the answer that the bootstrap read
    // (startupPrefetch.js). An answer is given out once, so a later check asks the server.
    return prefetchedJSON(url)
        .then(prefetched => prefetched ?? fetch(url, {mode: 'cors'}).then(response => response.json()))
        .then(data => {
            Globals.userData = data;
            Globals.userID = data.userID;
            notifyLoginChanged();
            console.log("User ID is " + Globals.userID)
        })
        .catch(err => {
            if (!configParams.rehostRequiresLogin) {
                console.warn("Login check failed, using fallback user ID", err);
                Globals.userID = 12345678;
                // noLogin: this user ID is not a login (hasServerLogin in Globals.js).
                Globals.userData = { userID: 12345678, userGroups: [], noLogin: true };
                notifyLoginChanged();
                return;
            }
            throw err;
        });
}
