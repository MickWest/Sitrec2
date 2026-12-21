import {captureModalKeyboard} from "../ModalKeyboard";
import {saveTerrainPairing, terrainPairingCode} from "./TerrainPairing";

// The scene owns the photo and the bridge actions. Only an explicit Apply invokes a camera change.
const features = {
    skyline: ["Skyline", "#ffcf54", "Trace the exposed horizon. Skip trees, buildings and clouds."],
    ridges: ["Ridges", "#55f0ec", "Follow a crest in order. Use New ridge for each separate line."],
    shore: ["Far shore", "#62b3ff", "Mark the far edge of visible water, where it meets the land."],
    flat: ["Flat", "#a2ef81", "Sample land that looks nearly level, below 12° slope."],
    steep: ["Steep", "#ff9467", "Sample steep faces above 20° slope. Avoid uncertain ground."],
};
const numeric = {
    lat: ["Latitude", -89, 89], lon: ["Longitude", -180, 180],
    radiusM: ["Radius (m)", 0, 20000], spacingM: ["Spacing (m)", 1, 20000],
    rangeKm: ["Range (km)", .1, 80], nearM: ["Ignore first (m)", 0, 80000],
    aglM: ["Above ground (m)", 0, 50000], refine: ["Refinements", 0, 3],
};
const angles = {
    heading: ["Heading", -720, 720], pitch: ["Pitch", -85, 85],
    roll: ["Roll", -85, 85], hfov: ["Horizontal FOV", 5, 145],
};
const styles = `
.terrainMatch {
    position:fixed; inset:0; z-index:10000; display:grid; place-items:center;
    background:#010810aa; font:13px/1.4 Arial,sans-serif; color:#edf5f5;
    color-scheme:dark; text-align:left; user-select:none;
}
.terrainMatch * {box-sizing:border-box}
.terrainMatch [hidden] {display:none!important}
.terrainMatch .panel {
    display:flex; flex-direction:column; overflow:hidden; width:min(97vw,1740px);
    height:min(94vh,1200px); border:1px solid #405260; border-radius:9px;
    background:#13212b; box-shadow:0 15px 60px #000b;
}
.terrainMatch :is(header,footer,nav,.row) {display:flex; align-items:center; gap:6px; flex-wrap:wrap}
.terrainMatch :is(header,footer) {padding:9px 12px; background:#1b2c37}
.terrainMatch header {border-bottom:1px solid #344854}
.terrainMatch header strong {font-size:16px; margin-right:7px}
.terrainMatch footer {border-top:1px solid #344854}
.terrainMatch .fill {flex:1; min-width:0}
.terrainMatch .main {display:grid; grid-template-columns:minmax(0,1fr) 320px; flex:1; min-height:0}
.terrainMatch .edit {display:flex; flex-direction:column; padding:9px; min-height:0; gap:7px}
.terrainMatch aside {border-left:1px solid #344854; min-height:0; overflow:auto; padding:13px}
.terrainMatch .photo {flex:1; min-height:0; width:100%; background:#060d13; cursor:crosshair; touch-action:none}
.terrainMatch iframe {border:0; width:100%; height:100%; min-height:0; background:#0c161e}
.terrainMatch :is(button,input,textarea) {
    font:inherit; font-size:13px; color:inherit; background:#243642; border:1px solid #3d5362;
    border-radius:5px; min-height:29px; padding:4px 8px; margin:0;
}
.terrainMatch button,.terrainMatch summary {cursor:pointer}
.terrainMatch button:hover {background:#304654}
.terrainMatch button:disabled {opacity:.48; cursor:default}
.terrainMatch button[aria-pressed=true] {background:#21504d; border-color:#6bd9c6; color:#befff4}
.terrainMatch button.primary {background:#8de3d1; color:#102e31; font-weight:bold; padding-inline:14px}
.terrainMatch button.primary:hover {background:#aaf8e7}
.terrainMatch button i {display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px}
.terrainMatch :is(small,p,label) {font-size:12px; color:#b5c7d2}
.terrainMatch p {margin:6px 0; overflow-wrap:anywhere}
.terrainMatch .grid {display:grid; grid-template-columns:1fr 1fr; gap:7px}
.terrainMatch .limits {display:grid; grid-template-columns:1.42fr 1fr 1fr; align-items:center; gap:5px}
.terrainMatch label {display:block; min-width:0}
.terrainMatch input[type=number],.terrainMatch textarea {
    background:#0d1921; width:100%; min-width:0; color:white; padding:4px 5px; user-select:text;
}
.terrainMatch textarea {resize:vertical; margin:3px 0 5px; height:48px}
.terrainMatch input[type=checkbox] {vertical-align:middle; min-height:0; accent-color:#80dbc5}
.terrainMatch h3 {font-size:11px; text-transform:uppercase; letter-spacing:1px; color:#85ddce; margin:0 0 8px}
.terrainMatch hr {border:0; border-top:1px solid #344854; margin:12px 0}
.terrainMatch details summary {padding:5px 0}
.terrainMatch progress {width:115px; accent-color:#80dbc5}
.terrainMatch .status {user-select:text; overflow-wrap:anywhere; max-height:70px; overflow:auto}
.terrainMatch .warning {color:#ffce85; white-space:pre-line; user-select:text}
.terrainMatch table {width:100%; border-collapse:collapse; text-align:left; font-variant-numeric:tabular-nums}
.terrainMatch td,.terrainMatch th {border-bottom:1px solid #344854; padding:7px 2px; vertical-align:top}
.terrainMatch td {user-select:text}
.terrainMatch td button {white-space:nowrap; font-size:12px}
.terrainMatch th {font-size:11px; color:#afc5d1}
@media(max-width:830px) {
    .terrainMatch .panel {height:98vh; width:99vw}
    .terrainMatch .main {display:flex; flex-direction:column; overflow:auto}
    .terrainMatch .edit,.terrainMatch iframe {flex:0 0 62vh; min-height:370px}
    .terrainMatch aside {overflow:visible; min-height:auto; border:0}
    .terrainMatch header small {display:none}
    .terrainMatch header strong {font-size:14px}
    .terrainMatch button {font-size:12px; padding:4px 6px}
    .terrainMatch footer progress {display:none}
}`;

