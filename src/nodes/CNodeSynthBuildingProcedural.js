// A synthetic building (CNodeSynthBuilding) can draw a procedural building from the Custom
// Object Designer (tools/vehicles/buildings.js) in place of its plain box. The handles keep their
// meaning: the four corners give the footprint, Roof Edge Height the wall height, and Ridgeline
// Height the top of the roof. The design is built at the size of the footprint, then each vertex
// is mapped bilinearly into the four corners, so the building fills any four-sided footprint.
//
// Model axes (tools/vehicles/buildings.js): X across the gable ends, from corner 0 to corner 1;
// Z along the ridge, from the edge 0-1 to the edge 2-3; Y up.
//
// Installed on CNodeSynthBuilding.prototype via Object.assign.

import {allowAnimationProperties} from "../timeline/AnimationControls";
import {BufferAttribute, Vector3} from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {GROUND_PRESETS, groundShapeGroup} from "../../tools/vehicles/groundParameters";
import {CustomManager, Globals, NodeMan, setRenderOne, Synth3DManager} from "../Globals";
import {getLocalUpVector} from "../SphericalMath";
import {facadeLOD} from "../procedural/FacadeLOD";
import {t} from "../i18n";

export const BOX_BUILDING = "box";
// The palette consumes dimensions before the model generator loads. Include
// the shape defaults here so even presets containing just overrides (office
// blocks, hangars) place the same building as the designer preview.
export const BUILDING_PRESETS = GROUND_PRESETS
    .filter(p => p.category.endsWith("· Buildings") || p.parameters.groundKind === "garage")
    .map(preset => ({...preset, parameters: presetDesign(preset)}));
// The handles set these; a saved design does not hold them.
const SHAPE_KEYS = new Set(["width", "length", "height", "storeyHeight", "roofRise", "overallScale"]);

let generator = null, loading = null;
export function loadGenerator() {
    loading ??= import(/* webpackChunkName: "vehicle-generator" */ "../procedural/BuildingGenerator")
        .then(module => (generator = module))
        .catch(error => {loading = null; throw error;});
    return loading;
}

// Keep only the design values that differ from shape keys, as plain JSON values.
export function readBuildingParameters(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([key, v]) =>
        !SHAPE_KEYS.has(key) && ["number", "string", "boolean"].includes(typeof v) &&
        (typeof v !== "number" || Number.isFinite(v))));
}

// A preset's whole design: the defaults of its kind, then the preset's own values. A preset
// holds only its changes from those defaults, so its size is not in preset.parameters alone.
export function presetDesign(preset) {
    const defaults = Object.fromEntries(groundShapeGroup(preset.parameters).fields.map(f => [f.key, f.value]));
    const design = {...defaults, ...preset.parameters};
    if (design.storeys) design.height = design.storeys * design.storeyHeight;
    return design;
}

