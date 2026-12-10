// Frames whose line of sight (LOS) is not an observation.
//
// CNodeAutoTrackLOS (LOS Source "Camera + Point Track") gives a placeholder LOS,
// flagged `unobserved`, on every frame of the point track with no point: a hidden
// section (Point Track > Hidden From Here), a gap between points, and the frames
// past either end of the track. A traverse method that puts a point on such a
// frame puts it on a guessed ray. bridgeUnobservedFrames replaces those points with a
// straight line between the nearest observed frames on each side.

import {hiddenRunAt} from "./PointTrackHidden";

// The hidden sections of the LOS that `losNode` gives now, as sorted
// [{start, end}] (both ends inclusive), or [] when it can have none. Follows
// switch nodes (CNodeSwitch: `choice` names the input in use) to the node that
// makes the LOS. Cheap: it reads no LOS values.
export function unobservedSpans(losNode) {
    let node = losNode;
    for (let depth = 0; node && depth < 8; depth++) {
        if (typeof node.unobservedSpans === "function") return node.unobservedSpans() ?? [];
        const next = node.choice !== undefined ? node.inputs?.[node.choice] : null;
        if (!next || next === node) break;
        node = next;
    }
    return [];
}

// Replace the positions of `array` ([{position: Vector3, ...}], one entry per
// frame) on the unobserved frames of `losNode`. Between two observed frames the
// position moves in a straight line at constant speed; before the first or after
// the last observed frame it holds. Each changed frame gets a new Vector3 and a
// new entry object, because some traverses share one vector between entries.
// With no unobserved frames the array is returned unchanged.
export function bridgeUnobservedFrames(array, losNode) {
    const spans = unobservedSpans(losNode);
    if (!spans.length || !array?.length) return array;
    const n = array.length;
    for (let f = 0; f < n; f++) {
        const run = hiddenRunAt(spans, f);
        if (!run) continue;
        const end = Math.min(run.end, n - 1);
        const before = run.start - 1 >= 0 ? array[run.start - 1]?.position : null;
        const after = end + 1 < n ? array[end + 1]?.position : null;
        if (before || after) {
            for (let g = Math.max(0, run.start); g <= end; g++) {
                if (!array[g]?.position) continue;
                const position = before && after
                    ? before.clone().lerp(after, (g - run.start + 1) / (end - run.start + 2))
                    : (before ?? after).clone();
                array[g] = {...array[g], position};
            }
        }
        f = end;
    }
    return array;
}
