import { expect } from 'chai'
import { readFileSync, unlinkSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import GeometryBuilder from '../src/GeometryBuilder.js'
import box from '../src/primitives/box.js'
import extrude from '../src/primitives/extrude.js'
import Mesh from '../src/Mesh.js'
import Scene from '../src/Scene.js'
import Atlas from '../src/atlas.js'
import writeGlb from '../src/writeGlb.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ATLAS_DIR = join(__dirname, '..', '..', '..', 'game-assets', 'atlas')
const OUT_PATH = join(__dirname, '_test_output.glb')

describe('Atlas', () => {
	it('loads palette and computes swatch bounds', () => {
		const atlas = new Atlas(ATLAS_DIR)
		expect(atlas.cols).to.equal(8)
		expect(atlas.rows).to.equal(8)

		const [uMin, uMax, vMin, vMax] = atlas.swatchBounds('Dark_Metal')
		expect(uMin).to.be.above(0)
		expect(uMax).to.be.below(1 / 8 + 0.001)
		expect(uMin).to.be.below(uMax)
		expect(vMin).to.be.below(vMax)
	})

	it('computes swatch center UV', () => {
		const atlas = new Atlas(ATLAS_DIR)
		const [u, v] = atlas.swatchUV('Dark_Metal')
		// col=0, row=0 → u = 0.5/8 = 0.0625, v = 1 - 0.5/8 = 0.9375
		expect(u).to.be.closeTo(0.0625, 0.001)
		expect(v).to.be.closeTo(0.9375, 0.001)
	})
})

describe('writeGlb', () => {
	afterEach(() => {
		if (existsSync(OUT_PATH)) unlinkSync(OUT_PATH)
	})

	it('exports a single box mesh as valid GLB', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -0.1, yFront: 0.1, hx: 0.02, zTop: 0.05, zBot: -0.05 })

		const scene = new Scene({ name: 'TestScene' })
		scene.add(new Mesh({
			name: 'Receiver',
			geometry: geo,
			swatch: 'Body_Metal',
			uvMode: 'box',
		}))

		const result = writeGlb(scene, OUT_PATH, { atlasDir: ATLAS_DIR })
		expect(result.meshCount).to.equal(1)
		expect(result.byteLength).to.be.above(0)

		// Verify GLB header
		const buf = readFileSync(OUT_PATH)
		expect(buf.readUInt32LE(0)).to.equal(0x46546C67) // "glTF"
		expect(buf.readUInt32LE(4)).to.equal(2)           // version 2
		expect(buf.readUInt32LE(8)).to.equal(buf.length)  // total length

		// JSON chunk type
		expect(buf.readUInt32LE(16)).to.equal(0x4E4F534A) // "JSON"
	})

	it('exports multi-mesh scene', () => {
		const geo1 = new GeometryBuilder()
		box(geo1, { yBack: -0.1, yFront: 0.1, hx: 0.02, zTop: 0.05, zBot: -0.05 })

		const geo2 = new GeometryBuilder()
		box(geo2, { yBack: 0.1, yFront: 0.3, hx: 0.01, zTop: 0.02, zBot: -0.02 })

		const scene = new Scene({ name: 'MultiMesh' })
		scene.add(new Mesh({ name: 'Receiver', geometry: geo1, swatch: 'Body_Metal' }))
		scene.add(new Mesh({ name: 'Barrel', geometry: geo2, swatch: 'Dark_Metal' }))

		const result = writeGlb(scene, OUT_PATH, { atlasDir: ATLAS_DIR })
		expect(result.meshCount).to.equal(2)

		// Parse the JSON chunk to verify structure
		const buf = readFileSync(OUT_PATH)
		const jsonLen = buf.readUInt32LE(12)
		const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8').trim()
		const gltf = JSON.parse(jsonStr)

		expect(gltf.meshes).to.have.length(2)
		expect(gltf.nodes).to.have.length(2)
		expect(gltf.scenes[0].nodes).to.deep.equal([0, 1])
		expect(gltf.materials).to.have.length(1)
		expect(gltf.images).to.have.length(3)
		expect(gltf.textures).to.have.length(3)
	})

	it('exports extruded profile correctly', () => {
		const geo = new GeometryBuilder()
		extrude(geo, {
			profile: [[-0.1, -0.05], [-0.1, 0.03], [-0.08, 0.05], [0.08, 0.05], [0.1, 0.03], [0.1, -0.05]],
			hx: 0.02,
		})

		const scene = new Scene({ name: 'Extruded' })
		scene.add(new Mesh({ name: 'ExtrudedBox', geometry: geo, swatch: 'Medium_Metal' }))

		const result = writeGlb(scene, OUT_PATH, { atlasDir: ATLAS_DIR })
		expect(result.meshCount).to.equal(1)

		// Verify it's valid GLB
		const buf = readFileSync(OUT_PATH)
		expect(buf.readUInt32LE(0)).to.equal(0x46546C67)
	})

	it('handles point UV mode', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -0.1, yFront: 0.1, hx: 0.02, zTop: 0.05, zBot: -0.05 })

		const scene = new Scene({ name: 'PointUV' })
		scene.add(new Mesh({
			name: 'Rivet',
			geometry: geo,
			swatch: 'Rivet_Metal',
			uvMode: 'point',
		}))

		const result = writeGlb(scene, OUT_PATH, { atlasDir: ATLAS_DIR })
		expect(result.meshCount).to.equal(1)
	})
})
