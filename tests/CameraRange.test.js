/** @jest-environment jsdom */

import {graphRangeControls, graphScale} from "../src/timeline/GraphRange";
import {CameraTracks} from "../src/timeline/CameraTracks";
import {sampleTrack} from "../src/timeline/Tracks";

function graph() {
    const t = {camera:{}, color:"#ffbe63", data:{
        path:"Camera 1/Tilt", interpolation:"linear", keys:[[0,0], [379,7.796196], [675,1]]
    }};
    const line = {t, label:document.createElement("div")};
    let frame = 379;
    const editor = {
        m:{frame:() => frame, frames:() => 900},
        draw() {
            line.scale = graphScale(t, 300, 600);
            update(...line.scale, sampleTrack(t.data, frame));
        },
    };
    const update = graphRangeControls(editor, line);
    editor.draw();
    const [slider, field] = line.label.querySelectorAll("input");
    const click = text => [...line.label.querySelectorAll("button")].find(b => b.textContent === text).click();
    return {t, line, slider, field, click, seek:f => { frame = f; editor.draw(); }};
}

test("FOV keeps its initial ±1° through a second key, a move and a zoom until Auto is selected", () => {
    const fovEditor = {useEditor:true, editorView:{points:[{x:0, y:0}], onChange() {}}};
    const tracks = new CameraTracks(id => id === "fovEditor" ? fovEditor : undefined);
    tracks.sync(900);
    const t = tracks.groups[0].tracks[0];
    const line = {t, label:document.createElement("div")};
    const update = graphRangeControls({draw() {}, m:{frame:()=>116}}, line);
    const auto = [...line.label.querySelectorAll("button")].find(b => b.textContent === "Auto");
    expect(graphScale(t, 0, 899)).toEqual([-1, 1]);
    tracks.edit(t, null, 116, -.02127659574468077, true);
    tracks.sync(900);
    expect(graphScale(t, 0, 899)).toEqual([-1, 1]);
    tracks.edit(t, 116, 120, -.03, true);
    tracks.sync(900);
    expect(graphScale(t, 110, 130)).toEqual([-1, 1]);
    update(-1, 1, -.03);
    expect(auto.getAttribute("aria-pressed")).toBe("false");
    auto.click();
    expect(graphScale(t, 0, 899)[1]).toBeLessThan(.01);
});

test("the range slider zooms around a nonzero offset, then stays put during edits and seeks", () => {
    const {t, line, slider, click, seek} = graph();
    const original = JSON.stringify(t.data);
    const auto = line.scale;
    slider.value = "-2";
    slider.dispatchEvent(new Event("input"));
    expect(line.scale).toEqual([7.796196 - .01, 7.796196 + .01]);
    expect(graphScale(t, 0, 899)).toEqual(line.scale);
    seek(675);
    expect(line.scale).toEqual([7.796196 - .01, 7.796196 + .01]);
    click("Center");
    expect(line.scale).toEqual([.99, 1.01]);
    click("0°");
    expect(line.scale).toEqual([-1.1, 1.1]);
    slider.value = slider.max;
    slider.dispatchEvent(new Event("input"));
    expect(line.scale).toEqual([-180, 180]);
    click("Auto");
    expect(line.scale).toEqual(auto);
    expect(JSON.stringify(t.data)).toBe(original);
    expect(t.graphRange).toBeUndefined();
});

test("an exact range stays on its own track through changes to the curve and rejects invalid entries", () => {
    const {field, line, t, slider, seek} = graph();
    const other = graph();
    const set = v => {
        field.value = v;
        field.dispatchEvent(new Event("change"));
    };
    set("0.01234");
    expect(t.graphRange).toEqual({center:7.796196, radius:.01234});
    expect(other.t.graphRange).toBeUndefined();
    const before = line.scale;
    t.data.keys[1][1] += .0003;
    seek(379);
    expect(line.scale).toEqual(before);
    set("");
    expect(field.valueAsNumber).toBe(.01234);
    set("0");
    expect(t.graphRange.radius).toBe(.001);
    set("1000");
    expect(t.graphRange.radius).toBe(180);
    slider.dispatchEvent(new MouseEvent("dblclick"));
    expect(t.graphRange).toBeUndefined();
});
