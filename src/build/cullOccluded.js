import { worldFacesOf, faceNormal } from './cullCoincident.js'

// ── Raycast occlusion cull ───────────────────────────────────────────────────
//
// A static face is "buried" when no ray fired out of its front hemisphere from
// any sample point on it escapes the model — i.e. it is fully enclosed by other
// static geometry and can't be seen from any exterior camera. Buried faces are
// dropped.
//
// Conservative by construction: a face is KEPT the moment ANY single ray
// escapes, so a face visible through even a narrow gap survives. It can only
// delete faces that are blocked in every sampled direction.
//
// Static-only — the caller passes static entries, and animated/skinned/separate
// parts (anything that can move to reveal geometry) are excluded both as
// candidates and as occluders. Determinism: a fixed Fibonacci ray fan, no RNG.

// Deterministic directions over the +Z hemisphere. The first is straight out
// (+Z) so an exposed face escapes on its very first ray (cheap early-out).
function hemisphereDirs(count) {
	const dirs = [[0, 0, 1]]
	const ga = Math.PI * (3 - Math.sqrt(5)) // golden angle
	for (let i = 0; i < count; i++) {
		const z = (i + 0.5) / count // (0, 1] → strictly upper hemisphere
		const r = Math.sqrt(1 - z * z)
		const phi = i * ga
		dirs.push([Math.cos(phi) * r, Math.sin(phi) * r, z])
	}
	return dirs
}

function normalize(v) {
	const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
	return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0]
}

// Orthonormal tangent basis (t1, t2) for a unit normal n.
function tangentBasis(n) {
	const ax = Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]
	const t1 = normalize([
		ax[1] * n[2] - ax[2] * n[1],
		ax[2] * n[0] - ax[0] * n[2],
		ax[0] * n[1] - ax[1] * n[0],
	])
	const t2 = [
		n[1] * t1[2] - n[2] * t1[1],
		n[2] * t1[0] - n[0] * t1[2],
		n[0] * t1[1] - n[1] * t1[0],
	]
	return [t1, t2]
}

// Sample points on a face: centroid + each vertex + each edge midpoint, pulled
// slightly toward the centroid so a corner that barely peeks out is still tested.
function faceSamples(verts, c, inset) {
	const s = [c]
	for (const v of verts) {
		s.push([v[0] + (c[0] - v[0]) * inset, v[1] + (c[1] - v[1]) * inset, v[2] + (c[2] - v[2]) * inset])
	}
	for (let i = 0; i < verts.length; i++) {
		const a = verts[i], b = verts[(i + 1) % verts.length]
		const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2
		s.push([mx + (c[0] - mx) * inset, my + (c[1] - my) * inset, mz + (c[2] - mz) * inset])
	}
	return s
}

// Möller–Trumbore, double-sided (occluders block from either side). Returns the
// ray parameter t of the hit, or -1.
function rayTri(ox, oy, oz, dx, dy, dz, ax, ay, az, bx, by, bz, cx, cy, cz) {
	const e1x = bx - ax, e1y = by - ay, e1z = bz - az
	const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
	const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x
	const det = e1x * px + e1y * py + e1z * pz
	if (det > -1e-12 && det < 1e-12) return -1
	const inv = 1 / det
	const tx = ox - ax, ty = oy - ay, tz = oz - az
	const u = (tx * px + ty * py + tz * pz) * inv
	if (u < 0 || u > 1) return -1
	const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x
	const v = (dx * qx + dy * qy + dz * qz) * inv
	if (v < 0 || u + v > 1) return -1
	return (e2x * qx + e2y * qy + e2z * qz) * inv
}

// Ray vs node AABB slab test, restricted to [tMin, tMax].
function slabHit(ox, oy, oz, idx, idy, idz, mn, mx, tMin, tMax) {
	let t0 = tMin, t1 = tMax
	let n = (mn[0] - ox) * idx, f = (mx[0] - ox) * idx
	if (n > f) { const tmp = n; n = f; f = tmp }
	if (n > t0) t0 = n; if (f < t1) t1 = f; if (t0 > t1) return false
	n = (mn[1] - oy) * idy; f = (mx[1] - oy) * idy
	if (n > f) { const tmp = n; n = f; f = tmp }
	if (n > t0) t0 = n; if (f < t1) t1 = f; if (t0 > t1) return false
	n = (mn[2] - oz) * idz; f = (mx[2] - oz) * idz
	if (n > f) { const tmp = n; n = f; f = tmp }
	if (n > t0) t0 = n; if (f < t1) t1 = f
	return t0 <= t1
}

