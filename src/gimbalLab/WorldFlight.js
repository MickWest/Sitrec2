import {
    BufferGeometry,
    DoubleSide,
    Float32BufferAttribute,
    Group,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Quaternion,
    Vector3,
} from "three";
import { MAIN } from "../LayerMasks";

const mix = (a, b, t) => a + (b - a) * t;
function ease(t, a, b) {
    const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
}

// Time is the clip clock. There is no accumulated camera state, so seeking
// and frame-by-frame export take the same route as normal playback.
export function tourPose(seconds, sectionDistance) {
    // Orbit about the intersection with the bank. First resolve the depth
    // along the rays, then widen until the target and observer enter frame.
    const leave = Math.pow(ease(seconds, 1.7, 10.4), 1.45);
    const bankView = ease(seconds, 5.5, 10.5);
    const wide = ease(seconds, 9.5, 16.5);
    const clouds = ease(seconds, 19.5, 25.2);
    const finish = ease(seconds, 29.7, 34);
    const close = clouds * (1 - finish);
    const range = mix(mix(sectionDistance, 518000, wide), 53000, close);
    const opening = ease(seconds, 1, 10.85);
    const startWidth = 2 * sectionDistance * Math.tan((0.175 * Math.PI) / 180);
    const meters = mix(mix(startWidth * Math.pow(134000 / startWidth, opening), 376000, wide), 38600, close);
    return {
        range,
        meters,
        leave,
        wide,
        close,
        bankView,
        yaw: -0.22 + 0.52 * wide - 0.48 * clouds + 0.18 * finish,
        tilt: 0.95 + 0.31 * wide + 0.26 * close,
        reveal: ease(seconds, 4.6, 6.6),
        section: ease(seconds, 1.2, 2.5),
        caption:
            seconds >= 2.6 && seconds < 5.5
                ? "Gold outline · Look field at 235 km"
                : seconds >= 5.5 && seconds < 10.5
                  ? "Look rays through the 3D bank"
                  : "",
    };
}

// A scale-independent, banked aircraft marker. Its nose and wings follow
// the airframe axes, independently of the velocity over the ground.
function makeAircraft() {
    const aircraft = new Group();
    function faces(color, triangles) {
        const g = new BufferGeometry();
        g.setAttribute("position", new Float32BufferAttribute(triangles.flat(2), 3));
        const mesh = new Mesh(
            g,
            new MeshBasicMaterial({ color, side: DoubleSide, transparent: true, depthWrite: false, depthTest: false }),
        );
        mesh.layers.set(MAIN);
        mesh.renderOrder = 406 + aircraft.children.length;
        aircraft.add(mesh);
    }
    for (const s of [-1, 1]) {
        const nose = [0, 0.56, 0],
            tail = [s * 0.105, -0.43, 0],
            spine = [0, 0.1, 0.095],
            side = [s * 0.105, 0.1, 0];
        faces(s > 0 ? 0x24b9d7 : 0x78ecff, [
            [nose, side, spine],
            [spine, side, tail],
            [spine, tail, [0, -0.43, 0.05]],
            [side, [s * 0.39, -0.16, 0], [s * 0.38, -0.26, 0]],
            [side, [s * 0.38, -0.26, 0], tail],
            [
                [s * 0.07, -0.26, 0.01],
                [s * 0.24, -0.44, 0.01],
                [s * 0.075, -0.46, 0.01],
            ],
        ]);
        faces(0x00829e, [
            [
                [s * 0.068, -0.22, 0.02],
                [s * 0.1, -0.46, 0.03],
                [s * 0.145, -0.44, 0.18],
            ],
            [
                [s * 0.068, -0.22, 0.02],
                [s * 0.145, -0.44, 0.18],
                [s * 0.121, -0.33, 0.18],
            ],
        ]);
        faces(0x083a55, [
            [
                [0, 0.39, 0.04],
                [s * 0.045, 0.21, 0.09],
                [0, 0.09, 0.1],
            ],
        ]);
    }
    return aircraft;
}

