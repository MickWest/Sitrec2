/**
 * Sitch templates: the labels, and the server calls that read and change them.
 *
 * A template is a saved sitch that has a template label. There are two labels:
 *   - "Global Template": every user sees it. It is on a shared server list
 *     (metadata/templates.json) that only an administrator can change.
 *   - "Local Template": only its owner sees it. It is a normal label in the
 *     owner's own label file (metadata/<userID>.json).
 *
 * The label is the only record that a sitch is a template. The sitch file does
 * not change when a sitch becomes a template or stops being one.
 *
 * The global templates are in the storage of the main site (S3). An installation
 * that does not save to S3 cannot read them, so each build has a copy of them
 * (scripts/bundleTemplates.js), and that installation shows the copy
 * (usesBundledTemplates, fetchBundledTemplates).
 *
 * The start screen shows the global templates in sort order, lowest first. The
 * sort order is a Template Option of the sitch, and Save as Template copies it to
 * the entry in the global list, because the start screen reads only the list.
 */
import {isServerless, SITREC_SERVER} from "./configUtils";
import {getEnvBool} from "./envUtils";
import {getEffectiveUserID, withTestUser} from "./Globals";
import {bundledTemplatesBase, readBundledTemplateIndex, usesBundledTemplates} from "./BundledTemplateFiles";
import {validSortOrder} from "./TemplateOptions";

export {usesBundledTemplates};

export const GLOBAL_TEMPLATE_LABEL = "Global Template";
// Stored in existing user metadata. Translate only the visible label.
export const LOCAL_TEMPLATE_LABEL = "Local Template";
export function displayTemplateLabel(label) {
    return label === LOCAL_TEMPLATE_LABEL ? "Personal Template" : label;
}
export const GLOBAL_TEMPLATE_COLOR = "#12b5cb";
export const LOCAL_TEMPLATE_COLOR = "#7cb342";

export function isTemplateLabel(labelName) {
    return labelName === GLOBAL_TEMPLATE_LABEL || labelName === LOCAL_TEMPLATE_LABEL;
}

/**
 * Saves go to a Sitrec server, on its own disk or in S3. That server then keeps the
 * lists of saved sitches, featured sitches and templates. False in a serverless or
 * desktop build.
 * @returns {boolean}
 */
export function hasServerBackedSaves() {
    return (getEnvBool("SAVE_TO_SERVER", process.env.SAVE_TO_SERVER)
        || getEnvBool("SAVE_TO_S3", process.env.SAVE_TO_S3)) && !isServerless;
}

// ==================== SORT ORDER ====================

// The default sort orders are 100, 200, 300...: the gaps let a template go between two others.
export const TEMPLATE_SORT_STEP = 100;

// The rule for a sort order is in TemplateOptions.js, which imports nothing.
export {validSortOrder};

/**
 * Copies of the entries, each with a sort order. An entry with no sort order is from a
 * list that is older than sort orders: it gets 100 for its place in the list, so such a
 * list gets 100, 200, 300... in its stored order. The server does the same
 * (metadata.php, withTemplateSortOrders).
 * @template T
 * @param {T[]} entries
 * @returns {Array<T & {sortOrder: number}>}
 */
export function withSortOrders(entries) {
    return entries.map((entry, index) => ({
        ...entry,
        sortOrder: validSortOrder(entry.sortOrder) ?? (index + 1) * TEMPLATE_SORT_STEP,
    }));
}

/**
 * The sort order for a new template: 100 more than the highest, rounded up to a multiple
 * of 100. So a new template goes last: after 300 it gets 400, and after 250 it also gets 400.
 * @param {Array<{sortOrder?: number}>} entries - the templates that the start screen shows
 * @returns {number}
 */
export function nextSortOrder(entries) {
    const orders = withSortOrders(entries).map(entry => entry.sortOrder);
    if (orders.length === 0) return TEMPLATE_SORT_STEP;
    return Math.ceil((Math.max(...orders) + TEMPLATE_SORT_STEP) / TEMPLATE_SORT_STEP) * TEMPLATE_SORT_STEP;
}

/**
 * The entries in sort order, lowest first. Entries with the same sort order keep their
 * order in the array.
 * @template T
 * @param {Array<T & {sortOrder: number}>} entries - each with a sort order (withSortOrders)
 * @returns {T[]} a new array
 */
export function sortedBySortOrder(entries) {
    return [...entries].sort((first, second) => first.sortOrder - second.sortOrder);
}

