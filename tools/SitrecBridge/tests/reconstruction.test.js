import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function harness() {
    const calls = [];
    const ctx = {fillRect(){}, fillText(){}, drawImage(...args){calls.push(args);}};
    const video = {frames: 30, waitForFrame: async () => true, getCachedImage: f => ({width: 640, height: 480, f})};
    const api = Object.fromEntries(Array.from({length: 140}, (_, i) => ["method" + i, "Doc"]));
    const menuIds = Object.keys(api);
    const menus = Object.fromEntries(menuIds.map(id=>[id,{controls:[{name:id}],folders:[]}]));
    const window = {location:{pathname:"/sitrec/"}, NodeMan:{get:()=>({videoData:video})},
        sitrecAPI:{getDocumentation:()=>api, getFullDocumentation:()=>({api, menus, menuIds})}};
    const document = {createElement: () => ({getContext:()=>ctx,
        toDataURL(){return "data:image/jpeg;base64," + this.width + "x" + this.height;}})};
    const source = fs.readFileSync(new URL("../extension/page-bridge.js", import.meta.url),"utf8")
        .split("// ── Message Listener")[0];
    const methods = vm.runInNewContext(source + "\nhandlers", {window,document});
    return {methods, video, calls};
}

test("documentation passes the 50-key and 100-item limits without changing eval", () => {
    const {methods} = harness();
    const docs = methods.sitrec_api_list();
    assert.equal(docs.api.method139, "Doc");
    assert.equal(docs.menuIds.length, 140);
    assert.equal(docs.menus.method139.controls[0].name, "method139");
    assert.equal(methods.sitrec_api_list({includeMenus:false}).menus, undefined);
    assert.equal(Object.keys(methods.sitrec_eval({expression:"window.sitrecAPI.getDocumentation()"}).result).length, 50);
});

test("batch crops before scaling and places exact frames in requested order", async () => {
    const {methods,calls} = harness();
    const frames = [9, 1, 4];
    const sheet = await methods.sitrec_get_video_frames({frames, columns:2,
        crop:{x:5,y:4,width:200,height:100},maxWidth:100});
    assert.equal(sheet.images[0].imageData,"200x100");
    assert.deepEqual(calls.map(([img])=>img.f), frames);
    assert.deepEqual(calls[2].slice(1), [5,4,200,100,0,50,100,50]);
    const separate = await methods.sitrec_get_video_frames({frames});
    assert.equal(separate.images.length,3);
    assert.equal(separate.images[0].imageData,"480x360");
});

test("invalid requests and missing decodes cannot silently substitute frames", async () => {
    const {methods,video} = harness();
    for (const args of [{frames:[]},{frames:[30]},{frames:[1.2]},{frames:[1],crop:{x:630,y:0,width:30,height:30}}]) {
        await assert.rejects(methods.sitrec_get_video_frames(args));
    }
    video.getCachedImage = () => null;
    await assert.rejects(methods.sitrec_get_video_frames({frames:[4]}),/unavailable/);
});
