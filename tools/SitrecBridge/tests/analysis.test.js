import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import catalog from "../capabilities.cjs";

test("finds existing analysis by a question and keeps site routes restricted", () => {
    for (const [query, expected] of [
        ["Which satellite matches this path?", "compareSatellite"],
        ["camera shake","sampleMotion"], ["match horizon","matchSkylineStatus"],
        ["closest approach","sampleTrack"], ["plate solve","starFitStatus"],
        ["landmark fit","fitPointsStatus"], ["video pixel azimuth","projectVideoPixel"],
        ["sitrec_match_skyline_status","matchSkylineStatus"], ["plate solve stars","starFitStatus"],
    ]) assert.equal(catalog.searchTasks(query)[0]?.operation,expected,query);
    assert.equal(catalog.searchTasks("plate solve",true)[0].operation,undefined);
});

test("stdio advertises typed analysis and supports discovery without an extension", async () => {
    const client = new Client({name:"test",version:"1"});
    const transport = new StdioClientTransport({command:process.execPath,
        args:[fileURLToPath(new URL("../mcp-server.js",import.meta.url))],
        env:{SITREC_BRIDGE_PORT:"0"},stderr:"ignore"});
    try {
        await client.connect(transport);
        const {tools} = await client.listTools();
        const sample = tools.find(t => t.name === "sitrec_sample_track");
        assert.deepEqual(sample.inputSchema.required,["tab","id","startFrame","endFrame"]);
        const found = await client.callTool({name:"sitrec_find_capabilities",arguments:{query:"closest approach"}});
        assert.equal(found.structuredContent.matches[0].operation,"sampleTrack");
        const missing = await client.callTool({name:sample.name,arguments:{startFrame:0,endFrame:5,id:"A"}});
        assert.equal(missing.isError,true);
        const data = await client.readResource({uri:"sitrec://capabilities"});
        assert.equal(JSON.parse(data.contents[0].text).version,1);
    } finally { await client.close(); }
});
