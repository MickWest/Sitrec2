import * as THREE from "three";
import {PRESETS, parameterGroups, isRoad, isMultirotor, isBalloon, isKite, isBird, isGroundObject, normalizeParameters} from "./vehicleParameters.js";
import {kiteFlightProperties, kiteLiftingArea, kiteMinimumWind} from "./kiteFlight.js";
import {usesCanopy, usesAirlinerWindscreen} from "./aircraftSchema.js";
import {disposeVehicle} from "./vehicle.js";
import {animateVehicleLights} from "./vehicleLights.js";
import {withSRGBInputs} from "./designColors.js";

import {createVehicleRecipe, readVehicleRecipe} from "./recipe.js";
import {generateVehicle} from "./generator.js";
import {poseVehicleSpinners} from "./motion.js";
import {createVehicleStudio, transmissionViewDirection} from "./studio.js";
import {tubularTower} from "./groundParameters.js";
import {createVehicleFilter, populateVehicleFilters} from "./catalog.js";
import {vehicleFileStem} from "./recipeFormat.js";
import {downloadVehicleBlob, downloadVehicleRecipe, readVehicleRecipeFile} from "./files.js";

// A scoped, disposable editor shared by the standalone tool and Sitrec dialog.
export function mountVehicleDesigner(root = document, options = {}) {
const $ = id => root.querySelector(`#${id}`);
const lifecycle = new AbortController();
const events = {signal: lifecycle.signal};
const setupToggle = $("toggleSetup");
setupToggle.addEventListener("click", () => {
    setupToggle.setAttribute("aria-expanded", String(setupToggle.getAttribute("aria-expanded") !== "true"));
}, events);
const STORAGE_KEY = "sitrec-vehicle-designer-v1";
let params = {...PRESETS[0].parameters}, activePreset = PRESETS[0].id, designName = PRESETS[0].name;
let modified = false, model, modelDirty = true, renderDirty = true, saveTimer, currentView = "perspective";
let lastBuildMs = 0, disposed = false, frameId, propellerTime = 0, thermalFailed = false, sensorFrame = 0, wasMoving = false;
const fieldControls = new Map();
let matchingPresets = [];

function status(message) { $("status").textContent = message; }
function error(message) { $("error").textContent = message; $("error").hidden = !message; }
function saveSession() {
    if (options.persist === false) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify({...createVehicleRecipe(params, designName, activePreset || null), activePreset, modified})); }
        catch { status("Design is live · use Save design to keep a copy"); }
    }, 300);
}

try {
    const stored = options.persist === false ? null : localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem("sitrec-aircraft-designer-v1");
    if (stored) {
        const data = JSON.parse(stored), restored = readVehicleRecipe(data);
        params = restored.parameters; designName = restored.name;
        activePreset = PRESETS.some(p => p.id === data.activePreset) ? data.activePreset : "";
        modified = Boolean(data.modified);
    }
} catch { /* A disabled store or an old record must not prevent the tool from opening. */ }

if (options.initialRecipe) {
    const recipe = readVehicleRecipe(options.initialRecipe);
    params = recipe.parameters; designName = recipe.name; activePreset = recipe.presetId || ""; modified = true;
}

const studio = createVehicleStudio($("canvasMount"),{background:"#e4ebf2",damping:true,onChange:() => {renderDirty = true;}});
const {renderer,scene,controls} = studio;
const grid = withSRGBInputs(() => new THREE.GridHelper(1, 20, "#a8bbca", "#c2d0da"));
grid.material.transparent = true; scene.add(grid);
grid.userData.thermal = false;

// The near IR view shares the normal view's camera, so it keeps the view buttons.
function updatePreviewClasses() {
    $("preview").classList.toggle("thermal-preview", studio.mode === "ir");
    $("preview").classList.toggle("thermal-near", studio.mode === "ir" && studio.sharesCamera);
}

