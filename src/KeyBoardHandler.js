import {isTextEntry} from "./NativeKeyRouting";
import {FileManager, Globals, gui, guiShowHide, NodeMan, setRenderOne, Sit, UndoManager} from "./Globals";
import {par, stopControlledPlayback} from "./par";
import {closeFullscreen, isFullscreen, openFullscreen} from "./utils";
import {Vector3} from "three";
import {EventManager} from "./CEventManager";
import {KeyframeRegistry} from "./CKeyframeRegistry";
import {nextStop, prevStop, timelineStops, TimelineMarkers} from "./TimelineMarkers";
import {updateFrameSlider} from "./nodes/CNodeFrameSlider";
import {exitTrackEditMode, hasOpenContextMenu} from "./TrackEditMode";
import {
    ALT_SHORTCUTS,
    altModifierOK,
    isAltRequired,
    isAltShortcut,
    isBareAltShortcut,
    isBareKeyOwned,
    shortcutLabel
} from "./AltShortcuts";
import {showViewMessage} from "./ViewMessage";
import {t} from "./i18n";
import {MODAL_OPEN_EVENT} from "./ModalKeyboard";
import {cycleObjectMoveMode} from "./ObjectMoveModes";

// The frames Shift+, / Shift+. stop at: timeline markers, the In and Out
// frames, and every keyframe published to the KeyframeRegistry.
function navigationStops() {
    return timelineStops([TimelineMarkers.frames(), KeyframeRegistry.getAllFrames(), Sit.aFrame, Sit.bFrame],
        Sit.frames - 1);
}

/* Usage examples

KeyMan.key("space").onDown((e, keyInfo) => console.log("Space pressed!"))
KeyMan.key("w").onUp(() => console.log("W released!"))
if (KeyMan.key("shift").held) { ... }
console.log(KeyMan.key("a").heldTime)

 */



class CKeyInfo {
    constructor(props = {}) {
        this.held = false
        this.triggered = false;
        this.downStartTime = this.timer()
        this.pressDuration = 0;
        this.allowRepeats = props.allowRepeats ?? false;
        this.callbackDown = null;
        this.callbackUp = null;
        this.repeatCount = 0;
    }

    onDown(callback) {
        this.callbackDown = callback
        return this;
    }

    onUp(callback) {
        this.callbackUp = callback
        return this;
    }

    timer() {
        return Date.now()
    }

    down(e) {
        if (!this.held) {
            this.held = true;
            this.triggered = true;
            this.downStartTime = this.timer()
            this.repeatCount = 0;
            if (this.callbackDown) {
                this.callbackDown(e, this);
            }
        } else if (this.allowRepeats) {
            this.repeatCount++;
            if (this.callbackDown) {
                this.callbackDown(e, this);
            }
        }
    }

    up(e) {
        if (this.held) {
            this.held = false;
            this.pressDuration = this.timer() - this.downStartTime
            if (this.callbackUp) {
                this.callbackUp(e, this);
            }
        }
    }

    get heldTime() {
        if (this.held) {
            return this.timer() - this.downStartTime
        }
        return 0;
    }
}


class CKeyBoardManager {
    constructor(props = {}) {
        this.keys = {}
        this.keyCodes = {}
    }

    key(key) {
        if (this.keys[key] === undefined) {
            this.keys[key] = new CKeyInfo()
        }
        return this.keys[key]
    }

    keyCode(keyCode) {
        if (this.keyCodes[keyCode] === undefined) {
            this.keyCodes[keyCode] = new CKeyInfo()
        }
        return this.keyCodes[keyCode]
    }

    isKeyHeld(key) {
        return this.keys[key]?.held ?? false;
    }

    isKeyCodeHeld(keyCode) {
        return this.keyCodes[keyCode]?.held ?? false;
    }

    handleKeyDown(e) {
        const key = e.key.toLowerCase();
        const keyCode = e.code;

        this.key(key).down(e);
        this.keyCode(keyCode).down(e);
    }

    handleKeyUp(e) {
        const key = e.key.toLowerCase();
        const keyCode = e.code;

        this.key(key).up(e);
        this.keyCode(keyCode).up(e);
    }

