import {refractionUniforms} from "../src/atmosphere/refraction";
import {FileManager, NodeMan, setFileManager, setNodeMan} from "../src/Globals";
import {CNodeManager} from "../src/nodes/CNodeManager";
import {
    CNodeAtmosphericOptics,
    circumhorizontalCenterAltitudeDeg,
    circumzenithalCenterAltitudeDeg,
    lunarOpticsPhaseScale,
    platePrismDeviationRay,
    rainbowAngleDeg,
    sunDogOffsetsDeg,
    WATER_INDEX_RED,
    WATER_INDEX_VIOLET,
} from "../src/nodes/CNodeAtmosphericOptics";
import {Vector3} from "three";

const DEG = Math.PI / 180;

function azElDeg(dir) {
    return {
        azDeg: Math.atan2(dir.y, dir.x) / DEG,
        elDeg: Math.asin(dir.z) / DEG,
    };
}

describe("atmospheric optics plate-crystal centerlines", () => {
    test("circumzenithal arc rises toward zenith at the high-Sun limit", () => {
        expect(circumzenithalCenterAltitudeDeg(0)).toBeCloseTo(57.8, 1);
        expect(circumzenithalCenterAltitudeDeg(22)).toBeCloseTo(67.7, 1);
        expect(circumzenithalCenterAltitudeDeg(32)).toBeGreaterThan(84);
        expect(circumzenithalCenterAltitudeDeg(35)).toBeNull();
    });

    test("circumhorizontal arc starts near the horizon and rises with high Sun", () => {
        expect(circumhorizontalCenterAltitudeDeg(55)).toBeNull();
        expect(circumhorizontalCenterAltitudeDeg(58)).toBeLessThan(5);
        expect(circumhorizontalCenterAltitudeDeg(70)).toBeCloseTo(24.1, 1);
        expect(circumhorizontalCenterAltitudeDeg(90)).toBeCloseTo(32.2, 1);
    });
});

describe("atmospheric optics sun dog geometry", () => {
    test("sun dogs detach outward from the 22 degree halo as Sun elevation rises", () => {
        const horizon = sunDogOffsetsDeg(0);
        const high = sunDogOffsetsDeg(40);

        expect(horizon.greatCircleDeg).toBeCloseTo(21.8, 1);
        expect(high.greatCircleDeg).toBeGreaterThan(27);
        expect(high.azimuthDeg).toBeGreaterThan(high.greatCircleDeg);
    });

    test("sun dogs end at the high-Sun total-internal-reflection cutoff", () => {
        expect(sunDogOffsetsDeg(60)).not.toBeNull();
        expect(sunDogOffsetsDeg(61)).toBeNull();
    });

    test("plate-axis wobble tilts sun dogs outward from the Sun", () => {
        const sunElev = 29.48 * DEG;
        const source = new Vector3(Math.cos(sunElev), 0, Math.sin(sunElev));
        const zenith = new Vector3(0, 0, 1);
        const sunward = new Vector3(1, 0, 0);
        const side = new Vector3(0, 1, 0);

        for (const sign of [1, -1]) {
            const tiltDir = sunward.clone().addScaledVector(side, -sign).normalize();
            const sample = (tiltDeg) => {
                const tilt = tiltDeg * DEG;
                const axis = zenith.clone().multiplyScalar(Math.cos(tilt))
                    .addScaledVector(tiltDir, Math.sin(tilt))
                    .normalize();
                return azElDeg(platePrismDeviationRay(source, axis, sign));
            };

            const lower = sample(-6);
            const upper = sample(6);
            expect(upper.elDeg).toBeGreaterThan(lower.elDeg);
            expect(Math.abs(upper.azDeg)).toBeGreaterThan(Math.abs(lower.azDeg));
        }
    });

    test("off-minimum prism deviation makes the sun dog tail extend outward", () => {
        const sunElev = 29.48 * DEG;
        const source = new Vector3(Math.cos(sunElev), 0, Math.sin(sunElev));
        const zenith = new Vector3(0, 0, 1);

        for (const sign of [1, -1]) {
            const head = azElDeg(platePrismDeviationRay(source, zenith, sign));
            const tail = azElDeg(platePrismDeviationRay(source, zenith, sign, 3 * DEG));
            expect(Math.abs(tail.azDeg)).toBeGreaterThan(Math.abs(head.azDeg));
            expect(tail.elDeg).toBeCloseTo(head.elDeg, 8);
        }
    });
});