export function createTour({ main, root, video, vector, lookCamera, helpers = [] }) {
    const previousHelpers = helpers.map((n) => [n, n.visible]);
    for (const [node] of previousHelpers) node.show(false);
    const aircraft = makeAircraft();
    aircraft.name = "Gimbal platform heading";
    root.add(aircraft);
    const camera = main.camera;
    const before = {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        up: camera.up.clone(),
        fov: camera.fov,
        zoom: camera.zoom,
        target: main.controls.target.clone(),
    };
    const inset = document.createElement("canvas");
    inset.width = inset.height = 428;
    inset.style.cssText =
        "position:absolute;right:12px;bottom:14px;width:min(24%,245px);height:auto;pointer-events:none;z-index:6;border:1px solid #aad3df";
    const key = document.createElement("div");
    key.hidden = true;
    key.style.cssText =
        "position:absolute;left:2%;bottom:12px;color:#ffce76;background:#071623dd;font:13px system-ui;padding:5px 8px;pointer-events:none;z-index:6";
    main.div.append(key);
    const ctx = inset.getContext("2d");
    main.div.append(inset);
    const east = vector([1, 0, 0]),
        north = vector([0, 1, 0]),
        up = vector([0, 0, 1]);
    const along = vector([-Math.sin((4.2 * Math.PI) / 180), -Math.cos((4.2 * Math.PI) / 180), 0]);
    const horizontal = (theta) => east.clone().multiplyScalar(Math.sin(theta)).addScaledVector(north, Math.cos(theta));
    const basis = (x, y, z) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
    const charts = routeInsets(main, east, north);
    function position({ i, jet, flight, bank, section, sectionDistance, markers, jetPath, targetPath }) {
        const g = flight[i],
            pose = tourPose(g.t, sectionDistance);
        const { range, leave, wide, close, tilt, yaw } = pose;
        const axis = horizontal((184.2 * Math.PI) / 180 + yaw);
        const right = axis.clone().cross(up).normalize();
        const forward = axis.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(up, -Math.sin(tilt));
        const vertical = right.clone().cross(forward);
        // At departure this identity puts the camera precisely back at
        // the moving Look eye. Keep the section at the same screen center
        // through the turn from the optical to the geographic view.
        const aim = lookCamera
            .getWorldDirection(new Vector3())
            .multiplyScalar(sectionDistance)
            .add(lookCamera.position);
        aim.lerp(section, leave).lerp(bank, pose.bankView);
        const midpoint = jet.clone().addScaledVector(along, 136000);
        aim.lerp(midpoint, wide * (1 - close));
        key.hidden = !pose.caption;
        if (key.textContent !== pose.caption) key.textContent = pose.caption;
        charts.draw(i, g.t, jetPath, targetPath, g.heading);
        const rear = forward.clone().negate();
        camera.quaternion.copy(lookCamera.quaternion).slerp(basis(right, vertical, rear), leave);
        camera.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
        const back = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
        camera.position.copy(aim).addScaledVector(back, range);
        // Both the export and the optical camera use a centered square.
        // In a narrow pane the horizontal extent is the limiting dimension.
        camera.fov = (360 / Math.PI) * Math.atan(pose.meters / (2 * range * Math.min(1, camera.aspect)));
        camera.zoom = 1;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        main.controls.target.copy(aim);
        // A real airframe would be smaller than one pixel in the wide shot.
        const nose = horizontal(g.heading).multiplyScalar(Math.cos(g.pitch)).addScaledVector(up, Math.sin(g.pitch));
        const wing = nose.clone().cross(up).normalize().applyAxisAngle(nose, -g.b);
        aircraft.position.copy(jet);
        aircraft.quaternion.copy(basis(wing, nose, wing.clone().cross(nose)));

        aircraft.scale.setScalar(Math.max(1, pose.meters * 0.034));
        aircraft.visible = pose.reveal > 0.01;
        for (const m of aircraft.children) m.material.opacity = pose.reveal;
        for (const obj of markers) obj.visible = pose.reveal > 0.01;
        const img = video.videoData?.getImageNoPurge?.(i);
        if (img) {
            ctx.drawImage(img, 0, 0, 428, 428);
            ctx.fillStyle = "#071623dd";
            ctx.fillRect(0, 0, 212, 39);
            ctx.fillStyle = "#e8f6ff";
            ctx.font = "600 23px system-ui";
            ctx.fillText("NAVY   ·   " + i, 10, 28);
            inset.hidden = false;
        } else {
            inset.hidden = true;
            video.videoData?.getImage?.(i);
        }
        return pose;
    }
    return {
        position,
        charts: charts.sheet,
        dispose() {
            for (const [node, shown] of previousHelpers) node.show(shown);
            inset.remove();
            charts.sheet.remove();
            key.remove();
            aircraft.removeFromParent();
            for (const m of aircraft.children) {
                m.geometry.dispose();
                m.material.dispose();
            }
            camera.position.copy(before.position);
            camera.quaternion.copy(before.quaternion);
            camera.up.copy(before.up);
            camera.zoom = before.zoom;
            camera.fov = before.fov;
            main.controls.target.copy(before.target);
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld(true);
        },
    };
}