    clearAll() {
        for (const key in this.keys) {
            if (this.keys[key].held) {
                this.keys[key].up();
            }
        }
        for (const keyCode in this.keyCodes) {
            if (this.keyCodes[keyCode].held) {
                this.keyCodes[keyCode].up();
            }
        }
    }
}

const KeyMan = new CKeyBoardManager()
const clearModalKeys = () => KeyMan.clearAll();

export { KeyMan }

export function isKeyHeld(key) {
    return KeyMan.isKeyHeld(key.toLowerCase());
}

export function keyHeldTime(key) {
    return KeyMan.key(key.toLowerCase()).heldTime;
}

export function isKeyCodeHeld(code) {
    return KeyMan.isKeyCodeHeld(code);
}

export function wut() {
    return 1;
}

// For code that polls a held Alt shortcut each frame (C and X, ; and '): true when Alt is held,
// or when the "Require Alt for Shortcuts" setting is off. KeyMan never records Ctrl or Cmd (the
// keydown handler returns before it for those), and AltGr records as "altgraph", not "alt".
export function altShortcutHeld() {
    return !isAltRequired() || isKeyHeld("alt");
}

// "Key I to set In frame is now Option+I", in the first visible main view. On Windows and Linux,
// F and E are written "Alt+Shift+F" and "Alt+Shift+E" (AltShortcuts.js, shiftOffMac).
function showAltShortcutHint(code) {
    const shortcut = ALT_SHORTCUTS[code];
    const text = t("keyboard.altShortcut.hint", {
        key: shortcut.key,
        action: t(`keyboard.altShortcut.actions.${shortcut.action}`),
        shortcut: shortcutLabel(shortcut.key, {required: true, short: false}),
    });
    for (const id of ["mainView", "lookView", "video", "video2"]) {
        const view = NodeMan.get(id, false);
        if (view?.visible && view.div) {
            showViewMessage(view, text);
            return;
        }
    }
}

// a quickToggle is a more immediate mode UI toggle you can just use
export const toggles = {}
export const toggler = function (key, controller) {
    toggles[key] = controller;
}
// generic toggler that has a callback and some data that's passed to that callback
// along with the
export const genericToggles = {}
// a generic toggler just sets up a key/gui pair
// and calls the callback when there's a change
function togglerGeneric(key, data, gui, name, callback) {
    genericToggles[key] = {
        data: data,
        gui: gui,
        callback: callback,
        value: false,
        name: name,
    }
    const controller = gui.add(genericToggles[key], "value").name(name).listen().onChange(
        (newValue) => {
            genericToggles[key].callback(genericToggles[key], newValue)
        })
    genericToggles[key].guiController = controller;
    return controller;
}

// Returns the menu controller, so a caller can chain .tooltip() on it.
export function togglerNodes(key, nodes, gui, name, callback) {
    return togglerGeneric(key, nodes, gui, name, (toggle, value) => {
//        console.log(nodes)
        nodes.forEach(nodeName => {
//            ViewMan.get(n).setVisible(value);
            if (NodeMan.exists(nodeName)) {
                console.log("Toggling " + nodeName)

                const node = NodeMan.get(nodeName)
                console.log("Node:  " + node)

                node.setVisible(value);
            } else {
                console.warn("togglerNodes called with non-existant node "+nodeName)
            }
        })
        callback()
    })
}

// and it will be created if needed
export const quickToggles = {}

export function quickToggle(key, start = false, toggleGui = gui, tooltip = undefined) {
    if (quickToggles[key] === undefined) {
        quickToggles[key] = {gui: null, value: start};
        quickToggles[key].gui = toggleGui.add(quickToggles[key], "value").name(key).onChange(()=>{
            setRenderOne(true);
        })
        if (tooltip) quickToggles[key].gui.tooltip(tooltip);
    }
    return quickToggles[key].value
}

export function showHider(_ob, id, visible, key) {
    const ob = _ob;
    if (visible === undefined) visible = false;
    if (par[id] !== undefined && toggles[key] === undefined) {
        // the flag already exists, but no gui controller set up yet
        // so we use what is set up in there (e.g. it was serialized)
        visible = par[id]
    } else {
        par[id] = visible
    }
    ob.visible = visible
    ob.showHiderID = id;
    const con = toggles[key] ?? guiShowHide.add(par, id).listen();

    con.onChange(value => {
        if (value)
            ob.visible = true
        else
            ob.visible = false

        // if it's got a Three.js group then also set that.
        if (ob.group !== undefined) {
            ob.group.visible = ob.visible;
        }

    })

    if (key !== undefined) {
        toggles[key] = con
    }
    return con;
}

