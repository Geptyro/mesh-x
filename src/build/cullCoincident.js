import GeometryBuilder from '../GeometryBuilder.js'
import { quantize } from './optimize.js'

// Tiny Z-up transform helpers, duplicated here so the cull modules are
// self-contained and unit-testable without importing writeGlb (3 lines each).
export function rotateVec(m, x, y, z) {
	return [
		m[0] * x + m[1] * y + m[2] * z,
		m[3] * x + m[4] * y + m[5] * z,
		m[6] * x + m[7] * y + m[8] * z,
	]
}
export function isIdentity(m) {
	return m[0] === 1 && m[1] === 0 && m[2] === 0
		&& m[3] === 0 && m[4] === 1 && m[5] === 0
		&& m[6] === 0 && m[7] === 0 && m[8] === 1
}

// Newell's method — robust polygon normal (works for quads / n-gons, planar or
// not). Returns a unit vector, or null for a degenerate (zero-area) face.
export function faceNormal(verts) {
	let nx = 0, ny = 0, nz = 0
	for (let i = 0; i < verts.length; i++) {
		const a = verts[i], b = verts[(i + 1) % verts.length]
		nx += (a[1] - b[1]) * (a[2] + b[2])
		ny += (a[2] - b[2]) * (a[0] + b[0])
		nz += (a[0] - b[0]) * (a[1] + b[1])
	}
	const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
	if (len < 1e-12) return null
	return [nx / len, ny / len, nz / len]
}

/**
 * Resolve a static entry's faces to world space (the same Y-up frame writeGlb
 * bakes positions into: translate in Z-up, then (x, y, z) → (x, z, -y)). Faces
 * with any non-finite vertex are skipped. Returns [{ fi, verts: [[x,y,z], ...] }].
 */
export function worldFacesOf(entry) {
	const geo = entry.node.geometry
	const rm = entry.resolvedMatrix
	const rp = entry.resolvedPosition
	const hasMat = rm && !isIdentity(rm)
	const px = rp ? rp[0] : 0, py = rp ? rp[1] : 0, pz = rp ? rp[2] : 0

	const out = []
	for (let fi = 0; fi < geo._faces.length; fi++) {
		const idxs = geo._faces[fi]
		const verts = new Array(idxs.length)
		let finite = true
		for (let k = 0; k < idxs.length; k++) {
			const vi = idxs[k] * 3
			let vx = geo._positions[vi], vy = geo._positions[vi + 1], vz = geo._positions[vi + 2]
			if (hasMat) { const r = rotateVec(rm, vx, vy, vz); vx = r[0]; vy = r[1]; vz = r[2] }
			const X = vx + px
			const Y = vz + pz
			const Z = -(vy + py)
			if (!Number.isFinite(X) || !Number.isFinite(Y) || !Number.isFinite(Z)) { finite = false; break }
			verts[k] = [X, Y, Z]
		}
		if (finite) out.push({ fi, verts })
	}
	return out
}

// Orientation-independent key for a face's corner SET (sorted quantized verts).
// Two faces sharing the exact same corners get the same key regardless of which
// corner each lists first or which winding direction — so flush quads that
// triangulate on opposite diagonals still match.
function vertexSetKey(verts) {
	const parts = new Array(verts.length)
	for (let i = 0; i < verts.length; i++) {
		parts[i] = quantize(verts[i][0]) + ',' + quantize(verts[i][1]) + ',' + quantize(verts[i][2])
	}
	parts.sort()
	return parts.join('|')
}

function addDead(deadByEntry, ei, fi) {
	let s = deadByEntry.get(ei)
	if (!s) { s = new Set(); deadByEntry.set(ei, s) }
	s.add(fi)
}

/**
 * Decide which faces are exact-coincident internal seams.
 *
 * "Coincident internal" = two faces occupying the EXACT same corners in world
 * space. An opposite-wound pair is the seam where two abutting solids meet —
 * invisible from any angle — so BOTH are dropped. Same-wound duplicates
 * (z-fighting copies) keep one and drop the rest.
 *
 * Only exact corner-set matches are removed, so a face that is partially exposed
 * (different corners) is never touched. Cannot delete anything visible.
 *
 * @param {Array<{node:{geometry}, resolvedPosition:number[], resolvedMatrix:number[]|null}>} entries
 * @returns {{ deadByEntry: Map<number, Set<number>>, culledFaces: number }}
 */
