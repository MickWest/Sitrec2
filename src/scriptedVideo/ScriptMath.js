// ScriptMath.js — tiny math helpers shared by the Scripted Video modules.

export const radians = (d) => d * Math.PI / 180;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }; // smoothstep ease

// Remove only floating-point noise at a frame boundary. E.g. adding shot
// lengths can put a cut 3e-14 s after the corresponding output timestamp.
export function snapFrameEdge(value, fps = 1) {
    if (!(fps > 0)) return value;
    const frame = value * fps;
    const nearest = Math.round(frame);
    return Math.abs(frame - nearest) < 1e-9 ? nearest / fps : value;
}
