import {BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, SphereGeometry, Vector3} from "three";

// x and z are fractions of beam and length. Vertical stations are fractions
// of freeboard above the waterline and of draft below it. The two hulls have
// independent sections, but share panel shading, deck paint and fittings.
export function buildLittoralShip(p, {part, loft, box, detail, rail, rod, landingMark}) {
    const {length:L,beam:B,freeboard:F,draft:D,hullColor:hull,houseColor:house,deckColor:deck} = p;
    const tri = p.shipStyle === "independence";
    const sides = [-1,1], white = "#dddcd4", glass = "#1b3546", black = "#18212b", steel = "#56616c", seam = "#424d57";
    const scale = Math.min(L/120,B/17,F/6);
    const point = (x,y,z) => new Vector3(B*x,y<0 ? D*y : F*y,L*z);
    const mix = (a,b,f) => a+(b-a)*f;
    function block(name,color,x,y,z,w,h,d) {
        box(name,color,x*B,y*F,z*L,w*B,h*F,d*L);
    }
    function bar(name,color,a,b,r) {
        rod(name,color,point(...a),point(...b),scale*r);
    }
    function post(name,color,x,y,z,r,h,taper=1) {
        detail(name,new CylinderGeometry(r*scale*taper,r*scale,h*F,16).translate(x*B,(y+h/2)*F,z*L),color);
    }
    function globe(x,y,z,r) {
        post("Dome support",steel,x,y,z,r*.82,r*.45*scale/F);
        detail("Dome",new SphereGeometry(r*scale,16,10).translate(x*B,y*F+r*scale,z*L),"#cbd0d2");
    }
    function fence(path) {
        rail(path.map(a => point(...a).toArray()));
    }
    function slab(name,color,stations) {
        loft(name,stations.map(([z,w,y,t,h]) => [[-t*B,h*F,z*L],[-w*B,y*F,z*L],
            [w*B,y*F,z*L],[t*B,h*F,z*L]]),color);
    }

    // Plating, painted regions and openings are geometry with vertex colors.
    // Draw each continuous skin in one batch, including both port and starboard.
    let positions = [], colors = [];
    const palette = new Map();
    function polygon(vertices,color,shade) {
        if (!palette.has(color)) palette.set(color,new Color(color));
        const {r,g,b:blue} = palette.get(color);
        for (let i=2;i<vertices.length;i++) {
            for (const v of [vertices[0],vertices[i-1],vertices[i]]) {
                positions.push(v.x,v.y,v.z);
                colors.push(r*shade,g*shade,blue*shade);
            }
        }
    }
    function face(a,b,c,d,color,shade=1) { polygon([a,b,c,d],color,shade); }

    // Cut across plate boundaries so the diagonal bands run continuously
    // around the chine and up onto the inclined superstructure.
    function split(poly,distance) {
        const halves=[[],[]];
        for(let i=0;i<poly.length;i++) {
            const a=poly[i], b=poly[(i+1)%poly.length], u=distance(a), v=distance(b);
            if (u<=0) halves[0].push(a);
            if (u>=0) halves[1].push(a);
            if (u*v<0) {
                const edge=a.clone().lerp(b,u/(u-v));
                for(const half of halves) half.push(edge);
            }
        }
        return halves;
    }
    function camouflage(poly,color,shade) {
        const diagonal=v=>v.z/L+.046*v.y/F;
        for (const [start,end,peak] of [[-.117,.016,1.36],[.188,.309,.89]]) {
            const [plain,rest]=split(poly,v=>diagonal(v)-start);
            polygon(plain,color,shade);
            const [band,next]=split(rest,v=>diagonal(v)-end);
            const [low,high]=split(band,v=>v.y/F-peak+.95*(v.z/L-start));
            polygon(low,"#283340",shade);
            polygon(high,color,shade*.59);
            poly=next;
        }
        polygon(poly,color,shade);
    }
    function finish(name) {
        const geo = new BufferGeometry();
        geo.setAttribute("position",new Float32BufferAttribute(positions,3));
        geo.setAttribute("color",new Float32BufferAttribute(colors,3));
        geo.computeVertexNormals();
        const mesh = part(name,geo,"#ffffff");
        mesh.material.vertexColors = true;
        positions = []; colors = [];
    }
    // A consistent, subtle difference between individual aluminium plates.
    let seed = 37;
    function tone() {
        seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
        return .94+.12*(seed/4294967296);
    }
    // Each row gives z, lower half-width and height, upper half-width
    // and height, and optionally the longitudinal position of the lower edge.
    function sidesOf(rows,color,panels=1,paint=false) {
        const paintPlate = paint && p.disruptivePaint ? camouflage : polygon;
        for (let i=1;i<rows.length;i++) {
            const a=rows[i-1], b=rows[i];
            for (const s of sides) {
                const station = (row,v) => point(s*mix(row[1],row[3],v),mix(row[2],row[4],v),mix(row[5]??row[0],row[0],v));
                const count = Math.max(1,Math.round((b[0]-a[0])*39));
                for (let j=0;j<panels;j++) {
                    const v=j/panels, w=(j+1)/panels;
                    const near=station(a,v),far=station(b,v),top=station(a,w),end=station(b,w);
                    for(let k=0;k<count;k++) {
                        const u=k/count, t=(k+1)/count;
                        const l=near.clone().lerp(far,u), r=near.clone().lerp(far,t);
                        const h=top.clone().lerp(end,u), q=top.clone().lerp(end,t);
                        paintPlate(s>0 ? [l,h,q,r] : [r,q,h,l],color,tone());
                    }
                }
            }
        }
    }
    function cap(row,front,color) {
        const [z,a,y,b,h,f=z]=row;
        const l=point(-a,y,f),r=point(a,y,f),u=point(-b,h,z),v=point(b,h,z);
        if (front) face(l,r,v,u,color);
        else face(r,l,u,v,color);
    }
    function surface(rows,color,panels=1,paint=false) {
        sidesOf(rows,color,panels,paint);
        cap(rows[0],false,color);
        cap(rows.at(-1),true,color);
    }
    // Closed central hull. The bow rake, waterline and keel are separate
    // curves so the draft control cannot distort the above-water profile.
    function hullBody(stations) {
        const bottom=[],belt=[],upper=[],tops=[];
        for (const [z,w,y,chine,breakY,water,rake] of stations) {
            const f=z-rake;
            bottom.push([f,water*.62,-1,water,0,f-Math.max(0,rake*.28)]);
            belt.push([z,water,0,chine,breakY,f]);
            upper.push([z,chine,breakY,w,y]);
            tops.push([z,w,y]);
        }
        surface(bottom,black);
        surface(belt,hull,3,true);
        surface(upper,tri ? hull : house,4,true);
        for(let i=1;i<tops.length;i++) {
            const [z,w,y]=tops[i-1], [f,t,h]=tops[i];
            face(point(-w,y,z),point(-t,h,f),point(t,h,f),point(w,y,z),deck);
            const a=bottom[i-1], b=bottom[i];
            face(point(-a[1],-1,a[5]),point(a[1],-1,a[5]),point(b[1],-1,b[5]),point(-b[1],-1,b[5]),black);
        }
        finish(tri ? "Center hull" : "Monohull");
        if (p.hullNumber) bowNumber(tri ? belt : upper);
    }

    // Project the strokes onto the raked bow using the same section lines
    // as the plating. In particular the digits should stay on both sides
    // when editing beam, length or freeboard.
    function bowNumber(rows) {
        const digits = String(p.hullNumber);
        const strokes = ["abcdef","bc","abged","abcgd","fgbc","afgcd","afgecd","abc","abcdefg","abcdfg"];
        const lines = {a:[0,2,1,2],b:[1,2,1,1],c:[1,1,1,0],d:[1,0,0,0],e:[0,0,0,1],f:[0,1,0,2],g:[0,1,1,1]};
        for (const s of sides) {
            function at(i,u,v) {
                const z=(tri ? .412 : .39)-s*(i-(digits.length-1)/2+(u-.5)*.72)*.014;
                const y=tri ? .113+.112*v : 1.086+.094*v;
                const section = ([f,a,l,b,h,r=f]) => {
                    const t=(y-l)/(h-l);
                    return [mix(r,f,t),mix(a,b,t)];
                };
                const edges=rows.slice(-5).map(section);
                const j=edges.findIndex(e=>e[0]>=z);
                const [z1,x1]=edges[j-1], [z2,x2]=edges[j];
                return point(s*(mix(x1,x2,(z-z1)/(z2-z1))+.002),y,z);
            }
            Array.from(digits).forEach((d,i)=>{
                for(const key of strokes[d]) {
                    const [a,b,c,h]=lines[key];
                    rod("Hull number",white,at(i,a,b),at(i,c,h),scale*(tri ? .151 : .091));
                }
            });
        }
    }
    function trimaran() {
        hullBody([
            [-.487,.143,.66,.145,.36,.132,0],[-.24,.164,.66,.172,.36,.147,0],
            [.02,.173,.66,.182,.36,.15,0],[.124,.16,1,.182,.37,.14,0],
            [.23,.124,1,.151,.39,.114,.003],[.324,.09,1,.111,.41,.079,.009],
            [.405,.056,.81,.073,.43,.046,.022],[.477,.024,.59,.031,.448,.012,.037],
            [.5,.012,.51,.014,.46,.003,.049],
        ]);
        // The long open tunnels on either side of the center hull run
        // right through the transom. The outriggers end near midships.
        for(const s of sides) {
            const rows=[[-.487,.481,.396,.001],[-.415,.498,.385,0],[-.17,.5,.385,0],
                [-.044,.5,.395,.006],[.009,.498,.426,.012],[.045,.487,.482,.004]];
            const ring = points => (s<0 ? points.reverse():points).map(([x,y,f])=>point(s*x,y,f).toArray());
            const lower=[], upper=[];
            for (const [z,w,t,rake] of rows) {
                const inside=[mix(t,w,.1),.045,z-rake], outside=[mix(t,w,.95),.045,z-rake];
                lower.push(ring([inside,[mix(t,w,.2),-.81,z-rake],[mix(t,w,.84),-.81,z-rake],outside]));
                upper.push(ring([[t,.385,z],inside,outside,[w,.385,z]]));
            }
            loft("Side hull",lower,black);
            loft("Outrigger plating",upper,hull);
        }
        const shoulders=[[-.487,.481,.385,.43,1],[-.415,.498,.385,.437,1],[-.17,.5,.385,.437,1],
            [-.044,.5,.385,.437,1],[.009,.498,.385,.434,1],[.045,.487,.385,.408,1],
            [.124,.211,.37,.16,1]];
        surface(shoulders,hull,5);
        for(let i=1;i<shoulders.length;i++) {
            const [z,w,y,t]=shoulders[i-1], [f,u,h,v]=shoulders[i];
            face(point(-w,y,z),point(w,y,z),point(u,h,f),point(-u,h,f),seam);
            face(point(-t,1,z),point(-v,1,f),point(v,1,f),point(t,1,z),hull,.77);
        }
        finish("Trimaran cross deck");
        // Recessed transom doors and framing across the stern.
        block("Transom recess",seam,0,.61,-.488,.269,.43,.002);
        block("Stern ramp",hull,0,.587,-.49,.236,.334,.002);
        for (let i=-3;i<=3;i++) block("Ramp ribs",steel,i*.032,.585,-.492,.003,.32,.002);
        for(const s of sides) {
            block("Transom vents",seam,s*.298,.714,-.489,.108,.134,.003);
            for(let i=0;i<4;i++) block("Stern slats",hull,s*.298,.66+i*.033,-.491,.107,.01,.002);
        }
        slab("Aviation deck",hull,[[-.5,.456,.976,.48,1],[-.15,.456,.976,.48,1],[-.135,.433,.976,.434,1]]);
        const cabin=[[-.146,.342,1,.294,1.676],[-.046,.355,1,.293,1.676],
            [.032,.395,1,.292,1.676],[.08,.315,1,.225,1.676],[.126,.16,1,.137,1.676]];
        deckhouse(cabin,2);
        for (const s of sides) {
            // Side bays follow the inward lean of the outer plating.
            const wall=(z,y)=>point(s*(.501-.063*(y-.385)/.615),y,z);
            const opening=(z,y,w,h,color)=>{
                const corners=[wall(z-w,y-h),wall(z-w,y+h),wall(z+w,y+h),wall(z+w,y-h)];
                face(...(s<0?corners.reverse():corners),color);
            };
            for(const z of [-.294,-.043]) for(let j=0;j<4;j++) for(let k=0;k<2;k++)
                opening(z+j*.012,.76+.079*k,.0049,.029,steel);
            opening(-.389,.665,.033,.132,black);
            opening(-.34,.61,.007,.063,seam);
            for(let j=0;j<4;j++) opening(-.145+j*.015,.79,.004,.029,seam);
            block("Recess sill",steel,s*.481,.537,-.389,.011,.026,.067);
            bar("Tender",steel,[s*.47,.617,-.41],[s*.47,.617,-.373],.39);
            block("Tender cabin",house,s*.47,.666,-.386,.018,.062,.015);
            fence([[-.434*s,1,-.14],[-.431*s,1,.016],[-.4*s,1,.044]]);
            for(const z of [-.125,-.115,-.105,-.095])
                post("Deck fittings",white,s*.382,1,z,.41,.084);
        }
        finish("Hull openings");
        bridge(.029,.128,.26,1.56,1.73);
        block("Roof service strip",deck,0,1.684,-.067,.149,.011,.117);
        slab("Bridge crown",house,[[.001,.185,1.67,.152,1.99],[.06,.177,1.67,.145,1.99],[.092,.053,1.67,.032,1.99]]);
        for(const s of sides) {
            globe(s*.201,1.727,.043,1.09);
            bar("Mast legs",steel,[s*.105,1.982,.041],[s*.023,2.59,.046],.19);
            bar("Mast braces",steel,[s*.081,1.98,.008],[s*.023,2.59,.046],.145);
            for (let j=0;j<3;j++) block("Roof vents",black,.145*s,1.688,-.068+j*.014,.084,.023,.011);
        }
        post("Mast base",white,0,1.98,.046,1.34,.17,.57);
        mast(.046,2.49,3.08,.32);
        globe(0,2.59,.046,.76);
        block("Aft platform",house,0,1.72,-.116,.185,.069,.051);
        post("Aft pedestal",steel,0,1.75,-.119,1.1,.161);
        globe(0,1.90,-.119,.92);
        bar("Mast rear stay",steel,[0,1.687,-.046],[0,2.57,.046],.12);
        fence([[-.284,1.677,-.025],[-.284,1.677,-.14],[.284,1.677,-.14],[.284,1.677,-.025]]);
        flightDeck(-.499,-.147,.426);
        foredeck([[.124,.149],[.23,.12],[.324,.088]],.288,1);
    }
    function freedom() {
        hullBody([
            [-.5,.474,.82,.489,.56,.456,0],[-.464,.483,1,.5,.61,.453,0],
            [-.16,.484,1,.5,.64,.445,0],[-.045,.466,1.12,.5,.76,.435,0],
            [.137,.429,1.22,.481,.87,.405,.008],[.228,.397,1.24,.441,.95,.354,.019],
            [.313,.343,1.285,.367,.99,.28,.032],[.385,.258,1.336,.26,1.02,.184,.046],
            [.454,.134,1.414,.115,1.04,.079,.058],[.488,.061,1.462,.039,1.055,.02,.064],
            [.5,.016,1.485,.008,1.077,.002,.066],
        ]);
        const cabin=[[-.161,.48,1,.393,2.216],[-.098,.479,1,.391,2.216],
            [-.092,.478,1,.36,2.68],[.089,.47,1,.343,2.68],
            [.137,.44,1.18,.326,2.68],[.184,.422,1.21,.255,2.53],[.22,.287,1.232,.193,2.36]];
        deckhouse(cabin,1);
        bridge(.135,.221,.354,2.089,2.395);
        block("Hangar roof",steel,0,2.244,-.129,.54,.055,.048);
        post("Aft pedestal",house,0,2.272,-.128,1.18,.169);
        globe(0,2.43,-.128,.81);
        block("Roof well",black,0,2.686,-.009,.39,.01,.038);
        block("Bridge roof",steel,0,2.715,.133,.44,.073,.024);
        for (const s of sides) {
            block("Bridge wing",house,s*.384,1.94,.156,.147,.078,.037);
            fence([[s*.449,1.98,.139],[s*.449,1.98,.171],[s*.319,1.98,.171]]);
            globe(s*.27,2.41,.175,.76);
            globe(s*.301,2.68,.067,.62);
            fence([[s*.32,2.68,-.087],[s*.32,2.68,.126],[s*.202,2.68,.141]]);
            bar("Aerial",steel,[s*.242,2.69,.009],[s*.263,3.61,.005],.042);
            block("Roof hatch",steel,s*.191,2.696,-.059,.275,.032,.042);
            block("Hatch cover",house,s*.191,2.727,-.059,.245,.043,.036);
            fence([[s*.379,2.22,-.095],[s*.379,2.22,-.157],[0,2.22,-.157]]);
            block("Stern platforms",hull,s*.395,.92,-.481,.174,.19,.038);
            bar("Foremast brace",seam,[s*.097,3.13,.078],[0,3.74,.085],.15);
        }
        slab("Upper works",house,[[.007,.21,2.68,.17,3.15],[.089,.215,2.68,.175,3.15],[.112,.112,2.68,.09,3.15]]);
        for (const [x,z,r] of [[-.087,.027,1.11],[.087,.027,1.11],[0,.053,.93]]) {
            post("Funnel coaming",steel,x,3.15,z,r,.092);
            post("Funnel rim",black,x,3.241,z,r*.85,.012);
        }
        post("Mast footing",steel,0,3.15,.085,1.09,.52,.54);
        block("Mast platform",steel,0,3.622,.085,.433,.065,.021);
        block("Mast crossbar",house,0,3.948,.085,.33,.083,.006);
        mast(.085,3.6,5.48,.72);
        flightDeck(-.463,-.163,.456);
        foredeck([[.22,.381],[.228,.385],[.313,.33],[.385,.247],[.454,.127],[.488,.043]],.292,1.274);
    }

    function deckhouse(rows,doors) {
        surface(rows,house,7,!tri);
        for(let i=1;i<rows.length;i++) {
            const [z,,,w,y]=rows[i-1], [f,,,t,h]=rows[i];
            face(point(-w,y,z),point(-t,h,f),point(t,h,f),point(w,y,z),steel);
        }
        finish("Sloped deckhouse");
        const aft=rows[0][0], height=tri ? .52 : .986;
        for(let i=0;i<doors;i++) {
            const x=tri ? .144*(i ? 1 : -1) : -.094, w=tri ? .243 : .495;
            block("Hangar opening",black,x,1+height/2,aft-.0007,w,height,.0015);
            for(let j=0;j<14;j++)
                block("Hangar louvers",j%4===0 ? "#79848d" : "#91999f",x,1+height*(j+.53)/14,aft-.0016,w*.936,height*.064,.0007);
            block("Door sill","#cd9040",x,1.022,aft-.002,w*.94,.033,.001);
        }
        for (const s of sides) {
            block("Hangar lintel",steel,s*.154,1+height+.05,aft-.002,.27,.039,.005);
            const x=tri ? .282 : .36;
            for (let j=0;j<13;j++)
                block("Ladder",white,s*x,1+height*(j+.5)/12,aft-.002,.054,.009,.001);
            for(const t of sides) block("Ladder rails",steel,s*x+t*.026,1+height/2,aft-.002,.005,height,.001);
        }
        // Place vents directly on the tapered sides, including their slant.
        const vents = tri ? [[-.097,1.41,5,1],[-.037,1.36,3,1],[.009,1.24,3,2]]
            : [[-.13,1.42,1,1],[-.071,1.58,2,2],[-.025,1.82,2,1],[.044,1.82,1,1],[.098,2.35,3,1]];
        for(const [z,y,n,m] of vents) for(const s of sides) {
            for(let i=0;i<n;i++) for(let j=0;j<m;j++) {
                const height=tri ? .062 : .18, width=tri ? .009 : .012;
                const center=z+i*width*1.36, level=y+j*height*1.25;
                const wall=(u,v)=>{
                    const f=center+width*u,h=level+height*v;
                    const k=rows.findIndex(row=>row[0]>=f);
                    const a=rows[k-1], b=rows[k], t=(f-a[0])/(b[0]-a[0]);
                    const r=a.map((value,index)=>mix(value,b[index],t));
                    return point(s*(mix(r[1],r[3],(h-r[2])/(r[4]-r[2]))+.0015),h,f);
                };
                const corners=[wall(-.5,-.5),wall(-.5,.5),wall(.5,.5),wall(.5,-.5)];
                face(...(s<0 ? corners.reverse() : corners),seam);
                for(const v of [-.25,0,.25]) rod("Vent slats",house,wall(-.47,v),wall(.47,v),.035*scale);
            }
        }
        finish("Deckhouse ventilation");
    }

    function bridge(aft,front,width,y,h) {
        const mid=front-(front-aft)*.43;
        const rows=[[aft,width],[mid,width],[front,width*.51]];
        slab("Pilothouse",house,rows.map(([z,w])=>[z,w,y,w*.945,h]));
        slab("Bridge brow",house,rows.map(([z,w])=>[z,w+.012,h,w+.012,h+.027]));
        function windows(a,b,n) {
            const pane=(u,v)=>point(mix(a[0],b[0],u)*(1.012-.055*v),mix(y,h,v),mix(a[1],b[1],u)+.00045);
            for(let i=0;i<n;i++) {
                const l=(i+.06)/n,r=(i+.94)/n;
                face(pane(l,.16),pane(r,.16),pane(r,.89),pane(l,.89),glass,i%3===0 ? 1.35 : 1);
            }
        }
        windows([-width*.51,front],[width*.51,front],8);
        windows([-width,mid],[-width*.51,front],5);
        windows([width*.51,front],[width,mid],5);
        windows([-width,aft],[-width,mid],4);
        windows([width,mid],[width,aft],4);
        finish("Bridge glazing");
        fence([[-width,aft],[-width,mid],[-width*.51,front],[width*.51,front],[width,mid],[width,aft]]
            .map(([x,z])=>[x,h+.027,z]));
    }

    function mast(z,y,top,w) {
        post("Mast",seam,0,y,z,.286,top-y,.3);
        for (const [u,v] of [[.05,1],[.29,.59],[.85,.24]]) {
            const h=mix(y,top,u);
            block("Yardarm",steel,0,h,z,w*v,.029,.004);
            for (const s of sides) {
                bar("Whip aerial",seam,[s*w*v*.46,h,z],[s*w*v*.46,h+(top-y)*.21,z],.043);
                bar("Yardarm braces",steel,[s*w*v*.39,h,z],[0,h+(top-y)*.11,z],.083);
            }
        }
        post("Mast cap",house,0,top,z,.44,.04);
    }

    function foredeck(path,z,y) {
        const edge = path.map(([x,w])=>[w,tri ? 1 : 1.234+.26*(x-.22)+1.61*(x-.22)**2,x]);
        for (const s of sides) {
            fence(edge.map(([w,h,f])=>[s*w,h,f]));
            for (let j=0;j<3;j++) {
                const x=s*(tri ? .054 : .168), f=.329+j*.016, h=tri ? 1-j*.035 : 1.30+j*.012;
                post("Bow bitts",steel,x,h,f,.166,.06);
            }
            for(let j=0;j<4;j++) post("Foredeck fittings",steel,s*(tri ? .096 : .29),tri ? 1:1.25,.238+.011*j,.197,.063);
        }
        post("Deck plinth",seam,0,y-.01,z,1.96,.052);
        const h=tri ? .205 : .355;
        slab("Foredeck housing",house,[[z-.016,1.79/B*scale,y+.041,1.32/B*scale,y+h],
            [z+.006,1.79/B*scale,y+.041,1.32/B*scale,y+h],[z+.017,1.18/B*scale,y+.041,.81/B*scale,y+h*.51]]);
        block("Deck hatch",steel,0,y+.015,.239,tri ? .148 : .274,.031,.041);
        block("Hatch cover",hull,0,y+.042,.239,tri ? .127 : .246,.03,.037);
    }

    function flightDeck(aft,fore,width) {
        const z=mix(aft,fore,tri ? .52 : .57), w=width*.83, y=1.006;
        block("Flight deck",deck,0,1,(aft+fore)/2,width*2,.006,fore-aft);
        function stripe(x1,z1,x2,z2,r=.119) {
            bar("Flight deck markings",white,[x1,y,z1],[x2,y,z2],r);
        }
        const start=aft+.022, end=fore-.037;
        stripe(-w,start,w,start);
        stripe(-w,end,w,end);
        stripe(0,aft+.006,0,fore-.004);
        landingMark(z,tri ? .273 : .436,F*y);
        post("Landing center",white,0,1.006,z,.52,.006);
        for(const s of sides) {
            stripe(s*w,start,s*w,end);
            fence([[0,1,aft+.003],[s*width,1,aft+.003],[s*width,1,fore-.006]]);
            if(tri) {
                // Narrow perimeter platforms with diagonal supports.
                const x=s*.477;
                bar("Deck rim",steel,[x,1,aft+.003],[x,1,fore],.104);
                for(let i=0;i<19;i++) {
                    const f=mix(aft+.007,fore,i/19);
                    bar("Deck edge braces",steel,[s*.445,.916,f],[x,.998,f],.071);
                }
            }
            if(tri) {
                stripe(s*w*.89,start+.014,s*w*.89,end-.018,.073);
                stripe(s*w*.36,end-.024,s*w*1.08,end-.024,.092);
                stripe(s*w*.58,end-.024,s*w*.81,end-.054,.093);
            }
        }
        for (const f of [mix(aft,fore,.29),z]) for(let i=-10;i<=10;i++)
            block("Deck hash marks",white,w*i*.098,y,f,w*.062,.006,.003);
        for(let j=0;j<13;j++) for(let i=-5;i<=5;i++) {
            if (i===0) continue;
            block("Tie downs",black,w*i*.183,y,mix(start,end,(j+.5)/13),.009,.006,.0019);
        }
    }

    if(tri) trimaran(); else freedom();
}