$("renderMode").addEventListener("change", async () => {
    try {
        if ($("renderMode").value === "ir") {
            status("Loading IR preview…");
            await studio.loadThermal({panel:$("thermalPanel"),readout:$("thermalReadout"),onError:error,
                onChange() {thermalFailed = false; renderDirty = true; studio.resize(); updatePreviewClasses();}});
        }
        if (disposed) return;
        const mode = $("renderMode").value;
        studio.setMode(mode); thermalFailed = false; renderDirty = true;
        $("thermalPanel").hidden = mode !== "ir"; $("thermalReadout").hidden = mode !== "ir";
        updatePreviewClasses();
        $("autoRotate").checked = false; controls.autoRotate = false;
        renderer.domElement.setAttribute("aria-label", mode === "ir" ? "Infrared image. Near view: drag to orbit, scroll to zoom, as in the normal view. Far view: use the range and aspect controls beside the image." : "3D object. Drag to orbit, scroll to zoom, right-drag to pan.");
        error(""); status(mode === "ir" ? "IR sensor preview · estimated signature and camera values" : "Live preview");
    } catch (failure) {$("renderMode").value = studio.mode; error(`Could not load IR preview: ${failure.message}`);}
}, events);

function render(showCounts = true) {
    try {studio.render({frame:sensorFrame, showCounts}); thermalFailed = false; return true;}
    catch (failure) {
        thermalFailed = true; renderer.clear(); error(`IR preview failed: ${failure.message}`); return false;
    }
}

function updateName() {
    $("aircraftName").textContent = designName + (modified ? " · edited" : "");
    const reference = PRESETS.find(p => p.id === activePreset)?.reference;
    $("resetPreset").disabled = !activePreset;
    $("presetReference").hidden = !reference;
    if (reference) {
        $("presetDescription").textContent = reference.description;
        $("presetDimensions").textContent = `${reference.quality ?? "Preset reference"}: ${reference.length.toFixed(2)} m ${reference.lengthLabel ?? "long"} · ${reference.wingspan.toFixed(2)} m ${reference.spanLabel ?? "span"}`;
        $("presetSource").hidden = !reference.source;
        if (reference.source) $("presetSource").href = reference.source;
    }
}

// A control with no effect on the current bird is shown as inactive.
function updateBirdControls() {
    const still = params.flightStyle === "glide", inactive = {
        wingbeatRate: still, flapAngle: still, wingFold: still,
        burstBeats: params.flightStyle !== "bursts", glideSeconds: params.flightStyle !== "bursts",
        legLength: params.legs !== "trailing", headMarkColor: params.headMark === "none",
        markColor: params.wingPattern === "plain", markExtent: params.wingPattern === "plain", tailBandColor: params.tailBand === 0,
    };
    for (const [key, value] of Object.entries(inactive)) for (const control of fieldControls.get(key) ?? []) {
        control.disabled = value; control.closest(".field").classList.toggle("inactive", value);
    }
}

function updateCockpitControls() {
    if (params.vehicleType === "ship") return;
    if(isBird(params))return updateBirdControls();
    if (isGroundObject(params)) {
        const fixedHead = params.poleStyle === "british" || params.poleStyle === "vaulted";
        const tower = params.groundKind === "pylon", style = params.towerStyle, tubular = tubularTower(style);
        const inactive = {armLevels: fixedHead || (tower && !["us","british"].includes(style)), pins: fixedHead,
            bays: tubular, shaftDiameter: !tubular, baseWidth: tubular && !["woodH","wintrack"].includes(style),
            steelColor: style === "woodH", concreteColor: params.poleStyle !== "vaulted",
            woodColor: tower ? style !== "woodH" : params.poleStyle === "vaulted"};
        for (const [key,disabled] of Object.entries(inactive)) for (const input of fieldControls.get(key) ?? []) {
            input.disabled = disabled; input.closest(".field").classList.toggle("inactive", disabled);
        }
        return;
    }
    if(isMultirotor(params)||isBalloon(params)||isKite(params))return;
    for (const key of ["strobeLights","taxiLights","landingLayout","turnSignal"]) for (const control of fieldControls.get(key) ?? []) {
        const inactive = key === "turnSignal" ? !isRoad(params) : isRoad(params);
        control.disabled = inactive; control.closest(".field").classList.toggle("inactive",inactive);
    }
    if (isRoad(params)) {
        for (const key of ["dumpTilt", "cargoLevel"]) for (const control of fieldControls.get(key) ?? [])
            control.disabled = key === "dumpTilt" ? params.cargoStyle !== "dump" : !["box", "dump", "tanker"].includes(params.cargoStyle);
        return;
    }
    const canopy = usesCanopy(params);
    const fixedPaneCount = ["auto", "airliner", "airliner4"].includes(params.cockpitStyle) && usesAirlinerWindscreen(params);
    for (const [key, controls] of fieldControls) {
        if (key === "cockpit" || (!key.startsWith("cockpit") && !["canopyHeight", "canopyFrame", "navigatorWindows"].includes(key))) continue;
        const inactive = !params.cockpit || (["canopyHeight", "canopyFrame"].includes(key) ? !canopy :
            ["cockpitSetback", "cockpitPanes", "cockpitHeight"].includes(key) && canopy) ||
            (key === "cockpitPanes" && fixedPaneCount) ||
            (key === "cockpitEyebrows" && !usesAirlinerWindscreen(params)) ||
            (key === "cockpitMask" && !usesAirlinerWindscreen(params));
        for (const control of controls) control.disabled = inactive;
        if (key === "cockpitPanes") for (const control of controls) control.value = fixedPaneCount ? (params.cockpitStyle === "airliner4" ? 4 : 6) : params.cockpitPanes;
        controls[0].closest(".field").classList.toggle("inactive", inactive);
    }
}

