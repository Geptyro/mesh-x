import { expect } from 'chai'
import { readFileSync, unlinkSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import GeometryBuilder from '../src/GeometryBuilder.js'
import box from '../src/primitives/box.js'
import Mesh from '../src/Mesh.js'
import Scene from '../src/Scene.js'
import writeGlb from '../src/writeGlb.js'
import { cullStaticCoincident } from '../src/build/cullCoincident.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT_PATH = join(__dirname, '_cull_output.glb')

function entry(geo, pos = [0, 0, 0], mat = null) {
	return { node: { geometry: geo }, resolvedPosition: pos, resolvedMatrix: mat }
}

function parseGlb(path) {
	const buf = readFileSync(path)
	const jsonLen = buf.readUInt32LE(12)
	return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8').trim())
}

function totalTris(gltf) {
	let t = 0
	for (const m of gltf.meshes) for (const p of m.primitives) t += gltf.accessors[p.indices].count / 3
	return t
}

describe('cullStaticCoincident', () => {
	it('drops the flush seam between two stacked boxes (one geometry)', () => {
		// Lower box z 0..2, upper box z 2..4, identical x/y extents → the lower
		// box top face and upper box bottom face share the exact same 4 corners,
		// wound opposite ways. Both are internal.
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 2 })
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 2, zTop: 4 })
		expect(geo._faces.length).to.equal(12)

		const e = entry(geo)
		const { geoByEntry, culledFaces } = cullStaticCoincident([e])
		expect(culledFaces).to.equal(2)
		expect(geoByEntry.get(e)._faces.length).to.equal(10)
	})

	it('matches despite opposite triangulation diagonals', () => {
		// box top face fans on diagonal v6-v3; a stacked box bottom face fans on
		// v4-v1 (the OTHER diagonal). Vertex-set keying must still pair them.
		const geo = new GeometryBuilder()
		box(geo, { yBack: -2, yFront: 3, hx: 1.5, zBot: 0, zTop: 1 })
		box(geo, { yBack: -2, yFront: 3, hx: 1.5, zBot: 1, zTop: 2 })
		expect(cullStaticCoincident([entry(geo)]).culledFaces).to.equal(2)
	})

	it('removes nothing from a lone box', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 2 })
		const { geoByEntry, culledFaces } = cullStaticCoincident([entry(geo)])
		expect(culledFaces).to.equal(0)
		expect(geoByEntry.size).to.equal(0)
	})

	it('matches coincident faces across separate entries in world space', () => {
		const lower = new GeometryBuilder()
		box(lower, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 2 })
		const upper = new GeometryBuilder()
		box(upper, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 2 })
		// upper offset +2 in Z (Z-up) → its world z spans 2..4, bottom flush at z=2.
		const eLo = entry(lower, [0, 0, 0])
		const eHi = entry(upper, [0, 0, 2])
		const { geoByEntry, culledFaces } = cullStaticCoincident([eLo, eHi])
		expect(culledFaces).to.equal(2)
		expect(geoByEntry.get(eLo)._faces.length).to.equal(5)
		expect(geoByEntry.get(eHi)._faces.length).to.equal(5)
	})

	it('keeps partially-overlapping faces (exact-only safety)', () => {
		// Wide base (hx 2) under a narrow block (hx 1): the touching faces share a
		// plane but NOT the same corners → never removed.
		const geo = new GeometryBuilder()
		box(geo, { yBack: -2, yFront: 2, hx: 2, zBot: 0, zTop: 1 })
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 1, zTop: 2 })
		expect(cullStaticCoincident([entry(geo)]).culledFaces).to.equal(0)
	})

	it('ignores non-finite (degenerate) faces without matching them', () => {
		// Two degenerate boxes (NaN coords) must not be treated as coincident.
		const a = new GeometryBuilder(); box(a, { hx: 0.2 })
		const b = new GeometryBuilder(); box(b, { hx: 0.2 })
		expect(cullStaticCoincident([entry(a), entry(b)]).culledFaces).to.equal(0)
	})
})

describe('writeGlb cullCoincident option', () => {
	afterEach(() => { if (existsSync(OUT_PATH)) unlinkSync(OUT_PATH) })

	it('reduces triangle count for stacked boxes, on by default', () => {
		const scene = new Scene({ name: 'Stack' })
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 2 })
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 2, zTop: 4 })
		scene.add(new Mesh({ name: 'Wall', geometry: geo, material: '#888888' }))

		const stats = writeGlb(scene, OUT_PATH)
		expect(stats.culledFaces).to.equal(2)
		// 12 faces → 24 tris, minus 2 seam faces (4 tris) → 20.
		expect(totalTris(parseGlb(OUT_PATH))).to.equal(20)
	})

	it('keeps all faces when disabled', () => {
		const scene = new Scene({ name: 'Stack' })
		const geo = new GeometryBuilder()
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 0, zTop: 2 })
		box(geo, { yBack: -1, yFront: 1, hx: 1, zBot: 2, zTop: 4 })
		scene.add(new Mesh({ name: 'Wall', geometry: geo, material: '#888888' }))

		const stats = writeGlb(scene, OUT_PATH, { cullCoincident: false, cullOccluded: false })
		expect(stats.culledFaces).to.equal(0)
		expect(totalTris(parseGlb(OUT_PATH))).to.equal(24)
	})
})
