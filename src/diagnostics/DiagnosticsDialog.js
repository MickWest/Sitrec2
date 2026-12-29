// The window of Help > Diagnose System Issues. The report is plain text in a read-only box,
// so it can be selected and copied, or read and written down where nothing can leave the
// system. There is no download button: a restricted system often cannot save files.

import {t} from "../i18n";
import {runSystemDiagnostics} from "./SystemDiagnostics";

let open = null;

export function showSystemDiagnostics() {
    if (open) return;
    const overlay = document.createElement("div");
    overlay.style.cssText = `position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 10000;
        display: flex; align-items: center; justify-content: center;`;
    const modal = document.createElement("div");
    modal.style.cssText = `background: white; border-radius: 8px; padding: 16px 20px; width: 80vw; max-width: 1000px;
        height: calc(100vh - 40px); box-shadow: 0 4px 20px rgba(0,0,0,0.3); font-family: Arial, sans-serif;
        display: flex; flex-direction: column; box-sizing: border-box;`;

    const title = document.createElement("h3");
    title.textContent = t("diagnostics.title");
    title.style.cssText = "margin: 0 0 8px 0; color: #1976d2; font-size: 18px; flex: 0 0 auto;";

    const status = document.createElement("div");
    status.style.cssText = "font-size: 13px; color: #555; margin-bottom: 8px; min-height: 16px; flex: 0 0 auto;";

    const box = document.createElement("textarea");
    box.readOnly = true;
    box.spellcheck = false;
    box.style.cssText = `width: 100%; flex: 1 1 auto; min-height: 0; border: 1px solid #ccc; border-radius: 4px;
        padding: 10px; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.4;
        resize: none; box-sizing: border-box; white-space: pre; overflow: auto; color: #111; background: #fafafa;`;

    const buttons = document.createElement("div");
    buttons.style.cssText = "display: flex; gap: 10px; justify-content: flex-end; margin-top: 10px; flex: 0 0 auto;";
    const button = (label, color) => {
        const b = document.createElement("button");
        b.textContent = label;
        b.style.cssText = `background: ${color}; color: white; border: none; padding: 8px 16px; border-radius: 4px;
            cursor: pointer; font-size: 14px;`;
        buttons.appendChild(b);
        return b;
    };
    const copy = button(t("diagnostics.copy"), "#1976d2");
    const again = button(t("diagnostics.runAgain"), "#388e3c");
    const close = button(t("diagnostics.close"), "#757575");

    copy.onclick = async () => {
        try {
            await navigator.clipboard.writeText(box.value);
        } catch {
            box.focus();
            box.select();
            let copied = false;
            try { copied = document.execCommand?.("copy"); } catch { /* Manual copy below. */ }
            if (!copied) {
                status.textContent = t("diagnostics.manualCopy");
                return;
            }
        }
        copy.textContent = t("diagnostics.copied");
        setTimeout(() => { copy.textContent = t("diagnostics.copy"); }, 1500);
    };
    const dispose = () => {
        overlay.remove();
        document.removeEventListener("keydown", onKey, true);
        open = null;
    };
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); dispose(); } };
    close.onclick = dispose;
    document.addEventListener("keydown", onKey, true);

    const run = async () => {
        again.disabled = copy.disabled = true;
        again.style.opacity = copy.style.opacity = "0.5";
        box.value = "";
        status.textContent = t("diagnostics.running");
        try {
            const {text, findings} = await runSystemDiagnostics({progress: message => { status.textContent = message; }});
            box.value = text;
            const problems = findings.filter(f => f.level === "error").length, warnings = findings.filter(f => f.level === "warn").length;
            status.textContent = t("diagnostics.done", {problems, warnings});
        } catch (e) {
            // The check itself failed: say so, with what is known, rather than nothing.
            box.value = `SITREC SYSTEM CHECK\nThe check stopped with an error: ${e?.message || e}\n${e?.stack || ""}\n`;
            status.textContent = t("diagnostics.failed");
        }
        again.disabled = copy.disabled = false;
        again.style.opacity = copy.style.opacity = "1";
    };
    again.onclick = run;

    modal.append(title, status, box, buttons);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    open = overlay;
    run();
}
