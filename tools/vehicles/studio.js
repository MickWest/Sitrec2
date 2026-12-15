import * as THREE from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {withSRGBInputs} from "./designColors.js";
import {createLightStage} from "./lightStage.js";

const directions = {perspective:[-1.6,.7,1],front:[0,0,1],rear:[0,0,-1],side:[-1,0,0],top:[0,1,.0001],underside:[0,-1,.4]};
export const transmissionViewDirection = [-.38,.2,1];
export const residentialViewDirection = [-.62,.48,1];

export function vehicleFrame(camera, bounds, {view="perspective",direction=directions[view],paddingX=1.12,paddingY=1.18,root} = {}) {
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const vfov = THREE.MathUtils.degToRad(camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const look = new THREE.Vector3(...direction).normalize();
    const right = new THREE.Vector3().crossVectors(camera.up,look).normalize();
    const up = new THREE.Vector3().crossVectors(look,right).normalize();
    const kx = paddingX / Math.tan(hfov/2), ky = paddingY / Math.tan(vfov/2);
    let distance = sphere.radius;
    const delta = new THREE.Vector3();
    function include(point) {
        delta.copy(point).sub(sphere.center);
        const depth = delta.dot(look);
        distance = Math.max(distance,depth+Math.abs(delta.dot(right))*kx,depth+Math.abs(delta.dot(up))*ky);
    }
    // Wings seldom fill the corners of the overall box. Fit the visible
    // silhouette when static, retaining sweep bounds for animated subjects.
    const point = new THREE.Vector3();
    if (root) {
        root.updateMatrixWorld(true);
        root.traverseVisible(mesh => {
            if (!mesh.isMesh || mesh.userData.thermalOnly) return;
            const position = mesh.geometry.attributes.position;
            for (let i=0; i<position.count; i++) include(point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld));
        });
    } else {
        for (const x of [bounds.min.x,bounds.max.x])
            for (const y of [bounds.min.y,bounds.max.y])
                for (const z of [bounds.min.z,bounds.max.z]) include(point.set(x,y,z));
    }
    return {sphere,look,distance};
}

export function fitVehicleCamera(camera, controls, bounds, options) {
    const {sphere,look,distance} = vehicleFrame(camera,bounds,options);
    // Flush damping before changing views, so a drag cannot carry a stale delta.
    const damping = controls.enableDamping; controls.enableDamping = false; controls.update(); controls.enableDamping = damping;
    controls.target.copy(sphere.center); camera.position.copy(sphere.center).addScaledVector(look,distance);
    // A millimetre near plane at a long focal length loses enough depth
    // precision to merge skin, trim and glass. Move it in for close-ups.
    camera.near = previewNear(distance,sphere.radius);
    camera.far = Math.max(3000,distance*30);
    camera.updateProjectionMatrix(); controls.update();
}

function previewNear(distance,radius) {
    return Math.max(Math.min(.001,radius/20),Math.max(0,distance-radius)*.04);
}

export function captureVehicleThumbnail(canvas) {
    const thumbnail = document.createElement("canvas"); thumbnail.width = 300; thumbnail.height = 200;
    thumbnail.getContext("2d").drawImage(canvas,0,0,300,200);
    return thumbnail.toDataURL("image/jpeg",.8);
}

