import { writeFileSync } from 'fs'
import Atlas from './atlas.js'
import Group from './Group.js'
import Bone from './Bone.js'
import Skin from './Skin.js'
import { TranslationAnimation, MorphAnimation, RotationAnimation } from './animations.js'
import { projectPoint, projectBox, projectCylinder, projectSphere } from './uv.js'
import { deduplicateVertices, hashGeometry } from './build/optimize.js'
import { cullStaticHidden } from './build/cullHidden.js'
import { normalizeMaterial, materialKey, toGltfMaterial } from './material.js'

const UV_PROJECTORS = {
	point: projectPoint,
	box: projectBox,
	cylinder: projectCylinder,
	sphere: projectSphere,
}

/**
 * Convert a Z-up coordinate (Blender) to Y-up (glTF).
 * (x, y, z) → (x, z, -y)
 */
function zUpToYUp(x, y, z) {
	return [x, z, -y]
}

// ── Rotation math (Z-up, Euler ZYX intrinsic) ──

const IDENTITY_MAT = [1, 0, 0, 0, 1, 0, 0, 0, 1]

function eulerToMatrix(rx, ry, rz) {
	const cx = Math.cos(rx), sx = Math.sin(rx)
	const cy = Math.cos(ry), sy = Math.sin(ry)
	const cz = Math.cos(rz), sz = Math.sin(rz)
	return [
		cy * cz, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz,
		cy * sz, sx * sy * sz + cx * cz, cx * sy * sz - sx * cz,
		-sy, sx * cy, cx * cy,
	]
}

function mulMat(a, b) {
	const r = new Array(9)
	for (let i = 0; i < 3; i++) {
		for (let j = 0; j < 3; j++) {
			r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]
		}
	}
	return r
}

function rotateVec(m, x, y, z) {
	return [
		m[0] * x + m[1] * y + m[2] * z,
		m[3] * x + m[4] * y + m[5] * z,
		m[6] * x + m[7] * y + m[8] * z,
	]
}

function isIdentity(m) {
	return m[0] === 1 && m[1] === 0 && m[2] === 0
		&& m[3] === 0 && m[4] === 1 && m[5] === 0
		&& m[6] === 0 && m[7] === 0 && m[8] === 1
}

/** Apply per-axis scale to a 3x3 matrix: M' = M * diag(sx, sy, sz). */
function scaleMatrix(m, sx, sy, sz) {
	return [
		m[0] * sx, m[1] * sy, m[2] * sz,
		m[3] * sx, m[4] * sy, m[5] * sz,
		m[6] * sx, m[7] * sy, m[8] * sz,
	]
}

/** Cofactor matrix — used as normal transform (inverse-transpose up to scale). */
function cofactorMatrix(m) {
	return [
		 (m[4] * m[8] - m[5] * m[7]), -(m[3] * m[8] - m[5] * m[6]),  (m[3] * m[7] - m[4] * m[6]),
		-(m[1] * m[8] - m[2] * m[7]),  (m[0] * m[8] - m[2] * m[6]), -(m[0] * m[7] - m[1] * m[6]),
		 (m[1] * m[5] - m[2] * m[4]), -(m[0] * m[5] - m[2] * m[3]),  (m[0] * m[4] - m[1] * m[3]),
	]
}

/** Decompose a 3x3 matrix into rotation + scale (assumes no shear). */
function decomposeMatrix(m) {
	const sx = Math.sqrt(m[0] * m[0] + m[3] * m[3] + m[6] * m[6])
	const sy = Math.sqrt(m[1] * m[1] + m[4] * m[4] + m[7] * m[7])
	const sz = Math.sqrt(m[2] * m[2] + m[5] * m[5] + m[8] * m[8])
	return {
		rotation: [
			m[0] / sx, m[1] / sy, m[2] / sz,
			m[3] / sx, m[4] / sy, m[5] / sz,
			m[6] / sx, m[7] / sy, m[8] / sz,
		],
		scale: [sx, sy, sz],
	}
}

/** Convert 3x3 rotation matrix to quaternion [x, y, z, w]. */
function matToQuat(m) {
	const trace = m[0] + m[4] + m[8]
	if (trace > 0) {
		const s = 0.5 / Math.sqrt(trace + 1)
		return [(m[5] - m[7]) * s, (m[6] - m[2]) * s, (m[1] - m[3]) * s, 0.25 / s]
	} else if (m[0] > m[4] && m[0] > m[8]) {
		const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8])
		return [0.25 * s, (m[1] + m[3]) / s, (m[6] + m[2]) / s, (m[5] - m[7]) / s]
	} else if (m[4] > m[8]) {
		const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8])
		return [(m[1] + m[3]) / s, 0.25 * s, (m[5] + m[7]) / s, (m[6] - m[2]) / s]
	} else {
		const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4])
		return [(m[6] + m[2]) / s, (m[5] + m[7]) / s, 0.25 * s, (m[1] - m[3]) / s]
	}
}

/**
 * Build and write a GLB file from a scene of meshes.
 *
 * @param {Scene} scene - scene containing Mesh nodes
 * @param {string} outPath - output .glb file path
 * @param {object} opts
 * @param {string} opts.atlasDir - path to atlas/ directory
 * @param {boolean} [opts.embedTextures=true] - embed atlas PNGs in the GLB
 */
