import {createDocumentationSearch} from "./DocumentationSearch";

let cachedIndex;
async function read(base, file) {
    const response = await fetch(new URL(file, base), {mode: "same-origin"});
    if (!response.ok) throw new Error("Manual unavailable (" + response.status + ")");
    return response;
}

// Use the same index, ranking and versioned asset base as Help > Search Documentation.
async function manual(base) {
    if (!cachedIndex || cachedIndex.base !== base) {
        const index = await (await read(base, "docs/search-index.json")).json();
        cachedIndex = {base, documents: index.documents, search: createDocumentationSearch(index)};
    }
    return cachedIndex;
}

export async function searchDocs(base, {query, limit = 10}) {
    if (typeof query !== "string" || !query.trim() || query.length > 160 ||
        !Number.isInteger(limit) || limit < 1 || limit > 30) throw new Error("Supply a search phrase and a limit from 1 to 30");
    const {search} = await manual(base);
    const {results, total} = search(query, limit);
    return {total, results: results.map(({file, title, heading, snippet}) => ({file, title, heading, snippet}))};
}

export async function readDoc(base, {file, offset = 0}) {
    const {documents} = await manual(base);
    const doc = documents.find(entry => entry.file === file);
    if (!doc || !/^(README|docs\/[\w/-]+)$/.test(file)) throw new Error("Use a file ID returned by searchDocs");
    const markdown = await (await read(base, file + ".md")).text();
    if (!Number.isInteger(offset) || offset < 0 || offset > markdown.length) throw new Error("Invalid document offset");
    const end = Math.min(offset + 16000, markdown.length);
    return {file, title: doc.title, offset, nextOffset: end < markdown.length ? end : null,
        markdown: markdown.slice(offset, end)};
}
