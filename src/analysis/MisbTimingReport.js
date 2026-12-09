// The MISB Timing Analysis report: one report, for a file that is loaded in the sitch
// (Time → Timing Analysis..., and File → File Analysis → Timing Analysis (Current
// File)...) and for a file that is only scanned (File → File Analysis → Analyze Video
// FMV Data... → View). Nothing here reads the sitch: the caller gives the streams and
// what it knows of the video.
//
// A "stream" here is anything with the records of one KLV stream and these methods:
// misb, isValid(i), getTime(i) in ms, getLat(i), getLon(i), getAltMSL(i) and
// hasRecordPTS(). A CNodeMISBDataTrack is one. misbStreamView makes one from the array
// that parseKLVFile returns.
import {MISB} from "../MISBFields";
import {decodeMISBTransition, MISBValueDecoders} from "../MISBValueDecoders";
import {
    analyzeMisbTiming,
    analyzeTimelineValues,
    chooseAnalyzedStream,
    klvStreamLabels,
    renderSourceFiles,
    renderStreams,
    streamsOnSitchClock,
    streamTiming,
    tag2Ms,
} from "./MisbTimingStats";

// A stream from the array that parseKLVFile returns, for a file that is not loaded in
// a sitch. The position is the sensor's (tags 13 to 15), and the altitude is the
// ellipsoid height (tag 75) when a file has no tag 15, as in CNodeMISBDataTrack. The
// validity test is the one in CNodeMISBDataTrack.isValid, so that a file gives the same
// numbers when it is scanned and when it is loaded. It has no g-force filter and no
// altitude lock, because those are settings of a track in a sitch.
export function misbStreamView(misb) {
    const hasData = tag => misb.some(row => row?.[tag] !== null && row?.[tag] !== undefined);
    const altTag = !hasData(MISB.SensorTrueAltitude) && hasData(MISB.SensorEllipsoidHeight)
        ? MISB.SensorEllipsoidHeight : MISB.SensorTrueAltitude;
    let lastValid;
    const view = {
        misb,
        getTime: i => tag2Ms(Number(misb[i][MISB.UnixTimeStamp])),
        getLat: i => Number(misb[i][MISB.SensorLatitude]),
        getLon: i => Number(misb[i][MISB.SensorLongitude]),
        getAltMSL: i => Number(misb[i][altTag]),
        hasRecordPTS: () => Array.isArray(misb.pesPTSus) && misb.pesPTSus.length === misb.length,
        isValid(i) {
            const [time, lat, lon, alt] = [view.getTime(i), view.getLat(i), view.getLon(i), view.getAltMSL(i)];
            if (isNaN(time) || time < 0 || time > 4102444800000) return false;
            if (isNaN(lat) || isNaN(lon) || isNaN(alt)) return false;
            if (lat < -90 || lat > 90 || lon < -360 || lon > 360) return false;
            if (alt < -1000 || alt > 36000000) return false;
            // A zero is likely to be a missing value, unless the track is near zero.
            if (lat === 0 && (lastValid === undefined || Math.abs(view.getLat(lastValid)) > 1.0)) return false;
            if (lon === 0 && (lastValid === undefined || Math.abs(view.getLon(lastValid)) > 1.0)) return false;
            lastValid = i;
            return true;
        },
    };
    return view;
}

// Tag 2 at or above this is in microseconds, by the test in tag2Ms.
const TAG2_MICROSECONDS_FROM = 31568461000000;

// The flags of analyzeMisbTiming, as report lines. They are the tests behind the
// Verdict column of the Analyze Video FMV Data table: its verdict is the first flag of
// the highest severity. videoPTSus: the frame PTS, on any origin. analyzeMisbTiming
// reads tag 2 as microseconds, which is what KLV has. A track from a CSV or KML file
// has milliseconds or seconds, so those times are converted first.
function flagLines(misb, videoPTSus) {
    const rows = misb.map(row => {
        const time = row?.[MISB.UnixTimeStamp];
        const timed = [];
        timed[MISB.UnixTimeStamp] = typeof time !== "number" || time > TAG2_MICROSECONDS_FROM ? time : tag2Ms(time) * 1000;
        return timed;
    });
    if (Array.isArray(misb.pesPTSus)) rows.pesPTSus = misb.pesPTSus;
    const framesFromFirst = videoPTSus?.length > 0 ? videoPTSus.map(ptsUs => ptsUs - videoPTSus[0]) : null;
    const {flags} = analyzeMisbTiming(rows, {videoFramePTSus: framesFromFirst, videoTimingLabel: "Video PTS"});
    return flags.length === 0 ? ["  None"] : flags.map(flag => `  [${flag.severity}] ${flag.message}`);
}