// Put the value of a parameter into one of its controls. The slider of a field with `log` holds
// the base-10 logarithm of the value, so equal moves of the slider multiply the value equally.
function show(control, key) {
    if (control.type === "checkbox") control.checked = params[key];
    else control.value = control.dataset.log ? Math.log10(params[key]) : params[key];
}

function updateFields() {
    for (const [key, elements] of fieldControls) for (const element of elements) show(element, key);
    updatePresetList();
    $("designName").value = designName;
    updateCockpitControls();
    updateName();
}

function changed(field, value, source) {
    const next = normalizeParameters({...params, [field.key]: value});
    // A number box keeps the text that the user types. The limits change the value that the model
    // uses, but not the text: with a least value of 3, the "2" of "20" must not become "3". The
    // change event of the box (Enter, or the focus goes away) then shows the value that is used.
    const typed = source?.type === "number";
    if (next[field.key] === params[field.key]) {
        if(source && !typed && value!==next[field.key])show(source,field.key);
        return;
    }
    params = next;
    for (const [key, controls] of fieldControls) for (const control of controls) {
        if (control === source && (typed || value===next[field.key])) continue;
        show(control, key);
    }
    modified = true; modelDirty = true;
    updateCockpitControls(); updateName(); saveSession();
}

function buildFields() {
fieldControls.clear(); $("parameterFolders").replaceChildren();
for (const group of parameterGroups(params)) {
    const folder = document.createElement("details"); folder.open = Boolean(group.open);
    const summary = document.createElement("summary"); summary.textContent = group.name;
    const count = document.createElement("span"); count.className = "folder-count"; count.textContent = String(group.fields.length); summary.append(count);
    folder.append(summary);
    const fields = document.createElement("div"); fields.className = "folder-fields"; folder.append(fields);
    if (group.note) {
        const note = document.createElement("p"); note.className = "folder-note"; note.textContent = group.note; fields.append(note);
    }
    for (const field of group.fields) {
        const row = document.createElement("div"); row.className = "field";
        const label = document.createElement("label"); label.textContent = field.label; label.htmlFor = `field-${field.key}`;
        const input = document.createElement(field.type === "select" ? "select" : "input"); input.id = `field-${field.key}`;
        if (field.type === "select") {
            for (const [value, name] of Object.entries(field.options)) input.add(new Option(name, value));
        } else input.type = field.type;
        const elements = [input];
        if (field.type === "number") {
            row.classList.add("number-field");
            const range = document.createElement("input"); range.type = "range"; range.id = `slider-${field.key}`; range.setAttribute("aria-label", field.label);
            for (const control of [input, range]) {control.min = field.min; control.max = field.max; control.step = field.step;}
            if (field.log) {
                // The slider moves by ratio (see show). Its values have three significant digits, so the box takes any number.
                range.dataset.log = "1"; range.min = Math.log10(field.min); range.max = Math.log10(field.max); range.step = 0.01; input.step = "any";
            }
            input.addEventListener("input", () => { if (Number.isFinite(input.valueAsNumber)) changed(field, input.valueAsNumber, input); });
            input.addEventListener("change", () => { input.value = params[field.key]; });
            // input fires during the drag; change only fires when the thumb is released.
            range.addEventListener("input", () => changed(field, field.log ? Number((10 ** range.valueAsNumber).toPrecision(3)) : range.valueAsNumber, range));
            row.append(label, range, input); elements.push(range);
        } else {
            row.append(label, input);
            if (field.type === "checkbox" || field.type === "color") row.classList.add(field.type === "checkbox" ? "check-field" : "color-field");
            input.addEventListener("input", () => changed(field, field.type === "checkbox" ? input.checked :
                typeof field.value === "number" ? Number(input.value) : input.value, input));
        }
        fieldControls.set(field.key, elements); fields.append(row);
    }
    $("parameterFolders").append(folder);
}
}