// Median-split AABB BVH over the occluder triangles (flat 9-floats-per-tri).
function buildBVH(triPos, triFace) {
	const triCount = triFace.length
	const cent = new Float32Array(triCount * 3)
	const tmin = new Float32Array(triCount * 3)
	const tmax = new Float32Array(triCount * 3)
	for (let i = 0; i < triCount; i++) {
		const o = i * 9
		let xmin = Infinity, ymin = Infinity, zmin = Infinity, xmax = -Infinity, ymax = -Infinity, zmax = -Infinity
		for (let k = 0; k < 3; k++) {
			const x = triPos[o + k * 3], y = triPos[o + k * 3 + 1], z = triPos[o + k * 3 + 2]
			if (x < xmin) xmin = x; if (y < ymin) ymin = y; if (z < zmin) zmin = z
			if (x > xmax) xmax = x; if (y > ymax) ymax = y; if (z > zmax) zmax = z
		}
		tmin[i * 3] = xmin; tmin[i * 3 + 1] = ymin; tmin[i * 3 + 2] = zmin
		tmax[i * 3] = xmax; tmax[i * 3 + 1] = ymax; tmax[i * 3 + 2] = zmax
		cent[i * 3] = (xmin + xmax) / 2; cent[i * 3 + 1] = (ymin + ymax) / 2; cent[i * 3 + 2] = (zmin + zmax) / 2
	}

	const order = new Int32Array(triCount)
	for (let i = 0; i < triCount; i++) order[i] = i
	const nodes = []
	const LEAF = 8

	function build(lo, hi) {
		const idx = nodes.length
		nodes.push(null)
		const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
		for (let i = lo; i < hi; i++) {
			const t = order[i]
			for (let k = 0; k < 3; k++) {
				if (tmin[t * 3 + k] < mn[k]) mn[k] = tmin[t * 3 + k]
				if (tmax[t * 3 + k] > mx[k]) mx[k] = tmax[t * 3 + k]
			}
		}
		const count = hi - lo
		if (count <= LEAF) { nodes[idx] = { min: mn, max: mx, left: -1, right: -1, start: lo, count }; return idx }

		const cmn = [Infinity, Infinity, Infinity], cmx = [-Infinity, -Infinity, -Infinity]
		for (let i = lo; i < hi; i++) {
			const t = order[i]
			for (let k = 0; k < 3; k++) { const c = cent[t * 3 + k]; if (c < cmn[k]) cmn[k] = c; if (c > cmx[k]) cmx[k] = c }
		}
		let axis = 0, ext = cmx[0] - cmn[0]
		if (cmx[1] - cmn[1] > ext) { axis = 1; ext = cmx[1] - cmn[1] }
		if (cmx[2] - cmn[2] > ext) { axis = 2 }

		const sub = Array.prototype.slice.call(order.subarray(lo, hi))
		sub.sort((a, b) => cent[a * 3 + axis] - cent[b * 3 + axis])
		for (let i = 0; i < sub.length; i++) order[lo + i] = sub[i]

		const mid = (lo + hi) >> 1
		const left = build(lo, mid), right = build(mid, hi)
		nodes[idx] = { min: mn, max: mx, left, right, start: lo, count }
		return idx
	}
	if (triCount > 0) build(0, triCount)
	return { nodes, order }
}

// True when the ray clears all occluders (no hit in (tMin, maxDist)), skipping
// the candidate face's own triangles.
function rayEscapes(ox, oy, oz, dx, dy, dz, tMin, maxDist, excludeFace, bvh, triPos, triFace, stack) {
	const nodes = bvh.nodes, order = bvh.order
	if (nodes.length === 0) return true
	const idx = 1 / dx, idy = 1 / dy, idz = 1 / dz
	let sp = 0
	stack[sp++] = 0
	while (sp > 0) {
		const node = nodes[stack[--sp]]
		if (!slabHit(ox, oy, oz, idx, idy, idz, node.min, node.max, tMin, maxDist)) continue
		if (node.left === -1) {
			const end = node.start + node.count
			for (let i = node.start; i < end; i++) {
				const tri = order[i]
				if (triFace[tri] === excludeFace) continue
				const o = tri * 9
				const t = rayTri(
					ox, oy, oz, dx, dy, dz,
					triPos[o], triPos[o + 1], triPos[o + 2],
					triPos[o + 3], triPos[o + 4], triPos[o + 5],
					triPos[o + 6], triPos[o + 7], triPos[o + 8],
				)
				if (t > tMin && t < maxDist) return false // blocked
			}
		} else {
			stack[sp++] = node.left
			stack[sp++] = node.right
		}
	}
	return true
}

