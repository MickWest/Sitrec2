// Find the skyline in a picture: for each column, the row where the sky ends.
//
// The picture is treated as two regions, SKY above and GROUND below, with one boundary row in
// each column. Nothing is assumed about color: the sky can be blue, grey, orange or black. What
// "sky" looks like is learned from the picture itself.
//
// 1. A first guess. The best single horizontal cut: the row that splits the picture into the two
//    parts whose colors differ most.
// 2. Color statistics. A histogram of the colors above the current boundary and one of the
//    colors below it. For any color, the log of the ratio of the two says how much more likely
//    it is to be sky than ground. Positive is sky.
// 3. A better boundary. In one column, the score of putting the boundary at row b is the sum of
//    that log ratio over the rows above b (sky-like pixels above are good, ground-like ones are
//    bad; the rows below count the other way, which comes to the same sum). A thin dark power
//    line in the sky costs a few pixels, so the boundary goes through it. The columns are solved
//    together by dynamic programming, with a cost for the boundary changing row from one column
//    to the next. The cost stops growing past a set jump, so a roof edge can still step.
// 4. Steps 2 and 3 repeat a few times, each using the boundary of the last.
// 5. Narrow spikes (poles, masts, single trees) are cut off: they are not terrain.
//
// The result marks the columns it trusts. A column that is ground to the top (a building that
// fills it) or sky to the bottom has no skyline, and is left out.
//
// Pure module: typed arrays in, typed arrays out. No DOM, no imports from the app.

const BINS = 16;                 // histogram bins for each of the three color axes
const BIN_SHIFT = 4;             // 256 / 16
const LLR_LIMIT = 4;             // no one pixel may vote more strongly than this (natural log)

export const EXTRACT_DEFAULTS = {
    /** The picture is reduced to this width to work on. */
    workWidth: 512,
    /** Rounds of learn-the-colors then find-the-boundary. */
    iterations: 4,
    /** Cost of the boundary moving one row between neighbouring columns. */
    smoothness: 2.0,
    /** The cost of a jump stops growing past this part of the picture height. */
    jumpLimit: 0.08,
    /** Reward for a boundary that lies on a real edge of the picture. */
    edgeReward: 6.0,
    /** A spike narrower than this part of the picture width is cut off. */
    spikeWidth: 0.014,
    /** Rows next to the boundary left out of the color statistics, as a part of the height. */
    learnMargin: 0.02,
};

/**
 * Reduce an RGBA image by averaging blocks of pixels.
 * @returns {{width, height, rgb: Float32Array, scale}} rgb has 3 values per pixel, 0-255
 */
export function reduceImage(data, width, height, workWidth) {
    const scale = Math.max(1, width / workWidth);
    const w = Math.max(1, Math.round(width / scale));
    const h = Math.max(1, Math.round(height / scale));
    const rgb = new Float32Array(w * h * 3);
    for (let j = 0; j < h; j++) {
        const y0 = Math.floor(j * height / h), y1 = Math.max(y0 + 1, Math.floor((j + 1) * height / h));
        for (let i = 0; i < w; i++) {
            const x0 = Math.floor(i * width / w), x1 = Math.max(x0 + 1, Math.floor((i + 1) * width / w));
            let r = 0, g = 0, b = 0;
            for (let y = y0; y < y1; y++) {
                let k = (y * width + x0) * 4;
                for (let x = x0; x < x1; x++, k += 4) { r += data[k]; g += data[k + 1]; b += data[k + 2]; }
            }
            const n = (y1 - y0) * (x1 - x0), o = (j * w + i) * 3;
            rgb[o] = r / n; rgb[o + 1] = g / n; rgb[o + 2] = b / n;
        }
    }
    return {width: w, height: h, rgb, scale: width / w};
}

/**
 * The histogram bin of a color. The axes are brightness and two color differences, which
 * keeps a sky that changes brightness toward the horizon in neighbouring bins.
 */
function binOf(r, g, b) {
    const y = (r + 2 * g + b) * 0.25;
    const u = (b - r) * 0.5 + 128;
    const v = (2 * g - r - b) * 0.25 + 128;
    return ((y >> BIN_SHIFT) * BINS + (u >> BIN_SHIFT)) * BINS + (v >> BIN_SHIFT);
}