function markup() {
    // Only static labels and field names enter this template.
    const input = (name, label, min, max) =>
        `<input type="number" name="${name}" aria-label="${label}" min="${min}" max="${max}" step="${name === "refine" ? 1 : "any"}" required>`;
    return `<style>${styles}</style><div class="panel">
        <header><strong>Match terrain</strong>
            <button data-action="photo">Photo</button><button data-action="compare" disabled>Best comparison</button>
            <span class="fill"></span><small class="size"></small>
            <button data-action="close" aria-label="Close terrain matcher">Close ×</button>
        </header>
        <div class="main"><div class="edit">
            <nav><button data-action="detect">Detect skyline</button>
            ${Object.entries(features).map(([id, [name, color]]) =>
                `<button data-mode="${id}"><i style="background:${color}"></i>${name}</button>`).join("")}
            <button data-action="next" hidden>New ridge</button></nav>
            <svg class="photo" aria-label="Mark visible terrain on the source photo">
                <image/><g fill="none" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 1px 1px #000)"/>
            </svg>
            <small class="hint"></small>
            <nav><button data-action="undo">Undo</button><button data-action="erase">Erase</button>
            <button data-action="clear">Clear layer</button><button data-action="reset">Clear all</button>
            <span class="fill"></span><button data-action="load">Import marks</button>
            <input type="file" accept=".json,application/json" hidden>
            <button data-action="save">Export</button></nav>
        </div>
        <iframe title="Interactive comparison of the top camera" sandbox="allow-scripts" referrerpolicy="no-referrer" tabindex="0" hidden></iframe>
        <aside><div class="config">
            <details class="pairing"><summary>Pair SitrecBridge</summary>
            <p>Run <code>node mcp-server.js --terrain-pair</code> in your SitrecBridge folder.
            For the downloaded bundle use <code>mcp-server.mjs</code>. Paste only the public code from your own Terminal.</p>
            <label>Public pairing code<textarea name="pairingCode" spellcheck="false" autocomplete="off"></textarea></label>
            <div class="row"><button data-action="pair">Save code</button>
            <button data-action="forget">Forget</button></div></details><hr>
            <h3>Search area</h3><div class="grid">
            ${Object.entries(numeric).map(([key, [label, min, max]]) =>
                `<label>${label}${input(key, label, min, max)}</label>`).join("")}</div>
            <hr><div class="limits"><h3>Angles (°)</h3><small>Min</small><small>Max</small>
            ${Object.entries(angles).map(([key, [label, min, max]]) =>
                `<label>${label}</label>${input(key + 0, label + " min", min, max)}${input(key + 1, label + " max", min, max)}`).join("")}</div>
            <p>Equal limits fix an angle. Use 330–390 to cross north.</p><hr>
            <div class="row"><label><input type="checkbox" name="water"> Map lakes</label>
            <label><input type="checkbox" name="offline"> Offline cache only</label></div>
            <details><summary>Sites, landmarks and water</summary>
            <label>Candidate sites JSON · replaces grid<textarea name="sites" placeholder="[[lat, lon, optional altitude in m], …]"></textarea></label>
            <label>Ground landmarks JSON<textarea name="landmarks" placeholder="[[pixel X, pixel Y, lat, lon], …]"></textarea></label>
            <label>Fixed altitude (m) · overrides above ground<input name="altM" type="number" min="-500" max="50000" step="any"></label>
            <label>Water polygons · overrides lake map<textarea name="waterGeoJSON" placeholder="Paste GeoJSON or load a local file"></textarea></label>
            <label>Load polygons <input name="waterFile" type="file" accept=".geojson,.json,application/json,application/geo+json"></label>
            <label>Level of all mapped water (m)<input name="waterLevelM" type="number" min="-500" max="9000" step="any"></label>
            </details><hr><p>Local bridge. Public map requests use the search area unless offline. The photo stays local.</p>
            <p>With no marks, search detects the skyline. Leave a visible feature out for an independent check.</p>
        </div><div class="results" hidden></div></aside></div>
        <footer><span role="status" class="status fill"></span><progress max="100" hidden></progress>
            <button data-action="cancel" hidden>Cancel</button><button class="primary" data-action="search">Search terrain</button>
        </footer></div>`;
}

