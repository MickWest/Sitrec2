import {CircleGeometry, MathUtils} from "three";
import {sectionAt} from "./aircraftSections.js";
import {addThermalOutlet} from "./thermalTags.js";

// Production Concorde, approximated from the front, plan and side projections
// in the BEA F-BTSC report, appendix 1. Distances run aft from the probe tip.
// The forward stations include the thin probe, radome and glazed visor.
const nose = [
    [0,.009,.009,-.42],[.032,.014,.014,-.42],[.041,.051,.051,-.42],
    [.12,.19,.20,-.405],[.22,.35,.36,-.36],[.32,.50,.50,-.30],
    [.42,.66,.65,-.21],[.54,.78,.79,-.12],[.68,.89,.90,-.05],
    [.84,.97,.975,-.012],[1,1,1,0],
];
// The roof continues level into the tail cone. Most of the taper is below it.
const tail = [[0,1,1,0],[.13,.97,.96,.04],[.25,.88,.87,.13],
    [.45,.69,.68,.32],[.65,.49,.45,.55],[.84,.23,.22,.78],[1,.012,.012,.94]];

export function concordeSection(p, u) {
    const fore = p.noseLength / 100, aft = 1-p.tailLength / 100;
    if (u > aft) return sectionAt(tail,(u-aft)/(1-aft));
    const section = sectionAt(nose,u/fore);
    // Five-degree taxi/take-off position. The visor and windshield stay on the skin.
    if (p.gear) {
        const arm = Math.max(0, .445*fore-u)*p.length;
        section.center -= arm*Math.tan(5*Math.PI/180)/(p.diameter*p.bodyHeight/2);
    }
    return section;
}

// Fraction of tip setback at 1/16 semispan stations. Interpolate with
// continuous slopes between the root extension, curved edge and rounded tip.
const offsets = [0,-.056,-.10,.032,.14,.244,.34,.425,.515,.577,.63,.679,.725,.771,.817,.896,1];
export function ogivalSweep(s) {
    const i = Math.min(15,Math.floor(s*16)), t = s*16-i;
    const a = offsets[i], b = offsets[i+1];
    const m = (b - (offsets[i-1] ?? a))/2;
    const n = ((offsets[i+2] ?? b)-a)/2;
    return MathUtils.lerp(a,b,t*t*(3-2*t)) + t*(1-t)*(m*(1-t)-n*t);
}

// Most of the trailing edge is nearly straight. The final few percent of
// chord pull forward towards the tip. Preserve the edited tip chord.
export function ogivalChord(s,taper) {
    return 1 - (.905*ogivalSweep(s) + .035*s*s) + (taper-.06)*s;
}

// One duct per engine. Rounded rectangular mouths share the same inlet
// station and transition to individual circular outlets.
export function buildConcordeDuct(p, group, index, {mesh,surface,nacelle,metal,dark}) {
    const r = p.engineDiameter/2, length = p.engineLength;
    const signedPow = (x,power) => Math.sign(x)*Math.abs(x)**power;
    function section(u,v,scale=1) {
        const a = v*Math.PI*2;
        const circular = MathUtils.smoothstep(u,.48,.90);
        const power = MathUtils.lerp(.22,1,circular);
        const x = signedPow(Math.cos(a),power), y = signedPow(Math.sin(a),power);
        const width = r*scale*(1-.14*circular);
        const top = MathUtils.lerp(1.12,.86,circular);
        const height = r*scale*(top+.10*Math.sin(Math.PI*u));
        // The sloping lip stops at the inlet ramp.
        return [x*width,y*height,length*(.5-u)+y*r*.45*Math.max(0,1-u/.18)];
    }
    mesh("Nacelle",surface(24,32,(u,v)=>section(u*.86,v)),nacelle,group);
    mesh("Intake rim",surface(2,32,(u,v)=>section(.018*u,v,1-.10*u),true),metal,group);
    mesh("Intake",surface(1,32,(u,v)=>section(.018,v,.90*u)),dark,group);
    mesh("Exhaust rim",surface(6,32,(u,v)=>section(.86+u*.14,v,1-.07*u)),metal,group);
    const radius = r*.8;
    const cavity = mesh("Exhaust",new CircleGeometry(radius,32),dark,group);
    cavity.position.z = -length/2;
    cavity.rotation.y = Math.PI;
    return addThermalOutlet(group,{position:cavity.position.toArray(),radius,engineIndex:index,cavity});
}
