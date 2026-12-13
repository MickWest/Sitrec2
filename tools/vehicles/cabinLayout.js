import {propellerLevel} from "./lightAircraft.js";
import {usesCanopy} from "./aircraftSchema.js";
import {airlinerTail} from "./aircraftSections.js";
import {hasCockpit, hasPassengerSeats} from "./cabinSupport.js";

export {hasCockpit, hasPassengerSeats};

// Local design coordinates are +X left, +Y up, +Z toward the nose. Sitrec
// position offsets are X right, Y up, Z forward, measured from the path.
const clamp = (value,lo,hi) => Math.min(hi,Math.max(lo,value));

// Reference layouts give a repeatable sight line. Airlines can reconfigure
// a cabin. The exterior window stations follow the edited geometry exactly.
export function cabinLayout(p, presetId) {
    if (!hasCockpit(p)) return null;
    const r = p.diameter/2, h = r*p.bodyHeight, length = p.length;
    const light = p.diameter < 1.58;
    const classic = presetId === "737-300";
    const side = classic ? r*(3.54/3.76) : r*(light ? .89 : .925);
    const eyeY = h*p.windowLevel;
    const end = p.windowEnd/100, start = p.windowStart/100;
    const count = p.windows && end > start ? p.windowCount : 0;
    const spacing = count ? (end-start)*length/count : 0;
    const windows = Array.from({length:count},(_,i)=>length*(.5-start)-(i+.5)*spacing);
    const width = Math.min(p.windowWidth,spacing*.8), height = Math.min(p.windowHeight,h*1.18);
    const scale = p.overallScale ?? 1;
    const cockpitZ = length*(.5-p.noseLength*p.cockpitPosition/10000) - Math.min(r*.48,length*.047);
    const cockpitY = light ? Math.max(eyeY,h*.46) : h*(classic ? .30 : .39);
    const pilotX = p.diameter < .96 || usesCanopy(p) ? 0 : Math.min(.56,side*.50);
    const pilots = [{code:"Left",x:pilotX,y:cockpitY,z:cockpitZ}];
    if (pilotX) pilots.push({code:"Right",x:-pilotX,y:cockpitY,z:cockpitZ});
    else pilots[0].code = "Center";
    const seats = [];
    let pitch = 0;
    if (hasPassengerSeats(p)) {
        const add = (row,letter,x,z) => {
            const i = clamp(Math.round((windows[0]-z)/spacing),0,count-1);
            seats.push({code:row+letter,row,letter,x,y:eyeY,z,window:i});
        };
        if (classic) {
            // Boeing 737 Classic airport planning manual, figs. 2.4.7 and 2.5.5.
            // Single class at 30-inch pitch. Staggered 24 / 26 banks and
            // the missing outboard seat at the right overwing exit.
            pitch = .762*length/33.4;
            // Row 12 right aligns with the overwing exit. Leave the first
            // row on the other side a little farther aft as in the plan.
            const first = Math.min(windows[0], length*(.5-.44) + 11*pitch);
            for (let row=1; row<=26; row++) for (const [index,letter] of Array.from("ABCDEF").entries()) {
                const left = index<3;
                if ((left && row>24) || (row===12 && letter==="F")) continue;
                const x = side*[.81,.538,.266,-.266,-.538,-.81][index];
                const z = first - pitch*((row-1)*(left ? 1.024 : 1) + (left ? .525 : 0));
                add(row,letter,x,clamp(z,windows.at(-1),first));
            }
        } else if (light) {
            // A light airplane's forward side panes are by the pilot.
            const rows = Math.min(Math.max(1,count-1),["archer","warrior","skyhawk","diamond","cirrus"].includes(p.cabinStyle) ? 1 : 2);
            pitch = spacing;
            for (let i=0;i<rows;i++) for (const sign of [1,-1])
                add(i+1,sign>0 ? "A" : "B",sign*side*.51,windows[Math.min(i+1,count-1)]);
        } else {
            const banks = p.diameter<2.18 || ["business","trijet"].includes(presetId) ? [1,1] :
                p.diameter<2.65 ? [1,2] : p.diameter<3.15 ? [2,2] :
                p.diameter<3.52 ? [2,3] : p.diameter<4.65 ? [3,3] : p.diameter<5.36 ? [2,3,2] :
                    p.diameter<5.76 ? [2,4,2] : p.diameter<6.15 ? [3,3,3] : [3,4,3];
            const columns = banks.reduce((n,bank)=>n+bank,0);
            const letters = columns >= 9 ? "ABCDEFGHJK" : "ABCDEFGH";
            const aisle = Math.min(.48,side*.4), usable = side*1.91;
            const seatWidth = (usable-aisle*(banks.length-1))/columns;
            const run = windows[0]-windows.at(-1);
            // Keep the generic banks inside the windowed part of the main
            // deck, with room for aisles and entry areas. For sparse glazing
            // place one row per window so the viewer faces an opening.
            const targetPitch = columns>=7 ? 1.05 : columns===2 ? 1.18 : .89;
            const rows = Math.min(count,Math.max(1,Math.round(run/targetPitch)+1));
            pitch = rows>1 ? run/(rows-1) : spacing;
            const tailStart = 1 - p.tailLength/100;
            const tail = p.bodyStyle === "transport" ? airlinerTail(p) : null;
            for (let row=1; row<=rows; row++) {
                let index=0, x=(usable-seatWidth)/2;
                const station = windows[0]-(row-1)*pitch;
                const target = windows[clamp(Math.round((row-1)*pitch/spacing),0,count-1)];
                // Allow the row to move slightly to avoid sightlines
                // blocked by the next row of seat backs.
                const rowZ = clamp(station,target-.28,target+.28);
                // In the tapered aft rows, move each outer bank in as a
                // unit. Preserve the seat widths and keep the middle bank
                // on the centreline. Leave room for the viewer's head.
                const u = .5-rowZ/length;
                let inset = 0;
                if (tail && u>tailStart) {
                    const section = tail((u-tailStart)/(1-tailStart));
                    const level = (p.windowLevel-section.center)/section.height;
                    const halfWidth = r*section.width*Math.sqrt(Math.max(0,1-level*level));
                    inset = clamp(x+.14-halfWidth,0,aisle/(banks.length===2 ? 2 : 1));
                }
                for (const [i,bank] of banks.entries()) {
                    const shift = i===0 ? -inset : i===banks.length-1 ? inset : 0;
                    for (let seat=0;seat<bank;seat++,x-=seatWidth)
                        add(row,letters[index++],x+shift,rowZ);
                    x-=aisle;
                }
            }
        }
    }
    const noseProp = p.noseProfile==="piston" && p.engineMount==="nose" && p.engineType==="prop" && p.engineCount===1
        ? {z:length/2-Math.min(p.engineLength*.4,.043*length),y:h*propellerLevel(p),radius:p.propDiameter/2} : null;
    return {pilots,seats,windows,spacing,side,h,light,classic,eyeY,width,height,pitch,scale,noseProp,
        windowShape:p.windowShape,bodyColor:p.bodyColor,length};
}

export function cabinPosition(layout, mode, code) {
    if (!layout) return null;
    const passenger = mode === "passenger";
    const list = passenger ? layout.seats : layout.pilots;
    const seat = list.find(s=>s.code===code) ?? list[0];
    if (!seat) return null;
    const {x,y,z} = seat, scale = layout.scale;
    const side = x<0 ? -1 : 1;
    const dx = side*layout.side-x;
    const center = layout.windows[seat.window]-z;
    // Aim nearer the forward edge if the pane centre lies behind the
    // viewer. This keeps the sightline clear across a bank of seats.
    const dz = passenger ? Math.max(center,Math.min(-.127,center+layout.width*.34)) : 0;
    const pan = passenger ? Math.atan2(-dx,dz)*180/Math.PI : 0;
    const tilt = passenger ? -Math.min(10,Math.atan2(layout.height*.25,Math.hypot(dx,dz))*180/Math.PI) : -6;
    return {seat:seat.code, x:-x*scale, y:y*scale, z:z*scale, pan,tilt,fov:passenger ? 63 : 67};
}
