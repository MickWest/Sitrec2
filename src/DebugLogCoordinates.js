// The buffer contains console text, including serialized objects, URLs and error stacks.
// Scrub each complete entry so a label and a value logged as separate arguments still match.
const hidden = "[coordinates removed]";
const number = String.raw`[+\-−]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?`;
const axis = String.raw`(?:lat(?:itude)?|lon(?:g(?:itude)?)?|lng)`;
const prefix = String.raw`(?:(?:gps|sensor|target|camera|origin|center|start|end|min|max|home|site|frameCenter|targetLocation|observer|user|object|ref|device|map)_?)?`;
const field = String.raw`(?:\b|_)(?:${prefix}${axis}|[a-z0-9]{1,48}(?:latitude|longitude))(?:_?deg(?:rees)?|\d+)?\b`;
const quote = String.raw`(?:\\*["'])?`;
const label = new RegExp(String.raw`(${field}${quote}\s*(?:\((?:deg(?:rees)?|°)\)\s*)?(?:(?::|=|>|is\b)\s*)?${quote})${number}`, "gi");
const pair = new RegExp(String.raw`(?<![\w.])(${number})[°º]?(\s*[,;/]\s*\+?|\s+)(${number})[°º]?(?!\w|\.\d)`, "g");

// Named coordinate arrays include GeoJSON rings and API sites/landmarks. They can be
// nested and use either axis order. Leave ordinary arrays such as pixel indices alone.
const arrays = /(\b(?:coordinates?|coords|lla|latlong?|latlng|lonlat|sites|landmarks|waypoints|gps(?:latitude|longitude)?|lat(?:itude)?s?|lon(?:gitude)?s?|lngs?)\b["']?\s*[:=]\s*)\[[\d\s.,eE+\-−"'\[\]]+\]/gi;
// A serialized Three.js LLA vector stores latitude in x and longitude in y.
const vector = /\b(?:camera|target|origin)?lla\b["']?\s*[:=]\s*\{[^{}]*\}/gi;
const xy = new RegExp(String.raw`(\b[xy]\b["']?\s*:\s*["']?)${number}`, "gi");
const dms = /[+\-−]?\d{1,3}\s*[°º]\s*\d{1,2}(?:\.\d+)?\s*['′’ʹ](?:\s*\d{1,2}(?:\.\d+)?\s*(?:\\?"|″|ʺ|''))?(?:\s*[NSEW]\b)?/gi;
const directedPair = new RegExp(String.raw`(?<![\w.])${number}[°º]?\s*[ns][\s,;]*${number}[°º]?\s*[ew]\b|\b[ns]\s*${number}[°º]?[\s,;]*[ew]\s*${number}[°º]?(?!\w|\.\d)`, "gi");
// A standalone prefix followed by an integer may be an aircraft registration or asset name.
const hemisphere = new RegExp(String.raw`(?:\b[NSEW]\s*[+\-−]?(?:\d*\.\d+[°º]?|\d+[°º])(?!\w|\.\d)|(?<![\w.])${number}[°º]?\s*[NSEW]\b)`, "g");
const mapPath = new RegExp(String.raw`(#map=\d+(?:\.\d+)?/)${number}/${number}|(![34]d)${number}`, "gi");

function redactPair(match, first, separator, second, offset, text) {
    // Integer pairs often describe counts or pixel sizes. Recognize them by the
    // surrounding words from the camera, terrain, object and time zone diagnostics.
    const before = text.slice(Math.max(0, offset - 90), offset);
    const named = /(?:\b(?:at|origin|position|location|coordinates?|(?:goto)?lla|gps|center|lat[ /,]*l(?:ong?|ng)|lon[ /,]*lat|camera|target)(?: set)?(?: to(?: ground)?)?|powerSupport:[^:\n]+:|[?&](?:ll|sll|q|query)=|@)["':=\s()\[]*$/i.test(before);
    if (!named) {
        if (/^\s*(?:ms|seconds?|fps|px|frames?)\b/i.test(text.slice(offset + match.length))) return match;
        if (!/[.°ºeE]/.test(match)) return match;
        if (!separator.trim() && !(first.includes(".") && second.includes("."))) return match;
        const a = Math.abs(Number(first.replace("−", "-")));
        const b = Math.abs(Number(second.replace("−", "-")));
        if (Math.max(a, b) > 180 || Math.min(a, b) > 90) return match;
    }
    return hidden;
}

function stripPlain(text) {
    return text.replace(arrays, "$1" + hidden)
        .replace(vector, value => value.replace(xy, "$1" + hidden))
        .replace(dms, hidden)
        .replace(directedPair, hidden)
        .replace(hemisphere, hidden)
        .replace(mapPath, "$1$2" + hidden)
        .replace(pair, redactPair)
        .replace(label, "$1" + hidden);
}

// handleAPICall logs a JSON object. Use the command to identify fields
// that can hold a position even when the field name gives no indication.
const apiPrefix = "Handling API call: ";

function stripApiCoordinates(text) {
    const index = text.indexOf(apiPrefix);
    if (index < 0) return text;
    const offset = index + apiPrefix.length;
    let call;
    try {
        call = JSON.parse(text.slice(offset));
    } catch {
        // Other messages may quote the prefix. Still run the text filter below.
        return text;
    }
    const args = call?.args;
    if (!args || typeof args !== "object") return text;

    if (call.fn === "createSynthOverlay" || call.fn === "updateSynthElement") {
        const bounds = call.fn === "createSynthOverlay" ? args : args.patch;
        for (const key of ["north", "south", "east", "west"]) {
            if (bounds?.[key] != null) bounds[key] = hidden;
        }
    } else if (call.fn === "createWalker" && args.waypoints != null) {
        // A waypoint can have a missing altitude or a whole-degree position.
        args.waypoints = hidden;
    } else if (call.fn === "setMenuValue" && args.value != null && typeof args.value !== "boolean") {
        // A translated label, property alias or partial name can select a
        // coordinate (including an overlay edge). The original controller
        // may no longer exist at export time. Keep the path for diagnosis.
        args.value = "[control value removed]";
    } else if (call.fn === "setParameterTrack" && args.keys != null) {
        args.keys = "[control keyframes removed]";
    }
    return text.slice(0, offset) + JSON.stringify(call);
}

export function stripLogCoordinates(text) {
    text = stripApiCoordinates(text);
    // Map links and nested query strings may encode the keys, digits and punctuation.
    // Leave unrelated escapes (including spaces in file names) as they were.
    if (text.includes("%")) {
        text = text.replace(/\S+/g, token => {
            if (!token.includes("%")) return token;
            let decoded = token;
            for (let i = 0; i < 2 && decoded.includes("%"); i++) {
                decoded = decoded.replace(/(?:%[\da-f]{2})+/gi, bytes => {
                    try { return decodeURIComponent(bytes); } catch { return bytes; }
                });
            }
            const filtered = stripPlain(decoded);
            // Don't turn escaped line breaks in an untrusted URL into new log lines.
            return filtered === decoded ? token : filtered.replace(/[\x00-\x1f\x7f]/g, encodeURIComponent);
        });
    }
    return stripPlain(text);
}
