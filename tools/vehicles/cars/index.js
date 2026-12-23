// All styled road bodies. The key is the "roadShape" value of a preset and of a saved recipe, so do not change a key.
import {cityBus, coach} from "./buses.js";
import {city, electricHatch, executive, fastback, hatch, sedan, wagon} from "./low.js";
import {minibus, panelVan, pickup, pickupHeavy, pickupOffroad, pickupSingle, vanCab} from "./pickups.js";
import {coupe, muscle, supercar} from "./sports.js";
import {crossover, largeSuv, minivan, offroad, suv} from "./tall.js";
import {cabover, crewCab, longHood, sleeper} from "./trucks.js";

export const CARS = {city, hatch, electricHatch, sedan, executive, fastback, wagon, coupe, supercar, muscle, crossover, suv, largeSuv, offroad, minivan,
    pickupSingle, pickup, pickupHeavy, pickupOffroad, panelVan, minibus, vanCab, cabover, sleeper, crewCab, longHood, cityBus, coach};
