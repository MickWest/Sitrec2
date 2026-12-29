# Fast Chrome visual-regression harness

A fast, reliable visual-regression pass over every sitch tagged with the
**`Regression`** label in the sitch browser. Built to be *much* faster than the
Playwright test-runner suite (`tests_regression/regression.test.js`) and easy for
both humans and AI agents to drive.

## Fast in-app menu tests

Run `node tests_regression/fast-regression/run-menus.mjs` against a current local
development build. This separate suite drives real menu widgets and checks their
effects in disposable custom scenes. [Instructions, coverage and adding a case](menus/README.md).

## Why it's fast

| | Playwright suite | this harness |
|---|---|---|
| Browser | bundled Chromium, **SwiftShader CPU** rasterizer | **real installed Chrome**, Metal GPU |
| Cache | fresh context per worker → **cold every test** | one **persistent profile** → **warm tile/asset cache** |
| Flake control | `retries=3` to absorb SwiftShader shader-link races | real GPU is deterministic; no retries needed |
| Sitch list | hardcoded `testData[]` | **dynamic** — every `Regression`-labeled sitch |

Measured: **~18s warm** for the current 6 sitches at the default 3 lanes (~38s
serial), all passing with 0–2px diff.

## Usage

On a Mac with the checkout's headless launch guard installed, the pixel suite uses
Playwright's matched headless shell with a temporary profile. It checks the actual
WebGL renderer for Metal before the first comparison and each fresh retry.
`node tests_regression/fast-regression/run.mjs --preflight` checks the current
process's launch permission without opening a browser. A blocked preflight exits
with code 2. The renderer used for a completed guarded run is recorded in `report.json`.

```bash
npm run test-fast            # compare every Regression sitch vs its baseline
npm run test-fast-update     # (re)generate ALL baselines (do this in-suite, see note)
npm run test-fast-list       # just list the Regression sitches + latest versions

npm run test-scenarios       # compare fast value/behavior scenarios
npm run test-scenarios-update # (re)generate value JSON baselines
npm run test-scenarios-list  # list value/behavior scenarios

# direct, with flags:
node tests_regression/fast-regression/run.mjs --filter=wind     # only matching sitches
node tests_regression/fast-regression/run.mjs --concurrency=2   # N pages in parallel (bonus)
node tests_regression/fast-regression/run.mjs --headed          # show the Chrome window (default is headless)
node tests_regression/fast-regression/run.mjs --update --filter=Mick   # re-baseline one

node tests_regression/fast-regression/run-scenarios.mjs --scenario=local-compute-motion-analysis
```

> **Network/sandbox:** the harness talks to `local.metabunk.org` and S3, so run it
> with the sandbox disabled if your shell sandboxes network.

> **App code changes:** the harness loads the deployed build of the **current
> worktree** (the URL is auto-derived from the git branch — `main` →
> `local.metabunk.org/sitrec/`, any other branch → `local.metabunk.org/<branch>/`,
> matching `config/config-install.js`), so run `npm run build` after editing `src/`
> before re-testing.

### Compare a preview against main

Run the suite from the main checkout in a normal Mac Terminal so it uses the
same renderer and local baseline directory as a main build. Set `--base` to the
running preview's URL, including its port and installation path. For example,

```bash
node tests_regression/fast-regression/run.mjs --base=http://localhost:3000/sitrec/ --compare-only --list
node tests_regression/fast-regression/run.mjs --base=http://localhost:3000/sitrec/ --compare-only
```

The first command checks baseline coverage without launching a browser. Both
commands leave the baselines untouched. Set `SITREC_REGRESS_OUTPUT_DIR` to a
separate directory to keep reports and diff images for different previews.

### Flags

| flag | default | meaning |
|---|---|---|
| `--update` | off | write/refresh baselines instead of comparing |
| `--compare-only` | off | require an existing baseline for every selected sitch, resolve saved references on the target build, and reject `--update` |
| `--filter=SUBSTR` | — | only sitches whose name contains SUBSTR (case-insensitive) |
| `--sitches=A,B,C` | — | test these exact saved-sitch names, bypassing the label (vet candidates / one-off checks) |
| `--concurrency=N` | 3 | run N sitches in parallel (one Chrome page each). ~2× faster; pixel-identical to serial on a real GPU. Use 1 for CI/SwiftShader or strict ordering |
| `--headed` | off | show the Chrome window. **Default is headless** — new-headless Chrome uses the *same* ANGLE Metal GPU backend as headed (verified `ANGLE Metal Renderer` in both) at the same speed, but draws no window, so repeated runs don't steal keyboard focus while you work. Use `--headed` to watch a run. (Headed and headless ANGLE rasterize ~0.1-0.5% differently, so baselines are mode-specific — regenerate if you switch modes.) `--headless` is still accepted as a no-op. |
| `--label=NAME` | `Regression` | enumerate a different label |
| `--frame=N` | 10 | frame to lock + screenshot |
| `--maxDiffRatio=R` | 0.001 | fraction of pixels allowed to differ before FAIL |
| `--cropTop=PX` | 30 | pixels cropped off the top (menu bar has a live clock) |
| `--base=URL` | current worktree's build (`local.metabunk.org/<buildFolder>/`) | app base URL override |

