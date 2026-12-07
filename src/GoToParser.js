// Shared, side-effect-free grammar for Go To, pasted text, and chat navigation.
import {hasTwoDigitYearDate, isZoneText, parseDateTimeString} from "./DateTimeParser";
import {parseLatLonAlt} from "./CoordinateParser";
import {parsePastedTLE} from "./TLEGrammar";
import {extractDirection} from "./DirectionParser";
import {startsWithUSState} from "./USStates";

const NUMBER = /^[-+]?\d+(?:\.\d+)?$/;
const NAVIGATION = /^(?:(?:go|move|goto|fly)(?:\s+to)?|set\s+location(?:\s+to)?)\s+(.+)$/i;
const CLOCK = /^(?:set\s+)?(?:date\s*time|date|time)\s+(?:to\s+)?(.+)$/i;
const MOTION = /^(?:on|off|ahead|back|backwards?|forwards?|up|down|left|right|in|out|away|there|here|home|north|south|east|west|northeast|northwest|southeast|southwest|faster|slower|slow|fast|first|last|next|previous|prev|again|ok|okay)$/i;
const NON_PLACE_START = /^(?:set|show|hide|enable|disable|turn|load|get|fetch|zoom|play|pause|stop|start|resume|go|move|point|look|looking|facing|pointing|aiming|turning|frame|make|change|calculate|evaluate|ambient|how|why|who|what|which|when|where|is|are|was|were|do|does|can|could|should|would|will|may|might|tell|explain|please|I|you|we)\b/i;
// No place name has a clock time, an ISO date, "1520Z" or "January 2024" in it.
// Text like that, which the date/time grammar declined ("9:00-10:00",
// "Jan 6 1520Z", "1520 UTC"), fails rather than going to the geocoder.
const DATE_TIME_LIKE = new RegExp([
    String.raw`\d:\d\d`, String.raw`\d ?[ap]\.?m\b`, String.raw`\b\d{1,2}h\d\d\b`, String.raw`\bo'clock\b`,
    String.raw`\b(?:half|quarter) (?:past|to) \d`, String.raw`\b\d{4}-\d{1,2}-\d{1,2}\b`,
    String.raw`\b\d{4} ?(?:z|utc|gmt|hrs?|hours)\b`,
    // Only a whole "January 2024": "Cape May 1700 Beach Ave" is an address.
    String.raw`^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,? \d{4}$`,
].join("|"), "i");
// A time word that starts many place names: Sunrise (Florida), Sunset Boulevard,
// Midnight (Mississippi), Dawn (Texas), Morning Sun (Iowa), Evening Shade.
const NAMED_TIME_WORD = /^(?:sunrise|sunset|moonrise|moonset|morning|evening|night|dusk|dawn|noon|midnight)$/i;
// A weekday alone at the start, then a space, starts a place name: Friday Harbor
// (Washington), Sunday River (Maine). "Wednesday, Bingley", "Wednesday in Bingley",
// "next Wednesday Bingley" and "Wednesday 9pm Bingley" are a day and a place.
const WEEKDAY_WORD = /^(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sunday)$/i;

function placeText(text) {
    if (!text || MOTION.test(text) || NON_PLACE_START.test(text)
        || /\b(?:before|after)\b/i.test(text)
        || /\s(?:and|then)\s+(?:set|show|hide|load|go|move|point|look|zoom|play|pause)\b/i.test(text)) return false;
    if (parseLatLonAlt(text, {loose: true})) return true;
    // A place has a letter, and is not itself a date or time: "12" in "12 noon",
    // "123" in "15:20:00,123", "Jan 6" in "Jan 6 1520Z" are not places.
    return /\p{L}/u.test(text) && !DATE_TIME_LIKE.test(text) && !hasTwoDigitYearDate(text)
        && !isZoneText(text) && !parseDateTimeString(text);
}

