import {Box3, BoxGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3} from "three";
import {withSRGBInputs} from "./designColors.js";

// A metre grid of matte tiles makes the size and falloff of the pool of
// light readable. This belongs to the studio and never travels with a lamp.
export const fixtureView = [-.37,.30,1];
export function createLightStage() {
    const root = new Group(), geometry = new BoxGeometry(.996,.996,.04);
    function surface(columns,rows,color) {
        const material = withSRGBInputs(() => new MeshStandardMaterial({color,roughness:.91}));
        const tiles = new InstancedMesh(geometry,material,columns*rows);
        for (let i=0;i<columns*rows;i++) {
            tiles.setMatrixAt(i,new Matrix4().makeTranslation(i%columns-(columns-1)/2,Math.floor(i/columns)-(rows-1)/2,0));
        }
        root.add(tiles);
        return tiles;
    }
    const wall = surface(8,5,"#9da8aa");
    wall.position.set(0,-.5,-.62);
    const floor = surface(8,6,"#899094");
    floor.rotation.x = -Math.PI/2;
    floor.position.set(0,-3.02,2.4);
    return {
        root, bounds:new Box3(new Vector3(-4,-3,-.6),new Vector3(4,2,5.4)),
        dispose() {
            root.removeFromParent();
            for (const tiles of root.children) {tiles.material.dispose(); tiles.dispose();}
            geometry.dispose();
        }
    };
}
