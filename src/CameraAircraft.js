import {cameraNode} from "./CameraContext";
import {aircraftOnTrack,supportsTrackSeat,trackAircraftName} from "./CameraAircraftTrack";
import {completePendingWork,Globals,markSitchDirty,registerPendingWork,setRenderOne} from "./Globals";

// The menu edits existing track-relative XYZ and Manual PTZ settings.
// A saved camera stores those normal controls, plus the reference seat and
// the values to restore when leaving the cabin. No meshes are serialized.
const modes={"Manual offset":"off","Cockpit view":"cockpit","Passenger view":"passenger"};
const ptzFields=["az","el","roll","fov","nearPlane","relative","satellite"];
const axes=["positionOffsetX","positionOffsetY","positionOffsetZ"];
const clean=value=>Number.isFinite(value)?Math.max(0,Math.min(100,value)):95;
const valid=value=>value?.mode==="cockpit" || value?.mode==="passenger";
const fields=(object,keys)=>Object.fromEntries(keys.filter(key=>typeof object?.[key]==="boolean" ||
    Number.isFinite(object?.[key])).map(key=>[key,object[key]]));

function manualPose(camera) {
    const node=name=>cameraNode(name,camera.cameraIndex);
    return {offsets:fields(camera,axes),ptz:fields(node("ptzAngles"),ptzFields),
        heading:node("CameraLOSController")?.choice,source:node("fovSwitch")?.choice,
        fov:node("fovUI")?.v0,freeLook:camera.freeLook,orthographic:camera.orthographic,
        celestialLock:camera.celestialLock};
}

// An orthographic camera frames the ground through parallel rays. A seat
// needs perspective rays starting at the eye to see through the opening.
function cabinProjection(camera,active,previous) {
    if (active) camera.orthoController?.disable();
    else camera.orthoController?.enable();
    const ortho=active ? false : previous?.orthographic;
    if (typeof ortho!=="boolean" || camera.orthographic===ortho) return;
    camera.orthographic=ortho;
    camera._orthoRefDistance=undefined;
    camera.camera.updateProjectionMatrix();
}

function previewPose(eye,aim) {
    if (!aim) return eye;
    return {...eye,
        pan:Number.isFinite(aim.pan) ? aim.pan : eye.pan,
        tilt:Number.isFinite(aim.tilt) ? Math.max(-89,Math.min(89,aim.tilt)) : eye.tilt,
        fov:Number.isFinite(aim.fov) && aim.fov>0 && aim.fov<180 ? aim.fov : eye.fov};
}

function applyPose(camera,eye,previous,automatic=false) {
    const node=name=>cameraNode(name,camera.cameraIndex);
    const ptz=node("ptzAngles"), fov=node("fovUI"), source=node("fovSwitch");
    if (eye) {
        camera.takeManualDirection();
        camera.positionOffsetX=eye.x; camera.positionOffsetY=eye.y; camera.positionOffsetZ=eye.z;
        if (ptz) Object.assign(ptz,{az:eye.pan,el:eye.tilt,roll:0,relative:true,satellite:false,nearPlane:.008,fov:eye.fov});
        if (source?.inputs?.userFOV && source.choice!=="userFOV") source.selectOption("userFOV");
        fov?.setValue(eye.fov);
    } else if (previous) {
        Object.assign(camera,fields(previous.offsets,axes));
        if (ptz) Object.assign(ptz,fields(previous.ptz,ptzFields));
        const heading=node("CameraLOSController");
        if (heading?.inputs?.[previous.heading] && previous.heading!==heading.choice) heading.selectOption(previous.heading);
        if (Number.isFinite(previous.fov)) fov?.setValue(previous.fov);
        if (source?.inputs?.[previous.source] && previous.source!==source.choice) source.selectOption(previous.source);
        camera.freeLook=!!previous.freeLook;
        camera.celestialLock=previous.celestialLock ?? null;
    }
    ptz?.updateLockForwardControl?.();
    if (!automatic) {
        camera.recalculateCascade();
        markSitchDirty();
    }
    setRenderOne(true);
}

// Keep the user's lean and head turn relative to a seat when the model
// changes. A new seat number needs a new initial sight line.
function moveSeat(camera,old,eye) {
    if (!old || old.seat!==eye.seat) {
        applyPose(camera,eye,null,true);
        return;
    }
    for (const [i,key] of ["x","y","z"].entries()) {
        if (Number.isFinite(old[key])) camera[axes[i]]+=eye[key]-old[key];
    }
    const ptz=cameraNode("ptzAngles",camera.cameraIndex);
    if (ptz?.relative && !ptz.satellite) {
        if (Number.isFinite(old.pan)) ptz.az+=eye.pan-old.pan;
        if (Number.isFinite(old.tilt)) ptz.el=Math.max(-89,Math.min(89,ptz.el+eye.tilt-old.tilt));
    }
}