// The analysis of one stream as a plain-text string: every section names what it
// shows. context: videoPTSus, the frame PTS of the video in microseconds (the PTS of
// the source when the video is patched), or null. sitch: null for a file that is only
// scanned, else what the sitch knows:
//   fps           Sit.fps
//   realFramePTS  true: the frame PTS are PES PTS. false: they are synthetic.
//   patchStats    getPatchStats() of a patched video, or null
//   files         what FileManager holds for this stream (see CNodeMISBDataTrack), or null
export function renderStreamAnalysis(stream, {videoPTSus = null, sitch = null} = {}) {
    const lines = [];
    const sectionBreak = "─".repeat(60);
    const push = (s = "") => lines.push(s);
    const pad = (label, value, w = 32) => `  ${label.padEnd(w)} ${value}`;

    const fmtMs = (v) => (v == null ? "n/a" : `${v.toFixed(3)} ms`);
    const fmtS = (v) => (v == null ? "n/a" : `${v.toFixed(3)} s`);
    const fmtPct = (v) => (v == null ? "n/a" : `${(v * 100).toFixed(2)}%`);

    // When a video is wrapped in CVideoPatchedData, the wrapper's framePTSus is
    // the synthesized uniform virtual timeline; for diagnostic analysis the
    // caller gives the underlying source PTS so dropped-frame bursts remain
    // visible in the Video Timing section.
    const ptsArr = videoPTSus;
    const patchStats = sitch?.patchStats ?? null;
    const isWrapped = patchStats !== null;
    const hasPTS = Array.isArray(ptsArr) && ptsArr.length > 0;
    const len = stream.misb ? stream.misb.length : 0;

    // Anonymous header. This part of the report omits anything that
    // could identify the file's flight time, location, platform tail
    // number, mission ID, or operating unit. (The sections that
    // buildTimingReport puts before it do name these: the file name
    // and the Streams table.) This part omits:
    //   - Generation timestamp (today's date, narrows down session)
    //   - Sit.name (often contains user-set descriptive text)
    //   - MISB node id (frequently contains a tail number, e.g.
    //     TrackData_CG2314, TrackData_N97826)
    //   - Sit.startTime / KLV UnixTimeStamp absolute values (the
    //     wall-clock moment of capture)
    //   - FileManager filenames (often contain date/time stamps in
    //     the encoder's filename convention, e.g.
    //     Livefeed_1_20260503_221555Z_000500.ts)
    //   - videoFirstPESus (PCR origin offset; could be cross-
    //     referenced)
    // Numeric-statistical signal (record counts, intervals, spans
    // in *seconds since stream start*, CV, gap counts, percent
    // coverage, distance spans in metres) is preserved because
    // none of it is tied to absolute time / location / identity.
    push("=== Sitrec MISB Timing Analysis ===");
    push(`Build:            ${process.env.BUILD_VERSION_STRING || "unknown"}`);
    push("");

    // ── SUMMARY ────────────────────────────────────────────────────
    push("SUMMARY");
    push(sectionBreak);

    if (!hasPTS) {
        push(sitch
            ? "Video data not yet available — load a video to see full analysis."
            : "This file has no video frame times, so the report has no video analysis.");
        push("");
    }
    if (len < 2) {
        push("KLV data not loaded or too short for analysis.");
        return lines.join("\n");
    }

    // Find first/last valid records.
    let firstValid = -1, lastValid = -1;
    for (let i = 0; i < len; i++) if (stream.isValid(i)) { firstValid = i; break; }
    for (let i = len - 1; i >= 0; i--) if (stream.isValid(i)) { lastValid = i; break; }
    if (firstValid < 0 || lastValid <= firstValid) {
        push("No valid KLV records — cannot analyze.");
        return lines.join("\n");
    }
    const klvRecords = lastValid - firstValid + 1;
    const klvSpanMs = stream.getTime(lastValid) - stream.getTime(firstValid);
    const klvSpanS = klvSpanMs / 1000;
    const klvIntervalMean = klvSpanMs / (klvRecords - 1);

    // KLV interval stats.
    let klvMin = Infinity, klvMax = 0, klvSumSq = 0, klvCount = 0;
    const intervals = [];
    for (let i = firstValid + 1; i <= lastValid; i++) {
        if (!stream.isValid(i) || !stream.isValid(i - 1)) continue;
        const dt = stream.getTime(i) - stream.getTime(i - 1);
        intervals.push({ idx: i, dt, t: (stream.getTime(i) - stream.getTime(firstValid)) / 1000 });
        if (dt < klvMin) klvMin = dt;
        if (dt > klvMax) klvMax = dt;
        klvSumSq += (dt - klvIntervalMean) * (dt - klvIntervalMean);
        klvCount++;
    }
    const klvStddev = klvCount > 0 ? Math.sqrt(klvSumSq / klvCount) : 0;
    const klvCv = klvIntervalMean > 0 ? klvStddev / klvIntervalMean : 0;

    // Video PTS stats (only if video is loaded). ptsArr was set above to
    // the *source's* framePTSus when wrapped, so the interval analysis
    // here surfaces dropped-frame bursts instead of the wrapper's
    // uniform virtual timeline (which would always read as perfect CFR).
    let videoSpanS = null, videoFrameCount = 0;
    let ptsMin = null, ptsMax = null, ptsMean = null, ptsStddev = null, ptsMedian = null;
    let videoIntervals = null;
    if (ptsArr && ptsArr.length > 0) {
        videoFrameCount = ptsArr.length;
        videoSpanS = (ptsArr[videoFrameCount - 1] - ptsArr[0]) / 1000 / 1000;
        ptsMin = Infinity; ptsMax = 0;
        let sum = 0;
        const pIntervals = [];
        for (let i = 1; i < videoFrameCount; i++) {
            const dt = (ptsArr[i] - ptsArr[i - 1]) / 1000;
            if (dt < ptsMin) ptsMin = dt;
            if (dt > ptsMax) ptsMax = dt;
            sum += dt;
            pIntervals.push({ idx: i, dt, t: (ptsArr[i] - ptsArr[0]) / 1000 / 1000 });
        }
        ptsMean = sum / pIntervals.length;
        const sq = pIntervals.reduce((a, x) => a + (x.dt - ptsMean) * (x.dt - ptsMean), 0);
        ptsStddev = Math.sqrt(sq / pIntervals.length);
        ptsMedian = pIntervals.map(x => x.dt).sort((a, b) => a - b)[Math.floor(pIntervals.length / 2)];
        videoIntervals = pIntervals;
    }

    // Intervals more than 1 ms from the median. The standard deviation is not the
    // test: one dropped frame among N intervals of T moves it by about T/√N, which
    // is 0.38 ms in a 60 fps clip of 33 s, although the rate is constant. Up to 1%
    // of the intervals can be dropped frames in a video of constant rate.
    const offRateFrames = videoIntervals ? videoIntervals.filter(g => Math.abs(g.dt - ptsMedian) > 1) : [];
    const cfrVideo = videoIntervals !== null && videoIntervals.length > 0
        && offRateFrames.length <= videoIntervals.length * 0.01;

    // Compute gap detection up-front so the headline, verdict, and
    // recommendations can all distinguish real stream gaps (discrete
    // emission pauses) from high CV without gaps (UnixTimeStamp
    // write-time scatter while emission cadence stays clean).
    const gapThresholdMs = Math.max(100, klvIntervalMean * 3);
    const gaps = intervals.filter(g => g.dt > gapThresholdMs);
    const hasRealGaps = gaps.length > 0;

    // An encoder can repeat the last record until the metadata next changes.
    // Then tag 2 has two kinds of interval, 0 and one steady value, which reads
    // as scatter if the repeats count, and is none. So the test leaves them out.
    const moving = analyzeTimelineValues(intervals.reduce((times, {dt}) => {
        if (dt > 0) times.push(times[times.length - 1] + dt);
        return times;
    }, [0]), {unitScale: 1000});
    const repeatedRecords = intervals.filter(g => g.dt === 0).length;
    const heldValues = repeatedRecords > 0 && moving.valid && moving.cv < 0.05;
    const highCv = (heldValues ? moving.cv : klvCv) >= 0.05;

    // The interval figures that the report prints. With held values the repeats
    // would give a mean of half the update period and a CV near 100%, so these
    // are the intervals between new values.
    const klvShown = heldValues
        ? {mean: moving.meanS * 1000, stddev: moving.stddevS * 1000, min: moving.minIntervalS * 1000, cv: moving.cv}
        : {mean: klvIntervalMean, stddev: klvStddev, min: klvMin, cv: klvCv};

    // Headline assessment.
    const uniformKlv = !hasRealGaps && !highCv;
    const spanDiff = (videoSpanS !== null) ? (klvSpanS - videoSpanS) : null;
    // A stream can have an array of PES PTS with no value in it: the records came
    // before the first PES.
    const klvHasPES = stream.hasRecordPTS() && stream.misb.pesPTSus.some(us => typeof us === "number");
    const pesTimeline = klvHasPES ? analyzeTimelineValues(stream.misb.pesPTSus, {unitScale: 1e6}) : null;
    const pesClean = klvHasPES && pesTimeline.valid && pesTimeline.cv < 0.05
        && pesTimeline.gapCount === 0 && pesTimeline.negativeCount === 0;

    if (cfrVideo && uniformKlv && Math.abs(spanDiff || 0) < 0.5) {
        push("✓ No gaps or span mismatch found.");
        if (klvHasPES && hasPTS) {
            const sync = streamTiming(stream, ptsArr).alignment;
            push(`  KLV PES PTS: first record ${(sync.firstRecordOffsetUs / 1000).toFixed(3)} ms from the first frame,`);
            push(`  ${sync.recordsOnFrame} of ${sync.klvPtsNonNull} PTS equal to a frame PTS, nearest frame mean`);
            push(`  ${(sync.recordMeanAbsUs / 1000).toFixed(2)} ms, max ${(sync.recordMaxAbsUs / 1000).toFixed(2)} ms.`);
        } else {
            push("  KLV and video times were not compared: this stream has no PES PTS.");
        }
    } else if (hasRealGaps) {
        push(`⚠ KLV stream has ${gaps.length} discrete gap${gaps.length === 1 ? "" : "s"} (intervals > ${gapThresholdMs.toFixed(0)} ms).`);
        push("  Track positions are correct where KLV is contiguous; expect");
        push("  brief stale/interpolated values during gap periods.");
    } else if (highCv && klvHasPES) {
        push(`ℹ KLV UnixTimeStamp intervals scatter widely (CV ${(klvCv * 100).toFixed(2)}%)${pesClean ? " but PES PTS is clean" : ""}.`);
        push(`  Tracks pair by PES PTS${pesClean ? ", which is uniform on the PCR clock" : ""}. The UTS`);
        push("  scatter doesn't affect display. Possible causes vary (write-time");
        push("  vs sample-time stamping, RTC behavior, etc.) and aren't determined");
        push("  by this report alone.");
    } else if (highCv) {
        push(`⚠ KLV UnixTimeStamp intervals scatter widely (CV ${(klvCv * 100).toFixed(2)}%) and no PES PTS is available.`);
        push("  Sync falls back to UTS lookup; per-record pairing carries the");
        push("  scatter magnitude as its uncertainty. Usually below the visual");
        push("  threshold; cause not diagnosable from this report alone.");
    }
    if (heldValues) {
        const videoEvery = hasPTS ? `, the video every ${ptsMedian.toFixed(1)} ms` : "";
        push(`ℹ ${repeatedRecords} of ${klvRecords} records repeat the previous time. The metadata updates`);
        push(`  every ${(moving.meanS * 1000).toFixed(1)} ms${videoEvery}, and the figures below leave the repeats out.`);
    }
    if (hasPTS && !cfrVideo) {
        push(`⚠ Video has variable frame rate: ${offRateFrames.length} of ${videoIntervals.length} intervals are off the median.`);
    } else if (offRateFrames.length > 0) {
        const count = offRateFrames.length;
        push(`ℹ Video has a constant frame rate, except for ${count} interval${count === 1 ? "" : "s"}. See Video PTS jumps.`);
    }
    if (Math.abs(spanDiff || 0) > 0.5 && !hasRealGaps) {
        push(`⚠ KLV span and video span differ by ${spanDiff.toFixed(2)} s.`);
    }
    push("");
    push(`  Video frames:      ${videoFrameCount} (${videoSpanS !== null ? videoSpanS.toFixed(3) + " s" : "n/a"})`);
    push(`  KLV records:       ${klvRecords} (${klvSpanS.toFixed(3)} s)`);
    if (videoSpanS !== null) push(`  Span difference:   ${(klvSpanS - videoSpanS > 0 ? "+" : "")}${(klvSpanS - videoSpanS).toFixed(3)} s (KLV − Video)`);
    if (sitch) push(`  Sit.fps:           ${sitch.fps.toFixed(4)}`);
    // Sit.startTime omitted: would reveal absolute capture time.
    push("");

    // ── FLAGS ──────────────────────────────────────────────────────
    // Every test that found something, in one list. The headline above gives
    // only the first that applies.
    push("FLAGS");
    push(sectionBreak);
    for (const line of flagLines(stream.misb, ptsArr)) push(line);
    push("");

    // ── VIDEO TIMING ───────────────────────────────────────────────
    push(isWrapped
        ? "VIDEO TIMING (source PTS — pre-virtualization)"
        : "VIDEO TIMING (PTS from container)");
    push(sectionBreak);
    if (hasPTS) {
        // A scan reads the PES PTS of the file itself, so they are always real.
        const realPTS = sitch ? sitch.realFramePTS : true;
        push(pad("Frames:", videoFrameCount));
        push(pad("Span:", fmtS(videoSpanS)));
        push(pad("Mean interval:", `${fmtMs(ptsMean)} (= ${(1000 / ptsMean).toFixed(4)} fps in PCR clock)`));
        push(pad("Stddev:", fmtMs(ptsStddev)));
        push(pad("Min interval:", fmtMs(ptsMin)));
        push(pad("Max interval:", fmtMs(ptsMax)));
        push(pad("Verdict:", !cfrVideo
            ? `Variable frame rate — ${offRateFrames.length} of ${videoIntervals.length} intervals off the median of ${fmtMs(ptsMedian)}`
            : offRateFrames.length > 0
                ? `Constant frame rate, except for ${offRateFrames.length} of ${videoIntervals.length} intervals`
                : "Constant frame rate (CFR)"));
        push(pad("Frame PTS source:", realPTS === true
            ? "real PES PTS (TSParser pesEntries[]) — honors dropped frames"
            : realPTS === false
                ? "synthetic uniform (i × frameDuration) — DROPPED FRAMES INVISIBLE"
                : String(realPTS)));

        // Patch layer (CVideoPatchedData) — reports whether the video is
        // wrapped in a virtual-frame timeline and how many held slots
        // were synthesized to fill dropped-frame bursts. See
        // docs/dev/misb-timing.md. A file that is only scanned has no
        // patch layer, so it has no line here.
        if (patchStats) {
            const ps = patchStats;
            push(pad("Frame patching:", `WRAPPED (fillMode=${ps.fillMode})`));
            push(pad("  source frames:", ps.sourceFrames));
            push(pad("  virtual frames:", ps.virtualFrames));
            push(pad("  held frames:", `${ps.heldFrames} (${(ps.heldFrames * 100 / ps.virtualFrames).toFixed(2)}%)`));
            push(pad("  longest hold:", `${ps.longestHoldFrames} f (${ps.longestHoldMs.toFixed(0)} ms)`));
            push(pad("  total patches:", ps.patches.length));
            if (ps.patches.length > 0) {
                push("");
                const top = [...ps.patches].sort((a, b) => b.length - a.length).slice(0, 10);
                const showAll = ps.patches.length <= 10;
                push(showAll
                    ? `  PATCHES (all ${ps.patches.length}, by size):`
                    : `  TOP 10 PATCHES (of ${ps.patches.length}, by size):`);
                // src gap = PCR interval between two consecutive source
                // frames (matches the PTS Jumps table); held ms = the
                // virtual time we actually synthesize, ≈ src gap − one
                // frame duration (the canonical step that would have
                // existed without a drop).
                push("    #     src(N→N+1)        virtual range          held f   held ms   src gap ms");
                push("    ───   ─────────────     ──────────────────     ──────   ───────   ──────────");
                // ptsArr is the source PTS, as the video is patched.
                const srcPTS = ptsArr;
                for (let i = 0; i < top.length; i++) {
                    const p = top[i];
                    const heldMs = (p.length * 1000 / ps.fps).toFixed(0);
                    const srcGap = srcPTS && p.sourceFrame + 1 < srcPTS.length
                        ? ((srcPTS[p.sourceFrame + 1] - srcPTS[p.sourceFrame]) / 1000).toFixed(0)
                        : "n/a";
                    const srcSpan = `${p.sourceFrame} → ${p.sourceFrame + 1}`.padEnd(13);
                    const virSpan = `${p.vStart}..${p.vEnd}`.padEnd(18);
                    push(`    ${String(i + 1).padStart(3)}   ${srcSpan}     ${virSpan}     ${String(p.length).padStart(6)}   ${heldMs.padStart(7)}   ${srcGap.padStart(10)}`);
                }
            }
        } else if (sitch) {
            push(pad("Frame patching:", "not wrapped"));
        }

        // Per-frame outliers — anything significantly off the median interval
        // is a video-side gap or PTS jump worth flagging.
        const vidGapThresh = Math.max(1, ptsMean * 1.5);
        const vidGaps = videoIntervals.filter(g => g.dt > vidGapThresh);
        if (vidGaps.length > 0) {
            push("");
            push(`  Video PTS jumps (interval > ${vidGapThresh.toFixed(0)} ms): ${vidGaps.length}`);
            push("    frame     pts-time      gap (ms)");
            push("    ──────    ──────────    ────────");
            for (const g of vidGaps.slice(0, 20)) {
                push(`    ${String(g.idx).padStart(6)}    ${g.t.toFixed(2).padStart(10)} s   ${g.dt.toFixed(0).padStart(8)}`);
            }
            if (vidGaps.length > 20) push(`    … and ${vidGaps.length - 20} more`);
        }
    } else {
        push(sitch ? "  (video not loaded)" : "  (no video frame times in this file)");
    }
    push("");

    // ── KLV TIMING ─────────────────────────────────────────────────
    // UnixTimeStamp (MISB ST 0601 Tag 2) is the wall-clock value the
    // camera wrote inside each KLV record. PES PTS (next section, when
    // available) is the encoder-emitted PCR-locked timestamp. They can
    // disagree in shape even when both clocks are accurate, because each
    // is captured at a different point in the camera's pipeline; this
    // report describes what the data shows rather than diagnosing why.
    push("KLV TIMING (UnixTimeStamp intervals)");
    push(sectionBreak);
    push(pad("Records:", klvRecords));
    push(pad("Span:", fmtS(klvSpanS)));
    if (heldValues) push(pad("Repeated times:", `${repeatedRecords} (left out of the figures below)`));
    push(pad("Mean interval:", `${fmtMs(klvShown.mean)} (= ${(1000 / klvShown.mean).toFixed(4)} eff. fps)`));
    push(pad("Stddev:", fmtMs(klvShown.stddev)));
    push(pad("Min interval:", fmtMs(klvShown.min)));
    push(pad("Max interval:", fmtMs(klvMax)));
    push(pad("Coeff. of variation:", `${fmtPct(klvShown.cv)} (stddev / mean) ${highCv ? "(>5%, scattered)" : "(<5%, tight)"}`));
    push(pad("Max/mean ratio:", `${(klvMax / klvShown.mean).toFixed(1)}× ${hasRealGaps ? "(see KLV GAPS)" : "(no gap)"}`));
    // Verdict distinguishes three observable states: uniform, real gaps
    // (any individual interval > gapThresholdMs), and scattered intervals
    // (high CV but no individual interval over the threshold). Cause of
    // the latter — write-time stamping, RTC behavior, etc. — is not
    // diagnosable from the report; we just describe what the data shows.
    let klvVerdict;
    if (!hasRealGaps && !highCv) {
        klvVerdict = "Uniform — tight intervals, no gaps";
    } else if (hasRealGaps && highCv) {
        klvVerdict = `Has gaps (${gaps.length}, max ${klvMax.toFixed(0)} ms) AND scattered intervals`;
    } else if (hasRealGaps) {
        klvVerdict = `Has ${gaps.length} gap${gaps.length === 1 ? "" : "s"} (max ${klvMax.toFixed(0)} ms)`;
    } else {
        // High CV without any individual interval crossing the threshold.
        klvVerdict = `Scattered intervals (CV ${(klvCv * 100).toFixed(1)}%, max ${klvMax.toFixed(0)} ms < gap threshold)`;
    }
    push(pad("Verdict:", klvVerdict));
    push("");

    // ── KLV GAPS ───────────────────────────────────────────────────
    push(`KLV GAPS (intervals > ${gapThresholdMs.toFixed(0)} ms)`);
    push(sectionBreak);
    if (gaps.length === 0) {
        if (highCv) {
            push("  None — no individual interval exceeds the gap threshold,");
            push(`  but UTS values scatter widely (CV ${(klvCv * 100).toFixed(2)}%).`);
            push("  Possible explanations include write-time vs sample-time stamping,");
            push("  per-record processing delay variation, or RTC behavior — this");
            push("  report can't distinguish among them.");
            push("  Compare to KLV PES PTS TIMING below: if that section's CV is");
            push("  low, the encoder-side emission cadence is clean, and tracks pair");
            push("  by PES PTS regardless of the UTS scatter.");
        } else {
            push("  None — KLV stream is contiguous.");
        }
    } else {
        const gapSum = gaps.reduce((a, g) => a + (g.dt - klvIntervalMean), 0);
        push(`  ${gaps.length} gaps detected, ${(gapSum / 1000).toFixed(2)} s of "missing" emissions:`);
        push("");
        push("    record    klv-time      gap (ms)");
        push("    ──────    ──────────    ────────");
        for (const g of gaps.slice(0, 50)) {
            push(`    ${String(g.idx).padStart(6)}    ${g.t.toFixed(2).padStart(10)} s   ${g.dt.toFixed(0).padStart(8)}`);
        }
        if (gaps.length > 50) push(`    … and ${gaps.length - 50} more`);
    }
    push("");

    // ── KLV PES PTS TIMING ────────────────────────────────────────
    // PES PTS is the synchronous-mode anchor on the same axis as video
    // PTS. If gaps appear here too, the camera really paused on the
    // PCR-locked clock; if they only appear in UnixTimeStamp, the camera
    // is fabricating wall-clock timestamps during sensor reconfiguration.
    push("KLV PES PTS AVAILABILITY");
    push(sectionBreak);
    const pesArr = stream.misb && stream.misb.pesPTSus;
    const pesIsArray = Array.isArray(pesArr);
    const pesLen = pesIsArray ? pesArr.length : 0;
    const pesNonNull = pesIsArray ? pesArr.filter(v => v !== null && v !== undefined).length : 0;
    // Surface sidecar fetch failures recorded by the deserialize loop. If
    // the sitch's loadedFilesMetadata advertised a sidecar URL but the
    // fetch failed, sync silently degrades to synthetic without anything
    // in the analysis that screams. Print *count* only, never URLs or
    // file IDs (URLs may contain origin/path identifying the source).
    const files = sitch?.files ?? null;
    if (files?.sidecarFailures > 0) {
        push(`  ⚠ PES SIDECAR FETCH FAILED for ${files.sidecarFailures} entries during sitch reload.`);
        push("    (Sync will fall back to synthetic timestamps; the file's pesPTSus will be missing.)");
        push("");
    }
    push(pad("hasRecordPTS():", String(stream.hasRecordPTS())));
    push(pad("misb.pesPTSus is Array:", String(pesIsArray)));
    push(pad("misb.pesPTSus length:", `${pesLen} (vs record count = ${len})`));
    push(pad("Non-null entries:", `${pesNonNull} / ${pesLen}`));
    // misb constructor name omitted — class names like "Array" or
    // "CTrackFileMISB" aren't identifying themselves but they don't
    // affect the timing diagnosis either, and keeping the report
    // tightly anonymous matters more.
    // What FileManager holds for this misb, for a file that is loaded in the
    // sitch: only structural booleans — never any filenames, keys, or
    // absolute PCR offsets.
    if (files?.error) {
        push(`  (FileManager probe failed: ${files.error})`);
    } else if (files?.match) {
        const e = files.match;
        push(pad("FileManager match:", "yes"));
        push(pad("Has .tsParentFilename:", e.tsParent ? "yes (TS-demuxed)" : "no"));
        push(pad("Has .pesEntries:", e.pesEntries !== null ? `yes (length ${e.pesEntries})` : "no"));
        push(pad("Has .videoFirstPESus:", e.videoFirstPES ? "yes" : "no"));
    } else if (files) {
        push("  (no FileManager entry refers to this misb)");
        if (files.klvEntries > 0) {
            push(pad("Loaded KLV/track entries:", `${files.klvEntries} total`));
        }
    }
    push("");

    let pesIntervals = null;
    let pesGaps = null;
    let pesSpanS = null;
    if (klvHasPES) {
        const pes = stream.misb.pesPTSus;
        pesSpanS = (pes[lastValid] - pes[firstValid]) / 1e6;
        pesIntervals = [];
        let pesMin = Infinity, pesMax = 0, pesSum = 0, pesCount = 0;
        for (let i = firstValid + 1; i <= lastValid; i++) {
            const dt = (pes[i] - pes[i - 1]) / 1000; // ms
            if (!isFinite(dt)) continue;
            pesIntervals.push({ idx: i, dt, t: (pes[i] - pes[firstValid]) / 1e6 });
            if (dt < pesMin) pesMin = dt;
            if (dt > pesMax) pesMax = dt;
            pesSum += dt;
            pesCount++;
        }
        const pesMean = pesCount > 0 ? pesSum / pesCount : 0;
        const pesSq = pesIntervals.reduce((a, x) => a + (x.dt - pesMean) * (x.dt - pesMean), 0);
        const pesStddev = pesCount > 0 ? Math.sqrt(pesSq / pesCount) : 0;
        const pesCv = pesMean > 0 ? pesStddev / pesMean : 0;

        push("KLV PES PTS TIMING");
        push(sectionBreak);
        push(pad("Records:", klvRecords));
        push(pad("Span:", fmtS(pesSpanS)));
        push(pad("Mean interval:", `${fmtMs(pesMean)} (= ${(1000 / pesMean).toFixed(4)} eff. fps)`));
        push(pad("Stddev:", fmtMs(pesStddev)));
        push(pad("Min interval:", fmtMs(pesMin)));
        push(pad("Max interval:", fmtMs(pesMax)));
        push(pad("Coeff. of variation:", `${fmtPct(pesCv)} ${pesCv > 0.05 ? "(FAIL: >5%)" : "(ok)"}`));
        if (videoSpanS !== null) {
            const pesVsVid = pesSpanS - videoSpanS;
            push(pad("Span vs Video:", `${pesVsVid >= 0 ? "+" : ""}${pesVsVid.toFixed(3)} s (PES − Video)`));
        }
        push(pad("Span vs UnixTime:", `${(pesSpanS - klvSpanS) >= 0 ? "+" : ""}${(pesSpanS - klvSpanS).toFixed(3)} s (PES − UTS)`));
        push("");

        const pesGapThresh = Math.max(100, pesMean * 3);
        pesGaps = pesIntervals.filter(g => g.dt > pesGapThresh);
        push(`KLV PES PTS GAPS (intervals > ${pesGapThresh.toFixed(0)} ms)`);
        push(sectionBreak);
        if (pesGaps.length === 0) {
            push("  None — PES PTS stream is contiguous on the PCR clock.");
            if (hasRealGaps || highCv) {
                push("  Tag 2 has gaps or scatter here and PES PTS does not, so the difference");
                push("  is in the tag 2 values, not in when the records were sent.");
            }
        } else {
            const pesGapSum = pesGaps.reduce((a, g) => a + (g.dt - pesMean), 0);
            push(`  ${pesGaps.length} gaps detected, ${(pesGapSum / 1000).toFixed(2)} s of "missing" emissions:`);
            push("");
            push("    record    pes-time      gap (ms)");
            push("    ──────    ──────────    ────────");
            for (const g of pesGaps.slice(0, 50)) {
                push(`    ${String(g.idx).padStart(6)}    ${g.t.toFixed(2).padStart(10)} s   ${g.dt.toFixed(0).padStart(8)}`);
            }
            if (pesGaps.length > 50) push(`    … and ${pesGaps.length - 50} more`);
        }
        push("");
    }

    // ── GPS VELOCITY CONSISTENCY ───────────────────────────────────
    push("PLATFORM/SENSOR GPS VELOCITY CONSISTENCY");
    push(sectionBreak);
    try {
        const velReport = analyzeGpsVelocity(stream, firstValid, lastValid, klvIntervalMean);
        for (const line of velReport) push(line);
    } catch (e) {
        push(`  (velocity analysis failed: ${e.message})`);
    }
    push("");

    // ── DUPLICATE/REVERSE TIMESTAMPS ───────────────────────────────
    const dupes = [];
    for (let i = firstValid + 1; i <= lastValid; i++) {
        if (!stream.isValid(i) || !stream.isValid(i - 1)) continue;
        const dt = stream.getTime(i) - stream.getTime(i - 1);
        if (dt <= 0) {
            dupes.push({
                idx: i,
                dt,
                t: (stream.getTime(i) - stream.getTime(firstValid)) / 1000,
            });
        }
    }
    push("DUPLICATE / REVERSED TIMESTAMPS");
    push(sectionBreak);
    if (dupes.length === 0) {
        push("  None — every KLV record's timestamp is greater than the previous.");
    } else if (heldValues && dupes.every(d => d.dt === 0)) {
        push(`  ${dupes.length} repeated times, the held values in SUMMARY. No reversed times.`);
    } else {
        push(`  ${dupes.length} record${dupes.length === 1 ? "" : "s"} with dt ≤ 0 (timestamp not strictly increasing):`);
        push("");
        push("    record    klv-time      dt (ms)");
        for (const d of dupes.slice(0, 30)) {
            push(`    ${String(d.idx).padStart(6)}    ${d.t.toFixed(2).padStart(10)} s   ${d.dt.toFixed(0).padStart(7)}`);
        }
        if (dupes.length > 30) push(`    … and ${dupes.length - 30} more`);
        push("");
        push("  A repeated time can be a held value or a record sent twice, and this");
        push("  report cannot say which. A reversed time is out of order, and the");
        push("  lookup by time can't handle that cleanly.");
        if (hasRealGaps) push("  Compare these with the gaps above.");
    }
    push("");

    // ── FIELD COVERAGE (per-tag presence over the stream) ─────────
    // Diagnoses cases like "angles look correct but the platform
    // marker stops moving 40% of the way through" — that pattern
    // means the platform-position tags are populated only in part
    // of the stream while the angle/corner-point tags are present
    // throughout, so the position track ends at its last valid
    // record while the angles continue. Per-tag presence stats
    // make this immediately visible without browser debugging.
    push("FIELD COVERAGE (key navigation tags)");
    push(sectionBreak);
    try {
        const coverage = analyzeFieldCoverage(stream, firstValid, lastValid);
        for (const line of coverage) push(line);
    } catch (e) {
        push(`  (field coverage analysis failed: ${e.message})`);
    }
    push("");

    // ── EVENT CORRELATIONS WITH KLV GAPS ──────────────────────────
    push("EVENT CORRELATIONS WITH KLV GAPS");
    push(sectionBreak);
    try {
        const corrReport = analyzeGapCorrelations(stream, gaps);
        for (const line of corrReport) push(line);
    } catch (e) {
        push(`  (correlation analysis failed: ${e.message})`);
    }
    push("");

    // ── NOTES ──────────────────────────────────────────────────────
    // Observations only. The report does not propose corrections: it cannot
    // tell a clock-rate error from a gap-induced span difference.
    push("NOTES");
    push(sectionBreak);
    if (cfrVideo && uniformKlv && Math.abs(spanDiff || 0) < 0.5) {
        push("  Nothing to add on this stream's intervals.");
    } else {
        if (hasRealGaps) {
            push("  • KLV stream has gap discontinuities. Track positions during gap");
            push("    periods will show linearly-interpolated values between bracketing");
            push("    records. No automatic correction is appropriate.");
        }
        if (highCv && !hasRealGaps && klvHasPES) {
            push(`  • UnixTimeStamp interval scatter is high${pesClean ? " but PES PTS is uniform" : ""}.`);
            push("    Tracks pair by PES PTS, so the UTS scatter doesn't affect display.");
        }
        if (highCv && !hasRealGaps && !klvHasPES) {
            push("  • UnixTimeStamp interval scatter is high and no PES PTS is");
            push("    available. Tracks pair by UTS lookup; per-record pairing carries");
            push("    the scatter as its uncertainty. Magnitude is typically below");
            push("    the visual-sync threshold.");
        }
        if (cfrVideo && Math.abs(spanDiff || 0) > 0.5 && !hasRealGaps && !highCv) {
            push("  • Span mismatch with uniform KLV. This report cannot say why.");
        }
        if (hasPTS && !cfrVideo) {
            push("  • Variable-rate video. Use video PTS for frame timing rather");
            push("    than relying on Sit.fps. (Sitrec does this automatically when");
            push("    framePTSus is real.)");
        }
    }

    return lines.join("\n");
}

