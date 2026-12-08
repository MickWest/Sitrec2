import {applyDateTimeString, hasTwoDigitYearDate, parseDateTimeString, resolveDateTimeString} from "../src/DateTimeParser";

describe("parseDateTimeString", () => {
    describe("times", () => {
        test("12pm and 12am", () => {
            expect(parseDateTimeString("12pm").time).toEqual({hour: 12, minute: 0, second: 0, millisecond: 0});
            expect(parseDateTimeString("12am").time).toEqual({hour: 0, minute: 0, second: 0, millisecond: 0});
        });

        test("noon and midnight", () => {
            expect(parseDateTimeString("noon").time).toEqual({hour: 12, minute: 0, second: 0, millisecond: 0});
            expect(parseDateTimeString("midnight").time).toEqual({hour: 0, minute: 0, second: 0, millisecond: 0});
        });

        test("12:33am", () => {
            expect(parseDateTimeString("12:33am").time).toEqual({hour: 0, minute: 33, second: 0, millisecond: 0});
        });

        test("24 hour clock", () => {
            expect(parseDateTimeString("15:20").time).toEqual({hour: 15, minute: 20, second: 0, millisecond: 0});
            expect(parseDateTimeString("15:20:30").time).toEqual({hour: 15, minute: 20, second: 30, millisecond: 0});
        });

        test("pm adds twelve", () => {
            expect(parseDateTimeString("3:45pm").time).toEqual({hour: 15, minute: 45, second: 0, millisecond: 0});
            expect(parseDateTimeString("9 pm").time).toEqual({hour: 21, minute: 0, second: 0, millisecond: 0});
        });

        test("UTC marker, attached or spaced", () => {
            expect(parseDateTimeString("17:33UTC")).toEqual({
                date: null, time: {hour: 17, minute: 33, second: 0, millisecond: 0}, utc: true
            });
            expect(parseDateTimeString("17:33 utc").utc).toBe(true);
            expect(parseDateTimeString("15:20 GMT").utc).toBe(true);
            expect(parseDateTimeString("15:20Z").utc).toBe(true);
            expect(parseDateTimeString("15:20").utc).toBe(false);
        });

        test("out of range times are rejected", () => {
            expect(parseDateTimeString("25:00")).toBeNull();
            expect(parseDateTimeString("15:99")).toBeNull();
            expect(parseDateTimeString("13pm")).toBeNull();
        });

        test("a bare hour without am/pm is not a time (it is a frame number)", () => {
            expect(parseDateTimeString("12")).toBeNull();
        });
    });

    describe("dates", () => {
        test("12/25 is month/day, year left open", () => {
            expect(parseDateTimeString("12/25").date).toEqual({month: 12, day: 25, year: undefined});
        });

        test("12/26/2000", () => {
            expect(parseDateTimeString("12/26/2000").date).toEqual({month: 12, day: 26, year: 2000});
        });

        test("Jan 5", () => {
            expect(parseDateTimeString("Jan 5").date).toEqual({month: 1, day: 5, year: undefined});
        });

        test("Jan 6, 2020", () => {
            expect(parseDateTimeString("Jan 6, 2020").date).toEqual({month: 1, day: 6, year: 2020});
        });

        test("full month names, and day-first order", () => {
            expect(parseDateTimeString("January 6 2020").date).toEqual({month: 1, day: 6, year: 2020});
            expect(parseDateTimeString("6 Jan 2020").date).toEqual({month: 1, day: 6, year: 2020});
            expect(parseDateTimeString("September 11 2001").date).toEqual({month: 9, day: 11, year: 2001});
            expect(parseDateTimeString("Sept 11 2001").date).toEqual({month: 9, day: 11, year: 2001});
        });

        test("out of range dates are rejected", () => {
            expect(parseDateTimeString("13/25")).toBeNull();
            expect(parseDateTimeString("12/32")).toBeNull();
        });

        test("two-digit years are declined rather than guessed", () => {
            expect(parseDateTimeString("12/26/00")).toBeNull();
        });

        test("days that no year could make valid are rejected, not rolled over", () => {
            // Date.UTC would silently turn these into Mar 2 / May 1.
            expect(parseDateTimeString("2/30")).toBeNull();
            expect(parseDateTimeString("Apr 31")).toBeNull();
            expect(parseDateTimeString("4/31/2020")).toBeNull();
            expect(parseDateTimeString("31 Apr")).toBeNull();
            expect(parseDateTimeString("6/31")).toBeNull();
        });

        test("Feb 29 parses - whether it is real depends on the year", () => {
            expect(parseDateTimeString("2/29").date).toEqual({month: 2, day: 29, year: undefined});
            expect(parseDateTimeString("2/29/2024").date).toEqual({month: 2, day: 29, year: 2024});
        });
    });

    describe("ISO 8601", () => {
        test("the form Sit.startTime is displayed in, pasted straight back", () => {
            expect(parseDateTimeString("2020-01-06T17:33:00.000Z")).toEqual({
                date: {month: 1, day: 6, year: 2020},
                time: {hour: 17, minute: 33, second: 0, millisecond: 0},
                utc: true
            });
        });

        test("without milliseconds, and with a space instead of T", () => {
            expect(parseDateTimeString("2024-01-06T15:20:00Z").time)
                .toEqual({hour: 15, minute: 20, second: 0, millisecond: 0});
            expect(parseDateTimeString("2024-01-06 15:20").date)
                .toEqual({month: 1, day: 6, year: 2024});
        });

        test("milliseconds are kept", () => {
            expect(parseDateTimeString("2024-01-06T15:20:00.250Z").time.millisecond).toBe(250);
        });

        test("date only", () => {
            expect(parseDateTimeString("2024-01-06")).toEqual({
                date: {month: 1, day: 6, year: 2024}, time: null, utc: false
            });
        });

        test("an impossible ISO date is rejected", () => {
            expect(parseDateTimeString("2025-02-30")).toBeNull();
        });

        test("a numeric zone offset is kept, including fractional hours", () => {
            expect(parseDateTimeString("2024-01-06T15:20:00+05:45").offsetHours).toBe(5.75);
            expect(parseDateTimeString("2024-01-06T15:20:00-08:00").offsetHours).toBe(-8);
            expect(parseDateTimeString("2024-01-06T15:20:00+08:75")).toBeNull();
        });
    });

    describe("date and time together", () => {
        test.each(["Saturday,", "Saturday", "Sat,", "Sat.", "SATURDAY,"])(
            "accepts the weekday prefix %s on a pasted timestamp", weekday => {
                const expected = {
                    date: {month: 8, day: 30, year: 2025},
                    time: {hour: 20, minute: 9, second: 0, millisecond: 0},
                    utc: false,
                };
                expect(parseDateTimeString(`${weekday} August 30, 2025, at 8:09 PM`)).toEqual(expected);
            });

        test.each(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"])(
            "accepts %s before an explicit calendar date", weekday => {
                expect(parseDateTimeString(`${weekday}, August 30, 2025`))
                    .toEqual(parseDateTimeString("August 30, 2025"));
            });

        test("both halves are picked up", () => {
            expect(parseDateTimeString("Jan 6, 2020 15:20")).toEqual({
                date: {month: 1, day: 6, year: 2020},
                time: {hour: 15, minute: 20, second: 0, millisecond: 0},
                utc: false
            });
        });

        test("with a UTC marker", () => {
            const r = parseDateTimeString("12/26/2000 17:33 UTC");
            expect(r.date).toEqual({month: 12, day: 26, year: 2000});
            expect(r.time).toEqual({hour: 17, minute: 33, second: 0, millisecond: 0});
            expect(r.utc).toBe(true);
        });
    });

    describe("things that are NOT dates", () => {
        // The leftover guard: anything not consumed means this was never a date.
        test("place names", () => {
            expect(parseDateTimeString("Mayfield")).toBeNull();
            expect(parseDateTimeString("5 Jackson Street")).toBeNull();
            expect(parseDateTimeString("Eiffel Tower")).toBeNull();
            expect(parseDateTimeString("March")).toBeNull();      // also a town
            expect(parseDateTimeString("Jan 5 Street")).toBeNull();
        });

        test("coordinates in every supported format", () => {
            const coords = [
                "25.299895° 60.430364°",
                "40.7128, -74.0060",
                "45° 30' 30\" N 122° 30' 30\" W",
                "37SCR1192692923",
                "N40 42.77 W074 00.36",
                "45.5 -122.5",
            ];
            for (const c of coords) expect(parseDateTimeString(c)).toBeNull();
        });

        test("empty and junk", () => {
            expect(parseDateTimeString("")).toBeNull();
            expect(parseDateTimeString("   ")).toBeNull();
            expect(parseDateTimeString(null)).toBeNull();
            expect(parseDateTimeString("zzqqxyzz")).toBeNull();
        });

        test.each(["Saturday Market August 30, 2025", "Saturdayish, August 30, 2025", "Saturday Market", "this Wednesday",
            "Wednesday tomorrow", "now Wednesday", "next Tuesday, June 10", "Wednesday Wednesday", "next", "Sun", "sun 9pm",
            "next sun", "Wednesday 9pm 10pm"])(
            "does not read weekday-like text: %s", text => {
                expect(parseDateTimeString(text)).toBeNull();
            });

        test.each([
            ["Saturday", {day: 6, rule: "recent"}], ["Sat", {day: 6, rule: "recent"}], ["sunday", {day: 0, rule: "recent"}],
            ["last Mon", {day: 1, rule: "last"}], ["next Thur", {day: 4, rule: "next"}], ["on Wednesday", {day: 3, rule: "recent"}],
            ["on next Fri", {day: 5, rule: "next"}],
        ])("a weekday without a date is the date: %s", (text, weekday) => {
            expect(parseDateTimeString(text)).toEqual({date: null, time: null, utc: false, weekday});
        });
    });
});

