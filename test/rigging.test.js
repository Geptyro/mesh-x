import { expect } from 'chai'
import { solveTwoBonePlanar, solveTwoBone3D } from '../src/rigging/ik.js'
import { FKChain } from '../src/frameAnimation.js'

describe('rigging / two-bone IK', () => {
	describe('solveTwoBonePlanar', () => {
		it('bends to a right angle for an equidistant in-reach target', () => {
			// Unit segments, target at (fwd=1, up=1): upper points straight up,
			// lower bends 90 deg toward forward.
			const [upper, lower] = solveTwoBonePlanar(1, 1, 1, 1)
			expect(upper).to.be.closeTo(0, 1e-9)
			expect(lower).to.be.closeTo(Math.PI / 2, 1e-9)
		})

		it('is nearly straight along up when the target is straight up at full reach', () => {
			// The reach epsilon (l0+l1-0.0001) leaves a tiny residual bend (~0.01 rad)
			// rather than a singular fully-straight pose.
			const [upper, lower] = solveTwoBonePlanar(1, 1, 0, 2)
			expect(upper).to.be.closeTo(0, 2e-2)
			expect(lower).to.be.closeTo(0, 2e-2)
		})

		it('clamps an out-of-reach target to a straight chain pointing at it', () => {
			// Beyond reach (d would be 10): both angles collapse toward the base angle
			// (within the reach-epsilon residual).
			const fwd = 6, up = 8 // direction (3,4) scaled, baseAngle = atan2(6,8)
			const [upper, lower] = solveTwoBonePlanar(1, 1, fwd, up)
			const baseAngle = Math.atan2(fwd, up)
			expect(upper).to.be.closeTo(baseAngle, 2e-2)
			expect(lower).to.be.closeTo(baseAngle, 2e-2)
		})
	})

	describe('solveTwoBone3D', () => {
		it('matches the planar solve for an in-plane target', () => {
			const base = [0, 0, 0]
			const forward = [1, 0, 0]
			const up = [0, 0, 1]
			const target = [1, 0, 1] // fwd=1, up=1
			const a3d = solveTwoBone3D({ base, target, forward, up, lengths: [1, 1] })
			const aPlanar = solveTwoBonePlanar(1, 1, 1, 1)
			expect(a3d[0]).to.be.closeTo(aPlanar[0], 1e-12)
			expect(a3d[1]).to.be.closeTo(aPlanar[1], 1e-12)
		})

		it('ignores the off-plane component (projects onto forward/up)', () => {
			const base = [0, 0, 0]
			const forward = [1, 0, 0]
			const up = [0, 0, 1]
			// y is the off-plane axis here; adding y must not change the result.
			const flat = solveTwoBone3D({ base, target: [1, 0, 1], forward, up, lengths: [1, 1] })
			const offplane = solveTwoBone3D({ base, target: [1, 5, 1], forward, up, lengths: [1, 1] })
			expect(offplane[0]).to.be.closeTo(flat[0], 1e-12)
			expect(offplane[1]).to.be.closeTo(flat[1], 1e-12)
		})
	})

	describe('FKChain.ik <-> solve round-trip', () => {
		function makeChain(forward, up) {
			return new FKChain({
				name: 'test',
				base: [0, 0, 0],
				segments: [
					{ length: 1, halfWidth: 0, halfHeight: 0, verts: {} },
					{ length: 1, halfWidth: 0, halfHeight: 0, verts: {} },
				],
				placeSegment: () => {}, // endpoint-only, no geometry needed
				forward,
				up,
			})
		}

		it('reaches an in-reach target (forward=X, up=Z plane)', () => {
			const chain = makeChain([1, 0, 0], [0, 0, 1])
			const target = [1, 0, 1]
			const angles = chain.ik(target)
			const endpoint = chain.solve([], angles)
			expect(endpoint[0]).to.be.closeTo(target[0], 1e-9)
			expect(endpoint[1]).to.be.closeTo(target[1], 1e-9)
			expect(endpoint[2]).to.be.closeTo(target[2], 1e-9)
		})

		it('reaches an offset in-reach target on a different plane (forward=Y, up=Z)', () => {
			const chain = makeChain([0, 1, 0], [0, 0, 1])
			const target = [0, 0.6, 1.2]
			const angles = chain.ik(target)
			const endpoint = chain.solve([], angles)
			expect(endpoint[0]).to.be.closeTo(target[0], 1e-9)
			expect(endpoint[1]).to.be.closeTo(target[1], 1e-9)
			expect(endpoint[2]).to.be.closeTo(target[2], 1e-9)
		})

		it('points straight at an out-of-reach target', () => {
			const chain = makeChain([1, 0, 0], [0, 0, 1])
			const target = [3, 0, 4] // distance 5, reach 2
			const angles = chain.ik(target)
			const endpoint = chain.solve([], angles)
			// Endpoint lies on the line toward the target at max reach (~2).
			const len = Math.hypot(endpoint[0], endpoint[2])
			expect(len).to.be.closeTo(2, 1e-3)
			// Same direction as the target.
			expect(endpoint[0] / len).to.be.closeTo(3 / 5, 1e-3)
			expect(endpoint[2] / len).to.be.closeTo(4 / 5, 1e-3)
		})
	})
})
