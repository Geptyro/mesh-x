/**
 * Abstract animation layer with FK chains.
 *
 * VertexGroup — named vertex set with parent-child hierarchy
 * RigGroup    — JSX marker node for declarative group hierarchy
 * buildRig    — walks RigGroup tree into groups Map
 * FKChain     — forward-kinematics chain (solve angles → vertex positions)
 * AnimationFrame — per-frame workspace (groups, chains, raw access)
 * AnimationWorkspace — manages frame loop + recomputeDepth + addMorphTarget
 * FrameAnimation — JSX marker node for declaring animations
 */

// ── VertexGroup ──

export class VertexGroup {
	constructor(name, indices, children = []) {
		this.name = name
		this.indices = indices
		this.children = children
		this._allIndicesCache = null
	}

	allIndices() {
		if (this._allIndicesCache) return this._allIndicesCache
		const result = [...this.indices]
		for (const child of this.children) {
			for (const idx of child.allIndices()) {
				result.push(idx)
			}
		}
		this._allIndicesCache = result
		return result
	}
}

// ── FKChain ──

export class FKChain {
	/**
	 * @param {object} config
	 * @param {string} config.name
	 * @param {number[]} config.base - [x, y, z] chain root position
	 * @param {object[]} config.segments - [{ length, restAngle, halfWidth, halfHeight, verts }]
	 * @param {Function} config.placeSegment - (positions, verts, start, end, halfWidth, segIndex) → void
	 * @param {number[]} [config.forward] - primary propagation direction (default [0,1,0])
	 * @param {number[]} [config.up] - elevation direction (default [0,0,1])
	 */
	constructor({ name, base, segments, placeSegment, forward, up }) {
		this.name = name
		this.base = base
		this.segments = segments
		this.placeSegment = placeSegment
		this.forward = forward || [0, 1, 0]
		this.up = up || [0, 0, 1]
		this._endpoint = null
	}

	/**
	 * FK solve: angles → vertex positions.
	 * Traverses from base outward, computing each segment's world position
	 * from its angle and length in the chain's plane (forward/up), then
	 * placing vertices via placeSegment.
	 *
	 * @param {number[]} positions - mutable positions array
	 * @param {number[]} angles - per-segment angle (atan2(fwd, up) convention)
	 * @param {object} [options]
	 * @param {number[]} [options.base] - override chain base position
	 * @param {number[]} [options.forward] - override forward direction
	 * @param {number[]} [options.up] - override up direction
	 * @param {number[]} [options.widths] - per-segment halfWidth overrides
	 * @param {number[]} [options.heights] - per-segment halfHeight overrides
	 * @returns {number[]} endpoint [x, y, z]
	 */
	solve(positions, angles, options) {
		const base = options && options.base || this.base
		const fwd = options && options.forward || this.forward
		const upv = options && options.up || this.up
		let bx = base[0], by = base[1], bz = base[2]

		for (let i = 0; i < this.segments.length; i++) {
			const seg = this.segments[i]
			const angle = angles[i]
			const hw = options && options.widths ? options.widths[i] : seg.halfWidth

			const f = seg.length * Math.sin(angle)
			const u = seg.length * Math.cos(angle)
			const ex = bx + f * fwd[0] + u * upv[0]
			const ey = by + f * fwd[1] + u * upv[1]
			const ez = bz + f * fwd[2] + u * upv[2]

			this.placeSegment(positions, seg.verts, [bx, by, bz], [ex, ey, ez], hw, i)

			// Update halfHeight for recomputeDepth if override provided
			if (options && options.heights && options.heights[i] !== undefined) {
				seg.verts.halfH = options.heights[i]
			} else if (options && options.widths) {
				// Scale halfH proportionally to width change
				const scale = hw / seg.halfWidth
				seg.verts.halfH = seg.halfHeight * scale
			}

			bx = ex; by = ey; bz = ez
		}

		this._endpoint = [bx, by, bz]
		return this._endpoint
	}

