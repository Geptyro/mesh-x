import Node from './Node.js'

/**
 * Empty node — mount point / locator (no geometry).
 */
export default class Empty extends Node {
	constructor({ name, position } = {}) {
		super({ name, position })
	}
}
