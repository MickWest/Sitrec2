/** @jest-environment jsdom */
import GUI, {Controller} from "../src/js/lil-gui.esm";
import {guiRootCount} from "../src/GUIRootRegistry";
import {markSitchDirty} from "../src/Globals";
import {geometryNames, materialNames, readObjectDesign} from "../src/ObjectDesign";
import {importDesign, objectCatalog, portableDesign} from "../src/procedural/ObjectCatalog";
import {createObjectPreview} from "../src/procedural/ObjectPreview";
import {openVehicleBrowserDialog} from "../src/procedural/VehicleBrowser";
import {mountEmbeddedVehicleEditor} from "../src/procedural/VehicleEditor";
import {listMyVehicles, saveMyVehicle} from "../src/procedural/VehicleLibrary";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";

jest.mock("../tools/vehicles/presetGallery.css?raw", () => "", {virtual:true});
jest.mock("../src/procedural/VehicleBrowser.css?raw", () => "", {virtual:true});
jest.mock("../src/Globals", () => ({FileManager:{list:{}}, setRenderOne:jest.fn(), markSitchDirty:jest.fn()}));
jest.mock("../src/ModelLoader", () => ({modelFilenameLengthM: () => 0}));
jest.mock("../src/i18n", () => ({t:(key, options) => options?.defaultValue ?? key}));
jest.mock("../src/procedural/ObjectPreview", () => ({createObjectPreview:jest.fn()}));
jest.mock("../src/procedural/VehicleEditor", () => ({mountEmbeddedVehicleEditor:jest.fn(() => ({dispose() {}}))}));
jest.mock("../src/procedural/VehicleLibrary", () => ({
    listMyVehicles:jest.fn(), saveMyVehicle:jest.fn(), saveVehiclePreferences:jest.fn(),
    readVehiclePreferences:() => ({favorites:[],recent:[]}),
}));
jest.mock("../tools/vehicles/vehicleParameters.js", () => {
    const actual = jest.requireActual("../tools/vehicles/vehicleParameters.js");
    const ids = ["ship-ferry", "737", "737-300", "737-max-7", "737-max-8", "legacy-pa28"];
    const presets = ids.map(id => actual.PRESETS.find(item => item.id === id));
    // Keep the real catalog order for the family-switching test.
    return {...actual, PRESETS:[...presets, ...actual.PRESETS.filter(item => item.id.startsWith("757-"))]};
});

// Use the real catalog, dialog and lil-gui controls. Only the WebGL preview,
// browser storage and APIs missing from jsdom need stand-ins.
window.matchMedia ??= () => ({matches:false, addListener() {}, removeListener() {}});
global.ResizeObserver ??= class {observe() {} disconnect() {}};
HTMLDialogElement.prototype.showModal ??= function () {this.open = true;};
HTMLDialogElement.prototype.close ??= function () {this.open = false;};
GUI.prototype.tooltip ??= Controller.prototype.tooltip ??= function () {return this;};

const models = {"PA-28-181":{file:"data/models/PA28.glb"}};
const size = {x:1,y:1,z:1};
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
let preview, dialog, root, original, onApply;

const $ = selector => root.querySelector(selector);
function edit(selector, value) {
    const input = $(selector);
    if (input instanceof HTMLSelectElement) input.selectedIndex = value;
    else input.value = String(value);
    input.dispatchEvent(new Event("input", {bubbles:true}));
    input.dispatchEvent(new Event("change", {bubbles:true}));
}
async function open() {
    dialog = await openVehicleBrowserDialog({initialDesign:original, models, object:{id:"test"}, onApply});
    root = document.querySelector('dialog[aria-label="Object Designer"]').firstElementChild.shadowRoot;
    await settle();
    expect($("#previewState").textContent).toBe("");
}

function showDesigns() {
    const tiles = $("#tiles");
    Object.defineProperty(tiles, "clientWidth", {value:640});
    tiles.style.gridTemplateColumns = "200px 200px 200px";
    $('[data-section="procedural"]').click();
}

