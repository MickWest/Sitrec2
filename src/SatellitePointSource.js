// Realistic Look points. Satellite brightness is linear flux relative to mag 0.
// The star catalog already encodes either a diameter or an HDR intensity.
import {extinctionGLSL, POINT_SPREAD_SIGMA} from "./ExposurePhotometry";

export const pointVertexInputs = `
    uniform bool realistic;
    uniform bool physical;
    uniform float pointScale;
    ${extinctionGLSL}
`;

export function pointVertex(satellite) {
    // Stars have already been aberrated and refracted in EQJ. Satellite
    // positions are apparent ECEF, with the observer still to subtract.
    const altitude = satellite
        ? "dot(normalize(position - cameraPosition), uZenithECEF)"
        : "dot(normalize(refractedPos), uZenithECI)";
    return `
    if (realistic) {
        vec3 transmission = skyTransmission(${altitude});
        if (physical) {
            // Star HDR intensity is applied in the fragment shader.
            vSourceSize = 3.0;
            vRasterSize = 3.0;
            vColor = transmission${satellite ? " * brightness * pointScale" : ""};
        } else {
            float size0 = ${satellite ? "pointScale * pow(brightness, 1.0 / 3.0)" : "baseScale * brightness"};
            float diameter = size0 * pow(transmission.g, 1.0 / 3.0);
            // Match the integrated light of the star disc (smoothstep
            // radius 0.4), adding camera blur in quadrature.
            float variance = 0.4 * diameter * diameter / 6.2831853;
            float sigma2 = variance + ${(POINT_SPREAD_SIGMA ** 2).toFixed(6)};
            vSourceSize = 0.5 / sigma2;
            vRasterSize = ceil(6.0 * sqrt(sigma2));
            vColor = transmission / max(transmission.g, 1e-9) * (variance / sigma2);
        }
        gl_PointSize = vRasterSize;
        vAlpha = 1.0;
        return;
    }
`;
}

export const pointAlpha = `
    if (realistic) {
        if (physical) {
            alpha = 1.0 - smoothstep(0.5, 1.0, 2.0 * length(centered));
        } else {
            vec2 pixel = centered * vRasterSize;
            alpha = exp(-dot(pixel, pixel) * vSourceSize);
        }
    }
`;
