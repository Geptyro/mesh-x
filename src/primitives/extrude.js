import applyCutouts from './cutout.js'

/**
 * Extrude a closed 2D profile along the X axis.
 *
 * Profile is defined in the YZ plane. The resulting mesh spans from -hx to +hx.
 * End caps are centroid-fan triangulated. Side quads connect left and right rings.
 * Profile winding is auto-normalized to CCW (viewed from +X) via signed area.
 *
 * Cutouts cut rectangular holes in specific side faces. Each cutout specifies:
 *   { edge, cu, cv, hu, hv, depth }
 * where `edge` is the profile edge index (in the original profile order, before
 * CCW normalization), `cu`/`cv` are the hole center in face-local UV space
 * (U along X, V along edge direction), and `depth` is the tunnel depth.
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number[][]} opts.profile - closed polygon as [[y, z], ...]
 * @param {number} opts.hx - half-width along X
 * @param {object[]} [opts.cutouts] - array of { edge, cu, cv, hu, hv, depth }
 * @returns {{ left: number[], right: number[] }} vertex index arrays per side
 */
export default function extrude(geo, { profile, hx, cutouts = [] }) {
	// Ensure CCW winding (positive signed area in YZ viewed from +X)
	let signedArea = 0
	for (let i = 0; i < profile.length; i++) {
		const j = (i + 1) % profile.length
		signedArea += profile[i][0] * profile[j][1] - profile[j][0] * profile[i][1]
	}
	const reversed = signedArea < 0
	if (reversed) {
		profile = [...profile].reverse()
	}

	const n = profile.length

	// Left ring (-hx) and right ring (+hx)
	const left = []
	const right = []
	for (let i = 0; i < n; i++) {
		const [y, z] = profile[i]
		left.push(geo.addVertex(-hx, y, z))
		right.push(geo.addVertex(hx, y, z))
	}

	// Left end cap — viewed from -X, winding must be CW in YZ = reversed profile order
	// Centroid-fan triangulation
	let cy = 0, cz = 0
	for (let i = 0; i < n; i++) {
		cy += profile[i][0]
		cz += profile[i][1]
	}
	cy /= n
	cz /= n

	const leftCenter = geo.addVertex(-hx, cy, cz)
	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n
		// Reversed winding for -X face
		geo.addFace([leftCenter, left[j], left[i]])
	}

	// Right end cap — viewed from +X, winding is CCW = same as profile order
	const rightCenter = geo.addVertex(hx, cy, cz)
	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n
		geo.addFace([rightCenter, right[i], right[j]])
	}

	// Group cutouts by edge index
	const cutoutsByEdge = new Map()
	for (const c of cutouts) {
		const edge = reversed ? (n - 2 - c.edge) : c.edge
		if (!cutoutsByEdge.has(edge)) cutoutsByEdge.set(edge, [])
		cutoutsByEdge.get(edge).push(c)
	}

	// Side quads — connect left[i]→left[j] to right[i]→right[j]
	for (let i = 0; i < n; i++) {
		const j = (i + 1) % n

		if (cutoutsByEdge.has(i)) {
			const dy = profile[j][0] - profile[i][0]
			const dz = profile[j][1] - profile[i][1]
			const edgeLen = Math.sqrt(dy * dy + dz * dz)
			const edgeDirY = dy / edgeLen
			const edgeDirZ = dz / edgeLen

			// Face polygon in UV space (U=X, V=edge distance)
			// Matches vertex order: left[i], left[j], right[j], right[i]
			const facePoly = [[-hx, 0], [-hx, edgeLen], [hx, edgeLen], [hx, 0]]

			const toWorld = (u, v) => [
				u,
				profile[i][0] + v * edgeDirY,
				profile[i][1] + v * edgeDirZ,
			]

			// Default: inward face normal. Override with cutout `dir` for angled tunnels.
			const rawCutouts = cutoutsByEdge.get(i)
			const customDir = rawCutouts.find(c => c.dir)?.dir
			const depthDir = customDir || [0, -dz / edgeLen, dy / edgeLen]

			const edgeCutouts = rawCutouts.map(c => {
				const cv = reversed ? (edgeLen - c.cv) : c.cv
				return { cu: c.cu, cv, hu: c.hu, hv: c.hv, depth: c.depth }
			})

			applyCutouts(geo, facePoly, edgeCutouts, toWorld, depthDir)
		} else {
			geo.addFace([left[i], left[j], right[j], right[i]])
		}
	}

	return { left, right }
}
