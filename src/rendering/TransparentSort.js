// Match Three's transparent sort through back-to-front depth. Coincident
// tracks can have different colors, so blending them in async creation order
// changes the image. Their display IDs survive both reloads and geometry edits.
export function sortTransparent(a, b) {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    if (a.z !== b.z) return b.z - a.z;

    // Give unmarked objects one common key so mixed ties stay transitive.
    // Within that group Three's usual object ID order is unchanged.
    const left = a.object.userData.trackDisplayId ?? "";
    const right = b.object.userData.trackDisplayId ?? "";
    if (left !== right) return left < right ? -1 : 1;
    return a.id - b.id;
}
