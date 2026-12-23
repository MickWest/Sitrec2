import {markSitchDirty, NodeMan, setRenderOne} from "../Globals";
import {t} from "../i18n";
import {applyingAnimation} from "../timeline/AnimationControls";

export function thermalRenderMode(value) {
    return value === "physicalThermal" ? value : "visible";
}

export function thermalUnavailable(view, {fisheye = false, flatEarth = false, panorama = false} = {}) {
    return (!view.isLookView && view.id !== "lookView") || !view.camera?.isPerspectiveCamera || view.cameraNode?.orthographic ||
        view.isXRPresenting?.() || fisheye || flatEarth || panorama;
}

// The text goes to the Thermal Readout view (CNodeViewThermalReadout), not over the image.
export function thermalStatus(view, key, values = {}, details = []) {
    view.thermalStatus = [t(`thermal.${key}`, values), ...details].join("\n");
    NodeMan.get("thermalReadoutView", false)?.setText(view.thermalStatus);
}

// The view does not draw a physical thermal image now (visible mode, or a visible-light frame).
export function clearThermalStatus(view) {
    view.thermalStatus = null;
    NodeMan.get("thermalReadoutView", false)?.setText(null);
}

export function ensureThermalView(view) {
    if (view._thermalAdapter || view._thermalLoading || view._thermalDisposed) return;
    const generation = view._thermalGeneration ?? 0;
    thermalStatus(view, "loading");
    view._thermalLoading = import(/* webpackChunkName: "physical-thermal" */ "./ThermalViewAdapter.js")
        .then(module => {
            if (view._thermalDisposed || generation !== (view._thermalGeneration ?? 0)) return;
            view._thermalAdapter = module.createThermalViewAdapter(view);
        }).catch(error => {
            view._thermalError = error;
            thermalStatus(view, "failed", {message: error.message});
        }).finally(() => {
            if (generation === (view._thermalGeneration ?? 0)) view._thermalLoading = null;
            setRenderOne(true);
        });
}

export function disposeThermalView(view, permanent = false) {
    view._thermalGeneration = (view._thermalGeneration ?? 0) + 1;
    view._thermalAdapter?.dispose(); view._thermalAdapter = null;
    view._thermalLoading = null; view._thermalError = null;
    view._thermalDisposed = permanent;
    if (view.thermalStatus) clearThermalStatus(view);
}

// The saved render mode is no longer physical thermal: release the pipeline's GPU targets, kernel spectra and workers.
// Not permanent: choosing physical thermal again loads a new one. An open settings folder keeps its controls, through
// a new adapter that allocates no GPU memory until it draws.
export function releaseThermalView(view) {
    disposeThermalView(view);
    clearThermalStatus(view);
    if (view._thermalFolder && !view._thermalFolder._closed) ensureThermalView(view);
}

export function setupThermalMenu(view, parent, readoutView) {
    const folder = parent.addFolder(t("thermal.title")).close().tooltip(t("thermal.titleTooltip"));
    view._thermalFolder = folder;
    view._thermalModeControl = folder.add(view, "renderMode", {[t("thermal.visible")]: "visible", [t("thermal.physicalThermal")]: "physicalThermal"})
        .name(t("thermal.mode")).tooltip(t("thermal.modeTooltip")).listen().onChange(() => {
            view._thermalError = null;
            // The saved choice, not this frame's route: a choice made on a visible-light frame of camera data
            // still loads the sensor for the infrared frames, and keeps it while the camera data shows visible light.
            if (view.renderMode === "physicalThermal") ensureThermalView(view);
            else if (applyingAnimation && view._thermalModeControl._timelineChange) {
                // A keyed daylight interval is temporary. Keep the view's one
                // sensor and its keyed caches for the next IR interval.
                view._thermalAdapter?.hideScrub();
                clearThermalStatus(view);
            } else releaseThermalView(view);
            markSitchDirty(); setRenderOne(true);
        });
    view.fastPhysicalPreview ??= true;
    folder.add(view, "fastPhysicalPreview").name(t("thermal.fastPreview")).listen().onChange(() => {
        markSitchDirty(); setRenderOne(true);
    }).tooltip(t("thermal.fastPreviewTooltip"));
    // The same flag as the view's entry in Show/Hide > Views. The view saves it with the sitch.
    if (readoutView) {
        folder.add(readoutView, "visible").name(t("thermal.readoutView.show")).listen().onChange(value => {
            readoutView.visible = undefined; // force update
            readoutView.setVisible(value);
        }).tooltip(t("thermal.readoutView.showTooltip"));
    }
    // Opening the settings is also an explicit first use. Closed, visible-mode
    // startup imports neither the schema's physics dependencies nor GPU code.
    folder.onOpenClose(changed => {
        if (changed === folder && !folder._closed) ensureThermalView(view);
    });
}

