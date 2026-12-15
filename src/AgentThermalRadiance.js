export async function thermalRadiance({temperatureK,minUm,maxUm}) {
    if (maxUm <= minUm) throw new Error("Use an upper wavelength larger than the lower wavelength.");
    const {inBandRadiance} = await import("../tools/thermal/radiometry.js");
    const {energy,photon} = inBandRadiance(temperatureK,{minUm,maxUm});
    return {temperatureK,minUm,maxUm,wattsPerSquareMetreSteradian:energy,photonsPerSecondSquareMetreSteradian:photon,
        assumption:"Ideal blackbody, uniform band response, no atmospheric attenuation or detector effects."};
}
