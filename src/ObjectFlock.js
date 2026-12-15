// ObjectFlock.js - draws a CNode3DObject as a flock of birds.
//
// FlockModel.js says where each bird is relative to the flock. This file turns that
// into the world: it takes the path from the object's track, works out which way the
// formation faces, points and banks each bird along its own motion, and draws them
// all as instances of the object's own geometry or model.
//
// THE FLOCK'S GROUP IS A CHILD OF THE OBJECT'S GROUP, WITH THE PARENT'S ROTATION AND
// SCALE CANCELLED. A child, because everything that acts on the object then acts on the
// flock with no code here: show/hide, the per-view hiding in CustomSupport, layer masks,
// shadow flags, the environment map hiding the object from its own reflection, and a
// click on a bird selecting the object. Cancelled, because that group is scaled (size,
// model length, Main View Scale) and rolled (banking, the rotateX/Y/Z fix-ups), and
// both would otherwise be applied to the SPACING of the flock as well as to each bird.
// What is left is the object's position and nothing else: see syncTransform().
//
// WHY THAT MATTERS FOR PRECISION. The world frame is ECEF, some 6.4 million meters from
// the origin, where a 32-bit float moves in steps of half a meter. The group's matrix
// is held in double precision; the instance matrices, which ARE 32-bit, only ever hold
// a bird's offset from it - tens of meters, exact to microns.

import {allowAnimationProperties} from "./timeline/AnimationControls";
import {DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3} from "three";
import {Globals, markShadowCastersDirty, setRenderOne, Sit} from "./Globals";
import {getLocalNorthVector, getLocalUpVector} from "./SphericalMath";
import {patchMaterialForLinearOutput} from "./threeExt";
import {FLOCK_FORMATIONS, FLOCK_SPECIES, flockDefaults, FlockModel} from "./FlockModel";
import {InstancedSkinnedMesh} from "./rendering/InstancedSkinnedMesh";
import {runMurmurationHere} from "./MurmurationSim";
import {t} from "./i18n";

// A murmuration is simulated (MurmurationSim.js), which for a flock of thousands over a
// minute of sitch is seconds of work: it is done in a worker, so the page does not freeze.
function runMurmurationInWorker(params, onChunk) {
    if (typeof Worker === "undefined") return runMurmurationHere(params, onChunk);
    const worker = new Worker(new URL("./workers/MurmurationWorker.js", import.meta.url));
    worker.onmessage = (event) => {
        const message = event.data;
        if (message.done) worker.terminate();
        else onChunk(message.first, message.chunk, message.info);
    };
    // Its script may not load at all: a rebuild deletes the old one from under an open tab.
    worker.onerror = (event) => {
        console.error("Murmuration worker failed:", event.message ?? event.type);
        worker.terminate();
        onChunk(null);
    };
    worker.postMessage({params});
    return () => worker.terminate();
}

// key, min, max, step. Labels and tooltips are nodes3dObject.flock.<key> in the locale.
const flockSliders = [
    ["count", 1, 500, 1],
    ["vNess", 0, 1, 0.01],
    ["vAngle", 10, 180, 1],
    ["asymmetry", -1, 1, 0.01],
    ["shapeDrift", 0, 1, 0.01],
    ["groupSize", 2, 100, 1],
    ["frontDepth", 0.05, 1, 0.01],
    ["elongation", 1, 5, 0.1],
    ["longAxis", 0, 180, 1],
    ["spacing", 0.2, 50, 0.1],
    ["looseness", 0, 2, 0.01],
    ["snaking", 0, 5, 0.01],
    ["wanderPeriod", 0.5, 30, 0.1],
    ["verticalSpread", 0, 1, 0.01],
    ["placeChange", 0, 300, 1],
    ["wheeling", 0, 500, 0.5],
    ["wheelPeriod", 2, 120, 0.5],
    ["turnLag", 0, 60, 0.5],
    ["murmurationSpeed", 3, 25, 0.1],
    ["roostRadius", 20, 1000, 1],
    ["seed", 1, 1000, 1],
];

