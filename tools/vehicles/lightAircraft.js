// Cross sections use fractions of the body half-width and half-height.
// Stations run from spinner to tail. The wing and door stations stay editable.
export const skyhawkCowl = [[0, .002, .002, -.16], [.123, .21, .16, -.16], [.161, .65, .38, -.17],
    [.23, .8, .56, -.225], [.48, .84, .66, -.23], [.636, .88, .685, -.24],
    [.72, .93, .78, -.16], [.9, .99, .987, -.01], [1, 1, 1, 0]];
export const lowWingCowl = [[0, .002, .002, -.05], [.11, .19, .16, -.05], [.15, .65, .42, -.09],
    [.23, .74, .55, -.14], [.49, .83, .65, -.22], [.65, .9, .7, -.23],
    [.74, .94, .81, -.145], [.865, .992, .973, -.022], [1, 1, 1, 0]];

export const diamondCowl = [[0,.002,.002,0],[.115,.22,.19,0],[.17,.56,.44,-.072],
    [.28,.72,.54,-.106],[.575,.811,.586,-.138],[.67,.853,.714,-.097],[.826,.94,.906,-.025],[1,1,1,0]];

export function highWingCabin(p) {
    return p.cabinStyle === "skyhawk" || p.cabinStyle === "twoSeat";
}

export function propellerLevel(p) {
    return highWingCabin(p) ? -.16 : p.cabinStyle === "diamond" ? 0 : -.05;
}

export function aftSections(p) {
    const tip = Math.max(.002,p.tailRadius/100);
    if (p.cabinStyle === "diamond") {
        return [[0,1,1,0],[.147,.976,.98,-.005],[.25,.824,.825,-.054],[.39,.531,.512,-.123],
            [.528,.311,.341,-.116],[.796,.18,.247,-.124],[.94,.124,.189,-.138],[1,tip,tip,-.128]];
    }
    if (highWingCabin(p)) {
        return [[0,1,1,0],[.12,.965,.977,-.011],[.24,.849,.771,-.175],
            [.31,.773,.65,-.213],[.57,.55,.451,-.065],[.88,.266,.234,.138],[1,tip,tip,.215]];
    }
    const composite = p.cabinStyle === "cirrus";
    return [[0,1,1,0],[.13,.962,.943,-.014],[.32,.799,composite ? .672 : .745,-.042],
        [.61,.502,.431,.098],[.86,.286,.246,.228],[1,tip,tip,.287]];
}

// A continuous arched windshield on each side of the composite trainer.
// These are convex in (station, turn) so the pane cutter removes the entire
// front corner, including the portion above the front side window.
export function wraparoundPane(p, side, start, end, halfWidth) {
    const gap = p.cockpitPillar / 100 / Math.max(.1, p.diameter);
    const shoulder = .5 * (end-start) * (p.cockpitHeight-1);
    const front = Math.max(.008, start-shoulder);
    const bend = p.noseLength * p.cockpitSetback / 10000;
    const aft = Math.min(.97, Math.max(end+shoulder, p.windowStart/100 +
        .99*Math.max(0, p.windowEnd-p.windowStart)/(100*Math.max(1,p.windowCount))));
    const length = aft-front;
    const lower = Math.min(.49, .22+.6*bend/Math.max(length,.005));
    const pane = [[0,0],[.064,.38],[lower,.944],[lower+.03,1],[.857,1],[.929,.942],
        [.977,.694],[1,.36],[1,0]];
    return pane.map(([x,t])=>[front+x*length,.25+side*(gap+(halfWidth-gap)*t)/(Math.PI*2)]);
}

// The outside sills and seat layout use the same window centres. Triangular
// quarter panes use a narrower top edge with a generous radius at the rear.
export function cabinWindow(p, index, side, u, width, bottom, top) {
    const last = index === p.windowCount-1;
    const archerAft = last && ["archer","warrior"].includes(p.cabinStyle);
    const high = highWingCabin(p);
    const roundAft = last && ["cirrus","diamond"].includes(p.cabinStyle);
    const exponent = p.windowShape === "round" ? 1 : p.windowShape === "square" ? .2 : .56;
    const round = (value, power = exponent) => Math.sign(value) * Math.abs(value)**power;
    const rake = last && index ? (high ? -.11 : -.075) : high ? .048 : 0;
    const trim = archerAft ? .17 : last && p.cabinStyle === "beech" ? .08 : 0;
    return Array.from({length:32},(_,j) => {
        const a = j*Math.PI/16, sin = Math.sin(a), cos = Math.cos(a);
        const y = round(sin,roundAft && cos>0 ? .86 : exponent);
        const x = round(cos,roundAft && cos>0 ? .98 : exponent);
        const theta = bottom+(top-bottom)*(.5+.5*y*(1-2*trim));
        const taper = high && last && index ? .1*y : 0;
        const offset = x*.5*(1-taper)*(archerAft ? .8 : 1)+rake*y;
        return [u+width/p.length*offset,(side>0 ? theta : Math.PI-theta)/(2*Math.PI)];
    });
}

// Stations read from three-views for the neutral ground attitude. Setting
// wheelbase explicitly keeps the nose tyre in the right place as gear extends.
export function mainGearStation(p) {
    if (!p.gearWheelbase) return null;
    switch (p.cabinStyle) {
        case "twoSeat": return .336+(p.wingPosition-29)/100;
        case "diamond": return .345+(p.wingPosition-34)/100;
        case "warrior": return .397+(p.wingPosition-36)/100;
        case "skyhawk": return .345+(p.wingPosition-30)/100;
        case "archer": return .453+(p.wingPosition-40)/100;
        case "cirrus": return .397+(p.wingPosition-43)/100;
        case "beech": return (p.noseProfile==="twin" ? .436 : .351)+(p.wingPosition-(p.noseProfile==="twin"?43:40))/100;
        default: return null;
    }
}
