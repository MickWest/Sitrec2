import {bindControllerUndo} from "../ControllerUndo";
import {CNode} from "./CNode";
import {addOptionToGUIMenu, relabelOptionInGUIMenu, removeOptionFromGUIMenu} from "../lil-gui-extras";
import {isConsole, isLocal} from "../configUtils";
import {Globals, markSitchDirty, NodeMan, Sit} from "../Globals";
import {assert} from "../assert";
import {EventManager} from "../CEventManager";

class CNodeSwitch extends CNode {
    constructor(v, _gui) {
        super(v);
        this.choice = v.default; // this is the key of the entry in choices
        this.pendingChoice = null; // deferred choice from modDeserialize when option is not available yet
        this.onChangeCallback= v.onChange; // function to call when choice changes

                this.desc = v.desc;

//        console.log("CNodeSwitch:constructor "+this.id)
//        console.log(JSON.stringify(v, null, 2))

        this.setGUI(v, _gui)


        if (this.choice === undefined) {
            this.selectValidChoice();
        }

        assert(this.choice === null || this.inputs[this.choice] !== undefined, "CNodeSwitch: choice not found in inputs, choice="+this.choice)

        // in console mode the gui is not defined but we stil use 'frames'
        if (this.choice === null || this.inputs[this.choice].frames === 0) {
            this.frames = Sit.frames
            this.useSitFrames = true;
            //console.log("Using Sit.frames for CNodeSwitch"+this.id)
        } else {
            //console.warn("CNodeSwitch: setting frames to "+this.inputs[this.choice].frames)
            this.frames = this.inputs[this.choice].frames
        }



        // add the menu if the gui is defined
        if (this.gui !== undefined) {
            this.guiOptions = {}

            // Optional per-option DISPLAY-label overrides: { optionKey: "Shown Label" }.
            // lil-gui's OptionController is index-based — it shows _names[index] for the
            // value at _values[index] — so we can show a friendlier label while still
            // storing the original key in `this.choice`. This is display-only: the choice
            // value, serialization, wiring, and `this.inputs` keys are all unchanged.
            // (e.g. fovSwitch shows its single "userFOV" option as "Manual".)
            this.guiLabels = v.labels ?? {};

            // build the list of "label","key" pairs for the gui drop-down menu
            Object.keys(this.inputs).forEach(key => {
                const label = this.guiLabels[key] ?? key;
                this.guiOptions[label] = key

                // if any of the inputs are controllers, then this switch is a controller
                if (this.inputs[key].isController) {
                    this.isController = true
                }


                //          assert(this.frames === this.choiceList[key].frames,"Frame number mismatch "+
                //              this.frames + key + this.choiceList[key].frames)
            })
            this.controller = this.gui.add(this, "choice", this.guiOptions)
                .name((isLocal?"*":"") + v.desc)
                .onChange((newValue) => {   // using ()=> preserves this
                    // During disposeEverything, selectValidChoice may trigger this
                    // but we should not run side-effects on a half-torn-down graph
                    if (Globals.disposing) return;

                    this.choiceChanged();

                    // if the inputs are controllers
                    // then we need to recalculate the output nodes
                    // of the selected controller
                    // because this switch won't do it
                    for (const key in this.inputs) {
                        if (key === this.choice) {
                            if (this.inputs[key].isController) {
                                console.warn("CNodeSwitch:onChange: selected input "+key+" is a controller, so recalculating ALL")
                                //this.inputs[key].recalculateCascade()
                                NodeMan.recalculateAllRootFirst(false); // patch to recalculate all nodes
                                break
                            } else {
                               // console.log("CNodeSwitch:onChange: selected input "+key+" is not a controller, so not recalculating")
                            }
                        }
                    }

                    //this.recalculateCascade()
                    this.recalculateCascade(undefined, false, 0, false)

                    // this is a bit odd, as it's calling the callback with the selected object
                    // I think nothing uses it except form the Zoom To Track button
                    if (this.onChangeCallback !== undefined) {
                        this.onChangeCallback(this.getObject())
                    }
                    EventManager.dispatchEvent("Switch.onChange."+this.id, this.choice)
                    markSitchDirty();

                })

            const id = this.id;
            bindControllerUndo(this.controller, () => this.choice, value => NodeMan.get(id).selectOption(value));
            if (v.tooltip) {
                this.controller.tooltip(v.tooltip);
            }

            this.exportable = v.exportable
            if (this.exportable) {
                NodeMan.addExportButton(this, "exportTrackCSV")
                NodeMan.addExportButton(this, "exportTrackKML")
            }
        } else if(!isConsole) {
            console.warn("No gui for CNodeSwitch - this is probably not what you want")
        }
        this.choiceChanged()
        this.recalculate()
    }

