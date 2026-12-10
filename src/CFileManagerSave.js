/**
 * Save, local-folder persistence, working-folder IO and rehost methods for CFileManager.
 *
 * Installed on CFileManager.prototype via Object.assign (see CFileManager.js).
 * Covers server sitch saves, Save As, Save Local (File System Access + desktop bridge),
 * overwrite-confirmation dialogs, working-folder reconnect, and the rehost flow that
 * uploads dynamic assets for either S3 or the local working folder.
 */

import {areArrayBuffersEqual, disableAllInput, enableAllInput, getDateTimeFilename, getFileExtension, isHttpOrHttps, screenshotFilename, updateDocumentTitle} from "./utils";
import {showChoice, showConfirm, showError} from "./showError";
import {CustomManager, getEffectiveUserID, Globals, NodeMan, Sit, withTestUser} from "./Globals";
import {isAdmin, SITREC_SERVER, SITREC_SHARE_APP, SITREC_UPLOAD} from "./configUtils";
import {par} from "./par";
import {assert} from "./assert";
import {addOptionToGUIMenu} from "./lil-gui-extras";
import {getEnvBool} from "./envUtils";
import {isResolvableSitrecReference} from "./SitrecObjectResolver";
import {createDesktopDirectoryHandle, getDesktopFileSystemBridge} from "./DesktopFileSystem";
import {t} from "./i18n";
import {
    isAbortLikeError,
    loadFromIDB,
    sanitizeSitchName,
    saveToIDB,
    showLocalFolderAccessUnsupportedMessage,
    supportsDirectoryPicker,
} from "./CFileManagerUtils";
import {promptForText} from "./TextPrompt";
import {normalizeTemplateOptions, templateOptions} from "./TemplateOptions";
import {
    GLOBAL_TEMPLATE_LABEL,
    LOCAL_TEMPLATE_LABEL,
    addLocalTemplateLabel,
    defaultTemplateSortOrder,
    fetchStartScreenTemplates,
    ownTemplateLabels,
    templateAddress,
    updateGlobalTemplates,
    validSortOrder,
} from "./SitchTemplates";

// Browser folder handles compare by identity (re-picking a folder just misses
// the cache and re-verifies); desktop handles are rebuilt per pick, so compare paths.
function isSameDirectoryHandle(a, b) {
    if (!a || !b) return false;
    return a === b || (typeof a.path === "string" && a.path === b.path);
}

// A rehosted sidecar goes to storage with a shared sitch. The TS stream names come
// from private PMT descriptors and can be the user's own text, so only the numbers
// go. The names stay in the loaded session and in a save to the user's own folder.
export function tsIdsWithoutNames(tsIds) {
    if (!tsIds) return null;
    return {
        pesStreamIds: tsIds.pesStreamIds,
        pmtName: null,
        continuityErrors: tsIds.continuityErrors,
        otherStreams: (tsIds.otherStreams ?? []).map(({pid, codec, streamType, packets, bytes}) =>
            ({pid, codec, streamType, name: null, packets, bytes})),
    };
}

