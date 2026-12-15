import {BoxGeometry, CircleGeometry, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial,
    PointLight, RectAreaLight, ShaderChunk, SphereGeometry, SpotLight, UniformsLib} from "three";
import {RectAreaLightUniformsLib} from "three/addons/lights/RectAreaLightUniformsLib.js";
import {withSRGBInputs} from "./designColors.js";

let areaReady = false;
function initAreaLighting() {
    if (areaReady) return;
    if (!UniformsLib.LTC_FLOAT_1) RectAreaLightUniformsLib.init();
    // At normal incidence Three's LTC basis normalizes a zero vector.
    // In a straight-down orthographic view that blacks out an entire
    // horizontal surface. Pick an arbitrary tangent only in that case.
    ShaderChunk.lights_physical_pars_fragment = ShaderChunk.lights_physical_pars_fragment.replace(
        "T1 = normalize( V - N * dot( V, N ) );",
        `T1 = V - N * dot( V, N );
        if (dot(T1,T1) < 1e-10) {
            T1 = cross(N, abs(N.x) < 0.9 ? vec3(1.,0.,0.) : vec3(0.,1.,0.));
        }
        T1 = normalize(T1);`
    );
    areaReady = true;
}

// Retain the baked meshes when reopening a GLB. Its portable punctual
// light is replaced by the emitter specified in the embedded design.
export function buildLightFixture(params, root = new Group()) {
    const mount = root.children.find(part => part.userData.fixtureMount) ?? new Group();
    mount.name = "Lamp mount";
    mount.userData.fixtureMount = true;
    if (!mount.parent) root.add(mount);
    mount.children.find(part => part.userData.designerLight)?.removeFromParent();
    const area = params.lightType === "area", spot = params.lightType === "spot";
    if (area) initAreaLighting();
    const light = area ? new RectAreaLight() : spot ? new SpotLight() : new PointLight();
    light.name = "Lamp";
    light.userData.designerLight = true;
    if (spot) {
        light.target.name = "Lamp target";
        light.target.position.set(0,0,-1);
        light.add(light.target);
    }
    const lens = mount.children.find(part => part.isMesh && part.userData.fixtureLens) ??
        new Mesh(area ? new BoxGeometry(1,1,.012).translate(0,0,.006) :
        spot ? new CircleGeometry(.5,40) : new SphereGeometry(.5,24,12),
        new MeshBasicMaterial({toneMapped:false}));
    lens.name = "Emitting face";
    lens.userData.fixtureLens = true;
    // The front of the diffuser faces local -Z.
    lens.rotation.y = Math.PI;
    mount.add(light);
    if (!lens.parent) mount.add(lens);
    let housing, arm;
    if (area || spot) {
        housing = mount.children.find(part => part.isMesh && part.userData.fixtureHousing) ??
            new Mesh(new BoxGeometry(1,1,1), new MeshStandardMaterial({color:"#4d535d",roughness:.6,metalness:.15}));
        housing.name = "Housing";
        housing.userData.fixtureHousing = true;
        if (!housing.parent) mount.add(housing);
        arm = root.children.find(part => part.isMesh && part.userData.fixtureArm) ??
            new Mesh(new BoxGeometry(1,1,1),housing.material);
        arm.name = "Mounting arm";
        arm.userData.fixtureArm = true;
        if (!arm.parent) root.add(arm);
    }

    // Only the dimensions and light uniforms change as the sliders move.
    // Keep the same light node, controls and materials throughout a drag.
    function updateFixture(p) {
        const rad = MathUtils.degToRad;
        const offset = p.wallOffset ?? 0;
        if (area || spot) {
            // Keep the wall anchor fixed as the head tilts. In Sitrec
            // forward is +Z, whereas Three emits along local -Z.
            const yaw = -rad(p.lightPan);
            mount.position.set(Math.sin(yaw)*offset,0,Math.cos(yaw)*offset);
            mount.rotation.set(-rad(p.lightTilt),yaw,rad(p.panelRoll ?? 0),"YXZ");
            mount.rotateY(Math.PI);
        }
        withSRGBInputs(() => light.color.set(p.lampColor));
        light.intensity = p.intensity;
        if (area) {
            light.width = p.sourceWidth;
            light.height = p.sourceHeight;
            lens.scale.set(light.width,light.height,1);
        } else {
            light.distance = p.lightRange;
            lens.scale.setScalar(p.sourceSize);
            if (spot) {
                light.angle = rad(p.coneAngle / 2);
                light.penumbra = p.softness / 100;
            }
        }
        light.userData.illuminates = p.illuminates;
        light.userData.showSource = p.showSource;
        light.visible = p.illuminates && light.intensity > 0;
        lens.visible = p.showSource;
        lens.material.color.copy(light.color).multiplyScalar(Math.min(1,p.intensity));
        if (housing) {
            const depth = area ? Math.min(.08, .25 * Math.min(light.width,light.height)) : p.sourceSize;
            housing.scale.set(lens.scale.x*1.06,lens.scale.y*1.06,depth);
            housing.position.z = depth*.5 + .001;
            housing.visible = p.showSource;
            arm.visible = p.showSource && offset > 0;
            arm.rotation.y = -rad(p.lightPan);
            arm.position.copy(mount.position).multiplyScalar(.5);
            arm.position.y = -Math.sin(rad(p.lightTilt))*housing.position.z;
            const thickness = Math.min(depth*.6,.04);
            arm.scale.set(thickness,thickness,offset);
        }
        if (root.userData.sitrecVehicleRecipe) root.userData.sitrecVehicleRecipe.parameters = {...p};
        root.updateMatrixWorld(true);
    }
    updateFixture(params);
    return {root, lamps:[], propellers:[], stats:{}, updateFixture, fixtureLens:lens};
}
