import {interactiveRangeTable} from "./interactiveRange.js";
import {indexSeaDepth, interactiveSeaDepth, projectedSeaDepth} from "./interactiveDepth.js";
import {uniformSkySampling,compactSkySampling} from "./skySampling.js";
import {terrainScreenBounds} from "./terrainBounds.js";
import {terrainSeaInterior} from "./terrainSeaInterior.js";
import {boxProjectionGuard, sparseCoverage} from "./coveragePreview.js";
import * as spatial from "./spatialDetectorOptics.js";
import {detectorOpticalPlan, foldDetectorSpectrum, phaseRows, phaseColumns, phaseProjectionWeights, farOutputWindow, farKernelWindow, phasePeakError} from "./detectorOptics.js";
import {AddEquation, BackSide, CustomBlending, FrontSide, OneFactor, OneMinusSrcAlphaFactor, Box3, BufferGeometry, Color, DataTexture, Float32BufferAttribute, FloatType, GLSL3, Matrix4, Mesh, NearestFilter, NoBlending, NoColorSpace, OrthographicCamera, PlaneGeometry, Points, RGBAFormat, RedFormat, RGFormat, Raycaster, Scene, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, WebGLRenderTarget, } from "three";
import {apparentTemperature, grayBodyRadiance, inBandRadiance, PHOTON_SCALE, solarIrradiance, radianceDerivative} from "./radiometry.js";
import {atmosphericBands, clearSky, createAtmosphere, createRangeLUT, seaBackground, evaluatePhotonPath,
    skyElevationRange, skyViewGeometry, sourceRangeLUT, createSkyElevationLUT, reflectedEnvironmentTable} from "./atmosphere.js";
import {atmosphereFromSounding} from "./sounding.js";
import {resolveSignatures} from "./signatures.js";
import {normalizeSettings} from "./thermalSchema.js";
import {displayCurveLUT, detectorWindowScale, detectorPresentation, temporalHistoryKey, electronsPerRadiance, fixedPatternMap, gaussianKernel, integrationTime, nextPow2, processingParameters, shadingResponsivity, gainStatisticsBounds} from "./sensorMath.js";
import {OpticalKernelCache, opticalKernelError, OPTICS_L1_TOLERANCE} from "./sensorMath.js";
import {SkyBackgroundCache, SeaSkyBackgroundCache, sampleSeaSkyTable, thermalSeaDistance} from "./atmosphere.js";
import {OpticsScheduler, coarseOpticalKernels} from "./sensorMath.js";
import {ENVIRONMENT_NORMAL_SINES, RangeTableCache} from "./atmosphere.js";
import * as shaders from "./shaders.js";
import {createStatisticalSea, createSeaSkyTable, seaRayAzimuth, cloudRadianceTable, createCloudRadianceDomain,
    sortCloudSheets, createThermalDepthTable, EARTH_RADIUS_M, RADIUS_REUSE_M} from "./atmosphere.js";

import {regionInsideTiles,compactPhaseViewports,downsampleView,padView,compactRadianceDiagnostic} from "./compactThermal.js";

const COVERAGE_SAMPLES = 128; // samples per detector-pixel side for small meshes
const COVERAGE_TILE = 4; // native pixels per tile side; bounds texture allocation
// Estimated budget: every refinement tile redraws the whole scene at COVERAGE_SAMPLES per pixel, so one frame
// refines at most this many tiles. The rest keep the normal supersampled radiance; the overflow is reported.
const COVERAGE_TILE_LIMIT = 64;
// Groups of four, two, or one already-selected tiles. A rectangle is admissible only if it has no
// holes. The detector pixels, high-resolution sample centers and original tile budget remain identical.
export function groupCoverageTiles(tiles, tileSize = COVERAGE_TILE) {
    if (tiles.length < 2) return tiles;
    const sorted = tiles.slice().sort((a, b) => a[1]-b[1] || a[0]-b[0]);
    const columns = Math.floor(Math.max(...tiles.map(tile => tile[0])) / tileSize) + 1;
    const index = (x, y) => y / tileSize * columns + x / tileSize;
    const available = new Map(sorted.map(tile => [index(tile[0],tile[1]),tile]));
    const groups = [];
    for (const tile of sorted) {
        const [x,y,width,height] = tile, id = index(x,y);
        if (!available.delete(id)) continue;
        const nextColumn = width === tileSize && x / tileSize + 1 < columns;
        const right = nextColumn && available.get(id + 1);
        const above = height === tileSize && available.get(id + columns);
        const diagonal = right && above && available.get(id + columns + 1);
        if (right) available.delete(id+1);
        if (above && (!right || diagonal)) available.delete(id+columns);
        if (diagonal) available.delete(id+columns+1);
        groups.push([x, y, width + (right ? right[2] : 0), height + (above && (!right || diagonal) ? above[3] : 0)]);
    }
    return groups;
}
// Histogram copies for the GPU gain scatter (_gpuGain). Estimated: enough to spread a narrow count range; the copy
// sum is exact (integer sample counts far below 2^24).
const GAIN_HISTOGRAM_COPIES = 32;

// The sky shader's lookup (rowRadiance in shaders.js): the bracketing samples by binary search, then clamped linear
// interpolation. elevation in rad; returns photon radiance in the table's units.
export function skyTableRadiance(table, elevation) {
    const elevations = table.elevations, radiances = table.photonRadiances;
    let lo = 0, hi = table.sampleCount - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (elevations[mid] <= elevation) lo = mid; else hi = mid;
    }
    const t = elevations[hi] > elevations[lo] ? Math.min(1, Math.max(0, (elevation - elevations[lo]) / (elevations[hi] - elevations[lo]))) : 1;
    return radiances[lo] + t * (radiances[hi] - radiances[lo]);
}

export function seaTableRadiance(table,elevation,azimuth) {
    return sampleSeaSkyTable(table,elevation,azimuth);
}

/** Layout of the near-field optical convolution. All lengths are fine samples. reach is the kernel support
 * {low: [x, y], high: [x, y]}: how far the combined core and scatter kernels extend toward lower and higher indices.
 *
 * The reference transforms the whole zero-padded image in one complex FFT (the plan's own reference sizes). Packed
 * overlap-add cuts the image into up to 2 × 2 tiles. Each tile is padded by the kernel support, so its circular
 * convolution equals its linear convolution, and the sum of the tiles' convolutions is the image's convolution
 * (linearity): the same full linear convolution with zero circular wrap, which differs from the reference only by
 * float rounding. Two real tiles form one complex image (real and imaginary parts), and the kernel is real, so one
 * RGBA FFT carries four tiles. A live 640 × 512 detector at 4× needs 3328 × 2816 for one image, so 4096², but
 * 1280 + 768 = 2048 per tile: one 2048² RGBA transform, a quarter of the texels and half of the bytes.
 * mode: false keeps the reference; true selects the cheapest layout; {tiles: [x, y]} forces one (tests).
 */
export function nearConvolutionPlan(width, height, reach, reference, mode = true) {
    const single = {packed: false, tilesX: 1, tilesY: 1, tileWidth: width, tileHeight: height,
        fftWidth: reference.fftWidth, fftHeight: reference.fftHeight, reach};
    if (!mode) return single;
    const layout = (tilesX, tilesY) => {
        const tileWidth = Math.ceil(width / tilesX), tileHeight = Math.ceil(height / tilesY);
        return {packed: true, tilesX, tilesY, tileWidth, tileHeight, reach,
            fftWidth: nextPow2(tileWidth + reach.low[0] + reach.high[0]),
            fftHeight: nextPow2(tileHeight + reach.low[1] + reach.high[1])};
    };
    if (mode.tiles) return layout(...mode.tiles);
    // Calculated cost of one transform: texels × butterfly stages × bytes per texel (RG 8, RGBA 16).
    const cost = plan => plan.fftWidth * plan.fftHeight * Math.log2(plan.fftWidth * plan.fftHeight) * (plan.packed ? 16 : 8);
    return [layout(2, 2), layout(2, 1), layout(1, 2)].reduce((best, plan) => cost(plan) < cost(best) ? plan : best, single);
}

/** Support of the near convolution's kernels (core, then scatter), as nearConvolutionPlan takes it. A kernel of
 * width w is centered at floor(w / 2), as fftPrepareFragment centers it. */
export function kernelReach(kernels) {
    const low = axis => kernels.reduce((total, kernel) => total + Math.floor(kernel[axis] / 2), 0);
    const high = axis => kernels.reduce((total, kernel) => total + kernel[axis] - 1 - Math.floor(kernel[axis] / 2), 0);
    return {low: [low("width"), low("height")], high: [high("width"), high("height")]};
}

// The coarse scatter image can miss a power-of-two boundary by only a few samples. Pack two horizontal real
// tiles into one RG transform when that reduces work; the full core and scatter support remains unchanged.
export function farConvolutionPlan(width,height,reach,enabled=true) {
    const single={packed:false,sourceSize:[width,height],fftWidth:nextPow2(width+reach.low[0]+reach.high[0]),
        fftHeight:nextPow2(height+reach.low[1]+reach.high[1]),reach};
    if(!enabled)return single;
    const tileWidth=Math.ceil(width/2),packed={...single,packed:true,singleComplex:true,pool:"packedFarFft",
        tilesX:2,tilesY:1,tileWidth,tileHeight:height,fftWidth:nextPow2(tileWidth+reach.low[0]+reach.high[0])};
    const cost=p=>p.fftWidth*p.fftHeight*Math.log2(p.fftWidth*p.fftHeight);
    return cost(packed)<cost(single)?packed:single;
}

/** Lower-left native-pixel rectangle outside which scene contrast is exactly zero. Unknown/near-plane bounds
 * keep the full image. Include entire coverage patches: their sky averaging can differ from the fine-grid sky. */
export function contrastSourceRegion(meshBounds, coverageTiles, cloudBounds, width, height) {
    let left = width, bottom = height, right = 0, top = 0;
    const include = bounds => {
        left = Math.min(left, bounds[0]); bottom = Math.min(bottom, bounds[1]);
        right = Math.max(right, bounds[2]); top = Math.max(top, bounds[3]);
    };
    for (const bounds of meshBounds) {
        if (!bounds || bounds.some(v => !Number.isFinite(v))) return [0,0,width,height];
        if (bounds.length) include(bounds);
    }
    for (const [x,y,w,h] of [...coverageTiles,...cloudBounds]) include([x,y,x+w,y+h]);
    // One native-pixel guard includes edge rasterization and projection rounding.
    const x = Math.max(0,Math.floor(left)-1), y = Math.max(0,Math.floor(bottom)-1);
    const w = Math.min(width,Math.ceil(right)+1)-x, h = Math.min(height,Math.ceil(top)+1)-y;
    return w > 0 && h > 0 ? [x,y,w,h] : [0,0,width,height];
}

// Terrain skirts have loose boxes that cross the camera although every actual vertex is below the image.
// Thermal surface vertices use this same apparent projection; a triangle cannot enter a homogeneous clip plane
// that excludes all its vertices. Test only ambiguous surface boxes, with a one-pixel guard, and stop early.
export function projectedSurfaceOutside(position, toCamera, camera, projectPoint, width, height, witnesses) {
    let mask = 31, used = 0;
    const point = new Vector3(), clip = new Vector4();
    const test = i => {
        point.fromBufferAttribute(position,i).applyMatrix4(toCamera);
        projectPoint?.(point);
        clip.set(point.x,point.y,point.z,1).applyMatrix4(camera.projectionMatrix);
        const dx=2*Math.abs(clip.w)/width, dy=2*Math.abs(clip.w)/height;
        const before = mask;
        mask &= (clip.x < -clip.w-dx ? 1:0) | (clip.x > clip.w+dx ? 2:0) |
            (clip.y < -clip.w-dy ? 4:0) | (clip.y > clip.w+dy ? 8:0) | (clip.w < -1 ? 16:0);
        if (witnesses && mask !== before) witnesses[used++] = i;
    };
    // Up to five vertices can rule out all five rejection planes. Try last
    // frame's indices first, always projecting the current vertex and pose.
    // An actual rejection still requires visiting every vertex.
    if (witnesses) {
        for (let i = 0; i < witnesses.length && mask; i++) {
            if (witnesses[i] < position.count) test(witnesses[i]);
        }
    }
    for (let i = 0; i < position.count && mask; i++) test(i);
    if (witnesses) witnesses.length = used;
    return !!mask;
}

// Clip ambiguous surface triangles against the four side planes BEFORE perspective division. This retains
// near/far geometry conservatively (the GPU's depth clip can only remove it), including logarithmic-depth hosts.
// Two vertex lists for clipping one triangle: four planes add at most one vertex each, so seven suffice.
const clipLists = [0, 1].map(() => Array.from({length: 8}, () => new Vector4()));
export function projectedSurfaceBounds(geometry, toCamera, camera, projectPoint, width, height) {
    const position=geometry.attributes.position, clip=new Float64Array(position.count*4), point=new Vector3(), projected=new Vector4();
    for(let i=0;i<position.count;i++) {
        point.fromBufferAttribute(position,i).applyMatrix4(toCamera);projectPoint?.(point);
        projected.set(point.x,point.y,point.z,1).applyMatrix4(camera.projectionMatrix);
        clip[4*i]=projected.x;clip[4*i+1]=projected.y;clip[4*i+2]=projected.z;clip[4*i+3]=projected.w;
    }
    const distance=(v,side)=>side===0?v.w*(1+2/width)+v.x:side===1?v.w*(1+2/width)-v.x:
        side===2?v.w*(1+2/height)+v.y:v.w*(1+2/height)-v.y;
    const index=geometry.index, count=index?.count ?? position.count;
    let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity;
    for(let i=0;i+2<count;i+=3) {
        let [polygon,clipped]=clipLists, length=3;
        for(let j=0;j<3;j++) {
            const vertex=4*(index?index.getX(i+j):i+j);
            polygon[j].set(clip[vertex],clip[vertex+1],clip[vertex+2],clip[vertex+3]);
        }
        for(let side=0;side<4 && length;side++) {
            let kept=0;
            for(let j=0;j<length;j++) {
                const a=polygon[j],b=polygon[(j+1)%length],da=distance(a,side),db=distance(b,side);
                if(da>=0)clipped[kept++].copy(a);
                if((da>=0)!==(db>=0))clipped[kept++].copy(a).lerp(b,da/(da-db));
            }
            [polygon,clipped]=[clipped,polygon];length=kept;
        }
        for(let j=0;j<length;j++) {
            const v=polygon[j];
            if(v.w<=1e-7 || ![v.x,v.y,v.w].every(Number.isFinite))return null;
            const x=(v.x/v.w+1)*width/2,y=(v.y/v.w+1)*height/2;
            left=Math.min(left,x);bottom=Math.min(bottom,y);right=Math.max(right,x);top=Math.max(top,y);
        }
    }
    return left===Infinity ? [] : [left-1,bottom-1,right+1,top+1];
}

// atmosphereFromSounding for a sounding object, kept for the last options used with it. A sounding is an input
// value: a changed profile is a new object, so the object identity stands for its contents. The pipeline and its
// hosts share the result, so a host's per-object air temperatures and the pipeline use one atmosphere.
const soundingAtmospheres = new WeakMap();
export function soundingAtmosphere(sounding, {visibilityM, densityScale}) {
    const key = `${visibilityM}|${densityScale}`, cached = soundingAtmospheres.get(sounding);
    if (cached?.key === key) return cached.measured;
    const measured = atmosphereFromSounding(sounding, {visibilityM, densityScale});
    soundingAtmospheres.set(sounding, {key, measured});
    return measured;
}

const scalarTexture = (values, width = values.length, height = 1) =>
    dataTexture(Float32Array.from(values), width, height, RedFormat);
// rgba is row-major Float32 data; physical units are supplied by the owning pass.
function dataTexture(rgba, width, height, format = RGBAFormat) {
    const texture = new DataTexture(rgba, width, height, format, FloatType);
    texture.minFilter = texture.magFilter = NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = NoColorSpace;
    texture.needsUpdate = true;
    return texture;
}
// width/height are pixels. R stores physical scalar data, RG complex FFT data.
function floatTarget(width, height, depthBuffer = false, format = RedFormat) {
    const target = new WebGLRenderTarget(width, height, {type: FloatType, format,
        minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer, stencilBuffer: false});
    target.texture.colorSpace = NoColorSpace;
    target.texture.generateMipmaps = false;
    return target;
}
// A patch wholly behind the rendered mean sea cannot expose a new subpixel source. For refracted views
// the depth shader interpolates the same table; its value never exceeds the largest table entry.
function seaCoverageCutoff(pipeline, camera, settings) {
    if (!pipeline.thermalSeaEnabled || pipeline.seaDepthVisible === false || !camera.isPerspectiveCamera ||
        pipeline.radianceAdapter?.prepareMaterial && !pipeline.radianceAdapter.projectPoint ||
        pipeline.renderer.capabilities?.reversedDepthBuffer || camera.reversedDepth || !(settings.sensorAltitudeM > 0)) return null;
    const h = settings.sensorAltitudeM;
    let horizon = -Math.acos(EARTH_RADIUS_M / (EARTH_RADIUS_M+h));
    let maxDistance = Math.sqrt(h*(2*EARTH_RADIUS_M+h));
    if (pipeline.rayGeometry) {
        horizon = pipeline.rayGeometry.horizonRad;
        const table = pipeline.seaDepthTable;
        if (!table?.data || table.sampleCount < 2) return null;
        maxDistance = 0;
        for (let i=0; i<table.sampleCount; i++) maxDistance = Math.max(maxDistance,table.data[4*i+1]);
    }
    if (!(horizon < 0 && maxDistance > 0 && maxDistance < camera.far)) return null;
    const m = camera.projectionMatrix.elements;
    const depth = pipeline.renderer.capabilities?.logarithmicDepthBuffer ?
        z => Math.log2(1+z)/Math.log2(camera.far+1) :
        z => .5+.5*(m[14]-m[10]*z)/(m[15]-m[11]*z);
    // Four steps of the coarsest allowed (16-bit) depth buffer plus metre-scale CPU/GPU position margin.
    const maxSeaDepth = depth(maxDistance+1)+4/65535;
    if (!(maxSeaDepth < 1)) return null;
    return {up: new Vector3(...pipeline.skyView.up), sinHorizon: Math.sin(horizon), maxSeaDepth, depth};
}

function behindSea(mesh, toCamera, camera, adapter, cutoff) {
    if (!cutoff || mesh.isSkinnedMesh || mesh.isBatchedMesh || mesh.morphTexture || mesh.geometry.morphAttributes?.position?.length) return false;
    const position = mesh.geometry.attributes.position, point = new Vector3();
    let maxUp = -Infinity, maxRange = 0, minDepthM = Infinity;
    for (let i=0; i<position.count; i++) {
        point.fromBufferAttribute(position,i).applyMatrix4(toCamera);
        adapter?.projectPoint?.(point,camera);
        const height = point.dot(cutoff.up);
        if (height >= 0 || -point.z <= 0) return false;
        // Occlusion requires every vertex to be farther than the maximum
        // sea depth. One nearer vertex rules it out for the entire mesh.
        if (i === 0 && cutoff.depth(-point.z) <= cutoff.maxSeaDepth) return false;
        maxUp = Math.max(maxUp,height);
        maxRange = Math.max(maxRange,point.length());
        minDepthM = Math.min(minDepthM,-point.z);
    }
    // Every rasterized 3D triangle point is a convex combination of its apparent vertices. Its upward
    // component is <= maxUp and its norm <= maxRange. For a *negative* horizon sine both inequalities
    // therefore prove it is below the horizon, including interior points and any clipped triangles.
    const marginM = 1+1e-5*maxRange;
    return maxUp+marginM < cutoff.sinHorizon*maxRange && minDepthM > marginM &&
        cutoff.depth(minDepthM-marginM) > cutoff.maxSeaDepth;
}

// Uniform values carry units at their corresponding declarations in shaders.js.
function material(fragmentShader, values = {}, vertexShader = shaders.fullscreenVertex) {
    return new ShaderMaterial({glslVersion: GLSL3, vertexShader, fragmentShader,
        uniforms: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, {value}])),
        depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false});
}

export class ThermalPipeline {
    /** renderer is a shared WebGLRenderer. No GPU resources or Three objects yet. */
    constructor(renderer, {analysis = true, synchronous = analysis, gpuTiming = false, createOpticsWorker, createAtmosphereWorker, onReady = () => {},
        packedOptics = !analysis, gpuGain = !analysis, opticsToleranceL1 = OPTICS_L1_TOLERANCE, isScrubbing} = {}) {
        this.renderer = renderer;
        // Analysis explicitly requests same-render gain for reference captures.
        // Interactive rendering never performs a synchronous pixel readback.
        this.analysis = analysis;
        // Near convolution layout (nearConvolutionPlan). Live views use packed overlap-add when it is cheaper; analysis
        // keeps the single-FFT reference, so reference captures are unchanged and the self-test compares the two.
        this.packedOptics = packedOptics;
        this.opticsToleranceL1 = opticsToleranceL1;
        // Live automatic and plateau gain from GPU statistics (_gpuGain) when float blending is available; otherwise
        // the fenced readback. Analysis keeps the CPU statistics.
        this.gpuGainRequested = gpuGain && !analysis;
        // Offline callers get a complete reference render by default. Live hosts
        // explicitly opt into asynchronous preparation and fenced gain.
        this.synchronous = synchronous;
        this.onReady = onReady;
        this.hasFrame = false;
        this.gpuTiming = gpuTiming;
        this.renderSerial = 0;
        this.opticalCache = new OpticalKernelCache();
        this.opticsScheduler = new OpticsScheduler({createWorker: createOpticsWorker, onReady});
        this.rangeCache = new RangeTableCache(onReady, {createWorker: createAtmosphereWorker});
        this.skyCache = new SkyBackgroundCache(onReady);
        this.seaSkyCache = new SeaSkyBackgroundCache(onReady,{createWorker:createAtmosphereWorker});
        for (const cache of [this.rangeCache, this.skyCache, this.seaSkyCache]) cache.isScrubbing = isScrubbing;
        this.seaSkyCacheEnabled = true;
        this.resources = null;
        this.lastFrame = null;
        this.window = null;
        this.disposed = false;
    }

    _initialize() {
        if (this.resources) return;
        const renderer = this.renderer;
        if (!renderer.extensions.has("EXT_color_buffer_float"))
            throw new Error("ThermalPipeline requires WebGL 2 with EXT_color_buffer_float; float radiance targets are unavailable.");
        this.resources = {targets: new Map(), materials: new Map(), surfaces: new Map(), textures: new Set(), checkedSizes: new WeakMap()};
        this.quad = new Mesh(new PlaneGeometry(1, 1), null);
        this.quad.frustumCulled = false;
        this.quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.emptyTexture = this._ownTexture(scalarTexture(new Float32Array([0])));
        if (this.gpuTiming) this.gpuTimer = new ThermalGpuTimer(renderer.getContext());
        this.gpuGain = this.gpuGainRequested && renderer.extensions.has("EXT_float_blend");
    }

    _ownTexture(texture) { this.resources.textures.add(texture); return texture; }
    _stage(name, operation) {
        const start = performance.now();
        if (this.gpuTiming && !this.gpuTimer) this.gpuTimer = new ThermalGpuTimer(this.renderer.getContext());
        // CPU-only preparation must not inflate a GPU query with idle time.
        const timed = this.gpuTiming && !["atmosphere", "prepareOptics", "skyTable", "gainStatistics"].includes(name) && this.gpuTimer?.begin(this.renderSerial, name);
        try {return operation();}
        finally {
            if (timed) this.gpuTimer.end();
            if (this.cpuStages) this.cpuStages[name] = (this.cpuStages[name] ?? 0) + performance.now() - start;
        }
    }
    _removeTexture(texture) {
        if (!texture) return;
        texture.dispose();
        this.resources.textures.delete(texture);
    }
    // An owned RGBA float table texture holding data (width × height texels). A table of the texture's size replaces
    // its image in place: one upload and no new GL texture. The data is referenced, not copied, because cached tables
    // are reused later and must not be overwritten.
    _tableTexture(texture, data, width, height = 1) {
        if (texture && texture.image.width === width && texture.image.height === height) {
            texture.image.data = data; texture.needsUpdate = true;
            return texture;
        }
        this._removeTexture(texture);
        return this._ownTexture(dataTexture(data, width, height));
    }
    _target(name, width, height, depth = false, explicitFormat = null) {
        const maximum = this.renderer.capabilities.maxTextureSize;
        if (width > maximum || height > maximum)
            throw new Error(`Thermal ${name} requires ${width} × ${height} texels; GPU limit is ${maximum}. Reduce optical sampling or kernel support.`);
        let target = this.resources.targets.get(name);
        if (!target) {
            const format = explicitFormat ?? (/^packedFft[AB]$/.test(name) ? RGBAFormat : /Fft[AB]$|Spectrum$/.test(name) ? RGFormat :
                /Readback$/.test(name) ? RGBAFormat : RedFormat);
            target = floatTarget(width, height, depth, format);
            this.resources.targets.set(name, target);
        } else if (target.width !== width || target.height !== height) target.setSize(width, height);
        return target;
    }

