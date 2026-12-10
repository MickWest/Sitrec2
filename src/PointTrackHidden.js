// Hidden sections of a point track: runs of frames where the person says the
// object cannot be seen, because it is off screen, or the camera is changing
// modes. A hidden frame has no position, so the track is not interpolated
// into it or across it, the tracker does not measure it, and the line of
// sight on it is not an observation (CNodeAutoTrackLOS marks it unobserved,
// and the traverse methods and fits leave it out).
//
// A section is {start, end}, both frames inclusive. A list of sections is
// sorted by start and has no overlaps. Two sections can touch: each one is
// still its own section, so Visible From Here inside the first one does not
// remove the second one.

// A clean copy of a saved or edited list: integer frames, start <= end,
// sorted, with overlapping sections joined. Accepts [{start, end}] or
// [[start, end]].
export function normalizeHiddenSpans(raw) {
    if (!Array.isArray(raw)) return [];
    const spans = [];
    for (const item of raw) {
        const start = Math.round(Array.isArray(item) ? item[0] : item?.start);
        const end = Math.round(Array.isArray(item) ? item[1] : item?.end);
        if (Number.isFinite(start) && Number.isFinite(end) && end >= start) spans.push({start, end});
    }
    spans.sort((one, other) => one.start - other.start || one.end - other.end);
    const joined = [];
    for (const span of spans) {
        const last = joined.at(-1);
        if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
        else joined.push({...span});
    }
    return joined;
}

export function serializeHiddenSpans(spans) {
    return (spans ?? []).map(({start, end}) => [start, end]);
}

// The index of the last section that starts at or before the frame, or -1.
function lastStartingAtOrBefore(spans, frame) {
    let low = 0, high = spans.length - 1, found = -1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (spans[middle].start <= frame) { found = middle; low = middle + 1; } else high = middle - 1;
    }
    return found;
}

// The section that holds the frame, or null.
export function hiddenSpanAt(spans, frame) {
    if (!spans?.length) return null;
    const f = Math.floor(frame);
    const index = lastStartingAtOrBefore(spans, f);
    return index >= 0 && spans[index].end >= f ? spans[index] : null;
}

export function isHiddenFrame(spans, frame) {
    return hiddenSpanAt(spans, frame) !== null;
}

// The whole run of hidden frames that holds the frame, across sections that
// touch, as {start, end}; null when the frame is not hidden.
export function hiddenRunAt(spans, frame) {
    const span = hiddenSpanAt(spans, frame);
    if (!span) return null;
    let index = spans.indexOf(span), start = span.start, end = span.end;
    for (let i = index - 1; i >= 0 && spans[i].end === start - 1; i--) start = spans[i].start;
    for (let i = index + 1; i < spans.length && spans[i].start === end + 1; i++) end = spans[i].end;
    return {start, end};
}

// True when a hidden frame lies strictly between the two frames. Either end
// can be infinite, for the frames before the first point or after the last.
export function hiddenBetween(spans, before, after) {
    if (!spans?.length || after - before < 2) return false;
    // The first section that ends after `before`; it is the only candidate.
    for (const span of spans) {
        if (span.end <= before) continue;
        return Math.max(span.start, before + 1) < after;
    }
    return false;
}

// The frames from `frame` on are hidden, up to the next section or the last
// frame of the clip. Returns the new list, or null when the frame is already
// hidden.
export function hideFromFrame(spans, frame, lastFrame) {
    const f = Math.floor(frame);
    if (f < 0 || f > lastFrame || isHiddenFrame(spans, f)) return null;
    const next = (spans ?? []).find(span => span.start > f);
    const end = next ? next.start - 1 : lastFrame;
    return normalizeHiddenSpans([...(spans ?? []), {start: f, end}]);
}

// The object is visible again from `frame`: the section that holds the frame
// ends just before it. At the first frame of a section, the whole section
// goes. Returns the new list, or null when the frame is not hidden.
export function showFromFrame(spans, frame) {
    const f = Math.floor(frame);
    const span = hiddenSpanAt(spans, f);
    if (!span) return null;
    const result = [];
    for (const other of spans) {
        if (other !== span) result.push({...other});
        else if (f > span.start) result.push({start: span.start, end: f - 1});
    }
    return result;
}

// The number of hidden frames from first to last, both inclusive.
export function countHiddenFrames(spans, first, last) {
    let count = 0;
    for (const span of spans ?? []) {
        const start = Math.max(first, span.start), end = Math.min(last, span.end);
        if (end >= start) count += end - start + 1;
    }
    return count;
}
