# SitrecBridge

SitrecBridge lets an AI assistant on your computer control Sitrec in Chrome. The
assistant can load a sitch, move to a frame, read values and take screenshots. You do
not need the Bridge to use Sitrec. It is an MCP (Model Context Protocol) server plus a
Chrome extension.

This page is the technical reference for people who debug the Bridge or work on it.
To install and use it, see
[Control Sitrec from an AI assistant (MCP Bridge)](https://www.metabunk.org/sitrec/docs/MCPBridge.html).

For browser-wide development controls, full-page and screen/window screenshots,
see the separate [SitrecBridge Dev build](README-dev.md).

## Architecture

```
Codex / Claude Code / Claude Desktop
    │  (MCP protocol, stdio)
    ▼
mcp-server  (Node.js)
    │  (WebSocket, ws://127.0.0.1, port 9780–9799)
    ▼
Chrome Extension  (background service worker)
    │  (chrome.tabs.sendMessage)
    ▼
content-script.js  (content script, isolated world)
    │  (window.postMessage)
    ▼
page-bridge.js  (page main world)
    │  (direct access)
    ▼
Sitrec globals  (NodeMan, Sit, par, Globals, etc.)
```

## Setup

The step-by-step setup for people who use Sitrec at `https://www.metabunk.org/sitrec`
(download, the Chrome extension, connecting Codex, Claude Code or Claude Desktop, checking
the connection, Local Compute and updating) is in
[Control Sitrec from an AI assistant (MCP Bridge)](https://www.metabunk.org/sitrec/docs/MCPBridge.html).
The downloaded Bridge folder has the same guide as `SETUP.md`. Its source is
[`docs/MCPBridge.md`](https://github.com/MickWest/Sitrec2/blob/main/docs/MCPBridge.md) in the Sitrec repository; edit it there, not here.

To work on the Bridge itself from a Sitrec checkout, see [Development Setup](#development-setup).

## Available Tools

| Tool | Description |
|------|-------------|
| `sitrec_status` | Check bridge connection status |
| `sitrec_diagnostics` | Diagnose connection/port problems: port-pool census, this bridge's event trail, and the extension's status |
| `sitrec_list_tabs` | List all open Sitrec tabs (ID, URL, origin, build directory) |
| `sitrec_get_sitch` | Get current situation info (name, frames, FPS, coordinates) |
| `sitrec_load_sitch` | Load a named sitch (e.g. `gimbal`, `chilean`) |
| `sitrec_list_sitches` | List all available sitches |
| `sitrec_list_nodes` | List all nodes in the graph (with optional filters) |
| `sitrec_get_node` | Get a node's type, connections, and value at a frame |
| `sitrec_get_frame` | Get current frame, total frames, FPS, paused state |
| `sitrec_set_frame` | Jump to a specific frame |
| `sitrec_play_pause` | Toggle or set play/pause |
| `sitrec_screenshot` | Capture the Sitrec viewport or page as JPEG by default, with PNG available via `quality: "png"` |
| `sitrec_get_video_frame` | Capture the raw decoded source-video frame before overlays/effects |
| `sitrec_debug_log` | Enable, clear, export, or inspect Sitrec page console/debug-log capture |
| `sitrec_eval` | Evaluate JavaScript in the Sitrec page context |
| `sitrec_api_call` | Call a named Sitrec API function |
| `sitrec_api_list` | List every Sitrec API function. Pass `includeMenus: false` to skip menu controls |
| `sitrec_search_docs` | Search the open build’s manual by keyword or phrase |
| `sitrec_read_doc` | Read one indexed Markdown page, with pagination |
| `sitrec_get_video_frames` | Extract exact, cropped JPEG frames in a batch or labeled contact sheet |
| `sitrec_reload_extension` | Reload the SitrecBridge Chrome extension after extension-file changes |
| `sitrec_reload_tab` | Reload a Sitrec tab, so that a new build is running |
| `sitrec_guide` | Return the full Sitrec MCP agent guide |

**Keep the same tab until the user asks to switch.** Record its numeric ID from `sitrec_list_tabs`. Before every tab-specific call, verify that ID in a fresh list and pass it as `tab`, even if only one tab is open. Keep it across turns, reloads and reconnects. If the ID disappears or the choice is unclear, ask before using or opening another tab.

For compatibility, the API still accepts URL substrings and an omitted `tab`. Either can select a different tab, including one with an identical URL. See the [agent guide](sitrec-mcp-guide.md#keep-the-same-tab-until-the-user-asks-to-switch).

## MCP Resources

| URI | Description |
|-----|-------------|
| `sitrec://sitch/current` | Current sitch as JSON |
| `sitrec://nodes` | Full node graph listing |
| `sitrec://guide` | Sitrec MCP agent guide as Markdown |

## Configuration

| Environment Variable | Default | Description |
|---------------------|---------|-------------|
| `SITREC_BRIDGE_PORT` | `9780` (sandbox) / scan 9799→9780 (host fallback) | WebSocket server port |
| `SITREC_BRIDGE_HOST` | `127.0.0.1` | Bind address (set to `0.0.0.0` inside Docker) |
| `SITREC_BRIDGE_PAIRED_ORIGIN` | (unset) | If set (e.g. `http://localhost:8081`), this server is paired to that browser origin and the extension routes only matching tabs here. Unset = host fallback (catches any unmatched tab). |
| `SITREC_BRIDGE_IDLE_TIMEOUT_MS` | `3600000` (one hour) | Idle exit: how long a bridge waits without an MCP message. Left unset, a bridge exits after this time only if its parent process has gone. A value you set applies even while the parent is alive. Under a batch Codex thread the default is ten minutes, and it also applies while the parent is alive (see [Internals](#internals)). Never fires while a request or Local Compute job is in flight. Set to `0` to disable. |
| `SITREC_LOCAL_COMPUTE_PYTHON` | `python3` (the Windows installer tries `py -3` and `python` first) | Python executable used for Local Compute installs and jobs |
| `SITREC_LOCAL_COMPUTE_GRAY_CACHE_MB` | `1024` | Local Compute Motion Analysis grayscale-frame cache memory budget |
| `SITREC_LOCAL_COMPUTE_GRAY_CACHE_LIMIT` | (unset) | Optional hard frame-count cap for the grayscale cache; overrides the memory-budget cap |
| `SITREC_BRIDGE_UNUSED_RELEASE_MS` | `180000` (3 min) | How long a bridge that has never relayed a call keeps its port before returning it to the pool |
| `SITREC_BRIDGE_IDLE_RELEASE_MS` | `1800000` (30 min) | How long a bridge that *has* been used keeps its port after going quiet |
| `SITREC_BRIDGE_LOG_DIR` | `~/.sitrec-bridge/logs` | Where the JSONL diagnostic trail is written |

While a Sitrec tab is open, the Chrome extension scans ports 9780–9799 for MCP servers and opens a connection to each. Multi-sandbox isolation: a sandbox setup pairs host build port `8080+N` with host MCP port `9780+N` and sets `SITREC_BRIDGE_PAIRED_ORIGIN=http://localhost:<build port>`. The extension routes commands by matching the originating server's `pairedOrigin` to the tab's URL origin. An explicit `tab` parameter skips this match and can reach any Sitrec tab.

The server checks the `Origin` header of every WebSocket upgrade, because any web page can open a socket to `127.0.0.1`. Only a `chrome-extension://` origin, or a connection with no `Origin` (a local process, not a browser page), can become the extension. A Sitrec page at `local.metabunk.org`, `localhost` or `127.0.0.1` can connect only as a Local Compute client. The server refuses every other origin with HTTP 403. The extension is loaded unpacked and has no fixed ID, so the server accepts any `chrome-extension://` ID.

[Internals](#internals) explains how a bridge leases a port and when it exits.

## Troubleshooting

**Start here: `sitrec_diagnostics`.** It answers without needing the extension, and returns

- **`portPool`** — every bridge on 9780–9799: its pid, *which parent process spawned it*
  (`parentCommand`), whether it has ever relayed a call, how long it has been idle. This is the view
  that identifies a port leak and names the culprit.
- **`serverEvents`** — this process's trail: port binds and releases, extension connect/disconnect,
  relay timings, timeouts.
- **`crossSessionLog`** — the same trail merged across *all* bridge processes, from
  `~/.sitrec-bridge/logs/bridge-YYYY-MM-DD.jsonl`. This is what shows a port changing hands.
- **`extensionLog`** — the extension's status: installed version, when the service worker started
  (`workerStartedAt`, `workerAliveMs`), connections, known tabs and recent commands.

**Bridge keeps disconnecting / "extension is not connected":**
- Call `sitrec_diagnostics`, wait for the next drop, call it again, and compare
  `extensionLog.workerStartedAt`. A new value means that Chrome restarted the worker. If
  `extensionLog` shows `unavailable`, this bridge has no connection to the extension at that moment.
  Call `sitrec_list_tabs`, which takes a port if needed and waits for the extension, then call
  `sitrec_diagnostics` again. Chrome suspends an MV3 service worker
  after 30 s of inactivity, and a WebSocket *protocol ping* does not count as activity — Chrome
  answers it in the network stack without waking the extension's JavaScript. The bridge therefore
  sends an application-level `server-ping` every 10 s, and the content script sends a port heartbeat
  every 20 s; either one resets the timer. If you see the worker dying anyway, confirm a Sitrec tab
  is actually open (the heartbeat comes from the page).
- After changing any file under `extension/`, reload the extension (`sitrec_reload_extension`, or
  the Reload button on `chrome://extensions`) — the old worker keeps running otherwise.

**Popup shows "No MCP servers":**
- Open a Sitrec tab. The extension scans for servers only while it knows of a Sitrec tab
- Make sure at least one configured MCP client is running (Codex, Claude Code,
  or Claude Desktop)
- Check the client first with `/mcp`, `codex mcp list`, or `claude mcp list`
- Click "Reconnect" in the popup to force a fresh port scan, even with no Sitrec tab open
- Check the service worker console (`chrome://extensions` → SitrecBridge → "service worker") for `probe error` lines

**The MCP client reports that SitrecBridge failed to start:**
- Use an absolute path and check that the unzipped Bridge folder has not moved
- Run `node --version` and confirm it reports version 18 or later
- On macOS/Linux, run `chmod +x /absolute/path/to/SitrecBridge/run.sh` if the
  launcher is not executable
- From the downloaded folder, `node mcp-server.mjs` should print
  `[SitrecBridge] MCP server running (stdio transport)` and keep running to wait for
  MCP input; press Ctrl+C after this check

**"No Sitrec tab found":**
- Open Sitrec in Chrome (not Firefox/Safari)
- The tab must be at `https://www.metabunk.org/sitrec…`, the root of `https://www.sitrec.org/` (including scene queries), or any path on `local.metabunk.org`, `localhost` or `127.0.0.1`.
- For www.sitrec.org use extension 1.0.70 or later. Reload the unpacked extension and allow site access if Chrome asks. The www login, API and uploaded files are excluded from tab discovery.
- If targeting a specific tab with `tab: "build2"`, make sure that tab is open

**"Sitrec is not ready yet":**
- Wait a few seconds and retry
- The page sets `data-ready="complete"` on the `#sitrec-objects-ready` element as soon as the
  sitch object exists. That clears this error, but terrain and other assets can still be loading

**Timeouts:**
- A request that reaches the page times out after 12 seconds, and the server gives up after
  15 seconds. No setting changes these limits
- The `sitrec_load_sitch` tool waits for the sitch setup to finish. A longer load returns
  `Timed out waiting for Sitrec page response`, but the page keeps loading. Wait before the next call

**Local Compute is unavailable or Motion Analysis falls back to browser analysis:**
- Local Compute works only for a Sitrec page at `local.metabunk.org`, `localhost` or `127.0.0.1`.
  The server refuses a page at `www.metabunk.org`, so Motion Analysis uses browser analysis there
- The **Local Compute** line in **Video → Motion Analysis** shows the reason after `Fallback:`
- Click **Install/Update Local Compute** in the SitrecBridge extension popup
- Make sure `python3`, `pip`, `ffmpeg`, and `ffprobe` are available in the environment that starts SitrecBridge
- If you use a virtual environment, a non-default Python or Windows, set `SITREC_LOCAL_COMPUTE_PYTHON` in your MCP client,
  because the client starts SitrecBridge. Section 6 of
  [Control Sitrec from an AI assistant (MCP Bridge)](https://www.metabunk.org/sitrec/docs/MCPBridge.html#6-install-or-update-local-compute)
  shows how for each client
- On Windows, install Python 3 and ffmpeg, then restart the app that starts SitrecBridge so updated `PATH` entries are visible

## Development Setup

If you're working on the Sitrec codebase itself:

```bash
cd tools/SitrecBridge
npm install
```

The extension has no build step — edit files directly and reload in
`chrome://extensions/`. The MCP server also runs directly with Node.js (ESM).

For development, point your MCP client at the source file, with an absolute path:

```json
{
  "mcpServers": {
    "sitrec-bridge": {
      "command": "node",
      "args": ["/absolute/path/to/sitrec/tools/SitrecBridge/mcp-server.js"]
    }
  }
}
```

### Building the Distribution Zip

```bash
cd tools/SitrecBridge
npm install          # Installs deps including esbuild
npm run build        # Produces dist/SitrecBridge.zip
```

This bundles all npm dependencies into a single `mcp-server.mjs` file so end
users don't need to run `npm install`.

To regenerate placeholder icons: `node generate-icons.cjs`

## Internals

These two sections explain how a bridge manages its port and its lifetime.

### Ports are leased, not owned

A host-fallback bridge (one with no `SITREC_BRIDGE_PAIRED_ORIGIN`) borrows a port rather than keeping
one for life. This matters because many bridges are started by processes that may never touch Sitrec:
`claude bg-spare` pre-warms, `claude --remote-control` instances, and `codex app-server` daemons that
outlive their conversations by days.

- A bridge that has never relayed a call gives its port back after `SITREC_BRIDGE_UNUSED_RELEASE_MS`;
  one that has been used but gone quiet gives it back after `SITREC_BRIDGE_IDLE_RELEASE_MS`.
- **Releasing is not fatal.** The process stays alive and silently takes a port again on the next
  tool call that needs the browser. Nothing needs reconnecting.
- Besides the anchor rule below, four things pin a port: an in-flight request, a paired sandbox
  origin, a connected Local Compute client, and being the bridge the extension has chosen to route
  through.
- The oldest bound fallback bridge is the *anchor* and does not release its port when idle, so the
  range is never left empty — the Sitrec page discovers Local Compute by scanning the range directly,
  with no MCP call involved.

If every port is occupied when a bridge starts, it asks the least-useful peer (never-used first) to
*release* rather than exit. It asks the peer to shut down only if the release request gets no usable
answer, as from a bridge older than protocol version 5. A bridge that still cannot get a port stays
alive without one and retries on its next tool call that needs the browser.

### Bridges under batch Codex threads exit on their own

The Codex plugin for Claude Code runs Codex through a detached broker that keeps one
`codex app-server` per workspace, starts a fresh thread in it for every batch task, and never unloads
a thread. Codex starts every configured MCP server afresh for each thread, so with the bridge listed
in `~/.codex/config.toml` every one of those threads would leave a bridge behind for the life of the
app-server, which can be days.

A bridge whose parent is a `codex app-server` with that broker above it therefore treats itself as
disposable: it exits after ten minutes without an MCP message even though its parent is alive
(`SITREC_BRIDGE_IDLE_TIMEOUT_MS` still overrides). An interactive Codex — the desktop app, or
`codex` in a terminal — has no broker above it and keeps the normal rule, because its threads do
come back to the browser after long silences. `sitrec_diagnostics` reports the verdict as
`batchHost`.
