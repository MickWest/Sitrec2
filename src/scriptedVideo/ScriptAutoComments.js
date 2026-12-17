// Read-only annotations for the editor backdrop. Use the runner's existing
// trace, so renamed helpers, expressions and loops get their actual values.
// Never execute a second copy of the script to explain it.
const num = n => String(+n.toFixed(3));
const seconds = n => num(n) + " s";
const clock = t => {
    const ms = Math.round(t * 1000);
    const sec = ms % 60000 / 1000;
    return Math.floor(ms / 60000) + ":" + (sec < 10 ? "0" : "") + num(sec);
};
const frame = value => /^f\d+(\.\d+)?$/i.test(value) ? "scene frame " + value.slice(1) : value;
const viewName = name => ({mainView:"Main", lookView:"Look", main:"Main", look:"Look", video:"Video"})[name] || name;

function describeView(e) {
    if (!e.layoutSpec) return "Show " + (e.preset || viewName(e.view)) + (e.preset ? " layout" : " full screen");
    const views = Object.entries(e.layoutSpec).sort((a,b) => a[1].left - b[1].left);
    const across = views.length > 1 && views.every(([,r],i) => !i || r.left > views[i-1][1].left);
    return "Show " + views.map(([name]) => viewName(name)).join(across ? " → " : " + ") + (across ? " left to right" : "");
}

function describeSetting(e) {
    const path = e.path.replace(/^Show /i, "");
    if (typeof e.value === "boolean") {
        if (e.type === "set" && e.menu !== "showhide" && path === e.path) return "Turn " + path + (e.value ? " on" : " off");
        return (e.value ? "Show " : "Hide ") + path;
    }
    if (typeof e.value === "number" && e.path.endsWith(" %")) return "Set " + e.path.slice(0,-2) + " to " + num(e.value) + "%";
    return "Set " + e.path + " to " + (typeof e.value === "number" ? num(e.value) : e.value);
}

function describeCommand(e, names) {
    const target = names.get(e.target) || e.target;
    const over = e.dur ? " over " + seconds(e.dur) : "";
    switch (e.type) {
        case "world": return e.from === e.to ? "Hold " + frame(e.from) : "Play from " + frame(e.from) + " to " + frame(e.to);
        case "mapCamera": return "Frame " + target + (e.options.orthographic ? " in parallel projection" : "")
            + (e.options.elevation != null ? " from " + num(e.options.elevation) + "° above the horizon" : "") + over;
        case "image": return "Show image " + e.name + " for " + seconds(e.dur);
        case "mapOverlay": return "Show " + (e.options.video ? "video " + e.options.video + " on " : "") + e.name + " for " + seconds(e.dur);
        case "trackPath": return "Draw " + e.name + (e.options.raw ? " from recorded fixes" : " from the scene track") + " for " + seconds(e.dur);
        case "person": return "Show the person holding the " + target + " camera in " + (e.options.orientation || "portrait") + " for " + seconds(e.dur);
        case "phoneCamera": return (e.options.enter ? "Fly into the phone lens and align with " : "Move relative to the phone at ") + target + over;
        case "view": return describeView(e) + over;
        case "text": return "Caption at " + clock(e.start) + " for " + seconds(e.dur);
        case "cut": return "Start the next shot without easing from the previous camera position";
        case "intent": return e.intent === "feature" ? "Check framing for a close shot" : "Check framing for an establishing shot";
        case "set": case "show": case "hide": return describeSetting(e);
        case "wait": return "Keep the camera still for " + seconds(e.dur);
        case "zoom": return "Zoom toward " + target + (e.endDist > 0 ? " to " + num(e.endDist) + " m" : "") + over;
        case "orbit": return "Orbit " + target + " by " + num(e.degrees) + "°" + (e.rise ? ", rise " + num(e.rise) + " m" : "") + over;
        case "track": return "Keep looking at " + target + " for " + seconds(e.dur);
        case "follow": return "Follow " + target + " from " + num(e.distance) + " m behind and " + num(e.height) + " m above" + over;
        case "ride": return "Ride " + num(e.height) + " m above " + target + (e.lookAt ? " looking at " + e.lookAt : "") + " for " + seconds(e.dur);
        case "fov": return "Set the field of view to " + num(e.fov) + "°" + over;
        case "flyto": return "Move to the " + target + " camera" + over;
        case "rise": return "Move vertically " + num(e.meters) + " m while watching " + target + over;
        case "from": return "View " + target + " from " + num(e.distance) + " m, bearing " + num(e.bearing) + "°, elevation " + num(e.elevation) + "°" + over;
        case "moveto": return "Move to " + e.pos + (e.lookAt ? " looking at " + e.lookAt : "") + over;
        case "fade": return "Fade " + viewName(e.viewName) + " to " + num(e.to * 100) + "% opacity" + over;
        default: return "";
    }
}

