// Public keys are [frame, value] pairs. Keep the wire format plain JSON so
// agents can round-trip a whole curve without simulating pointer gestures.
export function sampleTrack(track, frame) {
    const {keys, interpolation} = track;
    if (!keys.length) return track.base;
    let lo = 0, hi = keys.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (keys[mid][0] <= frame) lo = mid + 1;
        else hi = mid;
    }
    if (!lo) return keys[0][1];
    const [a, start] = keys[lo - 1];
    if (lo === keys.length || interpolation === "hold" || frame === a) return start;
    const [b, end] = keys[lo];
    let t = (frame - a) / (b - a);
    if (interpolation === "smooth") t = t * t * (3 - 2 * t);
    const mix = (x, y) => x + (y - x) * t;
    if (track.kind === "color") {
        const rgb = hex => hex.slice(1).match(/../g).map(x => parseInt(x, 16));
        const right = rgb(end);
        return "#" + rgb(start).map((x, i) => Math.round(mix(x, right[i])).toString(16).padStart(2, "0")).join("");
    }
    return mix(start, end);
}

export function checkValue(target, value) {
    const {kind, min, max, options} = target;
    if (kind === "option" ? options.includes(value) :
        kind === "color" ? typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) :
        kind === "number" ? Number.isFinite(value) && !(value < min || value > max) :
        kind === "boolean" ? typeof value === "boolean" :
        kind === "string" && typeof value === "string" && value.length <= 4096) return value;
    throw new Error("Invalid " + kind + " value for " + target.path);
}

export function makeTrack(target, spec, frames) {
    const {menu, path, node, property, kind} = target;
    const continuous = kind === "number" || kind === "color";
    const interpolation = spec.interpolation ?? (continuous ? "linear" : "hold");
    if (!(continuous ? ["linear", "smooth", "hold"] : ["hold"]).includes(interpolation))
        throw new Error("Invalid interpolation for " + path);
    if (!Array.isArray(spec.keys) || !spec.keys.length || spec.keys.length > frames)
        throw new Error("Expected one or more [frame, value] pairs");
    const seen = new Set();
    const keys = spec.keys.map(key => {
        if (!Array.isArray(key) || key.length !== 2 || !Number.isSafeInteger(key[0]) ||
            key[0] < 0 || key[0] >= frames || seen.has(key[0])) throw new Error("Invalid or duplicate key frame");
        seen.add(key[0]);
        return [key[0], checkValue(target, key[1])];
    }).sort((a, b) => a[0] - b[0]);
    return {menu, path, node, property, kind, interpolation, keys, muted: spec.muted === true,
        base: checkValue(target, spec.base ?? target.value)};
}

export function insertKey(keys, frame, value) {
    return [...keys.filter(k => k[0] !== frame), [frame, value]].sort((a, b) => a[0] - b[0]);
}