function updatePresetList() {
    const matches = PRESETS.filter(createVehicleFilter({query:$("presetSearch").value,region:$("presetRegion").value,kind:$("presetKind").value}));
    matchingPresets = matches;
    const categories = new Map(), select = $("presetSelect"); select.replaceChildren();
    const prompt = new Option(matches.length ? "Choose a preset…" : "No matching objects", ""); prompt.disabled = true; select.append(prompt);
    for (const preset of matches) {
        if (!categories.has(preset.category)) {
            const group = document.createElement("optgroup"); group.label = preset.category;
            categories.set(preset.category, group); select.append(group);
        }
        categories.get(preset.category).append(new Option(preset.name, preset.id));
    }
    select.value = matches.some(p => p.id === activePreset) ? activePreset : "";
    $("presetResults").textContent = `${matches.length} matching presets · ${PRESETS.length} total`;
    $("previousPreset").disabled = $("nextPreset").disabled = matches.length === 0;
}
populateVehicleFilters($("presetKind"),$("presetRegion"));
$("presetSearch").addEventListener("input", updatePresetList);
$("presetRegion").addEventListener("change", updatePresetList);
$("presetKind").addEventListener("change", () => {$("presetRegion").value = ""; updatePresetList();});
$("presetCount").textContent = String(PRESETS.length);

function applyPreset(id = $("presetSelect").value, keepIdentity = true) {
    const preset = PRESETS.find(item => item.id === id);
    if (!preset) return;
    const identity = !isGroundObject(preset.parameters) && keepIdentity && params.brandLivery === "sitrec" ? {brandLivery:params.brandLivery,brandColor:params.brandColor,brandScale:params.brandScale} : {};
    params = {...preset.parameters,...identity}; activePreset = preset.id; designName = preset.name; modified = Boolean(identity.brandLivery);
    error(""); buildFields(); updateFields(); modelDirty = true; rebuild(); fit(); setDesignNight(); saveSession();
}
function cyclePreset(direction) {
    if (!matchingPresets.length) return;
    const index = matchingPresets.findIndex(p => p.id === activePreset);
    const next = index < 0 ? (direction > 0 ? 0 : matchingPresets.length - 1) : (index + direction + matchingPresets.length) % matchingPresets.length;
    applyPreset(matchingPresets[next].id);
}
$("previousPreset").addEventListener("click", () => cyclePreset(-1));
$("nextPreset").addEventListener("click", () => cyclePreset(1));
$("presetSelect").addEventListener("change", () => applyPreset());
$("resetPreset").addEventListener("click", () => applyPreset(activePreset, false));
$("designName").addEventListener("input", () => {designName = $("designName").value; updateName(); saveSession();});

function setWireframe(root, value) {
    root.traverse(object => {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) if (material) material.wireframe = value;
    });
}

