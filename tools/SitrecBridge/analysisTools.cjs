// Shared JSON is also read directly by the server chat tool builder.
const {fields, tools} = require("./analysisTypes.json");
const analysisTools = Object.fromEntries(Object.entries(tools).map(([fn, {description, params, required}]) => {
    const properties = Object.fromEntries(Object.entries(params).map(([key, field]) => [key, fields[field]]));
    return [fn, {
        name: "sitrec_" + fn.replace(/[A-Z]/g, c => "_" + c.toLowerCase()), description,
        inputSchema: {type:"object", properties, required, additionalProperties:false},
    }];
}));

// Flat schemas here are shared with the browser adapter. Reject unknown
// fields before calling the legacy API, which can coerce strings to numbers.
function validateAnalysis(fn, input) {
    const {properties, required} = analysisTools[fn].inputSchema;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected an argument object.");
    for (const key of required) if (!Object.hasOwn(input,key)) throw new Error("Missing " + key);
    for (const [key,v] of Object.entries(input)) {
        if (!Object.hasOwn(properties,key)) throw new Error("Unknown argument " + key);
        const field = properties[key];
        if ((field.enum && !field.enum.includes(v)) ||
            (field.type === "string" ? typeof v !== "string" || !v.trim() || v.length > field.maxLength
                : !Number.isFinite(v) || (field.type === "integer" && !Number.isSafeInteger(v))
                    || v < field.minimum || v > field.maximum)) throw new Error("Invalid " + key);
    }
}
module.exports = {analysisTools, validateAnalysis};
