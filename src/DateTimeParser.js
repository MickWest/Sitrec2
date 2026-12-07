// Shared parsing for the Go To box and the Time editor's date/time text field.
//
// Only what the user actually typed is changed: a time with no date keeps the
// current date, a date with no time keeps the current time of day. Anything
// left over after the date/time tokens are removed means this ISN'T a date —
// that guard is what stops place names like "Mayfield" or "5 Jackson Street"
// being swallowed here instead of reaching the geocoder.
//
// Resolution is separate from applying the result, so each editor can retain
// its own edit target, playback and undo behavior.
import {resolveCelestialTime} from "./CelestialTime";
import {utcOffsetHoursInZone, zoneWallClockToInstant} from "./TimeZoneLookup";
import {extractTimeOffset} from "./TimeOffsetParser";

const MONTH_NAMES = [
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december"
];

// Accepts a full name or its three-letter abbreviation (plus "sept"), but NOT a
// longer word that merely starts with one ("may" yes, "mayfield" no).
function monthFromWord(word) {
    const w = word.replace(/\.$/, "");
    if (w === "sept") return 9;
    const i = MONTH_NAMES.findIndex(m => m === w || m.slice(0, 3) === w);
    return i >= 0 ? i + 1 : null;
}

// Zone abbreviations with one fixed offset. The North American set is the one
// RFC 2822 and JavaScript's Date.parse accept, so CST is US Central, not China.
// Left out on purpose: abbreviations that are also common words (WET, WEST, CAT,
// EAT). An explicit offset ("+01:00") covers those.
const ZONE_OFFSETS = {
    est: -5, edt: -4, cst: -6, cdt: -5, mst: -7, mdt: -6, pst: -8, pdt: -7,
    akst: -9, akdt: -8, hst: -10, hdt: -9, ast: -4, adt: -3,
    bst: 1, cet: 1, cest: 2, eet: 2, eest: 3, msk: 3, sast: 2,
    hkt: 8, sgt: 8, awst: 8, jst: 9, kst: 9, acst: 9.5, acdt: 10.5, aest: 10, aedt: 11, nzst: 12, nzdt: 13,
};
// "9 p.m. ET": the generic US names follow daylight saving, so they name a zone.
const ZONE_NAMES = {et: "America/New_York", ct: "America/Chicago", mt: "America/Denver", pt: "America/Los_Angeles"};
// IST is India (+05:30), Ireland (+01:00) or Israel (+02:00), and no reading
// dominates. A time with it is declined, so that the user types the offset.
const AMBIGUOUS_ZONES = ["ist"];
const ZONE_WORDS = [...Object.keys(ZONE_OFFSETS), ...Object.keys(ZONE_NAMES), ...AMBIGUOUS_ZONES];
// A zone abbreviation counts only right after a time or a date ("3pm EST",
// "15:20:00 PST 2024"), so "Lisbon, PT, 3pm" keeps PT as part of the place.
const ZONE_WORD = new RegExp(`(?<=(?:\\d|[ap]m|noon|midnight|hrs|hours) ?)(${ZONE_WORDS.join("|")})\\b`);

// One zone part: a name with an optional offset ("EST", "UTC+15", "GMT-0800"),
// or a bare offset ("+05:30").
const ZONE_PART = new RegExp(`^(?:(?:utc|gmt|z|${ZONE_WORDS.join("|")})(?:[+-]\\d{1,2}(?::?\\d{2})?)?|[+-]\\d{1,2}(?::?\\d{2})?)$`);

/** True for text made only of zone names and offsets ("EST", "UTC+15", "EST PST").
 * The date/time grammar declined it (ambiguous, out of range, or in conflict with
 * another zone), so Go To must fail rather than geocode it. */
export function isZoneText(text) {
    if (typeof text !== "string") return false;
    const parts = text.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
    return parts.length > 0 && parts.every(part => ZONE_PART.test(part));
}