function checkMarks(input, width, height) {
    if (!Array.isArray(input?.size) || input.size.length !== 2 || input.size[0] !== width || input.size[1] !== height)
        throw new Error(`Marks must match this ${width} × ${height} frame.`);
    const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
        && p[0] >= 0 && p[0] < width && p[1] >= 0 && p[1] < height;
    const layers = Object.keys(features);
    const unknown = Object.keys(input).find(key => !["size", "notes", ...layers].includes(key));
    if (unknown !== undefined) throw new Error("Unknown marks field " + unknown + ".");
    const {notes = ""} = input;
    if (typeof notes !== "string" || notes.length > 4096 || /[<>]/.test(notes))
        throw new Error("Use plain text for notes, up to 4096 characters.");
    const marks = {size: [width, height], notes};
    let total = 0;
    for (const key of layers) {
        const a = input[key] === undefined ? [] : input[key];
        if (!Array.isArray(a) || (key === "ridges"
            ? a.length > 32 || !a.every(r => Array.isArray(r) && r.length >= 2 && r.every(point))
            : !a.every(point))) throw new Error(key === "ridges" ? "Use at least two points per ridge and up to 32 ridges." : "Check the " + key + " points.");
        for (const line of key === "ridges" ? a : [a]) {
            total += line.length;
            if (line.length > 4096 || total > 8192)
                throw new Error("Use at most 4096 points per line and 8192 in total.");
        }
        // Keep the editor independent of a cached search, including the nested polylines.
        marks[key] = key === "ridges" ? a.map(line => line.slice()) : a.slice();
    }
    return marks;
}

