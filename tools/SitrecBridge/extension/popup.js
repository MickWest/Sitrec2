/**
 * SitrecBridge -- Popup UI
 */

const wsDot = document.getElementById("ws-dot");
const wsStatus = document.getElementById("ws-status");
const wsListEl = document.getElementById("ws-list");
const tabDot = document.getElementById("tab-dot");
const tabStatus = document.getElementById("tab-status");
const tabListEl = document.getElementById("tab-list");
const info = document.getElementById("info");
const versionEl = document.getElementById("version");
const updateBanner = document.getElementById("update-banner");
const currentCmdEl = document.getElementById("current-cmd");
const historyListEl = document.getElementById("history-list");
const installLocalComputeBtn = document.getElementById("install-local-compute-btn");
const localComputeStatusEl = document.getElementById("local-compute-status");

const manifest = chrome.runtime.getManifest();
document.getElementById("extension-name").textContent = manifest.name;
if (manifest.permissions.includes("desktopCapture")) {
    document.getElementById("dev-controls").hidden = false;
    document.getElementById("desktop-capture-btn").addEventListener("click", async () => {
        const url = chrome.runtime.getURL("desktop-capture.html");
        const pages = await chrome.tabs.query({url});
        if (pages.length) await chrome.tabs.update(pages[0].id, {active: true});
        else await chrome.tabs.create({url});
    });
}

let elapsedTimer = null;

// The active tab of the window this popup opened in. Its row in the tab list
// gets a "*", because tab IDs alone do not show which Sitrec tab the user is
// looking at when several are open. Resolved once: switching tab or window
// closes the popup, so the value cannot go stale while it is shown.
let frontTabId = null;
let lastState = null;

function formatDuration(ms) {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
}

function stripPrefix(action) {
    return action.replace(/^sitrec_/, "");
}

function escHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Returns >0 if a > b, <0 if a < b, 0 if equal. Numeric segments only;
// non-numeric tails fall back to string compare.
function compareVersions(a, b) {
    const pa = String(a).split(".");
    const pb = String(b).split(".");
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const na = parseInt(pa[i] || "0", 10);
        const nb = parseInt(pb[i] || "0", 10);
        if (Number.isNaN(na) || Number.isNaN(nb)) {
            return (pa[i] || "").localeCompare(pb[i] || "");
        }
        if (na !== nb) return na - nb;
    }
    return 0;
}

function renderCurrentCommand(cmd) {
    if (!cmd) {
        currentCmdEl.style.display = "none";
        if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
        return;
    }
    currentCmdEl.style.display = "block";
    const updateElapsed = () => {
        const elapsed = Date.now() - cmd.startTime;
        let html = `<span class="action">${stripPrefix(cmd.action)}</span> <span class="elapsed">${formatDuration(elapsed)}</span>`;
        if (cmd.port) html += ` <span class="elapsed">:${cmd.port}</span>`;
        if (cmd.detail) html += `<span class="detail">${escHtml(cmd.detail)}</span>`;
        currentCmdEl.innerHTML = html;
    };
    updateElapsed();
    if (elapsedTimer) clearInterval(elapsedTimer);
    elapsedTimer = setInterval(updateElapsed, 200);
}

function renderHistory(history) {
    if (!history || history.length === 0) {
        historyListEl.innerHTML = '<li style="color:#9ca3af;">No commands yet</li>';
        return;
    }
    historyListEl.innerHTML = history.map(cmd => {
        const icon = cmd.ok ? "✓" : "✗";
        const iconColor = cmd.ok ? "#22c55e" : "#ef4444";
        const dur = formatDuration(cmd.endTime - cmd.startTime);
        const detail = cmd.detail ? cmd.detail : "";
        const portLabel = cmd.port ? `:${cmd.port}` : "";
        const tabLabel = cmd.tabId ? `→#${cmd.tabId}` : "";
        const routing = (cmd.port || cmd.tabId) ? `<span class="routing">${portLabel}${tabLabel}</span>` : "";
        return `<li><span class="icon" style="color:${iconColor}">${icon}</span><span class="action">${stripPrefix(cmd.action)}</span><span class="detail">${escHtml(detail)}</span>${routing}<span class="dur">${dur}</span></li>`;
    }).join("");
}

function renderConnections(conns) {
    const live = (conns || []).filter(c => c.connected);
    if (live.length === 0) {
        wsDot.className = "dot red";
        wsStatus.textContent = "No MCP servers";
        wsListEl.innerHTML = "";
        return;
    }
    wsDot.className = "dot green";
    wsStatus.textContent = `${live.length} server${live.length > 1 ? "s" : ""}`;
    wsListEl.innerHTML = live.map(c => {
        const origin = c.pairedOrigin
            ? escHtml(c.pairedOrigin)
            : "<span style='color:#999'>(host fallback)</span>";
        const pid = c.serverPid ? ` PID ${c.serverPid}` : "";
        return `<div>:${c.port} → ${origin}<span style="color:#aaa">${pid}</span></div>`;
    }).join("");
}

