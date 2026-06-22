/**
 * Chain — a closed loop of tetrahedron teeth + flat links along a path, with a
 * MORPH animation that shifts the whole chain by one tooth (a seamless conveyor
 * loop). This is the chainsword/chainsaw chain, as a standalone mesh-x example.
 *
 * Animation: addMorphTarget shifts every tooth+link to the next slot; cycling the
 * morph weight 0→1 makes the chain appear to travel. Because all teeth are
 * identical, weight=1 looks the same as weight=0 → a perfectly seamless loop.
 *
 * Build with: node build.js   (writes 04-chain.glb)
 */
import h from 'mesh-x/h.js'
import { Scene, GeometryBuilder, Mesh, MorphAnimation } from 'mesh-x'

// ── Path math (verbatim from the game's reusable Chain part) ─────────────────

function resamplePath(points, toothSpacing) {
	const n = points.length
	const arcLengths = [0]
	for (let i = 1; i <= n; i++) {
		const a = points[i - 1]
		const b = points[i % n]
		const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
		arcLengths.push(arcLengths[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz))
	}
	const totalLength = arcLengths[n]
	const numTeeth = Math.floor(totalLength / toothSpacing)
	const resampled = []
	let segIdx = 0
	for (let ti = 0; ti < numTeeth; ti++) {
		const targetDist = ti * totalLength / numTeeth
		while (segIdx < n - 1 && arcLengths[segIdx + 1] < targetDist) segIdx++
		const segStart = arcLengths[segIdx]
		const segEnd = arcLengths[segIdx + 1]
		const segLen = segEnd - segStart
		const t = segLen > 0 ? (targetDist - segStart) / segLen : 0
		const a = points[segIdx]
		const b = points[(segIdx + 1) % n]
		resampled.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])])
	}
	return resampled
}

function centroid(points) {
	let cx = 0, cy = 0, cz = 0
	for (const p of points) { cx += p[0]; cy += p[1]; cz += p[2] }
	const n = points.length
	return [cx / n, cy / n, cz / n]
}

function frameAt(path, i, center) {
	const n = path.length
	const p = path[i]
	const pNext = path[(i + 1) % n]
	const pPrev = path[(i - 1 + n) % n]
	let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2]
	const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz)
	if (tLen > 1e-9) { tx /= tLen; ty /= tLen; tz /= tLen }
	let ox = p[0] - center[0], oy = p[1] - center[1], oz = p[2] - center[2]
	const dot = ox * tx + oy * ty + oz * tz
	ox -= dot * tx; oy -= dot * ty; oz -= dot * tz
	const oLen = Math.sqrt(ox * ox + oy * oy + oz * oz)
	if (oLen > 1e-9) { ox /= oLen; oy /= oLen; oz /= oLen }
	let bx = ty * oz - tz * oy, by = tz * ox - tx * oz, bz = tx * oy - ty * ox
	const bLen = Math.sqrt(bx * bx + by * by + bz * bz)
	if (bLen > 1e-9) { bx /= bLen; by /= bLen; bz /= bLen }
	return { tx, ty, tz, ox, oy, oz, bx, by, bz }
}

function toothVertsAt(path, i, toothWidth, toothHeight, toothDepth, center) {
	const p = path[i]
	const { tx, ty, tz, ox, oy, oz, bx, by, bz } = frameAt(path, i, center)
	const hw = toothWidth / 2
	const hd = toothDepth / 2
	return [
		[p[0] - tx * hw - bx * hd, p[1] - ty * hw - by * hd, p[2] - tz * hw - bz * hd],
		[p[0] - tx * hw + bx * hd, p[1] - ty * hw + by * hd, p[2] - tz * hw + bz * hd],
		[p[0] + tx * hw,           p[1] + ty * hw,           p[2] + tz * hw],
		[p[0] + ox * toothHeight,  p[1] + oy * toothHeight,  p[2] + oz * toothHeight],
	]
}