	/**
	 * 2-bone analytical IK: given a target position, returns 2 angles.
	 * Projects the target into the chain's plane (forward/up), then uses
	 * law of cosines to find joint angles. Knee bends above the base→target line.
	 *
	 * @param {number[]} target - [x, y, z] target position
	 * @param {object} [options]
	 * @param {number[]} [options.base] - override chain base
	 * @param {number[]} [options.forward] - override forward direction
	 * @param {number[]} [options.up] - override up direction
	 * @returns {number[]} [upperAngle, lowerAngle]
	 */
	ik(target, options) {
		const base = options && options.base || this.base
		const fwd = options && options.forward || this.forward
		const upv = options && options.up || this.up
		const l0 = this.segments[0].length
		const l1 = this.segments[1].length

		// Delta from base to target
		const dx = target[0] - base[0]
		const dy = target[1] - base[1]
		const dz = target[2] - base[2]

		// Project onto chain plane
		const fwdDist = dx * fwd[0] + dy * fwd[1] + dz * fwd[2]
		const upDist = dx * upv[0] + dy * upv[1] + dz * upv[2]

		// Clamp to reachable range
		const rawD = Math.sqrt(fwdDist * fwdDist + upDist * upDist)
		const d = Math.min(rawD, l0 + l1 - 0.0001)

		// Base angle from chain root to target (atan2(fwd, up) matches solve convention)
		const baseAngle = Math.atan2(fwdDist, upDist)

		// Law of cosines: angle at base joint
		const cosAlpha = (l0 * l0 + d * d - l1 * l1) / (2 * l0 * d)
		const alpha = Math.acos(Math.max(-1, Math.min(1, cosAlpha)))
		const upperAngle = baseAngle - alpha

		// Law of cosines: angle at knee joint
		const cosKnee = (l0 * l0 + l1 * l1 - d * d) / (2 * l0 * l1)
		const kneeAngle = Math.acos(Math.max(-1, Math.min(1, cosKnee)))
		const lowerAngle = upperAngle + (Math.PI - kneeAngle)

		return [upperAngle, lowerAngle]
	}

	get endpoint() {
		return this._endpoint
	}

	/**
	 * Save mutable segment properties (halfWidth, halfHeight, halfH on verts).
	 * Called by AnimationWorkspace before each frame.
	 */
	saveProperties() {
		return this.segments.map(seg => ({
			halfWidth: seg.halfWidth,
			halfHeight: seg.halfHeight,
			halfH: seg.verts.halfH
		}))
	}

	/**
	 * Restore segment properties from saved state.
	 */
	restoreProperties(saved) {
		for (let i = 0; i < this.segments.length; i++) {
			this.segments[i].halfWidth = saved[i].halfWidth
			this.segments[i].halfHeight = saved[i].halfHeight
			this.segments[i].verts.halfH = saved[i].halfH
		}
	}
}

// ── AnimationFrame ──

export class AnimationFrame {
	/**
	 * @param {number[]} positions - cloned base positions (mutable)
	 * @param {Map<string, VertexGroup>} groups
	 * @param {Map<string, FKChain>} chains
	 */
	constructor(positions, groups, chains) {
		this.positions = positions
		this._groups = groups
		this._chains = chains
	}

	/**
	 * Translate all vertices in a group (including descendants) by (dx, dy, dz).
	 */
	translate(groupName, dx, dy, dz) {
		const group = this._groups.get(groupName)
		for (const idx of group.allIndices()) {
			this.positions[idx * 3] += dx
			this.positions[idx * 3 + 1] += dy
			this.positions[idx * 3 + 2] += dz
		}
	}

	/**
	 * Rotate all vertices in a group in the XZ plane around (pivotX=0, pivotZ).
	 * Includes tumbleLift and hitDrop vertical offsets (for death animation).
	 *
	 * @param {string} groupName
	 * @param {number} angle - rotation angle (radians)
	 * @param {number} pivotZ - Z pivot point
	 * @param {object} [options]
	 * @param {number} [options.tumbleLift] - vertical lift during rotation
	 * @param {number} [options.hitDrop] - vertical drop offset
	 */
	rotateXZ(groupName, angle, pivotZ, options) {
		const group = this._groups.get(groupName)
		const cosA = Math.cos(angle)
		const sinA = Math.sin(angle)
		const tumbleLift = options && options.tumbleLift || 0
		const hitDrop = options && options.hitDrop || 0

		for (const idx of group.allIndices()) {
			const bx = this.positions[idx * 3]
			const bz = this.positions[idx * 3 + 2]
			const dz = bz - pivotZ
			this.positions[idx * 3] = bx * cosA + dz * sinA
			this.positions[idx * 3 + 2] = pivotZ + (-bx * sinA + dz * cosA) + tumbleLift + hitDrop
		}
	}

