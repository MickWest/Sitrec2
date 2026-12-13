// Keep the speed units and altitude basis visible, even on the narrow sidebar.
export function showPerformance(mount, spec) {
    if (!mount) return;
    mount.replaceChildren();
    mount.hidden = !spec || spec.basis === "stationary";
    if (mount.hidden) return;
    function line(label,value,tip) {
        const row = document.createElement("div"), key = document.createElement("span"), val = document.createElement("strong");
        key.textContent = label; val.textContent = value;
        if (tip) row.title = tip;
        row.append(key,val); mount.append(row);
    }
    const {basis,minSpeedMps,maxSpeedMps,cruiseSpeedMps,altitudeM,altitudeKind,source,note} = spec;
    const flying = basis === "airspeed" && altitudeM !== null;
    const unit = flying ? "kt" : basis === "road" ? "km/h" : "m/s";
    const speed = v => Math.round(v * (flying ? 3600/1852 : basis === "road" ? 3.6 : 1));
    const label = {airspeed:"Airspeed",road:"Road speed",horizontal:"Horizontal speed"};
    if (maxSpeedMps === null) {
        line("Motion",basis === "tethered" ? "Tethered · wind driven" : "Drifts with the wind");
        return;
    }
    line(label[basis] + (spec.estimate ? " (est.)" : ""),`${speed(minSpeedMps)}–${speed(maxSpeedMps)} ${unit}`,
        "Preset reference for simulation. Wind affects ground speed. Edits to the design do not recalculate these values.");
    if (cruiseSpeedMps !== null) line("Typical cruise",`${speed(cruiseSpeedMps)} ${unit}`);
    if (altitudeM !== null) {
        const height = flying ? Math.round(altitudeM/.3048) : Math.round(altitudeM);
        line(altitudeKind[0].toUpperCase()+altitudeKind.slice(1),`${height.toLocaleString("en-US")} ${flying ? "ft" : "m"}`);
    }
    const limits = Object.entries(spec.vSpeeds).map(([name,v]) => `${name} ${v}`);
    if (limits.length) line(spec.speedUnit,limits.join(" · "),"Reference speeds vary with model, weight and configuration. For simulation only.");
    if (spec.mmo) line("MMO",`Mach ${spec.mmo.toFixed(2)}`);
    if (note || source) {
        const footer = document.createElement("small");
        if (note) footer.textContent = note + " ";
        if (source) {
            const link = document.createElement("a");
            link.href = source; link.target="_blank"; link.rel="noopener noreferrer";
            link.textContent = "Performance reference ↗"; footer.append(link);
        }
        mount.append(footer);
    }
}