/**
 * Decide which static faces are fully buried (occluded from every direction).
 *
 * @param {Array} entries static mesh entries
 * @param {object} [opts]
 * @param {Map<number, Set<number>>} [opts.skip] faces already removed (skip testing; they still occlude)
 * @param {(entry)=>boolean} [opts.isCullable] excludes a mesh as candidate AND occluder
 * @param {number} [opts.rays=32] hemisphere ray fan size (+1 straight-out)
 * @param {number} [opts.sampleInset=0.1] pull of vertex/edge samples toward centroid
 * @returns {{ deadByEntry: Map<number, Set<number>>, occludedFaces: number }}
 */
export function occludedDead(entries, opts = {}) {
	const rays = opts.rays != null ? opts.rays : 32
	const inset = opts.sampleInset != null ? opts.sampleInset : 0.1
	const skip = opts.skip || null
	const isCullable = opts.isCullable || (() => true)

	// Gather cullable static faces → candidates, and triangulate ALL of them into
	// the occluder set (even already-skipped faces: they're still solid surface).
	const candidates = [] // { ei, fi, faceId, verts, normal, centroid }
	const triA = []       // flat occluder verts, 9 per triangle
	const triFaceList = []
	const bmin = [Infinity, Infinity, Infinity]
	const bmax = [-Infinity, -Infinity, -Infinity]
	let faceId = 0

	for (let ei = 0; ei < entries.length; ei++) {
		if (!isCullable(entries[ei])) continue
		for (const { fi, verts } of worldFacesOf(entries[ei])) {
			const id = faceId++
			for (let t = 1; t < verts.length - 1; t++) {
				const a = verts[0], b = verts[t], c = verts[t + 1]
				triA.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
				triFaceList.push(id)
			}
			for (const v of verts) {
				for (let k = 0; k < 3; k++) { if (v[k] < bmin[k]) bmin[k] = v[k]; if (v[k] > bmax[k]) bmax[k] = v[k] }
			}
			const normal = faceNormal(verts)
			if (!normal) continue // degenerate: occludes, never a candidate
			if (skip) { const s = skip.get(ei); if (s && s.has(fi)) continue }
			let cx = 0, cy = 0, cz = 0
			for (const v of verts) { cx += v[0]; cy += v[1]; cz += v[2] }
			const inv = 1 / verts.length
			candidates.push({ ei, fi, faceId: id, verts, normal, centroid: [cx * inv, cy * inv, cz * inv] })
		}
	}

	if (candidates.length === 0 || triFaceList.length === 0) {
		return { deadByEntry: new Map(), occludedFaces: 0 }
	}

	const diag = Math.sqrt(
		(bmax[0] - bmin[0]) ** 2 + (bmax[1] - bmin[1]) ** 2 + (bmax[2] - bmin[2]) ** 2,
	) || 1
	const eps = diag * 1e-4   // push the ray origin off the surface along n
	const tMin = diag * 1e-5  // ignore numerically-zero self/coplanar hits
	const maxDist = diag * 4  // far enough to clear the model

	const triPos = new Float32Array(triA)
	const triFace = new Int32Array(triFaceList)
	const bvh = buildBVH(triPos, triFace)
	const dirs = hemisphereDirs(rays)
	const stack = new Int32Array(64) // BVH depth ≪ 64

	const deadByEntry = new Map()
	let occludedFaces = 0

	for (const cand of candidates) {
		const n = cand.normal
		const [t1, t2] = tangentBasis(n)
		const samples = faceSamples(cand.verts, cand.centroid, inset)
		let visible = false
		for (let si = 0; si < samples.length && !visible; si++) {
			const p = samples[si]
			const ox = p[0] + n[0] * eps, oy = p[1] + n[1] * eps, oz = p[2] + n[2] * eps
			for (let di = 0; di < dirs.length; di++) {
				const d = dirs[di]
				const dx = d[0] * t1[0] + d[1] * t2[0] + d[2] * n[0]
				const dy = d[0] * t1[1] + d[1] * t2[1] + d[2] * n[1]
				const dz = d[0] * t1[2] + d[1] * t2[2] + d[2] * n[2]
				if (rayEscapes(ox, oy, oz, dx, dy, dz, tMin, maxDist, cand.faceId, bvh, triPos, triFace, stack)) {
					visible = true
					break
				}
			}
		}
		if (!visible) {
			let s = deadByEntry.get(cand.ei)
			if (!s) { s = new Set(); deadByEntry.set(cand.ei, s) }
			s.add(cand.fi)
			occludedFaces++
		}
	}
	return { deadByEntry, occludedFaces }
}
