import {Globals} from "./Globals";
import {isPowerSupport, powerLayers} from "./PowerObjectLinks";
import {ndcToView, viewToClient, mouseToNDC, setRaycasterFromCamera} from "./ViewUtils";

// Sample neighbouring pixels only for thin supports, only on a context click,
// and only after the pointer itself has missed all selectable geometry.
const diagonals = Math.SQRT2;
const pixelOffsets = [[2,0],[-2,0],[0,2],[0,-2],
    [diagonals,diagonals],[diagonals,-diagonals],[-diagonals,diagonals],[-diagonals,-diagonals]];

// Render-only rotations are undone between frames and Main and Look can use
// different scales for the same group. The move widget also picks its surface.
export function prepareObjectForPick(node, view) {
    if (!node.applyViewScale) return;
    const {rotateY,rotateX,rotateZ} = node.common ?? {};
    const rotate = !node.needsUndo && (node.hasInstanceRotation || rotateY || rotateX || rotateZ);
    if (!rotate && node.baseScale !== undefined && (Globals.objectScaleMain ?? 1) === 1 && node.baseScale === node._viewScale) return;
    const group = node.group, quaternion = group.quaternion.clone(), scale = group.scale.clone(), viewScale = node._viewScale;
    const flock = node.flockEnabled ? node.flock : null;
    const flockScale = flock?.writtenScale;
    node.applyViewScale(view);
    if (rotate) node.rotateForDisplay();
    group.updateWorldMatrix(true,true);
    flock?.preRender(node._viewScale ?? 1);
    return () => {
        group.quaternion.copy(quaternion);
        group.scale.copy(scale);
        node._viewScale = viewScale;
        group.updateWorldMatrix(true,true);
        flock?.preRender(flockScale ?? 1);
    };
}

// Use the same projected disk for drawing and picking. Only consider compact
// objects. A large mesh, terrain tile or support must keep its openings.
function objectRingPicker(view, mouseX, mouseY) {
    const {camera} = view;
    const [left, top] = viewToClient(view, ...ndcToView(view, {x: -1, y: 1}));
    const [right, bottom] = viewToClient(view, ...ndcToView(view, {x: 1, y: -1}));
    const projected = camera.position.clone();
    return object => {
        const sphere = object.geometry?.boundingSphere;
        if (!sphere || !object.isMesh || object.isInstancedMesh || !object.layers.test(camera.layers)) return;
        projected.copy(sphere.center).applyMatrix4(object.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        if (projected.z >= 0) return;
        const scale = camera.isPerspectiveCamera ? -1 / projected.z : 1;
        projected.applyMatrix4(camera.projectionMatrix);
        if (Math.abs(projected.z) > 1) return;
        const x = left + (projected.x + 1) * (right - left) / 2;
        const y = top + (1 - projected.y) * (bottom - top) / 2;
        const offset = Math.hypot(x - mouseX, y - mouseY);
        if (offset > 28) return;
        const pixels = sphere.radius * object.matrixWorld.getMaxScaleOnAxis()
            * scale * camera.projectionMatrix.elements[5] * (bottom - top) / 2;
        const radius = Math.max(11, pixels + 4);
        if (radius > 28 || offset > radius) return;
        const point = sphere.center.clone().applyMatrix4(object.matrixWorld);
        return {object, point, distance: point.distanceTo(camera.position), ring: {x, y, radius, offset}};
    };
}

export function intersectContextObjects(view, mouseX, mouseY, nodeMan, accept) {
    const {camera,raycaster} = view;
    const ndc = mouseToNDC(view,mouseX,mouseY);
    const previousMask = raycaster.layers.mask;
    const restore = [], supportRoots = [], objectRoots = [];
    try {
        // Per-view terrain is hidden between draws. Restore only the clicked
        // pane's tiles while the visibility filter checks hit ancestors.
        if (view.rasterOwner) {
            const terrain = nodeMan.get("TerrainModel", false);
            const raster = terrain?.maps?.[terrain.UI?.mapType]?.map?.raster;
            const group = raster?.views.get(view.rasterOwner)?.group;
            if (group && !group.visible && !terrain.UI.suppressMapImagery()) {
                group.visible = true;
                restore.push(() => { group.visible = false; });
            }
        }
        nodeMan.iterate((id,node) => {
            if (!node.group?.visible || !node.applyViewScale) return;
            if (isPowerSupport(node) && node.model) supportRoots.push(node.model);
            else objectRoots.push(node.group);
            const undo = prepareObjectForPick(node,view);
            if (undo) restore.push(undo);
        });
        for (const layer of powerLayers(nodeMan)) if (layer.visible) {
            layer.display.setView(camera,view.heightPx);
            supportRoots.push(layer.display.group);
        }
        raycaster.layers.mask = camera.layers.mask;
        setRaycasterFromCamera(raycaster,ndc,camera);
        const hits = raycaster.intersectObjects(view.scene.children,true).filter(accept);
        const exact = hits.filter(hit => !hit.supportPickMargin);
        const direct = exact.find(hit => view.findObjectID(hit.object));
        if (direct) {
            if (direct.instanceId === undefined) {
                direct.ring = objectRingPicker(view, mouseX, mouseY)(direct.object)?.ring;
            }
            return exact;
        }

        // A direct hit wins. Next pick the nearest visible ring before
        // considering a track, even when approaching from outside the ring.
        if (objectRoots.length) {
            const pick = objectRingPicker(view, mouseX, mouseY);
            let best;
            const consider = object => {
                const hit = pick(object);
                if (!hit || !view.findObjectID(object) || !accept(hit)) return;
                if (!best || hit.ring.offset < best.ring.offset
                    || (hit.ring.offset === best.ring.offset && hit.distance < best.distance)) best = hit;
            };
            for (const root of objectRoots) root.traverseVisible(consider);
            if (best) return [best, ...exact];
        }
        if (!supportRoots.length) return exact;

        // Ground in front of a support still blocks the near miss. Large empty
        // spaces between legs, and between a guy wire and the mast, stay open.
        const groundDistance = exact.find(hit => hit.object.isMesh)?.distance ?? Infinity;
        let nearest = hits.find(hit => hit.supportPickMargin && hit.distance <= groundDistance);
        if (!nearest) {
            const meshes = [];
            for (const root of supportRoots) root.traverseVisible(o => {if (o.isMesh) meshes.push(o);});
            for (const [dx,dy] of pixelOffsets) {
                const sample = mouseToNDC(view,mouseX+dx,mouseY+dy);
                if (Math.abs(sample.x)>1 || Math.abs(sample.y)>1) continue;
                setRaycasterFromCamera(raycaster,sample,camera);
                const hit = raycaster.intersectObjects(meshes,false).find(h =>
                    !h.supportPickMargin && h.distance <= groundDistance && accept(h));
                if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit;
            }
        }
        return nearest ? [nearest,...exact] : exact;
    } finally {
        for (const undo of restore.reverse()) undo();
        setRaycasterFromCamera(raycaster,ndc,camera);
        raycaster.layers.mask = previousMask;
    }
}
