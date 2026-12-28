import {Color, DataTexture, FloatType, Material, Matrix4, NearestFilter, RGBAFormat, Vector3, Vector4} from "three";
import {Globals} from "../Globals";
import {getLocalUpVector} from "../SphericalMath";
import {shadeGround} from "./ScriptPhotoGround";
import {shadeModel} from "./ScriptPhotoModels";
import {ScriptPhotoClassification} from "./ScriptPhotoClassification";
import {ScriptPhotoTextures, surfaceMaps, surfaceWeight} from "./ScriptPhotoTextures";

// Estimate how much of the ambient hemisphere is blocked by nearby
// folds. Bin the undeformed surface in 2 cm cells, then approximate each
// occupied cell by a small disc at its sample centroid. The result shares
// the rest texture's unused fourth channel and follows the posed triangles.
function bakeCavities(data, p, normal) {
    if (!normal || !p.length) return;
    const step = .02;
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = new Vector3(-Infinity, -Infinity, -Infinity);
    const point = new Vector3();
    for (let i = 0; i < p.length; i += 3) {
        point.fromArray(p, i);
        low.min(point);
        high.max(point);
    }
    // Two empty cells around the grid let the sampling loop skip bounds checks.
    const size = high.sub(low).divideScalar(step).floor().addScalar(5);
    const row = size.x, plane = row * size.y;
    const count = plane * size.z;
    if (!Number.isFinite(count) || count > 1_000_000) return;
    const grid = new Float32Array(count * 4);
    const cells = new Uint32Array(p.length / 3);
    for (let i = 0; i < p.length; i += 3) {
        point.fromArray(p, i).sub(low).divideScalar(step).floor().addScalar(2);
        const offset = 4 * (point.x + point.y * row + point.z * plane);
        cells[i / 3] = offset;
        grid[offset] += p[i];
        grid[offset+1] += p[i+1];
        grid[offset+2] += p[i+2];
        grid[offset+3]++;
    }
    const offsets = [];
    for (let z = -2; z <= 2; ++z) for (let y = -2; y <= 2; ++y) for (let x = -2; x <= 2; ++x) {
        offsets.push(4 * (x + y * row + z * plane));
    }
    for (let i = 0; i < p.length; i += 3) {
        const cell = cells[i / 3];
        let blocked = 0;
        for (const delta of offsets) {
            const j = cell + delta;
            const n = grid[j+3];
            if (!n) continue;
            const x = grid[j] / n - p[i], y = grid[j+1] / n - p[i+1], z = grid[j+2] / n - p[i+2];
            // Ignore the tangent plane with a 1 mm bias. Weight by the
            // projected solid angle and taper to zero over 2.5 cells.
            const height = x * normal[i] + y * normal[i+1] + z * normal[i+2] - .001;
            if (height <= 0) continue;
            const d2 = (x*x + y*y + z*z) / (step * step);
            if (d2 < 6.25) blocked += height / step * (1 - d2 / 6.25) / ((d2 + .35) * Math.sqrt(d2));
        }
        data[i / 3 * 4 + 3] = 1 - Math.exp(-.74 * blocked);
    }
}

// A CPU-posed person has a fresh position buffer at each pose. Index the
// undeformed surface by gl_VertexID, leaving the actual geometry untouched.
function restTexture(positions, normal) {
    const count = positions.length / 3;
    const width = Math.min(count, 1024), height = Math.ceil(count / width);
    const data = new Float32Array(width * height * 4);
    for (let i = 0; i < count; i++) {
        data[i * 4] = positions[i * 3];
        data[i * 4 + 1] = positions[i * 3 + 1];
        data[i * 4 + 2] = positions[i * 3 + 2];
    }
    bakeCavities(data, positions, normal);
    const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
    texture.minFilter = texture.magFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
}