    // target is a float target or the output canvas; viewport is lower-left pixels.
    _pass(name, fragment, uniforms, target, viewport = null) {
        let pass = this.resources.materials.get(name);
        if (!pass) {
            pass = material(fragment, uniforms);
            if (name === "seaDepth") {pass.depthTest = pass.depthWrite = true; pass.colorWrite = false;}
            this.resources.materials.set(name, pass);
        }
        for (const [key, value] of Object.entries(uniforms)) pass.uniforms[key].value = value;
        this.quad.material = pass;
        if (target) {
            target.viewport.set(...(viewport ?? [0, 0, target.width, target.height]));
            target.scissorTest = this.compactBaseScissor?.target === target;
            if (target.scissorTest) target.scissor.set(...this.compactBaseScissor.rect);
        }
        this.renderer.setRenderTarget(target);
        if (target && this.resources.checkedSizes.get(target) !== `${target.width},${target.height}`) {
            const gl = this.renderer.getContext();
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
                throw new Error(`Thermal float framebuffer allocation failed at ${target.width} × ${target.height}; reduce the grid or optical support.`);
            this.resources.checkedSizes.set(target, `${target.width},${target.height}`);
        }
        if (!target) {
            const size = this.renderer.getSize(new Vector2());
            this.renderer.setViewport(0, 0, size.x, size.y);
            this.renderer.setScissorTest(false);
        }
        this.renderer.render(this.quad, this.quadCamera);
    }

    // RG complex FFT, with separate bit reversal and butterflies on each axis.
    // All dimensions are padded pixels; mode 0 subtracts scaled photon background.
    _fft(texture, width, height, mode, sourceSize, center = [0, 0], background = 0, pool = "fine") {
        const first = this._target(`${pool}FftA`, width, height), second = this._target(`${pool}FftB`, width, height);
        let output = texture === first.texture ? second : first;
        this._pass("fftPrepare", shaders.fftPrepareFragment, {tInput: texture,
            fftSize: [width, height], sourceSize, kernelCenter: center, mode, background}, output);
        for (const axis of [0, 1]) {
            const size = axis === 0 ? width : height;
            const pass = (span, radix4) => {
                const input = output;
                output = input === first ? second : first;
                this._pass(radix4 ? "fftButterfly4" : "fftButterfly", radix4 ? shaders.fftButterfly4Fragment : shaders.fftButterflyFragment,
                    {tInput: input.texture, axis, span, inverse: mode === 2}, output);
            };
            if (this.analysis || this.radix4Optics === false) {
                for (let span = 2; span <= size; span *= 2) pass(span, false);
            } else {
                // Fuse pairs of the original radix-2 stages without resampling either the image or the kernel.
                let span = 1;
                if (Math.log2(size) % 2) pass(span = 2, false);
                for (span *= 4; span <= size; span *= 4) pass(span, true);
            }
        }
        return output;
    }

    // Packed RGBA FFT of the near convolution (nearConvolutionPlan). Forward gathers the tiles from the scalar
    // contrast image; inverse takes the filtered packed spectrum. The radix-2 stages of _fft, two per pass (radix 4):
    // 6 passes per 2048-point axis instead of 11. An odd stage count starts with one radix-2 pass.
    _fftPacked(texture, plan, inverse) {
        const width = plan.fftWidth, height = plan.fftHeight;
        const pool = plan.pool ?? (plan.singleComplex ? "packedSingleFft" : "packedFft");
        const format = pool === "detectorPhaseFft" ? RGBAFormat : undefined;
        const first = this._target(`${pool}A`, width, height, false, format), second = this._target(`${pool}B`, width, height, false, format);
        const dif = this.difPackedOptics !== false;
        const bounded = dif && !inverse && this.boundedPackedFft !== false;
        const horizontalViewport = bounded ? [0, 0, width, plan.tileHeight] : null;
        // Horizontal butterflies never mix rows. Clear the zero padding once in each ping-pong target, then draw
        // only occupied rows until the vertical transform. This omits exactly-zero work without changing samples.
        if (bounded && plan.tileHeight < height) {
            const renderer = this.renderer, clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha();
            renderer.setClearColor(0, 0);
            for (const target of [first, second]) {
                target.scissor.set(0, plan.tileHeight, width, height - plan.tileHeight); target.scissorTest = true;
                renderer.setRenderTarget(target); renderer.clear(true, false, false); target.scissorTest = false;
            }
            renderer.setClearColor(clear, alpha); renderer.setScissorTest(false);
        }
        let output = texture === first.texture ? second : first;
        if (inverse && dif) output = texture === first.texture ? first : second;
        else if (inverse) this._pass("fftReversePacked", shaders.fftReversePackedFragment, {tInput: texture, fftSize: [width, height]}, output);
        else this._pass("fftPack", shaders.fftPackFragment, {tInput: texture, fftSize: [width, height],
            naturalOrder: dif, inputChannel: plan.inputChannel ?? 0,
            sourceOrigin: plan.sourceOrigin ?? [0,0],
            sourceSize: plan.sourceSize, tileSize: [plan.tileWidth, plan.tileHeight], tiles: [plan.tilesX, plan.tilesY]}, output, horizontalViewport);
        const pass = (name, fragment, axis, span) => {
            const input = output;
            output = input === first ? second : first;
            this._pass(name, fragment, {tInput: input.texture, axis, span, inverse}, output);
        };
        for (const axis of [0, 1]) {
            const size = axis === 0 ? width : height;
            if (dif && !inverse) {
                for (let span = size; span >= 2;) {
                    const input = output; output = input === first ? second : first;
                    const radix8 = span >= 8 && this.radix8PackedOptics !== false;
                    this._pass(radix8 ? "fftDif8Packed" : "fftDifPacked", radix8 ? shaders.fftDif8PackedFragment : shaders.fftDifPackedFragment,
                        {tInput: input.texture, axis, span, sourceRows: plan.tileHeight, ...(!radix8 ? {radix4: span >= 4} : {})},
                        output, axis === 0 ? horizontalViewport : null);
                    span /= radix8 ? 8 : 4;
                }
                continue;
            }
            if (inverse && this.radix8PackedOptics !== false) {
                let span = 1;
                const remainder = Math.log2(size) % 3;
                if (remainder === 1) pass("fftButterflyPacked", shaders.fftButterflyPackedFragment, axis, span = 2);
                if (remainder === 2) pass("fftButterfly4Packed", shaders.fftButterfly4PackedFragment, axis, span = 4);
                for (span *= 8; span <= size; span *= 8) pass("fftInverse8Packed", shaders.fftInverse8PackedFragment, axis, span);
                continue;
            }
            let span = 1;
            if (Math.log2(size) % 2 === 1) pass("fftButterflyPacked", shaders.fftButterflyPackedFragment, axis, span = 2);
            for (span *= 4; span <= size; span *= 4) pass("fftButterfly4Packed", shaders.fftButterfly4PackedFragment, axis, span);
        }
        return output;
    }

    _convolvePacked(texture, plan, spectrumName = "opticalSpectrum") {
        const transformed = this._fftPacked(texture, plan, false);
        const pool = plan.pool ?? (plan.singleComplex ? "packedSingleFft" : "packedFft");
        const product = this.resources.targets.get(transformed === this.resources.targets.get(`${pool}A`) ? `${pool}B` : `${pool}A`);
        this._pass("multiplyPacked", shaders.multiplyPackedFragment,
            {tInput: transformed.texture, tKernel: this.resources.targets.get(spectrumName).texture,
                fftSize: [plan.fftWidth,plan.fftHeight], reversedKernel: this.difPackedOptics !== false}, product);
        return this._fftPacked(product.texture, plan, true);
    }

    // The near convolution layout for these kernels at this image size; the spectrum is built at its FFT size.
    _nearPlan(kernels, width, height) {
        const plan = nearConvolutionPlan(width, height, kernelReach([kernels.core, kernels.scatter]),
            kernels.split, this.packedOptics);
        return {...plan, sourceSize: [width, height]};
    }

    _farPlan(kernels,width,height) {
        return kernels.farScatter ? farConvolutionPlan(Math.ceil(width/kernels.split.factor),Math.ceil(height/kernels.split.factor),
            kernelReach([kernels.farCore,kernels.farScatter]),!this.analysis && !this.synchronous && this.packedFarOptics!==false) : null;
    }

    _prepareOptics(settings, width, height, prioritizeOptics = false) {
        const synchronous = this.analysis || this.synchronous;
        const request = synchronous ? null : this.opticsScheduler.request(settings, width, height, this.atmosphere, prioritizeOptics);
        let kernels = synchronous ? this.opticalCache.candidate(settings, width, height, this.atmosphere) : request.kernels;
        const key = synchronous ? this.opticalCache.key : request.key;
        if (!kernels) {
            // A finite positive, unit-mass optical response differs from another
            // by at most 2 in L1. This explicit transient bound applies only
            // outside the validated domain while a replacement is constructed.
            // messageCode names the readout message, which the host translates (Sitrec: thermal.optics.<code>).
            const compatible = this.activeKernels && this.opticsSize?.[0] === width && this.opticsSize?.[1] === height;
            if (compatible) {
                this.opticsReport = {status: "calculated", pending: true, workerPending: true,
                    basisRebuilt: false, spectraRebuilt: false, errorL1: 2, toleranceL1: OPTICS_L1_TOLERANCE,
                    outsideValidatedDomain: true, quality: this.activeKernels.quality ?? "retained",
                    appliedRangeM: this.activeKernels.spectrum.rangeM, requestedRangeM: settings.psfRangeM,
                    messageCode: this.activeKernels.quality === "coarse" ? "coarsePending" : "retained"};
                return;
            }
            kernels = coarseOpticalKernels(settings, width, height, this.atmosphere);
        }
        const interpolationError = kernels.interpolationErrorL1 ?? 0;
        const farPlan=this._farPlan(kernels,width,height);
        const changedFarGrid=farPlan && (farPlan.fftWidth!==this.farWidth || farPlan.fftHeight!==this.farHeight ||
            farPlan.packed!==this.farPlan?.packed);
        const error = this.opticsKey === null || changedFarGrid ? Infinity : opticalKernelError(kernels, this.activeKernels) + interpolationError;
        const tolerance = synchronous ? 0 : this.opticsToleranceL1;
        this.opticsReport = {status: "calculated", toleranceL1: tolerance, errorL1: error,
            basisRebuilt: synchronous && this.opticalCache.basisRebuilt, spectraRebuilt: false, pending: false,
            interpolationErrorL1: interpolationError, workerPending: request?.pending ?? false, workerBuildMs: request?.buildMs,
            firstKernelMs: request?.firstKernelMs, fallback: request?.fallback ?? false,
            quality: kernels.quality ?? "full", outsideValidatedDomain: kernels.quality === "coarse",
            messageCode: kernels.quality === "coarse" ? "coarse" : null};
        this.psfSpectrum = kernels.spectrum;
        // Changed support has no valid stale-kernel certificate and rebuilds
        // immediately. All other edits compare the actual finite kernels, even
        // while a refresh is pending; no unbounded stale kernel is displayed.
        if (error > tolerance) {
            this.opticsKey = null; this.pendingOptics = null;
            this._installOptics(kernels, key, width, height);
            this.opticsReport.errorL1 = interpolationError;
        } else if (!synchronous && error > tolerance / 2 && !this.pendingOptics) {
            const retained = this._retainKernels(kernels);
            this.pendingOptics = {kernels: retained, key, steps: this._buildOptics(retained, width, height, true)};
        }
        if (this.pendingOptics) {
            const pending = this.pendingOptics;
            // Submit one kernel transform per render. GPU work remains queued;
            // the active spectra stay untouched until both branches are ready.
            let completed;
            try {completed = pending.steps.next().done;}
            catch (error) {this.pendingOptics = null; throw error;}
            if (completed) {
                // Pending kernels have the active kernels' support (opticalKernelError is Infinity for any other
                // split or kernel size, which installs immediately), so nearPlan and the FFT sizes stay valid.
                if (pending.key === key && opticalKernelError(kernels, pending.kernels) <= tolerance) {
                    for (const name of ["opticalSpectrum", ...(pending.kernels.farScatter ? ["farSpectrum"] : [])]) {
                        const staging = `pending${name[0].toUpperCase()}${name.slice(1)}`;
                        const old = this.resources.targets.get(name);
                        this.resources.targets.set(name, this.resources.targets.get(staging));
                        if (old) this.resources.targets.set(staging, old); else this.resources.targets.delete(staging);
                    }
                    this.activeKernels = pending.kernels;
                    this.opticsKey = pending.key;
                    this.opticsReport.errorL1 = opticalKernelError(kernels, pending.kernels) + interpolationError;
                    this.opticsReport.spectraRebuilt = true;
                }
                this.pendingOptics = null;
            }
        }
        this.opticsReport.pending = !!this.pendingOptics || (request?.pending ?? false);
        if (this.pendingOptics) this.onReady();
        this.opticsReport.appliedRangeM = this.activeKernels.spectrum.rangeM;
        this.opticsReport.requestedRangeM = kernels.spectrum.rangeM;
    }

    _retainKernels(kernels) {
        return {...kernels, core: {...kernels.core, data: kernels.core.data.slice()}};
    }

    *_buildOptics(kernels, width, height, pending = false) {
        const name = value => pending ? `pending${value[0].toUpperCase()}${value.slice(1)}` : value;
        const plan = this._nearPlan(kernels, width, height);
        const prepare = function* (pipeline, spectrumName, components, fw, fh) {
            if (pending) {
                for (let i=0;i<components.length;i++) {
                    pipeline._prepareSpectrum(name(spectrumName),[components[i]],fw,fh,i>0);
                    yield;
                }
            } else {
                pipeline._prepareSpectrum(name(spectrumName),components,fw,fh);
                yield;
            }
        };
        yield* prepare(this,"opticalSpectrum",[kernels.core,kernels.scatter],plan.fftWidth,plan.fftHeight);
        if (kernels.farScatter) {
            const far=this._farPlan(kernels,width,height);
            yield* prepare(this,"farSpectrum",[kernels.farCore,kernels.farScatter],far.fftWidth,far.fftHeight);
        }
    }

    _installOptics(kernels, key, width, height) {
        for (const step of this._buildOptics(kernels, width, height)) void step;
        this.nearPlan = this._nearPlan(kernels, width, height);
        this.fftWidth = this.nearPlan.fftWidth; this.fftHeight = this.nearPlan.fftHeight;
        this.farPlan=this._farPlan(kernels,width,height);
        this.farWidth=this.farPlan?.fftWidth ?? 0;this.farHeight=this.farPlan?.fftHeight ?? 0;
        this.scatterSplit = {...kernels.split, farMass: kernels.farMass};
        this.activeKernels = this._retainKernels(kernels); this.opticsKey = key; this.opticsReport.spectraRebuilt = true;
        this.opticsSize = [width, height];
    }

    _prepareSpectrum(name, kernels, fftWidth, fftHeight, accumulate = false) {
        return this._stage("kernelSpectrum", () => this._prepareSpectrumPasses(name, kernels, fftWidth, fftHeight, accumulate));
    }

    _prepareSpectrumPasses(name, kernels, fftWidth, fftHeight, accumulate = false) {
        const spectrum = this._target(name, fftWidth, fftHeight);
        const pool = /[fF]arSpectrum$/.test(name) ? "far" : "fine";
        let first = !accumulate;
        for (const kernel of kernels) {
            const texture = scalarTexture(kernel.data, kernel.width, kernel.height);
            try {
                const transformed = this._fft(texture, fftWidth, fftHeight, 1,
                    [kernel.width, kernel.height], [Math.floor(kernel.width / 2), Math.floor(kernel.height / 2)], 0, pool);
                if (first) this._pass("copy", shaders.copyFragment, {tInput: transformed.texture}, spectrum);
                else {
                    const product = this.resources.targets.get(transformed === this.resources.targets.get(`${pool}FftA`) ? `${pool}FftB` : `${pool}FftA`);
                    this._pass("multiply", shaders.multiplyFragment,
                        {tInput: transformed.texture, tKernel: spectrum.texture}, product);
                    this._pass("copy", shaders.copyFragment, {tInput: product.texture}, spectrum);
                }
            } finally { texture.dispose(); }
            first = false;
        }
    }

    _convolve(texture, width, height, spectrumName, fftWidth, fftHeight, background = 0) {
        const pool = spectrumName === "farSpectrum" ? "far" : spectrumName === "farWindowSpectrum" ? "farWindow" : "fine";
        let transformed = this._fft(texture, fftWidth, fftHeight, 0, [width, height], [0, 0], background, pool);
        const product = this.resources.targets.get(transformed === this.resources.targets.get(`${pool}FftA`) ? `${pool}FftB` : `${pool}FftA`);
        this._pass("multiply", shaders.multiplyFragment,
            {tInput: transformed.texture, tKernel: this.resources.targets.get(spectrumName).texture}, product);
        return this._fft(product.texture, fftWidth, fftHeight, 2, [fftWidth, fftHeight], [0, 0], 0, pool);
    }

    // Project fine signed contrast onto four native-pixel phases, then convolve each with
    // the actual near optics integrated over the active detector aperture. All four
    // phase spectra accumulate BEFORE a single inverse transform of the four image tiles.
    _clearContrast(target) {
        // Empty space contributes exactly zero signed radiance. Use a framebuffer clear; each
        // frame starts fresh even when the camera slews or the previous target was elsewhere.
        target.scissorTest=false;
        const renderer=this.renderer;
        renderer.setRenderTarget(target); renderer.setScissorTest(false);
        renderer.state.buffers.color.setMask(true);
        const gl=renderer.getContext();
        gl.clearBufferfv(gl.COLOR,0,this.compactZero ??= new Float32Array(4));
    }

    _detectorPhaseNear(contrast, plan, settings) {
        const {detectorWidth:w, detectorHeight:h, supersample:factor, fillFactor} = settings;
        const rows = this._target("detectorPhaseRows", w*2, h*factor);
        const phases = this._target("detectorPhases", w, h, false, RGBAFormat);
        if (this.projectionFactor !== factor) {
            this.projectionFactor = factor;
            this.phaseWeights = phaseProjectionWeights(factor);
        }
        const phaseWeights=this.phaseWeights;
        const local = this.compactRadianceFrame && this.compactPhasePasses !== false ?
            compactPhaseViewports(this.compactRadianceFrame.native,w,h,factor) : null;
        if (local) {this._clearContrast(rows); this._clearContrast(phases);}
        this._pass("detectorPhaseRows", phaseRows, {tInput:contrast, factor, phaseWeights}, rows,local?.rows);
        this._pass("detectorPhaseColumns", phaseColumns, {tInput:rows.texture, factor, phaseWeights}, phases,local?.phases);
        const {fftWidth, fftHeight} = plan, fftSize = [fftWidth, fftHeight];
        const useSpatial=this.spatialPhysicalOptics ?? !!this.compactRadianceFrame;
        this.frameSpatialOptics=useSpatial;
        const buffers = ["A","B"].map(suffix =>
            this._target("detectorPhaseSum"+suffix, fftWidth, fftHeight, false, RGBAFormat));
        const refresh = this.foldedKernel !== this.activeKernels || this.foldedFill !== fillFactor ||
            this.foldedFactor !== factor || this.foldedSize !== fftSize.join(",");
        for (let phase=0; phase<4; phase++) {
            const spectrum = this._target("detectorPhaseKernel"+phase, fftWidth, fftHeight, false, RGFormat);
            if (refresh) this._pass("foldDetectorSpectrum", foldDetectorSpectrum,
                {tKernel:this.resources.targets.get("opticalSpectrum").texture, fftSize, factor, phase, fillFactor}, spectrum);
            if (useSpatial) continue;
            const transformed = this._fftPacked(phases.texture, {...plan, inputChannel:phase}, false);
            this._pass("detectorAccumulate", shaders.detectorAccumulateFragment, {
                tInput:transformed.texture, tKernel:spectrum.texture, fftSize,
                reversedKernel:this.difPackedOptics !== false,
                tPrevious:buffers[1-phase%2].texture, addPrevious:phase>0
            }, buffers[phase%2]);
        }
        this.foldedKernel=this.activeKernels; this.foldedFill=fillFactor;
        this.foldedFactor=factor; this.foldedSize=fftSize.join(",");
        if (useSpatial) return this._spatialNear(phases,plan,refresh,local?.phases);
        const transfer=this.resources.targets.get(plan.pool+"A");
        this._pass("copy",shaders.copyFragment,{tInput:buffers[1].texture},transfer);
        return this._fftPacked(transfer.texture,plan,true);
    }

    _spatialNear(phases,plan,refresh,active=null) {
        if(this.compactSpatialPasses===false) active=null;
        const {fftWidth,fftHeight,reach}=plan;
        const rx=Math.max(reach.low[0],reach.high[0]), ry=Math.max(reach.low[1],reach.high[1]);
        const sizes=[3,4,Math.ceil(Math.max(rx,ry)/16)],scales=[1,4,16];
        const changed=refresh || this.spatialKernel !== this.activeKernels || this.spatialFill !== this.foldedFill ||
            this.spatialFactor!==this.foldedFactor || this.spatialSize!==this.foldedSize;
        if(changed) {
            const textures={};
            for(let i=0;i<4;i++) {
                const transfer=this.resources.targets.get("detectorPhaseKernel"+i);
                const spatialKernel=this._fft(transfer.texture,fftWidth,fftHeight,2,[fftWidth,fftHeight],[0,0],0,"spatialKernel");
                const phase=this._target("spatialPhaseKernel"+i,fftWidth,fftHeight);
                this._pass("copy",shaders.copyFragment,{tInput:spatialKernel.texture},phase);
                textures["t"+i]=phase.texture;
            }
            const center=[rx,ry],combined=this._target("spatialCombinedKernel",2*rx+1,2*ry+1,false,RGBAFormat);
            this._pass("spatialPackKernel",spatial.packKernel,{...textures,center},combined);
            for(let level=0;level<3;level++) {
                const radius=sizes[level],scale=scales[level];
                const target=this._target("spatialRingKernel"+level,2*radius+1,2*radius+1,false,RGBAFormat);
                this._pass("spatialBuildRing",spatial.buildRing,{tInput:combined.texture,center,level,scale,radius},target);
            }
            this.spatialKernel=this.activeKernels; this.spatialFill=this.foldedFill;
            this.spatialFactor=this.foldedFactor;this.spatialSize=this.foldedSize;
        }
        const activity=this._target("spatialActivity",Math.ceil(phases.width/8),Math.ceil(phases.height/8));
        if (active) this._clearContrast(activity);
        this._pass("spatialActivity",spatial.nonzeroTiles,{tInput:phases.texture},activity,active && downsampleView(active,8));
        const filtered=[]; let source=phases, scale=1;
        for(let level=0;level<3;level++) {
            while(scale<scales[level]) {
                scale*=2;
                const smaller=this._target("spatialReduced"+scale,Math.ceil(source.width/2),Math.ceil(source.height/2),false,RGBAFormat);
                if (active) {
                    this._clearContrast(smaller);
                    active=downsampleView(padView(active,1,source.width,source.height),2);
                }
                this._pass("spatialReduce",spatial.reducePhases,{tInput:source.texture},smaller,active);
                source=smaller;
            }
            const guard=level===0 ? 0 : 1;
            const result=this._target("spatialFiltered"+level,source.width+2*guard,source.height+2*guard);
            const kernel=this.resources.targets.get("spatialRingKernel"+level);
            if (active) this._clearContrast(result);
            this._pass("spatialFilter",spatial.spatialFilter,{tInput:source.texture,tKernel:kernel.texture,
                tActivity:activity.texture,radius:sizes[level],guard,testActivity:level===0},result,
                active && padView(active,sizes[level],result.width,result.height,guard));
            filtered.push(result.texture);
        }
        return {spatial:filtered};
    }

