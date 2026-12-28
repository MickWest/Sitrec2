import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {isSitrecUrl, worktreePreview, matchesPair, visibleTo} from "../extension/worktree-routing.js";

const host = "https://local.metabunk.org/";
const pair = (branch, port) => ({cwd:"/Users/example/sitrec-agents/" + branch, pairedOrigin:"http://localhost:" + port});
const a = pair("feature/map", 50001), b = pair("feature/map2", 50002);
test("the public site exposes only the HTTPS app root to the host bridge", () => {
    const root = "https://www.sitrec.org/";
    const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url)));
    const patterns = list => list.filter(pattern => pattern.includes("sitrec.org"));
    assert.deepEqual(patterns(manifest.host_permissions), [root+"*"]);
    assert.deepEqual(patterns(manifest.content_scripts[0].matches), [root,root+"?*"]);
    assert.deepEqual(patterns(manifest.web_accessible_resources[0].matches), [root+"*"]);
    for (const url of [root, root+"?template=Default", root+"?action=new&channel=shipped#view"]) {
        assert.ok(isSitrecUrl(url));
        assert.ok(visibleTo({pairedOrigin:null},url));
        assert.ok(!visibleTo(a,url));
    }
    const script = readFileSync(new URL("../extension/content-script.js", import.meta.url), "utf8");
    for (const url of [root+"auth/login", root+"auth/callback?code=example", root+"sitrecServer/",
        root+"sitrec-upload/sample", root+"tools/shf/", "http://www.sitrec.org/", "https://www.sitrec.org:8449/"]) {
        assert.equal(isSitrecUrl(url), false, url);
        // An already scheduled injection must do nothing after a navigation.
        const sandbox = {location:new URL(url)};
        runInNewContext(script, sandbox);
        assert.equal(sandbox.__sitrecBridgeContentBooted, undefined);
    }
    for (const url of ["https://sitrec.org/", "https://shf.sitrec.org/", "https://www.sitrec.org.example.org/",
        "https://www.metabunk.org/forum/", "invalid"]) assert.equal(isSitrecUrl(url), false, url);
    for (const url of ["https://www.metabunk.org/sitrec/", host+"sitrec/", "http://localhost:8081/",
        "http://127.0.0.1:8000/"]) assert.ok(isSitrecUrl(url));
});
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
