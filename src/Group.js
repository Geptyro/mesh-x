import Node from './Node.js'

/**
 * Logical container node — children inherit the group's transform (position,
 * rotation, scale). Groups are flattened by the GLB writer: child meshes bake the
 * resolved transform into their geometry and child empties carry it as a node
 * transform.
 *
 * When `duration` is set, all descendant animated meshes are collected
 * into a single glTF animation with multiple channels.
 */
export default class Group extends Node {
	constructor({ name, position, rotation, scale, duration } = {}) {
		super({ name, position, rotation, scale })
		this.duration = duration || null
	}
}