function readRequest(field, marks) {
    const number = key => {
        const input = field(key);
        if (!input.checkValidity() || !Number.isFinite(input.valueAsNumber))
            throw new Error("Check " + (input.getAttribute("aria-label") || key) + ".");
        return input.valueAsNumber;
    };
    const options = {offline: field("offline").checked, water: field("water").checked ? "auto" : "none"};
    const request = {options};
    for (const key of ["sites", "landmarks"]) {
        const raw = field(key).value.trim();
        if (!raw) continue;
        try { request[key] = JSON.parse(raw); }
        catch { throw new Error("Invalid JSON for " + key + "."); }
        if (!Array.isArray(request[key]) || !request[key].length) throw new Error("Provide a list of " + key + ".");
    }
    const geo = field("waterGeoJSON").value.trim();
    if (geo) {
        try { request.waterGeoJSON = JSON.parse(geo); }
        catch { throw new Error("Invalid GeoJSON for the water polygons."); }
        if (!["Polygon","MultiPolygon","Feature","FeatureCollection"].includes(request.waterGeoJSON?.type))
            throw new Error("Use GeoJSON polygons or a collection of water features.");
    }
    for (const key of ["altM", "waterLevelM"]) {
        if (field(key).value || field(key).validity.badInput) request[key] = number(key);
    }
    for (const key of Object.keys(numeric)) {
        if (request.sites && ["lat", "lon", "radiusM", "spacingM", "refine"].includes(key)) continue;
        if (request.altM !== undefined && key === "aglM") continue;
        options[key] = number(key);
    }
    for (const [key, [label]] of Object.entries(angles)) {
        const pair = [number(key + 0), number(key + 1)];
        if (pair[0] > pair[1] || (key === "heading" && pair[1] - pair[0] > 360))
            throw new Error("Check the limits for " + label + ".");
        options[key] = pair;
    }
    if (options.nearM >= options.rangeKm * 1000) throw new Error("The ignored distance must be shorter than the range.");
    if (Object.keys(features).some(k => marks[k].length))
        request.observations = checkMarks(marks, ...marks.size);
    return request;
}