    // The choice is not set, or invalid, so set it to the first available choice
    selectValidChoice() {
        if (Object.keys(this.inputs).length > 0) {
            this.choice = Object.keys(this.inputs)[0]
        } else {
            this.choice = null; // no choices avaialable, so allow a null value until later (for an empty menu)
        }
    }

    serialize() {

    }

    // different approach to serialization
    // we assume the object is going to be set up as before
    // then we just serialize the changes we need to make to the object
    modSerialize() {
        return {
            ...super.modSerialize(),
            choice: this.choice,
        }
    }

    // then when loading, we just deserialize the changes to an existing node
    // in this case the switch options will be set up as a result of loading the files
    // so we just need to set the choice (the selected option)
    modDeserialize(v) {
        super.modDeserialize(v);
        // Loading a track can temporarily hide a source (e.g. Orbit Target).
        // Restoring the same choice skips choiceChanged, so restore its row too.
        if (v.visible !== undefined && this.controller?._hidden === this.visible) {
            this.controller.show(this.visible);
        }

        if (v.choice === "Satellite") {
            // check to see if the TLE data is loaded
            // if it is not loaded, then we need to wait for it to be loaded
            // and then set the choice to the first available choice

            const TlEData = NodeMan.get("NightSkyNode", false)?.TLEData;

            if (TlEData === undefined) {
                // TLE data is not loaded, so we need to wait for it to be loaded
                // and then set the choice to the first available choice
                console.warn("CNodeSwitch:modDeserialize: TLE data not loaded, waiting for it to be loaded")
                this.choice = null; // set to null so that we can select the first available choice later
                // as the Satellite choice is not valid until the TLE data is loaded
                this.selectValidChoice();

                // add an event listener to wait for the TLE data to be loaded
                // and then set the choice to Satellite
                EventManager.addEventListener("tleLoaded", () => {
                    console.log("CNodeSwitch:modDeserialize: TLE data loaded, setting choice 'Satellite''")

                    this.choice = "Satellite";
                    this.selectOption(this.choice);
                    return true; // stop listening to this event
                })

            } else {
                this.selectOptionQuietly(v.choice);
            }

        } else {
            // Some options (e.g. file-driven choices) may not exist yet during deserialization.
            // Remember the intended choice and apply it later when addOption() registers it,
            // so load order does not force users to manually re-select.
            if (this.inputs[v.choice] === undefined) {
                this.pendingChoice = v.choice;
                console.warn(`CNodeSwitch(${this.id}): deferring missing choice '${v.choice}' until option is added`);
                // Try immediate compatibility remap in case options are already present.
                this.applyPendingChoiceIfAvailable();
            } else {
                this.pendingChoice = null;
                this.selectOptionQuietly(v.choice);
            }
        }
    }

    dispose() {
        if (this.controller !== undefined) {
            this.controller.destroy()
        }
        super.dispose()
    }

    exportTrackCSV(inspect = false) {
        const choiceNode = this.exportTrackSource ?? this.inputs[this.choice];
        if (choiceNode.exportTrackCSV !== undefined) {
            return choiceNode.exportTrackCSV(inspect)
        } else {
            if (inspect) {
                console.error("CNodeSwitch:exportTrackCSV: selected node "+this.choice+" has no exportTrackCSV function")
            }
        }
    }

    exportTrackKML(inspect = false) {
        const choiceNode = this.exportTrackSource ?? this.inputs[this.choice];
        if (choiceNode.exportTrackKML !== undefined) {
            return choiceNode.exportTrackKML(inspect)
        } else {
            if (inspect) {
                console.error("CNodeSwitch:exportTrackKML: selected node "+this.choice+" has no exportTrackKML function")
            }
        }
    }


    hide() {
        return this.show(false);
    }

    show(visible = true) {
        super.show(visible);
        this.controller?.show(visible);
        return this;
    }

