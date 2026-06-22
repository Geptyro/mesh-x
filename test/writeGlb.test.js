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
// Self-contained fixture palette (no dependency on any consumer project).
const ATLAS_DIR = join(__dirname, 'fixtures', 'atlas')
const OUT_PATH = join(__dirname, '_test_output.glb')

function parseGlb(path) {
	const buf = readFileSync(path)
	const jsonLen = buf.readUInt32LE(12)
	return { buf, gltf: JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8').trim()) }
}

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

// Color mode (no atlas) is the default, dependency-free export path.
describe('writeGlb (color mode)', () => {
	afterEach(() => {
		if (existsSync(OUT_PATH)) unlinkSync(OUT_PATH)
	})

	it('exports a single box mesh as valid GLB', () => {
		const geo = new GeometryBuilder()
		box(geo, { yBack: -0.1, yFront: 0.1, hx: 0.02, zTop: 0.05, zBot: -0.05 })

		const scene = new Scene({ name: 'TestScene' })
		scene.add(new Mesh({ name: 'Receiver', geometry: geo, material: '#888888', uvMode: 'box' }))

		const result = writeGlb(scene, OUT_PATH)
		expect(result.meshCount).to.equal(1)
		expect(result.byteLength).to.be.above(0)

		const buf = readFileSync(OUT_PATH)
		expect(buf.readUInt32LE(0)).to.equal(0x46546C67) // "glTF"
		expect(buf.readUInt32LE(4)).to.equal(2)           // version 2
		expect(buf.readUInt32LE(8)).to.equal(buf.length)  // total length
		expect(buf.readUInt32LE(16)).to.equal(0x4E4F534A) // "JSON"
	})

	it('emits one material per distinct color, no textures', () => {
		const geo1 = new GeometryBuilder()
		box(geo1, { yBack: -0.1, yFront: 0.1, hx: 0.02, zTop: 0.05, zBot: -0.05 })
		const geo2 = new GeometryBuilder()
		box(geo2, { yBack: 0.1, yFront: 0.3, hx: 0.01, zTop: 0.02, zBot: -0.02 })

		const scene = new Scene({ name: 'MultiMesh' })
		scene.add(new Mesh({ name: 'A', geometry: geo1, material: '#ff0000' }))
		scene.add(new Mesh({ name: 'B', geometry: geo2, material: '#00ff00' }))

		writeGlb(scene, OUT_PATH)
		const { gltf } = parseGlb(OUT_PATH)

		// Two colors → two materials, no atlas textures.
		expect(gltf.materials).to.have.length(2)
		expect(gltf.images || []).to.have.length(0)
		expect(gltf.textures || []).to.have.length(0)
		expect(gltf.materials[0].pbrMetallicRoughness.baseColorFactor).to.deep.equal([1, 0, 0, 1])
		expect(gltf.materials[1].pbrMetallicRoughness.baseColorFactor).to.deep.equal([0, 1, 0, 1])
	})

	it('merges same-color meshes into one primitive', () => {
		const scene = new Scene({ name: 'Merge' })
		for (const x of [-1, 0, 1]) {
			const geo = new GeometryBuilder()
			box(geo, { hx: 0.2, hy: 0.2, hz: 0.2 })
			scene.add(new Mesh({ name: 'b', geometry: geo, material: '#3366ff', position: [x, 0, 0] }))
		}
		writeGlb(scene, OUT_PATH)
		const { gltf } = parseGlb(OUT_PATH)
		// 3 meshes, 1 color → 1 merged primitive, 1 material.
		expect(gltf.materials).to.have.length(1)
		expect(gltf.meshes).to.have.length(1)
	})

	it('supports full PBR material objects', () => {
		const geo = new GeometryBuilder()
		box(geo, { hx: 0.3, hy: 0.3, hz: 0.3 })
		const scene = new Scene({ name: 'PBR' })
		scene.add(new Mesh({ name: 'm', geometry: geo, material: { color: '#ffaa00', metalness: 0.6, roughness: 0.3 } }))

		writeGlb(scene, OUT_PATH)
		const { gltf } = parseGlb(OUT_PATH)
		const pbr = gltf.materials[0].pbrMetallicRoughness
		expect(pbr.metallicFactor).to.equal(0.6)
		expect(pbr.roughnessFactor).to.equal(0.3)
	})

	it('exports extruded profile correctly', () => {
		const geo = new GeometryBuilder()
		extrude(geo, {
			profile: [[-0.1, -0.05], [-0.1, 0.03], [-0.08, 0.05], [0.08, 0.05], [0.1, 0.03], [0.1, -0.05]],
			hx: 0.02,
		})
		const scene = new Scene({ name: 'Extruded' })
		scene.add(new Mesh({ name: 'ExtrudedBox', geometry: geo, material: '#777777' }))

		const result = writeGlb(scene, OUT_PATH)
		expect(result.meshCount).to.equal(1)
		const buf = readFileSync(OUT_PATH)
		expect(buf.readUInt32LE(0)).to.equal(0x46546C67)
	})
})

// Atlas mode still works when an atlasDir is provided (the optimization tier).
describe('writeGlb (atlas mode)', () => {
	afterEach(() => {
		if (existsSync(OUT_PATH)) unlinkSync(OUT_PATH)
	})

	it('uses a single shared atlas material', () => {
		const geo1 = new GeometryBuilder()
		box(geo1, { hx: 0.2, hy: 0.2, hz: 0.2 })
		const geo2 = new GeometryBuilder()
		box(geo2, { hx: 0.1, hy: 0.1, hz: 0.1 })

		const scene = new Scene({ name: 'Atlas' })
		scene.add(new Mesh({ name: 'A', geometry: geo1, swatch: 'Body_Metal' }))
		scene.add(new Mesh({ name: 'B', geometry: geo2, swatch: 'Dark_Metal' }))

		// embedTextures:false — fixture has the palette but no PNGs.
		writeGlb(scene, OUT_PATH, { atlasDir: ATLAS_DIR, embedTextures: false })
		const { gltf } = parseGlb(OUT_PATH)

		// Atlas mode merges everything → one shared material.
		expect(gltf.materials).to.have.length(1)
		expect(gltf.materials[0].name).to.equal('Atlas_Material')
	})
})