// Two local plan views keep the kilometre-scale turns readable when the
// World camera spans hundreds of kilometres. Both use the World paths.
function routeInsets(main, east, north) {
    const sheet = document.createElement("canvas");
    sheet.width = 480;
    sheet.height = 900;
    sheet.style.cssText =
        "position:absolute;top:2%;left:2%;width:min(23%,24vh);height:auto;pointer-events:none;z-index:6";
    main.div.append(sheet);
    const c = sheet.getContext("2d");
    const right = east.clone().negate();
    const chartUp = north.clone().negate();
    let cached, paths;
    function chart(track) {
        const pts = track.map((v) => {
            const d = v.clone().sub(track[0]);
            return [right.dot(d), -chartUp.dot(d)];
        });
        const x = pts.map((v) => v[0]),
            y = pts.map((v) => v[1]);
        const cx = (Math.max(...x) + Math.min(...x)) / 2,
            cy = (Math.max(...y) + Math.min(...y)) / 2;
        const scale = Math.min(
            378 / Math.max(1, Math.max(...x) - Math.min(...x)),
            254 / Math.max(1, Math.max(...y) - Math.min(...y)),
            0.11,
        );
        return { xy: pts.map(([u, v]) => [240 + (u - cx) * scale, 225 + (v - cy) * scale]), scale };
    }
    function draw(i, t, jetPath, targetPath, heading) {
        if (cached !== jetPath) {
            paths = [chart(jetPath), chart(targetPath)];
            cached = jetPath;
        }
        c.clearRect(0, 0, 480, 900);
        c.globalAlpha = ease(t, 9, 12);
        if (!c.globalAlpha) return;
        for (let j = 0; j < 2; j++) {
            const { xy, scale } = paths[j];
            const tint = j ? "#ff88b7" : "#63e9ff";
            c.save();
            c.translate(0, j * 459);
            c.fillStyle = "#071826ea";
            c.fillRect(0, 0, 480, 438);
            c.strokeStyle = "#406274";
            c.lineWidth = 2;
            c.strokeRect(1, 1, 478, 436);
            c.fillStyle = tint;
            c.font = "650 36px system-ui";
            c.fillText(j ? "Target path" : "Platform turn", 24, 54);
            const line = (end) => {
                c.beginPath();
                c.moveTo(...xy[0]);
                for (let k = 1; k <= end; k++) c.lineTo(...xy[k]);
                c.stroke();
            };
            c.strokeStyle = "#7891a6";
            c.setLineDash([10, 9]);
            c.lineWidth = 5;
            line(xy.length - 1);
            c.setLineDash([]);
            c.strokeStyle = tint;
            c.lineWidth = 6;
            line(i);
            const pos = xy[i];
            c.fillStyle = tint;
            if (j) {
                c.beginPath();
                c.arc(...pos, 12, 0, Math.PI * 2);
                c.fill();
            } else {
                c.save();
                c.translate(...pos);
                c.rotate(heading - Math.PI);
                c.beginPath();
                c.moveTo(0, -25);
                c.lineTo(18, 19);
                c.lineTo(0, 10);
                c.lineTo(-18, 19);
                c.closePath();
                c.fill();
                c.restore();
            }
            c.fillStyle = "#c2d7e1";
            c.fillRect(24, 395, 1000 * scale, 4);
            c.font = "500 29px system-ui";
            c.fillText("1 km", 38 + 1000 * scale, 406);
            c.fillText("S up", 377, 406);
            c.restore();
        }
    }
    return { sheet, draw };
}