// SVG stays in native photo coordinates. Resize and letterboxing never alter saved marks.
function photoEditor(root, width, height, changed) {
    const svg = root.querySelector("svg");
    const layer = svg.querySelector("g");
    const button = name => root.querySelector(`[data-action="${name}"]`);
    let marks = checkMarks({size: [width, height]}, width, height);
    const history = [];
    let mode = "skyline", erase = false, next = true, drag;
    function paint() {
        layer.replaceChildren();
        const path = (d, color, size) => {
            const p = document.createElementNS(svg.namespaceURI, "path");
            p.setAttribute("d", d);
            p.setAttribute("stroke", color);
            p.setAttribute("stroke-width", size);
            p.setAttribute("vector-effect", "non-scaling-stroke");
            layer.append(p);
        };
        for (const b of root.querySelectorAll("[data-mode]")) {
            const k = b.dataset.mode;
            b.setAttribute("aria-pressed", String(k === mode));
            const lines = k === "ridges" ? marks[k] : [marks[k]];
            for (const line of lines) {
                if (!line.length) continue;
                const xy = line.map(([x,y]) => (x + .5) + " " + (y + .5));
                if (k === "ridges") path("M" + xy.join("L"), features[k][1], 2);
                path(xy.map(p => "M" + p + "h0").join(""), features[k][1], 5);
            }
        }
        button("next").hidden = mode !== "ridges";
        button("next").disabled = next || !marks.ridges.length;
        button("undo").disabled = !history.length;
        button("erase").setAttribute("aria-pressed", String(erase));
        svg.style.cursor = erase ? "cell" : "crosshair";
        const count = mode === "ridges" ? marks.ridges.length + " lines" : marks[mode].length + " points";
        root.querySelector(".hint").textContent = count + " · " + (erase ? "Drag to erase points on this layer." : features[mode][2]);
    }
    function remember() {
        history.push(JSON.stringify([marks, mode, next]));
        if (history.length > 50) history.shift();
        changed();
    }
    function replace(input, record = true) {
        const updated = checkMarks(input, width, height);
        if (record) remember();
        marks = updated;
        next = true;
        erase = false;
        paint();
    }
    root.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => {
        mode = b.dataset.mode;
        erase = false;
        paint();
    });
    button("next").onclick = () => { next = true; erase = false; paint(); };
    button("erase").onclick = () => { erase = !erase; paint(); };
    button("undo").onclick = () => {
        if (!history.length) return;
        [marks, mode, next] = JSON.parse(history.pop());
        changed();
        paint();
    };
    button("clear").onclick = () => {
        remember();
        marks[mode] = [];
        next = true;
        paint();
    };
    button("reset").onclick = () => replace({size: [width, height]});

    function mark(e, endpoint = false) {
        if (!drag || e.pointerId !== drag.id) return;
        const box = svg.getBoundingClientRect();
        const s = Math.min(box.width / width, box.height / height);
        if (!s) return;
        const x = Math.floor((e.clientX - box.left - box.width / 2) / s + width / 2);
        const y = Math.floor((e.clientY - box.top - box.height / 2) / s + height / 2);
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const delta = (a, b) => Math.hypot(x - a, y - b) * s;
        if (drag.last && delta(...drag.last) <= (endpoint ? 0 : 7)) return;
        if (!drag.last) {
            if (!erase && mode === "ridges" && next && marks.ridges.length >= 32) return;
            remember();
            if (!erase && mode === "ridges" && (next || !marks.ridges.length)) {
                marks.ridges.push([]);
                next = false;
            }
        }
        drag.last = [x,y];
        if (erase) {
            const keep = line => line.filter(p => delta(...p) > 12);
            marks[mode] = mode === "ridges" ? marks.ridges.map(keep).filter(r => r.length) : keep(marks[mode]);
        } else (mode === "ridges" ? marks.ridges.at(-1) : marks[mode]).push([x, y]);
        paint();
    }
    svg.onpointerdown = e => {
        if (drag || e.button !== 0) return;
        drag = {id: e.pointerId};
        svg.setPointerCapture(e.pointerId);
        mark(e);
    };
    svg.onpointermove = e => mark(e);
    svg.onpointerup = svg.onlostpointercapture = svg.onpointercancel = e => {
        if (!drag || e.pointerId !== drag.id) return;
        if (e.type === "pointerup") mark(e, true);
        drag = null;
    };
    paint();
    return {replace, read: () => marks};
}

function renderRanking(parent, result, applyRank) {
    parent.replaceChildren();
    const add = (tag, text, where = parent) => {
        const node = document.createElement(tag);
        node.textContent = text;
        where.append(node);
        return node;
    };
    const fmt = (v, digits = 1) => Number.isFinite(v) ? v.toFixed(digits) : "—";
    const coords = row => fmt(row.lat, 5) + ", " + fmt(row.lon, 5);
    add("h3", "Candidate cameras");
    add("p", `${result.sitesRanked} ranked · ${result.sitesTested} tested. Lower loss fits better. Compare the top view before applying a camera.`);
    if (result.warnings?.length) add("p", result.warnings.join("\n")).className = "warning";
    const table = add("table", "");
    const head = table.createTHead().insertRow();
    for (const name of ["#", "Position and pose", "Loss"]) add("th", name, head);
    const body = table.createTBody();
    result.ranked.forEach((row, i) => {
        const tr = body.insertRow();
        tr.insertCell().textContent = i + 1;
        const pose = tr.insertCell();
        pose.textContent = coords(row);
        add("p", `${fmt(row.alt_m)} m · ${fmt(row.heading)}° heading\n` +
            `${fmt(row.pitch)}° pitch · ${fmt(row.roll)}° roll · ${fmt(row.hfov)}° HFOV`, pose);
        const score = tr.insertCell();
        score.textContent = fmt(row.loss, 3);
        const applyButton = add("button", "Apply #" + (i + 1), score);
        applyButton.onclick = () => applyRank(i + 1);
    });
    const best = result.ranked[0];
    if (best?.features) {
        add("hr", "");
        add("h3", "Top view · feature loss");
        for (const [key, f] of Object.entries(best.features)) {
            const label = features[key]?.[0] || key;
            add("p", label + " · " + fmt(f.loss, 3) + (f.count ? " · " + f.count + " samples" : ""));
        }
    }
    if (result.skylineOnly) add("p", "Skyline alone favours " + coords(result.skylineOnly) + ".");
}

