import Node from './Node.js'

/**
 * Mesh node — geometry plus a material reference.
 *
 * A mesh's surface appearance is specified one of two ways:
 *
 *   1. `material` — standalone PBR (industry-standard shape, mirrors three.js
 *      MeshStandardMaterial / glTF pbrMetallicRoughness). Pass a hex/CSS color
 *      string as shorthand, or an object:
 *        new Mesh({ material: '#ff8800' })
 *        new Mesh({ material: { color: '#ff8800', metalness: 0.2, roughness: 0.8 } })
 *      Used when exporting WITHOUT a texture atlas — writeGlb emits one glTF
 *      material per distinct material.
 *
 *   2. `swatch` — a named cell in a shared texture atlas. All meshes sample one
 *      atlas texture / one material for single-draw-call efficiency. Used when
 *      exporting WITH an atlas (`writeGlb(scene, out, { atlasDir })`).
 *
 * Use one or the other. `swatch` is the atlas optimization; `material` is the
 * portable default.
 */
export default class Mesh extends Node {
	/**
	 * @param {object} opts
	 * @param {string} opts.name
	 * @param {GeometryBuilder} opts.geometry
	 * @param {string|object} [opts.material] - PBR material (color string or
	 *   { color, metalness, roughness, emissive }). For atlas-free export.
	 * @param {string} [opts.swatch] - swatch name in the atlas palette (atlas export).
	 * @param {string} [opts.uvMode='box'] - 'point', 'box', 'cylinder', 'sphere'
	 * @param {number[]} [opts.position]
	 */
	constructor({ name, geometry, material, swatch, uvMode = 'box', uvAxis, position, rotation, scale, animation, autoSmoothAngle, separate } = {}) {
		super({ name, position, rotation, scale, animation })
		this.geometry = geometry
		this.material = material != null ? material : null
		this.swatch = swatch
		this.uvMode = uvMode
		this.uvAxis = uvAxis            // axis for cylinder/conic UV ('X'|'Y'|'Z'); undefined → projector default
		this.autoSmoothAngle = autoSmoothAngle != null ? autoSmoothAngle : null // radians, or null for flat
		this.separate = separate || false
	}
}