// Which formations each control means anything in. A control not listed here
// applies to them all.
const LINE_FORMATIONS = ["V", "Echelon", "Line Astern", "Line Abreast"];
const sliderFormations = {
    vNess: LINE_FORMATIONS,
    groupSize: LINE_FORMATIONS,
    snaking: LINE_FORMATIONS,
    vAngle: ["V", "Echelon"],
    asymmetry: ["V", "Echelon"],
    shapeDrift: ["V", "Echelon"],
    frontDepth: ["Irregular Front"],
    elongation: ["Cluster"],
    longAxis: ["Cluster"],
    murmurationSpeed: ["Murmuration"],
    roostRadius: ["Murmuration"],
};

// A murmuration flies itself, so of the rest only these mean anything for it.
const MURMURATION_CONTROLS = ["species", "formation", "count", "spacing", "murmurationSpeed", "roostRadius", "seed"];

// Velocity and acceleration come from positions this far either side of now.
// Shorter, and a track sampled once a frame gives a spiky second difference.
const DERIVATIVE_SECONDS = 0.25;
const MAX_BANK = Math.PI / 3;
const GRAVITY = 9.81;
// A bird flies forward. Where the path gives it no speed to speak of (an object at a fixed
// point, or a very slow track), its small wander would otherwise BE its velocity, and its
// nose would swing right round the compass. It is given at least this much airspeed along
// the way the flock is going, so that its nose only ever moves a little off that.
const MIN_AIRSPEED = 3;         // m/s
const MIRROR_X = new Matrix4().makeScale(-1, 1, 1);
const CRUISE_CHORDS = 16;
// A custom object can have moving parts: the wings of a bird, a propeller. The flock shows
// this many moments of that motion at one time, this far apart, and each bird has one of
// them. So the birds of a flock do not all beat their wings together.
const MOTION_MOMENTS = 12;
const MOTION_STEP_SECONDS = 0.37;
const momentOf = (bird) => (Math.imul(bird + 1, 0x9E3779B1) >>> 20) % MOTION_MOMENTS;

export class ObjectFlock {
    constructor(owner, savedParams = {}) {
        this.owner = owner;
        this.params = {...flockDefaults, ...savedParams};
        this.model = new FlockModel(this.params, {
            murmurationRunner: runMurmurationInWorker,
            onMurmurationProgress: (fraction) => {
                this.showProgress(fraction);
                this.posesDirty = true;
                setRenderOne(true);
            },
        });
        this.enabled = false;

        this.group = new Group();
        this.group.name = owner.id + "_flock";
        this.group.visible = false;
        this.group.matrixAutoUpdate = false;        // set by syncTransform(), not from position
        owner.group.add(this.group);

        this.parts = [];
        this.partsByMoment = [];
        this.momentCounts = new Uint32Array(MOTION_MOMENTS);
        this.partsMoving = null;
        this.capacity = 0;
        this.poseCount = 0;
        this.positions = new Float64Array(0);       // meters from this.group, world axes
        this.quaternions = new Float64Array(0);
        this.offsets = [new Float64Array(0), new Float64Array(0), new Float64Array(0)];
        this.writtenScale = undefined;
        this.posesDirty = true;
        this.lastChecksum = undefined;

        // Scratch, so that a frame of 5000 birds allocates nothing.
        this.frames = [0, 1, 2].map(() => ({
            center: new Vector3(), forward: new Vector3(), right: new Vector3(),
        }));
        this.up = new Vector3();
        this.scratch = {
            a: new Vector3(), b: new Vector3(), c: new Vector3(), wheel: [0, 0, 0],
            x: new Vector3(), y: new Vector3(), z: new Vector3(),
            basis: new Matrix4(), bird: new Matrix4(), instance: new Matrix4(), world: new Matrix4(),
            quaternion: new Quaternion(), userRotation: new Quaternion(), axis: new Quaternion(),
            position: new Vector3(), scale: new Vector3(),
        };
    }

    // ---- the parameter folder ------------------------------------------------

