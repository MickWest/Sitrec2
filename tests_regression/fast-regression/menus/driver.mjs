// This function is installed as a Playwright JSHandle once per fixture. Everything inside
// it runs in the application realm. No injected code or test API ships in the app.
export function install({locale, fixture, plan}) {
    const cases = [], seen = new Set(), snapshots = {};
    const label = s => String(s ?? '').replace(/^\*/, '').trim().replace(/^Server \(.*\) \d+$/, 'Server');
    const roots = () => Object.entries(guiMenus).filter(([id, g]) => g?._menuId === id);
    function path(c) {
        const segments = [label(c._name)];
        for (let g = c.parent; g; g = g.parent) {
            if (g._menuId && guiMenus[g._menuId] === g && !g.parent) {
                segments.unshift(g._menuId);
                return segments;
            }
            segments.unshift(label(g._title || g.$title?.textContent));
        }
        return ['popup', ...segments];
    }
    const key = c => path(c).join(' › ');
    const widget = c => c._folderToggleBox?.matches('input') ? c._folderToggleBox : c.$button || c.$select || c.$input;
    function blocked(c) {
        if (!c.domElement.isConnected) return 'detached';
        if (c._disabled || widget(c)?.disabled || widget(c)?.readOnly) return 'disabled';
        if (widget(c)?.closest('[inert]')) return 'inert';
        for (let p = c; p; p = p.parent) if (p._hidden) return 'hidden';
        return '';
    }
    function reveal(c) {
        const parents = [];
        for (let g = c.parent; g; g = g.parent) parents.unshift(g);
        for (const g of parents) if (g._closed) g.open();
        const el = widget(c);
        for (let p = el?.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
        const reason = blocked(c);
        if (!el || reason) throw Error(key(c) + ': ' + (reason || 'no input'));
        return el;
    }
    function find(id, predicate) {
        const hits = guiMenus[id].controllersRecursive().filter(predicate);
        if (hits.length !== 1) throw Error(id + ': expected one match, got ' + hits.length);
        return hits[0];
    }
    function get(id, ...names) {
        try {
            return find(id, c => {
                const p = path(c).slice(1);
                return p.length === names.length && p.every((v, i) => v === label(names[i]));
            });
        } catch (error) {
            throw Error([id, ...names].join(' › ') + ': ' + error.message);
        }
    }
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    async function frames(n = 2) {
        for (let i = 0; i < n; i++) await frame();
    }
    async function until(predicate, why, ms = 2500) {
        const start = performance.now();
        do {
            const result = predicate();
            if (result) return result;
            await frame();
        } while (performance.now() - start < ms);
        throw Error('Timed out: ' + why);
    }
    let current;
    function touch(c) {
        const id = key(c);
        if (!current.controls.includes(id)) current.controls.push(id);
    }
    function click(c) {
        const el = reveal(c);
        touch(c);
        el.click();
    }
    function set(c, value) {
        const el = reveal(c);
        touch(c);
        const fire = name => el.dispatchEvent(new Event(name, {bubbles: true}));
        if (el.tagName === 'SELECT') {
            const index = c._values.indexOf(value);
            if (index < 0 || !el.options[index] || el.options[index].disabled) throw Error('Unavailable choice for ' + key(c));
            el.selectedIndex = index;
            fire('change');
        } else if (el.type === 'checkbox') {
            if (el.checked !== value) el.click();
        } else if (el.type === 'color') {
            el.value = value;
            fire('input');
            fire('change');
        } else if (el.tagName === 'INPUT') {
            el.focus({preventScroll: true});
            el.value = String(value);
            fire('input');
            el.blur();
        } else throw Error('Unsupported widget ' + key(c));
    }
    function assert(ok, why) {
        if (!ok) throw Error(why || 'Assertion failed');
        current.assertions++;
    }
    async function test(id, fn, kind = 'behavior') {
        if (!id || seen.has(id)) throw Error('Missing or duplicate menu case ID: ' + id);
        seen.add(id);
        const row = current = {id, kind, controls: [], assertions: 0};
        cases.push(row);
        const start = performance.now();
        try {
            await fn();
            if (!row.assertions) throw Error('No assertions');
        } catch (error) {
            row.error = error.message || String(error);
        } finally {
            row.ms = +(performance.now() - start).toFixed(2);
            current = null;
        }
    }
    function snapshot(name) {
        const entries = [];
        for (const [id, g] of roots()) {
            for (const c of g.controllersRecursive()) {
                const el = widget(c);
                const type = el?.tagName === 'SELECT' ? 'select' : el?.tagName === 'BUTTON' ? 'button'
                    : el?.type === 'checkbox' ? 'check' : el?.type === 'color' ? 'color'
                    : c.domElement.classList.contains('number') ? 'number' : 'text';
                entries.push({id: key(c), menu: id, type, property: String(c.property), blocked: blocked(c),
                    choices: c.$select ? c.$select.options.length : undefined});
            }
        }
        snapshots[name] = entries;
    }
    return {locale, fixture, plan, cases, snapshots, roots, key, label, widget, blocked, reveal, find, get,
        click, set, touch, test, assert, frames, until, snapshot};
}
