import {CNode} from "./CNode";
import {GlobalDateTimeNode, NodeMan, Sit} from "../Globals";
import {assert} from "../assert";
import {ECEFToLLAVD_radii, LLAToECEF} from "../LLA-ECEF-ENU";
import {escapeXML, roundIfClose} from "../utils";
import {saveAs} from "file-saver";
import {meanSeaLevelOffset} from "../EGM96Geoid";
import {trackGeometryXML} from "../ExportObjectKMZ";

// A smoother can keep the source LLA as metadata even after moving the
// evaluated ECEF point. Only use that metadata when no position is supplied.
export function exportPositionLLA(frame, msl = false) {
    if (!frame || frame.bad) return null;
    const position = frame.position ?? (frame.isVector3 ? frame : null);
    if (position) {
        if (![position.x, position.y, position.z].every(Number.isFinite)) return null;
        const {x, y, z} = ECEFToLLAVD_radii(position);
        const height = msl || frame.altReference === "MSL" ? z - meanSeaLevelOffset(x, y) : z;
        return [x, y, height];
    }
    if (!frame.lla) return null;
    const [lat, lon, alt] = frame.lla;
    if (![lat, lon, alt].every(Number.isFinite)) return null;
    return [lat, lon, msl && frame.altReference !== "MSL" ? alt - meanSeaLevelOffset(lat, lon) : alt];
}

export class CNodeArray extends CNode {
    constructor(v) {
        v.frames = v.frames ?? v.array.length
        assert(v.array !== undefined, "CNodeArray array undefined")
        super(v);
        // frames?
        this.array = v.array
        this.reprojectFromLLA = v.reprojectFromLLA ?? false;

        if (this.reprojectFromLLA) {
            this.recalculate();
        }

        this.exportable = v.exportable ?? false;
        // Direct CNodeArray instances ONLY. Registering an export button probes the
        // export function immediately (makeExportButton calls it with inspect=true),
        // and doing that from a base constructor calls it on a half-built object:
        // a subclass override like CNodeMISBDataTrack.exportTrackKML reads this.misb,
        // which that subclass assigns AFTER super() returns, so it throws and leaves
        // a registered-but-unconstructed node in NodeMan.
        //
        // Nothing is lost. A CNodeEmptyArray subclass has array = [] at this point,
        // so both probes found nothing anyway; subclasses register their own buttons
        // once their data exists (see CNodeMISBDataTrack, CNodeSmoothedPositionTrack,
        // and CNodeTrackClosest's addArrayExportButtons() call after recalculate).
        if (this.exportable && this.constructor === CNodeArray) {
            this.addArrayExportButtons();
        }
    }

    // Subclasses that fill this.array AFTER super() (e.g. CNodeTrackClosest) call
    // this again once the data exists: exportArray's probe returns null on an empty
    // array, so the constructor pass adds no CSV button. (The KML probe is
    // capability-based and does add its button on the first pass; addExportButton
    // dedupes, so the retry is harmless.)
    addArrayExportButtons() {
        NodeMan.addExportButton(this, "exportArray")
        NodeMan.addExportButton(this, "exportTrackKML")
    }

    // Filename stem for the files these exports write. Defaults to the node id,
    // which for a synthetic track is a generated timestamp
    // ("syntheticTrack_1785271794788"). Nodes that have a human-readable name
    // set exportName, so the download is called after the track instead.
    exportFileStem() {
        return this.exportName ?? this.id;
    }

    // generic export function
    // if just a value, then export the value
    exportArray(inspect=false) {

        // if inspect mode, and the array is empty, then return null
        if (inspect && this.array.length === 0) {
            return null;
        }

        // Inspect mode only feeds the makeExportButton tooltip, which reads the
        // header and ONE example row - and the probe runs at node CREATION. Bound
        // the loop the same way exportMISBCompliantCSV does, rather than building
        // (and throwing away) a full 7000-row CSV before the node is usable.
        const frameCount = inspect ? Math.min(1, this.frames) : this.frames;

        let csv;
        if (typeof this.array[0] !== "object") {
            csv = "frame, time, value\n";
            for (let f = 0; f < frameCount; f++) {
                // if it's not an object, then just export the value
                const time = GlobalDateTimeNode.frameToMS(f)
                const value = this.v(f);
                assert (value !== undefined, "CNodeArray exportArray found undefined value at frame " + f);

                csv += f + "," + time + "," + value + "\n";
            }
        } else {
            // Evaluate the same offset and modifiers the display uses.
            csv = "Frame,Time,Lat,Lon,Alt(m)\n"
            for (let f = 0; f < frameCount; f++) {
                const lla = exportPositionLLA(this.v(f));
                if (lla) lla[2] = roundIfClose(lla[2], 1e-6);
                csv += [f, GlobalDateTimeNode.frameToMS(f), ...(lla ?? ["", "", ""])].join(",") + "\n";
            }
        }

        if (inspect) {
            return {
                desc: "Per-frame array with frame and time (ms)",
                csv: csv,
            }
        }
        else {
            saveAs(new Blob([csv]), "sitrecArray-" + this.exportFileStem() + ".csv")
        }
    }

