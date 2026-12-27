import {airlineName, airlineOptions, airlinePaint, isAirline} from "../../tools/vehicles/airlineLiveries.js";
import {showPerformance} from "../../tools/vehicles/performanceDisplay.js";
import {PRESETS, vehiclePerformance} from "../../tools/vehicles/vehicleParameters.js";
import {showReferenceRecord} from "../../tools/vehicles/presetReferences.js";
import {createPresetGallery} from "../../tools/vehicles/presetGallery.js";
import galleryCss from "../../tools/vehicles/presetGallery.css?raw";
import {createVehicleRecipe, readVehicleRecipe} from "../../tools/vehicles/recipe.js";
import {guiStylesheet} from "../js/lil-gui.esm";
import {FileManager} from "../Globals";
import {appEntryURL} from "../release/assetURL";
import {designName} from "../ObjectDesign";
import {copyDesign, importDesign, objectCatalog, portableDesign, savedEntry, selectDesign, sourceKey} from "./ObjectCatalog";
import {createObjectInspector} from "./ObjectInspector";
import {createObjectPreview} from "./ObjectPreview";
import {deleteMyVehicle, listMyVehicles, readVehiclePreferences, saveMyVehicle, saveVehiclePreferences} from "./VehicleLibrary";
import {createVehicleFilter, populateVehicleFilters} from "../../tools/vehicles/catalog.js";
import {downloadVehicleBlob} from "../../tools/vehicles/files.js";
import {vehicleFileStem} from "../../tools/vehicles/recipeFormat.js";
import css from "./VehicleBrowser.css?raw";

let activeDialog;

