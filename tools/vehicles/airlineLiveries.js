// Approximate markings drawn on the generated skins. No fonts, textures or
// external logos are required, including for offline and exported designs.
const white = "#f6f7f8";
function airline(name, title, fin, engine = white, ink = fin, body = white, belly) {
    return {name,title,fin,engine,ink,body,belly};
}
export const AIRLINES = {
    airCanada: airline("Air Canada","AIR CANADA","#171b20","#171b20","#171b20",white,[-.53,"#171b20"]),
    iberia: airline("Iberia","IBERIA","#c11932",white,"#b8102c"),
    airFrance: airline("Air France","AIR FRANCE","#112354"),
    american: airline("American Airlines","AMERICAN","#2165a3","#ced3d7","#364a60","#d7dce0"),
    ana: airline("All Nippon Airways","ANA","#17469a",white,"#17469a",white,[-.10,"#d9dfe2"]),
    british: airline("British Airways","BRITISH AIRWAYS","#102a4b","#102a4b","#102a4b","#f0f1f1"),
    cathay: airline("Cathay Pacific","CATHAY PACIFIC","#006467"),
    delta: airline("Delta Air Lines","DELTA","#132953","#142e5a","#142e5a",white,[-.56,"#142e5a"]),
    easyjet: airline("easyJet","EASYJET","#ff6600","#ff6600"),
    emirates: airline("Emirates","EMIRATES","#bc913b"),
    jal: airline("Japan Airlines","JAPAN AIRLINES","#c30a26",white,"#15171a"),
    jetBlue: airline("JetBlue","JETBLUE","#10376d","#123770"),
    klm: airline("KLM","KLM","#009ede",white,white,"#35b0e8",[.04,white]),
    lufthansa: airline("Lufthansa","LUFTHANSA","#081d3a"),
    qantas: airline("Qantas","QANTAS","#db1623",white,"#222529"),
    qatar: airline("Qatar Airways","QATAR","#dadde0",white,"#6c1639","#e8eaec",[-.27,white]),
    ryanair: airline("Ryanair","RYANAIR","#152850","#152850","#152850",white,[-.41,"#152850"]),
    singapore: airline("Singapore Airlines","SINGAPORE AIRLINES","#082751"),
    southwest: airline("Southwest Airlines","SOUTHWEST","#2950a0","#3056a6",white,"#3056a6",[-.52,"#d61d35"]),
    turkish: airline("Turkish Airlines","TURKISH AIRLINES","#cf1525",white,"#243448"),
    united: airline("United Airlines","UNITED","#123f85","#1e60b2","#193e76",white,[-.44,"#c6ccd0"]),
};
export const airlineOptions = Object.fromEntries(Object.entries(AIRLINES).map(([key,a]) => [key,a.name]));
export const isAirline = id => Object.hasOwn(AIRLINES,id);

export function airlinePaint(livery) {
    if (!isAirline(livery)) return {livery};
    const {body,fin,engine} = AIRLINES[livery];
    return {livery, bodyColor:body, accentColor:fin, engineColor:engine};
}

// Keep paint editable. Selecting a scheme supplies its palette once, and
// subsequent changes to the individual paint controls take precedence.
export function airlineName(name, livery, original) {
    if (!isAirline(livery)) return name;
    const suffix = isAirline(original) ? " · " + AIRLINES[original].name : "";
    const base = suffix && name.endsWith(suffix) ? name.slice(0,-suffix.length) : name.replace(" · British Airways reference","");
    return (base + " · " + AIRLINES[livery].name).slice(0,100);
}

