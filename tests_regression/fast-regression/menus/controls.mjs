export async function controls(h) {
    const menus = h.roots();
    const expand = g => {
        for (const f of g.folders) if (!f._hidden) {
            f.open();
            expand(f);
        }
    };
    for (const [id, g] of menus) {
        await h.test('open-' + id, async () => {
            try {
                g.open();
                expand(g);
                if (id === 'effects') await ViewMan.list.lookView.data._thermalLoading;
                if (id === 'physics') await h.until(() => guiMenus.scenarios.folders.every(
                    f => f.controllersRecursive().length), 'scenario actions');
                expand(g);
                for (const d of g.domElement.querySelectorAll('details')) d.open = true;
                await h.frames();
                const rect = g.$children.getBoundingClientRect();
                h.assert(!g._closed && rect.width && rect.height, 'Menu did not open');
                h.assert(g.controllersRecursive().length > 0, 'Empty menu');
            } finally { g.close(); }
            h.assert(g._closed, 'Menu did not close');
        }, 'navigation');
    }
    h.snapshot('expanded');
    const registered = new Set(menus.flatMap(([,g]) => g.controllersRecursive()));
    const extras = [...document.querySelectorAll('.controller')].map(el => el._sitrecController)
        .filter(c => c && !registered.has(c));
    h.snapshots.headers = extras.map(c => [h.key(c), String(c.property)]);
    const widgets = menus.flatMap(([id, g]) => [...g.domElement.querySelectorAll(
        'input,button,select,textarea,summary,[role=button]')].filter(el =>
        !el.closest('.controller') && !el.matches('.lil-folder-toggle,.title')).map(el =>
        [id, el.tagName, el.type || '', el.className]));
    h.snapshots.native = widgets;

    // Freeze the set of safe operations before changing anything. A new control,
    // a renamed property or a changed widget must be reviewed before use.
    const expected = new Map();
    for (const [prefix, list] of Object.entries(h.plan.folders)) {
        for (const [name, type, property, policy, options] of list) {
            const key = prefix + ' › ' + name;
            if (key === 'help › Documentation › Download MCP Bridge' && h.plan.bridgePackaged === false) continue;
            if (expected.has(key)) throw Error('Duplicate plan entry ' + key);
            expected.set(key, {type, property, policy, options});
        }
    }
    const pending = new Set(expected.keys());
    const approved = new Map();
    const issues = h.snapshots.differences = [];
    const items = menus.flatMap(([, g]) => g.controllersRecursive());
    for (const [i, row] of h.snapshots.expanded.entries()) {
        const ref = expected.get(row.id), c = items[i];
        if (!ref || !pending.delete(row.id)) issues.push('New or duplicate ' + row.id);
        else if (ref.type !== row.type || ref.property !== row.property) issues.push('Changed binding ' + row.id);
        else if (!c.domElement.isConnected || !h.widget(c)?.isConnected) issues.push('Detached ' + row.id);
        else if (c.$select && row.choices !== c._values.length) issues.push('Options mismatch ' + row.id);
        else if (['edit','conditional'].includes(ref.policy) && ['check','number','color','select'].includes(row.type)) {
            if (c.$select) {
                row.options = [...c.$select.options].map(o => o.textContent);
                if (JSON.stringify(row.options) !== JSON.stringify(ref.options)) {
                    issues.push('Unreviewed options ' + row.id);
                    continue;
                }
            }
            approved.set(c, row);
        } else row.skip = ref.policy || 'inspect';
    }
    for (const id of pending) issues.push('Missing ' + id);
    await h.test('registered-controls', () => {
        h.assert(!issues.length, issues.length + ' inventory differences: ' + issues.slice(0,5).join(', '));
        h.assert(approved.size > 0, 'No approved inputs');
    }, 'structure');
    await h.test('native-controls', () => {
        h.assert(JSON.stringify(widgets) === JSON.stringify(h.plan.native), 'Native menu widgets changed');
    }, 'structure');
    await h.test('view-headers', () => {
        const sorted = rows => JSON.stringify(rows.map(r => JSON.stringify(r)).sort());
        h.assert(sorted(h.snapshots.headers) === sorted(h.plan.headers), 'Header controls changed');
    }, 'structure');

    async function visit(g) {
        // Use the same title checkbox the user would click to activate nested
        // controls. Never remove inert, force-enable, or call setValue directly.
        const gate = g.controllers.find(c => c.property === 'flockEnabled') || g._folderToggle;
        const activate = approved.has(gate) && !h.blocked(gate) && gate.getValue() === false &&
            g.controllersRecursive().some(c => approved.has(c) && ['hidden','inert'].includes(h.blocked(c)));
        const toggle = on => h.test((on ? 'enable ' : 'restore ') + h.key(gate), () => {
            h.set(gate, on);
            h.assert(gate.getValue() === on, 'Folder toggle did not apply');
        }, 'prerequisite');
        if (gate) await h.exercise(gate, approved.get(gate));
        if (activate) {
            await toggle(true);
            await h.frames(1); // .listen() synchronizes defaults selected by the title switch.
        }
        try {
            for (const c of [...g.controllers]) if (c !== gate) await h.exercise(c, approved.get(c));
            for (const f of [...g.folders]) await visit(f);
        } finally {
            if (activate) await toggle(false);
        }
    }
    for (const [, g] of menus) {
        g.open();
        await h.frames(1);
        try { await visit(g); } finally { g.close(); }
    }
    await h.test('required-edits', () => {
        const missed = [...approved.values()].filter(row =>
            expected.get(row.id).policy === 'edit' && !row.alternatives);
        h.assert(!missed.length, 'Required inputs no longer usable: ' + missed.map(r => r.id).join(', '));
    }, 'structure');
}
