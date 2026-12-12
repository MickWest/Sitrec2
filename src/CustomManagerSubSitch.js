/**
 * Sitch chapters: capture, restore, switch and serialize the chapters of a custom sitch
 * (File → Sitch Chapters). A chapter holds its own views, cameras, time and timeline
 * markers; the rest of the sitch is shared. In code and in saved sitches a chapter is a
 * "sub sitch" (subSitches, subSitchesData).
 *
 * Extracted from CustomSupport.js as a mixin. Methods are merged into
 * CCustomManager.prototype so `this` references the CCustomManager instance.
 */
import {
    FileManager, GlobalDateTimeNode, Globals, guiMenus, markSitchDirty, NodeMan,
    setNewSitchObject, setRenderOne, Sit, UndoManager,
} from "./Globals";
import {par} from "./par";
import {UIChangedFrame} from "./JetStuff";
import {ViewMan} from "./CViewManager";
import {showChoice, showError, showConfirm, showPrompt} from "./showError";
import {TimelineMarkers} from "./TimelineMarkers";
import {editTimelineMarkers} from "./TimelineMenu";
import {textSitchToObject} from "./RegisterSitches";
import {resolveURLForFetch} from "./SitrecObjectResolver";
import {meanSeaLevelOffset} from "./EGM96Geoid";
import {t} from "./i18n";