/** Spread each count a little into the bins next to it, so that near colors count as alike. */
function smoothHistogram(h) {
    const out = new Float32Array(h.length);
    const tmp = new Float32Array(h.length);
    const strides = [BINS * BINS, BINS, 1];
    let src = h;
    for (let axis = 0; axis < 3; axis++) {
        const stride = strides[axis];
        const dst = axis === 2 ? out : (axis === 0 ? tmp : new Float32Array(h.length));
        for (let i = 0; i < h.length; i++) {
            const c = Math.floor(i / stride) % BINS;
            let v = src[i] * 2;
            if (c > 0) v += src[i - stride];
            if (c < BINS - 1) v += src[i + stride];
            dst[i] = v * 0.25;
        }
        src = dst;
    }
    return out;
}

/**
 * @param {Uint8ClampedArray|Uint8Array} data  RGBA, row-major
 * @param {number} width
 * @param {number} height
 * @param {object} [options]  see EXTRACT_DEFAULTS; also:
 * @param {Uint8Array} [options.exclude]  one value per ORIGINAL pixel; non-zero pixels are not
 *        used, and a boundary that falls on one is not trusted
 * @returns {object} see the end of the function
 */
export function extractSkyline(data, width, height, options = {}) {
    const o = {...EXTRACT_DEFAULTS, ...options};
    const img = reduceImage(data, width, height, o.workWidth);
    const W = img.width, H = img.height, rgb = img.rgb;

    // The color bin of every pixel, and whether it may be used.
    const bin = new Uint16Array(W * H);
    const usable = new Uint8Array(W * H).fill(1);
    for (let i = 0; i < W * H; i++) bin[i] = binOf(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    if (o.exclude) {
        for (let j = 0; j < H; j++) {
            const y = Math.min(height - 1, Math.floor((j + 0.5) * height / H));
            for (let i = 0; i < W; i++) {
                const x = Math.min(width - 1, Math.floor((i + 0.5) * width / W));
                if (o.exclude[y * width + x]) usable[j * W + i] = 0;
            }
        }
    }

    // Edge strength between row b-1 and row b, for b in 1..H-1: how much the color changes
    // across a boundary put there. Two rows each side, so that a soft edge still counts.
    const edge = new Float32Array(W * (H + 1));
    for (let i = 0; i < W; i++) {
        for (let b = 1; b < H; b++) {
            const a1 = ((b - 1) * W + i) * 3, a2 = (Math.max(0, b - 2) * W + i) * 3;
            const c1 = (b * W + i) * 3, c2 = (Math.min(H - 1, b + 1) * W + i) * 3;
            let d = 0;
            for (let k = 0; k < 3; k++) d += Math.abs(rgb[a1 + k] + rgb[a2 + k] - rgb[c1 + k] - rgb[c2 + k]);
            edge[b * W + i] = Math.min(1, d / (2 * 3 * 60));     // a change of 60 levels is a full edge
        }
    }

    // --- 1. First guess: the best single horizontal cut. ---------------------------------
    const rowHist = new Float32Array(BINS * BINS * BINS);
    const total = new Float32Array(BINS * BINS * BINS);
    let nTotal = 0;
    for (let i = 0; i < W * H; i++) if (usable[i]) { total[bin[i]]++; nTotal++; }
    let bestCut = Math.round(H / 2), bestScore = -1, nAbove = 0;
    for (let j = 0; j < H - 1; j++) {
        for (let i = 0; i < W; i++) {
            const k = j * W + i;
            if (usable[k]) { rowHist[bin[k]]++; nAbove++; }
        }
        const cut = j + 1;
        if (cut < H * 0.05 || cut > H * 0.92 || !nAbove || nAbove === nTotal) continue;
        const nBelow = nTotal - nAbove;
        // How little the two color distributions overlap, from 0 (the same) to 1.
        let overlap = 0;
        for (let c = 0; c < total.length; c++) {
            if (!total[c]) continue;
            const a = rowHist[c] / nAbove, b = (total[c] - rowHist[c]) / nBelow;
            overlap += a < b ? a : b;
        }
        // Favour cuts that leave a fair share on both sides: a sliver always looks distinct.
        const score = (1 - overlap) * Math.sqrt(nAbove * nBelow) / nTotal;
        if (score > bestScore) { bestScore = score; bestCut = cut; }
    }
    let boundary = new Int32Array(W).fill(bestCut);

    // --- 2-4. Learn the colors, then find the boundary; repeat. -------------------------
    const llr = new Float32Array(W * H);
    const prefix = new Float32Array(W * (H + 1));
    const margin = Math.max(1, Math.round(o.learnMargin * H));
    const jump = Math.max(2, Math.round(o.jumpLimit * H));
    const lambda = o.smoothness;
    const back = new Int16Array(W * (H + 1));
    const M = new Float32Array(H + 1), prev = new Float32Array(H + 1);
    const argL = new Int16Array(H + 1), argR = new Int16Array(H + 1);
    const fromL = new Float32Array(H + 1), fromR = new Float32Array(H + 1);
    let logRatio = null;

    for (let iteration = 0; iteration < o.iterations; iteration++) {
        // Color statistics from the current labelling.
        const sky = new Float32Array(total.length), ground = new Float32Array(total.length);
        let nSky = 0, nGround = 0;
        for (let i = 0; i < W; i++) {
            const b = boundary[i];
            for (let j = 0; j < H; j++) {
                const k = j * W + i;
                if (!usable[k]) continue;
                if (j < b - margin) { sky[bin[k]]++; nSky++; }
                else if (j >= b + margin) { ground[bin[k]]++; nGround++; }
            }
        }
        if (!nSky || !nGround) break;
        const skyS = smoothHistogram(sky), groundS = smoothHistogram(ground);
        logRatio = new Float32Array(total.length);
        // The floor keeps a color seen on neither side neutral rather than extreme.
        const floor = 0.5 / Math.max(nSky, nGround) + 1e-7;
        for (let c = 0; c < total.length; c++) {
            const v = Math.log((skyS[c] / nSky + floor) / (groundS[c] / nGround + floor));
            logRatio[c] = v > LLR_LIMIT ? LLR_LIMIT : v < -LLR_LIMIT ? -LLR_LIMIT : v;
        }
        for (let k = 0; k < W * H; k++) llr[k] = usable[k] ? logRatio[bin[k]] : 0;
        // prefix[b * W + i] = sum of llr over rows 0..b-1 of column i.
        for (let i = 0; i < W; i++) {
            let s = 0;
            prefix[i] = 0;
            for (let j = 0; j < H; j++) { s += llr[j * W + i]; prefix[(j + 1) * W + i] = s; }
        }

        // Dynamic programming over the columns. M[b] is the best total score of any boundary
        // that reaches row b in the current column.
        for (let b = 0; b <= H; b++) prev[b] = prefix[b * W] + o.edgeReward * edge[b * W];
        for (let i = 1; i < W; i++) {
            // The best row to come from, for a cost of lambda per row moved: two sweeps,
            // one carrying the best from above and one from below.
            let bestAny = -Infinity, bestAnyAt = 0;
            for (let b = 0; b <= H; b++) if (prev[b] > bestAny) { bestAny = prev[b]; bestAnyAt = b; }
            fromL[0] = prev[0]; argL[0] = 0;
            for (let b = 1; b <= H; b++) {
                const carried = fromL[b - 1] - lambda;
                if (carried > prev[b]) { fromL[b] = carried; argL[b] = argL[b - 1]; }
                else { fromL[b] = prev[b]; argL[b] = b; }
            }
            fromR[H] = prev[H]; argR[H] = H;
            for (let b = H - 1; b >= 0; b--) {
                const carried = fromR[b + 1] - lambda;
                if (carried > prev[b]) { fromR[b] = carried; argR[b] = argR[b + 1]; }
                else { fromR[b] = prev[b]; argR[b] = b; }
            }
            const far = bestAny - lambda * jump;
            for (let b = 0; b <= H; b++) {
                let value = fromL[b], from = argL[b];
                if (fromR[b] > value) { value = fromR[b]; from = argR[b]; }
                if (far > value) { value = far; from = bestAnyAt; }
                M[b] = value + prefix[b * W + i] + o.edgeReward * edge[b * W + i];
                back[b * W + i] = from;
            }
            prev.set(M);
        }
        let end = 0;
        for (let b = 1; b <= H; b++) if (prev[b] > prev[end]) end = b;
        const next = new Int32Array(W);
        for (let i = W - 1; i >= 0; i--) {
            next[i] = end;
            if (i > 0) end = back[end * W + i];
        }
        let changed = 0;
        for (let i = 0; i < W; i++) changed += Math.abs(next[i] - boundary[i]);
        boundary = next;
        if (iteration > 0 && changed < W * 0.25) break;
    }

    // --- 5. Cut off narrow spikes. --------------------------------------------------------
    // An "opening" of the height of the ground: take the lowest value in a sliding window,
    // then the highest value of that in the same window. Anything narrower than the window
    // is removed down to the level of its base; wider shapes come back exactly.
    const half = Math.max(1, Math.round(o.spikeWidth * W / 2));
    const eroded = new Float32Array(W), opened = new Float32Array(W);
    for (let i = 0; i < W; i++) {
        let lowest = -Infinity;     // the lowest ground is the LARGEST boundary row
        for (let k = Math.max(0, i - half); k <= Math.min(W - 1, i + half); k++) {
            if (boundary[k] > lowest) lowest = boundary[k];
        }
        eroded[i] = lowest;
    }
    for (let i = 0; i < W; i++) {
        let highest = Infinity;
        for (let k = Math.max(0, i - half); k <= Math.min(W - 1, i + half); k++) {
            if (eroded[k] < highest) highest = eroded[k];
        }
        opened[i] = highest;
    }

    // --- The result, in the pixels of the original picture. -------------------------------
    const x = new Float32Array(W), y = new Float32Array(W), weight = new Float32Array(W);
    const band = Math.max(2, Math.round(0.015 * H));
    let valid = 0, skyPixels = 0;
    for (let i = 0; i < W; i++) {
        const b = opened[i];
        skyPixels += b;
        x[i] = (i + 0.5) * img.scale;
        y[i] = b * height / H;
        // No skyline where the column is all ground or all sky.
        if (b <= 1 || b >= H - 1) { y[i] = NaN; continue; }
        // How clearly sky turns to ground here: the mean vote just above less the mean just below.
        let above = 0, below = 0, na = 0, nb = 0, masked = false;
        for (let j = Math.max(0, b - band); j < b; j++) { above += llr[j * W + i]; na++; if (!usable[j * W + i]) masked = true; }
        for (let j = b; j < Math.min(H, b + band); j++) { below += llr[j * W + i]; nb++; if (!usable[j * W + i]) masked = true; }
        if (masked) { y[i] = NaN; continue; }
        const contrast = (na ? above / na : 0) - (nb ? below / nb : 0);
        weight[i] = Math.max(0, Math.min(1, contrast / LLR_LIMIT));
        if (weight[i] > 0) valid++; else y[i] = NaN;
    }

    // --- 6. Place the boundary to the pixel of the ORIGINAL picture. ----------------------
    // The work above is on a reduced picture, so the boundary is known to one working pixel:
    // two or three real ones. A low ridge can rise and fall by little more than that. So in
    // each original column under a working column, the same question is asked again in a
    // short window round the answer, with the colors of the real pixels: which row has the
    // most sky-like pixels above it and ground-like pixels below? The middle value over the
    // columns is taken, which also drops a column that a wire crosses.
    let precision = img.scale;
    if (logRatio && img.scale > 1.01) {
        const reach = Math.ceil(2 * height / H) + 1;
        const found = [];
        for (let i = 0; i < W; i++) {
            if (!(y[i] === y[i])) continue;
            const x0 = Math.floor(i * width / W), x1 = Math.max(x0 + 1, Math.floor((i + 1) * width / W));
            const centre = Math.round(y[i]);
            const top = Math.max(0, centre - reach), bottom = Math.min(height, centre + reach);
            found.length = 0;
            for (let xo = x0; xo < x1 && xo < width; xo++) {
                // The score of a boundary at row b is the sum of the votes of the rows above
                // it in the window. Walk down, keep the best.
                let sum = 0, best = 0, bestRow = top;
                for (let yo = top; yo < bottom; yo++) {
                    const k = (yo * width + xo) * 4;
                    if (!o.exclude || !o.exclude[yo * width + xo]) sum += logRatio[binOf(data[k], data[k + 1], data[k + 2])];
                    // On a tie, the row nearer the first answer.
                    if (sum > best || (sum === best && Math.abs(yo + 1 - centre) < Math.abs(bestRow - centre))) {
                        best = sum; bestRow = yo + 1;
                    }
                }
                found.push(bestRow);
            }
            found.sort((a, b) => a - b);
            const middle = found.length >> 1;
            y[i] = found.length % 2 ? found[middle] : (found[middle - 1] + found[middle]) / 2;
        }
        precision = 1;
    }

    return {
        /** Size of the picture the skyline is measured in. */
        width, height,
        /** One entry per working column: the centre of the column and the row where the sky
         *  ends, both in ORIGINAL pixels. y is NaN where there is no skyline. */
        x, y,
        /** About how well each y is known, in original pixels. */
        precision,
        /** 0 to 1: how clearly sky turns to ground at that column. */
        weight,
        /** How many columns have a skyline, and that as a part of all columns. */
        validColumns: valid, coverage: valid / W,
        /** The part of the picture that is sky. */
        skyFraction: skyPixels / (W * H),
        /**
         * The working picture: its size, the boundary row in each of its columns, the
         * per-pixel sky vote, and `edge`: for each column i and each row boundary b, how
         * sharply the color changes across it (0 to 1, at edge[b * width + i]). The solver
         * uses the edges BELOW the skyline to place ridges that stand in front of the horizon.
         */
        work: {width: W, height: H, scale: img.scale, boundary: opened, raw: boundary, llr, edge},
    };
}
