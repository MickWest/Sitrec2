import {button, el} from "./TimelineControls";
import {sampleTrack} from "./Tracks";

// This is a graph viewport. Keep it on the row, outside the native
// keyframes, so editing, undoing and redrawing never rescale a manual view.
export function graphScale(t, begin, end) {
    if (t.graphRange) {
        const {center, radius} = t.graphRange;
        return [center - radius, center + radius];
    }
    if (!t.camera && t.target) {
        const {min, max} = t.target;
        if (min != null && max > min) return [min, max];
    }
    let low = sampleTrack(t.data, begin), high = low;
    const include = v => { low = Math.min(v, low); high = Math.max(v, high); };
    include(sampleTrack(t.data, end));
    for (const [x, y] of t.data.keys) if (x >= begin && x <= end) include(y);
    const pad = high === low ? 1 : Math.max(.00001, (high - low) * .12);
    return [low - pad, high + pad];
}

export function graphRangeControls(editor, line) {
    const {t, label} = line;
    const degrees = !!t.camera;
    const {min, max, step} = t.target ?? {};
    const minRadius = degrees ? .001 : Math.max(1e-9, (step || 1e-6) / 2);
    const maxRadius = degrees ? 180 : Math.max(minRadius * 10, max - min > 0 ? max - min : 1e4);
    const limit = v => Math.max(minRadius, Math.min(maxRadius, v));
    const unit = degrees ? "°" : "";
    const row = el(label, "div", degrees ? "graph-range camera-range" : "graph-range");
    el(row, "span", "range-label", "Range");
    const slider = el(row, "input");
    slider.type = "range";
    slider.min = Math.log10(minRadius);
    slider.max = Math.log10(maxRadius);
    slider.step = "any";
    slider.style.accentColor = line.color;
    slider.title = "Adjust vertical range from fine to wide. Double-click for Auto.";
    slider.setAttribute("aria-label", t.data.path + " vertical range");
    el(row, "span", "", "±");
    const field = el(row, "input");
    field.type = "number";
    field.min = minRadius;
    field.max = maxRadius;
    field.step = "any";
    if (t.graphRange) field.value = t.graphRange.radius;
    field.title = "Range above and below the center (" + minRadius + " to " + maxRadius + unit + ")";
    field.setAttribute("aria-label", t.data.path + (degrees ? " range in degrees" : " range"));
    if (degrees) el(row, "span", "", unit);

    const current = () => sampleTrack(t.data, editor.m.frame());
    const radius = () => {
        if (t.graphRange) return t.graphRange.radius;
        const [low, high] = line.scale ?? graphScale(t, 0, editor.m.frames() - 1);
        return limit(+((high - low) / 2).toPrecision(4));
    };
    // Anchor a fresh zoom at the playhead so even a small correction to a
    // large offset remains visible. Keep the center fixed during edits.
    const set = (radius, center = t.graphRange?.center ?? current()) => {
        t.graphRange = {center, radius:limit(radius)};
        (editor.owner ?? editor).draw();
    };
    const fit = () => {
        delete t.graphRange;
        (editor.owner ?? editor).draw();
    };
    slider.oninput = () => set(+(10 ** slider.valueAsNumber).toPrecision(3));
    slider.ondblclick = fit;
    field.onchange = () => {
        if (Number.isFinite(field.valueAsNumber)) set(field.valueAsNumber);
        field.value = radius();
    };
    field.onkeydown = e => {
        if (e.key === "Escape") field.value = radius();
        if (e.key === "Escape" || e.key === "Enter") field.blur();
    };
    const center = button(row, "Center", "Center the graph on the current value", () => set(radius(), current()));
    button(row, "0" + unit, "Center the graph on zero", () => {
        const needed = Math.abs(current());
        const r = radius();
        set(needed > r ? +(needed * 1.1).toPrecision(3) : r, 0);
    });
    const auto = button(row, "Auto", "Fit the visible curve as you zoom or pan", fit);

    return (low, high, value) => {
        const manual = t.graphRange;
        const r = manual?.radius ?? +((high - low) / 2).toPrecision(4);
        if (field.ownerDocument.activeElement !== field && field.valueAsNumber !== r) field.value = r;
        if (line.lastRadius !== r) {
            slider.value = Math.log10(limit(r));
            slider.setAttribute("aria-valuetext", "±" + r + unit);
            line.lastRadius = r;
        }
        if (auto.getAttribute("aria-pressed") !== String(!manual)) {
            auto.classList.toggle("on", !manual);
            auto.setAttribute("aria-pressed", String(!manual));
        }
        center.classList.toggle("on", value < low || value > high);
    };
}
