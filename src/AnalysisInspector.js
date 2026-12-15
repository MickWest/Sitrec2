import {analysisTools} from "../tools/SitrecBridge/analysisTools.cjs";
import {searchTasks} from "../tools/SitrecBridge/capabilities.cjs";
import {Globals, Sit} from "./Globals";
import {par} from "./par";
import {docUrl} from "./docsRegistry";

// A keyboard and pointer path to the same bounded operations as the bridge.
// Render returned values as text, including track names from imported files.
let active;
export function openAnalysisInspector(api) {
    if (active?.isConnected) {
        active.querySelector("input")?.focus();
        return;
    }
    const generation = Globals.loadGeneration;
    const dialog = active = document.createElement("dialog");
    dialog.setAttribute("aria-label","Analysis tools");
    dialog.style.cssText = "width:min(530px,88vw);max-height:80vh;overflow:auto;background:#202329;color:#eee;"
        + "border:1px solid #828a92;border-radius:6px;padding:12px;font:14px system-ui;color-scheme:dark";
    const add = (tag,parent,text) => {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        parent.append(node);
        return node;
    };
    const button = (label,action) => {
        const node = add("button",dialog,label);
        node.type = "button";
        node.style.cssText = "margin:5px 6px 5px 0;padding:4px 9px";
        node.onclick = action;
        return node;
    };
    button("Close",() => dialog.close()).style.float = "right";
    add("strong",dialog,"Analysis tools");
    const context = add("div",dialog);
    const search = add("input",add("label",dialog,"Find a tool "));
    search.type = "search";
    search.placeholder = "e.g. closest approach";
    const form = add("form",dialog);
    const select = add("select",form);
    select.setAttribute("aria-label","Analysis");
    select.style.cssText = "width:100%;margin:6px 0";
    const names = {
        findCapabilities:"Search all capabilities", thermalRadiance:"Blackbody radiance",
        sampleVideoStatistics:"Read video graph measurements", sampleTrack:"Measure tracks", sampleSightLines:"Sample sight lines",
        compareSightLines:"Compare stationary and distant targets", compareSatellite:"Compare satellites",
        projectVideoPixel:"Measure a video pixel", pickWorldPoint:"Locate a rendered point",
        fitPointsStatus:"Inspect landmark fit", matchSkylineStatus:"Inspect skyline candidates",
        samplePointTrack:"Read point tracks", sampleMotion:"Read motion",
        starFitStatus:"Inspect star fit", estimateTrackWind:"Estimate wind", inspectVideoTiming:"Inspect video timing",
        startAnalysis:"Start star or motion analysis", analysisJobStatus:"Check job", cancelAnalysis:"Stop job",
    };
    for (const [key,label] of Object.entries(names)) add("option",select,label).value = key;
    const hint = add("div",form);
    const fields = add("div",form);
    fields.style.cssText = "display:grid;grid-template-columns:auto 1fr;gap:4px;align-items:center;margin:6px 0";
    const choices = add("datalist",form);
    choices.id = "analysis-track-ids";
    const submit = add("button",form,"Run");
    submit.type = "submit";
    const status = add("div",dialog);
    status.setAttribute("role","status");
    const details = add("div",dialog);
    details.style.cssText = "max-height:32vh;overflow:auto;white-space:pre-wrap;font:12px monospace;user-select:text";
    let output = "", timer, ticket = 0;
    button("Copy results",async () => {
        try { await navigator.clipboard.writeText(output); status.textContent = "Copied"; }
        catch { status.textContent = "Select the results and copy them manually."; }
    });
    const stop = button("Stop",() => execute("cancelAnalysis",{jobId:stop.dataset.job}));
    stop.hidden = true;

    function render(data) {
        const {rows,...summary} = data;
        details.replaceChildren();
        const list = Array.isArray(rows) ? rows : [];
        const columns = [...new Set(list.flatMap(row => Object.keys(row)))];
        const lines = [JSON.stringify(summary,null,2)];
        add("div",details,lines[0]);
        if (list.length) {
            const table = add("table",details);
            table.style.cssText = "border-spacing:8px 2px;white-space:nowrap";
            const head = add("tr",add("thead",table));
            for (const key of columns) add("th",head,key).scope = "col";
            lines.push(columns.join("\t"));
            const body = add("tbody",table);
            for (const row of list) {
                const tr = add("tr",body);
                const values = columns.map(key => String(row[key] ?? ""));
                for (const value of values) add("td",tr,value);
                lines.push(values.join("\t"));
            }
        }
        output = lines.join("\n");
    }

    async function execute(fn,args) {
        clearTimeout(timer);
        const request = ++ticket;
        if (generation !== Globals.loadGeneration) return dialog.close();
        status.textContent = "Working…";
        submit.disabled = true;
        try {
            const response = await api.handleAPICall({fn,args},"ui");
            if (request !== ticket || !dialog.open) return;
            if (generation !== Globals.loadGeneration) return dialog.close();
            if (!response.success) throw new Error(response.error);
            const data = response.result;
            render(data);
            status.textContent = data.status ?? "Complete";
            stop.hidden = !data.jobId || !["running","stopping"].includes(data.status);
            if (!stop.hidden) {
                stop.dataset.job = data.jobId;
                timer = setTimeout(() => execute("analysisJobStatus",{jobId:data.jobId}),750);
            }
        } catch (error) {
            status.textContent = error.message;
            details.replaceChildren();
            output = "";
        } finally {
            if (request === ticket) submit.disabled = false;
        }
    }

    function showFields(match) {
        const fn = select.value;
        if (stop.hidden) {
            details.replaceChildren();
            output = "";
            status.textContent = "";
        }
        const {description,inputSchema} = analysisTools[fn];
        hint.textContent = description;
        const route = match ?? searchTasks(fn)[0];
        if (route) {
            const line = add("div",hint,route.hint + " ");
            const link = add("a",line,route.menu + " guide");
            link.href = docUrl("docs/" + route.manual);
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.style.color = "#9cf";
        }
        fields.replaceChildren();
        const first = Sit.aFrame ?? 0, last = Sit.bFrame ?? Sit.frames-1;
        const defaults = {query:search.value,startFrame:first,endFrame:last,frame:par.frame,
            stride:Math.ceil((last-first+1)/100),fx:0.5,fy:0.5};
        choices.replaceChildren();
        if (inputSchema.properties.id) {
            const point = fn === "samplePointTrack";
            api.handleAPICall({fn:point ? "samplePointTrack" : "listTracks",args:{}},"ui").then(response => {
                if (select.value !== fn || generation !== Globals.loadGeneration) return;
                for (const track of response.result?.tracks ?? []) {
                    const option = add("option",choices);
                    option.value = track.id;
                    option.label = track.displayName ?? track.name ?? track.id;
                }
            });
        }
        context.textContent = "Frame " + par.frame + " · " + Sit.frames + " frames · " + Sit.fps + " fps";
        for (const [key,field] of Object.entries(inputSchema.properties)) {
            const label = add("label",fields,key);
            const input = add(field.enum ? "select" : "input",fields);
            if (key === "id" || key === "otherId") input.setAttribute("list",choices.id);
            input.name = key;
            input.id = label.htmlFor = "analysis-field-" + key;
            input.required = inputSchema.required.includes(key);
            if (field.enum) {
                for (const option of field.enum) add("option",input,option);
            } else {
                if (field.type !== "string") {
                    input.type = "number";
                    input.step = field.type === "integer" ? "1" : "any";
                    input.min = field.minimum ?? "";
                    input.max = field.maximum ?? "";
                }
                input.value = defaults[key] ?? "";
                input.placeholder = field.description ?? "";
            }
        }
    }
    search.oninput = () => {
        const match = search.value.trim() && searchTasks(search.value)[0];
        select.value = Object.hasOwn(names,match?.operation) ? match.operation : "findCapabilities";
        showFields(match);
    };
    search.maxLength = 160;
    select.onchange = () => showFields();
    form.onsubmit = e => {
        e.preventDefault();
        const args = {};
        for (const field of fields.querySelectorAll("input,select")) {
            if (field.value !== "") args[field.name] = field.type === "number" ? field.valueAsNumber : field.value;
        }
        execute(select.value,args);
    };
    dialog.onkeydown = e => e.stopPropagation();
    dialog.onclose = () => { clearTimeout(timer); ++ticket; dialog.remove(); };
    document.body.append(dialog);
    showFields();
    dialog.showModal();
    search.focus();
}
