import {guiMenus, NodeMan, setRenderOne} from "../Globals";
import {bindControllerUndo} from "../ControllerUndo";
import {allowAnimation} from "./AnimationControls";

// Called by scene windows only. An overlay shares its parent's rectangle.
// The normal view layout pass reads these fractions each frame, including
// while the timeline is docked and the available screen area changes.
export function addWindowControls(view) {
    if (view.overlayView || !view.showHideController) return;
    allowAnimation(view.showHideController);
    if (!guiMenus.windowLayout) return;
    const id = view.id;
    const folder = guiMenus.windowLayout.addFolder(view.showHideName || id).close();
    view.windowControls = folder;
    for (const key of ["left", "top", "width", "height"]) {
        const offset = key === "left" || key === "top";
        // A negative dimension encodes the aspect ratio. Resize the other
        // dimension so a key never interpolates through zero or breaks the link.
        if (!offset && view[key] <= 0) continue;
        const label = key[0].toUpperCase() + key.slice(1);
        const c = allowAnimation(folder.add(view, key, offset ? -2 : .001, 2, .001))
            .name(label).listen().tooltip(label + " as a fraction of the available space. 0.5 is half.")
            .onChange(() => setRenderOne(true));
        bindControllerUndo(c, () => view[key], value => {
            const current = NodeMan.get(id, false);
            if (current) current[key] = value;
            setRenderOne(true);
        });
    }
}
