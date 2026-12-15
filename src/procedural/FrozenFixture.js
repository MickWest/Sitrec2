import {readVehicleRecipe} from "../../tools/vehicles/recipe.js";
import {isFixture} from "../../tools/vehicles/fixtureParameters.js";
import {buildLightFixture} from "../../tools/vehicles/lightFixture.js";

// Only Sitrec fixture exports have this mount and recipe. Keep the baked
// body, including the GLB's original materials and thermal metadata.
export function restoreFrozenFixture(asset, root) {
    let recipe;
    try {
        recipe = readVehicleRecipe(root.userData.sitrecVehicleRecipe);
    } catch {
        // An unknown revision can still use the standard glTF light.
        return asset;
    }
    if (!isFixture(recipe.parameters)) return asset;
    const {updateFixture,fixtureLens} = buildLightFixture(recipe.parameters,root);
    return {...asset, updateFixture, fixtureLens, recipe};
}
