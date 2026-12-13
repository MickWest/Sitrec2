import {cameraNode} from "./CameraContext";
import {isTrackMarker} from "./TrackObjectVisibility";
import {findRootTrack} from "./FindRootTrack";
import {completePendingWork,Globals,markSitchDirty,NodeMan,registerPendingWork,setRenderOne} from "./Globals";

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

function applyPose(camera,eye,previous) {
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
    camera.recalculateCascade();
    markSitchDirty(); setRenderOne(true);
}

// Prefer the aircraft already flying the selected track. A marker is not a
// cabin design, so a bare track starts with an editable 737-300 reference.
function linkedRecipe(camera,mode,library) {
    const root=findRootTrack(camera.getPositionTrack());
    const own=cameraNode("cameraObject",camera.cameraIndex);
    let aircraft, marker;
    if (root) NodeMan.iterate((id,node)=>{
        if (aircraft || node===own || node.rootTrack!==root || node.visible===false) return;
        const design=library.aircraftRecipeFor(node,mode);
        if (isTrackMarker(node)) marker??=design;
        else aircraft=design;
    });
    return aircraft ?? marker ?? library.aircraftRecipeFor(own,mode);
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
            .tooltip("Set XYZ at a seat and aim along the path or out of its window. Manual offset restores the previous camera settings.")
            .onChange(mode=>this.change({mode}));
        this.buildDetails();
    }

    buildDetails() {
        const {state,folder,seatView}=this;
        for (const control of this.details) control.destroy();
        this.details=[];
        this.modeControl?.updateDisplay();
        if (!folder || !seatView) return;
        const aircraft=this.library.aircraftChoices(state.mode);
        const custom=this.camera.aircraftView.recipe ?? linkedRecipe(this.camera,state.mode,this.library);
        if (custom) aircraft["Current design · "+custom.name]="custom";
        const choices=(state.mode==="passenger" ? seatView.layout.seats : seatView.layout.pilots).map(s=>s.code);
        this.details.push(
            folder.add(state,"presetId",aircraft).name("Aircraft")
                .tooltip("Reference layouts vary by carrier. A custom design can be selected from the Object Designer.")
                .onChange(presetId=>this.change({...state,presetId,recipe:presetId==="custom" ? custom : undefined})),
            folder.add(state,"seat",choices).name("Seat").onChange(seat=>{
                this.camera.aircraftView.seat=seat;
                seatView.eye=seatView.position(seat);
                applyPose(this.camera,seatView.eye);
            }),
            folder.add(state,"cleanliness",0,100,1).name("Window cleanliness (%)")
                .tooltip("100% leaves the window completely clear. Reduce it to add dust and wipe marks.")
                .onChange(value=>{
                    this.camera.aircraftView.cleanliness=clean(value);
                    seatView.setCleanliness(clean(value)); markSitchDirty(); setRenderOne(true);
                }),
        );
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

    async set(options,{restoring=false}={}) {
        const token=++this.serial;
        const {camera}=this, previous=camera.aircraftView;
        if (!valid(options)) {
            this.seatView?.dispose();
            this.seatView=null; camera.aircraftView=null; camera._aircraftBasis=null;
            this.state.mode="off"; this.buildDetails();
            cabinProjection(camera,false,!restoring ? previous?.returnTo : null);
            if (!restoring && previous) applyPose(camera,null,previous.returnTo);
            return;
        }
        const generation=Globals.loadGeneration;
        const work=registerPendingWork("Aircraft cabin");
        try {
            this.library??=await import(/* webpackChunkName: "aircraft-interior" */ "./procedural/AircraftSeat");
            if (generation!==Globals.loadGeneration || token!==this.serial) return;
            const mode=options.mode;
            let recipe=options.recipe;
            if (!recipe && !options.presetId && !restoring) {
                if (previous && this.library.supportsSeat(previous.recipe?.parameters,mode)) recipe=previous.recipe;
                else if (!previous) recipe=linkedRecipe(camera,mode,this.library);
            }
            const choices=this.library.aircraftChoices(mode);
            let presetId=options.presetId ?? previous?.presetId ?? this.state.presetId;
            if (!Object.values(choices).includes(presetId)) presetId="737-300";
            const cleanliness=clean(options.cleanliness ?? this.state.cleanliness);
            const seat=options.seat ?? (mode==="passenger" ? "12A" : "Left");
            const view=this.library.makeAircraftSeat({mode,presetId,recipe,seat,cleanliness});
            const returnTo=restoring ? options.returnTo : previous?.returnTo ?? manualPose(camera);
            this.seatView?.dispose();
            this.seatView=view;
            Object.assign(this.state,{mode,presetId:recipe?"custom":presetId,seat:view.eye.seat,cleanliness});
            camera.aircraftView={...this.state,returnTo,...(recipe ? {recipe:view.recipe} : {})};
            this.buildDetails();
            cabinProjection(camera,true);
            if (!restoring) applyPose(camera,previewPose(view.eye,options.aim));
            setRenderOne(true);
        } finally {completePendingWork(work);}
    }

    dispose() {
        this.serial++;
        this.seatView?.dispose();
        this.seatView=null;
    }
}
