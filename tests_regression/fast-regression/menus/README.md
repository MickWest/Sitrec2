# Fast in-app menu tests

Build the local development preview first. Run these commands from the repository root.

```sh
node tests_regression/fast-regression/run-menus.mjs
node tests_regression/fast-regression/run-menus.mjs --only=core
node tests_regression/fast-regression/run-menus.mjs --only=scene,video,spanish
node tests_regression/fast-regression/run-menus.mjs --only=controls
node --test tests_regression/fast-regression/menus/harness.test.mjs tests_regression/fast-regression/menus/bridge.test.mjs
```

The runner uses the local build folder from config/config-install.js by default.
Use `--base=https://local.metabunk.org/branch/` or set SITREC_REGRESS_BASE to
point at another preview. Only local previews and loopback URLs are accepted.
Use the version of the headless shell installed for the project's Playwright.
On macOS the runner requires the checkout's SafeHeadlessBrowser helper and a
successful host preflight. A refused launch is a blocked test. Stop there.

One browser launches for the run. Each fixture starts in a fresh context at
`?action=new`. The runner waits for startup, the node graph and a rendered frame,
checks the scripts against app-entry.json and passes functions into the page.
The browser runs the loops locally. The app receives input, change, blur, click
and pointer events. Tests wait on observable changes when a render, decoder,
listener or lazy menu needs time. No testing hook ships in the application.

| Fixture | What it checks |
| --- | --- |
| core | Camera projection and rendering, view visibility, clock and timeline, wind, lighting, shaders, settings, header mirrors, satellite filters, Help, export contents and chapter state |
| scene | Shift-right-click Ground commands, pins, track and object placement, editors, undo, track visibility and second Look camera linkage |
| video | File menu import of a generated PNG, raw and displayed pixels, filters, overlays, tracking and text editor settings, masking, clip offsets and popup mirroring |
| spanish | The translated video popup and brightness output. Only Sitrec's language changes in this context. The browser remains en-US. |
| controls | Menu and subfolder expansion, native widgets, header inventory, registration checks and reversible edits on approved controls |

## Interpreting a result

A failure exits nonzero. Check `tests_regression/fast-regression/output/menus.json`
after the run. It is replaced by each invocation, including filtered runs. It
contains build IDs, timings, cases, errors, observed controls and inventory
differences. A startup or script error can leave a fixture incomplete. The
in-app time includes driver installation and waits. Elapsed time includes
browser launch, loading and teardown.

`required.json` lists the behavior, menu opening and structure cases expected
in each fixture. The runner checks their IDs, kinds and assertions, and requires
each `edit` and `media` input from `inventory.json` in its assigned fixture.
The Help download for the optional Bridge is expected only on previews that
serve the archive. A failed availability check stops the run with an error.

- **Behavior** checks a specific result such as a changed projection matrix,
  a pixel value, a time conversion or a track position.
- **Roundtrip** sends a different input and verifies the bound value and the
  widget, then restores the input. A dropdown tries each enabled alternative
  in its reviewed list. Dependent changes can outlive the edit in this fixture.
- **Navigation, structure and prerequisites** check menu opening, inventory
  and the title switches that make nested settings available.
- **Coverage** counts distinct English paths from the expanded custom scene
  used by the driver. Multiple cases can touch one control. The behavior
  column counts participation in a passing behavior case. Native widgets,
  popup commands, translated paths and dynamically added items are separate.
  A registered row alone says nothing about the result of clicking it.
  See `summary.untouched` for the remaining paths and reasons.

This is a local development profile with the default menus and units. Different
permissions or build flags can change the inventory. New cases should run in a
separate fixture when they change assumptions made by later cases. Synthetic
events do not check every physical hit target, browser permission or GPU result.
Keep the visual regression suite for scene comparisons.

## Boundaries

Use a disposable browser with no existing profile or account session. The
browser helper blocks external traffic and service workers, closes WebSockets,
serves flat terrain and map fixtures, and handles settings in memory. The app
still loads local scripts, static resources, local startup configuration, the
built-in scene list and the preview's user status. The suite never needs a
saved user scene. It intercepts help destinations and generated downloads.
It tests the contents of exports before disk I/O. Live services, cloud writes,
native OS dialogs, expensive jobs, account operations and publishing need
separate tests. Do not point the runner at production.

## Adding coverage

1. Run the controls fixture. Compare `snapshots.expanded` with
   `menus/inventory.json`. Review any differences against the UI source.
   Inventory rows contain a label, widget type, property, optional policy and
   optional ordered choice labels. A leading animation star is ignored.
2. Omit the policy for inspection only. Use `edit` when the default fixture
   must be able to change and restore a value. Use `conditional` when another
   setting controls its availability. Use `media` for the loaded masking group.
   The `behavior` label documents entries handled by dedicated cases.
   Never add a general button sweep. Keep unknown controls out of automation.
3. For a meaningful effect, add a named `h.test` in the relevant fixture.
   Find one control with `h.get` or `h.find`, use `h.click` or `h.set`, then
   use `h.assert` on an independent outcome. Use `h.until` for asynchronous
   effects. Restore state in a finally block. Fixture functions run in the
   page and cannot reference module-local helpers from Node. Add the case ID
   to `required.json` when it must run on every build.
4. Run the changed fixture, the harness checks and the full menu command.
   Inspect the affected case and any new untouched rows before accepting it.