// Real offsets run from UTC-12 to UTC+14.
function offsetFrom(sign, hours, minutes = "0") {
    const h = +hours, m = +minutes;
    if (m > 59) return null;
    const value = (h + m / 60) * (sign === "-" ? -1 : 1);
    return value >= -12 && value <= 14 ? value : null;
}

// ISO 8601 basic format ("20240106T152000Z") rewritten in the extended form the
// grammar reads. The "T" is required: eight bare digits stay a frame number.
function expandBasicISO(text) {
    return text.replace(/\b(\d{4})(\d{2})(\d{2})t(\d{2})(\d{2})(\d{2})?([.,]\d+)?(?=z\b|[+-]\d|\s|$)/,
        (m, y, mo, d, h, mi, s, f) => `${y}-${mo}-${d}t${h}:${mi}${s ? ":" + s + (f ?? "") : ""}`);
}

const MONTH_PATTERN = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
// The two digits are an hour, not a year, in "6 May 15:20" and "6 Jan 12 pm". The
// day must not be the end of a decimal: in "51.8 -1.8 Jun 10" there is no "8 Jun".
// Nor the start of a decimal: "Jun 10, 51.8, -1.8" is a date and a coordinate.
const NOT_A_YEAR_AFTER = "(?![\\w':]|\\.\\d| ?(?:[ap]\\.?m|noon|midnight|o'clock|hours?|hrs?)\\b)";
// A day of the month, 1 to 31: "Area 51 June 10" has no two-digit year.
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const TWO_DIGIT_YEAR_DATES = [
    new RegExp(`(?<![\\d.])\\b${DAY}(?:st|nd|rd|th)?(?: of)?[ -]?${MONTH_PATTERN}[ -]?'?\\d{2}${NOT_A_YEAR_AFTER}`), // 6 Jan 24, 06JAN24
    new RegExp(`\\b${MONTH_PATTERN} ${DAY}(?:st|nd|rd|th)?(?:,? '|, ?)\\d{2}${NOT_A_YEAR_AFTER}`),           // Jan 6, '24
    // Slashes and dots only: dashes are also a DMS coordinate form ("12-30-45 045-10-20").
    /(?<![\d.])\b\d{1,2}[/.]\d{1,2}[/.]\d{2}(?![\w/.:])/,                                                            // 1/6/24, 06.01.24
];

/**
 * True for text that is plainly a date with a two-digit year. The grammar
 * declines these rather than guess the century, and Go To must not pass them
 * on to the coordinate parser or the geocoder either: "6 Jan 24" and "06JAN24"
 * are also valid MGRS references, in the South Pacific.
 */
export function hasTwoDigitYearDate(text) {
    if (typeof text !== "string") return false;
    const lower = text.toLowerCase().replace(/\s+/g, " ");
    return TWO_DIGIT_YEAR_DATES.some(re => re.test(lower));
}

// The longest each month can be. February gets 29 here because the year may not
// be known at parse time; resolveDateTimeString() re-checks against the actual
// year, which is where "2/29 in a non-leap year" is caught.
const LONGEST_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function validDate(month, day) {
    return month >= 1 && month <= 12 && day >= 1 && day <= LONGEST_MONTH[month - 1];
}

// 12-hour clock to 24-hour. 12am is 00, 12pm is 12.
function to24Hour(hour, meridiem) {
    if (!meridiem) return hour;
    if (meridiem === "am") return hour === 12 ? 0 : hour;
    return hour === 12 ? 12 : hour + 12;
}

// The first two letters of a weekday name, to its JavaScript day number.
const WEEKDAY_INDEX = {su: 0, mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6};

// Days from today to the weekday: "recent" counts today, "last" and "next" do not.
function weekdayShift({day, rule}, todayDay) {
    const back = (todayDay - day + 7) % 7;
    if (rule === "next") return (day - todayDay + 7) % 7 || 7;
    return rule === "last" ? -(back || 7) : -back;
}