function renderTabs(tabs, conns) {
    const knownTabs = tabs || [];
    if (knownTabs.length === 0) {
        tabDot.className = "dot yellow";
        tabStatus.textContent = "None found";
        tabListEl.innerHTML = "";
        return;
    }
    tabDot.className = "dot green";
    tabStatus.textContent = `${knownTabs.length} tab${knownTabs.length > 1 ? "s" : ""}`;

    // Map origin → port for visible pairing
    const originToPort = new Map();
    for (const c of (conns || [])) {
        if (c.connected && c.pairedOrigin) originToPort.set(c.pairedOrigin, c.port);
    }

    tabListEl.innerHTML = knownTabs.map(t => {
        let path = "";
        try { path = new URL(t.url).pathname.split("/").filter(Boolean)[0] || ""; } catch {}
        const port = t.pairedPort ?? originToPort.get(t.origin);
        const pairLabel = port
            ? `<span style="color:#6366f1">→ :${port}</span>`
            : `<span style="color:#888">→ fallback</span>`;
        const origin = t.origin ? escHtml(t.origin) : "?";
        const isFront = t.id === frontTabId;
        const mark = isFront ? "* " : "";
        const attrs = isFront ? ' class="front-tab" title="The tab at the front of this window"' : "";
        return `<div${attrs}>${mark}${origin}/${escHtml(path)} #${t.id} ${pairLabel}</div>`;
    }).join("");
}

function update(state) {
    lastState = state;
    renderConnections(state.connections);
    renderTabs(state.knownTabs, state.connections);

    if (state.installedVersion) {
        versionEl.textContent = `v${state.installedVersion}`;
    }

    // Update banner: only show when at least one connected server reports a
    // *newer* sourceVersion than the installed extension. A sandboxed worktree
    // may report an older bridge source (predating recent changes) — that's
    // not an update, so we ignore it.
    const newer = (state.connections || []).find(
        c => c.connected && c.sourceVersion && compareVersions(c.sourceVersion, state.installedVersion) > 0
    );
    if (newer) {
        updateBanner.innerHTML =
            `Update available: v${escHtml(newer.sourceVersion)} ` +
            `<a href="#" id="reload-link" style="color: #92400e; font-weight: 500;">(reload extension)</a>`;
        updateBanner.style.display = "block";
        const reloadLink = document.getElementById("reload-link");
        if (reloadLink) {
            reloadLink.addEventListener("click", (e) => {
                e.preventDefault();
                chrome.runtime.sendMessage({ type: "reload" });
            });
        }
    } else {
        updateBanner.style.display = "none";
    }

    renderCurrentCommand(state.currentCommand);
    renderHistory(state.commandHistory);

    const localComputePorts = (state.connections || [])
        .filter(c => c.connected && c.localComputeCapabilities?.localComputeInstall)
        .map(c => `:${c.port}`);
    installLocalComputeBtn.disabled = localComputePorts.length === 0;
    if (localComputePorts.length > 0 && !localComputeStatusEl.dataset.busy) {
        localComputeStatusEl.textContent = `Local Compute available on ${localComputePorts.join(", ")}`;
    } else if (localComputePorts.length === 0 && !localComputeStatusEl.dataset.busy) {
        localComputeStatusEl.textContent = "Local Compute install requires an updated Bridge server.";
    }

    info.textContent = `Scanning ports 9780-9799`;
}

chrome.runtime.sendMessage({ type: "getState" }, (response) => {
    if (response) update(response);
});

chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    frontTabId = tab?.id ?? null;
    // The state may have arrived first; re-render the list with the mark.
    if (lastState) renderTabs(lastState.knownTabs, lastState.connections);
}).catch(() => {});

chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "stateUpdate") update(msg);
    if (msg.type === "localComputeInstallProgress") {
        if (msg.progress?.message) {
            localComputeStatusEl.dataset.busy = "1";
            localComputeStatusEl.textContent = msg.progress.message;
        }
    }
});

document.getElementById("reconnect-btn").addEventListener("click", () => {
    wsStatus.textContent = "Reconnecting...";
    wsDot.className = "dot yellow";
    chrome.runtime.sendMessage({ type: "reconnect" });
});

document.getElementById("close-tabs-btn").addEventListener("click", async () => {
    // The active tab of the window the toolbar icon was clicked in is the one
    // we keep. Determine it here (the popup has window context) and let the
    // background worker do the actual closing — it owns the tabs permission and
    // the knownSitrecTabs registry.
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabStatus.textContent = "Closing...";
    chrome.runtime.sendMessage(
        { type: "closeOtherTabs", keepTabId: activeTab?.id },
        (resp) => {
            if (resp && typeof resp.closed === "number") {
                tabStatus.textContent = resp.closed === 0
                    ? "No others to close"
                    : `Closed ${resp.closed}`;
            }
            // The onRemoved listener triggers a stateUpdate that re-renders the
            // tab list, so no manual refresh is needed here.
        }
    );
});

installLocalComputeBtn.addEventListener("click", async () => {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    let origin = null;
    try { origin = activeTab?.url ? new URL(activeTab.url).origin : null; } catch {}

    installLocalComputeBtn.disabled = true;
    localComputeStatusEl.dataset.busy = "1";
    localComputeStatusEl.textContent = "Installing...";

    chrome.runtime.sendMessage(
        { type: "installLocalCompute", origin },
        (resp) => {
            delete localComputeStatusEl.dataset.busy;
            installLocalComputeBtn.disabled = false;
            if (chrome.runtime.lastError) {
                localComputeStatusEl.textContent = `Install failed: ${chrome.runtime.lastError.message}`;
                return;
            }
            if (resp?.ok) {
                localComputeStatusEl.textContent = `Local Compute ready on :${resp.port}`;
            } else {
                localComputeStatusEl.textContent = `Install failed: ${resp?.error || "unknown error"}`;
            }
        }
    );
});