    buildGUI(parentGui, afterName) {
        this.folder = parentGui.addFolder(t("nodes3dObject.flock.folder")).close()
            .tooltip(t("nodes3dObject.flock.folderTooltip"));
        this.folder.moveAfter(afterName);
        this.controllers = {};

        const changed = () => {
            // A species is a starting point. Once a control has been moved off what the
            // species set, the flock is the user's own.
            const species = FLOCK_SPECIES[this.params.species];
            if (species && Object.entries(species.params).some(([key, value]) => this.params[key] !== value)) {
                this.params.species = "Custom";
            }
            this.model.setParams(this.params);
            this.syncControllers();
            if (this.model.count > this.capacity) this.rebuildMeshes();
            setRenderOne(true);
        };

        allowAnimationProperties(this.params, "formation", "vNess", "vAngle", "asymmetry", "shapeDrift", "groupSize",
            "spacing", "looseness", "snaking", "wanderPeriod", "verticalSpread", "placeChange", "wheeling",
            "wheelPeriod", "turnLag");
        this.controllers.species = this.folder.add(this.params, "species", ["Custom", ...Object.keys(FLOCK_SPECIES)])
            .name(t("nodes3dObject.flock.species.label"))
            .listen().onChange((name) => {
                if (FLOCK_SPECIES[name]) Object.assign(this.params, FLOCK_SPECIES[name].params);
                changed();
            });

        this.controllers.formation = this.folder.add(this.params, "formation", FLOCK_FORMATIONS)
            .name(t("nodes3dObject.flock.formation.label"))
            .tooltip(t("nodes3dObject.flock.formation.tooltip"))
            .listen().onChange(changed);

        for (const [key, min, max, step] of flockSliders) {
            this.controllers[key] = this.folder.add(this.params, key, min, max, step)
                .name(t(`nodes3dObject.flock.${key}.label`))
                .tooltip(t(`nodes3dObject.flock.${key}.tooltip`))
                .listen().onChange(changed);
        }
        // Push against the top of the slider and the range doubles, so a flock of
        // thousands is reachable without making six birds hard to set.
        this.controllers.count.elastic(100, 100000, true);
        this.controllers.formation.moveToFirst();
        this.controllers.count.moveToFirst();
        this.controllers.species.moveToFirst();

        this.syncControllers();
        this.folder.show(this.enabled);
    }

    syncControllers() {
        if (!this.controllers) return;
        // The species cannot set the size of a bird or the speed of the flock, so its
        // tooltip says what they should be.
        const about = FLOCK_SPECIES[this.params.species]?.about;
        this.controllers.species.tooltip(t("nodes3dObject.flock.species.tooltip") + (about ? " " + about : ""));
        const formation = this.params.formation;
        for (const [key, controller] of Object.entries(this.controllers)) {
            if (formation === "Murmuration") controller.show(MURMURATION_CONTROLS.includes(key));
            else controller.show(!sliderFormations[key] || sliderFormations[key].includes(formation));
        }
        this.showProgress(this.model.progress);
    }

    // A murmuration is worked out a piece at a time; the folder says how far it has got.
    showProgress(fraction) {
        if (!this.folder) return;
        const title = t("nodes3dObject.flock.folder");
        if (this.model.failed) {
            this.folder.title(`${title} (${t("nodes3dObject.flock.failed")})`);
        } else if (this.model.running && fraction < 1) {
            this.folder.title(`${title} (${t("nodes3dObject.flock.simulating", {percent: Math.floor(100 * fraction)})})`);
        } else {
            this.folder.title(title);
        }
    }

    setEnabled(enabled, openFolder = false) {
        this.enabled = !!enabled;
        // A murmuration being worked out for a flock no longer shown is wasted work. It is
        // started again when the flock is.
        if (!this.enabled) {
            this.model.dispose();
            this.showProgress(1);
        }
        this.folder?.show(this.enabled);
        if (this.enabled && openFolder) this.folder?.open();
        this.rebuildMeshes();
        this.posesDirty = true;
    }

    serialize() {
        return {...this.params};
    }

    isDefault() {
        return Object.keys(flockDefaults).every(key => this.params[key] === flockDefaults[key]);
    }

    deserialize(savedParams = {}) {
        Object.assign(this.params, flockDefaults, savedParams);
        this.model.setParams(this.params);
        this.syncControllers();
    }

    // ---- the meshes ------------------------------------------------------------

