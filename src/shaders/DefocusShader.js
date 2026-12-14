// Sample consecutive texels. Spacing nine taps several pixels apart produces
// multiple images of small lamps and nearest filtering makes focus jump.
// Keep the old focus scale (roughly two standard deviations per unit).
export function defocusShader(axis) {
    const step = axis === "h" ? "vec2(pixel, 0.)" : "vec2(0., pixel)";
    return {
        uniforms: {tDiffuse: {value: null}, [axis]: {value: 0}, pixel: {value: 1}},
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }`,
        fragmentShader: `
            varying vec2 vUv;
            uniform sampler2D tDiffuse;
            uniform float ${axis}, pixel;
            void main() {
                float sigma = max(0.001, 2.0 * ${axis} / pixel);
                vec4 sum = texture2D(tDiffuse, vUv);
                float total = 1.;
                for (int i = 1; i <= 20; i++) {
                    float x = float(i);
                    if (x > ceil(4. * sigma)) break;
                    float w = exp(-0.5 * x * x / (sigma * sigma));
                    vec2 offset = x * ${step};
                    sum += w * (texture2D(tDiffuse, vUv - offset) + texture2D(tDiffuse, vUv + offset));
                    total += 2. * w;
                }
                gl_FragColor = sum / total;
            }`
    };
}