// A time word, then a comma, at the START of the text is the first part of a
// "City, State" name: "Sunrise, Florida", "Midnight, Mississippi". It counts as a
// time only with another date/time part after the place ("Sunrise, Bingley June
// 10"). Without the comma it is a time: "sunrise Bingley" is Bingley at sunrise.
// Known limit: "Sunset Boulevard" and "9/11 Memorial" read as a time and a place.
function weakLeadingTime(prefix, after) {
    return NAMED_TIME_WORD.test(prefix) && /^\s*,/.test(after);
}

// Remove the punctuation that ends a sentence or a part ("Bingley. 9pm!"), but
// not the full stop that closes "p.m." or "D.C.".
function endPunctuation(text) {
    const trimmed = text.replace(/[\s,!?]+$/, "");
    return /(?<!\.\p{L})\.$/u.test(trimmed) ? trimmed.slice(0, -1).replace(/[\s,]+$/, "") : trimmed;
}

/** Chat leaves bare numbers to conversational replies, and bare names to its
 * final fallback so existing commands and small talk get first refusal.
 * Any request can also carry a direction for the look camera: {heading, direction}
 * on a "time" or "location" request, or a "direction" request alone. */
export function parseGoToString(input, {chat = false, allowBarePlace = !chat} = {}) {
    if (typeof input !== "string" || !input.trim()) return null;
    let text = input.trim();
    // Check before whitespace/prefix handling: TLEs can have multiple lines.
    if (parsePastedTLE(text)) return {kind: "tle", text};
    // A semicolon or a spaced dash separates parts like a comma: "Bingley; 9pm",
    // "Bingley - June 10 - 9pm". A full stop at the end is punctuation, but not
    // the one that closes "p.m." or "D.C.".
    text = endPunctuation(text.replace(/\s*;\s*|\s+[-–—]\s+/g, ", "));
    const navigation = NAVIGATION.exec(text);
    if (navigation) text = navigation[1].trim();

    // A coordinate is never a direction: "N 40 W 74", "45° 120°".
    const direction = parseLatLonAlt(text, {loose: true}) ? null : extractDirection(text, {chat});
    if (direction?.conflict) return null;
    if (!direction) return parseTarget(text, {chat, allowBarePlace, navigation});
    // "go north" and "move west 9pm" ask to move, which Go To cannot do.
    if (navigation && !direction.strong && direction.first) return null;
    const view = {heading: direction.heading, direction: direction.direction};
    if (!direction.rest) return {kind: "direction", ...view};
    // "Bingley looking north" asks to go there, also in chat.
    // "in Bingley looking north", "from Bingley, facing west".
    const rest = direction.rest.replace(/^(?:in|from|at)\s+(?=\S)/i, "");
    const target = parseTarget(rest, {chat, allowBarePlace: allowBarePlace || direction.strong, navigation});
    return target?.kind === "time" || target?.kind === "location" ? {...target, ...view} : null;
}