// Per-tag presence histogram for the navigation-relevant subset of
// MISB fields. For each tag we report: count of populated records,
// coverage % of the stream, the first and last record where the tag
// is populated, and a coverage *shape* classification:
//   FULL         — populated in ≥99% of records (incl. trailing/leading gaps ≤1%)
//   EARLY-ONLY   — present from start, drops out, never resumes (last < 95% of stream)
//   LATE-ONLY    — starts late, present through end (first > 5% of stream)
//   GAP-MIDDLE   — present at both ends but missing some middle range
//   SPARSE       — populated in <50% of records, scattered
//   ABSENT       — never populated
// The "EARLY-ONLY" classification specifically catches the
// "platform marker stops moving partway through" symptom: tags
// 13/14/15 (Sensor Lat/Lon/Alt) populated only for part of the
// stream while corner-point and angle tags are populated
// throughout. Knowing the cutoff record index/time tells you
// exactly where the platform GPS data ran out.
function analyzeFieldCoverage(stream, firstValid, lastValid) {
    const lines = [];
    if (!stream.misb || stream.misb.length === 0) {
        lines.push("  No MISB data.");
        return lines;
    }

    // Curated set of tags whose presence/absence directly affects
    // visible track rendering. Group labels mirror the user's
    // mental model (platform vs sensor pointing vs corners).
    const groups = [
        ["Platform position",  [13, 14, 15]],          // Sensor Lat/Lon/Alt
        ["Platform attitude",  [5, 6, 7]],             // Heading/Pitch/Roll
        ["Sensor pointing",    [16, 17, 18, 19, 20]],  // HFOV/VFOV/Az/El/Roll
        ["Frame center",       [23, 24, 25]],          // FC Lat/Lon/Elev
        ["Corner points (Full)", [82, 83, 84, 85, 86, 87, 88, 89]],
        ["Corner offsets",     [26, 27, 28, 29, 30, 31, 32, 33]],
        ["Slant/Target",       [21, 22, 40, 41, 42]],
    ];

    const indexToName = {};
    for (const k in MISB) {
        // Prefer the first name we see for each numeric tag; the
        // MISB constants have a couple of aliases (TrackID==59 vs
        // PlatformCallSign), and we want the canonical one.
        if (indexToName[MISB[k]] === undefined) indexToName[MISB[k]] = k;
    }

    const N = lastValid - firstValid + 1;

    const isPopulated = (v) => v !== null && v !== undefined && v !== "";

    const classify = (count, firstIdx, lastIdx) => {
        if (count === 0) return "ABSENT";
        const cov = count / N;
        const firstFrac = (firstIdx - firstValid) / Math.max(1, N - 1);
        const lastFrac = (lastIdx - firstValid) / Math.max(1, N - 1);
        if (cov >= 0.99) return "FULL";
        if (firstFrac <= 0.05 && lastFrac < 0.95) return "EARLY-ONLY";
        if (firstFrac > 0.05 && lastFrac >= 0.95) return "LATE-ONLY";
        if (cov >= 0.5 && firstFrac <= 0.05 && lastFrac >= 0.95) return "GAP-MIDDLE";
        if (cov < 0.5) return "SPARSE";
        return "PARTIAL";
    };

    // Time-of-record helper: PES PTS first if available, else
    // UnixTimeStamp delta from firstValid. We want the user-facing
    // time not raw record index.
    const hasPES = stream.hasRecordPTS();
    const pesArr = stream.misb && stream.misb.pesPTSus;
    const timeOfIdx = (i) => {
        if (hasPES && Array.isArray(pesArr) && pesArr[i] != null && pesArr[firstValid] != null) {
            return (pesArr[i] - pesArr[firstValid]) / 1e6;
        }
        return (stream.getTime(i) - stream.getTime(firstValid)) / 1000;
    };

    lines.push(`  Analyzed window: records ${firstValid}–${lastValid} (${N} records)`);
    lines.push(`  Time anchor: ${hasPES ? "PES PTS" : "UnixTimeStamp"}`);
    lines.push("");
    lines.push("    tag  name                              count    cov%  first→last (s)         shape");
    lines.push("    ───  ────────────────────────────────  ───────  ────  ─────────────────────  ───────────");

    const flagged = [];
    for (const [groupLabel, tags] of groups) {
        lines.push(`  [${groupLabel}]`);
        for (const tag of tags) {
            let count = 0;
            let firstIdx = -1;
            let lastIdx = -1;
            for (let i = firstValid; i <= lastValid; i++) {
                const row = stream.misb[i];
                if (!row) continue;
                if (isPopulated(row[tag])) {
                    count++;
                    if (firstIdx < 0) firstIdx = i;
                    lastIdx = i;
                }
            }
            const cov = count / N;
            const shape = classify(count, firstIdx, lastIdx);
            const name = (indexToName[tag] || `Tag${tag}`).slice(0, 32);
            if (count === 0) {
                lines.push(`    ${String(tag).padStart(3)}  ${name.padEnd(32)}  ${String(count).padStart(7)}  ${"  -".padStart(4)}  ${"-".padStart(21)}  ${shape}`);
            } else {
                const tFirst = timeOfIdx(firstIdx);
                const tLast = timeOfIdx(lastIdx);
                const range = `${tFirst.toFixed(1).padStart(7)} → ${tLast.toFixed(1).padStart(7)}`;
                lines.push(`    ${String(tag).padStart(3)}  ${name.padEnd(32)}  ${String(count).padStart(7)}  ${(cov * 100).toFixed(1).padStart(4)}  ${range}  ${shape}`);
            }
            if (shape === "EARLY-ONLY" || shape === "LATE-ONLY" || shape === "GAP-MIDDLE" || (shape === "SPARSE" && count > 0)) {
                flagged.push({ tag, name, shape, count, cov, firstIdx, lastIdx, tFirst: timeOfIdx(firstIdx), tLast: timeOfIdx(lastIdx) });
            }
        }
    }

    if (flagged.length > 0) {
        lines.push("");
        lines.push("  Flagged coverage anomalies:");
        for (const f of flagged) {
            if (f.shape === "EARLY-ONLY") {
                lines.push(`  • ${f.name} (tag ${f.tag}): present only in first ${(f.cov * 100).toFixed(1)}% of stream — ends at record ${f.lastIdx} (t=${f.tLast.toFixed(1)}s).`);
                lines.push("    The track using this tag will stop updating at that point while");
                lines.push("    other tracks (using continuously-populated tags) keep moving.");
            } else if (f.shape === "LATE-ONLY") {
                lines.push(`  • ${f.name} (tag ${f.tag}): doesn't start until record ${f.firstIdx} (t=${f.tFirst.toFixed(1)}s).`);
            } else if (f.shape === "GAP-MIDDLE") {
                lines.push(`  • ${f.name} (tag ${f.tag}): missing in middle of stream — coverage ${(f.cov * 100).toFixed(1)}%.`);
            } else if (f.shape === "SPARSE") {
                lines.push(`  • ${f.name} (tag ${f.tag}): sparse — only ${f.count} records (${(f.cov * 100).toFixed(1)}%).`);
            }
        }
    }

    // ── Stuck-value detection ──────────────────────────────────────
    // Distinct from coverage: a tag can be 100% populated yet still
    // be useless if its value freezes at a constant for a long run.
    // The classic GPS-loss pattern is "encoder keeps emitting but
    // pads with the last valid lat/lon" — coverage stays FULL, the
    // track marker visibly stops moving, and Sitrec interpolates
    // nothing because consecutive records carry the same value.
    // We scan the platform-position triple (13/14/15) and frame-
    // center triple (23/24/25) for runs where ALL three components
    // hold within a tight epsilon for many consecutive records.
    const stuckGroups = [
        ["Platform position", [13, 14, 15], [1e-7, 1e-7, 0.5]],   // ~1 cm lat/lon, 50 cm alt
        ["Frame center",      [23, 24, 25], [1e-7, 1e-7, 0.5]],
    ];

    const stuckRuns = [];
    // A run is "interesting" if it lasts at least 1 second OR
    // 1% of the stream (whichever is larger). Below that we'd be
    // surfacing every momentary stationary hover.
    const minRunRecords = Math.max(30, Math.floor(N * 0.01));

    for (const [groupLabel, tags, eps] of stuckGroups) {
        let runStart = -1;
        let runLen = 0;
        const finalize = (endIdx) => {
            if (runStart >= 0 && runLen >= minRunRecords) {
                const refRow = stream.misb[runStart];
                const v = tags.map(t => refRow ? refRow[t] : null);
                stuckRuns.push({
                    groupLabel,
                    tags,
                    startIdx: runStart,
                    endIdx,
                    len: runLen,
                    tStart: timeOfIdx(runStart),
                    tEnd: timeOfIdx(endIdx),
                    values: v,
                });
            }
            runStart = -1;
            runLen = 0;
        };
        for (let i = firstValid + 1; i <= lastValid; i++) {
            const cur = stream.misb[i];
            const prev = stream.misb[i - 1];
            if (!cur || !prev) { finalize(i - 1); continue; }
            let stuck = true;
            for (let k = 0; k < tags.length; k++) {
                const a = prev[tags[k]];
                const b = cur[tags[k]];
                if (a == null || b == null) { stuck = false; break; }
                if (Math.abs(Number(b) - Number(a)) > eps[k]) { stuck = false; break; }
            }
            if (stuck) {
                if (runStart < 0) {
                    runStart = i - 1;
                    runLen = 2;
                } else {
                    runLen++;
                }
            } else {
                finalize(i - 1);
            }
        }
        finalize(lastValid);
    }

    if (stuckRuns.length > 0) {
        lines.push("");
        lines.push("  Stuck-value runs (coverage is FULL but the value is frozen):");
        for (const r of stuckRuns) {
            const dur = r.tEnd - r.tStart;
            lines.push(`  • ${r.groupLabel}: frozen for ${r.len} records (${dur.toFixed(1)}s) starting at record ${r.startIdx} (t=${r.tStart.toFixed(1)}s).`);
            lines.push(`      Frozen until record ${r.endIdx} (t=${r.tEnd.toFixed(1)}s).`);
        }
        lines.push("");
        lines.push("  Frozen runs typically mean the encoder lost its GPS / nav source");
        lines.push("  and is padding records with the last-known value to keep the");
        lines.push("  KLV stream's structural cadence intact. The track will visibly");
        lines.push("  stop moving even though records keep arriving and the angle");
        lines.push("  tags (which come from a different sensor — usually the IMU)");
        lines.push("  continue updating normally.");
    } else {
        // Only mention the absence if we actually had populated data
        // to look at — silent pass otherwise.
        const anyChecked = stuckGroups.some(([_, tags]) =>
            stream.misb[firstValid] && tags.every(t => stream.misb[firstValid][t] != null));
        if (anyChecked) {
            lines.push("");
            lines.push("  ✓ No stuck-value runs detected in platform position or frame center.");
        }
    }

    // ── Stationary-period detection (motion-based, not value-based) ─
    // Looser cousin of the bit-frozen detector above. Catches the
    // case where the platform value isn't bit-identical between
    // records (e.g. GPS-noise dithering, last-fix-with-low-bit
    // jitter, encoder applying a microscopic velocity model to a
    // dead source) but the platform clearly isn't moving — total
    // displacement over many seconds stays inside a tight envelope.
    //
    // A real flying platform that's holding a tight orbit will move
    // tens to hundreds of meters per second; a platform that's
    // genuinely stopped reads inside the GPS noise floor (~5–15 m
    // horizontal, larger vertical). 25 m radius over a 5-second
    // window distinguishes the two cleanly while leaving GPS
    // jitter alone.
    const haversineM = (lat1, lon1, lat2, lon2) => {
        const R = 6371000;
        const toRad = Math.PI / 180;
        const dLat = (lat2 - lat1) * toRad;
        const dLon = (lon2 - lon1) * toRad;
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(a));
    };

    const stationaryThresholdM = 25;
    const minStationarySeconds = 5;

    // Walk forward; for each starting record where the platform
    // position is populated, find the longest run from that point
    // where every subsequent record's position is within
    // stationaryThresholdM of the run's anchor. Then jump past it.
    const stationaryRuns = [];
    {
        let i = firstValid;
        while (i <= lastValid) {
            const anchor = stream.misb[i];
            if (!anchor || anchor[13] == null || anchor[14] == null) { i++; continue; }
            const aLat = Number(anchor[13]);
            const aLon = Number(anchor[14]);
            let j = i + 1;
            let maxDist = 0;
            while (j <= lastValid) {
                const r = stream.misb[j];
                if (!r || r[13] == null || r[14] == null) break;
                const d = haversineM(aLat, aLon, Number(r[13]), Number(r[14]));
                if (d > stationaryThresholdM) break;
                if (d > maxDist) maxDist = d;
                j++;
            }
            const tStart = timeOfIdx(i);
            const tEnd = timeOfIdx(j - 1);
            const dur = tEnd - tStart;
            if (dur >= minStationarySeconds && (j - i) >= 30) {
                stationaryRuns.push({
                    startIdx: i,
                    endIdx: j - 1,
                    len: j - i,
                    tStart, tEnd, dur,
                    anchorLat: aLat,
                    anchorLon: aLon,
                    maxDist,
                });
                // Jump forward past this run so a 30-min stationary
                // hold doesn't generate hundreds of overlapping
                // sub-runs as the anchor advances by 1.
                i = j;
            } else {
                i++;
            }
        }
    }

    if (stationaryRuns.length > 0) {
        lines.push("");
        lines.push("  Stationary periods (platform stays within 25 m over multi-second window):");
        for (const r of stationaryRuns) {
            lines.push(`  • Stopped for ${r.dur.toFixed(1)}s (${r.len} records) starting at record ${r.startIdx} (t=${r.tStart.toFixed(1)}s).`);
            lines.push(`      Max wander in window: ${r.maxDist.toFixed(1)} m. Resumes / ends at record ${r.endIdx} (t=${r.tEnd.toFixed(1)}s).`);
        }
        lines.push("");
        lines.push("  A flying platform that goes stationary for several seconds is");
        lines.push("  unusual unless landed or in a tight hover. Combined with full");
        lines.push("  tag coverage and no bit-frozen run, this typically means the");
        lines.push("  encoder is applying micro-jitter to a dead GPS feed — the");
        lines.push("  values change every record but the platform isn't actually");
        lines.push("  moving in the world. The reported position usually fixates");
        lines.push("  near the platform's last known fix or a configured home base.");
    }

    // ── Position-spread health check (no coordinates emitted) ──────
    // Reports the *extent* of platform motion across the stream as a
    // bounding-box span in metres, and flags two failure modes:
    //   1. extent > 5° (~550 km) → likely sign/offset/decode bug
    //      or a stream that splices multiple flights
    //   2. extent ~0 with all positions near the equator → tags
    //      being decoded with the wrong scaling factor or the
    //      source is filling lat/lon with zero/null
    // We deliberately do NOT print actual coordinates: this report
    // gets pasted into bug threads and the file's location is
    // identifying information that shouldn't be in shared logs.
    // Spread alone is enough to spot decode bugs.
    let minLat = Infinity, maxLat = -Infinity;
    let minLon = Infinity, maxLon = -Infinity;
    let minAlt = Infinity, maxAlt = -Infinity;
    let popCount = 0;
    for (let i = firstValid; i <= lastValid; i++) {
        const row = stream.misb[i];
        if (!row) continue;
        const lat = Number(row[13]);
        const lon = Number(row[14]);
        const alt = Number(row[15]);
        if (isFinite(lat) && isFinite(lon)) {
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lon < minLon) minLon = lon;
            if (lon > maxLon) maxLon = lon;
            if (isFinite(alt)) {
                if (alt < minAlt) minAlt = alt;
                if (alt > maxAlt) maxAlt = alt;
            }
            popCount++;
        }
    }
    if (popCount > 0) {
        lines.push("");
        const latSpan = maxLat - minLat;
        const lonSpan = maxLon - minLon;
        const altSpan = (isFinite(minAlt) && isFinite(maxAlt)) ? (maxAlt - minAlt) : null;
        const midLat = (minLat + maxLat) / 2;
        const latM = latSpan * 111000;
        const lonM = lonSpan * 111000 * Math.cos(midLat * Math.PI / 180);
        lines.push(`  Platform position spread (over ${popCount} records):`);
        lines.push(`    latitude  span: ≈ ${latM.toFixed(0)} m`);
        lines.push(`    longitude span: ≈ ${lonM.toFixed(0)} m`);
        if (altSpan !== null) {
            lines.push(`    altitude  span: ${altSpan.toFixed(1)} m`);
        }
        if (latSpan > 5 || lonSpan > 5) {
            lines.push("    ⚠ Spread > 5° — suspect a sign/offset bug in one of");
            lines.push("      the lat or lon values, or a stream that splices multiple");
            lines.push("      flights together.");
        }
        if (Math.abs(minLat) < 0.01 && Math.abs(maxLat) < 0.01 && Math.abs(minLon) < 0.01 && Math.abs(maxLon) < 0.01) {
            lines.push("    ⚠ All positions cluster near (0,0) — the platform is");
            lines.push("      either being parsed with the wrong scaling factor or");
            lines.push("      the source is filling the tags with zero/null.");
        }
    }

    return lines;
}

