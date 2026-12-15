// A script borrows a registered overlay and track positions for a shot.
// Keep the scene's visible flags, track filters, projection and materials
// intact. All animation is sampled from the screen clock, including seeks.
import {CanvasTexture, DoubleSide, LinearFilter, Mesh, MeshBasicMaterial, SRGBColorSpace} from "three";
import {NodeMan, Sit} from "../Globals";
import {GlobalScene} from "../LocalFrame";
import {MASK_HELPERS} from "../LayerMasks";
import {getPointBelow} from "../threeExt";
import {mapFrame} from "./ScriptCameraEngine";
import {mapVideoFrame, sampleCurve} from "./ScriptMapCommands";
import {drawMapPaths} from "./ScriptMapPaths";
import {snapFrameEdge} from "./ScriptMath";
import {decodedImage, findVideo} from "./ScriptMedia";

const active = (e, t) => t >= e.start - 1e-9 && t < e.start + e.dur - 1e-9;

function findTrack(e) {
    const id = (e.options.raw ? "TrackData_" : "Track_") + e.name;
    const track = NodeMan.get(id, false) || NodeMan.get(e.name, false);
    if (e.options.raw) return track?.getPosition && track?.getTime ? track : null;
    return track?.p ? track : null;
}

// Recorded fixes are indexed by their own timestamps. Using the resampled
// track for these would silently substitute filtered or interpolated data.
export function pathPoints(track, options, scene, ground = getPointBelow) {
    const [start, last] = options.frames ?? [0, scene.frames - 1];
    const end = Math.min(last, scene.frames - 1);
    const points = [];
    const push = (p, frame) => {
        if (!Number.isFinite(p?.lengthSq?.())) return;
        const foot = ground(p);
        if (Number.isFinite(foot?.lengthSq?.())) points.push({p:p.clone(), ground:foot.clone(), frame});
    };
    if (options.raw) {
        const origin = Date.parse(scene.startTime);
        // CNodeTrackFromMISB applies both overrides *in frames*, even when
        // simulation time is running faster or slower than screen time.
        const offset = ((track.timeOffset ?? 0) + (track.getTrackStartTimeOffsetSeconds?.() ?? 0)) * scene.fps;
        const dt = 1000 * (scene.simSpeed || 1) / scene.fps;
        for (let i = 0; i < track.frames; ++i) {
            const frame = snapFrameEdge((track.getTime(i) - origin) / dt - offset);
            if (frame >= start && frame <= end) push(track.getPosition(i), frame);
        }
    } else if (end > start) {
        // Cap the amount of sampling even on a very long sitch.
        const count = Math.min(512, end - start);
        for (let i = 0; i <= count; ++i) {
            const frame = start + (end - start) * i / count;
            push(track.p(frame), frame);
        }
    }
    return points;
}

class MapSurface {
    constructor(event, node, video) {
        this.event = event;
        this.node = node;
        this.video = video;
    }

    build() {
        const {center, altitude} = mapFrame(this.event.name);
        const geometry = this.node.createFlatGeometry(center, altitude);
        // Like a chart annotation the map stays legible above roofs, trees
        // and coarse terrain. Its 3D mesh follows the registered footprint.
        const material = new MeshBasicMaterial({transparent:true, depthTest:false, depthWrite:false,
            toneMapped:false, side:DoubleSide, fog:false});
        this.mesh = new Mesh(geometry, material);
        this.mesh.position.copy(center);
        this.mesh.layers.mask = MASK_HELPERS;
        this.mesh.renderOrder = 10000;
        this.mesh.userData.ignoreContextMenu = true;
        this.mesh.userData.thermal = false;
        GlobalScene.add(this.mesh);
    }

    videoTexture(t) {
        const frame = mapVideoFrame(this.event, t, this.video);
        if (frame === this.lastFrame) return this.texture;
        const image = decodedImage(this.video,frame);
        if (!image) return this.texture;
        if (!this.texture) {
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            this.texture = new CanvasTexture(canvas);
            this.texture.flipY = false;
            this.texture.colorSpace = SRGBColorSpace;
            this.texture.minFilter = LinearFilter;
            this.texture.generateMipmaps = false;
        }
        const canvas = this.texture.image;
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        this.texture.needsUpdate = true;
        this.lastFrame = frame;
        return this.texture;
    }

    update(t) {
        const e = this.event;
        const opacity = active(e, t) ? sampleCurve(e.options.opacity ?? 1, t - e.start, e.dur) : 0;
        if (!opacity) {
            if (this.mesh) this.mesh.visible = false;
            return;
        }
        if (!this.mesh) this.build();
        const texture = this.video ? this.videoTexture(t) : this.node.texture;
        this.mesh.visible = !!texture;
        if (this.mesh.material.map !== texture) {
            this.mesh.material.map = texture;
            this.mesh.material.needsUpdate = true;
        }
        this.mesh.material.opacity = opacity;
    }

    dispose() {
        this.mesh?.removeFromParent();
        this.mesh?.geometry.dispose();
        this.mesh?.material.dispose();
        // The still texture belongs to the editable Ground Overlay.
        this.texture?.dispose();
    }
}

export class ScriptMapLayers {
    constructor(events) {
        this.maps = [];
        this.paths = [];
        this.warnings = [];
        this.sourceMaterials = new Map();
        for (const e of events) {
            const warn = msg => this.warnings.push("line " + e.line + ": " + msg);
            if (e.type === "mapOverlay") {
                const node = NodeMan.get(e.name, false);
                const video = e.options.video && findVideo(e.options.video);
                if (!node?.createFlatGeometry || !mapFrame(e.name)) warn("Ground overlay not found: " + e.name);
                else if (e.options.video && !video) warn("Video not found: " + e.options.video);
                else this.maps.push(new MapSurface(e, node, video));
            } else if (e.type === "trackPath") {
                const track = findTrack(e);
                if (!track) warn("Track not found: " + e.name);
                else this.paths.push({event:e, track});
            }
        }
    }

    update(t) {
        for (const map of this.maps) {
            // A visible editable drape would otherwise show through a fade.
            // Suppress its material only during playback, never during Parse.
            const material = map.node.overlayMaterial;
            if (material && !this.sourceMaterials.has(material)) {
                this.sourceMaterials.set(material, material.visible);
                material.visible = false;
            }
            map.update(t);
        }
    }

    // A map recording need not be the active video or share its clock.
    // Export must not encode a cached neighbour while a seek is pending.
    async prepareFrame(t) {
        for (const map of this.maps) {
            if (!map.video || !active(map.event, t)) continue;
            const frame = mapVideoFrame(map.event, t, map.video);
            if (map.lastFrame === frame) continue;
            if (await map.video.waitForFrame?.(frame) !== false) map.videoTexture(t);
            if (map.lastFrame !== frame) {
                throw new Error("Could not decode " + map.event.options.video + " frame " + frame);
            }
        }
    }

    hasPathsAt(t) {
        return this.paths.some(p => active(p.event, t));
    }

    draw(ctx, w, h, t, rect) {
        if (!rect || !rect.width || !rect.height) return;
        const paths = this.paths.filter(p => active(p.event, t));
        if (!paths.length) return;
        for (const path of paths) {
            path.points ??= pathPoints(path.track, path.event.options, Sit);
        }
        const camera = NodeMan.get("mainView", false)?.camera;
        if (camera) drawMapPaths(ctx, w, h, t, rect, camera, paths);
    }

    dispose() {
        for (const map of this.maps) map.dispose();
        for (const [material, visible] of this.sourceMaterials) material.visible = visible;
        this.sourceMaterials.clear();
    }
}