describe("resolveDateTimeString", () => {
    const options = {
        baseDate: new Date("2024-07-15T03:04:05.123Z"),
        now: new Date("2026-01-01T01:15:00.456Z"),
        offsetHours: -8,
    };

    // Today is Monday, December 7, 2026.
    describe("a weekday without a date", () => {
        const monday = {baseDate: new Date("2026-12-07T15:04:05.000Z"), now: new Date("2026-12-07T15:04:05.000Z"), offsetHours: 0};
        test.each([
            ["Wednesday", "2026-12-02T15:04:05.000Z"], ["Wed", "2026-12-02T15:04:05.000Z"], ["wed.", "2026-12-02T15:04:05.000Z"],
            ["Monday", "2026-12-07T15:04:05.000Z"], ["Mon", "2026-12-07T15:04:05.000Z"], ["Sunday", "2026-12-06T15:04:05.000Z"],
            ["Tuesday", "2026-12-01T15:04:05.000Z"], ["Thurs", "2026-12-03T15:04:05.000Z"], ["Saturday", "2026-12-05T15:04:05.000Z"],
            ["last Monday", "2026-11-30T15:04:05.000Z"], ["last Wednesday", "2026-12-02T15:04:05.000Z"],
            ["next Monday", "2026-12-14T15:04:05.000Z"], ["next Wednesday", "2026-12-09T15:04:05.000Z"],
            ["next Sunday", "2026-12-13T15:04:05.000Z"], ["next Tuesday", "2026-12-08T15:04:05.000Z"],
            ["Wednesday 9pm", "2026-12-02T21:00:00.000Z"], ["9pm Wednesday", "2026-12-02T21:00:00.000Z"],
            ["on Wednesday at 9pm", "2026-12-02T21:00:00.000Z"], ["next Wednesday at 9pm EST", "2026-12-10T02:00:00.000Z"],
            ["Saturday at 8:09 PM", "2026-12-05T20:09:00.000Z"], ["Fri 21:30 UTC", "2026-12-04T21:30:00.000Z"],
        ])("%s", (text, expected) => {
            expect(resolveDateTimeString(text, monday).toISOString()).toBe(expected);
        });

        test("uses today's date where the time is read, like \"yesterday\"", () => {
            // 03:00 UTC on Tuesday, December 8 is 19:00 on Monday, December 7, at UTC-8.
            const now = new Date("2026-12-08T03:00:00.000Z");
            expect(resolveDateTimeString("Tuesday noon", {baseDate: now, now, offsetHours: -8}).toISOString())
                .toBe("2026-12-01T20:00:00.000Z");
            expect(resolveDateTimeString("Tuesday noon", {baseDate: now, now, offsetHours: 0}).toISOString())
                .toBe("2026-12-08T12:00:00.000Z");
        });

        test("does not depend on the sitch date", () => {
            const old = {...monday, baseDate: new Date("1999-01-01T15:04:05.000Z")};
            expect(resolveDateTimeString("Wednesday", old).toISOString()).toBe("2026-12-02T15:04:05.000Z");
        });

        test("a weekday with a named time gives that day's event", () => {
            const bingley = {...monday, location: {lat: 53.85, lon: -1.84}};
            expect(resolveDateTimeString("Wednesday sunset", bingley).toISOString())
                .toBe(resolveDateTimeString("Dec 2 2026 sunset", bingley).toISOString());
        });
    });

    test("a weekday prefix preserves the selected time zone when resolving the pasted date", () => {
        const text = "Saturday, August 30, 2025, at 8:09 PM";
        expect(resolveDateTimeString(text, {...options, timeZone: "America/Los_Angeles"}).toISOString())
            .toBe("2025-08-31T03:09:00.000Z");
        expect(resolveDateTimeString(`${text} UTC`, options).toISOString())
            .toBe("2025-08-30T20:09:00.000Z");
    });

    test.each([
        ["yesterday", "2025-12-31T03:04:05.123Z"],
        ["today", "2026-01-01T03:04:05.123Z"],
        ["tomorrow", "2026-01-02T03:04:05.123Z"],
        ["tomorrow at noon", "2026-01-01T20:00:00.000Z"],
        ["noon yesterday", "2025-12-30T20:00:00.000Z"],
        ["tomorrow at midnight UTC", "2026-01-02T00:00:00.000Z"],
        ["tomorrow at 00:15+05:45", "2026-01-01T18:30:00.000Z"],
        ["NOW", "2026-01-01T01:15:00.456Z"],
        ["now UTC", "2026-01-01T01:15:00.456Z"],
        ["2026-11-08 00:15:30.42+05:45", "2026-11-07T18:30:30.420Z"],
    ])("%s resolves against the real calendar in the input zone", (text, expected) => {
        expect(resolveDateTimeString(text, options).toISOString()).toBe(expected);
    });

    test.each(["Tomorrowland", "Now York", "Yesterday Cafe", "tomorrow London", "yesterday tomorrow",
        "now noon", "now tomorrow", "tomorrow Jan 6", "noon midnight", "2024-01-06T15:20Z+08:00"])(
        "rejects unrelated or conflicting text: %s", text => {
            expect(resolveDateTimeString(text, options)).toBeNull();
        });
});

