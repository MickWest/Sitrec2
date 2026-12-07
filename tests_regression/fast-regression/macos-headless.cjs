// The visual baselines on this Mac were made with Metal. Check the GPU before
// comparing screenshots so a SwiftShader fallback cannot masquerade as a UI diff.
async function openGuardedMacContext(guard, playwright, {args, viewport, deviceScaleFactor, ignoreHTTPSErrors}) {
    const browser = await guard.launchHeadless(playwright, {
        args: [...args, '--enable-gpu', '--use-angle=metal'],
    });
    try {
        const context = await browser.newContext({viewport, deviceScaleFactor, ignoreHTTPSErrors});
        const page = await context.newPage();
        const renderer = await page.evaluate(() => {
            const gl = document.createElement('canvas').getContext('webgl2');
            const info = gl?.getExtension('WEBGL_debug_renderer_info');
            return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
        });
        if (!renderer || !/metal/i.test(renderer) || /swiftshader|software/i.test(renderer)) {
            throw new Error(`Metal is required for these baselines. WebGL reported: ${renderer ?? 'unavailable'}`);
        }
        console.log('Regression GPU:', renderer);
        await page.close();
        return {renderer, newPage: () => context.newPage(), close: () => browser.close()};
    } catch (error) {
        await browser.close();
        throw error;
    }
}

module.exports = {openGuardedMacContext};
