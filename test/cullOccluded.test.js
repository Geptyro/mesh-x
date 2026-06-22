import { expect } from 'chai'
import GeometryBuilder from '../src/GeometryBuilder.js'
import box from '../src/primitives/box.js'
import { occludedDead } from '../src/build/cullOccluded.js'
import { cullStaticHidden } from '../src/build/cullHidden.js'

function entry(geo, pos = [0, 0, 0], extra = {}) {
	return { node: { geometry: geo, ...extra }, resolvedPosition: pos, resolvedMatrix: null }
}

function boxGeo(o) {
	const geo = new GeometryBuilder()
	box(geo, o)
	return geo
}

describe('occludedDead (raycast)', () => {
	it('keeps every face of a lone box (all exposed)', () => {
		const geo = boxGeo({ yBack: -1, yFront: 1, hx: 1, zBot: -1, zTop: 1 })
		expect(occludedDead([entry(geo)]).occludedFaces).to.equal(0)
	})

	it('buries a small box fully enclosed inside a bigger solid box', () => {
		const inner = boxGeo({ yBack: -1, yFront: 1, hx: 1, zBot: -1, zTop: 1 })
		const outer = boxGeo({ yBack: -3, yFront: 3, hx: 3, zBot: -3, zTop: 3 })
		const { deadByEntry, occludedFaces } = occludedDead([entry(inner), entry(outer)])
		expect(occludedFaces).to.equal(6)         // all 6 inner faces unreachable
		expect(deadByEntry.get(0).size).to.equal(6) // entry 0 = inner
		expect(deadByEntry.has(1)).to.equal(false)  // outer fully visible
	})

	it('does not bury faces of a mesh opted out with cullHidden:false', () => {
		const inner = boxGeo({ yBack: -1, yFront: 1, hx: 1, zBot: -1, zTop: 1 })
		const outer = boxGeo({ yBack: -3, yFront: 3, hx: 3, zBot: -3, zTop: 3 })
		const r = cullStaticHidden(
			[entry(inner, [0, 0, 0], { cullHidden: false }), entry(outer)],
			{ coincident: false },
		)
		expect(r.occludedFaces).to.equal(0)
	})

	it('keeps an enclosed box if rays can escape (open shell)', () => {
		// Only a plate above the inner box — open on every other side, so rays from
		// the inner faces reach open space.
		const inner = boxGeo({ yBack: -1, yFront: 1, hx: 1, zBot: -1, zTop: 1 })
		const plate = boxGeo({ yBack: -3, yFront: 3, hx: 3, zBot: 2, zTop: 2.4 })
		expect(occludedDead([entry(inner), entry(plate)]).occludedFaces).to.equal(0)
	})
})

describe('cullStaticHidden composition', () => {
	it('reports coincident and occluded faces separately', () => {
		// Two stacked boxes (one coincident seam) fully enclosed in a big box: the
		// seam is coincident; the remaining 10 inner faces are buried.
		const inner = new GeometryBuilder()
		box(inner, { yBack: -1, yFront: 1, hx: 1, zBot: -1, zTop: 0 })
		box(inner, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 1 })
		const outer = boxGeo({ yBack: -3, yFront: 3, hx: 3, zBot: -3, zTop: 3 })

		const eInner = entry(inner)
		const eOuter = entry(outer)
		const r = cullStaticHidden([eInner, eOuter])
		expect(r.coincidentFaces).to.equal(2)
		expect(r.occludedFaces).to.equal(10)
		expect(r.culledFaces).to.equal(12)
		expect(r.geoByEntry.has(eOuter)).to.equal(false) // outer untouched
		expect(r.geoByEntry.get(eInner)._faces.length).to.equal(0) // all inner gone
	})
})