export const subSitchMethods = {
    clearSubSitches() {
        this.subSitches = undefined;
        this.currentSubIndex = 0;
        this.chapterRevertRequest = null;
        this.chapterBusy = false;
        this.chapterBaseline = null;
        this.chapterListFolder = null;
        this.subSitchFolder = null;
        this.subSaveFolder = null;
        this.subLoadFolder = null;
    },

    setupSubSitches() {
        this.clearSubSitches();
        this.subSitches = [];

        const folderName = t("custom.chapters.folder.label");
        this.subSitchFolder = guiMenus.file.addFolder(folderName).close()
            .tooltip(t("custom.chapters.folder.tooltip"));
        FileManager?.fileTweaksFolder?.moveAfter(folderName);
        this.subSitchFolder.add(this, "updateAndAddSubSitch").name(t("custom.chapters.addChapter.label"))
            .tooltip(t("custom.chapters.addChapter.tooltip"));
        this.subSitchFolder.add(this, "renameCurrentSubSitch").name(t("custom.chapters.renameChapter.label"))
            .tooltip(t("custom.chapters.renameChapter.tooltip"));
        this.subSitchFolder.add({deleteCurrentSubSitch: () => this.runChapterMenuAction(() => this.deleteCurrentSubSitch())},
            "deleteCurrentSubSitch").name(t("custom.chapters.deleteChapter.label"))
            .tooltip(t("custom.chapters.deleteChapter.tooltip"));
        this.subSitchFolder.add(this, "revertSitchChapters").name(t("custom.chapters.revert.label"))
            .tooltip(t("custom.chapters.revert.tooltip"));
        this.subSitchFolder.add(this, "loadChapterVersion").name(t("custom.chapters.restoreFromServer.label"))
            .tooltip(t("custom.chapters.restoreFromServer.tooltip"));
        this.subSitchFolder.add(this, "loadChapterFile").name(t("custom.chapters.restoreFromFile.label"))
            .tooltip(t("custom.chapters.restoreFromFile.tooltip"));
        // One button per chapter, rebuilt by rebuildSubSitchMenu.
        this.chapterListFolder = this.subSitchFolder.addFolder(t("custom.chapters.list.label"))
            .tooltip(t("custom.chapters.list.tooltip"));
        this.subSitchFolder.add(this, "addSatelliteMarkers").name(t("custom.chapters.satelliteMarkers.label"))
            .tooltip(t("custom.chapters.satelliteMarkers.tooltip"));
        this.setupSubSitchDetails();
        this.initializeFirstSubSitch();
    },

    initializeFirstSubSitch() {
        const state = this.captureSubSitchState();
        this.subSitches.push({
            name: t("custom.chapters.defaultName", {number: 1}),
            state: state
        });
        this.currentSubIndex = 0;
        this.rebuildSubSitchMenu();
    },

    setupSubSitchDetails() {
        // The kinds of data that a chapter captures and restores.
        // Format: kind: [defaultOn, ...patterns]
        // - defaultOn: 1 = enabled by default, 0 = disabled by default
        // - patterns: exact node ID match, or *pattern* for case-insensitive includes
        // The timeline markers are not nodes, so their kind has no patterns.
        this.subIncludes = {
            views: [1, "mainView", "lookView", "video", "video2", "chatView", "*View*"],
            cameras: [1, "*Camera*", "ptzAngles", "fovUI", "fovSwitch", "fovEditor", "headingEditor",
                "trackingWobbleController", "celestialController", "Fisheye", "orbitTargetSwitch",
                "orbitRadius", "orbitAltitude", "orbitStartAngle", "orbitPeriod",
                "anglesSwitch", "angelsSwitch"],
            dateTime: [1, "dateTimeStart", "*DateTime*"],
            measurement: [1, "globalMeasureA", "globalMeasureB"],
            markers: [1],
            others: [0, "lighting", "*Lighting*", "*Effect*", "*Target*", "targetObject", "traverseObject"]
        };

        this.subSaveEnabled = {};
        this.subLoadEnabled = {};
        for (const kind in this.subIncludes) {
            this.subSaveEnabled[kind] = this.subIncludes[kind][0] === 1;
            this.subLoadEnabled[kind] = true;
        }

        this.subSaveFolder = this.subSitchFolder.addFolder(t("custom.chapters.captureScope.label")).close()
            .tooltip(t("custom.chapters.captureScope.tooltip"));
        for (const kind in this.subIncludes) {
            this.subSaveFolder.add(this.subSaveEnabled, kind).name(t(`custom.chapters.scope.${kind}`)).listen()
                .tooltip(t("custom.chapters.captureScope.item"));
        }

        this.subLoadFolder = this.subSitchFolder.addFolder(t("custom.chapters.restoreScope.label")).close()
            .tooltip(t("custom.chapters.restoreScope.tooltip"));
        for (const kind in this.subIncludes) {
            this.subLoadFolder.add(this.subLoadEnabled, kind).name(t(`custom.chapters.scope.${kind}`)).listen()
                .tooltip(t("custom.chapters.restoreScope.item"));
        }
    },

    nodeMatchesPattern(nodeId, pattern) {
        const idLower = nodeId.toLowerCase();
        if (pattern.startsWith("*") && pattern.endsWith("*")) {
            const inner = pattern.slice(1, -1).toLowerCase();
            return idLower.includes(inner);
        }
        return nodeId === pattern;
    },

    nodeMatchesCategory(nodeId, category) {
        const patterns = this.subIncludes[category];
        for (let i = 1; i < patterns.length; i++) {
            if (this.nodeMatchesPattern(nodeId, patterns[i])) {
                return true;
            }
        }
        return false;
    },

    subSitchCategory(nodeId) {
        const node = NodeMan.get(nodeId, false);
        if (node?.excludeFromSubSitches || node?.skipModSerialize) return;
        // Each scope switch controls its own nodes. A camera track's graph view
        // is a View, and the Orbit Target switch is an explicit Camera input.
        const kinds = Object.keys(this.subIncludes);
        const base = nodeId.replace(/\d+$/, "");
        if (this.subIncludes.cameras.includes(base)) return "cameras";
        return kinds.find(kind => this.subIncludes[kind].includes(nodeId))
            ?? kinds.find(kind => this.nodeMatchesCategory(nodeId, kind));
    },

    shouldIncludeNodeForSave(nodeId, all = false) {
        const kind = this.subSitchCategory(nodeId);
        return kind !== undefined && (all || this.subSaveEnabled[kind]);
    },

    shouldIncludeNodeForLoad(nodeId) {
        return !!this.subLoadEnabled[this.subSitchCategory(nodeId)];
    },

    remapDeprecatedNodeId(id) {
        const deprecatedNodeIds = {
            // Typo fix: canonical node id is now anglesSwitch.
            // Keep this remap so older saved sitches still load.
            "angelsSwitch": "anglesSwitch",
            "osdTrackController": "osdDataSeriesController",
        };
        const remappedId = deprecatedNodeIds[id];
        if (!remappedId) return id;

        // Only remap when the current graph actually uses the new id.
        // Some legacy saved custom files still define the old node id in the base graph.
        const oldExists = NodeMan.exists(id);
        const newExists = NodeMan.exists(remappedId);
        if (newExists && !oldExists) {
            return remappedId;
        }
        return id;
    },

    getSubSitchNodes(all = false) {
        const nodeIds = [];

        NodeMan.iterate((id, node) => {
            if (node.modSerialize !== undefined) {
                if (this.shouldIncludeNodeForSave(id, all)) {
                    nodeIds.push(id);
                }
            }
        });

        return nodeIds;
    },

    // The state of the current chapter: the frame, the timeline markers (when the capture
    // scope includes them) and the mods of the nodes in the capture scope. all = true
    // captures every kind of data, whatever the scope.
    captureSubSitchState(all = false) {
        const state = {
            frame: par.frame,
            mods: {},
            focusTracks: {},
            lockTracks: {}
        };
        if (all || this.subSaveEnabled.markers) state.markers = TimelineMarkers.snapshot();

        const nodeIds = this.getSubSitchNodes(all);

        for (const id of nodeIds) {
            const node = NodeMan.get(id, false);
            if (node && node.modSerialize) {
                const nodeMod = node.modSerialize();
                // The Manual input can differ from the rendered pose (AGL, an offset,
                // Free Look or a track). Store its altitude in metres, independent of GUI units.
                if (id === "fixedCameraPosition" && node._LLA) {
                    state.manualCameraLLA = node._LLA.slice();
                } else if (/^fixedCameraPosition\d+$/.test(id) && node._LLA) {
                    (state.manualCameraPositions ??= {})[id] = node._LLA.slice();
                }
                if (nodeMod.rootTestRemove !== undefined) {
                    delete nodeMod.rootTestRemove;
                }
                if (Object.keys(nodeMod).length > 0) {
                    state.mods[id] = structuredClone(nodeMod);
                }

                if (node.focusTrackName !== undefined) {
                    state.focusTracks[id] = node.focusTrackName;
                }
                if (node.lockTrackName !== undefined) {
                    state.lockTracks[id] = node.lockTrackName;
                }
            }
        }

        return state;
    },

    restoreSubSitchState(state, previous = this.captureSubSitchState(true)) {
        if (!state?.mods || typeof state.mods !== "object" || Array.isArray(state.mods)) {
            throw new Error(t("custom.chapters.invalidState"));
        }
        const paused = par.paused;
        try {
            this.applySubSitchState(state);
        } catch (error) {
            // A failing mod can already have changed the live view or camera. Keep
            // the outgoing chapter usable and report the original failure.
            try {
                this.applySubSitchState(previous);
            } catch (rollbackError) {
                throw new AggregateError([error, rollbackError],
                    `Chapter restore failed (${error.message}). Restoring the previous setup also failed (${rollbackError.message}).`);
            } finally {
                par.paused = paused;
            }
            throw error;
        }
        UndoManager?.clear();
    },

    restoreManualCameraPosition(state, loadingSitch) {
        for (const [id, lla] of Object.entries(state.manualCameraPositions ?? {})) {
            if (/^fixedCameraPosition\d+$/.test(id) && state.mods[id] && this.shouldIncludeNodeForLoad(id)
                && Array.isArray(lla) && lla.length === 3 && lla.every(Number.isFinite)) {
                NodeMan.get(id, false)?.setLLAQuietly?.(...lla);
            }
        }
        const positionMod = state.mods.fixedCameraPosition;
        if (!positionMod || !this.shouldIncludeNodeForLoad("fixedCameraPosition")) return;
        const manual = NodeMan.get("fixedCameraPosition", false);
        if (!manual?.setLLAQuietly) return;
        const lla = state.manualCameraLLA;
        if (Array.isArray(lla) && lla.length === 3 && lla.every(Number.isFinite)) {
            manual.setLLAQuietly(...lla);
            return;
        }

        // Older chapters recorded the rendered pose only. On a full load the
        // sitch's Manual controls have the actual input, even below terrain.
        if (loadingSitch && Sit.mods?.[manual.guiLat?.id]) return;
        const camera = state.mods.lookCamera;
        if (state.mods.cameraTrackSwitch?.choice !== "fixedCamera" || positionMod.agl || manual.in?.wind
            || camera?.freeLook || camera?.switchToGroundTrackFrame || camera?.positionOffsetX
            || camera?.positionOffsetY || camera?.positionOffsetZ || NodeMan.get("lookCamera", false)?.in?.altAdjust) return;
        const pose = camera?.startPosLLA;
        if (Array.isArray(pose) && pose.length === 3 && pose.every(Number.isFinite)) {
            const [lat, lon, hae] = pose;
            manual.setLLAQuietly(lat, lon, hae - meanSeaLevelOffset(lat, lon));
        }
    },

    // Apply a snapshot without firing user-edit handlers as source switches change.
    applySubSitchState(state) {
        state = structuredClone(state);
        // Older chapters captured PTZ/camera FOV but omitted the GUI input
        // that drives it. Restore that input too, or the next controller apply
        // immediately replaces the saved zoom with the outgoing chapter's zoom.
        const savedFOV = state.mods.ptzAngles?.fov ?? state.mods.lookCamera?.fov;
        if (!state.mods.fovUI && Number.isFinite(savedFOV) && NodeMan.exists("fovUI")) {
            state.mods.fovUI = {...NodeMan.get("fovUI").modSerialize(), value: savedFOV};
        }

        const resolveNode = (rawId, entries) => {
            const id = this.remapDeprecatedNodeId(rawId);
            if (rawId !== id && entries[id] !== undefined) return;
            if (this.shouldIncludeNodeForLoad(id)) return NodeMan.get(id, false);
        };
        const mods = Object.entries(state.mods).map(([id, mod]) => [resolveNode(id, state.mods), mod])
            .filter(([node]) => node?.modDeserialize);
        const restoresViews = mods.some(([node]) => ViewMan.exists(node.id));
        const previousRecalculate = Globals.dontRecalculate;
        const previousDeserializing = Globals.deserializing;
        Globals.dontRecalculate = true;
        Globals.deserializing = true;
        try {
            // Controllers and date-dependent mods must see the incoming frame.
            if (Number.isFinite(state.frame)) {
                par.frame = Math.max(0, Math.min(Sit.frames - 1, Math.round(state.frame)));
            }
            if (restoresViews) ViewMan.setFullscreenView(null);
            for (const [node, mod] of mods) {
                if (previousDeserializing && Globals.timeOverride && node.id === "dateTimeStart") continue;
                node.modDeserialize(mod);
            }
            this.restoreManualCameraPosition(state, previousDeserializing);
            for (const [entries, property] of [[state.focusTracks, "focusTrackName"], [state.lockTracks, "lockTrackName"]]) {
                for (const [id, name] of Object.entries(entries ?? {})) {
                    const node = resolveNode(id, entries);
                    if (node) node[property] = name;
                }
            }
            if (restoresViews) ViewMan.restoreFullscreenFromMods();
        } finally {
            Globals.dontRecalculate = previousRecalculate;
            Globals.deserializing = previousDeserializing;
        }

        if (!previousRecalculate) {
            for (const [node] of mods) node.recalculateCascade();
        }
        if (Array.isArray(state.markers) && this.subLoadEnabled.markers) {
            TimelineMarkers.restore(state.markers);
        }
        if (Number.isFinite(state.frame)) {
            // A video's start offset in the chapter can change the timeline length, so
            // the frame was clamped to the old length above. Clamp it again to the new one.
            par.frame = Math.max(0, Math.min(Sit.frames - 1, Math.round(state.frame)));
            UIChangedFrame();
        }
        setRenderOne(true);
    },

    pushNewSubSitch(state) {
        markSitchDirty();
        let number = this.subSitches.length + 1;
        let name = t("custom.chapters.defaultName", {number});
        while (this.subSitches.some(chapter => chapter.name === name)) {
            name = t("custom.chapters.defaultName", {number: ++number});
        }
        this.subSitches.push({
            name,
            state: state
        });

        this.currentSubIndex = this.subSitches.length - 1;
        this.rebuildSubSitchMenu();
    },

    updateAndAddSubSitch() {
        if (this.chapterBusy) return;
        const current = this.subSitches[this.currentSubIndex];
        const state = this.captureSubSitchState();
        current.state = current.captureAll ? this.captureSubSitchState(true) : structuredClone(state);
        this.pushNewSubSitch(state);
        UndoManager?.clear();
    },

    saveCurrentSubSitch() {
        if (this.subSitches.length > 0 && this.currentSubIndex >= 0) {
            const chapter = this.subSitches[this.currentSubIndex];
            chapter.state = this.captureSubSitchState(chapter.captureAll === true);
        }
    },

    switchToSubSitch(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.subSitches.length) return;
        if (index === this.currentSubIndex) return;
        if (this.chapterBusy) return;

        const outgoing = this.subSitches[this.currentSubIndex];
        const state = this.captureSubSitchState(outgoing.captureAll === true);
        this.restoreSubSitchState(this.subSitches[index].state);
        outgoing.state = state;
        this.currentSubIndex = index;
        markSitchDirty();
        this.rebuildSubSitchMenu();
    },

    async renameCurrentSubSitch() {
        if (this.chapterBusy || this.subSitches.length === 0) return;
        this.chapterBusy = true;
        const generation = Globals.loadGeneration;
        try {
            const currentSub = this.subSitches[this.currentSubIndex];
            // showPrompt, not native prompt(): non-blocking, styled to match the app, and
            // it resolves to null under Globals.validationMode so headless runs don't hang.
            const newName = await showPrompt(t("custom.chapters.renamePrompt"), {
                title: t("custom.chapters.renameTitle"),
                defaultValue: currentSub.name,
            });

            if (generation !== Globals.loadGeneration) return;
            if (newName && newName.trim()) {
                markSitchDirty();
                currentSub.name = newName.trim();
                this.rebuildSubSitchMenu();
            }
        } finally {
            if (generation === Globals.loadGeneration) this.chapterBusy = false;
        }
    },

    async deleteCurrentSubSitch() {
        if (this.chapterBusy) return;
        if (this.subSitches.length <= 1) {
            showError(t("custom.chapters.keepOne"));
            return;
        }

        this.chapterBusy = true;
        const generation = Globals.loadGeneration;
        try {
            const currentSub = this.subSitches[this.currentSubIndex];
            if (!await showConfirm(t("custom.chapters.deleteConfirm", {name: currentSub.name}),
                {title: t("custom.chapters.deleteTitle")})) return;
            if (generation !== Globals.loadGeneration) return;

            const nextIndex = this.currentSubIndex === this.subSitches.length - 1 ? this.currentSubIndex - 1 : this.currentSubIndex + 1;
            this.restoreSubSitchState(this.subSitches[nextIndex].state);
            markSitchDirty();
            this.subSitches.splice(this.currentSubIndex, 1);
            this.currentSubIndex = nextIndex > this.currentSubIndex ? nextIndex - 1 : nextIndex;
            this.rebuildSubSitchMenu();
        } finally {
            if (generation === Globals.loadGeneration) this.chapterBusy = false;
        }
    },

    async runChapterMenuAction(action) {
        try {
            await action();
        } catch (error) {
            showError(t("custom.chapters.restoreError"), error);
        }
    },

    // One button per chapter in the Chapters folder; "● " marks the current one. They are
    // ordinary lil-gui controls, so a floating copy of the menu and the Sitrec API can use them.
    rebuildSubSitchMenu() {
        for (const controller of [...this.chapterListFolder.controllers]) {
            controller.destroy();
        }
        this.subSitches.forEach((chapter, index) => {
            const current = index === this.currentSubIndex;
            const switchChapter = () => this.runChapterMenuAction(() => this.switchToSubSitch(index));
            this.chapterListFolder.add({switchChapter}, "switchChapter")
                .name(current ? "● " + chapter.name : chapter.name)
                .tooltip(t(current ? "custom.chapters.currentChapter" : "custom.chapters.switchTo"));
        });
    },

    // Add a timeline marker at each rise and each set, between the first and the last frame,
    // of each satellite shown in the sky. Like any marker, they belong to the current chapter.
    addSatelliteMarkers() {
        const ephemeris = NodeMan.get("ephemerisView", false);
        if (!ephemeris) {
            showError(t("custom.chapters.noSatelliteData"));
            return;
        }
        const crossings = ephemeris.horizonCrossings(GlobalDateTimeNode.frameToMS(0), GlobalDateTimeNode.frameToMS(Sit.frames - 1));
        if (!crossings.length) {
            showError(t("custom.chapters.noCrossings"));
            return;
        }
        const entries = crossings.map(({sat, timeMS, rising}) => ({
            frame: GlobalDateTimeNode.msToFrame(timeMS),
            label: t(rising ? "custom.chapters.satelliteRises" : "custom.chapters.satelliteSets", {name: sat.name || sat.number}),
        }));
        editTimelineMarkers(t("custom.chapters.satelliteMarkers.label"), () => TimelineMarkers.addPredicted(entries));
    },

    markChapterBaseline(serialized) {
        if (this.subSitches) this.chapterBaseline = serialized || this.getCustomSitchString(true, {keepTemplateOptions: true});
    },

    async revertSitchChapters() {
        if (this.chapterBusy || !this.chapterBaseline) return;
        this.chapterBusy = true;
        const generation = Globals.loadGeneration;
        try {
            if (!await showConfirm(t("custom.chapters.revertConfirm"), {title: t("custom.chapters.revertTitle")})) return;
            if (generation !== Globals.loadGeneration) return;
            const request = textSitchToObject(this.chapterBaseline);
            this.chapterRevertRequest = request;
            setNewSitchObject(request);
            // Keep chapter actions locked until setup of the reloaded sitch.
            return;
        } finally { if (generation === Globals.loadGeneration && !Globals.newSitchObject) this.chapterBusy = false; }
    },

    async loadChapterFile() {
        if (this.chapterBusy) return;
        this.chapterBusy = true;
        const generation = Globals.loadGeneration;
        const current = this.subSitches[this.currentSubIndex];
        try {
            const file = await new Promise(resolve => {
                const input = document.createElement("input");
                input.type = "file"; input.accept = ".json,.js";
                input.onchange = () => resolve(input.files[0] || null);
                input.oncancel = () => resolve(null);
                input.click();
            });
            if (!file || generation !== Globals.loadGeneration) return;
            const text = await file.text();
            if (generation !== Globals.loadGeneration) return;
            await this.restoreChapterFromData(textSitchToObject(text).subSitchesData, current, generation);
        } catch (error) {
            if (generation === Globals.loadGeneration) showError(t("custom.chapters.restoreFileError"), error);
        }
        finally { if (generation === Globals.loadGeneration) this.chapterBusy = false; }
    },

    async restoreChapterFromData(data, current, generation) {
        const chapters = this.savedChapters(data);
        if (!chapters.length) { showError(t("custom.chapters.noChapters")); return; }
        const index = await this.chooseChapterOption(t("custom.chapters.chooseChapter"), chapters.map(chapter => chapter.name));
        if (index === null || generation !== Globals.loadGeneration) return;
        const chapter = chapters[index];
        if (!chapter?.state?.mods) throw new Error(t("custom.chapters.invalidState"));
        if (!await showConfirm(t("custom.chapters.restoreConfirm", {source: chapter.name, target: current.name}),
            {title: t("custom.chapters.restoreTitle")})) return;
        if (generation !== Globals.loadGeneration) return;
        // The recovery chapter keeps everything that the restore can overwrite, so it
        // captures every kind of data, now and whenever it is visited, left or saved.
        const recovery = {
            name: t("custom.chapters.recoveryName", {name: current.name}),
            captureAll: true,
            state: this.captureSubSitchState(true),
        };
        this.restoreSubSitchState(chapter.state, recovery.state);
        this.subSitches.push(recovery);
        this.saveCurrentSubSitch();
        markSitchDirty();
        this.rebuildSubSitchMenu();
    },

    // Ask which of `labels` to use. Resolves to its index, or null when cancelled.
    chooseChapterOption(message, labels) {
        return showChoice(message, {
            title: t("custom.chapters.chooseTitle"),
            options: [
                ...labels.map((label, index) => ({label, value: index})),
                {label: t("custom.chapters.cancel"), value: null, cancel: true},
            ],
        });
    },

    async loadChapterVersion() {
        if (this.chapterBusy) return;
        this.chapterBusy = true;
        const current = this.subSitches[this.currentSubIndex];
        const generation = Globals.loadGeneration;
        try {
            const versions = Sit.sitchName ? await FileManager.getVersions(Sit.sitchName) : [];
            if (generation !== Globals.loadGeneration) return;
            if (!versions?.length) { showError(t("custom.chapters.noServerVersions")); return; }
            const choice = await this.chooseChapterOption(t("custom.chapters.chooseVersion"), [...versions].reverse().map(v => String(v.version || v.url || v.ref)));
            if (generation !== Globals.loadGeneration || choice === null) return;
            const version = versions[versions.length - 1 - choice];
            const response = await fetch(await resolveURLForFetch(version.ref || version.url));
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const text = await response.text();
            if (generation !== Globals.loadGeneration) return;
            const data = textSitchToObject(text).subSitchesData;
            await this.restoreChapterFromData(data, current, generation);
        } catch (error) {
            if (generation === Globals.loadGeneration) showError(t("custom.chapters.restoreError"), error);
        }
        finally { if (generation === Globals.loadGeneration) this.chapterBusy = false; }
    },

    serializeSubSitches() {
        // Only setup() makes the chapters, and setup() runs only for a custom or a modded
        // sitch. The empty start sitch (?action=browse) is neither, but the end of its
        // load still writes the chapter baseline. With no chapters, write no chapter data.
        if (!this.subSitches) return undefined;
        this.saveCurrentSubSitch();
        return {
            subSitches: this.subSitches,
            currentSubIndex: this.currentSubIndex
        };
    },

    savedChapters(data) {
        if (!Array.isArray(data?.subSitches)) return [];
        return data.subSitches.flatMap((chapter, index) => {
            const mods = chapter?.state?.mods;
            if (!mods || typeof mods !== "object" || Array.isArray(mods)) return [];
            const name = typeof chapter.name === "string" && chapter.name.trim()
                ? chapter.name : t("custom.chapters.defaultName", {number: index + 1});
            return [{...chapter, name}];
        });
    },

    deserializeSubSitches(data) {
        if (!this.subSitches) return;
        const chapters = this.savedChapters(data);
        if (!chapters.length) return;
        const selected = data.subSitches[data.currentSubIndex];
        this.currentSubIndex = Math.max(0, chapters.findIndex(chapter => chapter.state === selected?.state));
        this.subSitches = structuredClone(chapters);
        try {
            this.restoreSubSitchState(this.subSitches[this.currentSubIndex].state);
        } catch (error) {
            // The full sitch has already loaded its own mods. A damaged chapter
            // must not abort the rest of setup and strand the whole scene.
            showError(t("custom.chapters.restoreError"), error);
        }
        this.rebuildSubSitchMenu();
    },
};
