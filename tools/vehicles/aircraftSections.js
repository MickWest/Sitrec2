import {MathUtils} from "three";

export function sectionAt(table, t) {
    t = MathUtils.clamp(t, 0, 1);
    const i = Math.max(1, table.findIndex(row => row[0] >= t));
    const a = table[i - 1], b = table[i], f = (t - a[0]) / (b[0] - a[0]);
    const value = column => MathUtils.lerp(a[column], b[column], f);
    return {width: value(1), height: value(2), center: value(3)};
}

// Stations from the 737 three-views and bundled MAX mesh. The belly
// starts rising ahead of the tailplane while the crown stays almost level.
const narrowTail = [
    [0,1,1,0],[.17,1,.964,.036],[.30,.965,.886,.103],[.47,.814,.746,.233],
    [.65,.58,.576,.354],[.84,.352,.365,.493],[.94,.236,.224,.572],
];

// Both the exterior and the seating plan use the same tapered section.
// The station t runs from the start of the tail cone to the tip.
export function airlinerTail(p) {
    if (p.noseProfile === "boeing737") {
        const end = Math.max(.002, p.tailRadius / 100);
        const stations = [...narrowTail, [1, end, end, .65]];
        return t => sectionAt(stations, t);
    }
    return t => {
        const factor = Math.max(.002, MathUtils.lerp(p.tailRadius / 100, 1, Math.pow(Math.cos(t * Math.PI / 2), 1.15)));
        return {width: factor, height: factor, center: .24 * (1 - factor)};
    };
}
