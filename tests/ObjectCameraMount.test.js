import {Group, PerspectiveCamera, Vector3} from "three";
import {modelCameraMount, poseCameraMount} from "../src/ObjectCameraMount";
import {generateDisplayVehicle, prepareVehicle} from "../tools/vehicles/generator.js";
import {createVehicleRecipe} from "../tools/vehicles/recipe.js";
import {disposeVehicle} from "../tools/vehicles/vehicle.js";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";

const position = part => part.getWorldPosition(new Vector3());
const direction = part => part.getWorldDirection(new Vector3());

async function model(id, changes = {}) {
    const preset = PRESETS.find(p => p.id === id);
    const recipe = createVehicleRecipe({...preset.parameters, ...changes}, preset.name, id);
    await prepareVehicle(recipe);
    const asset = generateDisplayVehicle(recipe);
    const group = new Group(), camera = new PerspectiveCamera();
    group.position.set(6378137, 0, 0);
    group.up.set(1, 0, 0);
    group.lookAt(6378137, 0, 1);
    group.rotateY(0.7);
    camera.position.copy(group.position);
    camera.up.copy(group.up);
    group.add(asset.scene);
    group.updateMatrixWorld(true);
    return {asset, group, camera};
}

test("the operator turns upright and tilts the phone around its existing lens position", async () => {
    const {asset, group, camera} = await model("ground-person-camouflage",
        {meshQuality: 1, holdingPhone: true, overallScale: 1.25});
    try {
        const {phone, aperture, body} = asset.rig;
        const pose = jest.spyOn(asset.rig, "pose");
        const mount = modelCameraMount(asset);
        expect(mount.anchor).toBe(aperture);
        const lens = group.worldToLocal(position(aperture));
        const original = direction(phone), facing = direction(body);
        for (const [scale, elevation, east] of [[3, 0.4, 1], [1, 0.4, -1], [1, -0.7, -1], [1, 0.4, 1]]) {
            group.scale.setScalar(scale);
            group.updateMatrixWorld(true);
            camera.lookAt(6378137 + elevation, east, 0.2);
            poseCameraMount(mount, camera);
            expect(direction(phone).distanceTo(direction(camera))).toBeLessThan(1e-6);
            const heading = direction(camera).projectOnPlane(group.up).normalize();
            expect(direction(body).distanceTo(heading)).toBeLessThan(1e-6);
            expect(group.worldToLocal(position(aperture)).distanceTo(lens)).toBeLessThan(1e-7);
        }
        // A second view and a horizontal pan can reuse the same arm and hand pose.
        expect(pose).toHaveBeenCalledTimes(3);
        poseCameraMount(mount, null);
        expect(direction(phone).distanceTo(original)).toBeLessThan(1e-7);
        expect(direction(body).distanceTo(facing)).toBeLessThan(1e-7);
        expect(group.worldToLocal(position(aperture)).distanceTo(lens)).toBeLessThan(1e-7);
    } finally {disposeVehicle(asset.scene);}
});

test.each([
    ["mil-mq9", "Sensor turret camera lens 1"],
    ["legacy-mq9-clean", "Camera lens"],
    ["drone-mavic3", "Camera lens", {cameraPitch: 35, cameraYaw: 20}],
    ["heli-cougar", "Optical pupil"],
])("%s rotates only the camera on a banked aircraft and restores its design pose", async (id, name, changes = {}) => {
    const {asset, group, camera} = await model(id, changes);
    try {
        group.rotateZ(0.5);
        group.updateMatrixWorld(true);
        const lens = asset.scene.getObjectByName(name);
        const rest = position(lens), aircraft = asset.scene.matrixWorld.clone();
        const mount = modelCameraMount(asset);
        const pivot = position(mount.anchor);
        expect(position(lens).distanceTo(rest)).toBeLessThan(1e-7);
        for (const target of [[6378136, 2, 1], [6378138, -1, 0]]) {
            camera.lookAt(...target);
            poseCameraMount(mount, camera);
            expect(direction(mount.anchor).distanceTo(direction(camera))).toBeLessThan(1e-6);
            expect(position(mount.anchor).distanceTo(pivot)).toBeLessThan(1e-7);
            expect(position(lens).distanceTo(rest)).toBeGreaterThan(1e-4);
            expect(asset.scene.matrixWorld.equals(aircraft)).toBe(true);
        }
        poseCameraMount(mount, null);
        expect(position(lens).distanceTo(rest)).toBeLessThan(1e-7);
    } finally {disposeVehicle(asset.scene);}
});

test.each(["ground-person-standing", "drone-agras-t50"])("%s has no camera to follow", async id => {
    const {asset} = await model(id);
    try {
        expect(modelCameraMount(asset)).toBeUndefined();
    } finally {disposeVehicle(asset.scene);}
});
