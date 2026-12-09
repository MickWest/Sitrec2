// What a report needs from the TS layer of one PID, which is lost when the headers are
// stripped: the packet count, the continuity errors, the PES stream_ids and the name in
// the PMT. Two readers use this: the demux of a file that is loaded (TSParser.js) and
// the scan of a file that is not (analysis/TSMetadataScanner.js). One rule for both, so
// that a file gives the same numbers in the two places.

export function newPidStats() {
    return {packets: 0, continuityErrors: 0, lastCounter: null, pesStreamIds: new Set()};
}

// Count one TS packet of a PID. bytes: an array that holds the packet. offset: where the
// packet starts. The caller leaves out error packets and null packets.
// continuity_counter steps by 1 on each packet with a payload. A repeat is allowed, and
// so is a jump the encoder flags, which it can do in a packet with no payload.
export function countTsPacket(stats, bytes, offset = 0) {
    const header3 = bytes[offset + 3];
    const adaptationFieldControl = (header3 & 0x30) >> 4;
    stats.packets++;
    if ((adaptationFieldControl & 2) && bytes[offset + 4] > 0 && (bytes[offset + 5] & 0x80)) {
        stats.lastCounter = null;
    }
    if (adaptationFieldControl & 1) {
        const counter = header3 & 0x0F;
        if (stats.lastCounter !== null && counter !== stats.lastCounter
            && counter !== ((stats.lastCounter + 1) & 0x0F)) {
            stats.continuityErrors++;
        }
        stats.lastCounter = counter;
    }
}

// A stream's own name in the PMT: the text of a user-private descriptor (tag
// 0xFF), or null. An encoder can write one, for example "KLV_SYNC".
export function pmtName(descriptors) {
    for (const {tag, data} of descriptors ?? []) {
        if (tag === 0xFF && data?.length > 1 && data.every(byte => byte >= 0x20 && byte <= 0x7E)) {
            return String.fromCharCode(...data);
        }
    }
    return null;
}