export function coincidentDead(entries, isCullable) {
	const cullable = isCullable || (() => true)
	const byKey = new Map() // key → [{ ei, fi, normal }]
	for (let ei = 0; ei < entries.length; ei++) {
		// A mesh opted out of culling is neither a candidate nor a partner — so it
		// can't be dropped and can't cause a flush partner to be dropped either.
		if (!cullable(entries[ei])) continue
		for (const { fi, verts } of worldFacesOf(entries[ei])) {
			const normal = faceNormal(verts)
			if (!normal) continue
			const key = vertexSetKey(verts)
			let bucket = byKey.get(key)
			if (!bucket) { bucket = []; byKey.set(key, bucket) }
			bucket.push({ ei, fi, normal })
		}
	}

	const deadByEntry = new Map()
	let culledFaces = 0
	for (const bucket of byKey.values()) {
		if (bucket.length < 2) continue
		const used = new Array(bucket.length).fill(false)

		// 1. Antiparallel pairs (same corners, opposite winding) → internal seam → drop both.
		for (let i = 0; i < bucket.length; i++) {
			if (used[i]) continue
			for (let j = i + 1; j < bucket.length; j++) {
				if (used[j]) continue
				const a = bucket[i].normal, b = bucket[j].normal
				const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
				if (dot < -0.99) {
					used[i] = used[j] = true
					addDead(deadByEntry, bucket[i].ei, bucket[i].fi)
					addDead(deadByEntry, bucket[j].ei, bucket[j].fi)
					culledFaces += 2
					break
				}
			}
		}

		// 2. Remaining same-winding duplicates → keep one, drop the rest. Only drop a
		// leftover when it's genuinely parallel to the keeper.
		let keeper = -1
		for (let i = 0; i < bucket.length; i++) {
			if (used[i]) continue
			if (keeper === -1) { keeper = i; continue }
			const a = bucket[keeper].normal, b = bucket[i].normal
			const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
			if (dot > 0.99) {
				used[i] = true
				addDead(deadByEntry, bucket[i].ei, bucket[i].fi)
				culledFaces++
			}
		}
	}
	return { deadByEntry, culledFaces }
}

/**
 * Build face-filtered geometry clones for every entry that has dead faces.
 * Vertex positions are shared (read-only downstream); orphaned vertices are
 * dropped later by deduplicateVertices. Static geometry carries no morph/skin.
 *
 * @param {Array} entries
 * @param {Map<number, Set<number>>} deadByEntry
 * @returns {Map} entry → filtered GeometryBuilder (only for affected entries)
 */
export function filterGeometries(entries, deadByEntry) {
	const geoByEntry = new Map()
	for (const [ei, dead] of deadByEntry) {
		if (dead.size === 0) continue
		geoByEntry.set(entries[ei], filterGeometry(entries[ei].node.geometry, dead))
	}
	return geoByEntry
}

function filterGeometry(geo, dead) {
	const clone = new GeometryBuilder()
	clone._positions = geo._positions
	clone._faces = []
	clone._faceSwatch = []
	for (let fi = 0; fi < geo._faces.length; fi++) {
		if (dead.has(fi)) continue
		clone._faces.push(geo._faces[fi])
		clone._faceSwatch.push(geo._faceSwatch[fi])
	}
	clone._currentSwatch = geo._currentSwatch
	clone._morphTargets = []
	clone._morphTargetNames = []
	clone._joints = null
	clone._weights = null
	return clone
}

/**
 * Convenience wrapper: exact-coincident cull → face-filtered geometry clones.
 * @returns {{ geoByEntry: Map, culledFaces: number }}
 */
export function cullStaticCoincident(entries) {
	const { deadByEntry, culledFaces } = coincidentDead(entries)
	return { geoByEntry: filterGeometries(entries, deadByEntry), culledFaces }
}