/**
 * The user's local templates in sort order, each with its sort order. The order is in the
 * user's label file (localTemplateSortOrders), and a drag in the sitch browser sets it. A
 * template with no stored value goes after the others, in name order, 100 apart. So before
 * the first drag the local templates are 100, 200, 300... in name order, and a new local
 * template goes last.
 * @param {string[]} names - the names of the user's sitches that have the Local Template label
 * @param {?Object<string, number>} stored - name -> sort order
 * @returns {Array<{name: string, sortOrder: number}>}
 */
export function localTemplateOrder(names, stored) {
    const byName = [...names].sort((first, second) => first.localeCompare(second, undefined, {numeric: true}));
    const placed = [];
    const unplaced = [];
    for (const name of byName) {
        const value = (stored && Object.hasOwn(stored, name)) ? validSortOrder(stored[name]) : null;
        if (value === null) unplaced.push({name});
        else placed.push({name, sortOrder: value});
    }
    let next = nextSortOrder(placed);
    for (const entry of unplaced) {
        entry.sortOrder = next;
        next += TEMPLATE_SORT_STEP;
    }
    return sortedBySortOrder([...placed, ...unplaced]);
}

/**
 * Move some entries before or after another entry, then number every entry 100, 200,
 * 300... in the new order. The moved entries keep their order relative to each other.
 * @template {{key: string}} T
 * @param {T[]} ordered - every entry, in sort order
 * @param {string[]} movedKeys
 * @param {{key: string, after: boolean}} target - the entry to put them next to
 * @returns {?Array<T & {sortOrder: number}>} every entry in its new order, with its new sort
 *     order. null when nothing moves: the target is one of the moved entries, or is not in the list.
 */
export function reorderedSortOrders(ordered, movedKeys, {key, after}) {
    const moved = new Set(movedKeys);
    if (moved.has(key)) return null;
    const movedEntries = ordered.filter(entry => moved.has(entry.key));
    const rest = ordered.filter(entry => !moved.has(entry.key));
    const index = rest.findIndex(entry => entry.key === key);
    if (movedEntries.length === 0 || index < 0) return null;
    rest.splice(after ? index + 1 : index, 0, ...movedEntries);
    return rest.map((entry, place) => ({...entry, sortOrder: (place + 1) * TEMPLATE_SORT_STEP}));
}

// The time of the latest save of a template entry, or -Infinity when the entry has no date.
// The server writes "YYYY-MM-DD HH:MM:SS".
function saveTime(template) {
    const time = Date.parse(String(template.date ?? "").replace(" ", "T"));
    return Number.isNaN(time) ? -Infinity : time;
}

/**
 * The global templates for a list that a user picks from, and for "?template=<name>":
 * one entry for each name.
 *
 * Two users can each have a global template with the same name. An example is a template
 * that is made in a local build and then made again on the main site, because a local build
 * saves to the same storage. Of the entries with one name, only the entry with the most
 * recent save stays. When two have the same time, the first in the list stays. The picker
 * then shows one card for that name, and the address of that name opens the sitch of that card.
 *
 * The sitch browser does not use this: an administrator must see each entry there to remove
 * one of them.
 *
 * @template T
 * @param {T[]} templates - entries that have a `name` and a `date`
 * @returns {T[]} one entry for each name, in the order of the list
 */
export function latestTemplateOfEachName(templates) {
    const latest = new Map();
    for (const template of templates) {
        const kept = latest.get(template.name);
        if (!kept || saveTime(template) > saveTime(kept)) latest.set(template.name, template);
    }
    return templates.filter(template => latest.get(template.name) === template);
}

/**
 * The global templates of this server, in the order the server stores them, each with
 * a sort order. Needs no login. Throws if the server does not return a list.
 * @returns {Promise<Array<{name: string, userID: number, screenshotUrl: string, date: string, sortOrder: number}>>}
 */
export async function fetchGlobalTemplates() {
    const response = await fetch(SITREC_SERVER + "metadata.php?templates=1", {mode: "cors"});
    if (!response.ok) throw new Error(`template list returned ${response.status}`);
    const data = await response.json();
    // An answer with no list is not "no templates". The save check uses this list,
    // and it must not take a bad answer as permission to write.
    if (!Array.isArray(data?.sitches)) throw new Error("template list is not valid");
    // A server older than sort orders sends none.
    return withSortOrders(data.sitches);
}

/**
 * The build's copy of the global templates (scripts/bundleTemplates.js), in sort order.
 * Each entry has `bundled: true`, and the address of its sitch file in `sitchUrl`.
 * Throws if the build has no readable copy.
 * @returns {Promise<Array<{name: string, userID: number, screenshotUrl: ?string, date: string,
 *     sortOrder: number, sitchUrl: string, bundled: true}>>}
 */
