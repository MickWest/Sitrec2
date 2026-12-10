/** @jest-environment jsdom */
// A press on the API Keys dialog must stay with the dialog. The InteractionRouter gives a
// press to the 3D view under the pointer by position alone, unless the press is on a
// native target. A row head is a plain div, so without the overlay's mark the view took
// the press, captured the pointer, and the row never expanded.

jest.mock('../src/BYOKKeyStore', () => ({
    deleteKey: jest.fn(), getEndpoint: () => null, getKeyRaw: async () => null,
    isProviderEnabled: () => true, setEndpoint: jest.fn(), setKey: jest.fn(),
    setProviderEnabled: jest.fn(),
}));
jest.mock('../src/CDirectLLMClient', () => ({
    isUsableEndpointURL: () => false, resolveEndpoint: () => null,
}));
jest.mock('../src/BYOKUsage', () => ({
    estimateProviderSpendUSD: () => null, formatCostUSD: v => '$' + v, formatTokens: v => String(v),
    formatUsageReport: async () => ({totalRequests: 0, totalCost: 0}),
    getProviderConfig: async () => ({}), getProviderUsage: async () => ({}),
    refreshBlockedState: jest.fn(), resetProviderUsage: jest.fn(), setProviderConfig: jest.fn(),
}));
jest.mock('../src/showError', () => ({showPrompt: jest.fn()}));
jest.mock('../src/configUtils', () => ({SITREC_APP: '/sitrec/', isAdmin: () => false}));

import {showKeyDialog} from '../src/BYOKKeyDialog';
import {nativeTarget} from '../src/InteractionRouter';

async function openDialog() {
    const closed = showKeyDialog();    // resolves only when the dialog closes
    for (let i = 0; i < 200; i++) {
        const overlay = [...document.body.children].find(e => e.textContent.includes('API Keys'));
        if (overlay) return {overlay, closed};
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    throw new Error('The API Keys dialog did not open');
}

test('a press on a row head or its arrow is a native target', async () => {
    const {overlay, closed} = await openDialog();
    const arrow = [...overlay.querySelectorAll('span')].find(s => s.textContent === '▸');
    expect(arrow).toBeTruthy();
    const head = arrow.parentElement;

    expect(overlay.dataset.interactionNative).toBe('true');
    expect(nativeTarget({target: arrow})).toBeTruthy();
    expect(nativeTarget({target: head})).toBeTruthy();

    // The mark is what makes the difference: without it the router routes the same press
    // to whatever view lies under it.
    delete overlay.dataset.interactionNative;
    expect(nativeTarget({target: arrow})).toBeNull();
    overlay.dataset.interactionNative = 'true';

    [...overlay.querySelectorAll('button')].find(b => b.textContent === 'Close').click();
    await closed;
    expect(document.body.contains(overlay)).toBe(false);
});