/** Open a local editor. The supplied bridge functions own transport and cancellation. */
export function openTerrainMatchPanel({imageUrl, width, height, defaults, detect, search, apply, onClose,
                                      initialResult, initialParams}) {
    if (!/^data:image\/jpeg;base64,/i.test(imageUrl) || !Number.isInteger(width) || !Number.isInteger(height)
        || width < 1 || height < 1) throw new Error("Expected a local JPEG frame with pixel dimensions.");
    const root = document.createElement("div");
    root.className = "terrainMatch";
    root.dataset.interactionNative = "";
    root.setAttribute("aria-label", "Match terrain");
    root.innerHTML = markup();
    const get = selector => root.querySelector(selector);
    const field = key => get(`[name="${key}"]`);
    const button = name => get(`[data-action="${name}"]`);
    const viewer = get("iframe"), progress = get("progress");
    const notice = (message, warning = false) => {
        get(".status").textContent = message;
        get(".status").classList.toggle("warning", warning);
    };
    let closed = false, release, active, automaticMarks;
    const pairing = get(".pairing");
    pairing.open = !terrainPairingCode();
    const updatePairing = async code => {
        try {
            await saveTerrainPairing(code);
            field("pairingCode").value = "";
            pairing.open = !code;
            notice(code ? "Code saved. Detect or search to verify the bridge." : "Bridge pairing removed.");
        } catch {
            notice("Could not save the pairing. Check the code and browser storage.", true);
        }
    };
    button("pair").onclick = () => {
        const code = field("pairingCode").value.trim();
        if (!code) return notice("Paste the public code from SitrecBridge.", true);
        return updatePairing(code);
    };
    button("forget").onclick = () => updatePairing("");
    function close() {
        if (closed) return;
        closed = true;
        active?.abort();
        release?.();
        root.remove();
        onClose?.();
    }
    function view(results) {
        get(".config").hidden = results;
        get(".results").hidden = !results;
        viewer.hidden = !results || !viewer.hasAttribute("srcdoc");
        get(".edit").hidden = !viewer.hidden;
        button("search").hidden = results;
        button("compare").setAttribute("aria-pressed", String(results));
        button("photo").setAttribute("aria-pressed", String(!results));
        get("aside").scrollTop = 0;
    }
    function discardResults() {
        button("compare").disabled = true;
        viewer.removeAttribute("srcdoc");
        get(".results").replaceChildren();
        if (get(".config").hidden) view(false);
        notice("Search to rank possible camera positions.");
    }
    function busy(state, cancelable = true) {
        get(".main").inert = state;
        progress.hidden = !state;
        progress.removeAttribute("value");
        button("cancel").hidden = !state || !cancelable;
        button("search").disabled = state;
        for (const key of ["photo", "compare"]) button(key).disabled = state ||
            (key === "compare" && !get(".results").childElementCount);
    }
    async function run(message, task, done, cancelable = true) {
        if (active || closed) return;
        const job = active = new AbortController();
        busy(true, cancelable);
        notice(message);
        const live = () => active === job && !closed && !job.signal.aborted;
        const onProgress = update => {
            if (!live()) return;
            if (update.message) notice(update.message);
            if (Number.isFinite(update.percent)) progress.value = update.percent;
        };
        try {
            const value = await task(onProgress, job.signal);
            if (live()) done(value);
        } catch (error) {
            if (live()) notice(error.message || String(error), true);
        } finally {
            if (live()) {
                active = null;
                busy(false);
            }
        }
    }
    button("cancel").onclick = () => {
        active?.abort();
        active = null;
        busy(false);
        notice("Cancelled.");
    };
    button("close").onclick = close;
    button("photo").onclick = () => view(false);
    button("compare").onclick = () => view(true);
    get(".size").textContent = `${width} × ${height} px · Local bridge`;
    get("svg").setAttribute("viewBox", `0 0 ${width} ${height}`);
    const photo = get("image");
    photo.setAttribute("href", imageUrl);
    photo.setAttribute("width", width);
    photo.setAttribute("height", height);
    for (const key of Object.keys(numeric)) field(key).value = defaults[key] ?? "";
    for (const key of Object.keys(angles)) defaults[key].forEach((v,i) => field(key + i).value = v);
    field("offline").checked = defaults.offline;
    field("water").checked = defaults.water === "auto";
    for (const key of ["sites", "landmarks", "waterGeoJSON", "altM", "waterLevelM"]) {
        if (initialParams?.[key] != null) {
            field(key).value = JSON.stringify(initialParams[key]);
            get("details").open = true;
        }
    }
    get(".config").oninput = discardResults;
    field("waterFile").onchange = e => {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = "";
        run("Reading water polygons…", async () => JSON.parse(await file.text()), geo => {
            field("waterGeoJSON").value = JSON.stringify(geo);
            discardResults();
            notice("Loaded " + file.name + ". Check the mapped water in the comparison.");
        });
    };
    const editor = photoEditor(root, width, height, discardResults);
    const file = get(".edit input[type=file]");
    button("load").onclick = () => file.click();
    file.onchange = async () => {
        const selected = file.files[0];
        if (!selected) return;
        file.value = "";
        await run("Reading marks…", async () => JSON.parse(await selected.text()), value => {
            editor.replace(value);
            automaticMarks = undefined;
            notice("Imported marks. Check that the file belongs to this frame.");
        });
    };
    button("save").onclick = () => {
        try {
            const json = JSON.stringify(checkMarks(editor.read(), width, height), null, 2);
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([json], {type: "application/json"}));
            link.download = "observations.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        } catch (error) { notice(error.message, true); }
    };
    button("detect").onclick = () => run("Detecting skyline…", detect, ({observations}) => {
        const found = checkMarks(observations, width, height);
        editor.replace({...editor.read(), skyline: found.skyline, notes: found.notes});
        notice(found.notes || "Check the skyline and correct any misplaced points.");
    });
    function showResult(result, automatic) {
        if (result.observations) editor.replace(result.observations, false);
        // Display the estimated marks without turning an unchanged re-run into a
        // manual search. Sending observations disables automatic contrast scoring.
        automaticMarks = automatic ? JSON.stringify(editor.read()) : undefined;
        renderRanking(get(".results"), result, rank => run("Applying camera…",
            () => apply(rank), () => notice("Applied camera #" + rank + "."), false));
        if (result.comparisonHtml) {
            // Opaque origin. Permit the local viewer's own code, never remote loads.
            viewer.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`
                + result.comparisonHtml;
        }
        button("compare").disabled = false;
        view(true);
        notice(result.ranked.length ? "Review the fit. Apply changes the scene camera." : "No cameras ranked.");
    }
    button("search").onclick = () => {
        let request;
        try { request = readRequest(field, editor.read()); }
        catch (error) { notice(error.message, true); return; }
        if (automaticMarks === JSON.stringify(editor.read())) delete request.observations;
        discardResults();
        run("Searching terrain…", (onProgress, signal) => search(request, onProgress, signal),
            result => showResult(result, !request.observations));
    };
    view(false);
    discardResults();
    if (initialResult) showResult(initialResult, !initialParams?.observations);
    document.body.appendChild(root);
    try {
        release = captureModalKeyboard(root, {initialFocus: button("photo"), onCancel: close});
    } catch (error) {
        root.remove();
        throw error;
    }
    return {close};
}
