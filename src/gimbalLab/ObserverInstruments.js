import { airDataFromTAS } from "../AirData";

// The weather trial used the recorded pressure level and ERA5 temperature
// at the reference flight height. Extrapolate both with one lapse rate.
// Only the airspeed conversion uses this atmosphere. The altitude digits
// report the geometric height used to integrate the aircraft position.
export function updateObserverInstruments(hud, state) {
    const { altitudeMeters, tasMPS, t } = state.g;
    const referenceK = 246.19153485;
    const lapse = 0.0065;
    const temperatureK = referenceK - lapse * (altitudeMeters - 25000 * 0.3048);
    const pressurePa = 37584.5 * (temperatureK / referenceK) ** (9.80665 / (287.05287 * lapse));
    Object.assign(hud.airData, airDataFromTAS(tasMPS, pressurePa, temperatureK), {
        tasMPS, pressurePa, temperatureK,
        speedSource: "Gimbal model TAS",
        pressureSource: "Gimbal trial atmosphere",
        temperatureSource: "Gimbal trial atmosphere",
    });
    Object.assign(hud.readouts, {
        frame: state.i,
        az: state.az,
        el: -state.down,
        time: t,
        rng: null,
        Vc: null,
        altitudeMeters,
        altitudeSource: "modeled geometric altitude",
    });
    hud.setAltitude(altitudeMeters, 10);
    hud.bank = state.bank;
}
