import {RasterTileCache} from "../src/RasterTileCache";

const a = "https://example.com/0";
const b = "https://example.com/1";
const response = (policy = "public") => ({
    ok: true, headers: {get: () => policy}, blob: async () => ({size: 4}),
});

test("joining a request and dropping one pane leaves the second request intact", async () => {
    let finish;
    const fetchTile = jest.fn(() => new Promise(resolve => { finish = resolve; }));
    const cache = new RasterTileCache({fetchTile});
    const controller = new AbortController();
    const first = cache.read(a, controller.signal);
    const second = cache.read(a);
    controller.abort();
    finish(response());
    await expect(first).rejects.toMatchObject({name: "AbortError"});
    const blob = await second;
    expect(await cache.read(a)).toBe(blob);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(cache.stats).toEqual({requests: 1, hits: 1, joined: 1});
});

test("evict the least recently used bytes and respect provider cache directives", async () => {
    const cache = new RasterTileCache({limit: 4, fetchTile: async () => response()});
    await cache.read(a);
    await cache.read(b);
    await cache.read(a);
    expect(cache.bytes).toBe(4);
    expect(cache.stats.requests).toBe(3);
    cache.dispose();
    expect(cache.bytes).toBe(0);
    const uncached = new RasterTileCache({fetchTile: async () => response("no-store")});
    await uncached.read(a);
    await uncached.read(a);
    expect(uncached.stats.requests).toBe(2);
});

test("each host has its own limit and cancelled waiting work never starts", async () => {
    const waiting = [];
    const cache = new RasterTileCache({concurrency: 1, fetchTile: () => new Promise(resolve => waiting.push(resolve))});
    const first = cache.read(a);
    const controller = new AbortController();
    const second = cache.read(b, controller.signal);
    const third = cache.read("https://example.org/0");
    expect(waiting).toHaveLength(2);
    controller.abort();
    await expect(second).rejects.toMatchObject({name: "AbortError"});
    for (const resolve of waiting) resolve(response());
    await Promise.all([first, third]);
    expect(cache.stats.requests).toBe(2);
});

test("a replacement view can reuse a download after its original pane leaves", async () => {
    const cache = new RasterTileCache({fetchTile: async () => response()});
    const controller = new AbortController();
    const first = cache.read(a, controller.signal);
    controller.abort();
    const replacement = cache.read(a);
    await expect(first).rejects.toMatchObject({name: "AbortError"});
    await replacement;
    expect(cache.stats.requests).toBe(1);
});
