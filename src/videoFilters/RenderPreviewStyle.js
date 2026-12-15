// Keep the output and transport available while the settings column scrolls.
export const renderPreviewStyle = `
[data-render-dialog] {
    position: fixed; inset: 0; z-index: 10000; color-scheme: dark;
    --panel: #1c222a; --edge: #39434f; --accent: #66bfed;
    background: #10141a; color: #edf2f6; font: 13px/1.4 system-ui, sans-serif;
    accent-color: var(--accent); text-align: left;
}
[data-render-dialog] *, [data-render-dialog] *::before, [data-render-dialog] *::after { box-sizing: border-box; }
[data-render-dialog] [hidden] { display: none !important; }
[data-render-dialog] .rp-dialog {
    display: grid; grid-template-columns: clamp(342px, 25vw, 390px) minmax(0, 1fr);
    height: 100%; grid-template-rows: minmax(0, 1fr);
}
[data-render-dialog] .rp-sidebar, [data-render-dialog] .rp-viewer {
    display: flex; flex-direction: column; min-width: 0; min-height: 0;
}
[data-render-dialog] .rp-sidebar { background: var(--panel); border-right: 1px solid var(--edge); }
[data-render-dialog] .rp-header { padding: 14px 14px 10px; }
[data-render-dialog] .rp-heading { margin: 0 0 12px; font: 600 18px/1.2 system-ui, sans-serif; }
[data-render-dialog] .rp-scroll { flex: 1; overflow: auto; overscroll-behavior: contain; padding: 0 14px 8px; }
[data-render-dialog] button, [data-render-dialog] select, [data-render-dialog] input {
    font: inherit; color: inherit; margin: 0; min-width: 0; border-radius: 5px;
}
[data-render-dialog] button, [data-render-dialog] select {
    padding: 6px 8px; background: #2c3540; border: 1px solid var(--edge); cursor: pointer;
}
[data-render-dialog] button:hover:not(:disabled), [data-render-dialog] select:hover { background: #384552; }
[data-render-dialog] button:disabled, [data-render-dialog] input:disabled { opacity: .46; cursor: default; }
[data-render-dialog] .rp-choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
[data-render-dialog] .rp-choice { font-weight: 500; }
[data-render-dialog] .rp-header .rp-choices { border-radius: 7px; padding: 3px; background: #11161c; gap: 3px; }
[data-render-dialog] .rp-header .rp-choice { background: none; border-color: transparent; color: #c1ccd6; }
[data-render-dialog] .rp-choice[aria-pressed=true] {
    background: #193b53; border-color: #448ebc; color: #cdeeff;
}
[data-render-dialog] .rp-source { margin: 2px 0 12px; }
[data-render-dialog] .rp-source .rp-choices { margin-bottom: 8px; }
[data-render-dialog] .rp-hint { font-size: 12px; color: #b7c2cd; margin-top: 6px; }
[data-render-dialog] details { background: #252d37; padding: 0 10px; margin: 0 0 8px; border-radius: 6px; }
[data-render-dialog] details details { background: #1d242d; }
[data-render-dialog] summary { padding: 9px 0; font-weight: 600; user-select: none; cursor: pointer; }
[data-render-dialog] summary::marker { color: #a2b0bc; }
[data-render-dialog] .rp-fields { padding-bottom: 8px; }
[data-render-dialog] .rp-row, [data-render-dialog] .rp-check {
    display: flex; align-items: center; gap: 7px; margin-bottom: 5px; min-height: 24px;
}
[data-render-dialog] .rp-check { cursor: pointer; }
[data-render-dialog] .rp-audio { margin: 8px 0; padding: 8px; background: #1d242d; border-radius: 6px; }
[data-render-dialog] .rp-audio .rp-check .rp-name { overflow-wrap: anywhere; white-space: normal; }
[data-render-dialog] .rp-name { color: #d8e0e7; flex: 1; min-width: 0; overflow-wrap: anywhere; }
[data-render-dialog] .rp-row select { flex: 1.3; width: 0; padding: 4px; background: #131a22; }
[data-render-dialog] input[type=checkbox] { width: 15px; height: 15px; flex: none; }
[data-render-dialog] input[type=range] { width: 33%; padding: 0; cursor: pointer; }
[data-render-dialog] .rp-number {
    width: 54px; padding: 3px 4px; border: 1px solid var(--edge); background: #131a22;
    font-size: 12px; color: #98d5f8; text-align: right; font-variant-numeric: tabular-nums; appearance: textfield;
}
[data-render-dialog] .rp-number::-webkit-inner-spin-button { appearance: none; }
[data-render-dialog] .rp-small { font-size: 12px; padding: 4px 10px; }
[data-render-dialog] .rp-actions { display: flex; gap: 10px; padding: 12px 14px; border-top: 1px solid var(--edge); }
[data-render-dialog] .rp-actions button { padding: 10px 16px; font-weight: 600; }
[data-render-dialog] .rp-actions .rp-render { flex: 1; background: #217146; border-color: #30955f; color: white; }
[data-render-dialog] .rp-actions .rp-render:hover:not(:disabled) { background: #278653; }
[data-render-dialog] .rp-viewer { padding: 0 16px; }
[data-render-dialog] .rp-info, [data-render-dialog] .rp-track, [data-render-dialog] .rp-transport-row {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; font-variant-numeric: tabular-nums;
}
[data-render-dialog] .rp-info { min-height: 44px; padding: 6px 0; color: #c7d1dc; font-size: 12px; }
[data-render-dialog] .rp-info .rp-check { margin: 0; white-space: nowrap; }
[data-render-dialog] .rp-stage { flex: 1; min-height: 0; background: #000; position: relative; }
[data-render-dialog] canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; object-fit: contain; }
[data-render-dialog] .rp-status { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    padding: 10px 16px; border-radius: 7px; background: #1c222aec; text-align: center; }
[data-render-dialog] .rp-transport { padding: 10px 0 12px; }
[data-render-dialog] .rp-track { color: #c7d1dc; font-size: 12px; }
[data-render-dialog] input.rp-scrub { flex: 1; min-width: 35px; height: 24px; cursor: ew-resize; }
[data-render-dialog] .rp-scrub::-webkit-slider-runnable-track {
    height: 5px; border-radius: 3px;
    background: linear-gradient(to right, var(--accent) var(--progress), #485565 var(--progress));
}
[data-render-dialog] .rp-scrub::-webkit-slider-thumb { margin-top: -5px; }
[data-render-dialog] .rp-transport-row { display: grid; grid-template-columns: 1fr auto 1fr; margin-top: 6px; }
[data-render-dialog] .rp-buttons { display: flex; gap: 5px; align-items: center; }
[data-render-dialog] .rp-step { display: grid; place-content: center; width: 32px; height: 32px; border: none; background: transparent; }
[data-render-dialog] .rp-step svg { width: 17px; height: 17px; fill: currentColor; }
[data-render-dialog] .rp-play { width: 38px; height: 38px; background: #334456; border-radius: 50%; }
[data-render-dialog] .rp-keys { color: #9baebf; font-size: 11px; white-space: pre-wrap; text-align: right; }
[data-render-dialog] .rp-frame { color: #e0ecf5; font-weight: 500; }
[data-render-dialog] .sitrec-modal-current:not(:focus-visible) { outline: none !important; }
[data-render-dialog] .sitrec-modal-current:focus-visible { outline: 2px solid var(--accent) !important; outline-offset: 1px !important; }
@media (max-width: 1030px) {
    [data-render-dialog] .rp-keys { display: none; }
    [data-render-dialog] .rp-transport-row { display: flex; }
}
@media (max-width: 760px) and (orientation: portrait), (max-width: 590px) {
    [data-render-dialog] .rp-dialog { grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(0, 46%) minmax(0, 1fr); }
    [data-render-dialog] .rp-viewer { grid-row: 1; padding: 0 10px; }
    [data-render-dialog] .rp-sidebar { border: none; }
    [data-render-dialog] .rp-heading { display: none; }
    [data-render-dialog] .rp-header, [data-render-dialog] .rp-actions { padding: 6px 12px; }
    [data-render-dialog] .rp-info { font-size: 11px; min-height: 30px; }
    [data-render-dialog] .rp-transport { padding: 4px 0; }
    [data-render-dialog] .rp-transport-row { margin-top: 0; }
}
`;