## How a sitch is tested

1. Enumerate `Regression`-labeled sitch names from `sitrecServer/metadata.php`
   (`sitchLabels`), then resolve each to its latest version URL via
   `getsitches.php?get=versions`. (Pure Node — no browser, no CORS.)
2. Navigate real Chrome to `BASE?custom=<url>&regression=1&frame=10&ignoreunload=1`.
3. Wait for the scene to **settle** (load/parse/tile/elevation bookkeeping goes
   quiet *and* the visible-tile set is stable — ported from `regression.test.js`).
4. Force one render (regression mode renders on-demand; `frame=10` locks
   `par.frame` via `Globals.fixedFrame`), flush every WebGL context.
5. Screenshot a fixed `1920×1050` clip — the top 30px **menu bar (which has a live
   clock!) is cropped off**.
6. Pixel-compare to the baseline with `pixelmatch`.

For sitches saved with **Local** elevation, serve the same
`sitrec-terrain/elevation/` tiles on each preview. If missing data causes
Sitrec to switch to Flat, the runner reports an error before comparing or
writing a baseline. The report includes the visible texture tile count and
tile hash to help compare runs.

## Output (agent-friendly)

`output/report.json` — machine-readable, one entry per sitch:

```jsonc
{
  "name": "wind test", "slug": "wind-test", "status": "pass|fail|error|baseline|updated",
  "diffPixels": 0, "diffRatio": 0, "renderedFrame": 10,
  "cause": "matches baseline within tolerance",     // one-line why
  "baselinePath": "...png", "actualPath": null, "diffPath": null   // set on failure
}
```

Exit codes: **0** all good · **1** visual diffs only · **2** at least one hard
error (load/assert/blank). On a diff, `output/<slug>_Bad.png` and `_Diff.png` are
written and their paths land in the report.

## Adding coverage

Tag a sitch `Regression` in the sitch browser (right-click → label). It's picked
up automatically on the next run — no code change. Then generate its baseline:

```bash
npm run test-fast-update     # regenerates ALL baselines in-suite
```

> **Note — always baseline in-suite.** Generate baselines with a full
> `--update` run (not `--filter`), so each sitch is loaded in the same browser
> context/order as a real compare run. Commit the new `baseline/*.png` after
> eyeballing them.

For value or behavior coverage, add a scenario module under
`scenarios/<area>/<id>.scenario.mjs` and a committed JSON baseline under
`value-baseline/`. Scenarios run in the same fast, headless, persistent Chrome
context as the pixel runner, and are discovered by `npm run test-scenarios`.
Use a scenario when the assertion is not "does this screenshot match?", such as
API behavior, export completion, serialization shape, or Local Compute parity.

## Reading small differences

Every same-size comparison in `output/report.json` includes a baseline SHA-256,
fixture version and regional counts, including passing results. For retries,
`attempts` retains the initial comparison and the subsequent measurements.
`regions.top` covers the first 100 cropped rows, `bottom` the last 50 and
`middle` the remainder. The bottom takes precedence if the bands overlap.
`regions.cells` counts changed pixels per 100 × 50 rectangle keyed by its
top-left `x,y` in the cropped image. Missing cells have zero differences.
Counts come from the full-frame diff using the same anti-alias rules as the gate.

An older baseline can accumulate differences from several versions. Check the
fixture version, baseline hash, frame, viewport, renderer and thresholds before
comparing reports. Use matched captures of the previous build and the candidate
to date changes. A threshold crossing alone cannot identify the release that
introduced a particular difference.

## Layout

```
run.mjs              pixel runner
run-scenarios.mjs    value/behavior scenario runner
baseline/*.png       local pixel baselines (one per sitch, slug-named)
value-baseline/*.json committed value baselines
output/              report.json + failure artifacts   (gitignored)
```

The persistent Chrome profile (the warm cache) is NOT in the repo: it lives in the
OS cache directory, keyed by checkout, at
`~/Library/Caches/sitrec-fast-regression/<checkout>/chrome-profile` (macOS) or
`$XDG_CACHE_HOME/...` elsewhere. It grows to a couple of GB and is never pruned,
so keeping it out of the repo keeps Dropbox and Finder honest. Deleting it is
always safe - the next run recreates it and re-warms the cache.
