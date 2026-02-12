/**
 * Open-top box with inner walls (like a magazine).
 * Port of bmesh_hollow_box from build_primitives.py.
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number} opts.centerX
 * @param {number} opts.centerY
 * @param {number} opts.hx - half-extent in X
 * @param {number} opts.hy - half-extent in Y
 * @param {number} opts.zTop
 * @param {number} opts.zBot
 * @param {number} opts.wall - wall thickness
 * @returns {{ outer: number[], inner: number[] }} vertex indices (8 each)
 */
export default function hollowBox(geo, { centerX, centerY, hx, hy, zTop, zBot, wall }) {
	// Outer verts: 0-3 bottom, 4-7 top
	const o = [
		geo.addVertex(centerX - hx, centerY - hy, zBot),  // 0
		geo.addVertex(centerX + hx, centerY - hy, zBot),  // 1
		geo.addVertex(centerX + hx, centerY + hy, zBot),  // 2
		geo.addVertex(centerX - hx, centerY + hy, zBot),  // 3
		geo.addVertex(centerX - hx, centerY - hy, zTop),  // 4
		geo.addVertex(centerX + hx, centerY - hy, zTop),  // 5
		geo.addVertex(centerX + hx, centerY + hy, zTop),  // 6
		geo.addVertex(centerX - hx, centerY + hy, zTop),  // 7
	]

	// Inner verts
	const ix0 = centerX - hx + wall
	const ix1 = centerX + hx - wall
	const iy0 = centerY - hy + wall
	const iy1 = centerY + hy - wall

	const n = [
		geo.addVertex(ix0, iy0, zBot),  // 0
		geo.addVertex(ix1, iy0, zBot),  // 1
		geo.addVertex(ix1, iy1, zBot),  // 2
		geo.addVertex(ix0, iy1, zBot),  // 3
		geo.addVertex(ix0, iy0, zTop),  // 4
		geo.addVertex(ix1, iy0, zTop),  // 5
		geo.addVertex(ix1, iy1, zTop),  // 6
		geo.addVertex(ix0, iy1, zTop),  // 7
	]

	// Outer faces (no top)
	geo.addFace([o[3], o[2], o[1], o[0]])  // bottom
	geo.addFace([o[0], o[1], o[5], o[4]])  // back
	geo.addFace([o[2], o[3], o[7], o[6]])  // front
	geo.addFace([o[0], o[4], o[7], o[3]])  // left
	geo.addFace([o[1], o[2], o[6], o[5]])  // right

	// Inner faces (no top)
	geo.addFace([n[0], n[1], n[2], n[3]])  // bottom inside
	geo.addFace([n[4], n[5], n[1], n[0]])  // back inside
	geo.addFace([n[6], n[7], n[3], n[2]])  // front inside
	geo.addFace([n[7], n[4], n[0], n[3]])  // left inside
	geo.addFace([n[5], n[6], n[2], n[1]])  // right inside

	// Top rim (connect outer to inner)
	geo.addFace([o[4], o[5], n[5], n[4]])  // back rim
	geo.addFace([o[6], o[7], n[7], n[6]])  // front rim
	geo.addFace([o[7], o[4], n[4], n[7]])  // left rim
	geo.addFace([o[5], o[6], n[6], n[5]])  // right rim

	return { outer: o, inner: n }
}
