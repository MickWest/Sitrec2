import {orientSceneViews} from "../src/MobileViewLayout";

function scene(rects) {
    const nodes = Object.fromEntries(Object.entries(rects).map(([id, [left, top, width, height]]) =>
        [id, {left, top, width, height, visible:true, updateWH:jest.fn()}]));
    return {get:id => nodes[id], nodes};
}

const split = {mainView:[0,0,.6,1], lookView:[.6,0,.4,1]};
test.each([
    split,
    {mainView:[0,0,.6,1], video:[.6,0,.4,.45], lookView:[.6,.45,.4,.55]},
    {mainView:[0,0,.333,1], video:[.333,0,.333,1], lookView:[.666,0,.333,1]},
    {mainView:[0,0,.3784,1], video:[.3779,0,.36,.5], lookView:[.3779,.5,.36,.5], notesView:[.738,0,.262,1]},
    {video:[0,0,.5,1], video2:[.5,0,.5,1]},
])("rotate a complete split and restore its proportions", rects => {
    const manager = scene(rects);
    expect(orientSceneViews(manager, true)).toBe(true);
    expect(orientSceneViews(manager, true)).toBe(false);
    for (const [id,[left,top,width,height]] of Object.entries(rects)) {
        expect(manager.get(id)).toMatchObject({left:top, top:left, width:height, height:width});
    }
    expect(orientSceneViews(manager, false)).toBe(true);
    for (const [id,[left,top,width,height]] of Object.entries(rects)) {
        expect(manager.get(id)).toMatchObject({left,top,width,height});
    }
});

test.each([{left:.2}, {width:-1}, {dockedSidebar:"left"}, {doubled:true}, {visible:false}])(
    "leave custom and non-tiled views alone", override => {
        const manager = scene(split);
        Object.assign(manager.get("mainView"), override);
        expect(orientSceneViews(manager, true)).toBe(false);
        expect(manager.get("lookView").updateWH).not.toHaveBeenCalled();
    });

test("a full-height notes pane with a small header offset fits below the scene", () => {
    const manager = scene({mainView:[0,0,.38,1],video:[.38,0,.36,.5],
        lookView:[.38,.5,.36,.5],notesView:[.74,.027,.26,1]});
    expect(orientSceneViews(manager, true)).toBe(true);
    expect(manager.get("notesView")).toMatchObject({left:0,top:.74,width:1,height:.26});
    expect(orientSceneViews(manager, false)).toBe(true);
    expect(manager.get("notesView")).toMatchObject({left:.74,top:0,width:.26,height:1});
});
