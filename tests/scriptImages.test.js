/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {runScriptJS} from "../src/scriptedVideo/ScriptJSRunner";
import {buildScriptSnippet} from "../src/scriptedVideo/ScriptAuthoring";
import {eventLabel} from "../src/scriptedVideo/ScriptCommands";
import {ScriptImages, drawScriptImage} from "../src/scriptedVideo/ScriptImages";

test("images own editable durations and can share a shot without moving the camera", async () => {
    const lines = [
        'image("Left", 9, {width:.5});',
        'await image("Right", 9, {left:.5});',
        buildScriptSnippet("image", {name:"Next slide", duration:3}),
        '& text "Caption" 2'
    ];
    const r = await runScriptJS(lines.join("\n"));
    expect(r.errors).toEqual([]);
    expect(r.cameraBeats).toEqual([]);
    expect(r.events.map(e => e.start)).toEqual([0, 0, 9, 9]);
    expect(r.totalDuration).toBe(12);
    expect(eventLabel(r.events[2])).toContain("Next slide");
    expect(r.events[0]._lane).not.toBe(r.events[1]._lane);
    for (const e of r.events.slice(0,3)) {
        const {start, end} = e.spans.dur;
        expect(lines[e.line-1].slice(start,end)).toBe(String(e.dur));
    }
});

test.each(['"",2', '"A",0', '"A",2,{left:.8,width:.5}', '"A",2,{height:0}',
    '"A",2,{fit:"unknown"}', '"A",2,{opacity:1.1}', '"A",2,{fadeIn:-1}', '"A",2,{url:"file"}'])
("rejects invalid image arguments %s", async args => {
    const r = await runScriptJS("await image(" + args + ");");
    expect(r.errors).toHaveLength(1);
    expect(r.events).toEqual([]);
});

function draw(options, time = 2) {
    const img = {naturalWidth:400, naturalHeight:200};
    const ctx = {globalAlpha:1, save:jest.fn(), restore:jest.fn(), drawImage:jest.fn()};
    drawScriptImage(ctx, 1000, 500, time, {start:1, dur:4, _image:img, options});
    return ctx;
}

test("fit and crop use the output frame and respect panel boundaries", () => {
    expect(draw({}).drawImage.mock.calls[0].slice(1)).toEqual([0,0,400,200,0,0,1000,500]);
    expect(draw({left:.5}).drawImage.mock.calls[0].slice(1)).toEqual([0,0,400,200,500,125,500,250]);
    expect(draw({width:.5,fit:"cover"}).drawImage.mock.calls[0].slice(1)).toEqual([100,0,200,200,0,0,500,500]);
    expect(draw({top:.5,fit:"stretch"}).drawImage.mock.calls[0].slice(1)).toEqual([0,0,400,200,0,250,1000,250]);
});

test("cuts are end-exclusive, opacity and fades use cue-local seconds", () => {
    expect(draw({}, .9).drawImage).not.toHaveBeenCalled();
    expect(draw({}, 1).drawImage).toHaveBeenCalledTimes(1);
    expect(draw({}, 5).drawImage).not.toHaveBeenCalled();
    expect(draw({opacity:[0,1]}, 3).globalAlpha).toBeCloseTo(.5);
    const ctx = draw({fadeIn:2,opacity:.5});
    expect(ctx.globalAlpha).toBe(.25);
    expect(ctx.restore).toHaveBeenCalledTimes(1);
    expect(draw({fadeOut:2},4).globalAlpha).toBe(.5);
});

test("imports cannot replace an existing image or load a remote or vector source", async () => {
    const bank = new ScriptImages([{name:"A",dataURL:"https://example.org/a.png"},
        {name:"B",dataURL:"data:image/svg+xml;base64,AAAA"}]);
    expect(bank.serialize()).toEqual([]);
    const previous = Image.prototype.decode;
    Image.prototype.decode = jest.fn().mockResolvedValue(undefined);
    try {
        const file = new File(["abc"],"My slide.png",{type:"image/png"});
        expect(await bank.importFile(file)).toBe("My slide");
        expect(await bank.importFile(file)).toBe("My slide 2");
        expect(bank.serialize()[0]).toEqual({name:"My slide",dataURL:"data:image/png;base64,YWJj"});
    } finally {
        if (previous) Image.prototype.decode = previous;
        else delete Image.prototype.decode;
    }
});
