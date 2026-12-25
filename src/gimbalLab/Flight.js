// Constant horizontal airspeeds (kt) of the supplied candidate fits in
// their own trial winds. Observer and cloud wind controls do not refit them.
const fittedAirspeed = {
    Level50: 378.587,
    Gentle31: 352.949,
    Speed32: 340,
    Level32: 340,
    Straight30: 307.481,
    Near8: 314.915,
    Turn32: 304.903,
    Straight29: 222.291,
    Turn50: 364.451,
    Flexible50: 378.663,
};
export function targetSpeed(scene, path, i) {
    const track = scene.paths[path];
    const a = Math.max(0, i - 1),
        b = Math.min(track.length - 1, i + 1);
    const radius = (point) => Math.hypot(point[0], point[1], point[2] + scene.C);
    const dz = radius(track[b]) - radius(track[a]);
    const distance = Math.hypot(...track[b].map((v, k) => v - track[a][k]));
    const horizontal = Math.sqrt(Math.max(0, distance * distance - dz * dz));
    return { tas: fittedAirspeed[path], gs: ((horizontal / (scene.frame[b][0] - scene.frame[a][0])) * 3600) / 1852 };
}

export function limits(p) {
    const km = 1000 * p.cut;
    return p.part === "near"
        ? [192000, km]
        : p.part === "far"
          ? [km + 0.01, 290150]
          : p.part === "slice"
            ? [km - 5000, km + 5000]
            : [192000, 290150];
}
// All angles in UI are degrees, wind is FROM true. Positions in the optical
// model are east/north/up relative to the first aircraft, in metres.
export function trajectoryModel(D) {
    const { sin, cos, tan, asin, atan2, hypot, PI } = Math;
    const rad = PI / 180,
        kt = 1852 / 3600;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const plus = (a, b, s = 1) => a.map((x, i) => x + s * b[i]);
    const scale = (a, s) => a.map((x) => x * s);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    function rot(v, axis) {
        const a = hypot(...axis);
        if (!a) return v;
        const u = scale(axis, 1 / a);
        return plus(plus(scale(v, cos(a)), cross(u, v), sin(a)), u, (1 - cos(a)) * dot(v, u));
    }
    const wind = (v, h) => [-kt * v * sin(h * rad), -kt * v * cos(h * rad)];
    const defaults = {
        path: "Level50",
        aim: "sweep",
        field: "bank",
        part: "all",
        cut: 235,
        thickness: 1,
        inspectOpacity: 90,
        marker: "shape",
        grain: 1,
        hud: "on",
        relief: 0,
        spread: 0,
        jet: D.jet[0],
        jetFrom: D.jet[1],
        cloud: D.cloud[0],
        cloudFrom: D.cloud[1],
        optics: "standard",
        targetUp: 0,
        pitch: 0,
        speed: 0,
        heading: 0,
        bank: 0,
        force: "linear",
        alt: 25000,
        layer: 3100,
        contrast: 1,
    };
    const Z = [0, 0, D.C],
        initial = D.heading * rad;
    function flight(p) {
        const [we, wn] = wind(p.jet, p.jetFrom);
        let e = 0,
            n = 0,
            prev = 0,
            psi,
            rate,
            ve,
            vn;
        return D.frame.map(([t, tas, bank, alpha, q], i) => {
            const b = (bank + p.bank) * rad;
            const pitch = asin(cos(bank * rad) * sin(alpha * rad)) + p.pitch * rad;
            const a = asin(sin(pitch) / cos(b));
            const beta = atan2(sin(b) * sin(a), cos(a));
            const speed = (tas + p.speed) * kt;
            const force =
                p.force === "spline" ? D.spline[i] : p.force === "linear" ? q : p.force === "original" ? 0.0107 : 0;
            const omega = (9.80665 * (tan(b) + force / cos(b))) / speed;
            const step = (t - prev) / 2;
            psi = i ? psi + step * (rate + omega) : initial + p.heading * rad - beta;
            const E = speed * sin(psi) + we,
                N = speed * cos(psi) + wn;
            if (i) {
                e += step * (ve + E);
                n += step * (vn + N);
            }
            ve = E;
            vn = N;
            rate = omega;
            prev = t;
            const altitudeMeters = 0.3048 * p.alt,
                radius = D.R + altitudeMeters,
                tilt = [-n / radius, e / radius, 0];
            const pos = plus(rot([0, 0, radius], tilt), Z, -1);
            return { t, pos, tilt, psi, heading: psi + beta, pitch, b, a, e, n, altitudeMeters, tasMPS: speed };
        });
    }
    // Hold the study's original roll on the baseline flight. Apply only
    // the differential change in projected aircraft up on perturbed flights.
    function roll({ b, a, psi }, h, d) {
        const u = h - psi;
        return atan2(
            sin(b) * cos(a) * cos(u) + sin(a) * sin(u),
            cos(a) * cos(b) * cos(d) + (sin(b) * cos(a) * sin(u) - sin(a) * cos(u)) * sin(d),
        );
    }
    const base = flight(defaults);
    const focal = 214 / tan(0.175 * rad);
    // Use only motion relative to the typical target location. A constant
    // offset from the display center is not evidence for camera shake.
    const reference = [8, 9].map((column) => {
        const values = D.frame.map((row) => row[column]).sort((a, b) => a - b);
        return values[Math.floor(values.length / 2)];
    });
    // Piecewise effective radii for the sounding sensitivity, evaluated
    // separately for the lower cloud layer and the higher targets.
    function radius(p, cloud) {
        if (p.optics === "standard") return D.R;
        if (p.optics === "straight") return 6371000;
        const jax = p.optics === "jax";
        const air = p.path.endsWith("50")
            ? jax
                ? 1.10778
                : 1.10729
            : p.path === "Near8"
              ? jax
                  ? 1.09569
                  : 1.09965
              : jax
                ? 1.10321
                : 1.102;
        return 6371000 * (cloud ? (jax ? 1.13099 : 1.12913) : air);
    }
    function rechart(pos, R, dh = 0) {
        if (R === D.R && !dh) return pos;
        const [x, y, z] = pos,
            u = hypot(x, y),
            h = hypot(u, z + D.C) - D.R + dh;
        const a = (atan2(u, z + D.C) * D.R) / R,
            k = u ? ((R + h) * sin(a)) / u : 1;
        return [k * x, k * y, (R + h) * cos(a) - R - 7620];
    }
    function platform(g, p, R) {
        const r = R + 0.3048 * p.alt,
            tilt = [-g.n / r, g.e / r, 0];
        return { tilt, pos: plus(rot([0, 0, r], tilt), [0, 0, R + 7620], -1) };
    }
    function pose(i, p, f) {
        const g = f[i],
            r = D.frame[i],
            pos = g.pos;
        const R = radius(p, false),
            o = platform(g, p, R);
        const delta = plus(rechart(D.paths[p.path][i], R, p.targetUp), o.pos, -1),
            range = hypot(...delta);
        const local = rot(delta, scale(o.tilt, -1)),
            target = rot(local, g.tilt);
        const sweep = p.aim === "sweep";
        const targetBearing = atan2(local[0], local[1]);
        const targetDown = -asin(local[2] / range);
        let h = sweep ? r[5] * rad : targetBearing;
        let d = sweep ? r[6] * rad : targetDown;
        const cameraRoll = () => r[7] * rad + roll(g, h, d) - roll(base[i], r[5] * rad, r[6] * rad);
        if (p.aim === "bumps") {
            // Invert the perspective projection of the measured displacement.
            // Recompute projected up as the optical axis moves. This changes
            // every ray, including the cloud rays, without moving the plane.
            const dx = (r[8] - reference[0]) / focal,
                dy = (r[9] - reference[1]) / focal;
            for (let k = 0; k < 3; k++) {
                const a = cameraRoll();
                const u = dx * cos(a) - dy * sin(a),
                    v = dx * sin(a) + dy * cos(a);
                d = asin((sin(targetDown) * hypot(1, dx, dy)) / hypot(1, v)) - atan2(v, 1);
                h = targetBearing - atan2(u, cos(d) - v * sin(d));
            }
        }
        const angle = cameraRoll();
        const ray = [sin(h) * cos(d), cos(h) * cos(d), -sin(d)];
        const x = [cos(h), -sin(h), 0];
        const right = rot(x, scale(ray, angle));
        const axes = [right, cross(ray, right), ray].map((v) => rot(v, g.tilt));
        return {
            g,
            i,
            pos,
            target,
            range,
            axes,
            angle,
            down: d / rad,
            az: (((h - g.heading) / rad + 540) % 360) - 180,
            heading: g.heading / rad,
            pitch: g.pitch / rad,
            bank: g.b / rad,
        };
    }
    // Rotate the observer into the co-moving cloud frame. A change in layer
    // height moves every centre radially, preserving that centre's direction.
    function project(state, p, axes = state.axes) {
        const { i, pos, target } = state,
            [time] = D.frame[i],
            [u, v] = wind(p.cloud, p.cloudFrom);
        const R = radius(p, true),
            Zc = [0, 0, R + 7620],
            o = platform(state.g, p, R);
        const height = R + 0.3048 * p.layer,
            spin = [(v * time) / height, (-u * time) / height, 0];
        const cp = plus(rot(plus(o.pos, Zc), spin), Zc, -1);
        const cloudAxes = axes.map((v) => rot(rot(rot(v, scale(state.g.tilt, -1)), o.tilt), spin));
        const z = dot(axes[2], target);
        const xy = [(dot(axes[0], target) * focal) / z, (dot(axes[1], target) * focal) / z];
        const error = hypot(xy[0] - D.frame[i][8], xy[1] - D.frame[i][9]);
        return { cp, cloudAxes, xy, error, focal };
    }
    // Surface crossings are retained for comparison. For the volume follow
    // the cloud material along every ray and average its projected motion
    // by optical thickness. Feature matching the rendered frames is a separate test.
    function volumeScore(p, f) {
        const R = radius(p, true),
            mass = D.density,
            L = limits(p);
        const c = Math.cos(184.2 * rad),
            s = Math.sin(184.2 * rad);
        const proj = f.map((_, i) => project(pose(i, p, f), p));
        const F = proj[0].focal;
        let total = 0,
            n = 0;
        for (const [i, k, x, y, px, py] of D.matches) {
            const { cp: o, cloudAxes: a } = proj[i],
                { cp: o1, cloudAxes: b } = proj[k];
            const ray = plus(plus(a[2], a[0], x / F), a[1], y / F);
            const d = plus(o, o1, -1);
            const v = b.map((z) => dot(z, ray)),
                dv = b.map((z) => dot(z, d));
            const rx = c * ray[0] - s * ray[1],
                ry = s * ray[0] + c * ray[1];
            const ox = c * o[0] - s * o[1],
                oy = s * o[0] + c * o[1];
            let wx = 0,
                wy = 0,
                count = 0;
            for (let j = 0; j < 760; j++) {
                const Y = 191740 + 130 * j;
                if (Y < L[0] || Y > L[1]) continue;
                const l = (Y - oy) / ry,
                    X = ox + rx * l,
                    z = o[2] + 7620 + l * ray[2];
                const alt = Math.sqrt((R + z) ** 2 + X * X + Y * Y) - R;
                const h = 945 + (alt - 945 - (p.layer - 3100) * 0.3048) / p.thickness;
                const u = (X + 10230) / 20,
                    r = (h - 420) / 14;
                if (u < 0 || u >= 1023 || r < 0 || r >= 79) continue;
                const m = (j * 80 + Math.floor(r)) * 1024 + Math.floor(u);
                const a = u % 1,
                    g = r % 1;
                const w =
                    ((1 - a) * mass[m] + a * mass[m + 1]) * (1 - g) +
                    ((1 - a) * mass[m + 1024] + a * mass[m + 1025]) * g;
                if (!w) continue;
                const gain = (w * F) / (v[2] * l + dv[2]);
                wx += gain * (v[0] * l + dv[0]);
                wy += gain * (v[1] * l + dv[1]);
                count += w;
            }
            if (count < 0.005 || Math.max(Math.abs(wx), Math.abs(wy)) >= 214 * count) continue;
            total += (wx / count - px) ** 2 + (wy / count - py) ** 2;
            n++;
        }
        return { rms: n ? Math.sqrt(total / n) : null, n };
    }
    function score(p, f) {
        const states = f.map((_, i) => pose(i, p, f)),
            r = states.map((s) => project(s, p));
        const target = Math.sqrt(r.reduce((a, x) => a + x.error * x.error, 0) / r.length);
        const counts = [0.5, 0.6].map(
            (b) => D.azimuth.filter(([i, label]) => Math.abs(states[i].az - label) <= b + 1e-9).length,
        );
        let ss = 0,
            n = 0;
        const R = radius(p, true),
            B = R + p.layer * 0.3048,
            F = r[0].focal;
        for (const [i, j, x, y, x1, y1] of D.matches) {
            const { cloudAxes: a, cp: c } = r[i],
                { cloudAxes: b, cp: d } = r[j];
            let ray = plus(plus(a[2], a[0], x / F), a[1], y / F);
            ray = scale(ray, 1 / hypot(...ray));
            const full = plus(c, [0, 0, R + 7620]);
            const along = -dot(full, ray),
                disc = along * along + B * B - dot(full, full);
            if (disc < 0) continue;
            const distance = along - Math.sqrt(disc);
            if (distance <= 0) continue;
            const point = plus(c, ray, distance),
                v = plus(point, d, -1);
            if (dot(v, plus(point, [0, 0, R + 7620])) >= 0) continue;
            const px = (F * dot(b[0], v)) / dot(b[2], v),
                py = (F * dot(b[1], v)) / dot(b[2], v);
            if (Math.max(Math.abs(px), Math.abs(py)) >= 214) continue;
            ss += (px - x1) ** 2 + (py - y1) ** 2;
            n++;
        }
        return { target, counts, cloud: n ? Math.sqrt(ss / n) : null, n };
    }
    // A fixed texture in 3D. Vary cloud height structure without changing any image.
    function fieldPoint(a, j, p, R) {
        const x = a[j],
            y = a[j + 1];
        const roll = 0.55 * Math.sin(x / 740 + y / 530) + 0.3 * Math.cos(y / 1750) + 0.15 * Math.sin(x / 180 - y / 93);
        const jitter = Math.sin((j + 1) * 17.122) * 23807.231;
        const dz = (p.layer - 3100) * 0.3048 + p.relief * roll + p.spread * (jitter - Math.floor(jitter));
        return rechart(a.subarray(j, j + 3), R, dz);
    }
    return {
        volumeScore,
        fieldPoint,
        defaults,
        base,
        flight,
        pose,
        project,
        plus,
        scale,
        dot,
        rot,
        rad,
        score,
        radius,
        rechart,
    };
}
