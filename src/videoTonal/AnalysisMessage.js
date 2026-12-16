export function wrapText(ctx, text, limit) {
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
        if (line && ctx.measureText(line + ' ' + word).width > limit) {
            lines.push(line);
            line = word;
        } else line += (line ? ' ' : '') + word;
    }
    if (line) lines.push(line);
    return lines;
}

// Use the space below the graph title instead of squeezing an error into
// the subtitle. Both graphs can be resized down to a small floating window.
export function drawAnalysisError(ctx, messages, width, height) {
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    const lines = messages.flatMap(message => wrapText(ctx, message, width - 24));
    const count = Math.min(lines.length, Math.floor((height - 32) / 16));
    if (count < lines.length) lines[count - 1] += '…';
    const top = 24 + (height - 24 - count * 16) / 2;
    for (let i = 0; i < count; i++) ctx.fillText(lines[i], width / 2, top + 12 + i * 16, width - 24);
}