// Presentation options differ between the editor and picker; the renderer,
// studio lighting, camera fitting and resource lifetime have one implementation.
export function createVehicleStudio(mount, {background="#dfe9f0",fov=36,damping=false,onChange=()=>{}} = {}) {
    const renderer = new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
    renderer.setClearColor(background); renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
    mount.append(renderer.domElement); renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("aria-label","3D object. Drag to orbit, scroll to zoom, right-drag to pan.");
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(fov,1,.01,3000);
    const [ambient, key, fill] = withSRGBInputs(() => [
        new THREE.HemisphereLight("#ffffff","#718da6",1.6),
        new THREE.DirectionalLight("#fff8ed",2.3),
        new THREE.DirectionalLight("#cde8ff",.85),
    ]);
    key.position.set(20,35,25);
    fill.position.set(-25,10,-15);
    scene.add(ambient,key,fill);
    const controls = new OrbitControls(camera,renderer.domElement);
    controls.enableDamping = damping; controls.dampingFactor = .1; controls.autoRotateSpeed = .65;
    controls.addEventListener("change",onChange);
    let lastWidth, lastHeight, radius, lightStage;
    let nightMode = false;
    const boundsSphere = new THREE.Sphere();
    let thermal, thermalLoad, disposed = false, mode = "visible", model, frame = 0;
    const studio = {renderer,scene,camera,controls,
        get mode() {return mode;},
        get thermal() {return thermal;},
        setModel(value) {
            model = value;
            if (model?.updateFixture) {
                if (!lightStage) {
                    lightStage = createLightStage();
                    scene.add(lightStage.root);
                }
                model.sweepBounds = lightStage.bounds.clone().union(model.bounds);
            }
            if (lightStage) lightStage.root.visible = !!model?.updateFixture;
            if (nightMode) ambient.intensity = model?.updateFixture ? .34 : .15;
            radius = (model?.sweepBounds ?? model?.bounds)?.getBoundingSphere(boundsSphere).radius;
        },
        async loadThermal(options) {
            if (thermal) return thermal;
            if (!thermalLoad) thermalLoad = import(/* webpackChunkName: "vehicle-thermal" */ "./thermalPreview.js")
                .then(({createVehicleThermalPreview}) => {
                    if (disposed) return null;
                    thermal = createVehicleThermalPreview({renderer, viewCamera: camera, orbit: controls, ...options}); return thermal;
                }).finally(() => {thermalLoad = null;});
            return thermalLoad;
        },
        setMode(value) {
            if (!["visible", "ir"].includes(value) || (value === "ir" && !thermal)) throw new Error("Preview mode is not ready");
            mode = value; studio.resize();
        },
        /** True when the IR preview draws through this camera (the near IR view), so orbit and zoom apply to it. */
        get sharesCamera() {return mode === "visible" || !!thermal?.usesViewCamera;},
        // Only the editor camera is fitted (the near IR view uses it); the far view's range and aspect are separate.
        framing(direction) {
            return vehicleFrame(camera,model.sweepBounds ?? model.bounds,{
                direction,root:model.sweepBounds || model.waves?.length ? null : model.root,
            });
        },
        fit(bounds,options) {
            // A longer lens makes the plan and elevation views useful for comparing proportions.
            camera.fov = options?.view && !["perspective","underside"].includes(options.view) ? 12 : fov;
            fitVehicleCamera(camera,controls,bounds,{root:model?.sweepBounds || model?.waves?.length ? null : model?.root,...options});
        },
        // showCounts: false skips the IR preview's count readout for this draw (see createVehicleThermalPreview).
        render({mode: drawMode = mode, frame: nextFrame = frame, showCounts = true, interactive = false, exactRange = false} = {}) {
            if (disposed) return;
            frame = nextFrame;
            if (lightStage) lightStage.root.visible = !!model?.updateFixture && drawMode === "visible";
            if (controls.enabled && radius) {
                const near = previewNear(camera.position.distanceTo(controls.target),radius);
                if (Math.abs(near-camera.near)>near*.01) {
                    camera.near=near;
                    camera.updateProjectionMatrix();
                }
            }
            if (drawMode === "ir") {
                if (!thermal || !model) throw new Error("IR preview is not ready");
                thermal.render(scene,model,frame,{showCounts, interactive, exactRange});
            } else renderer.render(scene,camera);
        },
        resize() {
            // The near IR view keeps the visible camera, its orbit and its full canvas; the far view letterboxes to
            // the detector and has its own range and aspect controls.
            controls.enabled = studio.sharesCamera;
            let width = mount.clientWidth, height = mount.clientHeight;
            if (!width || !height) return false;
            if (mode === "ir" && !thermal.usesViewCamera) {
                const aspect = thermal.settings.detectorWidth / thermal.settings.detectorHeight;
                if (width / height > aspect) width = height * aspect; else height = width / aspect;
            }
            Object.assign(renderer.domElement.style, {width: `${width}px`, height: `${height}px`,
                left: `${(mount.clientWidth - width) / 2}px`, top: `${(mount.clientHeight - height) / 2}px`});
            if (lastWidth !== width || lastHeight !== height) {
                renderer.setSize(width,height,false); lastWidth = width; lastHeight = height;
            }
            camera.aspect = width/height; camera.updateProjectionMatrix(); return true;
        },
        setNight(night) {
            nightMode = night;
            renderer.setClearColor(night ? "#081421" : background);
            ambient.intensity = night ? (model?.updateFixture ? .34 : .15) : 1.6;
            key.intensity = night ? .10 : 2.3; fill.intensity = night ? .08 : .85;
        },
        thumbnail() {
            const savedMode = mode;
            try {mode = "visible"; studio.resize(); studio.render({mode:"visible"}); return captureVehicleThumbnail(renderer.domElement);}
            finally {mode = savedMode; studio.resize(); if (mode === "ir") studio.render();}
        },
        dispose() {disposed = true; lightStage?.dispose(); thermal?.dispose(); controls.dispose(); renderer.dispose(); renderer.domElement.remove();},
    };
    return studio;
}