    // A runtime option can carry a display-only `label` (the GUI shows it while the
    // stored `choice` keeps `option` as the key) — same display/value split as the
    // static `labels` map. e.g. "orbitCamera" shown as "Orbit", "Angles_N123" as
    // "N123 angles". guiLabels is the single source of truth for the display name, so
    // removeOption can find the right GUI row.
    addOption(option, value, label = undefined) {
        this.addInput(option, value)
        if (this.guiLabels === undefined) this.guiLabels = {};
        if (label !== undefined) this.guiLabels[option] = label;
//        console.log("+++ ADDING   "+option+" to   "+this.id)
        addOptionToGUIMenu(this.controller, this.guiLabels[option] ?? option, option)
        this.applyPendingChoiceIfAvailable();
        this.onOptionChanged?.(option);
    }

    // Change the label shown for an option; its key and the stored choice stay the same.
    // A label equal to the key is dropped, so the option shows its key as before.
    setOptionLabel(option, label) {
        if (this.inputs[option] === undefined || this.guiLabels === undefined) return;
        if (label === undefined || label === option) delete this.guiLabels[option];
        else this.guiLabels[option] = label;
        if (this.controller) relabelOptionInGUIMenu(this.controller, option, label ?? option);
        this.onOptionChanged?.(option);
    }

    removeOption(option, dontSelectFirst=false) {
        if (this.inputs[option] !== undefined) {
//            console.log("--- REMOVING "+option+" from "+this.id)
            this.removeInput(option)
            removeOptionFromGUIMenu(this.controller, this.guiLabels?.[option] ?? option)
        }

        if (!dontSelectFirst && this.choice === option) {
            // if the choice is being removed, then select the first available choice
            this.selectFirstOption();
        }
        this.onOptionChanged?.(option, dontSelectFirst);
    }

    replaceOption(option, value) {
        this.removeOption(option, true) // don't select first option if is this is the current option, as we are replacing it
        this.addOption(option, value)
    }

    applyPendingChoiceIfAvailable() {
        if (!this.pendingChoice) return;
        if (this.inputs[this.pendingChoice] !== undefined) {
            const choice = this.pendingChoice;
            this.pendingChoice = null;
            this.selectOptionQuietly(choice);
            return;
        }

        // Backward-compatibility patch for legacy custom saves where fovSwitch
        // stored an old track-key format that no longer matches current imports.
        // If there is exactly one track option, map the pending legacy key to it.
        if (this.id === "fovSwitch" && this.pendingChoice.startsWith("Track_")) {
            const trackOptions = Object.keys(this.inputs).filter(k => k.startsWith("Track_"));
            if (trackOptions.length === 1) {
                const remappedChoice = trackOptions[0];
                console.warn(`CNodeSwitch(${this.id}): remapping legacy pending choice '${this.pendingChoice}' -> '${remappedChoice}'`);
                this.pendingChoice = null;
                this.selectOptionQuietly(remappedChoice);
            }
        }
    }

    selectOption(option, quiet=false) {
        if (this.choice === option) {
            // if the choice is already set to this option, do nothing
            return;
        }

        // if the choice is invalid, warn and return without changing the choice
        if (this.inputs[option] === undefined) {
            console.warn("CNodeSwitch("+this.id+"):selectOption: option "+option+" not found in inputs, ignoring");
            return;
        }

        this.choice = option
        if (!quiet) {
            this.controller.setValue(option)
            this.choiceChanged();
            this.recalculateCascade()
        } else {
            this.choice = option
            this.choiceChanged();
            this.controller.updateDisplay();
        }
    }

    selectOptionQuietly(option) {
        this.selectOption(option, true)
    }

    selectFirstOption() {
        this.selectOption(Object.keys(this.inputs)[0], false)
    }

    selectFirstOptionQuietly() {
        this.selectOption(Object.keys(this.inputs)[0], true)
    }


    onChange(f) {
        this.onChangeCallback = f;
        return this
    }

    // recursively enable or disable any controllers that are inputs to this switch
    // account for the fact that the input may be a switch itself
    // if a switch is disabled, then it will disable all its inputs
    // if a switch is enabled, then it will enable only the selected input
    enableController(enable) {
        // console.log(`CNodeSwitch:enableController(${enable}) called for ${this.id}`)
        Object.keys(this.inputs).forEach(key => {
            const node = this.inputs[key];
            if (key === this.choice) {
                // console.log(`CNodeSwitch:enableController(${enable}) enabling ${key}`)
                node.enableController(enable)
            } else {
                // console.log(`CNodeSwitch:enableController(${enable}) disabling ${key}`)
                node.enableController(false)
            }
        })
    }

