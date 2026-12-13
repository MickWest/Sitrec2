import {SceneLine} from "./SceneLines";
import {SceneLineMaterial} from "./SceneLineMaterial";
// e.g. in SitAguadilla.js:

import {TimedSpline} from "./TimedSpline";
import {PointEditor} from "./PointEditor";
import {BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3} from "three";
import * as LAYER from "./LayerMasks";

export class   SplineEditor extends PointEditor{

    constructor(_scene, _camera, _renderer, controls, onChange, initialPoints, isLLA, curveType, legacyEUS) {

        super(_scene, _camera, _renderer, controls, onChange, initialPoints, isLLA, legacyEUS)


        // segments per arc (between control points) for rendering
        this.ARC_SEGMENTS = 200;
        // One. A track can be whittled down to a single control point — that is exactly
        // what "Add Moving Object" produces — because everything that reads the
        // curve falls back to linear below four points (see isLinear) and to the lone
        // position below two. The old value of 4 was there because CatmullRomCurve3
        // needs four points to be meaningful, which is now handled by not using it.
        this.minimumPoints = 1;

        // Note: positions are already loaded by the parent PointEditor constructor
        // (which handles LLA→ECEF conversion when isLLA=true).
        // Do NOT re-load here — that would overwrite correct ECEF coords with raw LLA values.

        // Local origin for precision: use the first point as the origin
        // This prevents floating-point precision issues when coordinates are far from world origin
        this.splineLocalOrigin = new Vector3();
        if (this.positions.length > 0) {
            this.splineLocalOrigin.copy(this.positions[0]);
        }

        // Create local positions relative to splineLocalOrigin for use with CatmullRomCurve3
        this.localPositions = this.positions.map(p => p.clone().sub(this.splineLocalOrigin));

        // create a geometry for the curve, we clone this later
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.ARC_SEGMENTS * 3), 3));

        // Use localPositions for the spline to avoid precision issues
        this.spline = new CatmullRomCurve3(this.localPositions);
        // Store curve type for linear mode support
        this.curveType = curveType;
        // 'chordal' gives a smooth velocity across the segment.
        // For 'linear' mode we handle interpolation ourselves, so set a valid CatmullRom type as fallback
        this.spline.curveType = curveType === 'catmull' ? 'catmullrom' : (['linear', 'timed'].includes(curveType) ? 'chordal' : curveType);
        this.spline.mesh = new SceneLine(geometry.clone(), new SceneLineMaterial({
            color: 0xFF0FF,
            opacity: 0.35
        }));
        this.spline.mesh.castShadow = true;

        this.spline.mesh.layers.mask = LAYER.MASK_HELPERS | LAYER.MASK_LOOK;

        this.scene.add(this.spline.mesh);

        // The base constructor already ran setEnable(false), but this mesh did not
        // exist yet, so apply the current state to it now.
        this.spline.mesh.visible = this.enable;

        this.updatePointEditorGraphics()

    }

    // The curve line is an EDITING AID, like the control cubes — the track itself
    // is drawn by a separate CNodeDisplayTrack with a user-controllable colour.
    // Leaving it on outside edit mode double-draws every spline track. setEnable
    // lives on PointEditor, which knows nothing about this mesh, so extend it here.
    // (Guarded because the base constructor calls setEnable before this.spline exists.)
    setEnable(enable) {
        super.setEnable(enable);
        // updateSplineMesh owns this mesh's visibility — it also has to hide the line
        // when there are too few points to draw one. (Guarded there, so this is safe
        // during base construction, before this.spline exists.)
        this.updateSplineMesh();
    }

    /**
     * True when the curve is interpolated as straight segments rather than as a
     * CatmullRomCurve3.
     *
     * Either because the user asked for linear, or because there are fewer than four
     * control points. Catmull-Rom needs four to be meaningful; below that three.js
     * synthesises the missing end tangents by reflection, which produces a curve nobody
     * asked for — and at one point it divides by a zero-length span. A straight line
     * through what is left is both correct and what the user sees coming.
     */
    isLinear() {
        if (this.timedSpline?.valid) return this.numPoints < 3;
        return this.curveType === 'linear' || this.curveType === 'timed'
            || this.numPoints < 4
            || !this.spline
            || !this.localPositions
            || this.localPositions.length < 4;
    }

    // The rendered track is a Catmull-Rom curve with chordal or centripetal knot
    // spacing, so its tangent at a control point is NOT the chord between that
    // point's neighbours — on the Aguadilla ground spline the two differ by up to
    // 16.6 degrees (median 1.8). Marker orientation has to follow the curve that is
    // actually drawn, so take the tangent from the curve itself.
    //
    // In 'linear' mode this class interpolates the control points directly (see
    // getPoint) and this.spline is not what gets drawn, so the base chord is exact.
    getControlPointDirection(i, out) {
        // The base chord is exact whenever the drawn curve IS the chords.
        if (this.isLinear()) {
            return super.getControlPointDirection(i, out);
        }
        // CatmullRomCurve3 maps t across the whole curve as p = (n-1)*t, so control
        // point i sits exactly at t = i/(n-1).
        if (this.timedSpline) return this.timedSpline.velocityAt(i, out);
        this.spline.getTangent(i / (this.localPositions.length - 1), out);
        return out;
    }

    // Everything this class derives from the control points, refreshed together so
    // they can never disagree: the curve itself, then the cube orientations read off
    // its tangent, then the line mesh drawn from it. Doing this in one place means
    // every caller — load(), updatePointEditorGraphics(), updateSnapping(),
    // adjustUp() — gets a fully consistent editor, and none of them has to know the
    // ordering. (syncLocalPositions self-guards, so this is safe during base
    // construction, before this.spline exists.)
    //
    // Order matters: the curve must be current before getControlPointDirection()
    // samples its tangent, and before the mesh is rebuilt from it.
    refreshEditingGraphics() {
        this.syncLocalPositions();
        super.refreshEditingGraphics();
        this.updateSplineMesh();
    }

    // No load() override is needed: PointEditor.load() ends by calling
    // refreshEditingGraphics(), which syncs localPositions and rebuilds the curve.

    // Sync localPositions with world positions relative to the local origin
    // Called after positions change to keep the CatmullRomCurve3 in sync
    syncLocalPositions() {
        // Guard: nothing to sync if arrays don't exist
        if (!this.splineLocalOrigin || !this.localPositions) {
            return;
        }

        // Update local origin from first point
        if (this.positions.length > 0) {
            this.splineLocalOrigin.copy(this.positions[0]);
        }

        // Ensure localPositions array length matches positions array
        while (this.localPositions.length < this.positions.length) {
            this.localPositions.push(new Vector3());
        }
        while (this.localPositions.length > this.positions.length) {
            this.localPositions.pop();
        }

        // Update each local position to be relative to the origin
        for (let i = 0; i < this.positions.length; i++) {
            this.localPositions[i].copy(this.positions[i]).sub(this.splineLocalOrigin);
        }
        this.timedSpline = this.curveType === 'timed' ? new TimedSpline(this.localPositions, this.frameNumbers) : null;
    }

    getPointFrame(frame) {
        const last = this.frameNumbers.length - 1;
        if (this.timedSpline?.valid && last > 0 && this.parentNode?.extrapolateTrack !== false) {
            const index = frame < this.frameNumbers[0] ? 0 : frame > this.frameNumbers[last] ? last : -1;
            if (index >= 0) {
                return this.positions[index].clone().addScaledVector(this.timedSpline.velocityAt(index), frame - this.frameNumbers[index]);
            }
        }
        return super.getPointFrame(frame);
    }

    getLength(steps) {
        // Guard: need at least 2 points for CatmullRomCurve3 to work
        if (!this.localPositions || this.localPositions.length < 2) {
            return 0;
        }

        let len = 0;
        const lastPos = new Vector3()
        const pos = new Vector3()
        this.getPoint(0,lastPos)

        for (let i=1;i<steps;i++){
            const t = i/(steps-1) // go from 0 to 1, so we need steps-1 for the last one
            this.getPoint(t,pos)
            len += pos.clone().sub(lastPos).length()
            lastPos.copy(pos)
        }

        return len;
    }

    // get value at t (parametric input, 0..1) into the vector point
    getPoint(t,point) {
        // Straight segments for linear mode and for short tracks; the base handles the
        // one- and zero-point cases too.
        if (this.isLinear()) {
            return super.getPoint(t, point);
        }
        // Get point in local coordinates, then add the offset to get world coordinates
        (this.timedSpline ?? this.spline).getPoint(t, point);
        point.add(this.splineLocalOrigin);
        return point;
    }


    // Rebuild the drawn curve from the current control points. Split out of
    // updatePointEditorGraphics() so it can run on EVERY path that moves control
    // points: syncing localPositions without this would leave getPoint() reporting
    // the new curve while the visible line still showed the old shape.
    updateSplineMesh() {
        // Guard: spline may not exist yet during parent constructor call
        if (!this.spline || !this.spline.mesh || !this.localPositions) {
            return;
        }

        const splineMesh = this.spline.mesh;

        // One point (or none) is not a line. Hidden rather than left alone, because
        // simply returning would leave the LAST shape drawn on screen — delete a track
        // down to one point and the old curve would still be hanging there.
        if (this.localPositions.length < 2) {
            splineMesh.visible = false;
            return;
        }
        splineMesh.visible = this.enable;

        const point = new Vector3();
        const position = splineMesh.sourceGeometry.attributes.position;

        // Set mesh vertices in local coordinates (relative to splineLocalOrigin)
        // This avoids GPU precision issues with large world coordinates
        for (let i = 0; i < this.ARC_SEGMENTS; i++) {
            const t = i / (this.ARC_SEGMENTS - 1);
            if (this.isLinear()) {
                // Linear interpolation in local coords (PointEditor-style)
                const np = this.localPositions.length;
                let a = Math.floor(t * (np - 1));
                if (t >= 1.0) a = np - 2;
                const b = a + 1;
                const f = t * (np - 1) - a;
                point.copy(this.localPositions[b]).sub(this.localPositions[a]).multiplyScalar(f).add(this.localPositions[a]);
            } else {
                (this.timedSpline ?? this.spline).getPoint(t, point); // Get in local coords (don't add offset)
            }
            position.setXYZ(i, point.x, point.y, point.z);
        }
        position.needsUpdate = true;
        splineMesh.syncGeometry();

        // Position the mesh at the local origin to place it correctly in world space
        splineMesh.position.copy(this.splineLocalOrigin);
    }

    setCurveType(type) {
        this.curveType = type;
        if (type !== 'linear' && type !== 'timed') {
            this.spline.curveType = type === 'catmull' ? 'catmullrom' : type;
        }
        this.updatePointEditorGraphics();
    }

    /**
     * Clean up resources when the spline editor is disposed
     * Extends the base PointEditor dispose to also clean up the spline mesh
     */
    dispose() {
        // Clean up the spline mesh
        if (this.spline && this.spline.mesh) {
            this.scene.remove(this.spline.mesh);
            this.spline.mesh.geometry.dispose();
            this.spline.mesh.material.dispose();
        }

        // Call parent dispose to clean up position indicator and other resources
        super.dispose();
    }

}