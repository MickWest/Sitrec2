// A fixture can return early without throwing. Check case identities separately
// from the in-page assertions so a shortened run cannot silently pass.
export function checkCases({fixture, cases, bridgePackaged}, required, plan) {
    const actual = new Map();
    for (const row of cases) {
        if (!row.id || actual.has(row.id)) throw Error('Missing or duplicate case ID: ' + row.id);
        if (!row.error && !(Number.isInteger(row.assertions) && row.assertions > 0)) {
            throw Error('No assertions in ' + row.id);
        }
        actual.set(row.id, row.kind);
    }
    const expected = new Map(required.map(id => [id, fixture === 'controls' ?
        (id.startsWith('open-') ? 'navigation' : 'structure') : 'behavior']));
    if (fixture === 'core' && bridgePackaged === false) expected.delete('help-link-bridge');
    if (fixture === 'controls' || fixture === 'video') {
        const policy = fixture === 'controls' ? 'edit' : 'media';
        for (const [folder, entries] of Object.entries(plan.folders)) {
            for (const [label, , , action] of entries) {
                if (action === policy) expected.set('edit ' + folder + ' › ' + label, 'roundtrip');
            }
        }
    }
    const missing = [...expected.keys()].filter(id => actual.get(id) !== expected.get(id));
    if (missing.length) throw Error(missing.length + ' missing or misclassified cases: ' + missing.join(', '));
}

// Count each stable English menu path once. Popups, transient controls and
// translated titles have no unambiguous mapping into the blank-scene inventory.
export function summarize(fixtures) {
    const cases = fixtures.flatMap(f => f.cases);
    const errors = fixtures.reduce((n,f) => n + f.errors.length + f.console.length, 0);
    const failed = cases.filter(c => c.error).length;
    const byKind = {};
    const passed = new Set(), attempted = new Set(), behavior = new Set();
    for (const c of cases) {
        byKind[c.kind] = (byKind[c.kind] || 0) + 1;
        for (const id of c.controls) {
            attempted.add(id);
            if (!c.error) {
                passed.add(id);
                if (c.kind === 'behavior') behavior.add(id);
            }
        }
    }
    const summary = {
        cases: cases.length, failed, errors, byKind,
        assertions: cases.reduce((n,c) => n + c.assertions, 0),
        loadMs: fixtures.reduce((n,f) => n + (f.loadMs ?? 0), 0),
        inAppMs: fixtures.reduce((n,f) => n + (f.warmMs ?? 0), 0),
    };
    const snapshots = fixtures.find(f => f.fixture === 'controls')?.snapshots;
    if (snapshots?.expanded) {
        const count = rows => ({
            registered: rows.length,
            attempted: rows.filter(r => attempted.has(r.id)).length,
            inPassingCases: rows.filter(r => passed.has(r.id)).length,
            inPassingBehaviors: rows.filter(r => behavior.has(r.id)).length,
        });
        const rows = snapshots.expanded;
        summary.controls = count(rows);
        summary.menus = Object.fromEntries([...new Set(rows.map(r => r.menu))].map(key =>
            [key, count(rows.filter(r => r.menu === key))]));
        summary.native = snapshots.native?.length;
        summary.headers = snapshots.headers?.length;
        summary.untouched = rows.filter(r => !attempted.has(r.id)).map(r => ({
            id: r.id, reason: r.skip ?? 'unreached',
        }));
    }
    return summary;
}