describe("location-dependent times", () => {
    const context = {
        baseDate: new Date('2025-06-10T12:00:00Z'),
        location: {lat: 53.8479533, lon: -1.8384526},
        timeZone: 'Europe/London',
    };

    test.each([
        ['Sunrise', '2025-06-10T03:37:00Z'],
        ['Sunset', '2025-06-10T20:37:00Z'],
        ['Moonrise', '2025-06-10T20:45:00Z'],
        ['Moonset', '2025-06-10T02:16:00Z'],
        ['dawn', '2025-06-10T02:44:00Z'],
        ['dusk', '2025-06-10T21:30:00Z'],
        ['morning', '2025-06-10T04:37:00Z'],
        ['evening', '2025-06-10T19:37:00Z'],
        ['night', '2025-06-10T22:30:00Z'],
    ])('%s uses the observer and local calendar date', (text, expected) => {
        expect(parseDateTimeString(text).namedTime).toBe(text.toLowerCase());
        expect(Math.abs(resolveDateTimeString(text, context) - new Date(expected))).toBeLessThan(60000);
    });

    test('an explicit date changes the season and its daylight saving offset', () => {
        const winter = resolveDateTimeString('January 10 sunrise', context);
        expect(winter.toISOString().startsWith('2025-01-10T08:')).toBe(true);
        expect(resolveDateTimeString('June 10 sunset', {...context, baseDate: winter}).toISOString())
            .toBe(resolveDateTimeString('sunset', context).toISOString());
    });

    test.each([
        ['an hour after sunset', 'sunset', 3600000],
        ['a minute before sunrise', 'sunrise', -60000],
        ['30 minutes before sunrise', 'sunrise', -1800000],
        ['half an hour before moonrise', 'moonrise', -1800000],
        ['a quarter of an hour after moonset', 'moonset', 900000],
        ['quarter hour before dusk', 'dusk', -900000],
        ['two hours after dawn', 'dawn', 7200000],
        ['1.5 hours after sunset', 'sunset', 5400000],
        ['two and a half hours before sunset', 'sunset', -9000000],
        ['an hour and a half after sunset', 'sunset', 5400000],
        ['1 hour and 30 minutes after sunset', 'sunset', 5400000],
        ['1h30m after sunset', 'sunset', 5400000],
        ['twenty-five minutes after sunset', 'sunset', 1500000],
        ['45 seconds before midnight', 'midnight', -45000],
        ['15 min before noon', 'noon', -900000],
        ['1 day after sunset', 'sunset', 86400000],
        ['0 hours after sunset', 'sunset', 0],
    ])('%s shifts the resolved anchor by elapsed time', (text, anchor, shift) => {
        expect(parseDateTimeString(text).timeShiftMS).toBe(shift);
        const result = resolveDateTimeString(text, context);
        expect(result).not.toBeNull();
        expect(result - resolveDateTimeString(anchor, context)).toBe(shift);
    });

    test('the anchor keeps its date when the modifier crosses midnight', () => {
        const result = resolveDateTimeString('June 10 2025 four hours after sunset', context);
        expect(result.toISOString().startsWith('2025-06-11T00:37:')).toBe(true);
        const previousDay = resolveDateTimeString('45 seconds before midnight', context);
        expect(previousDay.toISOString()).toBe('2025-06-09T22:59:15.000Z');
    });

    test('offsets from now use the real instant and offsets across DST use elapsed hours', () => {
        const now = new Date('2026-11-15T10:00:00Z');
        expect(resolveDateTimeString('ten minutes before now', {...context, now}).toISOString())
            .toBe('2026-11-15T09:50:00.000Z');
        expect(resolveDateTimeString('March 9 2025 an hour after 1:30am', {...context, timeZone: 'America/New_York'}).toISOString())
            .toBe('2025-03-09T07:30:00.000Z');
    });

    test.each(['before sunset', 'an hour after', '-1 hour after sunset', 'two parsecs before sunset',
        'one hour and before sunset', 'one hour after one hour before sunset', 'a while before sunset'])(
        'incomplete modifiers fail as a whole: %s', text => {
            expect(parseDateTimeString(text)).toBeNull();
        });

    test('a modifier cannot invent a missing polar event', () => {
        expect(resolveDateTimeString('an hour after sunrise', {...context, location: {lat: 89, lon: 0}})).toBeNull();
    });

    test('relative dates use the actual local date, not the sitch date or host timezone', () => {
        const options = {...context, timeZone: 'Asia/Tokyo', location: {lat: 35.68, lon: 139.69},
            now: new Date('2026-11-15T23:30:00Z')};
        expect(resolveDateTimeString('tomorrow dawn', options).toISOString())
            .toBe(resolveDateTimeString('November 17 2026 dawn', options).toISOString());
    });

    test('UTC boundaries do not change the requested local calendar date', () => {
        const date = resolveDateTimeString('June 10 sunset', {...context, timeZone: 'Pacific/Honolulu',
            location: {lat: 21.3, lon: -157.8}});
        expect(date.toISOString().startsWith('2025-06-11T')).toBe(true);
        expect(new Date(date.getTime() - 10 * 3600000).toISOString().slice(0, 10)).toBe('2025-06-10');
    });

    test('a nonexistent polar event and a missing location fail without inventing a time', () => {
        expect(resolveDateTimeString('sunrise', {...context, location: {lat: 89, lon: 0}})).toBeNull();
        expect(resolveDateTimeString('sunset', {baseDate: context.baseDate})).toBeNull();
    });

    test.each(['sunset 6PM', 'sunrise sunset', 'now moonrise', 'moonset noon', 'Sunset Boulevard'])(
        'rejects conflicting times or leftover place text: %s', text => {
            expect(parseDateTimeString(text)).toBeNull();
        });
});