// A call can play a range or schedule a series of individual frames.
// Explain the whole shot once, in scene frames and screen time.
function describeShot(worlds, beats, fps, names) {
    const first = worlds[0], last = worlds.at(-1), camera = beats[0];
    const duration = beats.at(-1).start + beats.at(-1).dur - camera.start;
    const range = first.from !== first.to;
    if (!range && worlds.length === 1 && camera.type === "wait") {
        const count = Math.round(duration * fps);
        const output = count > 0 && Math.abs(count / fps - duration) < 1e-6
            ? " (" + count + " output " + (count === 1 ? "frame" : "frames") + " at " + fps + " fps)" : "";
        return "Hold " + frame(first.from) + " for " + seconds(duration) + output;
    }
    const target = names.get(camera.target) || camera.target;
    let shot = worlds.length === 1 ? "Hold " + frame(first.from) : "Step from " + frame(first.from) + " to " + last.from.replace(/^f(?=\d)/i, "");
    if (worlds.length > 1 && /^f\d+$/i.test(first.from) && /^f\d+$/i.test(last.from)) {
        shot = "Play frames " + first.from.slice(1) + "–" + last.from.slice(1);
    }
    if (range) shot = "Play " + frame(first.from) + " → " + first.to.replace(/^f(?=\d)/i, "");
    shot += (worlds.length === 1 && !range ? " for " : " in ") + seconds(duration);
    if (camera.type === "orbit") {
        const angle = beats.reduce((total,e) => total + e.degrees, 0);
        shot += " · orbit " + target + " by " + num(angle) + "°";
    } else if (camera.type === "ride") {
        shot += " · ride " + num(camera.height) + " m above " + target;
    }
    return shot;
}

function explainEvents(row, fps, names) {
    const e = row[0];
    if (e.includedFrom) return "Run the " + e.includedFrom + " script here";
    if (row.length === 1) return describeCommand(e, names);
    const worlds = row.filter(x => x.type === "world");
    const beats = row.filter(x => x.dur > 0);
    if (worlds.length && worlds.length === beats.length
        && worlds.every((w,i) => (worlds.length === 1 || w.from === w.to) && w.start === beats[i].start)
        && beats.every((b,i) => b.type === beats[0].type && b.target === beats[0].target
            && (!i || Math.abs(beats[i - 1].start + beats[i - 1].dur - b.start) < 1e-6))
        && ["wait","orbit","ride"].includes(beats[0].type)) {
        return describeShot(worlds, beats, fps, names);
    }
    const from = row.find(x => x.type === "from"), fov = row.find(x => x.type === "fov");
    if (from && fov) {
        const labels = row.find(x => x.path === "Labels in Main");
        return describeCommand(from, names) + " · " + num(fov.fov) + "° FOV" + (labels ? (labels.value ? ", labels on" : ", labels off") : "");
    }
    if (typeof e.value === "boolean" && row.every(x => x.path && x.value === e.value)) {
        return (e.value ? "Show " : "Hide ") + row.map(x => x.path.replace(/^Show /i, "")).join(", ");
    }
    if (row.length <= 2) return row.map(x => describeCommand(x, names)).join(" · ");
    return "Schedule " + row.length + " actions starting at " + clock(e.start);
}