beforeEach(() => {
    jest.clearAllMocks();
    onApply = jest.fn();
    original = readObjectDesign({geometry:"box", width:8, height:3, depth:2});
    preview = {select:jest.fn().mockResolvedValue({size}), update:() => ({size}), dispose:jest.fn(), thumbnail:() => "snapshot"};
    createObjectPreview.mockReturnValue(preview);
    listMyVehicles.mockResolvedValue([]);
});
afterEach(() => {
    dialog?.dispose();
    expect(guiRootCount()).toBe(0);
    expect(document.querySelector("dialog")).toBeNull();
    expect(markSitchDirty).not.toHaveBeenCalled();
});

test("shape, surface, transform and thermal edits are detached until one Apply", async () => {
    const before = JSON.stringify(original);
    await open();
    $('[data-section="geometry"]').click();
    expect(root.querySelectorAll("#tiles .tile")).toHaveLength(16);
    $('[data-key="geometry:sphere"]').click();
    await settle();
    edit("#mainControls input", 6.23);
    $('[data-page="material"]').click();
    edit("#materialControls select", 2);
    $('[data-page="transform"]').click();
    edit("#transformControls input", 23);
    $('[data-page="thermal"]').click();
    edit("#thermalControls select", 1);
    edit("#thermalControls input", 344);
    expect(guiRootCount()).toBe(1);
    expect(JSON.stringify(original)).toBe(before);
    expect(onApply).not.toHaveBeenCalled();
    $("#apply").click();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0]).toMatchObject({
        source:{kind:"geometry",shape:"sphere",parameters:{radius:6.23}}, material:{type:"phong"},
        transform:{lengthM:23}, thermal:{mode:"uniform",temperatureK:344},
    });
    expect(preview.dispose).toHaveBeenCalledTimes(1);
    expect(document.querySelector("dialog")).toBeNull();
});

test("the designer opens on the common designs, and a search looks through every type", async () => {
    await open();
    expect($('[data-section="procedural"]').getAttribute("aria-pressed")).toBe("true");
    expect($("#kind").value).toBe("common");
    expect($("#name").textContent).toBe("Box");
    expect([...root.querySelectorAll("#tiles .tile")].map(tile => tile.dataset.key)).toEqual(["geometry:sphere", "geometry:box"]);
    $("#search").value = "ferry";
    $("#search").dispatchEvent(new Event("input", {bubbles:true}));
    expect($("#kind").value).toBe("");
    expect($('[data-key="ship-ferry"]')).not.toBeNull();
});

test("Current object discards the draft and Cancel cannot apply an edit", async () => {
    await open();
    edit("#mainControls input", 44);
    $("#current").click();
    await settle();
    expect(Number($("#mainControls input").value)).toBe(8);
    $("#close").click();
    expect(onApply).not.toHaveBeenCalled();
    expect(original.source.parameters.width).toBe(8);
});

test("opening a family previews its first visible variant without applying it", async () => {
    await open();
    showDesigns();
    const family = $(".family");
    family.click();
    await settle();
    expect($("#variants [data-key]").getAttribute("aria-pressed")).toBe("true");
    expect($("#name").textContent).toBe(PRESETS[1].name);
    expect(preview.select.mock.calls.at(-1)[0].source.recipe.presetId).toBe("737");

    $('#variants [data-key="737-300"]').click();
    await settle();
    $("#variants h3 button").click();
    expect($("#name").textContent).toBe(PRESETS[2].name);
    expect($("#variants")).toBeNull();
    family.click();
    await settle();
    expect($("#name").textContent).toBe(PRESETS[1].name);
    family.click();
    expect($("#variants")).toBeNull();

    edit("#search", "737 MAX");
    $(".family").click();
    await settle();
    expect($("#variants [aria-pressed=true]").dataset.key).toBe("737-max-7");
    expect(onApply).not.toHaveBeenCalled();
    $("#apply").click();
    expect(onApply.mock.calls[0][0].source.recipe.presetId).toBe("737-max-7");
});

test("thumbnails load from the application entry, not from the build's own asset tree", async () => {
    // Production serves each build's bundles from builds/<id>/. That tree holds no
    // tools/vehicles/, so a thumbnail URL inside it is a 404.
    window.__SITREC_ASSET_BASE__ = "https://example.org/sitrec/builds/shipped-1/";
    window.__SITREC_APP_BASE__ = "https://example.org/sitrec/";
    try {
        await open();
        showDesigns();
        const images = [...root.querySelectorAll(".family img")];
        expect(images.length).toBeGreaterThan(0);
        for (const image of images) {
            expect(image.src.startsWith("https://example.org/sitrec/tools/vehicles/thumbnails/")).toBe(true);
        }
    } finally {
        delete window.__SITREC_ASSET_BASE__;
        delete window.__SITREC_APP_BASE__;
    }
});

