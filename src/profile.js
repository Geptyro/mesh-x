import Mesh from './Mesh.js'

/**
 * Extract a 2D convex-hull profile from a node tree by projecting
 * all mesh vertices along one axis.
 *
 * @param {Node} node — root of the subtree to scan
 * @param {'x'|'y'|'z'} axis — axis to project along (dropped from output)
 * @returns {number[][]} convex hull as [[u, v], ...] in CCW order
 *
 * Axis mapping:
 *   'x' → profile in [y, z]
 *   'y' → profile in [x, z]
 *   'z' → profile in [x, y]
 */
export default function projectProfile(node, axis) {
	const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
	const uIdx = axisIdx === 0 ? 1 : 0
	const vIdx = axisIdx === 2 ? 1 : 2

	// Collect all 2D projected points with accumulated position offsets
	const points = []
	collectPoints(node, [0, 0, 0], points, uIdx, vIdx)

	return convexHull(points)
}

function collectPoints(node, offset, points, uIdx, vIdx) {
	const pos = [
		offset[0] + node.position[0],
		offset[1] + node.position[1],
		offset[2] + node.position[2],
	]

	if (node instanceof Mesh && node.geometry) {
		const p = node.geometry._positions
		for (let i = 0; i < p.length; i += 3) {
			points.push([
				p[i + uIdx] + pos[uIdx],
				p[i + vIdx] + pos[vIdx],
			])
		}
	}

	for (const child of node.children) {
		collectPoints(child, pos, points, uIdx, vIdx)
	}
}

/**
 * Andrew's monotone chain convex hull — O(n log n).
 * Returns CCW-ordered hull points.
 */
function convexHull(points) {
	if (points.length < 3) return points.slice()

	// Sort by u, then v
	const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])

	// Remove duplicates (within epsilon)
	const EPS = 1e-6
	const unique = [sorted[0]]
	for (let i = 1; i < sorted.length; i++) {
		const p = sorted[i]
		const prev = unique[unique.length - 1]
		if (Math.abs(p[0] - prev[0]) > EPS || Math.abs(p[1] - prev[1]) > EPS) {
			unique.push(p)
		}
	}
	if (unique.length < 3) return unique

	function cross(o, a, b) {
		return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
	}

	// Lower hull
	const lower = []
	for (const p of unique) {
		while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
			lower.pop()
		}
		lower.push(p)
	}

	// Upper hull
	const upper = []
	for (let i = unique.length - 1; i >= 0; i--) {
		const p = unique[i]
		while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
			upper.pop()
		}
		upper.push(p)
	}

	// Remove last point of each half (duplicate of first point of the other)
	lower.pop()
	upper.pop()

	return lower.concat(upper)
}
