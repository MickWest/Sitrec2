const {openGuardedMacContext} = require('../tests_regression/fast-regression/macos-headless.cjs');

function fakeBrowser(renderer) {
    const probe = {evaluate: jest.fn().mockResolvedValue(renderer), close: jest.fn()};
    const context = {newPage: jest.fn().mockResolvedValueOnce(probe).mockResolvedValue('sitch page')};
    const browser = {newContext: jest.fn().mockResolvedValue(context), close: jest.fn()};
    return {guard: {launchHeadless: jest.fn().mockResolvedValue(browser)}, browser, context, probe};
}

const options = {channel: 'chrome', args: ['--mute-audio'], viewport: {width: 1920, height: 1080},
    deviceScaleFactor: 1, ignoreHTTPSErrors: true};

test('uses the guarded shell and verifies Metal before giving the suite a page', async () => {
    const renderer = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)';
    const {guard, browser, probe} = fakeBrowser(renderer);
    const context = await openGuardedMacContext(guard, {}, options);
    expect(guard.launchHeadless).toHaveBeenCalledWith({}, {args: ['--mute-audio', '--enable-gpu', '--use-angle=metal']});
    expect(browser.newContext).toHaveBeenCalledWith({viewport: options.viewport, deviceScaleFactor: 1, ignoreHTTPSErrors: true});
    expect(probe.close).toHaveBeenCalledTimes(1);
    expect(context.renderer).toBe(renderer);
    expect(await context.newPage()).toBe('sitch page');
    await context.close();
    expect(browser.close).toHaveBeenCalledTimes(1);
});

test.each([null, 'ANGLE (Google, Vulkan, SwiftShader)', 'Software Metal Renderer'])(
    'rejects an incompatible or unknown renderer (%s) before screenshot comparison', async renderer => {
        const {guard, browser, context} = fakeBrowser(renderer);
        await expect(openGuardedMacContext(guard, {}, options)).rejects.toThrow('Metal is required');
        expect(context.newPage).toHaveBeenCalledTimes(1);
        expect(browser.close).toHaveBeenCalledTimes(1);
    });
