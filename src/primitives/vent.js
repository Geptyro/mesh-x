/**
 * Louvered vent grooves — replaces a quad with horizontal slit geometry.
 *
 * Grooves run parallel to the v0→v3 edge. The face is divided
 * along the v0→v1 edge into alternating bars (surface-level) and
 * grooves (recessed inward). Each groove is a 5-sided channel:
 * top wall, bottom wall, left wall, right wall, and recessed back.
 *
 * @param {GeometryBuilder} geo
 * @param {number[]} corners - [v0, v1, v2, v3] quad vertex indices (CCW from outside).
 *   v0→v3 = top edge (groove direction), v0→v1 = left edge (division direction).
 * @param {object} opts
 * @param {number} [opts.slits=3] - number of groove channels
 * @param {number} opts.depth - groove depth in world units (positive = inward)
 * @param {string} [opts.swatch] - swatch for groove interior faces
 */
export default function vent(geo, corners, { slits = 3, depth, swatch }) {
	const [v0, v1, v2, v3] = corners

	// Read corner positions
	const pos = (v) => [
		geo._positions[v * 3],
		geo._positions[v * 3 + 1],
		geo._positions[v * 3 + 2],
	]
	const p0 = pos(v0) // top-left
	const p1 = pos(v1) // bottom-left
	const p2 = pos(v2) // bottom-right
	const p3 = pos(v3) // top-right

	// Edge vectors for interpolation
	const eL = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]] // left edge (v0→v1)
	const eR = [p2[0] - p3[0], p2[1] - p3[1], p2[2] - p3[2]] // right edge (v3→v2)

	// Face normal (outward) from cross product of edges
	const eTop = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]]
	const nx = eL[1] * eTop[2] - eL[2] * eTop[1]
	const ny = eL[2] * eTop[0] - eL[0] * eTop[2]
	const nz = eL[0] * eTop[1] - eL[1] * eTop[0]
	const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz)
	const inX = -nx / nLen * depth
	const inY = -ny / nLen * depth
	const inZ = -nz / nLen * depth

	// Number of strips: bars at edges, grooves between
	// [bar, groove, bar, groove, ..., bar] = (slits + 1) bars + slits grooves
	const N = 2 * slits + 1

	// Create row vertices at each strip boundary
	const rows = []
	for (let i = 0; i <= N; i++) {
		const t = i / N

		// Surface-level: reuse original corner vertices at edges
		let surfL, surfR
		if (i === 0) {
			surfL = v0; surfR = v3
		} else if (i === N) {
			surfL = v1; surfR = v2
		} else {
			surfL = geo.addVertex(
				p0[0] + eL[0] * t,
				p0[1] + eL[1] * t,
				p0[2] + eL[2] * t,
			)
			surfR = geo.addVertex(
				p3[0] + eR[0] * t,
				p3[1] + eR[1] * t,
				p3[2] + eR[2] * t,
			)
		}

		// Recessed vertices (pushed inward along face normal)
		const lx = p0[0] + eL[0] * t
		const ly = p0[1] + eL[1] * t
		const lz = p0[2] + eL[2] * t
		const rx = p3[0] + eR[0] * t
		const ry = p3[1] + eR[1] * t
		const rz = p3[2] + eR[2] * t
		const recL = geo.addVertex(lx + inX, ly + inY, lz + inZ)
		const recR = geo.addVertex(rx + inX, ry + inY, rz + inZ)

		rows.push({ surfL, surfR, recL, recR })
	}

	// Helper: add face with optional swatch
	const addSwatchFace = (verts) => {
		const idx = geo._faces.length
		geo.addFace(verts)
		if (swatch) geo._faceSwatch[idx] = swatch
	}

	// Build faces for each strip
	for (let strip = 0; strip < N; strip++) {
		const top = rows[strip]
		const bot = rows[strip + 1]
		const isGroove = strip % 2 === 1

		if (isGroove) {
			// Groove back face (recessed, same winding as original — faces outward)
			addSwatchFace([top.recL, bot.recL, bot.recR, top.recR])

			// Top wall (ceiling — faces downward into groove)
			addSwatchFace([top.surfR, top.surfL, top.recL, top.recR])

			// Bottom wall (floor — faces upward into groove)
			addSwatchFace([bot.surfL, bot.surfR, bot.recR, bot.recL])

			// Left wall (faces rightward into groove)
			addSwatchFace([top.surfL, bot.surfL, bot.recL, top.recL])

			// Right wall (faces leftward into groove)
			addSwatchFace([top.recR, bot.recR, bot.surfR, top.surfR])
		} else {
			// Bar face (at surface level, same winding as original)
			geo.addFace([top.surfL, bot.surfL, bot.surfR, top.surfR])
		}
	}
}
