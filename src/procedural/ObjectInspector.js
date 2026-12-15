import GUI from "../js/lil-gui.esm";
import {registerGUIRoot, unregisterGUIRoot} from "../GUIRootRegistry";
import {t} from "../i18n";
import {commonMaterialParams, commonParams, gTypes, materialTypes} from "../nodes/CNode3DObjectGeometry";
import {materialNames, materialParameters} from "../ObjectDesign";
import {addField, addLengthControl, parameterLabel} from "../ObjectDesignControls";
import {setupObjectThermalMenu} from "../rendering/ThermalLoader";
import {addFixtureControls} from "./FixtureControls";
import {FIXTURE_PRESETS} from "../../tools/vehicles/fixtureParameters.js";
import {createVehicleRecipe} from "../../tools/vehicles/recipe.js";

function shapeControls(gui, source) {
    const fields = Object.entries(gTypes[source.shape].params);
    const detail = ([key]) => /segments$|^detail$/i.test(key);
    for (const [key, field] of fields.filter(pair => !detail(pair))) addField(gui, source.parameters, key, field);
    if (fields.some(detail)) {
        const folder = gui.addFolder(t("nodes3dObject.meshDetail.label")).close().tooltip(t("nodes3dObject.meshDetail.tooltip"));
        for (const [key, field] of fields.filter(detail)) addField(folder, source.parameters, key, field);
    }
}

function materialControls(gui, design) {
    const material = design.material;
    const geometry = design.source.kind === "geometry";
    let controls = [];
    if (!geometry) {
        const display = gui.add(design, "displayMode", {
            Normal: "normal", "Raw texture": "rawTexture", "Filtered texture": "rawTextureMipped",
            "Lighting only": "lightingOnly", Lambert: "lambert",
        }).name("Model display").tooltip(commonParams.modelDisplayMode[1]);
        const override = addField(gui, material, "applyMaterial", commonParams.applyMaterial);
        function update() {
            override.show(design.displayMode === "normal");
            refresh();
        }
        display.onChange(update);
        override.onChange(refresh);
        override.show(design.displayMode === "normal");
    }
    const type = gui.add(material, "type", materialNames).name(parameterLabel("material"))
        .tooltip(commonMaterialParams.material[1]).onChange(() => {
            material.parameters = materialParameters(material.type, material.parameters);
            if (material.type === "gradient") {
                material.wireframe = material.edges = material.transparent = false;
                material.depthTest = true;
                material.opacity = 1;
            }
            refresh();
        });
    function refresh() {
        for (const control of controls) control.destroy();
        controls = [];
        const enabled = geometry || (material.applyMaterial && design.displayMode === "normal");
        type.show(enabled);
        if (!enabled) return;
        for (const [key, field] of Object.entries(materialTypes[material.type.toLowerCase()].params)) {
            controls.push(addField(gui, material.parameters, key, field));
        }
        if (material.type === "gradient") return;
        for (const [key, field] of Object.entries(commonMaterialParams)) {
            if (key === "material" || (!geometry && (key === "wireframe" || key === "edges"))) continue;
            controls.push(addField(gui, material, key, field));
        }
    }
    refresh();
}

function setupSolarSurfaceMenu(gui, settings) {
    const folder = gui.addFolder("Solar surface heating (estimated)").close()
        .tooltip("Estimated surface temperatures of this object from direct sunlight, air flow and internal heat, for the physical MWIR (mid-wave infrared) thermal image.\n" +
            "For a single solid shape. When enabled, it replaces the Thermal surface temperature and emissivity.\n" +
            "A local steady equilibrium, not identity evidence. Convex solid geometry only; no conduction, thermal inertia, diffuse sun or self-shadowing.");
    const tips = {
        enabled: "Turn on the estimated surface heating for this object. Each face then gets its own temperature from its angle to the sun and from the internal heat at its position.\nThe sun position comes from the scene date, time and location.",
        airTemperatureK: "Air temperature for the surface heat balance, in K. It is separate from the scene atmosphere.",
        mach: "Mach number of the air flow over the surface. With Recovery factor it raises the air temperature that convection drives the surface toward: air temperature × (1 + recovery factor × 0.2 × Mach²). It is not read from the track.",
        recoveryFactor: "Fraction of the ram temperature rise that reaches the surface, 0 to 1 (see Object Mach).",
        solarAbsorptivity: "Fraction of the direct sunlight that the surface absorbs, 0 to 1.",
        solarIrradianceWm2: "Direct sunlight power on a surface that faces the sun, in W/m². A face at an angle gets less (cosine of the angle). A face turned away, or a sun below the horizon, gives none.",
        convectionWm2K: "Convective heat-transfer coefficient, in W/m²/K. A larger value holds the surface closer to the air temperature, including its ram heating.",
        radiationTemperatureK: "Temperature of the surroundings that the surface radiates to, in K.",
        coolingEmissivity: "Emissivity for radiative cooling over all wavelengths, 0 to 1. It sets how much heat the surface loses by radiation. It is separate from MWIR emissivity.",
        emissivityMWIR: "Emissivity of the surface in the MWIR band that the thermal sensor sees, 0 to 1.",
        internalHeatFluxWm2: "Peak heat flux from inside the object that reaches the skin, in W/m². It is not engine power. It falls off as a Gaussian band along the object's local z axis. 0 = no internal heat.",
        internalHeatCenterFraction: "Center of the internal heat band along the object's local z axis, in half lengths from the center: −1 and 1 are the two ends, 0 is the center.",
        internalHeatSigmaFraction: "Width (Gaussian sigma) of the internal heat band, in half lengths of the object along its local z axis.",
    };
    const fields = {enabled: "Enable for solid geometry", airTemperatureK: "Air temperature K", mach: "Object Mach",
        recoveryFactor: "Recovery factor", solarAbsorptivity: "Solar absorptivity", solarIrradianceWm2: "Direct sun W/m²",
        convectionWm2K: "Convection W/m²/K", radiationTemperatureK: "Radiation environment K",
        coolingEmissivity: "Cooling emissivity", emissivityMWIR: "MWIR emissivity",
        internalHeatFluxWm2: "Estimated internal surface heat flux W/m²", internalHeatCenterFraction: "Internal heat center fraction (local z)",
        internalHeatSigmaFraction: "Internal heat sigma / half length"};
    const bounds = {airTemperatureK: [100, 1000, 1], mach: [0, 5, .01], recoveryFactor: [0, 1, .01],
        solarAbsorptivity: [0, 1, .01], solarIrradianceWm2: [0, 1500, 10], convectionWm2K: [.1, 2000, .1],
        radiationTemperatureK: [0, 1000, 1], coolingEmissivity: [0, 1, .01], emissivityMWIR: [0, 1, .01],
        internalHeatFluxWm2: [0, 20000, 10], internalHeatCenterFraction: [-1, 1, .01], internalHeatSigmaFraction: [.01, 2, .01]};
    for (const [key, label] of Object.entries(fields)) {
        folder.add(settings, key, ...(bounds[key] ?? [])).name(label).tooltip(tips[key]);
    }
}