    _windowedFar(reduced, window) {
        const {width,height,fftWidth,fftHeight} = window;
        const key=[width,height,this.farWidth,this.farHeight].join(",");
        if (this.farWindowKernel !== this.activeKernels || this.farWindowKey !== key) {
            const full=this.resources.targets.get("farSpectrum");
            const kernel=this._fft(full.texture,full.width,full.height,2,[full.width,full.height],[0,0],0,"far");
            const crop=this._target("farWindowKernel",2*width+1,2*height+1);
            this._pass("farKernelWindow",farKernelWindow,{tKernel:kernel.texture,halfSize:[width,height]},crop);
            const spectrum=this._fft(crop.texture,fftWidth,fftHeight,1,[crop.width,crop.height],
                [width,height],0,"farWindow");
            this._pass("copy",shaders.copyFragment,{tInput:spectrum.texture},
                this._target("farWindowSpectrum",fftWidth,fftHeight));
            this.farWindowKernel=this.activeKernels; this.farWindowKey=key;
        }
        return this._convolve(reduced.texture,width,height,"farWindowSpectrum",fftWidth,fftHeight);
    }

    _phasePlan(plan, settings) {
        const {detectorWidth,detectorHeight,supersample,fillFactor}=settings;
        const native=detectorOpticalPlan(plan,detectorWidth,detectorHeight,supersample);
        if (!native) return null;
        const prior=this.phaseCheck;
        if (!prior || prior.kernels!==this.activeKernels || prior.factor!==supersample || prior.fill!==fillFactor)
            this.phaseCheck={kernels:this.activeKernels,factor:supersample,fill:fillFactor,
                peakError:phasePeakError(this.activeKernels.core,supersample,fillFactor)};
        // Preserve the reference convolution if the measured core response changes by more than
        // 3% of its peak at any tested fine-pixel phase, or cannot be certified.
        return this.phaseCheck.peakError <= .03 ? native : null;
    }

    _optics(radiance, optics, background, sample = null) {
        this.deferredOptics = null; this.deferredPhaseOptics = null; this.opticsFused = false;
        // Reuse the near image as contrast scratch until its forward FFT is done.
        const nearImage = this._target("nearOptics", radiance.width, radiance.height);
        const contrastRect=this.compactRadianceFrame?.fine;
        if (contrastRect) this._clearContrast(nearImage);
        this._pass("contrast", shaders.contrastFragment,
            {tInput: radiance.texture, tBackground: background.texture}, nearImage,contrastRect);
        let plan = this.nearPlan;
        const fast = this.fastPhysicalPreview === true && !this.analysis && !this.synchronous && sample;
        const detectorPlan = fast ? this._phasePlan(plan,sample.settings) : null;
        if (!detectorPlan && plan.packed && sample && !this.analysis && !this.synchronous && this.croppedPackedOptics !== false && this.contrastRegion) {
            const [x,y,w,h] = this.contrastRegion.map(v => v * sample.settings.supersample);
            // Two real tiles fit one RG complex transform. Keep the already prepared FFT dimensions and full
            // finite optical support, so changing this source rectangle never invalidates the kernel spectrum.
            const tileWidth = Math.ceil(w/2);
            if (tileWidth+plan.reach.low[0]+plan.reach.high[0] <= plan.fftWidth &&
                h+plan.reach.low[1]+plan.reach.high[1] <= plan.fftHeight) {
                plan = {...plan,singleComplex:true,tilesX:2,tilesY:1,tileWidth,tileHeight:h,
                    sourceSize:[w,h],sourceOrigin:[x,y]};
            }
        }
        if (detectorPlan) plan=detectorPlan;
        this.frameNearPlan = plan;
        const near = detectorPlan ? this._detectorPhaseNear(nearImage.texture,plan,sample.settings) : plan.packed ? this._convolvePacked(nearImage.texture, plan) :
            this._convolve(nearImage.texture, radiance.width, radiance.height, "opticalSpectrum", this.fftWidth, this.fftHeight);
        // The far branch must consume contrast before this scratch is overwritten.
        let farTexture = this.emptyTexture, fusedFarScale=0;
        this.fusedFarFrame=null;
        this.farResult = null;
        if (this.scatterSplit.farMass > 0) {
            let reduced = nearImage;
            for (let factor = 1; factor < this.scatterSplit.factor; factor *= 2) {
                const output = this._target(`scatterReduce${factor}`, Math.ceil(reduced.width / 2), Math.ceil(reduced.height / 2));
                const active=contrastRect && this.compactPhasePasses !== false ? downsampleView(contrastRect,2*factor) : null;
                if (active) this._clearContrast(output);
                this._pass("scatterReduce", shaders.scatterReduceFragment,
                    {tInput: reduced.texture, sourceSize: [reduced.width, reduced.height], background: 0}, output,active);
                reduced = output;
            }
            // A packed stored spectrum describes a single far tile. Its layout need not contain all
            // reachable lags around the origin, so use the original algorithm for that case.
            const farWindow = fast && !this.farPlan?.packed &&
                farOutputWindow(reduced.width,reduced.height,this.farWidth,this.farHeight);
            this.frameFarWindow = farWindow || null;
            if (farWindow) {
                this.farResult=this._windowedFar(reduced,farWindow);
            } else if(this.farPlan?.packed) {
                const plan=this.farPlan,filtered=this._convolvePacked(reduced.texture,plan,"farSpectrum");
                // Bilinear expansion samples one coarse pixel outside each image edge. Keep that halo rather than
                // clamping it, so edge scattering matches the original zero-padded linear convolution.
                this.farResult=this._target("farCoarse",reduced.width+2,reduced.height+2);
                this._pass("overlapAdd",shaders.overlapAddFragment,{tInput:filtered.texture,fftSize:[plan.fftWidth,plan.fftHeight],
                    sourceSize:plan.sourceSize,sourceOrigin:[1,1],tileSize:[plan.tileWidth,plan.tileHeight],tiles:[plan.tilesX,plan.tilesY],
                    reachLow:plan.reach.low,reachHigh:plan.reach.high},this.farResult);
            } else this.farResult = this._convolve(reduced.texture, reduced.width, reduced.height,
                "farSpectrum", this.farWidth, this.farHeight);
            const farUniforms={tInput:this.farResult.texture,
                fftSize:[farWindow?.fftWidth ?? this.farWidth,farWindow?.fftHeight ?? this.farHeight],
                haloInput:!!this.farPlan?.packed,factor:this.scatterSplit.factor};
            if (detectorPlan && this.scatterSplit.factor%(2*sample.settings.supersample)===0) {
                farTexture=this.farResult.texture;
                fusedFarScale=this.scatterSplit.factor;
                this.fusedFarFrame={uniforms:farUniforms,width:radiance.width,height:radiance.height};
            } else {
                const far=this._target("farScatter",radiance.width,radiance.height);
                this._pass("farUpsample",shaders.farUpsampleFragment,farUniforms,far);
                farTexture=far.texture;
            }
        }
        if (plan.packed && sample && !this.analysis && (detectorPlan || this.fusedSampling !== false)) {
            if (detectorPlan && near.spatial) {
                const [tCore,tMiddle,tOuter]=near.spatial;
                this._pass("sampleSpatial",spatial.sampleSpatial,{tCore,tMiddle,tOuter,
                    tFar:farTexture,tBackground:background.texture,hasFar:this.scatterSplit.farMass>0,
                    factor:sample.settings.supersample,fillFactor:sample.settings.fillFactor,
                    farScale:fusedFarScale,farHalo:!!this.farPlan?.packed},sample.target);
                this.deferredPhaseOptics={radiance,optics,background};
                this.opticsFused=true;
                return true;
            }
            const uniforms = {tInput: near.texture, fftSize: [plan.fftWidth,plan.fftHeight], sourceSize: plan.sourceSize,
                sourceOrigin:plan.sourceOrigin ?? [0,0],
                tileSize: [plan.tileWidth,plan.tileHeight],tiles: [plan.tilesX,plan.tilesY],
                reachLow:plan.reach.low,reachHigh:plan.reach.high,tFar:farTexture,
                hasFar:this.scatterSplit.farMass>0,tBackground:background.texture,factor:sample.settings.supersample,
                fillFactor:sample.settings.fillFactor,outputOrigin:[0,0]};
            if (detectorPlan) {
                this._pass("samplePhaseOptics", shaders.samplePhaseOpticsFragment,{...uniforms,
                    farScale:fusedFarScale,farHalo:!!this.farPlan?.packed},sample.target);
                this.deferredPhaseOptics = {radiance,optics,background};
                this.opticsFused = true;
                return true;
            }
            this._pass("samplePackedOptics", shaders.samplePackedOpticsFragment, uniforms, sample.target);
            this.deferredOptics = {near,plan,nearImage,farTexture,background,optics}; this.opticsFused = true;
            return true;
        }
        if (plan.packed) this._pass("overlapAdd", shaders.overlapAddFragment, {tInput: near.texture,
            sourceOrigin:plan.sourceOrigin ?? [0,0],
            fftSize: [plan.fftWidth, plan.fftHeight], sourceSize: plan.sourceSize, tileSize: [plan.tileWidth, plan.tileHeight],
            tiles: [plan.tilesX, plan.tilesY], reachLow: plan.reach.low, reachHigh: plan.reach.high}, nearImage);
        else this._pass("copy", shaders.copyFragment, {tInput: near.texture}, nearImage);
        this._pass("opticsSum", shaders.opticsSumFragment, {tInput: nearImage.texture,
            tFar: farTexture, hasFar: this.scatterSplit.farMass > 0, tBackground: background.texture}, optics);
    }

    _prepareFixedPattern(settings) {
        const key = JSON.stringify([settings.detectorWidth, settings.detectorHeight, settings.noiseSeed, settings.fixedPatternFraction]);
        if (key === this.fixedPatternKey) return;
        this._removeTexture(this.fixedPatternTexture);
        this.fixedPatternTexture = this._ownTexture(scalarTexture(fixedPatternMap(settings), settings.detectorWidth, settings.detectorHeight));
        this.fixedPatternKey = key;
    }

    _prepareAtmosphere(settings, sounding = null) {
        this.seaEnvironmentRebuilt = false;
        const options = {visibilityM: settings.visibilityM, densityScale: settings.atmosphereEnabled ? 1 : 0};
        this.workerAtmosphere = {sounding, options:{...options, surfaceWaterVaporDensityKgM3:settings.waterVaporDensityKgM3,
            surfaceTemperatureK:settings.surfaceTemperatureK}};
        const measured = sounding ? soundingAtmosphere(sounding, options) : null;
        const contentKey = measured?.contentKey ?? JSON.stringify(["standard-v1", options,
            settings.surfaceTemperatureK, settings.waterVaporDensityKgM3]);
        if (contentKey !== this.profileContent) {
            this.atmosphere = measured?.atmosphere ?? createAtmosphere({...options,
                surfaceWaterVaporDensityKgM3: settings.waterVaporDensityKgM3, surfaceTemperatureK: settings.surfaceTemperatureK});
            this.profileContent = contentKey;
            // The cache keys below name the profile by this short identity: a sounding's content key holds every level.
            this.profileKey = `profile-${this.profileSerial = (this.profileSerial ?? 0) + 1}`;
        }
        this.atmosphereProfile = Object.freeze({source: measured ? "sounding" : "standard", contentKey,
            ...(measured ? {stationId: sounding.stationId ?? null, time: sounding.time ?? null,
                year: sounding.year ?? null, month: sounding.month ?? null, day: sounding.day ?? null,
                hour: sounding.hour ?? null, assumptions: measured.assumptions} : {})});
        const geometry = {sensorAltitudeM: settings.sensorAltitudeM, elevationRad: settings.pathElevationDeg * Math.PI / 180};
        const band = {minUm: settings.bandMinUm, maxUm: settings.bandMaxUm};
        // Center-ray reference and foreground transfer. The background elevation
        // table uses the same atmosphere, photon band and 96-segment quadrature.
        const accuracy = {segments: 96, quantity: "photon", band};
        // Interactive views with the sky gradient draw the background from the validated sky table and ignore this
        // center value, so its path integral (the slowest step of a moving frame) is deferred: _prepareSkyBackground
        // reads it from that table, as the sky shader does (within the table's bound), or integrates it exactly when
        // the table is a rough-sea table. Analysis and synchronous renders integrate it here as before.
        const deferSky = !this.analysis && !this.synchronous && settings.skyGradient;
        const skyKey = JSON.stringify([this.profileKey, geometry, band, this.rayGeometry?.key, deferSky]);
        if (settings.skySource === "atmosphere" && skyKey !== this.skyKey) {
            const mapped = this.rayGeometry?.ray(geometry.elevationRad, this.atmosphere.options.topAltitudeM);
            const atmosphere = this.atmosphere;
            const exact = mapped ? () => ({...mapped, radiance: evaluatePhotonPath(mapped, atmosphere, accuracy).pathRadiance}) :
                () => clearSky(geometry, atmosphere, accuracy);
            // The surface test is geometric and cheap; only a sky ray's path integral is deferred.
            const surfaceRay = mapped ? mapped.kind === "surface" :
                Number.isFinite(thermalSeaDistance(geometry.sensorAltitudeM, Math.sin(geometry.elevationRad)));
            this.skyRay = mapped?.kind === "surface" ? mapped :
                deferSky && !surfaceRay ? {...(mapped ?? {kind: "sky"}), radiance: null, exact} : exact();
            this.skyKey = skyKey;
        }
        const sky = settings.skySource === "manual" ? null : this.skyRay;
        const surface = sky?.kind === "surface";
        this.seaSettingsKey = JSON.stringify([settings.seaMode, settings.seaWindMps, settings.seaWindDirectionRad,
            settings.seaSkinTemperatureK, settings.seaSwellHeightM, settings.seaSwellPeriodS, settings.seaSwellDirectionRad]);
        const backgroundKey = JSON.stringify([skyKey, this.playbackPreview, settings.skySource, this.seaSettingsKey, this.seaWind,
            this.skyView?.up,
            settings.skySource === "manual" ? settings.skyTemperatureK : surface ? settings.surfaceTemperatureK : null]);
        if (backgroundKey !== this.backgroundKey) {
            const azimuthRad = this.skyView && this.seaWind ? seaRayAzimuth([0, 0, -1], this.skyView.up, this.seaWind) : 0;
            const physical = this.rayGeometry ? sky : geometry;
            const deferred = deferSky && (surface && settings.seaMode === "statistical" && this.seaSkyCacheEnabled || !surface && sky?.radiance === null);
            const result = deferred ? null : surface ? (settings.seaMode === "statistical" ? this._statisticalSea(settings).evaluate({...physical, azimuthRad}) :
                seaBackground({...physical, temperatureK: settings.surfaceTemperatureK}, this.atmosphere, accuracy)) : sky;
            const photonRadiance = deferred ? null : result ? result.radiance.reduce((total, value) => total + value, 0) :
                inBandRadiance(settings.skyTemperatureK, band).photon;
            this.background = Object.freeze({source: settings.skySource, kind: surface ? "sea" : sky ? "sky" : "manual",
                photonRadiance, scaledPhotonRadiance: deferred ? null : photonRadiance / PHOTON_SCALE,
                brightnessTemperatureK: deferred ? null : apparentTemperature(photonRadiance, {quantity: "photon", band}),
                deferredRadiance: deferred,
                ...(surface ? {surfaceDistanceM: sky.distanceM, status: "estimated",
                    seaMode: settings.seaMode, skinTemperatureK: settings.seaMode === "statistical" ? settings.seaSkinTemperatureK : settings.surfaceTemperatureK,
                    reason: settings.seaMode === "statistical" ? "Estimated ensemble mean, gray water, directional clear sky, independent Smith hiding and black-cavity closure; no moving crest occlusion." :
                        "Smooth comparison sea at surface air temperature."} : {})});
            this.backgroundKey = backgroundKey;
        }
        // A scene with per-pixel sea depth can retain farther objects above the
        // center ray's sea hit. Keep the strict first-hit limit for other hosts.
        const extendForegroundRange = this.radianceAdapter?.extendForegroundRange === true &&
            (surface || settings.skySource === "manual" && geometry.elevationRad < 0);
        const surfaceLimited = !extendForegroundRange && Number.isFinite(this.background.surfaceDistanceM);
        const maxRangeM = surfaceLimited ? Math.min(settings.atmosphereMaxRangeM, this.background.surfaceDistanceM) :
            settings.atmosphereMaxRangeM;
        const synchronous = this.analysis || this.synchronous;
        // Publishing a worker domain must update a stationary view as well as a moving one. The pose can be
        // unchanged when the first domain finishes after the user seeks to a different frame.
        const key = JSON.stringify([synchronous, this.playbackPreview, this.profileKey, geometry, band, maxRangeM, extendForegroundRange, this.rayGeometry?.key,
            synchronous ? null : this.rangeCache.builds ?? 0]);
        if (this.atmosphereKey === key) {
            if (this.rangeReport) this.rangeReport.pending = !!this.rangeCache.pending;
            return;
        }
        const vacuum = !settings.atmosphereEnabled || maxRangeM === 0;
        const lastAltitude = this.previousRangeAltitude;
        this.previousRangeAltitude = geometry.sensorAltitudeM;
        const levelCamera = this.fastPhysicalPreview && lastAltitude !== undefined && Math.abs(lastAltitude-geometry.sensorAltitudeM) < .005;
        const rangeOptions = {maxRangeM, ...geometry, band, atmosphere: this.atmosphere, rayGeometry: this.rayGeometry,
            // Start near the validated live domain rather than spending six failed builds halving a 1024 m seed.
            // These only size the work cache; the same interior probes and error limits decide publication.
            initialHalfElevationRad: Math.abs(geometry.elevationRad) > .04 ? .016 : .0005, initialHalfAltitudeM: levelCamera ? .025 : 32,
            workerAtmosphere: {sounding, options: {...options, surfaceWaterVaporDensityKgM3: settings.waterVaporDensityKgM3,
                surfaceTemperatureK: settings.surfaceTemperatureK}},
            extendForegroundRange, surfaceLimited, rangeLimitM: settings.atmosphereMaxRangeM};
        const cachedRange = !vacuum && !synchronous ? this.rangeCache.request(rangeOptions, this.atmosphere) : null;
        const rangeLUT = vacuum ? {size: 2, maxRangeM,
            transmission: new Float32Array(24).fill(1), pathRadiance: new Float32Array(24)} :
            cachedRange ?? (this.fastPhysicalPreview && !synchronous ?
                interactiveRangeTable(rangeOptions, this.rangePreviewHistory ??= {}, this.playbackPreview) : createRangeLUT(rangeOptions));
        this.rangeLUT = rangeLUT;
        this.rangeReport = cachedRange ? this.rangeCache.report :
            {status: "calculated", transmissionError: 0, pathErrorK: 0, ...rangeLUT.validation, pending: !!this.rangeCache.pending};
        // A new range table changes only each surface's small range texture. Keep the materials and recompute those
        // textures from the cached source spectra, with the same arithmetic as a new surface; surfaces without a
        // range texture do not depend on the table.
        for (const surface of this.resources.surfaces.values()) {
            if (!surface.spectrum || !surface.texture) continue;
            const previous = surface.texture.image?.data;
            const data = this._surfaceTextureData(surface.spectrum, surface.innerSpectrum, previous);
            if (data === previous) {
                surface.texture.needsUpdate = true;
            } else {
                this._removeTexture(surface.texture);
                surface.texture = this._ownTexture(dataTexture(data, this.rangeLUT.size, data.length / (this.rangeLUT.size * 4)));
                surface.material.uniforms.rangeTexture.value = surface.texture;
            }
            surface.material.uniforms.rangeMaxM.value = this.rangeLUT.maxRangeM;
            surface.material.uniforms.rangeSamples.value = this.rangeLUT.size;
        }
        for (const table of this.resources.terrainTables?.values() ?? []) {
            this._updateTerrainTable(table);
        }
        this.atmosphereKey = key;
    }

    // Per-sample surface source radiance (red), reflected sunlight (green) and optional directional
    // ground and sky reflections (blue and alpha). Only the red channel includes path radiance.
    // Row 0: the surface; row 1 (thin shells only): the inner face, chosen in the shader for back faces.
    // Then (sky and ground) five rows of reflected environment by normal elevation, transferred without path radiance.
    _surfaceTextureData(spectrum, innerSpectrum = null, previous = null) {
        const rowSize = this.rangeLUT.size * 4, firstEnvironment = innerSpectrum ? 2 : 1;
        const length = (firstEnvironment + (spectrum.environmentRows?.length ?? 0)) * rowSize;
        const data = previous?.length === length ? previous.fill(0) : new Float32Array(length);
        this._surfaceRangeData(spectrum, data, 0);
        if (innerSpectrum) this._surfaceRangeData(innerSpectrum, data, rowSize);
        spectrum.environmentRows?.forEach((bands, row) => {
            sourceRangeLUT(this.rangeLUT, bands, 0, data, (row + firstEnvironment) * rowSize, 4);
        });
        return data;
    }

    // Reflected environment by orientation at a surface's altitude, cached per atmosphere, altitude and ground.
    _environmentTable(altitudeM, settings) {
        // The ground below: the host's estimate (material classes: their mean at the profile's sea-level air
        // temperature), else the uniform ground setting.
        const ground = this.radianceAdapter?.environmentGround?.(this.atmosphere) ??
            {temperatureK: settings.groundTemperatureK, emissivity: settings.groundEmissivity};
        // Inputs only: the atmosphere profile's identity (not the per-frame geometry key), altitude, ground and band.
        const key = JSON.stringify([this.profileKey, altitudeM, ground.temperatureK, ground.emissivity,
            settings.bandMinUm, settings.bandMaxUm]);
        const cache = this.environmentTables ??= new Map();
        let rows = cache.get(key);
        if (!rows) {
            if (cache.size > 32) cache.clear();
            rows = reflectedEnvironmentTable({altitudeM, groundTemperatureK: ground.temperatureK,
                groundEmissivity: ground.emissivity, band: {minUm: settings.bandMinUm, maxUm: settings.bandMaxUm}}, this.atmosphere);
            cache.set(key, rows);
        }
        return {rows, key};
    }

    // Fill one zeroed RGBA row, without an intermediate array for each channel.
    _surfaceRangeData({emission, reflectedSun, transmittance = 0, directionalRows}, data, offset) {
        sourceRangeLUT(this.rangeLUT, emission, 1 - transmittance, data, offset, 4);
        if (directionalRows) {
            sourceRangeLUT(this.rangeLUT, directionalRows[0], 0, data, offset + 2, 4);
            sourceRangeLUT(this.rangeLUT, directionalRows[1], 0, data, offset + 3, 4);
        }
        if (!reflectedSun.some(value => value !== 0)) return;
        for (let sample = 0; sample < this.rangeLUT.size; sample++) {
            for (let band = 0; band < 12; band++) data[offset + sample * 4 + 1] +=
                reflectedSun[band] / PHOTON_SCALE * this.rangeLUT.transmission[sample * 12 + band];
        }
    }

    _updateTerrainTable(table) {
        const previous = table.texture?.image.data, rowSize = this.rangeLUT.size * 4;
        const length = rowSize * table.spectra.length;
        const data = previous?.length === length ? previous.fill(0) : new Float32Array(length);
        table.spectra.forEach((spectrum, row) => this._surfaceRangeData(spectrum, data, row * rowSize));
        if (data === previous) {
            table.texture.needsUpdate = true;
        } else {
            this._removeTexture(table.texture);
            table.texture = this._ownTexture(dataTexture(data, this.rangeLUT.size, table.spectra.length));
        }
    }

