import test from "node:test";
import assert from "node:assert/strict";
import {worktreePreview, matchesPair, visibleTo} from "../extension/worktree-routing.js";

const host = "https://local.metabunk.org/";
const pair = (branch, port) => ({cwd:"/Users/example/sitrec-agents/" + branch, pairedOrigin:"http://localhost:" + port});
const a = pair("feature/map", 50001), b = pair("feature/map2", 50002);
test("two Docker pairs route only their own HTTPS pages and direct origins", () => {
    for (const url of [host+"feature/map",host+"feature/map/?action=new",host+"feature/map/index.html#saved",
        "http://localhost:50001/sitrec/", "http://127.0.0.1:50001/sitrec/"]) {
        assert.ok(matchesPair(a,url));
        assert.ok(visibleTo(a,url));
        assert.ok(!visibleTo(b,url));
    }
    for (const url of [host+"feature/map2/",host+"sitrec/",host+"feature/map/extra/",
        "http://local.metabunk.org/feature/map/",host+"?url=/feature/map/", "http://localhost:50002/sitrec/"]) {
        assert.ok(!matchesPair(a,url));
        assert.ok(!visibleTo(a,url));
        assert.ok(visibleTo({pairedOrigin:null},url));
    }
    assert.ok(matchesPair(b,host+"feature/map2/"));
});
test("a reassigned port keeps the HTTPS route without claiming main or other hosts", () => {
    const next=pair("feature/map", 51111);
    assert.equal(worktreePreview(next),worktreePreview(a));
    assert.ok(!matchesPair(next,a.pairedOrigin+"/sitrec/"));
    for(const conn of [pair("sitrec",50001), pair("../main",50001),{...a,cwd:"/tmp/app"},{...a,pairedOrigin:null}])
        assert.equal(worktreePreview(conn),null);
});
