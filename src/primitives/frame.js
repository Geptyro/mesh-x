/**
 * Raised rectangular frame around a hole.
 * Port of bmesh_frame from build_primitives.py.
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number} opts.positionX - X position of the frame back face
 * @param {number} opts.centerY
 * @param {number} opts.centerZ
 * @param {number} opts.innerHY - inner half-height in Y
 * @param {number} opts.innerHZ - inner half-height in Z
 * @param {number} opts.frameWidth - width of the frame border
 * @param {number} opts.frameDepth - how far it protrudes in -X
 * @returns {{ front: number[], back: number[] }} 8 vertex indices each
 */
export default function frame(geo, {
	positionX, centerY, centerZ,
	innerHY, innerHZ, frameWidth, frameDepth,
}) {
	const ox = positionX
	// Outer corners
	const oy0 = centerY - innerHY - frameWidth
	const oy1 = centerY + innerHY + frameWidth
	const oz0 = centerZ - innerHZ - frameWidth
	const oz1 = centerZ + innerHZ + frameWidth
	// Inner corners
	const iy0 = centerY - innerHY
	const iy1 = centerY + innerHY
	const iz0 = centerZ - innerHZ
	const iz1 = centerZ + innerHZ

	// Front face verts (protruding in -X)
	const fl = [
		geo.addVertex(ox - frameDepth, oy0, oz0),  // 0 outer BL
		geo.addVertex(ox - frameDepth, oy1, oz0),  // 1 outer BR
		geo.addVertex(ox - frameDepth, oy1, oz1),  // 2 outer TR
		geo.addVertex(ox - frameDepth, oy0, oz1),  // 3 outer TL
		geo.addVertex(ox - frameDepth, iy0, iz0),  // 4 inner BL
		geo.addVertex(ox - frameDepth, iy1, iz0),  // 5 inner BR
		geo.addVertex(ox - frameDepth, iy1, iz1),  // 6 inner TR
		geo.addVertex(ox - frameDepth, iy0, iz1),  // 7 inner TL
	]
	// Back face verts (at body surface)
	const bl = [
		geo.addVertex(ox, oy0, oz0),  // 0
		geo.addVertex(ox, oy1, oz0),  // 1
		geo.addVertex(ox, oy1, oz1),  // 2
		geo.addVertex(ox, oy0, oz1),  // 3
		geo.addVertex(ox, iy0, iz0),  // 4
		geo.addVertex(ox, iy1, iz0),  // 5
		geo.addVertex(ox, iy1, iz1),  // 6
		geo.addVertex(ox, iy0, iz1),  // 7
	]

	// Front frame face (4 quads)
	geo.addFace([fl[4], fl[5], fl[1], fl[0]])  // bottom
	geo.addFace([fl[5], fl[6], fl[2], fl[1]])  // right
	geo.addFace([fl[6], fl[7], fl[3], fl[2]])  // top
	geo.addFace([fl[7], fl[4], fl[0], fl[3]])  // left

	// Outer side faces (connect front to back)
	geo.addFace([bl[3], fl[3], fl[0], bl[0]])  // left outer
	geo.addFace([fl[2], bl[2], bl[1], fl[1]])  // right outer
	geo.addFace([fl[1], bl[1], bl[0], fl[0]])  // bottom outer
	geo.addFace([bl[2], fl[2], fl[3], bl[3]])  // top outer

	// Inner side faces (connect front to back at hole opening)
	geo.addFace([fl[7], bl[7], bl[4], fl[4]])  // left inner
	geo.addFace([bl[6], fl[6], fl[5], bl[5]])  // right inner
	geo.addFace([bl[5], fl[5], fl[4], bl[4]])  // bottom inner
	geo.addFace([fl[6], bl[6], bl[7], fl[7]])  // top inner

	return { front: fl, back: bl }
}
