// Go To text that combines a place, a date, a time and a direction, in every
// order and with different punctuation. Each case is checked against an oracle:
// the place must be exact, the heading must be the direction's, and the time must
// resolve to the same instant as the date and time typed alone.
import {parseGoToString} from '../src/GoToParser';
import {resolveDateTimeString} from '../src/DateTimeParser';

const NOW = new Date('2025-06-10T12:34:56.789Z');
// Bingley, for sunset; the oracle uses the same place on both sides.
const OPTIONS = {baseDate: NOW, now: NOW, offsetHours: 0, location: {lat: 53.85, lon: -1.84}};
const instant = text => resolveDateTimeString(text, OPTIONS)?.toISOString() ?? null;

const PLACES = [
    {text: 'Bingley'}, {text: 'New York'}, {text: 'Charlotte, North Carolina'}, {text: 'West Virginia'},
    {text: 'South Bend'}, {text: 'Frankfurt am Main'}, {text: 'Sunrise, Florida'}, {text: 'Area 51'},
    {text: '51.8, -1.8', coordinates: true}, {text: '40.7128 -74.0060', coordinates: true},
];
const DATES = [
    'June 10, 2025', '2025-06-10', '10 June 2025', '6/10/2025', '10.06.2025', 'June 10', '10th of June',
    'Jun. 10', 'tomorrow', 'Tuesday, June 10, 2025', '2025/06/10',
    // Today is Tuesday: June 4, June 13, June 9, and today.
    'Wednesday', 'next Friday', 'last Mon', 'Tue',
];
const TIMES = [
    '9pm', '21:30', '9:30 p.m.', '2130 hours', 'noon', 'sunset', 'an hour after sunset', '21:30 UTC',
    '9pm EST', '9 PM', '21:30:15', 'midnight',
];
const DIRECTIONS = [
    {text: 'north', heading: 0, bare: true}, {text: 'West', heading: 270, bare: true},
    {text: 'looking north', heading: 0, verb: true}, {text: 'look norht', heading: 0, verb: true},
    {text: 'Facing NE', heading: 45, verb: true}, {text: 'heading 270', heading: 270, verb: true},
    {text: 'looking east-northeast', heading: 67.5, verb: true}, {text: 'point the camera south-west', heading: 225, verb: true},
    {text: 'to the norht', heading: 0}, {text: 'towards the southeast', heading: 135},
    {text: 'in the northern sky', heading: 0, sky: true}, {text: 'in the nothern sky', heading: 0, sky: true},
    {text: 'the western horizon', heading: 270, sky: true},
    {text: '270 degrees', heading: 270, degrees: true}, {text: '270°', heading: 270, degrees: true},
    {text: 'due east', heading: 90}, {text: 'bearing 135', heading: 135, verb: true},
];

// Joins between two parts. "at" and "on" go before a time and a date, "from"
// before a place; otherwise a space, a comma, a semicolon, or a full stop.
const JOINS = [' ', ', ', '; ', '. ', ' - ', ' , '];

function join(parts, style) {
    let text = '';
    parts.forEach((part, index) => {
        let piece = part.text;
        if (style === 'connectors') {
            if (part.kind === 'time' && !/^(?:an |noon|midnight|sunset)/i.test(piece)) piece = `at ${piece}`;
            if (part.kind === 'date' && /^(?:June|Jun|10|Tuesday)/.test(piece)) piece = `on ${piece}`;
            if (part.kind === 'place' && index > 0 && !part.coordinates) piece = `from ${piece}`;
        }
        if (index === 0) text = piece;
        else text += (style === 'connectors' ? ' ' : style) + piece;
    });
    return text;
}