export default function writeGlb(scene, outPath, { atlasDir, embedTextures = true, cullCoincident = true, cullOccluded = false } = {}) {
	// Two material modes:
	//  - ATLAS mode (atlasDir given): every mesh names a `swatch`, all meshes share
	//    one atlas texture + one material (single draw call). UVs come from the
	//    swatch's atlas cell.
	//  - COLOR mode (no atlasDir): each mesh carries a `material` (PBR). writeGlb
	//    emits one glTF material per distinct material and groups primitives by it.
	//    No atlas, no textures, trivial UVs.
	const colorMode = !atlasDir
	const atlas = colorMode ? null : new Atlas(atlasDir)

	// Collect distinct inline (color) materials → local index into _colorMaterials.
	const _materialIndexByKey = new Map()
	const _colorMaterials = [] // gltf material objects, index = value in the map above
	function colorMaterialLocalIndex(spec) {
		const norm = normalizeMaterial(spec)
		const key = materialKey(norm)
		let idx = _materialIndexByKey.get(key)
		if (idx === undefined) {
			idx = _colorMaterials.length
			_colorMaterials.push(toGltfMaterial(norm, `Material_${idx}`))
			_materialIndexByKey.set(key, idx)
		}
		return idx
	}

	// A mesh renders in COLOR (inline PBR material) when there's no atlas at all, or
	// — inside an atlas build — when it carries an explicit `material` and no
	// `swatch`. This lets an atlas asset mix swatch-driven meshes (shared atlas, one
	// draw call) with a few inline-material meshes (e.g. a tinted lens) without
	// losing either. Swatch meshes are untouched, so existing assets are identical.
	function isColorMesh(mesh) {
		if (colorMode) return true
		return mesh.material != null && !mesh.swatch
	}

	// Atlas mode reserves glTF material 0 for the shared Atlas_Material; color
	// materials follow it. Color mode has no atlas material, so they start at 0.
	function gltfColorIndex(spec) {
		const local = colorMaterialLocalIndex(spec)
		return colorMode ? local : local + 1
	}

	// Resolve a mesh's per-triangle UV bounds. Atlas swatch meshes → the swatch
	// cell; color meshes → a fixed dummy cell (UVs unused by flat color materials).
	const DUMMY_BOUNDS = [0, 0, 0, 0]
	function meshBounds(mesh) {
		if (isColorMesh(mesh)) return DUMMY_BOUNDS
		return atlas.swatchBounds(mesh.swatch)
	}
	function faceBounds(mesh, fs, fallback) {
		if (isColorMesh(mesh)) return DUMMY_BOUNDS
		return fs ? atlas.swatchBounds(fs) : fallback
	}
	// The glTF material index a mesh's primitive should point at.
	function meshMaterialIndex(mesh) {
		return isColorMesh(mesh) ? gltfColorIndex(mesh.material) : 0
	}

	// Collect Mesh and Empty nodes, flattening Groups (accumulate position offsets)
	// Groups with names contribute to animation name prefixes (e.g. "LeftTrack.RearSpin")
	const meshEntries = []   // { node, resolvedPosition, resolvedMatrix, groupPath, groupAnimation }
	const emptyEntries = []  // { node, resolvedPosition, resolvedMatrix, groupPath, groupAnimation }
	const skinEntries = []   // { node (Skin), resolvedPosition, resolvedMatrix }

	function collectNodes(parent, offset, mat, groupPath, groupAnimation) {
		for (const child of parent.children) {
			const [px, py, pz] = child.position || [0, 0, 0]
			// World position = parent offset + parent matrix * child position
			const [rpx, rpy, rpz] = rotateVec(mat, px, py, pz)
			const resolved = [offset[0] + rpx, offset[1] + rpy, offset[2] + rpz]

			const [rx, ry, rz] = child.rotation || [0, 0, 0]
			const hasRotation = rx !== 0 || ry !== 0 || rz !== 0
			const sc = child.scale
			const hasScale = sc && (sc[0] !== 1 || sc[1] !== 1 || sc[2] !== 1)

			let childMat = mat
			if (hasRotation || hasScale) {
				let localMat = hasRotation ? eulerToMatrix(rx, ry, rz) : IDENTITY_MAT
				if (hasScale) localMat = scaleMatrix(localMat, sc[0], sc[1], sc[2])
				childMat = mulMat(mat, localMat)
			}

			if (child instanceof Skin) {
				skinEntries.push({ node: child, resolvedPosition: resolved, resolvedMatrix: childMat })
				// Recurse into skin to discover mounted content (empties + their children)
				// Skinned meshes will be filtered out below (handled by skinEntries)
				collectNodes(child, resolved, childMat, groupPath, groupAnimation)
			} else if (child instanceof Group) {
				const childPath = child.name ? [...groupPath, child.name] : groupPath
				const childGA = child.duration ? child : groupAnimation
				collectNodes(child, resolved, childMat, childPath, childGA)
			} else if (child.geometry) {
				meshEntries.push({ node: child, resolvedPosition: resolved, resolvedMatrix: childMat, groupPath, groupAnimation })
				collectNodes(child, resolved, childMat, groupPath, groupAnimation)
			} else if (child.name) {
				emptyEntries.push({ node: child, resolvedPosition: resolved, resolvedMatrix: childMat, groupPath, groupAnimation })
				collectNodes(child, resolved, childMat, groupPath, groupAnimation)
			}
		}
	}
	collectNodes(scene, [0, 0, 0], IDENTITY_MAT, [], null)

	// -- Build binary buffer --
	const bufferParts = [] // { data: Buffer/Uint8Array, byteLength }
	const bufferViews = []
	const accessors = []
	const gltfMeshes = []
	const gltfNodes = []

	let currentOffset = 0

	function addBufferView(data, target) {
		const byteLength = data.byteLength
		// Pad to 4-byte alignment
		const padding = (4 - (byteLength % 4)) % 4
		const padded = new Uint8Array(byteLength + padding)
		padded.set(new Uint8Array(data.buffer || data, data.byteOffset || 0, byteLength))

		const viewIndex = bufferViews.length
		bufferViews.push({
			buffer: 0,
			byteOffset: currentOffset,
			byteLength,
			...(target ? { target } : {}),
		})
		bufferParts.push(padded)
		currentOffset += byteLength + padding
		return viewIndex
	}

	function addAccessor(viewIndex, componentType, count, type, min, max) {
		const index = accessors.length
		accessors.push({
			bufferView: viewIndex,
			componentType,
			count,
			type,
			...(min ? { min } : {}),
			...(max ? { max } : {}),
		})
		return index
	}

	// Split meshes into static (no animation, no morph) and animated/morphed groups
	// Skinned meshes are excluded — they're handled separately via skinEntries
	const isSeparate = e => e.node.animation || e.node.geometry._morphTargets.length > 0 || e.node.separate
	const isSkinned = e => e.node.geometry?.hasSkinning
	const staticEntries = meshEntries.filter(e => !isSeparate(e) && !isSkinned(e))
	const animatedEntries = meshEntries.filter(e => isSeparate(e) && !isSkinned(e))

	// Remove static faces no exterior camera can see. Two passes:
	//  - coincident (default ON): exact internal seams between abutting solids —
	//    same corners, opposite winding. Exact, zero risk.
	//  - occluded (default OFF): raycast cull of faces fully enclosed by other
	//    static geometry. Approximate — it over-culls visible faces on complex /
	//    non-closed assets, so it's opt-in (cullOccluded:true) per asset.
	// Static-only — animated/morphed/skinned/separate parts can move to reveal
	// geometry, so they're neither culled nor used as occluders; a mesh can also
	// opt out with `cullHidden: false`.
	const cullResult = (cullCoincident || cullOccluded)
		? cullStaticHidden(staticEntries, { coincident: cullCoincident, occluded: cullOccluded })
		: { geoByEntry: new Map(), culledFaces: 0, coincidentFaces: 0, occludedFaces: 0 }
	const cullGeoByEntry = cullResult.geoByEntry
	const culledFaces = cullResult.culledFaces

	/**
	 * Process a single mesh: triangulate, compute normals/UVs, convert Z-up→Y-up.
	 * @param {Mesh} mesh
	 * @param {number[]|null} bakePosition - Z-up [x,y,z] to bake into vertices (null = no offset)
	 * @param {number[]|null} bakeMatrix - 3x3 transform matrix in Z-up (null = identity)
	 */
	function processMesh(mesh, geo, bakePosition, bakeMatrix) {
		const uvMode = mesh.uvMode || 'point'

		const bounds = meshBounds(mesh)
		const projector = UV_PROJECTORS[uvMode]

		// Build per-triangle bounds if geometry has per-face swatch overrides
		// (atlas mode only; color mode uses one material per mesh).
		let boundsPerTri = null
		if (!colorMode && geo.hasPerFaceSwatch) {
			const faceMap = geo.triangleFaceMap()
			boundsPerTri = faceMap.map(fi => faceBounds(mesh, geo._faceSwatch[fi], bounds))
		}

		const indices = geo.triangulate()
		const triCount = indices.length

		const normals = mesh.autoSmoothAngle != null
			? geo.computeAutoSmoothNormals(mesh.autoSmoothAngle)
			: geo.computeFlatNormals()
		const uvs = projector(geo, bounds, boundsPerTri, mesh.uvAxis)
		const positions = new Float32Array(triCount * 3)

		// Flip UV V: Blender convention (v=0 bottom) → glTF (v=0 top)
		for (let i = 1; i < uvs.length; i += 2) {
			uvs[i] = 1.0 - uvs[i]
		}

		const hasMat = bakeMatrix && !isIdentity(bakeMatrix)
		const M = bakeMatrix
		// Cofactor matrix transforms normals correctly with rotation + scale
		const N = hasMat ? cofactorMatrix(M) : null

		// Transform + convert normals from Z-up to Y-up
		for (let i = 0; i < normals.length; i += 3) {
			let nx = normals[i], ny = normals[i + 1], nz = normals[i + 2]
			if (hasMat) {
				const rn = rotateVec(N, nx, ny, nz)
				nx = rn[0]; ny = rn[1]; nz = rn[2]
				const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
				if (len > 0) { nx /= len; ny /= len; nz /= len }
			}
			normals[i] = nx
			normals[i + 1] = nz
			normals[i + 2] = -ny
		}

		const px = bakePosition ? bakePosition[0] : 0
		const py = bakePosition ? bakePosition[1] : 0
		const pz = bakePosition ? bakePosition[2] : 0

		for (let i = 0; i < triCount; i++) {
			const vi = indices[i] * 3
			const pi = i * 3
			let vx = geo._positions[vi], vy = geo._positions[vi + 1], vz = geo._positions[vi + 2]
			if (hasMat) {
				const rv = rotateVec(M, vx, vy, vz)
				vx = rv[0]; vy = rv[1]; vz = rv[2]
			}
			// Translate in Z-up, then convert to Y-up: (x,y,z) → (x,z,-y)
			positions[pi] = vx + px
			positions[pi + 1] = vz + pz
			positions[pi + 2] = -(vy + py)
		}

		// Process morph targets (compute deltas in Y-up space)
		const morphTargets = []
		for (const morphPositions of geo._morphTargets) {
			const morphDeltas = new Float32Array(triCount * 3)
			for (let i = 0; i < triCount; i++) {
				const vi = indices[i] * 3
				const pi = i * 3
				let bx = geo._positions[vi], by = geo._positions[vi + 1], bz = geo._positions[vi + 2]
				let mx = morphPositions[vi], my = morphPositions[vi + 1], mz = morphPositions[vi + 2]
				if (hasMat) {
					const rb = rotateVec(M, bx, by, bz)
					const rm = rotateVec(M, mx, my, mz)
					bx = rb[0]; by = rb[1]; bz = rb[2]
					mx = rm[0]; my = rm[1]; mz = rm[2]
				}
				// Z-up→Y-up delta
				morphDeltas[pi]     = mx - bx
				morphDeltas[pi + 1] = mz - bz
				morphDeltas[pi + 2] = by - my
			}
			morphTargets.push(morphDeltas)
		}

		return { positions, normals, uvs, triCount, morphTargets }
	}

	function emitMesh(name, positions, normals, uvs, triCount, morphTargets, joints, weights, morphTargetNames, materialIndex = 0) {
		const dedup = deduplicateVertices(positions, normals, uvs, triCount, morphTargets || [], joints, weights)
		const vtxCount = dedup.vertexCount

		let posMin = [Infinity, Infinity, Infinity]
		let posMax = [-Infinity, -Infinity, -Infinity]
		for (let i = 0; i < vtxCount * 3; i += 3) {
			for (let a = 0; a < 3; a++) {
				if (dedup.positions[i + a] < posMin[a]) posMin[a] = dedup.positions[i + a]
				if (dedup.positions[i + a] > posMax[a]) posMax[a] = dedup.positions[i + a]
			}
		}

		const indexData = vtxCount <= 65535
			? new Uint16Array(dedup.indices)
			: new Uint32Array(dedup.indices)

		const posView = addBufferView(new Uint8Array(dedup.positions.buffer), 34962)
		const normView = addBufferView(new Uint8Array(dedup.normals.buffer), 34962)
		const uvView = addBufferView(new Uint8Array(dedup.uvs.buffer), 34962)
		const idxView = addBufferView(new Uint8Array(indexData.buffer), 34963)

		const posAcc = addAccessor(posView, 5126, vtxCount, 'VEC3', posMin, posMax)
		const normAcc = addAccessor(normView, 5126, vtxCount, 'VEC3')
		const uvAcc = addAccessor(uvView, 5126, vtxCount, 'VEC2')
		const idxAcc = addAccessor(idxView, vtxCount <= 65535 ? 5123 : 5125, triCount, 'SCALAR')

		const primitive = {
			attributes: {
				POSITION: posAcc,
				NORMAL: normAcc,
				TEXCOORD_0: uvAcc,
			},
			indices: idxAcc,
			material: materialIndex,
		}

		// Add morph targets to primitive
		if (dedup.morphTargets.length > 0) {
			primitive.targets = dedup.morphTargets.map(morphDeltas => {
				let morphMin = [Infinity, Infinity, Infinity]
				let morphMax = [-Infinity, -Infinity, -Infinity]
				for (let i = 0; i < vtxCount * 3; i += 3) {
					for (let a = 0; a < 3; a++) {
						if (morphDeltas[i + a] < morphMin[a]) morphMin[a] = morphDeltas[i + a]
						if (morphDeltas[i + a] > morphMax[a]) morphMax[a] = morphDeltas[i + a]
					}
				}
				const morphView = addBufferView(new Uint8Array(morphDeltas.buffer))
				return { POSITION: addAccessor(morphView, 5126, vtxCount, 'VEC3', morphMin, morphMax) }
			})
		}

		// Add skinning attributes
		if (dedup.joints && dedup.weights) {
			const jointsView = addBufferView(new Uint8Array(dedup.joints.buffer), 34962)
			const weightsView = addBufferView(new Uint8Array(dedup.weights.buffer), 34962)
			// JOINTS_0: VEC4, unsigned byte (5121)
			primitive.attributes.JOINTS_0 = addAccessor(jointsView, 5121, vtxCount, 'VEC4')
			// WEIGHTS_0: VEC4, float (5126)
			primitive.attributes.WEIGHTS_0 = addAccessor(weightsView, 5126, vtxCount, 'VEC4')
		}

		const meshIndex = gltfMeshes.length
		const meshObj = { name, primitives: [primitive] }
		if (dedup.morphTargets.length > 0) {
			meshObj.weights = dedup.morphTargets.map(() => 0)
			if (morphTargetNames && morphTargetNames.some(n => n !== null)) {
				meshObj.extras = { targetNames: morphTargetNames.map((n, i) => n || `morph_${i}`) }
			}
		}
		gltfMeshes.push(meshObj)
		return meshIndex
	}

	// -- Merged static mesh(es) --
	// Atlas mode: ALL static meshes merge into ONE primitive (one shared material →
	// one draw call). Color mode: merge per material so each distinct color is its
	// own primitive (still merged within a color, so N colors → N draw calls, not
	// one-per-mesh).
	if (staticEntries.length > 0) {
		// Group entries by the material/primitive they belong to.
		const staticGroups = new Map() // groupMatIndex → { name, entries[] }
		for (const entry of staticEntries) {
			const mi = meshMaterialIndex(entry.node)
			if (!staticGroups.has(mi)) staticGroups.set(mi, [])
			staticGroups.get(mi).push(entry)
		}

		for (const [matIndex, entries] of staticGroups) {
			const parts = entries.map((entry) => {
				const { node, resolvedPosition: rp, resolvedMatrix: rm } = entry
				const hasPos = rp[0] !== 0 || rp[1] !== 0 || rp[2] !== 0
				const hasMat = rm && !isIdentity(rm)
				const geo = cullGeoByEntry.get(entry) || node.geometry
				return processMesh(node, geo, hasPos ? rp : null, hasMat ? rm : null)
			})

			const totalTri = parts.reduce((s, p) => s + p.triCount, 0)
			if (totalTri === 0) continue
			const allPositions = new Float32Array(totalTri * 3)
			const allNormals = new Float32Array(totalTri * 3)
			const allUvs = new Float32Array(totalTri * 2)
			let posOff = 0, uvOff = 0
			for (const { positions, normals, uvs, triCount } of parts) {
				allPositions.set(positions, posOff)
				allNormals.set(normals, posOff)
				allUvs.set(uvs, uvOff)
				posOff += triCount * 3
				uvOff += triCount * 2
			}

			const name = colorMode && staticGroups.size > 1 ? `Static_${matIndex}` : 'Static'
			const meshIndex = emitMesh(name, allPositions, allNormals, allUvs, totalTri, undefined, undefined, undefined, undefined, matIndex)
			gltfNodes.push({ name, mesh: meshIndex })
		}
	}

	// -- Animated / morphed meshes (individual, with mesh sharing) --
	// Rotation-animated meshes: bake resolved matrix into geometry so the
	// animation can use a clean identity → openQ keyframe (no base rotation
	// on the node, world-space axis computed from resolved matrix).
	const meshCache = new Map()
	for (const { node, resolvedPosition: rp, resolvedMatrix: rm } of animatedEntries) {
		const bakeMatrix = node.animation instanceof RotationAnimation ? rm : null
		const { positions, normals, uvs, triCount, morphTargets } = processMesh(node, node.geometry, null, bakeMatrix)

		const geoHash = hashGeometry(positions, normals, uvs, morphTargets)
		let meshIndex = meshCache.get(geoHash)
		if (meshIndex === undefined) {
			meshIndex = emitMesh(node.name, positions, normals, uvs, triCount, morphTargets, undefined, undefined, node.geometry._morphTargetNames)
			meshCache.set(geoHash, meshIndex)
		}

		const nodeObj = { name: node.name, mesh: meshIndex }
		const [px, py, pz] = rp
		if (px !== 0 || py !== 0 || pz !== 0) {
			nodeObj.translation = zUpToYUp(px, py, pz)
		}
		// Rotation-animated: matrix is baked into geometry, no node rotation needed
		if (!(node.animation instanceof RotationAnimation) && rm && !isIdentity(rm)) {
			const { rotation, scale } = decomposeMatrix(rm)
			// Convert Z-up rotation to Y-up quaternion: (qx, qy, qz, qw) → (qx, qz, -qy, qw)
			const zUpQ = matToQuat(rotation)
			nodeObj.rotation = [zUpQ[0], zUpQ[2], -zUpQ[1], zUpQ[3]]
			if (scale[0] !== 1 || scale[1] !== 1 || scale[2] !== 1) {
				// Z-up→Y-up axis swap: (sx, sy, sz) → (sx, sz, sy)
				nodeObj.scale = [scale[0], scale[2], scale[1]]
			}
		}
		gltfNodes.push(nodeObj)
	}

	// Add Empty nodes (mount points / locators)
	for (const { node: empty, resolvedPosition: rp, resolvedMatrix: rm } of emptyEntries) {
		const nodeObj = { name: empty.name }
		const [px, py, pz] = rp
		if (px !== 0 || py !== 0 || pz !== 0) {
			nodeObj.translation = zUpToYUp(px, py, pz)
		}
		if (rm && !isIdentity(rm)) {
			const { rotation, scale } = decomposeMatrix(rm)
			// matToQuat returns the CONJUGATE (inverse) rotation — harmless for an
			// identity mount, but it MIRRORS a tilted mount empty (e.g. the rocket-pod
			// tubes), so loaded rockets came out pointing opposite the JSX/housing.
			// Negate the vector part to recover the true rotation. (Scoped to empties;
			// the bone/animation paths use matToQuat too but aren't re-verified here.)
			const q = matToQuat(rotation)
			const zUpQ = [-q[0], -q[1], -q[2], q[3]]
			nodeObj.rotation = [zUpQ[0], zUpQ[2], -zUpQ[1], zUpQ[3]]
			if (scale[0] !== 1 || scale[1] !== 1 || scale[2] !== 1) {
				nodeObj.scale = [scale[0], scale[2], scale[1]]
			}
		}
		gltfNodes.push(nodeObj)
	}

	// -- Skinned meshes + Skeletons --
	const gltfSkins = []

	for (const { node: skinNode, resolvedPosition: skinPos, resolvedMatrix: skinMat } of skinEntries) {
		const skeleton = skinNode.skeleton
		if (!skeleton) continue

		// 1. Collect bones in depth-first order and build bone index map
		const bones = []
		const boneIndexMap = new Map() // Bone node → index in bones array
		function collectBones(bone) {
			boneIndexMap.set(bone, bones.length)
			bones.push(bone)
			for (const child of bone.children) {
				if (child instanceof Bone) collectBones(child)
			}
		}
		collectBones(skeleton)

		// 2. Compute world-space bind positions for each bone (Z-up)
		const boneWorldPositions = new Array(bones.length) // [x, y, z] each
		const boneWorldMatrices = new Array(bones.length)  // 3x3 rotation each
		function computeBindPose(bone, parentPos, parentMat) {
			const idx = boneIndexMap.get(bone)
			const [px, py, pz] = bone.position || [0, 0, 0]
			const [rpx, rpy, rpz] = rotateVec(parentMat, px, py, pz)
			const worldPos = [parentPos[0] + rpx, parentPos[1] + rpy, parentPos[2] + rpz]

			const [rx, ry, rz] = bone.rotation || [0, 0, 0]
			const hasRotation = rx !== 0 || ry !== 0 || rz !== 0
			const boneMat = hasRotation ? mulMat(parentMat, eulerToMatrix(rx, ry, rz)) : parentMat

			boneWorldPositions[idx] = worldPos
			boneWorldMatrices[idx] = boneMat

			for (const child of bone.children) {
				if (child instanceof Bone) computeBindPose(child, worldPos, boneMat)
			}
		}
		computeBindPose(skeleton, [skinPos[0], skinPos[1], skinPos[2]], skinMat || IDENTITY_MAT)

		// 3. Emit joint nodes (with parent-child hierarchy)
		const jointNodeIndices = []
		function emitBoneNodes(bone, parentGltfIdx) {
			const idx = boneIndexMap.get(bone)
			const [px, py, pz] = bone.position || [0, 0, 0]
			const nodeObj = { name: bone.name }

			if (px !== 0 || py !== 0 || pz !== 0) {
				nodeObj.translation = zUpToYUp(px, py, pz)
			}
			const [rx, ry, rz] = bone.rotation || [0, 0, 0]
			if (rx !== 0 || ry !== 0 || rz !== 0) {
				const rotMat = eulerToMatrix(rx, ry, rz)
				const q = matToQuat(rotMat)
				nodeObj.rotation = [q[0], q[2], -q[1], q[3]]
			}

			const gltfIdx = gltfNodes.length
			jointNodeIndices[idx] = gltfIdx
			gltfNodes.push(nodeObj)

			const childBones = bone.children.filter(c => c instanceof Bone)
			if (childBones.length > 0) {
				nodeObj.children = []
				for (const child of childBones) {
					const childGltfIdx = emitBoneNodes(child, gltfIdx)
					nodeObj.children.push(childGltfIdx)
				}
			}

			return gltfIdx
		}
		const skeletonRootIdx = emitBoneNodes(skeleton, -1)

		// 4. Compute inverse bind matrices (4x4, column-major, Y-up)
		const ibmData = new Float32Array(bones.length * 16)
		for (let b = 0; b < bones.length; b++) {
			const [wx, wy, wz] = boneWorldPositions[b]
			const wm = boneWorldMatrices[b]
			// Convert world position Z-up → Y-up
			const [yx, yy, yz] = zUpToYUp(wx, wy, wz)
			// Convert 3x3 rotation matrix Z-up → Y-up
			// For rotation matrix M in Z-up, the Y-up version swaps rows/cols for y↔z
			const rm = wm
			// Y-up rotation: column 0 = x, column 1 = z-up's z, column 2 = -(z-up's y)
			const yupRot = [
				rm[0],  rm[2],  -rm[1],
				rm[6],  rm[8],  -rm[7],
				-rm[3], -rm[5], rm[4],
			]
			// Inverse bind = inverse(worldTransform)
			// For rotation + translation: inv = transpose(R) with -transpose(R)*T
			const r = yupRot
			// Transpose of 3x3
			const rt = [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]]
			const tx = -(rt[0] * yx + rt[1] * yy + rt[2] * yz)
			const ty = -(rt[3] * yx + rt[4] * yy + rt[5] * yz)
			const tz = -(rt[6] * yx + rt[7] * yy + rt[8] * yz)

			// glTF uses column-major 4x4
			const o = b * 16
			ibmData[o + 0]  = rt[0]; ibmData[o + 1]  = rt[3]; ibmData[o + 2]  = rt[6]; ibmData[o + 3]  = 0
			ibmData[o + 4]  = rt[1]; ibmData[o + 5]  = rt[4]; ibmData[o + 6]  = rt[7]; ibmData[o + 7]  = 0
			ibmData[o + 8]  = rt[2]; ibmData[o + 9]  = rt[5]; ibmData[o + 10] = rt[8]; ibmData[o + 11] = 0
			ibmData[o + 12] = tx;    ibmData[o + 13] = ty;    ibmData[o + 14] = tz;    ibmData[o + 15] = 1
		}

		const ibmView = addBufferView(new Uint8Array(ibmData.buffer))
		const ibmAcc = addAccessor(ibmView, 5126, bones.length, 'MAT4')

		const skinIndex = gltfSkins.length
		gltfSkins.push({
			joints: jointNodeIndices,
			inverseBindMatrices: ibmAcc,
			skeleton: skeletonRootIdx,
		})

		// 5. Process skinned meshes — group by swatch to minimize draw calls
		function processSkinChild(mesh) {
			const geo = mesh.geometry
			const uvMode = mesh.uvMode || 'point'

			const bounds = meshBounds(mesh)
			const projector = UV_PROJECTORS[uvMode]

			let boundsPerTri = null
			if (!colorMode && geo.hasPerFaceSwatch) {
				const faceMap = geo.triangleFaceMap()
				boundsPerTri = faceMap.map(fi => faceBounds(mesh, geo._faceSwatch[fi], bounds))
			}

			const indices = geo.triangulate()
			const triCount = indices.length

			const normals = mesh.autoSmoothAngle != null
				? geo.computeAutoSmoothNormals(mesh.autoSmoothAngle)
				: geo.computeFlatNormals()
			const uvs = projector(geo, bounds, boundsPerTri, mesh.uvAxis)
			const positions = new Float32Array(triCount * 3)

			// Flip UV V
			for (let i = 1; i < uvs.length; i += 2) {
				uvs[i] = 1.0 - uvs[i]
			}

			// Positions: offset by bone world position + Z-up → Y-up
			for (let i = 0; i < triCount; i++) {
				const vi = indices[i] * 3
				const pi = i * 3
				let vx = geo._positions[vi], vy = geo._positions[vi + 1], vz = geo._positions[vi + 2]

				if (geo.hasSkinning) {
					const boneIdx = geo._joints[indices[i] * 4]
					const [bx, by, bz] = boneWorldPositions[boneIdx]
					vx += bx; vy += by; vz += bz
				}

				positions[pi] = vx
				positions[pi + 1] = vz
				positions[pi + 2] = -vy
			}

			// Normals: Z-up → Y-up
			for (let i = 0; i < normals.length; i += 3) {
				const ny = normals[i + 1]
				normals[i + 1] = normals[i + 2]
				normals[i + 2] = -ny
			}

			// Expand joints/weights per triangle-vertex
			let skinJoints = null
			let skinWeights = null
			if (geo.hasSkinning) {
				skinJoints = new Uint8Array(triCount * 4)
				skinWeights = new Float32Array(triCount * 4)
				for (let i = 0; i < triCount; i++) {
					const vi = indices[i] * 4
					const oi = i * 4
					skinJoints[oi] = geo._joints[vi]
					skinJoints[oi + 1] = geo._joints[vi + 1]
					skinJoints[oi + 2] = geo._joints[vi + 2]
					skinJoints[oi + 3] = geo._joints[vi + 3]
					skinWeights[oi] = geo._weights[vi]
					skinWeights[oi + 1] = geo._weights[vi + 1]
					skinWeights[oi + 2] = geo._weights[vi + 2]
					skinWeights[oi + 3] = geo._weights[vi + 3]
				}
			}

			return { positions, normals, uvs, triCount, skinJoints, skinWeights }
		}

		// Group skinned meshes by their primitive identity: swatch (atlas mode) or
		// material index (color mode). Each group → one merged primitive.
		const skinGroups = new Map() // groupKey → { meshes[], materialIndex, name }
		for (const child of skinNode.children) {
			if (!child.geometry) continue
			const matIndex = meshMaterialIndex(child)
			const key = isColorMesh(child) ? `mat_${matIndex}` : child.swatch
			if (!skinGroups.has(key)) {
				skinGroups.set(key, { meshes: [], materialIndex: matIndex, name: isColorMesh(child) ? `Skin_${matIndex}` : child.swatch })
			}
			skinGroups.get(key).meshes.push(child)
		}

		// Emit one merged mesh per group
		for (const { meshes, materialIndex, name } of skinGroups.values()) {
			const parts = meshes.map(m => processSkinChild(m))
			const totalTri = parts.reduce((s, p) => s + p.triCount, 0)

			const mergedPos = new Float32Array(totalTri * 3)
			const mergedNorm = new Float32Array(totalTri * 3)
			const mergedUV = new Float32Array(totalTri * 2)
			const mergedJoints = new Uint8Array(totalTri * 4)
			const mergedWeights = new Float32Array(totalTri * 4)

			let off3 = 0, off2 = 0, off4 = 0
			for (const p of parts) {
				mergedPos.set(p.positions, off3)
				mergedNorm.set(p.normals, off3)
				mergedUV.set(p.uvs, off2)
				if (p.skinJoints) mergedJoints.set(p.skinJoints, off4)
				if (p.skinWeights) mergedWeights.set(p.skinWeights, off4)
				off3 += p.triCount * 3
				off2 += p.triCount * 2
				off4 += p.triCount * 4
			}

			const meshIndex = emitMesh(name, mergedPos, mergedNorm, mergedUV, totalTri, [], mergedJoints, mergedWeights, undefined, materialIndex)
			gltfNodes.push({ name, mesh: meshIndex, skin: skinIndex })
		}
	}

	// -- Animations --
	function prefixAnimName(baseName, groupPath) {
		return groupPath.length > 0 ? groupPath.join('.') + '.' + baseName : baseName
	}

	/**
	 * Build a single animation channel for an entry.
	 * Returns { sampler, target } or null if no animation applies.
	 */
	function buildChannel(entry, nodeIndex, duration) {
		const animation = entry.node.animation

		if (animation instanceof TranslationAnimation) {
			const [px, py, pz] = entry.resolvedPosition
			const rest = zUpToYUp(px, py, pz)
			const displaced = zUpToYUp(px + animation.delta[0], py + animation.delta[1], pz + animation.delta[2])

			const timeData = new Float32Array([0, duration])
			const timeView = addBufferView(new Uint8Array(timeData.buffer))
			const timeAcc = addAccessor(timeView, 5126, 2, 'SCALAR', [0], [duration])

			const transData = new Float32Array([...rest, ...displaced])
			const transView = addBufferView(new Uint8Array(transData.buffer))
			const transAcc = addAccessor(transView, 5126, 2, 'VEC3')

			return {
				sampler: { input: timeAcc, output: transAcc, interpolation: 'LINEAR' },
				target: { node: nodeIndex, path: 'translation' },
			}
		}

		if (animation instanceof RotationAnimation) {
			const { axis, angle } = animation
			const rm = entry.resolvedMatrix

			// Transform axis to world space via resolved matrix, then Z-up → Y-up
			const hasMat = rm && !isIdentity(rm)
			const wa = hasMat ? rotateVec(rm, axis[0], axis[1], axis[2]) : axis
			const axYUp = [wa[0], wa[2], -wa[1]]
			const len = Math.sqrt(axYUp[0] ** 2 + axYUp[1] ** 2 + axYUp[2] ** 2)
			if (len > 0) { axYUp[0] /= len; axYUp[1] /= len; axYUp[2] /= len }

			// Quaternion about the world axis for a signed angle φ.
			const quat = (phi) => {
				const s = Math.sin(phi / 2)
				return [axYUp[0] * s, axYUp[1] * s, axYUp[2] * s, Math.cos(phi / 2)]
			}

			if (animation.pingpong) {
				// 3-keyframe pendulum: -angle → +angle → -angle (a plain loop swings both ways).
				const timeData = new Float32Array([0, duration / 2, duration])
				const timeView = addBufferView(new Uint8Array(timeData.buffer))
				const timeAcc = addAccessor(timeView, 5126, 3, 'SCALAR', [0], [duration])
				const lo = quat(-angle), hi = quat(angle)
				const rotData = new Float32Array([...lo, ...hi, ...lo])
				const rotView = addBufferView(new Uint8Array(rotData.buffer))
				const rotAcc = addAccessor(rotView, 5126, 3, 'VEC4')
				return {
					sampler: { input: timeAcc, output: rotAcc, interpolation: 'LINEAR' },
					target: { node: nodeIndex, path: 'rotation' },
				}
			}

			const timeData = new Float32Array([0, duration])
			const timeView = addBufferView(new Uint8Array(timeData.buffer))
			const timeAcc = addAccessor(timeView, 5126, 2, 'SCALAR', [0], [duration])

			// Quaternion keyframes: identity → rotation (geometry is pre-baked)
			const hi = quat(angle)
			const rotData = new Float32Array([0, 0, 0, 1, ...hi])
			const rotView = addBufferView(new Uint8Array(rotData.buffer))
			const rotAcc = addAccessor(rotView, 5126, 2, 'VEC4')

			return {
				sampler: { input: timeAcc, output: rotAcc, interpolation: 'LINEAR' },
				target: { node: nodeIndex, path: 'rotation' },
			}
		}

		// Morph: explicit MorphAnimation or auto-detected from geometry
		if (animation instanceof MorphAnimation || entry.node.geometry?._morphTargets?.length > 0) {
			const numTargets = entry.node.geometry._morphTargets.length
			if (numTargets === 0) return null

			const timeData = new Float32Array([0, duration])
			const timeView = addBufferView(new Uint8Array(timeData.buffer))
			const timeAcc = addAccessor(timeView, 5126, 2, 'SCALAR', [0], [duration])

			const weightData = new Float32Array(2 * numTargets)
			for (let t = 0; t < numTargets; t++) weightData[numTargets + t] = 1
			const weightView = addBufferView(new Uint8Array(weightData.buffer))
			const weightAcc = addAccessor(weightView, 5126, 2 * numTargets, 'SCALAR')

			return {
				sampler: { input: timeAcc, output: weightAcc, interpolation: 'LINEAR' },
				target: { node: nodeIndex, path: 'weights' },
			}
		}

		return null
	}

	const gltfAnimations = []
	// gltfNodes order: [static nodes], animated[0..N-1], empties[0..M-1].
	// Static meshes emit ONE node per material group (atlas mode → 1; mixing in inline
	// `material` meshes, e.g. transparent glass, adds more) — so count the real groups,
	// not a hardcoded 1, or every animation channel targets the wrong node (off-by-N).
	const animatedNodeOffset = staticEntries.length > 0
		? new Set(staticEntries.map(e => meshMaterialIndex(e.node))).size
		: 0
	const emptyNodeOffset = animatedNodeOffset + animatedEntries.length

	// Partition entries into grouped (under GroupAnimations) and standalone
	const groupedEntries = new Map() // GroupAnimations → [{ entry, nodeIndex }]
	const standaloneEntries = []

	for (let ai = 0; ai < animatedEntries.length; ai++) {
		const entry = animatedEntries[ai]
		const nodeIndex = animatedNodeOffset + ai
		if (entry.groupAnimation) {
			if (!groupedEntries.has(entry.groupAnimation)) groupedEntries.set(entry.groupAnimation, [])
			groupedEntries.get(entry.groupAnimation).push({ entry, nodeIndex })
		} else if (entry.node.animation) {
			standaloneEntries.push({ entry, nodeIndex })
		}
	}

	for (let ei = 0; ei < emptyEntries.length; ei++) {
		const entry = emptyEntries[ei]
		const nodeIndex = emptyNodeOffset + ei
		if (entry.groupAnimation) {
			if (!groupedEntries.has(entry.groupAnimation)) groupedEntries.set(entry.groupAnimation, [])
			groupedEntries.get(entry.groupAnimation).push({ entry, nodeIndex })
		} else if (entry.node.animation) {
			standaloneEntries.push({ entry, nodeIndex })
		}
	}

	// Emit grouped animations (one glTF animation per GroupAnimations, multiple channels)
	for (const [ga, items] of groupedEntries) {
		const samplers = []
		const channels = []
		for (const { entry, nodeIndex } of items) {
			const ch = buildChannel(entry, nodeIndex, ga.duration)
			if (!ch) continue
			channels.push({ sampler: samplers.length, target: ch.target })
			samplers.push(ch.sampler)
		}
		if (samplers.length > 0) {
			gltfAnimations.push({ name: ga.name, samplers, channels })
		}
	}

	// Emit standalone animations (one glTF animation per entry)
	for (const { entry, nodeIndex } of standaloneEntries) {
		const anim = entry.node.animation
		const name = prefixAnimName(anim.name, entry.groupPath)
		const ch = buildChannel(entry, nodeIndex, anim.duration)
		if (!ch) continue
		gltfAnimations.push({
			name,
			samplers: [ch.sampler],
			channels: [{ sampler: 0, target: ch.target }],
		})
	}

	// -- Texture images & material --
	let gltfImages = []
	let gltfTextures = []
	let gltfSamplers = []
	let gltfMaterials

	if (colorMode) {
		// One PBR material per distinct color collected during mesh processing.
		// No textures/samplers. Guarantee at least one material (some viewers
		// dislike an empty materials array referenced by material:0).
		gltfMaterials = _colorMaterials.length > 0
			? _colorMaterials
			: [toGltfMaterial(normalizeMaterial(null), 'Material_0')]
	} else {
		// Atlas mode: the shared Atlas_Material is material 0; any inline-material
		// (color) meshes mixed into the asset follow it (indices 1..N). Assets using
		// only swatches leave _colorMaterials empty → just [Atlas_Material].
		let atlasMat
		if (embedTextures) {
			const textureKeys = ['baseColor', 'orm', 'emission']

			gltfSamplers = [{
				magFilter: 9729, // LINEAR
				minFilter: 9987, // LINEAR_MIPMAP_LINEAR
				wrapS: 10497,    // REPEAT
				wrapT: 10497,    // REPEAT
			}]

			for (const key of textureKeys) {
				const imgData = atlas.loadTexture(key)
				const viewIndex = addBufferView(imgData)
				gltfImages.push({
					bufferView: viewIndex,
					mimeType: 'image/png',
				})
				gltfTextures.push({
					sampler: 0,
					source: gltfImages.length - 1,
				})
			}

			atlasMat = {
				name: 'Atlas_Material',
				pbrMetallicRoughness: {
					baseColorTexture: { index: 0 },
					metallicRoughnessTexture: { index: 1 },
				},
				emissiveTexture: { index: 2 },
				emissiveFactor: [1, 1, 1],
				occlusionTexture: { index: 1 },
			}
		} else {
			atlasMat = {
				name: 'Atlas_Material',
				pbrMetallicRoughness: {
					baseColorFactor: [1, 1, 1, 1],
				},
			}
		}
		gltfMaterials = [atlasMat, ..._colorMaterials]
	}

	// -- Assemble glTF JSON --
	// Build set of nodes that are children of other nodes (via `children` arrays)
	const childNodeIndices = new Set()
	for (const node of gltfNodes) {
		if (node.children) {
			for (const ci of node.children) childNodeIndices.add(ci)
		}
	}
	// Scene root nodes = all nodes NOT referenced as children
	const sceneRootNodes = []
	for (let i = 0; i < gltfNodes.length; i++) {
		if (!childNodeIndices.has(i)) sceneRootNodes.push(i)
	}

	const gltf = {
		asset: { version: '2.0', generator: 'mesh-x' },
		scene: 0,
		scenes: [{
			name: scene.name,
			nodes: sceneRootNodes,
		}],
		nodes: gltfNodes,
		meshes: gltfMeshes,
		accessors,
		bufferViews,
		buffers: [{ byteLength: currentOffset }],
		materials: gltfMaterials,
		...(gltfSamplers.length > 0 ? { samplers: gltfSamplers } : {}),
		...(gltfTextures.length > 0 ? { textures: gltfTextures } : {}),
		...(gltfImages.length > 0 ? { images: gltfImages } : {}),
		...(gltfAnimations.length > 0 ? { animations: gltfAnimations } : {}),
		...(gltfSkins.length > 0 ? { skins: gltfSkins } : {}),
	}

	// -- Write GLB binary --
	const jsonStr = JSON.stringify(gltf)
	// Pad JSON to 4-byte alignment with spaces
	const jsonPad = (4 - (jsonStr.length % 4)) % 4
	const jsonChunk = Buffer.from(jsonStr + ' '.repeat(jsonPad), 'utf8')

	// Concatenate binary data
	const binChunk = Buffer.concat(bufferParts.map((p) => Buffer.from(p.buffer || p)))

	// GLB header: magic(4) + version(4) + totalLength(4)
	// JSON chunk: chunkLength(4) + chunkType(4) + data
	// BIN chunk: chunkLength(4) + chunkType(4) + data
	const totalLength = 12 + 8 + jsonChunk.length + 8 + binChunk.length

	const glb = Buffer.alloc(totalLength)
	let offset = 0

	// Header
	glb.writeUInt32LE(0x46546C67, offset); offset += 4  // magic: "glTF"
	glb.writeUInt32LE(2, offset); offset += 4            // version
	glb.writeUInt32LE(totalLength, offset); offset += 4  // length

	// JSON chunk
	glb.writeUInt32LE(jsonChunk.length, offset); offset += 4
	glb.writeUInt32LE(0x4E4F534A, offset); offset += 4  // "JSON"
	jsonChunk.copy(glb, offset); offset += jsonChunk.length

	// BIN chunk
	glb.writeUInt32LE(binChunk.length, offset); offset += 4
	glb.writeUInt32LE(0x004E4942, offset); offset += 4  // "BIN\0"
	binChunk.copy(glb, offset)

	writeFileSync(outPath, glb)
	return {
		byteLength: totalLength,
		meshCount: meshEntries.length,
		nodeCount: gltfNodes.length,
		culledFaces,
		coincidentFaces: cullResult.coincidentFaces,
		occludedFaces: cullResult.occludedFaces,
	}
}
