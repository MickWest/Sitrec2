import {execFileSync} from "child_process";
import path from "path";

// Load SHF's native ES modules outside Jest's CommonJS transform. The person
// entering these reports is in a different time zone from the observer.
test("SHF handles sighting reports, daylight saving changes and flight forecasts", () => {
    const script = path.resolve(__dirname, "shfSightingForm.mjs");
    const output = execFileSync(process.execPath, [script], {
        env: {...process.env, TZ: "Asia/Tokyo"}, encoding: "utf8", timeout: 25000,
    });
    expect(output).toContain("ALL PASS");
}, 30000);
