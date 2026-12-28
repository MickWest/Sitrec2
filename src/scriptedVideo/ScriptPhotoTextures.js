import {LinearMipmapLinearFilter, MirroredRepeatWrapping, NoColorSpace, RepeatWrapping, TextureLoader} from "three";
import {SITREC_APP} from "../configUtils";

// Physical repeat in metres, measured mean luma (raw WebP channels),
// detail contrast, minimum projected pixels per metre. Ground finishes
// already have their own metric coordinates and material response.
export const surfaceMaps = {
    skin:       [.115, .50515, 4.8, 32],
    knit:       [.32,  .61801, 2.6, 12],
    denim:      [.23,  .25951, 2.9, 15],
    hair:       [.092, .19853, 3.6, 32],
    leather:    [.19,  .28170, 4.2, 20],
    clearcoat:  [.96,  .67308, 5.6,  3],
    helicopter: [2.4,  .21917, 15.,  1],
    airliner:   [4.3,  .82502, 12., .6],
    alloy:      [.42,  .66715, 4.4,  7],
    rubber:     [.29,  .20982, 5.5,  8],
    glass:      [.81,  .43013, 5.2,  5],
    concrete:   [12, 0, 0, 1],
    cladding:   [6, 0, 0, 1],
};

// Only select a finish after the model classifier has excluded markings,
// emitters, screens, etc. A name like "paint" alone cannot identify a model.
export function surfaceMapName(kind, material, mesh) {
    switch (kind) {
        case "concrete": case "cladding": case "skin": case "denim": case "hair": case "leather": return kind;
        case "cloth": return "knit";
        case "roof": return "cladding";
        case "metal": case "rubber": case "glass": case "paint": case "airframe": break;
        default: return null;
    }
    const name = material.name;
    const roadPaint = /^(?:body|cargo) paint$/i.test(name);
    const aircraftPaint = /^(?:(?:fuselage|airframe|wing(?: upper| underside)?|nacelle) paint|midnight navy)$/i.test(name);
    for (let o = mesh; o && !o.isScene; o = o.parent) {
        const u = o.userData;
        const p = u?.parameters ?? u?.sitrecVehicleRecipe?.parameters;
        const road = p?.vehicleType === "car" || p?.vehicleType === "truck";
        const helicopter = u?.md900Preset || p?.vehicleType === "helicopter" ||
            (p?.vehicleType === "aircraft" && p.rotorLayout && p.rotorLayout !== "none");
        const aircraft = u?.airlinerPreset || p?.vehicleType === "aircraft" || helicopter;
        if (!road && !aircraft) continue;
        if (kind === "glass") return "glass";
        if (kind === "metal") return "alloy";
        if (kind === "rubber") return /\b(?:tires?|tyres?|rubber)\b/i.test(name) ? "rubber" : null;
        if (road && roadPaint) return "clearcoat";
        if (aircraft && aircraftPaint) return helicopter ? "helicopter" : "airliner";
        return null;
    }
    return null;
}

// Called inside the actual Main draw with the overridden projection and the
// current target height. A sub-pixel aircraft on the map needs no paint file.
// Ease in microdetail as its footprint becomes resolvable during a zoom.
export function surfaceWeight(name, mesh, geometry, camera, height) {
    const matrix = mesh.modelViewMatrix;
    const e = matrix.elements, centre = geometry.boundingSphere?.center;
    const z = e[14] + (centre ? e[2]*centre.x + e[6]*centre.y + e[10]*centre.z : 0);
    const depth = camera.isOrthographicCamera ? 1 : Math.max(camera.near, -z);
    const pixels = Math.abs(camera.projectionMatrix.elements[5]) * height / (2 * depth);
    const radius = geometry.boundingSphere?.radius;
    const extent = radius ? 2 * radius * matrix.getMaxScaleOnAxis() * pixels : Infinity;
    const t = Math.min(pixels / surfaceMaps[name][3], extent / 4);
    const w = Math.min(1, Math.max(0, t - 1));
    return w * w * (3 - 2 * w);
}

async function detailTexture(name) {
    const path = "data/images/ScriptMaterials/" + name + "-v1.webp";
    let url = SITREC_APP + path, local;
    if (typeof window !== "undefined" && window.location.protocol === "file:" && window.fileSystemDirectoryHandle) {
        const {fileSystemFetch} = await import("../fileSystemFetch");
        const response = await fileSystemFetch(path, {responseType: "arraybuffer"});
        url = local = URL.createObjectURL(await response.blob());
    }
    try {
        const texture = await new TextureLoader().loadAsync(url);
        texture.colorSpace = NoColorSpace;
        texture.wrapS = texture.wrapT = name === "concrete" || name === "cladding" ? RepeatWrapping : MirroredRepeatWrapping;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.anisotropy = 4;
        return texture;
    } finally {
        if (local) URL.revokeObjectURL(local);
    }
}

// One owner per preview or export. A discovery draw queues names only. The
// compositor awaits a whole batch after all synchronous view hooks unwind.
export class ScriptPhotoTextures {
    maps = new Map();
    missing = new Set();

    request(name) {
        if (!this.maps.has(name)) this.missing.add(name);
    }

    async loadMissing() {
        if (this.loading) return this.loading;
        const names = Array.from(this.missing);
        this.loading = this.loadBatch(names);
        try {
            return await this.loading;
        } finally {
            this.loading = null;
        }
    }

    async loadBatch(names) {
        const results = await Promise.allSettled(names.map(detailTexture));
        const failed = results.findIndex(r => r.status === "rejected");
        if (this.closed || failed !== -1) {
            for (const r of results) r.value?.dispose();
            if (this.closed) throw new Error("Script capture closed.");
            throw new Error("Could not load the " + names[failed] + " surface texture. Please retry.");
        }
        names.forEach((name, i) => {
            this.maps.set(name, results[i].value);
            this.missing.delete(name);
        });
        return names;
    }

    dispose() {
        this.closed = true;
        for (const texture of this.maps.values()) texture.dispose();
        this.maps.clear();
        this.missing.clear();
    }
}
