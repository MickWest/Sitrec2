import {existsSync, readFileSync, readdirSync, statSync} from "node:fs";
import path from "node:path";
import {AIRFRAMES} from "../tools/vehicles/airframes/index.js";
import {CARS} from "../tools/vehicles/cars/index.js";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {generateDisplayVehicle, prepareVehicle} from "../tools/vehicles/generator.js";
import {AIRFRAME_FILES, CAR_FILES} from "../tools/vehicles/shapes.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";

const root = path.resolve(__dirname, ".."), isFile = file => existsSync(file) && statSync(file).isFile();
// Every file that these files bring with them. An import() is left out, because it loads later.
function staticImports(entries) {
    const found = new Set(), queue = [...entries];
    while (queue.length) {
        const file = queue.pop();
        if (found.has(file)) continue;
        found.add(file);
        if (!/\.[jt]s$/.test(file)) continue;
        const source = readFileSync(path.join(root, file), "utf8");
        for (const [, name] of source.matchAll(/^[ \t]*(?:import|export)\b(?:[^"'`;()]*?\bfrom)?\s*["'](\.[^"'?]+)["']/gm)) {
            const target = path.join(path.dirname(file), name);
            const real = [target, target + ".js", target + ".ts", target + "/index.js"].find(item => isFile(path.join(root, item)));
            if (real) queue.push(real);
        }
    }
    return [...found];
}
const isShape = file => /^tools\/vehicles\/((airframes|cars)\/(?!names\.js)|measuredAirframe|styledCar|truckBody|allShapes|personBodyData)/.test(file);

test("the app starts without the generator, the presets or any shape", () => {
    // Webpack puts every node file in the startup bundle.
    const nodes = readdirSync(path.join(root, "src/nodes")).filter(file => file.endsWith(".js")).map(file => "src/nodes/" + file);
    const startup = staticImports(["src/index.js", ...nodes]);
    expect(startup.length).toBeGreaterThan(300);
    expect(startup).toContain("tools/vehicles/airframes/names.js");
    expect(startup.filter(file => isShape(file) || /vehicles\/(generator|vehicle|aircraft|roadVehicle|designer|shapes|person|personBody|animal|bigfoot|vehicleParameters|\w+Presets)\.js$/.test(file))).toEqual([]);
});

test("the generator and the gallery start without any shape", () => {
    for (const entry of ["VehicleGenerator", "BuildingGenerator", "VehicleBrowser", "VehicleLoader"])
        expect([entry, staticImports([`src/procedural/${entry}.js`]).filter(isShape)]).toEqual([entry, []]);
});

test.each([["airframes", AIRFRAME_FILES, AIRFRAMES, key => key.toUpperCase()], ["cars", CAR_FILES, CARS, key => key]])("the file list of %s is complete", (folder, files, all, name) => {
    const keys = Object.entries(files).flatMap(([file, list]) => list.split(" ").map(key => {
        expect(require(`../tools/vehicles/${folder}/${file}.js`)[name(key)]).toBe(all[key]);
        return key;
    }));
    expect(keys.sort()).toEqual(Object.keys(all).sort());
});

test.each(["mil-f16c", "road-box-light", "ground-person"])("%s builds after its shape has loaded, and not before", async id => {
    const {parameters, name} = PRESETS.find(item => item.id === id), recipe = createVehicleRecipe({...parameters, meshQuality: 1}, name, id);
    expect(() => generateDisplayVehicle(recipe)).toThrow(/is not loaded/);
    await prepareVehicle(recipe);
    expect(generateDisplayVehicle(recipe).stats.triangles).toBeGreaterThan(1000);
});
