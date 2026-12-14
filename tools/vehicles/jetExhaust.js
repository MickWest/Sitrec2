import {BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Vector3} from "three";

// Nested gas volumes approximate mixing with ambient air. Each has a
// constant effective temperature and emissivity, with cooler gas farther aft.
// The shared local -Z axis and ordered rings also drive the motion in Sitrec.
export function addJetExhaust({parent, position, axis, radius, engineIndex}, p) {
    const spread = Math.tan(p.exhaustSpread * Math.PI / 180);
    // A single cone that looks wide enough side-on can swallow the gap
    // between engines from behind. Add a local widening that peaks a few
    // nozzle diameters aft, then decays independently of the long wake.
    // The peak of (1 - exp(-x / 2)) exp(-x / 36) is at x = 2 log(19).
    const peak = (18 / 19) * Math.pow(19, -1 / 18);
    const widening = radius * ((p.exhaustNearWidth ?? 1) - 1) / peak;
    const ambient = p.thermalAmbientK ?? 288;
    const layers = [
        {extent: 1, width: 1, heat: .065, emissivity: .004},
        {extent: .86, width: .82, heat: .10, emissivity: .004},
        {extent: .69, width: .68, heat: .14, emissivity: .004},
        {extent: .48, width: .56, heat: .22, emissivity: .004},
        {extent: .22, width: .49, heat: .32, emissivity: .005, limit: 65},
        {extent: .095, width: .45, heat: .54, emissivity: .007, limit: 27},
        {extent: .035, width: .42, heat: 1, emissivity: .016, limit: 10},
    ];
    layers.forEach(({extent, width, heat, emissivity, limit = Infinity}, index) => {
        // Extending the cool wake should not stretch the hot core along the runway.
        const length = Math.min(limit, extent * p.exhaustLength);
        const rings = Math.max(12, Math.ceil(length)), sides = 16;
        const xyz = [], indices = [];
        for (let i = 0; i <= rings; i++) {
            const u = i / rings, distance = length * u;
            const diameters = distance / (2 * radius);
            const near = widening * (1 - Math.exp(-diameters / 2)) * Math.exp(-diameters / 36);
            const expansion = near + spread * distance / Math.sqrt(1 + distance / 50);
            const r = (radius * (.7 + .3 * width) + expansion * width) * (1 - u ** 5);
            for (let j = 0; j < sides; j++) {
                const angle = j * 2 * Math.PI / sides;
                xyz.push(r * Math.cos(angle), r * Math.sin(angle), -distance);
                const a = i * sides + j, b = i * sides + (j + 1) % sides;
                if (i < rings) indices.push(a, a + sides, b, b, a + sides, b + sides);
                if (!i && j > 0 && j < sides - 1) indices.push(0, a, b);
            }
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(xyz, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        const mesh = new Mesh(geometry, new MeshBasicMaterial({transparent: true, opacity: 0, depthWrite: false}));
        mesh.name = "Engine" + engineIndex + "ExhaustLayer" + index;
        mesh.position.fromArray(position);
        mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, -1), new Vector3(...axis).normalize());
        mesh.visible = false;
        mesh.userData = {
            thermalOnly: true, thermalEngineIndex: engineIndex,
            exhaust: {heat, runway: p.exhaustRunway, speed: p.exhaustSpeed, turbulence: p.exhaustTurbulence},
            thermal: {temperatureK: ambient + heat * (p.exhaustTemperatureK - ambient),
                volume: true, emissivity, transmittance: 1 - emissivity},
        };
        parent.add(mesh);
    });
}
