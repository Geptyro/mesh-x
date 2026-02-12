/**
 * Accumulates vertices and faces for mesh construction.
 * Equivalent to bmesh in Blender — primitives mutate a builder,
 * then the GLB writer triangulates and computes normals/UVs at export.
 */
export default class GeometryBuilder {
	constructor() {
		this._positions = [] // flat [x, y, z, x, y, z, ...]
		this._faces = []     // arrays of vertex indices [[0,1,2], [0,1,2,3], ...]
		this._faceSwatch = [] // per-face swatch name (null = use mesh default)
		this._currentSwatch = null // state: swatch applied to new faces
		this._morphTargets = [] // array of flat position arrays, same layout as _positions
		this._morphTargetNames = [] // optional name per morph target (for extras.targetNames)
		this._joints = null  // flat [j0,j1,j2,j3, ...] per vertex (4 indices), lazy-init
		this._weights = null // flat [w0,w1,w2,w3, ...] per vertex (4 weights), lazy-init
	}

	/**
	 * Add a vertex. Returns its index.
	 */
	addVertex(x, y, z) {
		const index = this._positions.length / 3
		this._positions.push(x, y, z)
		return index
	}

	/**
	 * Set the swatch for subsequently added faces. Pass null to revert to mesh default.
	 */
	setFaceSwatch(name) {
		this._currentSwatch = name
	}

	/**
	 * Add a face (triangle or quad). Indices reference addVertex return values.
	 */
	addFace(indices) {
		this._faces.push(indices)
		this._faceSwatch.push(this._currentSwatch)
	}

	/**
	 * Translate all vertices by (dx, dy, dz).
	 */
	translate(dx, dy, dz) {
		for (let i = 0; i < this._positions.length; i += 3) {
			this._positions[i] += dx
			this._positions[i + 1] += dy
			this._positions[i + 2] += dz
		}
	}

	get vertexCount() {
		return this._positions.length / 3
	}

	get faceCount() {
		return this._faces.length
	}

	/**
	 * Get vertex position by index as [x, y, z].
	 */
	getVertex(index) {
		const i = index * 3
		return [this._positions[i], this._positions[i + 1], this._positions[i + 2]]
	}

	/**
	 * Triangulate all faces. Returns flat array of triangle vertex indices.
	 */
	triangulate() {
		const triangles = []
		for (const face of this._faces) {
			for (let i = 1; i < face.length - 1; i++) {
				triangles.push(face[0], face[i], face[i + 1])
			}
		}
		return triangles
	}

	/**
	 * Whether any face has a per-face swatch override.
	 */
	get hasPerFaceSwatch() {
		return this._faceSwatch.some(s => s !== null)
	}

	/**
	 * Map each triangulated triangle back to its original face index.
	 * Returns array of length (triCount) where each entry is the face index.
	 */
	triangleFaceMap() {
		const map = []
		for (let f = 0; f < this._faces.length; f++) {
			const n = this._faces[f].length - 2 // number of triangles from this face
			for (let i = 0; i < n; i++) map.push(f)
		}
		return map
	}

	/**
	 * Compute flat (face) normals. Returns per-triangle-vertex normals
	 * as a flat Float32Array [nx, ny, nz, ...] matching triangulated indices.
	 */
	computeFlatNormals() {
		const triangles = this.triangulate()
		const normals = new Float32Array(triangles.length * 3)

		for (let t = 0; t < triangles.length; t += 3) {
			const ai = triangles[t] * 3
			const bi = triangles[t + 1] * 3
			const ci = triangles[t + 2] * 3

			const ax = this._positions[bi] - this._positions[ai]
			const ay = this._positions[bi + 1] - this._positions[ai + 1]
			const az = this._positions[bi + 2] - this._positions[ai + 2]
			const bx = this._positions[ci] - this._positions[ai]
			const by = this._positions[ci + 1] - this._positions[ai + 1]
			const bz = this._positions[ci + 2] - this._positions[ai + 2]

			let nx = ay * bz - az * by
			let ny = az * bx - ax * bz
			let nz = ax * by - ay * bx
			const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
			if (len > 1e-9) {
				nx /= len
				ny /= len
				nz /= len
			}

			// Same normal for all 3 vertices of this triangle
			for (let v = 0; v < 3; v++) {
				const ni = (t + v) * 3
				normals[ni] = nx
				normals[ni + 1] = ny
				normals[ni + 2] = nz
			}
		}

		return normals
	}

