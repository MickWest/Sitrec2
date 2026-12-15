import {videoColor, videoNumber} from "./VideoTiming";
import {transportName} from "./MISBVideoTiming";

// Media can finish loading in any order. A selector, rotation control or
// metadata action can also be rebuilt independently when the selection changes.
const controlOrder = [
    "currentVideoSelection", "toggleEXIFInfoPanel", "applyCurrentEXIFCameraPosition",
    "currentRotation", "vfrFix", "startOffsetSeconds", "goToClipStart", "lockToInFrame", "promptRemoveVideo",
];

// Keep lil-gui's traversal order (menu search and automation) and the visible
// rows together. Leave the shared tools in their original relative order.
export function placeVideoMenuItem(item, order) {
    const parent = item.parent;
    item.videoMenuOrder = order;
    const rank = child => child.videoMenuOrder ?? Number.MAX_SAFE_INTEGER;
    const compare = (a, b) => rank(a) - rank(b);
    parent.children.sort(compare);
    (item.$children ? parent.folders : parent.controllers).sort(compare);
    const next = parent.children.slice(parent.children.indexOf(item) + 1)
        .find(child => child.domElement.parentNode === parent.$children);
    if (next) {
        parent.$children.insertBefore(item.domElement, next.domElement);
        parent._triggerMirrorRefresh();
    }
    return item;
}

export function updateVideoMenuTitle(view) {
    const folder = view.videoMenuFolder;
    if (!folder) return;
    const name = transportName(view.getCurrentVideoEntry()?.fileName || view.fileName || view.videoData?.filename) ?? "";
    folder.setTitleNote(name.length > 23 ? name.slice(0, 12) + "…" + name.slice(-9) : name, name);
}

export function addVideoControl(menu, view, property, ...args) {
    if (!view.videoMenuFolder) {
        const index = videoNumber(view.id);
        const folder = menu.addFolder("Video " + index).close();
        folder.$title.style.color = videoColor(index);
        view.videoMenuFolder = placeVideoMenuItem(folder, index);
        updateVideoMenuTitle(view);
    }
    return placeVideoMenuItem(view.videoMenuFolder.add(view, property, ...args), controlOrder.indexOf(property));
}
