// The MISB Timing Analysis report of a file that is only scanned (File → File Analysis
// → Analyze Video FMV Data... → View). It must be the report of a file that is loaded in
// a sitch, built from the same TS facts.
import {encodePTS, mpegCRC, muxVideoKlv} from "../src/MISBTSMuxer";
import {encodeMISBLocalSet} from "../src/MISBEncoder";
import {TSParser} from "../src/TSParser";
import {scanTransportStreamForMetadata} from "../src/analysis/TSMetadataScanner";
import {allReportsText, analyzeVideoFileLike, displayOrderPTS} from "../src/analysis/AnalyzeVideoFile";

const FRAMES = 40;
const FRAME_90K = 3000;

const packet = (pid, payload, counter = 0) => {
    const b = Buffer.alloc(188, 255);
    b.set([0x47, 0x40 | pid >> 8, pid & 255, 0x10 | counter & 15]);
    b.set(payload, 4);
    return b;
};
const psi = (pid, data) => {
    const s = Buffer.from([...data, 0, 0, 0, 0]);
    s.writeUInt32BE(mpegCRC(s.subarray(0, -4)), s.length - 4);
    return packet(pid, [0, ...s]);
};

// A TS with one H.264 stream of FRAMES frames: a PAT, a PMT and one PES for each frame.
// order: the frame number of each PES, in the order of the file.
function videoOnly(order = Array.from({length: FRAMES}, (_, f) => f)) {
    return Buffer.concat([
        psi(0, [0, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xf0, 0]),
        psi(0x1000, [2, 0xb0, 18, 0, 1, 0xc1, 0, 0, 0xe1, 0, 0xf0, 0, 0x1b, 0xe1, 0, 0xf0, 0]),
        ...order.map((f, n) => packet(0x100,
            [0, 0, 1, 0xe0, 0, 0, 0x80, 0x80, 5, ...encodePTS(f * FRAME_90K), 0, 0, 0, 1, 9, 0xf0], n)),
    ]);
}

// One record for each frame, with a time, a position and an altitude.
function klvRecords() {
    return Array.from({length: FRAMES}, (_, f) => ({
        klv: encodeMISBLocalSet({2: 1500000000000000 + Math.round(f * 1e6 / 30), 13: 37 + f * 1e-5, 14: -120, 15: 3000}),
    }));
}

const transportStream = () => muxVideoKlv(videoOnly(), klvRecords());
const arrayBufferOf = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

