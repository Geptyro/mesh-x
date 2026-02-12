import { expect } from 'chai'
import GeometryBuilder from '../src/GeometryBuilder.js'
import hollowBox from '../src/primitives/hollowBox.js'
import cylinder from '../src/primitives/cylinder.js'
import frame from '../src/primitives/frame.js'

describe('hollowBox primitive', () => {
	it('builds with 16 verts and 14 faces', () => {
		const geo = new GeometryBuilder()
		const result = hollowBox(geo, {
			centerX: 0, centerY: 0, hx: 0.5, hy: 0.3,
			zTop: 1, zBot: 0, wall: 0.05,
		})
		expect(geo.vertexCount).to.equal(16) // 8 outer + 8 inner
		// 5 outer + 5 inner + 4 rim = 14
		expect(geo.faceCount).to.equal(14)
		expect(result.outer).to.have.length(8)
		expect(result.inner).to.have.length(8)
	})

	it('has consistent winding', () => {
		const geo = new GeometryBuilder()
		hollowBox(geo, {
			centerX: 0, centerY: 0, hx: 0.5, hy: 0.3,
			zTop: 1, zBot: 0, wall: 0.05,
		})
		geo.verifyWinding()
	})

	it('produces valid normals', () => {
		const geo = new GeometryBuilder()
		hollowBox(geo, {
			centerX: 0, centerY: 0, hx: 0.5, hy: 0.3,
			zTop: 1, zBot: 0, wall: 0.05,
		})
		const normals = geo.computeFlatNormals()
		for (let i = 0; i < normals.length; i += 3) {
			const len = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
			expect(len).to.be.closeTo(1, 0.001)
		}
	})
})

describe('cylinder primitive', () => {
	it('builds with correct counts for segs=8', () => {
		const geo = new GeometryBuilder()
		const result = cylinder(geo, {
			x: 0, y: 0, z: 0, sideSign: 1,
			radius: 0.05, height: 0.02, segs: 8,
		})
		// 8 back ring + 8 front ring + 1 center = 17
		expect(geo.vertexCount).to.equal(17)
		// 8 side + 1 back cap + 8 front fan tris = 17
		expect(geo.faceCount).to.equal(17)
		expect(result.backRing).to.have.length(8)
		expect(result.frontRing).to.have.length(8)
		expect(result.center).to.be.a('number')
	})

	it('has consistent winding (sideSign +1)', () => {
		const geo = new GeometryBuilder()
		cylinder(geo, {
			x: 0, y: 0, z: 0, sideSign: 1,
			radius: 0.05, height: 0.02, segs: 8,
		})
		geo.verifyWinding()
	})

	it('has consistent winding (sideSign -1)', () => {
		const geo = new GeometryBuilder()
		cylinder(geo, {
			x: 0.5, y: 0.1, z: 0.2, sideSign: -1,
			radius: 0.03, height: 0.01, segs: 6,
		})
		geo.verifyWinding()
	})

	it('handles negative sideSign', () => {
		const geo = new GeometryBuilder()
		cylinder(geo, {
			x: 0.5, y: 0.1, z: 0.2, sideSign: -1,
			radius: 0.03, height: 0.01, segs: 6,
		})
		expect(geo.vertexCount).to.equal(13) // 6+6+1
		expect(geo.faceCount).to.equal(13)   // 6+1+6
	})
})

describe('frame primitive', () => {
	it('builds with 16 verts and 12 faces', () => {
		const geo = new GeometryBuilder()
		const result = frame(geo, {
			positionX: -0.02, centerY: 0, centerZ: 0.3,
			innerHY: 0.03, innerHZ: 0.02,
			frameWidth: 0.005, frameDepth: 0.003,
		})
		expect(geo.vertexCount).to.equal(16) // 8 front + 8 back
		// 4 front frame + 4 outer sides + 4 inner sides = 12
		expect(geo.faceCount).to.equal(12)
		expect(result.front).to.have.length(8)
		expect(result.back).to.have.length(8)
	})

	it('has consistent winding', () => {
		const geo = new GeometryBuilder()
		frame(geo, {
			positionX: -0.02, centerY: 0, centerZ: 0.3,
			innerHY: 0.03, innerHZ: 0.02,
			frameWidth: 0.005, frameDepth: 0.003,
		})
		geo.verifyWinding()
	})

	it('produces valid normals', () => {
		const geo = new GeometryBuilder()
		frame(geo, {
			positionX: 0, centerY: 0, centerZ: 0,
			innerHY: 0.1, innerHZ: 0.1,
			frameWidth: 0.02, frameDepth: 0.01,
		})
		const normals = geo.computeFlatNormals()
		for (let i = 0; i < normals.length; i += 3) {
			const len = Math.sqrt(normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2)
			expect(len).to.be.closeTo(1, 0.001)
		}
	})
})
