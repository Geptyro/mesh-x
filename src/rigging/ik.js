/**
 * Inverse-kinematics solvers — pure math, no engine/render dependencies.
 *
 * These are the shared kernels for 2-bone (limb) IK. Both the build-time
 * animation baker (FKChain in frameAnimation.js) and runtime pose solvers
 * call into the same law-of-cosines math here, so there is a single source
 * of truth for "where does the knee/elbow go".
 *
 * Convention: angles use the atan2(forward, up) frame — 0 points straight
 * along `up`, +angle rotates toward `forward`. The mid joint (knee/elbow)
 * bends toward +forward of the base→target line.
 */

function clamp(v, lo, hi) {
	return Math.max(lo, Math.min(hi, v))
}

/**
 * 2-bone analytical IK in a plane (law of cosines).
 *
 * Given two segment lengths and a target expressed as (forward, up)
 * distances from the chain base, returns the two joint angles.
 * Targets beyond reach are clamped to a straight chain.
 *
 * @param {number} l0 - upper segment length (base→mid)
 * @param {number} l1 - lower segment length (mid→tip)
 * @param {number} fwd - target distance along the forward axis
 * @param {number} up - target distance along the up axis
 * @returns {[number, number]} [upperAngle, lowerAngle]
 */
export function solveTwoBonePlanar(l0, l1, fwd, up) {
	const rawD = Math.sqrt(fwd * fwd + up * up)
	const d = Math.min(rawD, l0 + l1 - 0.0001)

	// Base direction from chain root to target.
	const baseAngle = Math.atan2(fwd, up)

	// Angle at the base joint (between l0 and the base→target line).
	const cosAlpha = (l0 * l0 + d * d - l1 * l1) / (2 * l0 * d)
	const alpha = Math.acos(clamp(cosAlpha, -1, 1))
	const upperAngle = baseAngle - alpha

	// Interior angle at the mid joint, unfolded into a world angle.
	const cosKnee = (l0 * l0 + l1 * l1 - d * d) / (2 * l0 * l1)
	const kneeAngle = Math.acos(clamp(cosKnee, -1, 1))
	const lowerAngle = upperAngle + (Math.PI - kneeAngle)

	return [upperAngle, lowerAngle]
}

/**
 * 2-bone analytical IK for a 3D target. Projects the target into the
 * chain's plane (forward/up) about its base, then delegates to
 * solveTwoBonePlanar. Returns angles in the same atan2(forward, up) frame.
 *
 * @param {object} config
 * @param {number[]} config.base - [x, y, z] chain root position
 * @param {number[]} config.target - [x, y, z] target position
 * @param {number[]} config.forward - unit forward axis of the chain plane
 * @param {number[]} config.up - unit up axis of the chain plane
 * @param {number[]} config.lengths - [l0, l1] segment lengths
 * @returns {[number, number]} [upperAngle, lowerAngle]
 */
export function solveTwoBone3D({ base, target, forward, up, lengths }) {
	const dx = target[0] - base[0]
	const dy = target[1] - base[1]
	const dz = target[2] - base[2]

	const fwdDist = dx * forward[0] + dy * forward[1] + dz * forward[2]
	const upDist = dx * up[0] + dy * up[1] + dz * up[2]

	return solveTwoBonePlanar(lengths[0], lengths[1], fwdDist, upDist)
}
