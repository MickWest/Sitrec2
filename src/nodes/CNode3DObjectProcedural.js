import {allowAnimation, allowAnimationProperties} from "../timeline/AnimationControls";
import {FileManager, Globals, NodeMan, markSitchDirty, setRenderOne, Sit} from "../Globals";
import {designName} from "../ObjectDesign";
import {loadModelAsset} from "../ModelLoader";
import {disposeScene, getVisiblePointBelow} from "../threeExt";
import {getLocalUpVector} from "../SphericalMath";
import {showError} from "../showError";
import {copyProceduralModel, copyVehicleRecipe, vehicleFileStem} from "../../tools/vehicles/recipeFormat.js";
import {exportProceduralVehicle, loadProceduralVehicle, openVehicleBrowser} from "../procedural/VehicleLoader";
import {refreshVehicleBakeUsage} from "../procedural/VehicleBakeAssets";
import {collectVehicleSpinners, poseVehicleSpinners} from "../procedural/VehicleAnimation";
import {createExhaustMotion} from "../procedural/ExhaustMotion";
import {prepareModelSkinning} from "../rendering/ModelSkinning";
import {applyVehicleLightOverrides, captureVehicleLightOverrides, vehicleLightState} from "../procedural/VehicleLightState";
import {KITE_LED_PATTERN_FIELDS, KITE_LED_TAIL_PATTERN_FIELDS} from "../../tools/vehicles/kiteParameters.js";
import {refreshPowerLinks, syncPowerLinkFolder} from "../PowerObjectLinkControls";
import {par} from "../par";
import {addFixtureControls} from "../procedural/FixtureControls";
import {bindControllerUndo} from "../ControllerUndo";
import {modelCameraMount} from "../ObjectCameraMount";
import {syncObjectCameraControls} from "../ObjectCameraControls";