    // Called whenever the object rebuilds its geometry, material or model: the
    // instanced meshes share those, so they have to be remade with them.
    rebuildMeshes() {
        this.disposeMeshes();
        const owner = this.owner;

        this.group.visible = this.enabled;
        this.showSingleObject(true);
        if (!this.enabled) return;

        const count = this.model.count;
        this.capacity = 1;
        while (this.capacity < count) this.capacity *= 2;
        this.momentCounts.fill(0);
        for (let i = 0; i < this.capacity; i++) this.momentCounts[momentOf(i)]++;

        if (owner.modelOrGeometry === "model") {
            if (owner.model) {
                // Each mesh of the model becomes one instanced mesh, placed where it sits
                // within the model. `relative` takes it from the object's group to there.
                owner.group.updateMatrixWorld(true);
                owner.updateModelSkinning?.();
                const groupInverse = new Matrix4().copy(owner.group.matrixWorld).invert();
                owner.model.traverse(child => {
                    if (!child.isMesh || child.userData?.sitrecGaussianSplat) return;
                    const relative = new Matrix4().multiplyMatrices(groupInverse, child.matrixWorld);
                    if (child.isSkinnedMesh) {
                        // A draw shares its skeleton. Group birds with the same wingbeat
                        // phase so their membranes match their independently moving parts.
                        for (let m = 0; m < MOTION_MOMENTS; m++) {
                            if (this.momentCounts[m]) this.addPart(child.geometry, child.material, relative.clone(), false, child, m);
                        }
                    } else {
                        this.addPart(child.geometry, child.material, relative, false, child);
                    }
                });
                if (this.parts.length) {
                    for (const lamp of owner.lights ?? []) {
                        const {geometry, material} = lamp._object;
                        const relative = new Matrix4().multiplyMatrices(groupInverse, lamp.light.matrixWorld);
                        const part = this.addPart(geometry, material, relative, false, lamp.light);
                        part.lamp = lamp;
                        part.mesh.name = lamp.light.name + "_flock";
                        part.mesh.raycast = () => {};
                        lamp.setFlockBillboard(part.mesh);
                    }
                }
            }
        } else if (owner.geometry) {
            let material = owner.material;
            let ownsMaterial = false;
            if (owner.common.wireframe || owner.common.edges) {
                // The single object draws these as thick scene lines, which cannot be
                // instanced. A plain wireframe of the same color is the nearest thing.
                material = patchMaterialForLinearOutput(new MeshBasicMaterial({
                    color: owner.material?.color ?? 0xffffff, wireframe: true,
                }));
                ownsMaterial = true;
            }
            this.addPart(owner.geometry, material, null, ownsMaterial);
        }

        // The flock REPLACES the single object, which stays in the scene, unseen: the
        // bounding box, the export and the ground clamp all still read it. But only when
        // there IS a flock to draw. A point cloud or a splat has no mesh to make instances
        // of, and a model may still be loading: the object must not just vanish.
        this.showSingleObject(this.parts.length === 0);

        this.partsByMoment = Array.from({length: MOTION_MOMENTS}, (_, m) =>
            this.parts.filter(part => part.skinMoment === null || part.skinMoment === m));
        this.syncLayers(true);
        this.refreshShadowFlags();
        this.writtenScale = undefined;
        this.posesDirty = true;
    }

    showSingleObject(visible) {
        if (this.owner.object) this.owner.object.visible = visible;
        if (this.owner.model) this.owner.model.visible = visible;
    }