	/**
	 * Rotate all vertices in a group in the YZ plane around (pivotY, pivotZ).
	 * Creates a pitch rotation (nose up/down for Z-up bodies).
	 *
	 * @param {string} groupName
	 * @param {number} angle - rotation angle (radians). Positive = nose up.
	 * @param {number} pivotY - Y pivot point
	 * @param {number} pivotZ - Z pivot point
	 */
	rotateYZ(groupName, angle, pivotY, pivotZ) {
		const group = this._groups.get(groupName)
		const cosA = Math.cos(angle)
		const sinA = Math.sin(angle)

		for (const idx of group.allIndices()) {
			const by = this.positions[idx * 3 + 1]
			const bz = this.positions[idx * 3 + 2]
			const dy = by - pivotY
			const dz = bz - pivotZ
			this.positions[idx * 3 + 1] = pivotY + dy * cosA - dz * sinA
			this.positions[idx * 3 + 2] = pivotZ + dy * sinA + dz * cosA
		}
	}

	/**
	 * Get an FK chain by name for calling .solve().
	 */
	chain(chainName) {
		return this._chains.get(chainName)
	}

	/**
	 * Get vertex position.
	 */
	getVertex(idx) {
		return [
			this.positions[idx * 3],
			this.positions[idx * 3 + 1],
			this.positions[idx * 3 + 2]
		]
	}

	/**
	 * Set vertex position (escape hatch for complex operations).
	 */
	setVertex(idx, x, y, z) {
		this.positions[idx * 3] = x
		this.positions[idx * 3 + 1] = y
		this.positions[idx * 3 + 2] = z
	}
}

// ── AnimationWorkspace ──

export class AnimationWorkspace {
	/**
	 * @param {GeometryBuilder} geo
	 * @param {Map<string, VertexGroup>} groups
	 * @param {Map<string, FKChain>} chains
	 * @param {object} [options]
	 * @param {Function} [options.recomputeDepthFn] - (positions) → void
	 */
	constructor(geo, groups, chains, options) {
		this.geo = geo
		this.groups = groups
		this.chains = chains
		this.basePositions = [...geo._positions]
		this.recomputeDepthFn = options && options.recomputeDepthFn
	}

	/**
	 * Generate morph targets for an animation.
	 *
	 * @param {string} name - animation name prefix (e.g. 'walk', 'idle')
	 * @param {number} frameCount - number of frames
	 * @param {Function} frameFn - (frame, t, frameIndex, frameCount) → void
	 */
	generate(name, frameCount, frameFn) {
		for (let f = 0; f < frameCount; f++) {
			const positions = [...this.basePositions]
			const frame = new AnimationFrame(positions, this.groups, this.chains)

			// Save chain properties (halfWidth, halfHeight) before frame fn
			const savedChains = new Map()
			for (const [chainName, chain] of this.chains) {
				savedChains.set(chainName, chain.saveProperties())
			}

			frameFn(frame, f / frameCount, f, frameCount)

			if (this.recomputeDepthFn) this.recomputeDepthFn(frame.positions)

			this.geo.addMorphTarget(frame.positions, `${name}_${f}`)

			// Restore chain properties for next frame
			for (const [chainName, chain] of this.chains) {
				chain.restoreProperties(savedChains.get(chainName))
			}
		}
	}
}

// ── RigGroup (JSX marker node) ──

export class RigGroup {
	constructor({ name, indices }) {
		this.name = name
		this.indices = indices || []
		this.children = []
	}

	add(child) {
		this.children.push(child)
	}
}

/**
 * Walk a RigGroup tree and produce a groups Map<string, VertexGroup>.
 *
 * @param {RigGroup} root - root RigGroup (from JSX)
 * @returns {Map<string, VertexGroup>}
 */
export function buildRig(root) {
	const groups = new Map()
	function walk(rg) {
		const children = rg.children.map(walk)
		const group = new VertexGroup(rg.name, rg.indices, children)
		groups.set(rg.name, group)
		return group
	}
	walk(root)
	return groups
}

// ── FrameAnimation (JSX marker node) ──

export class FrameAnimation {
	/**
	 * @param {object} config
	 * @param {string} config.name - animation name prefix
	 * @param {number} config.frames - number of frames
	 * @param {Function} config.fn - (frame, t, frameIndex) → void
	 */
	constructor({ name, frames, fn }) {
		this.name = name
		this.frames = frames
		this.fn = fn
	}
}