function parseTarget(text, {chat, allowBarePlace, navigation}) {
    const frame = /^(?:set\s+)?frame\s+(?:to\s+)?([-+]?\d+(?:\.\d+)?)$/i.exec(text);
    if (frame || (NUMBER.test(text) && (!chat || navigation))) {
        return {kind: "frame", frame: Math.trunc(Number(frame?.[1] ?? text))};
    }
    // In chat a lone "2" is usually an answer to an offered choice.
    if (NUMBER.test(text)) return null;
    const clock = CLOCK.exec(text);
    const time = clock && /^\d{1,2}$/.test(clock[1]) ? `${clock[1]}:00` : (clock?.[1] ?? text);
    const coordinates = parseLatLonAlt(text, {loose: true});
    if (parseDateTimeString(time)) {
        // "15:20 +05:30" is a time with an offset and also 15°20' N, 5°30' E.
        // Decline, rather than guess. (A date that MGRS can also read, such as
        // "6 Jan 2024", stays a date: a month name is the stronger signal.)
        if (!clock && coordinates && coordinates.format !== "mgrs") return null;
        return {kind: "time", time};
    }
    if (clock || frame) return null;
    // "6 Jan 24" is declined as a date (two-digit year) and is also an MGRS
    // reference. It must fail, not fly to the South Pacific. "this Wednesday" can
    // be the last one or the next one; it must fail, not search for "this".
    if (hasTwoDigitYearDate(text) || /\bthis (?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i.test(text)) return null;

    if (coordinates) return {kind: "location", location: text, coordinates};

    // Recognize date/time on either side of a contiguous place name. This
    // keeps "New York" intact in "June 10 New York 6PM", using the same
    // date/time grammar as the Time menu, without depending on punctuation.
    const prefixes = [{end: 0, time: ""}];
    const suffixes = [{start: text.length, time: ""}];
    // "Bingley. 9pm": a full stop that ends a part is punctuation.
    const trimPart = part => endPunctuation(part.replace(/^[\s,]+/, ""));
    // "at" and "on" join a time ("Bingley at 9pm", "Bingley on June 10"); "in" and
    // "from" join a place ("9pm in Bingley").
    for (const separator of text.matchAll(/,\s*|\s+(?:(?:at|on|in|from)\s+)?/gi)) {
        const end = separator.index + separator[0].length;
        const prefix = trimPart(text.slice(0, separator.index));
        const suffix = trimPart(text.slice(end));
        // "June 10, Sunrise, Florida": a time word before a comma and a state is
        // the town, not a time, wherever it stands.
        const lastWord = /\S+$/.exec(prefix)?.[0] ?? "";
        // A day after "next", "last" or "on" is a date, not a town.
        const townDay = WEEKDAY_WORD.test(lastWord) && !/\b(?:next|last|on)\s+\S+$/i.test(prefix);
        const townWord = separator[0].startsWith(",") && (NAMED_TIME_WORD.test(lastWord) || townDay)
            && startsWithUSState(text.slice(end));
        // Only the bare word, then a space, then a word: not "Wednesday. Bingley"
        // or "Wednesday 51.8, -1.8".
        const nameStart = WEEKDAY_WORD.test(text.slice(0, separator.index)) && /^\s+$/.test(separator[0])
            && /^\p{L}/u.test(text.slice(end));
        if (!townWord && !nameStart && parseDateTimeString(prefix)) prefixes.push({end, time: prefix, weak: weakLeadingTime(prefix, text.slice(separator.index))});
        if (parseDateTimeString(suffix)) suffixes.push({start: separator.index, time: suffix});
    }
    let best = null;
    for (const prefix of prefixes) {
        for (const suffix of suffixes) {
            const length = prefix.time.length + suffix.time.length;
            if (!length || prefix.end >= suffix.start || length <= (best?.length ?? 0)) continue;
            const location = trimPart(text.slice(prefix.end, suffix.start));
            if (!placeText(location)) continue;
            const combined = [prefix.time, suffix.time].filter(Boolean).join(", ");
            // A weak leading word with no partner stays in the place name, and so
            // does one that conflicts with its partner ("Midnight, Mississippi, 9pm").
            // Two conflicting times still fail below ("June 10 Bingley July 12").
            if (prefix.weak && (!suffix.time || !parseDateTimeString(combined))) continue;
            best = {location, time: combined, length};
        }
    }
    if (best) {
        // Two conflicting times/dates must fail, rather than treating one as
        // part of a place name and silently performing only half the request.
        return parseDateTimeString(best.time) ? {kind: "location", location: best.location, time: best.time} : null;
    }
    if (!placeText(text)) return null;
    // Do not geocode an unsupported extra command or an invalid clock as part
    // of the place name. The caller can offer AI instead of doing half a task.
    if (/\b(?:today|tomorrow|yesterday|tonight|now)\b|\s(?:at|on)\s+\d|,\s*\d+\s*(?::|[ap]m\b)/i.test(text)) return null;
    if (!navigation && (!allowBarePlace || (chat && !/^[\p{L}\p{M}][\p{L}\p{M}\d .,'’\-]{0,79}$/u.test(text)))) return null;
    return {kind: "location", location: text};
}
