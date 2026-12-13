/** @jest-environment jsdom */

import {showPerformance} from "../tools/vehicles/performanceDisplay";
import {performanceForPreset} from "../tools/vehicles/performance";
import {PRESETS, vehiclePerformance} from "../tools/vehicles/vehicleParameters";

const mount = document.createElement("div");
const rows = () => Array.from(mount.querySelectorAll("div"), row =>
    Array.from(row.children, cell => cell.textContent));

test("the catalog uses one speed label and clears previous values for stationary or wind-driven objects", () => {
    for (const {id, performance} of PRESETS) {
        showPerformance(mount, performance);
        if (performance.basis === "stationary") {
            expect(mount.hidden).toBe(true);
            expect(rows()).toEqual([]);
        } else {
            expect(mount.hidden).toBe(false);
            const expected = performance.maxSpeedMps === null ? "Motion" : "Speed (est.)";
            expect({id, label:rows()[0][0]}).toEqual({id, label:expected});
        }
    }
});

test("a new vehicle type cannot silently inherit the default jet speeds", () => {
    showPerformance(mount, vehiclePerformance("cessna"));
    showPerformance(mount, performanceForPreset({id:"new", vehicleType:"unknown", parameters:{}}));
    expect(mount.hidden).toBe(true);
    expect(rows()).toEqual([]);
});

test.each([
    ["cessna", "48–163 kt"],
    ["road-sedan", "0–205 km/h"],
    ["drone-mini4", "0–16 m/s"],
    ["bird-swift", "7–35 m/s"],
])("%s keeps the correct speed units", (id, expected) => {
    showPerformance(mount, vehiclePerformance(id));
    expect(rows()[0]).toEqual(["Speed (est.)", expected]);
});

test("ship speeds are in knots with no aircraft limits, including after a change of hull", () => {
    showPerformance(mount, vehiclePerformance("cessna"));
    for (const {id, parameters, performance} of PRESETS.filter(p => p.vehicleType === "ship")) {
        expect(performance).toMatchObject({basis:"water", minSpeedMps:0, altitudeM:null, altitudeKind:null});
        expect(performance.cruiseSpeedMps).toBeGreaterThan(0);
        expect(performance.cruiseSpeedMps).toBeLessThan(performance.maxSpeedMps);
        expect(performance.maxSpeedMps).toBeLessThan(50 * 1852/3600);
        expect(vehiclePerformance(null, parameters)).toBe(performance);
        expect(vehiclePerformance("ship-ferry", parameters)).toBe(performance);
        showPerformance(mount, vehiclePerformance(id));
        expect(rows()).toEqual([
            ["Speed (est.)", `0–${Math.round(performance.maxSpeedMps*3600/1852)} kt`],
            ["Typical cruise", `${Math.round(performance.cruiseSpeedMps*3600/1852)} kt`],
        ]);
    }
    showPerformance(mount, vehiclePerformance("ship-ferry"));
    expect(rows()).toEqual([["Speed (est.)", "0–16 kt"], ["Typical cruise", "14 kt"]]);
    expect(vehiclePerformance("ship-tug").maxSpeedMps).toBeLessThan(vehiclePerformance("ship-ferry").maxSpeedMps);
    expect(vehiclePerformance("ship-container").cruiseSpeedMps).toBeGreaterThan(vehiclePerformance("ship-ferry").cruiseSpeedMps);
});