// Text that is ambiguous by design. Each rule has its own tests in
// GoToParser.test.js; here such text has no single oracle answer.
const COMMA_LIKE = [', ', '; ', ' - ', ' , '];
const NAMED_WORD = /^(?:noon|midnight|sunset)$/i;
function ambiguous(parts, style) {
    const spaced = style === ' ' || style === 'connectors';
    for (let i = 0; i + 1 < parts.length; i++) {
        const [a, b] = [parts[i], parts[i + 1]];
        if (a.kind !== 'direction' || b.kind !== 'place') continue;
        // A compass word before a name with only a space is part of it: "north
        // Bingley", "to the north Bingley" (as "in the North Sea"), "looking north
        // West Virginia" (north-west).
        if (spaced && !a.degrees && !a.sky && (a.bare || !a.verb || /^(?:West|South|North|East)\b/.test(b.text))) return true;
        // "West, New York": a compass word, a comma and a state is a town.
        if (a.bare && COMMA_LIKE.includes(style) && /^(?:New York|West Virginia)/.test(b.text)) return true;
    }
    // "Bingley West": a capitalized compass word right after a capitalized name is
    // part of it (the capitals rule); "Bingley north" is a direction.
    for (let i = 0; i + 1 < parts.length; i++) {
        const [a, b] = [parts[i], parts[i + 1]];
        if (a.kind === 'place' && b.kind === 'direction' && b.bare && spaced && /^\p{Lu}/u.test(b.text)
            && /(?:^|\s)\p{Lu}\S*$/u.test(a.text)) return true;
    }
    // "noon, Bingley" with nothing after it is a "City, State" name (the comma rule).
    const rest = parts.filter(p => p.kind !== 'direction');
    // "Wednesday Bingley": a weekday alone at the start, then a space, starts a
    // name, as in "Friday Harbor" (the name rule). "Wednesday, West Virginia" is a
    // town (the state rule).
    const bareWeekday = p => p?.kind === 'date' && /^(?:mon|tue|wed|thu|fri|sat|sun)/i.test(p.text);
    if (bareWeekday(rest[0]) && rest[1]?.kind === 'place' && style === ' ') return true;
    // A direction taken out from between them leaves a comma: "Wednesday, looking
    // north, West Virginia" is the town too.
    for (let i = 0; i + 1 < parts.length; i++) {
        const next = parts[i + 1].kind === 'direction' ? parts[i + 2] : parts[i + 1];
        const comma = COMMA_LIKE.includes(style) || parts[i + 1].kind === 'direction';
        if (bareWeekday(parts[i]) && comma && /^(?:New York|West Virginia)/.test(next?.text ?? '')) return true;
    }
    if (rest[0]?.kind === 'time' && NAMED_WORD.test(rest[0].text) && rest[1]?.kind === 'place'
        && COMMA_LIKE.includes(style) && !parts.some(p => p.kind === 'date')) return true;
    return false;
}

function permutations(items) {
    if (items.length <= 1) return [items];
    return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [item, ...rest]));
}

// A deterministic spread of values: case n takes the n-th value of each list.
function pick(list, n) { return list[n % list.length]; }

function buildCases() {
    const cases = [];
    const kinds = ['place', 'date', 'time', 'direction'];
    const subsets = [];
    for (let mask = 1; mask < 16; mask++) subsets.push(kinds.filter((_, i) => mask & (1 << i)));
    let n = 0;
    for (const subset of subsets) {
        for (const order of permutations(subset)) {
            for (const style of [...JOINS, 'connectors']) {
                // Several value choices for each order and style.
                for (let variant = 0; variant < 3; variant++, n++) {
                    const parts = order.map(kind => {
                        if (kind === 'place') return {kind, ...pick(PLACES, n + variant * 3)};
                        if (kind === 'date') return {kind, text: pick(DATES, n * 7 + variant)};
                        if (kind === 'time') return {kind, text: pick(TIMES, n * 5 + variant)};
                        return {kind, ...pick(DIRECTIONS, n * 3 + variant)};
                    });
                    if (ambiguous(parts, style)) continue;
                    cases.push({text: join(parts, style), parts});
                }
            }
        }
    }
    // Dedupe on the text.
    return [...new Map(cases.map(c => [c.text, c])).values()];
}

const CASES = buildCases();

test('the generator makes hundreds of cases', () => {
    expect(CASES.length).toBeGreaterThan(500);
});

