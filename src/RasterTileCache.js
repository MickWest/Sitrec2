// One per terrain, shared by imagery, displacement and the ground-height
// sampler. Keep compressed bytes so revisiting a tile doesn't need a new GET.
export class RasterTileCache {
    constructor({limit = 48 * 1024 * 1024, concurrency = 4, fetchTile = (url, options) => fetch(url, options)} = {}) {
        this.limit = limit;
        this.concurrency = concurrency;
        this.fetchTile = fetchTile;
        this.pending = new Map();
        this.recent = new Map();
        this.origins = new Map();
        this.bytes = 0;
        this.stats = {hits: 0, joined: 0, requests: 0};
        this.disposed = false;
    }

    // The stored bytes of a tile, or undefined. Never waits and never downloads, so a
    // download in progress can use it without waiting for a slot of its own pool.
    peek(url) {
        const cached = this.recent.get(url);
        return cached && cached.expiry > Date.now() ? cached.blob : undefined;
    }

    async read(url, signal) {
        if (this.disposed || signal?.aborted) throw new DOMException("Cancelled", "AbortError");
        const cached = this.recent.get(url);
        if (cached) {
            this.recent.delete(url);
            if (cached.expiry > Date.now()) {
                this.recent.set(url, cached);
                this.stats.hits++;
                return cached.blob;
            }
            this.bytes -= cached.blob.size;
        }
        let job = this.pending.get(url);
        if (!job) {
            const origin = new URL(url, globalThis.location?.href).origin;
            if (!this.origins.has(origin)) this.origins.set(origin, {active: 0, queue: [], resume: 0});
            const pool = this.origins.get(origin);
            job = {url, controller: new AbortController(), users: 0};
            job.promise = new Promise((resolve, reject) => Object.assign(job, {resolve, reject}));
            this.pending.set(url, job);
            pool.queue.push(job);
            this.pump(pool);
        } else {
            this.stats.joined++;
        }
        // Drop abandoned queued work. Let the bounded number of active
        // downloads finish so a pane rebinding can reuse those bytes.
        job.users++;
        const leave = () => {
            if (--job.users === 0 && !job.started && this.pending.get(url) === job) {
                this.pending.delete(url);
                job.controller.abort();
                job.reject(new DOMException("Cancelled", "AbortError"));
            }
        };
        signal?.addEventListener("abort", leave, {once: true});
        try {
            const blob = await job.promise;
            signal?.throwIfAborted();
            return blob;
        } finally {
            signal?.removeEventListener("abort", leave);
            if (!signal?.aborted) leave();
        }
    }

    pump(pool) {
        if (this.disposed || pool.timer) return;
        while (pool.active < this.concurrency && pool.queue.length) {
            const delay = pool.resume - Date.now();
            if (delay > 0) {
                pool.timer = setTimeout(() => { pool.timer = null; this.pump(pool); }, delay);
                return;
            }
            const job = pool.queue.shift();
            if (job.controller.signal.aborted) continue;
            job.started = true;
            pool.active++;
            const finish = () => {
                if (this.pending.get(job.url) === job) this.pending.delete(job.url);
                pool.active--;
                this.pump(pool);
            };
            this.download(job, pool).finally(finish).then(job.resolve, job.reject);
        }
    }

    async download(job, pool) {
        this.stats.requests++;
        const {signal} = job.controller;
        const timeout = setTimeout(() => job.controller.abort(), 20000);
        try {
            const response = await this.fetchTile(job.url, {signal});
            if (response.status === 429 || response.status === 503) {
                const retry = response.headers.get("Retry-After");
                const wait = Number(retry) * 1000 || Date.parse(retry) - Date.now() || 30000;
                pool.resume = Math.max(pool.resume, Date.now() + Math.max(1000, wait));
            }
            if (!response.ok) throw Error("Tile HTTP " + response.status);
            const blob = await response.blob();
            signal.throwIfAborted();
            const policy = response.headers.get("Cache-Control") ?? "";
            const age = Number(policy.match(/\bmax-age=(\d+)/i)?.[1] ?? 600);
            if (age && !/no-store|no-cache/i.test(policy) && blob.size <= this.limit) {
                this.recent.set(job.url, {blob, expiry: Date.now() + Math.min(age, 600) * 1000});
                this.bytes += blob.size;
                while (this.bytes > this.limit) {
                    const key = this.recent.keys().next().value;
                    this.bytes -= this.recent.get(key).blob.size;
                    this.recent.delete(key);
                }
            }
            return blob;
        } finally {
            clearTimeout(timeout);
        }
    }

    dispose() {
        this.disposed = true;
        for (const pool of this.origins.values()) clearTimeout(pool.timer);
        for (const job of this.pending.values()) {
            job.controller.abort();
            job.reject(new DOMException("Cancelled", "AbortError"));
        }
        this.pending.clear();
        this.origins.clear();
        this.recent.clear();
        this.bytes = 0;
    }
}