// Recognize common scheduling idioms that don't emit a timeline block.
function explainCode(code, types, next, targets) {
    if (/^(?:await\s+)?sleep\(/.test(code)) return "Advance the script clock without adding a camera move";
    if (/^await\s+all\(/.test(code)) return "Continue when the last of these actions finishes";
    if (/^await\s+\w+;?$/.test(code)) return "Wait for this action to finish";
    if (/^if\s*\(!included\(\)/.test(code)) return "Only run this when the tab plays on its own";
    if (/^await\s+\w+\(/.test(code) && types?.has("world")) return "Schedule the shot and advance the script clock";
    const value = code.match(/^(?:let|const)\s+\w+\s*=\s*["']([^"']+)["']/)?.[1];
    if (value && /^-?[\d.]+,-?[\d.]+,-?[\d.]+$/.test(value)) return "Latitude, longitude and altitude in metres";
    if (targets.has(value)) return "Name the camera targets";
    if (/=\s*\[$/.test(code) && /^\s*"\d+",?$/.test(next)) return "Store the lookup digits in chunks";
    if (/^\]\.join\(""\)/.test(code)) return "Join the chunks into one string without separators";
    if (/=\s*Number\(\w+\[\w+\+\+\]\)/.test(code)) return "Read the next entry as a number and advance the index";
    if (/=\s*\w+\.end\s*;?$/.test(code)) return "Remember when this action finishes";
    if (/^if\s*\(.+\)\s*throw\s+Error\(/.test(code)) return "Stop the script if this condition is true";
    if (/^for\s*\(let \w+\s*=\s*0;\s*\w+\s*</.test(code) && /Math\.round\(|\w+\(\w+\s*\+\s*1\)/.test(next)) return "Calculate each step's duration in turn";
    if (/^while\s*\(\s*frame\s*</i.test(code)) return "Stop before the end frame";
    if (/^frame\s*\+=/i.test(code)) return "Advance the source frame number";
    if (/^\w+\s*\+=/.test(code) && /\/\s*\d+\s*-\s*1e-/.test(next)) return "Accumulate the output frame count";
    if (/=\s*(\w+)\(\w+\s*\+\s*1\)\s*-\s*\1\(\w+\)/.test(code)) return "Time between adjacent boundaries";
    if (/=>.*\?.*:.*-\s*1e-\d+/.test(code)) return "Shift internal boundaries slightly earlier to avoid rounding errors";
    if (/\?[^;]+:\s*wait\(/.test(code)) return "Run the camera move if supplied, otherwise hold the camera still";
    if (/Math\.round\(.+\)\s*-\s*Math\.round\(/.test(code)) return "Subtract rounded boundaries to avoid accumulating rounding errors";
    const rate = code.match(/=\s*\w+\s*\/\s*(\d+)\s*-\s*1e-\d+\s*-\s*\w+/);
    if (rate) return "Time left to the next " + rate[1] + " fps boundary, minus a rounding guard";
    if (/=\s*\w+\s*\*\s*\d+\s*\/\s*\d+/.test(code) && /\b(?:video|look|main)\s*:\s*\[/.test(next)) return "Scale the view height to preserve the aspect ratio";
    if (/\b(?:video|main|look)\s*:\s*\[/.test(code)) return "Left, top, width and height as fractions of the output frame";
    // A helper can be called with different arguments. Explain the role of
    // each command inside it without copying values from any single call.
    if (!types) return "";
    if (types.has("range")) {
        if (types.size === 1) return "Set the scene time range for this shot";
        return "Play a scene range over the specified duration";
    }
    if (types.has("world")) {
        if (types.size === 1) return "Set the scene time for this shot";
        return types.has("orbit") || types.has("ride") ? "Step through scene frames with a timed camera move" : "Hold a scene frame for a specified duration";
    }
    if (types.has("from")) return "Position the camera by bearing, distance and elevation";
    if (types.has("view")) return "Arrange the views in the output frame";
    if (types.has("text")) return "Schedule a caption at an offset for a specified duration";
    if (types.has("wait") && (types.has("orbit") || types.has("ride"))) return "Run the chosen camera move or keep the camera still";
    if (types.has("orbit")) return "Rotate the camera around the target";
    if (types.has("ride")) return "Attach the camera to a moving target";
    if (types.has("wait")) return "Hold the camera still for this step";
    if (types.has("fov")) return "Set the camera field of view in degrees";
    if (types.has("set")) {
        if (/\bset\(["']showhide["']/.test(code)) return "Toggle this overlay during playback";
        if (/\(\s*(?:true|false)\s*\)/.test(code)) return "Apply these settings to the current shot";
        return "Change scene controls for playback";
    }
    return "";
}

export function scriptAutoComments(lines, events, fps) {
    const rows = new Map(), inner = new Map(), helpers = new Map(), names = new Map();
    const targets = new Set();
    const note = (map, key, event) => {
        if (!map.has(key)) map.set(key, new Set());
        map.get(key).add(event.type === "world" && event.from !== event.to ? "range" : event.type);
    };
    for (const line of lines) {
        const point = line.match(/^\s*(?:let|const)\s+(\w+)\s*=\s*["'](-?[\d.]+,-?[\d.]+,-?[\d.]+)["']/);
        if (point) names.set(point[2], point[1]);
    }
    for (const e of events) {
        if (!e.line || !lines[e.line - 1]) continue;
        if (e.target) targets.add(e.target);
        if (!rows.has(e.line)) rows.set(e.line, []);
        rows.get(e.line).push(e);
        if (e.includedFrom) continue;
        for (const site of e.chain || []) {
            if (site.line !== e.line) note(inner, site.line, e);
        }
    }
    for (const [line, row] of rows) {
        const call = lines[line - 1].match(/^\s*(?:await\s+)?(\w+)\(/);
        if (call) for (const e of row) note(helpers, call[1], e);
    }
    return lines.map((line, i) => {
        const code = line.trim();
        if (!code || /^(#|\/\/|\/\*)/.test(code)) return "";
        const row = rows.get(i + 1);
        const def = code.match(/^(?:async\s+)?function\s+(\w+)\s*\(/);
        const types = inner.get(i + 1) || helpers.get(def?.[1]);
        let hint = row ? explainEvents(row, fps, names) : explainCode(code, types, lines[i + 1] || "", targets);
        const concurrent = code.match(/^&([\d.]*)\s*/);
        if (hint && concurrent) hint = (concurrent[1] ? "+" + concurrent[1] + " s from shot start" : "At shot start") + " · " + hint;
        // A quoted script argument can contain newlines. Never let it add
        // another row to the editor's visual layer.
        return hint.replace(/\s+/g, " ").trim();
    });
}
