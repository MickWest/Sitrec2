import {parseGoToString} from '../src/GoToParser';

test.each([
    ['Bingley, 10AM', 'Bingley', '10AM'],
    ['Saturday, August 30, 2025, at 8:09 PM, South Korea', 'South Korea', 'Saturday, August 30, 2025, at 8:09 PM'],
    ['go to Bingley, 10AM', 'Bingley', '10AM'],
    ['London at noon tomorrow', 'London', 'noon tomorrow'],
    ['Paris tomorrow at noon', 'Paris', 'tomorrow at noon'],
    ['New York, NY, tomorrow at 10am', 'New York, NY', 'tomorrow at 10am'],
    ['Bingley, Jan 6, 2027, 10am', 'Bingley', 'Jan 6, 2027, 10am'],
    ['51.8, -1.8, 300, 10am', '51.8, -1.8, 300', '10am'],
    ['Bingley, 10am UTC', 'Bingley', '10am UTC'],
    ['Bingley jun 10, 6PM', 'Bingley', 'jun 10, 6PM'],
    ['Bingley jun 10 6PM', 'Bingley', 'jun 10 6PM'],
    ['Bingely jun 10, 6PM', 'Bingely', 'jun 10, 6PM'],
    ['Bingley 6PM jun 10', 'Bingley', '6PM jun 10'],
    ['go to New York June 10 2027 6PM', 'New York', 'June 10 2027 6PM'],
    ['New York 10 June 2027 at 6PM', 'New York', '10 June 2027 at 6PM'],
    ['Bingley 10AM', 'Bingley', '10AM'],
    ['51.8 -1.8 Jun 10 6PM', '51.8 -1.8', 'Jun 10 6PM'],
    ['12PM Bingley', 'Bingley', '12PM'],
    ['Bingley 12PM', 'Bingley', '12PM'],
    ['12PM, Bingley', 'Bingley', '12PM'],
    ['June 10 6PM Bingley', 'Bingley', 'June 10 6PM'],
    ['June 10 Bingley 6PM', 'Bingley', 'June 10, 6PM'],
    ['6PM Bingley June 10', 'Bingley', '6PM, June 10'],
    ['June 10, New York, 6PM', 'New York', 'June 10, 6PM'],
    ['tomorrow New York noon', 'New York', 'tomorrow, noon'],
    ['12PM UTC 51.8, -1.8', '51.8, -1.8', '12PM UTC'],
    ['Bingley sunset', 'Bingley', 'sunset'],
    ['sunrise Bingley', 'Bingley', 'sunrise'],
    ['June 10 Bingley', 'Bingley', 'June 10'],
    ['Bingley sunrise', 'Bingley', 'sunrise'],
    ['Bingley at sunrise', 'Bingley', 'sunrise'],
    ['June 10 Bingley moonset', 'Bingley', 'June 10, moonset'],
    ['moonrise Bingley June 10', 'Bingley', 'moonrise, June 10'],
    ['Bingley tomorrow at dusk', 'Bingley', 'tomorrow at dusk'],
    ['tomorrow Bingley morning', 'Bingley', 'tomorrow, morning'],
    ['Bingley an hour after sunset', 'Bingley', 'an hour after sunset'],
    ['an hour after sunset Bingley', 'Bingley', 'an hour after sunset'],
    ['June 10 Bingley an hour after sunset', 'Bingley', 'June 10, an hour after sunset'],
    ['half an hour before moonrise Bingley June 10', 'Bingley', 'half an hour before moonrise, June 10'],
    ['Bingley June 10 1 hour 30 minutes after sunset', 'Bingley', 'June 10 1 hour 30 minutes after sunset'],
])('dialog and chat both split %s', (text, location, time) => {
    for (const chat of [false, true]) {
        expect(parseGoToString(text, {chat})).toEqual({kind: 'location', location, time});
    }
});

test.each(['New York, NY', 'Area 51', '1600 Pennsylvania Avenue', 'North Bend', 'West Hollywood', 'June Lake', 'Mayfield'])('keeps the whole place name %s', text => {
    expect(parseGoToString(text)).toEqual({kind: 'location', location: text});
});

test.each(['Bingley, 25:00', 'go to London and set fov to 60', 'go back', 'why is the sky blue', 'Bingley, tomorrow at 25:00',
    '12PM Bingley 6PM', 'June 10 Bingley July 12', 'now Bingley tomorrow',
    'before sunset', 'Bingley two parsecs before sunset', 'an hour after',
    'Bingley an hour after sunset 6PM'])('does not partly execute %s', text => {
    expect(parseGoToString(text)).toBeNull();
});

test('bare numbers remain chat replies, explicit frames navigate', () => {
    expect(parseGoToString('2')).toEqual({kind: 'frame', frame: 2});
    expect(parseGoToString('2', {chat: true, allowBarePlace: true})).toBeNull();
    expect(parseGoToString('go to frame 2', {chat: true})).toEqual({kind: 'frame', frame: 2});
});

