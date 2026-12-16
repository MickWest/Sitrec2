// The scene and Object Designer both start from these materials. Only the
// scene uses the shared depth and atmospheric uniforms and linear output patch.
import {Color, MeshBasicMaterial, MeshLambertMaterial, NearestFilter, ShaderMaterial, Vector3} from "three";
import {addAreaLightSupport} from "./rendering/LocalLighting";
import {createCheckerboardTexture, createGradientTexture, gradientFragmentShader, gradientVertexShader,
    materialTypes} from "./nodes/CNode3DObjectGeometry";

export function createObjectMaterial(type, values, flags, uniforms) {
    const params = {...values};
    if (type === "gradient") {
        const gradientTexture = createGradientTexture(params.gradientPalette ?? "Ironbow");
        const material = new ShaderMaterial({
            defines: uniforms ? {} : {OBJECT_PREVIEW: 1},
            uniforms: {
                gradientMap: { value: gradientTexture },
                gradientCenter: { value: new Vector3() },
                gradientDir: { value: new Vector3(0, -1, 0) },
                gradientHalfHeight: { value: 1.0 },
                gradientScale: { value: params.scale ?? 100 },
                gradientShift: { value: 0.0 },
                flockPartOrigin: { value: new Vector3() },  // set per part by ObjectFlock
                useLeadingEdge: { value: 0.0 },
                reverseGradient: { value: params.reverse ? 1.0 : 0.0 },
                baseColor: { value: new Color(params.baseColor ?? "black") },
                baseMix: { value: params.baseMix ?? 0.0 },
                // Fully opaque unless something fades it (see the move widget).
                // A ShaderMaterial gets no built-in opacity uniform, so this is
                // what material.opacity has to be mirrored into.
                opacity: { value: 1.0 },
                ...uniforms,
            },
            vertexShader: gradientVertexShader,
            fragmentShader: gradientFragmentShader,
            fog: false,
        });
        material.addEventListener("dispose", () => gradientTexture.dispose());
        return material;
    }
    if (type === "checkerboard") {
        params.map = createCheckerboardTexture(params.color1, params.color2);
        delete params.color1;
        delete params.color2;
    }
    delete params.envMapResolution;
    delete params.sceneReflections;
    const material = new materialTypes[type].m(params);
    if (params.map) material.addEventListener("dispose", () => params.map.dispose());
    material.depthTest = flags.depthTest;
    material.opacity = flags.opacity;
    material.transparent = flags.transparent;
    return material;
}

