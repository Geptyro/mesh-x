import { expect } from 'chai'
import GeometryBuilder from '../src/GeometryBuilder.js'
import box from '../src/primitives/box.js'
import extrude from '../src/primitives/extrude.js'

describe('GeometryBuilder', () => {
	it('tracks vertices and faces', () => {
		const geo = new GeometryBuilder()
		const v0 = geo.addVertex(0, 0, 0)
		const v1 = geo.addVertex(1, 0, 0)
		const v2 = geo.addVertex(1, 1, 0)

		expect(v0).to.equal(0)
		expect(v1).to.equal(1)
		expect(v2).to.equal(2)
		expect(geo.vertexCount).to.equal(3)

		geo.addFace([v0, v1, v2])
		expect(geo.faceCount).to.equal(1)
	})

	it('retrieves vertex positions', () => {
		const geo = new GeometryBuilder()
		geo.addVertex(3, 5, 7)
		expect(geo.getVertex(0)).to.deep.equal([3, 5, 7])
	})

	it('triangulates quads into two triangles', () => {
		const geo = new GeometryBuilder()
		geo.addVertex(0, 0, 0) // 0
		geo.addVertex(1, 0, 0) // 1
		geo.addVertex(1, 1, 0) // 2
		geo.addVertex(0, 1, 0) // 3
		geo.addFace([0, 1, 2, 3])

		const tris = geo.triangulate()
		expect(tris.length).to.equal(6) // 2 triangles * 3 indices
		expect(tris).to.deep.equal([0, 1, 2, 0, 2, 3])
	})

	it('computes flat normals', () => {
		const geo = new GeometryBuilder()
		// A triangle in the XY plane
		geo.addVertex(0, 0, 0)
		geo.addVertex(1, 0, 0)
		geo.addVertex(0, 1, 0)
		geo.addFace([0, 1, 2])

		const normals = geo.computeFlatNormals()
		expect(normals.length).to.equal(9) // 3 verts * 3 components
		// Normal should point in +Z
		expect(normals[0]).to.equal(0)
		expect(normals[1]).to.equal(0)
		expect(normals[2]).to.be.closeTo(1, 0.001)
	})

	it('computes bounding box', () => {
		const geo = new GeometryBuilder()
		geo.addVertex(-1, -2, -3)
		geo.addVertex(4, 5, 6)
		const bbox = geo.computeBBox()
		expect(bbox.min).to.deep.equal([-1, -2, -3])
		expect(bbox.max).to.deep.equal([4, 5, 6])
		expect(bbox.size).to.deep.equal([5, 7, 9])
	})
})

describe('verifyWinding', () => {
	it('passes for a consistent closed box', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: 0 })
		geo.verifyWinding() // should not throw
	})

	it('detects flipped face', () => {
		const geo = new GeometryBuilder()
		// Two triangles sharing an edge, wound the same direction
		geo.addVertex(0, 0, 0) // 0
		geo.addVertex(1, 0, 0) // 1
		geo.addVertex(0.5, 1, 0) // 2
		geo.addVertex(0.5, -1, 0) // 3

		geo.addFace([0, 1, 2]) // CCW
		geo.addFace([0, 1, 3]) // same direction on shared edge 0→1 = inconsistent

		expect(() => geo.verifyWinding()).to.throw('Inconsistent winding')
	})

	it('passes for consistent adjacent triangles', () => {
		const geo = new GeometryBuilder()
		geo.addVertex(0, 0, 0) // 0
		geo.addVertex(1, 0, 0) // 1
		geo.addVertex(0.5, 1, 0) // 2
		geo.addVertex(0.5, -1, 0) // 3

		geo.addFace([0, 1, 2]) // CCW
		geo.addFace([1, 0, 3]) // opposite direction on shared edge = consistent

		geo.verifyWinding() // should not throw
	})

	it('detects inside-out closed mesh', () => {
		const geo = new GeometryBuilder()
		const v = [
			geo.addVertex(0, 0, 0), // 0
			geo.addVertex(1, 0, 0), // 1
			geo.addVertex(1, 1, 0), // 2
			geo.addVertex(0, 1, 0), // 3
			geo.addVertex(0, 0, 1), // 4
			geo.addVertex(1, 0, 1), // 5
			geo.addVertex(1, 1, 1), // 6
			geo.addVertex(0, 1, 1), // 7
		]
		// Correct outward faces reversed → all normals point inward
		geo.addFace([v[1], v[2], v[3], v[0]]) // z=0 reversed
		geo.addFace([v[7], v[6], v[5], v[4]]) // z=1 reversed
		geo.addFace([v[6], v[7], v[3], v[2]]) // y=1 reversed
		geo.addFace([v[4], v[5], v[1], v[0]]) // y=0 reversed
		geo.addFace([v[3], v[7], v[4], v[0]]) // x=0 reversed
		geo.addFace([v[5], v[6], v[2], v[1]]) // x=1 reversed

		expect(() => geo.verifyWinding()).to.throw('inside-out')
	})
})