beforeAll(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterAll(() => jest.restoreAllMocks());

test("the scan and the loader read the same TS facts", async () => {
    const ts = transportStream();
    const loaded = await TSParser.extractTSStreamsAsync(arrayBufferOf(ts));
    const loadedKlv = loaded.find(stream => stream.type === "klv");
    const scan = await scanTransportStreamForMetadata(ts);
    const scanned = scan.metadataStreams[0];

    expect(scanned.pid).toBe(loadedKlv.pid);
    expect(scanned.index).toBe(loadedKlv.index);
    expect(scanned.stream_type).toBe(loadedKlv.stream_type);
    expect({
        pesStreamIds: scanned.pesStreamIds,
        pmtName: scanned.pmtName,
        continuityErrors: scanned.continuityErrors,
    }).toEqual({
        pesStreamIds: loadedKlv.tsIds.pesStreamIds,
        pmtName: loadedKlv.tsIds.pmtName,
        continuityErrors: loadedKlv.tsIds.continuityErrors,
    });
    expect(scanned.pesStreamIds.length).toBeGreaterThan(0);

    const others = scan.streams.filter(stream => stream.pid !== scanned.pid).map(stream => ({
        pid: stream.pid,
        codec: stream.codec_name,
        streamType: stream.stream_type,
        name: stream.pmtName,
        packets: stream.packets,
        bytes: stream.totalPayloadBytes,
    }));
    expect(others).toEqual(loadedKlv.tsIds.otherStreams);
    expect(others[0].packets).toBe(FRAMES);
});

test("a scanned TS file gets the report of a loaded file, without the sitch parts", async () => {
    const result = await analyzeVideoFileLike(transportStream(), {name: "clip.ts", includeReport: true});
    const {text, fileHeader, plainHeader} = result.report;

    expect(fileHeader).toMatch(/^FILE: clip\.ts \(/);
    for (const part of ["STREAMS", "In the TS file", "PES stream_id", "TS continuity errors", "OTHER STREAMS IN THE TS",
        "Frames paired to a record"]) {
        expect(fileHeader).toContain(part);
    }
    expect(plainHeader).not.toContain("clip.ts");
    expect(plainHeader).toContain("STREAMS");

    expect(text).toMatch(/^ANALYSIS OF KLV #0:1 \[0x[0-9a-f]+\], sync \(only stream\)/);
    for (const part of ["=== Sitrec MISB Timing Analysis ===", "SUMMARY", "FLAGS", "VIDEO TIMING", "KLV TIMING",
        "KLV PES PTS AVAILABILITY"]) {
        expect(text).toContain(part);
    }
    expect(text).toContain(`Video frames:      ${FRAMES}`);
    expect(text).toContain(`KLV records:       ${FRAMES}`);

    // A scanned file has no sitch: no tracks, no sitch frame rate, no frame patching,
    // no loaded-file facts and no sitch clock.
    for (const part of ["TRACKS", "Sitch time on this clock"]) expect(fileHeader).not.toContain(part);
    for (const part of ["Sit.fps", "Frame patching", "FileManager"]) expect(text).not.toContain(part);
});

test("the flags of the report are the flags behind the table's verdict", async () => {
    const result = await analyzeVideoFileLike(transportStream(), {name: "clip.ts", includeReport: true});
    const flags = result.selectedAnalysis.analysis.flags;
    const section = result.report.text.split("FLAGS\n")[1].split("\n\n")[0];
    const lines = section.split("\n").slice(1);
    expect(lines).toEqual(flags.length === 0 ? ["  None"] : flags.map(flag => `  [${flag.severity}] ${flag.message}`));
});

test("a scan makes no report and keeps no records unless the caller asks", async () => {
    const result = await analyzeVideoFileLike(transportStream(), {name: "clip.ts"});
    expect(result.report).toBeNull();
    expect(result.analyses[0].misb).toBeNull();
    const kept = await analyzeVideoFileLike(transportStream(), {name: "clip.ts", includeMisb: true});
    expect(kept.analyses[0].misb).toHaveLength(FRAMES);
    expect(kept.analyses[0].misb.klvPid).toBe(kept.analyses[0].pid);
});

test("a KLV file with no TS gets the report with no TS section", async () => {
    const klv = Buffer.concat(klvRecords().map(record => Buffer.from(record.klv)));
    const result = await analyzeVideoFileLike(klv, {name: "clip.klv", includeReport: true});
    const {text, fileHeader} = result.report;
    expect(fileHeader).toMatch(/^FILE: clip\.klv \(/);
    expect(fileHeader).not.toContain("In the TS file");
    expect(text).toMatch(/^ANALYSIS OF MISB file \(only stream\)/);
    expect(text).toContain("This file has no video frame times");
    expect(text).toContain(`KLV records:       ${FRAMES}`);
});

// Export Reports writes the reports of many files with one click, and it has no
// "Show Filename and Names" choice. So it must not write the names in the metadata.
test("Export Reports puts each report under its path, with the names hidden", async () => {
    const named = Array.from({length: FRAMES}, (_, f) => ({
        klv: encodeMISBLocalSet({2: 1500000000000000 + Math.round(f * 1e6 / 30), 3: "MISSION-77", 4: "N123TAIL",
            13: 37 + f * 1e-5, 14: -120, 15: 3000}),
    }));
    const ts = muxVideoKlv(videoOnly(), named);
    const first = await analyzeVideoFileLike(ts, {name: "clip.ts", relativePath: "day1/clip.ts", includeReport: true});
    const second = await analyzeVideoFileLike(ts, {name: "clip.ts", relativePath: "day2/clip.ts", includeReport: true});
    const noReport = {file: {name: "notes.txt"}, report: null};

    // The report of one file can show the names: the dialog of View has the choice.
    expect(first.report.fileHeader).toContain("MISSION-77");
    expect(first.report.fileHeader).toContain("N123TAIL");

    const text = allReportsText([first, noReport, second]);
    for (const name of ["MISSION-77", "N123TAIL", "FILE: clip.ts"]) expect(text).not.toContain(name);
    expect(text).toContain("hidden");

    // Two files with one name stay apart, by their paths.
    const rule = "═".repeat(60);
    expect(text.startsWith(`${rule}\nday1/clip.ts\n${rule}\n\n${first.report.plainHeader}${first.report.text}`)).toBe(true);
    expect(text).toContain(`${rule}\nday2/clip.ts\n${rule}\n\n${second.report.plainHeader}${second.report.text}`);
    expect(text).not.toContain("notes.txt");
    expect(allReportsText([noReport])).toBe("");
});

test("a file that cannot be scanned has no report", async () => {
    const result = await analyzeVideoFileLike(new Uint8Array(10), {name: "clip.mp4", includeReport: true});
    expect(result.report).toBeNull();
});

describe("frame times in the order of display", () => {
    test("puts the frames of a video with B-frames in order", () => {
        // I P B B P B B: each P frame is in the file before the two B-frames that
        // are shown before it.
        const fileOrder = [0, 3, 1, 2, 6, 4, 5, 9, 7, 8];
        expect(displayOrderPTS(fileOrder)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    test("leaves a video with no B-frames as it is", () => {
        const times = Array.from({length: 100}, (_, i) => i * 33366);
        expect(displayOrderPTS(times)).toEqual(times);
    });

    test("keeps a jump back in time, as in two recordings joined in one file", () => {
        const first = Array.from({length: 50}, (_, i) => 1000 + i);
        const second = Array.from({length: 50}, (_, i) => i);
        expect(displayOrderPTS([...first, ...second])).toEqual([...first, ...second]);
    });

    test("a scanned video with B-frames reads as a constant frame rate", async () => {
        // The same TS, with the video PES in the order I P B B.
        const order = [0];
        for (let p = 3; p < FRAMES; p += 3) order.push(p, p - 2, p - 1);
        expect([...order].sort((a, b) => a - b)).toEqual(Array.from({length: FRAMES}, (_, f) => f));
        const result = await analyzeVideoFileLike(muxVideoKlv(videoOnly(order), klvRecords()),
            {name: "clip.ts", includeReport: true});
        expect(result.report.text).toContain("Constant frame rate (CFR)");
        expect(result.summary.flags).not.toContain("video_pts_vfr");
        expect(result.summary.ptsFrameCoverage).toBe(1);
    });
});

test("optional seek index points at the start of each video PES in the original TS", async () => {
    const ts = transportStream();
    const plain = await scanTransportStreamForMetadata(ts);
    const indexed = await scanTransportStreamForMetadata(ts, {indexVideo: true, chunkSize: 188 * 8});
    expect(plain.videoStreams[0].pesEntries[0]).not.toHaveProperty("fileOffset");
    expect(indexed.metadataStreams[0].pesEntries).toEqual(plain.metadataStreams[0].pesEntries);
    const entries = indexed.videoStreams[0].pesEntries;
    expect(entries).toHaveLength(FRAMES);
    for (const {fileOffset} of entries) {
        expect(ts[fileOffset]).toBe(0x47);
        expect(ts[fileOffset + 1] & 0x40).toBeTruthy();
        expect(((ts[fileOffset + 1] & 31) << 8) | ts[fileOffset + 2]).toBe(0x100);
    }
});