// The thermal adapter can read the object's position and track. It writes only
// into the draft, and a late import cannot add controls to a closed inspector.
export function createObjectInspector($, object, design, preview, onChange) {
    const source = design.source;
    const roots = [];
    function panel(id) {
        const gui = new GUI({container: $(id), autoPlace: false, injectStyles: false});
        roots.push(gui);
        return gui;
    }
    if (source.kind === "geometry") shapeControls(panel("mainControls").onChange(onChange), source);
    if (source.kind === "procedural" && source.recipe.parameters.craftStyle === "light") {
        // A Legacy point source stays a marker until an explicit edit.
        const {parameters:p} = source.recipe;
        const old = source.lightOverrides?.[""];
        const draft = p.lightType ? {...p} : {...p, lightType:"point", illuminates:old?.illuminates ?? false,
            intensity:old?.intensity ?? p.intensity, lampColor:old?.color ?? p.lampColor, sourceSize:.1, lightRange:0};
        addFixtureControls(panel("mainControls"), draft, {canChangeType:true,change(key) {
            let {name,presetId} = source.recipe;
            if (key === "lightType") {
                const preset = FIXTURE_PRESETS.find(item => item.parameters.lightType === draft.lightType);
                if (!source.recipe.parameters.lightType) {
                    // Selecting an emitter on a legacy marker opts into illumination.
                    draft.illuminates = true;
                    if (draft.intensity === 900) delete draft.intensity;
                }
                if (name === "Point Light · Legacy" || FIXTURE_PRESETS.some(item => item.name === name)) name = preset.name;
                presetId = preset.id;
            }
            source.recipe = createVehicleRecipe(draft, name, presetId);
            Object.assign(draft,source.recipe.parameters);
            source.mode = "procedural";
            source.lightOverrides = {};
            delete source.file;
            onChange({object:draft,fixture:true});
        }});
    }
    if (source.kind === "procedural" && !["ground", "ship", "fictional", "light"].includes(source.recipe.parameters.vehicleType)) {
        panel("mainControls").onChange(onChange).add(source, "animation").name("Animate moving parts")
            .tooltip("Turn propellers, rotors and wheels, move kite tails and animate wingbeats as time runs.");
    }
    const transform = panel("transformControls").onChange(onChange);
    addLengthControl(transform, design.transform, "lengthM");
    for (const key of ["rotateX", "rotateY", "rotateZ"]) addField(transform, design.transform, key, commonParams[key]);
    materialControls(panel("materialControls").onChange(onChange), design);

    let thermal;
    function show(page) {
        for (const button of $("settingTabs").children) button.setAttribute("aria-pressed", String(button.dataset.page === page));
        for (const panel of $("settings").children) panel.hidden = panel.dataset.page !== page;
        $("settings").scrollTop = 0;
        if (page !== "thermal" || thermal) return;
        const gui = registerGUIRoot(panel("thermalControls"));
        thermal = {id:object.id, gui, thermal:design.thermal, group:object.group, in:object.in, inputs:object.inputs,
            getSourceTrack: () => object.getSourceTrack?.(), model: preview.root,
            proceduralModel:source.kind === "procedural" ? source : null};
        setupObjectThermalMenu(thermal, () => {}).open();
        if (source.kind === "geometry") setupSolarSurfaceMenu(gui, design.solarSurface);
    }
    $("mainTab").textContent = source.kind === "geometry" ? "Geometry" : source.kind === "model" ? "Model" : "Design";
    for (const button of $("settingTabs").children) button.onclick = () => show(button.dataset.page);
    show("main");
    return {
        dispose() {
            if (thermal) {
                thermal._vehicleDisposed = true;
                unregisterGUIRoot(thermal.gui);
            }
            for (const gui of roots) gui.destroy();
        },
    };
}
