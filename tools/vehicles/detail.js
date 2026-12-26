// A subdivision control, independent of overall size and the IR sampling policy.
// Preserve the default topology exactly and keep cardinal vertices on round parts.
export function segments(p, base, multiple = 4) {
    const level = p.meshQuality ?? 3;
    return level === 3 ? base : Math.max(multiple, Math.round(base * (.25 + level * .25) / multiple) * multiple);
}

export function hasMeshQuality(p) {
    return p.vehicleType !== "ground" || ["tree", "pylon", "radioTower", "pole", "cooling", "chimney", "boulder",
        "archedHangar", "chainLink", "railing", "person", "dog", "cat", "cow", "horse", "coyote", "deer", "bear", "raccoon", "cougar"].includes(p.groundKind);
}
