/**
 * Clip a 2D convex polygon against a half-plane (Sutherland-Hodgman).
 * @param {number[][]} poly - array of [u, v] points
 * @param {number} axis - 0 for U, 1 for V
 * @param {number} threshold
 * @param {string} keepSide - 'below' (<=) or 'above' (>=)
 * @returns {number[][]} clipped polygon (may be empty)
 */
function clipPolygon(poly, axis, threshold, keepSide) {
	const out = []
	const n = poly.length
	for (let i = 0; i < n; i++) {
		const curr = poly[i]
		const next = poly[(i + 1) % n]
		const cVal = curr[axis]
		const nVal = next[axis]
		const cInside = keepSide === 'below' ? cVal <= threshold : cVal >= threshold
		const nInside = keepSide === 'below' ? nVal <= threshold : nVal >= threshold

		if (cInside) out.push(curr)

		if (cInside !== nInside) {
			const t = (threshold - cVal) / (nVal - cVal)
			const iu = curr[0] + t * (next[0] - curr[0])
			const iv = curr[1] + t * (next[1] - curr[1])
			out.push([iu, iv])
		}
	}
	return out
}

/**
 * Cut rectangular holes in a flat face and emit sub-faces + tunnel walls.
 *
 * The face polygon is defined in a 2D coordinate system [u, v].
 * `toWorld(u, v)` maps these to 3D positions on the face surface.
 * `depthDir` is a unit vector pointing into the mesh (tunnel direction).
 *
 * Tunnel wall winding is automatically derived from the face polygon's
 * signed area (CW vs CCW in UV space).
 *
 * @param {GeometryBuilder} geo
 * @param {number[][]} facePoly - face polygon as [u, v] pairs
 * @param {object[]} cutouts - array of { cu, cv, hu, hv, depth }
 * @param {function} toWorld - (u, v) => [x, y, z]
 * @param {number[]} depthDir - unit vector for tunnel direction
 */
export default function applyCutouts(geo, facePoly, cutouts, toWorld, depthDir) {
	// Signed area determines face polygon winding in UV space
	let signedArea = 0
	for (let i = 0; i < facePoly.length; i++) {
		const j = (i + 1) % facePoly.length
		signedArea += facePoly[i][0] * facePoly[j][1] - facePoly[j][0] * facePoly[i][1]
	}
	const flip = signedArea > 0

	for (const { cu, cv, hu, hv, depth } of cutouts) {
		const uMin = cu - hu, uMax = cu + hu
		const vMin = cv - hv, vMax = cv + hv

		// Subdivide face polygon into regions around the hole
		const below = clipPolygon(facePoly, 1, vMin, 'below')
		const above = clipPolygon(facePoly, 1, vMax, 'above')
		const band = clipPolygon(clipPolygon(facePoly, 1, vMin, 'above'), 1, vMax, 'below')
		const bandLeft = clipPolygon(band, 0, uMin, 'below')
		const bandRight = clipPolygon(band, 0, uMax, 'above')

		// Emit sub-faces around the hole
		for (const sub of [below, above, bandLeft, bandRight]) {
			if (sub.length >= 3) {
				const verts = sub.map(([u, v]) => {
					const [x, y, z] = toWorld(u, v)
					return geo.addVertex(x, y, z)
				})
				geo.addFace(verts)
			}
		}

		// Cutout rectangle corners in CCW order (in UV space)
		const corners = [[uMin, vMin], [uMax, vMin], [uMax, vMax], [uMin, vMax]]

		const outer = corners.map(([u, v]) => {
			const [x, y, z] = toWorld(u, v)
			return geo.addVertex(x, y, z)
		})

		const inner = corners.map(([u, v]) => {
			const [x, y, z] = toWorld(u, v)
			return geo.addVertex(
				x + depthDir[0] * depth,
				y + depthDir[1] * depth,
				z + depthDir[2] * depth
			)
		})

		// 4 tunnel wall quads — winding depends on face polygon orientation
		for (let i = 0; i < 4; i++) {
			const j = (i + 1) % 4
			if (flip) {
				geo.addFace([outer[j], inner[j], inner[i], outer[i]])
			} else {
				geo.addFace([outer[i], inner[i], inner[j], outer[j]])
			}
		}

		// Back face closes the tunnel
		if (flip) {
			geo.addFace([inner[0], inner[1], inner[2], inner[3]])
		} else {
			geo.addFace([inner[3], inner[2], inner[1], inner[0]])
		}
	}
}