	/**
	 * Compute auto-smooth normals by angle threshold (like Blender).
	 * Averages face normals at each vertex, but only across faces whose
	 * normals form an angle <= angleThreshold. Sharp edges (angle > threshold)
	 * keep separate normals.
	 *
	 * @param {number} angleThreshold - max angle in radians to smooth across
	 * @returns {Float32Array} per-triangle-vertex normals [nx,ny,nz,...]
	 */
	computeAutoSmoothNormals(angleThreshold) {
		const triangles = this.triangulate()
		const triCount = triangles.length / 3
		const cosThreshold = Math.cos(angleThreshold)

		// 1. Compute per-face normals
		const faceNormals = new Float32Array(triCount * 3)
		for (let f = 0; f < triCount; f++) {
			const ti = f * 3
			const ai = triangles[ti] * 3
			const bi = triangles[ti + 1] * 3
			const ci = triangles[ti + 2] * 3

			const ax = this._positions[bi] - this._positions[ai]
			const ay = this._positions[bi + 1] - this._positions[ai + 1]
			const az = this._positions[bi + 2] - this._positions[ai + 2]
			const bx = this._positions[ci] - this._positions[ai]
			const by = this._positions[ci + 1] - this._positions[ai + 1]
			const bz = this._positions[ci + 2] - this._positions[ai + 2]

			let nx = ay * bz - az * by
			let ny = az * bx - ax * bz
			let nz = ax * by - ay * bx
			const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
			if (len > 1e-9) { nx /= len; ny /= len; nz /= len }

			const fi = f * 3
			faceNormals[fi] = nx
			faceNormals[fi + 1] = ny
			faceNormals[fi + 2] = nz
		}

		// 2. Build vertex → face adjacency (by original vertex index)
		const vCount = this._positions.length / 3
		const vertFaces = new Array(vCount) // vertFaces[v] = [faceIdx, ...]
		for (let i = 0; i < vCount; i++) vertFaces[i] = []
		for (let f = 0; f < triCount; f++) {
			const ti = f * 3
			vertFaces[triangles[ti]].push(f)
			vertFaces[triangles[ti + 1]].push(f)
			vertFaces[triangles[ti + 2]].push(f)
		}

		// 3. For each triangle-vertex, average normals from adjacent faces
		//    that share the same original vertex AND whose face normal
		//    is within the angle threshold of this face's normal.
		const normals = new Float32Array(triangles.length * 3)
		for (let f = 0; f < triCount; f++) {
			const fi = f * 3
			const fnx = faceNormals[fi]
			const fny = faceNormals[fi + 1]
			const fnz = faceNormals[fi + 2]

			for (let v = 0; v < 3; v++) {
				const vertIdx = triangles[fi + v]
				const adjFaces = vertFaces[vertIdx]

				let sx = 0, sy = 0, sz = 0
				for (let a = 0; a < adjFaces.length; a++) {
					const af = adjFaces[a]
					const afi = af * 3
					const anx = faceNormals[afi]
					const any = faceNormals[afi + 1]
					const anz = faceNormals[afi + 2]

					const dot = fnx * anx + fny * any + fnz * anz
					if (dot >= cosThreshold) {
						sx += anx; sy += any; sz += anz
					}
				}

				const len = Math.sqrt(sx * sx + sy * sy + sz * sz)
				const ni = (fi + v) * 3
				if (len > 1e-9) {
					normals[ni] = sx / len
					normals[ni + 1] = sy / len
					normals[ni + 2] = sz / len
				} else {
					normals[ni] = fnx
					normals[ni + 1] = fny
					normals[ni + 2] = fnz
				}
			}
		}

		return normals
	}

