import {execFileSync} from "child_process";
import path from "path";

// Run the unbundled module graph in Node so import.meta.url, dynamic imports and
// the build stamp on the map request work as they do in the standalone app.
test("SHF resolves the observation location and time zone from the bundled data", () => {
    const script = path.resolve(__dirname, "../tools/shf/tools/test-location.mjs");
    const output = execFileSync(process.execPath, [script], {encoding: "utf8"});
    expect(output).toContain("ALL PASS");
});
