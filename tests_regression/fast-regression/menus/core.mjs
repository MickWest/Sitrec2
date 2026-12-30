export async function core(h) {
    await h.test('main-fov', async () => {
        const c = h.get('view', 'Main FOV'), camera = NodeMan.get('mainCamera').camera;
        const start = camera.fov;
        try {
            for (const value of [46,36]) {
                const prior = ViewMan.list.mainView.data.renderer.info.render.frame;
                h.set(c, value);
                const expected = camera.zoom / Math.tan(value * Math.PI / 360);
                h.assert(Math.abs(camera.projectionMatrix.elements[5] - expected) < 1e-7, 'Projection stale');
                await h.until(() => ViewMan.list.mainView.data.renderer.info.render.frame !== prior, 'new Main render');
                h.assert(Math.abs(camera.projectionMatrix.elements[5] - expected) < 1e-7, 'Wrong projection after render');
            }
        } finally { h.set(c, start); }
        h.assert(camera.fov === start, 'FOV restore');
    });
    await h.test('look-display', () => {
        const c = h.find('showhide', c => c.property === 'visible' && c.object?.id === 'lookView');
        const view = ViewMan.list.lookView.data;
        h.assert(view.visible, 'Look initially hidden');
        try {
            h.click(c);
            h.assert(view.div.style.display === 'none', 'Look did not hide');
        } finally { h.set(c, true); }
        h.assert(view.div.style.display !== 'none', 'Look did not return');
    });
    await h.test('file-pointing-review', async () => {
        const selector = '#pointing-review';
        h.assert(!document.querySelector(selector), 'Review already open');
        h.click(h.get('file', 'File Analysis', 'MISB Pointing Review...'));
        const dialog = await h.until(() => document.querySelector(selector + '[open]'), 'Pointing Review dialog');
        try {
            const files = dialog.querySelector('[data-id="files"]');
            h.assert(dialog.offsetWidth && files?.multiple && files.accept.split(',').includes('.ts'),
                'Review must accept multiple recordings');
            h.assert(dialog.querySelector('[data-id="save"]').disabled, 'No observations to export yet');
        } finally {
            dialog.querySelector('[data-id="close"]').click();
        }
        h.assert(!dialog.isConnected, 'Review did not close');
    });
    await h.test('compare-tracks', async () => {
        const selector = '#track-comparison';
        h.assert(!document.querySelector(selector), 'Comparison already open');
        h.click(h.get('contents', 'Compare Tracks…'));
        const panel = await h.until(() => document.querySelector(selector), 'Track comparison panel');
        try {
            const tracks = panel.querySelectorAll('[data-id="choices"] select');
            h.assert(panel.offsetWidth && tracks.length === 2, 'Expected a pair of track selectors');
            h.assert(tracks[0].getAttribute('aria-label') === 'Track A interval 1' &&
                tracks[1].getAttribute('aria-label') === 'Track B interval 1', 'Wrong comparison sides');
            if (tracks[0].value && tracks[1].value) {
                const [a, b] = Array.from(tracks, el => el.value);
                panel.querySelector('[data-id="swap"]').click();
                const swapped = panel.querySelectorAll('[data-id="choices"] select');
                h.assert(a !== b && swapped[0].value === b && swapped[1].value === a, 'Swap did not reverse the pair');
            } else {
                h.assert(panel.querySelector('[data-id="csv"]').disabled, 'No paired tracks to export yet');
            }
        } finally {
            panel.querySelector('[data-id="close"]').click();
        }
        h.assert(!panel.isConnected, 'Comparison did not close');
    });
    h.snapshot('initial');
}