// These methods only use the model, its source materials, the current material
// and display settings. They can be used on an isolated preview too.
export const objectMaterialMethods = {
    applyMaterialToModel() {
        if (this.model === undefined) {
            return;
        }

        this.model.traverse((child) => {
            if (child.isMesh && !child.userData?.sitrecGaussianSplat) {
                const sourceMaterial = this.getModelSourceMaterial(child);
                const overrideMaterial = this.buildModelOverrideMaterial(sourceMaterial);
                this.setModelMeshMaterial(child, overrideMaterial);
            }
        });

    },

    captureModelSourceMaterials() {
        if (!this.model) {
            return;
        }

        this.model.traverse((child) => {
            if (!child.isMesh || child.userData?.sitrecGaussianSplat) {
                return;
            }

            child.userData ??= {};
            if (child.userData.sitrecSourceMaterial === undefined) {
                child.userData.sitrecSourceMaterial = child.originalMaterial ?? child.material;
            }
            child.originalMaterial = undefined;
        });
    },

    getModelSourceMaterial(child) {
        child.userData ??= {};
        if (child.userData.sitrecSourceMaterial === undefined) {
            child.userData.sitrecSourceMaterial = child.originalMaterial ?? child.material;
            child.originalMaterial = undefined;
        }
        return child.userData.sitrecSourceMaterial;
    },

    buildModelOverrideMaterial(sourceMaterial) {
        const sourceList = Array.isArray(sourceMaterial) ? sourceMaterial : [sourceMaterial];
        const displayMode = this.getModelDisplayMode();

        if (displayMode === "rawTexture") {
            const debugMaterials = sourceList.map((material) => this.createDebugTextureMaterial(material, {
                disableMipmaps: true,
                nearestSampling: true,
            }));
            return Array.isArray(sourceMaterial) ? debugMaterials : debugMaterials[0];
        }

        if (displayMode === "rawTextureMipped") {
            const debugMaterials = sourceList.map((material) => this.createDebugTextureMaterial(material, {
                disableMipmaps: false,
                nearestSampling: false,
            }));
            return Array.isArray(sourceMaterial) ? debugMaterials : debugMaterials[0];
        }

        if (displayMode === "lightingOnly") {
            const lightingMaterials = sourceList.map((material) => this.createLightingOnlyMaterial(material));
            return Array.isArray(sourceMaterial) ? lightingMaterials : lightingMaterials[0];
        }

        if (displayMode === "lambert") {
            const lambertMaterials = sourceList.map((material) => this.createLambertMaterial(material));
            return Array.isArray(sourceMaterial) ? lambertMaterials : lambertMaterials[0];
        }

        if (!this.common.applyMaterial) {
            return sourceMaterial;
        }

        if (this.material?.isShaderMaterial) {
            const sharedMaterials = sourceList.map(() => this.material);
            return Array.isArray(sourceMaterial) ? sharedMaterials : this.material;
        }

        const overrideMaterials = sourceList.map(() => {
            const clone = this.material.clone();
            clone.userData ??= {};
            clone.userData.sitrecOwnedModelOverride = true;
            return clone;
        });
        return Array.isArray(sourceMaterial) ? overrideMaterials : overrideMaterials[0];
    },

    createDebugTextureMaterial(sourceMaterial, options = {}) {
        const disableMipmaps = options.disableMipmaps ?? true;
        const nearestSampling = options.nearestSampling ?? true;
        const sourceDebugMap = sourceMaterial?.map ?? sourceMaterial?.emissiveMap ?? null;
        let debugMap = null;

        if (sourceDebugMap) {
            debugMap = sourceDebugMap.clone();
            debugMap.image = sourceDebugMap.image;
            debugMap.source = sourceDebugMap.source;
            debugMap.colorSpace = sourceDebugMap.colorSpace;
            debugMap.flipY = sourceDebugMap.flipY;
            debugMap.wrapS = sourceDebugMap.wrapS;
            debugMap.wrapT = sourceDebugMap.wrapT;
            debugMap.offset.copy(sourceDebugMap.offset);
            debugMap.repeat.copy(sourceDebugMap.repeat);
            debugMap.center.copy(sourceDebugMap.center);
            debugMap.rotation = sourceDebugMap.rotation;
            debugMap.matrixAutoUpdate = sourceDebugMap.matrixAutoUpdate;
            debugMap.matrix.copy(sourceDebugMap.matrix);

            if (nearestSampling) {
                debugMap.minFilter = NearestFilter;
                debugMap.magFilter = NearestFilter;
            } else {
                debugMap.minFilter = sourceDebugMap.minFilter;
                debugMap.magFilter = sourceDebugMap.magFilter;
            }

            debugMap.generateMipmaps = disableMipmaps ? false : sourceDebugMap.generateMipmaps;
            debugMap.anisotropy = disableMipmaps ? 1 : sourceDebugMap.anisotropy;
            debugMap.needsUpdate = true;
        }

        const debugColor = debugMap
            ? new Color(0xffffff)
            : (sourceMaterial?.color?.clone?.() ?? new Color(0xffffff));

        const material = new MeshBasicMaterial({
            color: debugColor,
            map: debugMap,
            alphaMap: sourceMaterial?.alphaMap ?? null,
            side: sourceMaterial?.side,
            transparent: sourceMaterial?.transparent ?? false,
            opacity: sourceMaterial?.opacity ?? 1,
            alphaTest: sourceMaterial?.alphaTest ?? 0,
            depthTest: sourceMaterial?.depthTest ?? true,
            depthWrite: sourceMaterial?.depthWrite ?? true,
            fog: false,
        });

        material.vertexColors = false;
        material.toneMapped = false;
        material.name = `${sourceMaterial?.name ?? "material"}_sitrecRawTexture`;
        material.userData ??= {};
        material.userData.sitrecOwnedModelOverride = true;
        material.userData.sitrecDebugTextureOnly = true;
        material.userData.sitrecDebugTextureMode = disableMipmaps ? "rawTexture" : "rawTextureMipped";
        material.userData.sitrecOwnedTextures = debugMap ? [debugMap] : [];
        return material;
    },

    createLightingOnlyMaterial(sourceMaterial) {
        const material = new MeshLambertMaterial({
            // Dark neutral albedo avoids clipping to white under high ambient light.
            color: 0x101010,
            side: sourceMaterial?.side,
            transparent: sourceMaterial?.transparent ?? false,
            opacity: sourceMaterial?.opacity ?? 1,
            alphaMap: sourceMaterial?.alphaMap ?? null,
            alphaTest: sourceMaterial?.alphaTest ?? 0,
            depthTest: sourceMaterial?.depthTest ?? true,
            depthWrite: sourceMaterial?.depthWrite ?? true,
            fog: false,
        });

        material.vertexColors = false;
        material.toneMapped = false;
        material.name = `${sourceMaterial?.name ?? "material"}_sitrecLightingOnly`;
        material.userData ??= {};
        material.userData.sitrecOwnedModelOverride = true;
        material.userData.sitrecLightingOnly = true;
        return addAreaLightSupport(material);
    },

    createLambertMaterial(sourceMaterial) {
        const material = new MeshLambertMaterial({
            color: sourceMaterial?.color?.clone?.() ?? new Color(0xffffff),
            map: sourceMaterial?.map ?? null,
            emissive: sourceMaterial?.emissive?.clone?.() ?? new Color(0x000000),
            emissiveMap: sourceMaterial?.emissiveMap ?? null,
            emissiveIntensity: sourceMaterial?.emissiveIntensity ?? 1,
            alphaMap: sourceMaterial?.alphaMap ?? null,
            side: sourceMaterial?.side,
            transparent: sourceMaterial?.transparent ?? false,
            opacity: sourceMaterial?.opacity ?? 1,
            alphaTest: sourceMaterial?.alphaTest ?? 0,
            depthTest: sourceMaterial?.depthTest ?? true,
            depthWrite: sourceMaterial?.depthWrite ?? true,
            fog: sourceMaterial?.fog ?? true,
        });

        material.name = `${sourceMaterial?.name ?? "material"}_sitrecLambert`;
        material.userData ??= {};
        material.userData.sitrecOwnedModelOverride = true;
        return addAreaLightSupport(material);
    },

    getModelDisplayMode() {
        if (this.common.modelDisplayMode) {
            return this.common.modelDisplayMode;
        }

        return this.common.debugTextureOnly ? "rawTexture" : "normal";
    },

    setModelMeshMaterial(child, nextMaterial) {
        const currentMaterial = child.material;
        if (this.materialsMatch(currentMaterial, nextMaterial)) {
            return;
        }

        this.disposeOwnedOverrideMaterials(currentMaterial);
        child.material = nextMaterial;

        const materialList = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materialList) {
            if (material) {
                material.needsUpdate = true;
            }
        }
    },

    materialsMatch(a, b) {
        if (a === b) {
            return true;
        }

        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
            return false;
        }

        return a.every((material, index) => material === b[index]);
    },

    disposeOwnedOverrideMaterials(materialOrList) {
        const materialList = Array.isArray(materialOrList) ? materialOrList : [materialOrList];
        const disposed = new Set();
        const disposedTextures = new Set();

        for (const material of materialList) {
            if (!material || disposed.has(material) || material.userData?.sitrecOwnedModelOverride !== true) {
                continue;
            }
            disposed.add(material);
            const ownedTextures = Array.isArray(material.userData?.sitrecOwnedTextures)
                ? material.userData.sitrecOwnedTextures
                : [];
            for (const texture of ownedTextures) {
                if (!texture || disposedTextures.has(texture)) {
                    continue;
                }
                disposedTextures.add(texture);
                texture.dispose?.();
            }
            material.dispose?.();
        }
    },

    restoreModelSourceMaterials() {
        if (!this.model) {
            return;
        }

        this.model.traverse((child) => {
            if (!child.isMesh || child.userData?.sitrecGaussianSplat) {
                return;
            }

            const sourceMaterial = child.userData?.sitrecSourceMaterial;
            if (sourceMaterial !== undefined) {
                this.setModelMeshMaterial(child, sourceMaterial);
            }
        });
    }
};