export async function fetchBundledTemplates() {
    const base = bundledTemplatesBase();
    const data = await readBundledTemplateIndex();
    const entries = data.sitches
        .filter(entry => typeof entry?.name === "string" && typeof entry.sitch === "string")
        .map(entry => ({
            name: entry.name,
            userID: Number(entry.userID) || 0,
            date: entry.date ? String(entry.date) : "",
            sortOrder: entry.sortOrder,
            // The files have names from their content (a hash), so the names need no encoding.
            screenshotUrl: typeof entry.screenshot === "string" ? base + entry.screenshot : null,
            sitchUrl: base + entry.sitch,
            bundled: true,
        }));
    return sortedBySortOrder(withSortOrders(entries));
}

/**
 * The global templates of the start screen, in sort order: this server's global
 * templates, one for each name (latestTemplateOfEachName), then the build's copies
 * that have a name the server does not have. A server's own template comes first
 * because it is the template of that installation.
 * @template T
 * @param {Array<T & {name: string, date: string, sortOrder: number}>} serverTemplates
 * @param {Array<T & {name: string, sortOrder: number}>} [bundledTemplates]
 * @returns {T[]}
 */
export function startScreenTemplates(serverTemplates, bundledTemplates = []) {
    // One card for each name, from each list: the copy has the same entries as the main
    // site's list, which can have two templates of one name from different owners.
    const server = latestTemplateOfEachName(serverTemplates);
    const serverNames = new Set(server.map(template => template.name));
    const bundled = latestTemplateOfEachName(bundledTemplates.filter(template => !serverNames.has(template.name)));
    return sortedBySortOrder([...server, ...bundled]);
}

/**
 * The global templates that the start screen of this installation shows, in sort order.
 * Throws if the server does not answer. With no copy in the build, there are no bundled
 * templates: that is not an error.
 * @returns {Promise<Array<{name: string, userID: number, sortOrder: number, bundled?: true}>>}
 */
export async function fetchStartScreenTemplates() {
    const [serverTemplates, bundledTemplates] = await Promise.all([
        hasServerBackedSaves() ? fetchGlobalTemplates() : [],
        usesBundledTemplates() ? fetchBundledTemplates().catch(error => {
            console.warn("Could not read the bundled templates", error);
            return [];
        }) : [],
    ]);
    return startScreenTemplates(serverTemplates, bundledTemplates);
}

/**
 * The sort order that a sitch gets when it is saved as a template, if Template Options
 * does not give one. A template with a name that is on the list keeps the place of that
 * name: of its own entry, else of the entry of a different owner, whose card it replaces
 * on the start screen. A new name goes last (nextSortOrder).
 *
 * With no name yet (Template Options, for a sitch opened from a template), the name is
 * the one that Save as Template offers first: the name of the source template.
 * @param {Array<{name: string, userID: number, sortOrder: number}>} templates - fetchStartScreenTemplates()
 * @param {{name: ?string, userID: number, templateSource?: ?{name: string}}} sitch
 * @returns {number}
 */
export function defaultTemplateSortOrder(templates, {name, userID, templateSource = null}) {
    const templateName = name || templateSource?.name;
    const sameName = templates.filter(entry => entry.name === templateName);
    const entry = sameName.find(template => Number(template.userID) === Number(userID)) ?? sameName[0];
    return entry ? entry.sortOrder : nextSortOrder(templates);
}

/**
 * The current user's label file: {labels, sitchLabels, screenshotVersions}.
 * Throws if the server does not return it. A caller that writes the file back
 * must not continue after a failed read, because the write replaces the whole file.
 */
export async function fetchUserMetadata() {
    const response = await fetch(withTestUser(SITREC_SERVER + "metadata.php"), {mode: "cors"});
    if (!response.ok) throw new Error(`metadata.php returned ${response.status}`);
    const metadata = await response.json();
    if (!metadata || typeof metadata !== "object" || metadata.error) {
        throw new Error(metadata?.error || "metadata.php returned no metadata");
    }
    return metadata;
}

/**
 * The template labels that one of the current user's own sitches has.
 * An empty array means the name is not one of the user's templates.
 *
 * This asks the server each time. The answer decides if a save can write to
 * that name, and a label can change in a different tab.
 *
 * @param {string} name - sitch name
 * @returns {Promise<string[]>}
 */
