import {Group, Quaternion, Vector3} from "three";
import {getLocalUpVector} from "./SphericalMath";
import {phoneOrientation} from "./PhoneOrientation";
import {mq9CameraGimbal} from "./procedural/MQ9Camera";

// Keep the aperture at the design offset, independent of where the operator
// turns. Work inside the design's scale group, in the rig's own metres.
function operatorMount(rig) {
    const {body, phone, aperture} = rig;
    const lens = aperture.position.clone().applyQuaternion(phone.quaternion).add(phone.position);
    const rest = body.position.clone(), pivot = lens.clone().add(rest);
    let last;
    return {
        anchor: aperture,
        aim(camera) {
            if (!camera) {
                body.position.copy(rest);
                body.quaternion.identity();
                rig.pose();
                last = undefined;
                return;
            }
            const parent = body.parent;
            const up = getLocalUpVector(parent.getWorldPosition(new Vector3()));
            const {body: heading, relative} = phoneOrientation(camera.getWorldQuaternion(new Quaternion()), up);
            // Panning only turns the operator. Skin the hands, arms and head
            // once when the phone's tilt or roll changes, even with many views.
            if (!last || Math.abs(relative.dot(last)) < 1 - 1e-12) {
                rig.pose({lens, orientation: relative});
                last = relative;
            }
            body.quaternion.copy(parent.getWorldQuaternion(new Quaternion()).invert()).multiply(heading);
            body.position.copy(pivot).sub(lens.clone().applyQuaternion(body.quaternion));
            body.updateMatrixWorld(true);
        }
    };
}

function gimbalMount(anchor, yaw = anchor) {
    const rest = anchor.rotation.clone(), yawRest = yaw.rotation.clone();
    return {
        anchor,
        followByDefault: !!yaw.userData.followLookCamera,
        aim(camera) {
            if (!camera) {
                yaw.rotation.copy(yawRest);
                anchor.rotation.copy(rest);
            } else {
                // Cancel the aircraft's track attitude, banking and instance rotation.
                const d = camera.getWorldDirection(new Vector3()).transformDirection(yaw.parent.matrixWorld.clone().invert());
                const az = Math.atan2(d.x, d.z), pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z));
                if (yaw === anchor) anchor.rotation.set(pitch, az, 0, "YXZ");
                else {
                    yaw.rotation.y = az;
                    anchor.rotation.x = pitch;
                }
            }
            yaw.updateMatrixWorld(true);
        }
    };
}

// The aircraft builders put the housing and windows side by side. Add a
// pivot only to the display model, leaving the fixed fairing on the airframe.
function turretPivot(housing, windows) {
    const pivot = new Group();
    pivot.name = "Camera gimbal";
    pivot.position.copy(housing.position);
    housing.parent.add(pivot);
    for (const part of [housing, ...windows]) {
        part.position.sub(pivot.position);
        pivot.add(part);
    }
    return pivot;
}

export function modelCameraMount(asset, recipe = asset.recipe, file) {
    const {rig, scene} = asset;
    if (/^(?:data\/)?models\/MQ9(?:-clean)?\.glb$/.test(file)) {
        const pivot = mq9CameraGimbal(scene);
        return pivot ? gimbalMount(pivot) : undefined;
    }
    if (rig?.phone) return rig.phone.visible ? operatorMount(rig) : undefined;
    if (!recipe) return;
    if (recipe.parameters.groundKind === "person") {
        // A frozen GLB retains the named aperture, but has no joints to pose.
        const anchor = recipe.parameters.holdingPhone && scene.getObjectByName("Phone")?.getObjectByName("Lens");
        return anchor ? {anchor} : undefined;
    }
    // GLTFLoader replaces spaces with underscores but preserves the original
    // names in userData. Limit matching to the parts of known designs.
    const parts = new Map();
    scene.traverse(part => parts.set(part.userData.name ?? part.name, part));
    const gimbal = parts.get("Camera gimbal");
    if (gimbal) return gimbalMount(gimbal);
    const yaw = parts.get("Camera azimuth"), pitch = parts.get("Camera elevation");
    if (yaw && pitch) return gimbalMount(pitch, yaw);
    for (const [name, housing] of parts) {
        if (!/\b(sensor|sight)\b/i.test(name) && name !== "Camera housing") continue;
        const windows = [1,2,3].map(i => parts.get(name + " camera lens " + i));
        if (name === "Camera housing") windows.push(parts.get("Camera lens"));
        if (name === "Sensor turret") windows.push(parts.get("Sensor glazing"));
        const lenses = windows.filter(part => part && part.parent === housing.parent);
        if (lenses.length) return gimbalMount(turretPivot(housing, lenses));
    }
}

export function poseCameraMount(mount, camera) {
    if (!mount.aim || (!camera && !mount.posed)) return;
    mount.aim(camera);
    mount.posed = !!camera;
}
