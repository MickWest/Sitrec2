---
name: sitrec-analysis
description: Use Sitrec for camera calibration, landmark and skyline fitting, video timing, optical flow, star fields, flight tracks, line of sight, wind and satellite comparisons.
---

Search `sitrec_find_capabilities` with a short task phrase before creating a new calculation. Without a tab this searches offline. Consult `sitrec://capabilities` for schemas. Menu-only results require the site UI or manual.

For a live scene, call `sitrec_list_tabs` and retain the selected numeric ID. Verify the ID before every scene call and pass it as `tab`. Ask before switching if it disappears or the choice is ambiguous. Use `sitrec_api_call` with `fn` set to `listTracks` for track IDs. Prefer the dedicated operation when available. Read current results before starting work that changes the scene.

Report UTC, frame range, step, coordinate and altitude reference, coverage, residuals, missing data and assumptions. A closest candidate alone cannot establish identity. Use the same measurements in the Sitrec UI to verify surprising results.

For a local source checkout run `node scripts/sitrec-analysis.mjs list` and `describe` before using `run`. For screen control open Help → Analysis tools. Search by task, use exact fields, choose Run and read the summary and table.