function rebuild() {
    const start = performance.now();
    const replacement = generateVehicle(createVehicleRecipe(params,designName,activePreset || null));
    if (!isKite(params) && !isBird(params)) propellerTime = 0;       // kite tails and bird wings keep moving while a slider is dragged
    if (model) disposeVehicle(model.root);
    model = replacement; studio.setModel(model); scene.add(model.root); thermalFailed = false;
    animateVehicleLights(model,0,false);
    setWireframe(model.root, $("wireframe").checked);
    const road = isRoad(params), drone=isMultirotor(params),balloon=isBalloon(params),kite=isKite(params),bird=isBird(params), aerial=drone||balloon||kite;
    const ground = isGroundObject(params), ship = params.vehicleType === "ship";
    const size = model.stats.size;
    const previewSize = Math.max(size.x, size.z, size.y * .6) * 2.5;
    const scale = params.overallScale;
    // The grid uses the design's full-size dimensions as its reference. Only the preview model moves onto the floor.
    grid.scale.setScalar(previewSize / scale);
    const clearance = ground || ship ? .002 : bird ? params.length * .1 : road ? .025 :
        aerial ? Math.min(params.width, params.height) * .1 : Math.max(params.diameter * .15, .15);
    const lowest = (model.sweepBounds ?? model.bounds).min.y;
    const lift = new THREE.Vector3(0, clearance * scale - lowest, 0);
    model.root.position.add(lift);
    model.root.updateMatrixWorld(true);
    model.bounds.translate(lift);
    model.sweepBounds?.translate(lift);
    controls.maxDistance = Math.max(300, previewSize * 12);
    // Three significant digits for a size below 1 m (or 10 m²), so a small model does not show as 0.00.
    const metres = value => `${value >= 1 ? value.toFixed(2) : Number(value.toPrecision(3))} m`;
    const squareMetres = value => `${value >= 10 ? value.toFixed(1) : Number(value.toPrecision(3))} m²`;
    $("aspectLabel").parentElement.hidden = ground || ship;
    $("animateProps").parentElement.hidden = ground || ship;
    $("animateLights").parentElement.hidden = (ground || ship) && !model.lamps.length;
    if (ground || ship) {
        for (const [metric, label, value] of [["length", params.length ? "LENGTH" : "DEPTH", model.stats.size.z],
            ["span", ship ? "BEAM" : params.length ? "THICKNESS" : "WIDTH", model.stats.size.x], ["area", "HEIGHT", model.stats.size.y]]) {
            $(metric + "Label").textContent = label;
            $(metric + "Metric").textContent = metres(value);
        }
        $("spanMetric").title = ship ? "Overall beam" : params.length ? "Overall thickness" : "Overall width";
    } else {
        $("lengthMetric").textContent = metres(drone||kite?model.stats.size.z:params.length*scale);
        $("lengthLabel").textContent = bird?"LENGTH":drone||kite?"OVERALL LENGTH":balloon?"ENVELOPE LENGTH":road ? "BODY LENGTH" : "FUSELAGE";
        const rotorOnly = !params.wings && params.rotorLayout !== "none";
        $("spanLabel").textContent = bird?"WINGSPAN":kite?"WIDTH":drone?"OVERALL WIDTH":balloon?"ENVELOPE WIDTH":road ? "BODY WIDTH" : rotorOnly ? "ROTOR DIAMETER" : "WINGSPAN";
        $("spanMetric").textContent = metres(bird?params.wingspan*scale:drone?model.stats.size.x:road||balloon||kite ? params.width*scale : rotorOnly ? params.rotorDiameter*scale : model.stats.wingspan);
        $("spanMetric").title = bird?"Wing tip to wing tip, with the wings flat":kite?"Width of the sail or head":drone?"Current propeller positions; overall sweep varies while spinning":balloon?"Envelope width, excluding fins":road ? "Body width, excluding mirrors" : rotorOnly ? "Diameter of one main rotor" : "Main wings and winglets, including tip thickness";
        $("areaLabel").textContent = bird?"WING AREA":kite?"LIFTING AREA":drone?"HEIGHT":balloon?"ENVELOPE HEIGHT":road ? "HEIGHT" : "WING AREA";
        $("aspectLabel").textContent = bird?"WINGBEAT":kite?"MINIMUM WIND":drone?"ROTORS":balloon?"TOTAL HEIGHT":road ? "WHEELBASE" : "ASPECT RATIO";
        $("areaMetric").textContent = bird?squareMetres(model.stats.wingArea):kite?squareMetres(kiteLiftingArea(params)):aerial?metres(balloon?params.height*scale:model.stats.size.y):road ? metres(model.stats.height) : model.stats.area ? squareMetres(model.stats.area) : "—";
        $("aspectMetric").textContent = bird?(params.flightStyle==="glide"?"Glide":`${Number(params.wingbeatRate.toFixed(2))} / s`):kite?`${(kiteMinimumWind(kiteFlightProperties(params))/0.514444).toFixed(1)} kt`:drone?String(model.stats.rotors):balloon?metres(model.stats.size.y):road ? metres(model.stats.wheelbase) : model.stats.area ? model.stats.aspectRatio.toFixed(2) : "—";
        $("spinLabel").textContent = bird ? "Flap wings" : kite ? "Move tails in a 12-knot wind" : road ? "Spin wheels" : "Spin rotors / props";
        $("animateProps").disabled=balloon;
    }
    // The tails of a kite and the wings of a bird move as soon as it is chosen; the box turns the motion off.
    if((kite||bird)&&!wasMoving)$("animateProps").checked=true;
    wasMoving=kite||bird;
    $("geometryStats").textContent = `${Math.round(model.stats.triangles).toLocaleString()} triangles · metres`;
    lastBuildMs = performance.now() - start;
    status(`Live preview · ${lastBuildMs.toFixed(0)} ms update`);
    modelDirty = false; renderDirty = true;
}