describe('computeAutoSmoothNormals', () => {
	it('smooths across shallow-angle edges', () => {
		const geo = new GeometryBuilder()
		// Two triangles sharing edge V0-V1, gentle ~11° dihedral
		geo.addVertex(0, 0, 0)      // 0 — shared
		geo.addVertex(1, 0, 0)      // 1 — shared
		geo.addVertex(0.5, -1, 0)   // 2 — face 1 only (flat in XY)
		geo.addVertex(0.5, 1, 0.2)  // 3 — face 2 only (slight tilt)

		geo.addFace([0, 2, 1]) // face 1: normal ≈ +Z
		geo.addFace([1, 3, 0]) // face 2: normal ≈ (0, -0.196, 0.981)

		// Face normals are ~11° apart → should smooth with 90° threshold
		const normals = geo.computeAutoSmoothNormals(Math.PI / 2)

		// Vertex 2 (non-shared, face 1 only) should keep flat normal = +Z
		expect(normals[3]).to.be.closeTo(0, 0.001)     // nx
		expect(normals[4]).to.be.closeTo(0, 0.001)     // ny
		expect(normals[5]).to.be.closeTo(1, 0.001)     // nz

		// Vertex 0 (shared) should have averaged normal — still close to +Z
		// but with slight -Y tilt from face 2
		expect(normals[0]).to.be.closeTo(0, 0.001)     // nx
		expect(normals[2]).to.be.above(0.99)            // nz still ~1
		expect(normals[1]).to.be.below(0)               // ny slightly negative from averaging
	})

	it('keeps sharp edges with tight threshold', () => {
		const geo = new GeometryBuilder()
		// Two triangles at 90°: one horizontal (normal +Z), one vertical (normal -Y)
		geo.addVertex(0, 0, 0)   // 0 — shared
		geo.addVertex(1, 0, 0)   // 1 — shared
		geo.addVertex(0.5, 1, 0) // 2 — horizontal face
		geo.addVertex(0.5, 0, 1) // 3 — vertical face

		geo.addFace([0, 1, 2])   // normal +Z
		geo.addFace([0, 3, 1])   // normal -Y

		// With 45° threshold: should NOT smooth across the 90° edge
		const normals = geo.computeAutoSmoothNormals(Math.PI / 4)
		// Vertex 0 in first triangle should have flat normal (+Z)
		expect(normals[0]).to.be.closeTo(0, 0.001)
		expect(normals[1]).to.be.closeTo(0, 0.001)
		expect(normals[2]).to.be.closeTo(1, 0.001)
	})
})

describe('box primitive', () => {
	it('builds a plain box with 8 verts and 6 faces', () => {
		const geo = new GeometryBuilder()
		const result = box(geo, {
			yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: 0
		})
		expect(geo.vertexCount).to.equal(8)
		expect(geo.faceCount).to.equal(6)
		expect(result.left).to.have.length(4)
		expect(result.right).to.have.length(4)
	})

	it('has consistent winding (plain)', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: 0 })
		geo.verifyWinding()
	})

	it('produces valid triangulation', () => {
		const geo = new GeometryBuilder()
		box(geo, {
			yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: 0
		})
		const tris = geo.triangulate()
		// 6 quad faces → 12 triangles → 36 indices
		expect(tris.length).to.equal(36)
		// All indices should be valid
		for (const idx of tris) {
			expect(idx).to.be.at.least(0)
			expect(idx).to.be.below(8)
		}
	})

	it('produces valid normals', () => {
		const geo = new GeometryBuilder()
		box(geo, {
			yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: 0
		})
		const normals = geo.computeFlatNormals()
		for (let i = 0; i < normals.length; i += 3) {
			const len = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
			expect(len).to.be.closeTo(1, 0.001)
		}
	})
})

describe('extrude primitive', () => {
	it('builds correct vert/face counts for a square profile', () => {
		const geo = new GeometryBuilder()
		const profile = [[0, 0], [1, 0], [1, 1], [0, 1]]
		const result = extrude(geo, { profile, hx: 0.5 })

		// 4 left ring + 4 right ring + 2 centers = 10
		expect(geo.vertexCount).to.equal(10)
		// 4 left cap tris + 4 right cap tris + 4 side quads = 12
		expect(geo.faceCount).to.equal(12)
		expect(result.left).to.have.length(4)
		expect(result.right).to.have.length(4)
	})

	it('has consistent winding (square profile)', () => {
		const geo = new GeometryBuilder()
		const profile = [[0, 0], [1, 0], [1, 1], [0, 1]]
		extrude(geo, { profile, hx: 0.5 })
		geo.verifyWinding()
	})

	it('has consistent winding (hull-like profile)', () => {
		const geo = new GeometryBuilder()
		const profile = [
			[-3.5, 0.3],
			[-3.5, 1.1],
			[-2.5, 2.1],
			[3.4, 2.1],
			[4.3, 1.2],
			[4.3, 0.9],
			[3.7, 0.3],
		]
		extrude(geo, { profile, hx: 1.5 })
		geo.verifyWinding()
	})

	it('auto-corrects CW profile to outward normals', () => {
		const geo = new GeometryBuilder()
		// CW square profile (reversed from CCW)
		const profile = [[0, 0], [0, 1], [1, 1], [1, 0]]
		extrude(geo, { profile, hx: 0.5 })
		geo.verifyWinding() // should pass — extrude auto-flipped to CCW
	})

	it('produces valid normals', () => {
		const geo = new GeometryBuilder()
		const profile = [[0, 0], [1, 0], [1, 1], [0, 1]]
		extrude(geo, { profile, hx: 0.5 })
		const normals = geo.computeFlatNormals()
		for (let i = 0; i < normals.length; i += 3) {
			const len = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
			expect(len).to.be.closeTo(1, 0.001)
		}
	})
})
