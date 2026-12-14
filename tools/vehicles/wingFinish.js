import {BufferGeometry, Float32BufferAttribute} from "three";

// A single continuous skin carries the panel finish, including the narrow
// joints between spoilers, flaps and ailerons. No overlay polygons to fight
// with the wing, no extra IR emitters and no texture files in GLB exports.
// The normalized tones multiply the user's separate upper / lower paints.
export function wingFinish(point, reverse, light, quality = 3, walkway = null, extraStations = []) {
    const transport = !light;
    const span = new Set([0, .34, .5, 1, ...extraStations]);
    const chord = new Set();
    const spanDivisions = quality * 3 + 3;
    for (let i = 0; i <= spanDivisions; i++) span.add(i / spanDivisions);
    // Retain the underlying curved section and insert joint edges into it.
    for (let j = 0; j <= 20; j++) chord.add((1 - Math.cos(j * Math.PI / 20)) / 2);
    const joints = transport ? [.19, .34, .44, .54, .64, .74, .90] : [.49, .93];
    const lines = transport ? [.12, .54, .718, .86] : [.735];
    const detailed = quality > 1;
    function seam(grid, at, halfWidth) {
        grid.add(at - halfWidth);
        grid.add(at);
        grid.add(at + halfWidth);
    }
    for (const s of joints) seam(span, s, .00155);
    for (const c of lines) seam(chord, c, .004);
    // The PA-28 has a dark non-slip walkway on the right upper wing.
    // Give the edge a small feather inside the paint layer.
    if (walkway) {
        for (const edge of walkway) seam(span,edge,.0012);
        seam(chord,.31,.003);
        chord.add(.997); // Leave the shared trailing edge clear of the upper paint.
    }
    if (transport && detailed) {
        seam(chord, .18, .004);
        seam(chord, .53, .004);
        for (let i = 2; i < 22; i++) seam(span, i / 24, .0015);
    }
    function tone(s, c, upper) {
        if (!transport) {
            if (walkway && upper && s > walkway[0] && s < walkway[1] && c > .31 && c < 1)
                return c === .735 ? .019 : .085;
            if (c === .735 && s > .13 && s < .96 || c >= .735 && joints.includes(s)) return .39;
            return c > .735 ? .93 : 1;
        }
        if (s > .975) return .87;
        // Segmented forward slats and an exposed metallic leading edge.
        const joint = joints.includes(s);
        if (c === .12 && s > .16) return .46;
        if (c < .12) return joint ? .57 : c < .04 ? .77 : 1.06;
        if (c === .718 || c === .54 && upper) return .26;
        if (c >= .54) {
            if (joint && (c < .718 || [.34,.74,.90].includes(s))) return .31;
            if (c === .86 && s < .74) return .59;
            return c > .718 ? 1.03 : .94;
        }
        if (!upper) return 1;
        if (detailed && (c === .18 || c === .53)) {
            // Short dark fastener marks near the two spar lines.
            if (Math.abs(s * 24 - Math.round(s * 24)) < .01) return .23;
            return .76;
        }
        if (joint) return .70;
        return c > .18 && c < .53 ? .84 : .97;
    }
    // Reject near-coincident samples before casting to float32. Prefer
    // the exact joint locations over incidental tessellation samples.
    const unique = values => [...new Set([...values].map(v => +v.toFixed(8)))].sort((a,b) => a-b);
    const stations = unique(span);
    const fractions = unique(chord);
    const positions = [], colors = [], indices = [];
    const rowSize = fractions.length * 2 - 1;
    for (let i = 0; i < stations.length; i++) {
        const s = stations[i];
        for (let j = 0; j < rowSize; j++) {
            const upper = j < fractions.length;
            const c = fractions[upper ? j : rowSize - j - 1];
            const t = Math.acos(1 - 2 * c) / (Math.PI * 2);
            positions.push(...point(s, upper ? t : 1 - t));
            const brightness = tone(s,c,upper);
            colors.push(brightness, brightness, brightness);
            if (!i || !j) continue;
            const a = (i - 1) * rowSize + j - 1, b = a + rowSize;
            if (reverse) indices.push(a, a+1, b, a+1, b+1, b);
            else indices.push(a, b, a+1, a+1, b, b+1);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions,3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return {geometry, columns:rowSize - 1, stations, fractions};
}
