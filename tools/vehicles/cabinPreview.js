import {Vector3} from "three";
import {cabinLayout,cabinPosition} from "./cabinLayout.js";
import {createAircraftCabin,showCabinExterior} from "./aircraftCabin.js";

export const seatedView = view => view==="cockpit" || view==="passenger";

// Editor-only controls. The camera pans about the seat, never about the
// airframe. The live view uses Sitrec's own position and PTZ controllers.
export function setupCabinPreview(studio,grid,$,events,interact) {
    const {renderer,camera,controls,scene}=studio, canvas=renderer.domElement;
    const ui=$("cabinControls"), seat=$("cabinSeat"), cleanliness=$("cleanliness");
    const selected={cockpit:"Left",passenger:"12A"};
    let cabin, restore, mode, layout, aircraft, drag, pan, tilt;
    const toRad=Math.PI/180;
    function turn() {
        camera.lookAt(camera.position.clone().add(new Vector3(-Math.sin(pan)*Math.cos(tilt),Math.sin(tilt),Math.cos(pan)*Math.cos(tilt))));
        camera.updateProjectionMatrix();
        interact();
    }
    function selection() {
        if (!cabin) return null;
        return {mode,seat:seat.value,cleanliness:Number(cleanliness.value),
            aim:{pan:pan/toRad,tilt:tilt/toRad,fov:camera.fov}};
    }
    function center(aim) {
        const eye=cabinPosition(layout,mode,seat.value);
        camera.position.set(-eye.x,eye.y,eye.z).add(aircraft.root.position);
        camera.near=.008*layout.scale; camera.far=1000*layout.scale;
        const angles=aim ?? eye;
        camera.fov=angles.fov; pan=angles.pan*toRad; tilt=angles.tilt*toRad;
        $("seatOffset").textContent="XYZ · "+[eye.x,eye.y,eye.z].map(v=>v.toFixed(2)).join(", ")+" m";
        turn();
    }
    function leave() {
        if (!cabin) return;
        restore(); cabin.dispose(); cabin=null; aircraft=null; drag=null;
        ui.hidden=true;
        controls.enabled=studio.sharesCamera;
        grid.visible=$("showGrid").checked;
        $("showGrid").disabled=false; $("autoRotate").disabled=false;
        $("preview").classList.remove("seated");
        canvas.setAttribute("aria-label","3D object. Drag to orbit, scroll to zoom, right-drag to pan.");
    }
    function refresh(model,p,id,view,previous) {
        leave();
        layout=cabinLayout(p,id);
        $("cockpitView").hidden=!layout || studio.mode==="ir";
        $("passengerView").hidden=!layout?.seats.length || studio.mode==="ir";
        if (!seatedView(view)) return true;
        if ($(view+"View").hidden) return false;
        mode=view; aircraft=model;
        cabin=createAircraftCabin(layout,mode,Number(cleanliness.value));
        cabin.root.position.copy(aircraft.root.position);
        scene.add(cabin.root);
        restore=showCabinExterior(aircraft.root,cabin);
        cabin.setSpinning($("animateProps").checked);
        controls.enabled=false; controls.autoRotate=false;
        grid.visible=false; $("showGrid").disabled=true; $("autoRotate").disabled=true;
        $("preview").classList.add("seated");
        canvas.setAttribute("aria-label","Interior view. Drag to look around, scroll to zoom.");
        const seats=mode==="passenger" ? layout.seats : layout.pilots;
        const options=seats.map(s=>new Option(s.code,s.code));
        seat.replaceChildren(...options);
        seat.value=cabinPosition(layout,mode,selected[mode]).seat;
        ui.hidden=false;
        center(previous?.mode===mode && previous.seat===seat.value ? previous.aim : undefined);
        return true;
    }
    $("animateProps").addEventListener("change",()=>{
        cabin?.setSpinning($("animateProps").checked);
        interact();
    },events);
    seat.addEventListener("change",()=>{selected[mode]=seat.value;center();},events);
    cleanliness.addEventListener("input",()=>{
        cabin?.setCleanliness(Number(cleanliness.value));
        $("cleanlinessValue").textContent=cleanliness.value+"%";
        interact();
    },events);
    canvas.addEventListener("pointerdown",event=>{
        if (!cabin || event.button!==0) return;
        canvas.setPointerCapture(event.pointerId);
        drag={x:event.clientX,y:event.clientY,pan,tilt,id:event.pointerId};
    },events);
    canvas.addEventListener("pointermove",event=>{
        if (!cabin || !drag || event.pointerId!==drag.id) return;
        const unit=camera.fov*toRad/Math.max(1,canvas.clientHeight);
        pan=drag.pan-(event.clientX-drag.x)*unit;
        tilt=Math.max(-1.55,Math.min(1.55,drag.tilt+(event.clientY-drag.y)*unit));
        turn();
    },events);
    canvas.addEventListener("lostpointercapture",()=>{drag=null;},events);
    canvas.addEventListener("wheel",event=>{
        if (!cabin) return;
        event.preventDefault();
        camera.fov=Math.max(10,Math.min(97,camera.fov*Math.exp(event.deltaY*.001)));
        turn();
    },{...events,passive:false});
    // My models always shows the whole aircraft. Temporarily expose its
    // normal meshes and restore the user's exact pan, zoom and seat.
    function thumbnail() {
        const saved=camera.clone(), target=controls.target.clone();
        cabin.root.visible=false;
        restore();
        try {
            studio.fit(aircraft.bounds,{direction:[-1.6,.75,1]});
            return studio.thumbnail();
        } finally {
            restore=showCabinExterior(aircraft.root,cabin);
            cabin.setSpinning($("animateProps").checked);
            cabin.root.visible=true;
            camera.copy(saved);
            controls.target.copy(target);
            controls.enabled=false;
            studio.render();
        }
    }
    return {get active(){return !!cabin;},refresh,center,leave,thumbnail,selection};
}