export const proceduralObjectMethods = {
    setupVehicleControls() {
        const actions = {
            browse: () => this.openVehicleDesigner(),
            freeze: () => this.freezeVehicle().catch(e => showError(`Could not freeze the model: ${e.message}`)),
            retry: () => {this.currentModel = undefined; this.rebuild();},
        };
        this.vehicleStatus = "";
        this.vehicleControls = {
            status: this.gui.add(this, "vehicleStatus").name("Object").listen().disable()
                .tooltip("The current design. A frozen design uses its saved GLB file."),
            browse: this.gui.add(actions, "browse").name("Object Designer…")
                .tooltip("Choose a shape, a 3D model or a design. Edit size, rotation, material and thermal settings.")
                .keepLiveWhenFolderOff(),
            freeze: this.gui.add(actions, "freeze").name("Freeze as GLB")
                .tooltip("Save a GLB with the sitch. The design stays editable in Object Designer."),
            retry: this.gui.add(actions, "retry").name("Retry model load")
                .tooltip("Try to build or load this object again."),
        };
    },

    refreshPowerLinks() {
        refreshPowerLinks(this);
    },

    updateVehicleControls() {
        syncPowerLinkFolder(this);
        refreshVehicleBakeUsage(FileManager?.list,NodeMan?.list);
        if (!this.vehicleControls) return;
        const source = this.proceduralModel;
        if (!source) {
            this.vehicleStatus = this.modelOrGeometry === "geometry"
                ? designName({kind: "geometry", shape: this.common.geometry}) : this.selectModel;
        } else if (!this.currentModel?.vehicleKey) {
            this.vehicleStatus = source.recipe.name;
        }
        this.vehicleControls.freeze.show(source?.mode === "procedural");
        this.vehicleControls.retry.show(!!this._vehicleLoadFailed && this.modelOrGeometry === "model");
        syncObjectCameraControls(this);
    },

    async openVehicleDesigner(edit) {
        const generation = Globals.loadGeneration, request = (this._vehicleDialogRequest ?? 0) + 1;
        this._vehicleDialogRequest = request;
        try {
            this._vehicleDialog?.dispose();
            const dialog = await openVehicleBrowser({
                initialDesign: this.getObjectDesign(), models: this.objectModels, object: this, edit,
                isAlive: () => !this._vehicleDisposed && generation === Globals.loadGeneration && request === this._vehicleDialogRequest,
                onApply: design => this.applyObjectDesign(design),
                onClose: () => {if (request === this._vehicleDialogRequest) this._vehicleDialog = undefined;},
            });
            if (this._vehicleDisposed || generation !== Globals.loadGeneration || request !== this._vehicleDialogRequest) dialog.dispose();
            else this._vehicleDialog = dialog;
        } catch (e) {showError(`Could not open Object Designer: ${e.message}`);}
    },

    applyVehicleRecipe(value, {preserveObjectSettings = false} = {}) {
        const recipe = copyVehicleRecipe(value);
        if (this._vehicleDisposed) return;
        const sameDesign = Boolean(this.proceduralModel) && preserveObjectSettings;
        this.vehicleLightOverrides = sameDesign ? this.captureVehicleOverrides() : {};
        this.proceduralModel = {mode:"procedural", recipe};
        this.modelOrGeometry = "model";
        // Native design dimensions are metres. Explicit later Model Length edits
        // remain independent of the saved recipe and are retained while editing.
        if (!sameDesign) this.modelLengthM = 0;
        if (!sameDesign) this.common.applyMaterial = false;
        this.vehicleStatus = recipe.name;
        this.rebuild(); markSitchDirty(); setRenderOne(true);
    },

    captureVehicleOverrides() {
        // Pending loads still show the outgoing model. Its lamps must not
        // leak into a save or undo snapshot of the newly selected design.
        const lights = this.installedModel === this.currentModel ? this.lights : [];
        return captureVehicleLightOverrides(lights, this._vehicleLightBaseline, this.vehicleLightOverrides);
    },

    rebuildFileModel(file) {
        if (this.currentModel?.file === file && !this.currentModel?.vehicleKey) return;
        this.requestObjectAsset({file}, () => loadModelAsset(file), file);
    },

    rebuildProceduralModel() {
        const source = copyProceduralModel(this.proceduralModel);
        const vehicleKey = JSON.stringify(source);
        if (this.currentModel?.vehicleKey === vehicleKey) return;
        this.vehicleStatus = `Loading ${source.recipe.name}…`;
        const load = () => source.mode === "frozen" ? loadModelAsset(source.file) : loadProceduralVehicle(source.recipe);
        this.requestObjectAsset({vehicleKey}, load, source.recipe.name, source);
    },

    // A request has its own identity even when the user goes A → B → A.
    // Keep the old model visible until its replacement has finished loading.
    requestObjectAsset(request, load, label, source) {
        const generation = Globals.loadGeneration;
        const stale = () => this._vehicleDisposed || generation !== Globals.loadGeneration ||
            this.modelOrGeometry !== "model" || this.currentModel !== request;
        this.currentModel = request;
        this._vehicleLoadFailed = false;
        this.updateVehicleControls();
        Globals.pendingActions++;
        this._vehicleReady = Promise.resolve().then(load).then(asset => {
            if (stale()) {
                disposeScene(asset.scene);
                return;
            }
            if (source?.mode === "frozen" && FileManager.list[source.file]) FileManager.list[source.file].proceduralBake = true;
            this.installModelAsset(asset, label);
            if (source) {
                this.vehicleStatus = `${label} · ${source.mode}`;
                this.updateVehicleAnimation(0);
            }
        }).catch(error => {
            if (stale()) return;
            this._vehicleLoadFailed = true;
            this.vehicleStatus = `Could not load: ${error.message}`;
            // No label: a design name can be text that the user typed, and the console goes
            // into Help > Export Debug Log.
            console.error("Object load failed", error);
        }).finally(() => {
            Globals.pendingActions--;
            if (!stale()) {this.updateVehicleControls(); setRenderOne(true);}
        });
    },

    configureVehicleModel(asset) {
        // An imported frozen GLB can carry its original editable recipe in extras.
        if (!this.proceduralModel && asset.format === "glb" && this.currentModel?.file) {
            let embedded;
            this.model.traverse(part => {embedded ??= part.userData?.sitrecVehicleRecipe;});
            if (embedded) {
                try {
                    this.proceduralModel = {mode:"frozen",file:this.currentModel.file,recipe:copyVehicleRecipe(embedded,{allowFuture:true})};
                    this.currentModel.vehicleKey = JSON.stringify(this.proceduralModel);
                    this.vehicleStatus = `${this.proceduralModel.recipe.name} · frozen`;
                } catch (error) {console.warn("Ignoring invalid embedded vehicle recipe",error);}
            }
        }
        const file = this.currentModel?.file;
        this.cameraMount = modelCameraMount(asset, this.proceduralModel?.recipe, FileManager?.list?.[file]?.filename ?? file);
        this._vehicleSpinParts = collectVehicleSpinners(this.model);
        this._exhaustMotion = createExhaustMotion(this.model, position => ({
            point: getVisiblePointBelow(position), up: getLocalUpVector(position),
        }));
        if (this.proceduralModel) {
            this.updateModelSkinning = prepareModelSkinning(this.model);
            this._vehicleLightBaseline = Object.fromEntries(this.lights.map(light => [light.light.name,vehicleLightState(light)]));
            applyVehicleLightOverrides(this.lights,this.vehicleLightOverrides);
        }
        const lamps = new Map(this.lights.map(light => [light.light.name,light]));
        this.model.traverse(part => {
            const light = lamps.get(part.userData.vehicleLightLens);
            if (light) light.vehicleLens = part;
        });
        this.configureKiteLEDControls();
        if (asset.updateFixture && this.proceduralModel) {
            const node = this.lights.find(node => node.light.userData.designerLight);
            if (node) {
                node.updateFixture = asset.updateFixture;
                node.fixtureLens = asset.fixtureLens;
                const {id} = this;
                const p = this.proceduralModel.recipe.parameters;
                if (this.proceduralModel.mode === "frozen") {
                    node.updateFixture(p);
                    node.lightIlluminates = p.illuminates;
                    node.updateVisibility();
                }
                // The model arrives after the rest of the menu. Keep quick
                // edits next to Object Designer and Delete Object last.
                const folder = this.lightsFolder;
                this.vehicleControls.browse.domElement.after(folder.domElement);
                folder.tooltip("Edit the light here or in Object Designer. Both use the same settings.");
                allowAnimationProperties(p, "lampColor", "intensity", "illuminates", "showSource", "lightRange",
                    "sourceWidth", "sourceHeight", "sourceSize", "coneAngle", "softness", "lightPan", "lightTilt",
                    "panelRoll", "wallOffset");
                addFixtureControls(folder.open(), p, {
                    change:(k,v) => this.changeFixtureParameter(k,v),
                    bindUndo:(row,k) => bindControllerUndo(row, () => p[k],
                        value => NodeMan.get(id,false)?.changeFixtureParameter(k,value)),
                });
            }
        }
        this.updateVehicleControls();
    },

    changeFixtureParameter(key,value) {
        const node = this.lights.find(node => node.updateFixture);
        const p = this.proceduralModel?.recipe.parameters;
        if (!node || !p || this.currentModel !== this.installedModel || !Object.hasOwn(p,key)) return;
        p[key] = value;
        node.updateFixture(p);
        node.lightIlluminates = p.illuminates;
        node.updateVisibility();
        if (["sourceWidth","sourceHeight","sourceSize","lightPan","lightTilt","panelRoll","wallOffset"].includes(key)) {
            this.cacheModelBounds();
            this.rebuildBoundingBox();
        }
        // The saved recipe is authoritative. Do not reinstall the same light
        // and destroy a slider during a drag or on the next unrelated edit.
        this.currentModel.vehicleKey = JSON.stringify(this.proceduralModel);
        markSitchDirty();
        setRenderOne(true);
    },

    configureKiteLEDControls() {
        const leds = this.lights.filter(node => node.light.userData.kiteLED);
        if (!leds.length) return;
        const saved = this.proceduralModel?.recipe.parameters;
        const settings = saved?.vehicleType === "kite" ? saved : leds[0].light.userData.kiteLED.settings;
        for (const node of leds) node.light.userData.kiteLED.settings = settings;
        if (!this.lightsFolder) return;
        const hasSail = leds.some(node => !node.light.userData.kiteLED.site.tail);
        const hasTail = leds.some(node => node.light.userData.kiteLED.site.tail);
        this.lightsFolder.title(hasSail ? "LED lights" : "LED Tail");
        this.lightsFolder.tooltip("Colors and intensity animate on attached bulbs. Tail LEDs follow the tail motion. Object Designer changes the number and position of the bulbs. Speed 0 holds the pattern at its Phase.");
        const groups = [];
        if (hasSail) groups.push([this.lightsFolder, KITE_LED_PATTERN_FIELDS]);
        if (hasTail) groups.push([hasSail ? this.lightsFolder.addFolder("LED Tail") : this.lightsFolder, KITE_LED_TAIL_PATTERN_FIELDS]);
        for (const [folder, fields] of groups) for (const field of fields) {
            let control;
            if (field.type === "color") control = folder.addColor(settings, field.key);
            else if (field.type === "select") control = folder.add(settings, field.key,
                Object.fromEntries(Object.entries(field.options).map(([key, label]) => [label, key])));
            else if (field.type === "number") control = folder.add(settings, field.key, field.min, field.max, field.step);
            else control = folder.add(settings, field.key);
            allowAnimation(control); // The two LED pattern field lists above are visual controls.
            control.name(field.label).onChange(() => {
                // The controls edit the recipe itself, so saving/reloading and
                // Freeze as GLB retain the show without recording sampled colors.
                if (this.proceduralModel && this.currentModel) this.currentModel.vehicleKey = JSON.stringify(this.proceduralModel);
                for (const node of leds) node.update(par.frame);
                markSitchDirty(); setRenderOne(true);
            });
        }
        for (const node of leds) node.update(par.frame);
    },

    // `offset` is in seconds. A flock uses it to show its birds at different moments of the motion.
    updateVehicleAnimation(frame, offset = 0) {
        const seconds = frame * (Sit?.simSpeed ?? 1) / (Sit?.fps || 30) + offset;
        if (this._exhaustMotion && this.group.visible) this._exhaustMotion(this.vehicleAnimation ? seconds : 0);
        // On a kite track, the tails of a kite move with the wind at the kite.
        const flow = this.getSourceTrack?.()?.kiteAirAt?.(frame);
        poseVehicleSpinners(this._vehicleSpinParts, seconds, this.vehicleAnimation, flow);
    },

    async freezeVehicle() {
        if (!this.proceduralModel || this.proceduralModel.mode === "frozen") return;
        const source = copyProceduralModel(this.proceduralModel), key = JSON.stringify(source), generation = Globals.loadGeneration;
        this.vehicleLightOverrides = this.captureVehicleOverrides();
        this.vehicleControls.freeze.disable();
        try {
            const bytes = await exportProceduralVehicle(source.recipe);
            if (this._vehicleDisposed || generation !== Globals.loadGeneration || JSON.stringify(this.proceduralModel) !== key) return;
            const base = vehicleFileStem(source.recipe.name,60);
            const id = FileManager.UniqueName(`${base}-${Date.now()}.glb`);
            FileManager.add(id, bytes, bytes);
            Object.assign(FileManager.list[id], {filename:id, dynamicLink:true, dataType:"glb", proceduralBake:true});
            this.proceduralModel = {...source, mode:"frozen", file:id};
            this.rebuild(); markSitchDirty();
            await this._vehicleReady;
        } finally {if (!this._vehicleDisposed) this.vehicleControls.freeze.enable();}
    },
};