    recalculate() {

        // if (this.choice === undefined) {
        //     console.warn("CNodeSwitch: choice is undefined, setting to first available choice");
        //     this.selectValidChoice();
        // }

        // console.log("");
        // console.log("======================== CNodeSwitch:recalculate "+this.id+" choice = "+this.choice)

        // ensure frames are up to date for this switch, setting it to the selected input's frames
        if (!this.useSitFrames) {
            this.frames = this.inputs[this.choice].frames;
        }

        // showing/hiding nodes has no effect in console mode
        if(isConsole)
            return

        this.enableController(true);


    }

    choiceChanged() {
        // turn on or off gui for all gui sources
        // only turn them off if they are not connected to anything else
        Object.keys(this.inputs).forEach(key => {
            if (key !== this.choice) {
                //  console.log("CNodeSwitch:input " + key+ "has "+this.inputs[key].outputs.length +" outputs")
                if (this.inputs[key].outputs.length === 1) {
                    // if the input is only connected to this switch, then hide it
                    //     console.log("CNodeSwitch:recalculate HIDE "+this.inputs[key].id+ "as only connected to this switch")
                    this.inputs[key].hide()
                }
                this.inputs[key].hideInactiveSources()
            } else {
            }
        })
        // show the selected inputs AFTER all the hiding has been done
        // console.log("CNode:recalculate SHOW choice "+this.inputs[this.choice].id)
        if (Object.keys(this.inputs).length > 0) {
            assert(this.inputs[this.choice] !== undefined, "CNodeSwitch: choice not found in inputs, choice="+this.choice+", Switch Node id = "+this.id)
            this.inputs[this.choice].show()
            this.inputs[this.choice].showActiveSources()
        }

        // Fire a side-channel event for listeners that need to react to a
        // choice change regardless of whether it was interactive or quiet
        // (selectOption / selectOptionQuietly / modDeserialize all land here).
        // Distinct from "Switch.onChange." which only fires on user-driven
        // interactive changes — listeners that want THE moment-of-truth on
        // choice want this one.
        EventManager.dispatchEvent("Switch.choiceChanged." + this.id, this.choice);
        // The same for a listener that wants every switch, and so cannot know the ids:
        // TrackObjectLinks.js shows what each selector has, and an object's Position
        // selector is made with the object.
        EventManager.dispatchEvent("Switch.choiceChanged", {id: this.id, choice: this.choice});
    }


    // A switch passes through only the currently-selected input. A change to
    // any *other* input cannot affect the switch's output, so cascading
    // through to downstream consumers is pure waste — and gets very expensive
    // when those consumers are the jet-graph munge chain, motion-analysis
    // graphs, etc. This is what made dragging a freshly-created synthetic
    // track point feel heavy in the custom sitch: the new track was wired
    // into cameraTrackSwitch / targetTrackSwitch / zoomToTrack as a
    // selectable option, even though the switch was still pointing at the
    // original track.
    shouldRecalculateOnInputChange(fromInput) {
        if (this.choice === null) return false;
        return this.inputs[this.choice] === fromInput;
    }

    // For a switch, we override both getValue and getValueFrame
    // to pass through to the selected input
    // so that input can handle the number of frames
    getValue(frameFloat) {
        if (Object.keys(this.inputs).length > 0) {
            assert(this.inputs[this.choice] !== undefined, "CNodeSwitch: choice not found in inputs, choice="+this.choice+", Switch Node id = "+this.id)
            return this.inputs[this.choice].getValue(frameFloat)
        } else {
            return null
        }
    }

    getValueFrame(f) {
        if (Object.keys(this.inputs).length > 0) {
            return this.inputs[this.choice].getValueFrame(f)
        } else {
            return null
        }
    }

    getObject() {
        if (Object.keys(this.inputs).length > 0) {
            return this.inputs[this.choice]
        } else {
            return null
        }
    }

    // pass through to the selected input
    // used, for example, when we want to set the position of a wind node
    // and the wind node is selected from a switch
    setPosition(pos) {
        if (Object.keys(this.inputs).length > 0) {
            this.inputs[this.choice].setPosition(pos);
        }
    }

    // returns a pointer to the chosen input
    // if that's a switch (other other composite object) then recursively return the root of that object
    getRoot() {
        return this.inputs[this.choice].getRoot()
    }

    // apply is used for controllers (like CNodeController)
    // we want to have a selection of camera controllers
    // so we need to pass though the apply() call to the selected one
    apply(f, cam) {
        if (Object.keys(this.inputs).length > 0) {
            return this.inputs[this.choice].apply(f, cam)
        } else {
            return null
        }
    }

}

export {CNodeSwitch};