    _terrainTable(attributes, settings) {
        // Calculated spectral lookup with at most 0.25 K between rows. Share the
        // physical table across all imagery tiles; only their RGB samplers differ.
        const key = JSON.stringify([attributes.temperatureK, settings.groundTemperatureSpanK, attributes.emissivity,
            settings.environmentTemperatureK, settings.solarScale, settings.bandMinUm, settings.bandMaxUm]);
        const tables = this.resources.terrainTables ??= new Map();
        let table = tables.get(key);
        if (!table) {
            const span = settings.groundTemperatureSpanK, rows = Math.ceil(span / .25) + 1;
            const spectra = Array.from({length: rows}, (_, row) => this._surfaceSpectrum({...attributes,
                temperatureK: attributes.temperatureK - span / 2 + span * row / (rows - 1)}, settings));
            table = {spectra, texture: null};
            this._updateTerrainTable(table); tables.set(key, table);
        }
        table.used = true;
        for (const spectrum of table.spectra) spectrum.used = true;
        return table;
    }

    // Material classes: one row per class, at the air temperature of the profile at the tile's altitude plus the
    // class offset, with the class emissivity. A level surface reflects the sky hemisphere above it (Sky and ground)
    // or the manual environment. The shader mixes the rows by the class weights of each imagery texel.
    _terrainClassTable(attributes, settings) {
        const altitudeM = attributes.terrainAltitudeM ?? 0, classes = attributes.terrainClasses;
        const airK = this.atmosphere.sample(altitudeM).temperatureK;
        const sky = settings.environmentSource === "skyGround" ? this._environmentTable(altitudeM, settings) : null;
        const environment = sky ? {environmentBands: sky.rows[ENVIRONMENT_NORMAL_SINES.length - 1], environmentKey: `${sky.key}|up`} : {};
        const key = JSON.stringify(["classes", this.profileKey, altitudeM, classes.map(c => [c.offsetK, c.emissivity]),
            environment.environmentKey ?? settings.environmentTemperatureK, settings.solarScale, settings.bandMinUm, settings.bandMaxUm]);
        const tables = this.resources.terrainTables ??= new Map();
        let table = tables.get(key);
        if (!table) {
            const spectra = classes.map(c => this._surfaceSpectrum({temperatureK: airK + c.offsetK, emissivity: c.emissivity,
                ...environment}, settings));
            table = {spectra, texture: null, key, airK};
            this._updateTerrainTable(table); tables.set(key, table);
        }
        table.used = true;
        for (const spectrum of table.spectra) spectrum.used = true;
        return table;
    }

    _terrainSurface(attributes, original, settings, sunDirection, mesh) {
        const imagery = this.radianceAdapter?.terrainImage?.(original);
        const texture = imagery ?? original.map;
        const map = texture && mesh?.geometry.attributes[texture.channel ? `uv${texture.channel}` : "uv"] ? texture : null;
        // The day/night shader reads raw sRGB bytes. Standard materials let Three.js decode their maps.
        const rawSRGB = !!map && imagery?.colorSpace === NoColorSpace;
        const vertexColors = !!(original.vertexColors && mesh?.geometry.attributes.color);
        // No source color: retain the uniform fallback, rather than inventing a
        // cool temperature from the default white Three.js material.
        if (!map && !vertexColors && (!original.color || original.color.r === 1 && original.color.g === 1 && original.color.b === 1)) return null;
        const classes = !!attributes.terrainClasses?.length;
        // Mapped roads and buildings, and 3D building walls, refine the class weights (material classes only).
        const mask = classes ? attributes.terrainMask ?? null : null, building = classes && !!attributes.buildingSurfaces;
        const table = classes ? this._terrainClassTable(attributes, settings) : this._terrainTable(attributes, settings);
        // One class material per table: meshes that share an imagery material can lie at different altitudes.
        const key = JSON.stringify(["terrain-color", original.uuid, !!map, map?.channel, rawSRGB, vertexColors, original.side,
            ...(classes ? ["classes", table.key, !!mask, building] : [attributes.temperatureK, settings.groundTemperatureSpanK,
                attributes.emissivity, settings.environmentTemperatureK, settings.solarScale]), this.radianceAdapter?.materialKey]);
        let surface = this.resources.surfaces.get(key);
        if (!surface) {
            const pass = material(shaders.terrainRadianceFragment, {rangeTexture: table.texture,
                rangeMaxM: this.rangeLUT.maxRangeM, rangeSamples: this.rangeLUT.size,
                temperatureSamples: table.spectra.length, sunViewDirection: sunDirection,
                terrainMap: map, mapTransform: map?.matrix, terrainColor: original.color ?? new Color(1, 1, 1),
                groundMask: mask?.texture ?? null, groundMaskRect: new Vector4(...(mask?.rect ?? [0, 0, 1, 1])),
                upView: new Vector3(0, 1, 0), ellipsoid: new Vector2(6378137, 0.00669437999014)}, shaders.terrainRadianceVertex);
            pass.map = map; pass.vertexColors = vertexColors;
            if (rawSRGB) pass.defines.TERRAIN_SRGB = "";
            if (classes) pass.defines = {...pass.defines, MATERIAL_CLASSES: ""};
            if (mask) pass.defines = {...pass.defines, GROUND_MASK: ""};
            if (building) pass.defines = {...pass.defines, BUILDING_SURFACES: ""};
            pass.side = original.side; pass.depthTest = pass.depthWrite = true;
            try { this.radianceAdapter?.prepareMaterial?.(pass); }
            catch (error) { pass.dispose(); throw error; }
            surface = {material: pass, texture: null}; this.resources.surfaces.set(key, surface);
        }
        if (map?.matrixAutoUpdate) map.updateMatrix();
        const pass = surface.material;
        // Three.js selects the same map channel and sRGB decoding as RGB rendering.
        if (pass.map !== map) {pass.map = map; pass.needsUpdate = true;}
        pass.visible = original.visible; pass.side = original.side;
        pass.uniforms.rangeTexture.value = table.texture;
        pass.uniforms.temperatureSamples.value = table.spectra.length;
        pass.uniforms.rangeMaxM.value = this.rangeLUT.maxRangeM;
        pass.uniforms.rangeSamples.value = this.rangeLUT.size;
        pass.uniforms.sunViewDirection.value = sunDirection;
        pass.uniforms.terrainMap.value = map;
        pass.uniforms.mapTransform.value = map?.matrix;
        pass.uniforms.terrainColor.value = original.color ?? new Color(1, 1, 1);
        if (mask) {pass.uniforms.groundMask.value = mask.texture; pass.uniforms.groundMaskRect.value.fromArray(mask.rect);}
        if (building && this.upView) pass.uniforms.upView.value.copy(this.upView);
        surface.used = true;
        return pass;
    }

    _statisticalSea(settings) {
        const key = JSON.stringify([this.profileKey, this.seaSettingsKey, settings.bandMinUm, settings.bandMaxUm]);
        if (key !== this.statisticalSeaKey) {
            const start = performance.now();
            this.statisticalSea = createStatisticalSea(settings, this.atmosphere); this.statisticalSeaKey = key;
            this.seaEnvironmentBuildMs = performance.now() - start; this.seaEnvironmentRebuilt = true;
        }
        return this.statisticalSea;
    }

    _prepareSkyBackground(settings, view) {
        this.skyView = view;
        this.skySensorAltitudeM = settings.sensorAltitudeM;
        const range = skyElevationRange(view);
        const horizonRad = this.rayGeometry?.horizonRad ?? -Math.acos(6371000 / (6371000 + settings.sensorAltitudeM));
        const quickDepth = this.fastPhysicalPreview && !this.analysis && !this.synchronous;
        // A fixed observer can pan or tilt through the same depth table. Cover
        // a little extra dip during playback so a downward tilt also benefits.
        const minimum = Math.min(range.minRad, horizonRad);
        const depthMinimum = this.playbackPreview && minimum < horizonRad ?
            Math.max(-Math.PI / 2, Math.floor(minimum / .05) * .05) : minimum;
        const depthKey = JSON.stringify([this.rayGeometry?.key, depthMinimum, !!quickDepth, this.playbackPreview]);
        if (this.rayGeometry && depthKey !== this.seaDepthKey) {
            let table;
            if (this.playbackPreview) {
                table = indexSeaDepth(projectedSeaDepth(this.rayGeometry, depthMinimum));
            } else if (quickDepth) {
                const match = interactiveSeaDepth(this.rayGeometry, minimum, this.interactiveDepthDomain);
                table = match.table;
                this.interactiveDepthDomain = match.domain;
            } else table = createThermalDepthTable(this.rayGeometry, minimum);
            this.seaDepthTexture = this._tableTexture(this.seaDepthTexture, table.data, table.sampleCount);
            this.seaDepthTable = table; this.seaDepthKey = depthKey;
        }
        const gradient = settings.skySource === "atmosphere" && settings.skyGradient;
        this.skyCacheRebuilt = false;
        const rough = gradient && settings.seaMode === "statistical" && range.minRad < horizonRad;
        const playbackSea = rough && this.playbackPreview && this.seaSkyCacheEnabled;
        if (gradient) {
            const key = JSON.stringify([this.analysis || this.synchronous, this.profileKey, settings.sensorAltitudeM, range, this.seaSettingsKey, rough ? [this.seaWind, view] : null,
                settings.surfaceTemperatureK, settings.bandMinUm, settings.bandMaxUm, this.rayGeometry?.key,
                this.seaSkyCacheEnabled, this.seaSkyCache.builds, !!playbackSea, !!quickDepth]);
            if (key !== this.skyTableKey) {
                const started = performance.now();
                const options = {view, sensorAltitudeM: settings.sensorAltitudeM,
                    rayGeometry: this.rayGeometry,
                    temperatureK: settings.surfaceTemperatureK,
                    band: {minUm: settings.bandMinUm, maxUm: settings.bandMaxUm}};
                let table;
                if (rough) {
                    const sea = this._statisticalSea(settings);
                    if (playbackSea) {
                        // The camera can move out of a worker's altitude domain before it finishes.
                        // Reuse the water spectrum instead, and integrate this frame's outgoing rays.
                        table = createSeaSkyTable(view, this.seaWind, settings, this.atmosphere, sea.playback, this.rayGeometry,
                            {initialSamples: 9, maxPaddingRad: .012, azimuthMarginRad: .075, altitudeReuse: "linear"});
                    } else if (quickDepth) {
                        // A paused preview can scrub a level track. Keep the full
                        // angular table without building a moving altitude domain.
                        table = createSeaSkyTable(view, this.seaWind, settings, this.atmosphere, sea, this.rayGeometry,
                            {altitudeReuse: "level"});
                    } else if (!this.analysis && !this.synchronous && this.seaSkyCacheEnabled) {
                        table = this.seaSkyCache.table(view, this.seaWind, settings, this.atmosphere, sea, this.rayGeometry, this.workerAtmosphere);
                    } else table = createSeaSkyTable(view, this.seaWind, settings, this.atmosphere, sea, this.rayGeometry);
                } else table = this.analysis || this.synchronous ? createSkyElevationLUT(options, this.atmosphere) :
                    this.skyCache.table(options, this.atmosphere);
                const data = table.data ?? new Float32Array(table.sampleCount * 4);
                if (!rough) table.elevations.forEach((value, i) => {
                    data[i * 4] = value; data[i * 4 + 1] = table.photonRadiances[i] / PHOTON_SCALE;
                });
                if (table !== this.skyTable) {
                    this.skyTableTexture = this._tableTexture(this.skyTableTexture, data, table.width ?? table.sampleCount,
                        table.textureHeight ?? table.rows?.length ?? 1);
                    this.skyBuildMs = performance.now() - started; this.skyCacheRebuilt = true;
                }
                this.skyTable = table; this.skyTableKey = key;
            }
        }
        this.skyGradient = gradient; this.roughSky = rough;
        if (this.background?.deferredRadiance) {
            // The deferred center value (see _prepareAtmosphere): the sky shader's own lookup in the table just prepared,
            // or the exact path integral where the table is a rough-sea table.
            const band = {minUm: settings.bandMinUm, maxUm: settings.bandMaxUm};
            const offset = (this.rayGeometry?.horizonRad ?? -Math.acos(6371000 / (6371000 + settings.sensorAltitudeM))) - this.skyTable.horizonRad;
            const photonRadiance = gradient && rough ? seaTableRadiance(this.skyTable,range.centerRad - offset,
                seaRayAzimuth([0,0,-1],view.up,this.seaWind)) : gradient ? skyTableRadiance(this.skyTable, range.centerRad - offset) :
                this.skyRay.exact().radiance.reduce((total, value) => total + value, 0);
            this.background = Object.freeze({...this.background, deferredRadiance: false, photonRadiance,
                scaledPhotonRadiance: photonRadiance / PHOTON_SCALE,
                brightnessTemperatureK: apparentTemperature(photonRadiance, {quantity: "photon", band})});
        }
        this.frameBackground = Object.freeze({...this.background, gradient,
            ...(rough ? {sea: {spectrum: this.statisticalSea.spectrum, hiding: this.statisticalSea.hiding,
                environment: this.statisticalSea.environment, quadrature: this.statisticalSea.quadrature,
                interpolatedSource: !!playbackSea && this.statisticalSea.playback.interpolatedSource,
                altitudeInterpolation: this.skyTable.altitudeDomain ?? null,
                environmentBuildMs: this.seaEnvironmentRebuilt ? this.seaEnvironmentBuildMs : 0,
                azimuthRows: this.skyTable.rows.length, azimuthInterpolation: this.skyTable.azimuthInterpolation,
                cacheBuildMs: this.skyCacheRebuilt ? this.skyBuildMs : 0, lastBuildMs: this.skyBuildMs, textureBytes: this.skyTable.data.byteLength, gpuMs: null}} : {}),
            elevationRangeDeg: [range.minRad * 180 / Math.PI, range.maxRad * 180 / Math.PI],
            rangeConvention: "enclosing frame diagonal plus margin",
            photonRadianceRange: gradient ? this.skyTable.photonRadianceRange :
                [this.background.photonRadiance, this.background.photonRadiance],
            sampleCount: gradient ? this.skyTable.sampleCount : 1,
            ...(gradient ? {interpolation: {...this.skyTable.interpolation,
                altitudeErrorK: this.skyTable.altitudeDomain?.maxErrorK ?? 0,
                ...(this.skyTable.interpolation.toleranceK ? {
                    maxErrorK: this.skyTable.interpolation.maxErrorK + (this.skyTable.altitudeDomain?.maxErrorK ?? 0), toleranceK: .005} : {}),
                mode: playbackSea ? "playback angular and altitude interpolation" :
                    this.analysis || this.synchronous ? "reference table" : "bounded angular and altitude reuse"},
                horizonElevationDeg: horizonRad * 180 / Math.PI} : {})});
    }

    // Thermal attributes are dimensionless emissivity plus K; ancestry ends at scene.
    _attributes(mesh, scene, settings) {
        let nearest = null;
        for (let ancestor = mesh; ancestor; ancestor = ancestor.parent) {
            if (ancestor.userData?.thermal === false) return false;
            if (!nearest && ancestor.userData?.thermal && typeof ancestor.userData.thermal === "object") nearest = ancestor.userData.thermal;
            if (ancestor === scene) break;
        }
        if (!nearest) return resolveSignatures({}, settings.ambientTemperatureK).airframe;
        if (nearest.profile || nearest.parameters || nearest.presetId) {
            const resolved = resolveSignatures(nearest, settings.ambientTemperatureK);
            return nearest.zone ? resolved.resolveZone(nearest.zone) : resolved.airframe;
        }
        const resolved = resolveSignatures(nearest, settings.ambientTemperatureK);
        return nearest.zone && nearest.temperatureK === undefined && nearest.emissivity === undefined
            ? resolved.resolveZone(nearest.zone) : resolved.airframe;
    }

    _surfaceSpectrum(attributes, settings) {
        const interactive = !this.analysis && !this.synchronous;
        // Calculated reuse error is zero: all inputs to the spectral integration
        // are matched exactly. Range transfer is always applied to the current LUT.
        // Keep these CPU arrays separate from surfaces, which atmosphere updates dispose.
        // Nonstandard solar inputs and invalid attributes take the original
        // evaluation path, including its input validation.
        // interior: the inner face of a thin closed shell. It reflects the interior, not the scene environment, and
        // receives no direct sun. Inside a shell of one layer every wall emits e B(T), reflects r of the interior and
        // transmits t of the outside, so the interior radiance is L = (e B(T) + t L_env) / (e + t) (calculated).
        // volume: a gas emitter (a flame proxy) reflects neither the environment nor the sun.
        const transmittance = attributes.transmittance ?? 0, interior = !!attributes.interior, volume = !!attributes.volume;
        // A scattering layer (lantern paper) passes only directTransmittance as an image (the blend weight); the
        // scattered rest adds the diffuse light from the other side: the interior's average radiance on the outer
        // face, the outside environment on the inner face (the flame's own glow is added per fragment in the shader).
        const imageTransmittance = Math.min(transmittance, attributes.directTransmittance ?? transmittance);
        const scattered = transmittance - imageTransmittance;
        // Sky and ground: the outer face's reflection comes from per-orientation rows (environmentRows, by normal
        // elevation, added in the shader), and the interior and diffuse terms use the vertical-wall value.
        const rows = !volume ? attributes.environmentRows ?? null : null;
        // An opaque surface can direct some of its existing reflectance toward the mirror ray.
        const directionality = attributes.directionalRows ? attributes.skyGroundReflection : 0;
        // environmentBands: one reflected environment for the whole surface (a level ground class reflects the sky
        // hemisphere above it), in place of the manual temperature.
        const bands = !rows && !volume ? attributes.environmentBands ?? null : null;
        const cacheable = interactive && attributes.solar === undefined && attributes.cosIncidence === undefined &&
            Number.isFinite(attributes.temperatureK) && Number.isFinite(attributes.emissivity) && Number.isFinite(transmittance);
        const key = cacheable ? JSON.stringify([attributes.temperatureK, attributes.emissivity, transmittance, imageTransmittance, interior, volume,
            attributes.environmentKey ?? settings.environmentTemperatureK, settings.solarScale, settings.bandMinUm, settings.bandMaxUm]) : null;
        const cache = cacheable ? (this.resources.surfaceSpectra ??= new Map()) : null;
        let spectrum = cache?.get(key);
        if (!spectrum) {
            const illuminationKey = JSON.stringify([settings.environmentTemperatureK, settings.bandMinUm, settings.bandMaxUm]);
            let illumination = interactive ? this.resources.surfaceIllumination : null;
            if (interactive && illumination?.key !== illuminationKey) {
                illumination = {key: illuminationKey, bands: []};
                this.resources.surfaceIllumination = illumination;
            }
            const emission = new Float64Array(12), reflectedSun = new Float64Array(12);
            atmosphericBands({minUm: settings.bandMinUm, maxUm: settings.bandMaxUm}).forEach((band, index) => {
                const minUm = Math.max(settings.bandMinUm, band.minM * 1e6);
                const maxUm = Math.min(settings.bandMaxUm, band.maxM * 1e6);
                if (maxUm <= minUm) return;
                const response = {minUm, maxUm};
                // Calculated zero-error reuse of the same environment and solar
                // integrals across different temperatures and emissivities.
                const incident = illumination?.bands[index];
                const manual = incident?.environment ?? inBandRadiance(settings.environmentTemperatureK, response);
                const environment = rows ? {energy: 0, photon: rows[2][index]} : bands ? {energy: 0, photon: bands[index]} : manual;
                const opening = attributes.emissivity + transmittance;
                const own = interior && opening > 0 ? inBandRadiance(attributes.temperatureK, response) : null;
                const reflected = own ? {energy: (attributes.emissivity * own.energy + transmittance * environment.energy) / opening,
                    photon: (attributes.emissivity * own.photon + transmittance * environment.photon) / opening} :
                    rows ? {energy: 0, photon: 0} : directionality ?
                        {energy: environment.energy * (1 - directionality), photon: environment.photon * (1 - directionality)} : environment;
                const gray = grayBodyRadiance({...attributes, environment: volume ? {energy: 0, photon: 0} : reflected}, response);
                // The interior average radiance seen by the outer face's other side, or the outside environment.
                const insideAverage = scattered > 0 && !interior ? (attributes.emissivity * inBandRadiance(attributes.temperatureK, response).photon +
                    transmittance * environment.photon) / (attributes.emissivity + transmittance) : 0;
                emission[index] = gray.total.photon + scattered * (interior ? environment.photon : insideAverage);
                const solar = incident?.solar ?? solarIrradiance({}, response);
                reflectedSun[index] = interior || volume ? 0 : (1 - attributes.emissivity - transmittance) * solar.photon * settings.solarScale / Math.PI;
                if (illumination && !incident) illumination.bands[index] = {environment: manual, solar};
            });
            // The outer face reflects r of each orientation's environment.
            const reflectance = Math.max(0, 1 - attributes.emissivity - transmittance);
            const environmentRows = rows && !interior && reflectance > 0 && directionality < 1 ?
                rows.map(row => row.map(value => reflectance * (1 - directionality) * value)) : null;
            const directionalRows = attributes.directionalRows?.map(row => row.map(value => reflectance * directionality * value));
            spectrum = {emission, reflectedSun, transmittance: imageTransmittance, environmentRows, directionalRows};
            cache?.set(key, spectrum);
        }
        spectrum.used = true;
        return spectrum;
    }

    _floatBlend() {
        return !!this.renderer?.extensions?.has?.("EXT_float_blend");
    }

    // Band transmission at a distance, sampled exactly as the radiance shader samples a surface's range texture.
    _rangeTransmission(distanceM) {
        const {size, maxRangeM, transmission} = this.rangeLUT, bands = new Float64Array(12);
        const position = (maxRangeM > 0 ? Math.sqrt(Math.min(1, Math.max(0, distanceM / maxRangeM))) : 0) * (size - 1);
        const lower = Math.min(size - 2, Math.floor(position)), fraction = position - lower;
        for (let band = 0; band < 12; band++)
            bands[band] = transmission[lower * 12 + band] * (1 - fraction) + transmission[(lower + 1) * 12 + band] * fraction;
        return bands;
    }

