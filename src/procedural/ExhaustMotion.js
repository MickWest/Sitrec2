// Layered exhaust GLBs store each gas shell as a series of rings running down
// local -Z, in metres. Several outlets can be packed into the same mesh.
function readShell(mesh) {
    const position = mesh.geometry.attributes.position;
    if (position?.itemSize !== 3 || !(position.array instanceof Float32Array) || position.isInterleavedBufferAttribute) return;
    const source = position.array, rest = source.slice(), rings = [];
    let outlet = -1, previousZ = -Infinity;
    for (let start = 0; start < rest.length;) {
        const z = rest[start + 2];
        if (z > previousZ) outlet++;
        let end = start;
        while (end < rest.length && rest[end + 2] === z) end += 3;
        if (end - start < 9 || (start && end - start !== rings[0].end)) return;
        rings.push({start, end, z, outlet});
        previousZ = z;
        start = end;
    }
    if (rings.length <= outlet + 1) return;

    // Remove baked-in ripples before advecting new ones. Average corresponding
    // points along each tube without smoothing across its nozzle or tip.
    rings.forEach((ring, index) => {
        const stride = ring.end - ring.start;
        let span = 0, x = 0, y = 0;
        while (span < 3 && rings[index - span - 1]?.outlet === ring.outlet &&
            rings[index + span + 1]?.outlet === ring.outlet) span++;
        for (let i = ring.start; i < ring.end; i += 3) {
            let sx = 0, sy = 0;
            for (let j = i - span * stride; j <= i + span * stride; j += stride) {
                sx += source[j];
                sy += source[j + 1];
            }
            rest[i] = sx / (2 * span + 1);
            rest[i + 1] = sy / (2 * span + 1);
            x += rest[i];
            y += rest[i + 1];
        }
        ring.x = x / (stride / 3);
        ring.y = y / (stride / 3);
    });
    return {position, rest, rings};
}

// Smooth, non-repeating value noise. A given parcel has the same random
// displacement in every shell, even when the shells have different lengths.
function sample(i) {
    const h = Math.imul(i, 0x9e3779b1);
    return Math.imul(h ^ (h >>> 16), 0x85ebca6b) / 2147483648;
}

function noise(u) {
    const i = Math.floor(u), t = u - i;
    const a = sample(i);
    return a + (sample(i + 1) - a) * t * t * (3 - 2 * t);
}

export function createExhaustMotion(model) {
    const shells = [];
    let exitZ = -Infinity;
    model.traverse(mesh => {
        if (!mesh.isMesh || !mesh.userData.thermal?.volume || !/ExhaustLayer\d+$/.test(mesh.name)) return;
        const shell = readShell(mesh);
        if (!shell) return;
        shells.push(shell);
        exitZ = Math.max(exitZ, shell.rings[0].z);
    });
    if (!shells.length) return;

    // Apparent travel of the billows, about 3.5 m per frame at 25 fps.
    // This is a visual pattern speed, independent of the aircraft's ground speed.
    let lastSeconds;
    return seconds => {
        if (seconds === lastSeconds) return;
        lastSeconds = seconds;
        const travel = seconds * 88;
        for (const {position, rest, rings} of shells) {
            const xyz = position.array;
            for (const {start, end, x, y, z, outlet} of rings) {
                const d = exitZ - z;
                if (d === 0) continue;
                const strength = Math.min(1, d / 12);
                const u = d - travel + outlet * 173;
                // Broad eddies carry the centreline. Smaller, slightly slower
                // structures swell and break up the outline as they move aft.
                const dx = strength * .42 * noise(u / 6);
                const dy = strength * (.72 * noise(u / 4.5 + 127) + .30 * noise((u + travel * .12) / 2));
                const scale = strength * (.38 * noise(u / 3.7 + 43) + .16 * noise((u + travel * .08) / 1.6));
                for (let i = start; i < end; i += 3) {
                    xyz[i] = rest[i] + dx + (rest[i] - x) * scale;
                    xyz[i + 1] = rest[i + 1] + dy + (rest[i + 1] - y) * scale;
                }
            }
            position.needsUpdate = true;
        }
    };
}
