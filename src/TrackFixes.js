// Callers collect valid fixes (or their indices) in file order. Sort only
// the local list, keeping the last valid row at each time. The stable sort
// preserves the file order of ties even when other records arrive late.
export function orderTrackFixes(fixes, timeOf) {
    if (fixes.some((fix, i) => i && timeOf(fix) < timeOf(fixes[i - 1]))) {
        fixes.sort((a, b) => timeOf(a) - timeOf(b));
    }
    let count = 0;
    for (const fix of fixes) {
        if (count && timeOf(fix) === timeOf(fixes[count - 1])) count--;
        fixes[count++] = fix;
    }
    fixes.length = count;
    return fixes;
}