    // Google Earth gx:Track. Moved down here from CNodeTrack so that any array
    // of per-frame {position} or {lla} can export one — CNodeTrackClosest and
    // the raw LLA track arrays are plain CNodeArrays, not CNodeTracks.
    exportTrackKML(inspect = false) {
        // The inspect probe runs at node CREATION for every export button, so it
        // must stay O(1) — building the whole KML here (as this did when it lived
        // on CNodeTrack) meant 7000+ Date.toISOString() calls before the node was
        // even usable. Probe by capability, not by data: an empty array means a
        // lazily-recalculated track, which still gets its button.
        if (inspect) {
            const first = this.array?.[0];
            if (first !== undefined && typeof first !== "object") {
                // a scalar array (FOV, heading, ...) — nothing to put in a gx:Track
                return null;
            }
            return {desc: "KML Track Export"};
        }

        const trackName = Sit.name + "-" + this.exportFileStem();
        // trackName is a human-readable track/sitch name now, so it can hold
        // characters XML reserves. Escaped for the <name> elements, raw for the
        // filename. CTrackFileKML re-imports by that name; the XML parser
        // unescapes it, so the round trip is unchanged.
        const trackNameXML = escapeXML(trackName);
        // <Document>, not <Folder>: CTrackFileKML.legacyTrackName resolves a name for
        // Document>Placemark but NOT for Folder>Placemark, where it deliberately leaves
        // the name unset for back-compat — so a Folder-rooted export re-imports as
        // "Unnamed Track". Document is also the conventional KML root container.
        const samples = [];
        for (let f = 0; f < this.frames; f++) {
            const lla = exportPositionLLA(this.v(f), true);
            samples.push(lla && {timeMS: GlobalDateTimeNode.frameToMS(f), lat: lla[0], lon: lla[1], altMSL: lla[2]});
        }
        const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
<Document>
<name>${trackNameXML}</name>
<Placemark>
<name>${trackNameXML}</name>
<Style>
<LineStyle><color>ff0000ff</color><width>4</width></LineStyle>
<IconStyle><Icon><href>http://maps.google.com/mapfiles/kml/shapes/airports.png</href></Icon></IconStyle>
</Style>
${trackGeometryXML(samples, {perFrame: true})}
</Placemark>
</Document>
</kml>`;

        saveAs(new Blob([kml], {type: "application/vnd.google-earth.kml+xml"}), trackName + ".kml");
    }

    dispose() {
        super.dispose()
        if (this.exportButton !== undefined) {
            this.exportButton.dispose();
        }
    }

    recalculate() {
        if (!this.reprojectFromLLA) return;
        if (!Array.isArray(this.array)) return;

        for (let i = 0; i < this.array.length; i++) {
            const entry = this.array[i];
            if (entry?.lla === undefined) continue;
            const lla = entry.lla;
            entry.position = LLAToECEF(lla[0], lla[1], lla[2]);
        }
    }

    getValueFrame(frame) {
        return this.array[Math.floor(frame)]
    }
}
export class CNodeEmptyArray extends CNodeArray {
    constructor(v) {
        assert (v.array === undefined, "CNodeEmptyArray passed an array, use CArray if that's what you intended")
        v.array = []
        super(v)
    }
}

// example (data driven):
//     focalLength: {kind: "ManualData", data: [0,3000,  745, 1000,]},
export class CNodeManualData extends CNodeEmptyArray {
    constructor(v) {
        super(v);
        this.frames = Sit.frames;
        this.useSitFrames = true;
        this.data = v.data;
        this.array = new Array(this.frames);
        let dataIndex = 0;
        let dataLength = this.data.length;
        for (let f=0; f<this.frames;f++) {
            // if the NEXT frame value is less than or equal to the current frame,
            // then we need to move to the next data value
            while (dataIndex < dataLength-2 && this.data[dataIndex+2] <= f) {
                dataIndex += 2;
            }
            this.array[f] = this.data[dataIndex + 1];
        }

    }



}
