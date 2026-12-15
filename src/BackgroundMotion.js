// Weighted complex least-squares fit of a similarity q = a*p + b (a complex => rotation+scale).
function weightedSimilarity(P, Q, w) {
    let sw = 0, pbx = 0, pby = 0, qbx = 0, qby = 0;
    for (let i = 0; i < P.length; i++) {
        const wi = w[i]; if (wi <= 0) continue;
        sw += wi; pbx += wi * P[i][0]; pby += wi * P[i][1]; qbx += wi * Q[i][0]; qby += wi * Q[i][1];
    }
    if (sw < 1e-9) return null;
    pbx /= sw; pby /= sw; qbx /= sw; qby /= sw;
    let nre = 0, nim = 0, dd = 0;
    for (let i = 0; i < P.length; i++) {
        const wi = w[i]; if (wi <= 0) continue;
        const Pcx = P[i][0] - pbx, Pcy = P[i][1] - pby, Qcx = Q[i][0] - qbx, Qcy = Q[i][1] - qby;
        nre += wi * (Qcx * Pcx + Qcy * Pcy);
        nim += wi * (Qcy * Pcx - Qcx * Pcy);
        dd += wi * (Pcx * Pcx + Pcy * Pcy);
    }
    if (dd < 1e-9) return null;
    const Ax = nre / dd, Ay = nim / dd;
    return { Ax, Ay, Bx: qbx - (Ax * pbx - Ay * pby), By: qby - (Ay * pbx + Ax * pby) };
}

// Deterministic robust similarity fit: trimmed/reweighted least squares. The video background
// dominates (~90% of tracked features are inliers), so a few trimming iterations reject the
// moving foreground object + any stray features without the run-to-run variance of RANSAC.
// Returns the translation of the image CENTER (dx,dy), rotation theta, scale, inlier count.
// Exported so the panorama exporters can reuse the same robust similarity fit (DRY).
export function fitSimilarity(P, Q, W, H, P_) {
    const n = P.length;
    if (n < 3) return null;
    const thr2 = P_.ransacThr * P_.ransacThr;
    let w = new Array(n).fill(1);
    let res = null;
    for (let iter = 0; iter < 5; iter++) {
        const next = weightedSimilarity(P, Q, w);
        if (!next) break;
        res = next;
        const { Ax, Ay, Bx, By } = res;
        let inl = 0;
        for (let i = 0; i < n; i++) {
            const ex = (Ax * P[i][0] - Ay * P[i][1] + Bx) - Q[i][0];
            const ey = (Ay * P[i][0] + Ax * P[i][1] + By) - Q[i][1];
            const keep = (ex * ex + ey * ey) < thr2 ? 1 : 0;
            w[i] = keep; if (keep) inl++;
        }
        if (inl < 2) break;
    }
    if (!res) return null;
    // Recompute the inlier set, count and RMS residual from the FINAL model, so they always agree
    // with the returned transform (the iterative w[] could otherwise lag the last fit).
    const { Ax, Ay, Bx, By } = res;
    let sse = 0, inliers = 0;
    for (let i = 0; i < n; i++) {
        const ex = (Ax * P[i][0] - Ay * P[i][1] + Bx) - Q[i][0];
        const ey = (Ay * P[i][0] + Ax * P[i][1] + By) - Q[i][1];
        const r2 = ex * ex + ey * ey;
        if (r2 < thr2) { sse += r2; inliers++; }
    }
    const meanResidual = inliers ? Math.sqrt(sse / inliers) : Infinity;
    const cxp = W / 2, cyp = H / 2;
    const mx = Ax * cxp - Ay * cyp + Bx, my = Ay * cxp + Ax * cyp + By;
    return { dx: mx - cxp, dy: my - cyp, theta: Math.atan2(Ay, Ax), scale: Math.hypot(Ax, Ay), inliers, n, meanResidual, Ax, Ay, Bx, By };
}

