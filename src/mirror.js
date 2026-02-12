import GeometryBuilder from './GeometryBuilder.js'

/**
 * Mirror a geometry across an axis. Returns a new GeometryBuilder
 * with reflected vertex positions and reversed face winding.
 *
 * @param {GeometryBuilder} geo
 * @param {'x'|'y'|'z'} axis - axis to reflect across
 * @returns {GeometryBuilder}
 */
export default function mirror(geo, axis) {
	const idx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
	const result = new GeometryBuilder()

	for (let i = 0; i < geo._positions.length; i += 3) {
		const x = geo._positions[i]
		const y = geo._positions[i + 1]
		const z = geo._positions[i + 2]
		result.addVertex(
			idx === 0 ? -x : x,
			idx === 1 ? -y : y,
			idx === 2 ? -z : z,
		)
	}

	for (const face of geo._faces) {
		result.addFace([...face].reverse())
	}

	return result
}