    // In-band photon intensity (photons s^-1 sr^-1 per band) of a gas volume seen from the side: e B_b(T) times the
    // ellipse inscribed in its world-scaled bounding box (the flame proxy is an ellipsoid).
    _volumeIntensity(mesh, attributes, settings) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const size = mesh.geometry.boundingBox.getSize(new Vector3()).multiply(mesh.getWorldScale(new Vector3()));
        const area = Math.PI / 4 * Math.max(size.x, size.z) * size.y;
        const key = JSON.stringify([attributes.temperatureK, attributes.emissivity, area, settings.bandMinUm, settings.bandMaxUm]);
        const cache = this.volumeIntensityCache ??= new Map();
        let bands = cache.get(key);
        if (!bands) {
            if (cache.size > 64) cache.clear();
            bands = new Float64Array(12);
            atmosphericBands({minUm: settings.bandMinUm, maxUm: settings.bandMaxUm}).forEach((band, index) => {
                const minUm = Math.max(settings.bandMinUm, band.minM * 1e6), maxUm = Math.min(settings.bandMaxUm, band.maxM * 1e6);
                if (maxUm > minUm) bands[index] = attributes.emissivity * inBandRadiance(attributes.temperatureK, {minUm, maxUm}).photon * area;
            });
            cache.set(key, bands);
        }
        return Float64Array.from(bands);
    }

    _surface(attributes, original, settings, sunDirection, mesh) {
        if (attributes.sea) {
            const key = JSON.stringify(["statistical-sea", original.side, this.radianceAdapter?.materialKey]);
            let surface = this.resources.surfaces.get(key);
            if (!surface) {
                const fragment = shaders.skyFragment.replace("in vec2 vUv;", "in vec3 vViewPosition;\nin vec3 vProjectedPosition;")
                    .replace("vec3 ray=orthographic ? vec3(0.0,0.0,-1.0) : normalize((inverseProjection*vec4(vUv*2.0-1.0,0.0,1.0)).xyz);", "vec3 ray=normalize(vViewPosition); if (projectedSea) ray=normalize(vProjectedPosition);")
                    .replace("void main() {", "void main() {\n#include <logdepthbuf_fragment>\n");
                const pass = material("#include <logdepthbuf_pars_fragment>\n" + fragment, this._skyUniforms(null, this.background.scaledPhotonRadiance), shaders.radianceVertex);
                pass.depthTest = pass.depthWrite = true; pass.side = original.side; pass.visible = original.visible;
                this.radianceAdapter?.prepareMaterial?.(pass);
                surface = {material: pass, texture: null}; this.resources.surfaces.set(key, surface);
            }
            for (const [key, value] of Object.entries(this._skyUniforms(null, this.background.scaledPhotonRadiance))) surface.material.uniforms[key].value = value;
            surface.used = true; return surface.material;
        }
        if (attributes.terrainColor) {
            const terrain = this._terrainSurface(attributes, original, settings, sunDirection, mesh);
            if (terrain) return terrain;
        }
        // A thin layer that transmits t blends over what is behind it: out = source + t * behind (premultiplied,
        // alpha = 1 - t), after the opaque surfaces and without writing depth. Three.js draws a transparent double-
        // sided material back faces first, so a convex shell composites in order around an opaque inner part.
        // Without float blending the layer is drawn opaque (reflectance 1 - e); _radiance reports that.
        const reflection = (attributes.transmittance ?? 0) === 0 ? attributes.skyGroundReflection ?? 0 : 0;
        if ((attributes.transmittance ?? 0) > 0 && !this._floatBlend()) attributes = {...attributes, transmittance: 0};
        const transmittance = attributes.transmittance ?? 0;
        const imageTransmittance = Math.min(transmittance, attributes.directTransmittance ?? transmittance);
        // diffuser: x scattered transmittance, y reflectance, z forward-lobe fraction, w lobe Gaussian sigma (rad).
        const diffuser = [transmittance - imageTransmittance, Math.max(0, 1 - attributes.emissivity - transmittance),
            attributes.lobeFraction ?? 0, (attributes.lobeHwhmDeg ?? 0) * Math.PI / 180 / Math.sqrt(2 * Math.LN2)];
        // Sky and ground: reflected environment by orientation at the surface's altitude (_radiance supplies it).
        if (attributes.environmentAltitudeM !== undefined && !attributes.volume &&
            (Math.max(0, 1 - attributes.emissivity - transmittance) > 0 || transmittance > 0)) {
            const table = this._environmentTable(attributes.environmentAltitudeM, settings);
            const diffuseSky = settings.environmentSource === "skyGround";
            attributes = {...attributes, environmentRows: diffuseSky ? table.rows : null,
                directionalRows: reflection > 0 ? [table.rows[0], table.rows.at(-1)] : null,
                environmentKey: JSON.stringify([table.key, reflection, diffuseSky ? null : settings.environmentTemperatureK])};
        }
        const key = JSON.stringify([attributes.temperatureK, attributes.emissivity, transmittance, imageTransmittance, diffuser,
            !!attributes.volume, original.side, original.visible, attributes.environmentKey ?? settings.environmentTemperatureK,
            settings.solarScale, settings.bandMinUm, settings.bandMaxUm, this.radianceAdapter?.materialKey]);
        let surface = this.resources.surfaces.get(key);
        if (!surface) {
            const spectrum = this._surfaceSpectrum(attributes, settings);
            // A thin shell's back faces are its inner side (outward winding): through the near wall the camera sees
            // the far wall's inner face, which reflects the interior.
            const innerSpectrum = transmittance > 0 && !attributes.volume ? this._surfaceSpectrum({...attributes, interior: true}, settings) : null;
            const textureData = this._surfaceTextureData(spectrum, innerSpectrum);
            const texture = this._ownTexture(dataTexture(textureData, this.rangeLUT.size, textureData.length / (this.rangeLUT.size * 4)));
            const pass = material(shaders.radianceFragment, {rangeTexture: texture,
                rangeMaxM: this.rangeLUT.maxRangeM, rangeSamples: this.rangeLUT.size,
                sunViewDirection: sunDirection, transmittance: imageTransmittance, innerRow: innerSpectrum ? 1 : 0,
                diffuser: new Vector4(...diffuser), glowSource: new Vector4(0, 0, 0, 0),
                environmentRow: spectrum.environmentRows ? (innerSpectrum ? 2 : 1) : 0, upView: new Vector3(0, 1, 0)}, shaders.radianceVertex);
            if (spectrum.directionalRows) pass.defines.SKY_GROUND_REFLECTION = 1;
            pass.side = original.side;
            pass.visible = original.visible;
            pass.depthTest = true;
            pass.depthWrite = transmittance === 0;
            if (transmittance > 0) Object.assign(pass, {transparent: true, blending: CustomBlending,
                blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor});
            try {
                this.radianceAdapter?.prepareMaterial?.(pass);
            } catch (error) {
                pass.dispose(); this._removeTexture(texture); throw error;
            }
            surface = {texture, material: pass, spectrum, innerSpectrum};
            this.resources.surfaces.set(key, surface);
        }
        surface.used = true;
        if (surface.spectrum) surface.spectrum.used = true;
        if (surface.innerSpectrum) surface.innerSpectrum.used = true;
        surface.material.uniforms.sunViewDirection.value = sunDirection;
        if (this.upView) surface.material.uniforms.upView?.value.copy(this.upView);
        return surface.material;
    }

    _camera(camera, settings) {
        camera.updateWorldMatrix(true, false);
        const result = camera.clone(false);
        result.matrixAutoUpdate = false;
        result.matrixWorldAutoUpdate = false;
        result.matrix.copy(camera.matrixWorld);
        result.matrixWorld.copy(camera.matrixWorld);
        result.matrixWorldInverse.copy(camera.matrixWorldInverse);
        if (result.isPerspectiveCamera) {
            result.fov = settings.verticalFovDeg;
            result.aspect = settings.detectorWidth / settings.detectorHeight;
            result.zoom = 1;
            result.clearViewOffset();
            result.updateProjectionMatrix();
        }
        return result;
    }

    // Scene/camera positions are m; target is a float texture; sky is scaled photon radiance.
    _prepareUniformSky(settings) {
        const table=this.skyTable;
        if (!this.skyGradient || !table || !this.fastPhysicalPreview || this.analysis || this.synchronous ||
            this.uniformSkySampling === false) {this.frameUniformSky=null;return;}
        const key=[settings.bandMinUm,settings.bandMaxUm].join(",");
        if (table!==this.uniformSkyTable || key!==this.uniformSkyBand) {
            const image=this.skyTableTexture.image;
            // <=0.0005 K at 300 K per component in scaled MWIR radiance. The sum of the
            // absolute cubic azimuth weights is <2, giving <=0.001 K equivalent after mixing.
            const tolerance=.0005*radianceDerivative(300,{minUm:settings.bandMinUm,maxUm:settings.bandMaxUm}).photon/PHOTON_SCALE;
            const grid=uniformSkySampling(image.data,image.width,image.height,!!table.packedAzimuth,
                !!this.roughSky,table.sampleCount,table.horizonRad,tolerance);
            if(grid) {
                const compact=compactSkySampling(grid,!!table.packedAzimuth);
                grid.invariantBins=compact.invariantBins;
                this.uniformSkyValues=this._tableTexture(this.uniformSkyValues,compact.data,compact.width,compact.height);
            }
            this.uniformSkyGrid=grid;
            this.uniformSkyBand=key;this.uniformSkyTable=table;
        }
        this.frameUniformSky=this.uniformSkyGrid;
    }

    _skyUniforms(camera, sky) {
        return {sky, useGradient: this.skyGradient, useUniformSky:!!this.frameUniformSky,
            tUniformSky:this.uniformSkyValues??this.emptyTexture, invariantSkyBins:this.frameUniformSky?.invariantBins??[0,0],
            skyBins:this.frameUniformSky?.bins??1,
            uniformSkyRange:this.frameUniformSky?[this.frameUniformSky.lo,this.frameUniformSky.hi]:[0,1], projectedSea: !!this.rayGeometry,
            tSky: this.skyTableTexture ?? this.emptyTexture, skySamples: this.skyTable?.sampleCount ?? 1,
            directionalSea: this.roughSky ?? false, seaWind: this.seaWind ?? [1, 0, 0],
            cubicSeaAzimuth: !!this.roughSky && this.skyTable.azimuthOrder === 3,
            packedSeaAzimuth: this.skyTable?.packedAzimuth ?? false,
            azimuthRows: this.roughSky ? this.skyTable.rows.length : 1,
            azimuthRange: this.roughSky ? [this.skyTable.minAzimuth, this.skyTable.maxAzimuth] : [0, 1],
            skyUp: this.skyView.up, inverseProjection: camera?.projectionMatrixInverse ?? new Matrix4(),
            skyElevationOffset: this.skyGradient ? (this.rayGeometry?.horizonRad ?? -Math.acos(6371000 / (6371000 + this.skySensorAltitudeM))) - this.skyTable.horizonRad : 0,
            orthographic: !!camera?.isOrthographicCamera};
    }

    _drawSky(camera, target, sky) {
        this._pass("sky", shaders.skyFragment, this._skyUniforms(camera, sky), target);
    }

    _seaGeometryUniforms() {
        return {mappedSea: !!this.rayGeometry, tSeaGeometry: this.seaDepthTexture ?? this.emptyTexture,
            seaGeometrySamples: this.seaDepthTable?.sampleCount ?? 2,
            seaSearchScale: this.seaDepthTable?.searchScale ?? 0,
            apparentHorizon: this.rayGeometry?.horizonRad ?? 0};
    }

    _drawRadiance(scene, camera, target, sky, sharedFineSky = null) {
        if (sharedFineSky) {
            // Both full-field passes see the same camera, frame and sky LUT. Copy R32F at
            // identical texel coordinates. A coverage patch changes projection and still
            // evaluates its own higher-resolution rays.
            this._pass("copy", shaders.copyFragment, {tInput:sharedFineSky.texture}, target);
        } else {
            this._drawSky(camera, target, sky);
        }
        this.renderer.clear(false, true, false);
        if (this.thermalSeaEnabled && this.seaDepthVisible !== false) {
            this._pass("seaDepth", shaders.seaDepthFragment, {inverseProjection: camera.projectionMatrixInverse,
                cameraProjection: camera.projectionMatrix, skyUp: this.skyView.up,
                sensorAltitudeM: this.thermalSensorAltitudeM, cameraFar: camera.far,
                orthographic: !!camera.isOrthographicCamera,
                logarithmicDepth: !!this.renderer.capabilities?.logarithmicDepthBuffer, ...this._seaGeometryUniforms()}, target);
        }
        // Only the layers this draw includes (a coverage patch draws the roots that overlap it).
        const roots = new Set(scene.children), included = mesh => {
            for (let object = mesh; object; object = object.parent) if (roots.has(object)) return true;
            return false;
        };
        const layers = this.transmissiveLayers?.filter(({mesh}) => mesh.visible && included(mesh));
        if (!layers?.length) {
            this.renderer.render(scene, camera);
            this.cloudPass?.draw(camera, target, this.forceCloudShaderComposite);
            return;
        }
        // A transmitting layer writes no depth, so composite back to front: the opaque surfaces, then the cloud
        // sheets and the layers interleaved by camera depth (layers far to near; each layer still depth tested
        // against the opaque surfaces).
        const hidden = [...layers.map(({mesh}) => mesh), ...layers.flatMap(({volumes = []}) => volumes)].filter(mesh => mesh.visible);
        for (const mesh of hidden) mesh.visible = false;
        try {
            this.renderer.render(scene, camera);
        } finally {
            for (const mesh of hidden) mesh.visible = true;
        }
        const sheetDepth = sheet => -(sheet.apparentCenter ?? sheet.center)[2];
        const layerScene = this.transmissiveScene ??= new Scene();
        layerScene.matrixWorldAutoUpdate = false;
        const draw = meshes => {
            layerScene.children = meshes;
            try {
                this.renderer.render(layerScene, camera);
            } finally {
                layerScene.children = [];
            }
        };
        this.cloudPass?.draw(camera, target, this.forceCloudShaderComposite, sheet => sheetDepth(sheet) > layers[0].depthM);
        layers.forEach(({mesh, depthM, volumes, glow}, index) => {
            const materials = [mesh.material].flat();
            if (glow) {
                const center = glow.world.clone().applyMatrix4(camera.matrixWorldInverse), transmission = this._rangeTransmission(center.length());
                const intensity = glow.bands.reduce((sum, value, band) => sum + value * transmission[band], 0) / PHOTON_SCALE;
                for (const material of materials) material.uniforms.glowSource?.value.set(center.x, center.y, center.z, intensity);
            }
            if (volumes?.length) {
                // The shell's far wall, the volumes inside it, then its near wall.
                const sides = materials.map(material => material.side);
                const setSide = side => materials.forEach((material, i) => {
                    material.side = side ?? sides[i]; material.needsUpdate = true;
                });
                try {
                    setSide(BackSide); draw([mesh]);
                    draw(volumes);
                    setSide(FrontSide); draw([mesh]);
                } finally {
                    setSide(null);
                }
            } else draw([mesh]);
            if (glow) for (const material of materials) material.uniforms.glowSource?.value.set(0, 0, 0, 0);
            const nearer = layers[index + 1]?.depthM ?? -Infinity;
            this.cloudPass?.draw(camera, target, this.forceCloudShaderComposite, sheet => sheetDepth(sheet) <= depthM && sheetDepth(sheet) > nearer);
        });
    }

    // A number that changes whenever the cloud occlusion rays could hit something else: the camera pose and layers,
    // and each occluder's layers, transform, geometry revision, draw range, groups and material sides (what
    // Raycaster.intersectObjects reads). Unchanged occluders let the cloud pass keep its sheet tables (ThermalCloudPass).
    // null for occluders whose shape is not in these values (skinned, morphed or batched meshes): the tables are then
    // rebuilt on every frame.
    _occluderRevision(occluders, camera) {
        const identities = this.occluderIdentities ??= new WeakMap();
        const identity = value => {
            if (value == null) return 0;
            if (!identities.has(value)) identities.set(value, this.nextOccluderIdentity = (this.nextOccluderIdentity ?? 0) + 1);
            return identities.get(value);
        };
        const attribute = value => value ? [identity(value), identity(value.data ?? value.array),
            value.version ?? value.data?.version, value.count] : [0, 0, 0, 0];
        const signature = [...camera.matrixWorld.elements, camera.layers.mask];
        for (const mesh of occluders) {
            const geometry = mesh.geometry;
            if (mesh.isSkinnedMesh || mesh.isBatchedMesh || mesh.morphTargetInfluences?.length ||
                Object.keys(geometry.morphAttributes ?? {}).length) {this.occluderSignature = null; return null;}
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            signature.push(identity(mesh), mesh.layers.mask, ...mesh.matrixWorld.elements, identity(geometry),
                ...attribute(geometry.attributes.position), ...attribute(geometry.index),
                geometry.drawRange.start, geometry.drawRange.count, geometry.groups.length,
                ...geometry.groups.flatMap(group => [group.start, group.count, group.materialIndex]),
                Array.isArray(mesh.material) ? materials.length : -1, ...materials.map(material => material?.side ?? -1),
                ...(mesh.isInstancedMesh ? [mesh.count, ...attribute(mesh.instanceMatrix)] : [-1]));
        }
        const previous = this.occluderSignature;
        if (!previous || previous.length !== signature.length || signature.some((value, i) => value !== previous[i]))
            this.occluderRevisionCount = (this.occluderRevisionCount ?? 0) + 1;
        this.occluderSignature = signature;
        return this.occluderRevisionCount;
    }

    // Mesh bounds projected to detector pixels. Refinement draws the whole scene at
    // each tile, so foreground occlusion and background replacement remain correct.
    _coverageTiles(meshes, camera, settings, terrainBounds) {
        const tiles = new Map();
        this.coverageBounds = new Map();
        // The surface skip and the tile budget bound the cost of an interactive frame. Analysis and offline renders
        // keep the complete refinement, so their results do not change.
        const interactive = !this.analysis && !this.synchronous;
        const preview = interactive && this.fastPhysicalPreview;
        const cutoff = preview ? seaCoverageCutoff(this,camera,settings) : null;
        const compactTiles = new Set();
        const sparse = preview && this.coverageSparse !== false && !this.coverageUnlimitedReference;
        this.coverageSparseInput = sparse ? {footprints:[],objects:new Map()} : null;
        let seaOccludedInstances = 0;
        for (const mesh of meshes) {
            if (!mesh.geometry.attributes.position) continue;
            const terrain = terrainBounds?.get(mesh);
            if (terrain) {
                this.coverageBounds.set(mesh,terrain.bounds);
                this.coverageSparseInput?.objects.set(mesh,terrain.range);
                continue;
            }
            const physicalRange = [Infinity,0];
            this.coverageSparseInput?.objects.set(mesh,physicalRange);
            // Extended surfaces still need conservative screen bounds, but never sub-pixel refinement.
            const surface = interactive && this.radianceAdapter?.isSurface?.(mesh);
            const position = mesh.geometry.attributes.position;
            const cache = this.geometryBounds ??= new WeakMap();
            let entry = cache.get(mesh.geometry);
            if (!entry || entry.position !== position || entry.version !== position.version) {
                entry = {position, version:position.version, bounds:new Box3().setFromBufferAttribute(position)};
                cache.set(mesh.geometry,entry);
            }
            const bounds = entry.bounds;
            this.coverageBounds.set(mesh, []);
            const instances = mesh.isInstancedMesh ? mesh.count : 1;
            for (let instance = 0; instance < instances; instance++) {
                const world = mesh.matrixWorld.clone();
                if (mesh.isInstancedMesh) { const transform = new Matrix4(); mesh.getMatrixAt(instance, transform); world.multiply(transform); }
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, crossesNear = false;
                let maxRangeM = 0, behind = 0, outLeft = 0, outRight = 0, outBelow = 0, outAbove = 0, outFar = 0;
                // Combine transforms in CPU double precision before GPU-sized coordinates.
                const toCamera = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, world);
                const clip = new Vector4();
                for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
                    const corner = new Vector3(x, y, z).applyMatrix4(toCamera);
                    if (-corner.z < camera.near) crossesNear = true;
                    if (-corner.z <= 0) behind++;
                    maxRangeM = Math.max(maxRangeM, corner.length());
                    if (sparse) {
                        physicalRange[0]=Math.min(physicalRange[0],Math.max(0,-corner.z));
                        physicalRange[1]=Math.max(physicalRange[1],maxRangeM);
                    }
                    this.radianceAdapter?.projectPoint?.(corner, camera);
                    clip.set(corner.x,corner.y,corner.z,1).applyMatrix4(camera.projectionMatrix);
                    // Homogeneous clip planes also work for terrain boxes straddling the camera. Dividing by a
                    // negative w would flip the screen-side test and keep many wholly offscreen tiles.
                    outLeft += clip.x < -clip.w; outRight += clip.x > clip.w;
                    outBelow += clip.y < -clip.w; outAbove += clip.y > clip.w; outFar += clip.z > clip.w;
                    corner.applyMatrix4(camera.projectionMatrix);
                    const column = (corner.x + 1) * settings.detectorWidth / 2;
                    const row = (corner.y + 1) * settings.detectorHeight / 2;
                    minX = Math.min(minX, column); maxX = Math.max(maxX, column);
                    minY = Math.min(minY, row); maxY = Math.max(maxY, row);
                }
                // A mesh wholly outside the image (every corner beyond one edge, behind the camera or past the far
                // plane, after the same apparent-position correction) draws nothing, so it needs neither coverage
                // nor range validation: a far object elsewhere in the scene must not stop the frame. A box that
                // straddles an edge or the camera plane is kept.
                if (behind === 8 || [outLeft, outRight, outBelow, outAbove, outFar].includes(8)) continue;
                if (surface && !mesh.isInstancedMesh && projectedSurfaceOutside(position, toCamera, camera,
                    this.radianceAdapter?.projectPoint, settings.detectorWidth, settings.detectorHeight,
                    entry.witnesses ??= [])) continue;
                if(surface && crossesNear && !mesh.isInstancedMesh) {
                    this.coverageBounds.set(mesh,projectedSurfaceBounds(mesh.geometry,toCamera,camera,
                        this.radianceAdapter?.projectPoint,settings.detectorWidth,settings.detectorHeight));
                    continue;
                }
                if (sparse && !crossesNear && !this.radianceAdapter?.projectPoint && !mesh.isSkinnedMesh &&
                    !mesh.isBatchedMesh && !mesh.isInstancedMesh && !mesh.geometry.morphAttributes?.position?.length) {
                    const W=settings.detectorWidth,H=settings.detectorHeight;
                    const nx=Math.max(Math.abs(2*minX/W-1),Math.abs(2*maxX/W-1));
                    const ny=Math.max(Math.abs(2*minY/H-1),Math.abs(2*maxY/H-1));
                    const g=boxProjectionGuard(bounds,toCamera,camera,physicalRange[0],W,H,nx,ny);
                    if (Number.isFinite(g)) {
                        const b=physicalRange.tight;
                        physicalRange.tight=b ? [Math.min(b[0],minX-g),Math.min(b[1],minY-g),Math.max(b[2],maxX+g),Math.max(b[3],maxY+g)] :
                            [minX-g,minY-g,maxX+g,maxY+g];
                    }
                }
                const previous = this.coverageBounds.get(mesh);
                if (crossesNear) this.coverageBounds.set(mesh, null);
                else if (previous !== null) this.coverageBounds.set(mesh, previous.length ?
                    [Math.min(previous[0],minX-1),Math.min(previous[1],minY-1),Math.max(previous[2],maxX+1),Math.max(previous[3],maxY+1)] :
                    [minX-1,minY-1,maxX+1,maxY+1]);
                if (!this.radianceAdapter?.allowRangeClamping?.(mesh) && maxRangeM > (this.rangeLUT?.maxRangeM ?? settings.atmosphereMaxRangeM) && settings.atmosphereEnabled)
                    throw new RangeError(`Thermal mesh ${mesh.name || mesh.id} exceeds atmospheric range table (${this.rangeLUT?.maxRangeM ?? settings.atmosphereMaxRangeM} m)`);
                if (surface || crossesNear || Math.min(maxX - minX, maxY - minY) > 2) continue;
                if (cutoff && behindSea(mesh,toCamera,camera,this.radianceAdapter,cutoff)) {
                    seaOccludedInstances++;
                    continue;
                }
                const compact = preview && Math.max(maxX-minX,maxY-minY) <= 2;
                if (sparse) this.coverageSparseInput.footprints.push({compact,
                    bounds:[minX-.125,minY-.125,maxX+.125,maxY+.125]});
                const left = Math.max(0, Math.floor((minX - 1) / COVERAGE_TILE) * COVERAGE_TILE);
                const bottom = Math.max(0, Math.floor((minY - 1) / COVERAGE_TILE) * COVERAGE_TILE);
                const right = Math.min(settings.detectorWidth, Math.ceil(maxX + 1));
                const top = Math.min(settings.detectorHeight, Math.ceil(maxY + 1));
                for (let row = bottom; row < top; row += COVERAGE_TILE) for (let column = left; column < right; column += COVERAGE_TILE) {
                    const key = `${column},${row}`;
                    if (compact) compactTiles.add(key);
                    tiles.set(key, [column, row, Math.min(COVERAGE_TILE, settings.detectorWidth - column),
                        Math.min(COVERAGE_TILE, settings.detectorHeight - row)]);
                }
            }
        }
        const limit = !interactive || this.coverageUnlimitedReference ? Infinity :
            sparse ? COVERAGE_TILE_LIMIT*4 : COVERAGE_TILE_LIMIT;
        // Protect 2D-unresolved sources first under the live budget. The shape/registration fallback for
        // every unselected tile remains the original full-frame optical-Nyquist grid.
        const all = compactTiles.size && tiles.size > limit ? [...compactTiles].map(key => tiles.get(key))
            .concat([...tiles].filter(([key]) => !compactTiles.has(key)).map(([,tile]) => tile)) : [...tiles.values()];
        this.coverageReport = {tiles: all.length, refined: Math.min(all.length, limit), limit, seaOccludedInstances,
            compactTiles: compactTiles.size};
        return all.slice(0, limit);
    }

    _radiance(scene, camera, settings, target, sky, sharedFineSky = null) {
        const changed = [], meshes = [], transmissive = new Set(), volumes = new Map();
        const savedBackground = scene.background, savedOverride = scene.overrideMaterial;
        const sun = new Vector3(settings.sunDirectionX, settings.sunDirectionY, settings.sunDirectionZ)
            .normalize().transformDirection(camera.matrixWorldInverse);
        for (const surface of this.resources.surfaces.values()) surface.used = false;
        for (const table of this.resources.terrainTables?.values() ?? []) table.used = false;
        for (const spectrum of this.resources.surfaceSpectra?.values() ?? []) spectrum.used = false;
        try {
            scene.background = null;
            scene.overrideMaterial = null;
            scene.updateMatrixWorld(true);
            // Local up in camera space for the sky-and-ground environment: the host's (ECEF) sky up, else world +Y.
            this.upView = this.radianceAdapter && this.skyView?.up ? new Vector3().fromArray(this.skyView.up) :
                new Vector3(0, 1, 0).transformDirection(camera.matrixWorldInverse);
            const cloudHostStart = performance.now();
            const clouds = this.radianceAdapter?.cloudSheets?.(camera, settings, this.atmosphere);
            const hostPrepareMs = performance.now() - cloudHostStart;
            this.thermalSeaEnabled = settings.skySource === "atmosphere";
            this.thermalSensorAltitudeM = settings.sensorAltitudeM;
            const horizon=this.rayGeometry?.horizonRad ?? -Math.acos(EARTH_RADIUS_M/(EARTH_RADIUS_M+settings.sensorAltitudeM));
            // skyElevationRange encloses the full image diagonal plus a margin. Every coverage patch is inside it.
            // Above the apparent horizon the sea-depth shader discards every fragment; the cleared depth is exact.
            const view=skyViewGeometry(settings,this.skyView?.up ?? null,camera);
            this.seaDepthVisible=settings.sensorAltitudeM<=0 || skyElevationRange(view).minRad<=horizon+1e-6;
            this.cloudDiagnostics = clouds?.diagnostics ?? [];
            const terrainBounds = new Map();
            const terrainProjection = this.fastPhysicalPreview && !this.analysis && !this.synchronous &&
                this.terrainFrustum !== false && !this.coverageUnlimitedReference &&
                (!clouds?.sheets?.length || this.rayGeometry) && this.radianceAdapter?.terrainProjection?.();
            const terrainSea = terrainProjection && seaCoverageCutoff(this,camera,settings);
            if (terrainSea && this.rayGeometry && this.renderer.capabilities.logarithmicDepthBuffer) {
                // Stock Three.js WebGL2 allocates DEPTH_COMPONENT24 for depth renderbuffers without a depth texture.
                const bits=this.renderer.isWebGLRenderer && target.depthBuffer && !target.depthTexture ? 24 : 16;
                terrainSea.interior=terrainSeaInterior(this.seaDepthTable,camera,terrainSea.up,bits);
            }
            scene.traverse(object => {
                if (object.isLine || object.isLine2 || object.isLineSegments2 || object.isWireframe || object.isPoints || object.isSprite || object.isLight ||
                    object.type?.endsWith("Helper") || object.userData?.thermal === false) {
                    changed.push({object, visible: object.visible}); object.visible = false; return;
                }
                if (!object.isMesh) return;
                let visible = true;
                for (let ancestor = object; ancestor; ancestor = ancestor.parent) if (!ancestor.visible) visible = false;
                if (!visible || !object.layers.test(camera.layers)) return;
                if (terrainProjection && !object.children.length && (object.userData.isTerrainTile || object.userData.isTerrainSkirt) &&
                    this.radianceAdapter.isSurface(object) && !this.radianceAdapter.isSea(object)) {
                    const terrain = terrainScreenBounds(object,camera,settings.detectorWidth,settings.detectorHeight,terrainProjection,terrainSea);
                    if (terrain) {
                        if (!terrain.bounds.length) {
                            changed.push({object,visible:object.visible}); object.visible=false; return;
                        }
                        terrainBounds.set(object,terrain);
                    }
                }
                const attributes = this.radianceAdapter?.attributes?.(object, settings) ?? this._attributes(object, scene, settings);
                changed.push({object, visible: object.visible, material: object.material,
                    frustumCulled: object.frustumCulled, onBeforeRender: object.onBeforeRender, onAfterRender: object.onAfterRender});
                // A gas emitter with no emissivity (an extinguished flame) is absent, not a mirror.
                if (attributes === false || attributes.volume && !(attributes.emissivity > 0)) { object.visible = false; return; }
                // The analytic mean sea supplies full-frame radiance and depth.
                // Its boundary cannot depend on host ocean mesh tessellation.
                if ((attributes.sea || this.radianceAdapter?.isSea?.(object)) && this.thermalSeaEnabled) {object.visible = false; return;}
                // Visible-material callbacks may write uniforms or start RGB reflection captures.
                if (this.radianceAdapter) {
                    object.onBeforeRender = () => {};
                    object.onAfterRender = () => {};
                    object.frustumCulled = false; // apparent positions can be outside the physical frustum
                }
                const originals = Array.isArray(object.material) ? object.material : [object.material];
                // Sky and ground, and ground material classes: the surface's altitude (from the host; the sensor's
                // otherwise), in 25 m steps.
                const altitudeM = () => Math.max(0, Math.round((this.radianceAdapter?.surfaceAltitudeM?.(object) ??
                    settings.sensorAltitudeM) / 25) * 25);
                const reflection = attributes.skyGroundReflection ?? this.radianceAdapter?.skyGroundReflection?.(object) ?? 0;
                const surfaceAttributes = attributes.terrainColor && attributes.terrainClasses?.length ?
                    {...attributes, terrainAltitudeM: attributes.terrainAltitudeM ?? altitudeM()} :
                    (settings.environmentSource === "skyGround" || reflection > 0) && !attributes.sea && !attributes.terrainColor &&
                    !this.radianceAdapter?.isSurface?.(object) ?
                        {...attributes, environmentAltitudeM: altitudeM(), skyGroundReflection: reflection} : attributes;
                const replacements = originals.map(original => this._surface(surfaceAttributes, original, settings, sun, object));
                // Three.js splits each material group of a transparent double-sided mesh into its own back and front
                // pass, which would draw a near wall of one group before a far wall of the next. One shared layer
                // material draws the whole shell as one back pass and one front pass.
                const oneLayer = (attributes.transmittance ?? 0) > 0 && replacements.every(material => material === replacements[0]);
                object.material = Array.isArray(object.material) && !oneLayer ? replacements : replacements[0];
                meshes.push(object);
                if ((attributes.transmittance ?? 0) > 0) transmissive.add(object);
                if (attributes.volume) volumes.set(object, attributes);
            });
            this.transmissionReport = transmissive.size ?
                {layers: transmissive.size, composition: this._floatBlend() ? "floatBlend" : "opaqueFallback"} : null;
            // Blended layers are interleaved with the cloud sheets by camera depth (_drawRadiance), far to near. A gas
            // volume (a flame) inside a shell (a lantern canopy) is drawn between the shell's back and front faces.
            // Without float blending they are opaque and keep the normal order.
            this.transmissiveLayers = null;
            if (transmissive.size && this._floatBlend()) {
                const entries = [...transmissive].map(mesh => {
                    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
                    const sphere = mesh.geometry.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
                    return {mesh, sphere, depthM: -sphere.center.clone().applyMatrix4(camera.matrixWorldInverse).z};
                });
                const shells = entries.filter(entry => !volumes.has(entry.mesh)), layers = [...shells];
                for (const entry of entries.filter(entry => volumes.has(entry.mesh))) {
                    const shell = shells.find(candidate => candidate.sphere.containsPoint(entry.sphere.center));
                    if (!shell) { layers.push(entry); continue; }
                    (shell.volumes ??= []).push(entry.mesh);
                    // The volume lights the inside of a scattering shell (the flame glow): its in-band intensity
                    // I_b = e B_b(T) A from the side, at the intensity-weighted center of the shell's volumes.
                    const bands = this._volumeIntensity(entry.mesh, volumes.get(entry.mesh), settings), total = bands.reduce((a, b) => a + b, 0);
                    if (total > 0) {
                        const glow = shell.glow ??= {world: new Vector3(), bands: new Float64Array(12), total: 0};
                        glow.world.multiplyScalar(glow.total).addScaledVector(entry.sphere.center, total).divideScalar(glow.total + total);
                        bands.forEach((value, band) => { glow.bands[band] += value; });
                        glow.total += total;
                    }
                }
                this.transmissiveLayers = layers.sort((a, b) => b.depthM - a.depthM);
            }
            if (clouds?.sheets.length || this.cloudPass) {
                this.cloudPass ??= new ThermalCloudPass(this);
                const raycaster = new Raycaster(), origin = new Vector3().setFromMatrixPosition(camera.matrixWorld);
                raycaster.layers.mask = camera.layers.mask;
                // Cloud samples are rejected behind the first OPAQUE surface; a thin layer transmits them.
                const occluders = meshes.filter(mesh => !transmissive.has(mesh));
                const firstHitM = occluders.length && !this.rayGeometry ? point => {
                    const direction = new Vector3(...point).transformDirection(camera.matrixWorld);
                    raycaster.set(origin, direction); raycaster.far = Math.hypot(...point);
                    return raycaster.intersectObjects(occluders, false)[0]?.distance ?? Infinity;
                } : undefined;
                this.cloudPass.prepare(clouds?.sheets ?? [], camera, settings, clouds?.diagnostics ?? [], firstHitM,
                    firstHitM ? this._occluderRevision(occluders, camera) : null);
                this.cloudPass.report.hostPrepareMs = hostPrepareMs;
            }
            // Borrow the participating roots for drawing only. Their parent links and world transforms stay in
            // the host scene, and coverage patches do not walk the host's thousands of hidden sprites and helpers.
            const drawScene = this.radianceScene ??= new Scene();
            drawScene.matrixWorldAutoUpdate = false;
            const rootsFor = selected => {
                const included = new Set(selected);
                return selected.filter(mesh => {
                    for (let parent = mesh.parent; parent; parent = parent.parent) if (included.has(parent)) return false;
                    return true;
                });
            };
            const coverageTiles = this._coverageTiles(meshes, camera, settings, terrainBounds);
            const batched = !this.analysis && !this.synchronous && this.coverageBatching !== false &&
                this.renderer.capabilities?.maxTextureSize >= COVERAGE_TILE * COVERAGE_SAMPLES * 2;
            const sparse=this.coverageSparseInput;
            const patches = sparse ? sparseCoverage(this,camera,settings,coverageTiles,sparse.footprints,sparse.objects) :
                batched ? groupCoverageTiles(coverageTiles) : coverageTiles;
            if (this.coverageReport) this.coverageReport.patches = patches.length;
            const overlaps = (mesh,column,row,width,height) => {
                const bounds = this.coverageBounds.get(mesh);
                return !bounds || bounds.length && bounds[0] <= column+width && bounds[2] >= column &&
                    bounds[1] <= row+height && bounds[3] >= row;
            };
            drawScene.children = rootsFor(meshes.filter(mesh => overlaps(mesh,0,0,settings.detectorWidth,settings.detectorHeight)));
            const eligible = this.fastPhysicalPreview === true && !this.analysis && !this.synchronous &&
                this.compactPhysicalRadiance !== false && sharedFineSky &&
                !this.transmissiveLayers?.length && !this.cloudPass?.sheets?.some(sheet=>sheet.table);
            this.compactRadianceFrame=null;
            if (eligible) {
                const limits=meshes.map(mesh=>mesh.isSkinnedMesh || mesh.isBatchedMesh || mesh.geometry.morphAttributes?.position?.length ?
                    null : this.coverageBounds.get(mesh));
                const W=settings.detectorWidth,H=settings.detectorHeight;
                const native=contrastSourceRegion(limits,coverageTiles,[],W,H);
                if (native[2]*native[3] < W*H*.35) {
                    const fine=native.map(v=>v*settings.supersample);
                    const onlyPatches=regionInsideTiles(limits,coverageTiles,W,H);
                    this.compactRadianceFrame={native,fine,background:sharedFineSky,onlyPatches};
                    this.compactBaseScissor={target,rect:fine};
                    try {
                        if (onlyPatches) this._pass("copy",shaders.copyFragment,{tInput:sharedFineSky.texture},target);
                        else this._drawRadiance(drawScene,camera,target,sky,sharedFineSky);
                    } finally {
                        this.compactBaseScissor=null;target.scissorTest=false;this.renderer.setScissorTest(false);
                    }
                }
            }
            if (!this.compactRadianceFrame) this._drawRadiance(drawScene, camera, target, sky, sharedFineSky);
            if (this.coverageReport) this.coverageReport.compactScene=this.compactRadianceFrame ?
                {region:this.compactRadianceFrame.native,ordinaryGeometrySkipped:this.compactRadianceFrame.onlyPatches} : null;
            const cropCamera = camera.clone(false);
            cropCamera.matrixAutoUpdate = false; cropCamera.matrixWorldAutoUpdate = false;
            for (const [column, row, width, height, samples = COVERAGE_SAMPLES] of patches) {
                // Keep every possible occluder; only discard boxes wholly outside this patch. Unknown bounds,
                // extended backgrounds, and boxes crossing the camera are retained. No samples are removed.
                drawScene.children = rootsFor(meshes.filter(mesh => overlaps(mesh,column,row,width,height)));
                const scaleX = settings.detectorWidth / width, scaleY = settings.detectorHeight / height;
                const centerX = (column + width / 2) * 2 / settings.detectorWidth - 1;
                const centerY = (row + height / 2) * 2 / settings.detectorHeight - 1;
                const crop = new Matrix4().set(scaleX, 0, 0, -centerX * scaleX,
                    0, scaleY, 0, -centerY * scaleY, 0, 0, 1, 0, 0, 0, 0, 1);
                cropCamera.projectionMatrix.multiplyMatrices(crop, camera.projectionMatrix);
                cropCamera.projectionMatrixInverse.copy(cropCamera.projectionMatrix).invert();
                // At most four shapes for regular tiles. Keep their targets so differing shapes do not continually
                // dispose/reallocate framebuffer attachments. Partial tiles at detector edges reuse the same slots.
                const shape = sparse ? `coverageSparse${width*samples}x${height*samples}` : batched ? `coverage${Math.ceil(width / COVERAGE_TILE)}x${Math.ceil(height / COVERAGE_TILE)}` : "coverage";
                const patch = this._target(shape, width * samples, height * samples, true);
                this._drawRadiance(drawScene, cropCamera, patch, sky);
                const factor = samples / settings.supersample;
                const origin = [column * settings.supersample, row * settings.supersample];
                const viewport = [...origin, width * settings.supersample, height * settings.supersample];
                if (!this.analysis && !this.synchronous && this.coverageParallelReduce !== false && factor >= 16 && factor % 8 === 0) {
                    // Same 128² samples per detector pixel. Large serial reductions of 256–4096 samples in one
                    // fragment underutilize the GPU. Average disjoint, equal-area 8×8 blocks in parallel first.
                    const slot = sparse ? shape : `${Math.ceil(width / COVERAGE_TILE)}x${Math.ceil(height / COVERAGE_TILE)}`;
                    const reduced = this._target(`coverageReduced${slot}`, patch.width / 8, patch.height / 8);
                    const bin = (input, side, out, offset, region) => this._pass(`coverageBin${side}`,
                        shaders.coverageBoxFragments[side], {tInput:input.texture, outputOrigin:offset}, out, region);
                    bin(patch, 8, reduced, [0,0], null);
                    bin(reduced, factor / 8, target, origin, viewport);
                } else {
                    this._pass("average", shaders.averageFragment, {tInput: patch.texture, factor, fillFactor: 1,
                        outputOrigin: origin}, target, viewport);
                }
            }
            const bounds = meshes.map(mesh => mesh.isSkinnedMesh || mesh.geometry.morphAttributes?.position?.length ?
                null : this.coverageBounds.get(mesh));
            const cloudBounds = (this.cloudPass?.sheets ?? []).map(sheet => cloudScreenBounds(sheet,camera,
                settings.detectorWidth,settings.detectorHeight)).filter(Boolean);
            this.contrastRegion = contrastSourceRegion(bounds,coverageTiles,cloudBounds,settings.detectorWidth,settings.detectorHeight);
        } finally {
            if (this.radianceScene) this.radianceScene.children = [];
            this.transmissiveLayers = null;
            for (const entry of changed) {
                entry.object.visible = entry.visible;
                if (entry.material !== undefined) entry.object.material = entry.material;
                if (entry.frustumCulled !== undefined) {
                    entry.object.frustumCulled = entry.frustumCulled;
                    entry.object.onBeforeRender = entry.onBeforeRender;
                    entry.object.onAfterRender = entry.onAfterRender;
                }
            }
            for (const [key, surface] of this.resources.surfaces) if (!surface.used) {
                surface.material.dispose(); this._removeTexture(surface.texture); this.resources.surfaces.delete(key);
            }
            for (const [key, table] of this.resources.terrainTables ?? []) if (!table.used) {
                this._removeTexture(table.texture); this.resources.terrainTables.delete(key);
            }
            // Bound CPU cache lifetime to spectra used by the current scene.
            // dispose() releases these arrays with the owning resources object.
            for (const [key, spectrum] of this.resources.surfaceSpectra ?? [])
                if (!spectrum.used) this.resources.surfaceSpectra.delete(key);
            if (!this.resources.surfaces.size) this.resources.surfaceIllumination = null;
            scene.background = savedBackground;
            scene.overrideMaterial = savedOverride;
            target.viewport.set(0, 0, target.width, target.height);
        }
    }

    // Calculated reuse error: zero detector/display texels change. Only a completed,
    // settled interactive sample is eligible; queued redundant gain readbacks do not
    // need another settle once this frame's statistics have already been applied.
    _reuseState(frame) {
        if (this.analysis || this.synchronous || !this.hasFrame || !this.lastFrame ||
            !this.resources?.targets.has("display") || this.pendingOptics || this.opticsScheduler?.pending ||
            this.rangeCache?.pending || this.skyCache?.pending || this.seaSkyCache?.pending || this.gainSettle != null) return null;
        // Automatic gain must have settled on this frame's statistics of the scene now shown (see _gainParameters).
        if (["automatic", "plateau"].includes(this.settings?.gainMode) &&
            (this.gainReport?.settled !== true || this.gainReport.statisticsFrame !== frame)) return null;
        return [this.opticsScheduler?.domain, this.rangeCache?.domain, this.skyCache?.cached,this.seaSkyCache?.domain,this.seaSkyCacheEnabled,
            this.activeKernels, this.skyTable, this.gainParameters, this.fastPhysicalPreview === true, this.spatialPhysicalOptics === true];
    }

    /** scene geometry and camera positions are meters. settings use thermalSchema.js.
     * skyUp is optional local up in camera coordinates (array or Vector3).
     * target is an output render target, null for the canvas; frame is an integer index.
     * reuseKey is an opaque string covering all image inputs; null disables reuse.
     * holdFrame: true during playback; a draw inside a frame that already rendered shows that frame's image.
     * viewportVideo: draw each output frame using the view's playback quality, without GPU pacing or holding.
     * pace: true only when the host draws again on its next animation frame (GPU pacing, see below). A caller that
     * reads the image after this call (export, screenshot, comparison) leaves it false and always gets its frame.
     * framesInFlight: paced frames allowed on the GPU at once (1 unless no synchronous readback remains, see _gpuGain).
     * Analysis and synchronous renders always evaluate the complete pipeline.
     * All internal targets are Float32; final output is normalized 8-bit display drive.
     */
    render({scene, camera, settings: input = {}, sounding = null, skyUp = null, target = null, frame = 0,
        radianceAdapter = null, presentation = null, psfRangeM = undefined, reuseKey = null, holdFrame = false, pace = false,
        framesInFlight = 1, viewportVideo = false, prioritizeOptics = false}) {
        const renderStart = performance.now();
        if (this.disposed) throw new Error("ThermalPipeline has been disposed");
        if (!scene || !camera) throw new TypeError("ThermalPipeline requires a scene and camera");
        if (!Number.isInteger(frame) || frame < 0 || frame > 4294967295) throw new RangeError("Thermal frame must be an unsigned 32-bit integer");
        this._initialize();
        // A sensor delivers one image per frame. During playback a host can draw several times inside one frame;
        // re-rendering would restart that frame's temporal filter and gain, so those draws show the frame's image.
        // GPU pacing: a live host asks for frames faster than the GPU completes them (about 200 ms of GPU time per
        // frame, measured live), so submitted frames queued up and each synchronous WebGL call waited behind the
        // queue. A paced render therefore starts only after the previous one has completed on the GPU. Until then a
        // draw shows the last image, and the host is asked for a render when the fence signals.
        const live = !viewportVideo && !this.analysis && !this.synchronous;
        if (live && pace === true) this.framesInFlight = framesInFlight;
        const paced = live && pace === true && this.hasFrame && this._gpuBusy();
        const playbackPreview = this.fastPhysicalPreview === true && !this.analysis && !this.synchronous &&
            (viewportVideo || (pace === true && holdFrame === true));
        const hold = paced || live && holdFrame === true && (!this.playbackPreview || playbackPreview) && this.hasFrame &&
            this.lastFrame?.frame === frame;
        const reuseState = this._reuseState(frame), completed = this.completedReuse;
        const reuse = hold || live && !this.playbackPreview && typeof reuseKey === "string" && completed?.key === reuseKey &&
            completed.frame === this.lastFrame && this.lastFrame.frame === frame &&
            reuseState && completed.state && reuseState.every((value, i) => value === completed.state[i]);
        const settings = reuse ? this.settings : normalizeSettings(psfRangeM === undefined ? input : {...input, psfRangeM});
        if (!reuse) {
            this.playbackPreview = playbackPreview;
            this.completedReuse = null;
            if (this.lastFrame) this.lastFrame.reused = false;
            this.renderSerial++;
            // The host's scene identity for this interactive render; gain samples carry it so that statistics recorded
            // before a paused edit never count as this scene's own. Analysis and synchronous renders ignore it.
            this.renderSceneKey = typeof reuseKey === "string" && !this.analysis && !this.synchronous ? reuseKey : null;
        }
        this.cpuStages = {};
        this.gpuTimer?.poll();
        const renderer = this.renderer;
        const saved = {target: renderer.getRenderTarget(), cubeFace: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
            viewport: renderer.getViewport(new Vector4()), scissor: renderer.getScissor(new Vector4()),
            scissorTest: renderer.getScissorTest(), autoClear: renderer.autoClear,
            shadow: renderer.shadowMap.enabled, xr: renderer.xr.enabled,
            clear: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(),
            outputViewport: target?.viewport.clone(), outputScissorTest: target?.scissorTest,
            radianceAdapter: this.radianceAdapter};
        try {
            // Surface programs belong to their host adapter for the pipeline lifetime.
            this.radianceAdapter = radianceAdapter;
            renderer.autoClear = false; renderer.shadowMap.enabled = false; renderer.xr.enabled = false;
            if (reuse) {
                this._present(this.settings, presentation, target);
                this.lastFrame.reused = true; this.lastFrame.paced = paced;
                if (paced) this._awaitGpu();
                return;
            }
            // Read completed gain statistics before this frame's passes are queued. The read is a synchronous
            // round trip to the GPU process; issued after the passes it waited for them (up to 182 ms live).
            // A sample read before a render that failed stays until a newer one arrives.
            this.earlyGainSample = this.gainReadback?.poll() ?? this.earlyGainSample ?? null;
            const width = settings.detectorWidth, height = settings.detectorHeight, factor = settings.supersample;
            const fineWidth = width * factor, fineHeight = height * factor;
            const thermalCamera = this._camera(camera, settings);
            const skyView = skyViewGeometry(settings, skyUp, thermalCamera);
            this.rayGeometry = this.radianceAdapter?.rayGeometry?.(settings, skyView) ?? null;
            const axisElevationDeg = skyElevationRange(skyView).centerRad * 180 / Math.PI;
            this.skyView = skyView;
            // Generic hosts use image-right as zero bearing; Sitrec supplies true
            // geodetic north/east in camera coordinates through its lazy adapter.
            const up = new Vector3(...skyView.up);
            const base = new Vector3(1, 0, 0).addScaledVector(up, -up.x).normalize();
            if (base.lengthSq() === 0) base.set(0, 0, 1);
            this.seaWind = this.radianceAdapter?.seaWind?.(settings) ?? base.applyAxisAngle(up, settings.seaWindDirectionRad).toArray();
            const pathSettings = {...settings, pathElevationDeg: axisElevationDeg};
            this._stage("atmosphere", () => this._prepareAtmosphere(pathSettings, sounding));
            // The optical spectrum uses the same profile and ray as scene transfer.
            this._stage("prepareOptics", () => this._prepareOptics(pathSettings, fineWidth, fineHeight, prioritizeOptics));
            this.hasFrame = false;
            const radiance = this._target("radiance", fineWidth, fineHeight, true);
            const optics = this._target("optics", fineWidth, fineHeight);
            const sampled = this._target("sampled", width, height);
            const counts = this._target("counts", width, height);
            const drive = this._target("drive", width, height);
            const display = this._target("display", width, height);
            this._stage("skyTable", () => {this._prepareSkyBackground(settings, skyView);this._prepareUniformSky(settings);});
            const sky = this.background.scaledPhotonRadiance;
            const skyBackground = this._target("skyBackground", fineWidth, fineHeight);
            const shareSky = this.fastPhysicalPreview === true && !this.analysis && !this.synchronous && this.shareFineSky !== false;
            if (shareSky) this._stage("sky", () => this._drawSky(thermalCamera, skyBackground, sky));
            this._stage("radiance", () => this._radiance(scene, thermalCamera, settings, radiance, sky, shareSky ? skyBackground : null));
            // Checked once per allocation, as _pass does. The call waits for all queued GPU work, so checking on every
            // frame stalled each interactive frame by the GPU's whole frame time (measured 43 ms per call).
            const radianceSize = `${radiance.width},${radiance.height}`;
            if (this.resources.checkedSizes?.get(radiance) !== radianceSize) {
                const gl = renderer.getContext();
                if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
                    throw new Error("Thermal float framebuffer is incomplete; this GPU cannot allocate the requested radiance grid.");
                this.resources.checkedSizes?.set(radiance, radianceSize);
            }
            if (!shareSky) this._stage("sky", () => this._drawSky(thermalCamera, skyBackground, sky));
            const fused = this._stage("optics", () => this._optics(radiance, optics, skyBackground, {target:sampled,settings}));
            if (!fused) this._stage("sample", () => this._pass("average", shaders.averageFragment, {tInput: optics.texture, factor,
                fillFactor: settings.fillFactor, outputOrigin: [0, 0]}, sampled));
            const integrationTimeS = integrationTime(settings);
            this._prepareFixedPattern(settings);
            this._stage("detector", () => this._pass("detector", shaders.detectorFragment, {tInput: sampled.texture,
                exposureFactor: electronsPerRadiance(settings), darkCharge: settings.darkElectronsPerS * integrationTimeS,
                tFixedPattern: this.fixedPatternTexture, imageSize: [width, height],
                shadingAmplitude: settings.shadingK * shadingResponsivity(settings), shadingWidth: settings.shadingWidth,
                wellElectrons: settings.wellElectrons, adcOffsetCounts: settings.adcOffsetCounts, readSigma: settings.readNoiseElectrons,
                noiseEnabled: settings.noiseEnabled, shotEnabled: settings.shotNoiseEnabled,
                frame, noiseSeed: settings.noiseSeed, imageWidth: width}, counts));
            const historyKey = temporalHistoryKey(settings);
            const previous = this.temporalState;
            // A re-render of the same frame and the same host scene (for example the render that settles the gain)
            // repeats that frame's temporal step from the history it started from, so it shows the same image. An
            // edited scene, a backward seek or a host without a scene identity still resets, so paused edits
            // respond without ghosting.
            const repeat = !!previous && previous.key === historyKey && frame === previous.frame &&
                this.renderSceneKey != null && previous.sceneKey === this.renderSceneKey;
            const temporalBase = repeat ? previous.base :
                previous && previous.key === historyKey && frame > previous.frame ? {frame: previous.frame, target: previous.target} : null;
            const temporalReset = !temporalBase;
            const memory = temporalBase ? settings.temporalFilterAlpha ** (frame - temporalBase.frame) : 0;
            const fastDisplay = this.fastPhysicalPreview === true && !this.analysis && !this.synchronous &&
                this.compactDetectorDisplay !== false;
            const directCounts = fastDisplay && settings.temporalFilterAlpha === 0;
            const filtered = directCounts ? counts : repeat && previous.target !== counts ? previous.target :
                this._target(previous?.target === this.resources.targets.get("temporalA") ? "temporalB" : "temporalA", width, height);
            if (!directCounts) this._stage("temporal", () => this._pass("temporal", shaders.temporalFragment, {tInput: counts.texture,
                tPrevious: memory ? temporalBase.target.texture : counts.texture, memory}, filtered));
            const gainKey = JSON.stringify([historyKey, settings.agcDynamics, settings.agcTimeConstantS, width, height, settings.gainMode, settings.sensorPreset,
                settings.gainRegion, settings.gainRegion === "displayed" ? [settings.digitalZoom, detectorPresentation(settings, presentation)] : null,
                settings.lowPercentile, settings.highPercentile, settings.minimumWindowCounts]);
            const reset = gainKey !== this.gainKey || this.lastFrame === null || frame <= this.lastFrame.frame;
            const deltaTimeS = reset ? 0 : (frame - this.lastFrame.frame) / settings.frameRateHz;
            const parameters = this._stage("gainStatistics", () => this._gainParameters(filtered, settings,
                {gainKey, reset, deltaTimeS, width, height, presentation, frame}));
            this._removeTexture(this.plateauTexture);
            this.plateauTexture = parameters.lut ? this._ownTexture(scalarTexture(parameters.lut.values, 256, 64)) : null;
            const gpuDrive = parameters.gpu && {tInput: filtered.texture,
                tPlateau: parameters.gpu.table?.texture ?? this.emptyTexture, tGainState: parameters.gpu.state.texture,
                usePlateau: settings.gainMode === "plateau"};
            this.deferredDisplayDrive = fastDisplay && gpuDrive && settings.localAmount === 0 ? gpuDrive : null;
            if (!this.deferredDisplayDrive) this._stage("processing", () => gpuDrive ?
                this._pass("processingGainState", shaders.processingGainStateFragment, gpuDrive, drive) :
                this._pass("processing", shaders.processingFragment, {tInput: filtered.texture,
                    countWindow: [parameters.window.low, parameters.window.high], tPlateau: this.plateauTexture ?? this.emptyTexture,
                    usePlateau: !!parameters.lut && !parameters.lut.constant}, drive));
            let mean = drive;
            if (settings.localAmount !== 0 && settings.localRadiusPx > 0) {
                mean = this._target("localVertical", width, height);
                this._stage("localContrast", () => this._filterNative(drive, mean, settings.localRadiusPx));
            }
            const curveKey = `${settings.sensorPreset}:${settings.displayCurve}`;
            if (this.displayCurveKey !== curveKey) {
                this._removeTexture(this.displayCurveTexture);
                const lut = displayCurveLUT(settings);
                this.displayCurveTexture = lut ? this._ownTexture(scalarTexture(lut)) : null;
                this.displayCurveKey = curveKey;
            }
            const displayUniforms = {tInput: drive.texture, tMean: mean.texture,
                localAmount: settings.localAmount, responseGamma: settings.responseGamma,
                tDisplayCurve: this.displayCurveTexture ?? this.emptyTexture, useDisplayCurve: settings.displayCurve === "measured",
                polarityAffine: [settings.polarityAffineGain, settings.polarityAffineOffset],
                blackHot: settings.polarity === "blackHot"};
            this._stage("display", () => this.deferredDisplayDrive ?
                this._pass("processAndDisplay", shaders.processAndDisplayFragment, {...displayUniforms, ...gpuDrive}, display) :
                this._pass("display", shaders.displayFragment, displayUniforms, display));
            if (settings.videoBlurPx > 0)
                this._stage("videoBlur", () => this._filterNative(display, display, settings.videoBlurPx, true));
            this._present(settings, presentation, target);
            this.temporalState = {frame, key: historyKey, target: filtered, base: temporalBase, sceneKey: this.renderSceneKey};
            this.window = parameters.window; this.gainKey = gainKey; this.lastFrame = {frame, integrationTimeS,
                opticsCache: this.opticsReport, rangeCache: this.rangeReport, coverage: this.coverageReport ?? null, transmission: this.transmissionReport ?? null,
                psfSpectrum: this.psfSpectrum, detectorWindow: settings.detectorWindow,
                temporal: {alpha: settings.temporalFilterAlpha, memory, reset: temporalReset},
                opticalSampling: settings.opticalSampling, atmosphere: this.atmosphereProfile,
                clouds: this.cloudPass?.report ?? {sheets: 0, diagnostics: this.cloudDiagnostics},
                background: this.frameBackground, backgroundTemperatureK: this.background.brightnessTemperatureK,
                // GPU gain keeps its window on the GPU (readGainState reads it for tests and diagnostics).
                gain: {region: settings.gainRegion, statisticsCount: parameters.statisticsCount,
                    window: parameters.window ? {...parameters.window} : null,
                    ...this.gainReport},
                blur: {turbulence: "long-exposure Kolmogorov", turbulenceR0M: settings.turbulenceR0M,
                    referenceWavelengthM: 4e-6, systemBlurHorizontalRmsUrad: settings.systemBlurHorizontalRmsUrad,
                    systemBlurVerticalRmsUrad: settings.systemBlurVerticalRmsUrad,
                    jitterRmsUrad: settings.jitterRmsUrad, diffusionSigmaPx: settings.diffusionSigmaPx},
                scatter: {...this.scatterSplit, farFFTWidth: this.scatterSplit.farMass ? this.farWidth : 0,
                    farFFTHeight: this.scatterSplit.farMass ? this.farHeight : 0,
                    // fftWidth/fftHeight above are the single-image reference sizes; this is the layout that ran.
                    nearConvolution: this.deferredPhaseOptics ? {method:this.frameSpatialOptics?"multiscale spatial detector":"detector phase FFT", tiles:[2,2],
                        fftWidth:this.frameNearPlan.fftWidth,fftHeight:this.frameNearPlan.fftHeight} :
                        this.nearPlan ? {method: this.nearPlan.packed ? "packed overlap-add" : "single FFT",
                        tiles: [this.nearPlan.tilesX, this.nearPlan.tilesY],
                        fftWidth: this.nearPlan.fftWidth, fftHeight: this.nearPlan.fftHeight} : null}};
            this.settings = settings; this.hasFrame = true;
            this.lastFrame.reused = false; this.lastFrame.paced = false;
            // The movie encoder consumes each canvas immediately. An unpaced
            // export never polls playback fences and would accumulate one per frame.
            if (!viewportVideo) this._fenceFrame();
            this.completedReuse = {key: typeof reuseKey === "string" ? reuseKey : null,
                frame: this.lastFrame, state: this._reuseState(frame)};
        } finally {
            this.radianceAdapter = saved.radianceAdapter;
            renderer.autoClear = saved.autoClear; renderer.shadowMap.enabled = saved.shadow; renderer.xr.enabled = saved.xr;
            renderer.setClearColor(saved.clear, saved.alpha);
            if (target) { target.viewport.copy(saved.outputViewport); target.scissorTest = saved.outputScissorTest; }
            renderer.setViewport(saved.viewport); renderer.setScissor(saved.scissor); renderer.setScissorTest(saved.scissorTest);
            renderer.setRenderTarget(saved.target, saved.cubeFace, saved.mip);
            if (this.hasFrame) this.lastFrame.timing = {status: "measured", tier: this.analysis ? "analysis" : "interactive",
                cpuMs: performance.now() - renderStart, stages: {...this.cpuStages},
                // Estimated frame budget. CPU submission is not completed GPU time.
                targetMs: 1000 / 30, gpuAvailable: !!this.gpuTimer?.extension,
                stagesAreInclusive: true,
                gpuSamples: this.gpuTimer?.samples.slice() ?? [], disjointSamples: this.gpuTimer?.disjointSamples ?? 0,
                targetBytes: [...this.resources.targets.values()].reduce((total, t) => total + t.width * t.height *
                    ((t.texture.format === RGBAFormat ? 16 : t.texture.format === RGFormat ? 8 : 4) + (t.depthBuffer ? 4 : 0)), 0)};
        }
    }

    // Both filters operate at detector resolution. Keep separate kernels when both are active.
    // The horizontal pass reads the whole input before the vertical pass can overwrite it.
    _filterNative(input, output, sigma, roundCodes = false) {
        const {width, height} = input;
        const radius = Math.ceil(4 * sigma);
        const slot = roundCodes ? "videoKernel" : "localKernel";
        if (this[slot]?.sigma !== sigma) {
            this._removeTexture(this[slot]?.texture);
            const kernel = gaussianKernel(sigma, radius, true);
            this[slot] = {sigma, texture: this._ownTexture(scalarTexture(kernel.data))};
        }
        const horizontal = this._target("localHorizontal", width, height);
        const uniforms = {imageSize: [width, height], tWeights: this[slot].texture, radius};
        this._pass("localMean", shaders.localMeanFragment,
            {...uniforms, tInput: input.texture, axis: 0, roundCodes: false}, horizontal);
        this._pass("localMean", shaders.localMeanFragment,
            {...uniforms, tInput: horizontal.texture, axis: 1, roundCodes}, output);
    }

    _present(settings, presentation, target) {
        const diagnostic = settings.diagnosticView;
        const source = this.resources.targets.get(diagnostic === "radiance" ? "sampled" : diagnostic === "detectorCounts" ? "counts" : "display");
        const outputWindow = diagnostic === "radiance" ? [settings.radiometricLow, settings.radiometricHigh] :
            diagnostic === "detectorCounts" ? [0, 16383] : [0, 255];
        const mapping = detectorPresentation(settings, presentation), renderer = this.renderer;
        const outputSize = target ? new Vector2(target.width, target.height) :
            (renderer.getDrawingBufferSize?.(new Vector2()) ?? renderer.getSize(new Vector2()));
        this._stage("output", () => this._pass("enlarge", shaders.enlargeFragment, {tInput: source.texture,
            imageSize: [source.width, source.height], zoom: settings.digitalZoom, fieldScale: mapping.scale, fieldOffset: mapping.offset,
            outputSize: [outputSize.x, outputSize.y], windowScale: detectorWindowScale(settings), linearSampling: settings.sampling !== "nearest",
            sampleCentered: settings.sampling === "sampleCentered", outputWindow}, target));
    }

    // One additive point per sample into a cleared float histogram target (shaders.gainScatterVertex).
    _scatter(uniforms, target, count) {
        let pass = this.resources.materials.get("gainScatter");
        if (!pass) {
            pass = new ShaderMaterial({glslVersion: GLSL3, vertexShader: shaders.gainScatterVertex,
                fragmentShader: shaders.gainScatterFragment,
                uniforms: Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, {value}])),
                depthTest: false, depthWrite: false, toneMapped: false,
                blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor});
            this.resources.materials.set("gainScatter", pass);
        }
        for (const [key, value] of Object.entries(uniforms)) pass.uniforms[key].value = value;
        if (this.gainPoints?.geometry.attributes.position.count !== count) {
            this.gainPoints?.geometry.dispose();
            // The vertex shader indexes samples by gl_VertexID; the attribute only sets the draw count.
            const geometry = new BufferGeometry();
            geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(count), 1));
            // The renderer's depth sort asks for a bounding sphere even with culling off; a one-component
            // attribute has no positions to bound, so computing one gives NaN and a console error.
            geometry.boundingSphere = new Sphere(new Vector3(), 1);
            this.gainPoints = new Points(geometry, pass);
            this.gainPoints.frustumCulled = false;
        }
        this.gainPoints.material = pass;
        target.viewport.set(0, 0, target.width, target.height);
        target.scissorTest = false;
        this.renderer.setRenderTarget(target);
        if (this.resources.checkedSizes.get(target) !== `${target.width},${target.height}`) {
            const gl = this.renderer.getContext();
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
                throw new Error(`Thermal float framebuffer allocation failed at ${target.width} × ${target.height}`);
            this.resources.checkedSizes.set(target, `${target.width},${target.height}`);
        }
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.clear(true, false, false);
        this.renderer.render(this.gainPoints, this.quadCamera);
    }

    // Live gain statistics on the GPU (needs EXT_float_blend): processingParameters' automatic window and plateau table
    // from this frame's own counts, as analysis renders compute them, with no readback (a readback waits for queued GPU
    // work; measured live, ~15 ms per read with two frames in flight). Percentile values are exact (the same order keys
    // and radix passes as percentileCounts); the AGC step and plateau sums are float32 instead of float64.
    _gpuGain(filtered, settings, {reset, deltaTimeS, width, height, presentation, frame}) {
        const bounds = gainStatisticsBounds(width, height, settings, presentation) ??
            {left: 0, right: width - 1, bottom: 0, top: height - 1};
        const regionWidth = bounds.right - bounds.left + 1, regionHeight = bounds.top - bounds.bottom + 1;
        const samples = regionWidth * regionHeight;
        // Scatter into GAIN_HISTOGRAM_COPIES stacked copies, then add the copies into the named histogram target.
        const scatter = (name, width, height, mode, select = this.emptyTexture) => {
            // More independent integer accumulators avoid contention on nearly uniform thermal skies. Their
            // sum is unchanged; cap the stack for devices with smaller texture limits.
            const copies = Math.max(1,Math.min(this.gainHistogramCopies ?? GAIN_HISTOGRAM_COPIES,
                Math.floor((this.renderer.capabilities?.maxTextureSize ?? 16384)/height)));
            const target = this._target(name, width, height), stacked = this._target(`${name}Copies`, width, height * copies);
            this._scatter({tCounts: filtered.texture, region: [bounds.left, bounds.bottom, regionWidth, regionHeight], mode,
                tSelect: select, histogramSize: [width, height], copies}, stacked, samples);
            this._pass("gainCopies", shaders.gainCopiesFragment, {tCopies: stacked.texture, copies, height}, target);
            return target;
        };
        const plateau = settings.gainMode === "plateau";
        const integerCounts = this.fastPhysicalPreview === true && !this.analysis && !this.synchronous &&
            this.integerGainHistogram !== false && settings.temporalFilterAlpha === 0;
        const ranks = [Math.floor(settings.lowPercentile*(samples-1)), Math.floor(settings.highPercentile*(samples-1))];
        let select, histogram, histogramRows, levels, rows, stats, table;
        if (plateau || integerCounts) {
            const cap = plateau ? settings.plateauFactor*samples/16384 : 0;
            levels = scatter("plateauLevels", 256, 64, 2);
            rows = this._target("plateauRows", 64, 1, false, RGFormat);
            this._pass("gainRows", shaders.gainRowsFragment, {tHistogram: levels.texture, width:256, cap}, rows);
        }
        if (integerCounts) {
            // The ADC emits exact unsigned 14-bit codes. With no temporal averaging, each
            // code bin is already an order statistic. gainRows.g retains its uncapped count.
            histogram=levels;
            histogramRows=rows;
        } else {
            const keyHigh = scatter("gainKeyHigh", 256, 256, 0);
            const keyHighRows = this._target("gainKeyHighRows", 256, 1, false, RGFormat);
            this._pass("gainRows", shaders.gainRowsFragment, {tHistogram: keyHigh.texture, width: 256, cap: 0}, keyHighRows);
            select = this._target("gainSelect", 1, 1, false, RGBAFormat);
            this._pass("gainSelect", shaders.gainSelectFragment, {tHistogram: keyHigh.texture, tRows: keyHighRows.texture,
                ranks}, select);
            histogram = scatter("gainKeyLow", 256, 512, 1, select.texture);
            histogramRows = this._target("gainKeyLowRows", 512, 1, false, RGFormat);
            this._pass("gainRows", shaders.gainRowsFragment, {tHistogram: histogram.texture, width: 256, cap: 0}, histogramRows);
        }
        if (plateau) {
            const cap = settings.plateauFactor*samples/16384;
            stats = this._target("plateauStats", 1, 1, false, RGBAFormat);
            this._pass("plateauStats", shaders.plateauStatsFragment, {tHistogram: levels.texture, tRows: rows.texture, cap}, stats);
            table = this._target("plateauTable", 256, 64);
            this._pass("plateauTable", shaders.plateauTableFragment, {tHistogram: levels.texture, tRows: rows.texture,
                tStats: stats.texture, cap}, table);
        }
        // As automaticWindow: no previous window after a reset; a zero time step keeps the previous window.
        const previous = reset ? null : this.gainState;
        const alpha = previous ? (deltaTimeS === 0 ? 0 : settings.agcTimeConstantS === 0 ? 1 :
            -Math.expm1(-deltaTimeS / settings.agcTimeConstantS)) : 1;
        const state = this._target(this.gainState === this.resources.targets.get("gainStateA") ? "gainStateB" : "gainStateA",
            1, 1, false, RGBAFormat);
        this._pass("gainWindow", shaders.gainWindowFragment, {integerCounts, ranks, tSelect: select?.texture ?? this.emptyTexture, tHistogram: histogram.texture,
            tRows: histogramRows.texture, tPrevious: previous?.texture ?? this.emptyTexture, hasPrevious: !!previous, alpha,
            gainOffset: settings.agcDynamics === "gainOffset", minimumSpan: settings.minimumWindowCounts,
            tPlateauStats: stats?.texture ?? this.emptyTexture, usePlateauStats: plateau}, state);
        this.gainState = state;
        // This frame's own statistics: settled on the first render, so no readback and no settle render.
        this.gainReport = {mode: "gpu", latencyFrames: 0, held: false, queued: false, missedDeadline: false,
            statisticsFrame: frame, settled: true, histogram:integerCounts ? "14-bit ADC" : "float radix"};
        return {window: null, lut: null, gpu: {state, table}, statisticsCount: samples};
    }

    /** Tests and diagnostics: the live GPU gain state {low, high, constantPlateau}. A synchronous read. */
    readGainState() {
        if (!this.gainState) return null;
        const rgba = new Float32Array(4);
        this.renderer.readRenderTargetPixels(this.gainState, 0, 0, 1, 1, rgba);
        return {low: rgba[0], high: rgba[1], constantPlateau: rgba[2] > .5};
    }

    _gainParameters(filtered, settings, {gainKey, reset, deltaTimeS, width, height, presentation, frame}) {
        const needsStatistics = ["automatic", "plateau"].includes(settings.gainMode);
        if (this.analysis || !needsStatistics) {
            const codes = needsStatistics ? this._read(filtered) : new Float32Array(0);
            this.gainReport = {mode: this.analysis ? "analysis" : "fixed", latencyFrames: 0, held: false};
            return processingParameters(codes, settings, reset ? null : this.window, deltaTimeS, width, height, presentation);
        }
        // Float32 ranks and bin sums are exact below 2^24 samples (the schema's largest detector, 2048², has 4.2 M).
        if (this.gpuGain && width * height < 2 ** 24) return this._stage("gainGPU", () =>
            this._gpuGain(filtered, settings, {reset, deltaTimeS, width, height, presentation, frame}));
        this.gainReadback ??= new FencedReadback(this.renderer.getContext());
        // A sample completed during this frame's submission is newer than the one read at its start.
        const ready = this.gainReadback.poll() ?? this.earlyGainSample ?? null;
        this.earlyGainSample = null;
        // A re-render of the same frame or a backward seek recomputes the window from this frame's own
        // statistics, as an analysis render does. An advancing frame applies the newest unused sample of an
        // earlier frame (normally the previous render's). A sample applies once, in render order, never across
        // a gain-key change and never from a later frame.
        const revisit = !!this.lastFrame && frame <= this.lastFrame.frame;
        const usable = ready?.key === gainKey && ready.serial > (this.gainSample?.serial ?? 0) &&
            (revisit ? ready.frame === frame : ready.frame <= frame);
        const historyValid = !reset && this.gainHistoryKey === gainKey;
        let parameters;
        if (usable) {
            // Elapsed time runs from the frame where the last sample applied, so held renders do not slow the response.
            const elapsedS = historyValid ? (frame - this.gainSample.appliedFrame) / settings.frameRateHz : deltaTimeS;
            parameters = processingParameters(ready.counts, settings, historyValid ? this.window : null,
                elapsedS, width, height, presentation);
            this.gainParameters = parameters; this.gainParametersKey = gainKey; this.gainHistoryKey = gainKey;
            this.gainSample = {serial: ready.serial, frame: ready.frame, appliedFrame: frame};
        } else {
            // No synchronous bootstrap. Hold the last valid window, also through a re-render or a seek, where it
            // is the best estimate until this frame's statistics arrive. Show the full ADC interval only before
            // the first sample and after a gain-key change: a re-render must not switch to a different picture.
            parameters = this.gainParametersKey === gainKey && this.gainParameters ? this.gainParameters :
                {window: {low: 0, high: 16383}, lut: null, statisticsCount: 0};
            if (!historyValid) this.gainHistoryKey = null;
        }
        const sceneTag = this.renderSceneKey == null ? null : `${this.renderSceneKey}#${this._imageStateEpoch()}`;
        const staging = this._target("gainReadback", width, height);
        const queued = this._stage("gainReadback", () => {
            this._pass("readback", shaders.copyFragment, {tInput: filtered.texture}, staging);
            return this.gainReadback.enqueue(width, height, {serial: this.renderSerial, key: gainKey, frame, scene: sceneTag});
        });
        // Settled: the window came from statistics of this frame and, when the host identifies its scene, of the
        // image now shown: the same scene and the same optics, range and sky state. A paused edit or newly arrived
        // kernels change that identity, so samples taken before do not settle the view. A host that renders on
        // demand may not render again, so ask for one more render once this render's samples are ready. Without a
        // scene identity the frame match is the only test available.
        const settled = !!usable && ready.frame === frame && (sceneTag == null || ready.scene === sceneTag);
        if (!settled) this._settleGain();
        this.gainReport = {mode: "fenced", latencyFrames: usable ? this.renderSerial - ready.serial : null, held: !usable,
            queued, missedDeadline: !usable && this.renderSerial > 1, statisticsFrame: this.gainSample?.frame ?? null, settled};
        return parameters;
    }

    // Counts changes of the prepared state that shapes the image beyond the host's scene: kernels, interpolation
    // domains and sky table. Any change starts a new epoch, so gain samples rendered before it cannot settle.
    _imageStateEpoch() {
        const state = [this.activeKernels, this.opticsScheduler?.domain, this.rangeCache?.domain, this.skyCache?.cached,this.seaSkyCache?.domain,this.seaSkyCacheEnabled,this.skyTable];
        if (!this.imageState || state.some((value, i) => value !== this.imageState[i])) {
            this.imageState = state; this.imageStateEpochCount = (this.imageStateEpochCount ?? 0) + 1;
        }
        return this.imageStateEpochCount;
    }

    // Marks the end of a live frame's GPU work for pacing (see render). Analysis and synchronous renders never wait.
    _fenceFrame() {
        const gl = this.renderer.getContext?.();
        if (this.analysis || this.synchronous || typeof gl?.fenceSync !== "function") return;
        (this.frameFences ??= []).push({fence: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), time: performance.now()});
    }

    // True while framesInFlight paced frames are still on the GPU (1 by default). Non-blocking: the browser updates a
    // fence's status between tasks. An estimated 2 s bound keeps a lost context or a stalled GPU from holding the view.
    _gpuBusy() {
        const fences = this.frameFences;
        if (!fences?.length) return false;
        const gl = this.renderer.getContext();
        while (fences.length && (gl.getSyncParameter(fences[0].fence, gl.SYNC_STATUS) === gl.SIGNALED ||
            performance.now() - fences[0].time >= 2000)) gl.deleteSync(fences.shift().fence);
        return fences.length >= (this.framesInFlight ?? 1);
    }

    _awaitGpu() {
        if (this.gpuWait != null) return;
        const check = () => {
            this.gpuWait = null;
            if (this.disposed) return;
            if (this._gpuBusy()) this.gpuWait = setTimeout(check, 8);
            else this.onReady();
        };
        this.gpuWait = setTimeout(check, 8);
    }

    _settleGain() {
        // Only the newest render waits; its sample is the one that settles the view.
        clearTimeout(this.gainSettle);
        const serial = this.renderSerial;
        const check = () => {
            this.gainSettle = null;
            // A newer render has its own sample in flight; nothing is waiting any more.
            if (this.disposed || this.renderSerial !== serial || !this.gainReadback?.pending?.length) return;
            if (this.gainReadback.signaled?.()) this.onReady();
            else this.gainSettle = setTimeout(check, 16);
        };
        this.gainSettle = setTimeout(check, 16);
    }

    // Read R, bottom row first, no normalization or color conversion.
    _read(target) {
        // RGBA/FLOAT readPixels is portable across float color-buffer formats.
        // Scalar/complex stages remain compact; staging exists only during readback.
        const renderer = this.renderer;
        let staging = null;
        const saved = {target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
            viewport: renderer.getViewport(new Vector4()), scissor: renderer.getScissor(new Vector4()),
            scissorTest: renderer.getScissorTest(), autoClear: renderer.autoClear};
        try {
            if (target.texture.format !== RGBAFormat) {
                staging = floatTarget(target.width, target.height, false, RGBAFormat);
                renderer.autoClear = false;
                this._pass("readback", shaders.copyFragment, {tInput: target.texture}, staging);
            }
            const rgba = new Float32Array(target.width * target.height * 4);
            renderer.readRenderTargetPixels(staging ?? target, 0, 0, target.width, target.height, rgba);
            return Float32Array.from({length: target.width * target.height}, (_, pixel) => rgba[pixel * 4]);
        } finally {
            staging?.dispose();
            renderer.autoClear = saved.autoClear;
            renderer.setRenderTarget(saved.target, saved.face, saved.mip);
            renderer.setViewport(saved.viewport); renderer.setScissor(saved.scissor); renderer.setScissorTest(saved.scissorTest);
        }
    }
    /** Fresh Float32Array of integer 14-bit codes, native grid, bottom row first. */
    readDetectorCounts() {
        if (!this.hasFrame) throw new Error("No completed thermal frame to read");
        return this._read(this.resources.targets.get("counts"));
    }
    /** Fresh native count image after the temporal recursion, before gain. */
    readFilteredCounts() {
        if (!this.hasFrame) throw new Error("No completed thermal frame to read");
        return this._read(this.temporalState.target);
    }
    /** Diagnostic readback. name: radiance/optics (fine scaled photon radiance),
     * farScatter (fine signed contrast, only when the far branch is active),
     * sampled (native scaled photon radiance), drive ([0,1]), display (8-bit codes).
     * Width/height are pixels; rows start at the lower-left, as in WebGL readPixels.
     */
    readStage(name) {
        if (!this.hasFrame || !["radiance", "optics", "sampled", "drive", "display", "farScatter"].includes(name) ||
            (name === "farScatter" && !this.scatterSplit?.farMass))
            throw new RangeError(`Thermal stage is unavailable: ${name}`);
        const renderer=this.renderer, saved={target:renderer.getRenderTarget(),face:renderer.getActiveCubeFace(),mip:renderer.getActiveMipmapLevel(),viewport:renderer.getViewport(new Vector4()),
            scissor:renderer.getScissor(new Vector4()),scissorTest:renderer.getScissorTest()};
        try {
            if (name === "drive" && this.deferredDisplayDrive) {
                this._pass("processingGainState",shaders.processingGainStateFragment,this.deferredDisplayDrive,this.resources.targets.get("drive"));
            }
            if (name === "farScatter" && this.fusedFarFrame) {
                const {uniforms,width,height}=this.fusedFarFrame;
                this._pass("farUpsample",shaders.farUpsampleFragment,uniforms,this._target("farScatter",width,height));
            }
            if (name === "optics" && this.deferredPhaseOptics) {
                // This route integrates the near PSF directly onto the detector. A request for the
                // fine optical diagnostic reconstructs the full reference intermediate on demand.
                const {radiance,optics,background}=this.deferredPhaseOptics;
                this._optics(radiance,optics,background,null);
            }
            if(name==="optics" && this.deferredOptics) {
                const {near,plan,nearImage,farTexture,background,optics}=this.deferredOptics;
                this._pass("overlapAdd",shaders.overlapAddFragment,{tInput:near.texture,fftSize:[plan.fftWidth,plan.fftHeight],
                    sourceOrigin:plan.sourceOrigin ?? [0,0],
                    sourceSize:plan.sourceSize,tileSize:[plan.tileWidth,plan.tileHeight],tiles:[plan.tilesX,plan.tilesY],
                    reachLow:plan.reach.low,reachHigh:plan.reach.high},nearImage);
                this._pass("opticsSum",shaders.opticsSumFragment,{tInput:nearImage.texture,tFar:farTexture,
                    hasFar:this.scatterSplit.farMass>0,tBackground:background.texture},optics);
                this.deferredOptics=null;
            }
            let target = this.resources.targets.get(name);
            if (name==="radiance" && this.compactRadianceFrame) {
                const {fine,background}=this.compactRadianceFrame;
                const complete=this._target("compactRadianceDiagnostic",target.width,target.height);
                this._pass("compactRadianceDiagnostic", compactRadianceDiagnostic,
                    {tRadiance:target.texture,tSky:background.texture,rect:fine},complete);
                target=complete;
            }
            return {image: this._read(target), width: target.width, height: target.height};
        } finally {
            renderer.setRenderTarget(saved.target,saved.face,saved.mip);renderer.setViewport(saved.viewport);
            renderer.setScissor(saved.scissor);renderer.setScissorTest(saved.scissorTest);
        }
    }
    dispose() {
        clearTimeout(this.gainSettle); this.gainSettle = null;
        clearTimeout(this.gpuWait); this.gpuWait = null;
        for (const {fence} of this.frameFences ?? []) this.renderer.getContext?.()?.deleteSync?.(fence);
        this.frameFences = [];
        this.gainPoints?.geometry.dispose(); this.gainPoints = null; this.gainState = null;
        this.gainReadback?.dispose(); this.gpuTimer?.dispose();
        this.opticsScheduler?.dispose(); this.rangeCache?.dispose(); this.skyCache?.dispose?.(); this.seaSkyCache?.dispose();
        this.pendingOptics = null; this.activeKernels = null; this.opticalCache = null; this.skyCache = null;
        this.cloudPass?.dispose(); this.cloudPass = null;
        if (this.resources) {
            for (const target of this.resources.targets.values()) target.dispose();
            for (const pass of this.resources.materials.values()) pass.dispose();
            for (const surface of this.resources.surfaces.values()) surface.material.dispose();
            for (const texture of this.resources.textures) texture.dispose();
            this.quad?.geometry.dispose();
            this.resources = null;
        }
        this.counts = null; this.filteredCounts = null; this.temporalState = null; this.hasFrame = false; this.disposed = true;
    }
}

