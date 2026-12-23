// Generic visual classes, not exact model-year replicas or engineering drawings. All have styled bodies (cars/).
// The cabin values are for the adjustable body that "Rounded panels" selects.
const car = {vehicleType: "car", roadShape:"sculpted", cabFront:27, cabRear:84, beltLevel:59, windshieldRake:52, rearRake:53, roofWidth:82, glassColor:"#354e60", bodyColor: "#526f91", trimColor: "#252d36", roughness:.3};
const truck = {vehicleType: "truck", bodyColor: "#d2d7da", cabFront: 10, cabRear: 37, cabHeight: 82,
    windshieldRake: 14, rearRake: 5, roofWidth: 92, wheelRadius: 0.50, tireWidth: 0.32,
    clearance: 0.30, beltLevel: 43, cargoStyle: "box", dualRear: true};
const items = [];
function add(id, name, category, length, width, height, base, changes = {}) {
    items.push({id: `road-${id}`, name, category, vehicleType: base.vehicleType, region: "General", role: category,
        description: "Generic editable proportions; no manufacturer or model-year specification is implied.",
        parameters: {...base, length, width, height, ...changes,
            ...(["electric-hatch","ev-sedan"].includes(id) ? {thermalProfile:"electric"} : {})}});
}
add("city", "City car · three door", "Cars · hatchbacks", 3.55, 1.64, 1.48, car, {roadShape: "city", wheelRadius: 0.29, tireWidth: 0.2, cabFront: 29, cabRear: 92, sideWindows: 2, doorsPerSide: 1, wheelbase: 66});
add("compact", "Compact hatchback · five door", "Cars · hatchbacks", 4.15, 1.78, 1.47, car, {roadShape: "hatch", wheelRadius: 0.32, tireWidth: 0.215, cabFront: 29, cabRear: 92, rearRake: 15});
add("electric-hatch", "Electric hatchback", "Cars · hatchbacks", 4.30, 1.82, 1.54, car, {roadShape: "electricHatch", wheelRadius: 0.33, tireWidth: 0.215, grille: false, cabFront: 24, cabRear: 92, wheelbase: 65, bodyColor: "#e2e7e9"});
add("sedan", "Midsize sedan", "Cars · sedans & wagons", 4.75, 1.82, 1.46, car, {roadShape: "sedan", wheelRadius: 0.335, tireWidth: 0.225});
add("executive", "Executive sedan", "Cars · sedans & wagons", 5.10, 1.91, 1.49, car, {roadShape: "executive", wheelRadius: 0.36, tireWidth: 0.25, wheelbase: 61, bodyColor: "#242c38"});
add("ev-sedan", "Electric fastback sedan", "Cars · sedans & wagons", 4.72, 1.85, 1.44, car, {roadShape: "fastback", wheelRadius: 0.34, tireWidth: 0.235, grille: false, cabFront: 26, cabRear: 89, rearRake: 48, roofWidth: 82, bodyColor: "#e4e9ed"});
add("wagon", "Estate / station wagon", "Cars · sedans & wagons", 4.80, 1.83, 1.50, car, {roadShape: "wagon", wheelRadius: 0.335, tireWidth: 0.225, cabRear: 94, rearRake: 12, sideWindows: 3, roofRack: true});
add("taxi", "City taxi", "Cars · sedans & wagons", 4.90, 1.86, 1.57, car, {roadShape: "sedan", wheelRadius: 0.34, tireWidth: 0.225, bodyColor: "#e6b91d", roofSign: true});
add("police", "Patrol sedan", "Cars · service", 5.03, 1.91, 1.48, car, {roadShape: "sedan", wheelRadius: 0.35, tireWidth: 0.24, bodyColor: "#e5e8eb", trimColor: "#151b24", lightbar: true, sideStripe: true});
add("coupe", "Sports coupe", "Cars · sports", 4.50, 1.89, 1.29, car, {roadShape: "coupe", wheelRadius: 0.34, tireWidth: 0.25, cabFront: 36, cabRear: 79, doorsPerSide: 1, sideWindows: 2, clearance: 0.12, roofWidth: 79, spoiler: true, bodyColor: "#be3434"});
add("supercar", "Mid-engine sports car", "Cars · sports", 4.55, 1.98, 1.18, car, {roadShape: "supercar", wheelRadius: 0.345, tireWidth: 0.29, cabFront: 23, cabRear: 64, windshieldRake: 53, doorsPerSide: 1, sideWindows: 1, clearance: 0.10, roofWidth: 76, spoiler: true, bodyColor: "#e29924"});
add("muscle", "Long-hood muscle coupe", "Cars · sports", 4.85, 1.93, 1.38, car, {roadShape: "muscle", wheelRadius: 0.36, tireWidth: 0.27, cabFront: 39, cabRear: 81, doorsPerSide: 1, bodyColor: "#3b6e54"});
add("crossover", "Compact crossover", "Cars · SUVs & people carriers", 4.42, 1.84, 1.65, car, {roadShape: "crossover", wheelRadius: 0.36, tireWidth: 0.235, cabFront: 28, cabRear: 93, rearRake: 20, clearance: 0.21, sideWindows: 3});
add("suv", "Midsize SUV", "Cars · SUVs & people carriers", 4.90, 1.97, 1.80, car, {roadShape: "suv", wheelRadius: 0.4, tireWidth: 0.26, cabFront: 29, cabRear: 95, rearRake: 8, clearance: 0.24, sideWindows: 3, roofRack: true});
add("offroad", "Short-wheelbase off-roader", "Cars · SUVs & people carriers", 4.05, 1.89, 1.86, car, {roadShape: "offroad", wheelRadius: 0.42, tireWidth: 0.28, cabFront: 29, cabRear: 96, windshieldRake: 14, rearRake: 2, wheelbase: 59, doorsPerSide: 1, clearance: 0.32, sideWindows: 2, roofWidth: 92});
add("large-suv", "Full-size SUV", "Cars · SUVs & people carriers", 5.65, 2.06, 1.96, car, {roadShape: "largeSuv", wheelRadius: 0.42, tireWidth: 0.275, cabRear: 96, rearRake: 5, clearance: 0.27, sideWindows: 3, roofRack: true, bodyColor: "#252e39"});
add("minivan", "Family minivan / MPV", "Cars · SUVs & people carriers", 5.10, 1.95, 1.79, car, {roadShape: "minivan", wheelRadius: 0.34, tireWidth: 0.235, cabFront: 19, cabRear: 95, rearRake: 7, sideWindows: 3, wheelbase: 63});
const pickup = {...truck, roadShape: "pickup", cabFront: 29, cabRear: 61, cabHeight: 100, windshieldRake: 28, cargoStyle: "pickup", wheelRadius: 0.41, tireWidth: 0.28, dualRear: false, beltLevel: 51, roughness: .3};
add("pickup-single", "Pickup · regular cab", "Trucks · pickups", 5.35, 2.03, 1.93, pickup, {roadShape: "pickupSingle", cabRear: 50, doorsPerSide: 1, sideWindows: 1, bodyColor: "#a9242c"});
add("pickup-crew", "Pickup · crew cab", "Trucks · pickups", 5.90, 2.03, 1.93, pickup, {bodyColor: "#8d969d"});
add("pickup-heavy", "Heavy-duty pickup · dual rear wheels", "Trucks · pickups", 6.65, 2.03, 2.02, pickup, {roadShape: "pickupHeavy", dualRear: true, wheelRadius: 0.42, cabRear: 56, tireWidth: 0.235, bodyColor: "#263a55"});
add("pickup-offroad", "Off-road pickup", "Trucks · pickups", 5.70, 2.06, 2.08, pickup, {roadShape: "pickupOffroad", clearance: 0.43, wheelRadius: 0.47, tireWidth: .32, track: 96, bodyColor: "#b77e37"});
const van = {...truck, dualRear: false, wheelRadius: 0.35, tireWidth: .235, cabHeight: 100, roughness: .32};
add("panel-van", "Panel delivery van", "Trucks · vans", 5.95, 2.04, 2.65, van, {roadShape: "panelVan", cabFront: 10, cabRear: 34, cabHeight: 87, wheelbase: 62, bodyColor: "#e8ebec"});
add("passenger-van", "Passenger minibus", "Trucks · vans", 6.10, 2.05, 2.60, van, {roadShape: "minibus", cargoStyle: "none", cabFront: 8, cabRear: 97, windshieldRake: 12, rearRake: 0, sideWindows: 5, doorsPerSide: 1, bodyColor: "#b9c0c5"});
add("ambulance", "Box ambulance", "Trucks · service", 6.75, 2.20, 2.85, truck, {roadShape: "vanCab", cabRear: 33, cabHeight: 86, wheelbase: 58, cargoStyle: "ambulance", lightbar: true, sideStripe: true, bodyColor: "#f0f1ee", cargoColor: "#f0f1ee", trimColor: "#c2371f", wheelRadius: 0.36, tireWidth: .21});
add("box-light", "Light box truck", "Trucks · delivery & freight", 6.40, 2.20, 3.15, truck, {roadShape: "cabover", cabRear: 31, cabFront: 7, cabHeight: 72, wheelbase: 55, wheelRadius: 0.39, tireWidth: .215, cargoColor: "#e9ebea"});
add("box-heavy", "Rigid box truck · 6×2", "Trucks · delivery & freight", 10.0, 2.50, 3.80, truck, {roadShape: "cabover", cabRear: 25, cabFront: 4, cabHeight: 78, axles: 3, wheelbase: 54, bodyColor: "#2c5a8c", cargoColor: "#e6e9ea"});
add("flatbed", "Flatbed truck · 6×4", "Trucks · construction", 8.60, 2.50, 2.98, truck, {roadShape: "cabover", cabRear: 29, cabHeight: 100, axles: 3, cargoStyle: "flatbed", wheelbase: 53, bodyColor: "#d9dcdc", cargoColor: "#39434d"});
add("dump", "Tipper / dump truck · 6×4", "Trucks · construction", 8.0, 2.50, 3.25, truck, {roadShape: "cabover", cabRear: 31, cabHeight: 91, axles: 3, cargoStyle: "dump", cargoLevel: 84, wheelbase: 50, bodyColor: "#cc9b32", cargoColor: "#b78428"});
add("dump-four", "Heavy tipper · 8×4", "Trucks · construction", 9.6, 2.55, 3.40, truck, {roadShape: "cabover", cabRear: 26, cabHeight: 87, axles: 4, cargoStyle: "dump", cargoLevel: 86, wheelbase: 60, bodyColor: "#a74832", cargoColor: "#8f9599"});
add("tanker", "Rigid tanker · 6×4", "Trucks · delivery & freight", 9.2, 2.50, 3.40, truck, {roadShape: "cabover", cabRear: 27, cabHeight: 87, axles: 3, cargoStyle: "tanker", cargoLevel: 94, wheelbase: 54, bodyColor: "#e4e7e8", cargoColor: "#b9c1c7"});
add("tractor-us", "Long-hood tractor · 6×4", "Trucks · tractors", 7.9, 2.50, 3.85, truck, {roadShape: "longHood", cabFront: 28, cabRear: 63, axles: 3, cargoStyle: "fifthwheel", cabHeight: 100, wheelbase: 66, windshieldRake: 12, bodyColor: "#2f5f94"});
add("tractor-eu", "Cab-over tractor · 4×2", "Trucks · tractors", 5.95, 2.50, 3.75, truck, {roadShape: "sleeper", cabFront: 5, cabRear: 49, cargoStyle: "fifthwheel", cabHeight: 100, wheelbase: 62, windshieldRake: 6, bodyColor: "#ae3734"});
add("fire", "Fire engine", "Trucks · service", 8.35, 2.50, 3.20, truck, {roadShape: "crewCab", cabRear: 39, cargoStyle: "fire", cargoLevel: 93, cabHeight: 91, wheelbase: 54, lightbar: true, sideStripe: true, roofRack: true, bodyColor: "#b31f22", cargoColor: "#b31f22", trimColor: "#e8d44a", wheelRadius: .5});
add("refuse", "Refuse collection truck", "Trucks · service", 9.3, 2.50, 3.45, truck, {roadShape: "cabover", cabRear: 27, cabHeight: 86, axles: 3, cargoStyle: "compactor", wheelbase: 47, bodyColor: "#edeae0", cargoColor: "#3f7350"});
add("city-bus", "City bus · 12 m", "Trucks · buses & coaches", 12.0, 2.55, 3.15, truck, {roadShape: "cityBus", cargoStyle: "none", cabFront: 3, cabRear: 98, cabHeight: 100, windshieldRake: 3, rearRake: 0, sideWindows: 9, doorsPerSide: 3, wheelbase: 58, wheelRadius: 0.48, bodyColor: "#ac3d38", roofWidth: 98, roughness: .3});
add("coach", "Touring coach · 13 m", "Trucks · buses & coaches", 13.0, 2.55, 3.75, truck, {roadShape: "coach", cargoStyle: "none", cabFront: 4, cabRear: 98, cabHeight: 100, windshieldRake: 10, rearRake: 5, sideWindows: 8, doorsPerSide: 1, wheelbase: 61, axles: 3, dualRear: false, beltLevel: 53, bodyColor: "#dce1e4", roofWidth: 95, roughness: .28});
export const ROAD_PRESETS = items;
