// Native editors are not lil-gui controllers. Drive their DOM events and check
// the same backing state that other menus and the renderer consume.
export async function editors(h) {
    const fire = (element, type) => element.dispatchEvent(new Event(type, {bubbles: true}));
    const change = (element, value) => {
        element.value = value;
        fire(element, 'change');
    };
    const time = guiMenus.time;
    const field = id => time.domElement.querySelector('[data-id="' + id + '"]');
    const action = id => time.domElement.querySelector('[data-action="' + id + '"]');
    const clock = NodeMan.get('dateTimeStart');

    await h.test('time-calendar-and-undo', async () => {
        time.open();
        const start = clock.dateStart.getTime();
        const target = field('target'), zone = field('zone');
        const oldTarget = target.value, oldZone = zone.value;
        try {
            action('utc').click();
            change(target, 'start');
            change(field('calendar'), '2024-02-29');
            h.assert(clock.dateStart.toISOString().startsWith('2024-02-29T'), 'Calendar rejected leap day');
            const second = time.domElement.querySelector('[data-part="second"]');
            const before = clock.dateStart.getTime();
            const next = (clock.dateStart.getUTCSeconds() + 1) % 60;
            change(second, String(next));
            h.assert(clock.dateStart.getUTCSeconds() === next, 'Clock edit did not reach the scene');
            action('undo').click();
            h.assert(clock.dateStart.getTime() === before, 'Time undo missed the previous edit');
            action('undo').click();
            h.assert(clock.dateStart.getTime() === start, 'Time undo failed to restore the original date');
        } finally {
            change(target, oldTarget);
            change(zone, oldZone);
            time.close();
        }
    });
    await h.test('time-play-and-speed', () => {
        time.open();
        const speed = field('speed'), oldSpeed = Sit.simSpeed;
        try {
            for (const multiplier of [5,10,60,300,1]) {
                change(speed, String(multiplier));
                h.assert(Sit.simSpeed === multiplier, 'Speed did not change to ' + multiplier);
            }
            action('play').click();
            h.assert(!par.paused, 'Play did not advance playback');
            action('play').click();
            h.assert(par.paused, 'Play did not pause playback');
        } finally {
            if (!par.paused) action('play').click();
            change(speed, String(oldSpeed));
            time.close();
        }
    });
    await h.test('satellite-search-and-clear', async () => {
        const menu = guiMenus.satellites;
        menu.open();
        const search = menu.domElement.querySelector('[data-id="search"]');
        const source = h.find('satellites', c => c.property === 'nameFilter');
        try {
            search.value = '25544';
            fire(search, 'input');
            h.assert(source.getValue() === search.value, 'Search did not update the catalog filter');
            const clear = menu.domElement.querySelector('[data-id="clear"]');
            await h.until(() => !clear.disabled, 'Satellite editor did not enable Clear');
            clear.click();
            h.assert(source.getValue() === '' && search.value === '', 'Clear left a filter');
        } finally { menu.close(); }
    });
    await h.test('satellite-selection', async () => {
        const menu = guiMenus.satellites;
        menu.open();
        const select = menu.domElement.querySelector('[data-id="show"]');
        const source = key => h.find('satellites', c => c.property === key);
        const global = source('showSatellites');
        const categories = ['showStarlink','showISS','showBrightest','showOtherSatellites'].map(source);
        const old = [global,...categories].map(c => c.getValue());
        try {
            for (const [preset, bits] of Object.entries({all:'1111', starlink:'1000', iss:'0100', brightest:'0010'})) {
                change(select, preset);
                h.assert(global.getValue() && categories.map(c => +c.getValue()).join('') === bits,
                    'Wrong satellite groups for ' + preset);
            }
            change(select,'hidden');
            h.assert(!global.getValue(), 'Satellite display still on');
        } finally {
            change(select,'all');
            await h.frames();
            for (const [i,c] of [global,...categories].entries()) if (c.getValue() !== old[i]) {
                h.widget(c).click();
                h.assert(c.getValue() === old[i], 'Restore failed for ' + c.property);
            }
            menu.close();
        }
    });

    for (const [id, suffix] of [['mainView','Main'],['lookView','Look']]) {
        await h.test('header-' + id, async () => {
            const gui = NodeMan.get(id).uiBar.titleMenu;
            const tap = () => {
                for (const type of ['pointerdown','pointerup']) gui.$title.dispatchEvent(
                    new PointerEvent(type, {bubbles:true, pointerType:'mouse', isPrimary:true, pointerId:1}));
            };
            tap();
            try {
                h.assert(!gui._closed, 'Header tap failed');
                for (const name of ['Measurements','Labels','Pins','Lat/Lon Grid']) {
                    const source = h.find('showhide', c => c._name === name + ' in ' + suffix);
                    const matches = gui.controllersRecursive().filter(c =>
                        c.property === source.property && c.object === source.object);
                    h.assert(matches.length === 1, 'Missing ' + name + ' mirror');
                    const twin = matches[0], old = source.getValue();
                    try {
                        h.click(twin);
                        h.assert(source.getValue() === !old, name + ' mirror did not update source');
                        await h.until(() => h.widget(source).checked === !old, 'source checkbox');
                    } finally { h.set(twin, old); }
                    h.assert(source.getValue() === old, 'Restore failed for ' + name);
                }
            } finally { if (!gui._closed) tap(); }
            h.assert(gui._closed, 'Header did not close');
        });
    }
}
