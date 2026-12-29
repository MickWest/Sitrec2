// Only rotate complete splits of the scene. Inset, floating, aspect-locked
// and docked views keep the placement chosen by the author.
const near = (a, b) => Math.abs(a - b) < 0.002;

// Each column may contain a stack of panes. At least one must span the
// height so a second call in the same orientation cannot flip a grid back.
function columns(views) {
    const ordered = [...views].sort((a, b) => a.left - b.left);
    let right = 0;
    let fullHeight = false;
    while (ordered.length) {
        const first = ordered.shift();
        if (!near(first.left, right)) return false;
        right = first.left + first.width;
        const stack = [first];
        while (ordered.length && near(ordered[0].left, first.left)) stack.push(ordered.shift());
        if (stack.length === 1) fullHeight = true;
        let bottom = 0;
        for (const pane of stack.sort((a, b) => a.top - b.top)) {
            if (!near(pane.top, bottom) || !near(pane.left + pane.width, right)) return false;
            bottom = pane.top + pane.height;
        }
        if (!near(bottom, 1)) return false;
    }
    return fullHeight && near(right, 1);
}

function transpose({left, top, width, height}) {
    return {left: top, top: left, width: height, height: width};
}

export function orientSceneViews(manager, portrait) {
    const views = ["mainView", "video", "lookView", "video2"]
        .map(id => manager.get(id, false)).filter(v => v?.visible);
    if (views.length < 2 || views.length > 3 || manager.fullscreenView ||
        views.some(v => v.doubled || v.windowed || v.dockedSidebar || v.width <= 0 || v.height <= 0)) return false;
    const matches = panes => columns(portrait ? panes : panes.map(transpose));
    if (!matches(views)) {
        // Some saved scenes reserve the last column for notes. Include
        // that panel only when it completes the split, never a floating note.
        const notes = manager.get("notesView", false);
        if (!notes?.visible || notes.dockedSidebar || notes.doubled || notes.windowed ||
            notes.width <= 0 || notes.height <= 0) return false;
        // Older layouts can offset a full-height Notes panel below the menu
        // bar. Align it with the scene before that offset becomes a side gap.
        const rect = portrait ? notes : transpose(notes);
        if (!near(rect.height, 1) || Math.abs(rect.top) > .05 ||
            !columns([...views.map(v => portrait ? v : transpose(v)),
                {left: rect.left, top: 0, width: rect.width, height: 1}])) return false;
        if (portrait) notes.top = 0;
        else notes.left = 0;
        views.push(notes);
    }
    for (const view of views) Object.assign(view, transpose(view));
    for (const view of views) view.updateWH();
    return true;
}
