// node scripts/vehicleReferences.mjs [supplemental-links.json] > references.csv
// The optional JSON file maps publication titles to additional source URLs.
import {readFileSync} from "node:fs";
import {PRESETS} from "../tools/vehicles/vehicleParameters.js";
import {referenceRecord} from "../tools/vehicles/presetReferences.js";

const links = process.argv[2] ? JSON.parse(readFileSync(process.argv[2],"utf8")) : {};
function row(fields) {
    const quote = value => '"' + String(value ?? "").replaceAll('"','""') + '"';
    process.stdout.write(fields.map(quote).join(",") + "\r\n");
}

row(["Preset ID","Preset","Type","Legacy model","Basis","Axis 1","Target 1 (m)","Axis 2","Target 2 (m)",
    "Target height (m)","Target draft (m)","Reference","URL or local file","Source dimensions or use","Catalog notes"]);
for (const preset of PRESETS) {
    const record = referenceRecord(preset);
    const {id,name,vehicleType,modelName,reference} = preset;
    const [first=[],second=[]] = record?.values ?? [];
    const rows = record?.entries.length ? record.entries : [["No source recorded"]];
    for (const [title,note,url] of rows) {
        const link = url ?? links[title];
        row([id,name,vehicleType,modelName,record?.quality,...(first.length ? first : ["",""]),
            ...(second.length ? second : ["",""]),record && reference.height,
            vehicleType === "ship" ? preset.parameters.draft : "",title,
            link === "ReferenceReview.md" ? "tools/vehicles/" + link : link,note,reference?.description]);
    }
}