describe.each(CASES)('$text', ({text, parts}) => {
    test('reads every part', () => {
        const place = parts.find(p => p.kind === 'place');
        const date = parts.find(p => p.kind === 'date');
        const time = parts.find(p => p.kind === 'time');
        const direction = parts.find(p => p.kind === 'direction');
        const result = parseGoToString(text);
        expect(result).not.toBeNull();
        const kind = place ? 'location' : (date || time) ? 'time' : 'direction';
        expect(result.kind).toBe(kind);
        if (place) expect(result.location).toBe(place.text);
        if (date || time) {
            const expected = instant([date?.text, time?.text].filter(Boolean).join(' '));
            expect(expected).not.toBeNull();
            expect(instant(result.time)).toBe(expected);
        } else {
            expect(result.time).toBeUndefined();
        }
        if (direction) expect(result.heading).toBe(direction.heading);
        else expect(result.heading).toBeUndefined();
    });
});

describe('directions', () => {
    const POINT_NAMES = ['north', 'north-northeast', 'northeast', 'east-northeast', 'east', 'east-southeast', 'southeast',
        'south-southeast', 'south', 'south-southwest', 'southwest', 'west-southwest', 'west', 'west-northwest',
        'northwest', 'north-northwest'];
    const ABBREVIATIONS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

    test.each(POINT_NAMES.map((name, i) => [name, i * 22.5]))('looking %s is %d°', (name, heading) => {
        expect(parseGoToString(`looking ${name}`)).toEqual({kind: 'direction', heading, direction: name});
        expect(parseGoToString(`looking ${name.replace('-', ' ')}`)?.heading).toBe(heading);
    });

    test.each(ABBREVIATIONS.map((abbreviation, i) => [abbreviation, i * 22.5]))('facing %s is %d°', (abbreviation, heading) => {
        expect(parseGoToString(`facing ${abbreviation}`)?.heading).toBe(heading);
        // Alone, it is the whole request; after a place it is a state code or a name.
        expect(parseGoToString(abbreviation)?.heading).toBe(heading);
    });

    test.each([
        ['look norht', 0], ['to the nrth', 0], ['look sotuh', 180], ['facing esat', 90], ['looking wset', 270],
        ['in the nothern sky', 0], ['towards the norhteast', 45], ['looking souhtwest', 225], ['the westen horizon', 270],
    ])('one typing error is allowed after a cue: %s', (text, heading) => {
        expect(parseGoToString(text)?.heading).toBe(heading);
    });

    test.each(['look easy', 'look best', 'looking sorth', 'look nrt'])('%s is not a direction', text => {
        expect(parseGoToString(text)?.heading).toBeUndefined();
    });

    test.each(['Norht', 'Esat', 'Easy', 'Weston'])('a bare word must be spelled right: %s is a place', text => {
        expect(parseGoToString(text)).toEqual({kind: 'location', location: text});
    });

    test.each([
        ['270°', 270], ['270 °', 270], ['270deg', 270], ['270 degrees', 270], ['270.5°', 270.5], ['360°', 0], ['0°', 0],
        ['heading 270', 270], ['bearing 045', 45], ['azimuth 90', 90], ['az 180', 180], ['facing 300', 300],
    ])('degrees: %s', (text, heading) => {
        expect(parseGoToString(text)?.heading).toBe(heading);
    });

    test.each(['361°', '400 degrees', 'heading 400'])('%s is not a heading', text => {
        expect(parseGoToString(text)?.heading).toBeUndefined();
    });

    test('a heading between the 16 points is named in degrees', () => {
        expect(parseGoToString('250°')).toEqual({kind: 'direction', heading: 250, direction: '250°'});
    });

    test.each([
        // A compass word before another word with only a space is part of a name.
        'North Carolina', 'West Virginia', 'South Bend', 'East London', 'Northeast Harbor', 'north Bingley',
        'East 9th Street', 'In the North Sea', 'on the east coast', 'Northern Territory',
        // A compass word, a comma and a US state is a town.
        'North, SC', 'West, Texas', 'West, New York', 'North, South Carolina',
        // A state code that is also an abbreviation.
        'Omaha, NE', 'Lincoln NE', 'Phoenix, AZ',
    ])('%s is a place', text => {
        expect(parseGoToString(text)).toEqual({kind: 'location', location: text});
    });

    test.each([
        ['Sunrise, Florida', undefined], ['June 10, 2025, Sunrise, Florida', 'June 10, 2025'],
        ['Midnight, Mississippi, June 10', 'June 10'], ['Sunrise, FL 9pm', '9pm'],
    ])('a time word, a comma and a state is a town: %s', (text, time) => {
        const result = parseGoToString(text);
        expect(result.location).toMatch(/^(?:Sunrise|Midnight)/);
        expect(result.time).toBe(time);
    });

    test.each([
        ['west, Bingley', 'Bingley', 270], ['Bingley, North', 'Bingley', 0], ['Bingley north', 'Bingley', 0],
        ['Charlotte, North Carolina, west', 'Charlotte, North Carolina', 270], ['South Bend north', 'South Bend', 0],
        ['looking north from Bingley', 'Bingley', 0], ['in Bingley, looking north', 'Bingley', 0],
        ['looking north Bingley', 'Bingley', 0], ['Bingley due west', 'Bingley', 270],
        ['Bingley. Looking north!', 'Bingley', 0], ['point the camera north-east from Bingley', 'Bingley', 45],
    ])('%s', (text, location, heading) => {
        expect(parseGoToString(text)).toEqual({kind: 'location', location, heading, direction: expect.any(String)});
    });

    test.each([
        // Two directions.
        'north and south', 'Bingley north, looking west', '270° 90°  Bingley',
        // "Go" and "move" ask for a movement.
        'go north', 'move west', 'fly east', 'go to the north', 'go north 9pm', 'move west, Bingley',
        // A turn BY an angle.
        'turn 90 degrees', 'turn 90',
        // A star, not a direction.
        'look at the north star',
        // A position north OF a place.
        'looking north of Bingley',
        // A frame number with a direction.
        '270 north',
    ])('declines %s', text => {
        expect(parseGoToString(text)).toBeNull();
    });

    test.each([
        ['Key West', {kind: 'location', location: 'Key West'}],
        ['KEY WEST', {kind: 'location', location: 'KEY WEST'}],
        ['Bingley North', {kind: 'location', location: 'Bingley North'}],
        ['Bingley North 9pm', {kind: 'location', location: 'Bingley North', time: '9pm'}],
        ['Key west', {kind: 'location', location: 'Key', heading: 270, direction: 'west'}],
        ['Bingley north', {kind: 'location', location: 'Bingley', heading: 0, direction: 'north'}],
        ['Bingley, North', {kind: 'location', location: 'Bingley', heading: 0, direction: 'north'}],
        ['Bingley. North', {kind: 'location', location: 'Bingley', heading: 0, direction: 'north'}],
        ['Bingley looking North', {kind: 'location', location: 'Bingley', heading: 0, direction: 'north'}],
        ['Bingley 9 PM West', {kind: 'location', location: 'Bingley', time: '9 PM', heading: 270, direction: 'west'}],
        ['Bingley 9pm EST West', {kind: 'location', location: 'Bingley', time: '9pm EST', heading: 270, direction: 'west'}],
        ['Bingley June 10 North', {kind: 'location', location: 'Bingley', time: 'June 10', heading: 0, direction: 'north'}],
        ['Area 51 North', {kind: 'location', location: 'Area 51', heading: 0, direction: 'north'}],
    ])('the capitals rule: %s', (text, expected) => {
        expect(parseGoToString(text)).toEqual(expected);
    });

    test('a coordinate is never a direction', () => {
        expect(parseGoToString('N 40 W 74')).toMatchObject({kind: 'location', coordinates: {lat: 40, lon: -74}});
        expect(parseGoToString('45° 120°')).toMatchObject({kind: 'location', coordinates: {lat: 45, lon: 120}});
        expect(parseGoToString('51.5 -0.1 north')).toMatchObject({kind: 'location', location: '51.5 -0.1', heading: 0});
    });

    test('chat needs a cue word: a bare "north" can be a reply', () => {
        expect(parseGoToString('north', {chat: true})).toBeNull();
        expect(parseGoToString('look north', {chat: true})).toEqual({kind: 'direction', heading: 0, direction: 'north'});
        expect(parseGoToString('Bingley looking north', {chat: true})).toMatchObject({location: 'Bingley', heading: 0});
        expect(parseGoToString('field of view 20', {chat: true})).toBeNull();
    });
});