    addPart(geometry, material, relative, ownsMaterial, source = null, skinMoment = null) {
        const mesh = skinMoment === null ? new InstancedMesh(geometry, material, this.capacity)
            : new InstancedSkinnedMesh(source, this.momentCounts[skinMoment]);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.count = 0;
        // A part that is MIRRORED within its model (a wing made as the other wing with a
        // scale of -1) has its faces wound the other way. three.js allows for that from
        // the mesh's own world matrix, and here the mirror is inside the instance matrix,
        // where it cannot see it. So the mesh carries the mirror, and each instance
        // matrix is mirrored back: mirror x (mirror x bird x relative) is what is wanted.
        const mirrored = !!relative && relative.determinant() < 0;
        if (mirrored) mesh.scale.x = -1;
        mesh.updateMatrix();
        // The gradient material shades each bird about the BIRD's center. An instance
        // matrix places a PART of the bird, so the shader is told where, in the part's own
        // frame, the bird's center is: the origin, taken back through `relative`.
        const partOrigin = relative ? new Vector3().setFromMatrixPosition(new Matrix4().copy(relative).invert())
            : new Vector3();
        mesh.onBeforeRender = (renderer, scene, camera, geometryDrawn, materialDrawn) => {
            const uniform = materialDrawn.uniforms?.flockPartOrigin;
            if (!uniform) return;
            uniform.value.copy(partOrigin);
            materialDrawn.uniformsNeedUpdate = true;       // it is one material, shared by every part
        };
        // One draw call for the lot, and the birds move every frame, so a bounding
        // sphere to cull against would cost more to keep up than it could save.
        mesh.frustumCulled = false;
        this.group.add(mesh);
        const part = {mesh, relative, ownsMaterial, mirrored, source, skinMoment, moments: null};
        this.parts.push(part);
        return part;
    }

    // Where each part of a model is, at each of the moments of its motion. A part of a model
    // that does not move, and a geometry, keep the one `relative` they were made with.
    poseMovingParts(f) {
        const owner = this.owner;
        const moving = owner.modelOrGeometry === "model" && !!owner.model && !!owner.vehicleAnimation
            && owner._vehicleSpinParts?.length > 0;
        // On the first update also capture the glide pose of a model loaded with
        // animation off. Its geometry was installed before that pose was applied.
        if (!owner.model || (!moving && this.partsMoving === false)) return;
        // The place of a mesh within the object's group: the same thing `relative` holds.
        const within = (part, out) => {
            out.copy(part.source.matrix);
            for (let node = part.source.parent; node && node !== owner.group; node = node.parent) out.premultiply(node.matrix);
            return out;
        };
        if (moving) {
            for (let moment = 0; moment < MOTION_MOMENTS; moment++) {
                owner.updateVehicleAnimation(f, moment * MOTION_STEP_SECONDS);
                owner.model.updateMatrixWorld(true);
                owner.updateModelSkinning?.();
                for (const part of this.partsByMoment[moment]) {
                    if (!part.source) continue;
                    if (part.skinMoment !== null) {
                        within(part, part.relative);
                        part.mesh.capturePose(part.source);
                    } else {
                        part.moments ??= Array.from({length: MOTION_MOMENTS}, () => new Matrix4());
                        within(part, part.moments[moment]);
                    }
                }
            }
        }
        // The object itself goes back to its own pose for this frame.
        owner.updateVehicleAnimation(f);
        owner.model?.updateMatrixWorld(true);
        owner.updateModelSkinning?.();
        if (!moving) {
            for (const part of this.parts) {
                if (!part.source) continue;
                part.moments = null;
                within(part, part.relative);
                if (part.skinMoment !== null) part.mesh.capturePose(part.source);
            }
        }
        this.partsMoving = moving;
    }

    disposeMeshes() {
        for (const part of this.parts) {
            part.lamp?.setFlockBillboard(null);
            this.group.remove(part.mesh);
            part.mesh.dispose();                    // the instance buffers only
            if (part.ownsMaterial) part.mesh.material.dispose();
        }
        this.parts = [];
        this.partsByMoment = [];
        this.partsMoving = null;
    }

    syncLayers(force = false) {
        const mask = this.owner.group.layers.mask;
        if (!force && this.group.layers.mask === mask) return;
        this.group.layers.mask = mask;
        for (const part of this.parts) part.mesh.layers.mask = mask;
    }

    refreshShadowFlags() {
        const want = !!Globals.shadowsEnabled;
        for (const part of this.parts) {
            part.mesh.castShadow = want && !part.lamp;
            part.mesh.receiveShadow = want && !part.lamp;
        }
    }

    // ---- where the flock is ------------------------------------------------------

    // The path at frame f, relative to the path at frame f0. Zero for an object that
    // is not on a track: its flock then holds station about the one point.
    pathPoint(track, f, reference, out) {
        if (!track) return out.set(0, 0, 0);
        return out.copy(track.p(f)).sub(reference);
    }