/** Conservative screen bound, also used for bounded shader composites. The
 * returned rectangle is in lower-left pixels; offscreen sheets need no CPU LUT.
 */
export function cloudScreenBounds(sheet, camera, width, height) {
    const center = sheet.apparentCenter ?? sheet.center;
    if (-center[2] <= camera.near || -center[2] >= camera.far) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) {
        const p = new Vector3(center[0] + x * sheet.size[0], center[1] + y * sheet.size[1], center[2]).applyMatrix4(camera.projectionMatrix);
        minX = Math.min(minX, (p.x + 1) * width / 2); maxX = Math.max(maxX, (p.x + 1) * width / 2);
        minY = Math.min(minY, (p.y + 1) * height / 2); maxY = Math.max(maxY, (p.y + 1) * height / 2);
    }
    const x = Math.max(0, Math.floor(minX)), y = Math.max(0, Math.floor(minY));
    const w = Math.min(width, Math.ceil(maxX)) - x, h = Math.min(height, Math.ceil(maxY)) - y;
    return w > 0 && h > 0 ? [x, y, w, h] : null;
}

export class ThermalCloudPass {
    constructor(pipeline) {
        this.pipeline = pipeline; this.cache = new Map();
        this.material = new ShaderMaterial({glslVersion: GLSL3, vertexShader: shaders.cloudVertex, fragmentShader: shaders.cloudFragment,
            uniforms: Object.fromEntries(["center", "apparentCenter", "size", "skyUp", "sensorAltitudeM", "maskTexture", "radianceTexture", "behindTexture", "tableSize", "opticalDepth", "semantics", "shaderComposite",
                "mappedSea", "tSeaGeometry", "seaGeometrySamples", "seaSearchScale", "apparentHorizon"].map(k => [k, {value: null}])),
            depthTest: true, depthWrite: false, toneMapped: false, transparent: true,
            blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor});
        this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material); this.mesh.frustumCulled = false;
    }
    // firstHitM(point) is the distance to the first opaque surface along a camera-space ray, or undefined (no CPU
    // occlusion test). occluderRevision identifies the state that firstHitM reads (ThermalPipeline._occluderRevision);
    // null rebuilds every visible sheet's table on each call.
    prepare(sheets, camera, settings, diagnostics = [], firstHitM, occluderRevision = null) {
        this.sensorAltitudeM = settings.sensorAltitudeM;
        const start = performance.now(), sortStart = start;
        // Cull with the conservative projection test before sorting, so thousands of offscreen sheets need neither
        // sorting/copying nor another visit during each coverage-patch draw.
        this.sheets = sortCloudSheets(sheets.filter(sheet => cloudScreenBounds(sheet, camera, 1, 1))).map(sheet => ({...sheet}));
        const sortMs = performance.now() - sortStart;
        const p = this.pipeline, band = {minUm: settings.bandMinUm, maxUm: settings.bandMaxUm};
        const domainKey = JSON.stringify([p.profileKey, band]);
        // Domains are built on the ray geometry's sphere, so refracted samples interpolate validated cells instead
        // of integrating an exact path each; a moving camera keeps its radius within RADIUS_REUSE_M for long spans.
        const earthRadiusM = p.rayGeometry?.earthRadiusM ?? EARTH_RADIUS_M;
        if (domainKey !== this.domainKey || this.domainAtmosphere !== p.atmosphere) {
            for (const entry of this.cache.values()) entry.texture.dispose(); this.cache.clear();
            this.domains = null;
            this.domainKey = domainKey; this.domainAtmosphere = p.atmosphere;
        }
        if (!this.domains || Math.abs(earthRadiusM - this.domains[0].earthRadiusM) > RADIUS_REUSE_M)
            this.domains = [false, true].map(isothermal => createCloudRadianceDomain(p.atmosphere, band, {isothermal, earthRadiusM}));
        const beforeEvaluations = this.domains.reduce((n, d) => n + d.evaluations, 0);
        const used = new Set(); let evaluations = 0, maxErrorK = 0, uploadedBytes = 0, visible = 0;
        for (const sheet of this.sheets) {
            sheet.table = null;
            // Calibrated opacity is already alpha; its opticalDepth is irrelevant.
            if (sheet.opticalDepth === 0 && sheet.maskSemantics !== "calibratedOpacity") continue;
            const maskData = sheet.mask?.image?.data;
            if (maskData && maskData.every((value, i) => i % 4 !== 3 || value === 0)) continue;
            used.add(sheet.id);
            const key = JSON.stringify([domainKey, sheet.center, sheet.apparentCenter, sheet.size, sheet.temperaturePolicy, sheet.temperatureK,
                settings.sensorAltitudeM, p.skyView.up, p.rayGeometry?.key, firstHitM ? occluderRevision : "unoccluded"]);
            let cached = this.cache.get(sheet.id);
            if (cached?.key !== key || firstHitM && occluderRevision === null) {
                const table = cloudRadianceTable(sheet, p.atmosphere, {sensorAltitudeM: settings.sensorAltitudeM, up: p.skyView.up, band,
                    domain: this.domains[Number(sheet.temperaturePolicy === "isothermal")], firstHitM, rayGeometry: p.rayGeometry});
                if (table.empty) {cached?.texture.dispose(); this.cache.delete(sheet.id); continue;}
                if (!table.toleranceMet) throw new Error(`Cloud radiance interpolation exceeds ${table.toleranceK} K: ${sheet.id}`);
                const texture = new DataTexture(table.data, table.size, table.size, RedFormat, FloatType);
                texture.minFilter = texture.magFilter = NearestFilter; texture.colorSpace = NoColorSpace;
                texture.generateMipmaps = false; texture.needsUpdate = true;
                cached?.texture.dispose(); cached = {key, texture, table}; this.cache.set(sheet.id, cached);
                uploadedBytes += table.data.byteLength;
            }
            visible++;
            sheet.table = cached;
            maxErrorK = Math.max(maxErrorK, cached.table.maxErrorK);
        }
        for (const [id, entry] of this.cache) if (!used.has(id)) {entry.texture.dispose(); this.cache.delete(id);}
        evaluations = this.domains.reduce((n, d) => n + d.evaluations, 0) - beforeEvaluations;
        this.report = {sheets: sheets.length, visible, sortMs, prepareMs: performance.now() - start, evaluations,
            uploadedBytes, maxErrorK, drawCalls: 0, fragmentBound: 0, submitMs: 0, diagnostics,
            scattering: "absorptionOnly", temperature: "airAtAltitudeOrExplicitIsothermal", path: "straightSpherical",
            status: "calculated", gpuMs: null};
    }
    // include(sheet) selects a subset, so thin transmitting layers can be composited between farther and nearer sheets.
    draw(camera, target, forceShaderComposite = false, include = null) {
        const p = this.pipeline, renderer = p.renderer, started = performance.now();
        const fallback = forceShaderComposite || !renderer.extensions.has("EXT_float_blend");
        this.report.composition = fallback ? "boundedShader" : "floatBlend";
        this.material.blending = fallback ? NoBlending : CustomBlending;
        this.mesh.layers.mask = camera.layers.mask;
        for (const sheet of this.sheets) {
            if (!sheet.table || include && !include(sheet)) continue;
            const bounds = cloudScreenBounds(sheet, camera, target.width, target.height);
            if (!bounds) continue;
            let behind;
            if (fallback) {
                behind = p._target("cloudBehind", target.width, target.height);
                p._pass("cloudCopy", shaders.cloudCopyFragment, {tInput: target.texture}, behind, bounds);
                this.report.drawCalls++;
            }
            const values = {center: sheet.center, apparentCenter: sheet.apparentCenter ?? sheet.center, size: sheet.size, maskTexture: sheet.mask,
                skyUp: p.skyView.up, sensorAltitudeM: this.sensorAltitudeM,
                mappedSea: false, tSeaGeometry: p.emptyTexture ?? sheet.table.texture, seaGeometrySamples: 2, seaSearchScale: 0, apparentHorizon: 0,
                ...p._seaGeometryUniforms?.(),
                radianceTexture: sheet.table.texture, behindTexture: behind?.texture ?? p.emptyTexture,
                tableSize: sheet.table.table.size, opticalDepth: sheet.opticalDepth,
                semantics: ["normalizedColumn", "calibratedOpacity", "coverage"].indexOf(sheet.maskSemantics ?? "normalizedColumn"), shaderComposite: fallback};
            for (const [key, value] of Object.entries(values)) this.material.uniforms[key].value = value;
            target.viewport.set(0, 0, target.width, target.height); target.scissor.set(...bounds); target.scissorTest = true;
            renderer.setRenderTarget(target);
            renderer.render(this.mesh, camera);
            this.report.drawCalls++; this.report.fragmentBound += bounds[2] * bounds[3];
        }
        target.scissorTest = false; renderer.setScissorTest(false);
        this.report.submitMs += performance.now() - started;
    }
    dispose() {
        this.material.dispose(); this.mesh.geometry.dispose();
        for (const entry of this.cache.values()) entry.texture.dispose(); this.cache.clear();
    }
}