describe("applyDateTimeString", () => {
    // Stand-in for CNodeDateTime: the fields the Time menu binds its sliders to,
    // plus the updateDateTime() seam a slider edit goes through.
    function makeNode({useTimeZone = false, offsetHours = 0, now = "2024-03-10T08:45:30.123Z"} = {}) {
        return {
            dateNow: new Date(now),
            useTimeZone,
            getTimeZoneOffset: () => offsetHours,
            dateTime: {},
            updated: 0,
            updateDateTime() { this.updated++; },
            // What updateDateTime() would compute as the new absolute instant.
            resolved() {
                const d = this.dateTime;
                const utcMs = Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second, d.millisecond);
                return new Date(utcMs - (this.useTimeZone ? offsetHours * 3600000 : 0)).toISOString();
            },
        };
    }

    test("returns false and touches nothing when the text is not a date/time", () => {
        const node = makeNode();
        expect(applyDateTimeString("Eiffel Tower", node)).toBe(false);
        expect(node.updated).toBe(0);
    });

    test("a time keeps the current date", () => {
        const node = makeNode();
        expect(applyDateTimeString("15:20", node)).toBe(true);
        expect(node.resolved()).toBe("2024-03-10T15:20:00.000Z");
        expect(node.updated).toBe(1);
    });

    test("a date keeps the current time of day", () => {
        const node = makeNode();
        applyDateTimeString("12/25", node);
        expect(node.resolved()).toBe("2024-12-25T08:45:30.123Z");
    });

    test("a full date and time", () => {
        const node = makeNode();
        applyDateTimeString("Jan 6, 2020 15:20", node);
        expect(node.resolved()).toBe("2020-01-06T15:20:00.000Z");
    });

    test("an ISO string round-trips exactly", () => {
        const node = makeNode();
        expect(applyDateTimeString("2020-01-06T17:33:00.000Z", node)).toBe(true);
        expect(node.resolved()).toBe("2020-01-06T17:33:00.000Z");
    });

    test("Go To applies relative dates and now through its normal edit path", () => {
        jest.useFakeTimers().setSystemTime(new Date("2026-01-01T01:15:00.456Z"));
        try {
            const node = makeNode({useTimeZone: true, offsetHours: -8});
            expect(applyDateTimeString("tomorrow at noon", node)).toBe(true);
            expect(node.resolved()).toBe("2026-01-01T20:00:00.000Z");
            expect(applyDateTimeString("now", node)).toBe(true);
            expect(node.resolved()).toBe("2026-01-01T01:15:00.456Z");
            expect(node.updated).toBe(2);
        } finally {
            jest.useRealTimers();
        }
    });

    describe("impossible dates are declined, never rolled over", () => {
        test("Feb 29 in a non-leap year", () => {
            const node = makeNode({now: "2025-03-10T08:45:30.123Z"});   // 2025, not a leap year
            expect(applyDateTimeString("2/29", node)).toBe(false);
            expect(node.updated).toBe(0);
        });

        test("Feb 29 in a leap year is fine", () => {
            const node = makeNode({now: "2024-03-10T08:45:30.123Z"});
            expect(applyDateTimeString("2/29", node)).toBe(true);
            expect(node.resolved()).toBe("2024-02-29T08:45:30.123Z");
        });

        test("an explicit non-leap Feb 29", () => {
            const node = makeNode();
            expect(applyDateTimeString("2/29/2025", node)).toBe(false);
            expect(node.updated).toBe(0);
        });
    });

    test("noon and midnight", () => {
        const noon = makeNode();
        applyDateTimeString("noon", noon);
        expect(noon.resolved()).toBe("2024-03-10T12:00:00.000Z");

        const mid = makeNode();
        applyDateTimeString("midnight", mid);
        expect(mid.resolved()).toBe("2024-03-10T00:00:00.000Z");
    });

    // The Go To box is the main way into a 19th-century date, so it has to carry a
    // pre-epoch instant intact - negative epoch milliseconds all the way through.
    describe("historic dates", () => {
        test("a 19th-century date round-trips exactly", () => {
            const node = makeNode();
            expect(applyDateTimeString("10 April 1897 1:30", node)).toBe(true);
            expect(node.dateTime.year).toBe(1897);
            expect(node.resolved()).toBe("1897-04-10T01:30:00.000Z");
            // Before 1970, so this only works because nothing assumes a positive epoch.
            expect(new Date(node.resolved()).getTime()).toBeLessThan(0);
        });

        test.each([
            ["1897-04-10", 1897, 4, 10],
            ["April 10, 1897", 1897, 4, 10],
            ["4/10/1897", 1897, 4, 10],
            ["1909-05-13", 1909, 5, 13],
        ])("%s is read as a historic date", (text, year, month, day) => {
            const node = makeNode();
            expect(applyDateTimeString(text, node)).toBe(true);
            expect([node.dateTime.year, node.dateTime.month, node.dateTime.day]).toEqual([year, month, day]);
        });

        test("a two-digit year is declined rather than guessed", () => {
            // "97" must never become 1997 via Date.UTC's 0-99 remap, nor 1897 by
            // guessing the century. parseDateTimeString requires four digits.
            const node = makeNode();
            expect(applyDateTimeString("4/10/97", node)).toBe(false);
            expect(node.updated).toBe(0);
        });

        test("29 February 1900 is declined - 1900 was not a leap year", () => {
            // The century rule: divisible by 100 but not 400, so a common year.
            const node = makeNode();
            expect(applyDateTimeString("1900-02-29", node)).toBe(false);
            expect(node.updated).toBe(0);
        });

        test("29 February 2000 is accepted - divisible by 400", () => {
            const node = makeNode();
            expect(applyDateTimeString("2000-02-29", node)).toBe(true);
            expect(node.dateTime.day).toBe(29);
        });
    });

    describe("time zones", () => {
        test("a plain time is read in the displayed zone", () => {
            // Menu shows UTC-7; typing 15:20 means 15:20 local = 22:20 UTC.
            const node = makeNode({useTimeZone: true, offsetHours: -7});
            applyDateTimeString("15:20", node);
            expect(node.resolved()).toBe("2024-03-10T22:20:00.000Z");
            expect(node.dateTime.hour).toBe(15);        // the menu still reads 15:20
        });

        test("an explicit UTC time is absolute, and the menu shows the local equivalent", () => {
            const node = makeNode({useTimeZone: true, offsetHours: -7});
            applyDateTimeString("17:33 UTC", node);
            expect(node.resolved()).toBe("2024-03-10T17:33:00.000Z");
            expect(node.dateTime.hour).toBe(10);        // 17:33Z shown as 10:33 local
        });

        test("an explicit UTC time can roll the displayed date", () => {
            const node = makeNode({useTimeZone: true, offsetHours: -7, now: "2024-03-10T08:00:00.000Z"});
            applyDateTimeString("02:00 UTC", node);
            expect(node.resolved()).toBe("2024-03-10T02:00:00.000Z");
            expect(node.dateTime.day).toBe(9);          // still the 9th locally
            expect(node.dateTime.hour).toBe(19);
        });

        test("with the time zone override off, everything is UTC", () => {
            const node = makeNode({useTimeZone: false, offsetHours: -7});
            applyDateTimeString("15:20", node);
            expect(node.resolved()).toBe("2024-03-10T15:20:00.000Z");
        });
    });
});

