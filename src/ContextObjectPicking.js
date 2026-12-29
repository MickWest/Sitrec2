import {Globals} from "./Globals";
import {isPowerSupport, powerLayers} from "./PowerObjectLinks";
import {viewToClient, mouseToNDC, setRaycasterFromCamera} from "./ViewUtils";
import {intersectDisplayed} from "./raycastGround";

// Sample neighbouring pixels only for thin supports,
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

// The canvas is the displayed image, including any letterboxing or CSS scale.
// Read the layout once for a whole pick, even when there are thousands of points.
export function pickClientRect(view) {
    const rect = (view.canvas ?? view.div)?.getBoundingClientRect();
    if (rect?.width > 0 && rect?.height > 0) return rect;
    const [left, top] = viewToClient(view, 0, 0);
    return {left, top, width: view.widthPx, height: view.heightPx};
}

// Use the same projected disk for drawing and picking. Only consider compact
// objects. A large mesh, terrain tile or support must keep its openings.
function objectRingPicker(view, mouseX, mouseY, rect) {
    const {camera} = view;
    const {left, top, width, height} = rect;
    const projected = camera.position.clone();
    return object => {
        const sphere = object.geometry?.boundingSphere;
        if (!sphere || !object.isMesh || object.isInstancedMesh || !object.layers.test(camera.layers)) return;
        projected.copy(sphere.center).applyMatrix4(object.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
        if (projected.z >= 0) return;
        const scale = camera.projectionMatrix.elements[15] === 1 ? 1 : -1 / projected.z;
        projected.applyMatrix4(camera.projectionMatrix);
        if (Math.abs(projected.z) > 1) return;
        const x = left + (projected.x + 1) * width / 2;
        const y = top + (1 - projected.y) * height / 2;
        const offset = Math.hypot(x - mouseX, y - mouseY);
        if (offset > 28) return;
        const pixels = sphere.radius * object.matrixWorld.getMaxScaleOnAxis()
            * scale * Math.abs(camera.projectionMatrix.elements[5]) * height / 2;
        const radius = Math.max(11, pixels + 4);
        if (radius > 28 || offset > radius) return;
        const point = sphere.center.clone().applyMatrix4(object.matrixWorld);
        return {object, point, distance: point.distanceTo(camera.position), ring: {x, y, radius, offset}};
    };
}

export function intersectContextObjects(view, mouseX, mouseY, nodeMan, accept,
    {rect = pickClientRect(view), includeGround = true} = {}) {
    const {camera,raycaster} = view;
    const ndc = mouseToNDC(view,mouseX,mouseY);
    const previousMask = raycaster.layers.mask;
    const restore = [], supportRoots = [], objectRoots = [];
    try {
        nodeMan.iterate((id,node) => {
            if (!node.group?.visible) return;
            if (!node.applyViewScale) {
                if (node.solidMesh || (node.showCap && node.trackWall)) objectRoots.push(node.group);
                return;
            }
            if (isPowerSupport(node) && node.model) supportRoots.push(node.model);
            else objectRoots.push(node.group);
            const undo = prepareObjectForPick(node,view);
            if (undo) restore.push(undo);
        });
        for (const layer of powerLayers(nodeMan)) if (layer.visible) {
            layer.display.setView(camera,view.heightPx);
            supportRoots.push(layer.display.group);
        }
        // Hover and navigation only need selectable objects. Skip the tile
        // trees unless thin supports need the surface to reject a near miss.
        const needSurface = includeGround || supportRoots.length > 0;
        const terrain = (!needSurface || view.rasterOwner) && nodeMan.get("TerrainModel", false);
        const tiles = !needSurface && nodeMan.get("buildings3DTiles", false)?.group;
        if (needSurface && view.rasterOwner) {
            const raster = terrain?.maps?.[terrain.UI?.mapType]?.map?.raster;
            const group = raster?.views.get(view.rasterOwner)?.group;
            if (group && !group.visible && !terrain.UI.suppressMapImagery()) {
                group.visible = true;
                restore.push(() => { group.visible = false; });
            }
        }
        raycaster.layers.mask = camera.layers.mask;
        setRaycasterFromCamera(raycaster,ndc,camera);
        // Prune guides and helper lines before raycasting. In particular, a track
        // has its own screen-space test and does not need a second Line2 raycast.
        const hits = intersectDisplayed(view.scene, raycaster, obj => obj.userData?.ignoreContextMenu
            || (!needSurface && (obj === tiles || obj === terrain?.group))).filter(accept);
        const exact = hits.filter(hit => !hit.supportPickMargin);
        const direct = exact.find(hit => view.findObjectID(hit.object));
        if (direct) {
            if (direct.instanceId === undefined) {
                direct.ring = objectRingPicker(view, mouseX, mouseY, rect)(direct.object)?.ring;
            }
            return exact;
        }

        // A direct hit wins. Next pick the nearest visible ring before
        // considering a track, even when approaching from outside the ring.
        if (objectRoots.length) {
            const pick = objectRingPicker(view, mouseX, mouseY, rect);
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
