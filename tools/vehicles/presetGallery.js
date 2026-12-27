import {COMMON_OBJECTS, groupVehiclePresets} from "./catalog.js";

// A fingerprint of the thumbnail files, written by scripts/stampVehicleThumbnails.mjs.
const THUMBNAIL_VERSION = "6e8b674114";

export function modelThumbnail(id, base) {
    return new URL(`thumbnails/${id}.jpg?v=${THUMBNAIL_VERSION}`, base).href;
}

// The standalone preset chooser and Sitrec's object browser share a single
// expanded row. Its location follows the number of columns after resizing.
export function createPresetGallery(tiles, {selection, onSelect, onExpand = onSelect, onOpen}) {
    tiles.classList.add("preset-grid");
    let openFamily;
    const families = new Map();
    const drawer = document.createElement("section");
    drawer.id = "variants";
    // Place the disclosure below the whole clicked row, including after a resize.
    function positionDrawer() {
        const tile = families.get(openFamily)?.tile;
        if (!tile || !tiles.clientWidth) return;
        const columns = getComputedStyle(tiles).gridTemplateColumns.split(" ").length;
        const cards = [...tiles.children].filter(child => child !== drawer);
        const rowEnd = Math.ceil((cards.indexOf(tile)+1) / columns) * columns;
        const last = cards[Math.min(cards.length,rowEnd)-1];
        if (last && last.nextSibling !== drawer) last.after(drawer);
    }
    const tileObserver = new ResizeObserver(positionDrawer);
    tileObserver.observe(tiles);
    function markSelection() {
        for (const tile of tiles.querySelectorAll("[data-key]")) {
            tile.setAttribute("aria-pressed",String(tile.dataset.key === selection()));
        }
        for (const {tile, members} of families.values()) {
            const match = members.find(item => item.key === selection());
            tile.classList.toggle("contains-selected",!!match);
            const image = tile.querySelector("img");
            const thumbnail = (match ?? members[0]).thumbnail;
            if (image.src !== thumbnail) image.src = thumbnail;
        }
    }
    function showFamily(name, scroll = false) {
        const previous = families.get(openFamily);
        previous?.tile.setAttribute("aria-expanded","false");
        previous?.tile.removeAttribute("aria-controls");
        openFamily = name;
        drawer.remove();
        drawer.replaceChildren();
        const entry = families.get(name);
        if (!entry) return;
        entry.tile.setAttribute("aria-expanded","true");
        entry.tile.setAttribute("aria-controls",drawer.id);
        const heading = document.createElement("h3");
        heading.textContent = name;
        const close = document.createElement("button");
        close.textContent = "Collapse";
        close.onclick = () => {showFamily(); entry.tile.focus();};
        heading.append(close);
        drawer.setAttribute("aria-label",name);
        drawer.append(heading,...entry.members.map(item => makeTile(item)));
        positionDrawer();
        if (scroll) {
            const top = entry.tile.getBoundingClientRect().top - tiles.getBoundingClientRect().top;
            const height = entry.tile.offsetHeight + drawer.offsetHeight + 24;
            if (top < 0 || top + height > tiles.clientHeight) tiles.scrollTop += top - 4;
        }
    }
    function makeTile(item, family, members) {
        const tile = document.createElement("button"); tile.className = "tile";
        const image = document.createElement("img"); image.src = item.thumbnail; image.alt = "";
        image.width = 300; image.height = 200; image.loading = "lazy"; image.decoding = "async";
        const title = document.createElement("strong"); title.textContent = family ?? item.name;
        const category = document.createElement("span");
        tile.append(image,title,category);
        if (family) {
            families.set(family,{tile,members});
            tile.classList.add("family");
            tile.setAttribute("aria-expanded","false");
            category.textContent = `${members.length} models`;
            tile.onclick = () => {
                const expanding = openFamily !== family;
                showFamily(expanding ? family : undefined, true);
                // Redrawing an open family or collapsing it must keep the user's selection.
                if (expanding) onExpand(members[0]);
            };
        } else {
            tile.dataset.key = item.key;
            tile.setAttribute("aria-pressed",String(selection() === item.key));
            category.textContent = item.category;
            tile.onclick = () => onSelect(item);
            if (onOpen) tile.ondblclick = () => {if (selection() === item.key) onOpen();};
        }
        return tile;
    }
    function render(matches, {reset=false, group=true, common=false, emptyText="No objects match these filters."} = {}) {
        tiles.classList.toggle("common",common);
        if (common) matches = [...matches].sort((a,b) => COMMON_OBJECTS.indexOf(a.key) - COMMON_OBJECTS.indexOf(b.key));
        if (reset) {
            openFamily = undefined;
            tiles.scrollTop = 0;
        }
        const groups = group && !common ? groupVehiclePresets(matches) : matches.map(item => ({members:[item]}));
        families.clear();
        tiles.replaceChildren(...groups.map(({family,members}) => makeTile(members[0],family,members)));
        if (!matches.length) {
            const empty = document.createElement("p");
            empty.className = "empty";
            empty.textContent = emptyText;
            tiles.append(empty);
        }
        showFamily(families.has(openFamily) ? openFamily : undefined);
        markSelection();
        return `${matches.length} ${matches.length === 1 ? "model" : "models"}` +
            (families.size ? ` · ${families.size} ${families.size === 1 ? "family" : "families"}` : "");
    }

    return {render, markSelection, dispose:()=>tileObserver.disconnect()};
}