describe("common formats, formal and informal", () => {
    // The scene is at 2025-06-10 12:34:56.789 UTC, and the Time menu shows UTC,
    // so a field the text leaves out comes from this.
    const options = {baseDate: new Date("2025-06-10T12:34:56.789Z"), now: new Date("2025-06-10T12:34:56.789Z"), offsetHours: 0};
    const resolves = cases => test.each(cases)("%s", (text, iso) => {
        expect(resolveDateTimeString(text, options)?.toISOString()).toBe(iso);
    });

    describe("ISO 8601 and RFC 3339", () => resolves([
        ["2024-01-06T15:20:00.123456Z", "2024-01-06T15:20:00.123Z"],
        ["2024-01-06T15:20:00+0530", "2024-01-06T09:50:00.000Z"],
        ["2024-01-06T15:20:00-0800", "2024-01-06T23:20:00.000Z"],
        ["2024-01-06T15:20:00+05", "2024-01-06T10:20:00.000Z"],
        ["2024-01-06T15:20:00,5Z", "2024-01-06T15:20:00.500Z"],
        ["2024-01-06T09:00-10:00", "2024-01-06T19:00:00.000Z"],
        ["20240106T152000Z", "2024-01-06T15:20:00.000Z"],
        ["20240106T1520", "2024-01-06T15:20:00.000Z"],
        ["2024-01-06 15:20:00−08:00", "2024-01-06T23:20:00.000Z"],
    ]));

    describe("mail, web, Unix and JavaScript time stamps", () => resolves([
        ["Sat, 06 Jan 2024 15:20:00 +0000", "2024-01-06T15:20:00.000Z"],
        ["Sat, 6 Jan 2024 07:20:00 -0800", "2024-01-06T15:20:00.000Z"],
        ["Sat Jan  6 07:20:00 PST 2024", "2024-01-06T15:20:00.000Z"],
        ["Sat Jan  6 15:20:00 UTC 2024", "2024-01-06T15:20:00.000Z"],
        ["Sat Jan 06 2024 07:20:00 GMT-0800 (Pacific Standard Time)", "2024-01-06T15:20:00.000Z"],
        ["Sat Jan 6 15:20:00 2024 -0800", "2024-01-06T23:20:00.000Z"],
        ["2024-01-06 15:20:00 +0000 UTC", "2024-01-06T15:20:00.000Z"],
        ["2024-01-06 07:20:00 -0800 PST", "2024-01-06T15:20:00.000Z"],
    ]));

    describe("photo metadata, logs and spreadsheets", () => resolves([
        ["2024:01:06 15:20:00", "2024-01-06T15:20:00.000Z"],
        ["2024:01:06 15:20:00+01:00", "2024-01-06T14:20:00.000Z"],
        ["2024-01-06 15:20:00,123", "2024-01-06T15:20:00.123Z"],
        ["2024/01/06 15:20:00", "2024-01-06T15:20:00.000Z"],
        ["2024/1/6", "2024-01-06T12:34:56.789Z"],
        ["2024.01.06", "2024-01-06T12:34:56.789Z"],
        ["1/6/2024, 3:20:00 PM", "2024-01-06T15:20:00.000Z"],
        ["06-Jan-2024 15:20", "2024-01-06T15:20:00.000Z"],
        ["2024-Jan-06 15:20", "2024-01-06T15:20:00.000Z"],
        ["2024 Jan 6", "2024-01-06T12:34:56.789Z"],
        ["06JAN2024", "2024-01-06T12:34:56.789Z"],
        ["Sat 06-Jan-2024 03:20PM PST", "2024-01-06T23:20:00.000Z"],
    ]));

    describe("day first", () => resolves([
        // Dots: the day always comes first.
        ["06.01.2024", "2024-01-06T12:34:56.789Z"],
        ["6.1.2024 15:20", "2024-01-06T15:20:00.000Z"],
        // Slashes: month first, unless the first number cannot be a month.
        ["25/12/2024", "2024-12-25T12:34:56.789Z"],
        ["13/1", "2025-01-13T12:34:56.789Z"],
        ["06/01/2024", "2024-06-01T12:34:56.789Z"],
    ]));

    describe("ordinals and words", () => resolves([
        ["January 6th, 2024", "2024-01-06T12:34:56.789Z"],
        ["6th January 2024", "2024-01-06T12:34:56.789Z"],
        ["the 6th of January 2024", "2024-01-06T12:34:56.789Z"],
        ["4th of July", "2025-07-04T12:34:56.789Z"],
        ["July 4th", "2025-07-04T12:34:56.789Z"],
        ["1st Jan", "2025-01-01T12:34:56.789Z"],
        ["Jan 22nd 2024 at 3pm", "2024-01-22T15:00:00.000Z"],
        ["3pm on Jan 6, 2024", "2024-01-06T15:00:00.000Z"],
        ["on Jan 6 at 3pm", "2025-01-06T15:00:00.000Z"],
    ]));

    describe("clock times", () => resolves([
        ["3:20 p.m.", "2025-06-10T15:20:00.000Z"],
        ["3:20 P.M.", "2025-06-10T15:20:00.000Z"],
        ["3 p.m.", "2025-06-10T15:00:00.000Z"],
        ["12:15 a.m.", "2025-06-10T00:15:00.000Z"],
        ["12 noon", "2025-06-10T12:00:00.000Z"],
        ["12 midnight", "2025-06-10T00:00:00.000Z"],
        ["2130 hours", "2025-06-10T21:30:00.000Z"],
        ["2130hrs", "2025-06-10T21:30:00.000Z"],
        ["0815h", "2025-06-10T08:15:00.000Z"],
        ["15:20 hrs", "2025-06-10T15:20:00.000Z"],
        ["1520Z", "2025-06-10T15:20:00.000Z"],
        ["6 Jan 2024 1520Z", "2024-01-06T15:20:00.000Z"],
    ]));

    describe("time zones", () => resolves([
        ["3pm EST", "2025-06-10T20:00:00.000Z"],
        ["3pm EDT", "2025-06-10T19:00:00.000Z"],
        ["3:20 PM PST", "2025-06-10T23:20:00.000Z"],
        ["15:20 CET", "2025-06-10T14:20:00.000Z"],
        ["15:20 BST", "2025-06-10T14:20:00.000Z"],
        ["15:20 JST", "2025-06-10T06:20:00.000Z"],
        ["15:20 ACST", "2025-06-10T05:50:00.000Z"],
        ["15:20 UTC+5", "2025-06-10T10:20:00.000Z"],
        ["15:20 UTC+05:30", "2025-06-10T09:50:00.000Z"],
        ["15:20 UTC−8", "2025-06-10T23:20:00.000Z"],
        ["15:20 GMT-0800", "2025-06-10T23:20:00.000Z"],
        ["UTC+5 15:20", "2025-06-10T10:20:00.000Z"],
        ["15:20 -0800", "2025-06-10T23:20:00.000Z"],
        ["15:20 (UTC)", "2025-06-10T15:20:00.000Z"],
        // ET follows daylight saving: EDT in July, EST in January.
        ["July 4 2024 9 p.m. ET", "2024-07-05T01:00:00.000Z"],
        ["Jan 6 2024 9pm ET", "2024-01-07T02:00:00.000Z"],
        ["Jan 6 2024 9pm PT", "2024-01-07T05:00:00.000Z"],
        // On the day the clocks go back, 1:30 occurs twice: the first (EDT) is used.
        ["Nov 2 2025 1:30am ET", "2025-11-02T05:30:00.000Z"],
        ["March 9 2025 3:30am ET", "2025-03-09T07:30:00.000Z"],
    ]));

    test.each([
        ["March 9 2025 2:30am ET", undefined], ["March 9 2025 2:00 ET", undefined],
        // The zone of a Go To place: in Paris the clocks go from 02:00 to 03:00.
        ["Mar 30 2025 02:30", "Europe/Paris"],
    ])("declines %s, a time that the clocks skip", (text, timeZone) => {
        expect(resolveDateTimeString(text, {...options, timeZone})).toBeNull();
    });

    test("a skipped time is declined only when typed, not when carried over", () => {
        // The base time 02:30 local does not exist on March 9 in New York; a date
        // alone keeps a nearby instant rather than failing.
        const base = {...options, baseDate: new Date("2025-03-01T07:30:00Z"), timeZone: "America/New_York"};
        expect(resolveDateTimeString("March 9 2025", base)).not.toBeNull();
    });

    describe("a full stop that ends a sentence", () => resolves([
        [" dec 3, 2021.  6pm CST", "2021-12-04T00:00:00.000Z"],
        ["Dec. 3, 2021. 6 p.m. CST", "2021-12-04T00:00:00.000Z"],
        ["Jan 6.", "2025-01-06T12:34:56.789Z"],
        ["6pm.", "2025-06-10T18:00:00.000Z"],
        ["15:20:30.250.", "2025-06-10T15:20:30.250Z"],
        ["6.1.2024.", "2024-01-06T12:34:56.789Z"],
    ]));

    test("a stated zone wins over the zone of the place", () => {
        const inNewYork = {...options, timeZone: "America/New_York"};
        expect(resolveDateTimeString("Jan 6 2024 3pm", inNewYork).toISOString()).toBe("2024-01-06T20:00:00.000Z");
        expect(resolveDateTimeString("Jan 6 2024 3pm PT", inNewYork).toISOString()).toBe("2024-01-06T23:00:00.000Z");
        expect(resolveDateTimeString("Jan 6 2024 3pm JST", inNewYork).toISOString()).toBe("2024-01-06T06:00:00.000Z");
    });

    test.each([
        // A two-digit year: we would rather decline than guess the century.
        "6 Jan 24", "06JAN24", "1/6/24", "January 6, '24", "06.01.24", "Saturday, 06-Jan-24 15:20:00 GMT",
        // A range, not a zone offset: "-10:00" after a bare "09:00".
        "9:00-10:00", "09:00-10:00", "15:20-16:00",
        // IST is India, Ireland or Israel.
        "15:20 IST",
        // Offsets that no zone has.
        "15:20 UTC+15", "2024-01-06T15:20:00-13:00", "12:30 -12:30",
        // Two zones that disagree.
        "3pm EST UTC", "2024-01-06 07:20:00 -0800 EST", "2024-01-06T15:20Z+08:00",
        // Year or time? "2024Z" could be 20:24Z; "1520 UTC" could be the year 1520.
        "Jan 6 2024Z", "1520 UTC",
        // An offset of hours only must be attached to the time.
        "15:20 +05",
        // Eight bare digits are a frame number, and "January 2024" has no day.
        "20240106", "January 2024",
        // A zone abbreviation counts only after a time or date.
        "EST", "PT 3pm",
    ])("declines %s", text => {
        expect(parseDateTimeString(text)).toBeNull();
    });

    test("an ISO date and time keep a minus offset that a bare time declines", () => {
        expect(parseDateTimeString("2024-01-06 09:00-10:00").offsetHours).toBe(-10);
        expect(parseDateTimeString("09:00:00-10:00").offsetHours).toBe(-10);
        expect(parseDateTimeString("09:00+10:00").offsetHours).toBe(10);
    });

    test.each([
        ["6 Jan 24", true], ["06JAN24", true], ["15 Mar 23", true], ["4 Jul 23 21:30", true], ["1/6/24", true],
        ["January 6, '24", true], ["06.01.24", true],
        ["6 Jan 2024", false], ["6 May 15:20", false], ["6 Jan 12 pm", false], ["Jan 6 12 noon", false],
        ["51.8 -1.8 Jun 10 6PM", false], ["40-26-46 79-58-56", false], ["Jan 24", false],
    ])("hasTwoDigitYearDate(%s) is %s", (text, expected) => {
        expect(hasTwoDigitYearDate(text)).toBe(expected);
    });
});