function isTextInputFocused() {
    return isTextEntry(document.activeElement);
}

export function initKeyboard() {
    document.addEventListener(MODAL_OPEN_EVENT, clearModalKeys);
    document.onkeydown = function (e) {

        // If focus is on a text input, don't process keyboard shortcuts
        // This allows normal text operations to work in input fields
        if (isTextInputFocused()) {
            return;
        }

        // A pointer drag can leave focus on the document. Route frame steps
        // (including repeats) before KeyMan starts stepping the scene itself.
        const script = Globals.scriptedVideo;
        if ((script?._previewing || script?.timeline?.panel?.active) && script.handleStepKey(e)) return;

        // Camera altitude keys must not scroll the page, including key repeats.
        if ((e.code === 'PageUp' || e.code === 'PageDown')
            && NodeMan.get("lookView", false)?.controls?.enabled) {
            e.preventDefault();
        }

        if (e.repeat && e.code !== 'Comma' && e.code !== 'Period') return;

        setRenderOne(true);

        const keyCode = e.code
        const key = e.key.toLowerCase()

        if (par.playbackLocked && !e.ctrlKey && !e.metaKey) {
            if (keyCode === 'Space') {
                e.preventDefault();
                stopControlledPlayback();
                return;
            }
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Comma', 'Period',
                'KeyG', 'KeyI', 'KeyO', 'Quote', 'Semicolon'].includes(keyCode)) {
                e.preventDefault();
                return;
            }
        }

        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && keyCode === 'KeyK') {
            e.preventDefault();
            document.dispatchEvent(new Event("sitrec-open-analysis"));
            return;
        }

        if ((e.ctrlKey || e.metaKey) && keyCode === 'KeyS') {
            e.preventDefault();
            if (FileManager && FileManager.handleSaveShortcut) {
                FileManager.handleSaveShortcut();
            } else if (FileManager && FileManager.saveSitchFromMenu) {
                FileManager.saveSitchFromMenu();
            }
            return;
        }

        if ((e.ctrlKey || e.metaKey) && keyCode === 'KeyO') {
            e.preventDefault();
            if (FileManager && FileManager.openBrowseDialog) {
                FileManager.openBrowseDialog();
            }
            return;
        }

        if ((e.ctrlKey || e.metaKey) && keyCode === 'KeyN') {
            e.preventDefault();
            if (FileManager && FileManager.newSitch) {
                FileManager.newSitch();
            }
            return;
        }

        // Handle undo/redo with Ctrl/Cmd modifiers
        if (UndoManager) {
            // Undo: Ctrl+Z or Cmd+Z
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && keyCode === 'KeyZ') {
                e.preventDefault();
                UndoManager.undo();
                return;
            }

            // Redo: Ctrl+Y or Cmd+Y or Ctrl+Shift+Z or Cmd+Shift+Z
            if ((e.ctrlKey || e.metaKey) && (keyCode === 'KeyY' || (e.shiftKey && keyCode === 'KeyZ'))) {
                e.preventDefault();
                UndoManager.redo();
                return;
            }
        }

        // On Mac, Ctrl+C/X/A don't natively copy/cut/select-all (only Cmd does).
        // Map Ctrl+C/X/A to their clipboard actions so both modifier keys work,
        // which also covers users who have swapped Ctrl and Cmd in system settings.
        if (e.ctrlKey && !e.metaKey) {
            if (keyCode === 'KeyC') { document.execCommand('copy'); e.preventDefault(); return; }
            if (keyCode === 'KeyX') { document.execCommand('cut'); e.preventDefault(); return; }
            if (keyCode === 'KeyA') { document.execCommand('selectAll'); e.preventDefault(); return; }
        }

        // Don't intercept other Ctrl/Cmd combos (e.g. Cmd+C for copy, Cmd+V for paste)
        // Let the browser handle them natively
        if (e.ctrlKey || e.metaKey) return;

        // Use the physical key: Option+M produces a different character on Mac.
        // Bare M remains available to tools and the legacy FAA marker shortcut.
        if (keyCode === 'KeyM' && e.altKey && !e.shiftKey
            && !e.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
            e.preventDefault();
            e.stopPropagation();
            cycleObjectMoveMode();
            return;
        }

        // Keys that need Alt (Option on a Mac) while "Require Alt for Shortcuts" is on. See
        // AltShortcuts.js for the list.
        const altShortcut = isAltShortcut(keyCode);
        if (isBareAltShortcut(e)) {
            // No hint for a key that an active tool uses bare (an Annotation tool letter in
            // Edit Mode, Point Track's ; and ').
            if (!isBareKeyOwned(keyCode)) showAltShortcutHint(keyCode);
            // I, O, F and U act in this handler, so a bare press stops here. The others go on
            // to KeyMan and the "keydown" listeners: their own code checks for Alt, Point Track
            // still needs to hear a bare ; and ', and a legacy manual camera reads a held E.
            // The E toggle is stopped below.
            if (['KeyI', 'KeyO', 'KeyF', 'KeyU'].includes(keyCode)) return;
        } else if (altShortcut && e.altKey && isAltRequired()) {
            // Without this the browser can act on the key too: on a Mac Option+I, E and U start
            // an accent (a dead key). On Windows and Linux, some browsers keep Alt+F and Alt+E
            // for their menu and never send them here, so the labels show Alt+Shift+F and
            // Alt+Shift+E there. Shift is not checked, so those reach the same code below.
            e.preventDefault();
        }

        if (keyCode === 'KeyI' || keyCode === 'KeyO') {
            const frame = Math.max(0, Math.min(Sit.frames - 1, Math.round(par.frame)));
            const before = [Sit.aFrame, Sit.bFrame];
            if (keyCode === 'KeyI') {
                Sit.aFrame = frame;
                if (Sit.aFrame > Sit.bFrame) Sit.bFrame = Sit.aFrame;
            } else {
                Sit.bFrame = frame;
                if (Sit.bFrame < Sit.aFrame) Sit.aFrame = Sit.bFrame;
            }
            const restore = ([a, b]) => {
                Sit.aFrame = a;
                Sit.bFrame = b;
                updateFrameSlider();
                NodeMan.recalculateAllRootFirst();
                EventManager.dispatchEvent("abFrameChanged");
            };
            const after = [Sit.aFrame, Sit.bFrame];
            restore(after);
            UndoManager?.recordState("Set playback limit", before, after, restore);
            e.preventDefault();
            return;
        }

        // Escape leaves track edit mode, but first closes any right-click menu that is open.
        if (keyCode === 'Escape' && Globals.editingTrack && !hasOpenContextMenu()) {
            exitTrackEditMode();
            e.preventDefault();
            return;
        }

        KeyMan.handleKeyDown(e);

        EventManager.dispatchEvent("keydown", {key: key, keyCode: keyCode, event: e});


        if (NodeMan.exists("mainCamera")) {

            const cameraNode = NodeMan.get("mainCamera")
            const c = cameraNode.camera;

            switch (keyCode) {
                case 'NumpadDecimal':
                    c.up.set(0, 1, 0);
                    cameraNode.resetCamera();
                    break

                // these numpad keys (intened to reset camera postiona) are largely useless right now
                // especially on Globes

                // case 'NumPad0':
                //     c.up.set(0, 1, 0);
                //     break;

                case 'Numpad1':
                    c.position.x = 0;
                    c.position.y = 0;
                    c.position.z = Sit.defaultCameraDist;  // 1300 works for 10°
                    c.up.set(0, 1, 0);

                    c.lookAt(new Vector3(0, 0, 0));
                    break;

                case 'Numpad7':
                    c.position.x = 0;
                    c.position.y = Sit.defaultCameraDist;
                    c.position.z = 0;
                    c.up.set(0, 1, 0);
                    //      c.up.x = 0;
                    //      c.up.y = 0;
                    //      c.up.z = -1;

                    c.lookAt(new Vector3(0, 0, 0));
                    break;

                case 'Numpad3':
                    c.position.x = Sit.defaultCameraDist;
                    c.position.y = 0;
                    c.position.z = 0;
                    c.up.set(0, 1, 0);

                    c.lookAt(new Vector3(0, 0, 0));
                    break;

                case 'Numpad9':
                    c.position.x = -c.position.x;
                    c.position.y = -c.position.y;
                    c.position.z = -c.position.z;

                    c.lookAt(new Vector3(0, 0, 0));
                    break;
            }
        }

        // and things that don't rely on the camera
        switch (keyCode) {


            case 'Space' :
                e.preventDefault();
                // a scripted-video preview owns the clock: space pauses/resumes
                // THAT, not the sim (which must stay paused under scripted control)
                if (Globals.scriptedVideo && Globals.scriptedVideo._previewing) {
                    Globals.scriptedVideo.togglePreviewPause();
                    break;
                }
                par.paused = !par.paused;
                break;

            case 'KeyU' :
                Globals.menuBar.toggleVisiblity();
                break;
            case 'KeyF':
                if (isFullscreen()) closeFullscreen();
                else openFullscreen()?.catch(error => console.warn("Could not enter full screen", error));
                break;

            // , / .  → single-step back/forward
            // < / >  (Shift+, / Shift+.) → previous / next timeline stop: a
            // timeline marker, the In or Out frame, or a keyframe some tool
            // has published (e.g. horizon extractor). If none brackets the
            // current frame, do nothing — feels less surprising than silently
            // falling back to single-step.
            case 'Comma':
                if (e.shiftKey) {
                    const prev = prevStop(navigationStops(), Math.floor(par.frame));
                    if (prev !== undefined) {
                        par.frame = prev;
                        par.paused = true;
                        setRenderOne(2);
                    }
                } else {
                    par.frame = Math.floor(par.frame-1);
                    if (par.frame < 0) par.frame = 0;
                    par.paused = true;
                    setRenderOne(2);
                }
                break;

            case 'Period':
                if (e.shiftKey) {
                    const next = nextStop(navigationStops(), Math.floor(par.frame));
                    if (next !== undefined) {
                        par.frame = next;
                        par.paused = true;
                        setRenderOne(2);
                    }
                } else {
                    par.frame = Math.floor(par.frame+1);
                    if (par.frame > Sit.frames - 1) par.frame = Sit.frames - 1;
                    par.paused = true;
                    setRenderOne(2);
                }
                break;

            // Delete key triggers delete for currently editing object
            case 'Delete':
            case 'Backspace':
                if (Globals.editingBuilding) {
                    e.preventDefault();
                    Globals.editingBuilding.deleteBuilding();
                } else if (Globals.editingClouds) {
                    e.preventDefault();
                    Globals.editingClouds.deleteClouds();
                } else if (Globals.editingOverlay) {
                    e.preventDefault();
                    Globals.editingOverlay.deleteOverlay();
                }
                break;

        }

        // A bare press of an Alt shortcut (E, C, X, a digit) gets here only to update the held
        // keys, so it must not also flip a toggle on the same letter.
        if (altShortcut && !altModifierOK(e)) return;

        // An Alt shortcut is looked up by its key, not by e.key: Option+E on a Mac gives "Dead".
        const toggleKey = altShortcut ? ALT_SHORTCUTS[keyCode].key.toLowerCase() : key;

        // now see if keycode is in the gui togglers array
        let guiController = toggles[toggleKey]
        if (guiController !== undefined) {
            const value = guiController.getValue();
            if (typeof value === "function") {
                // A menu button (E, Extend to Ground): run it, as a click does. setValue(!value)
                // would replace the method with false, and the button would then fail.
                value.call(guiController.object);
                guiController._callOnChange();
            } else {
                guiController.setValue(!value)
            }
        }

        guiController = quickToggles[toggleKey]
        if (guiController !== undefined) {
            guiController.setValue(!guiController.getValue())
        }

        const toggleData = genericToggles[toggleKey]
        if (toggleData !== undefined) {
            toggleData.guiController.setValue(!toggleData.guiController.getValue())
        }


    }

    document.onkeyup = function (e) {
        KeyMan.handleKeyUp(e);
    }

    window.onfocus = () => {
        KeyMan.clearAll();
    }


}