function fit() {
    if (!model) return;
    const view = currentView === "perspective" && (params.ledEnabled || params.ledTailEnabled) ? "underside" : currentView;
    const direction = view === "perspective" && ["pylon", "radioTower"].includes(params.groundKind) ? transmissionViewDirection : undefined;
    studio.fit(model.sweepBounds ?? model.bounds,{view,direction,paddingX:1.25,paddingY:1.55});
    renderDirty = true;
}

root.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => {
    currentView = button.dataset.view;
    root.querySelectorAll("[data-view]").forEach(item => {const active = item === button; item.classList.toggle("active", active); item.setAttribute("aria-pressed", String(active));});
    $("autoRotate").checked = false; controls.autoRotate = false; fit();
}));
$("fitView").addEventListener("click", fit);
root.addEventListener("keydown", event => {
    if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName)) {event.preventDefault(); fit();}
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.target.isContentEditable && !["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName)) {
        const direction = ["ArrowRight", "]"].includes(event.key) ? 1 : ["ArrowLeft", "["].includes(event.key) ? -1 : 0;
        if (direction) {event.preventDefault(); cyclePreset(direction);}
    }
}, events);
$("showGrid").addEventListener("change", () => {grid.visible = $("showGrid").checked; renderDirty = true;});
function setNightPreview(night) {
    $("nightPreview").checked = night;
    $("preview").classList.toggle("night", night);
    grid.material.color.setScalar(night ? 1 : .18);
    grid.material.opacity = night ? .6 : .9;
    studio.setNight(night); renderDirty = true;
}
// Choose a useful starting light when a design opens; manual Night changes survive edits.
function setDesignNight() {
    setNightPreview(!!(params.ledEnabled || params.ledTailEnabled || (params.groundKind === "radioTower" && params.lightsEnabled)));
}
$("nightPreview").addEventListener("change", () => setNightPreview($("nightPreview").checked));
$("animateLights").addEventListener("change", () => {animateVehicleLights(model,0,false);renderDirty=true;});
$("wireframe").addEventListener("change", () => {setWireframe(model.root, $("wireframe").checked); renderDirty = true;});
$("autoRotate").addEventListener("change", () => {controls.autoRotate = $("autoRotate").checked;});
$("fullscreen").addEventListener("click", async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { status("Fullscreen is unavailable in this browser."); }
});