test("switching to Boeing 757 selects and previews the 757-200 with original tips", async () => {
    await open();
    showDesigns();
    const family = name => [...root.querySelectorAll(".family")].find(tile => tile.querySelector("strong").textContent === name);
    family("Boeing 737").click();
    await settle();
    family("Boeing 757").querySelector("img").click();
    await settle();

    expect(family("Boeing 737").getAttribute("aria-expanded")).toBe("false");
    expect($("#variants [data-key]").dataset.key).toBe("757-200");
    expect($("#variants [aria-pressed=true]").dataset.key).toBe("757-200");
    expect($("#name").textContent).toBe("757-200 · original tips");
    expect(preview.select.mock.calls.at(-1)[0].source.recipe.presetId).toBe("757-200");
    expect(onApply).not.toHaveBeenCalled();
    $("#apply").click();
    expect(onApply.mock.calls[0][0].source.recipe.presetId).toBe("757-200");
});

test("model details show the file and leave size controls in Size and rotation", async () => {
    original = readObjectDesign({model:"PA-28-181",modelLengthSI:12});
    await open();
    expect($("#description").textContent).toContain("PA28.glb");
    expect($("#mainControls .lil-gui")).toBeNull();
    $('[data-page="transform"]').click();
    expect(Number($("#transformControls input").value)).toBe(12);
});

test("A/B keeps the original and edited draft separate until Apply", async () => {
    original = readObjectDesign({model:"PA-28-181",modelLengthSI:12});
    await open();
    expect($("#compare").hidden).toBe(false);
    $("#compareDesign").click();
    await settle();
    expect(preview.select.mock.calls.at(-1)[2]).toBe("compare");
    expect($("#edit").hidden).toBe(false);
    $('[data-page="transform"]').click();
    edit("#transformControls input", 9);
    $("#compareModel").click();
    await settle();
    expect(Number($("#transformControls input").value)).toBe(12);
    expect($("#mainTab").textContent).toBe("Model");
    $("#compareDesign").click();
    await settle();
    expect(Number($("#transformControls input").value)).toBe(9);
    expect(onApply).not.toHaveBeenCalled();
    $("#apply").click();
    expect(onApply.mock.calls[0][0]).toMatchObject({
        source:{kind:"procedural",recipe:{presetId:"legacy-pa28"}},transform:{lengthM:9},
    });
});

test("a late model cannot replace a newer shape or open the editor for a cancelled double-click", async () => {
    await open();
    let finish;
    preview.select.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
    $('[data-section="model"]').click();
    const model = $('[data-key="model:PA-28-181"]');
    model.click();
    model.dispatchEvent(new MouseEvent("dblclick"));
    const signal = preview.select.mock.calls.at(-1)[1];
    expect($("#apply").disabled).toBe(true);
    $('[data-section="geometry"]').click();
    $('[data-key="geometry:cone"]').click();
    expect(signal.aborted).toBe(true);
    finish({size});
    await settle();
    expect(onApply).not.toHaveBeenCalled();
    expect(mountEmbeddedVehicleEditor).not.toHaveBeenCalled();
    $("#apply").click();
    expect(onApply.mock.calls[0][0].source.shape).toBe("cone");
});

test("a previous My models recipe and a new saved object both open in the same picker", async () => {
    const preset = PRESETS[0];
    const recipe = createVehicleRecipe(preset.parameters, "My ferry", preset.id);
    listMyVehicles.mockResolvedValue([{id:"old",recipe}]);
    saveMyVehicle.mockImplementation(async objectDesign => ({id:"next",objectDesign}));
    await open();
    $("#save").click();
    await settle();
    expect(saveMyVehicle).toHaveBeenCalledWith(original,"snapshot");
    $("#collection").value = "mine";
    $("#collection").dispatchEvent(new Event("change"));
    expect($('[data-key="mine:next"] strong').textContent).toBe("Box");
    $('[data-key="mine:old"]').click();
    await settle();
    expect($("#edit").hidden).toBe(false);
    $("#apply").click();
    expect(onApply.mock.calls[0][0].source).toMatchObject({kind:"procedural",recipe});
});

