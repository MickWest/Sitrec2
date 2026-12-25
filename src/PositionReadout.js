import {meanSeaLevelOffset} from "./EGM96Geoid";
import {Sit, UndoManager, Units} from "./Globals";
import {t} from "./i18n";
import {ECEFToLLAVD_radii} from "./LLA-ECEF-ENU";
import {par} from "./par";

// Use the same whole frame as the wind readout. Keep the full precision for
// placing a manual position, even when the displayed units are feet.
function currentPosition(track) {
    const frame = Math.max(0, Math.min(Sit.frames - 1, Math.round(par.frame)));
    let pos;
    try {
        pos = track.p(frame);
    } catch {
        // The selected track may still be loading.
        return;
    }
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) return;
    const {x: lat, y: lon, z: hae} = ECEFToLLAVD_radii(pos);
    const alt = hae - meanSeaLevelOffset(lat, lon);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(alt)) return [lat, lon, alt];
}

function addManualPositionButton(manual, selector, track, manualChoice) {
    const target = manualChoice === "fixedTarget";
    const isManual = () => selector.choice === manualChoice || (target && selector.choice === "fixedTarget + Wind");
    const action = target ? "setManualTargetHere" : "setManualCameraHere";
    const label = t("positionLLA." + action);
    function apply({lla, agl, choice}) {
        // Changing the camera source can itself mirror a position. Write the
        // snapshot last. On undo a normal edit would reselect Manual.
        selector.selectOption(choice);
        manual.agl = agl;
        if (choice === manualChoice) manual.setLLA(...lla);
        else manual.setLLAQuietly(...lla);
        manual.positionReadout.update();
    }
    function capture() {
        if (isManual()) return;
        const lla = currentPosition(track);
        if (!lla) return;
        const before = {lla: manual._LLA.slice(), agl: manual.agl, choice: selector.choice};
        // The copied altitude is absolute. An old AGL setting would add the
        // terrain height again as elevation tiles load.
        const after = {lla, agl: false, choice: manualChoice};
        apply(after);
        UndoManager?.recordState(label, before, after, apply);
    }
    const button = selector.gui.add({[action]: capture}, action)
        .name(label).tooltip(t("positionLLA.setManualHereTip")).moveToFirst();
    return available => {
        // A saved sitch can restore visibility separately from the switch.
        const show = isManual();
        manual.guiLat.show(show);
        manual.guiLon.show(show);
        manual.guiAlt.show(show);
        if (manual.smallAltitudesController._hidden === show) manual.smallAltitudesController.show(show);
        if (button._hidden !== show) button.show(!show);
        button.enable(available);
    };
}

// The manual position owns the readout for its picker, including when a track
// is selected. A camera or target supplies its smoothed output as the track.
export function addPositionReadout(manual, selector, {track = selector, manualChoice} = {}) {
    if (!manual || !selector?.controller || manual.positionReadout) return;
    const syncManual = manualChoice && manual.guiAlt
        ? addManualPositionButton(manual, selector, track, manualChoice) : undefined;
    const values = {lat: "—", lon: "—", alt: "—"};
    const rows = Object.keys(values).map(key => selector.gui.add(values, key)
        .name(t(`positionLLA.current.${key}`)).tooltip(t("positionLLA.current.tooltip"))
        .asDisplayRow().listen());
    for (const row of [...rows].reverse()) row.moveToFirst();
    selector.controller.moveToFirst();

    function update() {
        const lla = currentPosition(track);
        syncManual?.(!!lla);
        if (!lla) {
            values.lat = values.lon = values.alt = "—";
            return;
        }
        const [lat, lon, alt] = lla;
        values.lat = lat.toFixed(6);
        values.lon = lon.toFixed(6);
        values.alt = Units.smallWithUnits(alt, 1);
    }
    manual.positionReadout = {rows, update};
}
