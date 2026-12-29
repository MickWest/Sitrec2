export function roundtrips(h) {
    // NumberController does not snap typed values. Use one normal step where
    // possible and never expand slider bounds. Log sliders store log10(value).
    function alternate(c, original, type) {
        if (type === 'check') return typeof original === 'boolean' ? [!original] : [];
        if (type === 'color') return [original === '#264d73' ? '#a48263' : '#264d73'];
        if (type === 'select') {
            const enabled = (_, i) => c.$select.options[i] && !c.$select.options[i].disabled;
            const values = c._values.filter(enabled);
            if (!values.includes(original)) return [];
            return [...new Set(values)].filter(v => v !== original && v != null && v !== '');
        }
        const min = c._min ?? -Infinity, max = c._max ?? Infinity;
        if (!Number.isFinite(original) || original < min || original > max) return [];
        const step = c._step > 0 ? c._step : 1;
        for (const delta of [step, -step]) {
            const n = +(original + delta).toPrecision(12);
            if (n >= min && n <= max && n !== original && Number.isFinite(n)) return [n];
        }
        return [];
    }
    async function exercise(c, row) {
        if (!row) return;
        const reason = h.blocked(c);
        if (reason) { row.skip = reason; return; }
        const read = () => row.type === 'color' ? c.save().toLowerCase() : c.getValue();
        const original = read();
        const values = alternate(c, original, row.type);
        if (!values.length) { row.skip = 'no reversible alternative'; return; }
        const el = h.widget(c);
        const change = value => {
            h.set(c, c._isLog ? 10 ** value : value);
            const actual = read();
            const equal = row.type === 'number' ? Math.abs(actual - value) <= 1e-10 * Math.max(Math.abs(value), 1) : actual === value;
            h.assert(equal, 'Expected ' + value + ', got ' + actual);
            if (row.type === 'check') h.assert(el.checked === value, 'Checkbox out of sync');
            if (row.type === 'select') h.assert(c._values[el.selectedIndex] === value, 'Selection out of sync');
            if (row.type === 'color') h.assert(el.value === value, 'Swatch out of sync');
            if (row.type === 'number') h.assert(Number.isFinite(parseFloat(el.value)), 'Invalid numerical display');
        };
        await h.test('edit ' + row.id, async () => {
            h.assert(h.key(c) === row.id, 'Control moved during earlier edits');
            if (row.type === 'check' && el.checked !== original) {
                await h.until(() => el.checked === original, 'Checkbox did not reflect active folder settings', 600);
            }
            if (row.type === 'select') {
                h.assert(JSON.stringify(row.options) === JSON.stringify([...el.options].map(o => o.textContent)),
                    'Options changed before edit');
            }
            try {
                for (const value of values) change(value);
            } finally { change(original); }
            row.alternatives = values.length;
        }, 'roundtrip');
    }


    h.exercise = exercise;
    h.exerciseGroup = async (...path) => {
        const prefix = path.join(' › ');
        h.snapshot('loaded');
        const rows = h.snapshots.loaded;
        const selected = rows.filter(row => row.id.startsWith(prefix + ' › '));
        let count = 0;
        for (const row of selected) {
            const names = row.id.split(' › '), name = names.pop();
            const spec = h.plan.folders[names.join(' › ')]?.find(r => r[0] === name);
            if (spec?.[3] !== 'media') continue;
            if (spec[1] !== row.type || spec[2] !== row.property) throw Error('Changed ' + row.id);
            const c = h.get(...names, name);
            await exercise(c, row);
            count++;
        }
        const required = Object.entries(h.plan.folders).filter(([k]) => k === prefix || k.startsWith(prefix + ' › '))
            .flatMap(([,specs]) => specs.filter(r => r[3] === 'media'));
        if (!count || count !== required.length || selected.some(row => row.skip)) {
            throw Error('Missing or inaccessible media inputs in ' + prefix);
        }
    };
}