export async function ownTemplateLabels(name) {
    const userID = getEffectiveUserID();
    if (!name || !(userID > 0)) return [];
    const [globalTemplates, metadata] = await Promise.all([fetchGlobalTemplates(), fetchUserMetadata()]);
    const labels = [];
    if (globalTemplates.some(entry => entry.name === name && Number(entry.userID) === Number(userID))) {
        labels.push(GLOBAL_TEMPLATE_LABEL);
    }
    const sitchLabels = metadata.sitchLabels;
    if (sitchLabels && !Array.isArray(sitchLabels) && sitchLabels[name]?.includes(LOCAL_TEMPLATE_LABEL)) {
        labels.push(LOCAL_TEMPLATE_LABEL);
    }
    return labels;
}

/**
 * The address of a sitch that opened from a template: "?template=<name>".
 * It has the name only, not a version, so it always opens the latest version.
 * @param {string} appAddress - the address of the app, with no query
 * @param {{name: string}} templateSource - Sit.templateSource
 * @returns {string}
 */
export function templateAddress(appAddress, templateSource) {
    return appAddress + "?template=" + encodeURIComponent(templateSource.name);
}

/**
 * Find the template with this name, for "?template=<name>".
 *
 * A global template comes first, because the address must open the same sitch
 * for every user: the server's own, then the build's copy (bundled). Then come the
 * current user's own local templates. The name must be exact. Among global
 * templates with the same name, the address opens the entry that the template
 * picker shows (startScreenTemplates).
 *
 * Throws if the server does not answer.
 * @param {string} name
 * @returns {Promise<?{name: string, userID: number, bundled?: object}>} null when there is no
 *     template with this name. `bundled` is the entry of a bundled template (fetchBundledTemplates).
 */
export async function findTemplateByName(name) {
    if (!name) return null;
    const globalTemplate = (await fetchStartScreenTemplates()).find(entry => entry.name === name);
    if (globalTemplate?.bundled) return {name, userID: globalTemplate.userID, bundled: globalTemplate};
    if (globalTemplate) return {name, userID: Number(globalTemplate.userID)};
    if (!hasServerBackedSaves()) return null;

    const userID = getEffectiveUserID();
    if (!(userID > 0)) return null;
    const sitchLabels = (await fetchUserMetadata()).sitchLabels;
    const labels = (sitchLabels && !Array.isArray(sitchLabels)) ? sitchLabels[name] : null;
    // The template screen does not show a deleted template, so its address does not open it.
    if (Array.isArray(labels) && labels.includes(LOCAL_TEMPLATE_LABEL) && !labels.includes("Deleted")) {
        return {name, userID};
    }
    return null;
}

/**
 * Add entries to, and remove entries from, the global template list.
 * The server applies the change to its stored list. Administrators only.
 * An entry in `add` can have a `sortOrder`. An entry that is in the list already keeps
 * its place in the list and takes that sort order. A new entry with no sort order goes
 * last (the server uses nextSortOrder).
 * An entry in `order` changes only the sort order of an entry that is in the list. The
 * server ignores one that is not, so a new order never adds back a removed template.
 * @param {{add?: Array<{name: string, userID: number, sortOrder?: number}>,
 *     remove?: Array<{name: string, userID: number}>,
 *     order?: Array<{name: string, userID: number, sortOrder: number}>}} change
 * @returns {Promise<void>}
 */
export async function updateGlobalTemplates({add = [], remove = [], order = []} = {}) {
    const change = {updateTemplates: true, add, remove};
    if (order.length > 0) change.order = order;
    const response = await fetch(withTestUser(SITREC_SERVER + "metadata.php"), {
        method: "POST", mode: "cors",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(change),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
        throw new Error(data.error || `template list update returned ${response.status}`);
    }
}

/**
 * Give one of the current user's own sitches the "Local Template" label.
 * Reads the label file, adds the label, and writes the file back.
 * @param {string} name - sitch name
 * @returns {Promise<void>}
 */
export async function addLocalTemplateLabel(name) {
    const metadata = await fetchUserMetadata();
    const labels = Array.isArray(metadata.labels) ? metadata.labels : [];
    if (!labels.some(label => label.name === LOCAL_TEMPLATE_LABEL)) {
        labels.push({name: LOCAL_TEMPLATE_LABEL, color: LOCAL_TEMPLATE_COLOR});
    }
    const sitchLabels = (metadata.sitchLabels && !Array.isArray(metadata.sitchLabels)) ? metadata.sitchLabels : {};
    const current = sitchLabels[name] || [];
    if (current.includes(LOCAL_TEMPLATE_LABEL)) return;
    sitchLabels[name] = [...current, LOCAL_TEMPLATE_LABEL];

    const response = await fetch(withTestUser(SITREC_SERVER + "metadata.php"), {
        method: "POST", mode: "cors",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({...metadata, labels, sitchLabels, updateSitches: [name]}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
        throw new Error(data.error || `metadata.php returned ${response.status}`);
    }
}
