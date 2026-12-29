export const finiteVector = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

// Ignore known extrapolation, even when the view is configured to draw it.
export function dataSpan(node) {
    for (let depth = 0; node && depth < 8; depth++) {
        if (node.getDataFrameSpan) return node.getDataFrameSpan();
        node = node.inputs?.[node.choice] ?? node.in?.source ?? node.in?.track;
    }
}

export function positionAt(node, frame) {
    if (node.frames > 1 && frame >= node.frames) return null;
    const sample = node.getValue(frame);
    const span = dataSpan(node);
    if (span === null || (span && (frame < span.first || frame > span.last))) return null;
    const position = sample?.position ?? sample;
    // A failed fit can carry a finite fallback for display.
    return !sample?.bad && !sample?.unobserved && !sample?.hidden && finiteVector(position) ? position : null;
}
