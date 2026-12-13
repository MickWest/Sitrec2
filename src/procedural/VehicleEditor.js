import {selectedCameraNode} from "../CameraContext";
import {aircraftOnTrack,trackAircraftName} from "../CameraAircraftTrack";
import {matchesTrackDesign} from "./AircraftSeat";
import markup from "../../tools/vehicles/index.html?raw";
import css from "../../tools/vehicles/style.css?raw";
import galleryCss from "../../tools/vehicles/presetGallery.css?raw";
import {mountVehicleDesigner} from "../../tools/vehicles/designer.js";

export function mountEmbeddedVehicleEditor(mount, {recipe,onApply,onBack,onSave,onCancel}) {
    const host = document.createElement("div"); host.style.cssText = "height:100%;width:100%;"; mount.append(host);
    const shadow = host.attachShadow({mode:"open"}), style = document.createElement("style");
    style.textContent = galleryCss + css +
        "\n.designer-root{height:100%;} .brand{display:none} .topbar{height:auto;min-height:48px;padding:6px 12px} .title>span{display:none} #fullscreen{display:none}";
    const parsed = new DOMParser().parseFromString(markup,"text/html");
    for (const script of parsed.body.querySelectorAll("script")) script.remove();
    const root = document.createElement("div"); root.className = "designer-root";
    root.append(...parsed.body.childNodes);
    root.querySelector("footer a").href = new URL("tools/vehicles/README.md",document.baseURI).href;
    shadow.append(style,root);
    let editor,use;
    const camera=selectedCameraNode("lookCamera");
    function updateSeatButton(design) {
        if (!use) return;
        const object=aircraftOnTrack(camera);
        const matches=matchesTrackDesign(object,design);
        use.disabled=!matches;
        use.style.cursor=matches ? "" : "not-allowed";
        use.textContent=matches ? "Use in Look View" : "Different track model";
        use.title=!matches ? `This camera follows ${trackAircraftName(object)}. Apply the design to its track object first.` :
            object ? "Use the seat, direction, zoom and window setting on the track aircraft." :
                "Use this design and seat for the selected look camera. Leave the object unchanged.";
        return matches;
    }
    if (camera?.setAircraftView) {
        use=document.createElement("button");
        use.addEventListener("click",async()=>{
            const selection=editor.getSeat();
            if (!selection || !updateSeatButton(editor.getRecipe())) return;
            use.disabled=true;
            try {
                await camera.setAircraftView({...selection,recipe:editor.getRecipe()});
                onCancel();
            } catch (error) {
                const panel=root.querySelector("#error"); panel.hidden=false; panel.textContent=error.message;
            } finally {if (host.isConnected) updateSeatButton(editor.getRecipe());}
        });
        root.querySelector("#cabinControls").append(use);
    }
    const browse = root.querySelector("#browsePresets");
    browse.textContent = "Browse objects…";
    browse.removeAttribute("aria-haspopup");
    try {editor = mountVehicleDesigner(root,{initialRecipe:recipe,persist:false,onBrowse:onBack,
        presetBase:new URL("tools/vehicles/",document.baseURI),onDesignChange:updateSeatButton});}
    catch (error) {host.remove(); throw error;}
    const actions = root.querySelector(".header-actions");
    function button(label,action,primary=false) {
        const item = document.createElement("button"); item.textContent = label;
        if (primary) item.className = "primary";
        item.addEventListener("click",action); actions.append(item);
    }
    root.querySelector("#exportGLB").classList.remove("primary");
    button("My models +",async () => {
        try {await onSave(editor.getRecipe(),editor.thumbnail()); root.querySelector("#status").textContent = "Saved to My models on this browser";}
        catch (e) {const panel = root.querySelector("#error"); panel.hidden = false; panel.textContent = e.message;}
    });
    button("Back",() => onBack(editor.getRecipe()));
    button("Cancel",onCancel);
    button("Apply to object",() => onApply(editor.getRecipe()),true);
    return {dispose() {editor.dispose(); host.remove();}};
}
