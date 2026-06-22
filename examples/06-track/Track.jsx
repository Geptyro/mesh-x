/**
 * Track — a closed loop of rectangular pads + inner guide teeth along a path, with
 * a MORPH animation that shifts the whole track by one pad (a tank/vehicle tread).
 * Standalone mesh-x example.
 *
 * Animation: addMorphTarget shifts every pad+guide to the next slot; cycling the
 * morph weight 0→1 makes the tread travel. Identical pads → seamless loop.
 *
 * Default path is a stadium loop (two straights + two semicircle ends) in the YZ
 * plane — like a tank track wrapping around its wheels.
 *
 * Build with: node build.js   (writes 06-track.glb)
 */
import h from 'mesh-x/h.js'
import { Scene, GeometryBuilder, Mesh, MorphAnimation } from 'mesh-x'

function generateStadium(groundLength = 0.5, wheelRadius = 0.06, segs = 40) {
	const hy = groundLength / 2
	const points = []

	// Bottom straight: left → right (along +Y at z = 0)
	for (let i = 0; i < segs; i++) {
		const t = i / segs
		points.push([0, -hy + t * groundLength, 0])
	}

	// Right semicircle (around center [0, hy, wheelRadius])
	for (let i = 0; i < segs; i++) {
		const a = -Math.PI / 2 + Math.PI * i / segs
		points.push([0, hy + wheelRadius * Math.cos(a), wheelRadius + wheelRadius * Math.sin(a)])
	}

	// Top straight: right → left (along -Y at z = 2*wheelRadius)
	for (let i = 0; i < segs; i++) {
		const t = i / segs
		points.push([0, hy - t * groundLength, 2 * wheelRadius])
	}

	// Left semicircle (around center [0, -hy, wheelRadius])
	for (let i = 0; i < segs; i++) {
		const a = Math.PI / 2 + Math.PI * i / segs
		points.push([0, -hy + wheelRadius * Math.cos(a), wheelRadius + wheelRadius * Math.sin(a)])
	}

	return points
}

/**
 * Resample a closed polyline at equal arc-length intervals.
 */
function resamplePath(points, spacing) {
	const n = points.length
	const arcLengths = [0]
	for (let i = 1; i <= n; i++) {
		const a = points[i - 1]
		const b = points[i % n]
		const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
		arcLengths.push(arcLengths[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz))
	}

	const totalLength = arcLengths[n]
	const count = Math.floor(totalLength / spacing)
	const resampled = []
	let segIdx = 0

	for (let ti = 0; ti < count; ti++) {
		const targetDist = ti * totalLength / count
		while (segIdx < n - 1 && arcLengths[segIdx + 1] < targetDist) {
			segIdx++
		}
		const segStart = arcLengths[segIdx]
		const segEnd = arcLengths[segIdx + 1]
		const segLen = segEnd - segStart
		const t = segLen > 0 ? (targetDist - segStart) / segLen : 0
		const a = points[segIdx]
		const b = points[(segIdx + 1) % n]
		resampled.push([
			a[0] + t * (b[0] - a[0]),
			a[1] + t * (b[1] - a[1]),
			a[2] + t * (b[2] - a[2]),
		])
	}

	return resampled
}

function centroid(points) {
	let cx = 0, cy = 0, cz = 0
	for (const p of points) { cx += p[0]; cy += p[1]; cz += p[2] }
	const n = points.length
	return [cx / n, cy / n, cz / n]
}

/**
 * Compute tangent/outward/bitangent frame at path index i.
 */
function frameAt(path, i, center) {
	const n = path.length
	const p = path[i]
	const pNext = path[(i + 1) % n]
	const pPrev = path[(i - 1 + n) % n]

	let tx = pNext[0] - pPrev[0]
	let ty = pNext[1] - pPrev[1]
	let tz = pNext[2] - pPrev[2]
	const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz)
	if (tLen > 1e-9) { tx /= tLen; ty /= tLen; tz /= tLen }

	let ox = p[0] - center[0]
	let oy = p[1] - center[1]
	let oz = p[2] - center[2]
	const dot = ox * tx + oy * ty + oz * tz
	ox -= dot * tx; oy -= dot * ty; oz -= dot * tz
	const oLen = Math.sqrt(ox * ox + oy * oy + oz * oz)
	if (oLen > 1e-9) { ox /= oLen; oy /= oLen; oz /= oLen }

	let bx = ty * oz - tz * oy
	let by = tz * ox - tx * oz
	let bz = tx * oy - ty * ox
	const bLen = Math.sqrt(bx * bx + by * by + bz * bz)
	if (bLen > 1e-9) { bx /= bLen; by /= bLen; bz /= bLen }

	return { tx, ty, tz, ox, oy, oz, bx, by, bz }
}

