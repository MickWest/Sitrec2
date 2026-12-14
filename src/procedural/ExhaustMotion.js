import {Box3} from "three";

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

// Approximate the runway by the tangent plane below the aircraft. As the nose
// rotates up, redirect the low part of a long plume parallel to the runway.
// Work in the nozzle frame so banking and model scale are accounted for.
function runway(mesh, ground) {
    const point = mesh.worldToLocal(ground.point.clone());
    const up = mesh.worldToLocal(ground.point.clone().add(ground.up)).sub(point).normalize();
    const transverse = up.x * up.x + up.y * up.y;
    const height = -point.dot(up);
    const slope = transverse < .5 ? 0 : Math.max(0, up.z);
    return {height, slope, x: slope ? up.x / transverse : 0, y: slope ? up.y / transverse : 0};
}

export function createExhaustMotion(model, groundBelow) {
    const shells = [];
    const outlets = new Map();
    let exitZ = -Infinity;
    model.traverse(mesh => {
        if (!mesh.isMesh || !mesh.userData.thermal?.volume || !/ExhaustLayer\d+$/.test(mesh.name)) return;
        const shell = readShell(mesh);
        if (!shell) return;
        const settings = mesh.userData.exhaust;
        if (settings && mesh.userData.thermalOnly) {
            mesh.visible = false;
            // Box3.setFromObject includes hidden meshes. Give the gas no
            // structural extent for length overrides and ground clamping.
            // Thermal rendering still uses the geometry's actual bounds.
            mesh.boundingBox = new Box3();
            if (groundBelow) {
                const engine = mesh.userData.thermalEngineIndex;
                if (!outlets.has(engine)) outlets.set(engine, {mesh});
                shell.outletFrame = outlets.get(engine);
                shell.runwayWake = settings.runway;
            }
        }
        shell.speed = Number.isFinite(settings?.speed) ? settings.speed : 88;
        shell.turbulence = Number.isFinite(settings?.turbulence) ? settings.turbulence : 1;
        shell.phase = settings ? (mesh.userData.thermalEngineIndex ?? 0) * 173 : 0;
        shell.geometry = mesh.geometry;
        shells.push(shell);
        exitZ = Math.max(exitZ, shell.rings[0].z);
    });
    if (!shells.length) return;

    // Apparent travel of the billows, about 3.5 m per frame at 25 fps.
    // This is a visual pattern speed, independent of the aircraft's ground speed.
    let lastSeconds;
    return seconds => {
        let changed = seconds !== lastSeconds;
        if (outlets.size) {
            const ground = groundBelow(model.getWorldPosition(model.position.clone()));
            for (const outlet of outlets.values()) {
                const before = outlet.plane;
                const plane = outlet.plane = runway(outlet.mesh, ground);
                if (before?.height !== plane?.height || before?.slope !== plane?.slope ||
                    before?.x !== plane?.x || before?.y !== plane?.y) changed = true;
            }
        }
        if (!changed) return;
        lastSeconds = seconds;
        for (const {position, rest, rings, geometry, speed, turbulence, phase, outletFrame, runwayWake} of shells) {
            const travel = seconds * speed;
            const xyz = position.array;
            const plane = outletFrame?.plane;
            // Optional takeoff approximation. Fade out the extra length of
            // the ground wake between 15 and 75 m above the runway.
            const t = runwayWake && plane ? Math.max(0, Math.min(1, (plane.height - 15) / 60)) : 0;
            const airborne = t * t * (3 - 2 * t);
            for (const {start, end, x, y, z, outlet} of rings) {
                const distance = exitZ - z;
                if (distance === 0) continue;
                const d = distance - airborne * Math.max(0, distance - 50) ** 2 / distance;
                const strength = turbulence * Math.min(1, d / 12);
                const u = d - travel + outlet * 173 + phase;
                // Broad eddies carry the centreline. Smaller, slightly slower
                // structures swell and break up the outline as they move aft.
                // Keep the centreline about a metre above ground, with a
                // smooth transition over the last few metres of clearance.
                const deficit = plane?.slope ? 1 - plane.height + d * plane.slope : -Infinity;
                const lift = (deficit > 10 ? deficit : Math.log1p(Math.exp(deficit))) * Math.min(1, d / 12);
                const dx = strength * .42 * noise(u / 6) + (plane ? lift * plane.x : 0);
                const dy = strength * (.72 * noise(u / 4.5 + 127) + .30 * noise((u + travel * .12) / 2)) + (plane ? lift * plane.y : 0);
                const ripple = strength * (.38 * noise(u / 3.7 + 43) + .16 * noise((u + travel * .08) / 1.6));
                const scale = (1 + ripple) * Math.sqrt(d / distance) - 1;
                for (let i = start; i < end; i += 3) {
                    xyz[i] = rest[i] + dx + (rest[i] - x) * scale;
                    xyz[i + 1] = rest[i + 1] + dy + (rest[i + 1] - y) * scale;
                    if (runwayWake) xyz[i + 2] = exitZ - d;
                }
            }
            position.needsUpdate = true;
            geometry.boundingBox = geometry.boundingSphere = null;
        }
    };
}