export class CameraAircraft {
    constructor(camera) {
        this.camera=camera;
        this.serial=0;
        this.details=[];
        this.state={mode:"off",presetId:"737-300",seat:"12A",cleanliness:95};
    }

    addControls(folder) {
        this.folder=folder;
        this.modeControl=folder.add(this.state,"mode",modes).name("Aircraft view")
            .tooltip("Choose a seat on the aircraft at the camera's Position. Manual offset restores the previous camera settings.")
            .onChange(mode=>this.change({mode}));
        if (folder.$children) {
            this.controlGroup=folder.$children.ownerDocument.createElement("div");
            folder.$children.append(this.controlGroup);
            this.controlGroup.append(this.modeControl.domElement);
        }
        this.buildDetails();
    }

    // Details can finish loading after the user has switched cameras. Keep
    // them beside their own selector, even when its group is hidden.
    placeDetails() {
        this.modeControl.domElement?.after(...this.details.map(control=>control.domElement));
    }

    buildDetails() {
        const {state,folder,seatView,object}=this;
        for (const control of this.details) control.destroy();
        this.details=[];
        if (!folder) return;
        const available=Object.fromEntries(Object.entries(modes).filter(([,mode])=>
            mode==="off" || supportsTrackSeat(object,mode)));
        this.modeControl.options(available).enable(Object.keys(available).length>1);
        if (object) {
            const name=trackAircraftName(object);
            const message=!supportsTrackSeat(object,"cockpit") ? "No interior" :
                !supportsTrackSeat(object,"passenger") ? "Cockpit only" : "";
            const text=message ? message+" · "+name : name;
            this.details.push(folder.add({text},"text").name("Track aircraft").asDisplayRow()
                .tooltip(text+". Change the model on the track object in Objects. All cameras on this track use that model."));
        }
        if (!seatView) {
            this.placeDetails();
            return;
        }
        if (!object) {
            const aircraft=this.library.aircraftChoices(state.mode);
            const custom=this.camera.aircraftView.recipe;
            if (custom) aircraft["Current design · "+custom.name]="custom";
            this.details.push(folder.add(state,"presetId",aircraft).name("Aircraft")
                .tooltip("This position has no aircraft model. A model on the track takes priority when you add one.")
                .onChange(presetId=>this.change({...state,presetId,recipe:presetId==="custom" ? custom : undefined})));
        }
        const choices=(state.mode==="passenger" ? seatView.layout.seats : seatView.layout.pilots).map(s=>s.code);
        this.details.push(
            folder.add(state,"seat",choices).name("Seat").onChange(seat=>{
                seatView.eye=seatView.position(seat);
                this.camera.aircraftView.seat=seatView.eye.seat;
                if (object) this.camera.aircraftView.trackEye=seatView.eye;
                applyPose(this.camera,seatView.eye);
            }),
            folder.add(state,"cleanliness",0,100,1).name("Window cleanliness (%)")
                .tooltip("100% leaves the window completely clear. Reduce it to add dust and wipe marks.")
                .onChange(value=>{
                    this.camera.aircraftView.cleanliness=clean(value);
                    seatView.setCleanliness(clean(value)); markSitchDirty(); setRenderOne(true);
                }),
        );
        this.placeDetails();
    }

    change(options) {
        return this.set(options).catch(error=>{
            const saved=this.camera.aircraftView;
            this.state.mode=saved?.mode ?? "off";
            if (saved) Object.assign(this.state,{presetId:saved.presetId,seat:saved.seat,cleanliness:saved.cleanliness});
            this.buildDetails();
            console.error("Could not load the aircraft view",error);
        });
    }

    // Models load asynchronously. The node, its design and its installed
    // mesh can change separately. Never bind the previous mesh to a new cabin.
    remember(object) {
        this.object=object;
        this.design=object?.proceduralModel?.recipe ?? object?.currentModel;
        this.model=object?.model;
        this.scale=object?.baseScale;
    }