/**
 * Compute 8 vertices for a track pad box at path index i.
 * Outer face (ground contact) at outward offset, inner face at surface.
 * Returns [[x,y,z], ...] — 8 verts: outer[0-3] then inner[4-7].
 * Each group ordered: (-tangent -bitangent, -t +b, +t +b, +t -b).
 */
function padVertsAt(path, i, padLength, padWidth, padThickness, center) {
	const p = path[i]
	const { tx, ty, tz, ox, oy, oz, bx, by, bz } = frameAt(path, i, center)
	const hl = padLength / 2
	const hw = padWidth / 2

	function pt(tSign, bSign, oOffset) {
		return [
			p[0] + ox * oOffset + tx * tSign * hl + bx * bSign * hw,
			p[1] + oy * oOffset + ty * tSign * hl + by * bSign * hw,
			p[2] + oz * oOffset + tz * tSign * hl + bz * bSign * hw,
		]
	}

	return [
		pt(-1, -1, padThickness), pt(-1, 1, padThickness),
		pt(1, 1, padThickness), pt(1, -1, padThickness),
		pt(-1, -1, 0), pt(-1, 1, 0),
		pt(1, 1, 0), pt(1, -1, 0),
	]
}

/**
 * Compute 8 vertices for a guide tooth at path index i.
 * Base at surface (inner face of pad), tip protruding inward toward center.
 * Returns [[x,y,z], ...] — 8 verts: base[0-3] then tip[4-7].
 */
function guideVertsAt(path, i, guideLength, guideWidth, guideHeight, center) {
	const p = path[i]
	const { tx, ty, tz, ox, oy, oz, bx, by, bz } = frameAt(path, i, center)
	const hl = guideLength / 2
	const hw = guideWidth / 2

	function pt(tSign, bSign, oOffset) {
		return [
			p[0] + ox * oOffset + tx * tSign * hl + bx * bSign * hw,
			p[1] + oy * oOffset + ty * tSign * hl + by * bSign * hw,
			p[2] + oz * oOffset + tz * tSign * hl + bz * bSign * hw,
		]
	}

	return [
		pt(-1, -1, 0), pt(-1, 1, 0),
		pt(1, 1, 0), pt(1, -1, 0),
		pt(-1, -1, -guideHeight), pt(-1, 1, -guideHeight),
		pt(1, 1, -guideHeight), pt(1, -1, -guideHeight),
	]
}

// ── The component ────────────────────────────────────────────────────────────

export default function Track({
	groundLength = 0.5,
	wheelRadius = 0.06,
	padSpacing = 0.04,
	padLength = 0.035,
	padWidth = 0.12,
	padThickness = 0.012,
	guideHeight = 0.02,
	guideWidth = 0.04,
	animationDuration = 0.5,
	material = { color: '#2a2c30', metalness: 0.3, roughness: 0.7 },
}) {
	const points = generateStadium(groundLength, wheelRadius, 40)
	const path = resamplePath(points, padSpacing)
	const center = centroid(path)
	const n = path.length
	const geo = new GeometryBuilder()

	const guideLength = padLength * 0.6

	for (let i = 0; i < n; i++) {
		const pVerts = padVertsAt(path, i, padLength, padWidth, padThickness, center)
		const v = pVerts.map(p => geo.addVertex(p[0], p[1], p[2]))
		geo.addFace([v[0], v[1], v[2], v[3]])
		geo.addFace([v[7], v[6], v[5], v[4]])
		geo.addFace([v[3], v[2], v[6], v[7]])
		geo.addFace([v[1], v[0], v[4], v[5]])
		geo.addFace([v[2], v[1], v[5], v[6]])
		geo.addFace([v[0], v[3], v[7], v[4]])

		const gVerts = guideVertsAt(path, i, guideLength, guideWidth, guideHeight, center)
		const g = gVerts.map(p => geo.addVertex(p[0], p[1], p[2]))
		geo.addFace([g[7], g[6], g[5], g[4]])
		geo.addFace([g[3], g[2], g[6], g[7]])
		geo.addFace([g[1], g[0], g[4], g[5]])
		geo.addFace([g[2], g[1], g[5], g[6]])
		geo.addFace([g[0], g[3], g[7], g[4]])
	}

	const morphPositions = []
	for (let i = 0; i < n; i++) {
		const nextI = (i + 1) % n
		const sPad = padVertsAt(path, nextI, padLength, padWidth, padThickness, center)
		for (const v of sPad) morphPositions.push(v[0], v[1], v[2])
		const sGuide = guideVertsAt(path, nextI, guideLength, guideWidth, guideHeight, center)
		for (const v of sGuide) morphPositions.push(v[0], v[1], v[2])
	}
	geo.addMorphTarget(morphPositions)

	return (
		<Scene name="Track">
			<Mesh
				name="Track"
				geometry={geo}
				material={material}
				uvMode="box"
				animation={new MorphAnimation({ name: 'TrackLoop', duration: animationDuration })}
			/>
		</Scene>
	)
}
