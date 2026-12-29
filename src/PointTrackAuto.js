// Normalize dark features to bright ones before scoring and refinement.
// Clip the strongest pixels so thin overlays cannot win on brightness alone.
const luminance = (r, g, b) => (r + 2 * g + b) / 4;

export class AutoPointTracker {
    constructor({centerSearch = false, dark = false} = {}) {
        this.intensity = dark ? (r, g, b) => 255 - luminance(r, g, b) : luminance;
        this.centerSearch = centerSearch;
        this.reset();
    }

    reset() {
        this.lost = 0;
        this.pending = null;
        this.level = null;
    }

    search(tracker, image, seed, radius, wide) {
        const light = this.intensity;
        const {width, height} = image;
        const x0 = Math.max(0, Math.floor(seed.x - radius - 6));
        const y0 = Math.max(0, Math.floor(seed.y - radius - 6));
        const w = Math.min(width, Math.ceil(seed.x + radius + 7)) - x0;
        const h = Math.min(height, Math.ceil(seed.y + radius + 7)) - y0;
        if (w < 11 || h < 11) return null;
        const pixels = tracker.readROI(image, x0, y0, w, h);
        const isMasked = tracker.pointMaskFor(image);
        const stride = w + 1;
        const length = stride * (h + 1);
        if (!this.table || this.table.length < length) this.table = new Float64Array(length);
        const table = this.table;
        table.fill(0, 0, stride);
        // A mask edge must not give a uniform background artificial contrast.
        // Count the visible area only when a mask is active.
        if (isMasked && (!this.area || this.area.length < length)) this.area = new Uint32Array(length);
        const area = isMasked ? this.area : null;
        if (area) area.fill(0, 0, stride);
        // A clipped white spot can shrink to three pixels. For other
        // spots use a four-pixel core and retain the acquisition brightness.
        const saturated = this.level > 238;
        const minCore = saturated ? (wide ? 0.86 : 0.36) : 0.56;
        const nearScore = saturated ? 0.3 : 0.47;
        const threshold = saturated ? 232 : this.level == null ? 198 : Math.min(212, this.level - 28);
        for (let y = 0; y < h; y++) {
            let sum = 0, visible = 0;
            let i = (y + 1) * stride;
            if (area) area[i] = 0;
            table[i++] = 0;
            for (let x = 0, j = 4 * y * w; x < w; x++, j += 4, i++) {
                // Exclude masked distractors before ranking. Rejecting one
                // only at refinement would hide the next best spot.
                if (!isMasked || !isMasked(x + x0, y + y0)) {
                    const l = light(pixels[j], pixels[j + 1], pixels[j + 2]);
                    sum += Math.max(0, Math.min(1, (l - threshold) / (saturated ? 16 : 24)));
                    visible++;
                }
                if (area) area[i] = area[i - stride] + visible;
                table[i] = table[i - stride] + sum;
            }
        }
        const box = (values, i, size) => values[i] + values[i + size * (stride + 1)]
            - values[i + size] - values[i + size * stride];
        let best = null, rank = -Infinity;
        for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) {
            const i = y * stride + x;
            const core = saturated ? box(table, i - stride - 1, 3) / 9 : box(table, i - 2 * (stride + 1), 4) / 16;
            if (core < minCore) continue;
            // Wide retries should not acquire captions around the frame edges.
            if (wide && (x + x0 < 0.1 * width || x + x0 > 0.9 * width
                || y + y0 < 0.1 * height || y + y0 > 0.9 * height)) continue;
            const corner = i - 5 * (stride + 1);
            const field = box(table, corner, 11) / (area ? box(area, corner, 11) : 121);
            // A flat saturated field scores 0.35 and passes the relaxed
            // near gate even after the object has disappeared.
            if (core - field < 0.05) continue;
            const score = core - 0.65 * field;
            const dx = x + x0 - 0.5 - seed.x, dy = y + y0 - 0.5 - seed.y;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const nearby = !wide && distance < 4 && this.lost < 3 && this.level != null;
            if (score < (nearby ? nearScore : wide ? 0.69 : 0.56)) continue;
            const value = score - Math.min(0.3, distance * (wide ? 0.0004 : 0.032));
            if (value <= rank) continue;
            let level = 0, count = 0;
            for (let row = y - 2; row < y + 2; row++) for (let col = x - 2; col < x + 2; col++) {
                if (isMasked && isMasked(col + x0, row + y0)) continue;
                const j = 4 * (row * w + col);
                level += light(pixels[j], pixels[j + 1], pixels[j + 2]);
                count++;
            }
            level /= count;
            if (!saturated && this.level != null && Math.abs(level - this.level) > 22) continue;
            rank = value;
            best = {x: x + x0 - 0.5, y: y + y0 - 0.5, level};
        }
        // Against a pale field, contrast can invert and the bright rim of
        // the background can win. Try the original intensity band around
        // the prediction before considering a different feature.
        if (!wide && !saturated && this.level != null && !this.lost && rank < 0.55) {
            let mass = 0, low = 255, high = 0;
            const band = (r, g, b) => {
                const l = light(r, g, b);
                low = Math.min(low, l);
                high = Math.max(high, l);
                const value = Math.max(0, 1 - Math.abs(l - this.level - 2) / 6);
                mass += value;
                return value;
            };
            const p = tracker.calculateWeightedCentroid(image, seed.x, seed.y, 4, band);
            // A uniform patch a few levels off the target also has the
            // expected mass. Allow either contrast polarity, but require some.
            if (p && high - low >= 3 && mass > 9 && mass < 40 && Math.hypot(p.x - seed.x, p.y - seed.y) < 2) {
                return {...p, level: this.level};
            }
        }
        if (!best) return null;
        const weight = (r, g, b) => Math.min(20, light(r, g, b) - threshold - 2);
        let p = best;
        for (let pass = 0; pass < 3; pass++) {
            p = tracker.calculateWeightedCentroid(image, p.x, p.y, 3.7, weight);
            if (!p || Math.hypot(p.x - best.x, p.y - best.y) > 2) return null;
        }
        return {...p, level: best.level};
    }

    measure(tracker, frame, image, prediction) {
        const center = {x: image.width / 2, y: image.height / 2};
        const seed = prediction ?? center;
        let p = this.search(tracker, image, seed, 21, false);
        if (!p && (this.centerSearch || this.level != null)) {
            const centralRadius = Math.min(image.width, image.height) / 3;
            const radius = this.centerSearch ? centralRadius : Math.min(192, centralRadius, 24 + 12 * this.lost);
            p = this.search(tracker, image, this.centerSearch || this.lost > 10 ? center : seed, radius, true);
        }
        // Require agreement on the next independent picture. Held frames
        // don't call measure(), and a failed search clears the candidate.
        const previous = this.pending;
        this.pending = null;
        if (p && prediction && (this.lost > 3 || Math.hypot(p.x - seed.x, p.y - seed.y) > 22)
            && (!previous || previous.frame >= frame || Math.hypot(previous.x - p.x, previous.y - p.y) > 24)) {
            this.pending = {...p, frame};
            p = null;
        }
        if (!p) {
            this.lost++;
            tracker.trackedPositions.markUnmeasured(frame);
            return null;
        }
        this.level ??= p.level;
        this.lost = 0;
        tracker.trackX = p.x;
        tracker.trackY = p.y;
        const point = {x: p.x, y: p.y};
        tracker.trackedPositions.set(frame, point);
        return point;
    }
}
