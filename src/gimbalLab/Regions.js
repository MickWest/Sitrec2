// Loaded on first use of cloud IDs. No temperature or position data are changed.
export async function loadRegions(read) {
    const packed = await read(new URL("./data/Regions.bin", import.meta.url));
    const buf = await new Response(packed.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const hash = Array.from(new Uint8Array(buf, 0, 32), (v) => v.toString(16).padStart(2, "0")).join("");
    if (
        hash !== "00b6b2ced62b5b2f93d6c16f4dc8064e20dfd11df0e3f0b7d24cbd6bcec0626b" ||
        buf.byteLength !== 32 + 760 * 20 * 256 * 2
    )
        throw Error("Region file does not match the Gimbal volume");
    const code = new Uint16Array(buf, 32),
        textures = new Map();
    const palette = ["#ffda26", "#53ed78", "#52c7ff", "#ff7630", "#b897ff", "#fb6ca9", "#32e6d0", "#668aff"];
    function tag(x, h, j) {
        if (x < 0 || x >= 1024 || h < 0 || h >= 80 || j < 0 || j >= 760) return 0;
        return code[(j * 20 + Math.floor((h + 0.5) / 4)) * 256 + Math.floor((x + 0.5) / 4)] || 0;
    }
    function bind(gl, program, pin) {
        gl.activeTexture(gl.TEXTURE3);
        if (!textures.has(gl)) {
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_3D, tex);
            for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
                gl.texParameteri(gl.TEXTURE_3D, k, gl.NEAREST);
            for (const k of [gl.TEXTURE_WRAP_R, gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
                gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
            const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL),
                pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, 256, 20, 760, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(buf, 32));
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre);
            textures.set(gl, tex);
        } else gl.bindTexture(gl.TEXTURE_3D, textures.get(gl));
        gl.uniform1i(gl.getUniformLocation(program, "tagMap"), 3);
        gl.uniform1i(gl.getUniformLocation(program, "regionMode"), pin || 0);
        gl.activeTexture(gl.TEXTURE2);
    }
    function trace(pts, total) {
        // Accumulate consecutive cells with the same label. A ray can
        // cross an irregular region more than once, giving separate runs.
        let prev = -1,
            sum = 0,
            moment = 0,
            xmoment = 0,
            zmoment = 0,
            best = null;
        for (const [x, y, h, m, id] of pts) {
            if (id !== prev) {
                sum = moment = xmoment = zmoment = 0;
                prev = id;
            }
            if (!id) continue;
            sum += m;
            moment += m * y;
            xmoment += m * x;
            zmoment += m * h;
            if (sum > (best?.tau || 0))
                best = {
                    id,
                    number: id >> 3,
                    hex: palette[id & 7],
                    tau: sum,
                    x: xmoment / sum,
                    y: moment / sum,
                    z: zmoment / sum,
                    share: sum / total,
                };
        }
        return best;
    }
    return {
        tag,
        bytes: new Uint8Array(buf, 32),
        bind,
        palette,
        trace,
        release(gl) {
            if (textures.has(gl)) gl.deleteTexture(textures.get(gl));
            textures.delete(gl);
        },
        dispose() {
            for (const [gl, t] of textures) gl.deleteTexture(t);
            textures.clear();
        },
    };
}