    // Called before applying camera controllers and when the track menus
    // change. All cameras (including inactive ones) follow the same object.
    syncTrack(finalize=false) {
        if (Globals.disposing || (Globals.deserializing && !finalize) || this.loading) return;
        const object=aircraftOnTrack(this.camera);
        const saved=this.camera.aircraftView;
        if (!this.pendingRestore && object===this.object && this.model===object?.model &&
            this.design===(object?.proceduralModel?.recipe ?? object?.currentModel) && this.scale===object?.baseScale) return;
        if (!saved || !this.library) {
            this.remember(object);
            this.buildDetails();
            return;
        }
        const restoring=this.pendingRestore;
        this.pendingRestore=false;
        try {
            this.install(saved,object,{restoring,automatic:true});
        } catch (error) {
            console.warn("Could not match the track aircraft",error);
            this.leave(object,true);
        }
    }

    leave(object,automatic,restoring=false) {
        const {camera}=this, previous=camera.aircraftView;
        this.seatView?.dispose();
        this.seatView=null; camera.aircraftView=null; camera._aircraftBasis=null;
        this.remember(object);
        this.state.mode="off"; this.buildDetails();
        cabinProjection(camera,false,!restoring ? previous?.returnTo : null);
        if (!restoring && previous) applyPose(camera,null,previous.returnTo,automatic);
    }

    async set(options,{restoring=false}={}) {
        const token=++this.serial;
        this.pendingRestore=false;
        this.loading=false;
        if (!valid(options)) {
            this.leave(aircraftOnTrack(this.camera),false,restoring);
            return;
        }
        const generation=Globals.loadGeneration;
        const work=registerPendingWork("Aircraft cabin");
        this.loading=true;
        try {
            this.library??=await import(/* webpackChunkName: "aircraft-interior" */ "./procedural/AircraftSeat");
            if (generation!==Globals.loadGeneration || token!==this.serial) return;
            // Camera mods can precede the Position switch, object and PTZ mods.
            // Resolve all of them together before the first controller pass.
            if (restoring && Globals.deserializing) {
                this.pendingRestore=true;
                return;
            }
            this.install(options,aircraftOnTrack(this.camera),{restoring});
        } finally {
            if (token===this.serial) this.loading=false;
            completePendingWork(work);
        }
    }

    install(options,object,{restoring=false,automatic=false}) {
        const {camera,library}=this, previous=camera.aircraftView;
        const mode=options.mode;
        let recipe;
        if (object) {
            recipe=library.aircraftRecipeFor(object,mode);
            if (!recipe) {
                if (automatic || restoring) return this.leave(object,true);
                throw new Error(`The aircraft on this track has no ${mode} seats. Change the model in Objects.`);
            }
        } else {
            recipe=options.recipe;
            if (!recipe && !options.presetId && !restoring) {
                const last=previous?.recipe ?? this.seatView?.recipe;
                if (library.supportsSeat(last?.parameters,mode) && (automatic || previous?.recipe)) recipe=last;
            }
        }
        let presetId=options.presetId ?? previous?.presetId ?? this.state.presetId;
        if (!recipe && !Object.values(library.aircraftChoices(mode)).includes(presetId)) presetId="737-300";
        const cleanliness=clean(options.cleanliness ?? this.state.cleanliness);
        const seat=options.seat ?? (mode==="passenger" ? "12A" : "Left");
        const view=library.makeAircraftSeat({mode,presetId,recipe,seat,cleanliness,object});
        const returnTo=restoring ? options.returnTo : previous?.returnTo ?? manualPose(camera);
        let oldEye=this.seatView?.eye;
        if (restoring && object) {
            oldEye=options.trackEye;
            if (!oldEye) {
                // Older sitches saved a second aircraft, even on a track.
                // Use it only to recover the original offset, never to draw.
                try {oldEye=library.aircraftEye(options);} catch {oldEye=null;}
            }
        }
        this.seatView?.dispose();
        this.seatView=view;
        this.remember(object);
        Object.assign(this.state,{mode,presetId:recipe?"custom":presetId,seat:view.eye.seat,cleanliness});
        camera.aircraftView={mode,seat:view.eye.seat,cleanliness,returnTo,
            ...(object ? {trackEye:view.eye} : {presetId:this.state.presetId,...(recipe ? {recipe:view.recipe} : {})})};
        this.buildDetails();
        cabinProjection(camera,true);
        if (restoring || automatic) {
            if (object || !restoring) moveSeat(camera,oldEye,view.eye);
        } else applyPose(camera,previewPose(view.eye,options.aim));
        setRenderOne(true);
    }

    dispose() {
        this.serial++;
        this.seatView?.dispose();
        this.seatView=null;
        this.remember(null);
    }
}