test('date and coordinate commas are not mistaken for multiple commands', () => {
    expect(parseGoToString('Jan 6, 2027')).toEqual({kind: 'time', time: 'Jan 6, 2027'});
    expect(parseGoToString('40, -74, 300')).toEqual({kind: 'location', location: '40, -74, 300', coordinates: expect.objectContaining({lat: 40, lon: -74, alt: 300})});
});

test.each(['yesterday', 'tomorrow', 'now', 'time to 10AM', 'set time to 10AM', 'set time 2',
    'Sunset', 'Sunrise', 'Moonset', 'moonrise', 'morning', 'evening', 'night', 'dusk', 'dawn'])('chat and dialog share time grammar: %s', text => {
    expect(parseGoToString(text, {chat: true})).toEqual(parseGoToString(text));
    expect(parseGoToString(text).kind).toBe('time');
});

describe('ambiguous text', () => {
    // A time word and a comma at the START is a "City, State" name. Without the
    // comma, "sunrise Bingley" is Bingley at sunrise (in the table above).
    test.each(['Sunrise, Florida', 'Midnight, Mississippi', 'Dawn, Texas', 'Sunrise , Florida', 'Hartford CT', 'Lisbon, PT',
        '5th Avenue'])(
        'keeps the place name that starts with a time word and a comma: %s', text => {
            expect(parseGoToString(text)).toEqual({kind: 'location', location: text});
        });

    test.each([
        ['Midnight, Mississippi, 9pm', 'Midnight, Mississippi', '9pm'],
        ['Hartford CT 3pm', 'Hartford CT', '3pm'],
        ['Lisbon, PT, 3pm', 'Lisbon, PT', '3pm'],
        ['Bingley 3pm BST', 'Bingley', '3pm BST'],
        ['Bingley, 2024-01-06 15:20:00,123', 'Bingley', '2024-01-06 15:20:00,123'],
        ['Bingley 6th January 2024 at 3:20 p.m.', 'Bingley', '6th January 2024 at 3:20 p.m.'],
        ['Bingley 2130 hours', 'Bingley', '2130 hours'],
    ])('a time word inside the place name stays there: %s', (text, location, time) => {
        expect(parseGoToString(text)).toEqual({kind: 'location', location, time});
    });

    test.each(['12 noon', '3:20 p.m.', '2130 hours', '1520Z', '3pm EST', '9 p.m. ET', '15:20 UTC+05:30', '15:20+05:30',
        '6 Jan 2024', '06JAN2024', '2024:01:06 15:20:00', '20240106T152000Z', '25/12/2024', '06.01.2024',
        'Sat Jan 06 2024 07:20:00 GMT-0800 (Pacific Standard Time)', 'January 6th, 2024'])('%s is a time', text => {
        expect(parseGoToString(text)).toEqual({kind: 'time', time: text});
    });

    // Declined dates must fail: not become coordinates (MGRS reads "6 Jan 24"),
    // not reach the geocoder, and not lend a number to the place name.
    test.each(['6 Jan 24', '06JAN24', '15 Mar 23', '4 Jul 23 21:30', '1/6/24', "January 6, '24", 'Bingley 6 Jan 24 3pm',
        '9:00-10:00', '15:20-16:00', 'Jan 6 1520Z', '1520 UTC', '15:20 IST', 'January 2024', '3 o\'clock', '15h20',
        '2024-01-06T15:20:00Z+08:00', 'EST'])('declines %s', text => {
        expect(parseGoToString(text)).toBeNull();
    });

    // A zone the time grammar refused is not a place to geocode: two zones that
    // do not agree, or an offset outside UTC-12..+14.
    test.each(['3pm EST UTC', '3pm EST GMT', '15:20 EST PST', '15:20 UTC+15', '15:20 UTC-13', '15:20 EST+5',
        'Bingley 3pm EST UTC'])('declines the zone conflict %s', text => {
        expect(parseGoToString(text)).toBeNull();
    });

    test('a time with a spaced offset that is also a coordinate is declined, attached it is a time', () => {
        // 15°20' N, 5°30' E, or 15:20 at UTC+05:30.
        expect(parseGoToString('15:20 +05:30')).toBeNull();
        expect(parseGoToString('15:20+05:30')).toEqual({kind: 'time', time: '15:20+05:30'});
    });

    test.each(['12:30 -12:30', '33:53:05N 151:12:34E', '12:30:45 N 045:10:20 E', '15:20 16:30', '12-30-45N 045-10-20E',
        '12 30', '06.01 12.5'])('%s stays a coordinate', text => {
        expect(parseGoToString(text)).toEqual(expect.objectContaining({kind: 'location', coordinates: expect.any(Object)}));
    });

    test.each(['2024', '1520', '2130', '20240106', '1704554400', '06.01', '-0800'])('%s stays a frame number', text => {
        expect(parseGoToString(text).kind).toBe('frame');
    });

    test('no coordinate in a supported format is read as a time', () => {
        let seed = 12345;
        const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        const pad = n => String(n).padStart(2, '0');
        const dms = v => [Math.floor(v), Math.floor(v % 1 * 60), Math.floor(v * 60 % 1 * 60)];
        let checked = 0;
        for (let i = 0; i < 400; i++) {
            // Small values too: those are the ones that fit inside a clock.
            const lat = (random() * 2 - 1) * (i % 2 ? 89 : 23), lon = (random() * 2 - 1) * (i % 3 ? 179 : 14);
            const [a, b, c] = dms(Math.abs(lat)), [d, e, f] = dms(Math.abs(lon));
            const ns = lat < 0 ? 'S' : 'N', ew = lon < 0 ? 'W' : 'E', sign = lon < 0 ? '-' : '';
            for (const text of [
                `${lat.toFixed(4)}, ${lon.toFixed(4)}`, `${lat.toFixed(4)} ${lon.toFixed(4)}`,
                `${a}:${pad(b)}:${pad(c)}${ns} ${d}:${pad(e)}:${pad(f)}${ew}`, `${a}:${pad(b)} ${sign}${d}:${pad(e)}`,
                `${a}:${pad(b)}:${pad(c)} ${sign}${d}:${pad(e)}:${pad(f)}`, `${a}-${pad(b)}-${pad(c)} ${sign}${d}-${pad(e)}-${pad(f)}`,
                `${a}°${b}'${c}"${ns} ${d}°${e}'${f}"${ew}`, `${a} ${b} ${c} ${d} ${e} ${f}`,
            ]) {
                const result = parseGoToString(text);
                if (!result) continue;
                checked++;
                expect({text, kind: result.kind, time: result.time}).toEqual({text, kind: 'location', time: undefined});
            }
        }
        expect(checked).toBeGreaterThan(2500);
    });
});

