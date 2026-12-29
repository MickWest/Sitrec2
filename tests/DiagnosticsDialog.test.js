/** @jest-environment jsdom */
jest.mock("../src/diagnostics/SystemDiagnostics", () => ({
    runSystemDiagnostics: async () => ({text: "test report", findings: []}),
}));
import {showSystemDiagnostics} from "../src/diagnostics/DiagnosticsDialog";
import {t} from "../src/i18n";

test("failed clipboard fallback leaves the report selected for manual copy", async () => {
    document.execCommand = () => false;
    showSystemDiagnostics();
    await Promise.resolve();
    const [copy, , close] = document.querySelectorAll("button");
    await copy.onclick();
    const report = document.querySelector("textarea");
    expect(report.selectionEnd - report.selectionStart).toBe(report.value.length);
    expect(document.body.textContent).toContain(t("diagnostics.manualCopy"));
    expect(copy.textContent).toBe(t("diagnostics.copy"));
    close.click();
    delete document.execCommand;
});
