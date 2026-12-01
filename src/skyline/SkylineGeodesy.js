// Geodesy for the skyline matcher: latitude/longitude/height, ECEF, and a local ENU frame.
//
// ECEF is Earth-Centred Earth-Fixed: Cartesian metres from the centre of the planet. ENU is
// East-North-Up: a Cartesian frame that touches the ellipsoid at one chosen point, with its axes
// along local east, local north and the local vertical there.
//
// The matcher does all of its work in ONE such ENU frame, centred on the middle of the search
// area. That is the reason this small module exists apart from LLA-ECEF-ENU.ts: the terrain grid
// is millions of points, and each one needs an ECEF -> latitude/longitude conversion with no
// allocation. It also keeps the matcher free of imports, so the same files run in the browser,
// in Jest and in a plain Node script. tests/SkylineGeodesy.test.js checks that these agree with
// the app's own conversions.
//
// Angles are DEGREES at every public boundary. Heights are metres above the ellipsoid (HAE).

const DEG = Math.PI / 180;

export const WGS84_A = 6378137.0;
export const WGS84_B = 6356752.314245;

/**
 * @param {number} a equatorial radius, metres
 * @param {number} b polar radius, metres (equal to `a` for a spherical Earth)
 */
export function createGeodesy(a = WGS84_A, b = WGS84_B) {
    const e2 = 1 - (b * b) / (a * a);          // first eccentricity squared
    const ep2 = (a * a) / (b * b) - 1;         // second eccentricity squared

    function llaToECEF(latDeg, lonDeg, h, out = [0, 0, 0]) {
        const lat = latDeg * DEG, lon = lonDeg * DEG;
        const s = Math.sin(lat), c = Math.cos(lat);
        const N = a / Math.sqrt(1 - e2 * s * s);
        out[0] = (N + h) * c * Math.cos(lon);
        out[1] = (N + h) * c * Math.sin(lon);
        out[2] = (N * (1 - e2) + h) * s;
        return out;
    }

    // Bowring's closed form. For points within tens of kilometres of the surface its error is
    // far below a millimetre, and it needs no iteration.
    function ecefToLLA(x, y, z, out = [0, 0, 0]) {
        const p = Math.hypot(x, y);
        const theta = Math.atan2(z * a, p * b);
        const st = Math.sin(theta), ct = Math.cos(theta);
        const lat = Math.atan2(z + ep2 * b * st * st * st, p - e2 * a * ct * ct * ct);
        const s = Math.sin(lat), c = Math.cos(lat);
        const N = a / Math.sqrt(1 - e2 * s * s);
        out[0] = lat / DEG;
        out[1] = Math.atan2(y, x) / DEG;
        // Near the poles p / cos(lat) loses precision; the z form is the stable one there.
        out[2] = Math.abs(c) > 1e-6 ? p / c - N : Math.abs(z) / Math.abs(s) - N * (1 - e2);
        return out;
    }

    /** Unit east/north/up at a latitude and longitude, as ECEF vectors. */
    function axesAt(latDeg, lonDeg) {
        const lat = latDeg * DEG, lon = lonDeg * DEG;
        const sl = Math.sin(lat), cl = Math.cos(lat), so = Math.sin(lon), co = Math.cos(lon);
        return {
            east: [-so, co, 0],
            north: [-sl * co, -sl * so, cl],
            up: [cl * co, cl * so, sl],
        };
    }

    /**
     * An ENU frame at a point. `toENU` and `toLLA` convert between that frame and
     * latitude/longitude/height; `axesInFrame` gives another point's own east/north/up
     * expressed in this frame, which is what "level" and "north" mean for a camera that is
     * not at the centre.
     */
    function createFrame(latDeg, lonDeg, h = 0) {
        const origin = llaToECEF(latDeg, lonDeg, h);
        const {east: E, north: N, up: U} = axesAt(latDeg, lonDeg);
        const ecef = [0, 0, 0];
        const lla = [0, 0, 0];

        function toENU(lat, lon, height, out = [0, 0, 0]) {
            llaToECEF(lat, lon, height, ecef);
            const dx = ecef[0] - origin[0], dy = ecef[1] - origin[1], dz = ecef[2] - origin[2];
            out[0] = dx * E[0] + dy * E[1] + dz * E[2];
            out[1] = dx * N[0] + dy * N[1] + dz * N[2];
            out[2] = dx * U[0] + dy * U[1] + dz * U[2];
            return out;
        }

        function toLLA(e, n, u, out = [0, 0, 0]) {
            return ecefToLLA(
                origin[0] + e * E[0] + n * N[0] + u * U[0],
                origin[1] + e * E[1] + n * N[1] + u * U[1],
                origin[2] + e * E[2] + n * N[2] + u * U[2],
                out);
        }

        function axesInFrame(lat, lon) {
            const local = axesAt(lat, lon);
            const into = (v) => [
                v[0] * E[0] + v[1] * E[1] + v[2] * E[2],
                v[0] * N[0] + v[1] * N[1] + v[2] * N[2],
                v[0] * U[0] + v[1] * U[1] + v[2] * U[2],
            ];
            return {east: into(local.east), north: into(local.north), up: into(local.up)};
        }

        /** A camera at ENU (e, n, u): its position and its own level axes, in this frame. */
        function cameraAt(e, n, u) {
            toLLA(e, n, u, lla);
            const axes = axesInFrame(lla[0], lla[1]);
            return {e, n, u, lat: lla[0], lon: lla[1], height: lla[2], ...axes};
        }

        return {lat: latDeg, lon: lonDeg, h, origin, east: E, north: N, up: U,
            toENU, toLLA, axesInFrame, cameraAt};
    }

    /**
     * The radius of the sphere that best fits the ellipsoid at a latitude (the Gaussian mean
     * radius). Used only for small corrections: the drop of the surface below a tangent plane,
     * and the lift that refraction gives a distant point.
     */
    function meanRadiusAt(latDeg) {
        const s = Math.sin(latDeg * DEG);
        const w = 1 - e2 * s * s;
        const M = a * (1 - e2) / (w * Math.sqrt(w));      // along the meridian
        const N = a / Math.sqrt(w);                       // across it
        return Math.sqrt(M * N);
    }

    return {a, b, llaToECEF, ecefToLLA, axesAt, createFrame, meanRadiusAt};
}
