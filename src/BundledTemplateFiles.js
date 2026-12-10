/**
 * The build's copy of the global templates (scripts/bundleTemplates.js), in
 * bundled-templates/ beside index.html.
 *
 * An installation that does not save to S3 cannot read the global templates of the
 * main site, so it shows this copy (SitchTemplates.js). The copy also has the files
 * that a template loads from the storage of the main site, such as a satellite
 * catalog. A sitch keeps its `sitrec://` reference to such a file, as it does on the
 * main site, and the object resolver gets the file from the copy (bundledObjectURL).
 *
 * This module imports no part of the app, so the object resolver can use it.
 */
import {isServerless, SITREC_APP} from "./configUtils";
import {getEnvBool} from "./envUtils";

export const BUNDLED_TEMPLATES_DIR = "bundled-templates/";
export const BUNDLED_TEMPLATES_INDEX = "templates.json";

/**
 * The installation does not save to S3, so it cannot read the global templates of
 * the main site. It shows the copy of them that the build has.
 * @returns {boolean}
 */
export function usesBundledTemplates() {
    return isServerless || !getEnvBool("SAVE_TO_S3", process.env.SAVE_TO_S3);
}

/** The address of the copy, with a "/" at the end. */
export function bundledTemplatesBase() {
    return SITREC_APP + BUNDLED_TEMPLATES_DIR;
}

let indexRead = null;

/**
 * The index of the copy: {sitches: [{name, userID, date, sortOrder, sitch, screenshot,
 * files: {<sitrec ref>: {file, sha256}}}]}. Read once for each page: the copy changes
 * only with a new build, and a new build is a new page.
 * Throws if the build has no readable copy; a later call tries again.
 * @returns {Promise<{sitches: Array<object>}>}
 */
export function readBundledTemplateIndex() {
    indexRead ??= (async () => {
        // The index has the same name in each build, and a server can send it with no
        // cache header. Check with the server, so that a new build does not show the old list.
        const response = await fetch(bundledTemplatesBase() + BUNDLED_TEMPLATES_INDEX, {cache: "no-cache"});
        if (!response.ok) throw new Error(`bundled template list returned ${response.status}`);
        const index = await response.json();
        if (!Array.isArray(index?.sitches)) throw new Error("bundled template list is not valid");
        return index;
    })().catch(error => {
        indexRead = null;
        throw error;
    });
    return indexRead;
}

/**
 * The address of the build's copy of a stored file that a bundled template loads, or
 * null when the build has no copy of it (or the installation does not use the copy).
 * @param {string} ref - a canonical "sitrec://<key>" reference
 * @param {{read?: boolean}} [options] - read: false looks only in an index that this page
 *     has read already, and so sends no request
 * @returns {Promise<?string>}
 */
export async function bundledObjectURL(ref, {read = true} = {}) {
    if (!usesBundledTemplates() || (!read && !indexRead)) return null;
    let index;
    try {
        index = await readBundledTemplateIndex();
    } catch {
        return null;
    }
    for (const entry of index.sitches) {
        const file = entry?.files?.[ref]?.file;
        if (typeof file === "string") return bundledTemplatesBase() + file;
    }
    return null;
}

/** For tests: forget the index that was read. */
export function forgetBundledTemplateIndex() {
    indexRead = null;
}