/**
 * Read one date and/or time expression. Returns null when any of the text is not
 * part of it, so that the caller can try it as a frame, a coordinate or a place.
 *
 * @param {string} input
 * @returns {{date: {year?:number, month:number, day:number}|null,
 *            time: {hour:number, minute:number, second:number, millisecond:number}|null,
 *            utc: boolean, offsetHours?: number, timeZone?: string, relativeDay?: number, now?: boolean,
 *            weekday?: {day: number, rule: "recent"|"last"|"next"},
 *            namedTime?: string, timeShiftMS?: number} | null}
 */
export function parseDateTimeString(input) {
    if (typeof input !== "string" || !input.trim()) return null;

    // Lowercased, so ISO's "T" and "Z" arrive as "t" and "z". Dashes and the
    // minus sign (Wikipedia writes "UTC−05:00") become "-", and each run of
    // whitespace becomes one space, so the patterns below need at most " ?".
    let rest = expandBasicISO(input.trim().toLowerCase()
        .replace(/[\u2010-\u2015\u2212]/g, "-")
        .replace(/\s+/g, " "));
    // A "-08:00" after an ISO date and time is a zone; after a bare "09:00" it
    // is more likely the end of a range. Note which this is before the "T" goes.
    const isoDateTime = /\d{4}-\d{1,2}-\d{1,2}[t ]\d{1,2}:\d{2}/.test(rest);
    // Split the date from the time so the two halves parse independently
    // ("2024-01-06t15:20:00z"), and read AP style "3:20 p.m." as "3:20 pm".
    rest = rest.replace(/(?<=\d)t(?=\d)/, " ").replace(/(?<=\d ?)([ap])\. ?m\b\.?/g, "$1m")
        // A full stop that ends a sentence or an abbreviation ("Dec 3, 2021. 6pm
        // CST", "Jan 6.", "Dec. 3") is punctuation. A dot between digits is not
        // touched: it separates a date ("6.1.2024") or a fraction ("15:20:30.25").
        .replace(/(?<=[\da-z])\.(?=[ ,]|$)/g, "");
    const modifier = extractTimeOffset(rest);
    if (!modifier) return null;
    rest = modifier.text;
    let time = null;
    let date = null;
    let relativeDay;
    let weekday;                // a day of the week with no calendar date
    let now = false;
    let namedTime;
    let utcMarker = false;      // "Z", "UTC" or "GMT" with no offset
    let zulu4 = false;          // a four-digit "1520Z"
    let timeZone;               // a zone that follows daylight saving ("ET")
    const offsets = [];         // every explicit offset, in hours east of UTC

    // Remove the first match that the handler accepts. A handler returns false
    // to decline a match, and the next match is tried.
    const take = (re, handler) => {
        const all = new RegExp(re.source, re.flags + "g");
        for (const m of rest.matchAll(all)) {
            if (handler(m) === false) continue;
            rest = (rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length)).replace(/ {2,}/g, " ");
            return true;
        }
        return false;
    };

    // 1. A date that starts with a four-digit year: ISO "2024-01-06", and
    // "2024/01/06", "2024.01.06" and EXIF's "2024:01:06" (one separator kind).
    // Taken before clock times, so "2024:01:06" is not read as the time 01:06.
    take(/\b(\d{4})([-/.:])(\d{1,2})\2(\d{1,2})(?!\d)/, (m) => {
        if (!validDate(+m[3], +m[4])) return false;
        date = {month: +m[3], day: +m[4], year: +m[1]};
    });
    // "2024 Jan 6", "2024-Jan-06" (the astronomers' order).
    if (!date) take(/\b(\d{4})[ -]([a-z]{3,9}\.?)[ -](\d{1,2})(?:st|nd|rd|th)?\b/, (m) => {
        const month = monthFromWord(m[2]);
        if (month === null || !validDate(month, +m[3])) return false;
        date = {month, day: +m[3], year: +m[1]};
    });

    // 2. Zone abbreviations, while the time before them is still in place.
    let ambiguousZone = false;
    take(ZONE_WORD, (m) => {
        if (m[1] in ZONE_OFFSETS) offsets.push(ZONE_OFFSETS[m[1]]);
        else if (m[1] in ZONE_NAMES) timeZone = ZONE_NAMES[m[1]];
        else ambiguousZone = true;
    });
    if (ambiguousZone) return null;

    // 3. Numeric offsets take precedence over the displayed zone. Consume them
    // before the clock parser can mistake one for the stated time.
    // "UTC+5", "UTC-08:00", "GMT-0800", "UTC+0530", anywhere.
    take(/(?<![a-z])(?:utc|gmt) ?([+-])(\d{1,2})(?::?(\d{2}))?(?![\d:])/, (m) => {
        const value = offsetFrom(m[1], m[2], m[3]);
        if (value === null) return false;
        offsets.push(value);
    });
    // Right after a clock time: "15:20:00+05:30", "15:20:00-0800", "15:20:00+05",
    // "15:20:00 -0800". After a bare "09:00", "-10:00" and "-10" are declined:
    // there they end a range. "+05" alone must be attached.
    take(/(?<=\d:\d\d(?<sec>:\d\d(?:[.,]\d{1,9})?)?)(?<space> ?)(?<sign>[+-])(?<h>\d{2})(?:(?<colon>:?)(?<m>\d{2}))?(?![\d:])/, (m) => {
        const g = m.groups;
        if (g.sign === "-" && (g.colon || g.m === undefined) && !g.sec && !isoDateTime) return false;
        if (g.space && g.m === undefined) return false;
        const value = offsetFrom(g.sign, g.h, g.m);
        if (value === null) return false;
        offsets.push(value);
    });
    // After the year, as git and some mail programs write it: "15:20:00 2024 -0800".
    take(/(?<=\b\d{4} )([+-])(\d{2})(\d{2})(?![\d:])/, (m) => {
        const value = offsetFrom(m[1], m[2], m[3]);
        if (value === null) return false;
        offsets.push(value);
    });

    // 4. Four-digit military and aviation times: "2130 hours", "2130hrs", "1520Z".
    // The suffix is required: four bare digits are a frame number, and in
    // "1520 UTC" the 1520 could as well be a year.
    take(/\b([01]\d|2[0-3])([0-5]\d)(?: ?(?:hours|hrs|hr|h)\b|(z)\b)/, (m) => {
        time = {hour: +m[1], minute: +m[2], second: 0, millisecond: 0};
        if (m[3]) zulu4 = utcMarker = true;
    });

    // 5. "17:33UTC", "17:33 GMT", "15:20Z" - an explicit UTC marker means the time
    // is absolute, whatever time zone the Time menu is displaying. No leading \b:
    // in "17:33utc" there is no boundary between the digit and the "u". A word
    // that merely contains "utc" ("Dutch") still fails the trailing \b, and
    // anything that slipped through would be caught by the leftover check.
    // No leading \s* before "utc"/"gmt": an unanchored \s* is retried from every index,
    // so a long run of spaces costs quadratic time (CodeQL js/polynomial-redos). The space
    // it used to eat is left in `rest`, which changes nothing - take() writes a space back
    // in place of the match anyway, and the leftover check below ignores whitespace.
    take(/(?:utc|gmt)\b|(?<=\d) ?z\b/, () => { utcMarker = true; });

    take(/\bnow\b/, () => { now = true; });
    take(/\b(yesterday|today|tomorrow)\b/, (m) => {
        relativeDay = {yesterday: -1, today: 0, tomorrow: 1}[m[1]];
    });
    take(/\b(sunrise|sunset|moonrise|moonset|morning|evening|night|dusk|dawn)\b/, m => { namedTime = m[1]; });

    // "noon", "12 noon", "12:00 noon".
    if (!time) take(/\b(?:12(?::00)? ?)?noon\b/, () => { time = {hour: 12, minute: 0, second: 0, millisecond: 0}; });
    if (!time) take(/\b(?:12(?::00)? ?)?midnight\b/, () => { time = {hour: 0, minute: 0, second: 0, millisecond: 0}; });

    // "12:33am", "15:20", "15:20:30", "15:20 hrs", and ISO's "15:20:00.000" (or
    // ",000", the decimal comma of ISO 8601 and of Python's logs).
    if (!time) {
        take(/\b(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?(?: ?(am|pm)\b| ?(?:hours|hrs)\b|h\b)?/, (m) => {
            if (m[5] && (+m[1] < 1 || +m[1] > 12)) return false;
            const hour = to24Hour(+m[1], m[5]);
            const minute = +m[2];
            const second = m[3] ? +m[3] : 0;
            const millisecond = m[4] ? +m[4].slice(0, 3).padEnd(3, "0") : 0;
            if (hour > 23 || minute > 59 || second > 59) return false;
            time = {hour, minute, second, millisecond};
        });
    }
    // "12pm", "9 am" - a bare hour needs the am/pm, or it would eat frame numbers.
    if (!time) {
        take(/\b(\d{1,2}) ?(am|pm)\b/, (m) => {
            if (+m[1] < 1 || +m[1] > 12) return false;
            time = {hour: to24Hour(+m[1], m[2]), minute: 0, second: 0, millisecond: 0};
        });
    }

    // "Jan 5", "Jan 6, 2020", "January 6th, 2020", "Jan-06-2020".
    // (?: ?, ?| |-) rather than \s*,?\s* : the input has single spaces, and each
    // part matches at most one character, so a long run cannot be divided many
    // ways before the year fails to match (CodeQL js/polynomial-redos).
    if (!date) {
        take(/\b([a-z]{3,9}\.?)[ -](\d{1,2})(?:st|nd|rd|th)?(?:(?: ?, ?| |-)(\d{4}))?\b/, (m) => {
            const month = monthFromWord(m[1]);
            if (month === null || !validDate(month, +m[2])) return false;
            date = {month, day: +m[2], year: m[3] ? +m[3] : undefined};
        });
    }
    // The day-first order: "5 Jan 2020", "6th of January", "the 4th of July",
    // "06-Jan-2024", and the compact military "06JAN2024".
    if (!date) {
        take(/\b(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)?[ -]([a-z]{3,9}\.?)(?:(?: ?, ?| |-)(\d{4}))?\b|\b(\d{1,2})([a-z]{3})(\d{4})\b/, (m) => {
            const [day, word, year] = m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
            const month = monthFromWord(word);
            if (month === null || !validDate(month, +day)) return false;
            date = {month, day: +day, year: year ? +year : undefined};
        });
    }

    // "12/25", "12/26/2000". Month first, as in the US, unless the first number
    // cannot be a month ("25/12/2024" has only one reading). A year must be all
    // four digits - we would rather decline "12/26/00" than guess its century.
    if (!date) {
        take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?!\d)/, (m) => {
            const [month, day] = +m[1] > 12 ? [+m[2], +m[1]] : [+m[1], +m[2]];
            if (!validDate(month, day)) return false;
            date = {month, day, year: m[3] ? +m[3] : undefined};
        });
    }
    // "06.01.2024": with dots the day comes first, and the year is required.
    if (!date) {
        take(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/, (m) => {
            if (!validDate(+m[2], +m[1])) return false;
            date = {month: +m[2], day: +m[1], year: +m[3]};
        });
    }

    // Pasted timestamps often prefix the calendar date with a weekday. Treat it
    // as a label for the explicit date, never as a request to choose another day.
    // It can follow the time, and can have "on": "9pm on Tuesday, June 10".
    if (date) take(/(?<=^|[ ,])(?:on )?(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\.?(?=[ ,]|$)/, () => {});
    // Without a calendar date, a weekday IS the date, from the real calendar like
    // "yesterday": "Wednesday" is the latest Wednesday (today if it is Wednesday),
    // "last Wednesday" the one before today, "next Wednesday" the first after today.
    // Not "sun" alone: in Sitrec that is the Sun ("Sun City", "Rising Sun").
    else take(/(?<=^|[ ,])(?:on )?(?:(last|next) )?(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sunday)(?=[ ,]|$)/, (m) => {
        weekday = {day: WEEKDAY_INDEX[m[2].slice(0, 2)], rule: m[1] ?? "recent"};
    });

    // One zone, however many times it is stated: "+0000 UTC" and "-0800 PST" agree.
    const zones = new Set(offsets);
    if (utcMarker) zones.add(0);
    if (zones.size > 1 || (timeZone && zones.size)) return null;
    const zone = zones.size ? [...zones][0] : undefined;
    // JavaScript's "GMT-0800 (Pacific Standard Time)": the name repeats the offset.
    if (zone !== undefined || timeZone) take(/\( ?(?:\p{L}[\p{L} .]*)?\)/u, () => {});
    // "1520Z" after a date with no year: "Jan 6 2024Z" could be the year 2024 or 20:24Z.
    if (zulu4 && date && date.year === undefined) return null;

    if (now && (date || time || namedTime || relativeDay !== undefined || weekday)) return null;
    if (time && namedTime) return null;
    if (date && relativeDay !== undefined) return null;
    if (weekday && relativeDay !== undefined) return null;
    if (!date && !time && !namedTime && !now && relativeDay === undefined && !weekday) return null;
    // A connector is allowed only between a recognized date and time.
    if ((date || relativeDay !== undefined || weekday) && (time || namedTime)) {
        take(/\bat\b/, () => {});
        take(/\bon\b/, () => {});
    }
    // Or at the start: "at 9pm", "at sunset", "on June 10", "on June 10 at 9pm".
    if (time || namedTime) take(/^ ?at\b/, () => {});
    if (date) take(/^ ?on\b/, () => {});
    // Every character has to be accounted for, or this was never a date/time.
    if (rest.replace(/[\s,]/g, "") !== "") return null;

    const utc = utcMarker && zone === 0;
    return {date, time, utc,
        ...(zone !== undefined && !utc ? {offsetHours: zone} : {}),
        ...(timeZone ? {timeZone} : {}),
        ...(relativeDay !== undefined ? {relativeDay} : {}),
        ...(weekday ? {weekday} : {}),
        ...(namedTime ? {namedTime} : {}),
        ...(modifier.timeShiftMS !== undefined ? {timeShiftMS: modifier.timeShiftMS} : {}),
        ...(now ? {now: true} : {})};
}