// Track features prev->cur and fit the similarity. Uses pyramidal Lucas-Kanade with a forward-
// backward consistency check (track cur->prev too and keep only features whose round trip lands
// back where it started) — this robustly discards unreliable tracks before the fit. Returns the
// consensus fit, the per-feature flow vectors (flagged inlier/outlier), and a lowQuality flag for
// frames whose consensus is too weak to trust (the caller interpolates those).
export function trackAndFit(cv, prevG, curG, mask, P) {
    const corners = new cv.Mat();
    const maskArg = mask || new cv.Mat();
    try {
        cv.goodFeaturesToTrack(prevG, corners, P.maxFeatures, P.qualityLevel, P.minDistance, maskArg);
    } catch (e) { corners.delete(); if (!mask) maskArg.delete(); return null; }
    if (!mask) maskArg.delete();
    if (corners.rows < 8) { corners.delete(); return null; }

    const win = new cv.Size(P.lkWin ?? 21, P.lkWin ?? 21);
    const crit = new cv.TermCriteria(cv.TermCriteria_COUNT + cv.TermCriteria_EPS, 30, 0.01);
    const maxLevel = P.pyrLevels ?? 3;

    const nextPts = new cv.Mat(), st = new cv.Mat(), err = new cv.Mat();
    try {
        cv.calcOpticalFlowPyrLK(prevG, curG, corners, nextPts, st, err, win, maxLevel, crit);
    } catch (e) { corners.delete(); nextPts.delete(); st.delete(); err.delete(); return null; }

    // Forward-backward: re-track cur->prev; a reliable feature returns near its start.
    const backPts = new cv.Mat(), st2 = new cv.Mat(), err2 = new cv.Mat();
    let haveFB = true;
    try {
        cv.calcOpticalFlowPyrLK(curG, prevG, nextPts, backPts, st2, err2, win, maxLevel, crit);
    } catch (e) { haveFB = false; }

    const fbThr2 = (P.fbThreshold ?? 0.5) * (P.fbThreshold ?? 0.5);
    const Pp = [], Qq = [], quals = [];
    for (let i = 0; i < st.rows; i++) {
        if (st.data[i] !== 1) continue;
        const e = err.floatAt(i, 0);
        if (e > P.maxTrackError) continue;
        const px = corners.floatAt(i, 0), py = corners.floatAt(i, 1);
        const nx = nextPts.floatAt(i, 0), ny = nextPts.floatAt(i, 1);
        if (haveFB) {
            if (st2.data[i] !== 1) continue;
            const fdx = backPts.floatAt(i, 0) - px, fdy = backPts.floatAt(i, 1) - py;
            if (fdx * fdx + fdy * fdy > fbThr2) continue;   // round-trip mismatch -> drop
        }
        Pp.push([px, py]); Qq.push([nx, ny]); quals.push(Math.max(0, 1 - e / P.maxTrackError));
    }
    corners.delete(); nextPts.delete(); st.delete(); err.delete(); backPts.delete(); st2.delete(); err2.delete();

    const fit = fitSimilarity(Pp, Qq, prevG.cols, prevG.rows, P);
    const thr2 = P.ransacThr * P.ransacThr;
    const vectors = [];
    for (let i = 0; i < Pp.length; i++) {
        let isInlier = false;
        if (fit) {
            const ex = (fit.Ax * Pp[i][0] - fit.Ay * Pp[i][1] + fit.Bx) - Qq[i][0];
            const ey = (fit.Ay * Pp[i][0] + fit.Ax * Pp[i][1] + fit.By) - Qq[i][1];
            isInlier = (ex * ex + ey * ey) < thr2;
        }
        vectors.push({ px: Pp[i][0], py: Pp[i][1], dx: Qq[i][0] - Pp[i][0], dy: Qq[i][1] - Pp[i][1], quality: quals[i], isInlier });
    }

    const tracked = Pp.length;
    const lowQuality = !fit
        || fit.inliers < (P.minInliers ?? 40)
        || (tracked > 0 && fit.inliers / tracked < (P.minInlierFrac ?? 0.35));
    return { fit, vectors, tracked, lowQuality };
}
