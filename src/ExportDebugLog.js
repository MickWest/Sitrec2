import {debugLog} from "./DebugLog";
import {t} from "./i18n";
import {showChoice} from "./showError";

// Keep the choice local to this download. A sitch or restored preference
// must never silently opt the next export into including coordinates.
export async function exportDebugLog() {
    if (!debugLog.getEntryCount()) return debugLog.export();

    const label = key => t(`menus.help.exportDebugLog.${key}`);
    const choice = await showChoice(label("message"), {
        title: label("label"),
        options: [
            {label: label("strip"), value: "strip", primary: true},
            {label: label("include"), value: "include", color: "#526478"},
            {label: label("cancel"), value: null, cancel: true},
        ],
    });
    if (choice === "strip" || choice === "include") {
        debugLog.export({stripCoordinates: choice === "strip"});
    }
}
