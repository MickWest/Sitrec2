import {fixtureFields} from "../../tools/vehicles/fixtureParameters.js";

// Use the same names, limits and units in the draft inspector and the
// live object folder. Only the designer replaces the type of emitter.
export function addFixtureControls(gui, p, {change, bindUndo, canChangeType = false}) {
    const rows = [];
    function fill() {
        for (const row of rows.splice(0)) row.destroy();
        for (const field of fixtureFields(p.lightType)) {
            const {key,type,label,min,max,step,options,value,tip} = field;
            if (key === "lightType" && !canChangeType) continue;
            p[key] ??= value;
            // Keep common indoor brightnesses easy to dial in. Sitrec's
            // elastic range grows as the slider reaches its right edge.
            const end = field.log ? Math.min(max, Math.max(25, Math.ceil(p[key]*2))) : max;
            const row = type === "color" ? gui.addColor(p,key) :
                type === "select" ? gui.add(p,key,Object.fromEntries(Object.entries(options).map(([k,v]) => [v,k]))) :
                type === "number" ? gui.add(p,key,min,end,step) : gui.add(p,key);
            if (field.log) row.elastic(1,max,false,true);
            rows.push(row);
            row.name(label);
            if (tip) row.tooltip(tip);
            row.onChange(v => {
                if (type === "number") {
                    v = p[key] = Number.isFinite(v) ? Math.max(min,Math.min(max,v)) : value;
                }
                change(key,v);
                if (key === "lightType") fill();
            });
            if (bindUndo) {
                row.listen();
                bindUndo(row,key);
            }
        }
    }
    fill();
}