// For each KLV gap, look at which other MISB fields are transitioning
// (becoming defined, becoming undefined, or changing significantly) at
// the boundary. Fields that transition at most/all gaps are correlated
// with whatever is causing the gap. Useful for diagnosing sensor-mode
// events (laser rangefinder firing, designator activation, target lock
// changes) that produce telemetry hiccups.
function analyzeGapCorrelations(stream, gaps) {
    const lines = [];
    if (!gaps || gaps.length === 0) {
        lines.push("  No gaps to analyze.");
        return lines;
    }

    // Build index → field-name lookup from the MISB constants.
    const indexToName = {};
    for (const k in MISB) indexToName[MISB[k]] = k;

    // Fields that are *expected* to change between every consecutive
    // record by construction, and so carry no signal about gap events:
    // - Checksum: structural, recomputed per record
    // - UnixTimeStamp: by definition increments every record
    // - PlatformHeadingAngle / PitchAngle / RollAngle and their (Full)
    //   variants at sub-degree noise levels — these fluctuate at every
    //   record from the IMU. They could be informative when they make
    //   *large* moves, so we don't drop them entirely; we raise their
    //   change threshold instead (handled in `transition`).
    const noiseFields = new Set(["Checksum", "UnixTimeStamp"]);
    const continuousNoiseFields = new Set([
        "PlatformHeadingAngle", "PlatformPitchAngle", "PlatformRollAngle",
        "PlatformPitchAngleFull", "PlatformRollAngleFull",
        "SensorRelativeAzimuthAngle", "SensorRelativeElevationAngle", "SensorRelativeRollAngle",
        "SensorLatitude", "SensorLongitude", "SensorTrueAltitude",
        "FrameCenterLatitude", "FrameCenterLongitude", "FrameCenterElevation",
    ]);

    // Fields known to be associated with active sensor / laser / target
    // operations — flagged with extra severity in the output. Any field
    // whose name contains one of these substrings is treated as
    // "interesting" regardless of how many gaps it correlates with.
    const interestingPatterns = [
        "Laser", "Slant", "Target", "Range", "Weapon",
        "OperationalMode", "ImageSourceSensor", "SensorFieldOfViewName",
        "FrameCenter",  // re-aims when laser-ranging changes target
        "UASLDSStatus",
    ];
    const isInteresting = (name) => interestingPatterns.some(p => name.toLowerCase().includes(p.toLowerCase()));

    // Detect a "transition" between two records' values for a field.
    // Returns a description string or null if no transition.
    const transition = (before, after) => {
        const bDefined = before !== null && before !== undefined && before !== "";
        const aDefined = after !== null && after !== undefined && after !== "";
        if (!bDefined && !aDefined) return null;
        if (!bDefined && aDefined) return `(none) → ${formatVal(after)}`;
        if (bDefined && !aDefined) return `${formatVal(before)} → (none)`;
        // Both defined — only flag if numerically different by > 5 % or
        // for non-numeric values, only flag actual string changes.
        const bn = Number(before), an = Number(after);
        if (isFinite(bn) && isFinite(an)) {
            if (bn === an) return null;
            const denom = Math.max(Math.abs(bn), Math.abs(an), 1e-6);
            if (Math.abs(an - bn) / denom < 0.05) return null;
            return `${formatVal(before)} → ${formatVal(after)}`;
        }
        if (String(before) === String(after)) return null;
        return `${formatVal(before)} → ${formatVal(after)}`;
    };

    function formatVal(v) {
        if (v === null || v === undefined) return "(none)";
        if (typeof v === "object") return "(complex)";
        const n = Number(v);
        if (isFinite(n)) {
            if (Math.abs(n) >= 1000 || Math.abs(n) < 0.01 && n !== 0) return n.toExponential(3);
            return n.toFixed(Math.abs(n) >= 100 ? 1 : 3);
        }
        return "(text)";
    }

    // This part of the report is anonymous, so a value prints only if it cannot
    // name a place, a time, a platform or a mission. This is a list of what may
    // print, so a field that is not on it says only how it changed. Enums and bit
    // fields are on it because their values come from the standard, not the stream.
    const printsValue = (f, name) => {
        const type = MISBValueDecoders[f]?.type;
        return type === "enum" || type === "bitfield" || /Angle|FieldofView|[Ss]peed|SlantRange/.test(name);
    };
    const changeWithoutValue = (before, after) => {
        const isSet = v => v !== null && v !== undefined && v !== "";
        if (isSet(before) && isSet(after)) return "changed";
        return isSet(after) ? "appeared" : "gone";
    };

    // Tally transitions per field across all gaps.
    const fieldHits = new Map();   // index → { name, count, examples: [] }

    // Per-gap detail accumulator.
    const perGap = [];

    for (const gap of gaps) {
        const before = stream.misb[gap.idx - 1];
        const after = stream.misb[gap.idx];
        if (!before || !after) continue;

        const transitions = [];
        for (let f = 0; f < before.length && f < after.length; f++) {
            const name = indexToName[f] || `Tag ${f}`;
            // Skip fields that change every record by construction.
            if (noiseFields.has(name)) continue;

            // Try the decoded-transition path first — for bitfields
            // and enums (GenericFlagData, SensorFieldofViewName,
            // OperationalMode, …) this surfaces the human-readable
            // bit/value names instead of opaque integers.
            let desc;
            if (MISBValueDecoders[f]) {
                desc = decodeMISBTransition(f, before[f], after[f]);
                if (!desc) continue;  // decoded but no actual change
            } else if (continuousNoiseFields.has(name)) {
                // For fields that fluctuate continuously from sensor/IMU
                // noise, only count *large* movements (10° for angles,
                // 0.001° for lat/lon, 50 m for altitude). The default
                // 5 % threshold is too generous when the absolute value
                // is small or when the field is a heading near zero.
                const bn = Number(before[f]), an = Number(after[f]);
                if (!isFinite(bn) || !isFinite(an)) continue;
                const delta = Math.abs(an - bn);
                const threshold = name.endsWith("Latitude") || name.endsWith("Longitude")
                    ? 0.001
                    : name.endsWith("Altitude") || name.endsWith("Elevation")
                        ? 50
                        : 10;  // angle fields, in degrees
                if (delta < threshold) continue;
                desc = `${formatVal(before[f])} → ${formatVal(after[f])}`;
            } else {
                desc = transition(before[f], after[f]);
                if (!desc) continue;
            }
            if (!printsValue(f, name)) desc = changeWithoutValue(before[f], after[f]);
            transitions.push({ idx: f, name, desc });
            let entry = fieldHits.get(f);
            if (!entry) { entry = { name, count: 0, examples: [] }; fieldHits.set(f, entry); }
            entry.count++;
            if (entry.examples.length < 3) entry.examples.push({ gapTime: gap.t, desc });
        }
        perGap.push({ gap, transitions });
    }

    if (fieldHits.size === 0) {
        lines.push("  No field transitions detected at gap boundaries.");
        return lines;
    }

    // Sort by frequency, surface the most-correlated fields first.
    const sorted = [...fieldHits.values()].sort((a, b) => b.count - a.count);
    const total = gaps.length;

    lines.push(`  Examined ${total} gap${total !== 1 ? "s" : ""}; counted field transitions at each gap boundary.`);
    lines.push("");
    lines.push(`  ${"Field".padEnd(36)}${"Hits".padStart(10)}${"%".padStart(8)}${"  Note"}`);
    lines.push(`  ${"─".repeat(36)}${"─".repeat(10)}${"─".repeat(8)}  ${"─".repeat(8)}`);
    for (const f of sorted.slice(0, 25)) {
        const pct = (f.count / total) * 100;
        const sev = f.count === total ? "ALL"
                   : f.count >= total * 0.8 ? "HIGH"
                   : f.count >= total * 0.5 ? "MED"
                   : "LOW";
        const star = isInteresting(f.name) ? "★" : " ";
        lines.push(`  ${star} ${f.name.padEnd(34)}${String(f.count).padStart(10)}${pct.toFixed(0).padStart(7)}%  ${sev}`);
    }
    if (sorted.length > 25) lines.push(`  … and ${sorted.length - 25} more fields with at least one transition`);
    lines.push("");
    lines.push("  ★ = field associated with active sensor / laser / target operations");
    lines.push("");

    // Concrete examples — for the most-correlated interesting fields,
    // show what value transitioned at each gap. This is the "what was
    // the camera actually doing when the telemetry hiccupped" view.
    const interesting = sorted.filter(f => isInteresting(f.name) && f.count > 0).slice(0, 6);
    if (interesting.length > 0) {
        lines.push("  Top correlated sensor/laser fields — sample transitions:");
        lines.push("");
        for (const f of interesting) {
            lines.push(`    ${f.name}  (${f.count}/${total} gaps):`);
            for (const ex of f.examples) {
                lines.push(`      @ klv-time ${ex.gapTime.toFixed(2)} s:  ${ex.desc}`);
            }
            lines.push("");
        }
    }

    // Per-gap summary — for each gap, list the top transitions, with
    // interesting fields highlighted. Helps the analyst see whether the
    // pattern repeats with the same field combinations or varies.
    if (perGap.length <= 25) {
        lines.push("  Per-gap detail (transitions at each boundary):");
        lines.push("");
        for (const g of perGap) {
            const interestingHere = g.transitions.filter(t => isInteresting(t.name));
            const otherHere = g.transitions.filter(t => !isInteresting(t.name));
            lines.push(`    Gap @ record ${g.gap.idx} (klv-time ${g.gap.t.toFixed(2)} s, ${g.gap.dt.toFixed(0)} ms):`);
            if (g.transitions.length === 0) {
                lines.push("      (no field transitions detected)");
            } else {
                for (const t of interestingHere.slice(0, 6)) {
                    lines.push(`      ★ ${t.name}: ${t.desc}`);
                }
                for (const t of otherHere.slice(0, 6 - Math.min(interestingHere.length, 6))) {
                    lines.push(`        ${t.name}: ${t.desc}`);
                }
                const shown = Math.min(interestingHere.length, 6) + Math.max(0, 6 - interestingHere.length);
                if (g.transitions.length > shown) {
                    lines.push(`      … and ${g.transitions.length - shown} more`);
                }
            }
            lines.push("");
        }
    } else {
        lines.push(`  ${perGap.length} gaps total — per-gap detail suppressed (>25). Most-correlated fields shown above.`);
    }

    const topInteresting = interesting[0];
    if (topInteresting && topInteresting.count >= total * 0.5) {
        lines.push(`  ${topInteresting.name} changes at ${topInteresting.count} of ${total} gaps. That can be a`);
        lines.push("  shared cause or chance, and this report cannot say which.");
    }

    return lines;
}

