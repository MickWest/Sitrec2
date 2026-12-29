import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridgePackaged} from './browser.mjs';

const base = 'https://local.metabunk.org/SHIP/';
const check = (status, source, type = 'application/zip') => bridgePackaged({
    async evaluate(fn, url) {
        assert.equal(url, base + 'tools/SitrecBridge/dist/SitrecBridge.zip');
        return {status, type};
    },
}, base, source);

test('Bridge packaging agrees with both clean and populated checkouts', async () => {
    assert.equal(await check(404, false), false);
    assert.equal(await check(200, true), true);
    assert.equal(await check(200, undefined), true);
    assert.equal(await check(404, undefined), false);
});

test('missing, unexpected, redirected and invalid Bridge downloads fail', async () => {
    await assert.rejects(check(404, true), /differs/);
    await assert.rejects(check(200, false), /differs/);
    await assert.rejects(check(302), /HTTP 302/);
    await assert.rejects(check(500), /HTTP 500/);
    await assert.rejects(check(200, true, 'text/html'), /Invalid/);
});
