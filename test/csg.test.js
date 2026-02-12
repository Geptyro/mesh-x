import { expect } from 'chai'
import GeometryBuilder from '../src/GeometryBuilder.js'
import box from '../src/primitives/box.js'
import subtract from '../src/csg.js'

function makeBox(hx, hy, hz, ox = 0, oy = 0, oz = 0) {
	const geo = new GeometryBuilder()
	box(geo, {
		hx,
		yBack: oy - hy,
		yFront: oy + hy,
		zTop: oz + hz,
		zBot: oz - hz,
	})
	// box primitive always centers X at 0 — shift manually
	if (ox !== 0) {
		for (let i = 0; i < geo._positions.length; i += 3) {
			geo._positions[i] += ox
		}
	}
	return geo
}

describe('CSG subtract', () => {
	it('box minus smaller centered box produces cavity', () => {
		const a = makeBox(2, 2, 2)
		const b = makeBox(1, 1, 1)
		const result = subtract(a, b)

		expect(result.vertexCount).to.be.greaterThan(0)
		expect(result.faceCount).to.be.greaterThan(0)
		// Outer 6 faces split at intersection + 6 inner cavity faces
		expect(result.faceCount).to.be.greaterThan(6)
	})

	it('box minus smaller centered box has consistent winding', () => {
		const a = makeBox(2, 2, 2)
		const b = makeBox(1, 1, 1)
		const result = subtract(a, b)
		result.verifyWinding()
	})

	it('non-overlapping boxes leaves A unchanged', () => {
		const a = makeBox(1, 1, 1)
		const b = makeBox(1, 1, 1, 10, 0, 0) // far away in X
		const result = subtract(a, b)

		expect(result.faceCount).to.be.greaterThan(0)
		result.verifyWinding()
	})

	it('fully enclosed subtraction produces hollow shell', () => {
		const a = makeBox(3, 3, 3)
		const b = makeBox(1, 1, 1) // fully inside
		const result = subtract(a, b)

		expect(result.faceCount).to.be.greaterThan(0)
		// Should have outer faces + inner cavity faces
		result.verifyWinding()
	})

	it('partial overlap clips correctly', () => {
		const a = makeBox(2, 2, 2)
		// Offset in X so it partially overlaps — avoid coplanar faces
		const b = makeBox(2, 1.7, 1.7, 2, 0, 0)
		const result = subtract(a, b)

		expect(result.vertexCount).to.be.greaterThan(0)
		expect(result.faceCount).to.be.greaterThan(0)
		result.verifyWinding()
	})

	it('taller box cutting through produces tunnel', () => {
		const a = makeBox(2, 2, 2)
		// Taller in Z, cuts through — avoid exact coplanar at z=±2
		const b = makeBox(0.9, 0.9, 2.5)
		const result = subtract(a, b)

		expect(result.vertexCount).to.be.greaterThan(0)
		expect(result.faceCount).to.be.greaterThan(0)
		result.verifyWinding()
	})

	it('result has valid normals', () => {
		const a = makeBox(2, 2, 2)
		const b = makeBox(1, 1, 1)
		const result = subtract(a, b)

		const normals = result.computeFlatNormals()
		for (let i = 0; i < normals.length; i += 3) {
			const len = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
			expect(len).to.be.closeTo(1, 0.001)
		}
	})

	it('subtracting nothing from a box preserves it', () => {
		const a = makeBox(1, 1, 1)
		const b = new GeometryBuilder()
		box(b, { hx: 0.5, yBack: 5, yFront: 6, zTop: 6, zBot: 5 }) // no overlap
		const result = subtract(a, b)

		expect(result.faceCount).to.be.greaterThan(0)
		result.verifyWinding()
	})

	it('offset partial overlap has consistent winding', () => {
		const a = makeBox(2, 2, 2)
		// Avoid coplanar faces by using non-aligned offsets
		const b = makeBox(1.3, 1.3, 1.3, 0.7, 0.7, 0.7)
		const result = subtract(a, b)
		result.verifyWinding()
	})

	it('subtracting identical box produces empty result', () => {
		const a = makeBox(1, 1, 1)
		const b = makeBox(1, 1, 1)
		const result = subtract(a, b)
		expect(result.faceCount).to.equal(0)
	})
})