// Compute great-circle distance between consecutive valid KLV records
// and divide by reported time delta. Returns text lines for the report.
// Catches "stamp jumps without position jumps" (timestamp wrong) and
// "position jumps without stamp jumps" (lat/lon glitch) — both signal
// data integrity issues.
function analyzeGpsVelocity(stream, firstValid, lastValid, klvMeanIntervalMs) {
    const lines = [];
    const samples = [];

    const R = 6371000;  // Earth radius (m)
    const toRad = (d) => d * Math.PI / 180;
    const haversine = (lat1, lon1, lat2, lon2) => {
        const dLat = toRad(lat2 - lat1);
        const dLon = toRad(lon2 - lon1);
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
    };

    let lastIdx = -1, lastLat = null, lastLon = null, lastAlt = null, lastT = null;
    let posValid = 0;
    for (let i = firstValid; i <= lastValid; i++) {
        if (!stream.isValid(i)) continue;
        const lat = stream.getLat(i);
        const lon = stream.getLon(i);
        if (lat === undefined || lon === undefined) continue;
        const latN = Number(lat), lonN = Number(lon);
        if (!isFinite(latN) || !isFinite(lonN) || (latN === 0 && lonN === 0)) continue;
        posValid++;
        const altRaw = stream.getAltMSL ? stream.getAltMSL(i) : null;
        const altN = altRaw !== null && altRaw !== undefined ? Number(altRaw) : null;
        const t = stream.getTime(i);
        if (lastT !== null) {
            const dt = (t - lastT) / 1000;
            if (dt > 0 && dt < 10) {  // skip across big gaps; not meaningful
                const horizM = haversine(lastLat, lastLon, latN, lonN);
                const vertM = (altN !== null && lastAlt !== null) ? Math.abs(altN - lastAlt) : 0;
                const distM = Math.hypot(horizM, vertM);
                samples.push({ i, dt, distM, vMps: distM / dt });
            }
        }
        lastIdx = i; lastLat = latN; lastLon = lonN; lastAlt = altN; lastT = t;
    }

    if (posValid < 10) {
        lines.push("  No usable Sensor lat/lon data — skipped.");
        return lines;
    }
    if (samples.length === 0) {
        lines.push(`  ${posValid} valid positions but no usable inter-record samples.`);
        return lines;
    }

    const vels = samples.map(s => s.vMps);
    const meanV = vels.reduce((a, b) => a + b, 0) / vels.length;
    const sortedV = [...vels].sort((a, b) => a - b);
    const median = sortedV[Math.floor(sortedV.length / 2)];
    const p95 = sortedV[Math.floor(sortedV.length * 0.95)];
    const maxV = sortedV[sortedV.length - 1];
    const sqV = vels.reduce((a, x) => a + (x - meanV) * (x - meanV), 0);
    const stddevV = Math.sqrt(sqV / vels.length);

    lines.push(`  Samples analyzed:   ${samples.length} inter-record steps`);
    lines.push(`  Median velocity:    ${median.toFixed(2)} m/s  (${(median * 3.6).toFixed(1)} km/h, ${(median * 1.944).toFixed(1)} kn)`);
    lines.push(`  Mean velocity:      ${meanV.toFixed(2)} m/s`);
    lines.push(`  Stddev:             ${stddevV.toFixed(2)} m/s`);
    lines.push(`  95th percentile:    ${p95.toFixed(2)} m/s`);
    lines.push(`  Max velocity:       ${maxV.toFixed(2)} m/s`);
    lines.push("");

    // Detect the "slow GPS source padded to fast KLV cadence"
    // pattern. Signature: a high fraction of inter-record steps
    // have ~0 displacement (held value) interleaved with periodic
    // "jump" steps where the encoder ingested a fresh fix. This
    // produces alarming-looking per-record velocities (each jump
    // covers the full inter-update distance in one KLV interval)
    // even though the platform's *true* velocity is moderate.
    // Without this section, the suspicious-velocity table flags
    // hundreds of normal-aircraft samples as "teleports".
    const zeroDistSamples = samples.filter(s => s.distM < 0.5);  // <0.5 m = quantization noise
    const zeroDistFrac = zeroDistSamples.length / samples.length;
    if (zeroDistFrac > 0.4) {
        // Estimate the real GPS update period: groups of held
        // records separated by jumps. Walk through samples and
        // measure intervals between non-zero-displacement steps.
        const jumpIntervals = [];
        let lastJumpI = null;
        for (const s of samples) {
            if (s.distM >= 0.5) {
                if (lastJumpI !== null) jumpIntervals.push(s.i - lastJumpI);
                lastJumpI = s.i;
            }
        }
        if (jumpIntervals.length >= 5) {
            const sortedJ = [...jumpIntervals].sort((a, b) => a - b);
            const medJump = sortedJ[Math.floor(sortedJ.length / 2)];
            const jumpDists = samples.filter(s => s.distM >= 0.5).map(s => s.distM);
            const sortedD = [...jumpDists].sort((a, b) => a - b);
            const medJumpDist = sortedD[Math.floor(sortedD.length / 2)];
            // Real GPS rate = KLV rate / records-per-jump
            const klvHz = klvMeanIntervalMs > 0 ? 1000 / klvMeanIntervalMs : null;
            const gpsHz = klvHz ? klvHz / medJump : null;
            const realVel = (medJumpDist / medJump) / (klvMeanIntervalMs / 1000);
            lines.push(`  ▣ Slow-GPS-padded-to-fast-KLV pattern detected:`);
            lines.push(`      ${(zeroDistFrac * 100).toFixed(1)}% of inter-record steps have ~0 m displacement.`);
            lines.push(`      Median jump every ${medJump} records → ~${gpsHz ? gpsHz.toFixed(1) : "?"} Hz GPS source padded to ~${klvHz ? klvHz.toFixed(1) : "?"} Hz KLV cadence.`);
            lines.push(`      Median jump distance: ${medJumpDist.toFixed(1)} m → real platform velocity ≈ ${realVel.toFixed(1)} m/s.`);
            lines.push(`      The per-record velocities below are inflated by ${medJump}×; the underlying motion is normal.`);
            lines.push("");
        }
    }

    // Flag samples that are >5× median AND > 500 m/s in absolute terms.
    // 500 m/s ≈ Mach 1.5 — well above any normal flying platform
    // (commercial aircraft cruise ~250 m/s, fighters in afterburner
    // ~600 m/s). The earlier 50 m/s threshold was too aggressive:
    // it flagged routine aircraft motion as suspicious. Real bad-
    // timestamp / teleport glitches are typically hundreds to
    // thousands of m/s and stand out clearly above 500.
    const threshold = Math.max(median * 5, 500);
    const suspicious = samples.filter(s => s.vMps > threshold);
    if (suspicious.length === 0) {
        lines.push("  ✓ No suspicious velocity spikes (no records with v > 5× median AND > 500 m/s).");
    } else {
        lines.push(`  ⚠ ${suspicious.length} suspicious velocity samples (v > ${threshold.toFixed(0)} m/s):`);
        lines.push("");
        lines.push("    record   dt (s)    dist (m)    velocity (m/s)");
        lines.push("    ──────   ──────    ────────    ──────────────");
        for (const s of suspicious.slice(0, 20)) {
            lines.push(`    ${String(s.i).padStart(6)}   ${s.dt.toFixed(3).padStart(6)}    ${s.distM.toFixed(1).padStart(8)}    ${s.vMps.toFixed(1).padStart(14)}`);
        }
        if (suspicious.length > 20) lines.push(`    … and ${suspicious.length - 20} more`);
        lines.push("");
        lines.push("  These usually indicate a bad timestamp (dt too small for the");
        lines.push("  distance covered) or a position glitch. Cross-reference these");
        lines.push("  records with the gap list above to see if they coincide.");
    }
    return lines;
}