// Single-line letters in cap-height units. All paint is exported as mesh
// geometry, so the result remains identical across operating systems.
const glyphs = {
    0: [[[.16,0],[0,.2],[0,.8],[.16,1],[.53,1],[.68,.8],[.68,.2],[.53,0],[.16,0]]],
    1: [[[.12,.76],[.4,1],[.4,0]]],
    2: [[[0,.8],[.17,1],[.52,1],[.68,.8],[.62,.56],[0,0],[.7,0]]],
    3: [[[0,.91],[.2,1],[.52,1],[.68,.81],[.57,.57],[.34,.51],[.6,.43],[.68,.2],[.5,0],[.17,0],[0,.11]]],
    4: [[[.56,0],[.56,1],[0,.32],[.73,.32]]],
    6: [[[.64,.9],[.49,1],[.21,.95],[0,.61],[0,.2],[.18,0],[.52,0],[.68,.23],[.58,.47],[.32,.53],[0,.4]]],
    5: [[[.64,1],[.08,1],[.03,.56],[.25,.63],[.52,.6],[.68,.38],[.62,.13],[.43,0],[.16,0],[0,.13]]],
    7: [[[0,1],[.68,1],[.24,0]]],
    8: [[[.2,.53],[.04,.68],[.04,.87],[.2,1],[.49,1],[.64,.87],[.64,.68],[.49,.53],[.2,.53],[0,.36],[0,.14],[.17,0],[.51,0],[.68,.14],[.68,.36],[.49,.53]]],
    9: [[[.04,.1],[.19,0],[.47,.05],[.68,.39],[.68,.8],[.5,1],[.16,1],[0,.77],[.1,.53],[.36,.47],[.68,.6]]],
    "-": [[[.12,.48],[.56,.48]]],
    A: [[[0,0],[.35,1],[.7,0]],[[.15,.42],[.55,.42]]],
    B: [[[0,0],[0,1],[.46,1],[.65,.85],[.62,.65],[.43,.52],[0,.52]],[[.43,.52],[.68,.38],[.68,.15],[.48,0],[0,0]]],
    C: [[[.7,.84],[.52,1],[.19,1],[0,.8],[0,.22],[.19,0],[.52,0],[.7,.16]]],
    D: [[[0,0],[0,1],[.42,1],[.7,.74],[.7,.26],[.42,0],[0,0]]],
    E: [[[.7,1],[0,1],[0,0],[.7,0]],[[0,.53],[.59,.53]]],
    F: [[[.7,1],[0,1],[0,0]],[[0,.53],[.59,.53]]],
    G: [[[.7,.84],[.52,1],[.19,1],[0,.8],[0,.22],[.19,0],[.52,0],[.7,.16],[.7,.46],[.35,.46]]],
    H: [[[0,0],[0,1]],[[.7,0],[.7,1]],[[0,.5],[.7,.5]]],
    I: [[[.1,0],[.6,0]],[[.35,0],[.35,1]],[[.1,1],[.6,1]]],
    J: [[[.1,1],[.7,1],[.7,.23],[.52,0],[.18,0],[0,.18]]],
    K: [[[0,0],[0,1]],[[0,.39],[.7,1]],[[.29,.64],[.7,0]]],
    L: [[[0,1],[0,0],[.7,0]]],
    M: [[[0,0],[0,1],[.35,.44],[.7,1],[.7,0]]],
    N: [[[0,0],[0,1],[.7,0],[.7,1]]],
    O: [[[.17,0],[0,.19],[0,.81],[.17,1],[.53,1],[.7,.81],[.7,.19],[.53,0],[.17,0]]],
    P: [[[0,0],[0,1],[.52,1],[.7,.83],[.7,.64],[.52,.47],[0,.47]]],
    Q: [[[.17,0],[0,.19],[0,.81],[.17,1],[.53,1],[.7,.81],[.7,.19],[.53,0],[.17,0]],[[.41,.29],[.78,-.08]]],
    R: [[[0,0],[0,1],[.46,1],[.67,.83],[.62,.62],[.4,.5],[0,.5]],[[.38,.5],[.72,0]]],
    S: [[[.68,.88],[.52,1],[.2,1],[.03,.8],[.12,.58],[.57,.4],[.68,.2],[.52,0],[.15,0],[0,.14]]],
    T: [[[0,1],[.7,1]],[[.35,1],[.35,0]]],
    U: [[[0,1],[0,.2],[.17,0],[.53,0],[.7,.2],[.7,1]]],
    V: [[[0,1],[.35,0],[.7,1]]],
    X: [[[0,0],[.7,1]],[[0,1],[.7,0]]],
    Z: [[[0,1],[.7,1],[0,0],[.7,0]]],
    W: [[[0,1],[.13,0],[.37,.68],[.59,0],[.72,1]]],
    Y: [[[0,1],[.35,.52],[.7,1]],[[.35,.52],[.35,0]]],
};