export async function openVehicleBrowserDialog({initialDesign,models,object,edit=false,isAlive=()=>true,onApply,onClose}) {
    if (!isAlive()) return {dispose() {}};
    activeDialog?.dispose();
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "position:fixed;inset:0;margin:0;padding:0;width:100vw;height:100dvh;max-width:none;max-height:none;overflow:hidden;border:0;background:#101923;color:#dbe4ef;z-index:100000;";
    dialog.setAttribute("aria-label","Object Designer");
    const host = document.createElement("div"); dialog.append(host);
    const shadow = host.attachShadow({mode:"open"});
    const style = document.createElement("style"); style.textContent = guiStylesheet + galleryCss + css;
    const shell = document.createElement("div"); shell.className = "shell";
    shell.innerHTML = `
        <header>
            <div class="heading"><h1>Object Designer</h1><span id="target"></span></div>
            <button id="close">Cancel ×</button>
        </header>
        <section id="browser">
            <div class="catalog">
                <div id="sections" class="tabs" role="group" aria-label="Catalog sections">
                    <button data-section="all">All</button><button data-section="geometry">Geometry</button>
                    <button data-section="model">Model</button><button data-section="procedural">Designs</button>
                </div>
                <div class="filters">
                    <input id="search" type="search" autocomplete="off" aria-label="Search objects" placeholder="Search objects…">
                    <select id="collection" aria-label="Collection"><option value="all">All presets</option><option value="favorites">Favorites</option><option value="recent">Recently used</option><option value="mine">My models</option></select>
                    <select id="kind" aria-label="Object type"></select>
                    <select id="region" aria-label="Region"></select>
                </div>
                <div class="catalog-meta"><span id="count" role="status"></span><div><button id="clear" hidden>Clear filters</button>
                    <button id="current">Current object</button> <button id="import">Import design…</button></div></div>
                <input type="file" id="importFile" accept=".json,application/json" hidden>
                <div id="tiles" aria-label="Object presets"></div>
            </div>
            <aside>
                <div id="preview" aria-label="Selected object. Drag to orbit and scroll to zoom.">
                    <div class="tabs" id="compare" role="group" aria-label="A/B comparison" hidden>
                        <select id="compareView" aria-label="Set comparison view">
                            <option value="" disabled selected>View…</option>
                            <option value="top">Top</option><option value="front">Front</option>
                            <option value="rear">Back</option><option value="side">Side</option>
                            <option value="perspective">Diagonal</option>
                        </select>
                        <button id="compareModel" title="Select the original GLB">A · Model</button>
                        <button id="compareDesign" title="Select the editable Legacy preset">B · Design</button>
                    </div>
                    <span class="gesture">Drag to orbit · scroll to zoom</span>
                    <div id="previewState" role="status" hidden></div>
                </div>
                <div class="selection">
                    <div><span id="category" class="eyebrow"></span><h2 id="name"></h2></div>
                    <button id="favorite"></button>
                    <div id="dimensions"></div>
                </div>
                <div id="settingTabs" class="tabs" role="group" aria-label="Object settings">
                    <button data-page="main" id="mainTab">Design</button>
                    <button data-page="transform">Size &amp; rotation</button>
                    <button data-page="material">Material</button>
                    <button data-page="thermal">Thermal</button>
                </div>
                <div id="settings">
                    <div data-page="main">
                        <p id="description"></p>
                        <details id="references" hidden></details>
                        <label id="paintRow" hidden>Airline livery <select id="airline" aria-label="Airline livery"></select></label>
                        <div id="specs"></div>
                        <div id="mainControls"></div>
                        <p id="sizeHint" class="hint"></p>
                    </div>
                    <div data-page="transform" hidden>
                        <div id="transformControls"></div>
                        <p class="hint">A length of 0 keeps the object's own dimensions. Other values scale the entire object along all axes.</p>
                    </div>
                    <div data-page="material" hidden>
                        <div id="materialControls"></div>
                        <p id="surfaceHint" class="hint"></p>
                    </div>
                    <div data-page="thermal" hidden>
                        <div id="thermalControls"></div>
                        <p class="hint">These settings affect the physical thermal image in Look View. The preview shows visible light.</p>
                    </div>
                </div>
                <div class="footer">
                    <div class="actions"><button id="edit">Customize…</button><button id="apply" class="primary">Use this object</button></div>
                    <div class="actions secondary"><button id="save">Save to My models</button><button id="export">Export design</button><button id="delete" hidden>Delete saved copy</button></div>
                </div>
            </aside>
        </section>
        <div id="editor" hidden></div><div id="notice" role="status" hidden></div>`;
    shadow.append(style,shell); document.body.append(dialog);
    const $ = id => shadow.getElementById(id);
    $("target").textContent = object.displayName ?? object.id;
    populateVehicleFilters($("kind"),$("region"));
    $("kind").value = "common";
    $("airline").add(new Option("Original paint",""));
    for (const [id,name] of Object.entries(airlineOptions)) $("airline").add(new Option(name,id));
    let disposed = false, selected, design, preview, inspector, editor, request, editorRequest = 0, myModels = [];
    let section = "procedural", previewFrame, resizeShape = false, ready = false, queued;
    const preferences = readVehiclePreferences();
    const presetBase = new URL(appEntryURL("tools/vehicles/"), document.baseURI);
    const catalog = objectCatalog(models, FileManager.list, PRESETS, presetBase);
    let comparison;
    function comparePair(source) {
        const preset = catalog.find(p => p.modelName && (source.kind === "model" ?
            p.modelName === source.name :
            p.id === source.recipe?.presetId));
        if (!preset) return;
        const model = catalog.find(p => p.stock && p.name === preset.modelName);
        if (model) return {model,procedural:preset};
    }
    function switchSide(kind) {
        if (!comparison || !ready || kind === design.source.kind) return;
        const next = comparison[kind];
        select(next.item, next.draft ?? selectDesign(next.item,design), "compare");
    }
    $("compareView").onchange = event => {
        if (ready) preview.setView(event.target.value);
        event.target.value = "";
    };
    $("compareModel").onclick = () => switchSide("model");
    $("compareDesign").onclick = () => switchSide("procedural");
    const alive = () => !disposed && isAlive();
    function notice(message) {if (disposed) return; $("notice").textContent = message; $("notice").hidden = !message;}
    function savePreferences() {try {saveVehiclePreferences(preferences);} catch {notice("Browser preferences could not be saved. You can still use and export designs.");}}
    const gallery = createPresetGallery($("tiles"), {selection:()=>selected?.key, onSelect:select, onOpen:customize});
    function renderTiles(reset=false) {
        const collection = $("collection").value;
        for (const button of $("sections").children) button.setAttribute("aria-pressed", String(button.dataset.section === section));
        const showTypes = section === "all" || section === "procedural";
        $("kind").hidden = $("region").hidden = !showTypes;
        const common = $("kind").value === "common";
        const match = createVehicleFilter({query:$("search").value,kind:$("kind").value,region:$("region").value});
        const entries = [...catalog,...myModels.map(savedEntry)];
        const matches = entries.filter(p => (section === "all" || common || p.section === section) && match(p) &&
            (collection === "mine" ? p.savedId : collection === "favorites" ? preferences.favorites.includes(p.key) :
                collection === "recent" ? preferences.recent.includes(p.key) : !p.savedId));
        if (collection === "recent") matches.sort((a,b) => preferences.recent.indexOf(a.key) - preferences.recent.indexOf(b.key));
        const emptyText = collection === "mine" && !myModels.length
            ? "Your saved designs will appear here. Select an object, then save it to My models." : undefined;
        const count = gallery.render(matches,{reset, group:collection==="all", common, emptyText});
        $("count").textContent = count.replace(/models?/, matches.length === 1 ? "object" : "objects");
        $("clear").hidden = !$("search").value && !$("kind").value && !$("region").value && collection === "all";
    }

    function describe(item, draft) {
        const {source} = draft;
        const recipe = source.recipe, params = recipe?.parameters;
        const preset = catalog.find(p => p.key === sourceKey(source));
        const reference = item.reference ?? preset?.reference;
        $("compare").hidden = !comparison;
        $("compareModel").setAttribute("aria-pressed",String(source.kind==="model"));
        $("compareDesign").setAttribute("aria-pressed",String(source.kind==="procedural"));
        $("name").textContent = designName(source);
        $("category").textContent = (item.category || preset?.category || "Design") + (source.mode === "frozen" ? " · Frozen" : "");
        $("description").textContent = source.kind === "model"
            ? (preset?.stock ? "Built-in 3D model" : "Imported 3D model") + " · " + (preset?.file ?? source.name).split("/").pop()
            : reference?.description || item.description || "";
        $("description").hidden = !$("description").textContent;
        showReferenceRecord($("references"),preset,presetBase);
        $("paintRow").hidden = !(params?.vehicleType === "aircraft" && params.bodyStyle === "transport" && params.windows);
        $("airline").value = params && isAirline(params.livery) ? params.livery : "";
        $("specs").hidden = !recipe;
        if (recipe) showPerformance($("specs"),vehiclePerformance(recipe.presetId,params));
        $("favorite").textContent = preferences.favorites.includes(item.key) ? "★ Favorited" : "☆ Favorite";
        $("favorite").disabled = !item.key;
        $("delete").hidden = !item.savedId;
        $("edit").hidden = !recipe;
        gallery.markSelection();
    }

    function dimensions({size, points, lightOnly}) {
        const meters = n => Number(n.toPrecision(4)).toLocaleString(undefined, {maximumFractionDigits:4}) + " m";
        const {shape, parameters} = design.source;
        const native = !design.transform.lengthM;
        if (design.source.recipe?.parameters.lightType) {
            $("dimensions").textContent = "Preview · 1 m tiles · 3 m above the floor";
        } else if (lightOnly) {
            $("dimensions").textContent = "Light only · adjust intensity and color under Lights";
        } else if (native && (shape === "sphere" || shape === "circle" || shape === "ellipsoid")) {
            // A tessellated sphere can have a narrower mesh bounding box than
            // its specified diameter, particularly at low segment counts.
            const diameter = parameters.radius * 2;
            $("dimensions").textContent = shape === "ellipsoid"
                ? meters(diameter) + " wide  ·  " + meters(diameter * parameters.aspect) + " high"
                : meters(diameter) + " diameter";
        } else {
            $("dimensions").textContent = [meters(size.x) + " wide", meters(size.y) + " high", meters(size.z) + " deep"]
                .join("  ·  ") + (points ? "  ·  Point preview" : "");
        }
        $("sizeHint").textContent = design.transform.lengthM > 0 ? "Size & rotation sets a length override. Use 0 for the native dimensions." : "";
        const {material, source} = design;
        $("surfaceHint").textContent = source.kind !== "geometry" && design.displayMode !== "normal"
            ? "Choose Normal to use a material override." : source.kind !== "geometry" && !material.applyMaterial
            ? "This object uses its original materials. Enable Apply Material to replace them."
            : material.type === "envMap" ? "The preview reflects studio lighting. In the sitch this surface reflects the scene." : "";
    }

    function change({object: target, fixture}) {
        if (!ready) return;
        if (fixture && sourceKey(design.source) !== selected.key) {
            const item = catalog.find(entry => entry.key === sourceKey(design.source));
            if (item) {
                selected = item;
                comparison = undefined;
                describe(item, design);
            }
        }
        resizeShape ||= target === design.source.parameters;
        if (previewFrame) return;
        previewFrame = requestAnimationFrame(() => {
            previewFrame = undefined;
            if (!alive() || !ready) return;
            try {
                const fit = resizeShape;
                resizeShape = false;
                dimensions(preview.update(design, {geometry:true, fit, keepOrbit:true}));
            } catch (error) {notice(error.message);}
        });
    }

    function pending(message) {
        $("previewState").hidden = !message;
        $("previewState").textContent = message;
        for (const id of ["apply","edit","save","export","airline","compareView","compareModel","compareDesign"]) $(id).disabled = !!message;
        $("settingTabs").hidden = $("settings").hidden = !!message;
        if (message) $("dimensions").textContent = "";
        ready = !message;
    }

    async function select(item, draft, keepView = false, fromEditor = false) {
        if (!alive()) return;
        const sameTile = item === selected || (item.source && item.key === selected?.key);
        if (sameTile && !draft && (ready || request)) return;
        request?.abort();
        queued = undefined;
        const current = request = new AbortController();
        cancelAnimationFrame(previewFrame); previewFrame = undefined; resizeShape = false;
        inspector?.dispose(); inspector = undefined;
        notice("");
        pending("Loading preview…");
        try {
            design = draft ?? selectDesign(item, design ?? initialDesign);
            selected = item;
            const pair = comparePair(design.source);
            if ((!keepView && !fromEditor) || !pair || pair.procedural !== comparison?.preset) {
                comparison = pair && {preset:pair.procedural,model:{item:pair.model},procedural:{item:pair.procedural}};
            }
            if (comparison) comparison[design.source.kind] = {item,draft:design};
            describe(item, design);
            preview ??= createObjectPreview($("preview"), models);
            const result = await preview.select(design, current.signal, keepView);
            if (!alive() || current.signal.aborted) return;
            dimensions(result);
            inspector = createObjectInspector($, object, design, preview, change);
            pending("");
            const next = queued; queued = undefined; next?.();
        } catch (error) {
            if (!alive() || current.signal.aborted) return;
            pending(error.message + " Select another object or click this one to retry.");
        } finally {if (current === request) request = undefined;}
    }

    function currentObject() {
        const key = sourceKey(initialDesign.source);
        const item = catalog.find(entry => entry.key === key);
        return select({...item,key,category:"Current object",recipe:initialDesign.source.recipe},copyDesign(initialDesign));
    }

    function editedDesign(recipe) {
        const next = readVehicleRecipe(recipe);
        if (next.presetId !== design.source.recipe.presetId) return selectDesign({recipe:next},design);
        const draft = copyDesign(design);
        if (draft.source.mode === "frozen" && next.name === draft.source.recipe.name &&
            JSON.stringify(next.parameters) === JSON.stringify(readVehicleRecipe(draft.source.recipe).parameters)) {
            return draft;
        }
        draft.source.recipe = next;
        draft.source.mode = "procedural";
        delete draft.source.file;
        return draft;
    }

    function apply(recipe) {
        if (!alive()) return;
        if (!ready) {queued = request && apply; return;}
        try {
            const draft = recipe ? editedDesign(recipe) : design;
            onApply(copyDesign(draft));
            const key = recipe && recipe.presetId !== design.source.recipe.presetId ? recipe.presetId : selected.key;
            if (key) {preferences.recent = [key,...preferences.recent.filter(id => id !== key)].slice(0,24); savePreferences();}
            dispose();
        } catch (e) {notice(e.message);}
    }

    async function save(recipe, thumbnail) {
        if (!alive() || !ready) return;
        const draft = recipe ? editedDesign(recipe) : design;
        const record = await saveMyVehicle(draft, thumbnail ?? preview.thumbnail());
        myModels = [record,...myModels];
        if (alive()) {renderTiles(); notice(`Saved “${designName(draft.source)}” to My models in this browser.`);}
        return record;
    }
    async function customize() {
        // The second click of a double-click can come before the preview is ready.
        if (!ready) {queued = request && customize; return;}
        // A shape or a 3D model has all its controls on this page.
        if (!design.source.recipe) return;
        const turn = ++editorRequest, recipe = design.source.recipe;
        $("edit").disabled = true; notice("Loading editor…");
        try {
            const {mountEmbeddedVehicleEditor} = await import(/* webpackChunkName: "vehicle-editor" */ "./VehicleEditor");
            if (!alive() || turn !== editorRequest || recipe !== design.source.recipe) return;
            inspector?.dispose(); inspector = undefined;
            preview?.dispose(); preview = undefined;
            $("browser").hidden = true; $("editor").hidden = false;
            editor = mountEmbeddedVehicleEditor($("editor"),{recipe,onApply:apply,onSave:save,onCancel:dispose,onBack:draft => {
                editor.dispose(); editor = undefined; $("editor").hidden = true; $("browser").hidden = false;
                const item = draft.presetId === recipe.presetId ? selected : catalog.find(p => p.id === draft.presetId);
                select({...item,recipe:draft,name:draft.name},editedDesign(draft),false,true);
            }});
            notice("");
        } catch (e) {
            $("editor").hidden = true; $("browser").hidden = false;
            if (!preview) await select(selected,design);
            notice(e.message);
        } finally {if (!disposed) $("edit").disabled = !ready;}
    }
    function dispose() {
        if (disposed) return;
        disposed = true; editorRequest++; request?.abort(); cancelAnimationFrame(previewFrame);
        inspector?.dispose(); gallery.dispose(); preview?.dispose(); editor?.dispose();
        dialog.close(); dialog.remove(); if (activeDialog === api) activeDialog = undefined;
        onClose?.();
        previousFocus?.focus?.();
    }
    const api = {dispose}; activeDialog = api;
    dialog.addEventListener("cancel",event => {event.preventDefault(); dispose();});
    for (const key of ["keydown","keyup"]) dialog.addEventListener(key,event => event.stopPropagation());
    $("close").onclick = dispose;
    const filters = ["search","kind","collection","region"];
    function clearFilters() {
        for (const id of filters) $(id).value = id === "collection" ? "all" : "";
    }
    for (const id of filters) $(id).addEventListener(id === "search" ? "input" : "change",() => {
        if (id === "collection" && $("collection").value !== "all") section = "all";
        // A search or a collection covers all the types, not only the common objects.
        if ((id === "search" || id === "collection") && $("kind").value === "common") $("kind").value = "";
        renderTiles(true);
    });
    for (const button of $("sections").children) button.onclick = () => {
        section = button.dataset.section;
        clearFilters(); renderTiles(true);
    };
    $("clear").onclick = () => {clearFilters(); renderTiles(true); $("search").focus();};
    $("current").onclick = () => {
        section = initialDesign.source.kind;
        clearFilters(); renderTiles(true); currentObject();
    };
    $("apply").onclick = () => apply(); $("edit").onclick = customize;
    $("airline").onchange = () => {
        const key = $("airline").value, original = selected.recipe;
        const name = airlineName(original.name,key,original.parameters.livery);
        const repainted = key ? createVehicleRecipe({...original.parameters,...airlinePaint(key)},name,original.presetId) : original;
        select(selected,editedDesign(repainted),true);
    };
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
                if (selected?.savedId === id) {selected = {...selected,key:null,savedId:null}; describe(selected,design);}
                renderTiles(); notice("Saved copy deleted. The current sitch object is unchanged.");
            }
        } catch (e) {notice(e.message);}
    };
    $("export").onclick = () => {
        if (!ready) return;
        const file = {format:"sitrec-object-design",objectDesign:portableDesign(design)};
        downloadVehicleBlob(new Blob([JSON.stringify(file,null,2)],{type:"application/json"}),
            vehicleFileStem(designName(design.source)) + ".object.json");
    };
    $("import").onclick = () => $("importFile").click();
    $("importFile").onchange = async () => {
        const file = $("importFile").files[0]; $("importFile").value = ""; if (!file) return;
        try {
            if (file.size > 1000000) throw new Error("Choose a design file smaller than 1 MB.");
            const imported = importDesign(JSON.parse(await file.text()), catalog, design ?? initialDesign);
            if (alive()) select({recipe:imported.source.recipe,category:"Imported design"}, imported);
        } catch (e) {notice(e.message);}
    };
    dialog.showModal(); renderTiles();
    currentObject().then(() => {if (alive() && edit && ready && design.source.recipe) customize();});
    listMyVehicles().then(records => {if (alive()) {myModels = records; renderTiles();}}).catch(e => notice(`My models unavailable: ${e.message}`));
    $("search").focus();
    return api;
}