/** WebGL 2 pixel-pack readback. The fence is polled with zero timeout; no buffer
 * is copied until signaled. Tags bind statistics to the submitted render, so a
 * seek, resize or processing edit cannot consume unrelated samples.
 */
export class FencedReadback {
    constructor(gl) { this.gl = gl; this.pending = []; this.free = []; }
    enqueue(width, height, tag) {
        // Estimated bounded queue: two in-flight frames. A busy GPU causes a
        // reported missed statistic, never an unbounded queue or a blocking wait.
        if (this.pending.length >= 2) return false;
        const gl = this.gl, buffer = this.free.pop() ?? gl.createBuffer();
        const binding = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
        let fence;
        try {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 16, gl.STREAM_READ);
            // Set the pack state this read needs without querying it first. Chrome answers a pack-state query with a
            // synchronous round trip to the GPU process, which waited 110-128 ms behind the queued optics passes
            // (measured live). Zero is the WebGL default, which three.js restores in resetState and no other Sitrec
            // code changes. RGBA/FLOAT rows are a multiple of 16 bytes, so every PACK_ALIGNMENT reads them unpadded.
            for (const name of [gl.PACK_ROW_LENGTH, gl.PACK_SKIP_PIXELS, gl.PACK_SKIP_ROWS]) gl.pixelStorei(name, 0);
            gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, 0);
            fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            if (!fence) throw new Error("Thermal gain fence allocation failed");
            this.pending.push({buffer, fence, width, height, tag});
            gl.flush();
            return true;
        } catch (error) {
            if (fence) gl.deleteSync(fence);
            gl.deleteBuffer(buffer);
            throw error;
        } finally {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, binding);
        }
    }
    /** True when the oldest in-flight readback has completed; it is not consumed. */
    signaled() {
        const item = this.pending[0], gl = this.gl;
        return !!item && gl.getSyncParameter(item.fence, gl.SYNC_STATUS) === gl.SIGNALED;
    }
    poll() {
        const gl = this.gl; let latest = null;
        while (this.pending.length) {
            const item = this.pending[0], state = gl.clientWaitSync(item.fence, 0, 0);
            if (state === gl.TIMEOUT_EXPIRED) break;
            this.pending.shift();
            gl.deleteSync(item.fence);
            if (state === gl.WAIT_FAILED) {gl.deleteBuffer(item.buffer); throw new Error("Thermal gain fence failed");}
            const binding = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
            try {
                const rgba = new Float32Array(item.width * item.height * 4);
                gl.bindBuffer(gl.PIXEL_PACK_BUFFER, item.buffer);
                gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, rgba);
                const counts = new Float32Array(item.width * item.height);
                for (let pixel = 0; pixel < counts.length; pixel++) counts[pixel] = rgba[pixel * 4];
                latest = {counts, ...item.tag};
            } finally {
                gl.bindBuffer(gl.PIXEL_PACK_BUFFER, binding);
                this.free.push(item.buffer);
            }
        }
        return latest;
    }
    dispose() {
        for (const item of this.pending) {this.gl.deleteSync(item.fence); this.gl.deleteBuffer(item.buffer);}
        for (const buffer of this.free) this.gl.deleteBuffer(buffer);
        this.pending = []; this.free = [];
    }
}

