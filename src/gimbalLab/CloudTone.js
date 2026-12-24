// Display calibration for the thermal views. The sign of contrast follows
// the polarity of the recording, independent of lighting on the map.
export function cloudTone(frame, contrast) {
    return [frame[10], frame[11] * contrast];
}
export const cloudToneGL = `
    float cloudSignal(float tau) { return 3.4*(1.-exp(-tau)); }
    float cloudGray(vec2 scale, float signal) { return clamp((scale.x+scale.y*signal)/255.,0.,1.); }
`;
