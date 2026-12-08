// A direction for the look camera in Go To text: "looking north", "look norht",
// "to the northeast", "in the northern sky", "270°", "270 degrees", "heading 270".
// Shared, side-effect-free grammar; GoToParser takes the direction out and reads
// the rest as a date/time and a place.
import {parseDateTimeString} from "./DateTimeParser";
import {startsWithUSState} from "./USStates";

const CARDINAL = {north: 0, east: 90, south: 180, west: 270};
const INTERCARDINAL = {northeast: 45, southeast: 135, southwest: 225, northwest: 315};
// "northern" and "northeastern" are the same directions, but only before "sky" or
// "horizon": "looking northern" is not English.
const WORDS = Object.fromEntries(Object.entries({...CARDINAL, ...INTERCARDINAL})
    .flatMap(([word, heading]) => [[word, heading], [`${word}ern`, heading]]));
const POINTS = ["north", "north-northeast", "northeast", "east-northeast", "east", "east-southeast", "southeast",
    "south-southeast", "south", "south-southwest", "southwest", "west-southwest", "west", "west-northwest",
    "northwest", "north-northwest"];
const ABBREVIATIONS = ["n", "nne", "ne", "ene", "e", "ese", "se", "sse", "s", "ssw", "sw", "wsw", "w", "wnw", "nw", "nnw"];

// Not "view": "field of view 20" is a menu setting.
const VERB = /^(?:look(?:s|ing|ed)?|fac(?:e|es|ing|ed)|point(?:s|ing|ed)?|aim(?:s|ing|ed)?|turn(?:s|ing|ed)?)$/;
// "at" is left out: "look at the north star" points at a star.
const AFTER_VERB = /^(?:to|towards?|into|in)$/;
const NOUN = /^(?:heading|bearing|azimuth|az)$/;
// Before "the": "to the north", "in the north", "over the eastern horizon".
const PREPOSITION = /^(?:to|towards?|into|in|on|over|across|along)$/;
const SKY = /^(?:sky|skies|horizon)$/;
const DEGREE_UNIT = /^(?:°|º|˚|degs?|degrees?)$/;
const NUMBER = /^\d{1,3}(?:\.\d+)?$/;
// Words that join a direction to the rest: "looking north from Bingley at 9pm".
const CONNECTOR = /^(?:from|at|on|in|near|over|and)$/i;

/** The 16-point name of a heading, or degrees when it is between points: 22.5 is
 * "north-northeast", 270 is "west", 250 is "250°". */
export function directionLabel(heading) {
    const index = heading / 22.5;
    return Number.isInteger(index) ? POINTS[index % 16] : `${+heading.toFixed(2)}°`;
}

// Optimal string alignment distance, which counts a swap of two letters ("norht")
// as one edit, like a missing or a wrong letter.
function editDistance(a, b) {
    const d = Array.from({length: a.length + 1}, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
    }
    return d[a.length][b.length];
}

// The compass word that a word spells, allowing one typing error when `fuzzy`.
// A four-letter word ("east", "west") allows only a swap ("esat"), because one
// other change makes too many English words ("best", "vest", "fast").
function compassWord(word, fuzzy) {
    if (word in WORDS) return word;
    if (!fuzzy || word.length < 4) return null;
    const near = Object.keys(WORDS).filter(target => target.length >= 5
        ? editDistance(word, target) === 1
        : word.length === 4 && [...word].sort().join("") === [...target].sort().join("") && editDistance(word, target) === 1);
    return near.length === 1 ? near[0] : null;
}

// The heading of one or two compass words: "north", "north east", "north-east",
// "north-northeast", "east-northeast", "north-eastern". null if they do not form one.
function compassHeading(words, fuzzy) {
    const spelled = words.map(word => compassWord(word, fuzzy));
    if (spelled.includes(null)) return null;
    const adjective = spelled[spelled.length - 1].endsWith("ern");
    const [first, second] = spelled.map(word => word.replace(/ern$/, ""));
    if (words.length === 1) return {heading: WORDS[first], adjective};
    // Only the last word can be an adjective: "northern east" is not a direction.
    if (spelled[0].endsWith("ern")) return null;
    if ((first === "north" || first === "south") && (second === "east" || second === "west")) {
        return {heading: INTERCARDINAL[first + second], adjective};
    }
    // A cardinal point and the intercardinal point next to it: halfway between.
    if (first in CARDINAL && second in INTERCARDINAL && second.includes(first)) {
        let a = CARDINAL[first], b = INTERCARDINAL[second];
        if (Math.abs(a - b) > 180) a += 360;
        return {heading: ((a + b) / 2) % 360, adjective};
    }
    return null;
}