    horizontal(v) {
        return v.addScaledVector(this.up, -v.dot(this.up));
    }

    // Center of the flock: the path, plus the wheeling, which is laid out along the
    // direction the PATH is going (north, if it is going nowhere).
    flockCenter(track, f, reference, out) {
        const s = this.scratch;
        this.pathPoint(track, f, reference, out);
        if (!(this.params.wheeling > 0)) return out;

        const halfSpan = this.framesPerSecond * DERIVATIVE_SECONDS;
        const along = this.pathPoint(track, f + halfSpan, reference, s.a)
            .sub(this.pathPoint(track, f - halfSpan, reference, s.b));
        this.horizontal(along);
        if (along.lengthSq() < 1e-6) along.copy(this.north);
        along.normalize();
        const across = s.b.crossVectors(along, this.up);

        const wheel = this.model.wheelOffset(f / this.framesPerSecond, s.wheel);
        return out.addScaledVector(along, wheel[0])
            .addScaledVector(across, wheel[1])
            .addScaledVector(this.up, wheel[2]);
    }

    // Where the flock is and which way the formation faces, at frame f.
    //
    // The heading is the chord of the flock's OWN path (wheeling included, or a flock
    // circling a fixed point would fly sideways) from turnLag seconds ago to now. On a
    // steady turn a chord trails the true heading, which is the lag: at zero the
    // formation swings round with every turn, as a skein of geese does; at tens of
    // seconds it barely turns at all, and the birds that led into a turn come out of it
    // on the flank, as starlings and pigeons do.
    formationFrame(track, f, reference, frame) {
        const s = this.scratch;
        // A murmuration's frame is fixed: north and east. It turns itself, and a flock
        // keeps its orientation in the world through a turn (Ballerini et al. 2008).
        if (this.model.isMurmuration) {
            this.pathPoint(track, f, reference, frame.center);
            frame.forward.copy(this.north);
            frame.right.crossVectors(frame.forward, this.up);
            return;
        }
        const halfSpan = this.framesPerSecond * DERIVATIVE_SECONDS;
        const lag = this.framesPerSecond * Math.max(0, this.params.turnLag);

        this.flockCenter(track, f, reference, frame.center);
        const forward = this.flockCenter(track, f + halfSpan, reference, frame.forward);
        forward.sub(this.flockCenter(track, f - halfSpan - lag, reference, s.c));
        this.horizontal(forward);
        if (forward.lengthSq() < 1e-6) forward.copy(this.north);
        forward.normalize();
        frame.right.crossVectors(forward, this.up);
    }

    // Leave this group with the object's POSITION and none of its rotation or scale:
    // local = inverse(parent world) x translation(parent's world position).
    //
    // Called whenever the object's group changes: it is rolled and re-scaled for each
    // view in preRender, and put back in postRender.
    syncTransform() {
        const s = this.scratch;
        const parent = this.owner.group;
        parent.updateWorldMatrix(true, false);
        s.world.makeTranslation(s.position.setFromMatrixPosition(parent.matrixWorld));
        this.group.matrix.copy(parent.matrixWorld).invert().multiply(s.world);
        this.group.matrixWorld.copy(s.world);
        for (const part of this.parts) part.mesh.matrixWorld.multiplyMatrices(s.world, part.mesh.matrix);
    }

    // How fast the flock flies on the whole, in m/s: the length of the path over the time
    // it takes, plus what the wheeling adds. The model uses it to keep the birds' own
    // motion to what a bird can do, and needs it to be ONE number for the whole path, so
    // it is measured over all of the track and not at the current frame. A few chords
    // are enough, and cost nothing next to the birds.
    cruiseSpeed(track) {
        let speed = 0;
        const lastFrame = (Sit.frames ?? 1) - 1;
        if (track && lastFrame > 0) {
            let length = 0;
            let from = track.p(0);
            for (let chord = 1; chord <= CRUISE_CHORDS; chord++) {
                const to = track.p(lastFrame * chord / CRUISE_CHORDS);
                length += to.distanceTo(from);
                from = to;
            }
            speed = length / (lastFrame / this.framesPerSecond);
        }
        const wheeling = this.params.wheeling;
        if (wheeling > 0) speed += 0.7 * wheeling * 2 * Math.PI / Math.max(this.params.wheelPeriod, 0.5);
        return speed;
    }