export const proceduralBuildingMethods = {
    preRender(view) {
        const lod = this.solidMesh?.geometry?.facadeLOD;
        if (!lod || !view.metersToPixels || this.materialWireframe) return;
        lod.update(view, this.meshLocalOrigin);
    },

    postRender() {
        this.solidMesh?.geometry?.facadeLOD?.restore();
    },

    isProceduralBuilding() {
        return !!this.buildingPreset();
    },

    buildingPreset() {
        return this.buildingType && this.buildingType !== BOX_BUILDING
            ? BUILDING_PRESETS.find(p => p.id === this.buildingType) : undefined;
    },

    // The preset's parameters, then the changes made in the Design folder.
    buildingDesign() {
        const preset = this.buildingPreset();
        return preset ? {...preset.parameters, ...this.buildingParameters} : null;
    },

    // Called at the end of buildMesh. The box mesh stays until the generator has loaded.
    applyProceduralMesh() {
        if (!this.solidMesh || !this.isProceduralBuilding()) return;
        if (this.wireframe) this.wireframe.visible = this.editMode;
        if (!generator) {
            if (!this._waitingForGenerator) {
                this._waitingForGenerator = true;
                Globals.pendingActions++;
                loadGenerator().then(() => {
                    if (NodeMan.get(this.id, false) === this) {this.buildMesh(); setRenderOne(true);}
                }).catch(error => console.error("Could not load the building generator", error))
                    .finally(() => {this._waitingForGenerator = false; Globals.pendingActions--;});
            }
            return;
        }
        if (this.vertices.length < 8) return;
        const geometry = this.buildProceduralGeometry();
        if (!geometry) return;
        const old = this.solidMesh;
        old.geometry.dispose();
        (Array.isArray(old.material) ? old.material : [old.material]).forEach(m => m.dispose());
        old.geometry = geometry.geometry;
        old.material = geometry.materials;
    },

    buildProceduralGeometry() {
        const corners = [0, 1, 2, 3].map(i => this.vertices[i].position);
        const origin = this.meshLocalOrigin, up = getLocalUpVector(origin);
        // The highest ground corner, chosen as recalculateVerticesFromTerrain chooses it. Not
        // this.highPoint: a drag sets that only after buildMesh, so it lags one step behind.
        const refUp = getLocalUpVector(corners[0]), rise = c => c.clone().sub(corners[0]).dot(refUp);
        const high = corners.reduce((a, b) => rise(b) > rise(a) ? b : a);
        const level = v => v.clone().sub(up.clone().multiplyScalar(v.dot(up)));
        const mid01 = corners[0].clone().add(corners[1]).multiplyScalar(.5);
        const mid23 = corners[2].clone().add(corners[3]).multiplyScalar(.5);
        const firstWidth = level(corners[1].clone().sub(corners[0])).length();
        const width = (firstWidth + level(corners[2].clone().sub(corners[3])).length()) / 2;
        const length = level(mid23.sub(mid01)).length();
        if (!(width > .01 && length > .01)) return null;

        const model = generator.buildVehicle({...this.buildingDesign(), width, length,
            height: this.roofAGL, storeyHeight: undefined, roofRise: this.rooflineHeightAGL, overallScale: 1});
        const p = model.root.userData.parameters;
        model.root.updateMatrixWorld(true);
        const pieces = [], materials = [], ground = new Vector3(), point = new Vector3();
        model.root.traverse(object => {
            if (!object.isMesh || object.userData.thermalOnly) return;
            const piece = (object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone()).applyMatrix4(object.matrixWorld);
            for (const name of Object.keys(piece.attributes))
                if (name !== "position" && name !== "facadeUV") piece.deleteAttribute(name);
            if (p.groundKind === "ribbedTower" && !piece.hasAttribute("facadeUV"))
                piece.setAttribute("facadeUV", new BufferAttribute(new Float32Array(piece.attributes.position.count*2), 2));
            const position = piece.attributes.position;
            for (let i = 0; i < position.count; i++) {
                const u = position.getX(i) / p.width + .5, v = position.getZ(i) / p.length + .5, y = position.getY(i);
                ground.set(0, 0, 0)
                    .addScaledVector(corners[0], (1 - u) * (1 - v)).addScaledVector(corners[1], u * (1 - v))
                    .addScaledVector(corners[2], u * v).addScaledVector(corners[3], (1 - u) * v);
                // Walls stretch from the ground under them to the roof edge, which is level at
                // roofAGL above the highest corner; the roof above it keeps its shape.
                const drop = -ground.clone().sub(high).dot(up);
                const h = y <= p.height ? y * (p.height + drop) / p.height : y + drop;
                point.copy(ground).addScaledVector(up, h).sub(origin);
                position.setXYZ(i, point.x, point.y, point.z);
            }
            piece.computeVertexNormals();
            pieces.push(piece);
            // The building's Material Type, opacity and flags, in the design's color. Lit windows
            // keep their glow (a basic material has none: it shows the lit color unshaded).
            // The generator decodes its sRGB colors to linear (withSRGBInputs). createMaterial
            // takes sRGB values, as the box's hex colors are while color management is off, and
            // its output patch decodes them once. So encode them back, or they decode twice.
            const source = object.material, material = this.createMaterial(source.color.clone().convertLinearToSRGB());
            material.name = object.name;
            material.side = source.side;
            if (source.emissive && material.emissive) {
                material.emissive.copy(source.emissive).convertLinearToSRGB();
                material.emissiveIntensity = source.emissiveIntensity;
            }
            materials.push(material);
        });
        model.root.traverse(object => {
            if (object.isMesh) {object.geometry.dispose(); object.material.dispose();}
        });
        if (!pieces.length) return null;
        const geometry = mergeGeometries(pieces, true);
        geometry.facadeLOD = facadeLOD(materials, p, firstWidth, up);
        pieces.forEach(piece => piece.dispose());
        return {geometry, materials};
    },

    // "Building Type" and its Design folder, in the building's menu folder.
    addBuildingTypeControls() {
        const options = {[t("synthBuilding.buildingType.box")]: BOX_BUILDING};
        for (const preset of BUILDING_PRESETS) options[preset.name] = preset.id;
        this.buildingTypeController = this.guiFolder.add(this, "buildingType", options)
            .name(t("synthBuilding.buildingType.label")).tooltip(t("synthBuilding.buildingType.tooltip"))
            .onChange(() => {
                // Only a menu selection applies the new plan's story and roof heights.
                // Loading a sitch and editing through the API retain the supplied heights.
                const preset = this.buildingPreset()?.parameters;
                this.applyBuildingDesign({}, preset?.storeys || preset?.groundKind === "plaza" ? preset : undefined);
            })
            .onFinishChange(() => CustomManager.saveGlobalSettings(true));
        this.rebuildDesignFolder();
    },

    // Undo restores the two roof handles along with the type and Design values.
    setBuildingType(type, parameters = {}, heights) {
        const next = typeof type === "string" ? type : BOX_BUILDING, changes = readBuildingParameters(parameters);
        const same = Object.keys(changes).length === Object.keys(this.buildingParameters).length &&
            Object.entries(changes).every(([key, value]) => this.buildingParameters[key] === value);
        if (next === this.buildingType && same && (!heights ||
            (heights.height === this.roofAGL && heights.roofRise === this.rooflineHeightAGL))) return;
        this.buildingType = next;
        this.buildingTypeController?.updateDisplay();
        this.applyBuildingDesign(changes, heights);
    },

    applyBuildingDesign(changes, heights) {
        this.buildingParameters = changes;
        this.rebuildDesignFolder();
        this.updateBoxOnlyControls();
        if (heights) {
            // The edge update also moves the ridge and rebuilds the mesh.
            this.rooflineHeightAGL = heights.roofRise;
            this.updateRoofEdgeHeight(heights.height);
        } else this.buildMesh();
        setRenderOne(true);
    },

    // Wall Color, Roof Color, Ridgeline Inset and Roof Eaves shape the plain box only. A design
    // has its own colors and roof (its Design folder), so they are hidden while one is in use.
    updateBoxOnlyControls() {
        const box = !this.isProceduralBuilding();
        for (const control of [this.wallColorController, this.roofColorController,
            this.ridgelineInsetController, this.roofEavesController]) control?.[box ? "show" : "hide"]();
    },

    syncStoryHeight() {
        if (!this.storyHeightController || !this.designValues?.storeys) return;
        this.designValues.storeyHeight = this.roofAGL / this.designValues.storeys;
        this.storyHeightController.updateDisplay();
    },

    rebuildDesignFolder() {
        this.storyHeightController = null;
        this.designValues = {};
        if (this.designFolder) {this.designFolder.destroy(); this.designFolder = null;}
        const design = this.buildingDesign();
        if (!design || !this.guiFolder) return;
        this.designFolder = this.guiFolder.addFolder(t("synthBuilding.designFolder.label")).close()
            .tooltip(t("synthBuilding.designFolder.tooltip"));
        // Under Building Type, also when a later change of type makes the folder anew.
        this.buildingTypeController?.domElement.after(this.designFolder.domElement);
        allowAnimationProperties(this.designValues, "wallColor", "roofColor", "plinthColor", "doorColor", "bandColor",
            "windowColor", "litColor", "litFraction");
        for (const field of groundShapeGroup(design).fields) {
            if (SHAPE_KEYS.has(field.key) && field.key !== "storeyHeight") continue;
            this.designValues[field.key] = design[field.key] ?? field.value;
            let control;
            if (field.type === "color") control = this.designFolder.addColor(this.designValues, field.key);
            else if (field.type === "select") control = this.designFolder.add(this.designValues, field.key,
                Object.fromEntries(Object.entries(field.options).map(([key, label]) => [label, key])));
            else if (field.type === "number") control = this.designFolder.add(this.designValues, field.key, field.min, field.max, field.step);
            else control = this.designFolder.add(this.designValues, field.key);
            if (field.key === "storeyHeight") {
                this.storyHeightController = control;
                this.syncStoryHeight();
            }
            control.name(field.label).onChange(value => {
                const typed = field.type === "select" && typeof field.value === "number" ? Number(value) : value;
                if (field.key !== "storeyHeight") this.buildingParameters = {...this.buildingParameters, [field.key]: typed};
                if (field.key === "storeys" || field.key === "storeyHeight")
                    this.updateRoofEdgeHeight(this.designValues.storeys * this.designValues.storeyHeight);
                else this.buildMesh();
                setRenderOne(true);
            }).onFinishChange(() => CustomManager.saveGlobalSettings(true));
            // Undo looks a control up by its key: keep a design's Wall Color apart from the box's.
            control._undoKey = "design." + field.key;
        }
        // A folder made after the building was added needs its undo bindings as well.
        Synth3DManager?.bindElementControls(this);
    },
};
