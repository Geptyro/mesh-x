/**
 * UV projection functions.
 * Each takes a GeometryBuilder + swatch bounds and returns a Float32Array of UVs
 * matching the triangulated vertex order.
 */

/**
 * Point projection — all UVs map to swatch center.
 * @param {object} geo
 * @param {number[]} bounds - [uMin, uMax, vMin, vMax] default bounds
 * @param {number[][]|null} boundsPerTri - optional per-triangle bounds override
 */
export function projectPoint(geo, bounds, boundsPerTri) {
	const [uMin, uMax, vMin, vMax] = bounds
	const u = (uMin + uMax) / 2
	const v = (vMin + vMax) / 2

	const tris = geo.triangulate()
	const uvs = new Float32Array(tris.length * 2)
	if (boundsPerTri) {
		for (let t = 0; t < tris.length; t += 3) {
			const b = boundsPerTri[t / 3]
			const tu = (b[0] + b[1]) / 2
			const tv = (b[2] + b[3]) / 2
			for (let vi = 0; vi < 3; vi++) {
				uvs[(t + vi) * 2] = tu
				uvs[(t + vi) * 2 + 1] = tv
			}
		}
	} else {
		for (let i = 0; i < tris.length; i++) {
			uvs[i * 2] = u
			uvs[i * 2 + 1] = v
		}
	}
	return uvs
}

/**
 * Box projection — project each triangle onto its dominant-axis plane,
 * remap into swatch bounds. Port of set_uvs_box from build_utils.py.
 * @param {object} geo
 * @param {number[]} bounds - [uMin, uMax, vMin, vMax] default bounds
 * @param {number[][]|null} boundsPerTri - optional per-triangle bounds override
 */
export function projectBox(geo, bounds, boundsPerTri) {
	const bbox = geo.computeBBox()
	const sx = bbox.size[0] > 1e-9 ? bbox.size[0] : 1.0
	const sy = bbox.size[1] > 1e-9 ? bbox.size[1] : 1.0
	const sz = bbox.size[2] > 1e-9 ? bbox.size[2] : 1.0

	const tris = geo.triangulate()
	const normals = geo.computeFlatNormals()
	const uvs = new Float32Array(tris.length * 2)

	for (let t = 0; t < tris.length; t += 3) {
		const b = boundsPerTri ? boundsPerTri[t / 3] : bounds
		const [uMin, uMax, vMin, vMax] = b

		// Face normal from first vertex of triangle
		const ni = t * 3
		const ax = Math.abs(normals[ni])
		const ay = Math.abs(normals[ni + 1])
		const az = Math.abs(normals[ni + 2])

		for (let v = 0; v < 3; v++) {
			const vi = tris[t + v] * 3
			const cx = geo._positions[vi]
			const cy = geo._positions[vi + 1]
			const cz = geo._positions[vi + 2]
			let rawU, rawV

			if (ax >= ay && ax >= az) {
				rawU = (cy - bbox.min[1]) / sy
				rawV = (cz - bbox.min[2]) / sz
			} else if (ay >= ax && ay >= az) {
				rawU = (cx - bbox.min[0]) / sx
				rawV = (cz - bbox.min[2]) / sz
			} else {
				rawU = (cx - bbox.min[0]) / sx
				rawV = (cy - bbox.min[1]) / sy
			}

			const ui = (t + v) * 2
			uvs[ui] = uMin + rawU * (uMax - uMin)
			uvs[ui + 1] = vMin + rawV * (vMax - vMin)
		}
	}

	return uvs
}

/**
 * Cylindrical projection — angle→U, height→V within swatch bounds.
 * Port of set_uvs_cylinder from build_utils.py.
 * @param {'X'|'Y'|'Z'} axis - height axis
 * @param {number[][]|null} boundsPerTri - optional per-triangle bounds override
 */
export function projectCylinder(geo, bounds, boundsPerTri, axis = 'X') {
	const [uMin, uMax, vMin, vMax] = bounds

	let getAngle, getHeight
	if (axis === 'X') {
		getAngle = (x, y, z) => Math.atan2(z, y)
		getHeight = (x, y, z) => x
	} else if (axis === 'Y') {
		getAngle = (x, y, z) => Math.atan2(x, z)
		getHeight = (x, y, z) => y
	} else {
		getAngle = (x, y, z) => Math.atan2(y, x)
		getHeight = (x, y, z) => z
	}

	// Find height range
	let hMin = Infinity, hMax = -Infinity
	for (let i = 0; i < geo._positions.length; i += 3) {
		const h = getHeight(geo._positions[i], geo._positions[i + 1], geo._positions[i + 2])
		if (h < hMin) hMin = h
		if (h > hMax) hMax = h
	}
	const hRange = (hMax - hMin) > 1e-9 ? (hMax - hMin) : 1.0

	const tris = geo.triangulate()
	const uvs = new Float32Array(tris.length * 2)

	for (let i = 0; i < tris.length; i++) {
		const b = boundsPerTri ? boundsPerTri[Math.floor(i / 3)] : bounds
		const vi = tris[i] * 3
		const x = geo._positions[vi]
		const y = geo._positions[vi + 1]
		const z = geo._positions[vi + 2]

		const angle = getAngle(x, y, z)
		const rawU = (angle + Math.PI) / (2 * Math.PI)
		const rawV = (getHeight(x, y, z) - hMin) / hRange

		uvs[i * 2] = b[0] + rawU * (b[1] - b[0])
		uvs[i * 2 + 1] = b[2] + rawV * (b[3] - b[2])
	}

	return uvs
}

/**
 * Spherical projection — longitude→U, latitude→V within swatch bounds.
 * Port of set_uvs_sphere from build_utils.py.
 * @param {number[][]|null} boundsPerTri - optional per-triangle bounds override
 */
export function projectSphere(geo, bounds, boundsPerTri) {
	const [uMin, uMax, vMin, vMax] = bounds

	// Compute center of mesh
	let cx = 0, cy = 0, cz = 0
	const count = geo.vertexCount
	for (let i = 0; i < geo._positions.length; i += 3) {
		cx += geo._positions[i]
		cy += geo._positions[i + 1]
		cz += geo._positions[i + 2]
	}
	cx /= count
	cy /= count
	cz /= count

	const tris = geo.triangulate()
	const uvs = new Float32Array(tris.length * 2)

	for (let i = 0; i < tris.length; i++) {
		const b = boundsPerTri ? boundsPerTri[Math.floor(i / 3)] : bounds
		const vi = tris[i] * 3
		const dx = geo._positions[vi] - cx
		const dy = geo._positions[vi + 1] - cy
		const dz = geo._positions[vi + 2] - cz
		const r = Math.sqrt(dx * dx + dy * dy + dz * dz)

		let rawU, rawV
		if (r < 1e-9) {
			rawU = 0.5
			rawV = 0.5
		} else {
			rawU = (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)
			rawV = (Math.asin(Math.max(-1, Math.min(1, dz / r))) + Math.PI / 2) / Math.PI
		}

		uvs[i * 2] = b[0] + rawU * (b[1] - b[0])
		uvs[i * 2 + 1] = b[2] + rawV * (b[3] - b[2])
	}

	return uvs
}