// Store two independent fractions. Editing reflectance holds transmission fixed.
// Keep the getters live across zone resets and in-place restores.
export function thermalFractions(read, write) {
    return {
        get emissivity() {return read("emissivity");},
        set emissivity(e) {write({emissivity: e, transmittance: Math.min(this.transmittance, 1 - e)});},
        get transmittance() {return Math.min(read("transmittance") ?? 0, 1 - this.emissivity);},
        set transmittance(t) {write({transmittance: t, emissivity: Math.min(this.emissivity, 1 - t)});},
        get reflectance() {return Math.max(0, 1 - this.emissivity - this.transmittance);},
        set reflectance(r) {write({emissivity: Math.max(0, 1 - this.transmittance - r)});},
    };
}

export function setupObjectThermalMenu(node, update = () => {markSitchDirty(); setRenderOne(true);}) {
    const folder = node.gui.addFolder(t("thermal.object.title")).close().tooltip(t("thermal.object.titleTooltip"));
    // listen(): a load, a chapter switch or an undo restores node.thermal in place (CNode3DObject.modDeserialize).
    folder.add(node.thermal, "mode", {[t("thermal.object.inherit")]: "inherit", [t("thermal.object.uniform")]: "uniform"})
        .name(t("thermal.mode")).tooltip(t("thermal.object.modeTooltip")).listen().onChange(update);
    // Same ranges and steps as the shared schema's objectTemperatureK and emissivity.
    folder.add(node.thermal, "temperatureK", 0, 3000, 1)
        .name(t("thermal.object.temperatureK")).tooltip(t("thermal.object.uniformTemperatureKTooltip")).listen().onChange(update);
    const fractions = thermalFractions(key => node.thermal[key], values => Object.assign(node.thermal, values));
    for (const key of ["emissivity", "transmittance", "reflectance"]) {
        folder.add(fractions, key, 0, 1, 0.01).name(t(`thermal.object.${key}`))
            .tooltip(t(`thermal.object.uniform${key[0].toUpperCase() + key.slice(1)}Tooltip`)).listen().onChange(update);
    }
    folder.add(node.thermal, "skyGroundReflection", 0, 1, 0.01)
        .name(t("thermal.object.skyGroundReflection")).tooltip(t("thermal.object.skyGroundReflectionTooltip")).listen().onChange(update);
    // Zone controls use the same resolved vehicle signature, loaded on demand.
    folder.onOpenClose(changed => {
        if (changed !== folder || folder._closed || !node.proceduralModel || node._thermalZonesLoading) return;
        node._thermalZonesLoading = true;
        import(/* webpackChunkName: "physical-thermal" */ "./ThermalViewAdapter.js").then(module => {
            if (!node._vehicleDisposed) module.setupThermalZoneControls(node, folder, update);
        }).catch(error => console.error(error)).finally(() => {node._thermalZonesLoading = false;});
    });
    return folder;
}

export function objectThermalState(value = {}) {
    // Estimated authoring default: ambient reference in thermalSchema.js.
    const emissivity = Number.isFinite(value?.emissivity) ? Math.max(0, Math.min(1, value.emissivity)) : 1;
    return {mode: value?.mode === "uniform" ? "uniform" : "inherit",
        temperatureK: value?.temperatureK ?? 293, emissivity,
        transmittance: Number.isFinite(value?.transmittance) ? Math.max(0, Math.min(1 - emissivity, value.transmittance)) : 0,
        skyGroundReflection: Number.isFinite(value?.skyGroundReflection) ? Math.max(0, Math.min(1, value.skyGroundReflection)) : 0,
        // Null means from scene, including saves made before instance controls.
        airTemperatureK: Number.isFinite(value?.airTemperatureK) ? value.airTemperatureK : null,
        mach: Number.isFinite(value?.mach) ? value.mach : null,
        power: Number.isFinite(value?.power) ? value.power : null,
        // Null means the canopy follows the burn power.
        canopyPower: Number.isFinite(value?.canopyPower) ? value.canopyPower : null,
        zones: JSON.parse(JSON.stringify(value?.zones ?? {}))};
}
