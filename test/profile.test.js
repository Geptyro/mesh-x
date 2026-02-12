import { expect } from 'chai'
import GeometryBuilder from '../src/GeometryBuilder.js'
import Mesh from '../src/Mesh.js'
import Group from '../src/Group.js'
import box from '../src/primitives/box.js'
import projectProfile from '../src/profile.js'

describe('projectProfile', () => {
	it('returns convex hull of a box projected along X', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 0.5, zTop: 2, zBot: 0 })
		const mesh = new Mesh({ name: 'Box', geometry: geo, swatch: 'Test' })

		const hull = projectProfile(mesh, 'x')

		// Box in YZ: y=[-1,1], z=[0,2] → rectangle hull has 4 points
		expect(hull).to.have.length(4)

		// All hull points should be on the rectangle boundary
		for (const [y, z] of hull) {
			expect(y).to.be.within(-1, 1)
			expect(z).to.be.within(0, 2)
		}

		// Hull should span the full extent
		const ys = hull.map(p => p[0])
		const zs = hull.map(p => p[1])
		expect(Math.min(...ys)).to.be.closeTo(-1, 0.001)
		expect(Math.max(...ys)).to.be.closeTo(1, 0.001)
		expect(Math.min(...zs)).to.be.closeTo(0, 0.001)
		expect(Math.max(...zs)).to.be.closeTo(2, 0.001)
	})

	it('accumulates position offsets through groups', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: -1 })
		const mesh = new Mesh({ name: 'Box', geometry: geo, swatch: 'Test', position: [0, 0, 5] })

		const group = new Group({ name: 'G', position: [0, 10, 0] })
		group.add(mesh)

		const hull = projectProfile(group, 'x')

		// Box was y=[-1,1] z=[-1,1], group offset y+10, mesh offset z+5
		const ys = hull.map(p => p[0])
		const zs = hull.map(p => p[1])
		expect(Math.min(...ys)).to.be.closeTo(9, 0.001)
		expect(Math.max(...ys)).to.be.closeTo(11, 0.001)
		expect(Math.min(...zs)).to.be.closeTo(4, 0.001)
		expect(Math.max(...zs)).to.be.closeTo(6, 0.001)
	})

	it('merges vertices from multiple meshes', () => {
		const geo1 = new GeometryBuilder()
		box(geo1, { yBack: -2, yFront: 0, hx: 0.5, zTop: 1, zBot: 0 })
		const mesh1 = new Mesh({ name: 'A', geometry: geo1, swatch: 'Test' })

		const geo2 = new GeometryBuilder()
		box(geo2, { yBack: 0, yFront: 2, hx: 0.5, zTop: 1, zBot: 0 })
		const mesh2 = new Mesh({ name: 'B', geometry: geo2, swatch: 'Test' })

		const group = new Group({ name: 'Root' })
		group.add(mesh1)
		group.add(mesh2)

		const hull = projectProfile(group, 'x')

		const ys = hull.map(p => p[0])
		expect(Math.min(...ys)).to.be.closeTo(-2, 0.001)
		expect(Math.max(...ys)).to.be.closeTo(2, 0.001)
	})

	it('projects along Y axis', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 2, zTop: 3, zBot: 0 })
		const mesh = new Mesh({ name: 'Box', geometry: geo, swatch: 'Test' })

		// Project along Y → profile in [x, z]
		const hull = projectProfile(mesh, 'y')

		const xs = hull.map(p => p[0])
		const zs = hull.map(p => p[1])
		expect(Math.min(...xs)).to.be.closeTo(-2, 0.001)
		expect(Math.max(...xs)).to.be.closeTo(2, 0.001)
		expect(Math.min(...zs)).to.be.closeTo(0, 0.001)
		expect(Math.max(...zs)).to.be.closeTo(3, 0.001)
	})

	it('returns CCW-ordered hull', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 0.5, zTop: 1, zBot: -1 })
		const mesh = new Mesh({ name: 'Box', geometry: geo, swatch: 'Test' })

		const hull = projectProfile(mesh, 'x')

		// Verify CCW by checking signed area > 0
		let signedArea = 0
		for (let i = 0; i < hull.length; i++) {
			const j = (i + 1) % hull.length
			signedArea += hull[i][0] * hull[j][1] - hull[j][0] * hull[i][1]
		}
		expect(signedArea).to.be.greaterThan(0)
	})
})