// The whole report: FILE, STREAMS, TRACKS (a sitch only), then the analysis of one
// stream. streams: every KLV stream, with the derived tracks. Options:
//   videoPTSus      the frame PTS of the video, for the rows that compare with it
//   analyzed        {node, reason}: the stream to analyze, when the caller chooses it.
//                   Else it is the one that chooseAnalyzedStream gives.
//   platformStream  the stream of the platform track, for chooseAnalyzedStream
//   sitchStartMs    the sitch start time. Not given for a file that is only scanned.
//   tracksText      (hideNames, labels) => the text of the TRACKS section
//   analyze         stream => the text of its analysis
// Returns {text, fileHeader, plainHeader} for showTimingAnalysis: the dialog shows
// fileHeader before the text, or plainHeader when names are hidden.
export function buildTimingReport(streams, {
    videoPTSus = null,
    analyzed = null,
    platformStream = null,
    sitchStartMs = null,
    tracksText = () => "",
    analyze = stream => renderStreamAnalysis(stream, {videoPTSus}),
} = {}) {
    const misbs = streams.map(stream => stream.misb);
    // A derived track (Center, Target, Truth) is a part of a real stream. It is
    // not listed and not analyzed, unless there are only derived tracks.
    const realStreams = streams.filter(stream => stream.misb && !stream.misb.derivedTrack);
    const listed = realStreams.length > 0 ? realStreams : streams;
    const {node: analyzedStream, reason} = analyzed ?? chooseAnalyzedStream(listed, platformStream);

    // Stream names are from the container's ids: "KLV #0:3 [0x1002], sync". A node
    // id is not used, because it can hold a tail number.
    const labels = klvStreamLabels(misbs);
    const shown = streams
        .map((stream, index) => ({stream, label: labels[index]}))
        .filter(({stream}) => stream.misb && listed.includes(stream));

    // Both versions of the table use one timing result, so that the checkbox in the
    // dialog cannot change a number.
    const measured = shown.map(({stream}) => streamTiming(stream, videoPTSus));
    const onSitchClock = sitchStartMs === null ? []
        : streamsOnSitchClock(measured.map(timing => timing.firstTimeMs), sitchStartMs);
    const timing = measured.map((timed, index) => ({
        ...timed,
        analyzed: shown[index].stream === analyzedStream ? reason : null,
        onSitchClock: onSitchClock[index],
    }));
    const derivedCount = streams.length - shown.length;
    const streamsText = (hideNames) => {
        const lines = renderStreams(shown.map(({stream}) => stream.misb), shown.map(({label}) => label),
            {hideNames, timing, derivedCount});
        return lines.length > 0 ? lines.join("\n") + "\n\n" : "";
    };
    const fileLines = renderSourceFiles(misbs);
    const fileText = fileLines.length > 0 ? fileLines.join("\n") + "\n\n" : "";

    const prelude = `ANALYSIS OF ${labels[streams.indexOf(analyzedStream)]} (${reason})\n\n`;
    return {
        text: prelude + analyze(analyzedStream),
        fileHeader: fileText + streamsText(false) + tracksText(false, labels),
        plainHeader: streamsText(true) + tracksText(true, labels),
    };
}