function linkVertsAt(path, i, linkDepth, linkRaise, center) {
	const n = path.length
	const p = path[i]
	const pNext = path[(i + 1) % n]
	const mx = (p[0] + pNext[0]) / 2, my = (p[1] + pNext[1]) / 2, mz = (p[2] + pNext[2]) / 2
	let tx = pNext[0] - p[0], ty = pNext[1] - p[1], tz = pNext[2] - p[2]
	const dist = Math.sqrt(tx * tx + ty * ty + tz * tz)
	if (dist > 1e-9) { tx /= dist; ty /= dist; tz /= dist }
	let ox = mx - center[0], oy = my - center[1], oz = mz - center[2]
	const dot = ox * tx + oy * ty + oz * tz
	ox -= dot * tx; oy -= dot * ty; oz -= dot * tz
	const oLen = Math.sqrt(ox * ox + oy * oy + oz * oz)
	if (oLen > 1e-9) { ox /= oLen; oy /= oLen; oz /= oLen }
	let bx = ty * oz - tz * oy, by = tz * ox - tx * oz, bz = tx * oy - ty * ox
	const bLen = Math.sqrt(bx * bx + by * by + bz * bz)
	if (bLen > 1e-9) { bx /= bLen; by /= bLen; bz /= bLen }
	const hd = linkDepth / 2
	const ht = dist * 0.4
	return [
		[mx - tx * ht - bx * hd + ox * linkRaise, my - ty * ht - by * hd + oy * linkRaise, mz - tz * ht - bz * hd + oz * linkRaise],
		[mx - tx * ht + bx * hd + ox * linkRaise, my - ty * ht + by * hd + oy * linkRaise, mz - tz * ht + bz * hd + oz * linkRaise],
		[mx + tx * ht + bx * hd + ox * linkRaise, my + ty * ht + by * hd + oy * linkRaise, mz + tz * ht + bz * hd + oz * linkRaise],
		[mx + tx * ht - bx * hd + ox * linkRaise, my + ty * ht - by * hd + oy * linkRaise, mz + tz * ht - bz * hd + oz * linkRaise],
	]
}

// An oval loop in the XY plane (a simple self-contained path for the demo).
function ovalPath(radiusX, radiusY, segments) {
	const pts = []
	for (let i = 0; i < segments; i++) {
		const a = (i / segments) * Math.PI * 2
		pts.push([Math.cos(a) * radiusX, Math.sin(a) * radiusY, 0])
	}
	return pts
}

// ── The component ────────────────────────────────────────────────────────────

export default function Chain({
	radiusX = 1.2,
	radiusY = 0.45,
	toothSpacing = 0.16,
	animationDuration = 0.3,
	material = '#3a3a40',
}) {
	const points = ovalPath(radiusX, radiusY, 64)
	const toothWidth = toothSpacing * 0.7
	const toothHeight = toothSpacing * 0.9
	const toothDepth = toothSpacing * 0.8

	const path = resamplePath(points, toothSpacing)
	const center = centroid(path)
	const n = path.length
	const geo = new GeometryBuilder()

	const linkRaise = toothHeight * 0.15
	const linkDepth = toothDepth * 0.8

	for (let i = 0; i < n; i++) {
		const tVerts = toothVertsAt(path, i, toothWidth, toothHeight, toothDepth, center)
		const tv = tVerts.map(v => geo.addVertex(v[0], v[1], v[2]))
		geo.addFace([tv[2], tv[1], tv[0]])
		geo.addFace([tv[0], tv[1], tv[3]])
		geo.addFace([tv[1], tv[2], tv[3]])
		geo.addFace([tv[2], tv[0], tv[3]])

		const lVerts = linkVertsAt(path, i, linkDepth, linkRaise, center)
		const lv = lVerts.map(v => geo.addVertex(v[0], v[1], v[2]))
		geo.addFace([lv[0], lv[1], lv[2], lv[3]])
		geo.addFace([lv[3], lv[2], lv[1], lv[0]])
	}

	// Morph target: shift every tooth + link by one slot → seamless travel loop.
	const morphPositions = []
	for (let i = 0; i < n; i++) {
		const nextI = (i + 1) % n
		const sTooth = toothVertsAt(path, nextI, toothWidth, toothHeight, toothDepth, center)
		for (const v of sTooth) morphPositions.push(v[0], v[1], v[2])
		const sLink = linkVertsAt(path, nextI, linkDepth, linkRaise, center)
		for (const v of sLink) morphPositions.push(v[0], v[1], v[2])
	}
	geo.addMorphTarget(morphPositions)

	return (
		<Scene name="Chain">
			<Mesh
				name="Chain"
				geometry={geo}
				material={material}
				uvMode="box"
				animation={new MorphAnimation({ name: 'ChainLoop', duration: animationDuration })}
			/>
		</Scene>
	)
}
