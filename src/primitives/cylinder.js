/**
 * Flat-head cylinder (screw/rivet) protruding from a surface along the X axis.
 * Port of bmesh_cylinder from build_primitives.py.
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number} opts.x - position on the surface (X)
 * @param {number} opts.y - position on the surface (Y)
 * @param {number} opts.z - position on the surface (Z)
 * @param {number} opts.sideSign - -1 or +1 for X direction
 * @param {number} opts.radius - cylinder radius in YZ plane
 * @param {number} opts.height - how far it protrudes in X
 * @param {number} [opts.segs=8] - circumference segments
 * @returns {{ backRing: number[], frontRing: number[], center: number }}
 */
export default function cylinder(geo, { x, y, z, sideSign, radius, height, segs = 8 }) {
	const backRing = []
	const frontRing = []

	for (let i = 0; i < segs; i++) {
		const a = 2 * Math.PI * i / segs
		const oy = Math.cos(a) * radius
		const oz = Math.sin(a) * radius
		backRing.push(geo.addVertex(x, y + oy, z + oz))
		frontRing.push(geo.addVertex(x + sideSign * height, y + oy, z + oz))
	}

	// Side faces
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		if (sideSign > 0) {
			geo.addFace([backRing[i], backRing[j], frontRing[j], frontRing[i]])
		} else {
			geo.addFace([backRing[j], backRing[i], frontRing[i], frontRing[j]])
		}
	}

	// Back cap
	if (sideSign > 0) {
		geo.addFace([...backRing].reverse())
	} else {
		geo.addFace([...backRing])
	}

	// Front cap — fan from center
	const center = geo.addVertex(x + sideSign * height, y, z)
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		if (sideSign > 0) {
			geo.addFace([center, frontRing[i], frontRing[j]])
		} else {
			geo.addFace([center, frontRing[j], frontRing[i]])
		}
	}

	return { backRing, frontRing, center }
}
