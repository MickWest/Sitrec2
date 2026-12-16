import * as T from "three";
import {segments} from "./detail.js";
import {addSeparateFlowThermalOutlet} from "./thermalTags.js";

// Airbus A340-500/-600 Aircraft Characteristics, 2-12-0 sheet 022.
// Stations start at the intake. A/B 3.14 m, C 2.69 m, D 1.51 m, E 1.35 m.
// Intermediate curvature, recessed fan and plug taper are visual estimates.
export function buildTrent500(p,group,index,{mesh,surface,metal,dark,nacelle,propellers}) {
    const radial=p.engineDiameter/3.14, axial=p.engineLength/5, n=segments(p,64);
    const z=s=>(2.5-s)*axial;
    function shell(name,profile,mat,parent=group,inside=false) {
        const geometry=surface(profile.length-1,n,(u,v)=>{
            const f=u*(profile.length-1),i=Math.min(Math.floor(f),profile.length-2);
            const [s,r,shift]=profile[i].map((a,k)=>T.MathUtils.lerp(a,profile[i+1][k],f-i));
            return [Math.cos(v*Math.PI*2)*r*radial,(Math.sin(v*Math.PI*2)*r+shift)*radial,z(s)];
        },inside);
        return mesh(name,geometry,mat,parent);
    }
    shell("Intake rim",[[.189,1.267,0],[.052,1.29,0],[0,1.344,-.003],[.012,1.39,-.006],[.076,1.433,-.012],[.237,1.472,-.022]],metal);
    shell("Nacelle",[[.237,1.472,-.022],[.53,1.523,-.05],[1.12,1.558,-.063],[1.64,1.57,-.07],[2.55,1.57,-.07],[3.31,1.57,-.07],[3.96,1.524,-.046],[4.59,1.429,-.02],[5,1.345,0]],nacelle);
    for(const [s,r,shift] of [[1.64,1.574,-.07],[3.31,1.574,-.07],[4.94,1.365,0]])
        shell("Cowl joint",[[s-.012,r,shift],[s+.012,r,shift]],metal);
    shell("Inlet duct",[[1.56,1.244,0],[.72,1.255,0],[.189,1.267,0]],dark);
    shell("Fan recess",[[1.568,.001,0],[1.568,1.25,0]],dark);
    const fan=new T.Group();fan.name="Fan";group.add(fan);
    fan.userData.spinSpeed=107;propellers.push(fan);
    for(let j=0;j<26;j++){
        const blade=surface(6,3,(u,v)=>{
            const a=(j+v*.92)*Math.PI/13 + .36*u*u-.26*u,r=radial*(.31+.916*u);
            return [Math.cos(a)*r,Math.sin(a)*r,z(1.35+.122*v-.07*u)];
        });
        mesh("Fan blade",blade,metal,fan);
    }
    shell("Spinner",[[.789,.001,0],[.814,.109,0],[.954,.224,0],[1.41,.342,0]],metal,fan);
    // Thermal rendering substitutes a single tagged set of surfaces for these visible parts.
    for(const part of [
        shell("Fan duct",[[5,1.345,0],[4.965,1.288,0],[4.91,.755,0]],dark),
        shell("Core nozzle",[[4.90,.755,0],[5.14,.755,0],[6.19,.708,0],[6.41,.675,0]],metal),
        shell("Core exit",[[6.41,.675,0],[6.41,.349,0]],dark),
        shell("Exhaust plug",[[6.395,.362,0],[6.73,.323,0],[7.27,.153,0],[7.56,.001,0]],metal)
    ])part.userData.thermalHidden=true;
    // The shared thermal model already represents this engine at scale 1.
    return addSeparateFlowThermalOutlet(group,{position:[0,0,z(5)],nacelleDiameter:2.95*radial,engineIndex:index});
}
