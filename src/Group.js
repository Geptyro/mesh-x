import Node from './Node.js'

/**
 * Logical container node — children inherit the group's position offset.
 * Groups are transparent to the GLB writer (flattened away).
 *
 * When `duration` is set, all descendant animated meshes are collected
 * into a single glTF animation with multiple channels.
 */
export default class Group extends Node {
	constructor({ name, position, duration } = {}) {
		super({ name, position })
		this.duration = duration || null
	}
}