test("clicking the active shape keeps its dimensions and mesh detail", async () => {
    original = readObjectDesign({geometry:"sphere", radius:12, widthSegments:28});
    await open();
    $('[data-section="geometry"]').click();
    $('[data-key="geometry:sphere"]').click();
    await settle();
    expect($("#dimensions").textContent).toBe("24 m diameter");
    $("#apply").click();
    expect(onApply.mock.calls[0][0]).toEqual(original);
});

test("a failed preview can be retried, and Use this object waits for it", async () => {
    await open();
    preview.select.mockRejectedValueOnce(new Error("File unavailable"));
    $('[data-section="model"]').click();
    const tile = $('[data-key="model:PA-28-181"]');
    tile.click();
    await settle();
    expect($("#previewState").textContent).toContain("File unavailable");
    expect($("#apply").disabled).toBe(true);
    tile.click();
    await settle();
    $("#apply").click();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].source).toEqual({kind:"model",name:"PA-28-181"});
});

test("a double click opens the Customize page once the preview is ready, and applies nothing", async () => {
    await open();
    showDesigns();
    const tile = $('[data-key="ship-ferry"]');
    tile.click();
    tile.dispatchEvent(new MouseEvent("dblclick"));
    expect(mountEmbeddedVehicleEditor).not.toHaveBeenCalled();
    await settle(); await settle();
    expect(mountEmbeddedVehicleEditor).toHaveBeenCalledTimes(1);
    expect(mountEmbeddedVehicleEditor.mock.calls[0][1].recipe.presetId).toBe("ship-ferry");
    expect(onApply).not.toHaveBeenCalled();
});

const file = objectDesign => JSON.parse(JSON.stringify({format:"sitrec-object-design", objectDesign}));

test("portable settings round trip every geometry and material", () => {
    for (const [index, geometry] of geometryNames.entries()) {
        const material = materialNames[index % materialNames.length];
        const design = readObjectDesign({geometry,material,rotateY:75,thermal:{mode:"uniform",temperatureK:355}});
        expect(importDesign(file(portableDesign(design)), [], original)).toEqual(design);
    }
});

test("imports require registered assets and reject unsafe mesh and reflection resolutions", () => {
    const imports = {...models,"drift.glb":{file:"drift.glb"},"past.ply":{file:"past.ply"}};
    const catalog = objectCatalog(imports, {"drift.glb":{}}, [], "https://example.org/tools/vehicles/");
    expect(catalog.filter(x => x.section === "model").map(x => x.name)).toEqual(["PA-28-181","drift.glb"]);
    const imported = readObjectDesign({model:"drift.glb"});
    expect(importDesign(file(imported), catalog, original)).toEqual(imported);
    expect(() => importDesign(file(imported), [], original)).toThrow(/Drop the file/);
    expect(() => importDesign(file({}), [], original)).toThrow(/Missing/);
    const shape = readObjectDesign({geometry:"icosahedron",material:"envMap"});
    shape.source.parameters.detail = 1000;
    expect(() => importDesign(file(shape), [], original)).toThrow(/detail/);
    shape.source.parameters.detail = 1;
    shape.material.parameters.envMapResolution = 100000;
    expect(() => importDesign(file(shape), [], original)).toThrow(/envMapResolution/);
});

test("exported frozen designs retain their recipe without a reference to another sitch's GLB", () => {
    const preset = PRESETS[0];
    const recipe = createVehicleRecipe(preset.parameters, "Saved ferry", preset.id);
    const original = readObjectDesign({proceduralModel:{mode:"frozen",file:"vessel.glb",recipe},modelLengthSI:79});
    const design = importDesign(file(portableDesign(original)),[],original);
    expect(design.source.mode).toBe("procedural");
    expect(design.source.file).toBeUndefined();
    expect(design.transform.lengthM).toBe(79);
    expect(design.source.recipe).toEqual(recipe);
    expect(original.source.file).toBe("vessel.glb");
    expect(importDesign(recipe,[],original).source.recipe).toEqual(recipe);
});
