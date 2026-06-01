import Node from './Node.js'

/**
 * Mesh node — geometry + swatch + uvMode.
 */
export default class Mesh extends Node {
	/**
	 * @param {object} opts
	 * @param {string} opts.name
	 * @param {GeometryBuilder} opts.geometry
	 * @param {string} opts.swatch - swatch name in the atlas palette
	 * @param {string} [opts.uvMode='box'] - 'point', 'box', 'cylinder', 'sphere'
	 * @param {number[]} [opts.position]
	 */
	constructor({ name, geometry, swatch, uvMode = 'box', position, rotation, scale, animation, autoSmoothAngle, separate } = {}) {
		super({ name, position, rotation, scale, animation })
		this.geometry = geometry
		this.swatch = swatch
		this.uvMode = uvMode
		this.autoSmoothAngle = autoSmoothAngle != null ? autoSmoothAngle : null // radians, or null for flat
		this.separate = separate || false
	}
}
