// Model axes in metres: +Z bow, +Y up, +X port. Separate profiles for the
// weather deck, waterline, bilge and keel give the stem its rake and sheer.
const fine = [
    [-.5,.72],[-.46,.82],[-.39,.91],[-.28,.978],[-.14,1],[.03,1],[.15,.966],
    [.25,.848],[.34,.665],[.415,.442],[.465,.233],[.493,.061],[.5,.005],
];
const full = [
    [-.5,.82],[-.47,.90],[-.40,.97],[-.30,1],[-.12,1],[.12,1],[.24,.99],
    [.34,.90],[.41,.72],[.46,.48],[.493,.14],[.5,.006],
];
const tug = [
    [-.5,.64],[-.47,.84],[-.39,.96],[-.27,1],[-.1,1],[.12,1],[.25,.95],
    [.36,.79],[.45,.52],[.485,.24],[.5,.018],
];

export function makeShipHull(p, {name, span=1, run=1, x=0, z=0, deck=1, keel=1, wlBeam=.92, wlLength=.97}, loft) {
    const profile = p.shipStyle === "tug" ? tug : ["container","ferry","nimitz"].includes(p.shipStyle) ? full : fine;
    const scaleX = p.beam*span/2, scaleZ = p.length*run, cx = x*p.beam, cz = z*p.length;
    const depth = keel*p.draft, height = deck*p.freeboard;
    const bowRise = p.shipStyle === "burke" ? 1.675 : .23;
    const shear = s => Math.max(0,(s-.15)/.35)**2 * bowRise;
    const t = profile.map(([s,w]) => {
        const end = Math.min(1, Math.abs(s)*2);
        const cut = s < 0 ? .42*end**5 : .65*end**7;
        const y = height*(1 + shear(s));
        function row(y, width, along) {return [[cx-w*width*scaleX,y,cz+s*along*scaleZ],[cx+w*width*scaleX,y,cz+s*along*scaleZ]];}
        return {
            bottom: row(-depth*(1-cut), .38*wlBeam,.91*wlLength),
            bilge: row(-depth*(.69-.42*end**5), .86*wlBeam,.965*wlLength),
            water: row(0,wlBeam,wlLength),
            boot: row(.042*height,wlBeam+.042*(1-wlBeam),wlLength+.042*(1-wlLength)),
            edge: row(y,1,1),
            // Leave a millimetre between the deck surface and deck paint.
            cap: row(y+.006,1,1),
        };
    });
    function band(label, lower, upper, color) {
        loft(name+" "+label,t.map(r=>[r[upper][0],r[lower][0],r[lower][1],r[upper][1]]),color);
    }
    band("lower hull","bottom","bilge","#743e37");
    band("bilge","bilge","water","#8a4940");
    band("boot stripe","water","boot","#333e41");
    band("topsides","boot","edge",p.hullColor);
    band("weather deck","edge","cap",p.deckColor);
    const edges=t.map(r=>r.cap);
    edges.stations=t;
    return edges;
}