function filename() {return vehicleFileStem(designName);}
$("saveFile").addEventListener("click", () => {
    downloadVehicleRecipe(createVehicleRecipe(params,designName,activePreset || null));
    status("Design saved · open this JSON to keep editing");
});
$("openFile").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", async () => {
    const file = $("fileInput").files[0]; $("fileInput").value = ""; if (!file) return;
    try {
        const data = await readVehicleRecipeFile(file);
        params = data.parameters; designName = data.name; modified = true;
        activePreset = data.presetId || "";
        error(""); buildFields(); updateFields(); modelDirty = true; rebuild(); fit(); setDesignNight(); saveSession(); status("Design opened");
    } catch (e) {error(`Could not open the design: ${e.message}`);}
});
$("exportGLB").addEventListener("click", async () => {
    $("exportGLB").disabled = true; error(""); status("Exporting GLB…");
    // Snapshot before the lazy import: slider edits during export belong to the next design.
    const recipe = createVehicleRecipe(params,designName,activePreset || null);
    try {
        const {exportVehicleGLB} = await import(/* webpackChunkName: "vehicle-exporter" */ "./exportGLB.js");
        const {bytes,size} = await exportVehicleGLB(recipe);
        downloadVehicleBlob(new Blob([bytes], {type:"model/gltf-binary"}), `${vehicleFileStem(recipe.name)}~L${size.z.toFixed(3)}m~.glb`);
        status("GLB exported · +Z forward, +Y up · import into Sitrec or a 3D editor");
    } catch (e) {error(`Export failed: ${e.message}`); status("Export failed");}
    finally {$("exportGLB").disabled = false;}
});

$("screenshot").addEventListener("click", () => {
    if (modelDirty) rebuild(); if (!render()) return;
    renderer.domElement.toBlob(blob => {if (blob) downloadVehicleBlob(blob, `${filename()}.png`);}, "image/png");
});

function resize() {
    if (studio.resize()) renderDirty = true;
}
const observer = new ResizeObserver(resize); observer.observe($("canvasMount"));
renderer.domElement.addEventListener("webglcontextlost", event => {event.preventDefault(); error("The 3D graphics context was lost. Save your design, then reload this page.");});
renderer.domElement.addEventListener("webglcontextrestored", () => {error(""); renderDirty = true;});
buildFields(); updateFields(); resize(); rebuild(); fit(); setDesignNight();
let lastTime = performance.now();
function animate(now) {
    if (disposed) return;
    const dt = Math.min((now - lastTime) / 1000, 0.05); lastTime = now;
    if (modelDirty) rebuild();
    if (studio.sharesCamera) controls.update(dt);
    if (studio.mode === "visible" && $("animateLights").checked && model.lamps?.length) {animateVehicleLights(model,now/1000,true);renderDirty=true;}
    if ($("animateProps").checked && (model.propellers.length || model.waves?.length)) {
        propellerTime += dt; poseVehicleSpinners([...model.propellers,...(model.waves ?? [])],propellerTime,true);
        renderDirty = true;
    }
    // The IR picture changes from one sensor frame to the next only through detector noise. Without noise a frame
    // is drawn after a change only; with noise, a frame that changes nothing else does not read the counts back.
    let noiseFrame = false;
    if (studio.mode === "ir" && !thermalFailed && studio.thermal.settings.noiseEnabled) {
        const nextFrame = Math.floor(now / 1000 * studio.thermal.settings.frameRateHz) >>> 0;
        if (nextFrame !== sensorFrame) {sensorFrame = nextFrame; noiseFrame = !renderDirty; renderDirty = true;}
    }
    if (renderDirty) {render(!noiseFrame); renderDirty = false;}
    frameId = requestAnimationFrame(animate);
}
frameId = requestAnimationFrame(animate);
function dispose() {
    if (disposed) return;
    lifecycle.abort(); clearTimeout(saveTimer);
    disposed = true; cancelAnimationFrame(frameId); observer.disconnect();
    disposeVehicle(model.root); grid.geometry.dispose(); grid.material.dispose(); studio.dispose();
}
window.addEventListener("pagehide", event => {if (!event.persisted) dispose();}, events);
return {dispose, getRecipe: () => createVehicleRecipe(params, designName, activePreset || null), thumbnail() {
    if (modelDirty) rebuild(); return studio.thumbnail();
}};
}