/**
 * Resolve user text to an instant without changing the scene. Missing fields
 * come from baseDate (the playhead or start being edited). Relative day names
 * and weekdays use the real clock's date in the input zone; "now" is the real instant.
 */
export function resolveDateTimeString(text, {baseDate = new Date(), offsetHours = 0, now = new Date(), location, timeZone} = {}) {
    const parsed = parseDateTimeString(text);
    if (!parsed || !Number.isFinite(baseDate?.getTime()) || !Number.isFinite(offsetHours)
        || !Number.isFinite(now?.getTime())) return null;
    // Apply elapsed time after resolving the anchor, so offsets can cross
    // midnight or a daylight saving change without moving the anchor's date.
    const shifted = date => {
        if (!date) return null;
        const result = new Date(date.getTime() + (parsed.timeShiftMS ?? 0));
        return Number.isFinite(result.getTime()) ? result : null;
    };
    if (parsed.now) return shifted(now);

    // A zone in the text ("9pm ET") wins over the zone the caller supplies.
    const zone = !parsed.utc && parsed.offsetHours === undefined ? (parsed.timeZone ?? timeZone) : null;
    const baseOffset = zone ? utcOffsetHoursInZone(zone, baseDate) : (parsed.offsetHours ?? (parsed.utc ? 0 : offsetHours));
    const nowOffset = zone ? utcOffsetHoursInZone(zone, now) : baseOffset;
    if (baseOffset === null || nowOffset === null) return null;
    const readOffset = baseOffset * 3600000;

    // The current instant, expressed in the frame the typed fields are in, so
    // unspecified fields carry over unchanged.
    const base = new Date(baseDate.getTime() + readOffset);
    const today = new Date(now.getTime() + nowOffset * 3600000);
    const dayShift = parsed.relativeDay ?? (parsed.weekday && weekdayShift(parsed.weekday, today.getUTCDay()));
    const calendar = dayShift === undefined ? base : new Date(today.getTime() + dayShift * 86400000);

    const year = parsed.date?.year ?? calendar.getUTCFullYear();
    const month = parsed.date?.month ?? (calendar.getUTCMonth() + 1);
    const day = parsed.date?.day ?? calendar.getUTCDate();
    const hour = parsed.time?.hour ?? base.getUTCHours();
    const minute = parsed.time?.minute ?? base.getUTCMinutes();
    const second = parsed.time?.second ?? base.getUTCSeconds();
    // A stated time carries its own sub-second part (0 unless ISO supplied one);
    // keep the current milliseconds only when the time of day was left alone.
    const ms = parsed.time ? (parsed.time.millisecond ?? 0) : base.getUTCMilliseconds();

    // Date.UTC ROLLS OVER instead of failing: Feb 29 in a non-leap year silently
    // becomes Mar 1. Going to a date the user did not ask for is worse than
    // declining, so check the day survives the round trip. (Only reachable for
    // Feb 29, since parseDateTimeString has already rejected days that no year
    // could make valid.)
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
        return null;
    }

    const toInstant = wall => zone ? zoneWallClockToInstant(wall, zone) : new Date(wall - readOffset);
    if (parsed.namedTime) {
        return shifted(resolveCelestialTime(parsed.namedTime, location,
            toInstant(probe.getTime()), toInstant(probe.getTime() + 86400000)));
    }
    const absolute = Date.UTC(year, month - 1, day, hour, minute, second, ms);
    if (!Number.isFinite(absolute)) return null;
    const instant = toInstant(absolute);
    // A typed time that the clocks skip ("2:30am ET" on the day they go forward)
    // does not exist there. Decline it, as for Feb 29 above, rather than give the
    // instant of another time. (A time that occurs twice, when the clocks go back,
    // is the first of the two.)
    if (zone && parsed.time && instant
        && instant.getTime() + Math.round(utcOffsetHoursInZone(zone, instant) * 3600000) !== absolute) return null;
    return shifted(instant);
}

/** Apply Go To text through the same path as editing the date/time sliders. */
export function applyDateTimeString(text, node) {
    if (!node) return false;
    const offsetHours = node.useTimeZone ? node.getTimeZoneOffset() : 0;
    const date = resolveDateTimeString(text, {baseDate: node.dateNow, offsetHours, location: node.getTimeLocation?.()});
    if (!date) return false;

    // Write the fields the way populate() does, then take the same path a slider
    // edit takes.
    const shown = new Date(date.getTime() + offsetHours * 3600000);
    node.dateTime.year = shown.getUTCFullYear();
    node.dateTime.month = shown.getUTCMonth() + 1;
    node.dateTime.day = shown.getUTCDate();
    node.dateTime.hour = shown.getUTCHours();
    node.dateTime.minute = shown.getUTCMinutes();
    node.dateTime.second = shown.getUTCSeconds();
    node.dateTime.millisecond = shown.getUTCMilliseconds();
    node.updateDateTime();

    return true;
}