export const saveMethods = {

    /**
     * Fetch user save names from the server for overwrite checks.
     * Falls back to currently known names if fetch fails.
     * @returns {Promise<string[]>}
     */
    async getServerSaveNamesForOverwriteCheck() {
        const knownNames = Array.isArray(this.userSaves)
            ? this.userSaves.filter(name => name && name !== "-")
            : [];
        if (knownNames.length > 0) {
            return knownNames;
        }

        try {
            const response = await fetch(withTestUser(SITREC_SERVER + "getsitches.php?get=myfiles"), {mode: "cors"});
            if (response.status !== 200) {
                throw new Error(`Server returned status ${response.status}`);
            }
            const data = JSON.parse(await response.text());
            const names = data.map(file => String(file[0]));
            this.userSaves = ["-", ...names];
            return names;
        } catch (error) {
            console.warn("Could not fetch server save names for overwrite check:", error);
            return knownNames;
        }
    },

    /**
     * Returns true if `<sitchName>.json` already exists in the target local folder.
     * @param {FileSystemDirectoryHandle} directoryHandle
     * @param {string} sitchName
     * @returns {Promise<boolean>}
     */
    async localSitchFileExists(directoryHandle, sitchName) {
        const fileName = `${sitchName}.json`;
        try {
            await directoryHandle.getFileHandle(fileName, {create: false});
            return true;
        } catch (error) {
            if (error?.name === "NotFoundError") {
                return false;
            }
            throw error;
        }
    },

    /**
     * Ask for explicit user confirmation before a named save would overwrite
     * an existing local file or an existing server sitch name.
     * @param {Object} options
     * @param {string} options.sitchName
     * @param {boolean} [options.local=false]
     * @param {FileSystemDirectoryHandle|null} [options.directoryHandle=null]
     * @param {FileSystemFileHandle|null} [options.fileHandle=null]
     * @returns {Promise<boolean>} True if save should proceed.
     */
    async confirmOverwriteForNamedSave({sitchName, local = false, directoryHandle = null, fileHandle = null} = {}) {
        if (!sitchName) return true;

        if (local) {
            // If saving to an explicit file handle, the user has already selected that target.
            if (fileHandle) return true;
            if (!directoryHandle) return true;

            let exists = false;
            try {
                exists = await this.localSitchFileExists(directoryHandle, sitchName);
            } catch (error) {
                console.warn("Local overwrite check failed, continuing save:", error);
                return true;
            }

            if (!exists) return true;

            const fileName = `${sitchName}.json`;
            const folderName = directoryHandle.name || "selected folder";
            return await showConfirm(
                `"${fileName}" already exists in "${folderName}".\n\n` +
                "This save will overwrite the existing file.\n\n" +
                "Continue?",
                {title: "Overwrite File", yesLabel: "Overwrite", noLabel: "Cancel"}
            );
        }

        const names = await this.getServerSaveNamesForOverwriteCheck();
        if (!names.includes(sitchName)) return true;

        return await showConfirm(
            `A server sitch named "${sitchName}" already exists.\n\n` +
            "Saving with this name will create a new version and replace what opens as the latest version.\n\n" +
            "Continue?",
            {title: "Overwrite Server Sitch", yesLabel: "Continue", noLabel: "Cancel"}
        );
    },

    /**
     * True, after it tells the user, when a saved sitch is still loading. The settings that
     * the load has not yet applied (the camera, FOV, objects) have their default values, and
     * a save would write those over the saved ones. Each save command calls this first,
     * before it changes any state (storage folder, name, sourceUserID, template options).
     * @returns {boolean}
     */
    refuseSaveWhileLoading() {
        if (!Globals.deserializing) return false;
        showError(t("file.sitchStillLoading"));
        return true;
    },

    /**
     * GUI menu handler for the "Save" button.
     * Reports server save errors to the user.
     * @returns {Promise<boolean>}
     */
    saveSitchFromMenu() {
        if (this.refuseSaveWhileLoading()) return Promise.resolve(false);
        const saveGeneration = Globals.loadGeneration;
        this.activateStorageFolder("server");
        return this.saveSitch().then(() => {
            if (saveGeneration !== Globals.loadGeneration) return false;
            this.lastSaveAction = "server";
            console.log("Sitch saved as " + Sit.sitchName);
            return true;
        }).catch((error) => {
            if (saveGeneration === Globals.loadGeneration && !isAbortLikeError(error)) {
                showError("Server save failed: " + (error?.message ?? error), error);
            }
            return false;
        })
    },

    /**
     * Save action invoked by Cmd/Ctrl+S.
     * Repeats the last successful save intent when possible.
     * Falls back to local Save As if server saving is unavailable.
     * @returns {Promise<boolean>}
     */
    async handleSaveShortcut() {
        const canServerSave = this.hasServerBackedSaves();
        const canLocalSave = getEnvBool("SAVE_TO_LOCAL", process.env.SAVE_TO_LOCAL);

        if (this.lastSaveAction === "local" && canLocalSave) {
            return this.saveLocal({recordAction: true});
        }

        if (this.lastSaveAction === "localAs" && canLocalSave) {
            return this.saveLocalAs({recordAction: true});
        }

        if (this.lastSaveAction === "server" && canServerSave) {
            return this.saveSitchFromMenu();
        }

        if (canServerSave) {
            return this.saveSitchFromMenu();
        }

        if (canLocalSave) {
            return this.saveLocal({recordAction: true});
        }

        console.warn("No save target available for keyboard shortcut.");
        return false;
    },

    /**
     * The template labels of one of the user's own sitches, for a server save.
     *
     * It REJECTS when the server does not answer. The caller must then not save.
     * With no answer the name can be a template, and a save to it changes what
     * each user opens from that template. The work stays open in the page, so the
     * user can save again.
     *
     * @param {string} sitchName
     * @returns {Promise<string[]>}
     */
    ownTemplateLabelsForSave(sitchName) {
        return ownTemplateLabels(sitchName);
    },

    /**
     * ownTemplateLabelsForSave() for the menu saves: it tells the user about a check
     * that the server did not answer, then stops the save.
     * @param {string} sitchName
     * @returns {Promise<string[]>}
     */
    async templateLabelsOrStopSave(sitchName) {
        const saveGeneration = Globals.loadGeneration;
        try {
            return await this.ownTemplateLabelsForSave(sitchName);
        } catch (error) {
            // A different sitch that loaded in that time has no use for this message.
            if (saveGeneration === Globals.loadGeneration) {
                showError(`Sitrec could not check if "${sitchName}" is a template, so it did not save.\n\n`
                    + "A save must not write to a template. Your work is still open. Save again.", error);
            }
            throw "Save Cancelled";
        }
    },

    /**
     * Saves the current sitch. Prompts for a name if one isn't set.
     * Updates GUI dropdowns with the new save entry.
     *
     * A server save does not write to one of the user's own templates. If the sitch
     * has the name of a template, it asks for a new name, as Save As does. Only
     * saveSitchAsTemplate() writes to a template.
     *
     * @param {boolean} [local=false] - If true, saves locally instead of to server
     * @param {FileSystemDirectoryHandle|null} [directoryHandle=null] - Target working folder for local saves
     * @param {FileSystemFileHandle|null} [fileHandle=null] - Target file for local saves
     * @returns {Promise<void>} Resolves when save completes
     */
    async saveSitch(local = false, directoryHandle = null, fileHandle = null) {
        // No await before this test: saveSitchAs() clears the name and then calls this.
        if (local || Sit.sitchName === undefined) {
            return this.saveSitchUnguarded(local, directoryHandle, fileHandle);
        }
        const saveGeneration = Globals.loadGeneration;
        const currentName = Sit.sitchName;
        const templateLabels = await this.templateLabelsOrStopSave(currentName);
        if (saveGeneration !== Globals.loadGeneration) return;
        if (templateLabels.length === 0) {
            return this.saveSitchUnguarded(false);
        }
        Sit.sitchName = undefined;
        try {
            return await this.saveSitchUnguarded(false, null, null, {
                nameMessage: `"${currentName}" is a template, and Save does not change a template.\n`
                    + "Enter a name for the new sitch",
            });
        } catch (error) {
            // Cancelled with no new name: the sitch keeps the name that it had.
            if (saveGeneration === Globals.loadGeneration && Sit.sitchName === undefined) {
                Sit.sitchName = currentName;
            }
            throw error;
        }
    },

    /**
     * The save that saveSitch() does after its template check.
     * @param {boolean} [local=false]
     * @param {FileSystemDirectoryHandle|null} [directoryHandle=null]
     * @param {FileSystemFileHandle|null} [fileHandle=null]
     * @param {{nameMessage?: string}} [options] - nameMessage: text for the name prompt
     * @returns {Promise<void>}
     */
    saveSitchUnguarded(local = false, directoryHandle = null, fileHandle = null, {nameMessage} = {}) {
        const saveGeneration = Globals.loadGeneration;
        // Once the user saves, versions should reflect their own user, not the source
        if (!local) {
            this.sourceUserID = null;
        }
        if (Sit.sitchName === undefined) {
            const previousSitchName = Sit.sitchName;
            return this.inputSitchName(nameMessage ? {message: nameMessage} : {}).then(async () => {
                if (saveGeneration !== Globals.loadGeneration) return;
                const sitchName = Sit.sitchName;
                // A name that the user typed gets the same check as a name that the sitch had.
                if (!local) {
                    let templateLabels;
                    try {
                        templateLabels = await this.templateLabelsOrStopSave(sitchName);
                    } catch (error) {
                        if (saveGeneration === Globals.loadGeneration) Sit.sitchName = previousSitchName;
                        throw error;
                    }
                    if (saveGeneration !== Globals.loadGeneration) return;
                    if (templateLabels.length > 0) {
                        Sit.sitchName = previousSitchName;
                        showError(`"${sitchName}" is a template, so Save did not write to it.\n\n`
                            + "Save with a different name, or use File > Save as Template to change the template.");
                        throw "Save Cancelled";
                    }
                }
                const confirmed = await this.confirmOverwriteForNamedSave({
                    sitchName,
                    local,
                    directoryHandle,
                    fileHandle
                });
                if (saveGeneration !== Globals.loadGeneration) return;
                if (!confirmed) {
                    Sit.sitchName = previousSitchName;
                    throw "Save Cancelled";
                }
                return this.saveSitchNamed(sitchName, local, directoryHandle, fileHandle);  // return the Promise here
            }).then(() => {
                if (saveGeneration !== Globals.loadGeneration) return;
                if (!local) {
                    if (this.guiLoad) addOptionToGUIMenu(this.guiLoad, Sit.sitchName);
                    if (this.guiLoadAlphabetical) addOptionToGUIMenu(this.guiLoadAlphabetical, Sit.sitchName);
                    if (this.guiDelete) addOptionToGUIMenu(this.guiDelete, Sit.sitchName);
                    return this.refreshVersions();
                }
            }).catch((error) => {
                console.log("Save cancelled or failed during naming flow:", error);
                // propogate the error
                throw error;
            });
        } else {
            return this.saveSitchNamed(Sit.sitchName, local, directoryHandle, fileHandle).then(() => {
                if (saveGeneration !== Globals.loadGeneration) return;
                console.log("Sitch saved as " + Sit.sitchName);
                if (!local) {
                    return this.refreshVersions();
                }
            }).catch((error) => {
                console.log("Error in saveSitchNamed:", error);
                throw error;
            })
        }
    },

    /**
     * GUI menu handler for "Save as Template". Administrators only, for now.
     *
     * This is the only save that writes to a template. It saves the current sitch
     * to the server with the name that the user gives, then makes that sitch a
     * template. For a name that is a template already, it saves a new version and
     * the labels stay as they are.
     *
     * @returns {Promise<boolean>} true if the template was saved
     */
    async saveSitchAsTemplate() {
        if (!isAdmin()) return false;
        if (this.refuseSaveWhileLoading()) return false;
        const saveGeneration = Globals.loadGeneration;
        const superseded = () => saveGeneration !== Globals.loadGeneration;
        this.activateStorageFolder("server");
        const previousSitchName = Sit.sitchName;

        const rawName = await promptForText({
            confirmLabel: "Save",
            // A sitch that came from a template, and has no name of its own, is that template.
            defaultValue: previousSitchName ?? Sit.templateSource?.name ?? "",
            message: "Enter a name for the template",
            title: "Save as Template",
            validate: (name) => sanitizeSitchName(name) === ""
                ? "Enter a valid template name."
                : "",
        });
        if (rawName === null || superseded()) return false;
        const templateName = sanitizeSitchName(rawName);

        let existingLabels;
        try {
            existingLabels = await ownTemplateLabels(templateName);
        } catch (error) {
            showError("The template labels could not be read from the server, so the template was not saved.", error);
            return false;
        }
        if (superseded()) return false;

        // The label to add after the save. null: the sitch is a template already.
        let newLabel = null;
        if (existingLabels.length > 0) {
            const update = await showConfirm(
                `"${templateName}" is a template (${existingLabels.join(", ")}).\n\n` +
                "Save the current sitch as a new version of this template?",
                {title: "Change Template", yesLabel: "Change Template", noLabel: "Cancel"}
            );
            if (!update || superseded()) return false;
        } else {
            newLabel = await showChoice(`Which type of template is "${templateName}"?`, {
                title: "Save as Template",
                options: [
                    {label: GLOBAL_TEMPLATE_LABEL, value: GLOBAL_TEMPLATE_LABEL, primary: true, color: "#1976d2",
                        description: "All users see it on the start screen."},
                    {label: LOCAL_TEMPLATE_LABEL, value: LOCAL_TEMPLATE_LABEL, color: "#1976d2",
                        description: "Only you see it on the start screen."},
                    {label: "Cancel", value: null, cancel: true, color: "#757575"},
                ],
            });
            if (newLabel === null || superseded()) return false;
            // The name can be that of a different, normal sitch of the user.
            if (templateName !== previousSitchName) {
                const confirmed = await this.confirmOverwriteForNamedSave({sitchName: templateName});
                if (!confirmed || superseded()) return false;
            }
        }

        // The place of a global template on the start screen. Template Options can set it.
        // If it does not, the name keeps its place on the template list, and a new name
        // goes last. The list is the record of the place: the template file has none.
        const isGlobal = newLabel === GLOBAL_TEMPLATE_LABEL || existingLabels.includes(GLOBAL_TEMPLATE_LABEL);
        let sortOrder = validSortOrder(templateOptions(Sit).pendingSortOrder);
        if (isGlobal && sortOrder === null) {
            try {
                sortOrder = defaultTemplateSortOrder(await fetchStartScreenTemplates(),
                    {name: templateName, userID: getEffectiveUserID(), templateSource: Sit.templateSource});
            } catch (error) {
                showError("The template list could not be read from the server, so the template was not saved.", error);
                return false;
            }
            if (superseded()) return false;
        }

        this.sourceUserID = null;
        Sit.sitchName = templateName;
        Sit.templateOptions = normalizeTemplateOptions(Sit.templateOptions, templateName);
        // getCustomSitchString keeps the template options only while this is set.
        this.savingTemplate = true;
        try {
            await this.saveSitchNamed(templateName);
        } catch (error) {
            if (!superseded()) Sit.sitchName = previousSitchName;
            console.log("Error in saveSitchAsTemplate:", error);
            return false;
        } finally {
            this.savingTemplate = false;
        }
        if (superseded()) return false;

        try {
            if (newLabel === LOCAL_TEMPLATE_LABEL) {
                await addLocalTemplateLabel(templateName);
            } else if (isGlobal) {
                // A new entry, or the sort order of the entry that is there. The start screen
                // reads the sort order from the list, because it does not load the sitches.
                await updateGlobalTemplates({add: [{name: templateName, userID: getEffectiveUserID(), sortOrder}]});
                // The list has it now. A value kept in the sitch could go out of date: a drag
                // in the sitch browser changes only the list.
                if (!superseded()) {
                    const {pendingSortOrder, ...published} = Sit.templateOptions;
                    Sit.templateOptions = published;
                }
            }
        } catch (error) {
            showError(newLabel
                ? `The sitch "${templateName}" was saved, but it could not be made a template.`
                : `The template "${templateName}" was saved, but its place on the start screen could not be changed.`, error);
            return false;
        }
        if (superseded()) return true;

        // The sitch is a template, so its address is the template by name. The save put
        // the address of this one version there a moment ago: replace that entry.
        window.history.replaceState(window.history.state, "", templateAddress(SITREC_SHARE_APP, {name: templateName}));

        this.lastSaveAction = "server";
        console.log("Template saved as " + templateName);
        await this.refreshVersions();
        // An open sitch browser shows the labels as they were before this save.
        if (this.sitchBrowser?.overlay) this.sitchBrowser.fetchFromServer();
        return true;
    },

    refreshVersions() {
        // During early startup, Sit may not be initialized yet.
        if (!Sit?.sitchName) return Promise.resolve();
        const generation = Globals.loadGeneration;
        return this.getVersions(Sit.sitchName).then((versions) => {
            if (generation !== Globals.loadGeneration) return;
            this.updateVersionsDropdown(versions);
        }).catch((error) => {
            console.warn("Failed to refresh versions:", error);
        });
    },

    /**
     * Saves the sitch and generates a shareable permalink.
     * Displays the permalink in a modal dialog for copying.
     * @returns {Promise<void>}
     */
    saveWithPermalink() {
        return this.saveSitch()
            .then(() => {
            // Wait until the custom link is fully set before calling getPermalink
            return CustomManager.getPermalink();
        }).catch((error) => {
            console.log("Error in saving with permalink:", error);
        });
    },

    /**
     * Saves the sitch with a new name. Clears the current name to force a rename prompt.
     * Restores the original name if cancelled.
     * @returns {Promise<void>}
     */
    saveSitchAs() {
        if (this.refuseSaveWhileLoading()) return Promise.resolve();
        const saveGeneration = Globals.loadGeneration;
        this.activateStorageFolder("server");
        const lastSitchName = Sit.sitchName;
        Sit.sitchName = undefined;
        return this.saveSitch()
            .then(() => {
                if (saveGeneration !== Globals.loadGeneration) return;
                this.lastSaveAction = "server";
                console.log("Sitch saved under a new name.");
            })
            .catch((error) => {
                if (saveGeneration !== Globals.loadGeneration) return;
                Sit.sitchName = lastSitchName; // Restore the last sitch name if we cancel
                if (!isAbortLikeError(error)) {
                    showError("Server Save As failed: " + (error?.message ?? error), error);
                }
            }).finally(() => {
                if (saveGeneration === Globals.loadGeneration) this.guiFolder.close();
            });
    },

    /**
     * Saves the sitch with a specific name. Serializes and uploads to server or creates local download.
     * @param {string} sitchName - The name to save the sitch under
     * @param {boolean} [local=false] - If true, creates a local downloadable file instead of server upload
     * @param {FileSystemDirectoryHandle|null} [directoryHandle=null] - Target working folder for local saves
     * @param {FileSystemFileHandle|null} [fileHandle=null] - Target file for local saves
     * @returns {Promise<void>} Resolves when save is complete
     */
    saveSitchNamed(sitchName, local = false, directoryHandle = null, fileHandle = null) {
        // Every save comes through here. The save commands refuse sooner, before they change
        // any state (refuseSaveWhileLoading); this is the backstop for any other caller. Stop
        // before the save pauses or blocks input.
        if (Globals.deserializing) {
            return Promise.reject(new Error(t("file.sitchStillLoading")));
        }

        const saveGeneration = Globals.loadGeneration;

        // and then save the sitch to the server where it will be versioned by data in a folder named for this sitch, for this user
        console.log("Saving sitch as " + sitchName)

        const todayDateTimeFilename = getDateTimeFilename();
        console.log("Unique date time string: " + todayDateTimeFilename)

        const oldPaused = par.paused;
        par.paused = true;
        const savingIndicatorStartMs = Date.now();
        disableAllInput("SAVING");

        // Capture the screenshot before serialization starts (viewport is still rendered)
        const screenshotPromise = (!local && getEnvBool("SAVE_TO_S3", process.env.SAVE_TO_S3))
            ? this.captureViewportScreenshot()
            : Promise.resolve(null);

        let saveSucceeded = false;
        return CustomManager.serialize(sitchName, todayDateTimeFilename, local, directoryHandle, fileHandle)
            .then(async (serializeResult) => {
                if (saveGeneration !== Globals.loadGeneration) return;
                if (local) {
                    if (directoryHandle) {
                        this.directoryHandle = directoryHandle;
                    }
                    if (serializeResult?.fileHandle) {
                        this.localSitchEntry = serializeResult.fileHandle;
                    } else if (directoryHandle) {
                        try {
                            const savedHandle = await directoryHandle.getFileHandle(sitchName + ".json");
                            if (saveGeneration !== Globals.loadGeneration) return;
                            this.localSitchEntry = savedHandle;
                        } catch (error) {
                            console.warn("Could not refresh local sitch file handle after save:", error);
                        }
                    }
                    if (directoryHandle) {
                        try {
                            await this.persistWorkingFolder();
                        } catch (persistError) {
                            console.warn("Saved locally, but failed to persist working folder info:", persistError);
                        }
                    }
                    if (saveGeneration !== Globals.loadGeneration) return;
                    this.localSaveTargetArmed = true;
                }
                if (saveGeneration !== Globals.loadGeneration) return;
                saveSucceeded = true;
                Globals.sitchDirty = false;
                updateDocumentTitle();
                // After sitch is saved, upload the screenshot to the same folder
                if (!local) {
                    return screenshotPromise.then(blob => {
                        if (saveGeneration !== Globals.loadGeneration) return;
                        if (blob) {
                            return blob.arrayBuffer().then(buffer => {
                                return this.rehoster.rehostFile(sitchName, buffer, screenshotFilename(), {skipHash: true});
                            }).then(url => {
                                if (saveGeneration !== Globals.loadGeneration) return;
                                console.log("Screenshot saved: " + url);
                                return this.bumpScreenshotVersion(sitchName);
                            }).catch(err => {
                                console.warn("Failed to save screenshot (non-critical):", err);
                            });
                        }
                    });
                }
            })
            .catch((error) => {
                if (!isAbortLikeError(error)) {
                    console.warn("Save failed:", error);
                }
                throw error;
            })
            .finally(async () => {
                const elapsedMs = Date.now() - savingIndicatorStartMs;
                if (elapsedMs < 500) {
                    await new Promise(resolve => setTimeout(resolve, 500 - elapsedMs));
                }
                if (saveGeneration !== Globals.loadGeneration) return;
                if (saveSucceeded) {
                    this.guiFolder.close();
                }
                par.paused = oldPaused
                enableAllInput();
            })

    },

    /**
     * Save to the working folder if available, otherwise fall back to a file picker.
     * @param {{recordAction?: boolean}} [options]
     * @returns {Promise<boolean>}
     */
    async saveLocal({recordAction = true} = {}) {
        if (this.refuseSaveWhileLoading()) return false;
        const saveGeneration = Globals.loadGeneration;
        this.activateStorageFolder("local");
        if (this.isDesktopLocalFsAvailable()) {
            if (!this.localSaveTargetArmed || !this.localSitchEntry) {
                const ok = await this.saveLocalAs({recordAction: false});
                if (saveGeneration !== Globals.loadGeneration) return false;
                if (ok && recordAction) {
                    this.lastSaveAction = "local";
                }
                return ok;
            }

            let targetDirectoryHandle = this.directoryHandle;
            if (!targetDirectoryHandle && this.localSitchEntry?.path) {
                const desktopFs = getDesktopFileSystemBridge();
                const directoryPath = await desktopFs.dirname(this.localSitchEntry.path);
                if (saveGeneration !== Globals.loadGeneration) return false;
                targetDirectoryHandle = createDesktopDirectoryHandle(directoryPath);
            }

            return this.saveLocalDesktopToTarget(this.localSitchEntry, targetDirectoryHandle, {
                actionName: "local",
                recordAction,
            });
        }

        if (!this.directoryHandle && this._pendingHandle) {
            await this.reconnectWorkingFolder({loadSitch: false});
            if (saveGeneration !== Globals.loadGeneration) return false;
            if (!this.directoryHandle) {
                return false;
            }
        }

        // Require a working folder for local save operations.
        if (!this.directoryHandle) {
            if (!(await this.pickWorkingFolderForLocalSave())) {
                return false;
            }
        }
        if (saveGeneration !== Globals.loadGeneration) return false;

        if (!(await this.ensureWorkingFolderWriteAccess())) {
            return false;
        }
        if (saveGeneration !== Globals.loadGeneration) return false;

        // After a New Sitch or a server-loaded sitch, Save Local should behave like Save Local As.
        const canOverwriteCurrentLocalTarget = this.localSaveTargetArmed && !!this.localSitchEntry;
        if (!canOverwriteCurrentLocalTarget) {
            const ok = await this.saveLocalAs({recordAction: false});
            if (saveGeneration !== Globals.loadGeneration) return false;
            if (ok && recordAction) {
                this.lastSaveAction = "local";
            }
            return ok;
        }

        const previousSitchName = Sit.sitchName;
        let assignedTemporaryName = false;
        if (Sit.sitchName === undefined) {
            // Derive name from the loaded sitch file, or default to "Local"
            if (this.localSitchEntry) {
                Sit.sitchName = this.localSitchEntry.name.replace(/\.json$/, "");
            } else {
                Sit.sitchName = "Local";
            }
            assignedTemporaryName = true;
        }

        const targetDirectoryHandle = this.directoryHandle || null;
        const targetFileHandle = targetDirectoryHandle ? null : this.localSitchEntry || null;
        try {
            await this.saveSitch(true, targetDirectoryHandle, targetFileHandle);
            if (saveGeneration !== Globals.loadGeneration) return false;
            if (recordAction) {
                this.lastSaveAction = "local";
            }
            this.updateLocalGUI();
            return true;
        } catch (error) {
            if (saveGeneration !== Globals.loadGeneration) return false;
            if (assignedTemporaryName) {
                Sit.sitchName = previousSitchName;
            }
            if (!isAbortLikeError(error)) {
                console.warn("Save Local failed:", error);
                this.showLocalSaveError("Save Local", error);
            }
            return false;
        }
    },

    /**
     * Save with a new local name in the working folder.
     * @param {{recordAction?: boolean}} [options]
     * @returns {Promise<boolean>}
     */
    async saveLocalAs({recordAction = true} = {}) {
        if (this.refuseSaveWhileLoading()) return false;
        const saveGeneration = Globals.loadGeneration;
        this.activateStorageFolder("local");
        if (this.isDesktopLocalFsAvailable()) {
            const selection = await this.getDesktopLocalSaveTarget();
            if (saveGeneration !== Globals.loadGeneration) return false;
            if (!selection) {
                return false;
            }

            return this.saveLocalDesktopToTarget(selection.fileHandle, selection.directoryHandle, {
                actionName: "localAs",
                recordAction,
            });
        }

        const previousSitchName = Sit.sitchName;
        if (!this.directoryHandle) {
            if (!(await this.pickWorkingFolderForLocalSave())) {
                return false;
            }
        }
        if (saveGeneration !== Globals.loadGeneration) return false;

        Sit.sitchName = undefined;
        try {
            await this.saveSitch(true, this.directoryHandle, null);
            if (saveGeneration !== Globals.loadGeneration) return false;
            if (recordAction) {
                this.lastSaveAction = "localAs";
            }
            this.updateLocalGUI();
            return true;
        } catch (error) {
            if (saveGeneration !== Globals.loadGeneration) return false;
            Sit.sitchName = previousSitchName;
            if (!isAbortLikeError(error)) {
                console.warn("Save Local As failed:", error);
                this.showLocalSaveError("Save Local As", error);
            }
            return false;
        }
    },

    /**
     * Persist the working folder handle and sitch filename to IndexedDB.
     */
    async persistWorkingFolder() {
        if (this.isDesktopLocalFsAvailable()) {
            try {
                const desktopFs = getDesktopFileSystemBridge();
                await desktopFs.setLocalState({
                    sitchPath: this.localSitchEntry?.path ?? null,
                    workingDirectoryPath: this.directoryHandle?.path ?? null,
                });
                console.log("Working folder persisted to desktop app state");
            } catch (err) {
                console.warn("Failed to persist desktop local state:", err);
            }
            return;
        }

        try {
            await saveToIDB('workingFolderHandle', this.directoryHandle || null);
            await saveToIDB('workingFolderSitchFile', this.localSitchEntry ? this.localSitchEntry.name : null);
            console.log("Working folder persisted to IndexedDB");
        } catch (err) {
            console.warn("Failed to persist working folder:", err);
        }
    },

    /**
     * Restore the working folder handle from IndexedDB on startup.
     * Uses queryPermission (no prompt). Shows reconnect button if permission needs re-granting.
     */
    async restoreWorkingFolder() {
        if (this.isDesktopLocalFsAvailable()) {
            try {
                const desktopFs = getDesktopFileSystemBridge();
                const localState = await desktopFs.getLocalState();
                const sitchPath = localState?.sitchPath ?? null;
                const workingDirectoryPath = localState?.workingDirectoryPath
                    ?? (sitchPath ? await desktopFs.dirname(sitchPath) : null);

                if (!workingDirectoryPath) {
                    this.updateLocalGUI();
                    return;
                }

                const restored = await this.hydrateDesktopWorkingFolder(workingDirectoryPath, sitchPath);
                if (!restored) {
                    await desktopFs.setLocalState({ sitchPath: null, workingDirectoryPath: null });
                    this.directoryHandle = null;
                    this.localSitchEntry = null;
                    this.updateLocalGUI();
                    return;
                }

                console.log("Desktop working folder restored:", this.directoryHandle.name);
                this.updateLocalGUI();
            } catch (err) {
                console.warn("Failed to restore desktop local state:", err);
            }
            return;
        }

        try {
            const handle = await loadFromIDB('workingFolderHandle');
            if (!handle) return;

            const permission = await handle.queryPermission({ mode: 'readwrite' });
            if (permission === 'granted') {
                this.directoryHandle = handle;
                const sitchFilename = await loadFromIDB('workingFolderSitchFile');
                if (sitchFilename) {
                    try {
                        this.localSitchEntry = await this.directoryHandle.getFileHandle(sitchFilename);
                    } catch (e) {
                        console.warn("Previous sitch file not found in folder:", sitchFilename);
                    }
                }
                console.log("Working folder restored:", handle.name);
            } else {
                // Stash for reconnect — requires a user gesture to re-grant
                this._pendingHandle = handle;
                this._pendingSitchFilename = await loadFromIDB('workingFolderSitchFile');
                console.log("Working folder found but needs reconnect:", handle.name);
            }
            this.updateLocalGUI();
        } catch (err) {
            console.warn("Failed to restore working folder:", err);
        }
    },

    /**
     * Re-grant access to a previously saved working folder. Must be called from a user gesture.
     * @param {{loadSitch?: boolean}} [options]
     * @returns {Promise<boolean>} True if reconnect succeeded.
     */
    async reconnectWorkingFolder({loadSitch = true} = {}) {
        this.activateStorageFolder("local");
        if (this.isDesktopLocalFsAvailable()) {
            await this.restoreWorkingFolder();
            if (loadSitch && this.localSitchEntry) {
                await this.checkForNewLocalSitch();
            }
            return !!this.directoryHandle;
        }

        if (!this._pendingHandle) return false;
        try {
            const permission = await this._pendingHandle.requestPermission({ mode: 'readwrite' });
            if (permission === 'granted') {
                this.directoryHandle = this._pendingHandle;
                const handle = this._pendingHandle;
                this._pendingHandle = null;

                if (this._pendingSitchFilename) {
                    try {
                        this.localSitchEntry = await this.directoryHandle.getFileHandle(this._pendingSitchFilename);
                        if (loadSitch) {
                            this.checkForNewLocalSitch();
                        }
                    } catch (e) {
                        console.warn("Could not find previous sitch file:", this._pendingSitchFilename);
                    } finally {
                        this._pendingSitchFilename = null;
                    }
                }

                console.log("Working folder reconnected:", handle.name);
                this.updateLocalGUI();
                try {
                    await this.persistWorkingFolder();
                } catch (persistError) {
                    console.warn("Reconnected folder, but failed to persist state:", persistError);
                }
                return true;
            }
            this.updateLocalGUI();
            return false;
        } catch (err) {
            console.warn("Reconnect failed:", err);
            return false;
        }
    },

    /**
     * Ensure readwrite access to the current working folder, if one is set.
     * If access is lost, switch to pending/reconnect state.
     * @returns {Promise<boolean>} True if save can proceed.
     */
    async ensureWorkingFolderWriteAccess() {
        if (!this.directoryHandle) {
            return true;
        }

        if (this.isDesktopLocalFsAvailable()) {
            try {
                const desktopFs = getDesktopFileSystemBridge();
                const info = await desktopFs.stat(this.directoryHandle.path);
                if (info.exists && info.kind === "directory") {
                    return true;
                }
            } catch (err) {
                console.warn("Desktop working folder check failed:", err);
            }

            this.directoryHandle = null;
            this.localSitchEntry = null;
            this.localSaveTargetArmed = false;
            this.updateLocalGUI();
            await this.persistWorkingFolder();
            return false;
        }

        try {
            let permission = await this.directoryHandle.queryPermission({ mode: 'readwrite' });
            if (permission !== 'granted') {
                permission = await this.directoryHandle.requestPermission({ mode: 'readwrite' });
            }

            if (permission === 'granted') {
                return true;
            }
        } catch (err) {
            console.warn("Working folder permission check failed:", err);
        }

        this._pendingHandle = this.directoryHandle;
        this._pendingSitchFilename = this.localSitchEntry ? this.localSitchEntry.name : null;
        this.directoryHandle = null;
        this.updateLocalGUI();
        return false;
    },

    /**
     * Prompt for a working folder to use for local saves.
     * @returns {Promise<boolean>} True if a folder was selected.
     */
    async pickWorkingFolderForLocalSave() {
        if (this.isDesktopLocalFsAvailable()) {
            try {
                const desktopFs = getDesktopFileSystemBridge();
                const selection = await desktopFs.chooseFolder({
                    defaultPath: this.directoryHandle?.path || this.localSitchEntry?.path || undefined,
                });
                if (!selection) {
                    return false;
                }

                this.directoryHandle = createDesktopDirectoryHandle(selection.path);
                this._pendingHandle = null;
                this._pendingSitchFilename = null;
                await this.persistWorkingFolder();
                this.updateLocalGUI();
                return true;
            } catch (err) {
                if (!isAbortLikeError(err)) {
                    console.warn("pickWorkingFolderForLocalSave() desktop error", err.name, err.message);
                }
                return false;
            }
        }

        if (!supportsDirectoryPicker()) {
            showLocalFolderAccessUnsupportedMessage();
            return false;
        }
        try {
            this.directoryHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
            this._pendingHandle = null;
            this._pendingSitchFilename = null;
            await this.persistWorkingFolder();
            this.updateLocalGUI();
            return true;
        } catch (err) {
            if (!isAbortLikeError(err)) {
                console.warn("pickWorkingFolderForLocalSave() error", err.name, err.message);
            }
            return false;
        }
    },


    /**
     * Returns true when a filename should be resolved from the selected local working folder.
     * This is used for local sitch assets saved as relative paths.
     * @param {string} filename
     * @returns {boolean}
     */
    isLikelyWorkingFolderAssetPath(filename) {
        if (!this.directoryHandle) return false;
        if (typeof filename !== "string" || filename.length === 0) return false;
        if (isHttpOrHttps(filename) || isResolvableSitrecReference(filename)) return false;
        if (filename.startsWith("/")) return false;
        const normalized = this.normalizeWorkingFolderRelativePath(filename);
        if (!normalized) return false;
        if (!normalized.includes("/")) return true;
        // Nested local assets are stored under a dedicated local folder prefix.
        return normalized.startsWith("local/") || this._localSitchContextActive;
    },

    /**
     * Normalize/sanitize a relative path intended for the working folder.
     * Prevents traversal and strips query fragments.
     * @param {string} path
     * @returns {string|null}
     */
    normalizeWorkingFolderRelativePath(path) {
        if (typeof path !== "string") return null;
        let normalized = path.split("?")[0].trim().replace(/\\/g, "/");
        while (normalized.startsWith("./")) {
            normalized = normalized.substring(2);
        }
        normalized = normalized.replace(/^\/+/, "");
        const parts = normalized.split("/").filter(Boolean);
        if (parts.length === 0) return null;
        if (parts.some(part => part === "." || part === "..")) return null;
        return parts.join("/");
    },

    /**
     * Resolve a FileSystemFileHandle from the working folder.
     * Supports nested relative paths and optional directory creation.
     * @param {string} relativePath
     * @param {{create?: boolean, directoryHandle?: FileSystemDirectoryHandle}} [options]
     * @returns {Promise<FileSystemFileHandle>}
     */
    async getWorkingFolderFileHandle(relativePath, {create = false, directoryHandle = this.directoryHandle} = {}) {
        assert(directoryHandle !== undefined, `No directory handle for local file ${relativePath}`);
        const normalizedPath = this.normalizeWorkingFolderRelativePath(relativePath);
        assert(normalizedPath, `Invalid local working-folder path: ${relativePath}`);

        const pathParts = normalizedPath.split("/");
        const fileName = pathParts.pop();

        let currentHandle = directoryHandle;
        for (const part of pathParts) {
            currentHandle = await currentHandle.getDirectoryHandle(part, {create});
        }
        return currentHandle.getFileHandle(fileName, {create});
    },

    /**
     * Read a file from the working folder.
     * @param {string} relativePath
     * @param {FileSystemDirectoryHandle} [directoryHandle]
     * @returns {Promise<ArrayBuffer>}
     */
    async readWorkingFolderFile(relativePath, directoryHandle = this.directoryHandle) {
        const fileHandle = await this.getWorkingFolderFileHandle(relativePath, {create: false, directoryHandle});
        const file = await fileHandle.getFile();
        return file.arrayBuffer();
    },

    /**
     * Write data to the working folder, creating intermediate directories as needed.
     * @param {string} relativePath
     * @param {ArrayBuffer|Blob|Uint8Array} data
     * @param {FileSystemDirectoryHandle} [directoryHandle]
     * @returns {Promise<string>} The normalized relative path written.
     */
    async writeWorkingFolderFile(relativePath, data, directoryHandle = this.directoryHandle) {
        const normalizedPath = this.normalizeWorkingFolderRelativePath(relativePath);
        assert(normalizedPath, `Invalid local working-folder write path: ${relativePath}`);

        const fileHandle = await this.getWorkingFolderFileHandle(normalizedPath, {create: true, directoryHandle});
        const writable = await fileHandle.createWritable();
        await writable.write(data);
        await writable.close();
        return normalizedPath;
    },

    /**
     * Sanitize a filename for writing into the local working folder.
     * @param {string} fileName
     * @param {string} [fallbackName="file.bin"]
     * @returns {string}
     */
    sanitizeLocalRehostFileName(fileName, fallbackName = "file.bin") {
        let safe = (fileName || "").split("?")[0].replace(/\\/g, "/");
        if (safe.includes("/")) {
            safe = safe.split("/").pop();
        }
        safe = safe.trim();
        if (!safe) {
            safe = fallbackName;
        }
        safe = safe.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_");
        if (safe === "." || safe === "..") {
            safe = fallbackName;
        }
        return safe;
    },

    /**
     * Suggest a subfolder for local rehosted assets.
     * @param {object} fileEntry
     * @param {string} key
     * @returns {string}
     */
    getLocalRehostSubfolder(fileEntry = {}, key = "") {
        if (fileEntry.dataType === "videoImage" || fileEntry.dataType === "groundOverlayImage" || fileEntry.dataType === "kmzImage" || fileEntry.dataType === "image") {
            return "local/media";
        }
        if (fileEntry.dataType === "trackfile" || fileEntry.isTLE || key === "starLink") {
            return "local/tracks";
        }
        if (fileEntry.dataType === "model") {
            return "local/models";
        }
        return "local/assets";
    },

    /**
     * Choose a write path that reuses existing identical files and avoids collisions.
     * If an existing file has identical content, returns that same path (no extra copy needed).
     * @param {string} preferredRelativePath
     * @param {ArrayBuffer} sourceBuffer
     * @param {FileSystemDirectoryHandle} [directoryHandle]
     * @returns {Promise<{path: string, reusedExisting: boolean}>}
     */
    async chooseLocalRehostPath(preferredRelativePath, sourceBuffer, directoryHandle = this.directoryHandle) {
        const normalizedPreferred = this.normalizeWorkingFolderRelativePath(preferredRelativePath);
        assert(normalizedPreferred, `Invalid preferred local rehost path: ${preferredRelativePath}`);

        // Fast path: if we already resolved this path earlier in the session
        // (via a previous save or load) for the SAME source buffer, skip the
        // expensive file read + compare.
        //
        // The cache MUST be keyed on source identity, not just the preferred
        // path: two dropped videos can share a basename but differ in bytes
        // (e.g. the primary "video" and secondary "video2" both named clip.mp4).
        // Keying on path alone made the second call reuse the first's resolved
        // path, overwriting the first file and pointing both entries at one
        // clip — silent data loss (see C2 in the 2.70.0 merge review). Distinct
        // dropped files are distinct ArrayBuffer objects, so reference identity
        // separates them; a genuine re-resolution of the same buffer still hits.
        // On a miss the collision-suffix loop below dedups by content correctly.
        //
        // It must also be keyed on the target folder: a load seeds
        // reusedExisting:true for folder A, and Save Local As into folder B
        // would otherwise skip the copy and reference files B does not have.
        const cached = this._localRehostPathCache.get(normalizedPreferred);
        if (cached && cached.sourceBuffer === sourceBuffer
            && isSameDirectoryHandle(cached.directoryHandle, directoryHandle)) {
            return cached.result;
        }

        const parts = normalizedPreferred.split("/");
        const preferredName = parts.pop();
        const prefix = parts.length > 0 ? parts.join("/") + "/" : "";

        const extIndex = preferredName.lastIndexOf(".");
        const base = extIndex > 0 ? preferredName.substring(0, extIndex) : preferredName;
        const ext = extIndex > 0 ? preferredName.substring(extIndex) : "";

        let counter = 2;
        let candidateName = preferredName;
        while (true) {
            const candidatePath = prefix + candidateName;
            try {
                const existingHandle = await this.getWorkingFolderFileHandle(candidatePath, {create: false, directoryHandle});
                const existingFile = await existingHandle.getFile();
                const existingBuffer = await existingFile.arrayBuffer();

                // Reuse existing file if identical bytes (no recopy needed).
                if (areArrayBuffersEqual(existingBuffer, sourceBuffer)) {
                    const result = {path: candidatePath, reusedExisting: true};
                    this._localRehostPathCache.set(normalizedPreferred, {result, sourceBuffer, directoryHandle});
                    return result;
                }

                candidateName = `${base}-${counter}${ext}`;
                counter++;
            } catch (error) {
                if (error?.name === "NotFoundError") {
                    const result = {path: candidatePath, reusedExisting: false};
                    this._localRehostPathCache.set(normalizedPreferred, {result, sourceBuffer, directoryHandle});
                    return result;
                }
                throw error;
            }
        }
    },

    /**
     * Build a `<filename>.pts.json` sidecar buffer for a TS-extracted substream
     * carrying its MISB ST 0604 PES timing data. Returns null if the entry has
     * no PES timing (non-TS substreams, async-mode KLV without per-PES PTS, etc.).
     *
     * The sidecar persists raw `pesEntries[]` (pre-pairing) plus `videoFirstPESus`
     * — the canonical input to `parseKLVFile`'s pairing logic. We persist the
     * pre-pairing form so future parser fixes still benefit; the post-pairing
     * `pesPTSus[]` is recomputable on reload from these values + the substream
     * bytes (which round-trip exactly).
     *
     * @param {Object} fileEntry — a FileManager.list[id] entry
     * @param {Object} [options]
     * @param {boolean} [options.keepNames=false] — keep the TS stream names.
     *   Only a save to the user's own folder sets this.
     * @returns {ArrayBuffer|null}
     */
    _makePesSidecarBuffer(fileEntry, {keepNames = false} = {}) {
        if (!fileEntry || !Array.isArray(fileEntry.pesEntries) || fileEntry.pesEntries.length === 0) {
            return null;
        }
        const sidecar = {
            version: 1,
            kind: "klv-pes-pts",
            videoFirstPESus: typeof fileEntry.videoFirstPESus === "number" ? fileEntry.videoFirstPESus : null,
            pesEntries: fileEntry.pesEntries,
            // The PMT position and stream_type, so reports can name the
            // stream after a reload. Older sidecars do not have them.
            streamIndex: Number.isInteger(fileEntry.streamIndex) ? fileEntry.streamIndex : null,
            streamType: fileEntry.streamType ?? null,
            // The other TS ids of a KLV stream, for the report's Stream Identifiers.
            tsIds: keepNames ? (fileEntry.tsIds ?? null) : tsIdsWithoutNames(fileEntry.tsIds),
        };
        const json = JSON.stringify(sidecar);
        return new TextEncoder().encode(json).buffer;
    },

    /**
     * Sidecar URL convention: append `.pts.txt` to the substream filename.
     *
     * The content is JSON internally, but the file extension is .txt so a
     * stray sidecar dropped on the page (or sitting next to .json sitch
     * saves in a directory listing) doesn't get routed through Sitrec's
     * .json-loader path and confused with a sitch / track file. Old saves
     * persisted these as `.pts.json`; the loader still accepts that older
     * URL and the parser still recognizes the `klv-pes-pts` kind in either
     * extension to defend against either-way confusion.
     */
    _sidecarFilename(substreamFilename) {
        return substreamFilename + ".pts.txt";
    },

    /**
     * Copy dynamic/imported assets into the working folder for local saves.
     * Local-copy paths are stored in `localStaticURL` and used only for local serialization.
     * @param {FileSystemDirectoryHandle} directoryHandle
     * @param {boolean} [rehostVideo=false]
     * @returns {Promise<void>}
     */
    // Write a video node's dropped content into the working folder and record
    // localStaticURL on each entry. Used for both "video" and "video2" views.
    async rehostVideoNodeLocal(videoNode, directoryHandle, todayDateStr) {
        videoNode.updateCurrentVideoEntry();

        if (videoNode.videos && videoNode.videos.length > 0) {
            for (const entry of videoNode.videos) {
                if (entry.isImage) continue;
                const videoDroppedData = entry.videoData?.videoDroppedData;
                if (!videoDroppedData) continue;

                const safeName = this.sanitizeLocalRehostFileName(entry.fileName, `video-${todayDateStr}.mp4`);
                const existingRelativePath = this.isLikelyWorkingFolderAssetPath(entry.fileName)
                    ? this.normalizeWorkingFolderRelativePath(entry.fileName)
                    : null;
                const preferredPath = existingRelativePath || `local/media/${safeName}`;
                const {path: chosenPath, reusedExisting} = await this.chooseLocalRehostPath(preferredPath, videoDroppedData, directoryHandle);
                if (!reusedExisting) {
                    await this.writeWorkingFolderFile(chosenPath, videoDroppedData, directoryHandle);
                }
                entry.localStaticURL = chosenPath;

                if (entry === videoNode.videos[videoNode.currentVideoIndex]) {
                    videoNode.localStaticURL = chosenPath;
                }
            }
        } else if (videoNode.videoData?.videoDroppedData) {
            const safeName = this.sanitizeLocalRehostFileName(videoNode.fileName, `video-${todayDateStr}.mp4`);
            const existingRelativePath = this.isLikelyWorkingFolderAssetPath(videoNode.fileName)
                ? this.normalizeWorkingFolderRelativePath(videoNode.fileName)
                : null;
            const preferredPath = existingRelativePath || `local/media/${safeName}`;
            const {path: chosenPath, reusedExisting} = await this.chooseLocalRehostPath(preferredPath, videoNode.videoData.videoDroppedData, directoryHandle);
            if (!reusedExisting) {
                await this.writeWorkingFolderFile(chosenPath, videoNode.videoData.videoDroppedData, directoryHandle);
            }
            videoNode.localStaticURL = chosenPath;
        }
    },

    async rehostDynamicLinksLocal(directoryHandle, rehostVideo = false) {
        if (!directoryHandle) return;
        const todayDateStr = new Date().toISOString().split("T")[0];

        // Local copy for dropped video content (so local saves are portable).
        // Covers both the primary "video" view and the secondary "video2" view.
        if (rehostVideo) {
            for (const vid of ["video", "video2"]) {
                if (NodeMan.exists(vid)) {
                    await this.rehostVideoNodeLocal(NodeMan.get(vid), directoryHandle, todayDateStr);
                }
            }
        }

        for (const key of Object.keys(this.list)) {
            const fileEntry = this.list[key];
            if (!fileEntry || fileEntry.skipSerialization) continue;
            if (!fileEntry.dynamicLink) continue;
            if (!fileEntry.original) continue;

            let preferredName;
            if (key === "starLink") {
                const extension = this.deriveExtension(fileEntry.filename || "starLink.txt");
                preferredName = `starLink-${todayDateStr}.${extension}`;
            } else {
                preferredName = this.sanitizeLocalRehostFileName(fileEntry.filename || key, `${key || "asset"}.bin`);
            }

            const subfolder = this.getLocalRehostSubfolder(fileEntry, key);
            const existingRelativePath = this.isLikelyWorkingFolderAssetPath(fileEntry.filename)
                ? this.normalizeWorkingFolderRelativePath(fileEntry.filename)
                : null;
            const preferredPath = existingRelativePath || `${subfolder}/${preferredName}`;
            const {path: chosenPath, reusedExisting} = await this.chooseLocalRehostPath(preferredPath, fileEntry.original, directoryHandle);
            if (!reusedExisting) {
                await this.writeWorkingFolderFile(chosenPath, fileEntry.original, directoryHandle);
            }
            fileEntry.localStaticURL = chosenPath;

            // For TS-extracted substreams: also write `<path>.pts.json` carrying
            // MISB ST 0604 PES timing. Reload reads this sidecar to reconstruct
            // pesPTSus[] without re-demuxing the (dropped) parent TS.
            const sidecarBuffer = this._makePesSidecarBuffer(fileEntry, {keepNames: true});
            if (sidecarBuffer) {
                const sidecarPath = this._sidecarFilename(chosenPath);
                await this.writeWorkingFolderFile(sidecarPath, sidecarBuffer, directoryHandle);
                fileEntry.localPesSidecarURL = sidecarPath;
            }

            if (fileEntry.dataType === "videoImage") {
                // The image can be in the main Video view or the second one.
                for (const vid of ["video", "video2"]) {
                    if (!NodeMan.exists(vid)) continue;
                    const videoItem = NodeMan.get(vid).videos?.find(v => v.imageFileID === key);
                    if (videoItem) {
                        videoItem.localStaticURL = chosenPath;
                    }
                }
            }
        }
    },

    /**
     * True when `url` is a remote http(s) source that is NOT already permanently
     * hosted by Sitrec and so should be rehosted before a sitch is saved.
     *
     * Excludes Sitrec object references / legacy S3 URLs (already permanent) and
     * anything already under our own upload area, so repeated saves never
     * re-upload an already-rehosted asset.
     * @param {*} url
     * @returns {boolean}
     */
    isRehostableExternalURL(url) {
        if (typeof url !== "string" || url.length === 0) return false;
        if (!isHttpOrHttps(url)) return false;              // only remote http(s) sources
        if (isResolvableSitrecReference(url)) return false; // our object refs / legacy S3 URLs
        if (url.includes("/sitrec-upload/")) return false;  // already on our upload area
        if (SITREC_UPLOAD && url.startsWith(SITREC_UPLOAD)) return false;
        return true;
    },

    /**
     * Finds the original bytes for a video/image source, if Sitrec still holds
     * them (loadAsset stores fetched bytes in the FileManager entry's `.original`).
     * @param {{imageFileID?:string, fileName?:string}} entry
     * @param {string} source - The source URL the entry was loaded from.
     * @returns {ArrayBuffer|null}
     */
    findHeldBytesForSource(entry, source) {
        const keys = [entry.imageFileID, entry.fileName, source];
        for (const key of keys) {
            if (key && this.list[key] && this.list[key].original) {
                return this.list[key].original;
            }
        }
        // Remote video loads stash the fetched bytes on the videoData and then
        // disposeRemove() the temporary "video" FileManager entry (see
        // CVideoMp4Data / CVideoH264Data), so by save time the bytes are no
        // longer in this.list at all. The held dropped-data buffer is the exact
        // bytes for THIS entry, so it beats the fuzzy cross-entry match below.
        if (entry.videoData && entry.videoData.videoDroppedData) {
            return entry.videoData.videoDroppedData;
        }
        // Signed-CDN URLs (Facebook `_nc_ohc`/`oh`/`oe`, presigned S3, ...) hand
        // out the SAME image under URLs that differ only by volatile query
        // tokens, and the URL stored on the entry can drift from the key the
        // bytes were actually fetched under (token rotation / redirect). Exact
        // matching then misses bytes we genuinely hold. Fall back to matching on
        // scheme+host+path (query stripped) against any held entry — but ONLY
        // when the query is a known signing token on BOTH sides. Without that
        // guard, stripping the query would wrongly equate distinct resources
        // that differ only by a meaningful query (e.g. `image?id=1` vs
        // `image?id=2`), returning the wrong bytes.
        const wantUrl = entry.imageFileID || entry.fileName || source;
        const wantPath = this.stripQuery(wantUrl);
        if (wantPath && this.hasVolatileSignedQuery(wantUrl)) {
            for (const key of Object.keys(this.list)) {
                const e = this.list[key];
                if (e && e.original && this.stripQuery(key) === wantPath
                    && this.hasVolatileSignedQuery(key)) {
                    return e.original;
                }
            }
        }
        return null;
    },

    /** Returns the URL with its query string and fragment removed. */
    stripQuery(url) {
        if (typeof url !== "string" || url.length === 0) return "";
        return url.split("?")[0].split("#")[0];
    },

    // Known query parameter names used by CDNs/object stores to SIGN a URL — i.e.
    // volatile tokens that rotate while still addressing the same underlying
    // resource. Used to decide when stripping the query for identity comparison
    // is safe (a signed URL) versus when the query is meaningful (a plain
    // `?id=2`, which must NOT be stripped). Lower-cased for case-insensitive match.
    _SIGNED_QUERY_PARAMS: new Set([
        // Facebook / Meta CDN
        "_nc_ohc", "oh", "oe", "_nc_oc", "_nc_sid", "_nc_ht", "_nc_gid", "ccb", "stp", "efg",
        // AWS SigV4 presigned
        "x-amz-signature", "x-amz-credential", "x-amz-expires", "x-amz-date",
        "x-amz-security-token", "x-amz-algorithm",
        // Google signed
        "x-goog-signature", "googleaccessid",
        // CloudFront / generic CDN signing
        "signature", "key-pair-id", "policy", "expires",
        // Azure SAS
        "sig", "se", "sv", "sp",
        // generic
        "token",
    ]),

    /**
     * True when `url` carries a known signing/volatile-token query parameter —
     * meaning the query is rotation noise, not a resource selector, so two URLs
     * with the same scheme+host+path but different queries are the same asset.
     * @param {*} url
     * @returns {boolean}
     */
    hasVolatileSignedQuery(url) {
        if (typeof url !== "string") return false;
        const q = url.split("?")[1];
        if (!q) return false;
        for (const pair of q.split("#")[0].split("&")) {
            const name = pair.split("=")[0].toLowerCase();
            if (name && this._SIGNED_QUERY_PARAMS.has(name)) return true;
        }
        return false;
    },

    /**
     * Derives a clean rehost filename from an external (often signed) URL by
     * stripping the query/hash tail and dating the basename.
     * @param {string} url
     * @param {string} dateStr - e.g. "2026-06-27"
     * @returns {string}
     */
    deriveExternalRehostFilename(url, dateStr) {
        const clean = url.split("?")[0].split("#")[0];
        const ext = getFileExtension(clean) || "jpg";
        let base = clean.substring(clean.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "");
        if (!base) base = "image";
        if (base.length > 80) base = base.substring(0, 80);
        return `${base}-${dateStr}.${ext}`;
    },

    /**
     * Uploads all dynamic (non-static) files to the server for permanent hosting.
     * Called before saving a sitch to ensure all local/temporary files have static URLs.
     * Sets staticURL on each file entry after successful upload.
     * @param {boolean} [rehostVideo=false] - If true, also rehost the video file
     * @returns {Promise<void[]>} Resolves when all rehosting is complete
     */
    rehostDynamicLinks(rehostVideo = false) {
        const rehostPromises = [];
        const todayDateStr = new Date().toISOString().split('T')[0];

        // first check for video rehosting
        if (rehostVideo) {
            // Rehost dropped content for both the primary "video" and the
            // secondary "video2" view.
            for (const vid of ["video", "video2"]) {
                if (NodeMan.exists(vid)) {
                const videoNode = NodeMan.get(vid)

                videoNode.updateCurrentVideoEntry();

                const videosToRehost = videoNode.videos && videoNode.videos.length > 0
                    ? videoNode.videos
                    : [{ fileName: videoNode.fileName, staticURL: videoNode.staticURL, videoData: videoNode.videoData }];

                console.log("[CFileManager.rehostDynamicLinks] Rehosting", videosToRehost.length, "video(s) for", vid);
                
                for (let i = 0; i < videosToRehost.length; i++) {
                    const entry = videosToRehost[i];

                    // External-URL sources (e.g. an image dragged in from a web
                    // page) keep the remote URL as their staticURL and are NOT
                    // flagged dynamicLink, so the dropped-data path below skips
                    // them. But third-party URLs are frequently ephemeral/signed
                    // (Facebook CDN, presigned S3, ...) and 403 once they expire,
                    // leaving the saved sitch with a black video view. If we still
                    // hold the original bytes (loadAsset fetched them at import),
                    // rehost them now so the sitch references a permanent copy.
                    const externalSource = entry.staticURL || entry.fileName;
                    if (this.isRehostableExternalURL(externalSource)) {
                        const heldBytes = this.findHeldBytesForSource(entry, externalSource);
                        if (heldBytes) {
                            const rehostFilename = this.deriveExternalRehostFilename(externalSource, todayDateStr);
                            console.log(`[CFileManager.rehostDynamicLinks] Rehosting external-URL source for ${vid}[${i}]: ${externalSource.substring(0, 80)}`);
                            const entryRef = entry;
                            const sourceKey = externalSource;
                            const isCurrent = (i === videoNode.currentVideoIndex);
                            const usingVideosArray = !!(videoNode.videos && videoNode.videos.length > 0);
                            rehostPromises.push(this.rehoster.rehostFile(rehostFilename, heldBytes).then((staticURL) => {
                                console.log("EXTERNAL-URL SOURCE REHOSTED AS PROMISED: " + staticURL);
                                entryRef.staticURL = staticURL;
                                // Keep the FileManager entry in sync so a later save
                                // recognises this source as already hosted and skips it.
                                const fmEntry = this.list[entryRef.imageFileID] || this.list[entryRef.fileName] || this.list[sourceKey];
                                if (fmEntry) fmEntry.staticURL = staticURL;
                                // Legacy single-video saves serialize videoNode.staticURL
                                // directly, so update the live node when this entry is
                                // the one currently selected.
                                if (!usingVideosArray || isCurrent) {
                                    videoNode.staticURL = staticURL;
                                }
                            }).catch((error) => {
                                console.error(`[CFileManager.rehostDynamicLinks] External-URL rehost failed for ${rehostFilename}:`, error);
                                throw error;
                            }));
                        } else {
                            console.warn(`[CFileManager.rehostDynamicLinks] External-URL source for ${vid}[${i}] has no held bytes; cannot rehost (will remain a remote link): ${externalSource.substring(0, 80)}`);
                        }
                        continue;
                    }

                    const vData = entry.videoData;

                    if (!vData) {
                        console.log(`[CFileManager.rehostDynamicLinks] Video ${i}: no videoData, skipping`);
                        continue;
                    }
                    
                    const videoDroppedData = vData.videoDroppedData;
                    if (!videoDroppedData) {
                        console.log(`[CFileManager.rehostDynamicLinks] Video ${i}: no videoDroppedData, skipping`);
                        continue;
                    }
                    
                    if (entry.staticURL) {
                        console.log(`[CFileManager.rehostDynamicLinks] Video ${i}: already has staticURL, skipping`);
                        continue;
                    }
                    
                    let rehostFilename = entry.fileName;
                    if (rehostFilename.length > 100) {
                        // entry.fileName here is a freshly-dropped LOCAL filename
                        // (URL/sitrec sources were handled by the external-URL branch
                        // above or already carry a staticURL), so a '?' is a literal
                        // character, not a query separator. getFileExtension() routes
                        // through stripURLSuffixPreservingHashParameters() and would
                        // treat everything after a '?' as a query string — for a name
                        // like "...UAP o IA?.mp4" that strips the real ".mp4" and then
                        // derives a garbage extension from an earlier dot. Derive the
                        // extension from the last dot directly, and crop the base.
                        const lastDot = rehostFilename.lastIndexOf(".");
                        const extension = lastDot >= 0 ? rehostFilename.substring(lastDot + 1) : "";
                        const base = lastDot >= 0 ? rehostFilename.substring(0, lastDot) : rehostFilename;
                        rehostFilename = base.substring(0, 100) + "-" + todayDateStr + (extension ? "." + extension : "");
                        console.warn(`Rehosting video ${i} with cropped filename: ${rehostFilename}`);
                    }
                    
                    console.log(`[CFileManager.rehostDynamicLinks] Starting rehost for video ${i}: ${rehostFilename}`);
                    const entryRef = entry;
                    rehostPromises.push(this.rehoster.rehostFile(rehostFilename, videoDroppedData).then((staticURL) => {
                        console.log("VIDEO REHOSTED AS PROMISED: " + staticURL)
                        entryRef.staticURL = staticURL;
                        if (entryRef === videosToRehost[videoNode.currentVideoIndex]) {
                            videoNode.staticURL = staticURL;
                        }
                    }))
                }
                }
            }
        }


        Object.keys(this.list).forEach(key => {
            const f = this.list[key];
            
            // Skip files marked for no serialization (e.g., FEATURES files)
            if (f.skipSerialization) {
                console.log("Skipping serialization for: " + key);
                return;
            }
            
            if (f.dynamicLink && !f.staticURL) {


                var rehostFilename = f.filename;

                // If we rehost a TLE file, then need to set the rehostedStarlink flag
                // first check for the special case of a "starLink" file
                // If we get here then that can only be the dynamic proxy version
                // so calculate a filename and rehost
                if (key === "starLink") {
                    this.rehostedStarlink = true;
                    rehostFilename = key + "-" + todayDateStr + "." + this.deriveExtension(f.filename)
                    console.log("this.rehostedStarlink set as REHOSTING starLink as " + rehostFilename)
                } else {
                    // if it's just a TLE, then we are still going to rehost a TLE
                    // but it will be one dragged in
                    // but can just use the filename as normal
                    if (f.isTLE) {
                        this.rehostedStarlink = true;
                        console.log("this.rehostedStarlink set as REHOSTING TLE " + rehostFilename)
                    }
                }

                assert(rehostFilename !== undefined, "Rehost filename is undefined for key " + key);

                console.log("Dynamic Rehost: " + rehostFilename + " length=" + f.original.byteLength + " staticURL=" + f.staticURL)
                const fileKey = key;
                const fileEntry = f;
                const rehostPromise = this.rehoster.rehostFile(rehostFilename, f.original).then((staticURL) => {
                    console.log("AS PROMISED: " + staticURL)
                    fileEntry.staticURL = staticURL;

                    if (fileEntry.dataType === "videoImage") {
                        // The image can be in the main Video view or the second one.
                        for (const vid of ["video", "video2"]) {
                            if (!NodeMan.exists(vid)) continue;
                            const videoNode = NodeMan.get(vid);
                            const videoEntry = videoNode.videos?.find(v => v.imageFileID === fileKey);
                            if (videoEntry) {
                                console.log(`[rehostDynamicLinks] Updated ${vid} entry staticURL for image ${fileKey}`);
                                videoEntry.staticURL = staticURL;
                                if (videoNode.imageFileID === fileKey) {
                                    videoNode.staticURL = staticURL;
                                }
                            }
                        }
                    }
                }).catch((error) => {
                    console.error("Rehost failed for " + rehostFilename + ":", error);
                    throw error; // Re-throw to propagate to Promise.all
                })
                console.log("Pushing rehost promise for " + rehostFilename);
                rehostPromises.push(rehostPromise)

                // For TS-extracted substreams: rehost a `<filename>.pts.json`
                // sidecar carrying MISB ST 0604 PES timing. Load-time fetches
                // this in parallel with the substream and threads the contents
                // into parseKLVFile so pesPTSus[] is reconstructed without
                // re-demuxing the (now-dropped) parent TS.
                const sidecarBuffer = this._makePesSidecarBuffer(fileEntry);
                if (sidecarBuffer) {
                    const sidecarFilename = this._sidecarFilename(rehostFilename);
                    const sidecarPromise = this.rehoster.rehostFile(sidecarFilename, sidecarBuffer)
                        .then((sidecarURL) => {
                            console.log(`[rehostDynamicLinks] PES sidecar uploaded: ${sidecarURL}`);
                            fileEntry.pesSidecarStaticURL = sidecarURL;
                        }).catch((error) => {
                            console.error("PES sidecar rehost failed for " + sidecarFilename + ":", error);
                            throw error;
                        });
                    rehostPromises.push(sidecarPromise);
                }
            }
        })
        return Promise.all(rehostPromises);
    },
};