    // Work out every bird's position and attitude for frame f. Writes no matrices:
    // those depend on the view's scale, and are written by preRender().
    update(f) {
        const owner = this.owner;
        if (!this.enabled || this.parts.length === 0) return;
        this.syncLayers();
        this.poseMovingParts(f);

        const count = this.model.count;
        if (this.poseCount !== count) {
            this.poseCount = count;
            this.positions = new Float64Array(3 * count);
            this.quaternions = new Float64Array(4 * count);
            this.offsets = this.offsets.map(() => new Float64Array(3 * count));
        }

        // Each frame is simSpeed/fps seconds of the world.
        this.framesPerSecond = Sit.fps / (Sit.simSpeed ?? 1);
        const seconds = Math.max(DERIVATIVE_SECONDS, 2 / this.framesPerSecond);
        const span = seconds * this.framesPerSecond;

        // The object's own position, not the track's: the ground clamp may have moved it.
        const origin = owner.group.getWorldPosition(this.scratch.position);
        this.up.copy(getLocalUpVector(origin));
        this.north = getLocalNorthVector(origin);

        const track = owner.getSourceTrack();
        const reference = track ? track.p(f) : null;
        this.model.cruiseSpeed = this.cruiseSpeed(track);
        // A murmuration is simulated to the end of the sitch (and started, if it is new).
        this.model.duration = (Sit.frames ?? 1) / this.framesPerSecond;
        // If the flock could not be worked out, show the object itself rather than nothing.
        this.showSingleObject(this.model.failed);
        if (!this.model.ready) {
            this.posesDirty = true;         // nothing to draw until the warm-up is done
            // and the shadows of the birds that were there go with them
            if (Globals.shadowsEnabled && this.lastChecksum !== undefined) {
                markShadowCastersDirty(`${owner.id}:flock`);
            }
            this.lastChecksum = undefined;
            return;
        }
        for (let sample = 0; sample < 3; sample++) {
            this.formationFrame(track, f + (sample - 1) * span, reference, this.frames[sample]);
        }

        const s = this.scratch;
        const [before, now, after] = this.frames;
        // One speed for all three samples: it sets a delay inside the model, and a delay
        // that changed from one sample to the next would show up as motion that is not there.
        const speed = s.a.copy(after.center).sub(before.center).length() / (2 * seconds);
        for (let sample = 0; sample < 3; sample++) {
            const at = f + (sample - 1) * span;
            this.model.evaluate(at / this.framesPerSecond, speed, this.offsets[sample]);
        }
        const world = (frame, offsets, i, out) => out.copy(frame.center)
            .addScaledVector(frame.forward, offsets[3 * i])
            .addScaledVector(frame.right, offsets[3 * i + 1])
            .addScaledVector(this.up, offsets[3 * i + 2]);

        // The way the flock is going: its own velocity, which is NOT the way the formation
        // faces when Turn Lag is large. A flock going nowhere faces the way it is formed up.
        const heading = new Vector3().copy(after.center).sub(before.center);
        if (heading.length() / (2 * seconds) < 0.5) heading.copy(now.forward);
        heading.normalize();

        let checksum = 0;
        for (let i = 0; i < count; i++) {
            const p0 = world(before, this.offsets[0], i, s.a);
            const p1 = world(now, this.offsets[1], i, s.b);
            const p2 = world(after, this.offsets[2], i, s.c);
            this.positions[3 * i] = p1.x;
            this.positions[3 * i + 1] = p1.y;
            this.positions[3 * i + 2] = p1.z;
            checksum += p1.x + p1.y + p1.z;

            // acceleration first, while p0 and p2 are still positions
            const acceleration = s.x.copy(p0).add(p2).addScaledVector(p1, -2)
                .multiplyScalar(1 / (seconds * seconds));
            const velocity = p2.sub(p0).multiplyScalar(1 / (2 * seconds));

            // Nose along the bird's own velocity, with at least MIN_AIRSPEED of it along
            // the way the flock is going. A bird of a murmuration flies itself: its
            // velocity is its airspeed, whichever way it is going.
            const nose = s.z.copy(velocity);
            if (!this.model.isMurmuration) {
                nose.addScaledVector(heading, Math.max(0, MIN_AIRSPEED - velocity.dot(heading)));
            } else if (nose.lengthSq() < 0.25) {
                nose.copy(heading);
            }
            nose.normalize();
            // Object3D.lookAt() puts +Z on the target and +X to the LEFT, so a model
            // that flies correctly as a single object flies correctly here too.
            const left = s.y.crossVectors(this.up, nose);
            if (left.lengthSq() < 1e-6) left.copy(now.right).negate();
            left.normalize();
            const top = s.a.crossVectors(nose, left);

            // Bank into the turn: the angle at which lift balances the sideways pull.
            const sideways = -acceleration.dot(left);           // positive = to the right
            const bank = Math.max(-MAX_BANK, Math.min(MAX_BANK, Math.atan2(sideways, GRAVITY)));
            s.basis.makeBasis(left, top, nose);
            s.quaternion.setFromRotationMatrix(s.basis);
            s.axis.setFromAxisAngle(s.b.set(0, 0, 1), bank);   // about the nose; + is right wing down
            s.quaternion.multiply(s.axis);
            s.quaternion.toArray(this.quaternions, 4 * i);
        }

        this.posesDirty = true;
        if (Globals.shadowsEnabled && checksum !== this.lastChecksum) {
            markShadowCastersDirty(`${owner.id}:flock`);
        }
        this.lastChecksum = checksum;
    }

