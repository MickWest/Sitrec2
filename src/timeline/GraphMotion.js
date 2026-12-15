// A drag never changes the order of keys. Camera editors may use fractional
// times, while menu controls are always keyed on integer frames.
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function keyTime(keys, index, dx, lastFrame) {
    const x = keys[index][0];
    if (!dx) return x;
    const low = index ? Math.round(keys[index - 1][0]) + 1 : 0;
    const high = index + 1 < keys.length ? Math.round(keys[index + 1][0]) - 1 : lastFrame;
    return low > high ? x : clamp(Math.round(x) + dx, low, high);
}

function quantize(value, step) {
    return step > 0 ? +(Math.round(value / step) * step).toPrecision(12) : value;
}

export function graphValue(t, value) {
    const {min = -Infinity, max = Infinity, step} = t.target;
    return clamp(quantize(value, step), min, max);
}

function segmentValues(t, a, b, delta) {
    // A boolean plateau belongs to the key at its left edge. The next key
    // determines the next plateau. Text, options and colors only move in time.
    if (t.data.kind === "boolean") return [typeof delta === "boolean" ? delta : a, b];
    if (t.data.kind !== "number" || !delta) return [a, b];
    const {min = -Infinity, max = Infinity, step} = t.target;
    const dy = clamp(quantize(delta, step), min - Math.min(a, b), max - Math.max(a, b));
    const shift = value => clamp(step > 0 ? +(value + dy).toPrecision(12) : value + dy, min, max);
    return [shift(a), shift(b)];
}

// Move both ends together. If a flat segment is part of a longer hold,
// leave a key at each shared edge so the neighboring hold stays flat.
export function segmentMotion(t, points, frame, lastFrame, publish) {
    const i = points.findIndex(p => p.x === frame);
    const a = points[i], b = points[i+1];
    if (!a || !b) return;
    const left = points[i-1], right = points[i+2];
    const flat = t.data.kind === "number" && a.y === b.y && t.data.interpolation !== "hold";
    const insetA = flat && left?.y === a.y ? 1 : 0;
    const insetB = flat && right?.y === b.y ? 1 : 0;
    const room = b.x - a.x > insetA + insetB;
    const start = room && insetA ? {x:a.x + 1, y:a.y} : a;
    const end = room && insetB ? {x:b.x - 1, y:b.y} : b;
    const x1 = start.x, y1 = start.y, x2 = end.x, y2 = end.y;
    const low = start !== a ? a.x + 1 : left ? left.x + 1 : 0;
    const high = end !== b ? b.x - 1 : right ? right.x - 1 : lastFrame;
    let inserted = false;
    return (dx, dy) => {
        const offset = Math.max(Math.min(0, Math.ceil(low-x1)), Math.min(Math.max(0, Math.floor(high-x2)), dx));
        const values = segmentValues(t, y1, y2, dy);
        if (!inserted) {
            if (!offset && values[0] === y1 && values[1] === y2) return;
            points.splice(i, 2, ...(start === a ? [] : [a]), start, end, ...(end === b ? [] : [b]));
            inserted = true;
        }
        Object.assign(start, {x:x1 + offset, y:values[0]});
        Object.assign(end, {x:x2 + offset, y:values[1]});
        publish();
        return offset;
    };
}
