import {
    Box3, CanvasTexture, EdgesGeometry, Euler, Group, LineBasicMaterial, LineSegments, MathUtils, Mesh, Points,
    PMREMGenerator, PointsMaterial, Quaternion, Sprite, SpriteMaterial, Vector3, WireframeGeometry,
} from "three";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {prepareVehicle} from "../../tools/vehicles/generator.js";
import {createVehiclePreview} from "../../tools/vehicles/preview.js";
import {disposeVehicle} from "../../tools/vehicles/vehicle.js";
import {withSRGBInputs} from "../../tools/vehicles/designColors.js";
import {isFixture} from "../../tools/vehicles/fixtureParameters.js";
import {FileManager} from "../Globals";
import {parseModelData} from "../ModelLoader";
import {buildAssetURL} from "../release/assetURL";
import {createObjectGeometry} from "../ObjectDesign";
import {createObjectMaterial, objectMaterialMethods} from "../ObjectMaterial";

// FileManager.loadAsset registers files in the sitch. Browsing must leave its
// contents alone, even for a stock model the user has never opened before.
export async function previewAsset(source, models, signal) {
    const entry = source.kind === "model" && models[source.name];
    const file = source.kind === "procedural" ? source.file : entry?.file ?? source.name;
    const loaded = FileManager.list[file];
    if (loaded?.data) return parseModelData(loaded.filename ?? file, loaded.data);
    if (!entry || entry.file === source.name || !file.startsWith("data/models/")) {
        throw new Error("This file is unavailable. Drop it into the sitch again to use it.");
    }
    const response = await fetch(buildAssetURL(file), {signal});
    if (!response.ok) throw new Error(`Could not load ${source.name} (${response.status}).`);
    return parseModelData(file, await response.arrayBuffer());
}

// The scene's point and splat shaders use the view camera and terrain uniforms.
// Draw the original PLY samples as points in the studio's local coordinates.
function prepareAsset(asset, pointLight) {
    let root = asset.scene, lightOnly = false, points = false, reflective = false;
    if (asset.format === "ply" && !root.userData.sitrecPlyHasFaces) {
        disposeVehicle(root);
        root = new Group();
        const cloud = new Points(asset.source, new PointsMaterial({size: 2, sizeAttenuation:false,
            vertexColors:!!asset.source.getAttribute("color")}));
        cloud.rotateX(-Math.PI / 2);
        root.add(cloud);
        points = true;
    }
    root.traverse(part => {
        if (part.isLight) part.visible = false;
        if (part.material?.metalness > .5) reflective = true;
    });
    const bounds = new Box3().setFromObject(root);
    if (pointLight || bounds.isEmpty()) {
        // A point light has no surface or dimensions. Preview the glow on a dark background.
        disposeVehicle(root);
        root = new Group();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 128;
        const ctx = canvas.getContext("2d");
        const halo = ctx.createRadialGradient(64,64,0,64,64,64);
        for (const [at, color] of [[0,"white"],[.13,"white"],[.23,"#f5fdff93"],[.6,"#83ccff35"],[1,"#83ccff00"]]) halo.addColorStop(at,color);
        ctx.fillStyle = halo;
        ctx.fillRect(0,0,128,128);
        root.add(new Sprite(new SpriteMaterial({map:new CanvasTexture(canvas), transparent:true})));
        bounds.setFromCenterAndSize(new Vector3(), new Vector3(1,1,1));
        lightOnly = true;
    }
    return {root, bounds, lightOnly, points, reflective, ...(points || lightOnly ? {sweepBounds:bounds} : {})};
}

function geometryModel(design) {
    const {source, material} = design;
    const mesh = createObjectGeometry(source);
    mesh.computeBoundingBox();
    const bounds = mesh.boundingBox;
    let drawable;
    const lines = material.wireframe || material.edges;
    if (lines) {
        const geometry = material.wireframe ? new WireframeGeometry(mesh) : new EdgesGeometry(mesh);
        mesh.dispose();
        drawable = new LineSegments(geometry, new LineBasicMaterial({transparent:true, opacity:material.opacity}));
    } else {
        drawable = new Mesh(mesh, withSRGBInputs(() =>
            createObjectMaterial(material.type.toLowerCase(), material.parameters, material)));
    }
    const root = new Group();
    root.add(drawable);
    return {root, bounds, ...(lines ? {sweepBounds:bounds} : {}), surface:drawable.material};
}

function updateGradient(material, params, bounds, orientation) {
    const uniforms = material?.uniforms;
    if (!uniforms?.gradientMap) return;
    const direction = params.gradientDirection;
    const leading = direction === "Leading Edge";
    const motion = leading || direction === "Motion Forward";
    const size = bounds.getSize(new Vector3());
    const half = Math.max(.00001, (motion ? size.z : size.y) / 2);
    const axis = uniforms.gradientDir.value;
    if (motion) axis.set(0,0,-1); else axis.set(0,-1,0);
    if (direction !== "World Down") axis.applyQuaternion(orientation);
    const center = bounds.getCenter(uniforms.gradientCenter.value).applyQuaternion(orientation);
    if (!leading) center.addScaledVector(axis, params.shift / 100 * half * 2);
    uniforms.gradientHalfHeight.value = half;
    uniforms.gradientShift.value = leading ? params.shift / 100 : 0;
    uniforms.useLeadingEdge.value = leading ? 1 : 0;
}