/** Nonblocking elapsed GPU queries, grouped by render and stage. Disjoint
 * samples are discarded, never reported as timings. Enable only for diagnostics.
 */
export class ThermalGpuTimer {
    constructor(gl) {
        this.gl = gl; this.extension = gl.getExtension("EXT_disjoint_timer_query_webgl2");
        this.pending = []; this.samples = []; this.disjointSamples = 0;
    }
    begin(frame, stage) {
        const gl = this.gl, ext = this.extension;
        if (!ext || this.pending.length >= 256 || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return false;
        const query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        this.active = {query, frame, stage};
        return true;
    }
    end() {
        if (!this.active) return;
        this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
        this.pending.push(this.active); this.active = null;
    }
    poll() {
        if (!this.extension) return;
        const gl = this.gl;
        const disjoint = gl.getParameter(this.extension.GPU_DISJOINT_EXT);
        this.pending = this.pending.filter(item => {
            if (!disjoint && !gl.getQueryParameter(item.query, gl.QUERY_RESULT_AVAILABLE)) return true;
            if (disjoint) this.disjointSamples++;
            else this.samples.push({frame: item.frame, stage: item.stage,
                ms: gl.getQueryParameter(item.query, gl.QUERY_RESULT) / 1e6}); // calculated ns to ms
            gl.deleteQuery(item.query); return false;
        });
        if (this.samples.length > 4096) this.samples.splice(0, this.samples.length - 4096);
    }
    dispose() {
        this.end();
        for (const item of this.pending) this.gl.deleteQuery(item.query);
        this.pending = [];
    }
}