describe('weekdays', () => {
    // A weekday alone at the start, then a space, starts a place name (the name rule).
    // "Sun" alone is the Sun. A weekday, a comma and a US state is a town.
    test.each(['Friday Harbor', 'Friday Harbor, WA', 'Sun City', 'Sun Valley, Idaho', 'Sunday River', 'Rising Sun',
        'Saturday Market', 'Wednesday Bingley', 'Sunday, Texas', 'sun', 'Bingley sun'])('%s is a place', text => {
        expect(parseGoToString(text)).toEqual({kind: 'location', location: text});
    });

    test.each([
        ['Bingley Wednesday', 'Bingley', 'Wednesday'],
        ['Bingley, Wednesday 9pm', 'Bingley', 'Wednesday 9pm'],
        ['Wednesday, Bingley', 'Bingley', 'Wednesday'],
        ['Wednesday. Bingley', 'Bingley', 'Wednesday'],
        ['Wed. Bingley', 'Bingley', 'Wed'],
        ['Wednesday in Bingley', 'Bingley', 'Wednesday'],
        ['on Wednesday Bingley', 'Bingley', 'on Wednesday'],
        ['next Wednesday Bingley', 'Bingley', 'next Wednesday'],
        ['next Friday, New York', 'New York', 'next Friday'],
        ['Wednesday 9pm Bingley', 'Bingley', 'Wednesday 9pm'],
        ['Wednesday 51.8, -1.8', '51.8, -1.8', 'Wednesday'],
        ['Friday Harbor 9pm', 'Friday Harbor', '9pm'],
        ['Friday Harbor next Friday', 'Friday Harbor', 'next Friday'],
        ['Rising Sun, MD, Sunday 9pm', 'Rising Sun, MD', 'Sunday 9pm'],
        ['Wednesday Bingley 9pm', 'Wednesday Bingley', '9pm'],
    ])('%s', (text, location, time) => {
        const result = parseGoToString(text);
        expect({kind: result.kind, location: result.location, time: result.time}).toEqual({kind: 'location', location, time});
    });

    test.each(['Wednesday', 'Wed', 'last Monday', 'next Friday', 'next Friday at 9pm', 'Saturday sunset'])('%s is a time in Go To and chat', text => {
        expect(parseGoToString(text)).toEqual({kind: 'time', time: text});
        expect(parseGoToString(text, {chat: true})).toEqual({kind: 'time', time: text});
    });

    // "this Wednesday" can be the last one or the next one: refused, not a place search.
    test.each(['this Wednesday', 'Bingley this Wednesday', 'this Friday 9pm Bingley'])('declines %s', text => {
        expect(parseGoToString(text)).toBeNull();
    });

    test('a direction can go with a weekday', () => {
        expect(parseGoToString('Bingley next Friday looking north')).toEqual(
            {kind: 'location', location: 'Bingley', time: 'next Friday', heading: 0, direction: 'north'});
    });
});

test.each(['Cape May 1700 Beach Ave', 'Frankfurt am Main', 'Area 51'])('a place with a month or "am" in it stays a place: %s', text => {
    expect(parseGoToString(text)).toEqual({kind: 'location', location: text});
});