export function createObjectPreview(mount, models) {
    const preview = createVehiclePreview(mount);
    const {studio} = preview;
    let overrides, rest, environment;
    function resetMaterial() {
        overrides?.restoreModelSourceMaterials();
        overrides?.material?.dispose();
        overrides = undefined;
    }
    function update(design, {fit = false, geometry = false, keepOrbit = false} = {}) {
        const {source, transform, material} = design;
        const shape = source.kind === "geometry";
        const p = source.recipe?.parameters;
        if (source.mode === "procedural" && isFixture(p)) {
            const current = preview.model;
            if (!current?.updateFixture || current.recipe.parameters.lightType !== p.lightType) {
                preview.set(source.recipe, {keepView:!!current?.updateFixture});
                rest = preview.model.root.quaternion.clone();
            } else {
                current.updateFixture(p);
                current.bounds.setFromObject(current.root);
            }
        }
        if (shape && geometry) {
            const flat = ["circle","ring","torus"].includes(source.shape);
            const direction = source.shape === "tetrahedron" ? [-1,.25,.4] : flat ? [-.45,.45,1] : [-1.2,.8,1.5];
            preview.setObject(geometryModel(design), {direction,
                night:material.wireframe || material.edges, keepView:keepOrbit || !fit});
            rest = preview.model.root.quaternion.clone();
        }
        const {root, bounds, surface, lightOnly, points} = preview.model;
        preview.model.animation = source.animation;
        resetMaterial();
        if (!shape && !lightOnly && !points && (material.applyMaterial || design.displayMode !== "normal")) {
            overrides = {...objectMaterialMethods, model:root, common:{applyMaterial:material.applyMaterial, modelDisplayMode:design.displayMode}};
            if (material.applyMaterial) overrides.material = withSRGBInputs(() =>
                createObjectMaterial(material.type.toLowerCase(), material.parameters, material));
            overrides.applyMaterialToModel();
        }
        const reflective = shape || material.applyMaterial ? material.type === "envMap" : preview.model.reflective;
        if (reflective && !environment) {
            const room = new RoomEnvironment();
            const generator = new PMREMGenerator(studio.renderer);
            environment = generator.fromScene(room);
            room.dispose();
            generator.dispose();
        }
        studio.scene.environment = reflective ? environment.texture : null;
        const angles = [transform.rotateX, transform.rotateY, transform.rotateZ].map(MathUtils.degToRad);
        const rotation = new Quaternion().setFromEuler(new Euler(...angles, "YXZ"));
        root.quaternion.copy(rotation).multiply(rest);
        updateGradient(surface ?? overrides?.material, material.parameters, bounds, rotation);
        preview.refresh({fit, keepOrbit});
        const size = bounds.getSize(new Vector3());
        if (transform.lengthM > 0 && size.z > 0) size.multiplyScalar(transform.lengthM / size.z);
        return {size, lightOnly, points};
    }
    return {
        get root() {return preview.model?.root;},
        async select(design, signal, keepView = false) {
            const {source} = design;
            // Keep pan, orbit and relative magnification when the two models
            // have different local origins or use different units.
            const {camera,controls} = studio;
            const direction = camera.position.clone().sub(controls.target).normalize().toArray();
            const previous = keepView === "compare" && preview.model && studio.framing(direction);
            if (isFixture(source.recipe?.parameters)) {
                // A frozen fixture's editable settings can differ from its
                // GLB snapshot. Preview the same settings as the live object.
                resetMaterial();
                preview.set(source.recipe,{keepView});
            } else if (source.kind === "model" || source.mode === "frozen") {
                const asset = await previewAsset(source, models, signal);
                if (signal.aborted) {disposeVehicle(asset.scene); return;}
                const model = prepareAsset(asset, models[source.name]?.file === "data/models/point-light.glb");
                resetMaterial();
                const underside = source.name === "TR-3B" || source.name === "TR-3B (lit)";
                preview.setObject(model, {night:model.lightOnly, keepView, direction:underside ? [-.65,-.8,1] : undefined});
            } else if (source.recipe?.parameters.vehicleType === "light" && !isFixture(source.recipe.parameters)) {
                resetMaterial();
                const model = prepareAsset({scene:new Group()},true);
                const {lampColor,intensity} = source.recipe.parameters;
                const glow = model.root.children[0].material;
                glow.color.set(lampColor);
                glow.opacity = Math.min(1,Math.sqrt(intensity/900));
                model.root.children[0].scale.setScalar((intensity/900)**.25);
                preview.setObject(model,{night:true,keepView});
            } else if (source.kind === "procedural") {
                await prepareVehicle(source.recipe);
                if (signal.aborted) return;
                resetMaterial();
                preview.set(source.recipe,{keepView});
            }
            if (previous) {
                // Preserve zoom relative to each side's normal fit. A rotor
                // parked fore/aft can project much wider than one parked across.
                const next = studio.framing(direction);
                for (const point of [camera.position, controls.target])
                    point.sub(previous.sphere.center).multiplyScalar(next.distance/previous.distance).add(next.sphere.center);
                camera.far = Math.max(3000,next.distance*30);
                camera.updateProjectionMatrix();
                controls.update();
            }
            if (preview.model) rest = preview.model.root.quaternion.clone();
            return update(design, {fit: !keepView, geometry: true});
        },
        update,
        setView(view) {
            const {sweepBounds,bounds} = preview.model;
            studio.fit(sweepBounds ?? bounds,{view});
            studio.render({mode:"visible"});
        },
        thumbnail: () => preview.thumbnail(),
        dispose() {
            resetMaterial();
            preview.dispose();
            environment?.dispose();
        },
    };
}
