import {scriptAutoComments} from "../src/scriptedVideo/ScriptAutoComments";
import {runScriptJS} from "../src/scriptedVideo/ScriptJSRunner";

async function hints(lines, options, fps = 60) {
    const {events, errors} = await runScriptJS(lines.join("\n"), options);
    expect(errors).toEqual([]);
    return scriptAutoComments(lines, events, fps);
}

test("a helper's actual holds explain its frame and length regardless of its name", async () => {
    const lines = [
        "async function still(index, length) {",
        '    world("f" + index);',
        "    await wait(length / 60);",
        "}",
        "await still(1883, 120);",
        "await still(1883 + 1, 75);",
        ""
    ];
    const comments = await hints(lines);
    expect(comments[0]).toMatch(/Hold a scene frame/);
    expect(comments[1]).toMatch(/scene time/);
    expect(comments[4]).toBe("Hold scene frame 1883 for 2 s (120 output frames at 60 fps)");
    expect(comments[5]).toBe("Hold scene frame 1884 for 1.25 s (75 output frames at 60 fps)");
    expect(comments[6]).toBe("");
    expect((await hints(lines, {}, 30))[4]).toContain("60 output frames at 30 fps");
});

test("a loop of scene frames and camera beats gets one explanation per invocation", async () => {
    const comments = await hints([
        'const point = "37.2,-121.3,20";',
        "async function sequence(first, count) {",
        "    for (let i = 0; i < count; i++) {",
        '        world("f" + (first + i));',
        "        await orbit(point, .2, -.6);",
        "    }",
        "}",
        "await sequence(100, 40);",
        "await sequence(800, 10);"
    ]);
    expect(comments[0]).toMatch(/Latitude/);
    expect(comments[7]).toBe("Play frames 100–139 in 8 s · orbit point by -24°");
    expect(comments[8]).toBe("Play frames 800–809 in 2 s · orbit point by -6°");
});

test("a continuous world range describes the camera move without calling it a hold", async () => {
    const comments = await hints([
        'function shot() { world("f0", "f270"); return orbit("Plane", 9, 45); }',
        'await shot();'
    ]);
    expect(comments[0]).toMatch(/scene range/);
    expect(comments[1]).toBe("Play scene frame 0 → 270 in 9 s · orbit Plane by 45°");
});

test("a range can animate the scene while the camera waits", async () => {
    const comments = await hints([
        "function scene(a, b, move = wait) {",
        '    world("f" + a, "f" + b);',
        "    return move(4);",
        "}",
        "await scene(100, 130);",
        'await scene(130, 250, dt => orbit("car", dt, 15));'
    ]);
    expect(comments[0]).toMatch(/scene range/);
    expect(comments[2]).toContain("or keep the camera still");
    expect(comments[4]).toBe("Play scene frame 100 → 130 in 4 s");
    expect(comments[5]).toContain("orbit car by 15°");
});

test("captions use output time and settings and layouts use their resolved values", async () => {
    const comments = await hints([
        "# note",
        "function words(off, dur, line) { at(off, () => text(line, dur)); }",
        "await sleep(60);",
        'words(1.5, 5, "example");',
        'set view "Video Zoom %" 110',
        "view({look:[.5,0,.5,1], video:[0,0,.5,1]});",
        "wait 4",
        "& world f50",
        '&2 text "second" 1',
        "cut",
        'include "Replay"'
    ], {tabs:{Replay:"view main\nwait 1"}});
    expect(comments[0]).toBe("");
    expect(comments[1]).toMatch(/caption/);
    expect(comments[2]).toMatch(/clock/);
    expect(comments[3]).toBe("Caption at 1:01.5 for 5 s");
    expect(comments[4]).toBe("Set Video Zoom to 110%");
    expect(comments[5]).toBe("Show Video → Look left to right");
    expect(comments[7]).toBe("At shot start · Hold scene frame 50");
    expect(comments[8]).toBe("+2 s from shot start · Caption at 1:02 for 1 s");
    expect(comments[9]).toMatch(/without easing/);
    expect(comments[10]).toContain("Replay");
});

test("direct commands and aliases all explain their effects in a single row", async () => {
    const lines = [
        "view main", "zoom A 3 200", "orbit A 2 90 50", "follow A 3", "ride A 4 B 42 13",
        "track A 2", "fov 35 1", "flyto look 0", "rise A 4 500", "from A 0 90 20 30",
        "moveto 37,-121,0 3 A", "fade main 1 .5", "world f20..f40", "intent feature",
        'on "Labels"', 'off "Labels"', 'title "A caption" 3',
        'set("menu", "line\\nbreak", false);'
    ];
    const comments = await hints(lines);
    expect(comments).toHaveLength(lines.length);
    for (const comment of comments) {
        expect(comment).toBeTruthy();
        expect(comment).not.toMatch(/[\n\r]|undefined|NaN/);
    }
});
