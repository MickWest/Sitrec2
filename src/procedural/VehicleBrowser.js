import {airlineName, airlineOptions, airlinePaint, isAirline} from "../../tools/vehicles/airlineLiveries.js";
import {showPerformance} from "../../tools/vehicles/performanceDisplay.js";
import {PRESETS} from "../../tools/vehicles/vehicleParameters.js";
import {createPresetGallery, modelThumbnail} from "../../tools/vehicles/presetGallery.js";
import galleryCss from "../../tools/vehicles/presetGallery.css?raw";
import {createVehicleRecipe, readVehicleRecipe} from "../../tools/vehicles/recipe.js";
import {createVehiclePreview} from "../../tools/vehicles/preview.js";
import {deleteMyVehicle, listMyVehicles, readVehiclePreferences, saveMyVehicle, saveVehiclePreferences} from "./VehicleLibrary";
import {createVehicleFilter, populateVehicleFilters} from "../../tools/vehicles/catalog.js";
import {downloadVehicleRecipe, readVehicleRecipeFile} from "../../tools/vehicles/files.js";
import css from "./VehicleBrowser.css?raw";

let activeDialog;

export async function openVehicleBrowserDialog({initialRecipe,edit=false,isAlive=()=>true,onApply}) {
    if (!isAlive()) return {dispose() {}};
    activeDialog?.dispose();
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "position:fixed;inset:0;margin:0;padding:0;width:100vw;height:100dvh;max-width:none;max-height:none;border:0;background:#101923;color:#dbe4ef;z-index:100000;";
    dialog.setAttribute("aria-label","Custom Object Designer");
    const host = document.createElement("div"); dialog.append(host);
    const shadow = host.attachShadow({mode:"open"});
    const style = document.createElement("style"); style.textContent = galleryCss + css;
    const shell = document.createElement("div"); shell.className = "shell";
    shell.innerHTML = `
        <header><div><h1>Custom Object Designer</h1><p>Expand a family to see its models. Select a model to preview or customize it.</p></div><button id="close">Cancel ×</button></header>
        <section id="browser">
            <div class="catalog">
                <div class="filters">
                    <input id="search" type="search" autocomplete="off" aria-label="Search objects" placeholder="Search objects, manufacturer or role…">
                    <select id="kind" aria-label="Object type"></select>
                    <select id="collection" aria-label="Collection"><option value="all">All presets</option><option value="favorites">Favorites</option><option value="recent">Recently used</option><option value="mine">My models</option></select>
                    <select id="region" aria-label="Region"></select>
                </div>
                <div class="catalog-meta"><span id="count" role="status"></span><div><button id="clear" hidden>Clear filters</button> <button id="import">Import design…</button></div></div>
                <input type="file" id="importFile" accept=".json,application/json" hidden>
                <div id="tiles" aria-label="Object presets"></div>
            </div>
            <aside>
                <div id="preview" aria-label="Selected object. Drag to orbit and scroll to zoom."><span class="gesture">Drag to orbit · scroll to zoom</span></div>
                <div class="selection">
                    <span id="category" class="eyebrow"></span><h2 id="name"></h2>
                    <p id="description"></p><a id="reference" target="_blank" rel="noopener noreferrer">Model reference ↗</a>
                    <div id="dimensions"></div>
                    <label id="paintRow" hidden>Airline livery <select id="airline" aria-label="Airline livery"></select></label>
                    <div id="specs"></div>
                    <div class="actions"><button id="edit">Customize…</button><button id="apply" class="primary">Use this object</button></div>
                    <div class="actions secondary"><button id="favorite">☆ Favorite</button><button id="save">Save to My models</button><button id="export">Export design</button><button id="delete" hidden>Delete saved copy</button></div>
                    <p class="hint">Saved copies stay in this browser. Applied designs are saved in the sitch.</p>
                </div>
            </aside>
        </section>
        <div id="editor" hidden></div><div id="notice" role="status" hidden></div>`;
    shadow.append(style,shell); document.body.append(dialog);
    const $ = id => shadow.getElementById(id);
    populateVehicleFilters($("kind"),$("region"));
    $("airline").add(new Option("Original paint",""));
    for (const [id,name] of Object.entries(airlineOptions)) $("airline").add(new Option(name,id));
    $("airline").onchange = () => {
        const key = $("airline").value, original = selected.recipe;
        const name = airlineName(original.name,key,original.parameters.livery);
        const repainted = key ? createVehicleRecipe({...original.parameters,...airlinePaint(key)},name,original.presetId) : original;
        try {
            preview.set(repainted,{keepView:true});
            recipe = repainted; $("name").textContent = recipe.name;
        } catch (e) {notice(e.message);}
    };
    let disposed = false, selected, recipe, preview, editor, editorRequest = 0, myModels = [];
    const preferences = readVehiclePreferences();
    const presetBase = new URL("tools/vehicles/", document.baseURI);
    const presets = PRESETS.map(p => ({...p,key:p.id,recipe:createVehicleRecipe(p.parameters,p.name,p.id),
        thumbnail:modelThumbnail(p.id,presetBase)}));
    const alive = () => !disposed && isAlive();
    function notice(message) {if (disposed) return; $("notice").textContent = message; $("notice").hidden = !message;}
    function savePreferences() {try {saveVehiclePreferences(preferences);} catch {notice("Browser preferences could not be saved. You can still use and export designs.");}}
    function entries() {return [...presets,...myModels.map(m => ({key:`mine:${m.id}`,savedId:m.id,name:m.recipe.name,recipe:m.recipe,
        vehicleType:m.recipe.parameters.vehicleType || "aircraft",category:"My models",thumbnail:m.thumbnail}))];}
    const gallery = createPresetGallery($("tiles"), {selection:()=>selected?.key, onSelect:select, onApply:apply});
    function renderTiles(reset=false) {
        const collection = $("collection").value;
        const matchesVehicle = createVehicleFilter({query:$("search").value,kind:$("kind").value,region:$("region").value});
        const matches = entries().filter(p => matchesVehicle(p) &&
            (collection === "mine" ? p.savedId : collection === "favorites" ? preferences.favorites.includes(p.key) :
                collection === "recent" ? preferences.recent.includes(p.key) : !p.savedId));
        if (collection === "recent") matches.sort((a,b) => preferences.recent.indexOf(a.key) - preferences.recent.indexOf(b.key));
        const emptyText = collection === "mine" && !myModels.length
            ? "Your saved designs will appear here. Customize a preset, then save it to My models." : undefined;
        $("count").textContent = gallery.render(matches,{reset, group:collection==="all", emptyText});
        $("clear").hidden = !$("search").value && !$("kind").value && !$("region").value && collection === "all";
    }
    function select(item) {
        try {
            const next = readVehicleRecipe(item.recipe);
            if (!preview) preview = createVehiclePreview($("preview"));
            const size = preview.set(next);
            selected = item; recipe = next;
            $("dimensions").textContent = size ? `${size.z.toFixed(2)} m long  ·  ${size.x.toFixed(2)} m wide  ·  ${size.y.toFixed(2)} m high` : "";
            $("paintRow").hidden = !(next.parameters.vehicleType === "aircraft" && next.parameters.bodyStyle === "transport" && next.parameters.windows);
            $("airline").value = isAirline(next.parameters.livery) ? next.parameters.livery : "";
            $("name").textContent = recipe.name; $("category").textContent = item.category || "Custom design";
            const original = presets.find(p => p.id === recipe.presetId);
            const reference = item.reference ?? original?.reference;
            showPerformance($("specs"),original?.performance);
            $("description").textContent = reference?.description || item.description || "";
            $("reference").hidden = !reference?.source;
            if (reference?.source) $("reference").href = new URL(reference.source, presetBase).href;
            else $("reference").removeAttribute("href");
            $("favorite").textContent = preferences.favorites.includes(item.key) ? "★ Favorited" : "☆ Favorite";
            $("favorite").disabled = !item.key; $("delete").hidden = !item.savedId;
            gallery.markSelection();
        } catch (e) {notice(e.message);}
    }
    function apply(value = recipe) {
        if (!alive() || !value) return;
        try {
            onApply(readVehicleRecipe(value),{preserveObjectSettings:selected?.currentObject === true});
            if (selected?.key) {preferences.recent = [selected.key,...preferences.recent.filter(id => id !== selected.key)].slice(0,24); savePreferences();}
            dispose();
        } catch (e) {notice(e.message);}
    }
    async function save(value = recipe, thumbnail) {
        if (!alive() || !value) return;
        // Use the same selected-model renderer to capture custom thumbnails.
        if (!thumbnail) {
            if (!preview) preview = createVehiclePreview($("preview"));
            preview.set(value); thumbnail = preview.thumbnail();
        }
        const record = await saveMyVehicle(value,thumbnail);
        myModels = [record,...myModels];
        if (alive()) {renderTiles(); notice(`Saved “${value.name}” to My models.`);}
        return record;
    }
    async function customize() {
        const request = ++editorRequest;
        $("edit").disabled = true; notice("Loading editor…");
        try {
            const {mountEmbeddedVehicleEditor} = await import(/* webpackChunkName: "vehicle-editor" */ "./VehicleEditor");
            if (!alive() || request !== editorRequest) return;
            preview?.dispose(); preview = undefined;
            $("browser").hidden = true; $("editor").hidden = false;
            editor = mountEmbeddedVehicleEditor($("editor"),{recipe,onApply:apply,onSave:save,onCancel:dispose,onBack:draft => {
                editor.dispose(); editor = undefined; $("editor").hidden = true; $("browser").hidden = false;
                const source = draft.presetId === recipe.presetId ? selected : presets.find(p => p.id === draft.presetId);
                select({...source,recipe:draft,name:draft.name}); notice("");
            }});
            notice("");
        } catch (e) {
            $("editor").hidden = true; $("browser").hidden = false; notice(e.message);
        } finally {if (!disposed) $("edit").disabled = false;}
    }
    function dispose() {
        if (disposed) return;
        disposed = true; editorRequest++; gallery.dispose(); preview?.dispose(); editor?.dispose();
        dialog.close(); dialog.remove(); if (activeDialog === api) activeDialog = undefined;
        previousFocus?.focus?.();
    }
    const api = {dispose}; activeDialog = api;
    dialog.addEventListener("cancel",event => {event.preventDefault(); dispose();});
    // Do not let Sitrec's scene shortcuts consume typing or slider keys.
    dialog.addEventListener("keydown",event => event.stopPropagation());
    $("close").onclick = dispose;
    const filters = ["search","kind","collection","region"];
    function refresh() {
        renderTiles(true);
    }
    for (const id of filters) $(id).addEventListener(id === "search" ? "input" : "change",refresh);
    $("clear").onclick = () => {
        for (const id of filters) $(id).value = id === "collection" ? "all" : "";
        refresh(); $("search").focus();
    };
    $("apply").onclick = () => apply(); $("edit").onclick = customize;
    $("save").onclick = () => save().catch(e => notice(e.message));
    $("favorite").onclick = () => {
        const key = selected?.key; if (!key) return;
        preferences.favorites = preferences.favorites.includes(key) ? preferences.favorites.filter(id => id !== key) : [...preferences.favorites,key];
        savePreferences(); renderTiles();
        $("favorite").textContent = preferences.favorites.includes(key) ? "★ Favorited" : "☆ Favorite";
    };
    $("delete").onclick = async () => {
        const id = selected?.savedId; if (!id) return;
        try {
            await deleteMyVehicle(id); myModels = myModels.filter(item => item.id !== id);
            if (alive()) {
                if (selected?.savedId === id) {selected = {...selected,key:null,savedId:null}; select(selected);}
                renderTiles(); notice("Saved copy deleted. The current sitch model is unchanged.");
            }
        } catch (e) {notice(e.message);}
    };
    $("export").onclick = () => {
        if (!recipe) return;
        downloadVehicleRecipe(recipe);
    };
    $("import").onclick = () => $("importFile").click();
    $("importFile").onchange = async () => {
        const file = $("importFile").files[0]; $("importFile").value = ""; if (!file) return;
        try {
            const imported = await readVehicleRecipeFile(file);
            if (alive()) select({recipe:imported,name:imported.name,category:"Imported design"});
        } catch (e) {notice(e.message);}
    };
    dialog.showModal(); renderTiles();
    select(initialRecipe ? {recipe:initialRecipe,name:initialRecipe.name,category:"Current object",currentObject:true} : presets[0]);
    if (!recipe) select(presets[0]);
    listMyVehicles().then(records => {if (alive()) {myModels = records; renderTiles();}}).catch(e => notice(`My models unavailable: ${e.message}`));
    if (edit && recipe) customize(); else $("search").focus();
    return api;
}
