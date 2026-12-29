// Executed in the page. Use a new custom scene for this group. Cameras and panes
// created by the last cases live until the disposable page closes.
export async function scene(h) {
    const {Globals: g, NodeMan: nodes, TrackManager: tracks, CustomManager: custom,
        UndoManager: history, Sit: sit} = window;
    const bar = g.menuBar;
    const main = nodes.get("mainView");
    const panel = slot => [...bar.persistentMenus].find(p => p._panelSlot === slot);
    function row(menu, key) {
        const rows = menu.controllersRecursive().filter(c => c.property === key);
        h.assert(rows.length === 1, menu._title + " expected one " + key + ", found " + rows.length);
        return rows[0];
    }

    // Route a secondary click through the document and the 3D view. Shift picks
    // ground even under a track, and supports scenes still waiting for tiles.
    function ground() {
        const rect = main.div.getBoundingClientRect();
        const targets = [];
        for (const [u, v] of [[.43, .61], [.58, .73], [.36, .77], [.63, .53]]) {
            const clientX = Math.round(rect.left + rect.width * u);
            const clientY = Math.round(rect.top + rect.height * v);
            const el = document.elementFromPoint(clientX, clientY);
            targets.push(el?.tagName + '.' + el?.className);
            if (!el || el.closest(".lil-gui, button, input, select")) continue;
            for (const type of ['pointerdown','pointerup']) {
                const event = new PointerEvent(type, {
                    bubbles: true, cancelable: true, clientX, clientY, button: 2, shiftKey: true,
                    pointerType: 'mouse', pointerId: 1, isPrimary: true, buttons: type === 'pointerdown' ? 2 : 0,
                });
                el.dispatchEvent(event);
            }
            const menu = bar.activeContextMenu;
            if (menu && menu === custom.groundContextMenu) return menu;
            menu?.destroy();
        }
        throw Error('No Ground at ' + rect.width + 'x' + rect.height + ' ' + targets.join(','));
    }

    // Use the location shown to the user as the reference for placement.
    function location(menu) {
        const widget = menu.domElement.querySelector(".custom-html-controller .widget");
        const values = widget?.innerText.match(/-?\d+\.\d+/g)?.map(Number);
        h.assert(values?.length === 5, "Missing ground coordinates or elevation");
        const [lat, lon, msl, hae, offset] = values;
        h.assert(Math.abs(hae - msl - offset) < .16, "Inconsistent ground height references");
        return {lat, lon, msl};
    }

    // Never unwind an earlier test's edits. Verify removal independently of the
    // number of undo entries made by individual controls in the popup.
    async function onGround(id, action, verify) {
        await h.test("ground-" + id, async () => {
            const depth = history.undoStack.length;
            try {
                const menu = ground();
                const at = location(menu);
                await h.click(row(menu, action));
                h.assert(!menu.domElement.isConnected, "Ground remained open after " + action);
                await verify(at);
            } finally {
                bar.activeContextMenu?.destroy();
                main.dismissSceneEditors();
                while (history.undoStack.length > depth) h.assert(history.undo(), "Scene undo failed");
            }
        });
    }

    for (const [label, nodeId, height] of [
        ["Camera", "fixedCameraPosition", 2], ["Target", "fixedTargetPositionWind", 0],
    ]) {
        for (const mode of ["Above", "OnGround"]) {
            const node = nodes.get(nodeId);
            const before = node._LLA.slice();
            const action = "set" + label + mode;
            await onGround(action, action, ({lat, lon, msl}) => {
                const [a, b, z] = node._LLA;
                h.assert(Math.abs(a - lat) < 1e-6 && Math.abs(b - lon) < 1e-6, "Wrong picked position");
                const expected = mode === "Above" ? before[2] : height + (node.agl ? 0 : msl);
                h.assert(Math.abs(z - expected) < .06, "Incorrect altitude in " + action);
                h.assert(history.undo() && node._LLA.every((v, i) => v === before[i]), "Position undo failed");
            });
        }
    }

    await onGround("pin", "dropPin", async () => {
        const editor = [...bar.persistentMenus].find(p => p.controllers.some(c => c.property === "arrowLength"));
        h.assert(editor, "Pin editor missing");
        const length = row(editor, "arrowLength");
        const pin = length.object;
        await h.set(row(editor, "text"), "Menu pin");
        h.assert(pin.text === "Menu pin" && editor.$title.textContent.includes("Menu pin"), "Pin title out of sync");
        const size = pin.arrowLength === 73 ? 41 : 73;
        await h.set(length, size);
        h.assert(pin.offset.y === size, "Pin arrow geometry did not move");
        await h.click(row(editor, "done"));
        h.assert(!editor.domElement.isConnected && nodes.exists(pin.id), "Done failed to close the editor and retain the pin");
    });

    const trackList = () => {
        const result = [];
        tracks.iterate((id, track) => result.push(track));
        return result;
    };
    const initial = new Set(trackList());
    await onGround("fixed-object", "addFixedObject", async ({lat, lon, msl}) => {
        const object = custom.getEditingObjectNode();
        h.assert(object?.fixedObjectPositionID && panel("object"), "Missing object editor or fixed position");
        const position = nodes.get(object.fixedObjectPositionID);
        const [a, b, z] = position._LLA;
        h.assert(Math.abs(a - lat) < 1e-6 && Math.abs(b - lon) < 1e-6 && Math.abs(z - msl) < .06,
            "Fixed object missed the ground location");
        h.assert(trackList().length === initial.size, "Fixed object created a track");
        main.dismissSceneEditors();
        h.assert(history.undo() && !nodes.exists(object.id) && !nodes.exists(position.id), "Orphaned fixed object");
        h.assert(history.redo() && nodes.get(object.id).fixedObjectPositionID === position.id && nodes.exists(position.id),
            "Redo lost the object's location");
    });

    for (const action of ["createSyntheticTrack", "createTrackWithObject", "addGroundedObject",
        "addFlyingObject", "addBalloon", "addKite"]) {
        await onGround(action, action, async () => {
            const track = await h.until(() => trackList().find(t => !initial.has(t)), "Track was not registered");
            h.assert(trackList().length === initial.size + 1, "Unexpected track count");
            const object = tracks.objectForTrack(track);
            h.assert(!!object === (action !== "createSyntheticTrack"), "Unexpected track to object link");
            if (action === "addKite" || action === "addBalloon") {
                h.assert(action === "addKite" ? track.isKite : track.isBalloon, "Wrong generated track");
            } else {
                h.assert(g.editingTrack === track && track.splineEditor.enable, "Spline editor inactive");
                const frames = track.splineEditor.frameNumbers;
                if (action.startsWith("add")) {
                    h.assert(frames.length === 2 && frames[0] === sit.aFrame && frames[1] === sit.bFrame,
                        "Track does not span In to Out");
                    h.assert(track.constantSpeed && track.splineEditorNode.altitudeLockEnabled &&
                        track.altitudeLockAGL === (action === "addGroundedObject"), "Wrong speed or altitude mode");
                } else {
                    h.assert(frames.length === 1, "Expected just the first keyframe");
                }
                if (action === "createTrackWithObject") {
                    // The link rows are installed by a deferred refresh after creation.
                    await h.until(() => track.guiFolder.controllers.some(c => c.property === "showObjectMenu"),
                        "Track did not link to its new object");
                    await h.click(row(track.guiFolder, "showObjectMenu"));
                    h.assert(custom.getEditingObjectNode() === object, "Opened another object");
                    await h.click(row(panel("object"), "showTrackMenu"));
                    h.assert(panel("object") && panel("track")?._mirrorSource === track.guiFolder,
                        "Track and object panels lost their pairing");
                    await h.set(row(panel("track"), "editMode"), false);
                    h.assert(!g.editingTrack && !track.splineEditor.enable, "Track editor still intercepts input");
                }
            }
            main.dismissSceneEditors();
            h.assert(history.undo() && !tracks.get(track.trackID, false) && (!object || !nodes.exists(object.id)),
                "Creation undo left a track or object");
        });
    }

    await onGround("tracks-in-look", "createSyntheticTrack", async () => {
        const track = g.editingTrack;
        const group = track.displayTrack.group;
        const look = nodes.get("lookView");
        const inLook = () => group.layers.test(look.camera.layers);
        const gate = h.get("contents", "Show Tracks in Look");
        const individual = row(track.guiFolder, "showInLook");
        const wasEnabled = custom.showTracksIn(look);
        h.assert(group.visible && !track.showInLook && !inLook(), "Expected a Main-only track");

        // The first click also opts the visible track in when Look has none.
        h.set(gate, true);
        h.assert(custom.showTracksLook && track.showInLook && inLook(), "Look did not include the new track");
        await h.until(() => individual.$input.checked, "Track checkbox did not reflect Show Tracks in Look");
        h.set(gate, false);
        h.assert(!custom.showTracksIn(look) && track.showInLook && inLook(), "Hiding tracks changed the track preference");
        h.click(h.get("contents", "Match Look View to Show Tracks"));
        await h.until(() => !individual.$input.checked, "Track checkbox did not follow Match Look View");
        h.assert(!track.showInLook && !inLook() && group.layers.test(main.camera.layers),
            "Matching Look visibility did not leave the track in Main only");
        if (wasEnabled) h.set(gate, true);
    });

    for (const [action, expected] of [["addOverlay", "overlay"], ["addGrid", "grid"], ["addRegion", "region"]]) {
        await onGround(expected, action, async () => {
            const overlay = g.editingOverlay;
            const editor = custom.overlayEditMenu;
            h.assert(overlay?.kindName === expected && editor?._mirrorSource === overlay.guiFolder,
                "Wrong ground editor");
            h.assert(overlay.getCornerLLAs().length === 4, "Expected a four-sided footprint");
            if (expected === "overlay") {
                await h.set(row(editor, "freeTransform"), true);
                h.assert(overlay.corners?.length === 4, "Free Transform did not materialize corners");
                await h.set(row(editor, "freeTransform"), false);
                h.assert(!overlay.corners, "Free Transform kept stale corners");
            } else if (expected === "grid") {
                const before = overlay.majorStep;
                await h.set(row(editor, "majorStep"), 50);
                h.assert(Math.abs(overlay.majorStep - before / 2) < 1e-5, "Incorrect grid spacing in scene units");
            }
            await h.set(row(editor, "editMode"), false);
            h.assert(!g.editingOverlay && !overlay.editMode, "Overlay stayed in edit mode");
        });
    }
    for (const [action, width] of [["addBuilding", 15], ["ground-ranch", 14.4], ["ground-garage-single", 3.9]]) {
        await onGround(action, action, async () => {
            const building = g.editingBuilding;
            h.assert(building?.editMode && custom.buildingEditMenu?._mirrorSource === building.guiFolder,
                "Building editor missing");
            const [a, b] = building.vertices;
            h.assert(Math.abs(a.position.distanceTo(b.position) - width) < .1, "Wrong building footprint width");
            if (action !== "addBuilding") h.assert(building.buildingType === action, "Wrong building preset");
        });
    }
    await onGround("clouds", "addClouds", async () => {
        const clouds = g.editingClouds;
        h.assert(clouds?.editMode && clouds.radiusHandle, "Cloud handles missing");
        const value = clouds.opacity === .35 ? .65 : .35;
        await h.set(row(custom.cloudsEditMenu, "opacity"), value);
        h.assert(Math.abs(clouds.cloudMesh.material.uniforms.opacity.value - value) < 1e-6, "Cloud shader unchanged");
    });

    await h.test("camera-second-look-binding", async () => {
        const first = nodes.get("lookView");
        await h.click(h.get("camera", "Add Camera"));
        await h.click(h.get("view", "Look Views", "Add Look View"));
        const second = nodes.get("lookView2");
        const camera = nodes.get("lookCamera2");
        h.assert(second.cameraNode === camera && first.cameraNode !== camera, "New pane used the wrong camera");
        second.setHeaderPinned(true);
        const menu = second.uiBar.titleMenu;
        const selector = row(menu, "cameraID");
        for (const owner of [first.cameraNode, camera]) {
            await h.set(selector, owner.id);
            h.assert(second.cameraNode === owner && second.controls.camera === owner.camera, "Stale pane controls");
            h.assert(first.cameraNode.id === "lookCamera", "Switched the first pane");
        }
        const original = nodes.get("WescamMXUI");
        const before = original.visible;
        const overlay = nodes.get("WescamMXUI2");
        const radio = menu.controllersRecursive().find(c => c.object === overlay && c.property === "visible");
        h.assert(radio?.$input.type === "radio", "Missing rebound overlay radio");
        h.touch(radio);
        h.reveal(radio).click();
        h.assert(overlay.visible && overlay.in.relativeTo === second && original.visible === before,
            "Overlay was shown on the wrong camera");
        const none = row(menu, "off");
        h.touch(none);
        h.reveal(none).click();
        h.assert(!overlay.visible && original.visible === before, "None cleared the wrong camera overlay");
        const effects = row(menu, "effectsEnabled");
        const link = row(menu, "linkDisplay");
        const previous = first.effectsEnabled;
        await h.set(effects, !second.effectsEnabled);
        h.assert(!second.linkDisplay && first.effectsEnabled === previous && second.effectsEnabled !== previous,
            "Display edit did not isolate Look 2");
        // Effects clears the link on the model. The header's .listen() checkbox
        // reflects that change on the next UI pass, before it can be clicked again.
        await h.until(() => !link.$input.checked, "Look 2 link checkbox did not clear");
        await h.set(link, true);
        h.assert(second.linkDisplay, "Second pane did not relink");
        await h.until(() => second.effectsEnabled === previous, "Relink did not restore Look 1 effects");
        menu.close();
        await h.click(h.get("view", "Look Views", "Tile Main and Looks"));
        h.assert(main.width === .5 && first.left === .5 && second.top === .5 && second.width === 1,
            "Three panes did not tile into two rows");
    });
}
