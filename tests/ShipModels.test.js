import {Vector3} from "three";
import {createVehicleFilter} from "../tools/vehicles/catalog";
import {generateVehicle} from "../tools/vehicles/generator";
import {createVehicleRecipe, readVehicleRecipe} from "../tools/vehicles/recipe";
import {disposeVehicle} from "../tools/vehicles/vehicle";
import {PRESETS, readParameterFile} from "../tools/vehicles/vehicleParameters";

const ships = PRESETS.filter(createVehicleFilter({kind: "ship"}));

test("finds the destroyer by ship name and separates Navy and civilian ships", () => {
    expect(ships.filter(createVehicleFilter({query: "John Finn", region: "US"})).map(p => p.id)).toEqual(["ship-burke"]);
    expect(ships.filter(createVehicleFilter({region: "civil"}))).toHaveLength(3);
});

test.each(ships.map(ship => [ship.id, ship]))("%s preserves waterline, dimensions and recipe on reload", (_, ship) => {
    const recipe = createVehicleRecipe(ship.parameters, ship.name, ship.id);
    expect(readParameterFile(recipe).parameters).toEqual(ship.parameters);
    const model = generateVehicle(readVehicleRecipe(JSON.parse(JSON.stringify(recipe))));
    expect(model.recipe.generatorRevision).toBe(8);
    expect(model.stats.size.x).toBeCloseTo(ship.parameters.beam, 3);
    expect(model.stats.size.z).toBeCloseTo(ship.parameters.length, 3);
    expect(model.bounds.min.y).toBeCloseTo(-ship.parameters.draft, 3);
    if (ship.id === "ship-burke") {
        const landing = model.root.getObjectByName("Landing circle").getWorldPosition(new Vector3());
        expect(landing.z).toBeCloseTo(-55, 0);
        expect(landing.y).toBeCloseTo(4, 1);
    }
    disposeVehicle(model.root);
});
