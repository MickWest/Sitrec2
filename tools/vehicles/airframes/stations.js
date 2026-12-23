// Moves every station of a table with one function. A stretched version of an aircraft is then the
// original table with fuselage plugs: shiftStations(C130J, x => x > 6.5 ? x + 2.54 : x).
// It moves whole parts, so a plug must not cut through a loft or a panel.
export function shiftStations(spec, move) {
    const first = rows => rows.map(([x, ...rest]) => [move(x), ...rest]);
    const at = item => ({...item, at: Array.isArray(item.at) ? [move(item.at[0]), ...item.at.slice(1)] : move(item.at)}); // a ring joint has only a station
    // The front view has no stations: its points are [w, h].
    const outline = item => item.on === "front" ? item : {...item, ...item.points && {points: first(item.points)}, ...item.paths && {paths: item.paths.map(first)}};
    const each = (key, change) => spec[key] && {[key]: spec[key].map(change)};
    const points = item => ({...item, from: [move(item.from[0]), ...item.from.slice(1)], to: [move(item.to[0]), ...item.to.slice(1)]});
    const point = ([x, ...rest]) => [move(x), ...rest];
    return {
        ...spec,
        body: {...spec.body, rings: first(spec.body.rings), frames: spec.body.frames && first(spec.body.frames), splits: spec.body.splits?.map(item => ({...item, at: move(item.at)}))},
        ...each("lofts", item => ({...item, rings: first(item.rings)})),
        ...each("panels", item => ({...item, rows: item.rows.map(([station, front, rear, ...rest]) => [station, move(front), move(rear), ...rest])})),
        ...each("rings", at), ...each("propellers", at), ...each("outlets", at),
        ...each("nozzles", item => ({...item, rings: first(item.rings), inner: first(item.inner)})), ...spec.tipMissile && {tipMissile: {...spec.tipMissile, x: move(spec.tipMissile.x)}},
        ...each("windows", outline), ...each("lines", outline), ...each("probes", points),
        ...each("markings", item => item.on === "front" ? item : at(item)), ...each("stencils", item => item.on === "front" ? item : at(item)),
        gear: spec.gear && {legs: spec.gear.legs.map(leg => ({...leg, top: point(leg.top), knee: point(leg.knee), axle: point(leg.axle),
            braces: leg.braces?.map(brace => brace.map(point)), doors: leg.doors?.map(door => door.map(point))}))},
        lights: Object.fromEntries(Object.entries(spec.lights).map(([key, value]) => [key, point(value)])),
        brand: {...spec.brand, word: point(spec.brand.word), globe: point(spec.brand.globe)},
    };
}