function tokenize(text) {
    return [...text.matchAll(/,|[^\s,]+/g)].map(m => ({
        start: m.index, end: m.index + m[0].length, raw: m[0],
        // "north." "east;" end a sentence or a part, like a comma.
        stop: /[.!?;:]$/.test(m[0]) && !/^\d+(?:\.\d+)*\.$/.test(m[0]),
        // "north." "(north)" "North!": punctuation is not part of the word.
        word: m[0].toLowerCase().replace(/^[("'“‘]+|[)"'”’.!?;:]+$/g, ""),
    }));
}

function headingFromNumber(text) {
    const value = Number(text);
    return NUMBER.test(text) && value <= 360 ? value % 360 : null;
}

// Match a direction phrase that starts at token i. Returns {end, heading, strong}
// (end is the index after its last token), or null.
function matchAt(tokens, i, {wholeText}) {
    let k = i;
    let cue = false;    // a verb, a heading word, or a preposition and "the"
    let numeric = false;
    const word = n => tokens[n]?.word;
    let verb = false;   // "looking", "facing", "heading": a place may follow directly
    let turn = false;   // "turn 90 degrees" is a turn BY 90, which this cannot do
    if (VERB.test(word(k) ?? "")) {
        // A bare number only after "facing": "facing 270", not "look 2".
        cue = true; verb = true; numeric = /^fac/.test(word(k)); turn = /^turn/.test(word(k)); k++;
        // "point the camera north", "turn camera to the west".
        if (word(k) === "the" && word(k + 1) === "camera") k += 2;
        else if (word(k) === "camera") k++;
        if (AFTER_VERB.test(word(k) ?? "")) k++;
        if (word(k) === "the") k++;
    } else if (NOUN.test(word(k) ?? "")) {
        cue = true; numeric = true; verb = true; k++;
        if (word(k) === "of") k++;
    } else if (PREPOSITION.test(word(k) ?? "") && word(k + 1) === "the") {
        cue = true; k += 2;
    } else if (word(k) === "the" && SKY.test(word(k + 2) ?? "")) {
        k++;    // "the northern sky"
    }
    if (word(k) === "due") { cue = true; k++; }
    if (k >= tokens.length || word(k) === ",") return null;

    // Degrees: "270°", "270 °", "270deg", "270 degrees". After a cue, a bare
    // number: "heading 270", "facing 270".
    if (turn && /^\d/.test(word(k))) return null;
    const glued = /^(\d{1,3}(?:\.\d+)?)(°|º|˚|degs?|degrees?)$/.exec(word(k));
    if (glued) {
        const heading = headingFromNumber(glued[1]);
        return heading === null ? null : {end: k + 1, heading, strong: true, degrees: true};
    }
    if (NUMBER.test(word(k)) && DEGREE_UNIT.test(word(k + 1) ?? "")) {
        const heading = headingFromNumber(word(k));
        return heading === null ? null : {end: k + 2, heading, strong: true, degrees: true};
    }
    if (numeric && NUMBER.test(word(k))) {
        const heading = headingFromNumber(word(k));
        return heading === null ? null : {end: k + 1, heading, strong: true, verb};
    }
    // "N", "NE", "NNW" need a cue, or must be the whole text: "Omaha, NE" is Nebraska.
    if (ABBREVIATIONS.includes(word(k)) && (cue || wholeText)) {
        let end = k + 1;
        const sky = SKY.test(word(end) ?? "");
        if (sky) end++;
        return {end, heading: CARDINAL_FROM_ABBREVIATION[word(k)], strong: cue || sky, verb, sky};
    }

    // Compass words: one or two, joined by a space or a hyphen. The longest wins.
    for (const count of [2, 1]) {
        const parts = [];
        let end = k;
        while (parts.length < count && end < tokens.length && word(end) !== ",") {
            parts.push(...word(end).split("-"));
            end++;
            if (parts.length >= count || tokens[end - 1].stop) break;
        }
        if (parts.length !== count) continue;
        const sky = SKY.test(word(end) ?? "");
        // One error is allowed only when the context says this is a direction.
        const compass = compassHeading(parts, cue || sky);
        if (!compass) continue;
        if (compass.adjective && !sky) continue;
        return {end: sky ? end + 1 : end, heading: compass.heading, strong: cue || sky, verb, sky};
    }
    return null;
}
const CARDINAL_FROM_ABBREVIATION = Object.fromEntries(ABBREVIATIONS.map((a, i) => [a, i * 22.5]));

// Does a date or time start at token j? "north 9pm", "looking north June 10
// Bingley", "due east Tuesday, June 10".
function timeStartsAt(text, tokens, j) {
    for (let m = j; m < tokens.length && m < j + 8; m++) {
        if (parseDateTimeString(text.slice(tokens[j].start, tokens[m].end))) return true;
    }
    return false;
}

// Does a date or time end at token j? "9 PM", "9pm EST", "June 10".
function timeEndsAt(text, tokens, j) {
    for (let m = j; m >= 0 && m > j - 8; m--) {
        if (parseDateTimeString(text.slice(tokens[m].start, tokens[j].end))) return true;
    }
    return false;
}

const capitalized = token => /^\p{Lu}/u.test(token.raw.replace(/^[("'“‘]+/, ""));

// "Key West", "Bingley North", "KEY WEST": a capitalized compass word right after
// a capitalized word is the end of a name. "Bingley north", "Bingley, North" and
// "9 PM West" are directions.
function endOfName(text, tokens, i) {
    const before = tokens[i - 1];
    return i > 0 && before.word !== "," && !before.stop && capitalized(before) && capitalized(tokens[i])
        && !timeEndsAt(text, tokens, i - 1);
}

// What may follow a direction: the end, a comma, a connector, or a date/time.
// Anything else makes the word part of a name: "North Carolina", "West Virginia",
// "South Bend", "in the North Sea", "on the east coast". After a verb a place may
// follow directly ("looking north Bingley"), but not a word that makes a name of
// the direction ("look to the north star", "facing the south pole") or makes it
// a position ("looking north of Bingley").
const NAME_AFTER_VERB = /^(?:stars?|poles?|polar|of)$/;
function boundaryAfter(text, tokens, j, verb) {
    if (j >= tokens.length || tokens[j].word === "," || CONNECTOR.test(tokens[j].word)) return true;
    if (verb) return !NAME_AFTER_VERB.test(tokens[j].word);
    return timeStartsAt(text, tokens, j);
}

function findDirections(text, {chat}) {
    const tokens = tokenize(text);
    const words = tokens.filter(t => t.word !== ",").length;
    const found = [];
    for (let i = 0; i < tokens.length; i++) {
        const match = matchAt(tokens, i, {wholeText: !chat && words === 1});
        if (!match) continue;
        // Chat keeps a bare "north" for conversation; it needs "look north".
        if (!match.strong && chat) continue;
        if (!match.strong && endOfName(text, tokens, i)) continue;
        // "270°" and "in the northern sky" are complete; a place may follow.
        if (!match.degrees && !match.sky && !tokens[match.end - 1].stop
            && !boundaryAfter(text, tokens, match.end, match.verb)) continue;
        // "North, SC" and "West, Texas" are towns.
        if (!match.strong && tokens[match.end]?.word === "," && startsWithUSState(text.slice(tokens[match.end].end))) continue;
        found.push({...match, start: i, from: tokens[i].start, to: tokens[match.end - 1].end});
        i = match.end - 1;
    }
    return found;
}

const trimPart = part => part.replace(/^[\s,]+|[\s,.!?;:]+$/g, "");
// Remove the connector words next to the direction that was taken out: "Bingley
// at 9pm and | looking north | from Bingley". Only on that side: "Over Wallop" and
// "In Salah" are places.
const JOIN = /^(?:from|at|on|in|and)$/i;
function stripJoin(part, side) {
    let text = trimPart(part);
    const edge = side === "start" ? /^(\S+)(?:\s+|$)/ : /(?:^|\s+)(\S+)$/;
    for (let m; (m = edge.exec(text)) && (JOIN.test(m[1]) || /^the$/i.test(m[1]));) {
        text = trimPart(side === "start" ? text.slice(m[0].length) : text.slice(0, m.index));
    }
    return text;
}

/**
 * Take one direction out of Go To text.
 * @returns {null | {conflict: true} | {heading: number, direction: string, strong: boolean, first: boolean, rest: string}}
 *   null when there is no direction; {conflict} when there are two; otherwise the
 *   heading in degrees clockwise from true north, its name, whether a cue word or
 *   a unit made it certain, whether it starts the text, and the rest of the text to
 *   read as a time and a place.
 */
export function extractDirection(text, {chat = false} = {}) {
    if (typeof text !== "string") return null;
    const found = findDirections(text, {chat});
    if (found.length === 0) return null;
    if (found.length > 1) return {conflict: true};
    const [match] = found;
    const before = stripJoin(text.slice(0, match.from), "end");
    const after = stripJoin(text.slice(match.to), "start");
    return {
        heading: match.heading,
        direction: directionLabel(match.heading),
        strong: match.strong,
        first: before === "",
        rest: [before, after].filter(Boolean).join(", "),
    };
}
