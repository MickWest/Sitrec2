// Generic keyframe registry. Any tool that maintains a set of frame numbers
// it cares about (manual horizon keyframes, auto-tracker hits, motion-analysis
// events, etc.) registers a provider here. The frame slider then renders the
// union of those frames as yellow diamonds, and `<`/`>` (Shift+,/Shift+.)
// step through them, together with the timeline markers and the In/Out frames
// (KeyBoardHandler navigationStops, TimelineMarkers.js).
//
// Providers expose a getFrames() callback returning an iterable of frame
// numbers. The registry polls on each slider redraw and on each navigation
// keypress, so providers don't need to push updates — they just maintain
// their own state and the registry pulls it lazily.
//
// Usage:
//   KeyframeRegistry.register('horizon', { getFrames: () => myMap.keys() });
//   KeyframeRegistry.unregister('horizon');  // on dispose/sitch-reload

class CKeyframeRegistry {
    constructor() {
        this.providers = new Map();
    }

    register(id, provider) {
        this.providers.set(id, provider);
    }

    unregister(id) {
        this.providers.delete(id);
    }

    // Keep source identity for the expanded timeline. A selected camera
    // curve already has an editable row, but still publishes to the bar.
    *sources(exclude) {
        for (const [id, p] of this.providers) {
            if (id === exclude) continue;
            try {
                const frames = p.getFrames();
                if (!frames) continue;
                const valid = [];
                for (const f of frames) if (Number.isFinite(f)) valid.push(Math.floor(f));
                if (valid.length) yield {id, name: p.name ?? id, frames: valid};
            } catch (e) {
                // A flaky provider shouldn't break navigation for the rest.
            }
        }
    }

    // Union of all frame numbers across all providers, sorted ascending.
    getAllFrames() {
        const set = new Set();
        for (const {frames} of this.sources()) for (const f of frames) set.add(f);
        return Array.from(set).sort((a, b) => a - b);
    }

    // Include every frame: dragging an interior curve key must move its diamond
    // even when the count, endpoints and middle key have not changed.
    signature() {
        return this.getAllFrames().join(",");
    }
}

export const KeyframeRegistry = new CKeyframeRegistry();

// Expose for dev/debug consoles and MCP eval. Cheap and the registry has
// no side effects on read — providers don't run until poll time.
if (typeof window !== "undefined") {
    window.KeyframeRegistry = KeyframeRegistry;
}