    // Write the instance matrices, at the scale this view draws the object at. Main View
    // Scale makes each BIRD bigger and leaves the spacing true, so it is not a scale on
    // the group. With it at 1, both views want the same matrices and this runs once.
    preRender(scale) {
        if (!this.enabled || this.parts.length === 0) return;
        this.syncTransform();
        if (!this.posesDirty && scale === this.writtenScale) return;
        this.posesDirty = false;
        this.writtenScale = scale;

        const s = this.scratch;
        const radians = Math.PI / 180;
        s.userRotation.identity();
        for (const r of [this.owner.localRotation, this.owner.common]) {
            if (r?.rotateY) s.userRotation.multiply(s.axis.setFromAxisAngle(s.a.set(0, 1, 0), r.rotateY * radians));
            if (r?.rotateX) s.userRotation.multiply(s.axis.setFromAxisAngle(s.a.set(1, 0, 0), r.rotateX * radians));
            if (r?.rotateZ) s.userRotation.multiply(s.axis.setFromAxisAngle(s.a.set(0, 0, 1), r.rotateZ * radians));
        }
        s.scale.setScalar(scale);

        // (poses can be left over from a bigger flock until the next update())
        const count = this.model.ready ? Math.min(this.poseCount, this.capacity) : 0;
        this.momentCounts.fill(0);
        for (let i = 0; i < count; i++) {
            const moment = momentOf(i);
            const slot = this.momentCounts[moment]++;
            s.position.fromArray(this.positions, 3 * i);
            s.quaternion.fromArray(this.quaternions, 4 * i).multiply(s.userRotation);
            s.bird.compose(s.position, s.quaternion, s.scale);
            for (const part of this.partsByMoment[moment]) {
                if (!part.relative) {
                    part.mesh.setMatrixAt(i, s.bird);
                    continue;
                }
                s.instance.multiplyMatrices(s.bird, part.moments ? part.moments[moment] : part.relative);
                if (part.mirrored) s.instance.premultiply(MIRROR_X);
                part.mesh.setMatrixAt(part.skinMoment === null ? i : slot, s.instance);
            }
        }
        for (const part of this.parts) {
            part.mesh.count = part.skinMoment === null ? count : this.momentCounts[part.skinMoment];
            part.mesh.instanceMatrix.needsUpdate = true;
            // Out of date now. three.js makes them again when a click or a bounds query
            // asks, which is far less often than every frame.
            part.mesh.boundingSphere = null;
            part.mesh.boundingBox = null;
        }
    }

    dispose() {
        this.model.dispose();
        this.disposeMeshes();
        this.owner.group.remove(this.group);
        this.folder?.destroy();
    }
}
