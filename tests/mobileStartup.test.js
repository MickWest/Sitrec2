/** @jest-environment jsdom */
jest.mock('../src/release/startupPrefetch', () => ({startStartupPrefetch: jest.fn()}));

const originalFetch = global.fetch;
const originalTimeout = AbortSignal.timeout;

afterEach(() => {
    document.body.replaceChildren();
    document.head.replaceChildren();
    global.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
    jest.restoreAllMocks();
});

test.each([
    ['network', 'app-entry.json'],
    ['identity', 'does not match'],
    ['script', 'application script'],
])('startup reports %s failure and offers a retry', async (stage, expected) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    AbortSignal.timeout = () => new AbortController().signal;
    global.fetch = async () => {
        if (stage === 'network') throw new Error('private details');
        const build = {id: 'test', channel: 'shipped', version: '1.0.0', builtAt: '2026-01-01'};
        return {ok: true, json: async () => ({
            build: stage === 'identity' ? null : build, scripts: ['test.js'], styles: []
        })};
    };
    jest.isolateModules(() => require('../src/release/bootstrap'));
    await new Promise(resolve => setTimeout(resolve, 0));
    if (stage === 'script') {
        document.head.querySelector('script').dispatchEvent(new Event('error'));
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    const box = document.querySelector('[role="dialog"]');
    expect(box.textContent).toContain(expected);
    expect(box.textContent).not.toMatch(/private details|beta/i);
    expect(box.querySelector('button').textContent).toBe('Retry');
});
