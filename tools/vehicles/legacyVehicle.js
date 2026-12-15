import {buildLightFixture} from "./lightFixture.js";
import {BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, LatheGeometry,
    Mesh, MeshBasicMaterial, MeshStandardMaterial, PointLight, SphereGeometry, Vector2} from "three";

// A station is a cross section of a surface. Connect each closed section to
// the next one, sharing normals around the seam.
function loft(sections, steps, point, closed = true) {
    const positions = [], indices = [];
    sections.forEach((section,i) => {
        for (let j=0; j<steps; j++) {
            positions.push(...point(section,j*2*Math.PI/(closed ? steps : steps-1),j));
            if (!i || (!closed && j===steps-1)) continue;
            const a = i*steps+j, b = i*steps+(j+1)%steps;
            indices.push(a-steps,b-steps,a, a,b-steps,b);
        }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position",new Float32BufferAttribute(positions,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

export function buildLegacyVehicle(p) {
    if (p.craftStyle === "light" && p.lightType) return buildLightFixture(p);
    const root = new Group();
    root.name = "Procedural " + p.craftStyle;
    const paint = (color,metalness=.12,roughness=p.roughness) =>
        new MeshStandardMaterial({color,roughness,metalness,side:DoubleSide});
    const mesh = (name,geometry,material,x=0,y=0,z=0) => {
        const part = new Mesh(geometry,material);
        part.name = name;
        part.position.set(x,y,z);
        root.add(part);
        return part;
    };
    const glow = () => new MeshBasicMaterial({color:p.lampColor});
    const lamp = (x,y,z) => {
        if (!p.intensity) return;
        const light = new PointLight(p.lampColor,p.intensity);
        light.position.set(x,y,z);
        root.add(light);
    };
    const model = {root,lamps:[],propellers:[],stats:{}};
    if (p.craftStyle === "light") {
        lamp(0,0,0);
        mesh("Light source",new SphereGeometry(.05,24,12),glow());
        return model;
    }
    const {span:W,height:H,length:L} = p;
    const skin = paint(p.bodyColor), trim = paint(p.accentColor ?? "#40434a",.32);
    if (p.craftStyle === "saucer") {
        // Revolve the entire profile about a single vertical axis.
        const lathe = (name,profile,material) => mesh(name,new LatheGeometry(
            profile.map(([r,y]) => new Vector2(r*W/2,y*H)),128),material);
        const d = p.dome/100;
        lathe("Disc",[[0,-.5],[.16,-.49],[.34,-.44],[.6,-.31],[.86,-.16],[.96,-.09],
            [.995,-.045],[1,0],[.99,.035],[.94,.079],[.8,.14],[d,.28],[0,.28]],skin);
        lathe("Equatorial band",[[.997,-.035],[1,-.025],[1,.01],[.996,.025]],trim);
        lathe("Dome",Array.from({length:25},(_,i) => {
            const a = i*Math.PI/48;
            return [d*Math.cos(a),.275+.225*Math.sin(a)];
        }),skin);
        return model;
    }
    if (p.craftStyle === "triangle") {
        const plan = [[0,.5],[-.5,-.5],[.5,-.5]];
        // Bevel the perimeter towards the centroid. Clip the three corners.
        const corners = plan.flatMap(([x,z],i) => [2,1].map(offset => {
            const [a,b] = plan[(i+offset)%3];
            return [x*.97+a*.03,z*.97+b*.03];
        }));
        const section = (name,profile,mat) => mesh(name,loft(profile,6,([r,y],a,j) => {
            const [x,z] = corners[j];
            return [W*x*r/.97,H*y,L*((z+1/6)*r-1/6+.015)/.97];
        }),mat);
        const facet = paint(p.bodyColor,.35);
        facet.flatShading = true;
        section("Lower plate",[[0,-.44],[.95,-.44],[1,-.26]],facet);
        section("Edge rail",[[1,-.26],[1,.02]],trim);
        section("Upper facets",[[1,.02],[.74,.24],[.24,.48],[0,.5]],facet);
        const light = glow();
        const bezel = paint("#575b60",.6);
        function lens(x,z,r) {
            mesh("Bezel",new CylinderGeometry(r*1.18,r*1.08,H*.05,48),bezel,x,-.46*H,z);
            mesh("Lens",new CylinderGeometry(r,r,H*.022,48),light,x,-.489*H,z);
            lamp(x,-.52*H,z);
        }
        const r = W*p.lens/200, inset = Math.max(.15,p.lens*.021);
        for (const [x,z] of plan) lens(x*W*(1-2*inset),L*(z>0?.5-inset*1.2:-.5+inset*.65),r);
        if (p.centerLamp) lens(0,-L/6,r*1.3);
        return model;
    }

    // Aircraft coordinates use fractions of overall dimensions, +Z forward.
    // Body stations give distance aft of the nose, width radius, center
    // height and vertical radius. Wings and fins use elliptical sections
    // with independently swept leading and trailing edges.
    const body = (name,x,stations,material) => mesh(name,loft(stations,64,([u,r,y,h],a) =>
        [(x+r*Math.cos(a))*W,(y+h*Math.sin(a))*H,(.5-u)*L]),material);
    const foil = (name,stations,material) => {
        for (const side of [-1,1]) mesh(name,loft(stations,40,([x,y,front,back,thickness,dx=0],a) => {
            const t = (1-Math.cos(a))/2;
            return [side*W*(x+dx*Math.sin(a)),H*(y+thickness*Math.sin(a)),L*(.5-front-(back-front)*t)];
        }),material);
    };
    if (p.craftStyle === "chine") {
        const metal = paint("#383b40",.63), dark = paint("#090a0b"), glass = paint("#384859",.56,.17);
        body("Spine",0,[[0,0,0,0],[.045,.026,.006,.085],[.14,.043,.02,.155],[.22,.05,.04,.196],
            [.34,.055,.025,.212],[.56,.054,0,.19],[.77,.045,0,.15],[.94,.024,.015,.08],[1,0,.035,0]],skin);
        foil("Chine",[[0,0,0,1,.025],[.046,0,.046,.974,.046],[.105,0,.15,.94,.039],
            [.133,0,.275,.91,.034],[.142,0,.418,.9,.033],[.29,0,.56,.903,.035],
            [.395,0,.647,.89,.023],[.483,0,.753,.887,.012],[.5,0,.801,.875,0]],skin);
        for (const u of [.14,.218]) {
            body("Canopy fairing",0,[[u,.013,.15,0],[u+.038,.034,.213,.107],[u+.064,.032,.204,.11],[u+.127,.01,.172,0]],skin);
            body("Glazing",0,[[u+.008,.014,.203,0],[u+.036,.034,.233,.093],
                [u+.041,.034,.236,.093],[u+.067,.031,.235,.077],[u+.07,.027,.227,0]],glass);
        }
        const x = p.spacing/200;
        for (const side of [-1,1]) {
            body("Nacelle",side*x,[[.451,.052,0,.19],[.47,.059,0,.223],[.54,.071,0,.25],
                [.67,.073,0,.25],[.83,.064,0,.233],[.93,.055,0,.198]],skin);
            body("Intake",side*x,[[.451,.052,0,.19],[.46,.047,0,.17],[.485,0,0,0]],dark);
            body("Cone",side*x,[[.354,0,0,0],[.455,.03,0,.12],[.49,.037,0,.14]],skin);
            body("Aft ring",side*x,[[.922,.056,0,.2],[.953,.052,0,.19],[.954,0,0,0]],metal);
            body("Outlet",side*x,[[.955,.045,0,.164],[.955,0,0,0]],dark);
        }
        const top = x - .54*H/W*Math.tan(p.cant*Math.PI/180);
        foil("Inward fins",[[x,.165,.657,.914,0,.01],[x,.26,.687,.914,0,.009],
            [top,.74,.82,.9,0,.003],[top,.75,.82,.9,0,0]],skin);
        foil("Walkway stripe",[[.135,.036,.485,.865,.001],[.14,.036,.49,.865,.001]],trim);
    } else if (p.craftStyle === "orbiter") {
        const stations = [[0,0,0,0],[.012,.046,-.015,.087],[.045,.097,.01,.158],[.1,.137,.045,.24],
            [.17,.159,.07,.298],[.244,.171,.079,.329],[.42,.175,.08,.33],[.74,.175,.08,.33],
            [.858,.165,.077,.315],[.956,.14,.055,.277],[.974,.138,.05,.27]];
        // The dark ceramic band climbs towards both ends. Vary the boundary
        // at the same stations as the white upper skin to keep a closed seam.
        const boundary = u => Math.asin(Math.min(.88,2*p.shield/100-1+
            .51*Math.max(0,1-u/.19)+.65*Math.max(0,Math.min(1,(u-.745)/.112))));
        const shell = (name,from,to,material) => mesh(name,loft(stations,49,([u,r,y,h],a) => {
            const angle = from(u) + (to(u)-from(u))*a/(Math.PI*2);
            return [r*W*Math.cos(angle),(y+h*Math.sin(angle))*H,(.5-u)*L];
        },false),material);
        shell("Belly tiles",u => Math.PI-boundary(u),u => 2*Math.PI+boundary(u),trim);
        shell("White shell",boundary,u => Math.PI-boundary(u),skin);
        const panel = (name,start,end,bottom,top,material) => {
            for (const side of [-1,1]) {
                const rings = Array.from({length:25},(_,i) => start+(end-start)*i/24);
                mesh(name,loft(rings,9,(u,a) => {
                    const k = stations.findIndex(row => row[0]>=u);
                    const first = stations[k-1], second = stations[k];
                    const at = j => first[j]+(second[j]-first[j])*(u-first[0])/(second[0]-first[0]);
                    const angle = bottom+(top-bottom)*a/(2*Math.PI);
                    return [side*W*(at(1)+.0008)*Math.cos(angle), H*(at(2)+at(3)*Math.sin(angle)), L*(.5-u)];
                },false),material);
            }
        };
        for (const start of [.262,.429,.596]) panel("Side panels",start,start+.134,.012,.17,trim);
        const seam = paint("#7d8183");
        for (let i=0;i<12;i++) panel("Tile joint",.18+.052*i,.181+.052*i,-1.27,-.49,seam);
        panel("Bay door seam",.244,.753,1.545,1.571,seam);
        body("Nose cap",0,[[0,0,0,0],[.01,.047,-.015,.086],[.044,.099,.01,.159],[.056,.108,.019,.178]],trim);
        body("Rear bulkhead",0,[[.973,.14,.05,.27],[.975,0,.05,0]],trim);
        body("Tail cone",0,[[.974,.046,.055,.082],[1,.056,.055,.098],[1,0,.055,0]],trim);
        for (const u of [.278,.74]) panel("Bay seam",u,u+.002,.2,1.57,seam);
        foil("Wing edges",[[.102,-.128,.36,.944,.076],[.23,-.126,.558,.942,.058],
            [.49,-.09,.786,.925,.032],[.5,-.09,.799,.916,0]],trim);
        foil("Wing panels",[[.116,-.113,.404,.926,.091],[.23,-.108,.587,.929,.065],
            [.48,-.082,.796,.91,.033],[.49,-.086,.808,.91,0]],skin);
        const top = .114 + .55*H/W*Math.tan(p.cant*Math.PI/180);
        foil("Canted fins",[[.114,.141,.638,.957,0,.025],[top,.74,.815,.931,0,.009],
            [top,.75,.823,.928,0,0]],skin);
    } else {
        foil("Delta wing",[[0,0,.09,.9,.19],[.46,0,.686,.89,.06],[.5,0,.735,.872,0]],skin);
        body("Center fairing",0,[[0,0,0,0],[.026,.041,0,.16],[.08,.062,0,.25],
            [.51,.064,.034,.25],[.81,.048,.05,.202],[.93,.032,0,.13],[.947,0,0,0]],skin);
        const h = p.tipHeight/100;
        foil("End plates",[[.494,-h*.38,.8,.89,0,0],[.494,0,.716,.9,0,.005],
            [.494,h*.62,.79,.89,0,.003],[.494,h*.62,.79,.89,0,0]],skin);
        body("Paint band",0,[[.142,.063,0,.26],[.16,.063,0,.26]],trim);
        body("Rear hub",0,[[.921,.034,0,.12],[.987,.03,0,.116],[1,0,0,0]],trim);
        const prop = mesh("Propeller",new SphereGeometry(1,24,12),trim,0,0,-.47*L);
        prop.scale.set(.148*W,.038*H,.008*L);
        prop.userData.spinAxis = "z";
        prop.userData.spinDirection = 1;
        model.propellers.push(prop);
    }
    return model;
}