// A draw-only material inherits the source's current maps, uniforms, defines,
// side, depth, clipping and other state, including per-draw onBeforeRender
// changes. Own its WebGL identity and disposal listeners. Material.clone()
// drops compile callbacks and can duplicate a tile's shared uniforms.
export function photoVariant(source, kind, uniforms) {
    const {id, uuid} = new Material();
    const variant = Object.create(source, {
        id: {value: id}, uuid: {value: uuid},
        _listeners: {value: undefined, writable: true},
    });
    const mapped = !!uniforms.scriptDetailMap;
    const shared = !!uniforms.scriptPolarScale;
    const suffix = ".scriptPhoto." + kind + (mapped ? ".mapped" : "") + (shared ? ".shared" : "");
    variant.customProgramCacheKey = () => source.customProgramCacheKey() + suffix;
    variant.onBeforeCompile = (shader, renderer) => {
        shader.uniforms = {...shader.uniforms};
        source.onBeforeCompile(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        if (kind === "concrete") shadeGround(shader, kind);
        else if (!shadeModel(shader, kind, mapped, shared)) throw new Error("Unsupported photorealistic material: " + kind);
    };
    return variant;
}

export class ScriptPhotoMaterials {
    constructor() {
        this.textures = new ScriptPhotoTextures();
        this.classification = new ScriptPhotoClassification();
        this.skins = new WeakMap();
        this.polarScale = {value: 1};
        this.environment = {
            scriptPhotoSky: {value: new Color(0)},
            scriptSunDirection: {value: new Vector3()},
        };
        this.shared = new Map();
        this.variants = new Map();
        this.distant = new Map();
        this.rest = new Map();
        this.cacheFrame = 0;
        this.feet = Array.from({length: 8}, () => new Vector3());
        this.footCount = {value: 0};
    }

    // Direct illumination, shadows, lamps and moonlight stay in Three's
    // lighting path. Only the sky reflection needs a scene sample.
    updateEnvironment(view, sky, lights = Globals) {
        const radiance = this.environment.scriptPhotoSky.value;
        const direction = this.environment.scriptSunDirection.value;
        radiance.setRGB(0, 0, 0);
        direction.set(0, 0, 0);
        if (!sky) return;
        const ambient = lights.ambientLight;
        const sun = lights.sunLight;
        if (!ambient?.visible || !(ambient.intensity > 0) || !ambient.layers.test(view.camera.layers) ||
            !sun?.position.lengthSq()) return;
        // Sitrec's global position encodes the ECEF direction even when
        // shadow rendering hides that light and uses an anchored viewSun.
        direction.copy(sun.position).normalize();
        radiance.copy(sky).convertSRGBToLinear().multiply(ambient.color).multiplyScalar(ambient.intensity / Math.PI);
    }

    prepare(actors, view, sky) {
        this.cacheFrame++;
        this.updateEnvironment(view, sky);
        this.polarScale.value = Globals ? (Globals.equatorRadius / Globals.polarRadius) ** 2 : 1;
        if (this.hadSkins) this.skins = new WeakMap();
        this.hadSkins = false;
        for (const a of actors ?? []) {
            if (!a.root?.visible) continue;
            for (const skin of a.rig.skins ?? []) {
                this.hadSkins = true;
                this.skins.set(skin.geometry, {skin, phone: a.rig.phone});
            }
        }
        // Bound GPU lifetime when objects leave the scene or change finish.
        if (this.cacheFrame % 30 === 0) {
            const usedRest = this.rest.size ? new Set() : null;
            this.prune(this.variants, usedRest);
            this.prune(this.distant, usedRest);
            this.prune(this.shared, usedRest);
            for (const [positions, texture] of this.rest) {
                if (usedRest.has(texture)) continue;
                texture.dispose();
                this.rest.delete(positions);
            }
        }
    }

    prune(cache, usedRest) {
        for (const [key, slots] of cache) {
            for (const [slot, entry] of slots) {
                if (entry.used < this.cacheFrame - 30) {
                    entry.variant.dispose();
                    slots.delete(slot);
                } else if (entry.rest) usedRest.add(entry.rest);
            }
            if (!slots.size) cache.delete(key);
        }
    }

    positionFeet(actors, camera) {
        let count = 0;
        for (const a of actors ?? []) {
            if (!a.root?.visible) continue;
            for (const {shoe} of a.rig.limbs ?? []) {
                if (shoe && count < this.feet.length) {
                    this.feet[count++].setFromMatrixPosition(shoe.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
                }
            }
        }
        this.footCount.value = count;
    }

    // Choose detail for the submitted material slot at its current screen scale.
    select(source, object, geometry, camera, height) {
        const posed = this.hadSkins && this.skins.has(geometry);
        const surface = this.classification.get(source, object, posed);
        if (!surface?.map) return surface;
        const {kind, map} = surface;
        const weight = surfaceWeight(map, object, geometry, camera, height);
        if (weight > 0) {
            this.textures.request(map);
            return {kind, map, weight};
        }
        if (map === "concrete" || map === "cladding") return null;
        // Two views can need different levels of detail on every frame.
        return {kind: posed ? "soft" : kind, map: null, distant: true};
    }

    // Identical source and finish can reuse a Three material, avoiding a
    // material switch and uniform refresh for each part of the same model.
    // Each rendering context retains its own compiled WebGL program.
    sharedVariant(source, kind) {
        let slots = this.shared.get(source);
        if (!slots) this.shared.set(source, slots = new Map());
        let entry = slots.get(kind);
        if (!entry) {
            const variant = photoVariant(source, kind, {...this.environment, scriptPolarScale: this.polarScale});
            entry = {variant, kind};
            slots.set(kind, entry);
        }
        entry.used = this.cacheFrame;
        return entry.variant;
    }

    forDraw(source, object, geometry, selection) {
        if (!selection) return source;
        const {kind, map, weight} = selection;
        // Keep object-specific uniforms private. In particular, mapped
        // surfaces have per-mesh fade weights and sometimes a rest pose.
        if (!map && kind !== "soft" && !source.transparent && !source.userData?.stableShadowReceiverInstalled &&
            !object.receiveShadow && !object.isSkinnedMesh && !Object.hasOwn(object, "onBeforeRender")) {
            return this.sharedVariant(source, kind);
        }
        const texture = this.textures.maps.get(map);
        if (map && !texture) throw new Error("Missing surface texture " + map);
        const actor = map && this.skins.get(geometry);
        const skin = actor?.skin;
        const positions = skin?.position;
        // A replacement rig can reuse geometry with a different rest pose.
        let rest = positions && this.rest.get(positions);
        if (positions && !rest) {
            rest = restTexture(positions, skin.normal);
            this.rest.set(positions, rest);
        }
        const cache = selection.distant ? this.distant : this.variants;
        let slots = cache.get(object);
        if (!slots) cache.set(object, slots = new Map());
        let entry = slots.get(source);
        if (!entry || entry.kind !== kind || entry.rest !== rest || entry.map !== map || entry.texture !== texture) {
            entry?.variant.dispose();
            const uniforms = kind === "concrete" ? {} : {...this.environment};
            if (kind === "concrete") {
                uniforms.scriptConcreteMap = {value: texture};
                uniforms.scriptFootCount = this.footCount;
                uniforms.scriptFeet = {value: this.feet};
            } else if (map === "cladding") {
                uniforms.scriptCladdingMap = {value: texture};
            } else if (map) {
                const [size, mean, contrast] = surfaceMaps[map];
                uniforms.scriptDetailMap = {value: texture};
                uniforms.scriptDetailParams = {value: new Vector4(size, mean, contrast, weight)};
            }
            if (rest) uniforms.scriptRestMap = {value: rest};
            if (kind === "skin") {
                uniforms.scriptPhonePose = {value: new Matrix4()};
                uniforms.scriptPhoneBounds = {value: new Vector3()};
            }
            const up = new Vector3();
            if (kind !== "concrete") uniforms.scriptPhotoUp = {value: up};
            const variant = photoVariant(source, kind, uniforms);
            entry = {kind, variant, up, rest, map, texture, params: uniforms.scriptDetailParams?.value,
                phonePose: uniforms.scriptPhonePose?.value, phoneBounds: uniforms.scriptPhoneBounds?.value};
            slots.set(source, entry);
        }
        if (kind !== "concrete") {
            const p = entry.up.setFromMatrixPosition(object.matrixWorld);
            if (p.lengthSq() > 1) p.copy(getLocalUpVector(p));
            else p.set(0, 1, 0);
        }
        if (entry.phoneBounds) {
            // Both meshes are children of the rig. Stay in local metres
            // so a few millimetres at the fingertips remain significant.
            const phone = actor?.phone;
            const box = phone?.visible && phone.getObjectByName("Case")?.geometry?.parameters;
            if (box) {
                entry.phonePose.copy(phone.matrix).invert();
                entry.phoneBounds.set(box.width, box.height, box.depth).multiplyScalar(.5);
            } else entry.phoneBounds.set(0, 0, 0);
        }
        if (entry.params) entry.params.w = weight;
        entry.used = this.cacheFrame;
        return entry.variant;
    }

    dispose() {
        for (const cache of [this.variants, this.distant, this.shared]) {
            for (const slots of cache.values()) {
                for (const {variant} of slots.values()) variant.dispose();
            }
            cache.clear();
        }
        this.classification = new ScriptPhotoClassification();
        for (const texture of this.rest.values()) texture.dispose();
        this.rest.clear();
        this.textures.dispose();
    }
}
