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
    h.snapshot('initial');
}
