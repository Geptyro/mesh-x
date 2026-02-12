/**
 * UV sphere centered at (cx, cy, cz).
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number} [opts.cx=0] - center X
 * @param {number} [opts.cy=0] - center Y
 * @param {number} [opts.cz=0] - center Z
 * @param {number} opts.rx - radius X
 * @param {number} [opts.ry] - radius Y (defaults to rx)
 * @param {number} [opts.rz] - radius Z (defaults to rx)
 * @param {number} [opts.segsLat=6] - latitude bands (vertical slices)
 * @param {number} [opts.segsLon=8] - longitude segments (horizontal)
 * @returns {{ top: number, bottom: number, rings: number[][], vertices: number[] }}
 */
export default function sphere(geo, { cx = 0, cy = 0, cz = 0, rx, ry, rz, segsLat = 6, segsLon = 8 }) {
	if (ry === undefined) ry = rx
	if (rz === undefined) rz = rx

	// Top pole
	const top = geo.addVertex(cx, cy, cz + rz)

	// Latitude rings (from top to bottom, excluding poles)
	const rings = []
	for (let lat = 1; lat < segsLat; lat++) {
		const phi = Math.PI * lat / segsLat // 0 at top pole, PI at bottom
		const sinP = Math.sin(phi)
		const cosP = Math.cos(phi)
		const ring = []
		for (let lon = 0; lon < segsLon; lon++) {
			const theta = 2 * Math.PI * lon / segsLon
			ring.push(geo.addVertex(
				cx + rx * sinP * Math.cos(theta),
				cy + ry * sinP * Math.sin(theta),
				cz + rz * cosP,
			))
		}
		rings.push(ring)
	}

	// Bottom pole
	const bottom = geo.addVertex(cx, cy, cz - rz)

	// Top cap — triangle fan from top pole to first ring
	const firstRing = rings[0]
	for (let i = 0; i < segsLon; i++) {
		const j = (i + 1) % segsLon
		geo.addFace([top, firstRing[i], firstRing[j]])
	}

	// Middle bands — quads between adjacent rings
	for (let lat = 0; lat < rings.length - 1; lat++) {
		const r0 = rings[lat]
		const r1 = rings[lat + 1]
		for (let i = 0; i < segsLon; i++) {
			const j = (i + 1) % segsLon
			geo.addFace([r0[i], r1[i], r1[j], r0[j]])
		}
	}

	// Bottom cap — triangle fan from last ring to bottom pole
	const lastRing = rings[rings.length - 1]
	for (let i = 0; i < segsLon; i++) {
		const j = (i + 1) % segsLon
		geo.addFace([lastRing[i], bottom, lastRing[j]])
	}

	const vertices = [top]
	for (const ring of rings) vertices.push(...ring)
	vertices.push(bottom)

	return { top, bottom, rings, vertices }
}
