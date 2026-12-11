import {BoxGeometry, CylinderGeometry, RingGeometry, SphereGeometry, Vector3} from "three";

// Local axes: x is port, y is up, z is forward. Structures and fittings are
// silhouette approximations. The hull and waterplane have separate dimensions.
export function buildNavalShip(p, parts) {
    const {hull, loft, house, box, part, detail, rod, rail, mast, dome, stack, landingMark, level} = parts;
    const {length:L,beam:B,freeboard:F} = p;
    const grey=p.houseColor, steel="#889393", dark="#434b4d", glass="#344b55", white="#dfdfd6";
    const vec=(x,y,z)=>new Vector3(x,y,z);
    function rect(name,color,x,y,z,w,h,d) {box(name,color,x*B,y,z*L,w*B,h,d*L);}
    function line(name,color,x1,z1,x2,z2,y,width) {
        const dx=(x2-x1)*B,dz=(z2-z1)*L;
        const geo=new BoxGeometry(width,.018,Math.hypot(dx,dz));
        geo.rotateY(Math.atan2(dx,dz));
        detail(name,geo.translate((x1+x2)*B/2,y,(z1+z2)*L/2),color);
    }
    function outlinedDeck(name,corners,y,width) {
        corners.forEach(([x,z],i)=>{
            const [nx,nz]=corners[(i+1)%corners.length];
            line(name,white,x,z,nx,nz,y,width);
        });
    }
    function frontWindows(x,z,w,y,h,count) {
        for(let i=0;i<count;i++) rect("Bridge glazing",glass,x+w*((i+.5)/count-.5),y,z,w/count*.80,h,.002);
    }
    function slats(x,z,w,y,height,number) {
        rect("Vent surround",dark,x,y,z,w,height,.004);
        for(let i=1;i<number;i++) rect("Louver slats",steel,x,y-height/2+height*i/number,z+.0023,w*.94,.042,.0013);
    }
    function poles(x,z,y1,y2,spacing,levels) {
        const half=spacing*B/2;
        for(const sign of [-1,1]) {
            rod("Mast supports",grey,vec(x*B+sign*half,y1,z*L),vec(x*B+sign*half*.16,y2,z*L-.018*L),B*.012);
        }
        for(let i=0;i<levels;i++) {
            const a=i/levels,b=(i+1)/levels;
            const wa=half*(1-a*.84),wb=half*(1-b*.84);
            for(const sign of [-1,1]) rod("Mast lattice",steel,vec(x*B+sign*wa,y1+(y2-y1)*a,(z-.018*a)*L),
                vec(x*B-sign*wb,y1+(y2-y1)*b,(z-.018*b)*L),B*.004);
        }
    }
    function rollers(x,z,y,width,count) {
        for(let i=0;i<count;i++) {
            const shape=new CylinderGeometry(B*.018,B*.023,B*.052,12);
            detail("Mooring bitts",shape.translate((x+(i-(count-1)/2)*width)*B,y+B*.026,z*L),dark);
        }
    }
    function railSection(points) {rail(points.map(([x,y,z])=>[x*B,y,z*L]));}
    function roofRail(x,z,w,d,y) {
        railSection([[x-w/2,y,z-d/2],[x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2]]);
    }
    function hangar(z,width,height,doorCount) {
        for(let i=0;i<doorCount;i++) {
            const cx=width*((i+.5)/doorCount-.5),w=width/doorCount*.90;
            rect("Hangar door recess",dark,cx,F+height*.5,z,w,height,.003);
            for(let j=0;j<9;j++) rect("Shutter slats","#747f80",cx,F+height*(j+.5)/9,z-.0022,w*.97,height*.093,.0018);
        }
    }
    function circleMarks(z,d) {
        landingMark(z,d);
        const radius=B*d/2, y=F+.045;
        for(const x of [-1,1]) rect("Landing H",white,x*radius*.19/B,y,z,.013,.015,radius*.54/L);
        rect("Landing H",white,0,y,z,radius*.38/B,.015,.013*B/L);
        for(const x of [-1,1]) line("Deck guide",white,x*d*.57,-.47,x*d*.57,-.279,y,.12);
    }
    function hullNumbers(stations) {
        if (!p.hullNumber) return;
        const digits=String(p.hullNumber), patterns=["abcdef","bc","abged","abgcd","fgbc","afgcd","afgecd","abc","abcdefg","abfgcd"];
        const lines={a:[0,2,1,2],b:[1,2,1,1],c:[1,1,1,0],d:[1,0,0,0],e:[0,0,0,1],f:[0,1,0,2],g:[0,1,1,1]};
        const y0=F*.26, h=Math.min(F*.22,1.3), step=h*.80;
        // Interpolate the topside at the painted height on each station. Rake
        // changes both longitudinal and transverse position at the waterline.
        const surface=stations.map(r=>{
            const f=(y0+h)/r.edge[1][1], edge=r.edge[1], water=r.water[1];
            return [water[2]+(edge[2]-water[2])*f,water[0]+(edge[0]-water[0])*f];
        });
        for(const side of [-1,1]) {
            function point(i,u,v) {
                const z=L*.313+side*((i-(digits.length-1)/2)*step+(u-.5)*h*.58);
                const j=Math.max(1,surface.findIndex(row=>row[0]>=z)), a=surface[j-1], b=surface[j];
                const x=a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0]);
                return vec(side*(x+.045+.06*(v-1)),y0+h*v,z);
            }
            Array.from(digits).forEach((digit,i)=>{
                for(const segment of patterns[Number(digit)]) {
                    const [u,v,a,b]=lines[segment];
                    rod("Hull number",white,point(i,u,v),point(i,a,b),h*.077);
                }
            });
        }
    }
    function deckGear(deckHeight) {
        for(const side of [-1,1]) {
            rollers(.21*side,-.46,F,.09,2);
            rollers(.25*side,.32,deckHeight(.32),.10,2);
        }
    }
    function boat(x,z,y) {
        const shape=new SphereGeometry(1,16,8);
        shape.scale(.047*B,.68,.026*L);
        detail("Rescue boat collar",shape.translate(x*B,y,z*L),"#444d50");
        rect("Rescue boat tub","#aaa89b",x,y+.2,z,.082,.55,.043);
        rect("Rescue boat console",grey,x,y+.8,z+.006,.04,.65,.011);
        for(const off of [-.019,.019]) {
            const foot=vec((x-Math.sign(x)*.06)*B,y-.9,(z+off)*L);
            rod("Boat davits",grey,foot,vec(x*B,y+1.45,(z+off)*L),.155);
        }
    }

    if(p.shipStyle==="burke") {
        const deck=hull({name:"Main hull",wlBeam:59/66,keel:2/3,wlLength:143.5608/155.29});
        const fairing=new SphereGeometry(1,28,16);
        fairing.scale(.17*B,.25*p.draft,.064*L);
        part("Underbow fairing",fairing,"#81473d",0,-.75*p.draft,.329*L);
        for(const side of [0,1]) rail(deck.slice(0,-1).map(row=>[row[side][0]*.982,row[side][1],row[side][2]]));
        house("Forward deckhouse",0,.073,.84,.32,0,1.16,.82);
        house("Bridge block",0,.144,.75,.151,1.16,.69,.76);
        house("Pilothouse",0,.160,.61,.098,1.85,.37,.86);
        frontWindows(0,.206,.40,level(2.07),.58,7);
        for(const side of [-1,1]) {
            for(let i=0;i<4;i++) rect("Bridge glazing",glass,side*.287,level(2.07),.136+i*.012,.006,.56,.008);
            house("Bridge wing",side*.33,.146,.16,.055,1.67,.15,.94);
            railSection([[side*.39,level(1.82),.123],[side*.39,level(1.82),.168],[side*.32,level(1.82),.168]]);
            dome(side*.255,.065,1.18,.060);
            boat(side*.365,-.038,level(.30));
        }
        house("Bridge overhang",0,.160,.63,.103,2.22,.08,.98);
        poles(0,.075,level(1.16),level(4.23),.48,4);
        mast(0,.059,3.83,1.36);
        for(const [h,w] of [[2.63,.56],[3.28,.43],[4.02,.29]]) {
            house("Mast platform",0,.069,w,.028,h,.075,1);
            for(const side of [-1,1]) rod("Mast platform braces",grey,
                vec(0,level(h-.23),.066*L),vec(side*w*B*.46,level(h),.071*L),.105);
        }
        house("Lower aft deckhouse",0,-.055,.59,.14,0,.95,.86);
        house("Aft helicopter hangar",0,-.159,.86,.217,0,1.12,.91);
        hangar(-.268,.76,level(.91)-F,2);
        roofRail(0,-.203,.69,.074,level(1.12));
        dome(0,-.201,1.12,.093);
        stack(0,-.002,.46,.080,1.16,1.38);
        stack(0,-.116,.44,.082,1.12,1.14);
        for(const z of [-.002,-.116]) {
            const y=level(z<-.1?2.38:2.65);
            for(const side of [-1,1]) {
                const rim=new CylinderGeometry(.082*B,.089*B,.45,20);
                detail("Funnel outlets",rim.translate(side*.091*B,y,z*L),dark);
            }
        }
        slats(0,.229,.43,level(.63),2.5,7);
        house("Foredeck housing",0,.322,.29,.049,.27,.42,.60);
        function deckHeight(z) {
            const rows=deck.stations, i=rows.findIndex(r=>r.cap[0][2]>=z*L);
            if (i<=0) return rows[i<0?rows.length-1:0].cap[0][1];
            const a=rows[i-1].cap[0], b=rows[i].cap[0];
            return a[1]+(b[1]-a[1])*(z*L-a[2])/(b[2]-a[2]);
        }
        const hatchDepth=.043*L, aft=deckHeight(.265-.0215), fore=deckHeight(.265+.0215);
        const hatch=new BoxGeometry(.36*B,.22,hatchDepth);
        hatch.rotateX(-Math.atan2(fore-aft,hatchDepth));
        detail("Forecastle hatch coamings",hatch.translate(0,(aft+fore)/2+.11,.265*L),steel);
        circleMarks(-.355,.69);
        hullNumbers(deck.stations);
        deckGear(deckHeight);
        return;
    }
    if(p.shipStyle==="independence") {
        const center=hull({name:"Center hull",span:.36,deck:.85});
        hullNumbers(center.stations);
        for(const side of [-1,1]) hull({name:"Side hull",span:.119,run:.65,x:side*.4405,z:-.175,deck:.85,keel:.70});
        const cross=[[-.5,.39],[-.448,.486],[-.22,.498],[-.03,.48],[.10,.34],[.19,.20],[.26,.141]];
        loft("Trimaran cross deck",cross.map(([z,w])=>[
            [-w*B,F,z*L],[-w*B,F*.78,z*L],[-w*.74*B,F*.68,z*L],
            [w*.74*B,F*.68,z*L],[w*B,F*.78,z*L],[w*B,F,z*L]
        ]),p.hullColor);
        loft("Aviation deck",cross.map(([z,w])=>[
            [-w*B,F+.008,z*L],[-w*B,F-.010,z*L],[w*B,F-.010,z*L],[w*B,F+.008,z*L]
        ]),p.deckColor);
        house("Hangar and faceted deckhouse",0,.010,.86,.416,0,1.37,.52);
        house("Forward pilothouse",0,.129,.52,.189,1.05,.44,.72);
        frontWindows(0,.209,.30,level(1.37),.71,8);
        house("Pilothouse roof",0,.131,.40,.146,1.49,.065,.96);
        hangar(-.200,.63,level(.85)-F,1);
        for(const side of [-1,1]) {
            for(let i=0;i<7;i++) rect("Side ventilation slots",dark,side*(.36-i*.003),level(.54),-.089+i*.010,.008,1.12,.005);
            dome(side*.181,.032,1.41,.046);
            rollers(side*.34,-.43,F,.06,2);
            railSection(cross.slice(0,5).map(([z,w])=>[side*w*.98,F,z]));
            house("Shoulder intake",side*.28,-.049,.097,.082,.88,.22,.87,dark);
        }
        poles(0,.049,level(1.37),level(3.63),.32,3);
        mast(0,.035,3.27,1.18);
        house("Foremast platform",0,.043,.32,.035,2.35,.11);
        circleMarks(-.346,.52);
        return;
    }
    // The beam at the waterplane is 134 ft. The asymmetrical deck reaches
    // 252 ft. It overhangs the hull on both sides and over the transom.
    hull({name:"Carrier hull",span:40.84/76.8,run:.977,wlBeam:1,wlLength:(316.99/332.85)/.977,deck:.74});
    const stations=[[-.5,.221,.206],[-.464,.312,.234],[-.39,.389,.287],[-.273,.438,.30],
        [-.173,.457,.384],[-.09,.47,.47],[.023,.53,.47],[.115,.505,.446],[.225,.438,.413],
        [.291,.368,.376],[.339,.273,.324],[.471,.220,.268],[.5,.196,.217]];
    loft("Flight deck overhang",stations.map(([z,left,right])=>[
        [-right*B,F,z*L],[-right*B,F*.946,z*L],[-right*.80*B,F*.81,z*L],
        [left*.80*B,F*.81,z*L],[left*B,F*.946,z*L],[left*B,F,z*L]
    ]),p.hullColor);
    loft("Angled flight deck",stations.map(([z,left,right])=>[
        [-right*B,F+.008,z*L],[-right*B,F-.008,z*L],[left*B,F-.008,z*L],[left*B,F+.008,z*L]
    ]),p.deckColor);
    for(const [za,zb,x] of [[-.22,-.155,-.345],[-.04,.032,-.415],[.142,.207,-.350],[-.30,-.233,.361]]) {
        outlinedDeck("Deck elevator outline",[[x-.041,za],[x+.041,za],[x+.041,zb],[x-.041,zb]],F+.045,.32);
    }
    for(const offset of [-.064,.064]) line("Angled landing strip",white,-.078+offset,-.476,.342+offset,.217,F+.05,.57);
    for(let i=0;i<18;i++) {
        const a=i/18,b=a+.028;
        line("Runway center dashes","#cdaa67",-.078+.420*a,-.476+.693*a,-.078+.420*b,-.476+.693*b,F+.07,.64);
    }
    for(const x of [-.095,.079]) {
        line("Bow track paint","#cecec2",x,.154,x,.470,F+.055,.59);
        line("Bow deck guide","#dbc07f",x+.015,.168,x+.015,.457,F+.05,.23);
    }
    house("Island lower galleries",-.32,-.045,.151,.179,0,.67,.83);
    house("Island navigation bridge",-.326,-.02,.147,.131,.65,.30,.84);
    house("Island flight control",-.302,-.068,.138,.081,.97,.29,.88);
    frontWindows(-.326,.039,.096,level(.87),1.20,8);
    frontWindows(-.302,-.033,.096,level(1.15),1.03,7);
    for(const [h,d] of [[.66,.167],[.97,.129],[1.26,.080]]) house("Gallery catwalk",-.32,-.046,.157,d,h,.035,.96);
    poles(-.321,-.039,level(1.23),level(2.29),.103,3);
    mast(-.321,-.048,1.88,.86);
    mast(-.297,-.118,.58,1.40);
    dome(-.274,-.027,.95,.032);dome(-.326,-.083,1.26,.022);
    for(const side of [-1,1]) {
        const x=side*.253;
        for(let i=0;i<9;i++) {
            const z=-.36+i*.080;
            house("Hull gallery",x,z,.044,.046,-.29,.09,.96);
            rect("Gallery recess",dark,x,F*.73,z,.046,F*.062,.037);
        }
    }
}