export function airlineLettering(text, center, bottom, height, length, side, spacing = 1.04) {
    const paths = [];
    for (let i = 0; i < text.length; i++) for (const path of glyphs[text[i]] ?? [])
        paths.push(path.map(([x,y]) => [center + side * ((i - text.length/2) * spacing + x) * height / length, bottom + y * height]));
    return paths;
}

// Fin coordinates run from leading to trailing edge and from root to tip.
// Stripes and emblems stretch with the chord and the sweep of the fin.
export function drawAirlineFin(id, patch, accent) {
    const red = "#d92339", gold = "#f7bd35", navy = "#122958", sky = "#64b8eb";
    const lerp = (a,b,t) => a + (b-a)*t;
    const band = (a,b,c,d,color,bow=0,layer=1) =>
        patch(color, (u,v) => [u,lerp(lerp(a,b,u),lerp(c,d,u),v) + bow*Math.sin(Math.PI*u)],layer);
    const stripe = (a,b,c,d,color,layer=1) =>
        patch(color, (u,v) => [lerp(lerp(a,b,v),lerp(c,d,v),u),v],layer);
    const disc = (color,radius,inner=0,layer=1) => patch(color,(u,v) => {
        const a = u * 2*Math.PI, r = lerp(inner,radius,v), y = Math.sin(a)*r*.53;
        return [.49 + r*Math.cos(a) - y*.58,.59+y];
    },layer,32);
    function stroke(color,points,width,layer=2) {
        for (let i=1; i<points.length; i++) {
            const [x,y]=points[i-1],[x2,y2]=points[i];
            const a = Math.atan2(2*(y2-y),x2-x);
            patch(color,(u,v) => [lerp(x,x2,u)-Math.sin(a)*(v-.5)*width,
                lerp(y,y2,u)+Math.cos(a)*(v-.5)*width/2],layer,6);
        }
    }
    switch (id) {
        case "iberia":
            band(-.12,.32,.13,.6,"#ec7821",.042);
            band(-.22,.095,-.02,.385,"#ffbd21",.053,2);
            band(-.32,-.19,-.13,.117,white,.022,3);
            break;
        case "american":
            for (let i=0;i<13;i++) band(i/13-.09,i/13+.04,(i+1)/13-.09,(i+1)/13+.04,
                i%2 ? white : i<7 ? red : "#368bbd",.02);
            stripe(.64,1,.76,1,"#96334f",2);
            break;
        case "delta":
            band(.21,.54,.68,.54,red);
            band(.68,.54,1,.54,"#a20e34");
            break;
        case "united":
            for (let i=0;i<5;i++) band(.1+i*.21,-.15+i*.19,.13+i*.21,-.11+i*.19,sky,.07);
            for (let i=0;i<5;i++) patch(sky,(u,v) =>
                [i*.218+.14-.54*v+.31*Math.sin(Math.PI*v) + .036*u,v],2);
            break;
        case "southwest":
            band(-.2,.08,.42,.73,red,-.07);
            band(.42,.73,.62,.96,gold,-.07);
            for(const h of [.42,.62]) band(h-.018,h+.296,h+.018,h+.332,white,-.07,2);
            break;
        case "airCanada":
            disc(red,.4);
            stroke("#181b1e",[[.47,.45],[.5,.73]],.065);
            for (const dx of [-1,1]) {
                stroke("#181b1e",[[.48,.52],[.49+dx*.28,.61]],.11);
                stroke("#181b1e",[[.49,.55],[.47+dx*.15,.69]],.09);
            }
            break;
        case "airFrance":
            stripe(.06,.21,.3,.48,accent); stripe(.26,.4,.54,.71,accent);
            stripe(.45,.58,.77,.9,accent); stripe(.65,.82,.96,1.12,red);
            break;
        case "lufthansa":
            disc(white,.416,.382);
            stroke(white,[[.18,.63],[.31,.61],[.44,.55],[.73,.53]],.043);
            stroke(white,[[.4,.57],[.46,.64],[.73,.69]],.066);
            stroke(white,[[.43,.58],[.69,.62]],.055);
            break;
        case "klm":
            for(let i=0;i<4;i++) stripe(.22+i*.16,.31+i*.16,-.3+i*.16,-.21+i*.16,accent);
            for (let i=0;i<4;i++) stroke(accent,[[.24+i*.17,.57],[.25+i*.17,.59]],.105);
            stroke(accent,[[.19,.52],[.84,.52]],.082);
            stroke(accent,[[.39,.69],[.61,.69]],.065);
            stroke(accent,[[.5,.64],[.5,.74]],.071);
            break;
        case "emirates":
            band(.19,.02,.44,.22,"#151619",.06);
            band(.65,.42,.9,.62,"#00884f",.07);
            stripe(0,.18,0,.58,red,2);
            break;
        case "easyjet":
            stroke(white,[[.18,.41],[.78,.74]],.13);
            stroke(white,[[.32,.35],[.88,.66]],.085);
            break;
        case "qantas":
            stroke(white,[[.04,.27],[.43,.38],[.65,.53],[.51,.66],[.31,.71],[.2,.69]],.093);
            stroke(white,[[.42,.38],[.5,.53],[.57,.57]],.18);
            stroke(white,[[.53,.43],[.84,.32]],.058);
            break;
        case "ana":
            stripe(.76,.92,1,1.13,sky);
            for(const path of airlineLettering("ANA",.48,.56,.206,1,1))
                stroke(white,path.map(([x,y]) => [x-(y-.65)*.58,y*.58+.22]),.046);
            break;
        case "jal":
            disc(red,.4); stroke(white,[[.18,.65],[.45,.56],[.73,.69]],.066);
            stroke(white,[[.45,.56],[.4,.68],[.52,.73]],.065); break;
        case "turkish":
            disc(white,.418,.38); stroke(white,[[.31,.71],[.56,.53],[.76,.54]],.13);
            stroke(white,[[.44,.58],[.32,.48]],.11); break;
        case "singapore":
            for(let i=0;i<3;i++) stroke(gold,[[.08,.37+i*.058],[.45,.37+i*.058],[.87,.67+i*.058]],.067);
            stroke(gold,[[.47,.37],[.23,.28]],.06); break;
        case "ryanair":
            stroke(gold,[[.23,.69],[.43,.65],[.87,.7]],.078);
            stroke(gold,[[.23,.69],[.38,.4],[.5,.32],[.87,.7]],.061);
            for (let i=1;i<=5;i++) stroke(gold,[[.35+i*.077,.65],[.4+i*.074,.29+i*.063]],.025);
            break;
        case "cathay":
            band(.62,.74,.72,.74,white,-.16); band(.32,.74,.39,.74,white,-.05); break;
        case "qatar":
            stroke("#711e42",[[.96,.84],[.28,.57],[.14,.45],[.52,.51],[.86,.31]],.083);
            stroke("#711e42",[[.86,.86],[.3,.6],[.46,.46]],.064); break;
        case "jetBlue":
            for (let i=0;i<5;i++) for(let j=0;j<4;j++) {
                patch([sky,navy,"#2074b7",white][(i+3*j)%4],(u,v) => [(i+u)/5,(j+v)/4],1,6);
            }
            break;
    }
}
