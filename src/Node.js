/**
 * Base scene node — name, children, position.
 */
export default class Node {
	constructor({ name, position, rotation, scale, animation } = {}) {
		this.name = name || ''
		this.position = position || [0, 0, 0]
		this.rotation = rotation || [0, 0, 0] // Euler [rx, ry, rz] radians, ZYX intrinsic
		this.scale = scale || null            // [sx, sy, sz] or null for no scale
		this.children = []
		this.parent = null
		this.animation = animation || null // TranslationAnimation | MorphAnimation | RotationAnimation
	}

	add(child) {
		child.parent = this
		this.children.push(child)
		return this
	}

	/**
	 * Walk this node and all descendants depth-first.
	 * Callback receives each node.
	 */
	walk(fn) {
		fn(this)
		for (const child of this.children) {
			child.walk(fn)
		}
	}

	/**
	 * Find the first descendant (or self) with the given name.
	 */
	findByName(name) {
		let found = null
		this.walk(n => { if (n.name === name) found = found || n })
		return found
	}
}
