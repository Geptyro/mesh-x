/**
 * Z-oriented cylinder or frustum (tapered cylinder).
 *
 * Supports two modes:
 * - `halfHeight` — centered from z=-halfHeight to z=+halfHeight
 * - `zTop`/`zBot` — explicit top and bottom Z positions
 *
 * Supports tapering:
 * - `radius` — uniform radius (default)
 * - `radiusTop`/`radiusBot` — different radii for top and bottom
 *
 * @param {GeometryBuilder} geo
 * @param {object} opts
 * @param {number} [opts.radius] - uniform radius (used if radiusTop/radiusBot not set)
 * @param {number} [opts.radiusTop] - radius at top (defaults to radius)
 * @param {number} [opts.radiusBot] - radius at bottom (defaults to radius)
 * @param {number} [opts.halfHeight] - half-height (centered mode)
 * @param {number} [opts.zTop] - top Z position (overrides halfHeight)
 * @param {number} [opts.zBot] - bottom Z position (overrides halfHeight)
 * @param {number} [opts.segs=8] - circumference segments
 * @returns {{ topRing: number[], botRing: number[], topCenter: number, botCenter: number }}
 */
export default function zCylinder(geo, { radius, radiusTop, radiusBot, halfHeight, zTop, zBot, segs = 8 }) {
	const rTop = radiusTop ?? radius
	const rBot = radiusBot ?? radius
	const zt = zTop ?? halfHeight
	const zb = zBot ?? -halfHeight

	const topRing = []
	const botRing = []

	for (let i = 0; i < segs; i++) {
		const a = 2 * Math.PI * i / segs
		const c = Math.cos(a)
		const s = Math.sin(a)
		topRing.push(geo.addVertex(c * rTop, s * rTop, zt))
		botRing.push(geo.addVertex(c * rBot, s * rBot, zb))
	}

	// Side faces — [top_i, bot_i, bot_j, top_j] for outward normals with CCW ring
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([topRing[i], botRing[i], botRing[j], topRing[j]])
	}

	// Top cap — fan from center, CCW from +Z → normal = +Z
	const topCenter = geo.addVertex(0, 0, zt)
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([topCenter, topRing[i], topRing[j]])
	}

	// Bottom cap — fan from center, CW from +Z → normal = -Z
	const botCenter = geo.addVertex(0, 0, zb)
	for (let i = 0; i < segs; i++) {
		const j = (i + 1) % segs
		geo.addFace([botCenter, botRing[j], botRing[i]])
	}

	return { topRing, botRing, topCenter, botCenter }
}