	/**
	 * Verify winding correctness:
	 * 1. Edge consistency — for each shared edge, adjacent faces must traverse
	 *    it in opposite directions.
	 * 2. Outward normals — for closed meshes (no boundary edges), the signed
	 *    volume must be positive (normals point outward).
	 * Throws if any check fails.
	 */
	verifyWinding() {
		const triangles = this.triangulate()
		const edges = new Map() // "lo,hi" → [ascending, descending]

		for (let t = 0; t < triangles.length; t += 3) {
			for (let e = 0; e < 3; e++) {
				const a = triangles[t + e]
				const b = triangles[t + (e + 1) % 3]
				const lo = Math.min(a, b)
				const hi = Math.max(a, b)
				const key = lo + ',' + hi

				let entry = edges.get(key)
				if (!entry) {
					entry = [0, 0]
					edges.set(key, entry)
				}
				if (a < b) entry[0]++
				else entry[1]++
			}
		}

		const errors = []
		let isClosed = true
		for (const [key, [asc, desc]] of edges) {
			const total = asc + desc
			if (total >= 2 && (asc === 0 || desc === 0)) {
				const [a, b] = key.split(',').map(Number)
				const pa = this.getVertex(a)
				const pb = this.getVertex(b)
				errors.push(
					`edge ${a}→${b} (${pa.map(v => v.toFixed(3))} → ${pb.map(v => v.toFixed(3))}): ` +
					`traversed ${total}× in same direction`
				)
			}
			if (total === 1) isClosed = false
		}

		if (errors.length > 0) {
			throw new Error('Inconsistent winding:\n  ' + errors.join('\n  '))
		}

		// For closed meshes, verify normals point outward via signed volume
		if (isClosed) {
			let signedVolume = 0
			for (let t = 0; t < triangles.length; t += 3) {
				const ai = triangles[t] * 3
				const bi = triangles[t + 1] * 3
				const ci = triangles[t + 2] * 3
				const ax = this._positions[ai], ay = this._positions[ai + 1], az = this._positions[ai + 2]
				const bx = this._positions[bi], by = this._positions[bi + 1], bz = this._positions[bi + 2]
				const cx = this._positions[ci], cy = this._positions[ci + 1], cz = this._positions[ci + 2]
				// Signed volume contribution: (1/6) * a · (b × c)
				signedVolume += ax * (by * cz - bz * cy)
					+ ay * (bz * cx - bx * cz)
					+ az * (bx * cy - by * cx)
			}
			if (signedVolume < 0) {
				throw new Error('Normals point inward (signed volume < 0): mesh is inside-out')
			}
		}
	}

	/**
	 * Whether this geometry has skinning data (joints + weights).
	 */
	get hasSkinning() {
		return this._joints !== null
	}

	/**
	 * Set joint indices and weights for a vertex.
	 * @param {number} vertexIndex
	 * @param {number[]} joints - 4 joint indices [j0, j1, j2, j3]
	 * @param {number[]} weights - 4 weights [w0, w1, w2, w3]
	 */
	setJoints(vertexIndex, joints, weights) {
		if (!this._joints) {
			const count = this.vertexCount
			this._joints = new Array(count * 4).fill(0)
			this._weights = new Array(count * 4).fill(0)
		}
		const i = vertexIndex * 4
		this._joints[i] = joints[0]
		this._joints[i + 1] = joints[1]
		this._joints[i + 2] = joints[2]
		this._joints[i + 3] = joints[3]
		this._weights[i] = weights[0]
		this._weights[i + 1] = weights[1]
		this._weights[i + 2] = weights[2]
		this._weights[i + 3] = weights[3]
	}

	/**
	 * Assign a range of vertices to a single bone (rigid skinning).
	 * Sets joints=[boneIndex,0,0,0], weights=[1,0,0,0] for vertices [startVertex, endVertex).
	 * @param {number} startVertex - first vertex index (inclusive)
	 * @param {number} endVertex - last vertex index (exclusive)
	 * @param {number} boneIndex - bone/joint index in the skeleton
	 */
	assignBone(startVertex, endVertex, boneIndex) {
		for (let v = startVertex; v < endVertex; v++) {
			this.setJoints(v, [boneIndex, 0, 0, 0], [1, 0, 0, 0])
		}
	}

	/**
	 * Add a morph target. `positions` is a flat [x, y, z, ...] array
	 * with the same length as _positions (absolute positions, not deltas).
	 */
	addMorphTarget(positions, name) {
		this._morphTargets.push(positions)
		this._morphTargetNames.push(name || null)
	}

	/**
	 * Compute bounding box. Returns { min: [x,y,z], max: [x,y,z], size: [x,y,z] }.
	 */
	computeBBox() {
		const min = [Infinity, Infinity, Infinity]
		const max = [-Infinity, -Infinity, -Infinity]
		for (let i = 0; i < this._positions.length; i += 3) {
			for (let a = 0; a < 3; a++) {
				const v = this._positions[i + a]
				if (v < min[a]) min[a] = v
				if (v > max[a]) max[a] = v
			}
		}
		return {
			min,
			max,
			size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
		}
	}
}
