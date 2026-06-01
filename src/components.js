/**
 * JSX-compatible component functions for declarative mesh creation.
 * These combine GeometryBuilder + primitive + Mesh in a single call,
 * and work as JSX components via h.js's `type(partProps)` mechanism.
 */
import GeometryBuilder from './GeometryBuilder.js'
import Mesh from './Mesh.js'
import boxPrimitive from './primitives/box.js'
import extrudePrimitive from './primitives/extrude.js'
import zCylinderPrimitive from './primitives/zCylinder.js'
import spherePrimitive from './primitives/sphere.js'
import { AnimationWorkspace, FrameAnimation } from './frameAnimation.js'

export { Text, loadFont } from './text.js'

export function Box({ name, swatch, uvMode, yBack, yFront, hx, zTop, zBot, cutouts, autoSmoothAngle }) {
	const geo = new GeometryBuilder()
	boxPrimitive(geo, { yBack, yFront, hx, zTop, zBot, cutouts })
	return new Mesh({ name, geometry: geo, swatch, uvMode, autoSmoothAngle })
}

export function Extrude({ name, swatch, uvMode, profile, hx, autoSmoothAngle }) {
	const geo = new GeometryBuilder()
	extrudePrimitive(geo, { profile, hx })
	return new Mesh({ name, geometry: geo, swatch, uvMode, autoSmoothAngle })
}

export function Cylinder({ name, swatch, uvMode, autoSmoothAngle, radius, radiusTop, radiusBot, halfHeight, zTop, zBot, segs }) {
	const geo = new GeometryBuilder()
	zCylinderPrimitive(geo, { radius, radiusTop, radiusBot, halfHeight, zTop, zBot, segs })
	return new Mesh({ name, geometry: geo, swatch, uvMode, autoSmoothAngle })
}

export function Sphere({ name, swatch, uvMode, autoSmoothAngle, radius, rx, ry, rz, segsLat, segsLon }) {
	const geo = new GeometryBuilder()
	spherePrimitive(geo, { rx: rx || radius, ry, rz, segsLat, segsLon })
	return new Mesh({ name, geometry: geo, swatch, uvMode, autoSmoothAngle })
}

export function AnimatedMesh({ geometry, groups, chains, recomputeDepthFn, children, ...meshProps }) {
	const workspace = new AnimationWorkspace(geometry, groups, chains || new Map(), { recomputeDepthFn })
	if (children) {
		for (const child of children) {
			if (child instanceof FrameAnimation) {
				workspace.generate(child.name, child.frames, child.fn)
			}
		}
	}
	return new Mesh({ geometry, ...meshProps })
}
