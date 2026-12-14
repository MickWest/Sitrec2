// The only place where elapsed scene time becomes display time. Keep a
// nonzero, reversible strip for each replay gap, even when it holds keys.
export function timeAxis(lastFrame, gaps = [], width = 1000) {
    const last = Math.max(1, lastFrame);
    const strips = gaps.map(({start, end}) => ({
        start: Math.max(0, start), end: Math.min(last, end)
    })).filter(g => g.end > g.start);
    const recorded = last - strips.reduce((sum, g) => sum + g.end - g.start, 0);
    if (recorded <= 0) strips.length = 0;
    // A label fits at 76 px. Never expand a short gap to meet that size.
    const fraction = Math.min(76 / Math.max(1, width), .24 / Math.max(1, strips.length));
    const limit = Math.max(1, recorded * fraction / (1 - fraction * strips.length));
    let removed = 0;
    const folds = [];
    for (const {start, end} of strips) {
        if (end - start <= limit) continue;
        const left = start - removed;
        const right = left + limit;
        folds.push({start, end, left, right, ratio: limit / (end - start)});
        removed = end - right;
    }
    const length = last - removed;
    function display(frame) {
        let offset = 0;
        for (const g of folds) {
            if (frame <= g.start) break;
            if (frame < g.end) return g.left + (frame - g.start) * g.ratio;
            offset = g.end - g.right;
        }
        return frame - offset;
    }
    function frame(distance) {
        let offset = 0;
        for (const g of folds) {
            if (distance <= g.left) break;
            if (distance < g.right) return g.start + (distance - g.left) / g.ratio;
            offset = g.end - g.right;
        }
        return distance + offset;
    }
    return {display, frame, length, last, folds};
}

export function elapsedTime(seconds, digits = 3) {
    const scale = 10 ** digits;
    const ticks = Math.round(Math.abs(seconds) * scale);
    const minutes = Math.floor(ticks / (60 * scale));
    const rest = (ticks % (60 * scale) / scale).toFixed(digits);
    return (seconds < 0 ? "−" : "") + minutes + ":" + rest.padStart(digits ? digits + 3 : 2, "0");
}