describe("atmospheric optics lunar brightness", () => {
    test("lunar phase brightness is much steeper than illuminated fraction", () => {
        expect(lunarOpticsPhaseScale(-1)).toBeCloseTo(1, 6); // full Moon
        expect(lunarOpticsPhaseScale(0)).toBeLessThan(0.12); // quarter Moon
        expect(lunarOpticsPhaseScale(0.8)).toBeLessThan(0.02); // crescent
        expect(lunarOpticsPhaseScale(1)).toBeLessThan(0.001); // new Moon
    });
});

describe("atmospheric optics rainbow geometry", () => {
    test("the primary bow is about 42 degrees from the antisolar point, red outside violet", () => {
        const red = rainbowAngleDeg(WATER_INDEX_RED, 1), violet = rainbowAngleDeg(WATER_INDEX_VIOLET, 1);
        expect(red).toBeGreaterThan(42.2); expect(red).toBeLessThan(42.6);
        expect(violet).toBeGreaterThan(40.4); expect(violet).toBeLessThan(40.8);
        // Descartes' value for n = 4/3
        expect(rainbowAngleDeg(4 / 3, 1)).toBeCloseTo(42.03, 1);
    });

    test("the secondary bow is about 51 degrees out, wider, with its colors reversed", () => {
        const red = rainbowAngleDeg(WATER_INDEX_RED, 2), violet = rainbowAngleDeg(WATER_INDEX_VIOLET, 2);
        expect(red).toBeGreaterThan(50.1); expect(red).toBeLessThan(50.7);
        expect(violet).toBeGreaterThan(53.2); expect(violet).toBeLessThan(54.0);
        expect(violet - red).toBeGreaterThan(rainbowAngleDeg(WATER_INDEX_RED, 1) - rainbowAngleDeg(WATER_INDEX_VIOLET, 1));
        // the dark band between the bows
        expect(red - rainbowAngleDeg(WATER_INDEX_RED, 1)).toBeGreaterThan(7);
    });
});

test("a moving observer reuses one glare mesh and updates the direction, horizon and eclipse light", () => {
    const nodes=NodeMan, files=FileManager;
    setNodeMan(new CNodeManager());
    setFileManager({removeExportButton:jest.fn()});
    const optics=new CNodeAtmosphericOptics({id:"testSky"});
    try {
        const up=new Vector3(0,0,1);
        const first=new Vector3(1,.2,.6).normalize();
        optics._rebuild(first,null,up);
        const mesh=optics.glareMesh;
        const uniforms=mesh.material.uniforms;
        const geometryDisposed=jest.fn(), materialDisposed=jest.fn();
        mesh.geometry.addEventListener("dispose",geometryDisposed);
        mesh.material.addEventListener("dispose",materialDisposed);
        const {position,glare}=mesh.geometry.attributes;
        expect(position.count).toBe(49*27);
        expect(glare.getX(0)).toBeCloseTo(1.32,6);
        expect(glare.getX(26)).toBe(0);
        expect(uniforms.uZenithECEF).toBe(refractionUniforms.uZenithECEF);
        for(const [i,j] of [[0,0],[7,10],[38,23],[48,26]]) {
            const expected=optics._ringDir((.15+16*j/26)*DEG,i*Math.PI/24,new Vector3());
            const actual=new Vector3().fromBufferAttribute(position,27*i+j).transformDirection(mesh.matrix);
            expect(actual.distanceTo(expected)).toBeLessThan(1e-7);
        }
        const second=new Vector3(.4,1,.1).normalize(), localUp=new Vector3(.1,.2,1).normalize();
        optics._horizonSinLo=-.031;
        optics._eclipseLight=.5;
        optics._rebuild(second,null,localUp);
        expect(optics.sunGroup.children).toHaveLength(1);
        expect(optics.sunGroup.children[0]).toBe(mesh);
        expect(new Vector3(0,0,1).transformDirection(mesh.matrix).distanceTo(second)).toBeLessThan(1e-10);
        expect(uniforms.glareLight.value).toBeCloseTo(.35);
        expect(uniforms.glareUp.value.distanceTo(localUp)).toBeLessThan(1e-12);
        expect(uniforms.horizonLow.value).toBe(-.031);
        optics._eclipseLight=0;
        optics._rebuild(first,null,up);
        expect(optics.sunGroup.children).toHaveLength(0);
        expect(geometryDisposed).not.toHaveBeenCalled();
        optics._eclipseLight=1;
        optics._rebuild(first,null,up);
        expect(optics.sunGroup.children[0]).toBe(mesh);
        optics.dispose();
        expect(geometryDisposed).toHaveBeenCalledTimes(1);
        expect(materialDisposed).toHaveBeenCalledTimes(1);
    } finally {
        setNodeMan(nodes);
        setFileManager(files);
    }
});
